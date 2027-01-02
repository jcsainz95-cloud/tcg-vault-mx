/**
 * §CREDITO-TIENDA §8 — los cuatro campos aditivos de `GET /admin/finance/pnl`. Solo lectura, solo columnas persistidas.
 * La deuda es A LA FECHA (no depende del periodo); lo demás es del periodo. Las ventas y el IVA no cambian.
 */
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface PnlStoreCreditDTO {
  /** Deuda de la tienda hoy: disponible + apartado. */
  storeCreditOutstandingCents: number;
  /** Crédito gastado (apartados consumidos) en el periodo. */
  storeCreditRedeemedCents: number;
  /** Compras de inventario pagadas en crédito en el periodo (⛔ no son salida de efectivo). */
  inventoryPurchasesCreditCents: number;
  /** El extra: Σ (crédito neto − equivalente en efectivo) de esas compras. */
  storeCreditBonusCents: number;
}

export async function storeCreditPnl(
  db: Pick<PrismaService, 'storeCreditAccount' | 'storeCreditHold' | 'sellRequest'>,
  period?: Prisma.DateTimeFilter,
): Promise<PnlStoreCreditDTO> {
  const [available, reserved, redeemed, purchases] = await Promise.all([
    db.storeCreditAccount.aggregate({ _sum: { balanceCents: true } }),
    db.storeCreditHold.aggregate({ where: { status: 'reserved' }, _sum: { amountCents: true } }),
    db.storeCreditHold.aggregate({ where: { status: 'consumed', ...(period ? { consumedAt: period } : {}) }, _sum: { amountCents: true } }),
    db.sellRequest.aggregate({
      where: { status: 'pagada', payoutMethod: 'store_credit', ...(period ? { paidAt: period } : {}) },
      _sum: { payoutCreditNetCents: true, payoutCashEquivalentNetCents: true },
    }),
  ]);
  const credit = purchases._sum.payoutCreditNetCents ?? 0;
  return {
    storeCreditOutstandingCents: (available._sum.balanceCents ?? 0) + (reserved._sum.amountCents ?? 0),
    storeCreditRedeemedCents: redeemed._sum.amountCents ?? 0,
    inventoryPurchasesCreditCents: credit,
    storeCreditBonusCents: credit - (purchases._sum.payoutCashEquivalentNetCents ?? 0),
  };
}
