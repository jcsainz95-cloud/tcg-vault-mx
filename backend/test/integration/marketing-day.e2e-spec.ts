/**
 * §MKT.I · `GET /admin/marketing/aggregates?day=` contra Postgres real y por HTTP (PROJECT.md §6 criterio 27). Reloj FIJO
 * (miércoles 2036-03-12 CDMX); nadie más siembra en 2036-02. GA4 es un doble; la medición va encendida.
 * Mutaciones que deben ponerlo rojo: día en UTC; aceptar hoy; quitar el filtro; `panel` o exports usando el resolutor del día.
 */
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MeasurementService } from '../../src/modules/measurement/measurement.service';
import { MarketingExternalSources } from '../../src/modules/marketing/marketing-external-sources';
import { PrismaService } from '../../src/prisma/prisma.service';

jest.setTimeout(90_000);

const RUN = randomBytes(3).toString('hex');
const NOW = new Date('2036-03-12T18:00:00.000Z');
const DAYS = [18, 19, 20, 21, 22, 23, 24].map((d) => `2036-02-${d}`); // lunes a domingo
const WEEK = `weekStart=${DAYS[0]}`;
const PATH = '/admin/marketing/aggregates';

type Row = Record<string, unknown>;
type Table = { id: string; rows: Row[]; measured: boolean; notes?: unknown };

