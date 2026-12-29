/**
 * card-show-door.service.ts — §CARDSHOW-PUERTA §3 y §3.1 (E7): la compra ya capturada en la puerta (pendientes, consulta,
 * cancelar, pago con tarjeta desde el celular del cliente, efectivo) y el corte de caja. El alta vive en `card-show-orders.service.ts` (mismo candado y turno).
 *
 * Dinero: centavos enteros, los que se congelaron en el alta. Stripe SIEMPRE fuera de la transacción; todo cambio de estado
 * va bajo el candado de las compras y condicionado al PaymentIntent que se vio. ⛔ Sin datos personales en logs.
 */
import { Injectable, Logger } from '@nestjs/common';
import { CardShowTicketOrder } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BusinessException } from '../../../common/business.exception';
import { taxBaseCentsOf } from '../../../common/money';
import { AuditService } from '../../audit/audit.service';
import { SettingsService } from '../../settings/settings.service';
import { CardShowTokensService } from '../card-show-tokens.service';
import { uncutCashOfDay, uncutCashWhere } from './card-show-cash.util';
import { CardShowContactsSyncService } from './card-show-contacts-sync.service';
import { DoorCutDto } from './card-show-door.dto';
import { arriveDoorTickets, doorClosed, doorPendingWhere, isDoorOpen, orderClosed, paymentInProgress } from './card-show-door.util';
import { CardShowGateService } from './card-show-gate.service';
import { dayToIso, todayInTz } from './event-time.util';
import { expiredByClock, inCardShowOrdersTx } from './card-show-order-lock.util';
import { CardShowPaymentsService } from './card-show-payments.service';
import { CardShowSettlementService } from './card-show-settlement.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** El cobro con tarjeta se cierra este rato antes de que venza el apartado (§11.1): quien paga al filo no queda fuera. */
export const DOOR_PAY_MARGIN_MS = 60_000;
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

export interface DoorCashResult {
  number: string;
  status: CardShowTicketOrder['status'];
  totalCents: number;
}

export interface DoorCutResult {
  seq: number;
  expectedCents: number;
  countedCents: number;
  diffCents: number;
}

export interface DoorCutDay {
  dayId: string;
  date: string;
  expectedCents: number;
  cashOrders: number;
  lastCut: (DoorCutResult & { closedByName: string; closedAt: string }) | null;
}

const cutResult = (c: { seq: number; expectedCents: number; countedCents: number }): DoorCutResult => ({
  seq: c.seq,
  expectedCents: c.expectedCents,
  countedCents: c.countedCents,
  diffCents: c.countedCents - c.expectedCents,
});
const cashResult = (o: CardShowTicketOrder): DoorCashResult => ({ number: o.number, status: o.status, totalCents: o.totalCents });
const paidInCash = (o: CardShowTicketOrder): boolean => o.status === 'paid' && o.paymentMethod === 'cash';

/** Qué compra admite efectivo. Cobrada con tarjeta ⇒ «hecho»; vencida, cancelada o devuelta ⇒ cerrada. */
function assertCashable(o: CardShowTicketOrder, nowMs: number): void {
  if (o.paymentMethod === 'card' && (o.status === 'paid' || o.status === 'disputed')) throw paymentInProgress();
  if (o.status !== 'pending' || o.paidAt || expiredByClock(o, nowMs)) throw orderClosed();
}

@Injectable()
export class CardShowDoorService {
  private readonly logger = new Logger(CardShowDoorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: CardShowPaymentsService,
    private readonly settlement: CardShowSettlementService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly contacts: CardShowContactsSyncService,
    private readonly gate: CardShowGateService,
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
    // Toda compra de puerta nace con reloj (15 min); sin él no se cobra con tarjeta.
    const until = o.reservedUntil ? new Date(o.reservedUntil.getTime() - DOOR_PAY_MARGIN_MS) : null;
    if (o.status !== 'pending' || !until || until.getTime() <= nowMs) throw orderClosed();
    await this.assertOpen(o, 'card', nowMs);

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
    return {
      number: o.number,
      totalCents: o.totalCents,
      reservedUntil: until.toISOString(),
      holdSeconds: Math.max(0, Math.floor((until.getTime() - nowMs) / 1000)),
      clientSecret,
    };
  }

