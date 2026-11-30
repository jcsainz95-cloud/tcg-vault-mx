import { ConfigService } from '@nestjs/config';
import { join } from 'path';
import * as templates from '../src/modules/buylist/buylist-mail.templates';
// ⚠️ SOLO LECTURA: `mail/` es del stream «Cuentas y acceso». ML-2 barre sus dos correos, no los toca.
import * as accountTemplates from '../src/modules/mail/mail.templates';
import { MailMessage, MailPort } from '../src/modules/mail/mail.port';
import { BuylistService } from '../src/modules/buylist/buylist.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { codigoDeFichero } from './helpers/codigo-de-fichero';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { UsersService } from '../src/modules/users/users.service';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { DEFAULT_PRICING_CURVE } from '../src/common/pricing-curve';
import { SettingKey } from '../src/modules/settings/settings.constants';
import { variantKey } from '../src/common/variant-key';

/**
 * ⭐ **Anclas de no-vacuidad POR CONTENIDO** para `buylist-mail.templates.ts` (techlead, 2026-09-14).
 * Aquí vivía el algoritmo v1 de `stripComments` —regex global de bloques, luego colas de línea— que
 * **se queda ciego a trozos**: basta un comentario de línea (o una cadena) con la apertura de bloque
 * para que se trague el código hasta el siguiente cierre. Este fichero **hoy** no tiene ninguna
 * (medido con barrido mecanístico sobre `src/`: las siete que sí existen viven en `mail-shell.ts`,
 * `pricing.controller.ts`, `uploads.service.ts`, `guest-checkout.service.ts`, `error-codes.ts`,
 * `mail.templates.ts` y `guest-order.templates.ts`) — pero está **a un comentario** de tenerla, y
 * estos `it` son aserciones de AUSENCIA: sobre un texto mutilado salen **verdes por ceguera**.
 * ⛔ Las anclas NO son «el texto no está vacío»: son **las tres plantillas repartidas por el
 * fichero** — principio, medio y final —, que es lo único que detecta la ceguera PARCIAL.
 */
const ANCLAS_PLANTILLAS = [
  'export function sellItemRejectedTemplate',
  'export function sellOfferTemplate',
  'export function sellOfferReminderTemplate',
];

/**
 * ⚠️⚠️ v1.54 · **B-1 — LO PROHIBIDO SE BUSCA EN LOS CINCO CORREOS, NO EN CUATRO.**
 *
 * ### El defecto que este spec ancla
 * El **correo 1 (la oferta)** le mandaba al vendedor **su domicilio completo** interpolado:
 * `Sale desde: Av. E2E 123, Centro, CDMX, CDMX, 01000`. Salía del snapshot de la solicitud, en las
 * dos mitades del cuerpo (HTML y texto plano).
 *
 * `PROJECT.md` §P.3 lo prohíbe en la misma frase que la CLABE, y lo dice **dos veces**:
 * > *«**Aplica a los cinco, sin excepción** … nada de **CLABE** (ni enmascarada), nada de **datos de
 * > terceros**, nada de **otras solicitudes**, nada de **cifras internas de la mesa** … y **nada de
 * > domicilio**. **La regla nunca dependió del número.**»*
 *
 * Y el **criterio 173(h)** dice **cómo se verifica**, que es lo que da forma a este archivo:
 * > *«se verifica buscando esos datos **en los cinco, no en cuatro**».*
 *
 * ### Por qué la suite no lo vio (y qué se hace distinto aquí)
 * Los dos specs que tocaban la plantilla pasaban **`pickupAddressLine: null` como fixture**. Un
 * fixture **no es una aserción**: apagaba el bloque en vez de mirarlo, así que 3 420 tests podían
 * estar en verde con el domicilio dentro. Aquí:
 *
 * 1. **Se busca en LOS CINCO** —no en el que se arregló—, en `subject`, `html` y `text`, en **es** y
 *    **en**. Un correo nuevo que filtre el dato cae aquí aunque nadie se acuerde de este archivo.
 * 2. **El registro es EXHAUSTIVO sobre los exports del módulo**: cualquier plantilla nueva **rompe
 *    este spec** hasta que alguien la clasifique (ciclo / fuera del ciclo). *El agujero no se cierra
 *    tapando el que apareció, sino haciendo obligatorio clasificar el siguiente.*
 * 3. **Se verifica el PRODUCTOR, no solo la plantilla**: la oferta se emite de verdad, con un
 *    `pickupAddressSnapshot` lleno, y se lee el correo que salió por el puerto. Ahí es donde el dato
 *    se inyectaba.
 * 4. **Se comprueba que el detector detecta** (`(4)`): una aserción de ausencia que no sabe
 *    reconocer la presencia no vale nada.
 */

