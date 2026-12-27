import { Injectable, Logger, Optional } from '@nestjs/common';
import { CardProductKind, Finish, PriceAxis, ProductType } from '@prisma/client';
import { MONEY_REF_WHERE, NORMAL_PRODUCT_KINDS, PricingService } from './pricing.service';
import { PrismaService } from '../../prisma/prisma.service';
import { PriceReviewService } from './price-review.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import {
  DEFAULT_PRICE_JUMP_FACTOR,
  PRICE_HOLD_MAX_DAYS,
  decideLock,
  isBigJump,
  jumpFactorMilli,
  utcDayDiff,
  validatePriceJumpFactor,
  type LockDecision,
  type RobustResult,
} from '../../common/robust-market';
import { AuditService } from '../audit/audit.service';
import { variantKey } from '../../common/variant-key';

/** Constantes del freno por set (contrato §9.6 ii; sin dial nuevo). */
export const SANITY_HELD_RATIO = 0.2;
export const SANITY_MIN_CHECKED = 5;
/** Espera de un set frenado por cordura (días). */
export const SANITY_WAIT_DAYS = 7;

export interface GateCandidate {
  cardId: string;
  finish: Finish;
  /** MXN (FX horneado) de la cotización `tcgcsv_singles` que se quiere publicar. */
  candidateMxnCents: number;
  /** §REFERENCIA-HERMANA §3 — id INTERNO del `CardProduct` de la cotización, si ya está guardado. */
  cardProductId?: string | null;
  /** `tcgplayerProductId` del producto de la fuente; con `kind`, juzga un producto AÚN SIN GUARDAR. */
  productId?: number;
  /** `kind` según la FUENTE; solo manda si no hay `cardProductId` (guardado ⇒ manda el guardado). */
  kind?: CardProductKind;
}

/** La llave de veredicto de una hermana: por producto. `null` ⇒ cotización sin producto (la de la normal). */
const sisterKey = (c: { productId?: number; cardProductId?: string | null }): string | null => (c.productId != null ? `p${c.productId}` : (c.cardProductId ?? null));

/** La última fila de mercado de un producto hermano: MXN viva y día de su última confirmación. */
interface PriorRef {
  mxnCents: number;
  asOf: Date;
}

export interface GateVerdict {
  cardId: string;
  finish: Finish;
  candidateMxnCents: number;
  /** Había valor sano previo contra qué medir (entra en el freno por set). */
  hasBase: boolean;
  /** `true` ⇒ el candado lo retiene (salto grande sin consenso): NO se escribe `PriceReference`. */
  held: boolean;
  baselineMxnCents: number | null;
  decision: LockDecision;
  result: RobustResult;
  /** §REFERENCIA-HERMANA §3 — `true` ⇔ es de una versión hermana: se juzgó contra SU producto y no abre ni cierra casos. */
  sibling?: true;
  /** Su `CardProduct`, si ya estaba guardado (sin él no hay fila previa: nunca se retiene). */
  siblingCardProductId?: string;
}

const KEY = (c: { cardId: string; finish: Finish }) => ({ cardId: c.cardId, productType: 'raw' as ProductType, gradeKey: 'raw:NM', finish: c.finish });

/**
 * §AUTO-ENLACE §9.6 — el candado de precios del barrido (`decideLock` + dial `price_jump_factor` + árbitro de fuentes) aplicado a lo que el job,
 * `link-repair` y las confirmaciones van a publicar. Se decide ANTES de escribir `PriceReference` (una variante retenida no queda legible por la
 * lectura legada). Las que pasan se escriben y, como en `price-ingest` (`runPriceCandado`), se registra su decisión DESPUÉS (abre/cierra el caso).
 */
@Injectable()
export class AutoLinkPriceGate {
  private readonly logger = new Logger(AutoLinkPriceGate.name);

