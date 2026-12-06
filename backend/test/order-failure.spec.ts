/** §PEDIDOS-FALLIDOS — unidades puras: saneo del motivo (PF-4), token HMAC de reintento (PF-10), tope diario (PF-8) y throttle (PF-10). */
import 'reflect-metadata';
import { createHmac } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { OrderFailureReason } from '@prisma/client';
import { sanitizeFailureDetail, failureFromPaymentError } from '../src/modules/orders/order-failure';
import { OrderRetryTokenService, ORDER_RETRY_TOKEN_TTL_MS } from '../src/modules/orders/order-retry-token.service';
import { OrderRecoveryMailJob, RECOVERY_DAILY_CAP, dayStart } from '../src/modules/orders/order-recovery-mail.job';
import { OrderRetryController } from '../src/modules/orders/order-retry.controller';
import { failPendingOrder } from '../src/modules/orders/reservation';
import { orderRecoveryTemplate } from '../src/modules/orders/mail/order-recovery.templates';

const ID = '11111111-2222-4333-8444-555555555555';
const svc = (secret = 'a'.repeat(40)) => new OrderRetryTokenService(new ConfigService({ JWT_ACCESS_SECRET: secret }));

describe('PF-4 · saneo de failureDetail', () => {
  it.each([['insufficient_funds', 'insufficient_funds'], ['a', 'a'], ['x'.repeat(40), 'x'.repeat(40)]])('%s ⇒ se conserva', (i, o) => expect(sanitizeFailureDetail(i)).toBe(o));
  it.each([['Insufficient'], ['x'.repeat(41)], [''], ['a b'], ['4242 4242'], ['a;drop'], [null], [undefined], [42], [{}]])('%j ⇒ null', (i) => expect(sanitizeFailureDetail(i)).toBeNull());
  it('del last_payment_error solo salen type/code/decline_code; decline_code gana a code; el reason lo da type', () => {
    expect(failureFromPaymentError({ type: 'card_error', code: 'card_declined', decline_code: 'insufficient_funds', message: 'PAN 4242', payment_method: {} })).toEqual({ reason: 'bank_declined', detail: 'insufficient_funds' });
    expect(failureFromPaymentError({ type: 'card_error', code: 'expired_card' })).toEqual({ reason: 'bank_declined', detail: 'expired_card' });
    expect(failureFromPaymentError({ type: 'api_error', code: 'x' })).toEqual({ reason: 'other', detail: 'x' });
    expect(failureFromPaymentError(undefined)).toEqual({ reason: 'other', detail: null });
    expect(failureFromPaymentError('boom')).toEqual({ reason: 'other', detail: null });
  });
});

describe('PF-2 · failPendingOrder escribe el motivo en la MISMA sentencia del CAS', () => {
  it('un solo updateMany con where {id,pending} y data con status+failureReason+failureDetail saneado+failedAt', async () => {
    const updateMany = jest.fn().mockResolvedValue({ count: 0 });
    const ok = await failPendingOrder({ order: { updateMany } } as never, 'o1', { reason: 'bank_declined', detail: 'No Es Codigo' });
    expect(ok).toBe(false);
    expect(updateMany).toHaveBeenCalledTimes(1);
    const arg = updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'o1', status: 'pending' });
    expect(arg.data).toMatchObject({ status: 'failed', failureReason: 'bank_declined', failureDetail: null });
    expect(arg.data.failedAt).toBeInstanceOf(Date);
  });
});

