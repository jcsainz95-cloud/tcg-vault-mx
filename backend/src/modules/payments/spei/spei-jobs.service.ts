import { Injectable, Logger, Optional } from '@nestjs/common';
import Stripe from 'stripe';
import { PrismaService } from '../../../prisma/prisma.service';
import { PaymentsService } from '../payments.service';
import { StripeService } from '../stripe.service';
import { PickupService } from './pickup.service';
import { SpeiService } from './spei.service';

/** Ventana de «vencidos recientes» que `spei-reconcile` sigue mirando (regla 13). */
export const SPEI_RECONCILE_EXPIRED_WINDOW_MS = 72 * 3_600_000;

/**
 * §SPEI regla 13 + B.4 — los trabajos programados de SPEI y de «Recoger en persona». Cada uno es una función `run*` sin estado (el planificador
 * los dispara; la prueba los llama directo). ⛔ Ninguno pide dinero al cliente ni cambia importes: solo lee Stripe y ejecuta los MISMOS
 * manejadores que los webhooks (idempotentes).
 */
@Injectable()
export class SpeiJobsService {
  private readonly logger = new Logger(SpeiJobsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly stripe: StripeService,
    private readonly spei: SpeiService,
    private readonly payments: PaymentsService,
    @Optional() private readonly pickup?: PickupService,
  ) {}

  /** `spei-capability-probe` (al desplegar y cada 15 min; mide cada 6 h cuando ya está activo). */
  async runProbe(now = new Date()) {
    return this.spei.probe(now);
  }

  /**
   * `spei-reconcile` (horario): cada pedido SPEI `pending` (y los vencidos en las últimas 72 h) se compara con su PI en Stripe. `succeeded` ⇒ el
   * MISMO manejador del webhook (evento perdido); parcial ⇒ `amount − amount_remaining`; `canceled` con el pedido aún `pending` ⇒ el manejador de
   * cancelación. Un fallo de UN pedido no tumba el resto.
   */
  async runReconcile(now = new Date()): Promise<{ checked: number; paid: number; partial: number; canceled: number; errors: number }> {
    const out = { checked: 0, paid: 0, partial: 0, canceled: 0, errors: 0 };
    const orders = await this.prisma.order.findMany({
      where: {
        paymentMethod: 'spei',
        stripePaymentIntentId: { not: null },
        OR: [{ status: 'pending' }, { status: 'failed', failedAt: { gte: new Date(now.getTime() - SPEI_RECONCILE_EXPIRED_WINDOW_MS) } }],
      },
      select: { id: true, status: true, stripePaymentIntentId: true },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    for (const o of orders) {
      out.checked += 1;
      try {
        const pi: Stripe.PaymentIntent = await this.stripe.retrievePaymentIntentRaw(o.stripePaymentIntentId as string);
        if (pi.status === 'succeeded') {
          // El MISMO manejador del webhook (idempotente por CAS). También con el pedido `failed` (carrera con el barrido: el dinero entró al PI).
          await this.payments.onPaymentSucceeded(pi);
          out.paid += 1;
        } else if (pi.status === 'requires_action' && o.status === 'pending') {
          await this.spei.onPartiallyFunded(pi);
          out.partial += 1;
        } else if (pi.status === 'canceled' && o.status === 'pending') {
          await this.payments.onPaymentCanceled(pi.id);
          // El PI lo canceló Stripe (el webhook se perdió): el cliente recibe el MISMO correo «venció» del barrido (idempotente por pedido) y, si quedó saldo, su devolución.
          await this.spei.afterExpired(o.id);
          out.canceled += 1;
        }
      } catch (e) {
        out.errors += 1;
        this.logger.error(`spei-reconcile: el pedido ${o.id} falló (${e instanceof Error ? e.name : 'error'})`);
      }
    }
    return out;
  }

  /** `spei-balance-return` (cada 10 min): drena los reintentos con backoff y reconcilia devoluciones cuyo evento se perdió. */
  async runBalanceReturns(now = new Date()) {
    return this.spei.drainReturns(now);
  }

  /** Diario 04:30 UTC: recorre los Customers con saldo y dispara la regla 9. */
  async runDailyBalanceScan(now = new Date()) {
    return this.spei.dailyBalanceScan(now);
  }

  /** Recordatorios 24 h / 6 h (también los dispara el barrido de 15 min). */
  async runReminders(now = new Date()) {
    return this.spei.sendReminders(now);
  }

  /** `pickup-reminder` (cada 6 h). */
  async runPickupReminders(now = new Date()) {
    return this.pickup ? this.pickup.run(now) : { ready: 0, reminded: 0, overdue: 0 };
  }
}
