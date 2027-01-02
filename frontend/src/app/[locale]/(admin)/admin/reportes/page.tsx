import { SummaryScreen } from '@/components/reports/dashboard/screens/Summary';
import { parseDashState } from '@/lib/reports/dashboard/state';

/** `/admin/reportes` — Reportes › Resumen (§REPORTES-TABLERO; el operador ve solo colas y metas en conteos). */
export default async function BoardPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { state, notice } = parseDashState((await searchParams) ?? {});
  return <SummaryScreen initial={state} notice={notice} />;
}
