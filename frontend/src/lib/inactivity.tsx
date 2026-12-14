'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useSession } from '@/lib/session';
import { clearClientSession } from '@/lib/api-client';
import { markIntentionalLogout } from '@/lib/session';
import { ACTIVITY_PING_EVENT } from '@/lib/keep-alive';

// Re-export de la primitiva de keep-alive (definida en `@/lib/keep-alive`, sin dependencias
// de router) para conveniencia; las pantallas pueden importar desde cualquiera de los dos.
export { ACTIVITY_PING_EVENT, pingActivity, useKeepSessionAlive } from '@/lib/keep-alive';

/** Umbral de inactividad tras el cual se cierra la sesión (5 minutos). */
export const INACTIVITY_LOGOUT_MS = 5 * 60 * 1000;

/** Eventos de actividad del usuario que reinician el temporizador. */
const ACTIVITY_EVENTS = [
  'mousemove',
  'mousedown',
  'keydown',
  'scroll',
  'touchstart',
] as const;

/**
 * Cierra la sesión automáticamente tras `INACTIVITY_LOGOUT_MS` sin actividad, para
 * TODOS los usuarios (storefront + admin, cualquier rol). Se monta alto (dentro de
 * `Providers`) para cubrir toda la app.
 *
 * - Se reinicia con `mousemove/mousedown/keydown/scroll/touchstart` y al volver la
 *   pestaña visible (`visibilitychange`).
 * - Solo actúa cuando hay sesión activa (`isAuthenticated`).
 * - `super_admin` queda exento. Al expirar (resto de roles) limpia SOLO la sesión local
 *   (`clearClientSession`, sin llamar a /auth/logout) y redirige a `/login?reason=inactivity`.
 */
export function InactivityProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated } = useSession();
  // super_admin: sin cierre por inactividad (dueño 2026-12-13); el tope absoluto de 7 días del backend sigue.
  const exempt = user?.role === 'super_admin';
  const router = useRouter();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isAuthenticated || exempt) return;

    function clearTimer() {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }

    async function triggerLogout() {
      clearTimer();
      // Solo sesión LOCAL: `logout()` global sube tokenVersion y mata las demás pestañas/dispositivos.
      markIntentionalLogout();
      clearClientSession();
      router.replace({ pathname: '/login', query: { reason: 'inactivity' } });
    }

    function reset() {
      clearTimer();
      timerRef.current = setTimeout(() => void triggerLogout(), INACTIVITY_LOGOUT_MS);
    }

    function onVisibility() {
      // Al volver a la pestaña contamos actividad y reiniciamos el temporizador.
      if (document.visibilityState === 'visible') reset();
    }

    for (const ev of ACTIVITY_EVENTS) {
      window.addEventListener(ev, reset, { passive: true });
    }
    // Ping sintético de actividad (operaciones largas de la app, p. ej. barrido de catálogo).
    window.addEventListener(ACTIVITY_PING_EVENT, reset);
    document.addEventListener('visibilitychange', onVisibility);
    reset(); // arranca el temporizador al montar / al iniciar sesión

    return () => {
      for (const ev of ACTIVITY_EVENTS) window.removeEventListener(ev, reset);
      window.removeEventListener(ACTIVITY_PING_EVENT, reset);
      document.removeEventListener('visibilitychange', onVisibility);
      clearTimer();
    };
  }, [isAuthenticated, exempt, router]);

  return <>{children}</>;
}
