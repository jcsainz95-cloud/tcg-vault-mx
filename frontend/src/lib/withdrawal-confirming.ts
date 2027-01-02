'use client';

import { useEffect, useSyncExternalStore } from 'react';

/**
 * §RETIRO-PAGO §4: «recién pagado, sin webhook». Marca `shipmentId` en `sessionStorage` (solo id y hora, ⛔ nunca
 * el `clientSecret`). Dura 1 minuto; después vuelven los botones y el servidor sigue respondiendo `processing`.
 */
export const CONFIRMING_KEY = 'tcg.shipments.confirming';
export const CONFIRMING_MAX_MS = 60_000;
export const CONFIRMING_POLL_MS = 4_000;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function read(): Record<string, number> {
  try {
    const raw = window.sessionStorage.getItem(CONFIRMING_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function write(map: Record<string, number>) {
  try {
    window.sessionStorage.setItem(CONFIRMING_KEY, JSON.stringify(map));
  } catch {
    /* sin sessionStorage no hay marca: los botones vuelven y el servidor responde `processing` */
  }
  emit();
}

export function markConfirming(id: string) {
  write({ ...read(), [id]: Date.now() });
}

export function clearConfirming(id: string) {
  const map = read();
  if (!(id in map)) return;
  delete map[id];
  write(map);
}

function remainingMs(id: string): number {
  const at = read()[id];
  return at ? Math.max(0, at + CONFIRMING_MAX_MS - Date.now()) : 0;
}

export const isConfirming = (id: string) => remainingMs(id) > 0;

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useConfirming(id: string): boolean {
  const confirming = useSyncExternalStore(subscribe, () => isConfirming(id), () => false);
  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(emit, remainingMs(id) + 50);
    return () => window.clearTimeout(timer);
  }, [confirming, id]);
  return confirming;
}
