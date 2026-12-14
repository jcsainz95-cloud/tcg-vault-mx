import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { PreparationQueue } from './PreparationQueue';
import * as api from '@/lib/api';
import * as vaccApi from '@/lib/api/vault-accessories';
import { ApiClientError } from '@/lib/api-client';
import type {
  PreparationOrderDTO,
  ShipPreparationOrderDTO,
  VaultAccessoryPrepItemDTO,
  VaultAccessoryShipLineDTO,
  VaultPreparationOrderDTO,
} from '@/types/contract';

/** §BOVEDA-WA-ACC (f)(g) BWA-21 BWA-23: accesorios en la colocación y en el retiro; medido contra el CONTRATO. */

const role = { superAdmin: true };
vi.mock('@/lib/role', async (orig) => ({
  ...(await orig<typeof import('@/lib/role')>()),
  useRole: () => ({ role: role.superAdmin ? 'super_admin' : 'vault_operator', setRole: () => {}, isSuperAdmin: role.superAdmin, canSwitchRole: false }),
}));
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

const acc = (id: string, over: Partial<VaultAccessoryPrepItemDTO> = {}): VaultAccessoryPrepItemDTO => ({
  kind: 'accessory',
  placementItemId: id,
  orderAccessoryLineId: `oal-${id}`,
  lineKind: 'accessory',
  accessoryId: `a-${id}`,
  name: `Fundas ${id}`,
  category: 'sleeves',
  energyType: null,
  photo: { url: `https://cdn.test/${id}.webp`, thumbUrl: `https://cdn.test/${id}-t.webp` },
  deckName: null,
  quantity: 3,
  prepStatus: 'pending',
  missingQty: 0,
  missingReason: null,
  settledWithoutStock: false,
  custodyQty: 0,
  refund: { amountByQtyCents: [5000, 10000, 15000] },
  bundleRefundCents: null,
  refunded: false,
  ...over,
});

const prepState = (pending = 0) => ({ status: 'in_progress' as const, total: 0, pending, picked: 0, missing: 0, blocked: 0 });

function vaultOrder(accessoryItems: VaultAccessoryPrepItemDTO[]): VaultPreparationOrderDTO {
  return {
    destination: 'vault',
    placementId: 'vp-1',
    orderId: 'ord-1',
    orderNumber: 'TCG-000501',
    requestedAt: '2026-09-01T10:00:00Z',
    customer: { userId: 'u-1', email: 'maria@example.com', lastName: null, fullName: 'María Pérez' },
    suggestedLocation: { source: 'none' },
    preparation: prepState(0),
    items: [],
    accessoryItems,
  };
}

function serve(orders: PreparationOrderDTO[]) {
  vi.spyOn(api, 'getAdminPreparationQueue').mockImplementation(async ({ destination } = {}) =>
    orders.filter((o) => !destination || o.destination === destination),
  );
}

