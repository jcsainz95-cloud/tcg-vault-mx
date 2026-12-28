import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { VariantPriceConsole } from './VariantPriceConsole';
import type { VariantPricingDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>
  ),
}));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));

/** §CONSOLAS-ANCLA regla 3: las señales que manda el servidor en `on` sin precio comprobado. */
const sell = { suggestedCents: 169_000, overrideCents: null, effectiveCents: 169_000, source: 'market' as const, premiumAtFloor: false };
const bounty = {
  enabled: true, priceCents: 50_000_000, targetQty: 2, acquiredQty: 0, completedAt: null,
  effective: false, curveQuoteCents: null, payoutCents: null, cappedByMarket: false,
};
const paused: VariantPricingDTO = {
  buy: { suggestedCents: null, overrideCents: null, effectiveCents: null, source: 'pending', premiumAtFloor: false, noVerifiedPrice: true },
  sell,
  bounty: { ...bounty, paused: true },
};
const ARIA_ES = /En pausa: este bounty tiene precio, pero hoy la carta no tiene precio comprobado/;

function show(pricing: VariantPricingDTO, locale: 'es' | 'en' = 'es') {
  return renderWithProviders(<VariantPriceConsole cardId="c1" finish="normal" pricing={pricing} marketRefCents={74_160} />, locale);
}

describe('VariantPriceConsole · §CONSOLAS-ANCLA', () => {
  it('en pausa: lo dice; nunca «rebasado», «precio explícito» ni «Activo»; venta y mercado intactos', () => {
    const { container } = show(paused);
    expect(screen.getByText(ARIA_ES)).toBeInTheDocument();
    expect(screen.getAllByText('En pausa').length).toBeGreaterThan(0);
    expect(screen.queryByText('Bounty rebasado')).toBeNull();
    expect(screen.queryByText('Activo')).toBeNull();
    expect(container.textContent).not.toContain('precio explícito');
    expect(screen.getByText('MX$741.60')).toBeInTheDocument();
    expect(screen.getAllByText('MX$1,690.00').length).toBeGreaterThan(0);
  });

  it('en pausa, en inglés', () => {
    const { container } = show(paused, 'en');
    expect(screen.getByText(/Paused: this bounty has a price, but today the card has no verified price/)).toBeInTheDocument();
    expect(container.textContent).not.toContain('explicit price');
  });

  it('con precio a mano: el efectivo es el de a mano y la pausa sigue a la vista', () => {
    show({ ...paused, buy: { ...paused.buy, overrideCents: 55_000, effectiveCents: 55_000, source: 'override' } });
    expect(screen.getByText('MX$550.00')).toBeInTheDocument();
    expect(screen.getByText(ARIA_ES)).toBeInTheDocument();
  });

  it('topado por el precio comprobado: su frase y su aria', () => {
    show({
      buy: { suggestedCents: 40_000, overrideCents: null, effectiveCents: 60_000, source: 'bounty', premiumAtFloor: false },
      sell,
      bounty: { ...bounty, effective: true, curveQuoteCents: 40_000, payoutCents: 60_000, cappedByMarket: true, cappedByAnchor: true },
    });
    const line = screen.getByTestId('capped-by-anchor');
    expect(line).toHaveTextContent('Se pagan MX$600.00 · topado por el precio comprobado');
    expect(line).toHaveAttribute('aria-label', 'Se pagan MX$600.00 · topado por el precio comprobado');
  });

  it('sin las señales, ni pausa ni frase de tope', () => {
    show({ buy: { suggestedCents: 40_000, overrideCents: null, effectiveCents: 40_000, source: 'market', premiumAtFloor: false }, sell, bounty: { ...bounty, effective: false, curveQuoteCents: 60_000_000 } });
    expect(screen.queryByText(ARIA_ES)).toBeNull();
    expect(screen.queryByTestId('capped-by-anchor')).toBeNull();
    expect(screen.getByText('Bounty rebasado')).toBeInTheDocument();
  });
});
