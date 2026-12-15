import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { VaultPhysicalPanel } from '@/app/[locale]/(storefront)/vault/VaultPhysicalPanel';
import { VaultView } from '@/app/[locale]/(storefront)/vault/VaultView';
import { OrderDetailView } from '@/app/[locale]/(storefront)/orders/[orderId]/OrderDetailView';
import { ShipmentDetailView } from '@/app/[locale]/(storefront)/shipments/[id]/ShipmentDetailView';
import { setStoredUser } from '@/lib/session';
import { mockPhysicalInventory } from './fixtures';
import { projectCustomerPhysicalInventory, withMirrorAccessories } from './mirror';
import type { ShipmentDTO } from '@/types/contract';

/**
 * `_BOVEDA_WA_ACC_4` §4.1 / BWA-84..86 (excepción del dueño 2026-12-15): el CLIENTE no ve reemplazos ni faltantes en curso.
 * Estas pruebas FALLAN si en una vista del cliente aparece faltante / no encontrada / dañada / reemplazo (ES) o
 * missing / not found / damaged / replaced (EN), o si el cuerpo trae las claves retiradas. El PANEL no entra aquí.
 */
const BANNED = /faltante|no encontrada|dañada|reemplaz|\bmissing\b|not found|damaged|replaced|replacement/i;
const BANNED_KEYS = /"(missingQty|missingRefund|missingCount|replacement|replacedCard|replacedAt|lastAttemptFailed|replacedInventoryItemId)"/;

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/orders',
  useRouter: () => ({ push: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('') }));

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  setStoredUser({ id: 'u-777', email: 'ash@example.com', name: 'Ash', role: 'customer', locale: 'es', emailVerified: true });
});

describe('Cliente · 0 palabras de faltante/reemplazo en las vistas', () => {
  it.each(['es', 'en'] as const)('detalle del pedido directo y a bóveda (%s)', async (loc) => {
    for (const id of ['ord-9005', 'ord-9006']) {
      const detail = await api.getOrder(id);
      expect(JSON.stringify(detail)).not.toMatch(BANNED_KEYS);
      vi.spyOn(api, 'getOrder').mockResolvedValue(detail);
      const { container, unmount } = renderWithProviders(<OrderDetailView orderId={id} />, loc);
      await screen.findByTestId('order-accessories');
      expect(container.textContent ?? '').not.toMatch(BANNED);
      unmount();
    }
  });

  it.each(['es', 'en'] as const)('«Tu cajón» (%s): faltante plegado a cajón, sin grupo ni contador de faltantes', async (loc) => {
    const customer = projectCustomerPhysicalInventory(withMirrorAccessories(mockPhysicalInventory('u-777')));
    // `accessoryItems[].missingQty` y `counts.missing` siguen en el contrato del cliente (§4.4) pero SIEMPRE en 0.
    expect(JSON.stringify(customer)).not.toMatch(/"(missingRefund|missingCount|replacement|replacedCard|replacedAt|lastAttemptFailed)"/);
    expect(customer.counts.missing).toBe(0);
    expect(customer.counts.accessories?.missing ?? 0).toBe(0);
    expect(customer.accessoryItems.every((a) => a.missingQty === 0)).toBe(true);
    vi.spyOn(api, 'getVaultPhysicalInventory').mockResolvedValue(customer);
    const { container } = renderWithProviders(<VaultPhysicalPanel />, loc);
    await screen.findByTestId('vault-physical');
    expect(container.textContent ?? '').not.toMatch(BANNED);
  });

  it.each(['es', 'en'] as const)('«Mi bóveda» (piezas, /vault/holdings) (%s): ni «Por reponer» ni reemplazo aunque el servidor mande `replacement`', async (loc) => {
    const base = (await api.getHoldings()).data[0]!;
    vi.spyOn(api, 'getHoldings').mockResolvedValue({
      data: [{ ...base, withdrawable: true, withdrawableReason: null, replacement: { status: 'open', reason: 'not_found', refund: null } } as never],
      portfolio: { totalValueMxnCents: 10000, pendingPriceCount: 0, currency: 'MXN' },
    });
    const { container } = renderWithProviders(<VaultView />, loc);
    await screen.findAllByRole('link', { name: /Retirar|Withdraw/i });
    expect(container.textContent ?? '').not.toMatch(BANNED);
    expect(container.textContent ?? '').not.toMatch(/por reponer|reponiendo|being replaced/i);
    expect(screen.queryByTestId('item-replacing')).toBeNull();
  });

  it.each(['es', 'en'] as const)('retiro / seguimiento (%s): línea normal, y solo «Reembolsada» con dinero movido', async (loc) => {
    const ship: ShipmentDTO = {
      id: 'shp-N', status: 'enviado', createdAt: '2026-12-01T10:00:00Z', items: [],
      vaultAccessoryLines: [
        { id: 'a1', name: 'Fundas', quantity: 3, refund: null },
        { id: 'a2', name: 'Dados', quantity: 2, refund: { state: 'succeeded', refundCents: 4500 } },
      ],
    };
    vi.spyOn(api, 'getShipment').mockResolvedValue(ship);
    const { container } = renderWithProviders(<ShipmentDetailView shipmentId="shp-N" />, loc);
    await screen.findByTestId('shipment-acc-refunded-a2');
    expect(screen.getByTestId('shipment-acc-refunded-a2')).toHaveTextContent(loc === 'es' ? /^Reembolsada · .*45/ : /^Refunded · .*45/);
    expect(container.textContent ?? '').not.toMatch(BANNED);
  });
});

describe('Cliente · los textos de las vistas del cliente no traen las palabras', () => {
  const walk = (o: unknown, path: string, out: string[]) => {
    // `addressIncomplete`: «le falta {missing}» de la dirección de envío; no es faltante de pedido.
    if (typeof o === 'string') {
      if (BANNED.test(o) && !path.includes('addressIncomplete')) out.push(`${path}: ${o.slice(0, 60)}`);
    }
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`, out);
  };
  // Espacios de nombres que SOLO pintan las pantallas del cliente (pedido, retiros, bóveda, espejo). `mirror.accessories` es del panel.
  const CLIENT_NS: string[][] = [['orders', 'item'], ['orders', 'shipment'], ['shipments'], ['mirror', 'vault'], ['mirror', 'order'], ['vault', 'item']];
  it.each(['es', 'en'] as const)('messages/%s.json (claves del cliente)', (loc) => {
    const msgs = JSON.parse(readFileSync(join(process.cwd(), 'messages', `${loc}.json`), 'utf8')) as Record<string, unknown>;
    const out: string[] = [];
    for (const ns of CLIENT_NS) {
      const node = ns.reduce<unknown>((a, k) => (a as Record<string, unknown> | undefined)?.[k], msgs);
      walk(node, ns.join('.'), out);
    }
    expect(out).toEqual([]);
  });
});
