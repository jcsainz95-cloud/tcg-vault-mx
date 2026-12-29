/**
 * Textos de `/card-show/boleto` (lo que abre el QR) y `/card-show/reenviar` (§CARDSHOW-BOLETOS §4–§5). Solo español,
 * fuera de `messages/*.json` como el resto de `/card-show`. ⛔ El reenvío nunca dice si un correo compró.
 */
export const CHECK_COPY = {
  loading: 'Revisando el boleto…',
  state: { paid: 'Pagado', pending: 'Pago pendiente', void: 'No válido' },
  pass: 'Pase anual · entrada prioritaria',
  used: (used: number, entries: number) => `Usadas ${used} de ${entries}`,
  arrived: (day: string, time: string) => `Entró el ${day} a las ${time}`,
  unknown: 'No encontramos este boleto. Abre la liga tal como te llegó o escanea el QR otra vez.',
  noCode: 'Esta liga no trae ningún boleto. Escanea el QR de tu correo.',
  loadError: 'No pudimos revisar el boleto. Revisa la conexión e inténtalo de nuevo.',
  tooMany: (minutes: number | null) =>
    `Se revisaron muchos boletos seguidos. Espera ${minutes === null ? 'un momento' : minutes === 1 ? '1 minuto' : `${minutes} minutos`} y reintenta.`,
  retry: 'Reintentar',
  again: 'Volver a consultar',
  home: 'Ir al Card Show',
} as const;

export const RESEND_COPY = {
  title: 'Reenviar mis boletos',
  lead: 'Escribe el correo con el que compraste y te volvemos a enviar tus códigos QR.',
  email: 'Correo de tu compra',
  invalidEmail: 'Escribe un correo válido.',
  send: 'Reenviar mis boletos',
  sending: 'Pidiendo el reenvío…',
  done: 'Si hay boletos con ese correo, te los volvemos a enviar; cada correo admite hasta 3 envíos por hora. Revisa tu correo y la carpeta de spam en unos minutos. Si no llega, revisa que sea el correo con el que compraste o inténtalo en 1 hora.',
  another: 'Usar otro correo',
  tooMany: (minutes: number) => `Hiciste muchos intentos. Espera ${minutes === 1 ? '1 minuto' : `${minutes} minutos`} e inténtalo de nuevo.`,
  formExpired: 'El formulario caducó. Toca el botón otra vez.',
  failed: 'No pudimos pedir el reenvío. Revisa tu conexión e inténtalo de nuevo.',
  /** Para quien ya compró y está en la pantalla de comprar. */
  already: '¿Ya compraste?',
} as const;

export const RESEND_PATH = '/card-show/reenviar';
