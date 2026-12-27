/**
 * card-show-boletos-e4-finanzas.e2e-spec.ts — §CARDSHOW-BOLETOS E4 (anexo `API_CONTRACT_CARDSHOW_E4_FINANZAS.md`): el Card Show
 * en el estado de resultados (`GET /admin/finance/pnl`), contra Postgres real y la app armada. Las filas se escriben tal como
 * las dejan E2a/E2b. Cada caso usa meses de un año propio (2041 en adelante) para afirmar cifras exactas. Datos inventados.
 */
import { randomBytes, randomUUID } from 'crypto';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { E2EHarness } from './helpers/e2e-app';

const RUN = `csbf-${randomBytes(3).toString('hex')}`;

const KEYS = [
  'passCents',
  'ticketsCardCents',
  'ticketsCashCents',
  'tablesCents',
  'sponsorshipsCents',
  'refundsCents',
  'shortfallCents',
  'grossCents',
  'ivaCents',
  'incomeCents',
  'expensesCents',
  'cardFeeCents',
  'cardFeeEstimatedOrders',
  'cardFeeEstimatedCents',
  'resultCents',
] as const;
type Line = Record<(typeof KEYS)[number], number>;
const ZERO = Object.fromEntries(KEYS.map((k) => [k, 0])) as Line;
const FEE_DIALS = { stripe_fee_pct: 0.036, stripe_fee_fixed_cents: 300, iva_pct: 16 };
/** round((round(15000×0.036)+300)×1.16). */
const ESTIMATE_15000 = 974;

