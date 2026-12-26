/**
 * lectura-inventario.spec.ts — 🔒💰 §LECTURA-2 lote A SIN base de datos: universo, costo, cursor, días, suma, y que el servicio
 * pide el precio con `readOnly` y por lotes. Lo que exige Postgres está en `integration/lectura-inventario.e2e-spec.ts`.
 */
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  bucketOf,
  buildGroups,
  costBlockOf,
  decodeCursor,
  encodeCursor,
  filterGroups,
  groupKeyOf,
  INVENTARIO_BATCH,
  INVENTARIO_WHERE,
  parseInventarioQuery,
  rowOf,
  totalsOf,
  type LightPiece,
  type PieceFacts,
} from '../src/modules/lectura/lectura-inventario';
import { LecturaInventarioService } from '../src/modules/lectura/lectura-inventario.service';
import { LecturaService } from '../src/modules/lectura/lectura.service';
import { SalesAnalyticsService } from '../src/modules/sales-analytics/sales-analytics.service';

let n = 0;
const piece = (over: Partial<Record<keyof LightPiece, unknown>> & { name?: string; setName?: string; number?: string } = {}): LightPiece => {
  n += 1;
  const { name = 'Carta', setName = 'Set', number = '1', ...rest } = over;
  return {
    id: `p${String(n).padStart(6, '0')}`,
    cardId: `card-${name}`,
    productType: 'raw',
    finish: 'normal',
    rawCondition: 'NM',
    gradingCompany: null,
    gradeValue: null,
    language: 'en',
    cardProductId: null,
    sealedProductId: null,
    tcgplayerProductId: null,
    sealedProductName: null,
    sealedCondition: null,
    status: 'listed',
    ownerType: 'platform',
    ownershipStatus: null,
    acquisitionCostCents: 100,
    acquisitionCostIvaCents: 0,
    costExplicit: false,
    createdAt: new Date('2026-03-01T18:00:00Z'),
    reservedByOrderId: null,
    card: { name, number, set: { name: setName } },
    sealedProduct: null,
    cardProduct: null,
    ...rest,
  } as LightPiece;
};
const KEY = Buffer.alloc(32, 7);
const q = (o: Record<string, string> = {}) => parseInventarioQuery(o);

describe('§LECTURA-2 · universo (L2-3)', () => {
  const statuses = ['in_stock', 'listed', 'reserved', 'in_custody', 'picking', 'shipped', 'delivered', 'lost', 'damaged', 'withdrawn'] as const;

  it('matriz ownerType × 10 status × ownershipStatus: solo cuentan las celdas de §2', () => {
    const counted: string[] = [];
    for (const ownerType of ['platform', 'customer'] as const)
      for (const status of statuses)
        for (const ownershipStatus of [null, 'pending', 'settled'] as const) {
          const b = bucketOf({ ownerType, status, ownershipStatus });
          if (b) counted.push(`${ownerType}:${status}:${ownershipStatus}:${b}`);
        }
    expect(counted.sort()).toEqual(
      [
        ...['in_stock', 'listed'].flatMap((s) => [null, 'pending', 'settled'].map((o) => `platform:${s}:${o}:disponible`)),
        ...[null, 'pending', 'settled'].map((o) => `platform:reserved:${o}:apartada`),
        'customer:reserved:pending:apartada',
      ].sort(),
    );
    // y la lectura no pide nada fuera de los tres estados ni piezas de cliente pagadas.
    expect(INVENTARIO_WHERE).toEqual({
      status: { in: ['in_stock', 'listed', 'reserved'] },
      OR: [{ ownerType: 'platform' }, { ownerType: 'customer', ownershipStatus: 'pending', status: 'reserved' }],
    });
  });

  it('el grano separa acabado, condición, idioma, versión y grado; el sellado cae de producto a tcgplayer y a nombre', () => {
    const base = piece();
    const variants = [{ finish: 'reverse_holo' }, { rawCondition: 'LP' }, { language: 'es' }, { cardProductId: 5, cardProduct: { kind: 'stamped', name: 'L', stampType: 'league', stampLabel: null, pattern: null, patternLabel: null } }, { productType: 'graded', gradingCompany: 'PSA', gradeValue: '10' }];
    expect(new Set([base, ...variants.map((v) => ({ ...base, ...v }))].map((p) => groupKeyOf(p as LightPiece))).size).toBe(6);
    const sealed = { productType: 'sealed', sealedCondition: 'mint', sealedProductName: 'Caja' };
    const k = (o: object) => groupKeyOf(piece({ ...sealed, ...o }));
    expect(k({ sealedProductId: 'sp', tcgplayerProductId: 1 })).toBe(k({ sealedProductId: 'sp', tcgplayerProductId: 2 }));
    expect(new Set([k({ tcgplayerProductId: 1 }), k({ tcgplayerProductId: 2 }), k({}), k({ sealedProductName: 'Otra' }), k({ sealedCondition: 'minor_box_damage' })]).size).toBe(5);
  });
});

