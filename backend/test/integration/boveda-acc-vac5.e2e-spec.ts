/**
 * 💰 §BOVEDA-WA-ACC 2.6j (docs/API_CONTRACT_BOVEDA_WA_ACC_2.md; BWA-60 ampliado, BWA-63..67) — contra Postgres REAL.
 * Fila de faltante EN VUELO al reembolso total (`owedAfterTotal`): si falla después, su dinero sigue debido (línea bloqueada, oferta viva,
 * residuo heredado, aviso al dueño sin reintento automático); contracargo = opuesto (cierra, 409 REFUND_ALREADY_COVERED); `offerCents` solo informativo;
 * relleno de la migración con comisión. Incluye las sondas de QA (UNM, CB, CRES, FEE, SEAL, PROP) convertidas en pruebas propias y las carreras
 * deterministas que intercalan el fallo con el candado tomado (matan «`failedAt` antes del candado»; «`now` antes del candado» es un mutante
 * EQUIVALENTE: el orden lo da `failedAt` tomado bajo el candado, no `now`).
 * Paquete de prueba: fire×1 + water×2, U = 3.
 */
import * as fs from 'fs';
import * as path from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { liveMissingOfferCents } from '../../src/modules/orders/vault-accessory-stock';
import { ShipmentPrepService } from '../../src/modules/shipments/shipment-prep.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { markOwner } from './helpers/spend-db';