describe('E2E — §MKT.I aggregates por día cerrado', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let token: string;
  let tokenId: string;
  const orderIds: string[] = [];
  const requestIds: string[] = [];
  let n = 0;

  const order = async (iso: string, cents: number, status: 'settled' | 'refunded' | 'chargeback' | 'pending' = 'settled') => {
    const tag = `${RUN}-${++n}`;
    const at = new Date(iso);
    const o = await h.prisma.order.create({
      data: {
        guestEmail: `day.${tag}@example.com`,
        orderNumber: `DY-${tag}`,
        fulfillmentMode: 'direct_ship',
        shippingAddressSnapshot: { line1: 'x', city: 'x', state: 'Jalisco', postalCode: '01000', country: 'MX', phone: '5500000000', recipientName: 'x' },
        status,
        createdAt: at,
        settledAt: status === 'pending' ? null : at,
        stripePaymentIntentId: `pi_day_${tag}`,
        subtotalCents: cents,
        processingFeeCents: 0,
        ivaCents: 0,
        totalCents: cents,
        priceConvention: 'IVA_INCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
      },
    });
    orderIds.push(o.id);
  };
  const request = async (iso: string, cents: number) => {
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } });
    const r = await h.prisma.sellRequest.create({ data: { userId: user.id, status: 'cotizada', createdAt: new Date(iso), quotedTotalCents: cents } });
    requestIds.push(r.id);
  };

  const get = (q: string, t: string = token) => h.api('GET', `${PATH}?${q}`, { token: t });
  const tables = async (q: string): Promise<Record<string, Table>> => {
    const r = await get(q);
    expect(r.status).toBe(200);
    return Object.fromEntries((r.body.tables as Table[]).map((t) => [t.id, t]));
  };
  const row = (t: Table, key: string): Row => t.rows.find((r) => Object.values(r)[0] === key)!;
  const cents = (v: unknown) => Math.round((v as number) * 100);
  /** Las cifras del §5 (conteos y centavos) que deben sumar entre días. */
  const figures = (a: Record<string, Table>, f: Record<string, Table>): number[] => {
    const a1 = row(a.a1, 'Periodo actual');
    const a3 = row(a.a3, 'Solicitudes enviadas (generate_lead)');
    return [
      a1.pedidos as number,
      cents(a1.mxn),
      a3.n as number,
      cents(a3.mxn),
      row(a.a5, 'Compras (BD)').n as number,
      row(a.a6, 'Pagos iniciados').n as number,
      row(a.a6, 'De esos, pagados').n as number,
      row(f.f3, 'Pedidos pagados del periodo').pedidos as number,
    ];
  };

  beforeAll(async () => {
    jest.useFakeTimers({
      now: NOW,
      advanceTimers: true,
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    const external = {
      ga4Configured: () => true,
      searchConsoleConfigured: () => false,
      ga4Report: async () => ({ ok: true, rows: [] }),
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
    const r = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: `e2e day ${RUN}` } });
    expect(r.status).toBe(201);
    token = r.body.token;
    tokenId = r.body.id;

    // Fuera de la semana, pegados a sus bordes.
    await order('2036-02-17T23:59:59.999-06:00', 900001);
    await order('2036-02-25T00:00:00.000-06:00', 900002);
    await request('2036-02-17T23:59:59.999-06:00', 900003);
    await request('2036-02-25T00:00:00.000-06:00', 900004);
    // Dentro: 00:00 y 23:59 CDMX, reembolso, contracargo y uno sin pagar.
    await order('2036-02-18T00:00:00.000-06:00', 101);
    await order('2036-02-19T23:59:59.999-06:00', 2003);
    await order('2036-02-20T00:00:00.000-06:00', 30007, 'refunded');
    await order('2036-02-21T12:00:00.000-06:00', 11, 'chargeback');
    await order('2036-02-21T13:00:00.000-06:00', 99999, 'pending');
    await order('2036-02-24T23:59:59.999-06:00', 7);
    await request('2036-02-18T00:00:00.000-06:00', 13);
    await request('2036-02-19T23:59:59.999-06:00', 1700);
    await request('2036-02-24T23:59:59.999-06:00', 19);
  }, 180_000);

  afterAll(async () => {
    jest.useRealTimers();
    if (!h) return;
    await h.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await h.prisma.sellRequest.deleteMany({ where: { id: { in: requestIds } } });
    await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId } });
    await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: tokenId } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: tokenId } });
    await h.close();
  });

  it('Σ de los 7 días = la semana, en centavos y conteos (pedidos a las 00:00 y 23:59 CDMX en su día)', async () => {
    const sum = [0, 0, 0, 0, 0, 0, 0, 0];
    const perDay: number[] = [];
    for (const d of DAYS) {
      const fig = figures(await tables(`pantalla=a&day=${d}`), await tables(`pantalla=f&day=${d}`));
      perDay.push(fig[0]);
      fig.forEach((v, i) => (sum[i] += v));
    }
    const week = figures(await tables(`pantalla=a&${WEEK}`), await tables(`pantalla=f&${WEEK}`));
    expect(perDay).toEqual([1, 1, 1, 1, 0, 0, 1]);
    expect(week).toEqual([5, 32129, 3, 1732, 5, 6, 5, 5]);
    expect(sum).toEqual(week);
  });

  it('el día: forma exacta, lista blanca, sin notes; previousPeriod = el día anterior; no-store', async () => {
    const r = await get('pantalla=a&day=2036-02-19');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.period).toEqual({ kind: 'day', from: '2036-02-19', to: '2036-02-19', complete: true, timezone: 'America/Mexico_City' });
    expect(r.body.previousPeriod).toEqual({ from: '2036-02-18', to: '2036-02-18' });
    expect([r.body.final, r.body.notFinalReasons, r.body.privacy]).toEqual([true, [], 'small_cells']);
    const shape = (r.body.tables as Table[]).map((t) => [t.id, t.rows.map((x) => Object.values(x)[0]), 'notes' in t]);
    expect(shape).toEqual([
      ['a1', ['Periodo actual', 'Periodo anterior'], false],
      ['a2', ['Periodo actual', 'Periodo anterior'], false],
      ['a3', ['Solicitudes enviadas (generate_lead)'], false],
      ['a5', ['Sesiones', 'view_item', 'add_to_cart', 'begin_checkout', 'add_payment_info', 'purchase', 'Compras (BD)'], false],
      ['a6', ['Pagos iniciados', 'De esos, pagados'], false],
    ]);
    expect((await tables('pantalla=f&day=2036-02-19')).f3.rows.map((x) => x.concepto)).toEqual(['Pedidos pagados del periodo']);
  });

  it('ayer ⇒ 200 no final; la bitácora guarda el día, kind=day y las filas ya filtradas', async () => {
    await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId } });
    const r = await get('pantalla=a&day=2036-03-11');
    expect(r.status).toBe(200);
    expect([r.body.final, r.body.notFinalReasons]).toEqual([false, ['ga4_processing', 'late_payments']]);
    const log = await h.prisma.marketingAccessLog.findMany({ where: { tokenId } });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      screen: 'a',
      format: 'json',
      filters: { period: '2036-03-11', kind: 'day' },
      rowCount: (r.body.tables as Table[]).reduce((m, t) => m + t.rows.length, 0),
    });
  });

  it.each([
    'pantalla=a&day=2036-03-12',
    'pantalla=a&day=2036-03-13',
    'pantalla=a&day=2036-02-30',
    'pantalla=a&day=2036-2-3',
    `pantalla=a&day=2036-02-19&${WEEK}`,
    'pantalla=a&day=2036-02-19&month=2036-01',
    'pantalla=a&day=2036-02-19&day=2036-02-20',
    'pantalla=a&day=2036-02-19&from=2036-02-01',
    'pantalla=a&day=2036-02-19&preset=last7',
  ])('400 · %s', async (q) => {
    const r = await get(q);
    expect([r.status, r.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
  });

  it.each(['r', 'b', 'c', 'd', 'e', 'g', 'h'])('400 · pantalla=%s con day ⇒ {field, allowed}', async (p) => {
    const r = await get(`pantalla=${p}&day=2036-02-19`);
    expect(r.status).toBe(400);
    expect(r.body.error.details).toEqual({ field: 'pantalla', allowed: ['a', 'f'] });
  });

  it.each([
    'panel?pantalla=a&day=2036-02-19',
    'export?pantalla=a&format=xlsx&day=2036-02-19',
    'export/todo?day=2036-02-19',
    'weekly-excel?day=2036-02-19',
  ])('%s sigue en 400 (solo `aggregates` acepta day)', async (path) => {
    const r = await h.api('GET', `/admin/marketing/${path}`, { token: adminJwt });
    expect(r.status).toBe(400);
  });

  it('con sesión admin `aggregates?day=` ⇒ 401', async () => {
    expect((await get('pantalla=a&day=2036-02-19', adminJwt)).status).toBe(401);
  });
});
