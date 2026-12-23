import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import type { AdminShipmentDTO, ShipPreparationOrderDTO } from '@/types/contract';
import { PreparationQueue } from './PreparationQueue';
import { PrintSheetView } from './print/PrintSheetView';
import { ShipmentsQueue } from './ShipmentsQueue';

/** §CONTACTO §3.3/§3.4 (CT-5, CT-7): el back-office de un pedido de invitado para recoger en persona. */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => vi.restoreAllMocks());

const counts = { total: 0, pending: 0, picked: 0, missing: 0, blocked: 0 };

function order(withData: boolean, over: Partial<ShipPreparationOrderDTO> = {}): ShipPreparationOrderDTO {
  return {
    destination: 'ship',
    shipmentId: 'shp-1',
    kind: 'guest_direct_ship',
    orderId: 'ord-1',
    orderNumber: 'TCG-000900',
    fulfillment: 'pickup_lak',
    requestedAt: '2026-12-20T10:00:00Z',
    customer: { userId: null, email: 'recoge@example.com', lastName: withData ? 'Ficticia' : null, fullName: withData ? 'Persona Ficticia' : null },
    preparation: { status: 'prepared', preparedAt: '2026-12-21T10:00:00Z', preparedBy: { userId: 'u-op1', name: 'Operador' }, openReplacements: 0, ...counts },
    shipTo: {
      recipientName: withData ? 'Persona Ficticia' : null,
      line1: '', line2: null, neighborhood: null, city: '', state: '', postalCode: '', country: '',
      phone: withData ? '5512345670' : '',
    },
    items: [],
    ...over,
  };
}

async function card(o: ShipPreparationOrderDTO, locale: 'es' | 'en' = 'es') {
  vi.spyOn(api, 'getAdminPreparationQueue').mockResolvedValue([o]);
  renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, locale);
  return screen.findByTestId('prep-order-shp-1');
}

describe('tarjeta de armado · recoger en persona', () => {
  it('CT-5: nombre, celular y WhatsApp; sin «Capturar guía», sin dirección ni «Para enviar»', async () => {
    const el = await card(order(true));
    expect(within(el).getByTestId('prep-pickup-shp-1')).toHaveTextContent('Recoge en persona');
    expect(within(el).getByTestId('prep-pickup-shp-1')).toHaveTextContent('5512345670');
    expect(within(el).getByTestId('prep-customer-shp-1')).toHaveTextContent('Persona Ficticia');
    expect(within(el).getByTestId('prep-whatsapp-shp-1')).toHaveAttribute('href', expect.stringMatching(/^https:\/\/wa\.me\/525512345670\?text=/));
    expect(el).not.toHaveTextContent(es.admin.m4.prep.nameMissing.tag);
    expect(el).not.toHaveTextContent(es.admin.m4.prep.addressToggle);
    expect(el).not.toHaveTextContent(es.admin.m4.prep.destination.ship);
    expect(within(el).queryByTestId('prep-address-shp-1')).toBeNull();
    expect(within(el).queryByRole('button', { name: es.admin.m4.prep.ship.guide.cta })).toBeNull();
    expect(within(el).getByTestId('ship-in-person-shp-1')).toBeEnabled();
    expect(el).toHaveTextContent('Paso 2 de 2 · Empaca y entrégalo en persona');
    expect(el).not.toHaveTextContent(es.admin.m4.prep.ship.step.pack);
  });

  it.each([
    ['es', 'Pedido hecho antes de pedir nombre y celular. El cliente agenda su cita por WhatsApp; si no ha escrito, escríbele a su correo.'],
    ['en', "Order placed before we asked for name and mobile. The customer books by WhatsApp; if they haven't written, email them."],
  ] as const)('CT-7 (%s): pedido viejo sin datos ⇒ texto veraz con correo, sin «hueco del registro»; se puede entregar', async (locale, text) => {
    const el = await card(order(false), locale);
    const note = within(el).getByTestId('prep-pickup-nodata-shp-1');
    expect(note).toHaveTextContent(text);
    expect(within(note).getByRole('link', { name: 'recoge@example.com' })).toHaveAttribute(
      'href',
      `mailto:recoge@example.com?subject=${encodeURIComponent('Tu pedido TCG-000900 en TCG HUNT')}`,
    );
    const messages = locale === 'es' ? es : en;
    expect(el).not.toHaveTextContent(messages.admin.m4.prep.nameMissing.tag);
    expect(el).toHaveTextContent(messages.admin.m4.whatsappNone);
    expect(within(el).getByTestId('ship-in-person-shp-1')).toBeEnabled();
  });

  it('un envío a domicilio conserva su dirección y «Capturar guía»', async () => {
    const el = await card(order(true, { fulfillment: 'ship' }));
    expect(within(el).getByTestId('prep-address-shp-1')).toBeInTheDocument();
    expect(within(el).queryByTestId('prep-pickup-shp-1')).toBeNull();
    expect(within(el).getByRole('button', { name: es.admin.m4.prep.ship.guide.cta })).toBeInTheDocument();
  });
});

