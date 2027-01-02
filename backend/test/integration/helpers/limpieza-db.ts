/**
 * limpieza-db.ts — arnés de P-DB-LIMPIEZA (docs/specs/LIMPIEZA_DB.md §9). Propiedad: backend.
 *
 * Los guiones de `prisma/data-repair/20261006_pdblimpieza_*` son SQL para **psql** (variables `\set`, `\echo`): se
 * prueban como los corre el dueño — el TEXTO del fichero por la entrada estándar de `psql` — y NO re-escritos en TS.
 * Cada prueba trabaja en un **esquema propio** (`lz_<corrida>_<n>`) de la BD de `DATABASE_URL`, migrado desde cero con
 * `prisma migrate deploy`: el guion borra TODO lo transaccional y no puede correr sobre la BD compartida de la suite.
 * El esquema se elige con `search_path` (PGOPTIONS), así que los guiones no nombran esquema (en Railway es `public`).
 *
 * ⛔ Requiere el binario `psql` (cliente de PostgreSQL) en el PATH. Si falta, la prueba FALLA con ese mensaje
 * (no se salta): una prueba de dinero que se salta a sí misma es la clase que este repo ya tuvo que censar.
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaClient } from '@prisma/client';

export const BACKEND_DIR = join(__dirname, '..', '..', '..');
export const REPAIR_DIR = join(BACKEND_DIR, 'prisma', 'data-repair');
export const FILES = {
  censo: '20261006_pdblimpieza_1_censo.sql',
  limpieza: '20261006_pdblimpieza_2_limpieza.sql',
  folio: '20261006_pdblimpieza_3_folios.sql',
  verificacion: '20261006_pdblimpieza_4_verificacion.sql',
} as const;

export function readRepair(name: keyof typeof FILES): string {
  return readFileSync(join(REPAIR_DIR, FILES[name]), 'utf8');
}

/**
 * §14.13.5 T-AC3 — COPIA CONGELADA del guion B de `a7232d7a` (el que el dueño corrió en producción, sin M-73/M-74). Es
 * copia y no `git show` porque que el checkout de CI traiga ese sha: NO MEDIDO. Su 1.ª línea dice de dónde sale; el resto
 * es el fichero byte a byte (`FROZEN_B_SHA256` lo vigila).
 */
export const FROZEN_B = join(__dirname, '..', 'fixtures', 'pdblimpieza_2_limpieza.a7232d7a.sql');
export const FROZEN_B_SHA256 = '7c6f672cd1189a3caeb9eb4a6ff1f9fc76029bc6f288f868765934a79da3930e';
export function readFrozenB(): string {
  const raw = readFileSync(FROZEN_B, 'utf8');
  return raw.slice(raw.indexOf('\n') + 1);
}

function baseUrl(): URL {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('P-DB-LIMPIEZA: DATABASE_URL no está definida (la suite necesita Postgres real)');
  return new URL(raw);
}

export function schemaUrl(schema: string): string {
  const u = baseUrl();
  u.searchParams.set('schema', schema);
  return u.toString();
}

/** URL para libpq (psql): sin `?schema=`/`connection_limit`, que son de Prisma. */
function libpqUrl(): string {
  const u = baseUrl();
  u.search = '';
  return u.toString();
}

export interface PsqlResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** Corre `sql` en psql como lo pega el dueño, con `search_path` = `schema`. */
export function psql(schema: string, sql: string): PsqlResult {
  const r = spawnSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', libpqUrl()], {
    input: sql,
    encoding: 'utf8',
    env: { ...process.env, PGOPTIONS: `-c search_path=${schema}` },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.error) throw new Error(`P-DB-LIMPIEZA: no pude ejecutar psql (${r.error.message}). Instala el cliente de PostgreSQL.`);
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/**
 * C-1 (techlead, 2.º pase): como lo corre el dueño según el encabezado — `psql "$URL" -v ON_ERROR_STOP=1 -f fichero.sql` —
 * con stdout y stderr MEZCLADOS en el orden en que salen (lo que ve en la terminal). El texto va a un fichero temporal.
 */
