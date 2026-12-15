/**
 * vault-physical-mirror.ts — §BOVEDA-WA-ACC_4 §4.4 (regla ESPEJO): `GET /vault/physical-inventory` («Mi bóveda»).
 *
 * El cliente ve lo MISMO que el panel (mismo servicio: `VaultPhysicalInventoryService.forCustomer`), pero el DTO sale de una
 * LISTA BLANCA campo por campo: lo que no está aquí NO viaja (default = excluido). `PHYSICAL_FIELD_CLASS` clasifica TODA
 * clave del DTO del panel; la prueba de CI (BWA-79 análoga) falla si el panel gana una clave sin clasificar.
 *
 * Decisiones donde el contrato no cierra (docs/STATUS.md):
 *  · (d) lo «sin ubicar» se pliega en `in_drawer`: ítems y `counts.unlocated` = 0 (sumado a `inDrawer`).
 *  · (e) EXCEPCIÓN `_4` §4.1 + R4 (dueño 2026-12-15): el faltante en curso y el «por reponer» NO se le muestran: `missing`/`to_replace` se
 *    pliegan a `in_drawer`; toda clave `missing*` se OMITE (BWA-84: `counts.missing`, `accessories.missing`, `accessoryItems[].missingQty`);
 *    `counts.toReplace` se OMITE (BWA-96) y `unlocated` = 0. El faltante de accesorio de un RETIRO vivo se suma a `inWithdrawal`/`inWithdrawalQty` (§4.5c); el
 *    demás a `inDrawer`/`custodyQty`. El panel sigue viendo todo.
 */
import type { CustomerPhysicalInventoryDTO, PhysicalInventoryItemDTO } from './vault-physical-inventory.service';
import { withdrawalMissingQtyOf } from './vault-physical-accessories';
import type { PhysicalAccessoryItemDTO, AccessoryCounts } from './vault-physical-accessories';

export type MirrorClass = 'client' | 'excluded';

/** Clave del DTO del panel → ¿pasa al cliente? (primer nivel, `counts.*`, `items[].*`, `items[].physical.*`, `accessoryItems[].*`). */
export const PHYSICAL_FIELD_CLASS: Record<string, MirrorClass> = {
  // raíz
  unassignedLines: 'excluded', // «cobrado sin pieza» se ve en el pedido como lineStatus='preparing'
  owner: 'excluded', // email/teléfono: es él mismo, pero el panel lo usa para identificar al cliente
  drawer: 'excluded', // ubicación física
  counts: 'client',
  items: 'client',
  accessoryItems: 'client',
  // counts
  'counts.total': 'client',
  'counts.inDrawer': 'client',
  'counts.pendingPlacement': 'client',
  'counts.missing': 'excluded', // BWA-84 (R4): toda clave `missing*` se OMITE (plegado en inDrawer / inWithdrawal)
  'counts.inWithdrawal': 'client',
  'counts.unlocated': 'client', // siempre 0 (plegado en inDrawer)
  'counts.toReplace': 'excluded', // BWA-96 (R4): se OMITE al cliente (plegado en inDrawer y total), igual que `missing*`
  'counts.accessories': 'client',
  'counts.needsAttention': 'excluded', // anomalía interna
  // items[]
  'items.inventoryItemId': 'excluded',
  'items.folio': 'excluded',
  'items.card': 'client',
  'items.currentLocation': 'excluded',
  'items.currentZone': 'excluded',
  'items.origin': 'client', // solo orderId + orderNumber
  'items.physical': 'client',
  // items[].physical.*
  'physical.state': 'client',
  'physical.drawer': 'excluded',
  'physical.placementId': 'excluded',
  'physical.prepStatus': 'excluded',
  'physical.prepared': 'client',
  'physical.markedAt': 'excluded',
  'physical.markedBy': 'excluded',
  'physical.shipmentId': 'excluded',
  'physical.shipmentStatus': 'client',
  'physical.reason': 'excluded', // `to_replace` ya no viaja (EXCEPCIÓN `_4` §4.1)
  'physical.caseId': 'excluded',
  'physical.source': 'excluded',
  'physical.openedAt': 'excluded',
  // items[].origin.*
  'origin.placementId': 'excluded',
  'origin.orderId': 'client',
  'origin.orderNumber': 'client',
  // accessoryItems[].*
  'accessoryItems.accessoryId': 'client',
  'accessoryItems.name': 'client',
  'accessoryItems.category': 'client',
  'accessoryItems.photo': 'client',
  'accessoryItems.custodyQty': 'client',
  'accessoryItems.pendingQty': 'client',
  'accessoryItems.missingQty': 'excluded', // BWA-84 (R4): se OMITE (custodyQty / inWithdrawalQty)
  'accessoryItems.inWithdrawalQty': 'client',
  'accessoryItems.totalQty': 'client',
  'accessoryItems.orderRefs': 'client',
};

