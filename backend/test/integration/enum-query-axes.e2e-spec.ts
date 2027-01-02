/**
 * enum-query-axes.e2e-spec.ts — ⭐⭐ **`C-EQ-1`: la ÚNICA autoridad sobre si un eje de query cumple
 * §0-Q hoy.** (API_CONTRACT §0-Q punto 4 · ARCHITECTURE §4.37.1-a, NORMATIVO. Dueño: backend.)
 *
 * ### Por qué existe, dicho con el dato y no con la intención
 * La v1.72 de §0-Q llevaba un **censo de estado** dentro del contrato, rotulado *«se actualiza cuando
 * cambie»*. **Caducó dos veces en tres días**, y la segunda caducidad **costó trabajo real**: una
 * ficha de deuda citó el censo como autoridad para **no mirar** el catálogo, que era el sitio roto.
 * A la pregunta *«¿qué lo mantenía al día?»* la respuesta medida es **nada**: tres pases con doble
 * veredicto APROBADO pasaron por encima sin actualizarlo, porque **nada fallaba cuando se
 * desactualizaba**. El arquitecto retiró el censo del contrato en v1.73 — *un censo de estado dentro
 * de un documento normativo no envejece como una nota: envejece **con autoridad**, y entonces la
 * afirmación caducada **gana** contra el código que la contradice*.
 *
 * **Este fichero es el «algo que falla».** *«¿cumple `GET /x?y=` con §0-Q?»* se contesta **corriendo
 * esta suite**. Quien lo conteste citando `API_CONTRACT.md` está contestando una pregunta de estado
 * con una fuente de decisión — el error exacto que la v1.73 vino a cerrar.
 *
 * ### Dos obligaciones. La segunda es la que cierra la clase.
 *
 * 1. **CONFORMIDAD** — ejercita **por HTTP** cada fila del registro de §0-Q punto 4: las tres
 *    conductas del punto 1 (ausente/vacío/`' '` ⇒ `200` sin filtrar · token ⇒ filtra · basura ⇒
 *    `400`), la forma del punto 2 (`field` obligatorio, `allowed` = el dominio **declarado**, `400` y
 *    **no `422`**, `value` **solo** donde el punto 2 lo declara) y la **cota del eco**.
 *    **Tabla-dirigida a propósito:** una fila de datos por eje, no un `describe` escrito a mano — *si
 *    añadir un eje cuesta escribir un bloque nuevo, el eje número treinta y tres no se añade*.
 *
 *    ⭐⭐ **`QA-M3` (2026-09-13) — la propiedad «FILTRA» no comprobaba que filtrara.** Se titulaba
 *    *«un token del dominio FILTRA (u ordena)»* y su cuerpo entero era
 *    `expect(res.status).toBe(200)`. QA dejó `parseEnumFilter` **validando** y **tirando el valor**
 *    en `inventory.controller.ts:204`: `C-EQ-1` **3/3 VERDE** y la suite backend entera verde
 *    —integración 39/39 · 776, unitarias 293/293 · 4830—, *sin un solo test que mordiera*. Y lo
 *    delicado es dónde vivía: §4.37.1-a declara este fichero **NORMATIVO** y «la ÚNICA autoridad»,
 *    o sea **la caducidad-con-autoridad que este pase vino a matar, reintroducida en el candado**.
 *    Ahora cada fila mide **el resultado**: hay datos que filtrar · el token lo **cambia** · y el
 *    token **discrimina** de un segundo token. Con fixture propio (`sembrarFixture`) para los ocho
 *    ejes que no tenían datos con qué demostrarlo.
 *
 * 2. ⭐ **DESCUBRIMIENTO** — falla ante el eje que **nadie registró**. *Una suite no puede fallar por
 *    un parámetro que nunca le contaron.* `?context=`, `?reason=` y `?axis=` no se saltaron por
 *    descuido en `P-84`/`P-89`: **no estaban en el censo**, y un censo escrito a mano no puede
 *    enterarse de lo que nadie le contó. Aquí el inventario **se lee del código**
 *    (`helpers/query-axis-census.ts`, **sobre código y no texto**) y se cruza contra listas explícitas.
 *
 * ### ⚠️ CUATRO listas, no dos — y es una desviación CONSCIENTE de la especificación, con su motivo
 * §4.37.1-a pide cruzar contra **dos** listas: (a) los ejes del registro y (b) los que no son de
 * dominio cerrado. La (b) está **partida en dos** desde `QA-M4` (por nombre lo que es transversal
 * por la FORMA del valor; por `MÉTODO /ruta::param` lo que es una **medición de esa ruta**) — ver
 * `NO_ENUM_TRANSVERSAL` / `NO_ENUM_POR_RUTA`, con el defecto medido al lado. Al correr el descubrimiento por primera vez (2026-09-13, **176** `@Query` en
 * código) apareció lo que ninguna de las dos listas admite sin mentir: **22 ejes de dominio cerrado
 * medido que el registro de §0-Q no contiene** (la bóveda, `?kind=`, `?scope=`, `?report=`,
 * `?range=`, ocho `?sort=`…). Meterlos en (b) sería **declarar falso** que su dominio es abierto —
 * y enterrar justo lo que el descubrimiento acaba de encontrar. Dejarlos fuera de las dos sería
 * **rojo permanente** por algo que este pase no puede decidir (la clase la decide el arquitecto,
 * regla 9) ni arreglar (son de otros work streams).
 *
 * Por eso hay una tercera: **`SIN_CLASE_DECLARADA`**, con la conducta de HOY **medida** al lado y su
 * dueño. No es un censo de estado escondido: es una **cola de enrutamiento**, y está **fijada
 * exactamente** (`toEqual`), así que **no puede crecer en silencio** — un eje nuevo no se cuela en
 * ella, hay que escribirlo a mano y justificarlo. La propiedad que importa se conserva entera: **un
 * `@Query` que no esté en NINGUNA de las tres ⇒ ROJO.**
 *
 * ### El canario, con sus dos mitades (`test/enum-query-census-canary.spec.ts`)
 * Un candado sin canario es una esperanza. El de aquí demuestra las dos cosas que hay que demostrar:
 * que **muerde** (un `@Query` nuevo sin clase ⇒ rojo) y que **no es ciego** (si el escáner dejara de
 * mirar código —p. ej. mirando texto, o perdiendo la resolución de ruta— seguiría VERDE, que es el
 * fallo silencioso: *un candado roto al revés no se nota nunca*).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AccessoryCategory,
  AcquisitionType,
  CardShowDay,
  CardShowGame,
  CardShowLeadType,
  DiscountCodeStatus,
  DisputeStatus,
  CardLanguage,
  Finish,
  InventoryStatus,
  KycStatus,
  ManualRefundStatus,
  OrderFailureReason,
  OrderFulfillment,
  PaymentMethodKind,
  OrderStatus,
  FulfillmentMode,
  PaymentRefundKind,
  PaymentRefundStatus,
  ReplacementCaseSource,
  Role,
  OwnerType,
  PendingPriceContext,
  PendingPriceReason,
  PriceAxis,
  PriceReviewStatus,
  ProductType,
  SealedCondition,
  SealedGroupKind,
  SealedSubtype,
  SellRequestStatus,
  ShipmentLabelSource,
  ShipmentStatus,
  SpendAlertKind,
  SpendAlertSeverity,
  UserStatus,
  VaultZone,
} from '@prisma/client';
import { currentPrivacyVersion } from '../../src/modules/card-show/privacy-version';
import { E2EHarness } from './helpers/e2e-app';
import { ShipPrepDb } from './helpers/ship-prep-db';
import { REPLACEMENT_CASE_STATE_VALUES } from '../../src/modules/vault/replacement-case.service';
import { SHRINKAGE_REASON_VALUES } from '../../src/modules/admin/admin.controller';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { censusQueryAxes } from '../helpers/query-axis-census';
import {
  huerfanos,
  NO_ENUM_POR_RUTA,
  NO_ENUM_TRANSVERSAL,
  QUERY_SIN_NOMBRE,
  SIN_CLASE_DECLARADA,
} from '../helpers/query-axis-cross';
import * as ExcelJS from 'exceljs';
import { DASH_COMPARE_VALUES, DASH_GROUP_BY_VALUES } from '../../src/modules/admin/reports-dashboard/dashboard-period';
import { DASH_LINE_VALUES } from '../../src/modules/admin/reports-dashboard/dashboard-common';
import { EXPORT_REPORT_VALUES } from '../../src/modules/admin/reports-dashboard/dashboard-export.service';
import { DASH_ORIGINS } from '../../src/modules/marketing/marketing-dashboard.service';
import { ACCEPTED_RAW_CONDITIONS } from '../../src/common/business-rules';
import { BOUNTY_STATE_VALUES } from '../../src/modules/pricing/bounty-state';
import { ADMIN_BOUNTY_SORT_VALUES } from '../../src/modules/pricing/admin-bounties.service';
import { PENDING_PUBLISH_MISSING_VALUES } from '../../src/modules/inventory/inventory.controller';
import { REFUND_REVIEW_FILTER_VALUES } from '../../src/modules/orders/admin-orders.controller';
// ⭐ `EQ-D2` — dominio del eje `?state=` de `GET /admin/inventory/sealed-price-status` (M11 §10, clase L).
import { SEALED_PRICE_STATE_VALUES } from '../../src/modules/inventory/sealed-product.service';
// 💰 v1.83 (§M11-SP.5) — dominio de `?scope=` de `GET /admin/inventory/sealed-price-sheet` (clase L).
import { SEALED_PRICE_SHEET_SCOPE_VALUES } from '../../src/modules/inventory/sealed-price.service';
import { PRICING_BRACKETS_AXIS_VALUES } from '../../src/modules/admin/admin.controller';
import { VAULT_SEALED_SORT_VALUES } from '../../src/modules/vault/vault.service';
// ⭐ `EQ-D1` — dominios de los ejes migrados en este pase (kind/scope/sort de catálogo).
import { SHIPMENT_ALERT_FILTER_VALUES, SHIPMENT_KIND_VALUES, SHIPMENT_VIEW_FILTER_VALUES } from '../../src/modules/shipments/shipments.service';
// ⭐ §M4-PREP (v1.78) — dominio de `?destination=` de «Pedidos a preparar».
import { PREPARATION_DESTINATION_VALUES } from '../../src/modules/shipments/shipments.service';
import { USER_AUDIT_SCOPE_VALUES } from '../../src/modules/audit/audit.service';
import { SEALED_LIST_SORT_VALUES } from '../../src/modules/catalog/sealed-catalog.service';
import { CATALOG_CARDS_SORT_VALUES } from '../../src/modules/catalog/catalog.service';
// ⭐ `EQ-D1` lote 2 — dominios de los ejes de ORDEN/RANGO sin dinero migrados en este pase.
import { MASTER_SET_SORT_VALUES } from '../../src/modules/inventory/master-set.service';
import { ADMIN_VAULTS_SORT_VALUES } from '../../src/modules/vault/admin-vaults.service';
import { PORTFOLIO_HISTORY_RANGE_VALUES } from '../../src/modules/vault/vault.service';
// 💰 D2g (§19.32.1) — los ejes L de `GET /admin/spend-alerts`.
import { SPEND_ALERT_MUTED_FILTER_VALUES, SPEND_ALERT_UNSEEN_FILTER_VALUES } from '../../src/modules/spend-alerts/spend-alerts-panel.service';
// 💰 v1.110⟨descuentos⟩ (§DSC.7) — el `?state=` L de `GET /admin/discount-codes`.
import { DISCOUNT_CODE_STATE_FILTER_VALUES } from '../../src/modules/discounts/discount-admin-view';
// 💰 §AN (API_CONTRACT §15.2) — los ejes L de la analítica de ventas.
import { SERIES_GROUP_BY_VALUES, SERIES_LINE_VALUES } from '../../src/modules/admin/reports-finance.service';
import { HEADLINE_AREAS } from '../../src/modules/admin/reports-a/headline';
import { BUYLIST_SERIES_GROUP_BY_VALUES } from '../../src/modules/admin/reports-a/reports-a.controller';
import { PERIOD_KIND_VALUES, SALES_GROUP_BY_VALUES, SALES_PRESET_VALUES, SALES_TOP_SORT_VALUES } from '../../src/modules/sales-analytics/sales-period';
import { INVENTARIO_ORDENES, INVENTARIO_SIN_COSTO, INVENTARIO_TIPOS } from '../../src/modules/lectura/lectura-inventario';
// 💰 v1.86.5⟨accesorios⟩ (§AC.11): dominio L `true | false` de `?active=`/`?soldOut=` del panel de accesorios.
import { ACCESSORY_BOOLEAN_FILTER_VALUES } from '../../src/modules/accessories/accessory-input';
// 💰 rev v1.87⟨wishlist⟩ (§WSH.8): `?sort=`/`?dir=` de la lista de compra del dueño (y su CSV).
import { DEMAND_DIRS, DEMAND_LIMIT_VALUES, DEMAND_SORTS } from '../../src/modules/demand/demand.constants';
import { WISHLIST_DEMAND_DIRS, WISHLIST_DEMAND_SORTS } from '../../src/modules/wishlist/wishlist-demand.service';
// ⭐ C-EQ-1 v1.93⟨cardshow⟩ (§CARDSHOW.15) — dominios R de los estados del panel (enum MENOS `pending`).
import { CONTACT_SORT_VALUES } from '../../src/modules/card-show/eventos/card-show-contacts.dto';
import { ATTENDEE_ARRIVED, ATTENDEE_KINDS, ATTENDEE_ORIGINS, ATTENDEE_TIERS } from '../../src/modules/card-show/eventos/card-show-sales.service';
import Redis from 'ioredis';
import { CONTACT_TYPES, EXPORT_PURPOSES, FOLLOW_UP_FILTER_VALUES, KIND_FILTER_VALUES, NOTICES_FILTER_VALUES } from '../../src/modules/card-show/eventos/card-show-events.constants';
import { FORM_PURPOSES, MOSTRADOR_CONFIG_KEY } from '../../src/modules/card-show/card-show.constants';
// ⭐ C-EQ-1 v1.104⟨ceq1-mkt⟩ (§0-Q punto 6-bis, nota `CEQ-MKT-1`) — los dos SELECTOR del Panel de Marketing.
import { COST_FLOOR_KIND_FILTERS, COST_FLOOR_STATUS_FILTERS } from '../../src/modules/pricing/cost-floor.controller';
import { SPEI_EXCESS_REASONS, SPEI_EXCESS_STATUS_FILTERS } from '../../src/modules/payments/spei/spei-excess.constants';
import { MARKETING_EXPORT_FORMATS, MARKETING_SCREENS, marketingPeriodOptions } from '../../src/modules/marketing/marketing-period';

type ErrorBody = { error: { code: string; message: string; details: Record<string, unknown> } };

const SRC = join(__dirname, '..', '..', 'src');
const CONTRACT = join(__dirname, '..', '..', '..', 'docs', 'archive', 'API_CONTRACT.md');
const SCHEMA = join(__dirname, '..', '..', 'prisma', 'schema.prisma');

/** Una fila del registro de §0-Q punto 4, con lo que hace falta para ejercitarla por HTTP. */
interface AxisRow {
  /** Llave del cruce con el censo de código: `MÉTODO /ruta` tal como la resuelve el escáner. */
  readonly route: string;
  /** Nombre del query param **tal como lo manda el cliente**. */
  readonly param: string;
  /** Verbo HTTP con que se ejercita la fila (default `GET`; `DELETE` en el SELECTOR de borrado de estimados PSA). */
  readonly method?: 'GET' | 'DELETE';
  /** Re-siembra el estado ANTES de cada petición (una fila destructiva tiene que ser estable entre llamadas idénticas). */
  readonly prepare?: (h: E2EHarness, ctx: Ctx) => Promise<void>;
  /** Lo que un eje hace fuera del cuerpo (p. ej. la bitácora), sumado a la respuesta para poder medirlo. */
  readonly observa?: (h: E2EHarness, res: ApiRes) => Promise<ApiRes>;
  /** `details.field` esperado. Por defecto `param` (⚠️ `zone`, no `location.zone` — §0-Q punto 2). */
  readonly field?: string;
  /**
   * Clase declarada (§0-Q punto 3 / §4.37). `ORDEN` = §0-Q punto 6 (no es filtro, es orden). `SELECTOR` = §0-Q punto
   * 6-bis (v1.104): elige QUÉ recurso se produce, sin «sin filtrar» ni default ⇒ ausente/vacío/`%20` ⇒ `400 {field,
   * allowed}`, y `filtra` se mide como «`valid` y `alterno` dan `200` con huellas distintas» (no hay base). Su dominio
   * de tokens sigue siendo E/R/L (los dos de hoy, L).
   */
  readonly clazz: 'E' | 'R' | 'L' | 'ORDEN' | 'SELECTOR';
  /** El dominio DECLARADO: derivado del enum (E/R) o el literal junto al call-site (L/ORDEN). */
  readonly allowed: readonly string[];
  /**
   * ⭐ Un token legítimo del dominio **que CAMBIA el resultado** respecto de no filtrar.
   *
   * ⚠️ No vale cualquier token del dominio, y la diferencia es el agujero que `QA-M3` midió: hasta
   * hoy la propiedad `filtra` solo miraba el **código de estado**, así que un `valid` que devolviera
   * *exactamente la lista entera* pasaba igual. Se eligen **con el conteo del fixture delante**
   * (`fixture-conteos`, abajo): `?status=settled` daba `1` de `1` — verde con y sin filtro.
   */
  readonly valid: string;
  /**
   * ⭐ Un SEGUNDO token del dominio cuyo resultado **difiere del de `valid`**. Es lo que distingue
   * *«filtra por el valor que le mandé»* de *«devuelve vacío ante cualquier token»* — la mutación
   * hermana de `QA-M3`, que un `valid ≠ sin filtrar` por sí solo NO atrapa.
   *
   * Obligatorio siempre que el dominio declarado tenga **≥2** tokens; lo vigila un test propio, no
   * este comentario. Se omite **solo** cuando `allowed.length === 1` (hoy: `?condition=` de
   * `/catalog/cards`, cuyo dominio es `['NM']` por política — `business-rules.ts:44`).
   */
  readonly alterno?: string;
  /**
   * Cómo se OBSERVA el resultado de este endpoint. Por defecto, una lista paginada
   * (`{ total, data }`). Los dos que no lo son lo declaran: el XLSX (bytes) y
   * `/admin/reports/pricing-brackets` (dos arrays hermanos, sin `data`).
   */
  readonly obs?: Obs;
  /** Querystring obligatoria del endpoint (p. ej. `setId=…`), sin el `?`. */
  readonly extra?: (ctx: Ctx) => string;
  /**
   * Ruta REAL a golpear cuando `route` lleva parámetros de ruta (`:userId`). `route` no se toca:
   * es la llave del cruce con el censo de código y tiene que seguir siendo la del escáner.
   */
  readonly path?: (ctx: Ctx) => string;
  /** `marketing` = token opaco `marketing-reader` (Bearer), el ÚNICO que abre `GET /admin/marketing/aggregates` (D-MKT-AUTZ). */
  readonly auth: 'admin' | 'public' | 'customer' | 'marketing' | 'mostrador' | 'lectura';
  /**
   * ⭐ **¿Esta fila TRANSCRIBE §0-Q punto 4, o solo mide una conducta que ya conforma?**
   *
   * `'transcrita'` (default) = el registro de §0-Q punto 4 contiene la fila, con su clase decidida
   * por el arquitecto. `'PENDIENTE-ARQUITECTO'` = la **conducta** ya cumple §0-Q (medida aquí, por
   * HTTP) pero **la fila del contrato todavía no existe**: escribirla es cambiar §0-Q y eso es del
   * arquitecto (regla 9).
   *
   * ⚠️ Existe para que este registro **no mienta sobre lo que es**. Meter una fila sin decirlo
   * convertiría una transcripción de decisiones en un censo de estado — que es exactamente lo que la
   * v1.73 retiró del contrato y lo que este fichero existe para no repetir.
   */
  readonly filaEn0Q?: 'transcrita' | 'PENDIENTE-ARQUITECTO';
  /**
   * §0-Q punto 2: `details.value` es **CONDICIONAL**. ✅ obligatorio en los seis ejes de dominio
   * cerrado de los DOS catálogos públicos (ya estaba publicado antes de que §0-Q existiera);
   * ⛔ prohibido en cualquier otro.
   */
  readonly echoValue: boolean;
  /**
   * Eje **CSV** (§0-Q punto 5): la coma es separador y el espacio a su alrededor es **sintaxis de
   * lista**, no parte del token ⇒ `?x=%20tok` **filtra**. En un eje escalar, `' tok'` es `400`.
   */
  readonly csv?: boolean;
  /**
   * ⭐ **Excepciones MEDIDAS, por PROPIEDAD y no por fila** — con su motivo y su conducta de HOY.
   *
   * Se hace así y no con un `diferida` de fila entera porque un eje que cumple cinco de siete
   * propiedades **tiene que seguir midiéndose en las cinco**: apagar la fila completa por una
   * excepción convierte un hueco conocido en cinco huecos invisibles. Cada excepción trae una
   * aserción `hoy` que **fija la conducta actual**, así que el día que alguien la cierre esto se
   * pone rojo y tiene que venir aquí a moverla — ⛔ el cambio no puede ser silencioso.
   */
  readonly excepciones?: {
    readonly [K in Propiedad]?: {
      readonly motivo: string;
      readonly hoy: (res: ApiRes, extra: Extra) => void;
    };
  };
}

type Propiedad = 'vacio' | 'espacios' | 'filtra' | 'error' | 'value' | 'sinNormalizar' | 'cota';
type ApiRes = { status: number; body: ErrorBody; text: string };

/**
 * ⭐ **La observación del resultado — lo que convierte `filtra` en una medición y no en un `200`.**
 *
 * `huella` es el **conteo más el contenido** de lo devuelto. El conteo solo no basta: medido el
 * 2026-09-13 sobre el fixture, `/admin/pricing/pending?reason=no_market` y `?reason=premium_at_floor`
 * devuelven **una fila cada uno** — un eje que filtrara «bien de menos» (siempre la primera fila)
 * daría el mismo `1` en los dos. Con el cuerpo dentro, se distinguen.
 *
 * ⚠️ La huella tiene que ser **estable entre dos llamadas idénticas** o la suite se vuelve
 * intermitente.
 *
 * ⭐⭐ **`R3` — aquí decía «Medido antes de escribir esto, N=2 por eje sobre las 26 filas: estable en
 * todas», y la frase se volvió FALSA sin que nadie la tocara.** Esa medición se hizo sobre las 26
 * filas de la fase 1; luego entraron las **seis de la bóveda** y la frase pasó a cubrirlas **sin
 * haberlas medido**. Es la clase que `ARCHITECTURE §4.37.1-a` declara mortal —una afirmación de
 * estado que envejece con autoridad— **dentro del fichero que se declara NORMATIVO**, y es la tercera
 * vez en este mismo fichero (`QA-M3` la primera, `C2` la segunda).
 *
 * **La cura no es corregir el número: es que deje de ser prosa.** La estabilidad la comprueba ahora
 * un test, `huella ESTABLE entre dos llamadas idénticas`, **sobre las filas que haya** — así una fila
 * nueva se mide sola y ninguna frase puede volver a cubrir lo que nadie miró. Si algún día un
 * endpoint mete un `now()` en su DTO, ese test lo dice y la fila declara su propia `huella`; no se
 * afloja la propiedad para todos.
 */
interface Obs {
  /** Huella observable de la respuesta: dos resultados distintos ⇒ huellas distintas. */
  readonly huella: (res: ApiRes) => string;
  /** ¿El resultado SIN filtrar trae algo? Con cero filas, «filtra» NO es observable aquí. */
  readonly hayDatos: (res: ApiRes) => boolean;
  /**
   * ⭐⭐ **Distancia entre dos huellas, y el SUELO DE RUIDO del instrumento.**
   *
   * ### De dónde sale: el candado de estabilidad cazó un defecto MÍO
   * La fila del XLSX observaba `bytes=<longitud>` y `filtra` exigía solo `!==`. **El XLSX no es
   * estable byte a byte**: medido N=40 repartidas en ~80 s sobre la MISMA consulta, la longitud toma
   * **12 valores distintos con un spread de 18 bytes** (`exceljs` escribe la fecha de creación dentro
   * del ZIP, y el DEFLATE de esa cadena cambia de tamaño). Consecuencia doble, y la segunda es la
   * grave:
   *
   *  1. la prueba de estabilidad salía **intermitente** (7254 vs 7250, cazado en una corrida);
   *  2. ⛔ **`filtra` podía pasar por RUIDO**: dos respuestas idénticas en contenido daban longitudes
   *     distintas, así que el `!==` se satisfacía **sin que el filtro hiciera nada** — o sea, en esa
   *     fila `QA-M3` no estaba realmente cerrada. *Un `!==` sobre un instrumento ruidoso no es una
   *     medición.*
   *
   * Por eso la comparación es **distancia contra un umbral medido**, no igualdad: `filtra` exige
   * superar el ruido, y la estabilidad exige quedarse por debajo. Para todo lo demás (JSON) el
   * instrumento es exacto y el umbral es `0`, con lo que se reduce a `!==` / `===`.
   */
  readonly distancia?: (a: string, b: string) => number;
  /** Umbral de ruido MEDIDO del instrumento. Por defecto `0`: la respuesta es byte-determinista. */
  readonly ruido?: number;
}

/** Instrumento exacto (JSON): dos huellas o son la misma o están infinitamente lejos. */
const DISTANCIA_EXACTA = (a: string, b: string): number => (a === b ? 0 : Number.POSITIVE_INFINITY);
const distanciaDe = (obs: Obs) => obs.distancia ?? DISTANCIA_EXACTA;
const ruidoDe = (obs: Obs) => obs.ruido ?? 0;

type Lista = { total?: number; data?: unknown[] };
const filas = (res: ApiRes): number => {
  const b = res.body as unknown as Lista;
  return b?.total ?? b?.data?.length ?? -1;
};
/** El caso normal: lista paginada `{ total, data }` — todas las filas menos las dos de abajo. */
const OBS_LISTA: Obs = {
  huella: (res) => `n=${filas(res)}|${JSON.stringify((res.body as unknown as Lista)?.data ?? null)}`,
  hayDatos: (res) => filas(res) > 0,
};
/** §CARDSHOW-EVENTOS — `GET /admin/card-show/contacts`: `{ total, items }` (ordenado por nombre ⇒ huella estable). */
const OBS_CONTACTS: Obs = {
  huella: (res) => JSON.stringify(((res.body as unknown as { items?: { id: string }[] })?.items ?? []).filter((i) => (i as { name?: string }).name?.startsWith('CEQ1')).map((i) => i.id)),
  hayDatos: (res) => ((res.body as unknown as { items?: unknown[] })?.items?.length ?? 0) > 0,
};
/** §BOUNTY-SUGERENCIAS — `{ generatedAt, …, rows }`: se observan las filas (`generatedAt` cambia en cada llamada). */
const OBS_BOUNTY_SUGGESTIONS: Obs = {
  huella: (res) => JSON.stringify((res.body as unknown as { rows?: unknown[] })?.rows ?? null),
  hayDatos: (res) => ((res.body as unknown as { rows?: unknown[] })?.rows?.length ?? 0) > 0,
};
/** §CARDSHOW-BOLETOS §11 — `…/events/:id/attendees`: `{ total, items }` del evento del fixture (orden por nombre ⇒ huella estable). */
const OBS_ATTENDEES: Obs = {
  huella: (res) => JSON.stringify(((res.body as unknown as { items?: { id: string }[] })?.items ?? []).map((i) => i.id)),
  hayDatos: (res) => ((res.body as unknown as { items?: unknown[] })?.items?.length ?? 0) > 0,
};
const CS_ATT_ROUTE = 'GET /admin/card-show/events/:id/attendees';
const CS_ATT_PATH = () => '/admin/card-show/events/ceq1-cs-att/attendees';
const CS_ATT_CSV_ROUTE = 'GET /admin/card-show/events/:id/attendees/export.csv';
const CS_ATT_CSV_PATH = () => '/admin/card-show/events/ceq1-cs-att/attendees/export.csv';
/** La descarga admite 10 por hora y esta tabla la pide decenas de veces: antes de cada petición se vacía SU cubo (el tope se mide en su propia suite). */
const csAttSinTope = async (h: E2EHarness): Promise<void> => {
  await h.prisma.auditLog.deleteMany({ where: { action: 'card_show.attendees_export', entityId: 'ceq1-cs-att' } });
  const redis = new Redis(process.env.REDIS_URL as string);
  const keys = await redis.keys('*attendees-export*');
  if (keys.length) await redis.del(...keys);
  redis.disconnect();
};
/** Añade a la respuesta la finalidad que quedó en la bitácora de ESA descarga (`csAttSinTope` la vacía antes de cada petición). */
const csAttFinalidad = async (h: E2EHarness, res: ApiRes): Promise<ApiRes> => {
  if (res.status !== 200) return res;
  const log = await h.prisma.auditLog.findFirst({ where: { action: 'card_show.attendees_export', entityId: 'ceq1-cs-att' }, orderBy: { createdAt: 'desc' } });
  return { ...res, text: `${res.text}\nfinalidad:${(log?.after as { purpose?: string } | null)?.purpose ?? 'sin bitácora'}` };
};
/**
 * `GET /admin/inventory/export.xlsx` — el cuerpo es un XLSX binario: se observa su TAMAÑO, **con
 * suelo de ruido**.
 *
 * **Las tres cifras que justifican el 64, medidas el 2026-09-14 sobre BD efímera:**
 *
 * | Qué | Valor |
 * |---|---|
 * | Ruido del instrumento (N=40 de la MISMA consulta, ~80 s) | **18 bytes** (12 valores distintos) |
 * | Señal más PEQUEÑA que `filtra` necesita distinguir (sin filtro 7 391 vs `raw` 7 246) | **145 bytes** |
 * | Señal entre dos tokens (`raw` 7 246 vs `graded` 6 738) | **508 bytes** |
 *
 * `64` deja **3.5×** de holgura sobre el ruido medido y se queda **2.3×** por debajo de la señal más
 * pequeña. Si algún día el fixture encoge hasta que esas dos se crucen, la fila se pondrá roja —
 * y la salida NO será subir el umbral: será sembrar más filas o dejar de observar bytes.
 */
const OBS_XLSX: Obs = {
  huella: (res) => `bytes=${res.text.length}`,
  hayDatos: (res) => res.text.length > 0,
  distancia: (a, b) => Math.abs(Number(a.slice(6)) - Number(b.slice(6))),
  ruido: 64,
};
/** `GET /admin/reports/pricing-brackets` — `{ sale?, buy? }`: el eje decide qué MITAD se emite. */
const OBS_BRACKETS: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => {
    const b = res.body as unknown as { sale?: unknown[]; buy?: unknown[] };
    return (b?.sale?.length ?? 0) + (b?.buy?.length ?? 0) > 0;
  },
};

/**
 * 💰 §AN — `GET /admin/reports/sales`: un INFORME (⛔ sin `data`/`total`). Se observa el cuerpo entero: `preset`/`groupBy`
 * cambian `period`/`rows`, y `topSort` cambia `top.sort` (el eco del orden aplicado es campo del contrato, §15.4) y el orden
 * de las listas. Siempre trae `rows` (también los días en cero) ⇒ `hayDatos` = hay filas. Determinista salvo que la llamada
 * cruce la medianoche de México (el «hoy» del servidor).
 */
