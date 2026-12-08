/**
 * event-result.util.ts — §CARDSHOW-EVENTOS §7. `CardShowResult`: enteros en centavos, calculado SOLO en servidor.
 * `incomeCents` = los cuatro ingresos − faltante; `resultCents` = `incomeCents` − gastos pagados − comisión de tarjeta;
 * `keepPer100` = ⌊resultCents·100 / incomeCents⌋ (nulo sin ingresos). `plannedUnpaidCents` es informativo y NO resta.
 */
export interface CardShowResult {
  ticketsCardCents: number;
  ticketsCashCents: number;
  tablesCents: number;
  sponsorshipsCents: number;
  shortfallCents: number;
  incomeCents: number;
  expensesCents: number;
  cardFeeCents: number;
  cardFeeEstimated: boolean;
  resultCents: number;
  keepPer100: number | null;
  plannedUnpaidCents: number;
}

export interface ResultInputs {
  ticketsCardCents: number;
  ticketsCashCents: number;
  tablesCents: number;
  sponsorshipsCents: number;
  shortfallCents: number;
  expensesCents: number;
  cardFeeCents: number;
  cardFeeEstimated: boolean;
  plannedUnpaidCents: number;
}

export const ZERO_INPUTS: ResultInputs = {
  ticketsCardCents: 0,
  ticketsCashCents: 0,
  tablesCents: 0,
  sponsorshipsCents: 0,
  shortfallCents: 0,
  expensesCents: 0,
  cardFeeCents: 0,
  cardFeeEstimated: false,
  plannedUnpaidCents: 0,
};

export function buildResult(i: ResultInputs): CardShowResult {
  const income = i.ticketsCardCents + i.ticketsCashCents + i.tablesCents + i.sponsorshipsCents - i.shortfallCents;
  const result = income - i.expensesCents - i.cardFeeCents;
  return { ...i, incomeCents: income, resultCents: result, keepPer100: income > 0 ? Math.floor((result * 100) / income) : null };
}