  constructor(
    private readonly pricing: PricingService,
    @Optional() private readonly review?: PriceReviewService,
    @Optional() private readonly settings?: SettingsService,
    // §REFERENCIA-HERMANA: SIN `@Optional` a propósito (Nest falla al arrancar si faltan); el `?` es solo para los dobles posicionales de las
    // pruebas, que no distinguen productos: sin `prisma` toda cotización se juzga como la de la normal.
    private readonly prisma?: PrismaService,
    private readonly audit?: AuditService,
  ) {}

  /** El veredicto de UNA cotización: el de su producto si es hermana; si no, el de la (carta, acabado) normal. */
  static verdictFor(
    verdicts: ReadonlyMap<string, GateVerdict>,
    c: { cardId: string; finish: Finish; cardProductId?: string | null; productId?: number },
  ): GateVerdict | undefined {
    const vk = variantKey(KEY(c));
    const sk = sisterKey(c);
    return (sk ? verdicts.get(`${vk}|${sk}`) : undefined) ?? verdicts.get(vk);
  }

  /** Dial `price_jump_factor` (fallback seguro al seed ×5), igual que `price-ingest`. */
  async jumpFactor(): Promise<number> {
    try {
      const raw = await this.settings?.getRaw(SettingKey.PRICE_JUMP_FACTOR);
      if (raw !== undefined && validatePriceJumpFactor(raw) === null) return raw as number;
    } catch {
      /* seed */
    }
    return DEFAULT_PRICE_JUMP_FACTOR;
  }

  /** `runNormalCardIds`: cartas cuyo producto normal se liga EN ESTA corrida (aún sin guardar). */
  async evaluate(cands: readonly GateCandidate[], runNormalCardIds: ReadonlySet<string> = new Set()): Promise<Map<string, GateVerdict>> {
    const out = new Map<string, GateVerdict>();
    if (cands.length === 0) return out;
    const today = new Date().toISOString().slice(0, 10);
    const jump = await this.jumpFactor();
    // §REFERENCIA-HERMANA §3: las hermanas (por producto, en carta con normal) se apartan ANTES de juzgar a la normal.
    const sisters = await this.sisterPriorRefs(cands, runNormalCardIds);
    const isSister = (c: GateCandidate): boolean => sisterKey(c) != null && sisters.has(sisterKey(c)!);
    for (const c of cands) {
      if (!isSister(c)) continue;
      const sk = sisterKey(c)!;
      out.set(`${variantKey(KEY(c))}|${sk}`, this.judgeSister(c, sisters.get(sk)!.get(c.finish), jump));
    }
    // Una sola cotización candidata por variante normal (la última gana; mismo (carta, acabado) de dos productos no se espera).
    const uniq = new Map<string, GateCandidate>();
    for (const c of cands) if (!isSister(c)) uniq.set(variantKey(KEY(c)), c);
    if (uniq.size === 0) return out;
    const detail = await this.pricing.arbiterPreviewWithCandidates(
      [...uniq.values()].map((c) => ({ key: KEY(c), candidate: { source: 'tcgcsv_singles', priceMxnCents: c.candidateMxnCents, capturedDate: today } })),
    );
    for (const [k, c] of uniq) {
      const d = detail.get(k);
      if (!d) continue;
      const decision = decideLock(d.result, d.baselineMxnCents, jump);
      const hasBase = d.baselineMxnCents != null && d.baselineMxnCents > 0;
      // Retenida = hay base y el candado NO publica (salto ≥ factor sin consenso). Sin base rige lo de `price-ingest` (se escribe y se registra después).
      out.set(k, { cardId: c.cardId, finish: c.finish, candidateMxnCents: c.candidateMxnCents, hasBase, held: hasBase && decision.outcome !== 'publish', baselineMxnCents: d.baselineMxnCents, decision, result: d.result });
    }
    return out;
  }

