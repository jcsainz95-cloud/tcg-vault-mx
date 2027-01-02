/**
 * §R.3 (v1.80…v1.80.3) — los CINCO avisos del dinero que vuelve y de la CLABE: `AV-12` (carta que no salió,
 * reembolsada; variante `case_refund`), `AV-13` (carta de tu retiro por reponer), `AV-14` (te vamos a
 * depositar por transferencia), `AV-15` (ya te depositamos), `AV-16` (se actualizó la CLABE de tu cuenta).
 *
 * Plantillas LOCALES al dueño del hecho (el libro de reembolsos vive en `payments`), sobre el MISMO shell
 * que los demás correos (`buylist/mail-shell`, §31). Reglas §R.4/§R.5 que estas plantillas cumplen POR FORMA:
 *  - ⛔ Nunca actor, componentes, `failureCode`, motivo interno (`reason`), referencias de mercado, ni la
 *    CLABE en claro (solo su máscara). Reciben CAMPOS SUELTOS, jamás la fila (criterio 209).
 *  - ES/EN por `locale` del destinatario.
 */
import { MailMessage } from '../../../mail/mail.port';
import {
  appUrl,
  ctaRows,
  eyebrowRow,
  headingRow,
  mailShell,
  monoRow,
  proseRow,
  ruleRow,
  smallPrintRow,
  spacerRow,
  totalsRows,
} from '../../../buylist/mail-shell';

type Locale = 'es' | 'en';

function normalizeLocale(locale?: string | null): Locale {
  return locale === 'en' ? 'en' : 'es';
}

const BRAND = 'TCG HUNT';

function money(cents: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
  }).format(cents / 100);
}

/** `MX$1,234.50` (contrato §4.5f: «MX$X», centavos → formato MXN). */
function mxnLabel(cents: number, locale: Locale): string {
  return `MX$${new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100)}`;
}

/** §CREDITO-TIENDA: el renglón «a tu crédito» de un aviso de transferencia; sin crédito, nada. */
function creditLines(creditCents: number | undefined, l: Locale): string[] {
  return creditCents && creditCents > 0 ? [`${l === 'en' ? 'TO YOUR STORE CREDIT' : 'A TU CRÉDITO'}: ${money(creditCents, l)}`] : [];
}

function footerWhy(en: boolean): string {
  return en
    ? 'You are receiving this email because you have an order or a shipment with us.'
    : 'Recibes este correo porque tienes un pedido o un envío con nosotros.';
}

export type RefundedCardReason = 'not_found' | 'damaged' | 'not_arrived' | 'arrived_damaged';

/**
 * El motivo en palabras del cliente: `not_found`/`damaged` (al preparar) y, v1.82 (§PNL.2/§PNL.3, copy PROVISIONAL de
 * backend hasta que ux-ui lo fije), `not_arrived`/`arrived_damaged` (tras la entrega).
 */
function reasonText(reason: RefundedCardReason, en: boolean): string {
  if (reason === 'damaged') return en ? 'it arrived damaged' : 'llegó dañada';
  if (reason === 'arrived_damaged') return en ? 'it arrived in bad condition' : 'llegó en mala condición';
  if (reason === 'not_arrived') return en ? 'it did not arrive' : 'no llegó';
  return en ? 'we could not find it' : 'no la encontramos';
}

/** Una carta que se devuelve: qué carta, por qué, cuánto. ⛔ Sin actor ni componentes. */
export interface RefundedCardLine {
  name: string;
  setName: string | null;
  reason: RefundedCardReason | null;
  amountCents: number;
}

