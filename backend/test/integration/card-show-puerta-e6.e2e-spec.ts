/**
 * card-show-puerta-e6.e2e-spec.ts — §CARDSHOW-PUERTA E6 «lector» (docs/API_CONTRACT_CARDSHOW_PUERTA.md §1, §2.1, §2.2;
 * criterios CSB-19 a CSB-22, CSB-79 a CSB-81) contra Postgres real. El reloj se inyecta en el servicio (fechas de 2031,
 * sin choque con otras suites); por HTTP, reloj real con un evento de HOY. Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { CardShowOrderStatus, CardShowTicketStatus } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowGateService } from '../../src/modules/card-show/eventos/card-show-gate.service';
import { CardShowMostradorService } from '../../src/modules/card-show/card-show-mostrador.service';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { CardShowMailService } from '../../src/modules/card-show/card-show-mail.service';
import { todayInTz } from '../../src/modules/card-show/eventos/event-time.util';
import { MOSTRADOR_CONFIG_KEY } from '../../src/modules/card-show/card-show.constants';

jest.setTimeout(180_000);

const RUN = `e6${randomBytes(3).toString('hex')}`;
const TZ = 'America/Mexico_City';
/** Instante de una hora LOCAL del evento (UTC-6, sin horario de verano). */
const mx = (day: string, hhmm: string): number => Date.parse(`${day}T${hhmm}:00-06:00`);
const HOUR = 3_600_000;

const SAT = '2031-04-19';
const SUN = '2031-04-20';
const AUG = '2031-08-09';
const NOV = '2031-11-08';
const DEC = '2031-12-06';
const OTHER = '2031-05-10';
const FAIR = '2031-09-13'; // edición que NO cuenta para el pase
const EMPTY_DAY = '2031-06-01';
const PAST = '2030-04-20';
const NEXT = '2032-04-17';

const ANSWER_KEYS = ['arrivedAt', 'attendee', 'date', 'entries', 'id', 'isMinor', 'kind', 'number', 'opensFor', 'result', 'tier', 'used'];
const ITEM_KEYS = ['arrivedAt', 'attendee', 'date', 'entries', 'id', 'isMinor', 'kind', 'number', 'origin', 'used'];
const H = 'x-mostrador-token';

