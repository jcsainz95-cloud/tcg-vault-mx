import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import * as flujo from '@/lib/api';
import { mockAdminBuylistDTO as srv } from '@/lib/mock/fixtures';
import type { CardDTO, SellItemDTO } from '@/types/contract';

/**
 * §NO-LLEGO-APROBADA, regla 5 y NL-7: una carta ya devuelta al vendedor (`pickup.doneAt`) no pinta selector de versión ni
 * botones de decisión; una rechazada sin entregar sí.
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
const rejected: SellItemDTO = {
  id: 'it-1', card, productType: 'raw', finish: 'normal', quotedPriceCents: 10_000, itemStatus: 'rechazada', offerDecision: 'buy',
  rejectionCode: 'other',
  pickup: { method: 'in_person', chosenAt: '2026-09-05T00:00:00Z', doneAt: null, returnDeadlineAt: '2026-09-11T00:00:00Z', abandonDeadlineAt: '2026-10-04T00:00:00Z' },
};
const delivered: SellItemDTO = { ...rejected, pickup: { ...rejected.pickup!, doneAt: '2026-09-06T18:00:00Z' } };

async function open(item: SellItemDTO, locale: 'es' | 'en' = 'es') {
  const list = vi.spyOn(api, 'getAdminBuylist').mockResolvedValue({
    data: [srv({ id: 'sr-1', userId: 'u1', seller: { id: 'u1', name: 'V', email: 'v@example.com' }, status: 'verificacion', quotedTotalCents: 10_000,
      createdAt: '2026-09-01T00:00:00.000Z', receivedAt: '2026-09-02T00:00:00.000Z', verifiedAt: '2026-09-03T00:00:00.000Z',
      approvedTotalCents: null, offerSentAt: '2026-09-01T10:00:00.000Z', items: [item] })],
    page: 1, pageSize: 25, total: 1,
  });
  renderWithProviders(<M5View />, locale);
  fireEvent.click(await screen.findByRole('tab', { name: locale === 'es' ? /^Verificando/ : /^Verifying/ }));
  await screen.findByTestId('m5-item-it-1');
  return list;
}

describe('M5 · §NO-LLEGO-APROBADA NL-7', () => {
  it('fila ya entregada: dice «Entregada el …» y no pinta selector ni botones de decisión', async () => {
    await open(delivered);
    expect(screen.getByTestId('f2-pickup-state-it-1').textContent).toMatch(/^Entregada el /);
    expect(screen.queryByRole('group', { name: /Idioma recibido de/ })).toBeNull();
    for (const action of ['approve', 'reduce', 'reject', 'notreceived']) {
      expect(screen.queryByTestId(`f2-${action}-it-1`)).toBeNull();
    }
    expect(screen.queryByRole('button', { name: 'Ajustar' })).toBeNull();
  });

  it('rechazada sin entregar: conserva el selector y los botones de decisión', async () => {
    await open(rejected);
    expect(screen.getByRole('group', { name: /Idioma recibido de/ })).toBeInTheDocument();
    for (const action of ['approve', 'reject', 'notreceived']) {
      expect(screen.getByTestId(`f2-${action}-it-1`)).toBeInTheDocument();
    }
  });

  it('rechazada «No llegó» (sin recogida): conserva el selector y «Aprobar al pactado»', async () => {
    await open({ ...rejected, rejectionCode: 'not_received', pickup: null });
    expect(screen.getByRole('group', { name: /Idioma recibido de/ })).toBeInTheDocument();
    expect(screen.getByTestId('f2-approve-it-1')).toBeInTheDocument();
  });
});

/** NL-8 (regla 7): textos EXACTOS del contrato; cada respuesta pinta el suyo y recarga las dos consultas. */
const ALREADY = 'Esta carta ya se le devolvió al vendedor; no se aprueba ni se ajusta. No se guardó nada.';
const CHANGED = 'No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.';
const serverError = (status: number, code: string) => new ApiClientError(status, { code, message: 'srv' });
/** Sin aprobar, con la versión ya confirmada y sin oferta: pinta «Aprobar al pactado» y «Ajustar» habilitados. */
const open_: SellItemDTO = { ...rejected, itemStatus: 'recibida', offerDecision: null, pickup: null, receivedVersionSet: true };
const invalidated = () => vi.spyOn(QueryClient.prototype, 'invalidateQueries');
type Spy = ReturnType<typeof invalidated>;
const keys = (spy: Spy) => spy.mock.calls.map((c) => (c[0]?.queryKey as string[] | undefined)?.[0]);
async function expectNotice(text: string, spy: Spy) {
  const notice = await screen.findByText(text);
  expect(notice.closest('[role="status"]')).not.toBeNull();
  expect(screen.queryByText('srv')).toBeNull();
  expect(keys(spy)).toContain('admin-buylist');
  expect(keys(spy)).toContain('admin-buylist-rejected');
}

