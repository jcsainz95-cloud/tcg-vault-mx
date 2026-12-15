/**
 * vault-accessory-stock.ts — 💰 ACCESORIOS EN BÓVEDA (docs/API_CONTRACT_BOVEDA_WA_ACC.md §2, BWA-5..20).
 *
 * Un cuerpo por verbo, todos con el `tx` del llamador. La condición va en el `UPDATE` (CAS), ⛔ nunca leer-y-escribir:
 *  1. `createVaultAccessoryItems`  — nacen las filas de custodia en la tx del settle (`createMany … skipDuplicates` ⇒ el
 *     reintento del webhook no duplica; un paquete se expande a UNA fila por componente, BWA-19).
 *  2. `restockVaultCustody`        — reembolso total y contracargo: lo que SIGUE en custodia (o lo no colocado) vuelve a
 *     `stockQty` (`restock`); lo ya retirado NO vuelve (criterio 717). Idempotente por el CAS `custodyQty → 0`.
 *  3. `withdrawFromCustody`        — el retiro: CAS por fila `custodyQty = custodyQty − q WHERE custodyQty ≥ q`, FIFO por
 *     `placedAt`; insuficiente ⇒ `409 ACCESSORY_CUSTODY_INSUFFICIENT {accessoryId, available}` (BWA-10).
 *  4. `returnWithdrawnToCustody`   — retiro cancelado antes de salir: lo asignado, menos faltante y reembolsado, vuelve a su fila
 *     (BWA-11); a `stockQty` si su colocación se canceló o su pedido fue reembolsado (BWA-31, ⛔ nunca revive la custodia).
 *     §2.6b: lo comprometido a un retiro vive en `ShipmentVaultAccessoryAllocation` (FIFO); invariante por fila (trigger en BD):
 *     `custodyQty + refundedQty + Σ asignaciones vivas ≤ quantity − missingQty`.
 *  5. `custodyOfUser`              — Σ `custodyQty` por usuario y accesorio (⛔ sin tabla de saldo aparte).
 *
 * ⛔ Cero precio de mercado: un accesorio no entra a `totalValueMxnCents` ni a `pieceCount` (BWA-14).
 */
import { Prisma } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { AccessoryPhotoDTO, photoDTO } from '../accessories/accessory-dto';
import { lockAccessories } from './accessory-stock';
import { RefundComponents, itemMissingRefundComponents } from '../../common/money';
import { FitBox, boxSnapshotOf, chooseBox, fitUnitsOf } from './box-fit';

type Tx = Prisma.TransactionClient;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Sube `stockQty` y deja el movimiento `restock` (actor `null` = sistema). Solo para unidades que SALEN de custodia. */
async function addStock(tx: Tx, accessoryId: string, q: number, orderId: string | null): Promise<void> {
  const rows = await tx.$queryRaw<{ stockQty: number }[]>`
    UPDATE "Accessory" SET "stockQty" = "stockQty" + ${q}::int WHERE id = ${accessoryId} RETURNING "stockQty"`;
  await tx.accessoryStockMovement.create({
    data: { accessoryId, kind: 'restock', delta: q, stockBefore: rows[0].stockQty - q, stockAfter: rows[0].stockQty, actorUserId: null, orderId },
  });
}

// ================================================================ 1. nacer en el settle

/**
 * §2.2 — en la MISMA tx que liquida (`settleAccessories`) y crea el `VaultPlacement`: una fila por renglón suelto y una por
 * componente de paquete. Un renglón `settledWithoutStock` (§2.9 (c)) nace YA marcado `missing` (todas sus unidades,
 * `not_found`, sin actor) ⇒ el reembolso automático corre al colocar y nadie lo apunta a mano.
 */
export async function createVaultAccessoryItems(tx: Tx, placementId: string, orderId: string, now: Date): Promise<number> {
  const lines = await tx.orderAccessoryLine.findMany({
    where: { orderId, status: 'sold' },
    include: { components: { select: { id: true, accessoryId: true, quantity: true } } },
    orderBy: { id: 'asc' },
  });
  const data: Prisma.VaultPlacementAccessoryItemCreateManyInput[] = [];
  for (const l of lines) {
    const rows =
      l.kind === 'accessory'
        ? l.accessoryId
          ? [{ bundleComponentId: null as string | null, accessoryId: l.accessoryId, quantity: l.quantity }]
          : []
        : [...l.components].sort((a, b) => cmp(a.id, b.id)).map((c) => ({ bundleComponentId: c.id as string | null, accessoryId: c.accessoryId, quantity: c.quantity }));
    for (const r of rows) {
      data.push({
        placementId,
        orderAccessoryLineId: l.id,
        bundleComponentId: r.bundleComponentId,
        accessoryId: r.accessoryId,
        quantity: r.quantity,
        ...(l.settledWithoutStock
          ? { prepStatus: 'missing' as const, missingQty: r.quantity, missingReason: 'not_found' as const, prepMarkedAt: now }
          : {}),
      });
    }
  }
  if (data.length === 0) return 0;
  const res = await tx.vaultPlacementAccessoryItem.createMany({ data, skipDuplicates: true });
  return res.count;
}

// ================================================================ 2. reembolso total / contracargo

/** SQL: el pedido de `o` fue reembolsado en total (o es contracargo): su custodia es definitivamente 0 (§2.6c, B2). */
const ORDER_NOT_REFUNDED = Prisma.sql`o."status"::text NOT IN ('refunded', 'chargeback')
  AND NOT EXISTS (SELECT 1 FROM "PaymentRefund" pr WHERE pr."orderId" = o.id AND pr."kind"::text = 'order_full' AND pr."status"::text <> 'failed')`;

const OPEN_STATUSES = ['solicitado', 'picking', 'guia'];

/**
 * §2.7 (total) y §2.8 (contracargo). `placementCancelledNow` = quien llama ganó el CAS `pending → cancelled` de la colocación
 * en ESTA tx ⇒ nada llegó a custodia y vuelve `quantity − missingQty` (la mercancía nunca salió, §AC.6 (5)). Con la colocación
 * `placed`, vuelve lo que SIGA en `custodyQty` (CAS a 0). Un renglón `settledWithoutStock` nunca salió de existencias ⇒ 0.
 * §2.6c (I3): además SACA de los retiros aún no enviados (`solicitado|picking|guia`) las unidades de este pedido, atómicamente
 * (asignación y línea bajan, vuelven a `stockQty`, se recalcula la caja); lo ya enviado no vuelve. Devuelve los retiros que
 * quedaron VACÍOS (sin cartas ni accesorios por enviar) para que quien llama los cancele. Candados: retiros → filas → accesorios.
 * Un renglón cuyas unidades válidas volvieron TODAS pasa `sold → restocked` (como el directo).
 */