describe('§LECTURA-2 · dinero, días y suma', () => {
  it('L2-6: 100, 101, NULL, 0 sin marca, 0 regalo ⇒ total/neto/min/max/promedio entero y piezasSinCosto=2; ninguna conocida ⇒ 5 null', () => {
    const list = [
      piece({ acquisitionCostCents: 100 }),
      piece({ acquisitionCostCents: 101, acquisitionCostIvaCents: 14 }),
      piece({ acquisitionCostCents: null }),
      piece({ acquisitionCostCents: 0 }),
      piece({ acquisitionCostCents: 0, costExplicit: true }),
    ];
    expect(costBlockOf(list)).toEqual({ totalCents: 201, netoCents: 187, minCents: 0, maxCents: 101, promedioCents: 67, piezasSinCosto: 2 });
    expect(costBlockOf([piece({ acquisitionCostCents: 3 }), piece({ acquisitionCostCents: 2 })]).promedioCents).toBe(3); // mitad arriba
    expect(costBlockOf([list[2], list[3]])).toEqual({ totalCents: null, netoCents: null, minCents: null, maxCents: null, promedioCents: null, piezasSinCosto: 2 });
  });

  it('L2-8: 23:30 de México cuenta desde ese día; diasMin incluye el borde', () => {
    const groups = buildGroups([piece({ createdAt: new Date('2026-03-02T05:30:00Z') })], '2026-03-11'); // 1-mar 23:30 CDMX
    expect(groups[0].dias).toEqual({ max: 10, min: 10, altaMasAntigua: '2026-03-01', altaMasReciente: '2026-03-01' });
    expect(filterGroups(groups, q({ diasMin: '10' }))).toHaveLength(1);
    expect(filterGroups(groups, q({ diasMin: '11' }))).toHaveLength(0);
  });

  it('venta: dueño/curva suman; pendiente, frenada y apartada sin renglón NO suman (null, nunca 0); la apartada usa el renglón', () => {
    const list = [piece(), piece(), piece(), piece({ status: 'reserved' }), piece({ status: 'reserved', ownerType: 'customer', ownershipStatus: 'pending' })];
    const facts = new Map<string, PieceFacts>([
      [list[0].id, { sale: { kind: 'priced', decision: { unitPriceCents: 500, listPriceCents: 400 } }, market: { cents: 900, fecha: '2026-03-01' } }],
      [list[1].id, { sale: { kind: 'held' }, market: null }],
      [list[2].id, { sale: { kind: 'pending' }, market: null }],
      [list[3].id, { committedCents: 321, market: { cents: 900, fecha: '2026-03-01' } }],
      [list[4].id, { market: null }],
    ]);
    const groups = buildGroups(list, '2026-03-11');
    const row = rowOf(groups[0], facts);
    expect(row.venta).toEqual({ minCents: 500, maxCents: 500, precioListaMinCents: 400, precioListaMaxCents: 400, disponibleCents: 500, apartadoCents: 321, piezasPrecioPendiente: 2, piezasFrenadas: 1 });
    expect([row.disponibles, row.apartadas, row.apartadasPorPagarBoveda, row.mercado.cents]).toEqual([3, 2, 1, 900]);
    const t = totalsOf(groups, facts);
    expect(t.disponible).toMatchObject({ piezas: 3, ventaCents: 500, mercadoCents: 900, piezasSinPrecio: 2, piezasSinMercado: 2 });
    expect(t.apartado).toMatchObject({ piezas: 2, ventaCents: 321, piezasSinPrecio: 1, porPagarBoveda: { piezas: 1, costoCents: 100, mercadoCents: null } });
    const empty = rowOf(buildGroups([list[2]], '2026-03-11')[0], new Map());
    expect([empty.venta.disponibleCents, empty.venta.apartadoCents, empty.mercado]).toEqual([null, 0, { cents: null, fecha: null, totalCents: null, piezasSinMercado: 1 }]);
  });

  it('texto es «contiene» sin mayúsculas sobre nombre, set y número; comodines y SQL son texto literal', () => {
    const groups = buildGroups([piece({ name: 'Pikachu', setName: 'Base Set', number: '58' }), piece({ name: 'Mew', setName: '151', number: '151' })], '2026-03-11');
    const names = (texto: string) => filterGroups(groups, q({ texto })).map((g) => g.nombre).sort();
    expect([names('pikA'), names('base set'), names('15'), names('%'), names('.*'), names("' OR 1=1 --")]).toEqual([['Pikachu'], ['Pikachu'], ['Mew'], [], [], []]);
  });

  it('entrada: fuera de forma ⇒ 400 sin repetir texto ni cursor', () => {
    const invalid: Array<Record<string, string>> = [{ tipo: 'x' }, { orden: 'x' }, { texto: 'a'.repeat(81) }, { sinCosto: '1' }, { diasMin: '-1' }, { diasMin: '3651' }, { disponiblesMax: '10001' }, { limit: '0' }, { limit: '101' }, { limit: '1.5' }, { cursor: 'c'.repeat(501) }];
    for (const o of invalid) {
      expect(() => q(o)).toThrow();
    }
    expect(q()).toEqual({ tipo: 'todo', texto: null, sinCosto: false, diasMin: null, disponiblesMax: null, orden: 'dias', limit: 50, cursor: null });
  });
});

