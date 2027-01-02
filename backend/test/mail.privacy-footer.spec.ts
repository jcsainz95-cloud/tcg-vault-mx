import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';
import { MailMessage } from '../src/modules/mail/mail.port';
import * as accountTpl from '../src/modules/mail/mail.templates';
import * as guestTpl from '../src/modules/orders/mail/guest-order.templates';
import * as recoveryTpl from '../src/modules/orders/mail/order-recovery.templates';
import * as orderTpl from '../src/modules/orders/mail/order-notice.templates';
import * as speiTpl from '../src/modules/payments/spei/spei.templates';
import * as buylistTpl from '../src/modules/buylist/buylist-mail.templates';
import * as ineTpl from '../src/modules/buylist/buylist-ine-mail.templates';
import * as personaTpl from '../src/modules/buylist/buylist-persona-mail.templates';
import * as flujoTpl from '../src/modules/buylist/buylist-flujo-mail.templates';
import * as buylistNoticeTpl from '../src/modules/buylist/buylist-notice.templates';
import * as refundTpl from '../src/modules/payments/refunds/mail/refund-notice.templates';
import * as shipmentTpl from '../src/modules/shipments/mail/shipment-notice.templates';
import * as disputeTpl from '../src/modules/disputes/mail/dispute-notice.templates';
import * as kycTpl from '../src/modules/admin/mail/kyc-notice.templates';
import { brandRows, footerDescriptor, privacyNoticeUrl, spacerRow } from '../src/modules/buylist/mail-shell';
import { spendAlertBatchMail, spendAlertImmediateMail, spendDigestMail } from '../src/modules/spend-alerts/spend-alert.mail';
import { SpendAlertMailView } from '../src/modules/spend-alerts/spend-alert-text';
import { SealedRestockNotifyService } from '../src/modules/catalog/sealed-restock-notify.service';
import { stripComments } from './helpers/strip-comments';

/**
 * # v1.84.4 — el enlace «Aviso de privacidad» en el pie de todos los correos **a clientes**
 * (`API_CONTRACT §14.17` E4-5, criterio 507, `PROJECT §LEG.3`); los solo-staff (AVG-1/2/3) no lo llevan:
 * PRIV-5/6 (v1.84.5, `API_CONTRACT §14.18` E5-1…E5-3).
 *
 * PRIV-1 — render: cada plantilla exportada (`*Template`, las 31 del censo SRF-13 tras la fusión de `listo-real`) más el correo de
 *          reposición, en ES y EN, lleva `<a href="<origen>/es/privacidad">` con su etiqueta.
 *          **Exhaustivo por construcción:** si alguien exporta una plantilla nueva sin añadirla a
 *          `RENDERS`, PRIV-0 se pone rojo.
 * PRIV-2 — el origen: `APP_PUBLIC_URL`; si falta, el primer origen de `APP_BASE_URL` (lista de CORS).
 * PRIV-3 — sin ningún origen: el correo sale con la dirección como texto y ⛔ sin `href` a medias.
 * PRIV-4 — barrido de `src/`: todo fichero que arma HTML de correo pasa por `mailShell(` (P-MAIL-MARCA,
 *          2026-10-06: ya no basta con `privacyNoticeHtml(` — un pie a mano es un correo sin marca).

 * PRIV-5 — (v1.84.5) los tres correos solo-staff de `spend-alert.mail.ts` NO llevan el aviso (con y sin origen),
 *          pero sí el pie en tinta (CONTROL: «no hay pie de privacidad» no es «no hay nada»).
 * PRIV-6 — (v1.84.5) barrido: `audience: 'staff'` aparece SOLO en `spend-alert.mail.ts`, exactamente 3 veces.
 * PRIV-7 — (P-MAIL-MARCA, 2026-10-06) render: todo correo a clientes (las del censo PRIV-0 + la reposición)
 *          sale del esqueleto de marca `mailShell`: documento completo, bloque de marca de `brandRows()` y
 *          pie en tinta con `footerDescriptor(l)`. Un correo con HTML a mano ⇒ rojo, aunque lleve el aviso.
 */

