/**
 * §BITACORA lote 1 (API_CONTRACT_BITACORA) — unitarias: BI-3, BI-5, BI-6, BI-7, BI-9, BI-10, BI-11 (columnas) y BI-12.
 */
import { MovementReason, Role, SellRequestStatus } from '@prisma/client';
import {
  buildInventoryLogCsv,
  formatMxn,
  howCreated,
  INVENTORY_LOG_HEADERS,
  mxDateTime,
} from '../src/modules/admin/inventory-log/inventory-log.csv';
import { parseInventoryLogQuery } from '../src/modules/admin/inventory-log/inventory-log.params';
import { INVENTORY_LOG_MAX_ROWS, InventoryLogService } from '../src/modules/admin/inventory-log/inventory-log.service';
import type { InventoryLogData, LogItem, LogMovement } from '../src/modules/admin/inventory-log/inventory-log.types';

const COLUMNS = [
  'Folio de la pieza', 'Carta', 'Número', 'Set', 'Acabado', 'Idioma', 'Condición', 'Dueño', 'Estado actual', 'Ubicación actual', 'Fecha de alta',
  'Cómo se dio de alta', 'Dada de alta por', 'Folio de la compra', 'Dónde está la compra', 'Pedidos', 'Envíos', 'Fecha',
  'Hora (CDMX)', 'Movimiento', 'Estado anterior', 'Estado nuevo', 'Ubicación anterior', 'Ubicación nueva', 'Quién', 'Rol',
];

const item = (over: Partial<LogItem> = {}): LogItem => ({
  id: 'i1', folio: 'INV-1', productType: 'raw', rawCondition: 'NM', sealedCondition: null, gradingCompany: null, gradeValue: null,
  finish: 'reverse_holo', language: 'en', ownerType: 'platform', status: 'listed', createdAt: new Date('2026-12-01T18:00:00Z'),
  source: null, sourceSellRequestItemId: null, supplyPurchaseId: null, sealedProductName: null,
  card: { name: 'Chespín', number: '058', set: { name: 'Set Uno' } }, sealedProduct: null, location: null, ...over,
});
const mov = (over: Partial<LogMovement> = {}): LogMovement => ({
  itemId: 'i1', createdAt: new Date('2026-12-01T18:00:00Z'), reason: 'alta', fromStatus: null, toStatus: 'in_stock', fromLocationId: null, toLocationId: null, actorUserId: 'adm', ...over,
});
const data = (over: Partial<InventoryLogData> = {}): InventoryLogData => ({
  items: [item()], movements: [mov()], locations: [], sellLines: [], purchases: [], orderLines: [], shipmentLines: [],
  users: [{ id: 'adm', name: 'Persona Admin', role: Role.super_admin }], ...over,
});
/** Lector CSV mínimo (todas las celdas van entre comillas). */
const parse = (body: string): Record<string, string>[] => {
  const lines = body.replace(/^\ufeff/, '').split('\r\n').filter(Boolean);
  const cells = (l: string) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map((m) => m[1].replace(/""/g, '"'));
  const [head, ...rest] = lines.map(cells);
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};
const rows = (d: InventoryLogData) => parse(buildInventoryLogCsv(d).body);
const errorOf = (fn: () => unknown): any => {
  try {
    fn();
  } catch (e: any) {
    return { status: e.getStatus?.(), code: e.code, field: e.details?.field };
  }
  return null;
};

