import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import * as persona from '@/lib/api/buylist-persona';
import { ApiClientError } from '@/lib/api-client';
import { formatMoneyCents } from '@/lib/format';
import { mockAdminBuylist, mockAdminBuylistDTO } from '@/lib/mock/fixtures';
import type { AdminBuylistDTO } from '@/types/contract';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import { InPersonControl, InPersonReceive, InPersonTag } from './BuylistInPerson';
import { BuylistCycleQueues } from './BuylistCycleQueues';
import { PayoutBar } from './BuylistFlowParts';
import { SellerInPersonNote } from '../../../(storefront)/buylist/requests/[id]/SellerInPersonNote';

/** §BUYLIST-PERSONA (front): marca del dueño, confirmación con el neto del servidor, errores claros, INE cotejada, vista del vendedor. */

const T = es.admin.m5.persona;
const base = mockAdminBuylistDTO(mockAdminBuylist[0]!);
const req = (over: Partial<AdminBuylistDTO> = {}): AdminBuylistDTO => ({ ...base, id: 'sr-9', status: 'aceptada', sellerShippedDeclaredAt: null, ...over });
const OFFER_NET = { grossCents: 2653000, shippingFeeCents: 18000, netCents: 2635000, expiresAt: '2026-12-01T18:00:00.000Z' };
const PAYOUT = { grossCents: 2653000, shippingFeeCents: 18000, netCents: 2635000, isFinal: true, clabeOnFile: true };

beforeEach(() => vi.restoreAllMocks());