const ORIGIN = 'https://tienda.example.test';
const PRIV_URL = `${ORIGIN}/es/privacidad`;
const LABEL = { es: 'Aviso de privacidad', en: 'Privacy notice' } as const;
const LOCALES = ['es', 'en'] as const;
type Locale = (typeof LOCALES)[number];
type Render = (l: Locale) => Pick<MailMessage, 'html'>;

const AT = new Date('2026-10-05T18:00:00-06:00');
const PORTAL = 'https://tienda.example.test/es/buylist/requests/sr-1';
const items = [{ name: 'Charizard VMAX', setName: 'Darkness Ablaze', number: '020/189', productType: 'raw' as const }];

const RENDERS: Record<string, Render> = {
  // Cuenta (verificación, restablecer contraseña) y el aviso de bloqueo, mismo pie.
  emailVerificationTemplate: (l) => accountTpl.emailVerificationTemplate('https://x.test/v?token=t', 'Ana', l),
  passwordResetTemplate: (l) => accountTpl.passwordResetTemplate('https://x.test/r?token=t', 'Ana', l),
  // v1.117 (§CTA.6): «Termina tu cuenta», correo de cuenta con el mismo pie.
  accountSetupTemplate: (l) => accountTpl.accountSetupTemplate('https://x.test/a?token=t', 'Ana', l),
  passwordLockAlertTemplate: (l) => accountTpl.passwordLockAlertTemplate('Ana', l),
  // §LAK/§SPEI (API_CONTRACT_LAK_SPEI): transferencia pendiente / recordatorio / parcial / vencido / devolución y «listo para recoger».
  speiInstructionsTemplate: (l) => speiTpl.speiInstructionsTemplate({ orderNumber: 'TH-1', clabe: '646180110400000007', bankName: 'STP', reference: 'REF1', amountRemainingCents: 12300, expiresAt: AT, hostedInstructionsUrl: 'https://payments.stripe.test/i/1', orderUrl: 'https://x.test/p?token=t' }, l),
  speiReminderTemplate: (l) => speiTpl.speiReminderTemplate({ orderNumber: 'TH-1', clabe: '646180110400000007', bankName: 'STP', reference: 'REF1', amountRemainingCents: 12300, expiresAt: AT, orderUrl: 'https://x.test/p?token=t', hoursLeft: 24 }, l),
  speiPartialTemplate: (l) => speiTpl.speiPartialTemplate({ orderNumber: 'TH-1', clabe: '646180110400000007', bankName: 'STP', reference: 'REF1', amountRemainingCents: 5000, expiresAt: AT, orderUrl: 'https://x.test/p?token=t', receivedCents: 7300 }, l),
  speiExpiredTemplate: (l) => speiTpl.speiExpiredTemplate({ orderNumber: 'TH-1', retryUrl: 'https://x.test/checkout', returningCents: 7300 }, l),
  speiReturnTemplate: (l) => speiTpl.speiReturnTemplate({ orderNumber: 'TH-1', amountCents: 7300, reason: 'late' }, l),
  // §BOVEDA-LAK: retiro de bóveda que se recoge en Lak.
  vaultPickupTemplate: (l) => speiTpl.vaultPickupTemplate({ folio: 'ENV-000001', address: 'Lak', whatsappUrl: 'https://wa.me/525564893921', kind: 'how' }, l),
  vaultCancelledTemplate: (l) => speiTpl.vaultCancelledTemplate({ folio: 'ENV-000001' }, l),
  vaultDeliveredTemplate: (l) => speiTpl.vaultDeliveredTemplate({ folio: 'ENV-000001', deliveredAt: new Date('2026-12-14T18:30:00Z'), cards: [{ name: 'Charizard VMAX', folio: 'TCG-1' }], accessories: [{ name: 'Fundas', quantity: 2 }], refunded: [] }, l),
  pickupReadyTemplate: (l) => speiTpl.pickupReadyTemplate({ orderNumber: 'TH-1', address: 'Lak Rincón Deli', whatsappUrl: 'https://wa.me/525564893921?text=x', kind: 'ready' }, l),
  // Confirmación con cuenta (y su reembolso).
  orderSettledTemplate: (l) =>
    orderTpl.orderSettledTemplate({ orderNumber: 'TH-1', orderId: 'o1', items, totalCents: 12300 }, l),
  orderRefundedTemplate: (l) =>
    orderTpl.orderRefundedTemplate({ orderNumber: 'TH-1', orderId: 'o1', totalCents: 12300 }, l),
  // Confirmación de invitado (y el reenvío de su enlace).
  guestOrderConfirmationTemplate: (l) =>
    guestTpl.guestOrderConfirmationTemplate(
      { orderNumber: 'TH-1', items, totalCents: 12300, trackingUrl: 'https://x.test/t' },
      l,
    ),
  guestTrackingLinkTemplate: (l) =>
    guestTpl.guestTrackingLinkTemplate({ orderNumber: 'TH-1', trackingUrl: 'https://x.test/t' }, l),
  // §PEDIDOS-FALLIDOS: correo de recuperación.
  orderRecoveryTemplate: (l) =>
    recoveryTpl.orderRecoveryTemplate({ orderNumber: 'TH-1', names: ['Charizard'], retryUrl: 'https://x.test/r' }, l),
  // Buylist.
  sellOfferTemplate: (l) =>
    buylistTpl.sellOfferTemplate(
      {
        folio: 'BL-1',
        lines: [
          { cardName: 'Charizard', setName: 'DA', cardNumber: '020/189', finish: 'holofoil', offeredPriceCents: 84000 },
        ],
        grossCents: 84000,
        shippingFeeCents: 0,
        netCents: 84000,
        acceptDeadlineAt: AT,
        portalUrl: PORTAL,
      },
      'Ana',
      l,
    ),
  sellOfferReminderTemplate: (l) =>
    buylistTpl.sellOfferReminderTemplate(
      { kind: 'accept', folio: 'BL-1', buyLineCount: 1, netCents: 84000, deadlineAt: AT, carrier: null, trackingNumber: null, portalUrl: PORTAL },
      'Ana',
      l,
    ),
  sellOfferCancelledTemplate: (l) =>
    buylistTpl.sellOfferCancelledTemplate({ folio: 'BL-1', offerSentAt: AT, portalUrl: PORTAL }, 'Ana', l),
  sellItemRejectedTemplate: (l) =>
    buylistTpl.sellItemRejectedTemplate(
      {
        folio: 'BL-1',
        cardName: 'Snorlax V',
        setName: 'SS',
        cardNumber: '141/202',
        finish: 'reverse_holo',
        reason: 'No llegó en Near Mint',
        returnDeadlineAt: AT,
        abandonDeadlineAt: AT,
      },
      'Ana',
      l,
    ),
  // v1.82 · PNL-4 — correo 29, rechazo por lote (rama `arreglos-panel`; registrado al fusionar).
  sellItemsRejectedTemplate: (l) =>
    buylistTpl.sellItemsRejectedTemplate(
      {
        folio: 'BL-1',
        cards: [{ cardName: 'Snorlax V', setName: 'SS', cardNumber: '141/202', finish: 'reverse_holo' }],
        reason: 'No llegó en Near Mint',
        rejectedAt: AT,
        returnDeadlineAt: AT,
        abandonDeadlineAt: AT,
        requestClosed: false,
      },
      'Ana',
      l,
    ),
  // §BUYLIST-FLUJO F2 — C1 «tus cartas te esperan» y C2 «no llegó».
  sellItemsPickupTemplate: (l) =>
    flujoTpl.sellItemsPickupTemplate(
      {
        folio: 'BL-1',
        cards: [{ cardName: 'Snorlax V', setName: 'SS', cardNumber: '141/202', finish: 'reverse_holo', cause: 'wrong_card', note: null }],
        storeAddress: null,
        portalUrl: PORTAL,
        returnDeadlineAt: AT,
        abandonDeadlineAt: AT,
        responseDays: 7,
        requestClosed: false,
      },
      'Ana',
      l,
    ),
  sellItemRevisionTemplate: (l) =>
    flujoTpl.sellItemRevisionTemplate(
      {
        folio: 'BL-1',
        card: { cardName: 'Snorlax V', setName: 'SS', cardNumber: '141/202', finish: 'reverse_holo' },
        offeredCents: 60000,
        proposedCents: 45000,
        cause: 'wrong_card',
        note: null,
        expiresAt: AT,
        responseDays: 7,
        portalUrl: PORTAL,
        reminder: false,
      },
      'Ana',
      l,
    ),
  sellItemNotReceivedTemplate: (l) =>
    flujoTpl.sellItemNotReceivedTemplate(
      { folio: 'BL-1', card: { cardName: 'Snorlax V', setName: 'SS', cardNumber: '141/202', finish: 'reverse_holo' }, requestClosed: false, hasShippingFee: true },
      'Ana',
      l,
    ),
  sellItemRevisionCancelledTemplate: (l) =>
    flujoTpl.sellItemRevisionCancelledTemplate(
      { folio: 'BL-1', card: { cardName: 'Snorlax V', setName: 'SS', cardNumber: '141/202', finish: 'reverse_holo' }, offeredCents: 60000, portalUrl: PORTAL },
      'Ana',
      l,
    ),
  // §BUYLIST-ES F3 §4.4: alza de versión (vendedor ⇒ `customer`, con el aviso de privacidad).
  sellItemVersionHigherTemplate: (l) =>
    flujoTpl.sellItemVersionHigherTemplate(
      { folio: 'BL-1', card: { cardName: 'Snorlax V', setName: 'SS', cardNumber: '141/202', finish: 'reverse_holo' }, payCents: 60000, versionName: 'Inglés', portalUrl: PORTAL },
      'Ana',
      l,
    ),
  sellRequestExpiredTemplate: (l) =>
    buylistTpl.sellRequestExpiredTemplate({ kind: 'no_response', folio: 'BL-1', closedAt: AT, portalUrl: PORTAL }, 'Ana', l),
  sellRequestNotPursuedTemplate: (l) =>
    buylistTpl.sellRequestNotPursuedTemplate({ folio: 'BL-1', portalUrl: PORTAL }, 'Ana', l),
  // 💰 rev BSD-1 (§BSD.8.1): BSD-M1 «no continuamos» (vendedor ⇒ `customer`, con el aviso de privacidad).
  sellRequestNotContinuedTemplate: (l) =>
    buylistTpl.sellRequestNotContinuedTemplate({ folio: 'BL-1', portalUrl: PORTAL }, 'Ana', l),
  // §BUYLIST-PERSONA: los dos correos de la entrega en persona (vendedor ⇒ `customer`).
  // §MESA-ALZA-TOTAL — pedir la INE tras confirmar un alza.
  sellRequestIneRequestedTemplate: (l) => ineTpl.sellRequestIneRequestedTemplate({ folio: 'BL-1' }, 'Ana', l),
  sellRequestPersonaMarkedTemplate: (l) =>
    personaTpl.sellRequestPersonaMarkedTemplate({ folio: 'BL-1', netCents: 150000, deadlineDays: 7, guideCancelled: false, portalUrl: PORTAL }, 'Ana', l),
  sellRequestPersonaClosedTemplate: (l) => personaTpl.sellRequestPersonaClosedTemplate({ folio: 'BL-1', deadlineDays: 7, portalUrl: PORTAL }, 'Ana', l),
  // §BUYLIST-RASTREO: correo de rectificación de la reapertura automática (vendedor ⇒ `customer`).
  sellRequestReopenedTemplate: (l) => buylistTpl.sellRequestReopenedTemplate({ folio: 'BL-1', portalUrl: PORTAL }, 'Ana', l),
  sellGuideTemplate: (l) =>
    buylistNoticeTpl.sellGuideTemplate(
      { folio: 'BL-1', carrier: 'Estafeta', trackingNumber: '123', shipDeadlineAt: AT, portalUrl: PORTAL },
      'Ana',
      l,
    ),
  sellReceivedTemplate: (l) => buylistNoticeTpl.sellReceivedTemplate({ folio: 'BL-1', portalUrl: PORTAL }, 'Ana', l),
  sellPaidTemplate: (l) =>
    buylistNoticeTpl.sellPaidTemplate({ folio: 'BL-1', payoutNetCents: 84000, speiReference: 'R1', portalUrl: PORTAL }, 'Ana', l),
  sellCreditGrantedTemplate: (l) => buylistNoticeTpl.sellCreditGrantedTemplate({ folio: 'BL-1', creditCents: 92400, portalUrl: PORTAL }, 'Ana', l),
  // Centro de avisos.
  refundNoticeTemplate: (l) =>
    refundTpl.refundNoticeTemplate(
      {
        reference: 'RF-1',
        orderNumber: 'TH-1',
        orderId: 'o1',
        cards: [{ name: 'Pikachu', setName: 'Base', reason: 'not_found', amountCents: 5000 }],
        nothingShips: false,
        variant: 'item_missing',
        totalCents: 5000,
      },
      l,
    ),
  replacementPendingTemplate: (l) =>
    refundTpl.replacementPendingTemplate(
      { shipmentId: 's1', cards: [{ name: 'Pikachu', setName: 'Base', reason: 'damaged' }] },
      l,
    ),
  manualRefundAnnouncedTemplate: (l) =>
    refundTpl.manualRefundAnnouncedTemplate({ transferCents: 5000, cardCents: 0, clabeMasked: '•••• 1234' }, l),
  manualRefundPaidTemplate: (l) => refundTpl.manualRefundPaidTemplate({ transferCents: 5000, speiReference: 'R1' }, l),
  clabeChangedTemplate: (l) =>
    refundTpl.clabeChangedTemplate({ previousMasked: '•••• 1111', newMasked: '•••• 2222', changedAt: AT }, l),
  shipmentGuideTemplate: (l) =>
    shipmentTpl.shipmentGuideTemplate({ shipmentId: 's1', orderNumber: 'TH-1', carrier: 'Estafeta', trackingNumber: '123' }, l),
  shipmentShippedTemplate: (l) => shipmentTpl.shipmentShippedTemplate({ shipmentId: 's1', orderNumber: 'TH-1' }, l),
  shipmentCancelledTemplate: (l) => shipmentTpl.shipmentCancelledTemplate({ shipmentId: 's1', orderNumber: 'TH-1' }, l),
  // Skydropx D2 — AV-17/18/19, la palabra del transportista (rama `skydropx-d`; registrados al fusionar).
  shipmentDeliveredInPersonTemplate: (l) => shipmentTpl.shipmentDeliveredInPersonTemplate({ shipmentId: 's1', orderNumber: 'TH-1' }, l),
  shipmentDeliveredTemplate: (l) =>
    shipmentTpl.shipmentDeliveredTemplate({ shipmentId: 's1', orderNumber: 'TH-1', carrierStatusAt: AT }, l),
  shipmentAtBranchTemplate: (l) =>
    shipmentTpl.shipmentAtBranchTemplate({ shipmentId: 's1', orderNumber: 'TH-1', carrier: 'Estafeta', branchName: 'Centro' }, l),
  shipmentDeliveryAttemptTemplate: (l) =>
    shipmentTpl.shipmentDeliveryAttemptTemplate({ shipmentId: 's1', orderNumber: 'TH-1', carrier: 'Estafeta', attemptAt: AT }, l),
  disputeRepurchaseTemplate: (l) => disputeTpl.disputeRepurchaseTemplate({ folio: 'D-1', resolution: 'ok' }, l),
  disputeRejectedTemplate: (l) => disputeTpl.disputeRejectedTemplate({ folio: 'D-1', resolution: 'no' }, l),
  kycRejectedTemplate: (l) => kycTpl.kycRejectedTemplate({ reason: 'Ilegible' }, 'Ana', l),
};

