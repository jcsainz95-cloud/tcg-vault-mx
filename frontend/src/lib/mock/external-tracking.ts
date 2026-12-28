import { mockSettings } from './fixtures';
import type { AdminShipmentDTO, ExternalTrackingDTO, ExternalTrackingState } from '@/types/contract';

/**
 * MOCK §RASTREO-GUIAS-FUERA: un envío de ejemplo por cada `externalTracking.state` (opt-in, para no mover los
 * conteos de la cola de siempre) y lo que respondería «Capturar a mano». Datos inventados.
 */
export const MOCK_EXTERNAL_TRACKING_FLAG = 'tcg.mock.externalTracking';

const EXAMPLES: Record<ExternalTrackingState, { carrier: string; lastStatus?: ExternalTrackingDTO['lastStatus'] }> = {
  waiting: { carrier: 'DHL' },
  following: { carrier: 'Estafeta', lastStatus: 'in_transit' },
  unsupported_carrier: { carrier: 'Mensajería Demo' },
  not_found: { carrier: 'FedEx' },
  carrier_unavailable: { carrier: 'AMPM' },
  old_events: { carrier: 'UPS' },
  stopped: { carrier: 'Paquete Express', lastStatus: 'exception' },
  off: { carrier: '99 minutos' },
  duplicate_number: { carrier: 'DHL' },
};

/** Número del ejemplo «repetido» (y el folio del otro envío que lo lleva): guardarlo a mano lo vuelve a marcar. */
const DUPLICATE_NUMBER = 'PRUEBA-REPETIDA';
const DUPLICATE_FOLIO = 'ENV-000950';
const normalized = (n: string) => n.replace(/[\s-]/g, '').toUpperCase();

export function mockExternalTrackingRows(): AdminShipmentDTO[] {
  if (typeof window === 'undefined' || window.localStorage.getItem(MOCK_EXTERNAL_TRACKING_FLAG) !== '1') return [];
  return (Object.keys(EXAMPLES) as ExternalTrackingState[]).map((state, i) => {
    const { carrier, lastStatus = null } = EXAMPLES[state];
    return {
      id: `shp-ext-${state}`,
      folio: `ENV-00095${i}`,
      kind: 'guest_direct_ship',
      orderId: `ord-ext-${i}`,
      orderNumber: `TCG-00095${i}`,
      status: lastStatus === 'in_transit' ? 'enviado' : 'guia',
      labelSource: 'manual',
      carrier,
      trackingNumber: state === 'duplicate_number' ? DUPLICATE_NUMBER : `PRUEBA-95${i}`,
      requestedAt: `2026-08-0${i + 1}T09:00:00Z`,
      addressSnapshot: { recipientName: 'Persona Ficticia Demo', line1: 'Calle Inventada 1', city: 'Ciudad Demo', state: 'CDMX', postalCode: '03100', country: 'MX', phone: '5512345670' },
      guestEmail: 'demo@example.com',
      customer: null,
      items: [{ inventoryItemId: `inv-ext-${i}` }],
      externalTracking: {
        state,
        lastStatus,
        lastStatusAt: lastStatus ? '2026-08-10T18:00:00Z' : null,
        checkedAt: null,
        duplicateFolio: state === 'duplicate_number' ? DUPLICATE_FOLIO : null,
      },
    } satisfies AdminShipmentDTO;
  });
}

/** Respuesta simulada al guardar: apagado sin proveedor; si no, se reconoce (o no) la paquetería. */
export function mockExternalTrackingFor(carrier: string, trackingNumber: string): ExternalTrackingDTO {
  const known = /fedex|fed ex|dhl|estafeta|\bups\b|paquete ?expres|sendex|99 ?min|ampm|j&t|\bjt\b/i.test(carrier);
  const duplicate = normalized(trackingNumber) === normalized(DUPLICATE_NUMBER);
  const state: ExternalTrackingState =
    (mockSettings.shippingProvider ?? 'off') === 'off' ? 'off' : duplicate ? 'duplicate_number' : known ? 'waiting' : 'unsupported_carrier';
  return { state, lastStatus: null, lastStatusAt: null, checkedAt: null, duplicateFolio: state === 'duplicate_number' ? DUPLICATE_FOLIO : null };
}

// Centinela del bundle de mocks (ver lib/mock/sentinel.ts).
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
