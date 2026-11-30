import { costSkuKeyOf, netCostCentsOf, skuCostStats, CostPiece } from '../src/modules/inventory/cost-capture';

/**
 * §PISO-COSTO §1 (API_CONTRACT_PISO_COSTO) · definiciones de costo (F0b): PC-3 (neto = bruto − IVA acreditable; histórico sin crédito ⇒ neto = bruto),
 * PC-4 (6000, 7000, 8000 ⇒ 7000), PC-4b (costo 0 / sin costo no entra al promedio y se cuenta en `zeroCostPieces`), reserved fuera, regalo ≠ hueco.
 */
const piece = (over: Partial<CostPiece> = {}): CostPiece => ({
  ownerType: 'platform',
  status: 'listed',
  productType: 'raw',
  acquisitionCostCents: 6000,
  acquisitionCostIvaCents: 0,
  costExplicit: true,
  ...over,
});

describe('skuCostStats — costo promedio neto y costo desconocido', () => {
  it('PC-4: (6000, 7000, 8000) ⇒ C = 7000, min 6000, max 8000, n = 3', () => {
    const s = skuCostStats([6000, 7000, 8000].map((c) => piece({ acquisitionCostCents: c })));
    expect(s).toEqual({ avgCostNetCents: 7000, minCostCents: 6000, maxCostCents: 8000, piecesCount: 3, zeroCostPieces: 0 });
  });

  it('PC-3: el neto resta el IVA acreditable congelado; histórico sin crédito (IVA 0) ⇒ neto = bruto', () => {
    expect(netCostCentsOf({ acquisitionCostCents: 11600, acquisitionCostIvaCents: 1600 })).toBe(10000);
    expect(netCostCentsOf({ acquisitionCostCents: 11600, acquisitionCostIvaCents: 0 })).toBe(11600);
    expect(netCostCentsOf({ acquisitionCostCents: null, acquisitionCostIvaCents: 0 })).toBeNull();
    const s = skuCostStats([piece({ acquisitionCostCents: 11600, acquisitionCostIvaCents: 1600 }), piece({ acquisitionCostCents: 8000 })]);
    expect(s.avgCostNetCents).toBe(9000);
  });

  it('PC-4b: costo NULL o 0 sin marca NO entra al promedio y cuenta en zeroCostPieces; el regalo (0 explícito) tampoco entra pero NO cuenta como hueco', () => {
    const s = skuCostStats([
      piece({ acquisitionCostCents: 9000 }),
      piece({ acquisitionCostCents: null, costExplicit: false }),
      piece({ acquisitionCostCents: 0, costExplicit: false }),
      piece({ acquisitionCostCents: 0, costExplicit: true }), // regalo
    ]);
    expect(s).toEqual({ avgCostNetCents: 9000, minCostCents: 9000, maxCostCents: 9000, piecesCount: 1, zeroCostPieces: 2 });
  });

  it('sin ninguna pieza con costo ⇒ C = null (el SKU no se evalúa); el redondeo es entero (round(Σ/n))', () => {
    expect(skuCostStats([piece({ acquisitionCostCents: null, costExplicit: false })]).avgCostNetCents).toBeNull();
    expect(skuCostStats([]).avgCostNetCents).toBeNull();
    expect(skuCostStats([6000, 6001].map((c) => piece({ acquisitionCostCents: c }))).avgCostNetCents).toBe(6001); // 6000.5 ⇒ 6001
  });

  it('solo existencias: reserved, vendidas, de cliente y no-raw NO cuentan (ni en el promedio ni en zeroCostPieces)', () => {
    const s = skuCostStats([
      piece({ acquisitionCostCents: 5000 }),
      piece({ status: 'reserved', acquisitionCostCents: 99999 }),
      piece({ status: 'shipped', acquisitionCostCents: null, costExplicit: false }),
      piece({ ownerType: 'customer', acquisitionCostCents: null, costExplicit: false }),
      piece({ productType: 'graded', acquisitionCostCents: null, costExplicit: false }),
    ]);
    expect(s).toEqual({ avgCostNetCents: 5000, minCostCents: 5000, maxCostCents: 5000, piecesCount: 1, zeroCostPieces: 0 });
  });

  it('la clave de SKU lleva idioma y liga y NO la condición', () => {
    expect(costSkuKeyOf({ cardId: 'c1', finish: 'normal', language: 'en', cardProductId: null })).toBe('c1|raw|normal|en|');
    expect(costSkuKeyOf({ cardId: 'c1', finish: 'normal', language: 'es', cardProductId: 77 })).toBe('c1|raw|normal|es|77');
  });
});