/** El correo de reposición no es `*Template`: se arma dentro del servicio. Se captura el envío. */
async function restockHtml(): Promise<string> {
  const send = jest.fn(async (_m: MailMessage) => undefined);
  const svc = new SealedRestockNotifyService({} as never, {} as never, { send } as never);
  // rev v1.87⟨wishlist⟩ (§WSH.7 (d)): el correo agrupa por correo ⇒ recibe las LÍNEAS (una por producto).
  await (svc as unknown as { sendRestockEmail(e: string, l: { productName: string; inventoryItemId: string }[]): Promise<void> }).sendRestockEmail(
    'a@example.test',
    [{ productName: 'Caja', inventoryItemId: 'inv-1' }],
  );
  return send.mock.calls[0][0].html;
}

const ENV_KEYS = ['APP_PUBLIC_URL', 'APP_BASE_URL'] as const;
const saved: Record<string, string | undefined> = {};
beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
function env(publicUrl: string | undefined, baseUrl: string | undefined): void {
  if (publicUrl === undefined) delete process.env.APP_PUBLIC_URL;
  else process.env.APP_PUBLIC_URL = publicUrl;
  if (baseUrl === undefined) delete process.env.APP_BASE_URL;
  else process.env.APP_BASE_URL = baseUrl;
}

