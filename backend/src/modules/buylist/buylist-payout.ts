/**
 * §BUYLIST-FLUJO F1 (docs/API_CONTRACT_BUYLIST_FLUJO.md §1-§2) — funciones PURAS del neto a transferir y del reloj de estado.
 *
 * `computePayoutNetCents` es la UNICA fuente del neto: la leen el DTO de admin (`payout`) y `paySpei` (lo que sella en
 * `payoutNetCents`). Dos copias de la resta serian el defecto que este modulo ya pago caro (criterio 207).
 * Centavos enteros MXN; `net = max(0, bruto - envio)`; envio = `offerShippingFeeCents ?? 0` (filas pre-M-46: 0, D25);
 * bruto = `brutoConsumado` (approved ?? offerGross ?? quoted ?? 0).
 */
import type { BuyDecision, SellItemRevisionState, SellItemStatus, SellRequestStatus } from '@prisma/client';
import { brutoConsumado } from '../../common/buylist-aml';
import { isCountingLine, isTerminalSellRequestStatus } from '../../common/sell-request-states';
import { isReturnedStillCounted, revisionCutoff } from './buylist-flujo-dto';

export interface PayoutMoneyRow {
  approvedTotalCents: number | null;
  offerGrossCents: number | null;
  quotedTotalCents: number | null;
  offerShippingFeeCents: number | null;
}

export interface PayoutAmounts {
  grossCents: number;
  shippingFeeCents: number;
  netCents: number;
}

export function computePayoutNetCents(r: {
  approvedTotalCents?: number | null;
  offerGrossCents?: number | null;
  quotedTotalCents?: number | null;
  offerShippingFeeCents?: number | null;
}): PayoutAmounts {
  const grossCents = brutoConsumado({
    approvedTotalCents: r.approvedTotalCents ?? null,
    offerGrossCents: r.offerGrossCents ?? null,
    quotedTotalCents: r.quotedTotalCents ?? null,
  });
  const shippingFeeCents = r.offerShippingFeeCents ?? 0;
  return { grossCents, shippingFeeCents, netCents: Math.max(0, grossCents - shippingFeeCents) };
}

export interface PayoutDTO extends PayoutAmounts {
  isFinal: boolean;
  clabeOnFile: boolean;
}

/**
 * `AdminBuylistDTO.payout`: proyeccion en `verificacion`/`aprobada`; en `pagada` lo SELLADO (`payoutNetCents`); resto `null`.
 * `clabeOnFile` es un booleano (nunca la CLABE).
 */
export function payoutDTOOf(
  r: PayoutMoneyRow & {
    status: string;
    payoutNetCents?: number | null;
    payoutMethod?: string | null;
    payoutCreditGrossCents?: number | null;
    payoutCreditNetCents?: number | null;
  },
  o: { lines: readonly ProjectionLine[]; clabeOnFile: boolean },
): PayoutDTO | null {
  if (r.status === 'verificacion' || r.status === 'aprobada') {
    // §3.1: la MISMA proyeccion que la vista previa y `netIfAcceptedCents` (rechazadas fuera, sin decidir al pactado, bajas a su propuesta).
    return { ...projectPayoutNetCents({ lines: o.lines, offerShippingFeeCents: r.offerShippingFeeCents, legacy: r }), clabeOnFile: o.clabeOnFile };
  }
  if (r.status === 'pagada') {
    const base = computePayoutNetCents(r);
    // §CREDITO-TIENDA §3: pagada en crédito, `payoutNetCents = 0` (no salió efectivo) ⇒ se muestra lo ABONADO.
    if (r.payoutMethod === 'store_credit' && r.payoutCreditNetCents != null) {
      return {
        grossCents: r.payoutCreditGrossCents ?? 0,
        shippingFeeCents: base.shippingFeeCents,
        netCents: r.payoutCreditNetCents,
        isFinal: true,
        clabeOnFile: o.clabeOnFile,
      };
    }
    return { ...base, netCents: r.payoutNetCents ?? base.netCents, isFinal: true, clabeOnFile: o.clabeOnFile };
  }
  return null;
}

