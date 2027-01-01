/**
 * 🔒 §USO-FUNCIONES (`docs/API_CONTRACT_USO_FUNCIONES.md` §7, criterios 1-12) — tabla c10 «Uso de funciones» y contador de
 * listas pegadas contra Postgres real.
 *
 * Los periodos sembrados son semanas y meses LEJANOS (2034) para que ningún dato de otra suite caiga dentro. «No medido» se
 * mide en 1999 (anterior a cualquier dato) y el «0» en 2036 (posterior, sin actividad). Todo lo sembrado se borra al final.
 */
import { randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { MarketingAnalyticsService } from '../../src/modules/marketing/marketing-analytics.service';
import { resolveMarketingPeriod } from '../../src/modules/marketing/marketing-period';
import type { CellPrivacy } from '../../src/modules/marketing/small-cells';
import type { AggTable } from '../../src/modules/marketing/marketing-aggregates.types';
import { toMexicoCityDateKey } from '../../src/common/business-days';

const RUN = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const NOW = new Date('2037-01-15T12:00:00.000Z');
const EXACT = 'exact' as CellPrivacy;
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36';
const LIST = `4 Dragapult ex TWM 130\n2 Marcaunico${RUN} TWM 129`;

const PASTE = 'Pegaron una lista de cartas';
const WISH = 'Pidieron aviso de una carta (lista de deseos)';
const SEALED = 'Pidieron aviso de un producto sellado';
const PICKUP = 'Recogieron en persona';
const PEOPLE_ROWS = [WISH, SEALED, PICKUP];

const NOTES = [
  'Cada renglón se cuenta aparte: una misma persona puede estar en varios; no se suman.',
  'Lista de deseos: lo que el cliente quitó o ya compró, y las cuentas borradas, dejan de contar; una semana pasada puede bajar.',
  'Sellado: se cuenta por correo. Repetir un aviso que sigue pendiente no cuenta; las cuentas borradas y los duplicados que la tienda limpia desaparecen.',
  'En persona: envíos y retiros de bóveda marcados «entregado en persona», por fecha de entrega. No es «Recogida en persona» de la tabla por estado.',
  'Listas pegadas: veces que la página dio resultado, sin saber quién; incluye repeticiones y pruebas del equipo; robots fuera.',
];
const SMALL_NOTE = 'Con menos de 5 personas el renglón sale «< 5» y sus veces se ocultan (§5.2). Las veces de lista de deseos solo se ven en el panel del dueño.';
const OWNER = 'Solo panel del dueño';
const EXACT_NOTE = 'Vista del dueño: cifras exactas. Fuera de esta pantalla (exports, analista) las celdas pequeñas se ocultan.';

/** Mediodía CDMX (UTC−6) del día dado. */
const mx = (ymd: string) => new Date(`${ymd}T18:00:00.000Z`);

describe('c10 «Uso de funciones» contra Postgres', () => {
  let h: E2EHarness;
  let analytics: MarketingAnalyticsService;
  let cardId: string;
  let seq = 0;
  const userIds: string[] = [];
  const orderIds: string[] = [];
  const shipmentIds: string[] = [];
  const emails: string[] = [];
  const pasteDays: Date[] = [];

  const email = (tag: string) => {
    const e = `c10.${RUN}.${tag}@example.com`;
    emails.push(e);
    return e;
  };
  const user = async (tag: string) => {
    const u = await h.prisma.user.create({ data: { email: email(tag), name: 'c10' } });
    userIds.push(u.id);
    return u;
  };
  const wish = (userId: string, ymd: string, finish: 'normal' | 'reverse_holo' = 'normal') =>
    h.prisma.wishlistItem.create({ data: { userId, cardId, finish, maxPct: 10, createdAt: mx(ymd) } });
  const sealed = (mail: string, ymd: string, notifiedAt: Date | null = null) =>
    h.prisma.sealedRestockSubscription.create({ data: { email: mail, cardId, sealedCondition: 'mint', createdAt: mx(ymd), notifiedAt } });
  const order = async (over: { userId?: string; guestEmail?: string }) => {
    const o = await h.prisma.order.create({
      data: {
        ...over,
        orderNumber: `C10-${RUN}-${seq++}`,
        fulfillmentMode: 'direct_ship',
        shippingAddressSnapshot: { line1: 'x', city: 'x', state: 'x', postalCode: '01000', country: 'MX', phone: '5500000000', recipientName: 'x' },
        status: 'settled',
        subtotalCents: 10000,
        processingFeeCents: 0,
        ivaCents: 0,
        totalCents: 10000,
        priceConvention: 'IVA_INCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
      },
    });
    orderIds.push(o.id);
    return o;
  };
  const shipment = async (ymd: string, over: { userId?: string; orderId?: string; labelSource?: 'in_person' | 'manual'; status?: 'entregado' | 'enviado' }) => {
    const s = await h.prisma.shipmentRequest.create({
      data: {
        addressSnapshot: { line1: 'x' },
        status: 'entregado',
        labelSource: 'in_person',
        shippingFeeCents: 0,
        priceConvention: 'IVA_INCLUSIVE',
        feeConvention: 'FEE_ON_TOP',
        deliveredAt: mx(ymd),
        ...over,
      },
    });
    shipmentIds.push(s.id);
    return s;
  };
  /** `n` personas nuevas, cada una con un deseo, un aviso de sellado y una entrega en persona el día dado. */
  const people = async (n: number, ymd: string, tag: string) => {
    for (let i = 0; i < n; i++) {
      const u = await user(`${tag}${i}`);
      await wish(u.id, ymd);
      await sealed(u.email!, ymd);
      await shipment(ymd, { userId: u.id });
    }
  };

  const c10 = async (period: { week?: string; month?: string }, privacy: CellPrivacy, now = NOW): Promise<AggTable> =>
    (await analytics.screen('c', resolveMarketingPeriod(period, now), now, privacy)).tables.find((t) => t.id === 'c10')!;
  const row = (t: AggTable, funcion: string) => {
    const r = t.rows.find((x) => x.funcion === funcion)!;
    return [r.personas, r.veces];
  };

  beforeAll(async () => {
    h = await E2EHarness.create();
    analytics = h.app.get(MarketingAnalyticsService, { strict: false });
    cardId = (await h.prisma.card.findFirstOrThrow({ select: { id: true } })).id;
  });

  afterAll(async () => {
    if (!h) return;
    await h.prisma.shipmentRequest.deleteMany({ where: { id: { in: shipmentIds } } });
    await h.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    await h.prisma.sealedRestockSubscription.deleteMany({ where: { email: { contains: RUN } } });
    await h.prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await h.prisma.listPasteDailyCount.deleteMany({ where: { day: { in: pasteDays } } });
    await h.close();
  });

  // ──────────────────────────────── Contador (criterios 2-5) ────────────────────────────────

  const today = () => new Date(`${toMexicoCityDateKey(new Date())}T00:00:00.000Z`);
  const counted = async () => (await h.prisma.listPasteDailyCount.findUnique({ where: { day: today() } }))?.count ?? 0;
  const paste = (ua: string | undefined, text: unknown = LIST) =>
    h.api('POST', '/decks-meta/paste', { json: { text }, headers: ua === undefined ? {} : { 'user-agent': ua } });
  /** El contador se escribe sin que la respuesta lo espere: se sondea hasta que llega a `n` (o 3 s). */
  const reaches = async (n: number) => {
    for (let i = 0; i < 60 && (await counted()) < n; i++) await new Promise((r) => setTimeout(r, 50));
    return counted();
  };

  it('(2) pegar una lista válida con navegador normal suma 1 al día CDMX', async () => {
    const before = await counted();
    const res = await paste(BROWSER);
    expect(res.status).toBe(200);
    expect(await reaches(before + 1)).toBe(before + 1);
  });

  it('(3) no suman: 422, cuerpo inválido, robot, User-Agent vacío o ausente, y el pegado del admin', async () => {
    const before = await counted();
    expect((await paste(BROWSER, 'hola mundo')).status).toBe(422);
    expect((await paste(BROWSER, 5)).status).toBe(400);
    expect((await paste('Googlebot/2.1')).status).toBe(200);
    expect((await paste('')).status).toBe(200);
    expect((await paste(undefined)).status).toBe(200);
    const admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const slug = `c10-${RUN}`;
    try {
      const curated = await h.api('POST', '/admin/decks-meta', { token: admin, json: { slug, name: 'c10', listText: LIST }, headers: { 'user-agent': BROWSER } });
      expect(curated.status).toBe(201);
      await new Promise((r) => setTimeout(r, 300));
      expect(await counted()).toBe(before);
    } finally {
      await h.prisma.metaDeckCard.deleteMany({ where: { list: { deck: { slug } } } });
      await h.prisma.metaDeckList.deleteMany({ where: { deck: { slug } } });
      await h.prisma.metaDeck.deleteMany({ where: { slug } });
    }
  });

  it('(3) un 429 no suma', async () => {
    const before = await counted();
    process.env.E2E_ENABLE_THROTTLER = 'true';
    const statuses: number[] = [];
    try {
      for (let i = 0; i < 25; i++) statuses.push((await paste(BROWSER)).status);
    } finally {
      delete process.env.E2E_ENABLE_THROTTLER;
    }
    const ok = statuses.filter((s) => s === 200).length;
    expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
    expect(ok + statuses.filter((s) => s === 429).length).toBe(25);
    await reaches(before + ok);
    await new Promise((r) => setTimeout(r, 300));
    expect(await counted()).toBe(before + ok);
  });

  it('(4) con el contador fallando, la respuesta es idéntica en código y cuerpo', async () => {
    const good = await paste(BROWSER);
    const spy = jest.spyOn(h.prisma.listPasteDailyCount, 'upsert').mockRejectedValue(new Error('db down') as never);
    try {
      const bad = await paste(BROWSER);
      expect([bad.status, bad.text]).toEqual([good.status, good.text]);
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('(4) con la fila del día bloqueada: las listas responden, el resto de la tienda también, y al soltar se suman todas', async () => {
    const before = await counted();
    let release!: () => void;
    let locked!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const ready = new Promise<void>((r) => (locked = r));
    const day = toMexicoCityDateKey(new Date());
    // Otra conexión retiene la fila (`FOR UPDATE`): la escritura del contador queda colgada.
    const blocker = new PrismaClient();
    const tx = blocker.$transaction(
      async (t) => {
        await t.$queryRawUnsafe(`SELECT 1 FROM "ListPasteDailyCount" WHERE "day" = '${day}'::date FOR UPDATE`);
        locked();
        await held;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
    try {
      await ready;
      const started = Date.now();
      for (let i = 0; i < 40; i++) expect((await paste(BROWSER)).status).toBe(200);
      expect((await h.api('GET', '/decks-meta')).status).toBe(200);
      expect(Date.now() - started).toBeLessThan(8_000);
      const waiting = await blocker.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE '%ListPasteDailyCount%'`;
      expect(waiting[0].n).toBe(1);
    } finally {
      release();
      await tx;
      await blocker.$disconnect();
    }
    expect(await reaches(before + 40)).toBe(before + 40);
  });

  it('(5) la tabla tiene solo `day` y `count`, y la migración deja la fila marca de hoy (CDMX) en 0', async () => {
    const cols = await h.prisma.$queryRaw<{ c: string }[]>`SELECT column_name::text AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'ListPasteDailyCount' ORDER BY ordinal_position`;
    expect(cols.map((x) => x.c)).toEqual(['day', 'count']);
    const sql = readFileSync(resolve(__dirname, '../../prisma/migrations/20270122000000_mkt_list_paste_daily_count/migration.sql'), 'utf8')
      .replace(/--.*$/gm, '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    const schema = `c10_${RUN}`;
    try {
      await h.prisma.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
      const rows = await h.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
        for (const s of sql) await tx.$executeRawUnsafe(s);
        return tx.$queryRawUnsafe<{ day: string; count: number }[]>(`SELECT to_char("day", 'YYYY-MM-DD') AS day, "count" FROM "ListPasteDailyCount"`);
      });
      expect(rows).toEqual([{ day: toMexicoCityDateKey(new Date()), count: 0 }]);
    } finally {
      await h.prisma.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    }
  });

  // ──────────────────────────────── La tabla (criterios 1, 6-12) ────────────────────────────────

  it('(6)(7) periodo anterior al primer dato ⇒ «No medido»; posterior sin actividad ⇒ 0; la fila de pegar nunca mide personas', async () => {
    const before = await c10({ week: '1999-W10' }, 'small_cells');
    expect(row(before, PASTE)).toEqual(['No se mide', 'No medido']);
    for (const f of PEOPLE_ROWS) expect([f, ...row(before, f)]).toEqual([f, 'No medido', 'No medido']);
    // Con un dato en cada fila (2034), 2036 ya está «iniciada» y sin actividad.
    await people(1, '2034-01-10', 'seed');
    const after = await c10({ week: '2036-W10' }, 'small_cells');
    expect(row(after, PASTE)).toEqual(['No se mide', 0]);
    for (const f of PEOPLE_ROWS) expect([f, ...row(after, f)]).toEqual([f, 0, f === WISH ? OWNER : 0]);
    expect(row(await c10({ week: '2036-W10' }, EXACT), WISH)).toEqual([0, 0]);
  });

  it('(6) el periodo que contiene el primer día del contador sale con cifra y con la nota de «incompleto»', async () => {
    const day = new Date('2000-06-07T00:00:00.000Z');
    pasteDays.push(day);
    await h.prisma.listPasteDailyCount.create({ data: { day, count: 3 } });
    try {
      const t = await c10({ week: '2000-W23' }, 'small_cells');
      expect(row(t, PASTE)).toEqual(['No se mide', 3]);
      expect(t.notes).toEqual([...NOTES, 'Listas pegadas: se cuentan desde el 07/06/2000; este periodo está incompleto.', SMALL_NOTE]);
      expect((await c10({ week: '2000-W24' }, 'small_cells')).notes).toEqual([...NOTES, SMALL_NOTE]);
    } finally {
      await h.prisma.listPasteDailyCount.delete({ where: { day } });
    }
  });

  it('(8) dos altas de deseos de una cuenta y dos avisos de sellado de un correo ⇒ 1 persona, 2 veces', async () => {
    const u = await user('dos');
    await wish(u.id, '2034-03-07');
    await wish(u.id, '2034-03-08', 'reverse_holo');
    await sealed(u.email!, '2034-03-07', mx('2034-03-09'));
    await sealed(u.email!, '2034-03-10');
    const t = await c10({ week: '2034-W10' }, EXACT);
    expect(row(t, WISH)).toEqual([1, 2]);
    expect(row(t, SEALED)).toEqual([1, 2]);
    expect(t.notes).toEqual([...NOTES, EXACT_NOTE]);
  });

  it('(9) pedido + retiro de un cliente e invitado con su correo = 1 persona; paquetería y no entregado no cuentan', async () => {
    const u = await user('recoge');
    const own = await order({ userId: u.id });
    await shipment('2034-04-04', { orderId: own.id });
    await shipment('2034-04-05', { userId: u.id });
    let t = await c10({ week: '2034-W14' }, EXACT);
    expect(row(t, PICKUP)).toEqual([1, 2]);
    const guest = await order({ guestEmail: u.email!.toUpperCase() });
    await shipment('2034-04-06', { orderId: guest.id });
    await shipment('2034-04-06', { userId: u.id, labelSource: 'manual' });
    await shipment('2034-04-06', { userId: u.id, status: 'enviado' });
    t = await c10({ week: '2034-W14' }, EXACT);
    expect(row(t, PICKUP)).toEqual([1, 3]);
    // Otro invitado, con otro correo, sí es otra persona.
    await shipment('2034-04-07', { orderId: (await order({ guestEmail: email('invitado') })).id });
    expect(row(await c10({ week: '2034-W14' }, EXACT), PICKUP)).toEqual([2, 4]);
  });

  it('(10) con 4 personas: «< 5»/«oculta» fuera y 4 en la vista del dueño; con 5 se publican ambas', async () => {
    await people(4, '2034-05-02', 'umbral');
    const small = await c10({ week: '2034-W18' }, 'small_cells');
    const exact = await c10({ week: '2034-W18' }, EXACT);
    for (const f of PEOPLE_ROWS) {
      expect([f, ...row(small, f)]).toEqual([f, '< 5', f === WISH ? OWNER : 'oculta']);
      expect([f, ...row(exact, f)]).toEqual([f, 4, 4]);
    }
    await people(1, '2034-05-03', 'quinto');
    const five = await c10({ week: '2034-W18' }, 'small_cells');
    for (const f of PEOPLE_ROWS) expect([f, ...row(five, f)]).toEqual([f, 5, f === WISH ? OWNER : 5]);
  });

  it('(11) una semana oculta ⇒ su mes sale «oculta» en esa fila, aunque el mes tenga 5 o más', async () => {
    await people(6, '2034-06-07', 'mesA');
    await people(2, '2034-06-14', 'mesB');
    // Julio: dos semanas de 5 ⇒ el mes se publica.
    await people(5, '2034-07-05', 'mesC');
    await people(5, '2034-07-12', 'mesD');
    const june = await c10({ month: '2034-06' }, 'small_cells');
    for (const f of PEOPLE_ROWS) expect([f, ...row(june, f)]).toEqual([f, 'oculta', f === WISH ? OWNER : 'oculta']);
    for (const f of PEOPLE_ROWS) expect(row(await c10({ month: '2034-06' }, EXACT), f)).toEqual([8, 8]);
    const july = await c10({ month: '2034-07' }, 'small_cells');
    for (const f of PEOPLE_ROWS) expect([f, ...row(july, f)]).toEqual([f, 10, f === WISH ? OWNER : 10]);
  });

  it('(9) C10-Q2: los bordes de periodo son días CDMX en los deseos, y el primer dato de cada fila también', async () => {
    const at = (iso: string) => new Date(iso);
    const u = await user('borde');
    const ids = { shipment: '', userId: u.id };
    try {
      // Domingo 8-ene-1995 23:00 CDMX = lunes 9 05:00 UTC. Es el primer dato de las tres filas con persona.
      const sunday = at('1995-01-09T05:00:00.000Z');
      await h.prisma.wishlistItem.create({ data: { userId: u.id, cardId, finish: 'normal', maxPct: 10, createdAt: sunday } });
      await h.prisma.sealedRestockSubscription.create({ data: { email: u.email!, cardId, sealedCondition: 'mint', createdAt: sunday } });
      const s = await shipment('1995-01-08', { userId: u.id });
      ids.shipment = s.id;
      await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { deliveredAt: sunday } });
      const first = await c10({ week: '1995-W01' }, EXACT);
      for (const f of PEOPLE_ROWS) expect([f, ...row(first, f)]).toEqual([f, 1, 1]);
      // La semana siguiente (desde el lunes 9 00:00 CDMX) ya no lo cuenta, aunque en UTC sea día 9.
      const next = await c10({ week: '1995-W02' }, EXACT);
      for (const f of PEOPLE_ROWS) expect([f, ...row(next, f)]).toEqual([f, 0, 0]);
    } finally {
      await h.prisma.shipmentRequest.deleteMany({ where: { id: ids.shipment } });
      await h.prisma.sealedRestockSubscription.deleteMany({ where: { email: u.email! } });
      await h.prisma.wishlistItem.deleteMany({ where: { userId: ids.userId } });
    }
  });

  it('(1)(12) la pantalla `c` lista c1…c10 con sus columnas y filas en orden, igual en `aggregates` y export, sin datos de nadie', async () => {
    const admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const issued = await h.api('POST', '/admin/marketing/tokens', { token: admin, json: { label: `c10 ${RUN}` } });
    expect(issued.status).toBe(201);
    const token = issued.body.token as string;
    const id = issued.body.id as string;
    try {
      const periods = await h.api('GET', '/admin/marketing/periods', { token: admin });
      // USO-T1: datos REALES en la misma semana que se pide por HTTP; si no, «no sale ningún correo» no prueba nada.
      const monday = periods.body.lastClosedWeek.weekStart as string;
      await people(5, monday, 'fuga');
      const q = `pantalla=c&weekStart=${periods.body.lastClosedWeek.weekStart}`;
      const panel = await h.api('GET', `/admin/marketing/panel?${q}`, { token: admin });
      const agg = await h.api('GET', `/admin/marketing/aggregates?${q}`, { token });
      const csv = await h.api('GET', `/admin/marketing/export?${q}&format=csv`, { token: admin });
      expect([panel.status, agg.status, csv.status]).toEqual([200, 200, 200]);
      // El dueño (exacto) y el analista ven la semana sembrada, no una vacía.
      for (const f of PEOPLE_ROWS) expect(row((panel.body.tables as AggTable[])[9], f)[0]).toBeGreaterThanOrEqual(5);
      for (const f of PEOPLE_ROWS) expect(row((agg.body.tables as AggTable[])[9], f)[0]).toBeGreaterThanOrEqual(5);
      expect(row((agg.body.tables as AggTable[])[9], WISH)[1]).toBe(OWNER);
      expect(csv.text).toContain(OWNER);
      for (const body of [panel.body, agg.body]) {
        expect(body.tables.map((t: AggTable) => t.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10']);
        const t = body.tables[9] as AggTable;
        expect([t.title, t.source, t.measured]).toEqual(['Uso de funciones', 'mixed', true]);
        expect(t.columns.map((c) => [c.key, c.labelEs, c.kind])).toEqual([
          ['funcion', 'Función', 'text'],
          ['personas', 'Personas', 'count'],
          ['veces', 'Veces', 'count'],
        ]);
        expect(t.rows.map((r) => r.funcion)).toEqual([PASTE, WISH, SEALED, PICKUP]);
      }
      expect(csv.text).toContain('[c10] Uso de funciones');
      expect(csv.text).toContain(PICKUP);
      const seeded = JSON.stringify([await c10({ week: '2034-W14' }, EXACT), await c10({ month: '2034-06' }, 'small_cells')]);
      const everything = (panel.text + agg.text + csv.text + seeded).toLowerCase();
      for (const secret of [...emails, ...userIds, `marcaunico${RUN}`]) expect(everything).not.toContain(secret.toLowerCase());
    } finally {
      await h.prisma.marketingAccessLog.deleteMany({ where: { tokenId: id } });
      await h.prisma.marketingApiToken.deleteMany({ where: { id } });
    }
  });
});