/** El enlace exacto: `href` al aviso Y la etiqueta como texto del ancla. */
function privacyAnchor(html: string): RegExpExecArray | null {
  return /<a href="([^"]+)"[^>]*>([^<]+)<\/a>/g.exec(
    (html.match(/<a href="[^"]*\/privacidad"[^>]*>[^<]+<\/a>/) ?? [''])[0],
  );
}

describe('PRIV-0 — el censo: toda plantilla exportada tiene su render aquí', () => {
  it('RENDERS cubre exactamente los `*Template` de `src/` (una nueva sin render ⇒ rojo)', () => {
    const SRC = join(__dirname, '..', 'src');
    const names: string[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('.spec.ts'))
          for (const m of stripComments(readFileSync(p, 'utf8')).matchAll(/export (?:async )?function (\w+Template)\b/g))
            names.push(m[1]);
      }
    };
    walk(SRC);
    expect(Object.keys(RENDERS).sort()).toEqual(names.sort());
  });
});

describe('PRIV-1 — todas las familias llevan «Aviso de privacidad» → /es/privacidad (criterio 507)', () => {
  for (const [name, render] of Object.entries(RENDERS)) {
    for (const l of LOCALES) {
      it(`${name} [${l}]`, () => {
        env(ORIGIN, undefined);
        const a = privacyAnchor(render(l).html);
        expect(a).not.toBeNull();
        expect(a?.[1]).toBe(PRIV_URL);
        expect(a?.[2]).toBe(LABEL[l]);
      });
    }
  }

  it('reposición de sellado (correo bilingüe, sin `*Template`)', async () => {
    env(ORIGIN, undefined);
    const a = privacyAnchor(await restockHtml());
    expect(a?.[1]).toBe(PRIV_URL);
    expect(a?.[2]).toBe(LABEL.es);
  });

  it('CONTROL: el enlace aparece UNA vez por correo (no se duplica entre pie y cuerpo)', () => {
    env(ORIGIN, undefined);
    for (const render of Object.values(RENDERS)) {
      expect(render('es').html.split(`href="${PRIV_URL}"`).length - 1).toBe(1);
    }
  });
});

