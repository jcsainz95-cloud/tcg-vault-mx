/**
 * §BOUNTY-SUGERENCIAS §2 (API_CONTRACT_BOUNTY_SUGERENCIAS) — el precio sugerido de un bounty. Vive UNA vez, en el servidor.
 *
 * `T` = tarifa vigente (curva de compra), `M` = mercado, en centavos enteros. Solo hay sugerencia si `T < M`:
 * `mitad = ceil((T + M) / 2)` y `precio = min(M, ceil(mitad / 100) × 100)` ⇒ `T < precio ≤ M`, así pasa `isBountyEffective`
 * y se paga completo (`bountyPayoutCents` no lo topa). `null` ⇔ la tarifa ya paga el mercado o más (o entrada que no es un
 * entero de centavos positivo): no se inventa precio.
 */
export function suggestedBountyPriceCents(curveQuoteCents: number, marketCents: number): number | null {
  if (!Number.isSafeInteger(curveQuoteCents) || !Number.isSafeInteger(marketCents)) return null;
  if (curveQuoteCents < 0 || marketCents <= 0 || curveQuoteCents >= marketCents) return null;
  const half = Math.ceil((curveQuoteCents + marketCents) / 2);
  return Math.min(marketCents, Math.ceil(half / 100) * 100);
}
