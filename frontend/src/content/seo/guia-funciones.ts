/**
 * §GUIA-FUNCIONES — «Todo lo que puedes hacer en TCG HUNT», arriba de las preguntas en `/como-funciona`.
 * Pedido del dueño (2027-01-01): una guía de las funciones, para DARLAS A CONOCER.
 *
 * - Texto de la tienda, ES y EN en el mismo objeto (no pueden divergir en funciones). NO va en `messages/`:
 *   solo lo lee el servidor, así que no viaja al navegador.
 * - No depende de la vigencia de las FAQ: si vencen, la guía sigue publicada.
 * - ⛔ Sin costos, plazos ni límites de custodia, sin reglas de reclamo, sin cifras que el dueño mueve en el panel.
 * - Lo que se cita entre «…» es el texto del botón o la sección en pantalla (lo vigila `guia-funciones.test.ts`).
 * - Lo que depende de un interruptor o de que haya datos se redacta condicionado («Si…», «Cuando…»).
 * - El crédito en tienda es la excepción: apagado no deja rastro. `GUIDE_GROUPS` es la guía SIN crédito y
 *   `guideGroups(pct)` le suma lo del crédito cuando `quote-policy` lo ofrece (el porcentaje es el vivo; con 0 no se
 *   dice). Solo afirma lo que ya dicen los textos `storeCredit.*` de la tienda; no enumera a qué productos aplica.
 */
import { PUBLIC_CONTACT_EMAIL } from '@/lib/about';
import { brandEmail } from '@/lib/brand';

/** Fecha de la última revisión de la guía (sitemap y `dateModified`). */
export const FUNCTIONS_GUIDE_UPDATED = '2027-01-01';

export type GuideLocale = 'es' | 'en';
type Text = Readonly<Record<GuideLocale, string>>;

export interface GuideLink {
  /** Ruta sin prefijo de idioma. */
  href: string;
  label: Text;
  /** Ruta fuera del i18n (`/card-show`): enlace sin prefijo de idioma. */
  raw?: boolean;
}

export interface GuideFeature {
  id: string;
  name: Text;
  body: Text;
  link: GuideLink;
}

export interface GuideGroup {
  id: string;
  title: Text;
  features: readonly GuideFeature[];
}

export const GUIDE_TITLE: Text = {
  es: 'Todo lo que puedes hacer en TCG HUNT',
  en: 'Everything you can do at TCG HUNT',
};

export const GUIDE_INDEX_LABEL: Text = { es: 'En esta guía', en: 'In this guide' };

export const FAQ_BLOCK_TITLE: Text = { es: 'Preguntas y respuestas', en: 'Questions and answers' };

const link = (href: string, es: string, en: string, raw?: boolean): GuideLink => ({
  href,
  label: { es, en },
  ...(raw ? { raw } : {}),
});

const feature = (id: string, name: [string, string], body: [string, string], to: GuideLink): GuideFeature => ({
  id,
  name: { es: name[0], en: name[1] },
  body: { es: body[0], en: body[1] },
  link: to,
});

const INVOICE_EMAIL = brandEmail('facturacion');
const CATALOG = link('/catalog', 'Ir al catálogo', 'Go to the catalog');
const CHECKOUT = link('/checkout', 'Ir al carrito', 'Go to the cart');
const VAULT = link('/vault', 'Ir a mi bóveda', 'Go to my vault');
const QUOTER = link('/buylist', 'Ir al cotizador', 'Go to the quoter');

