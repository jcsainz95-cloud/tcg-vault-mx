/**
 * §BUYLIST-PERSONA criterio 6 / §4 (b) — el correo «en persona» NO tiene cola: intento inmediato post-commit y, si falla, reintento del
 * barrido, máx. {@link PERSONA_MAIL_MAX_ATTEMPTS} intentos EN TOTAL. El estado se deriva de la bitácora (sin migración):
 *  - `buylist.persona.mail_failed`  `{ kind, eventKey, attempt, error, params }`  (un intento fallido)
 *  - `buylist.persona.mail_sent`    `{ kind, eventKey, attempt }`                 (entregado: cierra el evento)
 *  - `buylist.persona.mail_gave_up` `{ kind, eventKey, attempts, reason }`        (3 fallos u obsoleto: cierra el evento)
 * `eventKey` identifica el hecho que originó el correo (ISO de la marca / del cierre) para que dos marcas distintas no se mezclen.
 */
import { Prisma } from '@prisma/client';

export const PERSONA_MAIL_MAX_ATTEMPTS = 3;
export type PersonaMailKind = 'mark' | 'unmark' | 'deadline_close';
export interface PersonaMailParams {
  netCents?: number;
  deadlineDays?: number;
  guideCancelled?: boolean;
}

type AuditWriter = { auditLog: { create(args: { data: Prisma.AuditLogUncheckedCreateInput }): Promise<unknown> } };

export async function recordPersonaMail(
  db: AuditWriter,
  id: string,
  action: 'mail_sent' | 'mail_failed' | 'mail_gave_up',
  after: Record<string, unknown>,
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorUserId: null,
      actorRole: null,
      action: `buylist.persona.${action}`,
      entityType: 'SellRequest',
      entityId: id,
      after: after as Prisma.InputJsonValue,
    },
  });
}

/** Mensaje de error corto y sin datos personales (el texto del proveedor puede traer el correo del destinatario). */
export function shortMailError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.replace(/[^\s@]+@[^\s@]+/g, '[email]').slice(0, 120);
}
