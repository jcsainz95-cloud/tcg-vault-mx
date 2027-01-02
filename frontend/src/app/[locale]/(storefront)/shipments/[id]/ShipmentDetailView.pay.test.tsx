import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import type { ShipmentDTO, ShipmentStatus } from '@/types/contract';
import { ShipmentDetailView } from './ShipmentDetailView';

vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/es/shipments/a');
});

function detail(status: ShipmentStatus, fulfillment: 'ship' | 'pickup_lak' = 'ship') {
  vi.spyOn(api, 'getShipment').mockResolvedValue({
    id: 'a',
    status,
    fulfillment,
    createdAt: '2026-12-01T10:00:00Z',
    items: [],
    totalCents: 21350,
  } as unknown as ShipmentDTO);
  renderWithProviders(<ShipmentDetailView shipmentId="a" />, 'es');
}

const PAY = 'Pagar envío · MX$213.50';
const back = (status: string) =>
  window.history.replaceState(
    null,
    '',
    `/es/shipments/a?x=1&payment_intent=pi_1&payment_intent_client_secret=pi_1_secret_z&redirect_status=${status}`,
  );

describe('RP-10 · detalle', () => {
  it('retiro pagable ofrece pagar y cancelar', async () => {
    detail('solicitado');
    expect(await screen.findByRole('button', { name: PAY })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar retiro' })).toBeInTheDocument();
  });

  it.each([
    ['picking', 'ship'],
    ['cancelado', 'ship'],
    ['solicitado', 'pickup_lak'],
  ] as const)('%s / %s no las ofrece', async (status, fulfillment) => {
    detail(status, fulfillment);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByTestId('withdrawal-actions-a')).toBeNull();
  });
});

describe('RP-11 · retorno con redirección', () => {
  it.each(['succeeded', 'pending'])('%s ⇒ «confirming», sin botón de pago y URL sin parámetros de Stripe', async (status) => {
    back(status);
    detail('solicitado');
    expect(await screen.findByTestId('withdrawal-confirming-a')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: PAY })).toBeNull();
    expect(window.location.search).toBe('?x=1');
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain('secret');
  });

  it('failed ⇒ «declined» con botones y URL limpia', async () => {
    back('failed');
    detail('solicitado');
    expect(await screen.findByText('Tu pago no pasó. Puedes intentar otra vez.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: PAY })).toBeInTheDocument();
    expect(window.location.search).toBe('?x=1');
  });
});

describe('RP-19 · IVA del detalle', () => {
  async function breakdown(fields: Partial<ShipmentDTO>) {
    vi.spyOn(api, 'getShipment').mockResolvedValue({
      id: 'a',
      status: 'picking',
      createdAt: '2026-12-01T10:00:00Z',
      items: [],
      ...fields,
    } as unknown as ShipmentDTO);
    renderWithProviders(<ShipmentDetailView shipmentId="a" />, 'es');
    return screen.findByTestId('amount-breakdown');
  }
  const inclusive = { shippingFeeCents: 17500, ivaCents: 2414, processingFeeCents: 0, totalCents: 17500 };
  const exclusive = { shippingFeeCents: 17500, ivaCents: 2800, processingFeeCents: 1050, totalCents: 21350 };

  it('IVA incluido: «IVA incluido» al 16 %, no 14 %', async () => {
    const box = await breakdown({ ...inclusive, priceConvention: 'IVA_INCLUSIVE' });
    expect(box).toHaveTextContent(/IVA[^%]*16/);
    expect(box).toHaveTextContent(/incluido/i);
    expect(box.textContent).not.toMatch(/14\s?%/);
  });

  it('retiro viejo con IVA aparte: 16 % y sin «incluido»', async () => {
    const box = await breakdown({ ...exclusive, priceConvention: 'IVA_EXCLUSIVE' });
    expect(box).toHaveTextContent(/IVA[^%]*16/);
    expect(box.textContent).not.toMatch(/incluido/i);
  });

  it('sin el campo (servidor viejo): «IVA» sin tasa ni «incluido»', async () => {
    const box = await breakdown(inclusive);
    expect(box).toHaveTextContent('IVAMX$24.14');
    expect(box.textContent).not.toMatch(/%|incluido/i);
  });
});