export const GUIDE_GROUPS: readonly GuideGroup[] = [
  {
    id: 'comprar',
    title: { es: 'Comprar', en: 'Buy' },
    features: [
      feature(
        'buscar',
        ['Busca tu carta', 'Find your card'],
        [
          'Escribe el nombre, la colección, el número o el código (por ejemplo, PRE 078). Si no damos con ella, te podemos sugerir otra con «¿Quisiste decir…?».',
          'Type the name, set, number or code (for example, PRE 078). If we can’t find it, we may suggest another one with “Did you mean…?”.',
        ],
        CATALOG,
      ),
      feature(
        'sueltas',
        ['Cartas sueltas NM', 'NM single cards'],
        [
          'Compra carta por carta en Near Mint (NM): casi perfecta, sin desgaste visible.',
          'Buy card by card in Near Mint (NM): almost perfect, with no visible wear.',
        ],
        link('/catalog', 'Ver cartas sueltas', 'See single cards'),
      ),
      feature(
        'gradeadas',
        ['Cartas gradeadas', 'Graded cards'],
        [
          'Compra cartas ya calificadas por una graduadora. En su ficha ves el grado y el número de certificado para verificarlo.',
          'Buy cards already graded by a grading company. Each card page shows the grade and the certificate number so you can check it.',
        ],
        link('/catalog?productType=graded', 'Ver gradeadas', 'See graded cards'),
      ),
      feature(
        'sellado',
        ['Producto sellado', 'Sealed product'],
        [
          'Compra cajas, ETB, bundles y más, cerrados de fábrica.',
          'Buy boxes, ETBs, bundles and more, factory sealed.',
        ],
        link('/sellado', 'Ver sellado', 'See sealed product'),
      ),
      feature(
        'accesorios',
        ['Accesorios', 'Accessories'],
        [
          'Compra fundas, carpetas, energías y otras cosas para cuidar y jugar tus cartas, según lo que haya disponible.',
          'Buy sleeves, binders, energy cards and other things to protect and play your cards, depending on what is available.',
        ],
        link('/accesorios', 'Ver accesorios', 'See accessories'),
      ),
      feature(
        'psa10',
        ['Joyas para gradear', 'Gems worth grading'],
        [
          'Cuando la portada muestre esta sección, ves cartas sin gradear con una cifra ilustrativa de mercado en PSA 10. No evaluamos la pieza ni prometemos un grado.',
          'When the home page shows this section, you see ungraded cards with an illustrative PSA 10 market figure. We do not assess the card or promise a grade.',
        ],
        link('/', 'Ir a la portada', 'Go to the home page'),
      ),
      feature(
        'invitado',
        ['Compra sin cuenta', 'Buy without an account'],
        [
          'Paga como invitado con tu correo, sin registrarte.',
          'Check out as a guest with your email, without signing up.',
        ],
        CHECKOUT,
      ),
      feature(
        'tarjeta',
        ['Paga con tarjeta', 'Pay by card'],
        [
          'Paga tu pedido con tarjeta, tengas cuenta o no.',
          'Pay for your order by card, with or without an account.',
        ],
        CHECKOUT,
      ),
      feature(
        'entrega',
        ['Recibe tu compra', 'Get your order'],
        [
          'Si compras como invitado, te la mandamos a tu domicilio en México. Cuando esté disponible, también puedes elegir «Recoger en persona (con cita)» en Lak Rincón Deli (Tlalpan, CDMX) y agendar por WhatsApp.',
          'If you buy as a guest, we ship to your address in Mexico. When available, you can also choose “Pick up in person (by appointment)” at Lak Rincón Deli (Tlalpan, Mexico City) and book on WhatsApp.',
        ],
        CHECKOUT,
      ),
      feature(
        'seguimiento',
        ['Sigue tu pedido', 'Track your order'],
        [
          'Sin cuenta, usa el enlace que te llega por correo. Con cuenta, revísalo en «Compras y ventas».',
          'Without an account, use the link we email you. With an account, check it under “Purchases & sales”.',
        ],
        link('/orders', 'Ver compras y ventas', 'See purchases & sales'),
      ),
    ],
  },
  {
    id: 'mazo',
    title: { es: 'Armar tu mazo', en: 'Build your deck' },
    features: [
      feature(
        'meta-decks',
        ['Meta Battle Decks', 'Meta Battle Decks'],
        [
          'Mira el top 20 de mazos del formato Standard, qué cartas tenemos de cada uno y a qué precio. Con «Agregar de jalón» pones en el carrito lo disponible.',
          'See the Standard format top 20 decks, which cards we have for each and at what price. “Add the whole deck” puts what is available in your cart.',
        ],
        link('/decks-meta', 'Ver los mazos', 'See the decks'),
      ),
      feature(
        'pegar-lista',
        ['Pega tu lista', 'Paste your list'],
        [
          'Pega tu lista en formato Limitless / TCG Live y te mostramos qué tenemos y a qué precio.',
          'Paste your list in Limitless / TCG Live format and we show you what we have and at what price.',
        ],
        link('/decks-meta/pegar', 'Pegar mi lista', 'Paste my list'),
      ),
    ],
  },
  {
    id: 'boveda',
    title: { es: 'Tu bóveda', en: 'Your vault' },
    features: [
      feature(
        'guardar',
        ['Guarda lo que compras', 'Keep what you buy'],
        [
          'Compra con tu cuenta y tus cartas se guardan en tu bóveda.',
          'Buy with your account and your cards are kept in your vault.',
        ],
        VAULT,
      ),
      feature(
        'valor',
        ['Mira el valor de tu colección', 'See what your collection is worth'],
        [
          'Consulta el valor de mercado de referencia de lo que tienes guardado y cómo se ha movido.',
          'Check the reference market value of what you have stored and how it has moved.',
        ],
        VAULT,
      ),
      feature(
        'master-set',
        ['Avanza tu master set', 'Track your master set'],
        [
          'En la pestaña «Master set» ves cuánto llevas de cada colección y qué huecos te faltan.',
          'The “Master set” tab shows how far along you are in each set and which slots are still empty.',
        ],
        VAULT,
      ),
      feature(
        'retiro',
        ['Pide tus cartas', 'Get your cards'],
        [
          'Junta tus cartas y pídelas en un solo envío con «Solicitar retiro». Cuando esté disponible, también puedes recogerlas en persona con cita.',
          'Gather your cards and get them in one parcel with “Request a withdrawal”. When available, you can also pick them up in person by appointment.',
        ],
        link('/shipments', 'Solicitar retiro', 'Request a withdrawal'),
      ),
    ],
  },
  {
    id: 'vender',
    title: { es: 'Vender', en: 'Sell' },
    features: [
      feature(
        'cotizar',
        ['Cotiza sin cuenta', 'Get a quote without an account'],
        [
          'Busca tus cartas NM y mira al momento lo que te pagamos hoy. Para mandar la solicitud necesitas una cuenta con correo verificado.',
          'Look up your NM cards and see right away what we pay today. To send the request you need an account with a verified email.',
        ],
        QUOTER,
      ),
      feature(
        'espanol-liga',
        ['Cartas en español y de liga', 'Spanish and league cards'],
        [
          'Si el cotizador avisa «Compramos cartas en inglés y en español», puedes cotizar las tuyas en español. Si también menciona el sello de liga, esas entran.',
          'If the quoter says “We buy cards in English and in Spanish”, you can quote your Spanish cards. If it also mentions the league stamp, those count too.',
        ],
        QUOTER,
      ),
      feature(
        'bounties',
        ['Top Bounties', 'Top Bounties'],
        [
          'Cuando haya cartas en esta lista, ves cuáles andamos buscando y lo que pagamos por cada una.',
          'When there are cards on this list, you see which ones we are looking for and what we pay for each.',
        ],
        QUOTER,
      ),
      feature(
        'guia-envio',
        ['Mándalas con nuestra guía', 'Send them with our label'],
        [
          'Si aceptas la oferta, te mandamos la guía de envío. Su costo se descuenta de lo que te pagamos y el monto va en la oferta, antes de que aceptes. No envíes nada antes de tener la guía.',
          'If you accept the offer, we send you the shipping label. Its cost is deducted from what we pay you, and the amount is in the offer before you accept. Do not ship anything before you have the label.',
        ],
        QUOTER,
      ),
      feature(
        'spei',
        ['Cobra por SPEI', 'Get paid by SPEI'],
        [
          'Recibimos y verificamos tus cartas, y te pagamos a una CLABE a tu nombre.',
          'We receive and verify your cards, then pay you to a CLABE account in your name.',
        ],
        QUOTER,
      ),
      feature(
        'vender-sellado',
        ['Vende producto sellado', 'Sell sealed product'],
        [
          `El sellado no entra al cotizador: manda fotos a ${PUBLIC_CONTACT_EMAIL} y lo cotizamos.`,
          `Sealed product is not in the quoter: email photos to ${PUBLIC_CONTACT_EMAIL} and we will quote it.`,
        ],
        link('/nosotros', 'Ver contacto', 'See contact details'),
      ),
    ],
  },
  {
    id: 'al-tanto',
    title: { es: 'Estar al tanto', en: 'Stay in the loop' },
    features: [
      feature(
        'deseos',
        ['Lista de deseos', 'Wishlist'],
        [
          'Guarda las cartas que buscas y te avisamos por correo cuando las consigamos. Necesitas cuenta y correo verificado.',
          'Save the cards you are looking for and we email you when we get them. You need an account and a verified email.',
        ],
        link('/account/wishlist', 'Ir a mi lista', 'Go to my wishlist'),
      ),
      feature(
        'guias',
        ['Guías', 'Guides'],
        [
          'Lee nuestras guías para coleccionistas.',
          'Read our collector guides (in Spanish).',
        ],
        link('/guias', 'Ver guías', 'See the guides'),
      ),
      feature(
        'card-show',
        ['Card Show CDMX', 'Card Show CDMX'],
        [
          'Consulta las fechas y deja tu correo para que te avisemos.',
          'Check the dates and leave your email so we can let you know (page in Spanish).',
        ],
        link('/card-show', 'Ver el Card Show', 'See the Card Show', true),
      ),
      feature(
        'factura',
        ['Factura y contacto', 'Invoices and contact'],
        [
          `Para tu factura (CFDI), manda tus datos fiscales a ${INVOICE_EMAIL} después de pagar, citando tu pedido. En contacto ves cómo escribirnos.`,
          `For a CFDI invoice, email your tax details to ${INVOICE_EMAIL} after paying, quoting your order. The contact page shows how to reach us.`,
        ],
        link('/nosotros', 'Quiénes somos y contacto', 'About us & contact'),
      ),
    ],
  },
];

