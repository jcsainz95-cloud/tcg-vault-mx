'use client';

/** «Pago con tarjeta pendiente»: las compras de puerta sin pagar (§3). Se refresca cada 3 s. */
import { useCallback, useEffect, useState } from 'react';
import { DoorError } from '@/lib/api/card-show-door';
import { getDoorPending, readPayToken, type DoorPending as Row } from '@/lib/api/card-show-door-sales';
import type { DoorSaleStrings } from '@/lib/card-show-door-sale-i18n';
import { doorTime } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { formatMoneyCents } from '@/lib/format';
import { ALERT_BOX } from './buttons';
import { ORDER_POLL_MS, type DoorOrderRef } from './DoorOrderScreen';

export function DoorPending({ s, lang, token, onOpen, onLinkDead }: { s: DoorSaleStrings; lang: MostradorLang; token: string; onOpen: (o: DoorOrderRef) => void; onLinkDead: () => void }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setRows(await getDoorPending(token));
      setProblem(null);
    } catch (e) {
      const kind = e instanceof DoorError ? e.kind : 'error';
      if (kind === 'link') onLinkDead();
      else setProblem(kind === 'offline' ? s.checkingState : s.failed);
    }
  }, [token, onLinkDead, s]);
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), ORDER_POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <section className="flex flex-col gap-3">
      <h1 className="font-serif text-2xl text-text">{s.cardPending}</h1>
      {problem && <p role="alert" className={ALERT_BOX}>{problem}</p>}
      {!rows && !problem && <p className="text-base text-muted">{s.loading}</p>}
      {rows?.length === 0 && <p className="text-base text-muted">{s.pendingEmpty}</p>}
      <ul className="flex flex-col gap-3">
        {rows?.map((r) => {
          const until = doorTime(r.reservedUntil);
          return (
            <li key={r.orderId}>
              <button
                type="button"
                className="flex min-h-[72px] w-full flex-col gap-1 border-4 border-dashed border-text p-3 text-left text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                onClick={() => onOpen({ ...r, mode: readPayToken(r.orderId) ? 'card' : 'cash' })}
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-mono text-sm font-semibold uppercase">{s.stateDue}</span>
                  <span className="font-brand text-2xl font-bold tabular">{formatMoneyCents(r.totalCents, lang)}</span>
                </span>
                <span className="font-serif text-xl [overflow-wrap:anywhere]">{r.label}</span>
                <span className="font-mono text-xs text-muted">
                  {s.purchase(r.number)}
                  {until ? ` · ${s.dueBy(until)}` : ''}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