/** El servicio con la base en memoria: mide lo que PIDE (readOnly, lotes) y la paginación de punta a punta. */
function harness(pieces: LightPiece[], market: (id: string) => number | null = () => 700) {
  const salesCalls: Array<{ ids: string[]; opts: unknown }> = [];
  const valueCalls: number[] = [];
  const findMany = jest.fn(async (a: { where: { id?: { in: string[] } } }) => (a.where.id ? pieces.filter((p) => a.where.id!.in.includes(p.id)) : pieces));
  const prisma = { inventoryItem: { findMany }, orderItem: { findMany: jest.fn(async () => []) } };
  const listingPrices = {
    salesFor: jest.fn(async (items: LightPiece[], _d: unknown, opts: unknown) => {
      salesCalls.push({ ids: items.map((i) => i.id), opts });
      return new Map(items.map((i) => [i.id, { kind: 'priced', decision: { unitPriceCents: 1000, listPriceCents: 800 } }]));
    }),
  };
  const patrimony = { valuePieces: jest.fn(async (items: LightPiece[]) => (valueCalls.push(items.length), new Map(items.map((i) => [i.id, market(i.id) == null ? { status: 'pending' } : { status: 'priced', referenceMxnCents: market(i.id), capturedDate: `2026-03-0${new Date(i.createdAt).getUTCDate()}` }])))) };
  const service = new LecturaInventarioService(
    prisma as never,
    { getIvaDials: async () => ({}) } as never,
    listingPrices as never,
    patrimony as never,
    { get: () => 'unit-secret' } as never,
  );
  return { service, salesCalls, valueCalls, findMany };
}

