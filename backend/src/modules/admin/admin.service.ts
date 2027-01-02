import { PatrimonyPiece, PatrimonyValuationService } from '../pricing/patrimony-valuation.service';
import { assertFirstLastName, isNameRequired, assertPairTogether, rejectLooseName } from '../users/person-name';
import { isOwnerAccount } from '../spend-alerts/owner';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { REFUND_REVIEW_PENDING_WHERE } from '../payments/refunds/refund-review';
import { randomBytes, randomUUID } from 'crypto';
import * as argon2 from 'argon2';
import { SELL_REQUEST_LIVE_STATES } from '../../common/sell-request-states';
import { BANXICO_FX_ORDER, BANXICO_FX_WHERE } from '../../common/fx-mode';
import {
  AuthProvider,
  DisputeStatus,
  KycStatus,
  Locale,
  NameSource,
  MarketBracket,
  OrderStatus,
  Prisma,
  Role,
  SellRequestStatus,
  UserStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PricingService, PriceInfo, MONEY_REF_WHERE } from '../pricing/pricing.service';
import { toCardDTO } from '../catalog/catalog.service';
import { IneViewUrlTtl, UploadsService } from '../uploads/uploads.service';
import { PiiCryptoService } from '../../common/crypto/pii-crypto.service';
import { parseEnumFilter } from '../../common/enum-filter';
import { maskClabe, maskRfc } from '../../common/crypto/pii-mask';
import { BusinessException } from '../../common/business.exception';
import { assertValidPhone, isValidMxPhone, maskPhone } from '../users/phone-mx';
import { toAddressDTO } from '../users/address-dto';
import { UsersService } from '../users/users.service';
import { netRevenueCents, netShippingRevenueCents } from '../../common/money';
import { storeCreditPnl } from './pnl-store-credit';
import { StoreCreditService } from '../store-credit/store-credit.service';
import { buildStatement, deltaOf, pnlBuckets, refundsInPeriod, zeroPnl, type PnlStatement } from './pnl-core';
import { cardShowFinance } from './card-show-finance';
// v1.74 (§R.3) — `AV-1`: el correo del rechazo de identidad, con su motivo. Puerto global
// `@Optional()`, plantilla local al módulo, envío best-effort POST-COMMIT.
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { PasswordAttemptsService } from '../auth/password-attempts.service';
import { LoginAttemptStoreUnavailableError } from '../auth/login-attempt.store';
import { ShipmentPrepService } from '../shipments/shipment-prep.service';
import { ManualRefundService } from '../payments/refunds/manual-refund.service';
import { distinctOrders, findUnassignedLines } from '../payments/vault-orphans';
import { DashboardShippingService } from './dashboard-shipping.service';
import { kycRejectedTemplate } from './mail/kyc-notice.templates';
import {
  MIN_PASSWORD_LENGTH,
  checkUsername,
  isStrongPassword,
  isValidEmailFormat,
  normalizeEmail,
} from '../../common/validation/credentials';
import { OUTBOUND_ONLY } from '../shipments/label-subject';
import { scrubInboundShipmentPii } from '../shipments/inbound-sync';
import { FeaturedHealth, FeaturedService } from '../catalog/featured.service';
import { ListingPriceService, ListingPricesHealth } from '../pricing/listing-price.service';
import { dayMx } from '../spend-alerts/spend-alerts.service';
import { isYmd } from '../spend-alerts/mx-day';
import { comparisonBasis, daysBetween, isToDate, mxRange, previousRange, todayMx, type PeriodKind } from '../sales-analytics/sales-period';
import { firstDataDay } from '../sales-analytics/first-data-day';
import { withAccountGate } from '../auth/account-gate';

/**
 * ⭐ v1.71 (`A5`, API_CONTRACT §M6-L.3/L.4) — **los valores admitidos por los DOS filtros de
 * `GET /admin/users`, DERIVADOS del schema.**
 *
 * ⛔ **Ni una lista escrita a mano.** Prisma genera un objeto en runtime por cada enum, así que
 * `Object.values(...)` es la lista canónica y **no puede desincronizarse** del `schema.prisma` (misma
 * doctrina que `common/enum-values.ts`; aquí se derivan en el call-site porque son **filtros de UN
 * endpoint**, y `UserStatus` está excluido de aquel fichero a propósito — allí vive la regla de
 * `PATCH /status`, que acepta un SUBCONJUNTO).
 *
 * **Clase E** (§4.37): si mañana el schema gana un `KycStatus`, este filtro **debe** aceptarlo el
 * mismo día — un filtro que no puede nombrar un estado que la BD sí guarda es un filtro que miente.
 * ⚠️ Es la diferencia con `UpdateStatusDto`, que es **clase R** y por eso NO deriva.
 */
const KYC_STATUS_FILTER_VALUES: readonly KycStatus[] = Object.values(KycStatus);
const USER_STATUS_FILTER_VALUES: readonly UserStatus[] = Object.values(UserStatus);

/**
 * ⭐ v1.71 (`A5`, §M6-L.0.3) → **consolidado en `common/enum-filter.ts` por `P-84`.**
 *
 * *O filtra, o `400`. Lo que NUNCA hace es ignorar* — y lo que tampoco hace es `500`. La conducta
 * que `A5` publicó aquí resultó ser la que faltaba en **otros seis ejes** de cuatro módulos
 * (`P-84`), así que el helper dejó de ser privado de este servicio: era ya la **cuarta copia** del
 * mismo código con **tres formas de `details` distintas** (deuda `H3`). Vive una sola vez en
 * `common/enum-filter.ts`, con el razonamiento de clase E/R al lado; aquí solo se importa.
 *
 * ⚠️ La conducta de `GET /admin/users` **no cambia**: mismo `400`, mismo `VALIDATION_ERROR`, mismos
 * `details.field`/`details.allowed`. Lo único que se movió es dónde está escrita.
 */

/**
 * v2.1.9 (R1) — **lista BLANCA de columnas de `KycProfile` que pueden salir de una respuesta admin.**
 *
 * Lo que deja fuera es el punto: `rfcEnc`, `clabeEnc` (PII cifrada en reposo), `ineFrontKey`/
 * `ineBackKey` (llaves de objeto R2 del INE) y **`clabeHmac`** — el *blind index* determinista, que
 * existe precisamente para comparar CLABEs SIN descifrarlas y por tanto **nunca** debe salir del
 * servidor. Al ser un `select` de Prisma, esas columnas ni siquiera se leen de la BD.
 *
 * `ineFrontKey`/`ineBackKey` SÍ se seleccionan, pero **sólo para derivar `ineOnFile: boolean`** en
 * `toAdminKycDTO` — exactamente el mismo trato que ya les da `getUser`. Las llaves no viajan.
 *
 * ⛔⛔ **v1.60 (D51, API_CONTRACT §M5-K.5(a)) — `legalName` NO SE SELECCIONA: CAMPO MUERTO.**
 * Existía **solo** para sostener el nombre del titular en el cotejo INE↔CLABE; retirado el cotejo no
 * tiene ningún uso, y **nunca tuvo escritor que le pusiera un nombre** (su único escritor en todo
 * `backend/src` es la anonimización del soft-delete, que lo pone a `null` — y **ése no se toca**).
 * No se «deja vacío en la ficha»: un campo que el panel pinta y que **siempre llega `null` invita a
 * poblarlo**, y poblarlo **reintroduce el cotejo por la puerta de atrás**. La columna se **conserva
 * INERTE** en el schema (**cero DDL**, precedente exacto de `capPerRequestCentsOverride`).
 */
const ADMIN_KYC_SELECT = {
  id: true,
  userId: true,
  kycStatus: true,
  // ⛔ v1.59 (D47, §M5-D.3 · §11) — `capPerRequestCentsOverride` **NO se lee ni se emite**. El
  // contrato lo retiró de los DOS DTOs de admin hace cuatro revisiones y el código seguía
  // publicándolo: el override por-solicitud quedó INERTE (columna conservada, cero lectores). Lo
  // levanta el candado de CONJUNTO DE CLAVES de `admin.user-detail-shape.spec.ts`, que es
  // justamente la clase de defecto que un candado de valores no ve.
  capPerMonthCentsOverride: true,
  verifiedBy: true,
  verifiedAt: true,
  createdAt: true,
  updatedAt: true,
  // ⭐ v1.69 (P-78, M-54 · §M6-K.4, §11 `AdminKycProfileDTO`): la DECISIÓN. `rejectionReason` es la
  // decisión de negocio de un admin sobre un documento —NO es PII del cliente— y el contrato la
  // publica al `super_admin` (y al propio cliente, por otra ruta). `reviewedAt`/`reviewedBy` sellan
  // quién decidió y cuándo. ⛔ Al OPERADOR no le llega ninguna de las tres (ver `getUser`).
  rejectionReason: true,
  reviewedAt: true,
  reviewedBy: true,
  // SOLO para `ineOnFile`; no se exponen (ver toAdminKycDTO).
  ineFrontKey: true,
  ineBackKey: true,
} satisfies Prisma.KycProfileSelect;

/**
 * ⭐ v1.69 (P-78, §M6-K.4/K.7) — **`rejectionReason` sale SI Y SOLO SI el estado es `rejected`.**
 *
 * Una sola función porque hay **dos** proyectores de KYC hacia el `super_admin` (`toAdminKycDTO`
 * para el `PATCH`, y la rama de `getUser` que proyectaba por SPREAD DE RESTO) y ésta es justo la
 * cuando se copia: el contrato dice *«⛔ ausente en cualquier otro estado — no se deja `null`
 * clase de regla que diverge al copiarse: un SPREAD DE RESTO sobre la fila cruda publica el residual **por
 * omisión**. (La columna **conserva** el motivo viejo a propósito: es evidencia de la decisión
 * anterior en la bitácora y en la BD; lo que no se hace es **enseñarlo** junto a un estado que ya no
 * es `rejected`.)
 */
function kycDecisionFields(k: {
  kycStatus: KycStatus;
  rejectionReason: string | null;
  reviewedAt: Date | null;
  reviewedBy: string | null;
}) {
  return {
    ...(k.kycStatus === KycStatus.rejected && k.rejectionReason
      ? { rejectionReason: k.rejectionReason }
      : {}),
    reviewedAt: k.reviewedAt,
    reviewedBy: k.reviewedBy,
  };
}

/**
 * v2.1.9 (S49-M1-R) — **las RELACIONES de la ficha 360°, proyectadas una por una.**
 *
 * ### El fallo que cierra, y por qué el sitio es instructivo
 * `getUser` filtraba la cabecera con una **lista NEGRA** (`const { passwordHash, ownedItems, ...safe }`)
 * y **no tocaba las relaciones del `include`**. `sellRequests: { take: 20 }` entraba como **filas
 * enteras**, así que `...safe` arrastraba **`clabeSnapshotEnc`** —el blob AES-256-GCM de la CLABE— a
 * un endpoint que el **`vault_operator`** puede leer. Es exactamente lo que S49-M1 cerró en las cinco
 * rutas de `buylist`, entrando por la puerta de al lado.
 *
 * Lo instructivo: **es la misma función cuyo `kycProfile` sirvió de modelo para arreglar R1**. Unas
 * líneas más abajo enmascara la CLABE con cuidado. La ruta que enseñaba el patrón correcto para una
 * relación filtraba por otra — porque la cabecera se filtraba con lista negra y las relaciones no se
 * miraban. Una lista negra protege de lo que su autor recordó; una relación entera no está en esa lista.
 *
 * Todas las proyecciones de abajo son **listas blancas** y espejan los refs que el contrato §M6 ya
 * declara (`AdminUserSellRequestRef`, `AdminUserDisputeRef`, `OrderSummaryDTO`, `AddressDTO`).
 */
interface AdminUserRow {
  id: string;
  email: string | null;
  // v1.80.9 (§M6-U.7): staff sin correo ⇒ `username`; los dos DTOs de la ficha lo llevan.
  username: string | null;
  name: string;
  firstName: string | null;
  lastName: string | null;
  nameSource: NameSource;
  role: Role;
  status: UserStatus;
  locale: Locale;
  emailVerified: boolean;
  authProvider: AuthProvider;
  phone: string | null;
  avatarUrl: string | null;
  mustChangePassword: boolean;
  deletedAt: Date | null;
  anonymizedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  // ⭐ v1.80.12.12 (§M4-SHIP.19.31.8): para `isOwner` (misma derivación que el resto: `isOwnerAccount` de la fila).
  isOwner: boolean;
}

function toAdminUserHeader(u: AdminUserRow) {
  return {
    id: u.id,
    // v1.80.9 (§M6-U.7): `email: string | null` (clave siempre presente) + `username`.
    email: u.email,
    username: u.username,
    name: u.name,
    // §NOMBRE-APELLIDO (NA-10): la ficha muestra «Nombre» y «Apellidos»; si faltan, `nameRequired` ⇒ «Pendiente».
    firstName: u.firstName,
    lastName: u.lastName,
    nameRequired: isNameRequired(u),
    // ⭐ v1.69 (P-78, §M6-K.3, BK-5) — **el campo que hace LEGIBLE el cotejo contra la INE**, y va a
    // los DOS DTOs (super_admin y vault_operator). Sin él, un nombre FABRICADO del correo (P-73,
    // `nameSource='derived'`) parece un nombre: el revisor compara «Jcsainz95» contra un INE que
    // dice otra cosa y concluye que no coinciden. Con él sabe que el nombre a cotejar es el
    // `recipientName` de la dirección, no el del perfil. ⛔ No es PII nueva para el operador (ya ve
    // `name`) y es justo lo que le evita imprimir una etiqueta a nombre de un correo.
    nameSource: u.nameSource,
    role: u.role,
    status: u.status,
    locale: u.locale,
    emailVerified: u.emailVerified,
    phone: u.phone,
    phoneRequired: !isValidMxPhone(u.phone),
    deletedAt: u.deletedAt,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
    // ⭐ v1.80.12.12 (§M4-SHIP.19.31.8): en los DOS DTOs de la ficha. ⛔ Nunca autoriza en el front (la base decide).
    isOwner: isOwnerAccount(u),
    // FUERA por construcción: `passwordHash`, `tokenVersion` (revocación de sesiones) y `googleId`
    // — ninguno tiene por qué viajar en una ficha de back-office, y **ya no se leen de la BD**
    // (`ADMIN_USER_DETAIL_SELECT`).
  };
}

/**
 * ⭐ `R-1` — la cabecera del `super_admin` = la del operador **+ cuatro claves enumeradas**
 * (`AdminUserDetailDTO`, §11). Es un SUPERSET EXPLÍCITO, no un «lo mismo sin recortar»: la
 * diferencia entre los dos roles **es parte de la forma** (§11: «dos DTOs, no uno con opcionales»),
 * y escribirla aquí es lo que hace que el candado de conjunto de claves pueda ponerse rojo.
 *
 * `anonymizedAt` **entra** (solo aquí): el contrato lo pide desde v2.1.9 —«en la ficha 360° la
 * pregunta *¿esta cuenta está anonimizada?* es legítima»— y el código lo excluía por herencia de
 * `PATCH /status`, donde sí era ruido.
 */
function toAdminUserHeaderSuper(u: AdminUserRow) {
  return {
    ...toAdminUserHeader(u),
    authProvider: u.authProvider,
    avatarUrl: u.avatarUrl,
    mustChangePassword: u.mustChangePassword,
    anonymizedAt: u.anonymizedAt,
  };
}

/** `AdminUserSellRequestRef` (§M6). **Sin `clabeSnapshotEnc`** — el fallo exacto de S49-M1-R. */
function toAdminUserSellRequestRef(r: {
  id: string;
  status: SellRequestStatus;
  quotedTotalCents: number;
  createdAt: Date;
}) {
  return { id: r.id, status: r.status, quotedTotalCents: r.quotedTotalCents, createdAt: r.createdAt };
}

/**
 * ⭐⭐ **`R-1` (techlead, 2026-09-12) — LOS PROYECTORES DE LA FICHA 360°: UNO POR DTO, Y NINGUNO POR
 * RESTA.**
 *
 * ### Por qué esta puerta filtró TRES veces por el mismo motivo
 * `getUser` derivaba `AdminKycProfileDTO` **por sustracción**: siete exclusiones a mano y un SPREAD DE RESTO
 * sobre la fila CRUDA del `include`. Una lista NEGRA protege de lo que su autor recordó, así que
 * **cada columna nueva del schema se publicaba sola**: `clabeSnapshotEnc` (S49-M1-R), `legalName`
 * (D51) y las **object keys del INE** (P-78, cazada llamando al endpoint). La columna número ocho
 * habría salido igual.
 *
 * ### Las tres cosas que cambian, y ninguna es cosmética
 * 1. **La lista blanca vive en el `select` de la CONSULTA** (`ADMIN_USER_DETAIL_SELECT`): lo que no
 *    está enumerado **ni se lee de la base**. Es la única forma de que una columna nueva no pueda
 *    publicarse por omisión — un filtro en memoria depende de que alguien se acuerde.
 * 2. **Un proyector por DTO.** `toAdminKycDTO` (que ya existía, y que **solo** usaba el `PATCH`) pasa
 *    a ser la fuente ÚNICA del KYC de admin; la ficha añade encima los dos enmascarados. Dos
 *    proyectores para un DTO es lo que el contrato ya prohibió por escrito: *«una relación que se
 *    proyecta dos veces se filtra por la copia que su autor no revisó»*.
 * 3. **El operador y el `super_admin` son DOS DTOs**, no uno con opcionales (§11): cada uno tiene su
 *    proyector y su lista, y lo que no está en la lista **no existe** en esa respuesta.
 */
function toAdminKycDetailDTO(
  k: Parameters<typeof toAdminKycDTO>[0],
  masked: { clabeMasked: string | undefined; rfcMasked: string | undefined },
) {
  // `AdminKycProfileDTO` (§11) = lo que emite el `PATCH` + los dos enmascarados de la ficha.
  // ⛔ Nada de SPREAD DE RESTO: si el schema gana una columna, esta función devuelve lo mismo.
  return { ...toAdminKycDTO(k), clabeMasked: masked.clabeMasked, rfcMasked: masked.rfcMasked };
}