  /**
   * §REFERENCIA-HERMANA §3 — las cotizaciones de HERMANA en carta con producto normal (guardado o de esta corrida), por llave de
   * producto. El `kind` es el GUARDADO si el producto existe; si aún no, el de la fuente. Con cada una, la MXN viva de la última fila
   * de mercado de SU producto y acabado y el día de su última confirmación (`evidenceDate ?? capturedDate`); un acabado ausente
   * (siempre así en un producto sin guardar) ⇒ sin fila previa. Lo que no está en el mapa se juzga como la normal.
   */
  private async sisterPriorRefs(cands: readonly GateCandidate[], runNormalCardIds: ReadonlySet<string>): Promise<Map<string, Map<Finish, PriorRef>>> {
    const out = new Map<string, Map<Finish, PriorRef>>();
    const withProduct = cands.filter((c) => sisterKey(c) != null);
    if (!this.prisma || withProduct.length === 0) return out;
    const normal = await this.prisma.cardProduct.findMany({
      where: { cardId: { in: [...new Set(withProduct.map((c) => c.cardId))] }, kind: { in: NORMAL_PRODUCT_KINDS } },
      select: { cardId: true },
    });
    const hasNormal = new Set([...runNormalCardIds, ...normal.map((n) => n.cardId)]);
    const storedIds = [...new Set(withProduct.flatMap((c) => (c.cardProductId && hasNormal.has(c.cardId) ? [c.cardProductId] : [])))];
    const stored = storedIds.length
      ? await this.prisma.cardProduct.findMany({ where: { id: { in: storedIds }, kind: { notIn: NORMAL_PRODUCT_KINDS } }, select: { id: true } })
      : [];
    const storedSisters = new Set(stored.map((p) => p.id));
    const byProductId = new Map<string, Map<Finish, PriorRef>>();
    for (const c of withProduct) {
      if (!hasNormal.has(c.cardId)) continue;
      if (c.cardProductId) {
        if (!storedSisters.has(c.cardProductId)) continue;
        const prior = byProductId.get(c.cardProductId) ?? new Map<Finish, PriorRef>();
        byProductId.set(c.cardProductId, prior);
        out.set(sisterKey(c)!, prior);
      } else if (c.kind != null && !NORMAL_PRODUCT_KINDS.includes(c.kind)) {
        out.set(sisterKey(c)!, new Map());
      }
    }
    if (byProductId.size === 0) return out;
    // PPT-22-EXEMPT: filas POR PRODUCTO (`cardProductId` fijo); PPT escribe sin producto, no devuelve filas aquí.
    const rows = await this.prisma.priceReference.findMany({
      where: { cardProductId: { in: [...byProductId.keys()] }, productType: 'raw', gradeKey: 'raw:NM', isManualOverride: false, ...MONEY_REF_WHERE },
      select: { finish: true, priceMxnCents: true, priceUsdCents: true, isManualOverride: true, source: true, capturedDate: true, evidenceDate: true, cardProductId: true },
    });
    const fx = await this.pricing.fxSnapshotSafe();
    for (const r of rows) {
      const byFinish = byProductId.get(r.cardProductId!)!;
      const asOf = r.evidenceDate ?? r.capturedDate;
      const cur = byFinish.get(r.finish);
      if (cur == null || asOf > cur.asOf) byFinish.set(r.finish, { mxnCents: this.pricing.liveMxnCents(r, fx), asOf });
    }
    return out;
  }

  /**
   * §REFERENCIA-HERMANA §3 — el freno propio de una hermana: contra la última fila de SU producto y acabado. Salto ≥ factor ⇒ no se
   * escribe. Se suelta solo: fila sin refrescar más de `PRICE_HOLD_MAX_DAYS` días ⇒ se escribe. Sin fila previa ⇒ se escribe.
   */
  private judgeSister(c: GateCandidate, prev: PriorRef | undefined, jump: number): GateVerdict {
    const baseline = prev != null && prev.mxnCents > 0 ? prev.mxnCents : null;
    const held = baseline != null && isBigJump(c.candidateMxnCents, baseline, jump) && utcDayDiff(prev!.asOf, new Date()) <= PRICE_HOLD_MAX_DAYS;
    const milli = jumpFactorMilli(c.candidateMxnCents, baseline);
    return {
      cardId: c.cardId,
      finish: c.finish,
      candidateMxnCents: c.candidateMxnCents,
      hasBase: baseline != null,
      held,
      baselineMxnCents: baseline,
      sibling: true,
      ...(c.cardProductId ? { siblingCardProductId: c.cardProductId } : {}),
      // Forma de `LockDecision`/`RobustResult` por uniformidad del veredicto; NUNCA llegan a un caso (`recordHeld` las desvía).
      decision: { outcome: held ? 'review' : 'publish', publishMxnCents: held ? null : c.candidateMxnCents, conservedMxnCents: held ? baseline : null, jumpFactorMilli: milli, openCase: false },
      result: { robustMarketMxnCents: c.candidateMxnCents, sourceCount: 1, familyCount: 1, consensus: false, medianSource: 'tcgcsv_singles', freshestCapturedDate: new Date().toISOString().slice(0, 10), quotes: [] },
    };
  }

