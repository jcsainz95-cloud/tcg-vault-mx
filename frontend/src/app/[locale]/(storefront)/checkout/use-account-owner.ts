import { useLayoutEffect, useRef } from 'react';

/**
 * `API_CONTRACT_GEMELAS.md` §3 «Excepción»: si la CUENTA dueña de la vista cierra sesión o cambia, `onGone` la rehace
 * de cero (también desde otra pestaña, por `useSession`). Cargar la sesión no es cambio. Mientras la vista es la de
 * invitado (su ventana o su confirmación) no hay cuenta dueña: GI-6 sigue igual.
 */
export function useAccountOwner({ ready, userId, guestFlow, onGone }: { ready: boolean; userId: string | null; guestFlow: boolean; onGone: () => void }) {
  const owner = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!ready) return;
    if (owner.current && owner.current !== userId) {
      owner.current = null;
      onGone();
    } else if (!guestFlow) {
      owner.current = userId;
    }
  }, [ready, userId, guestFlow, onGone]);
}