describe('PRIV-2 — el origen', () => {
  it('APP_PUBLIC_URL manda (con barra final recortada)', () => {
    env(`${ORIGIN}/`, 'https://otro.example.test');
    expect(privacyNoticeUrl()).toBe(PRIV_URL);
  });

  it('sin APP_PUBLIC_URL ⇒ el PRIMER origen de APP_BASE_URL (la lista de CORS no se pega entera)', () => {
    env(undefined, `${ORIGIN}, https://b.example.test,https://c.example.test`);
    expect(privacyNoticeUrl()).toBe(PRIV_URL);
    const html = RENDERS.emailVerificationTemplate('es').html;
    expect(html).toContain(`href="${PRIV_URL}"`);
    expect(html).not.toContain('b.example.test');
  });

  it('APP_PUBLIC_URL en blanco cuenta como ausente', () => {
    env('   ', ORIGIN);
    expect(privacyNoticeUrl()).toBe(PRIV_URL);
  });

  it('⛔ un esquema no http(s) no se emite como href', () => {
    env('javascript:alert(1)//', undefined);
    expect(privacyNoticeUrl()).toBeUndefined();
  });
});

describe('PRIV-3 — sin origen configurado el correo sale igual, sin href a medias', () => {
  for (const l of LOCALES) {
    it(`[${l}] todas las familias: etiqueta + dirección en texto, sin href al aviso`, () => {
      env(undefined, undefined);
      for (const render of Object.values(RENDERS)) {
        const html = render(l).html;
        expect(html).toContain(`${LABEL[l]}: tcghunt.mx/es/privacidad`);
        expect(html).not.toMatch(/href="[^"]*privacidad"/);
        expect(html).not.toContain('href="undefined"');
        expect(html).not.toMatch(/href="\s*"/);
      }
    });
  }
});

