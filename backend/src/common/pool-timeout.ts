import { Prisma } from '@prisma/client';
import { BusinessException } from './business.exception';

/**
 * ⭐ §PISO-COSTO M8 (gate qa 2026-12-02, B-1) — un timeout del POOL (`P2024`: no hubo conexión a tiempo) o de la TRANSACCIÓN (`P2028`: no cupo en su
 * ventana) en un verbo de PUBLICACIÓN no escribió nada: es «ocupado, reintenta», no un defecto (⇒ `503 BUSY_TRY_AGAIN`, `Retry-After`), nunca un 500.
 * Mapeo LOCAL a los verbos que lo piden (§0-T regla 3: ⛔ no hay mapeo global de Prisma). Cualquier otro error pasa igual.
 */
export function isPoolOrTxTimeout(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && (e.code === 'P2024' || e.code === 'P2028');
}

/** `503 BUSY_TRY_AGAIN` si `e` es un timeout de pool/tx; si no, `e` tal cual (para `throw busyIfTimeout(e)`). */
export function busyIfTimeout(e: unknown): unknown {
  return isPoolOrTxTimeout(e) ? BusinessException.retriable('BUSY_TRY_AGAIN', 'The server is busy; try again') : e;
}
