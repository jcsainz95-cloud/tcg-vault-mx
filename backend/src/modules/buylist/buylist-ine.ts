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

export type RaiseHeldReason = 'ine_missing' | 'ine_rejected' | 'operator_cap' | 'request_cap';

/** «La espera»: un alza que frenamos nosotros. Lo que se anota en la bitácora tras deshacer la transacción. */
export interface RaiseHeld {
  sellRequestId: string;
  itemId: string;
  grossCents: number;
  reason: RaiseHeldReason;
  /** Solo el `422` `missing` de `approve`/`adjust`: alguien confirmó la cifra y falta el archivo ⇒ se pide la INE. */
  requestIne: boolean;
}

const HELD = new WeakMap<object, RaiseHeld>();

/** Marca el error de un freno para que quien abrió la transacción sepa qué anotar DESPUÉS del rollback. */
export function raiseHeld<E extends object>(error: E, info: RaiseHeld): E {
  HELD.set(error, info);
  return error;
}

export function raiseHeldOf(error: unknown): RaiseHeld | undefined {
  return typeof error === 'object' && error !== null ? HELD.get(error) : undefined;
}
