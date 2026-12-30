/**
 * card-show-settlement.service.ts — §CARDSHOW-BOLETOS §1 y §6: TODO cambio de estado de una compra que mueve dinero (cobro, pago
 * tardío, vencimiento, reembolso, disputa). Lo llaman los avisos de Stripe y los trabajos de reloj: la MISMA transición,
 * idempotente y repetible.
 *
 * Reglas:
 *  - Cada transición va en una transacción serializable que toma primero el candado de las compras. Stripe SIEMPRE fuera de ella.
 *  - Centavos enteros. No se recalcula nada al cobrar: manda lo congelado en la compra (el IVA se congela al pagar).
 *  - La decisión de devolver un pago no honrado se ESCRIBE (`failureReason`) antes de llamar a Stripe: si la llamada falla, el
 *    trabajo de cada minuto la repite y nadie la «honra» después.
 *  - Lo que hay que avisar queda MARCADO en su fila de `CardShowRefund` (`noticeSentAt` nulo y `noticeNextAttemptAt`); el envío
 *    es de la cola de correos.
 *  - ⛔ Sin datos personales, códigos ni tokens en logs, auditoría o `metadata`.
 */
import { Injectable, Logger } from '@nestjs/common';
import { CardShowOrderStatus, CardShowRefund, CardShowRefundSource, CardShowTicketOrder, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { taxBaseCentsOf } from '../../../common/money';
import { SettingsService } from '../../settings/settings.service';
import { liveAt, takenByDay } from './card-show-boletos.service';
import { arriveDoorTickets } from './card-show-door.util';
import { CardShowContactsSyncService } from './card-show-contacts-sync.service';
import { expiredByClock, inCardShowOrdersTx, isOnPayment } from './card-show-order-lock.util';
import { CardShowPaymentsService, StripeRefundLite } from './card-show-payments.service';
import { dayIsOpen, editionsOfYear, passSaleState } from './event-sales.util';

/** `failureReason` de una compra cobrada que NO se honra: devolución por hacer / hecha. */
export const AUTO_REFUND_PENDING = 'auto_refund_pending';
export const AUTO_REFUNDED = 'auto_refunded';
export const isAutoRefundMarker = (reason: string | null): boolean => reason === AUTO_REFUND_PENDING || reason === AUTO_REFUNDED;

export const MAX_DECLINED_PAYMENTS = 5;

/** Lo que se lee del PaymentIntent cobrado (del aviso o de la consulta a Stripe). */
export interface ChargedIntent {
  id: string;
  amount: number;
  amount_received?: number | null;
  currency: string;
}

export interface DisputeLite {
  id: string;
  status: string;
  amountCents: number;
  created: number | null;
}

type Tx = Prisma.TransactionClient;
type RefundRow = Pick<CardShowRefund, 'source' | 'amountCents' | 'reversedAt' | 'refundedAt' | 'stripeRefundId'>;

const isDead = (status: string): boolean => status === 'failed' || status === 'canceled';
const dateOf = (seconds: number | null, nowMs: number): Date => new Date(seconds ? seconds * 1000 : nowMs);
/** Marca «hay que avisar» (también al revertirse: se vuelve a avisar). */
const noticePending = (nowMs: number) => ({ noticeSentAt: null, noticeAttempts: 0, noticeNextAttemptAt: new Date(nowMs) });

@Injectable()
export class CardShowSettlementService {
  private readonly logger = new Logger(CardShowSettlementService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: CardShowPaymentsService,
    private readonly settings: SettingsService,
    private readonly contacts: CardShowContactsSyncService,
  ) {}

  private tx<T>(label: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return inCardShowOrdersTx(this.prisma, label, fn);
  }

  /** La compra de un PaymentIntent. Si el proceso cayó antes de colgárselo, se adopta por `metadata.orderId`. */
  async orderOfIntent(paymentIntentId: string, metadataOrderId?: string): Promise<{ id: string } | null> {
    const byIntent = { where: { stripePaymentIntentId: paymentIntentId }, select: { id: true } };
    const linked = await this.prisma.cardShowTicketOrder.findUnique(byIntent);
    if (linked || !metadataOrderId || !/^[0-9a-f-]{36}$/i.test(metadataOrderId)) return linked;
    await this.prisma.cardShowTicketOrder.updateMany({ where: { id: metadataOrderId, stripePaymentIntentId: null, OR: [{ paymentMethod: null }, { paymentMethod: 'card' }] }, data: { stripePaymentIntentId: paymentIntentId } });
    const adopted = await this.prisma.cardShowTicketOrder.findUnique(byIntent);
    return adopted;
  }

  /** El PaymentIntent que tiene la compra `id`, si esa compra existe. */
  async intentOfOrder(id: string): Promise<string | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    return (await this.prisma.cardShowTicketOrder.findUnique({ where: { id }, select: { stripePaymentIntentId: true } }))?.stripePaymentIntentId ?? null;
  }

  // ───────────────────────────── cobro ─────────────────────────────

  /** El cobro entró: paga la compra o, si no se puede honrar, devuelve todo. Lanza si Stripe no deja devolver (se reintenta). */
  async settlePaid(orderId: string, pi: ChargedIntent, nowMs: number = Date.now()): Promise<void> {
    if ((await this.registerPayment(orderId, pi, nowMs)) === 'refund') await this.autoRefund(orderId, nowMs);
  }

  /**
   * Registra el cobro (una sola vez). `refund` ⇒ no se honra y falta devolver. Monto o moneda distintos, o pago tardío sin
   * lugar / sin condiciones (§1), nunca quedan `paid`. En la PUERTA todo pago tardío se devuelve, aunque quepa: la compra
   * vencida por reloj está muerta y puede haberse vuelto a cobrar en efectivo (§CARDSHOW-PUERTA §11.1).
   */
  private async registerPayment(orderId: string, pi: ChargedIntent, nowMs: number): Promise<'paid' | 'refund' | 'noop'> {
    const { ivaRatePct } = await this.settings.getIvaDials();
    const received = pi.amount_received ?? pi.amount;
    const startedAt = Date.now();
    const result = await this.tx('paid', async (tx) => {
      const o = await tx.cardShowTicketOrder.findUnique({ where: { id: orderId } });
      if (!o) return { kind: 'noop' as const };
      if (o.failureReason === AUTO_REFUND_PENDING) return { kind: 'refund' as const };
      const open = o.status === 'pending' || o.status === 'expired' || o.status === 'cancelled';
      if (o.paidAt || !open || o.failureReason === AUTO_REFUNDED) return { kind: 'noop' as const };

      const mismatch = received !== o.totalCents || pi.currency !== 'mxn';
      // El reloj del aviso MÁS lo que esperó aquí (ya con el candado): quien compró mientras tanto pudo ver vencido este
      // apartado y tomar el lugar. La compra sin apartado (§12.1) es SIEMPRE pago tardío.
      const lockedNow = nowMs + (Date.now() - startedAt);
      const late = o.status !== 'pending' || isOnPayment(o) || expiredByClock(o, lockedNow);
      if (mismatch || (late && (o.channel === 'door' || !(await this.stillFits(tx, o, lockedNow))))) {
        if (mismatch) this.logger.error(`Compra ${o.id}: monto o moneda del cobro no coinciden (esperado ${o.totalCents} mxn, recibido ${received} ${pi.currency}); se devuelve.`);
        await tx.cardShowTicketOrder.update({ where: { id: o.id }, data: { status: 'expired', failureReason: AUTO_REFUND_PENDING, paymentMethod: 'card' } });
        await this.closeRows(tx, o.id, ['reserved'], 'expired');
        return { kind: 'refund' as const };
      }
      await tx.cardShowTicketOrder.update({
        where: { id: o.id },
        data: {
          status: 'paid',
          paidAt: new Date(nowMs),
          paymentMethod: 'card',
          failureReason: null,
          ivaCents: o.totalCents - taxBaseCentsOf(o.totalCents, ivaRatePct),
          mailNextAttemptAt: new Date(nowMs),
          mailAttempts: 0,
        },
      });
      await this.closeRows(tx, o.id, ['reserved', 'expired'], 'valid');
      if (o.channel === 'door') await arriveDoorTickets(tx, o.id, nowMs);
      return { kind: 'paid' as const, mailboxHmac: o.mailboxHmac, paymentIntentId: o.stripePaymentIntentId };
    });
    if (result.kind === 'paid') {
      // Después del commit y sin tumbar el cobro: los dos tienen su propio reintento (trabajos de cada hora y de 5 minutos).
      await this.contacts.run(result.mailboxHmac).catch((e: Error) => this.logger.warn(`Compra ${orderId}: contacto pendiente (${e.name}).`));
      await this.captureFee(orderId, result.paymentIntentId);
    }
    return result.kind;
  }

  /** §1 «pago tardío» de una compra en línea: cabe, sigue anunciado y sin cancelar, y su día (boleto) o la venta (pase) no ha cerrado. */
  private async stillFits(tx: Tx, o: CardShowTicketOrder, nowMs: number): Promise<boolean> {
    const ev = await tx.cardShowEvent.findUnique({ where: { id: o.eventId }, include: { days: true } });
    if (!ev || ev.cancelledAt) return false;
    if (!ev.announceAt || ev.announceAt.getTime() > nowMs) return false;
    if (o.kind === 'day') {
      const mine = await tx.cardShowTicket.findMany({ where: { orderId: o.id }, select: { dayId: true } });
      const perDay = new Map<string, number>();
      for (const t of mine) {
        const day = ev.days.find((d) => d.id === t.dayId);
        if (!day || !dayIsOpen(ev, day, nowMs)) return false;
        perDay.set(day.id, (perDay.get(day.id) ?? 0) + 1);
      }
      if (ev.entryCapacity === null) return true;
      // Los suyos ya no cuentan (vencidos por reloj): se suman aquí.
      const taken = await takenByDay(tx, ev.id, [...perDay.keys()], nowMs);
      return [...perDay].every(([dayId, n]) => (taken.get(dayId) ?? 0) + n <= (ev.entryCapacity as number));
    }
    const passes = await tx.cardShowPass.findMany({ where: { orderId: o.id }, select: { seasonId: true } });
    if (!passes.length) return false;
    const season = await tx.cardShowPassSeason.findUniqueOrThrow({ where: { id: passes[0].seasonId } });
    const events = await tx.cardShowEvent.findMany({ where: { isLegacy: false, passEligible: true }, include: { days: { select: { date: true, closesAt: true } } } });
    // Solo el cierre de la venta: apagar el interruptor detiene compras NUEVAS; el cupo se mira abajo.
    const state = passSaleState({ ...season, onlineSalesEnabled: true, salesOpenAt: new Date(0), capacity: Number.MAX_SAFE_INTEGER }, editionsOfYear(events, season.year, nowMs), 0, nowMs);
    if (!state.selling) return false;
    const taken = await tx.cardShowPass.count({ where: { seasonId: season.id, ...liveAt(nowMs, tx) } });
    return taken + passes.length <= season.capacity;
  }

  /** Cambia boletos o pases de la compra que estén en `from`. */
  private async closeRows(tx: Tx, orderId: string, from: ('reserved' | 'valid' | 'expired' | 'cancelled' | 'refunded')[], to: 'valid' | 'expired' | 'cancelled' | 'refunded'): Promise<void> {
    const args = { where: { orderId, status: { in: from } }, data: { status: to } };
    await tx.cardShowTicket.updateMany(args);
    await tx.cardShowPass.updateMany(args);
  }

  /** Costo real de Stripe, una sola vez; si aún no está, lo rellena la conciliación. Nunca lanza. */
  async captureFee(orderId: string, paymentIntentId: string | null): Promise<boolean> {
    if (!paymentIntentId) return false;
    try {
      const fee = await this.payments.feeCents(paymentIntentId);
      if (fee === null) return false;
      await this.prisma.cardShowTicketOrder.updateMany({ where: { id: orderId, stripeFeeCents: null }, data: { stripeFeeCents: fee } });
      return true;
    } catch (e) {
      this.logger.warn(`Compra ${orderId}: costo de Stripe pendiente (${(e as Error).name}).`);
      return false;
    }
  }

  // ───────────────────────────── sin cobro ─────────────────────────────

  /** `pending` sin cobrar ⇒ `expired` (boletos y pases también). `noIntent`: solo si sigue sin PaymentIntent. */
  async expireUnpaid(orderId: string, opts: { noIntent?: boolean; reason?: string } = {}): Promise<void> {
    await this.tx('expire', async (tx) => {
      const done = await tx.cardShowTicketOrder.updateMany({
        where: { id: orderId, status: 'pending', paidAt: null, ...(opts.noIntent ? { stripePaymentIntentId: null } : {}) },
        data: { status: 'expired', ...(opts.reason ? { failureReason: opts.reason } : {}) },
      });
      if (done.count) await this.closeRows(tx, orderId, ['reserved'], 'expired');
    });
  }

  /**
   * Stripe dice que el cobro quedó cancelado. En la puerta lo cancela el propio personal (para cobrar en efectivo o cancelar) y
   * el aviso puede llegar antes de que esa operación termine: una compra de puerta viva solo la vence su reloj.
   */
  async intentCanceled(orderId: string, nowMs: number = Date.now()): Promise<void> {
    const o = await this.prisma.cardShowTicketOrder.findUnique({ where: { id: orderId }, select: { channel: true, reservedUntil: true, createdAt: true } });
    if (!o || (o.channel === 'door' && !expiredByClock(o, nowMs))) return;
    await this.expireUnpaid(orderId);
  }

  /** Pago rechazado: guarda el código del motivo; al 5.º (contados en Stripe) cancela el cobro y la compra vence. */
  async paymentDeclined(orderId: string, paymentIntentId: string, code: string | null): Promise<void> {
    await this.prisma.cardShowTicketOrder.updateMany({ where: { id: orderId, status: 'pending' }, data: { failureReason: (code ?? 'payment_failed').slice(0, 80) } });
    const o = await this.prisma.cardShowTicketOrder.findUnique({ where: { id: orderId }, select: { status: true } });
    if (o?.status !== 'pending') return;
    if ((await this.payments.declinedCount(orderId, paymentIntentId)) < MAX_DECLINED_PAYMENTS) return;
    if (await this.payments.cancelIntent(orderId, paymentIntentId)) await this.expireUnpaid(orderId, { reason: 'too_many_declines' });
  }

  // ───────────────────────────── dinero devuelto ─────────────────────────────

  /**
   * Devuelve lo que quede de un pago no honrado (llave `re-cs-<orderId>`; antes se listan los reembolsos) y deja su fila `auto`.
   */
  async autoRefund(orderId: string, nowMs: number = Date.now()): Promise<void> {
    const o = await this.prisma.cardShowTicketOrder.findUnique({ where: { id: orderId } });
    if (!o || o.failureReason !== AUTO_REFUND_PENDING || !o.stripePaymentIntentId) return;
    const before = await this.payments.listRefunds(o.id, o.stripePaymentIntentId);
    const mine = before.some((r) => r.metadata.source === 'auto' && r.metadata.orderId === o.id);
    const returned = before.filter((r) => !isDead(r.status)).reduce((sum, r) => sum + r.amountCents, 0);
    if (!mine && returned < o.totalCents) await this.payments.refundRemaining(o.id, o.stripePaymentIntentId, `re-cs-${o.id}`);
    await this.recordRefunds(o.id, await this.payments.listRefunds(o.id, o.stripePaymentIntentId), nowMs);
    await this.prisma.cardShowTicketOrder.updateMany({ where: { id: o.id, failureReason: AUTO_REFUND_PENDING }, data: { failureReason: AUTO_REFUNDED } });
    await this.captureFee(o.id, o.stripePaymentIntentId);
  }

  /**
   * Cualquier aviso de reembolso: se LISTAN en Stripe y queda una fila por reembolso. Si el cobro aún no está registrado,
   * primero se registra (salvo que ya se haya decidido devolverlo).
   */
  async syncRefunds(orderId: string, nowMs: number = Date.now()): Promise<void> {
    const pi = await this.chargeFirst(orderId, nowMs);
    if (!pi) return;
    await this.recordRefunds(orderId, await this.payments.listRefunds(orderId, pi), nowMs);
    await this.autoRefund(orderId, nowMs);
  }

  /** Registra el cobro si Stripe ya lo tiene y aquí falta. Devuelve el PaymentIntent de la compra. */
  private async chargeFirst(orderId: string, nowMs: number): Promise<string | null> {
    const o = await this.prisma.cardShowTicketOrder.findUnique({ where: { id: orderId } });
    if (!o?.stripePaymentIntentId) return null;
    if (!o.paidAt && !isAutoRefundMarker(o.failureReason)) {
      const pi = await this.payments.retrieveIntent(o.id, o.stripePaymentIntentId);
      if (pi.status === 'succeeded') await this.registerPayment(o.id, pi, nowMs);
    }
    return o.stripePaymentIntentId;
  }

  private async recordRefunds(orderId: string, refunds: StripeRefundLite[], nowMs: number): Promise<void> {
    await this.tx('refunds', async (tx) => {
      const o = await tx.cardShowTicketOrder.findUnique({ where: { id: orderId }, include: { refunds: true, passes: { select: { id: true } } } });
      if (!o) return;
      for (const r of [...refunds].sort((a, b) => (a.created ?? 0) - (b.created ?? 0))) {
        const cur = o.refunds.find((x) => x.stripeRefundId === r.id);
        if (cur) {
          // Un reembolso fallido no revive: solo se marca la reversa, una vez.
          if (isDead(r.status) && !cur.reversedAt) {
            await tx.cardShowRefund.update({ where: { id: cur.id }, data: { reversedAt: new Date(nowMs), ...noticePending(nowMs) } });
          }
          continue;
        }
        if (r.amountCents <= 0) continue;
        const source = this.sourceOf(o, r);
        await tx.cardShowRefund.create({
          data: {
            orderId,
            ...(await this.subjectOf(tx, o, r, source)),
            amountCents: r.amountCents,
            source,
            stripeRefundId: r.id,
            refundedAt: dateOf(r.created, nowMs),
            reversedAt: isDead(r.status) ? new Date(nowMs) : null,
            ...noticePending(nowMs),
          },
        });
      }
      await this.applyRefundState(tx, orderId);
    });
  }

  /** Los del sistema se reconocen por su `metadata`; sin ella, `manual`. Lo devuelto de una compra nunca honrada es `auto`. */
  private sourceOf(o: CardShowTicketOrder, r: StripeRefundLite): CardShowRefundSource {
    if (!o.paidAt) return 'auto';
    const { kind, orderId, source } = r.metadata;
    if (kind === 'card_show' && orderId === o.id && (source === 'cancel' || source === 'yearend' || source === 'auto')) return source;
    return 'manual';
  }

  /** Pase y edición de la fila, solo si son de ESTA compra. `manual`: `passId` solo con un único pase. */
  private async subjectOf(tx: Tx, o: { id: string; passes: { id: string }[] }, r: StripeRefundLite, source: CardShowRefundSource) {
    if (source === 'manual') return o.passes.length === 1 ? { passId: o.passes[0].id } : {};
    if (source !== 'cancel' && source !== 'yearend') return {};
    const passId = o.passes.find((p) => p.id === r.metadata.passId)?.id;
    const event = r.metadata.eventId ? await tx.cardShowEvent.findUnique({ where: { id: r.metadata.eventId }, select: { id: true } }) : null;
    const taken = passId && event ? await tx.cardShowRefund.count({ where: { passId, eventId: event.id } }) : 0;
    return { ...(passId ? { passId } : {}), ...(event && !taken ? { eventId: event.id } : {}) };
  }

  /**
   * Estado de la compra DERIVADO de sus filas: disputa viva ⇒ `disputed`; Σ devuelto = total (o devolución de un pago no
   * honrado) ⇒ `refunded`; si no, vuelve a `paid` (o `expired` si nunca se honró). Los boletos solo cambian si cambia el estado.
   */
  private async applyRefundState(tx: Tx, orderId: string): Promise<void> {
    const o = await tx.cardShowTicketOrder.findUniqueOrThrow({ where: { id: orderId } });
    const rows: RefundRow[] = await tx.cardShowRefund.findMany({ where: { orderId }, orderBy: [{ refundedAt: 'asc' }, { id: 'asc' }] });
    const live = rows.filter((x) => !x.reversedAt);
    const money = live.filter((x) => x.source !== 'dispute');
    const full = money.some((x) => x.source === 'auto') || money.reduce((sum, x) => sum + x.amountCents, 0) >= o.totalCents;
    let status: CardShowOrderStatus = o.status;
    if (live.some((x) => x.source === 'dispute')) status = 'disputed';
    else if (money.length && full) status = 'refunded';
    else if (o.paidAt) status = 'paid';
    else if (o.status === 'refunded' || o.status === 'disputed') status = 'expired';
    if (status === o.status) return;

    const last = money[money.length - 1];
    await tx.cardShowTicketOrder.update({
      where: { id: orderId },
      data: { status, refundedAt: status === 'refunded' ? (last?.refundedAt ?? null) : null, refundId: status === 'refunded' ? (last?.stripeRefundId ?? null) : null },
    });
    if (status === 'disputed') await this.closeRows(tx, orderId, ['reserved', 'valid'], 'cancelled');
    else if (status === 'refunded') await this.closeRows(tx, orderId, ['reserved', 'valid', 'expired', 'cancelled'], 'refunded');
    else if (status === 'paid') await this.closeRows(tx, orderId, ['cancelled', 'refunded'], 'valid');
    else await this.closeRows(tx, orderId, ['cancelled', 'refunded'], 'expired');
  }

  // ───────────────────────────── disputas ─────────────────────────────

  /**
   * Disputa: abierta ⇒ fila, `disputed`, sin validez; ganada (o fondos repuestos) ⇒ `reversedAt` y vuelve; perdida ⇒ queda;
   * consulta (`warning_*`) ⇒ solo la alerta (fila nacida revertida: no mueve dinero ni validez). La fila es por id de disputa,
   * así que el orden de llegada de los avisos no cambia el resultado.
   */
  async dispute(orderId: string, type: 'created' | 'closed' | 'reinstated', d: DisputeLite, nowMs: number = Date.now()): Promise<void> {
    await this.chargeFirst(orderId, nowMs);
    const outcome = type === 'reinstated' || d.status === 'won' || d.status === 'warning_closed' ? 'won' : d.status === 'lost' ? 'lost' : null;
    if (type !== 'created' && !outcome) return;
    if (d.amountCents <= 0) return;
    await this.tx('dispute', async (tx) => {
      const cur = await tx.cardShowRefund.findUnique({ where: { stripeRefundId: d.id } });
      if (!cur) {
        const reversed = outcome === 'won' || (outcome !== 'lost' && d.status.startsWith('warning_'));
        await tx.cardShowRefund.create({
          data: { orderId, source: 'dispute', stripeRefundId: d.id, amountCents: d.amountCents, refundedAt: dateOf(d.created, nowMs), reversedAt: reversed ? new Date(nowMs) : null, ...noticePending(nowMs) },
        });
      } else if (type !== 'created' && outcome === 'won' && !cur.reversedAt) {
        await tx.cardShowRefund.update({ where: { id: cur.id }, data: { reversedAt: new Date(nowMs) } });
      } else if (type !== 'created' && outcome === 'lost' && cur.reversedAt) {
        // Una consulta que terminó en disputa perdida: ahora sí cuenta y se vuelve a avisar.
        await tx.cardShowRefund.update({ where: { id: cur.id }, data: { reversedAt: null, ...noticePending(nowMs) } });
      }
      await this.applyRefundState(tx, orderId);
    });
    await this.autoRefund(orderId, nowMs).catch(() => this.logger.warn(`Compra ${orderId}: devolución pendiente; el trabajo la reintenta.`));
  }
}
