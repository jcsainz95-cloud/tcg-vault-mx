/**
 * «Ventas» de un evento (API_CONTRACT_CARDSHOW_BOLETOS §11), solo `super_admin`. Dinero en centavos enteros: aquí no se
 * suma, resta ni recalcula nada.
 */
import { apiRequest } from '../api-client';
import { config } from '../config';

export interface CsQty { qty: number; cents: number }
export interface CsMoney {
  grossCents: number;
  cardCents: number;
  cashCents: number;
  refundedCents: number;
  disputedCents: number;
  netCents: number;
  feeCents: number;
  /** Compras de tarjeta cobradas cuya comisión todavía no llega. */
  feeMissing: number;
  pendingCents: number;
}
export interface CsSalesDay {
  dayId: string;
  date: string;
  capacity: number | null;
  left: number | null;
  valid: number;
  reserved: number;
  early: CsQty;
  day: CsQty;
}
export interface CsSalesPass extends CsMoney { year: number; capacity: number; left: number; valid: number; reserved: number; qty: number }
export interface CsSales {
  days: CsSalesDay[];
  totals: CsMoney & { early: CsQty; day: CsQty };
  pass: CsSalesPass | null;
}

/** Modo MOCKS (Playwright/dev): evento sin ventas. */
const none: CsMoney = { grossCents: 0, cardCents: 0, cashCents: 0, refundedCents: 0, disputedCents: 0, netCents: 0, feeCents: 0, feeMissing: 0, pendingCents: 0 };

export function getCsSales(eventId: string): Promise<CsSales> {
  if (config.useMocks) return Promise.resolve({ days: [], totals: { early: { qty: 0, cents: 0 }, day: { qty: 0, cents: 0 }, ...none }, pass: null });
  return apiRequest<CsSales>(`/admin/card-show/events/${eventId}/sales`);
}
