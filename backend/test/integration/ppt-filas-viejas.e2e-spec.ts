/**
 * ppt-filas-viejas.e2e-spec.ts — §PPT-22 (Lote 1b) contra Postgres REAL. Propiedad: backend.
 *
 * Una `PriceReference` de fuente PPT de una carta SIN enlace, o con enlace pero más vieja que la frescura
 * vigente, NO cotiza (ni, por tanto, llega a una oferta de buylist: `buylist.service` lee con `getReference`).
 * Sin otra fuente ⇒ «pendiente». No se borra nada. Solo `PricingService` + Prisma real (sin Redis/S3).
 */
import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { PricingService, isPptLinkAnchor, pptUnlinkedCardIds, pptStaleOrUnlinkedWhere, pptFreshnessCutoffDay } from '../../src/modules/pricing/pricing.service';
import { SettingsService } from '../../src/modules/settings/settings.service';
import { SetValueService } from '../../src/modules/catalog/set-value.service';
import { SupplySuggestService } from '../../src/modules/supply/supply-suggest.service';
import { SupplyPricingService } from '../../src/modules/supply/supply-pricing.service';

describe('E2E — PPT-22 lector de respaldo ignora PPT sin enlace / vieja (Postgres real)', () => {
  const prisma = new PrismaClient();
  const tag = randomUUID().slice(0, 8);
  const setId = `ppt22-set-${tag}`;
  const id = (k: string) => `ppt22-${k}-${tag}`;
  const day = (offset: number) => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + offset));
  const base = 970000000 + Math.floor(Math.random() * 9000000);

  const pricing = () =>
    new PricingService(prisma as any, new SettingsService(prisma as any), { snapshot: async () => null } as any, {} as any, {} as any, {} as any);

  beforeAll(async () => {
    await prisma.cardSet.create({ data: { id: setId, externalId: `ppt22-ext-${tag}`, name: 'PPT22', releaseDate: '2025/01/17' } });
    const mk = (k: string, extra: Record<string, unknown> = {}) => ({ id: id(k), externalId: `ext-${id(k)}`, setId, name: k, number: k, ...extra });
    await prisma.card.createMany({
      data: [
        mk('sinenlace'), mk('sinenlace-tcgdex'),
        mk('ancla-fresca', { tcgplayerId: String(base) }), mk('ancla-vieja', { tcgplayerId: String(base + 1) }),
        mk('ancla-8', { tcgplayerId: String(base + 10) }), mk('ancla-30', { tcgplayerId: String(base + 11) }),
        mk('producto-fresca'), mk('salto-sinenlace'),
      ],
    });
    await prisma.cardProduct.create({ data: { id: `cp-${id('producto-fresca')}`, cardId: id('producto-fresca'), tcgplayerProductId: base + 2, kind: 'set_base', name: 'x' } });
    const row = (k: string, source: string, cents: number, offset: number) => ({
      id: randomUUID(), cardId: id(k), productType: 'raw' as const, gradeKey: 'raw:NM', finish: 'normal' as const,
      source: source as any, priceMxnCents: cents, capturedDate: day(offset),
    });
    await prisma.priceReference.createMany({
      data: [
        row('sinenlace', 'pokemonpricetracker', 100_00, 0),          // fresca pero SIN enlace
        row('sinenlace-tcgdex', 'pokemonpricetracker', 999_00, 0),    // sin enlace + otra fuente que sí cotiza
        row('sinenlace-tcgdex', 'tcgdex', 120_00, 0),
        row('ancla-fresca', 'pokemonpricetracker', 200_00, 0),
        row('ancla-8', 'pokemonpricetracker', 308_00, -8),            // banda 8-30: SÍ cotiza (candado de la ventana: 30→7 ⇒ rojo)
        row('ancla-30', 'pokemonpricetracker', 330_00, -30),          // borde inclusivo: SÍ cotiza
        row('ancla-vieja', 'pokemonpricetracker', 300_00, -31),       // con enlace pero vieja (> 30 días, PPT_LINKED_FRESHNESS_DAYS)
        row('producto-fresca', 'pokemonpricetracker', 400_00, -1),
        row('salto-sinenlace', 'tcgdex', 100_00, -1),                 // base honesta de ayer
        row('salto-sinenlace', 'pokemonpricetracker', 500_00, 0),     // PPT sin enlace hoy (×5): NO debe fabricar un salto
      ],
    });
  });

  afterAll(async () => {
    const cardIds = ['sinenlace', 'sinenlace-tcgdex', 'ancla-fresca', 'ancla-vieja', 'ancla-8', 'ancla-30', 'producto-fresca', 'salto-sinenlace'].map(id);
    await prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
    await prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await prisma.cardSet.deleteMany({ where: { id: setId } });
    await prisma.$disconnect();
  });

  const ref = (k: string) => pricing().getReference(id(k), 'raw', 'raw:NM', 'normal');

  it('⭐ fila PPT de carta SIN enlace no cotiza (pendiente) — tampoco llega a buylist, que lee con getReference', async () => {
    expect((await ref('sinenlace')).status).toBe('pending');
  });

  it('con otra fuente, la carta sin enlace cotiza por ELLA (nunca por la PPT de 999)', async () => {
    const r = await ref('sinenlace-tcgdex');
    expect(r.status).toBe('priced');
    expect(r.referenceMxnCents).toBe(120_00);
  });

  it('con enlace: fresca (ancla o producto set_base) cotiza; vieja (> frescura vigente) no', async () => {
    expect((await ref('ancla-fresca')).referenceMxnCents).toBe(200_00);
    expect((await ref('producto-fresca')).referenceMxnCents).toBe(400_00);
    expect((await ref('ancla-vieja')).status).toBe('pending');
    expect((await ref('ancla-8')).referenceMxnCents).toBe(308_00);
    expect((await ref('ancla-30')).referenceMxnCents).toBe(330_00);
  });

  it('no se borra nada: las 8 filas siguen en la BD', async () => {
    const n = await prisma.priceReference.count({ where: { cardId: { in: ['sinenlace', 'sinenlace-tcgdex', 'ancla-fresca', 'ancla-vieja', 'producto-fresca', 'salto-sinenlace'].map(id) } } });
    expect(n).toBe(8);
  });

  it('⭐ PPT-22 valor del set: la fila PPT sin enlace / vieja NO suma; las frescas con enlace sí', async () => {
    const svc = new SetValueService(prisma as any, { get: () => undefined } as any, pricing());
    const v = await svc.computeSetValue(setId);
    // cuentan: ancla-8 (308), ancla-30 (330), sinenlace-tcgdex (tcgdex 120), ancla-fresca (200), producto-fresca (400), salto-sinenlace (tcgdex 100 de ayer)
    expect(v.pricedCardCount).toBe(6);
    expect(v.totalValueMxnCents).toBe(120_00 + 200_00 + 400_00 + 100_00 + 308_00 + 330_00);
  });

  it('⭐ PPT-22 supply: una PPT sin enlace de hoy (×5) no fabrica un salto contra la captura honesta de ayer', async () => {
    const svc = new SupplySuggestService(prisma as any, new SupplyPricingService(pricing()));
    const jumps: Set<string> = await (svc as any).marketJumps([{ cardId: id('salto-sinenlace'), finish: 'normal' }], new Date());
    expect(jumps.size).toBe(0);
  });

  it('⭐ acabados con precio (getPricedRawFinishesBatch): PPT sin enlace / vieja no «muestra» un acabado; fresca con enlace sí', async () => {
    const m = await pricing().getPricedRawFinishesBatch([id('sinenlace'), id('ancla-fresca'), id('ancla-vieja'), id('sinenlace-tcgdex')]);
    expect(m.get(id('sinenlace'))).toBeUndefined();
    expect(m.get(id('ancla-vieja'))).toBeUndefined();
    expect([...(m.get(id('ancla-fresca')) ?? [])]).toEqual(['normal']);
    expect([...(m.get(id('sinenlace-tcgdex')) ?? [])]).toEqual(['normal']); // por tcgdex, no por la PPT de 999
  });

  /**
   * §PPT-22 paridad: UNA definición de «enlace» en SQL (filtro de lectura), Prisma (valor del set / supply) y TS (ingest).
   * Mismos datos ⇒ mismo veredicto, incluidos los bordes que qa/seguridad hallaron (`"0"`, `""`, texto, 2^31).
   */
  it('⭐ paridad SQL ↔ Prisma ↔ TS sobre el MISMO conjunto de anclas (0, vacío, texto, 007, 2^31-1, 2^31, null)', async () => {
    const anchors: Record<string, string | null> = {
      cero: '0', vacio: '', texto: 'abc', ceros007: '007', max: '2147483647', sobre: '2147483648', largo: '99999999999', nulo: null, ok: '12345',
    };
    const pid = (k: string) => `ppt22par-${k}-${tag}`;
    const set2 = `ppt22par-set-${tag}`;
    await prisma.cardSet.create({ data: { id: set2, externalId: `x-${set2}`, name: 'par', releaseDate: '2025/01/17' } });
    try {
      for (const [k, a] of Object.entries(anchors)) {
        await prisma.card.create({ data: { id: pid(k), externalId: `e-${pid(k)}`, setId: set2, name: k, number: k, tcgplayerId: a } });
        await prisma.priceReference.create({ data: { id: randomUUID(), cardId: pid(k), productType: 'raw', gradeKey: 'raw:NM', finish: 'normal', source: 'pokemonpricetracker', priceMxnCents: 100_00, capturedDate: day(0) } });
      }
      const ids = Object.keys(anchors).map(pid);
      const viaSql = new Set((await pricing().getPricedRawFinishesBatch(ids)).keys());          // filtro SQL de lectura
      const unlinked = await pptUnlinkedCardIds(prisma as any, ids);                              // misma SQL de «enlace»
      const viaPrisma = new Set((await prisma.priceReference.findMany({
        where: { AND: [{ cardId: { in: ids } }, pptStaleOrUnlinkedWhere(pptFreshnessCutoffDay(), unlinked)] }, select: { cardId: true },
      })).map((r) => r.cardId));
      const viaTs = new Set(Object.entries(anchors).filter(([, a]) => isPptLinkAnchor(a)).map(([k]) => pid(k)));
      expect([...viaSql].sort()).toEqual([...viaPrisma].sort());
      expect([...viaSql].sort()).toEqual([...viaTs].sort());
      expect([...viaTs].sort()).toEqual(['max', 'ceros007', 'ok'].map(pid).sort());
    } finally {
      const ids = Object.keys(anchors).map(pid);
      await prisma.priceReference.deleteMany({ where: { cardId: { in: ids } } });
      await prisma.card.deleteMany({ where: { id: { in: ids } } });
      await prisma.cardSet.deleteMany({ where: { id: set2 } });
    }
  });
});
