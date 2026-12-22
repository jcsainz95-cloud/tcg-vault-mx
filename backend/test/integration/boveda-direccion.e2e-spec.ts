/**
 * boveda-direccion.e2e-spec.ts — §BOVEDA-DIRECCION (API_CONTRACT_BOVEDA_DIRECCION.md §§2, 3, 5, 6): comprar a bóveda exige una
 * dirección utilizable en la libreta del comprador. BD-1..6, 9, 10 y los ataques del §8 contra la app REAL y Postgres real.
 * Datos propios de la corrida.
 */
import { Logger } from '@nestjs/common';
import { E2EHarness, ApiResponse } from './helpers/e2e-app';
import { BovedaAccDb, Cust } from './helpers/boveda-acc-db';
import { USABLE_ADDRESS_FIELDS } from '../helpers/usable-address';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { DiscountsService } from '../../src/modules/discounts/discounts.service';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';

const RUN = `bd${Date.now().toString(36)}`;

describe('E2E — §BOVEDA-DIRECCION: dirección obligatoria al comprar a bóveda', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  const codeIds: string[] = [];
  let seq = 0;

  beforeAll(async () => {
    h = await E2EHarness.create();
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    // El checkout solo ofrece SPEI si el último sondeo guardado en Redis (`spei:lastProbe`) dice que sí: la suite lo escribe
    // ella misma (sin esto, sola y con Redis limpio, la compra SPEI responde `409`). La fecha adelantada obliga a medir de nuevo.
    h.stripe.speiCapabilityValue = true;
    await h.app.get(SpeiJobsService).runProbe(new Date(Date.now() + 7 * 86_400_000));
    h.app.get(SpeiService).resetPublicMemo();
  });
  afterAll(async () => {
    if (h) {
      await h.prisma.discountRedemption.deleteMany({ where: { codeId: { in: codeIds } } });
      await h.prisma.discountCodeThrottle.deleteMany({});
      // Los pedidos SPEI `pending` que queden contarían en el tope global de otras suites.
      await h.prisma.order.updateMany({ where: { userId: { in: fx.vp.users }, paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
      await fx.cleanup();
      await h.prisma.discountCode.deleteMany({ where: { id: { in: codeIds } } });
      await h.close();
    }
  });

  // ───────────────────────────────────────────── utilidades ─────────────────────────────────────────────

  /** Cliente con cuenta SIN ninguna dirección. */
  async function bare(tag = 'x'): Promise<Cust> {
    const u = await fx.vp.mkUser(`Sin Direccion ${tag}`, 'user', `bd${tag}`);
    const email = u.email as string;
    return { user: { id: u.id, email }, token: await h.login(email, E2E_USERS.customer.password) };
  }
  const addAddress = (userId: string, over: Record<string, unknown> = {}) => h.prisma.address.create({ data: { userId, ...USABLE_ADDRESS_FIELDS, ...over } });
  const piece = async () => (await fx.acc.mkItem()).id;
  const session = (c: Cust, json: Record<string, unknown>) => fx.session(c.token, json);
  const errorOf = (r: ApiResponse) => ({ status: r.status, code: r.body?.error?.code, details: r.body?.error?.details });
  const lastOrderNumber = async () => Number((await h.prisma.$queryRaw<{ last_value: bigint }[]>`SELECT last_value FROM order_number_seq`)[0].last_value);

  /** Todo lo que un checkout podría haber tocado: debe quedar idéntico tras un `422`. */
  async function snapshot(userId: string, itemIds: string[]) {
    return {
      orders: await h.prisma.order.findMany({ where: { userId }, orderBy: { id: 'asc' }, select: { id: true, status: true, stripePaymentIntentId: true, paymentExpiresAt: true, discountCents: true, totalCents: true } }),
      pieces: await h.prisma.inventoryItem.findMany({
        where: { id: { in: itemIds } },
        orderBy: { id: 'asc' },
        select: { id: true, status: true, ownerType: true, ownerUserId: true, ownershipStatus: true, reservedByOrderId: true, reservedUntil: true },
      }),
      intents: h.stripe.createdIntents.length,
      cancels: h.stripe.canceledIntents.length,
      speiCalls: h.stripe.speiCreateCalls.length,
      throttle: await h.prisma.discountCodeThrottle.count(),
      redemptions: await h.prisma.discountRedemption.count({ where: { codeId: { in: codeIds } } }),
      orderSeq: await lastOrderNumber(),
    };
  }

  /** `POST /checkout/session` que debe dar `422 {code}` sin NINGÚN efecto. */
  async function rejectedWithoutEffects(c: Cust, json: Record<string, unknown>, expected: { code: string; details: unknown }, itemIds: string[] = []) {
    const before = await snapshot(c.user.id, itemIds);
    const r = await session(c, json);
    expect(errorOf(r)).toEqual({ status: 422, ...expected });
    expect(await snapshot(c.user.id, itemIds)).toEqual(before);
    return r;
  }
  const REQUIRED = { code: 'ADDRESS_REQUIRED', details: { field: 'address' } };

  async function mkCode() {
    seq += 1;
    const admin = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } });
    const c = await h.app.get(DiscountsService).createCode({ code: `D${RUN}-${seq}`, createdByUserId: admin.id, kind: 'percent', percentPct: 10 });
    codeIds.push(c.id);
    return c;
  }

  // ───────────────────────────────────────────── BD-1 / BD-5 ─────────────────────────────────────────────

  describe('BD-1 y BD-5 — sin ninguna dirección se rechaza en todas las variantes de la compra, sin efectos', () => {
    it('tarjeta', async () => {
      const c = await bare('card');
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, REQUIRED, [id]);
    });

    it('SPEI', async () => {
      const c = await bare('spei');
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id], paymentMethod: 'spei' }, REQUIRED, [id]);
    });

    it('solo accesorios', async () => {
      const c = await bare('acc');
      const a = await fx.acc.mkAccessory({ priceCents: 5000, stockQty: 5 });
      await rejectedWithoutEffects(c, { inventoryItemIds: [], accessoryLines: [{ accessoryId: a.id, quantity: 2 }] }, REQUIRED);
      expect(await fx.acc.stockOf(a.id)).toMatchObject({ stockQty: 5, reservedQty: 0 });
    });

    it('deckPulls (paquete de energías)', async () => {
      const c = await bare('deck');
      await fx.acc.setEnergy('fire', { stockQty: 30, unitCostCents: 200 });
      await fx.acc.setEnergy('water', { stockQty: 30, unitCostCents: 200 });
      const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 8 }, { rawName: 'Basic Water Energy', quantity: 4 }] });
      const ids = [await piece(), await piece()];
      const cart = { inventoryItemIds: ids, deckPulls: [{ pullToken: fx.acc.token(deck, ids), withEnergyBundle: true }] };
      await rejectedWithoutEffects(c, cart, REQUIRED, ids);
      // Con dirección, el mismo carrito sí pasa (el paquete era válido).
      await addAddress(c.user.id);
      const ok = await session(c, cart);
      expect([ok.status, ok.text]).toEqual([201, ok.text]);
    });

    it('con código: ni el código válido ni uno inexistente consumen intento ni uso', async () => {
      const c = await bare('code');
      const id = await piece();
      const code = await mkCode();
      for (const discountCode of [code.code, `NOPE-${RUN}`]) await rejectedWithoutEffects(c, { inventoryItemIds: [id], discountCode }, REQUIRED, [id]);
    });

    it('reuso y sustitución de un pedido pendiente: con la dirección borrada, el pendiente queda INTACTO', async () => {
      const c = await bare('reuse');
      const addr = await addAddress(c.user.id);
      const [a, b] = [await piece(), await piece()];
      const first = await session(c, { inventoryItemIds: [a] });
      expect(first.status).toBe(201);
      await h.prisma.address.delete({ where: { id: addr.id } });
      await rejectedWithoutEffects(c, { inventoryItemIds: [a] }, REQUIRED, [a, b]); // reuso
      await rejectedWithoutEffects(c, { inventoryItemIds: [a, b] }, REQUIRED, [a, b]); // sustitución
      await addAddress(c.user.id);
      const again = await session(c, { inventoryItemIds: [a] });
      expect([again.status, again.body.orderId]).toEqual([200, first.body.orderId]);
    });
  });

  // ───────────────────────────────────────────── BD-2 / BD-3 ─────────────────────────────────────────────

  describe('BD-2 — solo direcciones que no sirven: el `422` describe a la candidata', () => {
    it.each([
      ['incompleta heredada (sin colonia)', { neighborhood: null }, ['neighborhood']],
      ['colonia, CP y teléfono inválidos', { neighborhood: '  ', postalCode: '123', phone: '55' }, ['neighborhood', 'postalCode', 'phone']],
    ])('%s ⇒ ADDRESS_INCOMPLETE', async (_n, over, missing) => {
      const c = await bare('inc');
      const addr = await addAddress(c.user.id, over);
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, { code: 'ADDRESS_INCOMPLETE', details: { addressId: addr.id, missing } }, [id]);
    });

    it.each([
      ['NULL (fila anterior a M-52)', null],
      ['vacío', ''],
      ['solo espacios', '    '],
    ])('destinatario %s ⇒ RECIPIENT_NAME_REQUIRED', async (_n, recipientName) => {
      const c = await bare('rec');
      const addr = await addAddress(c.user.id, { recipientName });
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, { code: 'RECIPIENT_NAME_REQUIRED', details: { field: 'recipientName', addressId: addr.id } }, [id]);
    });

    it('solo direcciones de otro país (aunque completas y predeterminada) ⇒ ADDRESS_REQUIRED', async () => {
      const c = await bare('us');
      await addAddress(c.user.id, { country: 'US', isDefault: true });
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, REQUIRED, [id]);
    });

    it('la candidata es la predeterminada; sin predeterminada MX, la más reciente', async () => {
      const c = await bare('cand');
      const older = await addAddress(c.user.id, { neighborhood: null, createdAt: new Date('2026-01-01T00:00:00Z') });
      const newer = await addAddress(c.user.id, { phone: '1', createdAt: new Date('2026-06-01T00:00:00Z') });
      await addAddress(c.user.id, { country: 'US', isDefault: true });
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, { code: 'ADDRESS_INCOMPLETE', details: { addressId: newer.id, missing: ['phone'] } }, [id]);
      await h.prisma.address.update({ where: { id: older.id }, data: { isDefault: true } });
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, { code: 'ADDRESS_INCOMPLETE', details: { addressId: older.id, missing: ['neighborhood'] } }, [id]);
    });
  });

  describe('orden de las guardas (§2)', () => {
    it('`PHONE_REQUIRED` va antes que la dirección', async () => {
      const c = await bare('ph');
      await h.prisma.user.update({ where: { id: c.user.id }, data: { phone: null } });
      const r = await session(c, { inventoryItemIds: [await piece()] });
      expect(errorOf(r)).toMatchObject({ status: 422, code: 'PHONE_REQUIRED' });
    });

    // El contrato lo llama «400»; el servidor responde hoy `422` (`BusinessException.validation`), anterior a este lote.
    it('el rechazo de `pickup_lak` va antes que la dirección', async () => {
      const c = await bare('lak');
      const r = await session(c, { inventoryItemIds: [await piece()], fulfillment: 'pickup_lak' });
      expect(errorOf(r)).toMatchObject({ status: 422, code: 'VALIDATION_ERROR', details: { field: 'fulfillment' } });
    });
  });

  // ───────────────────────────────────────────── BD-3 / BD-4 ─────────────────────────────────────────────

  describe('BD-3 y BD-4 — con UNA utilizable se compra como siempre', () => {
    const MONEY = { subtotalCents: true, shippingFeeCents: true, processingFeeCents: true, ivaCents: true, totalCents: true, ivaRatePct: true, discountCents: true } as const;

    it('la predeterminada incompleta no estorba; mismo dinero que la cotización y que una compra de referencia; sin snapshot de envío', async () => {
      const ref = await bare('ref');
      await addAddress(ref.user.id, { isDefault: true });
      const other = await bare('oth');
      await addAddress(other.user.id, { isDefault: true, neighborhood: null });
      await addAddress(other.user.id);
      const [a, b] = [await piece(), await piece()];

      // La cotización NO pide dirección (BD-6): es la referencia del importe de antes de esta regla.
      const nobody = await bare('q');
      const quote = await fx.quote(nobody.token, { inventoryItemIds: [a] });
      expect(quote.status).toBe(200);

      const s1 = await session(ref, { inventoryItemIds: [a] });
      const s2 = await session(other, { inventoryItemIds: [b] });
      expect([s1.status, s2.status]).toEqual([201, 201]);
      expect(s1.body.breakdown).toEqual(quote.body.breakdown);
      expect(s2.body.breakdown).toEqual(s1.body.breakdown);
      const rows = await Promise.all(
        [s1, s2].map((s) => h.prisma.order.findUniqueOrThrow({ where: { id: s.body.orderId }, select: { ...MONEY, shippingAddressSnapshot: true, fulfillmentMode: true } })),
      );
      expect(rows[1]).toEqual(rows[0]);
      expect(rows[0]).toMatchObject({ shippingFeeCents: 0, fulfillmentMode: 'vault', shippingAddressSnapshot: null, totalCents: quote.body.breakdown.totalCents });
    });

    it('SPEI con dirección utilizable ⇒ 201', async () => {
      const c = await bare('spok');
      await addAddress(c.user.id);
      const r = await session(c, { inventoryItemIds: [await piece()], paymentMethod: 'spei' });
      expect(r.status).toBe(201);
    });
  });

  // ───────────────────────────────────────────── BD-6 / BD-9 / BD-10 ─────────────────────────────────────

  describe('BD-6, BD-9 y BD-10', () => {
    it('BD-10: borrar la dirección tras crear la sesión ⇒ el pago liquida; la bóveda y los pedidos se ven; la siguiente compra la vuelve a pedir', async () => {
      const c = await bare('b10');
      const addr = await addAddress(c.user.id);
      const s = await session(c, { inventoryItemIds: [await piece()] });
      expect(s.status).toBe(201);
      expect((await h.api('DELETE', `/users/me/addresses/${addr.id}`, { token: c.token })).status).toBeLessThan(300);
      await fx.settle(s);
      expect((await h.prisma.order.findUniqueOrThrow({ where: { id: s.body.orderId } })).status).toBe('settled');
      expect((await h.api('GET', '/orders', { token: c.token })).status).toBe(200);
      expect((await h.api('GET', `/orders/${s.body.orderId}`, { token: c.token })).status).toBe(200);
      expect((await h.api('GET', '/vault/holdings', { token: c.token })).status).toBe(200);
      const id = await piece();
      await rejectedWithoutEffects(c, { inventoryItemIds: [id] }, REQUIRED, [id]);
    });

    it('BD-9: tras comprar, la ficha del cliente enseña la dirección', async () => {
      const c = await bare('b9');
      const addr = await addAddress(c.user.id);
      await fx.paid(c, { inventoryItemIds: [await piece()] });
      const admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
      const r = await h.api('GET', `/admin/users/${c.user.id}`, { token: admin });
      expect(r.status).toBe(200);
      expect(r.body.addresses).toEqual([expect.objectContaining({ id: addr.id, line1: USABLE_ADDRESS_FIELDS.line1 })]);
    });

    it('BD-6: la compra de invitado no lee ninguna libreta y `vault` sigue siendo `VAULT_REQUIRES_ACCOUNT`', async () => {
      const guest = await fx.acc.session({ inventoryItemIds: [await piece()] });
      expect(guest.status).toBe(201);
      const vault = await fx.acc.session({ inventoryItemIds: [await piece()], fulfillmentMode: 'vault' });
      expect(errorOf(vault)).toMatchObject({ code: 'VAULT_REQUIRES_ACCOUNT' });
    });
  });

  // ───────────────────────────────────────────── ataques §8 ─────────────────────────────────────────────

  describe('ataques (§8)', () => {
    const VICTIM = { recipientName: 'Victima Secreta', line1: 'Calle Privada 999', neighborhood: 'Barrio Oculto', phone: '5599998888' };
    const PII = [...Object.values(VICTIM), USABLE_ADDRESS_FIELDS.line1];

    it('la dirección AJENA por id u objeto en el body no cuenta ni se toca; el `422` y los logs no llevan datos de dirección', async () => {
      const victim = await bare('vic');
      const foreign = await addAddress(victim.user.id, { ...VICTIM, isDefault: true });
      const attacker = await bare('atk');
      const own = await addAddress(attacker.user.id, { ...VICTIM, recipientName: '  ' });
      const id = await piece();

      const logged: string[] = [];
      const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((m) =>
        jest.spyOn(Logger.prototype, m).mockImplementation(((...args: unknown[]) => void logged.push(JSON.stringify(args))) as never),
      );
      try {
        const extra = { inventoryItemIds: [id], addressId: foreign.id, address: { ...USABLE_ADDRESS_FIELDS }, userId: victim.user.id, shippingAddress: VICTIM };
        const r = await rejectedWithoutEffects(attacker, extra, { code: 'RECIPIENT_NAME_REQUIRED', details: { field: 'recipientName', addressId: own.id } }, [id]);
        for (const secret of [...PII, foreign.id, victim.user.id]) expect(r.text).not.toContain(secret);
        await h.prisma.address.delete({ where: { id: own.id } });
        const r2 = await rejectedWithoutEffects(attacker, extra, REQUIRED, [id]);
        for (const secret of [...PII, foreign.id, victim.user.id]) expect(r2.text).not.toContain(secret);
      } finally {
        for (const s of spies) s.mockRestore();
      }
      for (const secret of PII) expect(logged.join('\n')).not.toContain(secret);

      expect((await h.api('PATCH', `/users/me/addresses/${foreign.id}`, { token: attacker.token, json: { line2: 'x' } })).status).toBe(404);
      expect((await h.api('DELETE', `/users/me/addresses/${foreign.id}`, { token: attacker.token })).status).toBe(404);
      expect(await h.prisma.address.findUniqueOrThrow({ where: { id: foreign.id } })).toEqual(foreign);
    });

    it('carrera borrar ↔ pagar (N=20): solo `201` o `422`, nunca `500` ni doble orden', async () => {
      const c = await bare('race');
      const outcomes: number[] = [];
      for (let i = 0; i < 20; i += 1) {
        const addr = await addAddress(c.user.id);
        const id = await piece();
        const before = await h.prisma.order.count({ where: { userId: c.user.id } });
        const [a, b, del] = await Promise.all([
          session(c, { inventoryItemIds: [id] }),
          session(c, { inventoryItemIds: [id] }),
          h.api('DELETE', `/users/me/addresses/${addr.id}`, { token: c.token }),
        ]);
        expect(del.status).toBeLessThan(300);
        for (const r of [a, b]) expect([200, 201, 422]).toContain(r.status);
        const created = (await h.prisma.order.count({ where: { userId: c.user.id } })) - before;
        expect(created).toBeLessThanOrEqual(1);
        outcomes.push(created);
      }
      process.stdout.write(`BD carrera borrar↔pagar: ${outcomes.filter((n) => n === 1).length}/20 rondas crearon orden\n`);
    });
  });
});
