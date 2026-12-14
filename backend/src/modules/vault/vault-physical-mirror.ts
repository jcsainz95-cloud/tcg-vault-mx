/**
 * vault-physical-mirror.ts — §BOVEDA-WA-ACC_4 §4.4 (regla ESPEJO): `GET /vault/physical-inventory` («Mi bóveda»).
 *
 * El cliente ve lo MISMO que el panel (mismo servicio: `VaultPhysicalInventoryService.forCustomer`), pero el DTO sale de una
 * LISTA BLANCA campo por campo: lo que no está aquí NO viaja (default = excluido). `PHYSICAL_FIELD_CLASS` clasifica TODA
 * clave del DTO del panel; la prueba de CI (BWA-79 análoga) falla si el panel gana una clave sin clasificar.
 *
 * Decisiones donde el contrato no cierra (docs/STATUS.md):
 *  · (d) lo «sin ubicar» se pliega en `in_drawer`: ítems y `counts.unlocated` = 0 (sumado a `inDrawer`).
 *  · (e) «por reponer» (caso abierto, §M4-SHIP.15.8) viaja como `state:'to_replace'` con `reason` y `openedAt` (el cliente ya los
 *    ve en `holdings[].replacement`); no entra en ningún contador, igual que en el panel.
 */
import type { CustomerPhysicalInventoryDTO, PhysicalInventoryItemDTO } from './vault-physical-inventory.service';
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
  'counts.missing': 'client',
  'counts.inWithdrawal': 'client',
  'counts.unlocated': 'client', // siempre 0 (plegado en inDrawer)
  'counts.toReplace': 'client',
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
  'physical.reason': 'client', // solo en to_replace
  'physical.caseId': 'excluded',
  'physical.source': 'excluded',
  'physical.openedAt': 'client',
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
  'accessoryItems.missingQty': 'client',
  'accessoryItems.inWithdrawalQty': 'client',
  'accessoryItems.totalQty': 'client',
  'accessoryItems.orderRefs': 'client',
};

export interface MyPhysicalInventoryDTO {
  counts: {
    total: number;
    inDrawer: number;
    pendingPlacement: number;
    missing: number;
    inWithdrawal: number;
    unlocated: 0;
    toReplace: number;
    accessories: AccessoryCounts;
  };
  items: MyPhysicalItemDTO[];
  accessoryItems: PhysicalAccessoryItemDTO[];
}

export interface MyPhysicalItemDTO {
  card: PhysicalInventoryItemDTO['card'];
  origin: { orderId: string; orderNumber: string | null } | null;
  physical:
    | { state: 'in_drawer' }
    | { state: 'pending_placement'; prepared: boolean }
    | { state: 'missing' }
    | { state: 'in_withdrawal'; shipmentStatus: 'picking' | 'guia' | 'enviado' }
    | { state: 'to_replace'; reason: string; openedAt: string };
}

/** La carta ya viene resuelta por el servidor (`preparationCardOf`, sellado incluido); aquí solo se copian estas claves, por nombre. */
const CARD_KEYS = ['name', 'setName', 'finish', 'conditionLabel', 'imageSmallUrl', 'setKey', 'setReleaseDate', 'number', 'numberSort', 'numberPrefix', 'language', 'imageLargeUrl', 'setCode', 'setPrintedTotal', 'isSealed'] as const;
const cardOf = (card: PhysicalInventoryItemDTO['card']): PhysicalInventoryItemDTO['card'] =>
  Object.fromEntries(CARD_KEYS.map((k) => [k, card[k]])) as unknown as PhysicalInventoryItemDTO['card'];

function physicalOf(p: PhysicalInventoryItemDTO['physical']): MyPhysicalItemDTO['physical'] {
  switch (p.state) {
    case 'pending_placement':
      return { state: 'pending_placement', prepared: p.prepared };
    case 'missing':
      return { state: 'missing' };
    case 'in_withdrawal':
      return { state: 'in_withdrawal', shipmentStatus: p.shipmentStatus };
    case 'to_replace':
      return { state: 'to_replace', reason: p.reason, openedAt: p.openedAt };
    default: // in_drawer | unlocated (d)
      return { state: 'in_drawer' };
  }
}

/** La proyección del cliente: lista blanca explícita, campo por campo (⛔ ningún spread del DTO del panel). */
export function myPhysicalInventoryOf(dto: CustomerPhysicalInventoryDTO): MyPhysicalInventoryDTO {
  const c = dto.counts;
  return {
    counts: {
      total: c.total,
      inDrawer: c.inDrawer + c.unlocated,
      pendingPlacement: c.pendingPlacement,
      missing: c.missing,
      inWithdrawal: c.inWithdrawal,
      unlocated: 0,
      toReplace: c.toReplace,
      accessories: { ...c.accessories },
    },
    items: dto.items.map((it) => ({
      card: cardOf(it.card),
      origin: it.origin ? { orderId: it.origin.orderId, orderNumber: it.origin.orderNumber } : null,
      physical: physicalOf(it.physical),
    })),
    accessoryItems: dto.accessoryItems.map((a) => ({
      accessoryId: a.accessoryId,
      name: a.name,
      category: a.category,
      photo: a.photo ? { url: a.photo.url, thumbUrl: a.photo.thumbUrl } : null,
      custodyQty: a.custodyQty,
      pendingQty: a.pendingQty,
      missingQty: a.missingQty,
      inWithdrawalQty: a.inWithdrawalQty,
      totalQty: a.totalQty,
      orderRefs: a.orderRefs.map((r) => ({ orderId: r.orderId, orderNumber: r.orderNumber, qty: r.qty, bundleDeckName: r.bundleDeckName })),
    })),
  };
}
