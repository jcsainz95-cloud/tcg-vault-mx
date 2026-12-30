/**
 * card-show-puerta-e6-lista.e2e-spec.ts — §CARDSHOW-PUERTA §2.3: la lista de respaldo (CSB-82 y la parte de CSB-22) contra
 * Postgres real, con el reloj inyectado en el servicio (fechas de 2033) y el transporte de correo espiado. Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { CardShowBackupListService } from '../../src/modules/card-show/eventos/card-show-backup-list.service';
import { MAIL_PORT, MailPort } from '../../src/modules/mail/mail.port';

jest.setTimeout(180_000);

const RUN = `bl${randomBytes(3).toString('hex')}`;
const mx = (day: string, hhmm: string): number => Date.parse(`${day}T${hhmm}:00-06:00`);
const DAY = '2033-04-16';
const NEXT_DAY = '2033-04-17';
type Msg = Parameters<MailPort['send']>[0];

describe('§CARDSHOW-PUERTA E6 — lista de respaldo', () => {
  let h: E2EHarness;
  let list: CardShowBackupListService;
  let mail: MailPort;
  const eventIds: string[] = [];
  let seq = 0;
  let orderSeq = Number(`8${Date.now() % 100_000}`) * 100;

  const mkEvent = async (over: Record<string, unknown> = {}, days = [DAY]) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}-${seq}`,
        shortName: 'E6',
        venueName: 'Sede de prueba',
        ...over,
        days: { create: days.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '18:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };

  const mkOrder = (eventId: string, over: Record<string, unknown> = {}) =>
    h.prisma.cardShowTicketOrder.create({
      data: {
        number: `CS-${++orderSeq}`,
        eventId,
        buyerFirstName: 'Paga',
        buyerLastName: 'Inventada',
        buyerPhone: '+525512345678',
        buyerEmail: `${RUN}-${orderSeq}@e6.invalid`,
        mailboxHmac: `hmac-${RUN}-${orderSeq}`,
        totalCents: 10000,
        status: 'paid',
        consentAt: new Date(),
        privacyVersion: 'provisional',
        clientKey: randomUUID(),
        accessTokenHash: `h-${randomUUID()}`,
        ...over,
      } as never,
    });

  const person = (firstName: string, lastName: string) => ({ firstName, lastName, nameNorm: `${firstName} ${lastName}`.toLowerCase() });
  const ticket = async (ev: { id: string; days: { id: string }[] }, name: [string, string], over: Record<string, unknown> = {}, orderOver: Record<string, unknown> = {}) => {
    const order = await mkOrder(ev.id, orderOver);
    await h.prisma.cardShowTicket.create({
      data: { orderId: order.id, eventId: ev.id, dayId: ev.days[0].id, ...person(...name), entryPriceCents: 10000, status: 'valid', codeHash: randomUUID(), ...over } as never,
    });
    return order.number;
  };
  let seasonId: string;
  const pass = async (eventId: string, name: [string, string], over: Record<string, unknown> = {}) => {
    const order = await mkOrder(eventId, { kind: 'pass' });
    const row = await h.prisma.cardShowPass.create({
      data: { orderId: order.id, seasonId, ...person(...name), priceCents: 15000, onCancel: 'share', status: 'valid', codeHash: randomUUID(), ...over } as never,
    });
    return { id: row.id, number: order.number };
  };

  /** Los correos de la lista que salieron hacia esta suite. */
  const spy = (fail = 0) => {
    const out: Msg[] = [];
    let left = fail;
    jest.spyOn(mail, 'send').mockImplementation(async (m: Msg) => {
      if (left-- > 0) throw new Error('transporte caído');
      out.push(m);
      return undefined as never;
    });
    return out;
  };
  const sentAt = async (dayId: string) => (await h.prisma.cardShowEventDay.findUniqueOrThrow({ where: { id: dayId } })).backupListSentAt;

  beforeAll(async () => {
    h = await E2EHarness.create();
    list = h.app.get(CardShowBackupListService);
    mail = h.app.get<MailPort>(MAIL_PORT, { strict: false });
    seasonId = (await h.prisma.cardShowPassSeason.upsert({ where: { year: 2033 }, create: { year: 2033, priceCents: 15000, capacity: 200 }, update: {} })).id;
  }, 180_000);

  afterEach(async () => {
    jest.restoreAllMocks();
    const where = { eventId: { in: eventIds } };
    await h.prisma.cardShowPassEntry.deleteMany({ where });
    await h.prisma.cardShowTicket.deleteMany({ where });
    await h.prisma.cardShowPass.deleteMany({ where: { order: where } });
    await h.prisma.cardShowTicketOrder.deleteMany({ where });
    await h.prisma.cardShowEventDay.deleteMany({ where });
    await h.prisma.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    eventIds.length = 0;
  });

  afterAll(async () => {
    if (!h) return;
    await h.prisma.cardShowPassSeason.deleteMany({ where: { id: seasonId } });
    await h.close();
  });

  it('CSB-82 abre 10:00: a las 7:59 nada; a las 8:00 un correo y no otro; después del cierre nada', async () => {
    const ev = await mkEvent();
    const late = await mkEvent();
    await mkEvent({ cancelledAt: new Date() });
    const out = spy();
    expect(await list.run(mx(DAY, '07:59'))).toEqual({ sent: 0, failed: 0 });
    expect(out).toHaveLength(0);
    await h.prisma.cardShowEventDay.update({ where: { id: late.days[0].id }, data: { opensAt: '12:00' } });
    expect(await list.run(mx(DAY, '08:00'))).toEqual({ sent: 1, failed: 0 });
    expect(await list.run(mx(DAY, '08:05'))).toEqual({ sent: 0, failed: 0 });
    expect(out.map((m) => m.subject)).toEqual([`[Card Show] Lista de respaldo ${DAY} — ${ev.name}`]);
    expect(await sentAt(ev.days[0].id)).toEqual(new Date(mx(DAY, '08:00')));
    // El de las 12:00 ya cerró (18:00): no sale tarde.
    expect(await list.run(mx(DAY, '18:01'))).toEqual({ sent: 0, failed: 0 });
    expect(out).toHaveLength(1);
  });

  it('CSB-82 falla 3 veces ⇒ sale al 4.º intento; no se marca antes de enviar', async () => {
    const ev = await mkEvent();
    const out = spy(3);
    for (const hhmm of ['08:00', '08:05', '08:10']) {
      expect(await list.run(mx(DAY, hhmm))).toEqual({ sent: 0, failed: 1 });
      expect(await sentAt(ev.days[0].id)).toBeNull();
    }
    expect(await list.run(mx(DAY, '08:15'))).toEqual({ sent: 1, failed: 0 });
    expect(out).toHaveLength(1);
  });

  it('CSB-82 dos procesos a la vez ⇒ 1 correo (N=10)', async () => {
    const counts: number[] = [];
    for (let i = 0; i < 10; i++) {
      const ev = await mkEvent();
      const out: Msg[] = [];
      jest.spyOn(mail, 'send').mockImplementation(async (m: Msg) => {
        await new Promise((r) => setTimeout(r, 100));
        out.push(m);
        return undefined as never;
      });
      await Promise.all([list.run(mx(DAY, '09:00')), list.run(mx(DAY, '09:00'))]);
      counts.push(out.filter((m) => m.subject.endsWith(ev.name)).length);
      jest.restoreAllMocks();
    }
    expect(counts).toEqual(Array(10).fill(1));
  });

  it('CSB-22 la lista: nombre abreviado, número y tipo, por nombre; sin apellido, correo ni celular; vacía también sale', async () => {
    const ev = await mkEvent({}, [DAY, NEXT_DAY]);
    const out = spy();
    const zoe = await ticket(ev, ['Zoe', 'Apellidolargo']);
    const ana = await ticket(ev, ['Ana', 'Reservadisima'], { isMinor: true, guardianConsentAt: new Date() });
    await ticket(ev, ['Devuelto', 'Nunca'], { status: 'refunded' }, { status: 'refunded' });
    await ticket(ev, ['Disputa', 'Nunca'], {}, { status: 'disputed' });
    await ticket(ev, ['Manana', 'Nunca'], { dayId: ev.days[1].id });
    const mid = await pass(ev.id, ['Mario', 'Pasante']);
    const used = await pass(ev.id, ['Usado', 'Nunca']);
    await h.prisma.cardShowPassEntry.create({ data: { passId: used.id, eventId: ev.id, dayId: ev.days[0].id } });
    await list.run(mx(DAY, '08:00'));
    expect(out).toHaveLength(1);
    const m = out[0];
    expect(m.cc).toBeUndefined();
    expect(m.to).not.toMatch(/jakomi/);
    expect(m.text).toContain('Lo vendido después de este correo no aparece.');
    expect(m.text.split('\n').filter((l) => l.includes(' · CS-'))).toEqual([`Ana R. · ${ana} · Boleto · menor`, `Mario P. · ${mid.number} · Pase`, `Zoe A. · ${zoe} · Boleto`]);
    for (const body of [m.text, m.html]) expect(body).not.toMatch(/Apellidolargo|Reservadisima|Pasante|Nunca|e6\.invalid|5512345678|100\.00/);

    out.length = 0;
    const empty = await mkEvent({ passEligible: false });
    await list.run(mx(DAY, '08:05'));
    expect(out.map((x) => x.subject)).toEqual([`[Card Show] Lista de respaldo ${DAY} — ${empty.name}`]);
    expect(out[0].text).toContain('Sin boletos ni pases por ahora.');
  });
});
