import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { SellRequestDetailView } from './SellRequestDetailView';
import * as api from '@/lib/api';
import * as creditApi from '@/lib/api/store-credit';
import { ApiClientError } from '@/lib/api-client';
import { setStoredUser } from '@/lib/session';
import type { SellItemDTO, SellRequestDetailDTO } from '@/types/contract';

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/buylist/requests/sr-1',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

/** §CREDITO-TIENDA · la elección del vendedor. Las cifras del credit NO son el 10 % del efectivo: la pantalla no calcula. */
const LINE: SellItemDTO = {
  id: 'a',
  card: { id: 'c-1', externalId: 'x', name: 'Charizard', number: '4', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], setId: 's', setName: 'Base', setPtcgoCode: null, imageSmallUrl: '', imageLargeUrl: '', availableFinishes: ['holofoil'] },
  productType: 'raw',
  rawCondition: 'NM',
  finish: 'holofoil',
  itemStatus: 'cotizada',
  offerDecision: 'buy',
  offeredPriceCents: 70000,
};

function detail(over: Partial<SellRequestDetailDTO> = {}): SellRequestDetailDTO {
  return {
    sellRequestId: 'sr-1',
    status: 'ofertada',
    isTerminal: false,
    quotedTotalCents: 70000,
    ineRequired: false,
    items: [LINE],
    offer: {
      sentAt: '2026-08-30T18:00:00.000Z',
      grossCents: 70000,
      shippingFeeCents: 18000,
      netCents: 52000,
      acceptDeadlineAt: '2030-01-01T00:00:00.000Z',
      acceptedAt: null,
      shipDeadlineAt: null,
      sellerShippedDeclaredAt: null,
      carrier: null,
      trackingNumber: null,
      terms: { perLineConditionLabel: 'en Near Mint', consequence: 'Si no llega en NM se devuelve.' },
      lines: [LINE],
    },
    payoutMethod: 'spei',
    storeCredit: { bonusPct: 17, grossCents: 81234, shippingFeeCents: 18000, netCents: 63234, cashNetCents: 52000, canChoose: true, lines: [{ itemId: 'a', creditCents: 81234 }] },
    ...over,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  setStoredUser({ id: 'u', email: 'c@example.com', name: 'C', role: 'customer', locale: 'es', emailVerified: true });
});

const view = () => renderWithProviders(<SellRequestDetailView sellRequestId="sr-1" />, 'es');

