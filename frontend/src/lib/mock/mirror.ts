/**
 * MOCK §BOVEDA-WA-ACC_3/_4 (espejo panel ↔ cliente). UNA sola fuente de datos: el panel (`PhysicalInventoryPanel`) y
 * «Mi bóveda» pintan lo MISMO porque el cliente es una PROYECCIÓN del DTO del panel (lista blanca de `_4` §4.4).
 * ⛔ Solo mocks: el servidor real hace esta proyección (misma función de servicio, otra proyección); el front no calcula.
 */
import type {
  CustomerOrderAccessoryLineDTO,
  CustomerOrderManualRefundDTO,
  CustomerOrderShipmentRowDTO,
  CustomerOrderVaultPieceDTO,
  OrderItemDTO,
  CustomerPhysicalInventoryDTO,
  CustomerVaultPhysicalInventoryDTO,
  CustomerVaultPhysicalItemDTO,
  PhysicalAccessoryItemDTO,
} from '@/types/contract';

/** Accesorios del cliente `u-777` (BWA-69): Fuego ×5 en cajón, Agua ×3 por colocar (paquete), Sleeves 1+1 faltante, Toploaders ×2 en retiro. */
export const MIRROR_ACCESSORY_ITEMS: PhysicalAccessoryItemDTO[] = [
  { accessoryId: 'acc-sleeves', name: 'Sleeves Dragon Shield', category: 'sleeves', photo: null, custodyQty: 1, pendingQty: 0, missingQty: 1, inWithdrawalQty: 0, totalQty: 2,
    orderRefs: [{ orderId: 'ord-5901', orderNumber: 'TCG-000181', qty: 2, bundleDeckName: null }] },
  { accessoryId: 'acc-energy-water', name: 'Energía Agua', category: 'energy', photo: null, custodyQty: 0, pendingQty: 3, missingQty: 0, inWithdrawalQty: 0, totalQty: 3,
    orderRefs: [{ orderId: 'ord-6001', orderNumber: 'TCG-000201', qty: 3, bundleDeckName: 'Mazo Blastoise' }] },
  { accessoryId: 'acc-toploaders', name: 'Toploaders 35pt', category: 'toploaders', photo: null, custodyQty: 0, pendingQty: 0, missingQty: 0, inWithdrawalQty: 2, totalQty: 2,
    orderRefs: [{ orderId: 'ord-5902', orderNumber: 'TCG-000182', qty: 2, bundleDeckName: null }] },
  { accessoryId: 'acc-energy-fire', name: 'Energía Fuego', category: 'energy', photo: null, custodyQty: 5, pendingQty: 0, missingQty: 0, inWithdrawalQty: 0, totalQty: 5,
    orderRefs: [{ orderId: 'ord-6001', orderNumber: 'TCG-000201', qty: 5, bundleDeckName: 'Mazo Blastoise' }] },
];

/** Suma de las filas (solo para fabricar el mock: el servidor manda `counts.accessories`). */
function accessoryCounts(rows: PhysicalAccessoryItemDTO[]) {
  const inDrawer = rows.reduce((s, r) => s + r.custodyQty, 0);
  const pendingPlacement = rows.reduce((s, r) => s + r.pendingQty, 0);
  const missing = rows.reduce((s, r) => s + r.missingQty, 0);
  const inWithdrawal = rows.reduce((s, r) => s + r.inWithdrawalQty, 0);
  return { total: inDrawer + pendingPlacement + missing + inWithdrawal, inDrawer, pendingPlacement, missing, inWithdrawal };
}

/** Añade los accesorios del mock al DTO del panel de `u-777` (los demás clientes: `[]` y contadores intactos, BWA-68). */
export function withMirrorAccessories(dto: CustomerPhysicalInventoryDTO): CustomerPhysicalInventoryDTO {
  if (dto.owner.userId !== 'u-777') return { ...dto, accessoryItems: dto.accessoryItems ?? [] };
  const acc = accessoryCounts(MIRROR_ACCESSORY_ITEMS);
  const c = dto.counts;
  return {
    ...dto,
    accessoryItems: MIRROR_ACCESSORY_ITEMS,
    counts: {
      ...c,
      total: c.total + acc.total,
      inDrawer: c.inDrawer + acc.inDrawer,
      pendingPlacement: c.pendingPlacement + acc.pendingPlacement,
      missing: c.missing + acc.missing,
      inWithdrawal: c.inWithdrawal + acc.inWithdrawal,
      accessories: acc,
    },
  };
}

/** Proyección del cliente (`_4` §4.4): sin folio, ubicación, cajón, dueño, `markedBy`, `placementId`; `unlocated` plegado en `inDrawer`. */
export function projectCustomerPhysicalInventory(dto: CustomerPhysicalInventoryDTO): CustomerVaultPhysicalInventoryDTO {
  const items: CustomerVaultPhysicalItemDTO[] = dto.items.map((i) => {
    const p = i.physical;
    const physical: CustomerVaultPhysicalItemDTO['physical'] =
      p.state === 'unlocated' ? { state: 'in_drawer' }
      : p.state === 'in_withdrawal' ? { state: 'in_withdrawal', shipmentStatus: p.shipmentStatus }
      : p.state === 'pending_placement' ? { state: 'pending_placement', prepared: p.prepared }
      : { state: p.state };
    return { card: i.card, physical, origin: i.origin ? { orderId: i.origin.orderId, orderNumber: i.origin.orderNumber } : null };
  });
  return {
    counts: { ...dto.counts, inDrawer: dto.counts.inDrawer + dto.counts.unlocated, unlocated: 0 },
    items,
    accessoryItems: dto.accessoryItems ?? [],
  };
}

