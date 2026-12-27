/**
 * card-show-tickets.service.ts — §CARDSHOW-BOLETOS §4/§5: lo público de un boleto o pase ya comprado.
 *
 * `check` solo LEE. La lista de campos es cerrada y `status` se decide con el boleto Y su compra: cualquier combinación no
 * nombrada es `void`. ⛔ Nunca correo, celular, monto ni apellido completo; el código no se escribe en ningún sitio.
 */
import { Injectable } from '@nestjs/common';
import { CardShowOrderStatus, CardShowTicketStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { CardShowTokensService } from '../card-show-tokens.service';
import { yearIn } from './card-show-delivery.util';
import { dayToIso } from './event-time.util';

export type TicketState = 'paid' | 'pending' | 'void';

export interface TicketCheck {
  status: TicketState;
  kind: 'day' | 'pass';
  attendee: string;
  event: string | null;
  venue: string | null;
  date: string | null;
  arrivedAt: string | null;
  used: number | null;
  entries: number | null;
}

/** «Ana L.»: el nombre y la inicial del apellido. */
export const shortName = (firstName: string, lastName: string): string => {
  const initial = Array.from(lastName.trim())[0];
  return initial ? `${firstName} ${initial.toLocaleUpperCase('es-MX')}.` : firstName;
};

/** `voided`: evento cancelado, sin día o de año pasado. */
export function ticketState(row: CardShowTicketStatus, order: CardShowOrderStatus, voided: boolean): TicketState {
  if (voided) return 'void';
  if (row === 'valid' && order === 'paid') return 'paid';
  if (row === 'reserved' && order === 'pending') return 'pending';
  return 'void';
}

@Injectable()
export class CardShowTicketsService {
  constructor(private readonly prisma: PrismaService) {}

  async check(code: string, nowMs: number = Date.now()): Promise<TicketCheck> {
    const codeHash = CardShowTokensService.hash(code);
    const t = await this.prisma.cardShowTicket.findUnique({
      where: { codeHash },
      include: { order: { select: { status: true } }, event: true, day: true, arrivals: true },
    });
    if (t) {
      const date = t.day ? dayToIso(t.day.date) : null;
      const voided = !date || !!t.event.cancelledAt || Number(date.slice(0, 4)) < yearIn(nowMs, t.event.timezone);
      return {
        status: ticketState(t.status, t.order.status, voided),
        kind: 'day',
        attendee: shortName(t.firstName, t.lastName),
        event: t.event.name,
        venue: t.event.venueName,
        date,
        arrivedAt: t.arrivals.find((a) => a.dayId === t.dayId)?.arrivedAt.toISOString() ?? null,
        used: null,
        entries: null,
      };
    }
    const p = await this.prisma.cardShowPass.findUnique({
      where: { codeHash },
      include: { order: { select: { status: true } }, season: true, entries: { select: { id: true } }, refunds: { select: { source: true, reversedAt: true } } },
    });
    if (!p) throw BusinessException.notFound();
    // Un pase no es de la edición de la que cuelga su compra: cancelar un evento no lo anula (§3).
    const returned = p.refunds.filter((r) => !r.reversedAt && (r.source === 'cancel' || r.source === 'yearend')).length;
    return {
      status: ticketState(p.status, p.order.status, p.season.year < yearIn(nowMs, p.season.timezone)),
      kind: 'pass',
      attendee: shortName(p.firstName, p.lastName),
      event: null,
      venue: null,
      date: null,
      arrivedAt: null,
      used: p.entries.length,
      entries: Math.max(0, p.season.entries - returned),
    };
  }
}