const pii = new PiiCryptoService(new ConfigService({}));

// =============================================================================================
// LOS DATOS PROHIBIDOS. Valores centinela: si alguno aparece en un correo, es que ese dato viajó.
// La lista es la del criterio 173(h), completa y en su orden.
// =============================================================================================
const DOMICILIO = {
  line1: 'Av. E2E 123',
  line2: 'Interior 4B',
  neighborhood: 'Centro',
  city: 'CDMX',
  state: 'CDMX',
  postalCode: '01000',
  phone: '+52 55 1234 5678',
};
const CLABE = '012345678901234567';
const CLABE_ENMASCARADA = '****4567';
const TERCERO = { name: 'Misty Waterflower', email: 'misty@cerulean.mx' };
const OTRA_SOLICITUD = { folio: 'sr-OTRA-99', montoTexto: '$ 7,777.00' };
const CIFRA_DE_LA_MESA = {
  posicion: 'stock: 8',
  sugerencia: 'do_not_buy',
  tope: 'variantPositionCap',
};

const PROHIBIDOS: { etiqueta: string; aguja: string }[] = [
  // (1) DOMICILIO — el hallazgo B-1. Cada parte por separado: media dirección sigue siendo dirección.
  ...Object.entries(DOMICILIO).map(([k, v]) => ({ etiqueta: `domicilio.${k}`, aguja: v })),
  // (2) CLABE, **ni enmascarada**.
  { etiqueta: 'clabe', aguja: CLABE },
  { etiqueta: 'clabe enmascarada', aguja: CLABE_ENMASCARADA },
  // (3) datos de TERCEROS.
  { etiqueta: 'tercero.nombre', aguja: TERCERO.name },
  { etiqueta: 'tercero.email', aguja: TERCERO.email },
  // (4) montos de OTRAS solicitudes.
  { etiqueta: 'otra solicitud (folio)', aguja: OTRA_SOLICITUD.folio },
  { etiqueta: 'otra solicitud (monto)', aguja: OTRA_SOLICITUD.montoTexto },
  // (5) cifras INTERNAS de la mesa (posición, sugerencia, topes).
  ...Object.entries(CIFRA_DE_LA_MESA).map(([k, v]) => ({ etiqueta: `mesa.${k}`, aguja: v })),
];

/** Devuelve las etiquetas de lo prohibido que aparece en el texto. Vacío ⇒ limpio. */
function prohibidosEn(...partes: string[]): string[] {
  const cuerpo = partes.join('\n');
  return PROHIBIDOS.filter((p) => cuerpo.includes(p.aguja)).map((p) => p.etiqueta);
}

const NOMBRE = 'Ash Ketchum';
const FOLIO = 'sr-1';
const LOCALES = ['es', 'en'] as const;

// =============================================================================================
// EL REGISTRO DE LOS CINCO. Cada entrada RENDERIZA el correo real, con todos sus canales llenos.
// =============================================================================================
type Renderizador = (locale: string) => MailMessage[];

const CICLO: Record<string, Renderizador> = {
  '1 · oferta': (locale) => [
    templates.sellOfferTemplate(
      {
        folio: FOLIO,
        lines: [
          {
            cardName: 'Charizard VMAX',
            setName: 'Darkness Ablaze',
            cardNumber: '020',
            finish: 'normal',
            offeredPriceCents: 42000,
          },
          {
            cardName: 'Pikachu V',
            setName: 'Vivid Voltage',
            cardNumber: '043',
            finish: 'reverse_holo',
            offeredPriceCents: null,
          },
        ],
        grossCents: 42000,
        shippingFeeCents: 18000,
        netCents: 24000,
        acceptDeadlineAt: new Date('2026-08-12T15:00:00Z'),
        portalUrl: 'https://app.example.mx/es/buylist/requests/sr-1',
      },
      NOMBRE,
      locale,
    ),
  ],
  // El 2 tiene DOS variantes (aceptar / enviar) y son el mismo correo: se barren las dos.
  '2 · recordatorio': (locale) =>
    (['accept', 'ship'] as const).map((kind) =>
      templates.sellOfferReminderTemplate(
        {
          kind,
          folio: FOLIO,
          buyLineCount: 3,
          netCents: 24000,
          deadlineAt: new Date('2026-08-12T15:00:00Z'),
          carrier: 'Estafeta',
          trackingNumber: '1234567890',
          portalUrl: 'https://app.example.mx/es/buylist/requests/sr-1',
        },
        NOMBRE,
        locale,
      ),
    ),
  // El 3 también: «no respondiste» y «no enviaste» son el mismo correo con otro copy de plazo.
  '3 · expiración': (locale) =>
    (['no_response', 'not_shipped'] as const).map((kind) =>
      templates.sellRequestExpiredTemplate(
        {
          kind,
          folio: FOLIO,
          closedAt: new Date('2026-08-12T15:00:00Z'),
          portalUrl: 'https://app.example.mx/es/buylist/requests/sr-1',
        },
        NOMBRE,
        locale,
      ),
    ),
  '4 · no procederemos': (locale) => [
    templates.sellRequestNotPursuedTemplate(
      { folio: FOLIO, portalUrl: 'https://app.example.mx/es/buylist/requests/sr-1' },
      NOMBRE,
      locale,
    ),
  ],
  '5 · cancelamos la oferta': (locale) => [
    templates.sellOfferCancelledTemplate(
      {
        folio: FOLIO,
        offerSentAt: new Date('2026-08-10T15:00:00Z'),
        portalUrl: 'https://app.example.mx/es/buylist/requests/sr-1',
      },
      NOMBRE,
      locale,
    ),
  ],
};

