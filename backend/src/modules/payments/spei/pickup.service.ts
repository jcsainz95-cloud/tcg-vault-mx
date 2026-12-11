import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PICKUP_OVERDUE_DAYS, PICKUP_REMINDER_DAYS } from '../../orders/lak-pickup';
import { SpeiMailService } from './spei-mail.service';

const DAY_MS = 86_400_000;
const ORDER_SELECT = { id: true, orderNumber: true, userId: true, guestEmail: true, locale: true, settledAt: true } as const;

/**
 * §LAK A.5 — correos y etiqueta de «Recoger en persona». «Por recoger» = envío `picking` + pedido `pickup_lak` (no hay estado nuevo).
 *  - «Listo para recoger»: al «Preparado» (post-commit desde `ShipmentPrepService`) y como red de seguridad en el job; UNO por pedido.
 *  - Recordatorios a 7 y 14 días del pago (job `pickup-reminder`, cada 6 h): UNO por escalón (`OrderNotice`), sin duplicar al re-ejecutar.
 *  - A 30 días sin recoger ⇒ `pickup_overdue` (marca para armado e informe diario); ⛔ no cancela ni reembolsa solo (P-LAK-1).
 */
@Injectable()
export class PickupService {
  private readonly logger = new Logger(PickupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: SpeiMailService,
  ) {}

  /** «Listo para recoger» de un pedido `pickup_lak` pagado y preparado. Idempotente por pedido. */
  async sendReadyForOrder(orderId: string): Promise<'sent' | 'skipped' | 'failed'> {
    const order = await this.prisma.order.findUnique({ where: { id: orderId }, select: { ...ORDER_SELECT, fulfillment: true, status: true } });
    if (!order || order.fulfillment !== 'pickup_lak' || order.status !== 'settled') return 'skipped';
    return this.mail.sendPickup(order, 'ready');
  }

  async sendReadyForShipment(shipmentId: string): Promise<void> {
    try {
      const s = await this.prisma.shipmentRequest.findUnique({ where: { id: shipmentId }, select: { orderId: true, preparedAt: true, status: true } });
      if (!s?.orderId || !s.preparedAt || s.status !== 'picking') return;
      await this.sendReadyForOrder(s.orderId);
    } catch (e) {
      this.logger.error(`pickup: «listo para recoger» del envío ${shipmentId} falló (${e instanceof Error ? e.name : 'error'})`);
    }
  }

  /** Job `pickup-reminder` (cada 6 h). */
  async run(now = new Date()): Promise<{ ready: number; reminded: number; overdue: number }> {
    let ready = 0;
    let reminded = 0;
    let overdue = 0;
    // Red de seguridad del «Preparado»: preparados sin su correo.
    const prepared = await this.prisma.order.findMany({
      where: { fulfillment: 'pickup_lak', status: 'settled', shipmentRequests: { some: { status: 'picking', preparedAt: { not: null } } } },
      select: { ...ORDER_SELECT },
      take: 200,
    });
    for (const o of prepared) if ((await this.mail.sendPickup(o, 'ready')) === 'sent') ready += 1;

    const waiting = await this.prisma.order.findMany({
      where: {
        fulfillment: 'pickup_lak',
        status: 'settled',
        settledAt: { lte: new Date(now.getTime() - PICKUP_REMINDER_DAYS[0] * DAY_MS) },
        shipmentRequests: { some: { status: 'picking' } },
      },
      select: { ...ORDER_SELECT },
      take: 500,
    });
    for (const o of waiting) {
      const days = Math.floor((now.getTime() - (o.settledAt as Date).getTime()) / DAY_MS);
      const stage = [...PICKUP_REMINDER_DAYS].reverse().find((d) => days >= d);
      if (stage) {
        // Con el job caído, el escalón menor ya no tiene sentido: se da por hecho (sin correo) y sale solo el vigente.
        for (const lower of PICKUP_REMINDER_DAYS.filter((d) => d < stage)) {
          await this.prisma.orderNotice.upsert({ where: { orderId_kind_ref: { orderId: o.id, kind: `pickup_remind_${lower}`, ref: '' } }, create: { orderId: o.id, kind: `pickup_remind_${lower}`, ref: '' }, update: {} });
        }
        if ((await this.mail.sendPickup(o, 'remind', stage)) === 'sent') reminded += 1;
      }
      if (days >= PICKUP_OVERDUE_DAYS) {
        const r = await this.prisma.orderNotice.upsert({ where: { orderId_kind_ref: { orderId: o.id, kind: 'pickup_overdue', ref: '' } }, create: { orderId: o.id, kind: 'pickup_overdue', ref: '' }, update: {} });
        if (Date.now() - r.createdAt.getTime() < 60_000) overdue += 1;
      }
    }
    return { ready, reminded, overdue };
  }

  /** Pedidos por recoger y el más antiguo (informe diario) + los de 30 días sin recoger (`pickup_overdue`). */
  async dailySummary(now = new Date()): Promise<{ toPickUp: number; oldestSettledAt: Date | null; overdue: number }> {
    const where = { fulfillment: 'pickup_lak' as const, status: 'settled' as const, shipmentRequests: { some: { status: 'picking' as const } } };
    const [toPickUp, oldest, overdue] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findFirst({ where, orderBy: { settledAt: 'asc' }, select: { settledAt: true } }),
      this.prisma.order.count({ where: { ...where, settledAt: { lte: new Date(now.getTime() - PICKUP_OVERDUE_DAYS * DAY_MS) } } }),
    ]);
    return { toPickUp, oldestSettledAt: oldest?.settledAt ?? null, overdue };
  }
}