const OBS_SALES: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => (((res.body as unknown as { rows?: unknown[] })?.rows?.length) ?? 0) > 0,
};
/** 💰 §REPORTES-CEO F2a — `GET /admin/finance/pnl`: el cuerpo entero (`kind` cambia `previousPeriod`/`previous`/`comparison`). */
const OBS_PNL: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { previous?: unknown })?.previous ?? null) !== null,
};
/** 💰 §LECTURA — `GET /lectura/finanzas`: `{ pnl, fixedCosts }`; `kind` cambia `pnl.previousPeriod`/`previous`/`comparison` (hay datos si el P&L trae periodo anterior). */
const OBS_LEC_FIN: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { pnl?: { previous?: unknown } })?.pnl?.previous ?? null) !== null,
};
/** 💰 §LECTURA — `GET /lectura/mas-vendido`: el cuerpo entero (`preset` cambia `period`; `topSort` cambia `sort` y el orden). Hay datos si el servidor armó el `period`. */
const OBS_TOP: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { period?: unknown })?.period ?? null) !== null,
};
/** 💰 §LECTURA-2 — `GET /lectura/inventario`: filas y conteo (⛔ sin `calculadoEn` ni el eco de `orden`, que cambiarían solos). */
const OBS_INV: Obs = {
  huella: (res) => JSON.stringify([(res.body as unknown as { filas?: unknown }).filas, (res.body as unknown as { totalFilas?: number }).totalFilas]),
  hayDatos: (res) => ((res.body as unknown as { filas?: unknown[] })?.filas?.length ?? 0) > 0,
};
/** 💰 §REPORTES-CEO F2b — `GET /admin/reports/finance/pnl` y `/pnl/series`: el cuerpo entero (`kind`, `groupBy` y `line` lo cambian). */
/** ⭐ §PISO-COSTO F3 — `GET /admin/cost-floor/skus`: la lista mezclada `{items, total}`; se observa QUIÉN sale (kind:id) y el total del filtro, no los campos vivos. */
const OBS_COST_FLOOR: Obs = {
  huella: (res) => {
    const b = res.body as unknown as { items?: { kind: string; id: string }[]; total?: number };
    return `total=${b?.total ?? 'x'}|${(b?.items ?? []).map((i) => `${i.kind}:${i.id}`).join(',')}`;
  },
  hayDatos: (res) => (((res.body as unknown as { items?: unknown[] })?.items?.length) ?? 0) > 0,
};
/** §SPEI-NADA-SALE-SOLO — `GET /admin/spei-excesses`: `{items,total,open}`; se observa QUIÉN sale (ids) y el total del filtro (no el agregado global `open`). */
const OBS_SPEI_EXCESS: Obs = {
  huella: (res) => {
    const b = res.body as unknown as { items?: { id: string }[]; total?: number };
    return `total=${b?.total ?? 'x'}|${(b?.items ?? []).map((i) => i.id).sort().join(',')}`;
  },
  hayDatos: (res) => (((res.body as unknown as { items?: unknown[] })?.items?.length) ?? 0) > 0,
};
/** 💰 §REPORTES-A — `GET /admin/reports/headline`: el cuerpo entero (`area` y `kind` lo cambian); hay datos si el servidor armó un titular. */
const OBS_HEADLINE: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { headline?: unknown })?.headline ?? null) !== null,
};
/** 💰 §REPORTES-A — `GET /admin/reports/buylist/profit`: el cuerpo entero (`kind` cambia `period.kind` y `previousPeriod`). */
const OBS_BUYLIST_PROFIT: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { previousPeriod?: unknown })?.previousPeriod ?? null) !== null,
};
/** 💰 §LAK A.4 — `GET /admin/reports/operations/flow`: el cuerpo entero (`fulfillment` cambia `total.ordersIn` y `byFulfillment`); hay datos si el rango trae pedidos. */
const OBS_OPS_FLOW: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { total?: { ordersIn?: number } })?.total?.ordersIn ?? 0) > 0,
};
const OBS_FIN_PNL: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { previous?: unknown })?.previous ?? null) !== null,
};
const OBS_FIN_SERIES: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => (((res.body as unknown as { buckets?: unknown[] })?.buckets?.length) ?? 0) > 0,
};
/** 💰 §AN — `GET /admin/reports/sales/export.csv`: el texto entero (una fila por cubo + `total`, §15.7). */
const OBS_SALES_CSV: Obs = {
  huella: (res) => res.text,
  hayDatos: (res) => res.text.trim().split('\n').length > 1,
};

/**
 * ⭐ `EQ-D1` lote 2 — `GET /vault/portfolio/history?range=` responde `{range, points, change}`: ⛔ sin
 * `data` ni `total`, así que `OBS_LISTA` daría `n=-1|null` para TODO rango (huella constante ⇒ `filtra`
 * no observable, verde por omisión). Se observa la **serie de puntos**, que es lo que el `?range=`
 * cambia (una ventana más ancha trae más puntos). Determinista (orden `asOfDate asc`, sin `now()` en el
 * cuerpo) ⇒ ruido `0`.
 */
const OBS_HISTORY: Obs = {
  huella: (res) => JSON.stringify((res.body as unknown as { points?: unknown[] })?.points ?? null),
  hayDatos: (res) => ((res.body as unknown as { points?: unknown[] })?.points?.length ?? 0) > 0,
};

/**
 * 💰 rev v1.86⟨accesorios⟩ (§AC.3/§AC.11) — `GET /accessories` y `GET /admin/accessories` responden `{items, page, pageSize,
 * total}` (⛔ sin `data`: `OBS_LISTA` daría `n=total|null` y la huella no vería QUÉ filas vuelven). Se observan el total y los
 * ids en orden (deterministas: orden por categoría, `lower(name)`, `id`; ⛔ sin `now()` en la huella).
 */
const OBS_ACCESORIOS: Obs = {
  huella: (res) => {
    const b = res.body as unknown as { total?: number; items?: { id: string }[] };
    return `n=${b?.total ?? -1}|${JSON.stringify(b?.items?.map((i) => i.id) ?? null)}`;
  },
  hayDatos: (res) => ((res.body as unknown as { total?: number })?.total ?? 0) > 0,
};
/**
 * 💰 rev v1.87⟨wishlist⟩ (§WSH.8) — `GET /admin/reports/wishlist-demand`: `rows` en el orden pedido. ⛔ Sin `generatedAt` (es
 * `now()`: la huella cambiaría en cada petición y `filtra` sería verde por ruido).
 */
const OBS_WISHLIST: Obs = {
  huella: (res) => JSON.stringify((res.body as unknown as { rows?: { cardId: string }[] })?.rows?.map((r) => r.cardId) ?? null),
  hayDatos: (res) => ((res.body as unknown as { rows?: unknown[] })?.rows?.length ?? 0) > 0,
};
/**
 * ⭐ C-EQ-1 §DEMANDA (API_CONTRACT_DEMANDA §1) — `GET /admin/reports/demand-gaps`: `rows` en el orden pedido (por `key`). ⛔ Sin `generatedAt`
 * (es `now()`: la huella cambiaría en cada petición y `filtra` sería verde por ruido).
 */
const OBS_DEMAND: Obs = {
  huella: (res) => JSON.stringify((res.body as unknown as { rows?: { key: string }[] })?.rows?.map((r) => r.key) ?? null),
  hayDatos: (res) => ((res.body as unknown as { rows?: unknown[] })?.rows?.length ?? 0) > 0,
};
/** 💰 rev v1.87⟨wishlist⟩ — su CSV: el texto entero (sin marca de tiempo en el cuerpo). */
const OBS_WISHLIST_CSV: Obs = {
  huella: (res) => res.text,
  hayDatos: (res) => res.text.trim().split('\n').length > 1,
};
/**
 * ⭐ C-EQ-1 v1.93⟨cardshow⟩ — los CSV del panel (`leads/export.csv`, `players/export.csv`): el cuerpo es
 * texto, ⛔ no `{total,data}` (`OBS_LISTA` daría `n=-1|null` para todo token ⇒ `filtra` verde por omisión).
 * Se observa el texto entero; `confirmedAt`/`createdAt` del fixture son FIJOS ⇒ determinista.
 */
const OBS_CARDSHOW_CSV: Obs = {
  huella: (res) => res.text,
  hayDatos: (res) => res.text.trim().split('\n').length > 1,
};
/**
 * ⭐ C-EQ-1 v1.93⟨cardshow⟩ — `GET /card-show/form-token?purpose=`: la respuesta es `{formToken}`, no una
 * lista. El token es `b64url({p,t}).sig`, y `t` (el `iat`) CAMBIA cada ms ⇒ observar el token crudo sería
 * no determinista (rompería la estabilidad de la huella). Se observa SOLO el propósito `p` del payload —
 * que es lo que `?purpose=` decide— decodificando el primer segmento. ⛔ `t` se ignora a propósito.
 */
/** §CARDSHOW-EVENTOS E2 — la vista previa devuelve la página pública: lo que `as` decide es `stage`. */
const OBS_PAGE_STAGE: Obs = {
  huella: (res) => JSON.stringify((res.body as unknown as { stage?: unknown })?.stage ?? null),
  hayDatos: (res) => typeof (res.body as unknown as { stage?: unknown })?.stage === 'string',
};
/** §BOVEDA-WA-ACC 2.6f — el panel de faltantes: la huella son los `lineId` (orden estable: más antiguos primero). */
const OBS_VAM: Obs = {
  huella: (res) => JSON.stringify(((res.body as unknown as { data?: { lineId: string }[] })?.data ?? []).filter((r) => r.lineId).map((r) => r.lineId)),
  hayDatos: (res) => ((res.body as unknown as { data?: unknown[] })?.data?.length ?? 0) > 0,
};
const OBS_FORM_TOKEN: Obs = {
  huella: (res) => {
    const tok = (res.body as unknown as { formToken?: string })?.formToken ?? '';
    const payload = tok.split('.')[0] ?? '';
    try {
      return String((JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { p?: unknown }).p ?? '');
    } catch {
      return '';
    }
  },
  hayDatos: (res) => !!(res.body as unknown as { formToken?: string })?.formToken,
};

/**
 * ⭐ C-EQ-1 v1.104 — el Panel de Marketing. `ScreenPayload` JSON (`aggregates`/`panel`): sin `now()` en el cuerpo
 * (periodo fijo de la fila) ⇒ determinista; se observa entero. El CSV de `export` (con `format=csv` fijo): el texto.
 * `?format=` decide el TIPO de archivo: se observa su `Content-Type` (el XLSX no es estable byte a byte, ver `OBS_XLSX`).
 */
const OBS_MKT_SCREEN: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => (((res.body as unknown as { tables?: unknown[] })?.tables?.length) ?? 0) > 0,
};
const OBS_MKT_CSV: Obs = {
  huella: (res) => res.text,
  hayDatos: (res) => res.text.trim().length > 0,
};
const OBS_MKT_FORMAT: Obs = {
  huella: (res) => String((res as unknown as { headers?: Record<string, unknown> }).headers?.['content-type'] ?? ''),
  hayDatos: (res) => res.text.length > 0,
};
/**
 * PSA-ACABADO: el DELETE de estimados borra SOLO el acabado indicado ⇒ `deletedCount` es la huella (normal=1, holofoil=2).
 * `prepare` re-siembra las filas antes de cada llamada para que dos llamadas idénticas den lo mismo.
 */
const OBS_GE_DELETE: Obs = {
  huella: (res) => `${res.status}|${String((res.body as unknown as { deletedCount?: number }).deletedCount)}`,
  hayDatos: (res) => ((res.body as unknown as { deletedCount?: number }).deletedCount ?? 0) > 0,
};
const sembrarEstimadosGe = async (h: E2EHarness, ctx: Ctx): Promise<void> => {
  const day = (n: number) => new Date(Date.UTC(2026, 9, n));
  const base = { cardId: ctx.geCardId, productType: 'graded' as const, gradeKey: 'graded:PSA:10', source: 'pokemonpricetracker' as const, refKind: 'graded_estimate' as const, priceMxnCents: 250_000, isManualOverride: false, estimateFinishScoped: true };
  await h.prisma.priceReference.deleteMany({ where: { cardId: ctx.geCardId } });
  await h.prisma.priceReference.createMany({
    data: [
      { ...base, finish: 'normal', capturedDate: day(1) },
      { ...base, finish: 'holofoil', capturedDate: day(1) },
      { ...base, finish: 'holofoil', capturedDate: day(2) },
    ],
  });
};

/**
 * Periodo FIJO de las filas de marketing: la última semana cerrada según el reloj del servidor (el mismo cálculo que
 * `GET …/periods`), para que `pantalla`/`format` se midan con un periodo válido y el `400` sea SOLO del selector.
 */
const MKT_PERIOD = () => `weekStart=${marketingPeriodOptions(new Date()).lastClosedWeek.weekStart}`;

/** Las respuestas extra que la propiedad `filtra` necesita (no filtrar, y el token alterno). */
type Extra = { base?: ApiRes; alterno?: ApiRes };

interface Ctx {
  setId: string;
  /** `:userId` de las rutas admin de bóveda — el CLIENTE del fixture, no el admin. */
  userId: string;
  /** Carta del fixture con estimados PSA (`DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue`). */
  geCardId: string;
}

/**
 * ⭐ **EL REGISTRO — 44 filas: 26 que transcriben §0-Q punto 4 + 6 de la bóveda + 4 de `EQ-D1` lote 1 + 1 de `EQ-D2` + 1 de `EQ-D3` + 5 de `EQ-D1` LOTE 2 + 1 de `§M4-PREP`.**
 *
 * Las **26 transcritas** son las 24 de la tabla de §0-Q punto 4, el `?sort=` que esa tabla registra
 * en su última columna como «no es filtro: es ORDEN — punto 6», y el `?origin=` de `sealed-products`.
 * Las **6** de `EQ-D0` (la bóveda) y las **5** de `EQ-D1` LOTE 2 (`?sort=` del índice
 * master set ×3, `?sort=` de `/admin/vaults`, `?range=` de `/vault/portfolio/history`) son conducta
 * YA conforme cuya **fila de §0-Q todavía no existe**: van marcadas `filaEn0Q: 'PENDIENTE-ARQUITECTO'`
 * (**11** en total). Las **4** de `EQ-D1` lote 1 (`?kind=`, `?scope=`, `?sort=` de los dos catálogos
 * públicos), la **1** de `EQ-D2` (`?state=` de `sealed-price-status`, M11 §10), la **1** de `EQ-D3`
 * (`?productType=` de `pending-publish`, M11) y la **1** de `§M4-PREP` (`?destination=` de
 * `picking-list`, clase **L**) SÍ tienen fila de §0-Q (el arquitecto la escribió) ⇒ van `transcrita`.
 *
 * ⚠️ **La de §M4-PREP nació `PENDIENTE-ARQUITECTO` en v1.78 y pasó a `transcrita` en v1.78.1**, con
 * el registro **del mismo tamaño**: la deuda se pagó escribiendo la fila del contrato
 * (`API_CONTRACT.md:5231`), ⛔ no retirando el eje de aquí. Ése es justo el movimiento que las dos
 * cifras del trinquete (44 fijo · pendientes 12→11) hacen legible.
 *
 * ⚠️ **`R3`: el conteo va fijado con un literal en el trinquete**, no escrito aquí y ya. Este
 * docstring decía «25 filas» cuando había 32 — y el pase entero defiende que *un número sí falla y
 * una fecha no*. Si el registro crece, el trinquete lo dice antes que esta prosa.
 *
 * Es una afirmación de **clase (A) — decisión**, y por eso sí se transcribe: cambia solo cuando el
 * arquitecto lo decide. Lo que ⛔ **no** se transcribe es el **dominio** de una clase E: ése se
 * **deriva** del enum de Prisma (§0-Q punto 3), que es la diferencia entre este registro y el censo
 * que la v1.73 retiró.
 */
/** §REPORTES-TABLERO — el tablero entero (determinista: sin marcas de hora; el eco del filtro es campo del contrato). */
const OBS_DASH: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { period?: unknown })?.period ?? null) !== null,
};

/** El `.xlsx` del export de reportes, leído celda a celda (sin la hora de generación): el tamaño en bytes no distingue dos ejes. */
const readBook = async (_h: E2EHarness, res: ApiRes): Promise<ApiRes> => {
  if (res.status !== 200) return res;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((res as unknown as { raw: Buffer }).raw as never);
  const rows: unknown[] = [];
  wb.eachSheet((ws) => ws.eachRow((r) => {
    if (!/^(Generado|Generated) /.test(String(r.getCell(1).value))) rows.push([ws.name, r.values]);
  }));
  return { ...res, body: { rows } } as unknown as ApiRes;
};
const OBS_BOOK: Obs = {
  huella: (res) => JSON.stringify(res.body),
  hayDatos: (res) => ((res.body as unknown as { rows?: unknown[] })?.rows?.length ?? 0) > 0,
};

