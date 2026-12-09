/**
 * buylist-persona-pb1.e2e-spec.ts — §BUYLIST-PERSONA tras el rechazo de qa (docs/API_CONTRACT_BUYLIST_PERSONA.md §5, criterios 6, 10, 11, 12),
 * por HTTP real contra Postgres REAL y la app Nest real. Propiedad: backend. Paquetería = el DOBLE; correo = un puerto que CAPTURA.
 *
 * | Criterio | Prueba |
 * |---|---|
 * | 10 (PB-1) | marcar → cancelar → re-ofertar → aceptar → recibir → pagar (ofertada y pending_authorization; con `authorize`); `in_person ⇔ tarifa 0` en BD (N≥6) |
 * | 6 (I2)    | correo con intento inmediato + reintento del barrido, máx. 3 intentos EN TOTAL, `mail_failed`/`mail_sent`/`mail_gave_up` (N=4 casos) |
 * | 11 (M2)   | `confirm-shipment` sobre una marcada ⇒ 409 `PERSONA_IN_PERSON`, estado sin cambio |
 * | 12 (M5)   | `buylistPersonaDeadlineDays`: otro super_admin ⇒ 403 `OWNER_ONLY_SETTING`; el dueño ⇒ 200 y rango 3..30 |
 * | M3        | `PUT /admin/settings` con el mismo valor ⇒ 0 auditoría y 0 `dial_change` |
 * | M4        | la bitácora `deadline_close` va en la transacción del cierre |
 */
import { randomBytes } from 'crypto';
import { Role } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail } from './helpers/spend-db';
import { dial, restoreDials } from './helpers/label-db';
import { AuthService } from '../../src/modules/auth/auth.service';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { FakeShippingProvider } from '../../src/modules/shipping-provider/fake-shipping-provider';
import { SHIPPING_PROVIDER_SELECTION } from '../../src/modules/shipping-provider/shipping-provider.module';
import { ShippingProviderSelection } from '../../src/modules/shipping-provider/shipping-provider.factory';
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';

const RUN = randomBytes(4).toString('hex');
const DAY = 24 * 3600 * 1000;
const PAST_NOW = new Date('2026-09-12T18:00:00.000Z');
const FEE = 18000;
const SNAPSHOT = { recipientName: 'Vendedor PB1', line1: 'Calle Privada 12', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5500001111' };

let h: E2EHarness;
const mail = new CaptureMail();
const fake = new FakeShippingProvider();
let sweep: BuylistSweepJobService;
let operator: { id: string; token: string };
let admin: { id: string; token: string };
let other: { id: string; token: string };
let cardId: string;
let seq = 0;

beforeAll(async () => {
  const sel: ShippingProviderSelection = { port: fake, kind: 'fake', urlHosts: ['pro.skydropx.com'], client: null };
  h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail).overrideProvider(SHIPPING_PROVIDER_SELECTION).useValue(sel));
  sweep = h.app.get(BuylistSweepJobService);
  const auth = h.app.get(AuthService);
  const staff = async (role: Role, tag: string) => {
    const u = await h.prisma.user.create({ data: { role, name: `${tag} ${RUN}`, firstName: 'Carla', lastName: 'Fuentes', email: `pb1-${tag}-${RUN}@e2e.local`, emailVerified: true, phone: '5512340000', locale: 'es' } });
    return { id: u.id, token: (await auth.issueTokens(u)).accessToken };
  };
  operator = await staff(Role.vault_operator, 'op');
  admin = await staff(Role.super_admin, 'admin');
  other = await staff(Role.super_admin, 'other');
  cardId = (await h.prisma.card.findFirstOrThrow({ select: { id: true } })).id;
  await dial(h, 'buylist_guide_close_calendar_days', 7);
  await dial(h, 'buylist_persona_deadline_days', 7);
  await dial(h, 'buylist_operator_offer_cap_cents', 150000);
  await dial(h, 'buylist_shipping_fee_cents', FEE);
  await dial(h, 'buylist_minimum_offer_net_cents', 1000);
}, 120_000);

