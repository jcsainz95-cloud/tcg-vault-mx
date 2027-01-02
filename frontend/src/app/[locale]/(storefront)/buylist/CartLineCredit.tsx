'use client';

import { CreditQuoteLine } from '@/components/domain/store-credit/CreditQuoteLine';
import { useCartCredit } from './useCartCredit';
import type { CartLine } from './useSellCart';

/** §CREDITO-TIENDA · «O MX$X en crédito c/u» de una línea de la lista. Solo se monta con el crédito encendido. */
export function CartLineCredit({ cart, line }: { cart: CartLine[]; line: CartLine }) {
  // Misma clave para todas las líneas: react-query hace UNA sola petición por lista.
  const creditOf = useCartCredit(cart);
  return <CreditQuoteLine cents={creditOf(line)} each className="mt-1 text-right" />;
}
