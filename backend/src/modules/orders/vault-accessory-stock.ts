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
 *  4. `returnWithdrawnToCustody`   — retiro cancelado antes de salir: las unidades vuelven a su fila (BWA-11), o a
 *     `stockQty` si su colocación ya se canceló (reembolso/contracargo).
 *  5. `custodyOfUser`              — Σ `custodyQty` por usuario y accesorio (⛔ sin tabla de saldo aparte).
 *
 * ⛔ Cero precio de mercado: un accesorio no entra a `totalValueMxnCents` ni a `pieceCount` (BWA-14).
 */
import { Prisma } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { AccessoryPhotoDTO, photoDTO } from '../accessories/accessory-dto';
import { lockAccessories } from './accessory-stock';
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

/**
 * §2.7 (total) y §2.8 (contracargo). `placementCancelledNow` = quien llama ganó el CAS `pending → cancelled` de la colocación
 * en ESTA tx ⇒ nada llegó a custodia y vuelve `quantity − missingQty` (la mercancía nunca salió, §AC.6 (5)). Con la colocación
 * `placed`, vuelve lo que SIGA en `custodyQty` (CAS a 0). Un renglón `settledWithoutStock` nunca salió de existencias ⇒ 0.
 * Un renglón cuyas unidades válidas volvieron TODAS pasa `sold → restocked` (como el directo).
 */
