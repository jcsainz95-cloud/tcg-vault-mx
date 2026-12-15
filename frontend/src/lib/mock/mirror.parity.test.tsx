import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { PhysicalInventoryPanel } from '@/app/[locale]/(admin)/admin/vaults/[userId]/PhysicalInventoryPanel';
import { VaultPhysicalPanel } from '@/app/[locale]/(storefront)/vault/VaultPhysicalPanel';
import { OrderDetailView } from '@/app/[locale]/(storefront)/orders/[orderId]/OrderDetailView';
import { OrdersView } from '@/app/[locale]/(storefront)/orders/OrdersView';
import { setStoredUser } from '@/lib/session';
import { mockPhysicalInventory } from './fixtures';
import { projectCustomerPhysicalInventory, withMirrorAccessories, MIRROR_ORDER_SHIPMENTS } from './mirror';

/**
 * §BOVEDA-WA-ACC_4 (BWA-77/82/83): ESPEJO panel ↔ cliente. Los mismos datos de mock producen las mismas líneas,
 * cantidades y estados en «Qué debe haber» (panel) y en «Mi bóveda» (cliente); y el cliente no recibe nada interno.
 */
const admin = withMirrorAccessories(mockPhysicalInventory('u-777'));
const customer = projectCustomerPhysicalInventory(admin);

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/orders',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  setStoredUser({ id: 'u-777', email: 'ash@example.com', name: 'Ash', role: 'customer', locale: 'es', emailVerified: true });
});

/** {accessoryId → [estado:cantidad…]} leído del DOM, igual para panel y cliente. */
function readAccessories(list: HTMLElement) {
  const out: Record<string, string[]> = {};
  list.querySelectorAll<HTMLElement>('[data-accessory-id]').forEach((row) => {
    out[row.dataset.accessoryId!] = Array.from(row.querySelectorAll<HTMLElement>('[data-state]')).map((s) => `${s.dataset.state}:${s.dataset.qty}`);
  });
  return out;
}

