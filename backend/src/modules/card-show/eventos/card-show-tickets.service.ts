/**
 * card-show-tickets.service.ts — §CARDSHOW-BOLETOS §4/§5: lo público de un boleto o pase ya comprado.
 *
 * `check` solo LEE. La lista de campos es cerrada y `status` se decide con el boleto Y su compra: cualquier combinación no
 * nombrada es `void`. ⛔ Nunca correo, celular, monto ni apellido completo; el código no se escribe en ningún sitio.
 */
import { Injectable, Logger } from '@nestjs/common';
import { CardShowOrderStatus, CardShowTicketStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { CardShowTokensService } from '../card-show-tokens.service';
import { CardShowMailboxCapsService } from '../card-show-mailbox-caps.service';
import { CardShowService } from '../card-show.service';
import { normalizeEmail } from '../mailbox.util';
import { DELIVERY_INCLUDE, deliverableOf, yearIn } from './card-show-delivery.util';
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
  private readonly logger = new Logger(CardShowTicketsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: CardShowTokensService,
    private readonly cardShow: CardShowService,
    private readonly caps: CardShowMailboxCapsService,
  ) {}

  /**
   * «Reenviar mis boletos», lo que se decide ANTES de responder: la forma, el `formToken` y el tope del buzón (cuenta haya o no
   * compra). ⛔ Aquí no se busca ninguna compra. Devuelve el buzón a buscar DESPUÉS, o `null` si no hay nada que hacer.
   */
  async acceptResend(email: string, formToken: string, nowMs: number = Date.now()): Promise<string | null> {
    const form = this.tokens.verifyFormToken(formToken, 'leads', nowMs);
    if (form.status === 'invalid') throw BusinessException.badRequest('VALIDATION_ERROR', 'invalid form token', { field: 'formToken' });
    if (form.status === 'expired') throw BusinessException.badRequest('FORM_EXPIRED', 'form token expired');
    if (form.status === 'too_fast') return null;
    const mailbox = this.cardShow.mailboxHmac(normalizeEmail(email));
    try {
      return (await this.caps.reserveTicketResend(mailbox)) ? mailbox : null;
    } catch (e) {
      this.logger.warn(`Reenvío de boletos sin contador (${(e as Error).name}): se descarta.`);
      return null;
    }
  }

  /** La búsqueda, sin que nadie la espere. */
  resendLater(mailboxHmac: string): void {
    void this.enqueueResend(mailboxHmac).catch((e: Error) => this.logger.warn(`Reenvío de boletos falló (${e.name}).`));
  }

  /** Encola, solo si no lo está, cada compra pagada del buzón con algo que entregar. Sale a su correo guardado. */
  async enqueueResend(mailboxHmac: string, nowMs: number = Date.now()): Promise<void> {
    const orders = await this.prisma.cardShowTicketOrder.findMany({
      where: { mailboxHmac, status: 'paid', mailNextAttemptAt: null },
      include: DELIVERY_INCLUDE,
    });
    const ids = orders.filter((o) => deliverableOf(o, nowMs).count > 0).map((o) => o.id);
    if (!ids.length) return;
    await this.prisma.cardShowTicketOrder.updateMany({
      where: { id: { in: ids }, status: 'paid', mailNextAttemptAt: null },
      data: { mailNextAttemptAt: new Date(nowMs), mailAttempts: 0 },
    });
  }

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
