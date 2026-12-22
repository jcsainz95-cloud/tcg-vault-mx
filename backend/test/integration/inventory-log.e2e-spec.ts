/**
 * inventory-log.e2e-spec.ts — §BITACORA lote 1 (API_CONTRACT_BITACORA) contra la app REAL y Postgres real.
 * `GET /admin/reports/inventory-log.csv`: BI-1, 2, 4, 5 y 8 a 15 (BI-3/6/7 tienen sus unitarias en `test/inventory-log.spec.ts`).
 * Mutaciones que deben ponerlo rojo: filtrar por dueño o estado; no leer las líneas sustituidas; seleccionar `note` o el correo;
 * quitar `@Roles`/`@Throttle`/`ActorThrottlerGuard`; quitar el turno o no soltarlo; no contar líneas; releer toda la historia con fechas;
 * tragar el error de la bitácora; una consulta por pieza o por cajón. (Contar DESPUÉS de leer solo lo caza la unitaria.)
 */
import { randomBytes } from 'crypto';
import * as http from 'http';
import * as argon2 from 'argon2';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { AuditService } from '../../src/modules/audit/audit.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { E2EHarness } from './helpers/e2e-app';

const RUN = randomBytes(3).toString('hex');
const L = RUN.replace(/\d/g, (c) => 'ghijklmnop'[Number(c)]); // solo letras: el azar no puede parecer un número de carta
const NAME = `Zzbitespin${L}`;
const PASSWORD = 'Bitacora123!';
const PII = {
  name: `Zzcliente Secreto ${L}`,
  email: `zz-bit-${RUN}@example.test`,
  phone: '5599887766',
  street: `Calle Zzsecreta ${L} 123`,
};
const NOTE = `nota ${PII.name} ${PII.email} ${PII.phone} ${PII.street}`;

let h: E2EHarness;
let admin: string;
let operator: string;
let customer: string;
let supplier: string;
let adminId: string;
let clientId: string;
let setId: string;
let drawer1: string;
let drawer2: string;
const itemIds: string[] = [];
const cardIds: string[] = [];
const orderIds: string[] = [];
let sellRequestId: string;
let seq = 0;

const at = (iso: string) => new Date(iso);
const download = (query: string, token: string | undefined = admin) => h.api('GET', `/admin/reports/inventory-log.csv${query}`, { token });
const parse = (body: string): Record<string, string>[] => {
  const lines = body.replace(/^\ufeff/, '').split('\r\n').filter(Boolean);
  const cells = (l: string) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"'));
  const [head, ...rest] = lines.map(cells);
  return rest.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
};
const rowsOf = async (query: string) => {
  const r = await download(query);
  expect(r.status).toBe(200);
  return parse(r.text);
};
const exportsLogged = () => h.prisma.auditLog.count({ where: { action: 'inventory.log_exported' } });
const folio = (k: string) => `BIT-${RUN}-${k}`;

async function mkCard(name: string, number: string) {
  const c = await h.prisma.card.create({ data: { externalId: `bit-${RUN}-${seq++}`, setId, name, number } });
  cardIds.push(c.id);
  return c.id;
}
async function mkItem(k: string, cardId: string, over: Record<string, unknown> = {}, movements: Record<string, unknown>[] = [{}]) {
  const item = await h.prisma.inventoryItem.create({
    data: { folio: folio(k), cardId, productType: 'raw', rawCondition: 'NM', acquisitionType: 'compra', createdAt: at('2021-04-01T18:00:00Z'), ...over } as never,
  });
  itemIds.push(item.id);
  for (const m of movements) {
    await h.prisma.inventoryMovement.create({
      data: { itemId: item.id, reason: 'alta', toStatus: 'in_stock', actorUserId: adminId, note: NOTE, createdAt: at('2021-04-01T18:00:00Z'), ...m } as never,
    });
  }
  return item;
}
async function mkOrder(n: number, status: string, itemId: string, over: Record<string, unknown> = {}, orderOver: Record<string, unknown> = {}) {
  const o = await h.prisma.order.create({
    data: {
      userId: clientId, orderNumber: `TCG-BIT-${RUN}-${n}`, status, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP',
      subtotalCents: 7900, processingFeeCents: 0, ivaCents: 0, totalCents: 7900, createdAt: at(`2021-04-1${n}T18:00:00Z`), ...orderOver,
    } as never,
  });
  orderIds.push(o.id);
  await h.prisma.orderItem.create({ data: { orderId: o.id, inventoryItemId: itemId, cardSnapshot: {}, unitPriceCents: 7900, ...over } });
}

