/**
 * §CARDSHOW-BOLETOS E1 · página pública: precio vigente y el otro, menores y Pase anual.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { parseCardShowPage } from '@/lib/api/card-show-page';
import { RAW_BEFORE, RAW_EVENT, RAW_ON_SALE_SOON, RAW_PASS } from '@/lib/api/card-show-page.fixtures';
import { PublicPage } from './PublicPage';

vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

const NOW = new Date('2027-01-20T12:00:00Z');
const withEntry = (entry: object, pass: unknown = null) => parseCardShowPage({ ...RAW_ON_SALE_SOON, event: { ...RAW_EVENT, entry: { ...RAW_EVENT.entry, ...entry } }, pass });
const show = (p: ReturnType<typeof parseCardShowPage>) => render(<PublicPage page={p} now={NOW} />);
const entradas = (c: HTMLElement) => c.querySelector('#entradas') as HTMLElement;
const pase = (c: HTMLElement) => c.querySelector('#pase') as HTMLElement;

describe('boleto del día', () => {
  it('en Early Bird: vigente, precio del día y hasta cuándo', () => {
    const { container } = show(withEntry({ tier: 'early', priceCents: 6000, dayPriceCents: 10000, earlyLastDay: '2027-02-05' }));
    const s = entradas(container);
    expect(within(s).getByTestId('cs-price-current')).toHaveTextContent(/Early Bird\s*MX\$60\.00/);
    expect(within(s).getByTestId('cs-price-other')).toHaveTextContent(/Precio del día\s*MX\$100\.00/);
    expect(s).toHaveTextContent('Early Bird hasta el 5 de febrero');
  });

  it('sin fecha límite dice que es hasta un día antes', () => {
    const { container } = show(withEntry({ tier: 'early', priceCents: 6000, dayPriceCents: 10000, earlyLastDay: null }));
    expect(entradas(container)).toHaveTextContent('Early Bird hasta un día antes del evento');
  });

  it('a precio del día no hay «otro precio»', () => {
    const { container } = show(withEntry({ tier: 'day', priceCents: 10000, dayPriceCents: 10000, earlyLastDay: null }));
    const s = entradas(container);
    expect(within(s).getByTestId('cs-price-current')).toHaveTextContent(/Precio del día\s*MX\$100\.00/);
    expect(within(s).queryByTestId('cs-price-other')).toBeNull();
    expect(s).not.toHaveTextContent('Early Bird');
  });

  it('un precio ausente no se pinta como cero', () => {
    const { container } = show(withEntry({ tier: 'early', priceCents: null, dayPriceCents: null }));
    expect(entradas(container)).not.toHaveTextContent(/MX\$|NaN/);
  });

  it('menores de 12, un boleto por persona por día y «La venta abre pronto»; nada de comprar', () => {
    const { container } = show(withEntry({ tier: 'day', priceCents: 10000 }));
    const s = entradas(container);
    expect(s).toHaveTextContent('A los niños menores de 12 años no se les cobra');
    expect(s).toHaveTextContent('Un boleto por persona, por día');
    expect(s).not.toHaveTextContent(/Vale 2 días/);
    expect(s).toHaveTextContent('La venta abre pronto');
    expect(screen.queryByRole('link', { name: /Comprar/ })).toBeNull();
    expect(container.textContent).not.toMatch(/\bIVA\b|gratis|confirma tu correo/i);
  });
});

describe('Pase anual', () => {
  it('una edición anunciada y dos «por confirmar», con año, entradas, precio y minutos de la temporada', () => {
    const { container } = show(withEntry({}, RAW_PASS));
    const s = pase(container);
    expect(s).toHaveTextContent('Pase anual 2027');
    expect(s).toHaveTextContent('3 entradas, una por edición de 2027');
    expect(s).toHaveTextContent('30 minutos antes');
    expect(s).toHaveTextContent('MX$150.00');
    expect(s).toHaveTextContent('17 y 18 de abril de 2027');
    expect(s).toHaveTextContent('Sede de prueba');
    expect(s).toHaveTextContent('2 ediciones más en 2027: fecha y sede por confirmar');
    expect(s).toHaveTextContent('La venta abre pronto');
    expect(within(s).queryByRole('link')).toBeNull();
    expect(within(s).queryByRole('button')).toBeNull();
  });

  it('sin ninguna edición anunciada no hay ningún mes escrito', () => {
    const { container } = show(withEntry({}, { ...RAW_PASS, editions: [], lastSaleDay: null, moreEditions: 3 }));
    const s = pase(container);
    expect(s).toHaveTextContent('3 ediciones más en 2027: fecha y sede por confirmar');
    expect(s.textContent).not.toMatch(/enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre/i);
  });

  it('una edición cancelada se rotula', () => {
    const editions = [{ dates: ['2027-04-17'], venueName: 'Sede de prueba', cancelled: true }, { dates: ['2027-08-07'], venueName: 'Otra sede', cancelled: false }];
    const { container } = show(withEntry({}, { ...RAW_PASS, editions }));
    const s = pase(container);
    expect(within(s).getByText('Cancelada')).toBeInTheDocument();
    expect(s).toHaveTextContent('2 ediciones más en 2027');
  });

  it('agotado, o cerrado, no dice «abre pronto»', () => {
    const soldOut = show(withEntry({}, { ...RAW_PASS, left: 0 }));
    expect(pase(soldOut.container)).toHaveTextContent('Agotado');
    expect(pase(soldOut.container)).not.toHaveTextContent('abre pronto');
    soldOut.unmount();
    for (const [reason, text] of [['soldOut', 'Agotado'], ['closed', 'La venta del pase ya cerró'], ['switchOff', 'La venta en línea no está disponible por ahora']] as const) {
      const r = show(withEntry({}, { ...RAW_PASS, reason }));
      expect(pase(r.container)).toHaveTextContent(text);
      r.unmount();
    }
    const closed = show(withEntry({}, { ...RAW_PASS, lastSaleDay: '2027-01-19' }));
    expect(pase(closed.container)).toHaveTextContent('La venta del pase ya cerró');
  });

  it('precio ausente: no se pinta; sin `pass`: no hay sección; también se ve antes del anuncio', () => {
    const noPrice = show(withEntry({}, { ...RAW_PASS, unitCents: null }));
    expect(pase(noPrice.container)).not.toHaveTextContent(/MX\$|NaN/);
    noPrice.unmount();
    const none = show(withEntry({}));
    expect(pase(none.container)).toBeNull();
    none.unmount();
    const before = show(parseCardShowPage({ ...RAW_BEFORE, pass: { ...RAW_PASS, editions: [], lastSaleDay: null } }));
    expect(pase(before.container)).not.toBeNull();
  });
});
