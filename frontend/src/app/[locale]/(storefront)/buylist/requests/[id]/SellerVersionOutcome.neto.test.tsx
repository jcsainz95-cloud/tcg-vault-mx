/**
 * §NETO-VENDEDOR §2 «Frase de versión»: no puede ofrecer «acéptala» ni «Te pagamos» sobre una carta ya resuelta o fuera
 * del depósito. Sin frase no hay desglose; queda «Llegó como …».
 */
import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import type { BuylistRevisionState, SellItemDTO, SellItemStatus } from '@/types/contract';
import { SellerVersionOutcome } from './SellerVersionOutcome';

const CARD = { id: 'c', name: 'Charizard' } as SellItemDTO['card'];
const RB = {
  marketMxnCents: 100000,
  languagePenalty: { pct: 15, cents: -15000 },
  adjustedMarketCents: 85000,
  curveBp: 7000,
  cap: null,
  source: 'received' as const,
  finalOfferCents: 40000,
};
const line = (o: Partial<SellItemDTO> = {}): SellItemDTO =>
  ({ id: 'i1', card: CARD, productType: 'raw', finish: 'holofoil', itemStatus: 'recibida', language: 'en', receivedVersionSet: true, receivedLanguage: 'es', receivedBreakdown: RB, ...o }) as SellItemDTO;
const revision = (state: BuylistRevisionState, cents: number | null = 40000) => ({
  state,
  proposedCents: cents,
  previousCents: cents == null ? null : 50000,
  proposedAt: null,
  expiresAt: null,
});

const outcome = () => screen.queryByTestId('seller-version-outcome-i1');
function expectOnlyArrived() {
  expect(screen.getByTestId('seller-version-arrived-i1')).toHaveTextContent('Llegó como Español; declaraste Inglés');
  expect(outcome()).toBeNull();
  expect(screen.queryByTestId('buylist-breakdown')).toBeNull();
  expect(document.body.textContent).not.toMatch(/Acéptala|Te pagamos|MX\$/);
}

describe('§NETO-VENDEDOR · la frase de versión NO se pinta', () => {
  it.each(['accepted', 'declined', 'expired', 'cancelled'] as const)('baja %s', (state) => {
    renderWithIntl(<SellerVersionOutcome line={line({ revision: revision(state) })} />);
    expectOnlyArrived();
  });

  it('carta `rechazada` sin revisión', () => {
    renderWithIntl(<SellerVersionOutcome line={line({ itemStatus: 'rechazada', depositCents: 0 })} />);
    expectOnlyArrived();
  });

  it.each(['aprobada', 'convertida_inventario', 'pagada'] as SellItemStatus[])(
    '%s y `depositCents` distinto de la cifra del alza',
    (itemStatus) => {
      renderWithIntl(<SellerVersionOutcome line={line({ itemStatus, depositCents: 50000 })} />);
      expectOnlyArrived();
    },
  );

  it('aprobada, baja pendiente y `depositCents` distinto de la cifra de la baja', () => {
    renderWithIntl(<SellerVersionOutcome line={line({ itemStatus: 'aprobada', depositCents: 50000, revision: revision('pending') })} />);
    expectOnlyArrived();
  });

  it('sin precio (`unavailable`) con la propuesta ya no pendiente', () => {
    renderWithIntl(<SellerVersionOutcome line={line({ receivedBreakdown: null, revision: revision('expired', null) })} />);
    expectOnlyArrived();
  });
});

describe('§NETO-VENDEDOR · la frase de versión SIGUE', () => {
  it('baja `pending` (con `depositCents` de lo ofrecido, sin aprobar)', () => {
    renderWithIntl(<SellerVersionOutcome line={line({ revision: revision('pending'), depositCents: 40000 })} />);
    expect(outcome()).toHaveTextContent('nueva oferta MX$400.00 (antes MX$500.00)');
    expect(screen.getByTestId('buylist-breakdown')).toBeInTheDocument();
  });

  it.each([
    ['aprobada con `depositCents` igual a la cifra', { itemStatus: 'aprobada', depositCents: 40000 }],
    ['pagada con `depositCents` null', { itemStatus: 'pagada', depositCents: null }],
    ['aprobada sin el campo', { itemStatus: 'aprobada' }],
    // Límite declarado (§4): el alza sin aprobar aún no entra en el depósito.
    ['sin aprobar con `depositCents` distinto', { itemStatus: 'verificacion', depositCents: 30000 }],
  ] as [string, Partial<SellItemDTO>][])('alza: %s', (_n, over) => {
    renderWithIntl(<SellerVersionOutcome line={line(over)} />);
    expect(outcome()).toHaveTextContent('Te pagamos MX$400.00');
    expect(screen.getByTestId('buylist-breakdown')).toBeInTheDocument();
  });
});
