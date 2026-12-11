import { Injectable } from '@nestjs/common';
import { CardLanguage, Finish, InventoryItem, MovementReason, Prisma, ProductType, Role } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory/inventory.service';
import { costIvaCentsOf } from '../inventory/cost-capture';
import { SettingsService } from '../settings/settings.service';
import { readFrozenCardFacts } from '../orders/order-item-card';
import { syncFulfillmentRows } from '../payments/fulfillment-rows';
import { SettleLineContext, findEquivalentCopyCandidate, releaseSupersededLeftovers, replaceLineWithCopy, settleLineOrReplace } from '../payments/settle-line';
import { findUnassignedLines } from '../payments/vault-orphans';

/**
 * VaultRemedyService — §BOVEDA-REMEDIAR (anexo BR-1..12). «Ya la tengo · agregar a bóveda» por línea de «Pagadas sin asignar».
 *
 * UNA transacción, en este orden: (1) pieza original libre ⇒ `assigned`; (2) copia equivalente libre ⇒ `replaced` (AMBOS pasos son
 * `settleLineOrReplace`, la MISMA función que la liquidación y el cron `vault-orphan-repair`: ⛔ dos cuerpos); (3) ninguna ⇒ `created`:
 * pieza física nueva con la identidad EXACTA de la línea (OrderItem + snapshot congelado), a nombre del comprador, costo = 70 % del mercado.
 * ⛔ No cambia lo cobrado ni mueve dinero del cliente. Candado: `FOR UPDATE` sobre la OrderItem + relectura (CAS) + idempotencyKey.
 */
export type RemedyOutcome = 'assigned' | 'replaced' | 'created';

/** % del mercado vigente con que nace la pieza creada (dueño, 2026-12-09: «70 % market»). */
export const REMEDY_COST_PCT = 70;

export interface RemedyPreview {
  outcomePreview: RemedyOutcome;
  folio: string | null;
  suggestedCostCents: number | null;
  marketCents: number | null;
}

export interface RemedyResult {
  outcome: RemedyOutcome;
  folio: string;
  replacedFolio: string | null;
  costCents: number | null;
  alreadyApplied: boolean;
}

interface LineIdentity {
  cardId: string;
  productType: ProductType;
  finish: Finish;
  language: CardLanguage;
  cardProductId: number | null;
  rawCondition: InventoryItem['rawCondition'];
  gradingCompany: InventoryItem['gradingCompany'];
  gradeValue: string | null;
  sealedProductId: string | null;
  sealedSubtype: InventoryItem['sealedSubtype'];
  sealedCondition: InventoryItem['sealedCondition'];
  sealedTcgplayerProductId: number | null;
  sealedTcgplayerGroupId: number | null;
  sealedProductName: string | null;
  sealedImageUrl: string | null;
}

type Db = Prisma.TransactionClient | PrismaService;

const lineSelect = {
  id: true,
  orderId: true,
  inventoryItemId: true,
  finish: true,
  language: true,
  stampType: true,
  patternCode: true,
  cardSnapshot: true,
  replacedInventoryItemId: true,
  fulfillmentFailedAt: true,
  fulfillmentFailedReason: true,
  order: { select: { id: true, userId: true, orderNumber: true, status: true, fulfillmentMode: true, settledAt: true } },
  inventoryItem: true,
  refund: { select: { id: true } },
} satisfies Prisma.OrderItemSelect;
type LineRow = Prisma.OrderItemGetPayload<{ select: typeof lineSelect }>;