/**
 * Plantillas del módulo que **NO** son del ciclo. Están declaradas —y no simplemente ignoradas—
 * porque la exhaustividad de abajo exige clasificar **todo** lo que exporte el módulo.
 * ⚠️ **v3.8 · ML-2:** «fuera del ciclo» ya no significa «fuera del barrido». Sigue sin ser del ciclo
 * —eso es un hecho de producto— pero **lo prohibido se le busca igual**, en `(2-bis)`: la lista de
 * los cinco es de *«todo correo que salga de este fichero»*, no de los cinco correos del ciclo.
 */
// v1.82 · PNL-4: el correo 29 (`sellItemsRejectedTemplate`) es el hermano en plural del 4 — misma clase
// (aviso de verificación, sin montos), mismo lado. Su contenido lo fija ML-24 (`buylist.items-rejected-mail.spec.ts`).
// 💰 rev BSD-1 (§BSD.8.1): BSD-M1 (`sellRequestNotContinuedTemplate`) cierra una `aceptada` sin culpa — no es uno de los
// cinco del ciclo de oferta. Su lista de prohibidos (más estricta: ni guía, ni plazo, ni días) la fija BSD-B21
// (`bsd.b3-mails.spec.ts`).
const FUERA_DEL_CICLO = ['sellItemRejectedTemplate', 'sellItemsRejectedTemplate', 'sellRequestNotContinuedTemplate', 'sellRequestReopenedTemplate'];

// =============================================================================================
describe('⚠️ (1) el conteo es CINCO, y la lista se cierra sola', () => {
  it('el registro tiene exactamente los cinco correos obligatorios del ciclo', () => {
    expect(Object.keys(CICLO)).toHaveLength(5);
  });

  it('⚠️ EXHAUSTIVIDAD: toda plantilla del módulo está clasificada (ciclo o fuera del ciclo)', () => {
    // Ésta es la aserción que impide que el agujero se repita: quien añada un `sexoTemplate` a este
    // módulo **rompe este test** hasta que decida si es del ciclo (y entonces lo barre lo prohibido)
    // o no lo es. *No se cierra tapando el correo que apareció; se cierra obligando a clasificar el
    // siguiente.*
    const exportadas = Object.entries(templates)
      .filter(([k, v]) => typeof v === 'function' && k.endsWith('Template'))
      .map(([k]) => k)
      .sort();
    const clasificadas = [
      'sellOfferTemplate',
      'sellOfferReminderTemplate',
      'sellRequestExpiredTemplate',
      'sellRequestNotPursuedTemplate',
      'sellOfferCancelledTemplate',
      ...FUERA_DEL_CICLO,
    ].sort();
    expect(exportadas).toEqual(clasificadas);
  });
});

