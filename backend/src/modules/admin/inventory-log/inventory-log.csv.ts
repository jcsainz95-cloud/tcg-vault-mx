/**
 * §BITACORA lote 1 (API_CONTRACT_BITACORA §3) — arma el CSV a partir de lo ya leído. PURO.
 * ⛔ Lista blanca: solo las columnas de §3; nunca `note`, `before/after`, JSON ni datos de clientes.
 */
import type { MovementReason } from '@prisma/client';
import { ivaIsIncluded } from '../../../common/money';
import { CSV_BOM, csvRow, csvTextCell } from '../../marketing/export/cell-safety';
import {
  FINISH_LABEL,
  INVENTORY_STATUS_LABEL,
  LANGUAGE_LABEL,
  MOVEMENT_LABEL,
  ORDER_STATUS_LABEL,
  OWNER_LABEL,
  ROLE_LABEL,
  SEALED_CONDITION_LABEL,
  SELL_REQUEST_WHERE,
  SHIPMENT_STATUS_LABEL,
  SUPPLY_STATUS_LABEL,
} from './inventory-log.labels';
import type { InventoryLogData, LogItem, LogMovement, LogOrderLine } from './inventory-log.types';

const UNKNOWN = 'Sin registro';

const COLUMNS = [
  'Folio de la pieza', 'Carta', 'Número', 'Set', 'Acabado', 'Idioma', 'Condición', 'Dueño', 'Estado actual', 'Ubicación actual', 'Fecha de alta',
  'Cómo se dio de alta', 'Dada de alta por', 'Folio de la compra', 'Dónde está la compra', 'Pedidos', 'Envíos', 'Fecha',
  'Hora (CDMX)', 'Movimiento', 'Estado anterior', 'Estado nuevo', 'Ubicación anterior', 'Ubicación nueva', 'Quién', 'Rol',
] as const;
type Column = (typeof COLUMNS)[number];
export const INVENTORY_LOG_HEADERS: readonly string[] = COLUMNS;

const MX_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Mexico_City',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export function mxDateTime(d: Date): { date: string; time: string } {
  const p = Object.fromEntries(MX_PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
}

