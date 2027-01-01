import { accessoryLinesMirror, accessoryUnitsByOrder } from './order-customer-mirror';
import { notifyStockChange } from '../pricing/stock-change';
import { measurementColumnsData, type MeasurementColumns } from '../measurement/measurement-input';
import { visitColumnsData, type VisitColumns } from '../../common/visit-origin';
import { Injectable, Logger, Optional } from '@nestjs/common';
import {
  InventoryItem,
  Card,
  CardSet,
  Finish,
  MarketBracket,
  MissingReason,
  MovementReason,
  Order,
  OrderItem,
  PreparationItemStatus,
  Prisma,
  ReplacementCaseStatus,
  ShipmentRequest,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CurrentPiece, currentPiecesOf } from '../payments/refunds/origin';
import { CustomerTransferView, ManualRefundService } from '../payments/refunds/manual-refund.service';
import { activeShipment, clientRefundOf, customerShipmentStatusOf, orderRemainingPendingOf, publicStatus, customerRefundedCentsOf, refundedCentsOf } from './order-public-status';
import { CUSTOMER_TIMELINE_EVENTS_SELECT, TimelineEventRow, providerTrackingUrlOf, toCustomerTimeline } from '../shipments/customer-timeline';
import { BusinessException } from '../../common/business.exception';
import { CardLanguage, GradingCompany, StampType } from '@prisma/client';
import { FinishLabel, frozenVersionColumnsOf, orderLineVersionOf, pieceVersionOf, StampRef, VersionDTO } from '../../common/card-version';
import { PricingService } from '../pricing/pricing.service';
import { SaleDecision, SaleDecisionService, SaleItem } from '../pricing/sale-decision.service';
import { ListingPriceService } from '../pricing/listing-price.service';
import { isCostFloorHeld } from '../pricing/cost-floor';
import { CostFloorService } from '../pricing/cost-floor.service';
import { SettingsService } from '../settings/settings.service';
import { createHmac } from 'crypto';
import { pickupDtoOf } from './lak-pickup';
import { SpeiInstructions, SpeiPaymentRead, StripeService } from '../payments/stripe.service';
import { SPEI_GLOBAL_GATE_NAMESPACE, SPEI_IP_GATE_NAMESPACE, SPEI_MAX_PENDING, SpeiPaymentBlock, SpeiService, speiBlockOf, speiIpSecret } from '../payments/spei/spei.service';
import { CatalogService } from '../catalog/catalog.service';
import {
  ORDER_RESERVATION_TTL_MIN,
  RESERVATION_TX_OPTIONS,
  lockReservationGate,
  failPendingOrder,
  releaseReservationData,
  reservationGuard,
  reservedUntilFrom,
} from './reservation';
import { lockReservedOfOrder, releaseReservedOfUnsettledRefund } from '../payments/refunds/release-unsettled-refund';
import { frozenBreakdownOf } from './frozen-breakdown';
import { AppliedInTx, DiscountCustomer, DiscountQuoteDTO, DiscountsService, normalizeDiscountCode } from '../discounts/discounts.service';
import { AppliedCartDiscount, priceVaultCartWithCode } from '../discounts/discount-pricing';
import { accessoryDiscountLines, bundleDiscountLines, chargedPieceLine, discountedAccessoryLine, pieceDiscountLines, projectLineDiscount } from '../discounts/discount-lines';
import { DecksMetaService } from '../decks-meta/decks-meta.service';
import type { AccessoryLineInput, DeckPullInput } from './dto/accessory-cart.dto';
import {
  EMPTY_QUOTE_ACCESSORY_PART,
  QuoteAccessoryPart,
  SessionAccessoryPart,
  createAccessoryLines,
  ownAccessoryReservedOf,
  quoteAccessoryPart,
  sessionAccessoryPart,
} from './guest-accessory-cart';
import { reserveAccessories } from './accessory-stock';
import { accountAccessoryResponse, hasAccessoryCart, ownAccessoryOrderIds, ownAccessoryReservations, sameAccessoryCartOf } from './account-accessory-cart';
import { frozenPieceDiscountsOf, orderDiscountOf, sameCodeAsOrder } from '../discounts/redemption';
import { releaseOrderStoreCredit, StoreCreditService } from '../store-credit/store-credit.service';
import { PaymentsService } from '../payments/payments.service';
import { cardChargeCents, isCreditCoveredPending, storeCreditSplitOf } from '../../common/store-credit';
import { planCheckoutCredit, storeCreditChanged } from './checkout-store-credit';
import { representableOrThrow as representableOrThrowPure } from './representable';
import { normalizeEmail } from './guest-privacy';
import { assertVaultPurchaseAddress } from './vault-address';
import { accessoryReservedDrift, expiredAccessoryOrderIds, releaseAccessoryReservations, renewAccessoryReservations } from './accessory-stock';
import {
  computeCartBreakdown,
  BreakdownDTO,
  PRICE_CONVENTION_OF_NEW_ROWS,
  FEE_CONVENTION_OF_NEW_ROWS,
  PriceBasis,
  SEALED_SALE_PRICE_INCLUDE,
  ivaIsIncluded,
} from '../../common/money';
import type { IvaDials } from '../../common/money';
import { pieceDisplayIdentityOf, resolvedSealedName } from '../../common/piece-display-identity';
import {
  CARD_IMAGE_SELECT,
  CardImageSource,
  FrozenCardFacts,
  HistoricalOrderItemCardDTO,
  OrderItemCardDTO,
  PersistedCardFacts,
  distinctCardIds,
  readFrozenCardFacts,
  resolveOrderItemCard,
} from './order-item-card';

/**
 * Titularidad a escribir al RESERVAR una pieza (T2). Es el único eje en el que difieren las dos
 * rutas de fulfillment:
 *  - `null` ⇒ envío directo (invitado): la pieza NO cambia de dueño, sigue siendo de la
 *    plataforma todo el ciclo (§4-G.0-1: un invitado no tiene bóveda).
 *  - objeto ⇒ bóveda: la pieza entra a la bóveda del comprador con titularidad `pending`.
 */
export type ReservationOwnership = {
  ownerType: 'customer';
  ownerUserId: string;
  ownershipStatus: 'pending';
} | null;

/**
 * v1.21.3-quote-prune — ítem de carrito PODADO por los dos endpoints de QUOTE (§4 y §4-G.1).
 * `cardName` viene si la pieza aún existe en BD (aunque ya no esté disponible); `null` si el
 * `inventoryItemId` ya no resuelve. SOLO quote: los caminos de session no lo usan (siguen estrictos).
 */
export interface UnavailableCartItemDTO {
  inventoryItemId: string;
  cardName: string | null;
}

/**
 * v1.68.1 (§4-R.5) — la RESERVA PROPIA que el quote ve sobre el carrito. SIEMPRE presente en los dos
 * quotes (`null` si no hay). Con más de una orden propia solapada describe la MÁS RECIENTE y
 * `coversCart:false`. `expired` = `reservedUntil <= now` (aún no barrida): sigue siendo propia.
 */
/** §CREDITO-TIENDA §6 — `storeCredit` de la cotización (`scope` = dial, para el texto del front). */
export interface StoreCreditQuoteView {
  balanceCents: number;
  eligibleCents: number;
  appliedCents: number;
  cardCents: number;
  unavailableReason: 'nothing_eligible' | 'below_card_minimum' | 'frozen' | null;
  scope: string[];
}

export interface OwnReservationDTO {
  orderId: string;
  orderNumber: string | null;
  reservedUntil: Date | null;
  expired: boolean;
  coversCart: boolean;
}

/** Identidad del cliente para el quote (§4-R.5): `userId` (cuenta) o la orden que el token resolvió (invitado). */
export type QuoteOwner = { userId: string } | { orderId: string };

// 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.1): `SaleItem`/`SaleDecision` y el cuerpo del precio de venta
// (`resolveSaleDecision` + `derivedSaleDecision`) viven desde la fase 2 de §DYN en `pricing/sale-decision.service.ts`,
// EXTRAÍDOS sin cambiar su resultado: el escritor del precio del día y este checkout usan el MISMO cuerpo.
/**
 * ⭐ **Un carrito YA PRECIADO: las líneas con su `P` congelado + LOS DIALES QUE LO PRODUJERON.**
 *
 * `ivaDials` viaja con el carrito **a propósito**: la fila que se persista tiene que archivar
 * `ivaTransferPct` **el que se usó para derivar estos precios**, no el que devuelva una segunda
 * lectura del dial. Entre preciar y escribir cabe un `PUT /admin/settings/iva-transfer`, y una orden
 * que archivara una posición del dial distinta de la que cobró **sería una fila que se contradice a
 * sí misma** — el mismo defecto que la columna de convención existe para impedir, un nivel más abajo.
 */
interface PricedCart {
  items: SaleItem[];
  /** `Σ P` — **suma exacta de enteros** (regla R1 ⇒ criterio 194 por construcción). */
  subtotalCents: number;
  lines: OrderLineData[];
  ivaDials: IvaDials;
}

/** Línea de orden lista para persistir: el snapshot de dinero + su instrumentación. */
/**
 * v1.68 (§4-R.2) — respuesta de `POST /checkout/session` (forma ÚNICA para `201` y `200 reused`,
 * aditiva sobre la de §4). El controller fija el código HTTP a partir de `reused`.
 */
export interface CheckoutSessionResult {
  orderId: string;
  orderNumber: string | null;
  breakdown: BreakdownDTO;
  /** Tarjeta: siempre. Con `paymentMethod:'spei'` NO viene (§SPEI B.3: sin `clientSecret`; las instrucciones van en `payment`). */
  stripe?: { paymentIntentId: string; clientSecret: string };
  /** §SPEI B.3: con `spei`, las instrucciones de transferencia (CLABE, banco, referencia, monto exacto, plazo, enlace de Stripe). */
  payment?: SpeiPaymentBlock | { method: 'store_credit'; status: 'paid' } | null;
  /** 💰 §CREDITO-TIENDA §6: solo si la petición usó crédito. Con `cardCents = 0` NO viaja `stripe`. */
  storeCredit?: { appliedCents: number; cardCents: number };
  /** `true` SOLO en el `200` de reuso (misma orden, mismo PaymentIntent, TTL renovado). */
  reused: boolean;
  /** Hasta cuándo es tuya la reserva. */
  reservedUntil: Date;
  /** Órdenes PROPIAS sustituidas (carrito distinto); `[]` si ninguna. */
  supersededOrderIds: string[];
  /** 💰 §BOVEDA-WA-ACC (2.1, aditivo): solo cuando la petición lleva accesorios / paquete; precios CONGELADOS. */
  accessoryLines?: Awaited<ReturnType<typeof accountAccessoryResponse>>['accessoryLines'];
  energyBundles?: Awaited<ReturnType<typeof accountAccessoryResponse>>['energyBundles'];
}

/**
 * v1.68 (§4-R.1) — una RESERVA PROPIA que interseca el carrito, leída BAJO la puerta por cliente y
 * por el mismo `tx`. `heldItemIds` son las piezas que HOY siguen `reserved` por esa orden (dueño =
 * orden); `heldAlive` dice si TODAS tienen `reservedUntil > now`.
 */
export interface OwnReservation {
  order: Order & { items: OrderItem[] };
  heldItemIds: string[];
  heldAlive: boolean;
}

/** v1.68 — qué decidió la transacción de checkout bajo la puerta (§4-R.2). */
type SessionOutcome =
  | { kind: 'credit_paid'; order: Order }
  | { kind: 'reused'; order: Order; reservedUntil: Date; part: SessionAccessoryPart | null }
  | {
      kind: 'created';
      order: Order;
      breakdown: BreakdownDTO;
      itemIds: string[];
      supersededOrderIds: string[];
      reservedUntil: Date;
      part: SessionAccessoryPart | null;
      unitDiscount: ReadonlyMap<string, number> | null;
    };

type OrderLineData = {
  inventoryItemId: string;
  /**
   * §5.2.7-b — antes era `object`, y por eso el compilador no podía ver la divergencia entre lo
   * que el backend persistía/servía y lo que el contrato prometía: ahí cayó `imageSmallUrl`.
   * Tipado con `FrozenCardFacts`, la clase (F) queda declarada y la próxima grieta no compila.
   */
  cardSnapshot: FrozenCardFacts;
  unitPriceCents: number;
  marketMxnCents: number | null;
  priceBasis: PriceBasis;
  marketBracket: MarketBracket | null;
  finish: Finish;
  // 💰 v1.116⟨ids⟩ (API_CONTRACT §IDS.1/.5, D-IDS-J): la VERSIÓN, congelada en la MISMA escritura que el precio (como `finish`).
  language: CardLanguage;
  stampType: StampType | null;
  stampLabel: string | null;
  // §BALL (CB-5, BALL-12): el patrón congelado en la línea (como la liga); nulos = sin patrón.
  patternCode?: string | null;
  patternLabel?: string | null;
};

/**
 * ⭐⭐ **COND-1 (techlead, 2026-09-11) — el único fallo de precio que cae al precio CONGELADO.**
 *
 * Las dos rutas que recuperan una pieza reservada por el propio cliente (`priceCartForOrder` y
 * `priceCartForQuote`) atrapaban **toda** la clase `BusinessException` y caían a la línea congelada.
 * Hoy `salePriceOf` solo puede lanzar `PRICE_PENDING`, así que la conducta es idéntica — **el riesgo
 * es futuro y es de dinero**: `PricingService.computeSalePriceForItem` es el **seam único donde vive
 * el guardarraíl de venta** (§4.36.5b), y el día que ese seam emita otro código (una premium en el
 * piso, un override degenerado, un veredicto nuevo), una pieza reservada por el propio cliente lo
 * **esquivaría en silencio** y se cobraría al precio congelado. Un guardarraíl que un `catch` ancho
 * puede saltarse no es un guardarraíl.
 *
 * Con este predicado, **solo** `PRICE_PENDING` («el catálogo dejó de resolver el precio») justifica
 * el respaldo congelado de §4-R.2 regla 5; **cualquier otro código propaga** tal cual, con su status
 * HTTP, hasta el cliente.
 *
 * ⛔ Si alguien vuelve a ensanchar esto a `e instanceof BusinessException`, el caso
 * «propaga cualquier otro código» de `cond1-frozen-price-only-price-pending.spec.ts` se pone rojo.
 */
/**
 * 💰 PT-IDS-1 — una pieza TAL COMO SE PRECIÓ: lo que la reserva exige que siga igual (ver `reserveItems`). Campos
 * obligatorios a propósito: un llamante nuevo que no los tenga no compila, en vez de reservar sin la condición.
 */
export type PricedAs = {
  id: string;
  folio: string;
  language: CardLanguage;
  cardProductId: number | null;
  listPriceCents: number | null;
  // 💰 v1.116.5⟨ids⟩ (API_CONTRACT §DYN.5.7, IDS-B29, D-IDS-10): el grado entra a la llave K de una graduada (`gradeKeyOf`), así
  // que un `PATCH gradingCompany/gradeValue` entre el precio y la reserva cambia lo preciado igual que `language`.
  gradingCompany: GradingCompany | null;
  gradeValue: string | null;
};

function isPricePending(e: unknown): e is BusinessException {
  return e instanceof BusinessException && e.code === 'PRICE_PENDING';
}

