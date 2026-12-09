/**
 * buylist-persona.e2e-spec.ts — §BUYLIST-PERSONA (docs/API_CONTRACT_BUYLIST_PERSONA.md §5, criterios 1-9) contra Postgres REAL y la app
 * Nest real. Propiedad: backend. Proveedor de paquetería = el DOBLE (⛔ nunca la red); correo = un puerto que CAPTURA.
 *
 * | Criterio | Prueba |
 * |---|---|
 * | 1 | cliente ⇒ 403; operador con bruto > tope ⇒ 403 `OVER_OPERATOR_CAP`; operador ≤ tope (borde inclusivo) y súper-admin ⇒ 200 |
 * | 2 | marcar en `ofertada`/`aceptada` ⇒ 200; `en_transito`, «ya lo mandé» ⇒ 409 SHIPPED; `recibida` ⇒ 409 LOCKED (PUT y DELETE); cerrada ⇒ 409 |
 * | 3 | guía viva ⇒ cancelada (o tarea), `labelPdfAvailable:false`, sin descuento; N=3 netos = bruto y paridad con el pago |
 * | 4 | marcada sin guía ⇒ aceptar no compra guía (0 llamadas) y comprarla ⇒ 409 |
 * | 5 | 1 fila de bitácora por cambio real; 2 PUT ⇒ 1 fila y 1 correo; PUT ∥ declare-shipped N=10 ⇒ uno 200, otro 409 |
 * | 6 | correo es/en: folio, MX$, plazo, sin dirección ni «imprimir guía»; el fallo del proveedor no revierte |
 * | 7 | `receive` sin `idChecked` ⇒ 422; con él ⇒ `recibida` + `idCheckedBy/At`; INE faltante ⇒ recibida y no pagable |
 * | 8 | regla 8 no cierra una marcada; regla 12 cierra a `deadline_days` con correo; quitar la marca reinicia el reloj |
 * | 9 | `ship` conserva su conducta (regresión) |
 */
import { randomBytes } from 'crypto';
import { Role } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { CaptureMail } from './helpers/spend-db';
import { dial, providerOn, restoreDials } from './helpers/label-db';
import { AuthService } from '../../src/modules/auth/auth.service';
import { MAIL_PORT } from '../../src/modules/mail/mail.port';
import { FakeShippingProvider } from '../../src/modules/shipping-provider/fake-shipping-provider';
import { SHIPPING_PROVIDER_SELECTION } from '../../src/modules/shipping-provider/shipping-provider.module';
import { ShippingProviderSelection } from '../../src/modules/shipping-provider/shipping-provider.factory';
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';

const RUN = randomBytes(4).toString('hex');
const DAY = 24 * 3600 * 1000;
/** Un «ahora» PASADO para el barrido: sus reglas no alcanzan filas de otras suites (todas nacen con fechas reales). */
const PAST_NOW = new Date('2026-09-11T18:00:00.000Z');
const purchase = (at: Date = new Date()) => ({
  providerRateId: 'rate-persona',
  chosenRateJson: { priceCents: 15000, carrierLabel: 'Estafeta' },
  rateChosenByUserId: operator.id,
  rateChosenAt: at,
  labelPurchasedAt: at,
  packageCode: '4G',
  declaredValueCents: 250000,
  insuredValueCents: 150000,
});
const SNAPSHOT = { recipientName: 'Vendedor Persona', line1: 'Calle Privada 12', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5500001111' };

let h: E2EHarness;
const mail = new CaptureMail();
const fake = new FakeShippingProvider();
let sweep: BuylistSweepJobService;
let operator: { id: string; token: string };
let admin: { id: string; token: string };
let cardId: string;
let seq = 0;

beforeAll(async () => {
  const sel: ShippingProviderSelection = { port: fake, kind: 'fake', urlHosts: ['pro.skydropx.com'], client: null };
  h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail).overrideProvider(SHIPPING_PROVIDER_SELECTION).useValue(sel));
  sweep = h.app.get(BuylistSweepJobService);
  const auth = h.app.get(AuthService);
  const staff = async (role: Role, tag: string) => {
    const u = await h.prisma.user.create({ data: { role, name: `${tag} ${RUN}`, firstName: 'Carla', lastName: 'Fuentes', email: `pers-${tag}-${RUN}@e2e.local`, emailVerified: true, phone: '5512340000', locale: 'es' } });
    return { id: u.id, token: (await auth.issueTokens(u)).accessToken };
  };
  operator = await staff(Role.vault_operator, 'op');
  admin = await staff(Role.super_admin, 'admin');
  cardId = (await h.prisma.card.findFirstOrThrow({ select: { id: true } })).id;
  await dial(h, 'buylist_guide_close_calendar_days', 7);
  await dial(h, 'buylist_persona_deadline_days', 7);
  await dial(h, 'buylist_operator_offer_cap_cents', 150000);
}, 120_000);