describe('BI-9 — validación de parámetros', () => {
  const bad = (q: Record<string, unknown>, field: string) =>
    expect(errorOf(() => parseInventoryLogQuery(q))).toEqual({ status: 400, code: 'VALIDATION_ERROR', field });

  it('sin filtros ⇒ 400', () => bad({}, 'from'));
  it('from sin to, o to sin from ⇒ 400 (también con card)', () => {
    bad({ from: '2026-12-01' }, 'to');
    bad({ to: '2026-12-01', card: 'chespin' }, 'from');
  });
  it('92 días pasa; 93 ⇒ 400 sin card ni folio', () => {
    expect(parseInventoryLogQuery({ from: '2026-09-01', to: '2026-12-01' })).toEqual({ from: '2026-09-01', to: '2026-12-01' });
    bad({ from: '2026-09-01', to: '2026-12-02' }, 'to');
  });
  it('con card o folio no hay máximo de días y las fechas son opcionales', () => {
    expect(parseInventoryLogQuery({ from: '2025-01-01', to: '2026-12-01', card: ' chespin 058 ' })).toEqual({ from: '2025-01-01', to: '2026-12-01', card: 'chespin 058' });
    expect(parseInventoryLogQuery({ folio: 'INV-1' })).toEqual({ folio: 'INV-1' });
  });
  it('from > to, fecha imposible o mal formada ⇒ 400', () => {
    bad({ from: '2026-12-02', to: '2026-12-01' }, 'from');
    bad({ from: '2026-02-30', to: '2026-03-01' }, 'from');
    bad({ from: '2026-12-01', to: 'ayer' }, 'to');
  });
  it('card de 2 a 80 caracteres; repetido (arreglo) o folio larguísimo ⇒ 400', () => {
    bad({ card: 'a' }, 'card');
    bad({ card: 'a'.repeat(81) }, 'card');
    bad({ card: ['ab', 'cd'] }, 'card');
    bad({ folio: 'x'.repeat(65) }, 'folio');
  });
  it('BI-15: caracteres de control en card o folio ⇒ 400 con su campo', () => {
    for (const ch of ['\u0000', '\u0007', '\n', '\u007f', '\u0085']) {
      bad({ card: `ab${ch}cd` }, 'card');
      bad({ folio: `INV${ch}1` }, 'folio');
    }
    bad({ folio: '\u0000' }, 'folio');
  });
  it('BI-15: años fuera de 2000–2099 ⇒ 400', () => {
    bad({ from: '1999-12-31', to: '2026-01-01', card: 'ab' }, 'from');
    bad({ from: '2026-01-01', to: '2100-01-01', card: 'ab' }, 'to');
    bad({ from: '9999-12-31', to: '9999-12-31' }, 'from');
    expect(parseInventoryLogQuery({ from: '2000-01-01', to: '2099-12-31', card: 'ab' })).toEqual({ from: '2000-01-01', to: '2099-12-31', card: 'ab' });
  });
});

describe('BI-3 — «Cómo se dio de alta», primera regla que aplique', () => {
  const none = { sourceSellRequestItemId: null, supplyPurchaseId: null, source: null };
  it('(1) compra a cliente gana a todo', () => {
    expect(howCreated({ sourceSellRequestItemId: 's', supplyPurchaseId: 'p', source: 'photo' }, MovementReason.adjustment)).toBe('Compra a cliente (buylist)');
  });
  it('(2) tienda aliada', () => {
    expect(howCreated({ ...none, supplyPurchaseId: 'p', source: 'photo' }, MovementReason.alta)).toBe('Compra a tienda aliada');
  });
  it('(3) encontrada en el binder', () => {
    expect(howCreated({ ...none, source: 'photo' }, MovementReason.adjustment)).toBe('Encontrada en el binder');
  });
  it('(4) creada al asignar un pedido pagado', () => {
    expect(howCreated({ ...none, source: 'photo' }, MovementReason.settle)).toBe('Creada al asignar un pedido pagado sin pieza');
  });
  it('(5) alta por foto gana a alta', () => {
    expect(howCreated({ ...none, source: 'photo' }, MovementReason.alta)).toBe('Alta por foto');
  });
  it('(6) alta manual o por lote', () => {
    expect(howCreated(none, MovementReason.alta)).toBe('Alta manual o por lote');
  });
  it('(7) lo que no consta', () => {
    expect(howCreated(none, MovementReason.move)).toBe('Sin registro');
    expect(howCreated(none, undefined)).toBe('Sin registro');
  });
});

