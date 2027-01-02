import { config } from '@/lib/config';

/**
 * §CREDITO-TIENDA C2 · lectura de SERVIDOR de `quote-policy.storeCredit`: el porcentaje extra vivo, o `null` si el
 * crédito está apagado. Cualquier fallo (o modo mock) ⇒ `null`, o sea el texto de siempre. `revalidate: 300` = el
 * `max-age` del endpoint. Quien la use en un render le pone tope con `withBudget`.
 */
export async function fetchStoreCreditBonusForServer(): Promise<number | null> {
  if (config.useMocks) return null;
  try {
    const res = await fetch(`${config.apiBaseUrl}/buylist/quote-policy`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const body = (await res.json()) as { storeCredit?: { bonusPct?: unknown } | null };
    const pct = body.storeCredit?.bonusPct;
    return typeof pct === 'number' ? pct : null;
  } catch {
    return null;
  }
}

/** Para `generateMetadata` y la portada: ¿`quote-policy` ofrece crédito? */
export async function fetchStoreCreditOnForServer(): Promise<boolean> {
  return (await fetchStoreCreditBonusForServer()) !== null;
}
