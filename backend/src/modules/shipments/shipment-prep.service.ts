import { versionInternalLineOf } from '../../common/card-version';
/**
 * §M4-SHIP.3/.5/.6/.11 (v1.80 → v1.80.6) — «Pedidos por preparar», cubeta ENVÍO: la vista interactiva, los
 * TRES verbos (palomear, dar por preparado, deshacer preparado), las guardas de la guía/enviado, el
 * contador derivado y las proyecciones de identidad (§M4-SHIP.10).
 *
 * Puerta de cada verbo: el CANDADO DE LA FILA `ShipmentRequest` (`SELECT … FOR UPDATE`, primera sentencia de
 * la tx). Orden de candados normativo: envío → piezas (id asc.) → órdenes (id asc.) → libro.
 *
 * 💰 El importe lo calcula el SERVIDOR (`common/money.ts`); `expectedRefundCents` es la CONFIRMACIÓN de lo
 * que el operador vio (CA #16): distinto ⇒ `409 REFUND_PREVIEW_STALE`, cero escrituras.
 */
import type { OutboundAdminShipmentKind } from './label-subject';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { customerEmailOrBlank } from '../../common/customer-email';
import {
  InventoryStatus,
  MissingReason,
  NameSource,
  OrderStatus,
  PaymentRefund,
  PreparationItemStatus,
  Prisma,
  ReplacementCaseStatus,
  Role,
  ShipmentStatus,
} from '@prisma/client';
import { MISSING_REASON_VALUES, PREPARATION_ITEM_STATUS_VALUES } from '../../common/enum-values';
import { PrismaService } from '../../prisma/prisma.service';
import { BusinessException } from '../../common/business.exception';
import {
  itemMissingRefundComponents,
  ivaIsIncluded,
  orderRemainingRefundComponents,
  shipmentFeeRefundComponents,
} from '../../common/money';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { SettingsService } from '../settings/settings.service';
import { PickupService } from '../payments/spei/pickup.service';
import { OriginRef, resolveDirectOriginsBatch, resolveOriginsBatch } from '../payments/refunds/origin';
import { FullRefundService } from '../payments/refunds/full-refund.service';
import {
  NON_FAILED,
  NewRefundRow,
  PaymentRefundDTO,
  RefundActor,
  RefundLedgerService,
} from '../payments/refunds/refund-ledger.service';
import { replacementPendingTemplate } from '../payments/refunds/mail/refund-notice.templates';
import { customerDisplayName } from '../vault/customer-display-name';
import { hasLiveMissingRefund, liveMissingOfferCents, lockShipmentWithBundles, lockWithdrawalLineContext, missingRefundKey, missingRefundKeysOf, parseMissingRefundKey, setWithdrawalLineMissing, withdrawalMissingRefundPlan } from '../orders/vault-accessory-stock';
import { pieceDisplayIdentityOf } from '../../common/piece-display-identity';
import { LocationView, lastNameOf, locationViewOf, nullIfBlank, preparationCardOf, PreparationCardDTO } from './preparation-view';
import { REPLACEMENT_CASE_DUE_MS } from '../vault/replacement-case.rules';
import { countUnseenImmediate } from '../spend-alerts/spend-control';
import { OWNER_SELECT, isOwnerAccount } from '../spend-alerts/owner';
import { headingRow, mailShell, monoRow, proseRow, ruleRow, spacerRow } from '../buylist/mail-shell';
import { OUTBOUND_ONLY } from './label-subject';
import { AccessoryPrepLine, ShipAccessoryLineDTO, assertMarkFitsLine, loadAccessoryPrepLines, parseAccessoryMarkBody } from './accessory-prep';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;

/** ⭐ rev BSD-1 (BSD-1.3 punto 2): la hoja de preparación es solo de SALIDA; el tipo vive en `label-subject.ts`. */
type ShipmentKind = OutboundAdminShipmentKind;

export interface ReplacementCaseRefDTO {
  id: string;
  status: ReplacementCaseStatus;
  missingReason: MissingReason;
  openedAt: string;
  resolvedAt: string | null;
  replacement: { inventoryItemId: string; folio: string } | null;
}

export type LineAvailability =
  | { kind: 'available' }
  | { kind: 'blocked'; reason: 'piece_not_available'; pieceStatus: InventoryStatus };

export type LineRefund =
  | { kind: 'refundable'; amountCents: number }
  | { kind: 'refunded'; refund: PaymentRefundDTO }
  | { kind: 'not_refundable'; reason: 'order_not_settled' | 'legacy_convention' | 'no_origin_order' }
  | { kind: 'to_replacement' }
  | { kind: 'replacement'; case: ReplacementCaseRefDTO };

export interface ShipPreparationItemDTO {
  shipmentItemId: string;
  inventoryItemId: string;
  folio: string;
  quantity: number;
  card: PreparationCardDTO;
  currentLocation: LocationView;
  prepStatus: PreparationItemStatus;
  missingReason: MissingReason | null;
  prepMarkedBy: { userId: string; name: string | null } | null;
  availability: LineAvailability;
  refund: LineRefund;
  /** v1.116⟨ids⟩ (§IDS.5): la versión de la línea, de su `OrderItem` de origen (congelada); `null` en inglés sin liga o sin origen. */
  versionInternalLine: string | null;
}

interface Counts {
  total: number;
  pending: number;
  picked: number;
  missing: number;
  blocked: number;
}

export type ShipPreparationStateDTO =
  | ({ status: 'in_progress'; refundPreviewCents: number } & Counts)
  | ({ status: 'prepared'; preparedAt: string; preparedBy: { userId: string; name: string | null } } & Counts & {
      openReplacements: number;
    });

export interface CustomerRefDTO {
  userId: string;
  fullName: string | null;
  email: string;
}

/** La línea con todo lo que los verbos deciden (interno; la DTO es `ShipPreparationItemDTO`). */
interface PrepLine {
  dto: ShipPreparationItemDTO;
  shipmentItemId: string;
  inventoryItemId: string;
  prepStatus: PreparationItemStatus;
  missingReason: MissingReason | null;
  available: boolean;
  pieceStatus: InventoryStatus;
  refundRow: PaymentRefund | null;
  caseRow: { id: string; status: ReplacementCaseStatus } | null;
  origin: OriginRef | null;
  unitPriceCents: number | null;
  cardName: string;
  setName: string | null;
}

export interface PrepView {
  shipment: Prisma.ShipmentRequestGetPayload<{ include: { order: true } }>;
  kind: ShipmentKind;
  lines: PrepLine[];
  items: ShipPreparationItemDTO[];
  preparation: ShipPreparationStateDTO;
  openCaseIds: string[];
  /** Plan de reembolso vigente (lo que `prepared` aceptaría ahora). */
  plan: { rows: NewRefundRow[]; cents: number; closes: boolean; notRefundable: ({ shipmentItemId: string; reason: string } | { shipmentAccessoryLineId: string; reason: string })[] };
  /** 💰 v1.86⟨accesorios⟩ (§AC.9): los renglones de accesorio del envío directo (`[]` en un retiro). */
  accLines: AccessoryPrepLine[];
  accessoryLines: ShipAccessoryLineDTO[];
}

export const SHIP_PREP_INCLUDE = {
  order: { include: { user: { select: { id: true, name: true, nameSource: true, email: true } } } },
  user: { select: { id: true, name: true, nameSource: true, email: true } },
  items: {
    include: { inventoryItem: { include: { card: { include: { set: true } }, location: true } } },
  },
} satisfies Prisma.ShipmentRequestInclude;
type ShipRow = Prisma.ShipmentRequestGetPayload<{ include: typeof SHIP_PREP_INCLUDE }>;

@Injectable()
export class ShipmentPrepService {
  private readonly logger = new Logger(ShipmentPrepService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: RefundLedgerService,
    private readonly fullRefund: FullRefundService,
    private readonly settings: SettingsService,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
    // §LAK A.3: «listo para recoger» al «Preparado» de un pedido `pickup_lak` (UN correo por pedido; la red de seguridad es el job `pickup-reminder`).
    @Optional() private readonly pickup?: PickupService,
  ) {}

  // ================================================================ lecturas comunes

  kindOf(s: { orderId: string | null; order: { fulfillmentMode: string } | null }): ShipmentKind {
    if (s.orderId == null) return 'vault_withdrawal';
    if (s.order?.fulfillmentMode === 'direct_ship') return 'guest_direct_ship';
    this.logger.error(`ShipmentRequest con orderId y orden '${s.order?.fulfillmentMode ?? 'INEXISTENTE'}': corrupción.`);
    throw BusinessException.conflict('CONFLICT', 'Unsupported fulfillmentMode for shipment');
  }

  /** §M4-SHIP.3 «Disponibilidad de la carta», un cuerpo. */
  static isAvailable(kind: ShipmentKind, shipmentUserId: string | null, p: { status: string; ownerType: string; ownerUserId: string | null; ownershipStatus: string | null }): boolean {
    if (kind === 'guest_direct_ship') return p.status === 'picking' && p.ownerType === 'platform';
    return p.status === 'in_custody' && p.ownerType === 'customer' && p.ownerUserId === shipmentUserId && p.ownershipStatus === 'settled';
  }

  /**
   * §M4-SHIP.3 «Fuente del cliente» (corrige H13): `userIdComprador = ShipmentRequest.userId ?? Order.userId`.
   * Con cuenta ⇒ `customerDisplayName(User)` (`derived` ⇒ `null`) y `User.email`; invitado ⇒
   * `shipTo.recipientName` y `Order.guestEmail`, `userId` null. ⛔ Nunca cascada de una fuente a otra. Lee las
   * relaciones YA incluidas (sin consulta extra).
   */
  customerOf(s: {
    userId: string | null;
    user?: { name: string; nameSource?: NameSource | null; email?: string | null } | null;
    order: { userId: string | null; guestEmail: string | null; user?: { name: string; nameSource?: NameSource | null; email?: string | null } | null } | null;
    addressSnapshot: Prisma.JsonValue;
  }): { userId: string | null; email: string | null; lastName: string | null; fullName: string | null } {
    const buyerId = s.userId ?? s.order?.userId ?? null;
    if (buyerId) {
      const u = s.userId ? s.user : s.order?.user;
      const fullName = u ? customerDisplayName(u) : null;
      return { userId: buyerId, email: u?.email ?? null, lastName: lastNameOf(fullName), fullName };
    }
    const snap = (s.addressSnapshot ?? {}) as { recipientName?: string };
    const fullName = nullIfBlank(snap.recipientName ?? null);
    return { userId: null, email: s.order?.guestEmail ?? null, lastName: lastNameOf(fullName), fullName };
  }

