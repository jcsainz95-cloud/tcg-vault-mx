/**
 * piso-costo.f1.spec.ts — §PISO-COSTO F1 (API_CONTRACT_PISO_COSTO §1-§2, §7), funciones PURAS: neto de venta, equilibrio, sugerido, transición de
 * estado por SKU y efecto sobre la decisión. Los criterios contra Postgres real viven en `test/integration/piso-costo-f1.e2e-spec.ts`.
 *   PC-1 PC-2 PC-4 PC-4b PC-8 PC-9 PC-10 PC-10b PC-13 PC-16 PC-17 PC-18 PC-19 PC-21 PC-25 + «con off nada cambia».
 */
import {
  breakevenPriceCents,
  marginOfCents,
  netOfSaleCents,
  NetOfSaleConfig,
  suggestedPriceCents,
} from '../src/common/money';
import { skuCostStats } from '../src/modules/inventory/cost-capture';
import {
  applyCostFloor,
  COST_FLOOR_OFF,
  CostFloorConfig,
  CostFloorContext,
  evaluateCostFloor,
  ExistingCostFloorRow,
  isCostFloorHeld,
} from '../src/modules/pricing/cost-floor';
import type { SaleDecision } from '../src/modules/pricing/sale-decision.service';

const CFG: NetOfSaleConfig = { ivaRatePct: 16, stripePct: 0.036, stripeFixedCents: 300, includeFixed: true };
const SIN_FIJO: NetOfSaleConfig = { ...CFG, includeFixed: false };
const FULL: CostFloorConfig = { ...CFG, mode: 'on', minCostCents: 5000, marginBps: 200, suggestMarginBps: 1000 };
const NOW = new Date('2032-05-12T18:00:00.000Z');
const DIALS = { ivaRatePct: 16, ivaTransferPct: 100, stripeFeePct: 0.036 };

const stats = (costs: number[]) =>
  skuCostStats(costs.map((c) => ({ ownerType: 'platform', status: 'listed', productType: 'raw', acquisitionCostCents: c, acquisitionCostIvaCents: 0, costExplicit: false })));

describe('PC-2 · neto de venta (f)', () => {
  it('N(10500): sin fijo 8614; con fijo 8266', () => {
    expect(netOfSaleCents(10500, SIN_FIJO)).toBe(8614);
    expect(netOfSaleCents(10500, CFG)).toBe(8266);
  });
});

describe('PC-4/PC-4b/PC-1 · costo promedio y umbral', () => {
  it('PC-4: (6000, 7000, 8000) ⇒ 7000', () => expect(stats([6000, 7000, 8000]).avgCostNetCents).toBe(7000));
  it('PC-4b: la pieza con costo 0 no entra al promedio y se cuenta aparte', () => {
    const s = skuCostStats([
      { ownerType: 'platform', status: 'listed', productType: 'raw', acquisitionCostCents: 8000, acquisitionCostIvaCents: 0, costExplicit: true },
      { ownerType: 'platform', status: 'listed', productType: 'raw', acquisitionCostCents: 0, acquisitionCostIvaCents: 0, costExplicit: false },
      { ownerType: 'platform', status: 'in_stock', productType: 'raw', acquisitionCostCents: null, acquisitionCostIvaCents: 0, costExplicit: false },
    ]);
    expect(s).toMatchObject({ avgCostNetCents: 8000, piecesCount: 1, zeroCostPieces: 2 });
  });
  it('PC-1: C=4999 no se evalúa; C=5000 con pérdida se frena (N=2000 ≪ C)', () => {
    const run = (c: number) =>
      evaluateCostFloor({ stats: stats([c]), marketPriceCents: 3000, cfg: FULL, existing: null, now: NOW }).action;
    expect(run(4999)).toBe('none');
    expect(run(5000)).toBe('upsert');
  });
});

