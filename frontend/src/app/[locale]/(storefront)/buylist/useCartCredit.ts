'use client';

import { useQuery } from '@tanstack/react-query';
import { batchQuote, BUYLIST_QUOTE_BATCH_MAX } from '@/lib/api';
import type { BuylistQuoteItemDTO } from '@/types/contract';
import { lineLanguage, type CartLine } from './useSellCart';

const variantKey = (l: CartLine) => `${l.card.id}|${l.finish}|${l.productId ?? ''}|${lineLanguage(l)}`;

/**
 * §CREDITO-TIENDA · la oferta en crédito de cada línea de la lista, SIEMPRE fresca del servidor
 * (`creditPriceCents` de `POST /buylist/quote/batch`). No se guarda en el carrito: al cambiar idioma o versión la
 * cifra vieja mentiría. Solo se llama con el crédito encendido. ⛔ No suma ni multiplica: es la cifra POR CARTA.
 */
export function useCartCredit(cart: CartLine[]): (line: CartLine) => number | null {
  const items = new Map<string, BuylistQuoteItemDTO>();
  for (const l of cart) {
    items.set(variantKey(l), {
      cardId: l.card.id,
      productType: 'raw',
      rawCondition: l.rawCondition ?? 'NM',
      finish: l.finish,
      ...(l.productId != null ? { productId: l.productId } : {}),
      ...(lineLanguage(l) === 'es' ? { language: 'es' as const } : {}),
    });
  }
  const keys = [...items.keys()].sort();
  const query = useQuery({
    queryKey: ['buylist-cart-credit', keys],
    queryFn: async () => {
      const out: Record<string, number> = {};
      for (let i = 0; i < keys.length; i += BUYLIST_QUOTE_BATCH_MAX) {
        const chunk = keys.slice(i, i + BUYLIST_QUOTE_BATCH_MAX);
        const res = await batchQuote(chunk.map((k) => items.get(k)!));
        for (const r of res.results) if (r.ok && r.creditPriceCents != null) out[chunk[r.index]] = r.creditPriceCents;
      }
      return out;
    },
    enabled: keys.length > 0,
    staleTime: 60_000,
    retry: false,
    placeholderData: (prev) => prev,
  });
  return (line) => query.data?.[variantKey(line)] ?? null;
}
