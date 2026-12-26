import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { BuylistBreakdown } from '@/components/domain/BuylistBreakdown';
import { SellerVersionOutcome } from './SellerVersionOutcome';
import type { BuylistBreakdownDTO, SellItemDTO } from '@/types/contract';

/** §MESA-VERSION S2 · el desglose `received` sin mercado (monto tecleado) no pinta «MX$0.00» ni renglones vacíos. */
const received: BuylistBreakdownDTO = {
  marketMxnCents: null,
  languagePenalty: null,
  adjustedMarketCents: null as unknown as number,
  curveBp: null,
  curveOfferCents: null,
  cap: null,
  source: 'received',
  finalOfferCents: 3000,
};

const line = {
  id: 'sri-x',
  card: { name: 'Carta de prueba' },
  language: 'en',
  receivedLanguage: 'es',
  receivedVersionSet: true,
  receivedBreakdown: received,
  itemStatus: 'ajustada',
  revision: { state: 'pending', proposedCents: 3000, previousCents: 6000, proposedAt: null, expiresAt: null },
} as unknown as SellItemDTO;

describe('§MESA-VERSION S2 · portal del vendedor', () => {
  it.each(['es', 'en'] as const)('%s: nueva oferta y antes, sin desglose ni «MX$0.00»', (locale) => {
    renderWithProviders(<SellerVersionOutcome line={line} />, locale);
    const box = screen.getByTestId('seller-version-sri-x');
    expect(box.textContent).toContain('MX$30.00');
    expect(box.textContent).not.toContain('MX$0.00');
    expect(screen.queryByTestId('buylist-breakdown')).toBeNull();
  });

  it('español sin mercado con castigo sin centavos (otra vía del servidor): tampoco se pinta la cadena', () => {
    renderWithProviders(
      <BuylistBreakdown breakdown={{ ...received, languagePenalty: { pct: 15, cents: null as unknown as number } }} />,
      'es',
    );
    expect(screen.queryByTestId('buylist-breakdown')).toBeNull();
  });
});