beforeAll(async () => {
  h = await E2EHarness.create();
  admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
  operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
  customer = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
  adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
  const passwordHash = await argon2.hash(PASSWORD);
  // La tienda aliada solo inicia sesión si tiene su ficha ACTIVA (`SUPPLIER_SUSPENDED` si no).
  await h.prisma.user.create({
    data: {
      email: `bit-sup-${RUN}@e2e.local`, name: 'Zz Aliada', role: 'supplier', emailVerified: true, passwordHash,
      supplier: { create: { email: `bit-sup-${RUN}@e2e.local`, businessName: 'Zz Aliada', status: 'active' } },
    } as never,
  });
  supplier = await h.login(`bit-sup-${RUN}@e2e.local`, PASSWORD);
  clientId = (
    await h.prisma.user.create({
      data: {
        email: PII.email, name: PII.name, phone: PII.phone, role: 'customer', emailVerified: true,
        addresses: { create: { recipientName: PII.name, line1: PII.street, city: 'CDMX', state: 'CDMX', postalCode: '01000', phone: PII.phone } },
      } as never,
    })
  ).id;
  setId = (await h.prisma.cardSet.create({ data: { externalId: `bit-${RUN}`, name: `Zz Set ${L}` } })).id;
  const drawer = async (slot: string) =>
    (await h.prisma.vaultLocation.create({ data: { zone: 'platform_stock', box: `BIT-${RUN}`, row: '1', slot, label: `Cajón BIT ${L} ${slot}` } })).id;
  drawer1 = await drawer('1');
  drawer2 = await drawer('2');
});

afterAll(async () => {
  await h.prisma.shipmentRequest.deleteMany({ where: { userId: clientId } });
  await h.prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await h.prisma.inventoryItem.deleteMany({ where: { id: { in: itemIds } } });
  await h.prisma.sellRequest.deleteMany({ where: { userId: clientId } });
  await h.prisma.supplyPurchase.deleteMany({ where: { cardId: { in: cardIds } } });
  await h.prisma.supplyOffer.deleteMany({ where: { request: { cardId: { in: cardIds } } } });
  await h.prisma.supplyRequest.deleteMany({ where: { cardId: { in: cardIds } } });
  await h.prisma.card.deleteMany({ where: { id: { in: cardIds } } });
  await h.prisma.supplier.deleteMany({ where: { email: { in: [`bit-${RUN}@example.test`, `bit-sup-${RUN}@e2e.local`] } } });
  await h.prisma.user.deleteMany({ where: { email: `bit-sup-${RUN}@e2e.local` } });
  await h.prisma.cardSet.deleteMany({ where: { id: setId } });
  await h.prisma.vaultLocation.deleteMany({ where: { box: `BIT-${RUN}` } });
  await h.prisma.user.deleteMany({ where: { id: clientId } });
  await h?.close();
});

