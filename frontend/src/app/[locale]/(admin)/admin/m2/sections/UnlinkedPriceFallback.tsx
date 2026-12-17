'use client';

import { useQuery } from '@tanstack/react-query';
import { useRole } from '@/lib/role';
import { getPricingTray } from '@/lib/api/pricing-tray';
import type { UnlinkedPriceReport } from '@/types/contract';
import { PRICING_TRAY_KEY } from './PricingTraySection';
import { UnlinkedPriceNotice } from './UnlinkedPriceNotice';

/**
 * §PRECIOS-AUTO C (PA-1): la bandeja única ya lista los sets sin ligar con piezas (`unlinked_on_sale`), así que el aviso
 * viejo se retira mientras la bandeja esté viva (cargando o cargada). Solo es respaldo si `GET /tray` falla, o para quien
 * no ve la bandeja (no super_admin). El observador comparte caché con `PricingTraySection` y no dispara la petición.
 */
export function UnlinkedPriceFallback({ report }: { report: UnlinkedPriceReport | undefined }) {
  const { isSuperAdmin } = useRole();
  const tray = useQuery({ queryKey: PRICING_TRAY_KEY, queryFn: getPricingTray, retry: false, enabled: false });
  if (isSuperAdmin && !tray.isError) return null;
  return <UnlinkedPriceNotice report={report} />;
}