describe('§CREDITO-TIENDA · detalle de la solicitud', () => {
  it('sin `storeCredit` (apagado o servidor anterior): ni elección ni crédito, y aceptar va como siempre', async () => {
    vi.spyOn(api, 'getSellRequest').mockResolvedValue(detail({ storeCredit: undefined, payoutMethod: undefined }));
    const respond = vi.spyOn(api, 'respondToSellOffer').mockResolvedValue({} as never);
    const user = userEvent.setup();
    view();
    await screen.findByTestId('offer-amounts');
    expect(screen.queryByTestId('payout-choice')).toBeNull();
    expect(screen.queryByText(/crédito/i)).toBeNull();
    await user.click(screen.getByRole('button', { name: /^Aceptar/ }));
    await user.click(within(screen.getByRole('dialog')).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(respond).toHaveBeenCalledWith('sr-1', 'accept'));
  });

  it('dos radios con las dos cifras del servidor y el porcentaje de la respuesta; elegir con teclado cambia el desglose y se manda al aceptar', async () => {
    vi.spyOn(api, 'getSellRequest').mockResolvedValue(detail());
    const respond = vi.spyOn(api, 'respondToSellOffer').mockResolvedValue({} as never);
    const user = userEvent.setup();
    view();
    const group = await screen.findByRole('group', { name: '¿Cómo quieres tu pago?' });
    const cash = within(group).getByRole('radio', { name: /Transferencia.*MX\$520\.00/ });
    const credit = within(group).getByRole('radio', { name: /Crédito en tienda.*hasta 17 % más.*MX\$632\.34/ });
    expect(cash).toBeChecked();
    cash.focus();
    await user.keyboard('{ArrowDown}');
    expect(credit).toBeChecked();
    expect(screen.getByTestId('offer-net')).toHaveTextContent('MX$632.34');
    expect(screen.getByTestId('credit-line-a')).toHaveTextContent('MX$812.34');
    // CT-4: «Tus cartas» enseña la cifra en crédito por carta y el total del servidor.
    expect(screen.getByTestId('cards-credit-line-a')).toHaveTextContent('MX$812.34');
    expect(screen.getByTestId('credit-cards-total')).toHaveTextContent('MX$632.34');
    await user.click(screen.getByRole('button', { name: /^Aceptar/ }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('MX$632.34 en crédito en tienda');
    await user.click(within(dialog).getAllByRole('button').at(-1)!);
    await waitFor(() => expect(respond).toHaveBeenCalledWith('sr-1', 'accept', 'store_credit'));
  });

  it('ya aceptada: cambiar usa `payout-method` y pinta lo que devuelve el servidor', async () => {
    const accepted = detail({ status: 'aceptada' });
    vi.spyOn(api, 'getSellRequest').mockResolvedValue(accepted);
    const change = vi.spyOn(creditApi, 'setSellPayoutMethod').mockImplementation(async () => {
      const next = detail({ status: 'aceptada', payoutMethod: 'store_credit' });
      vi.mocked(api.getSellRequest).mockResolvedValue(next);
      return next;
    });
    const user = userEvent.setup();
    view();
    await user.click(await screen.findByRole('radio', { name: /Crédito en tienda/ }));
    expect(change).toHaveBeenCalledWith('sr-1', 'store_credit');
    await screen.findByText('Guardamos tu elección.');
    expect(screen.getByRole('radio', { name: /Crédito en tienda/ })).toBeChecked();
  });

  it('409 PAYOUT_ALREADY_SETTLED al cambiar: se dice y no se queda marcada la elección que no se guardó', async () => {
    vi.spyOn(api, 'getSellRequest').mockResolvedValue(detail({ status: 'aceptada' }));
    vi.spyOn(creditApi, 'setSellPayoutMethod').mockRejectedValue(new ApiClientError(409, { code: 'PAYOUT_ALREADY_SETTLED', message: 'x' }));
    const user = userEvent.setup();
    view();
    await user.click(await screen.findByRole('radio', { name: /Crédito en tienda/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('ya está pagada o cerrada');
    expect(screen.getByRole('radio', { name: /Transferencia/ })).toBeChecked();
  });

  it('crédito elegido y cartas ya recibidas: «Transferencia» pinta `cashNetCents`, no la cifra de la oferta', async () => {
    const storeCredit = { bonusPct: 17, grossCents: 70000, shippingFeeCents: 18000, netCents: 52000, cashNetCents: 41_234, canChoose: true, lines: [] };
    vi.spyOn(api, 'getSellRequest').mockResolvedValue(detail({ status: 'verificacion', payoutMethod: 'store_credit', deposit: null, storeCredit }));
    view();
    expect(await screen.findByRole('radio', { name: /Transferencia.*MX\$412\.34/ })).not.toBeChecked();
  });
});

describe('§CREDITO-TIENDA · 409 PAYOUT_METHOD_LOCKED', () => {
  it('esconde el cambio y lo explica', async () => {
    vi.spyOn(api, 'getSellRequest').mockResolvedValue(detail({ status: 'aceptada' }));
    vi.spyOn(creditApi, 'setSellPayoutMethod').mockRejectedValue(new ApiClientError(409, { code: 'PAYOUT_METHOD_LOCKED', message: 'x' }));
    const user = userEvent.setup();
    view();
    await user.click(await screen.findByRole('radio', { name: /Crédito en tienda/ }));
    expect(await screen.findByTestId('payout-locked')).toHaveTextContent('Ya estamos haciendo tu transferencia; ya no se puede cambiar.');
    expect(screen.queryByTestId('payout-choice')).toBeNull();
    expect(screen.queryByTestId('cards-credit-line-a')).toBeNull();
  });
});

describe('§CREDITO-TIENDA · cannotChooseReason', () => {
  it('`locked`: el aviso sale sin esperar el 409 y no se ofrece cambiar', async () => {
    const base = detail({ status: 'aceptada' });
    vi.spyOn(api, 'getSellRequest').mockResolvedValue({
      ...base,
      storeCredit: { ...base.storeCredit!, canChoose: false, cannotChooseReason: 'locked' },
    });
    view();
    expect(await screen.findByTestId('payout-locked')).toHaveTextContent('Ya estamos haciendo tu transferencia; ya no se puede cambiar.');
    expect(screen.queryByRole('group', { name: '¿Cómo quieres tu pago?' })).toBeNull();
  });
});
