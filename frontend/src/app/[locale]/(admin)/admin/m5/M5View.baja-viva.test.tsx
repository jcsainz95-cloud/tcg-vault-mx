import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { mockAdminBuylistDTO as srv } from '@/lib/mock/fixtures';
import type { CardDTO, SellItemDTO } from '@/types/contract';

/**
 * §BUYLIST-ES §4.7 cierre B1 (front, punto 5): con baja viva el selector de versión SE MUESTRA, sin default; «Aprobar al pactado
 * (retira la baja)», «Bajar precio» y «Ajustar» envían siempre la versión elegida y quedan deshabilitados hasta tocar una opción.
 */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
beforeEach(() => vi.restoreAllMocks());

const card: CardDTO = {
  id: 'c1', externalId: 'c1', name: 'Alakazam', number: '4', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], setId: 'base1',
  setName: 'Base Set', setPtcgoCode: 'BS', imageSmallUrl: '', imageLargeUrl: '', availableFinishes: ['normal'],
};
const base: SellItemDTO = { id: 'it-1', card, productType: 'raw', finish: 'normal', quotedPriceCents: 10_000, itemStatus: 'recibida', offerDecision: 'buy' };
const viva: SellItemDTO = {
  ...base,
  itemStatus: 'ajustada',
  offeredPriceCents: 10_000,
  revision: { state: 'pending', proposedCents: 7_000, previousCents: 10_000, proposedAt: '2026-11-20T00:00:00Z', expiresAt: '2026-11-27T00:00:00Z' },
};

async function open(item: SellItemDTO) {
  vi.spyOn(api, 'getAdminBuylist').mockResolvedValue({
    data: [srv({ id: 'sr-1', userId: 'u1', seller: { id: 'u1', name: 'V', email: 'v@example.com' }, status: 'verificacion', quotedTotalCents: 10_000,
      createdAt: '2026-09-01T00:00:00.000Z', receivedAt: '2026-09-02T00:00:00.000Z', verifiedAt: '2026-09-03T00:00:00.000Z',
      approvedTotalCents: null, offerSentAt: '2026-09-01T10:00:00.000Z', items: [item] })],
    page: 1, pageSize: 25, total: 1,
  });
  renderWithProviders(<M5View />, 'es');
  fireEvent.click(await screen.findByRole('tab', { name: /^Verificando/ }));
  await screen.findByText('sr-1');
}

describe('M5 · baja viva exige confirmar la versión (B1)', () => {
  it('muestra el selector sin default y «Aprobar al pactado (retira la baja)» queda deshabilitado hasta tocar', async () => {
    const spy = vi.spyOn(api, 'decideBuylistItem').mockResolvedValue({} as never);
    await open(viva);
    const group = await screen.findByRole('group', { name: /Idioma recibido de/ });
    const [en, es] = Array.from(group.querySelectorAll('button'));
    expect(en).toHaveAttribute('aria-pressed', 'false');
    expect(es).toHaveAttribute('aria-pressed', 'false');
    const approve = screen.getByTestId('f2-approve-it-1');
    expect(approve).toBeDisabled();
    fireEvent.click(en); // «igual a lo declarado» también cuenta
    expect(screen.getByTestId('f2-approve-it-1')).not.toBeDisabled();
    fireEvent.click(screen.getByTestId('f2-approve-it-1'));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toMatchObject({ decision: 'approve', receivedLanguage: 'en' });
  });

  it('«Bajar precio» envía la versión elegida a revise-price y no se puede mandar sin elegirla', async () => {
    const spy = vi.spyOn(api, 'reviseBuylistItemPrice').mockResolvedValue({} as never);
    vi.spyOn(api, 'previewBuylistRevision').mockRejectedValue(new Error('x'));
    await open({ ...base, itemStatus: 'recibida' });
    fireEvent.click(screen.getByTestId('f2-reduce-it-1'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-it-1'), { target: { value: '70' } });
    expect(screen.getByTestId('f2-revise-send-it-1')).toBeDisabled();
    const group = screen.getByRole('group', { name: /Idioma recibido de/ });
    fireEvent.click(group.querySelector('button[data-lang="es"]')!);
    const send = screen.getByTestId('f2-revise-send-it-1');
    await waitFor(() => expect(send).not.toBeDisabled());
    fireEvent.click(send);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toMatchObject({ revisedPriceCents: 7000, receivedLanguage: 'es' });
  });

  it('409 VERSION_NOT_CONFIRMED en «Aprobar» con baja viva reabre el selector con el mensaje claro', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(new ApiClientError(409, { code: 'VERSION_NOT_CONFIRMED', message: 'x' }));
    await open(viva);
    const group = await screen.findByRole('group', { name: /Idioma recibido de/ });
    fireEvent.click(group.querySelector('button[data-lang="en"]')!);
    fireEvent.click(screen.getByTestId('f2-approve-it-1'));
    expect(await screen.findByText(/pide confirmar el idioma\/versión recibidos/)).toBeInTheDocument();
    await waitFor(() => expect(group.querySelector('button[data-lang="en"]')).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.getByTestId('f2-approve-it-1')).toBeDisabled();
  });

  it('«Ajustar» (línea sin oferta) queda deshabilitado hasta tocar el selector y manda la versión', async () => {
    const spy = vi.spyOn(api, 'decideBuylistItem').mockResolvedValue({} as never);
    await open({ ...base, offerDecision: null });
    const adjust = screen.getByRole('button', { name: 'Ajustar' });
    expect(adjust).toBeDisabled();
    const group = screen.getByRole('group', { name: /Idioma recibido de/ });
    fireEvent.click(group.querySelector('button[data-lang="es"]')!);
    fireEvent.click(screen.getByRole('button', { name: 'Ajustar' }));
    const dlg = await screen.findByRole('dialog');
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: '50' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Enviar ajuste' }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][1]).toMatchObject({ decision: 'adjust', approvedPriceCents: 5000, receivedLanguage: 'es' });
  });
});
