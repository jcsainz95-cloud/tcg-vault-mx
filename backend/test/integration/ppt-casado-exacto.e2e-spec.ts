/**
 * ppt-casado-exacto.e2e-spec.ts — §PPT-MEMORIA-TECHO Lote 1 (PPT-1/3/4) contra Postgres REAL.
 * Propiedad: backend.
 *
 * Los unitarios mockean Prisma: no pueden cachar una consulta mal formada (`card: { setId }` sobre
 * `CardProduct`, el enum `kind`, `tcgplayerId` como texto). Aquí el casado EXACTO corre contra el
 * esquema real con el caso «Prismatic ×55» (3 entradas, MISMO número y MISMA impresión).
 * Sin Redis/S3: se instancia solo `PriceIngestService` con la `PrismaClient` real; datos propios y limpiados.
 */
import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { PriceIngestService } from '../../src/modules/pricing/price-ingest.service';

describe('E2E — PPT-1 casado exacto por tcgPlayerId (Postgres real)', () => {
  const prisma = new PrismaClient();
  const tag = randomUUID().slice(0, 8);
  const setId = `ppt1-set-${tag}`;
  const otherSetId = `ppt1-other-${tag}`;
  const base = 980000000 + Math.floor(Math.random() * 9000000);
  const ids = { arch: `ppt1-a-${tag}`, ball: `ppt1-b-${tag}`, master: `ppt1-m-${tag}`, noLink: `ppt1-n-${tag}`, anchor: `ppt1-c-${tag}`, stamped: `ppt1-s-${tag}`, foreign: `ppt1-f-${tag}` };
  const pid = { arch: base, ball: base + 1, master: base + 2, deck: base + 3, anchor: base + 4, foreign: base + 5 };

  beforeAll(async () => {
    await prisma.cardSet.createMany({
      data: [
        { id: setId, externalId: `ppt1-ext-${tag}`, name: 'PPT1', releaseDate: '2025/01/17' },
        { id: otherSetId, externalId: `ppt1-oext-${tag}`, name: 'PPT1 otro', releaseDate: '2025/01/17' },
      ],
    });
    const mk = (id: string, setId_: string, extra: Record<string, unknown> = {}) => ({
      id, externalId: `ext-${id}`, setId: setId_, name: id, number: '070/131', ...extra,
    });
    await prisma.card.createMany({
      data: [
        mk(ids.arch, setId), mk(ids.ball, setId), mk(ids.master, setId),
        mk(ids.noLink, setId), // MISMO número, sin producto ni ancla: el fallback viejo la habría tomado
        mk(ids.anchor, setId, { tcgplayerId: String(pid.anchor) }),
        mk(ids.stamped, setId),
        mk(ids.foreign, otherSetId),
      ],
    });
    await prisma.cardProduct.createMany({
      data: [
        { id: `cp-${ids.arch}`, cardId: ids.arch, tcgplayerProductId: pid.arch, kind: 'set_base', name: 'a' },
        { id: `cp-${ids.ball}`, cardId: ids.ball, tcgplayerProductId: pid.ball, kind: 'set_base', name: 'b' },
        { id: `cp-${ids.master}`, cardId: ids.master, tcgplayerProductId: pid.master, kind: 'set_base', name: 'm' },
        { id: `cp-${ids.stamped}`, cardId: ids.stamped, tcgplayerProductId: pid.deck, kind: 'deck_exclusive', name: 'd' },
        { id: `cp-${ids.foreign}`, cardId: ids.foreign, tcgplayerProductId: pid.foreign, kind: 'set_base', name: 'f' },
      ],
    });
  });

  afterAll(async () => {
    const cardIds = Object.values(ids);
    await prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
    await prisma.card.deleteMany({ where: { id: { in: cardIds } } });
    await prisma.cardSet.deleteMany({ where: { id: { in: [setId, otherSetId] } } });
    await prisma.$disconnect();
  });

  const row = (tcgPlayerId: number | null, marketCents: number, extra: Record<string, unknown> = {}) => ({
    externalId: `mongo-${tcgPlayerId}`, tcgPlayerId, setExternalId: 'x', number: '070/131',
    finish: 'holofoil', marketCents, currency: 'USD', finishAliasVerified: true, ...extra,
  });

  it('Prismatic ×55: cada entrada toma SOLO su carta; sin enlace / otro set / no set_base / no-NM ⇒ no toman dato', async () => {
    const rows = [
      row(pid.arch, 16), row(pid.ball, 32), row(pid.master, 527),
      row(pid.anchor, 700),            // ancla Card.tcgplayerId (sin CardProduct) ⇒ SÍ
      row(pid.deck, 999),              // producto deck_exclusive ⇒ NO (no es el precio de la carta base)
      row(pid.foreign, 888),           // producto de OTRO set ⇒ NO
      row(base + 999, 555),            // sin ningún enlace ⇒ NO (aunque el número case con 4 cartas)
      row(null, 444),                  // sin tcgPlayerId ⇒ NO
      row(pid.arch, 18, { finish: 'reverse_holo', nonNm: true }), // no-NM ⇒ contada, NO persistida
    ];
    const provider = {
      source: 'pokemonpricetracker',
      fetchPricesForSet: jest.fn(async () => ({ rows, fetchedRaw: rows.length, skipped: 0, requestOk: true })),
    };
    const writes: Array<[string, string, number]> = [];
    const pricing = { persistMarketReference: jest.fn(async (c: string, f: string, p: { marketCents: number }) => { writes.push([c, f, p.marketCents]); }) };
    const svc = new PriceIngestService(
      prisma as any, { getString: async () => 'pokemonpricetracker' } as any, pricing as any, provider as any, {} as any,
      { reconcile: async () => 0 } as any, { resolveForSets: async (s: any[]) => new Map(s.map((x) => [x.id, { pptSetId: '1' }])) } as any,
      { get: () => undefined } as any,
    );

    const res = await svc.ingestSet(setId, { rate: 18, bufferPct: 3 });

    expect(writes.sort()).toEqual(
      [[ids.arch, 'holofoil', 16], [ids.ball, 'holofoil', 32], [ids.master, 'holofoil', 527], [ids.anchor, 'holofoil', 700]].sort(),
    );
    expect(res).toMatchObject({ priced: 4, nonNm: 1, unlinked: 4 });
    expect(svc.getSyncStatus()).toMatchObject({ unlinked: 4, nonNm: 1 });
  });
});
