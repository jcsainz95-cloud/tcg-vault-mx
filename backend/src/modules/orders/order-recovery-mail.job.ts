import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { SettingKey } from '../settings/settings.constants';
import { MAIL_PORT, MailPort } from '../mail/mail.port';
import { OrderRetryTokenService } from './order-retry-token.service';
import { readFrozenCardFacts } from './order-item-card';
import { orderRecoveryTemplate } from './mail/order-recovery.templates';

/** §PEDIDOS-FALLIDOS §4 — constantes del correo de recuperación (no son diales: el contrato las fija). */
export const RECOVERY_MIN_WAIT_MS = 30 * 60_000;
export const RECOVERY_WINDOW_MS = 24 * 3_600_000;
export const RECOVERY_MAILBOX_COOLDOWN_MS = 7 * 24 * 3_600_000;
export const RECOVERY_DAILY_CAP = 30;
export const RECOVERY_BATCH = 50;
/** México no aplica horario de verano desde 2022: el «día» del tope es UTC−6 fijo. */
const MX_OFFSET_MS = 6 * 3_600_000;

export type RecoverySkip =
  | 'no_mail_port'
  | 'no_email'
  | 'user_inactive'
  | 'paid_later'
  | 'mailbox_cooldown'
  | 'suppressed'
  | 'lost_cas'
  | 'provider_failed';

export interface RecoveryRunResult {
  skipped?: 'disabled' | 'running' | 'no_mail_port';
  scanned: number;
  sent: number;
  omitted: Record<string, number>;
  capReached: boolean;
}

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * 💰 §PEDIDOS-FALLIDOS §4 — `order-recovery-mail`: cron cada 10 min. Un correo transaccional a quien no terminó de pagar
 * (`expired|bank_declined`, entre 30 min y 24 h después del fallo). ÚNICO escritor de `Order.recoveryEmailSentAt`
 * (candado `test/orders.failed-writer-lock.spec.ts`): la RESERVA es un CAS (`status='failed' AND recoveryEmailSentAt IS NULL`)
 * ⇒ máximo UN correo por pedido aunque corran dos instancias, y un `succeeded` tardío que liquida el pedido (status ≠ failed)
 * lo cierra (PF-11). La reserva se libera SOLO si el proveedor lanza error. Destino SIEMPRE el correo guardado en el pedido.
 * Envío best-effort: un fallo jamás toca el pedido; se loguea solo `orderId` (⛔ sin correo, sin token).
 */
@Injectable()
export class OrderRecoveryMailJob {
  private readonly logger = new Logger(OrderRecoveryMailJob.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly tokens: OrderRetryTokenService,
    private readonly config: ConfigService,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
  ) {}

  async run(now: Date = new Date()): Promise<RecoveryRunResult> {
    const out: RecoveryRunResult = { scanned: 0, sent: 0, omitted: {}, capReached: false };
    // 1. Interruptor (default ON si no hay fila).
    if ((await this.settings.get<boolean>(SettingKey.ORDER_RECOVERY_EMAIL_ENABLED)) === false) return { ...out, skipped: 'disabled' };
    if (!this.mail) return { ...out, skipped: 'no_mail_port' };
    if (this.running) return { ...out, skipped: 'running' };
    this.running = true;
    try {
      // 6. Tope duro del día (cuenta lo ya reservado hoy, de todos los pedidos).
      let sentToday = await this.prisma.order.count({ where: { recoveryEmailSentAt: { gte: dayStart(now) } } });
      const candidates = await this.prisma.order.findMany({
        where: {
          status: 'failed',
          // §SPEI: el pedido por transferencia manda SU PROPIO correo «venció» (idempotente); este genérico es de tarjeta.
          paymentMethod: 'card',
          failureReason: { in: ['expired', 'bank_declined'] },
          recoveryEmailSentAt: null,
          failedAt: { gte: new Date(now.getTime() - RECOVERY_WINDOW_MS), lte: new Date(now.getTime() - RECOVERY_MIN_WAIT_MS) },
        },
        orderBy: { failedAt: 'asc' },
        take: RECOVERY_BATCH,
        select: { id: true },
      });
      for (const { id } of candidates) {
        if (sentToday >= RECOVERY_DAILY_CAP) {
          out.capReached = true;
          this.logger.warn(`order-recovery-mail: tope diario de ${RECOVERY_DAILY_CAP} correos alcanzado; el resto espera al día siguiente.`);
          break;
        }
        out.scanned += 1;
        const r = await this.processOne(id, now);
        if (r === 'sent') {
          out.sent += 1;
          sentToday += 1;
        } else if (r !== 'gone') {
          out.omitted[r] = (out.omitted[r] ?? 0) + 1;
        }
      }
      if (out.sent > 0) this.logger.log(`order-recovery-mail: ${out.sent} correos enviados.`);
      return out;
    } finally {
      this.running = false;
    }
  }

