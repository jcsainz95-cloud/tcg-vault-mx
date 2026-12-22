import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { MOCK_CUSTOMER_PIECE, withoutActors, type PieceByFolioDTO } from '@/lib/api/inventory-folio';
import { PieceByFolioDialog } from './PieceByFolioDialog';

/** §FOLIO-FICHA §3: «Origen» e «Historial» de la ficha por folio (FF-1, 3, 5, 6, 12). */
const roleState = vi.hoisted(() => ({ role: 'super_admin' }));
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: roleState.role, setRole: () => {}, isSuperAdmin: roleState.role === 'super_admin', canSwitchRole: false }),
}));
beforeEach(() => {
  roleState.role = 'super_admin';
});

const base = MOCK_CUSTOMER_PIECE;
const open = (piece: PieceByFolioDTO = base, locale: 'es' | 'en' = 'es') =>
  renderWithProviders(<PieceByFolioDialog piece={piece} onClose={() => {}} />, locale);
const origin = () => screen.getByTestId('piece-origin');
const history = () => screen.getByTestId('piece-history');

describe('ficha por folio · origen e historial', () => {
  it('FF-1: pieza retirada de un cliente: origen, movimientos con cajones, pedido y envío', () => {
    open({ ...base, status: 'withdrawn', history: { ...base.history, orders: [
      { orderNumber: 'TCG-000100', status: 'refunded', date: '2026-11-08T18:00:00.000Z', paid: false, replaced: true },
      ...base.history.orders,
    ], shipments: [{ folio: 'ENV-000031', status: 'entregado' }] } });
    expect(origin()).toHaveTextContent('Compra a cliente (buylist)');
    expect(origin()).toHaveTextContent('3f2a9c41-7b1e-4a55-9d0c-5e8b2a7c1d90');
    const h = history();
    expect(h).toHaveTextContent('C03-F02-S16 → C-04');
    expect(h).toHaveTextContent('Liquidación');
    expect(h).toHaveTextContent('Listada → En bóveda');
    expect(h).toHaveTextContent('TCG-000214');
    expect(h).toHaveTextContent(/creado 8 /);
    expect(h).toHaveTextContent('sustituida');
    expect(h).toHaveTextContent('ENV-000031');
    expect(h).toHaveTextContent('Entregado');
    // Orden del servidor (antiguos primero).
    expect(h.textContent!.indexOf('TCG-000100')).toBeLessThan(h.textContent!.indexOf('TCG-000214'));
  });

  it('FF-3: súper-admin ve el nombre y el rol del personal', () => {
    open();
    expect(within(origin()).getByText('Dada de alta por')).toBeInTheDocument();
    expect(origin()).toHaveTextContent('Operador de prueba (Operador de bóveda)');
    expect(history()).toHaveTextContent('Sistema');
    expect(history()).toHaveTextContent('Admin de prueba (Súper-admin)');
  });

  it('FF-3: sin `createdBy` ni `by` (operador) no pinta esas filas ni deja huecos', () => {
    roleState.role = 'vault_operator';
    open(withoutActors(base));
    expect(within(origin()).queryByText('Dada de alta por')).toBeNull();
    expect(origin().querySelectorAll('dt')).toHaveLength(4);
    for (const dd of Array.from(origin().querySelectorAll('dd'))) expect(dd.textContent).not.toBe('');
    expect(history()).not.toHaveTextContent(/Operador de prueba|Admin de prueba|Sistema/);
  });

  it('FF-5: sin movimientos, lo dice; y las filas sin dato se omiten', () => {
    open({ ...base, origin: { how: 'unknown', createdAt: '2026-11-03T18:20:00.000Z', purchase: null },
      history: { total: 0, movements: [], orders: [], shipments: [] } });
    expect(origin()).toHaveTextContent('Sin registro');
    expect(origin().querySelectorAll('dt')).toHaveLength(2);
    expect(history()).toHaveTextContent('Sin movimientos registrados.');
    expect(history()).not.toHaveTextContent(/Pedidos|Envíos|Se muestran/);
  });

  it('FF-6: con 60 movimientos pinta 50 y avisa; con 50 justos no avisa', () => {
    const movements = Array.from({ length: 50 }, () => base.history.movements[1]!);
    const view = open({ ...base, history: { total: 60, movements, orders: [], shipments: [] } });
    expect(within(history()).getAllByRole('listitem')).toHaveLength(50);
    expect(history()).toHaveTextContent('Se muestran los 50 más recientes de 60.');
    view.unmount();
    open({ ...base, history: { total: 50, movements, orders: [], shipments: [] } });
    expect(history()).not.toHaveTextContent('Se muestran');
  });

  it.each([
    ['es', 'buylist', 'pagada', 'Solicitudes de venta › Cerradas'],
    ['en', 'buylist', 'pagada', 'Sell requests › Closed'],
    ['es', 'buylist', 'verificacion', 'Solicitudes de venta › Verificando'],
    ['es', 'supplier', 'paid', 'Proveedores › Acuerdos (Pagado)'],
    ['en', 'supplier', 'paid', 'Suppliers › Deals (Paid)'],
  ] as const)('FF-12 (%s, %s %s): la compra se lee como pantalla › pestaña', (locale, type, status, text) => {
    open({ ...base, origin: { ...base.origin, how: type, purchase: { type, ref: 'ref-1', status } } }, locale);
    expect(origin()).toHaveTextContent(text);
  });
});
