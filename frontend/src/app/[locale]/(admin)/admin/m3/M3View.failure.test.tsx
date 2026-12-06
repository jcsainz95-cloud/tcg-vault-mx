import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M3View } from './M3View';
import * as api from '@/lib/api';
import { mockAdminOrders } from '@/lib/mock/fixtures';
import type { AdminOrderDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));

const base = mockAdminOrders[0];
const failed = (id: string, over: Partial<AdminOrderDTO>): AdminOrderDTO => ({ ...base, id, orderNumber: `TCG-${id}`, status: 'failed', ...over });
const page = (data: AdminOrderDTO[]) => ({ data, page: 1, pageSize: 25, total: data.length });

beforeEach(() => vi.restoreAllMocks());

describe('§PEDIDOS-FALLIDOS PF-12 · Ventas', () => {
  it('cada fila fallida dice su motivo en español; null ⇒ «Sin motivo registrado»; fraude enmascarado', async () => {
    vi.spyOn(api, 'getAdminOrders').mockResolvedValue(
      page([
        failed('f1', { failureReason: 'expired' }),
        failed('f2', { failureReason: 'bank_declined', failureDetail: 'insufficient_funds' }),
        failed('f3', { failureReason: 'bank_declined', failureDetail: 'stolen_card' }),
        failed('f4', { failureReason: null }),
      ]),
    );
    renderWithProviders(<M3View />, 'es');
    await screen.findAllByTestId('m3-failure-f1');
    expect(screen.getAllByTestId('m3-failure-f1')[0]).toHaveTextContent('No terminó de pagar');
    expect(screen.getAllByTestId('m3-failure-f2')[0]).toHaveTextContent('El banco rechazó el pago: fondos insuficientes');
    expect(screen.getAllByTestId('m3-failure-f3')[0]).toHaveTextContent(/^El banco rechazó el pago$/);
    expect(screen.getAllByTestId('m3-failure-f4')[0]).toHaveTextContent('Sin motivo registrado');
    expect(screen.queryByText(/stolen|robad/i)).toBeNull();
  });

  it('el filtro «Motivo» manda failureReason al servidor y vacío no lo manda', async () => {
    const spy = vi.spyOn(api, 'getAdminOrders').mockResolvedValue(page([]));
    renderWithProviders(<M3View />, 'es');
    const sel = await screen.findByTestId('m3-failure-filter');
    expect(spy.mock.calls[0][0]).not.toHaveProperty('failureReason');
    fireEvent.change(sel, { target: { value: 'expired' } });
    await waitFor(() => expect(spy.mock.calls.at(-1)![0]).toMatchObject({ failureReason: 'expired', page: 1 }));
    fireEvent.change(sel, { target: { value: '' } });
    await waitFor(() => expect(spy.mock.calls.at(-1)![0]).not.toHaveProperty('failureReason'));
  });
});
