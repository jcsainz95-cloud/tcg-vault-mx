/**
 * card-show-delivery.util.ts — §CARDSHOW-BOLETOS §5/§6: qué boletos y pases de una compra se pueden ENTREGAR hoy. La usan la
 * cola de correos y «Reenviar mis boletos»: boleto `valid` de un evento sin cancelar ni terminar; pase `valid` de este año o
 * posterior (un pase no es de la edición de la que cuelga su compra).
 */
import { CardShowTicketStatus, Prisma } from '@prisma/client';
import { eventWindow } from './event-stage.util';
import { todayInTz } from './event-time.util';

export const DELIVERY_INCLUDE = {
  tickets: { include: { day: true, event: { include: { days: true } } } },
  passes: { include: { season: true } },
} satisfies Prisma.CardShowTicketOrderInclude;

export type DeliveryOrder = Prisma.CardShowTicketOrderGetPayload<{ include: typeof DELIVERY_INCLUDE }>;

export const yearIn = (nowMs: number, timezone: string): number => Number(todayInTz(nowMs, timezone).slice(0, 4));

export function deliverableOf(o: DeliveryOrder, nowMs: number, statuses: readonly CardShowTicketStatus[] = ['valid']) {
  const tickets = o.tickets.filter((t) => {
    if (!statuses.includes(t.status) || !t.day || t.event.cancelledAt) return false;
    const { end } = eventWindow(t.event, t.event.days);
    return end !== null && nowMs <= end;
  });
  const passes = o.passes.filter((x) => statuses.includes(x.status) && yearIn(nowMs, x.season.timezone) <= x.season.year);
  return { tickets, passes, count: tickets.length + passes.length };
}
