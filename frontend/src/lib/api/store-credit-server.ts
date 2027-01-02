import { config } from '@/lib/config';

import { HOME_SSR_BUDGET_MS } from '@/lib/home-queries';
import { withAbortBudget, withBudget } from '@/lib/ssr-budget';

/** Tope del extra: espejo de `STORE_CREDIT_BONUS_PCT_MAX` del backend. */
const BONUS_PCT_MAX = 50;

/** `pct: null` = la API contestó «apagado». Un fallo es `null` entero (no un `CreditRead`). */
type CreditRead = { pct: number | null };

/** Lee `storeCredit` de `quote-policy`. Fallo, sin dato, fuera de rango o modo mock ⇒ `null`. Nunca lanza. */
async function readBonusPct(init: RequestInit): Promise<CreditRead | null> {
  if (config.useMocks) return null;
  try {
    const res = await fetch(`${config.apiBaseUrl}/buylist/quote-policy`, init);
    if (!res.ok) return null;
    const body = (await res.json()) as { storeCredit?: { bonusPct?: unknown } | null };
    if (body.storeCredit === null) return { pct: null };
    const pct = body.storeCredit?.bonusPct;
    const valid = typeof pct === 'number' && Number.isInteger(pct) && pct >= 0 && pct <= BONUS_PCT_MAX;
    return valid ? { pct } : null;
  } catch {
    return null;
  }
}

/**
 * §CREDITO-TIENDA C2 · para `generateMetadata` (servidor): ¿`quote-policy` ofrece crédito? Cualquier fallo (o modo
 * mock) ⇒ `false`, o sea el texto de siempre. `revalidate: 300` = el `max-age` del endpoint.
 */
export async function fetchStoreCreditOnForServer(): Promise<boolean> {
  return typeof (await readBonusPct({ next: { revalidate: 300 } }))?.pct === 'number';
}

/** Vida del memo: la API admite 60 lecturas por minuto y por IP, y el servidor de la tienda sale por pocas. */
const MEMO_TTL_MS = 60_000;
/** Límite de la lectura compartida, para que no quede colgada. Cada visita espera menos (`HOME_SSR_BUDGET_MS`). */
const SHARED_READ_TIMEOUT_MS = 3_000;

type Memo = { value?: CreditRead & { readAt: number }; inflight?: Promise<CreditRead | null> };
let memo: Memo = {};

export function resetStoreCreditMemoForTests(): void {
  memo = {};
}

/** Una sola lectura en vuelo para todas las visitas. Solo guarda respuestas correctas; la edad cuenta desde que se pidió. */
function sharedRead(store: Memo): Promise<CreditRead | null> {
  if (store.inflight) return store.inflight;
  const readAt = Date.now();
  store.inflight = withAbortBudget((signal) => readBonusPct({ cache: 'no-store', signal }), SHARED_READ_TIMEOUT_MS).then(
    (read) => {
      store.inflight = undefined;
      if (read) store.value = { ...read, readAt };
      return read;
    },
  );
  return store.inflight;
}

/**
 * Porcentaje para las FAQ (`/preguntas`, `/como-funciona`). SIN caché de datos de Next: sirve el dato viejo a la primera
 * visita tras vencer (y lo conserva si la API falla), así que apagado podría seguir prometiendo crédito sin tope. En su
 * lugar, memo en proceso de 60 s: vencido y con fallo ⇒ `null`. La visita que se cansa de esperar no cancela la lectura
 * compartida. Tarde, fallo o apagado ⇒ `null`.
 */
export async function fetchStoreCreditPctForContent(): Promise<number | null> {
  const { value } = memo;
  if (value && Date.now() - value.readAt < MEMO_TTL_MS) return value.pct;
  return (await withBudget(sharedRead(memo), HOME_SSR_BUDGET_MS))?.pct ?? null;
}
