/**
 * §REPORTES-A §6.4 — rótulo de «Resultado» según `fixedCosts` del servidor (nunca fijo):
 * `configured=0` ⇒ «antes de gastos fijos»; `missingCount=0` ⇒ «Resultado»; `missingCount>0` ⇒ «parcial: faltan {n}».
 * Sin `resultCents` (o sin bloque `fixedCosts`) el número es `contributionCents`, y es «antes de gastos fijos».
 */
export type ResultLabel = { key: 'result.before' | 'result.full' | 'result.partial'; n: number };

export function resultLabelOf(hasResult: boolean, fx?: { configured: number; missingCount: number } | null): ResultLabel {
  if (!hasResult || !fx || fx.configured === 0) return { key: 'result.before', n: 0 };
  if (fx.missingCount > 0) return { key: 'result.partial', n: fx.missingCount };
  return { key: 'result.full', n: 0 };
}