/** Centavos enteros ⇒ `MX$1,234.05` (sin coma flotante). */
export function formatMxn(cents: number): string {
  const abs = Math.abs(cents);
  const rest = abs % 100;
  const pesos = String((abs - rest) / 100).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${cents < 0 ? '-' : ''}MX$${pesos}.${String(rest).padStart(2, '0')}`;
}

/** «Cómo se dio de alta»: la primera regla que aplique. */
export function howCreated(
  item: Pick<LogItem, 'sourceSellRequestItemId' | 'supplyPurchaseId' | 'source'>,
  firstReason: MovementReason | undefined,
): string {
  if (item.sourceSellRequestItemId) return 'Compra a cliente (buylist)';
  if (item.supplyPurchaseId) return 'Compra a tienda aliada';
  if (firstReason === 'adjustment') return 'Encontrada en el binder';
  if (firstReason === 'settle') return 'Creada al asignar un pedido pagado sin pieza';
  if (item.source === 'photo') return 'Alta por foto';
  if (firstReason === 'alta') return 'Alta manual o por lote';
  return UNKNOWN;
}

function groupBy<T>(rows: T[], key: (r: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === null) continue;
    const list = out.get(k);
    if (list) list.push(r);
    else out.set(k, [r]);
  }
  return out;
}

const byOrder = (a: LogOrderLine, b: LogOrderLine) =>
  a.order.createdAt.getTime() - b.order.createdAt.getTime() || compareText(a.order.orderNumber ?? '', b.order.orderNumber ?? '');
const byTime = <T>(at: (r: T) => Date) => (a: T, b: T) => at(a).getTime() - at(b).getTime();
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildInventoryLogCsv(data: InventoryLogData): { body: string; rows: number } {
  const users = new Map(data.users.map((u) => [u.id, u]));
  const locations = new Map(data.locations.map((l) => [l.id, l.label]));
  /** Etiqueta del cajón de un movimiento; ⛔ nunca el id. */
  const locationOf = (id: string | null) => (id === null ? '' : (locations.get(id) ?? UNKNOWN));
  const sellLines = new Map(data.sellLines.map((l) => [l.id, l]));
  const purchases = new Map(data.purchases.map((p) => [p.id, p]));
  const movements = groupBy([...data.movements].sort(byTime((m: LogMovement) => m.createdAt)), (m) => m.itemId);
  const sold = groupBy(data.orderLines, (l) => l.inventoryItemId);
  const replaced = groupBy(data.orderLines, (l) => l.replacedInventoryItemId);
  const shipments = groupBy(
    [...data.shipmentLines].sort((a, b) => a.shipmentRequest.requestedAt.getTime() - b.shipmentRequest.requestedAt.getTime() || compareText(a.shipmentRequest.folio, b.shipmentRequest.folio)),
    (l) => l.inventoryItemId,
  );

  const actor = (id: string | null): { who: string; role: string } => {
    if (id === null) return { who: 'Sistema', role: '' };
    const u = users.get(id);
    if (!u) return { who: UNKNOWN, role: '' };
    const { role, showName } = ROLE_LABEL[u.role];
    return { who: showName ? u.name : role, role };
  };

  const orderText = (l: LogOrderLine, wasReplaced: boolean) =>
    [
      l.order.orderNumber ?? UNKNOWN,
      ORDER_STATUS_LABEL[l.order.status],
      // Fecha de PAGO (como en ventas); sin pago, la de creación, dicho.
      l.order.settledAt ? mxDateTime(l.order.settledAt).date : `creado ${mxDateTime(l.order.createdAt).date}`,
      // Lo cobrado por la pieza (ya con descuento, sin envío): ⛔ no se recalcula.
      `${formatMxn(l.unitPriceCents)}${ivaIsIncluded(l.order.priceConvention) ? '' : ' + IVA'}`,
      ...(wasReplaced ? ['sustituida'] : []),
    ].join(' · ');

  const purchaseOf = (item: LogItem): [string, string] => {
    if (item.sourceSellRequestItemId) {
      const line = sellLines.get(item.sourceSellRequestItemId);
      if (!line) return [UNKNOWN, UNKNOWN];
      const where = SELL_REQUEST_WHERE[line.sellRequest.status];
      return [line.sellRequestId, `Pestaña «${where.tab}» (${where.status})`];
    }
    if (item.supplyPurchaseId) {
      const p = purchases.get(item.supplyPurchaseId);
      if (!p) return [UNKNOWN, UNKNOWN];
      return [p.id, `Acuerdos (${SUPPLY_STATUS_LABEL[p.status]})`];
    }
    return ['', ''];
  };

  const inRange = (d: Date) => !data.range || (d >= data.range.gte && d < data.range.lt);
  const out: { at: Date; folio: string; cells: Record<Column, string> }[] = [];

  for (const item of data.items) {
    const history = movements.get(item.id) ?? [];
    const first = history[0];
    const sealed = item.productType === 'sealed';
    const [purchaseId, purchaseWhere] = purchaseOf(item);
    const base = {
      'Folio de la pieza': item.folio,
      Carta: sealed ? (item.sealedProduct?.name ?? item.sealedProductName ?? item.card.name) : item.card.name,
      Número: sealed ? '' : item.card.number,
      Set: (sealed ? item.sealedProduct?.set.name : undefined) ?? item.card.set.name,
      Acabado: sealed ? '' : FINISH_LABEL[item.finish],
      Idioma: LANGUAGE_LABEL[item.language],
      Condición: sealed
        ? item.sealedCondition
          ? SEALED_CONDITION_LABEL[item.sealedCondition]
          : UNKNOWN
        : item.productType === 'graded'
          ? [item.gradingCompany, item.gradeValue].filter(Boolean).join(' ') || UNKNOWN
          : (item.rawCondition ?? UNKNOWN),
      Dueño: OWNER_LABEL[item.ownerType],
      'Estado actual': INVENTORY_STATUS_LABEL[item.status],
      'Ubicación actual': item.location?.label ?? 'Sin ubicación',
      'Fecha de alta': Object.values(mxDateTime(item.createdAt)).join(' '),
      'Cómo se dio de alta': howCreated(item, first?.reason),
      'Dada de alta por': first ? actor(first.actorUserId).who : UNKNOWN,
      'Folio de la compra': purchaseId,
      'Dónde está la compra': purchaseWhere,
      // Vendidas y sustituidas juntas, en orden de fecha del pedido.
      Pedidos: [
        ...(sold.get(item.id) ?? []).map((l) => ({ l, wasReplaced: false })),
        ...(replaced.get(item.id) ?? []).map((l) => ({ l, wasReplaced: true })),
      ]
        .sort((a, b) => byOrder(a.l, b.l))
        .map((x) => orderText(x.l, x.wasReplaced))
        .join('; '),
      Envíos: [...new Set((shipments.get(item.id) ?? []).map((l) => `${l.shipmentRequest.folio} · ${SHIPMENT_STATUS_LABEL[l.shipmentRequest.status]}`))].join('; '),
    };
    if (history.length === 0) {
      if (!inRange(item.createdAt)) continue;
      out.push({
        at: item.createdAt,
        folio: item.folio,
        cells: { ...base, Fecha: '', 'Hora (CDMX)': '', Movimiento: 'Sin movimientos registrados', 'Estado anterior': '', 'Estado nuevo': '', 'Ubicación anterior': '', 'Ubicación nueva': '', Quién: '', Rol: '' },
      });
      continue;
    }
    for (const m of history) {
      if (!inRange(m.createdAt)) continue;
      const when = mxDateTime(m.createdAt);
      const { who, role } = actor(m.actorUserId);
      out.push({
        at: m.createdAt,
        folio: item.folio,
        cells: {
          ...base,
          Fecha: when.date,
          'Hora (CDMX)': when.time,
          Movimiento: MOVEMENT_LABEL[m.reason],
          'Estado anterior': m.fromStatus ? INVENTORY_STATUS_LABEL[m.fromStatus] : '',
          'Estado nuevo': m.toStatus ? INVENTORY_STATUS_LABEL[m.toStatus] : '',
          'Ubicación anterior': locationOf(m.fromLocationId),
          'Ubicación nueva': locationOf(m.toLocationId),
          Quién: who,
          Rol: role,
        },
      });
    }
  }

  out.sort((a, b) => a.at.getTime() - b.at.getTime() || compareText(a.folio, b.folio));
  const lines = [csvRow(COLUMNS.map(csvTextCell)), ...out.map((r) => csvRow(COLUMNS.map((c) => csvTextCell(r.cells[c]))))];
  return { body: CSV_BOM + lines.join('\r\n') + '\r\n', rows: out.length };
}
