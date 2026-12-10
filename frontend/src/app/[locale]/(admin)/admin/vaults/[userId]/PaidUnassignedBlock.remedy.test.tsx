import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PaidUnassignedBlock } from './PaidUnassignedBlock';
import type { PaidUnassignedLine } from '@/lib/api/vault-unassigned';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import es from '../../../../../../../messages/es.json';
import { ApiClientError } from '@/lib/api-client';

const role = vi.hoisted(() => ({ isSuperAdmin: true }));
const remedy = vi.hoisted(() => vi.fn());
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: role.isSuperAdmin ? 'super_admin' : 'vault_operator', isSuperAdmin: role.isSuperAdmin }) }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ href, children }: { href: unknown; children: React.ReactNode }) => <a href={typeof href === 'string' ? href : '#'}>{children}</a> }));
vi.mock('@/lib/api/vault-unassigned', async (orig) => ({ ...(await orig<typeof import('@/lib/api/vault-unassigned')>()), remedyUnassignedLine: remedy }));

const mk = (id: string, reason: string, r: PaidUnassignedLine['remedy']): PaidUnassignedLine =>
  ({ orderItemId: id, orderId: 'o1', orderNumber: 1, folio: 'F-1', finish: 'normal', reason, imageUrl: null, language: 'en', card: { name: 'Pikachu', setName: 'Base', number: '58' }, remedy: r }) as unknown as PaidUnassignedLine;
const created = { outcomePreview: 'created', folio: null, suggestedCostCents: 7000, marketCents: 10000 } as const;

beforeEach(() => { remedy.mockReset(); role.isSuperAdmin = true; });

describe('§BOVEDA-REMEDIAR botón por línea', () => {
  it('double_charge no tiene botón y explica por qué', () => {
    renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[mk('a', 'double_charge', null)]} />, 'es');
    expect(screen.queryByTestId('remedy-btn-a')).toBeNull();
    expect(screen.getByTestId('remedy-blocked-a')).toBeInTheDocument();
  });
  it('super_admin: costo prellenado 70 %, envía costCents y confirmOutcome', async () => {
    remedy.mockResolvedValue({ outcome: 'created', folio: 'N', replacedFolio: null, costCents: 7000, alreadyApplied: false });
    renderWithProviders(<PaidUnassignedBlock userId="u1" ownerName="Ana" lines={[mk('a', 'no_equivalent_copy', created)]} />, 'es');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    expect(screen.getByTestId('remedy-cost-a')).toHaveValue('70.00');
    const ok = screen.getByTestId('remedy-confirm-a');
    fireEvent.click(ok); fireEvent.click(ok);
    await waitFor(() => expect(remedy).toHaveBeenCalledTimes(1));
    expect(remedy.mock.calls[0]![2]).toMatchObject({ costCents: 7000, confirmOutcome: 'created' });
  });
  it('operador: sin campo de costo ni dinero; assigned dice el folio', () => {
    role.isSuperAdmin = false;
    renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[mk('a', 'item_missing', { outcomePreview: 'assigned', folio: 'F-9', suggestedCostCents: null, marketCents: null })]} />, 'es');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    expect(screen.queryByTestId('remedy-cost-a')).toBeNull();
    expect(screen.getByTestId('remedy-what-a')).toHaveTextContent('F-9');
  });
  it('422 COST_REQUIRED pide el costo (súper-admin)', async () => {
    remedy.mockRejectedValue(new ApiClientError(422, { code: 'COST_REQUIRED', message: 'x' }));
    renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[mk('a', 'no_equivalent_copy', { ...created, suggestedCostCents: null })]} />, 'en');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    fireEvent.change(screen.getByTestId('remedy-cost-a'), { target: { value: '12' } });
    fireEvent.click(screen.getByTestId('remedy-confirm-a'));
    await waitFor(() => expect(screen.getByText(/Cost is missing/)).toBeInTheDocument());
  });
  it('422 COST_OUT_OF_RANGE explica el motivo junto al campo', async () => {
    remedy.mockRejectedValue(new ApiClientError(422, { code: 'COST_OUT_OF_RANGE', message: 'x' }));
    renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[mk('a', 'no_equivalent_copy', created)]} />, 'es');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    fireEvent.change(screen.getByTestId('remedy-cost-a'), { target: { value: '999' } });
    fireEvent.click(screen.getByTestId('remedy-confirm-a'));
    await waitFor(() => expect(screen.getByText(/precio de mercado de la carta/)).toBeInTheDocument());
    expect(screen.queryByTestId('remedy-error-a')).toBeNull();
  });
  it('409 REMEDY_OUTCOME_CHANGED a «crear»: avisa, reabre con el dato nuevo y prellena el 70 % de la vista previa refrescada', async () => {
    remedy.mockRejectedValue(new ApiClientError(409, { code: 'REMEDY_OUTCOME_CHANGED', message: 'x', details: { outcome: 'created', folio: null } }));
    const first = mk('a', 'no_equivalent_copy', { outcomePreview: 'assigned', folio: 'F-9', suggestedCostCents: null, marketCents: null });
    const { rerender } = renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[first]} />, 'es');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    expect(screen.queryByTestId('remedy-cost-a')).toBeNull();
    fireEvent.click(screen.getByTestId('remedy-confirm-a'));
    await waitFor(() => expect(screen.getByTestId('remedy-error-a')).toHaveTextContent(/Cambió/));
    expect(remedy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('remedy-what-a')).toHaveTextContent(/Crear una pieza nueva/);
    // El servidor refresca la lectura: ahora la vista previa trae el 70 %.
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="es" messages={es}>
          <PaidUnassignedBlock userId="u1" lines={[mk('a', 'no_equivalent_copy', created)]} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId('remedy-cost-a')).toHaveValue('70.00');
  });
  it('alreadyApplied (BR-11): cierra sin error', async () => {
    remedy.mockResolvedValue({ outcome: 'assigned', folio: 'F-9', replacedFolio: null, costCents: null, alreadyApplied: true });
    renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[mk('a', 'item_missing', { outcomePreview: 'assigned', folio: 'F-9', suggestedCostCents: null, marketCents: null })]} />, 'es');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    fireEvent.click(screen.getByTestId('remedy-confirm-a'));
    await waitFor(() => expect(screen.queryByTestId('remedy-modal-a')).toBeNull());
    expect(screen.queryByTestId('remedy-error-a')).toBeNull();
  });
  it('idioma legible: «en» se muestra como «inglés», nunca el código', () => {
    renderWithProviders(<PaidUnassignedBlock userId="u1" lines={[mk('a', 'item_missing', created)]} />, 'es');
    fireEvent.click(screen.getByTestId('remedy-btn-a'));
    const modal = screen.getByTestId('remedy-modal-a');
    expect(modal).toHaveTextContent(/inglés/i);
    expect(modal).not.toHaveTextContent(/·\s*en\s*·/);
  });
});
