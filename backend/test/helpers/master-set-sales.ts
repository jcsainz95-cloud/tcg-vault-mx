/**
 * Relleno para los unitarios de `MasterSetService` que NO ejercen el precio `buyable` (§PISO-COSTO F0): el binder ya
 * pregunta a `ListingPriceService.salesFor` + `SettingsService.getIvaDials`. Quien sí lo ejerce usa `stubSales`.
 */
import type { ListingPriceService } from '../../src/modules/pricing/listing-price.service';
import type { SettingsService } from '../../src/modules/settings/settings.service';

export const NO_LISTING_PRICES = {
  salesFor: async () => new Map(),
} as unknown as ListingPriceService;
export const NO_SETTINGS = {
  getIvaDials: async () => ({ ivaRatePct: 16, ivaTransferPct: 100 }),
} as unknown as SettingsService;

/**
 * `salesFor` de mentira: `{ idPieza: P | null }`; `null` ⇒ `pending` (guardarraíl / sin mercado). Una pieza que no figura ⇒ `pending`.
 * El cálculo REAL de `P` lo miden `dyn.listing-price.spec.ts` y la integración MP-1; aquí solo se prueba qué hace el binder con el veredicto.
 */
export function stubSales(byItemId: Record<string, number | null>): ListingPriceService {
  return {
    salesFor: async (items: readonly { id: string }[]) =>
      new Map(
        items.map((i) => {
          const p = byItemId[i.id];
          return [
            i.id,
            p == null
              ? { kind: 'pending', reference: { status: 'pending' } }
              : { kind: 'priced', from: 'row', reference: { status: 'priced' }, decision: { unitPriceCents: p } },
          ];
        }),
      ),
  } as unknown as ListingPriceService;
}
