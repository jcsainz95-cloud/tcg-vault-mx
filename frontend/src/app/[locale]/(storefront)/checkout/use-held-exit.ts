import { useEffect, useRef, type RefObject } from 'react';
import type { HeldItem } from './twin-hold';

/**
 * Foco del aviso de «retenido» y sus «Quitar» (`API_CONTRACT_GEMELAS.md` §2). El aviso toma el foco solo si sale tras
 * pulsar PAGAR (`focusHeld`, que enciende la vista): al recargar o en pestaña nueva solo se anuncia.
 */
export function useHeldExit({
  shown,
  titleRef,
  cart,
  onRemoved,
}: {
  shown: boolean;
  titleRef: RefObject<HTMLElement | null>;
  cart: { remove: (id: string) => void; removeAccessory: (id: string) => void; removeDeckPull: (slug: string) => void };
  /** El total y los errores del intento anterior ya no valen: mandan los de la cotización nueva. */
  onRemoved: () => void;
}) {
  const heldRef = useRef<HTMLDivElement>(null);
  const focusHeld = useRef(false);
  /** Tras «Quitar», si el aviso se va, el foco pasa al título (no se pierde en el `body`). */
  const removed = useRef(false);
  useEffect(() => {
    if (!shown && removed.current) {
      removed.current = false;
      titleRef.current?.focus({ preventScroll: true });
    }
    if (!shown || !focusHeld.current) return;
    focusHeld.current = false;
    heldRef.current?.focus({ preventScroll: true });
    heldRef.current?.scrollIntoView?.({ block: 'center' });
  }, [shown, titleRef]);

  /** Solo quita el cliente. */
  function removeHeld(item: HeldItem) {
    focusHeld.current = false;
    removed.current = true;
    heldRef.current?.focus({ preventScroll: true });
    onRemoved();
    if (item.kind === 'piece') cart.remove(item.id);
    else if (item.kind === 'accessory') cart.removeAccessory(item.id);
    else cart.removeDeckPull(item.id);
  }

  return { heldRef, focusHeld, removeHeld };
}
