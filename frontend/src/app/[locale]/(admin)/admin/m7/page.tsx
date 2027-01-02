import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { FinanceScreen } from '@/components/reports/dashboard/screens/Finance';
import { parseDashState } from '@/lib/reports/dashboard/state';

/** `/admin/m7` — Finanzas (§REPORTES-TABLERO). `?preset=&from=&to=` en días de México; enlaces viejos abren igual. */
export default async function M7Page({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { state, notice } = parseDashState((await searchParams) ?? {});
  return (
    <SuperAdminOnly>
      <FinanceScreen initial={state} notice={notice} />
    </SuperAdminOnly>
  );
}
