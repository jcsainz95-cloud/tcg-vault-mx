/**
 * §CREDITO-TIENDA §8.1 (criterios 38-45) — los correos a quien vende según cómo cobra: plantillas es/en y sus llamadores.
 */
import { createHash } from 'crypto';
import { BuylistService } from '../src/modules/buylist/buylist.service';
import { BuylistSweepJobService } from '../src/jobs/buylist-sweep.service';
import {
  sellItemNotReceivedTemplate,
  sellItemRevisionCancelledTemplate,
  sellItemRevisionTemplate,
  sellItemVersionHigherTemplate,
} from '../src/modules/buylist/buylist-flujo-mail.templates';
import { sellOfferReminderTemplate } from '../src/modules/buylist/buylist-mail.templates';
import { sellerMailPayOf, SellerMailPay } from '../src/modules/buylist/buylist-mail-pay';
import { sellRequestPersonaMarkedTemplate } from '../src/modules/buylist/buylist-persona-mail.templates';

const LOCALES = ['es', 'en'] as const;
type L = (typeof LOCALES)[number];
const AT = new Date('2027-01-05T18:00:00Z');
const URL = 'https://example.test/sell/sr-1';
const card = { cardName: 'Charizard', setName: 'Base', cardNumber: '4', finish: 'holofoil' as const };
const NOT_CREDIT = /SPEI|transferencia|bank transfer|se te deposita|se te depositan|deposited to you|we pay|te pagamos más|se paga tu/i;

const pay = (over: Partial<SellerMailPay> = {}): SellerMailPay => ({
  form: 'credit',
  netCents: 77_000,
  cashNetCents: 70_000,
  lineCreditCents: 33_000,
  netIfAcceptedCents: 61_000,
  ...over,
});
/** En inglés `money` escribe «MX$». */
const mx = (t: string, l: L) => (l === 'en' ? t.replace(/\$/g, 'MX$') : t);
const NO_FIGURE = pay({ netCents: null, lineCreditCents: null, netIfAcceptedCents: null });

/** Cada correo de la tabla de §8.1, con la forma de pago como único argumento. */
const MAILS: Record<string, (p: SellerMailPay | undefined, l: L) => { subject: string; html: string; text: string }> = {
  persona: (p, l) => sellRequestPersonaMarkedTemplate({ folio: 'sr-1', netCents: 70_000, deadlineDays: 7, guideCancelled: false, portalUrl: URL, pay: p }, 'Ash', l),
  reminderShip: (p, l) =>
    sellOfferReminderTemplate(
      { kind: 'ship', folio: 'sr-1', buyLineCount: 2, netCents: 52_000, creditNetCents: p?.form === 'credit' ? p.netCents : 59_000, creditOnly: p?.form === 'credit', deadlineAt: AT, portalUrl: URL },
      'Ash',
      l,
    ),
  notReceivedFee: (p, l) => sellItemNotReceivedTemplate({ folio: 'sr-1', card, requestClosed: false, hasShippingFee: true, pay: p }, 'Ash', l),
  notReceivedNoFee: (p, l) => sellItemNotReceivedTemplate({ folio: 'sr-1', card, requestClosed: false, hasShippingFee: false, pay: p }, 'Ash', l),
  versionHigher: (p, l) => sellItemVersionHigherTemplate({ folio: 'sr-1', card, payCents: 30_000, versionName: 'X', portalUrl: URL, pay: p }, 'Ash', l),
  withdrawn: (p, l) => sellItemRevisionCancelledTemplate({ folio: 'sr-1', card, offeredCents: 30_000, portalUrl: URL, pay: p }, 'Ash', l),
  revision: (p, l) =>
    sellItemRevisionTemplate({ folio: 'sr-1', card, offeredCents: 30_000, proposedCents: 20_000, cause: 'wrong_card', expiresAt: AT, responseDays: 7, portalUrl: URL, reminder: false, pay: p }, 'Ash', l),
  revisionReminder: (p, l) =>
    sellItemRevisionTemplate({ folio: 'sr-1', card, offeredCents: 30_000, proposedCents: 20_000, cause: 'wrong_card', expiresAt: AT, responseDays: 7, remainingDays: 1, portalUrl: URL, reminder: true, pay: p }, 'Ash', l),
};

/** El recordatorio de envío sin opción de crédito y el de aceptación: tampoco cambian. */
const reminder = (kind: 'accept' | 'ship', creditNetCents: number | null, l: L, creditOnly = false) =>
  sellOfferReminderTemplate({ kind, folio: 'sr-1', buyLineCount: 2, netCents: 52_000, creditNetCents, creditOnly, deadlineAt: AT, portalUrl: URL }, 'Ash', l);

