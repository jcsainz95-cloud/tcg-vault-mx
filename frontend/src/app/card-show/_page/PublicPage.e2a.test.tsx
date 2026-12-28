/**
 * §CARDSHOW-BOLETOS E2a · página pública (CSB-29): «N ediciones más» lo manda el servidor y nada promete una venta que no viene.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { parseCardShowPage } from '@/lib/api/card-show-page';
import { RAW_EVENT, RAW_ON_SALE_SOON, RAW_PASS } from '@/lib/api/card-show-page.fixtures';
import { PublicPage } from './PublicPage';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

const NOW = new Date('2027-05-20T12:00:00Z');
const show = (pass: unknown, entry: object = {}) =>
  render(<PublicPage page={parseCardShowPage({ ...RAW_ON_SALE_SOON, event: { ...RAW_EVENT, entry: { ...RAW_EVENT.entry, ...entry } }, pass })} now={NOW} />);
const pase = (c: HTMLElement) => c.querySelector('#pase') as HTMLElement;
const APRIL_CANCELLED_AUGUST = [
  { dates: ['2027-04-17'], venueName: 'Sede de prueba', cancelled: true },
  { dates: ['2027-08-07'], venueName: 'Otra sede', cancelled: false },
];

describe('«N ediciones más»', () => {
  it('pinta moreEditions tal cual: abril cancelada y agosto anunciada ⇒ «1 edición más» y «ya cerró»', () => {
    const { container } = show({ ...RAW_PASS, reason: 'closed', moreEditions: 1, editions: APRIL_CANCELLED_AUGUST });
    const s = pase(container);
    expect(s).toHaveTextContent('1 edición más en 2027: fecha y sede por confirmar');
    expect(s).not.toHaveTextContent('2 ediciones más');
    expect(s).toHaveTextContent('La venta del pase ya cerró');
    expect(s).not.toHaveTextContent('abre pronto');
  });

  it.each([['en 0', { moreEditions: 0 }], ['ausente', { moreEditions: undefined }]])('%s: sin renglón (la pantalla no resta nada)', (_n, more) => {
    const { container } = show({ ...RAW_PASS, ...more });
    expect(pase(container)).not.toHaveTextContent('por confirmar');
    expect(pase(container)).not.toHaveTextContent(/edici(ón|ones) más/);
  });
});

describe('boleto del día agotado', () => {
  it('sin lugares en ningún día no promete «La venta abre pronto»', () => {
    show(null, { left: 0 });
    expect(screen.queryByText('La venta abre pronto')).toBeNull();
    expect(screen.getAllByText('Agotado').length).toBeGreaterThan(0);
  });
});
