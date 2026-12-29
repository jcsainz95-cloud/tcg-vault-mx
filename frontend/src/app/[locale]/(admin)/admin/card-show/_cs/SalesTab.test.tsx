/**
 * §CARDSHOW-BOLETOS §11 (CSB-16, CSB-43, CSB-48, CSB-49): «Ventas». La pantalla pinta lo que manda el servidor, sin sumar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import { config } from '@/lib/config';
import { SalesTab } from './SalesTab';

const m = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/lib/api-client', async (orig) => ({ ...(await orig<typeof import('@/lib/api-client')>()), apiRequest: m.request }));

// Cifras inventadas y a propósito NO cuadradas entre sí: si la pantalla sumara o restara, saldría otro número.
const MONEY = {
  grossCents: 3000000, cardCents: 2400000, cashCents: 600100, refundedCents: 18000, disputedCents: 7000,
  netCents: 2900000, feeCents: 90100, feeMissing: 0, pendingCents: 12300,
};
const SALES = {
  days: [
    { dayId: 'd1', date: '2027-04-17', capacity: 150, left: 111, valid: 37, reserved: 2, early: { qty: 30, cents: 180000 }, day: { qty: 7, cents: 70000 } },
    { dayId: 'd2', date: '2027-04-18', capacity: null, left: null, valid: 5, reserved: 0, early: { qty: 0, cents: 0 }, day: { qty: 5, cents: 50000 } },
  ],
  totals: { early: { qty: 31, cents: 186000 }, day: { qty: 13, cents: 130000 }, ...MONEY },
  pass: {
    year: 2027, capacity: 200, left: 190, valid: 9, reserved: 1, qty: 10,
    grossCents: 150000, cardCents: 150000, cashCents: 0, refundedCents: 0, disputedCents: 0, netCents: 150000, feeCents: 6400, feeMissing: 2, pendingCents: 15000,
  },
};

const mocks = config.useMocks;
beforeEach(() => {
  (config as { useMocks: boolean }).useMocks = false;
  m.request.mockReset().mockResolvedValue(SALES);
});
afterEach(() => {
  (config as { useMocks: boolean }).useMocks = mocks;
});

const show = (locale: 'es' | 'en' = 'es') => renderWithProviders(<SalesTab eventId="e2" />, locale);
const figure = (block: HTMLElement, key: string) => within(block).getByTestId(`cs-money-${key}`);

describe('Ventas del evento', () => {
  it('cada cifra dice qué es, y es la que manda el servidor', async () => {
    show();
    const ev = await screen.findByTestId('cs-sales-event');
    expect(m.request).toHaveBeenCalledWith('/admin/card-show/events/e2/sales');
    const rows: [string, string, RegExp][] = [
      ['gross', 'MX$30,000.00', /Cobrado.*aunque después se haya devuelto/],
      ['card', 'MX$24,000.00', /Con tarjeta/],
      ['cash', 'MX$6,001.00', /En efectivo/],
      ['refunded', 'MX$180.00', /Devuelto/],
      ['disputed', 'MX$70.00', /Reclamado al banco/],
      ['net', 'MX$29,000.00', /Neto.*no se le ha quitado la comisión/],
      ['fee', 'MX$901.00', /Comisión.*no está descontada del neto/],
      ['pending', 'MX$123.00', /Apartado sin pagar.*todavía no es dinero/i],
    ];
    for (const [key, amount, words] of rows) {
      expect(figure(ev, key)).toHaveTextContent(amount);
      expect(figure(ev, key)).toHaveTextContent(words);
    }
  });

  it('CSB-16 / CSB-43: el pase va en bloque propio que dice que no suma, y el evento no lo suma', async () => {
    show();
    const ev = await screen.findByTestId('cs-sales-event');
    const pass = screen.getByTestId('cs-sales-pass');
    expect(ev).not.toContainElement(pass);
    expect(pass).toHaveTextContent('Pase anual 2027');
    expect(pass).toHaveTextContent('NO se suma a las cifras de este evento');
    expect(figure(pass, 'gross')).toHaveTextContent('MX$1,500.00');
    expect(figure(ev, 'gross')).toHaveTextContent('MX$30,000.00');
    expect(document.body.textContent).not.toContain('31,500.00');
    expect(pass).toHaveTextContent(/Pases cobrados.*10/);
    expect(pass).toHaveTextContent(/Disponibles: 190 de 200/);
  });

  it('por día: lo que entra, lo apartado, lo que queda y lo cobrado por tarifa, tal cual', async () => {
    show();
    const table = await screen.findByRole('table', { name: 'Por día' });
    const [, d1, d2] = within(table).getAllByRole('row');
    for (const text of ['37', '2', '111 de 150', '30 · MX$1,800.00', '7 · MX$700.00']) expect(d1).toHaveTextContent(text);
    expect(d2).toHaveTextContent('Sin límite');
    const ev = screen.getByTestId('cs-sales-event');
    expect(ev).toHaveTextContent('31 · MX$1,860.00');
    expect(ev).toHaveTextContent('13 · MX$1,300.00');
  });

  it('CSB-49: con compras sin comisión, el aviso junto a la comisión; sin ellas, no está', async () => {
    show();
    const pass = await screen.findByTestId('cs-sales-pass');
    expect(figure(pass, 'fee')).toHaveTextContent('Comisión incompleta: faltan las de 2 compras');
    expect(figure(screen.getByTestId('cs-sales-event'), 'fee')).not.toHaveTextContent('incompleta');
  });

  it('CSB-49: en el evento, feeMissing=1 lleva su aviso', async () => {
    m.request.mockResolvedValue({ ...SALES, totals: { ...SALES.totals, feeCents: 0, feeMissing: 1 }, pass: null });
    show();
    const ev = await screen.findByTestId('cs-sales-event');
    expect(figure(ev, 'fee')).toHaveTextContent('Comisión incompleta: falta la de 1 compra');
    expect(screen.queryByTestId('cs-sales-pass')).toBeNull();
  });

  it.each([
    ['es', 1, 'Comisión incompleta: falta la de 1 compra'],
    ['es', 3, 'Comisión incompleta: faltan las de 3 compras'],
    ['en', 1, 'Incomplete fee: missing for 1 purchase'],
    ['en', 3, 'Incomplete fee: missing for 3 purchases'],
  ] as const)('CSB-49 (%s): con %i sin comisión el aviso concuerda en número', async (locale, n, text) => {
    m.request.mockResolvedValue({ ...SALES, totals: { ...SALES.totals, feeMissing: n }, pass: null });
    show(locale);
    const ev = await screen.findByTestId('cs-sales-event');
    expect(within(figure(ev, 'fee')).getByText(text, { exact: true })).toBeInTheDocument();
  });

  it('sin ventas lo dice, sin pintar cifras en cero', async () => {
    const zero = { qty: 0, cents: 0 };
    const none = Object.fromEntries(Object.keys(MONEY).map((k) => [k, 0]));
    m.request.mockResolvedValue({ days: [], totals: { early: zero, day: zero, ...none }, pass: null });
    show();
    expect(await screen.findByText('Todavía no hay ventas de boletos en este evento.')).toBeInTheDocument();
    expect(screen.queryByTestId('cs-money-gross')).toBeNull();
  });

  it('cargando y error tienen su estado; se puede reintentar', async () => {
    const u = userEvent.setup();
    m.request.mockRejectedValueOnce(new ApiClientError(500, { code: 'INTERNAL', message: 'x' }));
    show();
    expect(screen.getByRole('status')).toHaveTextContent('Cargando las ventas…');
    await u.click(await screen.findByRole('button', { name: /reintentar/i }));
    expect(await screen.findByTestId('cs-sales-event')).toBeInTheDocument();
  });

  it('en inglés', async () => {
    show('en');
    const ev = await screen.findByTestId('cs-sales-event');
    expect(figure(ev, 'net')).toHaveTextContent('Net');
  });
});