/** Huella de asunto+HTML+texto de los correos ANTES de §8.1 (generada corriendo estas mismas llamadas contra el commit 76e81565). */
const TODAY: Record<string, string> = {
  'persona.es': '8ac8a129328ec793',
  'persona.en': 'de3913acdb9e1a90',
  'reminderShip.es': '1174874997d03068',
  'reminderShip.en': '401a621e3719e161',
  'notReceivedFee.es': '73506d547623eb10',
  'notReceivedFee.en': '1252eb9a32fc2c1e',
  'notReceivedNoFee.es': '3c5e2bbc594b5323',
  'notReceivedNoFee.en': '198c42d4602cb391',
  'versionHigher.es': '102e205e4f6374f7',
  'versionHigher.en': '93495a7b769a1e15',
  'withdrawn.es': 'dd35153031379977',
  'withdrawn.en': '7b2e7be143856e90',
  'revision.es': 'be9b7467b0684666',
  'revision.en': 'c2cea8d53efc6e12',
  'revisionReminder.es': 'a11c81e5fda5d827',
  'revisionReminder.en': '806dbf8226575961',
  'reminderCashOnly.es': '22483dee02fe8f1d',
  'reminderAccept.es': '72309c2019e3dbbe',
  'reminderCashOnly.en': '939e65e396e71d11',
  'reminderAccept.en': '8c9495d89676149a',
};
const fingerprint = (m: { subject: string; html: string; text: string }) => createHash('sha256').update(JSON.stringify([m.subject, m.html, m.text])).digest('hex').slice(0, 16);

describe('criterio 38 — transferencia: byte a byte como antes', () => {
  it.each(Object.keys(MAILS).flatMap((k) => LOCALES.map((l) => [k, l] as const)))('%s %s', (k, l) => {
    expect(fingerprint(MAILS[k](undefined, l))).toBe(TODAY[`${k}.${l}`]);
    expect(fingerprint(MAILS[k](pay({ form: 'transfer' }), l))).toBe(TODAY[`${k}.${l}`]);
  });
});

describe('criterios 38 y 42 — recordatorio sin crédito y de aceptación', () => {
  it.each(LOCALES)('%s', (l) => {
    expect(fingerprint(reminder('ship', null, l))).toBe(TODAY[`reminderCashOnly.${l}`]);
    expect(fingerprint(reminder('accept', 59_000, l))).toBe(TODAY[`reminderAccept.${l}`]);
    expect(fingerprint(reminder('accept', 59_000, l, true))).toBe(TODAY[`reminderAccept.${l}`]);
  });
});

const CREDIT_TEXT: Record<string, Record<L, [string, string]>> = {
  persona: {
    es: ['Te abonamos el total acordado $770.00 en crédito en tienda tras verificar.', 'Te abonamos el total acordado en crédito en tienda tras verificar; el monto está en tu solicitud.'],
    en: ['We will add the agreed total $770.00 to your store credit after we verify your cards.', 'We will add the agreed total to your store credit after we verify your cards; you can see the amount in your request.'],
  },
  reminderShip: { es: ['CRÉDITO EN TIENDA: $770.00', 'Vence el '], en: ['STORE CREDIT: $770.00', 'Expires '] },
  notReceivedFee: {
    es: Array(2).fill('No la incluimos en el pago: se te abona el resto en crédito en tienda, menos el envío que aceptaste.') as [string, string],
    en: Array(2).fill('We did not include it in the payment: the rest will be added to your store credit, minus the shipping you accepted.') as [string, string],
  },
  notReceivedNoFee: {
    es: Array(2).fill('No la incluimos en el pago: se te abona el resto en crédito en tienda.') as [string, string],
    en: Array(2).fill('We did not include it in the payment: the rest will be added to your store credit.') as [string, string],
  },
  versionHigher: {
    es: ['Te abonamos $330.00 en crédito en tienda por tu Charizard (Base · #4) (X).', 'Tu Charizard (Base · #4) (X) se abona en crédito en tienda; el monto está en tu solicitud.'],
    en: ['We will add $330.00 to your store credit for your Charizard (Base · #4) (X).', 'Your Charizard (Base · #4) (X) will be added to your store credit; you can see the amount in your request.'],
  },
  withdrawn: {
    es: ['Se respeta tu precio original: por esta carta se te abonan $330.00 en crédito en tienda.', 'Se respeta tu precio original; se abona en crédito en tienda.'],
    en: ['Your original price stands: $330.00 will be added to your store credit for this card.', 'Your original price stands; it will be added to your store credit.'],
  },
  revision: { es: ['Si aceptas, tu crédito quedaría en $610.00.', '$200.00'], en: ['If you accept, your store credit would be $610.00.', '$200.00'] },
  revisionReminder: { es: ['Si aceptas, tu crédito quedaría en $610.00.', '$200.00'], en: ['If you accept, your store credit would be $610.00.', '$200.00'] },
};

