/**
 * price-review.service.ts — v1.91⟨precios⟩ (M-75, §PRE.D/E/F / ARCHITECTURE §4.PRE (d)) — la COLA DE
 * REVISIÓN del candado anti-inflado. 💰 DINERO (bloquea venta y compra).
 *
 * - `recordArbiterDecision()`: lo llama el barrido/publicación tras `decideLock()`. Abre un
 *   `PriceReviewCase open` cuando el candado detuvo un salto sin consenso; lo cierra `superseded`
 *   AUTOMÁTICO cuando el mercado se asienta (el candidato ya no dispara) — «regla general» HECHOS.
 * - `getQueue()`: `GET /admin/pricing/review-queue` (super_admin, read-only, paginado, filtros).
 * - `resolve()`: `POST …/:id/resolve` con guarda de estado (409), `manual` exige precio (422),
 *   delega en el override tier 0 existente. Audita actor+fecha (criterio 877).
 * - `vigenteCaseVariantKeySet()`: qué variantes RAW tienen caso VIGENTE (`open`/`kept`) — lo lee el gate del cotizador de
 *   compra para NUNCA ofertar sobre un valor que el candado detuvo (§PRE.5, §DYN.5.9). La venta NO pasa por aquí: el cuerpo de
 *   venta lee el caso en su entrada (`SaleDecisionService.loadReferences` → `PricingService.saleRetentionFor`, v1.114).
 */
import { randomUUID } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { Finish, PriceAxis, PriceReviewStatus, ProductType } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { ErrorCode } from '../../common/error-codes';
import {
  QuoteSnapshot,
  RobustResult,
  LockDecision,
  PRICE_HOLD_MAX_DAYS,
  PRICE_HOLD_STABLE_PCT,
  isStableCapture,
  utcDayDiff,
} from '../../common/robust-market';
import { AUDIT_BRAKE_FAILED, AUDIT_HOLD_RELEASED, AUDIT_HOLD_STUCK } from '../spend-alerts/spend-alerts.constants';
import { PricingService } from './pricing.service';
import { PRICE_WRITE_INGEST_TX_TIMEOUT_MS } from './price-write-lock';
import { ListingPriceService } from './listing-price.service';
import { vigenteStatusWhere } from './review-vigente';
import { variantKey } from '../../common/variant-key';

/** Clave lógica de una variante (la misma que dedup la cola, §PRE.D). */
export interface ReviewVariantKey {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
  cardProductId?: string | null;
  sealedProductId?: string | null;
}

/** §PRECIO-EVIDENCIA PE-8: lo que el barrido le dice al freno de una fila que lleva el mid como referencia. */
export interface EvidenceBrakeOpts {
  /** Cómo se cierra el caso vigente si la decisión publica (bajada al mid): `evidence_cut`. */
  closeAction?: 'evidence_cut';
  /** El candidato NO es la referencia que la regla emite hoy: la caducidad (`auto_expire`) no lo libera. */
  noExpire?: boolean;
  /** Cierra (`evidence_resolved`) el caso vigente cuyo candidato ya no es el de hoy. */
  resolveStale?: boolean;
}

/** §FRENO-RETENCION R3: la variante (eje `sell`, set base) que juzgan los barridos. */
export interface BrakeKey {
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
}

/** Lo que la lectura común decidió para una variante; las rondas repiten la escritura con ESTO mismo. */
export interface BrakeVerdict {
  result: RobustResult;
  decision: LockDecision;
  evidence?: EvidenceBrakeOpts;
}

/** §FRENO-RETENCION R3: esperas POR RONDA (no por variante) de las corridas sin nadie esperando. */
export const BRAKE_ROUND_WAITS_MS: readonly number[] = [5_000, 30_000];

/** §FRENO-RETENCION §2: la fila `pricing.brake_failed` (`held`: conserva su caso; `unheld`: sin retención; `run`: no se leyó la tanda o no se juzgó la variante). */
interface BrakeFailure {
  entityId: string;
  after: {
    state: 'held' | 'unheld' | 'run';
    cardId?: string;
    productType?: ProductType;
    gradeKey?: string;
    finish?: Finish;
    fromCents?: number | null;
    toCents?: number;
    /** Solo la fila `run` de la lectura común: las `variantKey` de la tanda. */
    keys?: string[];
    /** Hora del FALLO (ISO), no la de escritura: una fila rechazada por la bitácora entra tarde con este mismo `at`. */
    at: string;
  };
}
/** §FRENO-RETENCION R5: con una decisión vieja solo se escribe «cerrar + alta»; lo demás no escribe y cuenta como intento fallido. */
const staleDecision = (why: string) => new Error(`decisión de una ronda anterior (R5: ${why}); no se suelta`);

/** Tope de filas de fallo en memoria mientras la bitácora no responde. */
const PENDING_FAILURES_MAX = 5_000;

export type ReviewAction = 'accept' | 'keep' | 'manual';
const REVIEW_ACTIONS: readonly ReviewAction[] = ['accept', 'keep', 'manual'];

/**
 * v1.91⟨precios⟩ errata (cuestión B) — la fuente REPRESENTATIVA de la mediana, para que `accept` escriba
 * la `PriceReference` robusta con una fuente ADMITIDA (el barrido la sigue arbitrando). Se elige la quote
 * cuyo `priceMxnCents` ES la mediana (`proposedMxnCents`); si ninguna coincide, la primera; ⛔ nunca
 * `manual`. Fallback `tcgcsv_singles` (admitida) si el snapshot viene vacío/ilegible — jamás tier-0.
 */
