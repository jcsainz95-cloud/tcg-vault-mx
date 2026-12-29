/**
 * §CARDSHOW-BOLETOS §5 «Sin venta» (CSB-40): qué se lee cuando algo no se vende, según el MOTIVO que manda el servidor
 * (`entry.reason`, `pass.reason`, `offer.reason`). Un solo mapa para la página y la compra.
 */
import { PAGE_COPY as C } from '@/content/card-show-page';
import type { CsLeft } from '@/lib/api/card-show-page';

export type NotOnSale = 'soon' | 'closed' | 'soldOut' | 'off';

export function notOnSaleKind(reason: string | null | undefined, left: CsLeft = null): NotOnSale {
  // Primera edición cancelada (enmienda 4-bis) o evento cancelado: ni «abre pronto» ni «ya cerró», ni «Agotado».
  if (reason === 'noEdition' || reason === 'cancelled') return 'off';
  if (reason === 'closed' || reason === 'ended') return 'closed';
  if (reason === 'soldOut' || left === 0) return 'soldOut';
  if (reason === 'notOpenYet' || reason === 'noDates' || reason === 'noPrice') return 'soon';
  return 'off';
}

export function notOnSaleText(reason: string | null | undefined, left: CsLeft = null, product: 'entry' | 'pass' = 'entry', pending = false): string {
  const kind = notOnSaleKind(reason, left);
  if (kind === 'soon') return C.soon;
  if (kind === 'closed') return product === 'pass' ? C.pass.closed : C.closed;
  if (kind === 'soldOut') return pending ? C.entry.noPlacesNow : C.entry.soldOut;
  return C.unavailable;
}
