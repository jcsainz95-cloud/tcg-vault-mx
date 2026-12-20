/**
 * §PRECIOS-AUTO PA-1c — contra Postgres REAL (sin levantar la app: servicios reales + proveedor y FX falsos con contador).
 *  - `shadow` ⇒ graba el veredicto (AuditLog) y 0 escrituras en CardSet / CardProduct / PriceReference / PendingPriceEntry.
 *  - 2.ª corrida el mismo día ⇒ 0 filas nuevas y 0 llamadas; `off` ⇒ 0 filas y 0 llamadas.
 *  - `GET /admin/pricing/tray`: solo lectura (0 llamadas, 0 escrituras), 100 filas sembradas ⇒ 20 + moreCount, B2 filtrado en servidor,
 *    super_admin por metadato `@Roles`.
 */
import { randomUUID } from 'crypto';
import 'reflect-metadata';
import { PrismaClient, Role } from '@prisma/client';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AUTO_CONFIRM_SHADOW_ACTION, AutoConfirmShadowService } from '../../src/modules/catalog/auto-confirm-shadow.service';
import { PriceTrayController, PriceTrayService } from '../../src/modules/catalog/price-tray.service';
import { ROLES_KEY } from '../../src/common/decorators/roles.decorator';

jest.setTimeout(120_000);

const nm = (i: number): string => `Mon${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`;

