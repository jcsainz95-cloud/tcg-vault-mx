import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { PurchasesScreen } from '@/components/reports/dashboard/screens/Purchases';
import { parseDashState } from '@/lib/reports/dashboard/state';

/** `/admin/reportes/compras` — Reportes › Compras a vendedores (§REPORTES-TABLERO). Solo súper-admin. */
export default async function PurchasesPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { state, notice } = parseDashState((await searchParams) ?? {});
  return (
    <SuperAdminOnly>
      <PurchasesScreen initial={state} notice={notice} />
    </SuperAdminOnly>
  );
}
