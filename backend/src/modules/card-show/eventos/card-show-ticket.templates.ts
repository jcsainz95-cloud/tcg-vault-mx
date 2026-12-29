/**
 * card-show-ticket.templates.ts — §CARDSHOW-BOLETOS §6: el correo de boletos (uno por compra, a quien paga), el aviso de dinero
 * devuelto y las alertas internas de dinero. ⛔ Ningún asunto lleva código ni token; las alertas internas no llevan datos
 * personales. La devolución se promete SOLO con el texto que la compra aceptó (§2 y §3).
 */
import { ctaRows, headingRow, mailShell, monoRow, proseRow, spacerRow, termsBoxRows } from '../../buylist/mail-shell';
import { CardShowPassCancelRule } from '@prisma/client';

export interface RenderedMail {
  subject: string;
  html: string;
  text: string;
}

/** `MX$1,234.50` desde centavos enteros. */
export function formatMxn(cents: number): string {
  return `MX$${Math.floor(cents / 100).toLocaleString('en-US')}.${String(cents % 100).padStart(2, '0')}`;
}

const DAY_FMT = new Intl.DateTimeFormat('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** `YYYY-MM-DD` → «sábado, 17 de abril de 2027». */
export const formatDay = (iso: string): string => DAY_FMT.format(new Date(`${iso}T00:00:00Z`));

/** CSB-54: va en TODO correo de boletos, se lea o no el QR (literal del contrato, §4). */
export const NO_QR_HELP = 'Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.';
export const DAY_TERMS = 'Sin devoluciones, salvo que el evento se cancele.';

/** El texto que aceptó quien compró el pase (§3). `shareCents` = lo pagado entre sus entradas. */
export function passTerms(rule: CardShowPassCancelRule, shareCents: number): string {
  if (rule === 'none') return 'Sin devoluciones, aunque una edición se cancele o no se realice.';
  const tail = rule === 'all' ? 'te devolvemos lo que no se te haya devuelto del pase y deja de valer.' : `te devolvemos ${formatMxn(shareCents)} por esa entrada.`;
  return `Sin devoluciones. Si una edición se cancela o no se realiza y te deja sin fecha para una de tus entradas, ${tail}`;
}

export interface PassSeasonMail {
  year: number;
  entries: number;
  priceCents: number;
  earlyMinutes: number;
  /** SOLO ediciones anunciadas; la cancelada se rotula. */
  editions: { dates: string[]; venueName: string; cancelled: boolean }[];
  moreEditions: number;
}

export interface TicketMailParams {
  number: string;
  totalCents: number;
  kind: 'day' | 'pass';
  /** La liga a sus boletos (token en el fragmento). */
  ordersUrl: string;
  /** Un renglón por QR, en el orden de los adjuntos. */
  qrs: { attendee: string; detail: string }[];
  /** Boleto del día. */
  event?: { name: string; venueName: string };
  /** Pase anual. */
  season?: PassSeasonMail;
  /** Texto(s) de devolución aceptados. */
  terms: string[];
}

export function renderTicketMail(p: TicketMailParams): RenderedMail {
  const pass = p.kind === 'pass';
  const subject = `Card Show: ${pass ? 'tu Pase anual' : 'tus boletos'} (compra ${p.number})`;
  const intro = [`Compra ${p.number}. Total pagado: ${formatMxn(p.totalCents)}.`];
  if (p.event) intro.push(`${p.event.name} · ${p.event.venueName}`);
  const info: string[] = [];
  if (p.season) {
    const s = p.season;
    info.push(`Pase anual ${s.year}: ${s.entries} entradas, ${formatMxn(s.priceCents)}. Entras ${s.earlyMinutes} minutos antes, con entrada prioritaria.`);
    for (const e of s.editions) info.push(`${e.cancelled ? 'CANCELADA · ' : ''}${e.dates.map(formatDay).join(' y ')} · ${e.venueName}`);
    if (s.moreEditions > 0) info.push(`${s.moreEditions === 1 ? '1 edición más' : `${s.moreEditions} ediciones más`} en ${s.year}: fecha y sede por confirmar.`);
  }
  const lines = p.qrs.map((q, i) => `QR ${i + 1}: ${q.attendee} · ${q.detail}`);
  const how = `Cada QR va como imagen adjunta. Enséñalo en la puerta desde tu teléfono; quien lo tenga puede entrar, así que no lo publiques. ${NO_QR_HELP}`;
  const cta = 'Ver mis boletos';
  return {
    subject,
    html: mailShell({
      locale: 'es',
      title: subject,
      preheader: `Compra ${p.number}: tus códigos QR del Card Show.`,
      blocks: [
        headingRow(pass ? 'Tu Pase anual' : 'Tus boletos'),
        ...intro.map(proseRow),
        ...info.map(proseRow),
        spacerRow(16),
        ...lines.map(monoRow),
        spacerRow(16),
        proseRow(how),
        spacerRow(8),
        ctaRows(p.ordersUrl, cta, 'accent'),
        spacerRow(16),
        termsBoxRows('DEVOLUCIONES', p.terms),
      ],
      footerWhy: 'Recibes este correo porque compraste boletos del Card Show de TCG HUNT.',
    }),
    text: [...intro, ...info, ...lines, how, `${cta}: ${p.ordersUrl}`, ...p.terms].join('\n\n') + '\n',
  };
}

export interface BuyerRefundParams {
  number: string;
  amountCents: number;
  /** El pago no se honró, por cualquier causa (texto único, sin motivo: §12.1): no hubo boletos. */
  neverHonored: boolean;
  /** La compra quedó devuelta entera. */
  full: boolean;
}

export function renderBuyerRefund(p: BuyerRefundParams): RenderedMail {
  const subject = `Card Show: devolución de tu compra ${p.number}`;
  const lines = [
    ...(p.neverHonored ? ['Tu pago llegó, pero no pudimos completar tu compra: no se emitieron boletos ni pases.'] : []),
    `${p.neverHonored ? 'Te devolvemos todo: o' : 'O'}rdenamos la devolución de ${formatMxn(p.amountCents)} de tu compra ${p.number} a la tarjeta con la que pagaste.`,
    'Tu banco puede tardar unos días en mostrarla.',
    ...(p.full && !p.neverHonored ? ['La compra quedó devuelta por completo: sus boletos ya no valen.'] : []),
  ];
  return {
    subject,
    html: mailShell({
      locale: 'es',
      title: subject,
      preheader: `Devolución de ${formatMxn(p.amountCents)}.`,
      blocks: [headingRow('Devolución de tu compra'), ...lines.map(proseRow)],
      footerWhy: 'Recibes este correo porque compraste en el Card Show de TCG HUNT.',
    }),
    text: lines.join('\n\n') + '\n',
  };
}

export type MoneyAlert =
  | { kind: 'manual_refund' | 'refund_failed' | 'dispute'; number: string; orderId: string; amountCents: number; stripeId: string; open?: boolean }
  | { kind: 'payment_without_order'; orderId: string; amountCents: number; paymentIntentId: string };

export function renderMoneyAlert(a: MoneyAlert): RenderedMail {
  let subject: string;
  let lines: string[];
  if (a.kind === 'payment_without_order') {
    subject = `Card Show: cobro sin compra de ${formatMxn(a.amountCents)}`;
    lines = [
      `Llegó un cobro del Card Show de ${formatMxn(a.amountCents)} sin compra; se ordenó devolver.`,
      `Cobro en Stripe: ${a.paymentIntentId}`,
      `Compra que decía el cobro: ${a.orderId}`,
      'Revisa en Stripe que la devolución haya salido.',
    ];
  } else {
    const amount = formatMxn(a.amountCents);
    const head = {
      manual_refund: [`Card Show: reembolso hecho a mano (${a.number})`, `Se registró un reembolso de ${amount} hecho fuera del sistema.`],
      refund_failed: [`Card Show: reembolso FALLIDO de ${amount} (${a.number})`, `Stripe no pudo devolver ${amount}. Hay que devolverlo por otra vía.`],
      dispute: [
        `Card Show: disputa o consulta del banco (${a.number})`,
        a.open ? `El banco abrió una disputa de ${amount}: los boletos de la compra no valen mientras dure.` : `El banco abrió una consulta o disputa de ${amount} que hoy no detiene los boletos.`,
      ],
    }[a.kind];
    subject = head[0];
    lines = [head[1], `Compra: ${a.number} (${a.orderId})`, `Referencia en Stripe: ${a.stripeId}`];
  }
  return {
    subject,
    html: mailShell({ locale: 'es', title: subject, preheader: lines[0], blocks: [headingRow(subject, 22), ...lines.map(proseRow)], footerWhy: 'Aviso interno de dinero del Card Show.' }),
    text: lines.join('\n') + '\n',
  };
}
