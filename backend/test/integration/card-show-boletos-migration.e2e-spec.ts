/**
 * card-show-boletos-migration.e2e-spec.ts — CSB-4 [B] (docs/API_CONTRACT_CARDSHOW_BOLETOS.md §7/§9).
 * En una transacción que SIEMPRE se deshace: se quita lo que añade `20270118000000_card_show_boletos` (= la base como está
 * publicada), se siembran 2 compras y 3 boletos, se REPITE el SQL de la migración y se comparan conteos, sumas y huella de las
 * columnas previas; el siguiente `number` de la secuencia queda tras el mayor existente.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { E2EHarness } from './helpers/e2e-app';

const SQL = readFileSync(join(__dirname, '..', '..', 'prisma', 'migrations', '20270118000000_card_show_boletos', 'migration.sql'), 'utf8');
const ROLLBACK = Symbol('rollback');
const statements = (sql: string): string[] =>
  sql
    .replace(/--.*$/gm, '')
    .split(/;\s*\n/)
    .map((s) => s.trim().replace(/;$/, ''))
    .filter(Boolean);

describe('CSB-4 — migración de boletos: solo aditiva, sin reescribir filas', () => {
  let h: E2EHarness;
  beforeAll(async () => {
    h = await E2EHarness.create();
  });
  afterAll(async () => h?.close());

  it('cero DROP, UPDATE, DELETE, ALTER TYPE o ALTER COLUMN; toda columna NOT NULL añadida trae DEFAULT', () => {
    const all = statements(SQL);
    expect(all.length).toBeGreaterThan(30);
    expect(all.filter((s) => /^(DROP|UPDATE|DELETE|TRUNCATE|INSERT|ALTER TYPE)\b/i.test(s))).toEqual([]);
    expect(all.filter((s) => /\b(DROP (COLUMN|CONSTRAINT|TABLE)|ALTER COLUMN|RENAME)\b/i.test(s))).toEqual([]);
    const added = all.filter((s) => /^ALTER TABLE/i.test(s)).flatMap((s) => s.split('\n').filter((l) => /ADD COLUMN/i.test(l)));
    expect(added.length).toBeGreaterThanOrEqual(12);
    expect(added.filter((l) => /NOT NULL/i.test(l) && !/DEFAULT/i.test(l))).toEqual([]);
  });

  it('§7: el reembolso trae el origen `auto` y la marca de su aviso (sin enviar, 0 intentos, sin próximo intento)', async () => {
    const values = await h.prisma.$queryRaw<{ v: string }[]>`SELECT unnest(enum_range(NULL::"CardShowRefundSource"))::text AS v`;
    expect(values.map((r) => r.v)).toEqual(['cancel', 'yearend', 'manual', 'dispute', 'auto']);
    const cols = await h.prisma.$queryRaw<{ name: string; nullable: string; type: string; dflt: string | null }[]>`
      SELECT column_name AS name, is_nullable AS nullable, data_type AS type, column_default AS dflt FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = 'CardShowRefund' AND column_name LIKE 'notice%' ORDER BY column_name`;
    expect(cols).toEqual([
      { name: 'noticeAttempts', nullable: 'NO', type: 'integer', dflt: '0' },
      { name: 'noticeNextAttemptAt', nullable: 'YES', type: 'timestamp without time zone', dflt: null },
      { name: 'noticeSentAt', nullable: 'YES', type: 'timestamp without time zone', dflt: null },
    ]);
    const [chk] = await h.prisma.$queryRaw<{ def: string }[]>`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'CardShowRefund_notice_attempts_chk'`;
    expect(chk?.def).toContain('"noticeAttempts" >= 0');
  });

  it('con 2 compras y 3 boletos previos: conteos, sumas y columnas previas idénticos; el siguiente number no choca', async () => {
    const tables = [...SQL.matchAll(/^CREATE TABLE "(\w+)"/gm)].map((m) => m[1]);
    const enums = [...SQL.matchAll(/^CREATE TYPE "(\w+)"/gm)].map((m) => m[1]);
    const columns = [...SQL.matchAll(/^ALTER TABLE "(\w+)" ADD COLUMN[\s\S]*?;/gm)].flatMap((m) => [...m[0].matchAll(/ADD COLUMN\s+"(\w+)"/g)].map((c) => [m[1], c[1]]));
    expect(tables).toEqual(['CardShowPassSeason', 'CardShowPass', 'CardShowPassEntry', 'CardShowRefund']);
    try {
      await h.prisma.$transaction(
        async (tx) => {
          // Base «como está publicada»: se quita exactamente lo que esta migración añade.
          for (const t of [...tables].reverse()) await tx.$executeRawUnsafe(`DROP TABLE "${t}" CASCADE`);
          for (const [t, c] of columns) await tx.$executeRawUnsafe(`ALTER TABLE "${t}" DROP COLUMN "${c}" CASCADE`);
          for (const e of enums) await tx.$executeRawUnsafe(`DROP TYPE "${e}"`);
          await tx.$executeRawUnsafe('DROP SEQUENCE "card_show_order_number_seq"');

          await tx.$executeRawUnsafe(`INSERT INTO "CardShowEvent"(id,slug,name,"shortName","venueName","entryPriceCents","updatedAt") VALUES ('csb4-ev','csb4-ev','Prueba','P','Sede',25000,now())`);
          await tx.$executeRawUnsafe(`INSERT INTO "CardShowEventDay"(id,"eventId",date,"opensAt","closesAt") VALUES ('csb4-d','csb4-ev','2027-04-17','10:00','20:00')`);
          await tx.$executeRawUnsafe(
            `INSERT INTO "CardShowTicketOrder"(id,number,"eventId","buyerFirstName","buyerLastName","buyerPhone","buyerEmail","mailboxHmac","totalCents","consentAt","privacyVersion","clientKey","accessTokenHash","updatedAt")
             VALUES ('csb4-o1','CS-900007','csb4-ev','A','B','5500000000','a@csb4.local','h1',50000,now(),'v','csb4-k1','t',now()),
                    ('csb4-o2','CS-900012','csb4-ev','C','D','5500000001','c@csb4.local','h2',25000,now(),'v','csb4-k2','t',now())`,
          );
          await tx.$executeRawUnsafe(
            `INSERT INTO "CardShowTicket"(id,"orderId","eventId","firstName","lastName","nameNorm","entryPriceCents","codeHash")
             VALUES ('csb4-t1','csb4-o1','csb4-ev','A','B','a b',25000,'csb4-c1'),('csb4-t2','csb4-o1','csb4-ev','E','F','e f',25000,'csb4-c2'),('csb4-t3','csb4-o2','csb4-ev','C','D','c d',25000,'csb4-c3')`,
          );
          const snapshot = async () =>
            tx.$queryRawUnsafe(
              `SELECT 'order' AS t, count(*)::int AS n, sum("totalCents")::bigint::text AS s, md5(string_agg(id||number||"totalCents"||status||"eventId", '|' ORDER BY id)) AS h FROM "CardShowTicketOrder"
               UNION ALL SELECT 'ticket', count(*)::int, sum("entryPriceCents")::bigint::text, md5(string_agg(id||"orderId"||"entryPriceCents"||status, '|' ORDER BY id)) FROM "CardShowTicket"
               UNION ALL SELECT 'event', count(*)::int, sum("entryPriceCents")::bigint::text, md5(string_agg(id||slug||coalesce("entryPriceCents", 0), '|' ORDER BY id)) FROM "CardShowEvent"
               UNION ALL SELECT 'day', count(*)::int, '0', md5(string_agg(id||date||"opensAt"||"closesAt", '|' ORDER BY id)) FROM "CardShowEventDay"
               ORDER BY 1`,
            );
          const before = await snapshot();
          for (const s of statements(SQL)) await tx.$executeRawUnsafe(s);
          expect(await snapshot()).toEqual(before);

          const [{ max }] = await tx.$queryRawUnsafe<{ max: number }[]>(`SELECT max(substring(number FROM '^CS-([0-9]+)$')::int) AS max FROM "CardShowTicketOrder"`);
          const [{ next }] = await tx.$queryRawUnsafe<{ next: number }[]>(`SELECT nextval('card_show_order_number_seq')::int AS next`);
          expect(next).toBe(max + 1);
          const [o] = await tx.$queryRawUnsafe<{ kind: string; mail: number }[]>(`SELECT kind::text AS kind, "mailAttempts" AS mail FROM "CardShowTicketOrder" WHERE id = 'csb4-o1'`);
          expect(o).toEqual({ kind: 'day', mail: 0 });
          const [e] = await tx.$queryRawUnsafe<{ sales: boolean; pass: boolean }[]>(`SELECT "onlineSalesEnabled" AS sales, "passEligible" AS pass FROM "CardShowEvent" WHERE id = 'csb4-ev'`);
          expect(e).toEqual({ sales: false, pass: true });
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      );
    } catch (err) {
      if (err !== ROLLBACK) throw err;
    }
    // la base real conserva sus tablas
    expect(await h.prisma.cardShowPassSeason.count()).toBeGreaterThanOrEqual(0);
    expect(await h.prisma.cardShowTicketOrder.count({ where: { id: { startsWith: 'csb4-' } } })).toBe(0);
  });
});