const DAY_MS = 86_400_000;
/** Abandono de la solicitud recibida: `receivedAt` + 30 d (politica existente, `buylist-reject.constants`). */
const REQUEST_ABANDON_DAYS = 30;

export interface StatusClockRow {
  status: string;
  createdAt: Date;
  offerSentAt?: Date | null;
  acceptedAt?: Date | null;
  shipmentConfirmedAt?: Date | null;
  receivedAt?: Date | null;
  verifiedAt?: Date | null;
  approvedAt?: Date | null;
  offerAcceptDeadlineAt?: Date | null;
  shipDeadlineAt?: Date | null;
  guideDueAt?: Date | null;
  paidAt?: Date | null;
  closedAt?: Date | null;
}

/**
 * `statusClock` (§1): `since` = marca que ya existe; `dueAt` = plazo existente del estado (sin umbrales nuevos);
 * `overdue = dueAt != null && now > dueAt`; `waitingDays` = dias naturales enteros (>= 0).
 */
export function statusClockOf(r: StatusClockRow, now: Date) {
  const since =
    (r.status === 'ofertada' && r.offerSentAt) ||
    (r.status === 'aceptada' && r.acceptedAt) ||
    (r.status === 'en_transito' && r.shipmentConfirmedAt) ||
    (r.status === 'recibida' && r.receivedAt) ||
    (r.status === 'verificacion' && r.verifiedAt) ||
    (r.status === 'aprobada' && r.approvedAt) ||
    (r.status === 'pagada' && r.paidAt) ||
    (['rechazada', 'abandonada', 'expirada'].includes(r.status) && r.closedAt) ||
    (r.createdAt ?? now);
  let dueAt: Date | null = null;
  switch (r.status) {
    case 'ofertada':
      dueAt = r.offerAcceptDeadlineAt ?? null;
      break;
    case 'aceptada':
      dueAt = r.shipDeadlineAt ?? r.guideDueAt ?? null;
      break;
    case 'recibida':
    case 'verificacion':
    case 'aprobada':
      dueAt = r.receivedAt ? new Date(r.receivedAt.getTime() + REQUEST_ABANDON_DAYS * DAY_MS) : null;
      break;
    default:
      dueAt = null;
  }
  const waitingDays = Math.max(0, Math.floor((now.getTime() - since.getTime()) / DAY_MS));
  return {
    since: since.toISOString(),
    waitingDays,
    dueAt: dueAt ? dueAt.toISOString() : null,
    overdue: dueAt != null && now.getTime() > dueAt.getTime(),
  };
}

/** Linea de la solicitud tal como la lee la proyeccion del neto (§3.1). */
export interface ProjectionLine {
  id: string;
  offerDecision?: string | null;
  itemStatus: string;
  offeredPriceCents?: number | null;
  approvedPriceCents?: number | null;
  revisionState?: string | null;
  revisedPriceCents?: number | null;
  rejectionCode?: string | null;
}

/**
 * §BUYLIST-FLUJO §3.2 — INVARIANTE `revisionState='pending' ⇔ itemStatus='ajustada'`: una baja pendiente es SOLO la que cumple las dos.
 * Un `pending` huerfano (linea ya aprobada/rechazada por otra via) no cuenta como baja viva en ningun lector.
 */
export function hasLivePendingRevision(i: { itemStatus: string; revisionState?: string | null }): boolean {
  return i.revisionState === 'pending' && i.itemStatus === 'ajustada';
}

const VERDICT_ITEM_STATUSES = ['aprobada', 'rechazada', 'convertida_inventario', 'pagada'];

export interface ProjectedPayout extends PayoutAmounts {
  isFinal: boolean;
}

/**
 * §BUYLIST-FLUJO §3.1 — **UNA sola funcion** del neto proyectado: vista previa de `revise-price`, `revision.netIfAcceptedCents`
 * (derivado al leer, no guardado) y `payout` en revision/aprobada. ⛔ ninguna otra suma de lineas.
 * Por linea `buy`: rechazada / `skip` ⇒ fuera (la causa de rechazo NO decide, §NO-LLEGO-APROBADA); aceptada (`aprobada`/`convertida`/`pagada`) ⇒ `approvedPriceCents`;
 * baja viva (`pending ∧ ajustada`) ⇒ `revisedPriceCents`; sin decidir ⇒ `offeredPriceCents` (pactado). `net = max(0, bruto − envio)`.
 * `override` (solo vista previa): esa linea al precio tecleado. `isFinal` ⇔ ninguna linea (las OTRAS, en vista previa) sin decidir
 * ni con baja viva. Solicitud sin ninguna linea `buy` (pre-ciclo): cae a `computePayoutNetCents(legacy)` y `isFinal=true`.
 */
