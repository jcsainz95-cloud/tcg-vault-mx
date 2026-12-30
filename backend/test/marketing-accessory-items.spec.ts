/**
 * §14.4 (medir accesorios): los `item_id` `a_<accessoryId>` que ahora llegan a GA4 en las tablas por producto. d2 «Vistas sin
 * venta» no puede listar un accesorio VENDIDO (sus ventas son líneas de accesorio, no `OrderItem`) ni pintar el id crudo.
 * AV3 usa las mismas dos funciones.
 */
import { MarketingAnalyticsService } from '../src/modules/marketing/marketing-analytics.service';
import type { MarketingPeriod } from '../src/modules/marketing/marketing-period';

const W: MarketingPeriod = { kind: 'week', from: '2026-10-05', to: '2026-10-11', prev: { from: '2026-09-28', to: '2026-10-04' }, label: '2026-W41' };

describe('§14.4 · accesorios en las tablas por producto', () => {
  it('d2: el accesorio vendido no sale; el no vendido sale con su nombre', async () => {
    const prisma = {
      orderItem: { findMany: jest.fn(async () => []) },
      orderAccessoryLine: { findMany: jest.fn(async () => [{ accessoryId: 'acc-vendido' }]) },
      accessory: { findMany: jest.fn(async () => [{ id: 'acc-visto', name: 'Micas 100' }, { id: 'acc-vendido', name: 'Carpeta' }]) },
    };
    const svc = new MarketingAnalyticsService(prisma as never, {} as never, {} as never, { mode: 'on' } as never, undefined);
    const views = new Map([
      ['a_acc-visto', { views: 40, carts: 2 }],
      ['a_acc-vendido', { views: 50, carts: 9 }],
    ]);
    const d2 = await (svc as unknown as { d2ViewsNoSale(p: MarketingPeriod, v: string, m: typeof views): Promise<{ rows: unknown[] }> }).d2ViewsNoSale(W, 'small_cells', views);
    expect(d2.rows).toEqual([{ producto: 'Micas 100', vistas: 40, carritoPct: 5 }]);
  });
});