  async customerRefOf(db: Db, s: { userId: string | null; order: { userId: string | null } | null }): Promise<CustomerRefDTO | null> {
    const buyerId = s.userId ?? s.order?.userId ?? null;
    if (!buyerId) return null;
    const u = await db.user.findUnique({ where: { id: buyerId }, select: { email: true, name: true, nameSource: true } });
    if (!u) return null;
    // v1.80.9 (I-STF-1): el comprador es cliente ⇒ con correo; `null` ⇒ log + `""`.
    return { userId: buyerId, fullName: customerDisplayName(u), email: customerEmailOrBlank(u.email, 'ShipmentPrep.customerRef', buyerId) };
  }

  refundDtos(rows: PaymentRefund[]): Promise<PaymentRefundDTO[]> {
    return this.ledger.toDtos(rows);
  }

  async loadRow(db: Db, shipmentId: string): Promise<ShipRow | null> {
    // PROJECTION-EXEMPT: fila INTERNA de la vista; `buildView`/`shipmentSummary` proyectan antes de responder.
    return db.shipmentRequest.findUnique({ where: { id: shipmentId }, include: SHIP_PREP_INCLUDE });
  }

  /**
   * LA VISTA: líneas con disponibilidad, marca, fila del libro, caso y origen; conteos; y el PLAN de reembolso
   * (exactamente lo que `prepared` aceptaría ahora ⇒ `refundPreviewCents`). Sin N+1: una consulta por fuente.
   */
  async buildView(db: Db, row: ShipRow): Promise<PrepView> {
    const kind = this.kindOf(row);
    const shipmentItemIds = row.items.map((i) => i.id);
    const pieceIds = row.items.map((i) => i.inventoryItemId);
    const [refundRows, cases, origins, markers] = await Promise.all([
      db.paymentRefund.findMany({ where: { shipmentItemId: { in: shipmentItemIds } } }),
      db.replacementCase.findMany({
        where: { shipmentItemId: { in: shipmentItemIds } },
        select: {
          id: true,
          status: true,
          shipmentItemId: true,
          missingReason: true,
          openedAt: true,
          resolvedAt: true,
          replacementInventoryItem: { select: { id: true, folio: true } },
        },
      }),
      kind === 'guest_direct_ship'
        ? resolveDirectOriginsBatch(db, row.orderId as string, pieceIds)
        : row.userId
          ? resolveOriginsBatch(db, row.userId, pieceIds)
          : // Fila sin dueño ni pedido (inexpresable por la API; solo por SQL/fixture): sin origen, y la cola
            // NO se cae por ella (H8: la corrupción se ve por otra vía, no tumbando el tablero entero).
            Promise.resolve(new Map<string, OriginRef | null>()),
      (async () => {
        const ids = [...new Set(row.items.map((i) => i.prepMarkedByUserId).filter((x): x is string => !!x))];
        if (ids.length === 0) return new Map<string, string | null>();
        const us = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
        return new Map(us.map((u) => [u.id, nullIfBlank(u.name)]));
      })(),
    ]);
    const refundDtos = await this.ledger.toDtos(refundRows);
    const refundByLine = new Map(refundRows.map((r, i) => [r.shipmentItemId as string, { row: r, dto: refundDtos[i] }]));
    const caseByLine = new Map(cases.map((c) => [c.shipmentItemId as string, c]));
    // v1.116⟨ids⟩ (§IDS.5): la versión CONGELADA de la línea de pedido de origen de cada pieza (una lectura por hoja).
    const originIds = [...origins.values()].flatMap((o) => (o ? [o.orderItemId] : []));
    const frozenVersion = new Map(
      (originIds.length > 0
        ? await db.orderItem.findMany({ where: { id: { in: originIds } }, select: { id: true, language: true, stampType: true, stampLabel: true, patternCode: true, patternLabel: true } })
        : []
      ).map((oi) => [oi.id, oi]),
    );
    // v1.116.4⟨ids⟩ (§IDS.5, D-IDS-T): un RETIRO sin pedido de origen toma la versión de la PIEZA — `language` + su producto
    // `stamped` (rótulo vigente; `cardProductId` no cambia tras el alta, I-7). Una lectura por hoja, solo si hace falta.
    const pieceStampIds = kind === 'vault_withdrawal'
      ? [...new Set(row.items.flatMap((si) => (!origins.get(si.inventoryItemId) && si.inventoryItem.cardProductId != null ? [si.inventoryItem.cardProductId] : [])))]
      : [];
    const pieceStamps = new Map(
      (pieceStampIds.length > 0
        ? await db.cardProduct.findMany({ where: { tcgplayerProductId: { in: pieceStampIds }, OR: [{ kind: 'stamped' }, { kind: 'variant', pattern: { not: null } }] }, select: { tcgplayerProductId: true, stampType: true, stampLabel: true, pattern: true, patternLabel: true } })
        : []
      ).map((cp) => [cp.tcgplayerProductId, cp]),
    );
    const order = row.order;
    const lines: PrepLine[] = row.items.map((si) => {
      const p = si.inventoryItem;
      const available = ShipmentPrepService.isAvailable(kind, row.userId, p);
      const rf = refundByLine.get(si.id) ?? null;
      const cs = caseByLine.get(si.id) ?? null;
      const origin = origins.get(si.inventoryItemId) ?? null;
      let refund: LineRefund;
      if (kind === 'vault_withdrawal') {
        refund = cs
          ? {
              kind: 'replacement',
              case: {
                id: cs.id,
                status: cs.status,
                missingReason: cs.missingReason,
                openedAt: cs.openedAt.toISOString(),
                resolvedAt: cs.resolvedAt ? cs.resolvedAt.toISOString() : null,
                replacement: cs.replacementInventoryItem ? { inventoryItemId: cs.replacementInventoryItem.id, folio: cs.replacementInventoryItem.folio } : null,
              },
            }
          : { kind: 'to_replacement' };
      } else if (rf) {
        refund = { kind: 'refunded', refund: rf.dto };
      } else if (!origin || !order) {
        refund = { kind: 'not_refundable', reason: 'no_origin_order' };
      } else if (!ivaIsIncluded(order.priceConvention)) {
        refund = { kind: 'not_refundable', reason: 'legacy_convention' };
      } else if (order.status !== 'settled') {
        refund = { kind: 'not_refundable', reason: 'order_not_settled' };
      } else {
        refund = { kind: 'refundable', amountCents: itemMissingRefundComponents(order, origin.unitPriceCents).amountCents };
      }
      const dto: ShipPreparationItemDTO = {
        shipmentItemId: si.id,
        inventoryItemId: si.inventoryItemId,
        folio: p.folio,
        quantity: 1,
        card: preparationCardOf(p),
        currentLocation: locationViewOf(p.location),
        prepStatus: si.prepStatus,
        missingReason: si.missingReason,
        prepMarkedBy: si.prepMarkedByUserId ? { userId: si.prepMarkedByUserId, name: markers.get(si.prepMarkedByUserId) ?? null } : null,
        availability: available ? { kind: 'available' } : { kind: 'blocked', reason: 'piece_not_available', pieceStatus: p.status },
        refund,
        versionInternalLine: (() => {
          // Con origen manda el `OrderItem` congelado (lo que se compró, D-IDS-J); retiro sin origen ⇒ la pieza (D-IDS-T).
          if (origin) {
            const fv = frozenVersion.get(origin.orderItemId);
            return fv ? versionInternalLineOf(fv) : null;
          }
          if (kind !== 'vault_withdrawal') return null;
          const st = p.cardProductId != null ? pieceStamps.get(p.cardProductId) : undefined;
          // Una fila sin columna de idioma (anterior a M-95 o doble de prueba) es inglés: sin liga ⇒ `null`, la línea de siempre.
          return versionInternalLineOf({ language: p.language ?? 'en', stampType: st?.stampType ?? null, stampLabel: st?.stampLabel ?? null, patternCode: st?.pattern ?? null, patternLabel: st?.patternLabel ?? null });
        })(),
      };
      return {
        dto,
        shipmentItemId: si.id,
        inventoryItemId: si.inventoryItemId,
        prepStatus: si.prepStatus,
        missingReason: si.missingReason,
        available,
        pieceStatus: p.status,
        refundRow: rf?.row ?? null,
        caseRow: cs ? { id: cs.id, status: cs.status } : null,
        origin,
        unitPriceCents: origin?.unitPriceCents ?? null,
        // §4.34a.2 — contexto interno de la línea (avisos/reembolso): un sellado se nombra por su
        // identidad de sellado, no por el ancla.
        cardName: pieceDisplayIdentityOf(p).name,
        setName: p.card.set?.name ?? null,
      };
    });
    // Los conteos: la DISPONIBILIDAD manda sobre la marca (§M4-SHIP.18.4, PS-63/PS-66): una línea `picked` cuya pieza
    // fue reclamada por un reembolso total cuenta `blocked` (no va a salir), ⛔ no `picked`. La marca se conserva.
    const counts: Counts = { total: lines.length, pending: 0, picked: 0, missing: 0, blocked: 0 };
    for (const l of lines) {
      if (!l.available && l.prepStatus !== 'missing') counts.blocked += 1;
      else if (l.prepStatus === 'picked') counts.picked += 1;
      else if (l.prepStatus === 'missing') counts.missing += 1;
      else counts.pending += 1;
    }
    const openCaseIds = cases.filter((c) => c.status === 'open').map((c) => c.id);
    // 💰 v1.86⟨accesorios⟩ (§AC.9): renglones de accesorio (solo envío directo; un retiro no tiene).
    const accLines =
      kind === 'guest_direct_ship' && order
        ? await loadAccessoryPrepLines(
            db as Tx,
            row.id,
            order,
            lines.map((l) => ({ shipmentItemId: l.shipmentItemId, inventoryItemId: l.inventoryItemId, prepStatus: l.prepStatus, available: l.available })),
            (rows) => this.ledger.toDtos(rows),
          )
        : [];
    const plan = await this.planOf(db, row, kind, lines, openCaseIds.length, accLines);
    const preparedBy = row.preparedByUserId
      ? { userId: row.preparedByUserId, name: (await db.user.findUnique({ where: { id: row.preparedByUserId }, select: { name: true } }))?.name ?? null }
      : null;
    const preparation: ShipPreparationStateDTO =
      row.preparedAt && preparedBy
        ? { status: 'prepared', preparedAt: row.preparedAt.toISOString(), preparedBy: { userId: preparedBy.userId, name: nullIfBlank(preparedBy.name) }, ...counts, openReplacements: openCaseIds.length }
        : { status: 'in_progress', refundPreviewCents: plan.cents, ...counts };
    return { shipment: row, kind, lines, items: lines.map((l) => l.dto), preparation, openCaseIds, plan, accLines, accessoryLines: accLines.map((a) => a.dto) };
  }