/**
 * `AdminKycProfileOperatorDTO` (§11) — **siete claves, y las siete están enumeradas.**
 * SEC-A4: el `vault_operator` es el rol de menor confianza. ⛔ Sin RFC, sin motivo de rechazo (no
 * decide el KYC y el material de la revisión le está vedado, §M6-K), sin sello de decisión y sin una
 * sola object key.
 */
function toAdminKycOperatorDTO(
  k: {
    id: string;
    userId: string;
    kycStatus: KycStatus;
    capPerMonthCentsOverride: number | null;
    verifiedAt: Date | null;
    ineFrontKey: string | null;
    ineBackKey: string | null;
  },
  clabeMasked: string | undefined,
) {
  return {
    id: k.id,
    userId: k.userId,
    kycStatus: k.kycStatus,
    clabeMasked,
    ineOnFile: Boolean(k.ineFrontKey && k.ineBackKey),
    capPerMonthCents: k.capPerMonthCentsOverride,
    verifiedAt: k.verifiedAt,
  };
}

/**
 * `AdminBillingProfileDTO` (§11) — **diez claves enumeradas.**
 * Antes era un SPREAD DE RESTO quitando solo `rfcEnc`: **lista negra pura**, que cuadraba con el contrato
 * **por coincidencia** (la tabla tiene justo esas columnas). La misma trampa que el KYC, un release
 * antes de saltar. ⛔ `rfcEnc` no se lee de la BD; solo se descifra para enmascararlo.
 */
function toAdminBillingDTO(
  b: {
    id: string;
    userId: string;
    razonSocial: string;
    regimenFiscal: string;
    usoCfdi: string;
    postalCode: string;
    email: string;
    createdAt: Date;
    updatedAt: Date;
  },
  rfcMasked: string | undefined,
) {
  return {
    id: b.id,
    userId: b.userId,
    rfcMasked,
    razonSocial: b.razonSocial,
    regimenFiscal: b.regimenFiscal,
    usoCfdi: b.usoCfdi,
    postalCode: b.postalCode,
    email: b.email,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
  };
}

/**
 * ⭐ v1.69 (P-78, §M6-K.3, §11 `AdminShipmentRecipientRef`) — **«¿a nombre de quién han salido sus
 * paquetes?»**, que es la única pregunta que este ref existe para contestar (cotejo identidad ↔
 * destino, decisión (d) del dueño).
 *
 * **LISTA BLANCA ESTRICTA sobre `ShipmentRequest.addressSnapshot` (Json).** ⛔ El snapshot ENTERO no
 * viaja: lleva `line1`, `line2`, `phone` y el CP. El cotejo necesita **a quién** y **a qué ciudad**;
 * la calle exacta es PII que no aporta a esa pregunta. Misma doctrina que `AdminUserSellRequestRef`:
 * **un ref, no la fila**.
 *
 * ⛔ `recipientName: null` (envío anterior a M-52, sin destinatario capturado) **se emite `null` y NO
 * se deriva de `User.name`**: derivarlo sería inventar exactamente el dato que el cotejo intenta
 * comprobar.
 *
 * El `Json` de Prisma es `unknown` en la práctica: se lee **campo por campo y con tipo comprobado**,
 * nunca con un cast del objeto entero — un cast haría que cualquier clave futura del snapshot (o una
 * fila vieja con otra forma) entrara al DTO sin que nadie lo decidiera.
 */
function toAdminShipmentRecipientRef(s: {
  id: string;
  addressSnapshot: Prisma.JsonValue;
  requestedAt: Date;
}) {
  const snap: Record<string, unknown> =
    s.addressSnapshot !== null && typeof s.addressSnapshot === 'object' && !Array.isArray(s.addressSnapshot)
      ? (s.addressSnapshot as Record<string, unknown>)
      : {};
  const str = (v: unknown): string => (typeof v === 'string' ? v : '');
  return {
    shipmentId: s.id,
    recipientName: typeof snap.recipientName === 'string' ? snap.recipientName : null,
    city: str(snap.city),
    state: str(snap.state),
    // La clave es la del contrato (`createdAt`); el hecho es el alta del envío (`requestedAt`).
    createdAt: s.requestedAt,
  };
}

/** `AdminUserDisputeRef` (§M6). Sin `resolution`/`resolvedBy` (detalle operativo del caso). */
function toAdminUserDisputeRef(d: {
  id: string;
  status: DisputeStatus;
  type: string;
  createdAt: Date;
}) {
  return { id: d.id, status: d.status, type: d.type, createdAt: d.createdAt };
}

/** `OrderSummaryDTO` (§DTOs). **Sin `billingSnapshot`** (lleva `rfcEnc`) ni ids de Stripe. */
function toAdminUserOrderRef(o: {
  id: string;
  userId: string | null;
  orderNumber: string | null;
  status: OrderStatus;
  totalCents: number;
  createdAt: Date;
  settledAt: Date | null;
}) {
  return {
    id: o.id,
    userId: o.userId,
    orderNumber: o.orderNumber,
    status: o.status,
    totalCents: o.totalCents,
    createdAt: o.createdAt,
    settledAt: o.settledAt,
  };
}

/**
 * v2.1.9 (R1) — proyección del KYC hacia el back-office. Espeja la que `getUser` ya emite
 * (`AdminKycProfileDTO` del contrato §M6): estado, límites y `ineOnFile`; **cero** PII cifrada.
 * Los `*Override` se renombran a `capPerRequestCents`/`capPerMonthCents`, que es como los llama el
 * contrato y como `getUser` los devuelve — el consumidor recibe la forma que ya conoce.
 */
function toAdminKycDTO(k: {
  id: string;
  userId: string;
  kycStatus: KycStatus;
  capPerMonthCentsOverride: number | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  rejectionReason: string | null;
  reviewedAt: Date | null;
  reviewedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  ineFrontKey: string | null;
  ineBackKey: string | null;
}) {
  return {
    id: k.id,
    userId: k.userId,
    kycStatus: k.kycStatus,
    capPerMonthCents: k.capPerMonthCentsOverride,
    verifiedBy: k.verifiedBy,
    verifiedAt: k.verifiedAt,
    // ⭐ v1.69 (P-78): el motivo solo acompaña a `rejected` (ver `kycDecisionFields`).
    ...kycDecisionFields(k),
    createdAt: k.createdAt,
    updatedAt: k.updatedAt,
    // El INE se reduce a un booleano: al back-office le basta saber SI está en archivo; la imagen
    // se sirve por presigned GET dedicado, nunca publicando su object key en un cuerpo de respuesta.
    ineOnFile: Boolean(k.ineFrontKey && k.ineBackKey),
  };
}

/**
 * ⚠️⚠️ **`netShippingRevenueOfOrder` SE RETIRÓ, y la nota queda porque el cuerpo que tenía era
 * LITERALMENTE la mutación que `IVA-9` declara ROJA.**
 *
 * Repartía el IVA del envío con **`round(E/(1+r))`** —«el IVA del envío por su cuenta»—, que puede
 * diferir del residual agregado en ±1 centavo y **rompe la identidad exacta** de §4.44.j.1. Era
 * inalcanzable mientras ninguna fila fuese `IVA_INCLUSIVE`; **dejó de serlo el mismo segundo del
 * corte**. La norma del arquitecto es *«el IVA del envío es el RESIDUAL DEL RESIDUAL»* —el envío
 * absorbe el residuo— y vive en **`money.netShippingRevenueCents`**, un solo cuerpo para el P&L y
 * para el tablero, ⛔ derivado solo de columnas persistidas de esa fila y jamás del dial vivo.
 */

/**
 * Ventana de fechas de los reportes. v2.1.6 (fase de seguridad) — **valida**: antes hacía
 * `new Date(garbage)` y metía un `Invalid Date` directo al filtro de Prisma, que revienta con **500**
 * en un endpoint de reportes de dinero. Una entrada inválida es un **422 con el campo señalado**, no
 * un error de servidor. También rechaza el rango invertido (`from > to`), que devolvía un reporte
 * vacío indistinguible de «no hubo operaciones» — peor que un error, porque se lee como un dato.
 */
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;

function range(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  // §REPORTES-CEO F1 (API_CONTRACT_REPORTES §2): `YYYY-MM-DD` = día civil de México, ambos incluidos ⇒ semiabierto
  // `[mxDayStart(from), mxDayStart(to+1))` (el mismo `mxRange` de la analítica de ventas). Con ISO sigue como siempre (`gte`/`lte`).
  const parse = (raw: string, field: 'from' | 'to'): { at: Date; ymd: boolean } => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      // Forma `YYYY-MM-DD`: inexistente (`2026-02-30`) o año fuera de 2020..2100 ⇒ 422 con `details.field` (contrato §2, RC-1).
      const year = Number(raw.slice(0, 4));
      if (!isYmd(raw) || year < 2020 || year > 2100) {
        throw BusinessException.validation('VALIDATION_ERROR', `invalid ${field} date`, { field, value: raw });
      }
      return { at: field === 'from' ? mxRange(raw, raw).gte : mxRange(raw, raw).lt, ymd: true };
    }
    // Ni `YYYY-MM-DD` ni ISO completo (p. ej. `2026-2-3`, que `new Date` aceptaría por lo heredado) ⇒ 422 (m-13).
    const d = new Date(raw);
    if (!ISO_DATETIME_RE.test(raw) || Number.isNaN(d.getTime())) {
      throw BusinessException.validation('VALIDATION_ERROR', `invalid ${field} date`, { field, value: raw });
    }
    return { at: d, ymd: false };
  };
  const g = from ? parse(from, 'from') : undefined;
  const l = to ? parse(to, 'to') : undefined;
  if (g && l && (l.ymd ? g.at.getTime() >= l.at.getTime() : g.at.getTime() > l.at.getTime())) {
    throw BusinessException.validation('VALIDATION_ERROR', 'from must be earlier than or equal to to', {
      field: 'from',
      from,
      to,
    });
  }
  return { ...(g ? { gte: g.at } : {}), ...(l ? (l.ymd ? { lt: l.at } : { lte: l.at }) : {}) };
}

/**
 * ⭐⭐ **`R-1` (techlead) — LA LISTA BLANCA DE LA FICHA 360°, EN EL `select` DE LA CONSULTA.**
 *
 * **Lo que no está enumerado aquí NI SIQUIERA SE LEE DE LA BASE.** Es la diferencia entre «filtrar»
 * y «no tener»: un filtro en memoria (la lista negra + el spread de resto que había) protege de las columnas
 * que su autor recordó; este `select` protege de las que **todavía no existen**. Tres fugas por esa
 * misma puerta —`clabeSnapshotEnc` (S49-M1-R), `legalName` (D51) y las object keys del INE (P-78)—
 * y las tres eran **la misma**: lo que se proyecta por resto se publica por omisión.
 *
 * ⛔ FUERA por construcción, y ahora de verdad: `passwordHash`, `tokenVersion` (contador de
 * revocación de sesión), `googleId`, `clabeHmac` (**blind index**: clave de CORRELACIÓN entre
 * cuentas, jamás sale) y `legalName` (campo muerto, §M5-K.5a).
 *
 * ⚠️ `clabeEnc`/`rfcEnc` **sí se leen** —y **solo** para descifrarlos y devolverlos ENMASCARADOS—;
 * las object keys del INE **sí se leen** y **solo** para derivar `ineOnFile: boolean`. Los tres
 * salen del DTO por sus proyectores, que son listas blancas explícitas. *Leer no es publicar; lo
 * que estaba roto era publicar por omisión.*
 */
