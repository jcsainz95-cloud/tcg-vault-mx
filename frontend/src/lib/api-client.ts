import { config } from './config';
import { getStoredUser, markSessionMaxAgeLogout, patchStoredUser, setStoredUser } from './session';
import { buildPasswordChangeRedirect } from './account-routes';
import type { ApiError, RefreshResponse } from '@/types/contract';

export class ApiClientError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;
  /** Cabecera `Retry-After` (segundos o fecha HTTP) tal cual llegó, si vino (429/503). */
  retryAfter?: string;
  /**
   * §ALTA-LOTE (AL-26): `false` = la respuesta NO traía el sobre `{error:{code}}` de la aplicación (la puso un proxy o la
   * red). Un 500 sin sobre no es una contestación: se reenvía con la MISMA llave.
   */
  enveloped?: boolean;

  constructor(status: number, error: ApiError) {
    super(error.message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = error.code;
    this.details = error.details;
  }
}

/**
 * `e` como `ApiClientError` o `null`. Un solo sitio (antes copiado en cinco vistas admin de §M4-SHIP): cada
 * traducción de errores por verbo arranca con `const err = asApiError(e)` y ramifica por `status` + `code`.
 */
export function asApiError(e: unknown): ApiClientError | null {
  return e instanceof ApiClientError ? e : null;
}

const TOKEN_KEY = 'tcg.accessToken';
// WS-B: el refresh token (TTL 30d, contrato §1) vive junto al access token (TTL 15m) para
// poder renovar la sesión sin re-login. Se persiste en persistSession y se limpia en logout
// (ambos en api.ts) y aquí en clearClientSession cuando el refresh falla.
const REFRESH_TOKEN_KEY = 'tcg.refreshToken';

export function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(TOKEN_KEY, token);
  else window.localStorage.removeItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setRefreshToken(token: string | null) {
  if (typeof window === 'undefined') return;
  if (token) window.localStorage.setItem(REFRESH_TOKEN_KEY, token);
  else window.localStorage.removeItem(REFRESH_TOKEN_KEY);
}

/**
 * v1.80 (C7, contrato §1 «Límite de intentos por cuenta», ARCHITECTURE §4.57.4): el `deviceToken`
 * es el «dispositivo conocido». NO autentica: solo le dice al backend qué contador de intentos usar
 * en `POST /auth/login`, para que un atacante que golpea la cuenta desde fuera no deje al dueño sin
 * poder entrar desde SU navegador. Una entrada por navegador, se sobrescribe con cada respuesta que
 * lo traiga (`login`, `google`, `refresh`, `reset-password`).
 *
 * ⛔ NO es credencial de sesión y por eso NO lo tocan `clearClientSession` ni `logout`: borrarlo al
 * salir (o al limpiar por un `401`) le quitaría al dueño su puerta justo antes de volver a entrar.
 *
 * `localStorage` puede lanzar (modo privado de Safari, cuota llena, almacenamiento bloqueado): el
 * token es una mejora, no un requisito, así que un fallo se traga y el login sigue sin él.
 */
const DEVICE_TOKEN_KEY = 'tcg.deviceToken';