describe('§LECTURA-2 · servicio', () => {
  const NOW = new Date('2026-03-11T18:00:00Z');
  const catalog = () =>
    Array.from({ length: 9 }, (_, i) =>
      piece({ name: `N ${i % 3}`, cardId: `c${i}`, acquisitionCostCents: i === 4 ? null : 100 * (i % 4), costExplicit: true, createdAt: new Date(Date.UTC(2026, 2, 1 + (i % 4), 18)) }),
    );

  it('L2-7: los 5 órdenes recorren cada fila una vez; `totales` solo en la 1.ª; cursor alterado u otro orden/filtro ⇒ 400', async () => {
    const { service } = harness(catalog());
    for (const orden of ['dias', 'disponibles', 'costo', 'nombre', 'recientes']) {
      const seen: unknown[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const out = await service.build(q({ orden, limit: '4', ...(cursor ? { cursor } : {}) }), NOW);
        expect([out.totalFilas, out.totales == null]).toEqual([9, pages > 0]);
        seen.push(...out.filas.map((f) => f.cardId));
        cursor = out.siguienteCursor ?? undefined;
        expect(cursor == null || cursor.length <= 500).toBe(true);
        pages += 1;
      } while (cursor);
      expect([orden, pages, seen.length, new Set(seen).size]).toEqual([orden, 3, 9, 9]);
    }
    const costo = await service.build(q({ orden: 'costo', limit: '100' }), NOW);
    expect(costo.filas.map((f) => f.costo.totalCents)).toEqual([300, 300, 200, 200, 100, 100, 0, 0, null]);
    const c = (await service.build(q({ limit: '2' }), NOW)).siguienteCursor!;
    const forged = `${Buffer.from(JSON.stringify({ o: 'dias', f: 'x', s: '', k: '', ownerType: 'customer' })).toString('base64url')}.${c.split('.')[1]}`;
    const rejected: Array<Record<string, string>> = [{ cursor: forged }, { cursor: `${c}x` }, { cursor: 'a.b' }, { cursor: c, orden: 'nombre' }, { cursor: c, texto: 'N' }];
    for (const bad of rejected) {
      await expect(service.build(q(bad), NOW)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });

  it('el cursor largo (nombres de 300 letras multibyte) cabe en 500', () => {
    const g = buildGroups([piece({ name: '𝔸'.repeat(300) })], '2026-03-11')[0];
    const c = encodeCursor(KEY, q({ orden: 'nombre' }), { s: [...g.nombre].slice(0, 60).join(''), k: g.keyHash });
    expect(c.length).toBeLessThanOrEqual(500);
    expect(decodeCursor(KEY, q({ orden: 'nombre' }), c).k).toBe(g.keyHash);
  });

  it('precio SIEMPRE con readOnly y en lotes ≤ 500; después de la 1.ª página solo se precia la página', async () => {
    const pieces = Array.from({ length: 1200 }, (_, i) => piece({ name: `L ${i}`, cardId: `l${i}` }));
    const h = harness(pieces);
    const first = await h.service.build(q({ limit: '10' }), NOW);
    expect(h.salesCalls.map((c) => c.ids.length)).toEqual([INVENTARIO_BATCH, INVENTARIO_BATCH, 200]);
    expect(h.valueCalls).toEqual([500, 500, 200]);
    expect(h.salesCalls.every((c) => JSON.stringify(c.opts) === '{"readOnly":true}')).toBe(true);
    expect(h.findMany).toHaveBeenCalledTimes(4); // 1 ligera + 3 lotes: nunca una por pieza
    h.salesCalls.length = 0;
    await h.service.build(q({ limit: '10', cursor: first.siguienteCursor! }), NOW);
    expect(h.salesCalls.map((c) => c.ids.length)).toEqual([10]);
  });

  it('L2-9: claves ≡ fixture `inventario`; ningún id de pieza, pedido, dueño ni estado crudo en la salida', async () => {
    const list = catalog();
    list.push(piece({ name: 'Apartada', status: 'reserved', ownerType: 'customer', ownershipStatus: 'pending', reservedByOrderId: 'order-secreto' }));
    const out = await harness(list).service.build(q(), NOW);
    const text = JSON.stringify(out);
    expect(list.map((p) => p.id).concat('order-secreto').filter((v) => text.includes(v))).toEqual([]);
    const paths = new Set<string>();
    const walk = (v: unknown, prefix: string) => {
      if (Array.isArray(v)) v.forEach((x) => walk(x, `${prefix}[]`));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) (paths.add(`${prefix}.${k}`), walk(x, `${prefix}.${k}`));
    };
    walk(out, '');
    const file = join(__dirname, 'integration/fixtures/lectura-keys.json');
    const fixture = JSON.parse(readFileSync(file, 'utf8'));
    if (process.env.LECTURA_KEYS_WRITE === '1' && !process.env.CI) writeFileSync(file, JSON.stringify({ ...fixture, inventario: [...paths].sort() }, null, 2) + '\n');
    expect([...paths].sort()).toEqual(JSON.parse(readFileSync(file, 'utf8')).inventario);
  });

  it('LecturaService.inventario audita route `inventario`, period = día de México y rows = filas devueltas; un 400 no audita', async () => {
    const audit = { log: jest.fn() };
    const s = new LecturaService({} as never, {} as never, {} as never, audit as never, harness(catalog()).service);
    await s.inventario({ limit: '2' }, { tokenId: 't1' }, new Date('2026-03-11T05:00:00Z'));
    expect(audit.log.mock.calls[0][0]).toMatchObject({ action: 'lectura.read', entityId: 't1', after: { route: 'inventario', period: '2026-03-10', rows: 2 } });
    await expect(s.inventario({ limit: '500' }, { tokenId: 't1' })).rejects.toBeDefined();
    expect(audit.log).toHaveBeenCalledTimes(1);
  });
});

describe('§LECTURA-2 · contrato ratificado (version, mercado por fila, sinCosto, cursor por bytes)', () => {
  const NOW = new Date('2026-03-11T18:00:00Z');
  const product = (kind: string, over: Record<string, unknown> = {}) => ({ kind, name: 'Producto', stampType: null, stampLabel: null, pattern: null, patternLabel: null, ...over });

  it('T1: `version` legible, nunca un código; un producto que no distingue versión no parte la fila', async () => {
    const list = [
      piece({ name: 'V' }),
      piece({ name: 'V', cardProductId: 1, cardProduct: product('set_base') }),
      piece({ name: 'V', cardProductId: 2, cardProduct: product('other') }),
      piece({ name: 'V', cardProductId: 3, cardProduct: product('variant') }),
      piece({ name: 'V', cardProductId: 4, cardProduct: product('stamped', { stampType: 'prize_pack', stampLabel: 'Cosmos Holo' }) }),
      piece({ name: 'V', cardProductId: 5, cardProduct: product('stamped', { stampType: 'league' }) }),
      piece({ name: 'V', cardProductId: 6, cardProduct: product('variant', { pattern: 'master_ball', patternLabel: 'Master Ball' }) }),
      piece({ name: 'V', cardProductId: 7, cardProduct: product('promo', { name: 'V - 001 (Promo de feria)' }) }),
      piece({ name: 'V', cardProductId: 8, cardProduct: product('deck_exclusive', { name: 'V (Deck)' }) }),
    ];
    const out = await harness(list).service.build(q(), NOW);
    expect(out.filas.map((f) => `${f.version}×${f.disponibles}`).sort()).toEqual(
      [
        'null×4',
        'LIGA · Prize Pack — sello Play! Pokémon, Cosmos Holo×1',
        'LIGA · Promo de Liga — sello de la Liga×1',
        'Master Ball×1',
        'Promo · V - 001 (Promo de feria)×1',
        'Deck Exclusive · V (Deck)×1',
      ].sort(),
    );
  });

  it('T2: `mercado` por fila; Σ `totalCents` de TODAS las páginas = `totales`; unitario solo si todas coinciden', async () => {
    const day = (d: number) => new Date(Date.UTC(2026, 2, d, 18));
    const list = [
      piece({ name: 'A', createdAt: day(2) }), piece({ name: 'A', createdAt: day(1) }), // iguales
      piece({ name: 'B', createdAt: day(3) }), piece({ name: 'B', createdAt: day(4), status: 'reserved' }), // distintas
      piece({ name: 'C' }), piece({ name: 'C' }), // una sin referencia
      piece({ name: 'D' }), // ninguna
    ];
    const cents: Record<string, number | null> = Object.fromEntries(list.map((p, i) => [p.id, [700, 700, 500, 900, 300, null, null][i]]));
    const { service } = harness(list, (id) => cents[id]);
    const rows: Array<{ nombre: string; mercado: Record<string, unknown> }> = [];
    let cursor: string | undefined;
    let totales: Awaited<ReturnType<typeof service.build>>['totales'] = null;
    do {
      const out = await service.build(q({ orden: 'nombre', limit: '1', ...(cursor ? { cursor } : {}) }), NOW);
      totales ??= out.totales;
      rows.push(...(out.filas as never[]));
      cursor = out.siguienteCursor ?? undefined;
    } while (cursor);
    expect(rows.map((r) => [r.nombre, r.mercado])).toEqual([
      ['A', { cents: 700, fecha: '2026-03-01', totalCents: 1400, piezasSinMercado: 0 }],
      ['B', { cents: null, fecha: '2026-03-03', totalCents: 1400, piezasSinMercado: 0 }],
      ['C', { cents: 300, fecha: '2026-03-01', totalCents: 300, piezasSinMercado: 1 }],
      ['D', { cents: null, fecha: null, totalCents: null, piezasSinMercado: 1 }],
    ]);
    const sum = rows.reduce((a, r) => a + ((r.mercado.totalCents as number | null) ?? 0), 0);
    expect(sum).toBe(totales!.disponible.mercadoCents! + totales!.apartado.mercadoCents!);
  });

  it('T3: `sinCosto` es un conjunto cerrado `true|false` ⇒ 400 con `field` y `allowed`', () => {
    for (const sinCosto of ['1', 'TRUE', ' true', 'si']) {
      let details: unknown;
      try {
        q({ sinCosto });
      } catch (e) {
        details = (e as { details?: unknown }).details;
      }
      expect([sinCosto, details]).toEqual([sinCosto, { field: 'sinCosto', allowed: ['true', 'false'] }]);
    }
    expect([q({ sinCosto: 'true' }).sinCosto, q({ sinCosto: 'false' }).sinCosto, q({ sinCosto: ' ' }).sinCosto]).toEqual([true, false, false]);
  });

  it('L2-S2: ningún nombre produce un cursor que el servidor rechace (se llega a la página 2)', async () => {
    for (const ch of ['\u0001', '"', '\\', '\ud800', '𝔸', 'é']) {
      const name = ch.repeat(70);
      const { service } = harness([piece({ name, cardId: 'a' }), piece({ name, cardId: 'b' })]);
      const one = await service.build(q({ orden: 'nombre', limit: '1' }), NOW);
      expect([ch, one.siguienteCursor!.length <= 500]).toEqual([ch, true]);
      const two = await service.build(q({ orden: 'nombre', limit: '1', cursor: one.siguienteCursor! }), NOW);
      expect([two.filas.length, two.filas[0].cardId !== one.filas[0].cardId, two.siguienteCursor]).toEqual([1, true, null]);
    }
  });
});

describe('§LECTURA-2 · turno de `inventario` (L2-11, L2-13) y texto sin acentos (L2-12)', () => {
  const NOW = new Date('2026-03-11T18:00:00Z');
  const two = () => [piece({ name: 'Uno', cardId: 'a' }), piece({ name: 'Dos', cardId: 'b' })];
  /** La 1.ª página se queda «preciando» hasta `open()`. */
  function gated() {
    const h = harness(two());
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let running = 0;
    let peak = 0;
    const patrimony = (h.service as unknown as { patrimony: { valuePieces: (i: LightPiece[]) => Promise<unknown> } }).patrimony;
    const real = patrimony.valuePieces;
    patrimony.valuePieces = async (items) => {
      running += 1;
      peak = Math.max(peak, running);
      await gate;
      running -= 1;
      return real(items);
    };
    return { ...h, open, peak: () => peak };
  }
  const tick = () => new Promise((r) => setImmediate(r));

  it('una a la vez: la 2.ª espera SIN leer nada y luego responde', async () => {
    const h = gated();
    const a = h.service.build(q({ limit: '1' }), NOW);
    const b = h.service.build(q({ limit: '1' }), NOW);
    await tick();
    expect(h.findMany).toHaveBeenCalledTimes(2); // la ligera y el lote de la 1.ª; la 2.ª no ha leído
    h.open();
    const [ra, rb] = await Promise.all([a, b]);
    expect([h.peak(), ra.totalFilas, rb.totalFilas]).toEqual([1, 2, 2]);
    await expect(h.service.build(q({ limit: '1' }), NOW)).resolves.toBeDefined();
  });

  it('sin turno en el plazo ⇒ 429 RATE_LIMITED con retryAfterSeconds 5; liberado ⇒ 200', async () => {
    const g = gated();
    g.service.turnWaitMs = 0;
    const a = g.service.build(q({ limit: '1' }), NOW);
    await expect(g.service.build(q({ limit: '1' }), NOW)).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429, details: { retryAfterSeconds: 5 } });
    g.open();
    await a;
    await expect(g.service.build(q({ limit: '1' }), NOW)).resolves.toBeDefined();
  });

  it('L2-S1/L2-13: el `cursor` también toma turno — 40 a la vez, nunca más de una leyendo', async () => {
    const h = harness(two());
    const cursor = (await h.service.build(q({ limit: '1' }), NOW)).siguienteCursor!;
    let running = 0;
    let peak = 0;
    h.findMany.mockImplementation(async (a) => {
      running += 1;
      peak = Math.max(peak, running);
      await tick();
      running -= 1;
      const all = two();
      return a.where.id ? all.filter((p) => a.where.id!.in.includes(p.id)) : all;
    });
    const out = await Promise.all(Array.from({ length: 40 }, () => h.service.build(q({ limit: '1', cursor }), NOW)));
    expect([out.length, peak]).toEqual([40, 1]);
  });

  it('con el turno ocupado: `cursor` válido ⇒ 429 sin leer; cursor inválido ⇒ 400 sin esperar turno; liberado ⇒ 200', async () => {
    const h = gated();
    h.open();
    const cursor = (await h.service.build(q({ limit: '1' }), NOW)).siguienteCursor!;
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    h.findMany.mockImplementationOnce(async () => {
      await gate;
      return [];
    });
    h.service.turnWaitMs = 0;
    const held = h.service.build(q(), NOW);
    await tick();
    const reads = h.findMany.mock.calls.length;
    try {
      await expect(h.service.build(q({ limit: '1', cursor }), NOW)).rejects.toMatchObject({ code: 'RATE_LIMITED', details: { retryAfterSeconds: 5 } });
      await expect(h.service.build(q({ limit: '1', cursor: 'a.b' }), NOW)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(h.findMany.mock.calls.length).toBe(reads);
    } finally {
      open();
    }
    await held;
    await expect(h.service.build(q({ limit: '1', cursor }), NOW)).resolves.toMatchObject({ totales: null });
  });

  it('el turno se libera también si la 1.ª falla', async () => {
    const h = harness(two());
    h.findMany.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    h.service.turnWaitMs = 0;
    await expect(h.service.build(q(), NOW)).rejects.toThrow('boom');
    await expect(h.service.build(q(), NOW)).resolves.toBeDefined();
  });

  it('L2-12: `texto` ignora acentos y mayúsculas, por nombre y por set; el orden no cambia', () => {
    const groups = buildGroups([piece({ name: 'Pokémon Center', setName: 'Base' }), piece({ name: 'Mew', setName: 'Pokémon GO' }), piece({ name: 'Otra', setName: 'Base' })], '2026-03-11');
    for (const texto of ['pokemon', 'POKÉMON', 'Pokémon', 'poke\u0301mon']) {
      expect([texto, filterGroups(groups, q({ texto })).map((g) => g.nombre).sort()]).toEqual([texto, ['Mew', 'Pokémon Center']]);
    }
    expect(filterGroups(groups, q({ texto: 'pokémon go' })).map((g) => g.nombre)).toEqual(['Mew']);
  });
});

