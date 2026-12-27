'use client';

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/Input';
import { asApiError } from '@/lib/api-client';
import { centsToPesos, pesosToCents, type CsStage } from '@/lib/api/card-show-events';
import { cn } from '@/lib/cn';

/** Etiqueta mono de la etapa (texto, nunca solo color). Sin columna ni filtro «Estado»: la etapa se calcula. */
export function StageTag({ stage }: { stage: CsStage }) {
  const t = useTranslations('admin.csx.stage');
  const tone = stage === 'on_sale' || stage === 'live' ? 'text-accent' : stage === 'ended' || stage === 'cancelled' ? 'text-muted' : 'text-text';
  return <span className={cn('font-mono text-[11px] uppercase tracking-[0.06em]', tone)}>{t(stage)}</span>;
}

export const H3 = ({ children, first }: { children: React.ReactNode; first?: boolean }) => (
  <h3 className={cn('font-serif text-xl text-text', first ? 'mt-0' : 'mt-8')}>{children}</h3>
);

export const Eyebrow = ({ children }: { children: React.ReactNode }) => <span className="eyebrow">{children}</span>;

/** Cuadrícula de formulario: 1 columna en celular, 2 desde `sm`. */
export const FormGrid = ({ children, cols = 2 }: { children: React.ReactNode; cols?: 2 | 3 }) => (
  <div className={cn('grid grid-cols-1 gap-x-6 gap-y-4', cols === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3')}>{children}</div>
);

/** Campo de texto que se guarda al salir (blur) si cambió. */
export function TextField({
  label, value, onCommit, type = 'text', hint, error, maxLength,
}: {
  label: string; value: string; onCommit: (v: string) => void; type?: string; hint?: string; error?: string; maxLength?: number;
}) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Input
      label={label}
      type={type}
      value={v}
      hint={hint}
      error={error}
      maxLength={maxLength}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => { if (v !== value) onCommit(v); }}
    />
  );
}

/** Campo de pesos: se escribe en pesos, se manda en centavos enteros. Vacío ⇒ `null` si `nullable`. */
export function MoneyField({
  label, cents, onCommit, nullable = false, min = 0, max, hint, errorText, error,
}: {
  label: string; cents: number | null; onCommit: (c: number | null) => void; nullable?: boolean; min?: number; max?: number; hint?: string; errorText?: string;
  /** Error de una regla entre campos (p. ej. Early Bird > precio del día), pintado junto a este campo. */
  error?: string;
}) {
  const [v, setV] = useState(centsToPesos(cents));
  const [err, setErr] = useState<string | undefined>();
  useEffect(() => { setV(centsToPesos(cents)); setErr(undefined); }, [cents]);
  return (
    <Input
      label={label}
      inputMode="decimal"
      value={v}
      hint={hint}
      error={err ?? error}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v.trim() === '' && nullable) { setErr(undefined); if (cents !== null) onCommit(null); return; }
        const c = pesosToCents(v);
        if (c === null || c < min || (max != null && c > max)) { setErr(errorText ?? '—'); return; }
        setErr(undefined);
        if (c !== cents) onCommit(c);
      }}
    />
  );
}

/** Campo entero (cupo, número de mesas…): vacío ⇒ `null` si `nullable`. */
export function IntField({
  label, value, onCommit, nullable = false, min = 1, max, hint, error,
}: {
  label: string; value: number | null; onCommit: (n: number | null) => void; nullable?: boolean; min?: number; max?: number; hint?: string; error?: string;
}) {
  const [v, setV] = useState(value == null ? '' : String(value));
  const [err, setErr] = useState<string | undefined>();
  useEffect(() => { setV(value == null ? '' : String(value)); setErr(undefined); }, [value]);
  return (
    <Input
      label={label}
      inputMode="numeric"
      value={v}
      hint={hint}
      error={error ?? err}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v.trim() === '' && nullable) { if (value !== null) onCommit(null); return; }
        const n = Number(v);
        if (!/^\d+$/.test(v.trim()) || n < min || (max != null && n > max)) { setErr('—'); return; }
        setErr(undefined);
        if (n !== value) onCommit(n);
      }}
    />
  );
}

