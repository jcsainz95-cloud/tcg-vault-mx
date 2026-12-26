/**
 * §CONSOLAS-ANCLA — perillas del SIMULADOR (nunca del servidor real). Sin ellas, el simulador responde como antes.
 * `localStorage['tcg.mock.noAnchor']`: cartas SIN precio comprobado; `['tcg.mock.anchorCap']`: cartas cuyo precio
 * comprobado queda por debajo del mercado (60 %). Valor: ids separados por coma, o `*` = todas.
 */
function listed(key: string, cardId: string | undefined): boolean {
  if (typeof window === 'undefined' || !cardId) return false;
  const raw = window.localStorage.getItem(key);
  return !!raw && (raw === '*' || raw.split(',').includes(cardId));
}

export const mockNoAnchor = (cardId: string | undefined) => listed('tcg.mock.noAnchor', cardId);
export const mockAnchorCents = (cardId: string, marketCents: number | null) =>
  marketCents != null && listed('tcg.mock.anchorCap', cardId) ? Math.round(marketCents * 0.6) : null;
