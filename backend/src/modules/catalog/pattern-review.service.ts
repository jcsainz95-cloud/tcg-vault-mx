import { Injectable } from '@nestjs/common';
import { Finish, InventoryStatus, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { SettingsService } from '../settings/settings.service';
import { ListingPriceService } from '../pricing/listing-price.service';
import { PricingService } from '../pricing/pricing.service';
import type { SaleItem } from '../pricing/sale-decision.service';
import { notifyStockChange } from '../pricing/stock-change';
import { SEALED_SALE_PRICE_INCLUDE } from '../../common/money';
import { PATTERN_FINISH } from '../../common/variant-product';
import { costSkuKeyOf } from '../inventory/cost-capture';
import { lockCostFloorExclusive } from '../pricing/cost-floor.service';
import { PatternDTO, patternDtoOf } from '../../common/card-version';

/** §BALL (API_CONTRACT_BALL §5): acciones de bitácora. Una pieza con cualquiera de las dos SALE de la lista. */
export const PATTERN_REVIEWED_ACTION = 'inventory.pattern_reviewed';
export const PATTERN_SET_ACTION = 'inventory.pattern_set';
export const PATTERN_REVERTED_ACTION = 'inventory.pattern_reverted';
export const PATTERN_REVIEW_MAX_LIMIT = 100;

export interface PatternReviewOption {
  pattern: PatternDTO;
  cardProductId: number;
  /** I2 (CB-15): PRECIO DE VENTA que tendría la pieza con esa versión (idioma, diales, redondeo de `ListingPriceService`), no el mercado. */
  salePriceCents: number | null;
}
export interface PatternReviewItem {
  itemId: string;
  folio: string;
  cardId: string;
  name: string;
  setCode: string;
  number: string;
  language: string;
  finish: Finish;
  status: InventoryStatus;
  unitPriceCents: number | null;
  reason: 'reverse_in_pattern_set' | 'disguised_holofoil';
  /** `reverse_holo ∈ availableFinishes` de la carta; `false` (ASC) ⇒ la pantalla no ofrece «Es normal». */
  reverseNormal: boolean;
  options: PatternReviewOption[];
}
export interface PatternReviewList {
  items: PatternReviewItem[];
  nextCursor: string | null;
  totals: { total: number; bySet: Record<string, number> };
  customerOwnedExcluded: number;
}
export interface PatternSetResult {
  itemId: string;
  folio: string;
  from: { cardProductId: number | null; finish: Finish };
  to: { cardProductId: number | null; finish: Finish };
  unitPriceCents: number | null;
  priceRefreshQueued: boolean;
}

/** I1 (CB-14): el ÚLTIMO evento de revisión de la pieza (`pattern_reviewed|pattern_set|pattern_reverted`); sin evento ⇒ `pattern_reverted` (cuenta como «sin decisión»). */
const LAST_REVIEW_EVENT = Prisma.sql`COALESCE((SELECT a."action" FROM "AuditLog" a WHERE a."entityId" = i."id" AND a."action" IN ('${Prisma.raw(PATTERN_REVIEWED_ACTION)}', '${Prisma.raw(PATTERN_SET_ACTION)}', '${Prisma.raw(PATTERN_REVERTED_ACTION)}') ORDER BY a."createdAt" DESC, a."id" DESC LIMIT 1), '${Prisma.raw(PATTERN_REVERTED_ACTION)}')`;

/** Piezas candidatas (§5): plataforma, raw, sin versión, reverse|holofoil, en existencia, de una carta con ≥ 1 producto con patrón, sin decisión vigente (último evento ausente o `pattern_reverted`). */
const CANDIDATE_WHERE = (owner: 'platform' | 'customer') => Prisma.sql`
  i."productType" = 'raw' AND i."cardProductId" IS NULL AND i."finish" IN ('reverse_holo', 'holofoil') AND i."status" IN ('in_stock', 'listed')
  AND ${owner === 'platform' ? Prisma.sql`i."ownerType" = 'platform'` : Prisma.sql`i."ownerType" <> 'platform'`}
  AND EXISTS (SELECT 1 FROM "CardProduct" cp WHERE cp."cardId" = i."cardId" AND cp."kind" = 'variant'::"CardProductKind" AND cp."pattern" IS NOT NULL)
  AND ${LAST_REVIEW_EVENT} = '${Prisma.raw(PATTERN_REVERTED_ACTION)}'`;

/**
 * §BALL (API_CONTRACT_BALL §5) — lista de revisión manual y reclasificación por pieza, SOLO `super_admin`. Nada automático: ningún job toca `cardProductId` ni
 * `finish` de una pieza. Las piezas de clientes en bóveda no entran (se cuentan). Modelo: `finish-review.service.ts`.
 */
@Injectable()
export class PatternReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly settings: SettingsService,
    private readonly listingPrice: ListingPriceService,
    private readonly pricing: PricingService,
  ) {}

  /** `GET /admin/inventory/pattern-review?setCode=&pattern=&cursor=&limit≤100`. Orden: `listed` primero, luego `folio`; cursor = `<rango>|<folio>`. */
  async list(q: { setCode?: string; pattern?: string; cursor?: string; limit?: number }): Promise<PatternReviewList> {
    const limit = Math.min(PATTERN_REVIEW_MAX_LIMIT, Math.max(1, Math.trunc(q.limit ?? 50)));
    let after: { rank: number; folio: string } | null = null;
    if (q.cursor) {
      const m = /^([01])\|(.+)$/.exec(q.cursor);
      if (!m) throw BusinessException.validation('VALIDATION_ERROR', 'Invalid cursor');
      after = { rank: Number(m[1]), folio: m[2] };
    }
    const filters = Prisma.sql`
      ${q.setCode ? Prisma.sql`AND c."setId" IN (SELECT cs."id" FROM "CardSet" cs WHERE COALESCE(cs."ptcgoCode", cs."externalId") = ${q.setCode})` : Prisma.empty}
      ${q.pattern ? Prisma.sql`AND EXISTS (SELECT 1 FROM "CardProduct" cp2 WHERE cp2."cardId" = i."cardId" AND cp2."kind" = 'variant'::"CardProductKind" AND cp2."pattern" = ${q.pattern})` : Prisma.empty}`;
    const [totals, excluded, rows] = await Promise.all([
      this.prisma.$queryRaw<{ setCode: string; n: number }[]>(Prisma.sql`
        SELECT COALESCE(s."ptcgoCode", s."externalId") AS "setCode", COUNT(*)::int AS n
        FROM "InventoryItem" i JOIN "Card" c ON c."id" = i."cardId" JOIN "CardSet" s ON s."id" = c."setId"
        WHERE ${CANDIDATE_WHERE('platform')} ${filters} GROUP BY 1`),
      this.prisma.$queryRaw<{ n: number }[]>(Prisma.sql`
        SELECT COUNT(*)::int AS n FROM "InventoryItem" i JOIN "Card" c ON c."id" = i."cardId" WHERE ${CANDIDATE_WHERE('customer')} ${filters}`),
      this.prisma.$queryRaw<{ id: string; rank: number; folio: string }[]>(Prisma.sql`
        SELECT i."id", (CASE WHEN i."status" = 'listed' THEN 0 ELSE 1 END) AS "rank", i."folio"
        FROM "InventoryItem" i JOIN "Card" c ON c."id" = i."cardId"
        WHERE ${CANDIDATE_WHERE('platform')} ${filters}
          ${after ? Prisma.sql`AND ((CASE WHEN i."status" = 'listed' THEN 0 ELSE 1 END), i."folio") > (${after.rank}::int, ${after.folio})` : Prisma.empty}
        ORDER BY "rank", i."folio" LIMIT ${limit + 1}`),
    ]);
    const page = rows.slice(0, limit);
    const items = await this.hydrate(page.map((r) => r.id));
    const order = new Map(page.map((r, i) => [r.id, i]));
    items.sort((a, b) => order.get(a.itemId)! - order.get(b.itemId)!);
    const last = page[page.length - 1];
    const bySet: Record<string, number> = Object.create(null); // BALL-S3: sin prototipo (un código de set raro no choca con `Object.prototype`)
    for (const t of totals) bySet[t.setCode] = t.n;
    return {
      items,
      nextCursor: rows.length > limit && last ? `${last.rank}|${last.folio}` : null,
      totals: { total: totals.reduce((a, t) => a + t.n, 0), bySet },
      customerOwnedExcluded: excluded[0]?.n ?? 0,
    };
  }

  private async hydrate(ids: string[]): Promise<PatternReviewItem[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.inventoryItem.findMany({
      where: { id: { in: ids } },
      include: { card: { include: { set: true } }, listingPrice: { select: { unitPriceCents: true } }, ...SEALED_SALE_PRICE_INCLUDE },
    });
    const patterns = await this.pricing.findPatternStampRefs([...new Set(rows.map((r) => r.cardId))]);
    // I2 (CB-15): «Quedaría en» = el precio de VENTA (idioma y diales) por el cuerpo único, una consulta por código de patrón (ids reales, sin repetir dentro de la llamada).
    const dials = await this.settings.getIvaDials();
    const sale = new Map<string, number | null>(); // `${itemId}|${cardProductId}`
    const codes = new Set<string>();
    for (const r of rows) for (const p of patterns.get(r.cardId) ?? []) codes.add(p.pattern!.code);
    for (const code of codes) {
      const hypo = rows.flatMap((r) => {
        const ref = (patterns.get(r.cardId) ?? []).find((p) => p.pattern!.code === code);
        return ref ? [{ item: r, productId: ref.productId, sale: { ...(r as SaleItem), finish: PATTERN_FINISH, cardProductId: ref.productId } as SaleItem }] : [];
      });
      const priced = await this.listingPrice.previewLive(hypo.map((h) => h.sale), dials);
      for (const h of hypo) {
        const s = priced.get(h.item.id);
        sale.set(`${h.item.id}|${h.productId}`, s?.kind === 'priced' ? s.decision.unitPriceCents : null);
      }
    }
    return rows.map((r) => ({
      itemId: r.id,
      folio: r.folio,
      cardId: r.cardId,
      name: r.card.name,
      setCode: r.card.set?.ptcgoCode ?? r.card.set?.externalId ?? '',
      number: r.card.number,
      language: r.language,
      finish: r.finish,
      status: r.status,
      unitPriceCents: r.listingPrice?.unitPriceCents ?? null,
      reason: r.finish === 'holofoil' ? ('disguised_holofoil' as const) : ('reverse_in_pattern_set' as const),
      reverseNormal: (r.card.availableFinishes as Finish[]).includes(PATTERN_FINISH),
      options: (patterns.get(r.cardId) ?? []).map((p) => ({ pattern: patternDtoOf(p)!, cardProductId: p.productId, salePriceCents: sale.get(`${r.id}|${p.productId}`) ?? null })),
    }));
  }

  /** `POST /admin/inventory/items/:id/pattern` (reclasificar, «es normal/Holofoil») o `{ revert: true }` (I1, CB-14). */
  async setPattern(
    itemId: string,
    input: { pattern?: string | null; expectedCardProductId: number | null; confirmNormal?: boolean; revert?: boolean },
    user: { id: string; role: Role },
  ): Promise<PatternSetResult> {
    const revert = input.revert === true;
    const { expectedCardProductId, confirmNormal } = input;
    if (revert && input.pattern !== undefined) throw BusinessException.validation('VALIDATION_ERROR', 'revert does not take a pattern', { field: 'pattern' });
    if (!revert && input.pattern === undefined) throw BusinessException.validation('VALIDATION_ERROR', 'pattern is required', { field: 'pattern' });
    const pattern = revert ? null : (input.pattern as string | null);
    if (!revert && pattern === null && confirmNormal !== true) throw BusinessException.validation('VALIDATION_ERROR', 'pattern null requires confirmNormal:true', { field: 'confirmNormal' });

    for (let attempt = 0; ; attempt++) {
      try {
        return await this.setPatternOnce(itemId, { pattern, revert, expectedCardProductId, confirmNormal }, user);
      } catch (e) {
        if (e instanceof SkuMoved && attempt < 3) continue;
        if (e instanceof SkuMoved) throw BusinessException.conflict('STALE', 'The version of this piece changed', { itemId });
        throw e;
      }
    }
  }

  private async setPatternOnce(
    itemId: string,
    input: { pattern: string | null; revert: boolean; expectedCardProductId: number | null; confirmNormal?: boolean },
    user: { id: string; role: Role },
  ): Promise<PatternSetResult> {
    const { pattern, revert, expectedCardProductId } = input;
    const head = await this.prisma.inventoryItem.findUnique({ where: { id: itemId }, select: { cardId: true, ownerType: true, productType: true, finish: true, language: true, cardProductId: true } });
    if (!head) throw BusinessException.notFound();
    if (head.ownerType !== 'platform') throw BusinessException.validation('CUSTOMER_PIECE', 'Customer-owned pieces are not reclassified', { itemId });
    if (head.productType !== 'raw') throw BusinessException.validation('VALIDATION_ERROR', 'Only raw pieces have patterns', { itemId });
    // CB-21 (BALL-33): una pieza `normal` no se reclasifica a patrón ni se revisa.
    if (!revert && head.finish === 'normal') throw BusinessException.validation('PATTERN_FINISH_MISMATCH', 'A normal piece has no pattern review', { itemId, finish: head.finish });

    // Producto destino (lectura; se vuelve a exigir dentro con la pieza bloqueada).
    let target: { productId: number; internalId: string } | null = null;
    if (pattern !== null) {
      const ref = ((await this.pricing.findPatternStampRefs([head.cardId])).get(head.cardId) ?? []).find((p) => p.pattern!.code === pattern);
      if (!ref) throw BusinessException.validation('PATTERN_NOT_FOUND', 'That pattern does not exist for this card', { pattern });
      target = { productId: ref.productId, internalId: ref.internalId };
    }
    // Precio destino ANTES de la transacción (lectura lenta): la pieza hipotética con su nueva versión.
    let targetPrice: number | null = null;
    if (target) {
      const full = (await this.prisma.inventoryItem.findUnique({ where: { id: itemId }, include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE } })) as SaleItem | null;
      if (full) {
        const s = (await this.listingPrice.previewLive([{ ...full, finish: PATTERN_FINISH, cardProductId: target.productId } as SaleItem], await this.settings.getIvaDials())).get(full.id);
        targetPrice = s?.kind === 'priced' ? s.decision.unitPriceCents : null;
      }
    }

    const headKey = costSkuKeyOf({ cardId: head.cardId, finish: head.finish, language: head.language, cardProductId: head.cardProductId });
    let restoredPattern = false;
    const result = await this.prisma.$transaction(async (tx) => {
      // B3 (CB-13): el candado del SKU VIEJO se toma ANTES del de la fila (mismo orden que la reserva del checkout: SKU y luego pieza) para no cruzarse.
      await lockCostFloorExclusive(tx, headKey);
      const rows = await tx.$queryRaw<{ id: string; folio: string; finish: Finish; status: InventoryStatus; ownerType: string; reservedByOrderId: string | null; cardProductId: number | null; productType: string; language: string }[]>`
        SELECT "id", "folio", "finish", "status", "ownerType", "reservedByOrderId", "cardProductId", "productType", "language" FROM "InventoryItem" WHERE "id" = ${itemId} FOR UPDATE`;
      const item = rows[0];
      if (!item) throw BusinessException.notFound();
      if (item.ownerType !== 'platform') throw BusinessException.validation('CUSTOMER_PIECE', 'Customer-owned pieces are not reclassified', { itemId });
      if (item.finish !== head.finish || item.cardProductId !== head.cardProductId) throw new SkuMoved(); // otra petición la movió entre la lectura y el candado: se reintenta con su SKU actual
      const fromPrice = (await tx.listingPrice.findUnique({ where: { inventoryItemId: itemId }, select: { unitPriceCents: true } }))?.unitPriceCents ?? null;
      const from = { cardProductId: item.cardProductId, finish: item.finish };
      const toProductId = target?.productId ?? null;
      if (!revert && item.finish === 'normal') throw BusinessException.validation('PATTERN_FINISH_MISMATCH', 'A normal piece has no pattern review', { itemId, finish: item.finish });
      const last = await tx.auditLog.findFirst({
        where: { entityId: itemId, action: { in: [PATTERN_REVIEWED_ACTION, PATTERN_SET_ACTION, PATTERN_REVERTED_ACTION] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { action: true, after: true },
      });
      const decided = last != null && last.action !== PATTERN_REVERTED_ACTION;

      // I1: `pattern:null` sobre una pieza que ya tiene producto de patrón no es «es normal»: es deshacer.
      if (!revert && pattern === null && item.cardProductId != null) throw BusinessException.validation('USE_REVERT', 'Use revert to undo a pattern', { itemId, cardProductId: item.cardProductId });

      // Idempotencia: mismo destino otra vez ⇒ 200 sin segunda auditoría.
      if (!revert && pattern !== null && item.cardProductId === toProductId && item.finish === PATTERN_FINISH) {
        return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: true };
      }
      if (!revert && pattern === null && decided && item.cardProductId == null && expectedCardProductId == null) return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: true };
      if (revert && (!decided || !last)) throw BusinessException.conflict('NOTHING_TO_REVERT', 'There is nothing to undo', { itemId });
      if (item.cardProductId !== expectedCardProductId) throw BusinessException.conflict('STALE', 'The version of this piece changed', { itemId, cardProductId: item.cardProductId });
      const sales = await tx.orderItem.count({ where: { inventoryItemId: itemId } });
      if (!['in_stock', 'listed'].includes(item.status) || item.reservedByOrderId != null || sales > 0) {
        throw BusinessException.conflict('ITEM_LOCKED', 'This piece cannot be changed now', { itemId, status: item.status });
      }

      if (!revert && pattern === null) {
        // «Es reverse normal» / «Es Holofoil»: solo se audita y sale de la lista.
        await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: PATTERN_REVIEWED_ACTION, entityType: 'InventoryItem', entityId: itemId, before: null, after: { itemId, finish: item.finish, actorId: user.id } }, tx);
        return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: false };
      }

      let toFinish: Finish;
      let destProductId: number | null;
      if (revert) {
        if (last!.action === PATTERN_REVIEWED_ACTION) {
          // Deshacer «Es normal/Es Holofoil»: la pieza vuelve a la lista, sin tocar acabado ni producto.
          await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: PATTERN_REVERTED_ACTION, entityType: 'InventoryItem', entityId: itemId, before: null, after: { itemId, undone: PATTERN_REVIEWED_ACTION, finish: item.finish, actorId: user.id } }, tx);
          return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: false };
        }
        const a = (last!.after ?? {}) as { toProductId?: number | null; fromProductId?: number | null; fromFinish?: string };
        const finishes = Object.values(Finish) as string[];
        if ((a.toProductId ?? null) !== item.cardProductId || typeof a.fromFinish !== 'string' || !finishes.includes(a.fromFinish)) {
          throw BusinessException.conflict('NOTHING_TO_REVERT', 'There is nothing to undo', { itemId });
        }
        toFinish = a.fromFinish as Finish; // el acabado ORIGINAL de la auditoría: nunca queda `reverse_holo` donde la carta no lo tiene
        destProductId = a.fromProductId ?? null;
        restoredPattern = destProductId != null;
      } else {
        if (targetPrice == null) throw BusinessException.conflict('NO_TARGET_PRICE', 'There is no price for that version', { itemId, pattern });
        toFinish = PATTERN_FINISH;
        destProductId = toProductId;
      }
      const w = await tx.inventoryItem.updateMany({
        where: { id: itemId, ownerType: 'platform', status: { in: ['in_stock', 'listed'] }, reservedByOrderId: null, orderItems: { none: {} }, cardProductId: item.cardProductId },
        data: { cardProductId: destProductId, finish: toFinish },
      });
      if (w.count !== 1) throw BusinessException.conflict('ITEM_LOCKED', 'This piece cannot be changed now', { itemId });
      await notifyStockChange([itemId], tx); // el SKU NUEVO de CostFloor se recalcula
      // B3 (CB-13): el SKU VIEJO se reevalúa en ESTA transacción: sin piezas que le queden, su fila se borra ya; con piezas, se recalcula (aviso durable).
      const left = await tx.inventoryItem.findMany({
        where: { ownerType: 'platform', productType: 'raw', status: { in: ['in_stock', 'listed'] }, cardId: head.cardId, finish: item.finish, language: item.language as never, cardProductId: item.cardProductId },
        select: { id: true },
        take: 1,
      });
      if (left.length === 0) {
        await tx.costFloorSku.deleteMany({ where: { skuKey: headKey } });
        await tx.costFloorPiece.deleteMany({ where: { pieceId: itemId } });
      } else {
        await notifyStockChange(
          left.map((l) => l.id),
          tx,
        );
      }
      const base = { itemId, fromProductId: item.cardProductId, toProductId: destProductId, fromFinish: item.finish, toFinish, fromPriceCents: fromPrice, toPriceCents: revert ? null : targetPrice, actorId: user.id };
      await this.audit.log(
        { actorUserId: user.id, actorRole: user.role, action: revert ? PATTERN_REVERTED_ACTION : PATTERN_SET_ACTION, entityType: 'InventoryItem', entityId: itemId, before: { cardProductId: item.cardProductId, finish: item.finish }, after: revert ? { ...base, undone: PATTERN_SET_ACTION } : base },
        tx,
      );
      return { itemId, folio: item.folio, from, to: { cardProductId: destProductId, finish: toFinish }, unitPriceCents: revert ? null : targetPrice, noop: false };
    });

    let queued = false;
    if (!result.noop) {
      // Recalcula la fila con la ruta de valuación existente (único escritor de `ListingPrice`); si falla, el barrido diario lo rehace.
      try {
        await this.listingPrice.run('manual_price', [itemId]);
        const row = await this.prisma.listingPrice.findUnique({ where: { inventoryItemId: itemId }, select: { status: true, unitPriceCents: true, variantKey: true } });
        const wantKey = target || restoredPattern ? `|pattern:` : null;
        if (row && row.status === 'priced' && (wantKey == null || row.variantKey.includes(wantKey))) result.unitPriceCents = row.unitPriceCents;
        else queued = true;
      } catch {
        queued = true;
      }
    }
    const { noop: _noop, ...out } = result;
    return { ...out, priceRefreshQueued: queued };
  }
}

/** La pieza cambió de SKU entre la lectura y el candado del SKU: se reintenta con el SKU actual (pocas veces). */
class SkuMoved extends Error {}
