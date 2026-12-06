import { MailMessage } from '../../mail/mail.port';
import {
  ctaRows,
  eyebrowRow,
  headingRow,
  mailShell,
  proseRow,
  smallPrintRow,
  spacerRow,
} from '../../buylist/mail-shell';

/**
 * §PEDIDOS-FALLIDOS §4 «Contenido» — correo de recuperación. SOLO transaccional: referencia del pedido, hasta 5 nombres de
 * producto, un botón. ⛔ Sin precios ni importes, sin motivo del banco, sin promociones ni descuentos, sin píxeles ni UTM.
 */
type Locale = 'es' | 'en';
export const RECOVERY_MAX_NAMES = 5;

export interface OrderRecoveryMailParams {
  orderNumber: string;
  /** Nombres de producto (sin precio). Se recortan a {@link RECOVERY_MAX_NAMES}. */
  names: string[];
  retryUrl: string;
}

const COPY = {
  es: {
    subject: 'Tu pago en TCG HUNT no se completó',
    eyebrow: 'TU PEDIDO',
    title: 'Tu pago no se completó',
    preheader: (n: string) => `El pago de tu pedido ${n} no se completó; puedes intentarlo de nuevo.`,
    intro: (n: string) => `El pago de tu pedido ${n} no se completó. Esto es lo que tenías:`,
    more: (k: number) => `y ${k} más`,
    note: 'Los precios y la disponibilidad se confirman al pagar.',
    button: 'INTENTAR DE NUEVO',
    cta: 'Intentar de nuevo',
    expires: 'El enlace caduca en 72 horas.',
    once: 'Es un aviso único sobre tu compra; no te enviaremos más.',
    why: 'Recibes este correo porque iniciaste un pedido con nosotros.',
  },
  en: {
    subject: "Your TCG HUNT payment didn't go through",
    eyebrow: 'YOUR ORDER',
    title: "Your payment didn't go through",
    preheader: (n: string) => `The payment for your order ${n} didn't go through; you can try again.`,
    intro: (n: string) => `The payment for your order ${n} didn't go through. This is what you had:`,
    more: (k: number) => `and ${k} more`,
    note: 'Prices and availability are confirmed at checkout.',
    button: 'TRY AGAIN',
    cta: 'Try again',
    expires: 'The link expires in 72 hours.',
    once: 'This is a one-time notice about your purchase; we will not send you more.',
    why: 'You are receiving this email because you started an order with us.',
  },
} as const;

export function orderRecoveryTemplate(params: OrderRecoveryMailParams, locale?: string | null): Omit<MailMessage, 'to'> {
  const l: Locale = locale === 'en' ? 'en' : 'es';
  const t = COPY[l];
  const shown = params.names.slice(0, RECOVERY_MAX_NAMES);
  const extra = params.names.length - shown.length;
  const lines = [...shown, ...(extra > 0 ? [t.more(extra)] : [])];
  const html = mailShell({
    locale: l,
    title: t.title,
    preheader: t.preheader(params.orderNumber),
    blocks: [
      eyebrowRow(t.eyebrow, params.orderNumber),
      headingRow(t.title, 22),
      spacerRow(24),
      proseRow(t.intro(params.orderNumber)),
      spacerRow(16),
      ...lines.map((n) => proseRow(`· ${n}`)),
      spacerRow(16),
      smallPrintRow(t.note),
      spacerRow(32),
      ctaRows(params.retryUrl, t.button, 'ink'),
      spacerRow(24),
      smallPrintRow(`${t.expires} ${t.once}`),
    ],
    footerWhy: t.why,
  });
  const text = [
    t.title,
    '',
    t.intro(params.orderNumber),
    ...lines.map((n) => `- ${n}`),
    '',
    t.note,
    `${t.cta}: ${params.retryUrl}`,
    `${t.expires} ${t.once}`,
  ].join('\n');
  return { subject: t.subject, html, text };
}
