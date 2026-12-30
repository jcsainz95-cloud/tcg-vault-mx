'use client';

/** Búsqueda por nombre o número de compra (§2.1). Lo tecleado no se guarda ni se registra. */
import { useEffect, useRef, useState } from 'react';
import { DoorError, searchDoorTickets, type DoorTicket } from '@/lib/api/card-show-door';
import { doorDate, doorTime, type DoorStrings } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { BIG_BTN } from './buttons';

export const SEARCH_DEBOUNCE_MS = 300;
export const SEARCH_MIN_LETTERS = 3;
/** Un número de compra (`123`, `CS-000123`) se busca desde el primer dígito (§2.1). */
const searchable = (term: string) => term.length >= SEARCH_MIN_LETTERS || /^(cs-?)?\d+$/i.test(term);

export function DoorSearch({
  s,
  lang,
  token,
  onCheckin,
  onLinkDead,
}: {
  s: DoorStrings;
  lang: MostradorLang;
  token: string;
  onCheckin: (t: DoorTicket) => void;
  onLinkDead: () => void;
}) {
  const [q, setQ] = useState('');
  const [items, setItems] = useState<DoorTicket[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const term = q.trim();

  useEffect(() => input.current?.focus(), []);

  useEffect(() => {
    setProblem(null);
    if (!searchable(term)) {
      setItems(null);
      setLoading(false);
      return;
    }
    const abort = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const found = await searchDoorTickets(token, term, abort.signal);
        if (!abort.signal.aborted) setItems(found);
      } catch (e) {
        if (abort.signal.aborted) return; // una respuesta vieja no pisa a la nueva
        const kind = e instanceof DoorError ? e.kind : 'error';
        setItems(null);
        if (kind === 'link') onLinkDead();
        else setProblem(kind === 'offline' ? s.offline : kind === 'rate' ? s.rate : s.failed);
      }
      if (!abort.signal.aborted) setLoading(false);
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [term, token, s, onLinkDead]);

  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-base font-semibold text-text">
        {s.searchButton}
        <input
          ref={input}
          type="search"
          value={q}
          maxLength={100}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(e) => setQ(e.target.value)}
          className="min-h-[56px] w-full border-2 border-text bg-bg px-3 text-xl font-normal text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        />
        <span className="text-sm font-normal text-muted">{s.searchHint}</span>
      </label>
      <div aria-live="polite" className="flex flex-col gap-3">
        {problem && (
          <p role="alert" className="border-2 border-text p-4 text-xl font-semibold text-text">
            {problem}
          </p>
        )}
        {loading && <p className="text-base text-muted">{s.searching}</p>}
        {!loading && items?.length === 0 && <p className="text-xl text-text">{s.noResults}</p>}
        <ul className="flex flex-col gap-3">
          {items?.map((it) => {
            const at = doorTime(it.arrivedAt);
            return (
              <li key={`${it.kind}-${it.id}`} data-testid="door-row" data-kind={it.kind} className={`flex flex-col gap-2 p-4 text-text [overflow-wrap:anywhere] ${it.kind === 'pass' ? 'border-4 border-double border-text' : 'border-2 border-border-strong'}`}>
                <p className="font-serif text-2xl leading-tight">{it.attendee}</p>
                {it.isMinor && <p className="self-start border-2 border-text px-2 font-bold uppercase">{s.minor}</p>}
                <p className="text-base">
                  <strong>{it.kind === 'pass' ? `★ ${s.passTicket}` : s.dayTicket}</strong>
                  {it.kind === 'day' && it.date ? ` · ${doorDate(it.date, lang)}` : ''}
                </p>
                <p className="font-mono text-sm text-muted">
                  {it.number} · {it.origin === 'door' ? s.door : s.online}
                  {it.kind === 'pass' && it.used !== null && it.entries !== null ? ` · ${s.used(it.used, it.entries)}` : ''}
                </p>
                {it.arrivedAt ? (
                  <p className="border-2 border-text bg-surface-2 p-3 text-center text-lg font-semibold">
                    {it.kind === 'pass' ? s.alreadyPass(at ?? '—') : s.alreadyDay(at ?? '—')}
                  </p>
                ) : (
                  <button type="button" className={BIG_BTN} aria-label={`${s.checkin}: ${it.attendee}`} onClick={() => onCheckin(it)}>
                    {s.checkin}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