describe('criterios 39, 44 y 45 — crédito', () => {
  it.each(Object.keys(MAILS).flatMap((k) => LOCALES.map((l) => [k, l] as const)))('%s %s: dice crédito, sin efectivo como pago ni porcentaje', (k, l) => {
    const [withFigure, withoutFigure] = CREDIT_TEXT[k][l].map((t) => mx(t, l));
    const m = MAILS[k](pay(), l);
    const n = MAILS[k](NO_FIGURE, l);
    expect(m.text).toContain(withFigure);
    expect(m.html).toContain(withFigure.replace(/^(CRÉDITO EN TIENDA|STORE CREDIT): /, ''));
    expect(n.text).toContain(withoutFigure);
    for (const part of [m.subject, m.text, m.html, n.subject, n.text, n.html]) {
      expect(part).not.toMatch(NOT_CREDIT);
      // El HTML usa `%` en anchos: el porcentaje solo se mide en lo que se lee.
      expect(part.replace(/<[^>]*>/g, ' ')).not.toMatch(/\d\s?%/);
    }
    // Sin cifra calculable no aparece ningún monto de la solicitud en efectivo como pago.
    if (k === 'persona' || k === 'reminderShip') for (const part of [n.text, n.html]) expect(part).not.toMatch(/\$[57]\d\d\.00|\$770/);
  });

  it.each(LOCALES)('versión que vale más %s: asunto y titular no aseguran «más»', (l) => {
    const m = MAILS.versionHigher(pay(), l);
    expect(m.subject).toBe(l === 'es' ? 'Confirmamos la versión de una carta de tu solicitud' : 'We confirmed the version of a card in your sell request');
    expect(m.text).toContain(l === 'es' ? 'Confirmamos la versión de tu carta' : "We confirmed your card's version");
  });
});

describe('persona: sin aceptar y oferta sin enviar', () => {
  it.each([
    ['es', 'Tras verificar te pagamos como elijas al aceptar la oferta: $700.00 por transferencia o $770.00 en crédito en tienda.', 'Te pagamos tras verificar; los montos y las formas de pago van en tu oferta.'],
    ['en', 'After we verify your cards, you get paid the way you choose when you accept the offer: $700.00 by bank transfer or $770.00 in store credit.', 'We will pay you after we verify your cards; your offer shows the amounts and how you can be paid.'],
  ] as const)('%s (criterios 40 y 41)', (l, both, unsent) => {
    expect(MAILS.persona(pay({ form: 'undecided' }), l).text).toContain(mx(both, l));
    const u = MAILS.persona(pay({ form: 'unsent', netCents: null }), l);
    expect(u.text).toContain(unsent);
    expect(u.text).not.toMatch(/SPEI|\$\d/);
  });
});

// =============================================================================== quién decide la forma
const line = (over: Record<string, unknown> = {}) => ({
  id: 'i1',
  productType: 'raw',
  itemStatus: 'pendiente',
  offerDecision: 'buy',
  offeredPriceCents: 70_000,
  revisedPriceCents: null,
  approvedPriceCents: null,
  creditCapMarketCents: null,
  finish: 'holofoil',
  card: { name: 'Charizard', number: '4', set: { name: 'Base' } },
  ...over,
});
const row = (over: Record<string, unknown> = {}, item: Record<string, unknown> = {}) => ({
  id: 'sr-1',
  status: 'aceptada',
  acceptedAt: AT,
  offerState: 'sent',
  closedAt: null,
  paidAt: null,
  payoutMethod: 'store_credit',
  payoutLockedAt: null,
  storeCreditBonusPct: 10,
  offerShippingFeeCents: 0,
  offerGrossCents: 70_000,
  items: [line(item)],
  ...over,
});
const of = (r: Record<string, unknown>, enabled = true) => sellerMailPayOf(r as never, enabled, new Date(), 'i1');

