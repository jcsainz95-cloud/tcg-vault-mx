import { parseBuyListUrl } from '../../m9/buyListParams';
import { InventoryScreen } from '@/components/reports/dashboard/screens/Inventory';
import { parseDashState } from '@/lib/reports/dashboard/state';

/** `/admin/reportes/inventario` — Reportes › Inventario (§REPORTES-TABLERO). Todo el personal en unidades; dinero solo súper-admin. */
export default async function StockPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = (await searchParams) ?? {};
  const { state, notice } = parseDashState(sp);
  return <InventoryScreen initial={state} notice={notice} buyList={parseBuyListUrl(sp)} />;
}
