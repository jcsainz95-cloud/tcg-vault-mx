/**
 * refund-cap.util.ts — §CARDSHOW-BOLETOS E4 §2: lo devuelto de UNA compra, por acumulado en orden `(refundedAt, id)` y topado
 * a lo que se cobró. La usan «Ventas» del evento (CSB-67) y Finanzas: una compra devuelta y además disputada no se resta dos
 * veces en ninguna de las dos. Las filas revertidas (`reversedAt`) no cuentan.
 */
export interface ReturnRow {
  id: string;
  amountCents: number;
  refundedAt: Date;
  reversedAt: Date | null;
}

export interface CappedReturn<R> {
  row: R;
  /** Lo que esta fila resta de verdad. */
  cents: number;
  /** Acumulado de la compra antes y después de esta fila (ya topado). */
  beforeCents: number;
  afterCents: number;
}

/** `rows` deben ser TODAS las de la compra, no solo las del periodo que se esté leyendo. */
export function cappedReturns<R extends ReturnRow>(totalCents: number, rows: readonly R[]): CappedReturn<R>[] {
  const live = rows
    .filter((r) => !r.reversedAt)
    .sort((a, b) => a.refundedAt.getTime() - b.refundedAt.getTime() || (a.id < b.id ? -1 : 1));
  let before = 0;
  return live.map((row) => {
    const after = Math.min(before + row.amountCents, totalCents);
    const out = { row, cents: after - before, beforeCents: before, afterCents: after };
    before = after;
    return out;
  });
}