describe('sellerMailPayOf — leído de la fila', () => {
  it('crédito, sin aceptar, transferencia y oferta sin enviar', () => {
    expect(of(row())).toMatchObject({ form: 'credit', netCents: 77_000, lineCreditCents: 77_000, cashNetCents: 70_000 });
    expect(of(row({ acceptedAt: null, payoutMethod: 'spei' }))).toMatchObject({ form: 'undecided', netCents: 77_000 });
    expect(of(row({ payoutMethod: 'spei' })).form).toBe('transfer');
    expect(of(row({ acceptedAt: null, payoutMethod: 'spei', storeCreditBonusPct: null })).form).toBe('transfer');
    expect(of(row({ acceptedAt: null, payoutMethod: 'spei' }), false).form).toBe('transfer');
    expect(of(row({ acceptedAt: null, payoutMethod: 'spei', offerState: 'pending_authorization' })).form).toBe('unsent');
    expect(of(row({ acceptedAt: null, payoutMethod: 'spei', offerState: 'pending_authorization' }), false).form).toBe('transfer');
  });

  it('criterio 43: apagar tras elegir crédito no cambia nada; criterio 44: el tope de mercado manda (730, no 770)', () => {
    expect(of(row(), false)).toEqual(of(row(), true));
    expect(of(row({}, { creditCapMarketCents: 73_000 })).netCents).toBe(73_000);
  });

  it('criterio 45: sin cifra calculable ⇒ crédito con `null`', () => {
    expect(of(row({ offerState: null }))).toMatchObject({ form: 'credit', netCents: null, lineCreditCents: null, netIfAcceptedCents: null });
  });

  it('«si acepta»: la baja viva con su crédito', () => {
    const r = row({}, { itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: 20_000, revisionProposedAt: new Date() });
    expect(of(r).netIfAcceptedCents).toBe(22_000);
  });
});

// =============================================================================== llamadores
function world(r: Record<string, unknown> | Error) {
  const sent: { subject: string; text: string }[] = [];
  const findUnique = jest.fn(async () => {
    if (r instanceof Error) throw r;
    return r;
  });
  const user = { email: 'a@e2e.local', name: 'Ash', locale: 'es' };
  const item = { ...line({ itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: 20_000 }), sellRequestId: 'sr-1' };
  const prisma = {
    sellRequest: { findUnique },
    sellRequestItem: {
      findMany: jest.fn(async () => [item]),
      findUnique: jest.fn(async () => ({ ...item, sellRequest: { user } })),
    },
  };
  const logger = { warn: jest.fn(), error: jest.fn(), log: jest.fn() };
  const mail = { send: jest.fn(async (m: { subject: string; text: string }) => void sent.push(m)) };
  const service = Object.assign(Object.create(BuylistService.prototype), {
    prisma,
    mail,
    logger,
    storeCredit: { getConfig: async () => ({ enabled: true, bonusPct: 10, scope: [] }) },
    versionNamesOf: async () => ({ declared: 'A', received: 'B' }),
  }) as Record<string, (...a: unknown[]) => Promise<void>>;
  return { sent, logger, service, item, user };
}
const revised = () => row({}, { itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: 20_000, revisionProposedAt: new Date() });

type W = ReturnType<typeof world>;
const CALLERS: [string, () => Record<string, unknown>, (w: W) => Promise<void>, string][] = [
  ['propuesta', revised, (w) => w.service.sendRevisionMail(w.item, w.user, { reminder: false, proposedCents: 20_000, reasonCode: 'other', note: null, proposedAt: new Date() }), 'tu crédito quedaría en $220.00.'],
  ['retirada', () => row(), (w) => w.service.sendRevisionCancelledMail(w.item, w.user), 'se te abonan $770.00 en crédito'],
  ['versión', () => row(), (w) => w.service.sendVersionMail({ item: w.item, breakdown: { finalOfferCents: 70_000 } }, false, new Date(), w.user), 'Te abonamos $770.00 en crédito'],
  ['no llegó (lote)', () => ({ ...row(), user: { email: 'a@e2e.local', name: 'Ash', locale: 'es' } }), (w) => w.service.sendRejectItemsFlujoMail('sr-1', ['i1'], 'not_received', '', new Date(), false), 'en crédito en tienda'],
  ['no llegó (carta)', () => row(), (w) => w.service.sendFlujoRejectionMail({ ...w.item, sellRequest: { user: w.user } }, 'not_received', '', new Date(), false), 'en crédito en tienda'],
];

