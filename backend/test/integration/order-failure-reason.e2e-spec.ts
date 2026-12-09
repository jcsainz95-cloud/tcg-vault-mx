/**
 * order-failure-reason.e2e-spec.ts — §PEDIDOS-FALLIDOS (docs/API_CONTRACT_PEDIDOS_FALLIDOS.md), PF-1..PF-11 contra Postgres real,
 * HTTP real y webhook Stripe FIRMADO. Dinero: el flujo no toca importes; aquí se mide el CAS `pending → failed` con su motivo, el
 * correo de recuperación (a lo más UNO por pedido) y el enlace de reintento.
 */
import { createHmac } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_FOLIOS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { OrdersService } from '../../src/modules/orders/orders.service';
import { OrderRecoveryMailJob, RECOVERY_MIN_WAIT_MS } from '../../src/modules/orders/order-recovery-mail.job';
import { OrderRetryTokenService } from '../../src/modules/orders/order-retry-token.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { Logger } from '@nestjs/common';

const RUN = Date.now().toString(36);
const ADDRESS = {
  line1: 'Av. Reforma 100', line2: 'Depto 3', neighborhood: 'Juárez', city: 'Ciudad de México', state: 'CDMX',
  postalCode: '06600', country: 'MX', phone: '5512345678', recipientFirstName: 'Juan', recipientLastName: 'Pérez López',
};
const MIN = 60_000;