// =============================================================================================
describe('⚠️⚠️ (2) LO PROHIBIDO, BUSCADO EN LOS CINCO (criterio 173h)', () => {
  for (const [correo, render] of Object.entries(CICLO)) {
    for (const locale of LOCALES) {
      it(`correo ${correo} [${locale}] no lleva domicilio, CLABE, terceros, otras solicitudes ni cifras de la mesa`, () => {
        for (const msg of render(locale)) {
          expect(prohibidosEn(msg.subject, msg.html, msg.text)).toEqual([]);
        }
      });
    }
  }

  it('⚠️ y el DOMICILIO en particular: ni una de sus partes, en ninguno de los cinco', () => {
    // Redundante con el barrido de arriba **a propósito**: es el dato del hallazgo, y el que la
    // regla nombra dos veces. Si alguien reduce la lista de prohibidos, esta aserción sigue en pie.
    const encontrados: string[] = [];
    for (const [correo, render] of Object.entries(CICLO)) {
      for (const locale of LOCALES) {
        for (const msg of render(locale)) {
          const cuerpo = [msg.subject, msg.html, msg.text].join('\n');
          for (const [campo, valor] of Object.entries(DOMICILIO)) {
            if (cuerpo.includes(valor)) encontrados.push(`${correo} [${locale}] → ${campo}`);
          }
        }
      }
    }
    expect(encontrados).toEqual([]);
  });

  it('el aviso ÚTIL sobre la dirección se conserva (se retiró el dato, no la advertencia)', () => {
    // La razón por la que el domicilio estaba ahí era buena —que el vendedor corrija una dirección
    // vieja ANTES de aceptar, porque después ya compramos la etiqueta con ella—. Eso se conserva sin
    // el dato: se consulta en la cuenta, que es superficie autenticada.
    const es = CICLO['1 · oferta']('es')[0];
    expect(es.text).toContain('corrígela antes de aceptar');
    const en = CICLO['1 · oferta']('en')[0];
    expect(en.text).toContain('correct it before accepting');
  });
});

// =============================================================================================
/**
 * ⚠️⚠️ **(2-bis) ML-2 (`DESIGN_SYSTEM §31.14`) — LA EXTENSIÓN, Y LA EXTENSIÓN ES EL CANDADO.**
 *
 * El barrido de arriba mira **los cinco del ciclo**. §31 rediseña **los ocho**, y el rediseño es
 * **el momento exacto en que se cuela uno de los cinco prohibidos**, porque se toca cada plantilla a
 * la vez. Se amplía en dos ejes, que son los que pide ML-2:
 *
 * **(a) Entran los tres que faltaban.** `sellItemRejectedTemplate` sigue **fuera del ciclo** —no lo
 * es— pero **la lista de los cinco es de «todo correo que salga de este fichero»**, según la cabecera
 * del propio módulo; y los **dos de `mail/`** (verificar correo y restablecer contraseña) salen del
 * mismo producto al mismo buzón. ⚠️ Se **leen**, no se tocan: son de otro work stream (§31.15).
 *
 * **(b) ⭐ El barrido corre TAMBIÉN sobre la parte de TEXTO PLANO, sola.** Es donde se caza barato:
 * **sin etiquetas, un domicilio o una CLABE no se pueden esconder entre atributos** — ni en un
 * `alt`, ni en un `title`, ni en un `href`. *La versión de texto es el candado más barato de los
 * cinco prohibidos (§31.12).*
 */
const TODO_CORREO: Record<string, Renderizador> = {
  ...CICLO,
  'fuera del ciclo · carta no aceptada': (locale) => [
    templates.sellItemRejectedTemplate(
      {
        // v3.8 · §31.6b — el correo 4 ya lleva folio en el eyebrow: el barrido lo ve con él puesto.
        folio: FOLIO,
        cardName: 'Snorlax V',
        setName: 'Sword & Shield',
        cardNumber: '141/202',
        finish: 'reverse_holo',
        reason: 'No llegó en Near Mint',
        returnDeadlineAt: new Date('2026-09-16T18:00:00Z'),
        abandonDeadlineAt: new Date('2026-10-16T18:00:00Z'),
      },
      NOMBRE,
      locale,
    ),
  ],
  'cuentas · verificar correo': (locale) => [
    accountTemplates.emailVerificationTemplate('https://tcghunt.mx/es/verify?token=t', NOMBRE, locale),
  ],
  'cuentas · restablecer contraseña': (locale) => [
    accountTemplates.passwordResetTemplate('https://tcghunt.mx/es/reset?token=t', NOMBRE, locale),
  ],
};