describe('Espejo · «Qué debe haber» (panel) ↔ «Mi bóveda» (cliente)', () => {
  it('accesorios: mismas filas, mismas unidades y mismos estados; el paquete no es fila (BWA-83)', async () => {
    vi.spyOn(api, 'getAdminVaultPhysicalInventory').mockResolvedValue(admin);
    const a = renderWithProviders(<PhysicalInventoryPanel userId="u-777" />, 'es');
    const panelList = await screen.findByTestId('physical-accessories');
    const panel = readAccessories(panelList);
    const panelCounts = Array.from(screen.getByTestId('physical-counts').querySelectorAll<HTMLElement>('[data-count]')).map((d) => `${d.dataset.count}:${d.querySelector('dd')!.textContent}`);
    a.unmount();

    vi.spyOn(api, 'getVaultPhysicalInventory').mockResolvedValue(customer);
    renderWithProviders(<VaultPhysicalPanel />, 'es');
    const clientList = await screen.findByTestId('vault-physical-accessories');
    const client = readAccessories(clientList);

    // `_4` §4.1 (excepción del dueño): el cliente ve el faltante plegado en su cajón; el resto, idéntico al panel.
    expect(client).toEqual({ ...panel, 'acc-sleeves': ['custody:2'] });
    expect(panel['acc-energy-fire']).toEqual(['custody:5']);
    expect(panel['acc-energy-water']).toEqual(['pending:3']);
    expect(panel['acc-sleeves']).toEqual(['custody:1', 'missing:1']);
    expect(Object.keys(panel).some((k) => /bundle|paquete/i.test(k))).toBe(false);
    expect(within(clientList).getByTestId('vault-physical-accessories-acc-energy-water')).toHaveTextContent('Paquete: Mazo Blastoise');
    // Contadores: panel = cliente con `unlocated` plegado en `inDrawer`.
    const clientCounts = Object.fromEntries(
      Array.from(screen.getByTestId('vault-physical-counts').querySelectorAll<HTMLElement>('[data-count]')).map((d) => [d.dataset.count, d.querySelector('dd')!.textContent]),
    );
    const p = Object.fromEntries(panelCounts.map((c) => c.split(':')));
    expect(clientCounts.total).toBe(p.total);
    expect(clientCounts.missing).toBeUndefined(); // el cliente no tiene contador de faltantes
    expect(clientCounts.pending_placement).toBe(p.pending_placement);
    expect(clientCounts.in_withdrawal).toBe(p.in_withdrawal);
    expect(Number(clientCounts.in_drawer)).toBe(Number(p.in_drawer) + Number(p.unlocated) + Number(p.missing));
  });

  it('cartas: mismas piezas por estado; el cliente no ve folio ni ubicación (BWA-82)', async () => {
    vi.spyOn(api, 'getAdminVaultPhysicalInventory').mockResolvedValue(admin);
    const a = renderWithProviders(<PhysicalInventoryPanel userId="u-777" />, 'es');
    await screen.findByTestId('physical-inventory');
    const panelByState: Record<string, number> = {};
    for (const g of ['missing', 'in_drawer', 'pending_placement', 'in_withdrawal', 'unlocated']) {
      panelByState[g] = screen.queryByTestId(`physical-group-${g}`) ? within(screen.getByTestId(`physical-group-${g}`)).getAllByRole('listitem').length : 0;
    }
    a.unmount();
    vi.spyOn(api, 'getVaultPhysicalInventory').mockResolvedValue(customer);
    renderWithProviders(<VaultPhysicalPanel />, 'es');
    const root = await screen.findByTestId('vault-physical');
    const clientByState: Record<string, number> = {};
    for (const g of ['in_drawer', 'pending_placement', 'in_withdrawal']) {
      clientByState[g] = root.querySelectorAll(`[data-testid="vault-physical-group-${g}"] li[data-state="${g}"]`).length;
    }
    expect(clientByState.missing).toBeUndefined();
    expect(screen.queryByTestId('vault-physical-group-missing')).toBeNull();
    expect(clientByState.pending_placement).toBe(panelByState.pending_placement);
    expect(clientByState.in_withdrawal).toBe(panelByState.in_withdrawal);
    expect(clientByState.in_drawer).toBe(panelByState.in_drawer + panelByState.unlocated + panelByState.missing);
    expect(JSON.stringify(customer)).not.toMatch(/"(missing\w*|byTransferCents|missingCount)"/); // BWA-84: omitidas, no en 0
    expect(root.textContent).not.toMatch(/INV-\d|C\d{2}-F\d{2}|@/);
    expect(JSON.stringify(customer)).not.toMatch(/folio|currentLocation|currentZone|inventoryItemId|markedBy|placementId|owner|unassignedLines/);
  });
});