export function psqlFile(schema: string, sql: string): PsqlResult & { out: string } {
  const dir = mkdtempSync(join(tmpdir(), 'lz-f-'));
  const file = join(dir, 'guion.sql');
  writeFileSync(file, sql);
  try {
    const r = spawnSync('sh', ['-c', 'psql -X -v ON_ERROR_STOP=1 -d "$LZ_URL" -f "$LZ_FILE" 2>&1'], {
      encoding: 'utf8',
      env: { ...process.env, LZ_URL: libpqUrl(), LZ_FILE: file, PGOPTIONS: `-c search_path=${schema}` },
      maxBuffer: 64 * 1024 * 1024,
    });
    if (r.error) throw new Error(`P-DB-LIMPIEZA: no pude ejecutar psql (${r.error.message}).`);
    return { status: r.status, stdout: r.stdout, stderr: '', out: r.stdout };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Corre `sql` en psql en SEGUNDO PLANO (para medir concurrencia): devuelve la promesa de su salida. */
export function psqlAsync(schema: string, sql: string): Promise<PsqlResult> {
  return new Promise((resolve, reject) => {
    const child = spawn('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-d', libpqUrl()], {
      env: { ...process.env, PGOPTIONS: `-c search_path=${schema}` },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (b) => (stdout += b));
    child.stderr.on('data', (b) => (stderr += b));
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(sql);
  });
}

/** El bloque de comentarios del principio de un guion (lo que el dueño lee antes de correrlo). */
export function header(sql: string): string {
  const out: string[] = [];
  for (const line of sql.split('\n')) {
    if (!line.startsWith('--')) break;
    out.push(line);
  }
  return out.join('\n');
}

/**
 * ⚠️ Medido 2026-10-06: las migraciones protegen 46 `ADD CONSTRAINT` con `IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE
 * conname = '…')`, que NO mira el esquema. En una base con varios esquemas, el segundo esquema migrado se queda SIN esas
 * FK y CHECK (p. ej. `ShipmentQuote → ShipmentRequest` CASCADE) porque «ya existen» en otro. En producción (un solo
 * esquema, `public`) no pasa. Para que cada esquema de prueba tenga TODAS sus llaves, se migra desde una COPIA de
 * `prisma/` cuyas guardas se acotan al esquema actual; y `assertConstraintsComplete` lo comprueba.
 */
let migDir: string | null = null;
export const GUARD = /FROM pg_constraint WHERE conname = /g;
export function scopedMigrations(): string {
  if (migDir) return migDir;
  const dir = mkdtempSync(join(tmpdir(), 'lz-mig-'));
  cpSync(join(BACKEND_DIR, 'prisma', 'schema.prisma'), join(dir, 'schema.prisma'));
  cpSync(join(BACKEND_DIR, 'prisma', 'migrations'), join(dir, 'migrations'), { recursive: true });
  for (const m of readdirSync(join(dir, 'migrations'))) {
    const f = join(dir, 'migrations', m, 'migration.sql');
    if (!existsSync(f)) continue;
    const sql = readFileSync(f, 'utf8');
    writeFileSync(f, sql.replace(GUARD, 'FROM pg_constraint WHERE connamespace = current_schema()::regnamespace AND conname = '));
  }
  migDir = dir;
  return dir;
}
export function cleanupMigrations(): void {
  if (migDir) rmSync(migDir, { recursive: true, force: true });
  migDir = null;
}

/** Migra un esquema nuevo desde cero (todas las migraciones del árbol, M-72 incluida). */
export function migrateSchema(schema: string): void {
  execFileSync(
    process.execPath,
    [join(BACKEND_DIR, 'node_modules', 'prisma', 'build', 'index.js'), 'migrate', 'deploy', '--schema', join(scopedMigrations(), 'schema.prisma')],
    { cwd: BACKEND_DIR, env: { ...process.env, DATABASE_URL: schemaUrl(schema) }, stdio: 'pipe' },
  );
}

/** Cada nombre que una migración añade tras una guarda `conname = '…'` existe en `schema` (las llaves están completas). */
export async function assertConstraintsComplete(admin: PrismaClient, schema: string): Promise<void> {
  const names = new Set<string>();
  const dropped = new Set<string>();
  const dir = join(BACKEND_DIR, 'prisma', 'migrations');
  for (const m of readdirSync(dir).sort()) {
    const f = join(dir, m, 'migration.sql');
    if (!existsSync(f)) continue;
    const sql = readFileSync(f, 'utf8').replace(/--.*$/gm, '');
    for (const x of sql.matchAll(/ADD CONSTRAINT "([^"]+)"/g)) { names.add(x[1]); dropped.delete(x[1]); }
    for (const x of sql.matchAll(/DROP CONSTRAINT (?:IF EXISTS )?"([^"]+)"/g)) {
      // un DROP seguido de su ADD en la misma migración es «recrear»: lo resuelve el orden de abajo
      const after = sql.slice(x.index! + x[0].length);
      if (!new RegExp(`ADD CONSTRAINT "${x[1]}"`).test(after)) dropped.add(x[1]);
    }
  }
  const have = new Set(
    (await admin.$queryRawUnsafe<{ n: string }[]>(`SELECT conname AS n FROM pg_constraint WHERE connamespace = $1::regnamespace`, schema)).map((r) => r.n),
  );
  const missing = [...names].filter((x) => !dropped.has(x) && !have.has(x));
  if (missing.length > 0) throw new Error(`esquema ${schema} sin llaves que las migraciones añaden: ${missing.join(', ')}`);
}

export async function dropSchema(admin: PrismaClient, schema: string): Promise<void> {
  await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
}

/**
 * §11 — quita M-72 de un esquema ya sembrado: lo que queda es el esquema de `production` sin el PR #78 (mismas tablas,
 * sin `kind`/`sellRequestId`/`inboundGuideClockStartedAt`). Los dos `ADD VALUE` de enum no se pueden quitar y no
 * importan (ninguna fila los usa). La fila de `_prisma_migrations` se borra: el censo la lee.
 */
export async function revertM72(admin: PrismaClient, schema: string): Promise<void> {
  const s = `"${schema}"`;
  for (const stmt of [
    `DELETE FROM ${s}."ShipmentRequest" WHERE kind::text = 'buylist_inbound'`,
    `ALTER TABLE ${s}."ShipmentRequest" DROP CONSTRAINT IF EXISTS "shipment_kind_link"`,
    `ALTER TABLE ${s}."ShipmentRequest" DROP CONSTRAINT IF EXISTS "shipment_inbound_status"`,
    `ALTER TABLE ${s}."ShipmentRequest" DROP CONSTRAINT IF EXISTS "ShipmentRequest_sellRequestId_fkey"`,
    `ALTER TABLE ${s}."ShipmentRequest" DROP COLUMN "kind", DROP COLUMN "sellRequestId"`,
    `ALTER TABLE ${s}."SellRequest" DROP COLUMN "inboundGuideClockStartedAt"`,
    `DROP TYPE ${s}."ShipmentKind"`,
    `DELETE FROM ${s}."_prisma_migrations" WHERE migration_name LIKE '%_m72_bsd_inbound_label'`,
  ]) {
    await admin.$executeRawUnsafe(stmt);
  }
}

/** Corre un bloque de SQL en `schema` por psql y exige que salga 0 (para preparar esquemas, no para probar guiones). */
function psqlOk(schema: string, sql: string, what: string): void {
  const r = psql(schema, sql);
  if (r.status !== 0) throw new Error(`${what}: psql salió ${r.status}\n${r.stderr}`);
}

/**
 * §14.13.5 — quita M-73 de un esquema ya sembrado: queda el esquema de `production` sin el PR #84 (accesorios). Ejecuta el
 * bloque de REVERSA del propio fichero de M-73 (entre `REVERSA:BEGIN`/`REVERSA:END`, sin el `-- ` inicial), que REPONE
 * los dos CHECK de `PaymentRefund` de M-61/M-70 con su texto literal antes de quitar las columnas (un `DROP COLUMN` se
 * llevaría en silencio todo CHECK que las nombre). Antes borra las filas del libro que apuntan a un renglón de accesorio:
 * con ellas, reponer el CHECK de carta fallaría.
 */
/**
 * v1.91⟨precios⟩ errata — quita M-75 (precios robustos) y M-76 (source a la unicidad) de un esquema ya
 * migrado, para la comparación con el B CONGELADO de `a7232d7a` (que PRECEDE a §PRE y por tanto no
 * clasifica `PriceReviewCase` en su G-8). Aplica las REVERSAS documentadas en las cabeceras de M-76 y
 * M-75 (en ese orden: índice primero, tabla/tipos después). Mismo patrón que `revertM73`/`revertM74`.
 */
export function revertM75(schema: string): void {
  const run = (suffix: string, label: string) => {
    const file = readdirSync(join(BACKEND_DIR, 'prisma', 'migrations')).find((m) => m.endsWith(suffix));
    if (!file) throw new Error(`${label}: no encuentro la migración ${suffix}`);
    const sql = readFileSync(join(BACKEND_DIR, 'prisma', 'migrations', file, 'migration.sql'), 'utf8');
    const m = /^-- REVERSA:BEGIN[^\n]*\n([\s\S]*?)^-- REVERSA:END/m.exec(sql);
    if (!m) throw new Error(`${label}: ${suffix} no trae el bloque REVERSA:BEGIN … REVERSA:END`);
    const block = m[1].split('\n').map((l) => l.replace(/^--(?: |$)/, '')).join('\n');
    psqlOk(schema, `BEGIN;\n${block}\nCOMMIT;\n`, label);
  };
  run('_m76_arbiter_source_unique', 'revertM76'); // índice 7→6 campos + borra su registro
  run('_m75_robust_pricing', 'revertM75'); // DROP PriceReviewCase + enums + borra su registro
}

/**
 * §BOVEDA-WA-ACC (20270104/06) — las tablas de accesorios en la bóveda cuelgan de `Accessory`/`OrderAccessoryLine`/`OrderEnergyBundleComponent`
 * con FK: antes de quitar M-73 hay que aplicar sus REVERSAS documentadas (06 primero, luego 04), o el `DROP TABLE` de M-73 falla.
 */
function revertVaultAccessories(schema: string): void {
  for (const suffix of ['_vault_accessory_allocation', '_vault_accessories']) {
    const file = readdirSync(join(BACKEND_DIR, 'prisma', 'migrations')).find((m) => m.endsWith(suffix));
    if (!file) continue; // un checkout sin esa migración no la necesita
    const sql = readFileSync(join(BACKEND_DIR, 'prisma', 'migrations', file, 'migration.sql'), 'utf8');
    const m = /^-- REVERSA:BEGIN[^\n]*\n([\s\S]*?)^-- REVERSA:END/m.exec(sql);
    if (!m) throw new Error(`revertVaultAccessories: ${suffix} no trae el bloque REVERSA:BEGIN … REVERSA:END`);
    const block = m[1].split('\n').map((l) => l.replace(/^--(?: |$)/, '')).join('\n');
    psqlOk(schema, `BEGIN;\n${block}\nCOMMIT;\n`, `revertVaultAccessories${suffix}`);
  }
}

export function revertM73(schema: string): void {
  revertVaultAccessories(schema);
  const file = readdirSync(join(BACKEND_DIR, 'prisma', 'migrations')).find((m) => m.endsWith('_m73_accessories'));
  if (!file) throw new Error('revertM73: no encuentro la migración M-73');
  const sql = readFileSync(join(BACKEND_DIR, 'prisma', 'migrations', file, 'migration.sql'), 'utf8');
  const m = /^-- REVERSA:BEGIN[^\n]*\n([\s\S]*?)^-- REVERSA:END/m.exec(sql);
  if (!m) throw new Error('revertM73: M-73 no trae el bloque REVERSA:BEGIN … REVERSA:END');
  const block = m[1]
    .split('\n')
    .map((l) => l.replace(/^--(?: |$)/, ''))
    .join('\n');
  psqlOk(
    schema,
    `BEGIN;\nDELETE FROM "PaymentRefund" WHERE "orderAccessoryLineId" IS NOT NULL OR "shipmentAccessoryLineId" IS NOT NULL;\n${block}\nCOMMIT;\n`,
    'revertM73',
  );
}

/** §14.13.5 — quita M-74 (lista de deseos) de un esquema ya sembrado: la REVERSA documentada en la cabecera de M-74. */
export function revertM74(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "WishlistNotice";
DROP TABLE IF EXISTS "WishlistMail";
DROP TABLE IF EXISTS "WishlistItem";
DROP TYPE IF EXISTS "WishlistNoticeStatus";
ALTER TABLE "User" DROP COLUMN IF EXISTS "wishlistAlertsPausedAt";
DROP INDEX IF EXISTS "SealedRestockSubscription_email_notifiedAt_idx";
ALTER TABLE "SealedRestockSubscription" DROP COLUMN IF EXISTS "armedAt", DROP COLUMN IF EXISTS "matchedAt";
DELETE FROM "ConfigSetting" WHERE key IN ('wishlist_enabled','wishlist_max_per_account','wishlist_max_iva_mode',
  'wishlist_daily_mail_cap','wishlist_mail_window_min','wishlist_target_margin_pct','wishlist_margin_basis',
  'sealed_restock_max_pending_per_email') AND "updatedBy" = 'migration:m74-wishlist';
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261027120000_m74_wishlist';
COMMIT;
`,
    'revertM74',
  );
}

/**
 * §14.14 T-AC3 — quita M-78 (Card Show) de un esquema ya migrado, para la comparación con el B CONGELADO de `a7232d7a`
 * (que PRECEDE a M-78 y por tanto no clasifica `CardShow*` en su G-8). Reversa documentada en M-78 (DROP de 3 tablas +
 * 5 tipos, NO automática). Mismo patrón que `revertM74`. El índice único PARCIAL cae con su tabla.
 */
export function revertM78(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "CardShowClick";
DROP TABLE IF EXISTS "CardShowPlayerSignup";
DROP TABLE IF EXISTS "CardShowLead";
DROP TYPE IF EXISTS "CardShowSignupStatus";
DROP TYPE IF EXISTS "CardShowDay";
DROP TYPE IF EXISTS "CardShowLeadSource";
DROP TYPE IF EXISTS "CardShowLeadStatus";
DROP TYPE IF EXISTS "CardShowLeadType";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261103120000_m78_card_show_landing';
COMMIT;
`,
    'revertM78',
  );
}