export function getDeviceToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(DEVICE_TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Guarda el `deviceToken` si la respuesta trae uno (string no vacío); si no, no toca nada. */
export function storeDeviceToken(token: unknown): void {
  if (typeof window === 'undefined') return;
  if (typeof token !== 'string' || token === '') return;
  try {
    window.localStorage.setItem(DEVICE_TOKEN_KEY, token);
  } catch {
    /* almacenamiento no disponible: se sigue sin dispositivo conocido */
  }
}

/**
 * Limpia por completo la sesión local (access token + refresh token + user) y notifica a
 * los `useSession` montados (vía setStoredUser). Se usa cuando el refresh falla / la sesión
 * ya no es de fiar: la app queda deslogueada y el flujo normal lleva al login.
 * ⛔ No borra el `deviceToken` (v1.80, C7): no es de la sesión, es del navegador.
 */
export function clearClientSession() {
  setToken(null);
  setRefreshToken(null);
  setStoredUser(null);
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /**
   * Un array serializa el parámetro REPETIDO (`?state=rebasada&state=invalida`), que es lo que
   * pide el contrato para los filtros repetibles (§M2-B.1 `state`). Un array vacío no emite nada:
   * «sin filtro» y «pedí los cero» no son lo mismo, y solo el primero es una petición legítima.
   */
  query?: Record<string, string | number | readonly string[] | undefined>;
  headers?: Record<string, string>;
  /**
   * v1.113⟨portada⟩ (§DYN.6.2): opciones de la caché de datos de Next para las lecturas que hace el SERVIDOR (la
   * portada). Se pasan tal cual a `fetch` (`next.revalidate`, `next.tags`); en el navegador `fetch` las ignora.
   */
  next?: { revalidate?: number; tags?: string[] };
  /** `no-store` = sin caché de datos de Next (feeds que deben salir frescos). */
  cache?: RequestCache;
  /** TL-MKT2-1: señal para abortar la lectura (los topes de SSR de `lib/ssr-budget.ts`). Se pasa tal cual a `fetch`. */
  signal?: AbortSignal;
  /**
   * B-R2 (QA sobre `e066b0b5`): recibe las cabeceras de la respuesta final (tras el posible reintento). La usa el SSR
   * del catálogo para leer el `Date` del backend: la caché de datos de Next guarda las cabeceras junto al cuerpo, así
   * que una copia vieja servida trae la hora REAL de su lectura, no la de hoy.
   */
  onHeaders?: (headers: Headers) => void;
}

/** Vuelca `opts.query` en la URL: escalares con `set`, arrays con `append` (repetible). */
function applyQuery(url: URL, query: RequestOptions['query']) {
  if (!query) return;
  for (const [k, v] of Object.entries(query)) {
    if (Array.isArray(v)) {
      for (const item of v) if (item !== undefined && item !== '') url.searchParams.append(k, String(item));
    } else if (v !== undefined && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }
}

/**
 * Contrato §1: POST /auth/refresh { refreshToken } → { accessToken, refreshToken, deviceToken }
 * (v1.80: +`deviceToken`, que se guarda aparte con `storeDeviceToken`).
 */
interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * WS-B: un 401 en un endpoint `/auth/*` es significativo por sí mismo (credenciales
 * inválidas, token de refresh vencido, etc.) y renovar-y-reintentar no tiene sentido ahí;
 * además el propio /auth/refresh NUNCA debe dispararse a sí mismo. Por eso el interceptor
 * de refresh se salta cualquier ruta de auth (evita bucles).
 */
function isAuthPath(path: string): boolean {
  return path.startsWith('/auth/');
}

// WS-B: single-flight. Si varias requests reciben 401 a la vez, comparten UNA sola llamada a
// /auth/refresh. NO es por correctitud de invalidación: el backend firma el TokenPair nuevo con el
// tokenVersion VIGENTE y NO rota ni incrementa ni persiste nada (JWT stateless), así que el refresh
// token viejo sigue válido tras refrescar y dos refresh en paralelo NO se invalidan entre sí. El
// single-flight se mantiene para (a) evitar llamadas redundantes a /auth/refresh y (b) la carrera
// last-write-wins al persistir el par nuevo en localStorage (varios setToken/setRefreshToken
// pisándose). El resto reutiliza la misma promesa.
interface RefreshOutcome {
  pair: TokenPair | null;
  /** `true` solo si el servidor rechazó el refresh token (401/403): única causa para cerrar la sesión local. */
  rejected: boolean;
}
let refreshInFlight: Promise<RefreshOutcome> | null = null;

/**
 * Canjea el refresh token por un TokenPair nuevo (contrato POST /auth/refresh) y lo persiste.
 * Usa `fetch` directo (NO apiRequest) para no re-entrar en el interceptor. Devuelve el par
 * nuevo, o `null` si no hay refresh token / el refresh es rechazado (401) / falla la red.
 */
async function refreshTokens(): Promise<RefreshOutcome> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return { pair: null, rejected: true };
  try {
    const res = await fetch(config.apiBaseUrl + '/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) {
      // Solo 401/403 = refresh rechazado (sesión muerta). 429, 5xx o red = fallo transitorio: se
      // conservan los tokens (el dueño era expulsado del panel por un 5xx/429 puntual).
      if (res.status !== 401 && res.status !== 403) return { pair: null, rejected: false };
      // 401 → refresh inválido/expirado. LIVE-2 (contrato v1.84 §14.2; DS §81 F-3): el mismo `401
      // UNAUTHENTICATED` trae `details.reason: 'session_max_age'` cuando se alcanzó el tope absoluto
      // de la sesión. El cierre es el de siempre (`null` ⇒ `clearClientSession`); el `reason` solo
      // elige el texto del login, vía una marca de un solo uso (`session.ts`). Sin `reason` ⇒ nada.
      const body = (await res.json().catch(() => null)) as { error?: ApiError } | null;
      if (body?.error?.details?.reason === 'session_max_age') markSessionMaxAgeLogout();
      return { pair: null, rejected: true };
    }
    const payload = (await res.json().catch(() => null)) as Partial<RefreshResponse> | null;
    if (!payload?.accessToken || !payload?.refreshToken) return { pair: null, rejected: false };
    setToken(payload.accessToken);
    setRefreshToken(payload.refreshToken);
    // v1.80 (C7): así el navegador con sesión abierta el día del despliegue recibe su dispositivo
    // conocido en el siguiente refresco, sin esperar a un login.
    storeDeviceToken(payload.deviceToken);
    return { pair: { accessToken: payload.accessToken, refreshToken: payload.refreshToken }, rejected: false };
  } catch {
    return { pair: null, rejected: false }; // error de red: transitorio, NO cierra la sesión
  }
}

/** Comparte una sola llamada de refresh entre requests concurrentes (single-flight). */
function refreshTokensShared(): Promise<RefreshOutcome> {
  if (!refreshInFlight) {
    refreshInFlight = refreshTokens().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/**
 * v1.42 (menor, ruido 401): decodifica el `exp` (segundos epoch) del JWT de acceso SIN validar la
 * firma (solo para decidir REFRESH PROACTIVO en cliente; la autoridad sigue siendo el backend). El
 * access token dura 15m, así que tras un rato inactivo la PRIMERA request de cada navegación admin
 * llegaba garantizada a 401 (→ refresh → retry): funcionaba, pero el navegador pintaba el 401 en rojo
 * en consola en CADA navegación. Refrescar ANTES de disparar la request que de todos modos daría 401
 * elimina ese ruido en su origen (cliente), sin cambiar el fallback reactivo. Con `skewMs` de colchón
 * para tokens a punto de vencer. Token malformado/sin `exp` ⇒ `false` (no bloquea; cae al 401 reactivo).
 */
function isAccessTokenExpired(token: string, skewMs = 5_000): boolean {
  try {
    const part = token.split('.')[1];
    if (!part) return false;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const payload = JSON.parse(json) as { exp?: number };
    if (typeof payload.exp !== 'number') return false;
    return Date.now() >= payload.exp * 1000 - skewMs;
  } catch {
    return false; // no se pudo decodificar → no asumir nada; el 401 reactivo sigue cubriendo.
  }
}

/**
 * v1.67 (contrato «Contraseña temporal OBLIGATORIA», DESIGN_SYSTEM §33.8 paso 4): un
 * `403 PASSWORD_CHANGE_REQUIRED` en CUALQUIER endpoint significa «la sesión es válida pero la
 * cuenta tiene una temporal y este endpoint no está en la allowlist». Se intercepta AQUÍ, una vez,
 * y no pantalla por pantalla: cubre la sesión guardada en `localStorage` que no pasó por el login
 * de hoy y cualquier URL que el usuario abra a mano.
 *
 * Qué hace: (1) marca `mustChangePassword: true` en la sesión local — así los guards de cliente
 * (`PrivateRouteGuard`, `AdminShell`) pintan carga y no contenido mientras se navega; (2) navega
 * a la página de contraseña del rol reenviando la ruta actual como `?next=` y `reason=required`.
 * Si ya estamos en esa página no navega (la propia página llama a `GET /users/me`, que está en la
 * allowlist; y un 403 desde ahí no debe ciclar). Navegación COMPLETA (`location.assign`): corre
 * fuera de React y el estado de la SPA no vale nada hasta que la contraseña cambie.
 *
 * ⛔ No es un `401`: no se limpia la sesión ni se dispara refresh.
 */
let passwordChangeNavigate: (url: string) => void = (url) => {
  window.location.assign(url);
};
/** Solo para tests: sustituye la navegación completa por un espía. */
export function setPasswordChangeNavigatorForTests(fn: ((url: string) => void) | null) {
  passwordChangeNavigate = fn ?? ((url) => window.location.assign(url));
  redirecting = false;
}
let redirecting = false;

export function handlePasswordChangeRequired() {
  if (typeof window === 'undefined') return;
  patchStoredUser({ mustChangePassword: true });
  if (redirecting) return;
  const role = getStoredUser()?.role;
  const target = buildPasswordChangeRedirect(role, window.location.pathname + window.location.search);
  if (!target) return;
  redirecting = true;
  passwordChangeNavigate(target);
}

/** Cliente REST/JSON tipado contra NEXT_PUBLIC_API_BASE_URL (contrato §0). */
export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return requestWithRefresh<T>(path, opts, true);
}

export interface BlobResponse {
  blob: Blob;
  /** Nombre sugerido por el backend (Content-Disposition), o null si no vino. */
  filename: string | null;
}

/** Extrae el `filename` de una cabecera Content-Disposition (soporta `filename` y `filename*`). */
function parseContentDispositionFilename(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      /* cae al filename plano */
    }
  }
  const plain = /filename=(?:"([^"]+)"|([^;]+))/i.exec(header);
  if (plain) return (plain[1] ?? plain[2] ?? '').trim() || null;
  return null;
}