describe('PF-10 · token HMAC de reintento', () => {
  const now = new Date('2026-12-06T12:00:00Z');
  it('ida y vuelta, 72 h exactas', () => {
    const s = svc();
    const t = s.issue(ID, now);
    expect(t).toMatch(/^v1\.[0-9a-f-]{36}\.\d+\.[A-Za-z0-9_-]{43}$/);
    expect(s.verify(t, now)).toBe(ID);
    expect(s.verify(t, new Date(now.getTime() + ORDER_RETRY_TOKEN_TTL_MS - 1000))).toBe(ID);
    expect(s.verify(t, new Date(now.getTime() + ORDER_RETRY_TOKEN_TTL_MS))).toBeNull();
  });
  it('falsificaciones ⇒ null: otra clave, pedido cambiado, exp alargado, firma truncada, basura, no-string', () => {
    const s = svc();
    const t = s.issue(ID, now);
    const [v, id, exp, mac] = t.split('.');
    for (const bad of [
      svc('b'.repeat(40)).verify(t, now),
      s.verify([v, '99999999-2222-4333-8444-555555555555', exp, mac].join('.'), now),
      s.verify([v, id, String(Number(exp) + 100000), mac].join('.'), now),
      s.verify([v, id, exp, mac.slice(0, -1)].join('.'), now),
      s.verify([v, id, exp, mac + 'A'].join('.'), now),
      s.verify(`v2.${id}.${exp}.${mac}`, now),
      s.verify('', now), s.verify('a.b.c', now), s.verify(undefined, now), s.verify(42, now), s.verify('x'.repeat(500), now),
    ]) expect(bad).toBeNull();
  });
  it('sin secreto ⇒ verify null e issue lanza (nunca firma con clave vacía)', () => {
    // `new ConfigService({})` cae a `process.env` (CI define JWT_ACCESS_SECRET): se retira de verdad y se restaura.
    const prev = process.env.JWT_ACCESS_SECRET;
    delete process.env.JWT_ACCESS_SECRET;
    try {
      const s = new OrderRetryTokenService(new ConfigService({}));
      expect(s.verify('v1.a.b.c')).toBeNull();
      expect(() => s.issue(ID)).toThrow();
    } finally {
      if (prev !== undefined) process.env.JWT_ACCESS_SECRET = prev;
    }
  });
  it('propósito único: la clave derivada NO es el secreto crudo (un HMAC con el secreto crudo no valida)', () => {
    const secret = 'a'.repeat(40);
    const exp = Math.floor(now.getTime() / 1000) + 1000;
    const payload = `v1.${ID}.${exp}`;
    const rawMac = createHmac('sha256', secret).update(payload).digest('base64url');
    expect(svc(secret).verify(`${payload}.${rawMac}`, now)).toBeNull();
  });
  it('throttle 20/min por IP sobre el endpoint público', () => {
    const h = OrderRetryController.prototype.resolve;
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', h)).toBe(20);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', h)).toBe(60_000);
  });
});

describe('PF-8 · tope duro de 30 al día', () => {
  const mk = (alreadyToday: number, candidates: number) => {
    const order = {
      count: jest.fn().mockResolvedValue(alreadyToday),
      findMany: jest.fn().mockResolvedValue(Array.from({ length: candidates }, (_, i) => ({ id: `o${i}` }))),
      findUnique: jest.fn().mockImplementation(async ({ where }: { where: { id: string } }) => ({
        id: where.id, status: 'failed', orderNumber: 'TCG-1', locale: null, guestEmail: `${where.id}@x.com`, createdAt: new Date(), recoveryEmailSentAt: null, user: null, items: [], accessoryLines: [],
      })),
      findFirst: jest.fn().mockResolvedValue(null),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const send = jest.fn().mockResolvedValue({});
    const job = new OrderRecoveryMailJob({ order, cardShowLead: { findFirst: jest.fn().mockResolvedValue(null) } } as never, { get: jest.fn().mockResolvedValue(true) } as never, svc(), new ConfigService({}), { send });
    return { job, send };
  };
  it('con 28 ya enviados hoy solo salen 2 y registra el tope', async () => {
    const { job, send } = mk(RECOVERY_DAILY_CAP - 2, 5);
    const r = await job.run();
    expect([r.sent, send.mock.calls.length, r.capReached]).toEqual([2, 2, true]);
  });
  it('con 30 ya enviados no sale ninguno', async () => {
    const { job, send } = mk(RECOVERY_DAILY_CAP, 3);
    expect((await job.run()).sent).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
  it('el día es el de México (UTC−6)', () => {
    expect(dayStart(new Date('2026-12-06T05:59:00Z')).toISOString()).toBe('2026-12-05T06:00:00.000Z');
    expect(dayStart(new Date('2026-12-06T06:00:00Z')).toISOString()).toBe('2026-12-06T06:00:00.000Z');
  });
});

describe('PF-9 · plantilla', () => {
  it('es/en, máx. 5 nombres + «y N más», sin importes', () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    const es = orderRecoveryTemplate({ orderNumber: 'TCG-7', names, retryUrl: 'https://x.mx/es/reintentar?t=T' }, 'es');
    expect(es.subject).toBe('Tu pago en TCG HUNT no se completó');
    expect(es.text).toContain('y 2 más');
    expect(es.text).not.toContain('- F');
    const en = orderRecoveryTemplate({ orderNumber: 'TCG-7', names: ['A'], retryUrl: 'https://x.mx/en/reintentar?t=T' }, 'en');
    expect(en.subject).toBe("Your TCG HUNT payment didn't go through");
    expect(en.text).toContain('one-time notice');
    expect(es.html + en.html).not.toMatch(/\$|MXN|utm_/i);
  });
  it('el enum cubre los 6 motivos del contrato', () => {
    expect(Object.values(OrderFailureReason).sort()).toEqual(['bank_declined', 'canceled', 'expired', 'internal_error', 'other', 'superseded']);
  });
});
