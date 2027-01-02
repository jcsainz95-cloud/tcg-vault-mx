/**
 * §CREDITO-TIENDA §8.1 — cómo cobra quien vende, LEÍDO DE LA FILA en cada envío y reintento, para los correos que lo dicen.
 * Aquí no hay fórmulas: las cifras son las de la solicitud que ve la persona (`sellStoreCreditOf` sobre las líneas de la
 * vista del vendedor y `creditNetIfAccepted`, las mismas de `GET /buylist/requests/:id`).
 */
import type { PrismaClient } from '@prisma/client';
import { projectPayoutNetCents, sellerViewLines } from './buylist-payout';
import { creditNetIfAccepted, CreditSourceLine, sellStoreCreditOf, StoreCreditRow } from './buylist-store-credit';

/**
 * - `credit`: eligió crédito. Las cifras pueden ser `null` (sin cifra calculable): ⛔ nunca se sustituyen por efectivo.
 * - `undecided`: oferta enviada con porcentaje y sin aceptar (`payoutMethod='spei'` es el valor por omisión, no una elección).
 * - `unsent`: oferta pendiente de autorizar con el interruptor encendido.
 * - `transfer`: lo demás; el correo queda como siempre.
 * - `unknown`: no se pudo leer la solicitud; el correo sale sin afirmar forma de pago ni cifra.
 */
export interface SellerMailPay {
  form: 'transfer' | 'credit' | 'undecided' | 'unsent' | 'unknown';
  /** Neto en crédito (`storeCredit.netCents`). */
  netCents: number | null;
  /** Neto en efectivo vigente (solo lo usa el reintento del correo «en persona»). */
  cashNetCents: number;
  /** Crédito de la línea pedida (`storeCredit.lines[itemId].creditCents`). */
  lineCreditCents: number | null;
  /** `revision.creditNetIfAcceptedCents` de la línea pedida. */
  netIfAcceptedCents: number | null;
}

export const UNKNOWN_SELLER_MAIL_PAY: SellerMailPay = {
  form: 'unknown',
  netCents: null,
  cashNetCents: 0,
  lineCreditCents: null,
  netIfAcceptedCents: null,
};

type MailPayRow = StoreCreditRow & {
  acceptedAt?: Date | null;
  approvedTotalCents?: number | null;
  offerGrossCents?: number | null;
  quotedTotalCents?: number | null;
  items?: readonly (CreditSourceLine & { revisedPriceCents?: number | null; revisionProposedAt?: Date | null })[];
};

export function sellerMailPayOf(row: MailPayRow, enabled: boolean, now: Date, itemId?: string): SellerMailPay {
  const items = row.items ?? [];
  const { lines } = sellerViewLines({ status: row.status as never, closedAt: row.closedAt, lines: items as never }, now) as unknown as {
    lines: CreditSourceLine[];
  };
  const credit = sellStoreCreditOf(row, lines, enabled);
  const item = itemId == null ? undefined : items.find((i) => i.id === itemId);
  const form =
    row.payoutMethod === 'store_credit'
      ? 'credit'
      : enabled && row.offerState === 'pending_authorization'
        ? 'unsent'
        : row.acceptedAt == null && credit != null
          ? 'undecided'
          : 'transfer';
  return {
    form,
    netCents: credit?.netCents ?? null,
    cashNetCents: projectPayoutNetCents({ lines, offerShippingFeeCents: row.offerShippingFeeCents, legacy: row }).netCents,
    lineCreditCents: credit?.lines.find((l) => l.itemId === itemId)?.creditCents ?? null,
    netIfAcceptedCents:
      credit != null && item?.revisedPriceCents != null
        ? creditNetIfAccepted({ items: lines, offerShippingFeeCents: row.offerShippingFeeCents }, credit.bonusPct, item)
        : null,
  };
}

/** Lee la solicitud y deriva su forma de pago. `null` = la solicitud no existe. Puede lanzar: se llama DENTRO del `try` del correo. */
export async function loadSellerMailPay(
  db: Pick<PrismaClient, 'sellRequest'>,
  sellRequestId: string,
  enabled: boolean,
  itemId?: string,
): Promise<SellerMailPay | null> {
  const row = await db.sellRequest.findUnique({ where: { id: sellRequestId }, include: { items: true } });
  return row ? sellerMailPayOf(row as unknown as MailPayRow, enabled, new Date(), itemId) : null;
}
