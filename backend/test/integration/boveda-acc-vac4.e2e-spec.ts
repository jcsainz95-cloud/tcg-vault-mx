/**
 * 💰 §BOVEDA-WA-ACC 2.6g (docs/API_CONTRACT_BOVEDA_WA_ACC_2.md; BWA-44 ajustado, BWA-45..49) — contra Postgres REAL.
 * Dos líneas de retiro del MISMO paquete de energías dependen del mismo `j`: cada reembolso (o fila `failed`) re-congela, en su misma tx,
 * el `offerCents` de la otra línea `offered` (evento 3). El pago es `cum(j+m) − cum(j)` bajo CAS ⇒ Σ = P exacto.
 * Paquete: fire 1 ud (A) + water 2 uds (B), U=3 ⇒ cum(1)=floor(P/3), cum(2)=2·floor(P/3), cum(3)=P.
 */
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { BovedaAccDb } from './helpers/boveda-acc-db';
import { itemMissingRefundComponents } from '../../src/common/money';
import { bundleMissingCents } from '../../src/modules/orders/vault-accessory-stock';

const RUN = `vc4${Date.now().toString(36)}`;
const N = Number(process.env.BWA_VAC4_N ?? 10);

describe('💰 §BOVEDA-WA-ACC 2.6g — evento 3: oferta hermana del paquete re-congelada al cambiar j (Postgres real)', () => {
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
    fire = await fx.acc.setEnergy('fire', { stockQty: 500, priceCents: 2500, unitCostCents: 200 });
    water = await fx.acc.setEnergy('water', { stockQty: 500, priceCents: 2500, unitCostCents: 200 });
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

  async function bundleWorld() {
    const deck = await fx.acc.mkDeck({ cards: 2, energies: [{ rawName: 'Basic Fire Energy', quantity: 1 }, { rawName: 'Basic Water Energy', quantity: 2 }] });
    const i1 = await fx.acc.mkItem();
    const i2 = await fx.acc.mkItem();
    const c = await fx.customer('b4');
    const paid = await fx.paid(c, { inventoryItemIds: [i1.id, i2.id], deckPulls: [{ pullToken: fx.acc.token(deck, [i1.id, i2.id]), withEnergyBundle: true }] });
    expect((await fx.place(paid.orderId)).status).toBe(200);
    const bl = await h.prisma.orderAccessoryLine.findFirstOrThrow({ where: { orderId: paid.orderId, kind: 'energy_bundle' } });
    const order = await h.prisma.order.findUniqueOrThrow({ where: { id: paid.orderId } });
    const addr = await fx.address(c.user.id);
    const wd = await fx.withdraw(c.token, { addressId: addr.id, accessories: [{ accessoryId: fire, quantity: 1 }, { accessoryId: water, quantity: 2 }] });
    const id = wd.body.shipmentId as string;
    await h.prisma.shipmentRequest.update({ where: { id }, data: { status: 'picking', pickingAt: new Date() } });
    const lines = await h.prisma.shipmentVaultAccessoryLine.findMany({ where: { shipmentRequestId: id } });
    const A = lines.find((l) => l.accessoryId === fire)!.id;
    const B = lines.find((l) => l.accessoryId === water)!.id;
    expect((await mark(id, A, { prepStatus: 'missing', missingQty: 1, missingReason: 'damaged' })).status).toBe(200);
    expect((await mark(id, B, { prepStatus: 'missing', missingQty: 2, missingReason: 'damaged' })).status).toBe(200);
    const P = bl.unitPriceCents;
    const cm = (cents: number) => itemMissingRefundComponents(order, cents).amountCents;
    /** oferta derivada de forma independiente: cum(j+m) − cum(j) con `j` = Σ unidades de filas vivas del paquete. */
    const expectedOffer = async (m: number) => {
      const agg = await h.prisma.paymentRefund.aggregate({ where: { orderAccessoryLineId: bl.id, status: { not: 'failed' }, idempotencyKey: { startsWith: 'vacc-wmissing:' } }, _sum: { accessoryQty: true } });
      return cm(bundleMissingCents(P, 3, m, agg._sum.accessoryQty ?? 0));
    };
    const offer = async (lid: string) => (await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } })).offerCents;
    const state = async (lid: string) => (await h.prisma.shipmentVaultAccessoryLine.findUniqueOrThrow({ where: { id: lid } })).refundState;
    const paidSum = async () => (await h.prisma.paymentRefund.findMany({ where: { orderAccessoryLineId: bl.id, status: { not: 'failed' }, idempotencyKey: { startsWith: 'vacc-wmissing:' } } })).reduce((n, r) => n + r.amountCents, 0);
    return { id, A, B, P, cm, order, expectedOffer, offer, state, paidSum, orderId: paid.orderId };
  }
  const dropFailedFromStripe = () => {
    for (const [pi, list] of h.stripe.refundsByIntent) h.stripe.refundsByIntent.set(pi, list.filter((r) => r.status !== 'failed'));
  };

  it('BWA-45 (N): A y B offered con j=0; reembolsar A re-congela B EN LA MISMA tx; reembolsar B con ese monto ⇒ Σ = P exacto', async () => {
    let ok = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld();
      const offA0 = w.cm(bundleMissingCents(w.P, 3, 1, 0));
      const offB0 = w.cm(bundleMissingCents(w.P, 3, 2, 0));
      const before = [await w.offer(w.A), await w.offer(w.B)];
      const rA = await refundMissing(w.id, w.A, offA0);
      const offB1 = w.cm(bundleMissingCents(w.P, 3, 2, 1));
      const afterA = await w.offer(w.B); // ya re-congelada al volver la respuesta de A
      const rB = await refundMissing(w.id, w.B, offB1);
      if (JSON.stringify(before) === JSON.stringify([offA0, offB0]) && rA.status === 201 && afterA === offB1 && rB.status === 201 && (await w.paidSum()) === w.cm(w.P) && (await w.state(w.B)) === 'refunded') ok += 1;
    }
    expect(report('45', ok, N)).toBe(N);
  });

  it('BWA-46 orden inverso (B, luego A) y A con Stripe fallido: j baja y las ofertas hermanas se recalculan; Σ = P en ambos órdenes', async () => {
    let okBA = 0;
    let okAB = 0;
    for (let i = 0; i < N; i++) {
      // B primero (j=0 ⇒ cum(2)); A pasa a cum(3)−cum(2); A falla definitivo (vuelve offered) y reintenta
      const w = await bundleWorld();
      expect((await refundMissing(w.id, w.B, w.cm(bundleMissingCents(w.P, 3, 2, 0)))).status).toBe(201);
      const offA = w.cm(bundleMissingCents(w.P, 3, 1, 2));
      const aOffered = await w.offer(w.A);
      h.stripe.refundOutcome = 'definitive';
      const rA = await refundMissing(w.id, w.A, offA);
      h.stripe.refundOutcome = 'ok';
      dropFailedFromStripe();
      const retry = await refundMissing(w.id, w.A, offA);
      if (aOffered === offA && rA.body.missingRefund.state === 'offered' && retry.status === 201 && (await w.paidSum()) === w.cm(w.P)) okBA += 1;
    }
    for (let i = 0; i < N; i++) {
      // A primero y FALLA: j baja a 0 ⇒ B vuelve a su oferta de j=0; B paga; A se re-congela y paga lo que falta
      const w = await bundleWorld();
      h.stripe.refundOutcome = 'definitive';
      const rA = await refundMissing(w.id, w.A, w.cm(bundleMissingCents(w.P, 3, 1, 0)));
      h.stripe.refundOutcome = 'ok';
      dropFailedFromStripe();
      const bBack = await w.offer(w.B);
      const rB = await refundMissing(w.id, w.B, w.cm(bundleMissingCents(w.P, 3, 2, 0)));
      const offA = w.cm(bundleMissingCents(w.P, 3, 1, 2));
      const aNow = await w.offer(w.A);
      const rA2 = await refundMissing(w.id, w.A, offA);
      if (rA.body.missingRefund.state === 'offered' && bBack === w.cm(bundleMissingCents(w.P, 3, 2, 0)) && rB.status === 201 && aNow === offA && rA2.status === 201 && (await w.paidSum()) === w.cm(w.P)) okAB += 1;
    }
    expect([report('46 B→A', okBA, N), report('46 A(fallo)→B→A', okAB, N)]).toEqual([N, N]);
  }, 120_000);

  it('BWA-47: staff abrió B antes de que A se reembolsara ⇒ 409 REFUND_PREVIEW_STALE con el monto VIGENTE; el reintento pasa; 0 líneas en 409 persistente', async () => {
    let ok = 0;
    let stuck = 0;
    for (let i = 0; i < N; i++) {
      const w = await bundleWorld();
      const old = w.cm(bundleMissingCents(w.P, 3, 2, 0));
      expect((await refundMissing(w.id, w.A, w.cm(bundleMissingCents(w.P, 3, 1, 0)))).status).toBe(201);
      const vigente = w.cm(bundleMissingCents(w.P, 3, 2, 1));
      const stale = await refundMissing(w.id, w.B, old);
      const retry = await refundMissing(w.id, w.B, stale.body?.error?.details?.refundCents ?? -1);
      if (stale.status === 409 && stale.body.error.code === 'REFUND_PREVIEW_STALE' && stale.body.error.details.refundCents === vigente && retry.status === 201) ok += 1;
      if (retry.status === 409) stuck += 1;
    }
    expect([report('47', ok, N), stuck]).toEqual([N, 0]);
  });

  it('BWA-48 carrera A ∥ B con j igual (N≥30): un solo pago por j; el perdedor 409 con el monto vigente; Σ ≤ P siempre y = P tras reintentar', async () => {
    const R = Math.max(N, 30);
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await bundleWorld();
      const offA = w.cm(bundleMissingCents(w.P, 3, 1, 0));
      const offB = w.cm(bundleMissingCents(w.P, 3, 2, 0));
      const [ra, rb] = await Promise.all([refundMissing(w.id, w.A, offA), refundMissing(w.id, w.B, offB)]);
      const sumNow = await w.paidSum();
      const loser = ra.status === 409 ? { r: ra, line: w.A } : rb.status === 409 ? { r: rb, line: w.B } : null;
      const winners = [ra, rb].filter((r) => r.status === 201).length;
      if (!loser || winners !== 1 || sumNow > w.cm(w.P) || loser.r.body.error.code !== 'REFUND_PREVIEW_STALE') continue;
      const retry = await refundMissing(w.id, loser.line, loser.r.body.error.details.refundCents);
      if (retry.status === 201 && (await w.paidSum()) === w.cm(w.P)) ok += 1;
    }
    expect(report('48', ok, R)).toBe(R);
  }, 300_000);

  it('BWA-44 ajustado (N=50 secuencias): offerCents de toda línea offered = cum(j+m) − cum(j) con el j vigente tras CADA paso', async () => {
    const R = 50;
    let seed = 777;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    let ok = 0;
    for (let i = 0; i < R; i++) {
      const w = await bundleWorld();
      const m = { A: 1, B: 2 } as const;
      const lid = { A: w.A, B: w.B };
      const consistent = async () => {
        for (const k of ['A', 'B'] as const) if ((await w.state(lid[k])) === 'offered' && (await w.offer(lid[k])) !== (await w.expectedOffer(m[k]))) return false;
        return true;
      };
      const first = rnd(2) === 0 ? 'A' : 'B';
      const second = first === 'A' ? 'B' : 'A';
      let good = await consistent();
      const failFirst = rnd(2) === 0;
      h.stripe.refundOutcome = failFirst ? 'definitive' : 'ok';
      expect((await refundMissing(w.id, lid[first], await w.expectedOffer(m[first]))).status).toBe(201);
      h.stripe.refundOutcome = 'ok';
      if (failFirst) dropFailedFromStripe();
      good = good && (await consistent());
      expect((await refundMissing(w.id, lid[second], await w.expectedOffer(m[second]))).status).toBe(201);
      good = good && (await consistent());
      if (failFirst) {
        expect((await refundMissing(w.id, lid[first], await w.expectedOffer(m[first]))).status).toBe(201);
        good = good && (await consistent());
      }
      if (good && (await w.paidSum()) === w.cm(w.P)) ok += 1;
    }
    expect(report('44', ok, R)).toBe(R);
  }, 300_000);

  it('BWA-49: §2.6g no añade columnas ni migraciones al esquema (el importe se deriva)', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const fs = require('fs') as typeof import('fs');
    const path = require('path') as typeof import('path'); // eslint-disable-line @typescript-eslint/no-var-requires
    const schema = fs.readFileSync(path.join(__dirname, '../../prisma/schema.prisma'), 'utf8');
    const model = /model ShipmentVaultAccessoryLine \{[\s\S]*?\n\}/.exec(schema)![0];
    expect(model).not.toMatch(/amountCents|allocationCents|frozen/i);
    const migs = fs.readdirSync(path.join(__dirname, '../../prisma/migrations')).filter((d) => /^\d/.test(d));
    expect(migs.some((d) => /bundle_offer|alloc.*amount|2_6g/i.test(d))).toBe(false);
    // la última migración sigue siendo la de `offerCents` (46b25fb6): §2.6g no agregó ninguna
    expect(migs.sort().pop()).toBe('20270108000000_vault_accessory_offer_cents');
  });
});
