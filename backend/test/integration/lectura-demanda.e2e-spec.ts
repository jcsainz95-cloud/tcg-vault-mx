/**
 * lectura-demanda.e2e-spec.ts — 🔒 §LECTURA-2 lote C (API_CONTRACT_LECTURA_2C §6, C-1..C-8) por HTTP contra Postgres REAL, sin mocks de
 * guards, pipes, filtro ni Prisma. El mundo (cartas, mercado, piezas, clientes) es el del arnés de §WSH; las tablas de demanda son
 * de esta suite mientras corre (`maxWorkers: 1`). `zzcentinela…` = texto de cliente inventado: no puede salir por ningún lado.
 */
import { createHash, randomBytes, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { createWshWorld, type WshCard, type WshWorld } from './helpers/wishlist-db';
import { toMexicoCityDateKey } from '../../src/common/business-days';
import { MarketingSearchMissService } from '../../src/modules/marketing/marketing-search-miss.service';
import { CardNameMatcherService } from '../../src/modules/catalog/card-name-matcher.service';
import { MarketingSearchVocabulary } from '../../src/modules/marketing/marketing-search-vocabulary';
import { DemandMatchService } from '../../src/modules/demand/demand-match.service';
import { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import { CatalogService } from '../../src/modules/catalog/catalog.service';
import { WishlistDemandService } from '../../src/modules/wishlist/wishlist-demand.service';
import { LecturaInventarioService } from '../../src/modules/lectura/lectura-inventario.service';
import { LecturaVentasDetalleService } from '../../src/modules/lectura/lectura-ventas-detalle.service';

jest.setTimeout(300_000);

const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
const RUN = randomBytes(3).toString('hex');
/** Solo letras: el filtro de datos personales no debe rozar el azar. */
const L = RUN.replace(/\d/g, (c) => 'ghijklmnop'[Number(c)]);
/** Se guardan YA normalizados (el guion se vuelve espacio al guardar una búsqueda real). */
const TERM_LOOSE = `zzcentinela huerfana${L}`;
const TERM_COVERED = `zzcentinela-cubierta${L}`;
const TERM_POKE = `mewzz${L}`;
const POKE_NAME = `Mewzz${L}`;
const SENTINEL = /zzcentinela/i;
/** Especie inventada y la errata que un cliente «teclea» (una letra de más, como «gengarr»). */
const SPECIES = `Gengar${L}`;
const TYPED = `gengar${L}r`;
const NOBODY = `Nadie${L}`;
let ipSeq = 0;
const freshIp = () => `198.51.${140 + Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

type Row = Record<string, any>;
const ORDENES = { puntaje: 'score', deseos: 'wishlist', busquedas: 'search', mercado: 'market' } as const;
const DIRECCIONES = ['asc', 'desc'] as const;

function keyPaths(v: unknown, prefix = '', acc = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keyPaths(x, `${prefix}[]`, acc));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      acc.add(`${prefix}.${k}`);
      keyPaths(x, `${prefix}.${k}`, acc);
    }
  }
  return acc;
}
const strip = ({ calculadoEn: _c, ...x }: any) => x;

describe('E2E — §LECTURA-2 lote C: demanda', () => {
  let w: WshWorld;
  let reader: string;
  const tokenIds: string[] = [];

  const dayAgo = (n: number) => new Date(Date.parse(`${toMexicoCityDateKey(new Date())}T00:00:00.000Z`) - n * 86400_000);
  const seedSearch = (cardId: string, perDay: number[]) =>
    w.h.prisma.searchDemandDaily.createMany({ data: perDay.map((people, i) => ({ cardId, day: dayAgo(i + 1), people })) });
  const seedTerm = (term: string, perDay: number[]) =>
    w.h.prisma.searchNoResultDaily.createMany({ data: perDay.map((people, i) => ({ termNormalized: term, day: dayAgo(i + 1), people })) });
  const want = async (cardId: string, accounts = 1, finish = 'normal') => {
    for (let i = 0; i < accounts; i++) {
      const p = await w.customer();
      const r = await w.h.api('POST', '/wishlist', { token: p.token, json: { cardId, finish, maxPct: 10 } });
      expect(r.status).toBe(201);
    }
  };
  const mkCard = (name: string) =>
    w.h.prisma.card.create({
      data: { externalId: `l2c-${RUN}-${randomUUID()}`, setId: w.setId, name, number: String(100 + Math.floor(Math.random() * 800)), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] },
    });

  const get = (qs = '', token: string | undefined = reader) => w.h.api('GET', `/lectura/demanda${qs ? `?${qs}` : ''}`, { token, headers: { 'x-forwarded-for': freshIp() } });
  const other = (path: string) => w.h.api('GET', `/lectura/${path}`, { token: reader, headers: { 'x-forwarded-for': freshIp() } });
  const rpc = (json: unknown, token = reader) => w.h.api('POST', '/lectura/mcp', { token, headers: { 'x-forwarded-for': freshIp() }, json: json as never });
  const mcp = (args: Record<string, unknown> = {}, name = 'demanda') => rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const ok = async (qs = '') => {
    const res = await get(qs);
    expect([qs, res.status, res.status === 200 ? '' : res.text]).toEqual([qs, 200, '']);
    return res.body as { calculadoEn: string; ventanaDias: number; orden: string; direccion: string; totalFilas: number; terminosSinCarta: number | null; fuentes: Row; filas: Row[] };
  };
  const panel = async (qs = '') => {
    const r = await w.h.api('GET', `/admin/reports/demand-gaps${qs}`, { token: w.adminToken });
    expect(r.status).toBe(200);
    return r.body as { totalRows: number; rows: Row[]; covered: Row[]; sources: Row; windowDays: number };
  };

  async function wipeDemand() {
    await w.h.prisma.wishlistItem.deleteMany({});
    await w.h.prisma.searchDemandDaily.deleteMany({});
    await w.h.prisma.searchNoResultDaily.deleteMany({});
    await w.h.prisma.demandTermMatch.deleteMany({});
    await w.h.prisma.configSetting.deleteMany({ where: { key: { in: ['marketing_search_log', 'demand_match_last_ok', 'demand_w_wishlist', 'demand_w_search', 'demand_search_window_days'] } } });
  }

  /** La siembra de C-2/C-3: una fila de cada clase. Las cartas son nuevas en cada llamada. */
  async function seedWorld() {
    const wishOnly = await w.card();
    const searchOnly = await w.card();
    const both = await w.card();
    const covered = await w.card();
    await want(wishOnly.id, 1);
    await want(both.id, 2);
    await w.market(wishOnly.id, 'normal', 30_000);
    await w.market(both.id, 'normal', 80_000);
    await w.market(searchOnly.id, 'normal', 90_000);
    await seedSearch(searchOnly.id, [1]);
    await seedSearch(both.id, [3, 2]);
    // Cubierta: su término ya resolvió a una carta que SÍ está a la venta.
    await w.market(covered.id, 'normal', 10_000);
    await w.piece(covered.id);
    await w.h.prisma.demandTermMatch.create({ data: { termNormalized: TERM_COVERED, status: 'matched', cardId: covered.id, matchedAt: new Date() } });
    await seedTerm(TERM_COVERED, [4, 4]);
    // Pokémon: el término resolvió a un nombre del catálogo.
    await w.h.prisma.demandTermMatch.create({ data: { termNormalized: TERM_POKE, status: 'pokemon', matchedName: POKE_NAME, matchedAt: new Date() } });
    await seedTerm(TERM_POKE, [4, 4]);
    // Término sin carta: con 20+20 personas es el PRIMERO del panel por búsquedas.
    await seedTerm(TERM_LOOSE, [20, 20]);
    return { wishOnly, searchOnly, both, covered };
  }

  beforeAll(async () => {
    w = await createWshWorld();
    // Vocabulario (se lee una vez y queda en caché): las palabras de los términos existen en el catálogo ANTES del primer reporte.
    await mkCard(`Zzcentinela huerfana${L} voz`);
    await mkCard(`${POKE_NAME} V`);
    await mkCard(`${POKE_NAME} VMAX`);
    await mkCard(`${SPECIES} V`);
    await mkCard(`${SPECIES} VMAX`);
    await w.h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    const r = await w.h.api('POST', '/admin/lectura/tokens', { token: w.adminToken, json: { label: 'e2e demanda' } });
    expect(r.status).toBe(201);
    reader = r.body.token;
    tokenIds.push(r.body.id);
  });

  beforeEach(wipeDemand);

  afterAll(async () => {
    if (!w) return;
    await wipeDemand();
    await w.h.prisma.inventoryItem.updateMany({ where: { folio: { startsWith: `WSH-${w.run}-` } }, data: { status: 'withdrawn' } });
    await w.h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: { in: tokenIds } } });
    await w.h.prisma.marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await w.close();
  });

  it('C-1: tools/list = 6 solo lectura, 1.3.0, instructions nombra demanda; MCP ≡ REST; auditoría; argumentos cerrados; 400 y 401', async () => {
    await seedWorld();
    const list = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = list.body.result.tools as any[];
    expect(tools.map((t) => t.name)).toEqual(['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda']);
    expect(tools.every((t) => t.annotations.readOnlyHint === true && t.inputSchema.additionalProperties === false)).toBe(true);
    expect(Object.keys(tools[5].inputSchema.properties).sort()).toEqual(['direccion', 'limit', 'orden']);
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init.body.result.serverInfo.version).toBe('1.3.0');
    expect(init.body.result.instructions).toContain('`demanda`');

    const rest = await ok('orden=busquedas&direccion=asc&limit=3');
    expect([rest.orden, rest.direccion, rest.filas.length]).toEqual(['busquedas', 'asc', 3]);
    const res = await mcp({ orden: 'busquedas', direccion: 'asc', limit: 3 });
    expect(res.body.result.isError).toBe(false);
    expect(strip(JSON.parse(res.body.result.content[0].text))).toEqual(strip(rest));
    const def = await ok();
    expect([def.orden, def.direccion, def.ventanaDias]).toEqual(['puntaje', 'desc', 30]);
    // Vacío ≡ ausente (clase ORDEN) y un parámetro desconocido se ignora en REST.
    expect(strip(await ok('orden=&direccion=&limit=&otra=1'))).toEqual(strip(def));

    const audit = await w.h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] }, orderBy: { createdAt: 'desc' }, take: 3 });
    const hoy = toMexicoCityDateKey(new Date());
    expect(audit.map((a) => a.after)).toEqual([
      { route: 'demanda', period: hoy, rows: def.filas.length },
      { route: 'demanda', period: hoy, rows: def.filas.length },
      { route: 'demanda', period: hoy, rows: 3, canal: 'mcp' },
    ]);

    for (const args of [{ sort: 'score' }, { dir: 'asc' }, { cursor: 'x' }, { limit: '5' }, { orden: 1 }, { limit: 1.5 }]) {
      const bad = await mcp(args);
      expect([args, bad.body.error?.code]).toEqual([args, -32602]);
    }
    for (const [qs, field] of [['orden=score', 'orden'], ['orden=Puntaje', 'orden'], ['direccion=up', 'direccion'], ['limit=0', 'limit'], ['limit=201', 'limit'], ['limit=005', 'limit'], ['limit=x', 'limit']]) {
      const bad = await get(qs);
      expect([qs, bad.status, bad.body.error?.code, bad.body.error?.details?.field]).toEqual([qs, 400, 'VALIDATION_ERROR', field]);
    }
    const badEnum = await get('orden=nada');
    expect(badEnum.body.error.details.allowed).toEqual(['puntaje', 'deseos', 'busquedas', 'mercado']);
    const badMcp = await mcp({ limit: 201 });
    expect([badMcp.body.result.isError, JSON.parse(badMcp.body.result.content[0].text).details.field]).toEqual([true, 'limit']);
    for (const qs of ['orden=puntaje&orden=deseos', 'orden[]=puntaje', 'limit=1&limit=2']) {
      const bad = await get(qs);
      expect([qs, bad.status]).toEqual([qs, 400]);
    }

    const mk = await w.h.api('POST', '/admin/marketing/tokens', { token: w.adminToken, json: { label: 'e2e demanda marketing' } });
    tokenIds.push(mk.body.id);
    const revoked = await w.h.api('POST', '/admin/lectura/tokens', { token: w.adminToken, json: { label: 'e2e demanda revocada' } });
    tokenIds.push(revoked.body.id);
    await w.h.prisma.marketingApiToken.update({ where: { id: revoked.body.id }, data: { revokedAt: new Date() } });
    for (const t of [mk.body.token, w.adminToken, revoked.body.token, undefined]) {
      const bad = await w.h.api('GET', '/lectura/demanda', { token: t, headers: { 'x-forwarded-for': freshIp() } });
      expect(bad.status).toBe(401);
    }
  });

  it('C-2: cuadra con el panel en las 8 combinaciones (sin `term`, después el corte); limit:1 con un término primero', async () => {
    const s = await seedWorld();
    for (const [orden, sort] of Object.entries(ORDENES)) {
      for (const direccion of DIRECCIONES) {
        const p = await panel(`?sort=${sort}&dir=${direccion}&limit=200`);
        const out = await ok(`orden=${orden}&direccion=${direccion}&limit=200`);
        const noTerm = p.rows.filter((r) => r.kind !== 'term');
        const signal = (r: Row, k: string) => r.signals.find((x: Row) => x.kind === k);
        const combo = `${orden}/${direccion}`;
        expect([combo, out.filas.map((f) => [f.tipo, f.cardId, f.nombre, f.set, f.acabado, f.deseos, f.personas, f.diasConDosOMas, f.puntaje, f.senalBaja, f.mercadoCents, f.compraHoyCents, f.cartasEnCatalogo])]).toEqual([
          combo,
          noTerm.map((r) => [
            r.kind === 'card' ? 'carta' : 'pokemon',
            r.cardId,
            r.cardName,
            r.setName,
            r.finish,
            signal(r, 'wishlist')?.count ?? 0,
            signal(r, 'search')?.count ?? 0,
            signal(r, 'search')?.days ?? 0,
            r.score,
            r.lowSignal,
            r.marketCents,
            r.buylistTodayCents,
            r.catalogCount ?? null,
          ]),
        ]);
        expect([combo, out.totalFilas + out.terminosSinCarta!]).toEqual([combo, p.totalRows]);
        expect([combo, out.terminosSinCarta]).toEqual([combo, 1]);
      }
    }
    // Controles de la siembra: el panel SÍ tiene el término (primero por búsquedas) y la cubierta.
    const p1 = await panel('?sort=search&limit=1');
    expect([p1.rows[0].kind, p1.rows[0].term]).toEqual(['term', TERM_LOOSE]);
    expect((await panel()).covered.map((c) => c.term)).toContain(TERM_COVERED);
    const one = await ok('orden=busquedas&limit=1');
    const firstCard = (await panel('?sort=search&limit=200')).rows.find((r) => r.kind !== 'term')!;
    expect(one.filas).toHaveLength(1);
    expect([one.filas[0].nombre, one.totalFilas, one.terminosSinCarta]).toEqual([firstCard.cardName, 4, 1]);
    // Las cuatro filas y sus clases; `numero` sale del catálogo.
    const all = await ok();
    const byId = new Map(all.filas.map((f) => [f.cardId, f]));
    expect([byId.get(s.wishOnly.id)?.numero, byId.get(s.both.id)?.numero, byId.get(s.searchOnly.id)?.numero]).toEqual([s.wishOnly.number, s.both.number, s.searchOnly.number]);
    expect(all.filas.filter((f) => f.tipo === 'pokemon')).toEqual([
      {
        tipo: 'pokemon', cardId: null, nombre: POKE_NAME, set: null, numero: null, acabado: null, deseos: 0, personas: 8, diasConDosOMas: 2,
        puntaje: 8, senalBaja: false, preciosCalculados: false, mercadoCents: null, compraHoyCents: null, cartasEnCatalogo: 2,
      },
    ]);
    expect(byId.has(s.covered.id)).toBe(false);
    expect(all.fuentes).toEqual({ deseos: 'ok', busquedas: 'ok', ultimoCruce: null });
    await w.h.prisma.configSetting.create({ data: { key: 'demand_match_last_ok', valueJson: '2026-01-02T03:04:05.000Z' } });
    expect((await ok()).fuentes.ultimoCruce).toBe('2026-01-02T03:04:05.000Z');
  });

  it('C-3: los términos centinela (sin carta y cubierto) y la errata cruzada no salen en REST, MCP, errores, logs ni auditoría; claves ≡ lectura-keys.json', async () => {
    // La errata: un término que `demand-match` cruza por parecido con la especie del catálogo (5 personas, 2 días: califica para el cruce).
    // El filtro de vocabulario la descartaría al leer; se le deja pasar para medir el cruce por parecido.
    const vocabulary = w.h.app.get(MarketingSearchVocabulary);
    const allows = vocabulary.allows.bind(vocabulary);
    const vocab = jest.spyOn(vocabulary, 'allows').mockImplementation(async (t: string, now?: number) => t === TYPED || allows(t, now));
    await seedTerm(TYPED, [3, 2]);
    await w.h.app.get(DemandMatchService).run();
    expect(await w.h.prisma.demandTermMatch.findUniqueOrThrow({ where: { termNormalized: TYPED }, select: { status: true, matchedName: true } })).toEqual({ status: 'pokemon', matchedName: SPECIES });
    // Un nombre guardado que hoy ninguna carta contiene.
    await w.h.prisma.demandTermMatch.create({ data: { termNormalized: `viejo${L}`, status: 'pokemon', matchedName: NOBODY, matchedAt: new Date() } });
    await seedTerm(`viejo${L}`, [9, 9]);
    // Después del cruce: el término sin carta se siembra cuando `demand-match` ya corrió (si no, lo ligaría a la carta del vocabulario).
    await seedWorld();
    // Control: el panel SÍ ve los dos textos (si no, la prueba no mediría nada).
    expect(JSON.stringify(await panel('?limit=200'))).toContain(TERM_LOOSE);
    expect(JSON.stringify(await panel('?limit=200'))).toContain(TERM_COVERED);

    const logged: string[] = [];
    const sink = (...a: unknown[]) => void logged.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' '));
    const spies: jest.SpyInstance[] = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((m) => jest.spyOn(Logger.prototype, m).mockImplementation(sink as never));
    for (const stream of [process.stdout, process.stderr]) {
      const real = stream.write.bind(stream);
      spies.push(jest.spyOn(stream, 'write').mockImplementation(((c: any, ...rest: any[]) => (logged.push(String(c)), real(c, ...rest))) as never));
    }
    const texts: string[] = [];
    try {
      for (const qs of ['', 'orden=busquedas&limit=200', 'orden=deseos&direccion=asc&limit=1']) texts.push((await get(qs)).text);
      texts.push((await mcp({ orden: 'busquedas', limit: 200 })).text);
      texts.push((await get('limit=999')).text, (await mcp({ limit: 999 })).text, (await mcp({ x: 1 })).text);
      // Errores internos cuyo mensaje arrastra el texto del cliente: una fuente y las dos.
      spies.push(jest.spyOn(w.h.prisma.searchDemandDaily, 'findMany').mockRejectedValueOnce(new Error(`boom ${TERM_LOOSE}`)));
      texts.push((await get()).text);
      spies.push(jest.spyOn(w.h.prisma.searchDemandDaily, 'findMany').mockRejectedValueOnce(new Error(`boom ${TERM_LOOSE}`)));
      spies.push(jest.spyOn(w.h.app.get(WishlistDemandService), 'report').mockRejectedValueOnce(new Error(`boom ${TERM_COVERED}`)));
      const both = await get();
      expect(both.status).toBe(500);
      texts.push(both.text);
    } finally {
      spies.forEach((s) => s.mockRestore());
      vocab.mockRestore();
    }
    const after = await (async () => {
      const v = jest.spyOn(vocabulary, 'allows').mockImplementation(async (t: string, now?: number) => t === TYPED || allows(t, now));
      try {
        return await ok('limit=200');
      } finally {
        v.mockRestore();
      }
    })();
    expect(after.filas.find((f) => f.nombre === SPECIES)).toMatchObject({ tipo: 'pokemon', cardId: null, personas: 5 });
    expect(after.filas.map((f) => f.nombre)).not.toContain(NOBODY);
    const audit = await w.h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] } });
    expect(audit.length).toBeGreaterThan(0);
    expect(logged.length).toBeGreaterThan(0); // control: la captura de logs sí ve algo
    for (const t of [...texts, ...logged, JSON.stringify(audit), JSON.stringify(after)]) {
      expect(t).not.toMatch(SENTINEL);
      expect(t.toLowerCase()).not.toContain(TYPED);
    }

    const out = await ok('limit=200');
    expect([...keyPaths(out)].sort()).toEqual(JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')).demanda);
    expect(JSON.stringify(out)).not.toMatch(/term"|"key"|covered|image|userId|@e2e\.local/i);
  });

  it('C-4: compraHoyCents = /buylist/quote de ese acabado NM; solo búsqueda ⇒ preciosCalculados:false y ambos null; sin mercado ⇒ null, nunca 0', async () => {
    const wished = await w.card();
    const searched = await w.card();
    const noMarket = await w.card();
    await want(wished.id, 2, 'reverse_holo');
    await want(wished.id, 1, 'normal');
    await want(noMarket.id, 1);
    await w.market(wished.id, 'reverse_holo', 123_400);
    await w.market(wished.id, 'normal', 5_000);
    await w.market(searched.id, 'normal', 70_000);
    await seedSearch(searched.id, [2, 2]);
    const out = await ok('limit=200');
    const row = (c: WshCard) => out.filas.find((f) => f.cardId === c.id)!;
    const quote = await w.h.api('POST', '/buylist/quote', { json: { cardId: wished.id, productType: 'raw', rawCondition: 'NM', finish: 'reverse_holo' }, headers: { 'x-forwarded-for': freshIp() } });
    expect([quote.status, quote.body.quote?.status]).toEqual([200, 'cotizada']);
    expect(quote.body.quote.quotedPriceCents).toBeGreaterThan(0);
    expect(row(wished)).toMatchObject({ acabado: 'reverse_holo', preciosCalculados: true, mercadoCents: 123_400, compraHoyCents: quote.body.quote.quotedPriceCents });
    expect(row(searched)).toMatchObject({ acabado: null, deseos: 0, personas: 4, preciosCalculados: false, mercadoCents: null, compraHoyCents: null });
    expect(row(noMarket)).toMatchObject({ preciosCalculados: true, mercadoCents: null, compraHoyCents: null });
  });

  it('C-5: cada fuente caída y búsquedas apagadas ⇒ `fuentes` y `null` de §2; las dos caídas ⇒ error, nunca lista vacía', async () => {
    const s = await seedWorld();
    const row = (out: { filas: Row[] }, c: WshCard) => out.filas.find((f) => f.cardId === c.id);

    await w.h.prisma.configSetting.create({ data: { key: 'marketing_search_log', valueJson: 'off' } });
    const off = await ok('limit=200');
    expect([off.fuentes.deseos, off.fuentes.busquedas, off.terminosSinCarta]).toEqual(['ok', 'apagadas', null]);
    expect(row(off, s.both)).toMatchObject({ deseos: 2, personas: null, diasConDosOMas: null, preciosCalculados: true });
    await w.h.prisma.configSetting.delete({ where: { key: 'marketing_search_log' } });

    const boom = jest.spyOn(w.h.prisma.searchDemandDaily, 'findMany').mockRejectedValueOnce(new Error('boom'));
    const noSearch = await ok('limit=200');
    boom.mockRestore();
    expect([noSearch.fuentes.deseos, noSearch.fuentes.busquedas, noSearch.terminosSinCarta]).toEqual(['ok', 'error', null]);
    expect(row(noSearch, s.both)).toMatchObject({ deseos: 2, personas: null, diasConDosOMas: null });

    const wl = jest.spyOn(w.h.app.get(WishlistDemandService), 'report').mockRejectedValueOnce(new Error('boom'));
    const noWish = await ok('limit=200');
    wl.mockRestore();
    expect([noWish.fuentes.deseos, noWish.fuentes.busquedas, noWish.terminosSinCarta]).toEqual(['error', 'ok', 1]);
    expect(row(noWish, s.both)).toMatchObject({ deseos: null, personas: 5, preciosCalculados: false, mercadoCents: null, compraHoyCents: null });
    // La lectura de términos falla DESPUÉS de las búsquedas por carta: lo leído (> 0) se emite como mínimo; los ceros son `null`.
    const terms = jest.spyOn(w.h.app.get(MarketingSearchMissService), 'readAllForDemand').mockResolvedValueOnce(null);
    const partial = await ok('limit=200');
    terms.mockRestore();
    expect([partial.fuentes.busquedas, partial.terminosSinCarta]).toEqual(['error', null]);
    expect(row(partial, s.both)).toMatchObject({ deseos: 2, personas: 5, diasConDosOMas: 2 });
    expect(row(partial, s.searchOnly)).toMatchObject({ personas: 1, diasConDosOMas: null });
    expect(row(partial, s.wishOnly)).toMatchObject({ personas: null, diasConDosOMas: null });
    // Fuente en `ok`: el 0 es medido.
    expect(row(await ok('limit=200'), s.searchOnly)).toMatchObject({ deseos: 0, personas: 1, diasConDosOMas: 0 });

    const w2 = jest.spyOn(w.h.app.get(WishlistDemandService), 'report').mockRejectedValue(new Error('boom'));
    const s2 = jest.spyOn(w.h.prisma.searchDemandDaily, 'findMany').mockRejectedValue(new Error('boom'));
    try {
      const res = await get();
      expect([res.status, res.body.filas]).toEqual([500, undefined]);
      const viaMcp = await mcp();
      expect([viaMcp.body.error?.code, viaMcp.body.result]).toEqual([-32603, undefined]);
    } finally {
      w2.mockRestore();
      s2.mockRestore();
    }
  });

  /** Huella de TODA la base salvo `AuditLog` y `lastUsedAt`: una fila nueva, borrada o cambiada la mueve. */
  async function fingerprint(): Promise<Record<string, string>> {
    const tables = await w.h.prisma.$queryRaw<{ t: string }[]>`SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' AND tablename NOT IN ('AuditLog')`;
    const out: Record<string, string> = {};
    for (const { t } of tables) {
      const expr = t === 'MarketingApiToken' ? `(to_jsonb(x) - 'lastUsedAt')::text` : 'x::text';
      // Nombres de tabla tomados del catálogo de Postgres (no de entrada de usuario).
      const [r] = await w.h.prisma.$queryRawUnsafe<{ n: number; h: string }[]>(`SELECT count(*)::int AS n, coalesce(sum(hashtextextended(${expr}, 0)), 0)::text AS h FROM "${t}" x`);
      out[t] = `${r.n}:${r.h}`;
    }
    return out;
  }
  /** Foto de las tablas de precios: cuántas filas y la última escritura. */
  async function priceTables() {
    const run = await w.h.prisma.listingPriceRun.aggregate({ _count: true, _max: { startedAt: true, finishedAt: true } });
    const row = await w.h.prisma.listingPrice.aggregate({ _count: true, _max: { computedAt: true } });
    const ref = await w.h.prisma.priceReference.aggregate({ _count: true, _max: { capturedDate: true } });
    return { run, row, ref };
  }

  it('C-6: con piezas SIN fila de precio, el conector no escribe ni encola; la tienda y el panel siguen encolando', async () => {
    const s = await seedWorld();
    // Una carta deseada con una pieza publicada sin precio: pasa por `sellableByIds`; la cubierta, por `cardIdsWithSellable`.
    const pending = await w.card();
    await want(pending.id, 1);
    await w.piece(pending.id, { listCents: null });
    // Y una pieza sin precio en una carta del Pokémon buscado: la tercera entrada a `salesFor` (la de los nombres de catálogo).
    const poke = await w.h.prisma.card.findFirstOrThrow({ where: { setId: w.setId, name: `${POKE_NAME} V` } });
    const pokePiece = await w.piece(poke.id, { listCents: null });
    const listings = w.h.app.get(ListingPriceService);
    await listings.idle();
    const unpriced = await w.h.prisma.inventoryItem.count({ where: { cardId: { in: [s.covered.id, pending.id] }, status: 'listed' } });
    const withRow = await w.h.prisma.listingPrice.count({ where: { inventoryItem: { cardId: { in: [s.covered.id, pending.id] } } } });
    expect([unpriced, withRow]).toEqual([2, 0]); // control: hay piezas sin fila
    expect(await listings.isFormulaStale()).toBe(false); // control: con la fórmula al día, el lector SÍ encola

    const enqueue = jest.spyOn(listings, 'enqueue');
    const sales = jest.spyOn(listings, 'salesFor');
    const writes: string[] = [];
    let counting = false;
    w.h.prisma.$use(async (params, next) => {
      if (counting && /^(create|update|upsert|delete)/.test(params.action)) writes.push(`${params.model}.${params.action}`);
      return next(params);
    });
    const before = await fingerprint();
    const prices = await priceTables();
    counting = true;
    await ok('limit=200');
    // Las tres entradas pasan por aquí: deseos, cartas y Pokémon.
    expect(sales.mock.calls.filter((c) => c[0].some((i) => i.id === pokePiece)).length).toBeGreaterThan(0);
    expect((await mcp({ orden: 'mercado' })).body.result.isError).toBe(false);
    await listings.idle();
    counting = false;
    expect(enqueue.mock.calls).toEqual([]);
    expect(sales.mock.calls.length).toBeGreaterThan(0);
    expect(sales.mock.calls.filter((c) => c[2]?.readOnly !== true)).toEqual([]);
    expect(await priceTables()).toEqual(prices);
    expect(await fingerprint()).toEqual(before);
    expect(writes.filter((x) => !/^(AuditLog\.create|MarketingApiToken\.update)/.test(x))).toEqual([]);

    // Los demás llamadores NO cambian: el panel y la tienda siguen encolando `missing_row`.
    const missingRow = () => enqueue.mock.calls.filter((c) => c[0] === 'missing_row').length;
    const calls: Array<[string, () => Promise<unknown>]> = [
      ['panel demand-gaps', () => panel('?limit=200')],
      ['CatalogService.cardIdsWithSellable', () => w.h.app.get(CatalogService).cardIdsWithSellable([s.covered.id])],
      ['CatalogService.sellableByIds', async () => w.h.app.get(CatalogService).sellableByIds((await w.h.prisma.inventoryItem.findMany({ where: { cardId: s.covered.id }, select: { id: true } })).map((i) => i.id))],
      ['tienda GET /catalog/cards/:id', () => w.h.api('GET', `/catalog/cards/${s.covered.id}`, { headers: { 'x-forwarded-for': freshIp() } })],
    ];
    for (const [who, call] of calls) {
      // Primero se espera la corrida anterior y DESPUÉS se borran sus filas: la pieza vuelve a estar sin precio.
      await listings.idle();
      await w.h.prisma.listingPrice.deleteMany({ where: { inventoryItem: { cardId: { in: [s.covered.id, pending.id] } } } });
      enqueue.mockClear();
      await call();
      expect([who, missingRow() > 0]).toEqual([who, true]);
    }
    await listings.idle();
    await w.h.prisma.inventoryItem.update({ where: { id: pokePiece }, data: { status: 'withdrawn' } });
    enqueue.mockRestore();
    sales.mockRestore();
  });

  type Computes = { compute: (...a: unknown[]) => Promise<unknown>; turnWaitMs: number };

  it('C-7: 8 peticiones mezcladas con `inventario` y `ventas_detalle` ⇒ nunca 2 calculando; 200 o 429, 0 5xx; turno libre tras error', async () => {
    await seedWorld();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LecturaDemandaService } = require('../../src/modules/lectura/lectura-demanda.service');
    const demand = w.h.app.get(LecturaDemandaService) as unknown as Computes;
    const stock = w.h.app.get(LecturaInventarioService) as unknown as Computes;
    const detail = w.h.app.get(LecturaVentasDetalleService) as unknown as Computes;
    let running = 0;
    let peak = 0;
    let gate: Promise<void> | null = null;
    let entered: () => void = () => undefined;
    let open: () => void = () => undefined;
    const spies = [demand, stock, detail].map((inner) => {
      const real = inner.compute.bind(inner);
      return jest.spyOn(inner, 'compute').mockImplementation(async (...a) => {
        running += 1;
        peak = Math.max(peak, running);
        try {
          await new Promise((r) => setTimeout(r, 30));
          if (gate) {
            entered();
            await gate;
          }
          return await real(...a);
        } finally {
          running -= 1;
        }
      });
    });
    const d = () => get('limit=1');
    const inv = () => other('inventario?limit=1');
    const vd = () => other('ventas-detalle?limit=1');
    try {
      const all = await Promise.all([d(), inv(), vd(), d(), inv(), d(), vd(), d()]);
      const codes = all.map((r) => r.status);
      expect(peak).toBe(1);
      expect(codes.filter((c) => c !== 200 && c !== 429)).toEqual([]);
      expect(codes).toContain(200);
      expect(spies[0].mock.calls.length).toBeGreaterThan(0);

      for (const x of [demand, stock, detail]) x.turnWaitMs = 0;
      const busy = ['429', '5', { retryAfterSeconds: 5 }];
      const shape = (r: { status: number; headers: Record<string, unknown>; body: any }) => [String(r.status), r.headers['retry-after'], r.body.error?.details];
      for (const [holder, others] of [[d, [inv, vd, d]], [inv, [d]], [vd, [d]]] as const) {
        gate = new Promise<void>((r) => (open = r));
        const inside = new Promise<void>((r) => (entered = r));
        const held = holder().then((r) => r);
        await inside;
        gate = null;
        for (const o of others) expect(shape(await o())).toEqual(busy);
        const viaMcp = await mcp();
        expect([viaMcp.status, viaMcp.body.result.isError, JSON.parse(viaMcp.body.result.content[0].text).details]).toEqual([200, true, { retryAfterSeconds: 5 }]);
        // Un parámetro inválido no espera turno.
        expect((await get('orden=nada')).status).toBe(400);
        expect((await get('limit=0')).status).toBe(400);
        open();
        expect((await held).status).toBe(200);
      }
      spies[0].mockImplementationOnce(async () => {
        throw new Error('fallo forzado C-7');
      });
      expect((await d()).status).toBe(500);
      expect((await d()).status).toBe(200);
      expect((await inv()).status).toBe(200);
    } finally {
      open();
      for (const x of [demand, stock, detail]) x.turnWaitMs = 10_000;
      spies.forEach((sp) => sp.mockRestore());
    }
  });

  it('§5 sin tope de 300 Pokémon: 301 nombres buscados y sin stock ⇒ 301 filas `pokemon` en el panel, en REST y en MCP', async () => {
    // Un nombre por carta, todo letras y de largo fijo: ninguno es subcadena de otro. Personas distintas ⇒ orden sin empates.
    // Las letras van revueltas a propósito: con un prefijo común largo el índice de trigramas se encarece y el lote roza los 500 ms del matcher.
    const letters = (i: number) => [...createHash('sha256').update(`${RUN}-${i}`).digest().subarray(0, 8)].map((b) => String.fromCharCode(97 + (b % 26))).join('');
    const az = (n: number) => String.fromCharCode(97 + Math.floor(n / 26), 97 + (n % 26));
    const names = Array.from({ length: 301 }, (_, i) => `Q${letters(i)}${az(i)}`);
    const cards = names.map((name, i) => ({
      id: randomUUID(), externalId: `l2c-${RUN}-lote-${i}`, setId: w.setId, name, number: String(i), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal' as const],
    }));
    await w.h.prisma.card.createMany({ data: cards });
    // Como tras el autovacuum: sin esto la lista pendiente del índice GIN (inserciones recientes de la suite) hace vencer los 500 ms del matcher a ratos.
    await w.h.prisma.$executeRaw`SELECT gin_clean_pending_list('"Card_name_fold_trgm_idx"'::regclass)`;
    await w.h.prisma.demandTermMatch.createMany({ data: names.map((n) => ({ termNormalized: n.toLowerCase(), status: 'pokemon' as const, matchedName: n, matchedAt: new Date() })) });
    await w.h.prisma.searchNoResultDaily.createMany({ data: names.map((n, i) => ({ termNormalized: n.toLowerCase(), day: dayAgo(1), people: i + 1 })) });
    try {
      // Panel: el total y el CSV (todas las filas).
      const p = await panel('?limit=200');
      expect(p.totalRows).toBe(301);
      const csv = await w.h.api('GET', '/admin/reports/demand-gaps/export.csv', { token: w.adminToken });
      expect(csv.status).toBe(200);
      const csvNames = csv.text.trim().split('\n').slice(1).filter((l) => l.startsWith('pokemon,')).map((l) => l.split('"')[3]);
      expect([...csvNames].sort()).toEqual([...names].sort());
      // Conector: las dos direcciones (200 + 200) cubren las 301; cada una cuadra con el panel en orden y cifras (§5).
      const seen = new Set<string>();
      for (const direccion of DIRECCIONES) {
        const panelRows = (await panel(`?sort=score&dir=${direccion}&limit=200`)).rows;
        const rest = await ok(`direccion=${direccion}&limit=200`);
        const viaMcp = JSON.parse((await mcp({ direccion, limit: 200 })).body.result.content[0].text);
        expect(strip(viaMcp)).toEqual(strip(rest));
        expect([rest.totalFilas, rest.terminosSinCarta]).toEqual([301, 0]);
        expect(rest.filas.map((f) => [f.tipo, f.nombre, f.personas, f.puntaje, f.cartasEnCatalogo])).toEqual(
          panelRows.map((r) => ['pokemon', r.cardName, r.searchPeople, r.score, r.catalogCount]),
        );
        for (const f of rest.filas) seen.add(f.nombre as string);
      }
      expect([...seen].sort()).toEqual([...names].sort());
    } finally {
      await w.h.prisma.card.deleteMany({ where: { id: { in: cards.map((c) => c.id) } } });
    }
  });

  it('C-11: con 301 nombres ninguna llamada a `cardsByNames` lleva más de 100; si falla el segundo lote, falla el reporte entero y la petición siguiente sale', async () => {
    const az = (n: number) => String.fromCharCode(97 + Math.floor(n / 26), 97 + (n % 26));
    const letters = (i: number) => [...createHash('sha256').update(`${RUN}-c11-${i}`).digest().subarray(0, 8)].map((b) => String.fromCharCode(97 + (b % 26))).join('');
    const names = Array.from({ length: 301 }, (_, i) => `W${letters(i)}${az(i)}`);
    const cards = names.map((name, i) => ({
      id: randomUUID(), externalId: `l2c-${RUN}-c11-${i}`, setId: w.setId, name, number: String(i), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal' as const],
    }));
    await w.h.prisma.card.createMany({ data: cards });
    await w.h.prisma.$executeRaw`SELECT gin_clean_pending_list('"Card_name_fold_trgm_idx"'::regclass)`;
    await w.h.prisma.demandTermMatch.createMany({ data: names.map((n) => ({ termNormalized: n.toLowerCase(), status: 'pokemon' as const, matchedName: n, matchedAt: new Date() })) });
    await w.h.prisma.searchNoResultDaily.createMany({ data: names.map((n) => ({ termNormalized: n.toLowerCase(), day: dayAgo(1), people: 1 })) });
    const real = CardNameMatcherService.prototype.cardsByNames;
    let sizes: number[] = [];
    let failAt = 0;
    const spy = jest.spyOn(CardNameMatcherService.prototype, 'cardsByNames').mockImplementation(async function (this: CardNameMatcherService, lot: string[]) {
      sizes.push(lot.length);
      if (sizes.length === failAt) throw new Error('fallo forzado C-11');
      return real.call(this, lot);
    });
    const requests = {
      panel: () => w.h.api('GET', '/admin/reports/demand-gaps?limit=200', { token: w.adminToken }),
      rest: () => get('limit=200'),
      mcp: () => mcp({ limit: 200 }),
    };
    try {
      for (const [who, send] of Object.entries(requests)) {
        sizes = [];
        expect([who, (await send()).status]).toEqual([who, 200]);
        expect([who, sizes.filter((n) => n > 100), sizes.reduce((a, b) => a + b, 0)]).toEqual([who, [], 301]);
      }
      failAt = 2;
      for (const [who, send] of Object.entries(requests)) {
        sizes = [];
        const res = await send();
        // MCP responde el error dentro de JSON-RPC (HTTP 200); panel y REST, 500. Ninguno trae una sola fila.
        const failed = who === 'mcp' ? [res.status, res.body.error?.code, res.body.result] : [res.status, res.body.error?.code, res.body.rows ?? res.body.filas];
        expect([who, ...failed]).toEqual(who === 'mcp' ? [who, 200, -32603, undefined] : [who, 500, 'INTERNAL', undefined]);
        expect([who, names.filter((n) => res.text.includes(n))]).toEqual([who, []]);
        expect([who, sizes.length]).toEqual([who, 2]);
      }
      failAt = 0;
      expect((await panel('?limit=200')).totalRows).toBe(301);
      expect((await ok('limit=200')).totalFilas).toBe(301);
      expect(JSON.parse((await mcp({ limit: 200 })).body.result.content[0].text).totalFilas).toBe(301);
    } finally {
      spy.mockRestore();
      await w.h.prisma.card.deleteMany({ where: { id: { in: cards.map((c) => c.id) } } });
    }
  });

  it('C-8: 300 cartas deseadas y 1 000 buscadas ⇒ respuesta < 10 s', async () => {
    const people = await Promise.all([w.customer(), w.customer(), w.customer()]);
    const day = new Date(new Date().toISOString().slice(0, 10));
    const cards = Array.from({ length: 1300 }, (_, i) => ({
      id: randomUUID(), externalId: `l2c-${RUN}-load-${i}`, setId: w.setId, name: `Carga L2C ${RUN} ${String(i).padStart(4, '0')}`, number: String(i), rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal' as const],
    }));
    await w.h.prisma.card.createMany({ data: cards });
    await w.h.prisma.priceReference.createMany({
      data: cards.map((c, i) => ({ cardId: c.id, productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const, source: 'manual' as const, isManualOverride: true, priceMxnCents: 10_000 + i, capturedDate: day })),
    });
    await w.h.prisma.wishlistItem.createMany({ data: cards.slice(0, 300).map((c, i) => ({ userId: people[i % 3].id, cardId: c.id, finish: 'normal' as const, maxPct: 10 })) });
    await w.h.prisma.searchDemandDaily.createMany({ data: cards.slice(300).map((c) => ({ cardId: c.id, day: dayAgo(1), people: 2 })) });
    // Piezas publicadas SIN fila de precio en 200 de las buscadas y 50 de las deseadas: el camino caro (cálculo en vivo).
    await w.h.prisma.inventoryItem.createMany({
      data: [...cards.slice(0, 50), ...cards.slice(300, 500)].map((c, i) => ({
        folio: `WSH-${w.run}-load-${i}`, cardId: c.id, productType: 'raw' as const, rawCondition: 'NM' as const, finish: 'normal' as const, ownerType: 'platform' as const, status: 'listed' as const, acquisitionType: 'compra' as const, acquisitionCostCents: 1000, listPriceCents: i % 2 === 0 ? 20_000 : null,
      })),
    });
    try {
      const t0 = Date.now();
      const out = await ok('limit=200');
      const ms = Date.now() - t0;
      // eslint-disable-next-line no-console
      console.log(`C-8: 300 deseadas + 1 000 buscadas: ${ms} ms, totalFilas ${out.totalFilas}`);
      expect(out.filas).toHaveLength(200);
      expect(out.totalFilas).toBeGreaterThan(1000);
      expect(ms).toBeLessThan(10_000);
    } finally {
      await w.h.prisma.wishlistItem.deleteMany({});
      await w.h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `WSH-${w.run}-load-` } } });
      await w.h.prisma.priceReference.deleteMany({ where: { cardId: { in: cards.map((c) => c.id) } } });
      await w.h.prisma.card.deleteMany({ where: { id: { in: cards.map((c) => c.id) } } });
    }
  });
});