  /**
   * §M4-SHIP.5 paso 5 — EL PLAN: directo ⇒ `item_missing` por cada `missing` disponible sin fila; cierre
   * (`order_remaining`) si tras el acto ninguna línea queda `picked` y TODA `OrderItem` queda reembolsada.
   * Retiro ⇒ las faltantes abren caso (⛔ cero filas); cierre (`shipment_fee`) SOLO si ninguna línea queda
   * `picked` porque todas están `blocked` con origen no `settled` (o con caso ya cerrado) y no hay caso `open`
   * (v1.80.6, SEC-SHIP-M7).
   */
  private async planOf(db: Db, row: ShipRow, kind: ShipmentKind, lines: PrepLine[], openCases: number, accLines: AccessoryPrepLine[] = []) {
    const rows: NewRefundRow[] = [];
    const notRefundable: PrepView['plan']['notRefundable'] = [];
    const order = row.order;
    const blockedAcceptable = (l: PrepLine) =>
      !l.available && (l.refundRow !== null || l.caseRow !== null || l.origin === null || l.origin.orderStatus !== 'settled');
    if (kind === 'guest_direct_ship' && order) {
      for (const l of lines) {
        if (l.prepStatus !== 'missing' || !l.available || l.refundRow) continue;
        if (!l.origin) notRefundable.push({ shipmentItemId: l.shipmentItemId, reason: 'no_origin_order' });
        else if (!ivaIsIncluded(order.priceConvention)) notRefundable.push({ shipmentItemId: l.shipmentItemId, reason: 'legacy_convention' });
        else if (order.status !== 'settled') notRefundable.push({ shipmentItemId: l.shipmentItemId, reason: 'order_not_settled' });
        else {
          rows.push({
            idempotencyKey: `item:${l.shipmentItemId}`,
            kind: 'item_missing',
            orderId: order.id,
            orderItemId: l.origin.orderItemId,
            shipmentItemId: l.shipmentItemId,
            missingReason: l.missingReason,
            components: itemMissingRefundComponents(order, l.origin.unitPriceCents),
          });
        }
      }
      // 💰 v1.86⟨accesorios⟩ (§AC.9 plan): por cada renglón `missing` sin fila, una `item_missing` de accesorio
      // (`acc-item:<id>`) con `itemMissingRefundComponents(order, missingQty × P)` — el MISMO cuerpo que la vista.
      for (const a of accLines) {
        if (a.prepStatus !== 'missing' || a.refundRow) continue;
        if (order.status !== 'settled' || !ivaIsIncluded(order.priceConvention)) {
          notRefundable.push({ shipmentAccessoryLineId: a.id, reason: order.status !== 'settled' ? 'order_not_settled' : 'legacy_convention' });
          continue;
        }
        rows.push({
          idempotencyKey: `acc-item:${a.id}`,
          kind: 'item_missing',
          orderId: order.id,
          orderAccessoryLineId: a.orderAccessoryLineId,
          shipmentAccessoryLineId: a.id,
          accessoryQty: a.missingQty,
          missingReason: a.missingReason,
          components: itemMissingRefundComponents(order, a.missingQty * a.unitPriceCents),
        });
      }
      const nonePicked = lines.every((l) => l.prepStatus === 'missing' || blockedAcceptable(l) || (!l.available && l.prepStatus !== 'picked'));
      const anyPickedAvailable = lines.some((l) => l.prepStatus === 'picked' && l.available);
      // §AC.9 cierre: «nada sale» ⇔ ninguna carta `picked` disponible **y** ningún renglón con `quantity − missingQty > 0`.
      const noAccessoryShips = accLines.every((a) => a.prepStatus === 'missing' && a.quantity - a.missingQty <= 0);
      const closes = lines.length + accLines.length > 0 && nonePicked && !anyPickedAvailable && noAccessoryShips;
      let cents = rows.reduce((a, r) => a + r.components.amountCents, 0);
      if (closes && order.status === 'settled' && ivaIsIncluded(order.priceConvention)) {
        const existing = await db.paymentRefund.findMany({ where: { orderId: order.id, ...NON_FAILED } });
        const orderItems = await db.orderItem.findMany({ where: { orderId: order.id }, select: { id: true } });
        const coveredIds = new Set([
          ...existing.filter((r) => r.kind === 'item_missing' && r.orderItemId).map((r) => r.orderItemId as string),
          ...rows.filter((r) => r.orderItemId).map((r) => r.orderItemId as string),
        ]);
        // «Todo cubierto» ⇔ toda `OrderItem` reembolsada (como hoy) **y** todo renglón con `refundedQty = quantity` tras
        // este acto (lo ya reembolsado + lo que este plan reembolsa).
        const plannedQty = new Map(rows.filter((r) => r.orderAccessoryLineId).map((r) => [r.orderAccessoryLineId as string, r.accessoryQty ?? 0]));
        const accCovered = accLines.every((a) => a.refundedQty + (plannedQty.get(a.orderAccessoryLineId) ?? 0) >= a.quantity);
        const allCovered = orderItems.every((oi) => coveredIds.has(oi.id)) && accCovered;
        const alreadyRemaining = existing.some((r) => r.kind === 'order_remaining' || r.kind === 'order_full');
        if (allCovered && !alreadyRemaining) {
          const comp = orderRemainingRefundComponents(order, [...existing, ...rows.map((r) => r.components)]);
          if (comp.amountCents > 0) {
            rows.push({ idempotencyKey: `order-rest:${order.id}`, kind: 'order_remaining', orderId: order.id, components: comp });
            cents += comp.amountCents;
          }
        }
      }
      return { rows, cents, closes, notRefundable };
    }
    // retiro
    const anyPickedAvailable = lines.some((l) => l.prepStatus === 'picked' && l.available);
    const newCases = lines.filter((l) => l.prepStatus === 'missing' && l.available && !l.caseRow).length;
    // 💰 §BOVEDA-WA-ACC (2.6): un retiro con accesorios que SALEN no «cierra sin enviar nada» aunque ninguna carta salga.
    const accessoriesShip = await this.hasVaultAccessoriesToShip(db, row.id);
    const nothingToShip =
      lines.length > 0 &&
      !accessoriesShip &&
      !anyPickedAvailable &&
      newCases === 0 &&
      openCases === 0 &&
      lines.every((l) => blockedAcceptable(l) || (l.caseRow !== null && l.caseRow.status !== 'open'));
    let cents = 0;
    if (nothingToShip && row.totalCents > 0) {
      const existing = await db.paymentRefund.findMany({ where: { shipmentRequestId: row.id, ...NON_FAILED } });
      if (existing.length === 0) {
        const comp = shipmentFeeRefundComponents(row);
        rows.push({ idempotencyKey: `ship-fee:${row.id}`, kind: 'shipment_fee', shipmentRequestId: row.id, components: comp });
        cents = comp.amountCents;
      }
    }
    return { rows, cents, closes: nothingToShip, notRefundable };
  }

