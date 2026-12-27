/**
 * price-evidence.service.ts — §PRECIO-EVIDENCIA L1 (API_CONTRACT_PRECIO_EVIDENCIA PE-1…9, PE-12…15).
 *
 * 💰 DINERO. El precio automático existe solo donde hay evidencia. Entre el proveedor TCGCSV (que lee market/low/mid/high) y la
 * escritura de `PriceReference` (`price-ingest`), este servicio:
 *  1. clasifica cada producto×acabado con lo que ya trae el feed (PE-2, 0 créditos);
 *  2. consulta a PPT SOLO las `sospechosa` (market > 1.5×high), con `tcgPlayerId`, 1 llamada por producto (PE-3/PE-13), dentro del
 *     presupuesto diario y sin tocar la reserva del sync existente (PE-12);
 *  3. da el veredicto (PE-4), guarda `PriceEvidence` (upsert, una fila vigente) y calcula las tres cifras (PE-5/6/7);
 *  4. según `price_evidence_mode`: `off` = nada (idéntico a hoy, ni una lectura de más); `shadow` = registra lo que haría y devuelve las filas
 *     SIN tocar; `on` = el proveedor emite el mid en `sin_respaldo`/`sin_verificar` (PE-5) y se registra el corte (PE-9);
 *  5. fusible (PE-14), memoria de 14 días (PE-4), autopromoción de `shadow` a `on` y los correos de vista previa y de limpieza.
 *
 * Todo en centavos enteros. Nada de esto se ejecuta con `off`.
 */
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Finish, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import {
  PRICE_EVIDENCE_MODE_VALUES,
  PriceEvidenceMode,
  SETTING_DEFAULTS,
  SettingKey,
  THIN_MARKET_SELL_POLICY_VALUES,
  ThinMarketSellPolicy,
} from '../settings/settings.constants';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ALARM, EvidenceConsumer, signalEvidenceUnreadable } from './price-evidence-signal';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { appUrl, ctaRows, eyebrowRow, headingRow, mailShell, proseRow, spacerRow } from '../buylist/mail-shell';
import { OWNER_SELECT, isOwnerAccount } from '../spend-alerts/owner';
import { BulkPriceRow } from './pricing.types';
import { coverageOf, coverageStreakStart, coverageValid, watchViolations } from './price-evidence-promotion';
import { biggestHeading, cutSubject, moneyText, previewSubject, todayCorrected, tomorrowChanges } from './price-evidence-text';
import { MONEY_REF_WHERE, patternRefFinishes } from './pricing.service';
import { StampRef, refFinishOf } from '../../common/card-version';
import { PptApiClient, PptDailyLimitError } from './providers/ppt-api.client';
import {
  EvidenceVerdict,
  PptEvidenceAnswer,
  SalesSummary,
  buyAnchor,
  classifyLocal,
  effectiveClass,
  usableMid,
  emittedReference,
  fuseTripped,
  isBigChange,
  isCutVerdict,
  memoryHolds,
  parsePptEvidence,
  sellOwnAnchor,
  summarizeSales,
  verdictFromSales,
} from './price-evidence';

/** EV-S6: plazo y tope de cuerpo de cada consulta dirigida (una historia de 90 días pesa decenas de KB). */
export const PPT_QUERY_TIMEOUT_MS = 20_000;
export const PPT_QUERY_MAX_BODY_BYTES = 2_000_000;
/** PE-12: créditos por producto consultado (1 carta + 1 historia + 1 eBay, medido en el spike). */
export const PPT_CREDITS_PER_PRODUCT = 3;
/** PE-12: reserva del sync existente (PPT-15): la evidencia nunca baja la cuota restante de aquí. */
export const PPT_SYNC_RESERVE_CREDITS = 4500;
/** PE-14: muestra mínima (filas que ayer traían el dato) para que la llegada baja dispare el fusible de un set. */
export const FUSE_MIN_SAMPLE = 20;
/** Cuántos de los mayores cambios nombran los correos. */
export const TOP_CHANGES = 10;
const CACHE_TTL_MS = 30_000;
const UPSERT_CHUNK = 500;
/** Ids por sentencia en las lecturas de `infoFor`: el tamaño del SQL no depende del número de pares pedidos. */
const INFO_CHUNK = 500;

/** Candados consultivos de Postgres (censo PS-132: constante con nombre, valores distintos entre sí). */
export const PRICE_EVIDENCE_PERSIST_LOCK_KEY = 91_140_001;
export const PRICE_EVIDENCE_DAY_LOCK_KEY = 91_140_002;
export const PRICE_EVIDENCE_FUSE_LOCK_KEY = 91_140_003;
export const PRICE_EVIDENCE_PREVIEW_LOCK_KEY = 91_140_004;
export const PRICE_EVIDENCE_CUTMAIL_LOCK_KEY = 91_140_005;

export const AUDIT_RUN = 'pricing.evidence_run';
export const AUDIT_CUT = 'pricing.evidence_cut';
export const AUDIT_FUSE = 'pricing.evidence_fuse';
export const AUDIT_PREVIEW = 'pricing.evidence_preview';
export const AUDIT_CUT_MAIL = 'pricing.evidence_cut_mail';
export const AUDIT_PROMOTED = 'pricing.evidence_promoted';
export { AUDIT_ALARM };
/** §EVIDENCIA-L5 regla 9: corta (y revierte) la transacción del encendido automático. */
class OwnerChoseMode extends Error {}
const REASON_TEXT: Record<string, string> = {
  suspects_over_cap: 'más cartas con precio fuera de lo normal que el tope permitido',
  non_suspect_change: 'una carta normal habría cambiado de precio',
  emits_over_market: 'un precio nuevo quedaría por encima del precio de mercado',
};

const FINISH_LABEL: Record<string, string> = {
  normal: 'Normal',
  holofoil: 'Holofoil',
  reverse_holo: 'Reverse Holofoil',
  first_edition_holofoil: '1st Edition Holofoil',
  first_edition: '1st Edition',
};
export const finishLabel = (f: string): string => FINISH_LABEL[f] ?? f;

/** La evidencia vigente de un acabado, tal como la leen buylist, venta propia y freno. */
export interface EvidenceInfo {
  verdict: EvidenceVerdict;
  midUsdCents: number | null;
  marketUsdCents: number;
  buyAnchorUsdCents: number | null;
  sellOwnAnchorUsdCents: number | null;
  /** C1: sospechosa sin veredicto vigente en `on`: congelada (el freno no libera ningún candidato suyo). PE-22: basta con que ALGUNA fila del par lo sea. */
  frozen?: boolean;
  /** PE-22: ALGUNA fila del par es `sin_verificar` o no tiene ancla de venta ⇒ la pieza propia conserva su precio. */
  ownFrozen?: boolean;
  /** §EVIDENCIA-L6 regla 2 (solo lado de venta): más de un producto de la normal tiene el acabado ⇒ no hay ancla de venta. */
  severalProducts?: boolean;
}

/** §EVIDENCIA-L6 regla 4: la llave de «conservar» de una pieza; con producto, la suya (no la de la normal). */
export const frozenKeyOf = (p: { cardId: string; finish: Finish; cardProductId?: number | null }): string =>
  p.cardProductId == null ? `${p.cardId}|${p.finish}` : `${p.cardId}|${p.finish}|${p.cardProductId}`;

/** §EVIDENCIA-L4: la evidencia de un conjunto de cartas, ya leída. Mismo veredicto que `infoForVariant` / `infoForProduct`. */
export interface EvidenceReader {
  variant(cardId: string, finish: Finish): EvidenceInfo | null;
  product(cardProductId: string, finish: Finish): EvidenceInfo | null;
}

/** Columnas que hacen un `EvidenceInfo`. */
const INFO_SELECT = { cardProductId: true, finish: true, verdict: true, midUsdCents: true, marketUsdCents: true, buyAnchorUsdCents: true, sellOwnAnchorUsdCents: true } as const;
const INFO_VERDICTS = ['sin_respaldo', 'sin_verificar', 'sospechosa'];
type InfoRow = { verdict: string; midUsdCents: number | null; marketUsdCents: number; buyAnchorUsdCents: number | null; sellOwnAnchorUsdCents: number | null };

const VERDICT_RANK: Record<string, number> = { sospechosa: 0, sin_verificar: 1, sin_respaldo: 2 };
/** `null` primero; luego menor. */
const nullFirst = (a: number | null, b: number | null): number => (a === b ? 0 : a == null ? -1 : b == null ? 1 : a - b);

/**
 * §EVIDENCIA-FALLA PE-22 — entre productos del mismo (carta, acabado) manda la fila que ordena primero. Orden TOTAL sobre lo que se emite: un empate en
 * los cinco criterios son filas idénticas, así que nada depende del orden de lectura, de la tanda ni de la caché.
 */
function compareEvidence(a: EvidenceInfo, b: EvidenceInfo): number {
  return (
    nullFirst(a.buyAnchorUsdCents, b.buyAnchorUsdCents) ||
    VERDICT_RANK[a.verdict] - VERDICT_RANK[b.verdict] ||
    nullFirst(a.sellOwnAnchorUsdCents, b.sellOwnAnchorUsdCents) ||
    nullFirst(a.midUsdCents, b.midUsdCents) ||
    a.marketUsdCents - b.marketUsdCents
  );
}

const ownFrozenRow = (r: { verdict: string; sellOwnAnchorUsdCents: number | null }): boolean => r.verdict === 'sin_verificar' || r.sellOwnAnchorUsdCents == null;