describe('§LECTURA-2 §7 · tope de mas_vendido', () => {
  const item = (i: number) => ({
    orderId: 'o',
    unitPriceCents: 100 + i,
    finish: 'normal',
    order: { priceConvention: 'IVA_EXCLUSIVE', ivaRatePct: 16 },
    inventoryItem: { productType: 'raw', cardId: `c${i}`, finish: 'normal', sealedProduct: null, card: { name: `C${i}`, number: `${i}`, setId: `s${i}`, set: { name: `S${i}` } } },
  });
  const top = (limit?: number) => {
    const s = Object.create(SalesAnalyticsService.prototype) as { top: (o: unknown[], a: unknown[], sort: string, limit?: number) => { cards: unknown[]; sets: unknown[] } };
    return s.top([], Array.from({ length: 60 }, (_, i) => item(i)), 'pieces', limit);
  };

  it('las tres listas obedecen el tope pedido', () => {
    expect([top(50).cards.length, top(50).sets.length, top(10).cards.length]).toEqual([50, 50, 10]);
  });

  it('masVendido pide a report() su `limit` (10 por omisión) y ventas no pide ninguno', async () => {
    const report = jest.fn(async () => ({ period: { from: 'a', to: 'b' }, rows: [], top: { sort: 'net', cards: [], sets: [], sealed: [] } }));
    const s = new LecturaService({ report } as never, {} as never, {} as never, { log: jest.fn() } as never, {} as never);
    await s.masVendido({ limit: '50' }, { tokenId: 't' });
    await s.masVendido({}, { tokenId: 't' });
    await s.ventas({}, { tokenId: 't' });
    expect(report.mock.calls.map((c) => (c as unknown[])[2])).toEqual([{ topLimit: 50 }, { topLimit: 10 }, undefined]);
  });
});

