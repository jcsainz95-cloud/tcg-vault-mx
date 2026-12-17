'use client';

import { useCallback, useEffect, useRef, type RefObject } from 'react';

/**
 * PPT-28 (a11y, qa C3): tras «Quitar» el botón desaparece y el foco caía en `BODY`. Destino lógico y estable: si la nueva
 * cotización deja OTRA pieza pendiente ⇒ el «Quitar» de su aviso; si no ⇒ el encabezado del carrito (`tabindex=-1`).
 * Se mueve cuando la recotización TERMINA (no antes: el aviso viejo ya no está y el nuevo aún no existe).
 */
export function usePricePendingFocus(opts: { pendingCount: number; settled: boolean; headingRef: RefObject<HTMLElement | null> }) {
  const { pendingCount, settled, headingRef } = opts;
  const armed = useRef(false);
  const arm = useCallback(() => {
    armed.current = true;
  }, []);
  useEffect(() => {
    if (!armed.current || !settled) return;
    armed.current = false;
    if (pendingCount > 0) document.querySelector<HTMLElement>('[data-testid="price-pending-remove"]')?.focus();
    else headingRef.current?.focus();
  }, [pendingCount, settled, headingRef]);
  return arm;
}
