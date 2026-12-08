/**
 * card-show-eventos-migration.e2e-spec.ts — CSE-1.1 [B]: la migración `20261223100000_card_show_eventos` es SOLO ADITIVA.
 * En una transacción que SIEMPRE se deshace: se siembran leads/preinscripciones, se TIRAN las tablas y enums nuevos y se REPITE el SQL
 * de la migración (menos el `ADD VALUE`, que no se puede deshacer). Filas originales idénticas (conteo y suma de control) y el evento
 * legado con sus 2 días existe UNA sola vez, también si sus INSERT se repiten.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2EHarness } from './helpers/e2e-app';

const SQL = readFileSync(join(__dirname, '..', '..', 'prisma', 'migrations', '20261223100000_card_show_eventos', 'migration.sql'), 'utf8');
const ROLLBACK = Symbol('rollback');
const statements = (sql: string): string[] =>
  sql
    .replace(/--.*$/gm, '')
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter(Boolean);

describe('CSE-1.1 — migración aditiva', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await E2EHarness.create();
  });
  afterAll(async () => h?.close());

  it('no modifica ni borra CardShowLead/CardShowPlayerSignup y el evento legado existe una sola vez', async () => {
    const all = statements(SQL).filter((s) => !/^ALTER TYPE .* ADD VALUE/i.test(s));
    expect(all.some((s) => /^(DROP|DELETE|UPDATE|TRUNCATE)\b/i.test(s) || /^ALTER TABLE "CardShow(Lead|PlayerSignup)"/i.test(s))).toBe(false);
    const tables = [...SQL.matchAll(/^CREATE TABLE "(\w+)"/gm)].map((m) => m[1]);
    const enums = [...SQL.matchAll(/^CREATE TYPE "(\w+)"/gm)].map((m) => m[1]);
    expect(tables.length).toBeGreaterThanOrEqual(14);
    try {
      await h.prisma.$transaction(async (tx) => {
        await tx.cardShowLead.create({ data: { type: 'visitor', name: 'MIG', email: 'mig-1@cse1.local', mailboxHmac: 'mig-1', consentAt: new Date(), privacyVersion: 'x', source: 'cta_hero', createdAt: new Date('2026-09-01T00:00:00Z') } });
        await tx.cardShowPlayerSignup.create({ data: { day: 'sat', game: 'shardbugs', playerName: 'MIG', email: 'mig-2@cse1.local', mailboxHmac: 'mig-2', isMinor: false, consentAt: new Date(), privacyVersion: 'x' } });
        const check = async () =>
          (
            await tx.$queryRaw<{ n: bigint; a: string; b: string }[]>`
              SELECT (SELECT count(*) FROM "CardShowLead") + (SELECT count(*) FROM "CardShowPlayerSignup") AS n,
                     (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM "CardShowLead" t) AS a,
                     (SELECT md5(COALESCE(string_agg(t::text, '|' ORDER BY t.id), '')) FROM "CardShowPlayerSignup" t) AS b`
          )[0];
        const before = await check();
        for (const t of tables) await tx.$executeRawUnsafe(`DROP TABLE IF EXISTS "${t}" CASCADE`);
        for (const e of enums) await tx.$executeRawUnsafe(`DROP TYPE IF EXISTS "${e}" CASCADE`);
        for (const s of all) await tx.$executeRawUnsafe(s);
        const after = await check();
        expect(String(after.n)).toBe(String(before.n));
        expect(after.a).toBe(before.a);
        expect(after.b).toBe(before.b);
        const ev = await tx.$queryRaw<{ id: string; isLegacy: boolean; announceAt: Date }[]>`SELECT id, "isLegacy", "announceAt" FROM "CardShowEvent" WHERE slug = '2026-12'`;
        expect(ev).toHaveLength(1);
        expect(ev[0].isLegacy).toBe(true);
        expect(ev[0].announceAt.getTime()).toBeLessThan(Date.parse('2026-09-01T00:00:00Z')); // antes del primer registro
        expect(await tx.cardShowEventDay.count({ where: { eventId: ev[0].id } })).toBe(2);
        // repetir los INSERT del evento legado no duplica nada
        for (const s of all.filter((x) => /^INSERT INTO "CardShowEvent(Day)?"/i.test(x))) await tx.$executeRawUnsafe(s);
        expect(await tx.cardShowEvent.count({ where: { slug: '2026-12' } })).toBe(1);
        expect(await tx.cardShowEventDay.count({ where: { eventId: ev[0].id } })).toBe(2);
        // la migración no creó contactos
        expect(await tx.cardShowContact.count()).toBe(0);
        throw ROLLBACK;
      });
    } catch (e) {
      if (e !== ROLLBACK) throw e;
    }
    // la base real sigue con su evento legado
    expect(await h.prisma.cardShowEvent.count({ where: { slug: '2026-12', isLegacy: true } })).toBe(1);
  });
});