describe('M5 · §NO-LLEGO-APROBADA NL-8', () => {
  it.each([
    ['es', ALREADY],
    ['en', 'This card was already returned to the seller; it cannot be approved or adjusted. Nothing was saved.'],
  ] as const)('aprobar ⇒ 409 PICKUP_ALREADY_DONE (%s): aviso y recarga', async (locale, text) => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(serverError(409, 'PICKUP_ALREADY_DONE'));
    const list = await open(open_, locale);
    const spy = invalidated();
    const before = list.mock.calls.length;
    fireEvent.click(screen.getByTestId('f2-approve-it-1'));
    await expectNotice(text, spy);
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
  });

  it('ajustar ⇒ 409 PICKUP_ALREADY_DONE: cierra el modal, avisa y recarga', async () => {
    vi.spyOn(api, 'decideBuylistItem').mockRejectedValue(serverError(409, 'PICKUP_ALREADY_DONE'));
    await open(open_);
    const spy = invalidated();
    fireEvent.click(screen.getByRole('button', { name: es.admin.m5.adjust }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText(es.admin.m5.adjustPriceLabel), { target: { value: '80' } });
    fireEvent.click(within(dialog).getByRole('button', { name: es.admin.m5.adjustConfirm }));
    await expectNotice(ALREADY, spy);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  const pickupErrors = [
    [409, 'CONFLICT'],
    [422, 'VALIDATION_ERROR'],
  ] as const;

  it.each(pickupErrors)('«Entregada» en la solicitud ⇒ %i %s: aviso y recarga', async (status, code) => {
    vi.spyOn(flujo, 'markBuylistPickupDone').mockRejectedValue(serverError(status, code));
    await open(rejected);
    const spy = invalidated();
    fireEvent.click(screen.getByTestId('f2-pickup-done-it-1'));
    await expectNotice(CHANGED, spy);
  });

  it.each(pickupErrors)('«Entregada» en «Piezas rechazadas» ⇒ %i %s: aviso visible y recarga', async (status, code) => {
    vi.spyOn(flujo, 'markBuylistPickupDone').mockRejectedValue(serverError(status, code));
    const rows = vi.spyOn(api, 'getAdminRejectedBuylistItems').mockResolvedValue({
      data: [{ id: 'it-1', sellRequestId: 'sr-1', seller: { id: 'u1', name: 'V', email: 'v@example.com' }, card, productType: 'raw',
        finish: 'normal', quotedPriceCents: 10_000, reason: 'x', rejectedAt: '2026-09-04T00:00:00Z', pickup: rejected.pickup,
        returnDeadlineAt: '2026-09-11T00:00:00Z', abandonDeadlineAt: '2026-10-04T00:00:00Z' }],
      page: 1, pageSize: 20, total: 1,
    });
    await open(rejected);
    fireEvent.click(screen.getByRole('tab', { name: es.admin.m5.tabs.piezas_rechazadas }));
    const button = await screen.findByTestId('f2-pickup-done-it-1');
    const spy = invalidated();
    const before = rows.mock.calls.length;
    fireEvent.click(button);
    await expectNotice(CHANGED, spy);
    await waitFor(() => expect(rows.mock.calls.length).toBeGreaterThan(before));
  });

  it('el texto en inglés de «changed» existe y no es el español', () => {
    expect(en.admin.m5.flow.f2.pickup.changed).toBe(
      'It was not marked as delivered because the card changed. Do not hand it back yet: check its status.',
    );
  });
});
