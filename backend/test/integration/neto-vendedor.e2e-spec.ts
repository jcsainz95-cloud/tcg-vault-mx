/**
 * `neto-vendedor.e2e-spec.ts` — **§NETO-VENDEDOR** (`docs/API_CONTRACT_NETO_VENDEDOR.md`): el depósito que lee el vendedor
 * es el que se le va a depositar. Propiedad: backend. Postgres real; las puertas van por HTTP. Lo que no se puede fabricar
 * por la puerta (una fila ya mal, una baja ya vencida, totales incoherentes) se siembra por Prisma y se dice.
 */
import { E2EHarness } from './helpers/e2e-app';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';
import { BuylistService } from '../../src/modules/buylist/buylist.service';
import { projectPayoutNetCents } from '../../src/modules/buylist/buylist-payout';

const CLABE = '012345678901234567';
/** Centavos (contrato §3): ofertado 50000, aceptado 40000, envío 18000. */
const OFFERED = 50_000;
const OTHER = 30_000;
const ACCEPTED = 40_000;
const FEE = 18_000;
const DAY = 86_400_000;

type Stage = 'ofertada' | 'aceptada' | 'en_transito' | 'recibida' | 'verificacion';
interface Deposit {
  state: string;
  grossCents: number | null;
  shippingFeeCents: number | null;
  netCents: number;
  pendingRevision: boolean;
}
interface SellerLine {
  id: string;
  depositCents?: number | null;
  revision: { state: string } | null;
}
interface SellerBody {
  status: string;
  deposit?: Deposit | null;
  offer: { netCents: number; lines: Record<string, unknown>[] } | null;
  items: SellerLine[];
}

