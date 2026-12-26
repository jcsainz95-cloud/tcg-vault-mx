'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * §BUSCADOR-MOVIL: puente entre el campo fijo de la cabecera (celular) y la vista que ya es dueña del término (Comprar).
 * La cabecera vive en el layout y no puede recibir props de la página: la vista publica aquí SU estado y la cabecera lo
 * usa tal cual, así el campo de arriba y el de FILTROS enseñan siempre lo mismo. Sin vista publicada, la cabecera navega.
 */
export interface HeaderSearchBinding {
  term: string;
  setTerm: (value: string) => void;
  /** Búsqueda asentada (Enter o salir del campo). */
  commit: (value: string) => void;
}

let current: HeaderSearchBinding | null = null;
const listeners = new Set<() => void>();

function publish(next: HeaderSearchBinding | null) {
  current = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHeaderSearchBinding(): HeaderSearchBinding | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/** `setTerm` y `commit` deben ser estables (setters de `useState`). */
export function useProvideHeaderSearch(
  term: string,
  setTerm: HeaderSearchBinding['setTerm'],
  commit: HeaderSearchBinding['commit'],
  enabled = true,
) {
  useEffect(() => {
    if (enabled) publish({ term, setTerm, commit });
  }, [term, setTerm, commit, enabled]);
  useEffect(() => () => publish(null), [enabled]);
}
