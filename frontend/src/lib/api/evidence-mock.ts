/**
 * §CONSOLAS-ANCLA — perillas del SIMULADOR (nunca del servidor real). Sin ellas, el simulador responde como antes.
 * `localStorage['tcg.mock.noAnchor']`: cartas SIN precio comprobado; `['tcg.mock.anchorCap']`: cartas cuyo precio
 * comprobado queda por debajo del mercado (60 %). Valor: ids separados por coma, o `*` = todas.
 */
import type { CardVersionsResponse, Finish } from '@/types/contract';

function listed(key: string, cardId: string | undefined): boolean {
  // Literal de compilación a propósito: en la tienda de producción el minificador borra la función entera (y las claves).
  if (process.env.NEXT_PUBLIC_USE_MOCKS !== 'true') return false;
  if (typeof window === 'undefined' || !cardId) return false;
  const raw = window.localStorage.getItem(key);
  return !!raw && (raw === '*' || raw.split(',').includes(cardId));
}

export const mockNoAnchor = (cardId: string | undefined) => listed('tcg.mock.noAnchor', cardId);
export const mockAnchorCents = (cardId: string, marketCents: number | null) =>
  marketCents != null && listed('tcg.mock.anchorCap', cardId) ? Math.round(marketCents * 0.6) : null;

/**
 * `GET …/versions` sin precio comprobado (regla 3 y 6 del contrato): sin sugerido, salvo el precio a mano (solo inglés
 * sin liga ni patrón); la clave `buyNoVerifiedPrice` solo para súper-admin.
 */
export function mockVersionsEvidence(cardId: string, res: CardVersionsResponse, manualOf: (finish: Finish) => number | null): CardVersionsResponse {
  if (!mockNoAnchor(cardId)) return res;
  const superAdmin = (window.localStorage.getItem('tcg.role') ?? 'super_admin') === 'super_admin';
  return {
    ...res,
    combos: res.combos.map((c) => ({
      ...c,
      buySuggestedCents: c.language === 'en' && !c.stamp && !c.pattern ? manualOf(c.finish) : null,
      ...(superAdmin ? { buyNoVerifiedPrice: true as const } : {}),
    })),
  };
}
