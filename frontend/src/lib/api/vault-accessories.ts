/**
 * §BOVEDA-WA-ACC (`docs/API_CONTRACT_BOVEDA_WA_ACC.md` 2.4–2.6) — accesorios en bóveda, lado staff. Un archivo por dominio (DT-API).
 * ⛔ El front no calcula dinero ni arma URLs de foto: pinta lo que manda el servidor.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';
import type {
  RefundMissingVaultAccessoryResponse,
  SetShipVaultAccessoryLineRequest,
  SetShipVaultAccessoryLineResponse,
  SetVaultPrepAccessoryItemRequest,
  SetVaultPrepAccessoryItemResponse,
  VaultAccessoriesResponse,
  VaultAccessoryMissingListResponse,
  VaultAccessoryRefundState,
} from '@/types/contract';

const MOCKS_BUILD = process.env.NEXT_PUBLIC_USE_MOCKS === 'true';
const isMock = () => MOCKS_BUILD && config.useMocks;

/** `GET /admin/vaults/:userId/accessories` (staff): unidades en custodia por accesorio; ⛔ sin precio. */
export async function getAdminVaultAccessories(userId: string): Promise<VaultAccessoriesResponse> {
  if (isMock()) return { data: [] };
  return apiRequest<VaultAccessoriesResponse>(`/admin/vaults/${userId}/accessories`);
}

/** `PATCH /admin/vault-placements/:placementId/prep-items/:accessoryItemId` — palomear / faltante de un accesorio. */
export async function setVaultPrepAccessoryItem(
  placementId: string,
  itemId: string,
  body: SetVaultPrepAccessoryItemRequest,
): Promise<SetVaultPrepAccessoryItemResponse> {
  return apiRequest<SetVaultPrepAccessoryItemResponse>(`/admin/vault-placements/${placementId}/prep-items/${itemId}`, {
    method: 'PATCH',
    body,
  });
}

/** `PATCH /admin/shipments/:id/vault-accessory-lines/:lineId` — palomear «presente» un accesorio de un retiro (§2.6). */
export async function setShipVaultAccessoryLine(
  shipmentId: string,
  lineId: string,
  body: SetShipVaultAccessoryLineRequest,
): Promise<SetShipVaultAccessoryLineResponse> {
  return apiRequest<SetShipVaultAccessoryLineResponse>(`/admin/shipments/${shipmentId}/vault-accessory-lines/${lineId}`, {
    method: 'PATCH',
    body,
  });
}

/** `POST …/vault-accessory-lines/:lineId/refund-missing` (§2.6): reembolsa el faltante; idempotente (el 2.º clic da 200). */
export async function refundMissingVaultAccessoryLine(
  shipmentId: string,
  lineId: string,
  expectedRefundCents: number,
): Promise<RefundMissingVaultAccessoryResponse> {
  return apiRequest<RefundMissingVaultAccessoryResponse>(
    `/admin/shipments/${shipmentId}/vault-accessory-lines/${lineId}/refund-missing`,
    { method: 'POST', body: { expectedRefundCents } },
  );
}

/** `GET /admin/vault-accessory-missing` (§2.6d, BWA-36; staff): faltantes de accesorios de retiros en cualquier estado. */
export async function getVaultAccessoryMissing(params: {
  state?: VaultAccessoryRefundState;
  page?: number;
  pageSize?: number;
}): Promise<VaultAccessoryMissingListResponse> {
  if (isMock()) return { data: [], page: 1, pageSize: params.pageSize ?? 20, total: 0 };
  const q = new URLSearchParams();
  q.set('state', params.state ?? 'offered');
  if (params.page) q.set('page', String(params.page));
  if (params.pageSize) q.set('pageSize', String(params.pageSize));
  return apiRequest<VaultAccessoryMissingListResponse>(`/admin/vault-accessory-missing?${q.toString()}`);
}