const REGISTRO: readonly AxisRow[] = [
  { route: 'GET /admin/orders', param: 'status', clazz: 'E', allowed: Object.values(OrderStatus), valid: 'pending', alterno: 'settled', auth: 'admin', echoValue: false },
  { route: 'GET /admin/disputes', param: 'status', clazz: 'E', allowed: Object.values(DisputeStatus), valid: 'abierta', alterno: 'resuelta_recompra', auth: 'admin', echoValue: false },
  { route: 'GET /admin/shipments', param: 'status', clazz: 'E', allowed: Object.values(ShipmentStatus), valid: 'solicitado', alterno: 'entregado', auth: 'admin', echoValue: false },
  // §ENVIOS-ARCHIVO — partición del enum `ShipmentStatus` (DECISIONES.md:180): `active` (vivos) vs `archived` (entregado/cancelado).
  { route: 'GET /admin/shipments', param: 'view', clazz: 'E', allowed: SHIPMENT_VIEW_FILTER_VALUES, valid: 'archived', alterno: 'active', auth: 'admin', echoValue: false },
  { route: 'GET /admin/inventory/items', param: 'status', clazz: 'E', allowed: Object.values(InventoryStatus), valid: 'in_stock', alterno: 'listed', auth: 'admin', echoValue: false },
  { route: 'GET /admin/inventory/items', param: 'ownerType', clazz: 'E', allowed: Object.values(OwnerType), valid: 'customer', alterno: 'platform', auth: 'admin', echoValue: false },
  // ⚠️ `details.field` = `"zone"` (el query param), NO `"location.zone"` (la ruta de Prisma).
  { route: 'GET /admin/inventory/items', param: 'zone', clazz: 'E', allowed: Object.values(VaultZone), valid: 'customer_custody', alterno: 'platform_stock', auth: 'admin', echoValue: false },
  // ⚠️ `valid: 'reverse_holo'` y no `'normal'`: el fixture es 15/15 `normal` ⇒ `?finish=normal` devuelve
  // la lista ENTERA y la fila salía verde con y sin filtro. `alterno` recupera la discriminación.
  { route: 'GET /admin/inventory/items', param: 'finish', clazz: 'E', allowed: Object.values(Finish), valid: 'reverse_holo', alterno: 'normal', auth: 'admin', echoValue: false },
  { route: 'GET /admin/inventory/items', param: 'productType', clazz: 'E', allowed: Object.values(ProductType), valid: 'graded', alterno: 'raw', auth: 'admin', echoValue: false },
  { route: 'GET /admin/inventory/pending-publish', param: 'acquisitionType', clazz: 'E', allowed: Object.values(AcquisitionType), valid: 'compra', alterno: 'buylist', auth: 'admin', echoValue: false },
  // ⭐ `D-EQ-2` · CLASE L: `location | price` no existe en el schema — nombra QUÉ LE FALTA a la fila.
  // ⭐ SU-1 (§M1-SU, SU.2): con el cajón fuera de la regla, TODA fila de la cola trae `missing` = `['price']`, así que
  // `?missing=price` ≡ sin filtro y no puede demostrar «filtra» (distancia 0 frente a la base). Se invierten `valid` y
  // `alterno`: `?missing=location` ⇒ `data: []` (≠ base, FILTRA) y `price` lo DISCRIMINA. El dominio (`allowed`) no cambia.
  { route: 'GET /admin/inventory/pending-publish', param: 'missing', clazz: 'L', allowed: PENDING_PUBLISH_MISSING_VALUES, valid: 'location', alterno: 'price', auth: 'admin', echoValue: false },
  // ⭐ **`EQ-D3` (este pase, M11) — `?productType=`: el eje que la cola de «Listas para publicar» de
  // M11 monta con `productType=sealed` y que HASTA HOY el endpoint NO tenía**, así que NestJS lo
  // ignoraba y la cola devolvía TODO — una carta SUELTA (`raw`) se colaba en la cola «filtrada a
  // sellado». Clase **E** derivada de `enum ProductType` (⛔ no se transcribe el dominio; se deriva),
  // exactamente como el `?productType=` del drill-down de items y el del export.xlsx (dos y una filas
  // más arriba). ⚠️ `valid: 'sealed'` y no `'raw'`: la única pieza pendiente del fixture (`E2E-STK-0001`)
  // es `raw`, así que `?productType=raw` devolvería la cola ENTERA (verde con y sin filtro, el agujero de
  // `QA-M3`). `sealed` la EXCLUYE ⇒ el resultado cambia respecto de no filtrar; `alterno: 'raw'` recupera
  // la discriminación. Es el mismo perfil que la fila hermana `acquisitionType` (`valid` selecciona el
  // subconjunto que NO trae la suelta). ⛔ sin `echoValue`: eje NUEVO, no de los seis públicos legados.
  { route: 'GET /admin/inventory/pending-publish', param: 'productType', clazz: 'E', allowed: Object.values(ProductType), valid: 'sealed', alterno: 'raw', auth: 'admin', echoValue: false },
  // El cuerpo es un XLSX binario: no hay `data` que contar ⇒ se observa su TAMAÑO (`OBS_XLSX`).
  { route: 'GET /admin/inventory/export.xlsx', param: 'productType', clazz: 'E', allowed: Object.values(ProductType), valid: 'raw', alterno: 'graded', obs: OBS_XLSX, auth: 'admin', echoValue: false },
  // ⭐ `D-EQ-2` · CLASE E derivada: `enum SealedGroupKind` existe en el schema ⇒ ⛔ no se transcribe.
  { route: 'GET /admin/inventory/sealed-products', param: 'origin', clazz: 'E', allowed: Object.values(SealedGroupKind), valid: 'set_main', alterno: 'promo_collection', auth: 'admin', echoValue: false, extra: (c) => `setId=${c.setId}` },
  { route: 'GET /admin/users', param: 'status', clazz: 'E', allowed: Object.values(UserStatus), valid: 'blocked', alterno: 'active', auth: 'admin', echoValue: false },
  { route: 'GET /admin/users', param: 'kycStatus', clazz: 'E', allowed: Object.values(KycStatus), valid: 'pending', alterno: 'none', auth: 'admin', echoValue: false },
  {
    route: 'GET /admin/buylist',
    param: 'status',
    clazz: 'E',
    allowed: Object.values(SellRequestStatus),
    valid: 'pagada',
    alterno: 'cotizada',
    auth: 'admin',
    echoValue: false,
    csv: true,
    excepciones: {
      cota: {
        motivo:
          '⚠️ HALLAZGO de `C-EQ-1`, NO arreglado en este pase (no es uno de los cuatro ejes de ' +
          '`D-EQ-2`). El eje CSV arma `details.invalidStatus` con los tokens CRUDOS, sin pasar por ' +
          '`assertEnumFilter`, así que la cota del eco (§0-Q punto 2) NO se le aplica: 5 KB de ' +
          'entrada vuelven íntegros. Es la misma amplificación de `P-89.C1`, aquí con sesión admin. ' +
          'Dueño: backend, stream «Catálogo y precios» (`buylist/buylist.service.ts`).',
        hoy: (res) => {
          expect(res.status).toBe(400);
          // El valor vuelve ÍNTEGRO: es exactamente lo que la cota existe para impedir.
          expect(res.text.length).toBeGreaterThan(5000);
        },
      },
    },
  },
  { route: 'GET /admin/pricing/pending', param: 'context', clazz: 'E', allowed: Object.values(PendingPriceContext), valid: 'catalog', alterno: 'inventory', auth: 'admin', echoValue: false },
  // ⭐ `D-EQ-2` · CLASE E derivada: `enum PendingPriceReason` sobre COLUMNA PERSISTIDA E INDEXADA.
  { route: 'GET /admin/pricing/pending', param: 'reason', clazz: 'E', allowed: Object.values(PendingPriceReason), valid: 'no_market', alterno: 'premium_at_floor', auth: 'admin', echoValue: false },
  // ⭐ `C-EQ-1` v1.91⟨precios⟩ (M-75, §PRE.E) — los DOS ejes de la cola de revisión del candado. CLASE E,
  //   dominio DERIVADO del enum. ⚠️ `?status=` es E con DEFAULT PROPIO (§0-Q punto 4, línea canónica):
  //   ausente/vacío ⇒ SOLO `open` (no «no filtra»), así que `valid`/`alterno` se eligen DISTINTOS de `open`
  //   para que `filtra` sea observable contra la base (= casos `open`). El fixture (p) siembra open(sell)+
  //   open(buy)+accepted+kept. super_admin ⇒ `auth:'admin'` (el admin E2E es super_admin, e2e-fixtures.ts).
  { route: 'GET /admin/pricing/review-queue', param: 'status', clazz: 'E', allowed: Object.values(PriceReviewStatus), valid: 'accepted', alterno: 'kept', auth: 'admin', echoValue: false },
  { route: 'GET /admin/pricing/review-queue', param: 'axis', clazz: 'E', allowed: Object.values(PriceAxis), valid: 'sell', alterno: 'buy', auth: 'admin', echoValue: false },
  // ⭐ C-EQ-1 §SPEI-NADA-SALE-SOLO (API_CONTRACT_SPEI_EXCEDENTE §3, 9a7a249e) — `GET /admin/spei-excesses`: `status` (E, default `open`, `all` explícito) y `reason` (E, sin filtro si falta).
  { route: 'GET /admin/spei-excesses', param: 'status', clazz: 'E', allowed: SPEI_EXCESS_STATUS_FILTERS, valid: 'resolved', alterno: 'returned', obs: OBS_SPEI_EXCESS, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/spei-excesses', param: 'reason', clazz: 'E', allowed: SPEI_EXCESS_REASONS, valid: 'late', alterno: 'excess', obs: OBS_SPEI_EXCESS, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  {
    route: 'GET /admin/pricing/bounties',
    param: 'state',
    clazz: 'L',
    allowed: BOUNTY_STATE_VALUES,
    // El fixture de esta suite siembra una fila `rebasada` y otra `completada` (ver `sembrarFixture`).
    valid: 'rebasada',
    alterno: 'completada',
    auth: 'admin',
    echoValue: false,
    excepciones: {
      sinNormalizar: {
        motivo:
          '⚠️ HALLAZGO de `C-EQ-1`, NO arreglado en este pase. `parseStates` hace `trim()` de CADA ' +
          'token, así que `?state=%20activa` FILTRA. §0-Q punto 5 recorta el espacio solo donde es ' +
          '**sintaxis de lista** (la coma de un eje CSV), y este eje NO es CSV — medido: ' +
          '`?state=activa,apagada` ⇒ `400` (no parte por coma; es REPETIBLE, `?state=a&state=b`). ' +
          'Luego el espacio rodea al TOKEN, no al separador ⇒ §0-Q punto 1 manda `400`. ' +
          'Dueño: backend, stream «Catálogo y precios» (`pricing/admin-bounties.controller.ts`).',
        hoy: (res) => expect(res.status).toBe(200),
      },
      cota: {
        motivo:
          '⚠️ HALLAZGO de `C-EQ-1`, NO arreglado en este pase. El `throw` inline de `parseStates` ' +
          'interpola el valor crudo en el `message` sin la cota del eco (§0-Q punto 2). Mismo ' +
          'dueño y mismo fichero que la excepción de arriba: las dos las cierra migrar `?state=` al ' +
          'helper único, que es un cambio de FORMA del eje repetible ⇒ arquitecto (regla 9).',
        hoy: (res) => {
          expect(res.status).toBe(400);
          expect(res.text.length).toBeGreaterThan(5000);
        },
      },
    },
  },
  { route: 'GET /admin/pricing/bounties', param: 'finish', clazz: 'E', allowed: Object.values(Finish), valid: 'normal', alterno: 'reverse_holo', auth: 'admin', echoValue: false },
  // §BOUNTY-SUGERENCIAS §3 (enmienda 1) — fila transcrita del anexo.
  { route: 'GET /admin/pricing/bounty-suggestions', param: 'finish', clazz: 'E', allowed: Object.values(Finish), valid: 'holofoil', alterno: 'normal', obs: OBS_BOUNTY_SUGGESTIONS, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  {
    // §0-Q punto 6: un `?sort=` **no es un filtro**, es un ORDEN CON DEFAULT. Su fila 1 es distinta
    // (vacío ⇒ el default declarado, no «no filtra»), pero observable igual: `200`. Las otras dos
    // filas son idénticas, incluida ⛔ la prohibición del *clamp* silencioso.
    route: 'GET /admin/pricing/bounties',
    param: 'sort',
    clazz: 'ORDEN',
    allowed: ADMIN_BOUNTY_SORT_VALUES,
    // ⚠️ `valid: 'price_desc'` y no `'attention_first'`: medido, `attention_first` ES el default ⇒ su
    // salida es **idéntica** a la de `?sort=` vacío y la fila no podría distinguir «ordena» de «no
    // hace nada». `alterno` vuelve a ser el default, así que la pareja prueba que el token MANDA.
    valid: 'price_desc',
    alterno: 'attention_first',
    auth: 'admin',
    echoValue: false,
    excepciones: {
      cota: {
        motivo:
          '⚠️ HALLAZGO de `C-EQ-1`, NO arreglado en este pase. `parseSort` interpola el valor crudo ' +
          'en el `message` sin la cota del eco (§0-Q punto 2, que la exige «dondequiera que el valor ' +
          'recibido se devuelva al cliente»). Mismo fichero y mismo dueño que `?state=`.',
        hoy: (res) => {
          expect(res.status).toBe(400);
          expect(res.text.length).toBeGreaterThan(5000);
        },
      },
    },
  },
  // ⭐ `D-EQ-2` · CLASE L: `rg 'enum .*[Aa]xis' schema.prisma` ⇒ 0. Es un MODO de la consulta.
  // `{ sale?, buy? }`: el eje decide qué MITAD se emite, no cuántas filas ⇒ `OBS_BRACKETS`.
  { route: 'GET /admin/reports/pricing-brackets', param: 'axis', clazz: 'L', allowed: PRICING_BRACKETS_AXIS_VALUES, valid: 'sale', alterno: 'buy', obs: OBS_BRACKETS, auth: 'admin', echoValue: false },
  {
    route: 'GET /catalog/cards',
    param: 'productType',
    clazz: 'R',
    allowed: Object.values(ProductType).filter((v) => v !== 'sealed'),
    valid: 'graded',
    alterno: 'raw',
    auth: 'public',
    echoValue: true,
    excepciones: {
      error: {
        motivo:
          '⛔ `D-EQ-3` — dueño **FRONTEND**, y va PRIMERO: el orden NO es negociable. §0-Q declara ' +
          'este dominio SIN `sealed` (clase R, cláusula en §2: `/catalog/cards` es la rejilla de ' +
          'SINGLES), pero empezar a `400` antes de que el front deje de mandarlo convierte un enlace ' +
          'profundo que hoy da «rejilla vacía» en **«pantalla rota»**. Hoy `details.allowed` trae ' +
          'los TRES valores del enum, `sealed` incluido.',
        hoy: (res) => {
          expect(res.status).toBe(400);
          expect(res.body.error.code).toBe('VALIDATION_ERROR');
          expect(res.body.error.details.field).toBe('productType');
          expect(res.body.error.details.allowed).toContain('sealed');
        },
      },
    },
  },
  { route: 'GET /catalog/cards', param: 'finish', clazz: 'E', allowed: Object.values(Finish), valid: 'reverse_holo', alterno: 'normal', auth: 'public', echoValue: true },
  // v1.116⟨ids⟩ (§IDS.5): idioma (E, `CardLanguage`) y «Cartas de liga y promos» (L, solo `true`; admin `true|false`). Filas en
  // §0-Q punto 4 desde v1.116.3 ⇒ `transcrita`; `echoValue` NO (censo congelado). El fixture no tiene piezas `es` ni de liga.
  { route: 'GET /catalog/cards', param: 'language', clazz: 'E', allowed: Object.values(CardLanguage), valid: 'es', alterno: 'en', auth: 'public', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /catalog/cards', param: 'stamped', clazz: 'L', allowed: ['true'], valid: 'true', auth: 'public', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/inventory/items', param: 'language', clazz: 'E', allowed: Object.values(CardLanguage), valid: 'es', alterno: 'en', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/inventory/items', param: 'stamped', clazz: 'L', allowed: ['true', 'false'], valid: 'true', alterno: 'false', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  // ⛔ SIN `alterno`: `ACCEPTED_RAW_CONDITIONS` es `['NM']` (`business-rules.ts:44`, política de
  // PROJECT.md §E) — no hay segundo token con el que discriminar. Lo vigila el test de coherencia.
  { route: 'GET /catalog/cards', param: 'condition', clazz: 'R', allowed: ACCEPTED_RAW_CONDITIONS, valid: 'NM', auth: 'public', echoValue: true },
  { route: 'GET /catalog/sealed', param: 'sealedSubtype', clazz: 'E', allowed: Object.values(SealedSubtype), valid: 'box', alterno: 'etb', auth: 'public', echoValue: true },
  { route: 'GET /catalog/sealed', param: 'condition', clazz: 'E', allowed: Object.values(SealedCondition), valid: 'mint', alterno: 'minor_box_damage', auth: 'public', echoValue: true },

  // ==========================================================================================
  // ⭐⭐ `EQ-D0` / `P-93` — LA BÓVEDA, que hasta hoy IGNORABA EN SILENCIO los filtros del CLIENTE.
  //
  // Las seis filas salen de `SIN_CLASE_DECLARADA` (22 → 16) porque su **conducta** ya cumple §0-Q:
  // se arregló en `vault.service.ts` (un `parseEnumFilter` por eje y un `switch` exhaustivo en vez
  // del `else` que clampaba). Lo que NO se arregló aquí —y no se podía— es la **fila de §0-Q punto
  // 4**: escribirla es cambiar el contrato ⇒ arquitecto (regla 9). Por eso van marcadas
  // `PENDIENTE-ARQUITECTO`: el registro dice **lo que son**, no lo que convendría que fueran.
  //
  // Clases MEDIDAS, no elegidas: `sealedSubtype`/`condition` son **E** derivadas de los enums de
  // Prisma `SealedSubtype`/`SealedCondition` — el MISMO nombre de eje sobre el MISMO enum que
  // `/catalog/sealed`, que §0-Q ya registra como E (dos filas más arriba). `sort` es **ORDEN** con
  // dominio de clase L declarado en la línea del endpoint del contrato (§3), con su paridad a dos
  // bandas abajo. ⛔ Ninguna lleva `echoValue`: no son de los seis públicos.
  // ==========================================================================================
  { route: 'GET /vault/sealed', param: 'sealedSubtype', clazz: 'E', allowed: Object.values(SealedSubtype), valid: 'box', alterno: 'etb', auth: 'customer', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /vault/sealed', param: 'condition', clazz: 'E', allowed: Object.values(SealedCondition), valid: 'mint', alterno: 'minor_box_damage', auth: 'customer', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /vault/sealed', param: 'sort', clazz: 'ORDEN', allowed: VAULT_SEALED_SORT_VALUES, valid: 'count_desc', alterno: 'name_asc', auth: 'customer', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/vaults/:userId/sealed', path: (c) => `/admin/vaults/${c.userId}/sealed`, param: 'sealedSubtype', clazz: 'E', allowed: Object.values(SealedSubtype), valid: 'box', alterno: 'etb', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/vaults/:userId/sealed', path: (c) => `/admin/vaults/${c.userId}/sealed`, param: 'condition', clazz: 'E', allowed: Object.values(SealedCondition), valid: 'mint', alterno: 'minor_box_damage', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/vaults/:userId/sealed', path: (c) => `/admin/vaults/${c.userId}/sealed`, param: 'sort', clazz: 'ORDEN', allowed: VAULT_SEALED_SORT_VALUES, valid: 'count_desc', alterno: 'name_asc', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },

  // ==========================================================================================
  // ⭐⭐ `EQ-D1` (este pase) — LOTE no-dinero migrado a `parseEnumFilter`. Su fila de §0-Q punto 4
  // SÍ existe (el arquitecto la escribió en este mismo pase: `?sort=`/`?range=` declarados y
  // `?kind=`/`?scope=` con su `allowed` literal), así que van `transcrita` (el default), NO
  // `PENDIENTE-ARQUITECTO`. Salen de `SIN_CLASE_DECLARADA` (16 → 12).
  //
  //  - `?kind=` (envíos) y `?scope=` (auditoría): clase **R** — subconjunto semántico fijado por el
  //    contrato (§M4 / §M6), NO un enum de Prisma. Antes: `kind` se ignoraba en silencio y `scope`
  //    se clampaba a `target`.
  //  - `?sort=` de los DOS catálogos públicos: **ORDEN** (§0-Q punto 6) con dominio clase L declarado
  //    en la línea del endpoint (§2 / §2-S). Antes caían a su default ante basura (clamp silencioso).
  //    ⛔ Ninguno lleva `echoValue`: son ejes NUEVOS, no de los seis públicos legados (§0-Q punto 2).
  // ==========================================================================================
  { route: 'GET /admin/shipments', param: 'kind', clazz: 'R', allowed: SHIPMENT_KIND_VALUES, valid: 'vault_withdrawal', alterno: 'guest_direct_ship', auth: 'admin', echoValue: false },
  // ⭐💰 **v1.80.12.12 (§M4-SHIP.19.31.10 pieza 1) — los dos ejes nuevos de `GET /admin/shipments` con dominio cerrado.**
  // Clase decidida por el contrato (§19.7 «filtros nuevos» `:24610`: `?labelSource=` **E** derivado de
  // `ShipmentLabelSource`; `?alert=` **L** con dominio `true`, §19.3 / §19.20.2), pero ⚠️ **SIN fila en la TABLA de §0-Q
  // punto 4** (medido con `grep` en `API_CONTRACT.md:6876-6915` el 2026-10-05: ni `labelSource` ni `alert`) ⇒
  // `PENDIENTE-ARQUITECTO`. Fixture propio: (e) gana una guía manual y (e-bis) una de Skydropx con alerta del transportista.
  // `?folio=` NO entra aquí: su dominio es un FORMATO (`^ENV-\d{6,}$`, S-GAS-2), no un conjunto de tokens ⇒ `NO_ENUM_POR_RUTA`.
  // ⭐ v1.80.12.13 (§19.32.1): el arquitecto ESCRIBIÓ las dos filas en la tabla de §0-Q punto 4 ⇒ `transcrita` (el default).
  { route: 'GET /admin/shipments', param: 'labelSource', clazz: 'E', allowed: Object.values(ShipmentLabelSource), valid: 'skydropx', alterno: 'manual', auth: 'admin', echoValue: false },
  { route: 'GET /admin/shipments', param: 'alert', clazz: 'L', allowed: SHIPMENT_ALERT_FILTER_VALUES, valid: 'true', auth: 'admin', echoValue: false },
  // 💰 D2g (v1.80.12.13, §19.32.1; filas de §0-Q punto 4 escritas por el arquitecto ⇒ `transcrita`): los cuatro ejes del panel
  // de avisos. `kind`/`severity` E (enum entero, `enum-values.ts`); `unseen` L (`true`), `muted` L (`true|false`). Fixture (l).
  { route: 'GET /admin/spend-alerts', param: 'kind', clazz: 'E', allowed: Object.values(SpendAlertKind), valid: 'label_cap_blocked', alterno: 'label_charged_unexplained', auth: 'admin', echoValue: false },
  { route: 'GET /admin/spend-alerts', param: 'severity', clazz: 'E', allowed: Object.values(SpendAlertSeverity), valid: 'digest', alterno: 'immediate', auth: 'admin', echoValue: false },
  { route: 'GET /admin/spend-alerts', param: 'unseen', clazz: 'L', allowed: SPEND_ALERT_UNSEEN_FILTER_VALUES, valid: 'true', auth: 'admin', echoValue: false },
  { route: 'GET /admin/spend-alerts', param: 'muted', clazz: 'L', allowed: SPEND_ALERT_MUTED_FILTER_VALUES, valid: 'true', alterno: 'false', auth: 'admin', echoValue: false },
  // ⭐ **§M4-PREP (v1.78) — `?destination=` de «Pedidos a preparar»** (`GET …/picking-list`).
  //
  // Clase **L** y ⛔ no **R**: `PreparationDestination` es un **TIPO DE DTO**, no un subconjunto de
  // ningún enum de Prisma — sus tokens (`vault`/`ship`) **no coinciden** con los de `FulfillmentMode`
  // (`vault`/`direct_ship`), del que se DERIVA por un mapeo explícito del backend. Por eso ⛔ no entra
  // en la paridad de enums y su dominio se toma de la constante del servicio, no del schema.
  //
  // `transcrita` (el default) desde **v1.78.1**: el arquitecto escribió la fila en la TABLA del
  // registro de §0-Q punto 4 (`API_CONTRACT.md:5231`, medido 2026-09-22 — clase **L**, dominio
  // «canónico en la línea del propio endpoint»). Nació `PENDIENTE-ARQUITECTO` en v1.78 porque esa
  // fila no existía; dejó de serlo porque **existe**, no porque molestara.
  //
  // ⚠️ **`valid: 'vault'` y NO `'ship'`, y el motivo es una medición, no una preferencia:** bajo el
  // modelo actual **toda** fila de esta cola es `destination='ship'` (las órdenes
  // `fulfillmentMode='vault'` no generan `ShipmentRequest`), así que `?destination=ship` devuelve la
  // cola ENTERA y la fila saldría **verde con y sin filtro** — el agujero exacto de `QA-M3`. Con
  // `vault` el resultado **cambia** respecto de no filtrar (cubeta vacía a propósito) y
  // `alterno: 'ship'` recupera la discriminación. El fixture siembra el envío en `picking` del
  // bloque (g-bis) para que «hay datos SIN filtrar» sea cierto.
  { route: 'GET /admin/shipments/picking-list', param: 'destination', clazz: 'L', allowed: PREPARATION_DESTINATION_VALUES, valid: 'vault', alterno: 'ship', auth: 'admin', echoValue: false },
  // ⭐ **§M4-SHIP (v1.80.x) — QA BLOQ-2(a) sobre `c20451f`: los SIETE ejes de dominio cerrado del stream «Pedidos por
  // preparar», huérfanos en `C-EQ-1` desde que nacieron.** Clase por §0-Q punto 3 / §4.37 (v1.80.7.1 §M4-SHIP.1 las
  // decide E/E/E/E/L): **E** si el dominio ES un enum de Prisma (`ReplacementCaseSource`, `ManualRefundStatus`, `Role`,
  // `PaymentRefundKind`, `PaymentRefundStatus`, derivados en `enum-values.ts`); **L** si es un literal computado sin enum
  // detrás (`?state=open|closed`: `closed ⇔ status ≠ open`; `?reason=lost|damaged` de la merma: dos valores de
  // `InventoryStatus`, no un enum propio). ⚠️ Ninguno tiene fila en §0-Q punto 4 (`D-EQ-4`, ARCHITECTURE §9): el
  // arquitecto la escribe con esta medición delante ⇒ `filaEn0Q: 'PENDIENTE-ARQUITECTO'`. Fixture propio: (h) abajo.
  { route: 'GET /admin/replacement-cases', param: 'state', clazz: 'L', allowed: REPLACEMENT_CASE_STATE_VALUES, valid: 'closed', alterno: 'open', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/replacement-cases', param: 'source', clazz: 'E', allowed: Object.values(ReplacementCaseSource), valid: 'vault_purchase', alterno: 'withdrawal', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/manual-refunds', param: 'status', clazz: 'E', allowed: Object.values(ManualRefundStatus), valid: 'cancelled', alterno: 'pending', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/refunds', param: 'requestedByRole', clazz: 'E', allowed: Object.values(Role), valid: 'super_admin', alterno: 'vault_operator', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/refunds', param: 'kind', clazz: 'E', allowed: Object.values(PaymentRefundKind), valid: 'shipment_fee', alterno: 'order_remaining', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/refunds', param: 'status', clazz: 'E', allowed: Object.values(PaymentRefundStatus), valid: 'failed', alterno: 'requested', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/finance/shrinkage', param: 'reason', clazz: 'L', allowed: SHRINKAGE_REASON_VALUES, valid: 'damaged', alterno: 'lost', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  // 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)) — «reembolso por revisar» en M3: clase **L** de UN token (`pending` ⇔
  // `REFUND_REVIEW_PENDING_WHERE`, predicado derivado, ⛔ no es enum). El contrato pide la fila de §0-Q «en el mismo
  // commit» pero §0-Q punto 4 no la tenía ⇒ nació PENDIENTE-ARQUITECTO. ⭐ **v1.80.8.8 ((10).3) — `transcrita`** (el
  // default): el arquitecto escribió la fila en la tabla de §0-Q punto 4 (clase **L**, dominio `pending`). Misma
  // mudanza que `picking-list?destination=` en v1.78.1: 52 fijo, pendientes 19 → 18.
  // Un solo token ⇒ sin `alterno`. Datos: SRF-4/5 dejan órdenes por revisar; sin ellas el filtro devuelve 0 vs la lista.
  { route: 'GET /admin/orders', param: 'refundReview', clazz: 'L', allowed: REFUND_REVIEW_FILTER_VALUES, valid: 'pending', auth: 'admin', echoValue: false },
  // §BOVEDA-COBRADA-SIN-PIEZAS (DECISIONES, «Contrato»): `fulfillmentMode` es clase **E** (derivado de `FulfillmentMode`) y `mismatch`
  // clase **L** (`true|false`, predicado derivado de la invariante, ⛔ no es enum). Filas escritas por backend; la clase la confirma el
  // arquitecto al anotarlas en §0-Q punto 4 (`PENDIENTE-ARQUITECTO`).
  { route: 'GET /admin/orders', param: 'fulfillmentMode', clazz: 'E', allowed: Object.values(FulfillmentMode), valid: 'vault', alterno: 'direct_ship', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  // §PEDIDOS-FALLIDOS (API_CONTRACT_PEDIDOS_FALLIDOS §3, PF-5): clase E derivada de `enum OrderFailureReason`; la decidió el arquitecto en el anexo ⇒ `transcrita`.
  { route: 'GET /admin/orders', param: 'failureReason', clazz: 'E', allowed: Object.values(OrderFailureReason), valid: 'canceled', alterno: 'expired', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  // §LAK A.2 / §SPEI B.3 (API_CONTRACT_LAK_SPEI): clase E derivada de `enum OrderFulfillment` / `enum PaymentMethodKind`; la conciliación del arquitecto (4714564d) las transcribió ⇒ `transcrita`.
  { route: 'GET /admin/orders', param: 'fulfillment', clazz: 'E', allowed: Object.values(OrderFulfillment), valid: 'pickup_lak', alterno: 'ship', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/orders', param: 'paymentMethod', clazz: 'E', allowed: Object.values(PaymentMethodKind), valid: 'spei', alterno: 'card', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/shipments/picking-list', param: 'fulfillment', clazz: 'E', allowed: Object.values(OrderFulfillment), valid: 'pickup_lak', alterno: 'ship', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/reports/operations/flow', param: 'fulfillment', clazz: 'E', allowed: Object.values(OrderFulfillment), valid: 'pickup_lak', alterno: 'ship', obs: OBS_OPS_FLOW, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita', extra: () => 'from=2021-03-01&to=2021-03-07' },
  { route: 'GET /admin/orders', param: 'mismatch', clazz: 'L', allowed: ['true', 'false'], valid: 'true', alterno: 'false', auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /admin/users/:id/audit', path: (c) => `/admin/users/${c.userId}/audit`, param: 'scope', clazz: 'R', allowed: USER_AUDIT_SCOPE_VALUES, valid: 'actor', alterno: 'both', auth: 'admin', echoValue: false },
  // ⚠️ `valid: 'price_desc'` y no `'price_asc'`: los dos sellados del fixture comparten `createdAt`
  // (mismo `createMany`), así que `newest` (default) = orden de inserción = price ASC ⇒ `price_asc`
  // salía **idéntico** a no ordenar y la fila no distinguía «ordena» de «no hace nada». `price_desc`
  // es el reverso y sí cambia el resultado; `alterno: 'price_asc'` discrimina del reverso.
  { route: 'GET /catalog/sealed', param: 'sort', clazz: 'ORDEN', allowed: SEALED_LIST_SORT_VALUES, valid: 'price_desc', alterno: 'price_asc', auth: 'public', echoValue: false },
  { route: 'GET /catalog/cards', param: 'sort', clazz: 'ORDEN', allowed: CATALOG_CARDS_SORT_VALUES, valid: 'price_asc', alterno: 'price_desc', auth: 'public', echoValue: false },

  // ==========================================================================================
  // ⭐⭐ `EQ-D2` (este pase) — el eje `?state=` de `GET /admin/inventory/sealed-price-status` (M11 §10),
  // que QA rechazó por NO estar registrado (huérfano de `C-EQ-1`). Clase **L**: `SealedPriceState` es
  // una UNIÓN PURA (⛔ sin columna en `schema.prisma`, `rg 'enum .*SealedPriceState' ⇒ 0`), fuente única
  // en §Enums; su fila de §0-Q punto 4 la escribió el arquitecto en este pase (clase L ya establecida,
  // como `?missing=`/`?axis=`) ⇒ va `transcrita`. Ya cableado con `parseEnumFilter('state', …)` en
  // `inventory.controller.ts` ⇒ ausente ⇒ `200`, fuera de dominio ⇒ `400` con `details.{field,allowed}`,
  // ⛔ sin `echoValue` (eje NUEVO, no de los seis públicos legados). `valid`/`alterno` discriminan dos
  // sets sembrados en estados distintos (bloque (i) del fixture).
  // ==========================================================================================
  { route: 'GET /admin/inventory/sealed-price-status', param: 'state', clazz: 'L', allowed: SEALED_PRICE_STATE_VALUES, valid: 'unmapped', alterno: 'mapped_unpriced', auth: 'admin', echoValue: false },
  // 💰 v1.83 (§M11-SP.5) — `?scope=` de la hoja de precios del sellado, clase **L** (unión pura `on_hand | all`, ⛔ sin
  // columna); su fila de §0-Q punto 4 la escribió el arquitecto con la rev (`API_CONTRACT.md`, tabla de §0-Q) ⇒
  // `transcrita`. ⚠️ El default es `on_hand`, así que `valid` tiene que ser `all` (el que CAMBIA el resultado respecto
  // de no filtrar) y `alterno` `on_hand`. Fixture (k): en el set CEQ1, un producto con pieza en existencia y otro SOLO
  // con precio del dueño ⇒ `all` = 2 filas, `on_hand` (y sin filtro) = 1.
  { route: 'GET /admin/inventory/sealed-price-sheet', param: 'scope', clazz: 'L', allowed: SEALED_PRICE_SHEET_SCOPE_VALUES, valid: 'all', alterno: 'on_hand', auth: 'admin', echoValue: false, extra: (c) => `setId=${c.setId}` },

  // ==========================================================================================
  // ⭐⭐ `EQ-D1` LOTE 2 (este pase) — CINCO ejes de ORDEN/RANGO SIN DINERO que hoy CLAMPABAN en
  // silencio al default (§0-Q punto 6/1 lo prohíbe). Migrados a `parseEnumFilter`: fuera de dominio
  // ⇒ `400` con `details.{field,allowed}`, ausente/vacío ⇒ el default (`200`), ⛔ sin `echoValue`.
  //
  // ⛔ **Van `PENDIENTE-ARQUITECTO`, NO `transcrita`** — al revés que las 4 de EQ-D1 lote 1: aquí el
  // arquitecto **todavía NO ha escrito** su fila de §0-Q punto 4 (son MODOS de la consulta sin enum
  // homónimo en el schema, clase L/ORDEN, y el contrato es del arquitecto por regla 9). El registro
  // dice **lo que son**: conducta YA conforme (medida aquí por HTTP), fila de §0-Q pendiente. Es el
  // mismo patrón que las 6 de la bóveda (`EQ-D0`).
  //
  //  - `?sort=` del índice master set — MISMO dominio (`MASTER_SET_SORT_VALUES`) en sus TRES
  //    consumidores: `/admin/inventory/master-sets`, `/admin/vaults/:userId/master-sets` y
  //    `/vault/master-sets`. Un solo validador (`master-set.service.ts` `sortSummaries`).
  //  - `?sort=` de `/admin/vaults` — dominio propio (`ADMIN_VAULTS_SORT_VALUES`).
  //  - `?range=` de `/vault/portfolio/history` — clase L (unión de literales, `normalizeRange`). Su
  //    respuesta es `{range, points, change}` (⛔ sin `data`/`total`) ⇒ se observa `points`
  //    (`OBS_HISTORY`), igual que el XLSX y `pricing-brackets` declaran su propia observación.
  // ⚠️ Los otros 7 de `SIN_CLASE_DECLARADA` quedan fuera de este lote a propósito: `?report=` ×2 y
  // `graded-estimates/review?reason=` TOCAN DINERO (3 gates aparte), `?sealedSubtype=` de
  // `/catalog/cards` es `D-EQ-3` (frontend primero), y los 3 `?range=` de `value-history` viven en
  // `catalog` (otro work stream — este pase no lo toca).
  // ==========================================================================================
  { route: 'GET /admin/inventory/master-sets', param: 'sort', clazz: 'ORDEN', allowed: MASTER_SET_SORT_VALUES, valid: 'pieces_desc', alterno: 'completion_asc', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/vaults/:userId/master-sets', path: (c) => `/admin/vaults/${c.userId}/master-sets`, param: 'sort', clazz: 'ORDEN', allowed: MASTER_SET_SORT_VALUES, valid: 'pieces_desc', alterno: 'completion_asc', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /vault/master-sets', param: 'sort', clazz: 'ORDEN', allowed: MASTER_SET_SORT_VALUES, valid: 'pieces_desc', alterno: 'completion_asc', auth: 'customer', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  // `q=ceq1-vault` (C-EQ-1-VAULTS, 2026-11-03): la lista es GLOBAL (todos los clientes de la BD, página de 20); sin acotar a los
  // dos clientes propios, el orden de la página 1 dependía de lo que otras suites dejaran en la BD.
  { route: 'GET /admin/vaults', param: 'sort', clazz: 'ORDEN', allowed: ADMIN_VAULTS_SORT_VALUES, valid: 'pieces_desc', alterno: 'name_asc', auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO', extra: () => 'q=ceq1-vault' },
  { route: 'GET /vault/portfolio/history', param: 'range', clazz: 'L', allowed: PORTFOLIO_HISTORY_RANGE_VALUES, valid: 'all', alterno: '5d', obs: OBS_HISTORY, auth: 'customer', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },

  // ==========================================================================================
  // 💰 §AN (API_CONTRACT §15.2) — los ejes de la analítica de ventas: `preset`, `groupBy`, `topSort`, clase **L** (literales
  // en `sales-period.ts`, ⛔ sin enum homónimo). Nacieron `PENDIENTE-ARQUITECTO` (v1.85: sin fila en la tabla de §0-Q punto 4)
  // y pasan a `transcrita` (el default) con AN-1.2: el arquitecto escribió las cinco filas (`API_CONTRACT.md` §0-Q punto 4,
  // medido con `grep 'reports/sales'` el 2026-10-06; commit `50b5faeb`).
  // `groupBy` va con un periodo FIJO (`from`/`to`): con `last7` y hoy domingo, semana y mes podrían dar las mismas filas.
  // ⚠️ El CSV no declara `?topSort=` (no lleva listas: no sería observable; discrepancia con §15.2 enrutada al arquitecto).
  // ==========================================================================================
  { route: 'GET /admin/reports/sales', param: 'preset', clazz: 'L', allowed: SALES_PRESET_VALUES, valid: 'last30', alterno: 'today', obs: OBS_SALES, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/sales', param: 'groupBy', clazz: 'L', allowed: SALES_GROUP_BY_VALUES, valid: 'week', alterno: 'month', obs: OBS_SALES, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/sales', param: 'topSort', clazz: 'L', allowed: SALES_TOP_SORT_VALUES, valid: 'pieces', alterno: 'net', obs: OBS_SALES, auth: 'admin', echoValue: false },
  // §REPORTES-CEO F2a — `kind` (periodo anterior = mismo tramo): con 1..7 de marzo `month` compara contra 1..7 de feb, `span` contra 22..28.
  { route: 'GET /admin/reports/sales', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_SALES, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07' },
  { route: 'GET /admin/finance/pnl', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_PNL, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07' },
  // ⭐ §LECTURA (API_CONTRACT_LECTURA §2): las tres rutas del asistente llaman al MISMO servicio que el panel ⇒ los MISMOS ejes y literales (`sales-period.ts`), clase L, con el token `finance-reader`.
  // ⚠️ SIN fila propia en la tabla de §0-Q punto 4 ⇒ `PENDIENTE-ARQUITECTO`. `mas-vendido` no declara `groupBy`/`kind` (§2): solo `preset` y `topSort`.
  { route: 'GET /lectura/ventas', param: 'preset', clazz: 'L', allowed: SALES_PRESET_VALUES, valid: 'last30', alterno: 'today', obs: OBS_SALES, auth: 'lectura', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /lectura/ventas', param: 'groupBy', clazz: 'L', allowed: SALES_GROUP_BY_VALUES, valid: 'week', alterno: 'month', obs: OBS_SALES, auth: 'lectura', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10', filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /lectura/ventas', param: 'topSort', clazz: 'L', allowed: SALES_TOP_SORT_VALUES, valid: 'pieces', alterno: 'net', obs: OBS_SALES, auth: 'lectura', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /lectura/ventas', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_SALES, auth: 'lectura', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07', filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /lectura/finanzas', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_LEC_FIN, auth: 'lectura', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07', filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /lectura/mas-vendido', param: 'preset', clazz: 'L', allowed: SALES_PRESET_VALUES, valid: 'last30', alterno: 'today', obs: OBS_TOP, auth: 'lectura', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /lectura/mas-vendido', param: 'topSort', clazz: 'L', allowed: SALES_TOP_SORT_VALUES, valid: 'pieces', alterno: 'net', obs: OBS_TOP, auth: 'lectura', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  // §LECTURA-2 lote A: dominios cerrados de `inventario` (API_CONTRACT_LECTURA_2 §4); clase ratificada en el anexo (`transcrita`).
  { route: 'GET /lectura/inventario', param: 'tipo', clazz: 'L', allowed: INVENTARIO_TIPOS, valid: 'sellado', alterno: 'cartas', obs: OBS_INV, auth: 'lectura', echoValue: false },
  { route: 'GET /lectura/inventario', param: 'sinCosto', clazz: 'L', allowed: INVENTARIO_SIN_COSTO, valid: 'true', alterno: 'false', obs: OBS_INV, auth: 'lectura', echoValue: false },
  { route: 'GET /lectura/inventario', param: 'orden', clazz: 'ORDEN', allowed: INVENTARIO_ORDENES, valid: 'nombre', alterno: 'disponibles', obs: OBS_INV, auth: 'lectura', echoValue: false },
  // 💰 §REPORTES-CEO F2b (API_CONTRACT_REPORTES §3): clase L como sus hermanas de ventas y del P&L plano; `from`/`to`/`count`/`asOf` son fechas y un entero (no enums).
  { route: 'GET /admin/reports/finance/pnl', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_FIN_PNL, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07' },
  { route: 'GET /admin/reports/finance/pnl/series', param: 'groupBy', clazz: 'L', allowed: SERIES_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_FIN_SERIES, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-14' },
  { route: 'GET /admin/reports/finance/pnl/series', param: 'line', clazz: 'L', allowed: SERIES_LINE_VALUES, valid: 'raw', alterno: 'sealed', obs: OBS_FIN_SERIES, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07&groupBy=day' },
  // 💰 §REPORTES-A (API_CONTRACT_REPORTES_A §2 y §6): `area` (7 áreas; ausente = `junta`) y `kind` del titular, `kind` de `buylist/profit` y `groupBy` (`day|week`) de `buylist/series`. Clase L; sin fila propia en §0-Q aún (como F2b): se anota para el arquitecto en STATUS.
  { route: 'GET /admin/reports/headline', param: 'area', clazz: 'L', allowed: HEADLINE_AREAS, valid: 'finanzas', alterno: 'inventario', obs: OBS_HEADLINE, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07' },
  { route: 'GET /admin/reports/headline', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_HEADLINE, auth: 'admin', echoValue: false, extra: () => 'area=junta&from=2021-03-01&to=2021-03-07' },
  { route: 'GET /admin/reports/buylist/profit', param: 'kind', clazz: 'L', allowed: PERIOD_KIND_VALUES, valid: 'month', alterno: 'span', obs: OBS_BUYLIST_PROFIT, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-07' },
  { route: 'GET /admin/reports/buylist/series', param: 'groupBy', clazz: 'L', allowed: BUYLIST_SERIES_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_FIN_SERIES, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-14' },
  { route: 'GET /admin/reports/sales/export.csv', param: 'preset', clazz: 'L', allowed: SALES_PRESET_VALUES, valid: 'last30', alterno: 'today', obs: OBS_SALES_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/sales/export.csv', param: 'groupBy', clazz: 'L', allowed: SALES_GROUP_BY_VALUES, valid: 'week', alterno: 'month', obs: OBS_SALES_CSV, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },

  // 💰 §REPORTES-TABLERO (API_CONTRACT_REPORTES_TABLERO §1 y _2 §4/§7): ejes de dominio cerrado de los tableros y del export. Clase L.
  { route: 'GET /admin/reports/finance/dashboard', param: 'groupBy', clazz: 'L', allowed: DASH_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/finance/dashboard', param: 'compare', clazz: 'L', allowed: DASH_COMPARE_VALUES, valid: 'year', alterno: 'prev', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/finance/dashboard', param: 'line', clazz: 'L', allowed: DASH_LINE_VALUES, valid: 'raw', alterno: 'sealed', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/purchases/dashboard', param: 'groupBy', clazz: 'L', allowed: DASH_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/purchases/dashboard', param: 'compare', clazz: 'L', allowed: DASH_COMPARE_VALUES, valid: 'year', alterno: 'prev', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/purchases/dashboard', param: 'line', clazz: 'L', allowed: DASH_LINE_VALUES, valid: 'raw', alterno: 'sealed', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/inventory/dashboard', param: 'groupBy', clazz: 'L', allowed: DASH_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/inventory/dashboard', param: 'compare', clazz: 'L', allowed: DASH_COMPARE_VALUES, valid: 'year', alterno: 'prev', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/inventory/dashboard', param: 'line', clazz: 'L', allowed: DASH_LINE_VALUES, valid: 'raw', alterno: 'sealed', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/operations/dashboard', param: 'groupBy', clazz: 'L', allowed: DASH_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/operations/dashboard', param: 'compare', clazz: 'L', allowed: DASH_COMPARE_VALUES, valid: 'year', alterno: 'prev', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/marketing/dashboard', param: 'groupBy', clazz: 'L', allowed: DASH_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/marketing/dashboard', param: 'compare', clazz: 'L', allowed: DASH_COMPARE_VALUES, valid: 'year', alterno: 'prev', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/marketing/dashboard', param: 'origin', clazz: 'L', allowed: [...DASH_ORIGINS, 'all'], valid: 'google', alterno: 'ai', obs: OBS_DASH, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/export.xlsx', param: 'report', clazz: 'L', allowed: EXPORT_REPORT_VALUES, valid: 'finance', alterno: 'operations', obs: OBS_BOOK, observa: readBook, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/export.xlsx', param: 'groupBy', clazz: 'L', allowed: DASH_GROUP_BY_VALUES, valid: 'week', alterno: 'day', obs: OBS_BOOK, observa: readBook, auth: 'admin', echoValue: false, extra: () => 'from=2021-01-20&to=2021-03-10' },
  { route: 'GET /admin/reports/export.xlsx', param: 'compare', clazz: 'L', allowed: DASH_COMPARE_VALUES, valid: 'year', alterno: 'prev', obs: OBS_BOOK, observa: readBook, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },
  { route: 'GET /admin/reports/export.xlsx', param: 'line', clazz: 'L', allowed: DASH_LINE_VALUES, valid: 'raw', alterno: 'sealed', obs: OBS_BOOK, observa: readBook, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31&report=finance' },
  { route: 'GET /admin/reports/export.xlsx', param: 'locale', clazz: 'L', allowed: ['es', 'en'], valid: 'en', alterno: 'es', obs: OBS_BOOK, observa: readBook, auth: 'admin', echoValue: false, extra: () => 'from=2021-03-01&to=2021-03-31' },

  // ==========================================================================================
  // 💰 rev v1.86⟨accesorios⟩ (§AC.3 «`category` ∈ enum, si no ⇒ `400 VALIDATION_ERROR`»; §AC.11 `?category=`) — clase **E**
  // derivada de `enum AccessoryCategory` (`rg 'enum AccessoryCategory' schema.prisma` ⇒ 1: si existe la columna, existe la
  // clase E y ⛔ no se transcribe). Nacieron `PENDIENTE-ARQUITECTO` (§83.ceq1) y pasan a `transcrita` (el default) con la
  // errata v1.86.5: el arquitecto escribió sus filas en §0-Q punto 4 (commit `179d8163`). ⛔ Sin `echoValue`: ejes nuevos,
  // el público incluido. Fixture (n): dos accesorios ACTIVOS `CEQ1-` de `sleeves`, uno de `playmats` y uno INACTIVO agotado
  // de `binders` ⇒ sin filtro ≠ `playmats` ≠ `sleeves`.
  // 💰 v1.86.5 — `?active=` y `?soldOut=` del panel: clase **L** `true | false` (canónico en §AC.11), ⛔ no banderas
  // (`NO_ENUM_POR_RUTA` ya no los lista). `active=false` y `soldOut=true` devuelven solo la fila inactiva agotada del fixture.
  // ==========================================================================================
  { route: 'GET /accessories', param: 'category', clazz: 'E', allowed: Object.values(AccessoryCategory), valid: 'playmats', alterno: 'sleeves', obs: OBS_ACCESORIOS, auth: 'public', echoValue: false },
  { route: 'GET /admin/accessories', param: 'category', clazz: 'E', allowed: Object.values(AccessoryCategory), valid: 'playmats', alterno: 'sleeves', obs: OBS_ACCESORIOS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/accessories', param: 'active', clazz: 'L', allowed: ACCESSORY_BOOLEAN_FILTER_VALUES, valid: 'false', alterno: 'true', obs: OBS_ACCESORIOS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/accessories', param: 'soldOut', clazz: 'L', allowed: ACCESSORY_BOOLEAN_FILTER_VALUES, valid: 'true', alterno: 'false', obs: OBS_ACCESORIOS, auth: 'admin', echoValue: false },

  // ==========================================================================================
  // 💰 rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH.8) — `?sort=` (clase L, dicho en la línea del endpoint) y `?dir=` de la lista de
  // compra del dueño y de su CSV (las MISMAS dos claves, «los mismos»). Nacieron `PENDIENTE-ARQUITECTO` (BACKEND_NOTES §84.3)
  // y pasan a `transcrita` (el default) con la errata v1.88⟨release-s7⟩: el arquitecto escribió sus cuatro filas en §0-Q
  // punto 4 (BACKEND_NOTES §85). Fixture (m): tres cartas CEQ1-WSH con demanda 3/2/1 y mercado 100/3000/1000 ⇒
  // el orden por defecto (`wanted` ↓) ≠ `market` ↓, y `dir=asc` ≠ `desc`.
  // ==========================================================================================
  { route: 'GET /admin/reports/wishlist-demand', param: 'sort', clazz: 'L', allowed: WISHLIST_DEMAND_SORTS, valid: 'market', alterno: 'wanted', obs: OBS_WISHLIST, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/wishlist-demand', param: 'dir', clazz: 'L', allowed: WISHLIST_DEMAND_DIRS, valid: 'asc', alterno: 'desc', obs: OBS_WISHLIST, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/wishlist-demand/export.csv', param: 'sort', clazz: 'L', allowed: WISHLIST_DEMAND_SORTS, valid: 'market', alterno: 'wanted', obs: OBS_WISHLIST_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/wishlist-demand/export.csv', param: 'dir', clazz: 'L', allowed: WISHLIST_DEMAND_DIRS, valid: 'asc', alterno: 'desc', obs: OBS_WISHLIST_CSV, auth: 'admin', echoValue: false },
  // ⭐ C-EQ-1 §DEMANDA (API_CONTRACT_DEMANDA §1, dc4c049e) — `sort`/`dir` = clase ORDEN (§0-Q punto 6; la clase la decidió el arquitecto en el anexo ⇒ `transcrita`, no suma pendientes) y `limit` = ORDEN con cota numérica 1..`DEMAND_LIMIT_MAX`
  // (dominio declarado = los enteros `'1'..'200'` como tokens: no se crea clase nueva). El CSV IGNORA `limit` (el controller no lo declara) ⇒ solo dos filas allí. Fixture
  // (m): las MISMAS tres cartas CEQ1-WSH (score 9/6/3, mercado 100/3000/1000) ⇒ `sort=market` ≠ `score` y `limit=1` ≠ el default.
  { route: 'GET /admin/reports/demand-gaps', param: 'sort', clazz: 'ORDEN', allowed: DEMAND_SORTS, valid: 'market', alterno: 'wishlist', obs: OBS_DEMAND, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/demand-gaps', param: 'dir', clazz: 'ORDEN', allowed: DEMAND_DIRS, valid: 'asc', alterno: 'desc', obs: OBS_DEMAND, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/demand-gaps', param: 'limit', clazz: 'ORDEN', allowed: DEMAND_LIMIT_VALUES, valid: '1', alterno: '2', obs: OBS_DEMAND, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/demand-gaps/export.csv', param: 'sort', clazz: 'ORDEN', allowed: DEMAND_SORTS, valid: 'market', alterno: 'wishlist', obs: OBS_WISHLIST_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/reports/demand-gaps/export.csv', param: 'dir', clazz: 'ORDEN', allowed: DEMAND_DIRS, valid: 'asc', alterno: 'desc', obs: OBS_WISHLIST_CSV, auth: 'admin', echoValue: false },

  // ==========================================================================================
  // ⭐ C-EQ-1 v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.15 + §0-Q punto 4) — el PANEL del Card Show. NUEVE
  // ejes de dominio cerrado que el escáner ve y que HASTA HOY se IGNORABAN en silencio (status/type/day) o
  // se CLAMPABAN a `leads` (form-token). El arquitecto escribió sus filas en §0-Q punto 4 (contrato en
  // `cb83a81`) ⇒ entran `transcrita` (el default) y ⛔ NO suben el conteo PENDIENTE-ARQUITECTO.
  //
  //  - `?status=` de leads/players es clase **R**: el panel NUNCA muestra `pending` ⇒ su dominio aceptado
  //    es el enum MENOS `pending` (`CARD_SHOW_*_STATUS_FILTER_VALUES`). `?status=pending` ⇒ 400, como
  //    cualquier otro valor fuera del subconjunto.
  //  - `?type=` (E, `CardShowLeadType`) y `?day=` (E, `CardShowDay`) derivan su dominio del enum.
  //  - `?purpose=` de form-token (L, `FORM_PURPOSES`) tiene DEFAULT propio `leads`: ausente/vacío ⇒ `leads`
  //    (no «no filtra»), así que `valid`/`alterno` se eligen con `players` primero para que `filtra` sea
  //    observable contra la base (= `leads`).
  //  - Fixture (q): dos leads confirmados (merchant·new / sponsor·contacted) y dos players confirmados
  //    (sat·confirmed / sun·waitlist). ⛔ sin `echoValue` (ejes nuevos, el público incluido).
  //  - Los CSV se observan como TEXTO (`OBS_CARDSHOW_CSV`); el form-token por su propósito (`OBS_FORM_TOKEN`).
  // ==========================================================================================
  { route: 'GET /admin/card-show/leads', param: 'type', clazz: 'E', allowed: Object.values(CardShowLeadType), valid: 'merchant', alterno: 'sponsor', auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/players', param: 'day', clazz: 'E', allowed: Object.values(CardShowDay), valid: 'sat', alterno: 'sun', auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/leads/export.csv', param: 'type', clazz: 'E', allowed: Object.values(CardShowLeadType), valid: 'merchant', alterno: 'sponsor', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/players/export.csv', param: 'day', clazz: 'E', allowed: Object.values(CardShowDay), valid: 'sat', alterno: 'sun', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  // §CARDSHOW-EVENTOS entrega 1 — directorio de contactos (`GET /admin/card-show/contacts[/export.csv]`). `?status=` de leads/players YA NO
  // EXISTE (se ignora sin declararse: «Estado» fuera de todo). Fixture (q2): tres contactos `CEQ1 …` sobre el evento legado.
  { route: 'GET /admin/card-show/contacts', param: 'type', clazz: 'R', allowed: CONTACT_TYPES, valid: 'merchant', alterno: 'sponsor', obs: OBS_CONTACTS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts', param: 'notices', clazz: 'R', allowed: NOTICES_FILTER_VALUES, valid: 'yes', alterno: 'no', obs: OBS_CONTACTS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts', param: 'followUp', clazz: 'R', allowed: FOLLOW_UP_FILTER_VALUES, valid: 'none', alterno: 'contacted', extra: () => 'eventId=cs-event-2026-12', obs: OBS_CONTACTS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts/export.csv', param: 'type', clazz: 'R', allowed: CONTACT_TYPES, valid: 'merchant', alterno: 'sponsor', extra: () => 'purpose=other&purposeNote=ceq1', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts/export.csv', param: 'notices', clazz: 'R', allowed: NOTICES_FILTER_VALUES, valid: 'yes', alterno: 'no', extra: () => 'purpose=other&purposeNote=ceq1', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts/export.csv', param: 'followUp', clazz: 'R', allowed: FOLLOW_UP_FILTER_VALUES, valid: 'none', alterno: 'contacted', extra: () => 'eventId=cs-event-2026-12&purpose=other&purposeNote=ceq1', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  // §CARDSHOW-RECUPERA CSR-25 (API_CONTRACT_CARDSHOW_RECUPERA, «Clase C-EQ-1», 6327afb5; `transcrita`): `kind` clase L (`attendee|vendor|sponsor|none`; `none` no es del enum Prisma), como `kind` de PISO_COSTO.
  // §CS-CONTACTOS-ORDEN CSC-5 (API_CONTRACT_CS_CONTACTOS_Y_SSR §A1; `transcrita`): `sort` = ORDEN. Fixture: los tres `CEQ1` se crean con `createdAt` explícito ⇒ por fecha [Gama, Beta, Alfa] ≠ por nombre [Alfa, Beta, Gama].
  { route: 'GET /admin/card-show/contacts', param: 'sort', clazz: 'ORDEN', allowed: CONTACT_SORT_VALUES, valid: 'name', alterno: 'recent', obs: OBS_CONTACTS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts/export.csv', param: 'sort', clazz: 'ORDEN', allowed: CONTACT_SORT_VALUES, valid: 'name', alterno: 'recent', extra: () => 'purpose=other&purposeNote=ceq1', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts', param: 'kind', clazz: 'L', allowed: KIND_FILTER_VALUES, valid: 'vendor', alterno: 'none', obs: OBS_CONTACTS, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/contacts/export.csv', param: 'kind', clazz: 'L', allowed: KIND_FILTER_VALUES, valid: 'vendor', alterno: 'none', extra: () => 'purpose=other&purposeNote=ceq1', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  // §BOVEDA-WA-ACC 2.6f (BWA-42, `transcrita`: API_CONTRACT_BOVEDA_WA_ACC_2 §2.6f): `state` clase L (`offered|refunded|closed`); ausente o vacío ⇒ `offered`; fuera de dominio ⇒ 400 {field, allowed}.
  { route: 'GET /admin/vault-accessory-missing', param: 'state', clazz: 'L', allowed: ['offered', 'refunded', 'closed'], valid: 'refunded', alterno: 'closed', obs: OBS_VAM, auth: 'admin', echoValue: false },
  // `purpose` es SELECTOR (§0-Q punto 6-bis): obligatorio, sin «todos». Dos finalidades dan CSV con columnas distintas.
  { route: 'GET /admin/card-show/contacts/export.csv', param: 'purpose', clazz: 'SELECTOR', allowed: EXPORT_PURPOSES, valid: 'notices', alterno: 'event_logistics', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  // §CARDSHOW-BOLETOS §11 (E3) — «Asistentes» y su CSV. Clases del arquitecto (`transcrita`: API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS, «Asistentes»). Fixture (q3).
  { route: CS_ATT_ROUTE, path: CS_ATT_PATH, param: 'kind', clazz: 'E', allowed: ATTENDEE_KINDS, valid: 'pass', alterno: 'day', obs: OBS_ATTENDEES, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_ROUTE, path: CS_ATT_PATH, param: 'tier', clazz: 'E', allowed: ATTENDEE_TIERS, valid: 'early', alterno: 'day', obs: OBS_ATTENDEES, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_ROUTE, path: CS_ATT_PATH, param: 'origin', clazz: 'E', allowed: ATTENDEE_ORIGINS, valid: 'door', alterno: 'online', obs: OBS_ATTENDEES, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_ROUTE, path: CS_ATT_PATH, param: 'arrived', clazz: 'L', allowed: ATTENDEE_ARRIVED, valid: 'yes', alterno: 'no', obs: OBS_ATTENDEES, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_CSV_ROUTE, path: CS_ATT_CSV_PATH, param: 'kind', clazz: 'E', allowed: ATTENDEE_KINDS, valid: 'pass', alterno: 'day', obs: OBS_CARDSHOW_CSV, extra: () => 'purpose=event_logistics', prepare: csAttSinTope, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_CSV_ROUTE, path: CS_ATT_CSV_PATH, param: 'tier', clazz: 'E', allowed: ATTENDEE_TIERS, valid: 'early', alterno: 'day', obs: OBS_CARDSHOW_CSV, extra: () => 'purpose=event_logistics', prepare: csAttSinTope, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_CSV_ROUTE, path: CS_ATT_CSV_PATH, param: 'origin', clazz: 'E', allowed: ATTENDEE_ORIGINS, valid: 'door', alterno: 'online', obs: OBS_CARDSHOW_CSV, extra: () => 'purpose=event_logistics', prepare: csAttSinTope, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: CS_ATT_CSV_ROUTE, path: CS_ATT_CSV_PATH, param: 'arrived', clazz: 'L', allowed: ATTENDEE_ARRIVED, valid: 'yes', alterno: 'no', obs: OBS_CARDSHOW_CSV, extra: () => 'purpose=event_logistics', prepare: csAttSinTope, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  // `purpose` SELECTOR: en esta descarga las dos finalidades dan el MISMO archivo; su único efecto es la bitácora, y es lo que se observa.
  { route: CS_ATT_CSV_ROUTE, path: CS_ATT_CSV_PATH, param: 'purpose', clazz: 'SELECTOR', allowed: EXPORT_PURPOSES, valid: 'notices', alterno: 'event_logistics', obs: OBS_CARDSHOW_CSV, prepare: csAttSinTope, observa: csAttFinalidad, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  // §CARDSHOW-EVENTOS E2 (FORMAS §6-bis): `as` de la vista previa de la página pública = SELECTOR cerrado `before|on_sale|live|after`; ausente/vacío/fuera ⇒ 400 {field, allowed}.
  { route: 'GET /admin/card-show/events/:id/page/preview', path: () => '/admin/card-show/events/cs-event-2026-12/page/preview', param: 'as', clazz: 'SELECTOR', allowed: ['before', 'on_sale', 'live', 'after'], valid: 'before', alterno: 'after', obs: OBS_PAGE_STAGE, auth: 'admin', echoValue: false, filaEn0Q: 'transcrita' },
  { route: 'GET /card-show/form-token', param: 'purpose', clazz: 'L', allowed: FORM_PURPOSES, valid: 'players', alterno: 'leads', obs: OBS_FORM_TOKEN, auth: 'public', echoValue: false },

  // ==========================================================================================
  // ⭐ C-EQ-1 v1.104⟨ceq1-mkt⟩ (§0-Q punto 4 filas v1.104 + nota `CEQ-MKT-1`, ARCHITECTURE §4.37.1-b, `D-EQ-5`) — los
  // seis huérfanos de dominio cerrado que midió QA. Todos `transcrita` (sus filas existen en §0-Q punto 4).
  //  - `?pantalla=` ×3 y `?format=`: SELECTOR (punto 6-bis), clase L, dominio = el literal junto al call-site
  //    (`MARKETING_SCREENS`, `MARKETING_EXPORT_FORMATS`), con su paridad contrato↔literal abajo. Periodo fijo
  //    (`MKT_PERIOD`). `aggregates` con el token `marketing-reader` (sesión ⇒ 401); `panel`/`export` con sesión.
  //  - `?game=` de `/admin/card-show/players` y de su CSV: clase E (`CardShowGame`), fila desde v1.96 M-84 que nadie
  //    transcribió. Fixture (q): el jugador LIGERO P3 (`shardbugs`) ⇒ `shardbugs` ≠ base ≠ `pokemon`.
  // ==========================================================================================
  { route: 'GET /admin/marketing/aggregates', param: 'pantalla', clazz: 'SELECTOR', allowed: MARKETING_SCREENS, valid: 'a', alterno: 'b', obs: OBS_MKT_SCREEN, extra: MKT_PERIOD, auth: 'marketing', echoValue: false },
  { route: 'GET /admin/marketing/panel', param: 'pantalla', clazz: 'SELECTOR', allowed: MARKETING_SCREENS, valid: 'a', alterno: 'b', obs: OBS_MKT_SCREEN, extra: MKT_PERIOD, auth: 'admin', echoValue: false },
  { route: 'GET /admin/marketing/export', param: 'pantalla', clazz: 'SELECTOR', allowed: MARKETING_SCREENS, valid: 'a', alterno: 'b', obs: OBS_MKT_CSV, extra: () => `format=csv&${MKT_PERIOD()}`, auth: 'admin', echoValue: false },
  // PSA-ACABADO (contrato §4, C-EQ-1): `finish` del DELETE de estimados = SELECTOR (sin «todos» ni default), dominio `Finish`.
  // Fila del contrato todavía no está en la tabla de §0-Q punto 4 del archivo congelado ⇒ PENDIENTE-ARQUITECTO.
  { route: 'DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue', method: 'DELETE', path: (c) => `/admin/pricing/graded-estimates/${c.geCardId}/10`, prepare: sembrarEstimadosGe, param: 'finish', clazz: 'SELECTOR', allowed: Object.values(Finish), valid: 'normal', alterno: 'holofoil', obs: OBS_GE_DELETE, auth: 'admin', echoValue: false, filaEn0Q: 'PENDIENTE-ARQUITECTO' },
  { route: 'GET /admin/marketing/export', param: 'format', clazz: 'SELECTOR', allowed: MARKETING_EXPORT_FORMATS, valid: 'csv', alterno: 'xlsx', obs: OBS_MKT_FORMAT, extra: () => `pantalla=a&${MKT_PERIOD()}`, auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/players', param: 'game', clazz: 'E', allowed: Object.values(CardShowGame), valid: 'shardbugs', alterno: 'pokemon', auth: 'admin', echoValue: false },
  { route: 'GET /admin/card-show/players/export.csv', param: 'game', clazz: 'E', allowed: Object.values(CardShowGame), valid: 'shardbugs', alterno: 'pokemon', obs: OBS_CARDSHOW_CSV, auth: 'admin', echoValue: false },
  // 💰 v1.110⟨descuentos⟩ (§DSC.7; filas de §0-Q punto 4 escritas por el arquitecto ⇒ `transcrita`): la lista de códigos del
  // dueño. `status` E (`DiscountCodeStatus`, `enum-values.ts`); `state` L (partición computada, ⛔ sin columna). Fixture (r).
  { route: 'GET /admin/discount-codes', param: 'status', clazz: 'E', allowed: Object.values(DiscountCodeStatus), valid: 'paused', alterno: 'active', auth: 'admin', echoValue: false },
  { route: 'GET /admin/discount-codes', param: 'state', clazz: 'L', allowed: DISCOUNT_CODE_STATE_FILTER_VALUES, valid: 'expired', alterno: 'scheduled', auth: 'admin', echoValue: false },
  // ⭐ §PISO-COSTO F3 (API_CONTRACT_PISO_COSTO §4 «Clase de @Query»; fila `transcrita`): `status` y `kind` del listado único del freno por costo. Clase L (unión
  // de literales `blocked|released|all` y `sku|piece|all`, no enum Prisma); vacío ≡ ausente ⇒ `all`; otro ⇒ 422 `VALIDATION_ERROR` con `field`/`allowed`.
  // Fixture (s): dos filas `CostFloorSku` (una `blocked`, una `released`) y NINGUNA pieza con precio del dueño ⇒ `kind=piece` da lista vacía y `kind=sku` las dos.
  { route: 'GET /admin/cost-floor/skus', param: 'status', clazz: 'L', allowed: COST_FLOOR_STATUS_FILTERS, valid: 'blocked', alterno: 'released', obs: OBS_COST_FLOOR, auth: 'admin', echoValue: false },
  { route: 'GET /admin/cost-floor/skus', param: 'kind', clazz: 'L', allowed: COST_FLOOR_KIND_FILTERS, valid: 'piece', alterno: 'sku', obs: OBS_COST_FLOOR, auth: 'admin', echoValue: false },
];

/**
 * `GET /admin/orders` ⇒ `/admin/orders` (el arnés ya antepone `/api/v1`). Si la fila declara `path`,
 * manda ése: `route` lleva el `:userId` literal porque es la llave del censo, no una URL.
 */
const pathOf = (row: AxisRow, ctx: Ctx) =>
  row.path ? row.path(ctx) : row.route.slice(row.route.indexOf(' ') + 1);

function url(row: AxisRow, ctx: Ctx, value: string): string {
  const extra = row.extra ? `${row.extra(ctx)}&` : '';
  return `${pathOf(row, ctx)}?${extra}${row.param}=${value}`;
}

const idOf = (row: AxisRow) => `${row.route}?${row.param}=`;

/** Las filas que SÍ se exigen en una propiedad dada (las demás van al bloque de excepciones). */
const exigidas = (p: Propiedad) => REGISTRO.filter((r) => !r.excepciones?.[p]).map((r) => [idOf(r), r] as const);
/** Las filas con excepción MEDIDA en esa propiedad: se fija su conducta de HOY. */
const exceptuadas = (p: Propiedad) => REGISTRO.filter((r) => r.excepciones?.[p]).map((r) => [idOf(r), r] as const);

const LARGO = 'A'.repeat(5000);
const BASURA = 'no_soy_un_token_valido';

/**
 * ⭐⭐ **EL FIXTURE DE `C-EQ-1` — sin él, «filtra» no se puede medir y el verde es por OMISIÓN.**
 *
 * ### De dónde sale (medido el 2026-09-13 sobre BD virgen, antes de escribirlo)
 * Se recorrieron los **26** ejes que el registro tenía entonces, contando el resultado **sin
 * filtrar** y el de **cada** token de su dominio. Ocho devolvían **cero filas con y sin filtro**, así
 * que la mutación *«valida y tira el valor»* era **invisible** en ellos por construcción — incluido
 * `?origin=`, que es justo donde QA plantó `QA-M3`. Con la siembra de abajo quedaron **26/26
 * medibles**; las **6 de la bóveda** entraron después (`EQ-D0`) con su propia siembra (bloque `f`),
 * y las mide el mismo bucle de propiedades. Total hoy: **32/32**, sin marcas de «no medible».
 *
 * ⚠️ El total NO se afirma aquí: lo fija el trinquete con un literal (`R3`).
 *
 * ### Reglas que se respetan aquí, y por qué
 *  - **Se siembra lo MÍNIMO y se nombra**: todo lo que crea lleva el prefijo `CEQ1-` (o el
 *    `externalId` `ceq1-fixture-set`), así que `limpiarFixture` puede barrerlo **sin adivinar**.
 *  - **Es idempotente**: limpia ANTES de crear. Una corrida que se cayó a mitad no envenena la
 *    siguiente — y este proyecto ya pagó una contaminación de fixture entre specs (`vault-shipments`).
 *  - **Set PROPIO, no el del seed**: `?origin=` necesita `SealedProduct`s, y colgarlos del set del
 *    fixture compartido volteaba su `needsSync` a `false` para todas las demás suites. Un set propio
 *    no le cambia el mundo a nadie.
 *  - ⛔ **No toca dinero de nadie**: filas nuevas, propias y efímeras; ningún `update` sobre datos
 *    del seed.
 */
const CEQ1_SET_EXTERNAL_ID = 'ceq1-fixture-set';
const CEQ1_SEALED_PRODUCT_IDS = [990001, 990002];
const CEQ1_BOUNTY_PRICES = [50_000, 900_000];
// ⭐ `EQ-D2` — DOS sets propios para `GET /admin/inventory/sealed-price-status?state=`: uno `unmapped`
//    (producto con grupo NO enlazado) y otro `mapped_unpriced` (grupo enlazado vía `SealedSetGroup`
//    pero sin precio gateado — sets sintéticos sin cartas ⇒ sin ancla ⇒ sin precio, §10 money-safe).
//    `releaseDate` en el futuro lejano para que dominen la página 1 (orden `releaseDate desc`) y la
//    huella de `?state=` sea observable con independencia de cuántos sets tenga el seed.
const CEQ1_PRICE_SET_EXTERNAL_IDS = ['ceq1-price-unmapped', 'ceq1-price-mapped'];
const CEQ1_PRICE_PRODUCT_IDS = [990201, 990202];
const CEQ1_PRICE_MAPPED_GROUP_ID = 990302;
// ⭐ `EQ-D1` LOTE 2 — DOS sets propios con cartas para que el índice master set del CLIENTE reordene:
//    A (viejo, 1 carta, 3 piezas ⇒ pieces=3/completion=100%) y B (nuevo, 3 cartas, 1 pieza ⇒
//    pieces=1/completion=33%). `release_desc`=[B,A], `pieces_desc`=[A,B] (⇒ `valid` cambia el orden),
//    `completion_asc`=[B,A] (⇒ discrimina de `pieces_desc`). Cartas con `externalId` prefijo `CEQ1-`.
const CEQ1_MS_SET_EXTERNAL_IDS = ['ceq1-ms-antiguo', 'ceq1-ms-nuevo'];
// ⭐ `EQ-D1` LOTE 2 — `GET /admin/vaults?sort=`: DOS clientes propios SIN precio (valor 0) para que el
//    orden reordene entre `value_desc` (empata por nombre), `pieces_desc` y `name_asc`. `AAA` (1 pieza)
//    y `ZZZ` (5 piezas): value_desc/name_asc=[AAA,ZZZ], pieces_desc=[ZZZ,AAA]. Al ser propios y de valor
//    0, su reordenamiento es observable con independencia de qué clientes traiga el seed.
const CEQ1_VAULT_CUSTOMER_EMAILS = ['ceq1-vault-aaa@ceq1.local', 'ceq1-vault-zzz@ceq1.local'];
// ⭐ `EQ-D1` LOTE 2 — `GET /vault/portfolio/history?range=`: TRES snapshots del cliente a −100/−10/−2
//    días ⇒ `all`=3 puntos, `1m`=2, `5d`=1. Valores sentinela para barrer sin adivinar (⛔ el modelo
//    no tiene campo de texto que marcar).
const CEQ1_SNAPSHOT_CENTS = [990_010, 990_020, 990_030];
// ⭐ `C-EQ-1` v1.91⟨precios⟩ (M-75, §PRE.E) — `GET /admin/pricing/review-queue?status=`/`?axis=`: CUATRO
//   `PriceReviewCase` propios con `proposedMxnCents` sentinela (barrido por ese valor en `limpiarFixture`,
//   sin tocar casos ajenos). open(sell)+open(buy) para que la base (status default = open) traiga dos y
//   `?axis=sell|buy` discrimine; accepted+kept para que `?status=accepted|kept` difieran de la base y
//   entre sí.
const CEQ1_REVIEW_PROPOSED = [990_401, 990_402, 990_403, 990_404];
// ⭐ C-EQ-1 §SPEI-NADA-SALE-SOLO — cuatro `SpeiExcess` propios (Customer sentinela `cus_ceq1_*`): open/excess, open/late, resolved, returned.
const CEQ1_SPEI_CUSTOMERS = ['cus_ceq1_a', 'cus_ceq1_b', 'cus_ceq1_c', 'cus_ceq1_d'];

/** ⭐ (h) §M4-SHIP — el helper del stream que sembró los siete ejes; se limpia por ids en `limpiarFixture`. */
let prep: ShipPrepDb | null = null;

async function limpiarFixture(h: E2EHarness): Promise<void> {
  if (prep) {
    await prep.cleanup();
    prep = null;
  }
  await h.prisma.dispute.deleteMany({ where: { description: { startsWith: 'CEQ1-' } } });
  // (l) 💰 D2g — los avisos del panel (fila de PRUEBA: el censo `C-GAS-1` mide `src/`, no las suites).
  await h.prisma.spendAlert.deleteMany({ where: { dedupKey: { startsWith: 'ceq1:' } } });
  // ⚠️ El envío `guest_direct_ship` (`EQ-D1` · `?kind=`) cuelga de un Order con `onDelete: Restrict`,
  //    así que el envío se borra ANTES que su orden.
  await h.prisma.shipmentVaultAccessoryLine.deleteMany({ where: { shipmentRequest: { carrier: { startsWith: 'CEQ1-' } } } });
  await h.prisma.shipmentRequest.deleteMany({ where: { carrier: { startsWith: 'CEQ1-' } } });
  await h.prisma.order.deleteMany({ where: { orderNumber: { startsWith: 'CEQ1-' } } });
  // ⭐ `EQ-D1` · `?scope=` — filas de auditoría sembradas para medir `target` vs `actor`.
  await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'CEQ1-' } } });
  // ⭐ `C-EQ-1` v1.91⟨precios⟩ — los casos de revisión del candado, por `proposedMxnCents` sentinela.
  await h.prisma.priceReviewCase.deleteMany({ where: { proposedMxnCents: { in: CEQ1_REVIEW_PROPOSED } } });
  await h.prisma.speiExcess.deleteMany({ where: { stripeCustomerId: { in: CEQ1_SPEI_CUSTOMERS } } });
  // ⭐ §PISO-COSTO F3 — los dos SKU del fixture (s), por prefijo de `skuKey`.
  await h.prisma.costFloorSku.deleteMany({ where: { skuKey: { startsWith: 'CEQ1-CF-' } } });
  await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: 'CEQ1-' } } });
  // §BOUNTY-SUGERENCIAS — las búsquedas de sus dos cartas (`SearchDemandDaily` no tiene FK) y sus mercados, antes de las cartas.
  const bsCards = await h.prisma.card.findMany({ where: { externalId: { startsWith: 'CEQ1-BS-' } }, select: { id: true } });
  await h.prisma.searchDemandDaily.deleteMany({ where: { cardId: { in: bsCards.map((c) => c.id) } } });
  await h.prisma.priceReference.deleteMany({ where: { card: { externalId: { startsWith: 'CEQ1-BS-' } } } });
  // ⭐ `EQ-D1` LOTE 2 — cartas del índice master set: DESPUÉS de sus piezas (FK `cardId`), ANTES de sus
  //    sets (FK `setId`). Barrido por `externalId` prefijo `CEQ1-`.
  // 💰 rev v1.87⟨wishlist⟩ — (m): deseos y mercados de las cartas CEQ1-WSH (FK `cardId` RESTRICT) antes de las cartas; las
  //    tres cuentas propias después (sus deseos caen en cascada).
  await h.prisma.wishlistItem.deleteMany({ where: { card: { externalId: { startsWith: 'CEQ1-WSH-' } } } });
  await h.prisma.priceReference.deleteMany({ where: { card: { externalId: { startsWith: 'CEQ1-WSH-' } } } });
  await h.prisma.priceReference.deleteMany({ where: { card: { externalId: { startsWith: 'CEQ1-GE-' } } } });
  await h.prisma.card.deleteMany({ where: { externalId: { startsWith: 'CEQ1-' } } });
  await h.prisma.user.deleteMany({ where: { email: { startsWith: 'ceq1-wsh-' } } });
  // ⭐ `EQ-D1` LOTE 2 — los dos clientes propios de `?sort=` de `/admin/vaults`: sus piezas ya cayeron
  //    arriba (folio `CEQ1-`); ahora los usuarios. Sus snapshots caen por `onDelete: Cascade`.
  await h.prisma.user.deleteMany({ where: { email: { in: CEQ1_VAULT_CUSTOMER_EMAILS } } });
  // ⭐ `EQ-D1` LOTE 2 — snapshots del portafolio del cliente por valor sentinela (el modelo no tiene
  //    campo de texto que marcar; los cents sentinela no coinciden con nada del seed).
  await h.prisma.portfolioSnapshot.deleteMany({ where: { totalValueMxnCents: { in: CEQ1_SNAPSHOT_CENTS } } });
  // ⭐ `EQ-D2` — los dos sets de precio: borrar el `SealedProduct` (y el `SealedSetGroup` cae por
  //    `onDelete: Cascade` al borrar el `CardSet`) antes del set. Barrido por id/externalId, sin adivinar.
  await h.prisma.sealedProduct.deleteMany({ where: { tcgplayerProductId: { in: [...CEQ1_SEALED_PRODUCT_IDS, ...CEQ1_PRICE_PRODUCT_IDS] } } });
  await h.prisma.cardSet.deleteMany({ where: { externalId: { in: [CEQ1_SET_EXTERNAL_ID, ...CEQ1_PRICE_SET_EXTERNAL_IDS, ...CEQ1_MS_SET_EXTERNAL_IDS] } } });
  await h.prisma.variantPriceOverride.deleteMany({ where: { bountyPriceCents: { in: CEQ1_BOUNTY_PRICES } } });
  // (n) 💰 rev v1.86⟨accesorios⟩ — los accesorios del fixture (sin movimientos ni ventas: nada los referencia).
  await h.prisma.accessory.deleteMany({ where: { name: { startsWith: 'CEQ1-' } } });
  // (q) ⭐ C-EQ-1 v1.93⟨cardshow⟩ — leads/players del panel. Barrido por prefijo de correo (sin tocar
  //     filas de OTRAS suites de card-show). ⛔ Sin FK: borrado directo.
  await h.prisma.cardShowLead.deleteMany({ where: { email: { startsWith: 'ceq1-cs-' } } });
  await h.prisma.cardShowPlayerSignup.deleteMany({ where: { email: { startsWith: 'ceq1-csp-' } } });
  // (q2) contactos del fixture (hijos primero).
  await h.prisma.cardShowContactNote.deleteMany({ where: { authorUserId: 'ceq1-author' } });
  await h.prisma.cardShowSponsorship.deleteMany({ where: { contact: { email: { startsWith: 'ceq1-cc-' } } } });
  await h.prisma.cardShowTable.deleteMany({ where: { number: 9001 } });
  await h.prisma.cardShowContact.deleteMany({ where: { email: { startsWith: 'ceq1-cc-' } } });
  // (q3) asistentes del fixture (hijos primero; llegadas y entradas caen en cascada).
  await h.prisma.cardShowPass.deleteMany({ where: { id: { startsWith: 'ceq1-cs-att-' } } });
  await h.prisma.cardShowTicket.deleteMany({ where: { id: { startsWith: 'ceq1-cs-att-' } } });
  await h.prisma.cardShowTicketOrder.deleteMany({ where: { id: { startsWith: 'ceq1-cs-att-' } } });
  await h.prisma.cardShowPassSeason.deleteMany({ where: { id: 'ceq1-cs-att-season' } });
  await h.prisma.cardShowEvent.deleteMany({ where: { id: 'ceq1-cs-att' } });
  // (r) 💰 v1.110⟨descuentos⟩ — los códigos del fixture (sin usos: nada los referencia).
  await h.prisma.discountCode.deleteMany({ where: { code: { startsWith: 'CEQ1-' } } });
}

/** Siembra y devuelve el contexto de rutas (`setId` propio + el `userId` del cliente del fixture). */
async function sembrarFixture(h: E2EHarness): Promise<Ctx> {
  await limpiarFixture(h);

  // (a) `GET /admin/inventory/sealed-products?origin=` — DOS presentaciones con `origin` distinto.
  //     Es el eje donde QA plantó `QA-M3`: sin estas dos filas, la mutación es invisible.
  const set = await h.prisma.cardSet.create({
    data: { externalId: CEQ1_SET_EXTERNAL_ID, name: 'C-EQ-1 fixture', series: 'CEQ1' },
  });
  await h.prisma.sealedProduct.createMany({
    data: [
      { setId: set.id, tcgplayerProductId: CEQ1_SEALED_PRODUCT_IDS[0], tcgplayerGroupId: 990101, name: 'CEQ1 caja', subtype: 'box', origin: 'set_main', active: true },
      { setId: set.id, tcgplayerProductId: CEQ1_SEALED_PRODUCT_IDS[1], tcgplayerGroupId: 990102, name: 'CEQ1 promo', subtype: 'etb', origin: 'promo_collection', active: true },
    ],
  });

  const card = await h.prisma.card.findFirstOrThrow({ select: { id: true } });
  const cliente = await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.customer.email }, select: { id: true } });

  // (b) `GET /catalog/sealed?sealedSubtype=` · `?condition=` — dos piezas SELLADAS de plataforma,
  //     `listed` y con `listPriceCents` (el catálogo solo lista lo que tiene precio resuelto > 0).
  await h.prisma.inventoryItem.createMany({
    data: [
      { folio: 'CEQ1-SELLADO-1', cardId: card.id, productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint', status: 'listed', ownerType: 'platform', listPriceCents: 123_400, acquisitionType: 'compra' },
      { folio: 'CEQ1-SELLADO-2', cardId: card.id, productType: 'sealed', sealedSubtype: 'etb', sealedCondition: 'minor_box_damage', status: 'listed', ownerType: 'platform', listPriceCents: 567_800, acquisitionType: 'compra' },
    ],
  });

  // (c) `GET /admin/pricing/bounties?state=` · `?finish=` · `?sort=` — dos filas M-30 en ESTADOS y
  //     acabados distintos. El `state` NO es columna: se deriva (`bounty-state.ts:56`), así que se
  //     siembran los insumos y se toma el estado que salga (medido: `rebasada` y `completada`).
  const cards = await h.prisma.card.findMany({ select: { id: true }, take: 2 });
  await h.prisma.variantPriceOverride.createMany({
    data: [
      { cardId: cards[0].id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', bountyEnabled: true, bountyPriceCents: CEQ1_BOUNTY_PRICES[0] },
      { cardId: cards[1]?.id ?? cards[0].id, productType: 'raw', gradeKey: 'raw:NM', finish: 'reverse_holo', bountyEnabled: false, bountyPriceCents: CEQ1_BOUNTY_PRICES[1], bountyCompletedAt: new Date() },
    ],
    skipDuplicates: true,
  });

  // (d) `GET /admin/disputes?status=` — dos disputas en estados distintos.
  const pieza = await h.prisma.inventoryItem.findFirstOrThrow({ where: { folio: 'CEQ1-SELLADO-1' }, select: { id: true } });
  const manana = new Date(Date.now() + 86_400_000);
  await h.prisma.dispute.createMany({
    data: [
      { userId: cliente.id, inventoryItemId: pieza.id, status: 'abierta', description: 'CEQ1-fixture abierta', deadlineAt: manana },
      { userId: cliente.id, inventoryItemId: pieza.id, status: 'resuelta_recompra', description: 'CEQ1-fixture resuelta', deadlineAt: manana },
    ],
  });

  // (e) `GET /admin/shipments?status=` — dos solicitudes de envío en estados distintos. `carrier`
  //     lleva la marca `CEQ1-` porque es el campo libre que la limpieza puede barrer sin adivinar.
  const direccion = { line1: 'CEQ1 1', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX' };
  await h.prisma.shipmentRequest.createMany({
    data: [
      { userId: cliente.id, addressSnapshot: direccion, status: 'solicitado', shippingFeeCents: 9_900, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', carrier: 'CEQ1-fixture-a' },
      // ⭐ v1.80.12.12: con número y sin `labelSource` ⇒ guía MANUAL heredada (`labelSourceOf`) — munición de `?labelSource=manual`.
      { userId: cliente.id, addressSnapshot: direccion, status: 'entregado', shippingFeeCents: 9_900, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', carrier: 'CEQ1-fixture-b', trackingNumber: 'CEQ1-TN-B' },
    ],
  });
  // (e-bis) ⭐💰 v1.80.12.12 · `?labelSource=skydropx` y `?alert=true` — UNA guía de Skydropx en `enviado` cuyo transportista
  //     reporta `exception` (⇒ `carrierAlert`, §19.3). Con los datos de compra que exigen los CHECK de M-66.
  await h.prisma.shipmentRequest.create({
    data: {
      userId: cliente.id,
      addressSnapshot: direccion,
      status: 'enviado',
      shippingFeeCents: 9_900,
      priceConvention: 'IVA_EXCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
      carrier: 'CEQ1-fixture-sky',
      trackingNumber: 'CEQ1-TN-SKY',
      labelSource: 'skydropx',
      providerShipmentId: `CEQ1-psid-${Date.now()}`,
      providerRateId: 'CEQ1-rate',
      chosenRateJson: { rateId: 'CEQ1-rate' },
      rateChosenByUserId: cliente.id,
      rateChosenAt: new Date(),
      labelPurchasedAt: new Date(),
      packageCode: '5H4',
      declaredValueCents: 0,
      insuredValueCents: 0,
      carrierStatus: 'exception',
      carrierStatusAt: new Date(),
    },
  });

  // (f) ⭐ `EQ-D0` — la BÓVEDA DEL CLIENTE (`/vault/sealed` y su hermana admin). Tres piezas y no
  //     dos: con dos grupos de una pieza y sin mercado, `value_desc`, `count_desc` y `name_asc`
  //     COINCIDEN y el eje de ORDEN no sería observable (el `QA-M3` del punto 6). Con dos `box` el
  //     conteo desempata, y con el nombre invertido respecto del conteo los dos órdenes son opuestos.
  await h.prisma.inventoryItem.createMany({
    data: [
      { folio: 'CEQ1-BOVEDA-1', cardId: card.id, productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint', sealedProductName: 'ZZZ Caja CEQ1', tcgplayerProductId: 970001, status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
      { folio: 'CEQ1-BOVEDA-2', cardId: card.id, productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint', sealedProductName: 'ZZZ Caja CEQ1', tcgplayerProductId: 970001, status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
      { folio: 'CEQ1-BOVEDA-3', cardId: card.id, productType: 'sealed', sealedSubtype: 'etb', sealedCondition: 'minor_box_damage', sealedProductName: 'AAA ETB CEQ1', tcgplayerProductId: 970002, status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
    ],
  });

  // (g) ⭐ `EQ-D1` · `GET /admin/shipments?kind=` — el filtro parte por naturaleza del envío:
  //     `vault_withdrawal` = SIN orden (los dos de (e)); `guest_direct_ship` = CON orden. Sin al
  //     menos uno de cada, `?kind=` no discrimina. Se siembra UN pedido mínimo + su envío.
  const order = await h.prisma.order.create({
    data: {
      guestEmail: 'ceq1-guest@example.com',
      orderNumber: 'CEQ1-ORD-1',
      fulfillmentMode: 'direct_ship',
      // CHECK `Order_direct_ship_has_address_chk`: un pedido directo EXIGE dirección capturada.
      shippingAddressSnapshot: direccion,
      status: 'settled',
      subtotalCents: 100_000,
      processingFeeCents: 0,
      ivaCents: 16_000,
      totalCents: 116_000,
      priceConvention: 'IVA_EXCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
    },
  });
  await h.prisma.shipmentRequest.create({
    data: {
      userId: cliente.id,
      orderId: order.id, // ⇒ `guest_direct_ship` (el filtro parte por `orderId != null`)
      addressSnapshot: direccion,
      status: 'solicitado',
      shippingFeeCents: 9_900,
      priceConvention: 'IVA_EXCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
      carrier: 'CEQ1-fixture-c',
    },
  });
  // §PEDIDOS-FALLIDOS (PF-5) · `GET /admin/orders?failureReason=`: dos pedidos `failed` con motivos DISTINTOS (`canceled`, `expired`),
  // para que el filtro CAMBIE el resultado y discrimine (con cero fallidos, valid y alterno daban lo mismo: `[]`).
  for (const [n, reason] of [[1, 'canceled'], [2, 'expired']] as const) {
    await h.prisma.order.create({
      data: {
        guestEmail: `ceq1-fail-${n}@example.com`, orderNumber: `CEQ1-ORD-FAIL-${n}`, fulfillmentMode: 'direct_ship', shippingAddressSnapshot: direccion,
        status: 'failed', failureReason: reason, failedAt: new Date(), subtotalCents: 100_000, processingFeeCents: 0, ivaCents: 16_000, totalCents: 116_000,
        priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP',
      },
    });
  }

  // §LAK/§SPEI · `GET /admin/orders?fulfillment=|paymentMethod=` y `GET /admin/reports/operations/flow?fulfillment=`: DOS pedidos de recogida y UNO de envío
  // pagados el 2021-03-03 (rango de la fila del flujo) y UNO por transferencia pendiente; sin datos de las dos clases «discrimina» no es observable.
  const lakOrders: Record<number, string> = {};
  for (const [n, data] of [
    [1, { fulfillment: 'pickup_lak' as const, status: 'settled' as const, settledAt: new Date('2021-03-03T18:00:00Z') }],
    [2, { fulfillment: 'pickup_lak' as const, status: 'settled' as const, settledAt: new Date('2021-03-03T19:00:00Z') }],
    [3, { fulfillment: 'ship' as const, status: 'settled' as const, settledAt: new Date('2021-03-03T20:00:00Z') }],
    [4, { fulfillment: 'ship' as const, status: 'pending' as const, paymentMethod: 'spei' as const, paymentExpiresAt: new Date(Date.now() + 72 * 3_600_000) }],
  ] as const) {
    const lakOrder = await h.prisma.order.create({
      data: {
        guestEmail: `ceq1-lak-${n}@example.com`, orderNumber: `CEQ1-ORD-LS-${n}`, fulfillmentMode: 'direct_ship', shippingAddressSnapshot: direccion,
        subtotalCents: 100_000, processingFeeCents: 0, ivaCents: 16_000, totalCents: 116_000, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', ...data,
      },
    });
    lakOrders[n] = lakOrder.id;
  }
  // §LAK A.2 · `GET /admin/shipments/picking-list?fulfillment=` («armado»): un envío `picking` de la recogida (#1) y uno del envío (#3).
  for (const [n, carrier] of [[1, 'CEQ1-fixture-lak'], [3, 'CEQ1-fixture-ship']] as const) {
    await h.prisma.shipmentRequest.create({
      data: { userId: null, orderId: lakOrders[n], addressSnapshot: direccion, status: 'picking', pickingAt: new Date(), shippingFeeCents: 0, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', carrier },
    });
  }

  // (g-bis) ⭐ §M4-PREP — `GET /admin/shipments/picking-list?destination=`. La cola proyecta SOLO
  //     `status='picking'` (fix QA #3) y los envíos de (e)/(g) están en `solicitado`/`entregado` ⇒
  //     sin esta fila la cola sale VACÍA y la propiedad `filtra` no es observable (verde por
  //     omisión). Es un RETIRO DE BÓVEDA (`orderId` null) ⇒ `destination='ship'`, que es lo que hace
  //     que `?destination=vault` devuelva vacío y discrimine. Marca `CEQ1-` en `carrier` para que
  //     `limpiarFixture` lo barra sin adivinar.
  await h.prisma.shipmentRequest.create({
    data: {
      userId: cliente.id,
      addressSnapshot: direccion,
      status: 'picking',
      shippingFeeCents: 9_900,
      priceConvention: 'IVA_EXCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
      carrier: 'CEQ1-fixture-picking',
    },
  });

  // (h) ⭐ `EQ-D1` · `GET /admin/users/:id/audit?scope=` — `target` (acciones SOBRE el cliente) y
  //     `actor` (acciones POR el cliente) tienen que devolver conjuntos DISTINTOS para que `?scope=`
  //     sea observable. Una fila de cada clase, con `createdAt` distinto (huella estable).
  await h.prisma.auditLog.createMany({
    data: [
      // target-only: acción SOBRE el cliente (entityType User, entityId = cliente), por otro actor.
      { action: 'CEQ1-target', entityType: 'User', entityId: cliente.id, actorUserId: null, createdAt: new Date(Date.now() - 60_000) },
      // actor-only: acción POR el cliente sobre otra entidad ⇒ NO aparece en scope `target`.
      { action: 'CEQ1-actor', entityType: 'Order', entityId: order.id, actorUserId: cliente.id, createdAt: new Date(Date.now() - 30_000) },
    ],
  });

  // (i) ⭐ `EQ-D2` · `GET /admin/inventory/sealed-price-status?state=` — DOS sets propios en estados
  //     DISTINTOS para que `?state=` sea observable (`unmapped` vs `mapped_unpriced`). El servicio hace
  //     rollup del PEOR estado por set (`sealed-product.service.ts`); `releaseDate` futuro los pone en la
  //     cabeza del orden `releaseDate desc` ⇒ su presencia/ausencia CAMBIA la huella con y sin filtro y
  //     entre tokens, sin depender de cuántos sets traiga el seed. Sin cartas ⇒ sin ancla ⇒ sin precio.
  const unmappedSet = await h.prisma.cardSet.create({
    data: { externalId: CEQ1_PRICE_SET_EXTERNAL_IDS[0], name: 'CEQ1 sin mapear', series: 'CEQ1', releaseDate: '2999-12-01' },
  });
  const mappedSet = await h.prisma.cardSet.create({
    data: { externalId: CEQ1_PRICE_SET_EXTERNAL_IDS[1], name: 'CEQ1 mapeado sin precio', series: 'CEQ1', releaseDate: '2999-11-01' },
  });
  await h.prisma.sealedProduct.createMany({
    data: [
      // `unmapped`: su grupo NO está enlazado (sin `SealedSetGroup`, `tcgcsvGroupId` null) ⇒ SIN emparejar.
      { setId: unmappedSet.id, tcgplayerProductId: CEQ1_PRICE_PRODUCT_IDS[0], tcgplayerGroupId: 990301, name: 'CEQ1 caja sin mapear', subtype: 'box', origin: 'set_main', active: true },
      // `mapped_unpriced`: su grupo SÍ está enlazado (abajo), pero sin ancla no hay precio gateado.
      { setId: mappedSet.id, tcgplayerProductId: CEQ1_PRICE_PRODUCT_IDS[1], tcgplayerGroupId: CEQ1_PRICE_MAPPED_GROUP_ID, name: 'CEQ1 caja mapeada', subtype: 'box', origin: 'set_main', active: true },
    ],
  });
  await h.prisma.sealedSetGroup.create({
    data: { setId: mappedSet.id, tcgplayerGroupId: CEQ1_PRICE_MAPPED_GROUP_ID, kind: 'set_main', label: 'CEQ1-fixture-mapped' },
  });

  // (j) ⭐ `EQ-D1` LOTE 2 · `?sort=` del índice master set (`/admin/inventory/master-sets`,
  //     `/admin/vaults/:userId/master-sets`, `/vault/master-sets`) — el CLIENTE necesita piezas
  //     (SINGLES, ⛔ no sellado: la agregación excluye `productType='sealed'`) en DOS sets que
  //     reordenen. Set A (viejo, 1 carta, 3 piezas) y set B (nuevo, 3 cartas, 1 pieza): `release_desc`
  //     y `completion_asc` dan [B,A]; `pieces_desc` da [A,B] ⇒ `valid=pieces_desc` cambia el orden y
  //     discrimina de `alterno=completion_asc`. (El seed solo le da singles en UN set ⇒ 1 fila ⇒ el
  //     orden no era observable; con estos dos, hay ≥3 filas que reordenan.)
  const msSetA = await h.prisma.cardSet.create({
    data: { externalId: CEQ1_MS_SET_EXTERNAL_IDS[0], name: 'CEQ1 MS antiguo', series: 'CEQ1', releaseDate: '2001-01-01' },
  });
  const msSetB = await h.prisma.cardSet.create({
    data: { externalId: CEQ1_MS_SET_EXTERNAL_IDS[1], name: 'CEQ1 MS nuevo', series: 'CEQ1', releaseDate: '2099-01-01' },
  });
  const msCardA = await h.prisma.card.create({
    data: { externalId: 'CEQ1-MS-A1', setId: msSetA.id, name: 'CEQ1 MS A1', number: '1' },
  });
  const msCardB = await h.prisma.card.create({
    data: { externalId: 'CEQ1-MS-B1', setId: msSetB.id, name: 'CEQ1 MS B1', number: '1' },
  });
  await h.prisma.card.createMany({
    data: [
      { externalId: 'CEQ1-MS-B2', setId: msSetB.id, name: 'CEQ1 MS B2', number: '2' },
      { externalId: 'CEQ1-MS-B3', setId: msSetB.id, name: 'CEQ1 MS B3', number: '3' },
    ],
  });
  await h.prisma.inventoryItem.createMany({
    data: [
      { folio: 'CEQ1-MS-A-1', cardId: msCardA.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
      { folio: 'CEQ1-MS-A-2', cardId: msCardA.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
      { folio: 'CEQ1-MS-A-3', cardId: msCardA.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
      { folio: 'CEQ1-MS-B-1', cardId: msCardB.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', status: 'in_custody', ownerType: 'customer', ownerUserId: cliente.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
    ],
  });

  // (k) ⭐ `EQ-D1` LOTE 2 · `GET /admin/vaults?sort=` — DOS clientes propios SIN precio (valor 0) para
  //     que el orden reordene entre value/pieces/name. `AAA` (1 pieza) y `ZZZ` (5 piezas): sin valor,
  //     `value_desc` empata por nombre ⇒ [AAA,ZZZ] = `name_asc`; `pieces_desc` ⇒ [ZZZ,AAA]. Así
  //     `valid=pieces_desc` cambia respecto de `value_desc` y discrimina de `alterno=name_asc`. Propios
  //     y de valor 0 ⇒ su reordenamiento es observable con independencia de qué clientes traiga el seed.
  const custAaa = await h.prisma.user.create({
    data: { email: CEQ1_VAULT_CUSTOMER_EMAILS[0], name: 'AAA CEQ1 Vault', firstName: 'Carla', lastName: 'Fuentes', role: 'customer', locale: 'es' },
  });
  const custZzz = await h.prisma.user.create({
    data: { email: CEQ1_VAULT_CUSTOMER_EMAILS[1], name: 'ZZZ CEQ1 Vault', firstName: 'Carla', lastName: 'Fuentes', role: 'customer', locale: 'es' },
  });
  // C-EQ-1-VAULTS (2026-11-03, backend): la carta de estas piezas era `card` = `card.findFirstOrThrow()` SIN orden — la primera
  // carta física de la BD, con o sin precio según la BD. Con precio, AAA (1 pieza) vale menos que ZZZ (5) ⇒ `value_desc` =
  // [ZZZ,AAA] = `pieces_desc` ⇒ `dist(pieces_desc, base) = 0` (el rojo intermitente de QA, `:1571`). Carta PROPIA sin
  // `PriceReference` (se borra con el prefijo `CEQ1-`): valor 0 por construcción.
  const vaultCard = await h.prisma.card.create({
    data: { externalId: 'CEQ1-VAULT-CARD', setId: set.id, name: 'CEQ1 Vault sin precio', number: '1', rarity: 'Common' },
  });
  await h.prisma.inventoryItem.createMany({
    data: [
      { folio: 'CEQ1-VAULT-AAA-1', cardId: vaultCard.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', status: 'in_custody', ownerType: 'customer', ownerUserId: custAaa.id, ownershipStatus: 'settled', acquisitionType: 'aportacion_en_especie' },
      ...[1, 2, 3, 4, 5].map((n) => ({
        folio: `CEQ1-VAULT-ZZZ-${n}`, cardId: vaultCard.id, productType: 'raw' as const, rawCondition: 'NM' as const, finish: 'normal' as const,
        status: 'in_custody' as const, ownerType: 'customer' as const, ownerUserId: custZzz.id, ownershipStatus: 'settled' as const, acquisitionType: 'aportacion_en_especie' as const,
      })),
    ],
  });

  // (l) ⭐ `EQ-D1` LOTE 2 · `GET /vault/portfolio/history?range=` — TRES snapshots del cliente a
  //     −100/−10/−2 días ⇒ `all`=3 puntos, `1m`(base)=2, `5d`=1. Con eso `valid=all` trae MÁS puntos
  //     que el default y `alterno=5d` MENOS ⇒ los tres rangos difieren. `@db.Date` ⇒ solo la fecha
  //     cuenta; valores sentinela (`CEQ1_SNAPSHOT_CENTS`) para el barrido.
  const diaMs = 86_400_000;
  const soloFecha = (offsetDias: number) => {
    const d = new Date(Date.now() - offsetDias * diaMs);
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  };
  await h.prisma.portfolioSnapshot.createMany({
    data: [
      { userId: cliente.id, asOfDate: soloFecha(100), totalValueMxnCents: CEQ1_SNAPSHOT_CENTS[0] },
      { userId: cliente.id, asOfDate: soloFecha(10), totalValueMxnCents: CEQ1_SNAPSHOT_CENTS[1] },
      { userId: cliente.id, asOfDate: soloFecha(2), totalValueMxnCents: CEQ1_SNAPSHOT_CENTS[2] },
    ],
    skipDuplicates: true,
  });

  // (h) ⭐ §M4-SHIP (QA BLOQ-2(a)) — los siete ejes del stream «Pedidos por preparar», con DATOS que discriminen:
  //     `?state=`/`?source=` (tres casos: dos `open` de fuentes distintas y uno `voided`), `?status=` de la cubeta
  //     (una SPEI `pending` y una `cancelled`), `?requestedByRole=`/`?kind=`/`?status=` del libro (dos filas que
  //     difieren en los tres ejes a la vez) y `?reason=` de la merma (una entrada a `lost` y otra a `damaged`).
  //     Se siembra con el mismo helper que las suites del stream (`ShipPrepDb`, limpieza por ids); `RUN` único.
  const db = new ShipPrepDb(h, `ceq1${Date.now().toString(36)}`);
  prep = db;
  await db.init();
  const uShip = await db.mkUser('CEQ1 cliente por reponer');
  const drawer = await db.mkDrawer();
  const vo = await db.mkVaultOrder(uShip.id, { prices: [50000, 30000, 10000], placement: 'pending', locationId: drawer.id });
  const w = await db.mkWithdrawal(uShip.id, [vo.pieces[0].id], 'picking');
  const placementItems = await h.prisma.vaultPlacementItem.findMany({ where: { placementId: vo.placement!.id } });
  const pItem = (i: number) => placementItems.find((it) => it.inventoryItemId === vo.pieces[i].id)!;
  await h.prisma.inventoryItem.update({ where: { id: vo.pieces[0].id }, data: { status: 'lost' } });
  await h.prisma.inventoryItem.update({ where: { id: vo.pieces[1].id }, data: { status: 'damaged' } });
  await h.prisma.inventoryItem.update({ where: { id: vo.pieces[2].id }, data: { status: 'lost' } });
  const ahora = new Date();
  const caseOpenWithdrawal = await h.prisma.replacementCase.create({
    data: { source: 'withdrawal', shipmentRequestId: w.shipment.id, shipmentItemId: w.lines[0].id, customerUserId: uShip.id, originalInventoryItemId: vo.pieces[0].id, missingReason: 'not_found', originOrderItemId: vo.orderItems[0].id, openedAt: ahora, openedByUserId: db.operatorId, status: 'open' },
  });
  const caseOpenVault = await h.prisma.replacementCase.create({
    data: { source: 'vault_purchase', placementItemId: pItem(1).id, customerUserId: uShip.id, originalInventoryItemId: vo.pieces[1].id, missingReason: 'damaged', originOrderItemId: vo.orderItems[1].id, openedAt: ahora, openedByUserId: db.operatorId, status: 'open' },
  });
  const caseVoided = await h.prisma.replacementCase.create({
    data: { source: 'vault_purchase', placementItemId: pItem(2).id, customerUserId: uShip.id, originalInventoryItemId: vo.pieces[2].id, missingReason: 'not_found', originOrderItemId: vo.orderItems[2].id, openedAt: ahora, openedByUserId: db.operatorId, status: 'voided', resolvedAt: ahora, resolvedByUserId: db.adminId, voidNote: 'CEQ1 fixture' },
  });
  void caseOpenWithdrawal;
  const mr = (k: string, caseId: string, extra: Record<string, unknown>) => ({
    idempotencyKey: `case-spei:ceq1:${caseId}:${k}`, source: 'case_excess' as const, customerUserId: uShip.id, replacementCaseId: caseId, orderId: vo.order.id,
    amountCents: 1000, merchandiseCents: 1000, merchandiseIvaCents: 0, processingFeeCents: 0, compensationCents: 0, createdByUserId: db.adminId, ...extra,
  });
  await h.prisma.manualRefund.create({ data: mr('p', caseVoided.id, { status: 'pending' }) });
  await h.prisma.manualRefund.create({ data: mr('c', caseOpenVault.id, { status: 'cancelled', cancelledAt: ahora, cancelledByUserId: db.adminId, cancelNote: 'CEQ1 fixture' }) });
  await h.prisma.paymentRefund.create({
    data: { idempotencyKey: `ceq1:rest:${vo.order.id}`, kind: 'order_remaining', orderId: vo.order.id, amountCents: 1000, merchandiseCents: 1000, merchandiseIvaCents: 0, shippingCents: 0, shippingIvaCents: 0, processingFeeCents: 0, compensationCents: 0, status: 'requested', requestedByUserId: db.operatorId, requestedByRole: 'vault_operator' },
  });
  await h.prisma.paymentRefund.create({
    data: { idempotencyKey: `ceq1:fee:${w.shipment.id}`, kind: 'shipment_fee', shipmentRequestId: w.shipment.id, amountCents: 2000, merchandiseCents: 0, merchandiseIvaCents: 0, shippingCents: 2000, shippingIvaCents: 0, processingFeeCents: 0, compensationCents: 0, status: 'failed', failedAt: ahora, failureCode: 'ceq1', requestedByUserId: db.adminId, requestedByRole: 'super_admin' },
  });
  const merma = [await db.mkPiece({ status: 'lost' }), await db.mkPiece({ status: 'damaged' })];
  await h.prisma.inventoryMovement.createMany({
    data: [
      { itemId: merma[0].id, fromStatus: 'in_stock', toStatus: 'lost', reason: 'lost', actorUserId: db.operatorId, note: 'CEQ1 merma' },
      { itemId: merma[1].id, fromStatus: 'in_stock', toStatus: 'damaged', reason: 'damaged', actorUserId: db.operatorId, note: 'CEQ1 merma' },
    ],
  });

  // (k) 💰 v1.83 · `GET /admin/inventory/sealed-price-sheet?scope=` — en el set CEQ1 (el de `?setId=` de la fila): la
  //     «caja» con UNA pieza de plataforma `reserved` (cuenta para `on_hand`; ⛔ no entra a `pending-publish` ni a
  //     `/catalog`, así que no mueve la huella de otros ejes) y la «promo» SOLO con precio del dueño (solo en `all`).
  const [ceq1Caja, ceq1Promo] = await Promise.all(
    CEQ1_SEALED_PRODUCT_IDS.map((pid) => h.prisma.sealedProduct.findUniqueOrThrow({ where: { tcgplayerProductId: pid }, select: { id: true } })),
  );
  await h.prisma.sealedProduct.update({ where: { id: ceq1Promo.id }, data: { ownerDisplayPriceCents: 9_900 } });
  await h.prisma.inventoryItem.create({
    data: { folio: 'CEQ1-HOJA-1', cardId: card.id, productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint', sealedProductId: ceq1Caja.id, status: 'reserved', ownerType: 'platform', acquisitionType: 'compra' },
  });

  // (l) 💰 D2g · `GET /admin/spend-alerts?kind=|severity=|unseen=|muted=` — CUATRO avisos propios con `firstOccurredAt` en el
  //     futuro lejano (dominan la página 1, orden `firstOccurredAt desc`) y combinaciones que separan cada eje:
  //     A cap_blocked·🔴·sin ver·encendido · B charged_unexplained·🟡·visto·encendido · C cap_blocked·🟡·sin ver·APAGADO ·
  //     D charged_unexplained·🔴·visto·APAGADO. `dedupKey` con prefijo `ceq1:` para barrerlos sin adivinar.
  const futuro = (s: number) => new Date(Date.UTC(2099, 0, 1, 0, 0, s));
  await h.prisma.spendAlert.createMany({
    data: [
      { kind: 'label_cap_blocked', severity: 'immediate', dedupKey: 'ceq1:sa-a', facts: {}, mailStatus: 'not_applicable', muted: false, firstOccurredAt: futuro(4), lastOccurredAt: futuro(4) },
      { kind: 'label_charged_unexplained', severity: 'digest', dedupKey: 'ceq1:sa-b', facts: {}, mailStatus: 'not_applicable', muted: false, firstOccurredAt: futuro(3), lastOccurredAt: futuro(3), seenAt: futuro(5), seenByUserId: cliente.id },
      { kind: 'label_cap_blocked', severity: 'digest', dedupKey: 'ceq1:sa-c', facts: {}, mailStatus: 'not_applicable', muted: true, firstOccurredAt: futuro(2), lastOccurredAt: futuro(2) },
      { kind: 'label_charged_unexplained', severity: 'immediate', dedupKey: 'ceq1:sa-d', facts: {}, mailStatus: 'not_applicable', muted: true, firstOccurredAt: futuro(1), lastOccurredAt: futuro(1), seenAt: futuro(5), seenByUserId: cliente.id },
    ],
  });

  // (m) 💰 rev v1.87⟨wishlist⟩ · `GET /admin/reports/wishlist-demand?sort=|dir=` — tres cartas sin piezas, deseadas por 3/2/1
  //     cuentas, mercado 100 / 3,000 / 1,000 pesos. Ningún otro eje lee estas tablas.
  const wshUsers = await Promise.all(
    [1, 2, 3].map((n) => h.prisma.user.create({ data: { role: 'customer', name: `CEQ1 deseos ${n}`, firstName: 'Carla', lastName: 'Fuentes', email: `ceq1-wsh-${n}@e2e.local`, emailVerified: true } })),
  );
  const wshCards = await Promise.all(
    [
      { n: 1, m: 10_000, wanted: 3 },
      { n: 2, m: 300_000, wanted: 2 },
      { n: 3, m: 100_000, wanted: 1 },
    ].map(async (x) => {
      const c = await h.prisma.card.create({ data: { externalId: `CEQ1-WSH-${x.n}`, setId: set.id, name: `CEQ1 deseada ${x.n}`, number: `W${x.n}`, rarity: 'Common', rarityCanonical: 'Common' } });
      await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'manual', isManualOverride: true, priceMxnCents: x.m, capturedDate: new Date('2026-10-01') } });
      return { id: c.id, wanted: x.wanted };
    }),
  );
  await h.prisma.wishlistItem.createMany({
    data: wshCards.flatMap((c) => wshUsers.slice(0, c.wanted).map((u) => ({ userId: u.id, cardId: c.id, finish: 'normal' as const, maxPct: 10 }))),
  });

  // §BOUNTY-SUGERENCIAS · `GET /admin/pricing/bounty-suggestions?finish=` — una carta buscada solo en `holofoil` y otra solo en
  // `normal`, sin piezas y con mercado sobre la tarifa: sin filtro salen ambas, con cada acabado la suya.
  for (const finish of ['holofoil', 'normal'] as const) {
    const c = await h.prisma.card.create({
      data: { externalId: `CEQ1-BS-${finish}`, setId: set.id, name: `CEQ1 sugerida ${finish}`, number: `BS-${finish}`, rarity: 'Common', rarityCanonical: 'Common', availableFinishes: [finish] },
    });
    await h.prisma.priceReference.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'manual', isManualOverride: true, priceMxnCents: 50_000, capturedDate: new Date('2026-10-01') } });
    await h.prisma.searchDemandDaily.createMany({
      data: [1, 2].map((ago) => ({ cardId: c.id, day: new Date(new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10)), people: 5 })),
    });
  }

  // (n) 💰 rev v1.86⟨accesorios⟩ · `?category=` de `GET /accessories` y `GET /admin/accessories` — tres accesorios ACTIVOS
  //     (el público solo lista activos): dos `sleeves` y un `playmats`. `photoVersion` sentinela sin fila de foto: el CHECK
  //     `accessory_active_ready` pide la versión, no los bytes, y ninguna de estas dos rutas los lee.
  await h.prisma.accessory.createMany({
    data: [
      { name: 'CEQ1-acc fundas A', category: 'sleeves' as const },
      { name: 'CEQ1-acc fundas B', category: 'sleeves' as const },
      { name: 'CEQ1-acc tapete', category: 'playmats' as const },
    ].map((a) => ({ ...a, active: true, priceCents: 9_900, photoVersion: 'ceq1ceq1ceq1ceq1', lengthMm: 100, widthMm: 100, heightMm: 10, weightG: 50, stockQty: 5 })),
  });
  //     v1.86.5 · `?active=`/`?soldOut=` — un accesorio INACTIVO y AGOTADO (`stockQty` 0): el único de `active=false` y de
  //     `soldOut=true` en el fixture (el público no lo ve: solo lista activos).
  await h.prisma.accessory.create({ data: { name: 'CEQ1-acc carpeta inactiva', category: 'binders', active: false, stockQty: 0 } });
  //     §BOVEDA-WA-ACC 2.6f (BWA-42) · `?state=` de `GET /admin/vault-accessory-missing` — tres líneas de retiro con faltante: una `offered`,
  //     dos `refunded` y una `closed` (huellas distintas por token; el default sin filtro = `offered`).
  const accVam = await h.prisma.accessory.findFirstOrThrow({ where: { name: 'CEQ1-acc fundas A' } });
  for (const [i, st] of (['offered', 'refunded', 'refunded', 'closed'] as const).entries()) {
    const sh = await h.prisma.shipmentRequest.create({
      data: { userId: cliente.id, addressSnapshot: direccion, status: 'picking', shippingFeeCents: 9_900, priceConvention: 'IVA_EXCLUSIVE', feeConvention: 'FEE_ON_TOP', carrier: `CEQ1-vam-${i}` },
    });
    await h.prisma.shipmentVaultAccessoryLine.create({
      data: { shipmentRequestId: sh.id, accessoryId: accVam.id, quantity: 2, prepStatus: 'missing', missingQty: 1, missingReason: 'damaged', refundState: st, refundedAt: st === 'refunded' ? new Date() : null, offerCents: st === 'offered' ? 9_900 : null },
    });
  }

  // (p) ⭐ `C-EQ-1` v1.91⟨precios⟩ (M-75, §PRE.E) — la COLA DE REVISIÓN del candado anti-inflado.
  //     `?status=` default = `open` ⇒ la base trae los dos `open` (sell + buy); `?axis=sell|buy`
  //     discrimina entre ellos; `?status=accepted|kept` difieren de la base y entre sí. `proposedMxnCents`
  //     sentinela (`CEQ1_REVIEW_PROPOSED`) ⇒ `limpiarFixture` los barre sin tocar casos ajenos.
  const quotesSnap = [{ source: 'tcgdex', family: 'tcgplayer', priceMxnCents: 198, capturedDate: '2026-10-11', stale: false }];
  await h.prisma.priceReviewCase.createMany({
    data: [
      { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', axis: 'sell', proposedMxnCents: CEQ1_REVIEW_PROPOSED[0], baselineMxnCents: 184, jumpFactorMilli: 55_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: quotesSnap, status: 'open' },
      { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'reverse_holo', axis: 'buy', proposedMxnCents: CEQ1_REVIEW_PROPOSED[1], baselineMxnCents: 200, jumpFactorMilli: 55_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: quotesSnap, status: 'open' },
      { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', axis: 'sell', proposedMxnCents: CEQ1_REVIEW_PROPOSED[2], baselineMxnCents: 150, jumpFactorMilli: 20_000, sourceCount: 2, familyCount: 2, consensus: true, quotesSnapshot: quotesSnap, status: 'accepted', resolvedAction: 'accept', resolvedAt: new Date() },
      { cardId: card.id, productType: 'raw', gradeKey: 'raw:NM', finish: 'first_edition_holofoil', axis: 'sell', proposedMxnCents: CEQ1_REVIEW_PROPOSED[3], baselineMxnCents: 300, jumpFactorMilli: 10_000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: quotesSnap, status: 'kept', resolvedAction: 'keep', resolvedAt: new Date() },
    ],
  });

  // (p2) ⭐ C-EQ-1 §SPEI-NADA-SALE-SOLO — `GET /admin/spei-excesses?status=`/`?reason=`: la base (status default = `open`) trae dos (excess + late); `?reason=late|excess` discrimina; `resolved`/`returned` difieren.
  await h.prisma.speiExcess.createMany({
    data: [
      { stripeCustomerId: CEQ1_SPEI_CUSTOMERS[0], reason: 'excess', amountCents: 10_100, status: 'open' },
      { stripeCustomerId: CEQ1_SPEI_CUSTOMERS[1], reason: 'late', amountCents: 10_200, status: 'open' },
      { stripeCustomerId: CEQ1_SPEI_CUSTOMERS[2], reason: 'excess', amountCents: 10_300, status: 'resolved', note: 'ceq1', resolvedAt: new Date() },
      { stripeCustomerId: CEQ1_SPEI_CUSTOMERS[3], reason: 'late', amountCents: 10_400, status: 'returned' },
    ],
  });

  // (s) ⭐ §PISO-COSTO F3 — `GET /admin/cost-floor/skus?status=`/`?kind=`: un SKU `blocked` y uno `released` (sin pieza con precio del dueño). El `skuKey`
  //     lleva la forma `cardId|raw|finish|language|cardProductId` con `cardId` sentinela `CEQ1-CF-*` ⇒ `limpiarFixture` los barre por prefijo.
  const cfNow = new Date();
  const cfBase = { avgCostNetCents: 9000, minCostCents: 9000, maxCostCents: 9000, zeroCostPieces: 0, marketPriceCents: 8000, marketNetCents: 6500, estLossPerPieceCents: 2500, piecesCount: 1, blockedSince: cfNow, evaluatedAt: cfNow, lastStockAt: cfNow };
  await h.prisma.costFloorSku.createMany({
    data: [
      { skuKey: 'CEQ1-CF-B|raw|normal|en|', status: 'blocked', ...cfBase },
      { skuKey: 'CEQ1-CF-R|raw|normal|en|', status: 'released', minPriceCents: 9500, belowCost: false, releasedBy: 'ceq1', releasedAt: cfNow, ...cfBase },
    ],
  });

  // (q) ⭐ C-EQ-1 v1.93⟨cardshow⟩ (§CARDSHOW.15) — el PANEL de leads/preinscripciones. Los filtros del
  //     panel (`?status=`/`?type=`/`?day=`) IGNORABAN en silencio el valor fuera de dominio; ahora ⇒ 400
  //     (§0-Q punto 1). Para que `filtra` sea observable hacen falta filas CONFIRMADAS (⛔ PENDING no
  //     aparece por defecto) en estados/tipos/días DISTINTOS. `createdAt` sentinela y distinto por fila ⇒
  //     orden determinista (huella estable). Correos con prefijo `ceq1-cs-`/`ceq1-csp-` para el barrido.
  const csConsent = new Date('2026-10-01T00:00:00Z');
  await h.prisma.cardShowLead.createMany({
    data: [
      // L1 merchant·new·confirmado · L2 sponsor·contacted·confirmado ⇒ base(confirmados)={L1,L2};
      // `?status=new|contacted` y `?type=merchant|sponsor` discriminan.
      { type: 'merchant', name: 'CEQ1 Tienda Merchant', email: 'ceq1-cs-merchant@ceq1.local', mailboxHmac: 'ceq1-cs-hmac-1', consentAt: csConsent, privacyVersion: 'ceq1', source: 'cta_mesas', status: 'new', confirmedAt: new Date('2026-10-02T00:00:00Z'), createdAt: new Date('2026-10-02T00:00:00Z') },
      { type: 'sponsor', name: 'CEQ1 Marca Sponsor', email: 'ceq1-cs-sponsor@ceq1.local', mailboxHmac: 'ceq1-cs-hmac-2', consentAt: csConsent, privacyVersion: 'ceq1', source: 'cta_patrocinio', status: 'contacted', confirmedAt: new Date('2026-10-03T00:00:00Z'), createdAt: new Date('2026-10-03T00:00:00Z') },
    ],
  });
  await h.prisma.cardShowPlayerSignup.createMany({
    data: [
      // P1 sat·confirmed·confirmado · P2 sun·waitlist·confirmado ⇒ base(confirmados)={P1,P2};
      // `?status=confirmed|waitlist` y `?day=sat|sun` discriminan. `playerId` distinto ⇒ sin choque con
      // el índice único parcial `(playerId, day)`.
      { day: 'sat', game: 'pokemon', playerName: 'CEQ1 Jugador Uno', playerId: '100000000001', email: 'ceq1-csp-1@ceq1.local', mailboxHmac: 'ceq1-csp-hmac-1', isMinor: false, consentAt: csConsent, privacyVersion: 'ceq1', status: 'confirmed', confirmedAt: new Date('2026-10-02T00:00:00Z'), createdAt: new Date('2026-10-02T00:00:00Z') },
      { day: 'sun', game: 'pokemon', playerName: 'CEQ1 Jugador Dos', playerId: '100000000002', email: 'ceq1-csp-2@ceq1.local', mailboxHmac: 'ceq1-csp-hmac-2', isMinor: false, consentAt: csConsent, privacyVersion: 'ceq1', status: 'waitlist', confirmedAt: new Date('2026-10-03T00:00:00Z'), createdAt: new Date('2026-10-03T00:00:00Z') },
      // ⭐ v1.104 (`CEQ-MKT-1`): P3 LIGERO (`shardbugs`, ⛔ sin `playerId`) sat·confirmed ⇒ `?game=shardbugs` = {P3} ≠
      // base {P1,P2,P3} ≠ `?game=pokemon` {P1,P2}. No rompe `?day=`/`?status=`: sat={P1,P3}≠sun={P2}, confirmed≠waitlist.
      { day: 'sat', game: 'shardbugs', playerName: 'CEQ1 Jugador Tres', playerId: null, email: 'ceq1-csp-3@ceq1.local', mailboxHmac: 'ceq1-csp-hmac-3', isMinor: false, consentAt: csConsent, privacyVersion: 'ceq1', status: 'confirmed', confirmedAt: new Date('2026-10-04T00:00:00Z'), createdAt: new Date('2026-10-04T00:00:00Z') },
    ],
  });

  // (q2) §CARDSHOW-EVENTOS — tres contactos sobre el evento LEGADO (existe por migración): A vendedor con nota ⇒ contacted; B patrocinador
  //      con patrocinio pagado y baja de avisos ⇒ closed; C asistente con mesa apartada sin pagar ⇒ none. Prefijo `CEQ1` en el nombre.
  const ceqA = await h.prisma.cardShowContact.create({ data: { firstName: 'CEQ1 Alfa', nameNorm: 'ceq1 alfa', email: 'ceq1-cc-a@ceq1.local', isMerchant: true, createdAt: new Date('2026-11-01T00:00:00Z'), consentOrigins: [{ source: 'notify_next', consentAt: '2026-12-01T00:00:00.000Z', privacyVersion: currentPrivacyVersion({ get: (k: string) => process.env[k] }) }] } });
  const ceqB = await h.prisma.cardShowContact.create({ data: { firstName: 'CEQ1 Beta', nameNorm: 'ceq1 beta', email: 'ceq1-cc-b@ceq1.local', isSponsor: true, createdAt: new Date('2026-11-02T00:00:00Z'), noticesUnsubscribedAt: new Date('2026-11-01T00:00:00Z'), noticesUnsubscribedBy: 'self' } });
  const ceqC = await h.prisma.cardShowContact.create({ data: { firstName: 'CEQ1 Gama', nameNorm: 'ceq1 gama', email: 'ceq1-cc-c@ceq1.local', createdAt: new Date('2026-11-03T00:00:00Z') } });
  await h.prisma.cardShowContactNote.create({ data: { contactId: ceqA.id, eventId: 'cs-event-2026-12', text: 'CEQ1 nota', authorUserId: 'ceq1-author' } });
  await h.prisma.cardShowSponsorship.create({ data: { eventId: 'cs-event-2026-12', contactId: ceqB.id, amountCents: 100000, paidAt: new Date('2026-11-02T00:00:00Z') } });
  await h.prisma.cardShowTable.create({ data: { eventId: 'cs-event-2026-12', number: 9001, priceCents: 0, contactId: ceqC.id } });

  // (q3) §CARDSHOW-BOLETOS §11 — evento propio con tres boletos (en línea: Uno anticipado y llegado, Dos del día; puerta: Tres
  //      anticipado) y un pase: `kind`, `tier`, `origin` y `arrived` dejan cada uno un conjunto distinto.
  await h.prisma.cardShowEvent.create({
    data: { id: 'ceq1-cs-att', slug: 'ceq1-cs-att', name: 'CEQ1 asistentes', shortName: 'CEQ1', venueName: 'CEQ1', days: { create: [{ id: 'ceq1-cs-att-day', date: new Date('2031-04-19T00:00:00Z'), opensAt: '10:00', closesAt: '20:00' }] } },
  });
  await h.prisma.cardShowPassSeason.create({ data: { id: 'ceq1-cs-att-season', year: 2031, priceCents: 15000, capacity: 10 } });
  const csOrder = (n: number, extra: Record<string, unknown>) => ({
    id: `ceq1-cs-att-o${n}`, number: `CEQ1-ATT-${n}`, eventId: 'ceq1-cs-att', buyerFirstName: 'CEQ1', buyerLastName: 'Compra', buyerPhone: '5500000000', buyerEmail: `ceq1-cs-att-${n}@ceq1.local`,
    mailboxHmac: `ceq1-cs-att-hmac-${n}`, totalCents: 10000, status: 'paid' as const, paymentMethod: 'card' as const, paidAt: csConsent, consentAt: csConsent, privacyVersion: 'ceq1', clientKey: `ceq1-cs-att-k${n}`, accessTokenHash: 'ceq1', ...extra,
  });
  await h.prisma.cardShowTicketOrder.createMany({ data: [csOrder(1, {}), csOrder(2, { channel: 'door', paymentMethod: 'cash' }), csOrder(3, { kind: 'pass' })] });
  const csTicket = (n: number, orderId: string, name: string, priceTier: 'early' | 'day') => ({
    id: `ceq1-cs-att-t${n}`, orderId, eventId: 'ceq1-cs-att', dayId: 'ceq1-cs-att-day', priceTier, entryPriceCents: 10000, status: 'valid' as const, firstName: 'CEQ1', lastName: name, nameNorm: `ceq1 ${name.toLowerCase()}`, codeHash: `ceq1-cs-att-c${n}`,
  });
  await h.prisma.cardShowTicket.createMany({ data: [csTicket(1, 'ceq1-cs-att-o1', 'Uno', 'early'), csTicket(2, 'ceq1-cs-att-o1', 'Dos', 'day'), csTicket(3, 'ceq1-cs-att-o2', 'Tres', 'early')] });
  await h.prisma.cardShowArrival.create({ data: { ticketId: 'ceq1-cs-att-t1', dayId: 'ceq1-cs-att-day', arrivedAt: new Date('2031-04-19T17:00:00Z') } });
  await h.prisma.cardShowPass.create({
    data: { id: 'ceq1-cs-att-p1', orderId: 'ceq1-cs-att-o3', seasonId: 'ceq1-cs-att-season', priceCents: 15000, onCancel: 'share', status: 'valid', firstName: 'CEQ1', lastName: 'Pase', nameNorm: 'ceq1 pase', codeHash: 'ceq1-cs-att-pc1' },
  });

  // (r) 💰 v1.110⟨descuentos⟩ (§DSC.7) · `GET /admin/discount-codes?status=|state=` — cuatro códigos sueltos (⛔ sin lote: la
  //     lista sin `?batchId=` los excluye) con fechas fijas lejos de hoy (el `state` se deriva del reloj; así es estable):
  //     A vivo·active · B vencido·active · C programado·active · D vivo·PAUSADO. `?status=paused` = {D} ≠ base ≠ `active`
  //     {A,B,C}; `?state=expired` = {B} ≠ `scheduled` = {C} ≠ base (D es `paused`, fuera de los dos).
  const dsc = (code: string, startsAt: string, endsAt: string | null, status: 'active' | 'paused') => ({
    code, kind: 'percent' as const, percentPct: 10, startsAt: new Date(startsAt), endsAt: endsAt ? new Date(endsAt) : null, status,
    createdByUserId: cliente.id, createdAt: new Date(startsAt),
  });
  await h.prisma.discountCode.createMany({
    data: [
      dsc('CEQ1-DSC-A', '2026-01-01T00:00:00Z', null, 'active'),
      dsc('CEQ1-DSC-B', '2020-01-01T00:00:00Z', '2020-02-01T00:00:00Z', 'active'),
      dsc('CEQ1-DSC-C', '2098-01-01T00:00:00Z', null, 'active'),
      dsc('CEQ1-DSC-D', '2026-01-02T00:00:00Z', null, 'paused'),
    ],
  });

  // (s) PSA-ACABADO · `DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue?finish=` — carta propia; las filas las
  //     re-siembra `prepare` antes de CADA petición (el verbo borra).
  const geCard = await h.prisma.card.create({ data: { externalId: 'CEQ1-GE-DEL', setId: set.id, name: 'CEQ1 estimado PSA', number: 'GE1', rarity: 'Common', rarityCanonical: 'Common' } });

  return { setId: set.id, userId: cliente.id, geCardId: geCard.id };
}

// §CARDSHOW-EVENTOS: la tabla descarga el CSV de contactos decenas de veces; el tope de 10/h (medido en su propio spec) se sube aquí.
process.env.CS_CONTACTS_EXPORT_PER_HOUR = '100000';

describe('⭐ `C-EQ-1` — conformidad §0-Q, tabla-dirigida por HTTP', () => {
  let h: E2EHarness;
  let adminToken: string;
  /** `/vault/sealed` es del CLIENTE: se mide con sesión de cliente, que es como la vive quien la sufre. */
  let clienteToken: string;
  /** Token opaco `marketing-reader` de `GET /admin/marketing/aggregates` (v1.104); se borra en `afterAll`. */
  let marketingToken: string;
  let marketingTokenId: string | undefined;
  /** §LECTURA: un token `finance-reader` POR RUTA (120 peticiones/h cada uno: las propiedades de 4 filas de `ventas` no caben en uno solo con margen). Se borran en `afterAll`. */
  const lecturaTokens: Record<string, string> = {};
  const lecturaTokenIds: string[] = [];
  /** Token del enlace del mostrador (`X-Mostrador-Token`); se borra en `afterAll` (§CARDSHOW-MOSTRADOR). */
  let mostradorToken: string;
  let ctx: Ctx;

  beforeAll(async () => {
    h = await E2EHarness.create();
    // ⚠️ RE-SIEMBRA, no `ensureSeeded` (que solo siembra una BD VACÍA). Medido 2026-09-29 (BACKEND_NOTES «Release s5»
    // §10): tres ejes de `pending-publish` leen la ÚNICA pieza de esa cola que pone el seed (`E2E-STK-0001`, plataforma
    // `in_stock` sin caja), y `full-refund-vault` PS-64 corre `POST /admin/inventory/publish-all` GLOBAL —el verbo real,
    // a propósito— que la deja `listed`. Sin re-sembrar, esta suite medía lo que dejó la anterior: «FIXTURE VACÍO»
    // 3/3 corridas tras PS-64, 3/3 verdes sobre BD recién sembrada.
    await seedE2E(h.prisma);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    clienteToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    ctx = await sembrarFixture(h);
    const mk = await h.api<{ id: string; token: string }>('POST', '/admin/marketing/tokens', { token: adminToken, json: { label: 'ceq1 marketing-reader' } });
    expect(mk.status).toBe(201);
    marketingToken = mk.body.token;
    marketingTokenId = mk.body.id;
    for (const route of ['GET /lectura/ventas', 'GET /lectura/finanzas', 'GET /lectura/mas-vendido']) {
      const lt = await h.api<{ id: string; token: string }>('POST', '/admin/lectura/tokens', { token: adminToken, json: { label: `ceq1 ${route.slice(13)}` } });
      expect(lt.status).toBe(201);
      lecturaTokens[route] = lt.body.token;
      lecturaTokenIds.push(lt.body.id);
    }
    // Máximo 3 tokens activos (LEC-15): `inventario` comparte el de `mas-vendido`.
    lecturaTokens['GET /lectura/inventario'] = lecturaTokens['GET /lectura/mas-vendido'];
    const ml = await h.api<{ token: string }>('POST', '/admin/card-show/mostrador/link', { token: adminToken, json: {} });
    expect(ml.status).toBe(201);
    mostradorToken = ml.body.token;
  }, 180000);

  afterAll(async () => {
    if (h && marketingTokenId) {
      await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId: marketingTokenId } });
      await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: marketingTokenId } });
      await h.prisma.marketingApiToken.deleteMany({ where: { id: marketingTokenId } });
    }
    if (h && lecturaTokenIds.length) {
      await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: { in: lecturaTokenIds } } });
      await h.prisma.marketingApiToken.deleteMany({ where: { id: { in: lecturaTokenIds } } });
    }
    if (h) await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    if (h) await limpiarFixture(h);
    await h?.close();
  });

  const tokenDe = (row: AxisRow): { token?: string; headers?: Record<string, string> } =>
    row.auth === 'admin'
      ? { token: adminToken }
      : row.auth === 'customer'
        ? { token: clienteToken }
        : row.auth === 'marketing'
          ? { token: marketingToken }
          : row.auth === 'mostrador'
            ? { headers: { 'x-mostrador-token': mostradorToken } }
            : row.auth === 'lectura'
              ? { token: lecturaTokens[row.route] }
              : {};

  const get = async (row: AxisRow, value: string): Promise<ApiRes> => {
    if (row.prepare) await row.prepare(h, ctx);
    const res = (await h.api<ErrorBody>(row.method ?? 'GET', url(row, ctx, value), tokenDe(row))) as ApiRes;
    return row.observa ? row.observa(h, res) : res;
  };

  /**
   * ⭐ v1.104 — la fila 1 del SELECTOR (§0-Q punto 6-bis): `400 VALIDATION_ERROR` con la forma del punto 2 —
   * `field` = el param, `allowed` = el dominio declarado, ⛔ sin `details.value`.
   */
  const selector400 = (row: AxisRow, res: ApiRes) => {
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.field).toBe(row.field ?? row.param);
    expect([...(res.body.error.details.allowed as string[])].sort()).toEqual([...row.allowed].sort());
    expect(res.body.error.details.value).toBeUndefined();
  };

  /** La aserción conforme de cada propiedad, en UN sitio: la excepción usa la misma llave. */
  const CONFORME: Record<Propiedad, (row: AxisRow, res: ApiRes, extra: Extra) => void> = {
    // Punto 1 fila 1 — vacío ≡ ausente ⇒ `200`. En un `?sort=` (punto 6): el DEFAULT, también `200`.
    // ⭐ v1.104 — en un SELECTOR (punto 6-bis) sin default declarado: `400 {field, allowed}` (no hay «todos»).
    vacio: (row, res) => (row.clazz === 'SELECTOR' ? selector400(row, res) : expect(res.status).toBe(200)),
    // ⚠️ Las dos mitades, no una: `if (x)` deja pasar `' '` (un espacio es truthy) y `raw === ''` no
    // lo atrapa (un espacio no es la cadena vacía).
    espacios: (row, res) => (row.clazz === 'SELECTOR' ? selector400(row, res) : expect(res.status).toBe(200)),
    /**
     * ⭐⭐ **Punto 1 fila 2 — y es la propiedad que `QA-M3` demostró VACÍA.**
     *
     * Aquí decía, entero: `filtra: (_row, res) => expect(res.status).toBe(200)`. **Miraba el código
     * de estado y nada más.** QA lo midió con una mutación en `inventory.controller.ts:204` que
     * dejaba `parseEnumFilter` **validando** (basura ⇒ `400` igual) y **tiraba el valor**: `C-EQ-1`
     * salió **3/3 VERDE** y la suite backend entera también — *ningún test del proyecto mordía*.
     * Reproducido por mí antes de tocar nada: **3/3 verde** (N=3, `QA-M3`) y **3/3 verde** (N=3,
     * `QA-M4`). Un título que dice «FILTRA» sobre una aserción que no lo comprueba es la
     * caducidad-con-autoridad que este fichero existe para matar, **dentro del fichero**.
     *
     * Ahora son tres aserciones, y cada una cierra un modo de fallo distinto:
     *
     *  1. **el fixture tiene con qué** — sin filas que excluir, «filtra» no es observable y el `200`
     *     sería un verde **por omisión**. Es la mitad que convierte un hueco en un rojo: el día que
     *     un endpoint se quede sin fixture, esto lo dice en vez de callarlo;
     *  2. **el token CAMBIA el resultado** (`valid` ≠ sin filtrar) ⇒ *validar y tirar el valor* es
     *     ROJO. Ésta es literalmente `QA-M3`;
     *  3. **el token DISCRIMINA** (`valid` ≠ `alterno`) ⇒ *devolver vacío ante cualquier token*
     *     también es ROJO. Sin ella, un filtro que borra la lista pasaría la (2) tan campante.
     */
    filtra: (row, res, extra) => {
      expect(res.status).toBe(200);
      if (row.clazz === 'SELECTOR') {
        // ⭐ v1.104 (punto 6-bis): un selector no tiene base «sin filtrar» (vacío ⇒ 400). Lo que se mide es que el
        // token PRODUCE un recurso (hay datos) y que dos tokens producen recursos DISTINTOS — la mutación «el
        // selector se ignora / clampa a un recurso fijo» da huellas iguales ⇒ ROJO.
        const obsS = row.obs ?? OBS_LISTA;
        expect(`${idOf(row)} · hay datos`).toBe(obsS.hayDatos(res) ? `${idOf(row)} · hay datos` : `${idOf(row)} · RECURSO VACÍO`);
        const alt = extra.alterno!;
        expect(alt.status).toBe(200);
        expect(distanciaDe(obsS)(obsS.huella(res), obsS.huella(alt))).toBeGreaterThan(ruidoDe(obsS));
        return;
      }
      const base = extra.base!;
      expect(base.status).toBe(200);
      const obs = row.obs ?? OBS_LISTA;
      // (1) medible: si el fixture está vacío, esto NO se puede afirmar — y se dice, no se calla.
      expect(`${idOf(row)} · hay datos SIN filtrar`).toBe(
        obs.hayDatos(base) ? `${idOf(row)} · hay datos SIN filtrar` : `${idOf(row)} · FIXTURE VACÍO`,
      );
      // (2) `QA-M3`: el token cambia el resultado — por ENCIMA del ruido del instrumento, no solo
      //     «distinto» (ver `Obs.distancia`: en el XLSX un `!==` se satisfacía por ruido).
      const dist = distanciaDe(obs);
      const ruido = ruidoDe(obs);
      expect(dist(obs.huella(res), obs.huella(base))).toBeGreaterThan(ruido);
      // (3) el token discrimina (solo donde el dominio tiene con qué: ver `alterno`).
      if (row.alterno !== undefined) {
        const alt = extra.alterno!;
        expect(alt.status).toBe(200);
        expect(dist(obs.huella(res), obs.huella(alt))).toBeGreaterThan(ruido);
      }
    },
    error: (row, res) => {
      // `400` y no `422`: es query, no cuerpo. Un `422` aquí es incumplimiento, no estilo de módulo.
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      // `details.field` OBLIGATORIO SIEMPRE — el nombre del param tal como lo mandó el cliente.
      expect(res.body.error.details.field).toBe(row.field ?? row.param);
      // `details.allowed` OBLIGATORIO y == el dominio DECLARADO (derivado, no transcrito).
      expect([...(res.body.error.details.allowed as string[])].sort()).toEqual([...row.allowed].sort());
    },
    value: (row, res) => {
      if (row.echoValue) {
        expect(res.body.error.details.value).toBe(BASURA);
      } else {
        // El dominio de `details` de §0-Q son `field` + `allowed`: quien recibe el `400` ya tiene el
        // valor, lo mandó él. Encenderlo en un eje nuevo es ensanchar §0-Q ⇒ arquitecto (regla 9).
        expect(res.body.error.details.value).toBeUndefined();
      }
    },
    // `' pending'` es entrada mal formada ⇒ `400`; no es un `pending` con adornos. En un eje CSV la
    // regla única «se recorta la SINTAXIS, nunca el TOKEN» hace que `%20tok` sí filtre.
    sinNormalizar: (row, res) => expect(res.status).toBe(row.csv ? 200 : 400),
    cota: (_row, res) => {
      expect(_row).toBeDefined();
      expect(res.status).toBe(400);
      // Ni en `message` ni en `details`: las DOS puntas del eco, no una.
      expect(res.text.includes(LARGO)).toBe(false);
      expect(res.text.length).toBeLessThan(2000);
    },
  };

  const VALOR: Record<Propiedad, (row: AxisRow) => string> = {
    vacio: () => '',
    espacios: () => '%20',
    filtra: (row) => row.valid,
    error: () => BASURA,
    value: () => BASURA,
    sinNormalizar: (row) => `%20${row.valid}`,
    cota: () => LARGO,
  };

  const TITULO: Record<Propiedad, string> = {
    vacio: 'punto 1 · fila 1 — la cadena VACÍA no filtra (o da el default): `200`, ⛔ nunca `400`',
    espacios: 'punto 1 · fila 1 — SOLO ESPACIOS (`%20`) se trata igual que el vacío: `200`',
    filtra:
      'punto 1 · fila 2 — ⭐ un token del dominio FILTRA DE VERDAD (u ORDENA): el resultado CAMBIA ' +
      'respecto de no filtrar y DISCRIMINA de otro token (⛔ `QA-M3`: `200` no demuestra nada)',
    error: 'punto 1 · fila 3 + punto 2 — basura ⇒ `400` con `field` y `allowed` (⛔ NO `422`)',
    value: 'punto 2 — `details.value`: obligatorio en los 6 públicos, ⛔ PROHIBIDO en el resto',
    sinNormalizar: 'punto 1 · ⛔ el `trim()` decide si viene VACÍO, NO «arregla» el token',
    cota: '⭐ punto 2 — la COTA DEL ECO: el tamaño de la respuesta NO lo decide quien la pide',
  };

  const PROPIEDADES: readonly Propiedad[] = ['vacio', 'espacios', 'filtra', 'error', 'value', 'sinNormalizar', 'cota'];

  /**
   * Las respuestas EXTRA que solo la propiedad `filtra` necesita: el resultado **sin filtrar** y el
   * del token **alterno**. Se piden aquí y no dentro de `CONFORME` para que la aserción siga siendo
   * pura (recibe respuestas, no hace red) — y para que la excepción medida reciba exactamente lo
   * mismo que la fila conforme.
   */
  const extrasDe = async (p: Propiedad, row: AxisRow): Promise<Extra> =>
    p !== 'filtra'
      ? {}
      : {
          // Un SELECTOR no tiene base (vacío ⇒ 400): no se pide.
          ...(row.clazz === 'SELECTOR' ? {} : { base: await get(row, '') }),
          ...(row.alterno !== undefined ? { alterno: await get(row, row.alterno) } : {}),
        };

  for (const p of PROPIEDADES) {
    describe(TITULO[p], () => {
      it.each(exigidas(p))('%s ⇒ conforme', async (_id, row) => {
        const res = await get(row, VALOR[p](row));
        CONFORME[p](row, res, await extrasDe(p, row));
      });

      const conExcepcion = exceptuadas(p);
      if (conExcepcion.length > 0) {
        /**
         * ⛔ **Excepción MEDIDA, no exigida.** Se fija la conducta de HOY para que el cambio, cuando
         * llegue, **sea visible**. Si esto se pone rojo no es una regresión: es que alguien cerró el
         * hallazgo y tiene que venir aquí a borrar la excepción.
         */
        describe('⛔ EXCEPCIONES medidas (ver `motivo`) — conducta de HOY congelada', () => {
          it.each(conExcepcion)('%s — hoy NO conforma, y aquí está por qué', async (_id, row) => {
            const exc = row.excepciones![p]!;
            expect(exc.motivo.length).toBeGreaterThan(80); // una excepción sin motivo no es una excepción
            const res = await get(row, VALOR[p](row));
            exc.hoy(res, await extrasDe(p, row));
          });
        });
      }
    });
  }

  /**
   * §0-Q punto 3 declara el dominio de `?productType=` de `/catalog/cards` **sin `sealed`** (clase
   * R). Mientras `D-EQ-3` no cierre, el token se sigue aceptando: se fija para que deje de
   * aceptarse **con ruido**, no en silencio.
   */
  /**
   * ⭐ **El candado del candado.** `valid` y `alterno` son la munición de la propiedad `filtra`: si
   * una fila nueva se escribe sin `alterno`, la aserción (3) se salta **en silencio** y la fila
   * vuelve a la conformidad de mentira que `QA-M3` midió. Aquí se exige que la omisión solo sea
   * legítima donde es estructural — dominio de UN solo token — y que los dos tokens sean del
   * dominio DECLARADO y distintos entre sí.
   */
  /**
   * ⭐ **La cola de enrutamiento no desaparece: se muda.** Las seis filas de la bóveda salieron de
   * `SIN_CLASE_DECLARADA` (22 → 16) porque su CONDUCTA ya cumple §0-Q — pero su **fila en §0-Q punto
   * 4 sigue sin existir**, y eso lo decide el arquitecto (regla 9). Fijado con `toEqual` para que
   * ni se olvide ni crezca en silencio: si alguien mete una fila nueva marcándola
   * `PENDIENTE-ARQUITECTO` sin escribirla aquí, esto se pone rojo.
   */
  it('⭐ las filas SIN fila en §0-Q punto 4 están NOMBRADAS (⇒ arquitecto, regla 9)', () => {
    const pendientes = REGISTRO.filter((r) => r.filaEn0Q === 'PENDIENTE-ARQUITECTO').map(idOf).sort();
    expect(pendientes).toEqual([
      // PSA-ACABADO (C-EQ-1, contrato §4): `finish` del DELETE de estimados PSA = SELECTOR; fila de §0-Q aún no escrita.
      'DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue?finish=',
      // ⛔ `GET /accessories?category=` y `GET /admin/accessories?category=` estuvieron aquí en §83.ceq1 y **SALIERON en
      // v1.86.5** (`179d8163`): el arquitecto escribió sus filas en §0-Q punto 4.
      // ⭐ `EQ-D1` lote 2 (este pase): 5 ejes de ORDEN/RANGO cuya CONDUCTA ya conforma pero cuya fila
      // de §0-Q punto 4 sigue pendiente del arquitecto (regla 9).
      // ⭐ §M4-SHIP (QA BLOQ-2(a), v1.80.7.1 `D-EQ-4`): los SIETE ejes del stream «Pedidos por preparar» — clase
      // decidida (§M4-SHIP.1: E/E/E/E/L + `?reason=` L), conducta medida aquí, fila de §0-Q punto 4 pendiente.
      'GET /admin/finance/shrinkage?reason=',
      'GET /admin/inventory/master-sets?sort=',
      'GET /admin/manual-refunds?status=',
      // ⛔ `GET /admin/orders?refundReview=` estuvo aquí desde v1.80.8.6 y **SALIÓ en v1.80.8.8** ((10).3): el
      // arquitecto escribió su fila en §0-Q punto 4 (clase L, dominio `pending`).
      'GET /admin/refunds?kind=',
      'GET /admin/refunds?requestedByRole=',
      'GET /admin/refunds?status=',
      'GET /admin/replacement-cases?source=',
      'GET /admin/replacement-cases?state=',
      // ⛔ Los cinco ejes de `GET /admin/reports/sales*` (§AN) estuvieron aquí en v1.85 y **SALIERON en AN-1.2**: el
      // arquitecto escribió sus filas en §0-Q punto 4 (`API_CONTRACT §15.12`, commit `50b5faeb`).
      // ⛔ `GET /admin/shipments?alert=` y `?labelSource=` estuvieron aquí en v1.80.12.12 y **SALIERON en v1.80.12.13**
      // (§19.32.1): el arquitecto escribió sus filas en §0-Q punto 4.
      // ⛔ `GET /admin/shipments/picking-list?destination=` estuvo aquí en v1.78 y **SALIÓ en
      // v1.78.1**: el arquitecto escribió su fila en §0-Q punto 4 (`API_CONTRACT.md:5231`). Es el
      // movimiento que esta lista existe para hacer visible — una pendiente se cierra **por el
      // contrato**, no borrándola de aquí.
      // ⛔ Los cuatro ejes de `GET /admin/reports/wishlist-demand*` (§WSH.8) estuvieron aquí en v1.87 y **SALIERON en
      // v1.88⟨release-s7⟩**: el arquitecto escribió sus filas en §0-Q punto 4 (BACKEND_NOTES §85).
      'GET /admin/vaults/:userId/master-sets?sort=',
      'GET /admin/vaults/:userId/sealed?condition=',
      'GET /admin/vaults/:userId/sealed?sealedSubtype=',
      'GET /admin/vaults/:userId/sealed?sort=',
      'GET /admin/vaults?sort=',
      // ⭐ §LECTURA (API_CONTRACT_LECTURA §2): los SIETE ejes de dominio cerrado de las tres rutas del asistente (los mismos literales que el panel de ventas/P&L);
      // conducta medida aquí con el token `finance-reader`, fila de §0-Q punto 4 pendiente del arquitecto (regla 9).
      'GET /lectura/finanzas?kind=',
      'GET /lectura/mas-vendido?preset=',
      'GET /lectura/mas-vendido?topSort=',
      'GET /lectura/ventas?groupBy=',
      'GET /lectura/ventas?kind=',
      'GET /lectura/ventas?preset=',
      'GET /lectura/ventas?topSort=',
      'GET /vault/master-sets?sort=',
      'GET /vault/portfolio/history?range=',
      'GET /vault/sealed?condition=',
      'GET /vault/sealed?sealedSubtype=',
      'GET /vault/sealed?sort=',
    ]);
  });

  it('⭐ coherencia del REGISTRO — `alterno` solo se omite si el dominio tiene UN token', () => {
    const malas = REGISTRO.filter(
      (r) =>
        !r.allowed.includes(r.valid) ||
        (r.alterno === undefined ? r.allowed.length > 1 : !r.allowed.includes(r.alterno) || r.alterno === r.valid),
    ).map((r) => `${idOf(r)} (valid=${r.valid}, alterno=${r.alterno ?? '—'}, |dominio|=${r.allowed.length})`);
    expect(malas).toEqual([]);
  });

  /**
   * ⭐⭐ **`R3` — la estabilidad de la huella deja de ser una frase y pasa a ser una medición.**
   *
   * La propiedad `filtra` compara huellas entre peticiones distintas. Si la huella de un endpoint no
   * fuera **estable entre dos llamadas idénticas** (un `now()` en el DTO, un orden no determinista),
   * la fila saldría roja **por el instrumento**, no por el producto — y la salida barata sería
   * aflojar la propiedad para todos.
   *
   * Hasta hoy eso se afirmaba en prosa («N=2 por eje sobre las 26 filas: estable en todas») y la
   * frase **caducó sola** cuando entraron las seis de la bóveda. Ahora se mide **sobre las filas que
   * haya**: una fila nueva se comprueba sola, y ninguna frase puede volver a cubrir lo que nadie
   * miró. N=2 por fila, que es lo que hace falta para detectar no-determinismo por llamada.
   */
  it.each(REGISTRO.map((r) => [idOf(r), r] as const))(
    '%s — huella ESTABLE entre dos llamadas idénticas (si no, la propiedad `filtra` mide el instrumento)',
    async (_id, row) => {
      const obs = row.obs ?? OBS_LISTA;
      const a = await get(row, row.valid);
      const b = await get(row, row.valid);
      // Por debajo del ruido DECLARADO del instrumento (0 para todo lo que es JSON ⇒ igualdad).
      expect(distanciaDe(obs)(obs.huella(a), obs.huella(b))).toBeLessThanOrEqual(ruidoDe(obs));
    },
  );

  /**
   * ⭐ v1.104 (punto 6-bis) — el SELECTOR AUSENTE (la llave no viaja) también es `400 {field, allowed}`: las propiedades
   * de arriba solo mandan `?x=` (vacío) y `?x=%20`; ésta cierra la tercera entrada de la fila 1.
   */
  const selectores = REGISTRO.filter((r) => r.clazz === 'SELECTOR');
  it('⭐ hay filas SELECTOR (si no, el bloque de abajo no mide nada)', () => {
    expect(selectores.map(idOf).sort()).toEqual([
      'GET /admin/card-show/contacts/export.csv?purpose=',
      'GET /admin/card-show/events/:id/attendees/export.csv?purpose=',
      'GET /admin/card-show/events/:id/page/preview?as=',
      'GET /admin/marketing/aggregates?pantalla=',
      'GET /admin/marketing/export?format=',
      'GET /admin/marketing/export?pantalla=',
      'GET /admin/marketing/panel?pantalla=',
    ].concat(['DELETE /admin/pricing/graded-estimates/:cardId/:gradeValue?finish=']).sort());
  });
  it.each(selectores.map((r) => [idOf(r), r] as const))('%s AUSENTE ⇒ 400 {field, allowed} (SELECTOR sin default)', async (_id, row) => {
    const extra = row.extra ? row.extra(ctx) : '';
    if (row.prepare) await row.prepare(h, ctx);
    const res = (await h.api<ErrorBody>(row.method ?? 'GET', `${pathOf(row, ctx)}${extra ? `?${extra}` : ''}`, tokenDe(row))) as ApiRes;
    selector400(row, res);
  });

  it('⛔ `D-EQ-3` (frontend primero) — `/catalog/cards?productType=sealed` HOY devuelve `200`', async () => {
    const row = REGISTRO.find((r) => r.route === 'GET /catalog/cards' && r.param === 'productType')!;
    expect((await get(row, 'sealed')).status).toBe(200);
  });

  // ── Casos movidos desde `catalog-enum-filters-empty` y `admin-enum-filters-500` (HEAP-INTEG-94; el resto ya lo cubre el REGISTRO) ──
  describe('`/catalog/cards?sealedSubtype=` (D-EQ-3, sin fila en el REGISTRO): vacío/espacio ⇒ 200, basura ⇒ 400 con `details.value`', () => {
    const pub = (path: string) => h.api<ErrorBody>('GET', path, {});
    it.each(['%20', ''])('`?sealedSubtype=%s` ⇒ 200 (no filtra)', async (v) => {
      expect((await pub(`/catalog/cards?sealedSubtype=${v}`)).status).toBe(200);
    });
    it('`?sealedSubtype=bogus` ⇒ 400 VALIDATION_ERROR {field, allowed[], value:"bogus"}', async () => {
      const res = await pub('/catalog/cards?sealedSubtype=bogus');
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.field).toBe('sealedSubtype');
      expect(Array.isArray(res.body.error.details.allowed)).toBe(true);
      expect(res.body.error.details.value).toBe('bogus');
    });
  });

  describe('`GET /catalog/sealed?productType=` NO es un eje: llave desconocida ⇒ 200 (no 400)', () => {
    it.each(['%20', 'bogus', 'raw'])('`?productType=%s` ⇒ 200', async (v) => {
      expect((await h.api<ErrorBody>('GET', `/catalog/sealed?productType=${v}`, {})).status).toBe(200);
    });
  });

  describe('`?condition=%20NM` (token con espacio delante) ⇒ 400 con `details.field`, NO se normaliza a `NM`', () => {
    it('`/catalog/cards?condition=%20NM`', async () => {
      const res = await h.api<ErrorBody>('GET', '/catalog/cards?condition=%20NM', {});
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.field).toBe('condition');
    });
  });

  describe('§0-Q.1 — vacío/espacio/tab ≡ ausente en los seis ejes admin: 200 y el MISMO `total` que sin filtro', () => {
    const EJES_VACIO: ReadonlyArray<readonly [string, string]> = [
      ['/admin/orders', 'status'],
      ['/admin/disputes', 'status'],
      ['/admin/shipments', 'status'],
      ['/admin/inventory/items', 'status'],
      ['/admin/inventory/items', 'ownerType'],
      ['/admin/inventory/items', 'zone'],
    ];
    it.each(EJES_VACIO)('`GET %s` · `?%s=` vacío/%%20/%%09', async (base, field) => {
      const sin = await h.api<ErrorBody>('GET', base, { token: adminToken });
      expect(sin.status).toBe(200);
      const total = (sin.body as unknown as { total: number }).total;
      expect(typeof total).toBe('number');
      for (const [etiqueta, valor] of [['vacío', ''], ['espacio', '%20'], ['tab', '%09']] as const) {
        const res = await h.api<ErrorBody>('GET', `${base}?${field}=${valor}`, { token: adminToken });
        expect({ etiqueta, field, status: res.status }).toEqual({ etiqueta, field, status: 200 });
        expect({ etiqueta, field, total: (res.body as unknown as { total: number }).total }).toEqual({ etiqueta, field, total });
      }
    });
  });

  describe('`/admin/inventory/items`: tres ejes a la vez', () => {
    it('los tres inválidos ⇒ 400 y `details.field` es uno de los tres', async () => {
      const res = await h.api<ErrorBody>('GET', '/admin/inventory/items?status=x&ownerType=y&zone=z', { token: adminToken });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(['status', 'ownerType', 'zone']).toContain(res.body.error.details.field);
    });
    it('los tres válidos ⇒ 200', async () => {
      const res = await h.api<ErrorBody>('GET', '/admin/inventory/items?status=in_stock&ownerType=platform&zone=platform_stock', { token: adminToken });
      expect(res.status).toBe(200);
    });
  });

  describe('§0-Q.1 — parámetro REPETIDO (`?x=a&x=b`) ⇒ 400 con `details.field`, en los seis ejes admin de P-84', () => {
    const EJES_REPETIDO: ReadonlyArray<readonly [string, string]> = [
      ['/admin/orders', 'status'],
      ['/admin/disputes', 'status'],
      ['/admin/shipments', 'status'],
      ['/admin/inventory/items', 'status'],
      ['/admin/inventory/items', 'ownerType'],
      ['/admin/inventory/items', 'zone'],
    ];
    it.each(EJES_REPETIDO)('`GET %s` · `?%s` repetido ⇒ 400 (⛔ nunca 500)', async (base, field) => {
      const res = await h.api<ErrorBody>('GET', `${base}?${field}=a&${field}=b`, { token: adminToken });
      expect({ field, status: res.status }).toEqual({ field, status: 400 });
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details.field).toBe(field);
    });
  });
});
describe('⭐⭐ `C-EQ-1` — DESCUBRIMIENTO: ningún `@Query` sin clase declarada', () => {
  /**
   * ⭐⭐ **`R1` — las cuatro listas y EL CRUCE viven en `test/helpers/query-axis-cross.ts`.**
   *
   * No es una mudanza de higiene: el **canario** (`test/enum-query-census-canary.spec.ts`) tenía su
   * propia `huerfanos()` con **tres** listas y `noEnum` **por nombre** — o sea certificaba el cruce
   * que `QA-M4` refutó, no el que se embarca. techlead lo razonó y no hay vuelta: *el canario no
   * importaba ni una lista del spec, luego revertir la partición no podía poner roja ninguna
   * aserción suya*. Ahora los dos importan **la misma función y las mismas listas**, y eso lo
   * comprueba el propio canario (su test de costura mira este fichero).
   */
  const sites = censusQueryAxes(SRC);
  const registrados = new Set(REGISTRO.map((r) => `${r.route}::${r.param}`));

  it('el escáner ve la app REAL (ancla: si dejara de ver código, esto lo dice)', () => {
    // Sin ancla, un escáner que devolviera `[]` pasaría TODOS los cruces en verde: el fallo
    // silencioso. Medido el 2026-09-13 sobre `2e40a8b`: 176 `@Query` en código, 18 controllers.
    expect(sites.length).toBeGreaterThanOrEqual(170);
    expect(new Set(sites.map((s) => s.file)).size).toBeGreaterThanOrEqual(18);
    // Y ve rutas COMPLETAS, no solo nombres de param: la resolución del prefijo `@Controller` es
    // parte de lo que se vigila (un `?status=` son cinco ejes distintos, no uno).
    expect(sites.some((s) => s.key === 'GET /admin/pricing/pending::context')).toBe(true);
    expect(sites.some((s) => s.key === 'GET /catalog/cards::finish')).toBe(true);
  });

  /** Las cinco fuentes de clase, tal como las cruza `huerfanos()` — la MISMA que usa el canario. */
  const LISTAS = {
    transversal: NO_ENUM_TRANSVERSAL,
    porRuta: NO_ENUM_POR_RUTA,
    registro: [...registrados],
    sinClase: SIN_CLASE_DECLARADA,
    sinNombre: QUERY_SIN_NOMBRE,
  };

  it('⭐ ningún `@Query` fuera de las CINCO listas (si sale uno: su clase la decide el ARQUITECTO)', () => {
    const porFichero = new Map(sites.map((s) => [s.key, s.file]));
    expect(
      // El mensaje es parte del candado: quien lo tope tiene que saber que la salida NO es añadirlo
      // a `NO_ENUM_TRANSVERSAL` sin medir — esa lista absuelve GLOBALMENTE y tiene tope (`R2a`).
      huerfanos(sites, LISTAS).map((k) => `${k}   @ ${porFichero.get(k)}`),
    ).toEqual([]);
  });

  /**
   * ⭐ **TRINQUETE — estos dos números solo pueden BAJAR.** (techlead, condición `C1`.)
   *
   * La primera versión de este bloque se titulaba *«no puede crecer ni encogerse»* y solo
   * comprobaba lo segundo: que toda llave de la cola siguiera existiendo en el código. **La mitad de
   * «crecer» no estaba implementada**, y `docs/archive/TECH_DEBT.md` la afirmaba como hecha — o sea, este
   * pase, que existe para cerrar la clase *«afirmación de mecanismo que nadie mide»*, estaba
   * **abriendo una instancia nueva de esa misma clase**. techlead lo leyó y tiene razón.
   *
   * **Por qué un número y no una fecha de caducidad: una fecha no falla; un número sí.** Y el
   * argumento que lo hace bloqueante: *«hay que escribirlo a mano» y «nadie lo nota» son
   * compatibles* — de 22 a 40 hay **dieciocho diffs de una línea**, cada uno intachable en su PR.
   * Con el tope, la entrada nº 23 deja de ser un diff de una línea y pasa a ser una conversación:
   * hay que **subir el número a mano**, y eso se ve en la revisión.
   *
   * ⛔ **Subir cualquiera de estos dos topes es cambiar la deuda aceptada**, no arreglar un test.
   * *Un número que solo puede bajar es una deuda que se paga; una lista sin número es una deuda que
   * crece.*
   */
  it('⭐ TRINQUETE — la cola de enrutamiento solo puede ENCOGER (nunca crecer en silencio)', () => {
    // ⭐⭐ `R3` — el tamaño del REGISTRO, con LITERAL. La prosa de este fichero llegó a decir «25
    // filas», «26 filas» y «las 26» cuando había **32**, y una de esas frases afirmaba haber medido
    // la estabilidad «sobre las 26 filas» — cubriendo las seis de la bóveda **sin haberlas medido**.
    // Es la clase que §4.37.1-a declara mortal, dentro del fichero que se declara «la ÚNICA
    // autoridad», y ya van tres veces aquí (`QA-M3`, `C2`, ésta). *Ya que el pase entero defiende
    // que un número sí falla y una fecha no*, el conteo se fija donde falla.
    // 26 transcritas de §0-Q punto 4 + 6 de la bóveda (`EQ-D0`, `filaEn0Q: 'PENDIENTE-ARQUITECTO'`)
    // + 4 de `EQ-D1` (`?kind=`, `?scope=`, `?sort=` de los dos catálogos públicos) + 1 de `EQ-D2`
    // (`?state=` de `sealed-price-status`, M11 §10) + 1 de `EQ-D3` (`?productType=` de
    // `pending-publish`, M11) + 5 de `EQ-D1` LOTE 2 (este pase: `?sort=` de los 3 índices master set,
    // `?sort=` de `/admin/vaults`, `?range=` de `/vault/portfolio/history`) ⇒ 43.
    // Las 5 del lote 2 van `PENDIENTE-ARQUITECTO` (su fila de §0-Q NO existe todavía) ⇒ el conteo de
    // pendientes SUBE de 6 a 11. Las de `EQ-D1` lote 1/`EQ-D2`/`EQ-D3` fueron `transcrita` (su fila la
    // escribió el arquitecto en aquel pase) y por eso NO subían el conteo de pendientes.
    // ⭐ **43 → 44 (§M4-PREP, v1.78):** `?destination=` de `GET /admin/shipments/picking-list`, el eje
    // nuevo de «Pedidos a preparar». Entró `PENDIENTE-ARQUITECTO` (11 → 12) porque su fila en la
    // tabla de §0-Q punto 4 no existía.
    // ⭐ **v1.78.1 — vuelve a 11 SIN que `REGISTRO.length` se mueva:** el arquitecto escribió esa
    // fila (`API_CONTRACT.md:5231`, clase **L**) ⇒ el eje pasa a `transcrita`. Ninguna fila entra ni
    // sale del registro; lo que cambia es **quién debe algo**. Los dos números se leen juntos a
    // propósito: 44 fijo y 12→11 dice «se pagó una deuda», y 44→45 diría «entró un eje».
    // ⛔ Subir cualquiera de los dos sin una fila nueva justificada arriba es lo que esto impide.
    // ⭐ 44 → **51** y 11 → **18** (§M4-SHIP, QA BLOQ-2(a) sobre `c20451f`): SIETE ejes nuevos con clase decidida
    // (v1.80.7.1 §M4-SHIP.1) y SIN fila en §0-Q (`D-EQ-4`). Subir el literal es a propósito la conversación que el
    // trinquete exige: los 18 pendientes bajan a 11 cuando el arquitecto escriba las siete filas — ⛔ no retirándolos.
    // 💰 51 → **52** y 18 → **19** (v1.80.8.6, §M4-SHIP.18.12 (7)): `?refundReview=` de `GET /admin/orders`, clase L,
    // sin fila en §0-Q punto 4 (el contrato la pide «en el mismo commit»; no está) ⇒ PENDIENTE-ARQUITECTO.
    // ⭐ v1.80.8.8 ((10).3) — 52 fijo y 19 → **18**: el arquitecto escribió la fila de `?refundReview=` en §0-Q punto 4.
    // Se pagó una deuda; no salió ningún eje.
    // 💰 52 → **54** y 18 → **20** (v1.80.12.12, §M4-SHIP.19.31.10 pieza 1): `?labelSource=` (E) y `?alert=` (L) de
    // `GET /admin/shipments`, con clase decidida en §19.7 y SIN fila en la tabla de §0-Q punto 4 ⇒ PENDIENTE-ARQUITECTO.
    // ⭐ v1.80.12.13 (§19.32.1): 54 fijo y 20 → 18 (se pagó la deuda de `?labelSource=`/`?alert=`), y 💰 D2g 54 → **58**:
    // los cuatro ejes de `GET /admin/spend-alerts` (`kind`/`severity` E, `unseen`/`muted` L) entran YA `transcrita`.
    // 💰 v1.83 (§M11-SP.5, rama `claude/precio-sellado`): `?scope=` de `GET /admin/inventory/sealed-price-sheet`, clase L,
    // CON fila en §0-Q punto 4 ⇒ `transcrita`: los pendientes siguen en 18. Fusión de ambas ramas: 58 + 1 = **59**.
    // 💰 §AN (API_CONTRACT §15.2): 59 → **64** y 18 → **23** — `preset`/`groupBy`/`topSort` de `GET /admin/reports/sales` y
    // `preset`/`groupBy` de su CSV, clase L, SIN fila en la tabla de §0-Q punto 4 ⇒ PENDIENTE-ARQUITECTO (bajan a 18 cuando
    // el arquitecto escriba las cinco filas).
    // ⭐ AN-1.2 (`API_CONTRACT §15.12`, `50b5faeb`) — 64 fijo y 23 → **18**: el arquitecto escribió las cinco filas en §0-Q
    // punto 4. Se pagó una deuda; no salió ningún eje.
    // 💰 rev v1.86⟨accesorios⟩ (BACKEND_NOTES §83.ceq1): 64 → **66** y 18 → **20** — `?category=` de `GET /accessories` y de
    // `GET /admin/accessories`, clase E (`AccessoryCategory`), SIN fila en la tabla de §0-Q punto 4 ⇒ PENDIENTE-ARQUITECTO
    // (bajan a 18 cuando el arquitecto la escriba).
    // 💰 v1.86.5⟨accesorios⟩ (`179d8163`): 66 → **68** y 20 → **18** — el arquitecto escribió las filas de `?category=` (se
    // pagó la deuda) y entran YA `transcrita` `?active=`/`?soldOut=` del panel (clase L, salen de `NO_ENUM_POR_RUTA`).
    // 💰 rev v1.87⟨wishlist⟩ (§WSH.8): 64 → **68** y 18 → **22** — `?sort=`/`?dir=` de `GET /admin/reports/wishlist-demand` y de su
    // CSV, clase L, SIN fila en la tabla de §0-Q punto 4 ⇒ PENDIENTE-ARQUITECTO (bajan a 18 cuando el arquitecto la escriba).
    // ⭐ Fusión accesorios + wishlist (BACKEND_NOTES §85, sesión 7): las dos ramas subieron DESDE LA MISMA BASE (64/18), así
    // que el literal no es el máximo de los dos sino base + delta de cada una: 64 + 4 (accesorios) + 4 (wishlist) = **72**, y
    // 18 + 0 (accesorios: entraron `transcrita`) + 4 (wishlist) = **22**.
    // ⭐ v1.88⟨release-s7⟩ — 72 fijo y 22 → **18**: el arquitecto escribió en §0-Q punto 4 las cuatro filas de `?sort=`/`?dir=`
    // de la lista de compra y de su CSV. Se pagó una deuda; no salió ningún eje.
    // ⭐ v1.91⟨precios⟩ (M-75, §PRE.E) — 72 → **74** y 18 fijo: `?status=`/`?axis=` de `GET /admin/pricing/review-queue`
    // entran YA `transcrita` (el arquitecto escribió sus dos filas canónicas en §0-Q punto 4, commit d9f00293). Clase E,
    // dominio DERIVADO de `PriceReviewStatus`/`PriceAxis`. No sube ningún pendiente.
    // ⭐ v1.93⟨cardshow⟩ (C-EQ-1, contrato en `cb83a81`) — 74 → **83** y 18 fijo: los NUEVE ejes del panel del
    // Card Show entran YA `transcrita` (el arquitecto escribió sus nueve filas en §0-Q punto 4). `?status=`
    // leads/players (R, enum MENOS `pending`), `?type=`/`?day=` (E) y sus gemelos de `export.csv`, más
    // `?purpose=` de form-token (L, `FORM_PURPOSES`, default `leads`). No sube ningún pendiente.
    // ⭐ v1.104⟨ceq1-mkt⟩ (nota `CEQ-MKT-1`, `D-EQ-5`) — 83 → **89** y 18 fijo: `?pantalla=` ×3 y `?format=` del Panel de
    // Marketing (SELECTOR, L) y `?game=` de `/admin/card-show/players` y de su CSV (E, `CardShowGame`), todos `transcrita`.
    // 💰 v1.110⟨descuentos⟩ (§DSC.7) — 89 → **91** y 18 fijo: `?status=` (E) y `?state=` (L) de `GET /admin/discount-codes`
    // entran YA `transcrita` (el arquitecto escribió sus dos filas en §0-Q punto 4, v1.110). No sube ningún pendiente.
    // 💰 v1.116⟨ids⟩ (§IDS.4/.5) — 91 → **95** y 18 → **22**: `?language=`/`?stamped=` de `GET /catalog/cards` y de
    // `GET /admin/inventory/items`, clase decidida en §IDS (E y L) y SIN fila en §0-Q punto 4 ⇒ PENDIENTE-ARQUITECTO.
    // ⭐ v1.116.3⟨ids⟩ — 95 fijo y 22 → **18**: el arquitecto escribió las cuatro filas en §0-Q punto 4. Se pagó una deuda.
    // ⭐ §DEMANDA (C-EQ-1, API_CONTRACT_DEMANDA §1) — 96 → **101** y 19 fijo: `sort`/`dir`/`limit` de `GET /admin/reports/demand-gaps` y `sort`/`dir` de su CSV
    // (clase ORDEN, decidida por el arquitecto en el anexo ⇒ `transcrita`). No sube ningún pendiente.
    // ⭐ §REPORTES-CEO F2a — 101 → **103** y 19 fijo: `kind` de `GET /admin/reports/sales` y de `GET /admin/finance/pnl` (clase L, dominio en `sales-period.ts`;
    // API_CONTRACT_REPORTES §2). Sin fila propia en la tabla de §0-Q aún: se anota para el arquitecto en STATUS.
    // ⭐ §REPORTES-CEO F2b — 103 → **106** y 19 fijo: `kind` de `GET /admin/reports/finance/pnl`, y `groupBy`/`line` de `GET /admin/reports/finance/pnl/series` (clase L; dominios en
    // `reports-finance.service.ts`/`sales-period.ts`; API_CONTRACT_REPORTES §3). Sin fila propia en la tabla de §0-Q aún (como las de F2a): se anota para el arquitecto en STATUS.
    // §BOVEDA-COBRADA-SIN-PIEZAS — 106 → **108** (las dos `transcrita`: el arquitecto fijó E y L en §0-Q) y pendientes 19 fijo: `fulfillmentMode` (E) y `mismatch` (L) de `GET /admin/orders`.
    // ⭐ §PISO-COSTO F3 — 108 → **110** y 19 fijo: `status` y `kind` de `GET /admin/cost-floor/skus` (clase L; `transcrita`: API_CONTRACT_PISO_COSTO §4 «Clase de @Query»).
    // §ENVIOS-ARCHIVO — 110 → **111** (`GET /admin/shipments::view`, clase E; DECISIONES.md:180) y pendientes 19 fijo.
    // §CARDSHOW-MOSTRADOR — 111 → **112** y 19 fijo: `GET /card-show/mostrador/search::day`, clase E por precedente de admin/card-show/players::day.
    // §PEDIDOS-FALLIDOS — 112 → **113** y 19 fijo: `GET /admin/orders::failureReason`, clase E (API_CONTRACT_PEDIDOS_FALLIDOS §3; `transcrita`: la decidió el arquitecto).
    // §CARDSHOW-EVENTOS entrega 1 — 113 → **116** y 19 fijo: −4 filas de `?status=` de leads/players (ya no existe) y +7 del directorio de contactos, `transcrita` (filas escritas por el arquitecto en API_CONTRACT_CARDSHOW_EVENTOS(_CRITERIOS).md §1.1).
    // §CARDSHOW-EVENTOS E2 — 116 → **117** y 19 fijo: `GET /admin/card-show/events/:id/page/preview?as=` (SELECTOR cerrado; `transcrita`: FORMAS §6-bis del arquitecto).
    // §CARDSHOW-RECUPERA CSR-25 — 117 → **119** y 19 fijo: `kind` de `GET /admin/card-show/contacts` y de su `export.csv` (clase L, `transcrita`).
    // ⭐ §REPORTES-A — 119 → **123** y 19 fijo: `area`/`kind` de `GET /admin/reports/headline`, `kind` de `buylist/profit` y `groupBy` de `buylist/series` (clase L; dominios en `reports-a/`).
    // ⭐ §LAK/§SPEI — 123 → **127** y pendientes 19 fijo (las 4 filas quedan `transcrita`): `fulfillment` y `paymentMethod` de `GET /admin/orders`, `fulfillment` de `picking-list` y de `operations/flow` (clase E, derivadas de
    // `OrderFulfillment`/`PaymentMethodKind`). Filas del anexo (§A/§B) ⇒ `transcrita`.
    // ⭐ §LECTURA — 127 → **134** y 19 → **26**: `preset`/`groupBy`/`topSort`/`kind` de `GET /lectura/ventas`, `kind` de `/lectura/finanzas` y `preset`/`topSort` de `/lectura/mas-vendido`
    // (clase L, los MISMOS literales que el panel, `sales-period.ts`), SIN fila propia en la tabla de §0-Q punto 4 ⇒ PENDIENTE-ARQUITECTO (bajan a 19 cuando la escriba).
    // §BOVEDA-WA-ACC 2.6f BWA-42 — 136 → **137** y 26 fijo: `state` de `GET /admin/vault-accessory-missing` (clase L, `transcrita`: contrato §2.6f).
    // §CS-CONTACTOS-ORDEN CSC-5 — 134 → **136** y 26 fijo: `sort` de `GET /admin/card-show/contacts` y de su `export.csv` (clase ORDEN, anexo ⇒ `transcrita`).
    // ⭐ C-EQ-1 §SPEI-NADA-SALE-SOLO — 137 → **139** y 26 fijo: `status` y `reason` de `GET /admin/spei-excesses` (clase E, `transcrita`: API_CONTRACT_SPEI_EXCEDENTE §3, 9a7a249e).
    // §BOUNTY-SUGERENCIAS enmienda 1 — 139 → **140** y 26 fijo: `GET /admin/pricing/bounty-suggestions::finish` (clase E, `transcrita`: API_CONTRACT_BOUNTY_SUGERENCIAS §3).
    // ⭐ §LECTURA-2 — 139 → **142** y 26 fijo: `tipo`, `sinCosto` (clase L) y `orden` (clase ORDEN) de `GET /lectura/inventario`, `transcrita` (API_CONTRACT_LECTURA_2 §4).
    // Unión de boletos (E3, +9) con lo publicado (§LECTURA-2 +3, ya contado por los dos lados; bounty-suggestions +1): 142 + 1 + 9 = **152**.
    // §CARDSHOW-PUERTA E6 (§8) — 152 → **151**: se retiró `GET /card-show/mostrador/search?day=` con la ruta; el `q` de
    // `GET /card-show/mostrador/tickets` es transversal (sin fila).
    // §REPORTES-TABLERO — 151 → **170** (ratificado, API_CONTRACT_REPORTES_TABLERO_2 §8): `groupBy`, `compare`, `line`, `origin`, `report`, `locale` de los tableros y del export (clase L).
    expect(REGISTRO.length).toBe(170);
    expect(REGISTRO.filter((r) => r.filaEn0Q === 'PENDIENTE-ARQUITECTO')).toHaveLength(26);
    // PSA-ACABADO: 95 → 96 y 18 → 19 — `?finish=` del DELETE de estimados (SELECTOR, dominio `Finish`; contrato §4 vigente, fila de §0-Q aún no escrita).
    // Medido el 2026-09-13 (`D-EQ-2`): 22 ejes de dominio cerrado sin clase en §0-Q, y 2 rutas con
    // `@Query()` sin nombre. Estos números son el techo, y el techo solo baja.
    // ⭐ 22 → **16**: `EQ-D0` (la bóveda) paga SEIS. *Un número que solo puede bajar es una deuda que
    // se paga.* Las seis salieron porque su CONDUCTA ya cumple §0-Q (`vault.service.ts`), no porque
    // alguien decidiera que ya no molestan — y la fila del contrato que les falta se sigue diciendo,
    // ahora dentro del registro (`filaEn0Q: 'PENDIENTE-ARQUITECTO'`), que es donde se ve.
    // ⭐ 16 → **12**: `EQ-D1` lote 1 paga CUATRO — `?kind=` (envíos), `?scope=` (auditoría) y `?sort=`
    // de los dos catálogos públicos. Migrados a `parseEnumFilter` (clamp/ignorar ⇒ `400`) y con su
    // fila de §0-Q ya escrita ⇒ salen de la cola y entran al `REGISTRO`.
    // ⭐ 12 → **7**: `EQ-D1` LOTE 2 (este pase) paga CINCO — `?sort=` del índice master set (un
    // dominio, tres rutas: inventario + bóveda admin + bóveda cliente), `?sort=` de `/admin/vaults` y
    // `?range=` de `/vault/portfolio/history`. Migrados a `parseEnumFilter` (clamp silencioso ⇒
    // `400`). Su fila de §0-Q NO existe todavía ⇒ entran al `REGISTRO` como `PENDIENTE-ARQUITECTO`
    // (igual que la bóveda), no como `transcrita`. Los 7 que quedan en la cola son los 3 de DINERO
    // (`?report=` ×2, `graded-estimates/review?reason=`), `?sealedSubtype=` de `/catalog/cards`
    // (`D-EQ-3`, frontend primero) y los 3 `?range=` de `value-history` (stream `catalog`). El tope
    // baja a mano.
    // 💰 §PROV F1: 7 → **13** (seis ejes de dominio cerrado cuya conducta YA cumple §0-Q; esperan su fila del arquitecto).
    // 💰 §PROV-F4: 13 → **14** (`GET /admin/supply-suggestions?status=`, dominio cerrado {draft,published,skipped}, conducta ya conforme a §0-Q).
    expect(SIN_CLASE_DECLARADA.length).toBeLessThanOrEqual(14);
    expect(QUERY_SIN_NOMBRE.length).toBeLessThanOrEqual(2);
    // ⭐ `QA-M4`: la lista de exenciones MEDIDAS POR RUTA también tiene techo. Sin él, la salida
    // barata ante el rojo del huérfano sería añadir la llave aquí — un diff de una línea,
    // intachable en su PR, y la exención por-ruta se volvería otra lista por nombre disfrazada.
    // Medido el 2026-09-13: 15 sitios (3 de texto libre + 12 banderas booleanas).
    // 15 (3 de texto libre + 12 banderas) + 21 (`?from=`/`?to=`/`?date=`, movidos desde
    // `TRANSVERSAL` en `R2a`: una «fecha» PUEDE ser un dominio cerrado con nombre de fecha).
    // ⭐ **36 → 38 (D56, `API_CONTRACT §M10-IVA.2`):** los dos ejes de
    // `GET /admin/settings/iva-transfer/preview`. **El arquitecto los autorizó CON su costo
    // contabilizado**, y ése es el punto: subir un tope no es gratis ni silencioso — se paga
    // nombrando la ruta, la clase medida de cada eje y la rev que lo autoriza.
    // ⭐ **38 → 44 (§M4-SHIP v1.80.x, QA BLOQ-2(a) sobre `c20451f`):** seis ejes SIN enum detrás, cada uno con su
    // clase medida y su línea del contrato: `GET /admin/finance/shrinkage?from=&to=` (fechas, §M4-SHIP.17.5),
    // `GET /admin/refunds?from=&to=` (fechas, §M4-SHIP.17.5), `GET /admin/replacement-cases?overdue=` (bandera
    // booleana, §M4-SHIP.15.13) y `GET /admin/replacement-cases/:id/refund-preview?amountCents=` (entero,
    // §M4-SHIP.15.5). Los SIETE de dominio cerrado del mismo stream NO vienen aquí: van al `REGISTRO` (E/L).
    // ⛔ `NO_ENUM_TRANSVERSAL` **NO se toca**: su `toEqual` de 14 nombres queda igual (la exención
    // es de ESTA ruta, no del nombre).
    // 💰 **44 → 45 (v1.80.12.12, S-GAS-2 `API_CONTRACT.md:27916`):** `GET /admin/shipments?folio=` — igualdad exacta con un
    // FORMATO (`^ENV-\d{6,}$`, fuera ⇒ `400 {field:'folio'}` SIN `allowed`): no es un conjunto cerrado de tokens. El
    // contrato lo rotula «clase L»; la forma de su error (sin `allowed`) no cabe en la conformidad L ⇒ pregunta al arquitecto.
    // 💰 **45 → 50 (D2g, v1.80.12.13 §19.32.1: «`?subjectUserId=` (uuid) y `?from=&to=` ⛔ no son §0-Q (lista de no-enums de
    // `C-EQ-1`)»):** `GET /admin/spend-alerts::subjectUserId|from|to` y `GET /admin/spend-alerts/summary::from|to` — un uuid y
    // días MX (`YYYY-MM-DD`; fuera de forma ⇒ `400 {field}` sin `allowed`), medidos en `sdx-d2g-panel.e2e-spec.ts`.
    // 💰 **50 → 51 (C2, v1.80.12.14 §19.33.9):** `GET /admin/shipments/departure::date` — el tablero de salida de D2d; una fecha
    // `YYYY-MM-DD` (formato, no tokens), como `?date=` de «Pedidos a preparar» (`picking-list::date`).
    // 💰 **51 → 52 (D2f, §19.22.3; ⚠️ PENDIENTE de ratificar por el arquitecto, como G6):**
    // `GET /admin/shipping/catalogs/consignment-notes::description` — texto libre 3..60 que viaja tal cual a Skydropx (no tokens).
    // ⭐ **52 → 54 (v1.82 §PNL.3; era «44 → 46» en la rama del panel, renumerado en el merge panel+skydropx):** los
    // dos ejes de `GET /admin/manual-refunds/withdrawal-delivered/preview` (id de línea y entero), declarados por el contrato en §PNL.3; ⚠️ ratificación del arquitecto pendiente (BACKEND_NOTES §58.6).
    // 💰 **54 → 55 (rev BSD-1.3 punto 4, B-3):** `GET /admin/buylist::inboundLabelAlert` — bandera booleana declarada por el contrato
    // (§BSD.17 punto 4, «clase L»), hermana de `offerReissueAlert`.
    // 💰 **55 → 59 (§AN, API_CONTRACT §15.2: «`from`/`to` en su lista de no-enums»; era «54 → 58» en la rama de la analítica,
    // renumerado en la fusión analítica + #78):** `from`/`to` de `GET /admin/reports/sales` y de su `/export.csv` — días MX
    // `YYYY-MM-DD` (fuera de forma ⇒ `400 {field}` sin `allowed`).
    // 💰 **59 → 62 (rev v1.86⟨accesorios⟩, BACKEND_NOTES §83.ceq1; ⚠️ PENDIENTE de ratificar por el arquitecto):**
    // `GET /accessories/suggestions::exclude` (CSV de ≤ 50 UUID, §AC.3) y las dos banderas `true|false` de
    // `GET /admin/accessories` (`active`, `soldOut`; §AC.11 no declara su dominio). Ninguna es un conjunto de tokens con
    // `allowed`: fuera de forma ⇒ `400 {field}`. ⛔ `QUERY_SIN_NOMBRE` NO sube: los tres `@Query()` enteros de accesorios
    // pasaron a llaves con nombre, así que el censo ve cada eje (y por eso `?category=` sale al `REGISTRO`).
    // 💰 **62 → 60 (v1.86.5, `179d8163`):** `?active=`/`?soldOut=` del panel son clase L (`true|false`) ⇒ salen de aquí al
    // `REGISTRO`. `?exclude=` se queda, ratificado («⛔ no es §0-Q — formato, no tokens; punto 7»).
    // ⭐ **60 → 70 (v1.93⟨cardshow⟩, C-EQ-1 contrato en `cb83a81`):** DIEZ ejes del panel del Card Show sin dominio de tokens:
    // los `?from=`/`?to=` (días/fechas sobre `createdAt`; fuera de forma ⇒ `400 {field}` sin `allowed`) de `GET
    // /admin/card-show/{leads,players}` y sus `export.csv` (8), más `GET /card-show/ir/:destino?mesa=` (entero de telemetría,
    // conducta INTENCIONAL: se ignora fuera de forma) y `POST /card-show/unsubscribe-oneclick?token=` (token de enlace, ⛔ no
    // un conjunto cerrado). ⛔ `NO_ENUM_TRANSVERSAL` NO se toca (`q`/`page`/`pageSize` del panel ya exentos por nombre).
    // ⭐ **70 → 107 (v1.104⟨ceq1-mkt⟩, nota `CEQ-MKT-1`: «Autorizado: tope +37, con este coste a la vista»):** las llaves
    // de periodo de los cinco handlers del Panel de Marketing — `week`/`weekStart`/`month` (FORMATOS) y los PROHIBIDOS
    // `from`/`to`/`day`/`preset` (dominio aceptado vacío: cualquier valor ⇒ 400) — en `aggregates`, `panel`, `export`,
    // `export/todo` y `weekly-excel` (35), más `from`/`to` de `GET /admin/marketing/annotations` (días, 2). Salieron del
    // `@Query()` entero (ARCHITECTURE §4.37.1-b): ⛔ `QUERY_SIN_NOMBRE` NO sube.
    // 💰 **107 → 116 (v1.110⟨descuentos⟩, §DSC.7; ⚠️ PENDIENTE de ratificar por el arquitecto, como G6/§58.6):** `?batchId=`
    // de `GET /admin/discount-codes` (un id de lote: igualdad exacta, ⛔ no tokens) y los `?from=`/`?to=` (días MX `YYYY-MM-DD`,
    // `parseMxDayFilter`; fuera de forma ⇒ `400 {field}` sin `allowed`) de los cuatro reportes de código y de lote (JSON y CSV).
    // 💰 **116 → 119 (§PROV F1; ⚠️ PENDIENTE de ratificar por el arquitecto):** `requestId`/`supplierId` de `GET /admin/supply-offers` y
    // `supplierId` de `GET /admin/supply-purchases` (uuid, igualdad exacta). ⛔ `QUERY_SIN_NOMBRE` NO sube: los `@Query()` enteros del portal pasaron a llaves con nombre.
    // 💰 **119 → 120 (§BUYLIST-FLUJO cierre F2, B-2; ⚠️ PENDIENTE de ratificar por el arquitecto, que lo ordenó en DECISIONES §BUYLIST-FLUJO.12(d)):**
    // `revisedPriceCents` de `GET /admin/buylist/items/:itemId/revise-price/preview` (monto en centavos, formato `^\d{1,9}$`; no es un enum).
    // 💰 **120 → 122 (§FICHA-CLIENTE, contrato §1b; ⚠️ PENDIENTE de ratificar por el arquitecto):** `cursor` (id uuid opaco) y `limit` (entero 1..50) de
    // `GET /admin/users/:id/notes` — paginación, no conjunto de tokens; fuera de forma ⇒ `400 {field}`. ⛔ `QUERY_SIN_NOMBRE` NO sube.
    // 💰 **122 → 128 (§REPORTES-CEO F2b; ratificado por el arquitecto en el contrato, 4248ab2b):** `from`/`to` (días MX `YYYY-MM-DD`; forma ⇒ `400 {field}`, inexistente o año fuera de 2020..2100 ⇒ `422 {field}`) de
    // `GET /admin/reports/finance/pnl` y `/pnl/series`, y `count` (entero 1..12) y `asOf` (día ≤ hoy MX) de `/pnl/series`. No son conjuntos de tokens. ⛔ `QUERY_SIN_NOMBRE` NO sube.
    // 💰 **128 → 131 (§AUTO-ENLACE §10; clasificación pedida por el orquestador, ⚠️ PENDIENTE de ratificar por el arquitecto):** `days` (entero 1..60, 422 fuera) de `GET /admin/catalog/auto-link-runs`,
    // `cursor` (opaco, lo emite el servidor) y `limit` (entero ≤ 50) de `GET /admin/catalog/finish-review`. Paginación/ventana numérica, no conjuntos de tokens. ⛔ `QUERY_SIN_NOMBRE` NO sube.
    // ⭐ §PISO-COSTO F3 — 131 → **133**: `priceCents` (entero `^\\d{1,9}$`) y `pieceId` (uuid) de `GET /admin/cost-floor/skus/:skuKey/simulate`; ni uno ni otro es un conjunto de tokens.
    // ⭐ §CARDSHOW-EVENTOS E2 — 138 → **140**: `t` (token opaco de baja) de `GET` y `POST /card-show/notices/unsubscribe` (FORMAS §6-bis).
    // ⭐ §CARDSHOW-EVENTOS entrega 1 — 133 → **138**: `eventId`/`inAll` de `GET /admin/card-show/contacts` y del `export.csv`, y `purposeNote` del `export.csv`.
    // ⭐ §REPORTES-A — 140 → **155**: `from`/`to` (días MX, 400/422 `{field}`) de `headline`, `buylist/profit`, `buylist/series`, `operations/flow` y `finance/fixed-costs`; `week`/`weekStart`/`month` de `headline`
    // (selector de semana/mes cerrado del panel de Marketing, como `GET /admin/marketing/panel`); `includeArchived` (bandera) de `GET /admin/fixed-costs`; `cumulative` (bandera `0|1`) de `pnl/series`.
    // No son conjuntos de tokens. ⛔ `QUERY_SIN_NOMBRE` NO sube.
    // ⭐ §FOTO — 155 → **157**: `from`/`to` (días MX, 400 `{field}`) de `GET /admin/photo/usage`; no son conjuntos de tokens.
    // ⭐ §SPEI — 157 → **159**: `from`/`to` (días MX, 400 `{field}`) de `GET /admin/spei/finance`; no son conjuntos de tokens.
    // ⭐ §BALL — 159 → **164** (ratificado por el arquitecto, `API_CONTRACT_BALL.md` §9 / CB-1, cea46419): `items::pattern` y
    // `pattern-review::{pattern,setCode,cursor,limit}`. Código abierto (`^[a-z][a-z0-9_]{0,39}$`|`none`), código de set y paginación; ninguno es un conjunto
    // cerrado de tokens ⇒ `NO_ENUM_POR_RUTA`, sin fila en `REGISTRO` (se queda en 127) y los pendientes en 19.
    // ⭐ §LECTURA — 164 → **172** (⚠️ PENDIENTE de ratificar por el arquitecto): `from`/`to` de `GET /lectura/{ventas,finanzas,mas-vendido}` (6), `limit` de `mas-vendido` (1-50) y `limit` de
    // `GET /admin/lectura/accesos` (1-200): días MX y enteros acotados, no conjuntos de tokens. Los SIETE ejes de dominio cerrado (`preset`/`groupBy`/`topSort`/`kind`) van al `REGISTRO`.
    // ⭐ §CARDSHOW-BOLETOS §11 (E3; clases en API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS, «Asistentes») — 172 → **175**: `dayId` de `…/events/:id/attendees` y de su
    // `export.csv` (id de un día del evento; otro ⇒ 400 {field}) y `purposeNote` (texto libre ≤ 300). `QUERY_SIN_NOMBRE` y `SIN_CLASE_DECLARADA` NO suben. REGISTRO 139 → 148.
    // ⭐ §LECTURA-2 — 172 → **177** (ratificado, API_CONTRACT_LECTURA_2 §4): `texto`, `diasMin`, `disponiblesMax`, `limit` y `cursor` de
    // `GET /lectura/inventario`: texto libre, enteros acotados y cursor opaco; ninguno es un conjunto de tokens.
    // Unión de boletos (E3, +3) y §LECTURA-2 (+5): 172 → **180**.
    // ⭐ §MKT.G — 180 → **187** (ratificado, `DECISIONES.md` §MKT-PAGADOS, MKTP-Q2): los siete parámetros de periodo de
    // `GET /admin/marketing/paid-orders` (formatos y prohibidos, igual que `aggregates`); ninguno es un conjunto de tokens.
    // ⭐ §SURTIDO — 187 → **188**: `seed` de `GET /accessories/suggestions` (entero acotado; no es un conjunto de tokens).
    // ⭐ §CREDITO-TIENDA — 188 → **189** (⚠️ PENDIENTE de ratificar por el arquitecto): `forfeitStoreCredit` de `DELETE /admin/users/:id`.
    // §REPORTES-TABLERO — 189 → **201** (ratificado, API_CONTRACT_REPORTES_TABLERO_2 §8): `from`/`to` de los cinco tableros y del export.
    expect(NO_ENUM_POR_RUTA.length).toBeLessThanOrEqual(201);
    // ⭐⭐ `R2a` — LA QUINTA PUERTA, que era la única sin techo Y la única que cruza por NOMBRE.
    //
    // `QA-M5` lo demostró con mutación (no leyendo): endpoint nuevo con `@Query('q')` + `@Query('date')`
    // ⇒ **3/3 VERDE, N=3**. El fondo está ratificado —QA enumeró los 113 sitios y ninguno es de
    // dominio cerrado—, así que lo que se congela NO es la decisión sino la lista: **17 nombres**.
    //
    // ⛔ Va con `toEqual` y no con `length <= 17` a propósito: esta lista absuelve **globalmente**
    // (un nombre exime TODAS las rutas, presentes y futuras), así que sustituir un nombre por otro
    // sin cambiar el conteo es tan peligroso como añadirlo. `?date=today|yesterday|week` —el caso
    // que QA puso encima— **entraba sin un solo rojo**; ahora entra con uno.
    expect([...NO_ENUM_TRANSVERSAL].sort()).toEqual([
      'actorUserId', 'cardId', 'groupId', 'locationId', 'maxCents', 'maxPriceCents', 'minCents',
      'minPriceCents', 'page', 'pageSize', 'q', 'quotedTotalCents', 'setId', 'userId',
    ]);
    // Sin duplicados: dos entradas iguales inflarían la cola sin tocar el tope.
    expect(new Set(SIN_CLASE_DECLARADA).size).toBe(SIN_CLASE_DECLARADA.length);
    expect(new Set(QUERY_SIN_NOMBRE).size).toBe(QUERY_SIN_NOMBRE.length);
    expect(new Set(NO_ENUM_POR_RUTA).size).toBe(NO_ENUM_POR_RUTA.length);
    expect(new Set(NO_ENUM_TRANSVERSAL).size).toBe(NO_ENUM_TRANSVERSAL.length);
  });

  /**
   * ⭐⭐ **`R2b` — la quinta puerta y media: las `excepciones`, que NO añaden una entrada sino que
   * DEBILITAN una aserción.**
   *
   * Las otras cuatro listas crecen sumando una llave; ésta crece **apagando una propiedad para una
   * fila**. Y la peor de todas sería `excepciones: { filtra: … }`: borraría, para esa fila, la
   * aserción **(1)** —la del fixture vacío—, que es justo la que convierte un hueco silencioso en un
   * rojo con nombre. Hoy hay **5 excepciones en 4 filas** y **ninguna es de `filtra`** (QA lo
   * verificó); mañana, sin esto, la primera entraría con un diff de una línea.
   *
   * ⛔ **Y el guardián que había no guarda:** `expect(exc.motivo.length).toBeGreaterThan(80)` exige
   * **prosa**, que es exactamente lo que este stream ha medido tres veces que **no sostiene nada**
   * (`QA-M3`, `C2`, `R3`). Ochenta caracteres de texto no son una medición. El censo sí.
   */
  it('⭐ CENSO de `excepciones` — fijado y con tope: una excepción nueva NO es un diff de una línea', () => {
    const censo = REGISTRO.flatMap((r) =>
      Object.keys(r.excepciones ?? {}).map((prop) => `${idOf(r)}::${prop}`),
    ).sort();
    expect(censo).toEqual([
      'GET /admin/buylist?status=::cota',
      'GET /admin/pricing/bounties?sort=::cota',
      'GET /admin/pricing/bounties?state=::cota',
      'GET /admin/pricing/bounties?state=::sinNormalizar',
      'GET /catalog/cards?productType=::error',
    ]);
    // El tope, por si alguien sustituye una por otra: son 5, en 4 filas, y el número solo baja.
    expect(censo.length).toBeLessThanOrEqual(5);
    // ⛔ NINGUNA sobre `filtra`: apagar esa propiedad es apagar la aserción del fixture vacío.
    expect(censo.filter((k) => k.endsWith('::filtra'))).toEqual([]);
  });

  it('la cola de enrutamiento no puede ENCOGER en silencio tampoco: lo que lista sigue existiendo', () => {
    const vistos = sites.map((s) => s.key);
    // Todo lo que está en la cola sigue existiendo en el código: si alguien lo arregló o lo retiró,
    // hay que quitarlo de aquí — la cola tampoco puede afirmar un estado que ya no es.
    expect(SIN_CLASE_DECLARADA.filter((k) => !vistos.includes(k))).toEqual([]);
    expect(QUERY_SIN_NOMBRE.filter((k) => !vistos.includes(k))).toEqual([]);
    // Ídem para las exenciones medidas por ruta: si el endpoint se fue, la medición ya no aplica.
    expect(NO_ENUM_POR_RUTA.filter((k) => !vistos.includes(k))).toEqual([]);
  });

  it('el registro de §0-Q existe ENTERO en el código (un eje registrado que nadie expone es un registro caduco)', () => {
    const vistos = new Set(sites.map((s) => s.key));
    // ⚠️ Las rutas con `@Query()` SIN NOMBRE no exponen sus llaves al escáner: `GET /admin/users`
    // lee la query entera a propósito (`D-A5-3`), así que sus dos ejes registrados (`status`,
    // `kycStatus`) viven dentro de `ADMIN_USERS_QUERY_KEYS` y no como decoradores. Se exime la RUTA,
    // no el eje — y su conformidad la mide igual la mitad 1, por HTTP, que es donde se ve de verdad.
    const rutasSinNombre = new Set(QUERY_SIN_NOMBRE.map((k) => k.split('::')[0]));
    const ausentes = [...registrados].filter(
      (k) => !vistos.has(k) && !rutasSinNombre.has(k.split('::')[0]),
    );
    expect(ausentes).toEqual([]);
  });

  /**
   * §4.37 clase **L** — paridad a **DOS** bandas: **contrato ↔ literal** junto al call-site. No hay
   * tercera porque no hay schema que espejar; y la prueba (3) de la tabla de §4.37 es justamente que
   * **no exista** el enum homónimo — el día que alguien lo cree, el literal deja de ser legítimo.
   */
  describe('§4.37 clase L — paridad a dos bandas (contrato ↔ literal) + «no hay enum detrás»', () => {
    const contrato = readFileSync(CONTRACT, 'utf8');
    const schema = readFileSync(SCHEMA, 'utf8');

    const L = [
      {
        param: 'missing',
        literal: PENDING_PUBLISH_MISSING_VALUES,
        // §M1, línea del endpoint (canónica para clase L):
        // «Query: `?missing=location|price&acquisitionType=&setId=&page=&pageSize=`»
        re: /Query: `\?missing=([a-z|]+)&/,
        enunciado: /enum\s+\w*Missing\w*\s*\{/,
        // ⭐ v1.80.7.1 (BLOQ-2(b), §4.37 «homónimo = mismo DOMINIO, no mismo nombre»): `enum MissingReason { not_found
        // damaged }` (M-61) casa la regex de NOMBRE pero nombra *por qué una carta física no sale*, mientras `?missing=`
        // nombra *qué le falta a una fila para publicarse*: dominios DISJUNTOS. Excepción NOMBRADA con aserción: sus
        // valores en `schema.prisma` (en disco) ∩ el literal = ∅ — el día que alguien añada `location`|`price` al enum,
        // la excepción muere sola y el eje se reclasifica. ⛔ No se renombra un enum de BD para contentar una regex.
        homonimosDeNombre: [{ enum: 'MissingReason', porque: 'motivo persistido de una carta que no sale (not_found|damaged), no el modo de consulta location|price' }],
      },
      {
        // ⭐ §M4-SHIP — `?state=` de `GET /admin/replacement-cases`: clase L, computado (`closed ⇔ status ≠ open`).
        // Línea del endpoint: «`?state=open|closed` (clase L; defecto `open`)».
        param: 'state',
        literal: REPLACEMENT_CASE_STATE_VALUES,
        re: /`\?state=([a-z|]+)` \(clase L; defecto `open`\)/,
        enunciado: /enum\s+\w*ReplacementCaseState\w*\s*\{/,
      },
      {
        // ⭐ §M4-SHIP — `?reason=` de `GET /admin/finance/shrinkage`: clase L, dos valores de `InventoryStatus` (la
        // ENTRADA a merma), sin enum propio. Línea del endpoint: «`?from=&to=&actorUserId=&reason=lost|damaged`».
        param: 'reason (merma)',
        literal: SHRINKAGE_REASON_VALUES,
        re: /`\?from=&to=&actorUserId=&reason=([a-z|]+)/,
        enunciado: /enum\s+\w*ShrinkageReason\w*\s*\{/,
      },
      {
        param: 'axis',
        literal: PRICING_BRACKETS_AXIS_VALUES,
        // §M9, línea del endpoint: «`axis?` (`sale | buy`; omitido = ambos)»
        re: /`axis\?` \(`([a-z |]+)`; omitido = ambos\)/,
        enunciado: /enum\s+\w*[Aa]xis\w*\s*\{/,
        // ⭐ v1.91⟨precios⟩ (M-75, §PRE): `enum PriceAxis { sell buy }` (la cola de revisión del candado)
        // casa la regex de NOMBRE pero NO es el dominio de este eje: `PriceAxis` nombra el EJE QUE DISPARÓ
        // un caso de revisión (venta/compra), mientras `?axis=` de pricing-brackets nombra qué COLUMNA del
        // informe mirar (`sale|buy`). Comparten el token `buy` pero difieren en `sell`≠`sale`, así que
        // `{sale,buy}` NO está contenido en `{sell,buy}` ⇒ NO es el enum que respalda el literal (no es
        // clase E en disfraz). Homónimo de NOMBRE con aserción: el literal no es subconjunto del enum (ver
        // el refinamiento de la aserción abajo). ⛔ No se renombra `PriceAxis` ni el eje del informe.
        homonimosDeNombre: [{ enum: 'PriceAxis', porque: 'eje que disparó el caso de revisión (sell|buy), no la columna del informe de brackets (sale|buy); comparten "buy" pero el literal no está contenido en el enum' }],
      },
      {
        // ⭐ `EQ-D0` — el ORDEN de la bóveda. §3, línea del endpoint de `GET /vault/sealed`:
        // «Query: `?sealedSubtype=&condition=&sort=` (`sort` default `value_desc`; también
        // `count_desc | name_asc`)». El DEFAULT es parte del dominio, así que el grupo 1 entra.
        param: 'sort (bóveda)',
        literal: VAULT_SEALED_SORT_VALUES,
        re: /`sort` default `([a-z_]+)`; también `([a-z_ |]+)`/,
        enunciado: /enum\s+\w*[Ss]ort\w*\s*\{/,
      },
      // 💰 §AN — los tres ejes L de la analítica de ventas. Línea canónica: la tabla de parámetros de §15.2
      // («| `preset` | `today \| yesterday \| …` | §0-Q **L** |»). La regex ancla en el NOMBRE del eje y en la clase.
      { param: 'preset', literal: SALES_PRESET_VALUES, re: /\| `preset` \| `([a-z0-9_ \\|]+)` \| §0-Q \*\*L\*\*/, enunciado: /enum\s+\w*[Pp]reset\w*\s*\{/ },
      { param: 'groupBy', literal: SALES_GROUP_BY_VALUES, re: /\| `groupBy` \| `([a-z \\|]+)` \| §0-Q \*\*L\*\*/, enunciado: /enum\s+\w*GroupBy\w*\s*\{/ },
      { param: 'topSort', literal: SALES_TOP_SORT_VALUES, re: /\| `topSort` \| `([a-z \\|]+)` \| §0-Q \*\*L\*\*/, enunciado: /enum\s+\w*TopSort\w*\s*\{/ },
      {
        // ⭐ **§M4-PREP v1.78.1 — `?destination=` de «Pedidos a preparar».** Clase **L**: el canónico
        // es la **línea del propio endpoint**, no §Enums, porque no hay enum que espejar. §M4-PREP:
        // «`?destination=` — DOMINIO CANÓNICO (clase L, §0-Q punto 3): `vault|ship`.»
        //
        // ⚠️ La regex **incluye el nombre del eje**, y no solo la frase «DOMINIO CANÓNICO»: hoy esa
        // frase aparece **una** vez en el contrato (medido 2026-09-22), pero el día que otro eje L
        // la use, una regex que solo la buscara anclaría en la línea EQUIVOCADA **y seguiría verde**
        // si los dominios coincidieran. Un candado que puede apuntar a otra línea no es un candado.
        param: 'destination',
        literal: PREPARATION_DESTINATION_VALUES,
        re: /`\?destination=` — DOMINIO CANÓNICO \(clase L, §0-Q punto 3\): `([a-z|]+)`/,
        // ⛔ Si mañana existe `enum PreparationDestination` (o cualquier homónimo), el literal deja
        // de ser legítimo: sería clase E y esto es el bug de `SealedSubtype`/`upc` esperando.
        enunciado: /enum\s+\w*[Dd]estination\w*\s*\{/,
        // v1.102⟨mkt-fase2⟩ (m86): homónimo de NOMBRE, no de dominio (`ga4_mp|meta_capi` no contiene `vault|ship`).
        homonimosDeNombre: [{ enum: 'MeasurementDestination', porque: 'destino de la cola de medición (ga4_mp|meta_capi), no el destino de preparación vault|ship' }],
      },
      // 💰 v1.86.5⟨accesorios⟩ — `?active=`/`?soldOut=` de `GET /admin/accessories`: un solo dominio, canónico en la fila de
      // §AC.11 («`active` y `soldOut` clase **L**, dominio canónico `true \| false`»). La regex ancla en los DOS nombres y la
      // clase. Homónimo: un enum de filtro de accesorio (`AccessoryActive…`, `…SoldOut…`) ⇒ sería clase E.
      {
        param: 'active|soldOut (accesorios)',
        literal: ACCESSORY_BOOLEAN_FILTER_VALUES,
        re: /`active` y `soldOut` clase \*\*L\*\*, dominio canónico `([a-z \\|]+)`/,
        enunciado: /enum\s+\w*(AccessoryActive|SoldOut|AccessoryFilter)\w*\s*\{/,
      },
      // ⭐ v1.104⟨ceq1-mkt⟩ — los dos SELECTOR del Panel de Marketing, clase L. Línea canónica: §MKT.E («`pantalla` —
      // DOMINIO CANÓNICO (clase L, SELECTOR de §0-Q punto 6-bis): `a|b|…`»; ídem `format`). La regex ancla en el NOMBRE
      // del eje y en la clase (misma razón que `destination`). `MarketingAccessLog.screen` es `String` (sin enum).
      {
        param: 'pantalla',
        literal: MARKETING_SCREENS,
        re: /`pantalla` — DOMINIO CANÓNICO \(clase L, SELECTOR de §0-Q punto 6-bis\): `([a-z|]+)`/,
        enunciado: /enum\s+\w*(Screen|Pantalla)\w*\s*\{/,
      },
      {
        param: 'format',
        literal: MARKETING_EXPORT_FORMATS,
        re: /`format` — DOMINIO CANÓNICO \(clase L, SELECTOR de §0-Q punto 6-bis\): `([a-z|]+)`/,
        enunciado: /enum\s+\w*(ExportFormat|FileFormat|Format)\w*\s*\{/,
      },
    ];

    it.each(L.map((l) => [l.param, l] as const))('`?%s=` — el literal == la línea del contrato', (_p, l) => {
      const m = l.re.exec(contrato);
      if (!m) throw new Error(`el contrato no declara el dominio de ?${l.param}= en su línea canónica`);
      // El dominio puede venir repartido en varios grupos (el `?sort=` de la bóveda declara su
      // DEFAULT aparte de las alternativas): se unen todos los grupos capturados.
      const delContrato = m
        .slice(1)
        .join('|')
        .split('|')
        // Una tabla Markdown escapa la barra (`\|`): el escape es sintaxis de la tabla, no parte del token.
        .map((v) => v.replace(/\\/g, '').trim())
        .filter((v) => v.length > 0);
      // MKT-V2: el archivo congelado dice `a|…|h`; la `r` (Resumen) la declara la sección §MKT-V2 del contrato vivo.
      if (l.param === 'pantalla') {
        expect(readFileSync(join(__dirname, '..', '..', '..', 'docs', 'API_CONTRACT.md'), 'utf8')).toContain('`pantalla` pasa a `r|a|b|c|d|e|f|g|h`');
        delContrato.push('r');
      }
      expect([...l.literal].sort()).toEqual(delContrato.sort());
    });

    it.each(L.map((l) => [l.param, l] as const))('`?%s=` — ⛔ no existe enum homónimo (de DOMINIO) en `schema.prisma`; los homónimos de NOMBRE van declarados y son disjuntos', (_p, l) => {
      // Si existe la columna, existe la clase E y el literal es el bug de `SealedSubtype`/`upc`
      // esperando a repetirse (§4.37: «lo que L NO autoriza»). ⭐ v1.80.7.1: la regex de nombre es la heurística;
      // (a) todo enum que la case tiene que estar DECLARADO en `homonimosDeNombre` (⛔ la regex no cambia), y
      // (b) el literal NO puede estar CONTENIDO en los valores de un declarado (leídos del schema EN DISCO).
      // ⭐ v1.91⟨precios⟩ (M-75): el refinamiento de (b) de «disjunto» a «el literal NO es subconjunto del
      // enum». El invariante REAL que protege §4.37 es *«el literal NO es el dominio (ni un subconjunto) de
      // un enum persistido»* — eso es lo que haría al eje clase E en disfraz (`SealedSubtype`/`upc`). «Disjunto»
      // era una sobre-aproximación que valía cuando el único homónimo (`MissingReason`) no compartía ningún
      // token; `PriceAxis {sell,buy}` comparte `buy` con `{sale,buy}` pero NO lo contiene (`sale`∉) ⇒ NO es el
      // enum que respalda el literal. La aserción sigue mordiendo el bug real: un `enum XAxis { sale buy }`
      // (exacto) o `{ sale buy extra }` (superconjunto) CONTIENE el literal ⇒ ROJO. `MissingReason` sigue
      // pasando (disjunto ⇒ no contiene). Mutación: `enum MissingReason { not_found damaged location price }`
      // en una copia ⇒ contiene `{location,price}` ⇒ rojo.
      const declarados = (l.homonimosDeNombre ?? []).map((x) => x.enum);
      const casan = [...schema.matchAll(/^enum\s+(\w+)\s*\{/gm)].map((m) => m[1]).filter((name) => l.enunciado.test(`enum ${name} {`));
      expect(casan.filter((name) => !declarados.includes(name))).toEqual([]);
      for (const name of declarados) {
        const block = new RegExp(`^enum\\s+${name}\\s*\\{([\\s\\S]*?)^\\}`, 'm').exec(schema);
        if (!block) throw new Error(`homónimo declarado ${name} no existe en schema.prisma: retira la excepción`);
        const valores = block[1].split('\n').map((v) => v.replace(/\/\/.*$/, '').trim()).filter((v) => v.length > 0 && !v.startsWith('@@'));
        // El literal NO puede estar CONTENIDO en el enum (⇒ sería clase E/subconjunto-de-E en disfraz).
        const literalContenido = (l.literal as readonly string[]).every((v) => valores.includes(v));
        expect(literalContenido).toBe(false);
      }
    });
  });
});
