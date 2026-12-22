import { OrdersService } from '../src/modules/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { StripeService } from '../src/modules/payments/stripe.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { BusinessException } from '../src/common/business.exception';
import { ivaDialsStub } from './helpers/iva-dials';
import { usableAddressDelegate } from './helpers/usable-address';

/**
 * Fix correctness #1: la reserva de checkout debe ser ATÓMICA (pieza única). Dos
 * checkouts concurrentes del mismo item → solo una orden gana la transición a `reserved`.
 */
describe('OrdersService.createSession — reserva atómica (fix #1)', () => {
  const item = {
    id: 'item1',
    folio: 'INV-000001',
    cardId: 'card1',
    productType: 'raw',
    status: 'listed',
    ownerType: 'platform',
    listPriceCents: 10000,
    card: { id: 'card1', name: 'Charizard', number: '4', set: { name: 'Base' } },
  };

  function buildService(sharedState: { available: boolean }) {
    const prisma: any = {
      // v1.68 (§4-R.2): puerta por cliente (advisory lock) + pre-scan de reservas propias (vacío).
      $executeRaw: jest.fn(async () => 1),
      // §BOVEDA-DIRECCION: comprar a bóveda exige una dirección utilizable.
      address: usableAddressDelegate(),
      inventoryItem: {
        findMany: jest.fn(async ({ where }: any) => (where?.status === 'reserved' ? [] : [item])),
        // updateMany atómico: solo "gana" si el item sigue disponible; luego lo marca tomado.
        updateMany: jest.fn(async ({ where }: any) => {
          if (where.status?.in?.includes('listed') && sharedState.available) {
            sharedState.available = false;
            return { count: 1 };
          }
          return { count: 0 };
        }),
      },
      billingProfile: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn() },
      order: { create: jest.fn(async () => ({ id: `order-${Math.random()}` })), update: jest.fn(), updateMany: jest.fn(async () => ({ count: 1 })) },
      // v1.21 (M-25): todo pedido nuevo reserva su número legible de la secuencia Postgres.
      $queryRaw: jest.fn(async () => [{ nextval: 1n }]),
      $queryRawUnsafe: jest.fn(async () => [{ nextval: 1n }]),
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const settings: any = {
      getNumber: jest.fn().mockResolvedValue(16),
      // ⭐ D56: los dos diales que derivan `P` (§4.44.b). Neutro = el arranque del sistema.
      ...ivaDialsStub(),
      getStripeFee: jest
        .fn()
        .mockResolvedValue({ stripePct: 0.036, stripeFixedCents: 300, stripeFeeIvaPct: 0.16 }),
    };
    const stripe: any = {
      createPaymentIntent: jest.fn().mockResolvedValue({ id: 'pi_1', clientSecret: 'cs_1' }),
    };
    const pricing = {} as PricingService;
    const catalog = {} as CatalogService;
    return new OrdersService(
      prisma as PrismaService,
      pricing,
      settings as SettingsService,
      stripe as StripeService,
      catalog,
    );
  }

  it('reserves with count check: second concurrent checkout of the same item fails', async () => {
    // Ambos servicios comparten el mismo estado de disponibilidad (simula la fila única en DB).
    const shared = { available: true };
    const svcA = buildService(shared);
    const svcB = buildService(shared);

    const resA = await svcA.createSession('userA', ['item1'], undefined);
    expect(resA.orderId).toBeDefined();

    // Segundo checkout sobre el item ya reservado → ITEM_UNAVAILABLE (count !== 1).
    await expect(svcB.createSession('userB', ['item1'], undefined)).rejects.toMatchObject({
      code: 'ITEM_UNAVAILABLE',
    });
  });

  it('uses updateMany (atomic guard), not an unconditional update', async () => {
    const shared = { available: true };
    const svc = buildService(shared);
    await svc.createSession('userA', ['item1'], undefined);
    const prisma = (svc as any).prisma;
    expect(prisma.inventoryItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'item1', status: { in: ['listed', 'in_stock'] } }),
        data: expect.objectContaining({ status: 'reserved', ownershipStatus: 'pending' }),
      }),
    );
  });
});

/**
 * A2 (cierra BE-7): el PaymentIntent es transaccional con la reserva. Si Stripe falla tras
 * reservar, se compensa (libera la reserva → item vendible, orden `failed`) y se devuelve un
 * error de reintento; los errores de negocio legibles (CARD_DECLINED) se propagan tal cual.
 */
