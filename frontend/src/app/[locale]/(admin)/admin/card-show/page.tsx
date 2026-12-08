import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { CardShowModule, type CsTopTab } from './CardShowModule';

/**
 * `/admin/card-show` — Módulo Card Show (API_CONTRACT_CARDSHOW_EVENTOS §3; antes §CARDSHOW.15). Solo super_admin: el
 * backend lo impone por rol (403) y `SuperAdminOnly` es la defensa de UI ante navegación directa por URL.
 * `?tab=contactos|finanzas` abre esa pestaña; `?tab=players` (enlace antiguo) abre Contactos con los preinscritos.
 */
export default async function CardShowAdminPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) ?? {};
  const tab: CsTopTab = sp.tab === 'contactos' || sp.tab === 'players' ? 'contacts' : sp.tab === 'finanzas' ? 'finance' : 'events';
  return (
    <SuperAdminOnly>
      <CardShowModule initialTab={tab} initialLegacy={sp.tab === 'players' ? 'players' : 'leads'} />
    </SuperAdminOnly>
  );
}
