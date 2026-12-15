/**
 * order-mirror-labels.ts — §BOVEDA-WA-ACC_4 §4.2 (BWA-81): los textos de cliente (ES) de retiros, envíos y colocación.
 * Función pura, una sola fuente para el panel y el cliente. ⛔ Nunca devuelve el código crudo: un valor desconocido cae en el genérico.
 */

/** `ShipmentStatus` → texto del RETIRO de bóveda (`vaultPieces[].withdrawal.statusLabel`). */
export const WITHDRAWAL_STATUS_LABEL: Record<string, string> = {
  solicitado: 'Retiro solicitado',
  picking: 'Preparando tu retiro',
  guia: 'Guía generada',
  enviado: 'En camino',
  entregado: 'Entregado',
  cancelado: 'Retiro cancelado',
};

export const withdrawalStatusLabelOf = (status: string): string => WITHDRAWAL_STATUS_LABEL[status] ?? 'Retiro en proceso';

/** `ShipmentRequest.cancelReason` → `cancelLabel` (retiro y envío). Razón desconocida ⇒ «Cancelado». */
export const CANCEL_REASON_LABEL: Record<string, string> = {
  emptied_by_refund: 'Cancelado porque se reembolsó tu compra',
  emptied_by_chargeback: 'Cancelado por contracargo de tu pago',
};

export const cancelLabelOf = (reason: string | null | undefined): string => (reason ? CANCEL_REASON_LABEL[reason] : undefined) ?? 'Cancelado';

/** Razones de BAJA de la colocación que pueden viajar crudas (lista blanca; ESP-S3). */
export const PLACEMENT_CANCEL_REASONS: ReadonlySet<string> = new Set(['full_refund', 'chargeback', 'nothing_to_place']);

/** Colocación del pedido a bóveda → `vaultStatus.label`. */
export function vaultStatusLabelOf(status: string, cancelReason: string | null | undefined): string {
  if (status === 'pending') return 'Por colocar en tu bóveda';
  if (status === 'placed') return 'Guardado en tu bóveda';
  if (status === 'cancelled') {
    if (cancelReason === 'full_refund') return 'Cancelado: se reembolsó tu compra';
    if (cancelReason === 'chargeback') return 'Cancelado por contracargo';
    if (cancelReason === 'nothing_to_place') return 'Sin piezas por guardar';
    return 'Cancelado';
  }
  return 'En proceso';
}

/**
 * `{cancelReason?, cancelLabel}` de un retiro/envío CANCELADO. ⛔ El código crudo solo viaja si es uno de los conocidos (un código nuevo e interno
 * no se filtra al cliente): cualquier otro ⇒ solo `cancelLabel: 'Cancelado'`.
 */
export function cancelInfoOf(reason: string | null | undefined): { cancelReason?: string; cancelLabel: string } {
  return { ...(reason && reason in CANCEL_REASON_LABEL ? { cancelReason: reason } : {}), cancelLabel: cancelLabelOf(reason) };
}
