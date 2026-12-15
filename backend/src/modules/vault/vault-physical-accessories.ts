/**
 * vault-physical-accessories.ts — §BOVEDA-WA-ACC_3 §3.1: los ACCESORIOS en «qué debe haber» (`accessoryItems[]` y
 * `counts.accessories`). Puro y de solo lectura: se calcula al leer, de las filas vivas de `VaultPlacementAccessoryItem`
 * (⛔ sin tabla de saldo, sin job). Una fila POR `accessoryId`; un paquete de energías se lista POR ENERGÍA y solo asoma
 * en `orderRefs[].bundleDeckName`.
 *
 * Decisiones donde el contrato no cierra (anotadas en docs/STATUS.md):
 *  · (a) el faltante de COLOCACIÓN cuenta como faltante hasta que su reembolso (`VaultPlacementAccessoryItem.refund`) esté `succeeded`.
 *  · `pendingQty` resta Σ `a.quantity` de las asignaciones vivas (no `a.quantity − a.missingQty − a.refundedQty` como dice la
 *    fórmula literal del contrato): `a.missingQty ⊆ a.quantity`, y esas unidades ya salen por `missingQty`; restar menos las
 *    contaría dos veces (BWA-71: 3 uds, 1 faltante ⇒ inWithdrawal 2 + missing 1 = 3, no 4).
 */
import { Logger } from '@nestjs/common';
import { AccessoryPhotoDTO, photoDTO } from '../accessories/accessory-dto';

const LIVE_WITHDRAWAL = new Set(['picking', 'guia', 'enviado']);

export interface AccessoryAllocationRow {
  quantity: number;
  missingQty: number;
  refundedQty: number;
  returnedAt: Date | null;
  shipmentLine: { refundState: string; shipmentRequest: { status: string } };
}

export interface AccessoryCustodyRow {
  id: string;
  quantity: number;
  missingQty: number;
  custodyQty: number;
  refundedQty: number;
  accessory: { id: string; name: string; category: string; photoVersion: string | null };
  placement: { order: { id: string; orderNumber: string | null } };
  orderAccessoryLine: { kind: string; deckName: string | null };
  refund: { status: string } | null;
  allocations: AccessoryAllocationRow[];
}

export interface PhysicalAccessoryItemDTO {
  accessoryId: string;
  name: string;
  category: string;
  photo: AccessoryPhotoDTO | null;
  custodyQty: number;
  pendingQty: number;
  missingQty: number;
  inWithdrawalQty: number;
  totalQty: number;
  orderRefs: { orderId: string; orderNumber: string | null; qty: number; bundleDeckName: string | null }[];
}

export interface AccessoryCounts {
  total: number;
  inDrawer: number;
  pendingPlacement: number;
  missing: number;
  inWithdrawal: number;
}

const log = new Logger('VaultPhysicalAccessories');
const defaultAlert = (m: string) => log.error(`INTEGRITY ${m}`);

/** Una fila de custodia → sus cuatro términos (≥ 0; un negativo se recorta y se avisa). */
export function termsOf(i: AccessoryCustodyRow, alert: (m: string) => void = defaultAlert) {
  const live = i.allocations.filter((a) => a.returnedAt === null);
  const inLive = live.filter((a) => LIVE_WITHDRAWAL.has(a.shipmentLine.shipmentRequest.status));
  const inWithdrawal = inLive.reduce((s, a) => s + (a.quantity - a.missingQty - a.refundedQty), 0);
  const placementMissing = i.refund?.status === 'succeeded' ? 0 : i.missingQty;
  const withdrawalMissing = inLive.filter((a) => a.shipmentLine.refundState === 'none' || a.shipmentLine.refundState === 'offered').reduce((s, a) => s + a.missingQty, 0);
  const pending = i.quantity - i.missingQty - i.custodyQty - i.refundedQty - live.reduce((s, a) => s + a.quantity, 0);
  const raw = { custodyQty: i.custodyQty, pendingQty: pending, missingQty: placementMissing + withdrawalMissing, inWithdrawalQty: inWithdrawal };
  const out = { ...raw };
  for (const k of Object.keys(raw) as (keyof typeof raw)[]) {
    if (raw[k] < 0) {
      out[k] = 0;
      alert(`vaultPlacementAccessoryItem ${i.id}: ${k}=${raw[k]} (invariante §2.6b roto), recortado a 0`);
    }
  }
  return { ...out, withdrawalMissingQty: Math.min(withdrawalMissing, out.missingQty) };
}

/**
 * `_4` §4.5c (R4): la parte del `missingQty` de un accesorio que sale de un RETIRO vivo. Solo la lee la proyección del CLIENTE
 * (el faltante de un retiro se pliega a `inWithdrawalQty`, el demás a `custodyQty`); NO es una clave del DTO del panel (BWA-87: diff 0).
 */
