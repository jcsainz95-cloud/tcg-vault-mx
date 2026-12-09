import { fakePostalCodes } from './helpers/fake-postal-codes';
import { GuestCheckoutService } from '../src/modules/orders/guest-checkout.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { StripeService } from '../src/modules/payments/stripe.service';
import { OrderAccessTokenService } from '../src/modules/orders/order-access-token.service';
import { GuestOrderMailService } from '../src/modules/orders/guest-order-mail.service';
import { BusinessException } from '../src/common/business.exception';
import { computeCartBreakdown, computeDirectShipBreakdown } from '../src/common/money';
import {
  GUEST_CHECKOUT_TOKEN_TTL_MIN,
  GUEST_TRACKING_TTL_DAYS,
} from '../src/modules/orders/guest-checkout.constants';
import { IVA_DIALS_NEUTRAL, ivaDialsStub } from './helpers/iva-dials';

const FEE = { stripePct: 0.036, stripeFixedCents: 300, stripeFeeIvaPct: 0.16 };
const IVA = 16;
/**
 * 💰 v1.109.1 (§4-G.12): el carrito de estas pruebas es SOLO de cartas (`raw`) ⇒ el dial `direct_ship_cards_fee_cents`
 * (10000), EXHIBIDO: el envío que paga el cliente es el dial tal cual. `shipping_fee_cents` ya no lo lee el envío directo.
 */
const SHIPPING = 10000;
const SHIPPING_DISPLAY = SHIPPING;

const ADDRESS = {
  line1: 'Av. Reforma 100',
  line2: 'Depto 3',
  neighborhood: 'Juárez',
  city: 'Ciudad de México',
  state: 'CDMX',
  postalCode: '06600',
  country: 'MX',
  phone: '5512345678',
  recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};