export interface Av12Params {
  /** Número de pedido o folio del retiro (lo que el cliente reconoce). */
  reference: string;
  /** `null` ⇒ es un retiro de bóveda (el enlace va a «Mi bóveda › retiros»). */
  orderNumber: string | null;
  /** v1.80 (hueco 5 / N-8): el DETALLE del pedido (`/orders/{id}`), ⛔ nunca la lista. */
  orderId?: string | null;
  /**
   * 🔒 v1.80.12.16 (§M4-SHIP.19.35.1): el enlace del CTA de un PEDIDO, resuelto por el SERVICIO (`orderMailLinkOf`): `orders/<id>`
   * para registrado/reclamado, `pedido?token=…` para el invitado, `null` ⇒ SIN CTA (pedido fuera del tope de edad o emisión fallida).
   * Ausente (`undefined`) ⇒ el enlace de siempre (retiro o llamador legacy).
   */
  customerUrl?: string | null;
  cards: RefundedCardLine[];
  /** Cierre: no sale nada y se devolvió todo (incluye el envío). */
  nothingShips: boolean;
  /**
   * Variante `case_refund` (§M4-SHIP.15.7): «no pudimos reponer tu carta». v1.82 (§PNL.2): `item_delivered` — una carta
   * de un pedido YA ENTREGADO que no llegó o llegó en mala condición.
   */
  variant: 'item_missing' | 'case_refund' | 'item_delivered';
  totalCents: number;
  /** §CREDITO-TIENDA §8: la parte de `totalCents` que volvió como crédito (ausente o 0 ⇒ correo de siempre). */
  creditCents?: number;
  /** §SPEI regla 12: el pedido se pagó por transferencia ⇒ el dinero vuelve a la CUENTA DE ORIGEN (hasta 5 días hábiles), no «a tu banco/tarjeta». */
  viaSpei?: boolean;
}

/** §SPEI regla 12 (México): Stripe/Citi devuelve a la cuenta desde la que se pagó, sin pedir CLABE; hasta 5 días hábiles. */
export function speiRefundNote(en: boolean): string {
  return en
    ? 'It will reach the bank account you paid from, by SPEI. It can take up to 5 business days.'
    : 'Te llegará a la cuenta desde la que pagaste por SPEI; puede tardar hasta 5 días hábiles.';
}

/** §CREDITO-TIENDA §9 (`mail.split`) — el desglose de un reembolso con parte en crédito; toda en crédito ⇒ solo el abono. */
export function creditSplitNote(totalCents: number, creditCents: number, en: boolean): string {
  const l: Locale = en ? 'en' : 'es';
  const card = totalCents - creditCents;
  const credit = mxnLabel(creditCents, l);
  if (card <= 0) return en ? `We added ${credit} to your store credit.` : `Abonamos ${credit} a tu crédito en tienda.`;
  return en ? `${mxnLabel(card, l)} to your card and ${credit} to your store credit.` : `${mxnLabel(card, l)} a tu tarjeta y ${credit} a tu crédito.`;
}