describe('PRIV-4 — barrido: todo HTML de correo en `src/` pasa por el esqueleto `mailShell`', () => {
  it('los ficheros que arman HTML de correo llaman a `mailShell(` (un pie a mano ya no basta)', () => {
    const SRC = join(__dirname, '..', 'src');
    const offenders: string[] = [];
    const checked: string[] = [];
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) {
          walk(p);
          continue;
        }
        if (!p.endsWith('.ts') || p.endsWith('.spec.ts')) continue;
        const src = stripComments(readFileSync(p, 'utf8'));
        // «Arma HTML de correo»: lleva `subject` y, o emite marcado HTML en un literal de plantilla, o
        // compone con el esqueleto / el pie de privacidad.
        if (!/\bsubject\b/.test(src)) continue;
        if (!/`[^`]*<(p|div|table|tr|td|h[1-6])\b/.test(src) && !/\b(mailShell|privacyNoticeHtml)\(/.test(src)) continue;
        const rel = relative(SRC, p);
        if (rel === join('modules', 'buylist', 'mail-shell.ts')) continue; // lo define
        checked.push(rel);
        if (!/\bmailShell\(/.test(src)) offenders.push(rel);
      }
    };
    walk(SRC);
    // CONTROL: el barrido ve los seis correos de P-MAIL-MARCA (los que iban a mano) y uno que ya iba al
    // esqueleto (si no los viera, no mediría nada).
    expect(checked).toEqual(
      expect.arrayContaining([
        join('modules', 'mail', 'mail.templates.ts'),
        join('modules', 'orders', 'mail', 'guest-order.templates.ts'),
        join('modules', 'catalog', 'sealed-restock-notify.service.ts'),
        join('modules', 'orders', 'mail', 'order-notice.templates.ts'),
      ]),
    );
    expect(offenders).toEqual([]);
  });
});

