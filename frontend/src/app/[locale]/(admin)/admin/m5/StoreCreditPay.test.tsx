import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as creditApi from '@/lib/api/store-credit';
import { ApiClientError } from '@/lib/api-client';
import type { AdminBuylistDTO } from '@/types/contract';
import { CreditPayModal, PayoutMethodTag } from './StoreCreditPay';

const req = {
  id: 'sr-9',
  userId: 'u',
  payoutMethod: 'store_credit',
  storeCredit: { bonusPct: 10, grossCents: 77000, shippingFeeCents: 18000, netCents: 59000, canChoose: false, lines: [] },
  payout: { grossCents: 70000, shippingFeeCents: 18000, netCents: 52000, isFinal: true, clabeOnFile: true },
} as unknown as AdminBuylistDTO;

const noop = () => {};
beforeEach(() => vi.restoreAllMocks());

describe('§CREDITO-TIENDA · «Aprobar y abonar crédito»', () => {
  it('manda exactamente la cifra mostrada; sin CLABE ni referencia', async () => {
    const pay = vi.spyOn(creditApi, 'payCreditSellRequest').mockResolvedValue(req);
    const onPaid = vi.fn();
    renderWithProviders(<CreditPayModal req={req} onClose={noop} onPaid={onPaid} onStale={noop} />);
    expect(screen.getByTestId('credit-pay-net')).toHaveTextContent('MX$590.00');
    expect(screen.queryByRole('textbox')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Abonar MX$590.00' }));
    await waitFor(() => expect(onPaid).toHaveBeenCalledWith('sr-9', 59000));
    expect(pay).toHaveBeenCalledWith('sr-9', 59000);
  });

  it('409 PAYOUT_CHANGED: enseña el monto nuevo y el segundo envío lo lleva; METHOD_MISMATCH recarga', async () => {
    const pay = vi
      .spyOn(creditApi, 'payCreditSellRequest')
      .mockRejectedValueOnce(new ApiClientError(409, { code: 'PAYOUT_CHANGED', message: 'x', details: { currentNetCents: 40000 } }))
      .mockRejectedValueOnce(new ApiClientError(409, { code: 'PAYOUT_METHOD_MISMATCH', message: 'x' }));
    const onStale = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<CreditPayModal req={req} onClose={noop} onPaid={noop} onStale={onStale} />);
    await user.click(screen.getByRole('button', { name: 'Abonar MX$590.00' }));
    await user.click(await screen.findByRole('button', { name: 'Abonar MX$400.00' }));
    expect(pay).toHaveBeenLastCalledWith('sr-9', 40000);
    expect(await screen.findByText(/El vendedor cambió la forma de pago/)).toBeInTheDocument();
    expect(onStale).toHaveBeenCalledTimes(2);
  });

  it('la etiqueta «Eligió» no existe contra un servidor anterior', () => {
    const { container } = renderWithProviders(<PayoutMethodTag req={{}} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('§CREDITO-TIENDA SC-2 · cuenta no activa', () => {
  it('409 STORE_CREDIT_ACCOUNT_NOT_ACTIVE se explica y no se da por pagada', async () => {
    vi.spyOn(creditApi, 'payCreditSellRequest').mockRejectedValue(new ApiClientError(409, { code: 'STORE_CREDIT_ACCOUNT_NOT_ACTIVE', message: 'x' }));
    const onPaid = vi.fn();
    renderWithProviders(<CreditPayModal req={req} onClose={noop} onPaid={onPaid} onStale={noop} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Abonar MX$590.00' }));
    expect(await screen.findByText(/bloqueada o dada de baja/)).toBeInTheDocument();
    expect(onPaid).not.toHaveBeenCalled();
  });
});
