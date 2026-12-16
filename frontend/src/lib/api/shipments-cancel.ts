/**
 * §BOVEDA-LAK §4.5 (BLK-13..16) — cancelar un retiro `pickup_lak`.
 * Cliente: `POST /shipments/:id/cancel` (sin body). Staff: `POST /admin/shipments/:id/cancel-pickup` (operador+).
 * 200 `{id,status:'cancelado'}` (idempotente). Errores: 404 `SHIPMENT_NOT_FOUND`, 409 `SHIPMENT_NOT_CANCELABLE`.
 * ⛔ Sin dinero: no hubo cobro. El front solo repite el predicado para decidir si pinta el botón.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type { ShipmentStatus } from '@/types/contract';

export interface CancelPickupResult {
  id: string;
  status: 'cancelado';
}

function mockCancel(id: string): Promise<CancelPickupResult> {
  return Promise.resolve({ id, status: 'cancelado' });
}

export function cancelMyPickup(id: string): Promise<CancelPickupResult> {
  if (config.useMocks) return mockCancel(id);
  return apiRequest<CancelPickupResult>(`/shipments/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} });
}

export function cancelAdminPickup(id: string): Promise<CancelPickupResult> {
  if (config.useMocks) return mockCancel(id);
  return apiRequest<CancelPickupResult>(`/admin/shipments/${encodeURIComponent(id)}/cancel-pickup`, { method: 'POST', body: {} });
}

/** Cliente: `pickup_lak` en `solicitado|picking`. */
export function canCustomerCancelPickup(s: { fulfillment?: string; status: ShipmentStatus }): boolean {
  return s.fulfillment === 'pickup_lak' && (s.status === 'solicitado' || s.status === 'picking');
}

/** Staff (M4): `pickup_lak` en `solicitado|picking` (BLK-13b). */
export function canStaffCancelPickup(s: { fulfillment?: string; status: ShipmentStatus }): boolean {
  return s.fulfillment === 'pickup_lak' && (s.status === 'solicitado' || s.status === 'picking');
}