  /**
   * §3: efectivo. PRIMERO se cancela el PaymentIntent si existe (si Stripe no deja ⇒ `409`, no se cobra); DESPUÉS, bajo el
   * candado, `pending` ⇒ `paid` con ese mismo PaymentIntent (si apareció otro, se repite). Sin cobro con tarjeta no se toca
   * Stripe. Repetido ⇒ la misma respuesta. Vencida por reloj (aunque el trabajo no haya corrido) ⇒ se cancela su cobro, se
   * vence y `409 CS_ORDER_CLOSED` (§11.1).
   */
  async cash(id: string, deviceLabel?: string, nowMs: number = Date.now()): Promise<DoorCashResult> {
    const { ivaRatePct } = await this.settings.getIvaDials();
    let o = await this.doorOrder(id);
    for (let round = 0; round < INTENT_ROUNDS; round++) {
      if (paidInCash(o)) return cashResult(o);
      if (o.status === 'pending' && !o.paidAt && expiredByClock(o, nowMs)) {
        await this.closeExpired(o);
        throw orderClosed();
      }
      assertCashable(o, nowMs);
      await this.assertOpen(o, 'cash', nowMs);
      const seen = o.stripePaymentIntentId;
      if (seen && !(await this.payments.cancelIntent(o.id, seen))) throw paymentInProgress();
      const step = await inCardShowOrdersTx(this.prisma, 'door-cash', async (tx) => {
        const cur = await tx.cardShowTicketOrder.findUniqueOrThrow({ where: { id } });
        if (paidInCash(cur)) return { done: true as const, cur, charged: false };
        assertCashable(cur, nowMs);
        if (cur.stripePaymentIntentId !== seen) return { done: false as const, cur, charged: false };
        const paid = await tx.cardShowTicketOrder.update({
          where: { id },
          data: {
            status: 'paid',
            paidAt: new Date(nowMs),
            paymentMethod: 'cash',
            failureReason: null,
            ivaCents: cur.totalCents - taxBaseCentsOf(cur.totalCents, ivaRatePct),
            stripeFeeCents: 0,
            deviceLabel: deviceLabel || null,
            mailNextAttemptAt: new Date(nowMs),
            mailAttempts: 0,
          },
        });
        await tx.cardShowTicket.updateMany({ where: { orderId: id, status: 'reserved' }, data: { status: 'valid' } });
        await arriveDoorTickets(tx, id, nowMs);
        // ⛔ Sin datos personales (tampoco la etiqueta libre del aparato).
        await this.audit.log(
          { actorUserId: null, actorRole: null, action: 'card_show.cash_sale', entityType: 'CardShowTicketOrder', entityId: id, after: { number: paid.number, totalCents: paid.totalCents } },
          tx,
        );
        return { done: true as const, cur: paid, charged: true };
      });
      if (step.done) {
        // Después del commit y sin tumbar el cobro: el contacto tiene su propio trabajo de cada hora.
        if (step.charged) await this.contacts.run(step.cur.mailboxHmac).catch((e: Error) => this.logger.warn(`Compra ${id}: contacto pendiente (${e.name}).`));
        return cashResult(step.cur);
      }
      o = step.cur;
    }
    throw paymentInProgress();
  }

  /**
   * §11.1: cancela el cobro y vence la compra. Si Stripe no confirma la cancelación, se queda `pending` para que el trabajo de
   * cada minuto lo reintente; ya está muerta por reloj, y un cobro que entre se devuelve.
   */
  private async closeExpired(o: CardShowTicketOrder): Promise<void> {
    if (o.stripePaymentIntentId && !(await this.payments.cancelIntent(o.id, o.stripePaymentIntentId))) return;
    await this.settlement.expireUnpaid(o.id, o.stripePaymentIntentId ? {} : { noIntent: true });
  }

  // ───────────────────────────── corte de caja (§3.1) ─────────────────────────────