describe('PC-16/17/18/19/21 · equilibrio, sugerido y paridad', () => {
  const configs: NetOfSaleConfig[] = [];
  for (const iva of [0, 8, 16]) for (const pct of [0, 0.029, 0.036, 0.05]) for (const fixed of [0, 300]) configs.push({ ivaRatePct: iva, stripePct: pct, stripeFixedCents: fixed, includeFixed: fixed > 0 });
  const costs = [5000, 8800, 12345, 50000, 123456];

  it(`PC-16: N(Be) ≥ C y N(Be−100) < C (${configs.length * costs.length} casos con distintos iva/pct/fijo)`, () => {
    let n = 0;
    for (const cfg of configs)
      for (const c of costs) {
        const be = breakevenPriceCents(c, cfg);
        expect(be % 100).toBe(0);
        expect(netOfSaleCents(be, cfg)).toBeGreaterThanOrEqual(c);
        expect(netOfSaleCents(be - 100, cfg)).toBeLessThan(c);
        n++;
      }
    expect(n).toBeGreaterThanOrEqual(20);
  });

  it('PC-17: marginOf(Be) ≥ 0, marginOf(Be−100) < 0; el sugerido es el menor peso con marginBps ≥ suggest', () => {
    for (const cfg of configs)
      for (const c of costs) {
        const be = breakevenPriceCents(c, cfg);
        expect(marginOfCents(be, c, cfg).marginCents).toBeGreaterThanOrEqual(0);
        expect(marginOfCents(be - 100, c, cfg).marginCents).toBeLessThan(0);
        for (const suggest of [0, 500, 1000, 2500]) {
          const ps = suggestedPriceCents(c, suggest, cfg);
          expect(marginOfCents(ps, c, cfg).marginBps).toBeGreaterThanOrEqual(suggest);
          expect(marginOfCents(ps - 100, c, cfg).marginBps).toBeLessThan(suggest);
        }
      }
  });

  it('PC-18: si el mercado ya da el margen, el sugerido que muestra el panel es ≥ Pm (suggestedFor)', async () => {
    const { suggestedFor } = await import('../src/modules/pricing/cost-floor-admin.service');
    const c = 10000;
    const pm = 20000; // da ≫ 10 %
    expect(marginOfCents(pm, c, FULL).marginBps).toBeGreaterThanOrEqual(1000);
    expect(suggestedFor(c, pm, FULL)).toBeGreaterThanOrEqual(pm);
    expect(suggestedFor(c, 9000, FULL)).toBe(suggestedPriceCents(c, 1000, FULL)); // pérdida: no hay Pm que respetar
  });

  it('PC-19: paridad `positive` (simulate) vs `evaluateCostFloor` (pérdida ⇔ N<C): 0 discrepancias en 500 precios aleatorios', () => {
    let seed = 12345;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    let diffs = 0;
    for (let i = 0; i < 500; i++) {
      const c = 5000 + Math.floor(rnd() * 100000);
      const p = (1 + Math.floor(rnd() * 3000)) * 100;
      const positive = marginOfCents(p, c, FULL).marginCents >= 0; // lo que devuelve `simulate`
      const blocks = evaluateCostFloor({ stats: stats([c]), marketPriceCents: p, cfg: FULL, existing: null, now: NOW }).action === 'upsert';
      if (positive === blocks) diffs++;
    }
    expect(diffs).toBe(0);
  });

  it('PC-21: costo $100, 10 %, fijo $3+IVA incluido ⇒ Ps=13900, margen ≥ 1000 bps y N(13800) < 11000', () => {
    expect(suggestedPriceCents(10000, 1000, CFG)).toBe(13900);
    expect(marginOfCents(13900, 10000, CFG).marginBps).toBeGreaterThanOrEqual(1000);
    expect(netOfSaleCents(13800, CFG)).toBe(10972);
    expect(netOfSaleCents(13900, CFG)).toBe(11055);
    // sin fijo: N(13400)=10993 < 11000 ≤ N(13500)=11074 ⇒ 13500, marginBps 1074
    expect(netOfSaleCents(13400, SIN_FIJO)).toBe(10993);
    expect(suggestedPriceCents(10000, 1000, SIN_FIJO)).toBe(13500);
    expect(marginOfCents(13500, 10000, SIN_FIJO).marginBps).toBe(1074);
  });
});

