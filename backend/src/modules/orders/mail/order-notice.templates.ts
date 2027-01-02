import { CardLanguage, Finish, ProductType, StampType } from '@prisma/client';
import { FinishLabel, finishLabelOf } from '../../../common/card-version';
import { MailMessage } from '../../mail/mail.port';
import { creditSplitNote } from '../../payments/refunds/mail/refund-notice.templates';
import { AccessoryMailLine, accessoryMailTextLines } from './accessory-mail-lines';

/**
 * §4.34a.2 — renglón de una línea en el correo. Un sellado NO enseña el `#número` del ancla (es de la
 * carta ancla del set, no del producto sellado; `name` ya trae la identidad resuelta del SealedProduct).
 */
export function orderMailLineOf(
  i: { name: string; setName: string; number: string; productType: ProductType; version?: OrderMailVersion | null },
  locale: 'es' | 'en' = 'es',
): string {
  const base = i.productType === 'sealed' ? `${i.name} — ${i.setName}` : `${i.name} — ${i.setName} #${i.number}`;
  // v1.116⟨ids⟩ (§IDS.5, IDS-B21): la versión congelada en la línea, traducida AQUÍ en el idioma del pedido. Inglés sin liga
  // no añade nada (el correo de siempre, I-1).
  const v = i.version ? orderMailVersionTextOf(i.version, locale) : null;
  return v ? `${base} · ${v}` : base;
}

/** v1.116⟨ids⟩ — lo congelado de la versión en `OrderItem` (D-IDS-J). */
export interface OrderMailVersion {
  language: CardLanguage;
  stampType: StampType | null;
  stampLabel: string | null;
  finish: Finish | null;
  /** §BALL (CB-5, BALL-12): el patrón congelado en la línea (nulo = sin patrón). */
  patternCode?: string | null;
  patternLabel?: string | null;
}

/** §BALL: rótulos del patrón en el correo (mismos literales que la tienda, `frontend/messages` `pattern.*`); un código sin fila cae al `label` congelado. */
const MAIL_PATTERN_TEXT: Record<'es' | 'en', Record<string, string>> = {
  es: { poke_ball: 'Poké Ball', master_ball: 'Master Ball', friend_ball: 'Friend Ball', love_ball: 'Love Ball', quick_ball: 'Quick Ball', dusk_ball: 'Dusk Ball', energy_symbol: 'Símbolo de Energía' },
  en: { poke_ball: 'Poké Ball', master_ball: 'Master Ball', friend_ball: 'Friend Ball', love_ball: 'Love Ball', quick_ball: 'Quick Ball', dusk_ball: 'Dusk Ball', energy_symbol: 'Energy Symbol' },
};

/**
 * §PATRON-COMPRA 9b: el rótulo del patrón en CUALQUIER correo (pedidos y compra): la fila de la tabla; sin fila, el `label` del catálogo; sin él, el `code`.
 * BALL-S3 (CB-19): `hasOwnProperty`, nunca el prototipo: `constructor`/`toString` imprimirían el texto de una función.
 */
export function mailPatternLabelOf(code: string, label: string | null | undefined, locale: 'es' | 'en'): string {
  const known = Object.prototype.hasOwnProperty.call(MAIL_PATTERN_TEXT[locale], code) ? MAIL_PATTERN_TEXT[locale][code] : null;
  return known ?? label ?? code;
}

/**
 * v1.116⟨ids⟩ (API_CONTRACT §IDS.5 «correo», DESIGN_SYSTEM IDS-UX.1, HECHOS 2026-11-02 D-6 v3): el texto de la versión de una
 * línea de pedido en el correo, con los MISMOS literales que la tienda (`frontend/messages/{es,en}.json` `version.*`):
 * idioma (solo español), tipo de liga en texto largo y el acabado como lo nombra el cliente. «Español · De liga (Prize Pack) ·
 * Cosmos Holo». `null` para inglés sin liga.
 */
export function orderMailVersionTextOf(v: OrderMailVersion, locale: 'es' | 'en'): string | null {
  // Una línea sin columnas de versión (dobles de prueba, filas previas a M-95) es (en, sin liga): el correo de siempre.
  const language = v.language ?? 'en';
  if (language === 'en' && v.stampType == null && v.patternCode == null) return null;
  const t = MAIL_VERSION_TEXT[locale];
  const parts: string[] = [];
  if (language === 'es') parts.push(t.language.es);
  if (v.stampType) parts.push(t.stampLong[v.stampType]);
  // §BALL: el patrón se nombra con su rótulo es/en (sin código crudo; sin fila ⇒ el `label` congelado).
  if (v.patternCode != null) parts.push(mailPatternLabelOf(v.patternCode, v.patternLabel, locale));
  parts.push(t.finishLabel[finishLabelOf(v.finish ?? 'normal', v.stampType ? v.stampLabel : null)]);
  return parts.join(' · ');
}

