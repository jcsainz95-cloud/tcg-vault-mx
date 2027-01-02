import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { redirect } from '@/i18n/navigation';
import { routing, type AppLocale } from '@/i18n/routing';
import { SalesScreen } from '@/components/reports/dashboard/screens/Sales';
import { parseDashState } from '@/lib/reports/dashboard/state';

/**
 * `/admin/m9` — Reportes › Ventas (§REPORTES-TABLERO). Periodo y filtros en la URL; enlaces viejos abren igual. Enlaces
 * guardados de las pestañas que ya no existen (§REPORTES-CEO F1): `?tab=compra` → Inventario › Qué reponer (conserva
 * `sort`/`dir`); `?tab=actividad` → Resumen, «Metas de lanzamiento».
 */
export default async function M9Page({
  params,
  searchParams,
}: {
  params?: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) ?? {};
  const raw = params ? (await params).locale : undefined;
  const locale: AppLocale = (routing.locales as readonly string[]).includes(raw ?? '') ? (raw as AppLocale) : routing.defaultLocale;
  const tab = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  if (tab === 'actividad') redirect({ href: '/admin/reportes#metas', locale });
  if (tab === 'compra') {
    const q = new URLSearchParams();
    for (const k of ['sort', 'dir']) {
      const v = Array.isArray(sp[k]) ? sp[k]![0] : sp[k];
      if (typeof v === 'string') q.set(k, v);
    }
    const qs = q.toString();
    redirect({ href: `/admin/reportes/inventario${qs ? `?${qs}` : ''}#reponer`, locale });
  }
  const { state, notice } = parseDashState(sp);
  return (
    <SuperAdminOnly>
      <SalesScreen initial={state} notice={notice} />
    </SuperAdminOnly>
  );
}
