/**
 * card-show-backup-list.service.ts — §CARDSHOW-PUERTA §2.3: la lista de respaldo, para cuando en la puerta no hay internet.
 *
 * Desde 2 h antes de abrir y hasta el cierre, UN correo interno por día de evento. El candado es la fila del día
 * (`FOR NO KEY UPDATE SKIP LOCKED`: otro proceso la salta y los escaneos, que solo la referencian, no esperan) y
 * `backupListSentAt` se escribe DESPUÉS de que el transporte aceptó; si falla, la siguiente vuelta lo reintenta.
 */
import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CardShowMailService } from '../card-show-mail.service';
import { passEntriesAllowed } from './card-show-gate.service';
import { dayToIso, zonedInstant } from './event-time.util';
import { shortName } from './card-show-tickets.service';

/** La lista sale desde este rato antes de abrir. */
export const BACKUP_LIST_LEAD_MS = 2 * 3_600_000;

const DAY_INCLUDE = { event: true } satisfies Prisma.CardShowEventDayInclude;
type DayRow = Prisma.CardShowEventDayGetPayload<{ include: typeof DAY_INCLUDE }>;

export interface BackupListRow {
  attendee: string;
  number: string;
  kind: 'day' | 'pass';
  isMinor: boolean;
}

@Injectable()
export class CardShowBackupListService {
  private readonly logger = new Logger(CardShowBackupListService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: CardShowMailService,
  ) {}

  async run(nowMs: number = Date.now()): Promise<{ sent: number; failed: number }> {
    const around = 2 * 86_400_000;
    const days = await this.prisma.cardShowEventDay.findMany({
      where: { backupListSentAt: null, date: { gte: new Date(nowMs - around), lte: new Date(nowMs + around) }, event: { isLegacy: false, cancelledAt: null } },
      include: DAY_INCLUDE,
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    const due = days.filter((d) => {
      const at = (hhmm: string): number => zonedInstant(dayToIso(d.date), hhmm, d.event.timezone);
      return at(d.opensAt) - BACKUP_LIST_LEAD_MS <= nowMs && nowMs <= at(d.closesAt);
    });
    let sent = 0;
    let failed = 0;
    for (const day of due) {
      try {
        const outcome = await this.send(day, nowMs);
        if (outcome === true) sent++;
        else if (outcome === false) failed++;
      } catch (e) {
        failed++;
        this.logger.warn(`Card Show: lista de respaldo del día ${day.id}: ${(e as Error).name}; se reintenta.`);
      }
    }
    return { sent, failed };
  }

  /** `null` = otro proceso la tiene o ya salió. */
  private send(day: DayRow, nowMs: number): Promise<boolean | null> {
    return this.prisma.$transaction(
      async (tx) => {
        const mine = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CardShowEventDay" WHERE "id" = ${day.id} AND "backupListSentAt" IS NULL FOR NO KEY UPDATE SKIP LOCKED`;
        if (mine.length === 0) return null;
        const accepted = await this.mail.sendBackupList(
          { dayId: day.id, date: dayToIso(day.date), eventName: day.event.name, rows: await this.rows(day, tx) },
        );
        if (!accepted) return false;
        await tx.cardShowEventDay.update({ where: { id: day.id }, data: { backupListSentAt: new Date(nowMs) } });
        return true;
      },
      { maxWait: 10_000, timeout: 60_000 },
    );
  }

  /**
   * Boletos `valid` de ese día y pases `valid` del año sin entrada en esa edición (los de compra `paid`), por nombre. De los
   * pases, solo los que aún tienen entradas: la lista no deja pasar a quien el lector diría `used_up`.
   */
  private async rows(day: DayRow, db: Prisma.TransactionClient): Promise<BackupListRow[]> {
    const select = { firstName: true, lastName: true, nameNorm: true, isMinor: true, order: { select: { number: true } } } as const;
    const tickets = await db.cardShowTicket.findMany({ where: { dayId: day.id, status: 'valid', order: { status: 'paid' } }, select });
    const passes = day.event.passEligible
      ? await db.cardShowPass.findMany({
          where: { status: 'valid', order: { status: 'paid' }, season: { year: day.date.getUTCFullYear() }, entries: { none: { eventId: day.eventId } } },
          select: { ...select, season: { select: { entries: true } }, refunds: { select: { source: true, reversedAt: true } }, _count: { select: { entries: true } } },
        })
      : [];
    return [...tickets.map((t) => ({ ...t, kind: 'day' as const })), ...passes.filter((p) => p._count.entries < passEntriesAllowed(p)).map((p) => ({ ...p, kind: 'pass' as const }))]
      .sort((a, b) => a.nameNorm.localeCompare(b.nameNorm) || a.order.number.localeCompare(b.order.number))
      .map((r) => ({ attendee: shortName(r.firstName, r.lastName), number: r.order.number, kind: r.kind, isMinor: r.isMinor }));
  }
}