const ADMIN_USER_DETAIL_SELECT = {
  id: true,
  email: true,
  username: true,
  name: true,
  firstName: true,
  lastName: true,
  nameSource: true,
  role: true,
  status: true,
  locale: true,
  emailVerified: true,
  authProvider: true,
  phone: true,
  avatarUrl: true,
  mustChangePassword: true,
  deletedAt: true,
  anonymizedAt: true,
  createdAt: true,
  updatedAt: true,
  isOwner: true,
  kycProfile: {
    select: {
      ...ADMIN_KYC_SELECT,
      // Solo para ENMASCARAR (nunca viajan): `maskClabe`/`maskRfc` sobre el descifrado.
      clabeEnc: true,
      rfcEnc: true,
    },
  },
  billingProfile: {
    select: {
      id: true,
      userId: true,
      // Solo para `rfcMasked`. ⛔ El blob cifrado no sale nunca.
      rfcEnc: true,
      razonSocial: true,
      regimenFiscal: true,
      usoCfdi: true,
      postalCode: true,
      email: true,
      createdAt: true,
      updatedAt: true,
    },
  },
  // Las 12 columnas de `AddressDTO` (§11; v1.81: + `references`; `complete` se deriva) — las MISMAS que
  // `/users/me/addresses` (`ADDRESS_ROW_KEYS`).
  addresses: {
    select: {
      id: true,
      recipientName: true,
      line1: true,
      line2: true,
      neighborhood: true,
      city: true,
      state: true,
      postalCode: true,
      country: true,
      phone: true,
      references: true,
      isDefault: true,
    },
  },
  orders: {
    orderBy: { createdAt: 'desc' },
    take: 20,
    // ⛔ Sin `billingSnapshot` (lleva `rfcEnc`) ni ids de Stripe.
    select: {
      id: true,
      userId: true,
      orderNumber: true,
      status: true,
      totalCents: true,
      createdAt: true,
      settledAt: true,
    },
  },
  sellRequests: {
    orderBy: { createdAt: 'desc' },
    take: 20,
    // ⛔ Sin `clabeSnapshotEnc` — el fallo exacto de S49-M1-R, ahora imposible desde la BD.
    select: { id: true, status: true, quotedTotalCents: true, createdAt: true },
  },
  disputes: {
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, status: true, type: true, createdAt: true },
  },
  ownedItems: {
    select: {
      id: true,
      folio: true,
      cardId: true,
      productType: true,
      finish: true,
      rawCondition: true,
      gradingCompany: true,
      gradeValue: true,
      ownershipStatus: true,
      // v1.80.1 (SK-5): identidad de mercado del sellado — la valuación la necesita; ⛔ no viaja al DTO.
      tcgplayerProductId: true,
      // 💰 v1.116.4⟨ids⟩ (`IDS-PAT`): la VERSIÓN de la pieza — sin ellas la ficha 360° valuaba una española o de liga como la
      // inglesa base (el `select` no las traía y el filtro de versión no veía nada; ahora `PatrimonyPiece` lo exige al compilar).
      language: true,
      cardProductId: true,
      card: { include: { set: true } },
    },
  },
  // ⭐ v1.69 (P-78, §M6-K.3, BK-5): los ÚLTIMOS 5 envíos, SOLO para el cotejo identidad ↔ destino.
  // De `ShipmentRequest` salen TRES columnas, y de `addressSnapshot` solo tres claves
  // (`toAdminShipmentRecipientRef`). Se proyecta **solo en la rama `super_admin`**.
  // ⚠️ El contrato (§11 `AdminShipmentRecipientRef`) dice «`ShipmentRequest.createdAt desc`» y **esa
  // columna no existe**: la tabla sella su alta en `requestedAt` (`@default(now())`). Se ordena y se
  // emite por `requestedAt` —el mismo hecho, con el nombre que tiene el schema— bajo la clave
  // `createdAt` que el DTO declara. ⛔ Sin migración. Anotado para el arquitecto.
  shipmentRequests: {
    orderBy: { requestedAt: 'desc' },
    take: 5,
    select: { id: true, addressSnapshot: true, requestedAt: true },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly pii: PiiCryptoService,
    private readonly uploads: UploadsService,
    // v1.74 (§R): `@Optional()` — los tests unitarios construyen este servicio a mano, y el envío es
    // best-effort: ⛔ un fallo del correo NO puede hacer fallar `PATCH /admin/users/:id/kyc`.
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // v1.80 (C7, §M6): el reset por admin LEVANTA el candado de intentos de la cuenta. Lo provee
    // `AuthModule` (importado por `AdminModule`); lo prueba C7-8(b) por HTTP real y el arranque lo
    // asevera `app.module.spec` («es el mismo singleton que usa AuthService»).
    // SEC-C7-OPT (2026-09-29): SIN `@Optional()` — con él, sacar `AuthModule` de los imports
    // compilaba y el reset dejaba de levantar el candado en silencio. El `?` de TypeScript queda
    // solo porque va detrás de `mail?` (posición) y los unitarios construyen a mano; en DI es
    // obligatorio, y `resetPassword` se niega a correr sin él (no hay rama muda).
    private readonly passwordAttempts?: PasswordAttemptsService,
    // ⭐ v1.80 (§M4-SHIP.11): `workQueue.toPrepare` (el MISMO cuerpo que `picking-list/summary`) y las cubetas de
    // dinero del súper-admin. `@Optional()`: los unitarios construyen el servicio a mano.
    @Optional() private readonly prep?: ShipmentPrepService,
    @Optional() private readonly manualRefunds?: ManualRefundService,
    // 🔒 v1.80.7 (punto 19): la CLABE la borra su módulo dueño (`UsersService.eraseClabe`, `C-CLABE-1`). `@Optional()`
    // por el mismo motivo que los de arriba; `deleteUser` exige que esté.
    @Optional() private readonly users?: UsersService,
    // 💰 D2f (§19.13, §19.29.9): `workQueue.shipping` y `workQueue.spendControl` — leen DIALES, así que viven en su propio
    // servicio (este ⛔ tiene el servicio de diales: candado IVA-11 (c-estructural)). `@Optional()` por los unitarios que
    // construyen a mano; en DI siempre está (`AdminModule` lo provee).
    @Optional() private readonly dashboardShipping?: DashboardShippingService,
    // v1.113⟨portada⟩ (§DYN.2.5): `dataHealth.featuredRotation`. `@Optional()` por los unitarios que construyen a mano.
    @Optional() private readonly featured?: FeaturedService,
    // 💰 v1.113⟨portada⟩ (M-94, §DYN.5.8): `dataHealth.listingPrices`. `@Optional()` por los unitarios que construyen a mano.
    @Optional() private readonly listingPrices?: ListingPriceService,
    // 💰 v1.116.4⟨ids⟩ (API_CONTRACT §IDS.2 «Valor de patrimonio» `IDS-PAT`, D-IDS-R): LA puerta del valor de patrimonio
    // (`custodyValue`, `ownedItemRefs`, `inventoryValue`). ⛔ Sin `@Optional()`: en DI es obligatoria (sin ella Nest no arranca).
    // El `?` de TypeScript es solo por posición (detrás de los opcionales) y por los unitarios que construyen a mano; sin ella,
    // `patrimonyGate()` revienta en vez de valuar por otro camino (no hay «camino de siempre», techlead R1).
    private readonly patrimony?: PatrimonyValuationService,
    // §CREDITO-TIENDA §7: saldo a la baja de cuenta. `@Optional()` por los unitarios que construyen a mano.
    @Optional() private readonly storeCredit?: StoreCreditService,
  ) {}

  /** La puerta de patrimonio; ausente (solo posible construyendo a mano) ⇒ error, nunca un valor por otro camino. */
  private patrimonyGate(): PatrimonyValuationService {
    if (!this.patrimony) throw new Error('AdminService: PatrimonyValuationService no inyectada (IDS-PAT): no se valúa por otro camino.');
    return this.patrimony;
  }

  /** §DYN.5.8 — salud del precio del día. Lectura que falla ⇒ `stale` (no se sabe que esté bien; v1.113.2, como Destacadas). */
  private async listingPricesHealth(): Promise<ListingPricesHealth | undefined> {
    if (!this.listingPrices) return undefined;
    try {
      return await this.listingPrices.health();
    } catch {
      return { status: 'stale', lastDailyBusinessDate: null };
    }
  }

  /** v1.113⟨portada⟩ (§DYN.2.5) — salud de la rotación de Destacadas. ⛔ Un fallo de lectura no tumba el tablero. */
  private async featuredRotationHealth(): Promise<FeaturedHealth | undefined> {
    if (!this.featured) return undefined;
    try {
      return await this.featured.health();
    } catch {
      return { status: 'stale', servingBusinessDate: null, expectedBusinessDate: dayMx(new Date()) };
    }
  }

  // ---------------- M6 Users ----------------

  /**
   * Alta de usuario por rol desde back-office (E1, v1.7-admin-users). API_CONTRACT §M6 /
   * ARCHITECTURE §4.7bis. super_admin-only (el guard lo aplica el controller); NO es dinero
   * saliente. Crea cuentas de CUALQUIER rol sin KYC/CLABE/INE (datos self-service).
   *
   * VALIDACIÓN → 422: la validación semántica (email, rol, locale, longitud de password) se
   * hace aquí y lanza `BusinessException.validation` (422 VALIDATION_ERROR), como exige el
   * contrato §M6. El ValidationPipe global solo cubre la estructura (@IsString) y devuelve 400;
   * el 422 de reglas de negocio se resuelve en el servicio (mismo patrón que uploads/settings).
   *
   * SEGURIDAD: la contraseña (autogenerada o provista) se hashea con argon2 (patrón
   * `auth.service.ts`); NUNCA se persiste ni se devuelve en claro salvo `tempPassword` (solo
   * cuando se autogeneró) y NUNCA entra al AuditLog. Crear `super_admin` es escalada de
   * privilegios: el control es super_admin-only + auditoría (en el controller).
   */
  async createUser(dto: {
    email?: unknown;
    username?: unknown;
    name?: unknown;
    firstName?: unknown;
    lastName?: unknown;
    role?: unknown;
    password?: unknown;
    phone?: unknown;
    locale?: unknown;
  }): Promise<{
    user: {
      id: string;
      email: string | null;
      username: string | null;
      name: string;
      role: Role;
      locale: string;
      status: string;
      emailVerified: boolean;
      authProvider: string;
      createdAt: Date;
    };
    tempPassword?: string;
    mustChangePassword: boolean;
  }> {
    // --- Validación semántica → 422 VALIDATION_ERROR con `details.field` (contrato §M6 / §M6-U.6) ---
    // ⭐ v1.80.9 (§M6-U.6) — ORDEN NORMATIVO: 1) nombre y rol; 2) cliente ⇒ sin usuario, con correo válido;
    // 3) equipo ⇒ SIN correo, con usuario canónico; 4) contraseña; 5) escritura; 6) unicidad por el índice.
    // §NOMBRE-APELLIDO (M6): el cliente se da de alta con el par `{firstName,lastName}`; un `name` suelto ⇒ 400 `use_first_last`.
    // El equipo (sin correo; no pasa por la compuerta de nombre) conserva `name` y también acepta el par.
    const hasPair = dto.firstName !== undefined || dto.lastName !== undefined;
    if (hasPair && dto.name !== undefined) rejectLooseName();
    let name = '';
    if (!hasPair) {
      if (dto.name === undefined && dto.role === Role.customer) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'firstName and lastName are required', { field: 'firstName', reason: 'pair_required' });
      }
      if (typeof dto.name !== 'string' || dto.name.trim().length === 0) {
        throw BusinessException.validation('VALIDATION_ERROR', 'Name is required', { field: 'name' });
      }
      name = dto.name.trim();
    }

    const roles: Role[] = [Role.customer, Role.vault_operator, Role.super_admin];
    if (typeof dto.role !== 'string' || !roles.includes(dto.role as Role)) {
      throw BusinessException.validation('VALIDATION_ERROR', 'Invalid role', { field: 'role' });
    }
    const role = dto.role as Role;
    const isStaff = role !== Role.customer;
    assertPairTogether(dto.firstName, dto.lastName);

    let email: string | null;
    let username: string | null;
    if (!isStaff) {
      // 2. Cliente: el correo es su identificador y ⛔ nunca tiene usuario (CHECK `user_customer_has_email` + XOR).
      if (dto.username !== undefined && dto.username !== null) {
        throw BusinessException.validation('VALIDATION_ERROR', 'A customer account has no username', {
          field: 'username',
          rule: 'customer_without_username',
        });
      }
      // BE-9: reusa el validador compartido de credenciales (misma regla que /auth/register).
      if (!isValidEmailFormat(dto.email)) {
        throw BusinessException.validation('VALIDATION_ERROR', 'Invalid email', { field: 'email' });
      }
      // email se lowercasea antes de persistir/validar unicidad (paridad con /auth/register).
      email = normalizeEmail(dto.email);
      username = null;
    } else {
      // 3. Equipo (HECHOS 2026-10-04 «Usuarios de back-office SIN correo»): ⛔ correo prohibido —presente, aun vacío—;
      //    usuario obligatorio, guardado canónico (`checkUsername`, reglas en orden required→length→charset→start).
      if (dto.email !== undefined && dto.email !== null) {
        throw BusinessException.validation('VALIDATION_ERROR', 'Staff accounts have no email; use a username', {
          field: 'email',
          rule: 'staff_without_email',
        });
      }
      const u = checkUsername(dto.username);
      if (!u.ok) {
        throw BusinessException.validation('VALIDATION_ERROR', `Invalid username (${u.rule})`, {
          field: 'username',
          rule: u.rule,
        });
      }
      email = null;
      username = u.value;
    }

    if (dto.locale !== undefined && dto.locale !== null) {
      if (typeof dto.locale !== 'string' || !['es', 'en'].includes(dto.locale)) {
        throw BusinessException.validation('VALIDATION_ERROR', 'Invalid locale', { field: 'locale' });
      }
    }
    const locale = (dto.locale as string | undefined) ?? 'es';

    // §CELULAR (dueño: «obligatorio para TODOS»): cliente Y equipo exigen celular MX válido en el alta M6 (`422 PHONE_INVALID` si
    // falta o no es válido). Antes el staff podía omitirlo; se cierra aquí. Se guarda normalizado.
    const phone = assertValidPhone(dto.phone);
    if (!isStaff && !hasPair) rejectLooseName();
    const nm = hasPair ? assertFirstLastName(dto.firstName, dto.lastName, { account: { email, username } }) : null;
    if (nm) name = nm.name;

    // 4. password: si se provee, política de /auth/register (MinLength 8). Si se omite, se autogenera una temporal
    // de ALTA ENTROPÍA (randomBytes(18).base64url) y se devuelve UNA sola vez en `tempPassword`.
    let autogenerated = false;
    let plainPassword: string;
    if (dto.password === undefined || dto.password === null || dto.password === '') {
      autogenerated = true;
      plainPassword = randomBytes(18).toString('base64url');
    } else {
      // BE-9: fortaleza mínima vía validador compartido (misma regla que /auth/register).
      if (!isStrongPassword(dto.password)) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
          { field: 'password' },
        );
      }
      plainPassword = dto.password;
    }
    // ⭐ v1.80.9 (P-STF-6): equipo ⇒ `mustChangePassword` SIEMPRE (también con contraseña tecleada). Cliente ⇒ como
    // antes: solo cuando se autogeneró.
    const mustChangePassword = isStaff ? true : autogenerated;

    const passwordHash = await argon2.hash(plainPassword);

    let user;
    try {
      user = await this.prisma.user.create({
        data: {
          email,
          username,
          passwordHash,
          name,
          ...(nm ? { firstName: nm.firstName, lastName: nm.lastName, nameSource: NameSource.user } : {}),
          role,
          phone,
          locale: locale as never,
          authProvider: 'local',
          // Cliente: emailVerified=true (el admin da fe de la identidad; NO se dispara correo de verificación).
          // ⭐ v1.80.9: equipo SIN correo ⇒ `false` (CHECK `user_no_email_unverified`: no hay correo que verificar).
          emailVerified: email !== null,
          mustChangePassword,
        },
      });
    } catch (e) {
      // 6. La unicidad la decide el ÍNDICE ÚNICO (también en la carrera, STF-6), no un `findFirst` previo.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const target = (e.meta as { target?: unknown } | undefined)?.target;
        const fields = Array.isArray(target) ? target.map(String) : typeof target === 'string' ? [target] : [];
        if (fields.some((f) => f.includes('username'))) {
          throw BusinessException.conflict('USERNAME_TAKEN', 'Username already taken', { field: 'username' });
        }
        throw BusinessException.conflict('EMAIL_TAKEN', 'Email already registered');
      }
      throw e;
    }

    return {
      // shape público (sin passwordHash).
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        name: user.name,
        role: user.role,
        locale: user.locale,
        status: user.status,
        emailVerified: user.emailVerified,
        authProvider: user.authProvider,
        createdAt: user.createdAt,
      },
      // tempPassword SOLO si se autogeneró (nunca si el admin envió password).
      ...(autogenerated ? { tempPassword: plainPassword } : {}),
      mustChangePassword,
    };
  }

  /**
   * `GET /admin/users` — padrón de usuarios con filtros server-side. **API_CONTRACT §M6-L**
   * (`A5`, v1.71) · ARCHITECTURE §4.53.
   *
   * ### Qué cambió en v1.71 y por qué
   * El listado **no sabía nada de identidad**: el estado de KYC solo existía en la ficha de UNO, así
   * que para encontrar a quien espera revisión había que abrir usuarios de uno en uno. Peor: el
   * frontend **ya mandaba `?kycStatus=`** y este método **lo descartaba en silencio** ⇒ el operador
   * elegía «Pendiente de revisión» y recibía **el padrón entero con cara de cola filtrada**
   * (medido el 2026-09-12 contra la app real: `?kycStatus=pending` ⇒ `200` con `total` == el total
   * sin filtro). Una cola falsa es peor que no tener cola.
   *
   * ### ⚠️ EL `where` SE ARMA COMO `AND: [...]`, y esto NO es estilo (candado `L-3`)
   * `q` ocupa **`where.OR`** y el caso `kycStatus='none'` necesita **su propio `OR`** (sin fila ∪ fila
   * en `none`). Dos claves `OR` en el mismo objeto **no componen: la segunda pisa a la primera**, y lo
   * hace **sin fallar** — el buscador desaparece y la lista se ensancha. Por eso cada filtro aporta
   * **una cláusula** al array `AND` y **nadie escribe `where.OR` directamente**.
   *
   * ### Validación: un valor fuera del enum es `400`, NUNCA una lista sin filtrar
   * `status` entraba **crudo** a Prisma (`where.status = status as never`, desviación `D-A5-2`).
   * **Medido el 2026-09-12 contra la app real (`N-A5-1`): `?status=banana` ⇒ `500 INTERNAL`** — un
   * `PrismaClientValidationError` escapando como error interno. No era una inferencia y no era
   * inofensivo: era un defecto vivo. Ahora los dos ejes validan contra **el enum derivado del
   * schema** (⛔ ni una lista escrita a mano) y contestan `400 VALIDATION_ERROR` con `details.field`.
   *
   * ⛔ **El orden NO cambia en esta ficha** (`createdAt desc`): no existe hoy una fecha que signifique
   * «cuándo mandó la INE» — `KycProfile.updatedAt` se mueve con cualquier escritura y `createdAt`
   * nace con la CLABE. Un orden que **parece** una cola sin serlo es peor que uno que obviamente no
   * lo es (§M6-L.5). Llega con `A5-b` (`M-56`, `ineSubmittedAt`), que **no se adelanta aquí**.
   */
  async listUsers(params: {
    q?: string;
    status?: string;
    kycStatus?: string;
    page: number;
    pageSize: number;
    /** §FICHA-CLIENTE (B-1): el operador solo ve cuentas `customer`. */
    customersOnly?: boolean;
  }) {
    const { q, page, pageSize } = params;

    // Cada filtro = UNA cláusula del AND. Nunca `where.OR` a pelo (ver el docstring: candado L-3).
    const and: Prisma.UserWhereInput[] = [];

    // `?status=` — enum `UserStatus` COMPLETO (`active|blocked|deleted`). `deleted` se admite porque
    // es un valor legal del campo y ya viaja en el DTO; negarlo sería una segunda mentira (§M6-L.4).
    // `P-84`/§0-Q: `parseEnumFilter` (no `assertEnumFilter`) porque el `if (params.status)` de `A5`
    // **no cubría el espacio en blanco**: `' '` es truthy ⇒ llegaba al validador ⇒ `400`. Medido por
    // HTTP el 2026-09-13: `GET /admin/users?status=%20` ⇒ **`400`**, cuando §0-Q exige `200` (vacío o
    // espacios ≡ ausente). El censo del contrato daba este endpoint por conforme; lo era **salvo en
    // ese borde**. Aquí se cierra con el mismo helper que los seis ejes nuevos.
    const statusFilter = parseEnumFilter('status', params.status, USER_STATUS_FILTER_VALUES);
    if (statusFilter) {
      and.push({ status: statusFilter });
    }

    // `?q=` — el buscador por email/nombre y (v1.80.9, §M6-U.7) por nombre de usuario. Su `OR` vive DENTRO de su
    // cláusula, no en la raíz. El usuario se guarda canónico ⇒ `contains` sobre `q` en minúsculas basta.
    if (q) {
      and.push({
        OR: [
          { email: { contains: q, mode: 'insensitive' } },
          { name: { contains: q, mode: 'insensitive' } },
          { username: { contains: q.trim().toLowerCase() } },
        ],
      });
    }

    // `?kycStatus=` — enum `KycStatus`. `none` = **sin fila** en `KycProfile` ∪ **fila con `none`**:
    // es la contrapartida EXACTA de la derivación `?? 'none'` de abajo, y lo que hace que la partición
    // del candado `L-2` cuadre (la suma de los cuatro `total` == el `total` sin filtro).
    const value = parseEnumFilter('kycStatus', params.kycStatus, KYC_STATUS_FILTER_VALUES);
    if (value) {
      and.push(
        value === KycStatus.none
          ? { OR: [{ kycProfile: { is: null } }, { kycProfile: { is: { kycStatus: KycStatus.none } } }] }
          : { kycProfile: { is: { kycStatus: value } } },
      );
    }

    // §PROV: las tiendas aliadas viven solo en /admin/suppliers; el panel general de usuarios no las lista (cláusula aparte del AND).
    const where: Prisma.UserWhereInput = { ...(and.length > 0 ? { AND: and } : {}), role: params.customersOnly ? Role.customer : { not: Role.supplier } };

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        // ⭐ LISTA BLANCA, igual que `ADMIN_USER_DETAIL_SELECT` (`R-1`): lo que no está enumerado
        // **ni se lee de la base**. De `KycProfile` sale **el estado y nada más** — ni
        // `rejectionReason` (texto libre sobre un documento de identidad, y PII nueva para el
        // `vault_operator`), ni las keys de la INE, ni la CLABE. §M6-L.1 enumera cada «no».
        select: {
          id: true,
          email: true,
          username: true,
          name: true,
          role: true,
          status: true,
          createdAt: true,
          // 🔒 D2g (§M4-SHIP.19.30.3): `isOwner` = `isOwnerAccount` de la fila (la marca + forma); `deletedAt` solo para eso.
          isOwner: true,
          deletedAt: true,
          kycProfile: { select: { kycStatus: true } },
        },
        skip: (page - 1) * pageSize,
        take: pageSize,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.user.count({ where }),
    ]);

    // v1.80.9 (§M6-U.7): el candado de cada fila de LA PÁGINA, leído del almacén (≤ 100 lecturas, en paralelo).
    const locks = await this.lockedUntilOf(rows);
    const data = rows.map((u, i) => ({
      id: u.id,
      // ⛔ Siempre presente: `null` en el staff sin correo, nunca omitida ni `""`.
      email: u.email,
      username: u.username,
      name: u.name,
      role: u.role,
      status: u.status,
      createdAt: u.createdAt,
      // ⭐ LA MISMA derivación que `UserDTO` (`users.service.ts:88`) y `GET /users/me/kyc` (`:320`):
      // `?? 'none'`. UN hecho, UNA regla, en las TRES superficies. ⛔ Ni `null` ni clave omitida:
      // «no tiene perfil» y «tiene perfil en none» son el mismo hecho para quien lee la cola.
      kycStatus: u.kycProfile?.kycStatus ?? KycStatus.none,
      lockedUntil: locks.values[i],
      // 🔒 D2g (§M4-SHIP.19.30.3): la MISMA derivación que las fichas y `GET /users/me`. El front la usa SOLO para mostrar u
      // ocultar; ⛔ nunca autoriza (autoriza el servidor, `OWNER_ACCOUNT_PROTECTED`).
      isOwner: isOwnerAccount(u),
    }));

    return { data, page, pageSize, total, lockState: locks.state };
  }

  /**
   * v1.80.9 (§M6-U.7, §4.58.5) — «bloqueado por intentos hasta…» de cada cuenta: ISO = ahora + `peekLockMs` del cubo
   * de SU identificador; `null` sin candado. El almacén es la ÚNICA fuente (ni columna ni bitácora).
   * ⭐ v1.80.9.1 (errata D-4 + TD-9, §M6-U.7, `ARCHITECTURE §4.58.9`) — falla en alto:
   *  - solo `LoginAttemptStoreUnavailableError` (Redis degradado, caído o fuera de plazo) ⇒ `state:'unavailable'` y
   *    TODAS `null` (⛔ ni un 500, ni una marca a medias);
   *  - cualquier OTRA excepción (p. ej. `passwordAttemptKeysForUser` sin identificador = CHECK 1 roto, o un error de
   *    programación) ⇒ se propaga: ⛔ no se disfraza de «almacén no disponible»;
   *  - sin `PasswordAttemptsService` ⇒ lanza el error de cableado (SEC-C7-OPT: no hay rama muda).
   */
  private async lockedUntilOf(
    users: { id: string; email: string | null; username: string | null }[],
  ): Promise<{ state: 'ok' | 'unavailable'; values: (string | null)[] }> {
    const attempts = this.requirePasswordAttempts('lockedUntilOf');
    try {
      const now = Date.now();
      const ms = await Promise.all(users.map((u) => attempts.lockMsForUser(u)));
      return { state: 'ok', values: ms.map((m) => (m > 0 ? new Date(now + m).toISOString() : null)) };
    } catch (e) {
      if (!(e instanceof LoginAttemptStoreUnavailableError)) throw e;
      this.logger.warn(`lockedUntil: el almacén de intentos no contestó (${e.message})`);
      return { state: 'unavailable', values: users.map(() => null) };
    }
  }

  /**
   * SEC-C7-OPT / TD-9: el `PasswordAttemptsService` es obligatorio en DI; sin él, se falla en seco con el MISMO texto
   * de cableado en todos los que lo usan (reset y lectura del candado).
   */
  private requirePasswordAttempts(op: string): PasswordAttemptsService {
    const attempts = this.passwordAttempts;
    if (!attempts) {
      throw new Error(`AdminService.${op}: PasswordAttemptsService is not wired (AdminModule must import AuthModule)`);
    }
    return attempts;
  }

  /**
   * Ficha 360° (compras, bóveda, buylist, disputas, KYC). API_CONTRACT §M6.
   *
   * PII cifrada en reposo: la CLABE y el RFC se descifran y se devuelven SIEMPRE
   * ENMASCARADOS (nunca en claro), incluso para `super_admin`. La CLABE en claro solo
   * se obtiene por el endpoint dedicado `reveal-clabe` (money-out + auditado) al pagar SPEI.
   *
   * SEC-A4: segregación de funciones. El `vault_operator` es un rol de menor confianza
   * (opera M1/M4/M5 hasta verificación; sin finanzas/config). NO debe ver PII bancaria/
   * fiscal/identidad. Se le entrega una proyección REDUCIDA: CLABE enmascarada; RFC e INE
   * keys omitidos; billingProfile omitido. El `super_admin` ve CLABE/RFC enmascarados +
   * INE keys (para servir la imagen por presigned GET) + billingProfile con RFC enmascarado.
   */
  async getUser(id: string, role?: Role) {
    // ⭐⭐ `R-1` — **`select`, NO `include`.** Lo que no está enumerado aquí **no se lee de la base**:
    // ni `passwordHash`, ni `tokenVersion`, ni `googleId`, ni `clabeHmac`, ni `legalName`, ni la
    // columna que el schema gane mañana. *Un filtro en memoria protege de lo que su autor recordó;
    // un `select` protege de lo que todavía no existe.*
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: ADMIN_USER_DETAIL_SELECT,
    });
    if (!user) throw BusinessException.notFound();
    // v1.80.9 (§M6-U.7): «bloqueado por intentos hasta…», leído del ALMACÉN (única fuente). ⭐ v1.80.9.1 (A-1): la
    // ficha gana `lockState` con la MISMA regla que el listado (misma función) — `'unavailable'` ⇒ `lockedUntil: null`;
    // ⛔ la ficha no falla por el almacén (sí por una invariante rota, TD-9).
    const lock = await this.lockedUntilOf([user]);
    const lockedUntil = lock.values[0];
    const lockState = lock.state;

    // Las relaciones ya vienen acotadas por el `select`, y cada una pasa además por SU proyector
    // (los del encabezado de este fichero). ⛔ Ni un SPREAD DE RESTO en esta función.
    const comunes = {
      // v1.67.1 (F2-2, D-CTA-8, contrato §M6): LA MISMA proyección que `/users/me/addresses` —
      // `AddressDTO` completa, con `recipientName`. Prohibida una segunda copia de la lista blanca.
      addresses: user.addresses.map(toAddressDTO),
      orders: user.orders.map(toAdminUserOrderRef),
      sellRequests: user.sellRequests.map(toAdminUserSellRequestRef),
      disputes: user.disputes.map(toAdminUserDisputeRef),
      // Conforma la bóveda al contrato §M6 `AdminUserOwnedItemRef` (v1.8-ronda-c / BE-10):
      // { inventoryItemId, folio, card, productType, finish, ownershipStatus, referenceValue }.
      ownedItems: await this.ownedItemRefs(user.ownedItems),
    };
    // La CLABE vive CIFRADA en reposo: se descifra SOLO para enmascararla, y sale `****1234` también
    // para el `super_admin`. En claro únicamente por `GET /admin/buylist/:id/reveal-clabe`.
    // ⭐ Robustez PII (deuda M11): un campo que NO descifra (clave rotada / fila corrupta) DEGRADA su
    // casilla (enmascarado a `undefined` + `piiUnavailable: true` en su DTO) en vez de tumbar la ficha
    // entera con un 500. `piiUnavailable` es ADITIVO y SOLO viaja en el estado degradado, así que el
    // candado de conjunto de claves (R-1) sigue verde en el camino feliz.
    const clabe = this.pii.tryDecryptOptional(user.kycProfile?.clabeEnc);
    const clabeMasked = maskClabe(clabe.value);

    if (role === Role.super_admin) {
      const kycRfc = this.pii.tryDecryptOptional(user.kycProfile?.rfcEnc);
      const billingRfc = this.pii.tryDecryptOptional(user.billingProfile?.rfcEnc);
      return {
        ...toAdminUserHeaderSuper(user),
        lockedUntil,
        lockState,
        ...comunes,
        // ⭐ v1.69 (P-78, §M6-K.3): SOLO aquí. El operador no recibe la clave (ni vacía): un perfil
        // de movimientos POR PERSONA no es de su rol.
        recentShipmentRecipients: user.shipmentRequests.map(toAdminShipmentRecipientRef),
        kycProfile: user.kycProfile
          ? {
              ...toAdminKycDetailDTO(user.kycProfile, {
                clabeMasked,
                rfcMasked: maskRfc(kycRfc.value),
              }),
              ...(clabe.unavailable || kycRfc.unavailable ? { piiUnavailable: true } : {}),
            }
          : null,
        billingProfile: user.billingProfile
          ? {
              ...toAdminBillingDTO(user.billingProfile, maskRfc(billingRfc.value)),
              ...(billingRfc.unavailable ? { piiUnavailable: true } : {}),
            }
          : null,
      };
    }

    // Proyección reducida para `vault_operator` (y cualquier rol no `super_admin`), SEC-A4.
    return {
      ...toAdminUserHeader(user),
      lockedUntil,
      lockState,
      ...comunes,
      kycProfile: user.kycProfile
        ? {
            ...toAdminKycOperatorDTO(user.kycProfile, clabeMasked),
            // El operador solo ve la CLABE: su degradación es la única que puede marcarse aquí.
            ...(clabe.unavailable ? { piiUnavailable: true } : {}),
          }
        : null,
      // SIEMPRE `null`, nunca «omitido»: el front pinta «sin acceso», no «sin datos» (§11).
      billingProfile: null,
    };
  }

  /**
   * BE-10 (v1.8-ronda-c): conforma la bóveda resumen de la ficha 360° admin al contrato
   * `AdminUserOwnedItemRef`, enriqueciendo cada item con `productType`, `finish` y `referenceValue`
   * (la MISMA valuación que el HoldingDTO del cliente). Los items sin referencia quedan con
   * `referenceValue.status="pending"` (no se excluyen: es una vista 360°, no un total de portafolio).
   *
   * 💰 v1.116.4⟨ids⟩ (`IDS-PAT`, D-IDS-R): el valor sale de la puerta única (`valuePieces`, UNA llamada), la misma que «Mi
   * bóveda»: la ficha 360° y lo que ve el cliente cuadran también para las versiones y las promos (D-IDS-S). Antes leía su propio
   * lote de `PriceReference` con su propio desempate; los acabados exhibidos (`displayFinishes`) salen ahora de
   * `getPricedRawFinishesBatch`, el mismo lote que usa «Mi bóveda» para la misma carta.
   */
  private async ownedItemRefs(
    items: (PatrimonyPiece & {
      folio: string;
      ownershipStatus: Prisma.InventoryItemGetPayload<object>['ownershipStatus'];
      card: Prisma.CardGetPayload<{ include: { set: true } }>;
    })[],
  ) {
    if (items.length === 0) return [];
    const pricedByCard = await this.pricing.getPricedRawFinishesBatch(items.map((i) => i.cardId));
    const values = await this.patrimonyGate().valuePieces(items);
    return items.map((item) => ({
      inventoryItemId: item.id,
      folio: item.folio,
      card: toCardDTO(item.card, pricedByCard.get(item.cardId)),
      productType: item.productType,
      finish: item.finish,
      ownershipStatus: item.ownershipStatus,
      referenceValue: values.get(item.id) ?? ({ status: 'pending' } as PriceInfo),
    }));
  }

  /**
   * v2.1.9 (R1 — pentester, Media) — **proyectado**.
   *
   * Devolvía la entidad `KycProfile` COMPLETA: `rfcEnc`, `clabeEnc`, `ineFrontKey`, `ineBackKey` y —
   * lo más grave— **`clabeHmac`**, el *blind index* determinista de la CLABE. Ese HMAC está diseñado
   * para **no salir jamás del servidor**: es lo que permite comparar CLABEs sin descifrarlas, así que
   * publicarlo entrega un oráculo de igualdad («¿estas dos cuentas comparten CLABE?») y un valor
   * pre-computable contra un diccionario de CLABEs si la clave HMAC se filtrara.
   *
   * La decisión ya existía y esta ruta la ignoraba: la ruta hermana `getUser` (mismo `super_admin`)
   * borra a propósito `clabeEnc`/`rfcEnc`/`clabeHmac` y reduce el INE a un booleano `ineOnFile`. Aquí
   * se aplica **esa misma** proyección — no una inventada — vía `ADMIN_KYC_SELECT` + `toAdminKycDTO`.
   *
   * El `select` es lista BLANCA a nivel de BD: la PII cifrada **ni siquiera se lee**, así que una
   * columna sensible futura tampoco se auto-publica (la clase, no sólo el caso).
   */
  async updateUserKyc(
    id: string,
    kycStatus: string,
    capPerRequestCents?: number,
    capPerMonthCents?: number,
    actorUserId?: string,
    rejectionReason?: string,
  ) {
    // ⭐⭐ v1.69 (P-78, §M6-K.4, BK-2) — **EL MOTIVO ES OBLIGATORIO SI Y SOLO SI SE RECHAZA.**
    //
    // Las dos mitades de la regla, y ninguna sobra:
    //  · rechazar SIN motivo ⇒ `422 KYC_REJECTION_REASON_REQUIRED`. El motivo LE LLEGA AL CLIENTE
    //    (`GET /users/me/kyc`): sin él ve «rechazada» y no sabe qué corregir — un rechazo que no se
    //    puede corregir es un callejón, no un rechazo.
    //  · mandar motivo SIN rechazar ⇒ `422 VALIDATION_ERROR`. ⛔ **No se ignora en silencio**: un
    //    motivo aceptado y descartado es un motivo que el cliente NUNCA verá y que el admin CREE
    //    haber mandado. Un 422 cuesta un reintento; el silencio cuesta la confianza del cliente.
    //
    // Rango **3–500 tras `trim()`**: el MISMO exacto que `SellRequestItem.rejectionReason` (M-22,
    // `schema.prisma`). El mismo concepto no estrena una segunda talla.
    const isRejection = kycStatus === 'rejected';
    const trimmedReason = typeof rejectionReason === 'string' ? rejectionReason.trim() : undefined;
    if (isRejection) {
      if (trimmedReason === undefined || trimmedReason.length === 0) {
        throw BusinessException.validation(
          'KYC_REJECTION_REASON_REQUIRED',
          'rejectionReason is required when rejecting a KYC profile',
          { field: 'rejectionReason' },
        );
      }
      if (trimmedReason.length < 3 || trimmedReason.length > 500) {
        throw BusinessException.validation(
          'VALIDATION_ERROR',
          'rejectionReason must be 3 to 500 characters after trim',
          { field: 'rejectionReason', min: 3, max: 500 },
        );
      }
    } else if (rejectionReason !== undefined) {
      throw BusinessException.validation(
        'VALIDATION_ERROR',
        'rejectionReason is only accepted when kycStatus is "rejected"',
        { field: 'rejectionReason' },
      );
    }

    const now = new Date();
    // Lo que se ESCRIBE en cada rama (§M6-K.4), y por qué cada `null` es deliberado:
    //  · `rejectionReason`: el trimmed al rechazar; **`null` en cualquier otro estado** — §M6-K.7
    //    prohíbe el residual («no se deja `null` residual de un rechazo anterior»), y limpiarlo EN
    //    LA COLUMNA es más fuerte que esconderlo en la proyección: el cliente lo lee por otra ruta.
    //  · `verifiedAt`: se sella al verificar y **se anula al rechazar** (dejó de estar verificado).
    //  · `verifiedBy`: ⭐ **ahora solo se escribe al VERIFICAR.** Antes se escribía en CUALQUIER
    //    `PATCH` (incluido un rechazo), así que «quién verificó» acababa nombrando a quien RECHAZÓ.
    //    Con `reviewedBy` existiendo, mantener eso sería conservar la única lectura falsa que la
    //    columna admite. ⛔ No se anula al rechazar: el contrato solo manda anular `verifiedAt`.
    //  · `reviewedAt`/`reviewedBy`: se sellan en TODA decisión (verificar, rechazar y deshacer a
    //    `none`) — son «cuándo/quién DECIDIÓ», y deshacer también es decidir.
    const decision = {
      kycStatus: kycStatus as never,
      capPerRequestCentsOverride: capPerRequestCents,
      capPerMonthCentsOverride: capPerMonthCents,
      rejectionReason: isRejection ? trimmedReason : null,
      reviewedAt: now,
      reviewedBy: actorUserId ?? null,
      ...(kycStatus === 'verified' ? { verifiedBy: actorUserId, verifiedAt: now } : {}),
      ...(isRejection ? { verifiedAt: null } : {}),
      // ⭐⭐ v1.74 (§R.4.a, criterio 205) — **EL CICLO DEL AVISO SE REINICIA AQUÍ, mitad 2 de 2.**
      // La decisión que pasa a `verified` o a `none` **deshace el rechazo** ⇒ lo que el aviso
      // afirmaba **dejó de ser verdad** ⇒ el sello se limpia y un rechazo futuro vuelve a avisar.
      // ⛔ **Un segundo rechazo consecutivo NO lo limpia**: dos rechazos sin resubida ⇒ **UN** correo
      // (y el portal muestra el motivo NUEVO, que el `upsert` ya sobrescribe). La mitad 1 vive en
      // `users.service.ts`, en el MISMO bloque que ya limpia `rejectionReason`/`reviewedAt`/
      // `reviewedBy` — ⛔ no se escribe un tercer sitio.
      ...(isRejection ? {} : { kycRejectionNoticeSentAt: null }),
    };
    const row = await this.prisma.kycProfile.upsert({
      select: ADMIN_KYC_SELECT,
      where: { userId: id },
      create: { userId: id, ...decision },
      update: decision,
    });
    // ⭐ `AV-1` (§R.3) — POST-COMMIT y best-effort. ⛔ El sello se reclama FUERA del `upsert`: dentro
    // ataría la decisión de un operador al estado de un proveedor de correo.
    if (isRejection) await this.notifyKycRejected(id, trimmedReason as string);
    return toAdminKycDTO(row);
  }

  /**
   * ⭐⭐ **`AV-1` — `D-AVISO-2` en su caso más delicado: el ÚNICO de los once SIN guarda de motor.**
   *
   * `updateUserKyc` hace `upsert` y **no mira el estado actual**, así que rechazar N veces seguidas
   * escribe N decisiones válidas. Hoy eso es inofensivo **por el motivo equivocado** —porque no se
   * manda nada—; en cuanto existe el correo son **N correos en un minuto**, y quien los reciba no va
   * a pensar «qué sistema tan comunicativo».
   *
   * ```
   * UPDATE KycProfile SET kycRejectionNoticeSentAt = now()
   *   WHERE userId = :id AND kycRejectionNoticeSentAt IS NULL
   *      count === 1 ⇒ se manda        count === 0 ⇒ ⛔ NO se manda
   * ```
   * **Destinatario:** `User.email` del `:id` (§R.5), resuelto **por id**. ⛔ Nunca una cuenta
   * anonimizada (§R.5.a): ya no es de nadie.
   * **Best-effort:** todo va dentro del `try` —incluida la lectura del usuario—, porque una consulta
   * sin red en el camino de un `PATCH` convierte un hipo de la BD en un `500` sobre una decisión que
   * **ya está escrita**.
   */
  private async notifyKycRejected(userId: string, reason: string): Promise<void> {
    try {
      if (!this.mail) {
        this.logger.warn(`kyc rejection mail skipped for ${userId}: MAIL_PORT unavailable`);
        return;
      }
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, email: true, locale: true, anonymizedAt: true },
      });
      if (!user?.email || user.anonymizedAt) {
        this.logger.warn(`kyc rejection mail skipped for ${userId}: no recipient email`);
        return;
      }
      const sealed = await this.prisma.kycProfile.updateMany({
        where: { userId, kycRejectionNoticeSentAt: null },
        data: { kycRejectionNoticeSentAt: new Date() },
      });
      // ⚠️ `count === 0` ⇒ **ya se avisó de este ciclo**: el cliente no ha resubido nada, así que el
      // segundo rechazo NO produce un segundo correo (criterio 205(a)). El motivo nuevo sí le llega:
      // lo lee en el portal, que siempre tiene el dato — esa es la red de seguridad del mecanismo.
      if (sealed.count !== 1) return;
      const msg = kycRejectedTemplate({ reason }, user.name ?? '', user.locale);
      await this.mail.send({ ...msg, to: user.email });
    } catch (e) {
      this.logger.error(
        `kyc rejection mail failed for ${userId}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  /**
   * ⭐⭐ **v1.69 (P-78, BK-1 · API_CONTRACT §M6-K.2 · ARCHITECTURE §3.4.c/§4.49) —
   * los dos enlaces de `GET /admin/users/:id/kyc/ine-links`. `super_admin` ÚNICAMENTE.**
   *
   * Es la **primera vez que una imagen de identidad sale de este servidor**, así que esto se escribe
   * para que `seguridad` lo revise leyéndolo: cada candado, con su motivo, en su sitio.
   *
   * ### La secuencia es NORMATIVA y este orden no es casual (§M6-K.2.4)
   * ```
   * 1. guard de rol         → 403 si no es super_admin   (decorador, ANTES de tocar la BD)
   * 2. cargar KycProfile    → 404 / 422 INE_NOT_ON_FILE          ← aquí
   * 3. firmar las dos URLs  ← operación LOCAL: no toca R2, no lee el objeto, no deja rastro ← aquí
   * 4. await audit.log(...) ← si LANZA: 500 AUDIT_WRITE_FAILED   ← en el CONTROLLER
   * 5. responder con las URLs                                     ← en el CONTROLLER
   * ```
   * **Firmar ANTES de auditar** porque firmar **no es el acto auditable** —es local y sin efecto—,
   * así que auditar primero registraría miradas que quizá no ocurran. Lo que hace **cerrado** el
   * fallo es que el `await audit.log` está **en el camino de la respuesta**: si la fila no entra, el
   * cuerpo no sale, y una URL prefirmada que nadie recibió no es una fuga.
   *
   * ⚠️ **Los pasos 4 y 5 viven en `AdminUsersController.ineLinks`, y NO por descuido:** es la MISMA
   * forma que el precedente vivo de revelado de PII (`admin-buylist.controller.ts`,
   * `buylist.reveal_clabe`), y esta clase no inyecta `AuditService`. **La consecuencia hay que
   * decirla:** quien llame a este método desde otro sitio **no audita**. Por eso el método se llama
   * `ineLinksUnaudited` — el nombre es el candado que queda cuando el comentario se deja de leer.
   *
   * ### Lo que NO sale, y es la mitad que sostiene la promesa del dueño
   * ⛔ Las *object keys* (`ineFrontKey`/`ineBackKey`) **no viajan** — el servidor las resuelve desde
   * `:id`. ⛔ Tampoco viajan en la fila de bitácora (ver el controller). ⛔ Y no se emiten en ningún
   * listado ni en la ficha: un enlace que viaja «por si acaso» acaba en un log, en un historial de
   * navegador y en una captura de pantalla.
   *
   * **Un solo endpoint para los DOS documentos** y es deliberado: una revisión necesita frente *y*
   * reverso (el reverso lleva CURP y vigencia). Dos endpoints darían **dos filas por un acto** y la
   * bitácora dejaría de contestar *«¿cuántas veces se miró esta identidad?»*.
   */
  async ineLinksUnaudited(targetUserId: string): Promise<{
    links: {
      userId: string;
      front: { url: string; expiresAt: string };
      back: { url: string; expiresAt: string };
      expiresInSeconds: number;
    };
    ttl: IneViewUrlTtl;
  }> {
    // (2) — `select` de DOS columnas: ni siquiera se leen la CLABE cifrada ni el blind index.
    const kyc = await this.prisma.kycProfile.findUnique({
      where: { userId: targetUserId },
      select: { ineFrontKey: true, ineBackKey: true },
    });

    // `404` SOLO si el usuario no existe (paridad exacta con `AuditService.listForUser`). Sin perfil
    // de KYC el usuario puede existir perfectamente ⇒ eso es `422`, no `404`. La consulta extra se
    // hace únicamente en esa rama: con perfil, el `User` existe por la FK.
    if (!kyc) {
      const user = await this.prisma.user.findUnique({
        where: { id: targetUserId },
        select: { id: true },
      });
      if (!user) throw BusinessException.notFound();
    }

    const frontKey = kyc?.ineFrontKey ?? null;
    const backKey = kyc?.ineBackKey ?? null;
    if (!frontKey || !backKey) {
      // ⚠️ `422` y no `404`: el recurso *usuario* EXISTE y la respuesta es accionable («pídeselo»),
      // no «te equivocaste de URL». `details` dice CUÁL de las dos falta, que es lo que el revisor
      // va a tener que pedirle al cliente. ⛔ Los `details` NO llevan las keys.
      throw BusinessException.validation('INE_NOT_ON_FILE', 'No complete INE on file for this user', {
        frontOnFile: Boolean(frontKey),
        backOnFile: Boolean(backKey),
      });
    }

    // (3) Firmar: local, sin red, sin efecto. 120 s por defecto, techo duro de 300 (§M6-K.2.1).
    // ⭐ v1.70 (C10(c)): **UNA sola resolución del dial por petición**, usada en los TRES sitios —
    // la firma de las dos URLs, el `expiresInSeconds` del cuerpo y el `after` de la bitácora (que lo
    // recibe por `ttl`, sin volver a leer el env). Dos lecturas del mismo dial en la misma petición
    // serían dos fuentes para un hecho, y una mentiría el día del despliegue que lo cambie.
    const ttl = this.uploads.resolveIneViewUrlTtl();
    const expiresInSeconds = ttl.seconds;
    const [frontUrl, backUrl] = await Promise.all([
      this.uploads.presignGet(frontKey, expiresInSeconds),
      this.uploads.presignGet(backKey, expiresInSeconds),
    ]);
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000).toISOString();

    return {
      links: {
        userId: targetUserId,
        front: { url: frontUrl, expiresAt },
        back: { url: backUrl, expiresAt },
        expiresInSeconds,
      },
      ttl,
    };
  }

  /**
   * v2.1.7 (auditoría de la regla «ningún endpoint devuelve una entidad Prisma») — **proyectado**.
   *
   * Devolvía la fila `User` COMPLETA, o sea **`passwordHash`** (y `tokenVersion`, `googleId`,
   * `anonymizedAt`…) en el cuerpo de la respuesta. Es `super_admin` y el hash es un bcrypt, así que no
   * es una fuga explotable de inmediato — pero un hash de credencial no tiene ninguna razón para
   * viajar en una respuesta de «cambiar estado», y es exactamente el fallo que la norma predice:
   * cuando la respuesta ES la entidad, cada columna nueva del schema se auto-publica.
   *
   * La proyección NO se inventa: es la MISMA que ya usa `listUsers` (el endpoint hermano), así que el
   * consumidor recibe la forma que ya conoce.
   */
  /** §CELULAR: valida (422 PHONE_INVALID) y escribe el celular normalizado; 404 si no existe. Devuelve máscaras para auditar. */
  async updateUserPhone(
    id: string,
    raw: unknown,
    /** I-2: se ejecuta DENTRO de la transacción del cambio; si lanza, el celular no cambia. */
    auditInTx?: (tx: Prisma.TransactionClient, r: { phone: string; phoneMasked: string; previousMasked: string | null }) => Promise<void>,
  ) {
    const phone = assertValidPhone(raw);
    const prev = await this.prisma.user.findUnique({ where: { id }, select: { phone: true, anonymizedAt: true } });
    if (!prev) throw BusinessException.notFound();
    // SC-3: una cuenta anonimizada ya no es de nadie; no se le escribe un celular.
    if (prev.anonymizedAt) throw BusinessException.validation('USER_DELETED', 'Cannot edit an anonymized account');
    const res = { phone, phoneMasked: maskPhone(phone), previousMasked: prev.phone ? maskPhone(prev.phone) : null };
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { phone } });
      if (auditInTx) await auditInTx(tx, res);
    });
    return res;
  }

  /** §NOMBRE-APELLIDO (NA-10): corrige nombre y apellidos de un cliente (§2). Nombre derivado y auditoría antes/después en UNA tx. */
  async updateUserName(
    id: string,
    body: { firstName?: unknown; lastName?: unknown; name?: unknown },
    auditInTx?: (
      tx: Prisma.TransactionClient,
      r: { name: string; firstName: string; lastName: string; previous: string | null; previousFirstName: string | null; previousLastName: string | null },
    ) => Promise<void>,
  ) {
    if (body.name !== undefined) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'Use firstName and lastName', { field: 'name', reason: 'use_first_last' });
    }
    const prev = await this.prisma.user.findUnique({
      where: { id },
      select: { name: true, firstName: true, lastName: true, email: true, username: true, anonymizedAt: true },
    });
    if (!prev) throw BusinessException.notFound();
    const nm = assertFirstLastName(body.firstName, body.lastName, { account: prev });
    if (prev.anonymizedAt) throw BusinessException.validation('USER_DELETED', 'Cannot edit an anonymized account');
    const res = {
      name: nm.name,
      firstName: nm.firstName,
      lastName: nm.lastName,
      previous: prev.name ?? null,
      previousFirstName: prev.firstName,
      previousLastName: prev.lastName,
    };
    await this.prisma.$transaction(async (tx) => {
      // Un nombre tecleado por el dueño es un nombre dicho, no fabricado: `nameSource='user'`.
      await tx.user.update({ where: { id }, data: { name: nm.name, firstName: nm.firstName, lastName: nm.lastName, nameSource: NameSource.user } });
      if (auditInTx) await auditInTx(tx, res);
    });
    return res;
  }

  async updateUserStatus(id: string, status: 'active' | 'blocked') {
    // 🔒 D2g (§19.30.2 (2), C-21 (b)): la cuenta MARCADA como del dueño no se bloquea ni se reactiva por aquí — ⛔ ni por él
    // mismo (un dueño bloqueado deja el sistema sin destinatario). La guarda va en el `where` de la escritura (`isOwner: false`,
    // `where` único extendido): no hay lectura previa que una carrera pueda saltar. Sin fila que cumpla ⇒ se distingue «no
    // existe» (`404`) de «es la del dueño» (`403 OWNER_ACCOUNT_PROTECTED`).
    let u;
    try {
      u = await this.prisma.user.update({
        where: { id, isOwner: false },
        data: { status },
        // v1.80.9 (§M6-U.6): + `username`; `email` anulable.
        select: { id: true, email: true, username: true, name: true, role: true, status: true, createdAt: true },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2025') throw e;
      const exists = await this.prisma.user.findUnique({ where: { id }, select: { id: true } });
      if (!exists) throw BusinessException.notFound();
      throw BusinessException.forbidden('OWNER_ACCOUNT_PROTECTED', "This is the owner's account: it can't be changed from another account");
    }
    // §19.30.3: `AdminUserSummaryDTO` + `isOwner`. Por construcción es `false`: la escritura exigió `isOwner = false`.
    return { ...u, isOwner: false };
  }

  /**
   * 🔒 D2g (§19.30.2 (3)) — quién es el destino de un acto sobre una cuenta (para AG-22 y la bitácora del rechazo). Solo `id`,
   * `name`, `role` e `isOwner` (la marca CRUDA: la protección de la cuenta del dueño se decide por la marca, falla cerrado).
   */
  async staffTargetOf(id: string): Promise<{ userId: string; name: string; role: Role; isOwner: boolean } | null> {
    const u = await this.prisma.user.findUnique({ where: { id }, select: { id: true, name: true, role: true, isOwner: true } });
    return u ? { userId: u.id, name: u.name, role: u.role, isOwner: u.isOwner } : null;
  }

  /**
   * Reset de contraseña por admin (M6, super_admin) — SIN correo transaccional. ARCHITECTURE §4.7bis.
   * Genera una contraseña temporal de alta entropía, la hashea con argon2 (como /auth/register) y la
   * persiste. Revoca sesiones vivas (tokenVersion++) y fuerza cambio en el próximo login.
   *
   * SEGURIDAD: la contraseña temporal se devuelve UNA vez y NUNCA se persiste en claro ni se
   * loguea/audita (el AuditLog solo guarda action + actor + target).
   */
  async resetPassword(
    id: string,
    actorUserId?: string,
  ): Promise<{ userId: string; tempPassword: string; mustChangePassword: boolean }> {
    // SEC-C7-OPT: se comprueba ANTES de escribir nada. Sin servicio no hay reset «a medias» (hash
    // nuevo persistido, candado puesto, contraseña temporal nunca devuelta): se falla en seco.
    const attempts = this.requirePasswordAttempts('resetPassword');
    const user = await this.prisma.user.findUnique({
      where: { id },
      // v1.80.9 (§M6-U.6): + `username`, para que `clearForUser` limpie el cubo de SU identificador.
      // 🔒 D2g (§19.30.2 (2)): + `isOwner` — la cuenta del dueño no se restablece desde OTRA cuenta.
      select: { id: true, status: true, email: true, username: true, isOwner: true },
    });
    if (!user) throw BusinessException.notFound();
    if (user.isOwner === true && actorUserId !== id) {
      // El dueño se restablece por «olvidé mi contraseña» o con `prisma/reset-admin-password.ts`.
      throw BusinessException.forbidden('OWNER_ACCOUNT_PROTECTED', "This is the owner's account: it can't be changed from another account");
    }
    if (user.status === 'deleted') {
      throw BusinessException.validation('USER_DELETED', 'Cannot reset a deleted account');
    }
    // Alta entropía: 18 bytes → 24 chars base64url. No corresponde a ningún patrón adivinable.
    const tempPassword = randomBytes(18).toString('base64url');
    const passwordHash = await argon2.hash(tempPassword);
    // 🔒 v1.117.2 (API_CONTRACT §CTA.13): la escritura de la credencial, bajo el candado de la cuenta (en serie con los enlaces
    // del correo, `set-password`, etc.).
    // PT-CTA-9/R4 (2026-11-04): «existe» y «no está borrada» se leyeron FUERA (y argon2 va entre medias); la escritura los
    // vuelve a exigir en su `where`. Sin fila ⇒ se relee DENTRO para dar el código del motivo: no existe (`404`), borrada
    // (`422 USER_DELETED`, como la comprobación de arriba) o la del dueño (`403`).
    await withAccountGate(this.prisma, id, async (tx) => {
      try {
        await tx.user.update({
          // 🔒 D2g: la protección también en el `where` de la escritura (`where` único extendido).
          where: { id, status: { not: UserStatus.deleted }, ...(actorUserId === id ? {} : { isOwner: false }) },
          data: {
            passwordHash,
            mustChangePassword: true,
            // Revoca refresh/access vigentes (el guard y /auth/refresh rechazan la versión previa).
            tokenVersion: { increment: 1 },
          },
        });
      } catch (e: unknown) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2025') throw e;
        const now = await tx.user.findUnique({ where: { id }, select: { status: true } });
        if (!now) throw BusinessException.notFound();
        if (now.status === UserStatus.deleted) throw BusinessException.validation('USER_DELETED', 'Cannot reset a deleted account');
        throw BusinessException.forbidden('OWNER_ACCOUNT_PROTECTED', "This is the owner's account: it can't be changed from another account");
      }
    });
    // v1.80 (C7): es la vía para que el dueño desbloquee a un operador (contrato §M6).
    await attempts.clearForUser(user);
    return { userId: id, tempPassword, mustChangePassword: true };
  }

  /**
   * Purga las imágenes de INE del object storage y **devuelve las keys que NO se pudieron borrar**.
   *
   * ⭐⭐ **v1.70 (`C20` / `SEC-PII-7`) — EL BORRADO DE CUENTA DEJA DE DECLARAR UNA PURGA QUE NO
   * OCURRIÓ.** Antes, un `deleteObject` que lanzaba se registraba en el log **y el flujo seguía**:
   * la columna `ineFrontKey` se ponía a `null` igual, así que la imagen quedaba en el bucket **sin
   * ninguna fila que la referenciara** ⇒ **invisible para la purga de retención** (`BL-42` c2) y con
   * la cuenta marcada como anonimizada. *El sistema afirmaba «PII purgada» sobre un objeto vivo.*
   *
   * Ahora el fallo **viaja**: el llamador decide, y en el soft-delete la key **se conserva** para que
   * la retención pueda volver a intentarlo. Un puntero a PII es feo; **PII sin puntero es peor**:
   * nadie la puede borrar nunca.
   */
  private async purgeIne(
    kyc: { id: string; ineFrontKey: string | null; ineBackKey: string | null } | null,
  ): Promise<{ failedKeys: string[] }> {
    const failedKeys: string[] = [];
    if (!kyc) return { failedKeys };
    for (const key of [kyc.ineFrontKey, kyc.ineBackKey]) {
      if (key) {
        try {
          await this.uploads.deleteObject(key);
        } catch (e) {
          this.logger.error(`user.delete: fallo al purgar INE ${key}: ${String(e)}`);
          failedKeys.push(key);
        }
      }
    }
    return { failedKeys };
  }

  /**
   * Borrado híbrido hard/soft (M6, super_admin). ARCHITECTURE §4.7bis, API_CONTRACT §M6.
   * "Tiene transacciones" = ≥1 fila en Order/SellRequest/ShipmentRequest/Dispute/InventoryItem(owner).
   *  - falso → HARD delete (cascada + purga INE).
   *  - verdadero → SOFT delete (status=deleted, anonimiza PII, conserva filas económicas, revoca login).
   * 409 CANNOT_DELETE_SELF si el actor es el propio usuario. Idempotente sobre cuentas ya soft-deleted.
   */
  async deleteUser(
    id: string,
    actorUserId: string,
    opts: { forfeitStoreCredit?: boolean } = {},
  ): Promise<{ userId: string; mode: 'hard' | 'soft' }> {
    if (id === actorUserId) {
      throw new BusinessException('CANNOT_DELETE_SELF', 409, 'A super_admin cannot delete itself');
    }
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { kycProfile: true },
    });
    if (!user) throw BusinessException.notFound();
    // 🔒 D2g (§19.30.2 (2), C-21 (b)): primero `CANNOT_DELETE_SELF` (arriba, sin cambio); luego la cuenta del dueño ⇒ `403`.
    if (user.isOwner === true) {
      throw BusinessException.forbidden('OWNER_ACCOUNT_PROTECTED', "This is the owner's account: it can't be changed from another account");
    }

    // Idempotente: re-DELETE sobre una cuenta ya soft-deleted es no-op.
    if (user.status === 'deleted') {
      return { userId: id, mode: 'soft' };
    }

    // §CREDITO-TIENDA §7: con saldo o apartado no se da de baja (salvo renuncia explícita del saldo). Se mira ANTES de
    // purgar la INE (irreversible) y se vuelve a mirar, con la cuenta candada, dentro de la tx.
    const forfeit = opts.forfeitStoreCredit === true;
    const creditAccounts = (await this.prisma.storeCreditAccount?.count?.({ where: { userId: id } })) ?? 0;
    await this.assertNoPendingCreditRequests(this.prisma, id, creditAccounts);
    if (creditAccounts > 0) this.creditService().assertClosable(await this.creditService().getBalance(id), forfeit);

    const [orders, sellRequests, shipments, disputes, ownedItems] = await Promise.all([
      this.prisma.order.count({ where: { userId: id } }),
      this.prisma.sellRequest.count({ where: { userId: id } }),
      this.prisma.shipmentRequest.count({ where: { userId: id } }),
      this.prisma.dispute.count({ where: { userId: id } }),
      this.prisma.inventoryItem.count({ where: { ownerUserId: id } }),
    ]);
    // Con movimientos en el libro de crédito la baja es siempre suave (§CREDITO-TIENDA §7).
    const hasTransactions = orders + sellRequests + shipments + disputes + ownedItems + creditAccounts > 0;

    // La imagen de INE se purga en AMBOS modos (dato de máxima sensibilidad).
    const purga = await this.purgeIne(user.kycProfile);

    if (!hasTransactions) {
      // ⭐ `C20` — **el HARD delete no puede continuar con objetos vivos.** La cascada borra la fila
      // `KycProfile` **con sus keys dentro**: si el objeto sigue en el bucket, su ÚNICO puntero
      // desaparece y la imagen queda fuera del alcance de toda purga, para siempre. Se aborta con un
      // `500` de código estable: el `super_admin` reintenta cuando el storage responda.
      if (purga.failedKeys.length > 0) {
        throw BusinessException.internal(
          'INE_PURGE_FAILED',
          'The account was NOT deleted: its INE images could not be purged from storage, and ' +
            'deleting the row would leave them unreachable. Retry when object storage responds.',
        );
      }
      // HARD delete: cascada borra KycProfile/BillingProfile/Address/PortfolioSnapshot (y, rev v1.87⟨wishlist⟩, la lista de
      // deseos con sus avisos y correos). D-WSH-5: `SealedRestockSubscription.userId` es `SetNull` y CONSERVA el correo ⇒ las
      // suscripciones de la cuenta y de su correo se borran antes (si el `delete` fallara después, quedan borradas: es PII, se acepta).
      await this.prisma.sealedRestockSubscription.deleteMany({ where: restockSubscriptionsOf(id, user.email) });
      await this.prisma.user.delete({ where: { id } });
      return { userId: id, mode: 'hard' };
    }

    // SOFT delete: conserva filas económicas; anonimiza PII y revoca login.
    if (!this.users) throw new Error('UsersService no disponible: el borrado suave anonimiza la CLABE por `eraseClabe`');
    await this.prisma.$transaction(async (tx) => {
      // SC-2: contra `pay-credit` (que toma `User FOR SHARE`) y releyendo con el candado: un abono que acaba de caer puede haber
      // creado la cuenta de crédito. `NO KEY` no choca con las FK que insertan los movimientos.
      if (tx.$queryRaw) await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR NO KEY UPDATE`;
      const accountsNow = (await tx.storeCreditAccount?.count?.({ where: { userId: id } })) ?? creditAccounts;
      await this.assertNoPendingCreditRequests(tx, id, accountsNow);
      if (accountsNow > 0) {
        await this.creditService().closeForDeletion(tx, { userId: id, actorUserId, forfeit });
      }
      if (user.kycProfile) {
        // 🔒 v1.80.7 (`C-CLABE-1`): la CLABE la anula su módulo dueño (solo nulos, sin `clabeUpdatedAt`, sin `AV-16`).
        await this.users!.eraseClabe(tx, id);
        await tx.kycProfile.update({
          where: { userId: id },
          data: {
            rfcEnc: null,
            legalName: null,
            // ⭐ `C20` — las keys se anulan **solo si el objeto SE BORRÓ**. Con el borrado fallido, el
            // puntero se CONSERVA: es lo único que permite que la purga de retención lo reintente.
            // (`anonymizedAt` sí se sella: el resto de la PII sí se anonimizó.)
            ...(purga.failedKeys.includes(user.kycProfile.ineFrontKey ?? '') ? {} : { ineFrontKey: null }),
            ...(purga.failedKeys.includes(user.kycProfile.ineBackKey ?? '') ? {} : { ineBackKey: null }),
          },
        });
      }
      // BillingProfile y Address contienen PII no económica → se eliminan (los snapshots
      // económicos viven en Order.billingSnapshot / SellRequest.clabeSnapshotEnc, no aquí).
      await tx.billingProfile.deleteMany({ where: { userId: id } });
      await tx.address.deleteMany({ where: { userId: id } });
      await tx.portfolioSnapshot.deleteMany({ where: { userId: id } });
      // ⭐ v1.80.12.2 (API_CONTRACT §M4-SHIP.19.22.1, SKX-SEC-1): los VALORES intermedios de las correcciones de dirección
      // de SUS envíos — retiros (`ShipmentRequest.userId`) Y envíos directos (nacen con `userId: null`; su dueño es
      // `order.userId`). Se borran (no se redactan): quién y cuándo siguen en la bitácora, que no lleva valores.
      // ⛔ `ShipmentRequest.addressSnapshot` y `Order.shippingAddressSnapshot` se conservan (registro económico).
      await tx.shipmentAddressRevision.deleteMany({
        where: { shipmentRequest: { OR: [{ userId: id }, { order: { userId: id } }] } },
      });
      // 💰 rev BSD-1 (BSD-B27): las guías de ENTRADA de sus solicitudes de venta nacen con `userId` NULO (CHECK
      // `shipment_kind_link`) ⇒ el borrado de arriba no las alcanza: su domicilio y sus revisiones se vacían aquí (un cuerpo, de B-2).
      await scrubInboundShipmentPii(tx, id);
      // rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH.5 «Borrado de la cuenta», 817; D-WSH-5): la lista de deseos (los avisos caen en
      // cascada), sus correos, y las suscripciones «avísame» de la cuenta Y de su correo PREVIO (el correo real se anonimiza
      // abajo; sin esto seguiría recibiendo avisos de reposición).
      await tx.wishlistItem.deleteMany({ where: { userId: id } });
      await tx.wishlistMail.deleteMany({ where: { userId: id } });
      await tx.sealedRestockSubscription.deleteMany({ where: restockSubscriptionsOf(id, user.email) });
      // §FICHA-CLIENTE (contrato §1b): el TEXTO de las notas internas del equipo sobre esta cuenta es PII ⇒ se vacía (también el de las
      // ya borradas lógicamente); las filas quedan (quién/cuándo, sin texto). Misma transacción que la anonimización.
      await tx.customerNote.updateMany({ where: { userId: id }, data: { body: '' } });
      await tx.user.update({
        where: { id },
        data: {
          status: 'deleted',
          deletedAt: new Date(),
          anonymizedAt: new Date(),
          email: `deleted+${randomUUID()}@anon.invalid`,
          // ⭐ v1.80.9 (§M6-U.1): con el correo anonimizado, el usuario se anula (CHECK `user_login_identity_xor`) y el
          // aviso de panel también (CHECK `user_lock_notice_no_email`: solo cuentas sin correo lo llevan).
          username: null,
          lockNoticeAt: null,
          name: 'Usuario eliminado',
          // §NOMBRE-APELLIDO: nombre y apellidos reales son PII ⇒ se anulan con la anonimización.
          firstName: null,
          lastName: null,
          phone: null,
          avatarUrl: null,
          googleId: null,
          passwordHash: null,
          mustChangePassword: false,
          tokenVersion: { increment: 1 },
        },
      });
    });
    return { userId: id, mode: 'soft' };
  }

  /** SC-2 — una solicitud de venta en crédito por pagar impide la baja (la renuncia de saldo no la cubre). */
  private async assertNoPendingCreditRequests(db: Prisma.TransactionClient, userId: string, creditAccounts: number): Promise<void> {
    const pendingSellRequests = await db.sellRequest.count({ where: { userId, payoutMethod: 'store_credit', paidAt: null, closedAt: null } });
    if (!pendingSellRequests) return;
    const balance = creditAccounts > 0 ? await this.creditService().getBalance(userId, db) : { balanceCents: 0, reservedCents: 0 };
    throw BusinessException.conflict('STORE_CREDIT_BALANCE_PRESENT', 'The account has a sell request waiting to be paid in store credit', {
      balanceCents: balance.balanceCents,
      reservedCents: balance.reservedCents,
      pendingSellRequests,
    });
  }

  private creditService(): StoreCreditService {
    if (!this.storeCredit) throw new Error('StoreCreditService no disponible: no se puede dar de baja una cuenta con crédito');
    return this.storeCredit;
  }

  // ---------------- M7 Finance ----------------

  /**
   * P&L: ingresos + envío − costo de lo vendido − comisiones Stripe = ganancia.
   *
   * ⭐⭐ **v1.64-iva-inclusive (§4.44.j, criterio 191) — TODO INGRESO PASA POR `netRevenueCents`.**
   * `incomeCents += o.subtotalCents` era correcto mientras el subtotal fuera SIEMPRE neto. El día que
   * una fila pueda llevar el IVA dentro (deploy 2), esa línea **no revienta: MIENTE**, contando el
   * impuesto que se le debe al SAT como ingreso propio. El neteo se decide **por fila y desde columnas
   * persistidas** (`subtotalCents`/`ivaCents`/`priceConvention`), ⛔ jamás desde el dial vivo: por eso
   * mover el dial no mueve ni un centavo de un periodo ya cerrado (criterio 190, candado `IVA-5` ⭐⭐).
   * **En el DEPLOY 1 esto es bit a bit lo de hoy**, porque toda fila es `IVA_EXCLUSIVE`.
   *
   * ⭐ **v1.64 — `D-IVA-5` (§9): el sumando de envío que FALTABA, y el contrato lo manda desde v1.21.**
   * `shippingRevenueCents = Σ ShipmentRequest.shippingFeeCents + Σ Order.shippingFeeCents`. El segundo
   * sumando **no existía en este método**, y el dinero se perdía ENTERO (no a medias): el
   * `ShipmentRequest` de fulfillment de un pedido `direct_ship` lleva `shippingFeeCents = 0` **a
   * propósito** (para no contar dos veces) y `Order.subtotalCents` **excluye** el envío (columna
   * aparte) ⇒ **el ingreso de envío de TODO pedido de invitado no lo contaba nadie**, mientras su
   * COSTO sí se capturaba. El P&L **subestimaba** la ganancia. Pre-existente: **no lo causa D54**; se
   * cierra aquí porque vive en este mismo bucle y arreglar el neteo sin arreglarlo dejaría el reporte
   * mal por la otra vía (`ARCHITECTURE §9 · D-IVA-5`: *«va con el helper desde el primer commit»*).
   * ⚠️ **Esta cifra del reporte SÍ cambia con este pase, y debe cambiar**: hoy falta un sumando.
   */
  async pnl(from?: string, to?: string, estimate?: { orders: number; cents: number }) {
    // 💰 §AN fase B (API_CONTRACT §15.8, ARCHITECTURE §4.64.4): el cuerpo vive en `pnl-core.ts` (`pnlBuckets`), partido en
    // cubos para la analítica de ventas. M7 = UN cubo con el MISMO `range()` de hoy (`{gte, lte}`, D-AN-2 sin cambio,
    // criterio 613). La paridad bit a bit la fija AN-B-13 (`sales-analytics-pnl-parity.e2e-spec.ts`, instantánea tomada
    // antes del refactor). 💰 Desde la fusión con #78 el cubo trae además las cuatro filas del buylist (§BSD.16, B-4) al final
    // del objeto: la instantánea de AN-B-13 se re-tomó con el `pnl()` de #78 (sin partir) — sigue siendo «antes = después».
    const buckets = await pnlBuckets(this.prisma, range(from, to), () => 'all', estimate);
    return buckets.get('all') ?? zeroPnl();
  }

  /**
   * ⭐ v1.95⟨pnl-finanzas⟩ (§M10-IVA.8-bis (C)) — lo que devuelve `GET /admin/finance/pnl` (`super_admin`): los campos
   * PLANOS de `pnl()` SIN cambio (ni el CSV, que sigue leyendo `pnl()` plano) MÁS el objeto `statement` derivado por
   * construcción. El bloque `iva` del `statement` viene de `ivaReport(from, to)` — la MISMA fuente que `GET
   * /admin/finance/iva` para el MISMO rango (garantiza `statement.iva.ivaCollectedCents == /finance/iva`), no una
   * segunda cuenta. ⛔ `statement` es solo-JSON: no toca `exportCsv`.
   */
  async pnlReport(from?: string, to?: string, kind?: PeriodKind) {
    // §D9 8.1 (I2): cuánto del gasto de Stripe es ESTIMADO (0 ⇒ sin marca). Aditivo, junto a los componentes.
    const est = { orders: 0, cents: 0 };
    const [p, iva, cardShow] = await Promise.all([this.pnl(from, to, est), this.ivaReport(from, to), cardShowFinance(this.prisma, range(from, to))]);
    // §D9 spec §5: desde cuándo la comisión va DENTRO del precio = el primer pedido `FEE_INCLUDED` (toda la historia, no el periodo); null si aún no hay.
    const first = await this.prisma.order.aggregate({ where: { feeConvention: 'FEE_INCLUDED' }, _min: { createdAt: true } });
    const statement = buildStatement(p, iva);
    return {
      ...p,
      ...(await storeCreditPnl(this.prisma, range(from, to))),
      stripeFeeEstimatedOrders: est.orders,
      stripeFeeEstimatedCents: est.cents,
      feeIncludedSince: first._min.createdAt ? first._min.createdAt.toISOString() : null,
      statement,
      ...(await this.pnlComparison(from, to, kind, statement)),
      // §CARDSHOW-BOLETOS E4 §1: aparte y siempre presentes. `profitCents` y `statement` siguen siendo solo tienda.
      cardShow: cardShow.line,
      withCardShow: { contributionCents: p.profitCents + cardShow.line.resultCents },
    };
  }

  /**
   * §REPORTES-CEO F2a — comparación del P&L contra el MISMO tramo del periodo anterior (API_CONTRACT_REPORTES §2 «forma exacta»).
   * Solo con `from` y `to` en `YYYY-MM-DD`; sin ellos (histórico) o con ISO ⇒ las cuatro claves `null`. El tramo anterior es una
   * SEGUNDA lectura del mismo `pnl()`/`ivaReport()` con su rango: ninguna fórmula nueva. CSV y dashboard no pasan por aquí.
   */
  private async pnlComparison(from: string | undefined, to: string | undefined, kind: PeriodKind | undefined, cur: PnlStatement) {
    if (!from || !to || !isYmd(from) || !isYmd(to)) return { period: null, previousPeriod: null, previous: null, comparison: null };
    const pr = previousRange(kind, from, to);
    // `range()` no acepta años < 2020 (contrato §2): un tramo anterior que los toca se lee desde 2020-01-01 (no hay datos antes) y,
    // si cae entero antes, es un P&L vacío (`basis:'none'`). `previousPeriod` conserva las fechas reales.
    const FLOOR = '2020-01-01';
    const entirelyBefore = pr.to < FLOOR;
    const qFrom = pr.from < FLOOR ? FLOOR : pr.from;
    const [p2, iva2, firstDay] = await Promise.all([
      entirelyBefore ? Promise.resolve(zeroPnl()) : this.pnl(qFrom, pr.to),
      entirelyBefore ? Promise.resolve({ ivaCollectedCents: 0, ivaRefundedCents: 0, ivaNetCents: 0 }) : this.ivaReport(qFrom, pr.to),
      firstDataDay(this.prisma),
    ]);
    const prev = buildStatement(p2, iva2);
    const basis = comparisonBasis(firstDay, pr);
    const d = (c: number, p: number) => deltaOf(c, p);
    return {
      period: { from, to, kind: pr.kind, days: daysBetween(from, to) + 1, timezone: 'America/Mexico_City' as const, toDate: isToDate(pr.kind, from, to) },
      previousPeriod: { from: pr.from, to: pr.to, clamped: pr.clamped },
      previous: { ...p2, statement: prev },
      comparison: {
        basis: basis.basis,
        dataSince: basis.dataSince,
        figures: {
          salesCents: d(cur.salesCents, prev.salesCents),
          returnsAndRefundsCents: d(cur.returnsAndRefunds.totalCents, prev.returnsAndRefunds.totalCents),
          netRevenueCents: d(cur.netRevenueCents, prev.netRevenueCents),
          cogsCents: d(cur.costOfSales.cogsCents, prev.costOfSales.cogsCents),
          stripeFeesCents: d(cur.costOfSales.stripeFeesCents, prev.costOfSales.stripeFeesCents),
          shippingCostCents: d(cur.costOfSales.shippingCostCents, prev.costOfSales.shippingCostCents),
          grossMarginCents: d(cur.grossMarginCents, prev.grossMarginCents),
          netResultCents: d(cur.netResultCents, prev.netResultCents),
        },
      },
    };
  }

  /** §BOVEDA-COBRADA-SIN-PIEZAS: pedidos liquidados con ≥1 línea sin asignar (la invariante; misma consulta que la reparación). */
  private async vaultOrdersWithUnassignedCount(): Promise<number | null> {
    try {
      return distinctOrders(await findUnassignedLines(this.prisma)).length;
    } catch (e) {
      this.logger.error(`dashboard: no se pudo contar los pedidos con piezas sin asignar (${(e as Error).message}).`);
      return null; // ⛔ nunca un 0 que diga «todo bien» cuando la consulta falló (BC-6)
    }
  }

  /**
   * ⭐ v1.80…v1.80.3 (§M4-SHIP.11, .17.5) — `workQueue.toPrepare` (+ `toReplace`, `toReplaceOverdue`, `stuckRefunds`,
   * el MISMO cuerpo que `GET /admin/shipments/picking-list/summary`), y SOLO para `super_admin`: `manualRefunds`
   * (la cubeta SPEI) y `operatorRefunds` (24 h / 30 d de filas con `requestedByRole='vault_operator'`). Para
   * `vault_operator` las dos van `null`.
   */
  private async workQueueAdditions(role: Role) {
    if (!this.prep) return {};
    const isSuperAdmin = role === Role.super_admin;
    const now = new Date();
    const summary = await this.prep.summary(role, now);
    const toPrepare = { ship: summary.ship, vault: summary.vault, toReplace: summary.toReplace, toReplaceOverdue: summary.toReplaceOverdue, stuckRefunds: summary.stuckRefunds };
    // 💰 D2f (§19.13): `shipping` para los dos roles (el operador recibe `lowBalance`, ⛔ nunca la cifra).
    const shipping = this.dashboardShipping ? await this.dashboardShipping.shipping() : null;
    // 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): `refundReviews` — `null` para `vault_operator` (como `manualRefunds`).
    // 💰 D2f (§19.29.9): `spendControl` — `null` para `vault_operator` (GAS-1: la tarjeta no existe).
    if (!isSuperAdmin) return { toPrepare, manualRefunds: null, operatorRefunds: null, refundReviews: null, shipping, spendControl: null };
    const opWhere = { requestedByRole: Role.vault_operator, status: { not: 'failed' as const } };
    const [manualRefunds, last24h, last30d, reviews] = await Promise.all([
      this.manualRefunds ? this.manualRefunds.pendingSummary() : Promise.resolve(null),
      this.prisma.paymentRefund.aggregate({ where: { ...opWhere, createdAt: { gte: new Date(now.getTime() - 24 * 3600 * 1000) } }, _count: { _all: true }, _sum: { amountCents: true } }),
      this.prisma.paymentRefund.aggregate({ where: { ...opWhere, createdAt: { gte: new Date(now.getTime() - 30 * 24 * 3600 * 1000) } }, _sum: { amountCents: true } }),
      this.prisma.order.aggregate({ where: REFUND_REVIEW_PENDING_WHERE, _count: { _all: true }, _min: { refundedAt: true } }),
    ]);
    return {
      toPrepare,
      manualRefunds,
      refundReviews: { pending: reviews._count._all, oldestRefundedAt: reviews._min.refundedAt ? reviews._min.refundedAt.toISOString() : null },
      operatorRefunds: { last24hCount: last24h._count._all, last24hCents: last24h._sum.amountCents ?? 0, last30dCents: last30d._sum.amountCents ?? 0 },
      shipping,
      spendControl: this.dashboardShipping ? await this.dashboardShipping.spendControl(now) : null,
    };
  }

  /**
   * v1.28 (P-24, §4.26f / API_CONTRACT §M7, ADITIVO) — el valor del inventario gana
   * `breakdown { raw, sealed, graded }` (cada bucket `{ atReferenceCents, atCostCents,
   * pieceCount, pendingPriceCount }`). Los campos top-level = Σ del breakdown (invariante del
   * contrato; el `inventoryValueCents` del dashboard sigue siendo espejo del top-level).
   *
   * Valuación por pieza (money-safe: sin precio ⇒ EXCLUIDA del total y contada en
   * `pendingPriceCount` — nunca un 0 inventado):
   *  - raw/graded → referencia vigente del `(cardId, productType, gradeKey, finish)` del item
   *    (graded típicamente el override de MERCADO manual por grado, §M2 P-20);
   *  - sealed → **SOLO `sealedMarketRef`** (`sealed:tcg:<productId>` del mapeo M-23; norma §4.26f).
   *    ⛔ v1.70 (P-83, API_CONTRACT §M2-SK **SK-2**): se RETIRA el fallback al gradeKey legacy
   *    `'sealed'`. Esa llave es de COLA, no de PRECIO: no identifica al producto (un ETB y un blíster
   *    anclados a la misma `Card` comparten fila), así que sumarla valuaba una caja con el precio de
   *    otra. Sin clave de mercado (o sin referencia bajo ella) ⇒ `pendingPriceCount`, igual que la
   *    graduada sin identidad de slab. Efecto declarado: el total baja y el contador de pendientes sube.
   * Rendimiento: referencias en UN lote (`getReferencesBatch`, cierra la deuda N+1 anotada en
   * ese método), no una query por pieza.
   */
  /**
   * §REPORTES-A (RA-7): el MISMO predicado y la MISMA valuación de `inventoryValue()`, pieza por pieza, para que `inventory/aging`
   * sume lo que suma `inventory-value`. `referenceCents` = `null` ⇒ sin precio (cuenta a `pendingPriceCount`, jamás un 0 inventado).
   */
  async valuedInventoryItems() {
    const items = await this.prisma.inventoryItem.findMany({
      where: { ownerType: 'platform', status: { in: ['in_stock', 'listed', 'reserved'] } },
      select: {
        cardId: true,
        productType: true,
        finish: true,
        rawCondition: true,
        gradingCompany: true,
        gradeValue: true,
        acquisitionCostCents: true,
        // v1.116⟨ids⟩ (531): la versión de la pieza (valor por versión).
        id: true,
        language: true,
        cardProductId: true,
        tcgplayerProductId: true,
        createdAt: true,
      },
    });
    // v1.80.1 (SK-5) / 💰 v1.116.4⟨ids⟩ (`IDS-PAT`, D-IDS-R): el valor de cada pieza por la puerta única, UNA llamada. Sellado:
    // SOLO su mercado con el gate del dial (SK-2: `'sealed'` jamás se pide); graduada sin slab, promo/Deck Exclusive (D-IDS-S) y
    // versión sin mercado: `pending` ⇒ caen abajo a `pendingPriceCount`, que es la verdad.
    const values = await this.patrimonyGate().valuePieces(items);
    return items.map((item) => {
      const v = values.get(item.id);
      return { ...item, referenceCents: v?.status === 'priced' ? (v.referenceMxnCents ?? null) : null };
    });
  }

  async inventoryValue() {
    const items = await this.valuedInventoryItems();

    const emptyBucket = () => ({
      atReferenceCents: 0,
      atCostCents: 0,
      pieceCount: 0,
      pendingPriceCount: 0,
    });
    const breakdown = { raw: emptyBucket(), sealed: emptyBucket(), graded: emptyBucket() };
    // §REPORTES-TABLERO-2 §6: la ganancia si se vende resta SOLO el costo de las piezas con precio.
    let pricedCostCents = 0;
    let pricedPieces = 0;
    items.forEach((item) => {
      const bucket = breakdown[item.productType];
      bucket.pieceCount += 1;
      bucket.atCostCents += item.acquisitionCostCents ?? 0;
      // `pending` ⇒ suma a `pendingPriceCount`, jamás a `atReferenceCents`. ⛔ Sin `?? 'sealed'`.
      const cents = item.referenceCents;
      if (cents != null) {
        bucket.atReferenceCents += cents;
        pricedCostCents += item.acquisitionCostCents ?? 0;
        pricedPieces += 1;
      } else bucket.pendingPriceCount += 1;
    });

    // Top-level = Σ del breakdown (shape previo intacto; el breakdown es ADITIVO).
    const buckets = [breakdown.raw, breakdown.sealed, breakdown.graded];
    const atReferenceCents = buckets.reduce((s, b) => s + b.atReferenceCents, 0);
    const atCostCents = buckets.reduce((s, b) => s + b.atCostCents, 0);
    return {
      atReferenceCents,
      atCostCents,
      pendingPriceCount: buckets.reduce((s, b) => s + b.pendingPriceCount, 0),
      // §REPORTES-A §4 (aditivo, del servidor): `potentialCents = referencia − costo` (el que ve el front; no se calcula en pantalla).
      potentialCents: pricedPieces > 0 ? atReferenceCents - pricedCostCents : null,
      breakdown,
    };
  }

  async custodyValue() {
    const items = await this.prisma.inventoryItem.findMany({
      where: { ownerType: 'customer' },
    });
    // v1.80.1 (API_CONTRACT §M2-SK **SK-5**, MONEY) / 💰 v1.116.4⟨ids⟩ (`IDS-PAT`, D-IDS-R) — VALOR DE CUSTODIA por la puerta
    // única, la misma que «Mi bóveda»: el pasivo con el cliente cuadra con lo que él ve, pieza por pieza. `pending` (sin slab,
    // sellado sin mapeo, promo/Deck Exclusive, versión sin mercado) ⇒ NO suma (SK-5). UNA llamada (antes, una lectura por pieza).
    const values = await this.patrimonyGate().valuePieces(items);
    let totalCustodyValueCents = 0;
    for (const v of values.values()) {
      if (v.status === 'priced' && v.referenceMxnCents != null) totalCustodyValueCents += v.referenceMxnCents;
    }
    return { totalCustodyValueCents };
  }

  /** `GET /admin/finance/iva`: los totales son del NEGOCIO entero (tienda + Card Show, §CARDSHOW-BOLETOS E4 §3); `byOrder`, solo tienda. */
  async ivaReport(from?: string, to?: string) {
    return (await this.ivaData(from, to)).report;
  }

  /** El informe y, para la descarga, los renglones del Card Show (misma lectura: la suma cuadra con `cardShow`). */
  private async ivaData(from?: string, to?: string) {
    const settledAt = range(from, to);
    const orders = await this.prisma.order.findMany({
      where: { status: { in: ['settled', 'refunded', 'chargeback'] }, ...(settledAt ? { settledAt } : {}) },
      select: { id: true, ivaCents: true, settledAt: true, status: true },
      // Orden TOTAL: sin él, dos lecturas devuelven los mismos pedidos en otro orden (el CSV de IVA sale de aquí).
      orderBy: [{ settledAt: 'asc' }, { id: 'asc' }],
    });
    const storeCollectedCents = orders
      .filter((o) => o.status === 'settled')
      .reduce((s, o) => s + o.ivaCents, 0);
    // ⭐ `R-1` — enumerado, no por resto. Aquí el spread era inofensivo (el `select` de arriba ya
    // acota a cuatro columnas), pero la REGLA es la que vale: en este fichero **no se proyecta por
    // sustracción**, ni siquiera donde hoy no duele. Si mañana alguien ensancha ese `select`, el
    // informe de IVA no se lleva la columna nueva de regalo.
    const byOrder = orders.map((o) => ({
      orderId: o.id,
      ivaCents: o.ivaCents,
      settledAt: o.settledAt,
      status: o.status,
    }));
    // ⭐ v1.80 (§M4-SHIP): el IVA que iba DENTRO de lo devuelto (libro por `submittedAt`, SPEI `paid` por `paidAt`).
    const [store, cardShow] = await Promise.all([refundsInPeriod(this.prisma, settledAt), cardShowFinance(this.prisma, settledAt)]);
    const ivaCollectedCents = storeCollectedCents + cardShow.iva.ivaCollectedCents;
    const ivaRefundedCents = store.ivaRefundedCents + cardShow.iva.ivaRefundedCents;
    const report = { ivaCollectedCents, ivaRefundedCents, ivaNetCents: ivaCollectedCents - ivaRefundedCents, cardShow: cardShow.iva, byOrder };
    return { report, cardShowRows: cardShow.ivaRows };
  }

  async exportCsv(report: string, from?: string, to?: string): Promise<string> {
    if (report === 'pnl') {
      const p = await this.pnl(from, to);
      // §M10-IVA.8: el CSV gana `shippingCostMissingCount` **en el mismo orden que el objeto** — un
      // CSV cuyo orden de columnas no es el del DTO es dos contratos para una cifra.
      return (
        'report,incomeCents,shippingRevenueCents,cogsCents,stripeFeesCents,shippingCostCents,' +
        'shippingCostMissingCount,shippingAdjustmentsCents,shippingInsuranceCents,' +
        'refundsCents,refundedFeesCents,compensationsCents,profitCents,' +
        // 💰 §BSD.16: los cuatro del buylist, al final y en el orden del objeto.
        'buylistShippingFeeRetainedCents,buylistGuideCostCents,buylistGuideMarginCents,buylistGuideCostMissingCount\n' +
        `pnl,${p.incomeCents},${p.shippingRevenueCents},${p.cogsCents},${p.stripeFeesCents},` +
        `${p.shippingCostCents},${p.shippingCostMissingCount},${p.shippingAdjustmentsCents},${p.shippingInsuranceCents},` +
        `${p.refundsCents},${p.refundedFeesCents},${p.compensationsCents},${p.profitCents},` +
        `${p.buylistShippingFeeRetainedCents},${p.buylistGuideCostCents},${p.buylistGuideMarginCents},${p.buylistGuideCostMissingCount}\n`
      );
    }
    if (report === 'iva') {
      const { report: iva, cardShowRows } = await this.ivaData(from, to);
      // §CARDSHOW-BOLETOS E4 §3: los renglones del Card Show van al final, mismas 3 columnas. Sin ellos, el archivo de siempre.
      const rows = [
        ...iva.byOrder.map((o) => `${o.orderId},${o.ivaCents},${o.status}`),
        ...cardShowRows.map((r) => `${r.ref},${r.ivaCents},${r.status}`),
      ].join('\n');
      return `orderId,ivaCents,status\n${rows}\n`;
    }
    // inventory — v1.28 (P-24): columnas espejo del breakdown, ADITIVAS AL FINAL de la cabecera
    // (contrato §M7: `raw_… , sealed_… , graded_…`); las tres primeras columnas no cambian.
    const inv = await this.inventoryValue();
    const bucketCols = (b: {
      atReferenceCents: number;
      atCostCents: number;
      pieceCount: number;
      pendingPriceCount: number;
    }) => `${b.atReferenceCents},${b.atCostCents},${b.pieceCount},${b.pendingPriceCount}`;
    const bucketHeader = (p: string) =>
      `${p}_atReferenceCents,${p}_atCostCents,${p}_pieceCount,${p}_pendingPriceCount`;
    const header = `atReferenceCents,atCostCents,pendingPriceCount,${bucketHeader('raw')},${bucketHeader('sealed')},${bucketHeader('graded')}`;
    const row = `${inv.atReferenceCents},${inv.atCostCents},${inv.pendingPriceCount},${bucketCols(inv.breakdown.raw)},${bucketCols(inv.breakdown.sealed)},${bucketCols(inv.breakdown.graded)}`;
    return `${header}\n${row}\n`;
  }

  // ---------------- M9 Reports ----------------

  /**
   * Fix correctness #3: TODAS las métricas del periodo respetan el rango de fechas por
   * su fecha de realización: usuarios por alta, ventas por `settledAt`, buylist por
   * `paidAt`, retiros entregados por `deliveredAt`.
   */
  async launchMetrics(from?: string, to?: string) {
    const r = range(from, to);
    const [users, salesSettled, buylistPaid, withdrawalsNoDispute] = await Promise.all([
      this.prisma.user.count({ where: { role: 'customer', ...(r ? { createdAt: r } : {}) } }),
      this.prisma.order.count({ where: { status: 'settled', ...(r ? { settledAt: r } : {}) } }),
      this.prisma.sellRequest.count({ where: { status: 'pagada', ...(r ? { paidAt: r } : {}) } }),
      this.prisma.shipmentRequest.count({
        where: { ...OUTBOUND_ONLY, status: 'entregado', ...(r ? { deliveredAt: r } : {}) },
      }),
    ]);
    // Metas N/X/Y/Z: solo se fijan cuando el humano las define. Mientras no haya
    // ninguna meta, `goals` es `null` (el objeto completo), no un objeto de nulos.
    const goalsRaw: { N: number | null; X: number | null; Y: number | null; Z: number | null } = {
      N: null,
      X: null,
      Y: null,
      Z: null,
    };
    const hasAnyGoal = Object.values(goalsRaw).some((v) => v !== null);
    return {
      users,
      salesSettled,
      buylistPaid,
      withdrawalsNoDispute,
      goals: hasAnyGoal ? goalsRaw : null,
    };
  }

  // ---------------- Dashboard (8 tarjetas) ----------------

  /** Rango del periodo del dashboard: from/to explícitos o el mes calendario en curso (UTC). */
  /**
   * v2.0 (P-48, §4.36.7c / PROJECT §N.8, criterio 95) — **INSTRUMENTACIÓN DE LA CURVA**:
   * `GET /admin/reports/pricing-brackets`. Agrega las operaciones **CONSUMADAS** por eje × bracket
   * para responder «¿qué tan rápido rota cada bracket y con qué margen?» — el dato que falta para
   * calibrar la curva con realidad en vez de con corazonadas.
   *
   * El `bracket` es una ESCALA FIJA e independiente de la curva A PROPÓSITO: si se derivara de los
   * puntos vigentes, la serie histórica dejaría de ser comparable cada vez que el dueño moviera la
   * curva — que es justo lo que se quiere medir. La fila `bracket: null` son las operaciones SIN
   * mercado (override/bounty sin referencia).
   *
   * v2.0 RECOLECTA; NO CALIBRA. El ajuste automático está fuera de alcance (§N.10): el dueño mueve
   * los puntos a mano con este dato en la pantalla.
   *
   * VENTA = `OrderItem` de órdenes **liquidadas** (`Order.status='settled'`): una orden con el pago
   * sin confirmar no es una venta consumada y contaminaría la rotación. COMPRA = `SellRequestItem`
   * de solicitudes **pagadas**, excluyendo los ítems `rechazada` del cherry-pick (BL-1: un ítem
   * rechazado no se compró ni se pagó). El monto pagado se lee de `approvedPriceCents ?? quoted`,
   * porque un ajuste del admin NO reescribe basis/bracket (la serie mide la DECISIÓN de la curva).
   */
  async pricingBrackets(from?: string, to?: string, axis?: 'sale' | 'buy') {
    const r = range(from, to);
    const emptyByBasis = () => ({ market: 0, floor: 0, override: 0, bounty: 0, pending: 0 });
    type Row = {
      bracket: MarketBracket | null;
      operations: number;
      unitsSold?: number;
      unitsBought?: number;
      grossMxnCents?: number;
      paidMxnCents?: number;
      marketMxnCents: number;
      byBasis: ReturnType<typeof emptyByBasis>;
    };

    const out: { from?: string; to?: string; sale?: Row[]; buy?: Row[] } = {
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    };

    if (axis !== 'buy') {
      const rows = await this.prisma.orderItem.findMany({
        where: { order: { status: 'settled', ...(r ? { settledAt: r } : {}) } },
        select: { marketBracket: true, priceBasis: true, marketMxnCents: true, unitPriceCents: true, unitDiscountCents: true },
      });
      const acc = new Map<string, Row>();
      for (const it of rows) {
        const key = it.marketBracket ?? 'null';
        const row =
          acc.get(key) ??
          ({ bracket: it.marketBracket, operations: 0, unitsSold: 0, grossMxnCents: 0, marketMxnCents: 0, byBasis: emptyByBasis() } as Row);
        row.operations += 1;
        row.unitsSold = (row.unitsSold ?? 0) + 1;
        // 💰 v1.110.1 (§DSC.0 I-3, único lector del original): la curva fija el EXHIBIDO ⇒ se calibra con el precio antes
        // del código (`unitPriceCents` es lo cobrado). El descuento se mide aparte, en el reporte de §DSC.7.
        row.grossMxnCents = (row.grossMxnCents ?? 0) + it.unitPriceCents + (it.unitDiscountCents ?? 0);
        row.marketMxnCents += it.marketMxnCents ?? 0;
        if (it.priceBasis) row.byBasis[it.priceBasis] += 1;
        acc.set(key, row);
      }
      out.sale = [...acc.values()];
    }

    if (axis !== 'sale') {
      const rows = await this.prisma.sellRequestItem.findMany({
        where: {
          itemStatus: { not: 'rechazada' },
          sellRequest: { status: 'pagada', ...(r ? { paidAt: r } : {}) },
          // v1.51 (M-46, §4.39c **SITIO 6**) — una línea que NO compramos no es una operación de
          // compra. Con el cherry-pick al ofertar (§P.2), una solicitud pagada puede llevar líneas
          // `skip` que nunca costaron un peso; contarlas como operaciones contaminaría la
          // instrumentación de §N.8 (infla el conteo y hunde el precio medio del bracket).
          // `null` = línea PREVIA al ciclo (todas las de hoy) ⇒ **sigue contando**, que es correcto:
          // antes de M-46 no había forma de no comprar una línea aprobada.
          // ⚠️ Se escribe con un `OR` EXPLÍCITO y no con `{ not: 'skip' }`: sobre una columna
          // NULLABLE, el trato que un `not` le da al `NULL` es una sutileza del ORM, y aquí la
          // diferencia es **borrar de la serie histórica TODAS las líneas previas al ciclo** —o sea,
          // el 100% de los datos que existen hoy. Un predicado de instrumentación no puede depender
          // de recordar esa regla.
          OR: [{ offerDecision: null }, { offerDecision: { not: 'skip' } }],
        },
        select: {
          marketBracket: true,
          priceBasis: true,
          marketMxnCents: true,
          quotedPriceCents: true,
          approvedPriceCents: true,
        },
      });
      const acc = new Map<string, Row>();
      for (const it of rows) {
        const key = it.marketBracket ?? 'null';
        const row =
          acc.get(key) ??
          ({ bracket: it.marketBracket, operations: 0, unitsBought: 0, paidMxnCents: 0, marketMxnCents: 0, byBasis: emptyByBasis() } as Row);
        row.operations += 1;
        row.unitsBought = (row.unitsBought ?? 0) + 1;
        row.paidMxnCents = (row.paidMxnCents ?? 0) + (it.approvedPriceCents ?? it.quotedPriceCents ?? 0);
        row.marketMxnCents += it.marketMxnCents ?? 0;
        if (it.priceBasis) row.byBasis[it.priceBasis] += 1;
        acc.set(key, row);
      }
      out.buy = [...acc.values()];
    }

    return out;
  }

  /**
   * §REPORTES-CEO F1 — el periodo del dashboard. Sin `from/to` = el MES CALENDARIO en curso **en México** (antes UTC).
   * Devuelve `{from,to}` listos para `range()` (que entiende `YYYY-MM-DD` MX semiabierto y el ISO de siempre).
   */
  private resolvePeriod(from?: string, to?: string): { from: string; to: string } {
    if (from || to) return { from: from || new Date(0).toISOString(), to: to || new Date().toISOString() };
    const today = todayMx(new Date());
    const first = `${today.slice(0, 7)}-01`;
    const [y, m] = first.split('-').map(Number);
    return { from: first, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
  }

  /**
   * Dashboard (8 tarjetas). Fix correctness #3: las tarjetas "del periodo"
   * (profit/sales/buylist) respetan un rango real de fechas. Si no se pasa `from/to`,
   * el periodo por defecto es el MES CALENDARIO en curso (UTC). Las tarjetas de backlog
   * (workQueue/dataHealth) y los snapshots (inventoryValue/custodyValue) y el acumulado
   * de launchProgress NO son periódicos por diseño.
   */
  async dashboard(role: Role, from?: string, to?: string) {
    const isSuperAdmin = role === Role.super_admin;
    const periodArgs = this.resolvePeriod(from, to);
    const period = range(periodArgs.from, periodArgs.to);

    const [salesCount, settledOfPeriod, shipmentsQueue, buylistQueue, disputesQueue, pendingPrices, buylistPeriodAgg, buylistPeriodCount, lastSync, lastFx, users, salesSettled, buylistPaid, withdrawals] =
      await Promise.all([
        this.prisma.order.count({ where: { status: 'settled', settledAt: period } }),
        // ⭐⭐ §M10-IVA.7 — **YA NO ES UN `_sum`.** `netAmountCents` sale de `netRevenueCents(o)`, que
        // es **por fila y depende de su convención**, así que no se puede agregar en SQL sin meter la
        // decisión de negocio dentro de una expresión de Prisma. Se traen las **seis columnas** que
        // alimentan la tarjeta y se suma en memoria, con el **mismo helper** que el P&L ⇒ `IVA-10(b)`
        // (`salesPeriod.netAmountCents == pnl.incomeCents`) es cierto **por construcción**, no por
        // dos cálculos parecidos que hay que acordarse de mantener iguales.
        this.prisma.order.findMany({
          where: { status: 'settled', settledAt: period },
          select: {
            totalCents: true,
            subtotalCents: true,
            shippingFeeCents: true,
            ivaCents: true,
            ivaRatePct: true,
            processingFeeCents: true,
            priceConvention: true,
          },
        }),
        // rev BSD-1 (censo BSD-B23): el tablero cuenta envíos; la guía de ENTRADA se ve en M5.
        this.prisma.shipmentRequest.count({ where: { ...OUTBOUND_ONLY, status: { in: ['solicitado', 'picking', 'guia'] } } }),
        // v1.51 (M-46, §4.39c **SITIO 5**) — la cola de trabajo se define POR EXCLUSIÓN, no con una
        // lista de estados vivos. Codificaba `['cotizada','recibida','verificacion','aprobada']`, así
        // que M-46 la habría dejado **SUBCONTANDO el pipeline**: `ofertada`, `aceptada` y
        // `en_transito` —las tres nuevas y no terminales— no aparecerían en la cola del operador.
        // ⚠️ **LA CIFRA CAMBIA A PROPÓSITO** (ahora incluye esos tres estados) y **no vuelve a
        // subcontar** cuando se añada otro: `LIVE = enum − TERMINAL` (criterio 129).
        this.prisma.sellRequest.count({ where: { status: { in: [...SELL_REQUEST_LIVE_STATES] } } }),
        this.prisma.dispute.count({ where: { status: { in: ['abierta', 'en_revision'] } } }),
        this.prisma.pendingPriceEntry.count({ where: { status: 'open' } }),
        this.prisma.sellRequest.aggregate({ where: { status: 'pagada', paidAt: period }, _sum: { approvedTotalCents: true } }),
        this.prisma.sellRequest.count({ where: { status: 'pagada', paidAt: period } }),
        // SEC-M43-5 (§4.38l.4.13) — «última sincronización» del tablero. NO es dinero (nadie cobra ni
        // valúa con esta fecha), pero **es la señal que el operador mira para decidir si confía en los
        // precios**: sin el predicado, una corrida de la fase 2 —que escribe `graded_estimate` sobre
        // todo el catálogo raw publicado— haría que el tablero reporte el feed de MERCADO como recién
        // sincronizado cuando no lo está. Mismo modo de fallo, y mismo remedio, que `hasRecentIngest`.
        // PPT-22-EXEMPT: solo lee la fecha de la última captura (`createdAt`), no un precio que alguien cobre u ofrezca.
        this.prisma.priceReference.findFirst({ where: MONEY_REF_WHERE, orderBy: { createdAt: 'desc' } }),
        // ⚠️⚠️ **I-FX5 · el mismo predicado y el mismo modo de fallo que la línea de arriba.**
        // Esto **decía `findFirst` a secas**, sin filtro de fuente y ordenando por `createdAt`.
        // Antes de v1.63.1 era defendible —la fila `manual-<hoy>` SÍ regía—; **desde I-FX5 no rige
        // nunca**, así que el tablero estaba afirmando la frescura del tipo de cambio **apoyándose
        // en una fila declarada inerte**, y `PUT /admin/fx { rate }` escribe justo esa fila. Con
        // `D-OPS-1` abierta (sin `BANXICO_SIE_TOKEN` el refresco **no escribe fila**) el tablero
        // podía decir «FX de hoy» durante semanas mientras el panel de §M2-F decía `missing`/`stale`:
        // **dos superficies de admin contestando distinto sobre el mismo dinero.**
        //
        // ⇒ **`lastFxAt` significa: cuándo se escribió la fila de Banxico QUE HOY RIGE.** Se nombra
        // la MISMA fila que `projectFxState` (mismo `where`, mismo `orderBy`), así que las dos
        // superficies no pueden divergir: sin fila de Banxico ⇒ `null` aquí y `missing` allá.
        // ⚠️ Si el refresco corre **dos veces el mismo día**, el `upsert` actualiza la fila y
        // `createdAt` **no se mueve** (`FxRate` no tiene `updatedAt` y este pase es CERO DDL): el
        // valor es *«cuándo apareció la fila vigente»*, no *«el último HTTP 200 a Banxico»*. Es la
        // lectura honesta de lo que la tabla sabe.
        this.prisma.fxRate.findFirst({ where: BANXICO_FX_WHERE, orderBy: BANXICO_FX_ORDER }),
        this.prisma.user.count({ where: { role: 'customer' } }),
        this.prisma.order.count({ where: { status: 'settled' } }),
        this.prisma.sellRequest.count({ where: { status: 'pagada' } }),
        this.prisma.shipmentRequest.count({ where: { ...OUTBOUND_ONLY, status: 'entregado' } }),
      ]);

    const pnl = isSuperAdmin ? await this.pnl(periodArgs.from, periodArgs.to) : null;
    const invValue = isSuperAdmin ? await this.inventoryValue() : null;
    const custody = isSuperAdmin ? await this.custodyValue() : null;

    // ⭐⭐ §M10-IVA.7 (D55(b), pregunta 70) — **VENTAS BRUTAS Y NETAS**, y la diferencia es
    // EXPLICABLE por una identidad, no por «dos números parecidos»:
    //
    //     grossAmountCents ≡ netAmountCents + netShippingRevenueCents + ivaCents + processingFeeCents
    //
    // ⛔ Se RECHAZA definir el neto como «bruto − IVA»: dejaría la comisión de plataforma dentro y
    // **no coincidiría con `incomeCents` del P&L** ⇒ tres números, que es peor que el problema que
    // el dueño quiso cerrar. Candado `IVA-10`.
    const salesPeriod = settledOfPeriod.reduce(
      (acc, o) => ({
        count: acc.count,
        // «Lo que el cliente pagó», con comisión y envío DENTRO. Cierto bajo **las dos** convenciones.
        grossAmountCents: acc.grossAmountCents + o.totalCents,
        // ⭐ MISMO helper que `pnl.incomeCents`: no pueden divergir.
        netAmountCents: acc.netAmountCents + netRevenueCents(o),
        ivaCents: acc.ivaCents + o.ivaCents,
        netShippingRevenueCents: acc.netShippingRevenueCents + netShippingRevenueCents(o),
        processingFeeCents: acc.processingFeeCents + o.processingFeeCents,
      }),
      {
        count: salesCount,
        grossAmountCents: 0,
        netAmountCents: 0,
        ivaCents: 0,
        netShippingRevenueCents: 0,
        processingFeeCents: 0,
      },
    );

    const vaultOrdersWithUnassignedItems = await this.vaultOrdersWithUnassignedCount();
    const card = {
      // ⚠️ **MEDIDO, y se dice porque contradice una frase del contrato.** §M10-IVA.7 afirma que
      // esta tarjeta *«ya es de campos financieros ⇒ `super_admin`; `vault_operator` no la recibe
      // (sin cambio)»*. **Hoy sí la recibe** (`amountCents` viaja en `card`, que se devuelve a los
      // dos roles). ⇒ Se resuelve **sin regresión y sin exposición nueva**: `vault_operator` conserva
      // exactamente lo que ya veía —el conteo y el bruto, renombrado— y **los cuatro campos
      // financieros nuevos van SOLO a `super_admin`**, junto al resto del dinero. ⛔ Retirarle la
      // tarjeta entera habría sido un cambio de conducta que el contrato describe como «sin cambio».
      // Enrutado al arquitecto en `docs/BACKEND_NOTES.md`.
      salesPeriod: {
        count: salesPeriod.count,
        // ⛔ `amountCents` DESAPARECE del DTO (se renombra). **Rompe al front — y debe romperlo**:
        // la tarjeta pasa de una cifra a dos. *Un «amount» conviviendo con otro «amount» distinto es
        // la ambigüedad que este pase entero existe para matar* (`IVA-10(c)`).
        grossAmountCents: isSuperAdmin ? salesPeriod.grossAmountCents : null,
      },
      workQueue: {
        // ⛔ `shipments` NO cambia de cifra (envíos vivos, no «por preparar»).
        shipments: shipmentsQueue,
        buylist: buylistQueue,
        disputes: disputesQueue,
        pendingPrices,
        // 💰 rev BSD-1 (C-3, BSD-1.3 p. 4): los dos contadores del buylist con guía de entrada (para los dos roles).
        ...(this.dashboardShipping ? await this.dashboardShipping.buylistQueue(new Date()) : {}),
        ...(await this.workQueueAdditions(role)),
        // §BOVEDA-COBRADA-SIN-PIEZAS: pedidos pagados con piezas sin asignar (la invariante; ambos roles, sin dinero).
        vaultOrdersWithUnassignedItems,
      },
      // §REPORTES-CEO F1 (contrato §2): para el operador todo `*Cents` del periodo va `null` (clave conservada; conteos visibles).
      buylistPeriod: { count: buylistPeriodCount, amountCents: isSuperAdmin ? (buylistPeriodAgg._sum.approvedTotalCents ?? 0) : null },
      dataHealth: {
        pendingPriceCount: pendingPrices,
        lastPriceSyncAt: lastSync?.createdAt ?? null,
        lastFxAt: lastFx?.createdAt ?? null,
        // v1.113⟨portada⟩ (§DYN.2.5): aditivo, sin dinero ⇒ también para `vault_operator`.
        ...(await this.featuredRotationHealth().then((h) => (h ? { featuredRotation: h } : {}))),
        // 💰 v1.113⟨portada⟩ (M-94, §DYN.5.8): aditivo; solo fechas y estado (sin cifras) ⇒ también para `vault_operator`.
        ...(await this.listingPricesHealth().then((h) => (h ? { listingPrices: h } : {}))),
      },
      launchProgress: { users, salesSettled, buylistPaid, withdrawalsNoDispute: withdrawals },
      // §BOVEDA-COBRADA-SIN-PIEZAS: el mismo número en la raíz (el front lee `workQueue` o la raíz).
      vaultOrdersWithUnassignedItems,
    };

    // Campos de dinero solo para super_admin (se omiten para vault_operator).
    if (isSuperAdmin) {
      return {
        profitPeriodCents: pnl!.profitCents,
        ...card,
        // §M10-IVA.7: el desglose bruto↔neto es DINERO ⇒ `super_admin`, como el resto del dinero de
        // este método. `count` y `grossAmountCents` ya vienen de `card`.
        salesPeriod,
        inventoryValueCents: invValue!.atReferenceCents,
        custodyValueCents: custody!.totalCustodyValueCents,
      };
    }
    return card;
  }
}

/**
 * rev v1.87⟨wishlist⟩ (D-WSH-5) — las suscripciones «avísame» de una cuenta: por `userId` y por su correo (normalizado como lo
 * guarda el alta: minúsculas, sin espacios). Una cuenta de staff sin correo ⇒ solo por `userId`.
 */
function restockSubscriptionsOf(userId: string, email: string | null): Prisma.SealedRestockSubscriptionWhereInput {
  const norm = email?.trim().toLowerCase();
  return { OR: [{ userId }, ...(norm ? [{ email: norm }] : [])] };
}
