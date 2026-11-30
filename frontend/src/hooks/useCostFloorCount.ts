'use client';

import { useQuery } from '@tanstack/react-query';
import { COST_FLOOR_KEY, getCostFloorCount } from '@/lib/api/cost-floor';
import { useRole } from '@/lib/role';
import { useSession } from '@/lib/session';

/**
 * §PISO-COSTO F3: nº de SKU y piezas frenados (`blocked + blockedPieces` de `GET /admin/cost-floor/count`, PC-37; nunca el listado) para la insignia del menú y de la pestaña «Frenadas por costo».
 * Solo `super_admin`; el número lo manda el servidor (⛔ sin dato ⇒ `undefined`, nunca un 0 inventado). En modo prueba
 * son los que SE FRENARÍAN (nada está oculto): el texto de la pantalla lo dice.
 */
export function useCostFloorCount(): number | undefined {
  const { isSuperAdmin } = useRole();
  const { user, ready } = useSession();
  const q = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'count'],
    queryFn: () => getCostFloorCount(),
    enabled: isSuperAdmin && ready && user?.mustChangePassword !== true,
    retry: false,
    staleTime: 60_000,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
    select: (d) => (d.mode === 'off' ? 0 : d.blocked + d.blockedPieces),
  });
  return q.data;
}

/** Modo del freno (`off|shadow|on`) para rotular el chip del inventario; comparte la consulta de la insignia. */
export function useCostFloorMode(): 'off' | 'shadow' | 'on' | undefined {
  const { isSuperAdmin } = useRole();
  const { user, ready } = useSession();
  return useQuery({
    queryKey: [...COST_FLOOR_KEY, 'count'],
    queryFn: () => getCostFloorCount(),
    enabled: isSuperAdmin && ready && user?.mustChangePassword !== true,
    retry: false,
    staleTime: 60_000,
    select: (d) => d.mode,
  }).data;
}
