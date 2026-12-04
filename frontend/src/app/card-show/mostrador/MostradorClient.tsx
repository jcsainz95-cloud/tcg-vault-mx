'use client';

import { useEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { CARD_SHOW, CARD_SHOW_GAMES, cardShowGameDays, cardShowGameLabel, type CardShowGame } from '@/content/card-show';
import {
  MostradorApiError,
  arriveMostrador,
  createMostradorSignup,
  searchMostrador,
  type MostradorDay,
  type MostradorItem,
} from '@/lib/card-show-mostrador-api';
import { MOSTRADOR_STRINGS, type MostradorLang, type MostradorStrings } from '@/lib/card-show-mostrador-i18n';
import { PrivacyCheckbox, isEmail, isPlayerId } from '../_components/form-shared';

const BIG_BTN =
  'min-h-[56px] border border-text bg-text px-6 font-mono text-sm uppercase tracking-[0.06em] text-primary-fg disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
const OUT_BTN =
  'min-h-[56px] border border-border-strong px-6 font-mono text-sm uppercase tracking-[0.06em] text-text hover:border-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

/** Día CDMX actual ⇒ sábado/domingo (por defecto sábado). */
function defaultDay(now = new Date()): MostradorDay {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(now);
  return ymd >= '2026-12-06' ? 'sun' : 'sat';
}

function statusLabel(s: MostradorStrings, st: MostradorItem['status']): string {
  return { pending: s.statusPending, confirmed: s.statusConfirmed, waitlist: s.statusWaitlist, checked_in: s.statusCheckedIn }[st];
}

export function MostradorClient({ token }: { token: string }) {
  const [lang, setLang] = useState<MostradorLang>('es');
  const s = MOSTRADOR_STRINGS[lang];
  const [day, setDay] = useState<MostradorDay>(() => defaultDay());
  const [q, setQ] = useState('');
  const [items, setItems] = useState<MostradorItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [expired, setExpired] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ id: string; msg: string } | null>(null);
  const [validated, setValidated] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (navigator.language?.toLowerCase().startsWith('en')) setLang('en');
  }, []);

  function errText(e: unknown): string {
    if (e instanceof MostradorApiError) {
      if (e.status === 429) return s.rate;
      if (e.code === 'CUPO_LLENO') return s.full;
      if (e.code === 'SIGNUP_CANCELLED') return s.cancelled;
    }
    return s.generic;
  }

  function handleError(e: unknown): string {
    if (e instanceof MostradorApiError && e.status === 401) {
      setExpired(true);
      setItems(null);
    }
    return errText(e);
  }

  // Valida el enlace al cargar (q vacío ⇒ 200 {items:[]} o 401 si el token no sirve).
  useEffect(() => {
    let alive = true;
    searchMostrador(token, 'sat', '')
      .catch((e) => {
        if (alive && e instanceof MostradorApiError && e.status === 401) setExpired(true);
      })
      .finally(() => {
        if (alive) setValidated(true);
      });
    return () => {
      alive = false;
    };
  }, [token]);

  // Búsqueda con retardo; descarta respuestas viejas.
  useEffect(() => {
    const term = q.trim();
    setNotice(null);
    setRowError(null);
    if (term.length < 3 || expired) {
      setItems(null);
      return;
    }
    const mine = ++seq.current;
    const h = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await searchMostrador(token, day, term);
        if (mine === seq.current) setItems(r.items);
      } catch (e) {
        if (mine === seq.current) setNotice(handleError(e));
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, day, token, expired]);

  /** Devuelve null si llegó (200); si no, el texto del error (también se muestra junto a la fila). */
  async function arrive(id: string): Promise<string | null> {
    setPendingId(id);
    setNotice(null);
    setRowError(null);
    try {
      await arriveMostrador(token, id);
      setItems((cur) => cur?.map((i) => (i.id === id ? { ...i, status: 'checked_in' } : i)) ?? cur);
      return null;
    } catch (e) {
      if (e instanceof MostradorApiError && e.status === 409 && e.code === 'DUPLICATE' && e.existing) {
        setRowError({ id, msg: s.duplicateArrive });
        return s.duplicateArrive;
      }
      const msg = handleError(e);
      setRowError({ id, msg });
      return msg;
    } finally {
      setPendingId(null);
    }
  }

  if (!validated && !expired) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center p-6" aria-busy="true">
        <p className="text-sm text-muted">{s.searching}</p>
      </main>
    );
  }

  if (expired) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-3 p-6" role="alert">
        <h1 className="font-serif text-3xl text-text">{s.expiredTitle}</h1>
        <p className="text-base text-muted">
          {s.expiredBody}
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-5 p-4 pb-16">
      <header className="flex items-center justify-between gap-3">
        <h1 className="font-serif text-2xl text-text">{s.title}</h1>
        <button type="button" className="min-h-[44px] min-w-[44px] font-mono text-xs uppercase text-muted underline" onClick={() => setLang(lang === 'es' ? 'en' : 'es')} aria-label="Language">
          {lang === 'es' ? 'EN' : 'ES'}
        </button>
      </header>

      <div role="group" aria-label={s.day} className="grid grid-cols-2 gap-2">
        {(['sat', 'sun'] as const).map((d) => (
          <button
            key={d}
            type="button"
            aria-pressed={day === d}
            onClick={() => setDay(d)}
            className={day === d ? BIG_BTN : OUT_BTN}
          >
            {s[d]}
          </button>
        ))}
      </div>

      <Input
        label={s.searchLabel}
        hint={s.searchHint}
        value={q}
        autoComplete="off"
        autoCapitalize="none"
        onChange={(e) => {
          setSavedNotice(false);
          setQ(e.target.value);
        }}
      />

      <div aria-live="polite" className="flex flex-col gap-3">
        {savedNotice && (
          <p role="status" className="text-sm text-text">
            {s.saved}
          </p>
        )}
        {notice && (
          <p role="alert" className="text-sm text-accent">
            {notice}
          </p>
        )}
        {loading && <p className="text-sm text-muted">{s.searching}</p>}
        {items && items.length === 0 && !loading && <p className="text-sm text-muted">{s.noResults}</p>}
        {items?.map((it) => (
          <ResultRow key={it.id} s={s} item={it} busy={pendingId === it.id} error={rowError?.id === it.id ? rowError.msg : null} onArrive={() => arrive(it.id)} />
        ))}
      </div>

      {!showNew ? (
        <button type="button" className={OUT_BTN} onClick={() => {
            setNotice(null);
            setSavedNotice(false);
            setRowError(null);
            setShowNew(true);
          }}>
          {s.newPlayer}
        </button>
      ) : (
        <NewPlayerForm
          s={s}
          token={token}
          day={day}
          onCancel={() => setShowNew(false)}
          onError={handleError}
          onArrive={arrive}
          onDone={() => {
            setShowNew(false);
            setNotice(null);
            setItems(null);
            setQ('');
            setSavedNotice(true);
          }}
        />
      )}
    </main>
  );
}

