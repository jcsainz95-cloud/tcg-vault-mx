import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { AdminShipmentDTO, ExternalTrackingDTO, ExternalTrackingState } from '@/types/contract';
import { mockExternalTrackingRows } from '@/lib/mock/external-tracking';
import { M4View } from './M4View';

/** §RASTREO-GUIAS-FUERA (`API_CONTRACT_RASTREO_GUIAS_FUERA.md` §7-§8): textos LITERALES del panel. */

vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children }: { href: unknown; children: React.ReactNode }) => <a href={String(href)}>{children}</a>,
}));

beforeEach(() => vi.restoreAllMocks());

const TEXT: Record<ExternalTrackingState, [string, string]> = {
  waiting: [
    'Seguimiento automático: esperando el primer movimiento de la paquetería.',
    "Automatic tracking: waiting for the carrier's first scan.",
  ],
  following: [
    'Seguimiento automático activo. Pasará solo a «enviado» y «entregado».',
    'Automatic tracking is on. It will move to “shipped” and “delivered” on its own.',
  ],
  unsupported_carrier: [
    'No podemos seguir esta guía: no reconocemos la paquetería «Mensajería Demo». Revisa el nombre; si es correcto, márcala como entregada a mano cuando llegue.',
    "We can't track this label: we don't recognize the carrier “Mensajería Demo”. Check the name; if it's right, mark it as delivered by hand when it arrives.",
  ],
  not_found: [
    'Skydropx no encuentra esta guía todavía. Revisa la paquetería y el número; seguimos intentando.',
    "Skydropx can't find this label yet. Check the carrier and number; we keep trying.",
  ],
  carrier_unavailable: [
    'Skydropx no puede seguir guías de Mensajería Demo en tu cuenta. Márcala como entregada a mano cuando llegue.',
    "Skydropx can't track Mensajería Demo labels on your account. Mark it as delivered by hand when it arrives.",
  ],
  old_events: [
    'Los movimientos de este número son anteriores a este envío y no se aplicaron. Revisa el número de guía.',
    "This number's scans are older than this shipment, so they weren't applied. Check the tracking number.",
  ],
  stopped: [
    'Dejamos de consultar esta guía tras 60 días sin entrega. Si ya llegó, márcala como entregada a mano.',
    'We stopped checking this label after 60 days without delivery. If it arrived, mark it as delivered by hand.',
  ],
  off: [
    'Seguimiento automático apagado: Skydropx está desconectado.',
    'Automatic tracking is off: Skydropx is disconnected.',
  ],
};
const STATES = Object.keys(TEXT) as ExternalTrackingState[];
const NEEDS_ATTENTION: ExternalTrackingState[] = ['unsupported_carrier', 'not_found', 'carrier_unavailable', 'old_events', 'stopped'];

const tracking = (state: ExternalTrackingState, over: Partial<ExternalTrackingDTO> = {}): ExternalTrackingDTO => ({
  state,
  lastStatus: null,
  lastStatusAt: null,
  checkedAt: null,
  ...over,
});

const shipment = (over: Partial<AdminShipmentDTO>): AdminShipmentDTO =>
  ({
    id: 'shp-x',
    userId: 'u-42',
    status: 'guia',
    labelSource: 'manual',
    carrier: 'Mensajería Demo',
    trackingNumber: 'PRUEBA-1',
    requestedAt: '2026-09-10T09:30:00Z',
    items: [{ inventoryItemId: 'inv-1' }],
    ...over,
  }) as AdminShipmentDTO;

function onlyShipments(rows: AdminShipmentDTO[]) {
  vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: rows, page: 1, pageSize: 20, total: rows.length });
  vi.spyOn(api, 'getAdminPreparationQueue').mockResolvedValue([]);
}

