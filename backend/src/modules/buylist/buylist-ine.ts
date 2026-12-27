/**
 * §MESA-ALZA-TOTAL (docs/API_CONTRACT_MESA_ALZA_TOTAL.md) — la INE que pide un monto: qué cuenta como «válida» y las
 * marcas que se derivan de la bitácora (sin migración). ⛔ `KycProfile` aquí solo se LEE.
 */
import { Prisma } from '@prisma/client';
import type { MailPort } from '../mail/mail.port';
import { sellRequestIneRequestedTemplate } from './buylist-ine-mail.templates';
import { shortMailError } from './buylist-persona-mail-log';

/** La marca de «la espera»: la escribe quien frena el alza y la lee la regla 6 del barrido. */
export const RAISE_HELD_ACTION = 'buylist.raise.held';
/** El pedido de INE de una solicitud (uno) y el resultado de cada intento de su correo. Todo sobre `SellRequest`. */
export const INE_REQUESTED_ACTION = 'buylist.ine.requested';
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
  db: { auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown> } };
  mail: MailPort | undefined;
  logger: { warn(message: string): void; error(message: string): void };
};

/** UN intento del correo que pide la INE, con su resultado en la bitácora (`attempt` de {@link INE_MAIL_MAX_ATTEMPTS}). Nunca lanza. */
export async function sendIneRequestMail(
  { db, mail, logger }: IneMailDeps,
  sellRequestId: string,
  user: { name: string; email: string | null; locale: string | null },
  attempt: number,
): Promise<boolean> {
  if (!mail || !user.email) {
    logger.warn(`buylist INE mail skipped for ${sellRequestId}: ${mail ? 'no recipient email' : 'MAIL_PORT unavailable'}`);
    return false;
  }
  let error: string | null = null;
  try {
    await mail.send({ ...sellRequestIneRequestedTemplate({ folio: sellRequestId }, user.name, user.locale), to: user.email });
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