describe('quien llama pasa la forma vigente y un fallo no sale de ahí', () => {
  it.each(CALLERS)('%s', async (_name, r, call, expected) => {
    const w = world(r());
    await call(w);
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].text).toContain(expected);
  });

  const NEUTRAL: Record<string, string> = {
    propuesta: 'Precio que te proponemos: $200.00',
    retirada: 'Se respeta tu precio original por esta carta.',
    versión: 'Confirmamos la versión de tu Charizard (Base · #4) (B); el detalle está en tu solicitud.',
    'no llegó (lote)': 'No la incluimos en el pago.',
    'no llegó (carta)': 'No la incluimos en el pago.',
  };
  it.each(CALLERS)('%s: si la lectura falla, sale igual, sin afirmar forma de pago ni cifra', async (name, r, call) => {
    const w = world(r());
    // El lote lee la solicitud una vez antes (destinatario): falla solo la lectura de la forma de pago.
    const findUnique = (w.service as unknown as { prisma: { sellRequest: { findUnique: jest.Mock } } }).prisma.sellRequest.findUnique;
    if (name === 'no llegó (lote)') findUnique.mockImplementationOnce(async () => r());
    findUnique.mockImplementation(async () => {
      throw new Error('db caída');
    });
    await expect(call(w)).resolves.toBeUndefined();
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0].text).toContain(NEUTRAL[name]);
    expect(w.sent[0].text).not.toMatch(/crédito|SPEI|transferencia|se te deposita|se te abona|te pagamos|se paga/i);
    // La propuesta conserva sus dos precios (son de la carta, no de la forma de cobro); los demás no llevan monto.
    if (name !== 'propuesta') expect(w.sent[0].text).not.toMatch(/\$\d/);
    expect(w.logger.error).toHaveBeenCalled();
  });

  it.each(LOCALES)('redacción neutra en %s', (l) => {
    const unknown = pay({ form: 'unknown', netCents: null, lineCreditCents: null, netIfAcceptedCents: null });
    for (const k of Object.keys(MAILS).filter((k) => k !== 'persona' && k !== 'reminderShip')) {
      expect(MAILS[k](unknown, l).text).not.toMatch(/store credit|crédito|bank transfer|transferencia|we pay|te pagamos|you will be paid|se te deposita/i);
    }
  });

  const ship = async (batch: string, fresh: string | Error) => {
    const now = new Date('2026-09-09T18:00:00Z');
    const sent: { text: string }[] = [];
    const base = (payoutMethod: string) => ({
      ...row({ payoutMethod, offerNetCents: 70_000 }),
      shipDeadlineAt: new Date(now.getTime() + 20 * 3600 * 1000),
      shipmentCarrier: null,
      shipmentTrackingNumber: null,
      user: { email: 'a@e2e.local', name: 'Ash', locale: 'es' },
    });
    const updateMany = jest.fn(async () => ({ count: 1 }));
    const sweep = Object.assign(Object.create(BuylistSweepJobService.prototype), {
      prisma: {
        sellRequest: {
          findMany: async () => [base(batch)],
          findUnique: async () => {
            if (fresh instanceof Error) throw fresh;
            return base(fresh);
          },
          updateMany,
        },
      },
      mail: { send: async (m: { text: string }) => void sent.push(m) },
      logger: { warn: jest.fn(), error: jest.fn(), log: jest.fn() },
      settings: { getString: async () => 'off' },
    }) as { sendShipReminders(n: Date): Promise<number> };
    await sweep.sendShipReminders(now);
    return { sent, updateMany };
  };

  it('recordatorio de envío del barrido, en crédito', async () => {
    const { sent } = await ship('store_credit', 'store_credit');
    expect(sent[0].text).toContain('CRÉDITO EN TIENDA: $770.00');
    expect(sent[0].text).not.toMatch(/TRANSFERENCIA/);
  });

  it('cambia de método entre la lectura del lote y el envío: sale con la forma VIGENTE', async () => {
    const toCredit = await ship('spei', 'store_credit');
    expect(toCredit.sent[0].text).toContain('CRÉDITO EN TIENDA: $770.00');
    expect(toCredit.sent[0].text).not.toMatch(/SE TE DEPOSITAN|TRANSFERENCIA/);
    const toCash = await ship('store_credit', 'spei');
    expect(toCash.sent[0].text).toMatch(/SE TE DEPOSITAN|POR TRANSFERENCIA/);
  });

  it('si la relectura falla: no lanza, no sella y queda para la siguiente pasada', async () => {
    const { sent, updateMany } = await ship('store_credit', new Error('db caída'));
    expect(sent).toHaveLength(0);
    expect(updateMany).not.toHaveBeenCalled();
  });
});
