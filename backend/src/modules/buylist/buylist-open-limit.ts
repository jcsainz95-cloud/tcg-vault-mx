import { Prisma, PrismaClient } from '@prisma/client';
import { SELL_REQUEST_TERMINAL_STATES } from '../../common/sell-request-states';

/**
 * §FOTO-STOCK §8 — máximo de solicitudes de venta abiertas por PERSONA (userId o `KycProfile.clabeHmac`). Es un CONTEO, no dinero.
 * Sin candado: lo serializa la tx SERIALIZABLE de `createRequest` (el conteo y el `create` forman el conflicto rw).
 */
type Db = PrismaClient | Prisma.TransactionClient;

/** Ajuste `buylist_max_open_requests` (ConfigSetting): entero 1..20, default 3 (fila ausente o corrupta ⇒ 3). */
export const BUYLIST_MAX_OPEN_KEY = 'buylist_max_open_requests';
export const BUYLIST_MAX_OPEN_DEFAULT = 3;
export const BUYLIST_MAX_OPEN_MIN = 1;
export const BUYLIST_MAX_OPEN_MAX = 20;

export function sanitizeMaxOpen(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= BUYLIST_MAX_OPEN_MIN && v <= BUYLIST_MAX_OPEN_MAX ? v : BUYLIST_MAX_OPEN_DEFAULT;
}

export async function readMaxOpen(db: Db): Promise<number> {
  const row = await db.configSetting.findUnique({ where: { key: BUYLIST_MAX_OPEN_KEY } });
  return sanitizeMaxOpen(row?.valueJson);
}

/**
 * Abiertas de la persona = `status NOT IN` terminales, por solicitud. `clabeHmac` (índice ciego) suma a las demás cuentas con la
 * misma CLABE; sin él, solo `userId`. Solo devuelve la suma: ningún id ni dato de otra cuenta.
 */
export async function countOpenRequests(db: Db, userId: string, clabeHmac: string | null): Promise<number> {
  return db.sellRequest.count({
    where: {
      status: { notIn: [...SELL_REQUEST_TERMINAL_STATES] },
      OR: [{ userId }, ...(clabeHmac ? [{ user: { kycProfile: { clabeHmac } } }] : [])],
    },
  });
}