describe('BI-11 / §3 — columnas y contenido', () => {
  it('encabezados exactos y en orden, con BOM y CRLF; sin resultados, solo encabezados', () => {
    expect([...INVENTORY_LOG_HEADERS]).toEqual(COLUMNS);
    const { body, rows: n } = buildInventoryLogCsv(data({ items: [], movements: [] }));
    expect(n).toBe(0);
    expect(body).toBe('\ufeff' + COLUMNS.map((c) => `"${c}"`).join(',') + '\r\n');
  });

  it('una fila completa, con las etiquetas del panel', () => {
    expect(rows(data())).toEqual([
      {
        'Folio de la pieza': 'INV-1', Carta: 'Chespín', Número: '058', Set: 'Set Uno', Acabado: 'Reverse Holo', Idioma: 'Inglés', Condición: 'NM',
        Dueño: 'Tienda', 'Estado actual': 'Listada', 'Ubicación actual': 'Sin ubicación', 'Fecha de alta': '2026-12-01 12:00:00', 'Cómo se dio de alta': 'Alta manual o por lote',
        'Dada de alta por': 'Persona Admin', 'Folio de la compra': '', 'Dónde está la compra': '', Pedidos: '', Envíos: '', Fecha: '2026-12-01',
        'Hora (CDMX)': '12:00:00', Movimiento: 'Alta', 'Estado anterior': '', 'Estado nuevo': 'En stock', 'Ubicación anterior': '', 'Ubicación nueva': '', Quién: 'Persona Admin', Rol: 'Súper-admin',
      },
    ]);
  });

  it('gradeada y sellado', () => {
    const [g] = rows(data({ items: [item({ productType: 'graded', gradingCompany: 'PSA', gradeValue: '10', finish: 'normal' })] }));
    expect(g['Condición']).toBe('PSA 10');
    const [s] = rows(data({ items: [item({ productType: 'sealed', rawCondition: null, sealedCondition: 'mint', finish: 'normal', sealedProduct: { name: 'Caja Elite', set: { name: 'Set Caja' } } })] }));
    expect([s.Carta, s['Número'], s.Set, s.Acabado, s['Condición']]).toEqual(['Caja Elite', '', 'Set Caja', '', 'Como nueva']);
  });

  it('quién y rol: operador, cliente, tienda aliada, sistema y actor que ya no existe', () => {
    const d = data({
      movements: [null, 'op', 'cli', 'sup', 'borrado'].map((actorUserId, i) => mov({ actorUserId, reason: i ? 'move' : 'alta', createdAt: new Date(Date.UTC(2026, 11, 1, 18, i)) })),
      users: [
        { id: 'op', name: 'Persona Operadora', role: Role.vault_operator },
        { id: 'cli', name: 'Nombre De Cliente', role: Role.customer },
        { id: 'sup', name: 'Nombre De Aliada', role: Role.supplier },
      ],
    });
    expect(rows(d).map((r) => [r['Quién'], r.Rol])).toEqual([
      ['Sistema', ''], ['Persona Operadora', 'Operador'], ['Cliente', 'Cliente'], ['Tienda aliada', 'Tienda aliada'], ['Sin registro', ''],
    ]);
    expect(buildInventoryLogCsv(d).body).not.toMatch(/Nombre De/);
  });

  it('compra a cliente: id completo y pestaña según estado', () => {
    const where = (status: SellRequestStatus) =>
      rows(data({ items: [item({ sourceSellRequestItemId: 'l1' })], sellLines: [{ id: 'l1', sellRequestId: 'sr-id-completo', sellRequest: { status } }] }))[0];
    expect(where('aprobada')['Folio de la compra']).toBe('sr-id-completo');
    expect(where('aprobada')['Dónde está la compra']).toBe('Pestaña «Por pagar» (aprobada)');
    expect(where('cotizada')['Dónde está la compra']).toBe('Pestaña «Por ofertar» (cotizada)');
    expect(where('en_transito')['Dónde está la compra']).toBe('Pestaña «Con el vendedor» (en tránsito)');
    expect(where('verificacion')['Dónde está la compra']).toBe('Pestaña «Verificando» (en verificación)');
    expect(where('expirada')['Dónde está la compra']).toBe('Pestaña «Cerradas» (expirada)');
  });

  it('tienda aliada: id del acuerdo y estado; línea o compra que no consta ⇒ «Sin registro»', () => {
    const [p] = rows(data({ items: [item({ supplyPurchaseId: 'acuerdo-1' })], purchases: [{ id: 'acuerdo-1', status: 'paid' }] }));
    expect([p['Folio de la compra'], p['Dónde está la compra']]).toEqual(['acuerdo-1', 'Acuerdos (Pagado)']);
    const [q] = rows(data({ items: [item({ sourceSellRequestItemId: 'perdida' })] }));
    expect([q['Folio de la compra'], q['Dónde está la compra']]).toEqual(['Sin registro', 'Sin registro']);
  });

  it('todos los pedidos con estado, fecha y precio; la sustituida lo dice; y los envíos', () => {
    const line = (orderNumber: string | null, status: any, day: string, over = {}) => ({
      inventoryItemId: 'i1', replacedInventoryItemId: null, unitPriceCents: 7900, order: { orderNumber, status, createdAt: new Date(`${day}T18:00:00Z`), settledAt: null as Date | null, priceConvention: 'IVA_INCLUSIVE' as const }, ...over,
    });
    const [r] = rows(
      data({
        orderLines: [
          line('TCG-000002', 'settled', '2026-12-13'),
          line('TCG-000001', 'failed', '2026-12-12'),
          line('TCG-000003', 'refunded', '2026-12-14', { inventoryItemId: 'copia', replacedInventoryItemId: 'i1', unitPriceCents: 123456705 }),
          line(null, 'chargeback', '2026-12-15', { unitPriceCents: 5 }),
        ],
        shipmentLines: [{ inventoryItemId: 'i1', shipmentRequest: { folio: 'ENV-000045', status: 'enviado', requestedAt: new Date() } }],
      }),
    );
    expect(r.Pedidos).toBe(
      'TCG-000001 · no pagado · creado 2026-12-12 · MX$79.00; TCG-000002 · pagado · creado 2026-12-13 · MX$79.00; ' +
        'TCG-000003 · reembolsado · creado 2026-12-14 · MX$1,234,567.05 · sustituida; Sin registro · contracargo · creado 2026-12-15 · MX$0.05',
    );
    expect(r['Envíos']).toBe('ENV-000045 · En tránsito');
    expect(formatMxn(100000)).toBe('MX$1,000.00');
  });

  it('BI-4: fecha de PAGO en día de México; sin pago, «creado»; IVA aparte en pedidos IVA_EXCLUSIVE', () => {
    const order = (orderNumber: string, over: Record<string, unknown>) => ({
      inventoryItemId: 'i1', replacedInventoryItemId: null, unitPriceCents: 6810,
      order: { orderNumber, status: 'settled' as const, createdAt: new Date('2026-12-10T18:00:00Z'), settledAt: null, priceConvention: 'IVA_INCLUSIVE' as const, ...over },
    });
    const [r] = rows(
      data({
        orderLines: [
          // Pagado el 13 a las 23:30 de México (ya es 14 en UTC).
          order('TCG-000001', { settledAt: new Date('2026-12-14T05:30:00Z') }),
          order('TCG-000002', { status: 'pending' }),
          order('TCG-000003', { settledAt: new Date('2026-12-11T18:00:00Z'), priceConvention: 'IVA_EXCLUSIVE' }),
        ],
      }),
    );
    expect(r.Pedidos).toBe(
      'TCG-000001 · pagado · 2026-12-13 · MX$68.10; TCG-000002 · pendiente · creado 2026-12-10 · MX$68.10; TCG-000003 · pagado · 2026-12-11 · MX$68.10 + IVA',
    );
  });

  it('pieza sin movimientos: una fila «Sin movimientos registrados» (con fechas cuenta su alta)', () => {
    const d = data({ movements: [] });
    const [r] = rows(d);
    expect([r.Movimiento, r.Fecha, r['Quién'], r['Dada de alta por'], r['Cómo se dio de alta']]).toEqual(['Sin movimientos registrados', '', '', 'Sin registro', 'Sin registro']);
    expect(rows({ ...d, range: { gte: new Date('2026-12-02T06:00:00Z'), lt: new Date('2026-12-03T06:00:00Z') } })).toEqual([]);
  });

  it('el rango filtra filas, pero el alta y su autor salen del primer movimiento de toda la historia', () => {
    const d = data({
      movements: [mov({ reason: 'move', createdAt: new Date('2026-12-05T18:00:00Z'), actorUserId: null }), mov()],
      range: { gte: new Date('2026-12-05T06:00:00Z'), lt: new Date('2026-12-06T06:00:00Z') },
    });
    const out = rows(d);
    expect(out).toHaveLength(1);
    expect([out[0].Movimiento, out[0]['Cómo se dio de alta'], out[0]['Dada de alta por']]).toEqual(['Cambio de lugar', 'Alta manual o por lote', 'Persona Admin']);
  });

  it('orden: fecha ascendente y luego folio', () => {
    const t = (d: number) => new Date(Date.UTC(2026, 11, d, 18));
    const d = data({
      items: [item({ id: 'b', folio: 'INV-B' }), item({ id: 'a', folio: 'INV-A' })],
      movements: [mov({ itemId: 'b', createdAt: t(2) }), mov({ itemId: 'b', createdAt: t(1), reason: 'move' }), mov({ itemId: 'a', createdAt: t(2) })],
    });
    expect(rows(d).map((r) => `${r['Fecha']} ${r['Folio de la pieza']}`)).toEqual(['2026-12-01 INV-B', '2026-12-02 INV-A', '2026-12-02 INV-B']);
  });

  it('todo motivo de movimiento tiene etiqueta', () => {
    const d = data({ movements: Object.values(MovementReason).map((reason) => mov({ reason })) });
    for (const r of rows(d)) expect(r.Movimiento).toBeTruthy();
    expect(rows(d)).toHaveLength(Object.values(MovementReason).length);
  });
});