afterAll(async () => {
  if (h) {
    await h.prisma.$executeRawUnsafe(
      `UPDATE "SellRequest" SET "status" = 'expirada', "expiredReason" = 'not_continued', "closedAt" = now()
        WHERE "closedAt" IS NULL AND "userId" IN (SELECT id FROM "User" WHERE email LIKE 'pb1-seller-%')`,
    );
    await restoreDials(h);
    await h.close();
  }
});

beforeEach(() => {
  mail.reset();
});

async function seller() {
  seq += 1;
  const u = await h.prisma.user.create({
    data: { role: 'customer', name: `Vendedora PB1 ${RUN} ${seq}`, firstName: 'Carla', lastName: 'Fuentes', email: `pb1-seller-${RUN}-${seq}@e2e.local`, emailVerified: true, phone: '5511112222', locale: 'es' },
  });
  return { id: u.id, email: u.email!, token: (await h.app.get(AuthService).issueTokens(u)).accessToken };
}

/** Una solicitud `cotizada` sin oferta (lista para `POST …/offer`). */
async function cotizada(gross = 100000) {
  const s = await seller();
  const r = await h.prisma.sellRequest.create({
    data: { userId: s.id, status: 'cotizada', quotedTotalCents: gross, pickupAddressSnapshot: SNAPSHOT },
  });
  const item = await h.prisma.sellRequestItem.create({
    data: { sellRequestId: r.id, cardId, productType: 'raw', rawCondition: 'NM', quotedPriceCents: gross },
  });
  return { id: r.id, itemId: item.id, s, gross };
}

const sr = (id: string) => h.prisma.sellRequest.findUniqueOrThrow({ where: { id } });
const audits = (id: string, action: string) => h.prisma.auditLog.findMany({ where: { entityType: 'SellRequest', entityId: id, action }, orderBy: { createdAt: 'asc' } });
const code = (r: { status: number; body: { error?: { code?: string } } }) => `${r.status}:${r.body?.error?.code ?? ''}`;
const put = (id: string, token = admin.token) => h.api('PUT', `/admin/buylist/${id}/in-person`, { token, json: {} });
const del = (id: string, token = admin.token) => h.api('DELETE', `/admin/buylist/${id}/in-person`, { token });
const offer = (c: { id: string; itemId: string; gross: number }, token = admin.token) =>
  h.api('POST', `/admin/buylist/${c.id}/offer`, {
    token,
    json: { lines: [{ itemId: c.itemId, decision: 'buy', overridePriceCents: c.gross, overrideReason: 'prueba PB-1 de la entrega en persona' }] },
  });
const cancel = (id: string, token = admin.token) => h.api('POST', `/admin/buylist/${id}/offer/cancel`, { token, json: { reason: 'prueba PB-1' } });
const accept = (c: { id: string; s: { token: string } }) => h.api('POST', `/buylist/requests/${c.id}/offer-response`, { token: c.s.token, json: { decision: 'accept' } });

