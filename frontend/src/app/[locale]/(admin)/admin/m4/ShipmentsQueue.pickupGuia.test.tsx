import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import type { AdminShipmentDTO } from '@/types/contract';
import { ShipmentsQueue } from './ShipmentsQueue';
import { MOCK_GUEST_PICKUP_FLAG, mockPickupGuiaRows } from '@/lib/api/mock-contacto';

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
  es: 'Se recoge en persona. Pulsa «Anular guía» y después «Entregado en persona».',
  en: 'Picked up in person. Press “Void label”, then “Delivered in person”.',
};

describe('pickup en `guia`', () => {
  for (const locale of ['es', 'en'] as const) {
    const button = () => screen.queryByRole('button', { name: (locale === 'es' ? es : en).admin.m4.statusActions.inPerson.button });

    it.each(['manual', null] as const)(`${locale}: guía %s ⇒ botón «Entregado en persona» y aviso`, async (labelSource) => {
      const el = await show({ labelSource }, locale);
      expect(within(el).getByTestId('pickup-guia-note-shp-1')).toHaveTextContent(MANUAL[locale]);
      expect(button()).toBeEnabled();
    });

    it(`${locale}: con guía Skydropx ⇒ sin botón y «Anular guía»`, async () => {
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

/** CT-11: la guía Skydropx de un retiro se ANULA (no se compra otra ni hay correo); un envío conserva sus textos. */
const VOID = {
  es: {
    m: es, cta: 'Anular guía', never: /comprar otra|compras otra|guía nueva|capturar otra/i,
    body: 'Se cancela en Skydropx y el saldo regresa; si Skydropx no devuelve todo, la diferencia queda como ajuste en «Finanzas». El pedido no se cancela: vuelve a «preparado» para que lo entregues en persona. No se compra otra guía y el cliente no recibe correo por anularla.',
    done: 'Guía anulada. Entrega el pedido con «Entregado en persona».',
  },
  en: {
    m: en, cta: 'Void label', never: /buy another|you buy|new label|enter another/i,
    body: "It's cancelled in Skydropx and the balance comes back; if Skydropx doesn't return all of it, the difference is recorded as an adjustment in “Finance”. The order isn't cancelled: it goes back to “prepared” so you can hand it over in person. No other label is bought and the customer gets no email for voiding it.",
    done: 'Label voided. Hand the order over with “Delivered in person”.',
  },
} as const;

describe.each(['es', 'en'] as const)('anular la guía (%s)', (locale) => {
  const c = VOID[locale];
  const skyRow = (fulfillment: 'pickup_lak' | 'ship') => {
    window.localStorage.setItem(MOCK_GUEST_PICKUP_FLAG, '1');
    const base = mockPickupGuiaRows().find((r) => r.labelSource === 'skydropx')!;
    window.localStorage.removeItem(MOCK_GUEST_PICKUP_FLAG);
    return { ...base, id: 'shp-1', fulfillment };
  };
  async function open(fulfillment: 'pickup_lak' | 'ship', cta: string) {
    vi.spyOn(api, 'getAdminShipments').mockResolvedValue({ data: [skyRow(fulfillment)], page: 1, pageSize: 20, total: 1 });
    const user = userEvent.setup();
    renderWithProviders(<ShipmentsQueue onCaptureGuide={() => {}} />, locale);
    const block = await screen.findByTestId('sdx-label-block-shp-1');
    await user.click(within(block).getByRole('button', { name: cta }));
    return { user, block, dialog: await screen.findByRole('dialog') };
  }

  it('retiro: botón, cuerpo y mensaje final propios; título y botones de siempre', async () => {
    const cancel = vi.spyOn(api, 'cancelShipmentLabel').mockResolvedValue({ outcome: 'cancelled', shipment: skyRow('pickup_lak') });
    const { user, block, dialog } = await open('pickup_lak', c.cta);
    expect(within(dialog).getByText(c.body)).toBeInTheDocument();
    expect(dialog).toHaveTextContent(c.m.admin.m4.label.cancel.title.replace('{number}', 'PRUEBA-002'));
    expect(within(dialog).getByRole('button', { name: c.m.admin.m4.label.cancel.back })).toBeInTheDocument();
    expect(dialog.textContent).not.toMatch(c.never);
    expect(block.textContent).not.toMatch(c.never);
    await user.type(within(dialog).getByRole('textbox'), 'Recoge en persona');
    await user.click(within(dialog).getByRole('button', { name: c.m.admin.m4.label.cancel.confirm }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(c.done)).toBeInTheDocument();
  });

  it('un envío a domicilio conserva sus textos', async () => {
    const { dialog } = await open('ship', c.m.admin.m4.label.cancel.cta);
    expect(within(dialog).getByText(c.m.admin.m4.label.cancel.body)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: c.cta })).toBeNull();
  });
});