const infoOfRow = (r: InfoRow): EvidenceInfo => ({
  verdict: r.verdict as EvidenceVerdict,
  midUsdCents: r.midUsdCents,
  marketUsdCents: r.marketUsdCents,
  buyAnchorUsdCents: r.buyAnchorUsdCents,
  sellOwnAnchorUsdCents: r.sellOwnAnchorUsdCents,
  frozen: r.verdict === 'sospechosa',
  ownFrozen: ownFrozenRow(r),
});

/** PE-22: la fila que manda (lado seguro, orden total); `frozen` y `ownFrozen` miran TODAS las filas del par. */
function mergeEvidence(cur: EvidenceInfo | undefined, row: InfoRow): EvidenceInfo {
  const info = infoOfRow(row);
  const winner = !cur || compareEvidence(info, cur) < 0 ? info : cur;
  return { ...winner, frozen: (cur?.frozen ?? false) || info.frozen, ownFrozen: (cur?.ownFrozen ?? false) || info.ownFrozen };
}

/** `GET /admin/pricing/evidence/status` (PE-15, DTO EXACTO). */
export interface PriceEvidenceStatusDto {
  mode: PriceEvidenceMode;
  sellPolicy: ThinMarketSellPolicy;
  shadowRuns: number;
  autoPromotion: 'pending' | 'done' | 'disabled';
  lastRunAt: string | null;
  counts: { coherente: number; respaldada: number; sinRespaldo: number; sinVerificar: number; mercadoBajo: number };
  wouldChange: number;
  fuseTripped: boolean;
}

/** `GET /admin/pricing/evidence/health` (§EVIDENCIA-L5, forma EXACTA del contrato). */
export interface PriceEvidenceHealthDto {
  readFailure: null | { now: boolean; recordedAt: string | null };
}

interface PriorRow {
  id: string;
  cardProductId: string;
  finish: Finish;
  lowUsdCents: number | null;
  midUsdCents: number | null;
  highUsdCents: number | null;
  marketUsdCents: number;
  verdict: string;
  verdictSince: Date;
  nmSales90: number | null;
  salesMedianUsdCents: number | null;
  salesMaxUsdCents: number | null;
  verifiedMarketUsdCents: number | null;
  pptCheckedAt: Date | null;
  capturedDate: Date;
  buyAnchorUsdCents?: number | null;
  sellOwnAnchorUsdCents?: number | null;
}

interface Decided {
  row: BulkPriceRow;
  cardProductId: string;
  finish: Finish;
  tcgplayerProductId: number;
  market: number;
  low: number | null;
  mid: number | null;
  high: number | null;
  verdict: EvidenceVerdict;
  prior: PriorRow | undefined;
  sales: SalesSummary;
  verifiedMarket: number | null;
  pptCheckedAt: Date | null;
  buy: number | null;
  sell: number | null;
}

const ymd = (d: Date): string => d.toISOString().slice(0, 10);
const keyOf = (cardProductId: string, finish: string): string => `${cardProductId}|${finish}`;

