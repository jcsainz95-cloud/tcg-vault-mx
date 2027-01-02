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

/** NL-9 (regla 8): «fila vieja» = no rechazada ni `skip`, con `pickup.doneAt`. La mesa falla cerrada. */
const NO_TRANSFER = 'No transfieras: hay una carta que ya se devolvió al vendedor.';
const REMOVE = 'Quitar de la cuenta';
const PAY = es.admin.m5.paySpei;
const oldRow: SellItemDTO = { ...delivered, itemStatus: 'aprobada', rejectionCode: null, receivedVersionSet: true };
const fine: SellItemDTO = { ...oldRow, id: 'it-2', pickup: null };
const payout = { grossCents: 80_000, shippingFeeCents: 18_000, netCents: 62_000, isFinal: true, clabeOnFile: true };
type Status = 'recibida' | 'verificacion' | 'aprobada';
const request = (items: SellItemDTO[], status: Status) => ({
  ...srv({ id: 'sr-1', userId: 'u1', seller: { id: 'u1', name: 'V', email: 'v@example.com' }, status, quotedTotalCents: 80_000,
    createdAt: '2026-09-01T00:00:00.000Z', receivedAt: '2026-09-02T00:00:00.000Z', verifiedAt: status === 'recibida' ? null : '2026-09-03T00:00:00.000Z',
    approvedTotalCents: null, offerSentAt: '2026-09-01T10:00:00.000Z', items }),
  payout: status === 'recibida' ? null : payout,
  isPayable: status !== 'recibida',
});
const page = (items: SellItemDTO[], status: Status) => ({ data: [request(items, status)], page: 1, pageSize: 25, total: 1 });
async function openRequest(items: SellItemDTO[], status: Status = 'verificacion') {
  const list = vi.spyOn(api, 'getAdminBuylist').mockResolvedValue(page(items, status));
  renderWithProviders(<M5View />, 'es');
  const tab = status === 'recibida' ? /^Verificando/ : /^Por pagar/;
  fireEvent.click(await screen.findByRole('tab', { name: tab }));
  await screen.findByTestId('m5-request-sr-1');
  return list;
}
const card$ = () => screen.getByTestId('m5-request-sr-1');

