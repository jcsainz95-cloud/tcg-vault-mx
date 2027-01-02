import { config } from '@/lib/config';

/**
 * §CREDITO-TIENDA C2 · para `generateMetadata` (servidor): ¿`quote-policy` ofrece crédito? Cualquier fallo (o modo
 * mock) ⇒ `false`, o sea el texto de siempre. `revalidate: 300` = el `max-age` del endpoint.
 */
export async function fetchStoreCreditOnForServer(): Promise<boolean> {
  if (config.useMocks) return false;
  try {
    const res = await fetch(`${config.apiBaseUrl}/buylist/quote-policy`, { next: { revalidate: 300 } });
    if (!res.ok) return false;
    const body = (await res.json()) as { storeCredit?: { bonusPct?: unknown } | null };
    return typeof body.storeCredit?.bonusPct === 'number';
  } catch {
    return false;
  }
}
