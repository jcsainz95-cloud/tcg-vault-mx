import type { PaymentRefundDTO, RefundMissingVaultAccessoryResponse, VaultAccessoryMissingRefundDTO } from '@/types/contract';

/**
 * §2.6d (BWA-35): lo que el front pinta tras `refund-missing`. ⛔ «Reembolsado» solo si el servidor lo dice Y alguna fila
 * del intento no falló; si todas fallaron la línea vuelve a ofrecerse con «Falló, reintenta». El monto es el del servidor.
 */
export function refundOutcome(res: Pick<RefundMissingVaultAccessoryResponse, 'refunds' | 'missingRefund'> | null | undefined, fallbackCents: number): VaultAccessoryMissingRefundDTO {
  const cents = res?.missingRefund?.refundCents ?? fallbackCents;
  const rows: PaymentRefundDTO[] = res?.refunds ?? [];
  const allFailed = rows.length > 0 && rows.every((r) => r.status === 'failed');
  if (!res?.missingRefund || res.missingRefund.state !== 'refunded' || allFailed) return { refundCents: cents, state: 'offered', lastAttemptFailed: true };
  return { refundCents: cents, state: 'refunded', lastAttemptFailed: false };
}
