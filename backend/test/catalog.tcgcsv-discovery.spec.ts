import { evaluateDiscoveryGroup, MAX_NEW_GROUPS_PER_RUN, normalizePromoName } from '../src/modules/catalog/tcgcsv-group-discovery';
import { TcgcsvGroupDiscoveryService } from '../src/modules/catalog/tcgcsv-group-discovery.service';

// §MOTOR-CARTAS B3: el piso de groupId se prueba aparte (integración, C13); aquí es 0 para medir solo las reglas de AUTO-F.
jest.mock('../src/modules/catalog/tcgcsv-floor', () => ({ computeExpansionFloor: jest.fn(async () => 0) }));

/** AUTO-F (docs/specs/AUTO_CATALOGO.md §F). Casos tomados de la medicion real de la categoria 3 (2026-11-09). */
const NOW = new Date('2026-11-09T12:00:00Z');
const prods = (n: number, withNumber = n) =>
  Array.from({ length: n }, (_, i) => ({ name: `Card ${i}`, number: i < withNumber ? String(i + 1) : null }));
const LIVE = [{ id: 'sv8', name: 'Surging Sparks' }];
const base = (name: string, over: Record<string, unknown> = {}) => ({
  group: { groupId: 9999, name, publishedOn: '2026-01-02T00:00:00' },
  products: prods(60),
  liveSets: LIVE,
  maxContentMatch: 0,
  now: NOW,
  ...over,
});

describe('evaluateDiscoveryGroup', () => {
  it('F1 promo con >=20 numerados, sin equivalente y publicada hace >7 dias ⇒ elegible', () => {
    expect(evaluateDiscoveryGroup(base('Alternate Art Promos'))).toEqual({ verdict: 'eligible', reasons: [] });
  });
  it('nombre que no es de promos ⇒ ignora (sin leer productos)', () => {
    expect(evaluateDiscoveryGroup(base('ME06: Delta Reign')).verdict).toBe('ignore');
  });
  it('menos de 20 numerados (McDonalds 12-16) ⇒ ignora; Player Placement (0) ⇒ ignora', () => {
    expect(evaluateDiscoveryGroup(base("McDonald's Promos 2019", { products: prods(12) })).verdict).toBe('ignore');
    expect(evaluateDiscoveryGroup(base('Player Placement Trainer Promos', { products: prods(4, 0) })).verdict).toBe('ignore');
  });
  it('nombre en el patron Y en la exclusion (Japan, Jumbo, Deck) ⇒ cuarentena', () => {
    expect(evaluateDiscoveryGroup(base('Japan Promos')).verdict).toBe('quarantine');
    expect(evaluateDiscoveryGroup(base('Jumbo Promos')).verdict).toBe('quarantine');
  });
  it('F4 set vivo con el mismo nombre / contenido >=30 % ⇒ ignora (covered); F5 coincidencia 10-30 % ⇒ cuarentena', () => {
    expect(evaluateDiscoveryGroup(base('Surging Sparks Promos', { liveSets: [{ id: 'x', name: 'Surging Sparks Promos' }] })).verdict).toBe('ignore');
    expect(evaluateDiscoveryGroup(base('Alternate Art Promos', { maxContentMatch: 0.3 })).verdict).toBe('ignore');
    expect(evaluateDiscoveryGroup(base('Alternate Art Promos', { maxContentMatch: 0.2 }))).toEqual({ verdict: 'quarantine', reasons: ['content_match_gray'] });
  });
  it('las 6 promos viejas (22872 SVP) ya estan cubiertas ⇒ ignora', () => {
    expect(evaluateDiscoveryGroup(base('SV: Scarlet & Violet Promo Cards', { group: { groupId: 22872, name: 'SV: Scarlet & Violet Promo Cards', publishedOn: '2023-03-31T00:00:00' } })).verdict).toBe('ignore');
  });
  it('publishedOn reciente (<7 dias) o ausente ⇒ cuarentena (caso real: Burger King Promos 2026-11-08)', () => {
    const recent = base('Burger King Promos', { group: { groupId: 2175, name: 'Burger King Promos', publishedOn: '2026-11-08T20:00:05Z' } });
    expect(evaluateDiscoveryGroup(recent)).toEqual({ verdict: 'quarantine', reasons: ['published_too_recent'] });
    expect(evaluateDiscoveryGroup(base('X Promos', { group: { groupId: 1, name: 'X Promos' } })).reasons).toContain('published_on_missing');
  });
  it('numerados entre 50 % y 80 % ⇒ cuarentena; <50 % ⇒ ignora', () => {
    expect(evaluateDiscoveryGroup(base('Z Promos', { products: prods(100, 65) })).reasons).toEqual(['numbered_ratio_gray']);
    expect(evaluateDiscoveryGroup(base('Z Promos', { products: prods(100, 30).concat(prods(0)) })).verdict).toBe('ignore');
  });
});

