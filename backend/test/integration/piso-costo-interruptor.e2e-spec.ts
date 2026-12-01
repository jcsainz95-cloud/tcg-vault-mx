/**
 * piso-costo-interruptor.e2e-spec.ts — PC-38 (f): el interruptor del freno por costo (`cost_floor_mode`) por `PUT /admin/settings` contra la app REAL y Postgres real.
 *  (a) solo el dueño lo mueve: súper-admin no dueño ⇒ 403 OWNER_ONLY_SETTING y NADA se escribe; operador ⇒ 403 MONEY_OUT_FORBIDDEN; cliente ⇒ 403.
 *  (f) cada cambio real deja UN `AuditLog settings.update` con el valor anterior y el nuevo de `costFloorMode`, escrito en la misma transacción que el dial.
 *  Los 3 estados guardan y se releen. Mismo valor ⇒ sin fila nueva de bitácora con cambio.
 */
import { createSpendWorld, SpendWorld } from './helpers/spend-db';

let w: SpendWorld;
let saved: { valueJson: unknown } | null = null;

beforeAll(async () => {
  w = await createSpendWorld();
  saved = await w.h.prisma.configSetting.findUnique({ where: { key: 'cost_floor_mode' }, select: { valueJson: true } });
  await w.h.prisma.configSetting.upsert({ where: { key: 'cost_floor_mode' }, create: { key: 'cost_floor_mode', valueJson: 'shadow' }, update: { valueJson: 'shadow' } });
});
afterAll(async () => {
  if (w) {
    if (saved) await w.h.prisma.configSetting.update({ where: { key: 'cost_floor_mode' }, data: { valueJson: saved.valueJson as string } });
    else await w.h.prisma.configSetting.deleteMany({ where: { key: 'cost_floor_mode' } });
  }
  await w?.close();
});

const put = (token: string, json: unknown) => w.h.api('PUT', '/admin/settings', { token, json });
const mode = async () => (await w.h.prisma.configSetting.findUnique({ where: { key: 'cost_floor_mode' } }))?.valueJson;

describe('PC-38 (f) — el interruptor del freno: solo el dueño, auditado con valor anterior y nuevo', () => {
  it('los 3 estados guardan, se releen por GET y cada cambio deja UNA fila `settings.update` con anterior y nuevo (N=3 cambios)', async () => {
    let prev = 'shadow';
    for (const next of ['on', 'off', 'shadow'] as const) {
      const t0 = new Date();
      const r = await put(w.owner.token, { costFloorMode: next });
      expect(r.status).toBe(200);
      expect(r.body.costFloorMode).toBe(next);
      expect(await mode()).toBe(next);
      expect((await w.h.api('GET', '/admin/settings', { token: w.owner.token })).body.costFloorMode).toBe(next);
      const logs = await w.h.prisma.auditLog.findMany({ where: { action: 'settings.update', actorUserId: w.owner.id, createdAt: { gte: t0 } } });
      expect(logs.length).toBe(1);
      expect((logs[0].before as Record<string, unknown>).costFloorMode).toBe(prev);
      expect(logs[0].after).toEqual({ costFloorMode: next });
      prev = next;
    }
  });

  it('súper-admin que NO es el dueño ⇒ 403 OWNER_ONLY_SETTING {keys:[costFloorMode]}, el dial no cambia y queda `settings.owner_only_denied`', async () => {
    const t0 = new Date();
    const r = await put(w.v.token, { costFloorMode: 'on' });
    expect(r.status).toBe(403);
    expect(r.body.error).toMatchObject({ code: 'OWNER_ONLY_SETTING', details: { keys: ['costFloorMode'] } });
    expect(await mode()).toBe('shadow');
    expect(await w.h.prisma.auditLog.count({ where: { action: 'settings.owner_only_denied', actorUserId: w.v.id, createdAt: { gte: t0 } } })).toBe(1);
    expect(await w.h.prisma.auditLog.count({ where: { action: 'settings.update', actorUserId: w.v.id, createdAt: { gte: t0 } } })).toBe(0);
  });

  it('operador y cliente ⇒ 403 y el dial no cambia; un valor fuera de dominio ⇒ 422 (también para el dueño)', async () => {
    expect((await put(w.op.token, { costFloorMode: 'on' })).status).toBe(403);
    expect((await put(w.customer.token, { costFloorMode: 'on' })).status).toBe(403);
    expect(await mode()).toBe('shadow');
    expect((await put(w.owner.token, { costFloorMode: 'encendido' })).status).toBe(422);
    expect(await mode()).toBe('shadow');
  });
});
