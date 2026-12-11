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
import { PatternDTO, patternDtoOf } from '../../common/card-version';

/** §BALL (API_CONTRACT_BALL §5): acciones de bitácora. Una pieza con cualquiera de las dos SALE de la lista. */
export const PATTERN_REVIEWED_ACTION = 'inventory.pattern_reviewed';
export const PATTERN_SET_ACTION = 'inventory.pattern_set';
export const PATTERN_REVIEW_MAX_LIMIT = 100;

export interface PatternReviewOption {
  pattern: PatternDTO;
  cardProductId: number;
  priceCents: number | null;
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

/** Piezas candidatas (§5): plataforma, raw, sin versión, reverse|holofoil, en existencia, de una carta con ≥ 1 producto con patrón, sin decisión previa. */
const CANDIDATE_WHERE = (owner: 'platform' | 'customer') => Prisma.sql`
  i."productType" = 'raw' AND i."cardProductId" IS NULL AND i."finish" IN ('reverse_holo', 'holofoil') AND i."status" IN ('in_stock', 'listed')
  AND ${owner === 'platform' ? Prisma.sql`i."ownerType" = 'platform'` : Prisma.sql`i."ownerType" <> 'platform'`}
  AND EXISTS (SELECT 1 FROM "CardProduct" cp WHERE cp."cardId" = i."cardId" AND cp."kind" = 'variant'::"CardProductKind" AND cp."pattern" IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "AuditLog" a WHERE a."entityId" = i."id" AND a."action" IN ('${Prisma.raw(PATTERN_REVIEWED_ACTION)}', '${Prisma.raw(PATTERN_SET_ACTION)}'))`;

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
    const bySet: Record<string, number> = {};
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
      include: { card: { include: { set: true } }, listingPrice: { select: { unitPriceCents: true } } },
    });
    const patterns = await this.pricing.findPatternStampRefs([...new Set(rows.map((r) => r.cardId))]);
    const productIds = [...patterns.values()].flat();
    const refs = productIds.length
      ? await this.pricing.getReferencesByCardProductBatch(productIds.map((p) => ({ cardProductId: p.internalId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: p.pattern!.refFinish })))
      : new Map();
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
      options: (patterns.get(r.cardId) ?? []).map((p) => {
        const info = refs.get(`${p.internalId}|raw|raw:NM|${p.pattern!.refFinish}`);
        return { pattern: patternDtoOf(p)!, cardProductId: p.productId, priceCents: info?.status === 'priced' ? (info.referenceMxnCents ?? null) : null };
      }),
    }));
  }

  /** `POST /admin/inventory/items/:id/pattern`. */
  async setPattern(
    itemId: string,
    input: { pattern: string | null; expectedCardProductId: number | null; confirmNormal?: boolean },
    user: { id: string; role: Role },
  ): Promise<PatternSetResult> {
    const { pattern, expectedCardProductId, confirmNormal } = input;
    if (pattern === null && confirmNormal !== true) throw BusinessException.validation('VALIDATION_ERROR', 'pattern null requires confirmNormal:true', { field: 'confirmNormal' });

    const head = await this.prisma.inventoryItem.findUnique({ where: { id: itemId }, select: { cardId: true, ownerType: true, productType: true } });
    if (!head) throw BusinessException.notFound();
    if (head.ownerType !== 'platform') throw BusinessException.validation('CUSTOMER_PIECE', 'Customer-owned pieces are not reclassified', { itemId });
    if (head.productType !== 'raw') throw BusinessException.validation('VALIDATION_ERROR', 'Only raw pieces have patterns', { itemId });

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

    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; folio: string; finish: Finish; status: InventoryStatus; ownerType: string; reservedByOrderId: string | null; cardProductId: number | null; productType: string }[]>`
        SELECT "id", "folio", "finish", "status", "ownerType", "reservedByOrderId", "cardProductId", "productType" FROM "InventoryItem" WHERE "id" = ${itemId} FOR UPDATE`;
      const item = rows[0];
      if (!item) throw BusinessException.notFound();
      if (item.ownerType !== 'platform') throw BusinessException.validation('CUSTOMER_PIECE', 'Customer-owned pieces are not reclassified', { itemId });
      const fromPrice = (await tx.listingPrice.findUnique({ where: { inventoryItemId: itemId }, select: { unitPriceCents: true } }))?.unitPriceCents ?? null;
      const from = { cardProductId: item.cardProductId, finish: item.finish };
      const toProductId = target?.productId ?? null;

      // Idempotencia: mismo destino otra vez ⇒ 200 sin segunda auditoría.
      if (pattern !== null && item.cardProductId === toProductId && item.finish === PATTERN_FINISH) {
        return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: true };
      }
      if (pattern === null) {
        const done = await tx.auditLog.findFirst({ where: { entityId: itemId, action: { in: [PATTERN_REVIEWED_ACTION, PATTERN_SET_ACTION] } }, select: { id: true }, orderBy: { createdAt: 'desc' } });
        if (done && item.cardProductId == null && expectedCardProductId == null) return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: true };
      }
      if (item.cardProductId !== expectedCardProductId) throw BusinessException.conflict('STALE', 'The version of this piece changed', { itemId, cardProductId: item.cardProductId });
      const sales = await tx.orderItem.count({ where: { inventoryItemId: itemId } });
      if (!['in_stock', 'listed'].includes(item.status) || item.reservedByOrderId != null || sales > 0) {
        throw BusinessException.conflict('ITEM_LOCKED', 'This piece cannot be changed now', { itemId, status: item.status });
      }

      if (pattern === null && item.cardProductId == null) {
        // «Es reverse normal»: solo se audita y sale de la lista.
        await this.audit.log({ actorUserId: user.id, actorRole: user.role, action: PATTERN_REVIEWED_ACTION, entityType: 'InventoryItem', entityId: itemId, before: null, after: { itemId, finish: item.finish, actorId: user.id } }, tx);
        return { itemId, folio: item.folio, from, to: from, unitPriceCents: fromPrice, noop: false };
      }
      if (target && targetPrice == null) throw BusinessException.conflict('NO_TARGET_PRICE', 'There is no price for that version', { itemId, pattern });

      const toFinish: Finish = target ? PATTERN_FINISH : item.finish;
      const w = await tx.inventoryItem.updateMany({
        where: { id: itemId, ownerType: 'platform', status: { in: ['in_stock', 'listed'] }, reservedByOrderId: null, orderItems: { none: {} }, cardProductId: item.cardProductId },
        data: { cardProductId: toProductId, finish: toFinish },
      });
      if (w.count !== 1) throw BusinessException.conflict('ITEM_LOCKED', 'This piece cannot be changed now', { itemId });
      await notifyStockChange([itemId], tx); // el SKU de CostFloor incluye `cardProductId`
      await this.audit.log(
        { actorUserId: user.id, actorRole: user.role, action: PATTERN_SET_ACTION, entityType: 'InventoryItem', entityId: itemId, before: { cardProductId: item.cardProductId, finish: item.finish }, after: { itemId, fromProductId: item.cardProductId, toProductId, fromFinish: item.finish, toFinish, fromPriceCents: fromPrice, toPriceCents: targetPrice, actorId: user.id } },
        tx,
      );
      return { itemId, folio: item.folio, from, to: { cardProductId: toProductId, finish: toFinish }, unitPriceCents: targetPrice, noop: false };
    });

    let queued = false;
    if (!result.noop) {
      // Recalcula la fila con la ruta de valuación existente (único escritor de `ListingPrice`); si falla, el barrido diario lo rehace.
      try {
        await this.listingPrice.run('manual_price', [itemId]);
        const row = await this.prisma.listingPrice.findUnique({ where: { inventoryItemId: itemId }, select: { status: true, unitPriceCents: true, variantKey: true } });
        const wantKey = target ? `|pattern:` : null;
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
