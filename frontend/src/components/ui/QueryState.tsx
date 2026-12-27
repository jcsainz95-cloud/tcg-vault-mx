'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Banner } from './Banner';
import { Button } from './Button';
import { ApiClientError } from '@/lib/api-client';
import { gradeLabelFromKey } from '@/lib/gradeKey';
import { getBadgeSpec } from '@/lib/status-map';
import { formatMoneyCents } from '@/lib/format';
import { retryAfterMinutes } from '@/lib/password-attempts';
import { errorMessageKeys, resolveErrorAudience, type ErrorAudience } from '@/lib/error-audience';
import type { AppLocale } from '@/i18n/routing';

export interface QueryStateProps {
  isLoading: boolean;
  isError: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Dice QUÉ no cargó, en vez de «Algo salió mal» (§EVIDENCIA-L5 regla 8: dos cajas en la misma pantalla). */
  errorTitle?: string;
  loading?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Algunos errores del contrato traen `details` **accionables** y su copy tiene por eso una variante
 * enriquecida `error.<CODE>_WITH_DETAILS`. La tabla mapea el `details` crudo a los valores ICU de
 * esa variante, y devuelve `null` cuando el backend no mandó lo necesario: entonces se usa el copy
 * base. Nunca se pinta un placeholder crudo (`{count}`) ni se inventa un número.
 *
 * `GRADED_ESTIMATE_SLAB_PUBLISHED` (409, §O.8) es el caso que motivó esto: sin la cifra, el
 * operador lee «hay slabs publicados» y no sabe **cuántos** ni de **qué grado**; con ella, el
 * mensaje es el que §O.8 exige — «esta carta ya tiene N PSA 10 publicadas, eso es dinero real».
 */
/** Los `reason` con rama propia en `error.LOCATION_NOT_AVAILABLE_WITH_DETAILS` (los dos catálogos). */
const LOCATION_NOT_AVAILABLE_REASONS: readonly string[] = [
  'not_platform_stock',
  'not_customer_custody',
  'not_customer_drawer',
  'inactive',
  'not_found',
  'location_required',
];

const DETAILED_ERRORS: Record<
  string,
  (
    details: Record<string, unknown>,
    t: ReturnType<typeof useTranslations>,
    locale: AppLocale,
  ) => Record<string, string | number> | null
> = {
  /**
   * §IDS.5 (v1.116⟨ids⟩, criterio 519): `422 PRICE_PENDING` del quote/sesión trae `details.items: [{ inventoryItemId,
   * version }]`. Si la línea es una versión distinta de inglés sin liga, el mensaje la NOMBRA («Español · De liga
   * (Prize Pack)»): ⛔ nunca se cobra otra versión. Inglés sin liga o sin `items` ⇒ `null` ⇒ el copy de siempre.
   */
  PRICE_PENDING: (d, t) => {
    const items = Array.isArray(d.items) ? (d.items as { version?: { language?: string; stamp?: { type?: string } | null } }[]) : [];
    const v = items.find((i) => i.version && (i.version.language !== 'en' || i.version.stamp))?.version;
    if (!v?.language) return null;
    const langKey = `version.language.${v.language}`;
    if (!t.has(langKey)) return null;
    const lang = t(langKey);
    const stampKey = v.stamp?.type ? `versionDetail.long.${v.stamp.type}` : null;
    if (stampKey && !t.has(stampKey)) return null;
    return { version: stampKey ? `${lang} · ${t(stampKey)}` : lang };
  },

  GRADED_ESTIMATE_SLAB_PUBLISHED: (d) => {
    const count = d.publishedSlabCount;
    const grade = typeof d.gradeKey === 'string' ? gradeLabelFromKey(d.gradeKey) : null;
    if (typeof count !== 'number' || !Number.isFinite(count) || !grade) return null;
    return { count, grade };
  },

  /**
   * `409 CONFLICT` de los verbos que transicionan una solicitud de buylist (contrato **§M5-T**):
   * el servidor rechaza escribir sobre una fila **terminal o cerrada** y manda
   * `details: { status, closedAt }` — los **dos** términos, porque pueden discrepar (una fila con
   * `closedAt` sellado y `status` NO terminal es justo el caso que motivó la invariante).
   *
   * Sin esto el operador leía solo *«Hubo un conflicto con el estado actual»*: en una cola de
   * back-office un genérico se lee como *«la app falló»* y se reintenta. El copy enriquecido dice
   * **en qué estado quedó** la solicitud y, cuando el servidor manda `closedAt`, que **ya cerró**.
   *
   * ⚠️ El rótulo del estado sale del MISMO mapa que pinta el badge (`status-map`), no de una tabla
   * nueva ni de un literal: DESIGN_SYSTEM §9.2 prohíbe pintar el enum crudo, y una segunda tabla
   * sería otra copia del vocabulario de estado que §M5-T/criterio 129 vinieron a borrar. Si el
   * valor no tiene rótulo —enum desconocido, o un `409` de otra superficie cuyo `details.status` no
   * es un estado de solicitud— se devuelve `null` y se usa el copy base: **no se inventa nada**.
   * ⚠️ Solo el ESTADO. Ni la marca de tiempo, ni montos, ni identidades: el mensaje explica qué
   * pasó, no vuelca la fila (regla de PII/cifras internas de `PROJECT.md`, toda superficie).
   */
  CONFLICT: (d, t) => {
    if (typeof d.status !== 'string' || d.status === '') return null;
    const labelKey = getBadgeSpec('sellRequest', d.status).i18nKey;
    if (!t.has(labelKey)) return null;
    return {
      status: t(labelKey),
      // `closedAt` es OPCIONAL en la práctica (§4.18f lo declara aditivo ahí): su ausencia no
      // degrada el mensaje, solo le quita la frase de «ya cerró».
      closed: typeof d.closedAt === 'string' && d.closedAt !== '' ? 'yes' : 'no',
    };
  },

  /**
   * `422 BUYLIST_LIMIT_EXCEEDED` del **tope mensual** (contrato §M5-A · `details: { scope,
   * capCents, wouldBeCents }`). DESIGN_SYSTEM **§26.5**: las cifras se le dan **al operador** y
   * **solo sobre los topes de COMPRA** — le dicen cuánto sobra, que es la cota de la decisión que
   * está tomando.
   *
   * ⛔ **Jamás el umbral de INE** (`thresholdCents`): ése es un dato de cumplimiento **sobre un
   * tercero** que no mueve ninguna de sus dos palancas (§26.6, prohibición 2). Por eso esta entrada
   * lee `capCents`/`wouldBeCents` **y nada más**; y por eso la variante con cifras existe solo del
   * lado del operador — la clave `error.BUYLIST_LIMIT_EXCEEDED_WITH_DETAILS` **no está en el
   * catálogo**, así que el vendedor cae a su base aunque su `details` traiga los montos.
   *
   * Si falta cualquiera de los dos montos se devuelve `null` y se pinta la base: nunca un
   * `MX$ undefined` (§26.5).
   */
  /**
   * `422 ITEMS_NOT_DECIDED` del pago SPEI (contrato §M5-V · `details: { sellRequestId,
   * pendingDecisionItemIds }`). DESIGN_SYSTEM **§27.1.2**, que es normativa y delicada:
   * ```
   * count = details.pendingDecisionItemIds.length   ← la lista QUE MANDÓ EL SERVIDOR, en ESTE error
   * ```
   * - Se pinta la variante con cifra **⇔ el array existe y NO está vacío**; en cualquier otro caso
   *   (ausente, no-array, vacío) se devuelve `null` y se pinta la base — jamás `{count}` crudo.
   * - ⛔ **No se cuentan filas de la tabla para obtener el número** (§M5-V.5). *Contar la longitud
   *   de una lista que mandó el servidor no es derivar la regla: es leer su respuesta.*
   * - ⛔ **Y no se usa `pendingDecisionItemCount` del DTO**, aunque la pantalla lo tenga a mano:
   *   ese número es de **otro instante** y puede estar rancio respecto del `422` recién recibido
   *   (§27.1.2). **El error trae su propia cuenta; el DTO alimenta el aviso preventivo.**
   */
  /**
   * `410 DISPUTES_DISCONTINUED` (contrato v1.82 §PNL.1 · `details: { supportContact }`): un frontend
   * viejo en caché que aún llame `POST /disputes`. DESIGN_SYSTEM §60.1 c: el copy nombra el buzón
   * que manda el servidor; sin él, la base (sin correo) — ⛔ nunca el valor fijo.
   */
  DISPUTES_DISCONTINUED: (d) => {
    const contact = typeof d.supportContact === 'string' ? d.supportContact.trim() : '';
    return contact ? { contact } : null;
  },

  ITEMS_NOT_DECIDED: (d) => {
    const ids = d.pendingDecisionItemIds;
    if (!Array.isArray(ids) || ids.length === 0) return null;
    return { count: ids.length };
  },

  /**
   * `409 INVALID_TRANSITION` de los verbos de §M5-S (`POST /admin/buylist/:id/receive|verify`,
   * contrato v1.68 · `details: { verb, from, allowedFrom, idempotentOn }`). **Cero escritura**: el
   * servidor exige el PASO correcto, no solo «fila viva».
   *
   * ⚠️ Vivía resuelto DENTRO de `M5View` (`invalidTransitionMessage`), que es justo lo que §26
   * vino a borrar: copy de error resuelto a mano en una vista es copy que nadie compara con nada y
   * que la pantalla siguiente vuelve a escribir distinto (SB-D5/I3 del techlead). Aquí se resuelve
   * como todos los demás: `error.INVALID_TRANSITION[_WITH_DETAILS]` del catálogo.
   *
   * Los rótulos de estado salen del MISMO mapa que pinta el badge (`status-map`), nunca el enum
   * crudo (DESIGN_SYSTEM §9.2); el verbo, de `error.INVALID_TRANSITION_VERB.<verb>`. Si falta
   * cualquiera de las piezas —verbo desconocido, estado sin rótulo, `allowedFrom` vacío— se
   * devuelve `null` y se pinta la base: **no se inventa un estado ni un verbo**.
   */
  INVALID_TRANSITION: (d, t) => {
    // v1.82 (§PNL.4): + `rejectItems` (`POST /admin/buylist/:id/reject-items`).
    const verb = d.verb === 'receive' || d.verb === 'verify' || d.verb === 'rejectItems' ? d.verb : null;
    const label = (status: unknown): string | null => {
      if (typeof status !== 'string' || status === '') return null;
      const key = getBadgeSpec('sellRequest', status).i18nKey;
      return t.has(key) ? t(key) : null;
    };
    const from = label(d.from);
    const allowed = Array.isArray(d.allowedFrom) ? d.allowedFrom.map(label) : [];
    if (!verb || !from || allowed.length === 0 || allowed.some((l) => l === null)) return null;
    return {
      verb: t(`error.INVALID_TRANSITION_VERB.${verb}`),
      from,
      allowedFrom: allowed.join(t('error.INVALID_TRANSITION_ALLOWED_FROM_JOIN')),
    };
  },

  /**
   * `422 LOCATION_NOT_AVAILABLE` (contrato §M4-VAULT.5 para el `confirm` de colocación; y las
   * guardas de `POST /admin/inventory/items/:id/move` en `item-location.rules.ts ·
   * assertMoveDestination`). El motivo viaja en `details.reason`; el copy `_WITH_DETAILS` lo nombra
   * con un `select` ICU (`not_platform_stock`, `not_customer_custody`, `not_customer_drawer`,
   * `inactive`, `not_found`, `location_required`).
   *
   * QA (2026-09-29, sobre `4ca6c45`): el detalle de M1 pintaba «Location not available:
   * not_platform_stock» — el inglés del servidor. Un `reason` desconocido (o ausente) devuelve
   * `null` ⇒ base traducida: el `select` no recibe un valor que no tenga rama y no se inventa un
   * motivo. Los seis `reason` son los de `LocationNotAvailableDetails` (contrato v1.79.6, que añade
   * `not_platform_stock` para el `move`).
   */
  LOCATION_NOT_AVAILABLE: (d) => {
    const reason = d.reason;
    return typeof reason === 'string' && LOCATION_NOT_AVAILABLE_REASONS.includes(reason)
      ? { reason }
      : null;
  },

  BUYLIST_LIMIT_EXCEEDED: (d, _t, locale) => {
    const cap = d.capCents;
    const wouldBe = d.wouldBeCents;
    if (typeof cap !== 'number' || !Number.isFinite(cap)) return null;
    if (typeof wouldBe !== 'number' || !Number.isFinite(wouldBe)) return null;
    return {
      capAmount: formatMoneyCents(cap, locale),
      wouldBeAmount: formatMoneyCents(wouldBe, locale),
    };
  },

  /**
   * `429 TOO_MANY_PASSWORD_ATTEMPTS` (v1.80, C7): `details.retryAfterSeconds` ⇒ minutos redondeados
   * hacia arriba (fórmula del contrato en `retryAfterMinutes`). Lo usa el cambio de contraseña; el
   * login tiene su propio copy con enlace a restablecer (`auth.login.rateLimited*`).
   */
  TOO_MANY_PASSWORD_ATTEMPTS: (d) => {
    const minutes = retryAfterMinutes(d);
    return minutes === null ? null : { minutes };
  },
};

/**
 * Traduce errorCode del contrato a copy localizado (DESIGN_SYSTEM §8.1 · §26).
 *
 * ⚠️ **Llavea por `code` + DESTINATARIO, no por `code` a secas** — y ése es el arreglo de §26: un
 * mismo código puede llegarle al **vendedor** y al **operador**, que no son la misma persona ni
 * tienen las mismas palancas. El orden de resolución es normativo (§26.5): **primero a quién le
 * hablas, después con cuánto detalle**.
 *
 * @param surfaceAudience Quién LEE esta pantalla. Las superficies de back-office declaran
 * `'operator'`; sin él, un `422` de `POST …/offer` le diría al operador que suba **su** INE. No es
 * opcional por gusto: hay un candado (`error-audience.test.ts`) que exige que **toda** pantalla de
 * `(admin)` lo declare, porque hoy nada falla si se omite — que es justo por lo que se omitió.
 */
export function useErrorMessage(surfaceAudience?: ErrorAudience) {
  const t = useTranslations();
  const locale = useLocale() as AppLocale;
  return (error: unknown): string => {
    const apiError = error instanceof ApiClientError ? error : null;
    const code = apiError?.code ?? 'INTERNAL';
    const audience = resolveErrorAudience(code, apiError?.details, surfaceAudience);
    // §MESA-ALZA-TOTAL: oferta/autorización con INE RECHAZADA (`details.reason`). Solo lo lee el operador, así que vive en
    // `admin` y no en `error` (que viaja con la portada).
    if (code === 'INE_REQUIRED' && audience === 'operator' && apiError?.details?.reason === 'rejected') {
      const key = 'admin.m5.flow.f2.increase.offerIneRejected';
      if (t.has(key)) return t(key);
    }
    const detailed = apiError?.details
      ? DETAILED_ERRORS[code]?.(apiError.details, t, locale)
      : null;
    // `error.<CODE>_OPERATOR[_WITH_DETAILS]` antes que `error.<CODE>[_WITH_DETAILS]`: la variante
    // del destinatario gana, y dentro de cada destinatario gana la que lleva las cifras.
    for (const key of errorMessageKeys(code, audience)) {
      const detailedKey = `${key}_WITH_DETAILS`;
      if (detailed && t.has(detailedKey)) return t(detailedKey, detailed);
      if (t.has(key)) return t(key);
    }
    // §PISO-COSTO F0b: copy de los 422 de costo (viven en `admin`, no en `error`, que viaja con la portada).
    if (t.has(`admin.costCapture.errors.${code}`)) return t(`admin.costCapture.errors.${code}`);
    // ⚠️ Último recurso, y para los códigos de §26 es **inalcanzable por construcción** (todos
    // tienen base en los dos catálogos, y el candado lo verifica): el inglés del servidor está
    // escrito para un desarrollador, no para quien decide una compra.
    if (apiError?.message) return apiError.message;
    return t('common.errorGeneric');
  };
}

export function QueryState({ isLoading, isError, error, onRetry, errorTitle, loading, children }: QueryStateProps) {
  const t = useTranslations('common');
  const getMessage = useErrorMessage();

  if (isLoading) return <>{loading ?? <p className="text-sm text-muted">{t('loading')}</p>}</>;
  if (isError) {
    return (
      <Banner
        variant="danger"
        role="alert"
        title={errorTitle ?? t('errorTitle')}
        action={
          onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              {t('retry')}
            </Button>
          )
        }
      >
        {getMessage(error)}
      </Banner>
    );
  }
  return <>{children}</>;
}