describe('M5 · §NO-LLEGO-APROBADA NL-9', () => {
  it.each(['verificacion', 'aprobada'] as const)('con fila vieja (%s): ni «Se deposita» ni botón de pagar; sí el aviso', async (status) => {
    await openRequest([oldRow, fine], status);
    expect(screen.getByTestId('m5-no-transfer-sr-1').textContent).toBe(NO_TRANSFER);
    expect(screen.queryByTestId('payout-bar-sr-1')).toBeNull();
    expect(screen.queryByTestId('payout-net')).toBeNull();
    expect(within(card$()).queryByRole('button', { name: PAY })).toBeNull();
  });

  it('con fila vieja y sin `payout`: tampoco el botón suelto de pagar', async () => {
    vi.spyOn(api, 'getAdminBuylist').mockResolvedValue({ data: [{ ...request([oldRow], 'aprobada'), payout: null }], page: 1, pageSize: 25, total: 1 });
    renderWithProviders(<M5View />, 'es');
    fireEvent.click(await screen.findByRole('tab', { name: /^Por pagar/ }));
    await screen.findByTestId('m5-no-transfer-sr-1');
    expect(within(card$()).queryByRole('button', { name: PAY })).toBeNull();
  });

  it.each([
    ['sin fila vieja', [fine]],
    ['rechazada ya entregada', [delivered, fine]],
    ['`skip` entregada', [{ ...oldRow, offerDecision: 'skip' as const }, fine]],
  ])('%s: la cifra y el botón de pagar salen como siempre', async (_name, items) => {
    await openRequest(items);
    expect(screen.getByTestId('payout-net')).toBeInTheDocument();
    expect(within(card$()).getByRole('button', { name: PAY })).toBeEnabled();
    expect(screen.queryByText(NO_TRANSFER)).toBeNull();
    expect(screen.queryByRole('button', { name: REMOVE })).toBeNull();
  });

  it.each(['recibida', 'verificacion', 'aprobada'] as const)('«Quitar de la cuenta» (%s): la decisión exacta, recarga y aviso de éxito', async (status) => {
    const decide = vi.spyOn(api, 'decideBuylistItem').mockResolvedValue({} as never);
    const list = await openRequest([oldRow, fine], status);
    const row = screen.getByTestId('m5-item-it-1');
    expect(within(row).getByTestId('f2-pickup-state-it-1').textContent).toMatch(/^Entregada el /);
    expect(within(row).queryByTestId('f2-approve-it-1')).toBeNull();
    const spy = invalidated();
    const before = list.mock.calls.length;
    fireEvent.click(within(row).getByRole('button', { name: REMOVE }));
    const notice = await screen.findByText('Alakazam: quitada de la cuenta.');
    expect(notice.closest('[role="status"]')).not.toBeNull();
    expect(decide).toHaveBeenCalledTimes(1);
    expect(decide).toHaveBeenCalledWith('it-1', { decision: 'reject', reasonCode: 'other', reason: 'Carta ya devuelta al vendedor' });
    expect(keys(spy)).toContain('admin-buylist');
    expect(keys(spy)).toContain('admin-buylist-rejected');
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThan(before));
  });

  it('las otras cifras de depósito de la ficha (baja pendiente y vista previa de bajar precio) tampoco salen', async () => {
    const pending: SellItemDTO = { ...fine, id: 'it-3', itemStatus: 'ajustada',
      revision: { state: 'pending', proposedCents: 7_000, previousCents: 10_000, netIfAcceptedCents: 59_000, proposedAt: '2026-11-20T00:00:00Z', expiresAt: '2030-11-27T00:00:00Z' } };
    const free: SellItemDTO = { ...fine, itemStatus: 'recibida', offeredPriceCents: 10_000 };
    const preview = vi.spyOn(api, 'previewBuylistRevision').mockResolvedValue({ revisedPriceCents: 7_000, payout } as never);
    await openRequest([oldRow, pending, free]);
    expect(screen.queryByTestId('f2-net-if-it-3')).toBeNull();
    fireEvent.click(screen.getByTestId('f2-reduce-it-2'));
    fireEvent.change(await screen.findByTestId('f2-revise-amount-it-2'), { target: { value: '70' } });
    await waitFor(() => expect(preview).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('f2-revise-net-it-2').textContent).toContain(NO_TRANSFER));
    expect(screen.queryByTestId('f2-revise-net-value-it-2')).toBeNull();
  });

  it('pago abierto: `pay-spei` responde 409 PICKUP_ALREADY_DONE ⇒ aviso, recarga y sin cifra ni botón de confirmar', async () => {
    vi.spyOn(api, 'revealBuylistClabe').mockResolvedValue({ clabe: '012345678901234567', holderName: 'V' } as never);
    vi.spyOn(api, 'paySpeiBuylist').mockRejectedValue(serverError(409, 'PICKUP_ALREADY_DONE'));
    const list = await openRequest([fine]);
    fireEvent.click(within(card$()).getByRole('button', { name: PAY }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'ref-1' } });
    await waitFor(() => expect(within(dialog).getByRole('button', { name: /620/ })).toBeEnabled());
    list.mockResolvedValue(page([oldRow, fine], 'verificacion'));
    fireEvent.click(within(dialog).getByRole('button', { name: /620/ }));
    await waitFor(() => expect(within(screen.getByRole('dialog')).queryByTestId('spei-net')).toBeNull());
    expect(within(screen.getByRole('dialog')).getByText(NO_TRANSFER)).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: /620/ })).toBeNull();
    expect(screen.queryByText('srv')).toBeNull();
  });
});

