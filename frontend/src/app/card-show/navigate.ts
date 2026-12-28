/** Navegación COMPLETA (documento nuevo): así se llega a las pantallas con secretos en el fragmento (CSB-38). */
export function fullNavigate(url: string): void {
  window.location.assign(url);
}

/** «Mis boletos»: la compra en la consulta y el token SOLO en el fragmento, que no sale del navegador. */
export const ticketsPath = (orderId: string, token?: string): string =>
  `/card-show/boletos?o=${encodeURIComponent(orderId)}${token ? `#t=${encodeURIComponent(token)}` : ''}`;