/** §CREDITO-TIENDA · vender: elegir crédito al aceptar la oferta. */
const creditToSell = (pct: number): GuideFeature =>
  feature(
    'cobra-credito',
    ['Cobra en crédito en tienda', 'Get paid in store credit'],
    [
      [
        'Al aceptar la oferta eliges transferencia o crédito en tienda.',
        ...(pct > 0 ? [`En crédito recibes hasta ${pct} % más; el monto exacto lo ves en tu oferta.`] : []),
        'El crédito no vence y no se cambia por dinero.',
      ].join(' '),
      [
        'When you accept the offer you choose bank transfer or store credit.',
        ...(pct > 0 ? [`In store credit you get up to ${pct}% more; you will see the exact amount in your offer.`] : []),
        'Store credit never expires and can’t be exchanged for cash.',
      ].join(' '),
    ],
    QUOTER,
  );

/** §CREDITO-TIENDA · comprar: gastar el crédito, con cuenta. */
const CREDIT_TO_BUY = feature(
  'usa-credito',
  ['Usa tu crédito al pagar', 'Pay with your store credit'],
  [
    'Si tienes crédito en tienda, entra a tu cuenta y al pagar marca «Usar mi crédito»; ahí ves a qué aplica. No cubre envío ni se combina con códigos de descuento.',
    'If you have store credit, sign in and tick “Use my store credit” when you pay; you see there what it applies to. It doesn’t cover shipping and can’t be combined with discount codes.',
  ],
  CHECKOUT,
);

