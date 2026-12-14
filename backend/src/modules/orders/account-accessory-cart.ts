/**
 * account-accessory-cart.ts — accesorios y paquete de energías en la compra CON CUENTA, que va SIEMPRE a bóveda
 * (docs/API_CONTRACT_BOVEDA_WA_ACC.md §2.1, BWA-5). Reusa el carrito del invitado (`guest-accessory-cart.ts`: precio y costo
 * congelados, apartado, validador de decks) y solo agrega lo propio de la cuenta:
 *  - `ownAccessoryReservations`: las órdenes `pending` PROPIAS con renglones de accesorio (un carrito de SOLO accesorios no tiene
 *    piezas que lo delaten en el pre-scan por piezas), para reusarlas o sustituirlas bajo la puerta del cliente (§4-R.2).
 *  - `sameAccessoryCartOf`: el reuso exige el MISMO multiconjunto de accesorios y de paquetes, todos aún apartados.
 *  - `accountAccessoryResponse`: la parte aditiva de `session` (renglones y paquetes de lo CREADO o de lo congelado al reusar).
 * ⛔ Un pedido a bóveda no cobra envío (sin caja, sin tarifa): el desglose es `computeCartBreakdown(Σ piezas + Σ accesorios)`.
 */
import { Prisma } from '@prisma/client';
import { sameLooseCart } from './accessory-cart';
import { photoDTO } from '../accessories/accessory-dto';
import type { EnergyBundleDTO } from '../decks-meta/energy-bundle';
import { discountedAccessoryLine } from '../discounts/discount-lines';
import { SessionAccessoryPart, orderAccessoryCartOf, sameSlugSet, sessionLinesDtoOf } from './guest-accessory-cart';
import type { OwnReservation } from './orders.service';

type Db = Prisma.TransactionClient;

export const hasAccessoryCart = (i: { accessoryLines?: readonly unknown[]; deckPulls?: readonly unknown[] }): boolean =>
  (i.accessoryLines?.length ?? 0) > 0 || (i.deckPulls?.length ?? 0) > 0;

/** Las órdenes `pending` de bóveda de la cuenta que apartan accesorios (vivas o vencidas sin barrer). */
export async function ownAccessoryOrderIds(db: Db | { order: Db['order'] }, userId: string): Promise<string[]> {
  const rows = await db.order.findMany({
    where: { userId, status: 'pending', fulfillmentMode: 'vault', accessoryLines: { some: { status: 'reserved' } } },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  return rows.map((r) => r.id);
}

/**
 * Las reservas PROPIAS que solo se ven por sus renglones de accesorio (las que intersecan el carrito por piezas ya las trae
 * `findOwnLiveReservations`). `heldAlive` de una orden SIN piezas = todos sus renglones `reserved` y sin vencer; con piezas,
 * conservadoramente `false` (no se reusa: se sustituye, que es lo seguro).
 */
export async function ownAccessoryReservations(tx: Db, userId: string, now: Date, exclude: ReadonlySet<string>): Promise<OwnReservation[]> {
  const ids = (await ownAccessoryOrderIds(tx, userId)).filter((id) => !exclude.has(id));
  if (ids.length === 0) return [];
  const orders = await tx.order.findMany({
    where: { id: { in: ids } },
    include: { items: true, accessoryLines: { select: { status: true, reservedUntil: true } } },
  });
  return orders.map(({ accessoryLines, ...order }) => ({
    order,
    heldItemIds: [],
    heldAlive: order.items.length === 0 && accessoryLines.every((l) => l.status === 'reserved' && l.reservedUntil.getTime() > now.getTime()),
  }));
}

/** §4-R.2 regla 1 con accesorios: el MISMO multiconjunto `(accessoryId, quantity)` y el mismo conjunto de paquetes, aún apartados. */
export async function sameAccessoryCartOf(tx: Db, orderId: string, part: SessionAccessoryPart | null): Promise<boolean> {
  const cart = await orderAccessoryCartOf(tx, orderId);
  if (!cart.allReserved) return false;
  return sameLooseCart(cart.loose, part?.looseWants ?? []) && sameSlugSet(cart.bundleSlugs, part?.bundleSlugs ?? []);
}

/** La parte aditiva de la respuesta de `session`: lo CREADO (precios del catálogo de hoy, congelados) o lo congelado al reusar. */
export async function accountAccessoryResponse(
  db: Db,
  orderId: string,
  part: SessionAccessoryPart | null,
  created: { unitDiscount?: ReadonlyMap<string, number> | null } | null,
): Promise<{ accessoryLines: Awaited<ReturnType<typeof sessionLinesDtoOf>>; energyBundles: EnergyBundleDTO[] }> {
  if (created) {
    const lines = (part?.loose ?? []).map((l) => ({
      accessoryId: l.row.id,
      name: l.row.name,
      category: l.row.category,
      energyType: l.row.energyType,
      unitPriceCents: l.row.priceCents,
      quantity: l.quantity,
      lineTotalCents: l.row.priceCents * l.quantity,
      photo: photoDTO(l.row.id, l.row.photoVersion),
    }));
    const unit = created.unitDiscount ?? null;
    return {
      accessoryLines: unit ? lines.map((l, i) => discountedAccessoryLine(l, i, unit)) : lines,
      energyBundles: (part?.bundles ?? []).map((b) => b.bundle) as EnergyBundleDTO[],
    };
  }
  const frozenBundles = await db.orderAccessoryLine.findMany({ where: { orderId, kind: 'energy_bundle' }, select: { deckSlug: true, unitPriceCents: true } });
  const priceBySlug = new Map(frozenBundles.map((b) => [b.deckSlug, b.unitPriceCents]));
  return {
    accessoryLines: await sessionLinesDtoOf(db, orderId),
    energyBundles: (part?.bundles ?? []).map((b) => ({ ...b.bundle, priceCents: priceBySlug.get(b.deckSlug) ?? b.bundle.priceCents })) as EnergyBundleDTO[],
  };
}