export async function restockVaultCustody(
  tx: Tx,
  orderId: string,
  now: Date,
  opts: { placementCancelledNow: boolean },
): Promise<{ units: number; emptiedShipmentIds: string[] }> {
  const none = { units: 0, emptiedShipmentIds: [] as string[] };
  const placement = await tx.vaultPlacement.findUnique({ where: { orderId }, select: { id: true } });
  if (!placement) return none;
  // (0) retiros con unidades de este pedido: FOR UPDATE antes que las filas (mismo orden que cancelar un retiro: envío → filas).
  const shipRows = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT s.id FROM "ShipmentVaultAccessoryAllocation" a
      JOIN "ShipmentVaultAccessoryLine" l ON l.id = a."shipmentLineId"
      JOIN "ShipmentRequest" s ON s.id = l."shipmentRequestId"
      JOIN "VaultPlacementAccessoryItem" i ON i.id = a."vaultItemId"
     WHERE i."placementId" = ${placement.id} AND a."returnedAt" IS NULL AND s."status"::text = ANY(${OPEN_STATUSES}::text[])
     ORDER BY s.id`;
  if (shipRows.length > 0) {
    await tx.$queryRaw`SELECT id FROM "ShipmentRequest" WHERE id = ANY(${shipRows.map((r) => r.id)}::text[]) ORDER BY id FOR UPDATE`;
  }
  const locked = await tx.$queryRaw<{ id: string; custodyQty: number }[]>`
    SELECT id, "custodyQty" FROM "VaultPlacementAccessoryItem" WHERE "placementId" = ${placement.id} ORDER BY id FOR UPDATE`;
  if (locked.length === 0) return none;
  const custodyOf = new Map(locked.map((r) => [r.id, r.custodyQty]));
  const items = await tx.vaultPlacementAccessoryItem.findMany({
    where: { placementId: placement.id },
    include: { orderAccessoryLine: { select: { id: true, settledWithoutStock: true } } },
    orderBy: { id: 'asc' },
  });
  await lockAccessories(tx, items.map((i) => i.accessoryId));
  let units = 0;
  const backOf = new Map<string, number>();
  for (const it of items) {
    const inDrawer = custodyOf.get(it.id) ?? 0;
    let leaving = 0;
    if (inDrawer > 0) {
      // B2: la custodia sale Y queda sellada (`refundedQty`) en la misma sentencia ⇒ el invariante cuadra y nada la revive.
      const cas = await tx.vaultPlacementAccessoryItem.updateMany({
        where: { id: it.id, custodyQty: inDrawer },
        data: { custodyQty: 0, refundedQty: { increment: inDrawer } },
      });
      if (cas.count === 1) leaving = inDrawer;
    } else if (opts.placementCancelledNow) {
      leaving = it.quantity - it.missingQty;
    }
    const valid = !it.orderAccessoryLine.settledWithoutStock;
    const back = valid ? leaving : 0;
    if (back > 0) {
      await addStock(tx, it.accessoryId, back, orderId);
      units += back;
    }
    backOf.set(it.id, back);
  }
  // (1) §2.6c — unidades en retiros abiertos: salen del retiro y vuelven a existencias.
  const touched = new Map<string, string>(); // shipmentId → status
  const allocs = await tx.$queryRaw<
    { id: string; lineId: string; shipmentId: string; itemId: string; quantity: number; missingQty: number; refundedQty: number; accessoryId: string; status: string }[]
  >`
    SELECT a.id, a."shipmentLineId" AS "lineId", l."shipmentRequestId" AS "shipmentId", a."vaultItemId" AS "itemId",
           a.quantity, a."missingQty", a."refundedQty", i."accessoryId", s."status"::text AS status
      FROM "ShipmentVaultAccessoryAllocation" a
      JOIN "ShipmentVaultAccessoryLine" l ON l.id = a."shipmentLineId"
      JOIN "ShipmentRequest" s ON s.id = l."shipmentRequestId"
      JOIN "VaultPlacementAccessoryItem" i ON i.id = a."vaultItemId"
     WHERE i."placementId" = ${placement.id} AND a."returnedAt" IS NULL AND s."status"::text = ANY(${OPEN_STATUSES}::text[])
     ORDER BY a.id`;
  for (const a of allocs) {
    const r = a.quantity - a.missingQty - a.refundedQty;
    if (r <= 0) continue;
    const cas = await tx.shipmentVaultAccessoryAllocation.updateMany({
      where: { id: a.id, returnedAt: null, quantity: a.quantity },
      data: { quantity: a.quantity - r },
    });
    if (cas.count !== 1) continue;
    const lineCas = await tx.$executeRaw`
      UPDATE "ShipmentVaultAccessoryLine" SET "quantity" = "quantity" - ${r}::int,
             "returnedAt" = CASE WHEN "quantity" - ${r}::int = 0 THEN ${now} ELSE "returnedAt" END
       WHERE id = ${a.lineId} AND "quantity" - ${r}::int >= "missingQty"`;
    if (lineCas !== 1) throw BusinessException.conflict('CONFLICT', 'The withdrawal line changed concurrently');
    await tx.vaultPlacementAccessoryItem.update({ where: { id: a.itemId }, data: { refundedQty: { increment: r } } });
    await addStock(tx, a.accessoryId, r, orderId);
    units += r;
    backOf.set(a.itemId, (backOf.get(a.itemId) ?? 0) + r);
    touched.set(a.shipmentId, a.status);
  }
  const emptiedShipmentIds: string[] = [];
  for (const [shipmentId, status] of [...touched].sort(([x], [y]) => cmp(x, y))) {
    await recalcWithdrawalBox(tx, shipmentId, status);
    const remaining = await tx.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: shipmentId, returnedAt: null }, select: { quantity: true, missingQty: true } });
    const toShip = remaining.reduce((n, l) => n + l.quantity - l.missingQty, 0);
    const cards = await tx.shipmentItem.count({ where: { shipmentRequestId: shipmentId } });
    if (toShip === 0 && cards === 0) emptiedShipmentIds.push(shipmentId);
    await tx.auditLog.create({
      data: {
        actorUserId: null,
        actorRole: null,
        action: 'shipment.vault_accessories_removed_by_refund',
        entityType: 'ShipmentRequest',
        entityId: shipmentId,
        after: { orderId, remainingUnits: toShip, emptied: toShip === 0 && cards === 0 },
      },
    });
  }
  const perLine = new Map<string, { allBack: boolean; any: boolean }>();
  for (const it of items) {
    const valid = !it.orderAccessoryLine.settledWithoutStock;
    const agg = perLine.get(it.orderAccessoryLineId) ?? { allBack: true, any: false };
    agg.any = true;
    if (!valid || (backOf.get(it.id) ?? 0) !== it.quantity - it.missingQty) agg.allBack = false;
    perLine.set(it.orderAccessoryLineId, agg);
  }
  for (const [lineId, a] of perLine) {
    if (a.any && a.allBack) await tx.orderAccessoryLine.updateMany({ where: { id: lineId, status: 'sold' }, data: { status: 'restocked', restockedAt: now } });
  }
  await closeOfferedMissingLines(tx, orderId, placement.id);
  return { units, emptiedShipmentIds };
}

/**
 * §2.6d (BWA-37) — el reembolso total devuelve «lo que queda» del pedido, faltantes incluidos: toda línea de retiro con oferta de
 * faltante (`offered`) de este pedido pasa a `closed` en la MISMA tx (⇒ `refund-missing` ⇒ `409 REFUND_ALREADY_COVERED`). Si la línea
 * tiene además faltantes de OTRO pedido aún no reembolsado en total, sigue `offered` (el plan de `refund-missing` ya salta los de este).
 */
async function closeOfferedMissingLines(tx: Tx, orderId: string, placementId: string): Promise<void> {
  const lines = await tx.shipmentVaultAccessoryLine.findMany({
    where: { refundState: 'offered', allocations: { some: { missingQty: { gt: 0 }, vaultItem: { placementId } } } },
    orderBy: { id: 'asc' },
    select: { id: true },
  });
  for (const l of lines) {
    // §2.6i: la oferta es VIVA (sin `offerCents` que reescribir). Sin las asignaciones de ESTE pedido, si no queda ninguna por ofrecer ⇒ `closed`
    // (CAS `offered`); si queda alguna (otro pedido, o una fila viva de otra asignación), la línea sigue `offered`.
    const rest = await withdrawalMissingRefundPlan(tx, l.id, { excludeOrderId: orderId });
    if (rest.length === 0) await tx.shipmentVaultAccessoryLine.updateMany({ where: { id: l.id, refundState: 'offered' }, data: { refundState: 'closed' } });
  }
}

// ================================================================ 3. retiro

export interface WithdrawWant {
  accessoryId: string;
  quantity: number;
}

/**
 * §2.6/§2.6b — dentro de la tx SERIALIZABLE del retiro, tras crear el `ShipmentRequest`. FIFO por `placedAt` (desempate por id).
 * Se excluyen los pedidos reembolsados (total en vuelo o ya hecho, o contracargo): su custodia es 0 y definitiva (B2).
 * `FOR UPDATE OF i` + el MISMO CAS que usa el reembolso (`custodyQty ≥ q`): por la última unidad gana uno y el otro `409` (VAC-1).
 * Cada toma queda registrada en `ShipmentVaultAccessoryAllocation` (fuente de verdad de lo comprometido al retiro).
 */
export async function withdrawFromCustody(tx: Tx, userId: string, shipmentRequestId: string, wants: readonly WithdrawWant[]): Promise<void> {
  const total = new Map<string, number>();
  for (const w of wants) total.set(w.accessoryId, (total.get(w.accessoryId) ?? 0) + w.quantity);
  for (const [accessoryId, quantity] of [...total].sort(([a], [b]) => cmp(a, b))) {
    // §2.6i: orden único de candados — el candado del paquete (su línea de pedido) va ANTES que las filas de custodia (quien reembolsa o
    // cancela toma paquete → retiro → pedido → filas). Se descubren sin candado, se bloquean en orden y se revalida con el `FOR UPDATE`.
    const peek = await tx.$queryRaw<{ orderAccessoryLineId: string }[]>`
      SELECT DISTINCT i."orderAccessoryLineId"
        FROM "VaultPlacementAccessoryItem" i
        JOIN "VaultPlacement" p ON p.id = i."placementId"
        JOIN "Order" o ON o.id = p."orderId"
       WHERE o."userId" = ${userId} AND i."accessoryId" = ${accessoryId} AND i."custodyQty" > 0 AND p."status"::text = 'placed'
         AND i."bundleComponentId" IS NOT NULL AND ${ORDER_NOT_REFUNDED}`;
    const lockedBundles = new Set(peek.map((r) => r.orderAccessoryLineId));
    await lockBundleLines(tx, [...lockedBundles].sort(cmp));
    const rows = await tx.$queryRaw<{ id: string; custodyQty: number; orderAccessoryLineId: string; bundleComponentId: string | null }[]>`
      SELECT i.id, i."custodyQty", i."orderAccessoryLineId", i."bundleComponentId"
        FROM "VaultPlacementAccessoryItem" i
        JOIN "VaultPlacement" p ON p.id = i."placementId"
        JOIN "Order" o ON o.id = p."orderId"
       WHERE o."userId" = ${userId} AND i."accessoryId" = ${accessoryId} AND i."custodyQty" > 0 AND p."status"::text = 'placed'
         AND ${ORDER_NOT_REFUNDED}
       ORDER BY p."placedAt" ASC, i.id ASC
         FOR UPDATE OF i`;
    const available = rows.reduce((a, r) => a + r.custodyQty, 0);
    if (available < quantity) {
      throw BusinessException.conflict('ACCESSORY_CUSTODY_INSUFFICIENT', 'Not enough units of this accessory in custody', { accessoryId, available });
    }
    // §2.6i: crear una asignación de un paquete exige su candado (el mismo que `refund-missing`): `L` y el residuo se leen bajo él. Si apareció
    // un paquete que `peek` no vio (carrera rarísima), se bloquea aquí.
    const missed = [...new Set(rows.filter((r) => r.bundleComponentId !== null && !lockedBundles.has(r.orderAccessoryLineId)).map((r) => r.orderAccessoryLineId))].sort(cmp);
    if (missed.length > 0) await lockBundleLines(tx, missed);
    const line = await tx.shipmentVaultAccessoryLine.create({ data: { shipmentRequestId, accessoryId, quantity } });
    let left = quantity;
    for (const r of rows) {
      if (left === 0) break;
      const take = Math.min(left, r.custodyQty);
      const cas = await tx.$executeRaw`
        UPDATE "VaultPlacementAccessoryItem" SET "custodyQty" = "custodyQty" - ${take}::int WHERE id = ${r.id} AND "custodyQty" >= ${take}::int`;
      if (cas !== 1) throw BusinessException.conflict('ACCESSORY_CUSTODY_INSUFFICIENT', 'Not enough units of this accessory in custody', { accessoryId, available: 0 });
      await tx.shipmentVaultAccessoryAllocation.create({ data: { shipmentLineId: line.id, vaultItemId: r.id, quantity: take } });
      left -= take;
    }
  }
}

/** §2.6h — candado del paquete: la fila de su línea de pedido, en orden de id (sin interbloqueos). `NO KEY UPDATE` no estorba a las FK de los reembolsos. */
export async function lockBundleLines(tx: Tx, bundleOrderLineIds: readonly string[]): Promise<void> {
  if (bundleOrderLineIds.length === 0) return;
  await tx.$queryRaw`SELECT id FROM "OrderAccessoryLine" WHERE id = ANY(${[...bundleOrderLineIds]}::text[]) ORDER BY id FOR NO KEY UPDATE`;
}

/**
 * §2.6 / BWA-23 — la caja del retiro, en la MISMA tx que lo crea: `box-fit` (§AC.7) sobre las unidades de los accesorios (las cartas
 * no tienen medidas y F3 prohíbe inventarlas). Sin unidades con medidas o sin cajas con tarifa ⇒ no escribe nada (`boxSnapshot` nulo,
 * `boxReview=false`). ⛔ Solo informa: la tarifa del retiro NO cambia (un solo cobro, `shipment_fee`/la tarifa vigente).
 */
export async function recordWithdrawalBox(tx: Tx, shipmentRequestId: string, wants: readonly WithdrawWant[], baseFeeCents: number): Promise<void> {
  const fit = await withdrawalBoxOf(tx, wants, baseFeeCents);
  if (!fit) return;
  await tx.shipmentRequest.update({ where: { id: shipmentRequestId }, data: { boxSnapshot: fit.snap as unknown as Prisma.InputJsonValue, boxReview: fit.review } });
}

async function withdrawalBoxOf(tx: Tx, wants: readonly WithdrawWant[], baseFeeCents: number) {
  const ids = [...new Set(wants.map((w) => w.accessoryId))];
  const rows = await tx.accessory.findMany({ where: { id: { in: ids } }, select: { id: true, category: true, lengthMm: true, widthMm: true, heightMm: true, weightG: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const units = fitUnitsOf(wants.filter((w) => byId.has(w.accessoryId)).map((w) => ({ quantity: w.quantity, accessory: byId.get(w.accessoryId)! })));
  if (units.length === 0) return null;
  const pk = await tx.shippingPackage.findMany({
    where: { active: true, customerFeeCents: { not: null } },
    select: { code: true, label: true, lengthCm: true, widthCm: true, heightCm: true, customerFeeCents: true, sortOrder: true },
  });
  const boxes: FitBox[] = pk.map((r) => ({ ...r, customerFeeCents: r.customerFeeCents as number }));
  const choice = chooseBox(units, boxes);
  const snap = boxSnapshotOf(choice, baseFeeCents, units);
  if (!choice || !snap) return null;
  return { snap, review: choice.review };
}

/**
 * §2.6c — tras sacar unidades de un retiro por un reembolso total: con guía ya comprada la caja ya no es la que se compró ⇒
 * `boxReview=true` (staff confirma; sin pasos para el dueño). Antes de la guía se recalcula `boxSnapshot` con lo que queda.
 */
async function recalcWithdrawalBox(tx: Tx, shipmentRequestId: string, status: string): Promise<void> {
  const cur = await tx.shipmentRequest.findUnique({ where: { id: shipmentRequestId }, select: { boxSnapshot: true } });
  if (!cur || cur.boxSnapshot === null) return;
  if (status === 'guia') {
    await tx.shipmentRequest.update({ where: { id: shipmentRequestId }, data: { boxReview: true } });
    return;
  }
  const lines = await tx.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId, returnedAt: null }, select: { accessoryId: true, quantity: true, missingQty: true } });
  const wants = lines.filter((l) => l.quantity - l.missingQty > 0).map((l) => ({ accessoryId: l.accessoryId, quantity: l.quantity - l.missingQty }));
  const base = (cur.boxSnapshot as { baseFeeCents?: number }).baseFeeCents ?? 0;
  const fit = wants.length > 0 ? await withdrawalBoxOf(tx, wants, base) : null;
  if (fit) {
    await tx.shipmentRequest.update({ where: { id: shipmentRequestId }, data: { boxSnapshot: fit.snap as unknown as Prisma.InputJsonValue, boxReview: fit.review } });
  } else {
    await tx.shipmentRequest.update({ where: { id: shipmentRequestId }, data: { boxSnapshot: Prisma.DbNull, boxReview: false } });
  }
}

/**
 * §2.6/§2.6b «Retiro cancelado o fallido antes de salir» — por asignación (CAS `returnedAt IS NULL` ⇒ una sola devolución) vuelve
 * `quantity − missingQty − refundedQty`, nunca más. Va a la fila de custodia SOLO si su colocación sigue `placed` y su pedido NO
 * fue reembolsado ni es contracargo (B2); en otro caso a `stockQty` (`restock`): la unidad de una compra deshecha no revive en el
 * cajón. Solo los retiros de CUENTA (`orderId IS NULL`) llevan estas líneas.
 */
export async function returnWithdrawnToCustody(tx: Tx, shipmentRequestId: string, now: Date): Promise<{ units: number }> {
  const lines = await tx.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId, returnedAt: null }, orderBy: { id: 'asc' } });
  if (lines.length === 0) return { units: 0 };
  await lockAccessories(tx, lines.map((l) => l.accessoryId));
  let units = 0;
  for (const l of lines) {
    const cas = await tx.shipmentVaultAccessoryLine.updateMany({ where: { id: l.id, returnedAt: null }, data: { returnedAt: now } });
    if (cas.count !== 1) continue;
    const allocs = await tx.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: l.id, returnedAt: null }, orderBy: { id: 'asc' } });
    for (const a of allocs) {
      const mark = await tx.shipmentVaultAccessoryAllocation.updateMany({ where: { id: a.id, returnedAt: null }, data: { returnedAt: now } });
      if (mark.count !== 1) continue;
      const back = a.quantity - a.missingQty - a.refundedQty;
      if (back <= 0) continue;
      const [st] = await tx.$queryRaw<{ status: string; orderId: string; live: boolean }[]>`
        SELECT p."status"::text AS status, p."orderId", (${ORDER_NOT_REFUNDED}) AS live
          FROM "VaultPlacementAccessoryItem" i JOIN "VaultPlacement" p ON p.id = i."placementId" JOIN "Order" o ON o.id = p."orderId"
         WHERE i.id = ${a.vaultItemId} FOR UPDATE OF i`;
      if (st?.status === 'placed' && st.live) {
        const ok = await tx.$executeRaw`
          UPDATE "VaultPlacementAccessoryItem" i SET "custodyQty" = i."custodyQty" + ${back}::int
           WHERE i.id = ${a.vaultItemId}
             AND i."custodyQty" + ${back}::int + i."refundedQty"
                 + COALESCE((SELECT SUM(x."quantity") FROM "ShipmentVaultAccessoryAllocation" x WHERE x."vaultItemId" = i.id AND x."returnedAt" IS NULL), 0)
                 <= i."quantity" - i."missingQty"`;
        if (ok === 1) {
          units += back;
          continue;
        }
      }
      await addStock(tx, l.accessoryId, back, st?.orderId ?? null);
      units += back;
    }
  }
  return { units };
}

// ================================================================ 5. lectura

export interface CustodyLineDTO {
  orderId: string;
  orderNumber: string | null;
  units: number;
}
export interface CustodyAccessoryDTO {
  accessoryId: string;
  name: string;
  category: string;
  /** §2.5: la URL la da el servidor (`photoDTO`); ⛔ el front no arma rutas desde la versión. */
  photo: AccessoryPhotoDTO | null;
  units: number;
  lines: CustodyLineDTO[];
}

/** Σ `custodyQty` por accesorio de UN usuario, con el desglose por pedido. Solo filas con unidades en el cajón. */
export async function custodyOfUser(db: Pick<Tx, 'vaultPlacementAccessoryItem'>, userId: string): Promise<CustodyAccessoryDTO[]> {
  return custodyRowsOf(db, userId, false);
}

/**
 * `_4` §4.5c (R4) — «Mis accesorios» del CLIENTE (`GET /vault/accessories`): cuenta igual que «Tu cajón»; el faltante de colocación EN CURSO
 * (reembolso aún no `succeeded`) NO se descuenta. ⛔ NO sirve para decidir qué se puede retirar (`custodyOfUser`: esa unidad no está).
 */
export async function custodyViewOfUser(db: Pick<Tx, 'vaultPlacementAccessoryItem'>, userId: string): Promise<CustodyAccessoryDTO[]> {
  return custodyRowsOf(db, userId, true);
}

async function custodyRowsOf(db: Pick<Tx, 'vaultPlacementAccessoryItem'>, userId: string, includeMissingInProgress: boolean): Promise<CustodyAccessoryDTO[]> {
  const rows = await db.vaultPlacementAccessoryItem.findMany({
    where: {
      ...(includeMissingInProgress ? { OR: [{ custodyQty: { gt: 0 } }, { missingQty: { gt: 0 } }] } : { custodyQty: { gt: 0 } }),
      // B2 (§2.6c): un pedido reembolsado en total o en contracargo no deja custodia visible.
      placement: { ...(includeMissingInProgress ? {} : { status: 'placed' as const }), order: { userId, status: { notIn: ['refunded', 'chargeback'] }, refunds: { none: { kind: 'order_full', status: { not: 'failed' } } } } },
    },
    select: {
      custodyQty: true,
      missingQty: true,
      refund: { select: { status: true } },
      accessory: { select: { id: true, name: true, category: true, photoVersion: true } },
      placement: { select: { placedAt: true, order: { select: { id: true, orderNumber: true } } } },
    },
  });
  const by = new Map<string, CustodyAccessoryDTO>();
  for (const r of rows) {
    const units = r.custodyQty + (includeMissingInProgress && r.refund?.status !== 'succeeded' ? r.missingQty : 0);
    if (units <= 0) continue;
    const a = by.get(r.accessory.id) ?? { accessoryId: r.accessory.id, name: r.accessory.name, category: r.accessory.category, photo: r.accessory.photoVersion ? photoDTO(r.accessory.id, r.accessory.photoVersion) : null, units: 0, lines: [] };
    a.units += units;
    const o = r.placement.order;
    const line = a.lines.find((x) => x.orderId === o.id);
    if (line) line.units += units;
    else a.lines.push({ orderId: o.id, orderNumber: o.orderNumber, units });
    by.set(r.accessory.id, a);
  }
  return [...by.values()].sort((x, y) => cmp(x.name, y.name) || cmp(x.accessoryId, y.accessoryId));
}

// ================================================================ 6. reembolso de un renglón (admin)

/**
 * §2.7/§2.6b — `POST /admin/orders/:id/accessory-lines/:lineId/refund-delivered` sobre una orden `vault`: las `k` unidades salen
 * PRIMERO de la custodia (CAS `custodyQty ≥ q` + `refundedQty` en la MISMA sentencia ⇒ vuelven a `stockQty`, `restock`) y el resto
 * solo puede salir de asignaciones de retiros `enviado|entregado` (ya salieron; no vuelven, criterio 717; CAS por asignación).
 * Si aún faltan unidades y están en un retiro abierto (`solicitado|picking|guia`) ⇒ `409 ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL
 * {shipmentId}` (la única vía de sacar una unidad de un retiro abierto es marcarla `missing`); si no hay de dónde ⇒
 * `409 ACCESSORY_REFUND_EXCEEDS`. Cualquier 409 revierte la tx entera (cero escrituras). Dos actos simultáneos sobre la última
 * unidad (reembolso contra retiro) ⇒ uno gana el CAS, el otro `409`.
 * Paquete (P-AC-3/P-EN-5, entero): todos sus componentes íntegros en custodia o con faltante marcado, si no
 * `409 BUNDLE_PARTIALLY_WITHDRAWN`; además su deck reembolsado (`409 BUNDLE_REFUND_REQUIRES_DECK`). Devuelve las unidades repuestas.
 */
export async function applyVaultAccessoryRefund(
  tx: Tx,
  order: { id: string },
  line: { id: string; kind: 'accessory' | 'energy_bundle'; quantity: number; refundedQty: number },
  k: number,
  deckCovered: boolean,
): Promise<{ restocked: number }> {
  const rows = await guardVaultAccessoryRefund(tx, order, line, deckCovered);
  await lockAccessories(tx, rows.map((r) => r.accessoryId));
  const bundle = line.kind === 'energy_bundle';
  let want = bundle ? Number.POSITIVE_INFINITY : k;
  let restocked = 0;
  for (const r of rows) {
    if (want <= 0 || r.custodyQty <= 0) continue;
    const take = Math.min(want, r.custodyQty);
    const cas = await tx.$executeRaw`
      UPDATE "VaultPlacementAccessoryItem" SET "custodyQty" = "custodyQty" - ${take}::int, "refundedQty" = "refundedQty" + ${take}::int
       WHERE id = ${r.id} AND "custodyQty" >= ${take}::int`;
    if (cas !== 1) throw BusinessException.conflict('CONFLICT', 'The custody of this accessory changed concurrently');
    await addStock(tx, r.accessoryId, take, order.id);
    restocked += take;
    want -= take;
  }
  if (!bundle && want > 0) {
    const allocs = await tx.$queryRaw<{ id: string; shipmentId: string; status: string; room: number }[]>`
      SELECT a.id, s.id AS "shipmentId", s."status"::text AS status, (a.quantity - a."missingQty" - a."refundedQty") AS room
        FROM "ShipmentVaultAccessoryAllocation" a
        JOIN "ShipmentVaultAccessoryLine" l ON l.id = a."shipmentLineId"
        JOIN "ShipmentRequest" s ON s.id = l."shipmentRequestId"
       WHERE a."vaultItemId" = ANY(${rows.map((r) => r.id)}::text[]) AND a."returnedAt" IS NULL
       ORDER BY a."createdAt", a.id
         FOR UPDATE OF a`;
    for (const a of allocs) {
      if (want <= 0) break;
      if (a.room <= 0 || (a.status !== 'enviado' && a.status !== 'entregado')) continue;
      const take = Math.min(want, a.room);
      const cas = await tx.$executeRaw`
        UPDATE "ShipmentVaultAccessoryAllocation" SET "refundedQty" = "refundedQty" + ${take}::int
         WHERE id = ${a.id} AND "quantity" - "missingQty" - "refundedQty" >= ${take}::int`;
      if (cas !== 1) throw BusinessException.conflict('CONFLICT', 'The withdrawal of this accessory changed concurrently');
      want -= take;
    }
    if (want > 0) {
      const open = allocs.find((a) => a.room > 0 && OPEN_STATUSES.includes(a.status));
      if (open) throw BusinessException.conflict('ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL', 'These units are in a withdrawal that has not shipped yet', { shipmentId: open.shipmentId });
      throw BusinessException.conflict('ACCESSORY_REFUND_EXCEEDS', 'More units than remain refundable', { refundableQty: k - want });
    }
  }
  return { restocked };
}

/** Las guardas de §2.7 (⛔ ninguna escritura) con las filas de custodia del renglón bloqueadas `FOR UPDATE`. Sirve a la vista previa y al acto. */
export async function guardVaultAccessoryRefund(
  tx: Tx,
  order: { id: string },
  line: { id: string; kind: 'accessory' | 'energy_bundle' },
  deckCovered: boolean,
): Promise<{ id: string; custodyQty: number; quantity: number; missingQty: number; accessoryId: string }[]> {
  const placement = await tx.vaultPlacement.findUnique({ where: { orderId: order.id }, select: { id: true, status: true } });
  if (!placement || placement.status !== 'placed') {
    throw BusinessException.conflict('ITEM_REFUND_NOT_AVAILABLE', 'The accessory is not in the vault yet', { reason: 'not_placed' });
  }
  const rows = await tx.$queryRaw<{ id: string; custodyQty: number; quantity: number; missingQty: number; accessoryId: string }[]>`
    SELECT id, "custodyQty", "quantity", "missingQty", "accessoryId" FROM "VaultPlacementAccessoryItem"
     WHERE "placementId" = ${placement.id} AND "orderAccessoryLineId" = ${line.id} ORDER BY id FOR UPDATE`;
  if (rows.length === 0) throw BusinessException.notFound();
  if (line.kind === 'energy_bundle') {
    if (rows.some((r) => r.custodyQty !== r.quantity - r.missingQty)) {
      throw BusinessException.conflict('BUNDLE_PARTIALLY_WITHDRAWN', 'A component of this bundle was already withdrawn', {});
    }
    if (!deckCovered) throw BusinessException.conflict('BUNDLE_REFUND_REQUIRES_DECK', 'The deck of this bundle is not fully refunded');
  }
  return rows;
}

// ================================================================ 7. faltante en un retiro (§2.6, §2.6i)

/**
 * §2.6 — staff marca `missing` (o lo deshace) en una línea de retiro: las unidades faltantes se reparten entre sus asignaciones
 * (FIFO) y la línea queda `refundState='offered'` (o `none` si ya no falta nada). No toca existencias ni custodia: la unidad
 * perdida no vuelve a ningún lado. Con el reembolso ya hecho (`refunded`) no se puede cambiar (409).
 * §2.6i: el llamador toma ANTES el candado del paquete (`lockWithdrawalLineContext`) y rechaza con `MISSING_REFUND_LOCKED` si hay fila viva.
 */
export async function setWithdrawalLineMissing(
  tx: Tx,
  line: { id: string; refundState: string; quantity: number },
  missingQty: number,
): Promise<void> {
  if (line.refundState === 'refunded' || line.refundState === 'closed') throw BusinessException.conflict('CONFLICT', 'The missing units of this line were already refunded');
  const allocs = await tx.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: line.id, returnedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  let left = missingQty;
  for (const a of allocs) {
    const m = Math.min(left, a.quantity - a.refundedQty);
    left -= m;
    if (m !== a.missingQty) await tx.shipmentVaultAccessoryAllocation.update({ where: { id: a.id }, data: { missingQty: m } });
  }
  if (left > 0) throw BusinessException.conflict('CONFLICT', 'More missing units than the withdrawal holds');
}

/**
 * §2.6i — ¿la línea tiene alguna fila de reembolso de faltante VIVA (no `failed`) en cualquiera de sus asignaciones? Con una, marcar,
 * desmarcar o cambiar `missingQty` ⇒ `409 MISSING_REFUND_LOCKED {lineId}` (solo se libera si la fila falla).
 */
export async function hasLiveMissingRefund(db: Tx | Pick<Tx, 'shipmentVaultAccessoryAllocation' | 'paymentRefund'>, lineId: string): Promise<boolean> {
  const allocs = await db.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: lineId }, select: { id: true } });
  if (allocs.length === 0) return false;
  // §2.6j: obligación pendiente = fila viva, o fila `failed` con `owedAfterTotal` (el total no pagó esas unidades: su dinero sigue debido),
  // salvo en un pedido en contracargo (el banco ya devolvió todo: nada se debe, la línea se cierra).
  const n = await db.paymentRefund.count({
    where: { AND: [{ OR: [{ status: { not: 'failed' } }, { owedAfterTotal: true, order: { status: { not: 'chargeback' } } }] }, { OR: allocs.map((a) => ({ idempotencyKey: { startsWith: `vacc-wmissing:${a.id}:` } })) }] },
  });
  return n > 0;
}

/**
 * §2.6j — el reembolso total del pedido marca TODA fila de faltante VIVA (`requested|submitted`) del pedido con `owedAfterTotal`: el total NO la
 * cubre (cuenta como ya reembolsada), y si falla después su dinero sigue debido. Las `failed` (cubiertas por el total) y `succeeded` (ya pagadas)
 * no se marcan. El llamador ya tiene los candados del contexto del pedido (paquete → retiro → pedido). Idempotente. ⛔ El contracargo NO la usa.
 */
export async function markInFlightMissingRefundsOwed(tx: Tx, orderId: string): Promise<number> {
  return tx.paymentRefund.updateMany({
    where: { orderId, idempotencyKey: { startsWith: 'vacc-wmissing:' }, status: { in: ['requested', 'submitted'] }, owedAfterTotal: false },
    data: { owedAfterTotal: true },
  }).then((r) => r.count);
}

/**
 * §2.6j — el reembolso total M3 FALLÓ definitivo (la fila `order-full:` quedó `failed`): el total no pagó nada ni selló el pedido, así que las filas
 * de faltante que marcó (`owedAfterTotal`) dejan de ser «obligación tras el total»: se desmarcan (el pedido sigue sin devolver y la oferta normal
 * las cubre; el aviso al dueño no se dispara por una obligación que no existe). Si OTRA vía ya selló el pedido (`fullRefundClosedAt`), no se toca.
 * Bajo `Order FOR UPDATE` (mismo candado que el marcado). Idempotente.
 */
export async function unmarkOwedAfterFailedTotal(tx: Tx, orderId: string): Promise<number> {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
  const o = await tx.order.findUnique({ where: { id: orderId }, select: { fullRefundClosedAt: true } });
  if (!o || o.fullRefundClosedAt !== null) return 0;
  const live = await tx.paymentRefund.count({ where: { orderId, kind: 'order_full', status: { not: 'failed' } } });
  if (live > 0) return 0;
  return tx.paymentRefund.updateMany({ where: { orderId, idempotencyKey: { startsWith: 'vacc-wmissing:' }, owedAfterTotal: true }, data: { owedAfterTotal: false } }).then((r) => r.count);
}

export interface WithdrawalMissingRefundRow {
  allocationId: string;
  missing: number;
  orderId: string;
  orderAccessoryLineId: string;
  bundle: boolean;
  /** §2.6f: nº de filas `failed` de ESTA asignación (el «intento» de su llave). */
  attempt: number;
  /** §2.6i: esta fila lleva el residuo `R` del paquete (se congela en `PaymentRefund.carriesResidue`). */
  carriesResidue: boolean;
  /** §2.6j: la fila nace de una obligación pendiente tras el reembolso total (el pedido está sellado): se marca `owedAfterTotal` desde su creación. */
  owedAfterTotal: boolean;
  components: RefundComponents;
}

interface MissingRows {
  live: boolean;
  failed: number;
  keys: string[];
  /** §2.6j: tiene una fila `failed` con `owedAfterTotal` (obligación pendiente tras el reembolso total). */
  owed: boolean;
}

/** Asignaciones de una línea con su estado de reembolso: `live` = tiene fila no `failed`; `failed` = filas `failed` de su cantidad vigente; `lastFailedAt` = la más reciente. */
async function missingRowsByAllocation(db: Tx | Pick<Tx, 'paymentRefund'>, allocs: { id: string; missingQty: number }[]): Promise<Map<string, MissingRows>> {
  const out = new Map<string, MissingRows>();
  for (const a of allocs) out.set(a.id, { live: false, failed: 0, keys: [], owed: false });
  if (allocs.length === 0) return out;
  const rows = await db.paymentRefund.findMany({
    where: { OR: allocs.map((a) => ({ idempotencyKey: { startsWith: `vacc-wmissing:${a.id}:` } })) },
    select: { idempotencyKey: true, status: true, owedAfterTotal: true },
  });
  for (const r of rows) {
    const k = parseMissingRefundKey(r.idempotencyKey);
    const a = k && allocs.find((x) => x.id === k.allocationId);
    if (!k || !a) continue;
    const e = out.get(a.id) as MissingRows;
    if (r.status === 'failed') {
      if (k.missing === a.missingQty) e.failed += 1;
      if (r.owedAfterTotal) e.owed = true;
    } else e.live = true;
    if (k.missing === a.missingQty) e.keys.push(r.idempotencyKey);
  }
  return out;
}

/**
 * §2.6i — importe de `q` unidades de un paquete de `units` (U) y precio `price` (P) cuando ya hay `live` (L) unidades en filas vivas y
 * `residueTaken` indica si una fila viva lleva el residuo: `q×b`, más `R = P − U×b` solo si `R>0`, `L+q = U` y no `Rtomado`.
 * Función pura: el plan la usa por llamada y BWA-38/BWA-60 la usan como oráculo independiente.
 */
export function bundleBatchCents(price: number, units: number, live: number, q: number, residueTaken: boolean): { cents: number; carriesResidue: boolean } {
  if (units <= 0 || q <= 0) return { cents: 0, carriesResidue: false };
  const b = Math.floor(price / units);
  const R = price - units * b;
  const carriesResidue = R > 0 && !residueTaken && live + q === units;
  return { cents: q * b + (carriesResidue ? R : 0), carriesResidue };
}

interface BundleGroup {
  price: number;
  L: number;
  U: number;
  taken: boolean;
  qTotal: number;
  lastAlloc: string;
  /** §2.6j: asignación que HEREDA el residuo (fila `failed` con `owedAfterTotal` y `carriesResidue`, sin fila viva posterior). */
  heir: string | null;
}

/**
 * §2.6 `missingRefund` + §2.6i — oferta VIVA por asignación con faltante (se calcula en cada lectura, bajo el candado del paquete cuando
 * se va a pagar; ⛔ nada congelado). No ofrece: asignaciones con fila viva (ya reembolsadas o en vuelo), las de un pedido reembolsado en
 * total (el total devolvió «lo que quedaba»; salvo una cuya fila en vuelo falló DESPUÉS del total: el total no la cubrió) ni las de `excludeOrderId`.
 *  - Unidad suelta: `faltantes × unitPriceCents` del renglón de origen (precio PAGADO; ⛔ el descuento no se resta, como §2.4).
 *  - Paquete (U unidades, precio P; `b = ⌊P/U⌋`, `R = P − U·b`): `q·b`, más `R` solo si `R>0`, `L+q = U` y no hay `Rtomado`, con `L` = Σ `bundleUnits`
 *    de las filas vivas del paquete y `Rtomado` = hay fila viva con `carriesResidue`. Con varias asignaciones en la misma llamada `q` es
 *    la suma y el residuo va a la última por `allocationId`. ⛔ Nada depende de `createdAt`, `accessoryId`, orden de marcado ni posiciones.
 * El envío no se reembolsa. Filas con importe 0 no existen.
 */
export async function withdrawalMissingRefundPlan(db: Tx, lineId: string, opts: { excludeOrderId?: string } = {}): Promise<WithdrawalMissingRefundRow[]> {
  const allocs = await db.shipmentVaultAccessoryAllocation.findMany({
    where: { shipmentLineId: lineId, missingQty: { gt: 0 } },
    orderBy: { id: 'asc' },
    include: {
      vaultItem: {
        select: {
          bundleComponentId: true,
          orderAccessoryLine: { select: { id: true, unitPriceCents: true, orderId: true, order: true } },
        },
      },
    },
  });
  const byAlloc = await missingRowsByAllocation(db, allocs);
  const candidates = allocs.filter((a) => {
    const e = byAlloc.get(a.id);
    // §2.6f: una asignación con fila viva ya está reembolsada (o en vuelo): no se vuelve a ofrecer.
    if (e?.live) return false;
    const oal = a.vaultItem.orderAccessoryLine;
    // §2.6j: una OBLIGACIÓN pendiente del pedido excluido (fila `failed` con `owedAfterTotal`) NO se excluye: el total no la cubrió.
    if (opts.excludeOrderId !== undefined && oal.orderId === opts.excludeOrderId && !e?.owed) return false;
    // §2.6j: el contracargo cierra TODAS las asignaciones del pedido (el banco ya devolvió el dinero): nunca se re-ofrecen.
    if (oal.order.status === 'chargeback') return false;
    // §2.6d/§2.6e/§2.6j: el total ya devolvió estas unidades, salvo una OBLIGACIÓN pendiente (fila `failed` con `owedAfterTotal`: el total no
    // la cubrió porque estaba en vuelo). El chequeo es POR ASIGNACIÓN, no por el sello del pedido.
    if (oal.order.fullRefundClosedAt !== null && !e?.owed) return false;
    return true;
  });
  // §2.6i: por paquete, `L`, `Rtomado` y `U` (bajo el candado del paquete, que toma el llamador).
  const groups = new Map<string, BundleGroup>();
  for (const id of new Set(candidates.filter((a) => a.vaultItem.bundleComponentId !== null).map((a) => a.vaultItem.orderAccessoryLine.id))) {
    const mine = candidates.filter((a) => a.vaultItem.bundleComponentId !== null && a.vaultItem.orderAccessoryLine.id === id);
    const agg = await db.vaultPlacementAccessoryItem.aggregate({ where: { orderAccessoryLineId: id }, _sum: { quantity: true } });
    const live = await db.paymentRefund.findMany({ where: { accBundleId: id, status: { not: 'failed' } }, select: { bundleUnits: true, carriesResidue: true, idempotencyKey: true } });
    // §2.6j: el residuo de una fila `failed` con `owedAfterTotal` sigue siendo de su asignación hasta que un sucesor viva/`succeeded` lo tome:
    // `Rtomado` la cuenta (⛔ otra asignación no lo lleva en el ínterin; ⛔ doble residuo).
    const owedCarry = await db.paymentRefund.findMany({ where: { accBundleId: id, status: 'failed', owedAfterTotal: true, carriesResidue: true }, select: { idempotencyKey: true } });
    const liveAllocs = new Set(live.map((r) => parseMissingRefundKey(r.idempotencyKey)?.allocationId ?? ''));
    const heirs = owedCarry.map((r) => parseMissingRefundKey(r.idempotencyKey)?.allocationId).filter((x): x is string => !!x && !liveAllocs.has(x));
    groups.set(id, {
      price: mine[0].vaultItem.orderAccessoryLine.unitPriceCents,
      L: live.reduce((n, r) => n + (r.bundleUnits ?? 0), 0),
      U: Math.max(agg._sum.quantity ?? 1, 1),
      taken: live.some((r) => r.carriesResidue) || heirs.length > 0,
      heir: heirs.length > 0 ? heirs[0] : null,
      qTotal: mine.reduce((n, a) => n + a.missingQty, 0),
      lastAlloc: mine.reduce((m, a) => (a.id > m ? a.id : m), ''),
    });
  }
  const out: WithdrawalMissingRefundRow[] = [];
  for (const a of candidates) {
    const oal = a.vaultItem.orderAccessoryLine;
    const isBundle = a.vaultItem.bundleComponentId !== null;
    let cents = a.missingQty * oal.unitPriceCents;
    let carries = false;
    if (isBundle) {
      const g = groups.get(oal.id) as BundleGroup;
      const call = bundleBatchCents(g.price, g.U, g.L, g.qTotal, g.taken); // el residuo es de LA LLAMADA: lo lleva la última asignación por id
      // §2.6j: la heredera lleva el residuo aunque `L+q<U` (unidades cubiertas por el total); si no, la regla de §2.6i.
      carries = a.id === g.heir || (call.carriesResidue && a.id === g.lastAlloc);
      const b = Math.floor(g.price / g.U);
      cents = a.missingQty * b + (carries ? g.price - g.U * b : 0);
    }
    if (cents <= 0) continue;
    out.push({
      allocationId: a.id,
      missing: a.missingQty,
      orderId: oal.orderId,
      orderAccessoryLineId: oal.id,
      bundle: isBundle,
      attempt: byAlloc.get(a.id)?.failed ?? 0,
      carriesResidue: carries,
      // §2.6j: nace marcada si el pedido ya está sellado o si la asignación arrastra una obligación (fila `failed` con `owedAfterTotal`).
      owedAfterTotal: oal.order.fullRefundClosedAt !== null || (byAlloc.get(a.id)?.owed ?? false),
      components: itemMissingRefundComponents(oal.order, cents),
    });
  }
  return out;
}

/** Σ de la oferta viva de la línea (centavos); 0 si no hay nada que ofrecer. */
export async function liveMissingOfferCents(db: Tx, lineId: string): Promise<number> {
  return (await withdrawalMissingRefundPlan(db, lineId)).reduce((n, r) => n + r.components.amountCents, 0);
}

/**
 * Llave del reembolso de faltante por asignación (§2.6h): `vacc-wmissing:<asignación>:<faltantes>[:<intento>]`. `intento` = nº de filas
 * `failed` de la asignación (0 se omite). Sin `:j`: el importe ya no depende de posiciones.
 */
export function missingRefundKey(allocationId: string, missing: number, attempt: number): string {
  return `vacc-wmissing:${allocationId}:${missing}${attempt > 0 ? `:${attempt}` : ''}`;
}

/** Lee también el sufijo antiguo `:j<j>` (§2.6h: se ignora) para no perder filas ya escritas con él. */
export function parseMissingRefundKey(key: string): { allocationId: string; missing: number; attempt: number } | null {
  const m = /^vacc-wmissing:([^:]+):(\d+)(?::j\d+)?(?::(\d+))?$/.exec(key);
  return m ? { allocationId: m[1], missing: Number(m[2]), attempt: m[3] ? Number(m[3]) : 0 } : null;
}

/** Llaves de TODAS las filas de reembolso de faltante de la línea (cualquier intento y estado), por la cantidad vigente de cada asignación. */
export async function missingRefundKeysOf(db: Tx | Pick<Tx, 'shipmentVaultAccessoryAllocation' | 'paymentRefund'>, lineId: string): Promise<string[]> {
  const allocs = await db.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: lineId, missingQty: { gt: 0 } }, select: { id: true, missingQty: true }, orderBy: { id: 'asc' } });
  const by = await missingRowsByAllocation(db, allocs);
  return allocs.flatMap((a) => by.get(a.id)?.keys ?? []).sort();
}

/**
 * §2.6d (BWA-35) — Stripe rechazó de forma DEFINITIVA una fila `vacc-wmissing:…` (ya marcada `failed` en `tx`). Si TODAS las filas de ese
 * intento quedaron `failed`, la línea vuelve `refunded → offered` (CAS), con `lastAttemptFailed=true`, `refundAttempt+1`, y se deshace
 * `OrderAccessoryLine.refundedQty` de lo que ese intento sumó (para que el reintento no choque con `ACCESSORY_REFUND_EXCEEDS`).
 * §2.6i: solo SU asignación vuelve a `offered` (la fila `failed` libera sus unidades y, si llevaba `R`, el residuo: `L`/`Rtomado` se leen de
 * las filas vivas); `offerCents` NO se reescribe (la oferta es viva). El llamador tomó antes `lockMissingFailureContext`. Devuelve si reabrió.
 */
export async function reopenMissingOfferAfterFailure(tx: Tx, idempotencyKey: string): Promise<boolean> {
  const k = parseMissingRefundKey(idempotencyKey);
  if (!k) return false;
  const alloc = await tx.shipmentVaultAccessoryAllocation.findUnique({ where: { id: k.allocationId }, select: { shipmentLineId: true, missingQty: true, vaultItem: { select: { bundleComponentId: true, orderAccessoryLineId: true } } } });
  if (!alloc) return false;
  const lineId = alloc.shipmentLineId;
  await tx.$queryRaw`SELECT id FROM "ShipmentVaultAccessoryLine" WHERE id = ${lineId} FOR UPDATE`;
  const line = await tx.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lineId }, select: { refundState: true } });
  // §2.6j: una línea `closed` (por el total de OTRO pedido de la línea, o por el total del mismo pedido con la fila en vuelo) se REABRE si tras el
  // fallo queda algo que ofrecer: la oferta VIVA decide (obligación `owedAfterTotal`, o un pedido de la línea que sigue sin devolver). Lo cubierto por
  // el total o por el contracargo no entra en la oferta ⇒ no reabre.
  if (line.refundState !== 'refunded' && line.refundState !== 'offered' && line.refundState !== 'closed') return false;
  // §2.6f (BWA-43): regla POR FILA. La fila fallida deshace SU `refundedQty`; las filas vivas de otras asignaciones se quedan.
  if (k.missing === alloc.missingQty && alloc.vaultItem.bundleComponentId === null) {
    await tx.$executeRaw`UPDATE "OrderAccessoryLine" SET "refundedQty" = "refundedQty" - ${alloc.missingQty}::int WHERE id = ${alloc.vaultItem.orderAccessoryLineId} AND "refundedQty" >= ${alloc.missingQty}::int`;
  }
  if ((await liveMissingOfferCents(tx, lineId)) <= 0) {
    // §2.6j: nada que re-ofrecer (el pedido ya fue devuelto por contracargo o por el total): una línea `refunded` sin filas vivas queda `closed` ⇒
    // `refund-missing` ⇒ `409 REFUND_ALREADY_COVERED` (⛔ ni 200 de repetición ni fila nueva).
    if (line.refundState === 'refunded' && !(await hasLiveMissingRefund(tx, lineId))) {
      await tx.shipmentVaultAccessoryLine.updateMany({ where: { id: lineId, refundState: 'refunded' }, data: { refundState: 'closed', refundedAt: null } });
    }
    return false;
  }
  const reopened = await tx.shipmentVaultAccessoryLine.updateMany({
    where: { id: lineId, refundState: { in: ['refunded', 'closed'] } },
    data: { refundState: 'offered', refundedAt: null, lastAttemptFailed: true, refundAttempt: { increment: 1 } },
  });
  if (reopened.count === 1) return true;
  const still = await tx.shipmentVaultAccessoryLine.updateMany({ where: { id: lineId, refundState: 'offered' }, data: { lastAttemptFailed: true } });
  return still.count === 1;
}

// ================================================================ 8. orden ÚNICO de candados (§2.6i)
//
// paquete (ids ascendentes) → `ShipmentRequest` (retiro) → `Order` → líneas (id ascendente). Quien no conoce el paquete hasta leer la línea lo
// resuelve SIN candado, bloquea en orden y revalida. ⛔ línea → Order. Todas las rutas (`refund-missing`, `refund-delivered`, reembolso total,
// contracargo, marcar/desmarcar, cancelar retiro y webhooks de fallo) usan estos cuerpos.

/** Ids (ascendentes) de los paquetes de energías (línea de pedido) de las asignaciones de los retiros dados. */
async function bundleLineIdsOfShipments(tx: Tx, shipmentIds: readonly string[]): Promise<string[]> {
  if (shipmentIds.length === 0) return [];
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT i."orderAccessoryLineId" AS id
      FROM "ShipmentVaultAccessoryAllocation" a
      JOIN "ShipmentVaultAccessoryLine" l ON l.id = a."shipmentLineId"
      JOIN "VaultPlacementAccessoryItem" i ON i.id = a."vaultItemId"
     WHERE l."shipmentRequestId" = ANY(${[...shipmentIds]}::text[]) AND i."bundleComponentId" IS NOT NULL
     ORDER BY 1`;
  return rows.map((r) => r.id);
}

