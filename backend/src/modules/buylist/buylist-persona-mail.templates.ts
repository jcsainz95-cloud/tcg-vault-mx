import { MailMessage } from '../mail/mail.port';
import { eyebrowRow, headingRow, mailShell, proseRow, smallPrintRow, spacerRow, ctaRows, monoRow } from './mail-shell';
import { supportContact } from '../mail/support-contact';
import type { SellerMailPay } from './buylist-mail-pay';
import { BRAND, money, normalizeLocale, sellRequestFooterWhy } from './buylist-mail.templates';

/**
 * §BUYLIST-PERSONA (docs/API_CONTRACT_BUYLIST_PERSONA.md §1.5) — los dos correos de la entrega en persona.
 * ⛔ Sin domicilio ni punto de entrega (lo acordó el dueño por mensaje), ⛔ sin CLABE, ⛔ sin cifras de la mesa.
 * Un fichero propio para no tocar el candado de exhaustividad de `buylist-mail.templates.ts`.
 */

export interface PersonaMarkedParams {
  folio: string;
  /** Neto a transferir = bruto (centavos enteros). */
  netCents: number;
  /** Plazo en días naturales (`buylist_persona_deadline_days`). */
  deadlineDays: number;
  /** `true` ⇒ había una guía descargable que se cancela. */
  guideCancelled: boolean;
  portalUrl?: string;
  /** §CREDITO-TIENDA §8.1: cómo cobra; sin él, transferencia. */
  pay?: SellerMailPay | null;
}

/** §8.1 — el 3er párrafo según la forma de pago. En transferencia, el de siempre. */
function personaPayLine(pay: SellerMailPay | null | undefined, amount: string, l: 'es' | 'en'): string {
  const en = l === 'en';
  if (pay?.form === 'credit') {
    if (pay.netCents == null) {
      return en
        ? 'We will add the agreed total to your store credit after we verify your cards; you can see the amount in your request.'
        : 'Te abonamos el total acordado en crédito en tienda tras verificar; el monto está en tu solicitud.';
    }
    const credit = money(pay.netCents, l);
    return en
      ? `We will add the agreed total ${credit} to your store credit after we verify your cards.`
      : `Te abonamos el total acordado ${credit} en crédito en tienda tras verificar.`;
  }
  if (pay?.form === 'undecided' && pay.netCents != null) {
    const credit = money(pay.netCents, l);
    return en
      ? `After we verify your cards, you get paid the way you choose when you accept the offer: ${amount} by bank transfer or ${credit} in store credit.`
      : `Tras verificar te pagamos como elijas al aceptar la oferta: ${amount} por transferencia o ${credit} en crédito en tienda.`;
  }
  if (pay?.form === 'unsent') {
    return en
      ? 'We will pay you after we verify your cards; your offer shows the amounts and how you can be paid.'
      : 'Te pagamos tras verificar; los montos y las formas de pago van en tu oferta.';
  }
  return en
    ? `You will be paid the agreed total ${amount} by SPEI after we verify your cards.`
    : `Se te paga el total acordado ${amount} por SPEI tras verificar.`;
}

