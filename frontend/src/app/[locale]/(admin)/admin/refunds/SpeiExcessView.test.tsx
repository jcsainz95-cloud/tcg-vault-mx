import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as spei from '@/lib/api/spei-excess';
import { ApiClientError } from '@/lib/api-client';
import { SpeiExcessView } from './SpeiExcessView';

vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
});

const base = { orderId: 'o', orderRef: 'TH-1', stripeCustomerId: 'cus_1', customer: { name: 'Ana', email: 'a@x.mx' }, detectedAt: '2026-12-01T10:00:00Z', returnFailed: false, status: 'open' as const };
const rows: spei.SpeiExcessRow[] = [
  { ...base, id: 'r1', reason: 'excess', amountCents: 15000, ageDays: 5 },
  { ...base, id: 'r2', reason: 'partial_expired', amountCents: 50000, ageDays: 61 },
  { ...base, id: 'r3', reason: 'late', amountCents: 100, ageDays: 60 },
  { ...base, id: 'r4', reason: 'orphan', orderId: null, orderRef: null, customer: null, amountCents: 200, ageDays: 2 },
];
const serve = () =>
  vi.spyOn(spei, 'listSpeiExcesses').mockResolvedValue({ items: rows, page: 1, pageSize: 25, total: 4, open: { count: 4, cents: 65300 } });

describe('SPEI-31..34 · Saldos a favor SPEI', () => {
  it('muestra los 4 motivos, el total abierto y el aviso de antigüedad', async () => {
    serve();
    renderWithProviders(<SpeiExcessView />, 'es');
    await screen.findByTestId('spei-excess-row-r1');
    const body = document.body.textContent ?? '';
    for (const m of ['Pagó de más', 'Pedido vencido', 'Pagó tarde', 'Sin pedido']) expect(body).toContain(m);
    expect(screen.getByTestId('spei-excess-open-total').textContent).toContain('4');
    expect(screen.getByTestId('spei-excess-age-warning').textContent).toContain('75-90');
  });

  it('resalta solo las filas con más de 60 días', async () => {
    serve();
    renderWithProviders(<SpeiExcessView />, 'es');
    await screen.findByTestId('spei-excess-row-r1');
    expect(screen.getByTestId('spei-excess-row-r2')).toHaveAttribute('data-old', 'true');
    expect(screen.getByTestId('spei-excess-row-r3')).not.toHaveAttribute('data-old');
    expect(screen.getByTestId('spei-excess-row-r1')).not.toHaveAttribute('data-old');
  });

  it('Devolver pide confirmación con el monto y llama al POST', async () => {
    serve();
    const ret = vi.spyOn(spei, 'returnSpeiExcess').mockResolvedValue({ id: 'r1', returnId: 'x', status: 'returned', amountCents: 15000 });
    renderWithProviders(<SpeiExcessView />, 'es');
    fireEvent.click(await screen.findByTestId('spei-excess-return-r1'));
    expect(ret).not.toHaveBeenCalled();
    expect((await screen.findByTestId('spei-excess-confirm-body')).textContent).toMatch(/Devolver .*150.* a la cuenta de origen/);
    fireEvent.click(screen.getByRole('button', { name: /^Devolver .*150/ }));
    await waitFor(() => expect(ret).toHaveBeenCalledWith('r1'));
    expect(await screen.findByTestId('spei-excess-done')).toBeInTheDocument();
  });

  it('si la devolución queda en quarantine no dice «enviada»', async () => {
    serve();
    vi.spyOn(spei, 'returnSpeiExcess').mockResolvedValue({ id: 'r1', returnId: 'x', status: 'quarantine', amountCents: 15000 });
    renderWithProviders(<SpeiExcessView />, 'es');
    fireEvent.click(await screen.findByTestId('spei-excess-return-r1'));
    fireEvent.click(await screen.findByRole('button', { name: /^Devolver .*150/ }));
    const done = await screen.findByTestId('spei-excess-done');
    expect(done).toHaveTextContent('quedó en revisión');
    expect(done.textContent).not.toContain('Devolución enviada');
  });

  it('Marcar como resuelto exige nota, confirma y llama al POST', async () => {
    serve();
    const res = vi.spyOn(spei, 'resolveSpeiExcess').mockResolvedValue({ id: 'r1', status: 'resolved', balanceCentsAtResolve: 0 });
    renderWithProviders(<SpeiExcessView />, 'es');
    fireEvent.click(await screen.findByTestId('spei-excess-resolve-r1'));
    expect(res).not.toHaveBeenCalled();
    const ok = await screen.findByTestId('spei-excess-resolve-confirm');
    expect(ok).toBeDisabled();
    fireEvent.change(screen.getByTestId('spei-excess-resolve-note'), { target: { value: 'ab' } });
    expect(ok).toBeDisabled();
    fireEvent.change(screen.getByTestId('spei-excess-resolve-note'), { target: { value: 'Devuelto por SPEI' } });
    fireEvent.click(ok);
    await waitFor(() => expect(res).toHaveBeenCalledWith('r1', 'Devuelto por SPEI'));
    expect(await screen.findByTestId('spei-excess-done')).toHaveTextContent('resuelto');
  });

  it('resolve: 409 SPEI_EXCESS_CLOSED se traduce', async () => {
    serve();
    vi.spyOn(spei, 'resolveSpeiExcess').mockRejectedValue(new ApiClientError(409, { code: 'SPEI_EXCESS_CLOSED', message: 'x' }));
    renderWithProviders(<SpeiExcessView />, 'es');
    fireEvent.click(await screen.findByTestId('spei-excess-resolve-r1'));
    fireEvent.change(await screen.findByTestId('spei-excess-resolve-note'), { target: { value: 'Ya devuelto' } });
    fireEvent.click(screen.getByTestId('spei-excess-resolve-confirm'));
    expect(await screen.findByTestId('spei-excess-error')).toHaveTextContent('ya se cerró');
  });

  it.each([
    [409, 'SPEI_EXCESS_CLOSED', 'ya se cerró'],
    [409, 'SPEI_EXCESS_NOT_RETURNABLE', 'ya no se puede devolver'],
    [503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'procesador de pago'],
    [503, 'BUSY_TRY_AGAIN', 'Espera unos segundos'],
  ])('%s %s se traduce', async (status, code, text) => {
    serve();
    vi.spyOn(spei, 'returnSpeiExcess').mockRejectedValue(new ApiClientError(status, { code, message: 'x' }));
    renderWithProviders(<SpeiExcessView />, 'es');
    fireEvent.click(await screen.findByTestId('spei-excess-return-r1'));
    fireEvent.click(await screen.findByRole('button', { name: /^Devolver .*150/ }));
    expect(await screen.findByTestId('spei-excess-error')).toHaveTextContent(text);
  });

  it('en inglés', async () => {
    serve();
    renderWithProviders(<SpeiExcessView />, 'en');
    await screen.findByTestId('spei-excess-row-r1');
    expect(document.body.textContent).toContain('Overpaid');
  });
});