/** Candado 2: los retiros, en una sola sentencia por id ascendente. */
async function lockShipmentRows(tx: Tx, shipmentIds: readonly string[]): Promise<void> {
  if (shipmentIds.length === 0) return;
  await tx.$queryRaw`SELECT id FROM "ShipmentRequest" WHERE id = ANY(${[...new Set(shipmentIds)].sort(cmp)}::text[]) ORDER BY id FOR UPDATE`;
}

/**
 * Retiro cancelado o cerrado (`returnWithdrawnToCustody`): candado de los paquetes de sus asignaciones y luego el del retiro. Va ANTES de
 * cualquier escritura sobre el retiro, su línea o el pedido.
 */
export async function lockShipmentWithBundles(tx: Tx, shipmentId: string): Promise<void> {
  await lockBundleLines(tx, await bundleLineIdsOfShipments(tx, [shipmentId]));
  await lockShipmentRows(tx, [shipmentId]);
}

/**
 * Reembolso total / contracargo / `refund-delivered` de un pedido: paquetes (los del pedido, los extra y los de las asignaciones de los
 * retiros que se van a bloquear) y luego los retiros con unidades de la colocación del pedido (más `extraShipmentIds`, p. ej. los de las
 * piezas). Devuelve los ids de retiro bloqueados. Sin colocación ⇒ solo los extra.
 */