/** Identidad de la línea (NO de la pieza original, que pudo cambiar). `null` ⇒ incompleta: el botón no crea (AUTO c). */
async function identityOf(db: Db, line: LineRow): Promise<LineIdentity | null> {
  const f = readFrozenCardFacts(line.cardSnapshot);
  const orig = line.inventoryItem;
  if (!f.cardId || !f.productType || !line.finish) return null;
  const productType = f.productType as ProductType;
  const id: LineIdentity = {
    cardId: f.cardId,
    productType,
    finish: line.finish,
    language: line.language,
    cardProductId: null,
    rawCondition: null,
    gradingCompany: null,
    gradeValue: null,
    sealedProductId: null,
    sealedSubtype: null,
    sealedCondition: null,
    sealedTcgplayerProductId: null,
    sealedTcgplayerGroupId: null,
    sealedProductName: null,
    sealedImageUrl: null,
  };
  if (productType === 'raw') {
    if (!f.rawCondition) return null;
    id.rawCondition = f.rawCondition as LineIdentity['rawCondition'];
  } else if (productType === 'graded') {
    if (!f.gradingCompany || !f.gradeValue) return null;
    id.gradingCompany = f.gradingCompany as LineIdentity['gradingCompany'];
    id.gradeValue = String(f.gradeValue);
  } else {
    const sealedProductId = (f as { sealedProductId?: string | null }).sealedProductId ?? null;
    if (!sealedProductId) return null;
    const sp = await db.sealedProduct.findUnique({ where: { id: sealedProductId } });
    if (!sp) return null;
    id.sealedProductId = sp.id;
    id.sealedSubtype = sp.subtype;
    id.sealedCondition = orig.sealedCondition ?? null; // BR-3: de la pieza original si existe; si no, null
    id.sealedTcgplayerProductId = sp.tcgplayerProductId;
    id.sealedTcgplayerGroupId = sp.tcgplayerGroupId;
    id.sealedProductName = sp.name;
    id.sealedImageUrl = sp.imageUrl;
  }
  if (line.stampType != null) {
    // La liga viaja en la pieza (la línea solo guarda el tipo): se acepta SOLO si su producto es de ESA liga y de ESA carta.
    if (orig.cardProductId == null) return null;
    const cp = await db.cardProduct.findFirst({ where: { tcgplayerProductId: orig.cardProductId }, select: { cardId: true, stampType: true } });
    if (!cp || cp.cardId !== id.cardId || cp.stampType !== line.stampType) return null;
    id.cardProductId = orig.cardProductId;
  } else if (line.patternCode != null) {
    // §BALL (CB-5): una línea con patrón congelado solo se repone con una copia del MISMO patrón: se acepta si el producto de la pieza es de ESA carta y de ESE patrón.
    if (orig.cardProductId == null) return null;
    const cp = await db.cardProduct.findFirst({ where: { tcgplayerProductId: orig.cardProductId }, select: { cardId: true, pattern: true } });
    if (!cp || cp.cardId !== id.cardId || cp.pattern !== line.patternCode) return null;
    id.cardProductId = orig.cardProductId;
  }
  return id;
}

function matchesPiece(id: LineIdentity, p: InventoryItem): boolean {
  if (p.cardId !== id.cardId || p.productType !== id.productType || p.finish !== id.finish || p.language !== id.language) return false;
  if ((p.cardProductId ?? null) !== id.cardProductId) return false;
  if (id.productType === 'raw') return p.rawCondition === id.rawCondition;
  if (id.productType === 'graded') return p.gradingCompany === id.gradingCompany && p.gradeValue === id.gradeValue;
  return p.sealedSubtype === id.sealedSubtype && p.sealedCondition === id.sealedCondition && p.sealedProductId === id.sealedProductId;
}

/** La identidad de la LÍNEA vestida de pieza (para buscar copias cuando la pieza original ya cambió). */
function identityAsItem(id: LineIdentity, orig: InventoryItem): InventoryItem {
  return {
    ...orig,
    cardId: id.cardId,
    productType: id.productType,
    finish: id.finish,
    language: id.language,
    cardProductId: id.cardProductId,
    rawCondition: id.rawCondition,
    gradingCompany: id.gradingCompany,
    gradeValue: id.gradeValue,
    sealedProductId: id.sealedProductId,
    sealedSubtype: id.sealedSubtype,
    sealedCondition: id.sealedCondition,
  };
}

export const costFromMarket = (marketCents: number) => Math.round((marketCents * REMEDY_COST_PCT) / 100);

