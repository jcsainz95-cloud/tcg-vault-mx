import { getAdminBuylist, type AdminBuylistFilters } from '@/lib/api';
import type { AdminBuylistDTO } from '@/types/contract';

/**
 * §M5-VIVAS (`docs/API_CONTRACT_M5_VIVAS.md`) · las pestañas operativas de M5 salen de TODAS las solicitudes vivas, no de
 * la primera página de todos los estados: ahí una aprobada y sin pagar podía no verse. Si una página falla, falla todo
 * (nunca una lista parcial presentada como completa).
 */
export const LIVE_PAGE_SIZE = 100; // tope que admite el servidor

export interface LiveRequests {
  /** Sin repetidos, en el orden del servidor. */
  data: AdminBuylistDTO[];
  total: number;
  /** La lista se movió durante la lectura y el reintento (`total` distinto o no cuadra): hay que avisarlo. */
  changed: boolean;
}

type LiveFilters = Pick<AdminBuylistFilters, 'userId' | 'inboundLabelAlert'>;

async function readOnce(filters: LiveFilters): Promise<LiveRequests> {
  const rows = new Map<string, AdminBuylistDTO>();
  const totals = new Set<number>();
  for (let page = 1; ; page++) {
    const res = await getAdminBuylist({ ...filters, live: true, page, pageSize: LIVE_PAGE_SIZE });
    totals.add(res.total);
    for (const r of res.data) if (!rows.has(r.id)) rows.set(r.id, r);
    const size = res.pageSize > 0 ? res.pageSize : LIVE_PAGE_SIZE;
    if (res.data.length === 0 || page * size >= res.total) {
      return { data: [...rows.values()], total: res.total, changed: totals.size > 1 || rows.size !== res.total };
    }
  }
}

/** Lee todas las páginas; si algo se movió entre ellas, relee todo UNA vez. */
export async function readLiveRequests(filters: LiveFilters = {}): Promise<LiveRequests> {
  const first = await readOnce(filters);
  return first.changed ? readOnce(filters) : first;
}