  /** §BOVEDA-WA-ACC: ¿el retiro lleva accesorios que salen (sin devolver a custodia y con unidades no faltantes)? */
  private async hasVaultAccessoriesToShip(db: Pick<Tx, 'shipmentVaultAccessoryLine'>, shipmentId: string): Promise<boolean> {
    const rows = await db.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: shipmentId, returnedAt: null }, select: { quantity: true, missingQty: true } });
    return rows.some((r) => r.quantity - r.missingQty > 0);
  }

  private async lockShipment(tx: Tx, id: string): Promise<void> {
    await tx.$queryRaw`SELECT id FROM "ShipmentRequest" WHERE id = ${id} FOR UPDATE`;
  }

  private notInPreparation(status: ShipmentStatus): BusinessException {
    return BusinessException.conflict('SHIPMENT_NOT_IN_PREPARATION', 'Shipment is not in preparation', { status });
  }

  // ================================================================ PATCH …/prep-items/:id (§M4-SHIP.5)

  async markItem(shipmentId: string, shipmentItemId: string, body: unknown, actor: RefundActor) {
    const b = (body ?? {}) as { status?: unknown; missingReason?: unknown };
    const allowed = PREPARATION_ITEM_STATUS_VALUES as string[];
    if (typeof b.status !== 'string' || !allowed.includes(b.status)) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid preparation status', { field: 'status', allowed });
    }
    const target = b.status as PreparationItemStatus;
    const reasons = MISSING_REASON_VALUES as string[];
    if (target === 'missing') {
      if (typeof b.missingReason !== 'string' || !reasons.includes(b.missingReason)) {
        throw BusinessException.badRequest('VALIDATION_ERROR', 'missingReason is required with status=missing', { field: 'missingReason', allowed: reasons });
      }
    } else if (b.missingReason !== undefined && b.missingReason !== null) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'missingReason only applies to status=missing', { field: 'missingReason' });
    }
    const targetReason = target === 'missing' ? (b.missingReason as MissingReason) : null;
    const head = await this.prisma.shipmentRequest.findUnique({ where: { id: shipmentId }, select: { id: true } });
    const line = head ? await this.prisma.shipmentItem.findUnique({ where: { id: shipmentItemId } }) : null;
    if (!head || !line || line.shipmentRequestId !== shipmentId) throw BusinessException.notFound();
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockShipment(tx, shipmentId);
        const row = await this.loadRow(tx, shipmentId);
        if (!row) throw BusinessException.notFound();
        if (row.status !== 'picking') throw this.notInPreparation(row.status);
        if (row.preparedAt) {
          throw BusinessException.conflict('PREPARATION_CLOSED', 'Preparation is closed', { preparedAt: row.preparedAt.toISOString() });
        }
        const view = await this.buildView(tx, row);
        const cur = view.lines.find((l) => l.shipmentItemId === shipmentItemId)!;
        if (cur.refundRow) {
          throw BusinessException.conflict('PREP_ITEM_REFUNDED', 'This line was already refunded', { refundId: cur.refundRow.id });
        }
        if (cur.caseRow) {
          throw BusinessException.conflict('PREP_ITEM_IN_REPLACEMENT', 'This line opened a replacement case', { caseId: cur.caseRow.id, status: cur.caseRow.status });
        }
        if (target !== 'pending' && !cur.available) {
          throw BusinessException.conflict('PREP_ITEM_BLOCKED', 'Piece is not available', { reason: 'piece_not_available', pieceStatus: cur.pieceStatus });
        }
        if (cur.prepStatus === target && cur.missingReason === targetReason) {
          return { changed: false, item: cur.dto, preparation: view.preparation };
        }
        const now = new Date();
        const data =
          target === 'pending'
            ? { prepStatus: target, prepMarkedAt: null, prepMarkedByUserId: null, missingReason: null }
            : { prepStatus: target, prepMarkedAt: now, prepMarkedByUserId: actor.id, missingReason: targetReason };
        const res = await tx.shipmentItem.updateMany({
          where: { id: shipmentItemId, prepStatus: cur.prepStatus, missingReason: cur.missingReason },
          data,
        });
        if (res.count !== 1) throw BusinessException.conflict('CONFLICT', 'Preparation mark changed concurrently');
        if (target === 'missing' || cur.prepStatus === 'missing') {
          await tx.auditLog.create({
            data: {
              actorUserId: actor.id,
              actorRole: actor.role,
              action: target === 'missing' ? 'shipment.item_missing' : 'shipment.item_missing_cleared',
              entityType: 'ShipmentRequest',
              entityId: shipmentId,
              after: { shipmentItemId, inventoryItemId: cur.inventoryItemId, folio: cur.dto.folio, missingReason: targetReason },
            },
          });
        }
        const after = await this.buildView(tx, (await this.loadRow(tx, shipmentId))!);
        return { changed: true, item: after.items.find((i) => i.shipmentItemId === shipmentItemId)!, preparation: after.preparation };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }

  // ================================================================ PATCH …/prep-accessory-lines/:lineId (§AC.9, §AC.19.5)

  /**
   * 💰 v1.86⟨accesorios⟩ — palomear / marcar faltante (con cantidad y motivo) / deshacer UN renglón de accesorio. Mismo
   * esqueleto que `prep-items` (§M4-SHIP.5): dominio ⇒ `400 {field}`; envío inexistente o línea de otro envío ⇒ `404`;
   * `$transaction` + candado de fila del envío; bajo el candado `picking`, sin `preparedAt` y sin fila `acc-item:<id>`;
   * igual a lo actual ⇒ `changed:false` (⛔ sin escribir ni bitácora); CAS sobre lo leído + bitácora
   * `shipment.accessory_line_marked` en la tx. ⛔ Cero dinero y cero existencias (el reembolso nace en `prepared`).
   */
  async markAccessoryLine(shipmentId: string, lineId: string, body: unknown, actor: RefundActor) {
    const mark = parseAccessoryMarkBody(body);
    const head = await this.prisma.shipmentRequest.findUnique({ where: { id: shipmentId }, select: { id: true } });
    const line = head
      ? await this.prisma.shipmentAccessoryLine.findUnique({ where: { id: lineId }, include: { orderAccessoryLine: { select: { kind: true } } } })
      : null;
    if (!head || !line || line.shipmentRequestId !== shipmentId) throw BusinessException.notFound();
    assertMarkFitsLine(mark, { kind: line.orderAccessoryLine.kind, quantity: line.quantity });
    const target = {
      prepStatus: mark.status,
      missingQty: mark.status === 'missing' ? (mark.missingQty as number) : 0,
      missingReason: mark.status === 'missing' ? (mark.missingReason as MissingReason) : null,
    };
    return this.prisma.$transaction(
      async (tx) => {
        await this.lockShipment(tx, shipmentId);
        const row = await this.loadRow(tx, shipmentId);
        if (!row) throw BusinessException.notFound();
        if (row.status !== 'picking') throw this.notInPreparation(row.status);
        if (row.preparedAt) {
          throw BusinessException.conflict('PREPARATION_CLOSED', 'Preparation is closed', { preparedAt: row.preparedAt.toISOString() });
        }
        const view = await this.buildView(tx, row);
        const cur = view.accLines.find((a) => a.id === lineId);
        if (!cur) throw BusinessException.notFound();
        if (cur.refundRow) {
          throw BusinessException.conflict('PREP_ITEM_REFUNDED', 'This line was already refunded', { refundId: cur.refundRow.id });
        }
        if (cur.prepStatus === target.prepStatus && cur.missingQty === target.missingQty && cur.missingReason === target.missingReason) {
          return { changed: false, line: cur.dto, preparation: view.preparation };
        }
        const now = new Date();
        const res = await tx.shipmentAccessoryLine.updateMany({
          where: { id: lineId, prepStatus: cur.prepStatus, missingQty: cur.missingQty, missingReason: cur.missingReason },
          data:
            target.prepStatus === 'pending'
              ? { prepStatus: 'pending', missingQty: 0, missingReason: null, prepMarkedAt: null, prepMarkedByUserId: null }
              : { ...target, prepMarkedAt: now, prepMarkedByUserId: actor.id },
        });
        if (res.count !== 1) throw BusinessException.conflict('CONFLICT', 'Preparation mark changed concurrently');
        await tx.auditLog.create({
          data: {
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'shipment.accessory_line_marked',
            entityType: 'ShipmentRequest',
            entityId: shipmentId,
            before: { shipmentAccessoryLineId: lineId, prepStatus: cur.prepStatus, missingQty: cur.missingQty, missingReason: cur.missingReason },
            after: { shipmentAccessoryLineId: lineId, ...target },
          },
        });
        const after = await this.buildView(tx, (await this.loadRow(tx, shipmentId))!);
        return { changed: true, line: after.accessoryLines.find((a) => a.id === lineId)!, preparation: after.preparation };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }

  // ================================================================ PATCH …/vault-accessory-lines/:lineId (§BOVEDA-WA-ACC 2.6, BWA-23)

  /**
   * Palomear «presente» / deshacer UN renglón de accesorio de un RETIRO de bóveda. Mismo esqueleto que `markAccessoryLine`:
   * dominio ⇒ `400 {field}`; línea de otro envío (o devuelta) ⇒ `404`; candado de fila del envío; `picking` y sin `preparedAt`;
   * CAS sobre lo leído; bitácora `shipment.vault_accessory_marked`. ⛔ Cero dinero y cero existencias.
   * `missing` (§2.6, dueño 2026-12-14): las unidades salen del envío y la línea queda `offered` (reembolso por `refund-missing`); el retiro sigue.
   */
  async markVaultAccessoryLine(shipmentId: string, lineId: string, body: unknown, actor: RefundActor) {
    // El contrato nombra el campo `prepStatus` y el valor `prepared`; el enum de la BD es `picked` (como las cartas): se aceptan ambos.
    const raw = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    const wire = raw.prepStatus ?? raw.status;
    const mark = parseAccessoryMarkBody({ ...raw, status: wire === 'prepared' ? 'picked' : wire });
    const head = await this.prisma.shipmentRequest.findUnique({ where: { id: shipmentId }, select: { id: true } });
    const line = head ? await this.prisma.shipmentVaultAccessoryLine.findUnique({ where: { id: lineId } }) : null;
    if (!head || !line || line.shipmentRequestId !== shipmentId || line.returnedAt !== null) throw BusinessException.notFound();
    assertMarkFitsLine(mark, { kind: 'accessory', quantity: line.quantity });
    return this.prisma.$transaction(
      async (tx) => {
        // 💰 §2.6i: orden único de candados — paquete → retiro → pedidos de origen → línea (marcar y desmarcar toman el candado del paquete).
        await lockWithdrawalLineContext(tx, shipmentId, lineId);
        const row = await this.loadRow(tx, shipmentId);
        if (!row) throw BusinessException.notFound();
        if (row.status !== 'picking') throw this.notInPreparation(row.status);
        if (row.preparedAt) {
          throw BusinessException.conflict('PREPARATION_CLOSED', 'Preparation is closed', { preparedAt: row.preparedAt.toISOString() });
        }
        const cur = await tx.shipmentVaultAccessoryLine.findUnique({ where: { id: lineId } });
        if (!cur || cur.returnedAt !== null) throw BusinessException.notFound();
        const view = await this.buildView(tx, row);
        const dto = (r: typeof cur, over: { prepStatus: PreparationItemStatus; missingQty: number; missingReason: MissingReason | null }) => ({
          id: r.id,
          accessoryId: r.accessoryId,
          quantity: r.quantity,
          prepStatus: over.prepStatus,
          missingQty: over.missingQty,
          missingReason: over.missingReason,
          refundState: over.missingQty > 0 ? (cur.refundState === 'refunded' || cur.refundState === 'closed' ? cur.refundState : 'offered') : 'none',
        });
        const targetQty = mark.status === 'missing' ? (mark.missingQty as number) : 0;
        const targetReason = mark.status === 'missing' ? (mark.missingReason as MissingReason) : null;
        if (cur.prepStatus === mark.status && cur.missingQty === targetQty && cur.missingReason === targetReason) {
          return { changed: false, line: dto(cur, { prepStatus: cur.prepStatus, missingQty: cur.missingQty, missingReason: cur.missingReason }), preparation: view.preparation };
        }
        // 💰 §2.6i (BWA-59): con alguna fila de reembolso VIVA (no `failed`) la línea no se edita (solo se libera si la fila falla).
        if (await hasLiveMissingRefund(tx, lineId)) throw BusinessException.conflict('MISSING_REFUND_LOCKED', 'This line has a missing-units refund in progress or done', { lineId });
        if (cur.refundState === 'refunded' || cur.refundState === 'closed') throw BusinessException.conflict('CONFLICT', 'The missing units of this line were already refunded');
        const now = new Date();
        const res = await tx.shipmentVaultAccessoryLine.updateMany({
          where: { id: lineId, prepStatus: cur.prepStatus, missingQty: cur.missingQty, missingReason: cur.missingReason, returnedAt: null, refundState: { notIn: ['refunded', 'closed'] } },
          data:
            mark.status === 'pending'
              ? { prepStatus: 'pending', prepMarkedAt: null, prepMarkedByUserId: null, missingQty: 0, missingReason: null, refundState: 'none' }
              : mark.status === 'missing'
                ? { prepStatus: 'missing', prepMarkedAt: now, prepMarkedByUserId: actor.id, missingQty: targetQty, missingReason: targetReason, refundState: 'offered' }
                : { prepStatus: 'picked', prepMarkedAt: now, prepMarkedByUserId: actor.id, missingQty: 0, missingReason: null, refundState: 'none', lastAttemptFailed: false },
        });
        if (res.count !== 1) throw BusinessException.conflict('CONFLICT', 'Preparation mark changed concurrently');
        // §2.6b: el faltante se reparte entre las asignaciones de la línea (de dónde salieron las unidades).
        await setWithdrawalLineMissing(tx, cur, targetQty);
        // 💰 §2.6i: `offerCents` es INFORMATIVO (se escribe UNA vez al marcar); la oferta de `refund-missing` se calcula en vivo bajo el candado.
        const offer = mark.status === 'missing' ? await liveMissingOfferCents(tx, lineId) : 0;
        await tx.shipmentVaultAccessoryLine.update({ where: { id: lineId }, data: { offerCents: offer > 0 ? offer : null } });
        await tx.auditLog.create({
          data: {
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'shipment.vault_accessory_marked',
            entityType: 'ShipmentRequest',
            entityId: shipmentId,
            before: { shipmentVaultAccessoryLineId: lineId, prepStatus: cur.prepStatus, missingQty: cur.missingQty },
            after: { shipmentVaultAccessoryLineId: lineId, prepStatus: mark.status, missingQty: targetQty, missingReason: targetReason },
          },
        });
        return { changed: true, line: dto(cur, { prepStatus: mark.status, missingQty: targetQty, missingReason: targetReason }), preparation: (await this.buildView(tx, (await this.loadRow(tx, shipmentId))!)).preparation };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
  }

  // ================================================================ POST …/vault-accessory-lines/:lineId/refund-missing (§BOVEDA-WA-ACC 2.6, BWA-26/27)

  /**
   * Reembolsar el faltante ofrecido de una línea de retiro (`@MoneyOut`, super_admin). El monto es la suma por asignación de
   * `faltantes × precio pagado` (⛔ sin envío). `expectedRefundCents` distinto ⇒ `409 REFUND_PREVIEW_STALE {refundCents}` sin
   * escribir. Idempotente: CAS `refundState offered→refunded` bajo el candado del retiro + llave `vacc-wmissing:<allocationId>:<faltantes>`;
   * el segundo clic o el reintento ⇒ `created=false` (200) con los MISMOS reembolsos; sin oferta ⇒ `409 REFUND_NOT_OFFERED`.
   */
  async refundVaultAccessoryMissing(
    shipmentId: string,
    lineId: string,
    body: unknown,
    actor: RefundActor,
  ): Promise<{ created: boolean; refunds: PaymentRefundDTO[]; missingRefund: { refundCents: number; state: string; lastAttemptFailed: boolean } }> {
    const expected = (body as { expectedRefundCents?: unknown } | null)?.expectedRefundCents;
    if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 1) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'expectedRefundCents must be an integer >= 1', { field: 'expectedRefundCents' });
    }
    const head = await this.prisma.shipmentVaultAccessoryLine.findUnique({ where: { id: lineId }, select: { shipmentRequestId: true } });
    if (!head || head.shipmentRequestId !== shipmentId) throw BusinessException.notFound();
    const existing = async (db: Tx) => db.paymentRefund.findMany({ where: { idempotencyKey: { in: await missingRefundKeysOf(db, lineId) } }, orderBy: { idempotencyKey: 'asc' } });
    const repeat = async (db: Tx) => {
      const rows = await existing(db);
      return { created: false, ids: rows.map((r) => r.id), cents: rows.filter((r) => r.status !== 'failed').reduce((n, r) => n + r.amountCents, 0) };
    };
    const out = await this.prisma.$transaction(
      async (tx) => {
        // 💰 §2.6i: orden único de candados ANTES de calcular nada que se compare: paquete (ids asc.) → retiro → pedidos de origen (id asc.) → línea.
        const { orderIds } = await lockWithdrawalLineContext(tx, shipmentId, lineId);
        const state = async () => tx.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lineId } });
        const cur = await state();
        if (cur.refundState === 'refunded') return repeat(tx);
        if (cur.refundState === 'closed') throw BusinessException.conflict('REFUND_ALREADY_COVERED', 'The full refund of the order already returned this amount');
        if (cur.refundState !== 'offered') throw BusinessException.conflict('REFUND_NOT_OFFERED', 'There is no missing-units refund offered for this line', { state: cur.refundState });
        // §2.6i: la oferta es VIVA y se calcula con los candados tomados (`L`, `Rtomado` de las filas vivas); el monto del 409 es el vigente
        // tras el candado (⛔ nunca uno previo). `offerCents` es informativo: ni se compara ni se reescribe.
        const plan = await withdrawalMissingRefundPlan(tx, lineId);
        const total = plan.reduce((n, r) => n + r.components.amountCents, 0);
        if (plan.length === 0 || expected !== total) return { stale: total } as const;
        for (const oid of orderIds) {
          const order = await tx.order.findUniqueOrThrow({ where: { id: oid }, select: { totalCents: true } });
          const sum = plan.filter((r) => r.orderId === oid).reduce((n, r) => n + r.components.amountCents, 0);
          const refunded = await this.ledger.refundedNonFailedCents(tx, oid);
          if (sum > order.totalCents - refunded) throw BusinessException.conflict('CONFLICT', 'The refund would exceed what remains of the charge', { remainingCents: order.totalCents - refunded });
        }
        const attempt = cur.refundAttempt;
        const now = new Date();
        const cas = await tx.shipmentVaultAccessoryLine.updateMany({ where: { id: lineId, refundState: 'offered', refundAttempt: attempt }, data: { refundState: 'refunded', refundedAt: now, lastAttemptFailed: false } });
        if (cas.count !== 1) return repeat(tx);
        // el contador del renglón de origen cuenta la unidad reembolsada (un `refund-delivered` posterior no la repite); un paquete no es parcial.
        for (const r of plan.filter((x) => !x.bundle)) {
          const ok = await tx.$executeRaw`
            UPDATE "OrderAccessoryLine" SET "refundedQty" = "refundedQty" + ${r.missing}::int WHERE id = ${r.orderAccessoryLineId} AND "refundedQty" + ${r.missing}::int <= quantity`;
          if (ok !== 1) throw BusinessException.conflict('ACCESSORY_REFUND_EXCEEDS', 'More units than remain refundable', { refundableQty: 0 });
        }
        const created = await this.ledger.createRows(
          tx,
          plan.map((r) => ({
            idempotencyKey: missingRefundKey(r.allocationId, r.missing, r.attempt),
            kind: 'item_delivered' as const,
            orderId: r.orderId,
            orderAccessoryLineId: r.orderAccessoryLineId,
            accessoryQty: r.missing,
            deliveredReason: 'not_arrived' as const,
            missingReason: null,
            reason: `faltante en retiro ${shipmentId}`,
            components: r.components,
            // §2.6i: unidades y residuo CONGELADOS en la fila (los lee `L`/`Rtomado` de los pagos siguientes).
            accBundleId: r.bundle ? r.orderAccessoryLineId : null,
            bundleUnits: r.bundle ? r.missing : null,
            carriesResidue: r.carriesResidue,
            // §2.6j: el reintento de una obligación tras el total nace marcado (la cadena de reintentos conserva la obligación y el residuo).
            owedAfterTotal: r.owedAfterTotal,
          })),
          actor,
          { shipmentVaultAccessoryLineId: lineId, attempt },
        );
        await tx.auditLog.create({
          data: {
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'shipment.vault_accessory_missing_refunded',
            entityType: 'ShipmentRequest',
            entityId: shipmentId,
            after: { shipmentVaultAccessoryLineId: lineId, amountCents: total, attempt, refundIds: created.map((c) => c.id) },
          },
        });
        return { created: true, ids: created.map((c) => c.id), cents: total };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    if ('stale' in out) throw BusinessException.conflict('REFUND_PREVIEW_STALE', 'The refund amount changed', { refundCents: out.stale });
    if (out.created) await this.ledger.executeAndNotify(out.ids, actor);
    // §2.6f: la respuesta lleva TODAS las filas de la línea (también las vivas de un intento anterior y las `failed`).
    const executed = await this.prisma.paymentRefund.findMany({ where: { idempotencyKey: { in: await missingRefundKeysOf(this.prisma, lineId) } }, orderBy: { idempotencyKey: 'asc' } });
    // el estado final se relee: un fallo DEFINITIVO de Stripe ya devolvió la línea a `offered` (BWA-35).
    const after = await this.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lineId }, select: { refundState: true, lastAttemptFailed: true } });
    // §2.6i (BWA-41): un fallo definitivo deja `offered` + `lastAttemptFailed=true` con la oferta VIVA (la fila fallida libera sus unidades y el residuo), nunca 0.
    const live = after.refundState === 'offered' ? await liveMissingOfferCents(this.prisma, lineId) : 0;
    const cents = after.refundState === 'offered' ? (live > 0 ? live : out.cents) : out.cents;
    return { created: out.created, refunds: await this.ledger.toDtos(executed), missingRefund: { refundCents: cents, state: after.refundState, lastAttemptFailed: after.refundState === 'offered' ? after.lastAttemptFailed : false } };
  }

  /** Momentos (horas desde el primer aviso k=0) de los avisos k=0, k=1 y k=2 de una obligación pendiente (§2.6j, BWA-66). */
  static readonly OWED_REMINDER_HOURS = [0, 24, 72] as const;

  /**
   * §2.6j (BWA-66, «solo avisa»; dueño 2026-12-14) — job horario `vault-accessory-owed-notice`. ⛔ NO crea `PaymentRefund` ni llama a Stripe: el
   * dinero sale únicamente con «Reembolsar» (`@MoneyOut`) de una persona con rol de dinero. Detecta las OBLIGACIONES pendientes (asignación con
   * fila `failed` + `owedAfterTotal`, sin fila viva/`succeeded` posterior, línea aún `offered`, pedido no en contracargo) y avisa al dueño por
   * correo: k=0 al detectar, k=1 a las 24 h y k=2 a las 72 h del k=0; luego nada. Idempotente por `OrderNotice` (`vacc-owed`, ref
   * `<asignación>:<k>`; patrón de `SpeiMailService.sendOnce`): dos corridas simultáneas ⇒ UN correo; un correo que falla libera la marca y se
   * reintenta la hora siguiente. Lecturas por lote (sin una consulta por fila). Un «Reembolsar» humano resuelve la obligación ⇒ sin más avisos.
   */
  async notifyOwedMissingRefunds(now: Date = new Date()): Promise<{ scanned: number; sent: number; failed: number }> {
    const rows = await this.prisma.paymentRefund.findMany({
      where: { status: 'failed', owedAfterTotal: true, idempotencyKey: { startsWith: 'vacc-wmissing:' }, order: { status: { not: 'chargeback' } } },
      select: { idempotencyKey: true, orderId: true },
    });
    const orderOf = new Map<string, string>();
    for (const r of rows) {
      const k = parseMissingRefundKey(r.idempotencyKey);
      if (k && r.orderId) orderOf.set(k.allocationId, r.orderId);
    }
    if (orderOf.size === 0) return { scanned: 0, sent: 0, failed: 0 };
    const allocIds = [...orderOf.keys()].sort();
    // resueltas: alguna fila viva o `succeeded` de la asignación (una consulta para todas)
    const settled = await this.prisma.paymentRefund.findMany({
      where: { status: { not: 'failed' }, OR: allocIds.map((id) => ({ idempotencyKey: { startsWith: `vacc-wmissing:${id}:` } })) },
      select: { idempotencyKey: true },
    });
    const settledAllocs = new Set(settled.map((r) => parseMissingRefundKey(r.idempotencyKey)?.allocationId ?? ''));
    const allocs = await this.prisma.shipmentVaultAccessoryAllocation.findMany({
      where: { id: { in: allocIds.filter((id) => !settledAllocs.has(id)) } },
      select: { id: true, shipmentLineId: true, shipmentLine: { select: { refundState: true, shipmentRequestId: true } } },
      orderBy: { id: 'asc' },
    });
    const pending = allocs.filter((a) => a.shipmentLine.refundState === 'offered');
    if (pending.length === 0) return { scanned: 0, sent: 0, failed: 0 };
    const notices = await this.prisma.orderNotice.findMany({
      where: { kind: 'vacc-owed', orderId: { in: [...new Set(pending.map((a) => orderOf.get(a.id) as string))] } },
      select: { ref: true, createdAt: true },
    });
    const sentAt = new Map(notices.map((n) => [n.ref, n.createdAt]));
    const due: { allocationId: string; lineId: string; shipmentId: string; orderId: string; k: number }[] = [];
    for (const a of pending) {
      const first = sentAt.get(`${a.id}:0`);
      let k = 0;
      if (first) {
        k = -1;
        for (const n of [1, 2]) {
          if (!sentAt.has(`${a.id}:${n}`) && now.getTime() - first.getTime() >= ShipmentPrepService.OWED_REMINDER_HOURS[n] * 3_600_000) {
            k = n;
            break;
          }
        }
      }
      if (k >= 0) due.push({ allocationId: a.id, lineId: a.shipmentLineId, shipmentId: a.shipmentLine.shipmentRequestId, orderId: orderOf.get(a.id) as string, k });
    }
    if (due.length === 0) return { scanned: pending.length, sent: 0, failed: 0 };
    const owner = await this.prisma.user.findFirst({ where: { isOwner: true }, select: { ...OWNER_SELECT } });
    if (!owner || !isOwnerAccount(owner) || !this.mail) {
      this.logger.warn('vault-accessory-owed-notice: no hay dueño activo con correo (o MAIL_PORT): no se avisa; se reintenta la hora siguiente.');
      return { scanned: pending.length, sent: 0, failed: due.length };
    }
    let sent = 0;
    let failed = 0;
    for (const d of due) {
      const ref = `${d.allocationId}:${d.k}`;
      try {
        await this.prisma.orderNotice.create({ data: { orderId: d.orderId, kind: 'vacc-owed', ref } });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue; // otra corrida ya lo reservó
        failed += 1;
        this.logger.error(`vault-accessory-owed-notice: no se pudo reservar el aviso (${(e as Error).name})`);
        continue;
      }
      try {
        const cents = await liveMissingOfferCents(this.prisma, d.lineId);
        const head = d.k === 0 ? 'Reembolso de faltante pendiente' : `Recordatorio ${d.k}: reembolso de faltante pendiente`;
        const lines = [
          head,
          'Un reembolso total del pedido dejó sin pagar un faltante de bóveda cuyo reembolso falló después. Nadie lo reembolsará solo: hay que presionar «Reembolsar» en el panel de faltantes.',
          `Retiro: ${d.shipmentId}`,
          `Línea: ${d.lineId}`,
          `Monto vivo a reembolsar: MX$${(cents / 100).toFixed(2)}`,
        ];
        await this.mail.send({
          to: owner.email as string,
          subject: head,
          text: lines.join('\n\n'),
          html: mailShell({
            locale: 'es',
            title: head,
            preheader: lines[1].slice(0, 90),
            blocks: [headingRow(head, 22), spacerRow(24), proseRow(lines[1]), spacerRow(16), ruleRow(), spacerRow(16), ...lines.slice(2).map((t) => monoRow(t))],
            footerWhy: 'Recibes este correo porque esta dirección es la de la cuenta del dueño de TCG HUNT. Los datos del cliente no van en el correo: están en el panel.',
          }),
        });
        sent += 1;
      } catch (e) {
        await this.prisma.orderNotice.deleteMany({ where: { orderId: d.orderId, kind: 'vacc-owed', ref } }).catch(() => undefined);
        failed += 1;
        this.logger.error(`vault-accessory-owed-notice: el correo falló para la línea ${d.lineId} (${e instanceof Error ? e.name : 'error'}); se reintenta la hora siguiente.`);
      }
    }
    return { scanned: pending.length, sent, failed };
  }

  // ================================================================ POST …/prepared (§M4-SHIP.5)

  async prepare(shipmentId: string, body: unknown, actor: RefundActor) {
    const expected = (body as { expectedRefundCents?: unknown } | null)?.expectedRefundCents;
    if (typeof expected !== 'number' || !Number.isInteger(expected) || expected < 0) {
      throw BusinessException.badRequest('VALIDATION_ERROR', 'expectedRefundCents must be an integer >= 0', { field: 'expectedRefundCents' });
    }
    const head = await this.loadRow(this.prisma, shipmentId);
    if (!head) throw BusinessException.notFound();
    this.kindOf(head);
    let limitBlocked: { capCents: number; usedCents: number; requestedCents: number } | null = null;
    let result: {
      outcome: 'prepared' | 'closed_nothing_to_ship' | 'already_prepared';
      refundIds: string[];
      caseIds: string[];
      shipmentId: string;
    };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          await lockShipmentWithBundles(tx, shipmentId); // §2.6i: paquete → retiro (puede cancelar un retiro vacío y devolver unidades)
          const row = (await this.loadRow(tx, shipmentId))!;
          if (row.status !== 'picking') throw this.notInPreparation(row.status);
          if (row.preparedAt) return { outcome: 'already_prepared' as const, refundIds: [], caseIds: [], shipmentId };
          const view = await this.buildView(tx, row);
          const { kind, lines } = view;
          // 💰 v1.86⟨accesorios⟩ (§AC.9, §AC.19.5): además, ningún renglón de accesorio `pending`. `pendingCount` son
          // cartas, como hoy; `pendingAccessoryCount` es aditivo.
          const pendingAccessoryCount = view.accLines.filter((a) => a.prepStatus === 'pending').length;
          if (view.preparation.status === 'in_progress' && (view.preparation.pending > 0 || pendingAccessoryCount > 0)) {
            throw BusinessException.conflict('PREPARATION_INCOMPLETE', 'Preparation is incomplete', { pendingCount: view.preparation.pending, pendingAccessoryCount });
          }
          // 💰 §BOVEDA-WA-ACC (2.6, BWA-23): un retiro con accesorios `pending` no se da por preparado (⛔ sin escribir nada).
          const pendingVaultAccessoryCount = await tx.shipmentVaultAccessoryLine.count({ where: { shipmentRequestId: shipmentId, returnedAt: null, prepStatus: 'pending' } });
          if (pendingVaultAccessoryCount > 0) {
            throw BusinessException.conflict('VAULT_ACCESSORY_PENDING', 'Some withdrawal accessories are not checked yet', { pendingAccessoryCount: pendingVaultAccessoryCount });
          }
          // SEC-SHIP-A1 (c): bloqueadas con origen SETTLED ⇒ violación de invariante. Una línea ya reembolsada o con
          // caso NO es «bloqueada sin desenlace»: su dinero lo resolvió su propia fila / su caso.
          const badBlocked = lines.filter((l) => !l.available && !l.refundRow && !l.caseRow && l.origin && l.origin.orderStatus === 'settled');
          if (badBlocked.length > 0) {
            this.logger.error(`prepared ${shipmentId}: líneas bloqueadas con orden de origen settled: ${badBlocked.map((l) => l.shipmentItemId).join(',')}`);
            throw BusinessException.conflict('PREPARATION_HAS_BLOCKED_LINES', 'Blocked lines with a settled origin', {
              lines: badBlocked.map((l) => ({ shipmentItemId: l.shipmentItemId, pieceStatus: l.pieceStatus, originOrderId: l.origin!.orderId })),
            });
          }
          if (view.plan.notRefundable.length > 0) {
            throw BusinessException.conflict('REFUND_NOT_AVAILABLE', 'Some lines cannot be refunded here', { lines: view.plan.notRefundable });
          }
          const planCents = view.plan.cents;
          // Tope (solo operador), bajo su puerta.
          try {
            await this.ledger.assertOperatorCap(tx, actor, planCents);
          } catch (e) {
            if (e instanceof BusinessException && e.code === 'MONEY_OUT_LIMIT_EXCEEDED') limitBlocked = e.details as typeof limitBlocked;
            throw e;
          }
          if (expected !== planCents) {
            throw BusinessException.conflict('REFUND_PREVIEW_STALE', 'The confirmed amount is stale', { refundCents: planCents });
          }
          const now = new Date();
          // Piezas (id asc.), CAS con la disponibilidad en el WHERE.
          const missingNew = lines
            .filter((l) => l.prepStatus === 'missing' && l.available && (kind === 'guest_direct_ship' ? !l.refundRow : !l.caseRow))
            .sort((a, b) => (a.inventoryItemId < b.inventoryItemId ? -1 : 1));
          const label = kind === 'guest_direct_ship' ? (row.order?.orderNumber ?? row.orderId) : `retiro ${row.id}`;
          for (const l of missingNew) {
            const to: InventoryStatus = l.missingReason === 'damaged' ? 'damaged' : 'lost';
            const where: Prisma.InventoryItemWhereInput =
              kind === 'guest_direct_ship'
                ? { id: l.inventoryItemId, status: 'picking', ownerType: 'platform' }
                : { id: l.inventoryItemId, status: 'in_custody', ownerType: 'customer', ownerUserId: row.userId, ownershipStatus: 'settled' };
            const res = await tx.inventoryItem.updateMany({ where, data: { status: to } });
            if (res.count !== 1) throw BusinessException.conflict('CONFLICT', 'A piece changed while preparing');
            await tx.inventoryMovement.create({
              data: {
                itemId: l.inventoryItemId,
                fromStatus: kind === 'guest_direct_ship' ? 'picking' : 'in_custody',
                toStatus: to,
                reason: to,
                actorUserId: actor.id,
                note:
                  kind === 'guest_direct_ship'
                    ? `${label} · no salió al preparar (${l.missingReason}) · reembolso item:${l.shipmentItemId}`
                    : `${label} · no salió al preparar (${l.missingReason}) · caso`,
              },
            });
          }
          // Órdenes de origen (id asc.) FOR UPDATE + guardas.
          if (kind === 'guest_direct_ship') {
            const [o] = await tx.$queryRaw<{ status: OrderStatus; totalCents: number }[]>`SELECT status, "totalCents" FROM "Order" WHERE id = ${row.orderId} FOR UPDATE`;
            if (o.status !== 'settled') {
              throw BusinessException.conflict('ORDER_NOT_SETTLED', 'The order is no longer settled', { orderStatus: o.status });
            }
            if (view.plan.rows.length > 0) {
              const existing = await tx.paymentRefund.aggregate({ where: { orderId: row.orderId as string, ...NON_FAILED }, _sum: { amountCents: true } });
              const sum = (existing._sum.amountCents ?? 0) + view.plan.rows.reduce((a, r) => a + r.components.amountCents, 0);
              if (sum > o.totalCents) {
                this.logger.error(`prepared ${shipmentId}: Σ reembolsos ${sum} > totalCents ${o.totalCents} (violación de invariante)`);
                throw BusinessException.conflict('REFUND_NOT_AVAILABLE', 'Refunds would exceed the charge', {
                  lines: view.plan.rows.filter((r) => r.shipmentItemId).map((r) => ({ shipmentItemId: r.shipmentItemId, reason: 'exceeds_charge' })),
                });
              }
            }
          } else {
            await this.assertWithdrawalOriginsSettled(tx, view);
            const fee = view.plan.rows.find((r) => r.kind === 'shipment_fee');
            if (fee) {
              const existing = await tx.paymentRefund.aggregate({ where: { shipmentRequestId: row.id, ...NON_FAILED }, _sum: { amountCents: true } });
              if ((existing._sum.amountCents ?? 0) + fee.components.amountCents > row.totalCents) {
                throw BusinessException.conflict('REFUND_NOT_AVAILABLE', 'Refunds would exceed the shipment charge', { lines: [{ shipmentItemId: null, reason: 'exceeds_charge' }] });
              }
            }
          }
          // Libro.
          let created: PaymentRefund[] = [];
          try {
            created = await this.ledger.createRows(tx, view.plan.rows, actor);
          } catch (e) {
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
              throw BusinessException.conflict('CONFLICT', 'A refund row already exists for this act');
            }
            throw e;
          }
          // 💰 v1.86⟨accesorios⟩ (§AC.9): `refundedQty += missingQty` de cada renglón reembolsado, por CAS
          // (`refundedQty + k ≤ quantity`). 0 filas ⇒ otro acto ya lo cubrió: se deshace todo.
          for (const r of view.plan.rows) {
            if (!r.orderAccessoryLineId) continue;
            const k = r.accessoryQty ?? 0;
            const n = await tx.$executeRaw`
              UPDATE "OrderAccessoryLine" SET "refundedQty" = "refundedQty" + ${k}::int
               WHERE id = ${r.orderAccessoryLineId} AND "refundedQty" + ${k}::int <= quantity`;
            if (n !== 1) throw BusinessException.conflict('CONFLICT', 'An accessory line was refunded concurrently');
          }
          // Casos (retiro): después de las órdenes, antes del sello.
          const caseIds: string[] = [];
          const caseAudit: { shipmentItemId: string; caseId: string; missingReason: MissingReason | null }[] = [];
          if (kind === 'vault_withdrawal') {
            for (const l of missingNew) {
              try {
                const c = await tx.replacementCase.create({
                  data: {
                    source: 'withdrawal',
                    shipmentItemId: l.shipmentItemId,
                    shipmentRequestId: row.id,
                    customerUserId: row.userId as string,
                    originalInventoryItemId: l.inventoryItemId,
                    missingReason: l.missingReason as MissingReason,
                    originOrderItemId: l.origin?.orderItemId ?? null,
                    openedAt: now,
                    openedByUserId: actor.id,
                  },
                });
                caseIds.push(c.id);
                caseAudit.push({ shipmentItemId: l.shipmentItemId, caseId: c.id, missingReason: l.missingReason });
                await tx.auditLog.create({
                  data: {
                    actorUserId: actor.id,
                    actorRole: actor.role,
                    action: 'replacement_case.opened',
                    entityType: 'ReplacementCase',
                    entityId: c.id,
                    after: {
                      source: 'withdrawal',
                      customerUserId: row.userId,
                      originalInventoryItemId: l.inventoryItemId,
                      folio: l.dto.folio,
                      missingReason: l.missingReason,
                      originOrderItemId: l.origin?.orderItemId ?? null,
                    },
                  },
                });
              } catch (e) {
                if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
                  throw BusinessException.conflict('CONFLICT', 'A replacement case already exists for this line');
                }
                throw e;
              }
            }
          }
          // Sello (CAS).
          const sealed = await tx.shipmentRequest.updateMany({
            where: { id: shipmentId, status: 'picking', preparedAt: null },
            data: { preparedAt: now, preparedByUserId: actor.id },
          });
          if (sealed.count !== 1) {
            const again = await tx.shipmentRequest.findUniqueOrThrow({ where: { id: shipmentId } });
            if (again.status !== 'picking') throw this.notInPreparation(again.status);
            throw BusinessException.conflict('CONFLICT', 'Shipment changed concurrently');
          }
          // Cierre: no sale nada ⇒ `cancelado` (el único `cancelado` que escribe un operador; no es una cancelación).
          const closes = view.plan.closes;
          if (closes) {
            await tx.shipmentRequest.updateMany({ where: { id: shipmentId, status: 'picking' }, data: { status: 'cancelado' } });
          }
          await tx.auditLog.create({
            data: {
              actorUserId: actor.id,
              actorRole: actor.role,
              action: 'shipment.prepared',
              entityType: 'ShipmentRequest',
              entityId: shipmentId,
              after: {
                picked: lines.filter((l) => l.prepStatus === 'picked').map((l) => l.inventoryItemId),
                missing: missingNew.map((l) => ({
                  shipmentItemId: l.shipmentItemId,
                  missingReason: l.missingReason,
                  refundId: created.find((r) => r.shipmentItemId === l.shipmentItemId)?.id ?? null,
                  amountCents: created.find((r) => r.shipmentItemId === l.shipmentItemId)?.amountCents ?? null,
                })),
                blocked: lines.filter((l) => !l.available).map((l) => l.inventoryItemId),
                // 💰 v1.86⟨accesorios⟩: los renglones que no salen completos (y su fila).
                accessoryMissing: view.accLines
                  .filter((a) => a.prepStatus === 'missing' && !a.refundRow)
                  .map((a) => ({
                    shipmentAccessoryLineId: a.id,
                    missingQty: a.missingQty,
                    missingReason: a.missingReason,
                    refundId: created.find((r) => r.shipmentAccessoryLineId === a.id)?.id ?? null,
                    amountCents: created.find((r) => r.shipmentAccessoryLineId === a.id)?.amountCents ?? null,
                  })),
                closed: closes,
                cases: caseAudit,
              },
            },
          });
          return { outcome: closes ? ('closed_nothing_to_ship' as const) : ('prepared' as const), refundIds: created.map((r) => r.id), caseIds, shipmentId };
        },
        { maxWait: 10_000, timeout: 30_000 },
      );
    } catch (e) {
      if (limitBlocked) {
        await this.prisma.auditLog.create({
          data: {
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'money_out.limit_blocked',
            entityType: 'ShipmentRequest',
            entityId: shipmentId,
            after: limitBlocked,
          },
        });
      }
      throw e;
    }
    // Post-commit: Stripe por fila + AV-12; AV-13 por casos. Un fallo aquí no revierte el acto.
    let refunds: PaymentRefundDTO[] = [];
    if (result.refundIds.length > 0) {
      refunds = await this.ledger.toDtos(await this.ledger.executeAndNotify(result.refundIds, actor));
    }
    if (result.caseIds.length > 0) await this.notifyReplacementPending(shipmentId, result.caseIds);
    // §LAK A.3: pedido `pickup_lak` ⇒ «listo para recoger» (best-effort, idempotente por pedido); solo si quedó preparado y NO se cerró sin salida.
    if (result.outcome === 'prepared') await this.pickup?.sendReadyForShipment(shipmentId);
    const after = await this.buildView(this.prisma, (await this.loadRow(this.prisma, shipmentId))!);
    const cases = await this.caseRefs(result.caseIds);
    return { outcome: result.outcome, shipment: this.shipmentSummary(after), preparation: after.preparation, refunds, cases };
  }

  /**
   * 🔒 SEC-SHIP-A5 (b) — en un RETIRO, las órdenes de origen de las líneas `picked` DISPONIBLES, `FOR UPDATE`
   * (id asc.): alguna no `settled`, o con fila `order_full` no fallida ⇒ `409 WITHDRAWAL_LINE_ORIGIN_REFUNDED`.
   */
  async assertWithdrawalOriginsSettled(tx: Tx, view: PrepView): Promise<void> {
    const picked = view.lines.filter((l) => l.prepStatus === 'picked' && l.available && l.origin);
    const orderIds = [...new Set(picked.map((l) => l.origin!.orderId))].sort();
    if (orderIds.length === 0) return;
    const locked = await tx.$queryRaw<{ id: string; status: OrderStatus }[]>`SELECT id, status FROM "Order" WHERE id = ANY(${orderIds}::text[]) ORDER BY id FOR UPDATE`;
    const statusById = new Map(locked.map((o) => [o.id, o.status]));
    const pendingFull = await tx.paymentRefund.findMany({
      where: { orderId: { in: orderIds }, kind: 'order_full', ...NON_FAILED },
      select: { orderId: true },
    });
    const pendingIds = new Set(pendingFull.map((r) => r.orderId as string));
    const bad = picked
      .filter((l) => statusById.get(l.origin!.orderId) !== 'settled' || pendingIds.has(l.origin!.orderId))
      .map((l) => ({
        shipmentItemId: l.shipmentItemId,
        inventoryItemId: l.inventoryItemId,
        folio: l.dto.folio,
        orderId: l.origin!.orderId,
        orderStatus: statusById.get(l.origin!.orderId) ?? l.origin!.orderStatus,
        pendingFullRefund: pendingIds.has(l.origin!.orderId),
      }));
    if (bad.length > 0) {
      throw BusinessException.conflict('WITHDRAWAL_LINE_ORIGIN_REFUNDED', 'A card of this withdrawal belongs to a purchase being refunded', { items: bad });
    }
  }

  // ================================================================ DELETE …/prepared (§M4-SHIP.5, v1.80.5)

  async unprepare(shipmentId: string, actor: RefundActor) {
    const head = await this.prisma.shipmentRequest.findUnique({ where: { id: shipmentId }, select: { id: true } });
    if (!head) throw BusinessException.notFound();
    const res = await this.prisma.$transaction(
      async (tx) => {
        await this.lockShipment(tx, shipmentId);
        const row = (await this.loadRow(tx, shipmentId))!;
        if (row.status !== 'picking') throw this.notInPreparation(row.status);
        if (!row.preparedAt) {
          const v = await this.buildView(tx, row);
          return { outcome: 'not_prepared' as const, view: v, reclaimed: [] as { orderId: string; inventoryItemIds: string[] }[] };
        }
        const before = { preparedAt: row.preparedAt.toISOString(), preparedByUserId: row.preparedByUserId };
        const cas = await tx.shipmentRequest.updateMany({
          where: { id: shipmentId, status: 'picking', preparedAt: { not: null } },
          data: { preparedAt: null, preparedByUserId: null },
        });
        if (cas.count !== 1) throw BusinessException.conflict('CONFLICT', 'Shipment changed concurrently');
        await tx.auditLog.create({
          data: { actorUserId: actor.id, actorRole: actor.role, action: 'shipment.unprepared', entityType: 'ShipmentRequest', entityId: shipmentId, before },
        });
        const reclaimed: { orderId: string; inventoryItemIds: string[] }[] = [];
        const view0 = await this.buildView(tx, row);
        if (view0.kind === 'vault_withdrawal') {
          // 🔒 A5 (a): reclamar lo que un reembolso total ya cerró, por orden (id asc.), acotado a estas piezas.
          const byOrder = new Map<string, string[]>();
          for (const l of view0.lines) {
            if (l.prepStatus !== 'picked' || !l.available || !l.origin) continue;
            byOrder.set(l.origin.orderId, [...(byOrder.get(l.origin.orderId) ?? []), l.inventoryItemId]);
          }
          for (const orderId of [...byOrder.keys()].sort()) {
            const o = await tx.order.findUnique({ where: { id: orderId }, select: { fulfillmentMode: true, fullRefundClosedAt: true } });
            if (!o || o.fulfillmentMode !== 'vault' || o.fullRefundClosedAt === null) continue;
            const pass = await this.fullRefund.onFullRefund(tx, { orderId }, 'unprepared', actor.id, { onlyItemIds: byOrder.get(orderId) });
            if (pass.reclaimedItemIds.length > 0) reclaimed.push({ orderId, inventoryItemIds: pass.reclaimedItemIds });
          }
        }
        const view = await this.buildView(tx, (await this.loadRow(tx, shipmentId))!);
        return { outcome: 'unprepared' as const, view, reclaimed };
      },
      { maxWait: 10_000, timeout: 30_000 },
    );
    return {
      outcome: res.outcome,
      shipment: this.shipmentSummary(res.view),
      preparation: res.view.preparation,
      ...(res.reclaimed.length > 0 ? { reclaimed: res.reclaimed } : {}),
    };
  }

  // ================================================================ guardas de la guía / enviado (§M4-SHIP.6)

  /**
   * Para `POST …/tracking` y `PATCH …/status {to:'guia'|'enviado'}`, bajo el candado del envío. Lanza el `409`
   * que corresponda; en `picking` exige `preparedAt` (la condición va TAMBIÉN en el `WHERE` del CAS del caller).
   */
  async assertCanAdvance(tx: Tx, shipmentId: string, to: 'guia' | 'enviado'): Promise<void> {
    const row = (await this.loadRow(tx, shipmentId))!;
    // §BOVEDA-LAK: un retiro que se RECOGE no tiene guía (cotizar/comprar/capturar guía ⇒ `409`); la entrega es «Entregado en persona».
    if (to === 'guia' && row.fulfillment === 'pickup_lak') throw BusinessException.conflict('CONFLICT', 'A pickup shipment has no label');
    const view = await this.buildView(tx, row);
    // Las guardas de DINERO van primero (§M4-SHIP.17.2 / SEC-SHIP-A5 (b)): un pedido cuya compra se está
    // devolviendo no avanza aunque le falte «preparado».
    if (view.kind === 'vault_withdrawal') {
      await this.assertWithdrawalOriginsSettled(tx, view);
    } else {
      const [o] = await tx.$queryRaw<{ status: OrderStatus }[]>`SELECT status FROM "Order" WHERE id = ${row.orderId} FOR UPDATE`;
      if (o.status !== 'settled') {
        throw BusinessException.conflict('ORDER_NOT_SETTLED', 'The order is no longer settled', { orderStatus: o.status });
      }
    }
    if (row.status === 'picking' && to === 'guia' && row.preparedAt === null) {
      throw BusinessException.conflict('SHIPMENT_NOT_PREPARED', 'Shipment is not prepared', { preparation: view.preparation });
    }
    if (view.kind === 'vault_withdrawal') {
      if (to === 'guia' && view.openCaseIds.length > 0) {
        throw BusinessException.conflict('SHIPMENT_HAS_OPEN_REPLACEMENTS', 'Withdrawal has open replacement cases', { caseIds: view.openCaseIds });
      }
      // §RETIRO-SALIDA: la pieza sale al enviarse, así que bajo el candado el PERDEDOR de un `enviado` concurrente ya ve sus líneas
      // `withdrawn` (no `available`). Si el envío YA está `enviado|entregado` esta guarda no aplica: su CAS contará 0 y recibirá el
      // 200 idempotente de §R.4.c cláusula 4 (antes las piezas seguían `in_custody` hasta `entregado` y la guarda pasaba).
      if (to === 'enviado' && row.status !== 'enviado' && row.status !== 'entregado' && !view.lines.some((l) => l.prepStatus === 'picked' && l.available) && !(await this.hasVaultAccessoriesToShip(tx, shipmentId))) {
        throw BusinessException.conflict('CONFLICT', 'Nothing to ship: every line is blocked', { reason: 'nothing_to_ship' });
      }
    }
  }

  // ================================================================ proyecciones

  private shipmentSummary(view: PrepView) {
    const s = view.shipment;
    return { id: s.id, status: s.status, kind: view.kind, preparedAt: s.preparedAt ? s.preparedAt.toISOString() : null, preparedByUserId: s.preparedByUserId };
  }

  async caseRefs(ids: string[]): Promise<ReplacementCaseRefDTO[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.replacementCase.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, missingReason: true, openedAt: true, resolvedAt: true, replacementInventoryItem: { select: { id: true, folio: true } } },
    });
    return rows.map((c) => ({
      id: c.id,
      status: c.status,
      missingReason: c.missingReason,
      openedAt: c.openedAt.toISOString(),
      resolvedAt: c.resolvedAt ? c.resolvedAt.toISOString() : null,
      replacement: c.replacementInventoryItem ? { inventoryItemId: c.replacementInventoryItem.id, folio: c.replacementInventoryItem.folio } : null,
    }));
  }

  /** `AV-13` — post-commit, best-effort; sello `ReplacementCase.customerNotifiedAt`; un correo por acto. */
  private async notifyReplacementPending(shipmentId: string, caseIds: string[]): Promise<void> {
    try {
      if (!this.mail) return;
      const now = new Date();
      const claimed = await this.prisma.replacementCase.updateMany({ where: { id: { in: caseIds }, customerNotifiedAt: null }, data: { customerNotifiedAt: now } });
      if (claimed.count === 0) return;
      const cases = await this.prisma.replacementCase.findMany({
        where: { id: { in: caseIds }, customerNotifiedAt: now },
        select: {
          customerUserId: true,
          missingReason: true,
          // §4.34a.2 — + identidad de sellado para que el aviso nombre el SealedProduct, no el ancla.
          originalInventoryItem: {
            select: {
              productType: true,
              sealedProductId: true,
              sealedProductName: true,
              sealedImageUrl: true,
              card: { select: { name: true, imageSmallUrl: true, set: { select: { name: true } } } },
            },
          },
        },
      });
      if (cases.length === 0) return;
      const user = await this.prisma.user.findUnique({ where: { id: cases[0].customerUserId }, select: { email: true, locale: true, anonymizedAt: true } });
      if (!user || user.anonymizedAt) return;
      // v1.80.9 (D-STF-2, §M6-U.8 (a) E-4): sin correo ⇒ se omite con aviso, sin error ni reintento.
      if (!user.email) {
        this.logger.warn(`AV-13 omitido para ${shipmentId}: la cuenta no tiene correo`);
        return;
      }
      await this.mail.send({
        ...replacementPendingTemplate(
          { shipmentId, cards: cases.map((c) => ({ name: pieceDisplayIdentityOf(c.originalInventoryItem).name, setName: c.originalInventoryItem.card.set?.name ?? null, reason: c.missingReason })) },
          user.locale,
        ),
        to: user.email,
      });
    } catch (e) {
      this.logger.error(`AV-13 falló para ${shipmentId}: ${(e as Error).message}`);
    }
  }

  /**
   * §M4-SHIP.11 — el contador DERIVADO. `manualRefundsPending` solo lo ve el súper-admin.
   * 💰 D2f (S-GAS-3, §19.30.8): `spendAlertsUnseenImmediate` — `null` para `vault_operator` (como `manualRefundsPending`); el
   * MISMO cuerpo que `workQueue.spendControl.unseenImmediate` (`countUnseenImmediate`, ⛔ ninguna segunda definición).
   */
  async summary(role: Role, now = new Date()) {
    const [ship, vault, oldest, stuck, toReplace, oldestCase, overdue, manual, unseenImmediate] = await Promise.all([
      this.prisma.shipmentRequest.count({ where: { ...OUTBOUND_ONLY, status: 'picking', preparedAt: null } }),
      this.prisma.vaultPlacement.count({ where: { status: 'pending' } }),
      this.prisma.shipmentRequest.findFirst({ where: { ...OUTBOUND_ONLY, status: 'picking', preparedAt: null }, orderBy: { requestedAt: 'asc' }, select: { requestedAt: true } }),
      this.ledger.stuckRefundsCount(now),
      this.prisma.replacementCase.count({ where: { status: 'open' } }),
      this.prisma.replacementCase.findFirst({ where: { status: 'open' }, orderBy: { openedAt: 'asc' }, select: { openedAt: true } }),
      this.prisma.replacementCase.count({ where: { status: 'open', openedAt: { lte: new Date(now.getTime() - REPLACEMENT_CASE_DUE_MS) } } }),
      role === 'super_admin' ? this.prisma.manualRefund.count({ where: { status: 'pending' } }) : Promise.resolve(null),
      role === 'super_admin' ? countUnseenImmediate(this.prisma) : Promise.resolve(null),
    ]);
    return {
      ship,
      vault,
      oldestRequestedAt: oldest ? oldest.requestedAt.toISOString() : null,
      stuckRefunds: stuck,
      toReplace,
      oldestOpenCaseAt: oldestCase ? oldestCase.openedAt.toISOString() : null,
      toReplaceOverdue: overdue,
      manualRefundsPending: manual,
      spendAlertsUnseenImmediate: unseenImmediate,
    };
  }
}
