import { useEffect } from 'react';

const RELEASE_AFTER_MS = 10_000;
const USER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/**
 * §EVIDENCIA-L5 regla 6: llegar con `#<id>` cuando lo de arriba carga después. Desplaza hasta el elemento (sin
 * animación) y repite mientras la página crezca; se suelta para siempre al primer gesto del usuario o a los 10 s.
 * Sin ese `#` no mueve nada. ⛔ Quien lo llama debe montar junto con la página: desde ahí cuentan gesto y plazo.
 */
export function useHashArrival(id: string) {
  useEffect(() => {
    if (window.location.hash !== `#${id}`) return;
    const go = () => document.getElementById(id)?.scrollIntoView?.({ block: 'start', behavior: 'instant' });
    // `?.`/typeof: jsdom no trae `ResizeObserver` ni `scrollIntoView`.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(go);
    const release = () => {
      observer?.disconnect();
      clearTimeout(timer);
      for (const type of USER_EVENTS) window.removeEventListener(type, release, true);
    };
    const timer = setTimeout(release, RELEASE_AFTER_MS);
    for (const type of USER_EVENTS) window.addEventListener(type, release, { capture: true, passive: true });
    go();
    observer?.observe(document.body);
    return release;
  }, [id]);
}