/**
 * §14 T-AC3 — quita M-86 (Fase 2 de medición: cola, contexto, columnas de consentimiento y sus dos enums) de un esquema ya
 * migrado: el B CONGELADO de `a7232d7a` la precede y su G-8 abortaría al ver sus dos tablas. Es la REVERSA de la cabecera de
 * la migración, literal. Va ANTES de `revertM82M83` (orden inverso de despliegue; `custom` muere con `BannerResponse`).
 */
export function revertM86(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "MeasurementOutbox";
DROP TABLE IF EXISTS "MeasurementContext";
ALTER TABLE "Order"       DROP COLUMN IF EXISTS "measurementConsentAnalytics", DROP COLUMN IF EXISTS "measurementConsentAds", DROP COLUMN IF EXISTS "measurementNoticeVersion";
ALTER TABLE "SellRequest" DROP COLUMN IF EXISTS "measurementConsentAnalytics", DROP COLUMN IF EXISTS "measurementConsentAds", DROP COLUMN IF EXISTS "measurementNoticeVersion";
DROP TYPE  IF EXISTS "MeasurementEventKind";
DROP TYPE  IF EXISTS "MeasurementDestination";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261106120000_m86_mkt_measurement';
COMMIT;
`,
    'revertM86',
  );
}

/**
 * §14 T-AC3 — quita M-92 (códigos de descuento: 4 tablas, 5 columnas, 4 enums) de un esquema ya migrado: el B CONGELADO de
 * `a7232d7a` la precede y su G-8 abortaría al ver sus cuatro tablas. Es la REVERSA de la cabecera de la migración, literal
 * (un sitio: se lee de ahí). Va PRIMERO (orden inverso de despliegue; `ALTER TABLE IF EXISTS` porque M-73 puede ya no estar).
 */
export function revertM92(schema: string): void {
  const file = readdirSync(join(BACKEND_DIR, 'prisma', 'migrations')).find((m) => m.endsWith('_m92_discount_codes'));
  if (!file) throw new Error('revertM92: no encuentro la migración M-92');
  const sql = readFileSync(join(BACKEND_DIR, 'prisma', 'migrations', file, 'migration.sql'), 'utf8');
  const m = /^-- REVERSA:BEGIN[^\n]*\n([\s\S]*?)^-- REVERSA:END/m.exec(sql);
  if (!m) throw new Error('revertM92: M-92 no trae el bloque REVERSA:BEGIN … REVERSA:END');
  const block = m[1].split('\n').map((l) => l.replace(/^--(?: |$)/, '')).join('\n');
  psqlOk(schema, `BEGIN;\n${block}\nCOMMIT;\n`, 'revertM92');
}

/**
 * v1.114.5⟨portada⟩ (API_CONTRACT §DYN.1 «Limpieza PDB») · T-AC3 — la «Reversa» de la cabecera de M-93/M-94, LITERAL (un sitio:
 * se lee de la migración). Medido: ninguna de las dos trae el bloque `-- REVERSA:BEGIN … -- REVERSA:END` de M-92; traen un
 * bloque «-- Reversa (…):» de comentarios con las sentencias, que acaba en la primera línea `--   (` (nota) o en la regla
 * `-- ====`. Si una migración deja de traerlo, esto LANZA (no revierte a medias).
 */
function revertFromHeader(schema: string, suffix: string, what: string): void {
  const file = readdirSync(join(BACKEND_DIR, 'prisma', 'migrations')).find((m) => m.endsWith(suffix));
  if (!file) throw new Error(`${what}: no encuentro la migración *${suffix}`);
  const sql = readFileSync(join(BACKEND_DIR, 'prisma', 'migrations', file, 'migration.sql'), 'utf8');
  const lines = sql.split('\n');
  const start = lines.findIndex((l) => /^-- Reversa \(/.test(l));
  if (start < 0) throw new Error(`${what}: ${file} no trae el bloque «-- Reversa (…)»`);
  const block: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (!l.startsWith('--   ') || l.startsWith('--   (')) break;
    block.push(l.slice(5));
  }
  if (!block.some((l) => /_prisma_migrations/.test(l))) throw new Error(`${what}: la Reversa de ${file} no borra su fila de _prisma_migrations`);
  psqlOk(schema, `BEGIN;\n${block.join('\n')}\nCOMMIT;\n`, what);
}
/**
 * T-AC3 — quita `PromoCollectionLink` (AUTO-B, migración `20261118120000_promo_collection_link`) para comparar con el B
 * CONGELADO de a7232d7a, que PRECEDE a esa tabla y abortaría en su G-8. La migración no trae bloque «Reversa»: se escribe aquí
 * su reversa literal (tabla, tipo y la fila de `_prisma_migrations`). La columna `Card.contentKey` queda (el B congelado no la mira).
 */
export function revertPromoLink(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "PromoCollectionLink";
DROP TYPE IF EXISTS "PromoLinkConfidence";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261118120000_promo_collection_link';
COMMIT;
`,
    'revertPromoLink',
  );
}
/**
 * T-AC3 — quita Card Show E1 (14 tablas `CardShow*` de eventos y los 10 enums; la 2.ª migración solo añade columnas a `CardShowContact`) para el B
 * congelado, que no clasifica esas tablas (G-8 abortaría). Las FK son solo entre ellas ⇒ un solo DROP.
 */