/** Lo que esta suite deja vivo contamina a las demás (cola `awaitingGuide`, reclamos de entrada): se cierra todo lo de sus vendedores. */
async function neutralizeLeftovers(): Promise<void> {
  const mine = `SELECT sr.id FROM "SellRequest" sr JOIN "User" u ON u.id = sr."userId" WHERE u.email LIKE 'pers-seller-%'`;
  await h.prisma.$executeRawUnsafe(
    `UPDATE "ShipmentRequest" SET "labelProcessingSince" = NULL,
            "providerCanceledAt" = CASE WHEN "providerShipmentId" IS NOT NULL THEN COALESCE("providerCanceledAt", now()) END,
            "providerCancelReason" = CASE WHEN "providerShipmentId" IS NOT NULL THEN COALESCE("providerCancelReason", 'auto_close') END,
            "providerCancelConfirmedAt" = CASE WHEN "providerShipmentId" IS NOT NULL THEN COALESCE("providerCancelConfirmedAt", now()) END,
            "status" = 'cancelado'
      WHERE "sellRequestId" IN (${mine})`,
  );
  await h.prisma.$executeRawUnsafe(
    `UPDATE "SellRequest" SET "status" = 'expirada', "expiredReason" = 'not_continued', "closedAt" = now(), "guideCancellationPendingAt" = NULL
      WHERE "closedAt" IS NULL AND id IN (${mine})`,
  );
}

afterAll(async () => {
  if (h) {
    await neutralizeLeftovers();
    await restoreDials(h);
    await h.close();
  }
});

beforeEach(() => {
  mail.reset();
  fake.cancelOutcomes.length = 0;
});

// ======================================================================================= fixtures
async function seller(locale: 'es' | 'en' = 'es') {
  seq += 1;
  const u = await h.prisma.user.create({
    data: { role: 'customer', name: `Vendedora ${RUN} ${seq}`, firstName: 'Carla', lastName: 'Fuentes', email: `pers-seller-${RUN}-${seq}@e2e.local`, emailVerified: true, phone: '5511112222', locale },
  });
  const token = (await h.app.get(AuthService).issueTokens(u)).accessToken;
  return { id: u.id, email: u.email!, token };
}

type Over = Record<string, unknown>;
/** Una solicitud `aceptada` con su oferta congelada (bruto, tarifa, neto). */
async function accepted(over: Over = {}, o: { gross?: number; fee?: number; locale?: 'es' | 'en' } = {}) {
  const s = await seller(o.locale);
  const gross = o.gross ?? 150000;
  const fee = o.fee ?? 18000;
  const sr = await h.prisma.sellRequest.create({
    data: {
      userId: s.id,
      status: 'aceptada',
      acceptedAt: new Date(PAST_NOW.getTime() - 8 * DAY),
      offerState: 'sent',
      offerSentAt: new Date(PAST_NOW.getTime() - 9 * DAY),
      offerGrossCents: gross,
      offerShippingFeeCents: fee,
      offerNetCents: Math.max(0, gross - fee),
      quotedTotalCents: gross,
      pickupAddressSnapshot: SNAPSHOT,
      ...over,
    },
  });
  await h.prisma.sellRequestItem.create({
    data: { sellRequestId: sr.id, cardId, productType: 'raw', rawCondition: 'NM', offerDecision: 'buy', offeredPriceCents: gross, quotedPriceCents: gross },
  });
  return { sr, s };
}

async function inbound(sellRequestId: string, over: Over = {}) {
  return h.prisma.shipmentRequest.create({
    data: {
      kind: 'buylist_inbound',
      sellRequestId,
      userId: null,
      orderId: null,
      status: 'solicitado',
      addressSnapshot: SNAPSHOT,
      shippingFeeCents: 0,
      priceConvention: 'IVA_INCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
      ...over,
    },
  });
}

async function liveSkydropxGuide(sellRequestId: string) {
  const pid = `sdx-pers-${RUN}-${randomBytes(4).toString('hex')}`;
  const tracking = `TRK${randomBytes(4).toString('hex')}`;
  const row = await inbound(sellRequestId, {
    status: 'guia',
    labelSource: 'skydropx',
    providerShipmentId: pid,
    carrier: 'estafeta',
    trackingNumber: tracking,
    ...purchase(),
    shippingCostCents: 15000,
  });
  await h.prisma.shipmentPaidLabel.create({ data: { providerShipmentId: pid, shipmentRequestId: row.id, origin: 'response', chargedCents: 15000 } });
  await h.prisma.sellRequest.update({
    where: { id: sellRequestId },
    data: { shipmentCarrier: 'Estafeta', shipmentTrackingNumber: tracking, guideSentAt: new Date(), shipDeadlineAt: new Date(Date.now() + 3 * DAY) },
  });
  return { row, pid, tracking };
}