describe('PRIV-5 — (v1.84.5 §14.18) los correos solo-staff (AVG-1/2/3) no llevan el aviso de privacidad', () => {
  const view = (kind: SpendAlertMailView['kind'], facts: SpendAlertMailView['facts'] = {}): SpendAlertMailView => ({
    id: '11111111-2222-4333-8444-555555555555',
    kind,
    severity: 'immediate',
    facts,
    amountCents: 15000,
    subjectName: 'Luis',
    orderNumber: 'TCG-000123',
    folio: 'ENV-000045',
    firstOccurredAt: new Date('2031-03-10T16:05:00Z'),
  });
  const recipient = (locale: Locale) => ({ email: 'duena@x.mx', name: 'Dueña', nameSource: 'user' as const, locale });
  const mails = (l: Locale) => [
    // AVG-1 de un 🔴 de guías (AG-3, con «Frenar»).
    spendAlertImmediateMail(view('label_cap_blocked', { priceCents: 1, usedCents: 2, capCents: 3 }), recipient(l)),
    // AVG-2 (lote de la hora).
    spendAlertBatchMail([view('label_charged_unexplained', { cause: 'orphan_fuse' })], new Date('2031-03-10T16:00:00Z'), recipient(l)),
    // AVG-3 (resumen del día).
    spendDigestMail(
      '2031-03-09',
      { from: '2031-03-09', to: '2031-03-09', byKind: [{ code: 'AG-3', immediate: 1, digest: 0, amountCents: 15000 }], mutedCount: 0, labelSpendByPerson: [], costlyChoices: { count: 0, overRecommendedCents: 0, byPerson: [] } },
      [view('label_cap_blocked')],
      recipient(l),
      () => 'x',
    ),
  ];

  for (const [label, pub] of [
    ['con origen', ORIGIN],
    ['sin origen', undefined],
  ] as const) {
    for (const l of LOCALES) {
      it(`[${l}] ${label}: ni enlace, ni etiqueta, ni dirección del aviso; sí el pie en tinta`, () => {
        env(pub, undefined);
        const ms = mails(l);
        expect(ms).toHaveLength(3);
        for (const m of ms) {
          for (const body of [m.html, m.text]) {
            expect(body).not.toMatch(/privacidad/i);
            expect(body).not.toContain(LABEL.es);
            expect(body).not.toContain(LABEL.en);
          }
          // CONTROL: el correo tiene su pie (el shell corrió entero).
          expect(m.html).toContain(footerDescriptor(l));
          // E5-2.1: con `staff` el shell omite el `privacyRow` **y** su `spacerRow(16)`. Tras el último
          // `spacerRow(32)` (el que el shell pone tras `blocks`) solo queda el pie en tinta.
          expect(tailAfterLastSpacer32(m.html)).not.toContain(spacerRow(16));
        }
      });
    }
  }

  it('CONTROL del espaciador: un correo a cliente SÍ lleva `spacerRow(16)` tras el último `spacerRow(32)`', () => {
    // Sin este control, la aserción de arriba pasaría también si el recorte del final no encontrara nada.
    env(ORIGIN, undefined);
    for (const l of LOCALES) {
      const html = RENDERS.orderSettledTemplate(l).html; // cliente vía `mailShell`
      expect(tailAfterLastSpacer32(html)).toContain(spacerRow(16));
    }
  });
});

