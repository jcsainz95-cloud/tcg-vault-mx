import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import es from '../../../messages/es.json';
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
      base.history.orders[0]!,
      { orderNumber: 'TCG-000100', status: 'refunded', failureReason: null, date: '2026-11-08T18:00:00.000Z', paid: false, replaced: true },
    ], shipments: [{ folio: 'ENV-000031', status: 'entregado' }] } });
    expect(origin()).toHaveTextContent('Compra a cliente (buylist)');
    expect(origin()).toHaveTextContent('3f2a9c41-7b1e-4a55-9d0c-5e8b2a7c1d90');
    const h = history();
    expect(h).toHaveTextContent('C03-F02-S16 → C-04');
    expect(h).toHaveTextContent('Venta cobrada');
    expect(h).toHaveTextContent('Listada → En bóveda');
    expect(h).toHaveTextContent('TCG-000214');
    expect(h).toHaveTextContent(/creado 8 /);
    expect(h).toHaveTextContent('sustituida');
    expect(h).toHaveTextContent('ENV-000031');
    expect(h).toHaveTextContent('Entregado');
    // Orden del servidor (recientes primero).
    expect(h.textContent!.indexOf('TCG-000214')).toBeLessThan(h.textContent!.indexOf('TCG-000100'));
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
      history: { total: 0, ordersTotal: 0, shipmentsTotal: 0, movements: [], orders: [], shipments: [] } });
    expect(origin()).toHaveTextContent('Sin registro');
    expect(origin().querySelectorAll('dt')).toHaveLength(2);
    expect(history()).toHaveTextContent('Sin movimientos registrados.');
    expect(history()).not.toHaveTextContent(/Pedidos|Envíos|Se muestran/);
  });

  it('FF-6: con 60 movimientos pinta 50 y avisa; con 50 justos no avisa', () => {
    const movements = Array.from({ length: 50 }, () => base.history.movements[1]!);
    const none = { ordersTotal: 0, shipmentsTotal: 0, orders: [], shipments: [] };
    const view = open({ ...base, history: { ...none, total: 60, movements } });
    expect(within(history()).getAllByRole('listitem')).toHaveLength(50);
    expect(history()).toHaveTextContent('Se muestran los 50 más recientes de 60.');
    view.unmount();
    open({ ...base, history: { ...none, total: 50, movements } });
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

  it('FF-15: 50 de 60 pedidos y 50 de 60 envíos: dos avisos, cada uno bajo su lista; los movimientos completos no avisan', () => {
    const orders = Array.from({ length: 50 }, (_, i) => ({ ...base.history.orders[0]!, orderNumber: `TCG-${i}` }));
    const shipments = Array.from({ length: 50 }, (_, i) => ({ folio: `ENV-${i}`, status: 'entregado' }));
    open({ ...base, history: { ...base.history, orders, shipments, ordersTotal: 60, shipmentsTotal: 60 } });
    const notices = within(history()).getAllByText('Se muestran los 50 más recientes de 60.');
    expect(notices).toHaveLength(2);
    expect(notices[0]!.previousElementSibling).toHaveTextContent('TCG-49');
    expect(notices[1]!.previousElementSibling).toHaveTextContent('ENV-49');
  });

  it('FF-16: bloques en orden Origen, Pedidos, Envíos, Movimientos', () => {
    open({ ...base, history: { ...base.history, shipments: [{ folio: 'ENV-1', status: 'enviado' }], shipmentsTotal: 1 } });
    const titles = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(titles.slice(titles.indexOf('Origen'))).toEqual(['Origen', 'Historial', 'Pedidos', 'Envíos', 'Historial de movimientos']);
  });

  it.each([
    ['es', 'no pagado · Pago cancelado', 'no pagado · No terminó de pagar', 'esta pieza fue sustituida', 'Venta cobrada', 'Entró por compra a cliente'],
    ['en', 'not paid · Payment canceled', "not paid · Didn't finish paying", 'this piece was replaced', 'Sale paid', 'Bought from a customer'],
  ] as const)('FF-16 (%s): palabras de la descarga y motivo solo en no pagados', (locale, canceled, expired, replaced, settle, convert) => {
    const [paid, failed] = [base.history.orders[0]!, base.history.orders[1]!];
    open(
      { ...base, history: { ...base.history, orders: [
        { ...paid, replaced: true, failureReason: 'canceled' },
        failed,
        { ...failed, orderNumber: 'TCG-000150', failureReason: 'expired' },
      ] } },
      locale,
    );
    const rows = within(history()).getAllByRole('listitem').map((li) => li.textContent);
    expect(rows[0]).not.toMatch(/cancel/i);
    expect(rows[0]).toContain(replaced);
    expect(rows[1]).toContain(canceled);
    expect(rows[2]).toContain(expired);
    expect(history()).not.toHaveTextContent(/60 min|60-minute/);
    expect(history()).toHaveTextContent(settle);
    expect(history()).toHaveTextContent(convert);
  });

  it('cajón anterior = nuevo: se escribe una vez, sin flecha', () => {
    open({ ...base, history: { ...base.history, orders: [], movements: [{ ...base.history.movements[1]!, fromStatus: null, fromLocation: 'QA-1-1', toLocation: 'QA-1-1' }] } });
    expect(within(history()).getByRole('listitem').textContent!.match(/QA-1-1/g)).toHaveLength(1);
    expect(history()).not.toHaveTextContent('→');
  });

  it('las palabras en español son las de la descarga (`inventory-log.labels.ts`)', () => {
    const src = readFileSync(resolve(__dirname, '../../../../backend/src/modules/admin/inventory-log/inventory-log.labels.ts'), 'utf8');
    for (const [name, mine] of [['MOVEMENT_LABEL', es.admin.inventory.pieceDetail.reason], ['ORDER_STATUS_LABEL', es.admin.inventory.pieceDetail.orderStatus]] as const) {
      const body = src.slice(src.indexOf(`export const ${name}`));
      const theirs = Object.fromEntries([...body.slice(0, body.indexOf('\n};')).matchAll(/(\w+): '([^']*)'/g)].map((m) => [m[1], m[2]]));
      expect(mine).toEqual(theirs);
    }
  });
});