export const MAIL_VERSION_TEXT: Record<'es' | 'en', { language: Record<CardLanguage, string>; stampLong: Record<StampType, string>; finishLabel: Record<FinishLabel, string> }> = {
  es: {
    language: { en: 'Inglés', es: 'Español' },
    stampLong: {
      prize_pack: 'De liga (Prize Pack)',
      league: 'De liga (promo de la Liga)',
      championship: 'De torneo (promo de campeonato)',
      prerelease: 'Prerelease (promo de prerelease)',
      staff: 'Staff (promo Staff)',
      event_promo: 'Promo de evento',
    },
    finishLabel: { non_holo: 'No holo', holo: 'Holo', reverse_holo: 'Reverse Holo', first_edition_holo: '1st Edition Holo', first_edition: '1st Edition (no holo)', cosmos_holo: 'Cosmos Holo' },
  },
  en: {
    language: { en: 'English', es: 'Spanish' },
    stampLong: {
      prize_pack: 'Prize Pack',
      league: 'League (League promo)',
      // HECHOS 2026-11-03 «Copy EN de §IDS…»: campeonato en EN = «Tournament» (el catálogo de la tienda ya lo dice; TL-IDS-1).
      championship: 'Tournament (championship promo)',
      prerelease: 'Prerelease (prerelease promo)',
      staff: 'Staff (Staff promo)',
      event_promo: 'Event promo',
    },
    finishLabel: { non_holo: 'Non-holo', holo: 'Holo', reverse_holo: 'Reverse Holo', first_edition_holo: '1st Edition Holo', first_edition: '1st Edition (non-holo)', cosmos_holo: 'Cosmos Holo' },
  },
};
import {
  appUrl,
  ctaRows,
  eyebrowRow,
  headingRow,
  mailShell,
  proseRow,
  ruleRow,
  sectionLabelRow,
  smallPrintRow,
  spacerRow,
  totalsRows,
} from '../../buylist/mail-shell';

/**
 * # Los avisos del PEDIDO — `AV-2` (liquidado, al REGISTRADO) y `AV-3` (reembolso) · §R.3, v1.74
 *
 * Plantillas **locales al módulo `orders`** (§4.54.5: cada aviso vive en el módulo dueño del hecho;
 * ⛔ `mail/` no se toca por dentro). El esqueleto es el de `DESIGN_SYSTEM §31`, reusado — ver la nota
 * de `shipments/mail/shipment-notice.templates.ts` sobre dónde debería vivir (BE-43, §31.15 pase 2).
 *
 * ## ⛔⛔ LO QUE ESTAS DOS PLANTILLAS NO PUEDEN RECIBIR, Y POR ESO NO RECIBEN LA FILA
 * `Order.ivaTransferPct` **es una columna de la fila** desde v1.64. ⇒ *un correo que renderice «la
 * orden» lo filtra sin que nadie lo escriba*, y eso es exactamente el criterio **209** («no viaja a
 * ninguna superficie de cliente»). **Defensa por construcción: la firma pide campos sueltos**
 * —número, líneas, total— y ⛔ **jamás un `Order`**. Lo mide `C-AV-9` buscando la cadena en el
 * JSON/HTML de los once correos.
 *
 * ## ⛔ Y NO HAY LÍNEA DE IVA, EN NINGUNA DE LAS DOS
 * §R.8 fila 2: si la orden es `IVA_INCLUSIVE` **el IVA no es un sumando** y la línea *informa*; un
 * correo que lo desglosara como si sumara **es un fallo**. La forma más barata de no fallarlo —y la
 * que además cumple el criterio **208** (cero afirmaciones jurídicas) y el **195** (cero vocabulario
 * del traslado)— es **no escribir ninguna línea de IVA**: el cliente ve **lo que pagó**, que es el
 * total persistido, exactamente como en el correo del invitado que ya funciona.
 * *No es una omisión: es que ninguna de las dos convenciones cambia lo que se le cobró.*
 */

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

/** §31.6h — la línea del «por qué recibes esto», común a los dos avisos de pedido. */
function orderFooterWhy(en: boolean): string {
  return en
    ? 'You are receiving this email because you placed an order with us.'
    : 'Recibes este correo porque hiciste un pedido con nosotros.';
}

