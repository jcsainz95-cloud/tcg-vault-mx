'use client';

/**
 * El veredicto, a pantalla completa (§2.4): color Y signo Y texto, legible a un brazo de distancia. Se queda hasta
 * «Siguiente». Verde = entra · tinta = revisa la hora o el día · bermellón = no entra · papel = no se pudo preguntar.
 */
import { useEffect, useRef } from 'react';
import type { DoorCheck, DoorErrorKind } from '@/lib/api/card-show-door';
import { doorDate, doorTime, type DoorStrings } from '@/lib/card-show-door-i18n';
import type { MostradorLang } from '@/lib/card-show-mostrador-i18n';

export type DoorOutcome =
  | { state: 'checking' }
  | { state: 'result'; check: DoorCheck }
  | { state: 'problem'; problem: Exclude<DoorErrorKind, 'link'> };

type Tone = 'go' | 'hold' | 'stop' | 'blank';
const TONE: Record<Tone, { box: string; sign: string; ring: string }> = {
  go: { box: 'bg-success text-on-ink', sign: '✓', ring: 'border-[#f4f1ea]' },
  hold: { box: 'bg-ink text-on-ink', sign: '!', ring: 'border-[#f4f1ea]' },
  stop: { box: 'bg-accent text-on-ink', sign: '✕', ring: 'border-[#f4f1ea]' },
  blank: { box: 'bg-bg text-text', sign: '⚠', ring: 'border-text' },
};

export function verdictOf(check: DoorCheck, s: DoorStrings, lang: MostradorLang): { tone: Tone; title: string } {
  const pass = check.kind === 'pass';
  switch (check.result) {
    case 'ok':
      return { tone: 'go', title: pass ? s.okPass : s.okDay };
    case 'already': {
      const at = doorTime(check.arrivedAt) ?? '—';
      return { tone: 'hold', title: pass ? s.alreadyPass(at) : s.alreadyDay(at) };
    }
    case 'too_early':
      return { tone: 'hold', title: s.tooEarly(doorTime(check.opensFor) ?? '—') };
    case 'wrong_day':
      return { tone: 'hold', title: s.wrongDay(doorDate(check.date, lang) ?? '—') };
    case 'used_up':
      return { tone: 'stop', title: s.usedUp };
    case 'not_paid':
      return { tone: 'stop', title: s.notPaid };
    case 'void':
      return { tone: 'stop', title: s.void };
    case 'other_event':
      return { tone: 'stop', title: s.otherEvent };
    case 'unknown':
      return { tone: 'stop', title: s.unknown };
  }
}

export function ResultScreen({
  s,
  lang,
  outcome,
  onNext,
  onRetry,
}: {
  s: DoorStrings;
  lang: MostradorLang;
  outcome: DoorOutcome;
  onNext: () => void;
  onRetry: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const done = outcome.state !== 'checking';
  useEffect(() => {
    box.current?.focus();
    // La página de atrás no debe moverse bajo el veredicto.
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = before;
    };
  }, [done]);

  const check = outcome.state === 'result' ? outcome.check : null;
  const view =
    check !== null
      ? verdictOf(check, s, lang)
      : outcome.state === 'problem'
        ? { tone: 'blank' as const, title: outcome.problem === 'offline' ? s.offline : outcome.problem === 'rate' ? s.rate : s.failed }
        : { tone: 'blank' as const, title: s.checking };
  const look = TONE[view.tone];
  const passOk = check?.result === 'ok' && check.kind === 'pass';
  const short = view.title.length <= 10;

  return (
    <div
      ref={box}
      tabIndex={-1}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="door-verdict"
      data-testid="door-result"
      data-result={check?.result ?? (outcome.state === 'problem' ? outcome.problem : 'checking')}
      data-kind={check?.kind ?? undefined}
      className={`fixed inset-0 z-50 flex flex-col overflow-y-auto outline-none ${look.box}`}
    >
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-5 py-6 text-center [overflow-wrap:anywhere]">
        {outcome.state !== 'checking' && (
          <span aria-hidden="true" className="text-8xl font-semibold leading-none">
            {passOk ? '★' : look.sign}
          </span>
        )}
        {/* El pase no se puede confundir con un boleto: estrella y doble marco (CSB-23). */}
        <div className={passOk ? `w-full border-8 border-double px-3 py-5 ${look.ring}` : 'w-full'}>
          <h2 id="door-verdict" className={`font-serif font-semibold leading-[1.05] text-inherit ${short ? 'text-7xl' : 'text-5xl'}`}>
            {view.title}
          </h2>
        </div>
        {check?.attendee && <p className="font-serif text-4xl leading-tight">{check.attendee}</p>}
        {check?.isMinor && <p className={`border-4 px-4 py-1 text-2xl font-bold uppercase ${look.ring}`}>{s.minor}</p>}
        {check && check.kind !== null && (
          <div className="flex flex-col gap-1 text-xl">
            <p className="font-semibold">
              {check.kind === 'pass' ? s.passTicket : s.dayTicket}
              {check.number ? ` · ${check.number}` : ''}
            </p>
            {check.kind === 'day' && check.date && check.result !== 'wrong_day' && <p>{doorDate(check.date, lang)}</p>}
            {check.kind === 'pass' && check.used !== null && check.entries !== null && <p>{s.used(check.used, check.entries)}</p>}
          </div>
        )}
      </div>
      {done && (
        <div className="sticky bottom-0 mx-auto flex w-full max-w-xl flex-col gap-3 bg-inherit px-5 pb-6 pt-3">
          {outcome.state === 'problem' && (
            <button type="button" onClick={onRetry} className="min-h-[56px] w-full border-2 border-text font-mono text-base uppercase tracking-[0.06em] text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              {s.retry}
            </button>
          )}
          <button
            type="button"
            onClick={onNext}
            className={`min-h-[72px] w-full border-2 font-mono text-xl font-semibold uppercase tracking-[0.06em] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 ${
              view.tone === 'blank' ? 'border-text bg-text text-primary-fg' : 'border-[#f4f1ea] bg-[#f4f1ea] text-[#1a1a18] focus-visible:outline-[#f4f1ea]'
            }`}
          >
            {s.next}
          </button>
        </div>
      )}
    </div>
  );
}