/** Pedido espejo (`ord-9005`, envío directo): paquete de energías + accesorio suelto con 1 faltante reembolsado. */
export const MIRROR_ORDER_ACCESSORY_LINES: CustomerOrderAccessoryLineDTO[] = [
  { id: 'oal-1', kind: 'energy_bundle', name: 'Mazo Blastoise', photo: null, quantity: 1, unitPriceCents: 12000, lineTotalCents: 12000, refundedQty: 0, deckName: 'Mazo Blastoise',
    components: [{ energyType: 'fire', quantity: 5 }, { energyType: 'water', quantity: 3 }], missingQty: 0, missingRefund: null },
  { id: 'oal-2', kind: 'accessory', name: 'Sleeves Dragon Shield', photo: null, quantity: 2, unitPriceCents: 18000, lineTotalCents: 36000, refundedQty: 1, deckName: null,
    components: [], missingQty: 1, missingRefund: { state: 'refunded', lastAttemptFailed: false, refundCents: 18000 } },
];
/** Reembolsos del pedido: el faltante de accesorio (hecho) + un reembolso PARCIAL de la carta que no salió (en proceso). */
export const MIRROR_ORDER_REFUNDS = [
  { amountCents: 18000, state: 'succeeded' as const, kind: 'accessory_missing', createdAt: '2026-09-26T10:00:00Z' },
  { amountCents: 5000, state: 'pending' as const, kind: 'partial', createdAt: '2026-09-26T11:00:00Z' },
];
/** Envío con guía del pedido directo (§4.2: sin `preparedAt`). */
export const MIRROR_ORDER_SHIPMENTS: CustomerOrderShipmentRowDTO[] = [
  { id: 'shp-7008', status: 'guia', kind: 'direct', requestedAt: '2026-09-25T10:00:00Z', carrier: 'Estafeta', trackingNumber: 'EST123456789', trackingUrl: 'https://rastreo.estafeta.com/EST123456789', missingCount: 1 },
];
/** Línea reemplazada: llegó otra copia equivalente (`replacedCard`, sin folio). */
export const MIRROR_REPLACED_ITEM: OrderItemDTO = {
  inventoryItemId: 'inv-1014',
  card: { cardId: 'c-eevee', name: 'Eevee', setName: 'Jungle', number: '51', productType: 'raw', rawCondition: 'NM', imageSmallUrl: null },
  unitPriceCents: 9_000,
  refund: null,
  lineStatus: 'replaced',
  replacedCard: { card: { cardId: 'c-eevee2', name: 'Eevee (copia equivalente)', setName: 'Jungle', number: '51', productType: 'raw', rawCondition: 'NM', imageSmallUrl: null }, finishLabel: null },
};
/** Pedido a bóveda (`ord-9006`): piezas por estado, faltante CON OFERTA (aún sin monto) y devolución SPEI a mano. */
export const MIRROR_VAULT_ORDER_ID = 'ord-9006';
export const MIRROR_VAULT_ORDER_ACCESSORY_LINES: CustomerOrderAccessoryLineDTO[] = [
  { id: 'oal-3', kind: 'accessory', name: 'Toploaders 35pt', photo: null, quantity: 2, unitPriceCents: 4000, lineTotalCents: 8000, refundedQty: 0, deckName: null,
    components: [], missingQty: 1, missingRefund: { state: 'offered', lastAttemptFailed: false } },
];
export const MIRROR_VAULT_ORDER_PIECES: CustomerOrderVaultPieceDTO[] = [
  { inventoryItemId: 'inv-1021', cardName: 'Charizard', physical: { state: 'in_drawer' } },
  { inventoryItemId: 'inv-1022', cardName: 'Blastoise', physical: { state: 'in_withdrawal' },
    withdrawal: { id: 'shp-7009', status: 'guia', statusLabel: 'Guía generada' } },
  { inventoryItemId: 'inv-1024', cardName: 'Pikachu', physical: { state: 'in_drawer' },
    withdrawal: { id: 'shp-7010', status: 'cancelado', statusLabel: 'Retiro cancelado', cancelReason: 'emptied_by_refund', cancelLabel: 'Cancelado porque se reembolsó tu compra' } },
  { inventoryItemId: 'inv-1023', cardName: 'Venusaur', physical: { state: 'to_replace' } },
];
export const MIRROR_VAULT_ORDER_MANUAL_REFUNDS: CustomerOrderManualRefundDTO[] = [{ amountCents: 12000, state: 'pending' }];

// Centinela del candado de bundle (ver sentinel.ts): el literal viaja con el código de este módulo.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
