/**
 * card-show-door.service.ts — §CARDSHOW-PUERTA §3 (E7): la compra ya capturada en la puerta: pendientes, consulta, cancelar y
 * el pago con tarjeta desde el celular del cliente. El alta vive en `card-show-orders.service.ts` (mismo candado y turno).
 *
 * Dinero: centavos enteros, los que se congelaron en el alta. Stripe SIEMPRE fuera de la transacción; todo cambio de estado
 * va bajo el candado de las compras y condicionado al PaymentIntent que se vio. ⛔ Sin datos personales en logs.
 */
import { Injectable } from '@nestjs/common';
import { CardShowTicketOrder } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { CardShowTokensService } from '../card-show-tokens.service';
import { doorClosed, doorPendingWhere, isDoorOpen, orderClosed, paymentInProgress } from './card-show-door.util';
import { expiredByClock, inCardShowOrdersTx } from './card-show-order-lock.util';
import { CardShowPaymentsService } from './card-show-payments.service';
import { CardShowSettlementService } from './card-show-settlement.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Veces que se vuelve a cancelar si mientras tanto apareció otro PaymentIntent (hay a lo más uno por compra). */
const INTENT_ROUNDS = 3;

export interface DoorPayment {
  number: string;
  totalCents: number;
  reservedUntil: string | null;
  holdSeconds: number | null;
  clientSecret: string;
}

export interface DoorOrderState {
  number: string;
  status: CardShowTicketOrder['status'];
  paymentMethod: CardShowTicketOrder['paymentMethod'];
  totalCents: number;
}

const stateOf = (o: CardShowTicketOrder): DoorOrderState => ({ number: o.number, status: o.status, paymentMethod: o.paymentMethod, totalCents: o.totalCents });

@Injectable()
export class CardShowDoorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: CardShowPaymentsService,
    private readonly settlement: CardShowSettlementService,
  ) {}

  /** La compra de PUERTA `id`; cualquier otra cosa ⇒ `404`. */
  private async doorOrder(id: string): Promise<CardShowTicketOrder> {
    const o = UUID.test(id) ? await this.prisma.cardShowTicketOrder.findUnique({ where: { id } }) : null;
    if (!o || o.channel !== 'door') throw BusinessException.notFound();
    return o;
  }

  /** `label`: quien paga (nombre e inicial) y cuántas personas más. Sin correo ni celular. */
  async pending(nowMs: number = Date.now()) {
    const rows = await this.prisma.cardShowTicketOrder.findMany({
      where: doorPendingWhere(nowMs),
      include: { _count: { select: { tickets: true } } },
      orderBy: [{ createdAt: 'asc' }, { number: 'asc' }],
    });
    return {
      items: rows.map((o) => {
        const more = o._count.tickets - 1;
        return {
          orderId: o.id,
          number: o.number,
          label: `${o.buyerFirstName} ${o.buyerLastName.charAt(0)}.${more > 0 ? ` + ${more} más` : ''}`,
          totalCents: o.totalCents,
          reservedUntil: o.reservedUntil?.toISOString() ?? null,
        };
      }),
    };
  }

  async get(id: string): Promise<DoorOrderState> {
    return stateOf(await this.doorOrder(id));
  }

  /** Cancela primero el cobro y después la compra. Idempotente; pagada ⇒ `409 CS_ORDER_CLOSED`. */
  async cancel(id: string, _nowMs: number = Date.now()): Promise<DoorOrderState> {
    let o = await this.doorOrder(id);
    for (let round = 0; round < INTENT_ROUNDS; round++) {
      if (o.paidAt) throw orderClosed();
      if (o.status !== 'pending') return stateOf(o);
      const seen = o.stripePaymentIntentId;
      if (seen && !(await this.payments.cancelIntent(o.id, seen))) throw paymentInProgress();
      const done = await inCardShowOrdersTx(this.prisma, 'door-cancel', async (tx) => {
        const cur = await tx.cardShowTicketOrder.findUniqueOrThrow({ where: { id } });
        if (cur.status !== 'pending' || cur.stripePaymentIntentId !== seen) return { again: true as const, cur };
        const next = await tx.cardShowTicketOrder.update({ where: { id }, data: { status: 'cancelled' } });
        await tx.cardShowTicket.updateMany({ where: { orderId: id, status: 'reserved' }, data: { status: 'cancelled' } });
        return { again: false as const, cur: next };
      });
      if (!done.again) return stateOf(done.cur);
      o = done.cur;
    }
    throw paymentInProgress();
  }

  /**
   * El cliente paga en su celular. Token malo o compra que no es de puerta ⇒ `404`. El PaymentIntent (`pi-cs-<orderId>`) se
   * crea aquí; su id se guarda bajo candado y, si la compra ya no está viva, se cancela y no se entrega.
   */
  async pay(id: string, token: string | undefined, nowMs: number = Date.now()): Promise<DoorPayment> {
    const o = UUID.test(id) && token ? await this.prisma.cardShowTicketOrder.findUnique({ where: { id } }) : null;
    if (!o || o.channel !== 'door' || !CardShowTokensService.matches(token as string, o.accessTokenHash)) throw BusinessException.notFound();
    if (o.status !== 'pending' || expiredByClock(o, nowMs)) throw orderClosed();
    await this.assertCardOpen(o, nowMs);

    let clientSecret: string;
    if (o.stripePaymentIntentId) {
      const pi = await this.payments.retrieveIntent(o.id, o.stripePaymentIntentId);
      if (pi.status === 'succeeded') await this.settlement.settlePaid(o.id, pi, nowMs);
      if (pi.status === 'succeeded' || pi.status === 'canceled') throw orderClosed();
      clientSecret = await this.payments.clientSecret(o.id, pi.id);
    } else {
      const pi = await this.payments.createIntent(o.id, o.totalCents);
      const alive = await inCardShowOrdersTx(this.prisma, 'door-pay', async (tx) => {
        const cur = await tx.cardShowTicketOrder.findUniqueOrThrow({ where: { id } });
        if (cur.status !== 'pending') return false;
        if (cur.stripePaymentIntentId === null) await tx.cardShowTicketOrder.update({ where: { id }, data: { stripePaymentIntentId: pi.id } });
        return true;
      });
      if (!alive) {
        await this.payments.cancelIntent(o.id, pi.id);
        throw orderClosed();
      }
      clientSecret = pi.clientSecret;
    }
    const until = o.reservedUntil;
    return {
      number: o.number,
      totalCents: o.totalCents,
      reservedUntil: until?.toISOString() ?? null,
      holdSeconds: until ? Math.max(0, Math.floor((until.getTime() - nowMs) / 1000)) : null,
      clientSecret,
    };
  }

  /** «Tarjeta en puerta» encendida y el día de sus boletos abierto ahora. */
  private async assertCardOpen(o: CardShowTicketOrder, nowMs: number): Promise<void> {
    const ticket = await this.prisma.cardShowTicket.findFirst({ where: { orderId: o.id }, include: { day: true, event: true } });
    if (!ticket?.day || ticket.event.cancelledAt || !ticket.event.doorCardEnabled || !isDoorOpen(ticket.day, ticket.event.timezone, nowMs)) throw doorClosed('card');
  }
}