describe('§BOVEDA-WA-ACC · tarjeta de colocación con accesorios', () => {
  it('(f)(g) pinta la línea con la foto del servidor (thumbUrl) y palomea con el verbo de accesorios', async () => {
    const a = acc('x1');
    serve([vaultOrder([a])]);
    const picked = { ...a, prepStatus: 'picked' as const };
    const spy = vi.spyOn(vaccApi, 'setVaultPrepAccessoryItem').mockResolvedValue({ kind: 'accessory', changed: true, item: picked, preparation: prepState(0) });
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');

    const c = await screen.findByTestId('prep-order-vp-1');
    const row = within(c).getByTestId('prep-acc-x1');
    expect(row).toHaveTextContent('Fundas x1');
    expect(row.querySelector('img')?.getAttribute('src') ?? '').toContain('x1-t.webp');
    // Pendiente ⇒ «Pedido preparado» apagado con motivo.
    expect(within(c).getByRole('button', { name: /pedido preparado|preparado/i })).toBeDisabled();
    expect(within(c).getByText(/Falta 1 accesorio por palomear/)).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: /Los tengo: Fundas x1/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith('vp-1', 'x1', { status: 'picked' }));
    await waitFor(() => expect(row).toHaveTextContent('Tomado'));
    expect(within(c).getByRole('button', { name: /preparado/i })).toBeEnabled();
  });

  it('faltante parcial: manda missingQty y motivo, y muestra el reembolso del servidor', async () => {
    const a = acc('x2');
    serve([vaultOrder([a])]);
    const missing = { ...a, prepStatus: 'missing' as const, missingQty: 2, missingReason: 'not_found' as const };
    const spy = vi.spyOn(vaccApi, 'setVaultPrepAccessoryItem').mockResolvedValue({ kind: 'accessory', changed: true, item: missing, preparation: prepState(0) });
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const c = await screen.findByTestId('prep-order-vp-1');
    const row = within(c).getByTestId('prep-acc-x2');
    fireEvent.click(within(row).getByRole('button', { name: /Faltan…/ }));
    fireEvent.click(within(row).getByRole('button', { name: /Agregar una/ }));
    expect(row).toHaveTextContent('MX$100.00');
    fireEvent.click(within(row).getByRole('button', { name: 'Marcar' }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith('vp-1', 'x2', { status: 'missing', missingQty: 2, missingReason: 'not_found' }));
    await waitFor(() => expect(row).toHaveTextContent('Faltan 2 de 3'));
  });

  it('BWA-21: BUNDLE_PARTIAL_MISSING al dar por preparado muestra el mensaje claro', async () => {
    const a = acc('x3', { prepStatus: 'picked' });
    serve([vaultOrder([a])]);
    vi.spyOn(api, 'prepareVaultPlacement').mockRejectedValue(new ApiClientError(409, { code: 'BUNDLE_PARTIAL_MISSING', message: 'x' }));
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const c = await screen.findByTestId('prep-order-vp-1');
    fireEvent.click(within(c).getByRole('button', { name: /preparado/i }));
    expect(await within(c).findByText(/o está completo o falta entero/)).toBeInTheDocument();
  });

  it('menor 7: 403 MONEY_OUT_LIMIT_EXCEEDED al marcar un accesorio de colocación se traduce, sin Reintentar', async () => {
    serve([vaultOrder([acc('x4', { quantity: 1, refund: { amountByQtyCents: [5000] } })])]);
    vi.spyOn(vaccApi, 'setVaultPrepAccessoryItem').mockRejectedValue(new ApiClientError(403, { code: 'MONEY_OUT_LIMIT_EXCEEDED', message: 'x' }));
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const c = await screen.findByTestId('prep-order-vp-1');
    const row = within(c).getByTestId('prep-acc-x4');
    fireEvent.click(within(row).getByRole('button', { name: /No lo encontré/ }));
    expect(await within(row).findByRole('alert')).toHaveTextContent(/supera lo que puedes devolver/);
    expect(within(row).queryByRole('button', { name: /Reintentar/ })).toBeNull();
  });

  it('paquete: el componente es todo o nada y el reembolso del paquete sale una sola vez', async () => {
    const mk = (id: string) =>
      acc(id, { lineKind: 'energy_bundle_component', orderAccessoryLineId: 'oal-b', deckName: 'Charizard', quantity: 2, refund: null, bundleRefundCents: 9900, prepStatus: 'missing', missingQty: 2, missingReason: 'not_found' });
    serve([vaultOrder([mk('b1'), mk('b2')])]);
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const c = await screen.findByTestId('prep-order-vp-1');
    expect(within(c).getAllByText(/Paquete completo: se le devolverán MX\$99\.00/)).toHaveLength(1);
  });
});