/** §CREDITO-TIENDA — reembolso que volvió ENTERO como crédito y no pasó por el libro de Stripe (manual nacida `paid`). */
function creditOnlyRefund(creditCents: number, l: Locale): Omit<MailMessage, 'to'> {
  const en = l === 'en';
  const title = en ? 'We refunded you in store credit' : 'Te reembolsamos en crédito';
  const intro = creditSplitNote(creditCents, creditCents, en);
  const url = appUrl('account', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR REFUND' : 'TU REEMBOLSO'),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(intro),
    spacerRow(32),
    ...(url ? [ctaRows(url, en ? 'MY ACCOUNT' : 'MI CUENTA', 'ink')] : []),
  ];
  return {
    subject: `${BRAND} — ${title}`,
    html: mailShell({ locale: l, title, preheader: intro, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', intro, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

/** «no llegó» / «llegó en mala condición» (DESIGN_SYSTEM §60.2): el motivo de un reembolso POSTERIOR a la entrega. */
function deliveredReasonText(reason: RefundedCardReason | null, en: boolean): string {
  if (reason === 'not_arrived') return en ? "didn't arrive" : 'no llegó';
  return en ? 'arrived in bad condition' : 'llegó en mala condición';
}

/**
 * `AV-12` · variante `after_delivery` (correo 23, DESIGN_SYSTEM §60.2 (b)) — una carta de un pedido YA ENTREGADO que no
 * llegó o llegó en mala condición. Asunto y CTA de siempre; ⛔ ni «no salió» ni «reponer» (candado ML-25).
 */
function deliveredRefundNotice(params: Av12Params, l: Locale): Omit<MailMessage, 'to'> {
  const en = l === 'en';
  const total = money(params.totalCents, l);
  const many = params.cards.length > 1;
  const why = deliveredReasonText(params.cards[0]?.reason ?? null, en);
  const title = en ? 'We refunded a card' : 'Te devolvimos el dinero de una carta';
  const credit = params.creditCents ?? 0;
  const prose = en
    ? `We refunded ${total} for ${many ? 'these cards' : 'this card'} from your order, which ${why}. ${credit > 0 ? creditSplitNote(params.totalCents, credit, true) : params.viaSpei ? speiRefundNote(true) : 'It goes back to your original payment method; depending on your bank it can take a few days to show.'} You don't need to send the card back.`
    : `Te devolvimos ${total} por ${many ? 'estas cartas' : 'esta carta'} de tu pedido, que ${why}. ${credit > 0 ? creditSplitNote(params.totalCents, credit, false) : params.viaSpei ? speiRefundNote(false) : 'Va a tu forma de pago original; según tu banco tarda unos días en verse.'} No tienes que regresarnos la carta.`;
  const lines = params.cards.map((c) => `${c.name}${c.setName ? ` · ${c.setName}` : ''}: ${money(c.amountCents, l)}`);
  const totalLabel = en ? 'REFUNDED' : 'TE DEVOLVIMOS';
  const url = appUrl(params.orderId ? `orders/${params.orderId}` : 'orders', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR ORDER' : 'TU PEDIDO', params.reference),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(prose),
    spacerRow(16),
    ...lines.map((t) => monoRow(t)),
    spacerRow(24),
    ruleRow(),
    spacerRow(24),
    totalsRows([], { label: totalLabel, amount: total }),
    spacerRow(32),
    ...(url ? [ctaRows(url, en ? 'SEE MY ORDER' : 'VER MI PEDIDO', 'ink')] : []),
  ];
  return {
    subject: en ? `${BRAND} — Refund for ${params.reference}` : `${BRAND} — Reembolso de ${params.reference}`,
    html: mailShell({ locale: l, title, preheader: `${title}. ${totalLabel}: ${total}`, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', prose, '', ...lines, '', `${totalLabel}: ${total}`, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

/** `AV-12` — Carta que no salió, reembolsada. Un correo por acto (agrupa las filas reclamadas). */
export function refundNoticeTemplate(params: Av12Params, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  // v1.82 (§PNL.2, DESIGN_SYSTEM §60.2 (b)): la carta YA ENTREGADA tiene su propia prosa (la de hoy sería falsa).
  if (params.variant === 'item_delivered') return deliveredRefundNotice(params, l);
  // §BOVEDA-WA-ACC_4 §4.5f (BWA-94/95): el aviso es NEUTRO para toda variante (faltante, reposición, cierre): ni carta, ni razón,
  // ni «no pudimos reponer», ni «te devolvimos todo». Una sola frase con el monto.
  const ref = params.reference.startsWith('#') ? params.reference : `#${params.reference}`;
  const amount = mxnLabel(params.totalCents, l);
  const noun = params.orderNumber ? (en ? 'order' : 'pedido') : en ? 'shipment' : 'envío';
  const title = en ? `Refund for your ${noun} ${ref}` : `Reembolso de tu ${noun} ${ref}`;
  const intro = en ? `We refunded ${amount} of your ${noun} ${ref}.` : `Te reembolsamos ${amount} de tu ${noun} ${ref}.`;
  const credit = params.creditCents ?? 0;
  const bankNote = credit > 0
    ? creditSplitNote(params.totalCents, credit, en)
    : params.viaSpei
    ? speiRefundNote(en)
    : en
      ? 'Your bank decides when it shows up; it usually takes a few business days.'
      : 'Tu banco decide cuándo aparece; suele tardar unos días hábiles.';
  // N-8 (DESIGN_SYSTEM §37.7): `/orders/{id}` para un pedido; `/vault?tab=withdrawals` para un retiro. ⛔ Ningún enlace a lista.
  const url =
    params.customerUrl !== undefined
      ? (params.customerUrl ?? undefined)
      : params.orderNumber
        ? appUrl(params.orderId ? `orders/${params.orderId}` : 'orders', l)
        : appUrl('vault?tab=withdrawals', l);
  const ctaLabel = params.orderNumber ? (en ? 'SEE MY ORDER' : 'VER MI PEDIDO') : en ? 'SEE MY SHIPMENT' : 'VER MI ENVÍO';
  const blocks = [
    eyebrowRow(params.orderNumber ? (en ? 'YOUR ORDER' : 'TU PEDIDO') : en ? 'YOUR SHIPMENT' : 'TU ENVÍO', params.reference),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(intro),
    spacerRow(24),
    smallPrintRow(bankNote),
    spacerRow(32),
    ...(url ? [ctaRows(url, ctaLabel, 'ink')] : []),
  ];
  return {
    subject: `${BRAND} — ${title}`,
    html: mailShell({ locale: l, title, preheader: intro, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', intro, '', bankNote, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

export interface Av13Params {
  shipmentId: string;
  cards: { name: string; setName: string | null; reason: 'not_found' | 'damaged' }[];
}

/** `AV-13` — Carta de tu RETIRO por reponer: la estamos reponiendo; el envío sale completo cuando la tengamos. */
export function replacementPendingTemplate(params: Av13Params, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const title = en ? 'One of your cards is being replaced' : 'Estamos reponiendo una carta de tu retiro';
  const intro = en
    ? 'While preparing your shipment we found the card(s) below could not go out as they are.'
    : 'Al preparar tu envío encontramos que la(s) carta(s) de abajo no podía(n) salir así.';
  const lines = params.cards.map((c) => `${c.name}${c.setName ? ` · ${c.setName}` : ''} (${reasonText(c.reason, en)})`);
  const plan = en
    ? 'We are getting you an identical one. Your shipment leaves complete as soon as we have it; if we cannot get one, we will refund its value to you.'
    : 'Te estamos consiguiendo una idéntica. Tu envío sale completo en cuanto la tengamos; si no la conseguimos, te devolvemos su valor.';
  const url = appUrl('vault?tab=withdrawals', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR SHIPMENT' : 'TU ENVÍO', params.shipmentId),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(intro),
    spacerRow(16),
    ...lines.map((t) => monoRow(t)),
    spacerRow(24),
    proseRow(plan),
    spacerRow(32),
    ...(url ? [ctaRows(url, en ? 'SEE MY SHIPMENT' : 'VER MI ENVÍO', 'ink')] : []),
  ];
  return {
    subject: en ? `${BRAND} — Your shipment is delayed: we are replacing a card` : `${BRAND} — Tu envío se retrasa: estamos reponiendo una carta`,
    html: mailShell({ locale: l, title, preheader: intro, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', intro, '', ...lines, '', plan, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

export interface Av14Params {
  transferCents: number;
  cardCents: number;
  /** §CREDITO-TIENDA: parte que ya se abonó como crédito (`transferCents` es solo lo que se deposita). */
  creditCents?: number;
  /** Máscara de la CLABE registrada (`maskClabe`), o `null` si no tiene. ⛔ Nunca la CLABE entera. */
  clabeMasked: string | null;
  /**
   * v1.82 (§PNL.3, DESIGN_SYSTEM §60.2 (b)): presente ⇒ variante `withdrawal_delivered` — la carta de un retiro YA
   * ENTREGADO que no llegó o llegó en mala condición. Ausente ⇒ el caso «Por reponer» de siempre.
   */
  withdrawal?: { reference: string; cardName: string; reason: RefundedCardReason | null };
}

/** `AV-14` — Te vamos a depositar por transferencia (y cómo registrar la CLABE si no la tiene). */
export function manualRefundAnnouncedTemplate(params: Av14Params, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  // §CREDITO-TIENDA: nada que transferir ⇒ se avisa el abono (⛔ nunca «te vamos a depositar»).
  if (params.transferCents === 0 && params.creditCents) return creditOnlyRefund(params.creditCents, l);
  const title = en ? 'We will deposit your refund by bank transfer' : 'Te vamos a depositar por transferencia';
  if (params.withdrawal) return withdrawalDeliveredAnnounced(params, params.withdrawal, l);
  const intro = en
    ? 'We are refunding part of your order by bank transfer (SPEI).'
    : 'Te reembolsamos una parte de tu pedido por transferencia (SPEI).';
  const amounts = [
    `${en ? 'BY TRANSFER' : 'POR TRANSFERENCIA'}: ${money(params.transferCents, l)}`,
    ...(params.cardCents > 0 ? [`${en ? 'BACK TO YOUR CARD' : 'REGRESA A TU TARJETA'}: ${money(params.cardCents, l)}`] : []),
    ...creditLines(params.creditCents, l),
  ];
  const clabeLine = params.clabeMasked
    ? en
      ? `We will deposit to your registered CLABE ending ${params.clabeMasked.slice(-4)}.`
      : `Depositaremos a tu CLABE registrada, terminación ${params.clabeMasked.slice(-4)}.`
    : en
      ? 'You have no CLABE on file: please register it in your account so we can deposit.'
      : 'No tienes una CLABE registrada: regístrala en tu cuenta para poder depositarte.';
  const url = params.clabeMasked ? appUrl('account', l) : appUrl('account#kyc', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR REFUND' : 'TU REEMBOLSO'),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(intro),
    spacerRow(16),
    ...amounts.map((t) => monoRow(t)),
    spacerRow(24),
    proseRow(clabeLine),
    spacerRow(32),
    ...(url ? [ctaRows(url, params.clabeMasked ? (en ? 'MY ACCOUNT' : 'MI CUENTA') : en ? 'REGISTER MY CLABE' : 'REGISTRAR MI CLABE', params.clabeMasked ? 'ink' : 'accent')] : []),
  ];
  return {
    subject: en ? `${BRAND} — We will deposit your refund` : `${BRAND} — Te vamos a depositar tu reembolso`,
    html: mailShell({ locale: l, title, preheader: intro, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', intro, '', ...amounts, '', clabeLine, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

/**
 * `AV-14` · variante `withdrawal_delivered` (correo 25, DESIGN_SYSTEM §60.2 (b)) — SPEI de una carta de un retiro YA
 * ENTREGADO. ⛔ Sin parte de tarjeta (aquí no hay Stripe) y ⛔ sin «reponer» (candado ML-25).
 */
function withdrawalDeliveredAnnounced(params: Av14Params, w: NonNullable<Av14Params['withdrawal']>, l: Locale): Omit<MailMessage, 'to'> {
  const en = l === 'en';
  const amount = money(params.transferCents, l);
  const why = deliveredReasonText(w.reason, en);
  const title = en ? 'We will deposit your refund' : 'Te vamos a depositar tu reembolso';
  const tail = params.clabeMasked
    ? en
      ? ` to your CLABE ending in ${params.clabeMasked.slice(-4)}`
      : ` a tu CLABE terminación ${params.clabeMasked.slice(-4)}`
    : en
      ? '. To do it we need your CLABE: register it in your account'
      : '. Para hacerlo necesitamos tu CLABE: regístrala en tu cuenta';
  const prose = en
    ? `For ${w.cardName} from your withdrawal, which ${why}, we're refunding ${amount} by bank transfer${tail}. We'll let you know once it's done. You don't need to send the card back.`
    : `Por ${w.cardName} de tu retiro, que ${why}, te devolvemos ${amount} por transferencia${tail}. Te avisamos cuando esté hecho. No tienes que regresarnos la carta.`;
  const credit = creditLines(params.creditCents, l);
  const totalLabel = en ? 'BY TRANSFER' : 'POR TRANSFERENCIA';
  const url = params.clabeMasked ? appUrl('account', l) : appUrl('account#kyc', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR WITHDRAWAL' : 'TU RETIRO', w.reference),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(prose),
    ...(credit.length > 0 ? [spacerRow(16), ...credit.map((t) => monoRow(t))] : []),
    spacerRow(24),
    totalsRows([], { label: totalLabel, amount }),
    spacerRow(32),
    ...(url ? [ctaRows(url, params.clabeMasked ? (en ? 'MY ACCOUNT' : 'MI CUENTA') : en ? 'REGISTER MY CLABE' : 'REGISTRAR MI CLABE', params.clabeMasked ? 'ink' : 'accent')] : []),
  ];
  return {
    subject: en ? `${BRAND} — We will deposit your refund` : `${BRAND} — Te vamos a depositar tu reembolso`,
    html: mailShell({ locale: l, title, preheader: prose, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', prose, '', ...credit, `${totalLabel}: ${amount}`, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

export interface Av15Params {
  transferCents: number;
  creditCents?: number;
  /** Clave de rastreo SPEI; `null` si el dueño no la capturó (D-11). */
  speiReference: string | null;
}

/** `AV-15` — Ya te depositamos (monto y clave de rastreo si la hay). */
export function manualRefundPaidTemplate(params: Av15Params, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const title = en ? 'We deposited your refund' : 'Ya te depositamos tu reembolso';
  const amount = `${en ? 'DEPOSITED' : 'TE DEPOSITAMOS'}: ${money(params.transferCents, l)}`;
  const ref = params.speiReference
    ? en
      ? `SPEI tracking key: ${params.speiReference} (with it you can download the receipt at Banxico's CEP site).`
      : `Clave de rastreo SPEI: ${params.speiReference} (con ella descargas el comprobante en el CEP de Banxico).`
    : en
      ? 'Your bank decides when it shows up; it usually takes minutes, at most one business day.'
      : 'Tu banco decide cuándo aparece; suele ser en minutos, a lo más un día hábil.';
  const url = appUrl('account', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR REFUND' : 'TU REEMBOLSO'),
    headingRow(title, 22),
    spacerRow(24),
    monoRow(amount),
    ...creditLines(params.creditCents, l).map((t) => monoRow(t)),
    spacerRow(24),
    proseRow(ref),
    spacerRow(32),
    ...(url ? [ctaRows(url, en ? 'MY ACCOUNT' : 'MI CUENTA', 'ink')] : []),
  ];
  return {
    subject: en ? `${BRAND} — Your refund was deposited` : `${BRAND} — Tu reembolso ya fue depositado`,
    html: mailShell({ locale: l, title, preheader: amount, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', amount, ...creditLines(params.creditCents, l), '', ref, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}

export interface Av16Params {
  previousMasked: string | null;
  newMasked: string;
  changedAt: Date;
}

/** `AV-16` — Se actualizó la CLABE de tu cuenta (máscara anterior o «no tenías», nueva, fecha). */
export function clabeChangedTemplate(params: Av16Params, locale?: string | null): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const title = en ? 'The CLABE on your account was updated' : 'Se actualizó la CLABE de tu cuenta';
  const when = params.changedAt.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  const before = params.previousMasked
    ? `${en ? 'Previous' : 'Anterior'}: ${params.previousMasked}`
    : en
      ? 'Previous: you had no CLABE on file'
      : 'Anterior: no tenías CLABE registrada';
  const after = `${en ? 'New' : 'Nueva'}: ${params.newMasked}`;
  const warn = en
    ? 'If this was not you, write to support right away.'
    : 'Si no fuiste tú, escríbenos de inmediato a soporte.';
  const url = appUrl('account#kyc', l);
  const blocks = [
    eyebrowRow(en ? 'YOUR ACCOUNT' : 'TU CUENTA'),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(en ? `On ${when} the CLABE where we deposit to you changed.` : `El ${when} cambió la CLABE a la que te depositamos.`),
    spacerRow(16),
    monoRow(before),
    monoRow(after),
    spacerRow(24),
    smallPrintRow(warn),
    spacerRow(32),
    ...(url ? [ctaRows(url, en ? 'REVIEW MY ACCOUNT' : 'REVISAR MI CUENTA', 'accent')] : []),
  ];
  return {
    subject: en ? `${BRAND} — Your CLABE was updated` : `${BRAND} — Se actualizó tu CLABE`,
    html: mailShell({ locale: l, title, preheader: `${after}. ${warn}`, blocks, footerWhy: footerWhy(en) }),
    text: [title, '', before, after, '', when, '', warn, ...(url ? ['', url] : []), '', BRAND].join('\n'),
  };
}