const sr = (id: string) => h.prisma.sellRequest.findUniqueOrThrow({ where: { id } });
const shr = (id: string) => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
const put = (id: string, token = admin.token) => h.api('PUT', `/admin/buylist/${id}/in-person`, { token, json: {} });
const del = (id: string, token = admin.token) => h.api('DELETE', `/admin/buylist/${id}/in-person`, { token });
const audits = (id: string, action: string) => h.prisma.auditLog.findMany({ where: { entityType: 'SellRequest', entityId: id, action } });
const code = (r: { status: number; body: { error?: { code?: string } } }) => `${r.status}:${r.body?.error?.code ?? ''}`;

// ======================================================================================= 1
describe('criterio 1 — quién marca', () => {
  it('cliente ⇒ 403 en PUT y DELETE; nada se escribe', async () => {
    const { sr: r, s } = await accepted();
    expect((await put(r.id, s.token)).status).toBe(403);
    expect((await del(r.id, s.token)).status).toBe(403);
    expect((await sr(r.id)).deliveryMode).toBe('ship');
  });

  it('operador con bruto > tope ⇒ 403 OVER_OPERATOR_CAP (PUT y DELETE); ≤ tope (borde inclusivo) y súper-admin ⇒ 200', async () => {
    const over = await accepted({}, { gross: 150001 });
    const r1 = await put(over.sr.id, operator.token);
    expect(code(r1)).toBe('403:OVER_OPERATOR_CAP');
    expect(r1.body.error.details).toMatchObject({ grossCents: 150001, capCents: 150000 });
    expect(code(await del(over.sr.id, operator.token))).toBe('403:OVER_OPERATOR_CAP');
    expect((await sr(over.sr.id)).deliveryMode).toBe('ship');
    const edge = await accepted({}, { gross: 150000 });
    expect((await put(edge.sr.id, operator.token)).status).toBe(200);
    expect((await sr(edge.sr.id)).deliveryMode).toBe('in_person');
    // súper-admin sin tope
    expect((await put(over.sr.id, admin.token)).status).toBe(200);
    expect((await sr(over.sr.id)).deliveryMode).toBe('in_person');
  });
});

