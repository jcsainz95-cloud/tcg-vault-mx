/**
 * Única excepción a «sello» en textos de cliente (HECHOS 2026-11-29 «B y sello de liga», §BUYLIST-ES-VISIBLE).
 * UN solo sitio: las pruebas de candado importan esta tabla. Se fija la CLAVE y el TEXTO literal (es/en).
 */
export const SELLO_OK: Record<string, { es: string; en: string }> = {
  'sellCart.sellsSpanish': {
    es: '<b>Compramos cartas en inglés y en español.</b> También las que traen sello de liga.',
    en: '<b>We buy cards in English and in Spanish.</b> We also take those with a league stamp.',
  },
  'masterSet.quoterLeagueTag': { es: 'También con sello de liga', en: 'Also with a league stamp' },
  'masterSet.quoterLeagueTagAria': {
    es: '{name}: también compramos la versión con sello de liga; se elige en el carrito',
    en: '{name}: we also buy the league-stamped version; you pick it in the cart',
  },
};
export const SELLO_OK_KEYS = new Set(Object.keys(SELLO_OK));