describe('Tarjeta del envío: línea de seguimiento por estado', () => {
  for (const [i, locale] of (['es', 'en'] as const).entries()) {
    it.each(STATES)(`%s (${locale}) pinta su texto literal y conserva el botón de entrega a mano`, async (state) => {
      onlyShipments([shipment({ status: 'enviado', externalTracking: tracking(state) })]);
      renderWithProviders(<M4View initialTab="envios" />, locale);
      const block = await screen.findByTestId('external-tracking-shp-x');
      expect(block).toHaveTextContent(TEXT[state][i]);
      expect(block).toHaveAttribute('data-attention', String(NEEDS_ATTENTION.includes(state)));
      expect(block).not.toHaveTextContent(/Último movimiento|Last scan/);
      const row = screen.getByTestId('shipment-row-shp-x');
      expect(within(row).getByRole('button', { name: locale === 'es' ? 'Marcar entregado' : 'Mark delivered' })).toBeEnabled();
    });
  }

  it('con `lastStatus` agrega «Último movimiento» con la etiqueta de la paquetería', async () => {
    onlyShipments([
      shipment({ externalTracking: tracking('following', { lastStatus: 'in_transit', lastStatusAt: '2026-09-11T18:00:00Z' }) }),
    ]);
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    expect(await screen.findByTestId('external-tracking-shp-x')).toHaveTextContent(/Último movimiento: En tránsito · .*2026/);
  });

  it('en un envío cerrado no promete seguir: solo queda el último movimiento', async () => {
    onlyShipments([
      shipment({ status: 'entregado', externalTracking: tracking('following', { lastStatus: 'delivered', lastStatusAt: '2026-09-11T18:00:00Z' }) }),
    ]);
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    const block = await screen.findByTestId('external-tracking-shp-x');
    expect(block).toHaveTextContent(/Último movimiento: Entregado/);
    expect(block).not.toHaveTextContent('Pasará solo');
  });

  it('`null` o ausente (servidor anterior) ⇒ no pinta nada', async () => {
    onlyShipments([shipment({ externalTracking: null }), shipment({ id: 'shp-old' })]);
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    await screen.findByTestId('shipment-row-shp-old');
    expect(screen.queryByTestId(/external-tracking-/)).not.toBeInTheDocument();
  });

  it('guía a mano con aviso de la paquetería ⇒ lo muestra (es la razón del filtro de alertas)', async () => {
    onlyShipments([
      shipment({
        externalTracking: tracking('following', { lastStatus: 'in_return', lastStatusAt: '2026-09-12T18:00:00Z' }),
        carrierAlert: { status: 'in_return', detail: null, at: '2026-09-12T18:00:00Z' },
      }),
    ]);
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    const row = await screen.findByTestId('shipment-row-shp-x');
    expect(row).toHaveTextContent(/Aviso de la paquetería: En devolución/);
  });
});

describe('Aviso al guardar una guía a mano (respuesta de POST …/tracking)', () => {
  async function save(carrier: string, externalTracking: ExternalTrackingDTO | null | undefined) {
    onlyShipments([shipment({ id: 'shp-s', status: 'picking', carrier: null, trackingNumber: null, labelSource: null })]);
    vi.spyOn(api, 'getAdminShipment').mockResolvedValue(shipment({ id: 'shp-s', status: 'picking' }));
    const post = vi
      .spyOn(api, 'saveShipmentTracking')
      .mockResolvedValue({ id: 'shp-s', status: 'guia', carrier, trackingNumber: 'PRUEBA-9', createdAt: '', items: [], externalTracking });
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    const row = await screen.findByTestId('shipment-row-shp-s');
    fireEvent.click(within(row).getByRole('button', { name: 'Capturar guía' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(await within(dialog).findByLabelText('Paquetería'), { target: { value: carrier } });
    fireEvent.change(within(dialog).getByLabelText('Número de guía'), { target: { value: 'PRUEBA-9' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar guía' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }

  it('paquetería no reconocida ⇒ `role=alert` con el nombre que se escribió', async () => {
    await save('Mensajería Demo', tracking('unsupported_carrier'));
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT.unsupported_carrier[0]);
  });

  it('si hay que revisar, el aviso se trae a la vista (se guarda desde una tarjeta de abajo)', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await save('Mensajería Demo', tracking('unsupported_carrier'));
    const notice = await screen.findByTestId('external-tracking-notice');
    await waitFor(() => expect(scroll.mock.contexts).toContain(notice));
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  it('paquetería reconocida ⇒ aviso tranquilo (`role=status`), sin alerta', async () => {
    await save('DHL', tracking('waiting'));
    const notice = await screen.findByTestId('external-tracking-notice');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice).toHaveTextContent(TEXT.waiting[0]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('respuesta sin el campo ⇒ solo «guía guardada», sin aviso de seguimiento', async () => {
    await save('DHL', undefined);
    expect(screen.queryByTestId('external-tracking-notice')).not.toBeInTheDocument();
  });
});

describe('Mock: un envío de ejemplo por cada estado (opt-in)', () => {
  it('cubre los ocho estados', () => {
    window.localStorage.setItem('tcg.mock.externalTracking', '1');
    const states = mockExternalTrackingRows().map((r) => r.externalTracking?.state);
    window.localStorage.removeItem('tcg.mock.externalTracking');
    expect([...states].sort()).toEqual([...STATES].sort());
    expect(mockExternalTrackingRows()).toEqual([]);
  });
});