/**
 * El detalle del pedido en el storefront: `frontend/src/app/[locale]/(storefront)/orders/[orderId]`.
 * Candado: `test/mail-links.frontend-routes.spec.ts` falla si la ruta deja de existir en el front.
 */
function orderDetailUrl(orderId: string | null, l: Locale): string | undefined {
  return orderId ? appUrl(`orders/${encodeURIComponent(orderId)}`, l) : undefined;
}

/**
 * 💰 v1.110.1 (§DSC.6 «Dónde se ve el pedido», 914) — el código del pedido, para la línea «Descuento (CÓDIGO) −MX$X» y, con
 * envío gratis, la del envío. Sale de las MISMAS columnas que `GET /orders/:id` (`Order.discountCents`/`shippingWaivedCents`
 * + el texto de su `DiscountRedemption`). Sin código ⇒ ausente ⇒ el correo de hoy, byte a byte (I-1).
 */
export interface OrderMailDiscount {
  code: string;
  discountCents: number;
  shippingWaivedCents: number;
}

/** Las líneas de resta del código (HTML y texto comparten etiquetas). Vacío sin código o con montos en 0. */
export function discountMailRows(
  d: OrderMailDiscount | null | undefined,
  locale: 'es' | 'en',
  fmt: (cents: number) => string,
): { label: string; amount: string; minus: true }[] {
  if (!d) return [];
  const en = locale === 'en';
  const out: { label: string; amount: string; minus: true }[] = [];
  if (d.discountCents > 0) out.push({ label: `${en ? 'Discount' : 'Descuento'} (${d.code})`, amount: fmt(d.discountCents), minus: true });
  if (d.shippingWaivedCents > 0) {
    out.push({ label: `${en ? 'Free shipping' : 'Envío gratis'} (${d.code})`, amount: fmt(d.shippingWaivedCents), minus: true });
  }
  return out;
}

/** La misma resta en el cuerpo de TEXTO (`−` como en el HTML de `totalsRows`). */
export function discountMailTextLines(rows: readonly { label: string; amount: string }[]): string[] {
  return rows.map((r) => `${r.label}: − ${r.amount}`);
}

export interface OrderNoticeItem {
  name: string;
  setName: string;
  number: string;
  /** §4.34a.2 — para omitir el `#número` del ancla en un sellado. */
  productType: ProductType;
  /** v1.116⟨ids⟩ (§IDS.5): la versión congelada de la línea (ausente ⇒ inglés sin liga). */
  version?: OrderMailVersion | null;
}

export interface OrderSettledParams {
  orderNumber: string;
  /**
   * `Order.id` — el CTA abre **el detalle del pedido** (`/<locale>/orders/<id>`, la ruta real del
   * storefront). ⚠️ Antes apuntaba a `cuenta/pedidos`, que **no existe** en el front (404 medido).
   */
  orderId: string;
  items: OrderNoticeItem[];
  /** ⭐ `Order.totalCents` **persistido**. ⛔ Jamás una suma recalculada desde un dial vivo. */
  totalCents: number;
  /** 💰 v1.86⟨accesorios⟩ (§AC.12, §AC.19.1): los renglones de accesorio y paquete. ⛔ Sin foto. */
  accessoryLines?: AccessoryMailLine[];
  /** 💰 v1.110.1 (§DSC.6, 914): solo si la orden lleva código. */
  discount?: OrderMailDiscount | null;
  /** §CREDITO-TIENDA §8: desglose de la forma de pago, solo si se usó crédito. */
  storeCredit?: { appliedCents: number; cardCents: number } | null;
}

/** §CREDITO-TIENDA §8 — las líneas «con qué pagaste» de la confirmación. Sin crédito ⇒ `[]` (el correo de siempre). */
function paidWithLines(split: OrderSettledParams['storeCredit'], l: 'es' | 'en'): string[] {
  if (!split) return [];
  const en = l === 'en';
  return [
    `${en ? 'Store credit' : 'Crédito en tienda'}: ${money(split.appliedCents, l)}`,
    ...(split.cardCents > 0 ? [`${en ? 'Paid by card' : 'Pagado con tarjeta'}: ${money(split.cardCents, l)}`] : []),
  ];
}