const WITHDRAWAL_MISSING = new WeakMap<PhysicalAccessoryItemDTO, number>();
export const withdrawalMissingQtyOf = (a: PhysicalAccessoryItemDTO): number => WITHDRAWAL_MISSING.get(a) ?? 0;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function accessoryItemsOf(rows: readonly AccessoryCustodyRow[], alert: (m: string) => void = defaultAlert): PhysicalAccessoryItemDTO[] {
  const by = new Map<string, PhysicalAccessoryItemDTO>();
  for (const i of rows) {
    const t = termsOf(i, alert);
    const qty = t.custodyQty + t.pendingQty + t.missingQty + t.inWithdrawalQty;
    if (qty === 0) continue; // nada vivo (entregado, reembolsado…): no «debe estar»
    const a =
      by.get(i.accessory.id) ??
      {
        accessoryId: i.accessory.id,
        name: i.accessory.name,
        category: i.accessory.category,
        photo: i.accessory.photoVersion ? photoDTO(i.accessory.id, i.accessory.photoVersion) : null,
        custodyQty: 0,
        pendingQty: 0,
        missingQty: 0,
        inWithdrawalQty: 0,
        totalQty: 0,
        orderRefs: [],
      };
    a.custodyQty += t.custodyQty;
    a.pendingQty += t.pendingQty;
    a.missingQty += t.missingQty;
    WITHDRAWAL_MISSING.set(a, (WITHDRAWAL_MISSING.get(a) ?? 0) + t.withdrawalMissingQty);
    a.inWithdrawalQty += t.inWithdrawalQty;
    a.totalQty += qty;
    const o = i.placement.order;
    const deck = i.orderAccessoryLine.kind === 'energy_bundle' ? i.orderAccessoryLine.deckName : null;
    const ref = a.orderRefs.find((r) => r.orderId === o.id && r.bundleDeckName === deck);
    if (ref) ref.qty += qty;
    else a.orderRefs.push({ orderId: o.id, orderNumber: o.orderNumber, qty, bundleDeckName: deck });
    by.set(i.accessory.id, a);
  }
  // `findMany` sin orden: el orden de `orderRefs` sale fijo (pedido, luego paquete) para que dos lecturas den el MISMO cuerpo.
  for (const a of by.values()) a.orderRefs.sort((x, y) => cmp(x.orderId, y.orderId) || cmp(x.bundleDeckName ?? '', y.bundleDeckName ?? ''));
  const rank = (a: PhysicalAccessoryItemDTO) => (a.missingQty > 0 ? 0 : a.pendingQty > 0 ? 1 : a.inWithdrawalQty > 0 ? 2 : 3);
  return [...by.values()].sort((x, y) => rank(x) - rank(y) || cmp(x.name, y.name) || cmp(x.accessoryId, y.accessoryId));
}

export function accessoryCountsOf(items: readonly PhysicalAccessoryItemDTO[]): AccessoryCounts {
  const c: AccessoryCounts = { total: 0, inDrawer: 0, pendingPlacement: 0, missing: 0, inWithdrawal: 0 };
  for (const a of items) {
    c.inDrawer += a.custodyQty;
    c.pendingPlacement += a.pendingQty;
    c.missing += a.missingQty;
    c.inWithdrawal += a.inWithdrawalQty;
  }
  c.total = c.inDrawer + c.pendingPlacement + c.missing + c.inWithdrawal;
  return c;
}

/** Las filas vivas de custodia de UN cliente (misma regla de pedido reembolsado que `custodyOfUser`, §2.6c). Una consulta. */
export async function loadAccessoryCustodyRows(
  prisma: { vaultPlacementAccessoryItem: { findMany: (args: never) => Promise<unknown> } },
  userId: string,
): Promise<AccessoryCustodyRow[]> {
  const args = {
    where: { placement: { order: { userId, status: { notIn: ['refunded', 'chargeback'] }, refunds: { none: { kind: 'order_full', status: { not: 'failed' } } } } } },
    select: {
      id: true,
      quantity: true,
      missingQty: true,
      custodyQty: true,
      refundedQty: true,
      accessory: { select: { id: true, name: true, category: true, photoVersion: true } },
      placement: { select: { order: { select: { id: true, orderNumber: true } } } },
      orderAccessoryLine: { select: { kind: true, deckName: true } },
      refund: { select: { status: true } },
      allocations: {
        where: { returnedAt: null },
        select: { quantity: true, missingQty: true, refundedQty: true, returnedAt: true, shipmentLine: { select: { refundState: true, shipmentRequest: { select: { status: true } } } } },
      },
    },
  };
  return (await prisma.vaultPlacementAccessoryItem.findMany(args as never)) as AccessoryCustodyRow[];
}
