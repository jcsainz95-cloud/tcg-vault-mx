/**
 * §MKT.G · `GET /admin/marketing/paid-orders` contra Postgres real y por HTTP (PROJECT.md §6 criterio 27; `DECISIONES.md`
 * §MKT-PAGADOS). Reloj FIJO (miércoles 2034-03-15 CDMX) ⇒ la semana 2034-03-06 está cerrada y la del 13 abierta; nadie más
 * siembra pedidos en 2034-03. Mutaciones que deben ponerlo rojo: que el primer origen gane a la visita `paid`; que una visita orgánica gane
 * al primer origen; no filtrar tráfico propio; ocultar < 5; excluir reembolsados; abrir la ruta a la sesión admin. Con `day`: día en UTC; quitar el corte
 * del día en curso; quitar el 400 de futuro; incluir el día siguiente. Los días sembrados son de 2034-01 (nadie más).
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

jest.setTimeout(60_000);

const RUN = randomBytes(3).toString('hex');
const NOW = new Date('2034-03-15T18:00:00.000Z');
const WEEK = 'weekStart=2034-03-06';
const mx = (day: string) => new Date(`${day}T18:00:00.000Z`);
const PATH = '/admin/marketing/paid-orders';

interface Seed {
  first?: [string | null, string | null, string | null];
  visit?: [string | null, string | null, string | null];
  cents: number;
  status?: 'settled' | 'refunded' | 'chargeback' | 'pending';
  settledAt?: Date | null;
}

describe('E2E — §MKT.G pedidos pagados por anuncio, exactos', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let token: string;
  let tokenId: string;
  const ids: string[] = [];
  const requestIds: string[] = [];
  let n = 0;

  const seed = async (s: Seed) => {
    const tag = `${RUN}-${++n}`;
    const o = await h.prisma.order.create({
      data: {
        guestEmail: `paid.${tag}@example.com`,
        orderNumber: `PO-${tag}`,
        fulfillmentMode: 'direct_ship',
        shippingAddressSnapshot: { line1: 'x', city: 'x', state: 'Jalisco', postalCode: '01000', country: 'MX', phone: '5500000000', recipientName: 'x' },
        status: s.status ?? 'settled',
        settledAt: s.settledAt === undefined ? mx('2034-03-08') : s.settledAt,
        createdAt: mx('2034-03-08'),
        measurementConsentAnalytics: true,
        firstUtmSource: s.first?.[0] ?? null,
        firstUtmMedium: s.first?.[1] ?? null,
        firstUtmContent: s.first?.[2] ?? null,
        visitUtmSource: s.visit?.[0] ?? null,
        visitUtmMedium: s.visit?.[1] ?? null,
        visitUtmContent: s.visit?.[2] ?? null,
        subtotalCents: s.cents,
        processingFeeCents: 0,
        ivaCents: 0,
        totalCents: s.cents,
        priceConvention: 'IVA_INCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
      },
    });
    ids.push(o.id);
    return o;
  };
  const get = (q = WEEK, t: string | undefined = token) => h.api('GET', `${PATH}?${q}`, { token: t });
  const test = (cents: number) => seed({ first: ['instagram', 'paid', 'prueba'], cents });

  beforeAll(async () => {
    jest.useFakeTimers({
      now: NOW,
      advanceTimers: true,
      doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
    });
    h = await E2EHarness.create();
    adminJwt = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const r = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: `e2e paid ${RUN}` } });
    expect(r.status).toBe(201);
    token = r.body.token;
    tokenId = r.body.id;
  }, 180_000);

  afterAll(async () => {
    jest.useRealTimers();
    if (!h) return;
    await h.prisma.order.deleteMany({ where: { id: { in: ids } } });
    await h.prisma.sellRequest.deleteMany({ where: { id: { in: requestIds } } });
    await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId } });
    await h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: tokenId } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: tokenId } });
    await h.close();
  });

  it('el pedido de prueba sale como 1 con sus centavos; con el segundo, 2; no viaja ningún campo más; no-store', async () => {
    const o = await test(12345);
    let r = await get();
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toEqual({
      period: { kind: 'week', from: '2034-03-06', to: '2034-03-12', label: '2034-03-06' },
      timezone: 'America/Mexico_City',
      utmMedium: 'paid',
      measured: true,
      rows: [{ utmContent: 'prueba', paidOrders: 1, collectedCents: 12345 }],
      totals: { paidOrders: 1, collectedCents: 12345 },
      amountBasis: 'sale_value',
    });
    for (const secreto of [o.id, o.orderNumber, o.guestEmail!, 'Jalisco']) expect(r.text).not.toContain(secreto);
    await test(55);
    r = await get();
    expect(r.body.rows).toEqual([{ utmContent: 'prueba', paidOrders: 2, collectedCents: 12400 }]);
    expect(r.body.totals).toEqual({ paidOrders: 2, collectedCents: 12400 });
  });

  it('población y atribución: visita paid gana, sin utm_source no cuenta, tráfico propio fuera, reembolsado y contracargo dentro', async () => {
    // Fuera:
    await seed({ first: ['instagram', 'bio', 'x'], visit: ['facebook', 'organic', 'fuera-1'], cents: 1 }); // visita no pagada: manda el primer origen (bio)
    await seed({ first: [null, 'paid', 'fuera-2'], cents: 2 }); // sin utm_source
    await seed({ visit: [null, 'paid', 'fuera-3'], cents: 3 });
    await seed({ first: ['qa-smoke', 'paid', 'fuera-4'], cents: 4 }); // tráfico propio
    await seed({ visit: ['diag-1', 'paid', 'fuera-5'], cents: 5 });
    await seed({ first: ['instagram', 'paid', 'fuera-6'], cents: 6, status: 'pending', settledAt: null });
    await seed({ first: ['instagram', 'paid', 'fuera-7'], cents: 7, settledAt: mx('2034-03-13') }); // semana siguiente
    // Dentro:
    await seed({ first: ['facebook', 'paid', 'reel-b'], visit: ['google', 'organic', null], cents: 1000, status: 'refunded' });
    await seed({ visit: ['instagram', 'paid', 'reel-a'], cents: 200, status: 'chargeback' });
    await seed({ first: ['instagram', 'paid', null], cents: 30 });
    await seed({ first: ['instagram', 'paid', 'No Válido@'], cents: 40 });
    const r = await get();
    expect(r.body.rows).toEqual([
      { utmContent: 'prueba', paidOrders: 2, collectedCents: 12400 },
      { utmContent: 'reel-a', paidOrders: 1, collectedCents: 200 },
      { utmContent: 'reel-b', paidOrders: 1, collectedCents: 1000 },
      { utmContent: null, paidOrders: 2, collectedCents: 70 },
    ]);
    expect(r.body.totals).toEqual({ paidOrders: 6, collectedCents: 13670 });
  });

  it('totals = g1 exacto del dueño; el analista sigue viendo «< 5» en aggregates', async () => {
    const owner = await h.api('GET', `/admin/marketing/panel?pantalla=g&${WEEK}`, { token: adminJwt });
    expect(owner.body.tables.find((t: { id: string }) => t.id === 'g1').rows[0]).toMatchObject({ pedidos: 6, mxn: 136.7 });
    await h.prisma.order.updateMany({ where: { id: { in: ids.slice(2) }, firstUtmMedium: 'paid' }, data: { settledAt: mx('2034-03-20') } });
    await h.prisma.order.updateMany({ where: { id: { in: ids }, visitUtmContent: 'reel-a' }, data: { settledAt: mx('2034-03-20') } });
    const agg = await h.api('GET', `/admin/marketing/aggregates?pantalla=g&${WEEK}`, { token });
    expect(agg.body.tables.find((t: { id: string }) => t.id === 'g1').rows[0]).toMatchObject({ pedidos: '< 5', mxn: 'oculta' });
    expect((await get()).body.totals).toEqual({ paidOrders: 2, collectedCents: 12400 });
  });

  it('utm_content con teléfono o CURP sale «(oculto)», sumado; fecha e id de anuncio intactos; totals igual (MKTP-S3)', async () => {
    const at = mx('2034-02-21');
    const contents = ['5512345678', '55-1234-5678', '5215512345678', 'gomc900101hdfrrl09', 'prueba', 'promo-20261230', '120210000000000123'];
    for (const c of contents) await seed({ first: ['instagram', 'paid', c], cents: 100, settledAt: at });
    const r = await get('weekStart=2034-02-20');
    expect(r.body.rows).toEqual([
      { utmContent: '(oculto)', paidOrders: 4, collectedCents: 400 },
      { utmContent: '120210000000000123', paidOrders: 1, collectedCents: 100 },
      { utmContent: 'promo-20261230', paidOrders: 1, collectedCents: 100 },
      { utmContent: 'prueba', paidOrders: 1, collectedCents: 100 },
    ]);
    expect(r.body.totals).toEqual({ paidOrders: 7, collectedCents: 700 });
    for (const dato of ['5512345678', '55-1234-5678', '5215512345678', 'gomc900101hdfrrl09']) expect(r.text).not.toContain(dato);
  });

  it('periodo sin pedidos pagados por anuncio ⇒ rows [] y totales en cero', async () => {
    const r = await get('weekStart=2034-02-06');
    expect(r.status).toBe(200);
    expect([r.body.rows, r.body.totals]).toEqual([[], { paidOrders: 0, collectedCents: 0 }]);
  });

  // ──────────────── §MKT.G «Atribución» (dueño 2027-01-01): la visita `paid` gana al primer origen ────────────────
  // Cada caso siembra su propia semana cerrada de 2033 (nadie más) y mira lo que ve el dueño en b, g y f.
  const request = async (s: Pick<Seed, 'first' | 'visit' | 'cents'>, at: Date) => {
    const user = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } });
    const r = await h.prisma.sellRequest.create({
      data: {
        userId: user.id,
        status: 'cotizada',
        createdAt: at,
        quotedTotalCents: s.cents,
        firstUtmSource: s.first?.[0] ?? null,
        firstUtmMedium: s.first?.[1] ?? null,
        firstUtmContent: s.first?.[2] ?? null,
        visitUtmSource: s.visit?.[0] ?? null,
        visitUtmMedium: s.visit?.[1] ?? null,
        visitUtmContent: s.visit?.[2] ?? null,
      },
    });
    requestIds.push(r.id);
  };
  const view = async (weekStart: string) => {
    const tables: Record<string, Record<string, unknown>[]> = {};
    for (const pantalla of ['b', 'f', 'g']) {
      const r = await h.api('GET', `/admin/marketing/panel?pantalla=${pantalla}&weekStart=${weekStart}`, { token: adminJwt });
      expect(r.status).toBe(200);
      for (const t of r.body.tables) tables[t.id] = t.rows;
    }
    const paid = await get(`weekStart=${weekStart}`);
    expect(paid.status).toBe(200);
    const pick = (id: string, key: string) => Object.fromEntries(tables[id].map((x) => [x[key] as string, [x.pedidos, x.solicitudes]]));
    return { tables, paid: paid.body, b1: pick('b1', 'origen'), b2: pick('b2', 'puerta'), b3: pick('b3', 'pieza') };
  };

  it('atribución · primer origen ig/bio + visita ig/paid/prueba ⇒ paid-orders, g1, b2 Promoción y b3 «prueba»; no Bio (pedido y solicitud)', async () => {
    const at = mx('2033-10-05');
    const both = { first: ['instagram', 'bio', 'liga'], visit: ['instagram', 'paid', 'prueba'] } as const;
    await seed({ first: [...both.first], visit: [...both.visit], cents: 500, settledAt: at });
    await request({ first: [...both.first], visit: [...both.visit], cents: 900 }, at);
    const v = await view('2033-10-03');
    expect(v.paid.rows).toEqual([{ utmContent: 'prueba', paidOrders: 1, collectedCents: 500 }]);
    expect(v.tables.g1[0]).toMatchObject({ concepto: 'Pedidos de anuncio pagado (utm_medium=paid)', pedidos: 1, mxn: 5 });
    expect(v.b1['visita · instagram / paid']).toEqual([1, 1]);
    expect(v.b2['Promoción']).toEqual([1, 1]);
    expect(v.b2['Bio'] ?? [0, 0]).toEqual([0, 0]);
    expect(v.b3['prueba']).toEqual([1, 1]);
    expect(v.b3['liga']).toBeUndefined();
  });

  it('atribución · primer origen paid + visita orgánica ⇒ sigue con su contenido; paid/A + visita paid sin content ⇒ null (no hereda)', async () => {
    const at = mx('2033-10-12');
    await seed({ first: ['instagram', 'paid', 'reel-p'], visit: ['google', 'organic', 'otra'], cents: 100, settledAt: at });
    await seed({ first: ['instagram', 'paid', 'anuncio-a'], visit: ['facebook', 'paid', null], cents: 20, settledAt: at });
    const v = await view('2033-10-10');
    expect(v.paid.rows).toEqual([
      { utmContent: 'reel-p', paidOrders: 1, collectedCents: 100 },
      { utmContent: null, paidOrders: 1, collectedCents: 20 },
    ]);
    expect(Object.keys(v.b1).filter((k) => v.b1[k][0]).sort()).toEqual(['instagram / paid', 'visita · facebook / paid']);
    expect(v.tables.g1[0]).toMatchObject({ pedidos: 2, mxn: 1.2 });
  });

  it('atribución · tráfico propio: visita test-* paid no gana; primer diag-* + visita paid ⇒ excluido; f3 «con origen» = Σ b1', async () => {
    const at = mx('2033-10-19');
    await seed({ first: ['instagram', 'paid', 'reel-q'], visit: ['test-ads', 'paid', 'x'], cents: 100, settledAt: at });
    await seed({ first: ['instagram', 'bio', 'liga'], visit: ['test-ads', 'paid', 'x'], cents: 7, settledAt: at });
    await seed({ first: ['diag-1', 'bio', null], visit: ['instagram', 'paid', 'x'], cents: 3, settledAt: at });
    const v = await view('2033-10-17');
    expect(v.paid.rows).toEqual([{ utmContent: 'reel-q', paidOrders: 1, collectedCents: 100 }]);
    expect(v.tables.g1[0]).toMatchObject({ pedidos: 1, mxn: 1 });
    expect(Object.keys(v.b1).sort()).toEqual(['instagram / bio', 'instagram / paid']);
    const sumB1 = Object.values(v.b1).reduce((sum, [p]) => sum + (p as number), 0);
    expect(sumB1).toBe(2);
    expect(v.tables.f3.find((x) => x.concepto === 'Con origen (primer origen o visita)')).toMatchObject({ pedidos: sumB1 });
  });

  it('atribución · los 7 días = la semana cuando gana la visita', async () => {
    await seed({ first: ['instagram', 'bio', 'liga'], visit: ['instagram', 'paid', 'd'], cents: 11, settledAt: mx('2033-10-24') });
    await seed({ visit: ['instagram', 'paid', 'd'], cents: 22, settledAt: mx('2033-10-27') });
    await seed({ first: ['instagram', 'paid', 'e'], visit: ['google', 'organic', null], cents: 33, settledAt: mx('2033-10-30') });
    const total = [0, 0];
    for (let d = 24; d <= 30; d++) {
      const r = await get(`day=2033-10-${d}`);
      total[0] += r.body.totals.paidOrders;
      total[1] += r.body.totals.collectedCents;
    }
    expect(total).toEqual([3, 66]);
    expect((await get('weekStart=2033-10-24')).body.totals).toEqual({ paidOrders: 3, collectedCents: 66 });
  });

  it.each([
    ['', 'sin periodo'],
    ['weekStart=2034-03-13', 'semana abierta'],
    ['month=2034-03', 'mes abierto'],
    ['from=2034-03-06&to=2034-03-12', 'rango'],
    [`${WEEK}&day=2034-03-08`, 'día'],
    [`${WEEK}&month=2034-02`, 'dos periodos'],
  ])('400 · %s (%s)', async (q) => {
    expect((await get(q)).status).toBe(400);
  });

  const paidAt = (iso: string, cents: number, content = 'dia') => seed({ first: ['instagram', 'paid', content], cents, settledAt: new Date(iso) });

  it('day · bordes CDMX: 00:00:00.000 y 23:59:59.999 dentro; 1 ms antes y el día siguiente 00:00 fuera; forma exacta', async () => {
    await paidAt('2034-01-10T23:59:59.999-06:00', 1);
    await paidAt('2034-01-11T00:00:00.000-06:00', 20);
    await paidAt('2034-01-11T23:59:59.999-06:00', 300);
    await paidAt('2034-01-12T00:00:00.000-06:00', 4000);
    const r = await get('day=2034-01-11');
    expect(r.status).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body).toEqual({
      period: { kind: 'day', from: '2034-01-11', to: '2034-01-11', complete: true },
      timezone: 'America/Mexico_City',
      utmMedium: 'paid',
      measured: true,
      rows: [{ utmContent: 'dia', paidOrders: 2, collectedCents: 320 }],
      totals: { paidOrders: 2, collectedCents: 320 },
      amountBasis: 'sale_value',
    });
  });

  it('day · los 7 días suman lo mismo que weekStart, en total y por utmContent', async () => {
    await paidAt('2034-01-09T00:00:00.000-06:00', 50000, 'otro');
    await paidAt('2034-01-13T12:00:00.000-06:00', 600, 'otro');
    await paidAt('2034-01-15T23:59:59.999-06:00', 7000);
    const week = await get('weekStart=2034-01-09');
    const byContent = new Map<string, [number, number]>();
    const total = [0, 0];
    for (let d = 9; d <= 15; d++) {
      const r = await get(`day=2034-01-${String(d).padStart(2, '0')}`);
      expect(r.status).toBe(200);
      for (const row of r.body.rows) {
        const [n0, c0] = byContent.get(row.utmContent) ?? [0, 0];
        byContent.set(row.utmContent, [n0 + row.paidOrders, c0 + row.collectedCents]);
      }
      total[0] += r.body.totals.paidOrders;
      total[1] += r.body.totals.collectedCents;
    }
    expect(week.body.totals).toEqual({ paidOrders: 7, collectedCents: 61921 });
    expect(total).toEqual([7, 61921]);
    expect([...byContent].sort()).toEqual(week.body.rows.map((x: { utmContent: string; paidOrders: number; collectedCents: number }) => [x.utmContent, [x.paidOrders, x.collectedCents]]).sort());
  });

  it('day · measured se mira desde el lunes: un día sin ventas de una semana medida sigue medido', async () => {
    const r = await get('day=2034-01-14');
    expect(r.body).toMatchObject({ measured: true, rows: [], totals: { paidOrders: 0, collectedCents: 0 } });
  });

  it('day · hoy: complete:false, corte−1 ms dentro y corte fuera; a las 05:59 CDMX no hay nada', async () => {
    await paidAt('2034-03-15T00:00:00.000-06:00', 10, 'hoy');
    await paidAt('2034-03-15T11:59:59.999-06:00', 200, 'hoy');
    await paidAt('2034-03-15T12:00:00.000-06:00', 3000, 'hoy'); // el corte (NOW = 12:00 CDMX)
    let r = await get('day=2034-03-15');
    expect(r.status).toBe(200);
    expect(r.body.period).toEqual({ kind: 'day', from: '2034-03-15', to: '2034-03-15', complete: false });
    expect(r.body.totals).toEqual({ paidOrders: 2, collectedCents: 210 });
    try {
      jest.setSystemTime(new Date('2034-03-15T05:59:00.000-06:00'));
      r = await get('day=2034-03-15');
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ period: { complete: false }, rows: [], totals: { paidOrders: 0, collectedCents: 0 } });
    } finally {
      jest.setSystemTime(NOW);
    }
  });

  it('day · la lectura queda en MarketingAccessLog con period=día y kind=day', async () => {
    await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId } });
    expect((await get('day=2034-01-11')).status).toBe(200);
    const rows = await h.prisma.marketingAccessLog.findMany({ where: { tokenId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ screen: 'paid-orders', format: 'json', rowCount: 1, filters: { period: '2034-01-11', kind: 'day' } });
  });

  it.each([
    'day=2034-03-16',
    'day=2034-02-30',
    'day=2034-03-08&day=2034-03-09',
    'day=2034-03-08&weekStart=2034-03-06',
  ])('400 · %s', async (q) => {
    expect((await get(q)).status).toBe(400);
  });

  it('`day` sigue siendo 400 en aggregates', async () => {
    expect((await h.api('GET', '/admin/marketing/aggregates?pantalla=g&day=2034-01-11', { token })).status).toBe(400);
  });

  it('sin token, con token falso y con sesión admin ⇒ 401 (nunca 403)', async () => {
    for (const t of [undefined, 'nope', adminJwt]) {
      const r = await h.api('GET', `${PATH}?${WEEK}`, { token: t });
      expect(r.status).toBe(401);
    }
  });

  it('cada lectura deja una fila MarketingAccessLog screen=paid-orders con el token', async () => {
    await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId } });
    expect((await get()).status).toBe(200);
    const rows = await h.prisma.marketingAccessLog.findMany({ where: { tokenId, screen: 'paid-orders' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorUserId: null, format: 'json', rowCount: 1, filters: { period: '2034-03-06', kind: 'week' } });
  });
});
