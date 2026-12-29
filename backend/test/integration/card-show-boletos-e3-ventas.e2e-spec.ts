/**
 * card-show-boletos-e3-ventas.e2e-spec.ts — §CARDSHOW-BOLETOS E3, §11 «Ventas» (CSB-16, CSB-43, CSB-48, CSB-49): las cifras
 * con las que el dueño cuadra su caja. Contra la aplicación armada y Postgres real. Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { FakeStripe } from './helpers/card-show-fake-stripe';
import { cardShowSeed, RefundSpec } from './helpers/card-show-e3-seed';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowOrdersService } from '../../src/modules/card-show/eventos/card-show-orders.service';
import { CardShowOrderJobsService } from '../../src/modules/card-show/eventos/card-show-order-jobs.service';
import { CardShowTokensService } from '../../src/modules/card-show/card-show-tokens.service';
import { CreateCardShowOrderDto } from '../../src/modules/card-show/eventos/card-show-orders.dto';

const RUN = `csb6v-${randomBytes(3).toString('hex')}`;
const DAY_MS = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

type Qty = { qty: number; cents: number };
type Money = Record<'grossCents' | 'cardCents' | 'cashCents' | 'refundedCents' | 'disputedCents' | 'netCents' | 'feeCents' | 'feeMissing' | 'pendingCents', number>;
type Sales = {
  days: { dayId: string; date: string; capacity: number | null; left: number | null; valid: number; reserved: number; early: Qty; day: Qty }[];
  totals: Money & { early: Qty; day: Qty };
  pass: (Money & { year: number; capacity: number; left: number; valid: number; reserved: number; qty: number }) | null;
};
const zero: Money = { grossCents: 0, cardCents: 0, cashCents: 0, refundedCents: 0, disputedCents: 0, netCents: 0, feeCents: 0, feeMissing: 0, pendingCents: 0 };

describe('§CARDSHOW-BOLETOS E3 — «Ventas» del evento', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let customer: string;
  let seed: ReturnType<typeof cardShowSeed>;
  let stripe = new FakeStripe();

  const sales = async (eventId: string) => (await h.api('GET', `/admin/card-show/events/${eventId}/sales`, { token: admin })).body as Sales;
  const sumDays = (s: Sales, k: 'early' | 'day') => ({ qty: s.days.reduce((a, d) => a + d[k].qty, 0), cents: s.days.reduce((a, d) => a + d[k].cents, 0) });

  beforeAll(async () => {
    h = await E2EHarness.create();
    Object.defineProperty(h.stripe, 'stripe', { configurable: true, get: () => stripe });
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    seed = cardShowSeed(h, RUN);
  }, 180_000);
  afterEach(async () => {
    jest.restoreAllMocks();
    await seed.wipe();
    stripe = new FakeStripe();
  });
  afterAll(async () => h?.close());

  it('solo super_admin; evento inexistente ⇒ 404; sin ventas, todo en cero y pass nulo', async () => {
    const ev = await seed.event({ entryCapacity: 50 });
    const path = `/admin/card-show/events/${ev.id}/sales`;
    expect((await h.api('GET', path)).status).toBe(401);
    for (const token of [operator, customer]) expect((await h.api('GET', path, { token })).status).toBe(403);
    expect((await h.api('GET', `/admin/card-show/events/${randomUUID()}/sales`, { token: admin })).status).toBe(404);
    const empty = { valid: 0, reserved: 0, early: { qty: 0, cents: 0 }, day: { qty: 0, cents: 0 }, capacity: 50, left: 50 };
    expect(await sales(ev.id)).toEqual({
      days: [{ dayId: ev.days[0].id, date: '2027-04-17', ...empty }, { dayId: ev.days[1].id, date: '2027-04-18', ...empty }],
      totals: { early: { qty: 0, cents: 0 }, day: { qty: 0, cents: 0 }, ...zero },
      pass: null,
    });
    const free = await seed.event();
    expect((await sales(free.id)).days.map((d) => [d.capacity, d.left])).toEqual([[null, null], [null, null]]);
  });

  it('CSB-43: parcial, disputa, `auto` y pase ⇒ Σ días = gross; card + cash = gross; net sin comisión', async () => {
    const ev = await seed.event({ entryCapacity: 100 });
    const [sat, sun] = ev.days.map((d) => d.id);
    const s = await seed.season(2027);
    // Dos boletos en tarjeta, con una devolución parcial y una fila ya revertida.
    await seed.order(ev.id, { tickets: [{ dayId: sat, cents: 6000, tier: 'early' }, { dayId: sun, cents: 10000 }], refunds: [{ cents: 3000, source: 'manual' }, { cents: 900, source: 'manual', reversed: true }] });
    // Devuelta entera: sus boletos ya no valen, pero se cobraron.
    await seed.order(ev.id, { tickets: [{ dayId: sat, cents: 10000, status: 'refunded' }], refunds: [{ cents: 10000, source: 'cancel' }], over: { status: 'refunded' } });
    // En disputa.
    await seed.order(ev.id, { tickets: [{ dayId: sun, cents: 6000, tier: 'early', status: 'cancelled' }], refunds: [{ cents: 6000, source: 'dispute' }], over: { status: 'disputed' } });
    // Disputa ganada: no cuenta.
    await seed.order(ev.id, { tickets: [{ dayId: sat, cents: 10000 }], refunds: [{ cents: 10000, source: 'dispute', reversed: true }], over: { stripeFeeCents: null } });
    // Efectivo (puerta): sin comisión y no falta ninguna.
    await seed.order(ev.id, { tickets: [{ dayId: sun, cents: 10000, tier: null }], over: { paymentMethod: 'cash', channel: 'door', stripeFeeCents: null } });
    // Nunca honrada (`auto`): ni ella, ni su fila, ni su comisión.
    await seed.order(ev.id, { tickets: [{ dayId: sat, cents: 18000, status: 'expired' }], refunds: [{ cents: 18000, source: 'auto' }], over: { status: 'refunded', paidAt: null, stripeFeeCents: 777 } });
    // Apartado vivo y apartado vencido.
    const hold = (ms: number) => ({ status: 'pending', paidAt: null, stripeFeeCents: null, paymentMethod: null, reservedUntil: new Date(Date.now() + ms) });
    await seed.order(ev.id, { tickets: [{ dayId: sat, cents: 10000, status: 'reserved' }], over: hold(600_000) });
    await seed.order(ev.id, { tickets: [{ dayId: sat, cents: 10000, status: 'reserved' }], over: hold(-600_000) });
    // Un pase: cuelga de este evento, no suma en él.
    await seed.order(ev.id, { passes: [{ seasonId: s.id }, { seasonId: s.id }], refunds: [{ cents: 5000, source: 'cancel' }], over: { stripeFeeCents: 900 } });

    const r = await sales(ev.id);
    expect(r.totals).toEqual({
      early: { qty: 2, cents: 12000 },
      day: { qty: 4, cents: 40000 },
      grossCents: 52000,
      cardCents: 42000,
      cashCents: 10000,
      refundedCents: 13000,
      disputedCents: 6000,
      netCents: 33000,
      feeCents: 1500,
      feeMissing: 1,
      pendingCents: 10000,
    });
    expect([sumDays(r, 'early'), sumDays(r, 'day')]).toEqual([r.totals.early, r.totals.day]);
    expect(sumDays(r, 'early').cents + sumDays(r, 'day').cents).toBe(r.totals.grossCents);
    expect(r.days.map((d) => [d.early, d.day, d.valid, d.reserved, d.left])).toEqual([
      [{ qty: 1, cents: 6000 }, { qty: 2, cents: 20000 }, 2, 1, 97],
      [{ qty: 1, cents: 6000 }, { qty: 2, cents: 20000 }, 2, 0, 98],
    ]);
    expect(r.pass).toEqual({
      year: 2027, capacity: 200, left: 198, valid: 2, reserved: 0, qty: 2,
      ...zero, grossCents: 30000, cardCents: 30000, refundedCents: 5000, netCents: 25000, feeCents: 900,
    });
  });

  it('CSB-72: el «Resumen» del evento es el neto de «Ventas» — devolución parcial, total, disputa perdida y revertida', async () => {
    type Summary = { kpis: { ordersPaid: number }; result: { ticketsCardCents: number; ticketsCashCents: number; cardFeeCents: number } };
    const scenarios: { name: string; refunds: RefundSpec[]; status: string; net: number; paid: number }[] = [
      { name: 'parcial', refunds: [{ cents: 24000, source: 'manual' }], status: 'paid', net: 78000, paid: 2 },
      { name: 'total', refunds: [{ cents: 60000, source: 'cancel' }], status: 'refunded', net: 42000, paid: 1 },
      { name: 'disputa perdida', refunds: [{ cents: 60000, source: 'dispute' }], status: 'disputed', net: 42000, paid: 1 },
      { name: 'revertida', refunds: [{ cents: 60000, source: 'dispute', reversed: true }], status: 'paid', net: 102000, paid: 2 },
      { name: 'devuelta y además disputada (topada)', refunds: [{ cents: 60000, source: 'manual' }, { cents: 60000, source: 'dispute' }], status: 'disputed', net: 42000, paid: 1 },
    ];
    for (const c of scenarios) {
      const ev = await seed.event({ entryCapacity: 100 });
      const day = ev.days[0].id;
      const six = Array.from({ length: 6 }, () => ({ dayId: day }));
      await seed.order(ev.id, { tickets: six, refunds: c.refunds, over: { status: c.status, stripeFeeCents: 2500 } });
      await seed.order(ev.id, { tickets: [{ dayId: day, cents: 42000 }], over: { paymentMethod: 'cash', channel: 'door', stripeFeeCents: null } });
      // Nunca honrada: fuera de los dos.
      await seed.order(ev.id, { tickets: [{ dayId: day, cents: 18000, status: 'expired' }], refunds: [{ cents: 18000, source: 'auto' }], over: { status: 'refunded', paidAt: null, stripeFeeCents: 777 } });

      const totals = (await sales(ev.id)).totals;
      const res = await h.api('GET', `/admin/card-show/events/${ev.id}/summary`, { token: admin });
      expect(res.status).toBe(200);
      const s = res.body as Summary;
      expect([c.name, totals.netCents, s.result.ticketsCardCents + s.result.ticketsCashCents, s.result.ticketsCardCents, s.result.cardFeeCents, totals.feeCents, s.kpis.ordersPaid]).toEqual(
        [c.name, c.net, c.net, c.net - 42000, 2500, 2500, c.paid],
      );
    }
  });

  it('CSB-16: el evento de abril no suma pases, ni los de un evento entran en otro', async () => {
    const april = await seed.event({}, ['2027-04-17']);
    const june = await seed.event({}, ['2027-06-19']);
    const s = await seed.season(2027);
    await seed.order(april.id, { passes: [{ seasonId: s.id }] });
    await seed.order(april.id, { tickets: [{ dayId: april.days[0].id, cents: 6000, tier: 'early' }] });
    await seed.order(june.id, { tickets: [{ dayId: june.days[0].id }] });
    const a = await sales(april.id);
    const j = await sales(june.id);
    expect([a.totals.grossCents, a.totals.early.qty, a.totals.day.qty, a.pass?.grossCents, a.pass?.qty]).toEqual([6000, 1, 0, 15000, 1]);
    // El pase es del año: se ve el mismo bloque desde cualquiera de sus eventos, y no suma en ninguno.
    expect([j.totals.grossCents, j.pass?.grossCents]).toEqual([10000, 15000]);
  });

  it('CSB-48 y CSB-49 (cobro real): pagada 30000 y `auto` 18000 ⇒ gross=card=net=30000; la comisión que falta se cuenta y al llegar se va', async () => {
    const orders = h.app.get(CardShowOrdersService);
    const jobs = h.app.get(CardShowOrderJobsService);
    const tokens = h.app.get(CardShowTokensService);
    const fee = jest.spyOn(h.stripe, 'getStripeFeeCents').mockResolvedValue(null);
    const first = isoDay(Date.now() + 100 * DAY_MS);
    const ev = await seed.event({ onlineSalesEnabled: true, announceAt: new Date('2026-01-01T00:00:00Z'), salesOpenAt: new Date('2026-01-01T00:00:00Z') }, [first]);
    const buy = async (expectedTotalCents: number) =>
      (await orders.create({
        kind: 'day', eventId: ev.id, clientKey: randomUUID(), payer: { attendeeIndex: 0 }, phone: '55 0000 0000', email: `${RUN}-${randomUUID()}@csb.local`, consent: true,
        formToken: tokens.issueFormToken('leads', Date.now() - 5000), expectedTotalCents,
        attendees: ['Ana', 'Beto', 'Cira'].map((firstName) => ({ firstName, lastName: 'Ledesma', isMinor: false, dayIds: [ev.days[0].id] })),
      } as unknown as CreateCardShowOrderDto)).order.orderId;
    const charge = async (orderId: string) => {
      const o = await h.prisma.cardShowTicketOrder.findUniqueOrThrow({ where: { id: orderId } });
      const pi = stripe.get(o.stripePaymentIntentId as string);
      pi.status = 'succeeded';
      const object = { id: pi.id, object: 'payment_intent', amount: pi.amount, amount_received: pi.amount, currency: pi.currency, status: pi.status, metadata: pi.metadata };
      expect((await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object } })).status).toBe(200);
    };
    const paid = await buy(30000);
    await charge(paid);
    await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { earlyPriceCents: 6000 } });
    const late = await buy(18000);
    await h.prisma.cardShowEvent.update({ where: { id: ev.id }, data: { entryCapacity: 3 } });
    await h.prisma.cardShowTicketOrder.update({ where: { id: late }, data: { reservedUntil: new Date(Date.now() - 1000) } });
    await charge(late);
    expect(await h.prisma.cardShowRefund.findMany({ where: { orderId: late }, select: { source: true, amountCents: true } })).toEqual([{ source: 'auto', amountCents: 18000 }]);

    expect((await sales(ev.id)).totals).toMatchObject({ grossCents: 30000, cardCents: 30000, netCents: 30000, refundedCents: 0, disputedCents: 0, feeCents: 0, feeMissing: 1, pendingCents: 0, day: { qty: 3, cents: 30000 }, early: { qty: 0, cents: 0 } });
    fee.mockResolvedValue(1234);
    await jobs.reconcile();
    expect((await sales(ev.id)).totals).toMatchObject({ feeCents: 1234, feeMissing: 0, grossCents: 30000, netCents: 30000 });
  });

  it('CSB-67: devuelta entera y después disputada ⇒ se resta UNA vez (topada por compra); 10000 devueltos y 30000 disputados ⇒ 10000 y 20000', async () => {
    const full = await seed.event();
    const part = await seed.event();
    const buy = async (ev: typeof full, refunded: number) => {
      const o = await seed.order(ev.id, {
        tickets: [0, 1, 2].map(() => ({ dayId: ev.days[0].id, cents: 10000, status: 'refunded' as const })),
        refunds: [{ cents: refunded, source: 'manual' }, { cents: 30000, source: 'dispute' }],
        over: { status: 'disputed' },
      });
      // «después»: el orden es `(refundedAt, id)`; la siembra pone la misma hora a todas.
      await h.prisma.cardShowRefund.updateMany({ where: { orderId: o.id, source: 'dispute' }, data: { refundedAt: new Date('2027-02-05T12:00:00Z') } });
    };
    await buy(full, 30000);
    await buy(part, 10000);
    expect((await sales(full.id)).totals).toMatchObject({ grossCents: 30000, refundedCents: 30000, disputedCents: 0, netCents: 0 });
    expect((await sales(part.id)).totals).toMatchObject({ grossCents: 30000, refundedCents: 10000, disputedCents: 20000, netCents: 0 });
  });
});