/** Lo que el shell emite tras su `spacerRow(32)` fijo: [`privacyRow` + `spacerRow(16)`] + pie. Falla si no hay `spacerRow(32)`. */
function tailAfterLastSpacer32(html: string): string {
  const at = html.lastIndexOf(spacerRow(32));
  expect(at).toBeGreaterThan(-1);
  return html.slice(at + spacerRow(32).length);
}

describe('PRIV-6 — (v1.84.5 §14.18 E5-2.3) `audience: \'staff\'` solo donde el contrato lo permite', () => {
  it('los ficheros de `src/` con `audience: \'staff\'` son exactamente `spend-alert.mail.ts` (3), `card-show-internal.templates.ts` (3) y `marketing-weekly-digest.mail.ts` (1)', () => {
    const SRC = join(__dirname, '..', 'src');
    const hits: Record<string, number> = {};
    const walk = (d: string): void => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (p.endsWith('.ts') && !p.endsWith('.spec.ts')) {
          const c = (stripComments(readFileSync(p, 'utf8')).match(/audience:\s*['"]staff['"]/g) ?? []).length;
          if (c > 0) hits[relative(SRC, p)] = c;
        }
      }
    };
    walk(SRC);
    expect(hits).toEqual({
      [join('modules', 'spend-alerts', 'spend-alert.mail.ts')]: 3,
      // ⭐M-84 `renderLeadsSummary` (resumen periódico interno 0-PII, §CARDSHOW.15) es la 3.ª plantilla
      // solo-staff del Card Show, junto a `renderInternalNotice` y `renderVisitorDailySummary`.
      [join('modules', 'card-show', 'card-show-internal.templates.ts')]: 3,
      // §CS-RECUPERA CSR-9: aviso interno al dueño por cada alta vendedor/patrocinador de «Avísame» (va a buzones de TCG HUNT).
      [join('modules', 'card-show', 'eventos', 'card-show-signup.templates.ts')]: 1,
      // MKT-V2 §3: el correo semanal del lunes al DUEÑO (solo agregados, 0 PII; sin aviso de privacidad de cliente).
      [join('modules', 'marketing', 'marketing-weekly-digest.mail.ts')]: 1,
    });
  });
});

describe('PRIV-7 — (P-MAIL-MARCA) todo correo a clientes sale del esqueleto de marca `mailShell`', () => {
  /** La firma del shell: documento completo con su `lang`, el bloque de marca y el pie en tinta. */
  function expectShell(html: string, l: Locale): void {
    expect(html.startsWith(`<!DOCTYPE html><html lang="${l}" dir="ltr">`)).toBe(true);
    expect(html).toContain(brandRows());
    expect(html).toContain(footerDescriptor(l));
    expect(html.endsWith('</body></html>')).toBe(true);
  }

  for (const [name, render] of Object.entries(RENDERS)) {
    for (const l of LOCALES) {
      it(`${name} [${l}]`, () => {
        env(ORIGIN, undefined);
        expectShell(render(l).html, l);
      });
    }
  }

  it('reposición de sellado (bilingüe, `lang="es"`)', async () => {
    env(ORIGIN, undefined);
    expectShell(await restockHtml(), 'es');
  });

  it('CONTROL: la firma NO la cumple un HTML a mano que sí lleva marca y aviso de privacidad', () => {
    env(ORIGIN, undefined);
    const aMano = `<div style="font-family:Arial"><h2>TCG HUNT</h2><p>Hola</p><p><a href="${PRIV_URL}">${LABEL.es}</a></p></div>`;
    expect(() => expectShell(aMano, 'es')).toThrow();
  });
});