export function revertCardShowEventos(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "CardShowPassEntry", "CardShowRefund", "CardShowPass", "CardShowPassSeason", "CardShowSignupMail", "CardShowImage", "CardShowArrival", "CardShowTournamentEntry", "CardShowTicket", "CardShowTicketOrder", "CardShowCashCut", "CardShowNoticeSend",
  "CardShowContactNote", "CardShowTable", "CardShowSponsorship", "CardShowExpense", "CardShowTournament", "CardShowContact", "CardShowEventDay", "CardShowEvent";
DROP TYPE IF EXISTS "CardShowContactKind", "CardShowMinorsPolicy", "CardShowPaymentMethod", "CardShowExpenseCategory", "CardShowUnsubBy", "CardShowOrderStatus",
  "CardShowOrderChannel", "CardShowOrderPayMethod", "CardShowTicketStatus", "CardShowNoticeKind", "CardShowNoticeStatus",
  "CardShowPriceTier", "CardShowOrderKind", "CardShowPassCancelRule", "CardShowRefundSource";
DROP SEQUENCE IF EXISTS "card_show_order_number_seq";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20261223100000_card_show_eventos', '20261224100000_card_show_contact_identity', '20261225100000_card_show_lead_source_notify_next', '20261225100100_card_show_page_notices', '20261227100000_card_show_recupera', '20270118000000_card_show_boletos');
COMMIT;
`,
    'revertCardShowEventos',
  );
}
/**
 * T-AC3 — quita §LAK/§SPEI (`SpeiBalanceReturn`, `OrderNotice`, 6 columnas de `Order`, 2 enums) para el B congelado, que no clasifica esas tablas (G-8 abortaría).
 * La reversa documentada en la cabecera de la migración. Va ANTES que §FOTO (orden inverso de despliegue).
 */
export function revertLakSpei(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
-- Primero lo POSTERIOR (orden inverso de despliegue): 20270112 (SpeiExcess + columna/CHECK de SpeiBalanceReturn) y 20270111 (retiro en Lak: usa OrderFulfillment).
DROP TABLE IF EXISTS "SpeiExcess";
ALTER TABLE "ShipmentRequest" DROP CONSTRAINT IF EXISTS "ShipmentRequest_pickup_lak_chk";
ALTER TABLE "ShipmentRequest" DROP COLUMN IF EXISTS "fulfillment", DROP COLUMN IF EXISTS "pickupDeliveredAt", DROP COLUMN IF EXISTS "deliveredByUserId";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20270112000000_spei_excess_manual_return', '20270111000000_boveda_lak_pickup');
DROP TABLE IF EXISTS "OrderNotice", "SpeiBalanceReturn";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261231000000_spei_frozen_cents';
DROP INDEX IF EXISTS "Order_spei_expiry_idx";
DROP INDEX IF EXISTS "Order_stripeCustomerId_idx";
ALTER TABLE "Order" DROP COLUMN IF EXISTS "fulfillment", DROP COLUMN IF EXISTS "paymentMethod", DROP COLUMN IF EXISTS "paymentExpiresAt", DROP COLUMN IF EXISTS "speiReceivedCents", DROP COLUMN IF EXISTS "stripeCustomerId", DROP COLUMN IF EXISTS "speiRequestIpHash";
DROP TYPE IF EXISTS "OrderFulfillment";
DROP TYPE IF EXISTS "PaymentMethodKind";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261230000000_lak_spei';
COMMIT;
`,
    'revertLakSpei',
  );
}
/**
 * T-AC3 — quita §FOTO (`SealedBarcode`, `PhotoRecognition`, `PhotoCounter` y la columna `InventoryItem.source`) para el B congelado, que no clasifica esas tablas
 * (G-8 abortaría). La reversa documentada en la cabecera de la migración. Va ANTES que §REPORTES-A (orden inverso de despliegue).
 */
