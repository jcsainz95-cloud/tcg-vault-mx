/**
 * card-show-cash-mail.service.ts — §CARDSHOW-PUERTA §3.1: el correo de cada corte y el aviso «corte sin cerrar» (2 h tras el
 * cierre con efectivo sin cortar). Los dos con reintento y una sola vez: la fila se bloquea (`SKIP LOCKED`: otro proceso la
 * salta) y se marca DESPUÉS de que el transporte aceptó. Lo corre la cola de cada minuto.
 */
import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CardShowMailService } from '../card-show-mail.service';
import { uncutCashOfDay, uncutCashWhere } from './card-show-cash.util';
import { dayToIso, zonedInstant } from './event-time.util';

/** El aviso de corte sin cerrar sale desde este rato después del cierre. */
export const CUT_REMINDER_AFTER_MS = 2 * 3_600_000;
const BATCH = 50;
const TX = { maxWait: 10_000, timeout: 60_000 };

type Tally = { sent: number; failed: number };

@Injectable()
export class CardShowCashMailService {
  private readonly logger = new Logger(CardShowCashMailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: CardShowMailService,
  ) {}

  async run(nowMs: number = Date.now()): Promise<Tally> {
    const tally: Tally = { sent: 0, failed: 0 };
    const cuts = await this.prisma.cardShowCashCut.findMany({ where: { emailSentAt: null }, select: { id: true }, orderBy: { closedAt: 'asc' }, take: BATCH });
    for (const { id } of cuts) await this.count(tally, `corte ${id}`, () => this.sendCut(id, nowMs));
    for (const id of await this.openDays(nowMs)) await this.count(tally, `aviso de corte sin cerrar del día ${id}`, () => this.sendOpen(id, nowMs));
    return tally;
  }

  private async count(tally: Tally, what: string, fn: () => Promise<boolean | null>): Promise<void> {
    try {
      const ok = await fn();
      if (ok === true) tally.sent++;
      else if (ok === false) tally.failed++;
    } catch (e) {
      tally.failed++;
      this.logger.warn(`Card Show: ${what}: ${(e as Error).name}; se reintenta.`);
    }
  }

  private sendCut(id: string, nowMs: number): Promise<boolean | null> {
    return this.prisma.$transaction(async (tx) => {
      const mine = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CardShowCashCut" WHERE "id" = ${id} AND "emailSentAt" IS NULL FOR NO KEY UPDATE SKIP LOCKED`;
      if (mine.length === 0) return null;
      const c = await tx.cardShowCashCut.findUniqueOrThrow({ where: { id }, include: { day: true, event: true } });
      const byDevice = await tx.cardShowTicketOrder.groupBy({ by: ['deviceLabel'], where: { cashCutId: id }, _sum: { totalCents: true }, _count: { _all: true }, orderBy: { deviceLabel: 'asc' } });
      const accepted = await this.mail.sendCashCut({
        cutId: c.id,
        date: dayToIso(c.day.date),
        eventName: c.event.name,
        seq: c.seq,
        expectedCents: c.expectedCents,
        countedCents: c.countedCents,
        diffCents: c.countedCents - c.expectedCents,
        closedByName: c.closedByName,
        note: c.note,
        byDevice: byDevice.map((g) => ({ label: g.deviceLabel, cents: g._sum.totalCents ?? 0, orders: g._count._all })),
      });
      if (!accepted) return false;
      await tx.cardShowCashCut.update({ where: { id }, data: { emailSentAt: new Date(nowMs) } });
      return true;
    }, TX);
  }

  /** Días ya pasados del cierre + 2 h, con efectivo sin cortar y sin aviso. */
  private async openDays(nowMs: number): Promise<string[]> {
    const days = await this.prisma.cardShowEventDay.findMany({
      where: { cutReminderSentAt: null, date: { lte: new Date(nowMs + 86_400_000) }, event: { isLegacy: false }, tickets: { some: { order: uncutCashWhere } } },
      include: { event: true },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
      take: BATCH,
    });
    return days.filter((d) => zonedInstant(dayToIso(d.date), d.closesAt, d.event.timezone) + CUT_REMINDER_AFTER_MS <= nowMs).map((d) => d.id);
  }

  private sendOpen(dayId: string, nowMs: number): Promise<boolean | null> {
    return this.prisma.$transaction(async (tx) => {
      const mine = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "CardShowEventDay" WHERE "id" = ${dayId} AND "cutReminderSentAt" IS NULL FOR NO KEY UPDATE SKIP LOCKED`;
      if (mine.length === 0) return null;
      const orders = await tx.cardShowTicketOrder.findMany({ where: uncutCashOfDay(dayId), select: { totalCents: true } });
      if (orders.length === 0) return null;
      const day = await tx.cardShowEventDay.findUniqueOrThrow({ where: { id: dayId }, include: { event: true } });
      const accepted = await this.mail.sendCashCutOpen({
        dayId,
        date: dayToIso(day.date),
        eventName: day.event.name,
        expectedCents: orders.reduce((sum, o) => sum + o.totalCents, 0),
        cashOrders: orders.length,
      });
      if (!accepted) return false;
      await tx.cardShowEventDay.update({ where: { id: dayId }, data: { cutReminderSentAt: new Date(nowMs) } });
      return true;
    }, TX);
  }
}