describe('⚠️⚠️ (2-bis) ML-2 — lo prohibido, barrido en LOS OCHO y también en el texto plano', () => {
  it('el registro son los OCHO: los cinco del ciclo, el rechazo de ítem y los dos de cuentas', () => {
    expect(Object.keys(TODO_CORREO)).toHaveLength(8);
  });

  for (const [correo, render] of Object.entries(TODO_CORREO)) {
    for (const locale of LOCALES) {
      it(`${correo} [${locale}]: limpio en subject + html + text`, () => {
        for (const msg of render(locale)) {
          expect(prohibidosEn(msg.subject, msg.html, msg.text)).toEqual([]);
        }
      });

      it(`⭐ ${correo} [${locale}]: limpio en la parte de TEXTO PLANO, donde nada se esconde`, () => {
        for (const msg of render(locale)) {
          expect(prohibidosEn(msg.text)).toEqual([]);
        }
      });
    }
  }

  /**
   * ⭐⭐ **(2-ter) LAS DOS SUPERFICIES QUE EL REDISEÑO AÑADIÓ, barridas por su nombre.**
   *
   * Montar los correos 2–6 sobre el esqueleto de §31 les añade **dos superficies que antes no
   * existían** y que **ninguna revisión visual puede mirar**:
   * - el **preheader** (§31.6a), que va en un `<div>` oculto y es **lo primero que lee la bandeja**;
   * - la **banda de tinta del pie** (§31.6h), que es la única superficie ya invertida del correo.
   *
   * El barrido de `(2-bis)` las cubre —están dentro del `html`— pero **no las nombra**, y una lista de
   * prohibidos vale lo que vale su capacidad de decir *dónde* miró. Aquí se aíslan y se barren solas,
   * que es la misma disciplina por la que ML-2 barre la parte de texto plano aparte: **sin etiquetas
   * alrededor, un domicilio no se puede esconder entre atributos.**
   */
  const preheaderDe = (html: string) =>
    (/<div style="display:none[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '').replace(
      /(&zwnj;|&nbsp;)+/g,
      '',
    );
  const pieDe = (html: string) => html.slice(html.lastIndexOf('padding:28px'));

  for (const [correo, render] of Object.entries(TODO_CORREO)) {
    for (const locale of LOCALES) {
      it(`⭐ ${correo} [${locale}]: limpio en el PREHEADER oculto y en la BANDA DE TINTA del pie`, () => {
        for (const msg of render(locale)) {
          expect(prohibidosEn(preheaderDe(msg.html))).toEqual([]);
          expect(prohibidosEn(pieDe(msg.html))).toEqual([]);
        }
      });
    }
  }

  it('⚠️ CONTROL: las dos superficies EXISTEN en los seis migrados (un barrido sobre la nada no vale)', () => {
    // Una aserción de ausencia sobre una cadena vacía pasa siempre. Los seis correos de buylist ya
    // están migrados ⇒ los dos extractores tienen que devolver algo en los doce renders.
    for (const clave of Object.keys(CICLO).concat('fuera del ciclo · carta no aceptada')) {
      for (const locale of LOCALES) {
        for (const msg of TODO_CORREO[clave](locale)) {
          expect(preheaderDe(msg.html).length).toBeGreaterThanOrEqual(40);
          expect(pieDe(msg.html)).toContain('TCG HUNT');
        }
      }
    }
  });

  it('⚠️ CONTROL NEGATIVO: el barrido no se pasa de listo — el rechazo conserva lo suyo', () => {
    // Un barrido que borrara información legítima «por si acaso» sería peor que el defecto. El correo
    // del ítem rechazado **debe** seguir llevando sus DOS plazos y su canal de coordinación: son
    // exactamente lo que el vendedor necesita para decidir entre devolución y abandono.
    const [es] = TODO_CORREO['fuera del ciclo · carta no aceptada']('es');
    expect(es.text).toMatch(/Devoluci[óo]n/);
    expect(es.text).toMatch(/Abandono/);
    expect(es.text).toContain('@'); // el canal de coordinación (buzón de soporte)
    expect(es.text).toMatch(/2026/); // los dos plazos, con fecha
    const [en] = TODO_CORREO['fuera del ciclo · carta no aceptada']('en');
    expect(en.text).toMatch(/Return/);
    expect(en.text).toMatch(/Abandonment/);
  });
});