/** §MOTOR-CARTAS B3: la misma tabla sirve los sets «vivos» (consulta por `game`) y los ya importados (consulta por `externalId`). */
const setsMock = (existing: string[] = [], live: { id: string; name: string }[] = LIVE) =>
  jest.fn(async (args: any) => (args?.where?.externalId ? existing.map((externalId) => ({ externalId })) : live.map((l) => ({ id: `local-${l.id}`, externalId: l.id, name: l.name, series: null }))));

function svc(opts: { groups: any[]; products: Record<number, any[]>; existing?: string[]; audited?: boolean }) {
  const tcgcsv = {
    listGroups: jest.fn(async () => opts.groups),
    getCardProducts: jest.fn(async (id: number) => opts.products[id].map((p, i) => ({ productId: i, ...p }))),
  };
  const prisma = {
    card: { findMany: jest.fn(async () => []) },
    cardSet: { findMany: setsMock(opts.existing) },
    auditLog: { findFirst: jest.fn(async () => (opts.audited ? { id: 'a' } : null)) },
  };
  const audit = { log: jest.fn(async () => undefined) };
  return { s: new TcgcsvGroupDiscoveryService(prisma as any, tcgcsv as any, audit as any), tcgcsv, audit };
}
const grp = (groupId: number, name: string, publishedOn = '2026-01-01T00:00:00') => ({ groupId, name, publishedOn });

describe('AUTO-F: publishedOn renovado a diario (medido 2026-11-09, 5/5 grupos)', () => {
  const RENEWED = '2026-11-08T20:00:05.7186154Z';
  const g = (firstSeenAt: string | null) => base('Burger King Promos', { group: { groupId: 2175, name: 'Burger King Promos', publishedOn: RENEWED }, firstSeenAt });
  it('marca renovada sin firstSeen o con firstSeen <7 dias ⇒ cuarentena', () => {
    expect(evaluateDiscoveryGroup(g(null)).reasons).toEqual(['published_too_recent']);
    expect(evaluateDiscoveryGroup(g('2026-11-05T00:00:00Z')).reasons).toEqual(['published_too_recent']);
  });
  it('marca renovada pero NOSOTROS la vimos hace >=7 dias ⇒ elegible aunque la fecha de TCGCSV sea de ayer', () => {
    expect(evaluateDiscoveryGroup(g('2026-11-01T00:00:00Z'))).toEqual({ verdict: 'eligible', reasons: [] });
  });
  it('fecha real (T00:00:00) no usa firstSeen', () => {
    expect(evaluateDiscoveryGroup(base('Alternate Art Promos', { firstSeenAt: '2026-11-09T00:00:00Z' })).verdict).toBe('eligible');
  });
  it('el servicio persiste firstSeen una vez y no lo pisa (idempotente)', async () => {
    const store: Record<string, any> = {};
    const state: any = { recordFirstSeen: jest.fn(async (ids: number[], now: Date) => { const c = (store.fs ??= {}); for (const id of ids) c[id] ??= now.toISOString(); return c; }) };
    const tcgcsv = { listGroups: jest.fn(async () => [{ groupId: 2175, name: 'Burger King Promos', publishedOn: RENEWED }]), getCardProducts: jest.fn(async () => prods(30)) };
    const prisma: any = { card: { findMany: jest.fn(async () => []) }, cardSet: { findMany: setsMock() }, auditLog: { findFirst: jest.fn(async () => null) } };
    const s = new TcgcsvGroupDiscoveryService(prisma, tcgcsv as any, undefined, state);
    const r1 = await s.discover(new Date('2026-11-01T00:00:00Z'));
    expect(r1.eligible).toEqual([]);
    const r2 = await s.discover(new Date('2026-11-09T00:00:00Z'));
    expect(r2.eligible.map((x) => x.groupId)).toEqual([2175]);
  });
});