export async function restockVaultCustody(tx: Tx, orderId: string, now: Date, opts: { placementCancelledNow: boolean }): Promise<{ units: number }> {
  const placement = await tx.vaultPlacement.findUnique({ where: { orderId }, select: { id: true } });
  if (!placement) return { units: 0 };
  const locked = await tx.$queryRaw<{ id: string; custodyQty: number }[]>`
    SELECT id, "custodyQty" FROM "VaultPlacementAccessoryItem" WHERE "placementId" = ${placement.id} ORDER BY id FOR UPDATE`;
  if (locked.length === 0) return { units: 0 };
  const custodyOf = new Map(locked.map((r) => [r.id, r.custodyQty]));
  const items = await tx.vaultPlacementAccessoryItem.findMany({
    where: { placementId: placement.id },
    include: { orderAccessoryLine: { select: { id: true, settledWithoutStock: true } } },
    orderBy: { id: 'asc' },
  });
  await lockAccessories(tx, items.map((i) => i.accessoryId));
  let units = 0;
  const perLine = new Map<string, { allBack: boolean; any: boolean }>();
  for (const it of items) {
    const inDrawer = custodyOf.get(it.id) ?? 0;
    let leaving = 0;
    if (inDrawer > 0) {
      const cas = await tx.vaultPlacementAccessoryItem.updateMany({ where: { id: it.id, custodyQty: inDrawer }, data: { custodyQty: 0 } });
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
    const agg = perLine.get(it.orderAccessoryLineId) ?? { allBack: true, any: false };
    agg.any = true;
    if (!valid || back !== it.quantity - it.missingQty) agg.allBack = false;
    perLine.set(it.orderAccessoryLineId, agg);
  }
  for (const [lineId, a] of perLine) {
    if (a.any && a.allBack) await tx.orderAccessoryLine.updateMany({ where: { id: lineId, status: 'sold' }, data: { status: 'restocked', restockedAt: now } });
  }
  return { units };
}

// ================================================================ 3. retiro

export interface WithdrawWant {
  accessoryId: string;
  quantity: number;
}

/**
 * §2.6 — dentro de la tx SERIALIZABLE del retiro, tras crear el `ShipmentRequest`. FIFO por `placedAt` (desempate por id).
 * Se excluyen las filas de una orden con reembolso total en vuelo (`order_full` no fallido): su custodia ya es del reembolso.
 * `FOR UPDATE OF i` + CAS: dos retiros por la última unidad ⇒ el segundo ve 0 (o reintenta por serialización) ⇒ `409`.
 */
export async function withdrawFromCustody(tx: Tx, userId: string, shipmentRequestId: string, wants: readonly WithdrawWant[]): Promise<void> {
  const total = new Map<string, number>();
  for (const w of wants) total.set(w.accessoryId, (total.get(w.accessoryId) ?? 0) + w.quantity);
  for (const [accessoryId, quantity] of [...total].sort(([a], [b]) => cmp(a, b))) {
    const rows = await tx.$queryRaw<{ id: string; custodyQty: number }[]>`
      SELECT i.id, i."custodyQty"
        FROM "VaultPlacementAccessoryItem" i
        JOIN "VaultPlacement" p ON p.id = i."placementId"
        JOIN "Order" o ON o.id = p."orderId"
       WHERE o."userId" = ${userId} AND i."accessoryId" = ${accessoryId} AND i."custodyQty" > 0 AND p."status"::text = 'placed'
         AND NOT EXISTS (SELECT 1 FROM "PaymentRefund" pr WHERE pr."orderId" = o.id AND pr."kind"::text = 'order_full' AND pr."status"::text <> 'failed')
       ORDER BY p."placedAt" ASC, i.id ASC
         FOR UPDATE OF i`;
    const available = rows.reduce((a, r) => a + r.custodyQty, 0);
    if (available < quantity) {
      throw BusinessException.conflict('ACCESSORY_CUSTODY_INSUFFICIENT', 'Not enough units of this accessory in custody', { accessoryId, available });
    }
    let left = quantity;
    const allocation: { itemId: string; qty: number }[] = [];
    for (const r of rows) {
      if (left === 0) break;
      const take = Math.min(left, r.custodyQty);
      const cas = await tx.$executeRaw`
        UPDATE "VaultPlacementAccessoryItem" SET "custodyQty" = "custodyQty" - ${take}::int WHERE id = ${r.id} AND "custodyQty" >= ${take}::int`;
      if (cas !== 1) throw BusinessException.conflict('ACCESSORY_CUSTODY_INSUFFICIENT', 'Not enough units of this accessory in custody', { accessoryId, available: 0 });
      allocation.push({ itemId: r.id, qty: take });
      left -= take;
    }
    await tx.shipmentVaultAccessoryLine.create({
      data: { shipmentRequestId, accessoryId, quantity, custodyAllocation: allocation as unknown as Prisma.InputJsonValue },
    });
  }
}

/**
 * §2.6 / BWA-23 — la caja del retiro, en la MISMA tx que lo crea: `box-fit` (§AC.7) sobre las unidades de los accesorios (las cartas
 * no tienen medidas y F3 prohíbe inventarlas). Sin unidades con medidas o sin cajas con tarifa ⇒ no escribe nada (`boxSnapshot` nulo,
 * `boxReview=false`). ⛔ Solo informa: la tarifa del retiro NO cambia (un solo cobro, `shipment_fee`/la tarifa vigente).
 */
export async function recordWithdrawalBox(tx: Tx, shipmentRequestId: string, wants: readonly WithdrawWant[], baseFeeCents: number): Promise<void> {
  const ids = [...new Set(wants.map((w) => w.accessoryId))];
  const rows = await tx.accessory.findMany({ where: { id: { in: ids } }, select: { id: true, category: true, lengthMm: true, widthMm: true, heightMm: true, weightG: true } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const units = fitUnitsOf(wants.filter((w) => byId.has(w.accessoryId)).map((w) => ({ quantity: w.quantity, accessory: byId.get(w.accessoryId)! })));
  if (units.length === 0) return;
  const pk = await tx.shippingPackage.findMany({
    where: { active: true, customerFeeCents: { not: null } },
    select: { code: true, label: true, lengthCm: true, widthCm: true, heightCm: true, customerFeeCents: true, sortOrder: true },
  });
  const boxes: FitBox[] = pk.map((r) => ({ ...r, customerFeeCents: r.customerFeeCents as number }));
  const choice = chooseBox(units, boxes);
  const snap = boxSnapshotOf(choice, baseFeeCents, units);
  if (!choice || !snap) return;
  await tx.shipmentRequest.update({ where: { id: shipmentRequestId }, data: { boxSnapshot: snap as unknown as Prisma.InputJsonValue, boxReview: choice.review } });
}

/**
 * §2.6 «Retiro cancelado o fallido antes de salir» — las unidades vuelven a la fila de custodia de la que salieron (CAS
 * `returnedAt IS NULL` ⇒ una sola devolución por renglón). Si su colocación ya se canceló (reembolso total / contracargo), la
 * unidad no puede volver a custodia de una compra deshecha ⇒ vuelve a `stockQty` (`restock`). Solo los retiros de CUENTA
 * (`orderId IS NULL`) llevan estas líneas.
 */
export async function returnWithdrawnToCustody(tx: Tx, shipmentRequestId: string, now: Date): Promise<{ units: number }> {
  const lines = await tx.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId, returnedAt: null }, orderBy: { id: 'asc' } });
  if (lines.length === 0) return { units: 0 };
  await lockAccessories(tx, lines.map((l) => l.accessoryId));
  let units = 0;
  for (const l of lines) {
    const cas = await tx.shipmentVaultAccessoryLine.updateMany({ where: { id: l.id, returnedAt: null }, data: { returnedAt: now } });
    if (cas.count !== 1) continue;
    const alloc = (l.custodyAllocation ?? []) as { itemId: string; qty: number }[];
    for (const a of alloc) {
      const [st] = await tx.$queryRaw<{ status: string; orderId: string }[]>`
        SELECT p."status"::text AS status, p."orderId" FROM "VaultPlacementAccessoryItem" i JOIN "VaultPlacement" p ON p.id = i."placementId"
         WHERE i.id = ${a.itemId} FOR UPDATE OF i`;
      if (st?.status === 'placed') {
        const back = await tx.$executeRaw`
          UPDATE "VaultPlacementAccessoryItem" SET "custodyQty" = "custodyQty" + ${a.qty}::int
           WHERE id = ${a.itemId} AND "custodyQty" + ${a.qty}::int <= "quantity" - "missingQty"`;
        if (back === 1) {
          units += a.qty;
          continue;
        }
      }
      await addStock(tx, l.accessoryId, a.qty, st?.orderId ?? null);
      units += a.qty;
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
  const rows = await db.vaultPlacementAccessoryItem.findMany({
    where: { custodyQty: { gt: 0 }, placement: { status: 'placed', order: { userId } } },
    select: {
      custodyQty: true,
      accessory: { select: { id: true, name: true, category: true, photoVersion: true } },
      placement: { select: { placedAt: true, order: { select: { id: true, orderNumber: true } } } },
    },
  });
  const by = new Map<string, CustodyAccessoryDTO>();
  for (const r of rows) {
    const a = by.get(r.accessory.id) ?? { accessoryId: r.accessory.id, name: r.accessory.name, category: r.accessory.category, photo: r.accessory.photoVersion ? photoDTO(r.accessory.id, r.accessory.photoVersion) : null, units: 0, lines: [] };
    a.units += r.custodyQty;
    const o = r.placement.order;
    const line = a.lines.find((x) => x.orderId === o.id);
    if (line) line.units += r.custodyQty;
    else a.lines.push({ orderId: o.id, orderNumber: o.orderNumber, units: r.custodyQty });
    by.set(r.accessory.id, a);
  }
  return [...by.values()].sort((x, y) => cmp(x.name, y.name) || cmp(x.accessoryId, y.accessoryId));
}

// ================================================================ 6. reembolso de un renglón (admin)

/**
 * §2.7 — `POST /admin/orders/:id/accessory-lines/:lineId/refund-delivered` sobre una orden `vault`: las `k` unidades se toman
 * PRIMERO de la custodia (CAS `custodyQty ≥ q` por fila ⇒ vuelven a `stockQty`, `restock`) y el resto son unidades ya retiradas
 * (no vuelven, criterio 717). Una unidad reembolsada no puede retirarse: el CAS del retiro (2.6) la deja fuera. Dos actos
 * simultáneos sobre la última unidad ⇒ uno gana el CAS, el otro `409 CONFLICT`.
 * Paquete (P-AC-3/P-EN-5, entero): todos sus componentes íntegros en custodia o con faltante marcado, si no
 * `409 BUNDLE_PARTIALLY_WITHDRAWN`; además su deck reembolsado (`409 BUNDLE_REFUND_REQUIRES_DECK`). Ninguna escritura antes de que
 * las guardas pasen. Devuelve las unidades repuestas a existencias.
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
  let want = line.kind === 'energy_bundle' ? Number.POSITIVE_INFINITY : k;
  let restocked = 0;
  for (const r of rows) {
    if (want <= 0 || r.custodyQty <= 0) continue;
    const take = Math.min(want, r.custodyQty);
    const cas = await tx.$executeRaw`
      UPDATE "VaultPlacementAccessoryItem" SET "custodyQty" = "custodyQty" - ${take}::int WHERE id = ${r.id} AND "custodyQty" >= ${take}::int`;
    if (cas !== 1) throw BusinessException.conflict('CONFLICT', 'The custody of this accessory changed concurrently');
    await addStock(tx, r.accessoryId, take, order.id);
    restocked += take;
    want -= take;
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