/** Con el crédito encendido, «Cobra por SPEI» es solo una de las dos formas de cobro. */
const SPEI_WITH_CREDIT: Text = {
  es: 'Recibimos y verificamos tus cartas. Si eliges transferencia, te pagamos a una CLABE a tu nombre.',
  en: 'We receive and verify your cards. If you choose bank transfer, we pay you to a CLABE account in your name.',
};

/** La guía de hoy. `creditBonusPct` = `quote-policy.storeCredit.bonusPct`; `null` = crédito apagado o sin saberse. */
export function guideGroups(creditBonusPct: number | null): readonly GuideGroup[] {
  if (creditBonusPct === null) return GUIDE_GROUPS;
  const after = (list: readonly GuideFeature[], id: string, added: GuideFeature) =>
    list.flatMap((f) => (f.id === id ? [f, added] : [f]));
  return GUIDE_GROUPS.map((g) => {
    if (g.id === 'comprar') return { ...g, features: after(g.features, 'tarjeta', CREDIT_TO_BUY) };
    if (g.id !== 'vender') return g;
    const features = g.features.map((f) => (f.id === 'spei' ? { ...f, body: SPEI_WITH_CREDIT } : f));
    return { ...g, features: after(features, 'spei', creditToSell(creditBonusPct)) };
  });
}