describe('Espejo · pedido del cliente', () => {
  it('detalle: accesorios, «Reembolsada · MX$X» (solo ejecutado), envío cobrado, reembolsos y estado de línea', async () => {
    const detail = await api.getOrder('ord-9005');
    vi.spyOn(api, 'getOrder').mockResolvedValue(detail);
    renderWithProviders(<OrderDetailView orderId="ord-9005" />, 'es');
    const list = await screen.findByTestId('order-accessories');
    const rows = Array.from(list.querySelectorAll<HTMLElement>('[data-line-id]')).map((r) => `${r.dataset.lineId}:${r.dataset.qty}`);
    expect(rows).toEqual(detail.accessoryLines!.map((l) => `${l.id}:${l.quantity}`));
    expect(list).toHaveTextContent('Paquete de energías · Mazo Blastoise');
    expect(list).toHaveTextContent('Fuego ×5 · Agua ×3');
    expect(list.querySelector('[data-missing-qty]')).toBeNull();
    expect(list.querySelector('[data-refund-state="succeeded"]')).toHaveTextContent('Reembolsada · MX$180.00');
    expect(screen.getByTestId('order-shipping-fee')).toHaveAttribute('data-cents', '17500');
    expect(screen.getByTestId('order-refunds').querySelector('[data-refund-state="succeeded"]')).toHaveAttribute('data-cents', '18000');
    // línea reembolsada (ejecutado): «Reembolsada · MX$X» sin razón; no pinta el estado de línea aparte.
    expect(screen.queryByTestId('order-line-status-inv-1013')).toBeNull();
    expect(screen.getByTestId('item-refund')).toHaveTextContent('Reembolsada · MX$314.58');
    // reembolso parcial (en proceso) junto al hecho: mismo monto y estado que el servidor
    const refunds = Array.from(screen.getByTestId('order-refunds').querySelectorAll<HTMLElement>('[data-refund-state]'));
    expect(refunds.map((r) => `${r.dataset.refundState}:${r.dataset.cents}`)).toEqual(detail.refunds!.map((r) => `${r.state}:${r.amountCents}`));
    // reemplazo invisible: la línea sale normal (`ready`), sin carta sustituta ni palabra de reemplazo
    expect(screen.getByTestId('order-line-status-inv-1014')).toHaveAttribute('data-line-status', 'ready');
    expect(screen.queryByTestId('order-line-replaced-inv-1014')).toBeNull();
    // envío con guía, sin conteo de faltantes
    const ship = screen.getByTestId('order-shipments');
    expect(ship).toHaveTextContent('Estafeta');
    expect(ship).toHaveTextContent('EST123456789');
    expect(ship.textContent).not.toMatch(/faltante/i);
  });

  it('detalle a bóveda: piezas por estado, faltante con oferta INVISIBLE y devolución SPEI', async () => {
    const detail = await api.getOrder('ord-9006');
    vi.spyOn(api, 'getOrder').mockResolvedValue(detail);
    renderWithProviders(<OrderDetailView orderId="ord-9006" />, 'es');
    const pieces = await screen.findByTestId('order-vault-pieces');
    const rows = Array.from(pieces.querySelectorAll<HTMLElement>('[data-piece-state]')).map((r) => r.dataset.pieceState);
    expect(rows).toEqual(detail.vaultPieces!.map((p) => p.physical.state));
    expect(pieces.textContent).not.toMatch(/reemplaz/i);
    // BWA-81: se pinta `label`, jamás el enum crudo (placed/pending/cancelled).
    const vs = screen.getByTestId('order-vault-status');
    expect(vs).toHaveTextContent('Guardado en tu bóveda');
    expect(vs.textContent).not.toMatch(/\b(placed|pending|cancelled|in_custody)\b/);
    expect(screen.getByTestId('order-piece-withdrawal-inv-1022')).toHaveTextContent('Guía generada');
    expect(screen.getByTestId('order-piece-withdrawal-inv-1024')).toHaveTextContent('Cancelado porque se reembolsó tu compra');
    const acc = screen.getByTestId('order-accessories');
    expect(acc.querySelector('[data-refund-state]')).toBeNull();
    expect(acc.textContent).toContain('Toploaders 35pt ×2');
    expect(acc.textContent).not.toMatch(/faltante|oferta|ofrecemos/i);
    const manual = screen.getByTestId('order-manual-refunds').querySelector('[data-refund-state="paid"]');
    expect(manual).toHaveAttribute('data-cents', '12000');
    expect(manual).toHaveTextContent('Transferida');
    expect(screen.queryByTestId('order-shipments')).toBeNull();
  });

  it('detalle a bóveda en EN: textos del servidor traducidos desde el enum, sin español', async () => {
    const detail = await api.getOrder('ord-9006');
    vi.spyOn(api, 'getOrder').mockResolvedValue(detail);
    renderWithProviders(<OrderDetailView orderId="ord-9006" />, 'en');
    const vs = await screen.findByTestId('order-vault-status');
    expect(vs).toHaveTextContent('Stored in your vault');
    expect(screen.getByTestId('order-piece-withdrawal-inv-1022')).toHaveTextContent('Label created');
    expect(screen.getByTestId('order-piece-withdrawal-inv-1024')).toHaveTextContent(/^Cancelled because your purchase was refunded$/);
    expect(screen.getByTestId('order-vault-pieces').textContent).not.toMatch(/Guía|cancelado|Cancelado|bóveda|reembolsó/i);
    expect(vs.textContent).not.toMatch(/bóveda|Guardado/i);
  });

  it.each([
    ['es', 'full_refund', 'Cancelado: se reembolsó tu compra'],
    ['es', 'chargeback', 'Cancelado por contracargo'],
    ['es', 'nothing_to_place', 'Sin piezas por guardar'],
    ['es', undefined, 'Cancelado'],
    ['en', 'full_refund', 'Cancelled: your purchase was refunded'],
    ['en', 'chargeback', 'Cancelled due to a chargeback'],
    ['en', 'nothing_to_place', 'Nothing to store in your vault'],
    ['en', undefined, 'Cancelled'],
  ] as const)('vaultStatus cancelado (%s, %s): se traduce desde el enum, nunca el enum ni español en EN', async (loc, reason, text) => {
    const detail = await api.getOrder('ord-9006');
    vi.spyOn(api, 'getOrder').mockResolvedValue({ ...detail, vaultStatus: { status: 'cancelled', label: 'Cancelado: se reembolsó tu compra', ...(reason ? { cancelReason: reason } : {}) } });
    renderWithProviders(<OrderDetailView orderId="ord-9006" />, loc);
    const vs = await screen.findByTestId('order-vault-status');
    expect(vs.textContent).toContain(text);
    expect(vs.textContent).not.toMatch(/full_refund|nothing_to_place|cancelled:/);
    if (loc === 'en') expect(vs.textContent).not.toMatch(/reembols|Cancelado|contracargo|piezas/);
  });

  it.each([
    ['es', 'Retiro cancelado', /Cancelado/],
    ['en', 'Withdrawal cancelled', /Cancelado|Retiro/],
  ] as const)('retiro cancelado sin código (%s): una sola vez, sin español en EN y sin duplicar', async (loc, text, banned) => {
    const detail = await api.getOrder('ord-9006');
    const pieces = (detail.vaultPieces ?? []).map((p) => (p.inventoryItemId === 'inv-1024' && p.withdrawal
      ? { ...p, withdrawal: { ...p.withdrawal, cancelReason: undefined, cancelLabel: 'Cancelado' } } : p));
    vi.spyOn(api, 'getOrder').mockResolvedValue({ ...detail, vaultPieces: pieces });
    renderWithProviders(<OrderDetailView orderId="ord-9006" />, loc);
    const el = await screen.findByTestId('order-piece-withdrawal-inv-1024');
    expect(el.textContent).toBe(text);
    if (loc === 'en') expect(el.textContent).not.toMatch(banned);
    else expect(el.textContent!.match(/cancelado/gi)).toHaveLength(1);
  });

  it('envío directo cancelado: motivo traducido, sin enum crudo', async () => {
    const detail = await api.getOrder('ord-9005');
    const shipments = [{ ...MIRROR_ORDER_SHIPMENTS[0], status: 'cancelado' as const, cancelReason: 'emptied_by_refund' }];
    vi.spyOn(api, 'getOrder').mockResolvedValue({ ...detail, shipments });
    renderWithProviders(<OrderDetailView orderId="ord-9005" />, 'en');
    const li = (await screen.findByTestId('order-shipments')).querySelector('li')!;
    expect(li.textContent).toContain('Cancelled because your purchase was refunded');
    expect(li.textContent).not.toMatch(/emptied_by|Cancelado/);
  });

  it('en inglés: mismos campos, textos EN', async () => {
    const detail = await api.getOrder('ord-9006');
    vi.spyOn(api, 'getOrder').mockResolvedValue(detail);
    renderWithProviders(<OrderDetailView orderId="ord-9006" />, 'en');
    expect((await screen.findByTestId('order-vault-pieces')).textContent).not.toMatch(/replace/i);
    expect(screen.getByTestId('order-manual-refunds')).toHaveTextContent('Transferred');
  });

  it('listado: el conteo de accesorios sale del servidor; sin accesorios no se pinta nada (BWA-75)', async () => {
    const list = await api.getOrders();
    vi.spyOn(api, 'getOrders').mockResolvedValue(list);
    renderWithProviders(<OrdersView />, 'en');
    const rows = await screen.findAllByTestId('order-accessory-units-ord-9005');
    expect(rows[0]).toHaveTextContent('3 accessories');
    expect(screen.queryAllByTestId('order-accessory-units-ord-9001')).toHaveLength(0);
  });
});