describe('PC-8/PC-9/PC-10/PC-10b · transiciones (evaluateCostFloor)', () => {
  const C = 10000;
  const blockedRow = (over: Partial<ExistingCostFloorRow> = {}): ExistingCostFloorRow => ({
    status: 'blocked', minPriceCents: null, blockedSince: new Date('2032-05-01T00:00:00Z'), releasedBy: null, releasedAt: null,
    lastStockAt: NOW, marketPriceCents: 9000, marketNetCents: 7000, estLossPerPieceCents: 3000, avgCostNetCents: C, minCostCents: C, maxCostCents: C,
    piecesCount: 1, zeroCostPieces: 0, belowCost: false, ...over,
  });
  const ev = (existing: ExistingCostFloorRow | null, pm: number | null, costs = [C]) =>
    evaluateCostFloor({ stats: stats(costs), marketPriceCents: pm, cfg: FULL, existing, now: NOW });

  it('PC-8: blocked y el mercado se recupera (N(Pm) ≥ C·1.02) ⇒ normal solo; entre C y C·1.02 sigue blocked; sin mercado, conserva', () => {
    const pmOk = breakevenPriceCents(Math.ceil(C * 1.02) + 10, CFG) + 100;
    expect(ev(blockedRow(), pmOk)).toMatchObject({ action: 'delete', event: 'recovered' });
    const pmEdge = breakevenPriceCents(C, CFG); // N ≥ C pero < C·1.02
    expect(netOfSaleCents(pmEdge, CFG)).toBeLessThan(C * 1.02);
    expect(ev(blockedRow(), pmEdge)).toMatchObject({ action: 'upsert', row: { status: 'blocked' } });
    expect(ev(blockedRow(), null)).toEqual({ action: 'none' });
  });

  it('PC-9/PC-10: released es pegajoso: con Pm > min, con mercado que sube y vuelve a caer, 3 evaluaciones ⇒ siempre released con el mismo mínimo', () => {
    let row = blockedRow({ status: 'released', minPriceCents: 15000 });
    for (const pm of [20000, 30000, 8000, 7000, 25000]) {
      const r = ev(row, pm);
      expect(r.action).toBe('upsert');
      if (r.action !== 'upsert') return;
      expect(r.row).toMatchObject({ status: 'released', minPriceCents: 15000 });
      row = { ...row, ...r.row } as ExistingCostFloorRow;
    }
  });

  it('PC-10b: entra una pieza más cara a released ⇒ minPriceCents intacto y belowCost actualizado', () => {
    const r = ev(blockedRow({ status: 'released', minPriceCents: 13900 }), 9000, [10000, 40000]); // C=25000: el mínimo ya no cubre
    expect(r).toMatchObject({ action: 'upsert', row: { status: 'released', minPriceCents: 13900, belowCost: true } });
  });

  it('un released sin existencias no se toca (la purga de 90 días es de CostFloorService)', () => {
    expect(ev(blockedRow({ status: 'released', minPriceCents: 13900 }), 9000, [])).toEqual({ action: 'none' });
  });
});

describe('PC-9/PC-10/PC-13/PC-25 · efecto sobre la decisión (applyCostFloor)', () => {
  const item = { ownerType: 'platform', productType: 'raw', cardId: 'c1', finish: 'normal', language: 'en', cardProductId: null };
  const key = 'c1|raw|normal|en|';
  const market = (p: number): SaleDecision => ({ unitPriceCents: p, listPriceCents: Math.round(p / 1.16), fixedDisplayCents: null, priceBasis: 'market', marketMxnCents: p, marketBracket: null, finish: 'normal' as never });
  const ctx = (mode: CostFloorContext['mode'], st: 'blocked' | 'released', min: number | null): CostFloorContext => ({ mode, skus: new Map([[key, { status: st, minPriceCents: min }]]) });

  it('PC-13/off: con off o shadow la decisión sale IDÉNTICA aunque el SKU esté blocked/released (nada se oculta ni cambia de precio)', () => {
    const d = market(9000);
    for (const mode of ['off', 'shadow'] as const) {
      expect(applyCostFloor(d, item, ctx(mode, 'blocked', null), DIALS)).toBe(d);
      expect(applyCostFloor(d, item, ctx(mode, 'released', 15000), DIALS)).toBe(d);
    }
    expect(applyCostFloor(d, item, COST_FLOOR_OFF, DIALS)).toBe(d);
  });

  it('on + blocked ⇒ held (ni pending ni 500); precio del dueño exento; otro SKU y graded/sellado intactos', () => {
    let err: unknown;
    try {
      applyCostFloor(market(9000), item, ctx('on', 'blocked', null), DIALS);
    } catch (e) {
      err = e;
    }
    expect(isCostFloorHeld(err)).toBe(true);
    expect((err as { code: string }).code).not.toBe('PRICE_PENDING');
    const owner = { ...market(9000), priceBasis: 'override' as const };
    expect(applyCostFloor(owner, item, ctx('on', 'blocked', null), DIALS)).toBe(owner);
    expect(applyCostFloor(market(9000), { ...item, cardId: 'otra' }, ctx('on', 'blocked', null), DIALS).unitPriceCents).toBe(9000);
    expect(applyCostFloor(market(9000), { ...item, productType: 'sealed' }, ctx('on', 'blocked', null), DIALS).unitPriceCents).toBe(9000);
  });

  it('PC-25 / PC-9 / PC-10: released vendiendo al mínimo ⇒ priceBasis=override y P=min; con Pm>min sigue Pm; idempotente', () => {
    const lo = applyCostFloor(market(9000), item, ctx('on', 'released', 15000), DIALS);
    expect(lo).toMatchObject({ priceBasis: 'override', unitPriceCents: 15000, fixedDisplayCents: 15000 });
    expect(applyCostFloor(lo, item, ctx('on', 'released', 15000), DIALS)).toEqual(lo); // 2.ª pasada: igual
    const hi = market(20000);
    expect(applyCostFloor(hi, item, ctx('on', 'released', 15000), DIALS)).toBe(hi);
    // el mínimo sube: una fila que ya traía el mínimo anterior se corrige en vivo
    expect(applyCostFloor(lo, item, ctx('on', 'released', 18000), DIALS).unitPriceCents).toBe(18000);
  });
});