describe('hoja de impresión · recoger en persona', () => {
  it.each([true, false])('con datos=%s: nombre y «Recoge en persona», sin dirección, teléfono ni correo', async (withData) => {
    vi.spyOn(api, 'getAdminPreparationQueue').mockResolvedValue([order(withData)]);
    renderWithProviders(<PrintSheetView destination="ship" />, 'es');
    const el = await screen.findByTestId('print-order-shp-1');
    expect(within(el).getByTestId('print-pickup-shp-1')).toHaveTextContent('Recoge en persona');
    expect(el).toHaveTextContent(withData ? 'Persona Ficticia' : 'Sin nombre (pedido anterior)');
    expect(el).not.toHaveTextContent('Dirección');
    expect(el).not.toHaveTextContent('5512345670');
    expect(el).not.toHaveTextContent('recoge@example.com');
  });
});

describe('lista de envíos · recoger en persona', () => {
  const row = (withData: boolean): AdminShipmentDTO =>
    ({
      id: 'shp-1',
      kind: 'guest_direct_ship',
      orderId: 'ord-1',
      orderNumber: 'TCG-000900',
      fulfillment: 'pickup_lak',
      status: 'guia',
      carrier: null,
      trackingNumber: null,
      requestedAt: '2026-12-20T10:00:00Z',
      addressSnapshot: withData ? { pickup: 'lak', recipientName: 'Persona Ficticia', phone: '5512345670' } : { pickup: 'lak' },
      guestEmail: 'recoge@example.com',
      customer: null,
      items: [{ inventoryItemId: 'inv-1' }],
    }) as unknown as AdminShipmentDTO;

  async function list(withData: boolean) {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: [row(withData)], page: 1, pageSize: 20, total: 1 });
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />, 'es');
    return screen.findByTestId('shipment-parties-shp-1');
  }

  it('con datos: quién recoge y su celular; sin ciudad, CP ni dirección, y sin «Marcar enviado»', async () => {
    const el = await list(true);
    expect(within(el).getByTestId('shipment-pickup-shp-1')).toHaveTextContent('Recoge en persona · Persona Ficticia · Tel');
    expect(el).not.toHaveTextContent(es.admin.m4.postalCode);
    expect(el).not.toHaveTextContent(es.admin.m4.street);
    expect(screen.queryByRole('button', { name: es.admin.m4.statusActions.enviado })).toBeNull();
    expect(screen.queryByRole('button', { name: es.admin.m4.tracking.capture })).toBeNull();
  });

  it('pedido viejo: el texto con correo, sin «Sin destinatario registrado»', async () => {
    const el = await list(false);
    expect(within(el).getByTestId('shipment-pickup-nodata-shp-1')).toHaveTextContent('Pedido hecho antes de pedir nombre y celular.');
    expect(el).not.toHaveTextContent(es.admin.m4.recipientMissing);
  });
});
