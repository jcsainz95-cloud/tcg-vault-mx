/**
 * 💰 §BOVEDA-WA-ACC 2.6g + 2.6h (docs/API_CONTRACT_BOVEDA_WA_ACC_2.md; BWA-44..54) — contra Postgres REAL.
 * Cada asignación (pedido de origen × línea de retiro) de un paquete de energías ocupa para siempre un tramo FIJO `[s, s+q)`, con `s` =
 * Σ `missingQty` de las asignaciones anteriores del paquete por `(createdAt, id)` (incluidas `failed`). Importe = `cum(s+q) − cum(s)`;
 * ⛔ sin `j` móvil, sin recálculo de hermanas. Paquete: fire 1 ud (A, tramo [0,1)) + water 2 uds (B, [1,3)); U=3 ⇒ cum(n)=n·floor(P/3), cum(3)=P.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { bundleCumCents } from '../../src/modules/orders/vault-accessory-stock';

const RUN = `vc4${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC4_N ?? 10);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('💰 §BOVEDA-WA-ACC 2.6h — tramo fijo por asignación (Postgres real)', () => {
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
    fire = await fx.acc.setEnergy('fire', { stockQty: 2000, priceCents: 2500, unitCostCents: 200 });
    water = await fx.acc.setEnergy('water', { stockQty: 2000, priceCents: 2500, unitCostCents: 200 });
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
  const dropFailedFromStripe = () => {
    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.status !== 'failed'));
  };

  /** Paquete fire×1 (A) + water×2 (B), precio P. `split`: A y B en retiros DISTINTOS (A el primero). */
  async function bundleWorld(opts: { P?: number; split?: boolean } = {}) {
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
    const mk = async (acc: { accessoryId: string; quantity: number }[]) => {
      const wd = await fx.withdraw(c.token, { addressId: addr.id, accessories: acc });
      if (wd.status >= 300) throw new Error(`withdraw ${wd.status} ${wd.text}`);
      const id = wd.body.shipmentId as string;
      await h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'picking', pickingAt: new Date() } });
      return id;
    };
    let sA: string;
    let sB: string;
    if (opts.split) {
      sA = await mk([{ accessoryId: fire, quantity: 1 }]);
      sB = await mk([{ accessoryId: water, quantity: 2 }]);
    } else sA = sB = await mk([{ accessoryId: fire, quantity: 1 }, { accessoryId: water, quantity: 2 }]);
    const lines = await h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: { in: [sA, sB] } } });
    const A = lines.find((l) => l.accessoryId === fire)!.id;
    const B = lines.find((l) => l.accessoryId === water)!.id;
    // `createdAt` con milisegundos iguales dejaría el orden al id (uuid): se fija A antes que B para que los tramos [0,1) y [1,3) sean deterministas.
    const t0 = Date.now() - 60_000;
    await h.prisma.shipmentVaultAccessoryAllocation.updateMany({ where: { shipmentLineId: A }, data: { createdAt: new Date(t0) } });
    await h.prisma.shipmentVaultAccessoryAllocation.updateMany({ where: { shipmentLineId: B }, data: { createdAt: new Date(t0 + 1000) } });
    expect((await mark(sA, A, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
    expect((await mark(sB, B, { prepStatus: 'missing', missingQty: 2, missingReason: 'damaged' })).status).toBe(200);
    const P = bl.unitPriceCents;
    const cm = (cents: number) => itemMissingRefundComponents(order, cents).amountCents;
    /** importe del tramo [s, s+q) derivado de forma independiente del código. */
    const tramo = (s: number, q: number) => cm(bundleCumCents(P, 3, s + q) - bundleCumCents(P, 3, s));
    const offA = tramo(0, 1);
    const offB = tramo(1, 2);
    const offer = async (lid: string) => (await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } })).offerCents;
    const state = async (lid: string) => (await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } })).refundState;
    const rows = async () => h.prisma.paymentRefund.findMany({ where: { orderAccessoryLineId: bl.id, idempotencyKey: { startsWith: 'vacc-wmissing:' } }, orderBy: { createdAt: 'asc' } });
    const paidSum = async () => (await rows()).filter((r) => r.status !== 'failed').reduce((n, r) => n + r.amountCents, 0);
    const sid = { A: sA, B: sB };
    const lid = { A, B };
    const offerOf = { A: offA, B: offB };
    /** `refund.updated failed` ASÍNCRONO de la fila viva de la asignación `k` (`accessoryQty` 1 = A, 2 = B). */
    const failAsync = async (k: 'A' | 'B') => {
      const row = (await rows()).find((r) => r.accessoryQty === (k === 'A' ? 1 : 2) && r.status !== 'failed')!;
      expect(row).toBeTruthy();
      await h.sendStripeWebhook({ type: 'refund.updated', data: { object: { id: `re_v4_${row.id}`, object: 'refund', status: 'failed', amount: row.amountCents, metadata: { paymentRefundId: row.id }, payment_intent: null } } });
      // el simulador de Stripe sigue contando la fila rechazada como reembolsada: se quita (Stripe real no la cuenta).
      for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.metadata?.paymentRefundId !== row.id));
    };
    /** reembolsa `k` con la oferta vigente; `sync` ⇒ fallo definitivo de Stripe al ejecutar. */
    const pay = async (k: 'A' | 'B', mode: 'ok' | 'sync-fail' = 'ok') => {
      const cents = (await offer(lid[k])) ?? -1;
      h.stripe.refundOutcome = mode === 'sync-fail' ? 'definitive' : 'ok';
      const r = await refundMissing(sid[k], lid[k], cents);
      h.stripe.refundOutcome = 'ok';
      dropFailedFromStripe();
      return r;
    };
    return { c, sid, lid, A, B, P, cm, tramo, offA, offB, offerOf, offer, state, rows, paidSum, failAsync, pay, orderId: paid.orderId, bl };
  }

  it('BWA-45 (N por orden): P=1000, ofertas FIJAS A=333 y B=667; cualquier orden de pago (A→B, B→A) ⇒ Σ = 1000 exacto; 201 la primera y 200 la repetición', async () => {
    let ok = 0;
    for (const order of [['A', 'B'], ['B', 'A']] as const) {
      for (let i = 0; i < N; i++) {
        const w = await bundleWorld({ P: 1000, split: i % 2 === 1 });
        const before = [await w.offer(w.A), await w.offer(w.B)];
        const r1 = await w.pay(order[0]);
        const r2 = await w.pay(order[1]);
        const again = await refundMissing(w.sid[order[0]], w.lid[order[0]], w.offerOf[order[0]]);
        if (JSON.stringify(before) === JSON.stringify([333, 667]) && r1.status === 201 && r2.status === 201 && again.status === 200 && (await w.paidSum()) === 1000) ok += 1;
      }
    }
    expect(report('45', ok, 2 * N)).toBe(2 * N);
  }, 300_000);

  it('BWA-46 (N): la oferta de A (333) y la de B (667) NO cambian al reembolsar o fallar (sync o asíncrono) a la hermana', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld({ P: 1000, split: i % 2 === 0 });
      expect((await w.pay('A', 'sync-fail')).body.missingRefund.state).toBe('offered'); // A falla definitivo
      const afterFail = [await w.offer(w.A), await w.offer(w.B)];
      expect((await w.pay('A')).status).toBe(201); // reintento de A
      const afterPay = await w.offer(w.B);
      await w.failAsync('A'); // A falla ASÍNCRONO tras pagar
      const afterAsync = [await w.offer(w.A), await w.offer(w.B)];
      if (JSON.stringify(afterFail) === '[333,667]' && afterPay === 667 && JSON.stringify(afterAsync) === '[333,667]') ok += 1;
    }
    expect(report('46', ok, N)).toBe(N);
  }, 300_000);

  it('BWA-47 (N): monto distinto del vigente tras el candado ⇒ 409 {refundCents: vigente}; con ese monto ⇒ 201, repetición ⇒ 200; oferta congelada desfasada: 409 una vez y se corrige (0 líneas atascadas)', async () => {
    let ok = 0;
    let stuck = 0;
    let healed = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld({ P: 1000 });
      const stale = await refundMissing(w.sid.B, w.lid.B, w.offB + 1);
      const retry = await refundMissing(w.sid.B, w.lid.B, stale.body?.error?.details?.refundCents ?? -1);
      const repeat = await refundMissing(w.sid.B, w.lid.B, w.offB);
      if (stale.status === 409 && stale.body.error.code === 'REFUND_PREVIEW_STALE' && stale.body.error.details.refundCents === 667 && retry.status === 201 && repeat.status === 200) ok += 1;
      if (retry.status === 409) stuck += 1;
      // oferta congelada ≠ plan vigente (p. ej. un dato viejo): pagar el monto del PLAN con la oferta desfasada NO paga; el 409 trae el vigente y la corrige.
      await h.prisma.shipmentVaultAccessoryLine.update({ where: { id: w.lid.A }, data: { offerCents: w.offA + 7 } });
      const dif = await refundMissing(w.sid.A, w.lid.A, w.offA);
      const fixedOffer = await w.offer(w.lid.A);
      const again = await refundMissing(w.sid.A, w.lid.A, dif.body?.error?.details?.refundCents ?? -1);
      if (dif.status === 409 && dif.body.error.details.refundCents === w.offA && fixedOffer === w.offA && again.status === 201) healed += 1;
      if (again.status === 409) stuck += 1;
    }
    expect([report('47', ok, N), report('47 oferta desfasada', healed, N), stuck]).toEqual([N, N, 0]);
  }, 300_000);

  it('BWA-48 carrera A ∥ B del mismo paquete (N≥30): los tramos son disjuntos ⇒ Σ ≤ P siempre; los 409 traen el monto vigente; tras reintentar Σ = P', async () => {
    const R = Math.max(N, 30);
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await bundleWorld({ split: i % 2 === 0 });
      const [ra, rb] = await Promise.all([refundMissing(w.sid.A, w.lid.A, w.offA), refundMissing(w.sid.B, w.lid.B, w.offB)]);
      let good = (await w.paidSum()) <= w.cm(w.P);
      for (const [k, r] of [['A', ra], ['B', rb]] as const) {
        if (r.status === 409) {
          good = good && r.body.error.details.refundCents === (await w.offer(w.lid[k]));
          good = good && (await refundMissing(w.sid[k], w.lid[k], r.body.error.details.refundCents)).status === 201;
        } else good = good && r.status === 201;
      }
      if (good && (await w.paidSum()) === w.cm(w.P)) ok += 1;
    }
    expect(report('48', ok, R)).toBe(R);
  }, 600_000);

  it('BWA-44 (N=50 secuencias): offerCents de toda línea offered = su importe de tramo FIJO tras CADA paso (nunca cambia por la hermana)', async () => {
    const R = 50;
    let seed = 777;
    const rnd = (n: number) => {
      // mulberry32 (el LCG de baja entropía repetía el mismo valor en las llamadas seguidas)
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) % n);
    };
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await bundleWorld({ split: rnd(2) === 0 });
      const consistent = async () => {
        for (const k of ['A', 'B'] as const) if ((await w.state(w.lid[k])) === 'offered' && (await w.offer(w.lid[k])) !== w.offerOf[k]) return false;
        return true;
      };
      const first = rnd(2) === 0 ? 'A' : 'B';
      const second = first === 'A' ? 'B' : 'A';
      let good = await consistent();
      const failFirst = rnd(2) === 0;
      expect((await w.pay(first, failFirst ? 'sync-fail' : 'ok')).status).toBe(201);
      good = good && (await consistent());
      expect((await w.pay(second)).status).toBe(201);
      good = good && (await consistent());
      if (failFirst) {
        expect((await w.pay(first)).status).toBe(201);
        good = good && (await consistent());
      }
      if (good && (await w.paidSum()) === w.cm(w.P)) ok += 1;
    }
    expect(report('44', ok, R)).toBe(R);
  }, 600_000);

  it('BWA-50 (N): P=2000, A y B pagadas y la fila de A falla ASÍNCRONO ⇒ A re-ofrecida con SU importe (666, no el de B); reintento ⇒ Σ = 2000; Σ > P en 0 instantes', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld({ P: 2000, split: i % 2 === 0 });
      let over = 0;
      const watch = async () => {
        if ((await w.paidSum()) > 2000) over += 1;
      };
      expect([(await w.pay('A')).status, (await w.pay('B')).status]).toEqual([201, 201]);
      await watch();
      await w.failAsync('A');
      await watch();
      const back = [await w.state(w.lid.A), await w.offer(w.lid.A), await w.offer(w.lid.B)];
      const retry = await w.pay('A');
      await watch();
      if (JSON.stringify(back) === JSON.stringify(['offered', 666, 1334]) && retry.status === 201 && over === 0 && (await w.paidSum()) === 2000) ok += 1;
    }
    expect(report('50', ok, N)).toBe(N);
  }, 300_000);

  it('BWA-51 (N): P=2000, falla ASÍNCRONO la fila de B ⇒ B re-ofrecida con SU importe (1334); Σ ≤ P siempre y = P al final', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld({ P: 2000, split: i % 2 === 1 });
      let over = 0;
      const watch = async () => {
        if ((await w.paidSum()) > 2000) over += 1;
      };
      expect([(await w.pay('B')).status, (await w.pay('A')).status]).toEqual([201, 201]);
      await watch();
      await w.failAsync('B');
      await watch();
      const back = [await w.state(w.lid.B), await w.offer(w.lid.B), await w.offer(w.lid.A)];
      const retry = await w.pay('B');
      await watch();
      if (JSON.stringify(back) === JSON.stringify(['offered', 1334, 666]) && retry.status === 201 && over === 0 && (await w.paidSum()) === 2000) ok += 1;
    }
    expect(report('51', ok, N)).toBe(N);
  }, 300_000);

  it('BWA-52 (N): fallan las filas de A y de B (ambos órdenes) ⇒ ambas offered con su importe original; los reintentos ⇒ Σ = P', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld({ P: 2000, split: i % 2 === 0 });
      const [x, y] = i % 4 < 2 ? (['A', 'B'] as const) : (['B', 'A'] as const);
      expect([(await w.pay('A')).status, (await w.pay('B')).status]).toEqual([201, 201]);
      await w.failAsync(x);
      await w.failAsync(y);
      const back = [await w.state(w.A), await w.state(w.B), await w.offer(w.A), await w.offer(w.B), await w.paidSum()];
      const r = [(await w.pay('A')).status, (await w.pay('B')).status];
      if (JSON.stringify(back) === JSON.stringify(['offered', 'offered', 666, 1334, 0]) && JSON.stringify(r) === '[201,201]' && (await w.paidSum()) === 2000) ok += 1;
    }
    expect(report('52', ok, N)).toBe(N);
  }, 300_000);

  it('BWA-53 (N≥30): dos RETIROS distintos del mismo paquete en carrera, sin 409 cuando no hay cambio; y con un cambio concurrente del orden de tramos el 409 trae el monto vigente TRAS el candado (no el previo)', async () => {
    const R = Math.max(N, 30);
    let ok = 0;
    for (let i = 0; i < R; i++) {
      // el candado del paquete lo sostiene otra transacción que, antes de soltarlo, intercambia el orden de A y B (B pasa al tramo [0,2)).
      const w = await bundleWorld({ P: 1000, split: true });
      const allocA = await h.prisma.shipmentVaultAccessoryAllocation.findFirstOrThrow({ where: { shipmentLineId: w.A } });
      const allocB = await h.prisma.shipmentVaultAccessoryAllocation.findFirstOrThrow({ where: { shipmentLineId: w.B } });
      let release!: () => void;
      const hold = new Promise<void>((r) => (release = r));
      let locked!: () => void;
      const gotLock = new Promise<void>((r) => (locked = r));
      const holder = h.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM "OrderAccessoryLine" WHERE id = ${w.bl.id} FOR NO KEY UPDATE`;
          locked();
          await hold;
          await tx.shipmentVaultAccessoryAllocation.update({ where: { id: allocB.id }, data: { createdAt: new Date(allocA.createdAt.getTime() - 1000) } });
        },
        { timeout: 20_000 },
      );
      await gotLock;
      const pending = refundMissing(w.sid.B, w.lid.B, w.offB); // 667 según la lectura previa; vigente tras el candado: B=[0,2) ⇒ 666
      await sleep(250);
      release();
      await holder;
      const r = await pending;
      const now = w.cm(bundleCumCents(1000, 3, 2));
      const vig = r.body?.error?.details?.refundCents;
      const retry = r.status === 409 ? await refundMissing(w.sid.B, w.lid.B, vig) : null;
      if (r.status === 409 && r.body.error.code === 'REFUND_PREVIEW_STALE' && vig === now && retry?.status === 201 && (await w.paidSum()) <= 1000) ok += 1;
    }
    let race = 0;
    for (let i = 0; i < R; i++) {
      const w = await bundleWorld({ P: 1000, split: true });
      const [ra, rb] = await Promise.all([refundMissing(w.sid.A, w.lid.A, w.offA), refundMissing(w.sid.B, w.lid.B, w.offB)]);
      if (ra.status === 201 && rb.status === 201 && (await w.paidSum()) === 1000) race += 1;
    }
    expect([report('53 monto vigente tras el candado', ok, R), report('53 carrera de dos retiros', race, R)]).toEqual([R, R]);
  }, 900_000);

  it('BWA-54 (N=100 secuencias aleatorias): pagos, fallos síncronos y asíncronos en cualquier orden ⇒ Σ pagado ≤ P tras CADA paso y = P al final', async () => {
    const R = 100;
    let seed = 4242;
    const rnd = (n: number) => {
      // mulberry32 (el LCG de baja entropía repetía el mismo valor en las llamadas seguidas)
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return (((t ^ (t >>> 14)) >>> 0) % n);
    };
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const P = [1000, 2000, 2500, 1001, 1999][rnd(5)];
      const w = await bundleWorld({ P, split: rnd(2) === 0 });
      let good = true;
      const watch = async () => {
        if ((await w.paidSum()) > w.cm(P)) good = false;
      };
      const order = rnd(2) === 0 ? (['A', 'B'] as const) : (['B', 'A'] as const);
      for (const k of order) {
        const mode = rnd(3); // 0 ok · 1 fallo síncrono · 2 fallo asíncrono
        const r = await w.pay(k, mode === 1 ? 'sync-fail' : 'ok');
        good = good && r.status === 201;
        await watch();
        if (mode === 2) {
          await w.failAsync(k);
          await watch();
        }
      }
      for (let guard = 0; guard < 6; guard++) {
        for (const k of ['A', 'B'] as const) {
          if ((await w.state(w.lid[k])) !== 'offered') continue;
          const r = await w.pay(k, rnd(4) === 0 ? 'sync-fail' : 'ok');
          good = good && r.status === 201;
          await watch();
        }
      }
      if (good && (await w.paidSum()) === w.cm(P) && (await w.state(w.A)) === 'refunded' && (await w.state(w.B)) === 'refunded') ok += 1;
    }
    expect(report('54', ok, R)).toBe(R);
  }, 1_800_000);

  it('§2.6h `missingRefund` SIEMPRE presente en `vaultAccessoryLines` del cliente: {state,lastAttemptFailed} con faltante, `null` sin él', async () => {
    const w = await bundleWorld({ P: 1000 });
    const addr = await fx.address(w.c.user.id);
    const wd = await fx.withdraw(w.c.token, { addressId: addr.id, accessories: [{ accessoryId: fire, quantity: 1 }] });
    // el paquete ya tiene todo en retiros: este retiro solo existe si la custodia alcanza; si no, se cubre con el primero
    const withNone = wd.status < 300 ? (wd.body.shipmentId as string) : null;
    const lists: { id: string; body: any }[] = [];
    for (const id of new Set([w.sid.A, ...(withNone ? [withNone] : [])])) lists.push({ id, body: (await h.api('GET', `/shipments/${id}`, { token: w.c.token })).body });
    const lines = lists.flatMap((l) => l.body.vaultAccessoryLines ?? []);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      expect(Object.prototype.hasOwnProperty.call(l, 'missingRefund')).toBe(true);
      if (l.missingQty > 0) expect(Object.keys(l.missingRefund).sort()).toEqual(['lastAttemptFailed', 'state']);
      else expect(l.missingRefund).toBeNull();
    }
    expect(lines.some((l) => l.missingRefund !== null)).toBe(true);
  }, 120_000);

  it('BWA-49: §2.6g/§2.6h no añaden columnas ni migraciones al esquema (el importe se deriva de missingQty, precio, U y s)', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path'); // eslint-disable-line @typescript-eslint/no-var-requires
    const schema = fs.readFileSync(path.join(__dirname, '../../prisma/schema.prisma'), 'utf8');
    for (const m of ['ShipmentVaultAccessoryLine', 'ShipmentVaultAccessoryAllocation']) {
      const model = new RegExp(`model ${m} \\{[\\s\\S]*?\\n\\}`).exec(schema)![0];
      expect(model).not.toMatch(/amountCents|allocationCents|frozen|bundleStart|trancheStart|startUnit/i);
    }
    const dir = path.join(__dirname, '../../prisma/migrations');
    const migs = fs.readdirSync(dir).filter((d) => /^\d/.test(d)).sort();
    // ninguna migración de ESTE cambio (nombre de tramo/importe de asignación); las migraciones ajenas futuras no afectan a la prueba.
    expect(migs.filter((d) => /bundle_offer|alloc.*amount|2_6g|2_6h|tramo/i.test(d))).toEqual([]);
  });
});
