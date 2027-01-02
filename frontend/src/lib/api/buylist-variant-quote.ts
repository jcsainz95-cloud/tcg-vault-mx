import type { BuylistBatchQuoteResultDTO, MasterSetVariantDTO } from '@/types/contract';

/**
 * Cotización por variante (`variants[].quote`) a partir de UN resultado de `POST /buylist/quote/batch`.
 * Única función que la compone: la usan el binder del cotizador (`fetchQuoterBinder`) y el precio de la
 * fila de búsqueda (BC-12). Sin resultado o `ok:false` ⇒ `null`. No calcula nada: copia lo del servidor.
 */
export function composeVariantQuote(
  r: BuylistBatchQuoteResultDTO | undefined,
): MasterSetVariantDTO['quote'] {
  if (!r || !r.ok) return null;
  return {
    status: r.quote.status,
    quotedPriceCents: r.quote.quotedPriceCents,
    rarity: r.rarity,
    priceBasis: r.priceBasis,
    referencePrice: r.referencePrice,
    ...(r.offers ? { offers: r.offers } : {}),
    ...(r.spanishEligible != null ? { spanishEligible: r.spanishEligible } : {}),
    ...(r.stampOptions?.length ? { stampOptions: r.stampOptions } : {}),
    // §BALL: sin esto la línea (binder y fila) perdía los patrones que `addFromMasterSet` lee para ofrecerlos en la lista.
    ...(r.patternOptions?.length ? { patternOptions: r.patternOptions } : {}),
    ...(r.versions ? { versions: r.versions } : {}),
    ...(r.creditPriceCents != null ? { creditPriceCents: r.creditPriceCents } : {}),
  };
}
