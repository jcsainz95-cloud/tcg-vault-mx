import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { OWNER_SELECT, isOwnerAccount } from '../../spend-alerts/owner';
import { MAIL_PORT, MailPort } from '../../mail/mail.port';
import { OrderAccessTokenService } from '../../orders/order-access-token.service';
import { SettingsService } from '../../settings/settings.service';
import { SettingKey } from '../../settings/settings.constants';
import { LAK_PICKUP, pickupWhatsappUrl } from '../../orders/lak-pickup';
import { speiDeadlinePassed } from '../../orders/spei-live';
import {
  SpeiInstructionsMailParams,
  SpeiReturnReason,
  pickupReadyTemplate,
  speiExpiredTemplate,
  speiInstructionsTemplate,
  speiOwnerExcessMail,
  speiPartialTemplate,
  speiReminderTemplate,
  speiReturnTemplate,
} from './spei.templates';

export type MailBody = { to: string; subject: string; html: string; text: string };

/** Lo mínimo de un pedido que necesitan los correos. */
export interface NoticeOrder {
  id: string;
  orderNumber: string | null;
  userId: string | null;
  guestEmail: string | null;
  locale: string | null;
}

/** Un pedido al que se le puede mandar la CLABE: el plazo es obligatorio (SA-Q4), sin él la guarda del plazo cumplido no aplica. */
export interface ClabeNoticeOrder extends NoticeOrder {
  paymentExpiresAt: Date | null;
}

/**
 * §SPEI/§LAK — correos IDEMPOTENTES por pedido, tipo y escalón. `OrderNotice (orderId, kind, ref)` es único: el correo se manda SOLO si el
 * INSERT ganó (dos ejecuciones simultáneas del barrido o dos entregas de webhook ⇒ UN correo). Si el envío falla se borra la marca y el
 * siguiente ciclo reintenta. ⛔ Un fallo de correo jamás propaga: no puede hacer que un webhook de Stripe responda != 2xx.
 */
@Injectable()
export class SpeiMailService {
  private readonly logger = new Logger(SpeiMailService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly tokens: OrderAccessTokenService,
    private readonly settings: SettingsService,
    @Optional() @Inject(MAIL_PORT) private readonly mail?: MailPort,
  ) {}

