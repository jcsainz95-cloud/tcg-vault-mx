import { join } from 'node:path';
import { identCensus } from './helpers/ident-census';

/**
 * §PISO-COSTO F0 · MP-3 (API_CONTRACT_MOTOR_PRECIO): UN solo motor de precio de VENTA. Todo precio de oferta mostrado o cobrado sale de
 * `SaleDecisionService.decide` por UNA de dos puertas (`ListingPriceService.salesFor` / `chargeDecisionsFor`); `previewLive` es el mismo
 * cuerpo sin fila. Censo CERRADO de dos identificadores en `src/` (comentarios fuera): un llamador nuevo ⇒ rojo y alguien decide a qué lado va.
 *
 *  - `decideSalePrice` / `computeSalePriceForItem` (la fórmula de oferta): SOLO el cuerpo único, su definición y `price-ingest`
 *    (que solo decide publicable/pendiente, no fija precio de oferta).
 *  - `getReferencesBatch` (la referencia de mercado en lote): además del cuerpo único, lo leen consumidores que NO fijan un precio de oferta
 *    (valuación/patrimonio, hojas de precio de sellado, cotizador de COMPRA del buylist, bounties, reabasto, referencias informativas). Cada
 *    uno lleva su razón; el binder, la cola de publicación y la lista de deseos ya NO figuran.
 */
const SRC = join(__dirname, '..', 'src');

describe('MP-3 — un solo motor de precios de venta (censo cerrado)', () => {
  it('`decideSalePrice` / `computeSalePriceForItem`: solo el cuerpo único, su definición y price-ingest', () => {
    const decide = identCensus(SRC, /\bdecideSalePrice\b/g);
    const compute = identCensus(SRC, /\bcomputeSalePriceForItem\b/g);
    const offenders = Object.keys({ ...decide, ...compute }).filter(
      (f) => !['modules/pricing/pricing.service.ts', 'modules/pricing/sale-decision.service.ts', 'modules/pricing/price-ingest.service.ts'].includes(f),
    );
    expect(offenders).toEqual([]);
    // ⛔ ni la puerta de lectura (`ListingPriceService`) ni los tres consumidores que antes calculaban por su cuenta.
    for (const f of [
      'modules/pricing/listing-price.service.ts',
      'modules/inventory/master-set.service.ts',
      'modules/inventory/inventory.service.ts',
      'modules/wishlist/wishlist-market.service.ts',
      'modules/catalog/catalog.service.ts',
      'modules/orders/orders.service.ts',
    ]) {
      expect({ f, usa: f in decide || f in compute }).toEqual({ f, usa: false });
    }
  });

  it('`getReferencesBatch`: lista cerrada; binder, cola de publicación (oferta) y lista de deseos FUERA', () => {
    const NOT_OFFER: Record<string, string> = {
      'modules/pricing/pricing.service.ts': 'definición y lectores internos (`getReference`)',
      'modules/pricing/sale-decision.service.ts': 'el cuerpo único (`loadReferences`, con la retención del candado)',
      'modules/pricing/price-ingest.service.ts': 'publicable/pendiente, no fija precio de oferta',
      'modules/pricing/patrimony-valuation.service.ts': 'valor de patrimonio (valuación, no oferta)',
      'modules/pricing/admin-bounties.service.ts': 'bounties: precio de COMPRA',
      'modules/pricing/bounty-suggestions.service.ts': 'sugerencias de bounty: precio de COMPRA',
      'modules/pricing/pattern-reclassify.service.ts': 'reclasificación de patrones (mercado, no oferta)',
      'modules/buylist/buylist.service.ts': 'cotizador de COMPRA del buylist',
      'modules/supply/supply-pricing.service.ts': 'reabasto / compra a proveedor',
      'modules/inventory/sealed-price.service.ts': 'hoja de precios de sellado (cadena propia de sellado, sin curva)',
      'modules/inventory/sealed-product.service.ts': 'catálogo de productos sellados (mercado informativo)',
      'modules/inventory/sealed-graded.service.ts': 'pestañas de valuación de sellado/graduadas',
      'modules/inventory/inventory.service.ts': 'valuación/export y mercado informativo del sellado (`sealedMarketRef`)',
      'modules/inventory/master-set.service.ts': 'mercado de REFERENCIA del universo del set (informativo; el precio ofrecido viene de `salesFor`)',
    };
    const actual = Object.keys(identCensus(SRC, /\bgetReferencesBatch\b/g));
    expect([...actual].sort()).toEqual(Object.keys(NOT_OFFER).sort());
    expect(actual).not.toContain('modules/wishlist/wishlist-market.service.ts');
  });
});
