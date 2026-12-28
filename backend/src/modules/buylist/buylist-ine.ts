/**
 * §MESA-ALZA-TOTAL (docs/API_CONTRACT_MESA_ALZA_TOTAL.md) — la INE que pide un monto: qué cuenta como «válida» y las
 * marcas que se derivan de la bitácora (sin migración). ⛔ `KycProfile` aquí solo se LEE.
 */
import { Prisma } from '@prisma/client';
import { SELL_REQUEST_LIVE_STATES } from '../../common/sell-request-states';
import type { MailPort } from '../mail/mail.port';
import { sellRequestIneRequestedTemplate } from './buylist-ine-mail.templates';
import { shortMailError } from './buylist-persona-mail-log';

/** La marca de «la espera»: la escribe quien frena el alza y la lee la regla 6 del barrido. */
export const RAISE_HELD_ACTION = 'buylist.raise.held';
/** El pedido de INE de una solicitud (uno), cada intento de su correo (anotado ANTES de enviar) y su resultado. Todo sobre `SellRequest`. */
export const INE_REQUESTED_ACTION = 'buylist.ine.requested';
export const INE_MAIL_ATTEMPT_ACTION = 'buylist.ine.mail_attempt';
export const INE_MAIL_SENT_ACTION = 'buylist.ine.mail_sent';
export const INE_MAIL_FAILED_ACTION = 'buylist.ine.mail_failed';
export const INE_MAIL_MAX_ATTEMPTS = 3;

/** Regla 4 — UNA definición para ofertar, autorizar y alza. */
export type IneState = 'ok' | 'missing' | 'rejected';

/**
 * «INE válida» = las DOS llaves en el expediente **y** `kycStatus !== 'rejected'`. ⛔ Nunca `SellRequest.ineProvided`
 * (foto del alta) ni el cotejo «en persona».
 */
export function ineStateOf(
  kyc: { ineFrontKey?: string | null; ineBackKey?: string | null; kycStatus?: string | null } | null | undefined,
): IneState {
  if (kyc?.kycStatus === 'rejected') return 'rejected';
  return kyc?.ineFrontKey && kyc.ineBackKey ? 'ok' : 'missing';
}

export type RaiseHeldReason = 'ine_missing' | 'ine_rejected' | 'operator_cap' | 'request_cap';

/** «La espera»: un alza que frenamos nosotros. Lo que se anota en la bitácora tras deshacer la transacción. */
export interface RaiseHeld {
  sellRequestId: string;
  itemId: string;
  grossCents: number;
  reason: RaiseHeldReason;
  /** Solo el `422` `missing` de `approve`/`adjust`: alguien confirmó la cifra y falta el archivo ⇒ se pide la INE. */
  requestIne: boolean;
}

const HELD = new WeakMap<object, RaiseHeld>();

/** Marca el error de un freno para que quien abrió la transacción sepa qué anotar DESPUÉS del rollback. */
export function raiseHeld<E extends object>(error: E, info: RaiseHeld): E {
  HELD.set(error, info);
  return error;
}

export function raiseHeldOf(error: unknown): RaiseHeld | undefined {
  return typeof error === 'object' && error !== null ? HELD.get(error) : undefined;
}

type IneMailDeps = {
  db: {
    $transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T>;
    auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown> };
  };
  mail: MailPort | undefined;
  logger: { warn(message: string): void; error(message: string): void };
};

/**
 * Anota el intento ANTES de enviar, con la solicitud `FOR UPDATE` («Tope», 2026-12-27). `null` = no sale: solicitud muerta o con INE
 * válida, sin destinatario, ya enviado, {@link INE_MAIL_MAX_ATTEMPTS} intentos gastados, o (con `olderThan`) el último intento
 * —o el `requested`, si no hay ninguno— todavía reciente. Cuenta INTENTOS, no resultados.
 */
async function claimIneMailAttempt({ db, logger }: IneMailDeps, sellRequestId: string, olderThan: Date | undefined) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SellRequest" WHERE id = ${sellRequestId} FOR UPDATE`;
    const row = await tx.sellRequest.findFirst({
      where: { id: sellRequestId, status: { in: [...SELL_REQUEST_LIVE_STATES] }, closedAt: null },
      select: {
        user: { select: { name: true, email: true, locale: true, kycProfile: { select: { ineFrontKey: true, ineBackKey: true, kycStatus: true } } } },
      },
    });
    if (!row || ineStateOf(row.user.kycProfile) === 'ok') return null;
    if (!row.user.email) {
      logger.warn(`buylist INE mail skipped for ${sellRequestId}: no recipient email`);
      return null;
    }
    const logs = await tx.auditLog.findMany({
      where: { entityType: 'SellRequest', entityId: sellRequestId, action: { in: [INE_REQUESTED_ACTION, INE_MAIL_ATTEMPT_ACTION, INE_MAIL_SENT_ACTION] } },
      select: { action: true, createdAt: true },
    });
    if (logs.some((l) => l.action === INE_MAIL_SENT_ACTION)) return null;
    const attempts = logs.filter((l) => l.action === INE_MAIL_ATTEMPT_ACTION);
    if (attempts.length >= INE_MAIL_MAX_ATTEMPTS) return null;
    if (olderThan) {
      const last = Math.max(...(attempts.length > 0 ? attempts : logs).map((l) => l.createdAt.getTime()));
      if (!(last < olderThan.getTime())) return null;
    }
    const attempt = attempts.length + 1;
    await tx.auditLog.create({
      data: { actorUserId: null, actorRole: null, action: INE_MAIL_ATTEMPT_ACTION, entityType: 'SellRequest', entityId: sellRequestId, after: { attempt } },
    });
    return { user: row.user, email: row.user.email, attempt };
  });
}

/**
 * UN envío del correo que pide la INE: primero el intento anotado (sin anotación o sin correo posible, no sale) y después el resultado.
 * `olderThan` solo lo pone el barrido. Nunca lanza.
 */
export async function sendIneRequestMail(deps: IneMailDeps, sellRequestId: string, olderThan?: Date): Promise<boolean> {
  const { db, mail, logger } = deps;
  if (!mail) {
    logger.warn(`buylist INE mail skipped for ${sellRequestId}: MAIL_PORT unavailable`);
    return false;
  }
  let claim: Awaited<ReturnType<typeof claimIneMailAttempt>>;
  try {
    claim = await claimIneMailAttempt(deps, sellRequestId, olderThan);
  } catch (e) {
    logger.error(`buylist INE mail attempt not recorded for ${sellRequestId}: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
  if (!claim) return false;
  const { user, email, attempt } = claim;
  let error: string | null = null;
  try {
    await mail.send({ ...sellRequestIneRequestedTemplate({ folio: sellRequestId }, user.name, user.locale), to: email });
  } catch (e) {
    error = shortMailError(e);
    logger.error(`buylist INE mail failed for ${sellRequestId}: ${error}`);
  }
  try {
    await db.auditLog.create({
      data: {
        actorUserId: null,
        actorRole: null,
        action: error == null ? INE_MAIL_SENT_ACTION : INE_MAIL_FAILED_ACTION,
        entityType: 'SellRequest',
        entityId: sellRequestId,
        after: error == null ? { attempt } : { attempt, error },
      },
    });
  } catch (e) {
    logger.error(`buylist INE mail log failed for ${sellRequestId}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return error == null;
}
