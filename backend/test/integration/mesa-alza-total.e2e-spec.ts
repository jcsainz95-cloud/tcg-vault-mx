/**
 * mesa-alza-total.e2e-spec.ts — 💰 §MESA-ALZA-TOTAL «tras un alza, el total vuelve a pasar por la INE y por el tope por solicitud»
 * (API_CONTRACT_MESA_ALZA_TOTAL, criterios 1 a 12), por HTTP contra Postgres REAL. Propiedad: backend.
 */
import { ES, HUGE, Made, MesaKit, Who, codeOf } from './helpers/mesa-alza-kit';
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';
import { sendIneRequestMail } from '../../src/modules/buylist/buylist-ine';
import { MAIL_PORT, MailPort } from '../../src/modules/mail/mail.port';

jest.setTimeout(400_000);

const INE_SUBJECT = 'TCG HUNT — Necesitamos tu identificación';
const DAY = 24 * 3600 * 1000;

describe('E2E — §MESA-ALZA-TOTAL', () => {
  const k = new MesaKit('mat');
  beforeAll(() => k.setUp());
  afterAll(() => k.tearDown());
  beforeEach(async () => {
    await k.resetDials();
    await kyc();
    k.mails.length = 0;
  });

  // ───────────────────────────── andamio ─────────────────────────────
  /** El expediente del vendedor. Sin override de tope (rigen los diales). */
  async function kyc(o: { front?: boolean; back?: boolean; status?: 'pending' | 'verified' | 'rejected' | 'none'; perRequest?: number | null; perMonth?: number | null } = {}) {
    const data = {
      ineFrontKey: (o.front ?? true) ? 'kyc/ma-front' : null,
      ineBackKey: (o.back ?? true) ? 'kyc/ma-back' : null,
      kycStatus: o.status ?? ('pending' as const),
      capPerRequestCentsOverride: o.perRequest ?? null,
      capPerMonthCentsOverride: o.perMonth === undefined ? HUGE : o.perMonth,
    };
    await k.h.prisma.kycProfile.update({ where: { userId: k.userId }, data });
  }
  const noIne = () => kyc({ front: false, back: false });
  const threshold = (c: number) => k.dial('ine_threshold_cents', c);
  const perRequest = (c: number) => k.dial('buylist_cap_per_request_cents', c);
  const go = (who: Who, itemId: string, cents: number, more: Record<string, unknown> = {}) => k.approve(who, itemId, { ...ES, expectedApprovedCents: cents, ...more });
  const ineMails = () => k.mails.filter((m) => m.subject === INE_SUBJECT);
  const marks = async (id: string) =>
    (await k.h.prisma.auditLog.findMany({ where: { entityType: 'SellRequest', entityId: id, action: 'buylist.raise.held' }, orderBy: { createdAt: 'asc' } })).map(
      (a) => a.after as { reason: string; itemId: string; grossCents: number },
    );
  const ineRequired = async (id: string) => (await k.request(id)).ineRequired;
  /** Lo que ningún freno puede tocar: líneas, estado y total. */
  async function money(id: string): Promise<string> {
    const items = (await k.rows(id)).sort((a, b) => a.id.localeCompare(b.id));
    const r = await k.request(id);
    return JSON.stringify([items, r.status, r.approvedTotalCents, r.closedAt, r.receivedAt]);
  }
  const answer = (r: { status: number; body: { error?: { code: string; details?: Record<string, unknown> } } }) => [...codeOf(r), r.body.error?.details];
  /** G = `total`: pactado 200000 + 50000; la segunda llega y sube. */
  const at = (total: number) => k.received([{ p: 200_000 }, { p: 50_000, v: total - 200_000 }]);
  const sweep = (now = new Date()) => k.h.app.get(BuylistSweepJobService).run(now);

  // ═════════ 1 · el umbral, borde inclusivo, para todo rol ═════════
  it.each<Who>(['operator', 'admin'])('1 (%s): G = 300000 sin INE ⇒ 422 y cero escrituras de línea y total; 299999 pasa', async (who) => {
    await threshold(300_000);
    await k.cap(400_000);
    await noIne();
    const m = await at(300_000);
    const before = await money(m.id);
    const r = await go(who, m.items[1], 100_000);
    expect(answer(r)).toEqual([422, 'INE_REQUIRED', { sellRequestId: m.id, grossCents: 300_000, itemId: m.items[1], agreedCents: 50_000, approveCents: 100_000, reason: 'missing' }]);
    expect(await money(m.id)).toBe(before);
    expect(await marks(m.id)).toEqual([{ reason: 'ine_missing', itemId: m.items[1], grossCents: 300_000 }]);
    const edge = await at(299_999);
    expect(codeOf(await go(who, edge.items[1], 99_999))).toEqual([200, null]);
    expect([await ineRequired(edge.id), await marks(edge.id)]).toEqual([false, []]);
  });

  // ═════════ 2 · qué es «INE válida» ═════════
  it.each([
    ['sin llaves', { front: false, back: false }, 'missing'],
    ['solo frente', { back: false }, 'missing'],
    ['solo reverso', { front: false }, 'missing'],
    ['rechazada con llaves', { status: 'rejected' as const }, 'rejected'],
    ['verificada sin llaves', { front: false, back: false, status: 'verified' as const }, 'missing'],
  ])('2: %s ⇒ 422 con su `reason` (aunque `ineProvided` del alta diga que sí)', async (_n, state, reason) => {
    await threshold(300_000);
    const m = await at(300_000);
    await k.h.prisma.sellRequest.update({ where: { id: m.id }, data: { ineProvided: true } });
    await kyc(state);
    const before = await money(m.id);
    const r = await go('admin', m.items[1], 100_000);
    expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([422, 'INE_REQUIRED', reason]);
    expect(await money(m.id)).toBe(before);
    expect(await marks(m.id)).toEqual([{ reason: `ine_${reason}`, itemId: m.items[1], grossCents: 300_000 }]);
    if (reason === 'rejected') expect([await ineRequired(m.id), k.mails.length]).toEqual([false, 0]);
  });

  it('2: `pending` con las dos llaves pasa', async () => {
    await threshold(300_000);
    const m = await at(300_000);
    expect(codeOf(await go('admin', m.items[1], 100_000))).toEqual([200, null]);
  });

  // ═════════ 3 · `ineRequired` ya encendida ═════════
  it('3: `ineRequired` y INE rechazada, G bajo el umbral ⇒ 422; al pactado 200', async () => {
    const m = await at(260_000);
    await k.h.prisma.sellRequest.update({ where: { id: m.id }, data: { ineRequired: true } });
    await kyc({ status: 'rejected' });
    const r = await go('admin', m.items[1], 60_000);
    expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([422, 'INE_REQUIRED', 'rejected']);
    expect((await k.line(m.items[1])).approvedPriceCents).toBeNull();
    expect(codeOf(await k.approve('admin', m.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
  });

  // ═════════ 4 · ofertar y autorizar ═════════
  /** Solicitud cotizada, sin oferta todavía. */
  async function quoted(): Promise<Made> {
    return (k as unknown as { create(l: { p: number }[]): Promise<Made> }).create([{ p: 1 }]);
  }
  const offer = (who: Who, m: Made) =>
    k.h.api<{ error?: { code: string; details?: Record<string, unknown> } }>('POST', `/admin/buylist/${m.id}/offer`, {
      token: k.tokens[who],
      json: { lines: m.items.map((itemId) => ({ itemId, decision: 'buy' })) },
    });
  const authorize = (m: Made) => k.h.api<{ error?: { code: string; details?: Record<string, unknown> } }>('POST', `/admin/buylist/${m.id}/offer/authorize`, { token: k.tokens.admin, json: {} });

  it('4: oferta con INE rechazada sobre el umbral ⇒ 422, sin oferta ni correo; bajo el umbral y sin `ineRequired`, sale', async () => {
    const m = await quoted();
    await threshold(1);
    await kyc({ status: 'rejected' });
    k.mails.length = 0;
    const r = await offer('admin', m);
    expect([...codeOf(r), r.body.error?.details?.reason, r.body.error?.details?.sellRequestId]).toEqual([422, 'INE_REQUIRED', 'rejected', m.id]);
    expect(Object.keys(r.body.error?.details ?? {}).sort()).toEqual(['grossCents', 'reason', 'sellRequestId']);
    expect([(await k.request(m.id)).offerState, (await k.request(m.id)).status, k.mails.length]).toEqual([null, 'cotizada', 0]);
    await threshold(HUGE);
    expect((await offer('admin', m)).status).toBeLessThan(300);
    expect((await k.request(m.id)).offerState).toBe('sent');
  });

  it.each([
    ['rechazada', { status: 'rejected' as const }, 'rejected'],
    ['sin archivo', { front: false, back: false }, 'missing'],
  ])('4: autorizar con la INE %s sobre el umbral ⇒ 422, sin correo y la oferta sigue pendiente', async (_n, state, reason) => {
    const m = await quoted();
    await threshold(1);
    await k.cap(1);
    expect((await offer('operator', m)).status).toBeLessThan(300);
    expect((await k.request(m.id)).offerState).toBe('pending_authorization');
    await kyc(state);
    k.mails.length = 0;
    const r = await authorize(m);
    const gross = (await k.request(m.id)).offerGrossCents;
    expect(answer(r)).toEqual([422, 'INE_REQUIRED', { sellRequestId: m.id, grossCents: gross, reason }]);
    const row = await k.request(m.id);
    expect([row.offerState, row.status, row.offerSentAt, k.mails.length]).toEqual(['pending_authorization', 'cotizada', null, 0]);
    await kyc();
    expect((await authorize(m)).status).toBeLessThan(300);
    expect((await k.request(m.id)).offerState).toBe('sent');
  });

  // ═════════ 5 · súper-admin sobre el tope por solicitud ═════════
  it('5: súper-admin con INE, G = 320000: solo pasa con las DOS cifras vigentes; la bitácora lo dice', async () => {
    await threshold(300_000);
    await perRequest(300_000);
    const m = await at(320_000);
    const line = m.items[1];
    const before = await money(m.id);
    const details = {
      itemId: line,
      agreedCents: 50_000,
      approveCents: 120_000,
      payout: { grossCents: 320_000, shippingFeeCents: 0, netCents: 320_000 },
      ineMissing: null,
      overRequestCap: { grossCents: 320_000, capCents: 300_000 },
    };
    for (const body of [{ ...ES }, { ...ES, expectedApprovedCents: 120_000 }, { ...ES, expectedApprovedCents: 120_000, expectedRequestGrossCents: 319_999 }, { ...ES, expectedRequestGrossCents: 320_000 }]) {
      expect(answer(await k.approve('admin', line, body))).toEqual([409, 'PRICE_INCREASE_NOT_CONFIRMED', details]);
    }
    expect(await money(m.id)).toBe(before);
    expect([await marks(m.id), await ineRequired(m.id), k.mails.length]).toEqual([[], false, 0]);
    expect(codeOf(await go('admin', line, 120_000, { expectedRequestGrossCents: 320_000 }))).toEqual([200, null]);
    const audit = await k.h.prisma.auditLog.findFirstOrThrow({ where: { entityId: line, action: 'buylist.item.approve' } });
    expect(audit.after).toMatchObject({ requestGrossCents: 320_000, requestCapCents: 300_000, overRequestCap: true });
  });

  it('5: G dentro del tope — `expectedRequestGrossCents` se ignora y la bitácora dice `false`', async () => {
    await perRequest(300_000);
    const m = await at(300_000);
    expect(codeOf(await go('admin', m.items[1], 100_000, { expectedRequestGrossCents: 1 }))).toEqual([200, null]);
    const audit = await k.h.prisma.auditLog.findFirstOrThrow({ where: { entityId: m.items[1], action: 'buylist.item.approve' } });
    expect(audit.after).toMatchObject({ requestCapCents: 300_000, overRequestCap: false });
  });

  // ═════════ 6 · el borde del tope por solicitud y el override ═════════
  it('6: G = tope pasa; un centavo más frena al operador (422 con sus cifras)', async () => {
    await perRequest(300_000);
    await k.cap(HUGE);
    const edge = await at(300_000);
    expect(codeOf(await go('operator', edge.items[1], 100_000))).toEqual([200, null]);
    const over = await at(300_001);
    const before = await money(over.id);
    const r = await go('operator', over.items[1], 100_001);
    expect(answer(r)).toEqual([422, 'BUYLIST_LIMIT_EXCEEDED', { scope: 'per_request_raise', capCents: 300_000, wouldBeCents: 300_001, itemId: over.items[1], agreedCents: 50_000, approveCents: 100_001 }]);
    expect(await money(over.id)).toBe(before);
    expect([await marks(over.id), await ineRequired(over.id), k.mails.length]).toEqual([[{ reason: 'request_cap', itemId: over.items[1], grossCents: 300_001 }], false, 0]);
  });

  it('6: el override del vendedor (100000) manda sobre el dial: 90000 → 120000 ⇒ 422', async () => {
    await kyc({ perRequest: 100_000 });
    const m = await k.received([{ p: 40_000 }, { p: 50_000, v: 80_000 }]);
    const r = await go('operator', m.items[1], 80_000);
    expect([...codeOf(r), r.body.error?.details?.capCents, r.body.error?.details?.wouldBeCents]).toEqual([422, 'BUYLIST_LIMIT_EXCEEDED', 100_000, 120_000]);
  });

  // ═════════ 7 · el tope de línea pasa a ser el mensual en el `approve` confirmable ═════════
  it('7: una carta a 450000 con INE: el súper-admin confirma y repetirlo es 200; al operador lo frena el tope por solicitud', async () => {
    await perRequest(300_000);
    await k.dial('buylist_cap_per_month_cents', 1_000_000);
    await kyc({ perMonth: null });
    const m = await k.received([{ p: 1667, v: 450_000 }]);
    expect(codeOf(await go('admin', m.items[0], 450_000, { expectedRequestGrossCents: 450_000 }))).toEqual([200, null]);
    expect(codeOf(await k.approve('admin', m.items[0], ES))).toEqual([200, null]);
    expect((await k.line(m.items[0])).approvedPriceCents).toBe(450_000);
    await k.cap(500_000);
    const op = await k.received([{ p: 1667, v: 450_000 }]);
    const r = await go('operator', op.items[0], 450_000);
    expect([...codeOf(r), r.body.error?.details?.scope]).toEqual([422, 'BUYLIST_LIMIT_EXCEEDED', 'per_request_raise']);
  });

  it('7: sobre el tope mensual sigue `APPROVED_PRICE_CAP_EXCEEDED`', async () => {
    await perRequest(300_000);
    await k.dial('buylist_cap_per_month_cents', 1_000_000);
    await kyc({ perMonth: null });
    const m = await k.received([{ p: 1667, v: 1_000_001 }]);
    const r = await go('admin', m.items[0], 1_000_001, { expectedRequestGrossCents: 1_000_001 });
    expect([...codeOf(r), r.body.error?.details?.cap]).toEqual([422, 'APPROVED_PRICE_CAP_EXCEEDED', 1_000_000]);
  });

  // ═════════ 8 · el orden: INE antes que los topes; el CAS antes que todo ═════════
  it('8: operador sin INE y sobre ambos topes ⇒ 409 con `ineMissing`; confirmando, 422 y correo; con la INE, 403', async () => {
    await threshold(300_000);
    await perRequest(300_000);
    await k.cap(150_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    const line = m.items[1];
    const first = await k.approve('operator', line, ES);
    expect(answer(first)).toEqual([
      409,
      'PRICE_INCREASE_NOT_CONFIRMED',
      { itemId: line, agreedCents: 50_000, approveCents: 200_000, payout: { grossCents: 400_000, shippingFeeCents: 0, netCents: 400_000 }, ineMissing: { grossCents: 400_000 }, overRequestCap: null },
    ]);
    expect([await ineRequired(m.id), k.mails.length]).toEqual([false, 0]);
    const second = await go('operator', line, 200_000);
    expect([...codeOf(second), second.body.error?.details?.reason]).toEqual([422, 'INE_REQUIRED', 'missing']);
    expect([await ineRequired(m.id), ineMails().length]).toEqual([true, 1]);
    await kyc();
    expect(codeOf(await go('operator', line, 200_000))).toEqual([403, 'OVER_OPERATOR_CAP']);
    expect((await marks(m.id)).map((x) => x.reason)).toEqual(['ine_missing', 'ine_missing', 'operator_cap']);
  });

  it('8: un cambio concurrente ⇒ `CONCURRENT_UPDATE`, sin marca, sin `ineRequired` ni correo', async () => {
    const m = await k.shipped([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    // La versión queda escrita con INE en regla; después desaparece el archivo y la solicitud cruza el umbral.
    await k.ok('POST', `/admin/buylist/${m.id}/receive`, k.tokens.admin, { items: [{ itemId: m.items[1], receivedLanguage: 'es' }] });
    await threshold(300_000);
    await noIne();
    const svc = k.svc as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
    const real = svc.assertApprovedPriceWithinCap.bind(k.svc);
    k.mails.length = 0;
    let mails = -1;
    const gate = jest.spyOn(svc, 'assertApprovedPriceWithinCap').mockImplementation(async (...a: unknown[]) => {
      await real(...a);
      await k.ok('POST', `/admin/buylist/items/${m.items[1]}/revise-price`, k.tokens.admin, { revisedPriceCents: 1000, reasonCode: 'other', note: 'llego marcada' });
      mails = k.mails.length;
    });
    try {
      const r = await k.approve('admin', m.items[1], { expectedApprovedCents: 200_000 });
      expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([409, 'CONFLICT', 'CONCURRENT_UPDATE']);
    } finally {
      gate.mockRestore();
    }
    expect([await marks(m.id), await ineRequired(m.id), k.mails.length]).toEqual([[], false, mails]);
  });

  // ═════════ 9 · `receive` con `items`: las alzas suman juntas ═════════
  const receive = (who: Who, m: Made, items?: { itemId: string; receivedLanguage: 'es' }[]) =>
    k.h.api<{ error?: { code: string; details?: Record<string, unknown> } }>('POST', `/admin/buylist/${m.id}/receive`, { token: k.tokens[who], json: items ? { items } : {} });
  const both = (m: Made) => m.items.map((itemId) => ({ itemId, receivedLanguage: 'es' as const }));

  it.each<Who>(['operator', 'admin'])('9 (%s): un `receive` cuyas cartas solo juntas cruzan el umbral ⇒ 422 sin tocar nada; sin `items`, 200', async (who) => {
    await threshold(250_000);
    await noIne();
    const m = await k.shipped([{ p: 100_000, v: 160_000 }, { p: 50_000, v: 100_000 }]);
    const before = await money(m.id);
    const r = await receive(who, m, both(m));
    expect(answer(r)).toEqual([422, 'INE_REQUIRED', { sellRequestId: m.id, grossCents: 260_000, itemId: m.items[0], agreedCents: 100_000, approveCents: 160_000, reason: 'missing' }]);
    expect(await money(m.id)).toBe(before);
    expect([await ineRequired(m.id), k.mails.length]).toEqual([false, 0]);
    expect(await marks(m.id)).toEqual([{ reason: 'ine_missing', itemId: m.items[0], grossCents: 260_000 }]);
    expect((await receive(who, m)).status).toBe(200);
  });

  it('9: `receive` sobre el tope por solicitud — al operador 422, al súper-admin 200 sin campo nuevo', async () => {
    await perRequest(250_000);
    const m = await k.shipped([{ p: 100_000, v: 160_000 }, { p: 50_000, v: 100_000 }]);
    const before = await money(m.id);
    const r = await receive('operator', m, both(m));
    expect(answer(r)).toEqual([422, 'BUYLIST_LIMIT_EXCEEDED', { scope: 'per_request_raise', capCents: 250_000, wouldBeCents: 260_000, itemId: m.items[0], agreedCents: 100_000, approveCents: 160_000 }]);
    expect(await money(m.id)).toBe(before);
    expect((await receive('admin', m, both(m))).status).toBe(200);
  });

  // ═════════ 10 · pedir la INE: solo tras confirmar, y un solo correo ═════════
  it('10: sin confirmar o con otra cifra (`approve`, `adjust`, monto tecleado) ⇒ 409, sin `ineRequired`, correo ni campana', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.unoffered([{ p: 100_000 }, { p: 200_000 }]);
    const before = await money(m.id);
    for (const decision of ['approve', 'adjust']) {
      for (const extra of [{}, { expectedApprovedCents: 149_999 }]) {
        const r = await k.decide('admin', m.items[0], { decision, approvedPriceCents: 150_000, receivedLanguage: 'en', ...extra });
        expect([...codeOf(r), r.body.error?.details?.ineMissing]).toEqual([409, 'PRICE_INCREASE_NOT_CONFIRMED', { grossCents: 350_000 }]);
      }
    }
    expect(await money(m.id)).toBe(before);
    expect([await ineRequired(m.id), k.mails.length, await bell()]).toEqual([false, 0, []]);
    expect((await marks(m.id)).map((x) => x.reason)).toEqual(Array(4).fill('ine_missing'));
    const r = await k.decide('admin', m.items[0], { decision: 'adjust', approvedPriceCents: 150_000, expectedApprovedCents: 150_000, receivedLanguage: 'en' });
    expect([...codeOf(r), r.body.error?.details?.reason]).toEqual([422, 'INE_REQUIRED', 'missing']);
    expect([await ineRequired(m.id), ineMails().length]).toEqual([true, 1]);
  });

  async function forget(id: string) {
    await k.h.prisma.auditLog.deleteMany({ where: { entityId: id, action: { startsWith: 'buylist.ine.' } } });
    k.mails.length = 0;
  }

  it.each([false, true])('10: confirmar dos veces seguidas y a la vez (`ineRequired` previa = %s), 20 rondas ⇒ un correo', async (already) => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    const sent: number[] = [];
    const codes: string[] = [];
    for (let round = 0; round < 20; round++) {
      await k.h.prisma.sellRequest.update({ where: { id: m.id }, data: { ineRequired: already } });
      await forget(m.id);
      const pair = await Promise.all([go('admin', m.items[1], 200_000), go('operator', m.items[1], 200_000)]);
      const third = await go('admin', m.items[1], 200_000);
      codes.push([...pair, third].map((r) => r.status).join('+'));
      sent.push(ineMails().length);
    }
    process.stdout.write(`[10 already=${already}] estados=${JSON.stringify(count(codes))} correos=${JSON.stringify(count(sent.map(String)))}\n`);
    expect(codes).toEqual(Array(20).fill('422+422+422'));
    expect(sent).toEqual(Array(20).fill(1));
    expect(await ineRequired(m.id)).toBe(true);
  });
  const count = (xs: string[]) => xs.reduce<Record<string, number>>((a, x) => ({ ...a, [x]: (a[x] ?? 0) + 1 }), {});

  /** El siguiente envío del correo de la INE falla. */
  /** Envejece el pedido y sus intentos: el siguiente barrido es «el de mañana». */
  const daily = async (id: string) => {
    await k.h.prisma.auditLog.updateMany({
      where: { entityId: id, action: { in: ['buylist.ine.requested', 'buylist.ine.mail_attempt'] } },
      data: { createdAt: new Date(Date.now() - 25 * 3600 * 1000) },
    });
    await sweep();
  };
  /** Cuántas anotaciones `buylist.ine.*` tiene la solicitud, por tipo. */
  async function ineCount(id: string): Promise<Record<string, number>> {
    const rows = await k.h.prisma.auditLog.findMany({ where: { entityId: id, action: { startsWith: 'buylist.ine.' } }, select: { action: true } });
    const out: Record<string, number> = {};
    for (const { action } of rows) out[action.slice('buylist.ine.'.length)] = (out[action.slice('buylist.ine.'.length)] ?? 0) + 1;
    return out;
  }

  function failMails() {
    const port = k.h.app.get<MailPort>(MAIL_PORT);
    const spy = port.send as jest.Mock;
    const good = spy.getMockImplementation()!;
    let tries = 0;
    spy.mockImplementation(async (msg: { subject: string }) => {
      if (msg.subject === INE_SUBJECT) {
        tries += 1;
        throw new Error('proveedor caído para x@example.test');
      }
      return good(msg);
    });
    return { tries: () => tries, restore: () => spy.mockImplementation(good) };
  }

  it('10: si el correo falla, el barrido reintenta hasta 3 intentos en total; con la INE subida, ninguno', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    const f = failMails();
    try {
      expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
      expect(f.tries()).toBe(1);
      await sweep(); // recién intentado: todavía no toca
      expect(f.tries()).toBe(1);
      for (let i = 0; i < 4; i++) await daily(m.id);
      expect(f.tries()).toBe(3);
      // Otra solicitud que falla una vez y luego sube su INE: no se reintenta.
      const n = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
      expect(codeOf(await go('admin', n.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
      await kyc();
      await daily(n.id);
      expect(f.tries()).toBe(4);
    } finally {
      f.restore();
    }
  });

  it('10: el reintento que sí sale queda como enviado y no se repite', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    const f = failMails();
    try {
      await go('admin', m.items[1], 200_000);
    } finally {
      f.restore();
    }
    k.mails.length = 0;
    await daily(m.id);
    await daily(m.id);
    expect(ineMails()).toHaveLength(1);
    expect(await ineCount(m.id)).toEqual({ requested: 1, mail_attempt: 2, mail_failed: 1, mail_sent: 1 });
  });

  /** El pedido quedó anotado hace `ageMs` y ni un intento ni un resultado (corte entre pedir y enviar). */
  async function requestedWithoutResult(ageMs: number): Promise<Made> {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
    await k.h.prisma.auditLog.deleteMany({ where: { entityId: m.id, action: { in: ['buylist.ine.mail_attempt', 'buylist.ine.mail_sent', 'buylist.ine.mail_failed'] } } });
    await k.h.prisma.auditLog.updateMany({ where: { entityId: m.id, action: 'buylist.ine.requested' }, data: { createdAt: new Date(Date.now() - ageMs) } });
    k.mails.length = 0;
    return m;
  }
  const HOUR = 3600 * 1000;
  const mailsFor = (id: string) => ineMails().filter((x) => (x.text ?? '').includes(id));
  it('10: `requested` de más de 1 h sin resultado anotado ⇒ el barrido lo envía UNA vez', async () => {
    const m = await requestedWithoutResult(HOUR + 60_000);
    await sweep();
    await sweep();
    expect(mailsFor(m.id)).toHaveLength(1);
    expect(await ineCount(m.id)).toEqual({ requested: 1, mail_attempt: 1, mail_sent: 1 });
  });

  it.each<[string, number, (id: string) => Promise<unknown>]>([
    ['reciente (menos de 1 h)', HOUR - 60_000, async () => undefined],
    ['con la INE ya subida', 2 * HOUR, () => kyc()],
    ['con la solicitud cerrada', 2 * HOUR, (id) => k.h.prisma.sellRequest.update({ where: { id }, data: { status: 'abandonada', closedAt: new Date() } })],
  ])('10: `requested` sin resultado, %s ⇒ no sale', async (_n, ageMs, then) => {
    const m = await requestedWithoutResult(ageMs);
    await then(m.id);
    await sweep();
    expect(mailsFor(m.id)).toHaveLength(0);
    expect(await ineCount(m.id)).toEqual({ requested: 1 });
  });

  it('10: sin resultado y el envío falla ⇒ cuenta para los 3 intentos anotados; ningún 4.º', async () => {
    const m = await requestedWithoutResult(2 * HOUR);
    const f = failMails();
    try {
      for (let i = 0; i < 5; i++) await daily(m.id);
      expect(f.tries()).toBe(3);
    } finally {
      f.restore();
    }
    expect(await ineCount(m.id)).toEqual({ requested: 1, mail_attempt: 3, mail_failed: 3 });
  });

  // ── «Tope» (2026-12-27): se anota el intento ANTES de enviar ──
  it('10: resultado que nunca se anota, 13 barridos diarios ⇒ 3 envíos en total', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    // Rompe solo la anotación del RESULTADO (se escribe fuera de la transacción del intento).
    const log = k.h.prisma.auditLog as unknown as { create: (a: { data: { action: string } }) => Promise<unknown> };
    const real = log.create;
    log.create = async (a) => {
      if (a.data.action === 'buylist.ine.mail_sent' || a.data.action === 'buylist.ine.mail_failed') throw new Error('sin bitácora');
      return real.call(log, a);
    };
    try {
      k.mails.length = 0;
      expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
      for (let i = 0; i < 13; i++) await daily(m.id);
    } finally {
      log.create = real;
    }
    expect(mailsFor(m.id)).toHaveLength(3);
    expect(await ineCount(m.id)).toEqual({ requested: 1, mail_attempt: 3 });
  });

  it('10: si el intento no se puede anotar, no sale ningún correo', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    const run = (sql: string) => k.h.prisma.$executeRawUnsafe(sql); // SQL fijo del andamio: sin entrada de nadie
    await run(`CREATE FUNCTION mat_no_attempt() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'sin anotacion'; END $$`);
    try {
      await run(`CREATE TRIGGER mat_no_attempt BEFORE INSERT ON "AuditLog" FOR EACH ROW WHEN (NEW.action = 'buylist.ine.mail_attempt') EXECUTE FUNCTION mat_no_attempt()`);
      k.mails.length = 0;
      expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
      for (let i = 0; i < 3; i++) await daily(m.id);
      expect(mailsFor(m.id)).toHaveLength(0);
      expect(await ineCount(m.id)).toEqual({ requested: 1 });
    } finally {
      await run('DROP TRIGGER IF EXISTS mat_no_attempt ON "AuditLog"');
      await run('DROP FUNCTION IF EXISTS mat_no_attempt()');
    }
    // Vuelve la bitácora: el barrido lo envía.
    await daily(m.id);
    expect(mailsFor(m.id)).toHaveLength(1);
  });

  it('10: sin correo posible no sale ni gasta intento', async () => {
    const m = await requestedWithoutResult(2 * HOUR);
    const logger = { warn: jest.fn(), error: jest.fn() };
    expect(await sendIneRequestMail({ db: k.h.prisma, mail: undefined, logger }, m.id)).toBe(false);
    expect(await ineCount(m.id)).toEqual({ requested: 1 });
  });

  it('10: dos barridos a la vez ⇒ un envío (20 rondas)', async () => {
    const counts: number[] = [];
    for (let i = 0; i < 20; i++) {
      const m = await requestedWithoutResult(2 * HOUR);
      await Promise.all([sweep(), sweep()]);
      counts.push(mailsFor(m.id).length);
    }
    expect(counts).toEqual(Array(20).fill(1));
  }, 120_000);

  it.each([
    ['es', INE_SUBJECT, 'Para continuar con tu venta necesitamos tu identificación oficial (INE). Súbela desde tu cuenta, en «Verificación de identidad». Tus cartas siguen con nosotros y no tienes que enviar nada más.'],
    ['en', 'TCG HUNT — We need your ID', 'To continue with your sale we need your official ID. Upload it from your account, under “Identity verification”. We still have your cards and you don\'t need to send anything else.'],
  ])('10: el correo (`%s`) lleva el texto del contrato, el folio y el botón a la cuenta, sin cifras', async (locale, subject, body) => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    const user = await k.h.prisma.user.findUniqueOrThrow({ where: { id: k.userId } });
    await k.h.prisma.user.update({ where: { id: k.userId }, data: { locale: locale as never } });
    try {
      k.mails.length = 0;
      await go('admin', m.items[1], 200_000);
      expect(k.mails.map((x) => [x.to, x.subject])).toEqual([[user.email, subject]]);
      const text = k.mails[0].text ?? '';
      expect(text).toContain(body);
      expect(text).toContain(m.id);
      expect(text).toContain(`/${locale}/account`);
      expect(text).not.toMatch(/\$|MXN|\b[0-9]{1,3},[0-9]{3}\b/);
    } finally {
      await k.h.prisma.user.update({ where: { id: k.userId }, data: { locale: user.locale } });
    }
  });

  // ═════════ 11 · la espera: la regla 6 no cierra lo que frenamos nosotros ═════════
  const age = (id: string) => k.h.prisma.sellRequest.update({ where: { id }, data: { receivedAt: new Date(Date.now() - 31 * DAY) } });
  const status = async (id: string) => (await k.request(id)).status;

  /** Cada solicitud del kit cierra las anteriores; las reabre para barrerlas juntas. */
  async function frozen(make: () => Promise<Made>): Promise<{ m: Made; revive: () => Promise<unknown> }> {
    const m = await make();
    const r = await k.request(m.id);
    return { m, revive: () => k.h.prisma.sellRequest.update({ where: { id: m.id }, data: { status: r.status, closedAt: null } }) };
  }

  it.each([
    ['409 sin confirmar, sin INE', false, {}],
    ['422 confirmado, sin INE', false, { expectedApprovedCents: 200_000 }],
    ['403 del tope, con INE', true, { expectedApprovedCents: 200_000 }],
  ])('11: marcada (%s), recibida hace 31 días con una línea sin veredicto ⇒ no se abandona', async (_n, ine, body) => {
    await threshold(300_000);
    await k.cap(150_000);
    if (!ine) await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    expect((await k.approve('operator', m.items[1], { ...ES, ...body })).status).toBeGreaterThanOrEqual(400);
    expect(await marks(m.id)).toHaveLength(1);
    await age(m.id);
    await sweep();
    expect(await status(m.id)).not.toBe('abandonada');
  });

  it('11: sin marca, o con todo decidido y no pagable, se abandona como hoy', async () => {
    await threshold(300_000);
    const plain = await frozen(() => k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]));
    await age(plain.m.id);
    await sweep();
    expect(await status(plain.m.id)).toBe('abandonada');
    await noIne();
    const decided = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    await go('admin', decided.items[1], 200_000);
    await kyc();
    expect(codeOf(await go('admin', decided.items[1], 200_000))).toEqual([200, null]);
    expect(codeOf(await k.approve('admin', decided.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
    expect(await marks(decided.id)).toHaveLength(1);
    await age(decided.id);
    expect((await k.request(decided.id)).verifiedAt).toBeNull();
    await sweep();
    expect(await status(decided.id)).toBe('abandonada');
  });

  it('11: una línea NO comprada sin veredicto no sostiene la marca', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }, { p: 1 }]);
    await go('admin', m.items[1], 200_000);
    await kyc();
    await go('admin', m.items[1], 200_000);
    await k.approve('admin', m.items[0], { receivedLanguage: 'en' });
    await k.h.prisma.sellRequestItem.update({ where: { id: m.items[2] }, data: { offerDecision: 'skip' } });
    await age(m.id);
    await sweep();
    expect(await status(m.id)).toBe('abandonada');
  });

  it('11: sin oferta, una línea sin veredicto también sostiene la marca', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.unoffered([{ p: 100_000 }, { p: 200_000 }]);
    await k.decide('admin', m.items[0], { decision: 'approve', approvedPriceCents: 150_000, receivedLanguage: 'en' });
    expect(await marks(m.id)).toHaveLength(1);
    // Sin `verifiedAt` para que no la salve «lo listo para pagarse»: solo queda la marca.
    await k.h.prisma.sellRequest.update({ where: { id: m.id }, data: { verifiedAt: null } });
    await age(m.id);
    await sweep();
    expect(await status(m.id)).not.toBe('abandonada');
  });

  /** Todo decidido y verificada: se le debe el pago al vendedor y aún no sale. */
  async function payable(m: Made): Promise<void> {
    expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([200, null]);
    expect(codeOf(await k.approve('admin', m.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
    await k.ok('POST', `/admin/buylist/${m.id}/verify`, k.tokens.admin);
    await expectPayableUnpaid(m.id);
  }
  async function expectPayableUnpaid(id: string): Promise<void> {
    const r = await k.request(id);
    expect([r.verifiedAt !== null, r.receivedAt !== null, r.approvedTotalCents !== null, r.paidAt, r.closedAt]).toEqual([true, true, true, null, null]);
  }
  const raisable = () => k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);

  it('11: con marcas en la base, la marcada que ya está lista para pagarse (31 días) ⇒ no se abandona', async () => {
    await threshold(300_000);
    // Control del mismo barrido: una sin marca ni pago pendiente sí se cierra (la regla 6 corrió).
    const control = await frozen(raisable);
    await noIne();
    const m = await raisable();
    expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
    await kyc();
    await payable(m);
    expect(await marks(m.id)).toHaveLength(1);
    await control.revive();
    await age(control.m.id);
    await age(m.id);
    await sweep();
    expect(await status(control.m.id)).toBe('abandonada');
    expect(await status(m.id)).not.toBe('abandonada');
    await expectPayableUnpaid(m.id);
  });

  it('11: con OTRA solicitud marcada en la base, una lista para pagarse sin marca (31 días) ⇒ no se abandona ninguna de las dos', async () => {
    await threshold(300_000);
    await noIne();
    const held = await frozen(async () => {
      const m = await raisable();
      expect(codeOf(await go('admin', m.items[1], 200_000))).toEqual([422, 'INE_REQUIRED']);
      return m;
    });
    await kyc();
    const m = await raisable();
    await payable(m);
    expect([(await marks(held.m.id)).length, (await marks(m.id)).length]).toEqual([1, 0]);
    await held.revive();
    await age(held.m.id);
    await age(m.id);
    await sweep();
    expect(await status(held.m.id)).not.toBe('abandonada');
    expect(await status(m.id)).not.toBe('abandonada');
    await expectPayableUnpaid(m.id);
  });

  // ═════════ 12 · la campana ═════════
  async function bell(): Promise<string[]> {
    const r = await k.h.api<{ pendings: { code: string }[] }>('GET', '/me/pendings', { token: k.tokens.customer });
    expect(r.status).toBe(200);
    return r.body.pendings.map((p) => p.code);
  }

  it('12: aparece al confirmar, se apaga al subir las dos fotos; quien subió tras el alta no la ve', async () => {
    await threshold(300_000);
    await noIne();
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 200_000 }]);
    expect(await bell()).toEqual([]);
    await go('admin', m.items[1], 200_000);
    expect(await bell()).toEqual(['identity_action_required']);
    await kyc({ back: false });
    expect(await bell()).toEqual(['identity_action_required']);
    await kyc();
    expect((await k.request(m.id)).ineProvided).toBe(false);
    expect(await bell()).toEqual([]);
  });

  it('nada de esto corre al pactado, a la baja ni al rechazar', async () => {
    const m = await k.received([{ p: 200_000 }, { p: 50_000, v: 40_000 }, { p: 1000 }]);
    await threshold(1);
    await perRequest(250_000); // cada línea cabe; la solicitud (251000) ya no.
    await noIne();
    expect(codeOf(await k.approve('operator', m.items[0], { receivedLanguage: 'en' }))).toEqual([200, null]);
    expect(codeOf(await k.approve('operator', m.items[1], ES))).toEqual([200, null]);
    expect(codeOf(await k.decide('operator', m.items[2], { decision: 'reject', reasonCode: 'condition_mismatch' }))).toEqual([200, null]);
    expect([await marks(m.id), await ineRequired(m.id)]).toEqual([[], false]);
  });
});