describe('marca y confirmación', () => {
  it('marcar: el diálogo dice sin guía/sin descuento y muestra el bruto del servidor; confirmar llama PUT', async () => {
    const put = vi.spyOn(persona, 'markBuylistInPerson').mockResolvedValue(req({ deliveryMode: 'in_person' }));
    const onDone = vi.fn();
    renderWithProviders(<InPersonControl req={req({ payout: null, offerNet: OFFER_NET })} onDone={onDone} />, 'es');
    fireEvent.click(screen.getByTestId('in-person-toggle-sr-9'));
    const body = screen.getByTestId('in-person-confirm-body');
    expect(body).toHaveTextContent(formatMoneyCents(2653000, 'es'));
    expect(body).toHaveTextContent('sin guía');
    expect(screen.queryByTestId('in-person-guide-warning')).toBeNull();
    fireEvent.click(screen.getByTestId('in-person-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith('sr-9'));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith('Solicitud sr-9 marcada como entrega en persona.'));
  });

  it('con guía ya comprada, la confirmación avisa que se cancela', () => {
    renderWithProviders(<InPersonControl req={req({ shipmentTrackingNumber: 'TRK1', payout: null, offerNet: OFFER_NET })} />, 'es');
    fireEvent.click(screen.getByTestId('in-person-toggle-sr-9'));
    expect(screen.getByTestId('in-person-guide-warning')).toHaveTextContent('se cancelará');
  });

  it('quitar: botón y texto propios, llama DELETE', async () => {
    const del = vi.spyOn(persona, 'unmarkBuylistInPerson').mockResolvedValue(req());
    renderWithProviders(<InPersonControl req={req({ deliveryMode: 'in_person' })} />, 'es');
    expect(screen.getByTestId('in-person-toggle-sr-9')).toHaveTextContent(T.unmarkAction);
    fireEvent.click(screen.getByTestId('in-person-toggle-sr-9'));
    expect(screen.getByTestId('in-person-confirm-body')).toHaveTextContent('se descuenta el envío');
    fireEvent.click(screen.getByTestId('in-person-confirm'));
    await waitFor(() => expect(del).toHaveBeenCalledWith('sr-9'));
  });

  it.each([
    [403, 'OVER_OPERATOR_CAP', T.errors.OVER_OPERATOR_CAP],
    [409, 'PERSONA_ALREADY_SHIPPED', T.errors.PERSONA_ALREADY_SHIPPED],
    [409, 'PERSONA_LOCKED', T.errors.PERSONA_LOCKED],
  ])('%s %s ⇒ mensaje claro y nada se cierra mudo', async (status, code, text) => {
    vi.spyOn(persona, 'markBuylistInPerson').mockRejectedValue(new ApiClientError(status, { code, message: 'x' }));
    renderWithProviders(<InPersonControl req={req()} />, 'es');
    fireEvent.click(screen.getByTestId('in-person-toggle-sr-9'));
    fireEvent.click(screen.getByTestId('in-person-confirm'));
    expect(await within(await screen.findByRole('dialog')).findByRole('alert')).toHaveTextContent(text);
  });

  it('no se pinta en estados sin marca posible ni con «ya lo mandé»', () => {
    const { unmount } = renderWithProviders(<InPersonControl req={req({ status: 'recibida' })} />, 'es');
    expect(screen.queryByTestId('in-person-toggle-sr-9')).toBeNull();
    unmount();
    renderWithProviders(<InPersonControl req={req({ sellerShippedDeclaredAt: '2026-11-29T10:00:00Z' })} />, 'es');
    expect(screen.queryByTestId('in-person-toggle-sr-9')).toBeNull();
  });
});

describe('pending_authorization', () => {
  it('cotizada con oferta pending_authorization admite marcar y quitar; cotizada sin ella no', () => {
    const { unmount } = renderWithProviders(<InPersonControl req={req({ status: 'cotizada', offerState: 'pending_authorization' })} />, 'es');
    expect(screen.getByTestId('in-person-toggle-sr-9')).toBeInTheDocument();
    unmount();
    const u2 = renderWithProviders(<InPersonControl req={req({ status: 'cotizada', offerState: 'pending_authorization', deliveryMode: 'in_person' })} />, 'es');
    expect(screen.getByTestId('in-person-toggle-sr-9')).toBeInTheDocument();
    u2.unmount();
    renderWithProviders(<InPersonControl req={req({ status: 'cotizada', offerState: null })} />, 'es');
    expect(screen.queryByTestId('in-person-toggle-sr-9')).toBeNull();
  });
});

describe('marca visible, barra y recepción', () => {
  it('«En persona» se pinta solo con deliveryMode in_person (es y en)', () => {
    const { unmount } = renderWithProviders(<InPersonTag deliveryMode="in_person" />, 'en');
    expect(screen.getByTestId('in-person-tag')).toHaveTextContent(en.admin.m5.persona.tag);
    unmount();
    renderWithProviders(<InPersonTag deliveryMode="ship" />, 'es');
    expect(screen.queryByTestId('in-person-tag')).toBeNull();
  });

  it('la barra muestra Envío 0 y el neto del servidor, con la marca', () => {
    const p = { ...PAYOUT, shippingFeeCents: 0, netCents: 2653000 };
    renderWithProviders(<PayoutBar req={req({ deliveryMode: 'in_person', payout: p })} pendingDecisions={0} action={null} />, 'es');
    expect(screen.getByTestId('payout-shipping')).toHaveTextContent(formatMoneyCents(0, 'es'));
    expect(screen.getByTestId('payout-net')).toHaveTextContent(formatMoneyCents(2653000, 'es'));
    expect(screen.getByTestId('in-person-tag')).toBeTruthy();
  });

  it('recepción: sin «INE cotejada» el botón está apagado; con ella recibe', () => {
    const onReceive = vi.fn();
    const Wrap = ({ checked }: { checked: boolean }) => <InPersonReceive req={{ id: 'sr-9' }} checked={checked} onChecked={() => {}} loading={false} onReceive={onReceive} />;
    const { unmount } = renderWithProviders(<Wrap checked={false} />, 'es');
    expect(screen.getByRole('button', { name: es.admin.m5.receive })).toBeDisabled();
    unmount();
    renderWithProviders(<Wrap checked />, 'es');
    fireEvent.click(screen.getByRole('button', { name: es.admin.m5.receive }));
    expect(onReceive).toHaveBeenCalledTimes(1);
  });

  it('el 422 PERSONA_ID_CHECK_REQUIRED tiene copy es y en', () => {
    expect(T.errors.PERSONA_ID_CHECK_REQUIRED).toContain('INE cotejada');
    expect(en.admin.m5.persona.errors.PERSONA_ID_CHECK_REQUIRED).toContain('ID checked');
  });
});

describe('vendedor', () => {
  it('ve que no hay guía ni dirección, y el plazo del servidor', () => {
    renderWithProviders(<SellerInPersonNote data={{ personaDueAt: '2026-12-07T18:00:00Z' }} />, 'es');
    const note = screen.getByTestId('seller-in-person-note');
    expect(note).toHaveTextContent('No hay guía que imprimir');
    expect(note).toHaveTextContent('INE');
    expect(note.textContent).not.toMatch(/calle|colonia|dirección:/i);
    expect(note).toHaveTextContent('se cierra sola');
  });
});

describe('colas', () => {
  it('la cola de autorización marca «En persona» en la fila que el servidor marca', async () => {
    vi.spyOn(api, 'getPendingOfferAuthorizations').mockResolvedValue({
      data: [
        { sellRequestId: 'sr-a', seller: { id: 'u', name: 'Ash', email: 'a@x.mx' }, preparedBy: 'op', offerPreparedAt: '2026-08-29T15:00:00.000Z', offerGrossCents: 200000, operatorCapCents: 150000, excessCents: 50000, lineCount: 4, buyLineCount: 3, caducityAt: '2026-12-01T18:00:00.000Z', deliveryMode: 'in_person' },
        { sellRequestId: 'sr-b', seller: { id: 'v', name: 'Misty', email: 'm@x.mx' }, preparedBy: 'op', offerPreparedAt: '2026-08-29T15:00:00.000Z', offerGrossCents: 200000, operatorCapCents: 150000, excessCents: 50000, lineCount: 4, buyLineCount: 3, caducityAt: '2026-12-01T18:00:00.000Z' },
      ],
      page: 1, pageSize: 20, total: 2,
    } as never);
    renderWithProviders(<BuylistCycleQueues isSuperAdmin onOpenRequest={vi.fn()} />, 'es');
    await screen.findByText('Ash');
    expect(screen.getAllByTestId('in-person-tag')).toHaveLength(1);
  });
  it('la cola de guías por cancelar marca «En persona» leyendo deliveryMode de la fila', async () => {
    vi.spyOn(api, 'getPendingOfferAuthorizations').mockResolvedValue({ data: [], page: 1, pageSize: 20, total: 0 } as never);
    vi.spyOn(api, 'getPendingGuideCancellations').mockResolvedValue({
      data: [
        { sellRequestId: 'sr-g1', seller: { id: 'u', name: 'Brock', email: 'b@x.mx' }, deliveryMode: 'in_person' },
        { sellRequestId: 'sr-g2', seller: { id: 'v', name: 'Dawn', email: 'd@x.mx' }, deliveryMode: 'ship' },
      ],
      page: 1, pageSize: 20, total: 2,
    } as never);
    renderWithProviders(<BuylistCycleQueues isSuperAdmin onOpenRequest={vi.fn()} />, 'es');
    const tabs = await screen.findAllByRole('tab');
    fireEvent.click(tabs[2]!);
    await screen.findByText('Brock');
    expect(screen.getAllByTestId('in-person-tag')).toHaveLength(1);
  });
});