describe('§CARDSHOW-BOLETOS E4 — el Card Show en Finanzas', () => {
  let h: E2EHarness;
  let admin: string;
  let seq = 0;
  const eventIds: string[] = [];
  const contactIds: string[] = [];
  let dials: { key: string; valueJson: unknown }[] = [];

  const at = (iso: string) => new Date(iso);
  const setDial = (key: string, value: number) => h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value }, update: { valueJson: value } });

  const mkEvent = async (over: Record<string, unknown> = {}) => {
    const ev = await h.prisma.cardShowEvent.create({
      data: {
        slug: `${RUN}-${++seq}`,
        name: `Evento ${RUN}`,
        shortName: 'CSB',
        venueName: 'Sede de prueba',
        ...over,
        days: { create: [{ date: at('2041-04-17T00:00:00Z'), opensAt: '10:00', closesAt: '20:00' }] },
      },
      include: { days: true },
    });
    eventIds.push(ev.id);
    return ev;
  };
  type Ev = Awaited<ReturnType<typeof mkEvent>>;

  type Refund = { cents: number; at: string; source?: 'cancel' | 'manual' | 'dispute' | 'auto'; reversedAt?: string };
  const addRefund = (orderId: string, r: Refund) =>
    h.prisma.cardShowRefund.create({
      data: { orderId, amountCents: r.cents, source: r.source ?? 'manual', stripeRefundId: `${RUN}-r-${++seq}`, refundedAt: at(r.at), reversedAt: r.reversedAt ? at(r.reversedAt) : null },
    });
  /** Una compra: sin `over`, boleto en línea con tarjeta, cobrado, IVA congelado a 16 % y sin comisión que estimar. */
  const mkOrder = async (ev: Ev, o: { total: number; paidAt: string | null; refunds?: Refund[]; over?: Record<string, unknown> }) => {
    const n = ++seq;
    const row = await h.prisma.cardShowTicketOrder.create({
      data: {
        number: `CS-${RUN}-${String(n).padStart(4, '0')}`,
        eventId: ev.id,
        kind: 'day',
        buyerFirstName: 'Quien',
        buyerLastName: 'Paga',
        buyerPhone: '5500000000',
        buyerEmail: `${RUN}-${n}@csb.local`,
        mailboxHmac: `${RUN}-mb-${n}`,
        totalCents: o.total,
        status: o.paidAt ? 'paid' : 'expired',
        paymentMethod: 'card',
        paidAt: o.paidAt ? at(o.paidAt) : null,
        ivaCents: o.paidAt ? o.total - Math.round(o.total / 1.16) : null,
        stripeFeeCents: 0,
        stripePaymentIntentId: `pi_${RUN}_${n}`,
        consentAt: at('2041-01-01T00:00:00Z'),
        privacyVersion: 'x',
        clientKey: `${RUN}-k-${n}`,
        accessTokenHash: `${RUN}-t-${n}`,
        ...(o.over ?? {}),
      },
    });
    for (const r of o.refunds ?? []) await addRefund(row.id, r);
    return row;
  };
  const mkContact = async () => {
    const c = await h.prisma.cardShowContact.create({ data: { firstName: 'Marca', lastName: 'Inventada', nameNorm: `${RUN} marca ${++seq}`, email: `${RUN}-c${seq}@csb.local` } });
    contactIds.push(c.id);
    return c;
  };
  const mkTable = (ev: Ev, priceCents: number, paidAt: string | null) =>
    h.prisma.cardShowTable.create({ data: { eventId: ev.id, number: ++seq, priceCents, paidAt: paidAt ? at(paidAt) : null } });
  const mkSponsor = async (ev: Ev, amountCents: number, paidAt: string | null) =>
    h.prisma.cardShowSponsorship.create({ data: { eventId: ev.id, contactId: (await mkContact()).id, amountCents, paidAt: paidAt ? at(paidAt) : null } });
  const mkExpense = (ev: Ev, paidCents: number | null, paidAt: string | null) =>
    h.prisma.cardShowExpense.create({ data: { eventId: ev.id, category: 'venue' as never, detail: 'Renta', plannedCents: 99999, paidCents, paidAt: paidAt ? at(paidAt) : null } });
  const mkCut = (ev: Ev, expectedCents: number, countedCents: number, closedAt: string) =>
    h.prisma.cardShowCashCut.create({ data: { eventId: ev.id, dayId: ev.days[0].id, seq: ++seq, expectedCents, countedCents, closedByName: 'Caja', closedAt: at(closedAt) } });

  const pnl = async (from: string, to: string) => {
    const res = await h.api('GET', `/admin/finance/pnl?from=${from}&to=${to}`, { token: admin });
    expect(res.status).toBe(200);
    return res.body as { profitCents: number; cardShow: Line; withCardShow: { contributionCents: number } };
  };
  const line = async (from: string, to: string) => (await pnl(from, to)).cardShow;

  /** §1: las cuatro identidades, al centavo, y todo entero. */
  const identities = (r: Awaited<ReturnType<typeof pnl>>) => {
    const c = r.cardShow;
    expect(Object.keys(c)).toEqual([...KEYS]);
    expect(Object.values(c).every(Number.isInteger)).toBe(true);
    expect(c.grossCents).toBe(c.passCents + c.ticketsCardCents + c.ticketsCashCents + c.tablesCents + c.sponsorshipsCents - c.refundsCents - c.shortfallCents);
    expect(c.incomeCents).toBe(c.grossCents - c.ivaCents);
    expect(c.resultCents).toBe(c.incomeCents - c.expensesCents - c.cardFeeCents);
    expect(r.withCardShow).toEqual({ contributionCents: r.profitCents + c.resultCents });
  };

  const wipe = async () => {
    const p = h.prisma;
    const where = { eventId: { in: eventIds } };
    await p.cardShowRefund.deleteMany({ where: { order: where } });
    await p.cardShowTicketOrder.deleteMany({ where });
    await p.cardShowTable.deleteMany({ where });
    await p.cardShowSponsorship.deleteMany({ where });
    await p.cardShowExpense.deleteMany({ where });
    await p.cardShowCashCut.deleteMany({ where });
    await p.cardShowEvent.deleteMany({ where: { id: { in: eventIds } } });
    await p.cardShowContact.deleteMany({ where: { id: { in: contactIds } } });
    eventIds.length = 0;
    contactIds.length = 0;
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    dials = await h.prisma.configSetting.findMany({ where: { key: { in: Object.keys(FEE_DIALS) } }, select: { key: true, valueJson: true } });
    for (const [k, v] of Object.entries(FEE_DIALS)) await setDial(k, v);
  }, 180_000);
  afterEach(async () => wipe());
  afterAll(async () => {
    if (!h) return;
    for (const key of Object.keys(FEE_DIALS)) {
      const before = dials.find((d) => d.key === key);
      if (before) await h.prisma.configSetting.update({ where: { key }, data: { valueJson: before.valueJson as never } });
      else await h.prisma.configSetting.deleteMany({ where: { key } });
    }
    await h.close();
  });

  it('CSB-55: sin datos, las 15 claves en 0 y `contributionCents = profitCents`; con todas las fuentes, las 4 identidades', async () => {
    const empty = await pnl('2040-01-01', '2040-01-31');
    expect(empty.cardShow).toEqual(ZERO);
    expect(empty.withCardShow).toEqual({ contributionCents: empty.profitCents });

    const ev = await mkEvent();
    const may = '2041-05-10T18:00:00Z';
    await mkOrder(ev, { total: 15000, paidAt: may, over: { kind: 'pass', stripeFeeCents: 700 } });
    await mkOrder(ev, { total: 12000, paidAt: may, over: { stripeFeeCents: 600 }, refunds: [{ cents: 6000, at: may }] });
    await mkOrder(ev, { total: 10000, paidAt: may, over: { paymentMethod: 'cash', stripeFeeCents: null, stripePaymentIntentId: null } });
    await mkTable(ev, 116000, may);
    await mkSponsor(ev, 58000, may);
    await mkExpense(ev, 30000, may);
    await mkCut(ev, 10000, 9500, may);
    await mkCut(ev, 100, 400, may); // sobrante: no suma ni resta
    const r = await pnl('2041-05-01', '2041-05-31');
    identities(r);
    // IVA: 2069 + 1655 + 1379 − 828 (devuelto) + 16000 + 8000.
    expect(r.cardShow).toEqual({
      passCents: 15000,
      ticketsCardCents: 12000,
      ticketsCashCents: 10000,
      tablesCents: 116000,
      sponsorshipsCents: 58000,
      refundsCents: 6000,
      shortfallCents: 500,
      grossCents: 204500,
      ivaCents: 28275,
      incomeCents: 176225,
      expensesCents: 30000,
      cardFeeCents: 1300,
      cardFeeEstimatedOrders: 0,
      cardFeeEstimatedCents: 0,
      resultCents: 144925,
    });
  });

  it('CSB-57: la fecha de cada peso son días de México; 05:59:59Z es el mes anterior y 06:00Z el siguiente; Σ meses = rango', async () => {
    const ev = await mkEvent();
    const last = '2043-02-01T05:59:59Z'; // 31-ene 23:59:59 en México
    const first = '2043-02-01T06:00:00Z'; // 1-feb 00:00
    for (const [i, t] of [last, first].entries()) {
      const k = i + 1;
      await mkOrder(ev, { total: 15000 * k, paidAt: t, over: { kind: 'pass', stripeFeeCents: 100 * k } });
      await mkOrder(ev, { total: 10000 * k, paidAt: t, over: { stripeFeeCents: null } });
      await mkOrder(ev, { total: 7000 * k, paidAt: t, over: { paymentMethod: 'cash', stripePaymentIntentId: null }, refunds: [{ cents: 3000 * k, at: t }] });
      await mkOrder(ev, { total: 8000, paidAt: null, over: { stripeFeeCents: 40 * k }, refunds: [{ cents: 8000, at: t, source: 'auto' }] });
      await mkTable(ev, 11600 * k, t);
      await mkSponsor(ev, 23200 * k, t);
      await mkExpense(ev, 900 * k, t);
      await mkCut(ev, 1000 * k, 0, t);
    }
    const jan = await line('2043-01-01', '2043-01-31');
    const feb = await line('2043-02-01', '2043-02-28');
    const both = await line('2043-01-01', '2043-02-28');
    expect([jan.passCents, jan.ticketsCardCents, jan.ticketsCashCents, jan.refundsCents, jan.tablesCents, jan.sponsorshipsCents, jan.expensesCents, jan.shortfallCents]).toEqual([15000, 10000, 7000, 3000, 11600, 23200, 900, 1000]);
    expect([feb.passCents, feb.ticketsCardCents, feb.ticketsCashCents, feb.refundsCents, feb.tablesCents, feb.sponsorshipsCents, feb.expensesCents, feb.shortfallCents]).toEqual([30000, 20000, 14000, 6000, 23200, 46400, 1800, 2000]);
    // Comisión: la del pase + la estimada del boleto de 10000 (766) / 20000 (1183) + la del pago no honrado.
    expect([jan.cardFeeCents, jan.cardFeeEstimatedOrders, jan.cardFeeEstimatedCents]).toEqual([906, 1, 766]);
    expect([feb.cardFeeCents, feb.cardFeeEstimatedOrders, feb.cardFeeEstimatedCents]).toEqual([1463, 1, 1183]);
    for (const k of KEYS) expect([k, jan[k] + feb[k]]).toEqual([k, both[k]]);
    // ISO: `gte`/`lte` tal cual.
    const iso = await h.api('GET', `/admin/finance/pnl?from=${last}&to=${last}`, { token: admin });
    expect(iso.body.cardShow.passCents).toBe(15000);
  });

  it('CSB-58: pase pagado en enero y 5000 devueltos en abril: enero no cambia; abril sale negativo', async () => {
    const ev = await mkEvent();
    await mkOrder(ev, { total: 15000, paidAt: '2044-01-10T18:00:00Z', over: { kind: 'pass' }, refunds: [{ cents: 5000, at: '2044-04-10T18:00:00Z' }] });
    expect(await line('2044-01-01', '2044-01-31')).toEqual({ ...ZERO, passCents: 15000, grossCents: 15000, ivaCents: 2069, incomeCents: 12931, resultCents: 12931 });
    const apr = await pnl('2044-04-01', '2044-04-30');
    identities(apr);
    expect(apr.cardShow).toEqual({ ...ZERO, refundsCents: 5000, grossCents: -5000, ivaCents: -690, incomeCents: -4310, resultCents: -4310 });
  });

  it('CSB-59: tres devoluciones de 5000 ⇒ IVA 690+689+690; la disputa tras devolver todo no resta más; una fila revertida deja de restar', async () => {
    const ev = await mkEvent();
    const o = await mkOrder(ev, {
      total: 15000,
      paidAt: '2045-01-10T18:00:00Z',
      over: { kind: 'pass' },
      refunds: [
        { cents: 5000, at: '2045-02-10T18:00:00Z' },
        { cents: 5000, at: '2045-03-10T18:00:00Z' },
        { cents: 5000, at: '2045-04-10T18:00:00Z' },
        { cents: 15000, at: '2045-05-10T18:00:00Z', source: 'dispute' },
      ],
    });
    const months = ['2045-02', '2045-03', '2045-04', '2045-05'];
    const read = () => Promise.all(months.map(async (m) => line(`${m}-01`, `${m}-28`)));
    expect((await read()).map((l) => [l.refundsCents, l.ivaCents])).toEqual([[5000, -690], [5000, -689], [5000, -690], [0, 0]]);
    // Reembolso fallido en marzo: deja de restar en marzo y el hueco lo ocupa lo que viene después (la disputa).
    await h.prisma.cardShowRefund.updateMany({ where: { orderId: o.id, refundedAt: new Date('2045-03-10T18:00:00Z') }, data: { reversedAt: new Date('2045-06-01T00:00:00Z') } });
    expect((await read()).map((l) => [l.refundsCents, l.ivaCents])).toEqual([[5000, -690], [0, 0], [5000, -689], [5000, -690]]);
    // Disputa ganada: deja de restar.
    await h.prisma.cardShowRefund.updateMany({ where: { orderId: o.id, source: 'dispute' }, data: { reversedAt: new Date('2045-07-01T00:00:00Z') } });
    expect((await read()).map((l) => l.refundsCents)).toEqual([5000, 0, 5000, 0]);
  });

  it('CSB-60: tarjeta cobrada sin comisión ⇒ estimada y declarada; al llegar, la real; efectivo, 0', async () => {
    const ev = await mkEvent();
    const o = await mkOrder(ev, { total: 15000, paidAt: '2046-03-10T18:00:00Z', over: { stripeFeeCents: null } });
    await mkOrder(ev, { total: 15000, paidAt: '2046-03-10T18:00:00Z', over: { paymentMethod: 'cash', stripeFeeCents: null, stripePaymentIntentId: null } });
    const before = await line('2046-03-01', '2046-03-31');
    expect([before.cardFeeCents, before.cardFeeEstimatedOrders, before.cardFeeEstimatedCents]).toEqual([ESTIMATE_15000, 1, ESTIMATE_15000]);
    await h.prisma.cardShowTicketOrder.update({ where: { id: o.id }, data: { stripeFeeCents: 611 } });
    const after = await line('2046-03-01', '2046-03-31');
    expect([after.cardFeeCents, after.cardFeeEstimatedOrders, after.cardFeeEstimatedCents]).toEqual([611, 0, 0]);
  });

  it('CSB-61: pago no honrado: ni ingreso, ni IVA, ni devolución (tampoco su disputa); solo su comisión, en el mes del reembolso', async () => {
    const ev = await mkEvent();
    await mkOrder(ev, {
      total: 15000,
      paidAt: null,
      over: { stripeFeeCents: 500 },
      refunds: [
        { cents: 15000, at: '2047-02-10T18:00:00Z', source: 'auto' },
        { cents: 15000, at: '2047-03-10T18:00:00Z', source: 'dispute' },
      ],
    });
    await mkOrder(ev, { total: 15000, paidAt: null, over: { stripeFeeCents: null }, refunds: [{ cents: 15000, at: '2047-04-10T18:00:00Z', source: 'auto' }] });
    // Vencida sin cobro: nada.
    await mkOrder(ev, { total: 15000, paidAt: null });
    expect(await line('2047-02-01', '2047-02-28')).toEqual({ ...ZERO, cardFeeCents: 500, resultCents: -500 });
    expect(await line('2047-03-01', '2047-03-31')).toEqual(ZERO);
    expect(await line('2047-04-01', '2047-04-30')).toEqual({ ...ZERO, cardFeeCents: ESTIMATE_15000, cardFeeEstimatedOrders: 1, cardFeeEstimatedCents: ESTIMATE_15000, resultCents: -ESTIMATE_15000 });
  });

  it('CSB-62: mesa y patrocinio pagados (IVA 16 fijo, no el dial) y gasto pagado; lo planeado, desmarcado y legado no', async () => {
    const ev = await mkEvent();
    const legacy = await mkEvent({ isLegacy: true });
    const jan = '2048-02-01T04:00:00Z'; // 31-ene 22:00 en México
    await mkTable(ev, 116000, jan);
    const unmarked = await mkTable(ev, 50000, jan);
    await h.prisma.cardShowTable.update({ where: { id: unmarked.id }, data: { paidAt: null } });
    await mkSponsor(ev, 58000, jan);
    await mkSponsor(ev, 70000, null);
    await mkExpense(ev, 30000, jan);
    await mkExpense(ev, null, null);
    await mkOrder(legacy, { total: 15000, paidAt: jan, refunds: [{ cents: 5000, at: jan }] });
    await mkTable(legacy, 116000, jan);
    await mkSponsor(legacy, 58000, jan);
    await mkExpense(legacy, 30000, jan);
    await mkCut(legacy, 1000, 0, jan);
    const expected = { ...ZERO, tablesCents: 116000, sponsorshipsCents: 58000, grossCents: 174000, ivaCents: 24000, incomeCents: 150000, expensesCents: 30000, resultCents: 120000 };
    expect(await line('2048-01-01', '2048-01-31')).toEqual(expected);
    expect(await line('2048-02-01', '2048-02-29')).toEqual(ZERO);
    try {
      await setDial('iva_pct', 8);
      expect(await line('2048-01-01', '2048-01-31')).toEqual(expected);
    } finally {
      await setDial('iva_pct', 16);
    }
  });

  it('CSB-67 (mitad de Finanzas): devuelta entera y después disputada ⇒ `refundsCents` = 30000, como «Ventas»', async () => {
    const ev = await mkEvent();
    await mkOrder(ev, {
      total: 30000,
      paidAt: '2049-01-10T18:00:00Z',
      refunds: [
        { cents: 30000, at: '2049-01-11T18:00:00Z' },
        { cents: 30000, at: '2049-01-12T18:00:00Z', source: 'dispute' },
      ],
    });
    expect((await line('2049-01-01', '2049-01-31')).refundsCents).toBe(30000);
    const sales = await h.api('GET', `/admin/card-show/events/${ev.id}/sales`, { token: admin });
    expect(sales.body.totals).toMatchObject({ refundedCents: 30000, disputedCents: 0, netCents: 0 });
  });

  type Iva = { ivaCollectedCents: number; ivaRefundedCents: number; ivaNetCents: number; cardShow: { ivaCollectedCents: number; ivaRefundedCents: number; ivaNetCents: number }; byOrder: { orderId: string }[] };
  const iva = async (from: string, to: string) => (await h.api('GET', `/admin/finance/iva?from=${from}&to=${to}`, { token: admin })).body as Iva;
  const csv = async (from: string, to: string) => (await h.api('GET', `/admin/finance/export.csv?report=iva&from=${from}&to=${to}`, { token: admin })).text;

  it('CSB-63: `/finance/iva` es del negocio entero con su desglose `cardShow`; `statement.iva` igual; la descarga gana sus renglones y suman', async () => {
    const [from, to] = ['2050-03-01', '2050-03-31'];
    const march = '2050-03-10T18:00:00Z';
    // Tienda: un pedido liquidado con 1600 de IVA.
    const storeId = randomUUID();
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email }, select: { id: true } });
    await h.prisma.order.create({
      data: { id: storeId, userId: user.id, orderNumber: `${RUN}-tienda`, status: 'settled', settledAt: at(march), createdAt: at(march), priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', fulfillmentMode: 'vault', subtotalCents: 11600, shippingFeeCents: 0, ivaCents: 1600, processingFeeCents: 0, totalCents: 11600, ivaRatePct: 16 },
    });
    try {
      const before = await iva(from, to);
      expect(before).toMatchObject({ ivaCollectedCents: 1600, ivaRefundedCents: 0, ivaNetCents: 1600, cardShow: { ivaCollectedCents: 0, ivaRefundedCents: 0, ivaNetCents: 0 } });
      const storeCsv = `orderId,ivaCents,status\n${storeId},1600,settled\n`;
      expect(await csv(from, to)).toBe(storeCsv);

      const ev = await mkEvent();
      const pass = await mkOrder(ev, { total: 15000, paidAt: march, over: { kind: 'pass' }, refunds: [{ cents: 5000, at: '2050-03-12T18:00:00Z' }] });
      // Sin IVA congelado: se deriva a 16 %.
      const bare = await mkOrder(ev, { total: 11600, paidAt: march, over: { ivaCents: null } });
      const table = await mkTable(ev, 116000, march);
      const sponsor = await mkSponsor(ev, 58000, march);
      await mkExpense(ev, 30000, march);

      const after = await iva(from, to);
      expect(Object.keys(after)).toEqual(['ivaCollectedCents', 'ivaRefundedCents', 'ivaNetCents', 'cardShow', 'byOrder']);
      expect(after.cardShow).toEqual({ ivaCollectedCents: 2069 + 1600 + 16000 + 8000, ivaRefundedCents: 690, ivaNetCents: 26979 });
      expect([after.ivaCollectedCents, after.ivaRefundedCents, after.ivaNetCents]).toEqual([1600 + 27669, 690, 1600 + 26979]);
      expect(after.byOrder.map((o) => o.orderId)).toEqual([storeId]);

      const p = (await h.api('GET', `/admin/finance/pnl?from=${from}&to=${to}`, { token: admin })).body;
      expect(p.statement.iva).toEqual({ ivaCollectedCents: after.ivaCollectedCents, ivaRefundedCents: after.ivaRefundedCents, ivaNetCents: after.ivaNetCents });
      expect(p.cardShow.ivaCents).toBe(after.cardShow.ivaNetCents);
      const memo = (await h.api('GET', `/admin/reports/finance/pnl?from=${from}&to=${to}`, { token: admin })).body.memo.iva;
      expect(memo).toEqual({ collectedCents: after.ivaCollectedCents, refundedCents: after.ivaRefundedCents, netCents: after.ivaNetCents });
      // `previous` hereda el total del negocio en su `statement.iva`.
      const april = (await h.api('GET', '/admin/finance/pnl?from=2050-04-01&to=2050-04-30&kind=month', { token: admin })).body;
      expect(april.previous.statement.iva).toEqual(p.statement.iva);
      expect(april.previous).not.toHaveProperty('cardShow');
      expect(april.previous).not.toHaveProperty('withCardShow');

      const rows = (await csv(from, to)).split('\n');
      expect(rows.slice(0, 2)).toEqual(['orderId,ivaCents,status', `${storeId},1600,settled`]);
      expect(rows.slice(2)).toEqual([
        `${pass.number},2069,card_show`,
        `${pass.number},-690,card_show_refund`,
        `${bare.number},1600,card_show`,
        `mesa:${ev.slug}:${table.number},16000,card_show_table`,
        `patrocinio:${sponsor.id},8000,card_show_sponsorship`,
        '',
      ]);
      expect(rows.slice(2, -1).reduce((s, r) => s + Number(r.split(',')[1]), 0)).toBe(after.cardShow.ivaNetCents);

      // Solo Card Show en el periodo: sin renglón en blanco en medio.
      await h.prisma.order.delete({ where: { id: storeId } });
      expect((await csv(from, to)).split('\n').slice(0, 2)).toEqual(['orderId,ivaCents,status', `${pass.number},2069,card_show`]);
    } finally {
      await h.prisma.order.deleteMany({ where: { id: storeId } });
    }
  });

  /** Un pedido de la tienda con utilidad: sin él, «lo que no cambia» compararía ceros. */
  const mkStoreOrder = async (id: string, iso: string) => {
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email }, select: { id: true } });
    await h.prisma.order.create({
      data: { id, userId: user.id, orderNumber: `${RUN}-${id.slice(0, 8)}`, status: 'settled', settledAt: at(iso), createdAt: at(iso), priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', fulfillmentMode: 'vault', subtotalCents: 11600, shippingFeeCents: 0, ivaCents: 1600, processingFeeCents: 0, totalCents: 11600, ivaRatePct: 16 },
    });
  };
  /** Todas las fuentes del Card Show en un mismo día. */
  const everySource = async (iso: string) => {
    const ev = await mkEvent();
    await mkOrder(ev, { total: 15000, paidAt: iso, over: { kind: 'pass', stripeFeeCents: null }, refunds: [{ cents: 5000, at: iso }] });
    await mkOrder(ev, { total: 12000, paidAt: iso, over: { stripeFeeCents: 600 } });
    await mkTable(ev, 116000, iso);
    await mkSponsor(ev, 58000, iso);
    await mkExpense(ev, 30000, iso);
    await mkCut(ev, 1000, 0, iso);
  };
  const get = async (path: string, token = admin) => {
    const res = await h.api('GET', path, { token });
    expect([path, res.status, res.status === 200 ? '' : res.text]).toEqual([path, 200, '']);
    return res;
  };

  it('CSB-56: con y sin Card Show, lo que §4 marca «igual» es idéntico', async () => {
    const q = 'from=2023-03-01&to=2023-03-31';
    const ids = [randomUUID(), randomUUID()];
    await mkStoreOrder(ids[0], '2023-03-10T18:00:00Z');
    await mkStoreOrder(ids[1], '2023-02-10T18:00:00Z');
    try {
      const same = async () => {
        const { statement, previous, cardShow: _line, withCardShow: _sum, ...flat } = (await get(`/admin/finance/pnl?${q}&kind=month`)).body;
        const { iva: _a, ...statementSinIva } = statement;
        const { statement: prevStatement, ...prevFlat } = previous;
        const { iva: _b, ...prevSinIva } = prevStatement;
        const { memo, ...lines } = (await get(`/admin/reports/finance/pnl?${q}&kind=month`)).body;
        const { iva: _c, ...memoSinIva } = memo;
        return {
          pnl: { ...flat, statement: statementSinIva, previous: { ...prevFlat, statement: prevSinIva } },
          csv: (await get(`/admin/finance/export.csv?report=pnl&${q}`)).text,
          dashboard: (await get(`/admin/dashboard?${q}`)).body,
          lines: { ...lines, memo: memoSinIva },
          series: (await get('/admin/reports/finance/pnl/series?from=2023-02-01&to=2023-03-31&groupBy=week')).body,
          sales: (await get(`/admin/reports/sales?${q}`)).body,
        };
      };
      const before = await same();
      expect(before.pnl.profitCents).not.toBe(0);
      expect((await pnl('2023-03-01', '2023-03-31')).cardShow).toEqual(ZERO);
      await everySource('2023-03-15T18:00:00Z');
      await everySource('2023-02-15T18:00:00Z');
      // Que de verdad haya datos al comparar.
      expect((await pnl('2023-03-01', '2023-03-31')).cardShow.resultCents).not.toBe(0);
      expect(await same()).toEqual(before);
    } finally {
      await h.prisma.order.deleteMany({ where: { id: { in: ids } } });
    }
  });

  it('CSB-64: el conector (REST y MCP) da lo mismo que el panel; `cardShow` solo números; operador 403', async () => {
    const q = 'from=2052-03-01&to=2052-03-31';
    await everySource('2052-03-15T18:00:00Z');
    await h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    const issued = await h.api('POST', '/admin/lectura/tokens', { token: admin, json: { label: 'e2e card show e4' } });
    expect(issued.status).toBe(201);
    try {
      const ip = { 'x-forwarded-for': '198.51.100.231' };
      const panel = (await get(`/admin/finance/pnl?${q}`)).body;
      expect(panel.cardShow.resultCents).not.toBe(0);
      const rest = await h.api('GET', `/lectura/finanzas?${q}`, { token: issued.body.token, headers: ip });
      expect(rest.status).toBe(200);
      expect(rest.body.pnl).toEqual(panel);
      const mcp = await h.api('POST', '/lectura/mcp', { token: issued.body.token, headers: ip, json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'finanzas', arguments: { from: '2052-03-01', to: '2052-03-31' } } } });
      expect(JSON.parse(mcp.body.result.content[0].text)).toEqual(rest.body);
      for (const body of [rest.body.pnl, JSON.parse(mcp.body.result.content[0].text).pnl]) {
        expect(Object.keys(body.cardShow)).toEqual([...KEYS]);
        expect(Object.values(body.cardShow).every(Number.isInteger)).toBe(true);
        expect(Object.keys(body.withCardShow)).toEqual(['contributionCents']);
        expect(Number.isInteger(body.withCardShow.contributionCents)).toBe(true);
      }
      const tools = await h.api('POST', '/lectura/mcp', { token: issued.body.token, headers: ip, json: { jsonrpc: '2.0', id: 2, method: 'tools/list' } });
      const finanzas = (tools.body.result.tools as { name: string; description: string }[]).find((t) => t.name === 'finanzas')!;
      expect(finanzas.description).toContain(
        'El Card Show va aparte en `cardShow` (sin IVA) y no está dentro de ventas ni de utilidad; `withCardShow` es tienda más Card Show. El IVA informativo sí lo incluye.',
      );
    } finally {
      await h.prisma.marketingApiToken.updateMany({ where: { id: issued.body.id }, data: { revokedAt: new Date() } });
    }
    const operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    for (const path of [`/admin/finance/pnl?${q}`, `/admin/finance/iva?${q}`, `/admin/finance/export.csv?report=iva&${q}`]) {
      expect([path, (await h.api('GET', path, { token: operator })).status]).toEqual([path, 403]);
    }
  });
});
