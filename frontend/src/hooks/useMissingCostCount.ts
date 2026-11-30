'use client';

import { useQuery } from '@tanstack/react-query';
import { getMissingCost, MISSING_COST_KEY } from '@/lib/api/inventory-cost';
import { useRole } from '@/lib/role';
import { useSession } from '@/lib/session';

/**
 * §PISO-COSTO F0b: conteo de «Piezas sin costo» (`GET /admin/inventory/missing-cost` → `total`) para la insignia del
 * menú y de la pestaña. SOLO `super_admin` (el endpoint responde 403 al resto ⇒ ni se pide). El número lo manda el
 * servidor; `undefined` mientras carga o si falla (⛔ nunca un 0 inventado: sin dato no hay insignia).
 */
export function useMissingCostCount(): number | undefined {
  const { isSuperAdmin } = useRole();
  const { user, ready } = useSession();
  const q = useQuery({
    queryKey: [...MISSING_COST_KEY, 'count'],
    queryFn: () => getMissingCost(1),
    enabled: isSuperAdmin && ready && user?.mustChangePassword !== true,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    select: (d) => d.total,
  });
  return q.data;
}