  /** Freno por set: ≥ 20 % (con N ≥ 5) de las variantes CON referencia previa retenidas ⇒ el set entero no se publica. */
  static sanity(verdicts: Iterable<GateVerdict>): { checked: number; held: number; tripped: boolean } {
    let checked = 0;
    let held = 0;
    for (const v of verdicts) {
      if (!v.hasBase) continue;
      checked += 1;
      if (v.held) held += 1;
    }
    return { checked, held, tripped: checked >= SANITY_MIN_CHECKED && held * 5 >= checked /* = 20 % exacto, sin float */ };
  }

  /**
   * Abre el caso (`sell`) de las variantes retenidas: conserva el último sano, jamás publica el candidato. Best-effort.
   * §REFERENCIA-HERMANA §3: una hermana retenida NO abre caso; deja UN asiento `pricing.sibling_hold` por retención.
   */
  async recordHeld(verdicts: readonly GateVerdict[]): Promise<void> {
    for (const v of verdicts) {
      if (v.sibling) {
        try {
          await this.audit?.log({
            action: 'pricing.sibling_hold',
            entityType: 'CardProduct',
            entityId: v.siblingCardProductId,
            after: { cardId: v.cardId, finish: v.finish, previousMxnCents: v.baselineMxnCents, candidateMxnCents: v.candidateMxnCents },
          });
        } catch (e) {
          this.logger.warn(`auto-link: no se pudo anotar la retención de una versión hermana (${(e as Error).message}).`);
        }
        continue;
      }
      if (!this.review) return;
      try {
        await this.review.recordArbiterDecision({ cardId: v.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: v.finish, cardProductId: null, sealedProductId: null }, PriceAxis.sell, v.result, v.decision);
      } catch (e) {
        this.logger.warn(`auto-link: no se pudo abrir el caso de revisión (${(e as Error).message}).`);
      }
    }
  }

  /** Igual que `price-ingest.runPriceCandado` para lo ya escrito (sin base ⇒ consenso publica, fuente única abre caso). Best-effort. */
  async recordWritten(keys: readonly { cardId: string; finish: Finish }[]): Promise<void> {
    if (!this.review || keys.length === 0) return;
    try {
      const jump = await this.jumpFactor();
      const ks = [...new Map(keys.map((k) => [variantKey(KEY(k)), KEY(k)])).values()];
      const detail = await this.pricing.arbiterDetailForKeys(ks);
      for (const key of ks) {
        // §CORREOS-RESUMEN §2 «A, aislamiento»: se atrapa POR VARIANTE; la que falla sigue retenida y las demás reciben su freno.
        try {
          const d = detail.get(variantKey(key));
          if (!d) continue;
          await this.review.recordArbiterDecision({ ...key, cardProductId: null, sealedProductId: null }, PriceAxis.sell, d.result, decideLock(d.result, d.baselineMxnCents, jump));
        } catch (e) {
          this.logger.error(`auto-link: el candado de la variante ${variantKey(key)} falló (${(e as Error).message}); sigue retenida y el barrido siguiente reintenta.`);
        }
      }
    } catch (e) {
      this.logger.warn(`auto-link: el candado posterior a la escritura falló (${(e as Error).message}); los precios YA se escribieron.`);
    }
  }
}
