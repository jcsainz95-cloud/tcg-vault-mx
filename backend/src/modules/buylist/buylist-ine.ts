/**
 * §MESA-ALZA-TOTAL (docs/API_CONTRACT_MESA_ALZA_TOTAL.md) — la INE que pide un monto: qué cuenta como «válida» y las
 * marcas que se derivan de la bitácora (sin migración). ⛔ `KycProfile` aquí solo se LEE.
 */

/** Regla 4 — UNA definición para ofertar, autorizar y alza. */
export type IneState = 'ok' | 'missing' | 'rejected';

/**
 * «INE válida» = las DOS llaves en el expediente **y** `kycStatus !== 'rejected'`. ⛔ Nunca `SellRequest.ineProvided`
 * (foto del alta) ni el cotejo «en persona».
 */
export function ineStateOf(
  kyc: { ineFrontKey?: string | null; ineBackKey?: string | null; kycStatus?: string | null } | null | undefined,
): IneState {
  if (kyc?.kycStatus === 'rejected') return 'rejected';
  return kyc?.ineFrontKey && kyc.ineBackKey ? 'ok' : 'missing';
}
