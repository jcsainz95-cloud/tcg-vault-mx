/**
 * `/card-show/pagar` (§CARDSHOW-PUERTA §3.2): solo español. «Paga tu boleto» y el texto de cobro cerrado son LITERALES del
 * anexo (en de referencia: “Pay for your ticket” · “This charge is no longer open. Ask at the door to create it again.” ·
 * §11.1 “If you were charged, it is refunded to your card automatically.”).
 */
export const PAY_COPY = {
  title: 'Paga tu boleto',
  closed: 'Este cobro ya no está abierto. Pide en la puerta que lo generen de nuevo.',
  closedRefund: 'Si ya se te cobró, se devuelve solo a tu tarjeta.',
  loading: 'Abriendo tu cobro…',
  loadError: 'No pudimos abrir tu cobro. Revisa tu señal e inténtalo de nuevo.',
  busy: 'Demasiados intentos. Espera un momento y vuelve a tocar.',
  retry: 'Reintentar',
  order: (n: string) => `Compra ${n}`,
  what: 'Boletos para hoy',
  total: 'Total',
  dueBy: (time: string) => `Paga antes de las ${time}.`,
  button: (amount: string) => `Pagar ${amount}`,
  after: 'Al pagar verás aquí tus boletos con su QR y te llegan por correo.',
  settleNotice: 'Tus boletos quedan listos en cuanto se confirme el pago.',
};