  async sendOnce(orderId: string, kind: string, ref: string, build: () => Promise<MailBody | null>): Promise<'sent' | 'skipped' | 'failed'> {
    try {
      await this.prisma.orderNotice.create({ data: { orderId, kind, ref } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return 'skipped';
      this.logger.error(`order notice ${kind} no se pudo reservar (${(e as Error).name})`);
      return 'failed';
    }
    try {
      if (!this.mail) throw new Error('MAIL_PORT unavailable');
      const msg = await build();
      if (!msg) {
        await this.prisma.orderNotice.deleteMany({ where: { orderId, kind, ref } });
        return 'skipped';
      }
      await this.mail.send(msg);
      return 'sent';
    } catch (e) {
      await this.prisma.orderNotice.deleteMany({ where: { orderId, kind, ref } }).catch(() => undefined);
      this.logger.error(`order notice ${kind} falló para ${orderId}: ${e instanceof Error ? e.name : 'error'}`);
      return 'failed';
    }
  }

  private origin(): string {
    const raw = this.config.get<string>('APP_BASE_URL') ?? '';
    return raw.split(',')[0].trim() || 'http://localhost:3000';
  }

  async recipientOf(order: NoticeOrder): Promise<{ email: string; locale: string | null } | null> {
    if (order.guestEmail) return { email: order.guestEmail, locale: order.locale };
    if (!order.userId) return null;
    const u = await this.prisma.user.findUnique({ where: { id: order.userId }, select: { email: true, locale: true, anonymizedAt: true } });
    return u && !u.anonymizedAt && u.email ? { email: u.email, locale: order.locale ?? u.locale } : null;
  }

  /** Enlace al pedido: invitado ⇒ token de pedido con vigencia `ttl SPEI + 7 días` (§B.1.11); cuenta ⇒ detalle del pedido. */
  async orderUrlOf(order: NoticeOrder, locale: string | null): Promise<string> {
    const l = locale === 'en' ? 'en' : 'es';
    if (order.guestEmail) {
      const ttlHours = await this.settings.getNumber(SettingKey.SPEI_RESERVATION_TTL_HOURS);
      const { clear } = await this.tokens.issue(order.id, { rotate: false, ttlMs: (ttlHours + 7 * 24) * 3_600_000 });
      return `${this.origin()}/${l}/pedido?token=${encodeURIComponent(clear)}`;
    }
    return `${this.origin()}/${l}/orders/${order.id}`;
  }

  private async paramsOf(
    order: ClabeNoticeOrder,
    locale: string | null,
    i: { clabe: string; bankName: string; reference: string; amountRemainingCents: number; hostedInstructionsUrl: string | null },
    pickup: boolean,
  ): Promise<SpeiInstructionsMailParams> {
    return {
      orderNumber: order.orderNumber ?? '',
      clabe: i.clabe,
      bankName: i.bankName,
      reference: i.reference,
      amountRemainingCents: i.amountRemainingCents,
      expiresAt: order.paymentExpiresAt ?? new Date(),
      hostedInstructionsUrl: i.hostedInstructionsUrl,
      orderUrl: await this.orderUrlOf(order, locale),
      pickup,
    };
  }

  /**
   * §SPEI-ANTES V-5 — guarda ÚNICA de los correos que llevan CLABE (pendiente, recordatorio, parcial): con el plazo cumplido no sale
   * ninguno y no se deja `OrderNotice`. Todo correo nuevo con CLABE pasa por aquí.
   */
  private async sendWithClabe(order: ClabeNoticeOrder, kind: string, ref: string, build: () => Promise<MailBody | null>): Promise<void> {
    if (speiDeadlinePassed(order)) return;
    await this.sendOnce(order.id, kind, ref, build);
  }

  async sendInstructions(order: ClabeNoticeOrder, i: Parameters<SpeiMailService['paramsOf']>[2], pickup: boolean): Promise<void> {
    await this.sendWithClabe(order, 'spei_instructions', '', async () => {
      const to = await this.recipientOf(order);
      if (!to) return null;
      return { ...speiInstructionsTemplate(await this.paramsOf(order, to.locale, i, pickup), to.locale), to: to.email };
    });
  }

  async sendReminder(order: ClabeNoticeOrder, hoursLeft: 24 | 6, i: Parameters<SpeiMailService['paramsOf']>[2], pickup: boolean): Promise<void> {
    await this.sendWithClabe(order, `spei_remind_${hoursLeft}h`, '', async () => {
      const to = await this.recipientOf(order);
      if (!to) return null;
      return { ...speiReminderTemplate({ ...(await this.paramsOf(order, to.locale, i, pickup)), hoursLeft }, to.locale), to: to.email };
    });
  }

  async sendPartial(order: ClabeNoticeOrder, receivedCents: number, i: Parameters<SpeiMailService['paramsOf']>[2], pickup: boolean): Promise<void> {
    await this.sendWithClabe(order, 'spei_partial', String(receivedCents), async () => {
      const to = await this.recipientOf(order);
      if (!to) return null;
      return { ...speiPartialTemplate({ ...(await this.paramsOf(order, to.locale, i, pickup)), receivedCents }, to.locale), to: to.email };
    });
  }

  async sendExpired(order: NoticeOrder): Promise<void> {
    await this.sendOnce(order.id, 'spei_expired', '', async () => {
      const to = await this.recipientOf(order);
      if (!to) return null;
      const l = to.locale === 'en' ? 'en' : 'es';
      const retryUrl = `${this.origin()}/${l}/checkout`;
      return { ...speiExpiredTemplate({ orderNumber: order.orderNumber ?? '', retryUrl }, to.locale), to: to.email };
    });
  }

  /**
   * §SPEI-NADA-SALE-SOLO: aviso al DUEÑO de un saldo a favor marcado (`excess:{id}:{step}`; step 0 = detección, 30/60/75 = recordatorios).
   * `true` si salió (o no hay a quién avisarle: no se reintenta en bucle); `false` si el envío falló (el llamador devuelve el escalón y reintenta).
   */
  async sendOwnerExcess(p: { id: string; step: number; reason: string; amountCents: number; orderNumber: string | null; ageDays: number }): Promise<boolean> {
    if (!this.mail) return false;
    const owners = (await this.prisma.user.findMany({ where: { isOwner: true }, select: OWNER_SELECT })).filter((u) => isOwnerAccount(u));
    if (owners.length === 0) {
      this.logger.error(`spei: saldo a favor ${p.id} sin cuenta de dueño con correo a quién avisar`);
      return true;
    }
    const why: Record<string, string> = {
      excess: 'el cliente transfirió de más en un pedido ya pagado',
      partial_expired: 'un pago parcial venció y el cliente tiene dinero a su favor',
      late: 'llegó dinero después de que el pedido venció',
      orphan: 'hay dinero de un cliente sin pedido',
    };
    const mxn = `MX$${(p.amountCents / 100).toFixed(2)}`;
    const subject = p.step === 0 ? `Saldo a favor SPEI por devolver: ${mxn}` : `Recordatorio (${p.step} días): saldo a favor SPEI por devolver ${mxn}`;
    const text = `${p.step === 0 ? 'Marcamos un saldo a favor SPEI' : `Un saldo a favor SPEI lleva ${p.ageDays} días sin devolverse`}: ${why[p.reason] ?? p.reason}. Monto: ${mxn}${p.orderNumber ? `. Pedido ${p.orderNumber}` : ''}. Nada se devuelve solo: entra al panel (Saldos a favor SPEI) y pulsa «Devolver».${p.step >= 60 ? ' Stripe lo pasa a nuestra cuenta al cumplirse su plazo y entonces ya no se podrá devolver desde aquí.' : ''}`;
    try {
      for (const o of owners) await this.mail.send({ to: o.email as string, ...speiOwnerExcessMail(subject, text), idempotencyKey: `excess:${p.id}:${p.step}` });
      return true;
    } catch (e) {
      this.logger.error(`spei: aviso al dueño de ${p.id} falló (${e instanceof Error ? e.name : 'error'})`);
      return false;
    }
  }

  async sendReturn(order: NoticeOrder, txnKey: string, amountCents: number, reason: SpeiReturnReason): Promise<void> {
    await this.sendOnce(order.id, 'spei_return', txnKey, async () => {
      const to = await this.recipientOf(order);
      if (!to) return null;
      return { ...speiReturnTemplate({ orderNumber: order.orderNumber, amountCents, reason }, to.locale), to: to.email };
    });
  }

  // ------------------------------------------------------------------ §LAK
  async sendPickup(order: NoticeOrder, kind: 'ready' | 'remind', days?: number): Promise<'sent' | 'skipped' | 'failed'> {
    return this.sendOnce(order.id, kind === 'ready' ? 'pickup_ready' : `pickup_remind_${days}`, '', async () => {
      const to = await this.recipientOf(order);
      if (!to) return null;
      return {
        ...pickupReadyTemplate({ orderNumber: order.orderNumber ?? '', address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl(order.orderNumber ?? '', to.locale), kind, days }, to.locale),
        to: to.email,
      };
    });
  }
}
