'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { previewBatch, type PreviewCard, type PreviewDetail } from '@/lib/api/inventory-alta';

/** AL-9: el error de consulta se reintenta solo a 2, 5 y 15 s; además, «Reintentar». */
export const PREVIEW_RETRY_MS = [2000, 5000, 15000];

export interface PreviewState {
  cards: Record<string, PreviewCard>;
  notFound: string[];
  pctDefault: number | null;
  error: boolean;
  retry: () => void;
  /** Vuelve a pedir esas cartas (al entrar a «Revisar», o tras crear una versión). */
  refresh: (ids?: string[]) => void;
}

/** Una petición por tanda de cartas que aún no se conocen (≤ 200). */
export function usePreview(cardIds: string[], detail: PreviewDetail): PreviewState {
  const [cards, setCards] = useState<Record<string, PreviewCard>>({});
  const [notFound, setNotFound] = useState<string[]>([]);
  const [pctDefault, setPct] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [round, setRound] = useState(0);
  const inflight = useRef(new Set<string>());
  const stale = useRef(new Set<string>());
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const idsRef = useRef(cardIds);
  idsRef.current = cardIds;

  const idsKey = [...new Set(cardIds)].sort().join(',');

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    const wanted = [...new Set(idsRef.current)]
      .filter((id) => !inflight.current.has(id) && (stale.current.has(id) || (!cards[id] && !notFound.includes(id))))
      .slice(0, 200);
    if (wanted.length === 0 || error) return;
    wanted.forEach((id) => {
      inflight.current.add(id);
      stale.current.delete(id);
    });
    previewBatch(wanted, detail).then(
      (res) => {
        wanted.forEach((id) => inflight.current.delete(id));
        if (!alive.current) return;
        failures.current = 0;
        setPct(res.aportacionPctDefault);
        setCards((prev) => ({ ...prev, ...Object.fromEntries(res.cards.map((c) => [c.cardId, c])) }));
        if (res.notFound.length) setNotFound((prev) => [...prev, ...res.notFound]);
        setRound((r) => r + 1);
      },
      () => {
        wanted.forEach((id) => {
          inflight.current.delete(id);
          if (cards[id]) stale.current.add(id);
        });
        if (!alive.current) return;
        setError(true);
        const delay = PREVIEW_RETRY_MS[failures.current];
        failures.current += 1;
        if (delay !== undefined) {
          timer.current = setTimeout(() => setError(false), delay);
        }
      },
    );
    // `cards`/`notFound` se leen al disparar; lo que mueve la consulta son las cartas pedidas, el error y las rondas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, detail, error, round]);

  const retry = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    failures.current = 0;
    setError(false);
    setRound((r) => r + 1);
  }, []);

  const refresh = useCallback((ids?: string[]) => {
    (ids ?? idsRef.current).forEach((id) => stale.current.add(id));
    setError(false);
    setRound((r) => r + 1);
  }, []);

  return { cards, notFound, pctDefault, error, retry, refresh };
}
