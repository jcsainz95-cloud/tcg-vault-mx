/**
 * §BAJA-ACEPTADA regla 8 (docs/API_CONTRACT_BAJA_ACEPTADA.md) — **lo que se lee es lo que se sella**: el dueño
 * transfiere en su banco ANTES de confirmar el pago, así que una fila mal aún sin corregir se PUBLICA ya a lo aceptado.
 * PURA y solo de LECTURA: devuelve una copia para pintar; la fila guardada la corrigen (y asientan) las reglas 4 y 6, y
 * ninguna escritura debe partir de esta copia.
 */
import { isCountingLine, isTerminalSellRequestStatus } from '../../common/sell-request-states';
import { isAboveAcceptedPrice } from './buylist-payout';

type Line = Parameters<typeof isCountingLine>[0] & Parameters<typeof isAboveAcceptedPrice>[0] & { revisedPriceCents?: number | null };

const BOUGHT_STATUSES: readonly string[] = ['aprobada', 'convertida_inventario'];

/**
 * La solicitud tal como se publica. Condiciones de la regla 4: viva (estado no terminal y `closedAt` nulo), sin pagar
 * (`paidAt` nulo) y línea comprada con baja aceptada que guarda MÁS que lo aceptado. Sin ninguna así, devuelve `r` tal
 * cual. Con alguna, esas líneas van a `revisedPriceCents` y `approvedTotalCents` es el que dejaría el recálculo
 * (`countingLineWhere()`); el neto lo saca de ahí `projectPayoutNetCents`.
 */
export function publishedSellRequest<
  L extends Line,
  R extends {
    status: Parameters<typeof isTerminalSellRequestStatus>[0];
    paidAt?: Date | null;
    closedAt?: Date | null;
    approvedTotalCents?: number | null;
    items?: readonly L[];
  },
>(r: R & { items?: readonly L[] }): R {
  if (isTerminalSellRequestStatus(r.status) || r.closedAt != null || r.paidAt != null) return r;
  const stored: readonly L[] = r.items ?? [];
  const isBad = (l: L) => BOUGHT_STATUSES.includes(l.itemStatus) && isAboveAcceptedPrice(l);
  if (!stored.some(isBad)) return r;
  const items = stored.map((l) => (isBad(l) ? { ...l, approvedPriceCents: l.revisedPriceCents } : l));
  const counting = items.filter(isCountingLine);
  const approvedTotalCents = counting.length > 0 ? counting.reduce((sum, l) => sum + (l.approvedPriceCents ?? 0), 0) : null;
  return { ...r, items, approvedTotalCents };
}