export function revertFoto(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "SealedBarcode", "PhotoRecognition", "PhotoCounter";
ALTER TABLE "InventoryItem" DROP COLUMN IF EXISTS "source";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261229000000_photo_alta_cotizador';
COMMIT;
`,
    'revertFoto',
  );
}
/**
 * T-AC3 — quita §CREDITO-TIENDA (sus tres tablas) para el B congelado, que no las clasifica (G-8 abortaría). Las columnas
 * nuevas y sus enums quedan: el G-8 clasifica tablas. Va ANTES que todo lo demás (orden inverso de despliegue).
 */
export function revertStoreCredit(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "StoreCreditHold", "StoreCreditEntry", "StoreCreditAccount";
DROP FUNCTION IF EXISTS "StoreCreditEntry_append_only"();
DELETE FROM "_prisma_migrations" WHERE migration_name = '20270130000000_store_credit';
COMMIT;
`,
    'revertStoreCredit',
  );
}
/**
 * T-AC3 — quita §REPORTES-A (`FixedCostAmount`, `FixedCostConcept`) y sus índices para el B congelado, que no clasifica esas tablas (G-8 abortaría).
 * La reversa documentada en la cabecera de la migración (`DROP TABLE`); los 4 índices de `reports_a_indexes` no se miran (G-8 clasifica tablas) y quedan.
 */
