/**
 * §BUYLIST-PERSONA (docs/API_CONTRACT_BUYLIST_PERSONA.md) — constantes y la regla del neto, en UN fichero.
 *
 * Las dos preguntas abiertas al dueño viven aquí o en un dial; cambiar la respuesta es UNA línea:
 *  - Q1 (guía ya comprada al marcar): `PERSONA_ABSORB_GUIDE_COST = true` (A: la tienda absorbe; el vendedor recibe el bruto íntegro).
 *    Con `false` (B) el vendedor sigue pagando la tarifa de envío ya congelada de su oferta.
 *  - Q2 (plazo): dial `buylist_persona_deadline_days` (def. 7; B = 14), ver `settings.constants.ts`.
 */
import { computePayoutNetCents, PayoutAmounts } from './buylist-payout';

/** Q1 A. ⛔ Nunca se descuenta al vendedor un costo que él no causó (decisión del dueño por defecto). */
export const PERSONA_ABSORB_GUIDE_COST = true;

/** Respaldo SOLO para mocks unitarios sin el dial leído (el default real vive en `SETTING_DEFAULTS`). */
export const PERSONA_DEADLINE_DEFAULT_DAYS = 7;

/**
 * El neto de una solicitud marcada `in_person`, con la MISMA función que el neto sellado (`computePayoutNetCents`): sin guía
 * `shippingFeeCents = 0` y `netCents = bruto`. Con Q1 = B y una guía ya comprada, se conserva la tarifa congelada original.
 */
export function personaPayoutOf(
  row: { approvedTotalCents?: number | null; offerGrossCents?: number | null; quotedTotalCents?: number | null },
  o: { originalShippingFeeCents: number; hadPurchasedGuide: boolean; absorbGuideCost?: boolean },
): PayoutAmounts {
  const keepFee = !(o.absorbGuideCost ?? PERSONA_ABSORB_GUIDE_COST) && o.hadPurchasedGuide;
  return computePayoutNetCents({ ...row, offerShippingFeeCents: keepFee ? o.originalShippingFeeCents : 0 });
}