export interface MyPhysicalInventoryDTO {
  counts: {
    total: number;
    inDrawer: number;
    pendingPlacement: number;
    inWithdrawal: number;
    unlocated: 0;
    accessories: Omit<AccessoryCounts, 'missing'>;
  };
  items: MyPhysicalItemDTO[];
  accessoryItems: Omit<PhysicalAccessoryItemDTO, 'missingQty'>[];
}

export interface MyPhysicalItemDTO {
  card: PhysicalInventoryItemDTO['card'];
  origin: { orderId: string; orderNumber: string | null } | null;
  physical:
    | { state: 'in_drawer' }
    | { state: 'pending_placement'; prepared: boolean }
    | { state: 'in_withdrawal'; shipmentStatus: 'picking' | 'guia' | 'enviado' };
}

/** La carta ya viene resuelta por el servidor (`preparationCardOf`, sellado incluido); aquí solo se copian estas claves, por nombre. */
const CARD_KEYS = ['name', 'setName', 'finish', 'conditionLabel', 'imageSmallUrl', 'setKey', 'setReleaseDate', 'number', 'numberSort', 'numberPrefix', 'language', 'imageLargeUrl', 'setCode', 'setPrintedTotal', 'isSealed'] as const;
const cardOf = (card: PhysicalInventoryItemDTO['card']): PhysicalInventoryItemDTO['card'] =>
  Object.fromEntries(CARD_KEYS.map((k) => [k, card[k]])) as unknown as PhysicalInventoryItemDTO['card'];

function physicalOf(p: PhysicalInventoryItemDTO['physical']): MyPhysicalItemDTO['physical'] {
  switch (p.state) {
    case 'pending_placement':
      return { state: 'pending_placement', prepared: p.prepared };
    case 'in_withdrawal':
      return { state: 'in_withdrawal', shipmentStatus: p.shipmentStatus };
    default: // in_drawer | unlocated (d) | missing y to_replace (e): el faltante en curso es invisible
      return { state: 'in_drawer' };
  }
}

/** La proyección del cliente: lista blanca explícita, campo por campo (⛔ ningún spread del DTO del panel). */
export function myPhysicalInventoryOf(dto: CustomerPhysicalInventoryDTO): MyPhysicalInventoryDTO {
  const c = dto.counts;
  // `_4` §4.5c: el faltante de un RETIRO vivo se pliega a «en retiro»; el demás (colocación, cartas, sin ubicar, por reponer) al cajón.
  const wm = dto.accessoryItems.reduce((t, a) => t + withdrawalMissingQtyOf(a), 0);
  const { missing: accMissing, ...accRest } = c.accessories;
  return {
    counts: {
      total: c.total + c.toReplace, // «por reponer» no estaba en `total` del panel; para el cliente sigue siendo su carta
      inDrawer: c.inDrawer + c.unlocated + c.missing + c.toReplace - wm,
      pendingPlacement: c.pendingPlacement,
      inWithdrawal: c.inWithdrawal + wm,
      unlocated: 0,
      accessories: { ...accRest, inDrawer: c.accessories.inDrawer + accMissing - wm, inWithdrawal: c.accessories.inWithdrawal + wm },
    },
    items: dto.items.map((it) => ({
      card: cardOf(it.card),
      origin: it.origin ? { orderId: it.origin.orderId, orderNumber: it.origin.orderNumber } : null,
      physical: physicalOf(it.physical),
    })),
    accessoryItems: dto.accessoryItems.map((a) => {
      const w = withdrawalMissingQtyOf(a);
      return {
        accessoryId: a.accessoryId,
        name: a.name,
        category: a.category,
        photo: a.photo ? { url: a.photo.url, thumbUrl: a.photo.thumbUrl } : null,
        custodyQty: a.custodyQty + a.missingQty - w,
        pendingQty: a.pendingQty,
        inWithdrawalQty: a.inWithdrawalQty + w,
        totalQty: a.totalQty,
        orderRefs: a.orderRefs.map((r) => ({ orderId: r.orderId, orderNumber: r.orderNumber, qty: r.qty, bundleDeckName: r.bundleDeckName })),
      };
    }),
  };
}