describe('E2E — §NETO-VENDEDOR', () => {
  let h: E2EHarness;
  let restoreEsDials: (() => Promise<void>) | undefined;
  let cus: string;
  let other: string;
  let op: string;
  let adm: string;
  let cardId: string;
  let addressId: string;
  const created: string[] = [];

  const post = (path: string, token: string, json?: Record<string, unknown>) => h.api('POST', path, { token, json });
  const ok = async (p: ReturnType<typeof post>, status = 200) => {
    const res = await p;
    expect([res.status, res.status === status ? '' : res.body]).toEqual([status, '']);
    return res;
  };
  const rowOf = async (srId: string) => (await h.prisma.sellRequest.findUnique({ where: { id: srId }, include: { items: true } }))!;
  /** La base es compartida y el vendedor de prueba tiene topes: lo anterior deja de contar. */
  const release = () =>
    h.prisma.sellRequest.updateMany({
      where: { id: { in: created } },
      data: { status: 'rechazada', closedAt: new Date(), paidAt: null },
    });

  interface Sale {
    srId: string;
    ids: string[];
  }

  async function sale(prices: number[] = [OFFERED], stage: Stage = 'verificacion', persona = false): Promise<Sale> {
    const res = await ok(
      post('/buylist/requests', cus, {
        items: prices.map(() => ({ cardId, productType: 'raw', rawCondition: 'NM' })),
        clabe: CLABE,
        addressId,
      }),
      201,
    );
    const srId = (res.body as { sellRequestId: string }).sellRequestId;
    created.push(srId);
    const detail = await h.api('GET', `/admin/buylist/${srId}`, { token: adm });
    const ids = (detail.body as { items: { id: string }[] }).items.map((i) => i.id);
    await ok(
      post(`/admin/buylist/${srId}/offer`, adm, {
        lines: ids.map((itemId, n) => ({ itemId, decision: 'buy', overridePriceCents: prices[n], overrideReason: 'precio de la prueba' })),
      }),
    );
    const s = { srId, ids };
    if (stage === 'ofertada') return s;
    await ok(post(`/buylist/requests/${srId}/offer-response`, cus, { decision: 'accept' }));
    if (persona) await ok(h.api('PUT', `/admin/buylist/${srId}/in-person`, { token: adm, json: {} }));
    if (stage === 'aceptada') return s;
    if (!persona) await ok(post(`/admin/buylist/${srId}/confirm-shipment`, op, {}));
    if (stage === 'en_transito') return s;
    await ok(post(`/admin/buylist/${srId}/receive`, op, persona ? { receivedVia: 'in_person', idChecked: true } : undefined));
    if (stage === 'recibida') return s;
    await ok(post(`/admin/buylist/${srId}/verify`, op));
    return s;
  }

  const decide = (itemId: string, json: Record<string, unknown>) =>
    ok(h.api('PATCH', `/admin/buylist/items/${itemId}/decision`, { token: op, json }));
  const approve = (itemId: string) => decide(itemId, { decision: 'approve' });
  const reject = (itemId: string, reasonCode: 'other' | 'not_received' = 'other') =>
    decide(itemId, { decision: 'reject', reasonCode, reason: 'rechazo de la prueba' });
  const revise = (itemId: string, cents = ACCEPTED) =>
    ok(post(`/admin/buylist/items/${itemId}/revise-price`, op, { revisedPriceCents: cents, reasonCode: 'condition_mismatch' }));
  const respond = (s: Sale, itemId: string, json: Record<string, unknown>) =>
    ok(post(`/buylist/requests/${s.srId}/items/${itemId}/revision-response`, cus, json));
  const accept = (s: Sale, itemId: string, cents = ACCEPTED) => respond(s, itemId, { decision: 'accept', expectedRevisedPriceCents: cents });
  const decline = (s: Sale, itemId: string) => respond(s, itemId, { decision: 'decline' });
  const pay = (srId: string, expectedNetCents: number) =>
    post(`/admin/buylist/${srId}/pay-spei`, adm, { speiReference: 'SPEI-NETO', expectedNetCents });
  const ageRevision = (itemId: string, days: number) =>
    h.prisma.sellRequestItem.update({ where: { id: itemId }, data: { revisionProposedAt: new Date(Date.now() - days * DAY) } });

  /** El DTO del vendedor. `lines` va en el orden de `s.ids`. En cada lectura, NV-8: bruto − envío = neto (salvo piso 0). */
  async function seen(s: Sale) {
    const res = await ok(h.api('GET', `/buylist/requests/${s.srId}`, { token: cus }));
    const body = res.body as SellerBody;
    const d = body.deposit;
    if (d && d.grossCents != null) expect(d.netCents).toBe(Math.max(0, d.grossCents - d.shippingFeeCents!));
    const byId = new Map(body.items.map((i) => [i.id, i]));
    return {
      body,
      deposit: d,
      lines: s.ids.map((id) => byId.get(id)!.depositCents),
      revisions: s.ids.map((id) => byId.get(id)!.revision?.state ?? null),
      offerNet: body.offer?.netCents,
    };
  }

  const dep = (state: string, grossCents: number, netCents: number, pendingRevision = false, shippingFeeCents = FEE) => ({
    state,
    grossCents,
    shippingFeeCents,
    netCents,
    pendingRevision,
  });

  beforeAll(async () => {
    h = await E2EHarness.create();
    restoreEsDials = await pinBuylistEsDialsOff(h.prisma);
    await seedE2E(h.prisma);
    cus = await h.login(E2E_USERS.customer2.email, E2E_USERS.customer2.password);
    other = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    op = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    adm = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    cardId = (await h.prisma.card.findUnique({ where: { externalId: E2E_CARDS.charizard.externalId } }))!.id;
    const u = await h.prisma.user.findUnique({ where: { email: E2E_USERS.customer2.email } });
    addressId = (await h.prisma.address.findFirst({ where: { userId: u!.id } }))!.id;
  });

  afterAll(async () => {
    await release();
    await restoreEsDials?.();
    await h?.close();
  });

  beforeEach(() => release());

  describe('S2 — la premisa: la proyección de la mesa coincide con lo que sella `pay-spei`', () => {
    /** La función de la mesa sobre las filas tal como están. */
    const projected = async (srId: string) => {
      const row = await rowOf(srId);
      return projectPayoutNetCents({ lines: row.items, offerShippingFeeCents: row.offerShippingFeeCents, legacy: row });
    };

    it.each(['ofertada', 'aceptada', 'en_transito', 'recibida', 'verificacion'] as const)(
      'S2 sin ningún veredicto (%s): el neto proyectado es `offer.netCents`',
      async (stage) => {
        const s = await sale([OFFERED, OTHER], stage);
        const p = await projected(s.srId);
        expect([p.netCents, p.isFinal]).toEqual([(await seen(s)).offerNet, false]);
        expect(p.netCents).toBe(OFFERED + OTHER - FEE);
      },
    );

    const verdicts: [string, number[], (s: Sale) => Promise<unknown>, boolean][] = [
      ['dos aprobadas', [OFFERED, OTHER], async (s) => { await approve(s.ids[0]); await approve(s.ids[1]); }, false],
      ['aprobada y rechazada', [OFFERED, OTHER], async (s) => { await approve(s.ids[0]); await reject(s.ids[1]); }, false],
      ['aprobada y no llegada', [OFFERED, OTHER], async (s) => { await approve(s.ids[0]); await reject(s.ids[1], 'not_received'); }, false],
      ['baja aceptada y aprobada', [OFFERED, OTHER], async (s) => { await revise(s.ids[0]); await accept(s, s.ids[0]); await approve(s.ids[0]); await approve(s.ids[1]); }, false],
      ['baja declinada', [OFFERED, OTHER], async (s) => { await revise(s.ids[0]); await decline(s, s.ids[0]); await approve(s.ids[1]); }, false],
      ['baja retirada al aprobar', [OFFERED], async (s) => { await revise(s.ids[0]); await approve(s.ids[0]); }, false],
      ['neto en el piso 0', [10_000, OFFERED], async (s) => { await approve(s.ids[0]); await reject(s.ids[1]); }, false],
      ['en persona', [OFFERED, OTHER], async (s) => { await approve(s.ids[0]); await reject(s.ids[1]); }, true],
    ];
    it.each(verdicts)('S2 con veredicto en toda línea (%s): `pay-spei` sella el neto proyectado', async (_n, prices, judge, persona) => {
      const s = await sale(prices, 'verificacion', persona);
      await judge(s);
      const p = await projected(s.srId);
      expect(p.isFinal).toBe(true);
      await ok(pay(s.srId, p.netCents));
      expect((await rowOf(s.srId)).payoutNetCents).toBe(p.netCents);
    });
  });

  it('NV-1: sin cambio 32000; baja pendiente 22000 `estimated`; aceptada 22000 `current`, antes y después de aprobar', async () => {
    const s = await sale([OFFERED], 'ofertada');
    let v = await seen(s);
    expect([v.deposit, v.lines, v.offerNet]).toEqual([null, [null], 32_000]);

    await ok(post(`/buylist/requests/${s.srId}/offer-response`, cus, { decision: 'accept' }));
    const unchanged = [dep('estimated', OFFERED, 32_000), [OFFERED], 32_000];
    v = await seen(s);
    expect([v.deposit, v.lines, v.offerNet]).toEqual(unchanged);
    for (const [path, body] of [['confirm-shipment', {}], ['receive', undefined], ['verify', undefined]] as const) {
      await ok(post(`/admin/buylist/${s.srId}/${path}`, op, body));
      v = await seen(s);
      expect([path, v.deposit, v.lines, v.offerNet]).toEqual([path, ...unchanged]);
    }

    await revise(s.ids[0]);
    v = await seen(s);
    expect([v.deposit, v.lines, v.offerNet]).toEqual([dep('estimated', ACCEPTED, 22_000, true), [ACCEPTED], 32_000]);

    await accept(s, s.ids[0]);
    const lowered = [dep('current', ACCEPTED, 22_000), [ACCEPTED], 32_000];
    v = await seen(s);
    expect([v.deposit, v.lines, v.offerNet]).toEqual(lowered);

    await approve(s.ids[0]);
    v = await seen(s);
    expect([v.deposit, v.lines, v.offerNet]).toEqual(lowered);
  });

  it.each(['rechazada', 'abandonada', 'expirada'] as const)('NV-1: cerrada sin pago (%s) ⇒ `deposit` y líneas `null`', async (status) => {
    const s = await sale();
    expect((await seen(s)).deposit).not.toBeNull();
    // El cierre se siembra: importa la proyección, no por qué puerta se cerró.
    await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { status, closedAt: new Date() } });
    const v = await seen(s);
    expect([v.deposit, v.lines]).toEqual([null, [null]]);
  });

  it.each([
    ['con envío', false, 22_000, FEE],
    ['en persona', true, 40_000, 0],
  ] as const)(
    'NV-2 (%s): aceptar una baja, rechazar la otra, aprobar ⇒ `pay-spei` con `deposit.netCents` sella lo mismo',
    async (_n, persona, net, fee) => {
      const s = await sale([OFFERED, OTHER], 'verificacion', persona);
      await revise(s.ids[0]);
      await accept(s, s.ids[0]);
      await reject(s.ids[1]);
      await approve(s.ids[0]);
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual([dep('current', ACCEPTED, net, false, fee), [ACCEPTED, 0]]);
      await ok(pay(s.srId, v.deposit!.netCents));
      expect((await rowOf(s.srId)).payoutNetCents).toBe(v.deposit!.netCents);
      const paid = await seen(s);
      expect([paid.deposit, paid.lines]).toEqual([dep('paid', ACCEPTED, net, false, fee), [ACCEPTED, 0]]);
    },
  );

  const exits: [string, (s: Sale, itemId: string) => Promise<unknown>][] = [
    ['rechazada', (_s, id) => reject(id)],
    ['no llegada', (_s, id) => reject(id, 'not_received')],
    ['baja declinada', async (s, id) => { await revise(id, 20_000); await decline(s, id); }],
    ['baja vencida sellada', async (_s, id) => {
      await revise(id, 20_000);
      expect(await h.app.get(BuylistService).sweepExpiredRevisions(new Date(Date.now() + 8 * DAY))).toBeGreaterThan(0);
    }],
    ['baja vencida sin sellar', async (_s, id) => { await revise(id, 20_000); await ageRevision(id, 8); }],
  ];
  describe.each(exits)('NV-3 — %s', (_name, leave) => {
    it.each([
      [1, 32_000, [OFFERED, 0]],
      [0, 12_000, [0, OTHER]],
    ] as const)('NV-3: sale la línea %i ⇒ neto %i y la que sale suma 0', async (out, net, lines) => {
      const s = await sale([OFFERED, OTHER]);
      await leave(s, s.ids[out]);
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual([dep('estimated', net + FEE, net), lines]);
      expect(v.offerNet).toBe(OFFERED + OTHER - FEE);
    });
  });

  it('NV-3: vencida sin sellar ⇒ el vendedor la lee `expired`; `offer` intacto y nada escrito', async () => {
    const s = await sale([OFFERED, OTHER]);
    await revise(s.ids[0]);
    await ageRevision(s.ids[0], 8);
    const before = JSON.stringify(await rowOf(s.srId));
    const v = await seen(s);
    expect(v.revisions).toEqual(['expired', null]);
    const offerLine = v.body.offer!.lines.find((l) => l.id === s.ids[0]) as { revision: { state: string } };
    expect(offerLine.revision.state).toBe('pending');
    expect(JSON.stringify(await rowOf(s.srId))).toBe(before);
  });

  it('NV-3: a 6 días sigue pendiente y cuenta con el precio propuesto', async () => {
    const s = await sale([OFFERED, OTHER]);
    await revise(s.ids[0]);
    await ageRevision(s.ids[0], 6);
    const v = await seen(s);
    expect([v.deposit, v.lines, v.revisions]).toEqual([dep('estimated', 70_000, 52_000, true), [ACCEPTED, OTHER], ['pending', null]]);
  });

  /** `accepted` con un aprobado que no es lo aceptado: no se puede fabricar por la puerta. */
  async function stored(itemStatus: 'aprobada' | 'convertida_inventario', approvedPriceCents: number): Promise<Sale> {
    const s = await sale();
    await revise(s.ids[0]);
    await accept(s, s.ids[0]);
    await h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { itemStatus, approvedPriceCents } });
    await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { approvedTotalCents: approvedPriceCents } });
    return s;
  }

  it.each(['aprobada', 'convertida_inventario'] as const)('NV-4: fila mal (%s) a 50000 ⇒ 22000, sin escribir', async (itemStatus) => {
    const s = await stored(itemStatus, OFFERED);
    const before = JSON.stringify(await rowOf(s.srId));
    const v = await seen(s);
    expect([v.deposit, v.lines, v.offerNet]).toEqual([dep('current', ACCEPTED, 22_000), [ACCEPTED], 32_000]);
    expect(JSON.stringify(await rowOf(s.srId))).toBe(before);
  });

  it('NV-4: aceptado 40000 con 30000 guardado ⇒ 12000 (nunca se sube)', async () => {
    const s = await stored('aprobada', 30_000);
    const v = await seen(s);
    expect([v.deposit, v.lines]).toEqual([dep('current', 30_000, 12_000), [30_000]]);
  });

  describe('NV-5 — pagada: lo sellado, sin recalcular', () => {
    async function paid(): Promise<Sale> {
      const s = await sale([OFFERED, OTHER]);
      await approve(s.ids[0]);
      await approve(s.ids[1]);
      await ok(pay(s.srId, 62_000));
      return s;
    }
    const onlyNet = { state: 'paid', grossCents: null, shippingFeeCents: null, netCents: 62_000, pendingRevision: false };
    const line = (s: Sale, approvedPriceCents: number) =>
      h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { approvedPriceCents } });
    const total = (s: Sale, approvedTotalCents: number | null) =>
      h.prisma.sellRequest.update({ where: { id: s.srId }, data: { approvedTotalCents } });

    it('NV-5: coherente ⇒ bruto, envío, neto y líneas', async () => {
      const v = await seen(await paid());
      expect([v.deposit, v.lines]).toEqual([dep('paid', 80_000, 62_000), [OFFERED, OTHER]]);
    });

    it.each([
      ['cambian las líneas', async (s: Sale) => { await line(s, 99_000); }],
      ['cambia el total', async (s: Sale) => { await total(s, 99_000); }],
      ['cambian líneas y total a la par', async (s: Sale) => { await line(s, 99_000); await total(s, 129_000); }],
      ['no hay total', async (s: Sale) => { await total(s, null); }],
    ])('NV-5: %s después de pagar ⇒ el neto no se mueve; bruto, envío y líneas `null`', async (_n, touch) => {
      const s = await paid();
      await touch(s);
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual([onlyNet, [null, null]]);
    });

    it('NV-5: sin `payoutNetCents` ⇒ `deposit` y líneas `null`', async () => {
      const s = await paid();
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { payoutNetCents: null } });
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual([null, [null, null]]);
    });
  });

  it('NV-6: otro usuario `404`; lista, `offer` y admin sin las claves nuevas', async () => {
    const s = await sale([OFFERED, OTHER]);
    expect((await seen(s)).deposit).not.toBeNull();
    expect((await h.api('GET', `/buylist/requests/${s.srId}`, { token: other })).status).toBe(404);
    const keys = (v: unknown, out = new Set<string>()): Set<string> => {
      if (Array.isArray(v)) v.forEach((x) => keys(x, out));
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) keys(x, out.add(k));
      return out;
    };
    const mine = (await seen(s)).body;
    for (const [name, body] of [
      ['lista del vendedor', (await ok(h.api('GET', '/buylist/requests', { token: cus }))).body],
      ['detalle admin', (await ok(h.api('GET', `/admin/buylist/${s.srId}`, { token: adm }))).body],
      ['lista admin', (await ok(h.api('GET', '/admin/buylist?pageSize=100', { token: adm }))).body],
      ['offer', mine.offer],
    ] as const) {
      const found = keys(body);
      expect([name, found.size > 0, found.has('deposit'), found.has('depositCents')]).toEqual([name, true, false, false]);
    }
  });

  describe('Unión con §BAJA-ACEPTADA — la fila mal la corrige solo `publishedSellRequest`: vendedor = mesa = pago', () => {
    interface Published {
      approvedTotalCents: number | null;
    }
    const spoil = async (s: Sale, itemStatus: 'aprobada' | 'convertida_inventario', total: number) => {
      await h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { itemStatus, approvedPriceCents: OFFERED } });
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { approvedTotalCents: total } });
    };
    /** Primera carta con baja aceptada y fila mal a 50000 (el servidor viejo la dejó así). */
    async function bad(prices = [OFFERED], itemStatus: 'aprobada' | 'convertida_inventario' = 'aprobada'): Promise<Sale> {
      const s = await sale(prices);
      await revise(s.ids[0]);
      await accept(s, s.ids[0]);
      await spoil(s, itemStatus, OFFERED);
      return s;
    }
    const adminNet = async (srId: string) =>
      ((await ok(h.api('GET', `/admin/buylist/${srId}`, { token: adm }))).body as { payout: { netCents: number } }).payout.netCents;
    /** El detalle del vendedor, comprobando que leer no escribe. */
    async function readOnly(s: Sale) {
      const before = JSON.stringify(await rowOf(s.srId));
      const v = await seen(s);
      expect(JSON.stringify(await rowOf(s.srId))).toBe(before);
      return { ...v, total: (v.body as unknown as Published).approvedTotalCents };
    }
    const sum = (cents: (number | null | undefined)[]) => cents.reduce<number>((a, c) => a + (c ?? 0), 0);
    async function paysWhatIsRead(s: Sale, net: number) {
      await ok(pay(s.srId, net));
      expect((await rowOf(s.srId)).payoutNetCents).toBe(net);
    }
    /** No pagada: depósito = `payout` de la mesa = lo que sella `pay-spei`; las líneas suman el total publicado. */
    async function expectSame(s: Sale, gross: number, lines: number[]) {
      const v = await readOnly(s);
      expect([v.deposit, v.lines, v.total]).toEqual([dep('current', gross, Math.max(0, gross - FEE)), lines, gross]);
      expect(sum(v.lines)).toBe(v.total);
      expect(await adminNet(s.srId)).toBe(v.deposit!.netCents);
      await paysWhatIsRead(s, v.deposit!.netCents);
    }

    it.each(['aprobada', 'convertida_inventario'] as const)('fila mal viva (%s): 22000 en las tres partes', async (itemStatus) => {
      await expectSame(await bad([OFFERED], itemStatus), ACCEPTED, [ACCEPTED]);
    });

    it('ya corregida (guardado = aceptado): 22000 en las tres partes', async () => {
      const s = await sale();
      await revise(s.ids[0]);
      await accept(s, s.ids[0]);
      await approve(s.ids[0]);
      await expectSame(s, ACCEPTED, [ACCEPTED]);
    });

    it('guardado 30000, por debajo de lo aceptado: no se sube', async () => {
      const s = await sale();
      await revise(s.ids[0]);
      await accept(s, s.ids[0]);
      await h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { itemStatus: 'aprobada', approvedPriceCents: 30_000 } });
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { approvedTotalCents: 30_000 } });
      await expectSame(s, 30_000, [30_000]);
    });

    it('fila mal junto a una carta rechazada', async () => {
      const s = await sale([OFFERED, OTHER]);
      await revise(s.ids[0]);
      await accept(s, s.ids[0]);
      await reject(s.ids[1]);
      await spoil(s, 'aprobada', OFFERED);
      await expectSame(s, ACCEPTED, [ACCEPTED, 0]);
    });

    it('fila mal junto a una baja vencida sin barrer: la vencida no cuenta; sellada, mesa y pago dan lo leído', async () => {
      const s = await bad([OFFERED, OTHER]);
      await revise(s.ids[1], 20_000);
      await ageRevision(s.ids[1], 8);
      const v = await readOnly(s);
      expect([v.deposit, v.lines, v.total]).toEqual([dep('current', ACCEPTED, 22_000), [ACCEPTED, 0], ACCEPTED]);
      expect(sum(v.lines)).toBe(v.total);
      // Antes del barrido la mesa aún cuenta la propuesta (deuda NV-Q1) y `pay-spei` no paga; se compara tras sellarla.
      expect((await pay(s.srId, v.deposit!.netCents)).status).toBe(409);
      expect(await h.app.get(BuylistService).sweepExpiredRevisions(new Date())).toBeGreaterThan(0);
      await expectSame(s, ACCEPTED, [ACCEPTED, 0]);
    });

    it('pagada: publica lo SELLADO, no recalcula a lo aceptado', async () => {
      const s = await bad();
      // La pagó el servidor viejo: selló 50000 − envío.
      await h.prisma.sellRequest.update({
        where: { id: s.srId },
        data: { status: 'pagada', paidAt: new Date(), closedAt: new Date(), payoutNetCents: OFFERED - FEE },
      });
      const v = await readOnly(s);
      expect([v.deposit, v.lines, v.total]).toEqual([dep('paid', OFFERED, OFFERED - FEE), [OFFERED], OFFERED]);
      expect(await adminNet(s.srId)).toBe(OFFERED - FEE);
    });

    it.each(['rechazada', 'expirada', 'abandonada'] as const)('fila mal cerrada (%s): `deposit: null`', async (status) => {
      const s = await bad();
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { status, closedAt: new Date() } });
      const v = await readOnly(s);
      expect([v.deposit, v.lines]).toEqual([null, [null]]);
    });
  });

  it('NV-8: con el neto en el piso, bruto 10000 − envío 18000 ⇒ 0', async () => {
    const s = await sale([10_000, OFFERED]);
    await reject(s.ids[1]);
    const v = await seen(s);
    expect([v.deposit, v.lines]).toEqual([dep('estimated', 10_000, 0), [10_000, 0]]);
  });

  describe('Unión con §NO-LLEGO-APROBADA — NV-9 / NV-10: mesa = `deposit` = sellado (50000 + 30000, envío 18000)', () => {
    /** `not_received` por la puerta: la decisión de la línea o `reject-items`. */
    const notReceived = (itemId: string) => reject(itemId, 'not_received');
    const notReceivedItems = (s: Sale, itemId: string) =>
      ok(post(`/admin/buylist/${s.srId}/reject-items`, op, { itemIds: [itemId], reasonCode: 'not_received' }));
    const received: [string, Record<string, unknown>][] = [
      ['sin `received`', {}],
      ['con `received` igual a lo declarado', { receivedLanguage: 'en' }],
    ];

    /** Las TRES cifras sin pagar; leer no escribe, y `pay-spei` acepta la leída a la primera. */
    async function threeFigures(s: Sale, gross: number, lines: number[]) {
      const net = gross - FEE;
      const before = JSON.stringify(await rowOf(s.srId));
      const mesa = (await ok(h.api('GET', `/admin/buylist/${s.srId}`, { token: adm }))).body as { payout: { netCents: number } };
      const v = await seen(s);
      expect(JSON.stringify(await rowOf(s.srId))).toBe(before);
      expect([mesa.payout.netCents, v.deposit, v.lines]).toEqual([net, dep('current', gross, net), lines]);
      await ok(pay(s.srId, v.deposit!.netCents));
      expect((await rowOf(s.srId)).payoutNetCents).toBe(net);
    }

    /** NV-10: 50000 con rebaja aceptada en 40000 → «No llegó» → aprobar. */
    async function acceptedThenNotReceived(): Promise<Sale> {
      const s = await sale([OFFERED, OTHER]);
      await revise(s.ids[0]);
      await accept(s, s.ids[0]);
      await approve(s.ids[1]);
      await notReceived(s.ids[0]);
      await approve(s.ids[0]);
      expect((await rowOf(s.srId)).items.find((i) => i.id === s.ids[0])!.approvedPriceCents).toBe(ACCEPTED);
      return s;
    }

    it('NV-10: baja aceptada → «No llegó» → aprobar ⇒ 52000 en las tres; la línea suma 40000', async () => {
      await threeFigures(await acceptedThenNotReceived(), 70_000, [ACCEPTED, OTHER]);
    });

    it.each(received)('NV-9: «No llegó» → aprobar (%s) ⇒ 62000 en las tres', async (_n, extra) => {
      const s = await sale([OFFERED, OTHER]);
      await approve(s.ids[1]);
      await notReceived(s.ids[0]);
      await decide(s.ids[0], { decision: 'approve', ...extra });
      await threeFigures(s, 80_000, [OFFERED, OTHER]);
    });

    it.each(received)('NV-9: aprobar → `reject-items` → aprobar (%s) ⇒ 62000 en las tres', async (_n, extra) => {
      const s = await sale([OFFERED, OTHER]);
      await approve(s.ids[1]);
      await approve(s.ids[0]);
      await notReceivedItems(s, s.ids[0]);
      await decide(s.ids[0], { decision: 'approve', ...extra });
      await threeFigures(s, 80_000, [OFFERED, OTHER]);
    });

    it('NV-9: fila vieja (`aprobada` con `not_received` sin limpiar, sembrada) ⇒ 62000 en las tres y leer no escribe', async () => {
      const s = await sale([OFFERED, OTHER]);
      await approve(s.ids[0]);
      await approve(s.ids[1]);
      await h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { rejectionCode: 'not_received' } });
      await threeFigures(s, 80_000, [OFFERED, OTHER]);
    });

    it.each([
      ['la de 50000', 0, 30_000, [0, OTHER]],
      ['la de 30000', 1, 50_000, [OFFERED, 0]],
    ])('NV-11: fila vieja `aprobada` y ya devuelta (%s, sembrada): no suma en `deposit`', async (_n, returned, gross, lines) => {
      const s = await sale([OFFERED, OTHER]);
      await approve(s.ids[0]);
      await approve(s.ids[1]);
      await h.prisma.sellRequestItem.update({ where: { id: s.ids[returned] }, data: { pickupDoneAt: new Date() } });
      const expected = [dep('current', gross, gross - FEE), lines];

      const before = JSON.stringify(await rowOf(s.srId));
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual(expected);
      expect(JSON.stringify(await rowOf(s.srId))).toBe(before);

      const blocked = await pay(s.srId, v.deposit!.netCents);
      expect([blocked.status, (blocked.body as { error?: { code?: string } }).error?.code]).toEqual([409, 'PICKUP_ALREADY_DONE']);
      expect(JSON.stringify(await rowOf(s.srId))).toBe(before);

      // «Quitar de la cuenta», por la puerta: `deposit` no se mueve y `pay-spei` sella esa misma cifra.
      await reject(s.ids[returned]);
      const after = await seen(s);
      expect([after.deposit, after.lines]).toEqual(expected);
      await ok(pay(s.srId, after.deposit!.netCents));
      expect((await rowOf(s.srId)).payoutNetCents).toBe(gross - FEE);
    });

    it('NV-11 pagada: la marca sembrada DESPUÉS de pagar no toca lo sellado (80000 / 18000 / 62000; la línea, 50000)', async () => {
      const s = await sale([OFFERED, OTHER]);
      await approve(s.ids[0]);
      await approve(s.ids[1]);
      await ok(pay(s.srId, 62_000));
      await h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { pickupDoneAt: new Date() } });
      const before = JSON.stringify(await rowOf(s.srId));
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual([dep('paid', 80_000, 62_000), [OFFERED, OTHER]]);
      expect(JSON.stringify(await rowOf(s.srId))).toBe(before);
    });

    it('NV-10 pagada: `paid` 52000 (bruto 70000, envío 18000); si las líneas dejan de cuadrar, el neto no se mueve', async () => {
      const s = await acceptedThenNotReceived();
      await ok(pay(s.srId, 52_000));
      const v = await seen(s);
      expect([v.deposit, v.lines]).toEqual([dep('paid', 70_000, 52_000), [ACCEPTED, OTHER]]);
      // Sembrado: tras pagar, la línea vuelve a decir lo ofertado; recalcular daría 62000.
      await h.prisma.sellRequestItem.update({ where: { id: s.ids[0] }, data: { approvedPriceCents: OFFERED } });
      await h.prisma.sellRequest.update({ where: { id: s.srId }, data: { approvedTotalCents: 80_000 } });
      const after = await seen(s);
      expect([after.deposit, after.lines]).toEqual([
        { state: 'paid', grossCents: null, shippingFeeCents: null, netCents: 52_000, pendingRevision: false },
        [null, null],
      ]);
    });
  });
});
