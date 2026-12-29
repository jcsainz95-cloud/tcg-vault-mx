'use client';

/** Una consulta de entrada a la vez: de «Revisando…» al veredicto, con reintento de la MISMA petición. */
import { useCallback, useRef, useState } from 'react';
import { DoorError, type DoorCheck } from '@/lib/api/card-show-door';
import type { DoorOutcome } from './ResultScreen';

export const UNKNOWN_QR: DoorCheck = {
  result: 'unknown',
  kind: null,
  id: null,
  attendee: null,
  isMinor: null,
  number: null,
  tier: null,
  date: null,
  arrivedAt: null,
  opensFor: null,
  used: null,
  entries: null,
};

export function useDoorCheck({ onLinkDead, onSettled }: { onLinkDead: () => void; onSettled?: () => void }) {
  const [outcome, setOutcome] = useState<DoorOutcome | null>(null);
  const request = useRef<(() => Promise<DoorCheck>) | null>(null);
  const turn = useRef(0);

  const run = useCallback(
    async (ask: () => Promise<DoorCheck>) => {
      const mine = ++turn.current;
      request.current = ask;
      setOutcome({ state: 'checking' });
      try {
        const check = await ask();
        if (mine !== turn.current) return;
        setOutcome({ state: 'result', check });
        onSettled?.();
      } catch (e) {
        if (mine !== turn.current) return;
        const kind = e instanceof DoorError ? e.kind : 'error';
        if (kind === 'link') {
          setOutcome(null);
          onLinkDead();
        } else setOutcome({ state: 'problem', problem: kind });
      }
    },
    [onLinkDead, onSettled],
  );

  return {
    outcome,
    run,
    /** Texto que no es un boleto: se dice sin llamar al servidor. */
    reject: useCallback(() => {
      turn.current++;
      request.current = null;
      setOutcome({ state: 'result', check: UNKNOWN_QR });
    }, []),
    retry: useCallback(() => {
      if (request.current) void run(request.current);
    }, [run]),
    close: useCallback(() => {
      turn.current++;
      setOutcome(null);
    }, []),
  };
}
