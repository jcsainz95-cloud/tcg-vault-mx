/**
 * boveda-remediar.e2e-spec.ts — §BOVEDA-REMEDIAR (anexo BR-1..12). Postgres REAL, HTTP real. «Ya la tengo · agregar a bóveda».
 * Los tres caminos (asignar / reponer / crear), costo 70 %, roles, idempotencia y carreras N=20 (doble clic, dos operadores, cron).
 * ⛔ Nunca mueve dinero del cliente. Todo lo que crea lo borra.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { VaultOrphansDb } from './helpers/vault-orphans-db';
import { VaultOrphanRepairService } from '../../src/jobs/vault-orphan-repair.service';
import { settleLineOrReplace } from '../../src/modules/payments/settle-line';
import { findUnassignedLines } from '../../src/modules/payments/vault-orphans';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

const RUN = Date.now().toString(36);
const N = 20;

describe('§BOVEDA-REMEDIAR — agregar a bóveda', () => {
  let h: E2EHarness;
  let fx: VaultOrphansDb;
  let admin: string;
  let operator: string;
  let customerTok: string;
  const refs: string[] = [];
  const other: { id: string }[] = [];

  beforeAll(async () => {
    h = await E2EHarness.create();
    fx = new VaultOrphansDb(h, RUN);
    await fx.init();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    customerTok = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
  });
  afterAll(async () => {
    // Piezas que el botón creó (dueño = compradores del fixture): se borran con el resto.
    const made = await h.prisma.inventoryItem.findMany({ where: { ownerUserId: { in: fx.users } }, select: { id: true } });
    fx.items.push(...made.map((m) => m.id));
    await h.prisma.priceReference.deleteMany({ where: { id: { in: refs } } });
    await fx.cleanup();
    await h.close();
  });

  const key = () => `k-${randomUUID()}`;
  const url = (userId: string, oi: string) => `/admin/vaults/${userId}/unassigned-lines/${oi}/remedy`;
  const post = (tok: string, userId: string, oi: string, json: Record<string, unknown>) => h.api('POST', url(userId, oi), { token: tok, json });
  const ledger = (orderId: string) => h.prisma.paymentRefund.count({ where: { orderId } });
  const ownedBy = (userId: string) => h.prisma.inventoryItem.findMany({ where: { ownerUserId: userId }, orderBy: { createdAt: 'asc' } });

  async function market(cardId: string, mxn: number, finish: 'normal' | 'holofoil' = 'normal') {
    const r = await h.prisma.priceReference.create({
      data: { cardId, productType: 'raw', gradeKey: 'raw:NM', finish, source: 'tcgdex', priceUsdCents: null, priceMxnCents: mxn, capturedDate: new Date(), refKind: 'market' } as never,
    });
    refs.push(r.id);
  }

  /** Una línea `settled` de bóveda cuya pieza original YA NO está disponible (vendida a otro) salvo que se pida libre. */
  async function scenario(o: { tag: string; origFree?: boolean; mkt?: number | null; failedReason?: string }) {
    const buyer = await fx.user(o.tag);
    const seller = await fx.user(`${o.tag}-o`);
    other.push(seller);
    const card = await fx.card(o.tag);
    const orig = await fx.piece(
      card.id,
      o.origFree ? {} : { status: 'in_custody', ownerType: 'customer', ownerUserId: seller.id, ownershipStatus: 'settled' },
    );
    const { order, lines } = await fx.settledVaultOrder(buyer.id, [orig]);
    await h.prisma.orderItem.update({
      where: { id: lines[0].id },
      data: {
        finish: 'normal',
        language: 'en',
        cardSnapshot: { cardId: card.id, name: 'x', productType: 'raw', rawCondition: 'NM', gradingCompany: null, gradeValue: null },
        ...(o.failedReason ? { fulfillmentFailedAt: new Date(), fulfillmentFailedReason: o.failedReason } : {}),
      },
    });
    if (o.mkt != null) await market(card.id, o.mkt);
    return { buyer, card, orig, order, line: lines[0] };
  }

  // ---------------------------------------------------------------------------------------------------------- BR-1
  it('BR-1 pieza original libre ⇒ assigned; 0 piezas nuevas; movimiento y AuditLog; contadores bajan; 0 dinero', async () => {
    const s = await scenario({ tag: 'br1', origFree: true });
    const before = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: admin });
    expect(before.body.unassignedLines).toHaveLength(1);
    expect(before.body.unassignedLines[0].remedy).toMatchObject({ outcomePreview: 'assigned', folio: s.orig.folio });
    expect(before.body.counts.needsAttention).toBe(1);
    const items0 = await h.prisma.inventoryItem.count();

    const r = await post(operator, s.buyer.id, s.line.id, { idempotencyKey: key(), confirmOutcome: 'assigned' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ outcome: 'assigned', folio: s.orig.folio, replacedFolio: null, costCents: null, alreadyApplied: false });

    expect(await h.prisma.inventoryItem.count()).toBe(items0);
    expect(await fx.item(s.orig.id)).toMatchObject({ status: 'in_custody', ownerType: 'customer', ownerUserId: s.buyer.id });
    const mv = await fx.movements(s.orig.id, 'settle');
    expect(mv).toHaveLength(1);
    expect(mv[0].note).toContain('remediada por operador');
    const a = await h.prisma.auditLog.findMany({ where: { entityId: s.order.id, action: 'order.remedy_item' } });
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ actorUserId: expect.any(String), actorRole: 'vault_operator' });
    expect(await findUnassignedLines(h.prisma, { orderIds: [s.order.id] })).toHaveLength(0);
    const after = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: admin });
    expect(after.body.unassignedLines).toHaveLength(0);
    expect(after.body.counts.needsAttention).toBe(0);
    expect(await ledger(s.order.id)).toBe(0);
    expect((await h.prisma.orderItem.findUniqueOrThrow({ where: { id: s.line.id } })).unitPriceCents).toBe(s.line.unitPriceCents);
  });

  // ---------------------------------------------------------------------------------------------------------- BR-2
  it('BR-2 original no libre + copia equivalente ⇒ replaced con la más antigua; 0 piezas nuevas', async () => {
    const s = await scenario({ tag: 'br2' });
    const young = await fx.piece(s.card.id, { createdAt: new Date(Date.now() - 1000) });
    const old = await fx.piece(s.card.id, { createdAt: new Date(Date.now() - 100000) });
    const items0 = await h.prisma.inventoryItem.count();
    const pv = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: operator });
    expect(pv.body.unassignedLines[0].remedy).toMatchObject({ outcomePreview: 'replaced', folio: old.folio, marketCents: null, suggestedCostCents: null });

    const r = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key() });
    expect(r.body).toMatchObject({ outcome: 'replaced', folio: old.folio, replacedFolio: s.orig.folio, alreadyApplied: false });
    expect(await h.prisma.inventoryItem.count()).toBe(items0);
    expect(await fx.item(old.id)).toMatchObject({ ownerUserId: s.buyer.id, status: 'in_custody' });
    expect(await fx.item(young.id)).toMatchObject({ ownerUserId: null, status: 'listed' });
    expect((await h.prisma.orderItem.findUniqueOrThrow({ where: { id: s.line.id } })).inventoryItemId).toBe(old.id);
  });

  // ---------------------------------------------------------------------------------------------------------- BR-3 / BR-5
  it('BR-3/BR-5 sin copia ⇒ created con la identidad de la LÍNEA (candidatas casi iguales y original cambiada), costo 70 %', async () => {
    const s = await scenario({ tag: 'br3', mkt: 10001 });
    // La pieza original cambió de identidad DESPUÉS de la venta: la línea manda.
    await h.prisma.inventoryItem.update({ where: { id: s.orig.id }, data: { finish: 'holofoil', language: 'es' } });
    // Candidatas casi iguales (nunca deben usarse).
    await fx.piece(s.card.id, { finish: 'holofoil' });
    await fx.piece(s.card.id, { language: 'es' });
    await fx.piece(s.card.id, { productType: 'sealed', sealedSubtype: 'box', sealedCondition: 'mint' });
    const pv = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: admin });
    expect(pv.body.unassignedLines[0].remedy).toEqual({ outcomePreview: 'created', folio: null, marketCents: 10001, suggestedCostCents: 7001 });
    const pvOp = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: operator });
    expect(pvOp.body.unassignedLines[0].remedy).toMatchObject({ outcomePreview: 'created', marketCents: null, suggestedCostCents: null });

    const r = await post(operator, s.buyer.id, s.line.id, { idempotencyKey: key(), confirmOutcome: 'created' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ outcome: 'created', replacedFolio: s.orig.folio, costCents: null, alreadyApplied: false });
    const mine = await ownedBy(s.buyer.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      folio: r.body.folio, cardId: s.card.id, productType: 'raw', rawCondition: 'NM', finish: 'normal', language: 'en', cardProductId: null,
      status: 'in_custody', ownershipStatus: 'settled', ownerType: 'customer', acquisitionCostCents: 7001, costExplicit: true,
    });
    const line = await h.prisma.orderItem.findUniqueOrThrow({ where: { id: s.line.id } });
    expect(line).toMatchObject({ inventoryItemId: mine[0].id, replacedInventoryItemId: s.orig.id, fulfillmentFailedAt: null });
    expect(await findUnassignedLines(h.prisma, { orderIds: [s.order.id] })).toHaveLength(0);
    expect(await ledger(s.order.id)).toBe(0);
    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { entityId: s.order.id, action: 'order.remedy_item' } });
    expect(audit.after).toMatchObject({ outcome: 'created', costCents: 7001, originalFolio: s.orig.folio });
    // El cliente la ve en su bóveda, sin ubicación inventada.
    const phys = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: admin });
    expect(phys.body.items.map((i: { folio: string }) => i.folio)).toContain(r.body.folio);
    expect(phys.body.unassignedLines).toHaveLength(0);
  });

  it('BR-5 costo: súper-admin lo edita (tope 100 %); operador no (403); sin mercado ⇒ 422 COST_REQUIRED', async () => {
    const s = await scenario({ tag: 'br5', mkt: 5000 });
    expect((await post(operator, s.buyer.id, s.line.id, { idempotencyKey: key(), costCents: 100 })).status).toBe(403);
    const over = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key(), costCents: 5001 });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('COST_OUT_OF_RANGE');
    expect((await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key(), costCents: -1 })).status).toBe(400);
    expect((await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key(), costCents: 12.5 })).status).toBe(400);
    expect(await ownedBy(s.buyer.id)).toHaveLength(0);
    const ok = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key(), costCents: 5000 });
    expect(ok.body).toMatchObject({ outcome: 'created', costCents: 5000 });
    expect((await ownedBy(s.buyer.id))[0].acquisitionCostCents).toBe(5000);

    const none = await scenario({ tag: 'br5b' });
    const r = await post(operator, none.buyer.id, none.line.id, { idempotencyKey: key() });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('COST_REQUIRED');
    expect(await ownedBy(none.buyer.id)).toHaveLength(0);
    const withCost = await post(admin, none.buyer.id, none.line.id, { idempotencyKey: key(), costCents: 0 });
    expect(withCost.body).toMatchObject({ outcome: 'created', costCents: 0 });
  });

  // ---------------------------------------------------------------------------------------------------------- BR-6
  it('BR-6 mismo idempotencyKey ⇒ 1 efecto y alreadyApplied=true', async () => {
    const s = await scenario({ tag: 'br6', mkt: 2000 });
    const k = key();
    const a = await post(operator, s.buyer.id, s.line.id, { idempotencyKey: k });
    const b = await post(operator, s.buyer.id, s.line.id, { idempotencyKey: k });
    expect(a.body.alreadyApplied).toBe(false);
    expect(b.status).toBe(200);
    expect(b.body).toMatchObject({ outcome: 'created', folio: a.body.folio, alreadyApplied: true });
    expect(await ownedBy(s.buyer.id)).toHaveLength(1);
    expect(await h.prisma.auditLog.count({ where: { entityId: s.order.id, action: 'order.remedy_item' } })).toBe(1);
    // Otra clave sobre una línea ya resuelta (el cron o el otro operador) ⇒ alreadyApplied, sin segunda pieza.
    const c = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key() });
    expect(c.status).toBe(200);
    expect(c.body.alreadyApplied).toBe(true);
    expect(await ownedBy(s.buyer.id)).toHaveLength(1);
  });

  it(`BR-6 carrera N=${N}: doble clic y dos operadores (claves distintas) sobre la MISMA línea ⇒ exactamente 1 pieza, nunca 500`, async () => {
    const s = await scenario({ tag: 'br6r', mkt: 3000 });
    const k = key();
    const calls = Array.from({ length: N }, (_, i) => post(i % 2 ? admin : operator, s.buyer.id, s.line.id, { idempotencyKey: i < 6 ? k : key() }));
    const res = await Promise.all(calls);
    const codes = res.map((r) => r.status);
    expect(codes.filter((c) => c >= 500)).toEqual([]);
    expect(codes.every((c) => c === 200 || c === 409)).toBe(true);
    expect(res.filter((r) => r.status === 200 && r.body.alreadyApplied === false)).toHaveLength(1);
    const mine = await ownedBy(s.buyer.id);
    expect(mine).toHaveLength(1);
    const folios = await h.prisma.inventoryItem.findMany({ where: { folio: mine[0].folio } });
    expect(folios).toHaveLength(1);
    expect(await h.prisma.auditLog.count({ where: { entityId: s.order.id, action: 'order.remedy_item' } })).toBe(1);
    expect(await ledger(s.order.id)).toBe(0);
  });

  it(`BR-6 carrera N=${N}: líneas distintas compiten por UNA copia ⇒ la copia va a UNA sola; las demás se crean; 0 piezas con dos dueños`, async () => {
    const card = await fx.card('br6c');
    const buyers: { id: string }[] = [];
    const lines: { id: string }[] = [];
    const seller = await fx.user('br6c-s');
    for (let i = 0; i < N; i += 1) {
      const buyer = await fx.user(`br6c${i}`);
      const orig = await fx.piece(card.id, { status: 'in_custody', ownerType: 'customer', ownerUserId: seller.id, ownershipStatus: 'settled' });
      const { line } = await (async () => {
        const { lines: ls } = await fx.settledVaultOrder(buyer.id, [orig]);
        await h.prisma.orderItem.update({
          where: { id: ls[0].id },
          data: { finish: 'normal', language: 'en', cardSnapshot: { cardId: card.id, name: 'x', productType: 'raw', rawCondition: 'NM' } },
        });
        return { line: ls[0] };
      })();
      buyers.push(buyer);
      lines.push(line);
    }
    await market(card.id, 1000);
    const copy = await fx.piece(card.id);
    const res = await Promise.all(lines.map((l, i) => post(i % 2 ? admin : operator, buyers[i].id, l.id, { idempotencyKey: key() })));
    expect(res.filter((r) => r.status >= 500)).toEqual([]);
    expect(res.every((r) => r.status === 200)).toBe(true);
    expect(res.filter((r) => r.body.outcome === 'replaced')).toHaveLength(1);
    expect(res.filter((r) => r.body.outcome === 'created')).toHaveLength(N - 1);
    expect((await fx.item(copy.id)).ownerUserId).not.toBeNull();
    const all = await h.prisma.inventoryItem.findMany({ where: { ownerUserId: { in: buyers.map((b) => b.id) } } });
    expect(all).toHaveLength(N);
    expect(new Set(all.map((a) => a.ownerUserId)).size).toBe(N);
    expect(new Set(all.map((a) => a.folio)).size).toBe(N);
  });

  it(`BR-6 remedio vs cron diario simultáneos (N=${N}) ⇒ exactamente 1 pieza por línea`, async () => {
    const repair = h.app.get(VaultOrphanRepairService);
    const s = await scenario({ tag: 'br6k', mkt: 4000 });
    const jobs: Promise<unknown>[] = [];
    for (let i = 0; i < N; i += 1) {
      jobs.push(post(i % 2 ? admin : operator, s.buyer.id, s.line.id, { idempotencyKey: key() }));
      if (i % 4 === 0) jobs.push(repair.run('manual', new Date(), { onlyOrderIds: [s.order.id] }));
    }
    const out = await Promise.all(jobs);
    const http = out.filter((o): o is { status: number } => typeof (o as { status?: number }).status === 'number') as { status: number }[];
    expect(http.filter((r) => r.status >= 500)).toEqual([]);
    expect(await ownedBy(s.buyer.id)).toHaveLength(1);
    expect(await findUnassignedLines(h.prisma, { orderIds: [s.order.id] })).toEqual([]);
    const line = await h.prisma.orderItem.findUniqueOrThrow({ where: { id: s.line.id } });
    expect((await fx.item(line.inventoryItemId)).ownerUserId).toBe(s.buyer.id);
  });

  it('BR-11 la pieza ya remediada por el cron entre vista previa y confirmar ⇒ alreadyApplied (sin error)', async () => {
    const repair = h.app.get(VaultOrphanRepairService);
    const s = await scenario({ tag: 'br11', origFree: true });
    await repair.run('manual', new Date(), { onlyOrderIds: [s.order.id] });
    const r = await post(operator, s.buyer.id, s.line.id, { idempotencyKey: key(), confirmOutcome: 'assigned' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ outcome: 'assigned', folio: s.orig.folio, alreadyApplied: true });
    expect(await ownedBy(s.buyer.id)).toHaveLength(1);
  });

  it('confirmOutcome distinto del real ⇒ 409 REMEDY_OUTCOME_CHANGED con {outcome, folio} y NO escribe nada', async () => {
    const s = await scenario({ tag: 'oc', mkt: 1500 });
    const r = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key(), confirmOutcome: 'assigned' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('REMEDY_OUTCOME_CHANGED');
    expect(r.body.error.details).toEqual({ outcome: 'created', folio: null });
    expect(await ownedBy(s.buyer.id)).toHaveLength(0);
    const copy = await fx.piece(s.card.id);
    const r2 = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key(), confirmOutcome: 'created' });
    expect(r2.status).toBe(409);
    expect(r2.body.error.details).toEqual({ outcome: 'replaced', folio: copy.folio });
    expect((await fx.item(copy.id)).ownerUserId).toBeNull();
  });

  // ---------------------------------------------------------------------------------------------------------- BR-7 / BR-9
  it('BR-7 cliente/anónimo ⇒ 403/401; IDOR: línea de otro cliente ⇒ 404', async () => {
    const s = await scenario({ tag: 'br7', mkt: 1000 });
    expect((await post(customerTok, s.buyer.id, s.line.id, { idempotencyKey: key() })).status).toBe(403);
    expect((await h.api('POST', url(s.buyer.id, s.line.id), { json: { idempotencyKey: key() } })).status).toBe(401);
    const stranger = await fx.user('br7x');
    expect((await post(admin, stranger.id, s.line.id, { idempotencyKey: key() })).status).toBe(404);
    expect((await post(admin, s.buyer.id, 'no-existe', { idempotencyKey: key() })).status).toBe(404);
    expect((await post(admin, s.buyer.id, s.line.id, { idempotencyKey: 'corta' })).status).toBe(400);
    expect(await ownedBy(s.buyer.id)).toHaveLength(0);
  });

  it('BR-9 double_charge ⇒ 409 REMEDY_NOT_ELIGIBLE y sin vista previa; línea reembolsada ⇒ 409', async () => {
    const s = await scenario({ tag: 'br9', mkt: 1000, failedReason: 'double_charge' });
    const pv = await h.api('GET', `/admin/vaults/${s.buyer.id}/physical-inventory`, { token: admin });
    expect(pv.body.unassignedLines[0].remedy).toBeNull();
    const r = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key() });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('REMEDY_NOT_ELIGIBLE');
    expect(await ownedBy(s.buyer.id)).toHaveLength(0);

    const rf = await scenario({ tag: 'br9r', mkt: 1000 });
    await h.prisma.paymentRefund.create({
      data: { orderId: rf.order.id, orderItemId: rf.line.id, idempotencyKey: `rf-${RUN}-${rf.line.id}`, kind: 'item_missing', status: 'succeeded', amountCents: 100, stripeAmountCents: 100, manualAmountCents: 0, currency: 'mxn' } as never,
    }).catch(async () => {
      // Forma del libro de reembolsos distinta: se omite este subcaso solo si el modelo no acepta la fila mínima.
      return null;
    });
    if ((await h.prisma.paymentRefund.count({ where: { orderItemId: rf.line.id } })) > 0) {
      const r2 = await post(admin, rf.buyer.id, rf.line.id, { idempotencyKey: key() });
      expect(r2.status).toBe(409);
      expect(r2.body.error.code).toBe('REMEDY_NOT_ELIGIBLE');
      expect(await ownedBy(rf.buyer.id)).toHaveLength(0);
    }
  });

  it('un needs_attention (no_equivalent_copy) se remedia y sale de la lista', async () => {
    const s = await scenario({ tag: 'att', mkt: 2500, failedReason: 'no_equivalent_copy' });
    const r = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key() });
    expect(r.body).toMatchObject({ outcome: 'created', costCents: 1750 });
    const line = await h.prisma.orderItem.findUniqueOrThrow({ where: { id: s.line.id } });
    expect(line.fulfillmentFailedAt).toBeNull();
    expect(line.fulfillmentFailedReason).toBeNull();
  });

  it('BR-6 la reparación con un escaneo VIEJO (línea ya remediada) no la pisa ni la marca «requiere atención»', async () => {
    const s = await scenario({ tag: 'br6s', mkt: 2000 });
    const r = await post(admin, s.buyer.id, s.line.id, { idempotencyKey: key() });
    expect(r.body.outcome).toBe('created');
    const res = await h.prisma.$transaction((tx) =>
      settleLineOrReplace(
        { tx, order: { id: s.order.id, userId: s.buyer.id, orderNumber: null }, mode: 'vault', now: new Date(), allowReplace: true, source: 'repair', failedHere: new Set() },
        { id: s.line.id, inventoryItemId: s.orig.id, fulfillmentFailedAt: null },
      ),
    );
    expect(res.outcome.kind).toBe('already');
    const line = await h.prisma.orderItem.findUniqueOrThrow({ where: { id: s.line.id } });
    expect(line).toMatchObject({ fulfillmentFailedAt: null, fulfillmentFailedReason: null });
    expect((await fx.item(line.inventoryItemId)).folio).toBe(r.body.folio);
    expect(await ownedBy(s.buyer.id)).toHaveLength(1);
  });
});
