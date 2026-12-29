'use client';

/**
 * Corte de caja (§CARDSHOW-PUERTA §3.1): «Debía haber», lo contado, quién y, si no cuadra, por qué. Lo esperado y la
 * diferencia son del servidor. Se cierra en dos toques y el reintento lleva el mismo `clientKey` (no nacen dos cortes).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/Input';
import { DoorError } from '@/lib/api/card-show-door';
import { closeDoorCut, getDoorCut, type DoorCutDay, type DoorCutResult } from '@/lib/api/card-show-door-sales';
import type { DoorSaleStrings } from '@/lib/card-show-door-sale-i18n';
import { doorDate } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { formatMoneyCents } from '@/lib/format';
import { pesosToCentsOrNull } from '@/lib/money-input';
import { ALERT_BOX, BIG_BTN, OUT_BTN } from './buttons';

export function DoorCut({ s, lang, token, onDone, onLinkDead }: { s: DoorSaleStrings; lang: MostradorLang; token: string; onDone: () => void; onLinkDead: () => void }) {
  const [days, setDays] = useState<DoorCutDay[] | null>(null);
  const [dayId, setDayId] = useState<string | null>(null);
  const [counted, setCounted] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ counted?: string; name?: string; note?: string }>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<DoorCutResult | null>(null);
  const working = useRef(false);
  const attempt = useRef<{ clientKey: string; fingerprint: string } | null>(null);
  const money = (c: number) => formatMoneyCents(c, lang);
  const verdict = (diff: number) => (diff === 0 ? s.balanced : diff < 0 ? s.short(money(Math.abs(diff))) : s.over(money(diff)));

  const fail = useCallback(
    (e: unknown) => {
      const error = e instanceof DoorError ? e : new DoorError('error');
      if (error.kind === 'link') return onLinkDead();
      if (error.code === 'CS_CUT_NOTE_REQUIRED') return setErrors({ note: s.errNote });
      setProblem(error.kind === 'offline' ? s.offlineSale : error.kind === 'rate' ? s.rate : s.failed);
    },
    [onLinkDead, s],
  );
  const load = useCallback(async () => {
    setProblem(null);
    try {
      const next = await getDoorCut(token);
      setDays(next);
      // El día más antiguo sin cortar primero.
      setDayId((now) => now ?? [...next].sort((a, b) => a.date.localeCompare(b.date))[0]?.dayId ?? null);
    } catch (e) {
      fail(e);
    }
  }, [token, fail]);
  useEffect(() => void load(), [load]);

  const day = days?.find((d) => d.dayId === dayId) ?? null;
  const cents = pesosToCentsOrNull(counted);
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setArmed(false);
    setErrors({});
    setProblem(null);
  };

  async function close() {
    if (!day || working.current) return;
    const found = { ...(cents === null ? { counted: s.errCounted } : {}), ...(name.trim() ? {} : { name: s.errName }) };
    setErrors(found);
    setProblem(null);
    if (cents === null || !name.trim()) return;
    if (!armed) return setArmed(true);
    working.current = true;
    setBusy(true);
    const body = { dayId: day.dayId, countedCents: cents, closedByName: name.trim(), ...(note.trim() ? { note: note.trim() } : {}) };
    const fingerprint = JSON.stringify(body);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { clientKey: globalThis.crypto.randomUUID(), fingerprint };
    try {
      setResult(await closeDoorCut(token, { ...body, clientKey: attempt.current.clientKey }));
    } catch (e) {
      fail(e);
    } finally {
      working.current = false;
      setBusy(false);
      setArmed(false);
    }
  }

  const row = (label: string, value: ReactNode, id: string) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-border py-2">
      <dt className="font-mono text-sm uppercase tracking-[0.06em] text-muted">{label}</dt>
      <dd data-testid={id} className="font-serif text-4xl text-text tabular">{value}</dd>
    </div>
  );

  if (result) {
    return (
      <section className="flex flex-col gap-5">
        <h1 className="font-serif text-2xl text-text">{s.closed(result.seq)}</h1>
        <dl>
          {row(s.expected, money(result.expectedCents), 'door-cut-expected')}
          {row(s.counted, money(result.countedCents), 'door-cut-counted')}
        </dl>
        <p role="status" data-testid="door-cut-verdict" className={`px-4 py-6 text-center font-serif text-4xl font-semibold text-[#f4f1ea] ${result.diffCents === 0 ? 'bg-success' : result.diffCents < 0 ? 'bg-accent' : 'bg-ink'}`}>
          {verdict(result.diffCents)}
        </p>
        <button type="button" className={BIG_BTN} onClick={onDone}>{s.done}</button>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-5">
      <h1 className="font-serif text-2xl text-text">{s.cut}</h1>
      {!days && !problem && <p className="text-base text-muted">{s.loading}</p>}
      {days?.length === 0 && <p className="text-base text-muted">{s.noDays}</p>}
      {days && days.length > 1 && (
        <fieldset>
          <legend className="eyebrow mb-2">{s.pickDay}</legend>
          {days.map((d) => (
            <label key={d.dayId} className="flex min-h-[44px] items-center gap-3 text-base text-text">
              <input type="radio" name="cut-day" className="h-5 w-5 accent-[color:var(--color-accent)]" checked={d.dayId === dayId} onChange={() => { setDayId(d.dayId); setArmed(false); }} />
              {doorDate(d.date, lang)} · {money(d.expectedCents)}
            </label>
          ))}
        </fieldset>
      )}
      {day && (
        <>
          <p className="text-base text-muted">
            {doorDate(day.date, lang)} · {s.cashOrders(day.cashOrders)}
          </p>
          {day.lastCut && <p className="text-base text-muted">{s.lastCut(day.lastCut.seq, verdict(day.lastCut.diffCents))}</p>}
          <dl>{row(s.expected, money(day.expectedCents), 'door-cut-expected')}</dl>
          <Input label={s.counted} inputMode="decimal" autoComplete="off" value={counted} error={errors.counted} onChange={(e) => edit(setCounted)(e.target.value)} />
          <Input label={s.yourName} autoComplete="off" autoCapitalize="words" maxLength={80} value={name} error={errors.name} onChange={(e) => edit(setName)(e.target.value)} />
          <Input label={s.note} autoComplete="off" maxLength={300} value={note} error={errors.note} onChange={(e) => edit(setNote)(e.target.value)} />
        </>
      )}
      {problem && <p role="alert" className={ALERT_BOX}>{problem}</p>}
      {day && (
        <button type="button" className={BIG_BTN} disabled={busy} onClick={() => void close()}>
          {armed && cents !== null ? s.closeAgain(money(cents)) : s.closeCount}
        </button>
      )}
      {!days && problem && <button type="button" className={OUT_BTN} onClick={() => void load()}>{s.retry}</button>}
    </section>
  );
}
