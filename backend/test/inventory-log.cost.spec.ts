/**
 * §FOLIO-FICHA FF-S3 — el CSV arma «la compra» de cada pieza en coste LINEAL. Mide TRABAJO, no reloj: cuenta cuántas veces se
 * lee el `id` de las líneas de buylist y de los acuerdos (una búsqueda lineal por pieza lo lee ~N²/2 veces).
 */
import { buildInventoryLogCsv } from '../src/modules/admin/inventory-log/inventory-log.csv';
import type { InventoryLogData, LogItem } from '../src/modules/admin/inventory-log/inventory-log.types';

function dataset(n: number, probe: { reads: number }): InventoryLogData {
  const counted = <T extends object>(id: string, rest: T) =>
    Object.defineProperty(rest, 'id', { enumerable: true, get: () => (probe.reads++, id) }) as T & { id: string };
  const items = Array.from({ length: n }, (_, i): LogItem => ({
    id: `item-${i}`, folio: `INV-${String(i).padStart(6, '0')}`, productType: 'raw', rawCondition: 'NM', sealedCondition: null,
    gradingCompany: null, gradeValue: null, finish: 'normal', language: 'en', ownerType: 'platform', status: 'in_stock',
    createdAt: new Date('2021-04-01T18:00:00Z'), source: null,
    sourceSellRequestItemId: i % 2 ? `line-${i}` : null, supplyPurchaseId: i % 2 ? null : `purchase-${i}`,
    sealedProductName: null, card: { name: 'Zz', number: '1', set: { name: 'Zz' } }, sealedProduct: null, location: null,
  }));
  return {
    items, movements: [], locations: [], orderLines: [], shipmentLines: [], users: [],
    sellLines: items.filter((x) => x.sourceSellRequestItemId).map((x) => counted(x.sourceSellRequestItemId!, { sellRequestId: `sr-${x.id}`, sellRequest: { status: 'pagada' as const } })),
    purchases: items.filter((x) => x.supplyPurchaseId).map((x) => counted(x.supplyPurchaseId!, { status: 'paid' as const })),
  };
}

describe('§FOLIO-FICHA FF-S3 — coste de la compra en la descarga', () => {
  it.each([200, 2000])('con %i piezas, cada registro de compra se lee un número constante de veces', (n) => {
    const probe = { reads: 0 };
    const { body, rows } = buildInventoryLogCsv(dataset(n, probe));
    expect(rows).toBe(n);
    // Cada pieza encontró SU compra.
    expect(body).toContain('"sr-item-1"');
    expect(body).toContain(`"purchase-${n - 2}"`);
    expect(probe.reads).toBeLessThanOrEqual(3 * n);
  });
});
