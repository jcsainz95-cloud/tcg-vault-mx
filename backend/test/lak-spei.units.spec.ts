/**
 * lak-spei.units.spec.ts — unidades de §LAK + §SPEI (API_CONTRACT_LAK_SPEI). Sin BD ni red: Stripe SIMULADO con un cliente falso.
 * SPEI-4 (parámetros EXACTOS del PI de transferencia y el de tarjeta intacto), SPEI-22 (nombres de Stripe), mínimos, capacidad, textos de México,
 * constante del lugar y paridad del WhatsApp con el frontend.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { StripeService, speiInstructionsOf } from '../src/modules/payments/stripe.service';
import { LAK_PICKUP, PICKUP_OVERDUE_DAYS, PICKUP_REMINDER_DAYS, pickupDtoOf, pickupWhatsappText, pickupWhatsappUrl } from '../src/modules/orders/lak-pickup';
import {
  pickupBlockRows,
  pickupReadyTemplate,
  speiExpiredTemplate,
  speiInstructionsTemplate,
  speiPartialTemplate,
  speiReminderTemplate,
  speiReturnNote,
  speiReturnTemplate,
} from '../src/modules/payments/spei/spei.templates';
import * as supportContactModule from '../src/modules/mail/support-contact';
import { orderRefundedTemplate } from '../src/modules/orders/mail/order-notice.templates';
import { refundNoticeTemplate } from '../src/modules/payments/refunds/mail/refund-notice.templates';
import { SETTING_DEFAULTS, SETTING_VALIDATORS, SettingKey } from '../src/modules/settings/settings.constants';
import { opsDigestLines } from '../src/modules/spend-alerts/spend-alert.mail';
import { SPEI_RETURN_BACKOFF_MIN, SPEI_RETURN_MAX_ATTEMPTS } from '../src/modules/payments/spei/spei.service';

function stripeWith(client: unknown): StripeService {
  const svc = new StripeService({ get: () => undefined } as unknown as ConfigService);
  (svc as unknown as { client: unknown }).client = client;
  return svc;
}
const piOf = (over: Record<string, unknown> = {}) => ({
  id: 'pi_1',
  status: 'requires_action',
  amount: 12300,
  customer: 'cus_1',
  next_action: {
    type: 'display_bank_transfer_instructions',
    display_bank_transfer_instructions: {
      amount_remaining: 5000,
      currency: 'mxn',
      reference: 'REF123',
      hosted_instructions_url: 'https://payments.stripe.test/i/1',
      financial_addresses: [{ type: 'spei', spei: { clabe: '646180110400000007', bank_name: 'STP', bank_code: '646' } }],
    },
  },
  ...over,
});

describe('SPEI-4/22 — parámetros del PaymentIntent (Stripe simulado, API 2024-06-20)', () => {
  it('la transferencia lleva customer, payment_method_types, customer_balance y mx_bank_transfer; NO lleva automatic_payment_methods ni oxxo', async () => {
    const create = jest.fn().mockResolvedValue(piOf());
    const svc = stripeWith({ paymentIntents: { create } });
    const read = await svc.createSpeiPaymentIntent({ amountCents: 12300, customerId: 'cus_1', metadata: { orderId: 'o1' }, idempotencyKey: 'pi-order-o1' });
    expect(create).toHaveBeenCalledTimes(1);
    const [params, opts] = create.mock.calls[0];
    expect(params).toEqual({
      amount: 12300,
      currency: 'mxn',
      customer: 'cus_1',
      payment_method_types: ['customer_balance'],
      payment_method_data: { type: 'customer_balance' },
      payment_method_options: { customer_balance: { funding_type: 'bank_transfer', bank_transfer: { type: 'mx_bank_transfer' } } },
      confirm: true,
      metadata: { orderId: 'o1' },
    });
    expect(params).not.toHaveProperty('automatic_payment_methods');
    expect(params).not.toHaveProperty('allowed_payment_method_types'); // API fijada 2024-06-20
    expect(JSON.stringify(params)).not.toMatch(/oxxo/i);
    expect(opts).toEqual({ idempotencyKey: 'pi-order-o1' });
    // Instrucciones de `next_action` y recibido parcial = amount − amount_remaining.
    expect(read.instructions).toEqual({ clabe: '646180110400000007', bankName: 'STP', reference: 'REF123', amountRemainingCents: 5000, hostedInstructionsUrl: 'https://payments.stripe.test/i/1' });
    expect(read.receivedCents).toBe(7300);
    expect(read.customerId).toBe('cus_1');
  });

  it('el PaymentIntent de TARJETA es idéntico a hoy (automatic_payment_methods, sin customer ni tipos explícitos)', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'pi_c', client_secret: 'sec' });
    const svc = stripeWith({ paymentIntents: { create } });
    await svc.createPaymentIntent({ amountCents: 5000, metadata: { orderId: 'o1' }, idempotencyKey: 'pi-order-o1' });
    expect(create.mock.calls[0][0]).toEqual({ amount: 5000, currency: 'mxn', metadata: { orderId: 'o1' }, automatic_payment_methods: { enabled: true } });
  });

  it('mínimo MX$10.00 y máximo MX$999,999.99 se rechazan ANTES de llamar a Stripe', async () => {
    const create = jest.fn();
    const svc = stripeWith({ paymentIntents: { create } });
    await expect(svc.createSpeiPaymentIntent({ amountCents: 999, customerId: 'c', metadata: {}, idempotencyKey: 'k' })).rejects.toMatchObject({ code: 'AMOUNT_TOO_LOW' });
    await expect(svc.createSpeiPaymentIntent({ amountCents: 100_000_000, customerId: 'c', metadata: {}, idempotencyKey: 'k' })).rejects.toMatchObject({ code: 'AMOUNT_TOO_LARGE' });
    expect(create).not.toHaveBeenCalled();
    create.mockResolvedValue(piOf({ amount: 1000, next_action: null }));
    await svc.createSpeiPaymentIntent({ amountCents: 1000, customerId: 'c', metadata: {}, idempotencyKey: 'k' });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('el Customer es POR PEDIDO: se crea con la llave `cus-order-<id>` que le dan los llamadores', async () => {
    const create = jest.fn().mockResolvedValue({ id: 'cus_9' });
    const svc = stripeWith({ customers: { create } });
    expect(await svc.createCustomer({ email: 'a@b.mx', metadata: { orderId: 'o1' }, idempotencyKey: 'cus-order-o1' })).toEqual({ id: 'cus_9' });
    expect(create).toHaveBeenCalledWith({ email: 'a@b.mx', metadata: { orderId: 'o1' } }, { idempotencyKey: 'cus-order-o1' });
  });

  it('`speiInstructionsOf` lee la ruta documentada y devuelve null sin CLABE; el parcial no se calcula de amount_received', () => {
    expect(speiInstructionsOf(piOf() as never)?.clabe).toBe('646180110400000007');
    expect(speiInstructionsOf({ next_action: null } as never)).toBeNull();
    expect(speiInstructionsOf({ next_action: { display_bank_transfer_instructions: { financial_addresses: [{ type: 'zengin' }] } } } as never)).toBeNull();
  });

  it('devolución de saldo: `origin=customer_balance` + customer + amount + currency mxn, con llave idempotente', async () => {
    const create = jest.fn().mockResolvedValue({ id: 're_1', status: 'pending' });
    const svc = stripeWith({ refunds: { create } });
    await svc.createBalanceReturn({ customerId: 'cus_1', amountCents: 3000, idempotencyKey: 'spei-return-t1', metadata: { speiReturnId: 'x' } });
    expect(create).toHaveBeenCalledWith({ origin: 'customer_balance', customer: 'cus_1', amount: 3000, currency: 'mxn', metadata: { speiReturnId: 'x' } }, { idempotencyKey: 'spei-return-t1' });
    await expect(svc.createBalanceReturn({ customerId: 'c', amountCents: 0, idempotencyKey: 'k', metadata: {} })).rejects.toThrow();
  });
});

describe('SPEI regla 5 — capacidad de la cuenta (payment_method_configurations + sondeo)', () => {
  const list2 = (available: boolean) => jest.fn().mockResolvedValue({ data: [{ id: 'pmc_1', customer_balance: { available } }] });
  const list = (available: boolean | undefined) => jest.fn().mockResolvedValue({ data: [{ id: 'pmc_1', customer_balance: available === undefined ? undefined : { available } }] });
  it('la señal principal es `customer_balance.available`; en false no se sondea', async () => {
    const piCreate = jest.fn();
    const svc = stripeWith({ paymentMethodConfigurations: { list: list(false) }, paymentIntents: { create: piCreate }, customers: { create: jest.fn() } });
    expect(await svc.speiCapability()).toMatchObject({ available: false, source: 'payment_method_configurations' });
    expect(piCreate).not.toHaveBeenCalled();
  });
  it('en true se refuerza con un PI de MX$10 SIN confirmar (solo `customer_balance`) y se CANCELA', async () => {
    const piCreate = jest.fn().mockResolvedValue({ id: 'pi_probe' });
    const cancel = jest.fn().mockResolvedValue({});
    const svc = stripeWith({ paymentMethodConfigurations: { list: list(true) }, paymentIntents: { create: piCreate, cancel }, customers: { list: jest.fn().mockResolvedValue({ data: [] }), create: jest.fn().mockResolvedValue({ id: 'cus_probe' }) } });
    expect(await svc.speiCapability()).toMatchObject({ available: true, source: 'probe' });
    const params = piCreate.mock.calls[0][0];
    expect(params).toMatchObject({ amount: 1000, currency: 'mxn', customer: 'cus_probe', payment_method_types: ['customer_balance'] });
    expect(params).not.toHaveProperty('confirm');
    expect(cancel).toHaveBeenCalledWith('pi_probe');
  });
  it('el Customer de sondeo es UNO fijo y reutilizado: si ya existe (por su correo reservado) no se crea otro', async () => {
    const create = jest.fn();
    const list = jest.fn().mockResolvedValue({ data: [{ id: 'cus_fixed' }] });
    const piCreate = jest.fn().mockResolvedValue({ id: 'pi_probe' });
    const svc = stripeWith({ paymentMethodConfigurations: { list: list2(true) }, paymentIntents: { create: piCreate, cancel: jest.fn().mockResolvedValue({}) }, customers: { list, create } });
    await svc.speiCapability();
    await svc.speiCapability();
    expect(create).not.toHaveBeenCalled();
    expect(list).toHaveBeenCalledWith({ email: StripeService.SPEI_PROBE_EMAIL, limit: 1 });
    expect(piCreate.mock.calls.every((c) => c[0].customer === 'cus_fixed')).toBe(true);
  });
  it('CUALQUIER error de Stripe ⇒ available=false (sin depender del código del error)', async () => {
    const boom = Object.assign(new Error('x'), { code: 'whatever_stripe_says' });
    expect((await stripeWith({ paymentMethodConfigurations: { list: jest.fn().mockRejectedValue(boom) } }).speiCapability()).available).toBe(false);
    const svc = stripeWith({ paymentMethodConfigurations: { list: list(true) }, customers: { list: jest.fn().mockResolvedValue({ data: [] }), create: jest.fn().mockResolvedValue({ id: 'c' }) }, paymentIntents: { create: jest.fn().mockRejectedValue(boom), cancel: jest.fn() } });
    const r = await svc.speiCapability();
    expect(r).toMatchObject({ available: false, source: 'probe', detail: 'whatever_stripe_says' });
  });
  it('sin la bandera en la configuración (cuenta sin SPEI) ⇒ false', async () => {
    expect((await stripeWith({ paymentMethodConfigurations: { list: list(undefined) } }).speiCapability()).available).toBe(false);
  });
});

describe('§LAK — el lugar y el WhatsApp salen de UNA constante', () => {
  it('dirección completa y plazos', () => {
    expect(LAK_PICKUP.address).toBe('Lak Rincón Deli, Pico de Verapaz 435, local 1, Jardines en la Montaña, Tlalpan, CDMX');
    expect([...PICKUP_REMINDER_DAYS]).toEqual([7, 14]);
    expect(PICKUP_OVERDUE_DAYS).toBe(30);
  });
  it('LAK-7: el enlace usa el número público con el folio codificado (es/en) y NINGÚN otro número', () => {
    const es = pickupWhatsappUrl('TCG-000123', 'es');
    expect(es).toBe(`https://wa.me/525564893921?text=${encodeURIComponent('Hola, quiero agendar mi cita para recoger mi pedido TCG-000123 en Lak Rincón Deli.')}`);
    expect(pickupWhatsappUrl('TCG-000123', 'en')).toBe(`https://wa.me/525564893921?text=${encodeURIComponent("Hi, I'd like to schedule a pickup appointment for order TCG-000123 at Lak Rincón Deli.")}`);
    expect(pickupWhatsappText('X', 'en')).toContain('pickup appointment');
  });
  it('el número del servidor es el MISMO de `CONTACT_PHONE` del frontend (única fuente)', () => {
    const f = join(__dirname, '..', '..', 'frontend', 'src', 'lib', 'about.ts');
    if (!existsSync(f)) return; // el backend corre solo en su imagen: la paridad se mide en el monorepo
    const m = /CONTACT_PHONE_INTL\s*=\s*'([^']+)'/.exec(readFileSync(f, 'utf8'));
    expect(m).not.toBeNull();
    expect(m![1]).toBe(LAK_PICKUP.whatsappIntl);
  });
  it('`pickup` del DTO: solo pedido `pickup_lak` PAGADO y NO entregado', () => {
    const base = { fulfillment: 'pickup_lak', status: 'settled', orderNumber: 'TCG-1', locale: 'es' };
    expect(pickupDtoOf(base, false)).toEqual({ address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl('TCG-1', 'es') });
    expect(pickupDtoOf(base, true)).toBeUndefined();
    expect(pickupDtoOf({ ...base, status: 'pending' }, false)).toBeUndefined();
    expect(pickupDtoOf({ ...base, fulfillment: 'ship' }, false)).toBeUndefined();
  });
});

describe('textos de México (correos)', () => {
  const instr = { orderNumber: 'TCG-1', clabe: '646180110400000007', bankName: 'STP', reference: 'REF1', amountRemainingCents: 12300, expiresAt: new Date('2026-12-14T18:00:00Z'), hostedInstructionsUrl: 'https://payments.stripe.test/i/1', orderUrl: 'https://x.test/es/pedido?token=t' };

  it('SPEI-17: instrucciones con CLABE, banco, referencia, monto exacto, plazo y enlace de Stripe', () => {
    const m = speiInstructionsTemplate(instr, 'es');
    for (const t of ['646180110400000007', 'STP', 'REF1', '$123.00', 'https://payments.stripe.test/i/1']) expect(m.text).toContain(t);
    expect(m.html).toContain('646180110400000007');
    expect(m.text).toMatch(/antes del .*2026/);
  });
  describe('SP-31: el buzón de soporte en los tres correos de instrucciones', () => {
    const mails = {
      pendiente: (l: 'es' | 'en') => speiInstructionsTemplate(instr, l),
      recordatorio: (l: 'es' | 'en') => speiReminderTemplate({ ...instr, hoursLeft: 24 }, l),
      parcial: (l: 'es' | 'en') => speiPartialTemplate({ ...instr, receivedCents: 100 }, l),
    };
    const kinds = Object.keys(mails) as (keyof typeof mails)[];
    const phrase = (l: 'es' | 'en', to: string) =>
      l === 'es' ? `Si un dato de entrega está mal, escríbenos a ${to} con tu número de pedido.` : `If a delivery detail is wrong, write to ${to} with your order number.`;
    const prev = process.env.SUPPORT_EMAIL;
    afterEach(() => {
      if (prev === undefined) delete process.env.SUPPORT_EMAIL;
      else process.env.SUPPORT_EMAIL = prev;
      jest.restoreAllMocks();
    });

    it.each(kinds)('%s: la frase, texto y HTML, es y en, con el buzón vigente', (kind) => {
      process.env.SUPPORT_EMAIL = 'buzon-prueba@example.test';
      for (const l of ['es', 'en'] as const) {
        const m = mails[kind](l);
        expect(m.text).toContain(phrase(l, 'buzon-prueba@example.test'));
        expect(m.html).toContain(phrase(l, 'buzon-prueba@example.test'));
      }
    });

    it.each(kinds)('%s: el buzón va escapado en el HTML', (kind) => {
      process.env.SUPPORT_EMAIL = '<b>x</b>@example.test';
      const m = mails[kind]('es');
      expect(m.html).toContain(phrase('es', '&lt;b&gt;x&lt;/b&gt;@example.test'));
      expect(m.html).not.toContain('<b>x</b>');
    });

    it.each(kinds)('%s: sin buzón se omite SOLO esa frase', (kind) => {
      for (const l of ['es', 'en'] as const) {
        process.env.SUPPORT_EMAIL = 'buzon-prueba@example.test';
        const full = mails[kind](l);
        expect(full.text).toContain(phrase(l, 'buzon-prueba@example.test'));
        const spy = jest.spyOn(supportContactModule, 'supportContact').mockReturnValue('');
        const bare = mails[kind](l);
        spy.mockRestore();
        expect(bare.text).not.toMatch(/dato de entrega|delivery detail/);
        expect(bare.html).not.toMatch(/dato de entrega|delivery detail/);
        expect(bare.text).toBe(full.text.replace(`\n\n${phrase(l, 'buzon-prueba@example.test')}`, ''));
      }
    });
  });

  it('SP-27: en el texto plano cada enlace lleva su rótulo (es y en)', () => {
    const lines = (l: 'es' | 'en') => speiInstructionsTemplate(instr, l).text.split('\n');
    expect(lines('es')).toEqual(expect.arrayContaining([`Ver mi pedido: ${instr.orderUrl}`, `Instrucciones de Stripe: ${instr.hostedInstructionsUrl}`]));
    expect(lines('en')).toEqual(expect.arrayContaining([`See my order: ${instr.orderUrl}`, `Stripe instructions: ${instr.hostedInstructionsUrl}`]));
  });
  describe('SP-21: la fecha límite con hora no deja «..»', () => {
    // Fechas FIJAS (CDMX): 1:12 p.m. y 9:05 a.m. En es-MX la hora ya termina en punto; en en-US no.
    const at = [new Date('2026-03-05T19:12:00Z'), new Date('2026-03-05T15:05:00Z')];
    const mails = {
      instrucciones: (expiresAt: Date, l: 'es' | 'en') => speiInstructionsTemplate({ ...instr, expiresAt }, l),
      recordatorio: (expiresAt: Date, l: 'es' | 'en') => speiReminderTemplate({ ...instr, expiresAt, hoursLeft: 6 }, l),
      parcial: (expiresAt: Date, l: 'es' | 'en') => speiPartialTemplate({ ...instr, expiresAt, receivedCents: 100 }, l),
    };
    const deadline = { es: String.raw`5 de marzo de 2026 a las (1:12\s[p]\.\s?m\.|9:05\s[a]\.\s?m\.)`, en: String.raw`March 5, 2026 at (1:12\sPM|9:05\sAM)\.` };
    const next = { es: ' Reservamos tus piezas', en: ' We hold your items' };

    it.each(Object.keys(mails) as (keyof typeof mails)[])('%s (texto y HTML, es y en)', (kind) => {
      for (const d of at) {
        for (const l of ['es', 'en'] as const) {
          const m = mails[kind](d, l);
          for (const body of [m.text, m.html!]) {
            expect(body).toMatch(new RegExp(deadline[l] + next[l]));
            expect(body).not.toMatch(/[ap]\.\s?m\.\./i);
          }
        }
      }
    });

    it('preencabezado del correo de instrucciones: un solo punto tras la hora', () => {
      for (const d of at) {
        for (const l of ['es', 'en'] as const) {
          const html = mails.instrucciones(d, l).html!;
          const before = l === 'es' ? 'por SPEI antes del ' : 'by SPEI before ';
          expect(html).toMatch(new RegExp(before + deadline[l] + '&zwnj;'));
        }
      }
    });
  });
  it('SPEI-21: con pickup el correo de instrucciones NO lleva botón de cita (llega al confirmar el pago)', () => {
    const m = speiInstructionsTemplate({ ...instr, pickup: true }, 'es');
    expect(m.html).not.toContain('wa.me');
    expect(m.text).not.toContain('wa.me');
    expect(m.text).toContain('Cuando confirmemos tu pago');
  });
  it('recordatorio 24 h / 6 h y parcial «Recibimos MX$X; faltan MX$Y»', () => {
    expect(speiReminderTemplate({ ...instr, hoursLeft: 6 }, 'es').subject).toContain('6 h');
    expect(speiReminderTemplate({ ...instr, hoursLeft: 24 }, 'en').subject).toContain('24 h');
    const p = speiPartialTemplate({ ...instr, amountRemainingCents: 5000, receivedCents: 7300 }, 'es');
    expect(p.subject).toContain('parcial');
    expect(p.text).toContain('Recibimos $73.00; faltan $50.00');
  });
  it('devoluciones: a la cuenta de origen, hasta 5 días hábiles, SIN pedir CLABE (México)', () => {
    for (const l of ['es', 'en'] as const) {
      const note = speiReturnNote(l);
      expect(note).toMatch(/5 (días hábiles|business days)/);
      expect(note).not.toMatch(/te pedirá|will ask you|Stripe te pedirá/i);
    }
    expect(speiReturnNote('es')).toContain('cuenta desde la que pagaste');
    for (const reason of ['late', 'excess', 'partial_expired', 'orphan'] as const) {
      const r = speiReturnTemplate({ orderNumber: 'TCG-1', amountCents: 7300, reason }, 'es');
      expect(r.text).toContain('$73.00');
      expect(r.text).toContain('5 días hábiles');
    }
    expect(speiExpiredTemplate({ orderNumber: 'TCG-1' }, 'es').text).not.toContain('Devolvemos');
  });
  it('SPEI-18: el reembolso de un pedido pagado por SPEI dice «cuenta desde la que pagaste; hasta 5 días hábiles» y el de tarjeta sigue igual', () => {
    const spei = orderRefundedTemplate({ orderId: 'o1', orderNumber: 'TCG-1', totalCents: 12300, viaSpei: true }, 'es');
    expect(spei.text).toContain('cuenta desde la que pagaste');
    expect(spei.text).toContain('5 días hábiles');
    expect(spei.text).not.toContain('Tu banco decide cuándo aparece');
    const card = orderRefundedTemplate({ orderId: 'o1', orderNumber: 'TCG-1', totalCents: 12300 }, 'es');
    expect(card.text).toContain('Tu banco decide cuándo aparece');
    const av12 = refundNoticeTemplate({ reference: 'TCG-1', orderNumber: 'TCG-1', cards: [{ name: 'Charizard', setName: null, reason: 'not_found', amountCents: 5000 }], nothingShips: false, variant: 'item_missing', totalCents: 5000, viaSpei: true }, 'en');
    expect(av12.text).toContain('5 business days');
  });
  it('LAK-9: el bloque «Cómo recoger» trae folio, dirección, botón con el folio y la nota «Sin cita…»; ningún rastreo', () => {
    const wa = pickupWhatsappUrl('TCG-9', 'es');
    const b = pickupBlockRows({ orderNumber: 'TCG-9', address: LAK_PICKUP.address, whatsappUrl: wa }, 'es');
    const text = b.text.join('\n');
    expect(text).toContain('TCG-9');
    expect(text).toContain(LAK_PICKUP.address);
    expect(text).toContain('Sin cita no podemos entregarte');
    expect(text).toContain(wa);
    expect(text).not.toMatch(/gu[ií]a|rastreo|tracking/i);
    const ready = pickupReadyTemplate({ orderNumber: 'TCG-9', address: LAK_PICKUP.address, whatsappUrl: wa, kind: 'remind', days: 7 }, 'es');
    expect(ready.text).toContain('7 días');
  });
});

describe('ajustes nuevos (super_admin, @MoneyOut)', () => {
  it('defaults y validadores', () => {
    expect(SETTING_DEFAULTS[SettingKey.LAK_PICKUP_ENABLED]).toBe(true);
    expect(SETTING_DEFAULTS[SettingKey.SPEI_MODE]).toBe('auto');
    expect(SETTING_DEFAULTS[SettingKey.SPEI_RESERVATION_TTL_HOURS]).toBe(24);
    const v = SETTING_VALIDATORS;
    expect(v[SettingKey.SPEI_MODE]('auto')).toBeNull();
    expect(v[SettingKey.SPEI_MODE]('off')).toBeNull();
    expect(v[SettingKey.SPEI_MODE]('on')).not.toBeNull();
    expect(v[SettingKey.SPEI_RESERVATION_TTL_HOURS](24)).toBeNull();
    expect(v[SettingKey.SPEI_RESERVATION_TTL_HOURS](168)).toBeNull();
    for (const bad of [23, 169, 72.5, '72', null]) expect(v[SettingKey.SPEI_RESERVATION_TTL_HOURS](bad)).not.toBeNull();
    expect(v[SettingKey.LAK_PICKUP_ENABLED](true)).toBeNull();
    expect(v[SettingKey.LAK_PICKUP_ENABLED]('on')).not.toBeNull();
  });
  it('backoff de devoluciones 10-20-40-80-160 y 6 intentos', () => {
    expect([...SPEI_RETURN_BACKOFF_MIN]).toEqual([10, 20, 40, 80, 160]);
    expect(SPEI_RETURN_MAX_ATTEMPTS).toBe(6);
  });
});

describe('informe diario (LAK A.4 / SPEI regla 9): pedidos por recoger y cuarentena', () => {
  it('una línea por tema, en es y en; nada si no hay nada que decir', () => {
    const o = { toPickUp: 3, oldestPickupDays: 12, pickupOverdue: 1, quarantineCount: 2, quarantineCents: 150000 };
    const es = opsDigestLines(o, 'es');
    expect(es).toHaveLength(2);
    expect(es[0]).toContain('Por recoger en persona: 3');
    expect(es[0]).toContain('el más antiguo 12 d');
    expect(es[0]).toContain('1 sin recoger a 30 días');
    expect(es[1]).toContain('cuarentena');
    expect(es[1]).toContain('$1,500.00');
    expect(opsDigestLines(o, 'en')[0]).toContain('To pick up in person: 3');
    expect(opsDigestLines({ toPickUp: 0, oldestPickupDays: null, pickupOverdue: 0, quarantineCount: 0, quarantineCents: 0 }, 'es')).toEqual([]);
  });
});
