/**
 * §AJUSTE-LEGADO regla 0 — `pay-spei` suma las LÍNEAS, así que un doble con total aprobado necesita líneas con precio
 * (la aplicación no produce total sin ellas). Aquí: una línea `aprobada` por el total que la prueba ya tenía puesto
 * (el releído al pagar); sin total, ninguna línea.
 */
export function approvedLines(totalCents: number | null | undefined) {
  return totalCents == null
    ? []
    : [{ id: 'linea-con-precio', itemStatus: 'aprobada' as const, offerDecision: null, approvedPriceCents: totalCents }];
}

/** Doble de `sellRequestItem.aggregate`: suma las líneas de `approvedLines`. */
export function aggregateOfApprovedLines(readTotal: () => unknown) {
  return jest.fn(async () => {
    const lines = approvedLines(readTotal() as number | null | undefined);
    return {
      _sum: { approvedPriceCents: lines.length ? lines.reduce((n, l) => n + l.approvedPriceCents, 0) : null },
      _count: { approvedPriceCents: lines.length },
    };
  });
}