/** NL-9, resto de la regla 8: la fila vieja no ofrece «Convertir a inventario» y su solicitud no se anuncia «lista para pagar». */
describe('M5 · §NO-LLEGO-APROBADA NL-9 · convertir y aviso «lista para pagar»', () => {
  const CONVERT = es.admin.m5.convert;

  it('fila vieja sin «Convertir a inventario»; la aprobada sin entregar de al lado sí lo conserva', async () => {
    await openRequest([oldRow, fine]);
    expect(within(screen.getByTestId('m5-item-it-1')).queryByRole('button', { name: CONVERT })).toBeNull();
    expect(within(screen.getByTestId('m5-item-it-2')).getByRole('button', { name: CONVERT })).toBeInTheDocument();
  });

  /** La solicitud está en «Verificando»; al aprobar la última carta el servidor la devuelve pagable. */
  async function becomesPayable(extra: SellItemDTO[]) {
    const undecided: SellItemDTO = { ...fine, itemStatus: 'recibida', offeredPriceCents: 10_000 };
    const list = vi.spyOn(api, 'getAdminBuylist').mockResolvedValue({ ...page([undecided, ...extra], 'verificacion'),
      data: [{ ...request([undecided, ...extra], 'verificacion'), isPayable: false }] });
    vi.spyOn(api, 'decideBuylistItem').mockImplementation(async () => {
      list.mockResolvedValue(page([fine, ...extra], 'verificacion'));
      return {} as never;
    });
    renderWithProviders(<M5View />, 'es');
    fireEvent.click(await screen.findByRole('tab', { name: /^Verificando/ }));
    fireEvent.click(await screen.findByTestId('f2-approve-it-2'));
    await waitFor(() => expect(screen.queryByTestId('m5-request-sr-1')).toBeNull()); // ya pasó a «Por pagar»
  }

  it('con fila vieja no sale el aviso «lista para pagar»', async () => {
    await becomesPayable([oldRow]);
    expect(screen.queryByTestId('m5-ready-notice')).toBeNull();
    expect(screen.queryByText(/ya está lista para pagar/)).toBeNull();
  });

  it('sin fila vieja el aviso sale como siempre', async () => {
    await becomesPayable([]);
    expect(await screen.findByTestId('m5-ready-notice')).toHaveTextContent('La solicitud sr-1 ya está lista para pagar.');
  });
});

describe('§CREDITO-TIENDA SC-1 · «Revelar CLABE» en la ficha', () => {
  it('si el vendedor aún puede elegir crédito, primero avisa; solo al confirmar se pide la CLABE', async () => {
    const storeCredit = { bonusPct: 10, grossCents: 77_000, shippingFeeCents: 18_000, netCents: 59_000, cashNetCents: 52_000, canChoose: true, lines: [] };
    const reveal = vi.spyOn(api, 'revealBuylistClabe').mockResolvedValue({ clabe: '012345678901234567', holderName: 'V' } as never);
    const row = { ...request([fine], 'verificacion'), payoutMethod: 'spei' as const, storeCredit };
    vi.spyOn(api, 'getAdminBuylist').mockResolvedValue({ data: [row], page: 1, pageSize: 25, total: 1 });
    renderWithProviders(<M5View />, 'es');
    fireEvent.click(await screen.findByRole('tab', { name: /^Por pagar/ }));
    await screen.findByTestId('m5-request-sr-1');
    fireEvent.click(within(card$()).getByRole('button', { name: es.admin.m5.revealClabe }));
    const dialog = await screen.findByRole('dialog', { name: es.storeCredit.admin.reveal.title });
    expect(reveal).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByTestId('reveal-warn-confirm'));
    expect(await screen.findByText('012345678901234567')).toBeInTheDocument();
    expect(reveal).toHaveBeenCalledWith('sr-1');
  });
});