describe('BI-12 — ubicaciones', () => {
  const locations = [{ id: 'cajon-1', label: 'Cajón A-1' }, { id: 'cajon-2', label: '=Cajón B-2' }];

  it('pieza de buylist sin cajón ⇒ «Sin ubicación»', () => {
    const [r] = rows(data({ items: [item({ sourceSellRequestItemId: 'l1' })] }));
    expect(r['Ubicación actual']).toBe('Sin ubicación');
  });

  it('un cambio de lugar muestra ambas etiquetas (neutralizadas) y la actual', () => {
    const d = data({ items: [item({ location: { label: '=Cajón B-2' } })], movements: [mov({ reason: 'move', fromLocationId: 'cajon-1', toLocationId: 'cajon-2' })], locations });
    const [r] = rows(d);
    expect([r['Ubicación actual'], r['Ubicación anterior'], r['Ubicación nueva']]).toEqual(["'=Cajón B-2", 'Cajón A-1', "'=Cajón B-2"]);
    expect(buildInventoryLogCsv(d).body).not.toContain('cajon-');
  });

  it('un cajón que ya no existe ⇒ «Sin registro», nunca el id', () => {
    const [r] = rows(data({ movements: [mov({ toLocationId: 'cajon-borrado' })] }));
    expect(r['Ubicación nueva']).toBe('Sin registro');
  });

  it('la fila sin movimientos lleva la ubicación actual', () => {
    const [r] = rows(data({ items: [item({ location: { label: 'Cajón A-1' } })], movements: [] }));
    expect([r['Ubicación actual'], r['Ubicación anterior'], r['Ubicación nueva']]).toEqual(['Cajón A-1', '', '']);
  });
});

