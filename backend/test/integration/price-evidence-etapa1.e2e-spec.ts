/**
 * price-evidence-etapa1.e2e-spec.ts — 💰 §PRECIO-EVIDENCIA L1, ETAPA 1 «evidencia y veredicto» (API_CONTRACT_PRECIO_EVIDENCIA §6) contra Postgres REAL y la
 * app: el barrido real (`PriceIngestService.ingestSetByExternalId` → proveedor TCGCSV → regla de evidencia → `PriceReference`) con TCGCSV, PPT y TCGdex
 * SIMULADOS (0 créditos). En esta etapa NINGÚN precio cambia: `shadow` registra el veredicto y deja las filas como hoy (A10).
 *  A1/A2/A3 (veredictos con las cifras reales) · A4 (PPT caído/429, memoria) · A9 (≤ 300 consultas) · A10 (hash de tablas) · A12 (fusible) · PE-14 · PE-15.
 */
import { randomUUID } from 'crypto';
import { Finish, Role } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { seedE2E } from '../../prisma/seed-e2e';
import { markOwner } from './helpers/spend-db';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';
import { PriceEvidenceService, AUDIT_FUSE, AUDIT_RUN } from '../../src/modules/pricing/price-evidence.service';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';
import { FakePpt, FakeTcgcsv, FeedItem, Fixture, addProduct, cleanup, hashPriceTables, newFixture, withFakes } from './helpers/price-evidence-kit';

jest.setTimeout(180_000);

const FX = { rate: 20, bufferPct: 0 };