// =============================================================================================
/**
 * ⚠️⚠️ **(3) LOS PRODUCTORES — se emiten los correos DE VERDAD y se lee lo que salió por el puerto.**
 *
 * ### Por qué este bloque cubre TRES correos y no uno (QA, gate de v1.55)
 * El barrido de arriba renderiza las **plantillas** con parámetros de fixture. Eso es exactamente la
 * forma que **dejó vivir el hallazgo original 3 420 tests**: los specs pasaban
 * `pickupAddressLine: null` y el bloque se apagaba en vez de mirarse. **Un fixture no es una
 * aserción** — la aserción es *«el servicio, con el snapshot CARGADO en el scope, no lo mete en el
 * cuerpo»*.
 *
 * QA lo demostró **por mutación** sobre una copia desechable:
 * - **Mutación A** (reintroducir la fuga original en el correo 1): **ni compila** — `TS2345`, el campo
 *   salió del tipo. El arreglo estructural aguanta.
 * - **⚠️ Mutación B**: añadir a `sellOfferCancelledTemplate` (correo 5) un campo **opcional**
 *   interpolado en el cuerpo **compilaba y pasaba los 18 tests**. El reparto de protección no era
 *   uniforme, y el hueco estaba justo donde el snapshot está en scope.
 *
 * ### El reparto, dicho explícitamente (es la razón de que sean estos tres)
 * | Correo | Productor | Snapshot en scope | Cobertura |
 * |---|---|---|---|
 * | **1** oferta | `adminOffer` (servicio) | **sí** | tipo + **productor** + escaneo |
 * | **2** recordatorio | barrido | **no** | seguro **por construcción** + escaneo |
 * | **3** expiración | barrido | **no** | seguro **por construcción** + escaneo |
 * | **4** no procederemos | `adminDecline` (servicio) **y** barrido | **sí** en el servicio | tipo + **productor** + escaneo |
 * | **5** cancelamos | `adminOfferCancel` (servicio) | **sí** | tipo + **productor** + escaneo |
 *
 * Los correos **2 y 3** no ganan test de productor porque **no lo necesitan**: su único emisor es
 * `buylist-sweep.service.ts`, que **nunca carga el snapshot**. Eso no se afirma de palabra — se
 * comprueba estructuralmente en `(3-bis)`, y el día que el barrido lo cargue, ese test cae y hay que
 * escribirles su productor.
 */
