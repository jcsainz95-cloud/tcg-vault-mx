import { SALES_MAX_DAYS, parsePeriodNotice } from '@/lib/reports/period';
import { BoardView } from './BoardView';

/** `/admin/reportes` — Reportes › Junta de dirección (§REPORTES-A: el operador ve solo colas y metas en conteos; el servidor recorta). `?preset=` o `?preset=custom&from=&to=` (días de México). */
export default async function BoardPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) ?? {};
  const { period, notice } = parsePeriodNotice(sp, undefined, { maxDays: SALES_MAX_DAYS });
  return (
    <BoardView initialPeriod={period} initialNotice={notice} />
  );
}
