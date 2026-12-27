/**
 * price-evidence-rondaB.e2e-spec.ts — 💰 §PRECIO-EVIDENCIA L1, RONDA DE CORRECCIONES etapa B (API_CONTRACT_PRECIO_EVIDENCIA A14–A21) contra Postgres REAL
 * y la app, con TCGCSV y PPT SIMULADOS (0 créditos):
 *  A15 presupuesto duradero de PPT (PE-12, EV-S2) · A16 fallo cerrado (PE-4, EV-S3) · A17 tope y coherencia (PE-5/PE-6, EV-S4) · A18 autopromoción solo
 *  en el estreno (EV-S5) · A19 fusible acotado (PE-14) · owner_set por el PUT.
 */
import { Finish } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { markOwner } from './helpers/spend-db';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { evidenceEmittedUsd } from '../../src/modules/pricing/price-evidence-writer';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { PriceEvidenceService, AUDIT_ALARM, AUDIT_FUSE, AUDIT_PROMOTED, AUDIT_RUN } from '../../src/modules/pricing/price-evidence.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { diferida, esperarBloqueoDeFila } from './helpers/row-lock-barrier';
import { FakePpt, FakeTcgcsv, FeedItem, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(240_000);

const FX = { rate: 20, bufferPct: 0 };

describe('E2E — §PRECIO-EVIDENCIA L1 ronda B: presupuesto, fallo cerrado, tope, autopromoción, fusible', () => {
  let h: E2EHarness;
  let ingest: PriceIngestService;
  let evidence: PriceEvidenceService;
  let adminToken: string;
  let adminId: string;
  let prevOwnerId: string | null;
  const tcgcsv = new FakeTcgcsv();
  const ppt = new FakePpt();
  const fixtures: Fixture[] = [];
  const sent: MailMessage[] = [];
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  const dayN = (n: number) => new Date(new Date(`${ymd(new Date())}T00:00:00.000Z`).getTime() - n * 86_400_000);

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
  }
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);
  type Spec = { name: string; finish: Finish; sub: FeedItem['subs'][number] };
  async function world(tag: string, feed: Spec[]) {
    const fx = await newFixture(h.prisma, tag);
    fixtures.push(fx);
    const items: FeedItem[] = [];
    const made: { cardId: string; cardProductId: string; productId: number; finish: Finish }[] = [];
    for (const f of feed) {
      const p = await addProduct(h.prisma, fx, f.name, [f.finish]);
      items.push({ productId: p.productId, name: f.name, number: p.number, subs: [f.sub] });
      made.push({ cardId: p.cardId, cardProductId: p.cardProductId, productId: p.productId, finish: f.finish });
    }
    tcgcsv.set(fx.groupId, items);
    return { fx, made };
  }
  const suspects = (tag: string, n: number): Spec[] =>
    Array.from({ length: n }, (_, i) => ({ name: `${tag} ${i}`, finish: 'holofoil' as Finish, sub: { sub: 'Holofoil', market: 900 + i, low: 100, mid: 100, high: 100 } }));
  const run = (fx: Fixture) => ingest.ingestSetByExternalId(fx.setExternalId, FX);
  const evRow = (cardProductId: string, finish: Finish) => h.prisma.priceEvidence.findUnique({ where: { cardProductId_finish: { cardProductId, finish } } });
  const refUsd = async (cardId: string, finish: Finish) =>
    (await h.prisma.priceReference.findFirst({ where: { cardId, finish, source: 'tcgcsv_singles' }, orderBy: { capturedDate: 'desc' } }))?.priceUsdCents ?? null;
  const budget = async () => (await h.prisma.priceEvidenceBudget.findMany({})).reduce((a, r) => ({ credits: a.credits + r.creditsReserved, attempts: a.attempts + r.attempts }), { credits: 0, attempts: 0 });

  /** Modo previo del candado de evidencia: la suite lo deja como lo encontró (`null` = no había fila). */
  let prevMode: { valueJson: unknown } | null | undefined;

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(tcgcsv, ppt));
    prevMode = await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' }, select: { valueJson: true } });
    await seedE2E(h.prisma);
    ingest = h.app.get(PriceIngestService);
    evidence = h.app.get(PriceEvidenceService);
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
    await markOwner(h, adminId);
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
    await setting('price_provider', 'tcgcsv_singles');
  });

  beforeEach(async () => {
    await h.prisma.priceEvidenceBudget.deleteMany({});
    ppt.calls = [];
    ppt.mode = 'ok';
    ppt.limited = false;
    ppt.history.clear();
    sent.length = 0;
    await h.prisma.priceEvidence.deleteMany({});
    await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
    await mode('shadow');
    await setting('price_evidence_owner_set', false);
    await setting('thin_market_sell_policy', 'listado');
    await setting('ppt_evidence_daily_credits', 900);
    await setting('price_evidence_max_suspects', 150);
    jest.restoreAllMocks();
    jest.spyOn(h.app.get<MailPort>(MAIL_PORT), 'send').mockImplementation(async (msg: MailMessage) => {
      sent.push(msg);
      return {};
    });
  });

  afterAll(async () => {
    if (h) {
      await markOwner(h, prevOwnerId);
      await h.prisma.priceEvidenceBudget.deleteMany({});
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await setting('price_evidence_owner_set', false);
      await cleanup(h.prisma, fixtures);
      if (prevMode === null) await h.prisma.configSetting.deleteMany({ where: { key: 'price_evidence_mode' } });
      else if (prevMode) {
        const valueJson = prevMode.valueJson as never;
        await h.prisma.configSetting.upsert({ where: { key: 'price_evidence_mode' }, update: { valueJson }, create: { key: 'price_evidence_mode', valueJson } });
      }
      await h.close();
    }
  });

  // ─── A15 presupuesto duradero ───
  it('A15 tope 10 ⇒ ≤ 3 llamadas en 30 corridas el mismo día; el contador queda en la tabla duradera', async () => {
    await setting('ppt_evidence_daily_credits', 10);
    const { fx } = await world('b15a', suspects('B15a', 12));
    for (let i = 0; i < 30; i += 1) await run(fx);
    expect(ppt.calls.length).toBeLessThanOrEqual(3);
    expect(ppt.calls.length).toBe(3);
    expect(await budget()).toEqual({ credits: 9, attempts: 3 });
  });

  it('A15 PPT 500 igual consume intentos: tope 30 ⇒ ≤ 10 llamadas aunque todas fallen', async () => {
    await setting('ppt_evidence_daily_credits', 30);
    ppt.mode = '500';
    const { fx, made } = await world('b15b', suspects('B15b', 20));
    for (let i = 0; i < 5; i += 1) await run(fx);
    expect(ppt.calls.length).toBe(10);
    expect((await budget()).attempts).toBe(10);
    // las filas sin consulta quedan sin_verificar y NO cambian ningún precio (shadow)
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('sin_verificar');
  });

  it('A15 dos sets a la vez nunca pasan del tope (30 ⇒ ≤ 10 llamadas)', async () => {
    await setting('ppt_evidence_daily_credits', 30);
    const a = await world('b15c', suspects('B15c', 10));
    const b = await world('b15d', suspects('B15d', 10));
    await Promise.all([run(a.fx), run(b.fx)]);
    expect(ppt.calls.length).toBeLessThanOrEqual(10);
    expect((await budget()).credits).toBeLessThanOrEqual(30);
  });

  it('A15 tope 0 o menor que 3 ⇒ 0 llamadas (también la primera inserción del día)', async () => {
    const { fx } = await world('b15e', suspects('B15e', 4));
    for (const cap of [0, 2]) {
      await h.prisma.priceEvidenceBudget.deleteMany({});
      await setting('ppt_evidence_daily_credits', cap);
      await run(fx);
    }
    expect(ppt.calls).toHaveLength(0);
    expect(await h.prisma.priceEvidenceBudget.count()).toBe(0);
  });

  it('A15 el recálculo (borrar PriceEvidence y volver a correr) NO reinicia el contador del día', async () => {
    await setting('ppt_evidence_daily_credits', 15);
    const { fx } = await world('b15f', suspects('B15f', 12));
    await run(fx);
    await h.prisma.priceEvidence.deleteMany({});
    await run(fx);
    await h.prisma.priceEvidence.deleteMany({});
    await run(fx);
    expect(ppt.calls.length).toBe(5); // 15 / 3
  });

  // ─── A16 fallo cerrado ───
  it('A16 una fila con precio fuera de rango no tumba el set: esa fila queda sin_verificar y la normal se evalúa', async () => {
    const { fx, made } = await world('b16a', [
      { name: 'B16 absurda', finish: 'holofoil', sub: { sub: 'Holofoil', market: 9_000_000, low: 100, mid: 100, high: 100 } },
      { name: 'B16 normal', finish: 'holofoil', sub: { sub: 'Holofoil', market: 3850, low: 749.4, mid: 749.4, high: 749.4 } },
    ]);
    ppt.history.set(made[1].productId, { Holofoil: [] }); // PPT contesta «0 ventas»
    await run(fx);
    expect((await evRow(made[1].cardProductId, 'holofoil'))!.verdict).toBe('sin_respaldo');
    const odd = await evRow(made[0].cardProductId, 'holofoil');
    expect(odd == null || odd.verdict === 'sin_verificar' || odd.verdict === 'sospechosa').toBe(true);
  });

  it('A16 con `on`, si la evaluación del set revienta, la fila sospechosa NO se escribe «como hoy» (queda la referencia previa); la no sospechosa sí', async () => {
    await mode('on');
    const { fx, made } = await world('b16b', [
      { name: 'B16 sospechosa', finish: 'holofoil', sub: { sub: 'Holofoil', market: 3850, low: 749.4, mid: 749.4, high: 749.4 } },
      { name: 'B16 sana', finish: 'normal', sub: { sub: 'Normal', market: 12.34, low: 10, mid: 12, high: 15 } },
    ]);
    jest.spyOn(evidence as unknown as { applyInner: () => Promise<unknown> }, 'applyInner').mockRejectedValue(new Error('boom'));
    await run(fx);
    expect(await refUsd(made[0].cardId, 'holofoil')).toBeNull(); // sin referencia previa: no se escribió el market descartado
    expect(await refUsd(made[1].cardId, 'normal')).toBe(1234);
  });

  // ─── A17 tope y coherencia ───
  it('A17 feed incoherente (market 100, high 50, mid 400) con `on`: ninguna referencia supera el market y no se ancla en el mid', async () => {
    await mode('on');
    const { fx, made } = await world('b17', [{ name: 'B17 incoherente', finish: 'holofoil', sub: { sub: 'Holofoil', market: 100, low: 10, mid: 400, high: 50 } }]);
    await run(fx);
    const ref = await refUsd(made[0].cardId, 'holofoil');
    expect(ref == null || ref <= 10_000).toBe(true);
    const ev = await evRow(made[0].cardProductId, 'holofoil');
    expect(ev == null || ev.buyAnchorUsdCents == null || ev.buyAnchorUsdCents <= 10_000).toBe(true);
  });

  // ─── A19 fusible acotado ───
  it('A19 60 sospechosas repartidas en 3 sets con tope 30 ⇒ ≤ 30 cortes y UNA alarma', async () => {
    await setting('price_evidence_max_suspects', 30);
    const sets = [await world('b19a', suspects('B19a', 20)), await world('b19b', suspects('B19b', 20)), await world('b19c', suspects('B19c', 20))];
    for (const s of sets) await run(s.fx);
    const all = sets.flatMap((s) => s.made);
    const rows = await Promise.all(all.map((m) => evRow(m.cardProductId, 'holofoil')));
    const cut = rows.filter((r) => r && (r.verdict === 'sin_respaldo' || r.verdict === 'sin_verificar')).length;
    expect(cut).toBeLessThanOrEqual(30);
    expect(cut).toBeGreaterThan(0);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_FUSE } })).toBe(1);
  });

  // ─── A18 autopromoción, solo en el estreno ───
  async function seedCoverage(day: Date, made: { cardId: string; cardProductId: string }[], extra?: { suspect?: { cp: string }; badNonSuspect?: { cp: string } }) {
    for (const m of made)
      await h.prisma.priceReference.create({
        data: { cardId: m.cardId, cardProductId: m.cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 20_000, priceUsdCents: 1000, capturedDate: day, refKind: 'market' },
      });
    const pairs = await h.prisma.$queryRaw<{ cardProductId: string; finish: Finish }[]>`
      SELECT DISTINCT "cardProductId", "finish" FROM "PriceReference"
      WHERE "source" = 'tcgcsv_singles' AND "cardProductId" IS NOT NULL AND "productType" = 'raw' AND "isManualOverride" = false
        AND COALESCE("evidenceDate", "capturedDate") >= (${ymd(day)}::date - 4) AND COALESCE("evidenceDate", "capturedDate") <= ${ymd(day)}::date`;
    for (const p of pairs) {
      await h.prisma.priceEvidence.upsert({
        where: { cardProductId_finish: { cardProductId: p.cardProductId, finish: p.finish } },
        create: { cardProductId: p.cardProductId, finish: p.finish, marketUsdCents: 1000, midUsdCents: 900, lowUsdCents: 800, highUsdCents: 1000, verdict: 'coherente', verdictSince: day, capturedDate: day, buyAnchorUsdCents: 1000, sellOwnAnchorUsdCents: 1000 },
        update: { capturedDate: day },
      });
    }
    if (extra?.suspect)
      await h.prisma.priceEvidence.update({
        where: { cardProductId_finish: { cardProductId: extra.suspect.cp, finish: 'holofoil' } },
        data: { marketUsdCents: 385_000, midUsdCents: 74_940, lowUsdCents: 74_940, highUsdCents: 74_940, verdict: 'sin_verificar' },
      });
    if (extra?.badNonSuspect)
      await h.prisma.priceEvidence.update({
        where: { cardProductId_finish: { cardProductId: extra.badNonSuspect.cp, finish: 'holofoil' } },
        data: { marketUsdCents: 1000, midUsdCents: 900, lowUsdCents: 800, highUsdCents: 1000, verdict: 'sin_respaldo' },
      });
    return pairs.length;
  }
  const startMarker = (day: Date) => h.prisma.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: ymd(day), after: { kind: 'start', mode: 'shadow' } } });
  const resultMarker = (day: Date, valid: boolean) =>
    h.prisma.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: ymd(day), after: { kind: 'result', mode: 'shadow', covered: 10, expected: 10, valid, reason: valid ? null : 'x' } } });
  const modeNow = async () => (await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_mode' } }))?.valueJson;
  const statusNow = () => h.api<{ autoPromotion: string; shadowRuns: number }>('GET', '/admin/pricing/evidence/status', { token: adminToken }).then((r) => r.body);

  it('A18 2 corridas válidas (cobertura ≥ 90 %) ⇒ la siguiente promueve; con PPT mudo promueve con sin_verificar; queda el registro y el estado dice done', async () => {
    const { fx, made } = await world('b18a', suspects('B18a', 2));
    await seedCoverage(dayN(1), made, { suspect: { cp: made[0].cardProductId } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    ppt.mode = '500';
    expect((await statusNow()).autoPromotion).toBe('pending');
    await run(fx);
    expect(await modeNow()).toBe('on');
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_PROMOTED } })).toBe(1);
    const res = await h.prisma.auditLog.findFirst({ where: { action: AUDIT_RUN, entityId: ymd(dayN(1)), after: { path: ['kind'], equals: 'result' } } });
    const after = res?.after as { covered: number; expected: number; valid: boolean };
    expect(after.valid).toBe(true);
    expect(after.expected).toBeGreaterThan(0);
    expect(after.covered * 100).toBeGreaterThanOrEqual(90 * after.expected);
    expect((await statusNow()).autoPromotion).toBe('done');
  });

  it('A18 una corrida de un solo set (cobertura < 90 %) NO cuenta: queda registrada como no válida y no promueve', async () => {
    const { fx } = await world('b18b', suspects('B18b', 2));
    await startMarker(dayN(1)); // ayer arrancó, pero no hay evidencia suficiente
    await resultMarker(dayN(2), true);
    await run(fx);
    expect(await modeNow()).toBe('shadow');
    const res = await h.prisma.auditLog.findFirst({ where: { action: AUDIT_RUN, entityId: ymd(dayN(1)), after: { path: ['kind'], equals: 'result' } } });
    expect(res?.after).toMatchObject({ valid: false });
    expect((res?.after as { reason: string }).reason).toMatch(/cobertura_baja|sin_base/);
    expect((await statusNow()).shadowRuns).toBe(1);
  });

  it('A18 un día con fusible no cuenta como corrida', async () => {
    const { fx, made } = await world('b18c', suspects('B18c', 2));
    await seedCoverage(dayN(1), made, { suspect: { cp: made[0].cardProductId } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    await h.prisma.auditLog.create({ data: { action: AUDIT_FUSE, entityType: 'PriceEvidence', entityId: ymd(dayN(1)), after: {} } });
    await run(fx);
    expect(await modeNow()).toBe('shadow');
    const res = await h.prisma.auditLog.findFirst({ where: { action: AUDIT_RUN, entityId: ymd(dayN(1)), after: { path: ['kind'], equals: 'result' } } });
    expect(res?.after).toMatchObject({ valid: false, reason: 'fusible' });
  });

  it('A18 una fila que cambiaría y NO es sospechosa bloquea: sigue en shadow y UNA alarma por motivo aunque corran varios sets', async () => {
    const a = await world('b18d', suspects('B18d', 2));
    const b = await world('b18e', suspects('B18e', 2));
    await seedCoverage(dayN(1), [...a.made, ...b.made], { badNonSuspect: { cp: a.made[0].cardProductId } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    await run(a.fx);
    await run(b.fx);
    expect(await modeNow()).toBe('shadow');
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_ALARM, entityId: 'promotion_blocked:non_suspect_change' } })).toBe(1);
    expect(sent.filter((m) => m.subject.includes('no se encendió sola')).length).toBe(1);
  });

  it('A18 el dueño que guarda un modo DISTINTO apaga la autopromoción para siempre; guardar el mismo valor no cuenta', async () => {
    const put = (json: Record<string, unknown>) => h.api<Record<string, unknown>>('PUT', '/admin/settings', { token: adminToken, json });
    expect((await put({ priceEvidenceMode: 'shadow' })).status).toBe(200); // mismo valor
    expect((await statusNow()).autoPromotion).toBe('pending');
    expect((await put({ priceEvidenceMode: 'off' })).status).toBe(200);
    expect((await statusNow()).autoPromotion).toBe('disabled');
    expect((await put({ priceEvidenceMode: 'shadow' })).status).toBe(200);
    const { fx, made } = await world('b18f', suspects('B18f', 2));
    await seedCoverage(dayN(1), made, { suspect: { cp: made[0].cardProductId } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    await run(fx);
    expect(await modeNow()).toBe('shadow'); // el dueño ya eligió: nunca se cambia solo
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_PROMOTED } })).toBe(0);
    expect((await statusNow()).shadowRuns).toBe(0);
  });

  it('A18 el PUT no puede fijar `price_evidence_owner_set` (no se expone ni se acepta)', async () => {
    const r = await h.api<Record<string, unknown>>('PUT', '/admin/settings', { token: adminToken, json: { priceEvidenceOwnerSet: true } });
    expect([400, 422]).toContain(r.status);
    expect((await statusNow()).autoPromotion).toBe('pending');
    const all = await h.api<Record<string, unknown>>('GET', '/admin/settings', { token: adminToken });
    expect(Object.keys(all.body)).not.toContain('priceEvidenceOwnerSet');
  });

  // ─── C1 el fusible CONGELA con `on` ───
  it('C1/A19 con `on`, las sospechosas más allá del tope NO escriben el market: queda la referencia previa, ancla de compra sin market y el writer único no escribe', async () => {
    await mode('on');
    await setting('price_evidence_max_suspects', 30);
    const a = await world('c1a', suspects('C1a', 20));
    const b = await world('c1b', suspects('C1b', 20));
    await h.prisma.priceReference.create({
      data: { cardId: b.made[0].cardId, cardProductId: b.made[0].cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 10_000, priceUsdCents: 500, capturedDate: dayN(1), refKind: 'market' },
    });
    await run(a.fx);
    await run(b.fx);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_FUSE } })).toBe(1);
    const ev = await evRow(b.made[0].cardProductId, 'holofoil');
    expect(ev!.verdict).toBe('sospechosa');
    expect(ev!.buyAnchorUsdCents).toBeNull();
    expect(await refUsd(b.made[0].cardId, 'holofoil')).toBe(500); // la previa, NO el market de hoy (90000)
    for (const m of b.made.slice(1)) expect(await refUsd(m.cardId, 'holofoil')).toBeNull(); // sin previa: no se escribe nada
    const deps = { prisma: h.prisma, settings: h.app.get(SettingsService) };
    expect(await evidenceEmittedUsd(deps, b.made[1].cardProductId, 'holofoil', 901)).toBe(0); // el punto único tampoco
    // las del primer set (dentro del tope) sí tienen veredicto de corte y escriben el mid
    expect(await refUsd(a.made[0].cardId, 'holofoil')).toBe(10_000);
  });

  it('C1 en `shadow` la sospechosa congelada se escribe como hoy (el punto único no la toca)', async () => {
    await setting('price_evidence_max_suspects', 30);
    const a = await world('c1s', suspects('C1s', 20));
    const b = await world('c1t', suspects('C1t', 20));
    await run(a.fx);
    await run(b.fx);
    expect(await refUsd(b.made[0].cardId, 'holofoil')).toBe(90_000);
    const deps = { prisma: h.prisma, settings: h.app.get(SettingsService) };
    expect(await evidenceEmittedUsd(deps, b.made[1].cardProductId, 'holofoil', 901)).toBeNull();
  });

  // ─── C2 vigilancia que no cuenta, visible ───
  const streakAlarms = () => h.prisma.auditLog.findMany({ where: { action: AUDIT_ALARM, entityId: { startsWith: 'coverage_streak:' } } });
  it('C2 dos días seguidos sin contar por cobertura/base ⇒ UNA alarma con numerador y denominador (no una diaria)', async () => {
    const { fx } = await world('c2a', suspects('C2a', 2));
    await h.prisma.auditLog.create({ data: { action: AUDIT_RUN, entityType: 'PriceEvidence', entityId: ymd(dayN(2)), after: { kind: 'result', mode: 'shadow', covered: 1, expected: 100, valid: false, reason: 'cobertura_baja' } } });
    await startMarker(dayN(1));
    await run(fx);
    await run(fx);
    const al = await streakAlarms();
    expect(al).toHaveLength(1);
    expect(al[0].entityId).toBe(`coverage_streak:${ymd(dayN(2))}`);
    expect(sent.filter((m) => m.subject.includes('no está contando')).length).toBe(1);
    expect(sent.find((m) => m.subject.includes('no está contando'))!.text).toMatch(/cubrió 0 de \d+/);
  });

  it('C2 un solo día sin contar (o ayer válida) NO alarma', async () => {
    const { fx } = await world('c2b', suspects('C2b', 2));
    await resultMarker(dayN(2), true);
    await startMarker(dayN(1));
    await run(fx);
    expect(await streakAlarms()).toHaveLength(0);
  });

  // ─── C3 aceptación de A18 ───
  it('C3a A18 una sospechosa RETENIDA por el freno (caso abierto, mid sobre lo publicado < 1.5×) NO bloquea la promoción', async () => {
    const { fx, made } = await world('c3a', suspects('C3a', 2));
    await seedCoverage(dayN(1), made, { suspect: { cp: made[0].cardProductId } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    await h.prisma.priceReviewCase.create({
      data: {
        cardId: made[0].cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', axis: 'sell', proposedMxnCents: 148_000, baselineMxnCents: 100_000, jumpFactorMilli: 1480,
        sourceCount: 1, familyCount: 1, consensus: false, quotesSnapshot: [], status: 'open', createdAt: new Date(), chainStartedAt: new Date(),
      },
    });
    await run(fx);
    expect(await modeNow()).toBe('on');
    await h.prisma.priceReviewCase.deleteMany({ where: { cardId: made[0].cardId } });
  });

  it('C3b A18 una fila que emitiría/ofrecería MÁS que su market del día ⇒ no promueve y UNA alarma', async () => {
    const { fx, made } = await world('c3b', suspects('C3b', 2));
    await seedCoverage(dayN(1), made, { suspect: { cp: made[0].cardProductId } });
    await h.prisma.priceEvidence.update({ where: { cardProductId_finish: { cardProductId: made[0].cardProductId, finish: 'holofoil' } }, data: { sellOwnAnchorUsdCents: 999_999 } });
    await startMarker(dayN(1));
    await resultMarker(dayN(2), true);
    await run(fx);
    expect(await modeNow()).toBe('shadow');
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_ALARM, entityId: 'promotion_blocked:emits_over_market' } })).toBe(1);
  });

  // ─── C3c A21: el reprecio fresco con `off` ───
  it('C3c A21 `bulkPublish({repriceFresh})` con `off`: PPT recibe `tcgPlayerId` (0 respuestas 400), sin evidencia ni presupuesto', async () => {
    await mode('off');
    process.env['POKEMONPRICETRACKER_MARKET_FORMAT'] = 'usd_dollars';
    const { made } = await world('c3c', [{ name: 'C3c fresca', finish: 'holofoil', sub: { sub: 'Holofoil', market: 12, low: 10, mid: 12, high: 15 } }]);
    await h.prisma.card.update({ where: { id: made[0].cardId }, data: { tcgplayerId: String(made[0].productId) } });
    const item = await h.prisma.inventoryItem.create({
      data: { folio: `C3C-${Date.now()}`, cardId: made[0].cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil', ownerType: 'platform', status: 'in_stock', acquisitionType: 'compra', acquisitionCostCents: 1000 },
    });
    ppt.badKey400 = 0;
    const r = await h.api('POST', '/admin/inventory/items/bulk-publish', { token: adminToken, json: { items: [{ inventoryItemId: item.id }], repriceFresh: true } });
    expect(r.status).toBeLessThan(500);
    const fresh = ppt.calls.filter((c) => c.path === '/api/v2/cards');
    expect(fresh).toHaveLength(1);
    expect(fresh[0].query).toEqual({ tcgPlayerId: String(made[0].productId) });
    expect(ppt.badKey400).toBe(0);
    expect(await h.prisma.priceEvidence.count()).toBe(0);
    expect(await h.prisma.priceEvidenceBudget.count()).toBe(0);
    await h.prisma.inventoryItem.delete({ where: { id: item.id } }).catch(() => undefined);
  });

  // ─── D1 (EV-S7): bajo fusible, «rigen los de ayer» = solo veredictos de corte, o `respaldada` que la memoria sostiene ───
  type Prior = { verdict: string; verifiedUsd?: number | null; market?: number };
  async function fuseWorld(tag: string, prior: Prior | null, victim: { market: number; high: number; mid?: number; low?: number }) {
    await setting('price_evidence_max_suspects', 2);
    const feed: Spec[] = [
      { name: `${tag} victima`, finish: 'holofoil', sub: { sub: 'Holofoil', market: victim.market, low: victim.low ?? victim.high, mid: victim.mid ?? victim.high, high: victim.high } },
      ...suspects(`${tag}f`, 5),
    ];
    const w = await world(tag, feed);
    const v = w.made[0];
    await h.prisma.priceReference.create({
      data: { cardId: v.cardId, cardProductId: v.cardProductId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 120_000, priceUsdCents: 6000, capturedDate: dayN(1), refKind: 'market' },
    });
    if (prior)
      await h.prisma.priceEvidence.create({
        data: {
          cardProductId: v.cardProductId, finish: 'holofoil', lowUsdCents: 6000, midUsdCents: 6000, highUsdCents: 6000, marketUsdCents: prior.market ?? 6000, verdict: prior.verdict,
          verdictSince: dayN(1), verifiedMarketUsdCents: prior.verifiedUsd ?? null, pptCheckedAt: prior.verifiedUsd != null ? dayN(1) : null, capturedDate: dayN(1),
          buyAnchorUsdCents: 6000, sellOwnAnchorUsdCents: 6000,
        },
      });
    return { ...w, v };
  }
  async function expectFrozen(w: { fx: Parameters<typeof run>[0]; v: { cardId: string; cardProductId: string } }) {
    await run(w.fx);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_FUSE } })).toBe(1);
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6000); // la previa; el market de hoy (500000) no se publica
    const ev = (await evRow(w.v.cardProductId, 'holofoil'))!;
    expect(ev.verdict).toBe('sospechosa');
    const info = await evidence.infoForVariant(w.v.cardId, 'holofoil'); // lo que lee el cotizador público y la pieza propia
    expect(info!.frozen).toBe(true);
    expect(info!.buyAnchorUsdCents ?? 0).toBeLessThanOrEqual(6000);
    expect(info!.sellOwnAnchorUsdCents ?? 0).toBeLessThanOrEqual(6000);
    const deps = { prisma: h.prisma, settings: h.app.get(SettingsService) };
    expect(await evidenceEmittedUsd(deps, w.v.cardProductId, 'holofoil', 500_000)).toBe(0);
  }

  it('D1(a) PoC EV-S7: `coherente` ayer + salto 60 → 500000 hoy + fusible por conteo, con `on` ⇒ congelada: queda la previa, ancla ≤ ayer, veredicto sospechosa', async () => {
    await mode('on');
    await expectFrozen(await fuseWorld('d1a', { verdict: 'coherente' }, { market: 5000, high: 60 }));
  });

  it('D1(b) `respaldada` ayer con el market FUERA de ±10 % de lo verificado ⇒ igual: congelada', async () => {
    await mode('on');
    await expectFrozen(await fuseWorld('d1b', { verdict: 'respaldada', verifiedUsd: 6000 }, { market: 5000, high: 60 }));
  });

  it('D1(c) control: `respaldada` dentro de memoria (±10 %) ⇒ se hereda y publica el market de hoy', async () => {
    await mode('on');
    const w = await fuseWorld('d1c', { verdict: 'respaldada', verifiedUsd: 6000 }, { market: 62, high: 40 }); // 6200 vs 6000
    await run(w.fx);
    expect((await evRow(w.v.cardProductId, 'holofoil'))!.verdict).toBe('respaldada');
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(6200);
  });

  it('D1(d) control: `sin_respaldo` ayer ⇒ sigue cortada: la referencia es el mid de hoy', async () => {
    await mode('on');
    const w = await fuseWorld('d1d', { verdict: 'sin_respaldo' }, { market: 5000, low: 50, high: 60, mid: 55 });
    await run(w.fx);
    expect((await evRow(w.v.cardProductId, 'holofoil'))!.verdict).toBe('sin_respaldo');
    expect(await refUsd(w.v.cardId, 'holofoil')).toBe(5500);
  });

  it('D1(e) control A12 con `on`: fusible por campos faltantes (high = 0 en todo) ⇒ la fila cortada ayer sigue cortada y 1 alarma', async () => {
    await mode('on');
    const feed: Spec[] = Array.from({ length: 30 }, (_, i) => ({ name: `D1e ${i}`, finish: 'holofoil' as Finish, sub: { sub: 'Holofoil', market: 100 + i, low: 50, mid: 60, high: 0 } }));
    const { fx, made } = await world('d1e', feed);
    for (const [i, m] of made.entries())
      await h.prisma.priceEvidence.create({
        data: {
          cardProductId: m.cardProductId, finish: 'holofoil', lowUsdCents: 5000, midUsdCents: 6000, highUsdCents: 20_000, marketUsdCents: 10_000 + i, verdict: i === 0 ? 'sin_respaldo' : 'coherente',
          verdictSince: dayN(1), capturedDate: dayN(1),
        },
      });
    await run(fx);
    await run(fx);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_FUSE } })).toBe(1);
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('sin_respaldo');
  });

  it('D1(f) `shadow` y `off`: el dinero como hoy (la referencia del salto se escribe tal cual)', async () => {
    for (const m of ['shadow', 'off'] as const) {
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await mode(m);
      const w = await fuseWorld(`d1f${m}`, { verdict: 'coherente' }, { market: 5000, high: 60 });
      await run(w.fx);
      expect(await refUsd(w.v.cardId, 'holofoil')).toBe(500_000);
    }
  });

  // ─── D4 (QA O2): el tope al market, medido de punta a punta ───
  it('D4 A17 fila de corte con mid > market (mid guardado ayer, market de hoy menor) ⇒ lo que el punto único escribe es ≤ market; sin el tope se ve rojo', async () => {
    await mode('on');
    const { made } = await world('d4', [{ name: 'D4 mid alto', finish: 'holofoil', sub: { sub: 'Holofoil', market: 100, low: 10, mid: 400, high: 500 } }]);
    await h.prisma.priceEvidence.create({
      data: { cardProductId: made[0].cardProductId, finish: 'holofoil', lowUsdCents: 1000, midUsdCents: 40_000, highUsdCents: 50_000, marketUsdCents: 90_000, verdict: 'sin_respaldo', verdictSince: dayN(1), capturedDate: dayN(1) },
    });
    const deps = { prisma: h.prisma, settings: h.app.get(SettingsService) };
    expect(await evidenceEmittedUsd(deps, made[0].cardProductId, 'holofoil', 10_000)).toBe(10_000); // mid 40 000 > market 10 000 ⇒ tope
    expect(await evidenceEmittedUsd(deps, made[0].cardProductId, 'holofoil', 90_000)).toBe(40_000); // mid < market ⇒ el mid
  });

  // ─── §EVIDENCIA-L5 criterio 14 (regla 9): el interruptor del dueño le gana al encendido automático ───
  // El orden lo fuerza la prueba (promesa controlada y candado de fila de Postgres), nunca un `sleep`.
  describe('L5 C14 el dueño guarda `off` mientras el job se enciende solo', () => {
    const putOff = () => h.api<Record<string, unknown>>('PUT', '/admin/settings', { token: adminToken, json: { priceEvidenceMode: 'off' } });
    const ownerSetNow = async () => (await h.prisma.configSetting.findUnique({ where: { key: 'price_evidence_owner_set' } }))?.valueJson;
    const promotedRows = () => h.prisma.auditLog.count({ where: { action: AUDIT_PROMOTED } });

    /** Deja el estreno listo para encenderse en la siguiente corrida. */
    async function ready(tag: string) {
      const w = await world(tag, suspects(tag, 2));
      await seedCoverage(dayN(1), w.made, { suspect: { cp: w.made[0].cardProductId } });
      await startMarker(dayN(1));
      await resultMarker(dayN(2), true);
      return w;
    }

    type Audit = NonNullable<Parameters<SettingsService['update']>[2]>;
    /**
     * Detiene UNA de las dos escrituras de `settings.update` (la del job no lleva actor): `before` = antes de abrir su transacción;
     * `inside` = con el modo ya escrito y su asiento hecho, sin confirmar.
     */
    function holdUpdate(who: 'job' | 'owner', where: 'before' | 'inside') {
      const settings = h.app.get(SettingsService);
      const real = settings.update.bind(settings);
      const reached = diferida();
      const gate = diferida();
      const stop = async () => {
        reached.abrir();
        await gate.promesa;
      };
      jest.spyOn(settings, 'update').mockImplementation(async (dto, actor, audit) => {
        if ((actor === undefined ? 'job' : 'owner') !== who) return real(dto, actor, audit);
        if (where === 'before') {
          await stop();
          return real(dto, actor, audit);
        }
        const held: Audit = async (tx, applied, extra) => {
          await audit?.(tx, applied, extra);
          await stop();
        };
        return real(dto, actor, held);
      });
      /** Si la operación termina sin haber pasado por la pausa, la prueba ya no mide nada: revienta. */
      const arrived = (op: Promise<unknown>) =>
        Promise.race([
          reached.promesa,
          op.then(() => {
            throw new Error(`la escritura de «${who}» no pasó por la pausa`);
          }),
        ]);
      return { arrived, release: gate.abrir };
    }

    it('el dueño confirma `off` entre la comprobación del job y su escritura ⇒ queda `off`, sin `AUDIT_PROMOTED`', async () => {
      const { fx } = await ready('l5c14a');
      const hold = holdUpdate('job', 'before');
      const job = run(fx);
      try {
        await hold.arrived(job);
        expect((await putOff()).status).toBe(200);
        expect([await modeNow(), await ownerSetNow()]).toEqual(['off', true]);
      } finally {
        hold.release();
        await job;
      }
      expect([await modeNow(), await promotedRows(), await ownerSetNow()]).toEqual(['off', 0, true]);
    });

    it('el guardado del dueño sigue sin confirmar cuando el job escribe (el job espera la fila) ⇒ queda `off`, sin `AUDIT_PROMOTED`', async () => {
      const { fx } = await ready('l5c14b');
      const hold = holdUpdate('owner', 'inside');
      const owner = putOff();
      let job: Promise<unknown> = Promise.resolve();
      try {
        await hold.arrived(owner);
        job = run(fx);
        await esperarBloqueoDeFila(h.prisma, 'ConfigSetting');
      } finally {
        hold.release();
        await Promise.all([owner, job]);
      }
      expect((await owner).status).toBe(200);
      expect([await modeNow(), await promotedRows(), await ownerSetNow()]).toEqual(['off', 0, true]);
    });

    it('orden inverso: el job escribe primero y el guardado del dueño espera la fila ⇒ queda `off` (el encendido anterior sí consta)', async () => {
      const { fx } = await ready('l5c14c');
      const hold = holdUpdate('job', 'inside');
      const job = run(fx);
      let owner: ReturnType<typeof putOff> | null = null;
      try {
        await hold.arrived(job);
        owner = putOff();
        await esperarBloqueoDeFila(h.prisma, 'ConfigSetting');
      } finally {
        hold.release();
        await Promise.all([job, owner]);
      }
      expect((await owner!).status).toBe(200);
      expect([await modeNow(), await promotedRows(), await ownerSetNow()]).toEqual(['off', 1, true]);
    });
  });
});
