import { OrderMirrorService, PieceWithdrawal } from './order-mirror.service';
import { PLACEMENT_CANCEL_REASONS } from './order-mirror-labels';
import { Body, Controller, Get, Headers, HttpCode, Optional, Param, Post, Query } from '@nestjs/common';
import { customerEmailOrBlank } from '../../common/customer-email';
import { FulfillmentMode, OrderFailureReason, OrderFulfillment, OrderStatus, PaymentMethodKind, Prisma, Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { MoneyOut } from '../../common/decorators/money-out.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { parseAdminListFilters } from '../../common/admin-list-filters';
import { parseEnumFilter } from '../../common/enum-filter';
import { OrdersService } from './orders.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessException } from '../../common/business.exception';
import { adminLineImageUrl } from '../../common/admin-line-image';
import { ChargebackInventoryDto, ReclaimVaultDto, RefundDto } from './dto/orders.dto';
import { OrderRefundService } from './order-refund.service';
import { GuestOrderMailService } from './guest-order-mail.service';
import { maskEmail } from './guest-privacy';
import { DAY_MS, GUEST_TRACKING_MAX_AGE_DAYS } from './guest-checkout.constants';
import { distinctOrders, findUnassignedLines, lineFulfillmentState } from '../payments/vault-orphans';
import { RefundLedgerService } from '../payments/refunds/refund-ledger.service';
import { ManualRefundService } from '../payments/refunds/manual-refund.service';
import { customerDisplayName } from '../vault/customer-display-name';
import { refundedCentsOf } from './order-public-status';
import { FULL_REFUND_REVIEW_SELECT, isRefundReviewPending, isShippedOut, REFUND_REVIEW_PENDING_WHERE, toFullRefundReviewDTO } from '../payments/refunds/refund-review';

/**
 * M3 — Ventas / órdenes. vault_operator (lectura); super_admin (reembolso, money-out).
 * API_CONTRACT §M3.
 */
/** `P-84` · clase **E** (§4.37): los estados de pedido por los que el back-office puede filtrar,
 * DERIVADOS del schema — nunca una lista escrita a mano. */
const ORDER_STATUS_FILTER_VALUES: readonly OrderStatus[] = Object.values(OrderStatus);

/**
 * 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)) — `?refundReview=` · clase **L** (un solo valor: modo de consulta, ⛔ no existe en
 * el schema). `pending` ⇔ `REFUND_REVIEW_PENDING_WHERE` (el mismo predicado de `isRefundReviewPending`).
 */
/** §PEDIDOS-FALLIDOS (PF-5) · clase **E** (C-EQ-1): `?failureReason=` DERIVADO del schema, combinable con `status`. */
const FAILURE_REASON_FILTER_VALUES: readonly OrderFailureReason[] = Object.values(OrderFailureReason);
const FULFILLMENT_MODE_FILTER_VALUES: readonly FulfillmentMode[] = Object.values(FulfillmentMode);
// §LAK/§SPEI (clase E, §0 del contrato): derivados del enum de Prisma, ⛔ nunca una lista a mano.
export const ORDER_FULFILLMENT_FILTER_VALUES: readonly OrderFulfillment[] = Object.values(OrderFulfillment);
export const PAYMENT_METHOD_FILTER_VALUES: readonly PaymentMethodKind[] = Object.values(PaymentMethodKind);
export const REFUND_REVIEW_FILTER_VALUES = ['pending'] as const;

@Controller('admin/orders')
@Roles(Role.vault_operator, Role.super_admin)
export class AdminOrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly guestMail: GuestOrderMailService,
    private readonly refunds: OrderRefundService,
    private readonly ledger: RefundLedgerService,
    private readonly manual: ManualRefundService,
    // §BOVEDA-WA-ACC_4: el MISMO armado de envíos que ve el cliente (missingCount, trackingUrl, cancelReason); `@Optional()` por pruebas a mano.
    @Optional() private readonly mirror?: OrderMirrorService,
  ) {}

  @Get()
  async list(
    @Query('status') status?: string,
    @Query('userId') userId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('guest') guest?: string,
    // v1.21.2 (§M3, aditivo): cola de "contracargos por resolver". Sin este filtro el operador no
    // tiene forma de DESCUBRIR que hay piezas congeladas por un contracargo, y el desenlace humano
    // (`chargeback-inventory`) no se llamaría nunca — la pieza se quedaría congelada para siempre.
    @Query('needsManual') needsManual?: string,
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '20',
    // v1.25-buylist-orders-pagination (§M3, aditivos y opcionales — declarados AL FINAL para no
    // alterar el orden posicional de los params existentes): `q` (folio/comprador) y rango de MONTO
    // sobre `totalCents`. `from`/`to` ya existían (rango sobre `createdAt`).
    @Query('q') q?: string,
    @Query('minCents') minCents?: string,
    @Query('maxCents') maxCents?: string,
    // 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): «reembolso por revisar» (clase L, `pending`).
    @Query('refundReview') refundReview?: string,
    // §BOVEDA-COBRADA-SIN-PIEZAS (aditivos): `fulfillmentMode` (vault|direct_ship) y `mismatch` (true ⇒ solo pedidos liquidados con
    // piezas sin asignar; false ⇒ solo los que no).
    @Query('fulfillmentMode') fulfillmentMode?: string,
    @Query('mismatch') mismatch?: string,
    @Query('failureReason') failureReason?: string,
    // §LAK A.2 / §SPEI B.3 (aditivos): forma de entrega (`ship|pickup_lak`) y método de pago (`card|spei`).
    @Query('fulfillment') fulfillment?: string,
    @Query('paymentMethod') paymentMethod?: string,
  ) {
    // Validación TRANSVERSAL (paginación/fecha/monto/`q`) → 400 VALIDATION_ERROR (§Convenciones),
    // mismos nombres/semántica que `GET /admin/buylist`.
    const f = parseAdminListFilters({ page, pageSize, q, from, to, minCents, maxCents });
    const p = f.page;
    const ps = f.pageSize;
    const where: Prisma.OrderWhereInput = {};
    // `P-84` — AQUÍ había un `status as never`: el valor crudo entraba al `where` y Prisma
    // reventaba con `PrismaClientValidationError`, que el filtro global manda a **`500 INTERNAL`**
    // (medido por HTTP: `?status=banana` ⇒ `500`). El contrato §M3 ya exigía `400 VALIDATION_ERROR`
    // aquí, así que esto NO es conducta nueva — es código que dejó de incumplir lo publicado.
    // Clase **E**: derivado de `OrderStatus`. Si el schema gana un estado, el operador debe poder
    // filtrar por él el mismo día; una lista a mano volvería invisible en el back-office un estado
    // que la BD sí guarda.
    const statusFilter = parseEnumFilter('status', status, ORDER_STATUS_FILTER_VALUES);
    if (statusFilter) where.status = statusFilter;
    if (userId) where.userId = userId;
    // v1.21-guest-checkout (§M3): filtro opcional por naturaleza del pedido.
    if (guest === 'true') where.guestEmail = { not: null };
    if (guest === 'false') where.guestEmail = null;
    // Solo los dos valores explícitos filtran: omitirlo (o cualquier otro valor) deja el listado
    // EXACTAMENTE como estaba (misma forma de respuesta y mismo comportamiento por defecto).
    if (needsManual === 'true') where.chargebackNeedsManual = true;
    if (needsManual === 'false') where.chargebackNeedsManual = false;
    if (parseEnumFilter('refundReview', refundReview, REFUND_REVIEW_FILTER_VALUES) === 'pending') {
      Object.assign(where, REFUND_REVIEW_PENDING_WHERE);
    }
    const modeFilter = parseEnumFilter('fulfillmentMode', fulfillmentMode, FULFILLMENT_MODE_FILTER_VALUES);
    if (modeFilter) where.fulfillmentMode = modeFilter;
    const failureFilter = parseEnumFilter('failureReason', failureReason, FAILURE_REASON_FILTER_VALUES);
    if (failureFilter) where.failureReason = failureFilter;
    const fulfillmentFilter = parseEnumFilter('fulfillment', fulfillment, ORDER_FULFILLMENT_FILTER_VALUES);
    if (fulfillmentFilter) where.fulfillment = fulfillmentFilter;
    const paymentMethodFilter = parseEnumFilter('paymentMethod', paymentMethod, PAYMENT_METHOD_FILTER_VALUES);
    if (paymentMethodFilter) where.paymentMethod = paymentMethodFilter;
    const mismatchFilter = parseEnumFilter('mismatch', mismatch, ['true', 'false'] as const);
    if (mismatchFilter) {
      const ids = distinctOrders(await findUnassignedLines(this.prisma));
      where.id = mismatchFilter === 'true' ? { in: ids } : { notIn: ids };
    }
    if (f.dateRange) where.createdAt = f.dateRange;
    // v1.25 (§M3): rango de MONTO sobre `totalCents` — total canónico de la orden (gte/lte).
    if (f.centsRange) where.totalCents = f.centsRange;
    // v1.25 (§M3): `q` contains case-insensitive OR sobre folio (`orderNumber`), correo de invitado
    // (`guestEmail`) e identidad del comprador con cuenta (`userId` EXACTO + `user.name`/`user.email`
    // vía la relación `Order.user`). Cubre invitado (guestEmail) y con cuenta. NO busca datos de pago
    // (`paymentMethodLast4` queda fuera de alcance). Prisma parametrizado — nunca SQL crudo.
    if (f.q) {
      where.OR = [
        { orderNumber: { contains: f.q, mode: 'insensitive' } },
        { guestEmail: { contains: f.q, mode: 'insensitive' } },
        { userId: f.q },
        { user: { name: { contains: f.q, mode: 'insensitive' } } },
        { user: { email: { contains: f.q, mode: 'insensitive' } } },
        // v1.80 (§M4-SHIP.10): el destinatario del envío (ruta JSON, parametrizado — ⛔ SQL crudo).
        { shippingAddressSnapshot: { path: ['recipientName'], string_contains: f.q } },
      ];
    }
    const [data, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (p - 1) * ps,
        take: ps,
        // v1.80 (§M4-SHIP.10): `customer` y `refundedCents` en la MISMA consulta (⛔ sin N+1).
        include: { user: { select: { id: true, name: true, nameSource: true, email: true } }, refunds: { select: { status: true, amountCents: true } } },
      }),
      this.prisma.order.count({ where }),
    ]);
    // §BOVEDA-COBRADA-SIN-PIEZAS: cartas sin asignar por pedido de ESTA página (una consulta, ⛔ sin N+1).
    const unassignedByOrder = new Map<string, number>();
    if (data.length > 0) {
      for (const l of await findUnassignedLines(this.prisma, { orderIds: data.map((o) => o.id) })) {
        unassignedByOrder.set(l.orderId, (unassignedByOrder.get(l.orderId) ?? 0) + 1);
      }
    }
    // v1.21-guest-checkout (§M3, ADITIVO): `isGuestOrder` derivado. Las columnas nuevas
    // (`guestEmail`, `orderNumber`, `fulfillmentMode`, `shippingFeeCents`, `claimedAt`,
    // `shippingAddressSnapshot`) ya viajan en la fila; el back-office está protegido por rol y el
    // correo del comprador es dato de contacto operativo (mismo criterio que AdminSellerRef.email).
    return {
      // 💰 v1.80.8.6: las columnas del motivo «tras envío» ⛔ no viajan crudas — NINGUNA de las cinco (QA MENOR-1,
      // 2026-10-04: tampoco `fullRefundAfterShipment` ni `shippedRefundReason`). La fila lleva SOLO `refundReviewPending`
      // (§M3); el detalle trae `fullRefundReview`. Lo fija `test/admin-orders.list-review-columns.spec.ts`.
      data: data.map(({ user, refunds, stripeFeeCents: _sf, feeConvention: _fc, fullRefundAfterShipment, shippedRefundReason, shippedRefundNote: _n, shippedRefundReasonAt: _a, shippedRefundReasonByUserId: _b, visitUtmSource: _v1, visitUtmMedium: _v2, visitUtmCampaign: _v3, visitUtmContent: _v4, visitReferrer: _v5, speiRequestIpHash: _ip, stripeCustomerId: _cus, ...o }) => ({
        ...o,
        // §SPEI B.3: etiqueta derivada (sin estado nuevo): `pending` + `spei` = «Esperando transferencia».
        awaitingTransfer: o.status === 'pending' && o.paymentMethod === 'spei',
        // §LAK A.1.4: «Recoger en persona» (etiqueta de armado).
        pickupLak: o.fulfillment === 'pickup_lak',
        refundReviewPending: isRefundReviewPending({ fullRefundAfterShipment, shippedRefundReason }),
        isGuestOrder: o.guestEmail != null,
        unassignedItemCount: unassignedByOrder.get(o.id) ?? 0,
        // v1.80 (§M4-SHIP.10): `CustomerRefDTO | null` (`null` ⇔ invitado) y lo devuelto por Stripe.
        customer: user ? { userId: user.id, fullName: customerDisplayName(user), email: customerEmailOrBlank(user.email, 'AdminOrderSummary.customer', user.id) } : null,
        refundedCents: refundedCentsOf(refunds ?? []), // (`?? []`: dobles legacy sin relaciones)
      })),
      page: p,
      pageSize: ps,
      total,
    };
  }

  /**
   * Detalle M3. v1.21-guest-checkout (§M3, ADITIVO): un pedido de invitado se ve IGUAL que uno con
   * cuenta (no hay "usuario fantasma"), más los campos operativos del invitado. `userId` puede
   * venir `null` — el front de M3 debe tolerarlo y etiquetar "invitado".
   */
  @Get(':id')
  async get(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const detail = await this.orders.getOrder('', id, true);
    const extra = await this.prisma.order.findUnique({
      where: { id },
      select: {
        userId: true,
        guestEmail: true,
        orderNumber: true,
        fulfillmentMode: true,
        // §LAK/§SPEI: forma de entrega, método de pago, recibido/faltante y vencimiento de la transferencia.
        fulfillment: true,
        paymentMethod: true,
        paymentExpiresAt: true,
        speiReceivedCents: true,
        // §PEDIDOS-FALLIDOS (PF-5): motivo del fallo y correo de recuperación (null si no aplica; el panel los muestra con `failed`).
        failureReason: true,
        failureDetail: true,
        failedAt: true,
        recoveryEmailSentAt: true,
        shippingFeeCents: true,
        claimedAt: true,
        shippingAddressSnapshot: true,
        chargebackNeedsManual: true,
        disputeOutcome: true,
        paymentMethodBrand: true,
        paymentMethodLast4: true,
        fullRefundClosedAt: true,
        // 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): las columnas de `fullRefundReview` (⛔ no se esparcen crudas).
        fullRefundAfterShipment: true,
        shippedRefundReason: true,
        shippedRefundNote: true,
        shippedRefundReasonAt: true,
        shippedRefundReasonBy: FULL_REFUND_REVIEW_SELECT.shippedRefundReasonBy,
        // v1.80 (§M4-SHIP.10): el comprador, el libro, los envíos y la colocación — en la MISMA consulta.
        user: { select: { id: true, name: true, nameSource: true, email: true } },
        refunds: { orderBy: { createdAt: 'asc' }, include: { orderItem: { select: { inventoryItemId: true } } } },
        shipmentRequests: { orderBy: { requestedAt: 'asc' }, select: { id: true, status: true, userId: true, requestedAt: true, preparedAt: true, carrier: true, trackingNumber: true } },
        vaultPlacement: { select: { id: true, status: true, cancelReason: true } },
      },
    });
    // ⭐ v1.80.4 (§M4-SHIP.18.6) — `vaultPieces`, DERIVADO en la lectura (un cuerpo con el cierre).
    const vaultPiecesRaw = extra?.fulfillmentMode === 'vault' ? await this.refunds.vaultPieces(id) : undefined;
    // §BOVEDA-WA-ACC_4 BWA-81: el retiro de cada pieza (MISMA función que el cliente); sin él, la pieza va como siempre.
    const withdrawals = vaultPiecesRaw && this.mirror ? await this.mirror.withdrawalsOfPieces(vaultPiecesRaw, extra?.userId ?? null) : new Map<string, PieceWithdrawal>();
    const vaultPieces = vaultPiecesRaw?.map((p) => (withdrawals.has(p.inventoryItemId) ? { ...p, withdrawal: withdrawals.get(p.inventoryItemId) } : p));
    // §BOVEDA-COBRADA-SIN-PIEZAS: estado de cumplimiento POR LÍNEA (asignada / repuesta X→Y / requiere atención / sin asignar).
    const lineRows = await this.prisma.orderItem.findMany({
      where: { orderId: id },
      select: { id: true, inventoryItemId: true, replacedInventoryItemId: true, fulfillmentFailedAt: true, fulfillmentFailedReason: true, finish: true, language: true, inventoryItem: { select: { folio: true, cardId: true, productType: true, sealedImageUrl: true, sealedProductName: true, sealedProduct: { select: { name: true, imageUrl: true } } } } },
    });
    // §BOVEDA-COBRADA-SIN-PIEZAS (aditivo): clave impresa del set e imagen grande de catálogo, para identificar la carta a reponer.
    const cardRows = await this.prisma.card.findMany({
      where: { id: { in: [...new Set(lineRows.map((l) => l.inventoryItem.cardId).filter((x): x is string => !!x))] } },
      select: { id: true, imageSmallUrl: true, imageLargeUrl: true, set: { select: { ptcgoCode: true } } },
    });
    const cardById = new Map(cardRows.map((c) => [c.id, c]));
    const replacedFolios = new Map(
      (await this.prisma.inventoryItem.findMany({ where: { id: { in: lineRows.map((l) => l.replacedInventoryItemId).filter((x): x is string => !!x) } }, select: { id: true, folio: true } })).map((r) => [r.id, r.folio]),
    );
    // §BOVEDA-REMEDIAR BR-12: quién y cuándo remedió cada línea (último `order.remedy_item` de la línea; solo nombre visible, sin email).
    const remedyLogs = await this.prisma.auditLog.findMany({
      where: { action: 'order.remedy_item', entityId: id },
      orderBy: { createdAt: 'asc' },
      select: { actorUserId: true, createdAt: true, after: true },
    });
    const remedyActors = new Map(
      (await this.prisma.user.findMany({ where: { id: { in: [...new Set(remedyLogs.map((r) => r.actorUserId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]),
    );
    const remedyByLine = new Map<string, { outcome: string; folio: string; operatorName: string; at: string }>();
    for (const r of remedyLogs) {
      const a = r.after as { orderItemId?: string; outcome?: string; folio?: string } | null;
      if (!a?.orderItemId || !a.outcome || !a.folio) continue;
      remedyByLine.set(a.orderItemId, { outcome: a.outcome, folio: a.folio, operatorName: (r.actorUserId && remedyActors.get(r.actorUserId)?.trim()) || 'Operador', at: r.createdAt.toISOString() });
    }
    const unassignedItemIds = new Set((await findUnassignedLines(this.prisma, { orderIds: [id] })).map((l) => l.inventoryItemId));
    const lineByItem = new Map(lineRows.map((l) => [l.inventoryItemId, l]));
    if (!extra) throw BusinessException.notFound();
    // 💰 v1.82 (§PNL.2): `items[].deliveredRefund` — el MISMO cuerpo que el verbo `refund-delivered` (pasos 3–4), sin candados.
    const deliveredViews = await this.refunds.deliveredRefundViews(id);
    // 💰 v1.86⟨accesorios⟩ (§AC.12, §AC.19.6): renglones de accesorio con `deliveredRefund` (solo M3).
    const accessoryLines = await this.refunds.accessoryLinesForM3(id);
    const {
      user: buyer,
      refunds: rows,
      shipmentRequests,
      vaultPlacement,
      fullRefundAfterShipment,
      shippedRefundReason,
      shippedRefundNote,
      shippedRefundReasonAt,
      shippedRefundReasonBy,
      ...cols
    } = extra;
    const fullRefundReview = toFullRefundReviewDTO({
      fullRefundClosedAt: extra.fullRefundClosedAt,
      fullRefundAfterShipment,
      shippedRefundReason,
      shippedRefundNote,
      shippedRefundReasonAt,
      shippedRefundReasonBy,
    });
    const mirrorShipments = new Map((this.mirror ? await this.mirror.shipmentsOf(id) : []).map((s) => [s.id, s]));
    const refundDtos = await this.ledger.toDtos(rows);
    // ⭐ v1.80.2 (§M4-SHIP.15.13): las transferencias SPEI de los casos de esta orden — SOLO súper-admin (dinero y PII).
    const manualRows = user.role === Role.super_admin ? await this.prisma.manualRefund.findMany({ where: { orderId: id }, select: { id: true, status: true, amountCents: true } }) : null;
    const manualRefunds = manualRows ? await this.manual.dtosByIds(manualRows.map((m) => m.id)) : undefined;
    // §CREDITO-TIENDA §6: lo devuelto y lo que queda, por vía (la pantalla no resta). `null` en un pedido sin crédito.
    const creditView = (detail as { storeCredit?: unknown }).storeCredit
      ? await this.refunds.creditRefundView(id)
      : { refundTotals: null, refundPreview: null };
    // SPEI-S3: la CLABE y la referencia de la transferencia son del dueño del pedido y del super_admin; el `vault_operator` no las necesita.
    const { payment: speiPayment, ...detailRest } = detail as typeof detail & { payment?: unknown };
    return {
      ...detailRest,
      ...(user.role === Role.super_admin && speiPayment ? { payment: speiPayment } : {}),
      ...cols,
      isGuestOrder: extra.guestEmail != null,
      claimedAt: extra.claimedAt ?? undefined,
      customer: buyer ? { userId: buyer.id, fullName: customerDisplayName(buyer), email: customerEmailOrBlank(buyer.email, 'AdminOrderDetail.customer', buyer.id) } : null,
      refunds: refundDtos,
      ...creditView,
      // `items[].refund: PaymentRefundDTO | null` (§M4-SHIP.10 M3, cualquier estado): la fila de ESA carta.
      // 💰 v1.82 (§PNL.2, aditivo): `orderItemId` (la llave del verbo `refund-delivered`; ⚠️ pendiente de arquitecto: el
      // contrato no lo listaba en `AdminOrderItemDTO`) y `deliveredRefund` (`null` ⇔ la línea ya tiene `refund`).
      items: (detail.items as { inventoryItemId: string }[]).map((it) => {
        const i = rows.findIndex((r) => r.orderItem?.inventoryItemId === it.inventoryItemId);
        const refund = i >= 0 ? refundDtos[i] : null;
        const dv = deliveredViews.get(it.inventoryItemId);
        const ln = lineByItem.get(it.inventoryItemId);
        return {
          ...it,
          orderItemId: dv?.orderItemId ?? null,
          // BR-12 (aditivo): `remedy: null | { outcome, folio, operatorName, at }`.
          remedy: ln ? (remedyByLine.get(ln.id) ?? null) : null,
          refund,
          deliveredRefund: refund ? null : (dv?.view ?? null),
          // §BOVEDA-COBRADA-SIN-PIEZAS (aditivo): `fulfillmentState` ∈ assigned|replaced|needs_attention|unassigned.
          fulfillmentState: lineFulfillmentState({ fulfillmentFailedAt: ln?.fulfillmentFailedAt ?? null, replacedInventoryItemId: ln?.replacedInventoryItemId ?? null, unassigned: unassignedItemIds.has(it.inventoryItemId) }),
          fulfillmentFailedAt: ln?.fulfillmentFailedAt ? ln.fulfillmentFailedAt.toISOString() : null,
          fulfillmentFailedReason: ln?.fulfillmentFailedReason ?? null,
          replacedInventoryItemId: ln?.replacedInventoryItemId ?? null,
          folio: ln?.inventoryItem.folio ?? null,
          // Aditivo (identificación de la carta a reponer): `finish` crudo, `setKey` (ptcgoCode), `imageUrl` (grande, si no la chica).
          finish: ln?.finish ?? null,
          setKey: (ln?.inventoryItem.cardId ? cardById.get(ln.inventoryItem.cardId)?.set.ptcgoCode : null) ?? null,
          // Sellado: foto de la CAJA (`sealedImageUrl` → producto vivo → ancla), misma regla de host/tamaño que el catálogo; carta: grande → chica.
          imageUrl: ln ? adminLineImageUrl(ln.inventoryItem, ln.inventoryItem.cardId ? cardById.get(ln.inventoryItem.cardId) : undefined) : null,
          // Aditivo: el front NO pinta «#número · acabado» cuando `isSealed`.
          isSealed: ln?.inventoryItem.productType === 'sealed',
          productType: ln?.inventoryItem.productType ?? null,
          replacedFolio: ln?.replacedInventoryItemId ? (replacedFolios.get(ln.replacedInventoryItemId) ?? null) : null,
        };
      }),
      shipments: shipmentRequests.map((s) => ({
        ...(mirrorShipments.get(s.id) ?? {}),
        id: s.id,
        status: s.status,
        kind: s.userId ? 'vault_withdrawal' : 'guest_direct_ship',
        requestedAt: s.requestedAt.toISOString(),
        preparedAt: s.preparedAt ? s.preparedAt.toISOString() : null,
        carrier: s.carrier,
        trackingNumber: s.trackingNumber,
      })),
      vaultPlacement: vaultPlacement
        ? { id: vaultPlacement.id, status: vaultPlacement.status, ...(vaultPlacement.status === 'cancelled' && vaultPlacement.cancelReason && PLACEMENT_CANCEL_REASONS.has(vaultPlacement.cancelReason) ? { cancelReason: vaultPlacement.cancelReason } : {}) }
        : null,
      accessoryLines,
      // 💰 v1.80.8.6 (§M4-SHIP.18.12 (7)): el registro del motivo y el estado VIVO del envío (lo usa el diálogo de M3
      // para pedir el motivo antes de enviar; quien decide es la tx1, ⛔ no este campo).
      fullRefundReview,
      shipmentShipped: shipmentRequests.some((s) => isShippedOut(s.status)),
      // v1.80.8.7 A-1: `settledAt: string | null`, SIEMPRE presente (lo emite `getOrder`; se fija aquí su presencia).
      settledAt: (detail as { settledAt?: Date | string | null }).settledAt ?? null,
      ...(manualRefunds ? { manualRefunds, manualRefundedCents: manualRows!.filter((m) => m.status === 'paid').reduce((a, m) => a + m.amountCents, 0) } : {}),
      ...(vaultPieces ? { vaultPieces } : {}),
    };
  }

  /**
   * §4-G.9b — soporte reenvía/ROTA el enlace de seguimiento de un pedido de invitado
   * (PROJECT §J: "el token también puede reenviarse desde soporte"). Emite uno nuevo (revocando
   * los previos) y lo envía SIEMPRE a `Order.guestEmail`. NO devuelve el token (el claro solo
   * viaja por correo). NO es money-out. Auditado.
   */
  @Post(':id/tracking-link')
  @HttpCode(200)
  async trackingLink(@Param('id') id: string, @CurrentUser() user: { id: string; role: Role }) {
    const order = await this.prisma.order.findUnique({ where: { id } });
    if (!order) throw BusinessException.notFound();
    if (!order.guestEmail) {
      throw BusinessException.validation('VALIDATION_ERROR', 'Order is not a guest order');
    }
    if (order.createdAt.getTime() < Date.now() - GUEST_TRACKING_MAX_AGE_DAYS * DAY_MS) {
      // Evita que el reenvío mantenga la puerta abierta para siempre; la vía es el RECLAMO.
      throw BusinessException.validation(
        'GUEST_ORDER_TOO_OLD',
        `Guest orders older than ${GUEST_TRACKING_MAX_AGE_DAYS} days cannot get a new tracking link`,
      );
    }
    const expiresAt = await this.guestMail.sendTrackingLink(order);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'order.tracking_link.reissue',
      entityType: 'Order',
      entityId: id,
      after: { orderNumber: order.orderNumber, expiresAt: expiresAt?.toISOString() },
    });
    // `sentTo` enmascarado: el operador confirma a qué buzón fue sin exponerlo en la respuesta.
    return { orderNumber: order.orderNumber, sentTo: maskEmail(order.guestEmail), expiresAt };
  }

  /**
   * v1.21.2 (T1, §M3) — DESENLACE HUMANO del inventario tras un contracargo con envío vivo.
   * `vault_operator+`, **auditado**, y **NO es money-out**: no mueve dinero, solo resuelve dónde
   * está una carta física. Es la contraparte obligatoria del congelamiento: sin este endpoint, una
   * pieza congelada por `charge.dispute.created` se queda congelada para siempre.
   *
   * `409 CONFLICT` si el desenlace no aplica al estado actual (re-expedir con la orden todavía en
   * `chargeback`, o cualquier desenlace sobre una orden ya resuelta) — eso ES la regla de
   * idempotencia: repetir un desenlace no duplica movimientos de inventario ni envíos.
   */
  @Post(':id/chargeback-inventory')
  @HttpCode(200)
  async chargebackInventory(
    @Param('id') id: string,
    @Body() dto: ChargebackInventoryDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    const res = await this.orders.resolveChargebackInventory(id, dto.outcome, new Date(), user.id);
    await this.audit.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'order.chargeback_inventory',
      entityType: 'Order',
      entityId: id,
      after: {
        outcome: dto.outcome,
        note: dto.note,
        inventoryItemIds: res.inventoryItemIds,
        ...(res.shipmentId ? { shipmentId: res.shipmentId } : {}),
      },
    });
    return res;
  }

  /**
   * A1 — Reembolso admin. POLÍTICA DEL HUMANO: VENTAS FINALES, sin reembolso voluntario. Este endpoint es
   * EXCEPCIONAL (super_admin, money-out ya autorizado y auditado).
   *
   * ⭐ v1.80 (§M3, §M4-SHIP.7): reembolsa LO QUE QUEDA (`totalCents − Σ` filas no fallidas del libro), con
   * fila `order_full` y Stripe con `amount`; la cabecera `Idempotency-Key` se acepta y ⛔ ya no se usa (la
   * idempotencia es la llave del libro). 🔒 v1.80.3: cierra el envío vivo de un directo en su tx.
   * 💰 v1.80.4/.5: en una orden `vault` DESHACE la venta al confirmar (§M4-SHIP.18). Norma y candados:
   * `OrderRefundService.requestFullRefund`.
   */
  @Post(':id/refund')
  @MoneyOut()
  async refund(
    @Param('id') id: string,
    @Body() dto: RefundDto,
    @CurrentUser() user: { id: string; role: Role },
    @Headers('idempotency-key') _idempotencyKey?: string,
  ) {
    return this.refunds.requestFullRefund(id, dto, user);
  }

  /**
   * 💰 v1.82 (§PNL.2) — reembolsar UNA carta de un pedido de envío directo YA ENTREGADO. `@MoneyOut()`: solo
   * `super_admin`; el operador recibe `403 MONEY_OUT_FORBIDDEN` AUDITADO (`MoneyOutGuard`). Cuerpo crudo: el servicio lo
   * valida (`400 {field}`) y las llaves extra se ignoran (⛔ el importe lo calcula el servidor). Res `201 { refund }`.
   */
  @Post(':id/items/:orderItemId/refund-delivered')
  @MoneyOut()
  async refundDelivered(
    @Param('id') id: string,
    @Param('orderItemId') orderItemId: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    return this.refunds.refundDelivered(id, orderItemId, body, user);
  }

  /**
   * 💰 v1.86⟨accesorios⟩ (§AC.10 (2), v1.86.2) — reembolsar UNIDADES de un renglón de accesorio (o el paquete ENTERO) de
   * un directo YA ENTREGADO. `@MoneyOut()`: solo `super_admin`; el operador recibe `403 MONEY_OUT_FORBIDDEN` auditado.
   * Cuerpo crudo `{quantity, reason, note, expectedRefundCents}`: lo valida el servicio. Res `201 { refund }`.
   */
  @Post(':id/accessory-lines/:lineId/refund-delivered')
  @MoneyOut()
  async refundAccessoryDelivered(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() body: unknown,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    return this.refunds.refundAccessoryDelivered(id, lineId, body, user);
  }

  /**
   * 💰 v1.80.8.6 (§M4-SHIP.18.12 (6)) — registrar el motivo de un reembolso total hecho tras «enviado». `@MoneyOut()`:
   * el operador recibe `403 MONEY_OUT_FORBIDDEN` AUDITADO (criterio 250). Cuerpo crudo (`unknown`): el servicio lo
   * valida entero (clave desconocida ⇒ 400; el `whitelist` global la borraría en silencio).
   */
  @Post(':id/shipped-refund-reason')
  @MoneyOut()
  @HttpCode(200)
  async shippedRefundReason(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: { id: string; role: Role }) {
    return this.refunds.recordShippedRefundReason(id, body, user);
  }

  /**
   * 🔒 v1.80.5/.6 (§M4-SHIP.18.10) — re-correr el reclamo de una compra a bóveda ya cerrada por reembolso
   * total. `super_admin`; custodia, ⛔ no dinero (sin `@MoneyOut`); auditado SIEMPRE
   * (`order.vault_reclaim_requested`).
   */
  @Post(':id/reclaim-vault')
  @Roles(Role.super_admin)
  @HttpCode(200)
  async reclaimVault(
    @Param('id') id: string,
    @Body() dto: ReclaimVaultDto,
    @CurrentUser() user: { id: string; role: Role },
  ) {
    return this.refunds.reclaimVault(id, dto, user);
  }
}
