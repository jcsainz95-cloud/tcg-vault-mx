/**
 * spei-ttl-24.e2e-spec.ts — SPEI-23 / SPEI-24 (API_CONTRACT_SPEI_EXCEDENTE §1): una transferencia aparta las piezas 24 h.
 * Postgres REAL + app Nest REAL + Stripe SIMULADO. La migración se prueba ejecutando SU `migration.sql` sobre filas fabricadas.
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { seedUsableAddress } from './helpers/usable-address';
import { CaptureMail } from './helpers/spend-db';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { SpeiJobsService } from '../../src/modules/payments/spei/spei-jobs.service';
import { SpeiService } from '../../src/modules/payments/spei/spei.service';
import { SpeiMailService } from '../../src/modules/payments/spei/spei-mail.service';

const RUN = Date.now().toString(36);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const KEY = 'spei_reservation_ttl_hours';
const ACTION = 'settings.spei_ttl_migrated';
const MIGRATION = join(__dirname, '../../prisma/migrations/20270116000000_spei_ttl_24h/migration.sql');
const ADDRESS = {
  line1: 'Av. Reforma 100', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678',
  recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};

describe('E2E — SPEI: apartado de 24 h (SPEI-23/24)', () => {
  let h: E2EHarness;
  let mail: CaptureMail;
  let template: { cardId: string; locationId: string | null };
  let customerToken: string;
  let customerId: string;
  let seq = 0;
  const made: string[] = [];

  const spei = () => h.app.get(SpeiService);
  const jobs = () => h.app.get(SpeiJobsService);
  const email = () => `ttl24.${RUN}.${++seq}@example.com`;
  const mkItem = async (): Promise<string> =>
    (
      await h.prisma.inventoryItem.create({
        data: { folio: `E2E-TTL-${RUN}-${++seq}`, cardId: template.cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal', ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 70000, locationId: template.locationId },
      })
    ).id;
  const setTtl = (value: number, updatedBy: string | null = null) =>
    h.prisma.configSetting.upsert({ where: { key: KEY }, create: { key: KEY, valueJson: value, updatedBy }, update: { valueJson: value, updatedBy } });
  const clearTtl = () => h.prisma.configSetting.deleteMany({ where: { key: KEY } });
  const ttlRow = () => h.prisma.configSetting.findUnique({ where: { key: KEY } });
  const audits = () => h.prisma.auditLog.findMany({ where: { action: ACTION } });
  const orderRow = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });

  const guestOrder = async () => {
    const em = email();
    const res = await h.api('POST', '/checkout/guest/session', { json: { email: em, acceptedTerms: true, locale: 'es', inventoryItemIds: [await mkItem()], shippingAddress: ADDRESS, paymentMethod: 'spei' } });
    expect(res.status).toBe(201);
    made.push(res.body.orderId);
    return { order: await orderRow(res.body.orderId), email: em };
  };
  const plazoHours = (o: { createdAt: Date; paymentExpiresAt: Date | null }) => (o.paymentExpiresAt!.getTime() - o.createdAt.getTime()) / HOUR;

  /** Envejece el pedido SIN cambiar su plazo: le quedan `left` horas (mueve `createdAt` y `paymentExpiresAt` juntos). */
  const leave = async (orderId: string, left: number) => {
    const o = await orderRow(orderId);
    const delta = o.paymentExpiresAt!.getTime() - (Date.now() + left * HOUR);
    await h.prisma.order.update({ where: { id: orderId }, data: { createdAt: new Date(o.createdAt.getTime() - delta), paymentExpiresAt: new Date(o.paymentExpiresAt!.getTime() - delta) } });
  };
  const reminders = (to: string, hours: 24 | 6) => mail.sent.filter((m) => m.to === to && m.subject.includes(`vence en ${hours} h`));

  /** Ejecuta el `migration.sql` real y devuelve las filas de bitácora que escribió (una por fila de ajuste tocada). */
  const migrate = async () => {
    expect(existsSync(MIGRATION)).toBe(true);
    return h.prisma.$executeRawUnsafe(readFileSync(MIGRATION, 'utf8'));
  };

  beforeAll(async () => {
    mail = new CaptureMail();
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    await seedE2E(h.prisma);
    template = (await h.prisma.inventoryItem.findUnique({ where: { folio: E2E_FOLIOS.listedCharizard }, select: { cardId: true, locationId: true } }))!;
    customerToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    customerId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email }, select: { id: true } })).id;
    await seedUsableAddress(h.prisma, customerId);
  });
  beforeEach(async () => {
    mail.reset();
    await h.prisma.order.updateMany({ where: { paymentMethod: 'spei', status: 'pending' }, data: { status: 'failed', failureReason: 'canceled', failedAt: new Date() } });
    h.stripe.speiCapabilityValue = true;
    h.stripe.speiCreateFails = false;
    await h.prisma.configSetting.deleteMany({ where: { key: { in: ['spei_mode', KEY, 'ship_v3_enabled'] } } });
    await h.prisma.auditLog.deleteMany({ where: { action: ACTION } });
    await jobs().runProbe(new Date(Date.now() + 7 * DAY));
    spei().resetPublicMemo();
  });
  afterAll(async () => {
    if (h) {
      await h.prisma.auditLog.deleteMany({ where: { action: ACTION } });
      await clearTtl();
      await h.prisma.orderNotice.deleteMany({ where: { orderId: { in: made } } });
      await h.prisma.shipmentRequest.deleteMany({ where: { orderId: { in: made } } });
      await h.prisma.order.deleteMany({ where: { id: { in: made } } }).catch(() => undefined);
      await h.prisma.inventoryItem.deleteMany({ where: { folio: { startsWith: `E2E-TTL-${RUN}-` } } }).catch(() => undefined);
    }
    await h?.close();
  });

  describe('SPEI-23 — el ajuste nace en 24', () => {
    it('SPEI-23: sin fila del ajuste, el pedido por transferencia de INVITADO vence a las 24 h y la regla pública dice 24', async () => {
      const rule = await h.api('GET', '/checkout/shipping-rule');
      expect(rule.body.speiTtlHours).toBe(24);
      const { order } = await guestOrder();
      expect(plazoHours(order)).toBeGreaterThan(24 - 1 / 60);
      expect(plazoHours(order)).toBeLessThan(24 + 1 / 60);
    });

    it('SPEI-23: sin fila del ajuste, el pedido por transferencia CON CUENTA vence a las 24 h', async () => {
      const res = await h.api('POST', '/checkout/session', { token: customerToken, json: { inventoryItemIds: [await mkItem()], paymentMethod: 'spei', acceptedTerms: true } });
      expect(res.status).toBe(201);
      made.push(res.body.orderId);
      const order = await orderRow(res.body.orderId);
      expect(order.paymentMethod).toBe('spei');
      expect(plazoHours(order)).toBeGreaterThan(24 - 1 / 60);
      expect(plazoHours(order)).toBeLessThan(24 + 1 / 60);
    });

    it('SPEI-23: si no se puede leer el estado de SPEI, el respaldo de la regla pública también dice 24', async () => {
      const spy = jest.spyOn(spei(), 'publicInfo').mockRejectedValue(new Error('e2e: sin lectura'));
      try {
        const rule = await h.api('GET', '/checkout/shipping-rule');
        expect(rule.body).toMatchObject({ speiAvailable: false, speiTtlHours: 24 });
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('SPEI-23 — paso de datos de la migración', () => {
    // Sembrada = autor nulo o `'seed'` (lo que escribe `prisma/seed.ts`); nadie la guardó a mano.
    it.each([
      ['sin autor', null],
      ["con autor 'seed'", 'seed'],
    ])('SPEI-23: fila sembrada (72, %s) ⇒ 24 y UNA entrada de bitácora; la 2.ª corrida toca 0 filas', async (_n, by) => {
      await setTtl(72, by);
      expect(await migrate()).toBe(1);
      expect(await ttlRow()).toMatchObject({ valueJson: 24, updatedBy: by });
      const log = await audits();
      expect(log).toHaveLength(1);
      expect(log[0]).toMatchObject({ entityType: 'ConfigSetting', entityId: KEY, actorUserId: null, before: { value: 72 }, after: { value: 24 } });
      expect(await migrate()).toBe(0);
      expect(await ttlRow()).toMatchObject({ valueJson: 24 });
      expect(await audits()).toHaveLength(1);
    });

    it.each([
      ['72 guardado por una persona (uuid)', 72, '3f8b2c1e-9a4d-4e6f-b7a2-5c1d0e9f8a7b'],
      ['48 sin autor', 48, null],
      ["48 con autor 'seed'", 48, 'seed'],
    ])('SPEI-23: se respeta %s (0 filas, sin bitácora)', async (_n, value, by) => {
      await setTtl(value, by);
      expect(await migrate()).toBe(0);
      expect(await ttlRow()).toMatchObject({ valueJson: value, updatedBy: by });
      expect(await audits()).toHaveLength(0);
    });

    it('SPEI-23: solo toca SU clave: otro ajuste que valga 72 sembrado queda intacto', async () => {
      const others = [
        { key: `ttl24.otra.${RUN}.a`, valueJson: 72, updatedBy: null },
        { key: `ttl24.otra.${RUN}.b`, valueJson: 72, updatedBy: 'seed' },
      ];
      await h.prisma.configSetting.createMany({ data: others });
      try {
        expect(await migrate()).toBe(0);
        const rows = await h.prisma.configSetting.findMany({ where: { key: { startsWith: `ttl24.otra.${RUN}.` } }, orderBy: { key: 'asc' } });
        expect(rows.map((r) => ({ key: r.key, valueJson: r.valueJson, updatedBy: r.updatedBy }))).toEqual(others);
        expect(await audits()).toHaveLength(0);
      } finally {
        await h.prisma.configSetting.deleteMany({ where: { key: { startsWith: `ttl24.otra.${RUN}.` } } });
      }
    });

    it('SPEI-23: sin fila no crea nada', async () => {
      expect(await migrate()).toBe(0);
      expect(await ttlRow()).toBeNull();
      expect(await audits()).toHaveLength(0);
    });

    it('SPEI-23: un pedido pendiente ya creado conserva su `paymentExpiresAt`', async () => {
      await setTtl(72);
      const { order } = await guestOrder();
      expect(plazoHours(order)).toBeGreaterThan(71);
      expect(await migrate()).toBe(1);
      expect((await orderRow(order.id)).paymentExpiresAt).toEqual(order.paymentExpiresAt);
    });
  });

  describe('SPEI-23 — el enlace del correo vive el plazo + 7 días', () => {
    it.each([24, 48])('SPEI-23: plazo %i h ⇒ el enlace de invitado que sale en el correo caduca a plazo + 7 días', async (ttl) => {
      await setTtl(ttl, 'un-super-admin');
      const { order } = await guestOrder();
      const t0 = Date.now();
      const url = await h.app.get(SpeiMailService).orderUrlOf(order, 'es');
      const clear = new URL(url).searchParams.get('token')!;
      const row = await h.prisma.orderAccessToken.findUniqueOrThrow({ where: { tokenHash: createHash('sha256').update(clear).digest('hex') } });
      const lifeHours = (row.expiresAt.getTime() - t0) / HOUR;
      expect(lifeHours).toBeGreaterThan(ttl + 7 * 24 - 1 / 60);
      expect(lifeHours).toBeLessThan(ttl + 7 * 24 + 1 / 60);
    });
  });

  describe('SPEI-24 — recordatorios según el plazo del pedido', () => {
    it('SPEI-24: plazo 24 h ⇒ ningún correo de 24 h (ni recién creado ni con 20 h); el de 6 h sale 1 vez', async () => {
      await setTtl(24);
      const { order, email: to } = await guestOrder();
      await jobs().runReminders();
      await leave(order.id, 20);
      await jobs().runReminders();
      expect(reminders(to, 24)).toHaveLength(0);
      expect(reminders(to, 6)).toHaveLength(0);
      await leave(order.id, 5);
      await jobs().runReminders();
      await jobs().runReminders();
      expect(reminders(to, 6)).toHaveLength(1);
      expect(reminders(to, 24)).toHaveLength(0);
    });

    it.each([25, 72])('SPEI-24: plazo %i h (subido a mano) ⇒ el de 24 h sale 1 vez', async (ttl) => {
      await setTtl(ttl, 'un-super-admin');
      const { order, email: to } = await guestOrder();
      await leave(order.id, 20);
      await jobs().runReminders();
      await jobs().runReminders();
      expect(reminders(to, 24)).toHaveLength(1);
    });

    it('SPEI-24: el plazo es el DEL PEDIDO, no el ajuste vigente (un pedido de 72 h sigue avisando tras bajar a 24)', async () => {
      await setTtl(72, 'un-super-admin');
      const { order, email: to } = await guestOrder();
      await setTtl(24, 'un-super-admin');
      await leave(order.id, 20);
      await jobs().runReminders();
      expect(reminders(to, 24)).toHaveLength(1);
    });
  });
});
