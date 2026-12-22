import type { ShipPreparationOrderDTO } from '@/types/contract';

/**
 * §CONTACTO — dos compras para recoger en persona en la cola de armado del servidor falso: una con datos (lo que deja
 * el checkout de hoy) y una anterior (`{pickup:'lak'}`: sin nombre ni celular). Opt-in para no mover los censos de la
 * cola: `localStorage['tcg.mock.guestPickup']='1'`.
 */
export const MOCK_GUEST_PICKUP_FLAG = 'tcg.mock.guestPickup';

function pickupOrder(n: '1' | '2', withData: boolean): ShipPreparationOrderDTO {
  return {
    destination: 'ship',
    shipmentId: `shp-pickup-${n}`,
    kind: 'guest_direct_ship',
    orderId: `ord-pickup-${n}`,
    orderNumber: `TCG-00090${n}`,
    fulfillment: 'pickup_lak',
    requestedAt: `2026-08-1${n}T10:00:00Z`,
    customer: {
      userId: null,
      email: 'recoge@example.com',
      lastName: withData ? 'Ficticia Demo' : null,
      fullName: withData ? 'Persona Ficticia Demo' : null,
    },
    // La forma del servidor para un pickup: nombre y celular arriba; las líneas de envío, vacías.
    shipTo: {
      recipientName: withData ? 'Persona Ficticia Demo' : null,
      line1: '', line2: null, neighborhood: null, city: '', state: '', postalCode: '', country: '',
      phone: withData ? '5512345670' : '',
    },
    preparation: {
      status: 'prepared', preparedAt: '2026-08-13T12:00:00Z', preparedBy: { userId: 'u-op1', name: 'Operador Bóveda' },
      openReplacements: 0, total: 1, pending: 0, picked: 1, missing: 0, blocked: 0,
    },
    items: [
      {
        shipmentItemId: `sit-pickup-${n}`, inventoryItemId: `inv-pickup-${n}`, folio: `INV-00090${n}`, quantity: 1,
        card: { name: 'Blastoise', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'NM', imageSmallUrl: null },
        currentLocation: { kind: 'assigned', label: 'C02-F01-S08' },
        prepStatus: 'picked', missingReason: null, prepMarkedBy: null,
        availability: { kind: 'available' }, refund: { kind: 'refundable', amountCents: 0 },
      },
    ],
  };
}

export function mockGuestPickupQueue(): ShipPreparationOrderDTO[] {
  if (typeof window === 'undefined' || window.localStorage.getItem(MOCK_GUEST_PICKUP_FLAG) !== '1') return [];
  return [pickupOrder('1', true), pickupOrder('2', false)];
}

/**
 * La pantalla no deja enviar un dato inválido, así que un rechazo del servidor no se puede provocar a mano:
 * `localStorage['tcg.mock.guestReject']` = `PHONE_INVALID` o el nombre de una casilla de la dirección.
 */
export function mockGuestSessionReject(): { code: string; details: Record<string, unknown> } | null {
  const v = typeof window === 'undefined' ? null : window.localStorage.getItem('tcg.mock.guestReject');
  if (!v) return null;
  return v === 'PHONE_INVALID' ? { code: v, details: { field: 'phone' } } : { code: 'VALIDATION_ERROR', details: { field: v } };
}
