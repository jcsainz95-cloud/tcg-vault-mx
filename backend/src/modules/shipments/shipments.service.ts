import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { isPickupShipment, PICKUP_HAS_NO_LABEL } from './pickup-shipment';
import { customerEmailOrBlank } from '../../common/customer-email';
import {
  Address,
  Card,
  CardSet,
  CarrierStatus,
  Finish,
  FulfillmentMode,
  InventoryItem,
  MissingReason,
  MovementReason,
  NameSource,
  PaymentRefund,
  PreparationItemStatus,
  Prisma,
  ReplacementCaseStatus,
  Role,
  ShipmentCostAdjustmentKind,
  ShippingIvaSource,
  ShipmentItem,
  ShipmentLabelSource,
  ShipmentRequest,
  ShipmentStatus,
  VaultLocation,
  OrderFulfillment,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import { ErrorCodeType } from '../../common/error-codes';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { StripeService } from '../payments/stripe.service';
import {
  PRICE_CONVENTION_OF_NEW_ROWS,
  FEE_CONVENTION_OF_NEW_ROWS,
  computeShipmentBreakdown,
  netShippingRevenueCents,
  shipmentNetRevenueCents,
  shippingFeeDisplayCentsOf,
} from '../../common/money';
import { parseEnumFilter } from '../../common/enum-filter';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
// ⭐ v1.78.2 (§M4-PREP): la gramática de «date-only» es UNA en el repo; ⛔ no se escribe una tercera.
import { DATE_ONLY_RE } from '../../common/admin-list-filters';
import { runSerializable } from '../../common/serializable-retry';
import {
  DiscountCustomer,
  DiscountQuoteDTO,
  DiscountsService,
  normalizeDiscountCode,
} from '../discounts/discounts.service';
import { withdrawalPriceOf } from '../discounts/discount-pricing';
import { customerShipmentStatusOf, orderRemainingPendingOf } from '../orders/order-public-status';
import { normalizeEmail } from '../orders/guest-privacy';
import { MAIL_PORT, MailMessage, MailPort } from '../mail/mail.port';
import {
  LocationView,
  locationViewOf,
  nullIfBlank,
  preparationCardOf,
} from './preparation-view';
import {
  VaultPreparationOrderDTO,
  loadVaultQueue,
} from '../vault/vault-preparation.view';
import {
  ShipmentNoticeParams,
  shipmentAtBranchTemplate,
  shipmentCancelledTemplate,
  shipmentDeliveredTemplate,
  shipmentDeliveredInPersonTemplate,
  shipmentDeliveryAttemptTemplate,
  shipmentGuideTemplate,
  shipmentShippedTemplate,
} from './mail/shipment-notice.templates';
import { appUrl } from '../buylist/mail-shell';
import { CarrierNotice, CarrierNoticeEvent } from './carrier-notices';
import { OrderMailLinkTarget, OrderMailNotice, orderMailLinkOf, safeErrorTag } from './guest-mail-link';
import { OrderAccessTokenService } from '../orders/order-access-token.service';
import { CUSTOMER_TIMELINE_EVENTS_SELECT, providerTrackingUrlOf, toCustomerTimeline } from './customer-timeline';
import { CustomerRefDTO, ShipPreparationItemDTO, ShipPreparationStateDTO, ShipmentPrepService } from './shipment-prep.service';
import { ShipAccessoryLineDTO } from './accessory-prep';
import { AccessoryPhotoDTO, photoDTO } from '../accessories/accessory-dto';
import { WithdrawWant, custodyOfUser, liveMissingOfferCents, lockShipmentWithBundles, missingRefundKeysOf, recordWithdrawalBox, returnWithdrawnToCustody, withdrawFromCustody } from '../orders/vault-accessory-stock';
import { ManualRefundService } from '../payments/refunds/manual-refund.service';
import { PaymentRefundDTO, RefundLedgerService } from '../payments/refunds/refund-ledger.service';
import { customerDisplayName } from '../vault/customer-display-name';
import { originsBeingRefunded } from '../payments/refunds/origin';
import { withdrawalCardsVerdict } from './withdrawal-cards';
import { assertAddressComplete, assertAddressRecipientName } from '../users/address-rules';
import { ShipmentAddressMissingField, shipmentAddressMissing } from './shipment-address-missing';
import { NeighborhoodCheck, PostalCodeService } from '../shipping-provider/geo/postal-code';
import { DEFAULT_LABEL_VERIFY_CONFIG, LABEL_VERIFY_CONFIG, LabelVerifyConfig, ORPHAN_ALERT_TTL_MS } from './label-verify.constants';
import { alertShipmentIdsOf } from './shipping-work-queue';
import { LabelClock, SHIPMENTS_LABEL_CLOCK, systemLabelClock } from './label-clock';
import {
  CarrierAlertDTO,
  InFlightUncertainReason,
  LabelAlertDTO,
  LabelOptionsDTO,
  LabelPendingDTO,
  ShipmentLabelDTO,
  carrierAlertActive,
  labelAlertOf,
  toLabelPendingDTO,
  toShipmentLabelDTO,
} from './label-view';
import { labelSourceOf } from './label-source';
import { duplicateGuide } from './guide-duplicate';
import {
  ExternalTrackingDTO,
  externalTrackingOf,
  isFollowableGuide,
  guideKeyOf,
  hasExternalTracking,
  hasTrackedGuide,
  loadCarrierPairs,
  queryTrackingNumber,
  resolveCarrierCode,
} from './guide-follow';
import { compareBySetThenNumber } from '../../common/set-order';
import { LABEL_SUBJECT_SELECT, OUTBOUND_ONLY, OutboundAdminShipmentKind, adminKindOf, isBuylistInbound, isOutbound, labelSubjectOf } from './label-subject';
import { OriginSnapshotDial, inboundChargedOf } from './label-inbound';
import { PickupService } from '../payments/spei/pickup.service';
import { vaultPickupDtoOf } from '../orders/lak-pickup';

/** §RETIRO-PAGO §1 — respuesta de `POST /shipments/:id/payment`. `stripe` solo con `payable`. */
export interface ShipmentPaymentDTO {
  shipmentId: string;
  totalCents: number;
  state: 'payable' | 'processing' | 'awaiting_voucher';
  stripe: { paymentIntentId: string; clientSecret: string } | null;
  voucherExpiresAt?: string;
}

/** ⭐ v1.80.12 (§M4-SHIP.19.20.1) — el bloque `address` de `AdminShipmentDTO`. */
export interface ShipmentAddressStateDTO {
  /** ⇔ `missing.length === 0` (v1.80.12.2). */
  complete: boolean;
  version: number;
  corrected: { at: string; by: { userId: string; name: string | null } } | null;
  /** ⭐ v1.80.12.2 (§M4-SHIP.19.22.2): SIEMPRE presente (`[]` si completa); `shipmentAddressMissing`, orden fijo. */
  missing: ShipmentAddressMissingField[];
  /**
   * ⭐ v1.80.12.5 (§M4-SHIP.19.25.3): si la colonia del snapshot se comprobó contra el catálogo. Calculado AL LEER
   * (`PostalCodeService.neighborhoodCheckOf`), ⛔ nunca guardado: el día que se cargue el catálogo, los envíos ya
   * capturados pasan a `'in_catalog'` sin tocarlos. Solo en `AdminShipmentDTO`.
   */
  neighborhoodCheck: NeighborhoodCheck;
}

/** ⭐ v1.80.12.2 (§M4-SHIP.19.22.4): un ajuste de costo en `AdminShipmentDTO` (lista blanca; ⛔ `providerChargeId`). */
export interface ShipmentCostAdjustmentDTO {
  id: string;
  kind: ShipmentCostAdjustmentKind;
  providerChargeType: string;
  amountCents: number;
  ivaCents: number;
  ivaSource: ShippingIvaSource;
  netCents: number;
  chargedAt: string;
  observedAt: string;
  note: string | null;
}

/** `P-84` · clase **E** (§4.37): estados de envío filtrables, DERIVADOS del schema. */
const SHIPMENT_STATUS_FILTER_VALUES: readonly ShipmentStatus[] = Object.values(ShipmentStatus);

/**
 * `EQ-D1` — dominio de `?kind=` de `GET /admin/shipments` (§M4). Clase **R**: NO es un enum de
 * Prisma 1:1 sino un **subconjunto semántico** que parte los envíos por naturaleza
 * (`guest_direct_ship` = tiene orden; `vault_withdrawal` = retiro de bóveda, sin orden), fijado por
 * `API_CONTRACT §M4`. Antes: `if (kind === 'guest_direct_ship')…` ⇒ un valor desconocido se
 * **ignoraba en silencio** (§0-Q punto 1 lo prohíbe). Ahora fuera de dominio ⇒ `400`.
 */
/** ⭐ v1.80.12.12 — `?labelSource=` de `GET /admin/shipments`: clase E, DERIVADO del enum (⛔ nunca transcrito). */
export const SHIPMENT_LABEL_SOURCE_FILTER_VALUES = Object.values(ShipmentLabelSource) as ShipmentLabelSource[];
/**
 * §ENVIOS-ARCHIVO — partición de la cola `GET /admin/shipments?view=`, UNA constante derivada del enum `ShipmentStatus`
 * (clase E: el front no la duplica). `active` = en curso; `archived` = terminales; `all` = sin filtro de estado.
 */
export const SHIPMENT_VIEW_STATUSES = {
  active: [ShipmentStatus.solicitado, ShipmentStatus.picking, ShipmentStatus.guia, ShipmentStatus.enviado],
  archived: [ShipmentStatus.entregado, ShipmentStatus.cancelado],
} as const satisfies Record<string, readonly ShipmentStatus[]>;
export const SHIPMENT_VIEW_FILTER_VALUES = ['active', 'archived', 'all'] as const;
export type ShipmentView = (typeof SHIPMENT_VIEW_FILTER_VALUES)[number];
/** ⭐ v1.80.12.12 — `?alert=` de `GET /admin/shipments`: clase L, dominio `true` (§19.3, §19.20.2). */
export const SHIPMENT_ALERT_FILTER_VALUES = ['true'] as const;
/** S-GAS-2: `?folio=` — formato del folio de `M-67`. */
export const SHIPMENT_FOLIO_FILTER_RE = /^ENV-\d{6,}$/;

/** `?folio=`: ausente o en blanco ⇒ sin filtro; fuera de `^ENV-\d{6,}$` ⇒ `400 VALIDATION_ERROR {field:'folio'}`. */
export function parseFolioFilter(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid folio filter', { field: 'folio' });
  if (raw.trim() === '') return undefined;
  if (!SHIPMENT_FOLIO_FILTER_RE.test(raw)) throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid folio filter', { field: 'folio' });
  return raw;
}

/**
 * ⭐ rev BSD-1 (BSD-1.3 punto 2): el tipo derivado que vivía aquí como `ShipmentKind` es ahora `AdminShipmentKind`
 * (`label-subject.ts`, UNA declaración con los tres valores). El filtro `?kind=` sigue con las dos clases de SALIDA: la lista
 * admin no incluye la guía de entrada (§BSD.4.2).
 */
export const SHIPMENT_KIND_VALUES = ['guest_direct_ship', 'vault_withdrawal'] as const satisfies readonly OutboundAdminShipmentKind[];

/**
 * §M4-PREP — dominio de `?destination=` de `GET /admin/shipments/picking-list`.
 *
 * ⛔ **NO es un enum de dominio.** `PreparationDestination` es un **tipo de DTO**: se DERIVA de
 * `Order.fulfillmentMode` y sus valores (`vault`/`ship`) **no coinciden** con los del enum de Prisma
 * (`vault`/`direct_ship`), así que ⛔ no se declara en el bloque «Enums (fuente de verdad)» ni entra
 * en la paridad de enums (`enum-values-parity.spec.ts`). El mapeo es explícito y vive en
 * `destinationOf`, abajo.
 *
 * El ORDEN de los tokens es normativo: el contrato fija `details.allowed = ['vault','ship']` para el
 * `400` de §0-Q, y ese array sale literalmente de aquí (`parseEnumFilter`).
 */
export const PREPARATION_DESTINATION_VALUES = ['vault', 'ship'] as const;
export type PreparationDestination = (typeof PREPARATION_DESTINATION_VALUES)[number];

/** §M4-PREP — una CARTA dentro de un pedido a preparar. */
export interface PreparationItemDTO {
  shipmentItemId: string;
  inventoryItemId: string;
  folio: string;
  /** SIEMPRE 1: un `ShipmentItem` **es** una pieza física y no hay columna de cantidad. */
  quantity: number;
  card: {
    name: string;
    setName: string | null;
    finish: Finish;
    /** Compuesta EN EL BACK por precedencia (ver `conditionLabelOf`). */
    conditionLabel: string;
    imageSmallUrl: string | null;
  };
  currentLocation: LocationView;
}

/**
 * §M4-PREP — un elemento = UN envío/pedido a preparar (⛔ NO una pieza).
 *
 * ⭐ v1.79 (§M4-VAULT.3) — la rama `ship`: el DTO de v1.78.3 con `destination` literal y `shipTo`
 * OBLIGATORIO. La unión discriminada es {@link PreparationOrderDTO}.
 */
/** §BOVEDA-WA-ACC (2.6): una línea de accesorio de un retiro de bóveda en «Pedidos a preparar». */
/**
 * §2.6d + `_4` §4.3 — línea de accesorio de un retiro, vista del CLIENTE (`GET /shipments`). EXCEPCIÓN `_4` §4.1: ⛔ `missingQty`/`missingRefund`
 * (retirados del cliente); `quantity` es la normal y `refund` solo existe con el reembolso del faltante `succeeded` («Reembolsada · MX$X»).
 */
export interface ClientAccessoryLineDTO {
  id: string;
  name: string;
  quantity: number;
  refund: { state: 'succeeded'; refundCents: number } | null;
}

export interface VaultAccessoryShipLineDTO {
  id: string;
  accessoryId: string;
  name: string;
  category: string;
  energyType: string | null;
  photo: AccessoryPhotoDTO | null;
  quantity: number;
  prepStatus: PreparationItemStatus;
  missingQty: number;
  missingReason: MissingReason | null;
  /** §2.6 (aditivo): `none` sin faltante · `offered` pendiente de reembolsar · `refunded`. */
  refundState: 'none' | 'offered' | 'refunded' | 'closed';
  /** §2.6 (aditivo): el monto del faltante (`refundCents`) y su estado; `null` sin faltante. ⛔ El envío no se reembolsa. */
  missingRefund: { refundCents: number; state: 'offered' | 'refunded' | 'closed'; lastAttemptFailed: boolean } | null;
}

export interface ShipPreparationOrderDTO {
  shipmentId: string;
  /** ⭐ v1.80 (§M4-SHIP.3) — la misma derivación de §M4 (retiro vs directo). */
  kind: 'vault_withdrawal' | 'guest_direct_ship';
  orderId: string | null;
  orderNumber: string | null;
  destination: 'ship';
  /** §LAK A.1.4 (aditivo): forma de entrega del pedido (`pickup_lak` ⇒ etiqueta «Recoger en persona»; retiro de bóveda y pedidos viejos ⇒ `ship`). */
  fulfillment: 'ship' | 'pickup_lak';
  /** §LAK (anexo, CAMBIOS-BACKEND 2): `true` ⇔ existe `OrderNotice kind='pickup_overdue'` (30 días sin recoger). */
  pickupOverdue: boolean;
  /** Alias de `fulfillment === 'pickup_lak'` (el cliente usa `fulfillment`). */
  pickupLak: boolean;
  requestedAt: string;
  /**
   * ⭐ **v1.78.1 — `fullName` es `string | null`, y ⛔ `''` queda PROHIBIDA como marca de ausencia.**
   * La fuente del INVITADO (`addressSnapshot.recipientName`) **puede faltar** en los snapshots de 8
   * campos anteriores a v1.67, igual que `shipTo.recipientName`, que el contrato ya declaraba
   * nullable. `null` es la **única** grafía de «no hay nombre» en todo este DTO (`lastName`,
   * `orderId`, `orderNumber`, `shipTo.recipientName`): `""` renderiza como un hueco invisible, no se
   * distingue de un nombre vacío legítimo y obliga a cada consumidor a escribir `if (!x)`.
   */
  // ⭐ v1.80 (§M4-SHIP.3) — EL COMPRADOR (⛔ no el destinatario): `userId`/`email` (null ⇔ invitado).
  customer: { userId: string | null; email: string | null; lastName: string | null; fullName: string | null };
  shipTo: {
    recipientName: string | null;
    line1: string;
    line2?: string | null;
    neighborhood?: string | null;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    phone: string;
    /** ⭐ v1.81 (M-64): décimo campo del snapshot (`null` en los anteriores). */
    references: string | null;
    /** ⭐ v1.80.12 (§M4-SHIP.19.20.1): el operador corrigió la dirección de este envío (`addressCorrectedAt ≠ null`). */
    addressCorrected: boolean;
  };
  /** ⭐ v1.80 (§M4-SHIP.3) — la preparación (marcas, conteos, `refundPreviewCents` del servidor). */
  preparation: ShipPreparationStateDTO;
  items: ShipPreparationItemDTO[];
  /** 💰 v1.86⟨accesorios⟩ (§AC.9): renglones de accesorio (`[]` en un retiro o sin accesorios). */
  accessoryLines: ShipAccessoryLineDTO[];
  /** 💰 §BOVEDA-WA-ACC (2.6, aditivo): accesorios de un RETIRO de bóveda; `[]` en un envío directo. */
  vaultAccessoryLines: VaultAccessoryShipLineDTO[];
  /** 💰 v1.86⟨accesorios⟩ (§AC.7): la caja congelada en la sesión; `null` ⇔ tarifa de hoy. */
  box: ShipmentBoxDTO | null;
}

/** 💰 v1.86⟨accesorios⟩ (§AC.7) — lo que ve quien prepara de `Order.shippingBoxSnapshot` (+ «revisar caja»). */
export interface ShipmentBoxDTO {
  code: string;
  label: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  review: boolean;
  contentWeightG: number;
}

export function shipmentBoxOf(order: { shippingBoxSnapshot: Prisma.JsonValue | null; shippingBoxReview: boolean } | null | undefined): ShipmentBoxDTO | null {
  const snap = order?.shippingBoxSnapshot as { code?: string; label?: string; lengthCm?: number; widthCm?: number; heightCm?: number; contentWeightG?: number } | null | undefined;
  if (!snap || typeof snap.code !== 'string') return null;
  return {
    code: snap.code,
    label: snap.label ?? snap.code,
    lengthCm: snap.lengthCm ?? 0,
    widthCm: snap.widthCm ?? 0,
    heightCm: snap.heightCm ?? 0,
    review: order?.shippingBoxReview ?? false,
    contentWeightG: snap.contentWeightG ?? 0,
  };
}

/**
 * ⭐ v1.79 (§M4-VAULT.3) — `PreparationOrderDTO` pasa a UNIÓN DISCRIMINADA por `destination`: `ship`
 * (lo de hoy) · `vault` (la colocación en el cajón del cliente, `modules/vault/`).
 */
export type PreparationOrderDTO = ShipPreparationOrderDTO | VaultPreparationOrderDTO;

/** ⭐ rev BSD-1 (§BSD.5): el bloque `inbound` de `AdminShipmentDTO` (solo la guía de entrada). */
export interface InboundShipmentBlockDTO {
  sellRequestId: string;
  sellerName: string;
  offerShippingFeeCents: number;
  offerGrossCents: number;
  destination: { name: string; street1: string; postalCode: string; state: string; city: string; neighborhood: string };
}

/** El join a `Order` que §M4-PREP necesita: el folio legible y el discriminador de destino. */
/** ⭐ D2e — el reclamo de un sello de aviso: la condición extra del `WHERE` y lo que escribe (`claimAndNotify`). */
type NoticeSeal = {
  where: Prisma.ShipmentRequestWhereInput;
  column: 'trackingNoticeSentAt' | 'deliveredNoticeSentAt' | 'branchNoticeSentAt' | 'lastDeliveryAttemptAt';
  value: Date;
};

/**
 * 🔒 v1.80.12.16 (§M4-SHIP.19.35.1, PS-87 reescrita) — de QUÉ cuelga el enlace del CTA de un aviso de envío. `resolveRecipient`
 * solo lo DESCRIBE (⛔ no emite nada: también lo usa `recipientEmailOf`, la compra de la guía); el enlace se resuelve en
 * `claimAndNotify` DESPUÉS de ganar el sello ({@link ShipmentsService.customerUrlFor}): retiro ⇒ `shipments/<id>`; pedido ⇒
 * `orderMailLinkOf` (registrado/reclamado ⇒ `orders/<id>`; invitado ⇒ token nuevo SIN rotar; > 365 días ⇒ sin CTA).
 */
type CustomerLinkTarget = { kind: 'shipment'; shipmentId: string } | { kind: 'order'; order: OrderMailLinkTarget };

type PreparationOrderJoin = { orderNumber: string | null; fulfillmentMode: FulfillmentMode; fulfillment?: OrderFulfillment; userId?: string | null; guestEmail?: string | null; user?: { name: string; nameSource?: NameSource | null; email?: string | null } | null } | null;

/** `ShipmentItem` con la pieza, su carta (+set) y su ubicación resueltas (§M4-PREP). */
type PreparationShipmentItem = ShipmentItem & {
  inventoryItem: InventoryItem & {
    card: Card & { set: CardSet | null };
    location: VaultLocation | null;
  };
};

/** La fila de `ShipmentRequest` tal como la trae el `include` de `pickingList`. */
type PreparationShipmentRow = ShipmentRequest & {
  items: PreparationShipmentItem[];
  order?: PreparationOrderJoin;
  user?: { name: string; nameSource?: NameSource | null; email?: string | null } | null;
};

/** ShipmentItem con la carta (y su set) resueltos, para el ClientShipmentItemDTO (v1.17). */
type EnrichedShipmentItem = ShipmentItem & {
  inventoryItem: InventoryItem & { card: Card & { set: CardSet | null } };
  // ⭐ v1.80.1 (§M4-SHIP.15.8): el caso «Por reponer» que ABRIÓ esta línea (retiro), con su fila Stripe si la hubo.
  replacementCase?: { id: string; status: ReplacementCaseStatus; missingReason: MissingReason; refundAmountCents: number | null } | null;
  // v1.80 (§M4-SHIP.10): la fila del libro de esta línea (solo `submitted|succeeded` viaja al cliente).
  refund?: PaymentRefund | null;
};

/** El `include` de las lecturas del CLIENTE (`listMine`/`getMine`): carta, caso y filas del libro. */
const CLIENT_SHIPMENT_INCLUDE = {
  items: {
    include: {
      inventoryItem: { include: { card: { include: { set: true } } } },
      replacementCase: { select: { id: true, status: true, missingReason: true, refundAmountCents: true } },
      refund: true,
    },
  },
  refunds: true,
  // ⭐ D2e (§19.12, PS-89): los eventos del transportista para la línea de tiempo pública (`toCustomerTimeline`).
  carrierEvents: CUSTOMER_TIMELINE_EVENTS_SELECT,
} satisfies Prisma.ShipmentRequestInclude;

/**
 * v2.1.9 (S49-R4) — **lista blanca de `ShipmentRequest` para las respuestas de BACK-OFFICE.**
 *
 * `withAdminKind` esparcía la fila entera (`...row`) y `setTracking`/`updateStatus` devolvían la
 * entidad Prisma directa. Ninguna columna de hoy es un secreto **para M4** —`shippingCostCents` es
 * costo interno y este rol SÍ debe verlo (§M4)— pero la fila cruda es justo lo que hace que una
 * columna futura se publique sola. Esta lista fija la forma ACTUAL: no cambia nada visible, y a
 * partir de aquí exponer algo nuevo exige escribirlo aquí a propósito.
 *
 * ⚠ `shippingCostCents` es **admin-only por contrato** (§M4: «no se expone al cliente»). Su ausencia
 * en `toClientShipment` es deliberada — no la "completes" por simetría.
 */
function toAdminShipmentRow(s: ShipmentRequest) {
  return {
    id: s.id,
    userId: s.userId,
    orderId: s.orderId,
    addressSnapshot: s.addressSnapshot,
    status: s.status,
    shippingFeeCents: s.shippingFeeCents,
    // ⚠️ Los DOS, y en pareja: `shippingCostCents` es **BRUTO** (el total de la factura) y
    // `shippingCostIvaCents` su **IVA acreditable congelado**. Publicar solo el bruto dejaba al
    // operador sin poder comprobar la resta que el P&L hace con su captura. Admin-only (§M4).
    shippingCostCents: s.shippingCostCents,
    shippingCostIvaCents: s.shippingCostIvaCents,
    ivaCents: s.ivaCents,
    processingFeeCents: s.processingFeeCents,
    totalCents: s.totalCents,
    stripePaymentIntentId: s.stripePaymentIntentId,
    carrier: s.carrier,
    trackingNumber: s.trackingNumber,
    // ⭐ v1.80.12.8 (M-67, §19.28.11): NUESTRO folio (admin; ⛔ nunca en superficies de cliente, SDX-I-6).
    folio: s.folio,
    // ⭐ v1.81 (§19.7): `manual | skydropx | null` — la lectura de `labelSourceOf` (fila legada ⇒ `manual`).
    labelSource: labelSourceOf(s),
    requestedAt: s.requestedAt,
    pickingAt: s.pickingAt,
    shippedAt: s.shippedAt,
    deliveredAt: s.deliveredAt,
    // §BOVEDA-LAK (4.3): el sello de la entrega en persona de un retiro que se recogió (el servidor lo pone; sin captura manual).
    pickupDeliveredAt: s.pickupDeliveredAt,
    deliveredByUserId: s.deliveredByUserId,
  };
}

@Injectable()
export class ShipmentsService {
  private readonly logger = new Logger(ShipmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly stripe: StripeService,
    // v1.74 (§R) — el correo de los avisos `AV-4`/`AV-5`/`AV-6`. `@Optional()` por el MISMO motivo
    // que en `buylist` y en `orders`: los tests unitarios legacy construyen el servicio a mano, y el
    // envío es **best-effort** (⛔ jamás puede hacer fallar el `PATCH`/`POST` que lo dispara).
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // ⭐ v1.80 (§M4-SHIP): la cubeta ENVÍO interactiva y las guardas de la guía/enviado. `@Optional()` por el
    // mismo motivo que el correo (tests unitarios legacy construyen el servicio a mano).
    @Optional() private readonly prep?: ShipmentPrepService,
    // ⭐ v1.80.2 (§M4-SHIP.15.13): lo que el CLIENTE ve de las transferencias de un caso reembolsado.
    @Optional() private readonly manual?: ManualRefundService,
    // ⭐ v1.80.12.5 (§M4-SHIP.19.25.3): `address.neighborhoodCheck` de `AdminShipmentDTO`. `@Optional()` por los tests
    // unitarios legacy que construyen el servicio a mano; quien lea `address` sin él falla ruidoso (`requirePostalCodes`).
    @Optional() private readonly postalCodes?: PostalCodeService,
    // ⭐💰 v1.81 D2c (§19.20.2): umbrales de `labelPending`/`labelAlert` y el reloj de la guía (C-17: un reloj).
    @Optional() @Inject(LABEL_VERIFY_CONFIG) private readonly labelCfg: LabelVerifyConfig = DEFAULT_LABEL_VERIFY_CONFIG,
    @Optional() @Inject(SHIPMENTS_LABEL_CLOCK) private readonly labelClock: LabelClock = systemLabelClock,
    // 🔒 v1.80.12.16 (§19.35.1): la liga del invitado en los avisos (token nuevo SIN rotar). `@Optional()` por los tests
    // unitarios legacy; sin él el invitado va sin CTA (y se avisa en el log).
    @Optional() private readonly orderTokens?: OrderAccessTokenService,
    // 💰 v1.110⟨descuentos⟩ (§DSC.8): el retiro con código de envío gratis. TL-DSC-5: ⛔ sin `@Optional()` — en la app el
    // proveedor es obligatorio; el `?` de TS es para los unitarios legacy (un request CON código y sin él falla ruidoso).
    private readonly discounts?: DiscountsService,
    // 💰 §2.6d(a): ejecuta el reembolso del envío de un retiro pagado y vaciado. `@Optional()` por los unitarios legacy.
    @Optional() private readonly refundLedger?: RefundLedgerService,
    // §BOVEDA-LAK (3.1/3.4/4.3): los correos «Cómo recoger», «listo para recoger» y «Entrega registrada» de un retiro `pickup_lak`.
    // `@Optional()` por los unitarios legacy; best-effort (⛔ un fallo de correo no deshace el retiro ni la entrega).
    @Optional() private readonly pickup?: PickupService,
  ) {}

  private requireDiscounts(): DiscountsService {
    if (!this.discounts) throw new Error('DiscountsService no disponible');
    return this.discounts;
  }

  /** El cliente del retiro para el límite por cliente (§DSC.5): id y correo normalizado de la cuenta. */
  private async withdrawalCustomer(userId: string): Promise<DiscountCustomer> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    // QA (c421de13): la MISMA normalización que la cuenta y el invitado (`normalizeEmail`), ⛔ no una copia a mano.
    return { userId, email: u?.email ? normalizeEmail(u.email) : null };
  }

  /** §DSC.8: el desglose del retiro gratis — la MISMA forma de hoy, con los cuatro importes en 0 (sin contraprestación no hay IVA). */
  private zeroWithdrawalBreakdown<T extends { subtotalCents: number; ivaCents: number; processingFeeCents: number; totalCents: number }>(b: T): T {
    return { ...b, subtotalCents: 0, ivaCents: 0, processingFeeCents: 0, totalCents: 0 };
  }

  private requirePostalCodes(): PostalCodeService {
    if (!this.postalCodes) throw new Error('PostalCodeService no disponible');
    return this.postalCodes;
  }

  private requirePrep(): ShipmentPrepService {
    if (!this.prep) throw new Error('ShipmentPrepService no disponible');
    return this.prep;
  }

  /**
   * ⭐ El desglose del retiro de bóveda. La tarifa EXHIBIDA `E = round(F × (1 + t·r))` lleva su IVA
   * dentro (§4.44.f); `F` (el dial `shipping_fee_cents`) sigue siendo NETO y no cambia de valor.
   * **Money-neutral con el dial en 100 %:** `round(17500 × 1.16) = 20300 = 17500 + 2800`.
   */
  private async breakdown() {
    const dials = await this.settings.getIvaDials();
    const shippingFeeCents = shippingFeeDisplayCentsOf(
      await this.settings.getNumber(SettingKey.SHIPPING_FEE_CENTS),
      dials,
    );
    return computeShipmentBreakdown(shippingFeeCents, dials.ivaRatePct);
  }

  private async validateAddress(userId: string, addressId: string) {
    const address = await this.prisma.address.findUnique({ where: { id: addressId } });
    if (!address || address.userId !== userId) throw BusinessException.notFound();
    if (address.country !== 'MX') {
      throw BusinessException.validation('ADDRESS_NOT_MX', 'Only MX addresses allowed');
    }
    return address;
  }

  /**
   * v1.67 (M-52, contrato §0 `RECIPIENT_NAME_REQUIRED` / §5; ARCHITECTURE §4.47.4) — sin destinatario
   * no hay etiqueta. Una dirección anterior a la migración tiene `recipientName IS NULL`: se rechaza
   * con `422 RECIPIENT_NAME_REQUIRED` en LECTURA (`quote`) y en ESCRITURA (`create`) — read y write
   * comparten regla, como `withdrawable` ↔ elegibilidad. En `create` corre ANTES de la transacción
   * serializable y ANTES del PaymentIntent: un retiro nunca nace sin destinatario.
   * ⛔ Prohibido el fallback a `User.name` (puede ser fabricado, `nameSource='derived'`; y aunque no
   * lo fuera, el nombre de cuenta y el de quien recibe el paquete son hechos distintos). Remedio del
   * cliente: `PATCH /users/me/addresses/:id { recipientName }` y reintentar — hermano exacto de
   * `PHONE_REQUIRED` / `PICKUP_ADDRESS_REQUIRED`.
   */
  private assertRecipientName(address: Address): string {
    return assertAddressRecipientName(address);
  }

  /**
   * Clasifica items en elegibles (settled + EN CUSTODIA, del usuario) e inelegibles con razón.
   *
   * SEC-H1 (WS-H): la elegibilidad exige `status === 'in_custody'` como criterio POSITIVO —
   * cualquier otro `status` (incl. `withdrawn`) es INELEGIBLE. La transición terminal de un
   * envío entregado deja `status='withdrawn'` CONSERVANDO `ownershipStatus='settled'`; sin este
   * gate un item ya entregado (fuera de la bóveda) pasaría los checks y se le cobraría un nuevo
   * envío por Stripe (doble-retiro). Así el criterio de creación queda IDÉNTICO al flag de
   * lectura `withdrawable` del HoldingDTO (settled && status==='in_custody' && sin envío activo).
   */
  private async classifyItems(userId: string, ids: string[]) {
    const items = await this.prisma.inventoryItem.findMany({ where: { id: { in: ids } } });
    // 🔒💰 v1.80.5 (SEC-SHIP-A5 (b)) — quinta condición, POR LOTE (⛔ sin N+1): la orden de origen de la pieza
    // está `settled` y sin fila `order_full` no fallida. Sin origen (`no_origin_order`) ⇒ no bloquea (H8).
    const refunding = await this.originsBeingRefunded(userId, items.map((i) => i.id));
    const eligibleItemIds: string[] = [];
    const ineligible: { inventoryItemId: string; reason: string }[] = [];
    for (const id of ids) {
      const item = items.find((i) => i.id === id);
      if (!item || item.ownerUserId !== userId) {
        ineligible.push({ inventoryItemId: id, reason: 'NOT_FOUND' });
        continue;
      }
      if (item.ownershipStatus !== 'settled') {
        ineligible.push({ inventoryItemId: id, reason: 'ITEM_NOT_SETTLED' });
        continue;
      }
      // SEC-H1: criterio positivo — solo un item EN CUSTODIA es retirable. Un `withdrawn`
      // (settled preservado) o cualquier otro estado no lo es.
      if (item.status !== 'in_custody') {
        ineligible.push({ inventoryItemId: id, reason: 'ITEM_NOT_IN_CUSTODY' });
        continue;
      }
      if (refunding.has(id)) {
        ineligible.push({ inventoryItemId: id, reason: 'origin_refunded' });
        continue;
      }
      eligibleItemIds.push(id);
    }
    return { eligibleItemIds, ineligible };
  }

  /** 🔒💰 v1.80.5 — un cuerpo con `HoldingDTO.withdrawable` y la guarda del retiro (`origin.ts`). */
  async originsBeingRefunded(userId: string, inventoryItemIds: string[]): Promise<Set<string>> {
    return originsBeingRefunded(this.prisma, userId, inventoryItemIds);
  }

  /** §BOVEDA-LAK (2.4): `lak_pickup_enabled=off` ⇒ `422 PICKUP_DISABLED` (el mismo interruptor de emergencia de §LAK). */
  private async assertPickupEnabled(): Promise<void> {
    if ((await this.settings.get<boolean>(SettingKey.LAK_PICKUP_ENABLED)) === false) {
      throw BusinessException.validation('PICKUP_DISABLED', 'In-person pickup is not available right now; ship it instead.');
    }
  }

  /** §BOVEDA-LAK (2.1): el `addressId` de un retiro que SE ENVÍA. Sin él y con `ship` explícito ⇒ `400 VALIDATION_ERROR {field:'fulfillment'}`. */
  private requireShipAddressId(addressId: string | undefined, fulfillment: 'ship' | 'pickup_lak' | undefined): string {
    if (typeof addressId === 'string' && addressId.length > 0) return addressId;
    throw BusinessException.badRequest('VALIDATION_ERROR', 'addressId is required unless fulfillment is pickup_lak', { field: fulfillment === 'ship' ? 'fulfillment' : 'addressId' });
  }

  /** §BOVEDA-LAK: el desglose de recoger en Lak — los cuatro importes en 0 (sin contraprestación no hay IVA ni comisión). */
  private async pickupBreakdown() {
    return this.zeroWithdrawalBreakdown(await this.breakdown());
  }

  /** §BOVEDA-LAK (2.2): cotización de un retiro que se RECOGE. ⛔ Sin dirección, sin paquetería (ni Skydropx/FedEx/§ENV3), sin caja, sin código de descuento (nada que descontar). */
  private async pickupQuote(userId: string, inventoryItemIds: string[], opts: { accessories?: readonly WithdrawWant[] }) {
    await this.assertPickupEnabled();
    const { eligibleItemIds, ineligible } = await this.classifyItems(userId, inventoryItemIds);
    const acc = opts.accessories && opts.accessories.length > 0 ? { ineligibleAccessories: await this.insufficientCustody(userId, opts.accessories) } : {};
    return { breakdown: await this.pickupBreakdown(), eligibleItemIds, ineligible, fulfillment: 'pickup_lak' as const, ...acc };
  }

  async quote(userId: string, inventoryItemIds: string[], addressId: string | undefined, opts: { discountCode?: unknown; ip?: string | null; accessories?: readonly WithdrawWant[]; fulfillment?: 'ship' | 'pickup_lak' } = {}) {
    if (opts.fulfillment === 'pickup_lak') return this.pickupQuote(userId, inventoryItemIds, opts);
    const address = await this.validateAddress(userId, this.requireShipAddressId(addressId, opts.fulfillment));
    this.assertRecipientName(address); // v1.67: misma regla que `create` (lectura y escritura)
    const { eligibleItemIds, ineligible } = await this.classifyItems(userId, inventoryItemIds);
    const breakdown = await this.breakdown();
    // 💰 §BOVEDA-WA-ACC (2.6): los accesorios viajan en el MISMO envío (un solo cobro, la tarifa de hoy); aquí solo se informa cuáles
    // no alcanzan en custodia. ⛔ Ningún importe propio por accesorios.
    const acc = opts.accessories && opts.accessories.length > 0 ? { ineligibleAccessories: await this.insufficientCustody(userId, opts.accessories) } : {};
    // 💰 v1.110⟨descuentos⟩ (§DSC.6/§DSC.8): sin código ⇒ la respuesta de hoy (I-1). Con código, siempre `200` y el
    // resultado en `discount`; `applied` ⇒ el desglose en ceros.
    const code = normalizeDiscountCode(opts.discountCode);
    if (code === null) return { breakdown, eligibleItemIds, ineligible, ...acc };
    const discount = await this.withdrawalQuoteDiscount(userId, code, opts.ip ?? null, breakdown.subtotalCents);
    return {
      breakdown: discount.outcome === 'applied' ? this.zeroWithdrawalBreakdown(breakdown) : breakdown,
      eligibleItemIds,
      ineligible,
      discount,
      ...acc,
    };
  }

  /** §BOVEDA-WA-ACC: `[{accessoryId, requested, available}]` de lo que NO alcanza en custodia (lectura sin candado, solo informa). */
  private async insufficientCustody(userId: string, wants: readonly WithdrawWant[]): Promise<{ accessoryId: string; requested: number; available: number }[]> {
    const custody = new Map((await custodyOfUser(this.prisma, userId)).map((c) => [c.accessoryId, c.units]));
    return wants.filter((w) => (custody.get(w.accessoryId) ?? 0) < w.quantity).map((w) => ({ accessoryId: w.accessoryId, requested: w.quantity, available: custody.get(w.accessoryId) ?? 0 }));
  }

  /** §DSC.8 — el bloque `discount` del quote del retiro (⛔ no aparta nada). La orquestación es `DiscountsService.quoteOutcome`. */
  private async withdrawalQuoteDiscount(userId: string, code: string, ip: string | null, feeCents: number): Promise<DiscountQuoteDTO> {
    const { discount } = await this.requireDiscounts().quoteOutcome({
      code,
      throttle: { ip, userId },
      customer: await this.withdrawalCustomer(userId),
      price: (terms) => withdrawalPriceOf(terms, feeCents),
    });
    return discount;
  }

  /**
   * Crea la solicitud de retiro. Cobra envío+IVA+fee por Stripe ANTES (nace en
   * `solicitado` con el PaymentIntent). Solo items settled. ARCHITECTURE §10.6.
   */
  async create(
    userId: string,
    inventoryItemIds: string[],
    addressId: string | undefined,
    idempotencyKey?: string,
    // 💰 v1.110⟨descuentos⟩ (§DSC.8): código de envío gratis + IP del límite de intentos. Sin código ⇒ la conducta de hoy.
    opts: { discountCode?: unknown; ip?: string | null; accessories?: readonly WithdrawWant[]; fulfillment?: 'ship' | 'pickup_lak' } = {},
  ) {
    if (opts.fulfillment === 'pickup_lak') return this.createPickup(userId, inventoryItemIds, opts.accessories ?? []);
    const code = normalizeDiscountCode(opts.discountCode);
    const accessories = opts.accessories ?? [];
    const throttleKeys = code !== null ? await this.requireDiscounts().openAttempt({ ip: opts.ip ?? null, userId }) : [];
    const address = await this.validateAddress(userId, this.requireShipAddressId(addressId, opts.fulfillment));
    // v1.67: rechazo ANTES de la tx serializable y ANTES del PaymentIntent (contrato §5).
    const recipientName = this.assertRecipientName(address);
    const { ineligible } = await this.classifyItems(userId, inventoryItemIds);
    this.throwIfIneligible(ineligible);
    // ⭐ v1.81 (M-64, §M4-SHIP.19.5, criterio 235): una dirección vieja de la libreta (`complete=false`) no sirve
    // para un retiro hasta completarla. ANTES de la tx y del PaymentIntent. Va DESPUÉS de
    // la elegibilidad de las piezas: «esa pieza ya no es tuya» (`NOT_FOUND`, `ITEM_ORIGIN_REFUNDED`…) manda sobre la dirección
    // (precedencia medida en `full-refund-vault.e2e-spec.ts`, PS-55/63/65).
    assertAddressComplete(address);

    const breakdown = await this.breakdown();
    // 💰 v1.110⟨descuentos⟩ (§DSC.8): con código, la MISMA tx serializable de abajo crea el retiro gratis (rama `free`).
    const customer = code !== null ? await this.withdrawalCustomer(userId) : null;

    // SEC-H2 (WS-H): el chequeo anti-doble-envío + la creación de la ShipmentRequest/items
    // van en UNA transacción SERIALIZABLE (mismo patrón atómico que la reserva de checkout,
    // orders.service, y el tope AML de buylist). Cierra la ventana TOCTOU: dos POST /shipments
    // concurrentes del mismo item ya no pueden pasar ambos el `findFirst` y crear dos envíos
    // (+ dos PaymentIntents) — el aislamiento serializable aborta a uno por conflicto de
    // lectura/escritura. La creación del PaymentIntent (Stripe) queda FUERA de la tx a
    // propósito (A2/BE-7: no bloquear una conexión de DB en una llamada de red; el rollback
    // compensatorio borra la ShipmentRequest si Stripe falla). Nota: el índice único parcial
    // sobre ShipmentItem.inventoryItemId (defensa en profundidad) queda como deuda BE-42.
    const runTx = () => runSerializable(
      this.prisma,
      async (tx) => {
        // Un item no puede estar en dos envíos activos (re-verificado DENTRO de la tx).
        const active = await tx.shipmentItem.findFirst({
          where: {
            inventoryItemId: { in: inventoryItemIds },
            shipmentRequest: { status: { notIn: ['cancelado', 'entregado'] } },
          },
        });
        if (active) {
          throw BusinessException.conflict(
            'ITEM_IN_ANOTHER_SHIPMENT',
            'Item already in a shipment',
          );
        }
        if (code !== null && customer !== null) {
          return { free: await this.freeWithdrawalInTx(tx, { userId, inventoryItemIds, address, recipientName, feeCents: breakdown.subtotalCents, code, customer, accessories }) };
        }
        // PROJECTION-EXEMPT: return DENTRO de la `$transaction`; el caller (`create`) proyecta a
        // `{ shipmentId, status, breakdown, stripe }` (contrato §5).
        const paid = await tx.shipmentRequest.create({
          data: {
            userId,
            // v1.67 (M-52, contrato §5): NUEVE campos, los MISMOS que `Order.shippingAddressSnapshot`
            // del invitado. `recipientName` se copia de `Address.recipientName` TAL CUAL (jamás de
            // `User.name`). Un snapshot no se reescribe (§5.2): los retiros anteriores conservan ocho.
            addressSnapshot: {
              recipientName,
              line1: address.line1,
              line2: address.line2,
              neighborhood: address.neighborhood,
              city: address.city,
              state: address.state,
              postalCode: address.postalCode,
              country: address.country,
              phone: address.phone,
              // ⭐ v1.81 (M-64): décimo campo (§M4-SHIP.19.5).
              references: address.references,
            },
            status: 'solicitado',
            shippingFeeCents: breakdown.subtotalCents,
            ivaCents: breakdown.ivaCents,
            processingFeeCents: breakdown.processingFeeCents,
            totalCents: breakdown.totalCents,
            // ⭐⭐ D56 / criterio **214** — el envío entra en la convención igual que una carta
            // (§4.44.f, criterio 189): `shippingFeeCents` ES `E` y **lleva su IVA dentro**, así que
            // la fila nace `IVA_INCLUSIVE`. ⛔ Ya no se apila `round(envío × r)` detrás.
            priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
            // §D9 — la comisión de plataforma va DENTRO de `P`: fila nueva = FEE_INCLUDED (`processingFeeCents` = 0). Sin default de BD.
            feeConvention: FEE_CONVENTION_OF_NEW_ROWS,
            items: { create: inventoryItemIds.map((id) => ({ inventoryItemId: id })) },
          },
        });
        // 💰 §BOVEDA-WA-ACC (2.6, BWA-10/17): UN solo `ShipmentRequest` y UN cobro; los accesorios salen de custodia por CAS en
        // ESTA tx serializable (insuficiente ⇒ `409 ACCESSORY_CUSTODY_INSUFFICIENT` y se deshace TODO, cero escrituras).
        if (accessories.length > 0) {
          await withdrawFromCustody(tx, userId, paid.id, accessories);
          await recordWithdrawalBox(tx, paid.id, accessories, breakdown.subtotalCents);
        }
        return { paid };
      },
      { label: 'createShipmentRequest', logger: this.logger },
    );
    // §DSC.6: el genérico y el `not_applicable` cuentan como intento; se anotan FUERA de la tx deshecha (el retiro no escribe nada).
    const created = code !== null ? await this.requireDiscounts().countingAttempts(code, throttleKeys, runTx) : await runTx();
    if (created.free) {
      const f = created.free;
      return { shipmentId: f.row.id, status: 'picking' as const, breakdown: this.zeroWithdrawalBreakdown(breakdown), stripe: null, discount: f.discount };
    }
    const shipment = created.paid as NonNullable<typeof created.paid>;

    // M3: idempotency-key derivada en servidor (`pi-shipment-<id>`); header del cliente = override.
    const idem = idempotencyKey ?? `pi-shipment-${shipment.id}`;

    // A2 (cierra BE-7): PaymentIntent transaccional con la "reserva" (la ShipmentRequest,
    // que bloquea los items vía ITEM_IN_ANOTHER_SHIPMENT). Si Stripe falla tras crearla,
    // compensamos borrando la solicitud (cascada a sus items) para no dejar los items
    // atrapados en un envío nunca cobrado, y devolvemos un error de reintento.
    let pi: { id: string; clientSecret: string };
    try {
      pi = await this.stripe.createPaymentIntent({
        amountCents: breakdown.totalCents,
        metadata: { shipmentId: shipment.id, userId, kind: 'shipment' },
        idempotencyKey: idem,
      });
    } catch (e) {
      // 💰 §BOVEDA-WA-ACC: con accesorios, las unidades vuelven a custodia ANTES de borrar el envío (FK `Restrict` de sus líneas).
      if (accessories.length > 0) {
        await this.prisma
          .$transaction(async (tx) => {
            await lockShipmentWithBundles(tx, shipment.id); // §2.6i: paquete → retiro
            await returnWithdrawnToCustody(tx, shipment.id, new Date());
            await tx.shipmentVaultAccessoryLine.deleteMany({ where: { shipmentRequestId: shipment.id } });
            await tx.shipmentRequest.delete({ where: { id: shipment.id } });
          })
          .catch(() => undefined);
      } else {
        await this.prisma.shipmentRequest.delete({ where: { id: shipment.id } }).catch(() => undefined);
      }
      throw this.toRetryError(e);
    }

    try {
      // 💰 §RETIRO-PAGO §7: CAS (`solicitado` ∧ PI nulo o el mismo). Si pierde, el retiro se canceló o ya cobra con otro PI mientras
      // Stripe respondía: ⛔ no se entrega `clientSecret`.
      await this.prisma.shipmentRequest.update({
        where: { id: shipment.id, status: 'solicitado', AND: [{ OR: [{ stripePaymentIntentId: null }, { stripePaymentIntentId: pi.id }] }] },
        data: { stripePaymentIntentId: pi.id },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025')) throw e;
      const cur = await this.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: shipment.id } });
      await this.discardPaymentIntent(pi.id);
      throw this.notPayable(cur.status);
    }

    return {
      shipmentId: shipment.id,
      status: 'solicitado' as const,
      breakdown,
      stripe: { paymentIntentId: pi.id, clientSecret: pi.clientSecret },
    };
  }

  /**
   * Prioridad de reporte: settled → in_custody → origin_refunded → not_found. Todos 422 (validación).
   * SEC-H1: `ITEM_NOT_IN_CUSTODY` cubre el intento de re-retirar un item ya `withdrawn`.
   */
  private throwIfIneligible(ineligible: { inventoryItemId: string; reason: string }[]): void {
    if (ineligible.length === 0) return;
    const reasons = new Set(ineligible.map((i) => i.reason));
    const code: ErrorCodeType = reasons.has('ITEM_NOT_SETTLED')
      ? 'ITEM_NOT_SETTLED'
      : reasons.has('ITEM_NOT_IN_CUSTODY')
        ? 'ITEM_NOT_IN_CUSTODY'
        : reasons.has('origin_refunded')
          ? 'ITEM_ORIGIN_REFUNDED'
          : 'NOT_FOUND';
    throw BusinessException.validation(code, 'Some items are not eligible', { ineligible });
  }

  /**
   * 💰 §BOVEDA-LAK (2.1–2.5) — el retiro que se RECOGE en Lak con cita por WhatsApp. Misma elegibilidad que el envío y MISMA tx
   * serializable (anti-doble-retiro + CAS de custodia de los accesorios, `WA_ACC §2.6b`); ⛔ sin dirección, sin cotización de paquetería ni caja,
   * sin PaymentIntent y sin guía: total MX$0.00 y nace `picking` (lo que el webhook hace a un retiro pagado; misma rama que el código que deja 0).
   * `addressSnapshot = {pickup:'lak'}` (sin datos personales). La CHECK `ShipmentRequest_pickup_lak_chk` lo respalda en la base.
   */
  private async createPickup(userId: string, inventoryItemIds: string[], accessories: readonly WithdrawWant[]) {
    await this.assertPickupEnabled();
    const { ineligible } = await this.classifyItems(userId, inventoryItemIds);
    this.throwIfIneligible(ineligible);
    const breakdown = await this.pickupBreakdown();
    const row = await runSerializable(
      this.prisma,
      async (tx) => {
        const active = await tx.shipmentItem.findFirst({
          where: { inventoryItemId: { in: inventoryItemIds }, shipmentRequest: { status: { notIn: ['cancelado', 'entregado'] } } },
        });
        if (active) throw BusinessException.conflict('ITEM_IN_ANOTHER_SHIPMENT', 'Item already in a shipment');
        const now = new Date();
        const created = await tx.shipmentRequest.create({
          data: {
            userId,
            fulfillment: 'pickup_lak',
            addressSnapshot: { pickup: 'lak' },
            status: 'picking',
            pickingAt: now,
            shippingFeeCents: 0,
            ivaCents: 0,
            processingFeeCents: 0,
            totalCents: 0,
            priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
            feeConvention: FEE_CONVENTION_OF_NEW_ROWS,
            items: { create: inventoryItemIds.map((id) => ({ inventoryItemId: id })) },
          },
          select: { id: true, folio: true },
        });
        // Accesorios y paquete de energías: el MISMO CAS de custodia que el envío (insuficiente ⇒ `409 ACCESSORY_CUSTODY_INSUFFICIENT`, cero escrituras).
        if (accessories.length > 0) await withdrawFromCustody(tx, userId, created.id, accessories);
        return created;
      },
      { label: 'createPickupShipmentRequest', logger: this.logger },
    );
    // POST-commit y best-effort: «Cómo recoger» (idempotente por retiro). ⛔ Un fallo de correo no deshace el retiro.
    await this.pickup?.sendHowToForShipment(row.id);
    return {
      shipmentId: row.id,
      status: 'picking' as const,
      breakdown,
      stripe: null,
      fulfillment: 'pickup_lak' as const,
      pickup: vaultPickupDtoOf({ fulfillment: 'pickup_lak', status: 'picking', folio: row.folio }, null),
    };
  }

  /**
   * 💰 v1.110⟨descuentos⟩ (§DSC.8, P-DSC-3 = a) — el retiro con código de envío gratis, DENTRO de la tx serializable de
   * `create` (tras el anti-doble-envío): candado del código, conteos, retiro y uso. Total MX$0.00, ⛔ sin PaymentIntent,
   * nace en `picking` (lo que hoy hace el webhook) y el uso se CONSUME aquí (no hay cobro que esperar). `%`/monto ⇒
   * `WITHDRAWAL_ONLY_FREE_SHIPPING`; mínimo o tipos ⇒ `WITHDRAWAL_FILTERED`; todo `422` deshace la tx (cero escrituras).
   * La guía la paga la tienda y entra al P&L como hoy (`shippingCostCents`); el ingreso del retiro es 0.
   */
  private async freeWithdrawalInTx(
    tx: Prisma.TransactionClient,
    w: {
      userId: string;
      inventoryItemIds: string[];
      address: Address;
      recipientName: string;
      feeCents: number;
      code: string;
      customer: DiscountCustomer;
      accessories?: readonly WithdrawWant[];
    },
  ) {
    const now = new Date();
    const applied = await this.requireDiscounts().applyInTx(tx, { code: w.code, customer: w.customer, now, price: (terms) => withdrawalPriceOf(terms, w.feeCents) });
    const row = await tx.shipmentRequest.create({
      data: {
        userId: w.userId,
        addressSnapshot: this.withdrawalAddressSnapshot(w.address, w.recipientName),
        status: 'picking',
        pickingAt: now,
        shippingFeeCents: 0,
        ivaCents: 0,
        processingFeeCents: 0,
        totalCents: 0,
        shippingWaivedCents: applied.priced.shippingWaivedCents,
        priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
        // §D9 — la comisión de plataforma va DENTRO de `P`: fila nueva = FEE_INCLUDED (`processingFeeCents` = 0). Sin default de BD.
        feeConvention: FEE_CONVENTION_OF_NEW_ROWS,
        items: { create: w.inventoryItemIds.map((id) => ({ inventoryItemId: id })) },
      },
      select: { id: true },
    });
    if ((w.accessories?.length ?? 0) > 0) {
      await withdrawFromCustody(tx, w.userId, row.id, w.accessories as readonly WithdrawWant[]);
      await recordWithdrawalBox(tx, row.id, w.accessories as readonly WithdrawWant[], w.feeCents);
    }
    await applied.reserve({ shipmentRequestId: row.id }, 'consumed');
    return { row, discount: applied.discount };
  }

  /** El snapshot de dirección del retiro (v1.67/v1.81): los diez campos, `recipientName` de `Address` tal cual. */
  private withdrawalAddressSnapshot(address: Address, recipientName: string) {
    return {
      recipientName,
      line1: address.line1,
      line2: address.line2,
      neighborhood: address.neighborhood,
      city: address.city,
      state: address.state,
      postalCode: address.postalCode,
      country: address.country,
      phone: address.phone,
      references: address.references,
    };
  }

  /** A2: fallo del proveedor de pago → error de reintento (503); errores de negocio se propagan. */
  private toRetryError(e: unknown): unknown {
    if (e instanceof BusinessException) return e;
    return BusinessException.retriable(
      'PAYMENT_PROVIDER_UNAVAILABLE',
      'Payment provider unavailable; the shipment request was rolled back. Please retry.',
    );
  }

  /**
   * SEC-C1: proyección de CLIENTE. Allowlist explícita de los campos que el contrato
   * declara para el comprador (API_CONTRACT §5). Excluye `shippingCostCents` (costo
   * interno del carrier / dato de margen, marcado "no se expone al cliente" en §M4) y
   * cualquier campo no declarado. Es allowlist (no denylist/omit) a propósito: si el
   * modelo gana un campo interno futuro, NO se filtra por accidente. Los endpoints
   * ADMIN (`adminGet`/`adminList`) siguen devolviendo la fila cruda con el costo.
   */
  private toClientShipment<
    T extends ShipmentRequest & {
      items: EnrichedShipmentItem[];
      refunds?: PaymentRefund[];
      carrierEvents?: { status: CarrierStatus; occurredAt: Date; branchName: string | null; providerShipmentId: string }[];
      // (la llave de guía de una hecha fuera usa `trackingCarrierCode`, que ya trae `ShipmentRequest`)
    },
  >(s: T, accLines: ClientAccessoryLineDTO[] = [], hideCancel = false) {
    const trackingUrl = providerTrackingUrlOf(s);
    // `_4` §4.5a: un `cancelado` por faltante total sin `order_remaining` `succeeded` se ve «en preparación» (sin motivo de cancelación).
    const status = customerShipmentStatusOf(s.status, hideCancel, s.cancelReason);
    return {
      id: s.id,
      status,
      // §BOVEDA-LAK (3.1/4.3): forma de entrega; `pickup` (dirección + botón de cita por WhatsApp) solo mientras está por recoger; `pickupDeliveredAt` = el comprobante.
      fulfillment: s.fulfillment,
      ...(vaultPickupDtoOf(s) ? { pickup: vaultPickupDtoOf(s) } : {}),
      ...(s.pickupDeliveredAt ? { pickupDeliveredAt: s.pickupDeliveredAt } : {}),
      // §2.6d (BWA-33): motivo de un retiro cancelado por el sistema (`emptied_by_refund`); null en los demás.
      cancelReason: status === 'cancelado' ? (s.cancelReason ?? null) : null,
      // §2.6d (BWA-36): accesorios del retiro con su faltante; ⛔ sin monto mientras no esté reembolsado.
      vaultAccessoryLines: accLines,
      // v1.80 (§M4-SHIP.10) + `_4` §4.5e: lo devuelto sobre el cobro de este retiro (`shipment_fee`) cuenta SOLO `succeeded` (`submitted` delata un faltante en curso).
      refundedCents: (s.refunds ?? []).filter((r) => r.status === 'succeeded').reduce((a, r) => a + r.amountCents, 0),
      addressSnapshot: s.addressSnapshot,
      shippingFeeCents: s.shippingFeeCents,
      ivaCents: s.ivaCents,
      processingFeeCents: s.processingFeeCents,
      totalCents: s.totalCents,
      // §RETIRO-PAGO §8: la convención de la FILA; el detalle deduce con ella la tasa y la leyenda de IVA.
      priceConvention: s.priceConvention,
      carrier: s.carrier,
      trackingNumber: s.trackingNumber,
      // Timestamps por etapa que existen en el modelo (no hay guiaAt; la etapa `guia`
      // se refleja por status + carrier/trackingNumber). API_CONTRACT §5.
      requestedAt: s.requestedAt,
      pickingAt: s.pickingAt,
      shippedAt: s.shippedAt,
      deliveredAt: s.deliveredAt,
      // ⭐ D2e (§19.12, PS-88/PS-89): la liga de rastreo SOLO si Skydropx la dio (ausente si no) y la línea de tiempo pública.
      ...(trackingUrl ? { trackingUrl } : {}),
      timeline: toCustomerTimeline(s.carrierEvents ?? [], { ...s, status }),
      // v1.17: items enriquecidos (folio + acabado + carta) para la vista de rastreo.
      items: s.items.map((si) => this.toClientShipmentItem(si)),
    };
  }

  /**
   * v1.17 — ClientShipmentItemDTO (API_CONTRACT §5). Sin costos internos ni PII.
   * v1.80 (§M4-SHIP.10) + `_4` §4.1: `refund` solo con `succeeded` y sin razón (⛔ actor, `failureCode`, componentes).
   * ⛔ `replacement` (v1.80.1/.2) RETIRADO del cliente por la excepción del dueño 2026-12-15 (el panel lo conserva).
   */
  private toClientShipmentItem(si: EnrichedShipmentItem) {
    const card = si.inventoryItem.card;
    // ⭐ v1.94.1⟨sellado-display⟩ (§4.34a.2(E) escape BLOQUEANTE) — `name`/`imageSmallUrl` se resuelven
    // server-side por el resolutor ÚNICO: para un sellado rinden el `SealedProduct` (vivo→snapshot) o
    // «Sellado sin identificar», JAMÁS el `card.name`/arte del single ancla. `productType` viaja al DTO
    // para que el front oculte `card.number` del ancla en sellado (espejo de `GuestTrackingItemDTO`, §4-G).
    // Sin query nueva: `EnrichedShipmentItem.inventoryItem` ya es el `InventoryItem` completo.
    const identity = pieceDisplayIdentityOf(si.inventoryItem);
    // EXCEPCIÓN `_4` §4.1: solo el reembolso `succeeded`, sin razón; ⛔ `replacement` (el reemplazo y el caso «por reponer» son invisibles).
    const rf = si.refund && si.refund.status === 'succeeded' ? si.refund : null;
    return {
      inventoryItemId: si.inventoryItemId,
      folio: si.inventoryItem.folio,
      finish: si.inventoryItem.finish,
      productType: si.inventoryItem.productType,
      card: {
        id: card.id,
        name: identity.name,
        setName: card.set?.name ?? null,
        number: card.number,
        imageSmallUrl: identity.imageSmallUrl,
      },
      refund: rf ? { amountCents: rf.amountCents, refundedAt: (rf.succeededAt ?? rf.submittedAt)?.toISOString() ?? null } : null,
    };
  }

  /**
   * SEC (riesgo #1 de M-25): filtro POSITIVO por `userId = :sessionUser`. Con
   * `ShipmentRequest.userId` nullable, un envío de invitado (`userId=null`) JAMÁS debe aparecer en
   * la lista de nadie; una consulta del tipo `{ userId: { not: X } }` sí lo expondría. La guardia
   * explícita evita además que un `userId` vacío degenere en "traer todo".
   */
  async listMine(userId: string) {
    if (!userId) throw BusinessException.notFound();
    const rows = await this.prisma.shipmentRequest.findMany({
      // rev BSD-1 (censo BSD-B23): redundante con el CHECK `shipment_kind_link` (la fila de entrada lleva `userId` nulo), y
      // a propósito: «Mis envíos» del vendedor nunca muestra su guía de entrada aunque alguien relaje el CHECK.
      where: { ...OUTBOUND_ONLY, userId },
      orderBy: { requestedAt: 'desc' },
      include: CLIENT_SHIPMENT_INCLUDE,
    });
    const acc = await this.clientAccessoryLinesOf(rows.filter((r) => r.orderId === null).map((r) => r.id));
    const hide = await this.orderRemainingPendingOrders(rows.map((r) => r.orderId));
    return { data: rows.map((r) => this.toClientShipment(r, acc.get(r.id) ?? [], r.orderId !== null && hide.has(r.orderId))) };
  }

  async getMine(userId: string, id: string) {
    const shipment = await this.prisma.shipmentRequest.findUnique({
      where: { id },
      include: CLIENT_SHIPMENT_INCLUDE,
    });
    // Comparación de dueño POSITIVA: `null !== :sessionUser` siempre, así que un envío directo de
    // invitado no es legible por ningún cliente (riesgo #1 de M-25).
    if (!userId || !shipment || shipment.userId !== userId) throw BusinessException.notFound();
    const acc = shipment.orderId === null ? await this.clientAccessoryLinesOf([shipment.id]) : new Map<string, ClientAccessoryLineDTO[]>();
    const hide = await this.orderRemainingPendingOrders([shipment.orderId]);
    return this.toClientShipment(shipment, acc.get(shipment.id) ?? [], shipment.orderId !== null && hide.has(shipment.orderId));
  }

  /** `_4` §4.5a: pedidos con un `order_remaining` que aún NO es `succeeded` (una consulta para N envíos). */
  private async orderRemainingPendingOrders(orderIds: (string | null)[]): Promise<Set<string>> {
    const ids = [...new Set(orderIds.filter((x): x is string => x != null))];
    if (ids.length === 0) return new Set();
    const rows = await this.prisma.paymentRefund.findMany({ where: { orderId: { in: ids }, kind: { in: ['order_remaining', 'item_missing'] } }, select: { orderId: true, kind: true, status: true } });
    return new Set(ids.filter((id) => orderRemainingPendingOf(rows.filter((r) => r.orderId === id))));
  }

  /** §2.6d + `_4` §4.3 — las líneas de accesorio de retiros del CLIENTE: nombre, cantidad normal y `refund` solo con dinero movido (`succeeded`). */
  private async clientAccessoryLinesOf(shipmentIds: string[]): Promise<Map<string, ClientAccessoryLineDTO[]>> {
    const out = new Map<string, ClientAccessoryLineDTO[]>();
    if (shipmentIds.length === 0) return out;
    const rows = await this.prisma.shipmentVaultAccessoryLine.findMany({
      // Una línea devuelta al cajón solo se ve si su faltante se reembolsó; las ofrecidas/pendientes no existen para el cliente.
      where: { shipmentRequestId: { in: shipmentIds }, OR: [{ returnedAt: null }, { missingQty: { gt: 0 }, refundState: 'refunded' }] },
      include: { accessory: { select: { name: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    for (const l of rows) {
      let refund: ClientAccessoryLineDTO['refund'] = null;
      if (l.missingQty > 0 && l.refundState === 'refunded') {
        const done = await this.prisma.paymentRefund.findMany({
          where: { idempotencyKey: { in: await missingRefundKeysOf(this.prisma, l.id) }, status: { not: 'failed' } },
          select: { status: true, amountCents: true },
        });
        // Solo con TODO el dinero movido: una fila `requested|submitted` aún no es «Reembolsada».
        if (done.length > 0 && done.every((r) => r.status === 'succeeded')) refund = { state: 'succeeded', refundCents: done.reduce((t, r) => t + r.amountCents, 0) };
      }
      const list = out.get(l.shipmentRequestId) ?? [];
      list.push({ id: l.id, name: l.accessory.name, quantity: l.quantity, refund });
      out.set(l.shipmentRequestId, list);
    }
    return out;
  }

  // ---------------- Admin M4 ----------------

  async adminList(
    status: string | undefined,
    page: number,
    pageSize: number,
    userId?: string,
    kind?: string,
    q?: string,
    actorRole?: Role,
    filters: { labelSource?: string; alert?: string; folio?: string; view?: string } = {},
  ) {
    // rev BSD-1 (censo BSD-B23): la lista admin de envíos NO incluye la guía de ENTRADA del buylist (§BSD.4.2); sin esto,
    // `?kind=vault_withdrawal` (= `orderId` nulo) la devolvería.
    const where: Prisma.ShipmentRequestWhereInput = { ...OUTBOUND_ONLY };
    const and: Prisma.ShipmentRequestWhereInput[] = [];
    // ⭐ v1.80 (§M4-SHIP.10) — `?q=` (gramática de §M3: trim, vacío ≡ ausente, ≤ 200 ⇒ 400): contains
    // insensible OR sobre `Order.orderNumber`, `Order.guestEmail`, `User.name`/`User.email` (del retiro Y de la
    // orden), `addressSnapshot.recipientName` (ruta JSON, parametrizado) e `id` exacto. ⛔ SQL crudo concatenado.
    const qq = (q ?? '').trim();
    if (qq.length > 200) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'q too long (max 200)', { field: 'q' });
    }
    if (qq.length > 0) {
      where.OR = [
        { id: qq },
        { order: { orderNumber: { contains: qq, mode: 'insensitive' } } },
        { order: { guestEmail: { contains: qq, mode: 'insensitive' } } },
        { user: { name: { contains: qq, mode: 'insensitive' } } },
        { user: { email: { contains: qq, mode: 'insensitive' } } },
        { order: { user: { name: { contains: qq, mode: 'insensitive' } } } },
        { order: { user: { email: { contains: qq, mode: 'insensitive' } } } },
        { addressSnapshot: { path: ['recipientName'], string_contains: qq } },
      ];
    }
    // `P-84` — aquí había un `status as never`: valor crudo al `where`, Prisma revienta y el filtro
    // global lo convierte en **`500 INTERNAL`** (medido por HTTP: `?status=banana` ⇒ `500`).
    // Clase **E**: derivado de `ShipmentStatus`.
    const statusFilter = parseEnumFilter('status', status, SHIPMENT_STATUS_FILTER_VALUES);
    // §ENVIOS-ARCHIVO — `?view=` (clase E; fuera de dominio ⇒ 400). `status` explícito GANA sobre `view`; sin `view` explícito,
    // `q`/`folio`/`userId` buscan en `all`; sin nada ⇒ `active` (único cambio de conducta). Aditivo: no toca contadores del tablero.
    const viewFilter = parseEnumFilter('view', filters.view, SHIPMENT_VIEW_FILTER_VALUES);
    const folioGiven = parseFolioFilter(filters.folio) !== undefined;
    // Decisión 2026-12-01 (CA-8): `alert=true` y `labelSource=` sin `view` explícito también buscan en `all`
    // (las alertas viven en `cancelado`, y `in_person` en `entregado`).
    const alertGiven = parseEnumFilter('alert', filters.alert, SHIPMENT_ALERT_FILTER_VALUES) === 'true';
    const labelSourceGiven = parseEnumFilter('labelSource', filters.labelSource, SHIPMENT_LABEL_SOURCE_FILTER_VALUES) !== undefined;
    const searching = qq.length > 0 || folioGiven || !!userId || alertGiven || labelSourceGiven;
    const view: ShipmentView = viewFilter ?? (searching ? 'all' : 'active');
    if (statusFilter) where.status = statusFilter;
    else if (view !== 'all') where.status = { in: [...SHIPMENT_VIEW_STATUSES[view]] };
    // v1.7-admin-users: filtro opcional por ShipmentRequest.userId (simetría con /admin/orders).
    // Nota v1.21: un envío directo de invitado tiene `userId=null`, así que este filtro
    // simplemente no lo devuelve (comportamiento correcto para la ficha 360° de un usuario).
    if (userId) where.userId = userId;
    // v1.21-guest-checkout (§M4): filtro opcional por naturaleza del envío.
    // `EQ-D1` · clase **R**: ausente/vacío ⇒ no filtra; token del dominio ⇒ filtra; fuera de dominio
    // ⇒ `400` (antes se ignoraba en silencio). El `switch` es exhaustivo sobre el dominio ya validado.
    const kindFilter = parseEnumFilter('kind', kind, SHIPMENT_KIND_VALUES);
    if (kindFilter === 'guest_direct_ship') where.orderId = { not: null };
    else if (kindFilter === 'vault_withdrawal') where.orderId = null;
    // ⭐ v1.80.12.12 (§M4-SHIP.19.31.10 pieza 1; §19.7 «filtros nuevos», §19.20.2, §19.30.8 S-GAS-2).
    // `?labelSource=` — clase E (`ShipmentLabelSource`), con la MISMA derivación que `labelSourceOf` (una guía manual
    // anterior a v1.81 tiene número y `labelSource` nulo).
    const labelSourceFilter = parseEnumFilter('labelSource', filters.labelSource, SHIPMENT_LABEL_SOURCE_FILTER_VALUES);
    if (labelSourceFilter === 'skydropx') and.push({ labelSource: 'skydropx' });
    else if (labelSourceFilter === 'in_person') and.push({ labelSource: 'in_person' });
    else if (labelSourceFilter === 'manual') and.push({ OR: [{ labelSource: 'manual' }, { labelSource: null, trackingNumber: { not: null } }] });
    // `?alert=true` — clase L, dominio `true`: `carrierAlert ≠ null ∨ labelAlert ≠ null`, con las MISMAS funciones del DTO.
    if (parseEnumFilter('alert', filters.alert, SHIPMENT_ALERT_FILTER_VALUES) === 'true') and.push({ id: { in: await this.alertShipmentIds() } });
    // `?folio=` — igualdad exacta, `^ENV-\d{6,}$`; fuera de formato ⇒ `400 VALIDATION_ERROR {field:'folio'}`. Admin (SDX-I-6).
    const folio = parseFolioFilter(filters.folio);
    if (folio !== undefined) and.push({ folio });
    if (and.length > 0) where.AND = and;
    const [data, total] = await Promise.all([
      this.prisma.shipmentRequest.findMany({
        where,
        // §ENVIOS-ARCHIVO: más nuevo primero, desempate estable para paginar (`requestedAt` es la fecha de creación del envío).
        orderBy: [{ requestedAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          items: true,
          order: { select: { orderNumber: true, guestEmail: true, fulfillmentMode: true, fulfillment: true, userId: true, shippingFeeCents: true } },
        },
      }),
      this.prisma.shipmentRequest.count({ where }),
    ]);
    const overdue = await this.pickupOverdueOrderIds(data.map((s) => s.orderId), data.filter((s) => s.fulfillment === 'pickup_lak').map((s) => s.id));
    const rows = [];
    for (const s of data) rows.push({ ...this.withAdminKind(s, ShipmentsService.isPickupOverdue(s, overdue)), ...(await this.adminIdentity(s)), ...(await this.labelFieldsOf(s, actorRole ?? null)) });
    return { data: rows, page, pageSize, total };
  }

  /**
   * ⭐ v1.80 (§M4-SHIP.10), aditivo: `customer` (fuente de §M4-SHIP.3; `null` ⇔ invitado), `preparedAt`,
   * `preparedBy`, `missingCount`.
   */
  private async adminIdentity(s: ShipmentRequest & { items: { prepStatus: PreparationItemStatus }[]; order?: { userId: string | null } | null }): Promise<{
    customer: CustomerRefDTO | null;
    preparedAt: string | null;
    preparedBy: { userId: string; name: string | null } | null;
    missingCount: number;
    address: ShipmentAddressStateDTO;
  }> {
    const buyerId = s.userId ?? s.order?.userId ?? null;
    const buyer = buyerId ? await this.prisma.user.findUnique({ where: { id: buyerId }, select: { email: true, name: true, nameSource: true } }) : null;
    const customer: CustomerRefDTO | null = buyerId && buyer ? { userId: buyerId, fullName: customerDisplayName(buyer), email: customerEmailOrBlank(buyer.email, 'Shipments.adminIdentity', buyerId) } : null;
    const preparedBy = s.preparedByUserId
      ? { userId: s.preparedByUserId, name: nullIfBlank((await this.prisma.user.findUnique({ where: { id: s.preparedByUserId }, select: { name: true } }))?.name ?? null) }
      : null;
    return {
      customer,
      preparedAt: s.preparedAt ? s.preparedAt.toISOString() : null,
      preparedBy,
      missingCount: s.items.filter((i) => i.prepStatus === 'missing').length,
      address: await this.addressStateOf(s),
    };
  }

  /**
   * ⭐ v1.80.12 (§M4-SHIP.19.20.1, «lo que ve la pantalla») — `address` del `AdminShipmentDTO` (fila y detalle):
   * `complete` (misma regla que la libreta, sobre el SNAPSHOT), `version` (lo que la pantalla manda como
   * `expectedAddressVersion`) y la ÚLTIMA corrección (el historial entero es la bitácora `shipment.address_corrected`).
   */
  private async addressStateOf(s: ShipmentRequest): Promise<ShipmentAddressStateDTO> {
    let corrected: ShipmentAddressStateDTO['corrected'] = null;
    if (s.addressCorrectedAt && s.addressCorrectedByUserId) {
      const by = await this.prisma.user.findUnique({ where: { id: s.addressCorrectedByUserId }, select: { name: true } });
      corrected = {
        at: s.addressCorrectedAt.toISOString(),
        by: { userId: s.addressCorrectedByUserId, name: nullIfBlank(by?.name ?? null) },
      };
    }
    const missing = shipmentAddressMissing(s.addressSnapshot);
    const snap = (s.addressSnapshot !== null && typeof s.addressSnapshot === 'object' && !Array.isArray(s.addressSnapshot)
      ? s.addressSnapshot
      : {}) as Record<string, unknown>;
    const neighborhoodCheck = await this.requirePostalCodes().neighborhoodCheckOf(snap.postalCode, snap.neighborhood);
    return { complete: missing.length === 0, version: s.addressVersion, corrected, missing, neighborhoodCheck };
  }

  /**
   * ⭐💰 v1.81 D2c — lo de la guía de Skydropx en `AdminShipmentDTO` (fila y detalle): `label` (§19.7), `labelPending` y
   * `labelAlert` (§19.20.2 con §19.27.9 y §19.28.11) y `costAdjustments` (§19.22.4). Lista blanca; ⛔ `labelUrl` no viaja.
   */
  private async labelFieldsOf(s: ShipmentRequest, actorRole: Role | null): Promise<{
    label: ShipmentLabelDTO | null;
    labelPending: LabelPendingDTO | null;
    labelAlert: LabelAlertDTO | null;
    costAdjustments: ShipmentCostAdjustmentDTO[];
    carrierAlert: CarrierAlertDTO | null;
    externalTracking: ExternalTrackingDTO | null;
  }> {
    const chosenByName = s.rateChosenByUserId
      ? nullIfBlank((await this.prisma.user.findUnique({ where: { id: s.rateChosenByUserId }, select: { name: true } }))?.name ?? null)
      : null;
    const adjustments = await this.prisma.shipmentCostAdjustment.findMany({ where: { shipmentRequestId: s.id }, orderBy: [{ chargedAt: 'asc' }, { id: 'asc' }] });
    const costAdjustments: ShipmentCostAdjustmentDTO[] = adjustments.map((a) => ({
      id: a.id,
      kind: a.kind,
      providerChargeType: a.providerChargeType,
      amountCents: a.amountCents,
      ivaCents: a.ivaCents,
      ivaSource: a.ivaSource,
      netCents: a.amountCents - a.ivaCents,
      chargedAt: a.chargedAt.toISOString(),
      observedAt: a.observedAt.toISOString(),
      note: a.note,
    }));
    let label: ShipmentLabelDTO | null = null;
    if (s.labelSource === 'skydropx') {
      const charged = s.orderId
        ? await this.prisma.order.findUnique({ where: { id: s.orderId }, select: { subtotalCents: true, shippingFeeCents: true, ivaCents: true, ivaRatePct: true, priceConvention: true } })
        : null;
      // ⭐ rev BSD-1 (§BSD.3 «Lo cobrado»): la guía de entrada mide su margen contra la tarifa congelada de la solicitud.
      const inboundSr = isBuylistInbound(s) ? labelSubjectOf(s).sellRequestId : null;
      const chargedNet = charged
        ? netShippingRevenueCents(charged)
        : inboundSr
          ? inboundChargedOf(await this.prisma.sellRequest.findUniqueOrThrow({ where: { id: inboundSr }, select: { offerShippingFeeCents: true, offerGrossCents: true } })).netCents
          : shipmentNetRevenueCents(s);
      label = toShipmentLabelDTO(s, chosenByName, chargedNet, costAdjustments.reduce((t, a) => t + a.netCents, 0));
    }
    let providerReference: string | null = null;
    let uncertainReason: InFlightUncertainReason | null = null;
    if (s.labelProcessingSince) {
      const attempt = await this.prisma.shipmentLabelAttempt.findUnique({
        where: { shipmentRequestId_since: { shipmentRequestId: s.id, since: s.labelProcessingSince } },
        select: { providerReference: true },
      });
      providerReference = attempt?.providerReference ?? null;
      const uncertain = await this.prisma.auditLog.findFirst({
        where: { entityId: s.id, action: 'shipment.label_verify_uncertain', after: { path: ['since'], equals: s.labelProcessingSince.toISOString() } },
        orderBy: { createdAt: 'desc' },
        select: { after: true },
      });
      const reason = (uncertain?.after as { reason?: string } | null)?.reason;
      uncertainReason = (reason as InFlightUncertainReason | undefined) ?? null;
    }
    const orphan = await this.prisma.auditLog.findFirst({
      where: { entityId: s.id, action: 'shipment.label_orphan', createdAt: { gt: new Date(this.labelClock.now().getTime() - ORPHAN_ALERT_TTL_MS) } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return {
      label,
      labelPending: toLabelPendingDTO(s, chosenByName, providerReference, this.labelCfg.tUnknownMs),
      labelAlert: labelAlertOf(s, this.labelClock.now(), actorRole, { tUnknownMs: this.labelCfg.tUnknownMs, orphanSince: orphan?.createdAt ?? null, uncertainReason }),
      costAdjustments,
      carrierAlert: await this.carrierAlertOf(s),
      externalTracking: await this.externalTrackingFor(s),
    };
  }

  /**
   * ⭐ D2d (§19.3 «Alertas al admin», §19.32.5) — `carrierAlert` del `AdminShipmentDTO`: SOLO si `carrierAlertActive` (el MISMO
   * cuerpo que `?alert=true` y `workQueue.shipping.withCarrierAlert`; ⛔ ninguna segunda definición). `detail` = el del último
   * evento de ESE estado en la guía vigente; `at` = `carrierStatusAt` (la fecha del transportista).
   */
  private async carrierAlertOf(s: ShipmentRequest): Promise<CarrierAlertDTO | null> {
    if (!carrierAlertActive(s) || s.carrierStatus == null) return null;
    const guideKey = guideKeyOf(s);
    const ev = guideKey
      ? await this.prisma.shipmentCarrierEvent.findFirst({
          where: { shipmentRequestId: s.id, providerShipmentId: guideKey, status: s.carrierStatus },
          orderBy: [{ occurredAt: 'desc' }, { observedAt: 'desc' }],
          select: { detail: true },
        })
      : null;
    return { status: s.carrierStatus, detail: ev?.detail ?? null, at: (s.carrierStatusAt ?? s.carrierPolledAt ?? s.requestedAt).toISOString() };
  }

  /**
   * `?alert=true` (§19.20.2 «Filtro y tablero»): los envíos con `carrierAlert ≠ null ∨ labelAlert ≠ null` = `alertShipmentIdsOf`
   * (`shipping-work-queue.ts`), la unión de `carrierAlertShipmentIds` y `labelAlertShipmentIds` — los MISMOS cuerpos que cuenta
   * el tablero y que pintan el DTO (`carrierAlertActive`, `labelAlertOf`). ⛔ Ninguna segunda definición en SQL.
   */
  private async alertShipmentIds(): Promise<string[]> {
    // C-TL-1 (gate techlead sobre 31af0883): la UNIÓN de los dos cuerpos que cuenta el tablero (`shipping-work-queue.ts`), con el
    // MISMO reloj y el MISMO `tUnknownMs` que el DTO. ⛔ Ninguna consulta ancha aquí.
    return alertShipmentIdsOf(this.prisma, this.labelClock.now(), this.labelCfg.tUnknownMs);
  }

  /**
   * ⭐💰 v1.81 D2c — `lastLabelRelease` (§19.27.9, solo detalle): la última `shipment.label_released` de las últimas 24 h si
   * el envío quedó «preparado sin guía»; si no, `null`. ⛔ Sin importes.
   */
  private async lastLabelReleaseOf(s: ShipmentRequest): Promise<{ at: string; via: string } | null> {
    if (s.labelSource !== null || s.labelProcessingSince !== null) return null;
    const r = await this.prisma.auditLog.findFirst({
      where: { entityId: s.id, action: 'shipment.label_released', createdAt: { gt: new Date(this.labelClock.now().getTime() - 24 * 60 * 60 * 1000) } },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, after: true },
    });
    if (!r) return null;
    return { at: r.createdAt.toISOString(), via: String((r.after as { via?: string } | null)?.via ?? 'manual') };
  }

  /** §R.5 — el destinatario del envío (el MISMO cuerpo que los avisos), para `address_to.email` de la compra (T.11). */
  async recipientEmailOf(shipment: Pick<ShipmentRequest, 'id' | 'userId' | 'orderId'>): Promise<string | null> {
    return (await this.resolveRecipient(shipment))?.email ?? null;
  }

  /** ⭐💰 v1.81 D2c — `AV-4` de una guía de Skydropx (`setTrackingFromProvider`): el MISMO sello y la misma plantilla que `setTracking`. */
  async notifyLabelCaptured(id: string): Promise<void> {
    const row = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (!row || !row.carrier || !row.trackingNumber) return;
    await this.claimAndNotify(id, 'trackingNoticeSentAt', 'AV-4', row, (l, p) =>
      shipmentGuideTemplate(
        { ...p, carrier: row.carrier as string, trackingNumber: row.trackingNumber as string, trackingUrl: providerTrackingUrlOf(row) },
        l,
      ),
    );
  }

  /**
   * ⭐ D2e (§19.12, §19.3 paso 5) — `AV-17`/`AV-18`/`AV-19`: el proveedor REAL del puerto `CARRIER_NOTICES`. `applyCarrierStatus`
   * decide QUÉ hecho ocurrió (evento nuevo, post-commit); aquí se SELLA y se manda (el mismo `claimAndNotify` de §R: sin
   * destinatario no se quema el sello; un fallo de correo no se propaga):
   *  - `AV-17` (`delivered`): sello `deliveredNoticeSentAt` con `labelSource='skydropx'` en el `WHERE` (y el CHECK) — una vez.
   *  - `AV-18` (`delivered_to_branch`): sello `branchNoticeSentAt` — una vez por envío.
   *  - `AV-19` (`delivery_attempt`): `lastDeliveryAttemptAt` reclamado con `IS NULL OR < occurredAt` y escrito con el
   *    `occurredAt` del intento ⇒ uno por intento, nunca dos por el mismo evento.
   */
  async notifyCarrierNotice(id: string, notice: CarrierNotice, event: CarrierNoticeEvent): Promise<void> {
    const row = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (!row || !hasTrackedGuide(row)) return;
    const base = { carrier: row.carrier, trackingNumber: row.trackingNumber, trackingUrl: providerTrackingUrlOf(row) };
    if (notice === 'AV-17') {
      const carrierStatusAt = row.carrierStatus === 'delivered' && row.carrierStatusAt ? row.carrierStatusAt : event.occurredAt;
      await this.claimAndNotify(
        id,
        {
          where: {
            deliveredNoticeSentAt: null,
            ...(row.labelSource === 'skydropx' ? { labelSource: 'skydropx' as const } : { labelSource: 'manual' as const, trackingCarrierCode: { not: null } }),
          },
          column: 'deliveredNoticeSentAt',
          value: new Date(),
        },
        notice,
        row,
        (l, p) => shipmentDeliveredTemplate({ ...p, ...base, carrierStatusAt }, l),
      );
      return;
    }
    if (notice === 'AV-18') {
      await this.claimAndNotify(id, { where: { branchNoticeSentAt: null }, column: 'branchNoticeSentAt', value: new Date() }, notice, row, (l, p) =>
        shipmentAtBranchTemplate({ ...p, ...base, branchName: event.branchName }, l),
      );
      return;
    }
    await this.claimAndNotify(
      id,
      {
        where: { OR: [{ lastDeliveryAttemptAt: null }, { lastDeliveryAttemptAt: { lt: event.occurredAt } }] },
        column: 'lastDeliveryAttemptAt',
        value: event.occurredAt,
      },
      notice,
      row,
      (l, p) => shipmentDeliveryAttemptTemplate({ ...p, ...base, attemptAt: event.occurredAt }, l),
    );
  }

  /**
   * ⭐ rev BSD-1 (§BSD.4.2, BSD-B24) — las rutas SOLO de salida (`refresh-tracking`, `prep-items`, `prepared`, `PATCH status`,
   * `POST tracking`) responden `404 NOT_FOUND` con el id de una guía de ENTRADA: para ellas no existe. Inexistente ⇒ sigue al
   * verbo (que da su propio `404`).
   */
  async assertOutboundRoute(id: string): Promise<void> {
    const head = await this.prisma.shipmentRequest.findUnique({ where: { id }, select: LABEL_SUBJECT_SELECT });
    if (head && isBuylistInbound(head)) throw BusinessException.notFound();
  }

  async adminGet(id: string, actor?: { id: string; role: Role }, labelOptionsFor?: (actor: { id: string; role: Role }, shipmentId: string) => Promise<LabelOptionsDTO>) {
    const shipment = await this.prisma.shipmentRequest.findUnique({
      where: { id },
      include: {
        items: { include: { inventoryItem: { include: { card: true, location: true } } } },
        order: { select: { orderNumber: true, guestEmail: true, fulfillmentMode: true, fulfillment: true, userId: true, shippingFeeCents: true } },
      },
    });
    if (!shipment) throw BusinessException.notFound();
    // 💰 v1.86⟨accesorios⟩ (§AC.9, §AC.7): renglones de accesorio (el MISMO cuerpo que la hoja y los verbos) y la caja.
    // (Lectura aparte: el `order` del detalle conserva su forma de siempre.)
    const directPrep =
      shipment.orderId && shipment.order?.fulfillmentMode === 'direct_ship'
        ? await this.requirePrep().buildView(this.prisma, (await this.requirePrep().loadRow(this.prisma, id))!)
        : null;
    const accessoryLines = directPrep?.accessoryLines ?? [];
    // ⭐ v1.80 (§M4-SHIP.10) — el detalle gana además `refunds: PaymentRefundDTO[]` e `items[].prepStatus/missingReason`.
    const refundRows = await this.prisma.paymentRefund.findMany({
      where: { OR: [{ shipmentRequestId: id }, { shipmentItem: { shipmentRequestId: id } }] },
      orderBy: { createdAt: 'asc' },
    });
    const requesterIds = [...new Set(refundRows.map((r) => r.requestedByUserId))];
    const requesters = requesterIds.length ? await this.prisma.user.findMany({ where: { id: { in: requesterIds } }, select: { id: true, name: true } }) : [];
    const names = new Map(requesters.map((u) => [u.id, nullIfBlank(u.name)]));
    const refunds: PaymentRefundDTO[] = refundRows.map((r) => RefundLedgerService.toDto(r, names.get(r.requestedByUserId) ?? null));
    const overdueDetail = await this.pickupOverdueOrderIds([shipment.orderId], shipment.fulfillment === 'pickup_lak' ? [shipment.id] : []);
    return {
      ...this.withAdminKind(shipment, ShipmentsService.isPickupOverdue(shipment, overdueDetail)),
      // ⭐ rev BSD-1 (§BSD.5): `inbound` solo en la guía de ENTRADA (`null` en salida).
      inbound: await this.inboundOf(shipment),
      ...(await this.adminIdentity(shipment)),
      ...(await this.labelFieldsOf(shipment, actor?.role ?? null)),
      lastLabelRelease: await this.lastLabelReleaseOf(shipment),
      ...(actor && labelOptionsFor ? { labelOptions: await labelOptionsFor(actor, id) } : {}),
      refunds,
      items: shipment.items.map((si) => ({ ...si, prepStatus: si.prepStatus, missingReason: si.missingReason })),
      accessoryLines,
      box: shipment.orderId === null ? shipmentBoxOf({ shippingBoxSnapshot: shipment.boxSnapshot, shippingBoxReview: shipment.boxReview }) : shipmentBoxOf(directPrep?.shipment.order),
    };
  }

  /**
   * ⭐ rev BSD-1 (§BSD.5) — `AdminShipmentDTO.inbound` de la guía de ENTRADA: la solicitud, el nombre de la cuenta del vendedor
   * (SUGERENCIA para `recipientName`; ⛔ nunca se escribe solo), la tarifa que se le descuenta, lo que se asegura y el destino
   * (la tienda, `skydropx_origin_snapshot`, solo lectura). `null` en salida.
   */
  private async inboundOf(s: ShipmentRequest): Promise<InboundShipmentBlockDTO | null> {
    if (!isBuylistInbound(s)) return null;
    const sellRequestId = labelSubjectOf(s).sellRequestId as string;
    const sr = await this.prisma.sellRequest.findUniqueOrThrow({
      where: { id: sellRequestId },
      select: { offerShippingFeeCents: true, offerGrossCents: true, user: { select: { name: true } } },
    });
    const o = ((await this.settings.get<OriginSnapshotDial>(SettingKey.SKYDROPX_ORIGIN_SNAPSHOT)) ?? {}) as NonNullable<OriginSnapshotDial>;
    const t = (v: string | null | undefined) => (typeof v === 'string' ? v : '');
    return {
      sellRequestId,
      sellerName: sr.user?.name ?? '',
      offerShippingFeeCents: sr.offerShippingFeeCents ?? 0,
      offerGrossCents: sr.offerGrossCents ?? 0,
      destination: { name: t(o.name), street1: t(o.street1), postalCode: t(o.postalCode), state: t(o.areaLevel1), city: t(o.areaLevel2), neighborhood: t(o.areaLevel3) },
    };
  }

  /** §LAK / §BOVEDA-LAK: ¿lleva la marca de 30 días sin recoger? Retiro que se recoge ⇒ por su id; pedido ⇒ por el id del pedido. */
  private static isPickupOverdue(s: { id: string; orderId: string | null; fulfillment: OrderFulfillment }, marks: Set<string>): boolean {
    return s.fulfillment === 'pickup_lak' ? marks.has(s.id) : s.orderId != null && marks.has(s.orderId);
  }

  /**
   * §LAK: ids de pedido con la marca `OrderNotice kind='pickup_overdue'` — UNA consulta por página (sin N+1).
   * §BOVEDA-LAK (3.5): el retiro de bóveda que se recoge lleva la suya, `kind='vpickup_overdue'` con `orderId = ShipmentRequest.id`.
   */
  private async pickupOverdueOrderIds(orderIds: (string | null)[], vaultShipmentIds: string[] = []): Promise<Set<string>> {
    const ids = [...new Set(orderIds.filter((x): x is string => x != null))];
    const out = new Set<string>();
    if (ids.length > 0) {
      const rows = await this.prisma.orderNotice.findMany({ where: { orderId: { in: ids }, kind: 'pickup_overdue' }, select: { orderId: true } });
      for (const r of rows) out.add(r.orderId);
    }
    // Una segunda consulta SOLO si la página trae retiros que se recogen (sin ellos, la forma de siempre: una consulta, sin N+1).
    if (vaultShipmentIds.length > 0) {
      const rows = await this.prisma.orderNotice.findMany({ where: { orderId: { in: vaultShipmentIds }, kind: 'vpickup_overdue' }, select: { orderId: true } });
      for (const r of rows) out.add(r.orderId);
    }
    return out;
  }

  /**
   * v1.21-guest-checkout (§M4, ADITIVO): la cola de M4 pasa a tener DOS tipos de envío. `kind` se
   * DERIVA de `orderId == null` (discriminador único); `orderNumber`/`guestEmail`/`recipientName`
   * dan al operador el contexto del pedido de invitado. Back-office protegido por rol: el correo
   * es dato de contacto operativo (mismo criterio que `AdminSellerRef.email` de §M5).
   */
  private withAdminKind<
    T extends ShipmentRequest & {
      order?: {
        orderNumber: string | null;
        guestEmail: string | null;
        fulfillmentMode: FulfillmentMode;
        fulfillment?: OrderFulfillment;
        shippingFeeCents?: number;
      } | null;
    },
  >(s: T, pickupOverdue = false) {
    const snapshot = (s.addressSnapshot ?? {}) as { recipientName?: string };
    const { order } = s;
    return {
      ...toAdminShipmentRow(s),
      // v1.21.2 (D4): `orderId == null` ⇒ retiro de bóveda; con orden vinculada, el `kind` se
      // resuelve LEYENDO `Order.fulfillmentMode` (nunca asumiendo `direct_ship` por tener orderId).
      // ⭐ rev BSD-1 (BSD-1.3 punto 2): la guía de ENTRADA del buylist ⇒ `buylist_inbound` (la decide `label-subject.ts`).
      kind: adminKindOf(s, () =>
        s.orderId == null ? ('vault_withdrawal' as const) : this.kindForFulfillment(order?.fulfillmentMode, s.id),
      ),
      orderNumber: order?.orderNumber ?? undefined,
      // §LAK A.1.4 (anexo, CAMBIOS-BACKEND 1): forma de entrega y marca de 30 días sin recoger (bóveda y pedidos viejos ⇒ `ship`/`false`).
      fulfillment: (s.fulfillment === 'pickup_lak' ? 'pickup_lak' : (order?.fulfillment ?? 'ship')) as OrderFulfillment,
      pickupOverdue,
      // §PERSONA: lo que el cliente PAGÓ de flete (lectura; ⛔ no se reembolsa solo): el pedido directo lo cobra en su `Order`
      // (la fila del envío lleva 0 a propósito); el retiro de bóveda, en la fila del envío.
      shippingFeeChargedCents: s.orderId == null ? s.shippingFeeCents : (order?.shippingFeeCents ?? 0),
      guestEmail: order?.guestEmail ?? undefined,
      recipientName: snapshot.recipientName ?? undefined,
      // ⭐ rev BSD-1 (§BSD.5): `null` en las filas de salida (la lista); el detalle lo llena para la guía de entrada.
      inbound: null as InboundShipmentBlockDTO | null,
    };
  }

  /**
   * v1.21.2 (D4, ARCHITECTURE §4.21d) — ¿este envío fulfilla una orden de ENVÍO DIRECTO?
   *
   * `ShipmentRequest.orderId` responde solo "¿de dónde viene?" (null ⇒ retiro de bóveda). El
   * COMPORTAMIENTO lo decide `Order.fulfillmentMode`, el único discriminador canónico de ruta de
   * fulfillment. El `switch` es EXHAUSTIVO y RUIDOSO: un modo nuevo (p. ej. `pickup_in_store`)
   * **rompe visiblemente aquí**, en el punto exacto donde falta decidir su transición terminal, en
   * vez de comportarse como un envío directo en silencio — que es el peor tipo de fallo.
   *
   * `vault` con `orderId != null` es una combinación IMPOSIBLE por invariante (un pedido a bóveda
   * no genera envío de fulfillment; su retiro nace del cliente y va sin `orderId`): si aparece es
   * corrupción de datos y se trata como error, NO se "arregla" en silencio.
   */
  private async isDirectShipFulfillment(shipment: ShipmentRequest): Promise<boolean> {
    if (shipment.orderId == null) return false; // retiro de bóveda
    const order = await this.prisma.order.findUnique({
      where: { id: shipment.orderId },
      select: { fulfillmentMode: true },
    });
    return this.kindForFulfillment(order?.fulfillmentMode, shipment.id) === 'guest_direct_ship';
  }

  /** Traduce `fulfillmentMode` → `kind` de §M4. Lanza ante un modo no soportado (D4). */
  private kindForFulfillment(
    mode: FulfillmentMode | undefined,
    shipmentId: string,
  ): 'guest_direct_ship' {
    switch (mode) {
      case 'direct_ship':
        return 'guest_direct_ship';
      case 'vault':
      case undefined:
      default: {
        const seen = mode ?? 'ORDEN_INEXISTENTE';
        this.logger.error(
          `ShipmentRequest ${shipmentId} tiene orderId pero su orden es '${seen}': combinación ` +
            'imposible por invariante (un pedido a bóveda no genera envío de fulfillment). Es ' +
            'corrupción de datos o un modo de fulfillment nuevo sin terminal definida.',
        );
        throw BusinessException.conflict(
          'CONFLICT',
          `Unsupported fulfillmentMode for shipment ${shipmentId}: ${seen}`,
        );
      }
    }
  }

  /**
   * ⭐⭐ **«Pedidos a preparar» — la cola del operador (API_CONTRACT §M4-PREP, v1.78).**
   *
   * **Qué cambió y qué NO.** La ruta (`GET /admin/shipments/picking-list`) y su guard
   * (`@Roles(vault_operator, super_admin)`) son los de siempre; lo único que cambia es el **DTO
   * proyectado**: deja de ser una lista PLANA de piezas ordenada por ubicación
   * (`{shipmentId, inventoryItemId, folio, location}`) y pasa a ser una **hoja de trabajo AGRUPADA
   * por pedido** (`PreparationOrderDTO[]`, **un elemento = UN envío/pedido**). Es el cambio de menor
   * radio de estallido: no toca ruteo, ni permisos, ni la máquina de estados.
   *
   * ⛔ **CERO schema.** Todo lo que despliega esta cola es proyección de columnas que YA existen
   * (`Card`+`CardSet`, `InventoryItem`, `VaultLocation`, `Order.fulfillmentMode`/`orderNumber`,
   * `ShipmentRequest.addressSnapshot`, `User.name`). Ni una migración, ni una columna, ni una cola.
   *
   * **Fix QA #3, intacto:** SOLO envíos ya liquidados (`status='picking'`). Un envío `solicitado` no
   * está pagado (solo avanza a `picking` tras `payment_intent.succeeded`) y preparar un retiro no
   * cobrado es justo lo que ese filtro existe para impedir.
   *
   * **Orden (CA #9):** pedidos por `requestedAt` **asc** — lo más viejo primero, lo pone el motor.
   * Las cartas DENTRO del pedido van por ubicación (asignadas ordenadas, `unassigned` al final), que
   * conserva el beneficio de «caminar por ubicación» que daba la lista plana de hoy.
   *
   * ### Dos fuentes, dos cubetas (v1.79, §M4-VAULT.3)
   * `ship`: los `ShipmentRequest` en `picking` — todos son físicamente un ENVÍO a domicilio (retiro de
   * bóveda con `orderId == null`, o envío directo con `fulfillmentMode='direct_ship'`). `vault`: las
   * colocaciones `VaultPlacement` pendientes que nace el settle de una orden `vault`, proyectadas por
   * `loadVaultQueue` (`modules/vault/`). ⚠️ Hasta v1.78 este comentario decía que `?destination=vault`
   * devolvía VACÍO: dejó de ser cierto con M-59 (lo señaló el techlead sobre db7d1c2).
   *
   * @param date filtro de día sobre `requestedAt` (se conserva tal cual de la versión anterior).
   * @param destination §0-Q (misma doctrina que `?kind=`): ausente/vacío ⇒ ambas cubetas; token del
   *   dominio ⇒ filtra; cualquier otra cosa ⇒ `400 VALIDATION_ERROR` con
   *   `details:{field:'destination', allowed:['vault','ship']}` **antes de tocar Prisma**.
   */
  async pickingList(date?: string, destination?: string, fulfillment?: string) {
    // §0-Q PRIMERO: un token fuera de dominio muere aquí, antes de cualquier consulta.
    const destinationFilter = parseEnumFilter(
      'destination',
      destination,
      PREPARATION_DESTINATION_VALUES,
    );
    // §LAK A.2 (clase E, derivada de `OrderFulfillment`): «Recoger en persona» vs envío. Un retiro de bóveda y una colocación no son ninguno de los dos pedidos.
    const fulfillmentFilter = parseEnumFilter('fulfillment', fulfillment, Object.values(OrderFulfillment) as readonly OrderFulfillment[]);
    const where: Prisma.ShipmentRequestWhereInput = { ...OUTBOUND_ONLY, status: 'picking', ...(fulfillmentFilter === 'pickup_lak' ? { OR: [{ fulfillment: 'pickup_lak' as const }, { order: { fulfillment: 'pickup_lak' as const } }] } : fulfillmentFilter ? { order: { fulfillment: fulfillmentFilter } } : {}) }; // rev BSD-1 (censo BSD-B23)
    const dia = ShipmentsService.parseDayFilter(date);
    if (dia) where.requestedAt = dia;
    const shipments = await this.prisma.shipmentRequest.findMany({
      where,
      // CA #9 — lo más viejo primero. Lo ordena el motor, no el proceso.
      orderBy: { requestedAt: 'asc' },
      include: {
        items: {
          include: {
            inventoryItem: { include: { card: { include: { set: true } }, location: true } },
          },
        },
        order: { include: { user: { select: { id: true, name: true, nameSource: true, email: true } } } },
        user: { select: { id: true, name: true, nameSource: true, email: true } },
      },
    });
    const shipRows: ShipPreparationOrderDTO[] = [];
    const overdue = await this.pickupOverdueOrderIds(shipments.map((sh) => sh.orderId), shipments.filter((sh) => sh.fulfillment === 'pickup_lak').map((sh) => sh.id));
    for (const sh of shipments) shipRows.push(await this.toPreparationOrder(sh, ShipmentsService.isPickupOverdue(sh, overdue)));
    // ⭐ v1.79 (§M4-VAULT.3) — la SEGUNDA fuente: las colocaciones pendientes (cubeta `vault`). La
    // proyección y las reglas (`P`, `customerDrawers`, preparación) viven en `modules/vault/`: esta
    // cola solo LEE. Mismo `?date=` aplicado a `VaultPlacement.createdAt`.
    const vault = fulfillmentFilter ? { rows: [] as Awaited<ReturnType<typeof loadVaultQueue>>['rows'], corruption: null } : await loadVaultQueue(this.prisma, dia);
    if (vault.corruption) {
      // Mismo trato que `vault` + `orderId` en la fuente `ship` (v1.78.2): ⛔ nunca degradar por fila.
      this.logger.error(`«Pedidos a preparar»: ${vault.corruption}. Es corrupción de datos.`);
      throw BusinessException.conflict('CONFLICT', `Corrupt vault placement row: ${vault.corruption}`);
    }
    for (const r of vault.rows) r.items.sort(compareBySetThenNumber);
    // Orden de la cola MEZCLADA (§M4-VAULT.3): `requestedAt` asc; empate exacto ⇒ `ship` antes que
    // `vault`, y dentro de la cubeta por `shipmentId`/`placementId` en unidades de código (§M4P-ORDER).
    // ⛔ No se deja el empate al orden del motor.
    const rows: PreparationOrderDTO[] = [...shipRows, ...vault.rows].sort(
      ShipmentsService.byRequestedAt,
    );
    // ⚠️ El filtro se aplica DESPUÉS de derivar, no en el `where`: `destination` no es una columna,
    // es una lectura de `Order.fulfillmentMode`, y la derivación es también el sitio donde la
    // combinación imposible `vault` + `orderId` se detecta y se denuncia (invariante). Filtrar en
    // SQL por el modo escondería esa corrupción justo en la cubeta donde importa. ⭐ v1.79: y lo
    // mismo con la segunda fuente — `?destination=ship` también rechaza una colocación corrupta.
    const data = destinationFilter ? rows.filter((r) => r.destination === destinationFilter) : rows;
    return { data };
  }

  /** §M4-VAULT.3 — orden de la cola mezclada (ver `pickingList`). */
  private static byRequestedAt(a: PreparationOrderDTO, b: PreparationOrderDTO): number {
    const ta = Date.parse(a.requestedAt);
    const tb = Date.parse(b.requestedAt);
    if (ta !== tb) return ta - tb;
    if (a.destination !== b.destination) return a.destination === 'ship' ? -1 : 1;
    const ia = a.destination === 'ship' ? a.shipmentId : a.placementId;
    const ib = b.destination === 'ship' ? b.shipmentId : b.placementId;
    return ia < ib ? -1 : ia > ib ? 1 : 0;
  }

  /**
   * ⭐ **`I-1` — `?date=` malformado devuelve `400`, ⛔ ya no `500`.**
   *
   * **El defecto, medido por QA por HTTP:** `?date=banana` y `?date=2026-13-45` daban **`500
   * INTERNAL`**. `new Date('banana')` es un `Invalid Date`, que llegaba **crudo al `where`** y hacía
   * reventar a Prisma; el filtro global no mapea ese error. Es **textualmente** lo que el comentario
   * de `P-84` describe 160 líneas más arriba para `?status=` —*un `500` disparable desde la barra de
   * direcciones por cualquiera con sesión admin*— vivo en el eje de al lado. Preexistente a esta
   * reproyección (`git log` sobre el fichero lo confirma), pero la doctrina ya existía y el endpoint
   * es éste.
   *
   * **Conducta, con el precedente de `P-84` / §0-Q punto 1:**
   * - ausente, cadena **vacía** o **solo espacios** ⇒ **no filtra** (`200`, la cola entera). ⛔ Nunca
   *   `400`: un `<input type=date>` que el operador tocó y dejó en blanco manda cadena vacía, y las
   *   dos mitades hacen falta —`if (x)` deja pasar `' '` porque **un espacio es truthy**, y
   *   `x === ''` no lo atrapa porque **un espacio no es la cadena vacía**—.
   * - fecha parseable ⇒ **misma ventana de día que antes, sin cambio alguno** (`[d, d+24h)`).
   * - cualquier otra cosa ⇒ **`400 VALIDATION_ERROR`** con `details.field`, **antes de tocar Prisma**.
   *
   * ⚠️ **`details` = `{ field: 'date' }` y NADA MÁS** (v1.78.2 lo RATIFICA). ⛔ Sin `allowed` —un día
   * del calendario no se enumera, así que la gramática la explica el `message`— y ⛔ sin eco del valor
   * del cliente (§0-Q punto 2). El hermano `common/admin-list-filters.ts` emite `{ [field]: raw }`:
   * ésa es **grafía LEGADA que se congela donde está**, y ⛔ no la hereda un eje que nace hoy.
   * Unificar las dos formas es cambio de §0-Q ⇒ arquitecto (regla 9).
   *
   * ### ⭐⭐ v1.78.2 — el dominio se ESTRECHA a **date-only**, y esto SÍ cambia conducta
   * `new Date(raw)` aceptaba un **datetime ISO completo**, y en un eje que recibe **un día** (el otro
   * extremo lo inventa el endpoint: `+24h`) eso produce una **ventana deslizante que cruza dos días
   * del calendario**: `2026-09-20T14:30Z` ⇒ hasta el **21** a las 14:30. El operador **no puede
   * nombrar lo que le contestaron** y la cola responde en silencio **una pregunta distinta de la que
   * se hizo** — misma familia que el *clamp* silencioso que §0-Q punto 6 prohíbe. En `from`/`to` el
   * datetime sí tiene semántica (el cliente da los DOS extremos); **en un eje de un solo valor, no.**
   * **Coste medido (arquitecto, 2026-09-22): CERO llamadores** — la pantalla no manda `date` y el
   * endpoint es `@Roles(vault_operator, super_admin)`.
   *
   * **Hacen falta LAS DOS comprobaciones, no una:**
   * 1. **gramática** — `DATE_ONLY_RE`, **importada** de `common/admin-list-filters.ts`: la noción de
   *    «date-only» es **UNA** en el repositorio y ⛔ aquí no se escribe una tercera;
   * 2. **calendario** — `2026-13-45` y `2026-02-30` **pasan el `RegExp`**. ⛔ Su rechazo es `400`,
   *    **jamás `200` con lista vacía**: una lista vacía afirma *«ese día no hay nada que preparar»*,
   *    que es responder con un hecho a una pregunta ilegible.
   *
   * ### ⚠️⚠️ Por qué la segunda es un IDA Y VUELTA y no un `isNaN` — la historia, EN PASADO
   *
   * ⭐ **Estado de HOY (v1.78.3, `7b45d69`): el contrato y este método DICEN LO MISMO.** §M4-PREP
   * declara la comprobación normativa como **`d.toISOString().slice(0,10) === token`**, con el orden
   * del `||` y la dependencia del `RegExp` de 4 dígitos escritos. ⛔ **Este método NO desobedece
   * nada**; lo que sigue explica **por qué la norma dice eso**, y se conserva porque la lección es la
   * tabla, no la anécdota.
   *
   * **Lo que pasó (cerrado, `B-TL1`):** la v1.78.2 **prescribía** *«`Number.isNaN(d.getTime())` sobre
   * el `Date` construido cierra la segunda»*, y **aquello era falso para uno de los dos ejemplos que
   * la propia cláusula daba**. Backend cumplió la NORMA (día inexistente ⇒ `400`) desobedeciendo el
   * MECANISMO, el techlead lo declaró bloqueante —*el contrato manda sobre el código, así que el
   * documento autoritativo estaba afirmando que la implementación estaba mal*— y v1.78.3 corrigió el
   * texto. **La medición que lo decidió, que sigue siendo cierta y es lo que hay que recordar**
   * (`node`, 2026-09-22):
   *
   * | entrada | `new Date(\`${t}T00:00:00.000Z\`)` |
   * |---|---|
   * | `2026-13-45` | **Invalid Date** ✅ |
   * | `2026-02-30` | **`2026-03-02`** ⛔ — NO es inválida: **DESBORDA en silencio** |
   * | `2026-04-31` | **`2026-05-01`** ⛔ |
   * | `2026-02-29` (2026 no es bisiesto) | **`2026-03-01`** ⛔ |
   * | `2024-02-29` (sí bisiesto) | `2024-02-29` ✅ — un día real que **debe** aceptarse |
   *
   * Con solo `isNaN`, `?date=2026-02-30` devolvería **`200` con la cola del 2 de marzo**: la cola
   * contestaría **por otro día** sin decirlo — que es **exactamente** el defecto de la ventana
   * deslizante que v1.78.2 acababa de cerrar, entrando por la otra puerta.
   *
   * ⇒ Por eso la comprobación es **ida y vuelta**: se construye el `Date` y se exige que **vuelva a
   * serializar el mismo token**. Acepta los bisiestos reales (`2024-02-29` ✅) y rechaza todo
   * desbordamiento. **Hoy eso ES la norma**, ⛔ ya no una desviación de ella.
   *
   * ⚠️ **Lo que SIGUE ABIERTO, y es la otra mitad de la lección:** el mismo desbordamiento vive en
   * `common/admin-list-filters.ts` (`?from=`/`?to=` de `/admin/buylist` y `/admin/orders`):
   * `from=2026-02-30` filtra por el 2 de marzo con `200`. ⛔ NO se arregla aquí —son otros endpoints
   * con gates aprobados y cambiaría su conducta—: está registrado como **`M4P-DATEOVF`** en
   * `docs/TECH_DEBT.md`, pendiente del arquitecto.
   *
   * **Anclaje UTC y ventana medio abierta `[d, d+24h)`** — la misma convención transversal que §0 fija
   * para `from`/`to` (v1.25.1). ⚠️ Consecuencia aceptada: para el operador en CDMX (UTC−6) ese «día»
   * corre de 18:00 a 18:00 locales. ⛔ **Prohibido que este eje estrene una zona horaria propia**:
   * sería la segunda semántica de «día» del back-office, y la peor clase de segunda — invisible.
   */
  private static parseDayFilter(raw?: string): { gte: Date; lt: Date } | undefined {
    if (raw === undefined || raw === null) return undefined;
    const token = raw.trim();
    // Vacío / solo espacios ≡ ausente. ⛔ Nunca `400`: es lo que manda un `<input type=date>` que el
    // operador tocó y dejó en blanco. Las dos mitades hacen falta — `if (x)` deja pasar `' '`.
    if (token === '') return undefined;
    const d = DATE_ONLY_RE.test(token) ? new Date(`${token}T00:00:00.000Z`) : new Date(NaN);
    // ⚠️ IDA Y VUELTA, no `isNaN` a secas: `2026-02-30` construye un `Date` VÁLIDO (2 de marzo).
    // Ver el docstring — el mecanismo que §M4-PREP sugiere no cierra su propia fila 3.
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== token) {
      throw BusinessException.badRequest(
        'VALIDATION_ERROR',
        'invalid date filter (expected a calendar day as YYYY-MM-DD)',
        { field: 'date' },
      );
    }
    return { gte: d, lt: new Date(d.getTime() + 24 * 3600 * 1000) };
  }

  /** §M4-PREP — proyecta UN `ShipmentRequest` en `picking` a su renglón de «Pedidos a preparar». */
  private async toPreparationOrder(s: PreparationShipmentRow, pickupOverdue: boolean): Promise<ShipPreparationOrderDTO> {
    const destination = this.destinationOf(s);
    const snapshot = ShipmentsService.addressSnapshotOf(s.addressSnapshot);
    // ⭐ v1.80 (§M4-SHIP.3) — la rama `ship` es INTERACTIVA: marcas, disponibilidad, reembolso y el comprador
    // (⛔ no el destinatario) los proyecta `ShipmentPrepService` (un cuerpo con los verbos).
    const prep = this.requirePrep();
    const view = await prep.buildView(this.prisma, s as unknown as Parameters<ShipmentPrepService['buildView']>[1]);
    const customer = prep.customerOf(s as unknown as Parameters<ShipmentPrepService['customerOf']>[0]);
    const items = [...view.items];
    items.sort(compareBySetThenNumber);
    return {
      shipmentId: s.id,
      kind: view.kind,
      orderId: s.orderId,
      orderNumber: nullIfBlank(s.order?.orderNumber),
      destination,
      // §BOVEDA-LAK (3.3): el retiro de bóveda que se recoge también es «Recoger en persona».
      fulfillment: s.fulfillment === 'pickup_lak' ? 'pickup_lak' : (s.order?.fulfillment ?? 'ship'),
      pickupOverdue,
      pickupLak: s.fulfillment === 'pickup_lak' || s.order?.fulfillment === 'pickup_lak',
      requestedAt: s.requestedAt.toISOString(),
      customer,
      shipTo: { ...snapshot, addressCorrected: s.addressCorrectedAt != null },
      preparation: view.preparation,
      items,
      accessoryLines: view.accessoryLines,
      // 💰 §BOVEDA-WA-ACC (2.6, aditivo): los accesorios de un RETIRO de bóveda (sin pedido propio); `[]` en los demás.
      vaultAccessoryLines: s.orderId === null ? await this.vaultAccessoryLinesOf(s.id) : [],
      box: s.orderId === null ? shipmentBoxOf({ shippingBoxSnapshot: s.boxSnapshot, shippingBoxReview: s.boxReview }) : shipmentBoxOf(view.shipment.order),
    };
  }

  /** §BOVEDA-WA-ACC (2.6): las líneas de accesorio de un retiro, con el accesorio VIGENTE (nombre y foto de hoy). Sin devolver a custodia. */
  private async vaultAccessoryLinesOf(shipmentId: string): Promise<VaultAccessoryShipLineDTO[]> {
    const rows = await this.prisma.shipmentVaultAccessoryLine.findMany({
      // `returnedAt` no nulo = devuelta o vaciada; una línea con faltante ofrecido se sigue mostrando (su reembolso está pendiente).
      where: { shipmentRequestId: shipmentId, OR: [{ returnedAt: null }, { missingQty: { gt: 0 }, refundState: { not: 'none' } }] },
      include: { accessory: { select: { id: true, name: true, category: true, energyType: true, photoVersion: true } } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const refundOf = new Map<string, NonNullable<VaultAccessoryShipLineDTO['missingRefund']>>();
    for (const l of rows) {
      if (l.missingQty <= 0 || l.refundState === 'none') continue;
      refundOf.set(l.id, await this.missingRefundOf(l));
    }
    return rows.map((l) => ({
      id: l.id,
      accessoryId: l.accessoryId,
      name: l.accessory.name,
      category: l.accessory.category,
      energyType: l.accessory.energyType,
      photo: l.accessory.photoVersion ? photoDTO(l.accessory.id, l.accessory.photoVersion) : null,
      quantity: l.quantity,
      prepStatus: l.prepStatus,
      missingQty: l.missingQty,
      missingReason: l.missingReason,
      refundState: l.refundState as VaultAccessoryShipLineDTO['refundState'],
      missingRefund: refundOf.get(l.id) ?? null,
    }));
  }

  /**
   * §2.6d (BWA-36) — `GET /admin/vault-accessory-missing?state=offered|refunded|closed`: las líneas de accesorio de retiros con faltante, de
   * retiros en CUALQUIER estado, más antiguas primero. `state` fuera de dominio ⇒ `400` (clase E); por omisión `offered`.
   */
  async adminVaultAccessoryMissing(state: string | undefined, page: number, pageSize: number) {
    const st = parseEnumFilter('state', state, ['offered', 'refunded', 'closed'] as const) ?? 'offered';
    const where: Prisma.ShipmentVaultAccessoryLineWhereInput = { missingQty: { gt: 0 }, refundState: st };
    const [rows, total] = await Promise.all([
      this.prisma.shipmentVaultAccessoryLine.findMany({
        where,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          accessory: { select: { id: true, name: true, photoVersion: true } },
          shipmentRequest: { select: { id: true, folio: true, status: true, user: { select: { id: true, name: true, email: true } } } },
        },
      }),
      this.prisma.shipmentVaultAccessoryLine.count({ where }),
    ]);
    const data = [];
    for (const l of rows) {
      const m = await this.missingRefundOf(l);
      const u = l.shipmentRequest.user;
      data.push({
        shipmentId: l.shipmentRequest.id,
        shipmentFolio: l.shipmentRequest.folio,
        shipmentStatus: l.shipmentRequest.status,
        lineId: l.id,
        accessoryName: l.accessory.name,
        photo: l.accessory.photoVersion ? photoDTO(l.accessory.id, l.accessory.photoVersion) : null,
        missingQty: l.missingQty,
        refundCents: m.refundCents,
        state: m.state,
        lastAttemptFailed: m.lastAttemptFailed,
        customer: { userId: u?.id ?? null, fullName: u?.name ?? null, email: u?.email ?? null },
      });
    }
    return { data, page, pageSize, total };
  }

  /** §2.6d — el monto y el estado del faltante de una línea: `offered` ⇒ el plan vigente; `refunded` ⇒ Σ de las filas NO fallidas del intento; `closed` ⇒ 0 (lo devolvió el total). */
  private async missingRefundOf(l: { id: string; refundState: string; refundAttempt: number; lastAttemptFailed: boolean }): Promise<NonNullable<VaultAccessoryShipLineDTO['missingRefund']>> {
    if (l.refundState === 'offered') {
      // §2.6i: la oferta es VIVA (se calcula en cada lectura; `offerCents` solo es informativo).
      return { refundCents: await liveMissingOfferCents(this.prisma, l.id), state: 'offered', lastAttemptFailed: l.lastAttemptFailed };
    }
    if (l.refundState === 'closed') return { refundCents: 0, state: 'closed', lastAttemptFailed: false };
    const done = await this.prisma.paymentRefund.aggregate({
      where: { idempotencyKey: { in: await missingRefundKeysOf(this.prisma, l.id) }, status: { not: 'failed' } },
      _sum: { amountCents: true },
    });
    return { refundCents: done._sum.amountCents ?? 0, state: 'refunded', lastAttemptFailed: false };
  }

  /**
   * §M4-PREP — `destination` **DERIVADO** del discriminador canónico `Order.fulfillmentMode`
   * (§4.21d); ⛔ no se inventa un campo. Que el modo sea del PEDIDO garantiza **por construcción**
   * que un pedido no mezcla destinos (DECISIÓN #1).
   *
   * - `orderId == null` ⇒ **retiro de bóveda**, que sale físicamente por la puerta ⇒ `'ship'`.
   * - `direct_ship` ⇒ `'ship'`.
   * - `vault` **con** `orderId` presente ⇒ combinación IMPOSIBLE por invariante. Se delega en
   *   `kindForFulfillment`, que es el precedente: **loguea y lanza**, exactamente igual que en la
   *   cola de `/admin/shipments`. ⛔ No se "arregla" en silencio ni se inventa un destino: es
   *   corrupción de datos (o un modo de fulfillment nuevo sin destino decidido) y tiene que verse.
   */
  private destinationOf(s: { id: string; orderId: string | null; order?: PreparationOrderJoin }) {
    if (s.orderId == null) return 'ship' as const;
    // Lanza ante `vault` / modo desconocido / orden inexistente. Su único retorno es directo.
    this.kindForFulfillment(s.order?.fulfillmentMode, s.id);
    return 'ship' as const;
  }

  /**
   * §M4-PREP — `shipTo` desde `ShipmentRequest.addressSnapshot` (`AddressSnapshotDTO`, 9 campos).
   *
   * ⚠️ **Los snapshots legados de 8 campos (anteriores a v1.67) NO tienen `recipientName`** —y un
   * snapshot ⛔ no se reescribe (§5.2)—, así que las tres claves que el contrato declara nullables
   * (`recipientName`, `line2`, `neighborhood`) caen a `null` sin reventar.
   *
   * ⭐ **`B-1`: `opt` normaliza el BLANCO a `null`, no solo la llave ausente.** Una clave presente
   * con `""` o `"   "` es la misma ausencia y ⛔ no puede servirse con otra grafía (v1.78.1).
   *
   * ⚠️ **Las seis restantes siguen cayendo a cadena vacía, y es a propósito:** el contrato las
   * declara `string` (no nullables), así que `null` ahí sería **salirse del tipo publicado**. Una
   * cola de trabajo que explota por un snapshot viejo es peor que una que muestra un hueco. Esas
   * seis son la ÚNICA lista blanca del censo de blancos (`shipments.picking-list.spec.ts`), y ahí
   * queda escrito que su cura es del **contrato**, no de este método.
   */
  private static addressSnapshotOf(
    raw: Prisma.JsonValue,
  ): Omit<ShipPreparationOrderDTO['shipTo'], 'addressCorrected'> {
    const s =
      raw !== null && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : {};
    const str = (k: string): string => (typeof s[k] === 'string' ? (s[k] as string) : '');
    const opt = (k: string): string | null =>
      nullIfBlank(typeof s[k] === 'string' ? (s[k] as string) : null);
    return {
      recipientName: opt('recipientName'),
      line1: str('line1'),
      line2: opt('line2'),
      neighborhood: opt('neighborhood'),
      city: str('city'),
      state: str('state'),
      postalCode: str('postalCode'),
      country: str('country'),
      phone: str('phone'),
      references: opt('references'),
    };
  }

  /** §M4-PREP — una carta del pedido, con su identidad de catálogo y su ubicación. */
  private static toPreparationItem(si: PreparationShipmentItem): PreparationItemDTO {
    const item = si.inventoryItem;
    return {
      shipmentItemId: si.id,
      inventoryItemId: si.inventoryItemId,
      folio: item.folio,
      // Constante 1: un `ShipmentItem` ES una pieza física. ⛔ No hay columna de cantidad y esta
      // rebanada no estrena ninguna.
      quantity: 1,
      card: preparationCardOf(item),
      currentLocation: locationViewOf(item.location),
    };
  }

  // §ORDEN-SET — el orden de las cartas dentro del pedido es `compareBySetThenNumber` (common/set-order.ts):
  // set por fecha desc, número natural, desempates totales. El cajón ya no ordena (se sigue pintando).

  /**
   * ⭐ v1.80 (§M4-SHIP.9) — se QUITA «cancelar» a mano un envío PAGADO: `picking` y `guia` ya no admiten
   * `cancelado` (decisión del dueño 2026-09-29). Se conservan los cierres AUTOMÁTICOS (pago fallido, contracargo,
   * cierre por «no sale nada», `closeShipmentsOnFullRefund`) porque no pasan por esta tabla.
   */
  private static TRANSITIONS: Record<ShipmentStatus, ShipmentStatus[]> = {
    solicitado: ['picking', 'cancelado'],
    picking: ['guia'],
    guia: ['enviado'],
    enviado: ['entregado'],
    entregado: [],
    cancelado: [],
  };

  /**
   * v1.17 — Máquina de estados M4. La ÚNICA escritura persistente del ciclo de retiro
   * sobre el `InventoryItem` es (§RETIRO-SALIDA, 2026-11-19) la salida al pasar a `enviado` (antes `entregado`): cada item
   * de sus `ShipmentItem` pasa `in_custody → withdrawn` (+ InventoryMovement
   * reason='withdrawal'), CONSERVANDO ownerType/ownerUserId/ownershipStatus (histórico
   * intacto). Idempotente: un item ya `withdrawn` no duplica movimiento. Todo en UNA
   * transacción con la actualización del envío. API_CONTRACT §M4, ARCHITECTURE §3.3/§9.
   *
   * ### ⭐⭐ `REL-B` (pentester, ALTA, 2026-09-14) — LA TRANSICIÓN SE RECLAMA, NO SE ESCRIBE
   *
   * **El defecto, medido en vivo por el pentester y reproducido aquí:** este método validaba
   * `TRANSITIONS` sobre una lectura **previa** y después escribía con
   * `update({ where: { id } })` — **sin el estado en el `WHERE`**. Bajo `READ COMMITTED`, N
   * `PATCH {to:'enviado'}` simultáneos leen los N el mismo `guia`, los N pasan la validación, los
   * N escriben y **los N llaman a `notifyStatus`** ⇒ N correos «tu paquete va en camino» por **una
   * sola** transición. *La máquina de estados vivía en un `if` de JavaScript, y un `if` sobre un
   * dato caduco no es una máquina de estados: es una opinión sobre el pasado.*
   *
   * | medición | antes (`0e22415`) | después |
   * |---|---|---|
   * | `AV-5`, 25 tiradas de 10 `PATCH` simultáneos | **25/25 con duplicado** (hasta 10 correos) | **0/25** |
   * | `AV-6`, 25 tiradas de 10 `PATCH` simultáneos | **25/25 con duplicado** (10 correos) | **0/25** |
   * | entrelazado FORZADO (`avisos-sellos`, bloque B) | **ROJO 10/10** | **VERDE 10/10** |
   *
   * **El arreglo es el que ya vivía 130 líneas más abajo** (`setTracking`, `D-AVISO-2`): la
   * precondición **baja al motor**. `updateMany({ where: { id, status: <el que leí> } })` y
   * `count === 1` ⇔ *esta* petición fue la que hizo la transición. Bajo `READ COMMITTED` Postgres
   * re-evalúa el `WHERE` contra la versión ya actualizada de la fila (`EvalPlanQual`) cuando dos
   * `UPDATE` compiten por ella ⇒ **exactamente una** puede ganar.
   *
   * ⭐ **Y el perdedor NO recibe `409` si el envío quedó donde él pedía** (§R.4.c cláusula 4, §M4):
   * relee y, si `status === to`, devuelve **`200` idempotente sin correo**. *Dos operadores que
   * pulsan «Enviar» a la vez querían lo mismo y lo consiguieron;* convertir eso en un error de
   * pantalla castiga al operador por la latencia de la red. `409` solo si quedó en **otro** estado.
   *
   * ⛔ **`notifyStatus` queda DETRÁS de esa reclamación**, así que «quién avisa» dejó de ser una
   * carrera y pasó a ser un hecho del motor. Ver el docstring de `notifyStatus` para el porqué
   * de que `AV-5`/`AV-6` **no estrenen columna de sello**.
   */
  async updateStatus(id: string, to: ShipmentStatus) {
    const shipment = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (!shipment) throw BusinessException.notFound();
    // ⭐ v1.80 (§M4-SHIP.9) — un envío PAGADO no se cancela a mano: `picking|guia` ⇒ 409 con nombre.
    // §BOVEDA-LAK: el retiro que se RECOGE no tiene guía ni paquetería: `guia|enviado` ⇒ 409 (se entrega con «Entregado en persona»); y como NO
    // se pagó nada, sí se puede cancelar desde `picking` (BLK-9: vuelve a custodia solo lo no reembolsado ni faltante, `returnWithdrawnToCustody`).
    const isPickup = shipment.fulfillment === 'pickup_lak';
    // §CONTACTO §3.3: `guia|enviado` se niega mirando el envío Y el pedido; el permiso de cancelar desde `picking` (abajo) sigue
    // siendo SOLO del retiro de bóveda (`isPickup`), que no se pagó.
    if ((to === 'guia' || to === 'enviado') && (await isPickupShipment(this.prisma, shipment))) {
      throw BusinessException.conflict('CONFLICT', `Invalid transition ${shipment.status} -> ${to}: a pickup shipment has no label`);
    }
    if (to === 'cancelado' && (shipment.status === 'picking' || shipment.status === 'guia') && !(isPickup && shipment.status === 'picking')) {
      throw BusinessException.conflict('PAID_SHIPMENT_NOT_CANCELLABLE', 'A paid shipment cannot be cancelled by hand', {
        status: shipment.status,
      });
    }
    const allowed = isPickup && shipment.status === 'picking' ? ['cancelado' as ShipmentStatus] : (ShipmentsService.TRANSITIONS[shipment.status] ?? []);
    // §RETIRO-PAGO §7: la arista `solicitado → picking` de la máquina es SOLO del cobro (o del alta sin costo); el panel solo cancela.
    if (!allowed.includes(to) || (shipment.status === 'solicitado' && to !== 'cancelado')) {
      throw BusinessException.conflict(
        'CONFLICT',
        `Invalid transition ${shipment.status} -> ${to}`,
      );
    }
    // ⭐ v1.80 (§M4-SHIP.9) — cancelar un `solicitado` (no pagado) cancela PRIMERO su PaymentIntent: si Stripe
    // dice que ya está cobrado o en proceso (se desambigua como B3 con `getPaymentIntentStatus`) ⇒ 409, sin
    // escribir. Hoy un `solicitado` cancelado a mano podía cobrarse después y el pago quedaba sin envío.
    if (to === 'cancelado' && shipment.status === 'solicitado' && shipment.stripePaymentIntentId) {
      await this.cancelPaymentIntentOrThrow(shipment.stripePaymentIntentId, shipment.status);
    }
    const data: Prisma.ShipmentRequestUpdateManyMutationInput = { status: to };
    if (to === 'picking') data.pickingAt = new Date();
    if (to === 'enviado') data.shippedAt = new Date();
    if (to === 'entregado') data.deliveredAt = new Date();

    // v1.21-guest-checkout (§M4) — RAMIFICACIÓN OBLIGATORIA por RUTA DE FULFILLMENT (D4): el discriminador es
    // `Order.fulfillmentMode`, NO `orderId != null`. Retiro (§RETIRO-SALIDA): solo `enviado` toca el item (`in_custody →
    // withdrawn`); `entregado` solo las que SIGAN `in_custody` (B1). Directo: `enviado` ⇒ `picking → shipped`; `entregado` ⇒ `shipped → delivered`.
    const isDirectShip = await this.isDirectShipFulfillment(shipment);

    const result = await this.prisma.$transaction(
      async (tx) => {
        // ⭐ v1.80 (§M4-SHIP.5/.6) — el CANDADO DE LA FILA del envío, primera sentencia: serializa con el
        // preparado, la guía, el cierre por reembolso total y el contracargo de un directo.
        // §2.6i: orden único de candados — con accesorios de bóveda, antes el candado de sus paquetes (no-op sin ellos).
        await lockShipmentWithBundles(tx, id);
        // ⭐ v1.80 (§M4-SHIP.6) — las guardas de la guía / enviado, bajo el candado (un cuerpo en `prep`):
        // `SHIPMENT_NOT_PREPARED`, `SHIPMENT_HAS_OPEN_REPLACEMENTS`, `ORDER_NOT_SETTLED` (directo),
        // `WITHDRAWAL_LINE_ORIGIN_REFUNDED` (retiro), `nothing_to_ship` (v1.80.6).
        if ((to === 'guia' || to === 'enviado') && this.prep) {
          await this.prep.assertCanAdvance(tx, id, to);
        }
        // ⭐⭐ `REL-B` — LA PRECONDICIÓN DE ESTADO VIVE EN EL `WHERE`, no en el `if` de arriba. ⭐ v1.80: y
        // `→guia` exige `preparedAt` TAMBIÉN en el `WHERE` (la condición no puede vivir solo en una lectura).
        const claimed = await tx.shipmentRequest.updateMany({
          where: { id, status: shipment.status, ...(to === 'guia' ? { preparedAt: { not: null } } : {}) },
          data,
        });
        if (claimed.count !== 1) {
          // ⭐ §R.4.c cláusula 4 — EL PERDEDOR NO RECIBE `409` SI EL ENVÍO QUEDÓ DONDE PEDÍA.
          const actual = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
          if (actual.status === to) return { gane: false, row: toAdminShipmentRow(actual) };
          if (to === 'guia' && actual.status === 'picking' && actual.preparedAt === null) {
            throw BusinessException.conflict('SHIPMENT_NOT_PREPARED', 'Shipment is not prepared');
          }
          throw BusinessException.conflict('CONFLICT', `Invalid transition ${actual.status} -> ${to}`);
        }
        const updated = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
        // 💰 §BOVEDA-WA-ACC (2.6, BWA-11): retiro cancelado antes de salir ⇒ los accesorios vuelven a custodia (CAS por línea).
        if (to === 'cancelado') await returnWithdrawnToCustody(tx, id, new Date());

        // ⭐💰 v1.81 D2d (§19.3): el movimiento de piezas vive en `movePiecesOnTransition`, el MISMO cuerpo que usa
        // `transitionFromProvider` (sondeo y «Salida de hoy»). Sin cambio de conducta: mismas guardas y movimientos.
        await this.movePiecesOnTransition(tx, id, shipment.userId, to, isDirectShip);
        return { gane: true, row: toAdminShipmentRow(updated) }; // S49-R4
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    // v1.74 (§R) — `AV-5`/`AV-6`, POST-COMMIT y best-effort; avisa el GANADOR del CAS y nadie más.
    if (result.gane) await this.notifyStatus(shipment, to);
    return result.row;
  }

  /**
   * 💰 §BOVEDA-LAK 4.5 (BLK-13..16) — cancelar un retiro que se RECOGE en Lak. Un solo cuerpo para el cliente (`ownerId`) y el
   * staff (`staff`), ambos en `solicitado|picking` (BLK-13b). `won` = este llamado ganó el CAS (el staff audita solo si ganó). Sin dinero (no hubo cobro): ⛔ ni PaymentIntent ni reembolso ni paquetería. Candado de la fila + CAS con la
   * precondición en el `WHERE`; piezas y accesorios no reembolsados ni faltantes vuelven a custodia (`returnWithdrawnToCustody`). Idempotente:
   * ya `cancelado` ⇒ 200 sin efectos ni correo. El correo «Retiro cancelado» sale post-commit, solo al ganador.
   * Ajeno o inexistente ⇒ `404 SHIPMENT_NOT_FOUND`; no `pickup_lak` o fuera de estado ⇒ `409 SHIPMENT_NOT_CANCELABLE`.
   */
  async cancelPickup(id: string, scope: { ownerId: string } | { staff: true }): Promise<{ id: string; status: 'cancelado'; won: boolean }> {
    const notFound = () => BusinessException.notFound('SHIPMENT_NOT_FOUND', 'Shipment not found');
    const notCancelable = (status: string) => BusinessException.conflict('SHIPMENT_NOT_CANCELABLE', 'This shipment cannot be cancelled', { status });
    const allowed: ShipmentStatus[] = ['solicitado', 'picking']; // §4.5 (BLK-13b): cliente y staff, mismos estados
    const result = await this.prisma.$transaction(
      async (tx) => {
        const head = await tx.shipmentRequest.findUnique({ where: { id }, select: { id: true, userId: true, orderId: true } });
        if (!head || ('ownerId' in scope && head.userId !== scope.ownerId)) throw notFound();
        await lockShipmentWithBundles(tx, id);
        const cur = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
        if (cur.fulfillment !== 'pickup_lak') throw notCancelable(cur.status);
        if (cur.status === 'cancelado') return { won: false };
        if (!allowed.includes(cur.status)) throw notCancelable(cur.status);
        const claimed = await tx.shipmentRequest.updateMany({ where: { id, fulfillment: 'pickup_lak', status: { in: allowed } }, data: { status: 'cancelado' } });
        if (claimed.count !== 1) throw notCancelable(cur.status);
        await returnWithdrawnToCustody(tx, id, new Date());
        return { won: true };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    if (result.won) await this.pickup?.sendCancelledForShipment(id);
    return { id, status: 'cancelado', won: result.won };
  }

  /**
   * 💰 §RETIRO-PAGO §1 (docs/API_CONTRACT_RETIRO_PAGO.md) — reanuda el cobro de un retiro sin pagar: el MISMO PaymentIntent y el monto
   * CONGELADO (`totalCents`); ⛔ no recotiza. Sin PI guardado crea UNO (llave `pi-shipment-<id>`) y lo guarda con CAS; el perdedor
   * cancela el suyo y reevalúa. Ningún fallo de Stripe escribe nada.
   */
  async resumePayment(userId: string, id: string): Promise<ShipmentPaymentDTO> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const row = await this.ownWithdrawalHead(userId, id);
      if (!isOutbound(row) || row.orderId !== null || row.fulfillment !== 'ship' || row.status !== 'solicitado') {
        throw this.notPayable(row.status);
      }
      // §7: antes de Stripe, las cartas siguen siendo retirables (la compra pudo deshacerse después del alta).
      const verdict = await this.closeIfUnwithdrawable(row, userId);
      if (verdict === 'closed') throw this.notPayable('cancelado');
      if (verdict === 'processing') return { shipmentId: row.id, totalCents: row.totalCents, stripe: null, state: 'processing' };
      if (verdict === 'changed') continue;
      const piId = row.stripePaymentIntentId;
      if (!piId) {
        const pi = await this.askStripe(() =>
          this.stripe.createPaymentIntent({
            amountCents: row.totalCents,
            metadata: { shipmentId: row.id, userId, kind: 'shipment' },
            idempotencyKey: `pi-shipment-${row.id}`,
          }),
        );
        const claimed = await this.prisma.shipmentRequest.updateMany({
          where: { id, status: 'solicitado', stripePaymentIntentId: null },
          data: { stripePaymentIntentId: pi.id },
        });
        if (claimed.count !== 1) {
          const cur = await this.prisma.shipmentRequest.findUnique({ where: { id }, select: { stripePaymentIntentId: true } });
          if (cur?.stripePaymentIntentId !== pi.id) await this.discardPaymentIntent(pi.id);
        }
        continue;
      }
      const pi = await this.askStripe(() => this.stripe.retrievePaymentIntent(piId));
      const base = { shipmentId: row.id, totalCents: row.totalCents, stripe: null };
      const payable = { ...base, state: 'payable' as const, stripe: { paymentIntentId: pi.id, clientSecret: pi.clientSecret } };
      switch (pi.status) {
        case 'requires_payment_method':
        case 'requires_confirmation':
          return payable;
        case 'requires_action': {
          // `throwOnError`: «no pude leer la ficha» ⛔ nunca se trata como «no hay ficha» (pagaría dos veces).
          const expires = await this.askStripe(() => this.stripe.getPendingVoucherExpiry(piId, { throwOnError: true }));
          return expires ? { ...base, state: 'awaiting_voucher', voucherExpiresAt: expires.toISOString() } : payable;
        }
        case 'canceled':
          if (await this.cancelUnpaidWithdrawal(id, userId, piId)) throw this.notPayable('cancelado');
          continue;
        default: // `processing`, `succeeded`, `requires_capture`: liquida el webhook
          return { ...base, state: 'processing' };
      }
    }
    throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'The payment changed while reading it. Please retry.');
  }

  /**
   * 💰 §RETIRO-PAGO §2 — el DUEÑO cancela su retiro. `pickup_lak` ⇒ `cancelPickup` sin cambios. Envío sin pagar: PRIMERO el PI (fuera
   * de la tx) y luego CAS; ⛔ sin correo ni reembolso (no hubo cobro).
   */
  async cancelMine(userId: string, id: string): Promise<{ id: string; status: 'cancelado' }> {
    let row = await this.ownWithdrawalHead(userId, id);
    if (row.fulfillment === 'pickup_lak') {
      const { won: _won, ...body } = await this.cancelPickup(id, { ownerId: userId });
      return body;
    }
    const done = { id, status: 'cancelado' as const };
    const notCancelable = (status: string) => BusinessException.conflict('SHIPMENT_NOT_CANCELABLE', 'This shipment cannot be cancelled', { status });
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!isOutbound(row) || row.orderId !== null) throw notCancelable(row.status);
      if (row.status === 'cancelado') return done;
      if (row.status !== 'solicitado') throw notCancelable(row.status);
      const piId = row.stripePaymentIntentId;
      if (piId) await this.cancelPaymentIntentOrThrow(piId, row.status);
      if (await this.cancelUnpaidWithdrawal(id, userId, piId)) return done;
      // CAS perdido: normalmente el webhook `canceled` de NUESTRA cancelación ganó y ya devolvió.
      row = await this.ownWithdrawalHead(userId, id);
      if (row.status === 'cancelado') return done;
    }
    throw notCancelable(row.status);
  }

  /**
   * 💰 §RETIRO-PAGO §7 — UN cuerpo para `POST …/payment` y el barrido: si alguna carta del retiro sin pagar ya no es retirable, anula el
   * PI y cancela el retiro entero. PI ya cobrado o en proceso ⇒ `processing` sin escribir (lo resuelve el webhook). Fallo de Stripe ⇒
   * `503`, sin escribir (el barrido reintenta en la siguiente corrida).
   */
  private async closeIfUnwithdrawable(row: ShipmentRequest, userId: string): Promise<'ok' | 'closed' | 'processing' | 'changed'> {
    const cards = await withdrawalCardsVerdict(this.prisma, row.id, userId);
    if (!cards.blocked) return 'ok';
    const piId = row.stripePaymentIntentId;
    if (piId) {
      const captured = (status: string) => status === 'processing' || status === 'succeeded' || status === 'requires_capture';
      let { status } = await this.askStripe(() => this.stripe.retrievePaymentIntent(piId));
      if (captured(status)) return 'processing';
      if (status !== 'canceled') {
        status = await this.askStripe(async () => {
          try {
            return (await this.stripe.cancelPaymentIntent(piId)).status;
          } catch (e) {
            const now = await this.stripe.getPaymentIntentStatus(piId);
            if (now !== null && (now === 'canceled' || captured(now))) return now;
            throw e;
          }
        });
        if (captured(status)) return 'processing';
        if (status !== 'canceled') return 'processing';
      }
    }
    const done = await this.cancelUnpaidWithdrawal(row.id, userId, piId, cards.purchaseUndone ? 'emptied_by_refund' : null);
    return done ? 'closed' : 'changed';
  }

  /**
   * 💰 §RETIRO-PAGO §7 — retiros ya atorados y vías no previstas: el barrido `order-reservation-sweep` (cada 15 min) cierra los envíos
   * `solicitado` con cartas no retirables. Un retiro sano no se toca (solo lecturas, sin Stripe).
   */
  async sweepUnwithdrawableWithdrawals(): Promise<{ closed: number; failed: number }> {
    let closed = 0;
    let failed = 0;
    let after = '';
    for (;;) {
      const rows = await this.prisma.shipmentRequest.findMany({
        where: { ...OUTBOUND_ONLY, status: 'solicitado', fulfillment: 'ship', orderId: null, userId: { not: null }, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: 200,
      });
      for (const row of rows) {
        try {
          if ((await this.closeIfUnwithdrawable(row, row.userId as string)) === 'closed') closed++;
        } catch (e) {
          failed++;
          this.logger.warn(`sweepUnwithdrawableWithdrawals ${row.id}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      if (rows.length < 200) return { closed, failed };
      after = rows[rows.length - 1].id;
    }
  }

  /** §RETIRO-PAGO: ajeno, inexistente, de invitado o de entrada (`userId` nulo) ⇒ `404`, sin llamar a Stripe. */
  private async ownWithdrawalHead(userId: string, id: string): Promise<ShipmentRequest> {
    const row = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (!row || row.userId !== userId) throw BusinessException.notFound('SHIPMENT_NOT_FOUND', 'Shipment not found');
    return row;
  }

  /** §RETIRO-PAGO §2 paso 4: candado + CAS (`solicitado` ∧ el PI leído); solo el ganador devuelve los accesorios a custodia. */
  private cancelUnpaidWithdrawal(id: string, userId: string, paymentIntentId: string | null, cancelReason: 'emptied_by_refund' | null = null): Promise<boolean> {
    return this.prisma.$transaction(
      async (tx) => {
        await lockShipmentWithBundles(tx, id);
        const moved = await tx.shipmentRequest.updateMany({
          where: { id, userId, status: 'solicitado', stripePaymentIntentId: paymentIntentId },
          data: { status: 'cancelado', ...(cancelReason ? { cancelReason } : {}) },
        });
        if (moved.count !== 1) return false;
        await returnWithdrawnToCustody(tx, id, new Date());
        return true;
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }

  private notPayable(status: string): BusinessException {
    return BusinessException.conflict('SHIPMENT_NOT_PAYABLE', 'This shipment is not awaiting payment', { status });
  }

  /** §RETIRO-PAGO §1: cualquier fallo de Stripe ⇒ `503 PAYMENT_PROVIDER_UNAVAILABLE` (reintentable). */
  private async askStripe<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (e) {
      this.logger.warn(`retiro-pago: ${e instanceof Error ? e.message : String(e)}`);
      throw BusinessException.retriable('PAYMENT_PROVIDER_UNAVAILABLE', 'Payment provider unavailable. Please retry.');
    }
  }

  /** Cancela un PI que NO quedó guardado en ningún retiro. Best-effort: nadie tiene su secreto. */
  private async discardPaymentIntent(paymentIntentId: string): Promise<void> {
    try {
      await this.stripe.cancelPaymentIntent(paymentIntentId);
    } catch (e) {
      this.logger.warn(`discardPaymentIntent ${paymentIntentId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  /**
   * ⭐💰 §PERSONA (DECISIONES §PERSONA) — «Entregado en persona»: `picking` (preparado, SIN guía) ⇒ `entregado` con
   * `labelSource='in_person'`. §CONTACTO (CT-10): también `guia` si se recoge y la guía es a mano o sin origen. ⛔ `TRANSITIONS` y `PATCH …/status` no cambian: un cuerpo aparte. Candado de la fila primero;
   * guardas de `assertCanAdvance(…,'enviado')` bajo el candado; CAS con TODA la precondición en el `WHERE`; piezas en la MISMA tx
   * (directo: `picking→shipped` y `shipped→delivered`, `shippedAt` queda NULL; retiro: `in_custody→withdrawn`, una sola vez, §RETIRO-SALIDA).
   * Repetición sobre un envío ya `entregado`+`in_person` ⇒ 200 idempotente (`won:false`, sin correo). El aviso `AV-20` sale
   * POST-COMMIT, best-effort, solo al ganador. No reembolsa nada.
   */
  async deliverInPerson(id: string, actor: { id: string; role: Role }): Promise<{ row: ReturnType<typeof toAdminShipmentRow>; won: boolean; feeChargedCents: number; folio: string | null; deliveredAt: Date | null; orderId: string | null; isDirectShip: boolean }> {
    const shipment = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (!shipment) throw BusinessException.notFound();
    const isDirectShip = await this.isDirectShipFulfillment(shipment);
    const result = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "ShipmentRequest" WHERE id = ${id} FOR UPDATE`;
        const cur = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
        if (cur.status === 'entregado' && cur.labelSource === 'in_person') return { won: false, row: toAdminShipmentRow(cur), feeChargedCents: 0, folio: null, deliveredAt: null };
        // §CONTACTO §3.3 (CT-10): lo que se recoge y ya quedó en `guia` (guía anotada a mano) SÍ se entrega; esa guía no se usa.
        const unusedGuide = cur.status === 'guia' && (await isPickupShipment(tx, cur));
        // `guia` ya es «tiene guía» (compra o captura a mano): el código con nombre, no un CONFLICT genérico.
        if (cur.status === 'guia' && !unusedGuide) throw BusinessException.conflict('SHIPMENT_HAS_LABEL', 'Shipment already has a label or a label purchase in progress');
        if (cur.status !== 'picking' && !unusedGuide) {
          throw BusinessException.conflict('CONFLICT', `Invalid transition ${cur.status} -> entregado`);
        }
        if (cur.preparedAt === null) throw BusinessException.conflict('SHIPMENT_NOT_PREPARED', 'Shipment is not prepared');
        const labelled = unusedGuide ? cur.labelSource !== null && cur.labelSource !== 'manual' : cur.labelSource !== null || cur.trackingNumber !== null;
        if (labelled || cur.providerShipmentId !== null || cur.labelProcessingSince !== null) {
          throw BusinessException.conflict('SHIPMENT_HAS_LABEL', 'Shipment already has a label or a label purchase in progress');
        }
        await this.requirePrep().assertCanAdvance(tx, id, 'enviado');
        const now = new Date();
        const claimed = await tx.shipmentRequest.updateMany({
          where: {
            id,
            status: cur.status,
            preparedAt: { not: null },
            providerShipmentId: null,
            labelProcessingSince: null,
            ...(unusedGuide ? { OR: [{ labelSource: null }, { labelSource: 'manual' }] } : { labelSource: null, trackingNumber: null }),
          },
          data: {
            status: 'entregado',
            ...(unusedGuide ? { carrier: null, trackingNumber: null } : {}),
            deliveredAt: now,
            labelSource: 'in_person',
            // §BOVEDA-LAK (4.3): el sello del comprobante lo pone el servidor, en la MISMA escritura que gana la entrega.
            ...(shipment.fulfillment === 'pickup_lak' ? { pickupDeliveredAt: now, deliveredByUserId: actor.id } : {}),
          },
        });
        if (claimed.count !== 1) throw BusinessException.conflict('CONFLICT', 'Shipment changed; reload and retry');
        // Directo: `picking→shipped` y luego `shipped→delivered`; retiro (§RETIRO-SALIDA): `enviado` saca la pieza
        // (`in_custody→withdrawn`) y `entregado` solo mueve las que sigan `in_custody` (B1). Ambos pasos para los dos modos; la guarda `in_custody` lo hace idempotente.
        await this.movePiecesOnTransition(tx, id, shipment.userId, 'enviado', isDirectShip);
        await this.movePiecesOnTransition(tx, id, shipment.userId, 'entregado', isDirectShip);
        const updated = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
        // «Quién» (QA-PER-AUDIT): la bitácora va en la MISMA tx; si no se puede escribir, no hay entrega a medias y el reintento la hace.
        await tx.auditLog.create({
          data: {
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'shipment.delivered_in_person',
            entityType: 'ShipmentRequest',
            entityId: id,
            // La guía que no se usó queda SOLO aquí (la fila la pierde).
            ...(unusedGuide ? { before: { status: cur.status, labelSource: cur.labelSource, carrier: cur.carrier, trackingNumber: cur.trackingNumber } } : {}),
            after: { to: 'entregado', labelSource: 'in_person' },
          },
        });
        // Flete COBRADO (lectura para AG-25): retiro ⇒ la fila del envío; directo ⇒ la `Order` (la fila lleva 0 a propósito).
        const fee =
          updated.orderId == null
            ? updated.shippingFeeCents
            : ((await tx.order.findUnique({ where: { id: updated.orderId }, select: { shippingFeeCents: true } }))?.shippingFeeCents ?? 0);
        return { won: true, row: toAdminShipmentRow(updated), feeChargedCents: fee, folio: updated.folio ?? null, deliveredAt: now };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    if (result.won && shipment.fulfillment === 'pickup_lak') {
      // §BOVEDA-LAK (4.3): UN correo-comprobante («Entrega registrada») en lugar del AV-20; idempotente por retiro, best-effort.
      await this.pickup?.sendDeliveredForShipment(id);
    } else if (result.won) {
      await this.claimAndNotify(
        id,
        { where: { deliveredNoticeSentAt: null, labelSource: 'in_person' }, column: 'deliveredNoticeSentAt', value: new Date() },
        'AV-20',
        shipment,
        (l, p) => shipmentDeliveredInPersonTemplate(p, l),
      );
    }
    return { ...result, orderId: shipment.orderId, isDirectShip };
  }

  /**
   * El movimiento de las PIEZAS de una transición (§M4, D4 + §M4-SHIP.6 H1 corregida). UN cuerpo: lo usan `updateStatus`
   * (`PATCH …/status`) y `transitionFromProvider` (sondeo de Skydropx y «Salida de hoy»). Directo: `enviado` ⇒
   * `picking → shipped`, `entregado` ⇒ `shipped → delivered`. Retiro (§RETIRO-SALIDA): `enviado`, y `entregado` solo si
   * SIGUEN `in_custody` (B1), del dueño del retiro ⇒ `withdrawn` (⛔ una faltante `lost` jamás). Guardas POSITIVAS en el `WHERE` y movimiento solo con `count = 1`.
   */
  private async movePiecesOnTransition(
    tx: Prisma.TransactionClient,
    id: string,
    shipmentUserId: string | null,
    to: ShipmentStatus,
    isDirectShip: boolean,
  ): Promise<void> {
    if (isDirectShip && (to === 'enviado' || to === 'entregado')) {
      const fromStatus = to === 'enviado' ? 'picking' : 'shipped';
      const toStatus = to === 'enviado' ? 'shipped' : 'delivered';
      // ⭐ v1.80: una faltante ya es `lost/damaged` — se excluye por legibilidad y defensa en profundidad.
      const shipmentItems = await tx.shipmentItem.findMany({
        where: { shipmentRequestId: id, prepStatus: { not: 'missing' } },
        select: { inventoryItemId: true },
      });
      for (const si of shipmentItems) {
        // Guardia POSITIVA + idempotente: solo avanza la pieza que está en el estado previo esperado.
        const moved = await tx.inventoryItem.updateMany({
          where: { id: si.inventoryItemId, status: fromStatus },
          data: { status: toStatus },
        });
        if (moved.count !== 1) continue;
        await tx.inventoryMovement.create({
          data: {
            itemId: si.inventoryItemId,
            fromStatus,
            toStatus,
            // `sale`: la pieza sale por una VENTA con envío directo, no por un retiro de bóveda.
            reason: MovementReason.sale,
            note: `guest shipment ${id} ${to}`,
          },
        });
      }
      return;
    }
    if (!isDirectShip && (to === 'enviado' || to === 'entregado')) {
      // ⭐ §RETIRO-SALIDA (2026-11-19): la pieza de un retiro SALE al ENVIARSE (`enviado`). B1: `entregado` mueve SOLO las que sigan
      // `in_custody` (un retiro viejo que llega a `entregado` sin pasar por la regla nueva); en un retiro nuevo ya salieron ⇒ 0 movimientos
      // (misma guarda en el `WHERE`, movimiento solo con `count = 1`). Desde `enviado` la máquina solo avanza (una devolución física se corrige con un ajuste de inventario).
      // 🔴 v1.80 (§M4-SHIP.6, corrige H1): `withdrawn` SOLO desde `in_custody` del dueño del retiro (guarda en el `WHERE`) y
      // movimiento solo si `count = 1`; una faltante (`lost`, del cliente o de plataforma) ⛔ jamás pasa a `withdrawn`.
      const shipmentItems = await tx.shipmentItem.findMany({
        where: { shipmentRequestId: id, prepStatus: { not: 'missing' } },
        select: { inventoryItemId: true },
      });
      for (const si of shipmentItems) {
        const moved = await tx.inventoryItem.updateMany({
          where: { id: si.inventoryItemId, status: 'in_custody', ownerType: 'customer', ownerUserId: shipmentUserId },
          // Solo cambia `status`; conserva ownerType/ownerUserId/ownershipStatus.
          data: { status: 'withdrawn' },
        });
        if (moved.count !== 1) continue;
        await tx.inventoryMovement.create({
          data: {
            itemId: si.inventoryItemId,
            fromStatus: 'in_custody',
            toStatus: 'withdrawn',
            reason: MovementReason.withdrawal,
            note: `shipment ${id} ${to === 'enviado' ? 'shipped' : 'delivered'}`,
          },
        });
      }
    }
  }

  /**
   * ⭐💰 v1.81 D2d — `transitionFromProvider(tx, id, to)` (API_CONTRACT §M4-SHIP.19.3 paso 5 y §19.9 `departed`): el
   * cuerpo de `updateStatus` para las transiciones que NO pide una persona por `PATCH` sino un hecho del transportista (el
   * sondeo) o el lote de «Salida de hoy». ⚠️ El llamador YA tiene el candado de la fila (`FOR UPDATE`, primera sentencia).
   *  - `enviado`: guardas de §M4-SHIP.6 (`assertCanAdvance(…,'enviado')`, lanzan su `BusinessException`) y CAS
   *    `WHERE status='guia'` ⇒ `count 1`: `shippedAt`, piezas `shipped` (directo); `count 0` ⇒ nada (ya salió).
   *  - `entregado`: si aún está en `guia` ⇒ primero `enviado` (con sus guardas y su AV-5) y luego `entregado`, en la MISMA
   *    tx; CAS `WHERE status='enviado'`; `deliveredAt` lo da el llamador (`max(occurredAt, observedAt)`, SEC-SDX-1).
   * Devuelve qué ganó: el AV-5 lo manda el llamador POST-COMMIT solo si `shipped` (el ganador del CAS y nadie más, REL-B).
   */
  async transitionFromProvider(
    tx: Prisma.TransactionClient,
    id: string,
    to: 'enviado' | 'entregado',
    at: { now: Date; deliveredAt?: Date },
  ): Promise<{ shipped: boolean; delivered: boolean }> {
    const row = await tx.shipmentRequest.findUniqueOrThrow({ where: { id }, select: { status: true, userId: true, orderId: true, fulfillment: true, ...LABEL_SUBJECT_SELECT } });
    // ⭐ rev BSD-1 (§BSD.4.2, I-BSD-6): para «Salida de hoy» y el rastreo una guía de ENTRADA no existe (⛔ `enviado`/
    // `entregado` sobre ella: CHECK `shipment_inbound_status`). Los llamadores ya tratan el `404` como rechazo, sin abortar.
    if (isBuylistInbound(row)) throw BusinessException.notFound();
    let isDirectShip = false;
    if (row.orderId != null) {
      const order = await tx.order.findUnique({ where: { id: row.orderId }, select: { fulfillmentMode: true } });
      isDirectShip = this.kindForFulfillment(order?.fulfillmentMode, id) === 'guest_direct_ship';
    }
    let shipped = false;
    let delivered = false;
    if (row.status === 'guia') {
      // §CONTACTO §3.3: «Salida de hoy» y el rastreo tampoco marcan `enviado` algo que se recoge (dato anterior con guía a mano).
      if (await isPickupShipment(tx, row)) throw BusinessException.conflict('CONFLICT', PICKUP_HAS_NO_LABEL);
      // D-1 (gate techlead sobre 31af0883): sin `ShipmentPrepService` la guarda NO se salta — falla ruidoso.
      await this.requirePrep().assertCanAdvance(tx, id, 'enviado');
      const moved = await tx.shipmentRequest.updateMany({ where: { id, status: 'guia' }, data: { status: 'enviado', shippedAt: at.now } });
      if (moved.count === 1) {
        shipped = true;
        await this.movePiecesOnTransition(tx, id, row.userId, 'enviado', isDirectShip);
      }
    }
    if (to === 'entregado') {
      const done = await tx.shipmentRequest.updateMany({
        where: { id, status: 'enviado' },
        data: { status: 'entregado', deliveredAt: at.deliveredAt ?? at.now },
      });
      if (done.count === 1) {
        delivered = true;
        await this.movePiecesOnTransition(tx, id, row.userId, 'entregado', isDirectShip);
      }
    }
    return { shipped, delivered };
  }

  /** ⭐ D2d — el `AV-5` de una transición a `enviado` que ganó `transitionFromProvider` (post-commit, best-effort). */
  async notifyShipped(id: string): Promise<void> {
    const row = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (row) await this.notifyStatus(row, 'enviado');
  }

  /**
   * §2.6d (BWA-33) — POST-commit: cancela el PaymentIntent de los retiros que un reembolso total dejó vacíos DESDE `solicitado`
   * (`cancelado`, `cancelReason='emptied_by_refund'`, sin `pickingAt` = nunca se pagó). Misma vía que `updateStatus` (`cancelPaymentIntentOrThrow`).
   * ⛔ Nunca lanza: si Stripe falla o el pago ya entró, la red de seguridad del webhook (BWA-34) reembolsa el envío completo.
   */
  async cancelEmptiedPaymentIntents(shipmentIds: readonly string[]): Promise<void> {
    if (shipmentIds.length === 0) return;
    // 💰 §2.6d(a)/§2.6e: el envío YA pagado de un retiro vaciado se devuelve (fila `ship-empty-fee:<id>` nacida en la tx que lo canceló).
    if (this.refundLedger) {
      const paid = await this.prisma.paymentRefund.findMany({
        where: { idempotencyKey: { in: shipmentIds.map((id) => `ship-empty-fee:${id}`) }, status: 'requested' },
        select: { id: true },
      });
      if (paid.length > 0) {
        try {
          await this.refundLedger.executeAndNotify(paid.map((r) => r.id), null);
        } catch (e) {
          this.logger.warn(`cancelEmptiedPaymentIntents fee: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    const rows = await this.prisma.shipmentRequest.findMany({
      where: { id: { in: [...shipmentIds] }, status: 'cancelado', cancelReason: { in: ['emptied_by_refund', 'emptied_by_chargeback'] }, pickingAt: null, stripePaymentIntentId: { not: null } },
      select: { id: true, stripePaymentIntentId: true, status: true },
    });
    for (const r of rows) {
      try {
        await this.cancelPaymentIntentOrThrow(r.stripePaymentIntentId as string, r.status);
      } catch (e) {
        this.logger.warn(`cancelEmptiedPaymentIntents ${r.id}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  /** §M4-SHIP.9 — cancelar el PI de un `solicitado`; cobrado/en proceso/desconocido ⇒ `409 PAID_SHIPMENT_NOT_CANCELLABLE`. */
  private async cancelPaymentIntentOrThrow(paymentIntentId: string, status: ShipmentStatus): Promise<void> {
    const notCancellable = () =>
      BusinessException.conflict('PAID_SHIPMENT_NOT_CANCELLABLE', 'The payment was already captured or is in progress', { status });
    try {
      const r = await this.stripe.cancelPaymentIntent(paymentIntentId);
      if (r.status !== 'canceled') throw notCancellable();
    } catch (e) {
      if (e instanceof BusinessException) throw e;
      const st = await this.stripe.getPaymentIntentStatus(paymentIntentId);
      if (st !== 'canceled') throw notCancellable();
    }
  }

  /**
   * ⭐⭐ v1.74 — **`D-AV-1` CERRADA: la captura de guía ya NO REGRESA EL ESTADO** (`ARCHITECTURE §9`).
   *
   * ### El defecto, medido
   * Este método escribía `data: { carrier, trackingNumber, status: 'guia', … }`
   * **incondicionalmente**: no consultaba `TRANSITIONS`, no comparaba el estado actual y no tenía
   * guarda de motor — a diferencia de su hermano `updateStatus`, que sí la tiene. ⇒ capturar una
   * guía sobre un envío **`entregado`** o **`cancelado`** lo **devolvía a `guia`**.
   * **Y no era solo una omisión del código:** `API_CONTRACT §M4` afirma de este endpoint, desde
   * v1.4-finance, que es *«idempotente sobre carrier/tracking; **no regresa el estado si ya está en
   * `guia`/posterior**»*. Era una línea de contrato que el código no cumplía.
   * *Un envío entregado que reaparece en la cola de guías es una **cola falsa**, y el fallo se ve
   * mientras que la cola falsa no.*
   *
   * ### La regla, entera, y de dónde sale cada mitad
   * | estado actual | qué hace | de dónde sale |
   * |---|---|---|
   * | `solicitado`, `picking` | escribe etiqueta **y** `status:'guia'` | `TRANSITIONS` (avance legal) |
   * | `guia`, `enviado`, `entregado` | escribe etiqueta, ⛔ **NO toca `status`** | §M4, literal |
   * | `cancelado` | **`409 CONFLICT`**, cero escritura | `TRANSITIONS['cancelado'] = []` |
   *
   * ⚠️ **Las dos decisiones que NO son mías y se declaran** (`ARCHITECTURE §9` las enruta al
   * arquitecto, y este pase toma la lectura **más conservadora** de cada una):
   *  1. **`entregado` responde `200` y no `409`** porque el contrato dice *«no regresa el estado»*,
   *     no *«rechaza»*: corregir el número de una guía de un paquete ya entregado es legítimo (una
   *     devolución, una reclamación al transportista) y lo único prohibido era **el retroceso**.
   *  2. **`cancelado` sí responde `409`**, por paridad con `updateStatus` y porque de `cancelado` no
   *     sale ninguna transición: escribirle una etiqueta a un envío que no va a salir es la cola
   *     falsa otra vez. ⚠️ **Es el único rechazo NUEVO de este pase**, y ⛔ no cierra un camino que
   *     la pantalla ofrezca: medido, `M4View.tsx` **oculta el botón de captura** en `cancelado` y en
   *     `entregado`. Si el arquitecto prefiere otro código, es una línea.
   *
   * ### `AV-4` — el correo de la guía, y por qué cuelga de AQUÍ (§R.3.a)
   * Éste es el **único** camino que garantiza `carrier` **y** `trackingNumber`. El `PATCH /status
   * { to:'guia' }` es legal desde `picking` y los deja en `null` (`D-AV-2`, abierta) ⇒ colgar el
   * correo del **estado** mandaría una guía **sin número**.
   * **Una sola vez (`D-AVISO-2`):** el sello `trackingNoticeSentAt`, que se **limpia en esta misma
   * escritura** si y solo si el par `(carrier, trackingNumber)` queda **DISTINTO** (§R.4.b) ⇒
   * re-capturar el mismo número **no reenvía**; corregirlo **sí avisa**.
   *
   * ### ⭐⭐ `D-AVISO-2` bajo CONCURRENCIA — la decisión vive en el MOTOR, no en una lectura previa
   * **El defecto que esto cierra, medido (2026-09-14, `f8c7040`, BD propia, `N=25` tiradas de `8`
   * capturas simultáneas del MISMO número sobre un envío nuevo): **8/25 tiradas mandaban 2 correos**.
   * El mecanismo era un *comprobar-y-actuar* de manual:
   * ```ts
   * const shipment = await prisma.findUnique(...);              // lectura
   * const labelChanged = shipment.carrier !== carrier || …;     // decisión sobre un estado CADUCO
   * await prisma.update({ data: { …, trackingNoticeSentAt: null } });   // escritura
   * ```
   * Las N peticiones leen el valor **anterior**, las N concluyen «la etiqueta cambió» y las N
   * escriben `trackingNoticeSentAt: null` ⇒ una **borra el pestillo que otra acababa de echar** y
   * vuelve a haber derecho a avisar. *El sello de `claimAndNotify` funcionaba; lo que fallaba es que
   * se le podía quitar el cerrojo desde fuera.*
   *
   * **La forma correcta, y es la misma de `jobs/buylist-sweep.service.ts` y la del propio sello:** la
   * comparación se **baja al `WHERE`**, así que decidir y escribir son **UNA sola operación**:
   * ```sql
   * UPDATE "ShipmentRequest" SET carrier=…, "trackingNumber"=…, "trackingNoticeSentAt"=NULL
   *  WHERE id=… AND (carrier IS NULL OR carrier <> … OR "trackingNumber" IS NULL OR "trackingNumber" <> …)
   * ```
   * Bajo `READ COMMITTED`, Postgres **re-evalúa el `WHERE` sobre la versión ya actualizada** de la
   * fila (`EvalPlanQual`) cuando dos `UPDATE` compiten por ella ⇒ **exactamente UNA** de las N puede
   * devolver `count === 1`; para el resto la etiqueta **ya coincide** y no borran nada.
   * `labelChanged` deja de ser una opinión sobre el pasado y pasa a ser **lo que el motor hizo**.
   *
   * ⚠️ **`carrier IS NULL OR …` NO es defensivo, es obligatorio** (medido: Prisma 5 traduce
   * `{ not: v }` a `col <> $1` **a secas**). En SQL, `NULL <> 'DHL'` es `NULL`, o sea **falso** ⇒ sin
   * la rama explícita de `null` la **primera** captura de un envío recién creado (que es justo el
   * caso donde ambas columnas son `NULL`) no casaría con el `WHERE`, no limpiaría el sello y **no
   * avisaría nunca**. El defecto cambiado de signo: de dos correos a **cero**.
   *
   * ⛔ **El segundo `update` no puede fusionarse con el condicional.** Cuando la etiqueta **no**
   * cambia, el `WHERE` no casa —por diseño— y aun así hay que escribir `status`/costos (una
   * re-captura idempotente que trae el costo del transportista es legítima). Por eso son dos
   * escrituras y no una, y por eso el sello viaja **solo** en la condicional.
   */
  async setTracking(
    id: string,
    carrier: string,
    trackingNumber: string,
    shippingCostCents?: number,
    /**
     * ⭐ §M10-IVA.8 — el **IVA acreditable** de la factura del carrier. Opcional y editable, igual
     * que el bruto; omitirlo **no modifica** la columna (default `0` ⇒ `neto = bruto`, dirección
     * conservadora). ⛔ No se deriva del bruto: se **captura**.
     */
    shippingCostIvaCents?: number,
  ) {
    const shipment = await this.prisma.shipmentRequest.findUnique({ where: { id } });
    if (!shipment) throw BusinessException.notFound();
    // §BOVEDA-LAK: un retiro que se RECOGE no tiene guía (la CHECK de la base también lo impide).
    if (await isPickupShipment(this.prisma, shipment)) throw BusinessException.conflict('CONFLICT', PICKUP_HAS_NO_LABEL);
    const allowed = ShipmentsService.TRANSITIONS[shipment.status] ?? [];
    // `guia` alcanzable ⇒ la captura AVANZA. Ya en `guia`/posterior ⇒ se conserva el estado. De un
    // terminal del que no sale nada y que no es `guia`/posterior (`cancelado`) ⇒ 409.
    const advances = allowed.includes('guia');
    const alreadyAtOrPastGuia = ShipmentsService.GUIA_OR_LATER.includes(shipment.status);
    if (!advances && !alreadyAtOrPastGuia) {
      throw BusinessException.conflict(
        'CONFLICT',
        `Cannot capture a tracking label on a ${shipment.status} shipment`,
        { status: shipment.status },
      );
    }
    // Lo que se escribe SIEMPRE, cambie o no la etiqueta. ⛔ `status` NO va aquí (`REL-C`).
    const data = {
      carrier,
      trackingNumber,
      // ⭐ v1.81 (§19.7 «POST …/tracking con Skydropx»): la captura a mano AFIRMA su origen (antes se derivaba).
      labelSource: 'manual' as const,
      ...(shippingCostCents !== undefined ? { shippingCostCents } : {}),
      ...(shippingCostIvaCents !== undefined ? { shippingCostIvaCents, shippingIvaSource: 'manual' as const } : {}),
    };
    const relabelled = await this.prisma.$transaction(
      async (tx) => {
        // ⭐ v1.80 (§M4-SHIP.6) — candado de la fila y las guardas de la guía bajo él (un cuerpo en `prep`).
        // ⭐💰 v1.81 (§19.7, criterio 247; §19.22.5): ⛔ no se captura a mano encima de una guía de Skydropx ni con una compra
        // en curso (la MISMA condición con que la ventana pinta «Capturar a mano»: `label = null ∧ labelPending = null`).
        // Se leen EN la misma sentencia que toma el candado (la lectura ya es bajo él).
        const [locked] = await tx.$queryRaw<{ labelSource: string | null; labelProcessingSince: Date | null }[]>`
          SELECT "labelSource"::text AS "labelSource", "labelProcessingSince" FROM "ShipmentRequest" WHERE id = ${id} FOR UPDATE`;
        if (locked?.labelSource === 'skydropx') {
          throw BusinessException.conflict('SHIPMENT_ALREADY_LABELED', 'Shipment already has a Skydropx label', { labelSource: 'skydropx' });
        }
        // §PERSONA (PERS-1): bajo el candado, una entrega en persona ya hecha NO se pisa con una guía a mano.
        if (locked?.labelSource === 'in_person') {
          throw BusinessException.conflict('CONFLICT', 'Shipment was delivered in person', { labelSource: 'in_person' });
        }
        if ((locked?.labelProcessingSince ?? null) !== null) {
          throw BusinessException.conflict('LABEL_IN_PROGRESS', 'A label purchase is in progress for this shipment');
        }
        if (advances && this.prep) await this.prep.assertCanAdvance(tx, id, 'guia');
        // ⭐⭐ `REL-C` — EL AVANCE DE ESTADO, Y SU PRECONDICIÓN ES UN CONJUNTO, NO UNA LECTURA. ⭐ v1.80: y la
        // guía exige `preparedAt` y cero casos `open` TAMBIÉN en el `WHERE` (§M4-SHIP.6, §M4-SHIP.15.6).
        if (advances) {
          const moved = await tx.shipmentRequest.updateMany({
            where: {
              id,
              status: { in: [...ShipmentsService.PRE_GUIA] },
              preparedAt: { not: null },
              replacementCases: { none: { status: 'open' } },
            },
            data: { status: 'guia' },
          });
          if (moved.count !== 1) {
            const actual = await tx.shipmentRequest.findUniqueOrThrow({ where: { id }, include: { replacementCases: { where: { status: 'open' }, select: { id: true } } } });
            if (actual.status === 'picking' && actual.preparedAt === null) {
              throw BusinessException.conflict('SHIPMENT_NOT_PREPARED', 'Shipment is not prepared');
            }
            if (actual.status === 'picking' && actual.replacementCases.length > 0) {
              throw BusinessException.conflict('SHIPMENT_HAS_OPEN_REPLACEMENTS', 'Withdrawal has open replacement cases', {
                caseIds: actual.replacementCases.map((c) => c.id),
              });
            }
            if (!ShipmentsService.GUIA_OR_LATER.includes(actual.status)) {
              throw BusinessException.conflict('CONFLICT', `Cannot capture a tracking label on a ${actual.status} shipment`, { status: actual.status });
            }
          }
        }
        // §RASTREO-GUIAS-FUERA §4 «corregir la guía»: lo que reinicia el seguimiento viaja en LA MISMA escritura que detecta
        // que el par cambió (la condicional de abajo).
        const follow = await this.followRestartOf(tx, id, carrier, trackingNumber);
        // ⭐⭐ §R.4.b + `D-AVISO-2` bajo concurrencia — la comparación la hace el MOTOR en el mismo `UPDATE`.
        const relabelled = await tx.shipmentRequest.updateMany({
          where: {
            id,
            status: { not: 'cancelado' },
            OR: [
              { carrier: null },
              { carrier: { not: carrier } },
              { trackingNumber: null },
              { trackingNumber: { not: trackingNumber } },
            ],
          },
          // §RETIRO-SALIDA: la hora de captura a mano (el barrido AG-27 la lee); solo cuando la etiqueta cambia de verdad.
          data: { ...data, trackingNoticeSentAt: null, labelCapturedAt: new Date(), ...follow },
        });
        if (relabelled.count !== 1) {
          await tx.shipmentRequest.updateMany({
            where: { id, status: { not: 'cancelado' } },
            data,
          });
        }
        await this.markDuplicateGuide(tx, id);
        return relabelled.count;
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    // S49-R4: proyectado (antes devolvía la entidad `ShipmentRequest` cruda).
    const row = toAdminShipmentRow(
      await this.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } }),
    );
    // ⛔ POST-COMMIT y best-effort; ⚠️ solo avisa quien escribió la etiqueta (`relabelled === 1`).
    if (relabelled === 1) {
      await this.claimAndNotify(id, 'trackingNoticeSentAt', 'AV-4', shipment, (l, p) =>
        shipmentGuideTemplate({ ...p, carrier, trackingNumber }, l),
      );
    }
    return row;
  }

  /**
   * §RASTREO-GUIAS-FUERA §4 — el código de paquetería de la guía nueva y lo leído de la anterior, anulado (los sellos de
   * correo no se tocan). Un `entregado` no se reinicia: ya no se sigue. Si la guía anterior ya avisó «entregado» y el texto
   * nuevo no se reconoce, se conserva el código (lo exige el CHECK del sello) y la guía queda detenida.
   */
  private async followRestartOf(
    tx: Prisma.TransactionClient,
    id: string,
    carrier: string,
    trackingNumber: string,
  ): Promise<Prisma.ShipmentRequestUpdateManyMutationInput> {
    const cur = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
    if (!isOutbound(cur) || cur.status === 'entregado' || cur.status === 'cancelado') return {};
    const code = queryTrackingNumber(trackingNumber) ? resolveCarrierCode(carrier, await loadCarrierPairs(tx)) : null;
    const keep = code === null && cur.deliveredNoticeSentAt != null;
    return {
      ...(keep ? {} : { trackingCarrierCode: code }),
      trackingFollowSince: this.labelClock.now(),
      externalTrackingIssue: keep ? 'stopped' : null,
      externalTrackingRef: null,
      externalRegisteredAt: null,
      carrierStatus: null,
      carrierStatusAt: null,
      carrierPolledAt: null,
    };
  }

  /** §RASTREO-GUIAS-FUERA §4 «Número repetido»: al guardar la guía, la que se seguiría queda marcada si el número ya está. */
  private async markDuplicateGuide(tx: Prisma.TransactionClient, id: string): Promise<void> {
    const cur = await tx.shipmentRequest.findUniqueOrThrow({ where: { id } });
    if (!isFollowableGuide(cur) || (cur.status !== 'guia' && cur.status !== 'enviado') || cur.externalTrackingIssue === 'stopped') return;
    if (!(await duplicateGuide(tx, id, cur.trackingNumber))) return;
    await tx.shipmentRequest.updateMany({ where: { id }, data: { externalTrackingIssue: 'duplicate_number' } });
  }

  /** §RASTREO-GUIAS-FUERA §7 — `externalTracking` (solo back-office); `null` si no es una guía a mano de salida. */
  async externalTrackingFor(idOrRow: string | ShipmentRequest): Promise<ExternalTrackingDTO | null> {
    const row = typeof idOrRow === 'string' ? await this.prisma.shipmentRequest.findUnique({ where: { id: idOrRow } }) : idOrRow;
    if (!row || !hasExternalTracking(row) || (await isPickupShipment(this.prisma, row))) return null;
    const providerOn = (await this.settings.get<string>(SettingKey.SHIPPING_PROVIDER)) === 'skydropx';
    const pairs = providerOn && !row.trackingCarrierCode ? await loadCarrierPairs(this.prisma) : [];
    const open = isFollowableGuide(row) && (row.status === 'guia' || row.status === 'enviado') && row.externalTrackingIssue !== 'stopped';
    const duplicate = providerOn && open ? await duplicateGuide(this.prisma, row.id, row.trackingNumber) : null;
    return externalTrackingOf(row, { providerOn, pairs, duplicateFolio: duplicate?.folio ?? null });
  }

  // ===============================================================================================
  // §R — LOS TRES AVISOS DE ENVÍO. **Best-effort, post-commit, y jamás propagan** (§R.4).
  // ===============================================================================================

  /** Estados en los que el envío **ya está en `guia` o más allá** (§M4: «no regresa el estado»). */
  private static readonly GUIA_OR_LATER: readonly ShipmentStatus[] = ['guia', 'enviado', 'entregado'];

  /**
   * ⭐ `REL-C` — Estados **anteriores** a `guia`: los únicos desde los que capturar una etiqueta
   * puede AVANZAR el envío. Es el `WHERE` del avance de `setTracking`, y por eso es un conjunto
   * derivado de `TRANSITIONS` y no una lista suelta: `s ∈ PRE_GUIA ⇔ 'guia' ∈ TRANSITIONS[s]`.
   * ⛔ Que sea un predicado sobre el estado REAL (y no sobre el que se leyó) es lo que hace
   * imposible que una captura retroceda un `enviado`.
   */
  private static readonly PRE_GUIA: readonly ShipmentStatus[] = (
    Object.keys(ShipmentsService.TRANSITIONS) as ShipmentStatus[]
  ).filter((s) => ShipmentsService.TRANSITIONS[s].includes('guia'));

  /**
   * ⭐ **§R.5 — RESOLUCIÓN DEL DESTINATARIO.** *Un correo mandado al inbox equivocado no es un aviso:
   * es una fuga.* El orden es exacto y no es negociable:
   * ```
   * 1. shipment.userId != null  →  User.email                             // retiro de BÓVEDA
   * 2. shipment.orderId != null →  order.guestEmail ?? order.user.email   // fulfillment de un pedido
   * 3. ninguno                  →  ⛔ NADA + log.warn                      // estado imposible
   * ```
   * - ⭐ **`guestEmail` GANA cuando existe, incluso si el pedido fue RECLAMADO** (`claimedAt != null`):
   *   es la dirección con la que compró y a la que ya le llegó la confirmación. Precedente idéntico y
   *   deliberado: el reenvío del enlace de seguimiento ya va *siempre* a `Order.guestEmail`.
   * - ⛔ **Jamás se toma la dirección del `addressSnapshot`, ni del body, ni de una sesión**: se
   *   resuelve **por id**.
   * - ⛔ **No se escribe a un `User` con `anonymizedAt != null`** (§R.5.a): una cuenta anonimizada ya
   *   no es de nadie, y escribirle es mandar datos de una persona a una dirección que el borrado
   *   debía cerrar.
   */
  private async resolveRecipient(
    shipment: Pick<ShipmentRequest, 'id' | 'userId' | 'orderId'>,
  ): Promise<{
    email: string;
    locale: string | null;
    orderNumber: string | null;
    /** `Order.id` solo para el titular registrado (CTA al detalle); `null` para invitado/bóveda. */
    orderId: string | null;
    /**
     * 🔒 v1.80.12.16 (§19.35.1) — de qué cuelga el CTA. ⛔ Aquí NO se emite ningún token: este cuerpo también lo usa
     * `recipientEmailOf` (la compra de la guía). El enlace se resuelve tras ganar el sello ({@link customerUrlFor}).
     */
    link: CustomerLinkTarget;
  } | null> {
    if (shipment.userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: shipment.userId },
        select: { email: true, locale: true, anonymizedAt: true },
      });
      // v1.80.9 (D-STF-2, §M6-U.8 (a) E-4): sin correo ⇒ sin destinatario (el llamador omite con aviso).
      if (!user || user.anonymizedAt || !user.email) return null;
      return { email: user.email, locale: user.locale, orderNumber: null, orderId: null, link: { kind: 'shipment', shipmentId: shipment.id } };
    }
    if (shipment.orderId) {
      const order = await this.prisma.order.findUnique({
        where: { id: shipment.orderId },
        select: {
          id: true,
          userId: true,
          createdAt: true,
          orderNumber: true,
          guestEmail: true,
          locale: true,
          user: { select: { email: true, locale: true, anonymizedAt: true } },
        },
      });
      if (!order) return null;
      const link: CustomerLinkTarget = {
        kind: 'order',
        order: { id: order.id, userId: order.userId, guestEmail: order.guestEmail, createdAt: order.createdAt },
      };
      if (order.guestEmail) {
        const locale = order.locale ?? order.user?.locale ?? null;
        return {
          email: order.guestEmail,
          locale,
          orderNumber: order.orderNumber,
          orderId: null,
          link,
        };
      }
      // v1.80.9 (D-STF-2): sin correo ⇒ sin destinatario.
      if (!order.user || order.user.anonymizedAt || !order.user.email) return null;
      return {
        email: order.user.email,
        locale: order.locale ?? order.user.locale,
        orderNumber: order.orderNumber,
        orderId: shipment.orderId,
        link,
      };
    }
    return null;
  }

  /**
   * 🔒 v1.80.12.16 (§M4-SHIP.19.35.1) — el enlace del CTA, resuelto en el CAMINO DE ENVÍO (lo llama SOLO `claimAndNotify`, tras
   * ganar el sello): retiro de bóveda ⇒ `shipments/<id>`; pedido ⇒ {@link orderMailLinkOf} (el MISMO cuerpo que `AV-12`).
   */
  private async customerUrlFor(to: { locale: string | null; link: CustomerLinkTarget }, notice: OrderMailNotice): Promise<string | null> {
    if (to.link.kind === 'shipment') return appUrl(`shipments/${encodeURIComponent(to.link.shipmentId)}`, to.locale) ?? null;
    return orderMailLinkOf({ prisma: this.prisma, tokens: this.orderTokens, logger: this.logger }, to.link.order, to.locale, notice);
  }

  /**
   * `D-AVISO-2` — **SE SELLA Y LUEGO SE ENVÍA.** La reclamación es una escritura condicional y solo
   * la ganadora manda el correo:
   * ```
   * UPDATE … SET <sello> = now() WHERE id = :id AND <sello> IS NULL  →  count === 1 ⇒ mandar
   *                                                                  →  count === 0 ⇒ ⛔ salir
   * ```
   * ⚠️ **El precio se dice entero:** si el envío falla **después** de sellar, ese correo **no vuelve
   * a salir**. Se acepta a propósito —es la misma decisión que el barrido ya tomó— y la red de
   * seguridad es **la pantalla**, que siempre tiene el dato.
   *
   * ### ⭐⭐ `sealField = null` — POR QUÉ `AV-5`/`AV-6` NO ESTRENAN COLUMNA (decisión `REL-B`)
   * Esta línea decía ya *«su una sola vez la da el MOTOR»* y **era falsa cuando se escribió**: el
   * motor no decidía nada, porque `updateStatus` escribía con `where: { id }` a secas. El pentester
   * lo midió: `13/13` tiradas con duplicado. ⇒ la frase no era una garantía, era una intención.
   *
   * **Ahora es cierta, y se sostiene en DOS hechos, no en uno** (los dos se cerraron en este pase):
   *  1. **La transición se RECLAMA** — `updateMany({ where: { id, status: <el leído> } })` +
   *     `count === 1`. De N peticiones simultáneas, **una** hace la transición; las demás reciben
   *     `409` **antes** de llegar al correo.
   *  2. **El grafo de `TRANSITIONS` es ACÍCLICO y nadie lo retrocede** — `enviado` solo se alcanza
   *     desde `guia`, de `enviado` solo se sale a `entregado`, y de `cancelado` no se sale. Así que
   *     `→ enviado` y `→ cancelado` ocurren **como mucho una vez en la vida de la fila**.
   *     ⚠️ Este segundo hecho es el frágil, y **era falso hasta este pase**: `setTracking` (`REL-C`)
   *     y `payments.settle` podían **regresar** el estado con una escritura sin precondición,
   *     reabriendo el camino a `enviado` ⇒ un segundo `AV-5` legítimo. Por eso el arreglo de
   *     `REL-B` **no está completo sin el de `REL-C`**: la premisa del sello es la monotonía.
   *
   * **⇒ CERO columnas nuevas** (§R.4.c cláusula 3, decisión del arquitecto v1.76), y el argumento
   * que decide **no es el ahorro**:
   *  - **`ShipmentRequest.shippedAt` YA ES el sello de `AV-5`.** La misma escritura atómica que gana
   *    la transición lo pone, pasa de `NULL` a fecha **exactamente una vez**, y nada lo devuelve a
   *    `NULL`. Una columna aparte sería **una segunda fila afirmando el mismo hecho con la misma
   *    vida** — y el día que discrepen, *una miente y no se sabe cuál*. Para `AV-6` no hace falta
   *    ninguna: `cancelado` es **terminal**.
   *  - ⭐ **La columna arreglaría el correo y dejaría vivo el defecto de fondo.** Sin el `WHERE`, las
   *    N peticiones **commitean todas** la transición (un *lost update* silencioso) y el perdedor
   *    devuelve `200` afirmando un éxito que no tuvo. Con sello, eso **seguiría igual**: *el `WHERE`
   *    arregla la máquina de estados; el sello solo tapa su síntoma más visible.*
   *  - **El mecanismo es HEREDADO, no estrenado:** el mismo de `setTracking` (§R.4.b) y el de
   *    `jobs/buylist-sweep.service.ts` desde v1.18.
   *
   * *Un sello se estrena cuando el ciclo puede REPETIRSE (`trackingNoticeSentAt`: recapturar una
   * etiqueta distinta es un hecho nuevo). `AV-5`/`AV-6` no repiten: son aristas de un grafo sin
   * ciclos.*
   *
   * ⛔ **Y la premisa se vigila**, no se confía: `shipments.state-monotonic.spec.ts` pone rojo si
   * alguien añade un ciclo a `TRANSITIONS` o escribe `status` de un `ShipmentRequest` sin llevar la
   * precondición al `WHERE`. Si esa premisa se cae, la decisión correcta pasa a ser la columna.
   */
  private async claimAndNotify(
    id: string,
    sealField: 'trackingNoticeSentAt' | NoticeSeal | null,
    notice: OrderMailNotice,
    shipment: Pick<ShipmentRequest, 'id' | 'userId' | 'orderId'>,
    build: (locale: string | null, params: ShipmentNoticeParams) => Omit<MailMessage, 'to'>,
  ): Promise<void> {
    try {
      if (!this.mail) {
        this.logger.warn(`shipment mail skipped for ${id}: MAIL_PORT unavailable`);
        return;
      }
      const to = await this.resolveRecipient(shipment);
      if (!to) {
        // §R.5.a — se loggea y se sale. ⛔ No se sustituye por un destinatario «parecido».
        this.logger.warn(`shipment mail skipped for ${id}: no recipient email`);
        return;
      }
      if (sealField) {
        // ⭐ D2e: el sello puede ser una columna «IS NULL» (AV-4, AV-17, AV-18) o un reclamo con su propia condición (AV-19).
        const seal: NoticeSeal =
          typeof sealField === 'string' ? { where: { [sealField]: null }, column: sealField, value: new Date() } : sealField;
        const sealed = await this.prisma.shipmentRequest.updateMany({
          where: { id, ...seal.where },
          data: { [seal.column]: seal.value },
        });
        if (sealed.count !== 1) return; // ya se avisó de este hecho: ⛔ no se manda un segundo correo.
      }
      // 🔒 v1.80.12.16 (§19.35.1): el enlace se resuelve AQUÍ — sello ganado, destinatario y puerto presentes, justo antes de
      // renderizar. Sello perdido / sin destinatario / sin MAIL_PORT ⇒ ya se salió arriba ⇒ cero tokens.
      const customerUrl = await this.customerUrlFor(to, notice);
      const msg = build(to.locale, {
        shipmentId: id,
        orderNumber: to.orderNumber,
        orderId: to.orderId,
        // ⭐ D2e (§19.12, PS-87): el enlace lo resuelve el SERVICIO (⛔ no la plantilla).
        customerUrl,
      });
      await this.mail.send({ ...msg, to: to.email });
    } catch (e) {
      // ⛔ NUNCA propaga: un fallo de correo no revierte una transición ni tumba el endpoint.
      // D-8 (gate techlead sobre 31af0883): ⛔ el mensaje crudo (puede citar el enlace con token o valores de Prisma): solo
      // la clase y el código, como `guest-mail-link.ts`.
      this.logger.error(`shipment mail failed for ${id} (${safeErrorTag(e)})`);
    }
  }

  /**
   * ⭐⭐ **Criterio 210, y se verifica POR EXCESO Y POR DEFECTO: DOS correos de envío y NINGUNO al
   * entregar.** Este `switch` es la forma verificable de esa frase — `entregado` **no tiene rama**, y
   * su ausencia es la mitad que falla por exceso. *No se añade «porque parecía razonable»:
   * el dueño lo confirmó explícitamente (pregunta 74) con el contraargumento delante.*
   *
   * **Una sola vez, sin estrenar columna:** la da el MOTOR, y desde `REL-B` eso es verdad literal y
   * no una intención — se llega aquí **solo** si `updateStatus` ganó la reclamación de la transición
   * (`updateMany … count === 1`), y el grafo de `TRANSITIONS` es acíclico. El argumento entero, con
   * lo que costaría la alternativa, está en el docstring de `claimAndNotify`.
   */
  private async notifyStatus(
    shipment: Pick<ShipmentRequest, 'id' | 'userId' | 'orderId' | 'carrier' | 'trackingNumber'> &
      Partial<Pick<ShipmentRequest, 'labelSource' | 'trackingUrl'>>,
    to: ShipmentStatus,
  ): Promise<void> {
    if (to === 'enviado') {
      await this.claimAndNotify(shipment.id, null, 'AV-5', shipment, (l, p) =>
        shipmentShippedTemplate(
          // ⭐ D2e (PS-88): la liga de rastreo solo si Skydropx la dio.
          { ...p, carrier: shipment.carrier, trackingNumber: shipment.trackingNumber, trackingUrl: providerTrackingUrlOf(shipment) },
          l,
        ),
      );
      return;
    }
    if (to === 'cancelado') {
      await this.claimAndNotify(shipment.id, null, 'AV-6', shipment, (l, p) =>
        shipmentCancelledTemplate(p, l),
      );
    }
    // ⛔ `entregado`, `picking`, `guia`, `solicitado`: CERO correos (criterio 210 / §R.7).
  }
}
