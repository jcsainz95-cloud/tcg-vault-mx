/**
 * §CREDITO-TIENDA §14 (criterios 31-36) — «Qué ve marketing», contra Postgres real y por HTTP: la venta vale lo mismo con
 * tarjeta, mixto o 100 % crédito. Reloj FIJO (miércoles 2037-05-20 CDMX); nadie más siembra en 2037-05. GA4 es un doble.
 * Mutaciones que deben ponerlo rojo: a6 exigiendo PaymentIntent; a6 contando cualquier pedido con crédito; quitar
 * `amountBasis`; quitar la nota de monto; sumar en a3 solo la parte en efectivo; quitar de `SALE_VALUE_TABLES` una tabla con MX$ de ventas.
 */
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MeasurementService } from '../../src/modules/measurement/measurement.service';
import { Ga4ReportSpec, MarketingExternalSources } from '../../src/modules/marketing/marketing-external-sources';
import { FUNNEL_EVENTS, GA4_SPECS } from '../../src/modules/marketing/marketing-ga4';
import { MARKETING_SCREENS } from '../../src/modules/marketing/marketing-period';
import { PrismaService } from '../../src/prisma/prisma.service';

jest.setTimeout(90_000);

const RUN = randomBytes(3).toString('hex');
const NOW = new Date('2037-05-20T18:00:00.000Z');
const WEEK = 'weekStart=2037-05-11';
const mx = (day: string) => new Date(`${day}T18:00:00.000Z`);
const NOTE = 'Los MX$ de ventas son el valor de lo vendido, se pague como se pague (también con crédito en tienda); no son el dinero cobrado.';

type Row = Record<string, unknown>;
type Table = { id: string; columns: { labelEs: string; kind: string }[]; rows: Row[]; measured: boolean; notes?: string[] };
/** Tablas con MX$ que NO son de ventas: a3 es lo ofertado y pagado a quien vende (§14.4, con su propia nota). */
const NOT_SALES = ['a3'];
/** Columna `money`, o MX$/MXN en una cabecera o en una celda de texto (r1 nombra sus MX$ en la fila). */
const hasMoney = (t: Table) =>
  t.columns.some((c) => c.kind === 'money' || /MX\$|MXN/.test(c.labelEs)) || t.rows.some((r) => Object.values(r).some((v) => typeof v === 'string' && /MX\$|MXN/.test(v)));

interface Pay {
  cents: number;
  credit?: number;
  pi?: boolean;
  status?: 'settled' | 'pending' | 'failed';
}
const CARD = (cents: number): Pay => ({ cents, pi: true });
const MIXED = (cents: number, credit: number): Pay => ({ cents, credit, pi: true });
const CREDIT = (cents: number): Pay => ({ cents, credit: cents });

