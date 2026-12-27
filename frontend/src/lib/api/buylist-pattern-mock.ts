/**
 * §PATRON-COMPRA · SOLO MOCK (rama `MOCKS_BUILD` de `api.ts`): con `localStorage['tcg.mock.buylistPattern']='1'`, una línea
 * de la mesa (`sri-cyc-1`) y una del portal (`sri-1` de `sr-3001`) quedan declaradas con patrón, con la forma del DTO 9d.
 * Sin la llave no cambia nada. Los montos son inventados.
 */
import type { AdminBuylistDTO, BuylistPatternDTO, BuylistVersionDTO, SellRequestDetailDTO } from '@/types/contract';

const POKE: BuylistPatternDTO = { productId: 610001, code: 'poke_ball', label: 'Poke Ball Pattern' };
const MASTER: BuylistPatternDTO = { productId: 610002, code: 'master_ball', label: 'Master Ball Pattern' };

const on = () => typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.buylistPattern') === '1';

const version = (pattern: BuylistPatternDTO | null, offerCents: number): BuylistVersionDTO => ({
  key: pattern ? `en.${pattern.productId}` : 'en',
  language: 'en',
  stamp: null,
  pattern,
  offerCents,
  reason: null,
});

export function mockPatternAdminRows(rows: AdminBuylistDTO[]): AdminBuylistDTO[] {
  if (!on()) return rows;
  const versions = [version(null, 40_000), version(POKE, 90_000), version(MASTER, 150_000)];
  return rows.map((r) => ({
    ...r,
    items: r.items.map((it) =>
      it.id === 'sri-cyc-1' ? { ...it, language: 'en', stamp: null, pattern: POKE, versions, versionOptions: versions } : it,
    ),
  }));
}

export function mockPatternSellerDetail(req: SellRequestDetailDTO): SellRequestDetailDTO {
  if (!on() || req.sellRequestId !== 'sr-3001') return req;
  return {
    ...req,
    items: req.items.map((it) =>
      it.id === 'sri-1'
        ? {
            ...it,
            language: 'en',
            stamp: null,
            pattern: POKE,
            receivedVersionSet: true,
            receivedLanguage: 'en',
            receivedStamp: null,
            receivedPattern: MASTER,
            revision: { state: 'pending', proposedCents: 40_000, previousCents: 50_000, proposedAt: null, expiresAt: null },
          }
        : it,
    ),
  };
}
