import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { AdminOrderDetailDTO } from '@/types/contract';
import { M3OrderDetailView } from './[orderId]/M3OrderDetailView';

/** §CONTACTO §3.4: el detalle del pedido para recoger enseña nombre, celular y el domicilio anidado. */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>
  ),
}));

beforeEach(() => vi.restoreAllMocks());

async function show(snapshot: AdminOrderDetailDTO['shippingAddressSnapshot']) {
  vi.spyOn(api, 'getAdminOrder').mockResolvedValue({
    id: 'ord-1',
    userId: null,
    orderNumber: 'TCG-000900',
    status: 'settled',
    breakdown: { subtotalCents: 80_000, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 0, shippingFeeCents: 0, totalCents: 80_000, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true },
    items: [],
    cfdiStatus: 'no_aplica',
    fulfillmentMode: 'direct_ship',
    fulfillment: 'pickup_lak',
    guestEmail: 'recoge@example.com',
    isGuestOrder: true,
    customer: null,
    createdAt: '2026-12-20T10:00:00Z',
    settledAt: '2026-12-20T10:02:00Z',
    shipmentShipped: false,
    fullRefundReview: null,
    shippingAddressSnapshot: snapshot,
  } as AdminOrderDetailDTO);
  renderWithProviders(<M3OrderDetailView orderId="ord-1" />, 'es');
  return screen.findByTestId('m3-ship-to');
}

describe('M3 · pedido para recoger', () => {
  it('con datos: nombre, celular con WhatsApp y domicilio bajo su rótulo', async () => {
    const el = await show({
      pickup: 'lak',
      recipientName: 'Persona Ficticia',
      phone: '5512345670',
      address: { line1: 'Calle Inventada 10', neighborhood: 'Del Valle', city: 'Benito Juárez', state: 'CDMX', postalCode: '03100', country: 'MX' },
    });
    const who = within(el).getByTestId('m3-pickup-customer');
    expect(who).toHaveTextContent('Persona Ficticia');
    expect(who).toHaveTextContent('5512345670');
    expect(within(who).getByTestId('m3-whatsapp')).toHaveAttribute('href', expect.stringContaining('wa.me/525512345670'));
    const address = within(el).getByTestId('m3-pickup-address');
    expect(address).toHaveTextContent('Domicilio del cliente (recoge en persona: no se envía)');
    expect(address).toHaveTextContent('Calle Inventada 10, Del Valle');
    expect(address).toHaveTextContent('03100');
  });

  it('pedido viejo (`{pickup:"lak"}`): texto de §3.4 con enlace de correo, sin romper', async () => {
    const el = await show({ pickup: 'lak' });
    expect(within(el).getByTestId('m3-pickup-nodata')).toHaveTextContent('Pedido hecho antes de pedir nombre y celular.');
    expect(within(el).getByRole('link', { name: 'recoge@example.com' })).toHaveAttribute('href', expect.stringContaining('TCG-000900'));
    expect(within(el).queryByTestId('m3-pickup-address')).toBeNull();
  });
});
