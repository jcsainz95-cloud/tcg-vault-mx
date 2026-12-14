/**
 * §BOVEDA-WA-ACC_4 §4.4 — `GET /vault/physical-inventory` (cliente autenticado): lo mismo que «Qué debe haber» del panel,
 * sin ubicación física ni folio. ⛔ Sin parámetro de usuario (sale de la sesión). El front no calcula: pinta lo del servidor.
 */
import { apiRequest } from '../api-client';
import type { CustomerVaultPhysicalInventoryDTO } from '@/types/contract';

/** Petición real. La rama mock vive en `lib/api.ts` (R1: solo los clientes importan `lib/mock`). */
export function fetchVaultPhysicalInventory(): Promise<CustomerVaultPhysicalInventoryDTO> {
  return apiRequest<CustomerVaultPhysicalInventoryDTO>('/vault/physical-inventory');
}
