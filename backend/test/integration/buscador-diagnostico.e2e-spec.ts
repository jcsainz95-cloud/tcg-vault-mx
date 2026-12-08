/**
 * buscador-diagnostico.e2e-spec.ts — §BUSCADOR BUS-19: el script de diagnóstico (solo lectura) clasifica C1/C2/C3/I como k/N sobre una BD sembrada.
 */
import { randomBytes } from 'crypto';
import { createWshWorld, WshWorld } from './helpers/wishlist-db';
import { classifyTerm, diagnose } from '../../scripts/buscador-diagnostico-misses';

let w: WshWorld;
const PFX = `dx-${randomBytes(3).toString('hex')}`;
const d = (n: number) => new Date(Date.now() - n * 86_400_000);
// El día de un cero y el día de alta se miden en CDMX (como el script); con UTC el spec fallaba entre las 00:00 y las 06:00 UTC.
const mxDay = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(x);
const day = (n: number) => new Date(`${mxDay(d(n))}T00:00:00.000Z`);

beforeAll(async () => {
  w = await createWshWorld();
  await w.h.prisma.searchNoResultDaily.deleteMany({});
  const card = async (name: string, firstListedDaysAgo: number | null, status: 'listed' | 'in_stock' = 'listed') => {
    const c = await w.h.prisma.card.create({ data: { externalId: `${PFX}-${name}`, setId: w.setId, name, number: '1', availableFinishes: ['normal'] } });
    if (firstListedDaysAgo !== null) {
      const id = await w.piece(c.id, { status });
      await w.h.prisma.inventoryItem.update({ where: { id }, data: { firstListedAt: d(firstListedDaysAgo), createdAt: d(firstListedDaysAgo) } });
    }
  };
  await card('Zorbax', 10); // alta hace 10 d; ceros hace 20 y 15 d ⇒ C1 (+ C3: hoy tiene stock)
  await card('Yumeel', 20); // alta hace 20 d; ceros hace 10 y 5 d con pieza viva ⇒ C2
  await card('Wooplat', 3); // alta hace 3 d; cero hace 3 d (mismo día) ⇒ I
  await card('Vantrim', null); // existe en catálogo sin una sola pieza ⇒ C1
  const miss = (term: string, ago: number[]) => w.h.prisma.searchNoResultDaily.createMany({ data: ago.map((n) => ({ termNormalized: term, day: day(n), people: 2 })) });
  await miss('zorbax', [20, 15]);
  await miss('yumeel', [10, 5]);
  await miss('wooplat', [3]);
  await miss('vantrim', [4]);
  await miss('quillor', [6]); // ni existe en el catálogo ⇒ C1
  await miss('zorbaxx', [20]); // errata de «Zorbax»: el matcher (dentro de la tx READ ONLY) la resuelve
});
afterAll(async () => {
  await w?.h.prisma.searchNoResultDaily.deleteMany({});
  await w?.h.prisma.inventoryItem.deleteMany({ where: { card: { externalId: { startsWith: PFX } } } });
  await w?.h.prisma.card.deleteMany({ where: { externalId: { startsWith: PFX } } });
  await w?.close();
});

describe('classifyTerm (pura)', () => {
  const p = (first: string, liveNow = true, updated = '2099-01-01') => ({ firstListedDay: first, liveNow, updatedDay: updated });
  it('C1 antes del alta; I el mismo día; C2 después con pieza viva; sin pieza ⇒ C1; sin días ⇒ I', () => {
    expect(classifyTerm(['2026-11-01'], [p('2026-11-10')]).klass).toBe('C1');
    expect(classifyTerm(['2026-11-10'], [p('2026-11-10')]).klass).toBe('I');
    expect(classifyTerm(['2026-11-12'], [p('2026-11-10')]).klass).toBe('C2');
    expect(classifyTerm(['2026-11-12'], []).klass).toBe('C1');
    expect(classifyTerm([], [p('2026-11-10')]).klass).toBe('I');
  });
  it('un día con 0 posterior al alta pero con la pieza ya vendida antes ⇒ NO es C2 (ventana sin stock)', () => {
    expect(classifyTerm(['2026-11-20'], [p('2026-11-10', false, '2026-11-15')]).klass).toBe('C1');
  });
});

describe('diagnose sobre BD sembrada (solo lectura)', () => {
  it('BUS-S1: la errata «zorbaxx» queda resuelta a «Zorbax» (matchedName no nulo, sin error del matcher) y se clasifica con las piezas de Zorbax', async () => {
    const r = await diagnose(w.h.prisma, { terms: ['zorbaxx'] });
    expect(r.terms[0]).toMatchObject({ term: 'zorbaxx', matchedName: 'Zorbax', matcherError: false, pieces: 1, klass: 'C1', c3: true });
  });
  it('clasifica los cinco términos y reporta k/N', async () => {
    const before = await w.h.prisma.searchNoResultDaily.count();
    const r = await diagnose(w.h.prisma, { terms: ['zorbax', 'yumeel', 'wooplat', 'vantrim', 'quillor'] });
    const by = Object.fromEntries(r.terms.map((t) => [t.term, t]));
    expect(by.zorbax).toMatchObject({ klass: 'C1', c3: true, sellableNow: 1, missDays: 2 });
    expect(by.yumeel).toMatchObject({ klass: 'C2', c3: true });
    expect(by.yumeel.defectDays).toHaveLength(2);
    expect(by.wooplat).toMatchObject({ klass: 'I', c3: true });
    expect(by.vantrim).toMatchObject({ klass: 'C1', c3: false, pieces: 0 });
    expect(by.quillor).toMatchObject({ klass: 'C1', c3: false });
    expect([r.N, r.C1, r.C2, r.C3, r.I]).toEqual([5, '3/5', '1/5', '3/5', '1/5']);
    expect(await w.h.prisma.searchNoResultDaily.count()).toBe(before); // nada escrito
  });
  it('sin --terms toma los términos con ceros de la ventana', async () => {
    const r = await diagnose(w.h.prisma, { days: 30 });
    expect(r.N).toBe(6);
  });
  it('la transacción es de SOLO LECTURA: una escritura dentro de ella la rechaza Postgres', async () => {
    await expect(
      w.h.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        await tx.searchNoResultDaily.deleteMany({});
      }),
    ).rejects.toThrow();
    expect(await w.h.prisma.searchNoResultDaily.count()).toBeGreaterThan(0);
  });
});