describe('E2E — §PRECIO-EVIDENCIA L1 etapa 1: evidencia y veredicto (shadow, 0 cambios de precio)', () => {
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
  const today = new Date().toISOString().slice(0, 10);

  async function setting(key: string, value: unknown): Promise<void> {
    await h.prisma.configSetting.upsert({ where: { key }, create: { key, valueJson: value as never }, update: { valueJson: value as never } });
    evidence.resetCache();
  }
  const mode = (m: 'off' | 'shadow' | 'on') => setting('price_evidence_mode', m);

  /** Un set con N productos del feed. Devuelve el fixture y los ids. */
  async function world(tag: string, feed: { name: string; finish: Finish; sub: FeedItem['subs'][number]; sales?: [string, number, number][] }[]) {
    const fx = await newFixture(h.prisma, tag);
    fixtures.push(fx);
    const items: FeedItem[] = [];
    const made: { cardId: string; cardProductId: string; productId: number; finish: Finish }[] = [];
    for (const f of feed) {
      const p = await addProduct(h.prisma, fx, f.name, [f.finish]);
      items.push({ productId: p.productId, name: f.name, number: p.number, subs: [f.sub] });
      if (f.sales) ppt.history.set(p.productId, { [f.sub.sub]: f.sales.map(([date, market, volume]) => ({ date, market, volume })) });
      made.push({ cardId: p.cardId, cardProductId: p.cardProductId, productId: p.productId, finish: f.finish });
    }
    tcgcsv.set(fx.groupId, items);
    return { fx, made };
  }
  const run = (fx: Fixture) => ingest.ingestSetByExternalId(fx.setExternalId, FX);
  const evRow = (cardProductId: string, finish: Finish) => h.prisma.priceEvidence.findUnique({ where: { cardProductId_finish: { cardProductId, finish } } });
  const refUsd = async (cardId: string, finish: Finish) =>
    (await h.prisma.priceReference.findFirst({ where: { cardId, finish, source: 'tcgcsv_singles' }, orderBy: { capturedDate: 'desc' } }))?.priceUsdCents ?? null;
  /** Días recientes dentro de los 90 días de la historia. */
  const d = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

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
    await setting('thin_market_sell_policy', 'listado');
    await setting('ppt_evidence_daily_credits', 900);
    await setting('price_evidence_max_suspects', 150);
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
    await setting('thin_market_sell_policy', 'listado');
    await setting('ppt_evidence_daily_credits', 900);
    await setting('price_evidence_max_suspects', 150);
  });

  afterAll(async () => {
    if (h) {
      await markOwner(h, prevOwnerId);
      await h.prisma.priceEvidence.deleteMany({});
      await h.prisma.auditLog.deleteMany({ where: { action: { startsWith: 'pricing.evidence_' } } });
      await cleanup(h.prisma, fixtures);
      if (prevMode === null) await h.prisma.configSetting.deleteMany({ where: { key: 'price_evidence_mode' } });
      else if (prevMode) {
        const valueJson = prevMode.valueJson as never;
        await h.prisma.configSetting.upsert({ where: { key: 'price_evidence_mode' }, update: { valueJson }, create: { key: 'price_evidence_mode', valueJson } });
      }
      await h.close();
    }
  });

  // ─────────────────────────────────────────────────────────────────────────────────────────

  it('A1 (veredicto) Umbreon H29 holofoil: 3850/749.40/749.40/749.40, ventas NM 3850 y 2120 ⇒ sin_respaldo; mid 749.40; compra ≤ mid; venta propia 749.40 (listado) o 3850 (alto); una llamada con `tcgPlayerId`', async () => {
    const { fx, made } = await world('a1', [
      { name: 'Umbreon H29', finish: 'holofoil', sub: { sub: 'Holofoil', market: 3850, low: 749.4, mid: 749.4, high: 749.4 }, sales: [[d(20), 3850, 1], [d(40), 2120, 1]] },
    ]);
    const u = made[0];
    await run(fx);
    const r = await evRow(u.cardProductId, 'holofoil');
    expect(r).toMatchObject({ verdict: 'sin_respaldo', marketUsdCents: 385_000, midUsdCents: 74_940, lowUsdCents: 74_940, highUsdCents: 74_940, nmSales90: 2, salesMaxUsdCents: 385_000 });
    expect(r!.buyAnchorUsdCents).toBeLessThanOrEqual(74_940);
    expect(r!.buyAnchorUsdCents).toBe(74_940); // 2 ventas < 3 ⇒ sin mediana ⇒ mid
    expect(r!.sellOwnAnchorUsdCents).toBe(74_940); // `listado`
    expect(ppt.calls).toHaveLength(1);
    expect(ppt.calls[0].query).toMatchObject({ tcgPlayerId: String(u.productId) });
    expect(Object.keys(ppt.calls[0].query)).not.toContain('tcgplayerId');
    // política `alto`: max(mid, venta NM más alta), tope market
    await setting('thin_market_sell_policy', 'alto');
    await h.prisma.priceEvidence.deleteMany({});
    await run(fx);
    expect((await evRow(u.cardProductId, 'holofoil'))!.sellOwnAnchorUsdCents).toBe(385_000);
    // etapa 1: NINGÚN precio cambia, el market sigue siendo lo que se escribe
    expect(await refUsd(u.cardId, 'holofoil')).toBe(385_000);
  });

  it('A2 Gyarados LC holofoil y Mewtwo pgo-31: coherentes, 0 consultas y 0 centavos de cambio; Gyarados LC reverse: mercado_bajo (sin cambio, sale en la exposición)', async () => {
    const { fx, made } = await world('a2', [
      { name: 'Gyarados LC', finish: 'holofoil', sub: { sub: 'Holofoil', market: 51.48, low: 36.08, mid: 74.8, high: 301 } },
      { name: 'Gyarados LC rev', finish: 'reverse_holo', sub: { sub: 'Reverse Holofoil', market: 522.89, low: 1999, mid: 2199.99, high: 2999 } },
      { name: 'Mewtwo VSTAR pgo-31', finish: 'holofoil', sub: { sub: 'Holofoil', market: 7.9, low: 5, mid: 9.26, high: 199.99 } },
    ]);
    await run(fx);
    expect(ppt.calls).toHaveLength(0);
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('coherente');
    expect((await evRow(made[1].cardProductId, 'reverse_holo'))!.verdict).toBe('mercado_bajo');
    expect((await evRow(made[2].cardProductId, 'holofoil'))!.verdict).toBe('coherente');
    expect(await refUsd(made[0].cardId, 'holofoil')).toBe(5_148);
    expect(await refUsd(made[1].cardId, 'reverse_holo')).toBe(52_289);
    expect(await refUsd(made[2].cardId, 'holofoil')).toBe(790);
    const st = await h.api<{ counts: { mercadoBajo: number; coherente: number } }>('GET', '/admin/pricing/evidence/status', { token: adminToken });
    expect(st.status).toBe(200);
    expect(st.body.counts.mercadoBajo).toBe(1);
    expect(st.body.counts.coherente).toBe(2);
  });

  it('A3 las 7 respaldadas conservan el market y 40 filas normales no cambian un centavo', async () => {
    const feed: Parameters<typeof world>[1] = [];
    for (let i = 0; i < 7; i += 1)
      feed.push({ name: `Respaldada ${i}`, finish: 'holofoil', sub: { sub: 'Holofoil', market: 100 + i, low: 50, mid: 60, high: 60 }, sales: [[d(5), 100 + i, 2], [d(9), 99 + i, 1]] });
    for (let i = 0; i < 40; i += 1) feed.push({ name: `Control ${i}`, finish: 'normal', sub: { sub: 'Normal', market: 1 + i / 10, low: 0.5, mid: 1, high: 20 } });
    const { fx, made } = await world('a3', feed);
    await run(fx);
    for (let i = 0; i < 7; i += 1) {
      expect((await evRow(made[i].cardProductId, 'holofoil'))!.verdict).toBe('respaldada');
      expect(await refUsd(made[i].cardId, 'holofoil')).toBe(Math.round((100 + i) * 100));
    }
    for (let i = 0; i < 40; i += 1) {
      const row = (await evRow(made[7 + i].cardProductId, 'normal'))!;
      expect(row.verdict).toBe('coherente');
      expect(await refUsd(made[7 + i].cardId, 'normal')).toBe(Math.round((1 + i / 10) * 100));
    }
    expect(ppt.calls).toHaveLength(7);
  });

  it('A4 PPT caído (500): la sospechosa queda sin_verificar y NO se cambia ningún precio; PPT que contesta «0 ventas» ⇒ sin_respaldo', async () => {
    const { fx, made } = await world('a4a', [{ name: 'Sospechosa', finish: 'holofoil', sub: { sub: 'Holofoil', market: 3850, low: 749.4, mid: 749.4, high: 749.4 } }]);
    ppt.mode = '500';
    await run(fx);
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('sin_verificar');
    expect(await refUsd(made[0].cardId, 'holofoil')).toBe(385_000);
    ppt.mode = 'ok'; // contesta con el subtipo y SIN ventas ⇒ «0 ventas»
    ppt.history.set(made[0].productId, { Holofoil: [] });
    await h.prisma.priceEvidence.deleteMany({});
    await run(fx);
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('sin_respaldo');
  });

  it('A4 memoria: una respaldada de hace 3 días con el market a ±10 % se conserva SIN reconsultar aunque PPT esté caído; si el market se movió más, se reconsulta', async () => {
    const { fx, made } = await world('a4b', [
      { name: 'Memoria estable', finish: 'holofoil', sub: { sub: 'Holofoil', market: 105, low: 50, mid: 60, high: 60 } },
      { name: 'Memoria movida', finish: 'holofoil', sub: { sub: 'Holofoil', market: 150, low: 50, mid: 60, high: 60 } },
    ]);
    for (const m of made) {
      await h.prisma.priceEvidence.create({
        data: {
          cardProductId: m.cardProductId, finish: 'holofoil', lowUsdCents: 5000, midUsdCents: 6000, highUsdCents: 6000, marketUsdCents: 10_000, verdict: 'respaldada',
          verdictSince: new Date(Date.now() - 3 * 86_400_000), nmSales90: 4, verifiedMarketUsdCents: 10_000, pptCheckedAt: new Date(Date.now() - 3 * 86_400_000),
          capturedDate: new Date(Date.now() - 86_400_000), buyAnchorUsdCents: 10_000, sellOwnAnchorUsdCents: 10_000,
        },
      });
    }
    ppt.mode = '500';
    await run(fx);
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('respaldada');
    expect((await evRow(made[1].cardProductId, 'holofoil'))!.verdict).toBe('sin_verificar');
    expect(ppt.calls.map((c) => c.query['tcgPlayerId'])).toEqual([String(made[1].productId)]);
  });

  it('A4 429: la cuota diaria se agota ⇒ se corta la corrida (≤ 1 llamada) y todas quedan sin_verificar', async () => {
    const { fx, made } = await world('a4c', [
      { name: 'S1', finish: 'holofoil', sub: { sub: 'Holofoil', market: 900, low: 100, mid: 100, high: 100 } },
      { name: 'S2', finish: 'holofoil', sub: { sub: 'Holofoil', market: 800, low: 100, mid: 100, high: 100 } },
    ]);
    ppt.mode = '429';
    await run(fx);
    expect(ppt.calls.length).toBeLessThanOrEqual(1);
    for (const m of made) expect((await evRow(m.cardProductId, 'holofoil'))!.verdict).toBe('sin_verificar');
  });

  it('A9 400 sospechosas ⇒ exactamente 300 consultas (900 créditos); las 100 restantes sin_verificar; nunca toca la reserva del sync', async () => {
    await setting('price_evidence_max_suspects', 1000);
    const feed: Parameters<typeof world>[1] = [];
    for (let i = 0; i < 400; i += 1) feed.push({ name: `Masiva ${i}`, finish: 'holofoil', sub: { sub: 'Holofoil', market: 1000 + i, low: 100, mid: 100, high: 100 }, sales: [] });
    const { fx, made } = await world('a9', feed);
    await run(fx);
    expect(ppt.calls.length).toBe(300);
    const rows = await h.prisma.priceEvidence.findMany({ where: { cardProductId: { in: made.map((m) => m.cardProductId) } } });
    expect(rows.filter((r) => r.verdict === 'sin_respaldo')).toHaveLength(300);
    expect(rows.filter((r) => r.verdict === 'sin_verificar')).toHaveLength(100);
    // el orden es market desc: las 100 sin consulta son las más baratas
    const unchecked = rows.filter((r) => r.verdict === 'sin_verificar').map((r) => r.marketUsdCents);
    expect(Math.max(...unchecked)).toBeLessThan(Math.min(...rows.filter((r) => r.verdict === 'sin_respaldo').map((r) => r.marketUsdCents)));
    // segunda corrida el mismo día: el presupuesto ya está gastado
    ppt.calls = [];
    await run(fx);
    expect(ppt.calls.length).toBe(0);
  });

  it('A9b la reserva del sync existente manda: con 4,600 créditos restantes solo caben 33 consultas', async () => {
    const feed: Parameters<typeof world>[1] = [];
    for (let i = 0; i < 60; i += 1) feed.push({ name: `Reserva ${i}`, finish: 'holofoil', sub: { sub: 'Holofoil', market: 1000 + i, low: 100, mid: 100, high: 100 } });
    const { fx } = await world('a9b', feed);
    ppt.remaining = 4_600;
    await run(fx);
    ppt.remaining = null;
    expect(ppt.calls.length).toBe(33); // (4600 − 4500) / 3
  });

  it('A12 feed con high = 0 en todo: 0 cambios, veredictos de ayer y UNA alarma (PE-14)', async () => {
    const feed: Parameters<typeof world>[1] = [];
    for (let i = 0; i < 30; i += 1) feed.push({ name: `Alta ${i}`, finish: 'holofoil', sub: { sub: 'Holofoil', market: 100 + i, low: 50, mid: 60, high: 0 } });
    const { fx, made } = await world('a12', feed);
    // ayer todas traían low/mid/high y la primera era una respaldada
    for (const [i, m] of made.entries()) {
      await h.prisma.priceEvidence.create({
        data: {
          cardProductId: m.cardProductId, finish: 'holofoil', lowUsdCents: 5000, midUsdCents: 6000, highUsdCents: 20_000, marketUsdCents: 10_000 + i, verdict: i === 0 ? 'respaldada' : 'coherente',
          verdictSince: new Date(Date.now() - 86_400_000), verifiedMarketUsdCents: i === 0 ? 10_000 : null, pptCheckedAt: i === 0 ? new Date(Date.now() - 86_400_000) : null,
          capturedDate: new Date(Date.now() - 86_400_000), nmSales90: i === 0 ? 5 : null,
        },
      });
    }
    await run(fx);
    await run(fx); // la segunda corrida del día no repite la alarma
    expect(ppt.calls).toHaveLength(0);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_FUSE } })).toBe(1);
    expect(sent.filter((m) => m.subject.includes('no se aplicó')).length).toBe(1);
    expect((await evRow(made[0].cardProductId, 'holofoil'))!.verdict).toBe('respaldada');
    for (const m of made) expect(await refUsd(m.cardId, 'holofoil')).not.toBeNull();
    const st = await h.api<{ fuseTripped: boolean }>('GET', '/admin/pricing/evidence/status', { token: adminToken });
    expect(st.body.fuseTripped).toBe(true);
  });

  it('PE-14 más sospechosas que `price_evidence_max_suspects` ⇒ no se aplica veredicto nuevo ese día, 0 consultas, 1 alarma', async () => {
    await setting('price_evidence_max_suspects', 3);
    const feed: Parameters<typeof world>[1] = [];
    for (let i = 0; i < 5; i += 1) feed.push({ name: `Tope ${i}`, finish: 'holofoil', sub: { sub: 'Holofoil', market: 900 + i, low: 100, mid: 100, high: 100 } });
    const { fx, made } = await world('pe14', feed);
    await run(fx);
    expect(ppt.calls).toHaveLength(0);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_FUSE } })).toBe(1);
    // PE-14 (B6): el fusible acota a ≤ max veredictos de corte nuevos ese día; el resto queda `sospechosa` (emite market, no corta)
    const verdicts = await Promise.all(made.map(async (m) => (await evRow(m.cardProductId, 'holofoil'))!.verdict));
    expect(verdicts.filter((v) => v === 'sin_verificar' || v === 'sin_respaldo').length).toBeLessThanOrEqual(3);
  });

  it('A10 `shadow` ⇒ el hash de 10 tablas de precio/venta/cotización es IDÉNTICO al de `off` (y solo `shadow` deja PriceEvidence)', async () => {
    const { fx, made } = await world('a10', [
      { name: 'Hash sospechosa', finish: 'holofoil', sub: { sub: 'Holofoil', market: 3850, low: 749.4, mid: 749.4, high: 749.4 }, sales: [[d(3), 3850, 1]] },
      { name: 'Hash control', finish: 'normal', sub: { sub: 'Normal', market: 12.34, low: 10, mid: 12, high: 15 } },
    ]);
    const ids = made.map((m) => m.cardId);
    await mode('off');
    await run(fx);
    const hOff = await hashPriceTables(h.prisma, ids);
    expect(await h.prisma.priceEvidence.count()).toBe(0);
    expect(ppt.calls).toHaveLength(0);
    await h.prisma.priceReference.deleteMany({ where: { cardId: { in: ids } } });
    await mode('shadow');
    await run(fx);
    expect(await hashPriceTables(h.prisma, ids)).toBe(hOff);
    expect(await h.prisma.priceEvidence.count()).toBe(2);
    expect(await h.prisma.auditLog.count({ where: { action: AUDIT_RUN } })).toBe(1);
  });

  it('PE-15 interruptor y política: claves exactas, solo el dueño, otro valor ⇒ 422 VALIDATION_ERROR (convención del PUT); los dos topes internos NO se exponen', async () => {
    const put = (json: Record<string, unknown>, token = adminToken) => h.api<Record<string, unknown>>('PUT', '/admin/settings', { token, json });
    expect((await put({ priceEvidenceMode: 'bogus' })).status).toBe(422); // convención del PUT /admin/settings: 422 VALIDATION_ERROR
    expect((await put({ thinMarketSellPolicy: 'medio' })).status).toBe(422);
    expect((await put({ pptEvidenceDailyCredits: 5 })).status).toBe(422); // no se expone
    expect((await put({ priceEvidenceMaxSuspects: 5 })).status).toBe(422);
    const ok = await put({ priceEvidenceMode: 'off', thinMarketSellPolicy: 'alto' });
    expect(ok.status).toBe(200);
    expect(ok.body['priceEvidenceMode']).toBe('off');
    expect(ok.body['thinMarketSellPolicy']).toBe('alto');
    expect(await evidence.mode()).toBe('off');
    expect(await evidence.sellPolicy()).toBe('alto');
    const all = await h.api<Record<string, unknown>>('GET', '/admin/settings', { token: adminToken });
    expect(Object.keys(all.body)).not.toContain('pptEvidenceDailyCredits');
    // una cuenta que NO es el dueño: 403 con el valor distinto; y el estado también le está vedado
    await markOwner(h, null);
    const denied = await put({ priceEvidenceMode: 'shadow' });
    expect(denied.status).toBe(403);
    expect((await h.api('GET', '/admin/pricing/evidence/status', { token: adminToken })).status).toBe(403);
    await markOwner(h, adminId);
    const custToken = await h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
    expect((await h.api('GET', '/admin/pricing/evidence/status', { token: custToken })).status).toBe(403);
    expect((await h.api('GET', '/admin/pricing/evidence/status')).status).toBe(401);
  });

  it('PE-15 el estado trae EXACTAMENTE el DTO: { mode, sellPolicy, shadowRuns, lastRunAt, counts, wouldChange, fuseTripped }', async () => {
    const { fx } = await world('dto', [
      { name: 'DTO sospechosa', finish: 'holofoil', sub: { sub: 'Holofoil', market: 3850, low: 749.4, mid: 749.4, high: 749.4 }, sales: [] },
      { name: 'DTO control', finish: 'normal', sub: { sub: 'Normal', market: 12.34, low: 10, mid: 12, high: 15 } },
    ]);
    const empty = await h.api<Record<string, unknown>>('GET', '/admin/pricing/evidence/status', { token: adminToken });
    expect(empty.body).toEqual({ mode: 'shadow', sellPolicy: 'listado', shadowRuns: 0, lastRunAt: null, counts: { coherente: 0, respaldada: 0, sinRespaldo: 0, sinVerificar: 0, mercadoBajo: 0 }, wouldChange: 0, fuseTripped: false, autoPromotion: 'disabled' });
    await run(fx);
    const st = await h.api<Record<string, unknown>>('GET', '/admin/pricing/evidence/status', { token: adminToken });
    expect(Object.keys(st.body).sort()).toEqual(['autoPromotion', 'counts', 'fuseTripped', 'lastRunAt', 'mode', 'sellPolicy', 'shadowRuns', 'wouldChange']);
    expect(st.body['counts']).toEqual({ coherente: 1, respaldada: 0, sinRespaldo: 1, sinVerificar: 0, mercadoBajo: 0 });
    expect(st.body['wouldChange']).toBe(1);
    expect(st.body['shadowRuns']).toBe(0); // PE-15 (B5): corridas COMPLETAS que cuentan; la de hoy aún no se cierra
    expect(typeof st.body['lastRunAt']).toBe('string');
    expect(new Date(st.body['lastRunAt'] as string).toISOString()).toBe(st.body['lastRunAt']);
    void today;
    void randomUUID;
    void Role;
  });
});
