'use client';

/**
 * Corte de caja (§CARDSHOW-PUERTA §3.1 y §11.3): «Debía haber», lo contado, quién y, si no cuadra, por qué. Lo esperado y
 * la diferencia son del servidor. Se cierra en dos toques y el reintento lleva el mismo `clientKey` (no nacen dos cortes).
 * El «Debía haber» se relee cada 5 s y viaja como `seenExpectedCents`: ningún corte nace contra una cifra que no se vio.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Input } from '@/components/ui/Input';
import { DoorError } from '@/lib/api/card-show-door';
import { closeDoorCut, getDoorCut, type DoorCutBody, type DoorCutDay, type DoorCutResult } from '@/lib/api/card-show-door-sales';
import type { DoorSaleStrings } from '@/lib/card-show-door-sale-i18n';
import { doorDate } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';
import { formatMoneyCents } from '@/lib/format';
import { pesosToCentsOrNull } from '@/lib/money-input';
import { ALERT_BOX, BIG_BTN, OUT_BTN } from './buttons';

export const CUT_POLL_MS = 5_000;

interface Figures { days: DoorCutDay[] | null; dayId: string | null }
/** El día más antiguo sin cortar primero. */
const oldest = (days: DoorCutDay[]) => [...days].sort((a, b) => a.date.localeCompare(b.date))[0]?.dayId ?? null;

export function DoorCut({ s, lang, token, onDone, onLinkDead }: { s: DoorSaleStrings; lang: MostradorLang; token: string; onDone: () => void; onLinkDead: () => void }) {
  const [{ days, dayId }, setFigures] = useState<Figures>({ days: null, dayId: null });
  /** La misma pareja, para leerla al llegar una respuesta. */
  const shown = useRef<Figures>({ days: null, dayId: null });
  const [change, setChange] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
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
  /** Corte enviado sin respuesta: puede haberse guardado. */
  const unsure = useRef<DoorCutBody | null>(null);
  /** Sube al enviar un corte o al recibir la cifra por otro lado: una relectura atrasada no la pisa. */
  const turn = useRef(0);
  const asking = useRef(false);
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
  const put = useCallback((next: Figures) => {
    shown.current = next;
    setFigures(next);
  }, []);
  /** Pone las cifras nuevas; si la del día elegido cambió, desarma la confirmación y avisa. Lo capturado se queda. */
  const apply = useCallback(
    (next: DoorCutDay[]) => {
      const { days: before, dayId: chosen } = shown.current;
      const old = before?.find((d) => d.dayId === chosen);
      const now = next.find((d) => d.dayId === chosen);
      put({ days: next, dayId: now ? chosen : oldest(next) });
      if (!old || now?.expectedCents === old.expectedCents) return;
      setArmed(false);
      setErrors({});
      setProblem(null);
      if (!now) {
        setCounted('');
        setNote('');
        return setChange(s.cutGone);
      }
      const amount = formatMoneyCents(now.expectedCents, lang);
      setChange(now.expectedCents > old.expectedCents ? s.cutChanged(amount) : s.cutLower(amount));
    },
    [put, s, lang],
  );

  const load = useCallback(async () => {
    if (asking.current || working.current) return;
    asking.current = true;
    const mine = turn.current;
    try {
      const next = await getDoorCut(token);
      if (mine !== turn.current) return;
      setStale(false);
      if (!shown.current.days) setProblem(null);
      const { days: before, dayId: chosen } = shown.current;
      const moved = before?.find((d) => d.dayId === chosen)?.expectedCents !== next.find((d) => d.dayId === chosen)?.expectedCents;
      // La cifra cambió con un corte sin respuesta: se repite ESE (mismo `clientKey` y misma cifra vista, así que no puede
      // nacer uno nuevo). Si sí se guardó, sale su resultado.
      const pending = unsure.current;
      if (moved && pending && pending.dayId === chosen) {
        try {
          const saved = await closeDoorCut(token, pending);
          unsure.current = null;
          return setResult(saved);
        } catch (e) {
          if (e instanceof DoorError && e.kind === 'link') return onLinkDead();
          if (!(e instanceof DoorError) || !e.code) return setStale(true);
          unsure.current = null;
        }
      }
      apply(next);
    } catch (e) {
      if (e instanceof DoorError && e.kind === 'link') onLinkDead();
      else if (shown.current.days) setStale(true);
      else fail(e);
    } finally {
      asking.current = false;
    }
  }, [token, apply, fail, onLinkDead]);
  const done = result !== null;
  useEffect(() => {
    if (done) return;
    void load();
    const timer = setInterval(() => void load(), CUT_POLL_MS);
    return () => clearInterval(timer);
  }, [done, load]);

  const day = days?.find((d) => d.dayId === dayId) ?? null;
  const cents = pesosToCentsOrNull(counted);
  const edit = (set: (v: string) => void) => (v: string) => {
    set(v);
    setArmed(false);
    setErrors({});
    setProblem(null);
  };
  const pick = (id: string) => {
    put({ days, dayId: id });
    setArmed(false);
    setChange(null);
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
    const body = { dayId: day.dayId, countedCents: cents, closedByName: name.trim(), ...(note.trim() ? { note: note.trim() } : {}), seenExpectedCents: day.expectedCents };
    const fingerprint = JSON.stringify(body);
    if (attempt.current?.fingerprint !== fingerprint) attempt.current = { clientKey: globalThis.crypto.randomUUID(), fingerprint };
    const sending: DoorCutBody = { ...body, clientKey: attempt.current.clientKey };
    turn.current++;
    let reread = false;
    try {
      const saved = await closeDoorCut(token, sending);
      unsure.current = null;
      setResult(saved);
    } catch (e) {
      const error = e instanceof DoorError ? e : new DoorError('error');
      unsure.current = error.kind === 'offline' || (error.kind === 'error' && !error.code) ? sending : null;
      if (error.code === 'CS_CUT_EXPECTED_CHANGED') {
        const now = error.details.expectedCents;
        if (typeof now === 'number' && Number.isInteger(now) && days) apply(days.map((d) => (d.dayId === day.dayId ? { ...d, expectedCents: now } : d)));
        reread = true;
      } else fail(error);
    } finally {
      working.current = false;
      setBusy(false);
      setArmed(false);
    }
    if (reread) void load();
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
              <input type="radio" name="cut-day" className="h-5 w-5 accent-[color:var(--color-accent)]" checked={d.dayId === dayId} onChange={() => pick(d.dayId)} />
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
      {change && <p role="alert" className={ALERT_BOX}>{change}</p>}
      {stale && <p role="status" className="border-2 border-text p-3 text-base text-text">{s.checkingState}</p>}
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