describe('E2E — §CREDITO-TIENDA §14 qué ve marketing', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let token: string;
  let tokenId: string;
  const orderIds: string[] = [];
  const requestIds: string[] = [];
  let n = 0;
  /** El doble de GA4 va vacío salvo donde se pide un evento de cada paso del embudo (criterio 32). */
  let ga4Events = false;
  const ga4Rows = (spec: Ga4ReportSpec) => {
    if (!ga4Events) return [];
    if (spec === GA4_SPECS.events) return FUNNEL_EVENTS.map((e) => ({ dimensions: [e], metrics: [1] }));
    if (spec === GA4_SPECS.funnelSessions) return [{ dimensions: [], metrics: [1, 1] }];
    return [];
  };

  const order = async (day: string, p: Pay) => {
    const tag = `${RUN}-${++n}`;
    const status = p.status ?? 'settled';
    const o = await h.prisma.order.create({
      data: {
        guestEmail: `cred.${tag}@example.com`,
        orderNumber: `CR-${tag}`,
        fulfillmentMode: 'direct_ship',
        shippingAddressSnapshot: { line1: 'x', city: 'x', state: 'Jalisco', postalCode: '01000', country: 'MX', phone: '5500000000', recipientName: 'x' },
        status,
        createdAt: mx(day),
        settledAt: status === 'settled' ? mx(day) : null,
        stripePaymentIntentId: p.pi ? `pi_cred_${tag}` : null,
        creditAppliedCents: p.credit ?? 0,
        measurementConsentAnalytics: true,
        firstUtmSource: 'instagram',
        firstUtmMedium: 'paid',
        firstUtmContent: 'anuncio-credito',
        subtotalCents: p.cents,
        processingFeeCents: 0,
        ivaCents: 0,
        totalCents: p.cents,
        priceConvention: 'IVA_INCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
      },
    });
    orderIds.push(o.id);
    return o.id;
  };
  const drop = async () => h.prisma.order.deleteMany({ where: { id: { in: orderIds.splice(0) } } });

  const get = async (path: string, t: string) => {
    const r = await h.api('GET', `/admin/marketing/${path}`, { token: t });
    expect(r.status).toBe(200);
    return r.body;
  };
  const byId = (body: { tables: Table[] }): Record<string, Table> => Object.fromEntries(body.tables.map((t) => [t.id, t]));
  /** Las tres lecturas por día de un analista. */
  const dayViews = async (day: string) => ({
    a: await get(`aggregates?pantalla=a&day=${day}`, token),
    f: await get(`aggregates?pantalla=f&day=${day}`, token),
    paid: await get(`paid-orders?day=${day}`, token),
  });
  const a6 = (a: { tables: Table[] }) => byId(a).a6.rows.map((r) => r.n);

  beforeAll(async () => {
    jest.useFakeTimers({
      now: NOW,
      advanceTimers: true,
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const external = {
      ga4Configured: () => true,
      searchConsoleConfigured: () => false,
      ga4Report: async (spec: Ga4ReportSpec) => ({ ok: true, rows: ga4Rows(spec) }),
      searchConsoleTotals: async () => ({ ok: false }),
    };
    h = await E2EHarness.create((b) =>
      b
        .overrideProvider(MeasurementService)
        .useFactory({
          factory: (prisma: PrismaService, config: ConfigService) =>
            new MeasurementService(prisma, { get: (k: string) => (k === 'MEASUREMENT_MODE' ? 'on' : config.get<string>(k)) } as ConfigService),
          inject: [PrismaService, ConfigService],
        })
        .overrideProvider(MarketingExternalSources)
        .useValue(external),
    );
    adminJwt = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const r = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: `e2e credit ${RUN}` } });
    expect(r.status).toBe(201);
    token = r.body.token;
    tokenId = r.body.id;
  }, 180_000);

  afterAll(async () => {
    jest.useRealTimers();
    if (!h) return;
    await drop();
    await h.prisma.sellRequest.deleteMany({ where: { id: { in: requestIds } } });
    await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId } });
    await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: tokenId } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: tokenId } });
    await h.close();
  });

  afterEach(async () => {
    ga4Events = false;
    await drop();
  });

  it('criterio 31: tarjeta 1000, mixto 2000 y 100 % crédito 3000 del mismo anuncio ⇒ a1 3 / 60 MXN, a6 3 y 3, paid-orders 3 / 6000', async () => {
    for (const p of [CARD(1000), MIXED(2000, 500), CREDIT(3000)]) await order('2037-05-12', p);
    const a = await get(`aggregates?pantalla=a&${WEEK}`, token);
    expect(byId(a).a1.rows[0]).toMatchObject({ pedidos: 3, mxn: 60 });
    expect(byId(a).a6.rows).toEqual([
      { paso: 'Pagos iniciados', n: 3, pct: null },
      { paso: 'De esos, pagados', n: 3, pct: 100 },
    ]);
    const paid = await get(`paid-orders?${WEEK}`, token);
    expect(paid.rows).toEqual([{ utmContent: 'anuncio-credito', paidOrders: 3, collectedCents: 6000 }]);
    expect(paid.totals).toEqual({ paidOrders: 3, collectedCents: 6000 });
    expect(paid.amountBasis).toBe('sale_value');
  });

  it.each([
    ['GA4 vacío', false],
    ['GA4 con un evento de cada paso', true],
  ])('criterio 32 (%s): día con un solo pedido ⇒ las tres respuestas son idénticas con tarjeta, mixto o 100 % crédito (a1 = a6)', async (_n, events) => {
    ga4Events = events;
    const views = [];
    for (const p of [CARD(5900), MIXED(5900, 500), CREDIT(5900)]) {
      await order('2037-05-14', p);
      views.push(await dayViews('2037-05-14'));
      await drop();
    }
    const [card, mixed, credit] = views;
    for (const v of views) {
      expect(byId(v.a).a1.rows[0]).toMatchObject({ pedidos: 1, mxn: 59 });
      expect(a6(v.a)).toEqual([1, 1]);
      if (events) {
        expect(byId(v.a).a5.rows.map((r) => [r.paso, r.n])).toEqual(['Sesiones', ...FUNNEL_EVENTS, 'Compras (BD)'].map((paso) => [paso, 1]));
      }
    }
    expect(mixed).toEqual(card);
    expect(credit).toEqual(card);
  });

  it.each([
    ['100 % crédito sin liquidar', { cents: 5900, credit: 5900, status: 'pending' }, [1, 0]],
    ['100 % crédito fallido', { cents: 5900, credit: 5900, status: 'failed' }, [1, 0]],
    ['sin PaymentIntent y crédito 0', { cents: 5900, status: 'failed' }, [0, 0]],
    ['sin PaymentIntent y crédito menor que el total', { cents: 5900, credit: 5899, status: 'failed' }, [0, 0]],
  ] as [string, Pay, number[]][])('criterio 33: %s', async (_n, p, expected) => {
    await order('2037-05-15', p);
    expect(a6(await get('aggregates?pantalla=a&day=2037-05-15', token))).toEqual(expected);
  });

  it('criterios 34 y 35: notas y `amountBasis` iguales sin pedidos y con pedidos en crédito; ninguna respuesta separa el crédito', async () => {
    const empty = await dayViews('2037-05-16');
    await order('2037-05-16', MIXED(5900, 1234));
    await order('2037-05-16', CREDIT(4321));
    const full = await dayViews('2037-05-16');
    for (const v of [empty, full]) {
      expect(v.a.notes[v.a.notes.length - 1]).toBe(NOTE);
      expect(v.f.notes).not.toContain(NOTE);
      expect(v.paid.amountBasis).toBe('sale_value');
    }
    expect(full.a.notes).toEqual(empty.a.notes);
    const panel: Record<string, Table> = {};
    for (const s of ['a', 'b', 'd', 'g', 'r']) Object.assign(panel, byId(await get(`panel?pantalla=${s}&${WEEK}`, adminJwt)));
    for (const id of ['a1', 'a2', 'b1', 'b2', 'b3', 'd1', 'g1', 'r1']) {
      expect([id, panel[id]?.measured]).toEqual([id, true]);
      expect([id, panel[id].notes?.[panel[id].notes!.length - 1]]).toEqual([id, NOTE]);
    }
    const text = JSON.stringify([full, panel]);
    for (const secreto of ['creditApplied', 'storeCredit', '1234', '12.34', '4666', '46.66']) expect(text).not.toContain(secreto);
  });

  it('candado §14.2: toda tabla medida del panel con MX$ de ventas lleva la nota de monto', async () => {
    const money = new Map<string, Table>();
    for (const s of MARKETING_SCREENS) {
      for (const period of [WEEK, 'month=2037-04']) {
        const { tables } = (await get(`panel?pantalla=${s}&${period}`, adminJwt)) as { tables: Table[] };
        for (const t of tables) if (t.measured && hasMoney(t) && !NOT_SALES.includes(t.id)) money.set(`${t.id} ${period}`, t);
      }
    }
    // Si la detección se quedara ciega, el candado pasaría sin mirar nada.
    for (const id of ['a1', 'a2', 'b1', 'b2', 'b3', 'd1', 'g1', 'r1']) expect([...money.keys()]).toContain(`${id} ${WEEK}`);
    expect([...money].filter(([, t]) => !t.notes?.includes(NOTE)).map(([k]) => k)).toEqual([]);
  });

  it('criterio 36: a3 «pagado» suma una solicitud en efectivo 1000 y una en crédito 1100 = 2100, cada una una vez', async () => {
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } });
    for (const data of [{ payoutNetCents: 1000, payoutCreditNetCents: 0 }, { payoutNetCents: 0, payoutCreditNetCents: 1100 }]) {
      const r = await h.prisma.sellRequest.create({
        data: { userId: user.id, status: 'pagada', createdAt: mx('2037-05-04'), paidAt: mx('2037-05-13'), quotedTotalCents: 1000, ...data },
      });
      requestIds.push(r.id);
    }
    const a3 = byId(await get(`panel?pantalla=a&${WEEK}`, adminJwt)).a3;
    expect(a3.rows[1]).toMatchObject({ n: 2, mxn: 21 });
    expect(a3.notes![0]).toContain('por transferencia o en crédito en tienda');
  });
});
