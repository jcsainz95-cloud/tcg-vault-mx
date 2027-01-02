/**
 * order-customer-mirror.ts — §BOVEDA-WA-ACC_3 §3.2 y _4 §4.1–4.3 (regla ESPEJO panel ↔ cliente) para el PEDIDO.
 *
 * ⭐ Una sola fuente por dato: `accessoryLinesMirror` lo usan `GET /admin/orders/:id` (panel, + `deliveredRefund`) y `GET /orders/:id`
 * (cliente, sin él). ⛔ Lista blanca: `customerOrderOf` arma el cuerpo del cliente CLAVE POR CLAVE desde `ORDER_FIELD_CLASS`;
 * toda clave que no esté clasificada como `client` se excluye por defecto, y la prueba de CI (BWA-79) falla si el panel gana una
 * clave sin clasificar.
 *
 * Fuente de `missingQty` de una línea (punto (b) del encargo):
 *  · pedido directo (`direct_ship`): `ShipmentAccessoryLine.missingQty` (schema.prisma `model ShipmentAccessoryLine`), su reembolso es
 *    `ShipmentAccessoryLine.refund` (`PaymentRefund`, relación `AccessoryMissingRefund`);
 *  · pedido a bóveda: faltante de colocación `VaultPlacementAccessoryItem.missingQty` (+ su `refund`) y faltante de retiro
 *    `ShipmentVaultAccessoryAllocation.missingQty` (asignaciones con `returnedAt = null`; estado = `ShipmentVaultAccessoryLine.refundState`).
 *    Un paquete de energías expresa su faltante en unidades del PAQUETE: 1 si algún componente falta (tope `quantity`).
 */
import { Prisma } from '@prisma/client';
import { AccessoryLineReadRow, OrderAccessoryLineDTO, ACCESSORY_LINE_READ_INCLUDE, toOrderAccessoryLineDTO, AccessoryDeliveredRefundDTO } from './accessory-lines-view';
import { missingRefundKeysOf } from './vault-accessory-stock';

type Db = Prisma.TransactionClient | { orderAccessoryLine: Prisma.TransactionClient['orderAccessoryLine']; paymentRefund: Prisma.TransactionClient['paymentRefund']; shipmentVaultAccessoryAllocation: Prisma.TransactionClient['shipmentVaultAccessoryAllocation'] };

export interface AccessoryLineMirrorDTO extends Omit<OrderAccessoryLineDTO, 'deliveredRefund'> {
  missingQty: number;
  /** `refundCents` SOLO con `state='refunded'` (§2.6d: ⛔ sin monto antes). */
  missingRefund: { state: 'offered' | 'refunded' | 'closed'; lastAttemptFailed: boolean; refundCents?: number } | null;
}

interface MissingPart {
  qty: number;
  state: 'offered' | 'refunded' | 'closed';
  lastAttemptFailed: boolean;
  cents: number;
}

const refundPart = (qty: number, r: { status: string; amountCents: number } | null): MissingPart =>
  r?.status === 'succeeded'
    ? { qty, state: 'refunded', lastAttemptFailed: false, cents: r.amountCents }
    : { qty, state: 'offered', lastAttemptFailed: r?.status === 'failed', cents: 0 };

/**
 * `lineId → { missingQty, missingRefund }`; solo las líneas con faltante. Una consulta + 1 agregada por línea de retiro reembolsada.
 * `clientView` (EXCEPCIÓN `_4` §4.1): «reembolsado» solo con dinero MOVIDO (`PaymentRefund.status='succeeded'`); `requested|submitted|failed` ⇒ `offered`
 * (el cliente no lo ve). El panel llama sin él y conserva su lectura de siempre (BWA-87).
 */