function buildService(opts: { stripeFails?: unknown; itemAvailable?: boolean } = {}) {
  const state = { available: opts.itemAvailable ?? true };
  const created: any[] = [];
  const itemUpdates: any[] = [];
  const prisma: any = {
    // INVARIANTE §4-G.0-4: el camino de invitado JAMÁS consulta `User`. Cualquier acceso
    // a `prisma.user` en este flujo hace estallar el test (es la garantía del criterio 56
    // a nivel de CÓDIGO, no de mensaje).
    get user() {
      throw new Error('INVARIANTE VIOLADO: el checkout de invitado consultó la tabla User');
    },
    // v1.68 (§4-R.3): puerta por cliente (advisory lock) + pre-scan de reservas propias (vacío).
    $executeRaw: jest.fn(async () => 1),
    inventoryItem: {
      findMany: jest.fn(async () => []),
      updateMany: jest.fn(async ({ where, data }: any) => {
        itemUpdates.push({ where, data });
        if (data.status === 'reserved') {
          if (!state.available) return { count: 0 };
          state.available = false;
          return { count: 1 };
        }
        return { count: 1 };
      }),
    },
    order: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: 'order-guest-1', createdAt: new Date(), ...data };
        created.push(row);
        return row;
      }),
      update: jest.fn(async () => ({})),
      // 💰 v1.84 LIVE-4 (TD-4): la compensación pasa `pending → failed` con CAS.
      updateMany: jest.fn(async () => ({ count: 1 })),
      findMany: jest.fn(async () => []),
    },
    // 💰 v1.86⟨accesorios⟩ (§AC.6 (2)): la compensación suelta también los renglones de accesorio (aquí, ninguno).
    orderAccessoryLine: { findMany: jest.fn(async () => []) },
    $transaction: jest.fn(async (cb: any) => cb(prisma)),
  };
  const settings: any = {
    getNumber: jest.fn(async (key: string) =>
      key === 'direct_ship_cards_fee_cents' ? SHIPPING : key === 'direct_ship_free_from_cents' ? 400000 : key.startsWith('direct_ship_') || key.includes('shipping') ? 17500 : IVA,
    ),
    // ⭐ D56: los dos diales que derivan `P` (§4.44.b). Neutro = el arranque del sistema.
    ...ivaDialsStub(),
    getStripeFee: jest.fn(async () => FEE),
  };
  const stripe: any = {
    createPaymentIntent: opts.stripeFails
      ? jest.fn().mockRejectedValue(opts.stripeFails)
      : jest.fn(async () => ({ id: 'pi_guest_1', clientSecret: 'cs_guest_1' })),
    cancelPaymentIntent: jest.fn(async () => undefined),
  };
  const tokens: any = {
    issue: jest.fn(async () => ({
      clear: 'CLEAR_TOKEN_43_CHARS',
      expiresAt: new Date('2026-08-18T12:00:00.000Z'),
    })),
  };
  const mail: any = { sendTrackingLink: jest.fn(), sendConfirmation: jest.fn() };
  // T2: la reserva atómica y la compensación del PaymentIntent viven en `OrdersService` y son la
  // FUENTE ÚNICA de las dos rutas de fulfillment. Por eso aquí se usa un OrdersService REAL (con el
  // mismo prisma/stripe mockeados) y solo se stubean el pricing y la secuencia del número de
  // pedido: así este test ejercita DE VERDAD el código compartido, en vez de un doble que podría
  // divergir justo del código que se quería unificar.
  const orders = new OrdersService(
    prisma as PrismaService,
    {} as never,
    settings as SettingsService,
    stripe as StripeService,
    {} as never,
  );
  jest.spyOn(orders, 'priceCartForOrder').mockImplementation(async (ids: string[]) => ({
    // ⭐ D56: el carrito preciado viaja CON los diales que produjeron sus precios (§M10-IVA.3).
    ivaDials: IVA_DIALS_NEUTRAL,
    items: ids.map((id) => ({ id, folio: `INV-${id}`, productType: 'raw' })) as never,
    subtotalCents: 25000 * ids.length,
    lines: ids.map((id) => ({
      inventoryItemId: id,
      // v1.51-b (§5.2): `cardSnapshot` es `FrozenCardFacts` (clase F). `cardId` y `productType`
      // son obligatorios — el tipo los exige desde que el blob dejó de ser `object`.
      cardSnapshot: {
        cardId: `card-${id}`,
        name: 'E2E Charizard',
        setName: 'Base',
        number: '4',
        productType: 'raw' as const,
      },
      unitPriceCents: 25000,
      // v2.0 (§N.8): instrumentación de VENTA congelada con el precio.
      marketMxnCents: 20000,
      priceBasis: 'market' as const,
      marketBracket: 'r80_300' as const,
      finish: 'normal' as const,
      language: 'en' as const,
      stampType: null,
      stampLabel: null,
    })),
  }));
  // v1.21.3-quote-prune: el QUOTE usa la variante tolerante (poda por ítem). Por defecto todo
  // resuelve (`unavailableItems: []`); cada test de poda la re-mockea con sus muertos.
  jest.spyOn(orders, 'priceCartForQuote').mockImplementation(async (ids: string[]) => ({
    ivaDials: IVA_DIALS_NEUTRAL,
    items: ids.map((id) => ({ id, folio: `INV-${id}`, productType: 'raw' })) as never,
    subtotalCents: 25000 * ids.length,
    lines: ids.map((id) => ({
      inventoryItemId: id,
      // v1.51-b (§5.2): `cardSnapshot` es `FrozenCardFacts` (clase F). `cardId` y `productType`
      // son obligatorios — el tipo los exige desde que el blob dejó de ser `object`.
      cardSnapshot: {
        cardId: `card-${id}`,
        name: 'E2E Charizard',
        setName: 'Base',
        number: '4',
        productType: 'raw' as const,
      },
      unitPriceCents: 25000,
      // v2.0 (§N.8): instrumentación de VENTA congelada con el precio.
      marketMxnCents: 20000,
      priceBasis: 'market' as const,
      marketBracket: 'r80_300' as const,
      finish: 'normal' as const,
      language: 'en' as const,
      stampType: null,
      stampLabel: null,
    })),
    unavailableItems: [],
    // v1.68.1 (§4-R.5): sin identidad no hay reserva propia.
    ownReservation: null,
    reservedByYou: new Set<string>(),
    frozenOrder: null,
  }));
  jest.spyOn(orders, 'nextOrderNumber').mockResolvedValue('TCG-000123');
  const svc = new GuestCheckoutService(
    prisma as PrismaService,
    orders,
    settings as SettingsService,
    stripe as StripeService,
    tokens as OrderAccessTokenService,
    mail as GuestOrderMailService,
    fakePostalCodes(),
  );
  return { svc, prisma, orders, stripe, tokens, mail, created, itemUpdates };
}

const validDto = () => ({
  inventoryItemIds: ['item-1'],
  email: '  Guest@Example.COM ',
  shippingAddress: { ...ADDRESS },
  acceptedTerms: true as const,
});