describe('§BITACORA — historial de piezas', () => {
  let chespin: string;

  beforeAll(async () => {
    chespin = await mkCard(NAME, '058');
    // A: compra a cliente aprobada y sin pagar, sin cajón.
    const sr = await h.prisma.sellRequest.create({ data: { userId: clientId, status: 'aprobada' } });
    sellRequestId = sr.id;
    const line = await h.prisma.sellRequestItem.create({ data: { sellRequestId, cardId: chespin, productType: 'raw', finish: 'normal' } as never });
    await mkItem('A', chespin, { sourceSellRequestItemId: line.id, acquisitionType: 'buylist' }, [{ reason: 'buylist_convert' }]);
    // B: vendida, de un cliente; dos pedidos (uno no pagado y uno pagado) y un envío.
    const b = await mkItem('B', chespin, { ownerType: 'customer', ownerUserId: clientId, status: 'shipped' }, [
      {},
      { reason: 'settle', fromStatus: 'reserved', toStatus: 'in_custody', actorUserId: null, createdAt: at('2021-04-13T18:00:00Z') },
      { reason: 'withdrawal', actorUserId: clientId, createdAt: at('2021-04-14T18:00:00Z') },
    ]);
    await mkOrder(1, 'failed', b.id);
    await mkOrder(2, 'settled', b.id, {}, { settledAt: at('2021-04-16T04:30:00Z') }); // 23:30 del 15 en México (abril de 2021 aún tenía horario de verano)
    await h.prisma.shipmentRequest.create({
      data: { userId: clientId, status: 'enviado', addressSnapshot: { line1: PII.street, recipientName: PII.name, phone: PII.phone }, shippingFeeCents: 0, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', items: { create: { inventoryItemId: b.id } } } as never,
    });
    // C: sustituida en la línea por la copia D.
    const c = await mkItem('C', chespin, { status: 'lost' });
    const d = await mkItem('D', chespin, { status: 'in_custody' });
    await mkOrder(3, 'settled', d.id, { replacedInventoryItemId: c.id, unitPriceCents: 6810 }, { settledAt: at('2021-04-13T18:00:00Z'), priceConvention: 'IVA_EXCLUSIVE' });
    // E: acuerdo de tienda aliada, con un cambio de cajón. F: sin movimientos.
    const sup = await h.prisma.supplier.create({ data: { email: `bit-${RUN}@example.test`, businessName: 'Zz Aliada', status: 'active' } });
    const req = await h.prisma.supplyRequest.create({ data: { cardId: chespin, qtyWanted: 1, pctBps: 7000, expiresAt: new Date(Date.now() + 86400_000), createdById: 'x' } });
    const offer = await h.prisma.supplyOffer.create({ data: { requestId: req.id, supplierId: sup.id, qty: 1, condition: 'NM', unitCents: 100, status: 'accepted', expiresAt: new Date(Date.now() + 86400_000) } });
    const purchase = await h.prisma.supplyPurchase.create({ data: { offerId: offer.id, supplierId: sup.id, requestId: req.id, cardId: chespin, finish: 'normal', qty: 1, agreedUnitCents: 100, pickupDueAt: new Date(Date.now() + 86400_000) } });
    await mkItem('E', chespin, { supplyPurchaseId: purchase.id, locationId: drawer2 }, [
      { toLocationId: drawer1 },
      { reason: 'move', fromLocationId: drawer1, toLocationId: drawer2, createdAt: at('2021-04-02T18:00:00Z') },
    ]);
    await mkItem('F', chespin, { locationId: drawer1 }, []);
    // Otra carta que NO debe salir.
    await mkItem('X', await mkCard(`Zzotra${L}`, '058'));
  });

  it('BI-1: «nombre número» sin fechas trae todas las piezas de esa carta, con alta, autor y pedidos', async () => {
    const rows = await rowsOf(`?card=${encodeURIComponent(`${NAME.toLowerCase()} 58`)}`);
    expect([...new Set(rows.map((r) => r['Folio de la pieza']))].sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'F'].map(folio));
    expect(rows).toHaveLength(9);
    for (const r of rows) expect([r.Carta, r['Número']]).toEqual([NAME, '058']);
    const sold = rows.filter((r) => r['Folio de la pieza'] === folio('B'));
    expect(sold.map((r) => [r.Movimiento, r['Quién'], r.Rol])).toEqual([
      ['Alta', E2E_USERS.admin.name, 'Súper-admin'],
      ['Venta cobrada', 'Sistema', ''],
      ['Retiro de bóveda', 'Cliente', 'Cliente'],
    ]);
    expect(sold[0]['Dada de alta por']).toBe(E2E_USERS.admin.name);
    expect(sold[0]['Dueño']).toBe('Cliente');
    expect(rows.find((r) => r['Folio de la pieza'] === folio('F'))!.Movimiento).toBe('Sin movimientos registrados');
    const e = rows.find((r) => r['Folio de la pieza'] === folio('E'))!;
    expect([e['Cómo se dio de alta'], e['Dónde está la compra']]).toEqual(['Compra a tienda aliada', 'Acuerdos (Acordado: por entregar)']);
    expect(await rowsOf(`?card=${encodeURIComponent(`${NAME} 59`)}`)).toEqual([]);
  });

  it('folio exacto sin distinguir mayúsculas; los comodines no cuentan', async () => {
    expect((await rowsOf(`?folio=${folio('A').toLowerCase()}`)).map((r) => r['Folio de la pieza'])).toEqual([folio('A')]);
    expect(await rowsOf(`?folio=${encodeURIComponent(`BIT-${RUN}-%`)}`)).toEqual([]);
    expect(await rowsOf(`?folio=${encodeURIComponent(`BIT-${RUN}-_`)}`)).toEqual([]);
  });

  it('BI-2: convertida de buylist sin pagar ⇒ id completo y «Por pagar», y ese id la encuentra en el panel', async () => {
    const [r] = await rowsOf(`?folio=${folio('A')}`);
    expect([r['Cómo se dio de alta'], r['Folio de la compra'], r['Dónde está la compra']]).toEqual(['Compra a cliente (buylist)', sellRequestId, 'Pestaña «Por pagar» (aprobada)']);
    const found = await h.api<{ data: { id: string }[] }>('GET', `/admin/buylist?q=${r['Folio de la compra']}`, { token: admin });
    expect(found.status).toBe(200);
    expect(found.body.data.map((x) => x.id)).toEqual([sellRequestId]);
  });

  it('BI-4: dos pedidos con estado, fecha de pago o «creado»; IVA aparte; la sustituida lo dice; y el envío', async () => {
    const [b] = await rowsOf(`?folio=${folio('B')}`);
    expect(b.Pedidos).toBe(`TCG-BIT-${RUN}-1 · no pagado · creado 2021-04-11 · MX$79.00; TCG-BIT-${RUN}-2 · pagado · 2021-04-15 · MX$79.00`);
    expect(b['Envíos']).toMatch(/^ENV-\d{6,} · En tránsito$/);
    expect((await rowsOf(`?folio=${folio('C')}`))[0].Pedidos).toBe(`TCG-BIT-${RUN}-3 · pagado · 2021-04-13 · MX$68.10 + IVA · sustituida`);
    expect((await rowsOf(`?folio=${folio('D')}`))[0].Pedidos).toBe(`TCG-BIT-${RUN}-3 · pagado · 2021-04-13 · MX$68.10 + IVA`);
  });

  it('BI-5: ni nombre, correo, teléfono, dirección ni la nota salen en el archivo', async () => {
    const r = await download(`?card=${NAME}`);
    expect(r.status).toBe(200);
    for (const secret of [PII.name, PII.email, PII.phone, PII.street, 'Zzcliente', 'nota ', clientId]) expect(r.text).not.toContain(secret);
  });

  it('BI-12: buylist sin cajón ⇒ «Sin ubicación»; el cambio de lugar muestra ambas etiquetas, nunca el id', async () => {
    const [a] = await rowsOf(`?folio=${folio('A')}`);
    expect(a['Ubicación actual']).toBe('Sin ubicación');
    const r = await download(`?folio=${folio('E')}`);
    const move = parse(r.text).find((x) => x.Movimiento === 'Cambio de lugar')!;
    expect([move['Ubicación anterior'], move['Ubicación nueva'], move['Ubicación actual']]).toEqual([`Cajón BIT ${L} 1`, `Cajón BIT ${L} 2`, `Cajón BIT ${L} 2`]);
    for (const id of [drawer1, drawer2]) expect(r.text).not.toContain(id);
  });

  it('cabeceras del archivo; con fechas solo el rango y el alta sale del primer movimiento', async () => {
    const r = await download('?from=2021-04-13&to=2021-04-14');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toBe('attachment; filename="historial-piezas_2021-04-13_2021-04-14.csv"');
    expect(r.headers['cache-control']).toBe('no-store');
    const rows = parse(r.text).filter((x) => x['Folio de la pieza'].startsWith(`BIT-${RUN}-`));
    expect(rows.map((x) => [x.Movimiento, x['Cómo se dio de alta']])).toEqual([
      ['Venta cobrada', 'Alta manual o por lote'],
      ['Retiro de bóveda', 'Alta manual o por lote'],
    ]);
  });

  it('BI-8: operador, cliente y tienda aliada 403; sin sesión 401', async () => {
    const q = `?folio=${folio('A')}`;
    for (const token of [operator, customer, supplier]) expect((await download(q, token)).status).toBe(403);
    expect((await h.api('GET', `/admin/reports/inventory-log.csv${q}`)).status).toBe(401);
  });

  it('BI-9: sin filtros, 93 días o from>to ⇒ 400 con su campo', async () => {
    for (const q of ['', '?from=2021-01-01&to=2021-04-03', '?from=2021-04-02&to=2021-04-01', '?from=2021-04-01', '?card=ab&card=cd']) {
      const r = await download(q);
      expect([q, r.status, (r.body as any)?.error?.code]).toEqual([q, 400, 'VALIDATION_ERROR']);
      expect((r.body as any).error.details.field).toBeDefined();
    }
  });

  it('BI-9: 20,000 filas pasan; 20,001 ⇒ 422, sin archivo y sin rastro', async () => {
    const big = await mkItem('BIG', await mkCard(`Zzgrande${L}`, '1'), {}, []);
    await h.prisma.inventoryMovement.createMany({ data: Array.from({ length: 20_000 }, () => ({ itemId: big.id, reason: 'move' as const })) });
    expect(await rowsOf(`?folio=${folio('BIG')}`)).toHaveLength(20_000);
    await h.prisma.inventoryMovement.create({ data: { itemId: big.id, reason: 'move' } });
    const before = await exportsLogged();
    const r = await download(`?folio=${folio('BIG')}`);
    expect(r.status).toBe(422);
    expect((r.body as any).error).toMatchObject({ code: 'EXPORT_TOO_LARGE', details: { limit: 20000 } });
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(await exportsLogged()).toBe(before);
    await h.prisma.inventoryMovement.deleteMany({ where: { itemId: big.id } });
  }, 120_000);

  it('BI-10: cada descarga deja `inventory.log_exported`; si no se puede escribir, no hay archivo', async () => {
    const before = await exportsLogged();
    await rowsOf(`?folio=${folio('A')}`);
    expect(await exportsLogged()).toBe(before + 1);
    const last = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'inventory.log_exported' }, orderBy: { createdAt: 'desc' } });
    expect(last).toMatchObject({ actorUserId: adminId, entityType: 'InventoryReport', after: { from: null, to: null, card: null, folio: folio('A'), rows: 1 } });
    const spy = jest.spyOn(h.app.get(AuditService), 'log').mockRejectedValueOnce(new Error('sin bitácora'));
    try {
      const r = await download(`?folio=${folio('A')}`);
      expect(r.status).toBe(500);
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(r.text).not.toContain(folio('A'));
    } finally {
      spy.mockRestore();
    }
  });

  it('BI-11: el número de consultas no depende de cuántas piezas salgan', async () => {
    const prisma = h.app.get(PrismaService) as unknown as { $use: (f: (p: unknown, next: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void };
    let counting = false;
    let queries = 0;
    prisma.$use(async (p, next) => {
      if (counting) queries++;
      return next(p);
    });
    const count = async (q: string) => {
      queries = 0;
      counting = true;
      const rows = await rowsOf(q);
      counting = false;
      return { queries, rows: rows.length };
    };
    for (const range of ['', '&from=2021-04-01&to=2021-04-30']) {
      const one = await count(`?folio=${folio('A')}${range}`);
      const many = await count(`?card=${NAME}${range}`);
      expect(many.rows).toBeGreaterThan(one.rows * 5);
      expect(one.queries).toBeGreaterThan(0);
      expect(many.queries).toBe(one.queries);
    }
  });

  /** Cuenta lo que se lee de piezas, movimientos y líneas (modelo o SQL crudo) mientras `on` esté encendido. */
  const probe = { on: false, queries: 0, movementRows: 0, raw: [] as number[] };
  let probed = false;
  const startProbe = () => {
    if (!probed) {
      probed = true;
      const prisma = h.app.get(PrismaService) as unknown as {
        $use: (f: (p: { model?: string; action: string }, next: (p: unknown) => Promise<unknown>) => Promise<unknown>) => void;
      };
      prisma.$use(async (p, next) => {
        const out = await next(p);
        if (probe.on) {
          if (p.model === 'InventoryMovement' || p.model === 'InventoryItem') probe.queries++;
          if (p.model === 'InventoryMovement' && p.action === 'findMany') probe.movementRows += (out as unknown[]).length;
          if (p.action === 'queryRaw') probe.raw.push((out as unknown[]).length);
        }
        return out;
      });
    }
    Object.assign(probe, { on: true, queries: 0, movementRows: 0, raw: [] });
  };

  /** Detiene la próxima escritura del rastro (la descarga se queda «en curso») hasta llamar a `release`. */
  const holdNextAudit = (fail = false) => {
    const audit = h.app.get(AuditService);
    const real = audit.log.bind(audit);
    let release!: () => void;
    let arrived!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const inside = new Promise<void>((r) => (arrived = r));
    const spy = jest.spyOn(audit, 'log').mockImplementationOnce(async (entry) => {
      arrived();
      await gate;
      if (fail) throw new Error('sin bitácora');
      return real(entry);
    });
    return { release, inside, spy };
  };
  const q = () => `?folio=${folio('A')}`;

  it('BI-13: la 2.ª simultánea ⇒ 429 EXPORT_BUSY sin leer ni dejar rastro; terminada la 1.ª ⇒ 200', async () => {
    const hold = holdNextAudit();
    try {
      const first = download(q());
      await hold.inside;
      const before = await exportsLogged();
      startProbe();
      const second = await download(q());
      probe.on = false;
      expect(second.status).toBe(429);
      expect(second.body).toEqual({ error: { code: 'EXPORT_BUSY', message: expect.any(String), details: { retryAfterSeconds: 10 } } });
      expect(second.headers['retry-after']).toBe('10');
      expect(second.headers['content-disposition']).toBeUndefined();
      expect(probe.queries).toBe(0);
      expect(hold.spy).toHaveBeenCalledTimes(1);
      expect(await exportsLogged()).toBe(before);
      // Lo inválido sigue siendo 400 aun con el turno tomado.
      expect((await download('')).status).toBe(400);
      hold.release();
      expect((await first).status).toBe(200);
      expect((await download(q())).status).toBe(200);
    } finally {
      hold.release();
      hold.spy.mockRestore();
    }
  });

  it('BI-13: si la 1.ª falla (500 o 422) el turno se suelta', async () => {
    const hold = holdNextAudit(true);
    try {
      const first = download(q());
      await hold.inside;
      expect((await download(q())).status).toBe(429);
      hold.release();
      expect((await first).status).toBe(500);
      expect((await download(q())).status).toBe(200);
    } finally {
      hold.release();
      hold.spy.mockRestore();
    }
  });

  it('BI-13: cortar la conexión no abre otro turno mientras la 1.ª sigue trabajando, y luego no queda tomado', async () => {
    const hold = holdNextAudit();
    try {
      const base = (h as unknown as { baseUrl: string }).baseUrl;
      const req = http.get(`${base}/admin/reports/inventory-log.csv${q()}`, { headers: { authorization: `Bearer ${admin}` } });
      req.on('error', () => undefined);
      await hold.inside;
      req.destroy();
      await new Promise((r) => setTimeout(r, 100));
      expect((await download(q())).status).toBe(429);
      hold.release();
      await new Promise((r) => setTimeout(r, 100));
      expect((await download(q())).status).toBe(200);
    } finally {
      hold.release();
      hold.spy.mockRestore();
    }
  });

  it('BI-14: de 100 movimientos fuera del rango se lee 1', async () => {
    const old = await mkItem('OLD', await mkCard(`Zzvieja${L}`, '1'), {}, []);
    await h.prisma.inventoryMovement.createMany({
      data: Array.from({ length: 100 }, (_, i) => ({ itemId: old.id, reason: i ? ('move' as const) : ('alta' as const), createdAt: new Date(Date.UTC(2020, 0, 1, 12, i)) })),
    });
    await h.prisma.inventoryMovement.create({ data: { itemId: old.id, reason: 'move', createdAt: at('2022-06-15T18:00:00Z') } });
    startProbe();
    const rows = await rowsOf(`?folio=${folio('OLD')}&from=2022-06-15&to=2022-06-15`);
    probe.on = false;
    expect(rows.map((r) => [r.Movimiento, r['Cómo se dio de alta']])).toEqual([['Cambio de lugar', 'Alta manual o por lote']]);
    expect(probe.movementRows).toBe(1); // el del rango
    expect(probe.raw).toEqual([1]); // y SOLO el primero de la historia
  });

  it('BI-14: 20,001 líneas de pedido (propias y sustituidas) o de envío ⇒ 422 sin archivo ni rastro', async () => {
    const card = await mkCard(`Zzlineas${L}`, '1');
    const item = await mkItem('LIN', card);
    const other = await mkItem('LIN2', card);
    const order = await h.prisma.order.create({
      data: { userId: clientId, orderNumber: `TCG-BIT-${RUN}-L`, status: 'pending', priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP', subtotalCents: 1, processingFeeCents: 0, ivaCents: 0, totalCents: 1 } as never,
    });
    orderIds.push(order.id);
    const lines = (n: number, over: Record<string, unknown>) =>
      h.prisma.orderItem.createMany({ data: Array.from({ length: n }, () => ({ orderId: order.id, inventoryItemId: item.id, cardSnapshot: {}, unitPriceCents: 1, ...over })) });
    await lines(10_000, {});
    await lines(10_001, { inventoryItemId: other.id, replacedInventoryItemId: item.id });
    const tooLarge = async () => {
      const before = await exportsLogged();
      startProbe();
      const r = await download(`?folio=${folio('LIN')}`);
      probe.on = false;
      expect(r.status).toBe(422);
      expect((r.body as any).error).toMatchObject({ code: 'EXPORT_TOO_LARGE', details: { limit: 20000 } });
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(probe.movementRows).toBe(0);
      expect(await exportsLogged()).toBe(before);
    };
    await tooLarge();
    await h.prisma.orderItem.deleteMany({ where: { orderId: order.id } });
    const shipment = await h.prisma.shipmentRequest.create({
      data: { userId: clientId, status: 'cancelado', addressSnapshot: {}, shippingFeeCents: 0, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP' } as never,
    });
    await h.prisma.shipmentItem.createMany({ data: Array.from({ length: 20_001 }, () => ({ shipmentRequestId: shipment.id, inventoryItemId: item.id })) });
    await tooLarge();
    await h.prisma.shipmentRequest.delete({ where: { id: shipment.id } });
    expect((await download(`?folio=${folio('LIN')}`)).status).toBe(200);
  }, 120_000);

  it('BI-15: caracteres de control en card/folio y años fuera de 2000–2099 ⇒ 400, nunca 500', async () => {
    for (const query of ['?card=ab%00', '?card=%00%00', '?folio=%00', '?folio=INV%001', '?card=chespin&from=2026-01-01&to=9999-12-31', '?card=chespin&from=0001-01-01&to=2026-01-01', '?from=9999-12-31&to=9999-12-31', '?folio=x&from=1999-12-31&to=2000-01-01']) {
      const r = await download(query);
      expect([query, r.status, (r.body as any)?.error?.code]).toEqual([query, 400, 'VALIDATION_ERROR']);
    }
  });

  it('BI-8: la sexta descarga en un minuto ⇒ 429, aun rotando X-Forwarded-For', async () => {
    const prev = process.env.E2E_ENABLE_THROTTLER;
    process.env.E2E_ENABLE_THROTTLER = 'true';
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const r = await h.api('GET', `/admin/reports/inventory-log.csv?folio=${folio('A')}`, { token: admin, headers: { 'x-forwarded-for': `203.0.113.${i + 1}` } });
        statuses.push(r.status);
        // El 429 del límite por minuto NO es `EXPORT_BUSY`: el panel solo reintenta ése.
        if (r.status === 429) expect((r.body as any).error.code).toBe('RATE_LIMITED');
      }
      expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
    } finally {
      if (prev === undefined) delete process.env.E2E_ENABLE_THROTTLER;
      else process.env.E2E_ENABLE_THROTTLER = prev;
    }
  });
});