export function projectPayoutNetCents(
  r: { lines: readonly ProjectionLine[]; offerShippingFeeCents?: number | null; legacy?: PayoutMoneyRow | Parameters<typeof computePayoutNetCents>[0] },
  override?: { itemId: string; priceCents: number },
): ProjectedPayout {
  const buys = r.lines.filter((l) => l.offerDecision === 'buy');
  if (buys.length === 0 && !override) {
    return { ...computePayoutNetCents({ ...(r.legacy ?? {}), offerShippingFeeCents: r.offerShippingFeeCents ?? null }), isFinal: true };
  }
  let gross = 0;
  let isFinal = true;
  for (const l of buys) {
    if (override && l.id === override.itemId) {
      gross += override.priceCents;
      continue;
    }
    if (l.itemStatus === 'rechazada') continue;
    if (VERDICT_ITEM_STATUSES.includes(l.itemStatus)) {
      gross += l.approvedPriceCents ?? l.offeredPriceCents ?? 0;
    } else if (hasLivePendingRevision(l)) {
      gross += l.revisedPriceCents ?? l.offeredPriceCents ?? 0;
      isFinal = false;
    } else {
      gross += l.offeredPriceCents ?? 0;
      isFinal = false;
    }
  }
  if (override && !buys.some((l) => l.id === override.itemId)) gross += override.priceCents;
  const shippingFeeCents = r.offerShippingFeeCents ?? 0;
  return { grossCents: gross, shippingFeeCents, netCents: Math.max(0, gross - shippingFeeCents), isFinal };
}

/**
 * §BAJA-ACEPTADA regla 4 — «FILA MAL» (una definición para 4, 5 y 6, y para §NETO-VENDEDOR): baja aceptada que guarda
 * MÁS que lo aceptado. Lo que guarda menos no se toca: nunca se sube un precio sin una persona.
 */
export function isAboveAcceptedPrice(i: {
  revisionState?: string | null;
  approvedPriceCents?: number | null;
  revisedPriceCents?: number | null;
}): boolean {
  return (
    i.revisionState === 'accepted' &&
    i.approvedPriceCents != null &&
    i.revisedPriceCents != null &&
    i.approvedPriceCents > i.revisedPriceCents
  );
}

/** §NETO-VENDEDOR §1 — `deposit` del DTO del vendedor. El front no suma ni resta: llega calculado. */
export interface SellerDepositDTO {
  state: 'estimated' | 'current' | 'paid';
  grossCents: number | null;
  shippingFeeCents: number | null;
  netCents: number;
  pendingRevision: boolean;
}

export interface SellerDepositLine extends ProjectionLine {
  offerDecision?: BuyDecision | null;
  itemStatus: SellItemStatus;
  revisionState?: SellItemRevisionState | null;
  revisionProposedAt?: Date | null;
  pickupDoneAt?: Date | null;
}

export interface SellerDeposit {
  deposit: SellerDepositDTO | null;
  /** Lo que cada línea suma al depósito (`0` = no se paga). Sin entrada o `null` = no se dice. */
  depositCentsByItemId: Map<string, number | null>;
  /** Bajas vencidas que el barrido (diario) aún no sella: el vendedor las lee `expired`. */
  expiredItemIds: Set<string>;
}

/** Estados con trato vivo y sin pagar en los que hay depósito que anunciar. */
const SELLER_DEPOSIT_STATUSES = ['aceptada', 'en_transito', 'recibida', 'verificacion', 'aprobada'];