export function revertReportsAFixedCosts(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "FixedCostAmount", "FixedCostConcept";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261228100000_reports_a_fixed_costs';
COMMIT;
`,
    'revertReportsAFixedCosts',
  );
}
/**
 * T-AC3 — quita §PISO-COSTO (`CostFloorSku`, `CostFloorPiece` y sus dos enums) para el B congelado, que no clasifica esas tablas (G-8 abortaría).
 * Va ANTES que todo lo demás (orden inverso de despliegue). `ListingPriceStatus.held` y el CHECK ampliado quedan (Postgres no quita valores de
 * un enum; el B congelado no mira ni el enum ni el CHECK).
 */
export function revertCostFloor(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "CostFloorPiece", "CostFloorSku";
DROP TYPE IF EXISTS "CostFloorPieceStatus", "CostFloorPieceSource", "CostFloorStatus";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20261217100000_cost_floor_piece', '20261216100100_cost_floor_sku');
COMMIT;
`,
    'revertCostFloor',
  );
}
/** T-AC3 — quita §BUYLIST-ES F1 (columnas de idioma de `SellRequestItem` + 3 diales). Va ANTES que M-95b: esas columnas dependen del tipo `CardLanguage` que la reversa de M-95b borra. */
export function revertBuylistEsF1(schema: string): void {
  // M7: la migración se restauró a su contenido ENTREGADO (checksum intacto), así que su cabecera ya no trae «-- Reversa (…)»:
  // la reversa literal vive aquí (columnas, diales y la fila de `_prisma_migrations`).
  psqlOk(
    schema,
    `BEGIN;
-- §BUYLIST-ES F3 (20261215120000_buylist_es_f3) va ANTES: su \`PendingPriceEntry.language\` también depende de \`CardLanguage\`.
ALTER TABLE "SellRequestItem" DROP COLUMN IF EXISTS "spanishPenaltyPctAtQuote", DROP COLUMN IF EXISTS "versionMarkets", DROP COLUMN IF EXISTS "receivedBreakdown";
ALTER TABLE "PendingPriceEntry" DROP COLUMN IF EXISTS "language";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261215120000_buylist_es_f3';
ALTER TABLE "SellRequestItem" DROP COLUMN IF EXISTS "language", DROP COLUMN IF EXISTS "versionOffers", DROP COLUMN IF EXISTS "receivedLanguage",
  DROP COLUMN IF EXISTS "receivedCardProductId", DROP COLUMN IF EXISTS "receivedVersionSet", DROP COLUMN IF EXISTS "offerBreakdown";
DELETE FROM "ConfigSetting" WHERE key IN ('buylist_spanish_penalty_pct','buylist_spanish_enabled','buylist_league_enabled');
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261214120100_buylist_es_f1';
COMMIT;
`,
    'revertBuylistEsF1',
  );
}
/** T-AC3 — quita M-95b (idioma y versiones de liga, v1.116⟨ids⟩). Va ANTES que M-94 (orden inverso de despliegue). */
export function revertM95(schema: string): void {
  revertFromHeader(schema, '_m95b_ids_versions', 'revertM95');
}
/** T-AC3 — quita M-101 (`IndexInspection`, §GSHOP.A) para el B congelado, que no clasifica su tabla. Va ANTES que M-99 (orden inverso de despliegue). */
export function revertM101(schema: string): void {
  revertFromHeader(schema, '_m101_index_inspection', 'revertM101');
}
/**
 * T-AC3 — quita M-102/M-103 (portal de proveedores, §PROV F1) para el B congelado, que no clasifica sus ocho tablas (G-8 abortaría).
 * La reversa es LITERAL aquí (la migración no trae bloque «Reversa»): la columna de `InventoryItem`, las tablas, los tipos y las
 * dos filas de `_prisma_migrations`. `Role.supplier` queda (Postgres no quita valores de un enum; el B congelado no mira roles).
 * Va ANTES que M-101 (orden inverso de despliegue).
 */
export function revertM102(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
ALTER TABLE "InventoryItem" DROP COLUMN IF EXISTS "supplyPurchaseId";
DROP TABLE IF EXISTS "SupplyPurchaseUnit", "SupplyPurchase", "SupplyOfferEvent", "SupplyOffer", "SupplyRequest", "SupplierInvite", "Supplier", "SupplySettings";
DROP TYPE IF EXISTS "SupplyUnitResult", "SupplyPurchaseStatus", "SupplyOfferStatus", "SupplyRequestStatus", "SupplyCondition", "SupplierStatus";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20261122120000_m102_supplier_portal_f1', '20261123120000_m103_supply_cancel_reason');
COMMIT;
`,
    'revertM102',
  );
}
/**
 * T-AC3 — quita M-118 (§FICHA-CLIENTE: `CustomerNote`) para el B congelado, que no clasifica esa tabla (G-8 abortaría). Reversa LITERAL (= la de
 * la cabecera de m118). Va ANTES que M-114 (orden inverso de despliegue).
 */
export function revertM118(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "CustomerNote";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261208120000_m118_customer_note';
COMMIT;
`,
    'revertM118',
  );
}

/**
 * T-AC3 — quita M-114 (§PROV-F4: `SupplySuggestion`, su enum y `SupplySettings.lastSuggestRunAt`) para el B congelado, que no clasifica esa tabla
 * (G-8 abortaría). Reversa LITERAL (= la de la cabecera de m114). Va ANTES que M-112 (orden inverso de despliegue).
 */