export function representativeSourceOf(quotesSnapshot: unknown, proposedMxnCents: number): 'tcgdex' | 'cardmarket' | 'tcgcsv_singles' | string {
  const quotes = Array.isArray(quotesSnapshot) ? (quotesSnapshot as QuoteSnapshot[]) : [];
  const admitted = quotes.filter((q) => q && typeof q.source === 'string' && q.source !== 'manual');
  const exact = admitted.find((q) => q.priceMxnCents === proposedMxnCents);
  return exact?.source ?? admitted[0]?.source ?? 'tcgcsv_singles';
}

/**
 * §FRENO-RETENCION R4: espacio de llaves del candado por variante y eje (`pg_advisory_xact_lock(int, int)`). Todo «cerrar el vigente
 * + dar de alta el nuevo» de la cola pasa por él, así que no quedan dos casos vigentes de la misma variante.
 */
export const PRICE_REVIEW_GATE_NAMESPACE = 118_125_040;
/** La transacción del freno solo toca la base; espera a otra corrida de la misma variante o a un `resolve` que tenga la fila. */
const BRAKE_TX = { timeout: 15_000, maxWait: 10_000 } as const;

/** Aviso «sin asentarse» diferido al final del barrido de la variante (FRENO-16). */
interface StuckNotice {
  nk: string;
  age: number;
  baseline: number;
  proposed: number;
}

@Injectable()
export class PriceReviewService {
  private readonly logger = new Logger(PriceReviewService.name);
  /** Avisos «sin asentarse» ya escritos por este proceso (§CORREOS-RESUMEN §2 C: además se busca la fila antes de escribir). */
  private readonly stuckNoticed = new Set<string>();