export async function lockVaultOrderContext(tx: Tx, orderId: string, extraShipmentIds: readonly string[] = [], extraBundleLineIds: readonly string[] = []): Promise<string[]> {
  const placement = await tx.vaultPlacement.findUnique({ where: { orderId }, select: { id: true } });
  const own = placement
    ? await tx.$queryRaw<{ id: string }[]>`
        SELECT DISTINCT l."shipmentRequestId" AS id
          FROM "ShipmentVaultAccessoryAllocation" a
          JOIN "ShipmentVaultAccessoryLine" l ON l.id = a."shipmentLineId"
          JOIN "VaultPlacementAccessoryItem" i ON i.id = a."vaultItemId"
         WHERE i."placementId" = ${placement.id} AND a."returnedAt" IS NULL`
    : [];
  const shipmentIds = [...new Set([...own.map((r) => r.id), ...extraShipmentIds])].sort(cmp);
  const orderBundles = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT i."orderAccessoryLineId" AS id
      FROM "VaultPlacementAccessoryItem" i JOIN "VaultPlacement" p ON p.id = i."placementId"
     WHERE p."orderId" = ${orderId} AND i."bundleComponentId" IS NOT NULL`;
  const bundleIds = [...new Set([...orderBundles.map((r) => r.id), ...extraBundleLineIds, ...(await bundleLineIdsOfShipments(tx, shipmentIds))])].sort(cmp);
  await lockBundleLines(tx, bundleIds);
  await lockShipmentRows(tx, shipmentIds);
  return shipmentIds;
}

/**
 * Marcar/desmarcar y `refund-missing` de UNA línea de retiro: paquetes de sus asignaciones → el retiro → los pedidos de origen (id asc.) → la
 * línea. Devuelve los pedidos de origen (para las defensas de remanente de quien llama).
 */
export async function lockWithdrawalLineContext(tx: Tx, shipmentId: string, lineId: string): Promise<{ bundleLineIds: string[]; orderIds: string[] }> {
  const own = await tx.shipmentVaultAccessoryAllocation.findMany({
    where: { shipmentLineId: lineId },
    select: { vaultItem: { select: { bundleComponentId: true, orderAccessoryLine: { select: { id: true, orderId: true } } } } },
  });
  const bundleLineIds = [...new Set(own.filter((x) => x.vaultItem.bundleComponentId !== null).map((x) => x.vaultItem.orderAccessoryLine.id))].sort(cmp);
  const orderIds = [...new Set(own.map((x) => x.vaultItem.orderAccessoryLine.orderId))].sort(cmp);
  await lockBundleLines(tx, bundleLineIds);
  await lockShipmentRows(tx, [shipmentId]);
  if (orderIds.length > 0) await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ANY(${orderIds}::text[]) ORDER BY id FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "ShipmentVaultAccessoryLine" WHERE id = ${lineId} FOR UPDATE`;
  return { bundleLineIds, orderIds };
}

/**
 * Fallo de una fila `vacc-wmissing:` (síncrono o `refund.updated`): el mismo orden que `refund-missing`, ANTES de marcar la fila `failed`.
 * Una llave que no es de faltante de retiro no bloquea nada.
 */
export async function lockMissingFailureContext(tx: Tx, idempotencyKey: string): Promise<void> {
  const k = parseMissingRefundKey(idempotencyKey);
  if (!k) return;
  const alloc = await tx.shipmentVaultAccessoryAllocation.findUnique({ where: { id: k.allocationId }, select: { shipmentLineId: true, shipmentLine: { select: { shipmentRequestId: true } } } });
  if (!alloc) return;
  await lockWithdrawalLineContext(tx, alloc.shipmentLine.shipmentRequestId, alloc.shipmentLineId);
}
