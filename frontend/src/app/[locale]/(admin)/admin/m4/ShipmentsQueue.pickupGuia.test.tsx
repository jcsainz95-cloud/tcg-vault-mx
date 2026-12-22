import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import type { AdminShipmentDTO } from '@/types/contract';
import { ShipmentsQueue } from './ShipmentsQueue';

/** §CONTACTO §3.3 (CT-10, CT-11): la salida de un «Recoger en persona» que ya quedó en `guia`. */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => vi.restoreAllMocks());

const row = (over: Partial<AdminShipmentDTO> = {}): AdminShipmentDTO =>
  ({
    id: 'shp-1',
    kind: 'guest_direct_ship',
    orderId: 'ord-1',
    orderNumber: 'TCG-000900',
    fulfillment: 'pickup_lak',
    status: 'guia',
    carrier: 'Estafeta',
    trackingNumber: 'MX123',
    labelSource: 'manual',
    preparedAt: '2026-12-20T10:00:00Z',
    requestedAt: '2026-12-20T09:00:00Z',
    addressSnapshot: { pickup: 'lak', recipientName: 'Persona Ficticia', phone: '5512345670' },
    guestEmail: 'recoge@example.com',
    customer: null,
    items: [{ inventoryItemId: 'inv-1' }],
    ...over,
  }) as unknown as AdminShipmentDTO;

async function show(over: Partial<AdminShipmentDTO> = {}, locale: 'es' | 'en' = 'es') {
  vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: [row(over)], page: 1, pageSize: 20, total: 1 });
  renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />, locale);
  return screen.findByTestId('shipment-row-shp-1');
}

const MANUAL = {
  es: 'Se recoge en persona: la guía anotada antes no se usa. Cuando lo entregues, pulsa «Entregado en persona».',
  en: "Picked up in person: the label recorded earlier isn't used. When you hand it over, press “Delivered in person”.",
};
const SKY = {
  es: 'Se recoge en persona. Anula la guía y después pulsa «Entregado en persona».',
  en: 'Picked up in person. Void the label, then press “Delivered in person”.',
};

describe('pickup en `guia`', () => {
  for (const locale of ['es', 'en'] as const) {
    const button = () => screen.queryByRole('button', { name: (locale === 'es' ? es : en).admin.m4.statusActions.inPerson.button });

    it.each(['manual', null] as const)(`${locale}: guía %s ⇒ botón «Entregado en persona» y aviso`, async (labelSource) => {
      const el = await show({ labelSource }, locale);
      expect(within(el).getByTestId('pickup-guia-note-shp-1')).toHaveTextContent(MANUAL[locale]);
      expect(button()).toBeEnabled();
    });

    it(`${locale}: con guía Skydropx ⇒ sin botón y «anula la guía»`, async () => {
      const el = await show({ labelSource: 'skydropx' }, locale);
      expect(within(el).getByTestId('pickup-guia-note-shp-1')).toHaveTextContent(SKY[locale]);
      expect(button()).toBeNull();
    });
  }

  it('el botón abre la confirmación de entrega en persona', async () => {
    await show();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Entregado en persona' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent(es.admin.m4.statusActions.inPerson.pickupLakBody);
  });

  it('un envío que NO se recoge, en `guia`: ni botón ni aviso', async () => {
    const el = await show({ fulfillment: 'ship' });
    expect(within(el).queryByTestId('pickup-guia-note-shp-1')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Entregado en persona' })).toBeNull();
  });

  it('con compra de guía en curso no se ofrece', async () => {
    await show({ labelSource: null, trackingNumber: null, labelPending: { state: 'in_flight', since: '2026-12-20T10:00:00Z', carrierLabel: null } as never });
    expect(screen.queryByRole('button', { name: 'Entregado en persona' })).toBeNull();
  });
});
