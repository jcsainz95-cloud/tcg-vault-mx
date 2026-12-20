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
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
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
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { appUrl, ctaRows, eyebrowRow, headingRow, mailShell, proseRow, spacerRow } from '../buylist/mail-shell';
import { OWNER_SELECT, isOwnerAccount } from '../spend-alerts/owner';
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

/** Correo «sin asentarse» diferido al final del barrido de la variante (FRENO-16). */
interface StuckNotice {
  nk: string;
  age: number;
  baseline: number;
  proposed: number;
}

@Injectable()
export class PriceReviewService {
  private readonly logger = new Logger(PriceReviewService.name);
  /** Avisos «sin asentarse» ya emitidos por este proceso (el correo además lleva `Idempotency-Key` del proveedor). */
  private readonly stuckNoticed = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly pricing: PricingService,
    // v1.114 (§DYN.5.9): abrir o renovar un caso encola `review_open` (solo las piezas con fila de la variante). OBLIGATORIO
    // (TL-DYN-4, misma clase que TL-DSC-5): sin él, un caso abierto no retendría la venta hasta el siguiente `daily`, en silencio.
    private readonly listingPrices: ListingPriceService,
    // §FRENO-CADUCA: aviso al dueño. Opcional: sin puerto de correo el freno funciona igual.
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
  ) {}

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
   * Devuelve el id del caso abierto (o null). Idempotente por el `findFirst` de dedupe (doctrina de la
   * casa, SIN índice único).
   */
  async recordArbiterDecision(
    key: ReviewVariantKey,
    axis: PriceAxis,
    robust: RobustResult,
    decision: LockDecision,
    evidence?: EvidenceBrakeOpts,
  ): Promise<string | null> {
    let existing = await this.prisma.priceReviewCase.findFirst({
      where: { ...this.whereKey(key), axis, status: vigenteStatusWhere() },
      orderBy: { createdAt: 'desc' },
    });
    // §PRECIO-EVIDENCIA PE-8 (c): un caso vigente cuyo candidato ya no es la referencia de hoy (±10 %) se cierra solo, sin correo por carta.
    if (existing && evidence?.resolveStale && decision.openCase) {
      const today = robust.robustMarketMxnCents ?? 0;
      if (today > 0 && Math.abs(existing.proposedMxnCents - today) * 100 > 10 * today) {
        const closed = await this.prisma.priceReviewCase.updateMany({
          where: { id: existing.id, status: vigenteStatusWhere() },
          data: { status: PriceReviewStatus.superseded, resolvedAction: 'evidence_resolved', resolvedAt: new Date() },
        });
        if (closed.count !== 1) return null;
        existing = null;
      }
    }

    if (!decision.openCase) {
      // Mercado asentado para este eje ⇒ cierra el caso vigente, si lo hay.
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
    let stuck: StuckNotice | undefined; // FRENO-16: el correo «sin asentarse» sale al FINAL, con el caso vigente de la cadena

    // §FRENO-CADUCA: el freno retiene como máximo `PRICE_HOLD_MAX_DAYS`; con candidato estable publica y avisa.
    if (existing && !evidence?.noExpire && proposed > 0 && decision.conservedMxnCents != null && decision.conservedMxnCents > 0) {
      const expired = await this.holdExpiry(key, axis, existing, proposed, decision.conservedMxnCents);
      if (expired.outcome === 'closed') return null;
      if (expired.outcome === 'held') return existing.id;
      stuck = expired.stuck;
    }

    if (existing) {
      // Mismo candidato ⇒ nada que hacer (idempotente). Candidato distinto ⇒ el viejo pasa a
      // `superseded` y nace otro `open` (ARCHITECTURE §4.PRE (d), transición «llega un candidato nuevo»).
      if (existing.proposedMxnCents === proposed) {
        if (stuck) await this.sendStuck(key, stuck, existing.id);
        return existing.id;
      }
      const sup = await this.prisma.priceReviewCase.updateMany({
        where: { id: existing.id, status: vigenteStatusWhere() },
        data: { status: PriceReviewStatus.superseded, resolvedAt: new Date() },
      });
      // Carrera humano/barrido: el dueño resolvió el caso entre la lectura y este cierre ⇒ no reabrir con la base vieja.
      if (sup.count !== 1) return null;
    }

    // §FRENO-CADUCA (carrera humano/barrido): el caso vigente se resolvió (a mano o por caducidad) DESPUÉS de que este barrido leyó
    // la base congelada. Decidir con ella abriría otro caso con la base vieja y resucitaría la retención: no-op (mañana reevalúa).
    if (!existing && decision.conservedMxnCents != null) {
      const justClosed = await this.prisma.priceReviewCase.findFirst({
        where: {
          ...this.whereKey(key),
          axis,
          baselineMxnCents: decision.conservedMxnCents,
          resolvedAt: { gte: new Date(Date.now() - 5 * 60_000) },
          OR: [{ status: { in: [PriceReviewStatus.accepted, PriceReviewStatus.manual] } }, { resolvedAction: 'auto_expire' }],
        },
        select: { id: true },
      });
      if (justClosed) return null;
    }

    const born = new Date();
    const created = await this.prisma.priceReviewCase.create({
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
        chainStartedAt: existing ? (existing.chainStartedAt ?? existing.createdAt) : born,
      },
      select: { id: true },
    });
    // §DYN.5.9: la venta de la variante pasa a retener YA (no al siguiente `daily`). Solo las variantes que lee el cuerpo
    // (sin producto separado ni sellado) y solo las piezas que ya tienen fila: una sin fila se precia en vivo, ya retenida.
    if (key.cardProductId == null && key.sealedProductId == null) {
      void this.listingPrices.enqueueVariant(
        'review_open',
        { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish },
        { onlyWithRow: true },
      );
    }
    if (stuck) await this.sendStuck(key, stuck, created.id);
    return created.id;
  }

  /** §PRECIO-EVIDENCIA PE-9: reprecia las piezas PROPIAS de las variantes cortadas tras la corrida que corta (sin esperar al `daily` de mañana). */
  async repriceVariants(variants: readonly { cardId: string; finish: Finish }[]): Promise<void> {
    for (const v of variants) {
      void this.listingPrices.enqueueVariant('manual_price', { cardId: v.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: v.finish });
    }
  }

  /** FRENO-16: correo «sin asentarse», una vez por cadena+edad por proceso (y `Idempotency-Key` del proveedor), con el caso vigente. */
  private async sendStuck(key: ReviewVariantKey, s: StuckNotice, caseId: string): Promise<void> {
    if (this.stuckNoticed.has(s.nk)) return;
    if (this.stuckNoticed.size >= 5000) this.stuckNoticed.clear(); // tope de memoria; la `Idempotency-Key` cubre el resto
    this.stuckNoticed.add(s.nk);
    await this.noticeOwner(key, s.nk, 'Precio retenido sin asentarse', `lleva ${s.age} días retenido y el mercado aún no se asienta`, s.baseline, s.proposed, s.age, caseId);
  }

  /**
   * §FRENO-CADUCA (API_CONTRACT_FRENO_PRECIO) — 💰 caducidad del freno. Devuelve `closed` (caducó: caso `superseded/auto_expire`,
   * el candidato rige y se avisó), `held` (precio a mano vigente: el caso queda intacto, sin aviso) o `continue` (sigue la lógica
   * de siempre). Edad = días UTC desde `chainStartedAt`; estable = capturas diarias (una por día UTC, incluida la de hoy) ≥ 2 y
   * todas ±`PRICE_HOLD_STABLE_PCT` % de su mediana. El cierre es un `updateMany` condicionado a «vigente»: lo comparte con
   * `resolve()` (gana quien llega primero; el otro es no-op ⇒ 0 doble publicación, 1 solo correo).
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

    // FRENO-5: el precio a mano gana ANTES de cualquier correo.
    const manual = await this.manualPriceActive(key);
    if (!stable) {
      if (!manual && (age === PRICE_HOLD_MAX_DAYS || age === 7)) {
        return { outcome: 'continue', stuck: { nk: `price-hold-stuck:${chainTag}:${age}`, age, baseline: baselineMxnCents, proposed } };
      }
      return { outcome: 'continue' };
    }

    if (manual) return { outcome: 'held' };

    const claim = await this.prisma.priceReviewCase.updateMany({
      where: { id: existing.id, status: vigenteStatusWhere() },
      data: { status: PriceReviewStatus.superseded, resolvedAction: 'auto_expire', resolvedAt: now },
    });
    if (claim.count !== 1) return { outcome: 'closed' };// el dueño (o otro barrido) lo resolvió primero: no-op
    if (key.cardProductId == null && key.sealedProductId == null) {
      void this.listingPrices.enqueueVariant('manual_price', { cardId: key.cardId, productType: key.productType, gradeKey: key.gradeKey, finish: key.finish });
    }
    await this.noticeOwner(key, `price-hold-expire:${chainTag}`, 'Precio retenido liberado', `se publicó el precio nuevo tras ${age} días de retención`, baselineMxnCents, proposed, age);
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

  /** Correo al dueño (idempotente por `idempotencyKey`). Nunca lanza: un fallo de correo no deshace el cierre. */
  private async noticeOwner(key: ReviewVariantKey, idempotencyKey: string, subject: string, what: string, baseCents: number, newCents: number, days: number, caseId?: string): Promise<void> {
    try {
      if (!this.mail) return;
      const owners = (await this.prisma.user.findMany({ where: { isOwner: true }, select: OWNER_SELECT })).filter((u) => isOwnerAccount(u));
      if (owners.length === 0) {
        this.logger.error(`freno de precios: sin cuenta de dueño con correo a quién avisar (${idempotencyKey})`);
        return;
      }
      const card = await this.prisma.card.findUnique({ where: { id: key.cardId }, select: { name: true, number: true, set: { select: { name: true } } } });
      const mxn = (c: number): string => `MX$${String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(c % 100).padStart(2, '0')}`;
      const name = card ? `${card.name} ${card.number} (${card.set.name})` : key.cardId;
      const text = `${name}, ${key.finish}: ${what}. Precio retenido: ${mxn(baseCents)}. Precio del mercado hoy: ${mxn(newCents)}. Días: ${days}.${caseId ? ` Caso: ${caseId}.` : ''} Si no estás de acuerdo, pon un «Precio a mano» en Precios por revisar.`;
      // Enlace a la página del panel (SDX-I-8: sin consulta ni token); el ancla lleva a «Precios por revisar». Solo si hay caso vigente.
      const url = caseId ? appUrl('admin/m10', 'es') : undefined;
      const html = mailShell({
        locale: 'es',
        title: subject,
        preheader: text.slice(0, 90),
        blocks: [eyebrowRow('PRECIOS', null), headingRow(subject, 22), spacerRow(24), proseRow(text), ...(url ? [spacerRow(16), ctaRows(`${url}#precios-por-revisar`, 'Ver precios por revisar')] : [])],
        footerWhy: 'Aviso interno para el dueño de la tienda.',
      });
      for (const o of owners) await this.mail.send({ to: o.email as string, subject, html, text, idempotencyKey });
    } catch (e) {
      this.logger.error(`freno de precios: aviso al dueño falló (${e instanceof Error ? e.name : 'error'})`);
    }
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
