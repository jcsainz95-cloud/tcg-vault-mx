import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PreparationQueue } from './PreparationQueue';
import { adminWhatsappUrl } from './WhatsappButton';
import * as api from '@/lib/api';
import type { ShipPreparationItemDTO, ShipPreparationOrderDTO } from '@/types/contract';

/** Botón «WhatsApp» junto al teléfono del destinatario en «Pedidos por preparar». */
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  vi.restoreAllMocks();
});

const picked: ShipPreparationItemDTO = {
  shipmentItemId: 'sit-a',
  inventoryItemId: 'inv-a',
  folio: 'INV-a',
  quantity: 1,
  card: { name: 'Carta a', setName: 'Base Set', finish: 'holofoil', conditionLabel: 'NM', imageSmallUrl: null },
  currentLocation: { kind: 'assigned', label: 'C01-F01-S01' },
  prepStatus: 'picked',
  missingReason: null,
  prepMarkedBy: null,
  availability: { kind: 'available' },
  refund: { kind: 'refundable', amountCents: 0 },
};
const counts = { total: 1, pending: 0, picked: 1, missing: 0, blocked: 0 };

function order(over: Partial<ShipPreparationOrderDTO> & { prepared?: boolean } = {}): ShipPreparationOrderDTO {
  const { prepared = true, ...rest } = over;
  return {
    destination: 'ship',
    shipmentId: 'shp-1',
    kind: 'vault_withdrawal',
    orderId: null,
    orderNumber: null,
    requestedAt: '2026-09-20T10:00:00Z',
    customer: { userId: 'u-1', email: 'misty@example.com', lastName: 'Waterflower', fullName: 'Misty Waterflower' },
    preparation: prepared
      ? { status: 'prepared', preparedAt: '2026-09-28T17:20:00Z', preparedBy: { userId: 'u-op1', name: 'Operador' }, openReplacements: 0, ...counts }
      : { status: 'in_progress', refundPreviewCents: 0, ...counts },
    shipTo: { recipientName: 'Misty Waterflower', line1: 'Calle 1', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5550000000' },
    items: [picked],
    ...rest,
  } as ShipPreparationOrderDTO;
}

function serve(o: ShipPreparationOrderDTO) {
  vi.spyOn(api, 'getAdminPreparationQueue').mockImplementation(async ({ destination } = {}) => (!destination || destination === 'ship' ? [o] : []));
}
const withPhone = (phone: string | null) =>
  order({ orderNumber: 'TCG-000123', shipTo: { ...order().shipTo!, phone } as ShipPreparationOrderDTO['shipTo'] });
async function link(o: ShipPreparationOrderDTO) {
  serve(o);
  renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
  await screen.findByTestId('prep-order-shp-1');
  return screen.queryByTestId('prep-whatsapp-shp-1');
}
const MSG = encodeURIComponent('Hola Misty, te escribimos de TCG HUNT sobre tu pedido TCG-000123.');

describe('botón WhatsApp de Preparar', () => {
  it('10 dígitos ⇒ 52 + número, nueva pestaña y rel seguro', async () => {
    const a = await link(withPhone('5539662647'));
    expect(a).toHaveAttribute('href', `https://wa.me/525539662647?text=${MSG}`);
    expect(a).toHaveAttribute('target', '_blank');
    expect(a).toHaveAttribute('rel', 'noopener noreferrer');
  });
  it('con 52 no duplica', async () => {
    expect(await link(withPhone('525539662647'))).toHaveAttribute('href', expect.stringContaining('wa.me/525539662647?'));
  });
  it('con +52 y espacios no duplica', async () => {
    expect(await link(withPhone('+52 55 3966 2647'))).toHaveAttribute('href', expect.stringContaining('wa.me/525539662647?'));
  });
  it('sin teléfono o inválido ⇒ sin botón', async () => {
    expect(await link(withPhone(null))).toBeNull();
  });
  it('teléfono inválido ⇒ sin botón', async () => {
    expect(await link(withPhone('123'))).toBeNull();
  });
  it('recoger en persona ⇒ texto de agendar en Lak, codificado en la URL', async () => {
    const a = await link(order({ orderNumber: 'TCG-000123', fulfillment: 'pickup_lak' } as Partial<ShipPreparationOrderDTO>));
    const text = new URL(a!.getAttribute('href')!).searchParams.get('text');
    expect(text).toBe('Hola Misty, te escribimos de TCG HUNT para agendar la entrega de tu pedido TCG-000123 en Lak Rincón Deli.');
    expect(a!.getAttribute('href')).toContain('text=Hola%20Misty%2C');
  });
  it('adminWhatsappUrl codifica el mensaje', () => {
    expect(adminWhatsappUrl('5539662647', 'a b&c')).toBe('https://wa.me/525539662647?text=a%20b%26c');
  });

  describe('visible siempre (dueño 2026-12-13: «no lo vi en preparar pedido»)', () => {
    async function mount(o: ShipPreparationOrderDTO) {
      serve(o);
      renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
      return screen.findByTestId('prep-order-shp-1');
    }
    it('paso collect (dirección plegada en móvil): el botón vive en la cabecera, fuera del bloque plegable', async () => {
      const card = await mount({ ...withPhone('5539662647'), preparation: { status: 'in_progress', refundPreviewCents: 0, ...counts } } as ShipPreparationOrderDTO);
      const btn = within(card).getByTestId('prep-whatsapp-shp-1');
      const address = within(card).getByTestId('prep-address-shp-1');
      expect(address.className).toContain('hidden sm:flex'); // plegada: es el caso que ocultaba el botón
      expect(address.contains(btn)).toBe(false);
      expect(card.querySelector('header')!.contains(btn)).toBe(true);
      expect(btn.className).not.toContain('hidden');
    });
    it('paso pack: también en la cabecera', async () => {
      const card = await mount(withPhone('5539662647'));
      expect(card.querySelector('header')!.contains(within(card).getByTestId('prep-whatsapp-shp-1'))).toBe(true);
    });
    it.each([null, '123'])('teléfono %s ⇒ «Sin WhatsApp» atenuado en la cabecera, sin enlace', async (phone) => {
      const card = await mount(withPhone(phone));
      expect(within(card).queryByTestId('prep-whatsapp-shp-1')).toBeNull();
      const none = within(card).getByTestId('prep-whatsapp-shp-1-none');
      expect(none).toHaveTextContent('Sin WhatsApp');
      expect(none.className).toContain('text-muted');
      expect(card.querySelector('header')!.contains(none)).toBe(true);
    });
    it('recoger en persona (Lak) en collect: visible', async () => {
      const card = await mount({
        ...withPhone('5539662647'),
        fulfillment: 'pickup_lak',
        preparation: { status: 'in_progress', refundPreviewCents: 0, ...counts },
      } as ShipPreparationOrderDTO);
      expect(within(card).getByTestId('prep-whatsapp-shp-1')).toBeInTheDocument();
    });
  });
});
