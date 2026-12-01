/**
 * §BUYLIST-PERSONA — el dueño marca una solicitud de compra como «Entrega en persona» (`docs/API_CONTRACT_BUYLIST_PERSONA.md` §3).
 *  - `PUT    /admin/buylist/:id/in-person` `{}` ⇒ DTO admin (`deliveryMode:'in_person'`, sin guía, neto = bruto).
 *  - `DELETE /admin/buylist/:id/in-person` ⇒ DTO admin (vuelve a `ship`).
 * Errores: 403 `OVER_OPERATOR_CAP` · 409 `PERSONA_ALREADY_SHIPPED` | `PERSONA_LOCKED`. Idempotente.
 * ⛔ Sin mock y sin dinero en el front: el servidor decide y devuelve las cifras.
 */
import { apiRequest } from '../api-client';
import type { AdminBuylistDTO } from '@/types/contract';

export function markBuylistInPerson(id: string): Promise<AdminBuylistDTO> {
  return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/in-person`, { method: 'PUT', body: {} });
}

export function unmarkBuylistInPerson(id: string): Promise<AdminBuylistDTO> {
  return apiRequest<AdminBuylistDTO>(`/admin/buylist/${id}/in-person`, { method: 'DELETE' });
}

/** Códigos propios de la función (copy en `admin.m5.persona.errors.<CODE>`). */
export const PERSONA_ERROR_CODES = ['OVER_OPERATOR_CAP', 'PERSONA_ALREADY_SHIPPED', 'PERSONA_LOCKED', 'PERSONA_ID_CHECK_REQUIRED'] as const;