/**
 * **`AV-2` — TU PEDIDO QUEDÓ CONFIRMADO, para el cliente REGISTRADO** (criterio **200**).
 *
 * ### El hueco que cierra, medido
 * `guest-order-mail.service.ts` arranca con `if (!order.guestEmail) return null` ⇒ **el cliente con
 * cuenta —el que más nos importa— no recibía nada** al liquidar. Este correo es **la negación exacta
 * de ese `if`**: se manda **si y solo si** `guestEmail == null` **y** `userId != null`.
 * ⭐ Esa mitad es la que sostiene el criterio **206**, que **falla por exceso**: ⛔ ningún pedido
 * puede recibir **dos** confirmaciones.
 *
 * ### En qué se diferencia del correo del invitado, y por qué
 * ⛔ **No lleva enlace tokenizado.** El registrado **entra con su sesión**; emitirle un token de URL
 * sería fabricar un secreto que no necesita —y un secreto de más es una superficie de más—. El CTA
 * va a la pantalla de sus pedidos, que ya exige sesión.
 * ⛔ **No ofrece «crea una cuenta»**: ya la tiene.
 */
export function orderSettledTemplate(
  params: OrderSettledParams,
  locale?: string | null,
): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const title = en ? 'Thanks for your purchase' : 'Gracias por tu compra';
  const intro = en
    ? `Your order ${params.orderNumber} is confirmed and we are preparing it.`
    : `Tu pedido ${params.orderNumber} quedó confirmado y lo estamos preparando.`;
  const itemsLabel = en ? 'WHAT YOU BOUGHT' : 'LO QUE COMPRASTE';
  const totalLabel = en ? 'TOTAL PAID' : 'TOTAL PAGADO';
  const total = money(params.totalCents, l);
  const finalSale = en
    ? 'All sales are final: no refunds on request, except for a damaged/wrong card or a platform error.'
    : 'Ventas finales: no hay reembolso a solicitud, salvo carta dañada/equivocada o error de la plataforma.';
  const url = orderDetailUrl(params.orderId, l);
  const ctaLabel = en ? 'SEE MY ORDER' : 'VER MI PEDIDO';
  const lineas = [
    ...params.items.map((i) => orderMailLineOf(i, l)),
    ...accessoryMailTextLines(params.accessoryLines, l, (c) => money(c, l)),
  ];
  const discountRows = discountMailRows(params.discount, l, (c) => money(c, l));
  const paidWith = paidWithLines(params.storeCredit, l);
  const blocks = [
    eyebrowRow(en ? 'YOUR ORDER' : 'TU PEDIDO', params.orderNumber),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(intro),
    spacerRow(24),
    ruleRow(),
    spacerRow(24),
    sectionLabelRow(itemsLabel),
    spacerRow(8),
    ...lineas.map((t) => proseRow(t)),
    spacerRow(24),
    // La resta con sustraendos vacíos: **solo el total pagado**, que es la columna persistida.
    totalsRows(discountRows, { label: totalLabel, amount: total }),
    ...(paidWith.length > 0 ? [spacerRow(8), ...paidWith.map((t) => proseRow(t))] : []),
    spacerRow(24),
    smallPrintRow(finalSale),
    spacerRow(32),
    ...(url ? [ctaRows(url, ctaLabel, 'ink')] : []),
  ];
  return {
    subject: en
      ? `${BRAND} — Your order ${params.orderNumber} is confirmed`
      : `${BRAND} — Confirmación de tu pedido ${params.orderNumber}`,
    html: mailShell({
      locale: l,
      title,
      preheader: `${intro}`,
      blocks,
      footerWhy: orderFooterWhy(en),
    }),
    text: [
      title,
      '',
      intro,
      '',
      `${itemsLabel}:`,
      ...lineas.map((t) => `- ${t}`),
      '',
      ...discountMailTextLines(discountRows),
      `${totalLabel}: ${total}`,
      ...paidWith,
      '',
      finalSale,
      ...(url ? ['', url] : []),
      '',
      BRAND,
    ].join('\n'),
  };
}

export interface OrderRefundedParams {
  orderNumber: string;
  /**
   * `Order.id` **solo si el destinatario es el titular registrado**; `null` para un pedido de
   * invitado ⇒ **sin CTA** (el detalle `/orders/<id>` exige sesión y el invitado no tiene cuenta;
   * mandarlo ahí sería otro callejón sin salida). El correo sale igual, sin botón.
   */
  orderId: string | null;
  /** ⭐ `Order.totalCents` persistido: `AV-3` sale **solo con reembolso TOTAL** (§R.3). */
  totalCents: number;
  /** §CREDITO-TIENDA §8: la parte de `totalCents` que volvió como crédito (ausente ⇒ correo de siempre). */
  creditCents?: number;
  /** ⭐ v1.80.4 (§M4-SHIP.18.6, §R.3) — variante `vault`: la compra se deshace y sus cartas salen de «Mi bóveda». */
  vault?: boolean;
  /** §SPEI regla 12: pedido pagado por transferencia ⇒ texto de la cuenta de origen (hasta 5 días hábiles). */
  viaSpei?: boolean;
  /** §CREDITO-TIENDA §4/§9 (`mail.split`): cuánto volvió a la tarjeta y cuánto a crédito; solo si hubo crédito. */
  storeCredit?: { cardCents: number; creditCents: number } | null;
}