export function CheckField({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-[44px] items-center gap-3 text-sm text-text">
      <input id={id} type="checkbox" className="h-5 w-5 accent-[var(--color-accent,#b31217)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export const Th = ({ children, right }: { children?: React.ReactNode; right?: boolean }) => (
  <th className={cn('py-2 pr-3 font-mono text-[11px] font-normal uppercase tracking-[0.06em] text-muted', right && 'text-right')}>{children}</th>
);
export const Td = ({ children, right, className }: { children?: React.ReactNode; right?: boolean; className?: string }) => (
  <td className={cn('py-3 pr-3 align-top', right && 'text-right tabular', className)}>{children}</td>
);

/** Zona horaria del evento (México no tiene horario de verano desde 2022: UTC−6 fijo). */
const TZ = 'America/Mexico_City';
export function isoToLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return p.replace(' ', 'T');
}
export function localInputToIso(v: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v) ? `${v}:00-06:00` : null;
}
/** `YYYY-MM-DD` (o ISO) como fecha corta sin saltos de zona. */
export function shortDate(iso: string | null | undefined, locale: 'es' | 'en'): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00-06:00` : iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-MX', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

/* ───────── guardado automático del editor ───────── */
export type SaveState = 'idle' | 'saving' | 'saved' | 'error' | 'conflict';
interface SaveCtx {
  state: SaveState;
  message: string | null;
  /** Código del último rechazo, para pintar el aviso junto a lo que se intentó. */
  errorCode: string | null;
  /** Ejecuta una escritura en serie (una a la vez: la versión del evento va de la mano) y refleja «Guardado». */
  track: <T>(fn: () => Promise<T>, explain?: (e: unknown) => string | null) => Promise<T | undefined>;
  resetKey: number;
}
const Ctx = createContext<SaveCtx | null>(null);
export const useSaver = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useSaver fuera de SaveProvider');
  return c;
};

export function SaveProvider({ children, onFail }: { children: React.ReactNode; onFail?: () => void }) {
  const t = useTranslations('admin.csx.ed');
  const [state, setState] = useState<SaveState>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef(0);

  const describe = useCallback((e: unknown): { text: string; conflict: boolean } => {
    const err = asApiError(e);
    const d = (err?.details ?? {}) as Record<string, unknown>;
    switch (err?.code) {
      case 'CONFLICT': return { text: t('conflict'), conflict: true };
      case 'CS_EVENT_LEGACY': return { text: t('legacy'), conflict: false };
      case 'CS_EVENT_OVERLAP': return { text: t('overlap'), conflict: false };
      case 'CS_DAY_IN_USE': return { text: t('dayInUse'), conflict: false };
      case 'CS_EVENT_INCOMPLETE': {
        const miss = Array.isArray(d.missing) ? (d.missing as string[]) : [];
        const names = miss.map((k) => (t.has(`missingKey.${k}`) ? t(`missingKey.${k}`) : k)).join(', ');
        return { text: t('incomplete', { missing: names }), conflict: false };
      }
      case 'CS_TABLE_IN_USE': return { text: t('tableInUse', { numbers: Array.isArray(d.numbers) ? (d.numbers as number[]).join(', ') : '' }), conflict: false };
      case 'CS_CAPACITY_BELOW_SOLD': return { text: t('capBelow', { sold: Number(d.sold ?? 0) }), conflict: false };
      case 'CS_EARLY_ABOVE_DAY': return { text: t('earlyAboveDay'), conflict: false };
      case 'CS_EVENT_HAS_PASSES': return { text: t('hasPasses'), conflict: false };
      case 'CS_EVENT_HAS_SALES': return { text: t('hasSales'), conflict: false };
      case 'CS_ITEM_HAS_TICKETS': return { text: t('tDeactivated'), conflict: false };
      default: return { text: t('saveError'), conflict: false };
    }
  }, [t]);

  /** `explain` = texto propio de quien escribe para un rechazo concreto; `null` ⇒ el de siempre. */
  const track = useCallback(<T,>(fn: () => Promise<T>, explain?: (e: unknown) => string | null): Promise<T | undefined> => {
    pending.current += 1;
    setState('saving');
    setMessage(null);
    setErrorCode(null);
    const run = chain.current.then(fn).then(
      (r) => { pending.current -= 1; if (pending.current === 0) setState('saved'); return r as T; },
      (e) => {
        pending.current -= 1;
        const d = describe(e);
        setState(d.conflict ? 'conflict' : 'error');
        setMessage(explain?.(e) ?? d.text);
        setErrorCode(asApiError(e)?.code ?? null);
        setResetKey((k) => k + 1);
        onFail?.();
        return undefined;
      },
    );
    chain.current = run;
    return run;
  }, [describe, onFail]);

  return <Ctx.Provider value={{ state, message, errorCode, track, resetKey }}>{children}</Ctx.Provider>;
}

export function SavedIndicator() {
  const t = useTranslations('admin.csx.ed');
  const { state } = useSaver();
  const text = state === 'saving' ? t('saving') : state === 'saved' ? t('saved') : '';
  return (
    <span role="status" aria-live="polite" className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">
      {text}
    </span>
  );
}

export function SaveError() {
  const { state, message, errorCode } = useSaver();
  // «Con ventas vivas» se pinta junto a la fecha de anuncio o a los días (no dos veces).
  if (!message || errorCode === 'CS_EVENT_HAS_SALES' || (state !== 'error' && state !== 'conflict')) return null;
  return (
    <p role="alert" className="border-l-2 border-accent pl-3 text-sm text-text">
      {message}
    </p>
  );
}

/** Barra de pestañas (mismo tratamiento que el resto del panel). */
export function TabBar<K extends string>({ label, items, active, onSelect }: { label: string; items: readonly (readonly [K, string])[]; active: K; onSelect: (k: K) => void }) {
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-2">
      {items.map(([key, text]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={active === key}
          onClick={() => onSelect(key)}
          className={
            active === key
              ? 'min-h-[44px] border border-text bg-text px-4 font-mono text-[11px] uppercase tracking-[0.06em] text-primary-fg'
              : 'min-h-[44px] border border-border-strong px-4 font-mono text-[11px] uppercase tracking-[0.06em] text-text hover:border-text'
          }
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
