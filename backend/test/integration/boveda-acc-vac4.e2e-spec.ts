/**
 * 💰 §BOVEDA-WA-ACC 2.6i (docs/API_CONTRACT_BOVEDA_WA_ACC_2.md; BWA-47, 48, 53, 55..62) — contra Postgres REAL.
 * Residuo del paquete por INVARIANTE, sin posiciones: paquete de U unidades y precio P ⇒ `b = ⌊P/U⌋`, `R = P − U·b`. Bajo el candado del
 * paquete, al pagar `q` unidades: `L` = Σ `bundleUnits` de las filas VIVAS (no `failed`), `Rtomado` = hay fila viva con `carriesResidue`.
 * Importe = `q·b` + (`R` si R>0, L+q = U y no Rtomado). Oferta VIVA (panel, cliente y `refund-missing`); `offerCents` solo informativo.
 * Paquete de prueba: fire×1 (A) + water×2 (B), U = 3. Reemplaza a las pruebas de §2.6g/§2.6h (BWA-44..46, 49..52, 54: obsoletas).
 */
import * as fs from 'fs';
import * as path from 'path';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { bundleBatchCents, liveMissingOfferCents } from '../../src/modules/orders/vault-accessory-stock';

const RUN = `vc4${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC4_N ?? 10);
const NPROP = Number(process.env.BWA_VAC4_NPROP ?? 200);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** mulberry32 con semilla (reproducible). */
const rngOf = (seed0: number) => {
  let seed = seed0;
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
};

describe('💰 §BOVEDA-WA-ACC 2.6i — residuo por invariante, oferta viva, candados (Postgres real)', () => {
  let h: E2EHarness;
  let fx: BovedaAccDb;
  let fire = '';
  let water = '';
  const report = (id: string, k: number, n: number) => {
    // eslint-disable-next-line no-console
    console.log(`[BWA-VAC4 ${id}] ${k}/${n}`);
    return k;
  };
  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    fx = new BovedaAccDb(h, RUN);
    await fx.init();
    fire = await fx.acc.setEnergy('fire', { stockQty: 6000, priceCents: 2500, unitCostCents: 200 });
    water = await fx.acc.setEnergy('water', { stockQty: 6000, priceCents: 2500, unitCostCents: 200 });
  });
  afterAll(async () => {
    await fx?.cleanup();
    await h?.close();
  });
  beforeEach(() => {
    h.stripe.refundOutcome = 'ok';
  });

  const refundMissing = (sid: string, lid: string, cents: number) =>
    h.api('POST', `/admin/shipments/${sid}/vault-accessory-lines/${lid}/refund-missing`, { token: fx.acc.adminToken, json: { expectedRefundCents: cents } });
  const mark = (sid: string, lid: string, json: unknown) => h.api('PATCH', `/admin/shipments/${sid}/vault-accessory-lines/${lid}`, { token: fx.vp.opToken, json });
  const miss = (sid: string, lid: string, q: number) => mark(sid, lid, { prepStatus: 'missing', missingQty: q, missingReason: 'damaged' });
  const cancelShipment = (sid: string) => h.api('PATCH', `/admin/shipments/${sid}/status`, { token: fx.vp.opToken, json: { to: 'cancelado' } });
  const dropFailedFromStripe = () => {
    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.status !== 'failed'));
  };
  const failAsyncRow = async (rowId: string, amountCents: number) => {
    await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: `re_v4_${rowId}`, object: 'refund', status: 'failed', amount: amountCents, metadata: { paymentRefundId: rowId }, payment_intent: null } } });
    // el simulador de Stripe sigue contando la fila rechazada como reembolsada: se quita (Stripe real no la cuenta).
    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.metadata?.paymentRefundId !== rowId));
  };

  /** Paquete fire×1 + water×2 con precio P, ya colocado. `mk` crea un retiro (en `picking`) con los accesorios dados. */
  async function bundleWorld(opts: { P?: number } = {}) {
    const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 1 }, { rawName: 'Basic Water Energy', quantity: 2 }] });
    const i1 = await fx.acc.mkItem();
    const i2 = await fx.acc.mkItem();
    const c = await fx.customer('b4');
    const paid = await fx.paid(c, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: fx.acc.token(deck, [i1.id, i2.id]), withEnergyBundle: true }] });
    expect((await fx.place(paid.orderId)).status).toBe(200);
    const bl0 = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId, kind: 'energy_bundle' } });
    const bl = opts.P ? await h.prisma.orderAccessoryLine.update({ where: { id: bl0.id }, data: { unitPriceCents: opts.P } }) : bl0;
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
    const addr = await fx.address(c.user.id);
    const P = bl.unitPriceCents;
    const cm = (cents: number) => itemMissingRefundComponents(order, cents).amountCents;
    const env = new Map<string, { pi: string; amt: number }>();
    /** retiro con los accesorios dados. `picking`: el envío se PAGA de verdad (webhook) y queda en `picking`; si no, queda `solicitado`. */
    const mk = async (acc: { accessoryId: string; quantity: number }[], picking = true) => {
      const wd = await fx.withdraw(c.token, { addressId: addr.id, accessories: acc });
      if (wd.status >= 300) throw new Error(`withdraw ${wd.status} ${wd.text}`);
      const id = wd.body.shipmentId as string;
      const pi = wd.body.stripe?.paymentIntentId as string;
      const amt = (wd.body.breakdown?.totalCents ?? wd.body.totalCents) as number;
      env.set(id, { pi, amt });
      if (picking) {
        await h.sendStripeWebhook({ type: 'payment_intent.succeeded', data: { object: { id: pi, object: 'payment_intent', amount: amt, amount_received: amt, currency: 'mxn' } } });
        h.stripe.chargedByIntent.set(pi, amt);
        if ((await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } })).status !== 'picking') await h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'picking', pickingAt: new Date() } });
      }
      const lines = await h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: id } });
      return { id, body: wd.body, lines, line: (accId: string) => lines.find((l) => l.accessoryId === accId)!.id };
    };
    /** retiro pagado que se cancela: reembolso total del ENVÍO (`charge.refunded`) ⇒ el retiro queda `cancelado` y las unidades vuelven a la custodia. */
    const cancelPaid = async (sid: string) => {
      const e = env.get(sid) as { pi: string; amt: number };
      return h.sendStripeWebhook({ type: 'charge.refunded', data: { object: { id: `ch_${e.pi}`, object: 'charge', payment_intent: e.pi, amount: e.amt, amount_refunded: e.amt } } });
    };
    /** Σ de las filas de faltante del paquete NO fallidas (lo realmente reembolsado o en vuelo). */
    const rows = async () => h.prisma.paymentRefund.findMany({ where: { orderAccessoryLineId: bl.id, idempotencyKey: { startsWith: 'vacc-wmissing:' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    const liveRows = async () => (await rows()).filter((r) => r.status !== 'failed');
    const paidSum = async () => (await liveRows()).reduce((n, r) => n + r.amountCents, 0);
    const offer = (lid: string) => liveMissingOfferCents(h.prisma, lid);
    const state = async (lid: string) => (await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } })).refundState;
    const rowOfLine = async (lid: string, onlyLive = true) => {
      const al = await h.prisma.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: lid } });
      return (await rows()).filter((r) => (!onlyLive || r.status !== 'failed') && al.some((a) => r.idempotencyKey.startsWith(`vacc-wmissing:${a.id}:`)));
    };
    /** reembolsa la línea con su oferta VIVA; `sync-fail` ⇒ fallo definitivo de Stripe al ejecutar. Un 409 vigente se reintenta con su monto. */
    const pay = async (sid: string, lid: string, mode: 'ok' | 'sync-fail' = 'ok') => {
      h.stripe.refundOutcome = mode === 'sync-fail' ? 'definitive' : 'ok';
      let cents = await offer(lid);
      let r = await refundMissing(sid, lid, cents);
      let stale = 0;
      if (r.status === 409 && r.body?.error?.code === 'REFUND_PREVIEW_STALE') {
        stale += 1;
        cents = r.body.error.details.refundCents;
        r = await refundMissing(sid, lid, cents);
      }
      h.stripe.refundOutcome = 'ok';
      dropFailedFromStripe();
      return { r, cents, stale };
    };
    return { c, addr, P, bl, order, cm, mk, cancelPaid, rows, liveRows, paidSum, offer, state, rowOfLine, pay, orderId: paid.orderId, token: c.token };
  }

  /** Mundo estándar: A = fire×1 y B = water×2 marcados `missing` (retiros juntos o separados). */
  async function markedWorld(P: number, split: boolean) {
    const w = await bundleWorld({ P });
    let sA: string;
    let sB: string;
    let A: string;
    let B: string;
    if (split) {
      const a = await w.mk([{ accessoryId: fire, quantity: 1 }]);
      const b = await w.mk([{ accessoryId: water, quantity: 2 }]);
      sA = a.id;
      sB = b.id;
      A = a.line(fire);
      B = b.line(water);
    } else {
      const x = await w.mk([{ accessoryId: fire, quantity: 1 }, { accessoryId: water, quantity: 2 }]);
      sA = sB = x.id;
      A = x.line(fire);
      B = x.line(water);
    }
    expect((await miss(sA, A, 1)).status).toBe(200);
    expect((await miss(sB, B, 2)).status).toBe(200);
    return { ...w, sid: { A: sA, B: sB }, lid: { A, B } };
  }
  type MW = Awaited<ReturnType<typeof markedWorld>>;
  /** importe esperado de una asignación según el ORÁCULO puro, dado L y Rtomado de las filas vivas del paquete. */
  const expected = async (w: { liveRows: MW['liveRows']; P: number; cm: MW['cm'] }, q: number) => {
    const live = await w.liveRows();
    return w.cm(bundleBatchCents(w.P, 3, live.reduce((n, r) => n + (r.bundleUnits ?? 0), 0), q, live.some((r) => r.carriesResidue)).cents);
  };
  const failLive = async (w: MW, lid: string) => {
    const [row] = await w.rowOfLine(lid);
    expect(row).toBeTruthy();
    await failAsyncRow(row.id, row.amountCents);
  };

  // ================================================================ BWA-55 (bloqueante de QA)

  it('BWA-55 (N): P=2000, U=3: Y(1) y X(2) marcadas; X paga 1332; Y se desmarca y su retiro se cancela por reembolso total del ENVÍO; Z(1) nueva ⇒ 668; Σ = 2000 exacto', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld({ P: 2000 });
      const y = await w.mk([{ accessoryId: fire, quantity: 1 }]);
      await sleep(5);
      const x = await w.mk([{ accessoryId: water, quantity: 2 }]);
      const Y = y.line(fire);
      const X = x.line(water);
      expect([(await miss(y.id, Y, 1)).status, (await miss(x.id, X, 2)).status]).toEqual([200, 200]);
      const px = await w.pay(x.id, X);
      const un = await mark(y.id, Y, { prepStatus: 'prepared' });
      await w.cancelPaid(y.id);
      const stY = (await h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id: y.id } })).status;
      const z = await w.mk([{ accessoryId: fire, quantity: 1 }]);
      const Z = z.line(fire);
      const mz = await miss(z.id, Z, 1);
      const oZ = await w.offer(Z);
      const pz = await w.pay(z.id, Z);
      if (px.cents === w.cm(1332) && px.r.status === 201 && un.status === 200 && stY === 'cancelado' && mz.status === 200 && oZ === w.cm(668) && pz.r.status === 201 && (await w.paidSum()) === w.cm(2000)) ok += 1;
    }
    expect(report('55', ok, N)).toBe(N);
  }, 600_000);

  // ================================================================ BWA-56 (R6-1 de seguridad)

  it('BWA-56 (permutaciones): ni createdAt, ni accessoryId, ni el orden de marcado cambian ningún importe; Σ ≤ P siempre y = P al completar (16 combinaciones × 1)', async () => {
    let ok = 0;
    let n = 0;
    const rnd = rngOf(56);
    for (const split of [false, true]) for (const markFirst of ['A', 'B'] as const) for (const payFirst of ['A', 'B'] as const) for (const skew of [false, true]) {
      n += 1;
      const w = await bundleWorld({ P: 2000 });
      let sA: string;
      let sB: string;
      let A: string;
      let B: string;
      if (split) {
        const a = await w.mk([{ accessoryId: fire, quantity: 1 }]);
        const b = await w.mk([{ accessoryId: water, quantity: 2 }]);
        [sA, sB, A, B] = [a.id, b.id, a.line(fire), b.line(water)];
      } else {
        const x = await w.mk([{ accessoryId: fire, quantity: 1 }, { accessoryId: water, quantity: 2 }]);
        [sA, sB, A, B] = [x.id, x.id, x.line(fire), x.line(water)];
      }
      if (skew) {
        // createdAt de las asignaciones desordenado a propósito (la posición ya no importa)
        const t0 = Date.now() - 600_000;
        for (const lid of [A, B]) await h.prisma.shipmentVaultAccessoryAllocation.updateMany({ where: { shipmentLineId: lid }, data: { createdAt: new Date(t0 + rnd(100_000)) } });
      }
      const lines = { A: [sA, A, 1], B: [sB, B, 2] } as const;
      let good = true;
      for (const k of markFirst === 'A' ? (['A', 'B'] as const) : (['B', 'A'] as const)) good = good && (await miss(lines[k][0], lines[k][1], lines[k][2])).status === 200;
      let L = 0;
      let taken = false;
      for (const k of payFirst === 'A' ? (['A', 'B'] as const) : (['B', 'A'] as const)) {
        const exp = bundleBatchCents(2000, 3, L, lines[k][2], taken);
        const p = await w.pay(lines[k][0], lines[k][1]);
        good = good && p.r.status === 201 && p.cents === w.cm(exp.cents);
        L += lines[k][2];
        taken = taken || exp.carriesResidue;
        good = good && (await w.paidSum()) <= w.cm(2000);
      }
      if (good && (await w.paidSum()) === w.cm(2000)) ok += 1;
    }
    expect(report('56', ok, n)).toBe(n);
  }, 600_000);

  // ================================================================ BWA-57

  it('BWA-57 (N): U=3, P=2000: W(1) paga 666 y X(2) paga 1334 (lleva carriesResidue); reintentar X idéntico ⇒ 200 y 0 filas nuevas; columnas congeladas en la fila', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await markedWorld(2000, i % 2 === 1);
      const pw = await w.pay(w.sid.A, w.lid.A);
      const px = await w.pay(w.sid.B, w.lid.B);
      const rs = await w.liveRows();
      const rW = rs.find((r) => r.accessoryQty === 1);
      const rX = rs.find((r) => r.accessoryQty === 2);
      const before = (await w.rows()).length;
      const again = await refundMissing(w.sid.B, w.lid.B, w.cm(1334));
      const good =
        pw.r.status === 201 && pw.cents === w.cm(666) && px.r.status === 201 && px.cents === w.cm(1334) &&
        rW?.amountCents === w.cm(666) && rW.bundleUnits === 1 && rW.carriesResidue === false && rW.accBundleId === w.bl.id &&
        rX?.amountCents === w.cm(1334) && rX.bundleUnits === 2 && rX.carriesResidue === true && rX.accBundleId === w.bl.id &&
        again.status === 200 && (await w.rows()).length === before && (await w.paidSum()) === w.cm(2000);
      if (good) ok += 1;
    }
    expect(report('57', ok, N)).toBe(N);
  }, 600_000);

  // ================================================================ BWA-58

  it('BWA-58 (N por caso): falla ASÍNCRONA de la fila con el residuo, de la otra y de ambas (cualquier orden) ⇒ solo sus asignaciones vuelven a `offered`; reintento con la oferta viva ⇒ Σ = P; Σ > P en 0 instantes', async () => {
    let ok = 0;
    let n = 0;
    for (const failSet of [['B'], ['A'], ['A', 'B'], ['B', 'A']] as const) for (let i = 0; i < N; i++) {
      n += 1;
      const w = await markedWorld(2000, i % 2 === 0);
      let good = true;
      let over = 0;
      const watch = async () => {
        if ((await w.paidSum()) > w.cm(2000)) over += 1;
      };
      good = good && (await w.pay(w.sid.A, w.lid.A)).r.status === 201 && (await w.pay(w.sid.B, w.lid.B)).r.status === 201;
      await watch();
      for (const k of failSet) {
        await failLive(w, w.lid[k]);
        await watch();
        const l = await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: w.lid[k] } });
        good = good && l.refundState === 'offered' && l.lastAttemptFailed === true;
      }
      const other = (['A', 'B'] as const).filter((k) => !(failSet as readonly string[]).includes(k));
      for (const k of other) good = good && (await state0(w, w.lid[k])) === 'refunded'; // la hermana viva NO se toca
      for (const k of failSet) {
        const q = k === 'A' ? 1 : 2;
        const exp = await expected(w, q);
        good = good && (await w.offer(w.lid[k])) === exp;
        const p = await w.pay(w.sid[k], w.lid[k]);
        good = good && p.r.status === 201 && p.cents === exp;
        await watch();
      }
      if (good && over === 0 && (await w.paidSum()) === w.cm(2000)) ok += 1;
    }
    expect(report('58', ok, n)).toBe(n);
  }, 900_000);
  const state0 = async (w: MW, lid: string) => w.state(lid);

  // ================================================================ BWA-59

  it('BWA-59 (N): línea con fila viva ⇒ desmarcar o cambiar `missingQty` = 409 MISSING_REFUND_LOCKED con 0 cambios; con la fila `failed` ⇒ permitido', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await markedWorld(2000, i % 2 === 0);
      expect((await w.pay(w.sid.B, w.lid.B)).r.status).toBe(201);
      const snap = async () => JSON.stringify([await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: w.lid.B } }), await h.prisma.shipmentVaultAccessoryAllocation.findMany({ where: { shipmentLineId: w.lid.B }, orderBy: { id: 'asc' } })]);
      const s0 = await snap();
      const un = await mark(w.sid.B, w.lid.B, { prepStatus: 'prepared' });
      const ch = await miss(w.sid.B, w.lid.B, 1);
      const same = await miss(w.sid.B, w.lid.B, 2); // el mismo marcado es idempotente (sin cambio)
      const locked = [un, ch].every((r) => r.status === 409 && r.body.error.code === 'MISSING_REFUND_LOCKED' && r.body.error.details?.lineId === w.lid.B);
      const unchanged = (await snap()) === s0;
      // la fila falla (asíncrono) ⇒ se libera y se puede desmarcar
      await failLive(w, w.lid.B);
      const free = await mark(w.sid.B, w.lid.B, { prepStatus: 'prepared' });
      // fallo SÍNCRONO de otra línea (A): también queda libre
      const pa = await w.pay(w.sid.A, w.lid.A, 'sync-fail');
      const freeA = await miss(w.sid.A, w.lid.A, 1);
      if (locked && unchanged && same.status === 200 && free.status === 200 && pa.r.status === 201 && freeA.status === 200) ok += 1;
    }
    expect(report('59', ok, N)).toBe(N);
  }, 600_000);

  it('BWA-59 candados: marcar y desmarcar esperan el candado del paquete; crear la asignación (retiro) lo toma también', async () => {
    let ok = 0;
    for (let i = 0; i < Math.min(N, 5); i++) {
      const w = await markedWorld(2000, true);
      const hold = holdRow(`SELECT id FROM "OrderAccessoryLine" WHERE id = '${w.bl.id}' FOR NO KEY UPDATE`);
      await hold.ready;
      const pend = mark(w.sid.A, w.lid.A, { prepStatus: 'prepared' });
      const done = await Promise.race([pend.then(() => 'done'), sleep(500).then(() => 'blocked')]);
      hold.release();
      await hold.finished;
      const r = await pend;
      // crear asignación: A (desmarcada) se cancela y su unidad vuelve a la custodia; un retiro NUEVO la toma y debe esperar el candado del paquete
      expect((await w.cancelPaid(w.sid.A)).status).toBe(200);
      const hold2 = holdRow(`SELECT id FROM "OrderAccessoryLine" WHERE id = '${w.bl.id}' FOR NO KEY UPDATE`);
      await hold2.ready;
      const wd = fx.withdraw(w.token, { addressId: w.addr.id, accessories: [{ accessoryId: fire, quantity: 1 }] });
      const done2 = await Promise.race([wd.then(() => 'done'), sleep(500).then(() => 'blocked')]);
      hold2.release();
      await hold2.finished;
      const rw = await wd;
      if (done === 'blocked' && r.status === 200 && done2 === 'blocked' && rw.status === 201) ok += 1;
    }
    expect(report('59 candado', ok, Math.min(N, 5))).toBe(Math.min(N, 5));
  }, 300_000);

  /** Una transacción externa que toma un candado de fila y lo sostiene hasta `release()`. */
  function holdRow(sql: string) {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let ready!: () => void;
    const rdy = new Promise<void>((r) => (ready = r));
    const finished = h.prisma.$transaction(
      async (tx) => {
        await tx.$queryRawUnsafe(sql);
        ready();
        await gate;
      },
      { timeout: 60_000 },
    );
    return { ready: rdy, release, finished };
  }
  /** ¿alguien tiene ese candado ahora? (NOWAIT desde otra conexión; `true` = lo sostiene otra transacción). */
  async function isHeld(sql: string): Promise<boolean> {
    try {
      await h.prisma.$queryRawUnsafe(`${sql} NOWAIT`);
      return false;
    } catch (e) {
      return /55P03|could not obtain lock/i.test(String((e as Error).message));
    }
  }

  // ================================================================ BWA-47

  it('BWA-47 (N): monto distinto del VIGENTE tras el candado ⇒ 409 {refundCents: vigente}; con ese monto ⇒ 201; repetición ⇒ 200; 0 líneas con 409 persistente', async () => {
    let ok = 0;
    let stuck = 0;
    for (let i = 0; i < N; i++) {
      const w = await markedWorld(1000, i % 2 === 0);
      // oferta viva de B antes de pagar A: 666 (sola, sin residuo); tras pagar A (333) B pasa a 667 (L+q = 3)
      const before = await w.offer(w.lid.B);
      const pa = await w.pay(w.sid.A, w.lid.A);
      const stale = await refundMissing(w.sid.B, w.lid.B, before);
      const vig = stale.body?.error?.details?.refundCents;
      const retry = await refundMissing(w.sid.B, w.lid.B, vig ?? -1);
      const repeat = await refundMissing(w.sid.B, w.lid.B, vig ?? -1);
      if (stale.status === 409 && stale.body.error.code === 'REFUND_PREVIEW_STALE' && before === w.cm(666) && vig === w.cm(667) && pa.cents === w.cm(333) && retry.status === 201 && repeat.status === 200 && (await w.paidSum()) === w.cm(1000)) ok += 1;
      if (retry.status === 409) stuck += 1;
    }
    expect([report('47', ok, N), stuck]).toEqual([N, 0]);
  }, 600_000);

  // ================================================================ BWA-48

  it('BWA-48 carrera A ∥ B del mismo paquete (N≥30): se serializan por el candado; Σ ≤ P siempre; los 409 traen el vigente; tras reintentar Σ = P', async () => {
    const R = Math.max(N, 30);
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await markedWorld(2000, i % 2 === 0);
      const oA = await w.offer(w.lid.A);
      const oB = await w.offer(w.lid.B);
      const [ra, rb] = await Promise.all([refundMissing(w.sid.A, w.lid.A, oA), refundMissing(w.sid.B, w.lid.B, oB)]);
      let good = (await w.paidSum()) <= w.cm(2000);
      for (const [k, r] of [['A', ra], ['B', rb]] as const) {
        if (r.status === 409) {
          good = good && r.body.error.code === 'REFUND_PREVIEW_STALE' && r.body.error.details.refundCents === (await w.offer(w.lid[k])) && (await refundMissing(w.sid[k], w.lid[k], r.body.error.details.refundCents)).status === 201;
        } else good = good && r.status === 201;
      }
      if (good && (await w.paidSum()) === w.cm(2000)) ok += 1;
    }
    expect(report('48', ok, R)).toBe(R);
  }, 900_000);

  // ================================================================ BWA-53

  it('BWA-53 (N≥30): el 409 del perdedor trae el monto vigente TRAS el candado (no el previo)', async () => {
    const R = Math.max(N, 30);
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await markedWorld(1000, true);
      // quien sostiene el candado del paquete cobra A (fila viva, 333) antes de soltarlo: el monto de B que leyó el perdedor (666) ya no vale
      const allocA = await h.prisma.shipmentVaultAccessoryAllocation.findFirstOrThrow({ where: { shipmentLineId: w.lid.A }, include: { vaultItem: true } });
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const got = new Promise<void>((r) => (locked = r));
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "OrderAccessoryLine" WHERE id = ${w.bl.id} FOR NO KEY UPDATE`;
          locked();
          await gate;
          await tx.paymentRefund.create({
            data: {
              idempotencyKey: `vacc-wmissing:${allocA.id}:1`,
              kind: 'item_delivered',
              status: 'succeeded',
              orderId: w.orderId,
              orderAccessoryLineId: w.bl.id,
              accessoryQty: 1,
              deliveredReason: 'not_arrived',
              reason: `faltante en retiro ${w.sid.A}`,
              amountCents: w.cm(333),
              merchandiseCents: w.cm(333),
              merchandiseIvaCents: 0,
              shippingCents: 0,
              shippingIvaCents: 0,
              processingFeeCents: 0,
              requestedByUserId: 'system:test',
              requestedByRole: 'super_admin',
              stripeRefundId: `re_bwa53_${RUN}_${i}`,
              accBundleId: w.bl.id,
              bundleUnits: 1,
              carriesResidue: false,
            },
          });
        },
        { timeout: 30_000 },
      );
      await got;
      const pending = refundMissing(w.sid.B, w.lid.B, w.cm(666)); // lectura previa: B sola = 666; vigente tras el candado: 667
      await sleep(250);
      release();
      await holder;
      const r = await pending;
      const vig = r.body?.error?.details?.refundCents;
      const retry = r.status === 409 ? await refundMissing(w.sid.B, w.lid.B, vig) : null;
      if (r.status === 409 && r.body.error.code === 'REFUND_PREVIEW_STALE' && vig === w.cm(667) && retry?.status === 201 && (await w.paidSum()) === w.cm(1000)) ok += 1;
    }
    expect(report('53', ok, R)).toBe(R);
  }, 900_000);

  // ================================================================ BWA-62

  it('BWA-62 (N): oferta viva — panel y `missingRefund` coinciden con lo que `refund-missing` cobraría; `offerCents` no se reescribe (0 escrituras); `expectedRefundCents` obsoleto ⇒ 409 con el vigente', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await markedWorld(2000, i % 2 === 0);
      const offerCol = async (lid: string) => (await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } })).offerCents;
      const col0 = [await offerCol(w.lid.A), await offerCol(w.lid.B)];
      const panelOf = async (lid: string) => {
        for (let page = 1; page <= 50; page++) {
          const p = await h.api('GET', `/admin/vault-accessory-missing?state=offered&page=${page}&pageSize=100`, { token: fx.acc.adminToken });
          const hit = (p.body.data as { lineId: string; refundCents: number }[]).find((x) => x.lineId === lid);
          if (hit) return hit.refundCents;
          if (page * 100 >= p.body.total) return undefined;
        }
        return undefined;
      };
      let good = (await panelOf(w.lid.B)) === (await w.offer(w.lid.B)) && (await w.offer(w.lid.B)) === w.cm(1332);
      // tras pagar A (666), la oferta de B cambió en vivo a 1334 (el panel la sigue) y el monto viejo es obsoleto
      good = good && (await w.pay(w.sid.A, w.lid.A)).r.status === 201;
      good = good && (await panelOf(w.lid.B)) === w.cm(1334) && (await w.offer(w.lid.B)) === w.cm(1334);
      const stale = await refundMissing(w.sid.B, w.lid.B, w.cm(1332));
      good = good && stale.status === 409 && stale.body.error.details.refundCents === w.cm(1334);
      // el cliente ve el estado sin monto mientras `offered`
      const mine = await h.api('GET', `/shipments/${w.sid.B}`, { token: w.token });
      const cl = (mine.body.vaultAccessoryLines ?? []).find((x: { id: string }) => x.id === w.lid.B);
      good = good && JSON.stringify(cl?.missingRefund) === JSON.stringify({ state: 'offered', lastAttemptFailed: false });
      good = good && (await w.pay(w.sid.B, w.lid.B)).r.status === 201;
      await failLive(w, w.lid.A);
      good = good && (await w.pay(w.sid.A, w.lid.A)).r.status === 201;
      const col1 = [await offerCol(w.lid.A), await offerCol(w.lid.B)];
      if (good && JSON.stringify(col0) === JSON.stringify(col1)) ok += 1;
    }
    expect(report('62', ok, N)).toBe(N);
  }, 600_000);

  it('BWA-62 migración: ADITIVA (3 columnas + índice, sin DROP) y el relleno de filas previas es correcto e IDEMPOTENTE', async () => {
    const dir = path.join(__dirname, '../../prisma/migrations');
    const name = fs.readdirSync(dir).filter((d) => /payment_refund_bundle_residue$/.test(d))[0];
    expect(name).toBeTruthy();
    const sql = fs.readFileSync(path.join(dir, name, 'migration.sql'), 'utf8');
    const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    expect(code).not.toMatch(/\bDROP\b/i);
    expect(code).toMatch(/ADD COLUMN "accBundleId" TEXT/);
    expect(code).toMatch(/ADD COLUMN "bundleUnits" INTEGER/);
    expect(code).toMatch(/ADD COLUMN "carriesResidue" BOOLEAN NOT NULL DEFAULT false/);
    expect(code).toMatch(/CREATE INDEX "PaymentRefund_accBundleId_idx" ON "PaymentRefund"\("accBundleId"\)/);
    // relleno: filas escritas por el código real, se «envejecen» (columnas nuevas vacías) y la sentencia del relleno las reconstruye
    const w = await markedWorld(2000, false);
    expect((await w.pay(w.sid.A, w.lid.A)).r.status).toBe(201);
    expect((await w.pay(w.sid.B, w.lid.B)).r.status).toBe(201);
    const real = (await w.liveRows()).map((r) => [r.id, r.accBundleId, r.bundleUnits, r.carriesResidue] as const).sort();
    await h.prisma.$executeRawUnsafe(`UPDATE "PaymentRefund" SET "accBundleId" = NULL, "bundleUnits" = NULL, "carriesResidue" = false WHERE "orderAccessoryLineId" = '${w.bl.id}'`);
    const backfill = code.slice(code.indexOf('UPDATE "PaymentRefund"')).trim().replace(/;$/, '');
    const first = await h.prisma.$executeRawUnsafe(backfill);
    const rebuilt = (await w.liveRows()).map((r) => [r.id, r.accBundleId, r.bundleUnits, r.carriesResidue] as const).sort();
    const second = await h.prisma.$executeRawUnsafe(backfill);
    expect(first).toBeGreaterThanOrEqual(2);
    expect(second).toBe(0); // idempotente: solo toca filas sin `accBundleId`
    expect(rebuilt).toEqual(real);
  }, 120_000);

  // ================================================================ BWA-60 (propiedad)

  it(`BWA-60 (N=${NPROP} secuencias aleatorias): marcar, desmarcar, pagar, fallar (sync y async), cancelar retiro, reretirar y reembolso total ⇒ Σ vivo ≤ P tras CADA paso; Σ = P al final cuando todo está reembolsado`, async () => {
    const rnd = rngOf(6060);
    let good = 0;
    let completed = 0;
    let totals = 0;
    let rtomadoHits = 0;
    const bad: string[] = [];
    for (let seq = 0; seq < NPROP; seq++) {
      const P = [1000, 2000, 2500, 1001, 1999, 3001][rnd(6)];
      const w = await bundleWorld({ P });
      const cmP = w.cm(P);
      const log: string[] = [];
      let violated = false;
      let totalDone = false;
      const check = async (what: string) => {
        log.push(what);
        const s = await w.paidSum();
        if (s > cmP) {
          violated = true;
          bad.push(`seq ${seq} P=${P} Σ=${s}>${cmP} tras ${log.join(' > ')}`);
        }
      };
      const shape = rnd(3);
      const parts: { accessoryId: string; quantity: number }[][] = shape === 0 ? [[{ accessoryId: fire, quantity: 1 }, { accessoryId: water, quantity: 2 }]] : shape === 1 ? [[{ accessoryId: fire, quantity: 1 }], [{ accessoryId: water, quantity: 2 }]] : [[{ accessoryId: fire, quantity: 1 }], [{ accessoryId: water, quantity: 1 }], [{ accessoryId: water, quantity: 1 }]];
      for (const p of parts) await w.mk(p);
      const ships = async () => h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequest: { userId: w.c.user.id } }, include: { shipmentRequest: { select: { id: true, status: true } } }, orderBy: { id: 'asc' } });
      const custody = async () => (await fx.accessoryItems(w.orderId)).reduce((n, i) => n + i.custodyQty, 0);
      const hasLive = async (lid: string) => (await w.rowOfLine(lid)).length > 0;
      // la mitad de las secuencias parte de «todo marcado y pagado» (3/3 unidades vivas, un residuo tomado): ahí viven `L+q = U` y `Rtomado`
      if (rnd(2) === 0) {
        for (const l of (await ships()).sort(() => rnd(3) - 1)) {
          await miss(l.shipmentRequest.id, l.id, l.quantity);
          await w.pay(l.shipmentRequest.id, l.id);
        }
        await check('prefijo-pagado');
      }
      const steps = 6 + rnd(9);
      for (let st = 0; st < steps && !violated; st++) {
        const lines = await ships();
        const open = lines.filter((l) => l.shipmentRequest.status === 'picking' && l.returnedAt === null);
        const kinds = ['mark', 'mark', 'unmark', 'pay', 'pay', 'pay', 'pay', 'failAsync', 'failAsync', 'failAsync', 'cancel', 'rewithdraw', 'total'] as const;
        const kind = kinds[rnd(kinds.length)];
        if (kind === 'mark' && open.length > 0) {
          const l = open[rnd(open.length)];
          const r = await miss(l.shipmentRequest.id, l.id, 1 + rnd(l.quantity));
          if (![200, 409].includes(r.status)) bad.push(`seq ${seq} mark ${r.status} ${r.text.slice(0, 120)}`);
          await check(`mark(${l.quantity})=${r.status}`);
        } else if (kind === 'unmark' && open.length > 0) {
          const l = open[rnd(open.length)];
          const locked = await hasLive(l.id);
          const r = await mark(l.shipmentRequest.id, l.id, { prepStatus: 'prepared' });
          if (locked && !(r.status === 409 && r.body.error.code === 'MISSING_REFUND_LOCKED')) bad.push(`seq ${seq} unmark con fila viva respondió ${r.status}`);
          await check(`unmark=${r.status}`);
        } else if (kind === 'pay') {
          const offered = lines.filter((l) => l.refundState === 'offered' && l.missingQty > 0);
          if (offered.length === 0) continue;
          const l = offered[rnd(offered.length)];
          const alloc = await h.prisma.shipmentVaultAccessoryAllocation.findFirst({ where: { shipmentLineId: l.id } });
          const q = alloc?.missingQty ?? 0;
          const exp = await expected(w, q);
          const o = await w.offer(l.id);
          if (!totalDone && o > 0 && o !== exp) bad.push(`seq ${seq} oferta ${o} ≠ oráculo ${exp}`);
          const p = await w.pay(l.shipmentRequest.id, l.id, rnd(4) === 0 ? 'sync-fail' : 'ok');
          if (!totalDone && p.r.status !== 201 && o > 0) bad.push(`seq ${seq} pay ${p.r.status} ${p.r.text.slice(0, 120)}`);
          await check(`pay(${q})=${p.r.status}`);
        } else if (kind === 'failAsync') {
          const live = await w.liveRows();
          if (live.length === 0) continue;
          const row = live[rnd(live.length)];
          // la jugada de `Rtomado`: falla una fila SIN residuo mientras otra fila viva lo lleva (al reofrecerla, L+q = U otra vez)
          if (!row.carriesResidue && live.some((r) => r.carriesResidue)) rtomadoHits += 1;
          await failAsyncRow(row.id, row.amountCents);
          await check('failAsync');
        } else if (kind === 'cancel' && open.length > 0) {
          const l = open[rnd(open.length)];
          const r = await w.cancelPaid(l.shipmentRequest.id);
          await check(`cancel=${r.status}`);
        } else if (kind === 'rewithdraw' && !totalDone) {
          const items = await fx.accessoryItems(w.orderId);
          const want = items.filter((i) => i.custodyQty > 0).map((i) => ({ accessoryId: i.accessoryId, quantity: i.custodyQty }));
          if (want.length === 0) continue;
          const pick = want[rnd(want.length)];
          let st = 201;
          try {
            await w.mk([pick]);
          } catch (e) {
            st = Number(/withdraw (\d+)/.exec(String(e))?.[1] ?? 500);
          }
          await check(`rewithdraw=${st}`);
        } else if (kind === 'total' && !totalDone && rnd(3) === 0) {
          const r = await fx.acc.fullRefund(w.orderId, { reason: 'bwa-60' });
          totalDone = true;
          totals += 1;
          await check(`total=${r.status}`);
        }
      }
      if (violated) continue;
      if (totalDone) {
        // tras el total ya no se crean reembolsos de faltante nuevos; Σ vivo sigue ≤ P
        good += 1;
        continue;
      }
      // cierre: todo marcado y reembolsado (reintentando los fallos); las unidades en custodia se reretiran
      for (let round = 0; round < 12 && !violated; round++) {
        const lines = await ships();
        for (const l of lines.filter((x) => x.shipmentRequest.status === 'picking' && x.returnedAt === null)) {
          if (await hasLive(l.id)) {
            // fila viva con unidades sin faltante: se cancela el retiro (las vuelve a la custodia) y se reretira
            const alloc = await h.prisma.shipmentVaultAccessoryAllocation.findFirst({ where: { shipmentLineId: l.id } });
            if ((alloc?.missingQty ?? 0) < l.quantity) await w.cancelPaid(l.shipmentRequest.id);
            continue;
          }
          await miss(l.shipmentRequest.id, l.id, l.quantity);
        }
        for (const l of await ships()) {
          if (l.refundState === 'offered' && l.missingQty > 0) {
            await w.pay(l.shipmentRequest.id, l.id, rnd(5) === 0 ? 'sync-fail' : 'ok');
            await check('close-pay');
          }
        }
        const items = await fx.accessoryItems(w.orderId);
        const want = items.filter((i) => i.custodyQty > 0).map((i) => ({ accessoryId: i.accessoryId, quantity: i.custodyQty }));
        if (want.length > 0) await w.mk(want).catch(() => undefined);
        const units = (await w.liveRows()).reduce((n, r) => n + (r.bundleUnits ?? 0), 0);
        if (units === 3 && (await custody()) === 0) break;
      }
      if (violated) continue;
      const units = (await w.liveRows()).reduce((n, r) => n + (r.bundleUnits ?? 0), 0);
      const sum = await w.paidSum();
      if (units === 3) {
        completed += 1;
        if (sum !== cmP) {
          bad.push(`seq ${seq} P=${P} todo reembolsado pero Σ=${sum}≠${cmP}`);
          continue;
        }
      }
      if (bad.length === 0 || !bad[bad.length - 1].startsWith(`seq ${seq} `)) good += 1;
    }
    // eslint-disable-next-line no-console
    console.log(`[BWA-VAC4 60] ${good}/${NPROP} secuencias sin violación · completas (3/3 unidades, Σ=P): ${completed} · con reembolso total: ${totals} · jugadas de Rtomado: ${rtomadoHits} · ${bad.slice(0, 5).join(' | ')}`);
    expect(bad).toEqual([]);
    expect(good).toBe(NPROP);
    expect(completed).toBeGreaterThanOrEqual(Math.floor(NPROP * 0.4));
    expect(rtomadoHits).toBeGreaterThanOrEqual(Math.floor(NPROP / 20)); // la propiedad SÍ ejercita el caso que mata al mutante «sin Rtomado»
  }, 7_200_000);

  // ================================================================ BWA-61

  it('BWA-61 carrera `refund-missing` ∥ `refund-delivered` del mismo paquete (N≥30): 0 interbloqueos (40P01) y 0 5xx; el 409 de `refund-missing` trae el monto vigente', async () => {
    const R = Math.max(N, 30);
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await markedWorld(2000, i % 2 === 0);
      const oB = await w.offer(w.lid.B);
      const rd = fx.acc.refundAccDelivered(w.orderId, w.bl.id, { quantity: 1, expectedRefundCents: 1, reason: 'not_arrived', note: 'carrera de candados de prueba' });
      const [rb, d] = await Promise.all([refundMissing(w.sid.B, w.lid.B, oB), rd]);
      const bodies = JSON.stringify([rb.body, d.body]);
      const fine = rb.status < 500 && d.status < 500 && !/40P01|deadlock/i.test(bodies);
      let vigOk = true;
      if (rb.status === 409) vigOk = rb.body.error.details.refundCents === (await w.offer(w.lid.B));
      if (fine && vigOk && [201, 409].includes(rb.status) && d.status === 409) ok += 1;
    }
    expect(report('61 carrera', ok, R)).toBe(R);
  }, 900_000);

  it('BWA-61 orden de candados (determinista): paquete → retiro → pedido → línea en refund-missing, marcar, refund-delivered, reembolso total, cancelar retiro y webhook de fallo', async () => {
    const bundleHeld = (id: string) => isHeld(`SELECT id FROM "OrderAccessoryLine" WHERE id = '${id}' FOR NO KEY UPDATE`);
    const shipHeld = (id: string) => isHeld(`SELECT id FROM "ShipmentRequest" WHERE id = '${id}' FOR UPDATE`);
    const lineHeld = (id: string) => isHeld(`SELECT id FROM "ShipmentVaultAccessoryLine" WHERE id = '${id}' FOR UPDATE`);
    const orderLock = (id: string) => `SELECT id FROM "Order" WHERE id = '${id}' FOR UPDATE`;
    const out: Record<string, boolean> = {};
    // (1) refund-missing y (2) marcar: bloqueados en el PEDIDO ya sostienen paquete y retiro, y todavía NO la línea
    for (const route of ['refund-missing', 'mark'] as const) {
      const w = await markedWorld(2000, true);
      const hold = holdRow(orderLock(w.orderId));
      await hold.ready;
      const call = route === 'mark' ? mark(w.sid.B, w.lid.B, { prepStatus: 'prepared' }) : refundMissing(w.sid.B, w.lid.B, await w.offer(w.lid.B));
      await sleep(600);
      out[route] = (await bundleHeld(w.bl.id)) && (await shipHeld(w.sid.B)) && !(await lineHeld(w.lid.B));
      hold.release();
      await hold.finished;
      await call;
    }
    // (3) refund-delivered del paquete: bloqueado en el pedido ya sostiene el paquete
    {
      const w = await markedWorld(2000, true);
      const hold = holdRow(orderLock(w.orderId));
      await hold.ready;
      const call = fx.acc.refundAccDelivered(w.orderId, w.bl.id, { quantity: 1, expectedRefundCents: 1, reason: 'not_arrived', note: 'orden de candados de prueba' });
      await sleep(600);
      out['refund-delivered'] = await bundleHeld(w.bl.id);
      hold.release();
      await hold.finished;
      await call;
    }
    // (4) reembolso total: ya sostiene el paquete mientras espera el retiro del pedido
    {
      const w = await markedWorld(2000, true);
      const hold = holdRow(`SELECT id FROM "ShipmentRequest" WHERE id = '${w.sid.B}' FOR UPDATE`);
      await hold.ready;
      const call = fx.acc.fullRefund(w.orderId, { reason: 'orden de candados' });
      await sleep(800);
      out['full-refund'] = await bundleHeld(w.bl.id);
      hold.release();
      await hold.finished;
      await call;
    }
    // (5) cancelar retiro (reembolso total del envío): bloqueado en el retiro ya sostiene el paquete
    {
      const w = await markedWorld(2000, true);
      const hold = holdRow(`SELECT id FROM "ShipmentRequest" WHERE id = '${w.sid.B}' FOR UPDATE`);
      await hold.ready;
      const call = w.cancelPaid(w.sid.B);
      await sleep(800);
      out['cancel'] = await bundleHeld(w.bl.id);
      hold.release();
      await hold.finished;
      await call;
    }
    // (5b) cancelar a mano un retiro `solicitado` (PATCH status): lo mismo
    {
      const w = await bundleWorld({ P: 2000 });
      const x = await w.mk([{ accessoryId: water, quantity: 2 }], false);
      const hold = holdRow(`SELECT id FROM "ShipmentRequest" WHERE id = '${x.id}' FOR UPDATE`);
      await hold.ready;
      const call = cancelShipment(x.id);
      await sleep(800);
      out['cancel-manual'] = await bundleHeld(w.bl.id);
      hold.release();
      await hold.finished;
      await call;
    }
    // (6) webhook de fallo: bloqueado en el pedido ya sostiene paquete y retiro, y todavía NO la línea
    {
      const w = await markedWorld(2000, true);
      expect((await w.pay(w.sid.B, w.lid.B)).r.status).toBe(201);
      const [row] = await w.rowOfLine(w.lid.B);
      const hold = holdRow(orderLock(w.orderId));
      await hold.ready;
      const call = failAsyncRow(row.id, row.amountCents);
      await sleep(600);
      out['webhook'] = (await bundleHeld(w.bl.id)) && (await shipHeld(w.sid.B)) && !(await lineHeld(w.lid.B));
      hold.release();
      await hold.finished;
      await call;
    }
    expect(out).toEqual({ 'refund-missing': true, mark: true, 'refund-delivered': true, 'full-refund': true, cancel: true, 'cancel-manual': true, webhook: true });
  }, 300_000);

  it('BWA-61 estática: ninguna ruta toma la línea del retiro antes que `Order`; el cuerpo único de candados va paquete → retiro → pedido → línea', () => {
    const root = path.join(__dirname, '../../src/modules');
    const stock = fs.readFileSync(path.join(root, 'orders/vault-accessory-stock.ts'), 'utf8');
    const body = stock.slice(stock.indexOf('export async function lockWithdrawalLineContext'), stock.indexOf('export async function lockMissingFailureContext'));
    const idx = ['await lockBundleLines(', 'await lockShipmentRows(', 'FROM "Order" WHERE id = ANY', 'FROM "ShipmentVaultAccessoryLine" WHERE id'].map((s) => body.indexOf(s));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    // las rutas llaman al cuerpo único ANTES de escribir o leer la línea
    const prep = fs.readFileSync(path.join(root, 'shipments/shipment-prep.service.ts'), 'utf8');
    for (const fn of ['async markVaultAccessoryLine', 'async refundVaultAccessoryMissing']) {
      const fnBody = prep.slice(prep.indexOf(fn));
      const txAt = fnBody.indexOf('$transaction(');
      const lockAt = fnBody.indexOf('lockWithdrawalLineContext(');
      const inTx = fnBody.slice(txAt);
      const lineAt = txAt + inTx.search(/shipmentVaultAccessoryLine\.(findUnique|update)/);
      expect(lockAt).toBeGreaterThan(txAt);
      expect(lockAt).toBeLessThan(lineAt);
    }
    // el FOR UPDATE de la línea solo existe en el cuerpo único y en la reapertura por fallo (que ya corre bajo él)
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (p.endsWith('.ts') && /"ShipmentVaultAccessoryLine" WHERE id = [^`]*FOR UPDATE/.test(fs.readFileSync(p, 'utf8')) && !p.endsWith('orders/vault-accessory-stock.ts')) offenders.push(p);
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });

  // ================================================================ §2.6h (sigue vigente)

  it('`missingRefund` SIEMPRE presente en `vaultAccessoryLines` del cliente: {state,lastAttemptFailed} con faltante, `null` sin él', async () => {
    const w = await markedWorld(1000, true);
    const lists: { id: string; body: any }[] = [];
    for (const id of new Set([w.sid.A, w.sid.B])) lists.push({ id, body: (await h.api('GET', `/shipments/${id}`, { token: w.token })).body });
    const lines = lists.flatMap((l) => l.body.vaultAccessoryLines ?? []);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(Object.prototype.hasOwnProperty.call(l, 'missingRefund')).toBe(true);
      if (l.missingQty > 0) expect(Object.keys(l.missingRefund).sort()).toEqual(['lastAttemptFailed', 'state']);
      else expect(l.missingRefund).toBeNull();
    }
    expect(lines.some((l) => l.missingRefund !== null)).toBe(true);
  }, 120_000);
});