export function revertM114(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "SupplySuggestion";
DROP TYPE IF EXISTS "SupplySuggestionStatus";
ALTER TABLE "SupplySettings" DROP COLUMN IF EXISTS "lastSuggestRunAt";
ALTER TABLE "SupplySettings" RENAME COLUMN "openBudgetCents" TO "weeklyBudgetCents";
ALTER TABLE "SupplySettings" ALTER COLUMN "weeklyBudgetCents" SET DEFAULT 0;
UPDATE "SupplySettings" SET "weeklyBudgetCents" = 0 WHERE "weeklyBudgetCents" = 500000;
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261204120000_m114_supply_suggestions';
COMMIT;
`,
    'revertM114',
  );
}
/**
 * T-AC3 — quita M-112/M-113 (§DEMANDA: `SearchDemandSeen`, `DemandTermMatch`, `SearchDemandDaily` y el índice de tope por persona) para el B
 * congelado, que no clasifica esas tablas (G-8 abortaría). Reversa LITERAL (= la de la cabecera de m112): las tres tablas y las dos filas de
 * `_prisma_migrations`. Va ANTES que M-110 (orden inverso de despliegue).
 */
export function revertM112(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "DemandTermMatch", "SearchDemandSeen", "SearchDemandDaily";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20261202120000_m112_demand_gaps', '20261203120000_m113_demand_seen_day_h_idx');
COMMIT;
`,
    'revertM112',
  );
}
/**
 * T-AC3 — quita M-110 (§ENV3: envío por CP): las dos tablas (`ShippingQuoteLog`, `ShippingZoneRate`) que el B congelado no clasifica en su G-8,
 * la columna `Order.shippingQuoteSnapshot` y su fila de `_prisma_migrations`. `SpendAlertKind.label_over_customer_quote` queda (Postgres no
 * quita valores de un enum; el B congelado no mira ese enum). Va ANTES que M-102 (orden inverso de despliegue).
 */
export function revertM110(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "ShippingQuoteLog", "ShippingZoneRate";
ALTER TABLE "Order" DROP COLUMN IF EXISTS "shippingQuoteSnapshot";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261130120000_m110_env3_shipping_quote';
COMMIT;
`,
    'revertM110',
  );
}
/** T-AC3 — quita M-99 (Panel de Marketing v2: c6 y el correo semanal) para el B congelado, que no clasifica sus dos tablas. Va ANTES que M-95. */
export function revertM99(schema: string): void {
  revertFromHeader(schema, '_m99_marketing_v2', 'revertM99');
}
/** T-AC3 — quita M-94 (precio del día). Va ANTES que M-93 (orden inverso de despliegue). */
export function revertM94(schema: string): void {
  revertFromHeader(schema, '_m94_listing_price', 'revertM94');
}
/** T-AC3 — quita M-93 (Destacadas, turnos PSA, `firstListedAt` y sus diales sin tocar). */
export function revertM93(schema: string): void {
  revertFromHeader(schema, '_m93_portada_dinamica', 'revertM93');
}

/**
 * §14 T-AC3 — quita M-82 y M-83 (Panel de Marketing: permisos, token del analista, contadores, registro de accesos y
 * anotaciones de fecha) de un esquema ya migrado, para la comparación con el B CONGELADO de `a7232d7a` (que PRECEDE a
 * M-82/M-83 y por tanto no clasifica esas seis tablas en su G-8: abortaría al verlas). Es la REVERSA documentada en la
 * cabecera de cada migración, literal (M-83 primero: su orden inverso de despliegue). Mismo patrón que `revertM78`.
 */
export function revertM82M83(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
ALTER TABLE "MarketingDateAnnotation" DROP CONSTRAINT IF EXISTS "MarketingDateAnnotation_createdByUserId_fkey";
DROP TABLE IF EXISTS "MarketingDateAnnotation";
DROP TYPE  IF EXISTS "MarketingAnnotationKind";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261104130000_m83_mkt_date_annotations';
ALTER TABLE "MarketingAccessLog" DROP CONSTRAINT IF EXISTS "MarketingAccessLog_tokenId_fkey";
ALTER TABLE "UserPermission"     DROP CONSTRAINT IF EXISTS "UserPermission_userId_fkey";
DROP TABLE IF EXISTS "MarketingAccessLog";
DROP TABLE IF EXISTS "BuylistQuoteDailyCount";
DROP TABLE IF EXISTS "MarketingBannerConsentCounter";
DROP TABLE IF EXISTS "MarketingApiToken";
DROP TABLE IF EXISTS "UserPermission";
DROP TYPE  IF EXISTS "BannerResponse";
DROP TYPE  IF EXISTS "Permission";
DELETE FROM "_prisma_migrations" WHERE migration_name = '20261104120000_m82_mkt_panel';
COMMIT;
`,
    'revertM82M83',
  );
}

/**
 * §14.13.5 T-AC3 — deja `to` (ya migrado y con la MISMA forma que `from`) con el contenido EXACTO de `from`: todas las
 * tablas (también `_prisma_migrations`) y todas las secuencias. Así dos guiones se comparan sobre esquemas gemelos de
 * verdad (el fixture usa ids y marcas de tiempo aleatorias: sembrar dos veces no da dos bases iguales). Copia con
 * `session_replication_role = replica` (sin disparadores ni FK: es una copia de una base que ya las cumple). La igualdad
 * de las dos fotos (`snapshot`) la comprueba la prueba antes de usarlos.
 */
