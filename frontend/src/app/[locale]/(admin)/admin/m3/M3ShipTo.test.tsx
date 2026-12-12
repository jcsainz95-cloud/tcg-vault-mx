import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { AdminOrderDetailDTO } from '@/types/contract';
import { M3OrderDetailView } from './[orderId]/M3OrderDetailView';

/** «Envío a» en el detalle M3: la dirección que el dueño ya veía solo en «Pedidos por preparar» (M4). */

const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>
  ),
}));

const BASE: AdminOrderDetailDTO = {
  id: 'ord-31',
  userId: null,
  orderNumber: 'TCG-000031',
  status: 'settled',
  breakdown: { subtotalCents: 80_000, ivaCents: 0, ivaRatePct: 16, processingFeeCents: 0, shippingFeeCents: 0, totalCents: 80_000, currency: 'MXN', priceConvention: 'IVA_INCLUSIVE', ivaIncluded: true },
  items: [],
  cfdiStatus: 'no_aplica',
  fulfillmentMode: 'direct_ship',
  guestEmail: 'jaime@example.com',
  isGuestOrder: true,
  customer: null,
  createdAt: '2026-12-01T10:00:00Z',
  settledAt: '2026-12-01T10:02:00Z',
  shipmentShipped: false,
  fullRefundReview: null,
} as AdminOrderDetailDTO;

const ADDRESS = {
  recipientName: 'Jaime Micher Canalizo',
  line1: 'Flammarion 7',
  neighborhood: 'Anzures',
  city: 'Miguel Hidalgo',
  state: 'Ciudad de México',
  postalCode: '11590',
  country: 'MX',
  phone: '5539662647',
};

async function show(over: Partial<AdminOrderDetailDTO>, role = 'super_admin') {
  roleState.role = role;
  vi.spyOn(api, 'getAdminOrder').mockResolvedValue({ ...structuredClone(BASE), ...over } as AdminOrderDetailDTO);
  renderWithProviders(<M3OrderDetailView orderId="ord-31" />, 'es');
  await screen.findByTestId('m3-total');
}

beforeEach(() => vi.restoreAllMocks());

describe('M3 · «Envío a»', () => {
  it('con envío muestra Para / calle / CP / Tel', async () => {
    await show({ fulfillment: 'ship', shippingAddressSnapshot: ADDRESS });
    const b = screen.getByTestId('m3-ship-to');
    expect(b).toHaveTextContent('Envío a');
    expect(b).toHaveTextContent('Jaime Micher Canalizo');
    expect(b).toHaveTextContent('Flammarion 7, Anzures');
    expect(b).toHaveTextContent('Miguel Hidalgo, Ciudad de México');
    expect(b).toHaveTextContent('11590');
    expect(b).toHaveTextContent('MX');
    expect(b).toHaveTextContent('5539662647');
  });

  it('botón WhatsApp junto al teléfono, con primer nombre y mensaje codificado', async () => {
    await show({ fulfillment: 'ship', shippingAddressSnapshot: ADDRESS }, 'vault_operator');
    const href = screen.getByTestId('m3-whatsapp').getAttribute('href')!;
    expect(href).toMatch(/^https:\/\/wa\.me\/525539662647\?text=Hola%20Jaime%2C/);
  });

  it('el operador (vault_operator) ve la misma dirección', async () => {
    await show({ fulfillment: 'ship', shippingAddressSnapshot: ADDRESS }, 'vault_operator');
    expect(screen.getByTestId('m3-ship-to')).toHaveTextContent('Flammarion 7, Anzures');
  });

  it('con recoger en persona muestra la cita y la dirección de Lak, nunca el snapshot', async () => {
    await show({ fulfillment: 'pickup_lak', shippingAddressSnapshot: { pickup: 'lak' }, pickup: { address: 'Lak Rincón Deli, Pico de Verapaz 435', whatsappUrl: 'https://wa.me/1' } });
    const b = screen.getByTestId('m3-ship-to');
    expect(b).toHaveTextContent('Recoger en persona (con cita)');
    expect(b).toHaveTextContent('Pico de Verapaz 435');
    expect(b.textContent).not.toMatch(/pickup|lak"/);
    expect(screen.queryByTestId('m3-ship-to-missing')).toBeNull();
  });

  it('con bóveda no muestra nada', async () => {
    await show({ fulfillmentMode: 'vault', shippingAddressSnapshot: null });
    expect(screen.queryByTestId('m3-ship-to')).toBeNull();
  });

  it('envío sin snapshot dice «Sin dirección registrada»', async () => {
    await show({ fulfillment: 'ship', shippingAddressSnapshot: null });
    expect(screen.getByTestId('m3-ship-to-missing')).toBeInTheDocument();
  });
});
