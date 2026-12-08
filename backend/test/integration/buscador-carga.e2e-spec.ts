/**
 * buscador-carga.e2e-spec.ts — §BUSCADOR BUS-S2: 120 `search-assist` EN FRÍO y simultáneos sobre especies populares (~300 impresiones, 1/3 con stock)
 * no pueden dejar sin servicio a `/catalog/cards`. Cierre: single-flight por clave, tope global de cálculos simultáneos (503 BUSY_TRY_AGAIN +
 * Retry-After al pasarse) y cubo global por minuto.
 * Mutaciones que deben ponerlo rojo: quitar el tope/la cola acotada; quitar el single-flight; sin Retry-After.
 */
import { randomBytes } from 'crypto';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { CatalogSearchAssistService, SEARCH_ASSIST_MAX_CONCURRENT } from '../../src/modules/catalog/catalog-search-assist.service';

let w: WshWorld;
const PFX = `bcg-${randomBytes(3).toString('hex')}`;
const SPECIES = ['Zorvanit', 'Quelpimon', 'Drazeklu', 'Fompirax'];
const PRINTINGS = 300;

beforeAll(async () => {
  w = await createWshWorld();
  for (const [s, name] of SPECIES.entries()) {
    await w.h.prisma.card.createMany({
      data: Array.from({ length: PRINTINGS }, (_, i) => ({ externalId: `${PFX}-${s}-${i}`, setId: w.setId, name, number: String(i), availableFinishes: ['normal' as const] })),
    });
    const ids = await w.h.prisma.card.findMany({ where: { externalId: { startsWith: `${PFX}-${s}-` } }, select: { id: true }, take: 100 });
    for (const c of ids) await w.piece(c.id);
  }
}, 180_000);
afterAll(async () => {
  await w?.h.prisma.inventoryItem.deleteMany({ where: { card: { externalId: { startsWith: PFX } } } });
  await w?.h.prisma.card.deleteMany({ where: { externalId: { startsWith: PFX } } });
  await w?.close();
}, 120_000);

const ALPHA = 'bcdfghjklmnprstvz'.split('');
// 120 claves DISTINTAS (caché fría): una letra insertada en cada especie ⇒ corrección difusa a una especie popular.
const coldQueries = (n: number): string[] => {
  const out: string[] = [];
  for (let k = 0; out.length < n; k++) {
    const name = SPECIES[k % SPECIES.length].toLowerCase();
    const pos = 1 + (Math.floor(k / SPECIES.length) % (name.length - 1));
    out.push(name.slice(0, pos) + ALPHA[Math.floor(k / (SPECIES.length * (name.length - 1))) % ALPHA.length] + name.slice(pos));
  }
  return [...new Set(out)];
};
const cards = async () => {
  const t0 = process.hrtime.bigint();
  const r = await w.h.api('GET', '/catalog/cards?limit=20');
  expect(r.status).toBe(200);
  return Number(process.hrtime.bigint() - t0) / 1e6;
};
const pct = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(p * xs.length) - 1)];

describe('BUS-S2 — carga fría de search-assist vs /catalog/cards', () => {
  it('120 llamadas frías simultáneas: /catalog/cards p95 cerca de la base; el exceso responde 503 + Retry-After; nunca 5xx distinto', async () => {
    const base: number[] = [];
    for (let i = 0; i < 15; i++) base.push(await cards());
    const qs = coldQueries(120);
    expect(qs.length).toBe(120);
    const under: number[] = [];
    let stop = false;
    const prober = (async () => {
      while (!stop) {
        under.push(await cards());
        await new Promise((r) => setTimeout(r, 10));
      }
    })();
    const t0 = Date.now();
    const rs = await Promise.all(qs.map((q) => w.h.api('GET', `/catalog/search-assist?q=${encodeURIComponent(q)}`)));
    const total = Date.now() - t0;
    stop = true;
    await prober;
    const codes: Record<number, number> = {};
    for (const r of rs) codes[r.status] = (codes[r.status] ?? 0) + 1;
    // eslint-disable-next-line no-console
    console.log(`BUS-S2 cap=${SEARCH_ASSIST_MAX_CONCURRENT} base p95=${pct(base, 0.95).toFixed(0)}ms bajo carga N=${under.length} p50=${pct(under, 0.5).toFixed(0)} p95=${pct(under, 0.95).toFixed(0)} max=${Math.max(...under).toFixed(0)}ms total=${total}ms codigos=${JSON.stringify(codes)}`);
    for (const r of rs) expect([200, 503]).toContain(r.status);
    for (const r of rs.filter((x) => x.status === 503)) {
      expect((r.body as any).error.code).toBe('BUSY_TRY_AGAIN');
      expect(String(r.headers?.['retry-after'])).toMatch(/^\d+$/);
    }
    expect(rs.filter((r) => r.status === 200).length).toBeGreaterThan(0);
    expect(pct(under, 0.95)).toBeLessThanOrEqual(Math.max(300, pct(base, 0.95) * 4));
  }, 120_000);

  it('single-flight: 30 peticiones idénticas simultáneas comparten UN cálculo', async () => {
    const svc = w.h.app.get(CatalogSearchAssistService);
    const spy = jest.spyOn(svc as any, 'compute');
    const q = 'zorvanitt';
    const rs = await Promise.all(Array.from({ length: 30 }, () => svc.assist(q, Date.now() + 10 * 60_000)));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(new Set(rs.map((r) => JSON.stringify(r))).size).toBe(1);
    spy.mockRestore();
  });
});
