import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { AdminShipmentDTO, ExternalTrackingDTO, ExternalTrackingState } from '@/types/contract';
import { mockExternalTrackingFor, mockExternalTrackingRows } from '@/lib/mock/external-tracking';
import { mockSettings } from '@/lib/mock/fixtures';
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
    'Seguimiento automático activo. El envío se actualiza solo con lo que reporte la paquetería.',
    'Automatic tracking is on. This shipment updates on its own as the carrier reports.',
  ],
  unsupported_carrier: [
    'No podemos seguir esta guía: no reconocemos la paquetería «Mensajería Demo». Revisa el nombre; si es correcto, actualiza el envío a mano con sus botones.',
    "We can't track this label: we don't recognize the carrier “Mensajería Demo”. Check the name; if it's right, update the shipment by hand with its buttons.",
  ],
  not_found: [
    'Skydropx no encuentra esta guía todavía. Revisa la paquetería y el número; seguimos intentando.',
    "Skydropx can't find this label yet. Check the carrier and number; we keep trying.",
  ],
  carrier_unavailable: [
    'Skydropx no puede seguir guías de Mensajería Demo en tu cuenta. Actualiza el envío a mano con sus botones.',
    "Skydropx can't track Mensajería Demo labels on your account. Update the shipment by hand with its buttons.",
  ],
  old_events: [
    'Este número tiene movimientos demasiado antiguos para este envío y no se aplicaron. Revisa el número; si es correcto, actualiza el envío a mano con sus botones.',
    "This number has scans too old for this shipment, so they weren't applied. Check the number; if it's right, update the shipment by hand with its buttons.",
  ],
  stopped: [
    'Dejamos de consultar esta guía (60 días sin entrega, o ya no reconocemos la paquetería). Revisa el nombre; si es correcto, actualiza el envío a mano con sus botones.',
    "We stopped checking this label (60 days without delivery, or we no longer recognize the carrier). Check the name; if it's right, update the shipment by hand with its buttons.",
  ],
  duplicate_number: [
    'Este número de guía también está en el envío ENV-000777. No aplicamos sus movimientos ni avisamos al cliente. Corrige el que esté mal; si van en la misma caja, actualízalos a mano.',
    "This tracking number is also on shipment ENV-000777. We aren't applying its scans or emailing the customer. Fix the wrong one; if they share a box, update them by hand.",
  ],
  off: [
    'Seguimiento automático apagado: Skydropx está desconectado.',
    'Automatic tracking is off: Skydropx is disconnected.',
  ],
};
const STATES = Object.keys(TEXT) as ExternalTrackingState[];
const NEEDS_ATTENTION: ExternalTrackingState[] = ['unsupported_carrier', 'not_found', 'carrier_unavailable', 'old_events', 'stopped', 'duplicate_number'];

const tracking = (state: ExternalTrackingState, over: Partial<ExternalTrackingDTO> = {}): ExternalTrackingDTO => ({
  state,
  lastStatus: null,
  lastStatusAt: null,
  checkedAt: null,
  duplicateFolio: state === 'duplicate_number' ? 'ENV-000777' : null,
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
    expect(block).not.toHaveTextContent('Seguimiento automático activo');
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

  it.each(['old_events', 'duplicate_number'] as const)('%s al guardar ⇒ `role=alert` con su texto', async (state) => {
    await save('DHL', tracking(state));
    expect(await screen.findByRole('alert')).toHaveTextContent(TEXT[state][0]);
  });

  it('tras guardar, el foco queda en el aviso y no cae a la página (RGF-Q6)', async () => {
    await save('DHL', tracking('duplicate_number'));
    const announce = await screen.findByTestId('capture-saved');
    await waitFor(() => expect(announce).toHaveFocus());
    expect(announce).toContainElement(screen.getByTestId('external-tracking-notice'));
  });

  it('sin seguimiento en la respuesta el foco también queda en «guía guardada»', async () => {
    await save('DHL', undefined);
    await waitFor(() => expect(screen.getByTestId('capture-saved')).toHaveFocus());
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

describe('«Capturar guía»: topes de largo (contrato §2)', () => {
  it('paquetería 60 y número de guía 64', async () => {
    onlyShipments([shipment({ id: 'shp-s', status: 'picking', carrier: null, trackingNumber: null, labelSource: null })]);
    vi.spyOn(api, 'getAdminShipment').mockResolvedValue(shipment({ id: 'shp-s', status: 'picking' }));
    renderWithProviders(<M4View initialTab="envios" />, 'es');
    fireEvent.click(within(await screen.findByTestId('shipment-row-shp-s')).getByRole('button', { name: 'Capturar guía' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByLabelText('Paquetería')).toHaveAttribute('maxlength', '60');
    expect(within(dialog).getByLabelText('Número de guía')).toHaveAttribute('maxlength', '64');
  });
});

describe('Mock: un envío de ejemplo por cada estado (opt-in)', () => {
  it('cubre los nueve estados', () => {
    window.localStorage.setItem('tcg.mock.externalTracking', '1');
    const states = mockExternalTrackingRows().map((r) => r.externalTracking?.state);
    window.localStorage.removeItem('tcg.mock.externalTracking');
    expect([...states].sort()).toEqual([...STATES].sort());
    expect(mockExternalTrackingRows()).toEqual([]);
  });

  it('guardar el número del ejemplo repetido responde `duplicate_number` con el folio', () => {
    mockSettings.shippingProvider = 'skydropx';
    expect(mockExternalTrackingFor('DHL', 'prueba repetida')).toMatchObject({ state: 'duplicate_number', duplicateFolio: 'ENV-000950' });
    expect(mockExternalTrackingFor('DHL', 'PRUEBA-1')).toMatchObject({ state: 'waiting', duplicateFolio: null });
    mockSettings.shippingProvider = 'off';
  });
});