describe('TcgcsvGroupDiscoveryService.discover', () => {
  const groups = [grp(1, 'A Promos'), grp(2, 'B Promos'), grp(3, 'C Promos'), grp(4, 'Recent Promos', '2026-11-08T00:00:00'), grp(5, 'ME06: Delta Reign'), grp(24451, 'ME: Mega Evolution Promo')];
  const products = { 1: prods(30), 2: prods(30), 3: prods(30), 4: prods(30) };

  it('F3 fail-closed: base sin ningún set vivo ⇒ 0 descubrimientos y ni siquiera lee TCGCSV', async () => {
    const tcgcsv = { listGroups: jest.fn(async () => groups), getCardProducts: jest.fn() };
    const prisma: any = { cardSet: { findMany: setsMock([], []) } };
    const r = await new TcgcsvGroupDiscoveryService(prisma, tcgcsv as any).discover(NOW);
    expect(r.eligible).toEqual([]);
    expect(tcgcsv.listGroups).not.toHaveBeenCalled();
  });
  it('F7 tope: maximo 2 grupos NUEVOS por corrida; F9 la semilla no se re-evalua', async () => {
    const { s } = svc({ groups, products });
    const r = await s.discover(NOW);
    expect(MAX_NEW_GROUPS_PER_RUN).toBe(2);
    expect(r.eligible.map((g) => g.groupId)).toEqual([1, 2]);
    expect(r.summary).toMatchObject({ scanned: 6, eligible: 3, quarantined: 1 });
    expect(r.eligible.map((g) => g.groupId)).not.toContain(24451);
  });
  it('los ya importados siguen entrando aunque se alcance el tope', async () => {
    const { s } = svc({ groups, products, existing: ['tcgcsv:3'] });
    const r = await s.discover(NOW);
    expect(r.eligible.map((g) => g.groupId).sort()).toEqual([1, 2, 3]);
  });
  it('F5 la cuarentena se audita UNA vez por (grupo, motivos)', async () => {
    const a = svc({ groups, products });
    await a.s.discover(NOW);
    expect(a.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'catalog.tcgcsv_group_quarantined' }));
    const b = svc({ groups, products, audited: true });
    await b.s.discover(NOW);
    expect(b.audit.log).not.toHaveBeenCalled();
  });
});

describe('AUTO-F cond. 4 (§MOTOR-CARTAS B3): contra las cartas LOCALES de origen pokemontcg.io', () => {
  const NP = { id: 'np', name: 'NP Black Star Promos' };
  const npCards = Array.from({ length: 30 }, (_, i) => ({ name: `Card ${i}`, number: String(i + 1) }));
  const mk = (cards: unknown[], live = [NP]) => {
    const tcgcsv = { listGroups: jest.fn(async () => [grp(1423, 'Nintendo Promos')]), getCardProducts: jest.fn(async () => prods(30)) };
    const prisma: any = { card: { findMany: jest.fn(async () => cards) }, cardSet: { findMany: setsMock([], live) }, auditLog: { findFirst: jest.fn(async () => null) } };
    return { s: new TcgcsvGroupDiscoveryService(prisma, tcgcsv as any, { log: jest.fn() } as any), prisma };
  };
  it('F12 «Nintendo Promos» ≡ «Nintendo Black Star Promos»', () => {
    expect(normalizePromoName('Nintendo Promos')).toBe('nintendo');
    expect(normalizePromoName('Nintendo Black Star Promos')).toBe('nintendo');
    expect(evaluateDiscoveryGroup(base('Nintendo Promos', { liveSets: [{ id: 'np', name: 'Nintendo Black Star Promos' }] }))).toEqual({ verdict: 'ignore', reasons: ['live_equivalent_by_name'] });
  });
  it('F11 set promo local con las mismas cartas ⇒ covered por contenido, 0 elegibles (regresion del duplicado)', async () => {
    const { s } = mk(npCards);
    const r = await s.discover(NOW);
    expect(r.eligible).toEqual([]);
    expect(r.quarantined).toEqual([]);
  });
  it('sin coincidencia con el set promo local ⇒ elegible', async () => {
    const { s } = mk([{ name: 'Otra', number: '999' }]);
    expect((await s.discover(NOW)).eligible.map((g) => g.groupId)).toEqual([1423]);
  });
  it('un set local que no es de promos solo cubre con >= 80 % (§MOTOR-CARTAS B4)', async () => {
    const ids = async (cards: unknown[]) => (await mk(cards, LIVE).s.discover(NOW)).eligible.map((g) => g.groupId);
    expect(await ids(npCards.slice(0, 23))).toEqual([1423]); // 23/30: por debajo, la regla de 10-30 % no aplica a sets que no son promo
    expect(await ids(npCards.slice(0, 24))).toEqual([]); // 24/30 = 80 %
  });
});