export function sellRequestPersonaMarkedTemplate(params: PersonaMarkedParams, name: string, locale?: string | null): MailMessage {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const n = (name ?? '').trim();
  const amount = money(params.netCents, l);
  const greeting = en ? (n ? `Hi ${n},` : 'Hi,') : n ? `Hola ${n}:` : 'Hola:';
  const subject = en ? 'Your sell request: in-person delivery' : 'Tu solicitud de venta: entrega en persona';
  const eyebrow = en ? 'IN-PERSON DELIVERY' : 'ENTREGA EN PERSONA';
  const title = en ? "We agreed to receive your cards in person" : 'Acordamos recibir tus cartas en persona';
  const p1 = en
    ? `We agreed with you to receive your cards in person (request ${params.folio}). You do not need a shipping label.`
    : `Acordamos contigo entregar tus cartas en persona (solicitud ${params.folio}). No necesitas guía de envío.`;
  const p2 = en
    ? 'Bring your original ID and the cards listed in your request; the place and time are the ones we agreed by message.'
    : 'Lleva tu INE original y las cartas listadas; el lugar y la hora son los que acordamos por mensaje.';
  const p3 = personaPayLine(params.pay, amount, l);
  const p4 = en
    ? `If you do not deliver them within ${params.deadlineDays} days, the request closes on its own.`
    : `Si no las entregas en ${params.deadlineDays} días, la solicitud se cierra.`;
  const pCancel = en ? 'The previous label was cancelled; do not use it.' : 'La guía anterior quedó cancelada; no la uses.';
  const cta = en ? 'VIEW MY REQUEST' : 'VER MI SOLICITUD';
  const small = en ? `Questions? Write to us at ${supportContact()}.` : `¿Dudas? Escríbenos a ${supportContact()}.`;

  const blocks = [
    eyebrowRow(eyebrow, params.folio),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(greeting),
    spacerRow(16),
    proseRow(p1),
    spacerRow(16),
    proseRow(p2),
    spacerRow(16),
    proseRow(p3),
    spacerRow(16),
    proseRow(p4),
    ...(params.guideCancelled ? [spacerRow(16), proseRow(pCancel)] : []),
    spacerRow(32),
    ...(params.portalUrl ? [ctaRows(params.portalUrl, cta, 'ink'), spacerRow(16), monoRow(params.portalUrl)] : []),
    spacerRow(16),
    smallPrintRow(small),
  ];
  return {
    to: '',
    subject,
    html: mailShell({ locale: l, title, preheader: p1, blocks, footerWhy: sellRequestFooterWhy(en) }),
    text:
      `${greeting}\n\n${eyebrow} · ${params.folio}\n\n${title}\n\n${p1}\n\n${p2}\n\n${p3}\n\n${p4}\n` +
      (params.guideCancelled ? `\n${pCancel}\n` : '') +
      (params.portalUrl ? `\n${params.portalUrl}\n` : '') +
      `\n${small}\n\n${BRAND}`,
  };
}

export function sellRequestPersonaClosedTemplate(
  params: { folio: string; deadlineDays: number; portalUrl?: string },
  name: string,
  locale?: string | null,
): MailMessage {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const n = (name ?? '').trim();
  const greeting = en ? (n ? `Hi ${n},` : 'Hi,') : n ? `Hola ${n}:` : 'Hola:';
  const subject = en ? 'Your sell request was closed' : 'Cerramos tu solicitud de venta';
  const eyebrow = en ? 'REQUEST CLOSED' : 'SOLICITUD CERRADA';
  const title = en ? 'We did not receive your cards in person' : 'No recibimos tus cartas en persona';
  const p1 = en
    ? `We did not receive your cards within ${params.deadlineDays} days, so request ${params.folio} is now closed. Nothing was charged to you.`
    : `No recibimos tus cartas en ${params.deadlineDays} días, así que la solicitud ${params.folio} queda cerrada. No se te cobró nada.`;
  const p2 = en
    ? 'If you still want to sell, you can get a new quote whenever you like.'
    : 'Si todavía quieres vender, puedes cotizar de nuevo cuando quieras.';
  const cta = en ? 'VIEW MY REQUEST' : 'VER MI SOLICITUD';
  const small = en ? `Questions? Write to us at ${supportContact()}.` : `¿Dudas? Escríbenos a ${supportContact()}.`;
  const blocks = [
    eyebrowRow(eyebrow, params.folio),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(greeting),
    spacerRow(16),
    proseRow(p1),
    spacerRow(16),
    proseRow(p2),
    spacerRow(32),
    ...(params.portalUrl ? [ctaRows(params.portalUrl, cta, 'ink'), spacerRow(16), monoRow(params.portalUrl)] : []),
    spacerRow(16),
    smallPrintRow(small),
  ];
  return {
    to: '',
    subject,
    html: mailShell({ locale: l, title, preheader: p1, blocks, footerWhy: sellRequestFooterWhy(en) }),
    text:
      `${greeting}\n\n${eyebrow} · ${params.folio}\n\n${title}\n\n${p1}\n\n${p2}\n` +
      (params.portalUrl ? `\n${params.portalUrl}\n` : '') +
      `\n${small}\n\n${BRAND}`,
  };
}
