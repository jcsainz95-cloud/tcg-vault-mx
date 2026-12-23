'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GuestCheckoutQuoteResponse } from '@/types/contract';
import { readGuestAttempts, subscribeGuestAttempts, type GuestAttempt } from './guest-attempts';
import { twinHoldOf, type TwinHoldKey } from './twin-hold';

/**
 * Estado de «retenido por un pago de este navegador» sobre la cotización de invitado (§2).
 * Recotiza solo al cambiar el registro, al volver a la pestaña y al llegar `expiresAt`.
 */
export function useTwinHold({
  quote,
  pulls,
  stale,
  refetch,
}: {
  quote: GuestCheckoutQuoteResponse | undefined;
  pulls: { slug: string }[];
  /** La cotización en mano es la del carrito anterior (`isPlaceholderData`). */
  stale: boolean;
  refetch: () => unknown;
}) {
  const [attempts, setAttempts] = useState<GuestAttempt[]>([]);
  /** Lo que se vio retenido, con la cotización que lo decía. */
  const seen = useRef(new Map<TwinHoldKey, number>());
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;

  const reread = useCallback(() => setAttempts(readGuestAttempts()), []);
  useEffect(() => {
    reread();
    return subscribeGuestAttempts(reread);
  }, [reread]);

  const computed = useMemo(() => twinHoldOf(quote, pulls, attempts), [quote, pulls, attempts]);
  // Tras «Quitar», lo retenido no se suelta hasta la cotización NUEVA: con la vieja, PAGAR no se enciende.
  const fresh = useRef(computed);
  if (!stale) fresh.current = computed;
  const hold = stale && fresh.current.keys.size > 0 ? fresh.current : computed;

  /**
   * Para los efectos que corrigen el carrito. Lee el registro AHORA (no el estado, que puede ir un paso
   * atrás) y responde «no toques esta llave»: retenida, o dejó de estarlo y la cotización en mano es la
   * misma de entonces (hay que esperar una fresca).
   */
  const keeper = useCallback(
    (q: GuestCheckoutQuoteResponse, at: number, localPulls: { slug: string }[]) => {
      const now = twinHoldOf(q, localPulls, readGuestAttempts());
      for (const key of now.keys) seen.current.set(key, at);
      return (key: TwinHoldKey) => now.keys.has(key) || seen.current.get(key) === at;
    },
    [],
  );

  useEffect(() => {
    if (seen.current.size > 0) void refetchRef.current();
  }, [attempts]);

  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'hidden' || seen.current.size === 0) return;
      reread();
      void refetchRef.current();
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [reread]);

  const expiresAt = hold.latest?.expiresAt;
  useEffect(() => {
    if (!expiresAt) return;
    const timer = setTimeout(reread, Math.max(0, Date.parse(expiresAt) - Date.now()) + 250);
    return () => clearTimeout(timer);
  }, [expiresAt, reread]);

  return { hold, keeper, attempts };
}