/**
 * Descarga binaria autenticada (p. ej. `GET /admin/inventory/export.xlsx`, P-31). Devuelve el
 * Blob + el `filename` que sugiera el backend por Content-Disposition (para que el caller lo use
 * y sólo caiga a un nombre propio si no viene).
 *
 * techlead F2-9 (2026-09-11): pasa por el MISMO núcleo que `apiRequest` (`fetchWithSession` +
 * `toApiError`): refresh proactivo, 401 → refresh → un reintento, y el interceptor global de
 * `403 PASSWORD_CHANGE_REQUIRED`. Antes tenía su propio `fetch` sin nada de eso, y una exportación
 * con temporal pendiente lanzaba un 403 mudo en vez de rebotar a la página de contraseña. La única
 * diferencia con el JSON: sin `Content-Type: application/json` ni cuerpo serializado.
 */
export async function requestBlob(path: string, opts: RequestOptions = {}): Promise<BlobResponse> {
  const res = await fetchWithSession(path, opts, true, false);
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw toApiError(res.status, payload);
  }
  return {
    blob: await res.blob(),
    filename: parseContentDispositionFilename(res.headers.get('Content-Disposition')),
  };
}

/**
 * Descarga de TEXTO autenticada (los CSV de `GET /admin/finance/export.csv` y `/admin/reports/export.csv`). FE-15:
 * mismo núcleo de sesión que `apiRequest` y `requestBlob` (refresh proactivo, 401 → refresh → un reintento, interceptor
 * de `PASSWORD_CHANGE_REQUIRED`); antes `exportFinanceCsv` hacía su propio `fetch` y un token vencido daba 401 seco.
 */