/**
 * §NETO-VENDEDOR §1 — el depósito que se le va a hacer (o se le hizo) al vendedor. PURA: ni lee ni escribe.
 * Sin pagar: `projectPayoutNetCents` (la de la mesa) sobre las líneas como quedarán al pagar (fuera la baja vencida y la
 * carta que ya se devolvió al vendedor). `r`
 * llega YA publicada (`publishedSellRequest`, §BAJA-ACEPTADA regla 8): la fila mal no se corrige aquí.
 * Pagada: lo SELLADO; bruto, envío y líneas solo si cuadran con él.
 */
export function sellerDepositOf(
  r: PayoutMoneyRow & {
    status: SellRequestStatus;
    offerState?: string | null;
    closedAt?: Date | null;
    payoutNetCents?: number | null;
    payoutMethod?: string | null;
    lines: readonly SellerDepositLine[];
  },
  now: Date,
): SellerDeposit {
  const seller = cashSellerDepositOf(r, now);
  // §CREDITO-TIENDA §6: con elección `store_credit` no hay depósito que anunciar (ni antes ni después de pagar).
  return r.payoutMethod === 'store_credit' ? { ...seller, deposit: null } : seller;
}

/** Las líneas como quedarán al pagar (baja vencida y carta ya devuelta, fuera) y cuáles vencieron. */
export function sellerViewLines<L extends SellerDepositLine>(
  r: { status: SellRequestStatus; closedAt?: Date | null; lines: readonly L[] },
  now: Date,
): { lines: L[]; expiredItemIds: Set<string> } {
  const cutoff = revisionCutoff(now).getTime();
  const live = !isTerminalSellRequestStatus(r.status) && r.closedAt == null;
  const expiredItemIds = new Set(
    r.lines
      .filter((l) => live && hasLivePendingRevision(l) && l.revisionProposedAt != null && l.revisionProposedAt.getTime() <= cutoff)
      .map((l) => l.id),
  );
  // La vencida cuenta como la sella el barrido. NV-11: la que ya se le devolvió (fila vieja) tampoco se le deposita.
  const lines = r.lines.map((l) =>
    expiredItemIds.has(l.id) || isReturnedStillCounted(l) ? { ...l, itemStatus: 'rechazada' as const } : l,
  );
  return { lines, expiredItemIds };
}

function cashSellerDepositOf(
  r: PayoutMoneyRow & {
    status: SellRequestStatus;
    offerState?: string | null;
    closedAt?: Date | null;
    payoutNetCents?: number | null;
    lines: readonly SellerDepositLine[];
  },
  now: Date,
): SellerDeposit {
  const view = sellerViewLines(r, now);
  const { expiredItemIds } = view;
  const none: SellerDeposit = { deposit: null, depositCentsByItemId: new Map(), expiredItemIds };

  if (r.status === 'pagada') {
    if (r.payoutNetCents == null) return none;
    const lineCents = r.lines.map((l) => [l.id, isCountingLine(l) ? (l.approvedPriceCents as number) : 0] as const);
    const sealed = computePayoutNetCents(r);
    const coherent =
      r.approvedTotalCents != null &&
      sealed.netCents === r.payoutNetCents &&
      lineCents.reduce((sum, [, cents]) => sum + cents, 0) === r.approvedTotalCents;
    return {
      deposit: {
        state: 'paid',
        grossCents: coherent ? sealed.grossCents : null,
        shippingFeeCents: coherent ? sealed.shippingFeeCents : null,
        netCents: r.payoutNetCents,
        pendingRevision: false,
      },
      depositCentsByItemId: new Map(coherent ? lineCents : []),
      expiredItemIds,
    };
  }

  if (r.offerState !== 'sent' || !SELLER_DEPOSIT_STATUSES.includes(r.status)) return none;
  const { lines } = view;
  const p = projectPayoutNetCents({ lines, offerShippingFeeCents: r.offerShippingFeeCents, legacy: r });
  return {
    deposit: {
      state: p.isFinal ? 'current' : 'estimated',
      grossCents: p.grossCents,
      shippingFeeCents: p.shippingFeeCents,
      netCents: p.netCents,
      pendingRevision: lines.some(hasLivePendingRevision),
    },
    // Lo que suma una línea es la MISMA proyección de esa línea sola y sin envío.
    depositCentsByItemId: new Map(lines.map((l) => [l.id, projectPayoutNetCents({ lines: [l] }).grossCents])),
    expiredItemIds,
  };
}