@Injectable()
export class VaultRemedyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly settings: SettingsService,
  ) {}

  /** Qué pasaría HOY con la línea (solo lectura). La vista previa es informativa; el POST recalcula. */
  private async plan(db: Db, line: LineRow, id: LineIdentity | null): Promise<{ outcome: RemedyOutcome; folio: string | null }> {
    const orig = line.inventoryItem;
    if (id && matchesPiece(id, orig)) {
      const free =
        ['listed', 'in_stock'].includes(orig.status) &&
        orig.ownerType === 'platform' &&
        orig.ownerUserId === null &&
        (orig.reservedByOrderId === null || orig.reservedByOrderId === line.orderId);
      if (free) return { outcome: 'assigned', folio: orig.folio };
      if (orig.ownerUserId === line.order.userId && orig.ownerType === 'customer' && !['listed', 'in_stock', 'reserved'].includes(orig.status)) {
        return { outcome: 'assigned', folio: orig.folio };
      }
      const copy = await findEquivalentCopyCandidate(db, orig, [orig.id]);
      if (copy) return { outcome: 'replaced', folio: copy.folio };
    }
    if (id && !matchesPiece(id, orig)) {
      // La pieza original cambió de identidad: se busca copia por lo que la LÍNEA compró antes de crear una nueva.
      const copy = await findEquivalentCopyCandidate(db, identityAsItem(id, orig), [orig.id]);
      if (copy) return { outcome: 'replaced', folio: copy.folio };
    }
    return { outcome: 'created', folio: null };
  }

  private async marketOf(id: LineIdentity | null): Promise<number | null> {
    if (!id) return null;
    return this.inventory.marketCentsOfIdentity({
      cardId: id.cardId,
      productType: id.productType,
      finish: id.finish,
      language: id.language,
      cardProductId: id.cardProductId,
      rawCondition: id.rawCondition,
      gradingCompany: id.gradingCompany,
      gradeValue: id.gradeValue,
      sealedTcgplayerProductId: id.sealedTcgplayerProductId,
    });
  }

  /** Campo `remedy` de cada línea de `GET …/physical-inventory`. `double_charge` ⇒ ausente (null). Dinero solo para el súper-admin. */
  async previews(orderItemIds: string[], role?: Role): Promise<Map<string, RemedyPreview | null>> {
    const out = new Map<string, RemedyPreview | null>();
    if (orderItemIds.length === 0) return out;
    const rows = await this.prisma.orderItem.findMany({ where: { id: { in: orderItemIds } }, select: lineSelect });
    for (const line of rows) {
      if (line.fulfillmentFailedReason === 'double_charge' || line.order.fulfillmentMode !== 'vault') {
        out.set(line.id, null);
        continue;
      }
      const id = await identityOf(this.prisma, line);
      if (!id) {
        out.set(line.id, null);
        continue;
      }
      const p = await this.plan(this.prisma, line, id);
      let market: number | null = null;
      if (p.outcome === 'created' && role === Role.super_admin) market = await this.marketOf(id);
      out.set(line.id, {
        outcomePreview: p.outcome,
        folio: p.folio,
        marketCents: market,
        suggestedCostCents: market != null ? costFromMarket(market) : null,
      });
    }
    return out;
  }

  async remedy(
    userId: string,
    orderItemId: string,
    body: { idempotencyKey: string; costCents?: number; confirmOutcome?: RemedyOutcome },
    actor: { id: string; role: Role },
  ): Promise<RemedyResult> {
    const isSuper = actor.role === Role.super_admin;
    // El operador no ve ni manda dinero: solo el súper-admin edita el costo.
    if (body.costCents !== undefined && !isSuper) {
      throw BusinessException.forbidden('FORBIDDEN', 'Only the owner can set the cost of a remedied piece');
    }
    // Lectura previa (sin candado): 404/409 tempranos y el mercado (usa otras conexiones: NUNCA dentro de la tx).
    const pre = await this.prisma.orderItem.findUnique({ where: { id: orderItemId }, select: lineSelect });
    if (!pre || !pre.order.userId || pre.order.userId !== userId) throw BusinessException.notFound('NOT_FOUND', 'Line not found');
    const preId = await identityOf(this.prisma, pre);
    const market = await this.marketOf(preId);

    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.prisma.$transaction((tx) => this.run(tx, userId, orderItemId, body, actor, market), { maxWait: 10_000, timeout: 30_000 });
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        const retriable =
          (e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2034' || e.code === 'P2028')) || /deadlock detected|could not serialize|40P01|40001/i.test(msg);
        if (!retriable || attempt >= 6) throw e;
        await new Promise((r) => setTimeout(r, 20 + Math.floor(Math.random() * 60) * (attempt + 1)));
      }
    }
  }

  private async run(
    tx: Prisma.TransactionClient,
    userId: string,
    orderItemId: string,
    body: { idempotencyKey: string; costCents?: number; confirmOutcome?: RemedyOutcome },
    actor: { id: string; role: Role },
    market: number | null,
  ): Promise<RemedyResult> {
    const isSuper = actor.role === Role.super_admin;
    await tx.$queryRaw`SELECT id FROM "OrderItem" WHERE id = ${orderItemId} FOR UPDATE`;
    const line = await tx.orderItem.findUnique({ where: { id: orderItemId }, select: lineSelect });
    if (!line || !line.order.userId || line.order.userId !== userId) throw BusinessException.notFound('NOT_FOUND', 'Line not found');
    const order = line.order;
    const mask = (c: number | null) => (isSuper ? c : null);

    // Idempotencia: la misma clave sobre la misma línea ⇒ 1 efecto, mismo resultado.
    const prior = await tx.auditLog.findFirst({
      where: {
        action: 'order.remedy_item',
        entityId: order.id,
        AND: [{ after: { path: ['idempotencyKey'], equals: body.idempotencyKey } }, { after: { path: ['orderItemId'], equals: orderItemId } }],
      },
      orderBy: { createdAt: 'asc' },
    });
    if (prior) {
      const a = prior.after as { outcome: RemedyOutcome; folio: string; replacedFolio: string | null; costCents: number | null };
      return { outcome: a.outcome, folio: a.folio, replacedFolio: a.replacedFolio ?? null, costCents: mask(a.costCents ?? null), alreadyApplied: true };
    }

    if (order.status !== 'settled' || order.fulfillmentMode !== 'vault' || line.refund) {
      throw BusinessException.conflict('REMEDY_NOT_ELIGIBLE', 'The line cannot be remedied with this button', { reason: line.refund ? 'refunded' : 'order_state' });
    }
    if ((await tx.replacementCase.count({ where: { originOrderItemId: line.id } })) > 0) {
      throw BusinessException.conflict('REMEDY_NOT_ELIGIBLE', 'The line has a replacement case', { reason: 'replacement_case' });
    }
    if (line.fulfillmentFailedReason === 'double_charge') {
      throw BusinessException.conflict('REMEDY_NOT_ELIGIBLE', 'Double charge: decide which order to refund', { reason: 'double_charge' });
    }

    const stillUnassigned = (await findUnassignedLines(tx, { orderIds: [order.id] })).some((l) => l.orderItemId === line.id);
    if (!stillUnassigned) {
      // Otro (el cron, otro operador, una liquidación tardía) ya la resolvió: la UI refresca sin error (BR-11). Se devuelve el resultado REAL.
      const cur = line.inventoryItem;
      const replaced = line.replacedInventoryItemId ? await tx.inventoryItem.findUnique({ where: { id: line.replacedInventoryItemId }, select: { folio: true } }) : null;
      const real = await tx.auditLog.findFirst({
        where: { action: 'order.remedy_item', entityId: order.id, after: { path: ['orderItemId'], equals: orderItemId } },
        orderBy: { createdAt: 'desc' },
      });
      const ra = real?.after as { outcome?: RemedyOutcome; costCents?: number | null } | null;
      const outcome: RemedyOutcome = ra?.outcome ?? (line.replacedInventoryItemId ? 'replaced' : 'assigned');
      return { outcome, folio: cur.folio, replacedFolio: replaced?.folio ?? null, costCents: outcome === 'created' ? mask(ra?.costCents ?? null) : null, alreadyApplied: true };
    }

    const id = await identityOf(tx, line);
    if (!id) throw BusinessException.conflict('REMEDY_NOT_ELIGIBLE', 'The line identity is incomplete', { reason: 'identity_incomplete' });
    const orig = line.inventoryItem;
    const planned = await this.plan(tx, line, id);
    if (body.confirmOutcome && body.confirmOutcome !== planned.outcome) {
      throw BusinessException.conflict('REMEDY_OUTCOME_CHANGED', 'The outcome changed', { outcome: planned.outcome, folio: planned.folio });
    }

    const now = new Date();
    const ctx: SettleLineContext = {
      tx,
      order: { id: order.id, userId: order.userId, orderNumber: order.orderNumber },
      mode: 'vault',
      now,
      allowReplace: true,
      source: 'remedy',
      actorUserId: actor.id,
      failedHere: new Set<string>(),
    };
    let outcome: RemedyOutcome | null = null;
    let finalItemId = orig.id;
    let folio = orig.folio;
    let replacedFolio: string | null = null;
    let costCents: number | null = null;

    if (matchesPiece(id, orig)) {
      const res = await settleLineOrReplace(ctx, { id: line.id, inventoryItemId: line.inventoryItemId, fulfillmentFailedAt: line.fulfillmentFailedAt });
      const k = res.outcome.kind;
      if (k === 'attention' && res.outcome.reason === 'double_charge') {
        throw BusinessException.conflict('REMEDY_NOT_ELIGIBLE', 'Double charge: decide which order to refund', { reason: 'double_charge' });
      }
      if (k === 'replaced') {
        outcome = 'replaced';
        finalItemId = res.inventoryItemId;
        folio = res.outcome.kind === 'replaced' ? res.outcome.copyFolio : folio;
        replacedFolio = orig.folio;
      } else if (k === 'reserved' || k === 'recovered' || k === 'transferred' || k === 'already') {
        outcome = 'assigned';
        finalItemId = res.inventoryItemId;
      }
      await releaseSupersededLeftovers(tx, ctx.failedHere);
    } else {
      const rep = await replaceLineWithCopy(ctx, { id: line.id, inventoryItemId: line.inventoryItemId }, orig, identityAsItem(id, orig));
      if (rep && rep.outcome.kind === 'replaced') {
        outcome = 'replaced';
        finalItemId = rep.inventoryItemId;
        folio = rep.outcome.copyFolio;
        replacedFolio = orig.folio;
      }
    }

    if (outcome === null) {
      // (3) CREAR la pieza física con la identidad de la línea.
      let cost: number;
      if (body.costCents !== undefined) {
        if (body.costCents < 0 || (market != null && body.costCents > market)) throw BusinessException.validation('COST_OUT_OF_RANGE', 'costCents must be between 0 and the market price');
        cost = body.costCents;
      } else if (market != null) {
        cost = costFromMarket(market);
      } else {
        throw BusinessException.validation('COST_REQUIRED', 'No market price for this version: the owner must enter the cost');
      }
      const { ivaRatePct } = await this.settings.getIvaDials(tx);
      const rows = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('inventory_folio_seq') AS nextval`;
      const newFolio = `INV-${String(Number(rows[0].nextval)).padStart(6, '0')}`;
      const created = await tx.inventoryItem.create({
        data: {
          folio: newFolio,
          cardId: id.cardId,
          productType: id.productType,
          rawCondition: id.rawCondition,
          gradingCompany: id.gradingCompany,
          gradeValue: id.gradeValue,
          sealedSubtype: id.sealedSubtype,
          sealedCondition: id.sealedCondition,
          sealedProductId: id.sealedProductId,
          tcgplayerProductId: id.sealedTcgplayerProductId,
          tcgplayerGroupId: id.sealedTcgplayerGroupId,
          sealedProductName: id.sealedProductName,
          sealedImageUrl: id.sealedImageUrl,
          finish: id.finish,
          language: id.language,
          cardProductId: id.cardProductId,
          ownerType: 'customer',
          ownerUserId: order.userId,
          ownershipStatus: 'settled',
          status: 'in_custody',
          acquisitionType: 'compra',
          acquisitionCostCents: cost,
          acquisitionCostIvaCents: costIvaCentsOf({ costCents: cost, acquisitionType: 'compra', ivaRatePct, explicitZero: true }),
          costExplicit: true,
        },
      });
      await tx.inventoryMovement.create({
        data: {
          itemId: created.id,
          toStatus: 'in_custody',
          reason: MovementReason.settle,
          actorUserId: actor.id,
          note: `pieza ${newFolio} creada para el pedido ${order.orderNumber ?? order.id} (no había copia) — remediada por operador`,
        },
      });
      await tx.orderItem.update({
        where: { id: line.id },
        data: { inventoryItemId: created.id, replacedInventoryItemId: orig.id, fulfillmentFailedAt: null, fulfillmentFailedReason: null },
      });
      outcome = 'created';
      finalItemId = created.id;
      folio = created.folio;
      replacedFolio = orig.folio;
      costCents = cost;
    }

    if (body.confirmOutcome && body.confirmOutcome !== outcome) {
      // Perdió una carrera por la copia entre la vista previa y la ejecución: se deshace TODO y se reabre la confirmación.
      throw BusinessException.conflict('REMEDY_OUTCOME_CHANGED', 'The outcome changed', { outcome, folio });
    }

    await syncFulfillmentRows(tx, order, [{ orderItemId: line.id, inventoryItemId: finalItemId }]);
    await tx.auditLog.create({
      data: {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: 'order.remedy_item',
        entityType: 'Order',
        entityId: order.id,
        after: {
          idempotencyKey: body.idempotencyKey,
          orderItemId: line.id,
          outcome,
          originalFolio: orig.folio,
          folio,
          replacedFolio,
          costCents,
          actorRole: actor.role,
        } as Prisma.InputJsonValue,
      },
    });
    return { outcome, folio, replacedFolio, costCents: mask(costCents), alreadyApplied: false };
  }
}
