#!/usr/bin/env node
/*
 * scripts/pre-migrate-census.cjs — DO-3 (§BALL, BALL-24: docs/API_CONTRACT_BALL.md) · devops
 * ------------------------------------------------------------------------------------------
 * Imprime, ANTES de `prisma migrate deploy` (CMD de Dockerfile.backend), cuántas filas tienen
 * `CardProduct` y `OrderItem` en la base del entorno. Es la cifra que el contrato marca NO MEDIDO
 * (índice `(cardId, pattern)` sin CONCURRENTLY): queda en los deploy logs de Railway de cada arranque.
 *
 * Garantías:
 *  - SOLO LECTURA: una transacción `SET TRANSACTION READ ONLY` con `statement_timeout` de 5 s;
 *    solo `to_regclass` y `count(*)`. Sin parámetros externos (SQL fijo).
 *  - SIN SECRETOS EN EL LOG: nunca imprime DATABASE_URL ni el mensaje de error (puede llevar host o
 *    usuario); solo el código Prisma (`P1001`…) o el nombre de la clase de error.
 *  - NO ROMPE EL ARRANQUE: sale SIEMPRE 0 (error, tabla ausente, sin cliente, sin URL ⇒ «no_medido»);
 *    un temporizador de 20 s corta cualquier cuelgue. El CMD además lo envuelve en `|| true`.
 * Salida: UNA línea JSON (`evt: deploy.pre_migrate_census`) para el log estructurado.
 * Local:  DATABASE_URL=… node scripts/pre-migrate-census.cjs   (desde backend/ para resolver @prisma/client)
 */
'use strict';

const EVT = 'deploy.pre_migrate_census';
const TABLES = ['CardProduct', 'OrderItem'];
const HARD_TIMEOUT_MS = 20000;

function emit(fields) {
  try {
    process.stdout.write(JSON.stringify({ evt: EVT, ts: new Date().toISOString(), ...fields }) + '\n');
  } catch (_) {
    /* sin salida no hay nada más que hacer: el arranque sigue */
  }
}

function reasonOf(err) {
  if (err && typeof err.code === 'string' && /^P\d{4}$/.test(err.code)) return err.code;
  if (err && typeof err.errorCode === 'string' && /^P\d{4}$/.test(err.errorCode)) return err.errorCode;
  if (err && err.constructor && typeof err.constructor.name === 'string') return err.constructor.name.slice(0, 60);
  return 'error';
}

const timer = setTimeout(() => {
  emit({ status: 'no_medido', reason: 'timeout' });
  process.exit(0);
}, HARD_TIMEOUT_MS);

async function main() {
  if (!process.env.DATABASE_URL) {
    emit({ status: 'no_medido', reason: 'sin_DATABASE_URL' });
    return;
  }
  let PrismaClient;
  try {
    ({ PrismaClient } = require('@prisma/client'));
  } catch (_) {
    emit({ status: 'no_medido', reason: 'sin_cliente_prisma' });
    return;
  }
  const db = new PrismaClient({ log: [], errorFormat: 'minimal' });
  try {
    const counts = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '5s'");
      const out = {};
      for (const t of TABLES) {
        // Nombre de tabla de una lista FIJA (no entrada externa). Si la tabla aún no existe (base nueva), null.
        const [reg] = await tx.$queryRawUnsafe(`SELECT to_regclass('"${t}"')::text AS r`);
        if (!reg || reg.r == null) {
          out[t] = null;
          continue;
        }
        const [row] = await tx.$queryRawUnsafe(`SELECT count(*)::bigint AS n FROM "${t}"`);
        out[t] = Number(row.n);
      }
      return out;
    }, { timeout: 15000, maxWait: 5000 });
    emit({ status: 'ok', rows: counts, note: 'null = la tabla aún no existe' });
  } catch (err) {
    emit({ status: 'no_medido', reason: reasonOf(err) });
  } finally {
    try {
      await db.$disconnect();
    } catch (_) {
      /* ignorado */
    }
  }
}

main()
  .catch((err) => emit({ status: 'no_medido', reason: reasonOf(err) }))
  .finally(() => {
    clearTimeout(timer);
    process.exit(0);
  });