// ======================================================================================= 2
describe('criterio 2 — cuándo se puede marcar o quitar', () => {
  it('oferta enviada (`ofertada`) y `aceptada` ⇒ 200; queda `personaMarkedAt/By`', async () => {
    const a = await accepted();
    const o = await accepted({ status: 'ofertada', acceptedAt: null });
    expect((await put(a.sr.id)).status).toBe(200);
    expect((await put(o.sr.id)).status).toBe(200);
    for (const id of [a.sr.id, o.sr.id]) {
      const row = await sr(id);
      expect(row.deliveryMode).toBe('in_person');
      expect(row.personaMarkedBy).toBe(admin.id);
      expect(row.personaMarkedAt).not.toBeNull();
    }
  });

  it('`en_transito` y «ya lo mandé» ⇒ 409 PERSONA_ALREADY_SHIPPED', async () => {
    const t = await accepted({ status: 'en_transito', shipmentConfirmedAt: new Date() });
    const d = await accepted({ sellerShippedDeclaredAt: new Date() });
    expect(code(await put(t.sr.id))).toBe('409:PERSONA_ALREADY_SHIPPED');
    expect(code(await put(d.sr.id))).toBe('409:PERSONA_ALREADY_SHIPPED');
    expect(code(await del(t.sr.id))).toBe('409:PERSONA_ALREADY_SHIPPED');
    expect((await sr(t.sr.id)).deliveryMode).toBe('ship');
  });

  it('`recibida` o posterior ⇒ 409 PERSONA_LOCKED (marcar y quitar, también si ya estaba marcada); cerrada ⇒ 409 PERSONA_NOT_ALLOWED', async () => {
    const rec = await accepted({ status: 'recibida', receivedAt: new Date() });
    const recMarked = await accepted({ status: 'recibida', receivedAt: new Date(), deliveryMode: 'in_person', personaMarkedAt: new Date() });
    const verif = await accepted({ status: 'verificacion', receivedAt: new Date(), verifiedAt: new Date() });
    expect(code(await put(rec.sr.id))).toBe('409:PERSONA_LOCKED');
    expect(code(await del(rec.sr.id))).toBe('409:PERSONA_LOCKED');
    expect(code(await del(recMarked.sr.id))).toBe('409:PERSONA_LOCKED');
    expect(code(await put(recMarked.sr.id))).toBe('409:PERSONA_LOCKED');
    expect(code(await put(verif.sr.id))).toBe('409:PERSONA_LOCKED');
    expect((await sr(recMarked.sr.id)).deliveryMode).toBe('in_person');
    const closed = await accepted({ status: 'expirada', expiredReason: 'not_continued', closedAt: new Date() });
    expect(code(await put(closed.sr.id))).toBe('409:PERSONA_NOT_ALLOWED');
    expect(code(await del(closed.sr.id))).toBe('409:PERSONA_NOT_ALLOWED');
    const cotizada = await accepted({ status: 'cotizada', offerState: null, offerSentAt: null, offerGrossCents: null, offerNetCents: null, offerShippingFeeCents: null, acceptedAt: null });
    expect(code(await put(cotizada.sr.id))).toBe('409:PERSONA_NOT_ALLOWED');
  });

  it('solicitud inexistente ⇒ 404', async () => {
    expect((await put('00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});

// ======================================================================================= 3
describe('criterio 3 — guía comprada y neto', () => {
  it('con guía viva de Skydropx: se cancela por D22 (`cancel` llamado, fila `cancelado`), `labelPdfAvailable` pasa de true a false, la tienda absorbe el costo', async () => {
    const { sr: r, s } = await accepted();
    const g = await liveSkydropxGuide(r.id);
    const pdf = async () => (await h.api('GET', `/buylist/requests/${r.id}`, { token: s.token })).body.labelPdfAvailable;
    expect(await pdf()).toBe(true);
    const before = fake.callsOf('cancel').length;
    const res = await put(r.id);
    expect(res.status).toBe(200);
    expect(fake.callsOf('cancel').slice(before).map((c) => (c.input as { providerShipmentId: string }).providerShipmentId)).toEqual([g.pid]);
    expect(await shr(g.row.id)).toMatchObject({ status: 'cancelado', providerCancelReason: 'auto_close' });
    expect(await pdf()).toBe(false);
    // sin descuento al vendedor: neto = bruto, envío 0 (admin y cuenta)
    expect(res.body).toMatchObject({ deliveryMode: 'in_person', offerGrossCents: 150000, offerShippingFeeCents: 0, offerNetCents: 150000, inboundShipment: null });
    const row = await sr(r.id);
    expect(row).toMatchObject({ offerShippingFeeCents: 0, offerNetCents: 150000, guideSentAt: null, shipDeadlineAt: null });
    const log = (await audits(r.id, 'buylist.persona.mark'))[0];
    expect(log.after).toMatchObject({ grossCents: 150000, netCents: 150000, shippingFeeCents: 0, guideCancelled: true, guideCostAbsorbedCents: 15000 });
    expect(log.before).toMatchObject({ netCents: 132000, shippingFeeCents: 18000 });
    const mine = await h.api('GET', `/buylist/requests/${r.id}`, { token: s.token });
    expect(mine.body).toMatchObject({ deliveryMode: 'in_person', labelPdfAvailable: false, inboundCarrier: null });
    expect(mine.body.personaDueAt).toBe(new Date(Math.max(row.acceptedAt!.getTime(), row.personaMarkedAt!.getTime()) + 7 * DAY).toISOString());
  });

  it('el doble NIEGA la cancelación ⇒ tarea «cancelar guía no usada» (reintenta sola) y la marca prospera', async () => {
    const { sr: r } = await accepted();
    const g = await liveSkydropxGuide(r.id);
    fake.cancelOutcomes.push({ ok: false, code: 'not_cancellable', message: 'prueba' });
    expect((await put(r.id)).status).toBe(200);
    const after = await sr(r.id);
    expect(after.deliveryMode).toBe('in_person');
    expect(after.guideCancellationPendingAt).not.toBeNull();
    expect(after.shipmentTrackingNumber).toBe(g.tracking);
  });

  it.each([
    [150000, 18000],
    [20000, 18000],
    [10000, 18000], // el neto anunciado era 0: sin guía el vendedor recibe el bruto íntegro
  ])('N=3 · bruto %i con envío %i ⇒ neto = bruto y paridad con `computePayoutNetCents` (DTO admin = columna sellada)', async (gross, fee) => {
    const { sr: r } = await accepted({}, { gross, fee });
    const res = await put(r.id);
    expect(res.status).toBe(200);
    expect(res.body.offerNetCents).toBe(gross);
    expect(res.body.offerShippingFeeCents).toBe(0);
    const row = await sr(r.id);
    expect(row.offerNetCents).toBe(gross);
    expect(row.offerGrossCents! - row.offerShippingFeeCents!).toBe(row.offerNetCents);
  });

  it('quitar la marca restituye la tarifa congelada y el neto de la oferta, y reabre la fila de entrada para una guía nueva', async () => {
    const { sr: r } = await accepted();
    const g = await liveSkydropxGuide(r.id);
    expect((await put(r.id)).status).toBe(200);
    expect((await shr(g.row.id)).status).toBe('cancelado');
    const t0 = new Date();
    const res = await del(r.id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ deliveryMode: 'ship', offerShippingFeeCents: 18000, offerNetCents: 132000 });
    const row = await sr(r.id);
    expect(row).toMatchObject({ deliveryMode: 'ship', personaMarkedAt: null, offerShippingFeeCents: 18000, offerNetCents: 132000, shipmentTrackingNumber: null });
    expect(row.inboundGuideClockStartedAt!.getTime()).toBeGreaterThanOrEqual(t0.getTime() - 1000);
    expect((await shr(g.row.id)).status).toBe('solicitado');
    expect((await audits(r.id, 'buylist.persona.unmark')).length).toBe(1);
  });
});

// ======================================================================================= 4
describe('criterio 4 — marcada sin guía no compra guía', () => {
  it('marcar en `ofertada` y aceptar ⇒ 0 llamadas a Skydropx y ninguna fila con guía; abrir/comprar guía ⇒ 409 GUIDE_NOT_ALLOWED', async () => {
    const { sr: r, s } = await accepted(
      { status: 'ofertada', acceptedAt: null, offerAcceptDeadlineAt: new Date(Date.now() + 5 * DAY) },
      { gross: 100000 },
    );
    expect((await put(r.id)).status).toBe(200);
    await providerOn(h);
    const calls = fake.calls.length;
    const acc = await h.api('POST', `/buylist/requests/${r.id}/offer-response`, { token: s.token, json: { decision: 'accept' } });
    expect(acc.status).toBe(200);
    expect(fake.calls.length).toBe(calls);
    expect((await sr(r.id)).status).toBe('aceptada');
    const open = await h.api('POST', `/admin/buylist/${r.id}/inbound-shipment`, { token: admin.token, json: {} });
    expect(code(open)).toBe('409:GUIDE_NOT_ALLOWED');
    expect(open.body.error.details.reason).toBe('in_person');
    const cap = await h.api('POST', `/admin/buylist/${r.id}/guide`, { token: admin.token, json: { carrier: 'Estafeta', trackingNumber: 'X-1' } });
    expect(code(cap)).toBe('409:GUIDE_NOT_ALLOWED');
    expect(await h.prisma.shipmentRequest.count({ where: { sellRequestId: r.id } })).toBe(0);
    // no figura en la cola «esperando guía»
    const q = await h.api('GET', '/admin/buylist?awaitingGuide=true&pageSize=100', { token: admin.token });
    expect(JSON.stringify(q.body)).not.toContain(r.id);
  });
});

// ======================================================================================= 5
describe('criterio 5 — auditoría, idempotencia y carrera', () => {
  it('2 PUT seguidos ⇒ 1 fila de bitácora y 1 correo; 2 DELETE ⇒ 1 fila; el cambio real deja bruto y neto antes/después', async () => {
    const { sr: r } = await accepted();
    expect((await put(r.id)).status).toBe(200);
    expect((await put(r.id)).status).toBe(200);
    const marks = await audits(r.id, 'buylist.persona.mark');
    expect(marks.length).toBe(1);
    expect(marks[0].actorUserId).toBe(admin.id);
    expect(marks[0].before).toMatchObject({ netCents: 132000 });
    expect(marks[0].after).toMatchObject({ grossCents: 150000, netCents: 150000, guideCancelled: false });
    expect(mail.sent.filter((m) => /entrega en persona/i.test(m.subject)).length).toBe(1);
    expect((await del(r.id)).status).toBe(200);
    expect((await del(r.id)).status).toBe(200);
    expect((await audits(r.id, 'buylist.persona.unmark')).length).toBe(1);
  });

  it('PUT ∥ declare-shipped, N=10 rondas: exactamente uno gana y el otro recibe 409; nunca queda marcada Y declarada', async () => {
    const outcomes: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const { sr: r, s } = await accepted();
      const [a, b] = await Promise.all([put(r.id), h.api('POST', `/buylist/requests/${r.id}/declare-shipped`, { token: s.token })]);
      const row = await sr(r.id);
      const putWon = a.status === 200;
      const declWon = b.status === 200;
      expect(putWon !== declWon).toBe(true);
      expect(putWon ? code(b) : code(a)).toMatch(/^409:PERSONA_(IN_PERSON|ALREADY_SHIPPED)$/);
      expect(row.deliveryMode === 'in_person' && row.sellerShippedDeclaredAt !== null).toBe(false);
      expect(row.deliveryMode === 'in_person').toBe(putWon);
      outcomes.push(putWon ? 'persona' : 'envio');
    }
    expect(outcomes.length).toBe(10);
  });

  it('declare-shipped sobre una marcada ⇒ 409 PERSONA_IN_PERSON y no sella nada', async () => {
    const { sr: r, s } = await accepted();
    expect((await put(r.id)).status).toBe(200);
    const d = await h.api('POST', `/buylist/requests/${r.id}/declare-shipped`, { token: s.token });
    expect(code(d)).toBe('409:PERSONA_IN_PERSON');
    expect((await sr(r.id)).sellerShippedDeclaredAt).toBeNull();
  });
});

// ======================================================================================= 6
describe('criterio 6 — el correo', () => {
  it.each([
    ['es' as const, /Acordamos contigo entregar tus cartas en persona/, /Lleva tu INE original/, /\$1,500\.00/, /7 días/],
    ['en' as const, /We agreed with you to receive your cards in person/, /Bring your original ID/, /\$1,500\.00/, /7 days/],
  ])('%s: folio, MX$ del bruto, plazo; sin dirección ni «imprimir guía»; guía anterior cancelada se avisa', async (locale, intro, ine, money, days) => {
    const { sr: r, s } = await accepted({}, { locale });
    await liveSkydropxGuide(r.id);
    expect((await put(r.id)).status).toBe(200);
    const m = mail.sent.filter((x) => x.to === s.email);
    expect(m.length).toBe(1);
    for (const part of [m[0].text, m[0].html]) {
      expect(part).toMatch(intro);
      expect(part).toContain(r.id);
      expect(part).not.toMatch(/imprimir|print/i);
      expect(part).not.toContain('Calle Privada');
    }
    expect(m[0].text).toMatch(ine);
    expect(m[0].text).toMatch(money);
    expect(m[0].text).toMatch(days);
    expect(m[0].text).toMatch(locale === 'es' ? /guía anterior quedó cancelada/ : /previous label was cancelled/);
  });

  it('el fallo del proveedor de correo NO revierte la marca', async () => {
    const { sr: r } = await accepted();
    mail.failNext = 1;
    expect((await put(r.id)).status).toBe(200);
    expect((await sr(r.id)).deliveryMode).toBe('in_person');
    expect(mail.sent.length).toBe(0);
  });
});

// ======================================================================================= 7
describe('criterio 7 — recepción en persona', () => {
  const receive = (id: string, json: Record<string, unknown> = {}) => h.api('POST', `/admin/buylist/${id}/receive`, { token: operator.token, json });

  it('sin `idChecked` ⇒ 422 PERSONA_ID_CHECK_REQUIRED y nada se mueve; con `idChecked:true` ⇒ `recibida` directo desde `aceptada`, con quién y cuándo', async () => {
    const { sr: r } = await accepted({}, { gross: 100000 });
    expect((await put(r.id)).status).toBe(200);
    for (const body of [{}, { receivedVia: 'in_person' }, { idChecked: false }]) {
      expect(code(await receive(r.id, body))).toBe('422:PERSONA_ID_CHECK_REQUIRED');
    }
    expect((await sr(r.id)).status).toBe('aceptada');
    const ok = await receive(r.id, { idChecked: true });
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('recibida');
    const row = await sr(r.id);
    expect(row).toMatchObject({ status: 'recibida', receivedVia: 'in_person', idCheckedBy: operator.id });
    expect(row.idCheckedAt).not.toBeNull();
    expect(row.receivedAt).not.toBeNull();
    // repetir ⇒ 200 idempotente sin re-sellar el cotejo
    const again = await receive(r.id, { idChecked: true });
    expect(again.status).toBe(200);
    expect((await sr(r.id)).idCheckedAt!.getTime()).toBe(row.idCheckedAt!.getTime());
    // marcar/quitar ya no (LOCKED)
    expect(code(await del(r.id))).toBe('409:PERSONA_LOCKED');
  });

  it('`receivedVia:"in_person"` sobre una NO marcada ⇒ 409 PERSONA_NOT_MARKED; `ship` sobre una marcada ⇒ 400', async () => {
    const plain = await accepted({ status: 'en_transito', shipmentConfirmedAt: new Date() });
    expect(code(await receive(plain.sr.id, { receivedVia: 'in_person' }))).toBe('409:PERSONA_NOT_MARKED');
    const marked = await accepted();
    expect((await put(marked.sr.id)).status).toBe(200);
    expect(code(await receive(marked.sr.id, { receivedVia: 'ship', idChecked: true }))).toBe('400:VALIDATION_ERROR');
  });

  it('INE no en archivo (KYC sin verificar) ⇒ se RECIBE pero no se paga', async () => {
    const { sr: r } = await accepted({ ineRequired: true, ineProvided: false }, { gross: 400000 });
    expect((await put(r.id)).status).toBe(200);
    expect((await receive(r.id, { idChecked: true })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${r.id}/verify`, { token: operator.token })).status).toBe(200);
    const pay = await h.api('POST', `/admin/buylist/${r.id}/pay-spei`, { token: admin.token, json: { speiReference: `SPEI-PERS-${RUN}`, expectedNetCents: 400000 } });
    expect(pay.status).toBeGreaterThanOrEqual(400);
    const row = await sr(r.id);
    expect(row.paidAt).toBeNull();
    expect(row.payoutNetCents).toBeNull();
  });

  it('paridad con el pago: tras `verify` y la decisión, `payout.netCents` = bruto íntegro y `pay-spei` sella ese neto', async () => {
    const { sr: r } = await accepted({}, { gross: 100000, fee: 18000 });
    const item = await h.prisma.sellRequestItem.findFirstOrThrow({ where: { sellRequestId: r.id } });
    expect((await put(r.id)).status).toBe(200);
    expect((await receive(r.id, { idChecked: true })).status).toBe(200);
    expect((await h.api('POST', `/admin/buylist/${r.id}/verify`, { token: operator.token })).status).toBe(200);
    expect((await h.api('PATCH', `/admin/buylist/items/${item.id}/decision`, { token: operator.token, json: { decision: 'approve' } })).status).toBe(200);
    const det = await h.api('GET', `/admin/buylist/${r.id}`, { token: admin.token });
    expect(det.body.payout).toMatchObject({ grossCents: 100000, shippingFeeCents: 0, netCents: 100000 });
    const paid = await h.api('POST', `/admin/buylist/${r.id}/pay-spei`, { token: admin.token, json: { speiReference: `SPEI-PERS-${RUN}-ok`, expectedNetCents: 100000 } });
    expect(paid.status).toBe(200);
    expect((await sr(r.id)).payoutNetCents).toBe(100000);
  });
});

// ======================================================================================= 8
describe('criterio 8 — el reloj propio', () => {
  it('la regla 8 («sin guía») NO cierra una marcada; sí cierra la gemela sin marca (regresión)', async () => {
    const marked = await accepted();
    const plain = await accepted();
    expect((await put(marked.sr.id)).status).toBe(200);
    // la marca es de hoy: el reloj propio (desde la última de aceptación y marca) aún no vence
    const run = await sweep.run(PAST_NOW);
    expect(run.notContinued).toBeGreaterThanOrEqual(1);
    expect((await sr(plain.sr.id)).status).toBe('expirada');
    expect((await sr(marked.sr.id)).status).toBe('aceptada');
  });

  it('regla 12: sin `receive` tras `deadline_days` del ÚLTIMO entre aceptación y marca ⇒ cierre sin culpa con correo y bitácora `persona_no_delivery`', async () => {
    const old = await accepted({ deliveryMode: 'in_person', personaMarkedAt: new Date(PAST_NOW.getTime() - 8 * DAY), personaMarkedBy: admin.id });
    // marcada hace 3 d aunque aceptada hace 8: el plazo corre desde la marca (el último)
    const recent = await accepted({ deliveryMode: 'in_person', personaMarkedAt: new Date(PAST_NOW.getTime() - 3 * DAY), personaMarkedBy: admin.id });
    await h.prisma.sellRequest.updateMany({ where: { id: { in: [old.sr.id, recent.sr.id] } }, data: { offerShippingFeeCents: 0 } });
    await sweep.run(PAST_NOW);
    const closed = await sr(old.sr.id);
    expect(closed).toMatchObject({ status: 'expirada', expiredReason: 'not_continued', declinedBy: null });
    expect(closed.closedAt).not.toBeNull();
    expect((await audits(old.sr.id, 'buylist.persona.deadline_close'))[0].after).toMatchObject({ reason: 'persona_no_delivery', deadlineDays: 7 });
    const m = mail.sent.filter((x) => x.to === old.s.email);
    expect(m.length).toBe(1);
    expect(m[0].text).toContain('No recibimos tus cartas en persona');
    expect(m[0].text).not.toMatch(/cobr(o|ó) algo|se te cobrará/);
    expect((await sr(recent.sr.id)).status).toBe('aceptada');
    // una segunda pasada no re-cierra ni re-envía
    mail.reset();
    await sweep.run(PAST_NOW);
    expect(mail.sent.filter((x) => x.to === old.s.email).length).toBe(0);
  });

  it('el plazo sale del dial: con 14 días la de 8 días sigue abierta', async () => {
    const r = await accepted({ deliveryMode: 'in_person', personaMarkedAt: new Date(PAST_NOW.getTime() - 8 * DAY), personaMarkedBy: admin.id });
    await dial(h, 'buylist_persona_deadline_days', 14);
    try {
      await sweep.run(PAST_NOW);
      expect((await sr(r.sr.id)).status).toBe('aceptada');
      const dto = await h.api('GET', `/admin/buylist/${r.sr.id}`, { token: admin.token });
      expect(new Date(dto.body.personaDueAt).getTime()).toBe(new Date(PAST_NOW.getTime() - 8 * DAY + 14 * DAY).getTime());
    } finally {
      await dial(h, 'buylist_persona_deadline_days', 7);
    }
  });

  it('la marca ya no corre el reloj de guía; quitarla lo reinicia desde ese momento (la regla 8 no cierra de inmediato)', async () => {
    const { sr: r } = await accepted();
    expect((await put(r.id)).status).toBe(200);
    expect((await del(r.id)).status).toBe(200);
    const row = await sr(r.id);
    expect(row.inboundGuideClockStartedAt).not.toBeNull();
    await sweep.run(PAST_NOW); // PAST_NOW es anterior al reinicio: la regla 8 no la alcanza
    expect((await sr(r.id)).status).toBe('aceptada');
  });

  it('un dial fuera de rango ⇒ 422 (3..30)', async () => {
    for (const v of [2, 31, 7.5]) {
      const res = await h.api('PUT', '/admin/settings', { token: admin.token, json: { buylistPersonaDeadlineDays: v } });
      expect(res.status).toBe(422);
    }
  });
});

// ======================================================================================= 9
describe('criterio 9 — regresión `ship`', () => {
  it('sin marca: «ya lo mandé» sigue sellando, la guía se captura a mano y el DTO dice `ship`', async () => {
    const { sr: r, s } = await accepted();
    const d = await h.api('POST', `/buylist/requests/${r.id}/declare-shipped`, { token: s.token });
    expect(d.status).toBe(200);
    expect((await sr(r.id)).sellerShippedDeclaredAt).not.toBeNull();
    const { sr: r2 } = await accepted();
    const g = await h.api('POST', `/admin/buylist/${r2.id}/guide`, { token: admin.token, json: { carrier: 'Estafeta', trackingNumber: `R-${RUN}` } });
    expect(g.status).toBe(200);
    const det = await h.api('GET', `/admin/buylist/${r2.id}`, { token: admin.token });
    expect(det.body).toMatchObject({ deliveryMode: 'ship', personaMarkedAt: null, personaDueAt: null });
  });

  it('quitar sobre una no marcada ⇒ 200 idempotente sin bitácora; `receive` de siempre exige `en_transito` (409 desde `aceptada`)', async () => {
    const { sr: r } = await accepted();
    expect((await del(r.id)).status).toBe(200);
    expect((await audits(r.id, 'buylist.persona.unmark')).length).toBe(0);
    const rec = await h.api('POST', `/admin/buylist/${r.id}/receive`, { token: operator.token, json: {} });
    expect(code(rec)).toBe('409:INVALID_TRANSITION');
  });
});

// ======================================================================================= 10
describe('colas del panel — `deliveryMode` por fila (contrato §3)', () => {
  const markedAt = new Date(PAST_NOW.getTime() - DAY);
  const rowOf = (body: { data: Array<{ sellRequestId: string; deliveryMode?: string }> }, id: string) => body.data.find((x) => x.sellRequestId === id);

  it('«autorizar oferta»: la marcada en persona dice `in_person` y la normal `ship`', async () => {
    const pending = { status: 'cotizada' as const, offerState: 'pending_authorization' as const, offerPreparedAt: new Date(PAST_NOW.getTime() - 20 * DAY), offerPreparedBy: operator.id };
    const a = await accepted({ ...pending, deliveryMode: 'in_person', personaMarkedAt: markedAt });
    const b = await accepted({ ...pending });
    const res = await h.api('GET', '/admin/buylist/offers/pending-authorization?page=1&pageSize=100', { token: admin.token });
    expect(res.status).toBe(200);
    expect(rowOf(res.body, a.sr.id)?.deliveryMode).toBe('in_person');
    expect(rowOf(res.body, b.sr.id)?.deliveryMode).toBe('ship');
  });

  it('«guías por cancelar»: la marcada en persona dice `in_person` y la normal `ship`', async () => {
    const task = { guideCancellationPendingAt: new Date(PAST_NOW.getTime() - 20 * DAY), shipmentCarrier: 'DHL' };
    const a = await accepted({ ...task, shipmentTrackingNumber: `PA${RUN}`, deliveryMode: 'in_person', personaMarkedAt: markedAt });
    const b = await accepted({ ...task, shipmentTrackingNumber: `PB${RUN}` });
    const res = await h.api('GET', '/admin/buylist/guides/pending-cancellation?page=1&pageSize=100', { token: operator.token });
    expect(res.status).toBe(200);
    expect(rowOf(res.body, a.sr.id)?.deliveryMode).toBe('in_person');
    expect(rowOf(res.body, b.sr.id)?.deliveryMode).toBe('ship');
  });
});