const RUN = `vc5${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC5_N ?? 10);
const NPROP = Number(process.env.BWA_VAC5_NPROP ?? 200);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rngOf = (seed0: number) => {
  let seed = seed0;
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
};
const say = (id: string, k: number, n: number, extra = '') => {
  // eslint-disable-next-line no-console
  console.log(`[BWA-VAC5 ${id}] ${k}/${n}${extra ? ' ' + extra : ''}`);
  return k;
};

describe('💰 §BOVEDA-WA-ACC 2.6j — obligación tras el reembolso total, contracargo, residuo heredado, job (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let fire = '';
  let water = '';
  let ownerId = '';
  let prevOwnerId: string | null = null;
  let bandeja: MailMessage[] = [];
  let spy: jest.SpyInstance;
  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    // BWA-66: el aviso va al dueño (cuenta `isOwner`); la bandeja es el puerto real, espiado.
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    ownerId = (await h.prisma.user.create({ data: { role: 'super_admin', name: `Dueño ${RUN}`, firstName: 'Dueño', lastName: 'Prueba', email: `owner-${RUN}@e2e.local`, emailVerified: true, locale: 'es' } })).id;
    await markOwner(h, ownerId);
    bandeja = [];
    spy = jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      bandeja.push(msg);
      return {};
    });
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    fire = await fx.acc.setEnergy('fire', { stockQty: 9000, priceCents: 2500, unitCostCents: 200 });
    water = await fx.acc.setEnergy('water', { stockQty: 9000, priceCents: 2500, unitCostCents: 200 });
  });
  afterAll(async () => {
    spy?.mockRestore();
    await markOwner(h, prevOwnerId).catch(() => undefined);
    await fx?.cleanup();
    await h?.close();
  });
  beforeEach(() => {
    h.stripe.refundOutcome = 'ok';
  });

  const rm = (sid: string, lid: string, cents: number) => h.api('POST', `/admin/shipments/${sid}/vault-accessory-lines/${lid}/refund-missing`, { token: fx.acc.adminToken, json: { expectedRefundCents: cents } });
  const mark = (sid: string, lid: string, json: unknown) => h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${lid}`, { token: fx.vp.opToken, json });
  const miss = (sid: string, lid: string, q: number) => mark(sid, lid, { prepStatus: 'missing', missingQty: q, missingReason: 'damaged' });
  const dropFailed = () => {
    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.status !== 'failed'));
  };
  const failAsync = async (rowId: string, amt: number) => {
    const r = await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: `re_v5_${rowId}`, object: 'refund', status: 'failed', amount: amt, metadata: { paymentRefundId: rowId }, payment_intent: null } } });
    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((x) => x.metadata?.paymentRefundId !== rowId));
    return r;
  };
  const lineRow = (lid: string) => h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } });

  /** Paquete fire×1 + water×2 con precio P, ya colocado. */
  async function world(P: number, opts: { fee?: number } = {}) {
    const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 1 }, { rawName: 'Basic Water Energy', quantity: 2 }] });
    const i1 = await fx.acc.mkItem();
    const i2 = await fx.acc.mkItem();
    const c = await fx.customer('v5');
    const paid = await fx.paid(c, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: fx.acc.token(deck, [i1.id, i2.id]), withEnergyBundle: true }] });
    expect((await fx.place(paid.orderId)).status).toBe(200);
    const bl0 = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId, kind: 'energy_bundle' } });
    const bl = await h.prisma.orderAccessoryLine.update({ where: { id: bl0.id }, data: { unitPriceCents: P } });
    if (opts.fee) await h.prisma.order.update({ where: { id: paid.orderId }, data: { processingFeeCents: opts.fee } });
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
    const addr = await fx.address(c.user.id);
    const env = new Map<string, { pi: string; amt: number }>();
    const wd = async (acc: { accessoryId: string; quantity: number }[]) => {
      const r = await fx.withdraw(c.token, { addressId: addr.id, accessories: acc });
      if (r.status >= 300) throw new Error(`withdraw ${r.status} ${r.text}`);
      const id = r.body.shipmentId as string;
      const pi = r.body.stripe?.paymentIntentId as string;
      const amt = (r.body.breakdown?.totalCents ?? r.body.totalCents) as number;
      env.set(id, { pi, amt });
      await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: pi, object: 'payment_intent', amount: amt, amount_received: amt, currency: 'mxn' } } });
      h.stripe.chargedByIntent.set(pi, amt);
      if ((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } })).status !== 'picking') await h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'picking', pickingAt: new Date() } });
      const lines = await h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: id } });
      return { id, line: (a: string) => lines.find((l) => l.accessoryId === a)!.id };
    };
    const cancelPaid = (sid: string) => {
      const e = env.get(sid)!;
      return h.sendStripeWebhook({ type: 'charge.refunded', data: { object: { id: `ch_${e.pi}`, object: 'charge', payment_intent: e.pi, amount: e.amt, amount_refunded: e.amt } } });
    };
    const cm = (cents: number) => itemMissingRefundComponents(order, cents).amountCents;
    const rows = () => h.prisma.paymentRefund.findMany({ where: { orderAccessoryLineId: bl.id, idempotencyKey: { startsWith: 'vacc-wmissing:' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const paidSum = async () => (await rows()).filter((r) => r.status !== 'failed').reduce((n, r) => n + r.amountCents, 0);
    const orderRefunded = async () => (await h.prisma.paymentRefund.findMany({ where: { orderId: order.id, status: { not: 'failed' } } })).reduce((n, r) => n + r.amountCents, 0);
    const rowOfLine = async (lid: string, onlyLive = true) => {
      const al = await h.prisma.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: lid } });
      return (await rows()).filter((r) => (!onlyLive || r.status !== 'failed') && al.some((a) => r.idempotencyKey.startsWith(`vacc-wmissing:${a.id}:`)));
    };
    /** paga con el monto VIVO (el 409 de una sonda de 1 ¢ lo da la API) */
    const pay = async (sid: string, lid: string, mode: 'ok' | 'definitive' = 'ok') => {
      const probe = await rm(sid, lid, 1);
      const live = probe.status === 409 && probe.body?.error?.code === 'REFUND_PREVIEW_STALE' ? (probe.body.error.details.refundCents as number) : null;
      if (live === null) return { st: `${probe.status}:${probe.body?.error?.code ?? ''}`, live, ok: false, body: probe.body };
      h.stripe.refundOutcome = mode;
      const r = await rm(sid, lid, live);
      h.stripe.refundOutcome = 'ok';
      dropFailed();
      return { st: `${r.status}${r.status >= 300 ? ':' + (r.body?.error?.code ?? '') : ''}`, live, ok: r.status === 201, body: r.body };
    };
    const fullRefund = () => fx.acc.fullRefund(order.id, { reason: 'qa 2.6j' });
    const marked = async (parts: { acc: string; q: number; miss: number }[]) => {
      const out: { s: string; l: string; id: string; q: number }[] = [];
      for (const p of parts) {
        const x = await wd([{ accessoryId: p.acc, quantity: p.q }]);
        out.push({ s: x.id, l: x.line(p.acc), id: p.acc, q: p.miss });
        await sleep(3);
      }
      for (const o of out) expect((await miss(o.s, o.l, o.q)).status).toBe(200);
      return out;
    };
    return { c, P: cm(P), rawP: P, bl, order, wd, cancelPaid, cm, rows, paidSum, orderRefunded, pay, rowOfLine, fullRefund, marked };
  }
  /** Y = fire×1, X = water×2, ambos marcados `missing` y pagados (filas en vuelo). */
  async function paidYX(P = 2000, opts: { fee?: number } = {}) {
    const w = await world(P, opts);
    const [Y, X] = await w.marked([{ acc: fire, q: 1, miss: 1 }, { acc: water, q: 2, miss: 2 }]);
    expect((await w.pay(Y.s, Y.l)).ok).toBe(true);
    expect((await w.pay(X.s, X.l)).ok).toBe(true);
    return { w, Y, X };
  }
  const stockOf = async (accId: string) => (await h.prisma.accessory.findUniqueOrThrow({ where: { id: accId } })).stockQty;

  // ================================================================ BWA-63 (bloqueante R7) = sonda UNM de QA

  it('BWA-63 (N): P=2000, U=3: la fila en vuelo falla DESPUÉS del total ⇒ línea bloqueada (desmarcar/cambiar ⇒ 409 MISSING_REFUND_LOCKED), cancelar el retiro NO manda unidades a existencias, el reintento paga la oferta viva; total + filas = pagado exacto, 0 pago doble', async () => {
    const out: string[] = [];
    for (const tgt of ['X', 'Y'] as const) {
      for (let i = 0; i < Math.ceil(N / 2); i++) {
        const { w, Y, X } = await paidYX(2000);
        const T = tgt === 'X' ? X : Y;
        const before = await lineRow(T.l);
        const fr = await w.fullRefund();
        const live0 = await w.rows();
        const marks = live0.map((r) => r.owedAfterTotal);
        const [row] = await w.rowOfLine(T.l);
        expect(row.amountCents).toBe(tgt === 'X' ? w.cm(1334) : w.cm(666));
        await failAsync(row.id, row.amountCents);
        const l1 = await lineRow(T.l);
        const un = await mark(T.s, T.l, { prepStatus: 'prepared' });
        const dn = tgt === 'X' ? await miss(T.s, T.l, 1) : await mark(T.s, T.l, { prepStatus: 'picked' }); // un cambio REAL (el mismo estado sería un no-op 200)
        const fireStock = await stockOf(fire);
        const waterStock = await stockOf(water);
        const cancel = await w.cancelPaid(T.s);
        const sh = (await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: T.s } })).status;
        const custody = (await fx.accessoryItems(w.order.id)).map((it) => it.custodyQty);
        const l2 = await lineRow(T.l);
        const stockSame = (await stockOf(fire)) === fireStock && (await stockOf(water)) === waterStock;
        const alloc = await h.prisma.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: T.l } });
        const retry = await w.pay(T.s, T.l);
        const reRow = (await w.rowOfLine(T.l)).filter((r) => r.idempotencyKey !== row.idempotencyKey);
        const d = (await w.orderRefunded()) - w.order.totalCents;
        const after = await lineRow(T.l);
        const ok =
          fr.status === 201 && marks.every(Boolean) && live0.length === 2 &&
          [l1.refundState, l1.lastAttemptFailed].join() === 'offered,true' &&
          un.status === 409 && un.body?.error?.code === 'MISSING_REFUND_LOCKED' && un.body.error.details.lineId === T.l &&
          dn.status === 409 && dn.body?.error?.code === 'MISSING_REFUND_LOCKED' &&
          cancel.status < 300 && sh === 'cancelado' && stockSame && custody.every((q) => q === 0) &&
          l2.missingQty === T.q && alloc.every((a) => a.missingQty > 0) &&
          retry.ok && retry.live === row.amountCents && reRow.length === 1 && reRow[0].owedAfterTotal && reRow[0].carriesResidue === row.carriesResidue &&
          reRow[0].idempotencyKey.endsWith(':1') && d === 0 && after.offerCents === before.offerCents;
        out.push(`${ok ? 'OK' : 'MAL'} ${tgt} fr=${fr.status} marks=${marks} l1=${l1.refundState} un=${un.status} dn=${dn.status} cancel=${cancel.status}/${sh} stock=${stockSame} custody=${custody} retry=${retry.st}/${retry.live} d=${d}`);
      }
    }
    const k = say('63', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
    expect(out.length).toBeGreaterThanOrEqual(10);
  }, 1_800_000);

  it('BWA-63b: las filas ya `failed` o `succeeded` al llegar el total NO se marcan (las cubre el total o ya están pagadas)', async () => {
    const { w, Y, X } = await paidYX(2000);
    const [ry] = await w.rowOfLine(Y.l);
    await failAsync(ry.id, ry.amountCents); // falla ANTES del total
    const [rx] = await w.rowOfLine(X.l);
    await h.prisma.paymentRefund.update({ where: { id: rx.id }, data: { status: 'succeeded', succeededAt: new Date() } });
    expect((await w.fullRefund()).status).toBe(201);
    const all = await w.rows();
    expect(all.map((r) => [r.id === ry.id ? 'Yfail' : 'Xok', r.status, r.owedAfterTotal])).toEqual(expect.arrayContaining([['Yfail', 'failed', false], ['Xok', 'succeeded', false]]));
    expect((await lineRow(Y.l)).refundState).toBe('closed'); // el total la cubrió
    expect((await rm(Y.s, Y.l, 1)).body.error.code).toBe('REFUND_ALREADY_COVERED');
    expect((await w.orderRefunded()) - w.order.totalCents).toBe(0);
  }, 300_000);

  it('BWA-63c (N): línea de DOS pedidos: el total de uno la deja `closed` con la fila del otro en vuelo; si esa fila falla DESPUÉS la línea se REABRE y el reintento la paga (0 pérdida, 0 pago doble)', async () => {
    const out: string[] = [];
    for (let i = 0; i < N; i++) {
      const c = await fx.customer('v5m');
      const mkOrder = async () => {
        const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 1 }, { rawName: 'Basic Water Energy', quantity: 2 }] });
        const i1 = await fx.acc.mkItem();
        const i2 = await fx.acc.mkItem();
        const p = await fx.paid(c, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: fx.acc.token(deck, [i1.id, i2.id]), withEnergyBundle: true }] });
        expect((await fx.place(p.orderId)).status).toBe(200);
        return p.orderId;
      };
      const o1 = await mkOrder();
      await sleep(5);
      const o2 = await mkOrder();
      const addr = await fx.address(c.user.id);
      const r = await fx.withdraw(c.token, { addressId: addr.id, accessories: [{ accessoryId: water, quantity: 4 }] });
      const sid = r.body.shipmentId as string;
      await h.prisma.shipmentRequest.update({ where: { id: sid }, data: { status: 'picking', pickingAt: new Date() } });
      const L = (await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: sid } })).id;
      expect((await miss(sid, L, 4)).status).toBe(200);
      const probe = await rm(sid, L, 1);
      expect((await rm(sid, L, probe.body.error.details.refundCents)).status).toBe(201);
      dropFailed();
      const rowsOf = (orderId: string) => h.prisma.paymentRefund.findMany({ where: { orderId, idempotencyKey: { startsWith: 'vacc-wmissing:' } }, orderBy: { id: 'asc' } });
      const [rB] = await rowsOf(o2);
      await failAsync(rB.id, rB.amountCents); // B (pedido 2) falla ANTES del total
      expect((await fx.acc.fullRefund(o2, { reason: 'qa 2.6j mixta' })).status).toBe(201);
      const closed = (await lineRow(L)).refundState; // A (pedido 1) sigue en vuelo ⇒ nada que ofrecer hoy
      const [rA] = await rowsOf(o1);
      await failAsync(rA.id, rA.amountCents); // A falla DESPUÉS
      const l = await lineRow(L);
      const pr = await rm(sid, L, 1);
      const live = pr.body?.error?.details?.refundCents;
      const pay = await rm(sid, L, live);
      dropFailed();
      const sumLive = async (orderId: string) => (await h.prisma.paymentRefund.findMany({ where: { orderId, status: { not: 'failed' } } })).reduce((n, x) => n + x.amountCents, 0);
      const t2 = (await h.prisma.order.findUniqueOrThrow({ where: { id: o2 } })).totalCents;
      const aRows = (await rowsOf(o1)).filter((x) => x.status !== 'failed');
      const ok = closed === 'closed' && l.refundState === 'offered' && l.lastAttemptFailed && live === rA.amountCents && pay.status === 201 && aRows.length === 1 && (await sumLive(o2)) === t2;
      out.push(`${ok ? 'OK' : 'MAL'} closed=${closed} after=${l.refundState}/${l.lastAttemptFailed} live=${live}/${rA.amountCents} pay=${pay.status} aRows=${aRows.length} o2d=${(await sumLive(o2)) - t2}`);
    }
    const k = say('63c', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 900_000);

  // ================================================================ BWA-64 = sonda CB de QA

  it('BWA-64 (N): contracargo con fila en vuelo que falla después ⇒ la línea queda `closed`; `refund-missing` ⇒ 409 REFUND_ALREADY_COVERED, 0 filas nuevas y 0 respuestas 201; sin fila en vuelo, igual', async () => {
    const out: string[] = [];
    const dispute = (orderId: string) => h.prisma.order.findUniqueOrThrow({ where: { id: orderId } }).then((o) => h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: o.stripePaymentIntentId } } }));
    for (const tgt of ['X', 'Y'] as const) {
      for (let i = 0; i < Math.ceil(N / 2); i++) {
        const { w, Y, X } = await paidYX(2000);
        const T = tgt === 'X' ? X : Y;
        const cb = await dispute(w.order.id);
        const [row] = await w.rowOfLine(T.l);
        expect(row.owedAfterTotal).toBe(false); // el contracargo NO marca
        await failAsync(row.id, row.amountCents);
        const n0 = (await w.rows()).length;
        const st = (await lineRow(T.l)).refundState;
        const r = await rm(T.s, T.l, row.amountCents);
        const r2 = await w.pay(T.s, T.l);
        const n1 = (await w.rows()).length;
        const o = await h.prisma.order.findUniqueOrThrow({ where: { id: w.order.id } });
        out.push(`${cb.status < 300 && o.status === 'chargeback' && st === 'closed' && r.status === 409 && r.body?.error?.code === 'REFUND_ALREADY_COVERED' && r2.st === '409:REFUND_ALREADY_COVERED' && n0 === n1 ? 'OK' : 'MAL'} ${tgt} cb=${cb.status} order=${o.status} line=${st} rm=${r.status}:${r.body?.error?.code} pay=${r2.st} rows=${n0}->${n1}`);
      }
    }
    // contracargo SIN fila en vuelo: la oferta (`offered`) también queda cerrada
    for (let i = 0; i < Math.ceil(N / 2); i++) {
      const w = await world(2000);
      const [X] = await w.marked([{ acc: water, q: 2, miss: 2 }]);
      const cb = await dispute(w.order.id);
      const st = (await lineRow(X.l)).refundState;
      const r = await rm(X.s, X.l, 1);
      out.push(`${cb.status < 300 && st === 'closed' && r.status === 409 && r.body?.error?.code === 'REFUND_ALREADY_COVERED' && (await w.rows()).length === 0 ? 'OK' : 'MAL'} sin-vuelo cb=${cb.status} line=${st} rm=${r.status}:${r.body?.error?.code}`);
    }
    const k = say('64', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
    expect(out.length).toBeGreaterThanOrEqual(10);
  }, 1_800_000);

  it('BWA-64b (N): reembolso TOTAL hecho desde el panel de Stripe (`charge.refunded` del pedido) con la fila en vuelo que falla DESPUÉS ⇒ obligación (marca `owedAfterTotal`, línea `offered`, el reintento paga); sin fila ⇒ 0 pago doble', async () => {
    const out: string[] = [];
    for (let i = 0; i < N; i++) {
      const { w, X } = await paidYX(2000);
      const tot = await h.sendStripeWebhook({ type: 'charge.refunded', data: { object: { id: `ch_${w.order.stripePaymentIntentId}`, object: 'charge', payment_intent: w.order.stripePaymentIntentId, amount: w.order.totalCents, amount_refunded: w.order.totalCents } } });
      const [row] = await w.rowOfLine(X.l);
      const marked = row.owedAfterTotal;
      await failAsync(row.id, row.amountCents);
      const l1 = await lineRow(X.l);
      const un = await mark(X.s, X.l, { prepStatus: 'prepared' });
      const pay = await w.pay(X.s, X.l);
      const out1 = `${tot.status < 300 && marked && [l1.refundState, l1.lastAttemptFailed].join() === 'offered,true' && un.status === 409 && pay.ok ? 'OK' : 'MAL'} tot=${tot.status} marked=${marked} line=${l1.refundState}/${l1.lastAttemptFailed} lock=${un.status} pay=${pay.st}`;
      out.push(out1);
    }
    const k = say('64b', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 900_000);

  it('BWA-64c (N): total + contracargo + la fila en vuelo falla DESPUÉS ⇒ la línea queda `closed` y `refund-missing` ⇒ 409 REFUND_ALREADY_COVERED (0 filas 201, 0 filas nuevas)', async () => {
    const out: string[] = [];
    for (let i = 0; i < N; i++) {
      const { w, X } = await paidYX(2000);
      expect((await w.fullRefund()).status).toBe(201);
      const [row] = await w.rowOfLine(X.l);
      const dispute = await h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: w.order.stripePaymentIntentId } } });
      await failAsync(row.id, row.amountCents);
      const n0 = (await w.rows()).length;
      const l = await lineRow(X.l);
      const r = await rm(X.s, X.l, row.amountCents);
      const ok = dispute.status < 300 && l.refundState === 'closed' && r.status === 409 && r.body?.error?.code === 'REFUND_ALREADY_COVERED' && (await w.rows()).length === n0;
      out.push(`${ok ? 'OK' : 'MAL'} dispute=${dispute.status} line=${l.refundState} rm=${r.status}:${r.body?.error?.code}`);
    }
    const k = say('64c', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 900_000);

  // ================================================================ BWA-65 = sonda CRES de QA

  it('BWA-65 (20): la fila A (antes del total) falla; la fila con residuo B (en vuelo al total) falla después ⇒ B se reintenta HEREDANDO el residuo; Σ pedido = pagado exacto, 20/20', async () => {
    const out: string[] = [];
    for (const firstPaid of ['Y', 'X'] as const) {
      for (const aK of ['Y', 'X'] as const) {
        for (let i = 0; i < 5; i++) {
          const w = await world(2000);
          const [Y, X] = await w.marked([{ acc: fire, q: 1, miss: 1 }, { acc: water, q: 2, miss: 2 }]);
          for (const z of firstPaid === 'Y' ? [Y, X] : [X, Y]) expect((await w.pay(z.s, z.l)).ok).toBe(true);
          const A = aK === 'Y' ? Y : X;
          const B = aK === 'Y' ? X : Y;
          const [ra] = await w.rowOfLine(A.l);
          await failAsync(ra.id, ra.amountCents);
          const fr = await w.fullRefund();
          const [rb] = await w.rowOfLine(B.l);
          await failAsync(rb.id, rb.amountCents);
          const stA = (await lineRow(A.l)).refundState;
          const stB = (await lineRow(B.l)).refundState;
          const p = await w.pay(B.s, B.l);
          const heir = (await w.rowOfLine(B.l)).filter((r) => r.id !== rb.id);
          const d = (await w.orderRefunded()) - w.order.totalCents;
          const carrying = (await w.rows()).filter((r) => r.status !== 'failed' && r.carriesResidue).length;
          const good = fr.status === 201 && stA === 'closed' && stB === 'offered' && p.ok && p.live === rb.amountCents && heir.length === 1 && heir[0].carriesResidue === rb.carriesResidue && carrying <= 1 && d === 0;
          out.push(`${good ? 'OK' : 'MAL'} first=${firstPaid} A=${aK} fr=${fr.status} stA=${stA} stB=${stB} B(${rb.amountCents},res=${rb.carriesResidue}) retry=${p.st}/${p.live} carrying=${carrying} d=${d}`);
        }
      }
    }
    const k = say('65', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 1_800_000);

  it('BWA-65b (N): tres retiros (Y fire×1, W water×1, V water×1; V lleva R); el total llega con las tres en vuelo y las tres fallan: el residuo NO lo toma otra mientras V esté pendiente y queda UN solo residuo; cualquier orden de reintento ⇒ Σ pedido exacto', async () => {
    const out: string[] = [];
    for (const order of [['Y', 'W', 'V'], ['V', 'Y', 'W'], ['W', 'V', 'Y']]) {
      for (let i = 0; i < Math.ceil(N / 3); i++) {
        const w = await world(2000);
        const [Y, W2, V] = await w.marked([{ acc: fire, q: 1, miss: 1 }, { acc: water, q: 1, miss: 1 }, { acc: water, q: 1, miss: 1 }]);
        const by: Record<string, { s: string; l: string }> = { Y, W: W2, V };
        for (const k of ['Y', 'W', 'V']) expect((await w.pay(by[k].s, by[k].l)).ok).toBe(true);
        expect((await w.fullRefund()).status).toBe(201);
        for (const k of ['W', 'V', 'Y']) {
          const [r] = await w.rowOfLine(by[k].l);
          await failAsync(r.id, r.amountCents);
        }
        const amounts: string[] = [];
        let carrying = 0;
        let over = false;
        for (const k of order) {
          const p = await w.pay(by[k].s, by[k].l);
          const live = (await w.rows()).filter((r) => r.status !== 'failed');
          carrying = Math.max(carrying, live.filter((r) => r.carriesResidue).length);
          if (live.reduce((n, r) => n + r.amountCents, 0) > w.P) over = true;
          amounts.push(`${k}=${p.live}`);
        }
        const d = (await w.orderRefunded()) - w.order.totalCents;
        const residueHolder = (await w.rows()).filter((r) => r.status !== 'failed' && r.carriesResidue);
        out.push(`${d === 0 && carrying === 1 && !over && residueHolder.length === 1 && (await w.paidSum()) === w.P ? 'OK' : 'MAL'} order=${order} ${amounts} carrying=${carrying} d=${d}`);
      }
    }
    const k = say('65b', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 1_800_000);

  // ================================================================ BWA-66 (job horario)

  it('BWA-66 (N, «solo avisa»): el job horario con una obligación pendiente ⇒ 0 filas `PaymentRefund` nuevas, 0 llamadas a Stripe y 1 correo al dueño (k=0); a las 24 h otro (k=1), a las 72 h otro (k=2), después 0; «Reembolsar» humano ⇒ 201 y se acaban los avisos', async () => {
    const job = h.app.get(ShipmentPrepService, { strict: false });
    const out: string[] = [];
    const H = 3_600_000;
    for (let i = 0; i < N; i++) {
      const { w, X } = await paidYX(2000);
      expect((await w.fullRefund()).status).toBe(201);
      const [row] = await w.rowOfLine(X.l);
      await failAsync(row.id, row.amountCents);
      const mine = () => bandeja.filter((m) => m.text.includes(X.l)).length;
      const refunds0 = await h.prisma.paymentRefund.count();
      const calls0 = h.stripe.refundCreateCalls.length;
      const t0 = Date.now();
      for (let j = 0; j < 4; j++) await job.notifyOwedMissingRefunds(new Date(t0 + j * 60_000)); // 4 corridas en la misma hora
      const k0 = mine();
      for (let j = 0; j < 3; j++) await job.notifyOwedMissingRefunds(new Date(t0 + 25 * H + j * 60_000));
      const k1 = mine();
      for (let j = 0; j < 3; j++) await job.notifyOwedMissingRefunds(new Date(t0 + 73 * H + j * 60_000));
      const k2 = mine();
      for (let j = 0; j < 3; j++) await job.notifyOwedMissingRefunds(new Date(t0 + (200 + 100 * j) * H));
      const k3 = mine();
      const noRefund = (await h.prisma.paymentRefund.count()) === refunds0 && h.stripe.refundCreateCalls.length === calls0;
      const l = await lineRow(X.l);
      const panel = await h.api('GET', '/admin/vault-accessory-missing?state=offered&pageSize=100', { token: fx.vp.opToken });
      const inPanel = (panel.body.data as { lineId: string; lastAttemptFailed: boolean }[]).find((r) => r.lineId === X.l);
      // el humano presiona «Reembolsar» ⇒ 201 y se acaban los avisos
      const pay = await w.pay(X.s, X.l);
      await job.notifyOwedMissingRefunds(new Date(t0 + 400 * H));
      const kEnd = mine();
      const d = (await w.orderRefunded()) - w.order.totalCents;
      const ok = noRefund && [k0, k1, k2, k3, kEnd].join() === '1,2,3,3,3' && l.refundState === 'offered' && l.lastAttemptFailed && inPanel?.lastAttemptFailed === true && pay.ok && d === 0;
      out.push(`${ok ? 'OK' : 'MAL'} noRefund=${noRefund} k=${[k0, k1, k2, k3, kEnd]} line=${l.refundState} panel=${inPanel?.lastAttemptFailed} pay=${pay.st} d=${d}`);
    }
    const k = say('66', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 1_800_000);

  it('BWA-66b: reembolso humano ANTES del recordatorio ⇒ 0 avisos más; el fallo del correo no consume el aviso (se reintenta la hora siguiente); sin dueño activo no manda ni rompe; total M3 que falla ⇒ sin obligación (quita `owedAfterTotal`)', async () => {
    const job = h.app.get(ShipmentPrepService, { strict: false });
    const H = 3_600_000;
    const { w, X } = await paidYX(2000);
    expect((await w.fullRefund()).status).toBe(201);
    const [row] = await w.rowOfLine(X.l);
    await failAsync(row.id, row.amountCents);
    const mine = () => bandeja.filter((m) => m.text.includes(X.l)).length;
    const t0 = Date.now();
    // fallo del correo ⇒ el aviso no queda consumido
    spy.mockImplementationOnce(async () => {
      throw new Error('smtp caído');
    });
    await job.notifyOwedMissingRefunds(new Date(t0));
    expect(mine()).toBe(0);
    await job.notifyOwedMissingRefunds(new Date(t0 + H));
    expect(mine()).toBe(1);
    // humano paga ⇒ ya no hay recordatorios
    expect((await w.pay(X.s, X.l)).ok).toBe(true);
    await job.notifyOwedMissingRefunds(new Date(t0 + 30 * H));
    await job.notifyOwedMissingRefunds(new Date(t0 + 80 * H));
    expect(mine()).toBe(1);
    // sin dueño activo: no manda ni lanza
    const y = await paidYX(2000);
    expect((await y.w.fullRefund()).status).toBe(201);
    const [ry] = await y.w.rowOfLine(y.X.l);
    await failAsync(ry.id, ry.amountCents);
    await markOwner(h, null);
    await expect(job.notifyOwedMissingRefunds(new Date(t0))).resolves.toBeDefined();
    expect(bandeja.filter((m) => m.text.includes(y.X.l)).length).toBe(0);
    await markOwner(h, ownerId);
    await job.notifyOwedMissingRefunds(new Date(t0 + H));
    expect(bandeja.filter((m) => m.text.includes(y.X.l)).length).toBe(1);
    // total M3 que falla (definitivo) ⇒ las filas en vuelo pierden la marca y no hay obligación
    const z = await paidYX(2000);
    h.stripe.refundOutcome = 'definitive';
    await z.w.fullRefund();
    h.stripe.refundOutcome = 'ok';
    const totalRow = await h.prisma.paymentRefund.findFirstOrThrow({ where: { orderId: z.w.order.id, kind: 'order_full' } });
    expect(totalRow.status).toBe('failed');
    expect((await z.w.rows()).map((r) => r.owedAfterTotal)).toEqual([false, false]);
    const [rz] = await z.w.rowOfLine(z.X.l);
    await failAsync(rz.id, rz.amountCents);
    await job.notifyOwedMissingRefunds(new Date(t0 + 2 * H));
    expect(bandeja.filter((m) => m.text.includes(z.X.l)).length).toBe(0);
  }, 600_000);

  // ================================================================ BWA-67

  it('BWA-67 (N): `offerCents` informativo en líneas SUELTAS y de paquetes: 0 reescrituras tras marcar (total de uno de dos pedidos, fallo, reintento); el panel muestra la oferta VIVA', async () => {
    let good = 0;
    for (let i = 0; i < N; i++) {
      const c = await fx.customer('v5l');
      const a = await fx.acc.mkAccessory({ priceCents: 8900, stockQty: 50, unitCostCents: 3000 });
      const mk = async () => {
        const paid = await fx.paid(c, { accessoryLines: [{ accessoryId: a.id, quantity: 1 }] });
        expect((await fx.place(paid.orderId)).status).toBe(200);
        return paid.orderId;
      };
      const o1 = await mk();
      const o2 = await mk();
      const addr = await fx.address(c.user.id);
      const wd = await fx.withdraw(c.token, { addressId: addr.id, accessories: [{ accessoryId: a.id, quantity: 2 }] });
      expect(wd.status).toBe(201);
      const sid = wd.body.shipmentId as string;
      await h.prisma.shipmentRequest.update({ where: { id: sid }, data: { status: 'picking', pickingAt: new Date() } });
      const line = await h.prisma.shipmentVaultAccessoryLine.findFirstOrThrow({ where: { shipmentRequestId: sid } });
      expect((await miss(sid, line.id, 2)).status).toBe(200);
      const off0 = (await lineRow(line.id)).offerCents;
      const offers: (number | null)[] = [];
      await fx.acc.fullRefund(i % 2 === 0 ? o1 : o2, { reason: 'qa 2.6j suelta' });
      offers.push((await lineRow(line.id)).offerCents);
      const live = await liveMissingOfferCents(h.prisma, line.id);
      const stale = await rm(sid, line.id, 1);
      const pay = await rm(sid, line.id, stale.body?.error?.details?.refundCents);
      offers.push((await lineRow(line.id)).offerCents);
      const row = (await h.prisma.paymentRefund.findMany({ where: { shipmentAccessoryLineId: null, idempotencyKey: { startsWith: 'vacc-wmissing:' }, orderId: { in: [o1, o2] } } })).find((r) => r.status !== 'failed');
      if (row) await failAsync(row.id, row.amountCents);
      offers.push((await lineRow(line.id)).offerCents);
      if (off0 !== null && offers.every((o) => o === off0) && pay.status === 201 && stale.body?.error?.details?.refundCents === live && live < off0) good += 1;
    }
    say('67 suelta', good, N);
    expect(good).toBe(N);
  }, 1_800_000);

  it('BWA-67 migración (BWA-62/67): la nueva es ADITIVA (1 columna, default false, sin DROP) y el relleno corregido da `carriesResidue` correcto con filas CON comisión (0/9 distintas de las reales)', async () => {
    const dir = path.join(__dirname, '../../prisma/migrations');
    const code = (re: RegExp) => {
      const name = fs.readdirSync(dir).filter((d) => re.test(d))[0];
      expect(name).toBeTruthy();
      return fs.readFileSync(path.join(dir, name, 'migration.sql'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    };
    const sqlNew = code(/payment_refund_owed_after_total$/);
    expect(sqlNew).not.toMatch(/\bDROP\b/i);
    expect(sqlNew).toMatch(/ADD COLUMN "owedAfterTotal" BOOLEAN NOT NULL DEFAULT false/);
    const first = (sql: string) => sql.slice(sql.indexOf('UPDATE "PaymentRefund"')).trim().replace(/;$/, '');
    const old = first(code(/payment_refund_bundle_residue$/));
    const fix = first(sqlNew);
    let wrong = 0;
    let n = 0;
    let withFee = 0;
    for (const fee of [0, 300, 1000]) {
      for (let i = 0; i < 3; i++) {
        const { w } = await paidYX(2000, { fee });
        const snap = async () => (await w.rows()).filter((r) => r.status !== 'failed').map((r) => [r.id, r.accBundleId, r.bundleUnits, r.carriesResidue, r.processingFeeCents > 0] as const).sort();
        const real = await snap();
        if (real.some((r) => r[4])) withFee += 1;
        await h.prisma.$executeRawUnsafe(`UPDATE "PaymentRefund" SET "accBundleId" = NULL, "bundleUnits" = NULL, "carriesResidue" = false WHERE "orderAccessoryLineId" = '${w.bl.id}'`);
        await h.prisma.$executeRawUnsafe(old); // 20270109 (puede dejar residuo de más con comisión)
        await h.prisma.$executeRawUnsafe(fix); // la corrección de 20270110
        const rebuilt = await snap();
        const again = await h.prisma.$executeRawUnsafe(fix);
        n += 1;
        if (JSON.stringify(real) !== JSON.stringify(rebuilt) || again < 0) wrong += 1;
        expect(await snap()).toEqual(rebuilt); // idempotente
      }
    }
    say('67 relleno', n - wrong, n, `(${withFee} con comisión)`);
    expect(withFee).toBeGreaterThanOrEqual(6);
    expect(wrong).toBe(0);
  }, 900_000);

  // ================================================================ carreras deterministas (mutantes `now` / `failedAt` antes del candado)

  /** Sostiene el candado del PAQUETE (`OrderAccessoryLine`) desde otra conexión; `release()` lo suelta. */
  async function holdBundle(bundleLineId: string) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let locked = false;
    const done = h.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "OrderAccessoryLine" WHERE id = ${bundleLineId} FOR UPDATE`;
        locked = true;
        await gate;
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
    for (let k = 0; k < 200 && !locked; k++) await sleep(25);
    expect(locked).toBe(true);
    return { release, done };
  }
  const blocked = async () => Number((await h.prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)[0].n);
  const waitBlocked = async (n: number) => {
    for (let k = 0; k < 400; k++) {
      if ((await blocked()) >= n) return;
      await sleep(25);
    }
    throw new Error(`no llegaron ${n} bloqueados`);
  };

  it('SEAL determinista (N por orden): con el candado del paquete tomado se encolan el fallo y el total en un orden y en el otro; el desenlace es el mismo (obligación, Σ exacto) y `failedAt` / sello respetan el orden de commit', async () => {
    const out: string[] = [];
    for (const first of ['total', 'fail'] as const) {
      for (let i = 0; i < N; i++) {
        const { w, X, Y } = await paidYX(2000);
        const T = i % 2 === 0 ? X : Y;
        const [row] = await w.rowOfLine(T.l);
        const hold = await holdBundle(w.bl.id);
        const base = await blocked();
        const run = { total: () => w.fullRefund(), fail: () => failAsync(row.id, row.amountCents) };
        const second = first === 'total' ? 'fail' : 'total';
        const p1 = run[first]();
        await waitBlocked(base + 1);
        const p2 = run[second]();
        await waitBlocked(base + 2);
        hold.release();
        const [r1, r2] = await Promise.all([p1, p2]);
        await hold.done;
        const f = await h.prisma.paymentRefund.findUniqueOrThrow({ where: { id: row.id } });
        const sealed = (await h.prisma.order.findUniqueOrThrow({ where: { id: w.order.id } })).fullRefundClosedAt;
        const st = (await lineRow(T.l)).refundState;
        if (st === 'offered') {
          expect((await w.pay(T.s, T.l)).ok).toBe(true);
        }
        const d = (await w.orderRefunded()) - w.order.totalCents;
        const ordered = f.failedAt && sealed ? (first === 'total' ? f.failedAt >= sealed : f.failedAt <= sealed) : false;
        // el monto del total se calcula en SU primera tx (bajo `Order`) y marca ahí las filas en vuelo: el fallo que llega después, con el sello
        // aún por tomar o ya tomado, deja la obligación (sin ella el total no paga esas unidades: d = −importe de la fila).
        const owedOk = f.owedAfterTotal === true && st === 'offered';
        out.push(`${r1.status < 300 && r2.status < 300 && ordered && owedOk && d === 0 ? 'OK' : 'MAL'} first=${first} line=${st} owed=${f.owedAfterTotal} failedAt-sealed=${f.failedAt && sealed ? f.failedAt.getTime() - sealed.getTime() : '?'} d=${d}`);
      }
    }
    const k = say('SEAL-det', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 1_800_000);

  it('SEAL (sonda de QA): fallo ANTES / DESPUÉS / EN CARRERA con el reembolso total: Σ pedido = pagado exacto, 0 pérdida, 0 5xx (N≥30 en carrera)', async () => {
    const out: string[] = [];
    for (const mode of ['before', 'after', 'race'] as const) {
      for (let i = 0; i < (mode === 'race' ? Math.max(N, 30) : N); i++) {
        const { w, X, Y } = await paidYX(2000);
        const T = i % 4 < 2 ? X : Y;
        const [row] = await w.rowOfLine(T.l);
        let fa: { status: number };
        let fr: { status: number };
        if (mode === 'before') {
          fa = await failAsync(row.id, row.amountCents);
          fr = await w.fullRefund();
        } else if (mode === 'after') {
          fr = await w.fullRefund();
          fa = await failAsync(row.id, row.amountCents);
        } else [fa, fr] = await Promise.all([failAsync(row.id, row.amountCents), w.fullRefund()]);
        const st = (await lineRow(T.l)).refundState;
        if (st === 'offered') expect((await w.pay(T.s, T.l)).ok).toBe(true);
        dropFailed();
        const d = (await w.orderRefunded()) - w.order.totalCents;
        out.push(`${fa.status < 500 && fr.status < 500 && d === 0 ? 'OK' : 'MAL'} ${mode} tgt=${T === X ? 'X' : 'Y'} fa=${fa.status} fr=${fr.status} line=${st} d=${d}`);
      }
    }
    const k = say('SEAL', out.filter((o) => o.startsWith('OK')).length, out.length);
    if (k !== out.length) console.log(out.filter((o) => !o.startsWith('OK')).join('\n')); // eslint-disable-line no-console
    expect(k).toBe(out.length);
  }, 3_600_000);

  // ================================================================ BWA-60 ampliado (propiedad con pasos concurrentes y reembolso total)

  it(`BWA-60 ampliado (N=${NPROP} secuencias aleatorias, pasos también CONCURRENTES: total ∥ fallo, contracargo, cancelar retiro, desmarcar): Σ vivo ≤ P tras CADA paso; Σ del pedido ≤ total; tras el total y cerrar todo, Σ pedido = pagado exacto; completas Σ = P`, async () => {
    const rnd = rngOf(7177);
    let viol = 0;
    let completed = 0;
    let completedBad = 0;
    let totals = 0;
    let totalsBad = 0;
    let conc = 0;
    let n5 = 0;
    let owedSeen = 0;
    let cbSeen = 0;
    const bad: string[] = [];
    for (let s = 0; s < NPROP; s++) {
      const P = [1000, 2000, 2500, 1001, 1999, 3001][rnd(6)];
      const w = await world(P);
      const shape = rnd(3);
      const parts = shape === 0 ? [[{ accessoryId: fire, quantity: 1 }, { accessoryId: water, quantity: 2 }]] : shape === 1 ? [[{ accessoryId: fire, quantity: 1 }], [{ accessoryId: water, quantity: 2 }]] : [[{ accessoryId: fire, quantity: 1 }], [{ accessoryId: water, quantity: 1 }], [{ accessoryId: water, quantity: 1 }]];
      for (const p of parts) await w.wd(p);
      let totalDone = false;
      let cbDone = false;
      let violated = false;
      const trace: string[] = [];
      const lines = () => h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequest: { userId: w.c.user.id } }, include: { shipmentRequest: { select: { id: true, status: true } } }, orderBy: { id: 'asc' } });
      const check = async (what: string) => {
        trace.push(what);
        const sum = await w.paidSum();
        const ord = await w.orderRefunded();
        if (sum > w.P) {
          violated = true;
          bad.push(`s${s} P=${P} Σ=${sum}>${w.P}: ${trace.join('>')}`);
        }
        if (ord > w.order.totalCents && !cbDone) {
          violated = true;
          bad.push(`s${s} pedido ${ord}>${w.order.totalCents}: ${trace.join('>')}`);
        }
      };
      const act = async (kind: string, solo = true): Promise<string> => {
        const ls = await lines();
        const open = ls.filter((l) => l.shipmentRequest.status === 'picking' && l.returnedAt === null);
        const bump = (r: { status: number }) => {
          if (r.status >= 500) n5 += 1;
          return r.status;
        };
        if (kind === 'mark' && open.length) {
          const l = open[rnd(open.length)];
          return `mark=${bump(await miss(l.shipmentRequest.id, l.id, 1 + rnd(l.quantity)))}`;
        }
        if (kind === 'unmark' && open.length) {
          const l = open[rnd(open.length)];
          return `unmark=${bump(await mark(l.shipmentRequest.id, l.id, { prepStatus: 'prepared' }))}`;
        }
        if (kind === 'pay') {
          const off = ls.filter((l) => l.refundState === 'offered' && l.missingQty > 0);
          if (!off.length) return 'pay-none';
          const l = off[rnd(off.length)];
          const p = await w.pay(l.shipmentRequest.id, l.id, solo && rnd(4) === 0 ? 'definitive' : 'ok');
          if (/^5/.test(p.st)) n5 += 1;
          return `pay=${p.st}/${p.live}`;
        }
        if (kind === 'fail') {
          const live = (await w.rows()).filter((r) => r.status !== 'failed');
          if (!live.length) return 'fail-none';
          const r = live[rnd(live.length)];
          return `fail=${bump(await failAsync(r.id, r.amountCents))}`;
        }
        if (kind === 'cancel' && open.length) {
          const l = open[rnd(open.length)];
          return `cancel=${bump(await w.cancelPaid(l.shipmentRequest.id))}`;
        }
        if (kind === 'cb' && !totalDone && !cbDone) {
          cbDone = true;
          cbSeen += 1;
          const o = await h.prisma.order.findUniqueOrThrow({ where: { id: w.order.id } });
          return `cb=${bump(await h.sendStripeWebhook({ type: 'charge.dispute.created', data: { object: { object: 'dispute', payment_intent: o.stripePaymentIntentId } } }))}`;
        }
        if (kind === 'rewd' && !totalDone && !cbDone) {
          const it = (await fx.accessoryItems(w.order.id)).filter((i) => i.custodyQty > 0);
          if (!it.length) return 'rewd-none';
          const pick = it[rnd(it.length)];
          try {
            await w.wd([{ accessoryId: pick.accessoryId, quantity: pick.custodyQty }]);
            return 'rewd=201';
          } catch (e) {
            return `rewd=${/withdraw (\d+)/.exec(String(e))?.[1]}`;
          }
        }
        if (kind === 'total' && !totalDone && !cbDone) {
          totalDone = true;
          totals += 1;
          return `total=${bump(await w.fullRefund())}`;
        }
        return `${kind}-skip`;
      };
      const K = ['mark', 'mark', 'unmark', 'pay', 'pay', 'pay', 'pay', 'fail', 'fail', 'cancel', 'rewd', 'total', 'total', 'cb'];
      if (rnd(2) === 0) {
        for (const l of await lines()) {
          await miss(l.shipmentRequest.id, l.id, l.quantity);
          await w.pay(l.shipmentRequest.id, l.id);
        }
        await check('prefijo');
      }
      const steps = 6 + rnd(10);
      for (let st = 0; st < steps && !violated; st++) {
        const k1 = K[rnd(K.length)];
        if (rnd(3) === 0) {
          const k2 = K[rnd(K.length)];
          conc += 1;
          const [a, b2] = await Promise.all([act(k1, false), act(k2, false)]);
          await check(`[${a}||${b2}]`);
        } else await check(await act(k1));
      }
      if (violated) {
        viol += 1;
        continue;
      }
      // cierre: todo lo ofrecido se paga (con Stripe sano) hasta que no quede obligación
      for (let round = 0; round < 12 && !violated; round++) {
        let progressed = false;
        for (const l of await lines()) {
          if (l.refundState === 'offered' && l.missingQty > 0) {
            const p = await w.pay(l.shipmentRequest.id, l.id);
            progressed = progressed || p.ok;
            await check('close-pay');
          }
        }
        if (!progressed) break;
      }
      if (violated) {
        viol += 1;
        continue;
      }
      const allocUnits = (await h.prisma.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLine: { shipmentRequest: { userId: w.c.user.id } } } })).length;
      void allocUnits;
      const liveRows = (await w.rows()).filter((r) => r.status !== 'failed');
      if ((await w.rows()).some((r) => r.owedAfterTotal)) owedSeen += 1;
      if (totalDone && !cbDone) {
        const d = (await w.orderRefunded()) - w.order.totalCents;
        // lo pagado por el total + lo pagado por filas = lo cobrado, salvo unidades NUNCA marcadas (el total ya las cubrió): d ≤ 0 solo si faltan obligaciones
        const pending = (await lines()).some((l) => l.refundState === 'offered' && l.missingQty > 0);
        if (d !== 0 && !pending) {
          totalsBad += 1;
          bad.push(`s${s} P=${P} tras total Σpedido-total=${d}: ${trace.join('>')}`);
        }
      }
      const L = liveRows.reduce((n, r) => n + (r.bundleUnits ?? 0), 0);
      if (!totalDone && !cbDone && L === 3) {
        completed += 1;
        if ((await w.paidSum()) !== w.P) {
          completedBad += 1;
          bad.push(`s${s} completo Σ=${await w.paidSum()}≠${w.P}: ${trace.join('>')}`);
        }
      }
    }
    say('60', NPROP - viol - totalsBad, NPROP, `Σ>P/pedido>total=${viol} totalesΣ≠=${totalsBad} completas=${completed}(Σ≠P ${completedBad}) con-total=${totals} contracargos=${cbSeen} con-obligación=${owedSeen} concurrentes=${conc} 5xx=${n5}`);
    if (bad.length) console.log(bad.slice(0, 10).join('\n')); // eslint-disable-line no-console
    expect(viol).toBe(0);
    expect(totalsBad).toBe(0);
    expect(completedBad).toBe(0);
    expect(n5).toBe(0);
    expect(conc).toBeGreaterThanOrEqual(NPROP / 4);
    expect(owedSeen).toBeGreaterThan(0);
  }, 7_200_000);
});