/** recibir → verificar → aprobar → pagar; devuelve lo sellado. */
async function receiveAndPay(c: { id: string; itemId: string }, via: 'ship' | 'in_person', expectedNet: number) {
  if (via === 'ship') {
    expect((await h.api('POST', `/admin/buylist/${c.id}/confirm-shipment`, { token: operator.token, json: {} })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${c.id}/receive`, { token: operator.token, json: {} })).status).toBe(200);
  } else {
    expect((await h.api('POST', `/admin/buylist/${c.id}/receive`, { token: operator.token, json: { idChecked: true } })).status).toBe(200);
  }
  expect((await h.api('POST', `/admin/buylist/${c.id}/verify`, { token: operator.token })).status).toBe(200);
  expect((await h.api('PATCH', `/admin/buylist/items/${c.itemId}/decision`, { token: operator.token, json: { decision: 'approve' } })).status).toBe(200);
  const det = await h.api('GET', `/admin/buylist/${c.id}`, { token: admin.token });
  expect(det.body.payout).toMatchObject({ netCents: expectedNet });
  const paid = await h.api('POST', `/admin/buylist/${c.id}/pay-spei`, { token: admin.token, json: { speiReference: `SPEI-PB1-${RUN}-${c.id.slice(0, 6)}`, expectedNetCents: expectedNet } });
  expect(paid.status).toBe(200);
  return sr(c.id);
}

// ======================================================================================= 10 (PB-1)
describe('criterio 10 (PB-1) — la tarifa se sella siempre desde el deliveryMode vigente', () => {
  it.each([1, 2])('ofertada · marcar → cancelar → re-ofertar → aceptar → recibir → pagar (ronda %i): ship con tarifa vigente y se paga bruto − tarifa', async () => {
    const c = await cotizada();
    expect((await offer(c)).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE, deliveryMode: 'ship' });
    // marcar ⇒ tarifa 0
    expect((await put(c.id)).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'in_person', offerShippingFeeCents: 0, offerNetCents: c.gross });
    // cancelar la oferta ⇒ ship, marca limpia, 1 auditoría `offer_cancelled`
    expect((await cancel(c.id)).status).toBe(200);
    const afterCancel = await sr(c.id);
    expect(afterCancel).toMatchObject({ deliveryMode: 'ship', personaMarkedAt: null, personaMarkedBy: null, status: 'cotizada', offerShippingFeeCents: null });
    const un = await audits(c.id, 'buylist.persona.unmark');
    expect(un.length).toBe(1);
    expect(un[0].after).toMatchObject({ deliveryMode: 'ship', reason: 'offer_cancelled' });
    expect(un[0].before).toMatchObject({ deliveryMode: 'in_person', netCents: c.gross, shippingFeeCents: 0 });
    // re-ofertar ⇒ tarifa VIGENTE, nunca la de la emisión anterior
    expect((await offer(c)).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'ship', offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE });
    expect((await accept(c)).status).toBe(200);
    const paid = await receiveAndPay(c, 'ship', c.gross - FEE);
    expect(paid.payoutNetCents).toBe(c.gross - FEE);
  });

  it('ofertada · marcar de nuevo tras la re-oferta ⇒ neto = bruto y se paga el bruto', async () => {
    const c = await cotizada();
    expect((await offer(c)).status).toBe(200);
    expect((await put(c.id)).status).toBe(200);
    expect((await cancel(c.id)).status).toBe(200);
    expect((await offer(c)).status).toBe(200);
    expect((await put(c.id)).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'in_person', offerShippingFeeCents: 0, offerNetCents: c.gross });
    expect((await accept(c)).status).toBe(200);
    const paid = await receiveAndPay(c, 'in_person', c.gross);
    expect(paid.payoutNetCents).toBe(c.gross);
  });

  it('pending_authorization · marcar → cancelar → re-ofertar: ship, 1 auditoría `offer_cancelled`, tarifa vigente (sin correo al vendedor)', async () => {
    const c = await cotizada(200000);
    const first = await offer(c, operator.token);
    expect(first.status).toBe(202);
    expect(await sr(c.id)).toMatchObject({ status: 'cotizada', offerState: 'pending_authorization', offerShippingFeeCents: FEE });
    expect((await put(c.id)).status).toBe(200); // pending_authorization admite marcar
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'in_person', offerShippingFeeCents: 0, offerNetCents: c.gross });
    expect((await cancel(c.id)).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'ship', personaMarkedAt: null, offerShippingFeeCents: null });
    const un = await audits(c.id, 'buylist.persona.unmark');
    expect(un.length).toBe(1);
    expect(un[0].after).toMatchObject({ reason: 'offer_cancelled' });
    expect((await offer(c, operator.token)).status).toBe(202);
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'ship', offerState: 'pending_authorization', offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE });
    expect((await h.api('POST', `/admin/buylist/${c.id}/offer/authorize`, { token: admin.token })).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ status: 'ofertada', offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE });
  });

  it('pending_authorization · marcar → authorize ⇒ el neto se sella con el modo vigente (bruto); y se paga el bruto', async () => {
    const c = await cotizada(200000);
    expect((await offer(c, operator.token)).status).toBe(202);
    expect((await put(c.id)).status).toBe(200);
    // mezcla heredada (marca con tarifa ≠ 0): `authorize` la sella desde el modo vigente, no copia lo guardado
    await h.prisma.sellRequest.update({ where: { id: c.id }, data: { offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE } });
    expect((await h.api('POST', `/admin/buylist/${c.id}/offer/authorize`, { token: admin.token })).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ status: 'ofertada', deliveryMode: 'in_person', offerShippingFeeCents: 0, offerNetCents: c.gross });
    expect((await accept(c)).status).toBe(200);
    const paid = await receiveAndPay(c, 'in_person', c.gross);
    expect(paid.payoutNetCents).toBe(c.gross);
  });

  it('pending_authorization · marcar y QUITAR la marca ⇒ ship con la tarifa de la oferta; authorize sella bruto − tarifa', async () => {
    const c = await cotizada(200000);
    expect((await offer(c, operator.token)).status).toBe(202);
    expect((await put(c.id)).status).toBe(200);
    expect((await del(c.id)).status).toBe(200); // pending_authorization admite quitar
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'ship', offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE });
    expect((await h.api('POST', `/admin/buylist/${c.id}/offer/authorize`, { token: admin.token })).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ status: 'ofertada', deliveryMode: 'ship', offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE });
  });

  it('el PUT idempotente RE-SELLA si la tarifa ≠ 0 (mezcla heredada): tarifa 0, neto = bruto, sin segundo correo', async () => {
    const c = await cotizada();
    expect((await offer(c)).status).toBe(200);
    expect((await put(c.id)).status).toBe(200);
    await h.prisma.sellRequest.update({ where: { id: c.id }, data: { offerShippingFeeCents: FEE, offerNetCents: c.gross - FEE } });
    mail.reset();
    expect((await put(c.id)).status).toBe(200);
    expect(await sr(c.id)).toMatchObject({ deliveryMode: 'in_person', offerShippingFeeCents: 0, offerNetCents: c.gross });
    expect(mail.sent.length).toBe(0);
    expect((await audits(c.id, 'buylist.persona.mark')).length).toBe(1);
  });

  it('invariante en BD: `in_person ⇔ tarifa 0` en el 100 % de las filas de esta suite (N ≥ 6)', async () => {
    const rows = await h.prisma.$queryRawUnsafe<{ n: bigint; bad: bigint }[]>(
      `SELECT count(*)::bigint AS n,
              count(*) FILTER (WHERE (sr."deliveryMode" = 'in_person') <> (sr."offerShippingFeeCents" = 0))::bigint AS bad
         FROM "SellRequest" sr JOIN "User" u ON u.id = sr."userId"
        WHERE u.email LIKE 'pb1-seller-${RUN}-%' AND sr."offerShippingFeeCents" IS NOT NULL`,
    );
    expect(Number(rows[0].n)).toBeGreaterThanOrEqual(6);
    expect(Number(rows[0].bad)).toBe(0);
  });
});

// ======================================================================================= 11 (M2)
describe('criterio 11 (M2) — confirm-shipment sobre una marcada', () => {
  it('`confirm-shipment` y `declare-shipped` ⇒ 409 PERSONA_IN_PERSON, el estado no cambia; `receive` sigue aceptada → recibida', async () => {
    const c = await cotizada();
    expect((await offer(c)).status).toBe(200);
    expect((await accept(c)).status).toBe(200);
    expect((await put(c.id)).status).toBe(200);
    const conf = await h.api('POST', `/admin/buylist/${c.id}/confirm-shipment`, { token: operator.token, json: {} });
    expect(code(conf)).toBe('409:PERSONA_IN_PERSON');
    expect(code(await h.api('POST', `/buylist/requests/${c.id}/declare-shipped`, { token: c.s.token }))).toBe('409:PERSONA_IN_PERSON');
    const row = await sr(c.id);
    expect(row).toMatchObject({ status: 'aceptada', shipmentConfirmedAt: null, sellerShippedDeclaredAt: null });
    expect((await h.api('POST', `/admin/buylist/${c.id}/receive`, { token: operator.token, json: { idChecked: true } })).status).toBe(200);
    expect((await sr(c.id)).status).toBe('recibida');
  });
});

// ======================================================================================= 6 (I2)
describe('criterio 6 (I2) — correo con intento inmediato y reintento del barrido (máx. 3 intentos en total)', () => {
  const markedMail = (to: string) => mail.sent.filter((m) => m.to === to);
  async function acceptedMarkedWithFailures(fails: number) {
    const c = await cotizada();
    expect((await offer(c)).status).toBe(200);
    expect((await accept(c)).status).toBe(200);
    mail.reset();
    mail.failNext = fails;
    expect((await put(c.id)).status).toBe(200); // un fallo del proveedor NO revierte la marca
    expect((await sr(c.id)).deliveryMode).toBe('in_person');
    return c;
  }
  const count = async (id: string, a: string) => (await audits(id, `buylist.persona.${a}`)).length;

  it('caso 1 · falla el intento inmediato ⇒ 1 `mail_failed`; el barrido lo entrega ⇒ 1 correo y 1 `mail_sent`; otro barrido no repite', async () => {
    const c = await acceptedMarkedWithFailures(1);
    expect(await count(c.id, 'mail_failed')).toBe(1);
    expect(markedMail(c.s.email).length).toBe(0);
    await sweep.run(PAST_NOW);
    expect(markedMail(c.s.email).length).toBe(1);
    expect(await count(c.id, 'mail_sent')).toBe(1);
    await sweep.run(PAST_NOW);
    expect(markedMail(c.s.email).length).toBe(1);
    expect(await count(c.id, 'mail_sent')).toBe(1);
    expect(await count(c.id, 'mail_gave_up')).toBe(0);
  });

  it('caso 2 · proveedor caído el intento inmediato y 1 barrido, recuperado en el 2.º barrido (3.er intento) ⇒ 1 correo y 1 `mail_sent`', async () => {
    const c = await acceptedMarkedWithFailures(2);
    await sweep.run(PAST_NOW);
    expect(markedMail(c.s.email).length).toBe(0);
    expect(await count(c.id, 'mail_failed')).toBe(2);
    await sweep.run(PAST_NOW);
    expect(markedMail(c.s.email).length).toBe(1);
    expect(await count(c.id, 'mail_sent')).toBe(1);
    expect(await count(c.id, 'mail_gave_up')).toBe(0);
  });

  it('caso 3 · 3 fallos ⇒ `mail_gave_up` y NINGÚN 4.º intento (el proveedor caído no se vuelve a tocar)', async () => {
    const c = await acceptedMarkedWithFailures(99);
    await sweep.run(PAST_NOW);
    await sweep.run(PAST_NOW);
    expect(await count(c.id, 'mail_failed')).toBe(3);
    expect(await count(c.id, 'mail_gave_up')).toBe(1);
    const left = mail.failNext;
    await sweep.run(PAST_NOW);
    await sweep.run(PAST_NOW);
    expect(mail.failNext).toBe(left); // ningún intento más consumió el fallo simulado
    expect(await count(c.id, 'mail_failed')).toBe(3);
    expect(await count(c.id, 'mail_gave_up')).toBe(1);
    expect(markedMail(c.s.email).length).toBe(0);
    mail.failNext = 0;
    await sweep.run(PAST_NOW);
    expect(markedMail(c.s.email).length).toBe(0); // y aunque el proveedor vuelva, el evento está cerrado
  });

  it('caso 4 · marca que ya no está vigente al reintentar ⇒ `mail_gave_up` obsoleto, sin correo', async () => {
    const c = await acceptedMarkedWithFailures(1);
    expect((await del(c.id)).status).toBe(200);
    mail.reset();
    await sweep.run(PAST_NOW);
    expect(markedMail(c.s.email).length).toBe(0);
    expect((await audits(c.id, 'buylist.persona.mail_gave_up'))[0].after).toMatchObject({ reason: 'obsolete' });
  });

  it('cierre por plazo (regla 12) · falla el correo de cierre ⇒ `mail_failed` (kind deadline_close) y el barrido lo reintenta hasta entregarlo', async () => {
    const c = await cotizada();
    expect((await offer(c)).status).toBe(200);
    expect((await accept(c)).status).toBe(200);
    expect((await put(c.id)).status).toBe(200);
    await h.prisma.sellRequest.update({ where: { id: c.id }, data: { acceptedAt: new Date(PAST_NOW.getTime() - 10 * DAY), personaMarkedAt: new Date(PAST_NOW.getTime() - 9 * DAY) } });
    mail.reset();
    mail.failNext = 1;
    await sweep.run(PAST_NOW);
    expect(await sr(c.id)).toMatchObject({ status: 'expirada', expiredReason: 'not_continued' });
    expect((await audits(c.id, 'buylist.persona.deadline_close')).length).toBe(1); // M4: en la misma transacción del cierre
    expect((await audits(c.id, 'buylist.persona.mail_failed'))[0].after).toMatchObject({ kind: 'deadline_close' });
    await sweep.run(PAST_NOW);
    expect(mail.sent.filter((m) => m.to === c.s.email && /No recibimos tus cartas en persona/.test(m.text)).length).toBe(1);
    expect((await audits(c.id, 'buylist.persona.mail_sent')).filter((a) => (a.after as { kind?: string }).kind === 'deadline_close').length).toBe(1);
  });
});

// ======================================================================================= M4
describe('M4 — la bitácora `deadline_close` va en la MISMA transacción del cierre', () => {
  it('si la bitácora no puede escribirse, el cierre REVIERTE (la solicitud sigue `aceptada`); sin el fallo, cierra con 1 fila', async () => {
    const mk = async () => {
      const c = await cotizada();
      expect((await offer(c)).status).toBe(200);
      expect((await accept(c)).status).toBe(200);
      expect((await put(c.id)).status).toBe(200);
      await h.prisma.sellRequest.update({ where: { id: c.id }, data: { acceptedAt: new Date(PAST_NOW.getTime() - 10 * DAY), personaMarkedAt: new Date(PAST_NOW.getTime() - 9 * DAY) } });
      return c;
    };
    const bad = await mk();
    const fnName = `pb1_block_${RUN}`;
    await h.prisma.$executeRawUnsafe(
      `CREATE FUNCTION ${fnName}() RETURNS trigger AS $$ BEGIN IF NEW."action" = 'buylist.persona.deadline_close' AND NEW."entityId" = '${bad.id}' THEN RAISE EXCEPTION 'pb1 bitacora bloqueada'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`,
    );
    await h.prisma.$executeRawUnsafe(`CREATE TRIGGER ${fnName} BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION ${fnName}()`);
    try {
      await sweep.run(PAST_NOW);
      expect(await sr(bad.id)).toMatchObject({ status: 'aceptada', closedAt: null });
      expect((await audits(bad.id, 'buylist.persona.deadline_close')).length).toBe(0);
    } finally {
      await h.prisma.$executeRawUnsafe(`DROP TRIGGER ${fnName} ON "AuditLog"`);
      await h.prisma.$executeRawUnsafe(`DROP FUNCTION ${fnName}()`);
    }
    await sweep.run(PAST_NOW);
    expect(await sr(bad.id)).toMatchObject({ status: 'expirada', expiredReason: 'not_continued' });
    expect((await audits(bad.id, 'buylist.persona.deadline_close')).length).toBe(1);
  });
});

// ======================================================================================= 12 (M5) + M3
describe('criterio 12 (M5) y M3 — el plazo solo lo cambia el dueño; el mismo valor no deja rastro', () => {
  let owner: { id: string; token: string };
  let prevOwnerId: string | null = null;
  // La marca de dueño es GLOBAL (una sola cuenta): se devuelve a quien la tenía, o a nadie, para no contaminar a las demás suites.
  afterAll(async () => {
    const { markOwner } = await import('./helpers/spend-db');
    await markOwner(h, prevOwnerId);
  });
  beforeAll(async () => {
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    const u = await h.prisma.user.create({ data: { role: 'super_admin', name: `Dueña PB1 ${RUN}`, firstName: 'Carla', lastName: 'Fuentes', email: `pb1-owner-${RUN}@e2e.local`, emailVerified: true, phone: '5512340001', locale: 'es' } });
    const { markOwner } = await import('./helpers/spend-db');
    await markOwner(h, u.id);
    owner = { id: u.id, token: (await h.app.get(AuthService).issueTokens(u)).accessToken };
  });
  const dialValue = async () => (await h.prisma.configSetting.findUnique({ where: { key: 'buylist_persona_deadline_days' } }))?.valueJson;

  it('otro super_admin con un valor distinto ⇒ 403 OWNER_ONLY_SETTING {keys}, nada escrito; el dueño ⇒ 200; fuera de 3..30 ⇒ 422', async () => {
    const cur = await dialValue();
    const r = await h.api('PUT', '/admin/settings', { token: other.token, json: { buylistPersonaDeadlineDays: 12 } });
    expect(r.status).toBe(403);
    expect(r.body.error).toMatchObject({ code: 'OWNER_ONLY_SETTING', details: { keys: ['buylistPersonaDeadlineDays'] } });
    expect(await dialValue()).toEqual(cur);
    expect((await h.api('PUT', '/admin/settings', { token: owner.token, json: { buylistPersonaDeadlineDays: 12 } })).status).toBe(200);
    expect(await dialValue()).toBe(12);
    for (const v of [2, 31]) expect((await h.api('PUT', '/admin/settings', { token: owner.token, json: { buylistPersonaDeadlineDays: v } })).status).toBe(422);
    expect((await h.api('PUT', '/admin/settings', { token: owner.token, json: { buylistPersonaDeadlineDays: 7 } })).status).toBe(200);
  });

  it('M3 · mismo valor ⇒ 0 filas `settings.update` y 0 `dial_change`; un valor distinto ⇒ 1 y 1', async () => {
    const dc = () => h.prisma.listingPriceRun.count({ where: { trigger: 'dial_change' } });
    const upd = () => h.prisma.auditLog.count({ where: { action: 'settings.update', actorUserId: owner.id } });
    const cur = await h.api<{ fxBufferPct: number }>('GET', '/admin/settings', { token: owner.token });
    const { ListingPriceService } = await import('../../src/modules/pricing/listing-price.service');
    const lp = h.app.get(ListingPriceService);
    await lp.idle();
    const [d0, u0] = [await dc(), await upd()];
    for (let i = 0; i < 3; i++) expect((await h.api('PUT', '/admin/settings', { token: owner.token, json: { fxBufferPct: cur.body.fxBufferPct } })).status).toBe(200);
    await lp.idle();
    expect([await dc(), await upd()]).toEqual([d0, u0]);
    const next = cur.body.fxBufferPct === 0.02 ? 0.03 : 0.02;
    expect((await h.api('PUT', '/admin/settings', { token: owner.token, json: { fxBufferPct: next } })).status).toBe(200);
    await lp.idle();
    expect([await dc(), await upd()]).toEqual([d0 + 1, u0 + 1]);
    expect((await h.api('PUT', '/admin/settings', { token: owner.token, json: { fxBufferPct: cur.body.fxBufferPct } })).status).toBe(200);
    await lp.idle();
  });
});
