/**
 * §PERSONA — `POST /admin/shipments/:id/delivered-in-person` (staff, `docs/API_CONTRACT.md`).
 * Body `{}`; 200 ⇒ envío `entregado` con `labelSource='in_person'`. 409: `SHIPMENT_NOT_PREPARED` | `SHIPMENT_HAS_LABEL` | `CONFLICT`.
 * El servidor manda (preparado, guía, idempotencia); el front solo repite el predicado para mostrar el botón. El único
 * mock es el de las filas opt-in de §CONTACTO (`mock-contacto`).
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import { mockDeliverPickupRow } from './mock-contacto';
import type { AdminShipmentDTO, ShipPreparationOrderDTO } from '@/types/contract';

// Misma constante de build que `api.ts`: en producción la rama mock se pliega y no viaja.
const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';

export function deliverShipmentInPerson(id: string): Promise<AdminShipmentDTO> {
  if (MOCKS_BUILD && config.useMocks) {
    const row = mockDeliverPickupRow(id);
    if (row) return Promise.resolve(row);
  }
  return apiRequest<AdminShipmentDTO>(`/admin/shipments/${id}/delivered-in-person`, { method: 'POST', body: {} });
}

type InPersonRow = Pick<AdminShipmentDTO, 'status' | 'preparedAt' | 'labelSource' | 'trackingNumber' | 'labelPending'> &
  Partial<Pick<AdminShipmentDTO, 'fulfillment'>>;

/**
 * Mismo predicado que el servidor (DECISIONES §PERSONA.9): `picking` ∧ preparado ∧ sin guía ∧ sin compra de guía en curso
 * (`labelPending`). §CONTACTO §3.3: lo que se recoge en persona y quedó en `guia` también sale por aquí si la guía es a
 * mano (o sin origen): la anotada no se usa. Con guía Skydropx primero hay que anularla.
 */
export function canDeliverInPerson(s: InPersonRow): boolean {
  if (!s.preparedAt || s.labelPending) return false;
  if (s.status === 'picking') return !s.labelSource && !s.trackingNumber;
  return s.status === 'guia' && s.fulfillment === 'pickup_lak' && (!s.labelSource || s.labelSource === 'manual');
}

/** §CONTACTO §3.3: qué aviso lleva un «Recoger en persona» que está en `guia` (o ninguno). */
export function pickupGuiaNote(s: InPersonRow): 'manual' | 'skydropx' | null {
  if (s.status !== 'guia' || s.fulfillment !== 'pickup_lak') return null;
  if (s.labelSource === 'skydropx') return 'skydropx';
  return canDeliverInPerson(s) ? 'manual' : null;
}

/**
 * Misma regla para la tarjeta de «Preparar», que NO trae `status`/`labelSource`/`trackingNumber` (ver `ShipPreparationOrderDTO`):
 * estar en la cola ⇒ `picking`; `preparation.status==='prepared'` ⇒ `preparedAt`; sin `labelPending` ⇒ sin guía en curso.
 * Solo decide si se PINTA el botón; el servidor responde 409 `SHIPMENT_HAS_LABEL`/`SHIPMENT_NOT_PREPARED` si no aplica.
 */
export function canDeliverInPersonFromCard(o: Pick<ShipPreparationOrderDTO, 'preparation' | 'labelPending'>): boolean {
  return canDeliverInPerson({
    status: 'picking',
    preparedAt: o.preparation.status === 'prepared' ? o.preparation.preparedAt : null,
    labelSource: null,
    trackingNumber: null,
    labelPending: o.labelPending ?? null,
  });
}
