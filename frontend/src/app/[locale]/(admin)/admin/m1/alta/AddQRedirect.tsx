'use client';

import { useEffect } from 'react';
import { useRouter } from '@/i18n/navigation';

/** AL-1: `/admin/m1?addQ=<carta>` (enlace «Buscar en inventario») lleva a «Alta por lote» con esa búsqueda. */
export function AddQRedirect({ q }: { q: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace({ pathname: '/admin/m1/alta', query: { q: q.slice(0, 60) } });
  }, [q, router]);
  return null;
}
