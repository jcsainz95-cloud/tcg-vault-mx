import { OperationsScreen } from '@/components/reports/dashboard/screens/Operations';
import { parseDashState } from '@/lib/reports/dashboard/state';

/** `/admin/reportes/operacion` — Reportes › Operación (§REPORTES-TABLERO). Todo el personal; el dinero solo súper-admin. */
export default async function OpsPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { state, notice } = parseDashState((await searchParams) ?? {});
  return <OperationsScreen initial={state} notice={notice} />;
}
