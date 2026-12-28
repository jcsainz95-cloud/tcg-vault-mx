/**
 * §CARDSHOW-BOLETOS §8 «E2 además» (enmienda 5): `/card-show` enlaza «¿Ya compraste? Reenviar mis boletos», haya o no
 * venta. Excepción al unir: `before` sin nada anunciado, donde §CARDSHOW-FECHAS-2027 veta «boletos» (manda esa). Con carga completa (`<a>`, no `next/link`), 44 px de alto y sin vestirse de botón de compra.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { CS_EMPTY_PAGE, parseCardShowPage, type CsPublicPage } from '@/lib/api/card-show-page';
import { RAW_EVENT, RAW_ON_SALE_SOON, RAW_PASS } from '@/lib/api/card-show-page.fixtures';
import { PublicPage } from './PublicPage';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} data-next-link="" {...p}>{children}</a> }));
afterEach(cleanup);

const page = (over: object = {}, entry: object = {}) =>
  parseCardShowPage({
    ...RAW_ON_SALE_SOON,
    event: { ...RAW_EVENT, tournaments: [], entry: { name: 'Entrada general', priceCents: 6000, left: null, ...entry } },
    ...over,
  });
const onSale = () => page({ event: { ...RAW_EVENT, tournaments: [], onSale: true, entry: { name: 'Entrada general', priceCents: 6000, left: 10 } } });

const CASES: [string, () => CsPublicPage][] = [
  ['antes del anuncio con pase de temporada', () => page({ stage: 'before', event: null, pass: RAW_PASS })],
  ['después del evento', () => page({ stage: 'after', event: null })],
  ['agotado', () => page({}, { left: 0, reason: 'soldOut' })],
  ['venta cerrada', () => page({}, { reason: 'closed' })],
  ['en vivo', () => page({ stage: 'live' })],
  ['en venta', onSale],
];

describe('«¿Ya compraste? Reenviar mis boletos» va fija en la página pública', () => {
  it('antes del anuncio y sin nada a la venta no se pinta (§CARDSHOW-FECHAS-2027: «boletos» vetado)', () => {
    const { container } = render(<PublicPage page={CS_EMPTY_PAGE} now={new Date('2027-01-20T12:00:00Z')} />);
    expect(container.querySelector('a[href="/card-show/reenviar"]')).toBeNull();
    expect(container.textContent).not.toMatch(/boleto/i);
  });

  it.each(CASES)('%s', (_n, make) => {
    const { container } = render(<PublicPage page={make()} now={new Date('2027-01-20T12:00:00Z')} />);
    const link = screen.getByRole('link', { name: 'Reenviar mis boletos' });
    expect(link).toHaveAttribute('href', '/card-show/reenviar');
    expect(link).not.toHaveAttribute('data-next-link');
    expect(link).toHaveClass('min-h-[44px]');
    expect(link.className).not.toContain('bg-accent');
    expect(link.parentElement).toHaveTextContent('¿Ya compraste? Reenviar mis boletos');
    expect(container.querySelectorAll('a[href="/card-show/reenviar"]')).toHaveLength(1);
  });

  it('el caso «en venta» sí trae botón de compra (la liga no lo sustituye)', () => {
    render(<PublicPage page={onSale()} />);
    expect(screen.getAllByRole('link', { name: 'Comprar entradas' }).length).toBeGreaterThan(0);
  });
});
