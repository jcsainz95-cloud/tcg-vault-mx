/**
 * §EVIDENCIA-L5 (docs/API_CONTRACT_EVIDENCIA_L5.md) — `GET /admin/pricing/evidence/health`: criterios 1-4 y supuestos (a)-(c);
 * y criterio 10: el dueño puede salir de `on` (`PUT /admin/settings`) con la evidencia ilegible.
 * «Romper» = `PriceEvidence` renombrada (la rotura de §EVIDENCIA-FALLA). App real contra Postgres real y propio.
 */
import { randomUUID } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { PriceEvidenceService } from '../../src/modules/pricing/price-evidence.service';
import { resetEvidenceSignal } from '../../src/modules/pricing/price-evidence-signal';
import { FakePpt, FakeTcgcsv, Fixture, addProduct, cleanup, newFixture, withFakes } from './helpers/price-evidence-kit';
import { markOwner } from './helpers/spend-db';

jest.setTimeout(120_000);

const AUDIT_ALARM = 'pricing.evidence_alarm';
const URL = '/admin/pricing/evidence/health';
const MODE_KEY = 'price_evidence_mode';
const HOUR = 3_600_000;

type Health = { readFailure: null | { now: boolean; recordedAt: string | null } };

describe('E2E — §EVIDENCIA-L5: la falla al comprobar precios, leída por el panel', () => {
  let h: E2EHarness;
  let evidence: PriceEvidenceService;
  let adminToken = '';
  let adminId = '';
  let prevOwnerId: string | null = null;
  let prevMode: { valueJson: unknown } | null = null;
  const fixtures: Fixture[] = [];

  const mode = async (m: 'off' | 'shadow' | 'on') => {
    await h.prisma.configSetting.upsert({ where: { key: MODE_KEY }, create: { key: MODE_KEY, valueJson: m }, update: { valueJson: m } });
    evidence.resetCache();
  };
  const rename = (from: string, to: string) => h.prisma.$executeRawUnsafe(`ALTER TABLE IF EXISTS "${from}" RENAME TO "${to}"`);
  const breakTable = () => rename('PriceEvidence', 'PriceEvidence_roto');
  const breakAudit = () => rename('AuditLog', 'AuditLog_roto');
  const repair = async () => {
    await rename('PriceEvidence_roto', 'PriceEvidence');
    await rename('AuditLog_roto', 'AuditLog');
    evidence.resetCache();
  };

  const record = async (ageMs: number, entityId = `unreadable:${randomUUID()}`) => {
    const createdAt = new Date(Date.now() - ageMs);
    await h.prisma.auditLog.create({ data: { action: AUDIT_ALARM, entityType: 'PriceEvidence', entityId, createdAt } });
    return createdAt.toISOString();
  };
  const health = (token: string | undefined = adminToken) => h.api<Health>('GET', URL, { token });
  const body = async () => {
    const r = await health();
    expect(r.status).toBe(200);
    return r.body;
  };
  const alarms = () => h.prisma.auditLog.findMany({ where: { action: AUDIT_ALARM } });

  beforeAll(async () => {
    h = await E2EHarness.create(withFakes(new FakeTcgcsv(), new FakePpt()));
    await seedE2E(h.prisma);
    evidence = h.app.get(PriceEvidenceService);
    await repair();
    prevMode = await h.prisma.configSetting.findUnique({ where: { key: MODE_KEY }, select: { valueJson: true } });
    adminToken = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email } })).id;
    prevOwnerId = (await h.prisma.user.findFirst({ where: { isOwner: true }, select: { id: true } }))?.id ?? null;
  });

  beforeEach(async () => {
    await repair();
    await h.prisma.auditLog.deleteMany({ where: { action: AUDIT_ALARM } });
    await h.prisma.priceEvidence.deleteMany({});
    resetEvidenceSignal();
    await markOwner(h, adminId);
    await mode('on');
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await repair();
  });

  afterAll(async () => {
    if (!h) return;
    await repair();
    await h.prisma.auditLog.deleteMany({ where: { action: AUDIT_ALARM } });
    await cleanup(h.prisma, fixtures);
    await markOwner(h, prevOwnerId).catch(() => undefined);
    await h.prisma.configSetting.deleteMany({ where: { key: MODE_KEY } });
    if (prevMode) await h.prisma.configSetting.create({ data: { key: MODE_KEY, valueJson: prevMode.valueJson as never } });
    await h.close();
  });

  // ───────────────────────────── supuestos medidos ─────────────────────────────
  it('supuesto (a): con la tabla rota, `GET /admin/settings` responde 200 y trae `priceEvidenceMode`', async () => {
    await breakTable();
    const r = await h.api<{ priceEvidenceMode?: string }>('GET', '/admin/settings', { token: adminToken });
    expect([r.status, r.body.priceEvidenceMode]).toEqual([200, 'on']);
  });

  it('supuesto (b): la rotura hace lanzar `priceEvidence.findFirst()`', async () => {
    await expect(h.prisma.priceEvidence.findFirst()).resolves.toBeNull();
    await breakTable();
    await expect(h.prisma.priceEvidence.findFirst()).rejects.toThrow();
  });

  it('supuesto (c): con la rotura, `POST /buylist/quote` deja la fila `unreadable:` y `health` la lee', async () => {
    const fx = await newFixture(h.prisma, 'l5');
    fixtures.push(fx);
    const p = await addProduct(h.prisma, fx, `L5 ${randomUUID().slice(0, 6)}`, ['holofoil']);
    await h.prisma.priceReference.create({
      data: {
        cardId: p.cardId, productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil', source: 'tcgcsv_singles', priceMxnCents: 27_900,
        capturedDate: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`), refKind: 'market',
      },
    });
    await breakTable();
    const q = await h.api('POST', '/buylist/quote', { json: { cardId: p.cardId, productType: 'raw', rawCondition: 'NM', finish: 'holofoil' } });
    expect(q.status).toBe(200);
    const rows = await alarms();
    expect(rows.map((r) => r.entityId)).toEqual([`unreadable:${new Date().toISOString().slice(0, 10)}`]);
    expect(await body()).toEqual({ readFailure: { now: true, recordedAt: rows[0].createdAt.toISOString() } });
  });

  // ───────────────────────────── criterio 1 ─────────────────────────────
  it('C1 roto en `on`: 200 con `now=true`, sin registro `recordedAt=null`, y no escribe nada', async () => {
    await breakTable();
    const before = await h.prisma.auditLog.count();
    expect(await body()).toEqual({ readFailure: { now: true, recordedAt: null } });
    expect(await h.prisma.auditLog.count()).toBe(before);
  });

  it('C1 sano y sin registro: `readFailure=null`', async () => {
    expect(await body()).toEqual({ readFailure: null });
  });

  it('regla 1: si falla la bitácora, `recordedAt=null` y nunca 500', async () => {
    await record(HOUR);
    await breakAudit();
    expect(await body()).toEqual({ readFailure: null });
    await breakTable();
    expect(await body()).toEqual({ readFailure: { now: true, recordedAt: null } });
  });

  // ───────────────────────────── criterio 2 ─────────────────────────────
  it.each(['off', 'shadow'] as const)('C2 `%s`, roto y con registro: `null`, sin leer evidencia ni bitácora', async (m) => {
    await record(HOUR);
    await mode(m);
    const probe = jest.spyOn(h.prisma.priceEvidence, 'findFirst');
    const log = jest.spyOn(h.prisma.auditLog, 'findFirst');
    await breakTable();
    expect(await body()).toEqual({ readFailure: null });
    expect([probe.mock.calls.length, log.mock.calls.length]).toEqual([0, 0]);
  });

  // ───────────────────────────── criterio 3 ─────────────────────────────
  it('C3 reparado con registro de hace 1 h: `now=false` con su fecha; con varios, el más nuevo', async () => {
    await record(5 * HOUR);
    const newest = await record(HOUR);
    await record(9 * HOUR);
    expect(await body()).toEqual({ readFailure: { now: false, recordedAt: newest } });
  });

  it('C3 registro de hace 23 h cuenta; de hace 25 h: `null`', async () => {
    await record(25 * HOUR);
    expect(await body()).toEqual({ readFailure: null });
    const recent = await record(23 * HOUR);
    expect(await body()).toEqual({ readFailure: { now: false, recordedAt: recent } });
  });

  it('C3 solo una alarma de otro motivo (misma acción), o `unreadable:` con otra acción: `null`', async () => {
    await record(HOUR, 'fuse:2026-01-01');
    await h.prisma.auditLog.create({ data: { action: 'pricing.evidence_other', entityType: 'PriceEvidence', entityId: `unreadable:${randomUUID()}` } });
    try {
      expect(await body()).toEqual({ readFailure: null });
    } finally {
      await h.prisma.auditLog.deleteMany({ where: { action: 'pricing.evidence_other' } });
    }
  });

  // ───────────────────────────── criterio 4 ─────────────────────────────
  it('C4 solo el dueño: otra `super_admin`, operador y cliente 403; anónimo 401', async () => {
    await breakTable();
    await markOwner(h, null);
    expect((await health()).status).toBe(403);
    await markOwner(h, adminId);
    expect((await health()).status).toBe(200);
    for (const u of [E2E_USERS.operator, E2E_USERS.customer]) {
      expect((await health(await h.login(u.email, u.password))).status).toBe(403);
    }
    expect((await h.api('GET', URL)).status).toBe(401);
  });

  // ───────────────────────────── criterio 13 ─────────────────────────────
  it('C13 falta UNA columna de `PriceEvidence` (la tabla y el `id` siguen): `now=true`', async () => {
    const column = (from: string, to: string) => h.prisma.$executeRawUnsafe(`ALTER TABLE "PriceEvidence" RENAME COLUMN "${from}" TO "${to}"`);
    await column('highUsdCents', 'highUsdCents_roto');
    try {
      await expect(h.prisma.priceEvidence.findFirst({ select: { id: true } })).resolves.toBeNull();
      expect(await body()).toEqual({ readFailure: { now: true, recordedAt: null } });
    } finally {
      await column('highUsdCents_roto', 'highUsdCents');
    }
  });

  it('C13 quien no es dueño recibe 403 SIN que se llegue a probar la lectura de evidencia', async () => {
    const probe = jest.spyOn(h.prisma.priceEvidence, 'findFirst');
    await markOwner(h, null);
    expect((await health()).status).toBe(403);
    for (const u of [E2E_USERS.operator, E2E_USERS.customer]) {
      expect((await health(await h.login(u.email, u.password))).status).toBe(403);
    }
    expect((await h.api('GET', URL)).status).toBe(401);
    expect(probe).not.toHaveBeenCalled();
    await markOwner(h, adminId);
    expect((await health()).status).toBe(200); // control: la sonda sí ve la lectura del dueño
    expect(probe).toHaveBeenCalledTimes(1);
  });

  // ───────────────────────────── criterio 10 ─────────────────────────────
  describe('C10 la salida de `on` no depende de la evidencia', () => {
    const OWNER_SET_KEY = 'price_evidence_owner_set';
    let prevOwnerSet: { valueJson: unknown } | null = null;
    const row = (key: string) => h.prisma.configSetting.findUnique({ where: { key }, select: { valueJson: true } });
    const clearOwnerSet = () => h.prisma.configSetting.deleteMany({ where: { key: OWNER_SET_KEY } });

    beforeAll(async () => {
      prevOwnerSet = await row(OWNER_SET_KEY);
    });
    beforeEach(clearOwnerSet);
    afterAll(async () => {
      await clearOwnerSet();
      if (prevOwnerSet) await h.prisma.configSetting.create({ data: { key: OWNER_SET_KEY, valueJson: prevOwnerSet.valueJson as never } });
    });

    it.each(['off', 'shadow'] as const)('roto en `on`, el dueño guarda `%s`: 200, marca de dueño y `health` `null`', async (target) => {
      await breakTable();
      expect(await body()).toEqual({ readFailure: { now: true, recordedAt: null } });

      const r = await h.api<{ priceEvidenceMode?: string }>('PUT', '/admin/settings', { token: adminToken, json: { priceEvidenceMode: target } });

      expect([r.status, r.body.priceEvidenceMode]).toEqual([200, target]);
      expect((await row(MODE_KEY))?.valueJson).toBe(target);
      expect((await row(OWNER_SET_KEY))?.valueJson).toBe(true);
      expect(await body()).toEqual({ readFailure: null });
    });
  });
});