describe('OrdersService.createSession — rollback del PaymentIntent (A2 / BE-7)', () => {
  const item = {
    id: 'item1',
    folio: 'INV-000001',
    cardId: 'card1',
    productType: 'raw',
    status: 'listed',
    ownerType: 'platform',
    listPriceCents: 10000,
    card: { id: 'card1', name: 'Charizard', number: '4', set: { name: 'Base' } },
  };

  function buildService(stripeReject: unknown) {
    const released: unknown[] = [];
    const prisma: any = {
      // v1.68 (§4-R.2): puerta por cliente (advisory lock) + pre-scan de reservas propias (vacío).
      $executeRaw: jest.fn(async () => 1),
      // §BOVEDA-DIRECCION: comprar a bóveda exige una dirección utilizable.
      address: usableAddressDelegate(),
      inventoryItem: {
        findMany: jest.fn(async ({ where }: any) => (where?.status === 'reserved' ? [] : [item])),
        updateMany: jest.fn(async ({ where, data }: any) => {
          if (data.status === 'reserved') return { count: 1 };
          if (data.status === 'listed') {
            released.push(where);
            return { count: 1 };
          }
          return { count: 0 };
        }),
      },
      billingProfile: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn() },
      // 💰 v1.84 LIVE-4 (TD-4): la compensación pasa `pending → failed` con CAS.
      order: { create: jest.fn(async () => ({ id: 'order-1' })), update: jest.fn(), updateMany: jest.fn(async () => ({ count: 1 })) },
      // v1.21 (M-25): todo pedido nuevo reserva su número legible de la secuencia Postgres.
      $queryRaw: jest.fn(async () => [{ nextval: 1n }]),
      $queryRawUnsafe: jest.fn(async () => [{ nextval: 1n }]),
      // 💰 v1.86⟨accesorios⟩ (§AC.6 (2)): la compensación suelta también los renglones de accesorio (aquí, ninguno).
      orderAccessoryLine: { findMany: jest.fn(async () => []) },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const settings: any = {
      getNumber: jest.fn().mockResolvedValue(16),
      // ⭐ D56: los dos diales que derivan `P` (§4.44.b). Neutro = el arranque del sistema.
      ...ivaDialsStub(),
      getStripeFee: jest
        .fn()
        .mockResolvedValue({ stripePct: 0.036, stripeFixedCents: 300, stripeFeeIvaPct: 0.16 }),
    };
    const stripe: any = { createPaymentIntent: jest.fn().mockRejectedValue(stripeReject) };
    const svc = new OrdersService(
      prisma as PrismaService,
      {} as PricingService,
      settings as SettingsService,
      stripe as StripeService,
      {} as CatalogService,
    );
    return { svc, prisma, released };
  }

  it('releases the reservation and returns a retriable error on PI provider failure', async () => {
    const { svc, prisma, released } = buildService(new Error('stripe network down'));
    await expect(svc.createSession('userA', ['item1'], undefined)).rejects.toMatchObject({
      code: 'PAYMENT_PROVIDER_UNAVAILABLE',
    });
    // Reserva liberada (item → listed) y orden marcada `failed`.
    expect(released.length).toBe(1);
    expect(released[0]).toMatchObject({ status: 'reserved' });
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'order-1', status: 'pending' }, data: expect.objectContaining({ status: 'failed', failureReason: expect.any(String), failedAt: expect.any(Date) }) });
  });

  it('propagates a business error (CARD_DECLINED) as-is after releasing the reservation', async () => {
    const declined = BusinessException.validation('CARD_DECLINED', 'Card was declined');
    const { svc, prisma, released } = buildService(declined);
    await expect(svc.createSession('userA', ['item1'], undefined)).rejects.toMatchObject({
      code: 'CARD_DECLINED',
    });
    expect(released.length).toBe(1); // igual se compensa la reserva
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'order-1', status: 'pending' }, data: expect.objectContaining({ status: 'failed', failureReason: expect.any(String), failedAt: expect.any(Date) }) });
  });
});

/**
 * T2 (techlead, 2026-08-18) — la reserva atómica y la compensación del PaymentIntent vivían
 * DUPLICADAS en `OrdersService` (bóveda) y `GuestCheckoutService` (envío directo), y las copias ya
 * habían divergido: la de invitado tenía el guard `ownerType='platform'` y la de bóveda NO,
 * confiando en el chequeo pre-transaccional de `priceCartForOrder` (ventana TOCTOU).
 *
 * Ahora hay una sola implementación (`OrdersService.reserveItems`), con la titularidad como
 * parámetro. Esta suite fija el comportamiento que NO puede volver a perderse.
 */
