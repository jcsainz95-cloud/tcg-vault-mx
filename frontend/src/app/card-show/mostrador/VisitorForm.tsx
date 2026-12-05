'use client';

import { useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { CARD_SHOW, CARD_SHOW_GAMES, cardShowGameLabel, type CardShowGame } from '@/content/card-show';
import type { MostradorVisitorBody, MostradorVisitorResult } from '@/lib/card-show-mostrador-api';
import type { MostradorStrings } from '@/lib/card-show-mostrador-i18n';
import { PrivacyCheckbox, isEmail } from '../_components/form-shared';

export const BIG_BTN =
  'min-h-[56px] border border-text bg-text px-6 font-mono text-sm uppercase tracking-[0.06em] text-primary-fg disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
export const OUT_BTN =
  'min-h-[56px] border border-border-strong px-6 font-mono text-sm uppercase tracking-[0.06em] text-text hover:border-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

export function NewPlayerForm({
  s,
  submit: send,
  onCancel,
  honeypot,
  onError,
  onDone,
}: {
  s: MostradorStrings;
  submit: (body: MostradorVisitorBody) => Promise<MostradorVisitorResult>;
  onCancel?: () => void;
  honeypot?: boolean;
  onError: (e: unknown) => string;
  onDone: (r: MostradorVisitorResult) => void;
}) {
  const [game, setGame] = useState<CardShowGame | ''>('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [isMinor, setIsMinor] = useState(false);
  const [guardian, setGuardian] = useState(false);
  const [consent, setConsent] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [website, setWebsite] = useState('');

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (name.trim() === '') e.name = s.needName;
    if (!isEmail(email)) e.email = s.needEmail;
    if (game === '') e.game = s.needGame;
    if (isMinor && !guardian) e.guardian = s.needGuardian;
    if (!consent) e.consent = s.needConsent;
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setMsg(null);
    if (!validate()) return;
    setBusy(true);
    try {
      const r = await send({
        ...(honeypot ? { website } : {}),
        name: name.trim(),
        email: email.trim(),
        gameInterest: game as CardShowGame,
        isMinor,
        guardianConsent: isMinor ? guardian : undefined,
        consent: true,
      });
      // Resumen con lo TECLEADO (no con el eco del servidor): «tal cual lo que capturaron».
      onDone({ status: r.status, lead: { name: name.trim(), email: email.trim(), gameInterest: game as CardShowGame, isMinor } });
    } catch (e) {
      setMsg(onError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 border border-text p-4">
      <h2 className="font-serif text-xl text-text">{s.newTitle}</h2>
      <Input label={s.name} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} error={errs.name} />
      <Input label={s.email} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} error={errs.email} />
      <Select
        label={s.gameInterest}
        placeholder={s.pickGame}
        value={game}
        onChange={(e) => setGame(e.target.value as CardShowGame | '')}
        options={CARD_SHOW_GAMES.map((g) => ({ value: g.id, label: g.label }))}
        error={errs.game}
      />
      <label className="flex items-center gap-3 text-sm text-text">
        <input type="checkbox" checked={isMinor} onChange={(e) => setIsMinor(e.target.checked)} className="h-6 w-6 accent-[color:var(--color-accent)]" />
        {s.minor}
      </label>
      {isMinor && (
        <PrivacyCheckbox checked={guardian} onChange={setGuardian} error={errs.guardian}>
          {s.guardian}
        </PrivacyCheckbox>
      )}
      <PrivacyCheckbox checked={consent} onChange={setConsent} error={errs.consent}>
        {s.consent}{' '}
        <a href={CARD_SHOW.footer.privacidadUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2">
          {s.privacyLink}
        </a>
      </PrivacyCheckbox>

      {honeypot && (
        <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: 1, height: 1, overflow: 'hidden' }}>
          <input type="text" name="cs_hp_extra" id="cs_hp_extra" tabIndex={-1} autoComplete="off" data-lpignore="true" data-1p-ignore data-form-type="other" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>
      )}

      {msg && (
        <p role="alert" className="text-sm text-accent">
          {msg}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button type="submit" className={BIG_BTN} disabled={busy}>
          {s.saveVisitor}
        </button>
        {onCancel && (
          <button type="button" className={OUT_BTN} onClick={onCancel}>
            {s.cancel}
          </button>
        )}
      </div>
    </form>
  );
}

export function VisitorSummary({ s, result, onNew, title, newLabel }: { s: MostradorStrings; result: MostradorVisitorResult; onNew: () => void; title?: string; newLabel?: string }) {
  const { lead } = result;
  const dup = result.status === 'already_registered';
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 p-6">
      <h1 className="font-serif text-4xl text-text" role="status">
        {dup ? s.summaryDup : (title ?? s.summaryTitle)}
      </h1>
      <dl className="flex flex-col gap-4 border border-text p-5 text-xl text-text">
        <div><dt className="font-mono text-xs uppercase text-muted">{s.name}</dt><dd>{lead.name}</dd></div>
        <div><dt className="font-mono text-xs uppercase text-muted">{s.email}</dt><dd className="break-all">{lead.email}</dd></div>
        <div><dt className="font-mono text-xs uppercase text-muted">{s.gameInterest}</dt><dd>{lead.gameInterest ? cardShowGameLabel(lead.gameInterest) : '—'}</dd></div>
        <div><dt className="font-mono text-xs uppercase text-muted">{s.summaryMinor}</dt><dd>{lead.isMinor ? s.yes : s.no}</dd></div>
      </dl>
      <button type="button" autoFocus className={BIG_BTN + ' min-h-[72px] text-base'} onClick={onNew}>
        {newLabel ?? s.newRecord}
      </button>
    </main>
  );
}