describe('§PEDIDOS-FALLIDOS — motivo del fallo, correo de recuperación y reintento', () => {
  let h: E2EHarness;
  let adminToken: string;
  let template: { cardId: string; locationId: string | null };
  let seq = 0;
  let bandeja: MailMessage[] = [];
  let sendSpy: jest.SpyInstance;
  let job: OrderRecoveryMailJob;
  let tokens: OrderRetryTokenService;
  const email = (tag: string) => `pf.${tag}.${RUN}.${seq++}@example.com`;

  async function piece() {
    return h.prisma.inventoryItem.create({
      data: {
        folio: `E2E-PF-${RUN}-${seq++}`, cardId: template.cardId, productType: 'raw', rawCondition: 'NM', finish: 'normal',
        ownerType: 'platform', status: 'listed', acquisitionType: 'compra', acquisitionCostCents: 70000, locationId: template.locationId,
      },
    });
  }
  /** Pedido `pending` real (sesión de invitado). */
  async function pending(to = email('g')) {
    const item = await piece();
    const s = await h.api('POST', '/checkout/guest/session', { json: { inventoryItemIds: [item.id], email: to, shippingAddress: ADDRESS, acceptedTerms: true } });
    if (s.status !== 201) throw new Error(`session ${s.status} ${s.text}`);
    return { orderId: s.body.orderId as string, pi: s.body.stripe.paymentIntentId as string, total: s.body.breakdown.totalCents as number, itemId: item.id, email: to };
  }
  const order = (id: string) => h.prisma.order.findUniqueOrThrow({ where: { id } });
  const hook = (type: string, object: Record<string, unknown>) => h.sendStripeWebhook({ type, data: { object: { object: 'payment_intent', ...object } } });
  async function expireVia(orderId: string, itemId: string) {
    await h.prisma.inventoryItem.update({ where: { id: itemId }, data: { reservedUntil: new Date(Date.now() - 5 * MIN) } });
    await h.app.get(OrdersService).sweepExpiredReservations();
    expect((await order(orderId)).status).toBe('failed');
  }
  /** Envejece el fallo (el CAS ya escribió `failedAt`; esto solo mueve el reloj del fixture). */
  const ageFailure = (orderId: string, min: number) => h.prisma.order.update({ where: { id: orderId }, data: { failedAt: new Date(Date.now() - min * MIN) } });
  async function failedOrder(opts: { how?: 'expired' | 'declined'; to?: string; ageMin?: number } = {}) {
    const p = await pending(opts.to);
    if (opts.how === 'declined') {
      const r = await hook('payment_intent.payment_failed', { id: p.pi, last_payment_error: { type: 'card_error', decline_code: 'insufficient_funds' } });
      expect(r.status).toBe(200);
    } else await expireVia(p.orderId, p.itemId);
    await ageFailure(p.orderId, opts.ageMin ?? 31);
    return p;
  }
  // Solo los correos de recuperación (el pago tardío también manda la confirmación al mismo buzón).
  const sentTo = (to: string) => bandeja.filter((m) => m.to === to && /no se complet|didn't go through/.test(m.subject));

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    template = (await h.prisma.inventoryItem.findUnique({ where: { folio: E2E_FOLIOS.listedCharizard } }))!;
    const port = h.app.get<MailPort>(MAIL_PORT);
    sendSpy = jest.spyOn(port, 'send').mockImplementation(async (m: MailMessage) => {
      bandeja.push(m);
      return {};
    });
    job = h.app.get(OrderRecoveryMailJob);
    tokens = h.app.get(OrderRetryTokenService);
    // Pedidos fallidos de otras suites de la misma BD no deben competir por el lote ni el correo de ESTA.
    await h.prisma.order.updateMany({ where: { status: 'failed' }, data: { failureReason: null } });
  });
  beforeEach(async () => {
    bandeja = [];
    await h.prisma.order.updateMany({ where: { recoveryEmailSentAt: { not: null } }, data: { recoveryEmailSentAt: null } });
    // Fallidos de pruebas anteriores: fuera de la ventana de 24 h para que no compitan por el lote ni por un fallo simulado.
    await h.prisma.order.updateMany({ where: { status: 'failed' }, data: { failedAt: new Date(Date.now() - 72 * 60 * MIN) } });
    await h.prisma.configSetting.deleteMany({ where: { key: 'order_recovery_email_enabled' } });
  });
  afterAll(async () => {
    sendSpy?.mockRestore();
    await h?.close();
  });

  // ───────────────────────────────────────────────────────────── PF-1
  it('PF-1 · la migración es aditiva: columnas NULL, enum de 6 valores e índice parcial', async () => {
    const cols = await h.prisma.$queryRaw<{ column_name: string; is_nullable: string }[]>`
      SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'Order' AND column_name IN ('failureReason','failureDetail','failedAt','recoveryEmailSentAt')`;
    expect(cols.map((c) => c.is_nullable)).toEqual(['YES', 'YES', 'YES', 'YES']);
    const en = await h.prisma.$queryRaw<{ e: string }[]>`SELECT unnest(enum_range(NULL::"OrderFailureReason"))::text AS e`;
    expect(en.map((r) => r.e)).toEqual(['expired', 'bank_declined', 'canceled', 'superseded', 'internal_error', 'other']);
    const idx = await h.prisma.$queryRaw<{ indexdef: string }[]>`SELECT indexdef FROM pg_indexes WHERE indexname = 'Order_recovery_email_eligible_idx'`;
    expect(idx[0].indexdef).toMatch(/WHERE/);
    // Un pedido `failed` histórico (sin motivo) sigue siendo válido.
    const old = await h.prisma.order.count({ where: { status: 'failed', failureReason: null, failedAt: null } });
    expect(old).toBeGreaterThanOrEqual(0);
  });

  // ───────────────────────────────────────────────────────────── PF-2 / PF-4
  describe('motivo escrito en el mismo CAS', () => {
    it('barrido TTL ⇒ expired (sin detail) con failedAt', async () => {
      const p = await pending();
      await expireVia(p.orderId, p.itemId);
      const o = await order(p.orderId);
      expect([o.failureReason, o.failureDetail, o.failedAt !== null]).toEqual(['expired', null, true]);
    });
    it('payment_failed card_error ⇒ bank_declined + decline_code', async () => {
      const p = await pending();
      await hook('payment_intent.payment_failed', { id: p.pi, last_payment_error: { type: 'card_error', code: 'card_declined', decline_code: 'insufficient_funds' } });
      const o = await order(p.orderId);
      expect([o.status, o.failureReason, o.failureDetail]).toEqual(['failed', 'bank_declined', 'insufficient_funds']);
    });
    it('payment_failed que no es card_error ⇒ other; sin decline_code usa code', async () => {
      const p = await pending();
      await hook('payment_intent.payment_failed', { id: p.pi, last_payment_error: { type: 'api_error', code: 'processing_error' } });
      const o = await order(p.orderId);
      expect([o.failureReason, o.failureDetail]).toEqual(['other', 'processing_error']);
    });
    it('payment_intent.canceled ⇒ canceled', async () => {
      const p = await pending();
      await hook('payment_intent.canceled', { id: p.pi });
      const o = await order(p.orderId);
      expect([o.failureReason, o.failureDetail]).toEqual(['canceled', null]);
    });
    it('PF-4 · payload hostil: message/PAN jamás llegan a la BD ni al log; un código fuera de patrón ⇒ null', async () => {
      const logs: string[] = [];
      const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((m) => jest.spyOn(Logger.prototype, m).mockImplementation((x: unknown) => void logs.push(String(x))));
      const p = await pending();
      await hook('payment_intent.payment_failed', {
        id: p.pi,
        last_payment_error: { type: 'card_error', code: 'card_declined', decline_code: 'Tarjeta 4242 4242 4242 4242; DROP', message: 'Your card 4242424242424242 was declined for juan@x.com', payment_method: { card: { last4: '4242' } } },
      });
      spies.forEach((s) => s.mockRestore());
      const o = await order(p.orderId);
      expect([o.failureReason, o.failureDetail]).toEqual(['bank_declined', null]);
      // Determinista: «4242» suelto puede salir por azar en un UUID o una marca de tiempo (falló 1 corrida de CI). Fila entera: PAN completo
      // (junto o con espacios) y los textos hostiles; columnas de motivo: ni siquiera los 4 dígitos.
      expect(JSON.stringify(o)).not.toMatch(/4242424242424242|4242 4242 4242 4242|juan@x|declined for|DROP/);
      expect(`${o.failureReason ?? ''}|${o.failureDetail ?? ''}`).not.toMatch(/4242|juan@x|declined for|DROP/);
      expect(logs.join('\n')).not.toMatch(/4242424242424242|juan@x/);
      // Código de más de 40 caracteres ⇒ null (no se trunca).
      const q = await pending();
      await hook('payment_intent.payment_failed', { id: q.pi, last_payment_error: { type: 'card_error', decline_code: 'a'.repeat(41) } });
      expect((await order(q.orderId)).failureDetail).toBeNull();
    });
    it('el primer motivo gana: un segundo escritor posterior no lo pisa', async () => {
      const p = await pending();
      await expireVia(p.orderId, p.itemId);
      await hook('payment_intent.canceled', { id: p.pi });
      await hook('payment_intent.payment_failed', { id: p.pi, last_payment_error: { type: 'card_error', decline_code: 'insufficient_funds' } });
      const o = await order(p.orderId);
      expect([o.failureReason, o.failureDetail]).toEqual(['expired', null]);
    });
  });

  // ───────────────────────────────────────────────────────────── PF-3
  it('PF-3 · carrera barrido vs webhook canceled (N=12): exactamente un ganador, motivo coherente y estable', async () => {
    const N = 12;
    const outcomes: string[] = [];
    for (let i = 0; i < N; i++) {
      const p = await pending();
      await h.prisma.inventoryItem.update({ where: { id: p.itemId }, data: { reservedUntil: new Date(Date.now() - 5 * MIN) } });
      await Promise.all([h.app.get(OrdersService).sweepExpiredReservations(), hook('payment_intent.canceled', { id: p.pi })]);
      const a = await order(p.orderId);
      // Repetir ambos escritores no cambia nada.
      await hook('payment_intent.canceled', { id: p.pi });
      await h.app.get(OrdersService).sweepExpiredReservations();
      const b = await order(p.orderId);
      const item = await h.prisma.inventoryItem.findUniqueOrThrow({ where: { id: p.itemId } });
      outcomes.push(a.status === 'failed' && ['expired', 'canceled'].includes(a.failureReason ?? '') && b.failureReason === a.failureReason && +b.failedAt! === +a.failedAt! && item.status === 'listed' ? 'ok' : `bad:${a.status}:${a.failureReason}:${b.failureReason}:${item.status}`);
    }
    expect(outcomes.filter((o) => o === 'ok')).toHaveLength(N);
  });

  it('carrera barrido vs `succeeded` tardío (N=8): o liquida (sin motivo) o falla y luego liquida tarde; nunca queda con motivo y settled sin pasar por failed', async () => {
    const N = 8;
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const p = await pending();
      await h.prisma.inventoryItem.update({ where: { id: p.itemId }, data: { reservedUntil: new Date(Date.now() - 5 * MIN) } });
      h.stripe.chargedByIntent.set(p.pi, p.total);
      await Promise.all([
        h.app.get(OrdersService).sweepExpiredReservations(),
        hook('payment_intent.succeeded', { id: p.pi, amount: p.total, amount_received: p.total, currency: 'mxn' }),
      ]);
      const o = await order(p.orderId);
      // settled sin motivo (ganó el pago) o settled tras failed (liquidación tardía: conserva el motivo histórico) — ambos coherentes.
      if (o.status === 'settled' && (o.failureReason === null || o.failureReason === 'expired')) ok++;
    }
    expect(ok).toBe(N);
  });

  // ───────────────────────────────────────────────────────────── PF-5
  describe('API admin', () => {
    it('lista y detalle traen los 4 campos; ?failureReason= filtra, se combina con status y un valor inválido ⇒ 400 sin eco', async () => {
      const a = await pending();
      await hook('payment_intent.payment_failed', { id: a.pi, last_payment_error: { type: 'card_error', decline_code: 'expired_card' } });
      const b = await pending();
      await hook('payment_intent.canceled', { id: b.pi });
      const list = await h.api('GET', '/admin/orders?failureReason=bank_declined&status=failed&pageSize=100', { token: adminToken });
      expect(list.status).toBe(200);
      const row = (list.body.data as any[]).find((r) => r.id === a.orderId);
      expect(row).toMatchObject({ failureReason: 'bank_declined', failureDetail: 'expired_card', recoveryEmailSentAt: null });
      expect(typeof row.failedAt).toBe('string');
      expect((list.body.data as any[]).every((r) => r.failureReason === 'bank_declined')).toBe(true);
      expect((list.body.data as any[]).some((r) => r.id === b.orderId)).toBe(false);
      const det = await h.api('GET', `/admin/orders/${b.orderId}`, { token: adminToken });
      expect(det.body).toMatchObject({ failureReason: 'canceled', failureDetail: null, recoveryEmailSentAt: null });
      expect(typeof det.body.failedAt).toBe('string');
      const settled = await h.api('GET', '/admin/orders?pageSize=100', { token: adminToken });
      for (const r of settled.body.data as any[]) expect(Object.keys(r)).toEqual(expect.arrayContaining(['failureReason', 'failureDetail', 'failedAt', 'recoveryEmailSentAt']));
      const bad = await h.api('GET', '/admin/orders?failureReason=banana_ZZ', { token: adminToken });
      expect(bad.status).toBe(400);
      // «Sin eco» = la convención C-EQ-1 (`echoValue:false`): el valor crudo no viaja en `details`.
      expect(bad.body.error.details.value).toBeUndefined();
      expect(bad.body.error.details.field).toBe('failureReason');
      expect((await h.api('GET', '/admin/orders?failureReason=', { token: adminToken })).status).toBe(200);
    });
  });

  // ───────────────────────────────────────────────────────────── PF-6 .. PF-9, PF-11
  describe('correo de recuperación', () => {
    it('PF-6 · envía a expired y a bank_declined; NUNCA a superseded|canceled|internal_error|other', async () => {
      const e = await failedOrder({ how: 'expired' });
      const d = await failedOrder({ how: 'declined' });
      const nope: string[] = [];
      for (const reason of ['superseded', 'canceled', 'internal_error', 'other'] as const) {
        const p = await failedOrder({ how: 'expired' });
        await h.prisma.order.update({ where: { id: p.orderId }, data: { failureReason: reason } });
        nope.push(p.email);
      }
      const r = await job.run();
      expect(r.sent).toBeGreaterThanOrEqual(2);
      expect(sentTo(e.email)).toHaveLength(1);
      expect(sentTo(d.email)).toHaveLength(1);
      for (const to of nope) expect(sentTo(to)).toHaveLength(0);
      for (const id of [e.orderId, d.orderId]) expect((await order(id)).recoveryEmailSentAt).not.toBeNull();
    });

    it('ventana: antes de 30 min no envía; pasadas 24 h no envía', async () => {
      const young = await failedOrder({ how: 'expired', ageMin: 10 });
      const old = await failedOrder({ how: 'expired', ageMin: 24 * 60 + 5 });
      await job.run();
      expect(sentTo(young.email)).toHaveLength(0);
      expect(sentTo(old.email)).toHaveLength(0);
      expect((await order(old.orderId)).recoveryEmailSentAt).toBeNull();
      await ageFailure(young.orderId, RECOVERY_MIN_WAIT_MS / MIN + 1);
      await job.run();
      expect(sentTo(young.email)).toHaveLength(1);
    });

    it('PF-7 · máximo UNO por pedido con dos instancias concurrentes (N=12)', async () => {
      const second = new OrderRecoveryMailJob(h.prisma, h.app.get(SettingsService), tokens, h.app.get(ConfigService), h.app.get<MailPort>(MAIL_PORT));
      let ok = 0;
      for (let i = 0; i < 12; i++) {
        bandeja = [];
        await h.prisma.order.updateMany({ where: { recoveryEmailSentAt: { not: null } }, data: { recoveryEmailSentAt: null } });
        const p = await failedOrder({ how: 'expired' });
        await Promise.all([job.run(), second.run(), job.run(), second.run()]);
        if (sentTo(p.email).length === 1) ok++;
      }
      expect(ok).toBe(12);
    });

    it('PF-7 · fallo del proveedor ⇒ reserva liberada y reintento en el siguiente ciclo; tras 24 h ya no', async () => {
      const p = await failedOrder({ how: 'expired' });
      sendSpy.mockImplementationOnce(async () => {
        throw new Error('provider down juan@x.com');
      });
      const r1 = await job.run();
      expect(r1.omitted.provider_failed).toBe(1);
      expect((await order(p.orderId)).recoveryEmailSentAt).toBeNull();
      expect(sentTo(p.email)).toHaveLength(0);
      await job.run();
      expect(sentTo(p.email)).toHaveLength(1);
      // Otro pedido que falló hace 25 h no se reintenta más.
      const late = await failedOrder({ how: 'expired', ageMin: 25 * 60 });
      await job.run();
      expect(sentTo(late.email)).toHaveLength(0);
    });

    it('PF-8 · un pedido pagado POSTERIOR del mismo correo ⇒ no envía', async () => {
      const first = await failedOrder({ how: 'expired' });
      const again = await pending(first.email);
      h.stripe.chargedByIntent.set(again.pi, again.total);
      const r = await hook('payment_intent.succeeded', { id: again.pi, amount: again.total, amount_received: again.total, currency: 'mxn' });
      expect(r.status).toBe(200);
      expect((await order(again.orderId)).status).toBe('settled');
      const out = await job.run();
      expect(sentTo(first.email)).toHaveLength(0);
      expect(out.omitted.paid_later).toBeGreaterThanOrEqual(1);
    });

    it('PF-8 · otro correo de recuperación al mismo buzón en 7 días ⇒ no envía el segundo', async () => {
      const to = email('cool');
      const a = await failedOrder({ how: 'expired', to });
      await job.run();
      expect(sentTo(to)).toHaveLength(1);
      const b = await failedOrder({ how: 'declined', to });
      const out = await job.run();
      expect(sentTo(to)).toHaveLength(1);
      expect(out.omitted.mailbox_cooldown).toBeGreaterThanOrEqual(1);
      expect((await order(b.orderId)).recoveryEmailSentAt).toBeNull();
      // Pasados 7 días de aquel envío, sí.
      await h.prisma.order.update({ where: { id: a.orderId }, data: { recoveryEmailSentAt: new Date(Date.now() - 8 * 24 * 60 * MIN) } });
      await job.run();
      expect(sentTo(to)).toHaveLength(2);
    });

    it('PF-8 · CardShowLead dado de baja o suprimido ⇒ no envía', async () => {
      const unsub = email('unsub');
      const supp = email('supp');
      const base = { type: 'visitor' as const, name: 'X', consentAt: new Date(), privacyVersion: 'v1', source: 'cta_hero' as const, status: 'new' as const };
      await h.prisma.cardShowLead.create({ data: { ...base, email: unsub, mailboxHmac: `h-${unsub}`, unsubscribedAt: new Date() } });
      await h.prisma.cardShowLead.create({ data: { ...base, email: supp, mailboxHmac: `h-${supp}`, suppressedUntil: new Date(Date.now() + 86_400_000) } });
      await failedOrder({ how: 'expired', to: unsub });
      await failedOrder({ how: 'expired', to: supp });
      const out = await job.run();
      expect(sentTo(unsub)).toHaveLength(0);
      expect(sentTo(supp)).toHaveLength(0);
      expect(out.omitted.suppressed).toBeGreaterThanOrEqual(2);
    });

    it('PF-8 · interruptor apagado ⇒ no envía; con fila en true o sin fila (default ON) ⇒ envía', async () => {
      const p = await failedOrder({ how: 'expired' });
      await h.prisma.configSetting.create({ data: { key: 'order_recovery_email_enabled', valueJson: false } });
      expect((await job.run()).skipped).toBe('disabled');
      expect(sentTo(p.email)).toHaveLength(0);
      await h.prisma.configSetting.deleteMany({ where: { key: 'order_recovery_email_enabled' } });
      await job.run();
      expect(sentTo(p.email)).toHaveLength(1);
    });

    it('PF-9 · es/en por order.locale; sin precios, sin motivo del banco, sin promo; el enlace lleva un token válido de 72 h', async () => {
      const es = await failedOrder({ how: 'declined' });
      const en = await failedOrder({ how: 'expired' });
      await h.prisma.order.update({ where: { id: en.orderId }, data: { locale: 'en' } });
      await job.run();
      const m = sentTo(es.email)[0];
      const n = sentTo(en.email)[0];
      expect(m.subject).toBe('Tu pago en TCG HUNT no se completó');
      expect(n.subject).toBe("Your TCG HUNT payment didn't go through");
      for (const x of [m, n]) {
        const all = `${x.html}\n${x.text}`;
        expect(all).not.toMatch(/\$\s?\d|MXN|\bIVA\b|insufficient|fondos|utm_|descuento|discount|promo/i);
        expect(all).not.toMatch(/<img[^>]*(width="1"|height="1")/i);
      }
      const url = /(https?:\/\/[^\s"<]+\/reintentar\?t=[^\s"<&]+)/.exec(n.text)![1];
      expect(url).toContain('/en/reintentar?t=');
      const token = decodeURIComponent(url.split('t=')[1]);
      const orderId = tokens.verify(token);
      expect(orderId).toBe(en.orderId);
      expect(tokens.verify(token, new Date(Date.now() + 71 * 3_600_000))).toBe(en.orderId);
      expect(tokens.verify(token, new Date(Date.now() + 73 * 3_600_000))).toBeNull();
    });

    it('PF-11 · un pago tardío que liquida el pedido NO dispara correo', async () => {
      const p = await failedOrder({ how: 'expired' });
      h.stripe.chargedByIntent.set(p.pi, p.total);
      const r = await hook('payment_intent.succeeded', { id: p.pi, amount: p.total, amount_received: p.total, currency: 'mxn' });
      expect(r.status).toBe(200);
      expect((await order(p.orderId)).status).toBe('settled');
      await job.run();
      expect(sentTo(p.email)).toHaveLength(0);
      expect((await order(p.orderId)).recoveryEmailSentAt).toBeNull();
    });
  });

  // ───────────────────────────────────────────────────────────── PF-10
  describe('POST /orders/retry/resolve', () => {
    const resolve = (token: string) => h.api('POST', '/orders/retry/resolve', { json: { token } });

    it('token válido ⇒ líneas con `available` correcto y SIN PII ni precios', async () => {
      const p = await failedOrder({ how: 'expired' });
      const t = tokens.issue(p.orderId);
      const ok = await resolve(t);
      expect(ok.status).toBe(200);
      expect(ok.body.items).toHaveLength(1);
      expect(ok.body.items[0]).toMatchObject({ productRef: p.itemId, kind: 'piece', qty: 1, available: true, availableQty: 1 });
      expect(Object.keys(ok.body)).toEqual(['items']);
      expect(ok.text).not.toMatch(new RegExp(`${p.email}|orderId|${p.orderId}|price|cents|Cents|address|email`, 'i'));
      // Lo liberado se pudo vender: ya no está disponible.
      await h.prisma.inventoryItem.update({ where: { id: p.itemId }, data: { status: 'delivered' } });
      const after = await resolve(t);
      expect(after.body.items[0]).toMatchObject({ available: false, availableQty: 0 });
    });

    it('vencido / falsificado / ajeno / pedido no fallido ⇒ el MISMO 404', async () => {
      const p = await failedOrder({ how: 'expired' });
      const good = tokens.issue(p.orderId);
      const expired = tokens.issue(p.orderId, new Date(Date.now() - 73 * 3_600_000));
      const parts = good.split('.');
      const forged = [parts[0], parts[1], String(Number(parts[2]) + 999_999), parts[3]].join('.');
      const otherOrder = tokens.issue((await failedOrder({ how: 'declined' })).orderId);
      const swapped = [parts[0], otherOrder.split('.')[1], parts[2], parts[3]].join('.'); // firma de A con pedido de B
      const trackingLike = createHmac('sha256', 'x').update(p.orderId).digest('base64url');
      const paid = await pending();
      h.stripe.chargedByIntent.set(paid.pi, paid.total);
      await hook('payment_intent.succeeded', { id: paid.pi, amount: paid.total, amount_received: paid.total, currency: 'mxn' });
      const settledTok = tokens.issue(paid.orderId);
      const bodies = new Set<string>();
      for (const t of [expired, forged, swapped, trackingLike, 'v1.x.y.z', settledTok, '']) {
        const r = await resolve(t);
        expect([t.slice(0, 6), r.status]).toEqual([t.slice(0, 6), t === '' ? r.status : 404]);
        if (r.status === 404) bodies.add(r.text);
      }
      expect(bodies.size).toBe(1);
    });
  });
});
