import {
  ctaRows,
  eyebrowRow,
  headingRow,
  mailShell,
  monoRow,
  proseRow,
  ruleRow,
  smallPrintRow,
  spacerRow,
  termsBoxRows,
  totalsRows,
} from '../../buylist/mail-shell';
import { MailMessage } from '../../mail/mail.port';
import { supportContact } from '../../mail/support-contact';
import { LAK_PICKUP } from '../../orders/lak-pickup';

/**
 * §SPEI + §LAK (API_CONTRACT_LAK_SPEI) — correos de transferencia y de recogida. Plantillas PURAS (sin BD): reciben campos sueltos.
 * Montos en centavos MXN (los manda el servidor). México: la devolución vuelve a la CUENTA DE ORIGEN, sin pedir CLABE, hasta 5 días hábiles.
 */
type Locale = 'es' | 'en';
const BRAND = 'TCG HUNT';
const norm = (l?: string | null): Locale => (l === 'en' ? 'en' : 'es');

export function mxn(cents: number, l: Locale): string {
  return new Intl.NumberFormat(l === 'en' ? 'en-US' : 'es-MX', { style: 'currency', currency: 'MXN' }).format(cents / 100);
}

function when(d: Date, l: Locale): string {
  return new Intl.DateTimeFormat(l === 'en' ? 'en-US' : 'es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(d);
}

/** SP-21: cierra una frase que acaba en fecha y hora; es-MX ya termina en «p.m.» y no lleva un segundo punto. */
const closed = (s: string): string => (s.endsWith('.') ? s : `${s}.`);

const WHY = {
  es: 'Recibes este correo porque hiciste un pedido con nosotros.',
  en: 'You are receiving this email because you placed an order with us.',
} as const;

/** Texto de la devolución en México (Stripe/Citi): a la cuenta de origen, sin pedir CLABE, hasta 5 días hábiles. */
export function speiReturnNote(l: Locale): string {
  return l === 'en'
    ? 'It will reach the bank account you paid from, by SPEI. It can take up to 5 business days. You do not need to send us your account number.'
    : 'Te llegará a la cuenta desde la que pagaste por SPEI; puede tardar hasta 5 días hábiles. No tienes que mandarnos tu CLABE.';
}

function wrap(l: Locale, title: string, preheader: string, blocks: string[]): string {
  return mailShell({ locale: l, title, preheader, blocks, footerWhy: WHY[l] });
}

// ------------------------------------------------------------------ instrucciones / recordatorios / parcial

export interface SpeiInstructionsMailParams {
  orderNumber: string;
  clabe: string;
  bankName: string;
  reference: string;
  amountRemainingCents: number;
  expiresAt: Date;
  hostedInstructionsUrl?: string | null;
  orderUrl: string;
  /** Pedido `pickup_lak`: ⛔ aún sin botón de cita (llega con la confirmación de pago, §A.3). */
  pickup?: boolean;
}

function instructionsBlocks(p: SpeiInstructionsMailParams, l: Locale): { blocks: string[]; text: string[] } {
  const es = l === 'es';
  const amount = mxn(p.amountRemainingCents, l);
  const deadline = when(p.expiresAt, l);
  const lines = [
    `${es ? 'CLABE' : 'CLABE'}: ${p.clabe}`,
    `${es ? 'Banco' : 'Bank'}: ${p.bankName}`,
    `${es ? 'Referencia' : 'Reference'}: ${p.reference}`,
    `${es ? 'Monto exacto' : 'Exact amount'}: ${amount}`,
  ];
  const note = es
    ? `Haz la transferencia por el monto exacto antes del ${closed(deadline)} Reservamos tus piezas hasta entonces.`
    : `Make the transfer for the exact amount before ${closed(deadline)} We hold your items until then.`;
  const pickupNote = p.pickup
    ? es
      ? 'Cuando confirmemos tu pago te mandamos el botón para agendar tu cita de recogida.'
      : 'Once your payment is confirmed we will send you the button to schedule your pickup appointment.'
    : '';
  // SP-31: el buzón lo da el resolutor único; sin buzón se omite SOLO esta frase (el HTML lo escapa `smallPrintRow`).
  const contact = supportContact();
  const contactNote = !contact
    ? ''
    : es
      ? `Si un dato de entrega está mal, escríbenos a ${contact} con tu número de pedido.`
      : `If a delivery detail is wrong, write to ${contact} with your order number.`;
  return {
    blocks: [
      proseRow(note),
      spacerRow(16),
      termsBoxRows(es ? 'DATOS PARA TU TRANSFERENCIA' : 'YOUR TRANSFER DETAILS', lines),
      spacerRow(16),
      monoRow(p.clabe),
      spacerRow(16),
      ...(pickupNote ? [smallPrintRow(pickupNote), spacerRow(16)] : []),
      ...(contactNote ? [smallPrintRow(contactNote), spacerRow(16)] : []),
      ...(p.hostedInstructionsUrl ? [ctaRows(p.hostedInstructionsUrl, es ? 'VER INSTRUCCIONES DE STRIPE' : 'SEE STRIPE INSTRUCTIONS', 'ink'), spacerRow(16)] : []),
      ctaRows(p.orderUrl, es ? 'VER MI PEDIDO' : 'SEE MY ORDER', 'ink'),
    ],
    // SP-27: en texto plano cada enlace lleva su rótulo.
    text: [
      note,
      '',
      ...lines,
      ...(pickupNote ? ['', pickupNote] : []),
      ...(contactNote ? ['', contactNote] : []),
      ...(p.hostedInstructionsUrl ? ['', `${es ? 'Instrucciones de Stripe' : 'Stripe instructions'}: ${p.hostedInstructionsUrl}`] : []),
      '',
      `${es ? 'Ver mi pedido' : 'See my order'}: ${p.orderUrl}`,
    ],
  };
}

/** «Transferencia pendiente»: CLABE, banco, referencia, monto exacto, plazo y enlace de Stripe (SPEI-17). */
export function speiInstructionsTemplate(p: SpeiInstructionsMailParams, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const title = es ? 'Tu transferencia está pendiente' : 'Your transfer is pending';
  const { blocks, text } = instructionsBlocks(p, l);
  return {
    subject: es ? `${BRAND} — Transferencia pendiente de tu pedido ${p.orderNumber}` : `${BRAND} — Pending transfer for your order ${p.orderNumber}`,
    html: wrap(l, title, closed(es ? `Paga tu pedido ${p.orderNumber} por SPEI antes del ${when(p.expiresAt, l)}` : `Pay order ${p.orderNumber} by SPEI before ${when(p.expiresAt, l)}`), [
      eyebrowRow(es ? 'TU PEDIDO' : 'YOUR ORDER', p.orderNumber),
      headingRow(title, 22),
      spacerRow(24),
      ...blocks,
    ]),
    text: [title, '', ...text, '', BRAND].join('\n'),
  };
}

/** Recordatorio a 24 h / 6 h antes de vencer. */
export function speiReminderTemplate(p: SpeiInstructionsMailParams & { hoursLeft: 24 | 6 }, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const title = es ? `Tu transferencia vence en ${p.hoursLeft} horas` : `Your transfer expires in ${p.hoursLeft} hours`;
  const { blocks, text } = instructionsBlocks(p, l);
  return {
    subject: es ? `${BRAND} — Tu pedido ${p.orderNumber} vence en ${p.hoursLeft} h` : `${BRAND} — Your order ${p.orderNumber} expires in ${p.hoursLeft} h`,
    html: wrap(l, title, es ? `Si no recibimos tu transferencia, liberaremos tu pedido ${p.orderNumber}.` : `If we do not receive your transfer we will release order ${p.orderNumber}.`, [
      eyebrowRow(es ? 'TU PEDIDO' : 'YOUR ORDER', p.orderNumber),
      headingRow(title, 22),
      spacerRow(24),
      ...blocks,
    ]),
    text: [title, '', ...text, '', BRAND].join('\n'),
  };
}

/** Pago parcial: «Recibimos MX$X; faltan MX$Y». */
export function speiPartialTemplate(p: SpeiInstructionsMailParams & { receivedCents: number }, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const received = mxn(p.receivedCents, l);
  const missing = mxn(p.amountRemainingCents, l);
  const title = es ? `Recibimos ${received}; faltan ${missing}` : `We received ${received}; ${missing} to go`;
  const { blocks, text } = instructionsBlocks(p, l);
  const intro = es
    ? 'Tu transferencia llegó incompleta. Completa el pago con otra transferencia a la misma CLABE y referencia.'
    : 'Your transfer arrived incomplete. Complete the payment with another transfer to the same CLABE and reference.';
  return {
    subject: es ? `${BRAND} — Recibimos un pago parcial de tu pedido ${p.orderNumber}` : `${BRAND} — Partial payment received for order ${p.orderNumber}`,
    html: wrap(l, title, intro, [eyebrowRow(es ? 'TU PEDIDO' : 'YOUR ORDER', p.orderNumber), headingRow(title, 22), spacerRow(24), proseRow(intro), spacerRow(16), ...blocks]),
    text: [title, '', intro, '', ...text, '', BRAND].join('\n'),
  };
}

// ------------------------------------------------------------------ vencido / devolución

/** Pedido vencido sin pago completo: un solo correo, «reintenta». No promete devolución (§SPEI-NADA-SALE-SOLO). */
export function speiExpiredTemplate(p: { orderNumber: string; retryUrl?: string | null }, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const title = es ? 'Tu pedido venció' : 'Your order expired';
  const intro = es
    ? `No recibimos la transferencia completa de tu pedido ${p.orderNumber} a tiempo, así que liberamos las piezas.`
    : `We did not receive the full transfer for your order ${p.orderNumber} in time, so we released the items.`;
  const again = es ? 'Si todavía las quieres, puedes intentarlo de nuevo.' : 'If you still want them, you can try again.';
  return {
    subject: es ? `${BRAND} — Tu pedido ${p.orderNumber} venció` : `${BRAND} — Your order ${p.orderNumber} expired`,
    html: wrap(l, title, intro, [
      eyebrowRow(es ? 'TU PEDIDO' : 'YOUR ORDER', p.orderNumber),
      headingRow(title, 22),
      spacerRow(24),
      proseRow(intro),
      spacerRow(16),
      proseRow(again),
      ...(p.retryUrl ? [spacerRow(24), ctaRows(p.retryUrl, es ? 'INTENTAR DE NUEVO' : 'TRY AGAIN', 'ink')] : []),
    ]),
    text: [title, '', intro, '', again, ...(p.retryUrl ? ['', p.retryUrl] : []), '', BRAND].join('\n'),
  };
}

export type SpeiReturnReason = 'late' | 'excess' | 'partial_expired' | 'orphan';

/** Aviso de devolución (saldo sobrante, pago tardío, parcial vencido). */
export function speiReturnTemplate(p: { orderNumber: string | null; amountCents: number; reason: SpeiReturnReason }, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const amount = mxn(p.amountCents, l);
  const title = es ? 'Te devolvemos tu transferencia' : 'We are returning your transfer';
  const why =
    p.reason === 'late'
      ? es ? 'Tu transferencia llegó después de que venciera el pedido, así que no pudimos apartarte las piezas.' : 'Your transfer arrived after the order expired, so we could not hold the items.'
      : p.reason === 'excess'
        ? es ? 'Tu transferencia fue mayor al monto del pedido; te devolvemos la diferencia.' : 'Your transfer was larger than the order amount; we are returning the difference.'
        : p.reason === 'partial_expired'
          ? es ? 'Tu pedido venció con el pago incompleto; te devolvemos lo que recibimos.' : 'Your order expired with an incomplete payment; we are returning what we received.'
          : es ? 'Recibimos una transferencia que no corresponde a un pedido vigente.' : 'We received a transfer that does not match a live order.';
  const ref = p.orderNumber ?? '';
  return {
    subject: es ? `${BRAND} — Te devolvemos ${amount}` : `${BRAND} — We are returning ${amount}`,
    html: wrap(l, title, why, [
      eyebrowRow(es ? 'TU PEDIDO' : 'YOUR ORDER', ref || null),
      headingRow(title, 22),
      spacerRow(24),
      proseRow(why),
      spacerRow(24),
      ruleRow(),
      spacerRow(24),
      totalsRows([], { label: es ? 'TE DEVOLVEMOS' : 'RETURNING', amount }),
      spacerRow(16),
      smallPrintRow(speiReturnNote(l)),
    ]),
    text: [title, '', why, '', `${es ? 'TE DEVOLVEMOS' : 'RETURNING'}: ${amount}`, '', speiReturnNote(l), '', BRAND].join('\n'),
  };
}

/** §SPEI-NADA-SALE-SOLO: aviso interno al DUEÑO (es-MX) de un saldo a favor marcado; la devolución la decide él con «Devolver». */
export function speiOwnerExcessMail(subject: string, text: string): Omit<MailMessage, 'to'> {
  const html = mailShell({
    locale: 'es',
    title: subject,
    preheader: text.slice(0, 90),
    blocks: [eyebrowRow('SALDO A FAVOR SPEI', null), headingRow(subject, 22), spacerRow(24), proseRow(text)],
    footerWhy: 'Aviso interno para el dueño de la tienda.',
  });
  return { subject, html, text };
}

// ------------------------------------------------------------------ §LAK

export interface PickupMailParams {
  orderNumber: string;
  address: string;
  whatsappUrl: string;
}

const PICKUP_COPY = {
  es: {
    label: 'CÓMO RECOGER',
    book: 'AGENDAR CITA POR WHATSAPP',
    noAppt: 'Sin cita no podemos entregarte.',
    where: (a: string) => `Dirección: ${a}`,
  },
  en: {
    label: 'HOW TO PICK UP',
    book: 'SCHEDULE VIA WHATSAPP',
    noAppt: 'Without an appointment we cannot hand you the order.',
    where: (a: string) => `Address: ${a}`,
  },
} as const;

/** Bloque «Cómo recoger» (se añade a la confirmación de un pedido `pickup_lak` pagado). Sin guía de paquetería. */
export function pickupBlockRows(p: PickupMailParams, l: Locale): { blocks: string[]; text: string[] } {
  const t = PICKUP_COPY[l];
  return {
    blocks: [
      termsBoxRows(t.label, [`${l === 'es' ? 'Folio' : 'Order'}: ${p.orderNumber}`, t.where(p.address), t.noAppt]),
      spacerRow(16),
      ctaRows(p.whatsappUrl, t.book, 'accent'),
      spacerRow(24),
    ],
    text: [t.label, `${l === 'es' ? 'Folio' : 'Order'}: ${p.orderNumber}`, t.where(p.address), t.noAppt, `${t.book}: ${p.whatsappUrl}`],
  };
}

/** «Listo para recoger» (al «Preparado» de un pedido `pickup_lak`) y recordatorios a 7 / 14 días. */
export function pickupReadyTemplate(p: PickupMailParams & { kind: 'ready' | 'remind'; days?: number }, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const title =
    p.kind === 'ready'
      ? es ? 'Tu pedido está listo para recoger' : 'Your order is ready for pickup'
      : es ? 'Tu pedido te espera para recoger en persona' : 'Your order is waiting for in-person pickup';
  const intro =
    p.kind === 'ready'
      ? es ? `Tu pedido ${p.orderNumber} ya está preparado. Agenda tu cita para recogerlo.` : `Your order ${p.orderNumber} is prepared. Schedule your pickup appointment.`
      : es ? `Tu pedido ${p.orderNumber} lleva ${p.days} días esperando. Agenda tu cita para recogerlo.` : `Your order ${p.orderNumber} has been waiting ${p.days} days. Schedule your pickup appointment.`;
  const { blocks, text } = pickupBlockRows(p, l);
  return {
    subject: es ? `${BRAND} — ${title} (${p.orderNumber})` : `${BRAND} — ${title} (${p.orderNumber})`,
    html: wrap(l, title, intro, [eyebrowRow(es ? 'TU PEDIDO' : 'YOUR ORDER', p.orderNumber), headingRow(title, 22), spacerRow(24), proseRow(intro), spacerRow(16), ...blocks]),
    text: [title, '', intro, '', ...text, '', BRAND].join('\n'),
  };
}

// ------------------------------------------------------------------ §BOVEDA-LAK (retiro de bóveda que se recoge)

export interface VaultPickupMailParams {
  /** El folio `ENV-…` del retiro. */
  folio: string;
  address: string;
  whatsappUrl: string;
  /** `how` al crearse · `ready` al preparar · `remind` a los 7/14 días · `overdue` a los 30 (sigue apartado; ⛔ no se cancela solo). */
  kind: 'how' | 'ready' | 'remind' | 'overdue';
  days?: number;
}

const VAULT_PICKUP_COPY = {
  es: {
    label: 'CÓMO RECOGER',
    book: 'AGENDAR CITA POR WHATSAPP',
    viaWa: 'La cita se agenda por WhatsApp: toca el botón y te respondemos para acordar día y hora.',
    noAppt: 'Sin cita no podemos entregarte.',
    free: 'Recoger no tiene costo.',
    folio: 'Folio',
    where: (a: string) => `Dirección: ${a}`,
    titles: {
      how: 'Agenda tu cita para recoger tu retiro',
      ready: 'Tu retiro está listo para recoger',
      remind: 'Tu retiro te espera para recoger en persona',
      overdue: 'Tu retiro sigue apartado para ti',
    },
    intro: (k: VaultPickupMailParams['kind'], f: string, d?: number) =>
      k === 'how'
        ? `Pediste recoger tu retiro ${f} en persona. Lo tenemos apartado; agenda tu cita por WhatsApp para recogerlo.`
        : k === 'ready'
          ? `Tu retiro ${f} ya está preparado. Agenda tu cita por WhatsApp para recogerlo.`
          : k === 'remind'
            ? `Tu retiro ${f} lleva ${d} días esperando. Agenda tu cita por WhatsApp para recogerlo.`
            : `Tu retiro ${f} lleva ${d} días sin recogerse. Sigue apartado para ti y no lo cancelamos por nuestra cuenta; agenda tu cita por WhatsApp cuando puedas.`,
  },
  en: {
    label: 'HOW TO PICK UP',
    book: 'SCHEDULE VIA WHATSAPP',
    viaWa: 'The appointment is scheduled through WhatsApp: tap the button and we will reply to agree on a day and time.',
    noAppt: 'Without an appointment we cannot hand you the order.',
    free: 'Pickup is free of charge.',
    folio: 'Reference',
    where: (a: string) => `Address: ${a}`,
    titles: {
      how: 'Schedule your pickup appointment',
      ready: 'Your withdrawal is ready for pickup',
      remind: 'Your withdrawal is waiting for in-person pickup',
      overdue: 'Your withdrawal is still reserved for you',
    },
    intro: (k: VaultPickupMailParams['kind'], f: string, d?: number) =>
      k === 'how'
        ? `You asked to pick up your withdrawal ${f} in person. It is set aside for you; schedule your appointment through WhatsApp to collect it.`
        : k === 'ready'
          ? `Your withdrawal ${f} is prepared. Schedule your appointment through WhatsApp to collect it.`
          : k === 'remind'
            ? `Your withdrawal ${f} has been waiting ${d} days. Schedule your appointment through WhatsApp to collect it.`
            : `Your withdrawal ${f} has gone ${d} days without being picked up. It is still reserved for you and we will not cancel it on our own; schedule your appointment through WhatsApp whenever you can.`,
  },
} as const;

/** «Cómo recoger» / «listo» / recordatorios 7-14 / aviso de 30 días de un retiro de bóveda. SIEMPRE dice que la cita se agenda por WhatsApp y trae el botón. */
export function vaultPickupTemplate(p: VaultPickupMailParams, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const t = VAULT_PICKUP_COPY[l];
  const title = t.titles[p.kind];
  const intro = t.intro(p.kind, p.folio, p.days);
  const lines = [`${t.folio}: ${p.folio}`, t.where(p.address), t.free, t.viaWa, t.noAppt];
  return {
    subject: `${BRAND} — ${title} (${p.folio})`,
    html: wrap(l, title, intro, [
      eyebrowRow(l === 'es' ? 'TU RETIRO' : 'YOUR WITHDRAWAL', p.folio),
      headingRow(title, 22),
      spacerRow(24),
      proseRow(intro),
      spacerRow(16),
      termsBoxRows(t.label, lines),
      spacerRow(16),
      ctaRows(p.whatsappUrl, t.book, 'accent'),
      spacerRow(24),
    ]),
    text: [title, '', intro, '', t.label, ...lines, `${t.book}: ${p.whatsappUrl}`, '', BRAND].join('\n'),
  };
}

export interface VaultDeliveredMailParams {
  folio: string;
  deliveredAt: Date;
  /** Solo lo ENTREGADO (cartas con nombre y folio de pieza). */
  cards: { name: string; folio: string }[];
  /** Solo lo ENTREGADO: `quantity` ya descuenta el faltante. */
  accessories: { name: string; quantity: number }[];
  /** Solo reembolsos `succeeded` (dinero ya movido). Sin razón. */
  refunded: { name: string; amountCents: number }[];
}

/**
 * «Entrega registrada» (comprobante, §BOVEDA-LAK 4.3, BLK-6/BLK-12): folio, fecha y hora (CDMX), lo ENTREGADO (cartas con nombre y folio de pieza;
 * accesorios con cantidades entregadas) y, solo si un reembolso ya es `succeeded`, «Reembolsada · MX$X» sin razón. ⛔ Nunca lista un faltante
 * en curso, su oferta ni su monto (excepción al espejo, HECHOS). ⛔ Sin identificación.
 */
export function vaultDeliveredTemplate(p: VaultDeliveredMailParams, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const title = es ? 'Entrega registrada' : 'Delivery recorded';
  const intro = es ? `Registramos la entrega en persona de tu retiro ${p.folio} el ${when(p.deliveredAt, l)} (hora de CDMX).` : `We recorded the in-person handover of your withdrawal ${p.folio} on ${when(p.deliveredAt, l)} (Mexico City time).`;
  const cards = p.cards.map((c) => `${c.name} (${c.folio})`);
  const acc = p.accessories.filter((a) => a.quantity > 0).map((a) => `${a.name} × ${a.quantity}`);
  const refunded = p.refunded.map((r) => `${r.name} — ${es ? 'Reembolsada' : 'Refunded'} · MX$${new Intl.NumberFormat(es ? 'es-MX' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(r.amountCents / 100)}`);
  const sections: { label: string; lines: string[] }[] = [
    { label: es ? 'CARTAS ENTREGADAS' : 'CARDS HANDED OVER', lines: cards },
    { label: es ? 'ACCESORIOS ENTREGADOS' : 'ACCESSORIES HANDED OVER', lines: acc },
    { label: es ? 'REEMBOLSOS' : 'REFUNDS', lines: refunded },
  ].filter((x) => x.lines.length > 0);
  return {
    subject: `${BRAND} — ${title} (${p.folio})`,
    html: wrap(l, title, intro, [
      eyebrowRow(es ? 'TU RETIRO' : 'YOUR WITHDRAWAL', p.folio),
      headingRow(title, 22),
      spacerRow(24),
      proseRow(intro),
      spacerRow(16),
      ...sections.flatMap((x) => [termsBoxRows(x.label, x.lines), spacerRow(16)]),
      spacerRow(16),
    ]),
    text: [title, '', intro, '', ...sections.flatMap((x) => [x.label, ...x.lines.map((q) => `- ${q}`), '']), BRAND].join('\n'),
  };
}

/** «Retiro cancelado» (§BOVEDA-LAK 4.5): el retiro que se recogía en Lak se canceló; las piezas siguen en su bóveda. ⛔ Sin dinero: no hubo cobro. */
export function vaultCancelledTemplate(p: { folio: string }, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = norm(locale);
  const es = l === 'es';
  const title = es ? 'Retiro cancelado' : 'Withdrawal cancelled';
  const intro = es
    ? `Cancelamos tu retiro ${p.folio}. Tus piezas siguen guardadas en tu bóveda; no se hizo ningún cobro. Puedes pedir otro retiro cuando quieras.`
    : `Your withdrawal ${p.folio} was cancelled. Your pieces are still safe in your vault; nothing was charged. You can request another withdrawal any time.`;
  return {
    subject: `${BRAND} — ${title} (${p.folio})`,
    html: wrap(l, title, intro, [eyebrowRow(es ? 'TU RETIRO' : 'YOUR WITHDRAWAL', p.folio), headingRow(title, 22), spacerRow(24), proseRow(intro), spacerRow(24)]),
    text: [title, '', intro, '', BRAND].join('\n'),
  };
}

export { LAK_PICKUP };