export async function cloneSchema(admin: PrismaClient, from: string, to: string): Promise<void> {
  const tables = (
    await admin.$queryRawUnsafe<{ t: string }[]>(
      `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY 1`,
      from,
    )
  ).map((r) => r.t);
  const seqs = (
    await admin.$queryRawUnsafe<{ s: string }[]>(`SELECT sequence_name AS s FROM information_schema.sequences WHERE sequence_schema = $1 ORDER BY 1`, from)
  ).map((r) => r.s);
  await admin.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL session_replication_role = replica`);
      await tx.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${to}"."${t}"`).join(', ')}`);
      // Los enums son TIPOS de cada esquema (`a."Role"` ≠ `b."Role"`): esas columnas (y sus arreglos) se castean por texto
      // al tipo gemelo de `to`; las demás pasan tal cual (sin JSON de por medio: un `jsonb` `null` no se vuelve NULL).
      for (const t of tables) {
        const cols = await tx.$queryRawUnsafe<{ c: string; ty: string; own: boolean }[]>(
          `SELECT a.attname AS c, format_type(a.atttypid, a.atttypmod) AS ty, ty.typnamespace = $1::regnamespace AS own
             FROM pg_attribute a JOIN pg_type ty ON ty.oid = a.atttypid
            WHERE a.attrelid = $2::regclass AND a.attnum > 0 AND NOT a.attisdropped ORDER BY a.attnum`,
          from,
          `"${from}"."${t}"`,
        );
        const target = cols.map((x) => `"${x.c}"`).join(', ');
        const exprs = cols
          .map((x) => {
            if (!x.own) return `x."${x.c}"`;
            const ty = x.ty.startsWith(`${from}.`) ? `"${to}".${x.ty.slice(from.length + 1)}` : x.ty.replace(`"${from}".`, `"${to}".`);
            return `x."${x.c}"::text::${ty}`;
          })
          .join(', ');
        await tx.$executeRawUnsafe(`INSERT INTO "${to}"."${t}" (${target}) SELECT ${exprs} FROM "${from}"."${t}" x`);
      }
      for (const q of seqs) {
        const [r] = await tx.$queryRawUnsafe<{ v: string; c: boolean }[]>(`SELECT last_value::text AS v, is_called AS c FROM "${from}"."${q}"`);
        await tx.$queryRawUnsafe(`SELECT setval('"${to}"."${q}"', ${r.v}, ${r.c})`);
      }
    },
    { timeout: 120_000 },
  );
}

export interface TableState {
  n: number;
  h: string;
}
export interface Snapshot {
  tables: Record<string, TableState>;
  sequences: Record<string, { last_value: string; is_called: boolean }>;
}

export const SEQUENCES = ['order_number_seq', 'shipment_folio_seq', 'inventory_folio_seq'] as const;

/** Foto EXACTA del esquema: conteo + md5 del contenido de cada tabla, y las tres secuencias. */
export async function snapshot(admin: PrismaClient, schema: string): Promise<Snapshot> {
  const names = await admin.$queryRawUnsafe<{ t: string }[]>(
    `SELECT table_name AS t FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE' ORDER BY 1`,
    schema,
  );
  const tables: Record<string, TableState> = {};
  for (const { t } of names) {
    const [r] = await admin.$queryRawUnsafe<{ n: number; h: string }[]>(
      `SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${schema}"."${t}" x`,
    );
    tables[t] = r;
  }
  const sequences: Snapshot['sequences'] = {};
  for (const q of SEQUENCES) {
    const [r] = await admin.$queryRawUnsafe<{ last_value: string; is_called: boolean }[]>(
      `SELECT last_value::text AS last_value, is_called FROM "${schema}".${q}`,
    );
    sequences[q] = r;
  }
  return { tables, sequences };
}

/** El guion B con las variables del dueño escritas en su sitio (las dos líneas `\set` ✏️ de arriba, v2 §14.3). */
export function limpiezaSql(opts: { respaldo?: string; cuentas?: string; commit?: boolean; frozen?: boolean }): string {
  // `frozen`: la copia congelada de `a7232d7a` (T-AC3), con las mismas dos líneas ✏️ y la misma última línea.
  let sql = opts.frozen ? readFrozenB() : readRepair('limpieza');
  const put = (name: string, value: string) => {
    const line = `\\set ${name} ''`;
    const count = sql.split(line).length - 1;
    if (count !== 1) throw new Error(`el guion debe tener EXACTAMENTE una línea «${line}» (tiene ${count})`);
    sql = sql.replace(line, `\\set ${name} '${value.replace(/'/g, "''")}'`);
  };
  put('respaldo_manual', opts.respaldo ?? '');
  put('cuentas_prueba', opts.cuentas ?? '');
  if (opts.commit) sql = toCommit(sql);
  return sql;
}

/** Lo que hace el dueño en el paso 5: la ÚLTIMA sentencia `ROLLBACK;` pasa a `COMMIT;`. */
export function toCommit(sql: string): string {
  const lines = sql.replace(/\s+$/, '').split('\n');
  const last = lines[lines.length - 1];
  if (last.trim() !== 'ROLLBACK;') throw new Error(`la última línea del guion debe ser «ROLLBACK;» (es «${last}»)`);
  lines[lines.length - 1] = 'COMMIT;';
  return lines.join('\n') + '\n';
}

/** §PRECIO-EVIDENCIA (20270114 + 20270115): el B congelado de a7232d7a no conoce `PriceEvidence` ni `PriceEvidenceBudget` (G-8 abortaría). */
export function revertPriceEvidence(schema: string): void {
  psqlOk(
    schema,
    `BEGIN;
DROP TABLE IF EXISTS "PriceEvidenceBudget", "PriceEvidence";
DELETE FROM "_prisma_migrations" WHERE migration_name IN ('20270114000000_price_evidence', '20270115000000_price_evidence_budget');
COMMIT;
`,
    'revertPriceEvidence',
  );
}