/** R1(b) §BOVEDA-COBRADA-SIN-PIEZAS: edad bajo la cual una orden `pending` sin PI se considera «aún creando su PaymentIntent». */
const SUPERSEDE_WAIT_AGE_MS = 2 * 60 * 1000;
/** Espera máxima (tope duro) a que la petición lenta adjunte su PI antes de sustituir igual. */
const SUPERSEDE_WAIT_MAX_MS = 5_000;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
    private readonly stripe: StripeService,
    private readonly catalog: CatalogService,
    // ⭐ v1.80.2 (§M4-SHIP.16): lo que el CLIENTE ve de las transferencias SPEI de un caso reembolsado. `@Optional()`:
    // los unitarios construyen el servicio a mano.
    @Optional() private readonly manual?: ManualRefundService,
    // 💰 v1.110⟨descuentos⟩ (§DSC.5/§DSC.6): validez, límite de intentos y uso del código. TL-DSC-5: ⛔ sin `@Optional()` —
    // en la app Nest el proveedor es OBLIGATORIO (si falta, el arranque falla en vez de vender sin códigos). El `?` de TS es
    // solo para los unitarios que construyen el servicio a mano: sin él, un request CON código falla ruidoso
    // (`requireDiscounts`) y las lecturas («¿lleva código?») no lo necesitan (`orderCodeOf`, TL-DSC-4).
    private readonly discounts?: DiscountsService,
    // 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.7): el precio del día. ⛔ Sin `@Optional()`: en la app el proveedor es
    // OBLIGATORIO (`PricingModule` lo exporta; si falta, el arranque falla en vez de cobrar en vivo con la fila presente).
    // El `?` de TS es solo para los unitarios que construyen el servicio a mano: sin él, se cobra en vivo por el cuerpo único.
    private readonly listingPrices?: ListingPriceService,
    // §PISO-COSTO F1: el candado/estado del SKU en la reserva. Obligatorio en la app (`PricingModule` lo exporta); el `?` es de los unitarios.
    private readonly costFloor?: CostFloorService,
    // §SPEI (API_CONTRACT_LAK_SPEI §B): capacidad, plazo y correos de la transferencia. `@Optional()`: los unitarios construyen el servicio a mano;
    // sin él, un checkout con `paymentMethod:'spei'` responde `409 SPEI_UNAVAILABLE` (nunca cobra por un método que no se puede conciliar).
    @Optional() private readonly spei?: SpeiService,
    // 💰 §CREDITO-TIENDA: apartar el crédito y liquidar la compra 100 % con crédito (el MISMO cuerpo del webhook). `@Optional()`
    // por los unitarios; sin ellos, un checkout CON crédito falla en voz alta.
    @Optional() private readonly storeCredit?: StoreCreditService,
    @Optional() private readonly payments?: PaymentsService,
    // 💰 §BOVEDA-WA-ACC (2.1): el validador de `deckPulls` (paquete de energías a bóveda). `@Optional()` por los unitarios a mano;
    // sin él, un carrito CON `deckPulls` lanza (⛔ nunca se cobra un paquete sin validar).
    @Optional() private readonly decksMeta?: DecksMetaService,
  ) {
    this.decider = new SaleDecisionService(this.pricing);
  }

  /** 💰 §DYN.5.1 — el cuerpo único del precio de venta (pieza sin fila). */
  private readonly decider: SaleDecisionService;

  requireDiscounts(): DiscountsService {
    if (!this.discounts) throw new Error('DiscountsService no disponible');
    return this.discounts;
  }

  /** El cliente con cuenta para el límite por cliente (§DSC.5): su id y su correo normalizado. */
  async accountCustomer(userId: string): Promise<DiscountCustomer> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
    return { userId, email: u?.email ? normalizeEmail(u.email) : null };
  }

  /**
   * ⭐ v1.80.2 (§M4-SHIP.16) — `CustomerOrderShipmentDTO`: LISTA BLANCA (⛔ nunca un spread de la fila). Fuera, por
   * contrato: costos, sellos de aviso, `stripePaymentIntentId`, `preparedBy*`, actores y el `addressSnapshot` crudo.
   */
  private toCustomerOrderShipment(s: ShipmentRequest & { items: { prepStatus: PreparationItemStatus }[]; carrierEvents?: TimelineEventRow[] }) {
    const a = (s.addressSnapshot ?? {}) as Partial<Record<'recipientName' | 'city' | 'state' | 'postalCode', string>>;
    const trackingUrl = providerTrackingUrlOf(s);
    return {
      id: s.id,
      status: s.status,
      carrier: s.carrier,
      trackingNumber: s.trackingNumber,
      requestedAt: s.requestedAt.toISOString(),
      pickingAt: s.pickingAt ? s.pickingAt.toISOString() : null,
      shippedAt: s.shippedAt ? s.shippedAt.toISOString() : null,
      deliveredAt: s.deliveredAt ? s.deliveredAt.toISOString() : null,
      shipTo: { recipientName: a.recipientName ?? '', city: a.city ?? '', state: a.state ?? '', postalCode: a.postalCode ?? '' },
      missingCount: s.items.filter((i) => i.prepStatus === 'missing').length,
      // ⭐ D2e (§19.12, PS-88/PS-89): la liga de rastreo SOLO si Skydropx la dio (ausente si no) y la línea de tiempo pública.
      ...(trackingUrl ? { trackingUrl } : {}),
      timeline: toCustomerTimeline(s.carrierEvents ?? [], s),
    };
  }

  /**
   * ⭐ v1.80.2 (§M4-SHIP.16) — `items[].replacement` del cliente: el caso MÁS RECIENTE con `originOrderItemId` = esa
   * línea (compra a bóveda; y el retiro de una carta de esa compra), con lo que se le debe si se reembolsó. ⛔ Sin
   * `reason` interno, sin CLABE, sin actor. UNA consulta de casos por los `OrderItem.id` de la orden.
   */
  private async replacementsByOrderItem(orderItemIds: string[]) {
    const out = new Map<string, { status: ReplacementCaseStatus; reason: MissingReason; refund: { amountCents: number; byTransferCents: number; transferStatus: CustomerTransferView['transferStatus'] } | null }>();
    if (orderItemIds.length === 0) return out;
    const cases = await this.prisma.replacementCase.findMany({
      where: { originOrderItemId: { in: orderItemIds } },
      select: { id: true, originOrderItemId: true, status: true, missingReason: true, refundAmountCents: true, openedAt: true },
      orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    });
    const latest = new Map<string, (typeof cases)[number]>();
    for (const c of cases) if (!latest.has(c.originOrderItemId as string)) latest.set(c.originOrderItemId as string, c);
    const refundedIds = [...latest.values()].filter((c) => c.status === 'refunded').map((c) => c.id);
    const transfers = refundedIds.length > 0 && this.manual ? await this.manual.customerTransferViews(this.prisma, refundedIds) : new Map<string, CustomerTransferView>();
    for (const [oiId, c] of latest) {
      const tv = transfers.get(c.id);
      out.set(oiId, {
        status: c.status,
        reason: c.missingReason,
        refund: c.status === 'refunded' ? { amountCents: c.refundAmountCents ?? 0, byTransferCents: tv?.byTransferCents ?? 0, transferStatus: tv?.transferStatus ?? null } : null,
      });
    }
    return out;
  }

  private async loadItems(ids: string[], db: Prisma.TransactionClient = this.prisma) {
    const items = await db.inventoryItem.findMany({
      where: { id: { in: ids } },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
    });
    if (items.length !== ids.length) {
      throw BusinessException.notFound('NOT_FOUND', 'One or more items not found');
    }
    return items;
  }

  /**
   * v1.21.3-quote-prune — LA regla de venta, en un solo predicado: solo se vende una pieza de
   * PLATAFORMA en estado vendible. La usan la ruta estricta (session) y la tolerante (quote);
   * cambiarla aquí cambia a las dos — no admite dos cuerpos.
   */
  private isSellable(item: InventoryItem): boolean {
    return item.ownerType === 'platform' && ['listed', 'in_stock'].includes(item.status);
  }

  /**
   * Resuelve el precio de venta de cada línea (SEC-A1: server-side; la fila del día o el cuerpo único) y acumula
   * el subtotal. Cuerpo ÚNICO de la regla de precios para strict Y lenient: `PRICE_PENDING`
   * conserva su semántica de 422 en ambos (en el quote se evalúa DESPUÉS de la poda porque aquí
   * solo entran ítems ya validados).
   */
  private async buildLines(
    items: SaleItem[],
    /**
     * ⭐ Los dos diales que derivan `P`, **izados una vez por petición**. Si se omite, se leen aquí
     * (uso single). ⛔ Nunca se leen **por ítem**: dos ítems del mismo carrito derivados con diales
     * distintos producirían un subtotal que no corresponde a ninguna posición del dial.
     */
    dials?: IvaDials,
  ): Promise<{ subtotalCents: number; lines: OrderLineData[] }> {
    const iva = dials ?? (await this.settings.getIvaDials());
    const lines: OrderLineData[] = [];
    let subtotalCents = 0;
    const decisions = await this.saleDecisionsOf(items, iva);
    // v1.116⟨ids⟩ (§IDS.5): la versión de cada línea (una lectura de productos de liga por carrito, solo si hay `cardProductId`).
    const stamps = items.some((i) => i.cardProductId != null)
      ? await this.pricing.findStampedProducts(items.map((i) => i.cardProductId))
      : new Map<number, StampRef>();
    for (const [i, item] of items.entries()) {
      const d = decisions[i];
      // R1: el subtotal es la SUMA EXACTA de los precios exhibidos (enteros ya redondeados por
      // unidad) ⇒ el criterio 194 (`Σ items[].unitPriceCents == subtotalCents`) se cumple **por
      // construcción**, no por cuidado del implementador.
      subtotalCents += d.unitPriceCents;
      lines.push({
        inventoryItemId: item.id,
        cardSnapshot: this.cardSnapshot(item),
        unitPriceCents: d.unitPriceCents,
        // v2.0 (§N.8): los cuatro campos de instrumentación viajan CON la línea, así que se persisten
        // en la MISMA transacción que congela `unitPriceCents` — no pueden desincronizarse.
        marketMxnCents: d.marketMxnCents,
        priceBasis: d.priceBasis,
        marketBracket: d.marketBracket,
        finish: d.finish,
        ...frozenVersionColumnsOf(pieceVersionOf(item, stamps)),
      });
    }
    return { subtotalCents, lines };
  }

  /**
   * 💰 v1.113⟨portada⟩ (API_CONTRACT §DYN.5.7) — **SE COBRA LA FILA DEL DÍA**, la misma que exhibe la tienda (I-3). Por pieza:
   *   fila `priced`  ⇒ su `P` y su instrumentación tal cual (aunque `PriceReference` o un dial ya se hayan movido: espera al
   *                    siguiente cálculo);
   *   fila `pending` ⇒ el mismo `PRICE_PENDING` de siempre (no se exhibe, no se cobra);
   *   sin fila       ⇒ cálculo en vivo por el cuerpo único (= lo que exhibe el lector, §DYN.5.6) + `missing_row` encolado.
   * ⛔ Ni `min`/`max` entre fila y vivo, ni recalcular con fila presente: son las dos mutaciones de DYN-B16. Las filas, en UNA
   * lectura por carrito.
   */
  private async saleDecisionsOf(items: SaleItem[], iva: IvaDials): Promise<SaleDecision[]> {
    // TL-DYN-1: «fila o vivo» vive en UN sitio (`ListingPriceService.chargeDecisionsFor`). Sin el servicio (dobles unitarios
    // que construyen a mano) no hay filas que leer: todo en vivo, que es lo que daba la rama «sin fila».
    if (this.listingPrices) return this.listingPrices.chargeDecisionsFor(items, iva);
    const out: SaleDecision[] = [];
    for (const item of items) out.push(await this.decider.decide(item, iva));
    return out;
  }

  /**
   * `L` (escala de lista) de una pieza tal como la vende la tienda (fila del día o vivo); lanza `PRICE_PENDING` si no se
   * vende. Su único uso es «¿resuelve?» (`sellableStatusFor`).
   */
  private async salePriceOf(item: SaleItem): Promise<number> {
    return (await this.saleDecisionsOf([item], await this.settings.getIvaDials()))[0].listPriceCents;
  }

  /**
   * Valida disponibilidad y resuelve el precio de venta de cada línea del carrito — versión
   * ESTRICTA, usada por los DOS caminos de SESSION (con cuenta y de invitado). Fuente ÚNICA de la
   * regla de venta (delega en `isSellable`/`buildLines`): comprar como invitado NO cambia
   * condiciones comerciales (mismo precio, mismas validaciones).
   * `NOT_FOUND` global si algún id no resuelve; `ITEM_UNAVAILABLE` si la pieza no es de plataforma
   * o no está en `{listed, in_stock}`; `PRICE_PENDING` si no tiene precio de venta resoluble.
   * v1.21.3-quote-prune: session se queda estricta A PROPÓSITO (anti double-sell, caso v de
   * ARCHITECTURE §4.21h-1); la resolución por ítem vive SOLO en `priceCartForQuote` (quotes).
   */
  async priceCartForOrder(
    inventoryItemIds: string[],
    /**
     * v1.68.1 (pool de conexiones) — piezas que YA están `reserved` por una orden `pending` MÍA, con
     * su línea congelada. Son vendibles para mí (§4-R.2: reuso y sustitución las recuperan) y su
     * precio congelado es el respaldo si el de catálogo ya no resuelve.
     */
    ownReserved: Map<string, OrderItem> = new Map(),
  ): Promise<PricedCart> {
    const items = await this.loadItems(inventoryItemIds);
    for (const item of items) {
      const mine = item.status === 'reserved' && ownReserved.has(item.id);
      if (!this.isSellable(item) && !mine) {
        throw BusinessException.conflict('ITEM_UNAVAILABLE', `Item ${item.folio} unavailable`);
      }
    }
    // ⭐ Los diales se izan **una vez por carrito**, ⛔ jamás por ítem: dos líneas derivadas con
    // posiciones distintas del dial darían un subtotal que no corresponde a ninguna posición.
    const ivaDials = await this.settings.getIvaDials();
    const lines: OrderLineData[] = [];
    let subtotalCents = 0;
    for (const item of items) {
      const frozen = ownReserved.get(item.id);
      let line: OrderLineData;
      try {
        line = (await this.buildLines([item], ivaDials)).lines[0];
      } catch (e) {
        // Una pieza ya reservada por mí conserva su precio congelado: no se re-precia ni se rompe
        // el reintento porque el catálogo dejó de resolver (§4-R.2 regla 5).
        // ⚠ COND-1: SOLO `PRICE_PENDING`. Ver {@link isPricePending}.
        if (!(isPricePending(e) || isCostFloorHeld(e)) || !frozen) throw e;
        line = this.frozenLine(item, frozen);
      }
      subtotalCents += line.unitPriceCents;
      lines.push(line);
    }
    return { items, subtotalCents, lines, ivaDials };
  }

  /**
   * ⭐ v1.68.1 — **el pricing va FUERA de la transacción del checkout, y eso es money-safety, no
   * rendimiento.** Medido en CI (`connection_limit=5`, run 34624748695) y reproducido en local: con el
   * pricing DENTRO de la `tx`, cada checkout retiene la conexión de su transacción y pide una SEGUNDA
   * para `PricingService.getReference` (otro servicio, otro handle). Con N checkouts concurrentes ≥
   * pool/2 el pool se agota y la petición muere con `Timed out fetching a new connection` ⇒ 500 en una
   * ruta de dinero. La carrera de §4-R.7 R-3 daba **0/10** así.
   *
   * Preciar antes de la puerta NO relaja ningún invariante: quien impide la doble venta es el
   * `updateMany` guardado de `reserveItems` (`status ∈ {listed,in_stock}` + `count===1`) DENTRO de la
   * transacción, no esta lectura. Es, además, lo que se hacía antes de v1.68.
   *
   * El pre-scan de reservas propias es **best-effort** (fuera del candado): si una pieza pasa a ser mía
   * entre el escaneo y el precio, el precio lanza `ITEM_UNAVAILABLE` y se REINTENTA una vez con el
   * escaneo fresco. La decisión autoritativa la toma igualmente el escaneo de dentro del candado.
   */
  async priceCartOutsideGate(
    inventoryItemIds: string[],
    /** Sin identidad (invitado sin `retryOfCheckoutToken`) no hay reserva propia: conducta de hoy. */
    owner?: { userId: string } | { orderId: string },
  ): Promise<PricedCart> {
    if (!owner) return this.priceCartForOrder(inventoryItemIds);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const own = await this.findOwnLiveReservations(this.prisma, inventoryItemIds, owner, new Date());
      const ownReserved = new Map<string, OrderItem>();
      for (const o of own) {
        const held = new Set(o.heldItemIds);
        for (const oi of o.order.items) if (held.has(oi.inventoryItemId)) ownReserved.set(oi.inventoryItemId, oi);
      }
      try {
        return await this.priceCartForOrder(inventoryItemIds, ownReserved);
      } catch (e) {
        const retriable =
          attempt === 0 && e instanceof BusinessException && e.code === 'ITEM_UNAVAILABLE';
        if (!retriable) throw e;
      }
    }
    // Inalcanzable (el segundo intento lanza o devuelve), pero el tipo lo exige.
    return this.priceCartForOrder(inventoryItemIds);
  }

  /**
   * v1.21.3-quote-prune (§4, §4-G.1) — resolución POR ÍTEM con poda amable, SOLO para los dos
   * endpoints de QUOTE. El carrito vive en `localStorage` como ids de piezas físicas ÚNICAS: al
   * venderse desaparecen, y un id muerto NO debe reventar la cotización entera con `404`/`409`
   * globales. Aquí ningún id produce error: los que no resuelven (`cardName: null`) o existen pero
   * no pasan `isSellable` (`cardName` con nombre, para el aviso del front) se devuelven en
   * `unavailableItems` (SIEMPRE presente; `[]` si todo el carrito resuelve) y `lines`/`subtotal`
   * se calculan SOLO con los válidos.
   * MISMA regla de venta y de precios que session (`isSellable` + `buildLines`): esto solo cambia
   * el TRANSPORTE del fallo (poda vs. excepción), nunca el criterio. `PRICE_PENDING` (422) se
   * conserva y se evalúa DESPUÉS de la poda: solo lo dispara un ítem VÁLIDO sin precio.
   */
  async priceCartForQuote(
    inventoryItemIds: string[],
    // v1.68.1 (§4-R.5): quién pregunta. Sin identidad ⇒ conducta de hoy, literal.
    owner?: QuoteOwner,
    now = new Date(),
    // 💰 v1.110 (§DSC.5 «Reuso»): el congelado de la orden propia rige SOLO con el MISMO código (o ninguno en los dos
    // lados). Si difiere, ⛔ ni su desglose ni sus precios congelados (lo cobrado con OTRO código): las piezas propias se
    // cotizan en lectura, como las ajenas.
    discountCode: string | null = null,
  ): Promise<PricedCart & {
    unavailableItems: UnavailableCartItemDTO[];
    ownReservation: OwnReservationDTO | null;
    /** Piezas del carrito reservadas por una orden PROPIA (`items[].reservedByYou: true`). */
    reservedByYou: Set<string>;
    /** La orden propia cuyo desglose CONGELADO rige el quote (`coversCart` y no vencida); si no, `null`. */
    frozenOrder: Order | null;
  }> {
    // Un id repetido en el carrito no debe cotizar (ni podar) dos veces la misma pieza única.
    const uniqueIds = [...new Set(inventoryItemIds)];
    const found = await this.prisma.inventoryItem.findMany({
      where: { id: { in: uniqueIds } },
      include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
    });
    const byId = new Map(found.map((i) => [i.id, i]));

    // ⭐ v1.68.1 — la reserva PROPIA es disponible. El eje es la ORDEN (`reservedByOrderId → Order
    // pending del cliente`), nunca el `userId`/`guestEmail` de la pieza (candado R-8). Una reserva
    // propia VENCIDA y aún no barrida sigue siendo propia (`expired: true`), nunca «ajena».
    const ownOrders = owner
      ? await this.prisma.order.findMany({
          where: {
            status: 'pending',
            ...('userId' in owner ? { userId: owner.userId } : { id: owner.orderId }),
            reservedItems: { some: { id: { in: uniqueIds }, status: 'reserved' } },
          },
          include: {
            items: true,
            reservedItems: { where: { status: 'reserved' }, select: { id: true, reservedUntil: true } },
          },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const reservedByYou = new Set<string>();
    for (const o of ownOrders) for (const r of o.reservedItems) reservedByYou.add(r.id);

    let ownReservation: OwnReservationDTO | null = null;
    let frozenOrder: Order | null = null;
    if (ownOrders.length > 0) {
      const { reservedItems, items: orderItems, ...order } = ownOrders[0];
      // ⚠ SB-D7 — **aquí decía `?? 0`, y `new Date(0)` es «1970-01-01», una cifra INVENTADA.** Una
      // pieza LEGADA (reservada antes de M-53) no tiene `reservedUntil`: su vencimiento es
      // **desconocido**, no «hace 56 años». El DTO lo publica (`ownReservation.reservedUntil`, §4-R.5)
      // y el front lo pinta, así que el `?? 0` ponía una fecha falsa en pantalla. Ahora: si CUALQUIER
      // pieza no tiene vencimiento, el vencimiento de la orden es `null` (desconocido).
      // El veredicto NO cambia: `expired` ya trataba `null` como vencida, igual que trataba el 0.
      const untils = reservedItems.map((r) => r.reservedUntil?.getTime() ?? null);
      const reservedUntil =
        untils.length > 0 && untils.every((t): t is number => t !== null)
          ? new Date(Math.min(...untils.filter((t): t is number => t !== null)))
          : null;
      const expired = reservedUntil == null || reservedUntil.getTime() <= now.getTime();
      const orderSet = new Set(orderItems.map((i) => i.inventoryItemId));
      const held = new Set(reservedItems.map((r) => r.id));
      const coversCart =
        ownOrders.length === 1 &&
        orderSet.size === uniqueIds.length &&
        uniqueIds.every((id) => orderSet.has(id) && held.has(id));
      ownReservation = { orderId: order.id, orderNumber: order.orderNumber, reservedUntil, expired, coversCart };
      if (coversCart && !expired && (await sameCodeAsOrder(this.prisma, order.id, discountCode))) frozenOrder = order;
    }
    const frozenLineByItem = new Map(
      frozenOrder ? ownOrders[0].items.map((oi) => [oi.inventoryItemId, oi]) : [],
    );

    const valid: SaleItem[] = [];
    const unavailableItems: UnavailableCartItemDTO[] = [];
    for (const id of uniqueIds) {
      const item = byId.get(id);
      if (!item) {
        unavailableItems.push({ inventoryItemId: id, cardName: null });
      } else if (this.isSellable(item) || (item.status === 'reserved' && reservedByYou.has(id))) {
        valid.push(item);
      } else {
        // §4.34a.2 — un sellado no disponible se nombra por su identidad de sellado, no por el ancla.
        // Se proyecta explícito (el `sealedProduct` unido aquí trae otra forma — solo precio); el
        // nombre sale del snapshot por-pieza, que es lo que la cascada usa fuera del join de catálogo.
        unavailableItems.push({
          inventoryItemId: id,
          cardName: pieceDisplayIdentityOf({
            productType: item.productType,
            card: item.card,
            sealedProductId: item.sealedProductId,
            sealedProductName: item.sealedProductName,
            sealedImageUrl: item.sealedImageUrl,
          }).name,
        });
      }
    }
    // Precios: CONGELADOS de la orden propia si rige (§4-R.2 regla 5: lo que el PI cobra); si no, en
    // lectura, como hoy. `PRICE_PENDING` se evalúa sobre los válidos SIN reserva propia; una pieza
    // propia sin precio en lectura cae a su precio congelado (ya lo tuvo al reservarse).
    // ⭐ Izados una vez por carrito (ver `priceCartForOrder`).
    const ivaDials = await this.settings.getIvaDials();
    const lines: OrderLineData[] = [];
    const keptItems: SaleItem[] = [];
    let subtotalCents = 0;
    for (const item of valid) {
      const frozen = frozenLineByItem.get(item.id);
      let line: OrderLineData;
      if (frozen) {
        line = this.frozenLine(item, frozen);
      } else if (reservedByYou.has(item.id)) {
        try {
          line = (await this.buildLines([item], ivaDials)).lines[0];
        } catch (e) {
          const own = ownOrders.flatMap((o) => o.items).find((oi) => oi.inventoryItemId === item.id);
          // ⚠ COND-1: SOLO `PRICE_PENDING`. Ver {@link isPricePending}.
          if (!(isPricePending(e) || isCostFloorHeld(e)) || !own) throw e;
          line = this.frozenLine(item, own);
        }
      } else {
        try {
          line = (await this.buildLines([item], ivaDials)).lines[0];
        } catch (e) {
          // §PISO-COSTO F1 (PC-6c): una pieza `held` es «no disponible» SOLO en su línea; las demás se cotizan.
          if (!isCostFloorHeld(e)) throw e;
          this.logger.warn(`cotización: pieza ${item.id} fuera por freno de costo (${e.reason}, ${e.skuKey})`);
          unavailableItems.push({
            inventoryItemId: item.id,
            cardName: pieceDisplayIdentityOf({
              productType: item.productType,
              card: item.card,
              sealedProductId: item.sealedProductId,
              sealedProductName: item.sealedProductName,
              sealedImageUrl: item.sealedImageUrl,
            }).name,
          });
          continue;
        }
      }
      keptItems.push(item);
      subtotalCents += line.unitPriceCents;
      lines.push(line);
    }
    return {
      items: keptItems,
      subtotalCents,
      lines,
      ivaDials,
      unavailableItems,
      ownReservation,
      reservedByYou,
      frozenOrder,
    };
  }

  /** Línea de quote con el precio CONGELADO de la `OrderItem` propia (la instrumentación viaja tal cual se congeló). */
  private frozenLine(
    item: InventoryItem & { card: Card & { set?: CardSet | null } },
    oi: {
      unitPriceCents: number;
      marketMxnCents: number | null;
      priceBasis: PriceBasis | null;
      marketBracket: MarketBracket | null;
      finish: Finish | null;
      language?: CardLanguage;
      stampType?: StampType | null;
      stampLabel?: string | null;
      patternCode?: string | null;
      patternLabel?: string | null;
    },
  ): OrderLineData {
    return {
      inventoryItemId: item.id,
      cardSnapshot: this.cardSnapshot(item),
      unitPriceCents: oi.unitPriceCents,
      marketMxnCents: oi.marketMxnCents,
      priceBasis: oi.priceBasis ?? 'market',
      marketBracket: oi.marketBracket,
      finish: oi.finish ?? item.finish,
      // v1.116⟨ids⟩: la versión TAL CUAL se congeló en la línea propia.
      language: oi.language ?? 'en',
      stampType: oi.stampType ?? null,
      stampLabel: oi.stampLabel ?? null,
      patternCode: oi.patternCode ?? null,
      patternLabel: oi.patternLabel ?? null,
    };
  }

  /**
   * v1.21 (M-25): siguiente número legible de pedido `TCG-000123` desde la secuencia Postgres
   * `order_number_seq`. Mismo patrón que `inventory_folio_seq` (`PrismaService.nextFolio`); se
   * implementa aquí —y no en `PrismaService`— porque `src/prisma/` es zona de otro stream.
   */
  async nextOrderNumber(db: Prisma.TransactionClient = this.prisma): Promise<string> {
    // H3 (money-safety): `$queryRaw` con tagged template (parametrizado) en vez de `$queryRawUnsafe`.
    // La sentencia no lleva entradas del cliente, pero se prefiere la puerta segura por defecto
    // (mismo patrón que `master-set.service.ts`), para no dejar una superficie `Unsafe` viva.
    //
    // v1.68.1 — `db`: dentro del checkout se pasa el `tx`. No es cosmético: con `this.prisma` se pedía
    // una SEGUNDA conexión mientras la transacción retenía la suya, y con el pool de CI
    // (`connection_limit=5`) N checkouts concurrentes lo agotaban (500 en ruta de dinero). `nextval` NO
    // es transaccional: pedirlo por el `tx` no lo ata al commit (un rollback deja un hueco, que es
    // inocuo — un número duplicado no lo sería).
    const rows = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('order_number_seq') AS nextval`;
    return `TCG-${String(Number(rows[0].nextval)).padStart(6, '0')}`;
  }

  /**
   * POST /checkout/quote (§4) — v1.21.3-quote-prune: resolución POR ÍTEM. Los ids muertos del
   * carrito viajan en `unavailableItems` (siempre presente) con `200`; `items` y `breakdown` se
   * calculan SOLO con los válidos. Carrito 100 % muerto ⇒ `items: []` y breakdown EN CEROS (misma
   * forma; NO se corre el gross-up: cotizar la nada no puede producir un fee fijo > 0).
   * Session (`createSession`, abajo) NO usa esta ruta: sigue estricta.
   */
  async quote(
    inventoryItemIds: string[],
    userId?: string,
    opts: { discountCode?: unknown; ip?: string | null; accessoryLines?: readonly AccessoryLineInput[]; deckPulls?: readonly DeckPullInput[] } = {},
  ) {
    const code = normalizeDiscountCode(opts.discountCode);
    const {
      items,
      subtotalCents,
      lines,
      ivaDials,
      unavailableItems,
      ownReservation,
      reservedByYou,
      frozenOrder,
    } = await this.priceCartForQuote(inventoryItemIds, userId ? { userId } : undefined, new Date(), code);
    // 💰 §BOVEDA-WA-ACC (2.1, BWA-5): con accesorios o paquete, (3)–(5) de §AC.19.4 con las piezas YA podadas; sin ellos ⛔ no se
    // lee nada más (I-AC-5) y la respuesta es la de hoy. La disponibilidad cuenta lo apartado por la propia reserva (`extra`).
    const withAcc = hasAccessoryCart(opts);
    const acc: QuoteAccessoryPart = withAcc ? await this.quoteAccountAccessories(opts, userId, lines.map((l) => l.inventoryItemId)) : EMPTY_QUOTE_ACCESSORY_PART;
    // 💰 v1.110 (§DSC.5): `priceCartForQuote` ya exigió el MISMO código para congelar. Con accesorios no hay desglose congelado:
    // el congelado de una orden propia describe SOLO sus piezas.
    const frozen = withAcc ? null : frozenOrder;
    if (code !== null) {
      return this.quoteWithCode({ code, userId, ip: opts.ip ?? null, items, lines, subtotalCents, ivaDials, unavailableItems, ownReservation, reservedByYou, frozenOrder: frozen, ...(withAcc ? { acc } : {}) });
    }
    const previews = this.toOrderItemPreviews(items, lines, reservedByYou);
    // ⚠️ La MISMA `r` que derivó cada `P` (ver `createSession`): ⛔ no una segunda lectura del dial.
    const ivaPct = ivaDials.ivaRatePct;
    const accEmpty = acc.accessoryLines.length === 0 && acc.energyBundles.length === 0;
    // v1.68.1 (§4-R.5): con reserva propia que cubre el carrito y no vencida, el desglose es el
    // CONGELADO de esa orden (lo que el PI cobra), para que pantalla y cobro no discrepen.
    const breakdown: BreakdownDTO = frozen
      ? this.breakdownOf(frozen)
      : lines.length === 0 && accEmpty
        ? this.zeroCartBreakdown(ivaPct)
        : computeCartBreakdown(subtotalCents + acc.subtotalCents, ivaPct);
    return { items: previews, breakdown, unavailableItems, ownReservation, ...(withAcc ? this.accessoryQuoteFields(acc, acc.accessoryLines) : {}) };
  }

  /**
   * 💰 §CREDITO-TIENDA §6 — añade `storeCredit` a una cotización ya armada: `null` sin saldo; con saldo siempre viaja (sin
   * `useStoreCredit`, `appliedCents 0`). El crédito apartado por una reserva PROPIA de este carrito cuenta como disponible, y
   * si la cotización es la congelada de esa orden, se muestra lo apartado (lo que el reuso conserva).
   */
  async withStoreCredit<
    T extends {
      items: { inventoryItemId: string; unitPriceCents: number }[];
      breakdown: BreakdownDTO;
      ownReservation: OwnReservationDTO | null;
      accessoryLines?: { lineTotalCents: number }[];
      energyBundles?: { priceCents: number }[];
    },
  >(res: T, userId: string, opts: { useStoreCredit: boolean; withCode: boolean }): Promise<T & { storeCredit?: StoreCreditQuoteView | null }> {
    const credit = this.storeCredit;
    if (!credit) return res;
    const db = this.prisma as unknown as Prisma.TransactionClient;
    const ids = res.items.map((i) => i.inventoryItemId);
    const own = await db.inventoryItem.findMany({
      where: { id: { in: ids }, status: 'reserved', reservedByOrder: { userId, status: 'pending' } },
      select: { reservedByOrderId: true },
    });
    const accOrderIds = (res.accessoryLines?.length ?? 0) + (res.energyBundles?.length ?? 0) > 0 ? await ownAccessoryOrderIds(db, userId) : [];
    const orderIds = [...new Set([...own.map((o) => o.reservedByOrderId as string), ...accOrderIds])];
    const holds = orderIds.length
      ? await db.storeCreditHold.findMany({
          where: { orderId: { in: orderIds }, userId, status: 'reserved' },
          select: { orderId: true, amountCents: true, order: { select: { totalCents: true } } },
        })
      : [];
    // Una orden 100 % con crédito ya está pagada: su apartado no vuelve.
    const returnable = holds.filter((h) => h.amountCents < h.order.totalCents);
    const types = await db.inventoryItem.findMany({ where: { id: { in: ids } }, select: { id: true, productType: true } });
    const typeOf = new Map(types.map((t) => [t.id, t.productType as string]));
    const plan = await planCheckoutCredit(db, credit, {
      userId,
      lines: res.items.map((i) => ({ productType: typeOf.get(i.inventoryItemId) ?? '', unitPriceCents: i.unitPriceCents })),
      accessoryCents:
        (res.accessoryLines ?? []).reduce((a, l) => a + l.lineTotalCents, 0) + (res.energyBundles ?? []).reduce((a, b) => a + b.priceCents, 0),
      totalCents: res.breakdown.totalCents,
      ownHeldCents: returnable.reduce((a, h) => a + h.amountCents, 0),
    });
    if (plan.balanceCents <= 0) return { ...res, storeCredit: null };
    const frozen = returnable.find((h) => h.orderId === res.ownReservation?.orderId && h.order.totalCents === res.breakdown.totalCents);
    const applied = !opts.useStoreCredit || opts.withCode ? 0 : (frozen?.amountCents ?? plan.appliedCents);
    return {
      ...res,
      storeCredit: {
        balanceCents: plan.balanceCents,
        eligibleCents: plan.eligibleCents,
        appliedCents: applied,
        cardCents: res.breakdown.totalCents - applied,
        unavailableReason: frozen && applied > 0 ? null : plan.unavailableReason,
        scope: plan.scope,
      },
    };
  }

  private requireStoreCredit(): { credit: StoreCreditService; payments: PaymentsService } {
    if (!this.storeCredit || !this.payments) throw new Error('StoreCreditService/PaymentsService no inyectados en OrdersService');
    return { credit: this.storeCredit, payments: this.payments };
  }

  /**
   * 💰 §CREDITO-TIENDA §2.1 — liquida una compra pagada 100 % con crédito (cuerpo único de `PaymentsService`). ⛔ Nunca
   * lanza: el crédito ya salió del saldo, así que un fallo lo reintenta `store-credit-sweep`.
   */
  async settleStoreCreditOrder(orderId: string): Promise<void> {
    try {
      await this.requireStoreCredit().payments.settleCreditCoveredOrder(orderId);
    } catch (e) {
      this.logger.error(`store-credit: no se pudo liquidar el pedido ${orderId} (lo reintenta el barrido): ${(e as Error).message}`);
    }
  }

  /** §BOVEDA-WA-ACC: la parte aditiva del quote con accesorios (la misma forma que el del invitado, sin caja ni envío). */
  private accessoryQuoteFields(acc: QuoteAccessoryPart, accessoryLines: QuoteAccessoryPart['accessoryLines']) {
    return {
      accessoryLines,
      energyBundles: acc.energyBundles,
      energyBundleOffers: acc.energyBundleOffers,
      unavailableAccessories: acc.unavailableAccessories,
      unavailableBundles: acc.unavailableBundles,
    };
  }

  private async quoteAccountAccessories(
    opts: { accessoryLines?: readonly AccessoryLineInput[]; deckPulls?: readonly DeckPullInput[] },
    userId: string | undefined,
    prunedInventoryItemIds: string[],
  ): Promise<QuoteAccessoryPart> {
    const db = this.prisma as unknown as Prisma.TransactionClient;
    const ownIds = userId ? await ownAccessoryOrderIds(db, userId) : [];
    return quoteAccessoryPart(db, this.decksMeta, {
      lines: opts.accessoryLines ?? [],
      pulls: opts.deckPulls ?? [],
      prunedInventoryItemIds,
      extra: ownIds.length > 0 ? await ownAccessoryReservedOf(db, ownIds) : undefined,
    });
  }

  /**
   * 💰 v1.110⟨descuentos⟩ (§DSC.6) — `POST /checkout/quote` CON código: siempre `200`, el resultado en `discount`. Con
   * `applied`, `breakdown` e `items[]` ya van descontados (`unitPriceCents` = cobrado; `unitDiscountCents` y
   * `unitPriceBeforeDiscountCents` si > 0); con cualquier otro resultado, el `breakdown` es el de hoy sin código. La
   * orquestación (bloqueo, validez, intentos) es `DiscountsService.quoteOutcome`; aquí solo el precio de la bóveda.
   */
  private async quoteWithCode(q: {
    code: string;
    userId?: string;
    ip: string | null;
    items: Awaited<ReturnType<OrdersService['priceCartForQuote']>>['items'];
    lines: OrderLineData[];
    subtotalCents: number;
    ivaDials: IvaDials;
    unavailableItems: UnavailableCartItemDTO[];
    ownReservation: OwnReservationDTO | null;
    reservedByYou: Set<string>;
    frozenOrder: Order | null;
    /** §BOVEDA-WA-ACC: los accesorios del carrito (solo cuando la petición los lleva). */
    acc?: QuoteAccessoryPart;
  }) {
    const ivaPct = q.ivaDials.ivaRatePct;
    const acc = q.acc ?? EMPTY_QUOTE_ACCESSORY_PART;
    const tail = { unavailableItems: q.unavailableItems, ownReservation: q.ownReservation };
    if (q.frozenOrder) {
      // La orden propia con ESTE código: lo que su PI cobra, sin recalcular (§4-R.5 + §DSC.5). `q.lines` ya son lo cobrado.
      const unit = await frozenPieceDiscountsOf(this.prisma, q.frozenOrder.id);
      const discount = await this.requireDiscounts().appliedOfOrder(this.prisma, q.frozenOrder);
      return { items: this.quoteItemPreviews(q.items, q.lines, q.reservedByYou, unit), breakdown: this.breakdownOf(q.frozenOrder), ...tail, ...(discount ? { discount } : {}) };
    }
    const { discount, applied } = await this.requireDiscounts().quoteOutcome({
      code: q.code,
      throttle: q.userId ? { ip: q.ip, userId: q.userId } : { ip: q.ip },
      customer: q.userId ? await this.accountCustomer(q.userId) : {},
      excludeOrderIds: q.ownReservation ? [q.ownReservation.orderId] : [],
      price: (terms) =>
        priceVaultCartWithCode([...pieceDiscountLines(q.items, q.lines), ...accessoryDiscountLines(acc.accessoryLines), ...bundleDiscountLines(acc.energyBundles)], terms, ivaPct),
    });
    const accEmpty = acc.accessoryLines.length === 0 && acc.energyBundles.length === 0;
    if (!applied) {
      const breakdown = q.lines.length === 0 && accEmpty ? this.zeroCartBreakdown(ivaPct) : computeCartBreakdown(q.subtotalCents + acc.subtotalCents, ivaPct);
      return { items: this.toOrderItemPreviews(q.items, q.lines, q.reservedByYou), breakdown, ...tail, discount, ...(q.acc ? this.accessoryQuoteFields(acc, acc.accessoryLines) : {}) };
    }
    const charged = q.lines.map((l) => chargedPieceLine(l, applied.unitDiscountCents));
    return {
      items: this.quoteItemPreviews(q.items, charged, q.reservedByYou, applied.unitDiscountCents),
      breakdown: applied.breakdown,
      ...tail,
      discount,
      ...(q.acc ? this.accessoryQuoteFields(acc, acc.accessoryLines.map((l, i) => discountedAccessoryLine(l, i, applied.unitDiscountCents))) : {}),
    };
  }

  /**
   * 💰 v1.110.3 (§DSC.6) — LA vista previa de las piezas de un quote con rebaja (cuenta e invitado, vivo y congelado):
   * `lines` YA son lo cobrado y `unit` la rebaja por unidad; la proyección de lectura la pone `projectLineDiscount`.
   */
  quoteItemPreviews(
    items: Parameters<OrdersService['toOrderItemPreviews']>[0],
    lines: Parameters<OrdersService['toOrderItemPreviews']>[1],
    reservedByYou: Set<string>,
    unit: ReadonlyMap<string, number>,
  ) {
    return this.toOrderItemPreviews(items, lines, reservedByYou).map((p) => projectLineDiscount(p, unit.get(p.inventoryItemId)));
  }

  /**
   * §5.2.5 — proyección de LECTURA de las líneas de un QUOTE, cuerpo ÚNICO para las DOS superficies
   * de cotización (`POST /checkout/quote` y `POST /checkout/guest/quote`, que ya comparten
   * `priceCartForQuote`). Se unifica aquí precisamente porque el defecto original —la miniatura
   * ausente— vivía duplicado: dos mapeos idénticos, y arreglar uno solo habría dejado el otro roto.
   *
   * **Cero consultas extra:** ambas rutas ya cargan `card` en memoria para preciar
   * (`include: { card: { include: { set: true } } }`), así que la clase (P) sale del objeto ya
   * cargado. La consulta batcheada solo hace falta en el histórico (`getOrder`).
   *
   * El puente es `InventoryItem.id → item.card`, que en un quote ES la pieza que se está cotizando
   * (no hay acta de compra todavía). En el HISTÓRICO, en cambio, la unión va por `cardSnapshot.cardId`
   * y está PROHIBIDO pasar por `inventoryItemId` (§5.2.5).
   *
   * Público solo para `GuestCheckoutService` (mismo módulo `orders/`), que ya delega en
   * `priceCartForQuote`: no es superficie HTTP.
   */
  toOrderItemPreviews(
    items: (InventoryItem & { card: Card & { set?: CardSet | null } })[],
    lines: OrderLineData[],
    // v1.68.1 (§4-R.5): `reservedByYou: true` SOLO en las piezas reservadas por una orden propia; omitido si falso.
    reservedByYou: Set<string> = new Set(),
  ): {
    inventoryItemId: string;
    card: OrderItemCardDTO;
    unitPriceCents: number;
    version: VersionDTO;
    finishLabel: FinishLabel;
    reservedByYou?: true;
  }[] {
    const cardByItemId = new Map<string, CardImageSource>(items.map((i) => [i.id, i.card]));
    const productIdOf = new Map(items.map((i) => [i.id, i.cardProductId]));
    return lines.map((l) => ({
      inventoryItemId: l.inventoryItemId,
      card: resolveOrderItemCard(l.cardSnapshot, cardByItemId.get(l.inventoryItemId)),
      unitPriceCents: l.unitPriceCents,
      // v1.116⟨ids⟩ (§IDS.5): `OrderItemPreview += version, finishLabel` — de la línea que se va a congelar.
      ...orderLineVersionOf(l, productIdOf.get(l.inventoryItemId)),
      ...(reservedByYou.has(l.inventoryItemId) ? { reservedByYou: true as const } : {}),
    }));
  }

  /**
   * Breakdown EN CEROS para el quote de un carrito 100 % podado (§4/§4-G.1): misma forma, todo 0
   * (nunca pantalla de error en el front). `ivaRatePct` conserva el dial vigente — es una tasa,
   * no un monto. El invitado lo extiende con `shippingFeeCents: 0` (no hay nada que enviar).
   */
  zeroCartBreakdown(ivaRatePct: number): BreakdownDTO {
    return {
      subtotalCents: 0,
      ivaCents: 0,
      ivaRatePct,
      processingFeeCents: 0,
      totalCents: 0,
      currency: 'MXN',
      // ⭐ El cero también tiene convención: es la que tendría el pedido si el carrito no estuviera
      // vacío. Sin ella, el front no sabría si el rótulo «IVA incluido» aplica a la línea siguiente.
      priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
      ivaIncluded: ivaIsIncluded(PRICE_CONVENTION_OF_NEW_ROWS),
    };
  }

  /**
   * §5.2.2 — construye la clase (F): los OCHO hechos de la compra que se CONGELAN. El retorno va
   * anotado a propósito (§5.2.7-b): con `FrozenCardFacts` explícito, añadir aquí un campo de
   * presentación —`imageSmallUrl` la primera— es un ERROR DE COMPILACIÓN, no un descuido.
   * La miniatura NO se persiste: se resuelve en lectura (`resolveOrderItemCard`).
   */
  private cardSnapshot(
    item: InventoryItem & { card: Card & { set?: CardSet | null } },
  ): FrozenCardFacts {
    // §4.34a.2 / §5.2.6 — para un sellado, `name` es el del `SealedProduct` (resolutor único, el
    // MISMO que mostró la tienda al pagar), NUNCA el `card.name` del ancla. `cardId`/`number`
    // (del ancla) se conservan como hechos del set. Para raw/graded, el resolutor rinde `card.name`.
    const name = pieceDisplayIdentityOf(item).name;
    const base: FrozenCardFacts = {
      cardId: item.cardId,
      name,
      setName: item.card.set?.name,
      number: item.card.number,
      productType: item.productType,
      rawCondition: item.rawCondition,
      gradingCompany: item.gradingCompany,
      gradeValue: item.gradeValue,
    };
    if (item.productType !== 'sealed') return base;
    // SOLO sellado: congela la identidad. `sealedProductName` se congela SOLO si hay un nombre real
    // (⛔ nunca la copia «Sellado sin identificar», que es display, no un hecho de la compra).
    const sealedName = resolvedSealedName(item);
    return {
      ...base,
      sealedProductId: item.sealedProductId ?? null,
      ...(sealedName != null ? { sealedProductName: sealedName } : {}),
    };
  }

  /**
   * T2 (techlead) — RESERVA ATÓMICA de piezas únicas, **fuente ÚNICA para las dos rutas de
   * fulfillment**. Antes vivía duplicada en `OrdersService` (bóveda) y `GuestCheckoutService`
   * (envío directo), y las copias ya habían DIVERGIDO: la de invitado añadía el guard
   * `ownerType='platform'` y la de bóveda no. Unificar aquí garantiza que el próximo arreglo se
   * aplique a ambas — es el punto donde se corrompe inventario, así que no admite dos versiones.
   *
   * Guardias (se conserva la versión CORRECTA, la que tenía el guard):
   *  - `ownerType: 'platform'` — cierra la ventana TOCTOU que dejaba el chequeo pre-transaccional
   *    de `priceCartForOrder`: entre aquel `findMany` y esta transacción, otro flujo podía cambiar la
   *    titularidad de la pieza y el checkout de bóveda la habría reservado igual.
   *  - `status ∈ {listed, in_stock}` + `count === 1` — dos checkouts concurrentes por la misma
   *    pieza: solo uno gana la transición a `reserved`; el otro recibe `ITEM_UNAVAILABLE`.
   *
   * `ownership` es el ÚNICO eje en el que difieren las dos rutas:
   *  - `null` (envío directo / invitado): NO se escribe titularidad. La pieza sigue siendo de la
   *    plataforma durante todo el ciclo — invariante §4-G.0-1 (un invitado no tiene bóveda).
   *  - `{ownerType:'customer', ownerUserId, ownershipStatus:'pending'}` (bóveda): la pieza pasa a
   *    la bóveda del comprador con titularidad pendiente hasta el settle.
   *
   * v1.68 (§4-R, M-53) — `reservation` es el DUEÑO y el VENCIMIENTO: toda reserva nueva escribe
   * `reservedByOrderId = <orden>` y `reservedUntil = now + TTL`. La orden se crea ANTES en la misma
   * transacción (la FK exige que exista); si esta reserva falla, la transacción entera se deshace.
   *
   * 💰 PT-IDS-1 (pentester, pase `db202174`) — **lo PRECIADO entra al CAS.** El precio y la versión de cada línea se
   * resuelven FUERA de la transacción (`priceCartOutsideGate`, v1.68.1) sobre la fila que se leyó entonces. Si entre esa
   * lectura y aquí el operador cambia `language` (o `listPriceCents`; o `cardProductId`, que hoy ninguna vía cambia, I-7; o,
   * v1.116.5, `gradingCompany`/`gradeValue` de una graduada listada, IDS-B29),
   * la reserva ganaba igual y la línea quedaba congelada con la versión y el precio de ANTES (medido: 20/20 forzadas,
   * 12/20 sueltas). Por eso `items` lleva esas columnas TAL COMO SE PRECIARON y el `where` las exige: si cambiaron,
   * `count 0` ⇒ `409 ITEM_UNAVAILABLE` (el código de siempre) y la tx entera se deshace. ⛔ No pasar aquí una fila
   * releída: tiene que ser la MISMA con la que se armó `lines` (candado `ids-pentest-fixes.e2e-spec.ts`).
   */
  async reserveItems(
    tx: Prisma.TransactionClient,
    items: PricedAs[],
    ownership: ReservationOwnership,
    reservation: { orderId: string; reservedUntil: Date },
    /** §PISO-COSTO SC-1: el precio COTIZADO de cada línea (`pieceId → unitPriceCents`) que se va a congelar; la reserva lo compara con el mínimo vigente. */
    quotedCents?: ReadonlyMap<string, number>,
  ): Promise<void> {
    // ⭐ §PISO-COSTO F1 (§5 «Reserva (carrera)», PC-6d, SC-1, SC-2): candado COMPARTIDO del SKU + `decide` recalculado DENTRO de esta transacción.
    await this.costFloor?.assertReservable(tx, items, quotedCents);
    for (const item of items) {
      const reserved = await tx.inventoryItem.updateMany({
        where: {
          id: item.id,
          ownerType: 'platform',
          status: { in: ['listed', 'in_stock'] },
          language: item.language,
          cardProductId: item.cardProductId,
          listPriceCents: item.listPriceCents,
          gradingCompany: item.gradingCompany,
          gradeValue: item.gradeValue,
        },
        data: {
          status: 'reserved',
          reservedByOrderId: reservation.orderId,
          reservedUntil: reservation.reservedUntil,
          ...(ownership ?? {}),
        },
      });
      if (reserved.count !== 1) {
        // Otro checkout ya reservó/vendió esta pieza (o cambió de estado/titularidad, o de lo preciado: PT-IDS-1).
        throw BusinessException.conflict('ITEM_UNAVAILABLE', `Item ${item.folio} unavailable`);
      }
    }
    // §PISO-COSTO F1 (§3, SC-2): las piezas reservadas salen de las existencias de su SKU. UNA sola fila de aviso durable por transacción de reserva
    // (no una por pieza), escrita en esta misma tx: si alguna línea falló arriba, la tx entera —y con ella el aviso— se deshace.
    await notifyStockChange(
      items.map((i) => i.id),
      tx,
    );
  }

  /**
   * A2 — compensación de la reserva ante fallo del PaymentIntent (fuente ÚNICA, T2). Devuelve cada
   * pieza a estado vendible y de plataforma, y marca la orden `failed`.
   *
   * v1.68 (§4-R.2 regla 2) — la guardia es `reservationGuard(orderId)`: `status:'reserved'` **y**
   * `reservedByOrderId = <esta orden>` (o `NULL`, reserva legada). Solo el DUEÑO libera: tras una
   * sustitución O1→O2, la compensación o el webhook de O1 NO pueden soltar la pieza que O2 acaba de
   * reservar. El `data` limpia dueño y vencimiento (`releaseReservationData`).
   *
   * Escribe la titularidad de plataforma SIEMPRE, también en el envío directo: ahí es un no-op
   * (la pieza nunca dejó de ser de la plataforma) y evita tener dos cuerpos que puedan divergir.
   */
  async releaseReservation(orderId: string, itemIds: string[], reason: 'internal_error' | 'expired' = 'internal_error'): Promise<void> {
    await this.prisma
      .$transaction(async (tx) => {
        // 💰 v1.84 LIVE-4 (TD-4, §14.4): CAS `pending → failed` PRIMERO; si no casa, la orden ya la movió otro
        // escritor (liquidada/reembolsada/contracargo) ⇒ ⛔ no se suelta nada.
        if (!(await failPendingOrder(tx, orderId, { reason }))) return;
        await tx.inventoryItem.updateMany({
          where: { id: { in: itemIds }, ...reservationGuard(orderId) },
          data: releaseReservationData,
        });
        await notifyStockChange(itemIds, tx); // §PISO-COSTO F1 (§3, SC-2): la compensación devuelve las piezas a las existencias
        // 💰 v1.86⟨accesorios⟩ (§AC.6 (2)): los apartados de accesorio de la orden, en la MISMA tx (candado AC-B37).
        await releaseAccessoryReservations(tx, orderId);
      })
      .catch((e: unknown) => {
        // v1.84 LIVE-4 (C-2 (d) del techlead, D-2): conducta SIN cambiar — la compensación es best-effort y el barrido
        // de reservas la reintenta —, pero ⛔ no en silencio: un fallo de BD aquí deja la reserva viva hasta el barrido.
        this.logger.error(
          JSON.stringify({
            event: 'orders.release_reservation_failed',
            orderId,
            itemCount: itemIds.length,
            error: e instanceof Error ? e.message : String(e),
          }),
        );
      });
  }

  /**
   * v1.68 (B3 unificado, §4-R.2/§4-R.4) — cierra la vía de cobro de una orden antes de soltar su
   * reserva. `closed: true` SOLO si el PaymentIntent quedó efectivamente `canceled` (o ya lo estaba);
   * si no, `status` trae lo que Stripe reporta (`processing`/`succeeded`/…) o `null` si no se pudo
   * determinar. **Ante la duda, `closed:false`**: no liberar es un coste acotado; liberar con el pago
   * vivo es un double-sell. Vivía en `GuestCheckoutService` (solo invitado); ahora la usan el barrido
   * de las DOS rutas y la SUSTITUCIÓN del reintento.
   */
  async closePaymentIntent(paymentIntentId: string): Promise<{ closed: boolean; status: string | null }> {
    // §BOVEDA-COBRADA-SIN-PIEZAS (punto 2): un voucher / transferencia pendiente NO se cancela mientras su `next_action` no
    // haya vencido (leído de Stripe): el cliente aún puede pagar en la tienda de conveniencia.
    const voucherUntil = await this.stripe.getPendingVoucherExpiry(paymentIntentId);
    if (voucherUntil && voucherUntil.getTime() > Date.now()) return { closed: false, status: 'requires_action' };
    try {
      const { status } = await this.stripe.cancelPaymentIntent(paymentIntentId);
      return { closed: status === 'canceled', status };
    } catch (e) {
      // Stripe lanza tanto si el PI YA estaba cancelado (inocuo, se puede liberar) como si ya se
      // PAGÓ (jamás liberar). Se desambigua consultando el estado real.
      const status = await this.stripe.getPaymentIntentStatus(paymentIntentId);
      if (status === 'canceled') return { closed: true, status };
      this.logger.error(
        `reservation: cancelación del PI ${paymentIntentId} falló (${(e as Error).message}); ` +
          `estado observado: ${status ?? 'desconocido'}.`,
      );
      return { closed: false, status };
    }
  }

  /**
   * ⭐⭐ v1.68 (§4-R.2) — PRE-SCAN de reservas PROPIAS que intersecan el carrito. Se llama SIEMPRE
   * bajo `lockReservationGate` y por el MISMO `tx` (candado → releer → decidir → escribir).
   * «Propia» = reservada por una orden `pending` cuyo cliente es quien llama: `userId` (con cuenta)
   * o la orden que el `retryOfCheckoutToken` resolvió (invitado). El eje es la ORDEN
   * (`reservedByOrderId`), nunca el `userId`/`guestEmail` de la pieza: un hecho, un sitio (R-1).
   * v1.68.1 (fila «Propia VENCIDA»): una propia con `reservedUntil <= now` y aún no barrida TAMBIÉN
   * entra — `heldAlive:false` ⇒ nunca reuso (renovar competiría con el barrido) pero SUSTITUIBLE
   * (money-safe: su PI se cancela antes), nunca «ajena» (candado R-9).
   */
  async findOwnLiveReservations(
    tx: Prisma.TransactionClient,
    cartIds: string[],
    owner: { userId: string } | { orderId: string },
    now: Date,
  ): Promise<OwnReservation[]> {
    const ids = [...new Set(cartIds)];
    const held = await tx.inventoryItem.findMany({
      where: {
        id: { in: ids },
        status: 'reserved',
        reservedByOrder:
          'userId' in owner
            ? { userId: owner.userId, status: 'pending' }
            : { id: owner.orderId, status: 'pending' },
      },
      select: { reservedByOrderId: true },
    });
    const orderIds = [
      ...new Set(held.map((h) => h.reservedByOrderId).filter((x): x is string => x != null)),
    ];
    if (orderIds.length === 0) return [];
    const orders = await tx.order.findMany({
      where: { id: { in: orderIds } },
      include: {
        // `items` COMPLETOS: en el pre-scan de precio sirven de respaldo CONGELADO (§4-R.2 regla 5)
        // cuando una pieza ya reservada por mí perdió su precio de catálogo.
        items: true,
        reservedItems: { where: { status: 'reserved' }, select: { id: true, reservedUntil: true } },
      },
    });
    return orders.map(({ reservedItems, ...order }) => ({
      order,
      heldItemIds: reservedItems.map((i) => i.id),
      heldAlive: reservedItems.every(
        (i) => i.reservedUntil != null && i.reservedUntil.getTime() > now.getTime(),
      ),
    }));
  }

  /**
   * v1.68 (§4-R.2 fila REUSO) — ¿la orden propia retiene EXACTAMENTE el carrito (como conjuntos) y
   * todas sus piezas siguen reservadas por ella y vivas? Un carrito con ids repetidos NO reusa: cae a
   * la conducta de hoy (`loadItems` ⇒ 404), igual que antes de v1.68.
   */
  isReusable(own: OwnReservation, cartIds: string[]): boolean {
    const cart = new Set(cartIds);
    if (cart.size !== cartIds.length) return false;
    const orderItems = new Set(own.order.items.map((i) => i.inventoryItemId));
    if (cart.size !== orderItems.size) return false;
    for (const id of cart) if (!orderItems.has(id)) return false;
    const held = new Set(own.heldItemIds);
    for (const id of orderItems) if (!held.has(id)) return false;
    return own.heldAlive;
  }

  /** v1.68 (§4-R.2 regla 4) — el reuso RENUEVA el TTL de las piezas de la orden. No escribe nada más. */
  async renewReservation(tx: Prisma.TransactionClient, orderId: string, now: Date): Promise<Date> {
    // §SPEI: la reserva de un pedido por transferencia vive hasta `paymentExpiresAt` (el reuso NO la acorta a 60 min ni la alarga).
    const own = await tx.order.findUnique({ where: { id: orderId }, select: { paymentMethod: true, paymentExpiresAt: true } });
    const reservedUntil = own?.paymentMethod === 'spei' && own.paymentExpiresAt ? own.paymentExpiresAt : reservedUntilFrom(now);
    await tx.inventoryItem.updateMany({
      where: { reservedByOrderId: orderId, status: 'reserved' },
      data: { reservedUntil },
    });
    // 💰 v1.86⟨accesorios⟩ (§AC.6 (3)): el reuso renueva también `reservedUntil` de los renglones de accesorio.
    await renewAccessoryReservations(tx, orderId, reservedUntil);
    return reservedUntil;
  }

  /**
   * ⭐⭐ v1.68 (§4-R.2 fila SUSTITUCIÓN) — sustituye UNA orden propia, EN ESTE ORDEN: (1) cancelar su
   * PaymentIntent en Stripe y comprobar que quedó `canceled` (B3); (2) liberar sus piezas guardadas
   * por `reservedByOrderId = vieja.id` y marcar la orden `failed`. Todo dentro del `tx` que tiene la
   * puerta: si (1) no confirma, se LANZA y la transacción se deshace ⇒ **cero escritura**.
   *  - `processing` | `succeeded` | `requires_capture` ⇒ `409 PAYMENT_IN_PROGRESS` (el pago puede o ya
   *    se consumó; el front lleva al cliente a ese pedido).
   *  - estado indeterminable ⇒ `503 PAYMENT_PROVIDER_UNAVAILABLE` (reintentar; nada cambió).
   * ⛔ El PI NUEVO se crea DESPUÉS del commit (`attachPaymentIntent`): «cancelar antes de crear»
   * (candado R-4).
   */
  /** Tope de la espera de R1(b); las pruebas lo bajan a 0 para forzar el atajo (sustituir sin esperar). */
  supersedeWaitMaxMs = SUPERSEDE_WAIT_MAX_MS;

  async supersedeOwnOrder(tx: Prisma.TransactionClient, own: OwnReservation): Promise<void> {
    let { order } = own;
    // §BOVEDA-COBRADA-SIN-PIEZAS R1(b): una orden `pending` SIN PI adjunto y de menos de 2 min es la de una petición que aún está
    // hablando con Stripe: se ESPERA (máx. 5 s) a que lo adjunte para cancelarlo con el flujo normal. Pasado el plazo se sustituye
    // igual: el CAS de `attachPaymentIntent` (R1a) hace perder a la petición lenta (cancela su PI y responde 409).
    if (!order.stripePaymentIntentId && Date.now() - order.createdAt.getTime() < SUPERSEDE_WAIT_AGE_MS) {
      const deadline = Date.now() + this.supersedeWaitMaxMs;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
        const fresh = await tx.order.findUnique({ where: { id: order.id }, select: { stripePaymentIntentId: true, status: true } });
        if (fresh?.status !== 'pending') return; // otro escritor ya la movió: nada que sustituir
        if (fresh.stripePaymentIntentId) {
          order = { ...order, stripePaymentIntentId: fresh.stripePaymentIntentId };
          break;
        }
      }
    }
    if (order.stripePaymentIntentId) {
      const closed = await this.closePaymentIntent(order.stripePaymentIntentId);
      if (!closed.closed) {
        if (
          closed.status === 'processing' ||
          closed.status === 'succeeded' ||
          closed.status === 'requires_capture' ||
          closed.status === 'requires_action' // voucher / transferencia vigente (punto 2)
        ) {
          throw BusinessException.conflict(
            'PAYMENT_IN_PROGRESS',
            `The payment of order ${order.orderNumber ?? order.id} is in progress; nothing was changed.`,
            { orderId: order.id, orderNumber: order.orderNumber },
          );
        }
        throw BusinessException.retriable(
          'PAYMENT_PROVIDER_UNAVAILABLE',
          'Could not confirm the cancellation of the previous PaymentIntent; nothing was changed. Please retry.',
        );
      }
    }
    // 💰 v1.84 LIVE-4 (TD-4, §14.4): CAS `pending → failed` PRIMERO. La lectura de la vieja fue SIN candado de fila y
    // B3 (arriba) habla con Stripe entre medias: si otro escritor la movió, ⛔ no se suelta nada y no se lanza (la
    // reserva nueva choca después con `ITEM_UNAVAILABLE` si las piezas ya no están libres).
    if (!(await failPendingOrder(tx, order.id, { reason: 'superseded' }))) return;
    await tx.inventoryItem.updateMany({
      where: {
        id: { in: order.items.map((i) => i.inventoryItemId) },
        ...reservationGuard(order.id),
      },
      data: releaseReservationData,
    });
    await notifyStockChange(order.items.map((i) => i.inventoryItemId), tx); // §PISO-COSTO F1 (§3, SC-2)
    // 💰 v1.86⟨accesorios⟩ (§AC.4 reuso, §AC.6 (2)): la sustitución suelta también los apartados de accesorio.
    await releaseAccessoryReservations(tx, order.id);
  }

  /**
   * v1.68 (§4-R.2 fila REUSO) — el MISMO PaymentIntent de la orden reusada: se relee de Stripe (el
   * `clientSecret` no se persiste). ⛔ No crea PI. Única excepción: una orden `pending` SIN PI (Stripe
   * falló al crearlo y la compensación no llegó): se crea ahora con la MISMA clave server-side
   * (`pi-order-<id>`) ⇒ sigue siendo UN PI por orden. Un fallo de red aquí NO libera nada: la reserva
   * queda intacta y se responde 503 para reintentar.
   */
  async paymentIntentForReuse(
    order: Order,
    metadata: Record<string, string>,
    inventoryItemIds: string[],
  ): Promise<{ paymentIntentId: string; clientSecret: string }> {
    if (!order.stripePaymentIntentId) {
      // VENTANA de la carrera (medida: 1/10 corridas sin esto): el que esperaba la puerta entra
      // justo tras el commit del ganador, cuando éste AÚN está en `attachPaymentIntent`. Antes de
      // recurrir al `attach` se relee la orden unas veces: si el PI aparece, es ÉSE (cero PI nuevos).
      for (let i = 0; i < 20 && !order.stripePaymentIntentId; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        const fresh = await this.prisma.order.findUnique({
          where: { id: order.id },
          select: { stripePaymentIntentId: true },
        });
        if (fresh?.stripePaymentIntentId) order = { ...order, stripePaymentIntentId: fresh.stripePaymentIntentId };
      }
    }
    if (!order.stripePaymentIntentId) {
      const created = await this.attachPaymentIntent({
        orderId: order.id,
        amountCents: cardChargeCents(order),
        metadata,
        inventoryItemIds,
      });
      return { paymentIntentId: created.id, clientSecret: created.clientSecret };
    }
    try {
      const pi = await this.stripe.retrievePaymentIntent(order.stripePaymentIntentId);
      return { paymentIntentId: pi.id, clientSecret: pi.clientSecret };
    } catch (e) {
      if (e instanceof BusinessException) throw e;
      throw BusinessException.retriable(
        'PAYMENT_PROVIDER_UNAVAILABLE',
        'Payment provider unavailable; your reservation is intact. Please retry.',
      );
    }
  }

  /**
   * El desglose CONGELADO de una orden (lo que su PaymentIntent cobra). El reuso no re-precia (§4-R.2 regla 5).
   * Constructor único en `frozen-breakdown.ts` (también lo usa el seguimiento de invitado §4-G.3, QA-REL-1).
   */
  breakdownOf(order: Order): BreakdownDTO {
    return frozenBreakdownOf(order);
  }

  /**
   * ⭐ v1.68 (§4-R.4, D-SB-1) — BARRIDO ÚNICO por vencimiento para las DOS rutas (bóveda e invitado):
   * piezas `reserved` con `reservedUntil < now`, agrupadas por `reservedByOrderId`. Por orden: **B3
   * primero** (cancelar el PI y comprobar `canceled`; si no, NO se libera, se registra y se reintenta
   * en la próxima pasada), luego liberar con `reservationGuard(orden)` y `Order → failed` (si seguía
   * `pending`). Cambio de conducta declarado: una orden de BÓVEDA `pending` también expira a los
   * `ORDER_RESERVATION_TTL_MIN` (hoy quedaba reservada hasta que Stripe cancelara el PI, que no cancela
   * solo).
   *
   * ⭐⭐ **SEC-SB-1 / C9 (v1.68.1)** — el barrido cubre TAMBIÉN la reserva LEGADA (`reservedByOrderId
   * IS NULL`, anterior a M-53), que **no la barría nadie**: `sweepStaleGuestOrders` solo mira
   * invitados `direct_ship`, y el `not: null` de aquí arriba las excluye por construcción. Como la
   * migración M-53 fue **sin backfill**, «legada» no es «lo que estaba en vuelo al desplegar»: es
   * **toda** pieza que estuviera `reserved` en ese instante, incluida la acumulación histórica de
   * órdenes de BÓVEDA `pending` que nunca tuvieron barrido (D-SB-1). Ver
   * {@link legacyExpiredByOrder} para la política y por qué no puede soltar una reserva con dueño
   * vivo.
   */
  async sweepExpiredReservations(
    now = new Date(),
  ): Promise<{ swept: number; skipped: number; legacy: number }> {
    const expired = await this.prisma.inventoryItem.findMany({
      where: { status: 'reserved', reservedByOrderId: { not: null }, reservedUntil: { lt: now } },
      select: { id: true, reservedByOrderId: true },
    });
    const byOrder = new Map<string, string[]>();
    for (const row of expired) {
      if (!row.reservedByOrderId) continue;
      byOrder.set(row.reservedByOrderId, [...(byOrder.get(row.reservedByOrderId) ?? []), row.id]);
    }
    // SEC-SB-1: las legadas entran POR LA MISMA PUERTA (mismo bucle, mismo B3, mismo cuerpo de
    // liberación). Dos barridos paralelos sobre la misma orden cancelarían su PI dos veces y
    // liberarían en dos transacciones distintas; uno solo, agrupado por orden, no puede divergir (T2).
    const legacyByOrder = await this.legacyExpiredByOrder(now);
    let legacy = 0;
    for (const [orderId, itemIds] of legacyByOrder) {
      legacy += itemIds.length;
      byOrder.set(orderId, [...(byOrder.get(orderId) ?? []), ...itemIds]);
    }
    // 💰 v1.86⟨accesorios⟩ (§AC.6 (3)) — SEGUNDA FUENTE: renglones de accesorio `reserved` vencidos en pedidos `pending`
    // (un pedido SOLO de accesorios no tiene piezas que lo traigan aquí). Misma puerta: B3 primero, luego soltar.
    for (const orderId of await expiredAccessoryOrderIds(this.prisma, now)) {
      if (!byOrder.has(orderId)) byOrder.set(orderId, []);
    }
    let swept = 0;
    let skipped = 0;
    let noop = 0;
    for (const [orderId, itemIds] of byOrder) {
      const order = await this.prisma.order.findUnique({
        where: { id: orderId },
        select: { id: true, orderNumber: true, status: true, stripePaymentIntentId: true, settledAt: true, createdAt: true, paymentMethod: true, paymentExpiresAt: true, totalCents: true, creditAppliedCents: true },
      });
      if (!order) continue;
      // 💰 §CREDITO-TIENDA §2.1: pagada 100 % con crédito ⇒ el barrido NO la vence: la liquida.
      if (isCreditCoveredPending(order)) {
        await this.settleStoreCreditOrder(orderId);
        continue;
      }
      // 💰 v1.80.8.6 (§M4-SHIP.18.12 (5)) — cierra el ruido de `SSL-R1`: orden `refunded` NUNCA liquidada. ⛔ Sin
      // `closePaymentIntent` (el PI de un cargo reembolsado está `succeeded`: cancelar lanza — era el `error` perpetuo) y
      // ⛔ sin `log error`. Mismo cuerpo de liberación que el reembolso total (`refund_release`).
      if (order.status === 'refunded' && order.settledAt === null) {
        const n = await this.releaseRefundedUnsettled(orderId);
        if (n > 0) {
          swept += 1;
          this.logger.log(`order-reservation-sweep(refunded): ${n} piezas liberadas (pedido ${order.orderNumber ?? order.id}).`);
        } else {
          noop += 1;
        }
        continue;
      }
      if (order.stripePaymentIntentId) {
        const closed = await this.closePaymentIntent(order.stripePaymentIntentId);
        if (!closed.closed) {
          this.logger.error(
            `order-reservation-sweep: NO se pudo cancelar el PaymentIntent ${order.stripePaymentIntentId} ` +
              `del pedido ${order.orderNumber ?? order.id} (estado ${closed.status ?? 'desconocido'}); ` +
              'la reserva NO se libera (el pago aún puede confirmarse). Se reintentará en la próxima pasada.',
          );
          skipped += 1;
          await this.extendBlockedReservation(order, itemIds, now);
          continue;
        }
      }
      // ⚠ SB-D7 — `swept` cuenta RESERVAS LIBERADAS, no vueltas del bucle. Antes sumaba `1`
      // aunque el `updateMany` tocara **cero** filas (la carrera normal: el webhook o una
      // sustitución liberaron esas piezas entre el `findMany` de arriba y esta transacción). Un
      // contador que sube sin haber liberado nada **miente en la única métrica** con la que se
      // vigila el barrido: no se puede distinguir «barrí 40 reservas» de «no había nada que barrer
      // 40 veces».
      const released = await this.prisma.$transaction(async (tx) => {
        // 💰 v1.84 LIVE-4 (TD-4, §14.4): `order.status` se leyó FUERA de esta tx (y B3 habló con Stripe entre medias).
        // Leída `pending` ⇒ CAS `pending → failed` PRIMERO; si no casa (liquidada/reembolsada/contracargo entre la
        // lectura y aquí) ⇒ ⛔ nada se suelta. Leída en otro estado (p. ej. ya `failed` con piezas aún suyas) ⇒ no se
        // escribe la orden y se suelta lo que siga reservado por ella, como antes.
        if (order.status === 'pending' && !(await failPendingOrder(tx, orderId, { reason: 'expired' }))) return 0;
        const { count } = await tx.inventoryItem.updateMany({
          where: { id: { in: itemIds }, ...reservationGuard(orderId) },
          data: releaseReservationData,
        });
        if (count > 0) await notifyStockChange(itemIds, tx); // §PISO-COSTO F1 (§3, SC-2): la reserva vencida vuelve a las existencias
        // 💰 v1.86⟨accesorios⟩ (§AC.6 (2)/(3)): mismo cuerpo de soltar, misma tx. Cuenta como liberado.
        const acc = order.status === 'pending' ? await releaseAccessoryReservations(tx, orderId) : { lines: 0 };
        return count + acc.lines;
      });
      if (released > 0) swept += 1;
      else noop += 1;
      // §SPEI regla 7: vencido ⇒ UN correo «venció» (idempotente) y, si quedó dinero en el saldo del Customer, su devolución. Best-effort: ⛔ no tumba el barrido.
      if (order.paymentMethod === 'spei' && order.status === 'pending') {
        await this.spei?.afterExpired(orderId).catch((e: unknown) => this.logger.error(`order-reservation-sweep: aviso SPEI de ${orderId} falló (${e instanceof Error ? e.name : 'error'})`));
      }
      // §BOVEDA-COBRADA-SIN-PIEZAS (punto 2): una orden `pending` SIN PI vencida se liberó (no hay cobro posible) y queda anotado.
      if (released > 0 && order.status === 'pending' && !order.stripePaymentIntentId) {
        try {
          await this.prisma.auditLog.create({ data: { actorUserId: null, actorRole: null, action: 'order.sweep_no_pi', entityType: 'Order', entityId: orderId, after: { released } } });
        } catch (e) {
          this.logger.error(`order.sweep_no_pi no se pudo auditar: ${(e as Error).message}`);
        }
      }
    }
    if (noop > 0) {
      this.logger.log(
        `order-reservation-sweep: ${noop} pedidos sin nada que liberar (otra ruta se les adelantó); ` +
          'la orden `pending` quedó `failed` salvo que otro escritor la hubiera movido antes (TD-4: entonces no se toca).',
      );
    }
    if (skipped > 0) {
      this.logger.warn(`order-reservation-sweep: ${skipped} pedidos NO barridos (PaymentIntent vivo).`);
    }
    if (swept > 0) this.logger.log(`order-reservation-sweep: ${swept} reservas vencidas liberadas.`);
    await this.auditAccessoryReservedDrift();
    if (legacy > 0) {
      // SEC-SB-1: se cuenta APARTE porque es una población que se AGOTA. Mientras este número no
      // sea 0 en una pasada, la rama `IS NULL` de `reservationGuard` NO se puede retirar (`RSV-L1`).
      this.logger.log(
        `order-reservation-sweep(legado): ${legacy} piezas LEGADAS (sin dueño) candidatas en ` +
          `${legacyByOrder.size} pedidos; el conteo de ARCHITECTURE §4.48.7(5) baja con cada pasada.`,
      );
    }
    return { swept, skipped, legacy };
  }

  /**
   * §BOVEDA-COBRADA-SIN-PIEZAS (punto 2) — la cancelación del PI falló ⇒ NO se libera; la reserva se EXTIENDE 10 min (tope
   * acumulado 24 h sobre su vencimiento original) para que no reaparezca en cada pasada sin motivo. Agotado el tope ⇒ alerta
   * `order.sweep_blocked` (una sola vez por pedido). Nunca libera con el PI sin cerrar. Best-effort: no tumba el barrido.
   */
  private async extendBlockedReservation(
    order: { id: string; orderNumber: string | null; createdAt: Date; paymentExpiresAt?: Date | null },
    itemIds: string[],
    now: Date,
  ): Promise<void> {
    try {
      // §SPEI: el tope de 24 h se cuenta desde el vencimiento propio del pedido (72 h por defecto), no desde los 60 min de tarjeta.
      const baseMs = order.paymentExpiresAt ? order.paymentExpiresAt.getTime() : order.createdAt.getTime() + ORDER_RESERVATION_TTL_MIN * 60 * 1000;
      const cap = new Date(baseMs + 24 * 3600 * 1000);
      const next = new Date(Math.min(now.getTime() + 10 * 60 * 1000, cap.getTime()));
      if (itemIds.length > 0 && next.getTime() > now.getTime()) {
        await this.prisma.inventoryItem.updateMany({
          where: { id: { in: itemIds }, reservedByOrderId: order.id, status: 'reserved' },
          data: { reservedUntil: next },
        });
      }
      if (now.getTime() >= cap.getTime()) {
        const already = await this.prisma.auditLog.findFirst({ where: { action: 'order.sweep_blocked', entityId: order.id }, select: { id: true } });
        if (!already) {
          this.logger.error(`order.sweep_blocked: el pedido ${order.orderNumber ?? order.id} lleva 24 h sin poder cancelar su PaymentIntent; sigue reservado.`);
          await this.prisma.auditLog.create({ data: { actorUserId: null, actorRole: null, action: 'order.sweep_blocked', entityType: 'Order', entityId: order.id, after: { orderNumber: order.orderNumber } } });
        }
      }
    } catch (e) {
      this.logger.error(`order-reservation-sweep: no se pudo extender la reserva de ${order.id}: ${(e as Error).message}`);
    }
  }

  /**
   * 💰 v1.86⟨accesorios⟩ (§AC.6 (6)) — conteo de reconciliación, en cada barrido: `reservedQty` de cada accesorio vs Σ
   * de lo `reserved`. Si no cuadra ⇒ `logger.error` + bitácora `accessory.reserved_drift`. ⛔ No corrige. Best-effort: un
   * fallo aquí no tumba el barrido (que ya soltó lo vencido).
   */
  private async auditAccessoryReservedDrift(): Promise<void> {
    try {
      const drift = await accessoryReservedDrift(this.prisma);
      for (const d of drift) {
        this.logger.error(`accessory.reserved_drift: ${d.accessoryId} reservedQty=${d.reservedQty} ≠ Σ reserved=${d.countedQty}`);
        await this.prisma.auditLog.create({
          data: { actorUserId: null, actorRole: null, action: 'accessory.reserved_drift', entityType: 'Accessory', entityId: d.accessoryId, after: { reservedQty: d.reservedQty, countedQty: d.countedQty } },
        });
      }
    } catch (e) {
      this.logger.error(`accessory.reserved_drift: el conteo falló (${(e as Error).message})`);
    }
  }

  /**
   * 💰 v1.80.8.6 (§M4-SHIP.18.12 (5)) — la rama del barrido para una orden `refunded` NUNCA liquidada: en UNA tx, piezas
   * `reservedByOrderId = orden` `FOR UPDATE` (id asc.) → `Order FOR UPDATE` → relee `refunded ∧ settledAt IS NULL` (si
   * no, nada) → el cuerpo único de liberación (`trigger 'sweep'`, sin actor). Devuelve cuántas liberó.
   */
  private async releaseRefundedUnsettled(orderId: string): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const lockedReservedIds = await lockReservedOfOrder(tx, orderId);
      const [row] = await tx.$queryRaw<{ status: string; settledAt: Date | null; orderNumber: string | null }[]>`
        SELECT status::text AS status, "settledAt", "orderNumber" FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      if (!row || row.status !== 'refunded' || row.settledAt !== null) return 0;
      const released = await releaseReservedOfUnsettledRefund(tx, orderId, 'sweep', null, { lockedReservedIds, orderNumber: row.orderNumber });
      await releaseOrderStoreCredit(tx, orderId); // §CREDITO-TIENDA §2.1: la orden nunca liquidada suelta su apartado
      return released.length;
    });
  }

  /**
   * ⭐⭐ **SEC-SB-1 / C9** — las reservas LEGADAS que puede barrer esta pasada, agrupadas por la orden
   * a la que pertenecen. Una pieza legada (`status='reserved'` y `reservedByOrderId IS NULL`) no
   * lleva `reservedUntil` —M-53 no hizo backfill y no había de dónde sacarlo sin inventarlo—, así que
   * su vencimiento se deriva de la ÚNICA fecha que sí existe: `Order.createdAt + ORDER_RESERVATION_TTL_MIN`.
   *
   * ⛔ **Soltar de más es peor que soltar de menos** (le quitas a un cliente algo que está pagando).
   * Las tres condiciones que lo impiden, y ninguna es prescindible:
   *  1. **`Order.status = 'pending'`.** Una pieza legada bajo una orden `settled`/`refunded`/
   *     `chargeback` tiene dueño (alguien pagó): NO se toca, aunque siga `reserved` por una anomalía.
   *     Esa clase queda para el runbook, no para el barrido.
   *  2. **`createdAt < now − TTL`.** El checkout de hace diez minutos que aún está en el 3-D Secure
   *     NO es basura: es un cliente pagando. Mismo plazo que el resto del sistema (§4-R.1).
   *  3. **B3 (en el bucle del llamador): el PaymentIntent se cancela ANTES y tiene que quedar
   *     `canceled`.** Si Stripe dice `processing`/`succeeded`, la orden se salta entera. Ésta es la
   *     guarda fuerte: la única vía por la que una legada podía aún reclamarse es el webhook de su
   *     propio PI, y un PI cancelado ya no dispara `succeeded`.
   *
   * **Por qué la orden que encuentro es la dueña y no otra:** una pieza `reserved` está en las líneas
   * de como mucho UNA orden `pending` — `reserveItems` exige `status ∈ {listed,in_stock}` para crear
   * la `OrderItem`, y toda ruta que devuelve la pieza a ese estado (liberación, sustitución, webhook
   * `failed|canceled`, barrido) marca su orden `failed` en la MISMA transacción. Las demás órdenes que
   * mencionen la pieza son pasado terminal.
   *
   * Cubre lo que `GuestCheckoutService.sweepStaleGuestOrders` cubría (invitado + `direct_ship`) y
   * además lo que NO cubría nadie: bóveda, y envío directo de usuario CON cuenta. Las dos se retiran
   * juntas (`RSV-L1`) cuando el conteo de §4.48.7(5) sea 0 en producción.
   */
  private async legacyExpiredByOrder(now: Date): Promise<Map<string, string[]>> {
    const cutoff = new Date(now.getTime() - ORDER_RESERVATION_TTL_MIN * 60 * 1000);
    const legacyItem = { status: 'reserved', reservedByOrderId: null } as const;
    const stale = await this.prisma.order.findMany({
      where: {
        status: 'pending',
        createdAt: { lt: cutoff },
        items: { some: { inventoryItem: legacyItem } },
      },
      select: {
        id: true,
        // SOLO las líneas legadas de la orden: el `swept` de la pasada cuenta piezas realmente
        // atrapadas, y no se arrastra a la liberación una línea que ya se resolvió por otra vía.
        items: { where: { inventoryItem: legacyItem }, select: { inventoryItemId: true } },
      },
    });
    const byOrder = new Map<string, string[]>();
    for (const order of stale) {
      const ids = [...new Set(order.items.map((i) => i.inventoryItemId))];
      if (ids.length > 0) byOrder.set(order.id, ids);
    }
    return byOrder;
  }

  /**
   * v1.68 (§4-R.5) — `reservedUntil` por orden para `GET /orders` y `GET /orders/:id`: el MENOR
   * vencimiento de las piezas que la orden retiene (todas se escriben juntas; el mínimo es el
   * conservador). Solo tiene sentido con `status:'pending'`; una `pending` legada (sin dueño) no trae
   * nada.
   */
  private async reservedUntilByOrder(orderIds: string[]): Promise<Map<string, Date>> {
    if (orderIds.length === 0) return new Map();
    const rows = await this.prisma.inventoryItem.groupBy({
      by: ['reservedByOrderId'],
      where: { reservedByOrderId: { in: orderIds }, status: 'reserved' },
      _min: { reservedUntil: true },
    });
    const out = new Map<string, Date>();
    for (const r of rows) {
      if (r.reservedByOrderId && r._min.reservedUntil) out.set(r.reservedByOrderId, r._min.reservedUntil);
    }
    return out;
  }

  // ===================================== §SPEI (API_CONTRACT_LAK_SPEI §B) =====================================

  /**
   * Antes de tocar nada: con `paymentMethod:'spei'`, ¿se ofrece? (`spei_mode=auto` Y la prueba de capacidad pasa). `null` ⇒ tarjeta (conducta de hoy).
   * Devuelve el plazo (`ttl`) y el hash de la IP para el límite anti-abuso.
   */
  async prepareSpei(method: 'card' | 'spei' | undefined, ip?: string | null): Promise<{ ttlHours: number; ipHash: string | null; maxPendingGlobal: number } | null> {
    if (method !== 'spei') return null;
    // `available()` solo LEE el último sondeo guardado (nunca llama a Stripe) y exige un secreto para el hash de IP (SPEI-S4: jamás clave vacía).
    const secret = speiIpSecret();
    if (!this.spei || !secret || !(await this.spei.available())) {
      throw BusinessException.conflict('SPEI_UNAVAILABLE', 'Bank transfer (SPEI) is not available right now; pay by card.');
    }
    const ipHash = ip ? createHmac('sha256', secret).update(`spei-ip:${ip}`).digest('hex').slice(0, 32) : null;
    return { ttlHours: await this.spei.ttlHours(), ipHash, maxPendingGlobal: await this.spei.maxPendingGlobal() };
  }

  /**
   * `409 SPEI_PENDING_LIMIT`: máx. 3 pedidos SPEI pendientes por correo/cuenta y por IP, y `spei_max_pending_global` en total (se llama bajo la puerta del
   * cliente, dentro de la tx). El conteo por IP toma ANTES un candado transaccional por hash de IP (SPEI-S2): sesiones paralelas de la misma IP se
   * serializan y cada una ve las que ya confirmaron. Los alias `+` del correo NO se normalizan (decisión del arquitecto).
   */
  async assertSpeiPendingLimit(tx: Prisma.TransactionClient, who: { guestEmail?: string | null; userId?: string | null; ipHash?: string | null; maxGlobal?: number }, ignoreOrderIds: string[] = []): Promise<void> {
    if (!this.spei) return;
    // Orden de candados fijo: puerta del cliente (ya tomada por el llamador) → IP. Nunca al revés.
    if (who.ipHash) await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEI_IP_GATE_NAMESPACE}::int, hashtext(${who.ipHash}))`;
    // I-2: el tope GLOBAL toma su propio candado (después del de IP, siempre en este orden): sin él, N sesiones de IP distintas leen el mismo conteo.
    if (who.maxGlobal !== undefined) await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SPEI_GLOBAL_GATE_NAMESPACE}::int, 0)`;
    const n = await this.spei.pendingCount(who, tx);
    // Las propias que esta misma petición va a sustituir no cuentan (el reintento no se bloquea a sí mismo).
    if (n - ignoreOrderIds.length >= SPEI_MAX_PENDING) {
      throw BusinessException.conflict('SPEI_PENDING_LIMIT', `You already have ${SPEI_MAX_PENDING} bank-transfer orders waiting for payment; complete or let one expire first.`, { max: SPEI_MAX_PENDING });
    }
    if (who.maxGlobal !== undefined && (await this.spei.pendingTotal(tx)) - ignoreOrderIds.length >= who.maxGlobal) {
      throw BusinessException.conflict('SPEI_PENDING_LIMIT', 'Bank transfers are temporarily at capacity; pay by card or try again later.', { scope: 'global' });
    }
  }

  /**
   * §SPEI: el bloque `payment` o NADA. Si no se pueden leer CLABE/referencia, la sesión NO puede parecer de tarjeta: `503 SPEI_INSTRUCTIONS_UNAVAILABLE`.
   * Con `release` (pedido recién creado) se cierra el PI y se libera la reserva; un PI con voucher aún vigente (`requires_action`) se cancela explícitamente, y si el PI no se pudo cancelar la reserva NO se libera (la libera el barrido);
   * en un REUSO no se toca nada: el cliente reintenta.
   */
  async requireSpeiPayment(order: { id: string; status: string; paymentMethod: string; stripePaymentIntentId: string | null; totalCents: number; paymentExpiresAt: Date | null }, fresh?: SpeiInstructions | null, release?: { itemIds: string[] }): Promise<SpeiPaymentBlock> {
    const block = await this.speiPaymentOf(order, fresh);
    if (block) return block;
    if (release) {
      if (order.stripePaymentIntentId) {
        const closed = await this.closePaymentIntent(order.stripePaymentIntentId);
        // M-5: un pedido recién creado sin CLABE no se queda 72 h reservado ni ocupando un «pendiente»: se libera en el acto. Solo se respeta un PI
        // que Stripe dice que ya cobra (`succeeded`/`processing`) o que no se pudo leer; además el CAS `pending → failed` no toca un pedido ya liquidado.
        // M-5c: `closed:false` con `requires_action` es la espera de un voucher aún vigente (`closePaymentIntent` no cancela): un pedido SIN instrucciones no
        // puede pagarse, así que el PI se cancela AQUÍ de forma explícita; solo si Stripe confirma `canceled` se libera la reserva. Si la cancelación falla, la
        // reserva NO se libera (el PI seguiría vivo) y la retoma el barrido normal.
        let shouldRelease = closed.closed;
        if (!shouldRelease && closed.status === 'requires_action') {
          try {
            shouldRelease = (await this.stripe.cancelPaymentIntent(order.stripePaymentIntentId)).status === 'canceled';
          } catch (e) {
            // M-5e: como `closePaymentIntent`, se desambigua con el estado REAL: solo `canceled` libera en el acto; si no, la reserva se queda (la retoma el barrido).
            const real = await this.stripe.getPaymentIntentStatus(order.stripePaymentIntentId).catch(() => null);
            shouldRelease = real === 'canceled';
            this.logger.error(`spei: no se pudo cancelar el PI ${order.stripePaymentIntentId} de ${order.id} (${e instanceof Error ? e.name : 'error'}); estado real ${real ?? 'desconocido'}${shouldRelease ? '; se libera' : '; la reserva la libera el barrido'}`);
          }
        } else if (!shouldRelease) {
          shouldRelease = closed.status !== null && closed.status !== 'succeeded' && closed.status !== 'processing';
        }
        if (shouldRelease) await this.releaseReservation(order.id, release.itemIds);
      } else {
        await this.releaseReservation(order.id, release.itemIds);
      }
    }
    this.logger.error(`spei: instrucciones de ${order.id} no disponibles; 503 SPEI_INSTRUCTIONS_UNAVAILABLE`);
    throw BusinessException.retriable('SPEI_INSTRUCTIONS_UNAVAILABLE', 'The bank-transfer instructions could not be read; nothing was charged. Try again in a moment.');
  }

  /** Mínimo de MX$10.00 y máximo práctico de MX$999,999.99 para SPEI, ANTES de reservar nada y de llamar a Stripe. */
  assertSpeiAmount(totalCents: number): void {
    if (totalCents < StripeService.SPEI_MIN_CENTS) {
      throw BusinessException.validation('AMOUNT_TOO_LOW', `Amount ${totalCents}c is below the SPEI minimum (${StripeService.SPEI_MIN_CENTS}c)`, { minCents: StripeService.SPEI_MIN_CENTS });
    }
    if (totalCents > StripeService.SPEI_MAX_CENTS) {
      throw BusinessException.validation('AMOUNT_TOO_LARGE', `Amount ${totalCents}c exceeds the SPEI maximum (${StripeService.SPEI_MAX_CENTS}c)`, { maxCents: StripeService.SPEI_MAX_CENTS });
    }
  }

  /**
   * §SPEI regla 2-4 — Customer POR PEDIDO (`cus-order-<id>`) + PaymentIntent `customer_balance` (`pi-order-<id>`), con la MISMA compensación y el MISMO
   * CAS que `attachPaymentIntent`: si Stripe falla se libera la reserva; si otra petición sustituyó la orden mientras Stripe respondía, el PI se cancela y
   * se responde 409. Reintentar el mismo checkout ⇒ mismas llaves ⇒ mismo Customer y mismo PI. Devuelve las instrucciones (sin `clientSecret`).
   */
  async attachSpeiPaymentIntent(params: {
    orderId: string;
    orderNumber: string | null;
    amountCents: number;
    email: string;
    metadata: Record<string, string>;
    inventoryItemIds: string[];
  }): Promise<{ paymentIntentId: string; customerId: string; instructions: SpeiInstructions | null }> {
    let customerId: string;
    let read: SpeiPaymentRead;
    try {
      customerId = (
        await this.stripe.createCustomer({ email: params.email, metadata: { orderId: params.orderId, orderNumber: params.orderNumber ?? '' }, idempotencyKey: `cus-order-${params.orderId}` })
      ).id;
      read = await this.stripe.createSpeiPaymentIntent({ amountCents: params.amountCents, customerId, metadata: params.metadata, idempotencyKey: `pi-order-${params.orderId}` });
    } catch (e) {
      await this.releaseReservation(params.orderId, params.inventoryItemIds);
      throw this.toRetryError(e);
    }
    const claimed = await this.prisma.order.updateMany({
      where: { id: params.orderId, status: 'pending', stripePaymentIntentId: null },
      data: { stripePaymentIntentId: read.id, stripeCustomerId: customerId },
    });
    if (claimed.count === 1) return { paymentIntentId: read.id, customerId, instructions: read.instructions };
    const current = await this.prisma.order.findUnique({ where: { id: params.orderId }, select: { status: true, stripePaymentIntentId: true } });
    if (current?.status === 'pending' && current.stripePaymentIntentId === read.id) return { paymentIntentId: read.id, customerId, instructions: read.instructions };
    const closed = await this.closePaymentIntent(read.id);
    if (!closed.closed) {
      await this.prisma.auditLog
        .create({ data: { actorUserId: null, actorRole: null, action: 'order.orphan_pi', entityType: 'Order', entityId: params.orderId, after: { paymentIntentId: read.id, status: closed.status } } })
        .catch((e: unknown) => this.logger.error(`order.orphan_pi no se pudo auditar: ${(e as Error).message}`));
    }
    throw BusinessException.conflict('ORDER_SUPERSEDED', 'This checkout attempt is no longer current (another request replaced it); its payment was cancelled. Reload your cart.', { orderId: params.orderId });
  }

  /** El bloque `payment` de un pedido SPEI recién creado o reusado (instrucciones de Stripe + el vencimiento propio). `null` si no se pudieron leer. */
  async speiPaymentOf(order: { id: string; status: string; paymentMethod: string; stripePaymentIntentId: string | null; totalCents: number; paymentExpiresAt: Date | null }, fresh?: SpeiInstructions | null): Promise<SpeiPaymentBlock | null> {
    if (fresh) return speiBlockOf(order, fresh);
    return this.spei ? this.spei.paymentBlockOf(order) : null;
  }

  /**
   * A2 (cierra BE-7) — crea el PaymentIntent de una orden ya reservada, COMPENSA si el proveedor
   * falla y persiste `stripePaymentIntentId`. Fuente ÚNICA para las dos rutas (T2): el bloque
   * «crear PI → compensar → persistir» estaba duplicado casi verbatim.
   *
   * La idempotency-key se deriva SIEMPRE en el SERVIDOR (`pi-order-<id>`). H2 (money-safety): en
   * RUTAS DE DINERO el header `Idempotency-Key` del cliente se IGNORA por completo — un cliente no
   * debe poder elegir (ni colisionar) la clave con la que se cobra. La clave server-derivada ya
   * garantiza que un reintento del mismo checkout no cree dos PaymentIntents.
   * Si Stripe falla TRAS reservar, se libera la reserva y la orden queda `failed`, en vez de dejar
   * piezas únicas atrapadas en `reserved` con una orden `pending` sin PaymentIntent.
   */
  async attachPaymentIntent(params: {
    orderId: string;
    amountCents: number;
    metadata: Record<string, string>;
    inventoryItemIds: string[];
  }): Promise<{ id: string; clientSecret: string }> {
    // H2: SIEMPRE la clave del servidor; jamás la del cliente.
    const idem = `pi-order-${params.orderId}`;
    let pi: { id: string; clientSecret: string };
    try {
      pi = await this.stripe.createPaymentIntent({
        amountCents: params.amountCents,
        metadata: params.metadata,
        idempotencyKey: idem,
      });
    } catch (e) {
      await this.releaseReservation(params.orderId, params.inventoryItemIds);
      throw this.toRetryError(e);
    }
    // §BOVEDA-COBRADA-SIN-PIEZAS R1(a): CAS. Solo una orden AÚN vigente (`pending`) y sin PI recibe este PI. Si otra petición del
    // mismo cliente la sustituyó mientras Stripe respondía, este PI es huérfano: se cancela y su `clientSecret` ⛔ nunca se entrega.
    const claimed = await this.prisma.order.updateMany({
      where: { id: params.orderId, status: 'pending', stripePaymentIntentId: null },
      data: { stripePaymentIntentId: pi.id },
    });
    if (claimed.count === 1) return pi;
    const current = await this.prisma.order.findUnique({ where: { id: params.orderId }, select: { status: true, stripePaymentIntentId: true } });
    // Reintento idempotente del MISMO PI (misma clave server-side): ya estaba adjunto a una orden vigente.
    if (current?.status === 'pending' && current.stripePaymentIntentId === pi.id) return pi;
    const closed = await this.closePaymentIntent(pi.id);
    if (!closed.closed) {
      await this.prisma.auditLog
        .create({ data: { actorUserId: null, actorRole: null, action: 'order.orphan_pi', entityType: 'Order', entityId: params.orderId, after: { paymentIntentId: pi.id, status: closed.status } } })
        .catch((e: unknown) => this.logger.error(`order.orphan_pi no se pudo auditar: ${(e as Error).message}`));
    }
    throw BusinessException.conflict(
      'ORDER_SUPERSEDED',
      'This checkout attempt is no longer current (another request replaced it); its payment was cancelled. Reload your cart.',
      { orderId: params.orderId },
    );
  }

  /**
   * A2 — convierte un fallo del proveedor de pago en un error de reintento (503). Los errores de
   * negocio ya legibles (p. ej. `AMOUNT_TOO_LOW`, `CARD_DECLINED`) se propagan tal cual para que
   * el cliente no reintente ciegamente. Fuente ÚNICA (T2): estaba duplicado verbatim.
   */
  toRetryError(e: unknown): unknown {
    if (e instanceof BusinessException) return e;
    return BusinessException.retriable(
      'PAYMENT_PROVIDER_UNAVAILABLE',
      'Payment provider unavailable; the reservation was released. Please retry.',
    );
  }

  /**
   * MS-2 (BE-27) — FUENTE ÚNICA del mapeo de overflow de AGREGADOS a error de negocio, para las DOS
   * rutas que PERSISTEN una `Order` (bóveda y envío directo). Ejecuta el cómputo de un breakdown y, si
   * `grossUpTotal` lanzó por un `totalCents` no representable en Int32 (> `MAX_CENTS`), lo traduce a
   * `AMOUNT_TOO_LARGE` (422) en vez de dejar propagar un 500 crudo o —peor— reventar al persistir la
   * Order (excepción Postgres). Un agregado NUNCA se clampa (recortar = subcobro): se RECHAZA. Cualquier
   * otro `Error` (p. ej. mala config de fee) se propaga tal cual (es 500 legítimo de servidor).
   */
  representableOrThrow<T extends { totalCents: number }>(compute: () => T): T {
    // TL-ENV-1: el cuerpo vive en `orders/representable.ts` (puro) para que `directShipBreakdownOf` y los desgloses con
    // código pasen por la MISMA fuente sin depender de este servicio.
    return representableOrThrowPure(compute);
  }

  /**
   * Checkout session: reserva items, crea Order pending y PaymentIntent Stripe.
   * ARCHITECTURE §3.3, §5.1. Concurrencia: reserva con status=reserved (pieza única).
   *
   * ⭐⭐ v1.68 (§4-R.2, ARCHITECTURE §4.48.2) — EL REINTENTO DEL MISMO CLIENTE. Bajo la PUERTA POR
   * CLIENTE (`lockReservationGate`, misma ceremonia que `lockFxGate`: candado → releer por el mismo
   * `tx` → decidir → escribir) se buscan las reservas PROPIAS y VIVAS que intersecan el carrito:
   *  - ninguna ⇒ como hoy: orden `pending` + reserva CON DUEÑO + PI ⇒ `201`;
   *  - exactamente una y su conjunto de piezas == el carrito ⇒ **REUSO**: misma orden, mismo PI, TTL
   *    renovado, breakdown CONGELADO (no se re-precia) ⇒ `200 reused:true`;
   *  - carrito distinto o más de una ⇒ **SUSTITUCIÓN**: por cada vieja, cancelar su PI y comprobar
   *    `canceled` ANTES de liberar+reservar+crear (todo en el `tx`); PI nuevo tras el commit ⇒ `201`
   *    con `supersededOrderIds`. Si el PI viejo no se puede cancelar ⇒ `409 PAYMENT_IN_PROGRESS`, cero
   *    escritura.
   *  - reservada por OTRO cliente ⇒ `409 ITEM_UNAVAILABLE`, como hoy (`reserveItems`/`isSellable`).
   * Idempotencia observable: N llamadas iguales, concurrentes o no ⇒ UNA orden `pending` y UN PI.
   */
  async createSession(
    userId: string,
    inventoryItemIds: string[],
    billingProfileId: string | undefined,
    // v1.102⟨mkt-fase2⟩ (API_CONTRACT §MKT.H.2): columnas YA saneadas (consentimiento + `firstUtm*`) por
    // `MeasurementService.prepare`; vacías con el modo apagado. Se escriben en el MISMO `create` de la orden y solo en una
    // orden NUEVA (el reuso conserva lo que tenía). ⛔ No cambian ningún importe ni ninguna guarda.
    measurementColumns: Partial<MeasurementColumns & VisitColumns> = {},
    // 💰 v1.110⟨descuentos⟩ (§DSC.6): el código (opcional) y la IP del límite de intentos. Sin código ⇒ la conducta de hoy.
    opts: {
      discountCode?: unknown;
      ip?: string | null;
      paymentMethod?: 'card' | 'spei';
      fulfillment?: 'ship' | 'pickup_lak';
      /** 💰 §BOVEDA-WA-ACC (2.1, BWA-5): accesorios y paquete de energías a bóveda. */
      accessoryLines?: readonly AccessoryLineInput[];
      deckPulls?: readonly DeckPullInput[];
      /** 💰 §CREDITO-TIENDA §2: pagar con crédito, y el importe que la pantalla mostró. */
      useStoreCredit?: boolean;
      expectedCreditCents?: number;
    } = {},
  ): Promise<CheckoutSessionResult & { discount?: DiscountQuoteDTO }> {
    // §LAK A.2: «Recoger en persona» solo existe para compra a domicilio; con destino bóveda ⇒ 400 (la carta no sale, no hay nada que recoger).
    if (opts.fulfillment === 'pickup_lak') {
      throw BusinessException.validation('VALIDATION_ERROR', 'In-person pickup is only available for home purchases, not for the vault', { field: 'fulfillment' });
    }
    // 💰 §CREDITO-TIENDA §2/§6: antes de cualquier efecto. El crédito no se combina con código ni con SPEI.
    const useCredit = opts.useStoreCredit === true;
    const expectedCredit = opts.expectedCreditCents ?? 0;
    if (useCredit) {
      if (opts.expectedCreditCents === undefined) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'expectedCreditCents is required with useStoreCredit', { field: 'expectedCreditCents' });
      }
      const other = normalizeDiscountCode(opts.discountCode) !== null ? 'discount_code' : opts.paymentMethod === 'spei' ? 'spei' : null;
      if (other) throw BusinessException.validation('STORE_CREDIT_NOT_COMBINABLE', 'Store credit cannot be combined', { with: other });
    }
    // 💰 §BOVEDA-DIRECCION (§2): antes de CUALQUIER efecto (intento de código, reserva, sustitución, `nextval`, PaymentIntent).
    await assertVaultPurchaseAddress(this.prisma, userId);
    // §SPEI: `409 SPEI_UNAVAILABLE` ANTES de tocar nada; plazo e IP-hash para la reserva extendida y el límite anti-abuso.
    const speiPrep = await this.prepareSpei(opts.paymentMethod, opts.ip);
    const speiEmail = speiPrep ? ((await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true } }))?.email ?? null) : null;
    if (speiPrep && !speiEmail) throw BusinessException.conflict('SPEI_UNAVAILABLE', 'A bank transfer needs an email on the account.');
    const code = normalizeDiscountCode(opts.discountCode);
    // §DSC.6: durante el bloqueo TODO código —válido incluido— da `429`, antes de tocar nada.
    const throttleKeys = code !== null ? await this.requireDiscounts().openAttempt({ ip: opts.ip ?? null, userId }) : [];
    const customer: DiscountCustomer | null = code !== null ? await this.accountCustomer(userId) : null;

    const billingSnapshot = billingProfileId
      ? await this.prisma.billingProfile.findFirst({ where: { id: billingProfileId, userId } })
      : await this.prisma.billingProfile.findUnique({ where: { userId } });

    // ⛔ El precio se resuelve FUERA de la transacción (y antes del candado): dentro, cada checkout
    // necesitaría una SEGUNDA conexión para `PricingService` y N concurrentes agotan el pool
    // (v1.68.1; ver `priceCartOutsideGate`). La atomicidad la da `reserveItems`, no esta lectura.
    const { items, subtotalCents: subtotal, lines: orderItemsData, ivaDials } =
      await this.priceCartOutsideGate(inventoryItemIds, { userId });
    // 💰 §BOVEDA-WA-ACC (2.1): el carrito de accesorios/paquete. Sin él, la conducta de hoy, literal.
    const accLines = opts.accessoryLines ?? [];
    const pulls = opts.deckPulls ?? [];
    const withAccessories = hasAccessoryCart(opts);

    const runTx = () => this.prisma.$transaction(async (tx): Promise<SessionOutcome> => {
      await lockReservationGate(tx, { userId });
      const now = new Date();
      const ownByItems = await this.findOwnLiveReservations(tx, inventoryItemIds, { userId }, now);
      // Un carrito de SOLO accesorios no tiene piezas que lo delaten: las órdenes propias que apartan accesorios entran también
      // (se reusan si son el MISMO carrito, o se sustituyen). Sin accesorios en la petición, solo las de por piezas (hoy).
      const own = withAccessories ? [...ownByItems, ...(await ownAccessoryReservations(tx, userId, now, new Set(ownByItems.map((o) => o.order.id))))] : ownByItems;
      // 💰 §CREDITO-TIENDA §2.1: una propia pagada 100 % con crédito ⛔ no se sustituye ni se reusa: se liquida y 409.
      const paid = own.find((o) => isCreditCoveredPending(o.order));
      if (paid) return { kind: 'credit_paid', order: paid.order };
      // 💰 §AC.19.4 pasos 2–3 — accesorio inexistente/inactivo ⇒ 409; paquete inválido ⇒ 422, ANTES de crear nada.
      const part = withAccessories
        ? await sessionAccessoryPart(tx, this.decksMeta, {
            lines: accLines,
            pulls,
            requestInventoryItemIds: inventoryItemIds,
            extra: own.length > 0 ? await ownAccessoryReservedOf(tx, own.map((o) => o.order.id)) : undefined,
          })
        : null;
      if (
        own.length === 1 &&
        this.isReusable(own[0], inventoryItemIds) &&
        (await sameAccessoryCartOf(tx, own[0].order.id, part)) &&
        (await sameCodeAsOrder(tx, own[0].order.id, code)) &&
        own[0].order.paymentMethod === (speiPrep ? 'spei' : 'card') &&
        // §CREDITO-TIENDA §2.1: el reuso conserva lo apartado; si no es lo que la pantalla mostró, se sustituye.
        own[0].order.creditAppliedCents === (useCredit ? expectedCredit : 0)
      ) {
        const reservedUntil = await this.renewReservation(tx, own[0].order.id, now);
        return { kind: 'reused', order: own[0].order, reservedUntil, part };
      }
      const supersededOrderIds: string[] = [];
      for (const o of own) {
        await this.supersedeOwnOrder(tx, o);
        supersededOrderIds.push(o.order.id);
      }
      // §SPEI regla 6: máx. 3 pendientes por cuenta y por IP (tras sustituir las propias, que ya no cuentan).
      if (speiPrep) await this.assertSpeiPendingLimit(tx, { userId, ipHash: speiPrep.ipHash, maxGlobal: speiPrep.maxPendingGlobal });

      // MS-2 (BE-27): un agregado no representable en Int32 → 422 AMOUNT_TOO_LARGE (nunca se persiste
      // un overflow ni se clampa el total). El mapeo es la fuente única `representableOrThrow`.
      // ⚠️ La TASA es **la misma `r` con la que se derivó cada `P`** (`ivaDials.ivaRatePct`), ⛔ no
      // una segunda lectura de `iva_pct`: entre preciar y cobrar cabe un `PUT /admin/settings`, y un
      // desglose calculado con una tasa distinta de la que produjo el subtotal **no cuadra con su
      // propia fila**.
      let breakdown = this.representableOrThrow(() =>
        computeCartBreakdown(subtotal + (part?.subtotalCents ?? 0), ivaDials.ivaRatePct),
      );
      // 💰 v1.110⟨descuentos⟩ (§DSC.5 «Apartar»): DESPUÉS de la puerta del cliente y de sustituir — candado de la fila del
      // código, validez con el `now` de esta tx, cálculo (§DSC.2–4). Cualquier fallo ⇒ `422` y rollback: ni orden, ni uso, ni PI.
      let lines = orderItemsData;
      let applied: AppliedInTx<AppliedCartDiscount<BreakdownDTO>> | null = null;
      if (code !== null && customer !== null) {
        applied = await this.requireDiscounts().applyInTx(tx, {
          code,
          customer,
          now,
          price: (terms) =>
            priceVaultCartWithCode(
              [
                ...pieceDiscountLines(items, orderItemsData),
                ...accessoryDiscountLines((part?.loose ?? []).map((l) => ({ accessoryId: l.row.id, unitPriceCents: l.row.priceCents, quantity: l.quantity }))),
                ...bundleDiscountLines((part?.bundles ?? []).map((b) => b.bundle)),
              ],
              terms,
              ivaDials.ivaRatePct,
            ),
        });
        const unit = applied.priced.unitDiscountCents;
        breakdown = applied.priced.breakdown;
        lines = orderItemsData.map((l) => chargedPieceLine(l, unit));
      }
      // 💰 §CREDITO-TIENDA §2: el crédito es FORMA DE PAGO (el desglose no cambia). Se calcula tras sustituir las propias.
      const typeOf = new Map(items.map((i) => [i.id, i.productType as string]));
      const planCredit = () =>
        planCheckoutCredit(tx, this.requireStoreCredit().credit, {
          userId,
          lines: orderItemsData.map((l) => ({ productType: typeOf.get(l.inventoryItemId) ?? '', unitPriceCents: l.unitPriceCents })),
          accessoryCents: part?.subtotalCents ?? 0,
          totalCents: breakdown.totalCents,
        });
      let creditCents = 0;
      if (useCredit) {
        const plan = await planCredit();
        if (plan.appliedCents !== expectedCredit) throw storeCreditChanged(plan.appliedCents, plan.cardCents);
        creditCents = plan.appliedCents;
      }
      // v1.21 (M-25): el número legible sale de la secuencia (nextval es no transaccional; un hueco
      // en la secuencia es inocuo, un número duplicado no). Solo se consume si se crea orden, y se pide
      // POR EL `tx` (v1.68.1: no gasta una segunda conexión del pool).
      const orderNumber = await this.nextOrderNumber(tx);
      // §SPEI regla 6: la reserva de una transferencia vive `spei_reservation_ttl_hours` (72 h); la de tarjeta, 60 min.
      if (speiPrep) this.assertSpeiAmount(breakdown.totalCents);
      const reservedUntil = speiPrep ? new Date(now.getTime() + speiPrep.ttlHours * 3_600_000) : reservedUntilFrom(now);

      // Creación de la Order pending ANTES de reservar (M-53: la FK del dueño exige que exista) +
      // reserva ATÓMICA de cada pieza única con dueño y vencimiento (helper compartido, T2).
      // Transición: listed/in_stock → reserved (aquí) → in_custody (settle) | listed (pago falla /
      // contracargo / barrido / sustitución).
      const created = await tx.order.create({
        data: {
          userId,
          // v1.21 (M-25): TODO pedido nuevo lleva número legible (también los de bóveda).
          orderNumber,
          status: 'pending',
          subtotalCents: breakdown.subtotalCents,
          processingFeeCents: breakdown.processingFeeCents,
          ivaCents: breakdown.ivaCents,
          totalCents: breakdown.totalCents,
          ivaRatePct: breakdown.ivaRatePct,
          // ⭐⭐ D56 / criterio **214** (`API_CONTRACT §M10-IVA.9.d`) — TODA orden nueva nace bajo la
          // convención con la que ESTE código la acaba de cobrar, y desde el corte ésa es
          // `IVA_INCLUSIVE`: `subtotalCents` es `Σ P` y **lleva el IVA dentro**.
          // ⛔ Se escribe EXPLÍCITAMENTE y no por default de BD: la columna no tiene default
          // justamente para que un camino que olvide esta línea REVIENTE en vez de heredar un
          // significado equivocado en silencio (§4.44.e, candado `IVA-3(e)`).
          priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
          // §D9 — la comisión de plataforma va DENTRO de `P`: fila nueva = FEE_INCLUDED (`processingFeeCents` = 0). Sin default de BD.
          feeConvention: FEE_CONVENTION_OF_NEW_ROWS,
          // ⭐ La posición del dial que produjo estos precios, archivada con la fila. Es
          // **INFORMATIVA/AUDITORA**: el dinero se reproduce desde
          // `subtotal/shipping/iva/fee/total/ivaRatePct/priceConvention`, ⛔ jamás desde aquí.
          // ⛔ Y ⛔ NO viaja a ninguna superficie de cliente ni a ningún correo (criterio **209**).
          ivaTransferPct: ivaDials.ivaTransferPct,
          cfdiStatus: 'registrado',
          billingSnapshot: billingSnapshot ?? undefined,
          ...(speiPrep ? { paymentMethod: 'spei' as const, paymentExpiresAt: reservedUntil, speiRequestIpHash: speiPrep.ipHash } : {}),
          items: { create: lines },
          // v1.102⟨mkt-fase2⟩ (§MKT.H.2): consentimiento y primer origen, misma escritura que crea la fila.
          ...measurementColumnsData(measurementColumns),
          // §ORIGEN-VISITA: origen de la visita (independiente del consentimiento); misma escritura, solo fila nueva.
          ...visitColumnsData(measurementColumns),
          // 💰 v1.110 (§DSC.1): solo con código aplicado (sin él, el `INSERT` de hoy y el default 0).
          ...(applied ? { discountCents: applied.priced.discountCents } : {}),
        },
      });
      if (applied) await applied.reserve({ orderId: created.id });
      // 💰 §CREDITO-TIENDA §2.1: apartar (CAS sobre el saldo), tras insertar la orden y ANTES de reservar piezas.
      if (creditCents > 0) {
        try {
          await this.requireStoreCredit().credit.hold(tx, { userId, orderId: created.id, amountCents: creditCents });
        } catch (e) {
          if (!(e instanceof BusinessException) || !['STORE_CREDIT_INSUFFICIENT', 'STORE_CREDIT_UNAVAILABLE'].includes(e.code)) throw e;
          const now2 = await planCredit();
          throw storeCreditChanged(now2.appliedCents, now2.cardCents);
        }
      }
      // Bóveda: la pieza pasa a la bóveda del comprador con titularidad `pending`.
      await this.reserveItems(
        tx,
        items,
        { ownerType: 'customer', ownerUserId: userId, ownershipStatus: 'pending' },
        { orderId: created.id, reservedUntil },
        new Map(orderItemsData.map((l) => [l.inventoryItemId, l.unitPriceCents])),
      );
      if (part) {
        // 💰 §AC.19.4 pasos 4–5: renglones congelados (DESPUÉS de los `OrderItem`: el paquete firma sus piezas) y el apartado ÚNICO por
        // accesorio. 0 filas ⇒ `409 ACCESSORY_INSUFFICIENT_STOCK` y se deshace TODO, piezas incluidas.
        await createAccessoryLines(tx, created.id, part, reservedUntil, applied?.priced.unitDiscountCents);
        await reserveAccessories(tx, created.id, part.wants);
      }
      return {
        kind: 'created',
        order: { ...created, creditAppliedCents: creditCents },
        breakdown,
        itemIds: orderItemsData.map((oi) => oi.inventoryItemId),
        supersededOrderIds,
        reservedUntil,
        part,
        unitDiscount: applied?.priced.unitDiscountCents ?? null,
      };
    }, RESERVATION_TX_OPTIONS);
    // §DSC.6: el genérico y el `not_applicable` cuentan como intento; se anotan FUERA de la tx deshecha.
    const outcome = code !== null ? await this.requireDiscounts().countingAttempts(code, throttleKeys, runTx) : await runTx();
    if (outcome.kind === 'credit_paid') {
      await this.settleStoreCreditOrder(outcome.order.id);
      throw BusinessException.conflict(
        'PAYMENT_IN_PROGRESS',
        `The payment of order ${outcome.order.orderNumber ?? outcome.order.id} is in progress; nothing was changed.`,
        { orderId: outcome.order.id, orderNumber: outcome.order.orderNumber },
      );
    }
    const discount = code !== null ? await this.requireDiscounts().appliedOfOrder(this.prisma, outcome.order) : null;
    const creditSplit = useCredit
      ? { storeCredit: { appliedCents: outcome.order.creditAppliedCents, cardCents: cardChargeCents(outcome.order) } }
      : {};
    // 💰 §BOVEDA-WA-ACC (2.1): la parte aditiva (renglones y paquetes CONGELADOS) solo cuando la petición lleva accesorios.
    const accFields = withAccessories
      ? await accountAccessoryResponse(this.prisma as unknown as Prisma.TransactionClient, outcome.order.id, outcome.part, outcome.kind === 'created' ? { unitDiscount: outcome.unitDiscount } : null)
      : {};

    if (outcome.kind === 'reused' && outcome.order.paymentMethod === 'spei') {
      // §SPEI: el mismo PI y el mismo Customer; las instrucciones se releen de Stripe (sin `clientSecret`).
      return {
        orderId: outcome.order.id,
        orderNumber: outcome.order.orderNumber,
        breakdown: this.breakdownOf(outcome.order),
        payment: await this.requireSpeiPayment(outcome.order),
        reused: true,
        reservedUntil: outcome.reservedUntil,
        supersededOrderIds: [],
        ...(discount ? { discount } : {}),
        ...accFields,
      };
    }
    if (outcome.kind === 'reused') {
      const stripe = await this.paymentIntentForReuse(
        outcome.order,
        { orderId: outcome.order.id, userId, kind: 'order' },
        inventoryItemIds,
      );
      return {
        orderId: outcome.order.id,
        orderNumber: outcome.order.orderNumber,
        breakdown: this.breakdownOf(outcome.order),
        stripe,
        reused: true,
        reservedUntil: outcome.reservedUntil,
        supersededOrderIds: [],
        ...creditSplit,
        ...(discount ? { discount } : {}),
        ...accFields,
      };
    }

    if (speiPrep) {
      const attached = await this.attachSpeiPaymentIntent({
        orderId: outcome.order.id,
        orderNumber: outcome.order.orderNumber,
        amountCents: outcome.breakdown.totalCents,
        email: speiEmail as string,
        metadata: { orderId: outcome.order.id, userId, kind: 'order', method: 'spei' },
        inventoryItemIds: outcome.itemIds,
      });
      await this.spei?.notifyInstructions(outcome.order.id, attached.instructions);
      const speiPayment = await this.requireSpeiPayment({ ...outcome.order, status: 'pending', stripePaymentIntentId: attached.paymentIntentId }, attached.instructions, { itemIds: outcome.itemIds });
      return {
        orderId: outcome.order.id,
        orderNumber: outcome.order.orderNumber,
        breakdown: outcome.breakdown,
        payment: speiPayment,
        reused: false,
        reservedUntil: outcome.reservedUntil,
        supersededOrderIds: outcome.supersededOrderIds,
        ...(discount ? { discount } : {}),
        ...accFields,
      };
    }
    // 💰 §CREDITO-TIENDA §2.1: `card = 0` ⇒ sin PaymentIntent. La liquidación va tras el commit (`settleStoreCreditOrder`).
    if (useCredit && cardChargeCents(outcome.order) === 0 && outcome.order.creditAppliedCents > 0) {
      return {
        orderId: outcome.order.id,
        orderNumber: outcome.order.orderNumber,
        breakdown: outcome.breakdown,
        payment: { method: 'store_credit', status: 'paid' },
        reused: false,
        reservedUntil: outcome.reservedUntil,
        supersededOrderIds: outcome.supersededOrderIds,
        ...creditSplit,
        ...accFields,
      };
    }
    // A2 (cierra BE-7): crear PI + compensar si falla + persistir el id (helper compartido, T2).
    // R-4: el PI NUEVO se crea DESPUÉS de haber cancelado y confirmado el viejo (dentro del tx).
    const pi = await this.attachPaymentIntent({
      orderId: outcome.order.id,
      // §CREDITO-TIENDA §2: Stripe cobra `total − crédito aplicado`.
      amountCents: outcome.breakdown.totalCents - (outcome.order.creditAppliedCents ?? 0),
      metadata: { orderId: outcome.order.id, userId, kind: 'order' },
      inventoryItemIds: outcome.itemIds,
    });

    return {
      orderId: outcome.order.id,
      orderNumber: outcome.order.orderNumber,
      breakdown: outcome.breakdown,
      stripe: { paymentIntentId: pi.id, clientSecret: pi.clientSecret },
      reused: false,
      reservedUntil: outcome.reservedUntil,
      supersededOrderIds: outcome.supersededOrderIds,
      ...creditSplit,
      ...(discount ? { discount } : {}),
      ...accFields,
    };
  }

  /**
   * v1.21.2 (T1, §M3) — DESENLACE HUMANO de una pieza CONGELADA por un contracargo con envío vivo.
   * Sin esta acción, la pieza congelada (`picking`, fuera de venta) se quedaría congelada para
   * siempre: ninguna automatización puede decidir dónde está físicamente la carta.
   *
   * Tres desenlaces, todos con `note` obligatoria (el registro de lo que el operador vio en el
   * estante) y todos dejando `chargebackNeedsManual=false`:
   *  - `recuperada`    — el operador tiene la carta ⇒ `picking|shipped → listed` (o `in_stock` si
   *                      su precio no resuelve) + `chargeback_return`. Vuelve a la venta CON
   *                      respaldo físico.
   *  - `no_recuperada` — la carta ya no está ⇒ **sin** movimiento de inventario; se queda donde
   *                      está. **No** se marca `lost`/`damaged`: no fue merma de almacén y
   *                      ensuciaría los reportes de pérdida (mismo cuidado que `delivered` vs
   *                      `withdrawn`). La pérdida se refleja en la orden `chargeback` para M7.
   *  - `reexpedir`     — solo si GANAMOS la disputa ⇒ envío nuevo con la misma forma que el del
   *                      settle; las piezas siguen en `picking`.
   *
   * Idempotencia (norma §M3): **cualquier** outcome sobre una orden con `chargebackNeedsManual=false`
   * (ya resuelta) devuelve `409 CONFLICT` y no duplica movimientos ni envíos. La garantía es
   * ATÓMICA, no de comentario: el guard y los efectos van en UNA transacción y la decisión se
   * "reclama" con `updateMany ... count===1` (ver dentro), así que dos llamadas concurrentes no
   * pueden crear dos envíos.
   */
  async resolveChargebackInventory(
    orderId: string,
    outcome: 'recuperada' | 'no_recuperada' | 'reexpedir',
    now = new Date(),
    actorUserId?: string,
  ): Promise<{
    orderId: string;
    outcome: string;
    inventoryItemIds: string[];
    shipmentId?: string;
    chargebackNeedsManual: false;
  }> {
    // ⭐ I1 (techlead, 2026-09-11) — **el precio se resuelve ANTES de abrir la transacción**, por el
    // mismo motivo que el pricing del checkout salió de su `tx` en v1.68.1: `sellableStatusFor` usa
    // `this.prisma` y `this.pricing` (otros handles), así que llamarlo DENTRO del `$transaction`
    // pedía una SEGUNDA conexión **por pieza** mientras la primera seguía retenida. Con
    // `connection_limit=5` y varias resoluciones a la vez, el pool se agota y una ruta de dinero
    // muere con `Timed out fetching a new connection`. Era el defecto de v1.68.1 vivo en otra ruta.
    //
    // Preciar antes NO relaja nada: quien decide es el `updateMany` guardado por `status` de dentro
    // (`count !== 1 ⇒ continue`). El mapa se calcula sobre **todas** las piezas del pedido (no solo
    // las congeladas), así que toda pieza que la transacción encuentre congelada ya tiene veredicto
    // — sin ruta de respaldo que pudiera reintroducir la lectura de dentro.
    const sellableStatusByItem = await this.prescanSellableStatus(orderId, outcome);
    // TODO EN UNA TRANSACCIÓN (techlead): antes se leía `chargebackNeedsManual` FUERA y se
    // escribía DENTRO, así que dos llamadas concurrentes (doble submit; el endpoint no lleva
    // Idempotency-Key) pasaban ambas el guard. Con `recuperada` salvaba el `count===1` por pieza,
    // pero `reexpedir` creaba DOS `ShipmentRequest` para la misma orden — rompiendo el invariante
    // «a lo más un envío activo por orden» (§4-G.10) y duplicando la pieza en `pickingList()`.
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
      if (!order) throw BusinessException.notFound();
      // ⭐ v1.80.4/.5 (§M4-SHIP.18.7): también una orden `vault` `refunded` (cartas devueltas por el reembolso
      // total, plataforma `picking` CONGELADAS). Es EL MISMO cuerpo que sobre un directo `refunded`; lo único
      // que cambia es cómo se hallan los objetivos (abajo).
      const isVaultRefunded = order.fulfillmentMode === 'vault' && order.status === 'refunded';
      if (order.fulfillmentMode !== 'direct_ship' && !isVaultRefunded) {
        throw BusinessException.badRequest(
          'VALIDATION_ERROR',
          'Only a direct_ship order (or a refunded vault order) can have a frozen piece',
        );
      }

      // CLAIM ATÓMICO de la decisión: gana quien consiga la transición `true → false`
      // (mismo patrón `updateMany` + `count===1` que la reserva de piezas únicas). El perdedor ve
      // `count===0` ⇒ `409`, que ES la regla de idempotencia de §M3.
      // Si algo posterior lanza, la transacción REVIERTE y el flag vuelve a `true`: un desenlace
      // rechazado (p. ej. `reexpedir` sin disputa ganada) NO consume la decisión.
      // 🔒 v1.80.7 (techlead, medido con PS-61b): en BÓVEDA las piezas se toman `FOR UPDATE` ANTES del claim sobre
      // `Order` — el orden normativo de §M4-SHIP.18.2 (envíos → piezas → `Order`) que siguen `reclaim-vault` y
      // `unprepare`. Con el claim primero, `reclaim-vault` (piezas → `Order`) contra este verbo (`Order` → piezas)
      // interbloqueaba (`40P01` ⇒ `503`). El claim sigue siendo quien DECIDE (`count 1`); solo cambia el orden.
      const vaultFrozen = isVaultRefunded ? await this.vaultReclaimTargets(tx, order.id) : null;
      const claimed = await tx.order.updateMany({
        where: { id: orderId, chargebackNeedsManual: true },
        data: { chargebackNeedsManual: false },
      });
      if (claimed.count !== 1) {
        throw BusinessException.conflict(
          'CONFLICT',
          'This chargeback has no pending inventory decision (already resolved or being resolved)',
        );
      }

      // Piezas CONGELADAS del pedido: las que siguen comprometidas con la venta. Bóveda (v1.80.6, SEC-SHIP-M6):
      // las piezas plataforma `picking` con `refund_return` posterior al sello de ESTA orden y ningún movimiento
      // posterior que cambie de estado (`isVaultReclaimTarget`), bajo `FOR UPDATE` (id asc.), tomadas ARRIBA.
      const frozen = vaultFrozen
        ? vaultFrozen
        : await tx.inventoryItem.findMany({
            where: {
              id: { in: order.items.map((oi) => oi.inventoryItemId) },
              status: { in: ['picking', 'shipped'] },
            },
          });

      if (outcome === 'reexpedir') {
        if (isVaultRefunded) {
          throw BusinessException.conflict('CONFLICT', 'A vault purchase has no shipment to re-ship');
        }
        // Re-expedir solo tiene sentido si la disputa se GANÓ (los fondos volvieron).
        if (order.status !== 'settled' || order.disputeOutcome !== 'won') {
          throw BusinessException.conflict(
            'CONFLICT',
            'Re-shipping requires a won dispute (order settled with disputeOutcome=won)',
          );
        }
        if (frozen.length === 0) {
          throw BusinessException.conflict('CONFLICT', 'There is no frozen piece to re-ship');
        }
        // Invariante §4-G.10: a lo más UN envío activo por orden. Con el claim atómico de arriba
        // esta comprobación no debería disparar nunca; se deja como red de seguridad explícita.
        const active = await tx.shipmentRequest.findFirst({
          where: { orderId: order.id, status: { not: 'cancelado' } },
        });
        if (active) {
          throw BusinessException.conflict(
            'CONFLICT',
            'This order already has an active shipment',
          );
        }
        // Misma FORMA que el envío del settle: montos en 0 (el ingreso vive en
        // Order.shippingFeeCents), sin userId y con el snapshot de dirección de la orden.
        const created = await tx.shipmentRequest.create({
          data: {
            userId: null,
            orderId: order.id,
            addressSnapshot: (order.shippingAddressSnapshot ?? {}) as Prisma.InputJsonValue,
            status: 'picking',
            pickingAt: now,
            shippingFeeCents: 0,
            ivaCents: 0,
            processingFeeCents: 0,
            totalCents: 0,
            // ⭐⭐ D56 / criterio **214** — la convención se escribe SIEMPRE, **también en el envío de
            // montos-en-cero**: *la convención es ABSOLUTA, no depende de que los importes sean 0*
            // (`IVA-12(a)`). Un cero también tiene convención, y una fila sin ella no se puede leer.
            priceConvention: PRICE_CONVENTION_OF_NEW_ROWS,
            // §D9 — la comisión de plataforma va DENTRO de `P`: fila nueva = FEE_INCLUDED (`processingFeeCents` = 0). Sin default de BD.
            feeConvention: FEE_CONVENTION_OF_NEW_ROWS,
            items: { create: frozen.map((i) => ({ inventoryItemId: i.id })) },
          },
        });
        return {
          orderId: order.id,
          outcome,
          inventoryItemIds: frozen.map((i) => i.id),
          shipmentId: created.id,
          chargebackNeedsManual: false as const,
        };
      }

      if (outcome === 'recuperada') {
        if (frozen.length === 0) {
          throw BusinessException.conflict('CONFLICT', 'There is no frozen piece to recover');
        }
        const recovered: string[] = [];
        for (const item of frozen) {
          // `listed` solo si su precio de venta resuelve; si no, `in_stock` (en Compra NUNCA se
          // muestra una pieza sin precio — PROJECT §A). ⚠ I1: el veredicto viene del pre-escaneo de
          // FUERA de la transacción; aquí NO se toca `this.prisma`/`this.pricing` (segunda conexión).
          const toStatus = sellableStatusByItem.get(item.id) ?? 'in_stock';
          // 🔒 v1.80.6 (PS-61): una objetivo YA en su estado de venta (la confirmó una pasada anterior: `recuperada`
          // no escribe movimiento) se deja como está — cero movimientos, cero escrituras.
          if (isVaultRefunded && item.status === toStatus) continue;
          const moved = await tx.inventoryItem.updateMany({
            where: { id: item.id, status: isVaultRefunded ? 'picking' : item.status, ...(isVaultRefunded ? { ownerType: 'platform' } : {}) },
            data: {
              status: toStatus,
              ownerType: 'platform',
              ownerUserId: null,
              ownershipStatus: null,
            },
          });
          if (moved.count !== 1) {
            // 🔒 v1.80.5 (§18.7): bajo FOR UPDATE, una objetivo que no esté plataforma `picking` es violación de
            // invariante ⇒ 409 CONFLICT, rollback ENTERO (⛔ no «se omite»).
            if (isVaultRefunded) throw BusinessException.conflict('CONFLICT', 'A frozen piece changed under lock');
            continue;
          }
          // ⭐ v1.80.5: en bóveda `recuperada` NO escribe movimiento (publicar es visibilidad; la vuelta física ya
          // quedó como `refund_return`, §M4-SHIP.17.1 (2)). En el directo sigue su `chargeback_return`.
          if (!isVaultRefunded) {
            await tx.inventoryMovement.create({
              data: {
                itemId: item.id,
                fromStatus: item.status,
                toStatus,
                reason: MovementReason.chargeback_return,
                note: `chargeback resolved (recuperada) order ${order.orderNumber ?? order.id}`,
              },
            });
          }
          recovered.push(item.id);
        }
        return {
          orderId: order.id,
          outcome,
          inventoryItemIds: recovered,
          chargebackNeedsManual: false as const,
        };
      }

      // 🔒 v1.80.3/.5 (§M4-SHIP.17.2, §18.7) — `no_recuperada` de una orden `refunded` (este origen, no una
      // disputa): cada pieza `picking` ⇒ `lost` + movimiento con actor (MERMA FIRMADA: las cartas nunca salieron
      // del almacén; si no están, es merma con nombre, no una venta).
      if (order.status === 'refunded') {
        const lost: string[] = [];
        for (const item of frozen) {
          // (una objetivo ya `lost` la confirmó una pasada anterior; la que no está `picking` ni `lost` es CONFLICT abajo)
          if (item.status === 'lost' || (!isVaultRefunded && item.status !== 'picking')) continue;
          const moved = await tx.inventoryItem.updateMany({
            where: { id: item.id, status: 'picking', ownerType: 'platform' },
            data: { status: 'lost' },
          });
          if (moved.count !== 1) {
            if (isVaultRefunded) throw BusinessException.conflict('CONFLICT', 'A frozen piece changed under lock');
            continue;
          }
          await tx.inventoryMovement.create({
            data: {
              itemId: item.id,
              fromStatus: 'picking',
              toStatus: 'lost',
              reason: MovementReason.lost,
              actorUserId: actorUserId ?? null,
              note: `reembolso total ${order.orderNumber ?? order.id} · no recuperada`,
            },
          });
          lost.push(item.id);
        }
        return { orderId: order.id, outcome, inventoryItemIds: lost, chargebackNeedsManual: false as const };
      }

      // `no_recuperada` de una DISPUTA: SIN movimiento de inventario. La pieza se queda donde está (terminal de
      // venta). NO se marca `lost`/`damaged`: no fue merma de almacén y ensuciaría los reportes.
      return {
        orderId: order.id,
        outcome,
        inventoryItemIds: frozen.map((i) => i.id),
        chargebackNeedsManual: false as const,
      };
    });
  }

  /**
   * ⭐ I1 — pre-escaneo de precios de `resolveChargebackInventory`, **fuera de toda transacción**.
   * Devuelve, por pieza del pedido, a qué estado vendible volvería si se recupera. Se calcula sobre
   * TODAS las piezas del pedido (no solo las congeladas) para que la transacción nunca encuentre una
   * pieza sin veredicto y no necesite una ruta de respaldo que vuelva a tocar la BD desde dentro.
   *
   * Solo trabaja para `recuperada`: es el único desenlace que mueve inventario por precio.
   */
  /**
   * 🔒 v1.80.6 (§M4-SHIP.18.7, SEC-SHIP-M6) — `isVaultReclaimTarget(p, order)`: piezas de la compra (vigentes por
   * la cadena) que son plataforma `picking` con un `refund_return` con `createdAt ≥ fullRefundClosedAt` y ningún
   * movimiento posterior que cambie de estado (un `move` picking→picking NO la saca del conjunto). `FOR UPDATE`, id asc.
   */
  private async vaultReclaimTargets(tx: Prisma.TransactionClient, orderId: string) {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: { fullRefundClosedAt: true, items: { select: { id: true, inventoryItemId: true } } },
    });
    if (!order.fullRefundClosedAt) return [];
    const chains = await currentPiecesOf(tx, order.items);
    const ids = [...chains.values()]
      .filter((c): c is Extract<CurrentPiece, { kind: 'piece' }> => c.kind === 'piece')
      .map((c) => c.inventoryItemId)
      .sort();
    if (ids.length === 0) return [];
    await tx.$queryRaw`SELECT id FROM "InventoryItem" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
    const [pieces, moves] = await Promise.all([
      tx.inventoryItem.findMany({ where: { id: { in: ids } } }),
      tx.inventoryMovement.findMany({ where: { itemId: { in: ids } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    ]);
    const sealAt = order.fullRefundClosedAt.getTime();
    // 🔒 v1.80.6 (§18.7, PS-61): el objetivo se elige por el ANCLA (`refund_return` ≥ sello, sin cambio de estado
    // posterior), ⛔ NO por «está `picking`»: el `WHERE` del CAS es la garantía — una objetivo que alguien puso
    // `in_stock` por fuera es violación de invariante (`409 CONFLICT`, rollback), no una pieza que se omite.
    return pieces.filter((p) => {
      if (p.ownerType !== 'platform') return false;
      const list = moves.filter((m) => m.itemId === p.id);
      let idx = -1;
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].reason === 'refund_return' && list[i].createdAt.getTime() >= sealAt) {
          idx = i;
          break;
        }
      }
      if (idx < 0) return false;
      return !list.slice(idx + 1).some((m) => m.fromStatus !== m.toStatus);
    });
  }

  private async prescanSellableStatus(
    orderId: string,
    outcome: 'recuperada' | 'no_recuperada' | 'reexpedir',
  ): Promise<Map<string, 'listed' | 'in_stock'>> {
    const byItem = new Map<string, 'listed' | 'in_stock'>();
    if (outcome !== 'recuperada') return byItem;
    const items = await this.prisma.orderItem.findMany({
      where: { orderId },
      select: { inventoryItemId: true },
    });
    for (const { inventoryItemId } of items) {
      byItem.set(inventoryItemId, await this.sellableStatusFor(inventoryItemId));
    }
    return byItem;
  }

  /**
   * ¿A qué estado vendible vuelve una pieza recuperada? `listed` si su precio de venta resuelve;
   * `in_stock` si queda pendiente (una pieza sin precio NUNCA se publica en Compra, PROJECT §A).
   *
   * ⛔ **Usa `this.prisma` y `this.pricing`** (dos handles que NO son el de una transacción en curso):
   * llamarlo dentro de un `$transaction` pide una segunda conexión por pieza y agota el pool (I1).
   * Su único llamador es {@link prescanSellableStatus}, que corre FUERA de la transacción.
   */
  private async sellableStatusFor(inventoryItemId: string): Promise<'listed' | 'in_stock'> {
    try {
      const full = await this.prisma.inventoryItem.findUnique({
        where: { id: inventoryItemId },
        include: { card: { include: { set: true } }, ...SEALED_SALE_PRICE_INCLUDE },
      });
      if (!full) return 'in_stock';
      // 💰 v1.113⟨portada⟩ (§DYN.5.6): «¿resuelve?» con la MISMA regla que exhibe la tienda (fila del día o vivo).
      await this.salePriceOf(full);
      return 'listed';
    } catch {
      // PRICE_PENDING (o cualquier fallo al resolver el precio) ⇒ no se publica.
      return 'in_stock';
    }
  }

  async listOrders(userId: string, page: number, pageSize: number) {
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        // ⭐ v1.80.2 (§M4-SHIP.16): los envíos y el libro de la página en la MISMA consulta (⛔ sin N+1).
        include: { shipmentRequests: { orderBy: { requestedAt: 'desc' }, select: { status: true, cancelReason: true } }, refunds: { select: { status: true, amountCents: true, kind: true } } },
      }),
      this.prisma.order.count({ where: { userId } }),
    ]);
    // v1.68 (§4-R.5, ADITIVO): `orderNumber` siempre; `reservedUntil` SOLO con `status:'pending'`.
    const reservedUntil = await this.reservedUntilByOrder(
      orders.filter((o) => o.status === 'pending').map((o) => o.id),
    );
    // §BOVEDA-WA-ACC_3 §3.2 (BWA-75): UNA consulta agregada para toda la página (⛔ N+1).
    const accessoryUnits = await accessoryUnitsByOrder(this.prisma, orders.map((o) => o.id));
    const data = orders.map((o) => ({
      id: o.id,
      userId: o.userId,
      status: o.status,
      totalCents: o.totalCents,
      createdAt: o.createdAt,
      settledAt: o.settledAt,
      orderNumber: o.orderNumber,
      // ⭐ v1.80.2 (§M4-SHIP.16): el rótulo público (el MISMO cuerpo que el invitado) para que ninguna pantalla titule
      // con el `status` crudo («LIQUIDADA» es un término interno de dinero).
      fulfillmentMode: o.fulfillmentMode,
      publicStatus: publicStatus(o.status, ((s) => (s ? customerShipmentStatusOf(s.status, orderRemainingPendingOf(o.refunds), s.cancelReason) : s))(activeShipment(o.shipmentRequests ?? [])), { refundedCents: customerRefundedCentsOf(o.refunds ?? []), totalCents: o.totalCents }),
      // §LAK/§SPEI (aditivos): ausentes = envío y tarjeta de siempre.
      fulfillment: o.fulfillment,
      paymentMethod: o.paymentMethod,
      ...(o.paymentMethod === 'spei' ? { speiReceivedCents: o.speiReceivedCents, paymentExpiresAt: o.paymentExpiresAt ?? undefined } : {}),
      ...(o.status === 'pending' && reservedUntil.has(o.id)
        ? { reservedUntil: reservedUntil.get(o.id) }
        : {}),
      ...((accessoryUnits.get(o.id) ?? 0) > 0 ? { accessoryUnits: accessoryUnits.get(o.id) } : {}),
    }));
    return { data, page, pageSize, total };
  }

  /**
   * §5.2.5 — resolución BATCHEADA de la clase (P) para el histórico: **UNA sola consulta** por los
   * `cardId` DISTINTOS del pedido, nunca un N+1. Solo se traen `id` e `imageSmallUrl`.
   *
   * ⛔ PROHIBIDO resolver vía `OrderItem.inventoryItemId → InventoryItem.card`: la pieza física
   * cambia de titular, estado y bóveda a lo largo del ciclo, y el acta de compra no puede colgar de
   * una entidad que sigue mutando. El `cardId` congelado es el único puente estable.
   *
   * Que un `cardId` no resuelva (la fila `Card` desapareció) NO es un error: rinde `null` y el
   * front pinta su placeholder.
   */
  private async loadCardsForSnapshots(
    facts: { cardId?: string }[],
  ): Promise<Map<string, CardImageSource>> {
    const ids = distinctCardIds(facts);
    if (ids.length === 0) return new Map();
    const cards = await this.prisma.card.findMany({
      where: { id: { in: ids } },
      select: CARD_IMAGE_SELECT,
    });
    return new Map(cards.map((c) => [c.id, { imageSmallUrl: c.imageSmallUrl }]));
  }

  /**
   * ⛑️ **T-2 (v1.51-e) — la proyección HERMANA del histórico, con su retorno ANOTADO.**
   *
   * Las dos cotizaciones ya cruzaban `toOrderItemPreviews`, con tipo declarado. Ésta —la superficie con
   * la garantía MÁS DÉBIL, porque lee de la columna `Json`— proyectaba en línea dentro de un `return` de
   * ~25 claves: su tipo era inferido y no se contrastaba con nada, justo donde más falta hace decirlo.
   * Ahora las **tres** superficies cruzan una frontera declarada.
   *
   * Reglas que este cuerpo hace cumplir (§5.2.4/§5.2.5) y que no se pueden relajar aquí:
   *  · los hechos salen del blob **tal cual se congelaron** — jamás se re-derivan;
   *  · `imageSmallUrl` **jamás** se lee del JSON: se une por el `cardId` congelado contra el mapa ya
   *    batcheado (prohibido `inventoryItemId → InventoryItem.card`, §5.2.5);
   *  · un `cardId` que no resuelve rinde `null`, que es un resultado legítimo, no un error.
   *
   * `facts[i]` corresponde a `items[i]`: los dos arrays salen del MISMO `order.items` en el mismo orden.
   */
  private toHistoricItemPreviews(
    items: { inventoryItemId: string; unitPriceCents: number }[],
    facts: PersistedCardFacts[],
    cardsById: Map<string, CardImageSource>,
  ): { inventoryItemId: string; card: HistoricalOrderItemCardDTO; unitPriceCents: number }[] {
    return items.map((i, idx) => ({
      inventoryItemId: i.inventoryItemId,
      card: resolveOrderItemCard(facts[idx], cardsById.get(facts[idx].cardId ?? '')),
      unitPriceCents: i.unitPriceCents,
    }));
  }

  async getOrder(userId: string, orderId: string, isAdmin = false) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      // ⭐ v1.80.2 (§M4-SHIP.16): envíos (con sus líneas para `missingCount`) y el libro en la MISMA consulta.
      include: {
        // v1.116⟨ids⟩: la identidad de producto de la pieza, solo para el `productId` de la liga (la versión es la congelada).
        items: { orderBy: { id: 'asc' }, include: { refund: true, inventoryItem: { select: { cardProductId: true } } } },
        // ⭐ D2e (§19.12, PS-89): + los eventos del transportista para la línea de tiempo pública.
        shipmentRequests: { orderBy: { requestedAt: 'desc' }, include: { items: { select: { prepStatus: true } }, carrierEvents: CUSTOMER_TIMELINE_EVENTS_SELECT } },
        refunds: true,
      },
    });
    if (!order) throw BusinessException.notFound();
    // BWA-76: un pedido ajeno es 404, igual que uno inexistente (no revela que existe).
    if (!isAdmin && order.userId !== userId) throw BusinessException.notFound();
    // (`?? []`: los dobles de las suites legacy devuelven la fila sin relaciones.)
    // `_4` §4.5a: el CLIENTE no ve «cancelado» mientras el `order_remaining` no sea `succeeded` (el panel sí).
    const hideCancel = !isAdmin && orderRemainingPendingOf(order.refunds);
    const activeRow = order.fulfillmentMode === 'direct_ship' ? activeShipment(order.shipmentRequests ?? []) : undefined;
    const shipment = activeRow ? { ...activeRow, status: customerShipmentStatusOf(activeRow.status, hideCancel, activeRow.cancelReason) } : undefined;
    // Panel (`isAdmin`): cuenta `submitted|succeeded`; cliente: solo `succeeded` (ESP-R3-1).
    const refundedCents = (isAdmin ? refundedCentsOf : customerRefundedCentsOf)(order.refunds ?? []);
    const replacements = await this.replacementsByOrderItem(order.items.map((i) => i.id));
    const breakdown: BreakdownDTO = this.breakdownOf(order);
    // v1.68 (§4-R.5, ADITIVO): `reservedUntil` SOLO con `status:'pending'`.
    const reservedUntil =
      order.status === 'pending'
        ? (await this.reservedUntilByOrder([order.id])).get(order.id)
        : undefined;
    // §5.2.4/§5.2.5 — ÉSTA es la superficie que lee del HISTÓRICO. Los hechos congelados salen del
    // JSON tal cual se escribieron al cobrar (NO se re-derivan nunca); `imageSmallUrl` NO se lee de
    // ahí —ni aunque estuviera— sino que se resuelve uniendo por el `cardId` congelado. Por eso el
    // MISMO código sirve pedidos viejos y nuevos: los pedidos anteriores a v1.51-b muestran
    // miniatura SIN migración ni backfill.
    const facts = order.items.map((i) => readFrozenCardFacts(i.cardSnapshot));
    const cardsById = await this.loadCardsForSnapshots(facts);
    // 💰 v1.110 (§DSC.6, 914): el código del pedido, solo si lo lleva (sin él, ni el campo).
    const discount = await orderDiscountOf(this.prisma, order);
    // §SPEI B.3: instrucciones de la transferencia mientras el pedido espera (frescas de Stripe, sin `clientSecret`).
    const speiBlock = await this.speiPaymentOf(order);
    const pickup = pickupDtoOf(order, shipment?.status === 'entregado');
    // §BOVEDA-WA-ACC_3 §3.2 / _4 §4.3: las líneas de accesorio que el cliente compró, con su faltante (sin `deliveredRefund`, sin costo).
    const accessoryLines = await accessoryLinesMirror(this.prisma, order.id);
    return {
      id: order.id,
      status: order.status,
      createdAt: order.createdAt,
      settledAt: order.settledAt,
      // §LAK/§SPEI (aditivos): ausentes = envío y tarjeta de siempre.
      fulfillment: order.fulfillment,
      paymentMethod: order.paymentMethod,
      ...(order.paymentMethod === 'spei' ? { speiReceivedCents: order.speiReceivedCents, paymentExpiresAt: order.paymentExpiresAt ?? undefined } : {}),
      ...(speiBlock ? { payment: speiBlock } : {}),
      ...(pickup ? { pickup } : {}),
      // v1.68 (§4-R.5): número legible en el detalle del cliente (antes solo lo emitía el admin).
      orderNumber: order.orderNumber,
      ...(reservedUntil ? { reservedUntil } : {}),
      breakdown,
      // §D9: la convención de comisión de ESTA fila (`FEE_ON_TOP` pedidos viejos / `FEE_INCLUDED` nuevos). ⛔ `stripeFeeCents` no sale.
      feeConvention: order.feeConvention,
      // ⭐ v1.80.2 (§M4-SHIP.16): el cliente REGISTRADO ve su envío y titula con `publicStatus` (el MISMO cuerpo que
      // el invitado). `shipment: null` ⇔ `vault`, o `direct_ship` aún sin envío (ventana webhook→creación).
      fulfillmentMode: order.fulfillmentMode,
      publicStatus: publicStatus(order.status, shipment?.status, { refundedCents, totalCents: order.totalCents }),
      shipment: shipment ? this.toCustomerOrderShipment(shipment) : null,
      // v1.80 (§M4-SHIP.10): lo devuelto por Stripe; por carta, la fila aceptada y el caso «Por reponer».
      refundedCents,
      items: this.toHistoricItemPreviews(order.items, facts, cardsById).map((p, idx) => ({
        ...p,
        refund: clientRefundOf(order.items[idx].refund),
        replacement: replacements.get(order.items[idx].id) ?? null,
        // v1.116⟨ids⟩ (§IDS.5): `version` y `finishLabel` de lo congelado en la línea (D-IDS-J), no de la pieza.
        ...orderLineVersionOf(order.items[idx], order.items[idx].inventoryItem?.cardProductId),
      })).map((p, idx) => projectLineDiscount(p, order.items[idx].unitDiscountCents)),
      ...(accessoryLines.length > 0 ? { accessoryLines } : {}),
      // 💰 §CREDITO-TIENDA §6: cómo se pagó; `null` sin crédito (o devuelto el apartado).
      storeCredit: storeCreditSplitOf(order),
      // §BOVEDA-WA-ACC_4 §4.2: envío cobrado y su tarjeta (ya la ve en el recibo de Stripe).
      shippingFeeCents: order.shippingFeeCents,
      paymentMethodBrand: order.paymentMethodBrand,
      paymentMethodLast4: order.paymentMethodLast4,
      cfdiStatus: order.cfdiStatus,
      invoiceRequested: order.invoiceRequested,
      stripePaymentIntentId: order.stripePaymentIntentId,
      // v1.21-guest-checkout (§4-G.8, ADITIVO): permite a la UI etiquetar "pedido hecho como
      // invitado" y mostrar cuándo se reclamó. SIN PII: no expone `guestEmail`.
      isGuestOrder: order.guestEmail != null,
      claimedAt: order.claimedAt ?? undefined,
      ...(discount ? { discount } : {}),
    };
  }

  async requestInvoice(userId: string, orderId: string) {
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.userId !== userId) throw BusinessException.notFound();
    await this.prisma.order.update({ where: { id: orderId }, data: { invoiceRequested: true } });
    return { orderId, invoiceRequested: true, instructions: 'SEND_FISCAL_DATA_BY_EMAIL' };
  }
}
