import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { mockFixedCostsReset, mockFixedCosts } from '@/lib/mock/fixed-costs-store';
import { FixedCosts } from './FixedCosts';

beforeEach(() => {
  mockFixedCostsReset();
  vi.restoreAllMocks();
});

describe('Finanzas › Gastos fijos (§6.4)', () => {
  it('lista precargada sin montos: «faltan N» y cada concepto «Por capturar»', async () => {
    renderWithProviders(<FixedCosts />, 'es');
    expect(await screen.findByTestId('fixed-summary')).toHaveTextContent('Faltan 6 gastos por capturar');
    expect(screen.getAllByText('Por capturar')).toHaveLength(6);
  });

  it('guardar un monto manda centavos enteros y el mes elegido; el resumen baja a «faltan 5»', async () => {
    const spy = vi.spyOn(api, 'setFixedCostAmount');
    renderWithProviders(<FixedCosts />, 'es');
    const first = await screen.findByTestId(`fixed-${mockFixedCosts().data[0].id}`);
    fireEvent.change(within(first).getByLabelText(/^Monto mensual de .+ \(pesos\)$/), { target: { value: '1,250.50' } });
    fireEvent.click(within(first).getByRole('button', { name: /^Guardar monto de / }));
    expect(await screen.findByText(/Faltan 5 gastos por capturar/)).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith(expect.any(String), { monthlyCents: 125_050, effectiveMonth: expect.stringMatching(/^\d{4}-\d{2}$/) });
  });

  it('monto mal escrito: «Guardar» queda desactivado (no se envía)', async () => {
    renderWithProviders(<FixedCosts />, 'es');
    const first = await screen.findByTestId(`fixed-${mockFixedCosts().data[0].id}`);
    fireEvent.change(within(first).getByLabelText(/^Monto mensual de .+ \(pesos\)$/), { target: { value: '12.345' } });
    expect(within(first).getByRole('button', { name: /^Guardar monto de / })).toBeDisabled();
  });

  it('archivar quita el concepto; agregar con un nombre repetido (otras mayúsculas) avisa 409', async () => {
    renderWithProviders(<FixedCosts />, 'es');
    const first = await screen.findByTestId(`fixed-${mockFixedCosts().data[0].id}`);
    fireEvent.click(within(first).getByRole('button', { name: /^Archivar / }));
    // Confirmación explícita: avisa que no se deshace ni se recrea el nombre; «Cancelar» no archiva.
    const dlg = await within(first).findByRole('alertdialog');
    expect(dlg).toHaveTextContent('No se puede deshacer');
    expect(dlg).toHaveTextContent('mismo nombre');
    expect(dlg).toHaveFocus();
    fireEvent.keyDown(dlg, { key: 'Escape' });
    expect(within(first).queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(within(first).getByRole('button', { name: /^Archivar / })).toHaveFocus());
    fireEvent.click(within(first).getByRole('button', { name: /^Archivar / }));
    fireEvent.click(within(await within(first).findByRole('alertdialog')).getByRole('button', { name: 'Cancelar' }));
    expect(within(first).queryByRole('alertdialog')).toBeNull();
    await waitFor(() => expect(within(first).getByRole('button', { name: /^Archivar / })).toHaveFocus());
    expect(screen.getByTestId('fixed-summary')).toHaveTextContent('Faltan 6 gastos por capturar');
    fireEvent.click(within(first).getByRole('button', { name: /^Archivar / }));
    fireEvent.click(within(await within(first).findByRole('alertdialog')).getByRole('button', { name: 'Sí, archivar' }));
    expect(await screen.findByText(/Faltan 5 gastos por capturar/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nuevo concepto'), { target: { value: 'DOMINIO' } });
    fireEvent.change(screen.getByLabelText('Monto mensual (pesos)'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe un gasto con ese nombre.');
  });
});