describe('OrdersService.reserveItems — fuente única de la reserva (T2)', () => {
  function buildTx() {
    const calls: { where: any; data: any }[] = [];
    const tx: any = {
      inventoryItem: {
        updateMany: jest.fn(async ({ where, data }: any) => {
          calls.push({ where, data });
          // Simula la fila real: solo casa si la pieza es de plataforma y está vendible.
          const matches =
            where.ownerType === 'platform' && where.status?.in?.includes('listed');
          return { count: matches ? 1 : 0 };
        }),
      },
    };
    const svc = new OrdersService(
      {} as PrismaService,
      {} as PricingService,
      {} as SettingsService,
      {} as StripeService,
      {} as CatalogService,
    );
    return { svc, tx, calls };
  }

  // 💰 PT-IDS-1: la pieza TAL COMO SE PRECIÓ (versión y precio manual entran al CAS).
  // v1.116.5 (IDS-B29): y el grado (llave K de una graduada).
  const priced = { language: 'en' as const, cardProductId: null, listPriceCents: null, gradingCompany: null, gradeValue: null };
  const items = [{ id: 'item1', folio: 'INV-000001', ...priced }];
  // v1.68 (§4-R, M-53): toda reserva nueva lleva DUEÑO (la orden) y VENCIMIENTO.
  const RES = { orderId: 'order-1', reservedUntil: new Date('2026-09-11T13:00:00.000Z') };

  it('SIEMPRE exige `ownerType=platform` (cierra la ventana TOCTOU de la ruta de bóveda)', async () => {
    const { svc, tx, calls } = buildTx();
    await svc.reserveItems(tx, items, {
      ownerType: 'customer',
      ownerUserId: 'user-1',
      ownershipStatus: 'pending',
    }, RES);
    expect(calls[0].where).toEqual({
      id: 'item1',
      ownerType: 'platform',
      status: { in: ['listed', 'in_stock'] },
      language: 'en',
      cardProductId: null,
      listPriceCents: null,
      gradingCompany: null,
      gradeValue: null,
    });
  });

  it('💰 PT-IDS-1: el CAS exige la versión y el precio manual CON LOS QUE SE PRECIÓ (no los que haya ahora)', async () => {
    const { svc, tx, calls } = buildTx();
    await svc.reserveItems(tx, [{ id: 'item9', folio: 'INV-000009', language: 'es', cardProductId: 620000001, listPriceCents: 12_345, gradingCompany: null, gradeValue: null }], null, RES);
    expect(calls[0].where).toMatchObject({ language: 'es', cardProductId: 620000001, listPriceCents: 12_345 });
  });

  it('💰 IDS-B29 (v1.116.5): el CAS exige el grado CON EL QUE SE PRECIÓ (gradingCompany y gradeValue)', async () => {
    const { svc, tx, calls } = buildTx();
    await svc.reserveItems(tx, [{ id: 'item8', folio: 'INV-000008', language: 'en', cardProductId: null, listPriceCents: null, gradingCompany: 'PSA', gradeValue: '9' }], null, RES);
    expect(calls[0].where).toMatchObject({ gradingCompany: 'PSA', gradeValue: '9' });
  });

  it('con titularidad (bóveda) escribe ownerType/ownerUserId/ownershipStatus', async () => {
    const { svc, tx, calls } = buildTx();
    await svc.reserveItems(tx, items, {
      ownerType: 'customer',
      ownerUserId: 'user-1',
      ownershipStatus: 'pending',
    }, RES);
    expect(calls[0].data).toEqual({
      status: 'reserved',
      reservedByOrderId: 'order-1',
      reservedUntil: RES.reservedUntil,
      ownerType: 'customer',
      ownerUserId: 'user-1',
      ownershipStatus: 'pending',
    });
  });

  it('con `null` (envío directo) NO escribe titularidad: la pieza sigue siendo de la plataforma', async () => {
    const { svc, tx, calls } = buildTx();
    await svc.reserveItems(tx, items, null, RES);
    // v1.68: sin titularidad, pero SÍ con dueño de la reserva (la orden) y vencimiento.
    expect(calls[0].data).toEqual({
      status: 'reserved',
      reservedByOrderId: 'order-1',
      reservedUntil: RES.reservedUntil,
    });
    // Invariante §4-G.0-1: un pedido de invitado NUNCA convierte la pieza en bóveda de nadie.
    expect(calls[0].data).not.toHaveProperty('ownerType');
    expect(calls[0].data).not.toHaveProperty('ownerUserId');
    expect(calls[0].data).not.toHaveProperty('ownershipStatus');
  });

  it('`count !== 1` ⇒ ITEM_UNAVAILABLE con el folio de la pieza (mensaje operable)', async () => {
    const { svc, tx } = buildTx();
    tx.inventoryItem.updateMany = jest.fn(async () => ({ count: 0 }));
    await expect(svc.reserveItems(tx, items, null, RES)).rejects.toMatchObject({
      code: 'ITEM_UNAVAILABLE',
      message: expect.stringContaining('INV-000001'),
    });
  });

  it('reserva TODAS las piezas del carrito, una por una y de forma atómica', async () => {
    const { svc, tx, calls } = buildTx();
    await svc.reserveItems(
      tx,
      [
        { id: 'item1', folio: 'INV-000001', ...priced },
        { id: 'item2', folio: 'INV-000002', ...priced },
      ],
      null,
      RES,
    );
    expect(calls.map((c) => c.where.id)).toEqual(['item1', 'item2']);
  });
});
