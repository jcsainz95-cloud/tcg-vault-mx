/**
 * checkout-store-credit.ts — 💰 §CREDITO-TIENDA §2/§6 en la compra con cuenta: qué es elegible y cuánto se aplica. La cuenta
 * del dinero es `planStoreCreditSpend` (`common/store-credit.ts`); mover saldo es de `StoreCreditService`.
 */
import { Prisma } from '@prisma/client';
import { BusinessException } from '../../common/business.exception';
import { planStoreCreditSpend, StoreCreditScope, StoreCreditSpend } from '../../common/store-credit';
import { StoreCreditService } from '../store-credit/store-credit.service';

/** Una pieza del carrito ya preciada: su tipo y lo que se cobra por ella. */
export interface CreditEligibleLine {
  productType: string;
  unitPriceCents: number;
}

export interface CheckoutCreditPlan extends StoreCreditSpend {
  balanceCents: number;
  eligibleCents: number;
  scope: StoreCreditScope[];
}

/** §2: Σ de las líneas cuyo tipo está en el dial; `accessory` = sueltos y paquetes. ⛔ Nunca envío. */
export function eligibleCentsOf(scope: readonly StoreCreditScope[], lines: readonly CreditEligibleLine[], accessoryCents: number): number {
  const pieces = lines.filter((l) => (scope as readonly string[]).includes(l.productType)).reduce((a, l) => a + l.unitPriceCents, 0);
  return pieces + (scope.includes('accessory') ? accessoryCents : 0);
}

export async function planCheckoutCredit(
  db: Prisma.TransactionClient,
  credit: StoreCreditService,
  input: { userId: string; lines: readonly CreditEligibleLine[]; accessoryCents: number; totalCents: number; ownHeldCents?: number },
): Promise<CheckoutCreditPlan> {
  const [balance, config] = await Promise.all([credit.getBalance(input.userId, db), credit.getConfig(db)]);
  const balanceCents = balance.balanceCents + (input.ownHeldCents ?? 0);
  const eligibleCents = eligibleCentsOf(config.scope, input.lines, input.accessoryCents);
  const spend = planStoreCreditSpend({ balanceCents, eligibleCents, totalCents: input.totalCents, frozen: balance.frozen });
  return { ...spend, balanceCents, eligibleCents, scope: config.scope };
}

/** `409 STORE_CREDIT_CHANGED {appliedCents, cardCents}` (§6). */
export function storeCreditChanged(appliedCents: number, cardCents: number): BusinessException {
  return BusinessException.conflict('STORE_CREDIT_CHANGED', 'The store credit for this checkout changed; review the total and pay again', {
    appliedCents,
    cardCents,
  });
}