describe('BI-6 — día y hora de México', () => {
  it('las 23:30 de México caen en ese día, no en el siguiente', () => {
    expect(mxDateTime(new Date('2026-12-14T05:30:00Z'))).toEqual({ date: '2026-12-13', time: '23:30:00' });
    expect(mxDateTime(new Date('2026-12-14T06:00:00Z'))).toEqual({ date: '2026-12-14', time: '00:00:00' });
  });
});

describe('BI-7 — fórmulas neutralizadas', () => {
  it.each(['=1+1', '+52', '-2', '@SUM(A1)'])('carta que empieza por %s sale con apóstrofo', (name) => {
    const [r] = rows(data({ items: [item({ card: { name, number: '1', set: { name: '=set' } } })], users: [{ id: 'adm', name: '=HYPERLINK("x")', role: Role.super_admin }] }));
    expect([r.Carta, r.Set, r['Quién']]).toEqual([`'${name}`, "'=set", '\'=HYPERLINK("x")']);
  });
});

describe('servicio — 422, rastro obligatorio y nombre del archivo', () => {
  const prismaStub = (movements: number, orphans = 0, orderLines = 0, shipmentLines = 0) => {
    const findMany = jest.fn(async () => []);
    const groupBy = jest.fn(async () => []);
    const queryRaw = jest.fn(async () => []);
    return {
      inventoryMovement: { count: jest.fn(async () => movements), findMany, groupBy },
      inventoryItem: { count: jest.fn(async () => orphans), findMany },
      vaultLocation: { findMany },
      sellRequestItem: { findMany },
      supplyPurchase: { findMany },
      orderItem: { count: jest.fn(async () => orderLines), findMany },
      shipmentItem: { count: jest.fn(async () => shipmentLines), findMany },
      user: { findMany },
      $queryRaw: queryRaw,
      _findMany: findMany,
      _queryRaw: queryRaw,
    };
  };
  const actor = { id: 'adm', role: Role.super_admin };

  it('BI-9: 20,001 filas ⇒ 422 EXPORT_TOO_LARGE, sin leer ni dejar rastro; 20,000 pasa', async () => {
    const prisma = prismaStub(20_000, 1);
    const audit = { log: jest.fn(async () => undefined) };
    const svc = new InventoryLogService(prisma as never, audit as never);
    await expect(svc.export({ card: 'chespin' }, actor)).rejects.toMatchObject({ code: 'EXPORT_TOO_LARGE', status: 422, details: { limit: 20_000 } });
    expect(prisma._findMany).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
    expect(INVENTORY_LOG_MAX_ROWS).toBe(20_000);
    const ok = new InventoryLogService(prismaStub(20_000) as never, audit as never);
    await expect(ok.export({ card: 'chespin' }, actor)).resolves.toBeDefined();
  });

  it.each([
    ['líneas de pedido', 10_001, 0], // propias + sustituidas = 20,002
    ['líneas de envío', 0, 20_001],
  ])('BI-14: más de 20,000 %s ⇒ 422 sin leer ni dejar rastro', async (_n, orderLines, shipmentLines) => {
    const prisma = prismaStub(1, 0, orderLines, shipmentLines);
    const audit = { log: jest.fn(async () => undefined) };
    const svc = new InventoryLogService(prisma as never, audit as never);
    await expect(svc.export({ card: 'chespin' }, actor)).rejects.toMatchObject({ code: 'EXPORT_TOO_LARGE', status: 422 });
    expect(prisma._findMany).toHaveBeenCalledTimes(1); // solo los ids de las piezas sin movimientos
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('BI-14: con fechas el primer movimiento se pide con DISTINCT ON parametrizado; sin fechas no se relee', async () => {
    const prisma = prismaStub(1);
    const svc = new InventoryLogService(prisma as never, { log: jest.fn() } as never);
    await svc.export({ card: 'chespin' }, actor);
    expect(prisma._queryRaw).not.toHaveBeenCalled();
    await svc.export({ card: 'chespin', from: '2026-12-01', to: '2026-12-02' }, actor);
    expect(prisma._queryRaw).toHaveBeenCalledTimes(1);
    const [strings, ids] = prisma._queryRaw.mock.calls[0] as unknown as [readonly string[], string[]];
    expect(strings.join('?')).toContain('DISTINCT ON ("itemId")');
    expect(strings.join('?')).toContain('ANY(?::text[])');
    expect(Array.isArray(ids)).toBe(true);
  });

  it('BI-13: un solo turno; soltar es idempotente y un turno viejo no libera al nuevo', () => {
    const svc = new InventoryLogService(prismaStub(0) as never, { log: jest.fn() } as never);
    const first = svc.acquireTurn();
    expect(first).toEqual(expect.any(Function));
    expect(svc.acquireTurn()).toBeNull();
    first!();
    const second = svc.acquireTurn();
    expect(second).toEqual(expect.any(Function));
    first!();
    expect(svc.acquireTurn()).toBeNull();
    second!();
    expect(svc.acquireTurn()).not.toBeNull();
  });

  it('BI-10: deja inventory.log_exported; si la escritura falla no hay archivo', async () => {
    const audit = { log: jest.fn(async () => undefined) };
    const svc = new InventoryLogService(prismaStub(0) as never, audit as never);
    const out = await svc.export({ folio: 'INV-1' }, actor);
    expect(out.filename).toBe('historial-piezas_inicio_hoy.csv');
    expect(audit.log).toHaveBeenCalledWith({
      actorUserId: 'adm', actorRole: Role.super_admin, action: 'inventory.log_exported', entityType: 'InventoryReport',
      after: { from: null, to: null, card: null, folio: 'INV-1', rows: 0 },
    });
    expect((await svc.export({ from: '2026-12-01', to: '2026-12-02' }, actor)).filename).toBe('historial-piezas_2026-12-01_2026-12-02.csv');
    audit.log.mockRejectedValueOnce(new Error('sin bitácora'));
    await expect(svc.export({ folio: 'INV-1' }, actor)).rejects.toThrow('sin bitácora');
  });
});