describe('§CARDSHOW-PUERTA E6 — escanear, marcar llegada, buscar, resumen y enlace', () => {
  let h: E2EHarness;
  let gate: CardShowGateService;
  let link: CardShowMostradorService;
  let admin: string;
  let adminId: string;
  const eventIds: string[] = [];
  const seasonIds: string[] = [];
  let seq = 0;
  let orderSeq = Number(`9${Date.now() % 100_000}`) * 100;

  const newCode = (): { code: string; codeHash: string } => {
    const code = randomBytes(16).toString('base64url');
    return { code, codeHash: CardShowTokensService.hash(code) };
  };

  const mkEvent = async (days: string[], over: Record<string, unknown> = {}) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}-${seq}`,
        shortName: 'E6',
        venueName: 'Sede de prueba',
        entryPriceCents: 10000,
        announceAt: new Date('2026-01-01T00:00:00Z'),
        ...over,
        days: { create: days.map((d) => ({ date: new Date(`${d}T00:00:00Z`), opensAt: '10:00', closesAt: '18:00' })) },
      },
      include: { days: { orderBy: { date: 'asc' } } },
    });
    eventIds.push(ev.id);
    return ev;
  };
  type Ev = Awaited<ReturnType<typeof mkEvent>>;

  const mkOrder = async (eventId: string, over: Record<string, unknown> = {}) =>
    h.prisma.cardShowTicketOrder.create({
      data: {
        number: `CS-${++orderSeq}`,
        eventId,
        buyerFirstName: 'Paga',
        buyerLastName: 'Inventada',
        buyerPhone: '+525500000000',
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

  const mkTicket = async (ev: Ev, dayId: string | null, over: Record<string, unknown> = {}, orderOver: Record<string, unknown> = {}) => {
    const order = await mkOrder(ev.id, orderOver);
    const { code, codeHash } = newCode();
    const row = await h.prisma.cardShowTicket.create({
      data: {
        orderId: order.id,
        eventId: ev.id,
        dayId,
        firstName: 'Ana',
        lastName: 'Lectora Ficticia',
        nameNorm: 'ana lectora ficticia',
        entryPriceCents: 10000,
        priceTier: 'early',
        status: 'valid',
        codeHash,
        ...over,
      } as never,
    });
    return { id: row.id, code, number: order.number, orderId: order.id };
  };

  const seasonOf = async (year: number) => {
    const s = await h.prisma.cardShowPassSeason.upsert({
      where: { year },
      create: { year, priceCents: 15000, capacity: 200, entries: 3, earlyMinutes: 30 },
      update: {},
    });
    if (!seasonIds.includes(s.id)) seasonIds.push(s.id);
    return s;
  };

  const mkPass = async (ev: Ev, over: Record<string, unknown> = {}, orderOver: Record<string, unknown> = {}, year = 2031) => {
    const season = await seasonOf(year);
    const order = await mkOrder(ev.id, { kind: 'pass', ...orderOver });
    const { code, codeHash } = newCode();
    const row = await h.prisma.cardShowPass.create({
      data: {
        orderId: order.id,
        seasonId: season.id,
        firstName: 'Beto',
        lastName: 'Pase Ficticio',
        nameNorm: 'beto pase ficticio',
        priceCents: 15000,
        onCancel: 'share',
        status: 'valid',
        codeHash,
        ...over,
      } as never,
    });
    return { id: row.id, code, number: order.number, orderId: order.id };
  };

  const rows = async (ticketOrPassIds: string[]) =>
    (await h.prisma.cardShowArrival.count({ where: { ticketId: { in: ticketOrPassIds } } })) +
    (await h.prisma.cardShowPassEntry.count({ where: { passId: { in: ticketOrPassIds } } }));

  const cleanup = async () => {
    const where = { eventId: { in: eventIds } };
    await h.prisma.cardShowRefund.deleteMany({ where: { order: where } });
    await h.prisma.cardShowPassEntry.deleteMany({ where });
    await h.prisma.cardShowArrival.deleteMany({ where: { ticket: where } });
    await h.prisma.cardShowTicket.deleteMany({ where });
    await h.prisma.cardShowPass.deleteMany({ where: { order: where } });
    await h.prisma.cardShowTicketOrder.deleteMany({ where });
    await h.prisma.cardShowEventDay.deleteMany({ where });
    await h.prisma.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    eventIds.length = 0;
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    gate = h.app.get(CardShowGateService);
    link = h.app.get(CardShowMostradorService);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
  }, 180_000);

  afterEach(async () => {
    jest.restoreAllMocks();
    await cleanup();
  });

  afterAll(async () => {
    if (!h) return;
    await h.prisma.cardShowPassSeason.deleteMany({ where: { id: { in: seasonIds } } });
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    await h.close();
  });

  // ───────────────────────────── CSB-79 ─────────────────────────────

  it('CSB-79 boleto: tabla fila × compra × evento × día × hora en el orden de §2.2; solo `ok` crea filas', async () => {
    const ev = await mkEvent([SAT, SUN]);
    const cancelled = await mkEvent([SAT, SUN], { cancelledAt: new Date('2031-01-01T00:00:00Z') });
    const other = await mkEvent([OTHER]);
    const past = await mkEvent([PAST]);
    const ROW: CardShowTicketStatus[] = ['reserved', 'valid', 'expired', 'cancelled', 'refunded'];
    const ORDER: CardShowOrderStatus[] = ['pending', 'paid', 'expired', 'cancelled', 'refunded', 'disputed'];
    const events = [
      { key: 'today', ev, days: ['today', 'otherDay', 'none'] },
      { key: 'cancelled', ev: cancelled, days: ['today', 'none'] },
      { key: 'other', ev: other, days: ['otherDay', 'none'] },
      { key: 'past', ev: past, days: ['otherDay'] },
    ];
    const cases: Array<{ name: string; code: string; id: string; expected: (hhmm: string) => string }> = [];
    for (const e of events) {
      for (const orderStatus of ORDER) {
        const order = await mkOrder(e.ev.id, { status: orderStatus });
        for (const row of ROW) {
          for (const dayKind of e.days) {
            const dayId = dayKind === 'none' ? null : e.key === 'today' || e.key === 'cancelled' ? e.ev.days[dayKind === 'today' ? 0 : 1].id : e.ev.days[0].id;
            const { code, codeHash } = newCode();
            const t = await h.prisma.cardShowTicket.create({
              data: { orderId: order.id, eventId: e.ev.id, dayId, firstName: 'Ana', lastName: 'Tabla', nameNorm: 'ana tabla', entryPriceCents: 1000, status: row, codeHash },
            });
            const fixed =
              dayKind === 'none' ? 'unknown'
              : row === 'reserved' && orderStatus === 'pending' ? 'not_paid'
              : row !== 'valid' || orderStatus !== 'paid' || e.key === 'cancelled' || e.key === 'past' ? 'void'
              : e.key === 'other' ? 'other_event'
              : dayKind === 'otherDay' ? 'wrong_day'
              : null;
            cases.push({
              name: `${e.key}/${row}/${orderStatus}/${dayKind}`,
              code,
              id: t.id,
              expected: (hhmm) => fixed ?? (hhmm === '09:59' ? 'too_early' : hhmm === '10:00' ? 'ok' : 'already'),
            });
          }
        }
      }
    }
    jest.spyOn(h.app.get(CardShowMailService), 'sendTicketWithoutDayAlert').mockResolvedValue(true);
    const wrong: string[] = [];
    for (const hhmm of ['09:59', '10:00', '19:00']) {
      for (const c of cases) {
        const r = await gate.scan(c.code, mx(SAT, hhmm));
        if (r.result !== c.expected(hhmm)) wrong.push(`${c.name} ${hhmm}: ${r.result} ≠ ${c.expected(hhmm)}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(cases.length).toBe(240);
    expect(await rows(cases.map((c) => c.id))).toBe(cases.filter((c) => c.expected('10:00') === 'ok').length);
  });

  it('CSB-79 pase: estado × compra × año × edición × hora; `void` antes que `already`', async () => {
    const ev = await mkEvent([SAT]);
    const paid = await mkPass(ev);
    const pending = await mkPass(ev, { status: 'reserved' }, { status: 'pending' });
    const refunded = await mkPass(ev, { status: 'refunded' }, { status: 'refunded' });
    const disputed = await mkPass(ev, {}, { status: 'disputed' });
    const nextYear = await mkPass(ev, {}, {}, 2032);
    const lastYear = await mkPass(ev, {}, {}, 2030);
    // Un reembolsado que YA había entrado sigue siendo «No válido», no «Ya entró».
    await h.prisma.cardShowPassEntry.create({ data: { passId: refunded.id, eventId: ev.id, dayId: ev.days[0].id } });
    const at = mx(SAT, '12:00');
    const of = async (p: { code: string }, now = at) => (await gate.scan(p.code, now)).result;
    expect(await of(pending)).toBe('not_paid');
    expect(await of(refunded)).toBe('void');
    expect(await of(disputed)).toBe('void');
    expect(await of(lastYear)).toBe('void');
    expect(await of(nextYear)).toBe('other_event');
    expect(await of(paid, mx(EMPTY_DAY, '12:00'))).toBe('other_event');
    expect(await rows([paid.id, pending.id, disputed.id, nextYear.id, lastYear.id])).toBe(0);
    expect(await of(paid)).toBe('ok');
    expect(await of(paid)).toBe('already');
  });

  it('CSB-79 forma: `unknown` todo nulo y boleto sin día ⇒ alerta interna sin datos personales', async () => {
    const ev = await mkEvent([SAT]);
    const orphan = await mkTicket(ev, null);
    const alert = jest.spyOn(h.app.get(CardShowMailService), 'sendTicketWithoutDayAlert').mockResolvedValue(true);
    const r = await gate.scan(orphan.code, mx(SAT, '12:00'));
    expect(Object.keys(r).sort()).toEqual(ANSWER_KEYS);
    expect(r).toEqual({ result: 'unknown', kind: null, id: null, attendee: null, isMinor: null, number: null, tier: null, date: null, arrivedAt: null, opensFor: null, used: null, entries: null });
    expect(alert).toHaveBeenCalledWith(orphan.id, orphan.number);
    for (const code of ['nada', 'x'.repeat(22), 'https://ejemplo.invalid/#a', ` ${orphan.code}`]) expect((await gate.scan(code, mx(SAT, '12:00'))).result).toBe('unknown');
    for (const id of [randomUUID(), 'a\u0000b', "'; --"]) {
      expect((await gate.admit('day', id, mx(SAT, '12:00'))).result).toBe('unknown');
      expect((await gate.admit('pass', id, mx(SAT, '12:00'))).result).toBe('unknown');
    }
  });

  // ───────────────────────────── CSB-21 ─────────────────────────────

  it('CSB-21 pase 9:29 `too_early` y 9:30 `ok`; boleto 9:59 `too_early` y 10:00 `ok`; domingo en sábado `wrong_day`', async () => {
    const ev = await mkEvent([SAT, SUN]);
    const pass = await mkPass(ev);
    const ticket = await mkTicket(ev, ev.days[0].id, { isMinor: true, guardianConsentAt: new Date() });
    const sunday = await mkTicket(ev, ev.days[1].id);

    const early = await gate.scan(pass.code, mx(SAT, '09:29'));
    expect(early).toMatchObject({ result: 'too_early', kind: 'pass', id: pass.id, opensFor: new Date(mx(SAT, '09:30')).toISOString(), used: 0, entries: 3, date: null, tier: null });
    expect(await gate.scan(pass.code, mx(SAT, '09:30'))).toMatchObject({ result: 'ok', used: 1, entries: 3, arrivedAt: new Date(mx(SAT, '09:30')).toISOString(), opensFor: null });

    expect(await gate.scan(ticket.code, mx(SAT, '09:59'))).toMatchObject({ result: 'too_early', opensFor: new Date(mx(SAT, '10:00')).toISOString(), arrivedAt: null });
    const ok = await gate.scan(ticket.code, mx(SAT, '10:00'));
    expect(Object.keys(ok).sort()).toEqual(ANSWER_KEYS);
    expect(ok).toEqual({ result: 'ok', kind: 'day', id: ticket.id, attendee: 'Ana Lectora Ficticia', isMinor: true, number: ticket.number, tier: 'early', date: SAT, arrivedAt: new Date(mx(SAT, '10:00')).toISOString(), opensFor: null, used: null, entries: null });
    expect(await gate.scan(ticket.code, mx(SAT, '15:00'))).toMatchObject({ result: 'already', arrivedAt: new Date(mx(SAT, '10:00')).toISOString() });

    expect(await gate.scan(sunday.code, mx(SAT, '12:00'))).toMatchObject({ result: 'wrong_day', date: SUN });
    // Después del cierre, el mismo día, se sigue dejando entrar.
    expect((await gate.scan(sunday.code, mx(SUN, '23:30'))).result).toBe('ok');
    expect(await rows([pass.id, ticket.id, sunday.id])).toBe(3);
  });

  // ───────────────────────────── CSB-20 ─────────────────────────────

  it('CSB-20 pase: abril, agosto y noviembre `ok`; 4.ª `used_up`; evento sin pase u otro año no escriben', async () => {
    const april = await mkEvent([SAT, SUN]);
    await mkEvent([AUG]);
    await mkEvent([NOV]);
    await mkEvent([DEC]);
    await mkEvent([FAIR], { passEligible: false });
    await mkEvent([NEXT]);
    const pass = await mkPass(april);
    expect((await gate.scan(pass.code, mx(FAIR, '12:00'))).result).toBe('other_event');
    expect((await gate.scan(pass.code, mx(NEXT, '12:00'))).result).toBe('void'); // el año del pase ya pasó
    expect(await rows([pass.id])).toBe(0);
    for (const [i, day] of [SAT, AUG, NOV].entries()) {
      expect(await gate.scan(pass.code, mx(day, '12:00'))).toMatchObject({ result: 'ok', used: i + 1, entries: 3 });
    }
    expect(await gate.scan(pass.code, mx(SUN, '12:00'))).toMatchObject({ result: 'already', used: 3, arrivedAt: new Date(mx(SAT, '12:00')).toISOString() });
    expect(await gate.scan(pass.code, mx(DEC, '12:00'))).toMatchObject({ result: 'used_up', used: 3, entries: 3 });
    expect(await rows([pass.id])).toBe(3);

    // Una entrada devuelta por cancelación cuenta menos.
    const short = await mkPass(april);
    await h.prisma.cardShowRefund.create({ data: { orderId: short.orderId, passId: short.id, eventId: april.id, amountCents: 5000, source: 'cancel', stripeRefundId: `re_${randomUUID()}`, refundedAt: new Date() } });
    expect(await gate.scan(short.code, mx(AUG, '12:00'))).toMatchObject({ result: 'ok', used: 1, entries: 2 });
    expect((await gate.scan(short.code, mx(NOV, '12:00'))).result).toBe('ok');
    expect((await gate.scan(short.code, mx(DEC, '12:00'))).result).toBe('used_up');
  });

  // ───────────────────────────── CSB-19 ─────────────────────────────

  it('CSB-19 dos lecturas a la vez: 1 `ok` y 1 `already`; pase sábado y domingo a la vez ⇒ 1 `ok` y 1 fila (N=20)', async () => {
    const ev = await mkEvent([SAT, SUN]);
    const bad: string[] = [];
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      const t = await mkTicket(ev, ev.days[0].id);
      const p = await mkPass(ev);
      const q = await mkPass(ev);
      ids.push(t.id, p.id, q.id);
      const at = mx(SAT, '12:00');
      const pairs = [
        await Promise.all([gate.scan(t.code, at), gate.admit('day', t.id, at)]),
        await Promise.all([gate.scan(p.code, at), gate.scan(p.code, at)]),
        await Promise.all([gate.scan(q.code, at), gate.scan(q.code, mx(SUN, '12:00'))]),
      ];
      pairs.forEach((pair, k) => {
        const got = pair.map((r) => r.result).sort().join(',');
        if (got !== 'already,ok') bad.push(`vuelta ${i} caso ${k}: ${got}`);
      });
    }
    expect(bad).toEqual([]);
    expect(await rows(ids)).toBe(ids.length);
  });

  // ───────────────────────────── CSB-80 y búsqueda ─────────────────────────────

  it('CSB-80 `checkin` sigue las mismas reglas: reembolsado ⇒ `void`; antes de abrir ⇒ `too_early`; sin escribir', async () => {
    const ev = await mkEvent([SAT]);
    const refunded = await mkTicket(ev, ev.days[0].id, { status: 'refunded' }, { status: 'refunded' });
    const good = await mkTicket(ev, ev.days[0].id);
    expect(await gate.admit('day', refunded.id, mx(SAT, '12:00'))).toMatchObject({ result: 'void', arrivedAt: null });
    expect((await gate.admit('day', good.id, mx(SAT, '08:00'))).result).toBe('too_early');
    expect((await gate.admit('pass', good.id, mx(SAT, '12:00'))).result).toBe('unknown');
    expect(await rows([refunded.id, good.id])).toBe(0);
  });

  it('CSB-80 búsqueda: nombre sin acentos, número, código; comodines literales; 1 letra vacía; solo pagados; sin correo ni montos', async () => {
    const ev = await mkEvent([SAT, SUN]);
    const other = await mkEvent([OTHER]);
    const noor = await mkTicket(ev, ev.days[0].id, { firstName: 'Ñoña', lastName: 'Ábrego', nameNorm: 'nona abrego lote' }, { channel: 'door' });
    const sunday = await mkTicket(ev, ev.days[1].id, { firstName: 'Nora', lastName: 'Zeta', nameNorm: 'nora zeta lote' });
    const pct = await mkTicket(ev, ev.days[0].id, { firstName: 'Cien%', lastName: 'Bajo_', nameNorm: 'cien% bajo_' });
    await mkTicket(ev, ev.days[0].id, { firstName: 'Nora', lastName: 'Devuelta', nameNorm: 'nora devuelta', status: 'refunded' }, { status: 'refunded' });
    await mkTicket(ev, ev.days[0].id, { firstName: 'Nora', lastName: 'Sinpagar', nameNorm: 'nora sinpagar', status: 'reserved' }, { status: 'pending' });
    await mkTicket(ev, ev.days[0].id, { firstName: 'Nora', lastName: 'Disputa', nameNorm: 'nora disputa' }, { status: 'disputed' });
    await mkTicket(other, other.days[0].id, { firstName: 'Nora', lastName: 'Ajena', nameNorm: 'nora ajena' });
    const pass = await mkPass(ev, { firstName: 'Norberto', lastName: 'Pase', nameNorm: 'norberto pase lote' });
    const nextPass = await mkPass(ev, { firstName: 'Nora', lastName: 'Futura', nameNorm: 'nora futura' }, {}, 2032);
    const at = mx(SAT, '12:00');
    const ids = async (q: unknown, now = at) => (await gate.search(q, now)).items.map((i) => i.id);

    expect(await ids('  ÑOÑA ábr ')).toEqual([noor.id]);
    expect(await ids('nor')).toEqual([sunday.id, pass.id]); // por nombre normalizado, boletos y pases juntos
    expect(await ids('no ')).toEqual([]); // §11.4: menos de 3 letras ya no busca
    for (const q of ['n', ' a ', '', '%', '_', 'no', undefined]) expect(await ids(q)).toEqual([]);
    expect(await ids('%%%')).toEqual([]);
    expect(await ids('en%')).toEqual([pct.id]); // «cien%»: el % es texto
    expect(await ids('jo_')).toEqual([pct.id]);
    expect(await ids(sunday.number)).toEqual([sunday.id]);
    expect(await ids(sunday.number.toLowerCase())).toEqual([sunday.id]);
    expect(await ids(sunday.number.slice(3))).toEqual([sunday.id]);
    expect(await ids(sunday.code)).toEqual([sunday.id]);
    expect(await ids(nextPass.code)).toEqual([]);
    expect(await ids('e6.invalid')).toEqual([]); // nunca por correo
    expect(await ids('5500000000')).toEqual([]); // ni por celular

    // Quien ya llegó va al final, con su hora; el origen es el canal de la compra.
    expect((await gate.admit('day', noor.id, at)).result).toBe('ok');
    const { items } = await gate.search('lot', at);
    expect(items.map((i) => i.id)).toEqual([sunday.id, pass.id, noor.id]);
    for (const item of items) expect(Object.keys(item).sort()).toEqual(ITEM_KEYS);
    expect(items[2]).toEqual({ kind: 'day', id: noor.id, attendee: 'Ñoña Ábrego', isMinor: false, number: noor.number, origin: 'door', date: SAT, arrivedAt: new Date(at).toISOString(), used: null, entries: null });
    expect(items[1]).toMatchObject({ kind: 'pass', date: null, arrivedAt: null, used: 0, entries: 3, origin: 'online' });

    // §11.4: sin día hoy no se busca (y nada registra).
    const before = mx('2031-04-01', '12:00');
    expect(await ids('nora zeta', before)).toEqual([]);
    expect((await gate.admit('day', sunday.id, before)).result).toBe('other_event');
  });

  it('CSB-80 búsqueda: máximo 20 y quien no ha llegado va primero', async () => {
    const ev = await mkEvent([SAT]);
    const made = [];
    for (let i = 0; i < 23; i++) made.push(await mkTicket(ev, ev.days[0].id, { nameNorm: `tope ${String(i).padStart(2, '0')}` }));
    const at = mx(SAT, '12:00');
    for (const t of made.slice(0, 5)) await gate.admit('day', t.id, at);
    const { items } = await gate.search('tope', at);
    expect(items.map((i) => i.id)).toEqual([...made.slice(5), ...made.slice(0, 2)].map((t) => t.id));
  });

  it('§2.1 resumen: boletos `valid` de hoy, llegados y pases; sin ventas en puerta, campos en 0 y `sells` según horario y casillas (E7); sin día ⇒ nulos', async () => {
    const ev = await mkEvent([SAT, SUN]);
    const a = await mkTicket(ev, ev.days[0].id);
    await mkTicket(ev, ev.days[0].id);
    await mkTicket(ev, ev.days[1].id);
    await mkTicket(ev, ev.days[0].id, { status: 'refunded' }, { status: 'refunded' });
    const pass = await mkPass(ev);
    const at = mx(SAT, '12:00');
    await gate.admit('day', a.id, at);
    await gate.admit('pass', pass.id, at);
    expect(await gate.summary(at)).toEqual({
      event: { name: ev.name },
      day: { date: SAT, opensAt: '10:00', closesAt: '18:00' },
      sold: 2,
      arrived: 1,
      toArrive: 1,
      passArrived: 1,
      door: { card: 0, cash: 0 },
      cashCents: 0,
      pendingCount: 0,
      sells: { card: true, cash: true },
    });
    expect(await gate.summary(mx(EMPTY_DAY, '12:00'))).toMatchObject({ event: null, day: null, sold: 0, arrived: 0, toArrive: 0, passArrived: 0 });
  });

  // ───────────────────────────── CSB-81 ─────────────────────────────

  it('CSB-81 enlace sin `expiresAt`: 24 h tras el último cierre; `expiresAt` hasta lo mayor entre eso y ahora + 7 d', async () => {
    const now = mx('2031-02-01', '12:00'); // el evento está a más de 7 días
    await mkEvent([SAT, SUN]);
    const closesPlus = new Date(mx(SUN, '18:00') + 24 * HOUR).toISOString();
    expect((await link.createLink(adminId, {}, now)).expiresAt).toBe(closesPlus);
    expect((await link.createLink(adminId, { expiresAt: closesPlus }, now)).expiresAt).toBe(closesPlus);
    await expect(link.createLink(adminId, { expiresAt: new Date(Date.parse(closesPlus) + 1000).toISOString() }, now)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    // Con el último cierre cercano, rige ahora + 7 d.
    const near = mx(SUN, '12:00');
    const week = new Date(near + 7 * 24 * HOUR).toISOString();
    expect((await link.createLink(adminId, { expiresAt: week }, near)).expiresAt).toBe(week);
    await expect(link.createLink(adminId, { expiresAt: new Date(near + 7 * 24 * HOUR + 1000).toISOString() }, near)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('CSB-81 sin evento vigente: 24 h desde ahora, también en la fecha fija de 2026 que se quitó', async () => {
    const now = Date.parse('2026-12-03T12:00:00Z');
    expect((await link.createLink(adminId, {}, now)).expiresAt).toBe(new Date(now + 24 * HOUR).toISOString());
  });

  // ───────────────────────────── por HTTP: permisos, forma y rutas retiradas ─────────────────────────────

  const ROUTES: Array<[method: 'GET' | 'POST', path: string, json?: Record<string, unknown>]> = [
    ['POST', '/card-show/mostrador/scan', { code: 'nada' }],
    ['POST', '/card-show/mostrador/checkin', { kind: 'day', id: 'nada' }],
    ['GET', '/card-show/mostrador/tickets?q=ana'],
    ['GET', '/card-show/mostrador/summary'],
  ];

  it('CSB-22 sin enlace vigente ⇒ 401 (también con sesión de dueño); el enlace no abre el panel; `check` no escribe; no-store', async () => {
    const today = todayInTz(Date.now(), TZ);
    const ev = await mkEvent([today]);
    await h.prisma.cardShowEventDay.update({ where: { id: ev.days[0].id }, data: { opensAt: '00:00', closesAt: '23:59' } });
    const ticket = await mkTicket(ev, ev.days[0].id);
    await h.prisma.configSetting.deleteMany({ where: { key: MOSTRADOR_CONFIG_KEY } });
    for (const [method, path, json] of ROUTES) {
      for (const opts of [{ json }, { json, token: admin }, { json, headers: { [H]: 'x'.repeat(43) } }]) {
        const r = await h.api<{ error: { code: string } }>(method, path, opts);
        expect([path, r.status, r.body.error.code]).toEqual([path, 401, 'MOSTRADOR_LINK_INVALID']);
        expect(r.headers['cache-control']).toBe('no-store');
      }
    }
    const made = await h.api<{ token: string }>('POST', '/admin/card-show/mostrador/link', { token: admin, json: {} });
    expect(made.status).toBe(201);
    const headers = { [H]: made.body.token };
    expect((await h.api('GET', '/admin/card-show/mostrador/link', { headers })).status).toBe(401);
    // `check` limita 60/min por IP y otras suites comparten Redis: IP propia.
    const checkIp = `198.18.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
    expect((await h.api('POST', '/card-show/tickets/check', { json: { code: ticket.code }, headers: { 'x-forwarded-for': checkIp } })).status).toBeLessThan(300);
    expect(await rows([ticket.id])).toBe(0);

    const found = await h.api<{ items: Array<{ id: string }> }>('GET', `/card-show/mostrador/tickets?q=${encodeURIComponent('lectora')}`, { headers });
    expect(found.body.items.map((i) => i.id)).toEqual([ticket.id]);
    const scanned = await h.api<{ result: string }>('POST', '/card-show/mostrador/scan', { headers, json: { code: ticket.code } });
    expect([scanned.status, scanned.body.result]).toEqual([200, 'ok']);
    expect(scanned.headers['cache-control']).toBe('no-store');
    const again = await h.api<{ result: string }>('POST', '/card-show/mostrador/checkin', { headers, json: { kind: 'day', id: ticket.id } });
    expect([again.status, again.body.result]).toEqual([200, 'already']);
    const summary = await h.api<{ sold: number; arrived: number }>('GET', '/card-show/mostrador/summary', { headers });
    expect([summary.status, summary.body.sold, summary.body.arrived]).toEqual([200, 1, 1]);
    const all = JSON.stringify([found.body, scanned.body, again.body, summary.body]);
    expect(all).not.toMatch(/@|\+52|e6\.invalid|10000|hmac-/);
  });

  it('§2.1 cuerpo estricto, `code` ≤ 64, `q` ≤ 100 y sin NUL ⇒ 400; texto ajeno ⇒ 200 `unknown`', async () => {
    const made = await h.api<{ token: string }>('POST', '/admin/card-show/mostrador/link', { token: admin, json: {} });
    const headers = { [H]: made.body.token };
    const post = (path: string, json: unknown) => h.api<{ error?: { code: string }; result?: string }>('POST', `/card-show/mostrador/${path}`, { headers, json: json as Record<string, unknown> });
    for (const json of [{}, { code: '' }, { code: 'x'.repeat(65) }, { code: 1 }, { code: 'a', extra: 1 }]) expect((await post('scan', json)).status).toBe(400);
    for (const json of [{ kind: 'week', id: 'a' }, { kind: 'day' }, { kind: 'day', id: 'x'.repeat(65) }, { kind: 'day', id: 'a', extra: 1 }]) expect((await post('checkin', json)).status).toBe(400);
    expect((await post('scan', { code: 'x'.repeat(64) })).body.result).toBe('unknown');
    for (const query of [`q=${'a'.repeat(101)}`, 'q=a%00b', 'q=a&q=b']) {
      const r = await h.api<{ error: { code: string; details: unknown } }>('GET', `/card-show/mostrador/tickets?${query}`, { headers });
      expect([r.status, r.body.error.code, r.body.error.details]).toEqual([400, 'VALIDATION_ERROR', { field: 'q' }]);
    }
  });

  it('CSB-81 las 4 rutas de dic-2026 ya no existen ⇒ 404', async () => {
    const made = await h.api<{ token: string }>('POST', '/admin/card-show/mostrador/link', { token: admin, json: {} });
    const headers = { [H]: made.body.token };
    const old: Array<['GET' | 'POST', string]> = [
      ['GET', '/card-show/mostrador/search?day=sat&q=ana'],
      ['POST', `/card-show/mostrador/arrive/${randomUUID()}`],
      ['POST', '/card-show/mostrador/signups'],
      ['POST', '/card-show/mostrador/visitors'],
    ];
    for (const [method, path] of old) expect([path, (await h.api(method, path, { headers, json: method === 'POST' ? {} : undefined })).status]).toEqual([path, 404]);
  });
});
