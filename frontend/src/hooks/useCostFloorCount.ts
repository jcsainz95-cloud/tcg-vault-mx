'use client';

import { useQuery } from '@tanstack/react-query';
import { COST_FLOOR_KEY, getCostFloorSkus } from '@/lib/api/cost-floor';
import { useRole } from '@/lib/role';
import { useSession } from '@/lib/session';

/**
 * §PISO-COSTO F3: nº de SKU y piezas frenados (`totals.blocked` + `blockedPieces`) para la insignia del menú y de la pestaña «Frenadas por costo».
 * Solo `super_admin`; el número lo manda el servidor (⛔ sin dato ⇒ `undefined`, nunca un 0 inventado). En modo prueba
 * son los que SE FRENARÍAN (nada está oculto): el texto de la pantalla lo dice.
 */
export function useCostFloorCount(): number | undefined {
  const { isSuperAdmin } = useRole();
  const { user, ready } = useSession();
  const q = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'count'],
    queryFn: () => getCostFloorSkus('blocked', 1),
    enabled: isSuperAdmin && ready && user?.mustChangePassword !== true,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    select: (d) => d.totals.blocked + (d.totals.blockedPieces ?? 0),
  });
  return q.data;
}

/** Modo del freno (`off|shadow|on`) para rotular el chip del inventario; comparte la consulta de la insignia. */
export function useCostFloorMode(): 'off' | 'shadow' | 'on' | undefined {
  const { isSuperAdmin } = useRole();
  const { user, ready } = useSession();
  return useQuery({
    queryKey: [...COST_FLOOR_KEY, 'count'],
    queryFn: () => getCostFloorSkus('blocked', 1),
    enabled: isSuperAdmin && ready && user?.mustChangePassword !== true,
    retry: false,
    staleTime: 60_000,
    select: (d) => d.mode,
  }).data;
}