  /** Hoy y todo día con efectivo sin cortar. */
  async cut(nowMs: number = Date.now()): Promise<{ days: DoorCutDay[] }> {
    const [today] = await this.gate.todayDays(nowMs);
    const uncut = await this.prisma.cardShowTicketOrder.findMany({ where: uncutCashWhere, select: { totalCents: true, tickets: { select: { dayId: true }, take: 1 } } });
    const sums = new Map<string, { expectedCents: number; cashOrders: number }>();
    if (today) sums.set(today.id, { expectedCents: 0, cashOrders: 0 });
    for (const o of uncut) {
      const dayId = o.tickets[0]?.dayId;
      if (!dayId) continue;
      const sum = sums.get(dayId) ?? { expectedCents: 0, cashOrders: 0 };
      sums.set(dayId, { expectedCents: sum.expectedCents + o.totalCents, cashOrders: sum.cashOrders + 1 });
    }
    const days = await this.prisma.cardShowEventDay.findMany({
      where: { id: { in: [...sums.keys()] } },
      include: { cashCuts: { orderBy: { seq: 'desc' }, take: 1 } },
      orderBy: [{ date: 'asc' }, { id: 'asc' }],
    });
    return {
      days: days.map((d) => {
        const last = d.cashCuts[0];
        return {
          dayId: d.id,
          date: dayToIso(d.date),
          ...sums.get(d.id)!,
          lastCut: last ? { ...cutResult(last), closedByName: last.closedByName, closedAt: last.closedAt.toISOString() } : null,
        };
      }),
    };
  }

  /**
   * Cierra el corte del día con el MISMO candado que cobra: lo esperado se calcula dentro y cada compra queda en un solo
   * corte. Mismo `clientKey` ⇒ el mismo corte. Si lo esperado ya no es el que se vio ⇒ `409 CS_CUT_EXPECTED_CHANGED`
   * (§11.3). Distinto de lo esperado sin nota ⇒ `400 CS_CUT_NOTE_REQUIRED`.
   */
  async closeCut(dto: DoorCutDto, nowMs: number = Date.now()): Promise<{ created: boolean; cut: DoorCutResult }> {
    return inCardShowOrdersTx(this.prisma, 'door-cut', async (tx) => {
      const prior = await tx.cardShowCashCut.findUnique({ where: { clientKey: dto.clientKey } });
      if (prior) return { created: false, cut: cutResult(prior) };
      const day = await tx.cardShowEventDay.findUnique({ where: { id: dto.dayId }, include: { event: true } });
      if (!day || day.event.isLegacy || dayToIso(day.date) > todayInTz(nowMs, day.event.timezone)) throw BusinessException.notFound();
      const orders = await tx.cardShowTicketOrder.findMany({ where: uncutCashOfDay(day.id), select: { id: true, totalCents: true } });
      const expectedCents = orders.reduce((sum, o) => sum + o.totalCents, 0);
      if (expectedCents !== dto.seenExpectedCents) {
        throw BusinessException.conflict('CS_CUT_EXPECTED_CHANGED', 'CS_CUT_EXPECTED_CHANGED', { expectedCents });
      }
      const note = dto.note?.trim() || null;
      if (dto.countedCents !== expectedCents && !note) {
        throw BusinessException.badRequest('CS_CUT_NOTE_REQUIRED', 'note required when the count does not balance', { field: 'note' });
      }
      const last = await tx.cardShowCashCut.aggregate({ where: { eventId: day.eventId, dayId: day.id }, _max: { seq: true } });
      const row = await tx.cardShowCashCut.create({
        data: {
          eventId: day.eventId,
          dayId: day.id,
          seq: (last._max.seq ?? 0) + 1,
          expectedCents,
          countedCents: dto.countedCents,
          note,
          closedByName: dto.closedByName,
          clientKey: dto.clientKey,
          closedAt: new Date(nowMs),
        },
      });
      await tx.cardShowTicketOrder.updateMany({ where: { id: { in: orders.map((o) => o.id) } }, data: { cashCutId: row.id } });
      return { created: true, cut: cutResult(row) };
    });
  }

  /** La casilla del método encendida y el día de sus boletos abierto ahora. */
  private async assertOpen(o: CardShowTicketOrder, method: 'card' | 'cash', nowMs: number): Promise<void> {
    const ticket = await this.prisma.cardShowTicket.findFirst({ where: { orderId: o.id }, include: { day: true, event: true } });
    const enabled = method === 'card' ? ticket?.event.doorCardEnabled : ticket?.event.cashEnabled;
    if (!ticket?.day || ticket.event.cancelledAt || !enabled || !isDoorOpen(ticket.day, ticket.event.timezone, nowMs)) throw doorClosed(method);
  }
}