export async function accessoryMissingOf(
  db: Db,
  lineIds: readonly string[],
  clientView = false,
): Promise<Map<string, { missingQty: number; missingRefund: AccessoryLineMirrorDTO['missingRefund'] }>> {
  const out = new Map<string, { missingQty: number; missingRefund: AccessoryLineMirrorDTO['missingRefund'] }>();
  if (lineIds.length === 0) return out;
  const rows = await (db as Prisma.TransactionClient).orderAccessoryLine.findMany({
    where: { id: { in: [...lineIds] } },
    select: {
      id: true,
      kind: true,
      quantity: true,
      shipmentLine: { select: { missingQty: true, refund: { select: { status: true, amountCents: true } } } },
      vaultItems: {
        select: {
          missingQty: true,
          refund: { select: { status: true, amountCents: true } },
          allocations: { where: { returnedAt: null, missingQty: { gt: 0 } }, select: { missingQty: true, shipmentLine: { select: { id: true, refundState: true, lastAttemptFailed: true } } } },
        },
      },
    },
  });
  for (const l of rows) {
    const parts: MissingPart[] = [];
    if (l.shipmentLine && l.shipmentLine.missingQty > 0) parts.push(refundPart(l.shipmentLine.missingQty, l.shipmentLine.refund));
    const seenShipLines = new Set<string>();
    const clientDone = new Map<string, boolean>();
    for (const v of l.vaultItems) {
      if (v.missingQty > 0) parts.push(refundPart(v.missingQty, v.refund));
      for (const a of v.allocations) {
        const s = a.shipmentLine;
        if (s.refundState === 'none' || s.refundState === 'offered') parts.push({ qty: a.missingQty, state: 'offered', lastAttemptFailed: s.lastAttemptFailed, cents: 0 });
        else if (s.refundState === 'closed') parts.push({ qty: a.missingQty, state: 'closed', lastAttemptFailed: false, cents: 0 });
        else {
          let cents = 0;
          if (!seenShipLines.has(s.id)) {
            seenShipLines.add(s.id); // el monto es de la línea de retiro, no de cada asignación
            if (clientView) {
              const rows = await (db as Prisma.TransactionClient).paymentRefund.findMany({
                where: { idempotencyKey: { in: await missingRefundKeysOf(db as Prisma.TransactionClient, s.id) }, status: { not: 'failed' } },
                select: { status: true, amountCents: true },
              });
              clientDone.set(s.id, rows.length > 0 && rows.every((r) => r.status === 'succeeded'));
              cents = rows.reduce((t, r) => t + r.amountCents, 0);
            } else {
              const agg = await (db as Prisma.TransactionClient).paymentRefund.aggregate({
                where: { idempotencyKey: { in: await missingRefundKeysOf(db as Prisma.TransactionClient, s.id) }, status: { not: 'failed' } },
                _sum: { amountCents: true },
              });
              cents = agg._sum.amountCents ?? 0;
            }
          }
          if (clientView && !clientDone.get(s.id)) parts.push({ qty: a.missingQty, state: 'offered', lastAttemptFailed: false, cents: 0 });
          else parts.push({ qty: a.missingQty, state: 'refunded', lastAttemptFailed: false, cents });
        }
      }
    }
    if (parts.length === 0) continue;
    const qtyRaw = parts.reduce((s, p) => s + p.qty, 0);
    const missingQty = l.kind === 'energy_bundle' && l.vaultItems.length > 0 ? Math.min(l.quantity, 1) : qtyRaw;
    const state: 'offered' | 'refunded' | 'closed' = parts.some((p) => p.state === 'offered') ? 'offered' : parts.every((p) => p.state === 'closed') ? 'closed' : 'refunded';
    const missingRefund: AccessoryLineMirrorDTO['missingRefund'] = { state, lastAttemptFailed: state === 'offered' && parts.some((p) => p.state === 'offered' && p.lastAttemptFailed) };
    if (state === 'refunded') missingRefund.refundCents = parts.reduce((s, p) => s + p.cents, 0);
    out.set(l.id, { missingQty, missingRefund });
  }
  return out;
}

/**
 * Las líneas de accesorio del pedido con su faltante: lo que ve el CLIENTE (`deliveredRefund` ausente) y, con `deliveredRefundOf`, el panel
 * (mismas líneas + `deliveredRefund`). Orden estable por `createdAt, id`.
 */