  /** §FRENO-RETENCION §2: filas de fallo que la bitácora rechazó; se escriben en la corrida siguiente. */
  private pendingFailures: BrakeFailure[] = [];

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    // v1.114 (§DYN.5.9): abrir o renovar un caso encola `review_open` (solo las piezas con fila de la variante). OBLIGATORIO
    // (TL-DYN-4, misma clase que TL-DSC-5): sin él, un caso abierto no retendría la venta hasta el siguiente `daily`, en silencio.
    private readonly listingPrices: ListingPriceService,
  ) {}

  /** Espera entre rondas. Inyectable: las pruebas la sustituyen (ninguna duerme de verdad). */
  brakePause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * §FRENO-RETENCION R3 — el ÚNICO sitio que juzga una tanda de variantes (`runPriceCandado` y `recordWritten`). `load` es la lectura
   * común y devuelve el veredicto de cada variante. Aislamiento por variante; por omisión UN intento y NINGUNA espera; con `rounds`,
   * lo que falló se repite 2 veces (5 s y 30 s por ronda) con la misma base y decisión, y si falló la lectura común se repite ella.
   * ⛔ Nunca lanza.
   */
  async judgeVariants(
    origin: 'price-ingest' | 'auto-link',
    keys: readonly BrakeKey[],
    load: () => Promise<(key: BrakeKey) => BrakeVerdict | null>,
    opts: { rounds?: boolean } = {},
  ): Promise<void> {
    await this.flushBrakeFailures();
    const attempts = opts.rounds ? 1 + BRAKE_ROUND_WAITS_MS.length : 1;
    let judge: ((key: BrakeKey) => BrakeVerdict | null) | undefined;
    let judgedAt = new Date();
    let loadedAt = 0; // ronda en la que salió la lectura común
    let loadError: unknown;
    let pending = [...keys];
    const errors = new Map<BrakeKey, unknown>();
    for (let n = 0; n < attempts && pending.length > 0; n += 1) {
      if (n > 0) await this.brakePause(BRAKE_ROUND_WAITS_MS[n - 1]);
      if (!judge) {
        try {
          judgedAt = new Date();
          judge = await load();
          loadedAt = n;
        } catch (e) {
          loadError = e;
          continue;
        }
      }
      const failed: BrakeKey[] = [];
      for (const key of pending) {
        // §CORREOS-RESUMEN §2 «A, aislamiento»: se atrapa POR VARIANTE; las demás reciben su freno.
        try {
          const v = judge(key);
          if (!v) continue; // sin fuente admitida o sin nada que hacer
          await this.recordArbiterDecision(
            { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish, cardProductId: null, sealedProductId: null },
            PriceAxis.sell,
            v.result,
            v.decision,
            v.evidence,
            // R5: vieja = usada en una ronda POSTERIOR a la que la leyó (si la lectura común se repitió, lo leído ahí es nuevo).
            n > loadedAt ? judgedAt : undefined,
          );
        } catch (e) {
          failed.push(key);
          errors.set(key, e);
        }
      }
      pending = failed;
    }

    if (pending.length > 0) await this.reportBrakeFailures(origin, attempts, pending, judge, judge ? errors : loadError);
  }

  /**
   * §FRENO-RETENCION §2: agotados los intentos, un error en el servidor y una fila por variante (o una por tanda si no se pudo leer).
   * Estado: `held` si la variante tiene caso vigente (también si lo que lanzó fue su juicio, sin cifras); sin él, `run` si lanzó el
   * juicio y `unheld` si no (o no se pudo consultar) y había que abrirlo; si no, sin fila.
   */
  private async reportBrakeFailures(
    origin: string,
    attempts: number,
    failed: BrakeKey[],
    judge: ((key: BrakeKey) => BrakeVerdict | null) | undefined,
    errors: unknown,
  ): Promise<void> {
    const message = (e: unknown) => (e instanceof Error ? e.message : 'error');
    const at = new Date().toISOString();
    if (!judge) {
      this.logger.warn(`${origin}: el candado de precios falló tras ${attempts} intento(s) (${message(errors)}); los precios YA se persistieron.`);
      await this.writeBrakeFailure({ entityId: `run:${randomUUID()}`, after: { state: 'run', keys: failed.map(variantKey), at } });
      return;
    }
    let held: ReadonlyMap<string, unknown> | null = null;
    try {
      held = await this.pricing.vigenteReviewCases(failed);
    } catch (e) {
      this.logger.error(`${origin}: no se pudo consultar qué variantes conservan su caso (${message(e)}).`);
    }
    for (const key of failed) {
      const vk = variantKey(key);
      let v: BrakeVerdict | null = null;
      let judgeThrew = false;
      try {
        v = judge(key);
      } catch {
        judgeThrew = true; // lo que falló fue el propio juicio: no hay cifras que anotar
      }
      const state = held?.has(vk) ? 'held' : judgeThrew ? 'run' : v?.decision.openCase ? 'unheld' : null;
      const tail =
        state === 'held'
          ? 'conserva su caso y sigue retenida'
          : state === 'unheld'
            ? 'SIN retención: puede leerse el precio nuevo'
            : state === 'run'
              ? 'no se pudo revisar: puede estar publicado sin revisar'
              : 'no había retención que poner';
      this.logger.error(`${origin}: el candado de la variante ${vk} (${message((errors as Map<BrakeKey, unknown>).get(key))}) falló tras ${attempts} intento(s); ${tail}`);
      if (!state) continue;
      await this.writeBrakeFailure({
        entityId: vk,
        after: {
          state,
          cardId: key.cardId,
          productType: key.productType,
          gradeKey: key.gradeKey,
          finish: key.finish,
          ...(v ? { fromCents: v.decision.conservedMxnCents, toCents: v.result.robustMarketMxnCents ?? 0 } : {}),
          at,
        },
      });
    }
  }

  /** ⛔ Nunca lanza: si la bitácora no responde, la fila queda en memoria. */
  private async writeBrakeFailure(row: BrakeFailure): Promise<void> {
    try {
      await this.audit.log({ action: AUDIT_BRAKE_FAILED, entityType: 'PriceBrake', entityId: row.entityId, after: row.after });
    } catch (e) {
      if (this.pendingFailures.length < PENDING_FAILURES_MAX) this.pendingFailures.push(row);
      this.logger.error(`freno de precios: no se pudo anotar el fallo de ${row.entityId} (${e instanceof Error ? e.name : 'error'})`);
    }
  }

  private async flushBrakeFailures(): Promise<void> {
    const rows = this.pendingFailures.splice(0);
    for (const row of rows) await this.writeBrakeFailure(row);
  }

  private whereKey(k: ReviewVariantKey) {
    return {
      cardId: k.cardId,
      productType: k.productType,
      gradeKey: k.gradeKey,
      finish: k.finish,
      cardProductId: k.cardProductId ?? null,
      sealedProductId: k.sealedProductId ?? null,
    };
  }

  /**
   * Llamado por el barrido/publicación tras resolver el árbitro + candado de UNA variante en un eje.
   * El caso que deduplica es el VIGENTE (`open` o `kept`, v1.114 §DYN.5.9: «conservar» sigue reteniendo):
   * - `decision.openCase` ⇒ abre caso `open` (o lo deja si ya hay uno vigente con el MISMO candidato; si el
   *   candidato cambió, el vigente pasa a `superseded` y nace un `open` — con la misma base, porque la base
   *   congelada de `arbiterDetailForKeys` es la del vigente).
   * - `!decision.openCase` (publicó o salto normal) ⇒ el mercado se asentó para este eje ⇒ cierra
   *   `superseded` el vigente del MISMO eje+clave (automático, HECHOS «regla general»; la retención acaba en
   *   el siguiente `daily` o `manual_ingest`: lo automático no dispara cálculo, §DYN.5.3).
   * - Abrir o renovar ⇒ encola `review_open` (§DYN.5.3/.9): cierra la ventana entre que el barrido escribió el
   *   pico y que el caso existe. Solo retiene, así que no adelanta ningún movimiento de mercado.
   *
   * §FRENO-RETENCION R1/R4: cerrar el vigente y dar de alta el nuevo van en UNA transacción (si el alta falla, el cierre se deshace y la
   * retención sigue), con candado por variante+eje. Encolar y «sin asentarse» van DESPUÉS de confirmar.
   *
   * §FRENO-RETENCION R5: con `retryOf` (decisión leída en una ronda anterior) lo único que se escribe es «cerrar + alta»; si cerraría sin
   * alta o el vigente está en edad de caducar, LANZA sin escribir y decide el barrido siguiente, con datos nuevos.
   *
   * Devuelve el id del caso abierto (o null). Idempotente por el `findFirst` de dedupe y la relectura bajo candado (SIN índice único).
   */
  async recordArbiterDecision(
    key: ReviewVariantKey,
    axis: PriceAxis,
    robust: RobustResult,
    decision: LockDecision,
    evidence?: EvidenceBrakeOpts,
    /** §FRENO-RETENCION R3/R5: solo si la decisión es VIEJA (la leyó una ronda anterior): cuándo se tomó. */
    retryOf?: Date,
  ): Promise<string | null> {
    let existing = await this.prisma.priceReviewCase.findFirst({
      where: { ...this.whereKey(key), axis, status: vigenteStatusWhere() },
      orderBy: { createdAt: 'desc' },
    });
    // §FRENO-RETENCION R1: un reintento usa una decisión de hace segundos; un caso que NACIÓ después (otra corrida vio algo más nuevo)
    // no se toca: ni se cierra ni se sustituye con lo viejo.
    if (retryOf && existing && existing.createdAt > retryOf) return existing.id;
    // §PRECIO-EVIDENCIA PE-8 (c): un caso vigente cuyo candidato ya no es la referencia de hoy (±10 %) se cierra solo, sin correo por carta.
    // §FRENO-RETENCION R1: ese cierre NO va solo: se aplaza a la transacción del alta del nuevo.
    let stale: { id: string } | null = null;
    if (existing && evidence?.resolveStale && decision.openCase) {
      const today = robust.robustMarketMxnCents ?? 0;
      if (today > 0 && Math.abs(existing.proposedMxnCents - today) * 100 > 10 * today) {
        stale = existing;
        existing = null; // sin caducidad y cadena nueva
      }
    }

    if (!decision.openCase) {
      // Mercado asentado para este eje ⇒ cierra el caso vigente, si lo hay.
      if (existing && retryOf) throw staleDecision('mercado asentado'); // R5
      if (existing) {
        await this.prisma.priceReviewCase.updateMany({
          where: { id: existing.id, status: vigenteStatusWhere() },
          data: { status: PriceReviewStatus.superseded, resolvedAt: new Date(), ...(evidence?.closeAction ? { resolvedAction: evidence.closeAction } : {}) },
        });
      }
      return null;
    }

    // Candidato que el candado detuvo (0 ⇒ sin mercado, caso de obsolescencia §PRE (f)).
    const proposed = robust.robustMarketMxnCents ?? 0;
    let stuck: StuckNotice | undefined; // FRENO-16: «sin asentarse» se anota al FINAL, con el caso vigente de la cadena

    // §FRENO-CADUCA: el freno retiene como máximo `PRICE_HOLD_MAX_DAYS`; con candidato estable publica y avisa.
    if (existing && !evidence?.noExpire && proposed > 0 && decision.conservedMxnCents != null && decision.conservedMxnCents > 0) {
      // R5: en edad de caducar, una decisión vieja ni libera ni renueva (⛔ no se llama a `holdExpiry`).
      const since = existing.chainStartedAt ?? existing.createdAt;
      if (retryOf && since instanceof Date && utcDayDiff(since, new Date()) >= PRICE_HOLD_MAX_DAYS) throw staleDecision('caso en edad de caducar');
      const expired = await this.holdExpiry(key, axis, existing, proposed, decision.conservedMxnCents);
      if (expired.outcome === 'closed') return null;
      if (expired.outcome === 'held') return existing.id;
      stuck = expired.stuck;
    }

    // Mismo candidato ⇒ nada que hacer (idempotente). Candidato distinto ⇒ el viejo pasa a `superseded` y nace otro `open`
    // (ARCHITECTURE §4.PRE (d), transición «llega un candidato nuevo»).
    if (existing && existing.proposedMxnCents === proposed) {
      if (stuck) await this.sendStuck(key, stuck, existing.id);
      return existing.id;
    }

    const prior = stale ?? existing;
    const chainStart = existing ? (existing.chainStartedAt ?? existing.createdAt) : null;
    const lockKey = JSON.stringify([key.cardId, key.productType, key.gradeKey, key.finish, key.cardProductId ?? null, key.sealedProductId ?? null, axis]);
    // §FRENO-RETENCION R1/R4: dentro, solo base de datos. Si el alta falla, el cierre se deshace con ella.
    const outcome = await this.prisma.$transaction(async (tx): Promise<{ id: string; born: boolean } | null> => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_REVIEW_GATE_NAMESPACE}::int, hashtext(${lockKey}))`;
      const closePrior = async (): Promise<boolean> => {
        const closed = await tx.priceReviewCase.updateMany({
          where: { id: prior!.id, status: vigenteStatusWhere() },
          data: { status: PriceReviewStatus.superseded, resolvedAt: new Date(), ...(stale ? { resolvedAction: 'evidence_resolved' } : {}) },
        });
        return closed.count === 1;
      };
      if (!prior) {
        // R4: sin caso previo se relee DENTRO del candado; si otra corrida ya lo abrió, no nace un segundo.
        const current = await tx.priceReviewCase.findFirst({
          where: { ...this.whereKey(key), axis, status: vigenteStatusWhere() },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        });
        if (current) return { id: current.id, born: false };
      }
      // §FRENO-CADUCA (carrera humano/barrido): el caso vigente se resolvió (a mano o por caducidad) DESPUÉS de que este barrido leyó
      // la base congelada. Decidir con ella abriría otro caso con la base vieja y resucitaría la retención: no-op (mañana reevalúa).
      if (!existing && decision.conservedMxnCents != null) {
        const justClosed = await tx.priceReviewCase.findFirst({
          where: {
            ...this.whereKey(key),
            axis,
            baselineMxnCents: decision.conservedMxnCents,
            resolvedAt: { gte: new Date(Date.now() - 5 * 60_000) },
            OR: [{ status: { in: [PriceReviewStatus.accepted, PriceReviewStatus.manual] } }, { resolvedAction: 'auto_expire' }],
          },
          select: { id: true },
        });
        if (justClosed) {
          if (stale && retryOf) throw staleDecision('guarda de 5 min'); // R5: cerraría sin alta
          if (stale) await closePrior(); // referencia vieja: el cierre va solo, como siempre
          return null;
        }
      }
      // Carrera humano/barrido: el dueño resolvió el caso entre la lectura y este cierre ⇒ no reabrir con la base vieja.
      if (prior && !(await closePrior())) return null;

      const born = new Date();
      const created = await tx.priceReviewCase.create({
        data: {
          ...this.whereKey(key),
          axis,
          proposedMxnCents: proposed,
          baselineMxnCents: decision.conservedMxnCents,
          jumpFactorMilli: decision.jumpFactorMilli,
          sourceCount: robust.sourceCount,
          familyCount: robust.familyCount,
          consensus: robust.consensus,
          quotesSnapshot: robust.quotes as unknown as object,
          status: PriceReviewStatus.open,
          // §FRENO-CADUCA: el caso que nace al sustituir a otro de la MISMA variante hereda su cadena; el primero = ahora.
          createdAt: born,
          chainStartedAt: chainStart ?? born,
        },
        select: { id: true },
      });
      return { id: created.id, born: true };
    }, BRAKE_TX);
    if (!outcome) return null;
    if (!outcome.born) return outcome.id;

    // §DYN.5.9: la venta de la variante pasa a retener YA (no al siguiente `daily`). Solo las variantes que lee el cuerpo
    // (sin producto separado ni sellado) y solo las piezas que ya tienen fila: una sin fila se precia en vivo, ya retenida.
    if (key.cardProductId == null && key.sealedProductId == null) {
      void this.listingPrices.enqueueVariant(
        'review_open',
        { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish },
        { onlyWithRow: true },
      );
    }
    if (stuck) await this.sendStuck(key, stuck, outcome.id);
    return outcome.id;
  }

  /** §PRECIO-EVIDENCIA PE-9: reprecia las piezas PROPIAS de las variantes cortadas tras la corrida que corta (sin esperar al `daily` de mañana). */
  async repriceVariants(variants: readonly { cardId: string; finish: Finish }[]): Promise<void> {
    for (const v of variants) {
      void this.listingPrices.enqueueVariant('manual_price', { cardId: v.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: v.finish });
    }
  }

  /**
   * FRENO-16 + §CORREOS-RESUMEN §2 C: «sin asentarse» ya no manda correo; deja UNA fila por cadena+edad (`entityId` = `nk`) con el
   * caso vigente, y el resumen de las 08:00 la cuenta. ⛔ Nunca lanza; el `Set` se marca DESPUÉS de escribir (si falla, el barrido
   * siguiente reintenta).
   */
  private async sendStuck(key: ReviewVariantKey, s: StuckNotice, caseId: string): Promise<void> {
    if (this.stuckNoticed.has(s.nk)) return;
    try {
      const done = await this.prisma.auditLog.findFirst({ where: { action: AUDIT_HOLD_STUCK, entityType: 'PriceReviewCase', entityId: s.nk }, select: { id: true } });
      if (!done) {
        await this.audit.log({
          action: AUDIT_HOLD_STUCK,
          entityType: 'PriceReviewCase',
          entityId: s.nk,
          after: { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish, caseId, fromCents: s.baseline, toCents: s.proposed, days: s.age },
        });
      }
      if (this.stuckNoticed.size >= 5000) this.stuckNoticed.clear(); // tope de memoria; la búsqueda previa cubre el resto
      this.stuckNoticed.add(s.nk);
    } catch (e) {
      this.logger.error(`freno de precios: no se pudo anotar «sin asentarse» (${e instanceof Error ? e.name : 'error'})`);
    }
  }

  /**
   * §FRENO-CADUCA (API_CONTRACT_FRENO_PRECIO) — 💰 caducidad del freno. Devuelve `closed` (caducó: caso `superseded/auto_expire`,
   * el candidato rige y queda anotado para el resumen), `held` (precio a mano vigente: el caso queda intacto, sin aviso) o `continue` (sigue la lógica
   * de siempre). Edad = días UTC desde `chainStartedAt`; estable = capturas diarias (una por día UTC, incluida la de hoy) ≥ 2 y
   * todas ±`PRICE_HOLD_STABLE_PCT` % de su mediana. El cierre es un `updateMany` condicionado a «vigente»: lo comparte con
   * `resolve()` (gana quien llega primero; el otro es no-op ⇒ 0 doble publicación, 1 sola fila). §CORREOS-RESUMEN §2 A: la fila
   * `pricing.hold_released` va en la MISMA transacción que el cierre (si no se escribe, no se cierra); el encolado, después.
   */
  private async holdExpiry(
    key: ReviewVariantKey,
    axis: PriceAxis,
    existing: { id: string; createdAt: Date; chainStartedAt: Date | null },
    proposed: number,
    baselineMxnCents: number,
  ): Promise<{ outcome: 'closed' | 'held' | 'continue'; stuck?: StuckNotice }> {
    const now = new Date();
    const start = existing.chainStartedAt ?? existing.createdAt;
    if (!(start instanceof Date)) return { outcome: 'continue' };
    const age = utcDayDiff(start, now);
    if (age < PRICE_HOLD_MAX_DAYS) return { outcome: 'continue' };

    const chain = await this.prisma.priceReviewCase.findMany({
      where: {
        ...this.whereKey(key),
        axis,
        proposedMxnCents: { gt: 0 },
        OR: [{ chainStartedAt: start }, { chainStartedAt: null, createdAt: { gte: start } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { createdAt: true, proposedMxnCents: true },
    });
    const byDay = new Map<string, number>();
    for (const c of chain) byDay.set(c.createdAt.toISOString().slice(0, 10), c.proposedMxnCents);
    byDay.set(now.toISOString().slice(0, 10), proposed); // la captura de hoy
    // FRENO-15: VENTANA de los últimos 3 días UTC (hoy y los 2 anteriores), no la cadena completa.
    const windowDays = [0, 1, 2].map((d) => new Date(now.getTime() - d * 86_400_000).toISOString().slice(0, 10));
    // FRENO-15/17: día SIN caso nacido ⇒ cuenta como captura el candidato vigente ese día (el del último caso nacido antes), porque
    // el caso sigue vigente solo mientras el barrido ve el MISMO candidato (otro distinto lo habría sustituido y nacido un caso).
    // La evidencia NO es `PriceReference`: el escritor diario es write-on-change (P-53 §2, `persistMarketReference`), un mercado plano
    // no deja fila diaria; la única señal diaria del barrido es el caso vigente. Solo días dentro de la cadena (≥ su inicio).
    const startDay = start.toISOString().slice(0, 10);
    const born = chain.map((c) => ({ day: c.createdAt.toISOString().slice(0, 10), cents: c.proposedMxnCents }));
    const candidateOn = (day: string): number | null => {
      let carried: number | null = null;
      for (const b of born) if (b.day <= day) carried = b.cents;
      return carried;
    };
    for (const d of windowDays) {
      if (byDay.has(d) || d < startDay) continue;
      const cents = candidateOn(d);
      if (cents != null) byDay.set(d, cents);
    }
    const inWindow = windowDays.filter((d) => byDay.has(d)).map((d) => byDay.get(d) as number);
    const stable = isStableCapture(inWindow, PRICE_HOLD_STABLE_PCT);
    const chainTag = `${key.cardId}:${key.productType}:${key.gradeKey}:${key.finish}:${start.toISOString()}`;

    // FRENO-5: el precio a mano gana ANTES de cualquier aviso.
    const manual = await this.manualPriceActive(key);
    if (!stable) {
      if (!manual && (age === PRICE_HOLD_MAX_DAYS || age === 7)) {
        return { outcome: 'continue', stuck: { nk: `price-hold-stuck:${chainTag}:${age}`, age, baseline: baselineMxnCents, proposed } };
      }
      return { outcome: 'continue' };
    }

    if (manual) return { outcome: 'held' };

    // Cierre condicionado + fila en UNA transacción (dentro, solo base de datos; lo que sale a red va después de confirmar).
    const claim = await this.prisma.$transaction(async (tx) => {
      const closed = await tx.priceReviewCase.updateMany({
        where: { id: existing.id, status: vigenteStatusWhere() },
        data: { status: PriceReviewStatus.superseded, resolvedAction: 'auto_expire', resolvedAt: now },
      });
      if (closed.count === 1) {
        await this.audit.log(
          {
            action: AUDIT_HOLD_RELEASED,
            entityType: 'PriceReviewCase',
            entityId: existing.id,
            after: { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish, fromCents: baselineMxnCents, toCents: proposed, days: age },
          },
          tx,
        );
      }
      return closed;
    });
    if (claim.count !== 1) return { outcome: 'closed' };// el dueño (o otro barrido) lo resolvió primero: no-op
    if (key.cardProductId == null && key.sealedProductId == null) {
      void this.listingPrices.enqueueVariant('manual_price', { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish });
    }
    return { outcome: 'closed' };
  }

  /** Precio a mano vigente: override tier 0 de la referencia, override de venta de la variante (M-30) o precio por pieza. */
  private async manualPriceActive(key: ReviewVariantKey): Promise<boolean> {
    const v = { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish };
    const { manualKeys } = await this.pricing.getReferencesBatchWithTier([v]);
    if (manualKeys.has(variantKey(v))) return true;
    const ov = await this.prisma.variantPriceOverride.findFirst({ where: { ...v, sellOverrideCents: { gt: 0 } }, select: { id: true } });
    if (ov) return true;
    const piece = await this.prisma.inventoryItem.findFirst({
      where: {
        ownerType: 'platform',
        cardId: key.cardId,
        productType: key.productType,
        finish: key.finish,
        listPriceCents: { gt: 0 },
        status: { notIn: ['withdrawn', 'shipped', 'delivered', 'lost', 'damaged'] },
      },
      select: { id: true },
    });
    return piece != null;
  }

  /**
   * v1.91⟨precios⟩ (M-75, §PRE.C/5, criterio 875) — GATE DE COMPRA: ¿qué variantes RAW (set_base,
   * `cardProductId=null`) tienen caso VIGENTE (`open` o `kept`, v1.114 §DYN.5.9)? Devuelve claves en formato
   * `variantKey` (`cardId|productType|gradeKey|finish`) para que el cotizador de compra las ponga en «precio
   * pendiente» (misma forma que §BMK.3) y NUNCA pague sobre un valor que el candado detuvo. 💰 DINERO.
   */
  async vigenteCaseVariantKeySet(
    keys: { cardId: string; productType: ProductType; gradeKey: string; finish: Finish }[],
  ): Promise<Set<string>> {
    const out = new Set<string>();
    if (keys.length === 0) return out;
    const rows = await this.prisma.priceReviewCase.findMany({
      where: {
        status: vigenteStatusWhere(),
        OR: keys.map((k) => ({
          cardId: k.cardId,
          productType: k.productType,
          gradeKey: k.gradeKey,
          finish: k.finish,
          cardProductId: null,
          sealedProductId: null,
        })),
      },
      select: { cardId: true, productType: true, gradeKey: true, finish: true },
    });
    for (const r of rows) out.add(variantKey(r));
    return out;
  }

  /**
   * `GET /admin/pricing/review-queue` — read-only, paginado. `status` ya viene parseado (vacío ⇒ `open`,
   * CLASE E) y `axis` opcional. Respuesta `{ data, total, counts: { open } }` (§PRE.E).
   */
  async getQueue(opts: {
    status: PriceReviewStatus;
    axis?: PriceAxis;
    page?: number;
    pageSize?: number;
  }): Promise<{ data: PriceReviewCaseDTO[]; total: number; counts: { open: number } }> {
    const page = Math.max(1, Math.floor(opts.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Math.floor(opts.pageSize ?? 50)));
    const where = { status: opts.status, ...(opts.axis ? { axis: opts.axis } : {}) };
    const [rows, total, openCount] = await Promise.all([
      this.prisma.priceReviewCase.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.priceReviewCase.count({ where }),
      this.prisma.priceReviewCase.count({ where: { status: PriceReviewStatus.open } }),
    ]);
    const cardIds = [...new Set(rows.map((r) => r.cardId))];
    const cards =
      cardIds.length === 0
        ? []
        : await this.prisma.card.findMany({
            where: { id: { in: cardIds } },
            select: { id: true, name: true, number: true, set: { select: { name: true } } },
          });
    const cardById = new Map(cards.map((c) => [c.id, c]));
    const data = rows.map((r) => toPriceReviewCaseDTO(r, cardById.get(r.cardId)));
    return { data, total, counts: { open: openCount } };
  }

  /**
   * `POST /admin/pricing/review-queue/:id/resolve` (§PRE.F). Guarda de estado (409 si no `open`),
   * `manual` exige precio (422), delega en el override tier 0. Audita (criterio 877).
   */
  async resolve(
    id: string,
    action: ReviewAction,
    manualPriceMxnCents: number | undefined,
    actorUserId: string,
  ): Promise<{ status: PriceReviewStatus }> {
    if (!REVIEW_ACTIONS.includes(action)) {
      throw BusinessException.validation(
        ErrorCode.PRICE_REVIEW_INVALID_ACTION,
        `action "${action}" no válida. Permitidas: ${REVIEW_ACTIONS.join(', ')}.`,
        { field: 'action', allowed: [...REVIEW_ACTIONS] },
      );
    }
    if (action === 'manual' && !(Number.isInteger(manualPriceMxnCents) && (manualPriceMxnCents as number) > 0)) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'action "manual" exige manualPriceMxnCents (entero > 0).',
        { field: 'manualPriceMxnCents' },
      );
    }

    const theCase = await this.prisma.priceReviewCase.findUnique({ where: { id } });
    if (!theCase) throw BusinessException.notFound('NOT_FOUND', `El caso ${id} no existe.`);

    // ⭐ v1.91⟨precios⟩ errata E (techlead, money-safe) — NO se puede ACEPTAR un caso sin precio de
    // mercado. Un caso de «0 quotes frescas pero había base» se abre con `proposedMxnCents=0`
    // (`recordArbiterDecision`, `robust-market` cand==null); aceptarlo publicaría una fila de mercado en
    // $0 (precio-basura deflacionario). `keep` (conserva el último sano) y `manual` (exige `>0`) siguen
    // válidos — son las salidas correctas para ese caso. Antes del `tx`: no se reclama ni se resuelve.
    if (action === 'accept' && !(theCase.proposedMxnCents > 0)) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'No se puede aceptar un caso sin precio de mercado (propuesto 0): usa «Conservar» o «Precio a mano».',
        { field: 'proposedMxnCents' },
      );
    }

    const newStatus: PriceReviewStatus =
      action === 'accept'
        ? PriceReviewStatus.accepted
        : action === 'keep'
          ? PriceReviewStatus.kept
          : PriceReviewStatus.manual;

    // ⭐ v1.91⟨precios⟩ errata (cuestión A, techlead — DINERO) — RECLAMAR ANTES DE ESCRIBIR, en UNA
    // transacción. El código previo aplicaba el override ANTES de la guarda de estado, así que un 2º
    // POST `manual` (doble submit o carrera) ESCRIBÍA el precio y RECIÉN devolvía 409. Ahora la guarda
    // (`updateMany where status=open`, `count===1`) corre PRIMERO dentro de la tx: el perdedor
    // (`count=0`) lanza CONFLICT y la tx **revierte sin escribir precio**. El ganador escribe. 💰 El
    // perdedor NUNCA toca el precio.
    let resolvedPriceRefId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const guard = await tx.priceReviewCase.updateMany({
        where: { id, status: PriceReviewStatus.open },
        data: { status: newStatus, resolvedAction: action, resolvedByUserId: actorUserId, resolvedAt: new Date() },
      });
      if (guard.count !== 1) {
        const current = await tx.priceReviewCase.findUnique({ where: { id }, select: { status: true, resolvedAt: true } });
        throw BusinessException.conflict(
          'CONFLICT',
          'Este caso de revisión ya fue resuelto y no puede resolverse de nuevo.',
          { status: current?.status ?? theCase.status, resolvedAt: current?.resolvedAt ?? null },
        );
      }
      if (action === 'manual') {
        // El ÚNICO que fija tier-0 (congela la variante hasta que el dueño quite el override, §4.27f-2).
        const { ref } = await this.pricing.applyManualOverride({
          cardId: theCase.cardId,
          productType: theCase.productType,
          gradeKey: theCase.gradeKey,
          finish: theCase.finish,
          priceMxnCents: manualPriceMxnCents as number,
          tx,
        });
        resolvedPriceRefId = ref.id;
      } else if (action === 'accept') {
        // ⭐ errata cuestión B (§PRE.F / §4.PRE (d)): `accept` promueve una `PriceReference` ROBUSTA
        // NO-manual (NUNCA `source='manual'`) ⇒ el barrido SIGUE arbitrando la variante. Fuente = la
        // representativa de la mediana (admitida, de las quotes del caso).
        const { ref } = await this.pricing.promoteRobustReference({
          cardId: theCase.cardId,
          productType: theCase.productType,
          gradeKey: theCase.gradeKey,
          finish: theCase.finish,
          priceMxnCents: theCase.proposedMxnCents,
          source: representativeSourceOf(theCase.quotesSnapshot, theCase.proposedMxnCents),
          tx,
        });
        resolvedPriceRefId = ref.id;
      }
      if (resolvedPriceRefId != null) {
        await tx.priceReviewCase.update({ where: { id }, data: { resolvedPriceRefId } });
      }
    }, { timeout: PRICE_WRITE_INGEST_TX_TIMEOUT_MS, maxWait: 10_000 }); // IMP-1 (qa): `accept` toma el candado de precios COMPARTIDO; espera al lote exclusivo (≤ 60 s)

    await this.audit.log({
      actorUserId,
      action: 'pricing.review.resolve',
      entityType: 'PriceReviewCase',
      entityId: id,
      before: { status: 'open', proposedMxnCents: theCase.proposedMxnCents, baselineMxnCents: theCase.baselineMxnCents },
      after: { status: newStatus, action, manualPriceMxnCents: manualPriceMxnCents ?? null, resolvedPriceRefId },
    });

    return { status: newStatus };
  }
}

// ─────────────────────────────── DTO (§PRE.D) ───────────────────────────────
export interface PriceReviewCaseDTO {
  id: string;
  card: { id: string; name: string; setName: string; number: string };
  finish: Finish;
  productType: ProductType;
  gradeKey: string;
  cardProductId?: string | null;
  sealedProductId?: string | null;
  axis: PriceAxis;
  proposedMxnCents: number;
  baselineMxnCents: number | null;
  jumpFactorMilli: number;
  sourceCount: number;
  familyCount: number;
  consensus: boolean;
  quotes: QuoteSnapshot[];
  status: PriceReviewStatus;
  resolvedAction?: ReviewAction | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
}

type PriceReviewCaseRow = {
  id: string;
  cardId: string;
  productType: ProductType;
  gradeKey: string;
  finish: Finish;
  cardProductId: string | null;
  sealedProductId: string | null;
  axis: PriceAxis;
  proposedMxnCents: number;
  baselineMxnCents: number | null;
  jumpFactorMilli: number;
  sourceCount: number;
  familyCount: number;
  consensus: boolean;
  quotesSnapshot: unknown;
  status: PriceReviewStatus;
  resolvedAction: string | null;
  resolvedByUserId: string | null;
  resolvedAt: Date | null;
  createdAt: Date;
};

export function toPriceReviewCaseDTO(
  r: PriceReviewCaseRow,
  card?: { id: string; name: string; number: string; set: { name: string } },
): PriceReviewCaseDTO {
  return {
    id: r.id,
    card: {
      id: r.cardId,
      name: card?.name ?? '',
      setName: card?.set?.name ?? '',
      number: card?.number ?? '',
    },
    finish: r.finish,
    productType: r.productType,
    gradeKey: r.gradeKey,
    cardProductId: r.cardProductId,
    sealedProductId: r.sealedProductId,
    axis: r.axis,
    proposedMxnCents: r.proposedMxnCents,
    baselineMxnCents: r.baselineMxnCents,
    jumpFactorMilli: r.jumpFactorMilli,
    sourceCount: r.sourceCount,
    familyCount: r.familyCount,
    consensus: r.consensus,
    quotes: (Array.isArray(r.quotesSnapshot) ? r.quotesSnapshot : []) as QuoteSnapshot[],
    status: r.status,
    resolvedAction: (r.resolvedAction as ReviewAction | null) ?? null,
    resolvedBy: r.resolvedByUserId,
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}
