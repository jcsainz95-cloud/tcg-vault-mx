/**
 * card-show-boletos-e2b-entregar.e2e-spec.ts — §CARDSHOW-BOLETOS E2b (2 de 2) contra la aplicación armada: correo de boletos con
 * QR (CSB-11, CSB-38), avisos de dinero devuelto y alertas internas (CSB-31), cobro sin compra (CSB-53), consulta pública del
 * boleto (CSB-12, CSB-14, CSB-41) y «Reenviar mis boletos» (CSB-42). Stripe es un doble y el correo se captura: nada sale.
 */
import { Logger } from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { BinaryBitmap, DecodeHintType, HybridBinarizer, NotFoundException, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import sharp from 'sharp';
import { E2EHarness } from './helpers/e2e-app';
import { FakeIntent, FakeRefund, FakeStripe } from './helpers/card-show-fake-stripe';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowOrderJobsService } from '../../src/modules/card-show/eventos/card-show-order-jobs.service';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { CreateCardShowOrderDto } from '../../src/modules/card-show/eventos/card-show-orders.dto';
import { CardShowThrottleService } from '../../src/modules/card-show/card-show-throttle.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { AuditService } from '../../src/modules/audit/audit.service';

/** Letra por letra (DECISIONES, E2b-2 · QR, 3-bis). */
const NO_QR_PHRASE = 'Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.';
const RUN = `csb4-${randomBytes(3).toString('hex')}`;
const INTERNAL = 'equipo@csb.local';
const DAY_MS = 86_400_000;
const HOUR = 3_600_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
const near = Date.now() + 100 * DAY_MS;
const base = isoDay(near).slice(0, 4) === isoDay(near + 40 * DAY_MS).slice(0, 4) ? near : near + 40 * DAY_MS;
const FIRST = isoDay(base);
const SECOND = isoDay(base + DAY_MS);
const YEAR = Number(FIRST.slice(0, 4));
/** Un año que ninguna otra suite usa, para «pase de año pasado». */
const PAST_YEAR = 2019;

async function decodeQr(png: Buffer): Promise<string> {
  const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
  const lum = new Uint8ClampedArray(info.width * info.height);
  for (let i = 0; i < lum.length; i++) lum[i] = data[i * info.channels];
  const bitmap = new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(lum, info.width, info.height)));
  return new QRCodeReader().decode(bitmap, new Map([[DecodeHintType.PURE_BARCODE, true]])).getText();
}
const codeInQr = async (png: Buffer): Promise<string> => (await decodeQr(png)).replace('https://tcghunt.mx/card-show/boleto#', '');

