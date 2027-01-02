/**
 * §CREDITO-TIENDA B1 (API_CONTRACT_CREDITO_TIENDA §1, §3, §6) — lado de la COMPRA por HTTP contra Postgres real: cotizador,
 * porcentaje congelado, elección del vendedor, `pay-credit` (una sola vez, nunca además de SPEI), costo de las piezas, topes
 * sobre el efectivo y correos.
 */
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';
import { StoreCreditSweepJobService } from '../../src/jobs/store-credit-sweep.service';
import { randomUUID } from 'crypto';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { MAIL_PORT, MailMessage } from '../../src/modules/mail/mail.port';
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';

const CLABE = '012345678901234567';
const LINE = 50_000; // oferta en efectivo por línea (charizard de la semilla)
const CREDIT_LINE = 55_000;
const FEE = 18_000;

describe('crédito en tienda (B1, compra)', () => {
  let h: E2EHarness;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let customer: string;
  let customer2: string;
  let operator: string;
  let admin: string;
  let userId: string;
  let cardId: string;
  let addressId: string;
  const sent: MailMessage[] = [];
  let mailDown = false;
  const mail = {
    send: async (m: MailMessage) => {
      if (mailDown) throw new Error('smtp caído');
      sent.push(m);
    },
  };

  const KEYS = ['store_credit_enabled', 'store_credit_bonus_pct', 'buylist_cap_per_month_cents', 'buylist_max_open_requests'];
  let settingsBefore: { key: string; valueJson: unknown }[] = [];
  const sellers: string[] = [];
  let seller: () => Promise<{ userId: string; addressId: string; token: string }>;
  const setDial = (key: string, value: string | number) =>
    h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value }, update: { valueJson: value } });
  const enable = (on: boolean) => setDial('store_credit_enabled', on ? 'on' : 'off');

  const api = async (method: 'GET' | 'POST' | 'PATCH', path: string, token?: string, json?: unknown) => {
    const res = await h.api(method, path, { token, json });
    return { status: res.status, body: res.body as any };
  };
  const ok = async (method: 'GET' | 'POST' | 'PATCH', path: string, token?: string, json?: unknown) => {
    const res = await api(method, path, token, json);
    if (res.status >= 300) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(res.body)}`);
    return res.body;
  };

  async function createRequest(lines = 1): Promise<{ srId: string; ids: string[] }> {
    // §FOTO-STOCK §8: tope de solicitudes abiertas por persona; las de casos anteriores se cierran (no pagadas ⇒ no suman a ningún tope pagado).
    await h.prisma.sellRequest.updateMany({
      where: { userId, status: { notIn: ['pagada', 'rechazada', 'abandonada', 'expirada'] } },
      data: { status: 'rechazada', closedAt: new Date() },
    });
    const body = await ok('POST', '/buylist/requests', customer, {
      items: Array.from({ length: lines }, () => ({ cardId, productType: 'raw', rawCondition: 'NM' })),
      clabe: CLABE,
      addressId,
    });
    const detail = await ok('GET', `/admin/buylist/${body.sellRequestId}`, admin);
    return { srId: body.sellRequestId, ids: detail.items.map((i: { id: string }) => i.id) };
  }
  const offer = (srId: string, ids: string[]) =>
    ok('POST', `/admin/buylist/${srId}/offer`, admin, { lines: ids.map((itemId) => ({ itemId, decision: 'buy' })) });
  const accept = (srId: string, payoutMethod?: string) =>
    api('POST', `/buylist/requests/${srId}/offer-response`, customer, { decision: 'accept', ...(payoutMethod ? { payoutMethod } : {}) });
  async function receive(srId: string) {
    await ok('POST', `/admin/buylist/${srId}/confirm-shipment`, operator, {});
    await ok('POST', `/admin/buylist/${srId}/receive`, operator);
    await ok('POST', `/admin/buylist/${srId}/verify`, operator);
  }
  const approve = (itemId: string) => ok('PATCH', `/admin/buylist/items/${itemId}/decision`, operator, { decision: 'approve' });
  /** Solicitud aprobada y lista para pagar, con la elección dada. */
  async function payable(payoutMethod: 'spei' | 'store_credit', lines = 1) {
    const r = await createRequest(lines);
    await offer(r.srId, r.ids);
    const a = await accept(r.srId, payoutMethod);
    expect(a.status).toBe(200);
    await receive(r.srId);
    for (const id of r.ids) await approve(id);
    return r;
  }
  const payCredit = (srId: string, expectedNetCents: number, token = admin) =>
    api('POST', `/admin/buylist/${srId}/pay-credit`, token, { expectedNetCents });
  const paySpei = (srId: string, expectedNetCents: number) =>
    api('POST', `/admin/buylist/${srId}/pay-spei`, admin, { speiReference: `SPEI-${randomUUID()}`, expectedNetCents });
  const balance = async () => (await h.prisma.storeCreditAccount.findUnique({ where: { userId } }))?.balanceCents ?? 0;
  const entries = (srId: string) => h.prisma.storeCreditEntry.findMany({ where: { sellRequestId: srId } });
  const row = (srId: string) => h.prisma.sellRequest.findUniqueOrThrow({ where: { id: srId } });
  const costOf = async (itemId: string) =>
    (await h.prisma.inventoryItem.findFirstOrThrow({ where: { sourceSellRequestItemId: itemId } })).acquisitionCostCents;
  const mailsOf = (srId: string) => sent.filter((m) => m.html.includes(srId));

  beforeAll(async () => {
    h = await E2EHarness.create((b) => b.overrideProvider(MAIL_PORT).useValue(mail));
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    // Vendedores PROPIOS: el libro de crédito no se puede borrar y `seedE2E` borra las solicitudes de sus usuarios fijos.
    const seeded = await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
    const address = await h.prisma.address.findFirstOrThrow({ where: { userId: seeded.id } });
    const { id: _id, userId: _userId, createdAt: _c, updatedAt: _u, ...addressData } = address as typeof address & { updatedAt?: Date };
    seller = async () => {
      const email = `sc-b1-${randomUUID()}@e2e.local`;
      const u = await h.prisma.user.create({
        data: { email, name: 'Vende Crédito', firstName: seeded.firstName, lastName: seeded.lastName, role: 'customer', passwordHash: seeded.passwordHash, phone: seeded.phone, emailVerified: true },
      });
      const a = await h.prisma.address.create({ data: { ...(addressData as any), userId: u.id } });
      sellers.push(u.id);
      return { userId: u.id, addressId: a.id, token: await h.login(email, E2E_USERS.customer.password) };
    };
    const [me, other] = [await seller(), await seller()];
    ({ userId, addressId, token: customer } = me);
    customer2 = other.token;
    [operator, admin] = await Promise.all([E2E_USERS.operator, E2E_USERS.admin].map((u) => h.login(u.email, u.password)));
    cardId = (await h.prisma.card.findUniqueOrThrow({ where: { externalId: E2E_CARDS.charizard.externalId } })).id;
    settingsBefore = await h.prisma.configSetting.findMany({ where: { key: { in: KEYS } } });
    await setDial('buylist_cap_per_month_cents', 2_000_000_000);
    await setDial('buylist_max_open_requests', 20);
    await setDial('store_credit_bonus_pct', 10);
  });

  afterAll(async () => {
    // La CLABE es la misma en otras suites y el tope de solicitudes abiertas la cruza entre cuentas: no dejar ninguna viva.
    await h.prisma.sellRequest.updateMany({ where: { userId: { in: sellers }, closedAt: null }, data: { status: 'rechazada', closedAt: new Date() } });
    await h.prisma.configSetting.deleteMany({ where: { key: { in: KEYS } } });
    for (const s of settingsBefore) await setDial(s.key, s.valueJson as string);
    await restoreEsDials?.();
    await h?.close();
  });

  beforeEach(async () => {
    mailDown = false;
    await enable(true);
    await setDial('store_credit_bonus_pct', 10);
  });

  it('apagado: nada de crédito en cotizador ni en la oferta, y no se puede elegir', async () => {
    await enable(false);
    expect((await ok('GET', '/buylist/quote-policy')).storeCredit).toBeNull();
    const q = await ok('POST', '/buylist/quote', undefined, { cardId, productType: 'raw', rawCondition: 'NM' });
    expect(q.creditPriceCents).toBeNull();
    const { srId, ids } = await createRequest();
    await offer(srId, ids);
    expect((await row(srId)).storeCreditBonusPct).toBeNull();
    const detail = await ok('GET', `/buylist/requests/${srId}`, customer);
    expect(detail).toMatchObject({ payoutMethod: 'spei', storeCredit: null });
    await enable(true); // encender DESPUÉS no le da crédito a una oferta ya emitida
    const res = await accept(srId, 'store_credit');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('STORE_CREDIT_UNAVAILABLE');
    expect((await row(srId)).status).toBe('ofertada');
  });

  it('cotizador: por línea, en el lote y el porcentaje de la política', async () => {
    expect((await ok('GET', '/buylist/quote-policy')).storeCredit).toEqual({ bonusPct: 10 });
    const q = await ok('POST', '/buylist/quote', undefined, { cardId, productType: 'raw', rawCondition: 'NM' });
    const expected = Math.floor((q.quote.quotedPriceCents * 110) / 100);
    expect(q.creditPriceCents).toBe(expected);
    const batch = await ok('POST', '/buylist/quote/batch', undefined, { items: [{ cardId, productType: 'raw', rawCondition: 'NM' }] });
    expect(batch.results[0].creditPriceCents).toBe(expected);
  });

  it('la vitrina de bounties publica el bounty en crédito', async () => {
    const q = await ok('POST', '/buylist/quote', undefined, { cardId, productType: 'raw', rawCondition: 'NM' });
    const key = { cardId, productType: 'raw' as const, gradeKey: 'raw:NM', finish: q.finish };
    const prev = await h.prisma.variantPriceOverride.findFirst({ where: key });
    expect(prev).toBeNull();
    const created = await h.prisma.variantPriceOverride.create({ data: { ...key, bountyEnabled: true, bountyPriceCents: 60_000 } });
    try {
      const mine = (await ok('GET', '/buylist/bounties')).data.find((b: any) => b.cardId === cardId);
      expect(mine.creditPriceCents).toBe(Math.floor((mine.bountyPriceCents * 110) / 100));
    } finally {
      await h.prisma.variantPriceOverride.delete({ where: { id: created.id } });
    }
  });

  it('congela el porcentaje al emitir; elección, cambio, apagado y anti-IDOR; pay-spei no paga una de crédito', async () => {
    const { srId, ids } = await createRequest();
    await offer(srId, ids);
    const stored = await h.prisma.sellRequestItem.findUniqueOrThrow({ where: { id: ids[0] } });
    expect(stored.creditCapMarketCents).toBeGreaterThan(CREDIT_LINE);
    await setDial('store_credit_bonus_pct', 20);
    const before = await ok('GET', `/buylist/requests/${srId}`, customer);
    expect(before.storeCredit).toEqual({
      bonusPct: 10,
      grossCents: CREDIT_LINE,
      shippingFeeCents: FEE,
      netCents: CREDIT_LINE - FEE,
      cashNetCents: LINE - FEE,
      canChoose: true,
      cannotChooseReason: null,
      lines: [{ itemId: ids[0], creditCents: CREDIT_LINE }],
    });
    // La regla del portal no afirma un depósito: la oferta trae crédito.
    expect(before.offer.terms.rule).not.toMatch(/se te deposita|deposited to you/);
    const offerMail = mailsOf(srId).find((m) => m.text.includes('Crédito en tienda') || m.text.includes('Store credit'))!;
    expect(offerMail.text).toContain('$370.00');
    expect(offerMail.text).toContain('$320.00');

    // El recordatorio tampoco: las dos cantidades.
    const deadline = (await row(srId)).offerAcceptDeadlineAt as Date;
    await h.app.get(BuylistSweepJobService).run(new Date(deadline.getTime() - 3_600_000));
    const reminder = mailsOf(srId).find((m) => /vence mañana|expires tomorrow/.test(m.subject))!;
    expect(reminder.text).not.toMatch(/SE TE DEPOSITAN|DEPOSITED TO YOU/);
    expect(reminder.text).toContain('$320.00');
    expect(reminder.text).toContain('$370.00');

    // Antes de aceptar no hay nada que cambiar.
    expect((await api('POST', `/buylist/requests/${srId}/payout-method`, customer, { payoutMethod: 'store_credit' })).status).toBe(409);
    expect((await accept(srId, 'store_credit')).status).toBe(200);
    let detail = await ok('GET', `/buylist/requests/${srId}`, customer);
    expect(detail).toMatchObject({ payoutMethod: 'store_credit', deposit: null });

    const foreign = await api('POST', `/buylist/requests/${srId}/payout-method`, customer2, { payoutMethod: 'spei' });
    expect(foreign.status).toBe(404);
    detail = await ok('POST', `/buylist/requests/${srId}/payout-method`, customer, { payoutMethod: 'spei' });
    expect(detail.deposit.netCents).toBe(LINE - FEE);
    await ok('POST', `/buylist/requests/${srId}/payout-method`, customer, { payoutMethod: 'store_credit' });

    await enable(false); // ya elegido: se sigue viendo y pagando en crédito
    detail = await ok('GET', `/buylist/requests/${srId}`, customer);
    expect(detail.storeCredit).toMatchObject({ netCents: CREDIT_LINE - FEE, canChoose: true });
    const list = await ok('GET', '/buylist/requests', customer);
    expect(list.data.find((r: any) => r.sellRequestId === srId)).toMatchObject({ payoutMethod: 'store_credit', storeCredit: { netCents: 37_000 } });

    await receive(srId);
    await approve(ids[0]);
    const adminView = await ok('GET', `/admin/buylist/${srId}`, admin);
    expect(adminView).toMatchObject({ payoutMethod: 'store_credit', storeCredit: { netCents: 37_000 }, payout: { netCents: 32_000 } });
    const wrong = await paySpei(srId, LINE - FEE);
    expect(wrong.status).toBe(409);
    expect(wrong.body.error).toMatchObject({ code: 'PAYOUT_METHOD_MISMATCH', details: { payoutMethod: 'store_credit' } });
    expect((await api('GET', `/admin/buylist/${srId}/reveal-clabe`, admin)).body.error.code).toBe('PAYOUT_METHOD_MISMATCH');
    expect((await row(srId)).paidAt).toBeNull();
    expect((await payCredit(srId, 37_000, operator)).status).toBe(403);
    expect((await payCredit(srId, 37_000)).status).toBe(200);
    const late = await api('POST', `/buylist/requests/${srId}/payout-method`, customer, { payoutMethod: 'spei' });
    expect(late.body.error.code).toBe('PAYOUT_ALREADY_SETTLED');
  });

  it('pay-spei de una SPEI funciona igual y pay-credit la rechaza', async () => {
    const { srId } = await payable('spei');
    const res = await payCredit(srId, 37_000);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYOUT_METHOD_MISMATCH');
    expect((await paySpei(srId, LINE - FEE)).status).toBe(200);
    expect(await row(srId)).toMatchObject({ payoutNetCents: 32_000, payoutCreditNetCents: null });
    expect(await entries(srId)).toHaveLength(0);
  });

  it('pay-credit: 10 en paralelo ⇒ un abono; sella las cifras, el costo de las piezas y manda el correo de crédito', async () => {
    const { srId, ids } = await payable('store_credit', 2);
    await ok('POST', `/admin/buylist/items/${ids[0]}/convert-to-inventory`, operator, {});
    expect(await costOf(ids[0])).toBe(LINE);
    const net = 2 * CREDIT_LINE - FEE;
    const stale = await payCredit(srId, 2 * LINE - FEE);
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({ code: 'PAYOUT_CHANGED', details: { currentNetCents: net } });
    const start = await balance();
    const reports = async () => {
      const q = 'from=2020-01-01&to=2030-01-01';
      const profit = await ok('GET', `/admin/reports/buylist/profit?${q}`, admin);
      const finance = await ok('GET', `/admin/reports/finance/pnl?${q}`, admin);
      const pagado = profit.totals ?? profit.current?.totals;
      return { paid: pagado.paidCents as number, cashPurchases: finance.memo.inventoryPurchasesCents as number, retained: finance.memo.buylist.retainedFeeCents as number };
    };
    const beforeReports = await reports();
    await setDial('store_credit_bonus_pct', 25); // el porcentaje se congeló al emitir: el dial ya no mueve esta

    const res = await Promise.all(Array.from({ length: 10 }, () => payCredit(srId, net)));
    expect(res.filter((r) => r.status === 200).length).toBeGreaterThan(0);
    for (const r of res) expect([200, 409]).toContain(r.status);
    expect((await balance()) - start).toBe(net);
    expect(await entries(srId)).toMatchObject([{ kind: 'abono', amountCents: net, idempotencyKey: `buylist:${srId}` }]);
    expect(await row(srId)).toMatchObject({
      status: 'pagada',
      speiReference: null,
      approvedTotalCents: 2 * LINE,
      payoutNetCents: 0,
      payoutCreditGrossCents: 2 * CREDIT_LINE,
      payoutCreditNetCents: net,
      payoutCashEquivalentNetCents: 2 * LINE - FEE,
    });
    expect(await costOf(ids[0])).toBe(CREDIT_LINE);
    await ok('POST', `/admin/buylist/items/${ids[1]}/convert-to-inventory`, operator, {});
    expect(await costOf(ids[1])).toBe(CREDIT_LINE);
    // Lectores de `payoutNetCents` (§3): lo entregado incluye el crédito; la caja no; el envío retenido es bruto − neto en crédito.
    const afterReports = await reports();
    expect({
      paid: afterReports.paid - beforeReports.paid,
      cashPurchases: afterReports.cashPurchases - beforeReports.cashPurchases,
      retained: afterReports.retained - beforeReports.retained,
    }).toEqual({ paid: net, cashPurchases: 0, retained: FEE });

    const replay = await payCredit(srId, net);
    expect(replay.status).toBe(200);
    expect(replay.body.payout).toMatchObject({ grossCents: 2 * CREDIT_LINE, shippingFeeCents: FEE, netCents: net, isFinal: true });
    const seller = await ok('GET', `/buylist/requests/${srId}`, customer);
    expect(seller.deposit).toBeNull();
    expect(seller.storeCredit).toMatchObject({ netCents: net, cashNetCents: 2 * LINE - FEE, canChoose: false });

    const granted = mailsOf(srId).filter((m) => /Abonamos|We added/.test(m.subject));
    expect(granted).toHaveLength(1);
    expect(mailsOf(srId).filter((m) => /Te pagamos|We paid you/.test(m.subject))).toHaveLength(0);
  });

  it('convertir y pagar a la vez: la pieza siempre queda con costo = crédito', async () => {
    for (let i = 0; i < 4; i++) {
      const { srId, ids } = await payable('store_credit', 1);
      const [paid, converted] = await Promise.all([
        payCredit(srId, CREDIT_LINE - FEE),
        api('POST', `/admin/buylist/items/${ids[0]}/convert-to-inventory`, operator, {}),
      ]);
      expect([paid.status, converted.status < 300]).toEqual([200, true]);
      expect(await costOf(ids[0])).toBe(CREDIT_LINE);
    }
  });

  it('carrera pay-spei / pay-credit / cambio de método ⇒ exactamente una liquidación', async () => {
    for (let i = 0; i < 4; i++) {
      const { srId } = await payable('store_credit', 1);
      const start = await balance();
      await Promise.all([
        paySpei(srId, LINE - FEE),
        payCredit(srId, CREDIT_LINE - FEE),
        api('POST', `/buylist/requests/${srId}/payout-method`, customer, { payoutMethod: 'spei' }),
        paySpei(srId, LINE - FEE),
        payCredit(srId, CREDIT_LINE - FEE),
      ]);
      const r = await row(srId);
      const delta = (await balance()) - start;
      if (r.paidAt == null) {
        expect(delta).toBe(0);
        continue;
      }
      if (r.payoutMethod === 'store_credit') {
        expect([r.payoutNetCents, r.speiReference, delta]).toEqual([0, null, CREDIT_LINE - FEE]);
      } else {
        expect([r.payoutNetCents, r.payoutCreditNetCents, delta]).toEqual([LINE - FEE, null, 0]);
      }
    }
  });

  it('el tope mensual suma lo pagado en crédito por su bruto en EFECTIVO', async () => {
    const paidGross = async () =>
      (await h.prisma.sellRequest.findMany({ where: { userId, paidAt: { not: null } }, select: { approvedTotalCents: true } })).reduce(
        (a, r) => a + (r.approvedTotalCents ?? 0),
        0,
      );
    const before = await paidGross();
    const first = await payable('store_credit');
    expect((await payCredit(first.srId, CREDIT_LINE - FEE)).status).toBe(200);
    const second = await payable('spei');
    await setDial('buylist_cap_per_month_cents', (await paidGross()) + LINE - 1);
    const over = await paySpei(second.srId, LINE - FEE);
    expect(over.body.error.code).toBe('BUYLIST_LIMIT_EXCEEDED');
    // Lo pagado en crédito entró por LINE (efectivo), no por CREDIT_LINE ni por 0.
    expect(over.body.error.details.wouldBeCents).toBe(before + 2 * LINE);
    await setDial('buylist_cap_per_month_cents', 2_000_000_000);
  });

  it('el correo de abono que falla se reintenta una sola vez', async () => {
    const { srId } = await payable('store_credit');
    mailDown = true;
    expect((await payCredit(srId, CREDIT_LINE - FEE)).status).toBe(200);
    expect((await row(srId)).creditNoticeSentAt).toBeNull();
    mailDown = false;
    // El barrido llega al correo por `STORE_CREDIT_NOTICE_PORT`.
    const sweep = h.app.get(StoreCreditSweepJobService);
    await sweep.run();
    await sweep.run();
    expect((await row(srId)).creditNoticeSentAt).not.toBeNull();
    expect(mailsOf(srId).filter((m) => /Abonamos|We added/.test(m.subject))).toHaveLength(1);
  });

  it('una baja de precio muestra lo que quedaría en crédito', async () => {
    const { srId, ids } = await createRequest(2);
    await offer(srId, ids);
    await accept(srId, 'store_credit');
    await receive(srId);
    await ok('POST', `/admin/buylist/items/${ids[0]}/revise-price`, operator, { revisedPriceCents: 40_000, reasonCode: 'condition_mismatch' });
    const expected = 44_000 + CREDIT_LINE - FEE;
    const seller = await ok('GET', `/buylist/requests/${srId}`, customer);
    expect(seller.items.find((i: any) => i.id === ids[0]).revision.creditNetIfAcceptedCents).toBe(expected);
    const adminView = await ok('GET', `/admin/buylist/${srId}`, admin);
    expect(adminView.items.find((i: any) => i.id === ids[0]).revision.creditNetIfAcceptedCents).toBe(expected);
  });

  // ================================================================ gate: SC-1, SC-2

  const payoutMethod = (srId: string, method: string) =>
    api('POST', `/buylist/requests/${srId}/payout-method`, customer, { payoutMethod: method });
  const reveal = (srId: string) => api('GET', `/admin/buylist/${srId}/reveal-clabe`, admin);
  const LOCKED = { status: 409, code: 'PAYOUT_METHOD_LOCKED' };
  const codeOf = (r: { status: number; body: any }) => ({ status: r.status, code: r.body?.error?.code });

  it('💰 SC-1 — revelar la CLABE fija el método (también con el crédito apagado): ni cambiar ni elegir crédito', async () => {
    const a = await payable('spei');
    await enable(false);
    expect((await reveal(a.srId)).body.clabe).toBe(CLABE);
    expect((await reveal(a.srId)).status).toBe(200);
    await enable(true);
    expect(codeOf(await payoutMethod(a.srId, 'store_credit'))).toEqual(LOCKED);
    const detail = await ok('GET', `/buylist/requests/${a.srId}`, customer);
    expect(detail).toMatchObject({ payoutMethod: 'spei', storeCredit: { canChoose: false, cannotChooseReason: 'locked' } });
    expect(detail.offer.terms.rule).not.toMatch(/se te deposita|deposited to you/);
    expect((await payCredit(a.srId, CREDIT_LINE - FEE)).status).toBe(409);
    expect(await entries(a.srId)).toHaveLength(0);
    expect((await paySpei(a.srId, LINE - FEE)).status).toBe(200);

    // Revelada ANTES de que el vendedor acepte: tampoco al aceptar.
    const b = await createRequest();
    await offer(b.srId, b.ids);
    expect((await reveal(b.srId)).status).toBe(200);
    expect(codeOf(await accept(b.srId, 'store_credit'))).toEqual(LOCKED);
    expect((await row(b.srId)).status).toBe('ofertada');
    expect((await accept(b.srId, 'spei')).status).toBe(200);
  });

  /** Con la fila candada, las dos pasan sus lecturas y sus `UPDATE` hacen cola en el orden dado. */
  async function queued(srId: string, first: () => Promise<any>, second: () => Promise<any>) {
    let a!: Promise<any>;
    let b!: Promise<any>;
    await h.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${srId} FOR UPDATE`;
        a = first();
        await new Promise((r) => setTimeout(r, 400));
        b = second();
        await new Promise((r) => setTimeout(r, 400));
      },
      { timeout: 20_000 },
    );
    return Promise.all([a, b]);
  }

  it('💰 SC-1 — carrera revelar ‖ cambiar: nunca CLABE revelada y elección en crédito, llegue quien llegue primero', async () => {
    const a = await payable('spei');
    const [rev, chg] = await queued(a.srId, () => reveal(a.srId), () => payoutMethod(a.srId, 'store_credit'));
    expect([rev.status, codeOf(chg)]).toEqual([200, LOCKED]);
    expect((await row(a.srId)).payoutMethod).toBe('spei');

    const b = await payable('spei');
    const [chg2, rev2] = await queued(b.srId, () => payoutMethod(b.srId, 'store_credit'), () => reveal(b.srId));
    expect([chg2.status, codeOf(rev2)]).toEqual([200, { status: 409, code: 'PAYOUT_METHOD_MISMATCH' }]);
    expect(rev2.body.clabe).toBeUndefined();
    expect(await row(b.srId)).toMatchObject({ payoutMethod: 'store_credit', payoutLockedAt: null });
  });

  async function asNewSeller<T>(fn: () => Promise<T>): Promise<T> {
    const mine = { customer, userId, addressId };
    const s = await seller();
    ({ token: customer, userId, addressId } = s);
    try {
      return await fn();
    } finally {
      ({ customer, userId, addressId } = mine);
    }
  }
  const del = (id: string, qs = '') => h.api('DELETE', `/admin/users/${id}${qs}`, { token: admin });

  it('💰 SC-2 — no se da de baja con una venta en crédito por pagar, y no se abona a una cuenta no activa', async () => {
    await asNewSeller(async () => {
      const a = await payable('store_credit');
      for (const qs of ['', '?forfeitStoreCredit=true']) {
        const r = (await del(userId, qs)) as { status: number; body: any };
        expect(codeOf(r)).toEqual({ status: 409, code: 'STORE_CREDIT_BALANCE_PRESENT' });
        expect(r.body.error.details).toEqual({ balanceCents: 0, reservedCents: 0, pendingSellRequests: 1 });
      }
      for (const status of ['blocked', 'deleted'] as const) {
        await h.prisma.user.update({ where: { id: userId }, data: { status } });
        const r = await payCredit(a.srId, CREDIT_LINE - FEE);
        expect(codeOf(r)).toEqual({ status: 409, code: 'STORE_CREDIT_ACCOUNT_NOT_ACTIVE' });
        expect(r.body.error.details).toEqual({ userStatus: status });
      }
      expect((await row(a.srId)).paidAt).toBeNull();
      expect(await balance()).toBe(0);
      await h.prisma.user.update({ where: { id: userId }, data: { status: 'active' } });
      expect((await payCredit(a.srId, CREDIT_LINE - FEE)).status).toBe(200);
    });
  });

  it('💰 SC-2 — la cuenta se bloquea o da de baja MIENTRAS se abona ⇒ el abono espera y no entra', async () => {
    for (const status of ['blocked', 'deleted'] as const) {
      await asNewSeller(async () => {
        const a = await payable('store_credit');
        let pay!: ReturnType<typeof payCredit>;
        await h.prisma.$transaction(
          async (tx) => {
            await tx.user.update({ where: { id: userId }, data: { status } });
            pay = payCredit(a.srId, CREDIT_LINE - FEE);
            await new Promise((r) => setTimeout(r, 600));
          },
          { timeout: 20_000 },
        );
        expect(codeOf(await pay)).toEqual({ status: 409, code: 'STORE_CREDIT_ACCOUNT_NOT_ACTIVE' });
        expect(await balance()).toBe(0);
      });
    }
  });
});