describe('§LECTURA-2A-RECIENTE · orden `recientes`', () => {
  const NOW = new Date('2026-03-11T18:00:00Z');
  const at = (day: number, hh: number, ms = 0) => new Date(Date.UTC(2026, 2, day, hh, 0, 0, ms));
  const art = (name: string, createdAt: Date, over: Record<string, unknown> = {}) => piece({ name, createdAt, ...over });
  /** Nombres en el orden del desempate (huella ascendente): para sembrar la hora al revés. */
  const byHash = (names: string[]) =>
    buildGroups(names.map((n) => art(n, at(1, 18))), '2026-03-11')
      .sort((a, b) => (a.keyHash < b.keyHash ? -1 : 1))
      .map((g) => g.nombre);
  const walk = async (pieces: LightPiece[], orden: string, limit: number) => {
    const { service } = harness(pieces);
    const names: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const out = await service.build(q({ orden, limit: String(limit), ...(cursor ? { cursor } : {}) }), NOW);
      names.push(...out.filas.map((f) => f.nombre));
      cursor = out.siguienteCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 30);
    return names;
  };

  it('R-1: lo más nuevo primero al INSTANTE (no al día ni por la pieza más vieja); el viejo repuesto hoy sale primero', async () => {
    const [h1, h2, h3] = byHash(['Hora A', 'Hora B', 'Hora C']);
    const [m1, m2] = byHash(['Mili A', 'Mili B']);
    const pieces = [
      art('Medio', at(7, 18)),
      art(h1, at(9, 15)),
      art(h2, at(9, 16)),
      art(h3, at(9, 17)),
      art(m1, at(8, 18, 0)),
      art(m2, at(8, 18, 1)),
      art('Repuesta', new Date('2026-01-05T18:00:00Z')),
      art('Repuesta', at(11, 15)),
    ];
    const expected = ['Repuesta', h3, h2, h1, m2, m1, 'Medio'];
    const out = await harness(pieces).service.build(q({ orden: 'recientes' }), NOW);
    expect([out.orden, out.filas.map((f) => f.nombre)]).toEqual(['recientes', expected]);
    // La hora solo ordena: la salida sigue diciendo el día.
    expect(out.filas[1].dias.altaMasReciente).toBe('2026-03-09');
    expect(await walk(pieces, 'recientes', 2)).toEqual(expected);
    // El cursor lleva el instante en epoch ms (entero).
    const c = (await harness(pieces).service.build(q({ orden: 'recientes', limit: '1' }), NOW)).siguienteCursor!;
    expect(JSON.parse(Buffer.from(c.split('.')[0], 'base64url').toString('utf8')).s).toBe(at(11, 15).getTime());
  });

  it('R-2: con el MISMO instante en varias filas, cada una sale una vez, desempatada por la clave ascendente', async () => {
    const same = ['I1', 'I2', 'I3', 'I4', 'I5'];
    const pieces = [art('Antes', at(2, 18)), ...same.map((n) => art(n, at(5, 18))), art('Después', at(6, 18))];
    const expected = ['Después', ...byHash(same), 'Antes'];
    for (const limit of [1, 2, 3]) expect([limit, await walk(pieces, 'recientes', limit)]).toEqual([limit, expected]);
    expect((await harness(pieces).service.build(q({ orden: 'recientes', limit: '2' }), NOW)).totalFilas).toBe(expected.length);
  });

  it('R-3: el cursor de otro orden no vale en `recientes`, ni el de `recientes` en otro orden', async () => {
    const { service } = harness([art('A', at(1, 18)), art('B', at(2, 18)), art('C', at(3, 18))]);
    const cursorOf = async (orden: string) => (await service.build(q({ orden, limit: '1' }), NOW)).siguienteCursor!;
    const mine = await cursorOf('recientes');
    for (const other of ['dias', 'disponibles', 'costo', 'nombre']) {
      await expect(service.build(q({ orden: 'recientes', cursor: await cursorOf(other) }), NOW)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(service.build(q({ orden: other, cursor: mine }), NOW)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    await expect(service.build(q({ orden: 'recientes', texto: 'A', cursor: mine }), NOW)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('R-4 y R-5: sin `orden` es `dias`; `totales` idénticos en los 5 órdenes aunque la página sea de 1', async () => {
    const pieces = [art('Vieja', at(1, 18), { acquisitionCostCents: 300 }), art('Nueva', at(9, 18), { acquisitionCostCents: 100 }), art('Media', at(5, 18), { acquisitionCostCents: 200 })];
    const { service } = harness(pieces);
    const def = await service.build(q(), NOW);
    expect([def.orden, def.filas.map((f) => f.nombre)]).toEqual(['dias', ['Vieja', 'Media', 'Nueva']]);
    for (const orden of ['dias', 'disponibles', 'costo', 'nombre', 'recientes']) {
      const out = await service.build(q({ orden, limit: '1' }), NOW);
      expect([orden, out.totales]).toEqual([orden, def.totales]);
    }
    expect(def.totales!.disponible.piezas).toBe(3);
  });

  it('R-6: cuenta la pieza más nueva del universo, disponible o apartada; si sale, la fila baja o desaparece', async () => {
    const order = async (...pieces: LightPiece[]) => (await harness(pieces).service.build(q({ orden: 'recientes' }), NOW)).filas.map((f) => [f.nombre, f.disponibles]);
    const base = [art('Otra', at(5, 18)), art('Mixta', at(2, 18))];
    const sold = { status: 'delivered', ownerType: 'customer', ownershipStatus: 'settled' };
    expect(await order(...base, art('Mixta', at(9, 18)))).toEqual([['Mixta', 2], ['Otra', 1]]);
    expect(await order(...base, art('Mixta', at(9, 18), sold))).toEqual([['Otra', 1], ['Mixta', 1]]);
    expect(await order(...base, art('Mixta', at(9, 18), { status: 'reserved' }))).toEqual([['Mixta', 1], ['Otra', 1]]);
    expect(await order(...base, art('Apartada', at(9, 18), { status: 'reserved' }))).toEqual([['Apartada', 0], ['Otra', 1], ['Mixta', 1]]);
    expect(await order(...base, art('Vendida', at(9, 18), sold))).toEqual([['Otra', 1], ['Mixta', 1]]);
  });
});