describe('§BOVEDA-WA-ACC BWA-23 · retiro con accesorios', () => {
  const line = (over: Partial<VaultAccessoryShipLineDTO> = {}): VaultAccessoryShipLineDTO => ({
    id: 'val-1',
    accessoryId: 'a-1',
    name: 'Fundas rojas',
    category: 'sleeves',
    energyType: null,
    photo: { url: 'https://cdn.test/r.webp', thumbUrl: 'https://cdn.test/r-t.webp' },
    quantity: 1,
    prepStatus: 'pending',
    missingQty: 0,
    missingReason: null,
    ...over,
  });
  const withdrawal = (lines: VaultAccessoryShipLineDTO[]): ShipPreparationOrderDTO => ({
    destination: 'ship',
    shipmentId: 'shp-1',
    kind: 'vault_withdrawal',
    orderId: null,
    orderNumber: null,
    requestedAt: '2026-09-20T10:00:00Z',
    customer: { userId: 'u-1', email: 'ash@example.com', lastName: null, fullName: 'Ash Ketchum' },
    preparation: { status: 'in_progress', refundPreviewCents: 0, total: 0, pending: 0, picked: 0, missing: 0, blocked: 0 },
    shipTo: { recipientName: 'Ash', line1: 'Calle 1', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5550000000' },
    items: [],
    vaultAccessoryLines: lines,
  } as ShipPreparationOrderDTO);

  it('«Pedido preparado» queda bloqueado con mensaje mientras haya pendientes; palomear «presente» lo libera', async () => {
    const l = line();
    serve([withdrawal([l])]);
    const spy = vi.spyOn(vaccApi, 'setShipVaultAccessoryLine').mockResolvedValue({ changed: true, line: { ...l, prepStatus: 'picked' }, preparation: { status: 'in_progress', refundPreviewCents: 0, total: 0, pending: 0, picked: 0, missing: 0, blocked: 0 } });
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const c = await screen.findByTestId('prep-order-shp-1');
    expect(within(c).getByRole('button', { name: /Pedido preparado/ })).toBeDisabled();
    expect(within(c).getByText(/Falta 1 accesorio por palomear/)).toBeInTheDocument();
    fireEvent.click(within(within(c).getByTestId('prep-vacc-val-1')).getByRole('button', { name: /Lo tengo/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith('shp-1', 'val-1', expect.objectContaining({ prepStatus: 'picked' })));
  });

  const offered = () => line({ prepStatus: 'missing', missingQty: 1, missingReason: 'not_found', missingRefund: { refundCents: 12000, state: 'offered', lastAttemptFailed: false } });

  it('faltante en el retiro: ya no hay 409 de decisión; la línea ofrece «Reembolsar $120.00» al súper-admin', async () => {
    role.superAdmin = true;
    serve([withdrawal([offered()])]);
    const spy = vi.spyOn(vaccApi, 'refundMissingVaultAccessoryLine').mockResolvedValue({ refunds: [], missingRefund: { refundCents: 12000, state: "refunded", lastAttemptFailed: false } });
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const row = within(await screen.findByTestId('prep-order-shp-1')).getByTestId('prep-vacc-val-1');
    const btn = within(row).getByRole('button', { name: /Reembolsar/ });
    expect(btn).toBeEnabled();
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(spy).toHaveBeenCalledWith('shp-1', 'val-1', 12000));
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('operador: el botón está deshabilitado y explica por qué', async () => {
    role.superAdmin = false;
    serve([withdrawal([offered()])]);
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const row = within(await screen.findByTestId('prep-order-shp-1')).getByTestId('prep-vacc-val-1');
    expect(within(row).getByRole('button', { name: /Reembolsar/ })).toBeDisabled();
    expect(within(row).getByText(/Solo un súper-admin/)).toBeInTheDocument();
  });

  it.each([
    ['REFUND_PREVIEW_STALE', /importe cambió/],
    ['ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL', /retiro abierto/],
    ['REFUND_ALREADY_COVERED', /reembolso total/],
  ])('reembolso: 409 %s se traduce', async (code, re) => {
    role.superAdmin = true;
    serve([withdrawal([offered()])]);
    vi.spyOn(vaccApi, 'refundMissingVaultAccessoryLine').mockRejectedValue(new ApiClientError(409, { code, message: 'x' }));
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const row = within(await screen.findByTestId('prep-order-shp-1')).getByTestId('prep-vacc-val-1');
    fireEvent.click(within(row).getByRole('button', { name: /Reembolsar/ }));
    expect(await within(row).findByRole('alert')).toHaveTextContent(re);
  });
  it('BWA-35: Stripe falló en todas las filas ⇒ «Falló, reintenta» y el botón sigue; nunca «Reembolsado»', async () => {
    role.superAdmin = true;
    serve([withdrawal([offered()])]);
    vi.spyOn(vaccApi, 'refundMissingVaultAccessoryLine').mockResolvedValue({
      refunds: [{ status: 'failed' } as never],
      missingRefund: { refundCents: 12000, state: 'refunded', lastAttemptFailed: false },
    });
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const row = within(await screen.findByTestId('prep-order-shp-1')).getByTestId('prep-vacc-val-1');
    fireEvent.click(within(row).getByRole('button', { name: /Reembolsar/ }));
    expect(await within(row).findByText('Falló, reintenta')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /Reembolsar/ })).toBeEnabled();
    expect(within(row).queryByText('Faltante reembolsado.')).toBeNull();
  });
  it('BWA-41: Stripe falla ⇒ el servidor responde state offered + lastAttemptFailed; «Falló, reintenta» con el monto original', async () => {
    role.superAdmin = true;
    serve([withdrawal([offered()])]);
    vi.spyOn(vaccApi, 'refundMissingVaultAccessoryLine').mockResolvedValue({
      refunds: [],
      missingRefund: { refundCents: 12000, state: 'offered', lastAttemptFailed: true },
    } as never);
    renderWithProviders(<PreparationQueue onCaptureGuide={() => {}} />, 'es');
    const row = within(await screen.findByTestId('prep-order-shp-1')).getByTestId('prep-vacc-val-1');
    fireEvent.click(within(row).getByRole('button', { name: /Reembolsar/ }));
    expect(await within(row).findByText('Falló, reintenta')).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: /Reembolsar/ })).toBeEnabled();
    expect(row.textContent).toMatch(/120/);
    expect(row.textContent).not.toMatch(/\$0\.00/);
  });
});