describe('§CARDSHOW-BOLETOS E2b — entregar: correo con QR, avisos, consulta del boleto y reenvío', () => {
  let h: E2EHarness;
  let orders: CardShowOrdersService;
  let jobs: CardShowOrderJobsService;
  let tokens: CardShowTokensService;
  let stripe = new FakeStripe();
  const eventIds: string[] = [];
  const orphanIds: string[] = [];
  let seq = 0;
  /** Correos aceptados por el transporte y cuántos de los siguientes debe rechazar. */
  let sent: MailMessage[] = [];
  let attempts: MailMessage[] = [];
  let failNext = 0;

  const mkEvent = async (over: Record<string, unknown> = {}, dates: string[] = [FIRST, SECOND]) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}`,
        shortName: 'CSB',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        earlyPriceCents: 6000,
        announceAt: new Date('2026-01-01T00:00:00Z'),
        salesOpenAt: new Date('2026-01-01T00:00:00Z'),
        salesCloseAt: new Date(`${dates[dates.length - 1]}T23:00:00Z`),
        onlineSalesEnabled: true,
        ...over,
        days: { create: dates.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '20:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };
  type Ev = Awaited<ReturnType<typeof mkEvent>>;
  const mkSeason = (over: Record<string, unknown> = {}) =>
    h.prisma.cardShowPassSeason.create({ data: { year: YEAR, priceCents: 15000, capacity: 200, salesOpenAt: new Date('2026-01-01T00:00:00Z'), onlineSalesEnabled: true, ...over } });

  const row = (id: string) => h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id }, include: { tickets: true, passes: true, refunds: true } });
  type Row = Awaited<ReturnType<typeof row>>;
  const NAMES = ['Ana', 'Beto', 'Cira', 'Dora'];
  const place = async (over: Record<string, unknown>) => {
    const made = await orders.create({
      clientKey: randomUUID(),
      payer: { attendeeIndex: 0 },
      phone: '55 0000 0000',
      email: `${RUN}-${++seq}@csb.local`,
      consent: true,
      formToken: tokens.issueFormToken('leads', Date.now() - 5000),
      ...over,
    } as unknown as CreateCardShowOrderDto);
    return row(made.order.orderId);
  };
  const dayOrder = (ev: Ev, n = 1, over: Record<string, unknown> = {}) =>
    place({ kind: 'day', eventId: ev.id, attendees: NAMES.slice(0, n).map((firstName) => ({ firstName, lastName: 'Ledesma', isMinor: false, dayIds: [ev.days[0].id] })), expectedTotalCents: 6000 * n, ...over });
  const passOrder = (ev: Ev, over: Record<string, unknown> = {}) =>
    place({ kind: 'pass', eventId: ev.id, attendees: [{ firstName: 'Ana', lastName: 'Ledesma', isMinor: false }], expectedTotalCents: 15000, expectedOnCancel: 'share', ...over });

  const send = (type: string, object: Record<string, unknown>) => h.sendStripeWebhook({ type, data: { object } });
  const piObject = (pi: FakeIntent) => ({ id: pi.id, object: 'payment_intent', amount: pi.amount, amount_received: pi.amount, currency: pi.currency, status: pi.status, metadata: pi.metadata });
  const charge = async (o: Row) => {
    const pi = stripe.get(o.stripePaymentIntentId as string);
    pi.status = 'succeeded';
    expect((await send('payment_intent.succeeded', piObject(pi))).status).toBe(200);
    return row(o.id);
  };
  const chargeRefunded = (o: Row) => send('charge.refunded', { id: `ch_${o.id}`, object: 'charge', payment_intent: o.stripePaymentIntentId, metadata: {} });
  const refundEvent = (type: string, r: FakeRefund) => send(type, { id: r.id, object: 'refund', payment_intent: r.payment_intent, status: r.status, amount: r.amount, metadata: r.metadata });
  const dispute = (type: string, o: Row, id: string, status: string) =>
    send(`charge.dispute.${type}`, { id, object: 'dispute', payment_intent: o.stripePaymentIntentId, status, amount: o.totalCents, created: Math.floor(Date.now() / 1000) });

  /** La cola de correos, `hours` horas después de ahora. */
  const queue = (hours = 0) => jobs.sendMail(Date.now() + 1000 + hours * HOUR);
  const to = (addr: string) => sent.filter((m) => m.to === addr);

  const wipe = async () => {
    const p = h.prisma;
    const where = { order: { eventId: { in: eventIds } } };
    await p.cardShowRefund.deleteMany({ where });
    await p.cardShowPass.deleteMany({ where });
    await p.cardShowTicket.deleteMany({ where });
    await p.cardShowTicketOrder.deleteMany({ where: { eventId: { in: eventIds } } });
    await p.cardShowPassSeason.deleteMany({ where: { year: { in: [PAST_YEAR, YEAR, YEAR + 1] } } });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { email: { startsWith: RUN } } });
    await p.auditLog.deleteMany({ where: { entityId: { in: orphanIds } } });
    eventIds.length = 0;
    orphanIds.length = 0;
    stripe = new FakeStripe();
  };

  beforeAll(async () => {
    process.env.CARD_SHOW_INTERNAL_RECIPIENTS = INTERNAL;
    h = await E2EHarness.create();
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    orders = h.app.get(CardShowOrdersService);
    jobs = h.app.get(CardShowOrderJobsService);
    tokens = h.app.get(CardShowTokensService);
    // Lo que otras suites dejaron en cola no es de aquí.
    await h.prisma.cardShowTicketOrder.updateMany({ data: { mailNextAttemptAt: null } });
    await h.prisma.cardShowRefund.updateMany({ data: { noticeNextAttemptAt: null } });
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'card_show.payment_without_order' } } });
  });
  beforeEach(() => {
    sent = [];
    attempts = [];
    failNext = 0;
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      attempts.push(msg);
      if (failNext > 0) {
        failNext--;
        throw new Error('proveedor caído');
      }
      sent.push(msg);
      return { id: 'x' };
    });
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await wipe();
  });
  afterAll(async () => {
    delete process.env.CARD_SHOW_INTERNAL_RECIPIENTS;
    await h.close();
  });

  describe('correo de boletos (CSB-11, CSB-38)', () => {
    it('falla 3 veces ⇒ sale al 4.º, una sola vez, a quien paga, con total, liga y un QR por boleto', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev, 2));
      failNext = 3;
      for (const hours of [0, 2, 4]) expect((await queue(hours)).failed).toBe(1);
      await queue(6);
      await queue(8);
      expect([attempts.length, sent.length]).toEqual([4, 1]);
      const mail = sent[0];
      expect([mail.to, mail.redactBody, mail.cc]).toEqual([o.buyerEmail, true, undefined]);
      expect(mail.text).toContain('MX$120.00');
      expect(mail.text).toContain(`/card-show/boletos?o=${o.id}#t=${tokens.orderToken(o.id)}`);
      expect(mail.text).toContain('Sin devoluciones, salvo que el evento se cancele.');
      expect(mail.text).toContain('QR 2: Beto Ledesma');
      expect(mail.attachments!.map((a) => [a.filename, a.contentType])).toEqual([
        [`qr-1-Ana-Ledesma-${FIRST}.png`, 'image/png'],
        [`qr-2-Beto-Ledesma-${FIRST}.png`, 'image/png'],
      ]);
      // El QR lleva el código de SU boleto, el mismo en cada intento, y es el que vale en la base.
      const after = await row(o.id);
      const byName = (name: string) => after.tickets.find((t) => t.firstName === name)!;
      for (const [i, name] of ['Ana', 'Beto'].entries()) {
        const code = await codeInQr(mail.attachments![i].content);
        expect(code).toBe(tokens.ticketCode(byName(name).id));
        expect(CardShowTokensService.hash(code)).toBe(byName(name).codeHash);
        expect(mail.subject).not.toContain(code);
        expect(await codeInQr(attempts[0].attachments![i].content)).toBe(code);
      }
      expect([after.mailNextAttemptAt, after.tickets.every((t) => t.emailSentAt !== null)]).toEqual([null, true]);
      expect(mail.subject).not.toContain(tokens.orderToken(o.id));
    });

    it('el reintento espera: antes de su hora no hay otro intento; dos corridas a la vez mandan un solo correo', async () => {
      const ev = await mkEvent();
      await charge(await dayOrder(ev));
      failNext = 1;
      const now = Date.now() + 1000;
      await jobs.sendMail(now);
      await jobs.sendMail(now + 30_000);
      expect(attempts.length).toBe(1);
      await Promise.all([jobs.sendMail(now + HOUR), jobs.sendMail(now + HOUR)]);
      expect([attempts.length, sent.length]).toEqual([2, 1]);
    });

    it('se reintenta hasta el fin del evento y después se deja de intentar; con el evento cancelado no sale', async () => {
      const ev = await mkEvent();
      const late = await charge(await dayOrder(ev));
      const other = await mkEvent();
      const cancelled = await charge(await dayOrder(other));
      await h.prisma.cardShowEvent.update({ where: { id: other.id }, data: { cancelledAt: new Date() } });
      failNext = 1;
      await queue();
      await jobs.sendMail(Date.parse(`${SECOND}T00:00:00Z`) + 3 * DAY_MS);
      expect([attempts.length, sent.length]).toEqual([1, 0]);
      expect([(await row(late.id)).mailNextAttemptAt, (await row(cancelled.id)).mailNextAttemptAt]).toEqual([null, null]);
    });

    it('en disputa no sale y sigue en cola; si se gana, sale', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await dispute('created', o, `dp_${o.id}`, 'needs_response');
      await queue();
      expect(to(o.buyerEmail)).toHaveLength(0);
      expect((await row(o.id)).mailNextAttemptAt).not.toBeNull();
      await dispute('closed', o, `dp_${o.id}`, 'won');
      await queue(2);
      expect(to(o.buyerEmail)).toHaveLength(1);
    });

    it('si el secreto cambió, se reescribe el hash para que valga lo que se manda', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await h.prisma.cardShowTicket.update({ where: { id: o.tickets[0].id }, data: { codeHash: CardShowTokensService.hash(`viejo-${o.id}`) } });
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { accessTokenHash: CardShowTokensService.hash(`viejo-${o.id}`) } });
      await queue();
      const after = await row(o.id);
      expect(after.tickets[0].codeHash).toBe(CardShowTokensService.hash(await codeInQr(sent[0].attachments![0].content)));
      expect(after.accessTokenHash).toBe(CardShowTokensService.hash(tokens.orderToken(o.id)));
    });

    it('Pase anual: año, entradas, precio, minutos, SOLO ediciones anunciadas, las que faltan y el texto aceptado', async () => {
      await mkSeason();
      const ev = await mkEvent();
      await mkEvent({ venueName: 'Sede escondida', announceAt: null }, [isoDay(base + 20 * DAY_MS)]);
      await charge(await passOrder(ev));
      await queue();
      const mail = sent[0];
      for (const piece of [`Pase anual ${YEAR}: 3 entradas, MX$150.00`, '30 minutos antes', 'Sede de prueba', `2 ediciones más en ${YEAR}: fecha y sede por confirmar.`, 'te devolvemos MX$50.00 por esa entrada.']) {
        expect(mail.text).toContain(piece);
      }
      expect(mail.text).not.toContain('Sede escondida');
      expect(mail.attachments!.map((a) => a.filename)).toEqual(['qr-1-Ana-Ledesma-pase.png']);
      const pass = await h.prisma.cardShowPass.findFirstOrThrow({ where: { codeHash: CardShowTokensService.hash(await codeInQr(mail.attachments![0].content)) } });
      expect(pass.firstName).toBe('Ana');
    });

    it('CSB-54: ningún QR se lee de vuelta ⇒ el correo sale igual, sin reintento, con UN error en el registro por compra y sin datos; dice cómo entrar sin QR', async () => {
      const errors: string[] = [];
      jest.spyOn(Logger.prototype, 'error').mockImplementation((...args: unknown[]) => void errors.push(args.map(String).join(' ')));
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev, 2));
      const unreadable = jest.spyOn(QRCodeReader.prototype, 'decode').mockImplementation(() => {
        throw new NotFoundException();
      });
      expect(await queue()).toMatchObject({ sent: 1, failed: 0 });
      await queue(2);
      // 7 variantes por cada uno de los 2 boletos: se probaron todas.
      expect(unreadable.mock.calls.length).toBe(14);
      unreadable.mockRestore();
      expect([attempts.length, sent.length]).toEqual([1, 1]);
      expect((await row(o.id)).mailNextAttemptAt).toBeNull();
      const mail = sent[0];
      expect(mail.attachments!.length).toBe(2);
      const codes = o.tickets.map((t) => tokens.ticketCode(t.id));
      expect((await Promise.all(mail.attachments!.map((a) => codeInQr(a.content)))).sort()).toEqual([...codes].sort());
      for (const body of [mail.text, mail.html]) expect(body).toContain(NO_QR_PHRASE);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toContain(o.id);
      const private_ = [...codes, tokens.orderToken(o.id), o.buyerEmail, 'Ana', 'Beto', 'Ledesma'];
      expect(private_.filter((x) => errors[0].includes(x))).toEqual([]);
    });

    it('CSB-54: con QR legible no hay error en el registro, y la frase de la puerta va igual', async () => {
      const errors: string[] = [];
      jest.spyOn(Logger.prototype, 'error').mockImplementation((...args: unknown[]) => void errors.push(args.map(String).join(' ')));
      await mkSeason();
      const ev = await mkEvent();
      await charge(await passOrder(ev));
      await queue();
      expect([sent.length, errors.length]).toEqual([1, 0]);
      for (const body of [sent[0].text, sent[0].html]) expect(body).toContain(NO_QR_PHRASE);
    });

    it('ni el código ni el token aparecen en logs ni en la bitácora, también cuando el envío falla', async () => {
      const lines: string[] = [];
      for (const level of ['log', 'warn', 'error', 'debug'] as const) {
        jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
      }
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      failNext = 1;
      await queue();
      await queue(2);
      const code = tokens.ticketCode(o.tickets[0].id);
      const audit = JSON.stringify(await h.prisma.auditLog.findMany({ where: { entityId: o.id } }));
      const all = lines.join('\n') + audit;
      expect(lines.length).toBeGreaterThan(0);
      expect([all.includes(code), all.includes(tokens.orderToken(o.id)), all.includes(o.buyerEmail)]).toEqual([false, false, false]);
    });
  });

  describe('dinero devuelto y alertas internas (CSB-31)', () => {
    it('pago tardío sin lugar: fila `auto`, sin `paidAt`; su aviso falla 3 veces y sale 1 vez al 4.º', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date() } });
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { reservedUntil: new Date(Date.now() - 1000) } });
      const after = await charge(o);
      expect([after.paidAt, after.refunds.map((r) => r.source)]).toEqual([null, ['auto']]);
      failNext = 3;
      for (const hours of [0, 2, 4, 6, 8]) await queue(hours);
      expect([attempts.length, sent.length, sent[0].to]).toEqual([4, 1, o.buyerEmail]);
      expect(sent[0].text).toContain('MX$60.00');
      expect(sent[0].text).toContain('no se emitieron boletos');
      const r = (await row(o.id)).refunds[0];
      expect([r.noticeSentAt !== null, r.noticeNextAttemptAt, r.noticeAttempts]).toEqual([true, null, 4]);
    });

    it('reembolso a mano: avisa a quien pagó y alerta interna sin copia ni datos personales, una vez cada uno', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev, 2));
      await queue();
      sent = [];
      stripe.addRefund(o.stripePaymentIntentId as string, 2500);
      expect((await chargeRefunded(o)).status).toBe(200);
      await queue(1);
      await queue(3);
      expect([to(o.buyerEmail).length, to(INTERNAL).length, sent.length]).toEqual([1, 1, 2]);
      const alert = to(INTERNAL)[0];
      expect([alert.cc, alert.subject.includes('a mano'), alert.text.includes('MX$25.00'), alert.text.includes(o.number)]).toEqual([undefined, true, true, true]);
      const all = alert.subject + alert.text + alert.html;
      for (const pii of [o.buyerEmail, o.buyerPhone, 'Ledesma', 'Beto']) expect(all).not.toContain(pii);
      expect(to(o.buyerEmail)[0].text).not.toContain('ya no valen');
    });

    it('si a quien pagó no le sale, se reintenta y la fila no queda marcada como avisada', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      sent = [];
      stripe.addRefund(o.stripePaymentIntentId as string, 6000);
      await chargeRefunded(o);
      jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
        if (msg.to !== INTERNAL) throw new Error('rechazado');
        sent.push(msg);
        return { id: 'x' };
      });
      await queue(1);
      expect((await row(o.id)).refunds[0].noticeSentAt).toBeNull();
    });

    it('reembolso fallido: alerta interna con el monto y nada al comprador', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      sent = [];
      const r = stripe.addRefund(o.stripePaymentIntentId as string, 6000, { status: 'failed' });
      expect((await refundEvent('refund.failed', r)).status).toBe(200);
      await queue(1);
      expect(sent.map((m) => m.to)).toEqual([INTERNAL]);
      expect([sent[0].subject.includes('FALLIDO'), sent[0].subject.includes('MX$60.00'), sent[0].text.includes('otra vía')]).toEqual([true, true, true]);
    });

    it.each([['needs_response'], ['warning_needs_response']])('disputa o consulta (%s): solo alerta interna, nunca «reembolso fallido»', async (status) => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      sent = [];
      expect((await dispute('created', o, `dp_${o.id}`, status)).status).toBe(200);
      await queue(1);
      await queue(3);
      expect(sent.map((m) => m.to)).toEqual([INTERNAL]);
      expect(sent[0].subject + sent[0].text).not.toContain('FALLIDO');
      expect(sent[0].subject).toContain('disputa o consulta');
    });
  });

  describe('cobro `card_show` sin compra (CSB-53)', () => {
    const orphan = () => {
      const orderId = randomUUID();
      orphanIds.push(orderId);
      return { orderId, pi: stripe.seed({ status: 'succeeded', amount: 6000, metadata: { kind: 'card_show', orderId } }) };
    };
    const rows = (orderId: string, action = 'card_show.payment_without_order') => h.prisma.auditLog.findMany({ where: { action, entityId: orderId } });

    it('el correo falla 3 veces ⇒ sale 1 al 4.º, a internos sin copia; dice «se ordenó devolver»', async () => {
      const { orderId, pi } = orphan();
      expect((await send('payment_intent.succeeded', piObject(pi))).status).toBe(200);
      failNext = 3;
      for (let i = 0; i < 6; i++) await queue();
      expect([attempts.length, sent.length, sent[0].to, sent[0].cc]).toEqual([4, 1, INTERNAL, undefined]);
      expect(sent[0].text).toContain('se ordenó devolver');
      expect(sent[0].text).not.toContain('devuelto');
      expect([sent[0].text.includes('MX$60.00'), sent[0].text.includes(pi.id), sent[0].text.includes(orderId)]).toEqual([true, true, true]);
      expect((await rows(orderId, 'card_show.payment_without_order_alerted')).map((x) => x.after)).toEqual([{ paymentIntentId: pi.id }]);
    });

    it('si falla la devolución, la alerta sale igual y el reaviso devuelve sin anotar otra vez', async () => {
      const { orderId, pi } = orphan();
      stripe.refundDown = true;
      expect((await send('payment_intent.succeeded', piObject(pi))).status).toBeGreaterThanOrEqual(500);
      expect(await rows(orderId)).toHaveLength(1);
      await queue();
      expect(sent.map((m) => m.to)).toEqual([INTERNAL]);
      stripe.refundDown = false;
      expect((await send('payment_intent.succeeded', piObject(pi))).status).toBe(200);
      expect([(await rows(orderId)).length, stripe.refundCreates.length]).toEqual([1, 1]);
    });

    it('dos avisos de Stripe a la vez ⇒ una sola anotación', async () => {
      const { orderId, pi } = orphan();
      const audit = h.app.get(AuditService);
      const real = audit.log.bind(audit);
      jest.spyOn(audit, 'log').mockImplementation(async (entry, tx) => {
        await new Promise((r) => setTimeout(r, 300));
        return real(entry, tx);
      });
      const both = await Promise.all([send('payment_intent.succeeded', piObject(pi)), send('payment_intent.succeeded', piObject(pi))]);
      expect(both.map((r) => r.status)).toEqual([200, 200]);
      expect(await rows(orderId)).toHaveLength(1);
    });
  });

  describe('consulta pública del boleto (CSB-12, CSB-14, CSB-41)', () => {
    const check = (code: unknown) => h.api<Record<string, unknown>>('POST', '/card-show/tickets/check', { json: { code } });
    const TICKET_STATES = ['reserved', 'valid', 'cancelled', 'refunded', 'expired'] as const;
    const ORDER_STATES = ['pending', 'paid', 'cancelled', 'refunded', 'expired', 'disputed'] as const;
    const expected = (row: string, order: string) => (row === 'valid' && order === 'paid' ? 'paid' : row === 'reserved' && order === 'pending' ? 'pending' : 'void');
    // Estas pruebas consultan cientos de veces: el límite por IP se mide aparte (la última).
    let limit: jest.SpyInstance;
    beforeEach(() => {
      limit = jest.spyOn(h.app.get(CardShowThrottleService), 'hitTicketCheck').mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    });

    it('CSB-14: el QR del correo capturado se decodifica y abre «Pagado»; solo los campos del contrato', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      const code = await codeInQr(sent[0].attachments![0].content);
      const res = await check(code);
      expect([res.status, res.headers['cache-control']]).toEqual([200, 'no-store']);
      expect(res.body).toEqual({ status: 'paid', kind: 'day', attendee: 'Ana L.', event: `Evento ${RUN}`, venue: 'Sede de prueba', date: FIRST, arrivedAt: null, used: null, entries: null });
      const arrivedAt = new Date();
      await h.prisma.cardShowArrival.create({ data: { ticketId: o.tickets[0].id, dayId: ev.days[0].id, arrivedAt } });
      expect((await check(code)).body.arrivedAt).toBe(arrivedAt.toISOString());
    });

    it('CSB-12: nunca correo, celular, monto ni apellido completo; no escribe nada; alterado o desconocido ⇒ 404', async () => {
      await mkSeason();
      const ev = await mkEvent();
      const day = await charge(await dayOrder(ev));
      const pass = await charge(await passOrder(ev));
      const codes = [tokens.ticketCode(day.tickets[0].id), tokens.passCode(pass.passes[0].id)];
      const snapshot = async () => JSON.stringify([await row(day.id), await row(pass.id), await h.prisma.auditLog.count()]);
      const before = await snapshot();
      const lines: string[] = [];
      for (const level of ['log', 'warn', 'error', 'debug'] as const) {
        jest.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
      }
      const bodies = [];
      for (const code of codes) bodies.push((await check(code)).body);
      expect(await snapshot()).toBe(before);
      for (const code of codes) expect(lines.join('\n')).not.toContain(code);
      expect(bodies[1]).toEqual({ status: 'paid', kind: 'pass', attendee: 'Ana L.', event: null, venue: null, date: null, arrivedAt: null, used: 0, entries: 3 });
      for (const body of bodies) {
        const all = JSON.stringify(body);
        for (const secret of [day.buyerEmail, pass.buyerEmail, day.buyerPhone, '6000', '15000', 'Ledesma', day.number, ...codes]) expect(all).not.toContain(secret);
      }
      const altered = (codes[0][0] === 'A' ? 'B' : 'A') + codes[0].slice(1);
      for (const code of [altered, 'x', tokens.orderToken(day.id)]) expect((await check(code)).status).toBe(404);
      for (const bad of [undefined, '', 5, 'a'.repeat(129)]) expect((await check(bad)).status).toBe(400);
      expect((await h.api('POST', '/card-show/tickets/check', { json: { code: codes[0], email: 'a@csb.local' } })).status).toBe(400);
    });

    it('CSB-41: boleto × compra: `paid` solo con `valid`+`paid`, `pending` solo `reserved`+`pending`; evento cancelado o de año pasado ⇒ `void`', async () => {
      const ev = await mkEvent();
      const o = await dayOrder(ev);
      const code = tokens.ticketCode(o.tickets[0].id);
      const run = async () => {
        const got: string[] = [];
        for (const t of TICKET_STATES) {
          for (const s of ORDER_STATES) {
            await h.prisma.cardShowTicket.update({ where: { id: o.tickets[0].id }, data: { status: t } });
            await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: s } });
            got.push(`${t}+${s}=${(await check(code)).body.status}`);
          }
        }
        return got;
      };
      const all = TICKET_STATES.flatMap((t) => ORDER_STATES.map((s) => [t, s]));
      expect(await run()).toEqual(all.map(([t, s]) => `${t}+${s}=${expected(t, s)}`));
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date() } });
      expect(await run()).toEqual(all.map(([t, s]) => `${t}+${s}=void`));
      // El caso con nombre propio en CSB-41: cancelado, aunque siga apartado (compra sin pagar) se lee «No válido», no «pendiente».
      await h.prisma.cardShowTicket.update({ where: { id: o.tickets[0].id }, data: { status: 'reserved' } });
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: 'pending' } });
      expect((await check(code)).body.status).toBe('void');
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: null } });
      expect((await check(code)).body.status).toBe('pending');
      // «Año pasado» se cuenta en la zona del evento, no en UTC: el 31-dic a las 20:58 CDMX en UTC ya es el año siguiente.
      // Último día del año anterior, la frontera más apretada.
      const localYear = Number(new Intl.DateTimeFormat('en-US', { timeZone: ev.timezone, year: 'numeric' }).format(new Date()));
      await h.prisma.cardShowEventDay.update({ where: { id: ev.days[0].id }, data: { date: new Date(`${localYear - 1}-12-31T00:00:00Z`) } });
      expect(await run()).toEqual(all.map(([t, s]) => `${t}+${s}=void`));
      await h.prisma.cardShowTicket.update({ where: { id: o.tickets[0].id }, data: { status: 'valid', dayId: null } });
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: 'paid' } });
      expect((await check(code)).body).toMatchObject({ status: 'void', date: null });
    });

    it('CSB-41: pase × compra igual; cancelar la edición de la que cuelga no lo anula; año pasado sí; las devueltas restan', async () => {
      const season = await mkSeason();
      const ev = await mkEvent();
      const o = await charge(await passOrder(ev));
      const passId = o.passes[0].id;
      const code = tokens.passCode(passId);
      for (const t of TICKET_STATES) {
        for (const s of ORDER_STATES) {
          await h.prisma.cardShowPass.update({ where: { id: passId }, data: { status: t } });
          await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: s } });
          expect(`${t}+${s}=${(await check(code)).body.status}`).toBe(`${t}+${s}=${expected(t, s)}`);
        }
      }
      await h.prisma.cardShowPass.update({ where: { id: passId }, data: { status: 'valid' } });
      await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: 'paid' } });
      await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { cancelledAt: new Date() } });
      await h.prisma.cardShowPassEntry.create({ data: { passId, eventId: ev.id, dayId: ev.days[0].id } });
      const refund = (stripeRefundId: string, over: Record<string, unknown>) =>
        h.prisma.cardShowRefund.create({ data: { orderId: o.id, passId, amountCents: 5000, source: 'cancel', stripeRefundId, refundedAt: new Date(), ...over } });
      await refund(`re_a_${o.id}`, { eventId: ev.id });
      await refund(`re_b_${o.id}`, { source: 'manual' });
      expect((await check(code)).body).toMatchObject({ status: 'paid', used: 1, entries: 2 });
      await h.prisma.cardShowRefund.update({ where: { stripeRefundId: `re_a_${o.id}` }, data: { reversedAt: new Date() } });
      expect((await check(code)).body).toMatchObject({ entries: 3 });
      await h.prisma.cardShowPassSeason.update({ where: { id: season.id }, data: { year: PAST_YEAR } });
      expect((await check(code)).body.status).toBe('void');
    });

    it('60 por minuto por IP: la 61.ª ⇒ 429 con Retry-After', async () => {
      limit.mockRestore();
      let last = await check('nada');
      for (let i = 0; i < 70 && last.status !== 429; i++) last = await check('nada');
      expect([last.status, Number(last.headers['retry-after']) >= 1]).toEqual([429, true]);
    });
  });

  describe('«Reenviar mis boletos» (CSB-42, CSB-11)', () => {
    let ip: jest.SpyInstance;
    beforeEach(() => {
      ip = jest.spyOn(h.app.get(CardShowThrottleService), 'hitTicketResend').mockResolvedValue({ allowed: true, retryAfterSeconds: 0 });
    });
    const resend = (email: string, ageMs = 5000, token?: string) =>
      h.api<Record<string, unknown>>('POST', '/card-show/tickets/resend', { json: { email, formToken: token ?? tokens.issueFormToken('leads', Date.now() - ageMs) } });
    /** La búsqueda corre después de la respuesta: se espera a que no quede nada pendiente. */
    const settle = () => new Promise((r) => setTimeout(r, 300));
    const queued = async (id: string) => (await row(id)).mailNextAttemptAt !== null;

    it('siempre 202 con el mismo cuerpo; va al correo guardado, con el mismo código que la primera vez', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      const first = await codeInQr(sent[0].attachments![0].content);
      sent = [];
      const [with_, without] = [await resend(o.buyerEmail.toUpperCase()), await resend(`${RUN}-nadie@csb.local`)];
      expect([with_.status, without.status]).toEqual([202, 202]);
      expect(with_.body).toEqual(without.body);
      await settle();
      await queue();
      expect(sent.map((m) => m.to)).toEqual([o.buyerEmail]);
      expect(await codeInQr(sent[0].attachments![0].content)).toBe(first);
    });

    it('4.º reenvío del buzón, con o sin compra ⇒ igual 202 y 0 correos', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      for (const email of [o.buyerEmail, `${RUN}-sincompra@csb.local`]) {
        sent = [];
        const statuses: number[] = [];
        for (let i = 0; i < 3; i++) {
          statuses.push((await resend(email)).status);
          await settle();
          await queue();
        }
        const before = sent.length;
        const fourth = await resend(email);
        await settle();
        await queue();
        expect([...statuses, fourth.status, fourth.body, sent.length - before]).toEqual([202, 202, 202, 202, { ok: true }, 0]);
        expect(before).toBe(email === o.buyerEmail ? 3 : 0);
      }
    });

    it('responde con la búsqueda bloqueada, y la compra se encola cuando se libera', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      let release!: () => void;
      let locked!: () => void;
      const isLocked = new Promise<void>((r) => (locked = r));
      const holding = h.prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`LOCK TABLE "CardShowTicketOrder" IN ACCESS EXCLUSIVE MODE`;
          locked();
          await new Promise<void>((r) => (release = r));
        },
        { timeout: 20_000 },
      );
      await isLocked;
      const request = resend(o.buyerEmail);
      const answer = await Promise.race([request.then((r) => r.status), new Promise((r) => setTimeout(() => r('sin respuesta'), 4000))]);
      release();
      await holding;
      await request;
      expect(answer).toBe(202);
      await settle();
      expect(await queued(o.id)).toBe(true);
    });

    it('solo encola compras pagadas con algo que entregar, y no toca la que ya está en cola', async () => {
      await mkSeason();
      const email = `${RUN}-varias@csb.local`;
      const ev = await mkEvent();
      const good = await charge(await dayOrder(ev, 1, { email }));
      const inQueue = await charge(await dayOrder(ev, 1, { email }));
      const pass = await charge(await passOrder(ev, { email }));
      const unpaid = await dayOrder(ev, 1, { email });
      const gone = await mkEvent();
      const cancelled = await charge(await dayOrder(gone, 1, { email }));
      await h.prisma.cardShowEvent.update({ where: { id: gone.id }, data: { cancelledAt: new Date() } });
      const past = await mkEvent({}, [FIRST]);
      const ended = await charge(await dayOrder(past, 1, { email }));
      await h.prisma.cardShowEventDay.updateMany({ where: { eventId: past.id }, data: { date: new Date('2026-01-10T00:00:00Z') } });
      await h.prisma.cardShowTicketOrder.updateMany({ where: { id: { in: [good.id, pass.id, cancelled.id, ended.id] } }, data: { mailNextAttemptAt: null } });
      const later = new Date(Date.now() + 5 * HOUR);
      await h.prisma.cardShowTicketOrder.update({ where: { id: inQueue.id }, data: { mailNextAttemptAt: later, mailAttempts: 3 } });
      expect((await resend(email)).status).toBe(202);
      await settle();
      expect(await Promise.all([good, pass, unpaid, cancelled, ended].map((o) => queued(o.id)))).toEqual([true, true, false, false, false]);
      const kept = await row(inQueue.id);
      expect([kept.mailNextAttemptAt?.getTime(), kept.mailAttempts]).toEqual([later.getTime(), 3]);
      // Un pase de año pasado ya no se reenvía.
      await h.prisma.cardShowTicketOrder.update({ where: { id: pass.id }, data: { mailNextAttemptAt: null } });
      await h.prisma.cardShowPassSeason.updateMany({ where: { year: YEAR }, data: { year: PAST_YEAR } });
      await resend(email);
      await settle();
      expect(await queued(pass.id)).toBe(false);
    });

    it('formToken: malo o vencido ⇒ 400; demasiado rápido ⇒ 202 sin efecto; cuerpo estricto', async () => {
      const ev = await mkEvent();
      const o = await charge(await dayOrder(ev));
      await queue();
      expect((await resend(o.buyerEmail, 0, 'x.y')).status).toBe(400);
      expect((await resend(o.buyerEmail, 3 * HOUR)).body).toMatchObject({ error: { code: 'FORM_EXPIRED' } });
      expect((await resend(o.buyerEmail, 100)).status).toBe(202);
      await settle();
      expect(await queued(o.id)).toBe(false);
      expect((await resend('no-es-correo')).status).toBe(400);
      expect((await h.api('POST', '/card-show/tickets/resend', { json: { email: o.buyerEmail, formToken: 'x', orderId: o.id } })).status).toBe(400);
    });

    it('100 por hora por IP (§12.1 c): la 101.ª ⇒ 429 con Retry-After', async () => {
      ip.mockRestore();
      let last = await resend(`${RUN}-ip@csb.local`);
      for (let i = 0; i < 102 && last.status !== 429; i++) last = await resend(`${RUN}-ip${i}@csb.local`);
      expect([last.status, Number(last.headers['retry-after']) >= 1]).toEqual([429, true]);
    });
  });
});