/**
 * **`AV-3` — TE DEVOLVIMOS TU DINERO.** *Su dinero volvió* — cláusula (b) de `PROJECT §R.2`.
 *
 * ### ⛔ Solo el reembolso TOTAL, y no es una simplificación
 * El parcial **no transiciona la orden** (`onChargeRefunded` lo loggea y sale) ⇒ **no hay hecho
 * nuevo del que colgar un aviso**, y avisar de un importe parcial obligaría a **recalcular** cuánto
 * volvió a partir del evento de Stripe en vez de leer una columna — justo lo que el criterio **207**
 * prohíbe. Con el reembolso total, el importe **es** `Order.totalCents`, que está persistido.
 *
 * **Una sola vez, sin estrenar columna:** el early-return `if (order.status === 'refunded') return`
 * ⇒ un reintento de Stripe no duplica.
 * **Destinatario (§R.5):** `guestEmail ?? user.email` — *el reembolso le toca a los dos*.
 */
export function orderRefundedTemplate(
  params: OrderRefundedParams,
  locale?: string | null,
): Omit<MailMessage, 'to'> {
  const l = normalizeLocale(locale);
  const en = l === 'en';
  const title = en ? 'We refunded your order' : 'Te reembolsamos tu pedido';
  const intro = params.vault
    ? en
      ? `We refunded order ${params.orderNumber} in full. The cards of that purchase are no longer in your vault: the sale was undone.`
      : `Reembolsamos completo tu pedido ${params.orderNumber}. Las cartas de esa compra ya no están en tu bóveda: la venta se deshizo.`
    : en
      ? `We refunded order ${params.orderNumber} in full.`
      : `Reembolsamos completo tu pedido ${params.orderNumber}.`;
  // §CREDITO-TIENDA §8: con parte en crédito, el desglose sustituye a la nota del banco.
  const bankNote = params.creditCents
    ? creditSplitNote(params.totalCents, params.creditCents, en)
    : params.viaSpei
    ? en
      ? 'It will reach the bank account you paid from, by SPEI. It can take up to 5 business days.'
      : 'Te llegará a la cuenta desde la que pagaste por SPEI; puede tardar hasta 5 días hábiles.'
    : en
      ? 'Your bank decides when it shows up; it usually takes a few business days.'
      : 'Tu banco decide cuándo aparece; suele tardar unos días hábiles.';
  const totalLabel = en ? 'REFUNDED' : 'TE DEVOLVIMOS';
  const total = money(params.totalCents, l);
  const url = orderDetailUrl(params.orderId, l);
  const ctaLabel = en ? 'SEE MY ORDER' : 'VER MI PEDIDO';
  const sc = params.storeCredit;
  const split = !sc
    ? null
    : en
      ? `${money(sc.cardCents, l)} to your card and ${money(sc.creditCents, l)} to your store credit.`
      : `${money(sc.cardCents, l)} a tu tarjeta y ${money(sc.creditCents, l)} a tu crédito.`;
  const blocks = [
    eyebrowRow(en ? 'YOUR ORDER' : 'TU PEDIDO', params.orderNumber),
    headingRow(title, 22),
    spacerRow(24),
    proseRow(intro),
    spacerRow(24),
    totalsRows([], { label: totalLabel, amount: total }),
    ...(split ? [spacerRow(8), proseRow(split)] : []),
    spacerRow(24),
    smallPrintRow(bankNote),
    spacerRow(32),
    ...(url ? [ctaRows(url, ctaLabel, 'ink')] : []),
  ];
  return {
    subject: en
      ? `${BRAND} — Refund for your order ${params.orderNumber}`
      : `${BRAND} — Reembolso de tu pedido ${params.orderNumber}`,
    html: mailShell({
      locale: l,
      title,
      preheader: `${intro} ${totalLabel}: ${total}`,
      blocks,
      footerWhy: orderFooterWhy(en),
    }),
    text: [
      title,
      '',
      intro,
      '',
      `${totalLabel}: ${total}`,
      '',
      ...(split ? [split, ''] : []),
      bankNote,
      ...(url ? ['', url] : []),
      '',
      BRAND,
    ].join('\n'),
  };
}