function ResultRow({
  s,
  item,
  busy,
  error,
  onArrive,
}: {
  s: MostradorStrings;
  item: MostradorItem;
  busy: boolean;
  error?: string | null;
  onArrive: () => void;
}) {
  const done = item.status === 'checked_in';
  return (
    <div className="flex flex-col gap-3 border border-border-strong p-4" data-testid="mostrador-row">
      <div>
        <p className="text-lg font-medium text-text">
          {item.playerName}
          {item.isMinor && <span className="ml-2 font-mono text-xs text-muted">({s.minorShown})</span>}
        </p>
        <p className="font-mono text-xs uppercase text-muted">
          {cardShowGameLabel(item.game)} · {item.day === 'sat' ? s.sat : s.sun} · {statusLabel(s, item.status)}
          {item.playerIdLast4 ? ` · …${item.playerIdLast4}` : ''}
        </p>
      </div>
      <button type="button" className={BIG_BTN} disabled={done || busy} onClick={onArrive}>
        {done ? s.arrivedDone : s.arrived}
      </button>
      {error && (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      )}
    </div>
  );
}

function NewPlayerForm({
  s,
  token,
  day,
  onCancel,
  onError,
  onDone,
  onArrive,
}: {
  s: MostradorStrings;
  token: string;
  day: MostradorDay;
  onCancel: () => void;
  onError: (e: unknown) => string;
  onDone: () => void;
  onArrive: (id: string) => Promise<string | null>;
}) {
  const [game, setGame] = useState<CardShowGame | ''>('');
  const [playerName, setPlayerName] = useState('');
  const [playerId, setPlayerId] = useState('');
  const [email, setEmail] = useState('');
  const [isMinor, setIsMinor] = useState(false);
  const [guardian, setGuardian] = useState(false);
  const [consent, setConsent] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [dup, setDup] = useState<MostradorItem | null>(null);
  const [dupError, setDupError] = useState<string | null>(null);
  const isPokemon = game === 'pokemon';
  const gameAllowsDay = game === '' || cardShowGameDays(game).includes(day);

  function validate(): boolean {
    const e: Record<string, string> = {};
    if (game === '') e.game = s.needGame;
    if (playerName.trim() === '') e.playerName = s.needPlayerName;
    if (isPokemon && !isPlayerId(playerId)) e.playerId = s.needPlayerId;
    if (!isEmail(email)) e.email = s.needEmail;
    if (isMinor && !guardian) e.guardian = s.needGuardian;
    if (!consent) e.consent = s.needConsent;
    setErrs(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setMsg(null);
    setDup(null);
    setDupError(null);
    if (!validate()) return;
    setBusy(true);
    try {
      await createMostradorSignup(token, {
        game: game as CardShowGame,
        day,
        playerName: playerName.trim(),
        playerId: isPokemon ? playerId.trim() : undefined,
        email: email.trim(),
        isMinor,
        guardianConsent: isMinor ? guardian : undefined,
        consent: true,
      });
      onDone();
    } catch (e) {
      if (e instanceof MostradorApiError && e.status === 409 && e.code === 'DUPLICATE' && e.existing) setDup(e.existing);
      else setMsg(onError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5 border border-text p-4">
      <h2 className="font-serif text-xl text-text">
        {s.newPlayer} · {day === 'sat' ? s.sat : s.sun}
      </h2>
      <Select
        label={s.game}
        placeholder={s.pickGame}
        value={game}
        onChange={(e) => setGame(e.target.value as CardShowGame | '')}
        options={CARD_SHOW_GAMES.map((g) => ({ value: g.id, label: g.label }))}
        error={errs.game}
      />
      {!gameAllowsDay && <p className="text-sm text-accent">{s.wrongDay}</p>}
      <Input label={s.playerName} autoComplete="off" value={playerName} onChange={(e) => setPlayerName(e.target.value)} error={errs.playerName} />
      {isPokemon && (
        <Input
          label={s.playerId}
          inputMode="numeric"
          autoComplete="off"
          hint={s.playerIdHint}
          value={playerId}
          onChange={(e) => setPlayerId(e.target.value.replace(/\D/g, ''))}
          error={errs.playerId}
        />
      )}
      <Input label={s.email} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} error={errs.email} />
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

      {msg && (
        <p role="alert" className="text-sm text-accent">
          {msg}
        </p>
      )}
      {dup && (
        <div role="alert" className="flex flex-col gap-3 border border-accent p-3">
          <p className="text-sm text-text">{s.duplicate}</p>
          <ResultRow
            s={s}
            item={dup}
            busy={busy}
            error={dupError}
            onArrive={async () => {
              setBusy(true);
              setDupError(null);
              const err = await onArrive(dup.id);
              setBusy(false);
              if (err === null) setDup({ ...dup, status: 'checked_in' });
              else setDupError(err);
            }}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button type="submit" className={BIG_BTN} disabled={busy || !gameAllowsDay}>
          {s.save}
        </button>
        <button type="button" className={OUT_BTN} onClick={onCancel}>
          {s.cancel}
        </button>
      </div>
    </form>
  );
}
