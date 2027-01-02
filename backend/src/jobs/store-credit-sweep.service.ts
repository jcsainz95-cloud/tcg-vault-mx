import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../prisma/prisma.service';
import { PaymentsService } from '../modules/payments/payments.service';
import { StoreCreditService } from '../modules/store-credit/store-credit.service';
import { STORE_CREDIT_NOTICE_PORT, StoreCreditNoticePort } from '../modules/store-credit/store-credit-notice.port';
import { isCreditCoveredPending } from '../common/store-credit';

const RECONCILE_MARK = 'store_credit.reconcile_run';

export interface StoreCreditSweepReport {
  settled: number;
  released: number;
  notices: number;
  reconciled: { corrected: number; frozen: number } | null;
  failed: number;
}

/**
 * `store-credit-sweep` (API_CONTRACT_CREDITO_TIENDA §2.2), cada 5 min. Todo es idempotente: lo que falle se reintenta en la
 * pasada siguiente, y un fallo de un pedido no detiene los demás.
 */
@Injectable()
export class StoreCreditSweepJobService {
  private readonly logger = new Logger(StoreCreditSweepJobService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly credit: StoreCreditService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async run(now = new Date()): Promise<StoreCreditSweepReport> {
    const report: StoreCreditSweepReport = { settled: 0, released: 0, notices: 0, reconciled: null, failed: 0 };
    const attempt = async (what: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        report.failed += 1;
        this.logger.error(`store-credit-sweep: ${what} falló (${(e as Error).message}); se reintenta en la próxima pasada`);
      }
    };

    // 1. Pedidos `pending` pagados 100 % con crédito (p. ej. el proceso murió tras el commit).
    const pending = await this.prisma.order.findMany({
      where: { status: 'pending', creditAppliedCents: { gt: 0 }, stripePaymentIntentId: null },
      select: { id: true, status: true, totalCents: true, creditAppliedCents: true },
    });
    for (const o of pending.filter(isCreditCoveredPending)) {
      await attempt(`liquidar ${o.id}`, async () => {
        await this.payments.settleCreditCoveredOrder(o.id);
        report.settled += 1;
      });
    }

    // 2. Apartados vivos de órdenes que ya no van a cobrar.
    const stuck = await this.prisma.storeCreditHold.findMany({
      where: { status: 'reserved', order: { OR: [{ status: 'failed' }, { status: 'refunded', settledAt: null }] } },
      select: { orderId: true },
    });
    for (const h of stuck) {
      await attempt(`liberar ${h.orderId}`, async () => {
        const res = await this.prisma.$transaction((tx) => this.credit.release(tx, { orderId: h.orderId }));
        if (res.applied) report.released += 1;
      });
    }

    // 3. Correos de abono pendientes (solo si buylist conectó el puerto).
    const notice = this.noticePort();
    if (notice) {
      const due = await this.prisma.sellRequest.findMany({
        where: { payoutMethod: 'store_credit', paidAt: { not: null }, creditNoticeSentAt: null, payoutCreditNetCents: { gt: 0 } },
        select: { id: true },
        orderBy: { paidAt: 'asc' },
        take: 100,
      });
      for (const s of due) {
        await attempt(`correo de abono ${s.id}`, async () => {
          if ((await notice.sendCreditGrantedNotice(s.id)) !== false) report.notices += 1;
        });
      }
    }

    // 4. Una vez al día: saldo vs libro.
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const tomorrow = new Date(today.getTime() + 86_400_000);
    const done = await this.prisma.auditLog.findFirst({ where: { action: RECONCILE_MARK, createdAt: { gte: today, lt: tomorrow } }, select: { id: true } });
    if (!done) {
      await attempt('cuadre saldo/libro', async () => {
        const reconciled = await this.credit.reconcileAccounts(now);
        report.reconciled = reconciled;
        await this.prisma.auditLog.create({
          data: { actorUserId: null, actorRole: null, action: RECONCILE_MARK, entityType: 'Job', entityId: 'store-credit-sweep', after: { ...reconciled }, createdAt: now },
        });
      });
    }
    return report;
  }

  private noticePort(): StoreCreditNoticePort | null {
    try {
      return this.moduleRef.get<StoreCreditNoticePort>(STORE_CREDIT_NOTICE_PORT, { strict: false });
    } catch {
      return null;
    }
  }
}