  private async processOne(orderId: string, now: Date): Promise<'sent' | 'gone' | RecoverySkip> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        status: true,
        orderNumber: true,
        locale: true,
        guestEmail: true,
        createdAt: true,
        recoveryEmailSentAt: true,
        user: { select: { email: true, locale: true, status: true, deletedAt: true } },
        items: { select: { cardSnapshot: true } },
        accessoryLines: { where: { kind: 'accessory' }, select: { snapshot: true } },
      },
    });
    if (!order || order.status !== 'failed' || order.recoveryEmailSentAt) return 'gone';

    // 5. Cuenta borrada/suspendida o sin correo; (c) correo ausente/inválido ⇒ se omite sin marcar nada.
    if (order.user && (order.user.status !== 'active' || order.user.deletedAt)) return 'user_inactive';
    const email = normalizeEmail(order.guestEmail ?? order.user?.email);
    if (!email || !EMAIL_RE.test(email)) return 'no_email';

    // 2. ¿El mismo correo pagó un pedido posterior?
    const paidLater = await this.prisma.order.findFirst({
      where: { createdAt: { gt: order.createdAt }, status: { notIn: ['pending', 'failed'] }, ...byEmail(email) },
      select: { id: true },
    });
    if (paidLater) return 'paid_later';
    // 3. Otro correo de recuperación a ese buzón en los últimos 7 días.
    const recent = await this.prisma.order.findFirst({
      where: { id: { not: order.id }, recoveryEmailSentAt: { gte: new Date(now.getTime() - RECOVERY_MAILBOX_COOLDOWN_MS) }, ...byEmail(email) },
      select: { id: true },
    });
    if (recent) return 'mailbox_cooldown';
    // 4. Baja registrada (única lista de bajas que existe hoy: `CardShowLead`).
    const lead = await this.prisma.cardShowLead.findFirst({
      where: { email, OR: [{ unsubscribedAt: { not: null } }, { suppressedUntil: { gt: now } }] },
      select: { id: true },
    });
    if (lead) return 'suppressed';

    // (b) RESERVA con CAS: solo el ganador envía.
    const { count } = await this.prisma.order.updateMany({
      where: { id: order.id, status: 'failed', recoveryEmailSentAt: null },
      data: { recoveryEmailSentAt: now },
    });
    if (count !== 1) return 'lost_cas';

    try {
      const locale = order.locale ?? order.user?.locale ?? 'es';
      const names = [
        ...order.items.map((i) => readFrozenCardFacts(i.cardSnapshot as never).sealedProductName ?? readFrozenCardFacts(i.cardSnapshot as never).name),
        ...order.accessoryLines.map((a) => (a.snapshot as { name?: unknown } | null)?.name),
      ].filter((n): n is string => typeof n === 'string' && n.trim() !== '');
      const msg = orderRecoveryTemplate(
        { orderNumber: order.orderNumber ?? '', names, retryUrl: this.retryUrl(this.tokens.issue(order.id, now), locale) },
        locale,
      );
      await this.mail!.send({ ...msg, to: email });
      return 'sent';
    } catch (e) {
      // El proveedor (o el armado) falló ANTES de aceptar: se libera la reserva y el siguiente ciclo reintenta (hasta 24 h).
      await this.prisma.order
        .updateMany({ where: { id: order.id, status: 'failed' }, data: { recoveryEmailSentAt: null } })
        .catch(() => undefined);
      this.logger.error(`order-recovery-mail: falló el envío del pedido ${order.id}: ${(e as Error).name}`);
      return 'provider_failed';
    }
  }

  /** `{APP_BASE_URL}/{locale}/reintentar?t=<token>` (mismo origen que el enlace de seguimiento). */
  retryUrl(token: string, locale: string): string {
    const raw = this.config.get<string>('APP_BASE_URL') ?? '';
    const origin = raw.split(',')[0].trim() || 'http://localhost:3000';
    return `${origin}/${locale === 'en' ? 'en' : 'es'}/reintentar?t=${encodeURIComponent(token)}`;
  }
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? '').trim().toLowerCase();
  return e === '' ? null : e;
}

function byEmail(email: string) {
  return { OR: [{ guestEmail: email }, { user: { email: { equals: email, mode: 'insensitive' as const } } }] };
}

/** Inicio (en UTC) del día calendario de México (UTC−6 fijo) al que pertenece `now`. */
export function dayStart(now: Date): Date {
  const shifted = now.getTime() - MX_OFFSET_MS;
  return new Date(shifted - (((shifted % 86_400_000) + 86_400_000) % 86_400_000) + MX_OFFSET_MS);
}