describe('PC-24 · testigos de diales: cada clave del freno (y el fijo de Stripe) MUEVE la evaluación o su efecto (N=6)', () => {
  const C = 10000;
  const blockAt = (cfg: CostFloorConfig, pm = 3000) => evaluateCostFloor({ stats: stats([C]), marketPriceCents: pm, cfg, existing: null, now: NOW }).action;
  it('cost_floor_min_cost_cents: C=10000 se frena con umbral 5000 y no con 20000', () => {
    expect(blockAt({ ...FULL, minCostCents: 5000 })).toBe('upsert');
    expect(blockAt({ ...FULL, minCostCents: 20000 })).toBe('none');
  });
  it('cost_floor_margin_bps: el precio de equilibrio recupera con margen 0 y NO con 200', () => {
    const pm = breakevenPriceCents(C, FULL);
    const existing = { status: 'blocked', minPriceCents: null, blockedSince: NOW, releasedBy: null, releasedAt: null, lastStockAt: NOW, marketPriceCents: 1, marketNetCents: 1, estLossPerPieceCents: 1, avgCostNetCents: C, minCostCents: C, maxCostCents: C, piecesCount: 1, zeroCostPieces: 0, belowCost: false } as ExistingCostFloorRow;
    const act = (marginBps: number) => evaluateCostFloor({ stats: stats([C]), marketPriceCents: pm, cfg: { ...FULL, marginBps }, existing, now: NOW }).action;
    expect(act(0)).toBe('delete');
    expect(act(2000)).toBe('upsert');
  });
  it('cost_floor_suggest_margin_bps: 1000 ⇒ 13900; 2000 ⇒ otro precio', () => {
    expect(suggestedPriceCents(C, 1000, FULL)).toBe(13900);
    expect(suggestedPriceCents(C, 2000, FULL)).not.toBe(13900);
  });
  it('cost_floor_include_fixed y stripe_fee_fixed_cents: cambian N(P)', () => {
    expect(netOfSaleCents(10500, { ...FULL, includeFixed: true })).not.toBe(netOfSaleCents(10500, { ...FULL, includeFixed: false }));
    expect(netOfSaleCents(10500, { ...FULL, stripeFixedCents: 300 })).not.toBe(netOfSaleCents(10500, { ...FULL, stripeFixedCents: 0 }));
  });
  it('cost_floor_mode: on oculta un SKU blocked; off/shadow no (applyCostFloor)', () => {
    const d = { unitPriceCents: 9000, listPriceCents: 7000, fixedDisplayCents: null, priceBasis: 'market', marketMxnCents: 9000, marketBracket: null, finish: 'normal' } as unknown as SaleDecision;
    const item = { ownerType: 'platform', productType: 'raw', cardId: 'c', finish: 'normal', language: 'en', cardProductId: null };
    const ctx = (mode: CostFloorContext['mode']): CostFloorContext => ({ mode, skus: new Map([['c|raw|normal|en|', { status: 'blocked' as const, minPriceCents: null }]]) });
    expect(() => applyCostFloor(d, item, ctx('on'), DIALS)).toThrow();
    expect(applyCostFloor(d, item, ctx('shadow'), DIALS)).toBe(d);
    expect(applyCostFloor(d, item, ctx('off'), DIALS)).toBe(d);
  });
});