export async function accessoryLinesMirror(
  db: Db,
  orderId: string,
  extra?: { include?: Record<string, unknown>; deliveredRefundOf?: (l: AccessoryLineReadRow & { shipmentLine?: { shipmentRequest: { status: string } } | null; kind: 'accessory' | 'energy_bundle'; deckOrderItemIds: string[] }) => Promise<AccessoryDeliveredRefundDTO> },
): Promise<(AccessoryLineMirrorDTO & { deliveredRefund?: AccessoryDeliveredRefundDTO })[]> {
  const lines = await (db as Prisma.TransactionClient).orderAccessoryLine.findMany({
    where: { orderId },
    include: { ...ACCESSORY_LINE_READ_INCLUDE, ...(extra?.include ?? {}) } as typeof ACCESSORY_LINE_READ_INCLUDE,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const missing = await accessoryMissingOf(db, lines.map((l) => l.id));
  const out: (AccessoryLineMirrorDTO & { deliveredRefund?: AccessoryDeliveredRefundDTO })[] = [];
  for (const l of lines) {
    const dr = extra?.deliveredRefundOf ? await extra.deliveredRefundOf(l as never) : undefined;
    const m = missing.get(l.id);
    out.push({ ...toOrderAccessoryLineDTO(l, dr), missingQty: m?.missingQty ?? 0, missingRefund: m?.missingRefund ?? null });
  }
  return out;
}

/** Σ `quantity` de las líneas por pedido, UNA consulta agregada para N pedidos (⛔ N+1). Un paquete cuenta por su `quantity`. */
export async function accessoryUnitsByOrder(db: Pick<Prisma.TransactionClient, 'orderAccessoryLine'>, orderIds: readonly string[]): Promise<Map<string, number>> {
  if (orderIds.length === 0) return new Map();
  const g = await db.orderAccessoryLine.groupBy({ by: ['orderId'], where: { orderId: { in: [...orderIds] } }, _sum: { quantity: true } });
  return new Map(g.map((r) => [r.orderId, r._sum.quantity ?? 0]));
}

// ================================================================ lista blanca (BWA-78/79)

/**
 * `client` = viaja al cliente · `excluded` = nunca (costo, margen, notas, ubicación, folio, actor, PII ajena, banderas de revisión) ·
 */
export type OrderFieldClass = 'client' | 'excluded';

/** Claves de primer nivel de `GET /admin/orders/:id` (`AdminOrderDetailDTO`) y su destino (tabla de `_4` §4.2). Default = excluido. */
export const ORDER_FIELD_CLASS: Record<string, OrderFieldClass> = {
  id: 'client',
  orderNumber: 'client',
  createdAt: 'client',
  settledAt: 'client',
  reservedUntil: 'client',
  status: 'client', // LEGADO: `ResumePaymentAction` (front) lo lee para `pending`; §4.2 pide excluirlo ⇒ decisión de arquitecto/front (docs/STATUS.md)
  fulfillmentMode: 'client',
  fulfillment: 'client',
  pickup: 'client',
  shipment: 'client', // ya con su `shipTo` acotado (sin calle ni teléfono)
  shippingAddressSnapshot: 'excluded',
  breakdown: 'client',
  discount: 'client',
  feeConvention: 'client', // §D9: lo usa el front hoy; ⛔ `stripeFeeCents` no sale
  shippingFeeCents: 'client',
  storeCredit: 'client', // §CREDITO-TIENDA §6: cómo pagó (crédito / tarjeta)
  refundTotals: 'excluded', // §CREDITO-TIENDA §6: solo panel (agregado de lo devuelto; el cliente lee `refunds[]`)
  refundPreview: 'excluded', // §CREDITO-TIENDA §6: solo panel (lo que devolvería «Reembolsar»)
  paymentMethod: 'client',
  payment: 'client',
  speiReceivedCents: 'client',
  paymentExpiresAt: 'client',
  paymentMethodBrand: 'client',
  paymentMethodLast4: 'client',
  stripePaymentIntentId: 'excluded', // §4.2: se retira (interno; el front no lo usa)
  publicStatus: 'client',
  cfdiStatus: 'client',
  invoiceRequested: 'client',
  items: 'client',
  accessoryLines: 'client',
  refundedCents: 'client',
  refunds: 'client',
  manualRefunds: 'client',
  manualRefundedCents: 'client',
  shipments: 'client',
  vaultPlacement: 'excluded', // el cliente recibe `vaultStatus {status}` (⛔ id)
  vaultStatus: 'client',
  vaultPieces: 'client',
  refundReviewPending: 'excluded',
  fullRefundReview: 'excluded',
  fullRefundClosedAt: 'excluded',
  fullRefundAfterShipment: 'excluded',
  chargebackNeedsManual: 'excluded',
  disputeOutcome: 'excluded',
  shipmentShipped: 'excluded',
  failureReason: 'excluded',
  failureDetail: 'excluded',
  failedAt: 'excluded',
  recoveryEmailSentAt: 'excluded',
  userId: 'excluded',
  guestEmail: 'excluded',
  claimedAt: 'excluded',
  isGuestOrder: 'excluded',
  customer: 'excluded',
};

/** Claves de `items[]` del panel y su destino. */
export const ORDER_ITEM_FIELD_CLASS: Record<string, OrderFieldClass> = {
  inventoryItemId: 'client',
  card: 'client',
  unitPriceCents: 'client',
  version: 'client',
  finishLabel: 'client',
  refund: 'client',
  replacement: 'excluded', // EXCEPCIÓN `_4` §4.1: reemplazo invisible
  refundedCents: 'client', // solo con reembolso `succeeded` (lo pone `withMirror`)
  unitDiscountCents: 'client',
  unitPriceBeforeDiscountCents: 'client',
  fulfillmentState: 'excluded', // el cliente recibe `lineStatus`
  lineStatus: 'client',
  replacedCard: 'excluded', // EXCEPCIÓN `_4` §4.1
  orderItemId: 'excluded',
  deliveredRefund: 'excluded',
  remedy: 'excluded',
  folio: 'excluded',
  replacedFolio: 'excluded',
  replacedInventoryItemId: 'excluded',
  fulfillmentFailedAt: 'excluded',
  fulfillmentFailedReason: 'excluded',
  finish: 'excluded',
  setKey: 'excluded',
  imageUrl: 'excluded',
  isSealed: 'excluded',
  productType: 'excluded',
};

/** Claves de `accessoryLines[]` del panel y su destino (`deliveredRefund` es control de dinero del panel). */
export const ORDER_ACCESSORY_LINE_FIELD_CLASS: Record<string, OrderFieldClass> = {
  id: 'client',
  kind: 'client',
  name: 'client',
  photo: 'client',
  quantity: 'client',
  unitPriceCents: 'client',
  lineTotalCents: 'client',
  refundedQty: 'client',
  deckName: 'client',
  components: 'client',
  unitDiscountCents: 'client',
  unitPriceBeforeDiscountCents: 'client',
  lineTotalBeforeDiscountCents: 'client',
  missingQty: 'excluded', // EXCEPCIÓN `_4` §4.1: el faltante en curso es invisible
  missingRefund: 'excluded', // ídem (el `refundCents` solo sale como `refund {succeeded}`)
  refund: 'client', // `{state:'succeeded', refundCents}` | null (lo pone `withMirror`)
  deliveredRefund: 'excluded',
};

const pickClient = <T extends Record<string, unknown>>(o: T, cls: Record<string, OrderFieldClass>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([k]) => cls[k] === 'client'));

const allClient = (...keys: string[]): Record<string, OrderFieldClass> => Object.fromEntries(keys.map((k) => [k, 'client' as const]));

/**
 * ⭐ BWA-79 (anidado): clasificación de las claves de CADA nivel con forma conocida. La clave de este mapa es la RUTA del objeto
 * (`$` = raíz; `items[]` = cada línea; `items[].refund`…). Una subclave que no esté aquí ⇒ `unclassifiedOrderKeys` la lista (CI rojo) y
 * `customerOrderOf` la descarta (default = excluido). Un objeto sin entrada aquí es una hoja opaca (p. ej. `breakdown`, `card`).
 */
export const ORDER_CLASS_BY_PATH: Record<string, Record<string, OrderFieldClass>> = {
  $: ORDER_FIELD_CLASS,
  'items[]': ORDER_ITEM_FIELD_CLASS,
  'accessoryLines[]': ORDER_ACCESSORY_LINE_FIELD_CLASS,
  shipment: { ...allClient('id', 'status', 'carrier', 'trackingNumber', 'requestedAt', 'pickingAt', 'shippedAt', 'deliveredAt', 'shipTo', 'trackingUrl', 'timeline'), missingCount: 'excluded' }, // ⛔ EXCEPCIÓN `_4` §4.1
  'shipment.shipTo': allClient('recipientName', 'city', 'state', 'postalCode'),
  'shipment.timeline[]': allClient('kind', 'at', 'branchName'),
  'shipments[]': { ...allClient('id', 'status', 'kind', 'requestedAt', 'carrier', 'trackingNumber', 'trackingUrl', 'cancelReason', 'cancelLabel'), missingCount: 'excluded', preparedAt: 'excluded' },
  // Solo con `succeeded`. EXCEPCIÓN `_4` §4.1: de un faltante de preparación solo `amountCents/refundedAt` (⛔ `kind`/`reason` dirían «faltante»,
  // y `clientRefundOf` ya no los emite); un reembolso POSTERIOR a la entrega (`item_delivered`) no es faltante y conserva `kind`/`reason`.
  'items[].refund': {
    ...allClient('amountCents', 'refundedAt', 'kind', 'reason'),
    // §CREDITO-TIENDA: lo trae el DTO del panel; el cliente lee el reparto en `refunds[]`.
    creditCents: 'excluded',
    cardCents: 'excluded',
    id: 'excluded', status: 'excluded', requestedAt: 'excluded', requestedBy: 'excluded', submittedAt: 'excluded', succeededAt: 'excluded', failedAt: 'excluded', failureCode: 'excluded', missingReason: 'excluded', deliveredReason: 'excluded',
  },
  'items[].replacement': { status: 'excluded', reason: 'excluded', refund: 'excluded' },
  'items[].replacement.refund': { amountCents: 'excluded', byTransferCents: 'excluded', transferStatus: 'excluded' },
  storeCredit: allClient('appliedCents', 'cardCents'),
  payment: allClient('kind', 'clabe', 'bankName', 'reference', 'amountCents', 'amountRemainingCents', 'expiresAt', 'hostedInstructionsUrl'),
  pickup: allClient('address', 'whatsappUrl'),
  vaultStatus: allClient('status', 'label', 'cancelReason'),
  'vaultPieces[]': {
    ...allClient('inventoryItemId', 'cardName', 'physical', 'withdrawal'),
    orderItemId: 'excluded',
    folio: 'excluded',
    state: 'excluded', // el cliente recibe `physical.state`
    pendingConfirmation: 'excluded',
  },
  'vaultPieces[].physical': allClient('state'),
  'vaultPieces[].withdrawal': allClient('id', 'status', 'statusLabel', 'cancelReason', 'cancelLabel'),
};

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** Ruta del hijo `key` de un objeto en `path`; un arreglo de objetos añade `[]`. */
const childPath = (path: string, key: string, value: unknown): string => `${path === '$' ? '' : `${path}.`}${key}${Array.isArray(value) ? '[]' : ''}`;

/** Cada objeto con forma conocida del detalle, con su ruta (los arreglos se recorren elemento a elemento). */
function* classifiedNodes(node: Record<string, unknown>, path: string): Generator<{ path: string; node: Record<string, unknown> }> {
  yield { path, node };
  for (const [k, v] of Object.entries(node)) {
    const cp = childPath(path, k, v);
    if (!(cp in ORDER_CLASS_BY_PATH)) continue;
    if (Array.isArray(v)) for (const e of v) if (isObj(e)) yield* classifiedNodes(e, cp);
    if (isObj(v)) yield* classifiedNodes(v, cp);
  }
}

/** Claves (con su ruta, p. ej. `items[].refund.requestedByUserId`) que ningún mapa clasifica. Vacío ⇒ todo clasificado (BWA-79). */
export function unclassifiedOrderKeys(detail: Record<string, unknown>): string[] {
  const out = new Set<string>();
  for (const { path, node } of classifiedNodes(detail, '$')) {
    for (const k of Object.keys(node)) if (!(k in ORDER_CLASS_BY_PATH[path])) out.add(path === '$' ? k : `${path}.${k}`);
  }
  return [...out].sort();
}

function projectClient(node: Record<string, unknown>, path: string): Record<string, unknown> {
  const out = pickClient(node, ORDER_CLASS_BY_PATH[path]);
  for (const [k, v] of Object.entries(out)) {
    const cp = childPath(path, k, v);
    if (!(cp in ORDER_CLASS_BY_PATH)) continue;
    if (Array.isArray(v)) out[k] = v.map((e) => (isObj(e) ? projectClient(e, cp) : e));
    else if (isObj(v)) out[k] = projectClient(v, cp);
  }
  return out;
}

/** Cuerpo de `GET /orders/:id`: lista blanca campo por campo y NIVEL por nivel; toda clave sin clasificar o `excluded` se descarta. */
export function customerOrderOf<T extends Record<string, unknown>>(detail: T): Record<string, unknown> {
  return projectClient(detail, '$');
}