@Injectable()
export class PriceEvidenceService {
  private readonly logger = new Logger(PriceEvidenceService.name);
  private cfg: { at: number; mode: PriceEvidenceMode; policy: ThinMarketSellPolicy } | null = null;
  /** Último modo leído con éxito: si los ajustes no se pueden leer, NO se vuelve a «off» estando en `on` (fallaría abierto). */
  private lastGood: { mode: PriceEvidenceMode; policy: ThinMarketSellPolicy } | null = null;
  private readonly infoCache = new Map<string, { at: number; info: EvidenceInfo | null }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly ppt?: PptApiClient,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
  ) {
    // Un cambio de ajustes desde el panel se ve en la corrida siguiente (y en la lectura siguiente), no a los 30 s.
    this.settings.onKeysWritten?.(() => this.resetCache());
  }

  resetCache(): void {
    this.cfg = null;
    this.infoCache.clear();
  }

  // ─────────────────────────────── diales ───────────────────────────────

  private async loadCfg(): Promise<{ mode: PriceEvidenceMode; policy: ThinMarketSellPolicy }> {
    const now = Date.now();
    if (this.cfg && now - this.cfg.at < CACHE_TTL_MS) return this.cfg;
    let mode: PriceEvidenceMode = this.lastGood?.mode ?? 'off'; // sin lectura: el último modo conocido; sin historia, el comportamiento de hoy
    let policy: ThinMarketSellPolicy = this.lastGood?.policy ?? 'listado';
    try {
      const raw = await this.settings.getRawMany([SettingKey.PRICE_EVIDENCE_MODE, SettingKey.THIN_MARKET_SELL_POLICY]);
      const m = raw.has(SettingKey.PRICE_EVIDENCE_MODE) ? raw.get(SettingKey.PRICE_EVIDENCE_MODE) : SETTING_DEFAULTS[SettingKey.PRICE_EVIDENCE_MODE];
      if ((PRICE_EVIDENCE_MODE_VALUES as readonly unknown[]).includes(m)) mode = m as PriceEvidenceMode;
      const p = raw.has(SettingKey.THIN_MARKET_SELL_POLICY) ? raw.get(SettingKey.THIN_MARKET_SELL_POLICY) : SETTING_DEFAULTS[SettingKey.THIN_MARKET_SELL_POLICY];
      if ((THIN_MARKET_SELL_POLICY_VALUES as readonly unknown[]).includes(p)) policy = p as ThinMarketSellPolicy;
      this.lastGood = { mode, policy };
    } catch (e) {
      this.logger.warn(`price-evidence: no se pudieron leer los ajustes (${(e as Error).message}); se usa el último modo conocido (${mode}).`);
    }
    this.cfg = { at: now, mode, policy };
    return this.cfg;
  }

  async mode(): Promise<PriceEvidenceMode> {
    return (await this.loadCfg()).mode;
  }

  async sellPolicy(): Promise<ThinMarketSellPolicy> {
    return (await this.loadCfg()).policy;
  }

  private async intSetting(key: typeof SettingKey.PPT_EVIDENCE_DAILY_CREDITS | typeof SettingKey.PRICE_EVIDENCE_MAX_SUSPECTS): Promise<number> {
    const raw = await this.settings.getRaw(key);
    return typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 ? raw : (SETTING_DEFAULTS[key] as number);
  }

  // ─────────────────────────────── el paso de la corrida ───────────────────────────────

  /**
   * Corre la regla sobre las filas de UN set (las que el proveedor TCGCSV acaba de leer) y devuelve las filas que `price-ingest` debe escribir.
   * `off` ⇒ las mismas filas, sin una sola lectura de la BD. `shadow` ⇒ las mismas filas; solo se registra `PriceEvidence`. `on` ⇒ filas con el
   * mid donde el veredicto lo pide (la fila sin mid se omite: la referencia previa queda). Un error NO tumba el barrido: devuelve las filas tal cual.
   */
  async applyToRows(
    set: { id: string; externalId?: string | null },
    rows: BulkPriceRow[],
    now: Date = new Date(),
  ): Promise<{ rows: BulkPriceRow[]; repriceVariants: { cardId: string; finish: Finish }[] }> {
    const none = { rows, repriceVariants: [] as { cardId: string; finish: Finish }[] };
    let mode = await this.mode();
    if (mode === 'off') return none;
    const live = rows.filter((r) => r.evidence != null && r.cardProductId && r.cardId);
    if (live.length === 0) return none;
    try {
      try {
        await this.dayHook(mode, now);
      } catch (e) {
        this.logger.warn(`price-evidence: el calendario del día falló (${(e as Error).message}); se reintenta mañana.`);
      }
      mode = await this.mode(); // la autopromoción pudo cambiarlo: toda la corrida del día usa el modo vigente
      if (mode === 'off') return none;
      return await this.applyInner(mode, set, rows, live, now);
    } catch (e) {
      // FALLA CERRADA (PE-4): en `on` ninguna fila localmente sospechosa se escribe «como hoy»; el resto del set se escribe como siempre.
      this.logger.error(`price-evidence(${set.externalId ?? set.id}): falló (${(e as Error).message}); ${mode === 'on' ? 'las sospechosas NO se escriben' : 'el set se escribe como hoy'}.`);
      return mode === 'on' ? { rows: rows.filter((r) => !this.isLocallySuspect(r)), repriceVariants: [] } : none;
    }
  }

  /** `true` si la fila es localmente sospechosa O no se puede clasificar (en duda, no se escribe). */
  private isLocallySuspect(r: BulkPriceRow): boolean {
    try {
      if (r.evidence == null) return false;
      // PE-4 «falla cerrada»: una fila con market y SIN `high` tampoco se escribe (no se pudo leer su veredicto guardado: en duda, queda la previa).
      if (!(r.evidence.highCents != null && r.evidence.highCents > 0) && r.evidence.marketCents != null && r.evidence.marketCents > 0) return true;
      return classifyLocal(r.evidence) === 'sospechosa';
    } catch {
      return true;
    }
  }

  private async applyInner(
    mode: PriceEvidenceMode,
    set: { id: string; externalId?: string | null },
    rows: BulkPriceRow[],
    live: BulkPriceRow[],
    now: Date,
  ): Promise<{ rows: BulkPriceRow[]; repriceVariants: { cardId: string; finish: Finish }[] }> {
    const day = ymd(now);
    const policy = await this.sellPolicy();
    const cpIds = [...new Set(live.map((r) => r.cardProductId as string))];
    const priorRows = (await this.prisma.priceEvidence.findMany({ where: { cardProductId: { in: cpIds } } })) as PriorRow[];
    const priors = new Map(priorRows.map((p) => [keyOf(p.cardProductId, p.finish), p]));

    // PE-2 + PE-14: clase local y fusible.
    const classed = live.map((row) => {
      const ev = row.evidence!;
      return { row, ev, prior: priors.get(keyOf(row.cardProductId as string, row.finish)), cls: effectiveClass(ev, priors.get(keyOf(row.cardProductId as string, row.finish))?.verdict) };
    });
    const suspects = classed.filter((c) => c.cls === 'sospechosa');
    const arrival = { low: { had: 0, has: 0 }, mid: { had: 0, has: 0 }, high: { had: 0, has: 0 } };
    const todayByKey = new Map(classed.map((c) => [keyOf(c.row.cardProductId as string, c.row.finish), c.ev]));
    for (const p of priorRows) {
      if (ymd(p.capturedDate) >= day) continue; // «ayer» = antes de hoy
      const cur = todayByKey.get(keyOf(p.cardProductId, p.finish));
      const pairs: [keyof typeof arrival, number | null, number | null | undefined][] = [
        ['low', p.lowUsdCents, cur?.lowCents],
        ['mid', p.midUsdCents, cur?.midCents],
        ['high', p.highUsdCents, cur?.highCents],
      ];
      for (const [f, was, has] of pairs) {
        if (was != null && was > 0) {
          arrival[f].had += 1;
          if (has != null && has > 0) arrival[f].has += 1;
        }
      }
    }
    const earlier = await this.suspectsEarlierToday(day, cpIds);
    const maxSuspects = await this.intSetting(SettingKey.PRICE_EVIDENCE_MAX_SUSPECTS);
    let fuse = await this.fuseMarked(day);
    if (!fuse) {
      const sample = (['low', 'mid', 'high'] as const).reduce(
        (a, f) => ({ ...a, [f]: arrival[f].had >= FUSE_MIN_SAMPLE ? arrival[f] : { had: 0, has: 0 } }),
        {} as typeof arrival,
      );
      const verdict = fuseTripped({ suspects: earlier + suspects.length, maxSuspects, arrival: sample });
      if (verdict.tripped) {
        fuse = true;
        await this.raiseFuse(day, verdict.reason as string, { suspects: earlier + suspects.length, maxSuspects, arrival, set: set.externalId ?? set.id });
      }
    }

    // PE-4: memoria (14 días) y consulta dirigida (PE-3) a PPT, con el presupuesto de PE-12.
    const decided = new Map<string, Decided>();
    const toQuery: typeof classed = [];
    for (const c of classed) {
     try {
      const ev = c.ev;
      const k = keyOf(c.row.cardProductId as string, c.row.finish);
      const base = {
        row: c.row,
        cardProductId: c.row.cardProductId as string,
        finish: c.row.finish,
        tcgplayerProductId: ev.tcgplayerProductId,
        market: ev.marketCents,
        low: ev.lowCents,
        mid: usableMid(ev.lowCents, ev.midCents, ev.highCents), // PE-6: un listado incoherente no es señal
        high: ev.highCents,
        prior: c.prior,
        sales: { n: 0, medianCents: null, maxCents: null } as SalesSummary,
        verifiedMarket: null as number | null,
        pptCheckedAt: null as Date | null,
        buy: null as number | null,
        sell: null as number | null,
      };
      const prior = c.prior;
      if (fuse) {
        // Fusible (PE-14, EV-S7): NO se aplica veredicto nuevo; «rigen los de ayer» = SOLO (i) un veredicto de corte de ayer, o (ii) una `respaldada` que la
        // memoria sigue sosteniendo con el market de HOY. Lo demás lo manda la clase local de HOY: la clase de ayer (`coherente`, `mercado_bajo`) no es un
        // veredicto y nunca absuelve un salto de hoy. Una sospechosa sin veredicto vigente queda `sospechosa` (con `on`: congelada; riesgo residual H5).
        const pv: EvidenceVerdict =
          prior && isCutVerdict(prior.verdict)
            ? (prior.verdict as EvidenceVerdict)
            : memoryHolds(prior, ev.marketCents, now)
              ? 'respaldada'
              : c.cls === 'sospechosa'
                ? 'sospechosa'
                : c.cls === 'mercado_bajo'
                  ? 'mercado_bajo'
                  : 'coherente';
        decided.set(k, { ...base, ...this.carry(prior, pv), verdict: pv });
        continue;
      }
      if (c.cls !== 'sospechosa') {
        decided.set(k, { ...base, verdict: c.cls === 'mercado_bajo' ? 'mercado_bajo' : 'coherente' });
        continue;
      }
      if (memoryHolds(prior, ev.marketCents, now)) {
        decided.set(k, { ...base, ...this.carry(prior, 'respaldada'), verdict: 'respaldada' });
        continue;
      }
      decided.set(k, { ...base, verdict: 'sin_verificar' }); // por omisión; la consulta lo mejora
      toQuery.push(c);
     } catch (e) {
      // FALLA CERRADA por fila (PE-4): lo que no se pudo evaluar queda `sin_verificar` (sospechosa) o con su clase local; el resto del set sigue.
      this.logger.warn(`price-evidence: fila ${c.row.cardProductId}/${c.row.finish} no se pudo evaluar (${(e as Error).message}); queda sin_verificar.`);
      const ev = c.ev;
      decided.set(keyOf(c.row.cardProductId as string, c.row.finish), {
        row: c.row, cardProductId: c.row.cardProductId as string, finish: c.row.finish, tcgplayerProductId: ev.tcgplayerProductId, market: ev.marketCents, low: ev.lowCents, mid: null,
        high: ev.highCents, prior: c.prior, sales: { n: 0, medianCents: null, maxCents: null }, verifiedMarket: null, pptCheckedAt: null, buy: null, sell: null,
        verdict: c.cls === 'sospechosa' ? 'sin_verificar' : c.cls === 'mercado_bajo' ? 'mercado_bajo' : 'coherente',
      });
     }
    }

    let queried = 0;
    if (toQuery.length > 0) {
      // PE-4: reintento con prioridad (ayer `sin_verificar`), luego market desc.
      toQuery.sort((a, b) => {
        const pa = a.prior?.verdict === 'sin_verificar' ? 0 : 1;
        const pb = b.prior?.verdict === 'sin_verificar' ? 0 : 1;
        return pa - pb || b.ev.marketCents - a.ev.marketCents;
      });
      for (const c of toQuery) {
        const k = keyOf(c.row.cardProductId as string, c.row.finish);
        const d = decided.get(k) as Decided;
        if (!(await this.pptAvailable(queried))) break; // sin clave / cuota agotada / reserva del sync: queda `sin_verificar`
        if (!(await this.reserveQuery(now))) break; // PE-12: la reserva atómica ANTES de la llamada; sin reserva no se llama
        queried += 1;
        try {
          const ans = await this.queryPpt(d.tcgplayerProductId, d.finish, now);
          if (ans.kind === 'failed' && ans.reason === 'daily_limit') break;
          if (ans.kind !== 'answered') continue; // PPT caído / forma ilegible ⇒ sin_verificar
          const verdict = verdictFromSales(d.market, d.high, ans.salesCents);
          const sales = summarizeSales(ans.salesCents);
          d.verdict = verdict;
          d.sales = sales;
          d.pptCheckedAt = now;
          if (verdict === 'respaldada') d.verifiedMarket = d.market;
        } catch (e) {
          d.verdict = 'sin_verificar'; // FALLA CERRADA: una respuesta que no se puede leer no respalda nada
          this.logger.warn(`price-evidence: respuesta de PPT inválida para ${d.tcgplayerProductId} (${(e as Error).message}); queda sin_verificar.`);
        }
      }
    }

    // PE-5/6/7: las tres cifras.
    const list = [...decided.values()];
    for (const d of list) {
      try {
        const input = { verdict: d.verdict, marketCents: d.market, midCents: d.mid, sales: d.sales };
        d.buy = buyAnchor(input);
        d.sell = sellOwnAnchor(input, policy);
        // C1 (PE-14): con `on` una sospechosa SIN veredicto vigente está CONGELADA: ni referencia nueva ni ancla del market de hoy; rigen las de ayer (o ninguna).
        if (mode === 'on' && d.verdict === 'sospechosa') {
          d.buy = d.prior?.buyAnchorUsdCents ?? null;
          d.sell = d.prior?.sellOwnAnchorUsdCents ?? null;
        }
      } catch {
        d.buy = null; // falla cerrada: sin oferta y la pieza propia conserva su precio
        d.sell = null;
      }
    }

    const repriceVariants: { cardId: string; finish: Finish }[] = [];
    const out = await this.persist(mode, set, list, now, repriceVariants);

    // `on`: el proveedor emite el mid donde el veredicto lo pide (la fila marcada se muta en sitio: conserva la marca de retención).
    let resultRows = rows;
    if (mode === 'on') {
      const drop = new Set<BulkPriceRow>();
      for (const d of list) {
        if (d.verdict === 'sospechosa') {
          drop.add(d.row); // C1: congelada, la referencia previa queda
          continue;
        }
        if (!isCutVerdict(d.verdict)) continue;
        const emit = emittedReference(d.verdict, d.market, d.mid);
        if (emit == null) drop.add(d.row);
        else d.row.marketCents = emit;
      }
      if (drop.size > 0) resultRows = rows.filter((r) => !drop.has(r));
    }
    this.logger.log(
      `price-evidence(${set.externalId ?? set.id}, ${mode}): ${list.length} filas, ${suspects.length} sospechosas, ${queried} consultas a PPT` +
        `${fuse ? ' [FUSIBLE: veredictos de ayer]' : ''}; ${out.cuts} corte(s) ≥ ×1.5.`,
    );
    return { rows: resultRows, repriceVariants };
  }

  /** Lo que se hereda del veredicto de ayer (fusible / memoria). */
  private carry(prior: PriorRow | undefined, verdict: EvidenceVerdict): Partial<Decided> {
    if (!prior || prior.verdict !== verdict) return {};
    return {
      sales: { n: prior.nmSales90 ?? 0, medianCents: prior.salesMedianUsdCents, maxCents: prior.salesMaxUsdCents },
      verifiedMarket: prior.verifiedMarketUsdCents,
      pptCheckedAt: prior.pptCheckedAt,
    };
  }

  // ─────────────────────────────── PPT (PE-3, PE-12, PE-13) ───────────────────────────────

  /** ¿PPT se puede consultar hoy? Clave presente, sin candado diario y sin tocar la reserva del sync existente (PPT-15). No gasta presupuesto. */
  private async pptAvailable(queriedThisRun = 0): Promise<boolean> {
    if (!this.ppt || !this.ppt.apiKey() || this.ppt.isDailyLimited()) return false;
    const remaining = this.ppt.effectiveRemaining();
    return remaining == null || remaining - queriedThisRun * PPT_CREDITS_PER_PRODUCT - PPT_SYNC_RESERVE_CREDITS >= PPT_CREDITS_PER_PRODUCT;
  }

  /**
   * PE-12 — RESERVA ATÓMICA del presupuesto del día UTC en `PriceEvidenceBudget` (contador duradero que ningún recálculo borra): suma 3 créditos y 1 intento
   * solo si `creditsReserved + 3 ≤ tope` (también la primera inserción del día: tope < 3 ⇒ 0 llamadas). Se reserva ANTES de llamar, así que cuentan también
   * los 4xx/5xx/timeouts y dos sets a la vez nunca pasan del tope.
   */
  private async reserveQuery(now: Date): Promise<boolean> {
    const cap = await this.intSetting(SettingKey.PPT_EVIDENCE_DAILY_CREDITS);
    const day = ymd(now);
    const rows = await this.prisma.$queryRaw<{ day: Date }[]>`
      INSERT INTO "PriceEvidenceBudget" ("day","creditsReserved","attempts","updatedAt")
      SELECT ${day}::date, ${PPT_CREDITS_PER_PRODUCT}::int, 1, now() WHERE ${PPT_CREDITS_PER_PRODUCT}::int <= ${cap}::int
      ON CONFLICT ("day") DO UPDATE SET "creditsReserved" = "PriceEvidenceBudget"."creditsReserved" + ${PPT_CREDITS_PER_PRODUCT}::int,
        "attempts" = "PriceEvidenceBudget"."attempts" + 1, "updatedAt" = now()
      WHERE "PriceEvidenceBudget"."creditsReserved" + ${PPT_CREDITS_PER_PRODUCT}::int <= ${cap}::int
      RETURNING "day"`;
    return rows.length > 0;
  }

  /** PE-3/PE-13: UNA llamada por producto con `tcgPlayerId` (nunca `tcgplayerId`, nunca lista con comas). */
  private async queryPpt(tcgplayerProductId: number, finish: string, now: Date): Promise<PptEvidenceAnswer> {
    if (!this.ppt || !this.ppt.apiKey()) return { kind: 'failed', reason: 'no_key' };
    if (this.ppt.isDailyLimited()) return { kind: 'failed', reason: 'daily_limit' };
    try {
      const res = await this.ppt.getJson<unknown>('/api/v2/cards', { tcgPlayerId: String(tcgplayerProductId), includeHistory: 'true', days: '90' }, { signal: AbortSignal.timeout(PPT_QUERY_TIMEOUT_MS), maxBodyBytes: PPT_QUERY_MAX_BODY_BYTES });
      return parsePptEvidence(res.body, finish, now);
    } catch (e) {
      if (e instanceof PptDailyLimitError) return { kind: 'failed', reason: 'daily_limit' };
      this.logger.warn(`price-evidence: PPT falló para el producto ${tcgplayerProductId} (${(e as Error).name}); queda sin verificar.`);
      return { kind: 'failed', reason: 'http' };
    }
  }

  // ─────────────────────────────── escritura ───────────────────────────────

  /**
   * Guarda `PriceEvidence` (una fila vigente por producto×acabado) y, en `on`, deja el `evidence_cut` de los cambios ≥ ×1.5, todo bajo el
   * mismo candado del set (dos corridas simultáneas ⇒ 1 fila y 0 doble corte, A11).
   */
  private async persist(
    mode: PriceEvidenceMode,
    set: { id: string; externalId?: string | null },
    list: Decided[],
    now: Date,
    repriceVariants: { cardId: string; finish: Finish }[],
  ): Promise<{ cuts: number }> {
    const day = ymd(now);
    let cuts = 0;
    for (let i = 0; i < list.length; i += UPSERT_CHUNK) {
      const chunk = list.slice(i, i + UPSERT_CHUNK);
      await this.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_PERSIST_LOCK_KEY})`;
          const fresh = (await tx.priceEvidence.findMany({ where: { cardProductId: { in: [...new Set(chunk.map((d) => d.cardProductId))] } } })) as PriorRow[];
          const freshBy = new Map(fresh.map((p) => [keyOf(p.cardProductId, p.finish), p]));
          if (mode === 'on') {
            // «antes» = lo que la tienda publicaba (la última PriceReference de TCGCSV de ese producto×acabado); «después» = lo que la regla emite hoy.
            const cutRows = chunk.filter((d) => isCutVerdict(d.verdict) || (freshBy.get(keyOf(d.cardProductId, d.finish)) && isCutVerdict(freshBy.get(keyOf(d.cardProductId, d.finish))!.verdict)));
            const before = await this.publishedUsd(tx, cutRows);
            for (const d of cutRows) {
              const k = keyOf(d.cardProductId, d.finish);
              const prev = freshBy.get(k);
              const after = emittedReference(d.verdict, d.market, d.mid);
              const antes = before.get(k) ?? null;
              if (d.row.cardId) repriceVariants.push({ cardId: d.row.cardId, finish: d.finish });
              if (after == null || antes == null || !isBigChange(antes, after)) continue;
              // Ya cortado hoy por otra corrida (mismo veredicto, mismo número, mismo día) ⇒ no hay doble corte.
              if (prev && ymd(prev.capturedDate) === day && prev.verdict === d.verdict && emittedReference(prev.verdict, prev.marketUsdCents, prev.midUsdCents) === after) continue;
              await tx.auditLog.create({
                data: {
                  action: AUDIT_CUT,
                  entityType: 'PriceEvidence',
                  entityId: d.cardProductId,
                  after: { cardProductId: d.cardProductId, finish: d.finish, antes, despues: after, veredicto: d.verdict, marketUsdCents: d.market, day } as Prisma.InputJsonValue,
                },
              });
              cuts += 1;
            }
          }
          // UN solo parámetro JSON (los arreglos con `null` puro llegan mal tipados a Postgres): `jsonb_to_recordset` lo abre en columnas.
          const payload = JSON.stringify(
            chunk.map((d) => ({
              cp: d.cardProductId,
              fin: d.finish,
              low: d.low,
              mid: d.mid,
              high: d.high,
              market: d.market,
              verdict: d.verdict,
              since: (freshBy.get(keyOf(d.cardProductId, d.finish))?.verdict === d.verdict ? freshBy.get(keyOf(d.cardProductId, d.finish))!.verdictSince : now).toISOString(),
              n: d.sales.n > 0 || d.pptCheckedAt ? d.sales.n : null,
              med: d.sales.medianCents,
              mx: d.sales.maxCents,
              buy: d.buy,
              sell: d.sell,
              ver: d.verifiedMarket,
              checked: d.pptCheckedAt ? d.pptCheckedAt.toISOString() : null,
            })),
          );
          await tx.$executeRaw`
            INSERT INTO "PriceEvidence" ("id","cardProductId","finish","lowUsdCents","midUsdCents","highUsdCents","marketUsdCents","verdict","verdictSince",
              "nmSales90","salesMedianUsdCents","salesMaxUsdCents","buyAnchorUsdCents","sellOwnAnchorUsdCents","verifiedMarketUsdCents","pptCheckedAt","capturedDate","updatedAt")
            SELECT gen_random_uuid()::text, t.cp, t.fin::"Finish", t.low, t.mid, t.high, t.market, t.verdict, t.since::timestamp,
              t.n, t.med, t.mx, t.buy, t.sell, t.ver, t.checked::timestamp, ${day}::date, ${now.toISOString()}::timestamp
            FROM jsonb_to_recordset(${payload}::jsonb) AS t(cp text, fin text, low int, mid int, high int, market int, verdict text, since text,
              n int, med int, mx int, buy int, sell int, ver int, checked text)
            ON CONFLICT ("cardProductId","finish") DO UPDATE SET
              "lowUsdCents" = EXCLUDED."lowUsdCents", "midUsdCents" = EXCLUDED."midUsdCents", "highUsdCents" = EXCLUDED."highUsdCents",
              "marketUsdCents" = EXCLUDED."marketUsdCents", "verdict" = EXCLUDED."verdict",
              "verdictSince" = CASE WHEN "PriceEvidence"."verdict" = EXCLUDED."verdict" THEN "PriceEvidence"."verdictSince" ELSE EXCLUDED."verdictSince" END,
              "nmSales90" = EXCLUDED."nmSales90", "salesMedianUsdCents" = EXCLUDED."salesMedianUsdCents", "salesMaxUsdCents" = EXCLUDED."salesMaxUsdCents",
              "buyAnchorUsdCents" = EXCLUDED."buyAnchorUsdCents", "sellOwnAnchorUsdCents" = EXCLUDED."sellOwnAnchorUsdCents",
              "verifiedMarketUsdCents" = EXCLUDED."verifiedMarketUsdCents", "pptCheckedAt" = EXCLUDED."pptCheckedAt",
              "capturedDate" = EXCLUDED."capturedDate", "updatedAt" = EXCLUDED."updatedAt"`;
        },
        { timeout: 60_000, maxWait: 30_000 },
      );
    }
    this.infoCache.clear();
    return { cuts };
  }

  /** La última referencia TCGCSV publicada (USD) de cada producto×acabado dado: el «antes» del corte. */
  private async publishedUsd(tx: Prisma.TransactionClient, rows: Decided[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (rows.length === 0) return out;
    // PPT-22-EXEMPT: lee SOLO `source='tcgcsv_singles'` (el «antes» del corte, lo publicado por TCGCSV); una fila de PPT jamás entra aquí.
    const found = await tx.priceReference.findMany({
      where: {
        ...MONEY_REF_WHERE,
        cardProductId: { in: [...new Set(rows.map((d) => d.cardProductId))] },
        source: 'tcgcsv_singles',
        isManualOverride: false,
        productType: 'raw',
        priceUsdCents: { not: null },
      },
      orderBy: { capturedDate: 'desc' },
      select: { cardProductId: true, finish: true, priceUsdCents: true },
    });
    for (const r of found) {
      const k = keyOf(r.cardProductId as string, r.finish);
      if (!out.has(k) && r.priceUsdCents != null) out.set(k, r.priceUsdCents);
    }
    return out;
  }

  // ─────────────────────────────── fusible (PE-14) ───────────────────────────────

  private async fuseMarked(day: string): Promise<boolean> {
    return (await this.prisma.auditLog.count({ where: { action: AUDIT_FUSE, entityId: day } })) > 0;
  }

  private async suspectsEarlierToday(day: string, excludeCpIds: string[]): Promise<number> {
    return this.prisma.priceEvidence.count({
      where: { capturedDate: new Date(`${day}T00:00:00.000Z`), verdict: { in: ['respaldada', 'sin_respaldo', 'sin_verificar'] }, cardProductId: { notIn: excludeCpIds } },
    });
  }

  /** UNA alarma por día: AuditLog + correo al dueño (la marca del día es la barrera). */
  private async raiseFuse(day: string, reason: string, detail: Record<string, unknown>): Promise<void> {
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_FUSE_LOCK_KEY})`;
      if ((await tx.auditLog.count({ where: { action: AUDIT_FUSE, entityId: day } })) > 0) return false;
      await tx.auditLog.create({ data: { action: AUDIT_FUSE, entityType: 'PriceEvidence', entityId: day, after: { reason, ...detail } as Prisma.InputJsonValue } });
      return true;
    });
    if (!created) return;
    this.logger.error(`price-evidence: FUSIBLE (${reason}) — hoy no se aplican veredictos nuevos; rigen los de ayer.`);
    await this.mailOwner(
      `price-evidence-fuse:${day}`,
      'Precios: hoy no se aplicó la revisión nueva',
      reason === 'suspects'
        ? 'La lista de TCGplayer de hoy trajo demasiadas cartas con un precio de mercado fuera de lo normal. Por seguridad, hoy no se aplicó la revisión nueva de precios: siguen rigiendo las decisiones de ayer. Revisaremos mañana con la lista nueva.'
        : 'La lista de TCGplayer de hoy llegó incompleta (faltan los precios mínimo, medio o máximo de muchas cartas). Por seguridad, hoy no se aplicó la revisión nueva de precios: siguen rigiendo las decisiones de ayer. Revisaremos mañana con la lista nueva.',
    );
  }

  // ─────────────────────────────── el día: vista previa, promoción, limpieza ───────────────────────────────

  /**
   * Primera llamada del día UTC (cualquier set): marca el INICIO de la corrida, cierra con su RESULTADO la del día anterior (cobertura registrada, válida o no,
   * con el motivo) y hace lo que toca por calendario — vista previa tras la primera corrida válida, autopromoción tras la segunda (solo en el estreno: mientras
   * el dueño no haya cambiado el modo) y el correo de limpieza. Idempotente y a prueba de corridas simultáneas (candado + marca).
   */
  private async dayHook(mode: PriceEvidenceMode, now: Date): Promise<void> {
    const day = ymd(now);
    const first = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_DAY_LOCK_KEY})`;
      if ((await tx.auditLog.count({ where: { action: AUDIT_RUN, entityId: day, after: { path: ['kind'], equals: 'start' } } })) > 0) return false;
      await tx.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: day, after: { kind: 'start', mode } as Prisma.InputJsonValue } });
      return true;
    });
    if (!first) return;
    try {
      await this.digestCuts(this.prevDay(day));
      await this.digestPending(this.prevDay(day));
      await this.closePreviousRun(this.prevDay(day));
      if (mode === 'shadow') await this.promotionCalendar(day);
    } catch (e) {
      this.logger.warn(`price-evidence: el calendario del día falló (${(e as Error).message}); se reintenta mañana.`);
    }
  }

  private prevDay(day: string): string {
    return ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() - 86_400_000));
  }

  /**
   * Resultado de la corrida de `day` (EV-S5): numerador y denominador de la cobertura REGISTRADOS en `AuditLog pricing.evidence_run`. Cuenta (`valid`) solo si
   * corrió en `shadow`, sin fusible y cubrió ≥ 90 % de lo que el job diario debía cubrir (base declarada en `price-evidence-promotion.ts`). Una por día.
   */
  private async closePreviousRun(day: string): Promise<void> {
    const start = await this.prisma.auditLog.findFirst({ where: { action: AUDIT_RUN, entityId: day, after: { path: ['kind'], equals: 'start' } }, select: { after: true } });
    if (!start) return;
    const cov = await coverageOf(this.prisma, day);
    const runMode = (start.after as { mode?: string } | null)?.mode ?? 'off';
    const fuse = await this.fuseMarked(day);
    const valid = runMode === 'shadow' && !fuse && coverageValid(cov);
    const reason = valid ? null : runMode !== 'shadow' ? `modo_${runMode}` : fuse ? 'fusible' : cov.expected === 0 ? 'sin_base' : 'cobertura_baja';
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_DAY_LOCK_KEY})`;
      if ((await tx.auditLog.count({ where: { action: AUDIT_RUN, entityId: day, after: { path: ['kind'], equals: 'result' } } })) > 0) return;
      await tx.auditLog.create({
        data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: day, after: { kind: 'result', mode: runMode, covered: cov.covered, expected: cov.expected, valid, reason } as Prisma.InputJsonValue },
      });
    });
    if (!valid && reason != null) await this.coverageStreakAlarm(day, cov);
  }

  /** C2: si ya van 2+ días seguidos sin contar por cobertura/base, UNA alarma por racha con numerador y denominador (no una diaria). */
  private async coverageStreakAlarm(day: string, cov: { covered: number; expected: number }): Promise<void> {
    const rows = await this.prisma.auditLog.findMany({
      where: { action: AUDIT_RUN, entityId: { gte: ymd(new Date(new Date(`${day}T00:00:00.000Z`).getTime() - 30 * 86_400_000)) }, after: { path: ['kind'], equals: 'result' } },
      select: { entityId: true, after: true },
    });
    const results = new Map<string, string | null>();
    for (const r of rows) results.set(r.entityId as string, ((r.after as { reason?: string | null } | null)?.reason ?? null) as string | null);
    const start = coverageStreakStart(results, day);
    if (start == null) return;
    await this.alarmOnce(
      `coverage_streak:${start}`,
      'Precios: la vigilancia de la revisión nueva no está contando',
      `Desde el ${start} la vigilancia no cuenta como corrida porque cubre muy poco de lo esperado (ayer cubrió ${cov.covered} de ${cov.expected}). No cambia ningún precio; hay que revisar el criterio de cobertura antes de que la revisión nueva pueda encenderse sola.`,
    );
  }

  private async ownerSet(): Promise<boolean> {
    try {
      return (await this.settings.getRaw(SettingKey.PRICE_EVIDENCE_OWNER_SET)) === true;
    } catch {
      return true; // sin poder leerlo, NO se promueve (lado seguro)
    }
  }

  /** Corridas VÁLIDAS en `shadow` (días, ascendentes). */
  private async validShadowDays(): Promise<string[]> {
    const rows = await this.prisma.auditLog.findMany({
      where: { action: AUDIT_RUN, AND: [{ after: { path: ['kind'], equals: 'result' } }, { after: { path: ['valid'], equals: true } }, { after: { path: ['mode'], equals: 'shadow' } }] },
      orderBy: { entityId: 'asc' },
      select: { entityId: true },
    });
    return rows.map((r) => r.entityId as string);
  }

  /** Solo en el estreno (el dueño no ha cambiado el modo ni se ha promovido ya): vista previa tras la 1.ª válida; promoción tras la 2.ª si la vigilancia registró solo lo permitido. */
  private async promotionCalendar(day: string): Promise<void> {
    if (await this.ownerSet()) return;
    if ((await this.prisma.auditLog.count({ where: { action: AUDIT_PROMOTED } })) > 0) return;
    const days = await this.validShadowDays();
    const prev = this.prevDay(day);
    if (days.length === 0 || days[days.length - 1] !== prev) return; // la corrida de ayer debe ser válida
    if (days.length === 1) {
      if ((await this.prisma.auditLog.count({ where: { action: AUDIT_PREVIEW } })) === 0) await this.sendPreview(prev);
      return;
    }
    const w = await watchViolations(this.prisma, prev, await this.intSetting(SettingKey.PRICE_EVIDENCE_MAX_SUSPECTS));
    if (w.reasons.length > 0) {
      for (const reason of w.reasons) {
        await this.alarmOnce(
          `promotion_blocked:${reason}`,
          'Precios: la revisión nueva no se encendió sola',
          `La revisión nueva de precios sigue en modo de prueba: la vigilancia de ${prev} encontró algo que no esperábamos (${REASON_TEXT[reason]}). No cambia ningún precio; la revisaremos antes de encenderla.`,
        );
      }
      this.logger.warn(`price-evidence: sigue en shadow (${w.reasons.join(', ')}; filas de corte=${w.cutRows}).`);
      return;
    }
    if (await this.ownerSet()) return;
    // Por la puerta única de ajustes (valida, escribe y avisa al resto del sistema); SIN actor: la promoción del job no marca «dueño cambió el modo».
    // §EVIDENCIA-L5 regla 9: el dueño puede guardar entre la comprobación de arriba y esta escritura. La marca se relee con el MISMO `tx`, ya
    // escrito el modo (con la fila tomada, un guardado en vuelo ya confirmó); si está, lanzar revierte el `on` y no queda asiento.
    try {
      await this.settings.update({ priceEvidenceMode: 'on' }, undefined, async (tx) => {
        if ((await this.settings.getRaw(SettingKey.PRICE_EVIDENCE_OWNER_SET, tx)) === true) throw new OwnerChoseMode();
        await tx.auditLog.create({
          data: { action: AUDIT_PROMOTED, entityType: 'PriceEvidence', entityId: day, after: { from: 'shadow', to: 'on', basedOn: prev, runs: days.length, cutRows: w.cutRows } as Prisma.InputJsonValue },
        });
      });
    } catch (e) {
      if (!(e instanceof OwnerChoseMode)) throw e;
      this.logger.warn('price-evidence: el dueño guardó el modo mientras se iba a encender sola; no se enciende.');
      return;
    }
    this.resetCache();
    this.logger.warn(`price-evidence: autopromoción shadow → on (vigilancia del ${prev}: ${w.cutRows} filas de corte, ninguna fila no sospechosa cambia).`);
  }

  /** UNA alarma por motivo (no por día): se ENVÍA y solo entonces se marca. */
  private async alarmOnce(reason: string, subject: string, text: string): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_PREVIEW_LOCK_KEY})`;
        if ((await tx.auditLog.count({ where: { action: AUDIT_ALARM, entityId: reason } })) > 0) return;
        if (await this.mailOwner(`price-evidence-alarm:${reason}`, subject, text)) await tx.auditLog.create({ data: { action: AUDIT_ALARM, entityType: 'PriceEvidence', entityId: reason } });
      },
      { timeout: 60_000, maxWait: 30_000 },
    );
  }

  /** Los cambios (market → mid) que la regla haría o hizo ese día, mayores primero. */
  private async topChanges(day: string, limit: number): Promise<{ total: number; verified: number; unverified: number; top: { cardProductId: string; finish: string; marketUsd: number; midUsd: number; verdict: string; nmSales90: number | null; lowUsd: number | null; highUsd: number | null }[] }> {
    const rows = await this.prisma.priceEvidence.findMany({
      where: { capturedDate: new Date(`${day}T00:00:00.000Z`), verdict: { in: ['sin_respaldo', 'sin_verificar'] }, midUsdCents: { gt: 0 } },
    });
    const changing = rows.filter((r) => r.midUsdCents != null && r.midUsdCents !== r.marketUsdCents && isBigChange(r.marketUsdCents, r.midUsdCents));
    changing.sort((a, b) => b.marketUsdCents / (b.midUsdCents as number) - a.marketUsdCents / (a.midUsdCents as number));
    const dayStart = new Date(`${day}T00:00:00.000Z`);
    const verified = await this.prisma.priceEvidence.count({ where: { pptCheckedAt: { gte: dayStart, lt: new Date(dayStart.getTime() + 86_400_000) } } });
    const unverified = rows.filter((r) => r.verdict === 'sin_verificar').length;
    return {
      total: changing.length,
      verified,
      unverified,
      top: changing.slice(0, limit).map((r) => ({ cardProductId: r.cardProductId, finish: r.finish, marketUsd: r.marketUsdCents, midUsd: r.midUsdCents as number, verdict: r.verdict, nmSales90: r.nmSales90, lowUsd: r.lowUsdCents, highUsd: r.highUsdCents })),
    };
  }

  /** Correo previo: UNA vez. Se ENVÍA y solo entonces se marca (bajo candado): un fallo de envío no lo pierde (se reintenta en la corrida siguiente). */
  private async sendPreview(day: string): Promise<void> {
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_PREVIEW_LOCK_KEY})`;
        if ((await tx.auditLog.count({ where: { action: AUDIT_PREVIEW } })) > 0) return;
        const t = await this.topChanges(day, TOP_CHANGES);
        const lines = await this.describe(t.top, 'preview');
        const text =
          `${tomorrowChanges(t.total)}. Estamos probando una revisión nueva: si TCGplayer marca un «precio de mercado» mucho más alto que todo su listado y no hay ventas que lo respalden, ` +
          `usaremos el precio medio del listado (lo que ves en tus otras apps). Hoy no se cambió nada.\n\n` +
          `De las cartas con un precio de mercado fuera de lo normal, ${t.verified} se verificaron con ventas reales y ${t.unverified} quedaron sin verificar (por seguridad se tratan como sin ventas que las respalden).\n\n` +
          (lines.length ? `${biggestHeading(lines.length)}:\n${lines.join('\n')}\n\n` : '') +
          `Si no estás de acuerdo, apaga esta revisión en Ajustes de precios antes de mañana.`;
        if (await this.mailOwner(`price-evidence-preview:${day}`, previewSubject(t.total), text, true)) {
          await tx.auditLog.create({ data: { action: AUDIT_PREVIEW, entityType: 'PriceEvidence', entityId: day } });
        }
      },
      { timeout: 60_000, maxWait: 30_000 },
    );
  }

  /** PE-9: UN correo con la cuenta y los 10 mayores cortes del día (del AuditLog). Se envía y solo entonces se marca (bajo candado): nunca dos, nunca cero por un fallo. */
  async digestCuts(day: string): Promise<void> {
    const cuts = await this.prisma.auditLog.findMany({ where: { action: AUDIT_CUT, entityId: { not: null }, after: { path: ['day'], equals: day } }, orderBy: { createdAt: 'asc' } });
    if (cuts.length === 0) return;
    await this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_CUTMAIL_LOCK_KEY})`;
        if ((await tx.auditLog.count({ where: { action: AUDIT_CUT_MAIL, entityId: day } })) > 0) return;
        const items = cuts
          .map((c) => c.after as { cardProductId: string; finish: string; antes: number; despues: number; veredicto: string })
          .sort((a, b) => Math.max(b.antes / b.despues, b.despues / b.antes) - Math.max(a.antes / a.despues, a.despues / a.antes))
          .slice(0, TOP_CHANGES);
        const lines = await this.describe(items.map((i) => ({ cardProductId: i.cardProductId, finish: i.finish, marketUsd: i.antes, midUsd: i.despues, verdict: i.veredicto, nmSales90: null, lowUsd: null, highUsd: null })), 'cut');
        const text =
          `${todayCorrected(cuts.length)} que traía${cuts.length === 1 ? '' : 'n'} un «precio de mercado» sin ventas que lo respaldaran. Ahora ${cuts.length === 1 ? 'usa' : 'usan'} el precio medio del listado de TCGplayer, igual que tus otras apps.\n\n` +
          `${biggestHeading(lines.length)}:\n${lines.join('\n')}\n\n` +
          `Tus piezas propias se vuelven a preciar solas. Si algo no te parece, ponle «Precio a mano» en Precios por revisar.`;
        if (await this.mailOwner(`price-evidence-cut:${day}`, cutSubject(cuts.length), text, true)) {
          await tx.auditLog.create({ data: { action: AUDIT_CUT_MAIL, entityType: 'PriceEvidence', entityId: day, after: { cuts: cuts.length } as Prisma.InputJsonValue } });
        }
      },
      { timeout: 60_000, maxWait: 30_000 },
    );
  }

  /** Días (≤ 7 atrás, sin contar `before`) con cortes y SIN correo marcado: un día sin corrida o un envío fallido se recupera en la corrida siguiente. */
  async digestPending(before: string): Promise<void> {
    const since = ymd(new Date(new Date(`${before}T00:00:00.000Z`).getTime() - 7 * 86_400_000));
    const cuts = await this.prisma.auditLog.findMany({ where: { action: AUDIT_CUT, createdAt: { gte: new Date(`${since}T00:00:00.000Z`) } }, select: { after: true } });
    const days = [...new Set(cuts.map((c) => (c.after as { day?: string } | null)?.day).filter((d): d is string => typeof d === 'string' && d < before))].sort();
    for (const d of days) await this.digestCuts(d);
  }

  /** Líneas de texto llano: carta (set), acabado, antes → después y el porqué, sin jerga interna. */
  private async describe(
    items: { cardProductId: string; finish: string; marketUsd: number; midUsd: number; verdict: string; nmSales90: number | null; lowUsd: number | null; highUsd: number | null }[],
    kind: 'preview' | 'cut',
  ): Promise<string[]> {
    if (items.length === 0) return [];
    const cps = await this.prisma.cardProduct.findMany({
      where: { id: { in: items.map((i) => i.cardProductId) } },
      select: { id: true, card: { select: { name: true, number: true, set: { select: { name: true } } } } },
    });
    const by = new Map(cps.map((c) => [c.id, c.card]));
    const fx = await this.usdToMxn();
    const money = (usd: number): string => moneyText(usd, fx);
    return items.map((i) => {
      const c = by.get(i.cardProductId);
      const name = c ? `${c.name} ${c.number} (${c.set.name})` : i.cardProductId;
      const why = i.verdict === 'sin_verificar' ? 'no se pudo verificar con ventas' : 'sin ventas que lo respalden';
      const range = i.lowUsd != null && i.highUsd != null ? ` Rango del listado: ${money(i.lowUsd)} a ${money(i.highUsd)}.` : '';
      const sales = i.nmSales90 != null ? ` Ventas Near Mint en 90 días: ${i.nmSales90}.` : '';
      return `- ${name}, ${finishLabel(i.finish)}: ${kind === 'preview' ? 'hoy' : 'antes'} ${money(i.marketUsd)} → ${kind === 'preview' ? 'mañana' : 'ahora'} ${money(i.midUsd)} (${why}).${range}${sales}`;
    });
  }

  private async usdToMxn(): Promise<number> {
    const row = await this.prisma.fxRate.findFirst({ where: { base: 'USD', quote: 'MXN' }, orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }], select: { rate: true, bufferPct: true } });
    if (!row) return 0;
    return Number(row.rate) * (1 + Number(row.bufferPct) / 100);
  }

  /** Correo al dueño por el mismo camino que los avisos de precios (cuenta dueño con correo; idempotente por `idempotencyKey`). `true` solo si SALIÓ; nunca lanza. */
  private async mailOwner(idempotencyKey: string, subject: string, text: string, cta = false): Promise<boolean> {
    try {
      if (!this.mail) return false;
      const owners = (await this.prisma.user.findMany({ where: { isOwner: true }, select: { ...OWNER_SELECT } })).filter((u) => isOwnerAccount(u));
      if (owners.length === 0) {
        this.logger.error(`price-evidence: sin cuenta de dueño con correo a quién avisar (${idempotencyKey})`);
        return false;
      }
      const url = cta ? appUrl('admin/m10', 'es') : undefined;
      const html = mailShell({
        locale: 'es',
        title: subject,
        preheader: text.slice(0, 90),
        blocks: [eyebrowRow('PRECIOS', null), headingRow(subject, 22), spacerRow(24), ...text.split('\n\n').flatMap((p) => [proseRow(p), spacerRow(16)]), ...(url ? [ctaRows(`${url}#precios-por-revisar`, 'Ver precios por revisar')] : [])],
        footerWhy: 'Aviso interno para el dueño de la tienda.',
      });
      for (const o of owners) await this.mail.send({ to: o.email as string, subject, html, text, idempotencyKey });
      return true;
    } catch (e) {
      this.logger.error(`price-evidence: aviso al dueño falló (${e instanceof Error ? e.name : 'error'}); se reintenta en la corrida siguiente.`);
      return false;
    }
  }

  /** Al terminar una corrida secuencial: el correo de limpieza de HOY sale el mismo día (en cola, lo emite mañana la primera llamada). */
  async finishRun(now: Date = new Date()): Promise<void> {
    try {
      if ((await this.mode()) !== 'on') return;
      await this.digestCuts(ymd(now));
      await this.digestPending(ymd(now));
    } catch (e) {
      this.logger.warn(`price-evidence: cierre de corrida falló (${(e as Error).message}).`);
    }
  }

  // ─────────────────────────────── lectores (compra, venta propia, freno) ───────────────────────────────

  /**
   * La evidencia vigente de (carta, acabado): solo en `on` (si no ⇒ `null` y nadie cambia). Entre varios productos del mismo acabado manda el que
   * corta (el lado seguro); no cuenta la versión alterna (`kind=variant`), que tiene su propio precio.
   *
   * §EVIDENCIA-L6 — `sale`: la lectura del precio de VENTA de la normal (ancla, «conserva su precio» y candado). Solo cuentan sus productos
   * (`set_base`/`other`, como `BASE_CARD_REF_WHERE`): el precio de una `promo`, `deck_exclusive` o `stamped` no es el suyo. Trae las filas de todo
   * veredicto y cuenta PRODUCTOS con el acabado (en `CardProduct.finishes` o con fila): con más de uno, `severalProducts`. Sin `sale`, como siempre.
   * Cada lado tiene su caché.
   */
  async infoFor(pairs: readonly { cardId: string; finish: Finish }[], opts: { sale?: boolean } = {}): Promise<Map<string, EvidenceInfo>> {
    const out = new Map<string, EvidenceInfo>();
    if (pairs.length === 0 || (await this.mode()) !== 'on') return out;
    const now = Date.now();
    const need: { cardId: string; finish: Finish }[] = [];
    const sale = opts.sale === true;
    const cacheKey = (k: string): string => (sale ? `venta|${k}` : k);
    for (const p of pairs) {
      const k = `${p.cardId}|${p.finish}`;
      const hit = this.infoCache.get(cacheKey(k));
      if (hit && now - hit.at < CACHE_TTL_MS) {
        if (hit.info) out.set(k, hit.info);
      } else if (!need.some((n) => n.cardId === p.cardId && n.finish === p.finish)) need.push(p);
    }
    if (need.length > 0) {
      // ⚠️ Nada de `OR` por par filtrando por la relación: Prisma emite un `JOIN "CardProduct"` POR RAMA y la planificación agota la memoria de
      // Postgres (600 pares ≈ 2 GB por sesión). Primero los productos (sin `variant`) y después su evidencia, por tandas y solo con columnas propias.
      const cardIds = [...new Set(need.map((n) => n.cardId))];
      const cardOf = new Map<string, string>(); // cardProductId → cardId
      const productsPerKey = new Map<string, Set<string>>(); // carta|acabado → productos de la normal que lo tienen (solo `sale`)
      const hasFinish = (k: string, productId: string): void => {
        productsPerKey.set(k, (productsPerKey.get(k) ?? new Set<string>()).add(productId));
      };
      for (let i = 0; i < cardIds.length; i += INFO_CHUNK) {
        const products = await this.prisma.cardProduct.findMany({
          where: { cardId: { in: cardIds.slice(i, i + INFO_CHUNK) }, kind: sale ? { in: ['set_base', 'other'] } : { not: 'variant' } },
          select: { id: true, cardId: true, finishes: true },
        });
        for (const p of products) {
          cardOf.set(p.id, p.cardId);
          if (sale) for (const f of p.finishes) hasFinish(`${p.cardId}|${f}`, p.id);
        }
      }
      const productIds = [...cardOf.keys()];
      const finishes = [...new Set(need.map((n) => n.finish))];
      const found = new Map<string, EvidenceInfo>();
      for (let i = 0; i < productIds.length; i += INFO_CHUNK) {
        const rows = await this.prisma.priceEvidence.findMany({
          where: { cardProductId: { in: productIds.slice(i, i + INFO_CHUNK) }, finish: { in: finishes }, ...(sale ? {} : { verdict: { in: INFO_VERDICTS } }) },
          select: INFO_SELECT,
        });
        // La lectura trae el cruce cartas × acabados pedidos; los pares que nadie pidió se quedan fuera abajo (la llave es carta|acabado).
        for (const r of rows) {
          const k = `${cardOf.get(r.cardProductId)}|${r.finish}`;
          if (sale) {
            hasFinish(k, r.cardProductId);
            if (!INFO_VERDICTS.includes(r.verdict)) continue;
          }
          found.set(k, mergeEvidence(found.get(k), r));
        }
      }
      for (const n of need) {
        const k = `${n.cardId}|${n.finish}`;
        const merged = found.get(k) ?? null;
        const info = merged && (productsPerKey.get(k)?.size ?? 0) > 1 ? { ...merged, severalProducts: true } : merged;
        this.infoCache.set(cacheKey(k), { at: now, info });
        if (info) out.set(k, info);
      }
    }
    return out;
  }

  /**
   * §EVIDENCIA-L4 — la forma EN LOTE de `infoForVariant` / `infoForProduct`: toda la evidencia de compra de estas cartas en UNA lectura (por tandas de
   * productos), sin crecer por versión ni por bounty. `null` fuera de `on` (0 lecturas de `PriceEvidence`). Sin caché: cada petición lee lo vigente.
   * Lanza si no se puede leer (el llamador falla cerrado y señala).
   */
  async readerForCards(cardIds: readonly string[]): Promise<EvidenceReader | null> {
    if ((await this.mode()) !== 'on') return null;
    const ids = [...new Set(cardIds)];
    const owner = new Map<string, { cardId: string; variantKind: boolean }>(); // cardProductId → carta
    for (let i = 0; i < ids.length; i += INFO_CHUNK) {
      const products = await this.prisma.cardProduct.findMany({
        where: { cardId: { in: ids.slice(i, i + INFO_CHUNK) } },
        select: { id: true, cardId: true, kind: true },
      });
      for (const p of products) owner.set(p.id, { cardId: p.cardId, variantKind: p.kind === 'variant' });
    }
    const byProduct = new Map<string, EvidenceInfo>();
    const byVariant = new Map<string, EvidenceInfo>();
    const productIds = [...owner.keys()];
    for (let i = 0; i < productIds.length; i += INFO_CHUNK) {
      const rows = await this.prisma.priceEvidence.findMany({
        where: { cardProductId: { in: productIds.slice(i, i + INFO_CHUNK) }, verdict: { in: INFO_VERDICTS } },
        select: INFO_SELECT,
      });
      for (const r of rows) {
        byProduct.set(keyOf(r.cardProductId, r.finish), infoOfRow(r));
        const o = owner.get(r.cardProductId);
        if (!o || o.variantKind) continue; // como `infoFor`: la versión alterna (`variant`) tiene su propio precio
        const k = `${o.cardId}|${r.finish}`;
        byVariant.set(k, mergeEvidence(byVariant.get(k), r));
      }
    }
    return {
      variant: (cardId, finish) => byVariant.get(`${cardId}|${finish}`) ?? null,
      product: (cardProductId, finish) => byProduct.get(keyOf(cardProductId, finish)) ?? null,
    };
  }

  /** §EVIDENCIA-FALLA PE-21: la señal de «evidencia ilegible» de un consumidor, con la alarma del día. No lanza. */
  async signalUnreadable(consumer: EvidenceConsumer, error: unknown): Promise<void> {
    await signalEvidenceUnreadable(consumer, error, { warn: (m) => this.logger.warn(m), prisma: this.prisma });
  }

  /** La evidencia de (carta, acabado) en `on` (o `null`): la llave del mapa de `infoFor` queda DENTRO de este servicio. */
  async infoForVariant(cardId: string, finish: Finish): Promise<EvidenceInfo | null> {
    return (await this.infoFor([{ cardId, finish }])).get(`${cardId}|${finish}`) ?? null;
  }

  /** La evidencia de UN producto concreto (la rama «producto separado» del cotizador). Solo en `on`. */
  async infoForProduct(cardProductId: string, finish: Finish): Promise<EvidenceInfo | null> {
    if ((await this.mode()) !== 'on') return null;
    const r = await this.prisma.priceEvidence.findUnique({ where: { cardProductId_finish: { cardProductId, finish } } });
    if (!r || (!isCutVerdict(r.verdict) && r.verdict !== 'sospechosa')) return null;
    return {
      frozen: r.verdict === 'sospechosa',
      ownFrozen: ownFrozenRow(r),
      verdict: r.verdict as EvidenceVerdict,
      midUsdCents: r.midUsdCents,
      marketUsdCents: r.marketUsdCents,
      buyAnchorUsdCents: r.buyAnchorUsdCents,
      sellOwnAnchorUsdCents: r.sellOwnAnchorUsdCents,
    };
  }

  /**
   * PE-6/PE-4: las piezas PROPIAS que conservan su último precio (sin_verificar o sin señal creíble), como `frozenKeyOf`. Solo en `on`; lado de
   * venta. §EVIDENCIA-L6 regla 4: una pieza `stamped`, `promo`, `deck_exclusive` o `variant` con `pattern` conserva por la fila de SU producto y
   * acabado (en patrón, el de su fila de mercado, `refFinishOf`), no por la de la normal; con `inheritsBase`, por cualquiera de las dos. El resto
   * (incluida la `variant` sin `pattern`), por la de la normal. A lo más 3 lecturas más por tanda, solo con `cardProductId`.
   */
  async frozenOwnKeys(pairs: readonly { cardId: string; finish: Finish; cardProductId?: number | null }[]): Promise<Set<string>> {
    const frozen = new Set<string>();
    if (pairs.length === 0 || (await this.mode()) !== 'on') return frozen;
    const normal = await this.infoFor(pairs, { sale: true });
    const ids = [...new Set(pairs.flatMap((p) => (p.cardProductId == null ? [] : [p.cardProductId])))];
    const versions = new Map<number, { id: string; inheritsBase: boolean } & Pick<StampRef, 'pattern'>>(); // tcgplayerProductId → producto con precio propio
    for (let i = 0; i < ids.length; i += INFO_CHUNK) {
      const products = await this.prisma.cardProduct.findMany({
        where: {
          tcgplayerProductId: { in: ids.slice(i, i + INFO_CHUNK) },
          OR: [{ kind: { in: ['stamped', 'promo', 'deck_exclusive'] } }, { kind: 'variant', pattern: { not: null } }],
        },
        select: { id: true, tcgplayerProductId: true, kind: true, inheritsBase: true, pattern: true },
      });
      const marketFinish = await patternRefFinishes(this.prisma, products.filter((p) => p.kind === 'variant').map((p) => p.id));
      for (const p of products) {
        const isPattern = p.kind === 'variant';
        // Un patrón nunca hereda (como en `findStampedProducts`); sin fila de mercado, `holofoil`.
        const pattern = isPattern ? { code: p.pattern!, label: p.pattern!, refFinish: marketFinish.get(p.id) ?? 'holofoil' } : null;
        versions.set(p.tcgplayerProductId, { id: p.id, inheritsBase: !isPattern && p.inheritsBase, pattern });
      }
    }
    const own = new Set<string>(); // cardProductId|acabado cuya fila pide conservar
    const productIds = [...versions.values()].map((v) => v.id);
    const finishes = [...new Set([...pairs.map((p) => p.finish), ...[...versions.values()].flatMap((v) => v.pattern?.refFinish ?? [])])];
    for (let i = 0; i < productIds.length; i += INFO_CHUNK) {
      const rows = await this.prisma.priceEvidence.findMany({
        where: { cardProductId: { in: productIds.slice(i, i + INFO_CHUNK) }, finish: { in: finishes }, verdict: { in: INFO_VERDICTS } },
        select: INFO_SELECT,
      });
      for (const r of rows) if (ownFrozenRow(r)) own.add(keyOf(r.cardProductId, r.finish));
    }
    for (const p of pairs) {
      const v = p.cardProductId == null ? undefined : versions.get(p.cardProductId);
      const byNormal = normal.get(frozenKeyOf({ cardId: p.cardId, finish: p.finish }))?.ownFrozen === true;
      const keeps = v ? own.has(keyOf(v.id, refFinishOf(v, p.finish))) || (v.inheritsBase && byNormal) : byNormal;
      if (keeps) frozen.add(frozenKeyOf(p));
    }
    return frozen;
  }

  // ─────────────────────────────── falla de lectura (§EVIDENCIA-L5) ───────────────────────────────

  /**
   * §EVIDENCIA-L5 regla 1: lo que alimenta el aviso del panel. Solo lee. Fuera de `on` no toca evidencia ni bitácora. `now` = la prueba de ahora
   * (todas las columnas) lanza; `recordedAt` = la alarma `unreadable:` más nueva de las últimas 24 h (otras alarmas comparten la acción). Si la
   * bitácora no se puede leer, `recordedAt: null`, nunca un error.
   */
  async readHealth(): Promise<PriceEvidenceHealthDto> {
    if ((await this.mode()) !== 'on') return { readFailure: null };
    let now = false;
    try {
      await this.prisma.priceEvidence.findFirst();
    } catch {
      now = true;
    }
    let recordedAt: string | null = null;
    try {
      const last = await this.prisma.auditLog.findFirst({
        where: { action: AUDIT_ALARM, entityId: { startsWith: 'unreadable:' }, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      });
      recordedAt = last?.createdAt.toISOString() ?? null;
    } catch (e) {
      this.logger.warn(`price-evidence: no se pudo leer la bitácora de fallas (${e instanceof Error ? e.name : 'error'})`);
    }
    return { readFailure: now || recordedAt !== null ? { now, recordedAt } : null };
  }

  // ─────────────────────────────── estado (PE-15) ───────────────────────────────

  async status(): Promise<PriceEvidenceStatusDto> {
    const cfg = await this.loadCfg();
    const owner = await this.ownerSet();
    const promoted = (await this.prisma.auditLog.count({ where: { action: AUDIT_PROMOTED } })) > 0;
    const autoPromotion: 'pending' | 'done' | 'disabled' = owner ? 'disabled' : promoted ? 'done' : 'pending';
    const shadowRuns = autoPromotion === 'pending' ? Math.min(2, (await this.validShadowDays()).length) : 0;
    const lastRow = await this.prisma.priceEvidence.findFirst({ orderBy: [{ capturedDate: 'desc' }, { updatedAt: 'desc' }], select: { capturedDate: true, updatedAt: true } });
    const counts = { coherente: 0, respaldada: 0, sinRespaldo: 0, sinVerificar: 0, mercadoBajo: 0 };
    let wouldChange = 0;
    let fuse = false;
    if (lastRow) {
      const day = ymd(lastRow.capturedDate);
      const grouped = await this.prisma.priceEvidence.groupBy({ by: ['verdict'], where: { capturedDate: lastRow.capturedDate }, _count: { _all: true } });
      for (const g of grouped) {
        const n = g._count._all;
        if (g.verdict === 'coherente') counts.coherente = n;
        else if (g.verdict === 'respaldada') counts.respaldada = n;
        else if (g.verdict === 'sin_respaldo') counts.sinRespaldo = n;
        else if (g.verdict === 'sin_verificar') counts.sinVerificar = n;
        else if (g.verdict === 'mercado_bajo') counts.mercadoBajo = n;
      }
      const [{ n }] = await this.prisma.$queryRaw<{ n: bigint }[]>`
        SELECT count(*)::bigint AS n FROM "PriceEvidence"
        WHERE "capturedDate" = ${day}::date AND "verdict" IN ('sin_respaldo','sin_verificar') AND "midUsdCents" > 0 AND "midUsdCents" <> "marketUsdCents"`;
      wouldChange = Number(n);
      fuse = await this.fuseMarked(day);
    }
    return {
      mode: cfg.mode,
      sellPolicy: cfg.policy,
      shadowRuns,
      autoPromotion,
      lastRunAt: lastRow ? lastRow.updatedAt.toISOString() : null,
      counts,
      wouldChange,
      fuseTripped: fuse,
    };
  }
}