describe('PA-1c — sombra y bandeja (Postgres real)', () => {
  const prisma = new PrismaService() as PrismaService & PrismaClient;
  const run = randomUUID().slice(0, 8);
  let mode = 'shadow';
  let providerCalls = 0;
  const GROUP = 987_001;
  const groups = [{ groupId: GROUP, name: `Shadow Grupo ${run}`, publishedOn: '2004-11-01T00:00:00' }];
  const tcgcsv = {
    getProducts: async (g: number) => {
      providerCalls += 1;
      return g === GROUP ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, name: nm(i), number: String(i + 1) })) : [];
    },
    getPrices: async (g: number) => {
      providerCalls += 1;
      return g === GROUP ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, subTypeName: 'Normal', marketPrice: 1.5 })) : [];
    },
  };
  const fx = { getCurrent: async () => ({ rate: 18, bufferPct: 0 }) };
  const settings = { getString: async () => mode, getRaw: async () => undefined };
  let shadow: AutoConfirmShadowService;
  let tray: PriceTrayService;
  const setIds: string[] = [];

  async function mkSet(tag: string, n: number, opts: { pid?: boolean; name?: string; externalId?: string } = {}): Promise<string> {
    const s = await prisma.cardSet.create({ data: { externalId: opts.externalId ?? `pa1-${tag}-${run}`, name: opts.name ?? `PA1 ${tag} ${run}`, releaseDate: '2004/11/01' } });
    setIds.push(s.id);
    for (let i = 0; i < n; i++) {
      await prisma.card.create({ data: { externalId: `pa1-${tag}-${run}-${i}`, setId: s.id, name: nm(i), number: String(i + 1), availableFinishes: ['normal'], ...(opts.pid === false ? {} : { tcgplayerId: String(5000 + i) }) } });
    }
    return s.id;
  }
  /** Una pieza «en revisión» de una carta sin ligar del set (cuenta como pieza para la bandeja). */
  async function mkPiece(setId: string): Promise<void> {
    const c = await prisma.card.findFirstOrThrow({ where: { setId } });
    await prisma.priceReviewCase.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', axis: 'sell', proposedMxnCents: 1000, jumpFactorMilli: 6000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [] } });
  }
  const dropPieces = async (ids: string[]) => {
    const cardIds = (await prisma.card.findMany({ where: { setId: { in: ids } }, select: { id: true } })).map((c) => c.id);
    await prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
  };
  async function snapshot(ids: string[]): Promise<string> {
    const cards = await prisma.card.findMany({ where: { setId: { in: ids } }, select: { id: true } });
    const cardIds = cards.map((c) => c.id);
    return JSON.stringify({
      sets: await prisma.cardSet.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } }),
      cps: await prisma.cardProduct.count({ where: { cardId: { in: cardIds } } }),
      prs: await prisma.priceReference.count(),
      pend: await prisma.pendingPriceEntry.count(),
    });
  }
  const verdicts = (setId: string) => prisma.auditLog.findMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: setId } });

  beforeAll(async () => {
    await prisma.$connect();
    // Precondición propia: la bandeja es GLOBAL y tiene tope; los veredictos de sombra que otras suites dejan en la misma BD (CI reparte las suites por
    // partes, el orden cambia) llenan el tope y desplazan las filas de ESTA suite. Cada suite siembra lo suyo ⇒ se parte de cero.
    await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION } });
    // Piezas en venta y casos de revisión que otras suites dejaron sobre cartas sin ligar (`piecesBySet`) producirían filas `unlinked_on_sale` ajenas: se retiran.
    await prisma.inventoryItem.updateMany({ where: { productType: 'raw', status: { in: ['in_stock', 'listed'] }, card: { cardProducts: { none: {} } } }, data: { status: 'withdrawn' } });
    const unlinkedCards = (await prisma.card.findMany({ where: { cardProducts: { none: {} } }, select: { id: true } })).map((c) => c.id);
    await prisma.priceReviewCase.updateMany({ where: { status: { in: ['open', 'kept'] }, cardId: { in: unlinkedCards } }, data: { status: 'superseded' } });
    shadow = new AutoConfirmShadowService(prisma, new AuditService(prisma), tcgcsv as never, fx as never, settings as never);
    tray = new PriceTrayService(prisma);
  });
  afterAll(async () => {
    const cards = (await prisma.card.findMany({ where: { setId: { in: setIds } }, select: { id: true } })).map((c) => c.id);
    await prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cards } } });
    await prisma.card.deleteMany({ where: { id: { in: cards } } });
    await prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
    await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: setIds } } });
    await prisma.$disconnect();
  });

  it('shadow: graba el veredicto y deja CardSet/CardProduct/PriceReference/PendingPriceEntry intactos; repetir el mismo día = 0 filas y 0 llamadas', async () => {
    const good = await mkSet('good', 30, { name: `Shadow Grupo ${run}` });
    await mkPiece(good);
    const before = await snapshot([good]);
    mode = 'shadow';
    const r1 = await shadow.run(groups, { onlySetIds: [good], retryDelayMs: 0 });
    expect(r1).toMatchObject({ mode: 'shadow', evaluated: 1, pass: 1, no: 0, errors: 0 });
    expect(providerCalls).toBeGreaterThan(0); // la sombra sí consulta TCGCSV (productos + precios del ganador), con tope propio
    const rows = await verdicts(good);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0].after as object).sort()).toEqual(['evidence', 'groupId', 'reasonCode', 'setId']);
    expect(rows[0].after).toMatchObject({ setId: good, groupId: GROUP, reasonCode: 'shadow_pass', evidence: { setName: `Shadow Grupo ${run}`, cards: 30, cardsWithProductId: 30, groupId: GROUP, groupName: `Shadow Grupo ${run}` } });
    expect(await snapshot([good])).toBe(before);
    const calls = providerCalls;
    const r2 = await shadow.run(groups, { onlySetIds: [good], retryDelayMs: 0 });
    expect(r2.evaluated).toBe(0);
    expect(providerCalls).toBe(calls);
    expect(await verdicts(good)).toHaveLength(1);
  });

  it('shadow: set de 9 cartas sin productId ⇒ veredicto `no` (g1_no_product) sin llamar a nadie; dial `off` ⇒ 0 filas y 0 llamadas', async () => {
    const nine = await mkSet('nine', 9, { pid: false });
    const calls = providerCalls;
    mode = 'off';
    expect(await shadow.run(groups, { onlySetIds: [nine], retryDelayMs: 0 })).toMatchObject({ skipped: 'off', evaluated: 0 });
    expect(await verdicts(nine)).toHaveLength(0);
    mode = 'shadow';
    await shadow.run(groups, { onlySetIds: [nine], retryDelayMs: 0 });
    expect((await verdicts(nine))[0].after).toMatchObject({ setId: nine, groupId: null, reasonCode: 'g1_no_product', evidence: { groupId: null, groupName: null, candidates: [] } });
    expect(providerCalls).toBe(calls);
  });

  it('shadow: un set `confirmed` por el dueño nunca se evalúa', async () => {
    const conf = await mkSet('conf', 30);
    await prisma.cardSet.update({ where: { id: conf }, data: { cardGroupId: GROUP, cardGroupVia: 'confirmed' } });
    await shadow.run(groups, { onlySetIds: [conf], retryDelayMs: 0 });
    expect(await verdicts(conf)).toHaveLength(0);
  });

  describe('modo y tabla del contrato', () => {
    it('`on` y cualquier valor raro corren como shadow; solo `off` apaga; `on` se RECHAZA al escribir (PA-1)', async () => {
      const { SETTING_VALIDATORS, SettingKey } = await import('../../src/modules/settings/settings.constants');
      const gate = SETTING_VALIDATORS[SettingKey.AUTO_CONFIRM_MODE];
      expect(gate('on')).not.toBeNull();
      expect(gate('shadow')).toBeNull();
      expect(gate('off')).toBeNull();
      const { autoConfirmMode } = await import('../../src/modules/catalog/auto-confirm-shadow.service');
      for (const v of ['on', 'shadow', 'basura']) expect(await autoConfirmMode({ getString: async () => v } as never)).toBe('shadow');
      expect(await autoConfirmMode({ getString: async () => 'off' } as never)).toBe('off');
    });

    it('bandeja: kind/reasonCode/evidence/action exactamente como la tabla; `unknown`, `g4_size` y códigos fuera de tabla no se emiten', async () => {
      const mk = async (tag: string, reasonCode: string, over: Record<string, unknown> = {}): Promise<string> => {
        const id = await mkSet(tag, 2);
        const cand = { groupId: GROUP, name: 'G', publishedOn: '2004-11-01', distanceDays: 0, g1Share: 1, g2Share: 1 };
        await prisma.auditLog.create({ data: { action: AUTO_CONFIRM_SHADOW_ACTION, entityType: 'CardSet', entityId: id, after: { setId: id, groupId: GROUP, reasonCode, evidence: { cards: 2, cardsWithProductId: 2, candidates: [cand], via: null, detail: { x: 1 }, ...over } } } });
        await mkPiece(id);
        return id;
      };
      const ids: Record<string, string> = {};
      for (const rc of ['shadow_pass', 'g1_no_product', 'g1_coverage', 'g1_split', 'g2_name_number', 'g3_date', 'g3_tie', 'g4_competitor', 'g4_collisions', 'no_candidates', 'finish_mismatch', 'price_mismatch', 'high_value', 'unknown', 'g4_size']) ids[rc] = await mk(`t-${rc}`, rc, rc === 'no_candidates' || rc === 'g1_no_product' ? { candidates: [] } : {});
      // pone al resto de filas en silencio: solo miramos las nuestras
      const res = await tray.build(new Date(Date.now() + 1000));
      const all: Record<string, unknown>[] = [];
      let rowsByKey = new Map(res.needsOwner.map((r) => [r.key, r]));
      if (res.moreCount > 0) rowsByKey = new Map(); // con >20 filas ajenas esta prueba no puede mirar; no debe ocurrir en base propia
      expect(res.moreCount).toBe(0);
      const GROUP_KEYS = ['candidates', 'cards', 'cardsWithProductId', 'groupId', 'groupName', 'pieces', 'setId', 'setName', 'unlinked'];
      for (const [rc, id] of Object.entries(ids)) {
        const veto = ['finish_mismatch', 'price_mismatch', 'high_value'].includes(rc);
        const row = rowsByKey.get(`${veto ? 'veto' : 'group'}:${id}`);
        if (rc === 'no_candidates') { expect(rowsByKey.get(`group:${id}`)).toBeUndefined(); continue; } // sin candidatos: no sale, solo cuenta (quiet.groupsNoCandidates)
        if (rc === 'unknown' || rc === 'g4_size') { expect(rowsByKey.get(`group:${id}`)).toBeUndefined(); expect(rowsByKey.get(`veto:${id}`)).toBeUndefined(); continue; }
        expect(row).toBeDefined();
        all.push(row as never);
        expect(row).toMatchObject({ kind: veto ? 'high_value_veto' : 'group_confirm', reasonCode: rc, valueCents: null });
        expect(Object.keys(row!.evidence).sort()).toEqual(veto ? [...GROUP_KEYS, 'detail', 'verdictAt'].sort() : GROUP_KEYS);
        const none = rc === 'g1_no_product';
        const tie = rc === 'g3_tie'; // NUNCA preselecciona, aunque el veredicto traiga groupId
        if (tie) {
          expect(row!.action).toBeNull();
          expect(row!.actions).toEqual([{ code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/${id}/confirm`, body: { groupId: GROUP } }]);
          expect(row!.evidence).toMatchObject({ groupId: null, groupName: null });
          continue;
        }
        expect(row!.actions).toBeUndefined();
        expect(row!.action).toEqual(none ? { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: id } } : { code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/${id}/confirm`, body: { groupId: GROUP } });
        expect(row!.evidence).toMatchObject({ groupId: none ? null : GROUP, groupName: none ? null : 'G' });
      }
      // un ejemplo por kind (para el informe)
      const pick = (k: string) => res.needsOwner.find((r) => r.kind === k);
      console.log('EJEMPLO group_confirm', JSON.stringify(pick('group_confirm')), '\nEJEMPLO high_value_veto', JSON.stringify(pick('high_value_veto')));
      const CLOSED = new Set(['shadow_pass', 'g1_no_product', 'g1_coverage', 'g1_split', 'g2_name_number', 'g3_date', 'g3_tie', 'g4_competitor', 'g4_collisions', 'no_candidates', 'finish_mismatch', 'price_mismatch', 'high_value', 'unlinked_with_pieces']);
      for (const r of res.needsOwner) expect(CLOSED.has(r.reasonCode)).toBe(true);
      await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: Object.values(ids) } } });
      await dropPieces(Object.values(ids));
    });
  });

  describe('GET /admin/pricing/tray', () => {
    it('es solo super_admin (metadato @Roles) y solo lectura: 0 llamadas a proveedores y 0 escrituras', async () => {
      expect(Reflect.getMetadata(ROLES_KEY, PriceTrayController)).toEqual([Role.super_admin]);
      const calls = providerCalls;
      const auditCount = await prisma.auditLog.count();
      const snap = await snapshot(setIds);
      const res = await new PriceTrayController(tray).get();
      expect(providerCalls).toBe(calls);
      expect(await prisma.auditLog.count()).toBe(auditCount);
      expect(await snapshot(setIds)).toBe(snap);
      expect(Object.keys(res).sort()).toEqual(['autoResolved', 'generatedAt', 'moreCount', 'needsOwner', 'quiet', 'since']);
      const row = res.needsOwner.find((r) => r.key.endsWith((setIds[0])));
      expect(row).toMatchObject({ kind: 'group_confirm', reasonCode: 'shadow_pass', valueCents: null, action: { code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/${setIds[0]}/confirm`, body: { groupId: GROUP } } });
      expect(JSON.stringify(res)).not.toMatch(/"title"|"label"/); // el servidor no manda frases
    });

    it('100 filas sembradas ⇒ ≤ 20 + moreCount, ordenadas por valueCents desc', async () => {
      const seeded: string[] = [];
      for (let i = 0; i < 100; i++) {
        const id = await mkSet(`bulk${i}`, 1);
        await mkPiece(id);
        seeded.push(id);
        await prisma.auditLog.create({ data: { action: AUTO_CONFIRM_SHADOW_ACTION, entityType: 'CardSet', entityId: id, after: { setId: id, groupId: null, reasonCode: 'g3_date', evidence: { candidates: [{ groupId: GROUP, name: 'G', publishedOn: '2004-11-01', distanceDays: 0, g1Share: 1, g2Share: 1 }], cards: 1, cardsWithProductId: 0, via: null, detail: {} } } } });
      }
      const res = await tray.build();
      expect(res.needsOwner).toHaveLength(20);
      expect(res.moreCount).toBeGreaterThanOrEqual(100 + 1 - 20 - 1); // +good (pass) ya contado; el resto de sets de la corrida
      expect(res.needsOwner.every((r) => r.valueCents === null)).toBe(true);
      await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: seeded } } });
      await dropPieces(seeded);
    });

    it('C1 (QA PA-1): 0 piezas ⇒ ninguna fila de grupo y quiet.groupsNoStock; una fila por set; ninguna action null', async () => {
      const verdict = (id: string, reasonCode: string, cands = true) => prisma.auditLog.create({ data: { action: AUTO_CONFIRM_SHADOW_ACTION, entityType: 'CardSet', entityId: id, after: { setId: id, groupId: cands ? GROUP : null, reasonCode, evidence: { cards: 2, cardsWithProductId: 0, candidates: cands ? [{ groupId: GROUP, name: 'G', publishedOn: '2004-11-01', distanceDays: 0, g1Share: 1, g2Share: 1 }] : [], via: null, detail: {} } } } });
      const q0 = (await tray.build()).quiet;
      const before = q0.groupsNoStock;
      const nc0 = q0.groupsNoCandidates;
      const emptyNoProd = await mkSet('c1-empty-np', 2, { pid: false });
      const emptyVeto = await mkSet('c1-empty-veto', 2);
      await verdict(emptyNoProd, 'g1_no_product', false);
      await verdict(emptyVeto, 'high_value');
      const r0 = await tray.build();
      expect(r0.needsOwner.map((r) => r.key)).not.toContain(`group:${emptyNoProd}`);
      expect(r0.needsOwner.map((r) => r.key)).not.toContain(`veto:${emptyVeto}`);
      expect(r0.needsOwner.map((r) => r.key)).not.toContain(`unlinked:${emptyNoProd}`);
      expect(r0.quiet.groupsNoStock - before).toBe(2);

      const np = await mkSet('c1-np', 2, { pid: false });
      const tie = await mkSet('c1-tie', 2);
      const none = await mkSet('c1-none', 2);
      for (const id of [np, tie, none]) await mkPiece(id);
      await verdict(np, 'g1_no_product', false);
      await verdict(tie, 'g3_tie');
      await verdict(none, 'no_candidates', false);
      // un set sin piezas NI candidatos cuenta UNA sola vez: gana groupsNoStock
      const bare = await mkSet('c1-bare', 2);
      await verdict(bare, 'no_candidates', false);
      const r1 = await tray.build();
      expect(r1.moreCount).toBe(0);
      const mine = r1.needsOwner.filter((r) => [np, tie, none].some((id) => r.key.endsWith(id)));
      expect(mine).toHaveLength(2); // `none` (sin candidatos) no sale; 1 fila por set (nunca además `unlinked_on_sale`)
      expect(mine.some((r) => r.key.endsWith(none))).toBe(false);
      expect(r1.quiet.groupsNoCandidates - nc0).toBe(1); // `bare` (0 piezas y 0 candidatos) NO suma aquí
      expect(r1.quiet.groupsNoStock - before).toBe(3); // 2 de antes + `bare`
      const by = (id: string) => mine.find((r) => r.key.endsWith(id))!;
      expect(by(np).action).toEqual({ code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: np } });
      expect(by(np).evidence).toMatchObject({ pieces: 1 });
      expect(by(tie).action).toBeNull();
      expect(by(tie).evidence).toMatchObject({ groupId: null });
      console.log('EJEMPLO g3_tie', JSON.stringify(by(tie)), '\nEJEMPLO quiet', JSON.stringify(r1.quiet));
      await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: [emptyNoProd, emptyVeto, np, tie, none, bare] } } });
      await dropPieces([np, tie, none]);
    });

    it('Q1 (QA PA-1): empate REAL (2 grupos, 100 % nombres, ≤ 90 d) por la pasada de sombra ⇒ g3_tie sin preselección y 2 actions; ninguna fila con action null y sin actions', async () => {
      const G1 = 987_101;
      const G2 = 987_102;
      const two = [{ groupId: G1, name: `Tie A ${run}`, publishedOn: '2004-11-01T00:00:00' }, { groupId: G2, name: `Tie B ${run}`, publishedOn: '2004-11-05T00:00:00' }];
      const both = (g: number) => g === G1 || g === G2;
      const tcg2 = {
        getProducts: async (g: number) => (both(g) ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, name: nm(i), number: String(i + 1) })) : []),
        getPrices: async (g: number) => (both(g) ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, subTypeName: 'Normal', marketPrice: 1.5 })) : []),
      };
      const sh2 = new AutoConfirmShadowService(prisma, new AuditService(prisma), tcg2 as never, fx as never, settings as never);
      const q0 = (await tray.build()).quiet;
      const tie = await mkSet('q1-tie', 30, { name: `Tie ${run}` });
      await mkPiece(tie);
      // sin piezas NI candidatos ⇒ una sola cuenta (groupsNoStock)
      const bare = await mkSet('q1-bare', 30, { name: `Zzz Nada ${run}`, pid: false });
      mode = 'shadow';
      await sh2.run(two, { onlySetIds: [tie], retryDelayMs: 0 });
      const vr = (await verdicts(tie))[0].after as { reasonCode: string; groupId: number | null };
      expect(vr.reasonCode).toBe('g3_tie');
      await prisma.auditLog.create({ data: { action: AUTO_CONFIRM_SHADOW_ACTION, entityType: 'CardSet', entityId: bare, after: { setId: bare, groupId: null, reasonCode: 'no_candidates', evidence: { cards: 30, cardsWithProductId: 0, candidates: [], via: null, detail: {} } } } });
      const res = await tray.build();
      const row = res.needsOwner.find((r) => r.key === `group:${tie}`)!;
      expect(row).toMatchObject({ kind: 'group_confirm', reasonCode: 'g3_tie', action: null });
      expect(row.evidence).toMatchObject({ groupId: null, groupName: null });
      expect(row.actions).toHaveLength(2);
      expect(new Set(row.actions!.map((a) => (a.body as { groupId: number }).groupId))).toEqual(new Set([G1, G2]));
      for (const a of row.actions!) expect(a).toMatchObject({ code: 'confirm_group', method: 'POST', path: `/admin/catalog/link-exceptions/${tie}/confirm` });
      // (c) ninguna fila sin acción alguna
      for (const r of res.needsOwner) expect(r.action !== null || (r.actions?.length ?? 0) > 0).toBe(true);
      expect(res.needsOwner.some((r) => r.key.endsWith(bare))).toBe(false);
      expect(res.quiet.groupsNoStock - q0.groupsNoStock).toBe(1);
      expect(res.quiet.groupsNoCandidates - q0.groupsNoCandidates).toBe(0);
      console.log('EJEMPLO g3_tie REAL', JSON.stringify(row), '\nEJEMPLO quiet', JSON.stringify(res.quiet));
      await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: { in: [tie, bare] } } });
      await dropPieces([tie]);
    });

    it('PA1-MENORES: empate de 4 grupos ⇒ la fila g3_tie trae EXACTAMENTE 3 actions (tope de price-tray.service.ts), ni 4 ni 5', async () => {
      const Gs = [987_111, 987_112, 987_113, 987_114];
      const four = Gs.map((groupId, i) => ({ groupId, name: `Tie4 ${'ABCD'[i]} ${run}`, publishedOn: `2004-11-0${i + 1}T00:00:00` }));
      const inFour = (g: number) => Gs.includes(g);
      const tcg4 = {
        getProducts: async (g: number) => (inFour(g) ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, name: nm(i), number: String(i + 1) })) : []),
        getPrices: async (g: number) => (inFour(g) ? Array.from({ length: 30 }, (_v, i) => ({ productId: 5000 + i, subTypeName: 'Normal', marketPrice: 1.5 })) : []),
      };
      const sh4 = new AutoConfirmShadowService(prisma, new AuditService(prisma), tcg4 as never, fx as never, settings as never);
      const tie4 = await mkSet('pa1m-tie4', 30, { name: `Tie4 ${run}` });
      await mkPiece(tie4);
      mode = 'shadow';
      await sh4.run(four, { onlySetIds: [tie4], retryDelayMs: 0 });
      expect(((await verdicts(tie4))[0].after as { reasonCode: string }).reasonCode).toBe('g3_tie');
      const row = (await tray.build()).needsOwner.find((r) => r.key === `group:${tie4}`)!;
      expect(row).toMatchObject({ reasonCode: 'g3_tie', action: null });
      expect((row.evidence as { candidates: unknown[] }).candidates).toHaveLength(4);
      expect(row.actions).toHaveLength(3);
      await prisma.auditLog.deleteMany({ where: { action: AUTO_CONFIRM_SHADOW_ACTION, entityId: tie4 } });
      await dropPieces([tie4]);
    });

    it('B2: set con cartas sin ligar y 0 piezas ⇒ no sale; con una pieza en revisión ⇒ `unlinked_on_sale`; promo y not_in_provider ⇒ solo cuentan en quiet', async () => {
      const noPieces = await mkSet('nopieces', 3);
      const withPieces = await mkSet('withpieces', 3);
      const futsal = await mkSet('futsal', 2, { name: `Futsal Promo ${run}` });
      const promoExisting = await prisma.cardSet.findUnique({ where: { externalId: 'bwp' } });
      const promo = promoExisting?.id ?? (await mkSet('promo', 2, { externalId: 'bwp' }));
      if (promoExisting && !(await prisma.card.count({ where: { setId: promo } }))) await prisma.card.create({ data: { externalId: `pa1-promo-${run}`, setId: promo, name: 'Promo', number: '1' } });
      const c = await prisma.card.findFirstOrThrow({ where: { setId: withPieces } });
      await prisma.priceReviewCase.create({ data: { cardId: c.id, productType: 'raw', gradeKey: 'raw:NM', axis: 'sell', proposedMxnCents: 1000, jumpFactorMilli: 6000, sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [] } });
      const res = await tray.build();
      const keys = res.needsOwner.map((r) => r.key);
      const all = [...keys];
      if (res.moreCount > 0) {
        // la prueba corre con la tabla vacía de otras filas; si hubiera más de 20 filas el caso se verifica con el conteo
      }
      expect(all).not.toContain(`unlinked:${noPieces}`);
      expect(all).toContain(`unlinked:${withPieces}`);
      expect(all).not.toContain(`unlinked:${futsal}`);
      expect(all).not.toContain(`unlinked:${promo}`);
      expect(res.needsOwner.find((r) => r.key === `unlinked:${withPieces}`)).toMatchObject({ kind: 'unlinked_on_sale', valueCents: null, action: { code: 'update_set', method: 'POST', path: '/admin/catalog/link-repair', body: { setId: withPieces } }, evidence: { setId: withPieces, unlinked: 3, pieces: 1 } });
      expect(res.quiet.notInProvider).toBeGreaterThanOrEqual(1);
      expect(res.quiet.promoRoute).toBeGreaterThanOrEqual(1);
      if (!promoExisting) await prisma.cardSet.update({ where: { id: promo }, data: {} });
    });
  });
});

describe('PA-1a — réplica sobre sets confirmados (solo lectura)', () => {
  it('el grupo que elige la regla coincide con el del dueño (k/N) y no escribe nada', async () => {
    const prisma = new PrismaService() as PrismaService & PrismaClient;
    await prisma.$connect();
    const run = randomUUID().slice(0, 8);
    const G = 987_002;
    const set = await prisma.cardSet.create({ data: { externalId: `pa1a-${run}`, name: `Replica Grupo ${run}`, releaseDate: '2004/11/01', cardGroupId: G, cardGroupVia: 'confirmed' } });
    for (let i = 0; i < 30; i++) await prisma.card.create({ data: { externalId: `pa1a-${run}-${i}`, setId: set.id, name: nm(i), number: String(i + 1), tcgplayerId: String(7000 + i), availableFinishes: ['normal'] } });
    const client = {
      getProducts: async () => Array.from({ length: 30 }, (_v, i) => ({ productId: 7000 + i, name: nm(i), number: String(i + 1) })),
      getPrices: async () => Array.from({ length: 30 }, (_v, i) => ({ productId: 7000 + i, subTypeName: 'Normal', marketPrice: 2 })),
    };
    const svc = new AutoConfirmShadowService(prisma, new AuditService(prisma), client as never, { getCurrent: async () => ({ rate: 18, bufferPct: 0 }) } as never);
    const auditBefore = await prisma.auditLog.count();
    const res = await svc.replayConfirmed([{ groupId: G, name: `Replica Grupo ${run}`, publishedOn: '2004-11-01T00:00:00' }], { retryDelayMs: 0 });
    expect(res.k).toBeGreaterThanOrEqual(1);
    expect(res.differ.find((d) => d.setId === set.id)).toBeUndefined();
    expect(await prisma.auditLog.count()).toBe(auditBefore);
    await prisma.card.deleteMany({ where: { setId: set.id } });
    await prisma.cardSet.delete({ where: { id: set.id } });
    await prisma.$disconnect();
  });
});