describe('⚠️⚠️ (3) LOS PRODUCTORES: se emiten los correos REALES y se lee lo que salió por el puerto', () => {
  const card = {
    id: 'card-1',
    name: 'Charizard VMAX',
    number: '020',
    rarity: 'Rare Holo',
    rarityCanonical: 'rare',
    subtypes: null,
    availableFinishes: ['normal'],
    set: { id: 'swsh3', name: 'Darkness Ablaze' },
  };

  /**
   * Un servicio con **el snapshot de dirección COMPLETO** en la fila y la CLABE cifrada en KYC: los
   * dos datos que, de colarse, este spec ve. `escenario` fija la esquina del ciclo desde la que se
   * emite cada correo.
   */
  function servicio(escenario: {
    status: string;
    offerState: string | null;
    offerSentAt?: Date | null;
  }) {
    const items = [
      {
        id: 'it-1',
        sellRequestId: 'sr-1',
        cardId: 'card-1',
        card,
        productType: 'raw' as const,
        rawCondition: 'NM' as const,
        finish: 'normal' as const,
        cardProductId: null,
        quotedPriceCents: 90000,
        approvedPriceCents: null,
        itemStatus: 'cotizada',
        inventoryItemId: null,
        offerDecision: null as string | null,
        offeredPriceCents: null as number | null,
        offerDerivedPriceCents: null as number | null,
        offerOverrideReason: null as string | null,
      },
    ];
    const request: Record<string, unknown> = {
      id: 'sr-1',
      userId: 'u-1',
      user: { id: 'u-1', name: NOMBRE, email: 'ash@example.mx', locale: 'es' },
      status: escenario.status,
      offerState: escenario.offerState,
      closedAt: null,
      quotedTotalCents: 90000,
      approvedTotalCents: null,
      createdAt: new Date('2026-08-01T00:00:00Z'),
      // ⚠️ EL SNAPSHOT COMPLETO. Éste es el dato que se colaba al correo.
      pickupAddressSnapshot: { ...DOMICILIO },
      offerSentAt: escenario.offerSentAt ?? null,
      offerAcceptDeadlineAt: null,
      offerGrossCents: null,
      offerShippingFeeCents: null,
      offerNetCents: null,
      offerIssueClockStartedAt: null,
      offerReissueCount: 0,
      offerCancelledAt: null,
      offerSentCancelledAt: null,
      expiredReason: null,
      declinedBy: null,
      shipmentTrackingNumber: null,
      guideCancellationDoneAt: null,
      ineRequired: false,
      ineProvided: false,
    };

    const prisma: any = {
      sellRequest: {
        findUnique: jest.fn(async () => ({ ...request, items: items.map((i) => ({ ...i })) })),
        updateMany: jest.fn(async ({ data }: any) => {
          Object.assign(request, data);
          return { count: 1 };
        }),
        findMany: jest.fn(async () => []),
      },
      sellRequestItem: {
        findMany: jest.fn(async () => []),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const ids: string[] = where?.id?.in ?? (where?.id ? [where.id] : items.map((i) => i.id));
          for (const it of items) if (ids.includes(it.id)) Object.assign(it, data);
          return { count: ids.length };
        }),
        aggregate: jest.fn(async () => ({
          _sum: { approvedPriceCents: null },
          _count: { approvedPriceCents: 0 },
        })),
      },
      // La CLABE del vendedor existe y está cifrada: si algún día un correo la tocara, el barrido de
      // prohibidos la vería.
      kycProfile: {
        findUnique: jest.fn(async () => ({ userId: 'u-1', clabeEnc: pii.encrypt(CLABE) })),
      },
      inventoryItem: { groupBy: jest.fn(async () => []) },
      $queryRaw: jest.fn(async () => []),
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };

    const pricing = {
      loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
      gradeKeyFor: jest.fn(PricingService.prototype.gradeKeyFor),
      getVariantOverridesBatch: jest.fn(async () => new Map()),
      getReferencesBatch: jest.fn(async (list: any[]) => {
        const m = new Map<string, unknown>();
        for (const i of list) m.set(variantKey(i), { status: 'priced', referenceMxnCents: 200000 });
        return m;
      }),
      findCardProductsByTcgIds: jest.fn(async () => new Map()),
      getReferencesByCardProductBatch: jest.fn(async () => new Map()),
    };
    const DIALS: Record<string, number> = {
      [SettingKey.BUYLIST_SHIPPING_FEE_CENTS]: 18000,
      // v1.58 · §M5-A (BL-38) — los tres diales AML/INE que `adminOffer` lee desde v1.58. Van con sus
      // DEFAULTS reales: sin ellos el doble devuelve `0` y **toda** oferta rebotaría con `422`.
      [SettingKey.BUYLIST_CAP_PER_REQUEST_CENTS]: 300000,
      [SettingKey.BUYLIST_CAP_PER_MONTH_CENTS]: 1000000,
      [SettingKey.INE_THRESHOLD_CENTS]: 300000,
      [SettingKey.BUYLIST_MINIMUM_OFFER_NET_CENTS]: 20000,
      [SettingKey.BUYLIST_OFFER_ACCEPT_DEADLINE_BUSINESS_DAYS]: 2,
      [SettingKey.BUYLIST_OFFER_ISSUE_DEADLINE_BUSINESS_DAYS]: 7,
      [SettingKey.BUYLIST_OFFER_REISSUE_ALERT_COUNT]: 2,
    };
    const settings = { getNumber: jest.fn(async (k: any) => DIALS[k as string] ?? 0) };
    const enviados: MailMessage[] = [];
    const mail: MailPort = {
      send: jest.fn(async (msg: MailMessage) => {
        enviados.push(msg);
        return { id: 'm1' };
      }),
    };
    const svc = new BuylistService(
      prisma as PrismaService,
      pricing as unknown as PricingService,
      settings as unknown as SettingsService,
      {} as UsersService,
      pii,
      mail,
    );
    return { svc, enviados, request, items };
  }

  const ACTOR = { id: 'sa-1', role: 'super_admin' as never };

  /**
   * ⚠️ **Los TRES productores que tienen el snapshot en scope.** Cada entrada ejecuta el endpoint de
   * verdad y devuelve **el correo que salió por `MAIL_PORT`** — no el que devuelve la plantilla.
   */
  const PRODUCTORES: { correo: string; emitir: () => Promise<MailMessage> }[] = [
    {
      correo: '1 · LA OFERTA (POST …/offer)',
      emitir: async () => {
        const { svc, enviados } = servicio({ status: 'cotizada', offerState: null });
        await svc.adminOffer('sr-1', ACTOR, [{ itemId: 'it-1', decision: 'buy' }]);
        expect(enviados).toHaveLength(1);
        return enviados[0];
      },
    },
    {
      correo: '4 · NO PROCEDEREMOS (POST …/decline)',
      emitir: async () => {
        const { svc, enviados } = servicio({ status: 'cotizada', offerState: null });
        await svc.adminDecline('sr-1', ACTOR);
        expect(enviados).toHaveLength(1);
        return enviados[0];
      },
    },
    {
      correo: '5 · CANCELAMOS LA OFERTA (POST …/offer/cancel)',
      emitir: async () => {
        const { svc, enviados } = servicio({
          status: 'ofertada',
          offerState: 'sent',
          offerSentAt: new Date('2026-08-10T15:00:00Z'),
        });
        await svc.adminOfferCancel('sr-1', ACTOR, 'me equivoqué en un número');
        expect(enviados).toHaveLength(1);
        return enviados[0];
      },
    },
  ];

  for (const { correo, emitir } of PRODUCTORES) {
    it(`⚠️ el correo ${correo} REALMENTE emitido no lleva NADA del snapshot de dirección`, async () => {
      const msg = await emitir();
      expect(prohibidosEn(msg.subject, msg.html, msg.text)).toEqual([]);
    });
  }

  it('⚠️ EXHAUSTIVIDAD DEL REPARTO: todo correo del ciclo tiene productor propio o razón estructural', () => {
    // La misma disciplina que `(1)`: no se cierra el hueco tapando el correo que apareció, se cierra
    // obligando a clasificar el siguiente. Un correo nuevo del ciclo **rompe este test** hasta que
    // alguien diga si su productor carga el snapshot (⇒ test de productor) o no (⇒ razón estructural,
    // verificada en `(3-bis)`).
    const conProductor = PRODUCTORES.map((p) => p.correo.split(' · ')[0]).sort();
    const porConstruccion = ['2', '3']; // único emisor: el barrido, que no carga el snapshot
    expect([...conProductor, ...porConstruccion].sort()).toEqual(Object.keys(CICLO).map((k) => k.split(' · ')[0]).sort());
  });

  it('y sí llevan lo que les corresponde: el 1 los tres montos, el 4 sin cifras, el 5 sin plazos', async () => {
    // Contrapeso deliberado: un correo VACÍO también pasaría el barrido de PII. Esto comprueba que
    // lo que se quitó fue el domicilio y **no** la información que cada correo debe llevar.
    const oferta = await PRODUCTORES[0].emitir();
    expect(oferta.text).toContain('Valor de las cartas');
    expect(oferta.text).toContain('Envío que ponemos nosotros');
    expect(oferta.text).toContain('SE TE DEPOSITAN');

    const noProcede = await PRODUCTORES[1].emitir();
    expect(noProcede.text).toMatch(/no vamos a proceder/i);
    expect(noProcede.text).not.toMatch(/MX\$/); // el 4 tiene PROHIBIDO cualquier monto

    const cancelada = await PRODUCTORES[2].emitir();
    expect(cancelada.text).toMatch(/la cancelamos nosotros/i);
    expect(cancelada.text).not.toMatch(/venci[óo]|vence/i); // no venció nada: cancelamos NOSOTROS
    expect(cancelada.text).not.toMatch(/MX\$/);
  });
});