/**
 * POST /checkout/guest/session (API_CONTRACT §4-G.2) + los cinco invariantes de §4-G.0.
 */
describe('GuestCheckoutService.createSession', () => {
  it('destino bóveda ⇒ 422 VAULT_REQUIRES_ACCOUNT con details.upsell (criterio 48: NO es un error de UI)', async () => {
    const { svc, prisma } = buildService();
    await expect(
      svc.createSession({ ...validDto(), fulfillmentMode: 'vault' } as never),
    ).rejects.toMatchObject({
      code: 'VAULT_REQUIRES_ACCOUNT',
      details: { upsell: true, reason: 'VAULT_REQUIRES_ACCOUNT' },
    });
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('dirección fuera de México ⇒ 422 ADDRESS_NOT_MX (solo nacional, PROJECT §D)', async () => {
    const { svc } = buildService();
    const dto = { ...validDto(), shippingAddress: { ...ADDRESS, country: 'US' } };
    await expect(svc.createSession(dto as never)).rejects.toMatchObject({ code: 'ADDRESS_NOT_MX' });
  });

  it('INVARIANTE 1: la reserva NO toca ownerType/ownerUserId/ownershipStatus (un invitado no tiene bóveda)', async () => {
    const { svc, itemUpdates } = buildService();
    await svc.createSession(validDto() as never);
    const reserve = itemUpdates.find((u) => u.data.status === 'reserved');
    // v1.68 (M-53): la reserva lleva DUEÑO (la orden) y VENCIMIENTO; sigue sin titularidad.
    expect(reserve.data).toEqual({
      status: 'reserved',
      reservedByOrderId: 'order-guest-1',
      reservedUntil: expect.any(Date),
    });
    expect(reserve.data).not.toHaveProperty('ownerType');
    expect(reserve.data).not.toHaveProperty('ownerUserId');
    expect(reserve.data).not.toHaveProperty('ownershipStatus');
    // Guardia positiva: solo se reserva una pieza de PLATAFORMA en estado vendible.
    expect(reserve.where).toMatchObject({ ownerType: 'platform', status: { in: ['listed', 'in_stock'] } });
  });

  it('crea la Order de invitado con userId=null, correo normalizado, direct_ship y snapshot', async () => {
    const { svc, created } = buildService();
    await svc.createSession(validDto() as never);
    const order = created[0];
    expect(order.userId).toBeNull();
    expect(order.guestEmail).toBe('guest@example.com'); // trim + lowercase
    expect(order.fulfillmentMode).toBe('direct_ship');
    expect(order.orderNumber).toBe('TCG-000123');
    // ⭐ v1.81 (§M4-SHIP.19.5): `city`/`state` son los CANÓNICOS del CP (la alcaldía, no «Ciudad de México»/«CDMX»).
    expect(order.shippingAddressSnapshot).toMatchObject({ city: 'Cuauhtémoc', state: 'Ciudad de México', neighborhood: 'Juárez', country: 'MX', references: null });
    // ⭐ La orden archiva la tarifa EXHIBIDA (§M10-IVA.4: `shippingFeeCents = E`, con IVA dentro).
    expect(order.shippingFeeCents).toBe(SHIPPING_DISPLAY);
    expect(order.status).toBe('pending');
  });

  it('INVARIANTE 2: UN SOLO PaymentIntent por el total (cartas + envío + IVA + fee)', async () => {
    const { svc, stripe } = buildService();
    const res = await svc.createSession(validDto() as never);
    const expected = computeDirectShipBreakdown(25000, SHIPPING_DISPLAY, IVA);
    expect(stripe.createPaymentIntent).toHaveBeenCalledTimes(1);
    expect(stripe.createPaymentIntent.mock.calls[0][0].amountCents).toBe(expected.totalCents);
    expect(res.breakdown).toEqual(expected);
    expect(res.breakdown.shippingFeeCents).toBe(SHIPPING_DISPLAY);
  });

  it('la metadata del PaymentIntent NO lleva userId (no hay usuario) y marca el pedido como guest', async () => {
    const { svc, stripe } = buildService();
    await svc.createSession(validDto() as never);
    const meta = stripe.createPaymentIntent.mock.calls[0][0].metadata;
    expect(meta).toMatchObject({ orderId: 'order-guest-1', kind: 'order', guest: 'true' });
    expect(meta).not.toHaveProperty('userId');
  });

  it('INVARIANTE 5: devuelve el `checkoutToken` en claro a quien acaba de crear el pedido', async () => {
    const { svc } = buildService();
    const out = await svc.createSession(validDto() as never);
    expect(out.checkoutToken).toBe('CLEAR_TOKEN_43_CHARS');
    expect(out.checkoutTokenExpiresAt).toEqual(new Date('2026-08-18T12:00:00.000Z'));
    expect(out.orderId).toBe('order-guest-1');
    expect(out.orderNumber).toBe('TCG-000123');
    expect(out.stripe).toEqual({ paymentIntentId: 'pi_guest_1', clientSecret: 'cs_guest_1' });
    // v1.21.1: el campo se llama `checkoutToken`; el nombre viejo NO debe sobrevivir.
    expect(out).not.toHaveProperty('trackingToken');
  });

  it('v1.21.1 §4-G.7a: el token del checkout es de VIDA CORTA (120 min), no de 90 días', async () => {
    const { svc, tokens } = buildService();
    await svc.createSession(validDto() as never);
    expect(tokens.issue).toHaveBeenCalledWith(
      'order-guest-1',
      expect.objectContaining({ ttlMs: GUEST_CHECKOUT_TOKEN_TTL_MIN * 60 * 1000 }),
    );
    // Y NO es el TTL del enlace de seguimiento (el de correo).
    const ttlMs = tokens.issue.mock.calls[0][1].ttlMs;
    expect(ttlMs).toBe(2 * 60 * 60 * 1000);
    expect(ttlMs).toBeLessThan(GUEST_TRACKING_TTL_DAYS * 24 * 60 * 60 * 1000);
  });

  it('el token de la sesión se emite SIN rotar (el correo de confirmación no debe matarlo)', async () => {
    const { svc, tokens } = buildService();
    await svc.createSession(validDto() as never);
    expect(tokens.issue).toHaveBeenCalledWith('order-guest-1', expect.objectContaining({ rotate: false }));
  });

  it('pieza ya vendida/reservada ⇒ 409 ITEM_UNAVAILABLE (anti double-sell)', async () => {
    const { svc } = buildService({ itemAvailable: false });
    await expect(svc.createSession(validDto() as never)).rejects.toMatchObject({
      code: 'ITEM_UNAVAILABLE',
    });
  });

  it('A2: si Stripe falla tras reservar, libera la reserva (→listed), marca failed y pide reintento', async () => {
    const { svc, itemUpdates, prisma } = buildService({ stripeFails: new Error('stripe down') });
    await expect(svc.createSession(validDto() as never)).rejects.toMatchObject({
      code: 'PAYMENT_PROVIDER_UNAVAILABLE',
    });
    const release = itemUpdates.find((u) => u.data.status === 'listed');
    expect(release).toBeDefined();
    expect(release.where).toMatchObject({ status: 'reserved' });
    expect(prisma.order.updateMany).toHaveBeenCalledWith({ where: { id: 'order-guest-1', status: 'pending' }, data: expect.objectContaining({ status: 'failed', failureReason: expect.any(String), failedAt: expect.any(Date) }) });
  });

  it('un error de negocio de Stripe (CARD_DECLINED) se propaga tal cual tras compensar', async () => {
    const declined = BusinessException.validation('CARD_DECLINED', 'Card was declined');
    const { svc, itemUpdates } = buildService({ stripeFails: declined });
    await expect(svc.createSession(validDto() as never)).rejects.toMatchObject({ code: 'CARD_DECLINED' });
    expect(itemUpdates.some((u) => u.data.status === 'listed')).toBe(true);
  });
});

describe('GuestCheckoutService.quote', () => {
  it('devuelve desglose con envío, modo direct_ship y las banderas de avisos (sin texto)', async () => {
    const { svc } = buildService();
    const res = await svc.quote({ inventoryItemIds: ['item-1'] } as never);
    expect(res.fulfillmentMode).toBe('direct_ship');
    expect(res.breakdown).toEqual(computeDirectShipBreakdown(25000, SHIPPING_DISPLAY, IVA));
    expect(res.notices).toEqual({ finalSale: true, invoiceByEmail: true, termsRequired: true });
  });

  describe('v1.21.4-dual-breakdown — segundo desglose "de bóveda" (§4-G.1, N-12)', () => {
    it('carrito con cartas ⇒ `vaultBreakdown` presente, SIN shippingFeeCents y = computeCartBreakdown', async () => {
      const { svc } = buildService();
      const res = await svc.quote({ inventoryItemIds: ['item-1'] } as never);
      const expectedVault = computeCartBreakdown(25000, IVA);
      // Es EXACTAMENTE el cart breakdown (solo cartas): IVA solo sobre subtotal y total = grossUp(subtotal+iva).
      expect(res.vaultBreakdown).toEqual(expectedVault);
      // La señal de shape "destino bóveda" es la AUSENCIA de la línea de envío (ni 0 ni presente).
      expect(res.vaultBreakdown).not.toHaveProperty('shippingFeeCents');
      // IVA solo sobre las cartas (no sobre subtotal + envío como en el direct_ship).
      // ⭐ RESIDUAL del subtotal (que ya lleva el IVA dentro), ⛔ no `round(S × r)`.
      expect(res.vaultBreakdown.ivaCents).toBe(25000 - Math.round((25000 * 100) / (100 + IVA)));
      // Total de bóveda = grossUp(subtotal + iva), y NO el total con envío.
      expect(res.vaultBreakdown.totalCents).toBe(expectedVault.totalCents);
    });

    it('el `breakdown` direct_ship SIGUE con envío y sus fórmulas (no cambia); vaultBreakdown < breakdown', async () => {
      const { svc } = buildService();
      const res = await svc.quote({ inventoryItemIds: ['item-1'] } as never);
      expect(res.breakdown).toEqual(computeDirectShipBreakdown(25000, SHIPPING_DISPLAY, IVA));
      expect(res.breakdown.shippingFeeCents).toBe(SHIPPING_DISPLAY);
      // El destino bóveda ahorra el envío: su total es estrictamente menor.
      expect(res.vaultBreakdown.totalCents).toBeLessThan(res.breakdown.totalCents);
    });

    it('carrito 100 % podado ⇒ `vaultBreakdown` en CEROS presente, SIN shippingFeeCents', async () => {
      const { svc, orders } = buildService();
      (orders.priceCartForQuote as jest.Mock).mockResolvedValueOnce({
        ivaDials: IVA_DIALS_NEUTRAL,
        items: [],
        subtotalCents: 0,
        lines: [],
        unavailableItems: [{ inventoryItemId: 'vendida', cardName: 'Antique Skull Fossil' }],
      });
      const res = await svc.quote({ inventoryItemIds: ['vendida'] } as never);
      expect(res.vaultBreakdown).toEqual({
        subtotalCents: 0,
        ivaCents: 0,
        ivaRatePct: IVA,
        processingFeeCents: 0,
        totalCents: 0,
        currency: 'MXN',
        // ⭐ El cero también tiene convención (§M10-IVA.4): sin ella el front no sabría si el
        // rótulo «IVA incluido» aplica a la línea siguiente.
        priceConvention: 'IVA_INCLUSIVE',
        ivaIncluded: true,
      });
      expect(res.vaultBreakdown).not.toHaveProperty('shippingFeeCents');
    });
  });

  it('es READ-ONLY: no reserva inventario ni crea pedido', async () => {
    const { svc, prisma } = buildService();
    await svc.quote({ inventoryItemIds: ['item-1'] } as never);
    expect(prisma.inventoryItem.updateMany).not.toHaveBeenCalled();
    expect(prisma.order.create).not.toHaveBeenCalled();
  });

  it('valida el país si se envía dirección (422 ADDRESS_NOT_MX)', async () => {
    const { svc } = buildService();
    await expect(
      svc.quote({ inventoryItemIds: ['item-1'], shippingAddress: { ...ADDRESS, country: 'US' } } as never),
    ).rejects.toMatchObject({ code: 'ADDRESS_NOT_MX' });
  });

  it('el precio del invitado es el MISMO que el del comprador con cuenta (misma fuente de precio)', async () => {
    const { svc, orders } = buildService();
    await svc.quote({ inventoryItemIds: ['item-1'] } as never);
    // Comparte `OrdersService.priceCartForQuote` con POST /checkout/quote (v1.21.3): no hay
    // tabla de precios paralela para invitados (criterio 48b: comprar como invitado no cambia
    // condiciones). La regla de venta/precio es la MISMA que la ruta estricta de session.
    // v1.68.1 (§4-R.5): sin `retryOfCheckoutToken` no hay identidad ⇒ `owner` undefined (conducta de hoy).
    expect(orders.priceCartForQuote).toHaveBeenCalledWith(['item-1'], undefined);
  });

  describe('v1.21.3-quote-prune — poda por ítem (§4-G.1)', () => {
    it('compatibilidad: todo el carrito resuelve ⇒ shape previo + `unavailableItems: []` (siempre presente)', async () => {
      const { svc } = buildService();
      const res = await svc.quote({ inventoryItemIds: ['item-1'] } as never);
      expect(res.unavailableItems).toEqual([]);
      expect(res.breakdown).toEqual(computeDirectShipBreakdown(25000, SHIPPING_DISPLAY, IVA));
    });

    it('mezcla: cotiza SOLO los válidos y devuelve los muertos en `unavailableItems`', async () => {
      const { svc, orders } = buildService();
      (orders.priceCartForQuote as jest.Mock).mockResolvedValueOnce({
        ivaDials: IVA_DIALS_NEUTRAL,
        items: [{ id: 'viva', folio: 'INV-viva', productType: 'raw' }],
        subtotalCents: 25000,
        lines: [
          {
            inventoryItemId: 'viva',
            cardSnapshot: { name: 'E2E Charizard', setName: 'Base', number: '4' },
            unitPriceCents: 25000,
          },
        ],
        unavailableItems: [
          { inventoryItemId: 'vendida', cardName: 'Antique Skull Fossil' }, // existe pero no vendible
          { inventoryItemId: 'borrada', cardName: null }, // el id ya no resuelve
        ],
      });
      const res = await svc.quote({
        inventoryItemIds: ['viva', 'vendida', 'borrada'],
      } as never);
      expect(res.items.map((i) => i.inventoryItemId)).toEqual(['viva']);
      // El breakdown se calcula SOLO con los válidos (con envío: sí hay algo que mandar).
      expect(res.breakdown).toEqual(computeDirectShipBreakdown(25000, SHIPPING_DISPLAY, IVA));
      expect(res.unavailableItems).toEqual([
        { inventoryItemId: 'vendida', cardName: 'Antique Skull Fossil' },
        { inventoryItemId: 'borrada', cardName: null },
      ]);
    });

    it('carrito 100 % muerto ⇒ items: [], breakdown EN CEROS con shippingFeeCents: 0, y conserva fulfillmentMode/notices', async () => {
      const { svc, orders, prisma } = buildService();
      (orders.priceCartForQuote as jest.Mock).mockResolvedValueOnce({
        ivaDials: IVA_DIALS_NEUTRAL,
        items: [],
        subtotalCents: 0,
        lines: [],
        unavailableItems: [
          { inventoryItemId: 'vendida', cardName: 'Antique Skull Fossil' },
          { inventoryItemId: 'borrada', cardName: null },
        ],
      });
      const res = await svc.quote({ inventoryItemIds: ['vendida', 'borrada'] } as never);
      expect(res.items).toEqual([]);
      // EN CEROS de verdad, incluida la tarifa de envío (no hay nada que enviar) y sin gross-up.
      expect(res.breakdown).toEqual({
        subtotalCents: 0,
        shippingFeeCents: 0,
        ivaCents: 0,
        priceConvention: 'IVA_INCLUSIVE',
        ivaIncluded: true,
        ivaRatePct: IVA,
        processingFeeCents: 0,
        totalCents: 0,
        currency: 'MXN',
      });
      // Shape estable: el front pinta carrito vacío + aviso, NUNCA pantalla de error.
      expect(res.fulfillmentMode).toBe('direct_ship');
      expect(res.notices).toEqual({ finalSale: true, invoiceByEmail: true, termsRequired: true });
      expect(res.unavailableItems).toHaveLength(2);
      // Sigue siendo READ-ONLY: podar a vacío no toca inventario ni crea nada.
      expect(prisma.inventoryItem.updateMany).not.toHaveBeenCalled();
      expect(prisma.order.create).not.toHaveBeenCalled();
    });
  });

  it('ANTI-SOBRECORRECCIÓN: session usa la ruta ESTRICTA (priceCartForOrder), nunca la tolerante', async () => {
    const { svc, orders } = buildService();
    await svc.createSession(validDto() as never);
    // La poda vive SOLO en el quote. Crear un pedido con una pieza muerta DEBE seguir fallando
    // con 404/409 globales (anti double-sell, caso v de ARCHITECTURE §4.21h-1).
    // v1.68.1: se precia FUERA de la transacción (`priceCartOutsideGate`, por el pool de conexiones);
    // sin `retryOfCheckoutToken` no hay reserva propia que reclamar ⇒ la llamada es la de siempre.
    expect(orders.priceCartForOrder).toHaveBeenCalledWith(['item-1']);
    expect(orders.priceCartForQuote).not.toHaveBeenCalled();
  });
});
