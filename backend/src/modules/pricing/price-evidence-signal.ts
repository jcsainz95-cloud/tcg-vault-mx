/**
 * price-evidence-signal.ts — §EVIDENCIA-FALLA PE-21: EL ÚNICO PUNTO de la señal «la evidencia de precio no se pudo leer» (modo `on`).
 *
 * `warn` con consumidor y NOMBRE del error (⛔ sin mensaje ni datos personales), máx. 1 por consumidor cada 10 min por proceso, y —si el llamador
 * pasa `prisma`— un `AuditLog` `pricing.evidence_alarm` `entityId='unreadable:<día UTC>'`, uno al día. Nunca lanza ni manda correo.
 * El escritor (PE-18) no pasa `prisma`: deja solo el `warn` (puede estar dentro de una transacción abortada).
 */
import type { PrismaService } from '../../prisma/prisma.service';

export const AUDIT_ALARM = 'pricing.evidence_alarm';
export const PRICE_EVIDENCE_UNREADABLE_LOCK_KEY = 91_140_006;
export const EVIDENCE_SIGNAL_WINDOW_MS = 10 * 60_000;

export type EvidenceConsumer = 'compra' | 'venta' | 'escritor' | 'reprecio' | 'candado';

const lastAt = new Map<EvidenceConsumer, number>();

/** Olvida el freno en memoria (pruebas). */
export function resetEvidenceSignal(): void {
  lastAt.clear();
}

const errorName = (e: unknown): string => (e instanceof Error ? e.name : 'error');

export async function signalEvidenceUnreadable(
  consumer: EvidenceConsumer,
  error: unknown,
  deps: { warn?: (msg: string) => void; prisma?: Pick<PrismaService, '$transaction'> },
): Promise<void> {
  const now = Date.now();
  const last = lastAt.get(consumer);
  if (last != null && now - last < EVIDENCE_SIGNAL_WINDOW_MS) return;
  lastAt.set(consumer, now);
  deps.warn?.(`price-evidence: evidencia ilegible en ${consumer} (${errorName(error)})`);
  if (!deps.prisma) return;
  const entityId = `unreadable:${new Date(now).toISOString().slice(0, 10)}`;
  try {
    await deps.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PRICE_EVIDENCE_UNREADABLE_LOCK_KEY})`;
      if ((await tx.auditLog.count({ where: { action: AUDIT_ALARM, entityId } })) > 0) return;
      await tx.auditLog.create({ data: { action: AUDIT_ALARM, entityType: 'PriceEvidence', entityId, after: { consumer, error: errorName(error) } } });
    });
  } catch (e) {
    deps.warn?.(`price-evidence: no se pudo registrar la alarma del día (${errorName(e)})`);
  }
}