// =============================================================================================
describe('⚠️ (3-bis) los correos 2 y 3 son seguros POR CONSTRUCCIÓN, y eso se comprueba', () => {
  it('⚠️ el barrido —su ÚNICO productor— no nombra el snapshot de dirección (código, sin comentarios)', () => {
    // Es la razón por la que 2 y 3 no llevan test de productor. **No es una afirmación de prosa:** si
    // alguien hace que el barrido cargue `pickupAddressSnapshot`, este test cae y hay que escribirles
    // su productor —o quitar el dato—. La misma disciplina de `(4)`, aplicada al otro emisor.
    const ruta = join(__dirname, '..', 'src', 'jobs', 'buylist-sweep.service.ts');
    const codigo = codigoDeFichero(ruta, ['export class BuylistSweepJobService']);
    for (const campo of ['pickupAddress', 'postalCode', 'neighborhood', 'clabe']) {
      expect(codigo.toLowerCase()).not.toContain(campo.toLowerCase());
    }
  });
});

// =============================================================================================
describe('⚠️ (4) el detector detecta, y el módulo no sabe componer una dirección', () => {
  it('una aserción de ausencia que no reconoce la presencia no vale nada', () => {
    const fuga = `Sale desde: ${DOMICILIO.line1}, ${DOMICILIO.neighborhood}, ${DOMICILIO.postalCode}`;
    expect(prohibidosEn(fuga)).toEqual(
      expect.arrayContaining(['domicilio.line1', 'domicilio.neighborhood', 'domicilio.postalCode']),
    );
    expect(prohibidosEn(`Tu CLABE ${CLABE_ENMASCARADA}`)).toContain('clabe enmascarada');
  });

  it('⚠️ el módulo de plantillas no nombra ningún campo de domicilio ni de CLABE (código, sin comentarios)', () => {
    // Ancla ESTRUCTURAL, complementaria del barrido de salida: `pickupAddressLine()` —el helper que
    // componía la línea legible del snapshot— **se eliminó**, y con él la única rampa por la que el
    // dato volvía a entrar. Si alguien lo reintroduce con otro nombre, tendrá que nombrar los campos.
    // Se leen los comentarios FUERA: este spec habla de código, y los comentarios de la plantilla
    // explican justamente qué se quitó.
    const ruta = join(__dirname, '..', 'src', 'modules', 'buylist', 'buylist-mail.templates.ts');
    const codigo = codigoDeFichero(ruta, ANCLAS_PLANTILLAS);
    for (const campo of ['pickupAddress', 'postalCode', 'neighborhood', 'line1', 'clabe']) {
      expect(codigo.toLowerCase()).not.toContain(campo.toLowerCase());
    }
  });
});
