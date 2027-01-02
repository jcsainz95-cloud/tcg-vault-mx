import { config } from '@/lib/config';

import { HOME_SSR_BUDGET_MS } from '@/lib/home-queries';
import { withAbortBudget } from '@/lib/ssr-budget';

/** `bonusPct` de `quote-policy`; `null` = apagado, sin dato, fallo o modo mock. Nunca lanza. */
async function readBonusPct(init: RequestInit): Promise<number | null> {
  if (config.useMocks) return null;
  try {
    const res = await fetch(`${config.apiBaseUrl}/buylist/quote-policy`, init);
    if (!res.ok) return null;
    const body = (await res.json()) as { storeCredit?: { bonusPct?: unknown } | null };
    const pct = body.storeCredit?.bonusPct;
    return typeof pct === 'number' ? pct : null;
  } catch {
    return null;
  }
}

/**
 * §CREDITO-TIENDA C2 · para `generateMetadata` (servidor): ¿`quote-policy` ofrece crédito? Cualquier fallo (o modo
 * mock) ⇒ `false`, o sea el texto de siempre. `revalidate: 300` = el `max-age` del endpoint.
 */
export async function fetchStoreCreditOnForServer(): Promise<boolean> {
  return (await readBonusPct({ next: { revalidate: 300 } })) !== null;
}

/**
 * Porcentaje para las FAQ (`/preguntas`, `/como-funciona`). SIN caché de datos: la caché de Next sirve el dato viejo a
 * la primera visita tras vencer (y lo conserva si la API falla), así que apagado podría seguir prometiendo crédito sin
 * tope. Estas páginas ya se pintan por petición (nonce). Tarde (se aborta), fallo o apagado ⇒ `null`.
 */
export function fetchStoreCreditPctForContent(): Promise<number | null> {
  return withAbortBudget((signal) => readBonusPct({ cache: 'no-store', signal }), HOME_SSR_BUDGET_MS);
}
