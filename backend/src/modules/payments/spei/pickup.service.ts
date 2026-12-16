import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { LAK_PICKUP, PICKUP_OVERDUE_DAYS, PICKUP_REMINDER_DAYS, pickupWhatsappUrl } from '../../orders/lak-pickup';
import { OUTBOUND_ONLY } from '../../shipments/label-subject';
import { pieceDisplayIdentityOf } from '../../../common/piece-display-identity';
import { missingRefundKeysOf } from '../../orders/vault-accessory-stock';
import { SpeiMailService } from './spei-mail.service';
import { vaultCancelledTemplate, vaultDeliveredTemplate, vaultPickupTemplate, VaultPickupMailParams } from './spei.templates';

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
      const s = await this.vaultRow(shipmentId);
      if (!s || !s.preparedAt || s.status !== 'picking') return;
      // §BOVEDA-LAK (3.4): el retiro de bóveda que se recoge (sin pedido) manda su propio «listo para recoger», idempotente por retiro.
      if (s.fulfillment === 'pickup_lak' && !s.orderId) {
        await this.sendVaultPickup(s, 'vpickup_ready', '', 'ready');
        return;
      }
      if (!s.orderId) return;
      await this.sendReadyForOrder(s.orderId);
    } catch (e) {
      this.logger.error(`pickup: «listo para recoger» del envío ${shipmentId} falló (${e instanceof Error ? e.name : 'error'})`);
    }
  }

  // ------------------------------------------------------------------ §BOVEDA-LAK (retiro de bóveda que se recoge; API_CONTRACT_BOVEDA_LAK §3)
  // Los avisos viven en `OrderNotice` con `orderId = ShipmentRequest.id` (uuid; sin migración): `vpickup_how|ready|delivered` (ref ''),
  // `vpickup_reminder` (ref '7'|'14'|'30') y la marca `vpickup_overdue` (ref ''). Idempotentes por retiro: sin duplicar ni con el job ni con reintentos.

  private async vaultRow(shipmentId: string) {
    return this.prisma.shipmentRequest.findUnique({
      where: { id: shipmentId },
      select: { id: true, folio: true, userId: true, status: true, fulfillment: true, orderId: true, preparedAt: true, pickingAt: true, requestedAt: true, pickupDeliveredAt: true },
    });
  }

  private async sendVaultPickup(
    s: { id: string; folio: string; userId: string | null },
    noticeKind: string,
    ref: string,
    mailKind: VaultPickupMailParams['kind'],
    days?: number,
  ): Promise<'sent' | 'skipped' | 'failed'> {
    return this.mail.sendOnce(s.id, noticeKind, ref, async () => {
      const to = await this.mail.recipientOf({ id: s.id, orderNumber: null, userId: s.userId, guestEmail: null, locale: null });
      if (!to) return null;
      return { ...vaultPickupTemplate({ folio: s.folio, address: LAK_PICKUP.address, whatsappUrl: pickupWhatsappUrl(s.folio, to.locale), kind: mailKind, days }, to.locale), to: to.email };
    });
  }

  /** «Cómo recoger» (3.1): al crearse el retiro `pickup_lak`. Idempotente por retiro; ⛔ nunca lanza. */
  async sendHowToForShipment(shipmentId: string): Promise<'sent' | 'skipped' | 'failed'> {
    try {
      const s = await this.vaultRow(shipmentId);
      if (!s || s.fulfillment !== 'pickup_lak' || s.status !== 'picking') return 'skipped';
      return await this.sendVaultPickup(s, 'vpickup_how', '', 'how');
    } catch (e) {
      this.logger.error(`pickup: «cómo recoger» del retiro ${shipmentId} falló (${e instanceof Error ? e.name : 'error'})`);
      return 'failed';
    }
  }

  /** «Retiro cancelado» (4.5): UNA vez por retiro (`OrderNotice`). ⛔ Nunca lanza. */
  async sendCancelledForShipment(shipmentId: string): Promise<'sent' | 'skipped' | 'failed'> {
    try {
      const s = await this.vaultRow(shipmentId);
      if (!s || s.fulfillment !== 'pickup_lak' || s.status !== 'cancelado') return 'skipped';
      return await this.mail.sendOnce(s.id, 'vpickup_cancelled', '', async () => {
        const to = await this.mail.recipientOf({ id: s.id, orderNumber: null, userId: s.userId, guestEmail: null, locale: null });
        if (!to) return null;
        return { ...vaultCancelledTemplate({ folio: s.folio }, to.locale), to: to.email };
      });
    } catch (e) {
      this.logger.error(`pickup: «retiro cancelado» del retiro ${shipmentId} falló (${e instanceof Error ? e.name : 'error'})`);
      return 'failed';
    }
  }

  /** «Entrega registrada» (4.3): el comprobante con folio, fecha y hora (CDMX), cartas, accesorios y faltantes. Idempotente por retiro; ⛔ nunca lanza. */
  async sendDeliveredForShipment(shipmentId: string): Promise<'sent' | 'skipped' | 'failed'> {
    try {
      const s = await this.vaultRow(shipmentId);
      if (!s || s.fulfillment !== 'pickup_lak' || s.status !== 'entregado' || !s.pickupDeliveredAt) return 'skipped';
      const deliveredAt = s.pickupDeliveredAt;
      return await this.mail.sendOnce(s.id, 'vpickup_delivered', '', async () => {
        const to = await this.mail.recipientOf({ id: s.id, orderNumber: null, userId: s.userId, guestEmail: null, locale: null });
        if (!to) return null;
        const items = await this.prisma.shipmentItem.findMany({
          where: { shipmentRequestId: s.id },
          include: { inventoryItem: { include: { card: true } } },
          orderBy: { id: 'asc' },
        });
        const lines = await this.prisma.shipmentVaultAccessoryLine.findMany({
          where: { shipmentRequestId: s.id },
          include: { accessory: { select: { name: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });
        const ref = (i: (typeof items)[number]) => ({ name: pieceDisplayIdentityOf(i.inventoryItem).name, folio: i.inventoryItem.folio });
        // BLK-12: SOLO lo entregado y los reembolsos `succeeded`. Un faltante abierto (`offered`) no aparece: ni nombre, ni oferta, ni monto.
        const refunded: { name: string; amountCents: number }[] = [];
        for (const i of items) {
          if (i.prepStatus !== 'missing') continue;
          const r = await this.prisma.paymentRefund.findUnique({ where: { shipmentItemId: i.id }, select: { status: true, amountCents: true } });
          if (r?.status === 'succeeded') refunded.push({ name: ref(i).name, amountCents: r.amountCents });
        }
        for (const l of lines) {
          if (l.missingQty <= 0 || l.refundState !== 'refunded') continue;
          const done = await this.prisma.paymentRefund.findMany({ where: { idempotencyKey: { in: await missingRefundKeysOf(this.prisma, l.id) }, status: { not: 'failed' } }, select: { status: true, amountCents: true } });
          if (done.length > 0 && done.every((r) => r.status === 'succeeded')) refunded.push({ name: l.accessory.name, amountCents: done.reduce((t, r) => t + r.amountCents, 0) });
        }
        return {
          ...vaultDeliveredTemplate(
            {
              folio: s.folio,
              deliveredAt,
              cards: items.filter((i) => i.prepStatus !== 'missing').map(ref),
              accessories: lines.filter((l) => l.returnedAt === null || l.missingQty > 0).map((l) => ({ name: l.accessory.name, quantity: l.quantity - l.missingQty })),
              refunded,
            },
            to.locale,
          ),
          to: to.email,
        };
      });
    } catch (e) {
      this.logger.error(`pickup: «entrega registrada» del retiro ${shipmentId} falló (${e instanceof Error ? e.name : 'error'})`);
      return 'failed';
    }
  }

  /** Parte del job `pickup-reminder` para los retiros de bóveda: «listo», 7/14 días y el aviso + marca de 30. ⛔ Nunca cancela nada. */
  private async runVault(now: Date): Promise<{ ready: number; reminded: number; overdue: number }> {
    let ready = 0;
    let reminded = 0;
    let overdue = 0;
    const live = await this.prisma.shipmentRequest.findMany({
      where: { ...OUTBOUND_ONLY, fulfillment: 'pickup_lak', status: 'picking' },
      select: { id: true, folio: true, userId: true, preparedAt: true, pickingAt: true, requestedAt: true },
      orderBy: { requestedAt: 'asc' },
      take: 500,
    });
    for (const s of live) {
      if (s.preparedAt && (await this.sendVaultPickup(s, 'vpickup_ready', '', 'ready')) === 'sent') ready += 1;
      const days = Math.floor((now.getTime() - (s.pickingAt ?? s.requestedAt).getTime()) / DAY_MS);
      const stage = [...PICKUP_REMINDER_DAYS].reverse().find((d) => days >= d && days < PICKUP_OVERDUE_DAYS);
      if (stage) {
        // Con el job caído, el escalón menor ya no tiene sentido: se da por hecho (sin correo) y sale solo el vigente.
        for (const lower of PICKUP_REMINDER_DAYS.filter((d) => d < stage)) {
          await this.prisma.orderNotice.upsert({ where: { orderId_kind_ref: { orderId: s.id, kind: 'vpickup_reminder', ref: String(lower) } }, create: { orderId: s.id, kind: 'vpickup_reminder', ref: String(lower) }, update: {} });
        }
        if ((await this.sendVaultPickup(s, 'vpickup_reminder', String(stage), 'remind', stage)) === 'sent') reminded += 1;
      }
      if (days >= PICKUP_OVERDUE_DAYS) {
        for (const lower of PICKUP_REMINDER_DAYS) {
          await this.prisma.orderNotice.upsert({ where: { orderId_kind_ref: { orderId: s.id, kind: 'vpickup_reminder', ref: String(lower) } }, create: { orderId: s.id, kind: 'vpickup_reminder', ref: String(lower) }, update: {} });
        }
        // Aviso de 30 días (sigue `picking` y apartado) + la marca para el panel.
        if ((await this.sendVaultPickup(s, 'vpickup_reminder', String(PICKUP_OVERDUE_DAYS), 'overdue', days)) === 'sent') reminded += 1;
        const r = await this.prisma.orderNotice.upsert({ where: { orderId_kind_ref: { orderId: s.id, kind: 'vpickup_overdue', ref: '' } }, create: { orderId: s.id, kind: 'vpickup_overdue', ref: '' }, update: {} });
        if (Date.now() - r.createdAt.getTime() < 60_000) overdue += 1;
      }
    }
    return { ready, reminded, overdue };
  }

  /** Job `pickup-reminder` (cada 6 h). */
  async run(now = new Date()): Promise<{ ready: number; reminded: number; overdue: number }> {
    const vault = await this.runVault(now);
    let ready = vault.ready;
    let reminded = vault.reminded;
    let overdue = vault.overdue;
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
    // §BOVEDA-LAK: los retiros de bóveda por recoger cuentan igual (su reloj es `pickingAt`).
    const vWhere = { ...OUTBOUND_ONLY, fulfillment: 'pickup_lak' as const, status: 'picking' as const };
    const cutoff = new Date(now.getTime() - PICKUP_OVERDUE_DAYS * DAY_MS);
    const [toPickUp, oldest, overdue, vToPickUp, vOldest, vOverdue] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findFirst({ where, orderBy: { settledAt: 'asc' }, select: { settledAt: true } }),
      this.prisma.order.count({ where: { ...where, settledAt: { lte: cutoff } } }),
      this.prisma.shipmentRequest.count({ where: vWhere }),
      this.prisma.shipmentRequest.findFirst({ where: vWhere, orderBy: { pickingAt: 'asc' }, select: { pickingAt: true } }),
      this.prisma.shipmentRequest.count({ where: { ...OUTBOUND_ONLY, ...vWhere, pickingAt: { lte: cutoff } } }),
    ]);
    const a = oldest?.settledAt ?? null;
    const b = vOldest?.pickingAt ?? null;
    return { toPickUp: toPickUp + vToPickUp, oldestSettledAt: a && b ? (a < b ? a : b) : (a ?? b), overdue: overdue + vOverdue };
  }
}