export async function requestText(path: string, opts: RequestOptions = {}): Promise<string> {
  const res = await fetchWithSession(path, opts, true, false);
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw toApiError(res.status, payload);
  }
  return res.text();
}

/**
 * Núcleo de sesión compartido por `apiRequest` (JSON), `requestBlob` (binario) y `requestText` (CSV) — F2-9. Hace la
 * petición con el Bearer vigente y aplica el interceptor de refresh (WS-B): `allowRefresh` habilita
 * el ciclo 401 → refresh → reintento; el reintento se hace con `allowRefresh=false` para garantizar
 * UN SOLO reintento (nunca un bucle). Devuelve la `Response` cruda: quien llama decide cómo leer el
 * cuerpo. `json` serializa `opts.body` y, solo si lo hay, añade `Content-Type: application/json`.
 */
async function fetchWithSession(
  path: string,
  opts: RequestOptions,
  allowRefresh: boolean,
  json: boolean,
): Promise<Response> {
  const url = new URL(config.apiBaseUrl + path);
  applyQuery(url, opts.query);

  // v1.42 (menor, ruido 401): si el access token ya venció y tenemos refresh, renovamos ANTES de
  // disparar la request (que si no daría un 401 garantizado y ruidoso en cada navegación admin). El
  // single-flight evita renovar N veces; si el refresh falla, seguimos con el token viejo y el 401
  // reactivo de más abajo hace su trabajo (limpia sesión → login). Solo en el primer intento
  // (`allowRefresh`) y fuera de rutas de auth.
  let token = getToken();
  if (allowRefresh && !isAuthPath(path) && token && getRefreshToken() && isAccessTokenExpired(token)) {
    const { pair } = await refreshTokensShared();
    token = pair?.accessToken ?? getToken();
  }
  // PERF portada (§DYN.3): `Content-Type: application/json` SOLO si hay cuerpo JSON. En un GET
  // sin cuerpo convertía la petición en «no simple» y el navegador pagaba un preflight CORS
  // (`OPTIONS`) antes de CADA lectura pública del catálogo (medido 200–380 ms por llamada,
  // 2026-10-29). El backend no valida el content-type de la petición (body-parser 1.x deja
  // `req.body = {}` con o sin la cabecera cuando no hay cuerpo).
  // TL-DYN3-5: «hay cuerpo» es `!== undefined`, no veracidad: un cuerpo JSON `0`, `false` o `''` también viaja.
  const jsonBody = json && opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  const res = await fetch(url.toString(), {
    method: opts.method ?? 'GET',
    headers: {
      ...(jsonBody !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...opts.headers,
    },
    // §AC.11 (foto de accesorio): un `FormData` viaja tal cual y SIN `Content-Type` propio — el navegador
    // pone el `multipart/form-data; boundary=…`. Solo lo usa `apiRequestMultipart` (json=false).
    body: jsonBody ?? (opts.body instanceof FormData ? opts.body : undefined),
    ...(opts.next ? { next: opts.next } : {}),
    ...(opts.cache ? { cache: opts.cache } : {}),
    ...(opts.signal ? { signal: opts.signal } : {}),
  });

  // WS-B — interceptor: el access token dura 15m; al vencer, cualquier request da 401.
  // Si hay refresh token y no es una ruta de auth, renovamos y reintentamos UNA vez.
  if (res.status === 401 && allowRefresh && !isAuthPath(path) && getRefreshToken()) {
    const { pair, rejected } = await refreshTokensShared();
    if (pair) {
      // Reintento único (allowRefresh=false ⇒ sin recursión de refresh ⇒ sin bucle).
      const retry = await fetchWithSession(path, opts, false, json);
      // Si aun con token fresco sigue 401, la sesión local no es de fiar → limpiar.
      if (retry.status === 401) clearClientSession();
      return retry;
    }
    // Refresh rechazado (sin refresh token / 401 / 403): sesión muerta → limpiar. Con 429, 5xx o red
    // se conservan los tokens y el 401 original propaga sin cerrar la sesión.
    if (rejected) clearClientSession();
  }
  return res;
}

/**
 * Traduce un cuerpo de error del contrato (`{ error: { code, message, details? } }`) al
 * `ApiClientError` común, pasando ANTES por el interceptor global del bloqueo por temporal
 * (v1.67, ver `handlePasswordChangeRequired`). Único punto: JSON y binario lo comparten (F2-9).
 */
function toApiError(status: number, payload: unknown): ApiClientError {
  const err: ApiError = (payload as { error?: ApiError } | null)?.error ?? {
    code: 'INTERNAL',
    message: 'Unexpected error',
  };
  if (status === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED') handlePasswordChangeRequired();
  // §CELULAR (red de seguridad): una sesión vieja sin la bandera que choca con `422 PHONE_REQUIRED` activa la puerta.
  if (status === 422 && err.code === 'PHONE_REQUIRED') patchStoredUser({ phoneRequired: true });
  // §NOMBRE-APELLIDO: misma red de seguridad para `422 NAME_REQUIRED` (activa la puerta «Completa tus datos»).
  if (status === 422 && err.code === 'NAME_REQUIRED') patchStoredUser({ nameRequired: true });
  const out = new ApiClientError(status, err);
  out.enveloped = Boolean((payload as { error?: { code?: unknown } } | null)?.error?.code);
  return out;
}

/**
 * §AC.11 — `multipart/form-data` (la foto de un accesorio, campo `file`). Mismo núcleo de sesión que
 * `apiRequest` (refresh, reintento único, interceptor de contraseña); respuesta JSON igual.
 */
export async function apiRequestMultipart<T>(path: string, form: FormData, method = 'POST'): Promise<T> {
  return requestWithRefresh<T>(path, { method, body: form }, true, false);
}

/** Lectura JSON sobre el núcleo de sesión: 204 ⇒ `undefined`; no-ok ⇒ `ApiClientError`. */
async function requestWithRefresh<T>(
  path: string,
  opts: RequestOptions,
  allowRefresh: boolean,
  json = true,
): Promise<T> {
  const res = await fetchWithSession(path, opts, allowRefresh, json);
  opts.onHeaders?.(res.headers);
  if (res.status === 204) return undefined as T;
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = toApiError(res.status, payload);
    const ra = res.headers.get('Retry-After');
    if (ra) err.retryAfter = ra;
    throw err;
  }
  return payload as T;
}
