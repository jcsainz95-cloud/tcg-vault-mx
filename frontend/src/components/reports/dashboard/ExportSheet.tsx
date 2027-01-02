'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import type { AppLocale } from '@/i18n/routing';
import { exportDashboardXlsx } from '@/lib/api/reports-dashboard';
import { ApiClientError } from '@/lib/api-client';
import { BodyPortal } from '@/components/ui/BodyPortal';
import { useRole } from '@/lib/role';
import { isRealYmd } from '@/lib/reports/period';
import { addMonths, groupAllowed, monthOf, monthsRange, monthsTouched, yearReady, type Range } from '@/lib/reports/dashboard/state';
import type { DashCompare, DashGroupBy, ExportQuery, ExportReport } from '@/types/reports-dashboard';
import { monthShort } from '@/lib/reports/dashboard/format';
import { rangeLabel } from './TimeStrip';
import type { Dash } from './useDash';
import type { DashReport, FilterKind } from './Frame';

const PERIODS = ['screen', 'month', 'lastMonth', 'm3', 'm6', 'm12', 'year', 'custom'] as const;
type PeriodKey = (typeof PERIODS)[number];

/** Periodo propio del archivo (⛔ no cambia la pantalla ni su URL). */
function exportRange(key: PeriodKey, dash: Dash, custom: Range): Range {
  const { today, range, firstMonth } = dash;
  const cur = monthOf(today);
  const first = firstMonth ?? cur;
  const back = (n: number) => {
    const m = addMonths(cur, 1 - n);
    return monthsRange(m < first ? first : m, cur, today);
  };
  switch (key) {
    case 'screen':
      return range;
    case 'month':
      return monthsRange(cur, cur, today);
    case 'lastMonth': {
      const m = addMonths(cur, -1);
      return monthsRange(m, m, today);
    }
    case 'm3':
      return back(3);
    case 'm6':
      return back(6);
    case 'm12':
      return back(12);
    case 'year': {
      const jan = `${today.substring(0, 4)}-01`;
      return monthsRange(jan < first ? first : jan, cur, today);
    }
    case 'custom':
      return custom;
  }
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari necesita la URL viva un momento después del clic.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function ExportSheet({ dash, report, filters, onClose }: { dash: Dash; report: DashReport; filters: FilterKind[]; onClose: () => void }) {
  const t = useTranslations('admin.dash.export');
  const ts = useTranslations('admin.dash.strip');
  const tn = useTranslations('admin.dash.nav');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const { state, today } = dash;
  const [what, setWhat] = useState<ExportReport>(report);
  const [periodKey, setPeriodKey] = useState<PeriodKey>('screen');
  const [custom, setCustom] = useState<Range>(dash.range);
  const [group, setGroup] = useState<DashGroupBy | null>(state.groupBy);
  const [compare, setCompare] = useState<DashCompare>(state.compare);
  const [noFilters, setNoFilters] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // 429 EXPORT_IN_PROGRESS: el servidor arma un libro a la vez; segundos que pide esperar antes de reintentar.
  const [wait, setWait] = useState<number | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [done, setDone] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const back = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => {
      alive.current = false;
      back?.focus?.();
    };
  }, []);

  const range = exportRange(periodKey, dash, custom);
  const valid = isRealYmd(range.from, today) && isRealYmd(range.to, today) && range.from <= range.to && range.to <= today;
  // Topes del archivo (§7): día ≤ 366 días, semana ≤ 742, mes ≤ 120.
  const days = valid ? Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86_400_000) + 1 : 0;
  const allowed = (g: DashGroupBy) => (g === 'day' ? days <= 366 : g === 'week' ? days <= 742 : groupAllowed('month', range));
  const wanted = group ?? (valid && monthsTouched(range.from, range.to) === 1 ? 'day' : 'month');
  const groupBy = allowed(wanted) ? wanted : 'month';

  const withYear = valid && yearReady(range, dash.firstMonth);
  const compared: DashCompare = withYear ? compare : 'prev';
  const yearStarts = addMonths(dash.firstMonth ?? monthOf(range.to), 12);

  useEffect(() => {
    if (!wait) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const hasMarketing = what === 'marketing' || what === 'all';
  const usesLine = filters.includes('line') && !!state.line;
  const usesSet = filters.includes('set') && !!state.setId;
  const hasFilters = usesLine || usesSet;

  const change = (fn: () => void) => {
    fn();
    setFile(null);
    setDone(false);
    setFailed(false);
    setWait(null);
  };

  async function share(f: File) {
    try {
      await navigator.share({ files: [f] });
      setDone(true);
    } catch (e) {
      // Cancelar no es un fallo; si el navegador perdió el gesto, queda el botón para un segundo toque.
      if ((e as Error)?.name !== 'AbortError') setFile(f);
    }
  }

  async function run() {
    setBusy(true);
    setFailed(false);
    setWait(null);
    setDone(false);
    const q: ExportQuery = { report: what, from: range.from, to: range.to, groupBy, compare: compared, locale };
    if (!noFilters && usesLine) q.line = state.line!;
    if (!noFilters && usesSet) q.setId = state.setId!;
    try {
      const { blob, filename } = await exportDashboardXlsx(q);
      if (!alive.current) return;
      const name = filename ?? `tcghunt-${what}-${range.from}_${range.to}.xlsx`;
      const f = typeof File === 'function' ? new File([blob], name, { type: XLSX }) : null;
      if (f && typeof navigator.canShare === 'function' && navigator.canShare({ files: [f] })) {
        setFile(f);
        await share(f);
      } else {
        download(blob, name);
        setDone(true);
      }
    } catch (e) {
      if (!alive.current) return;
      if (e instanceof ApiClientError && e.status === 429 && e.code === 'EXPORT_IN_PROGRESS') {
        const s = Number(e.details?.retryAfterSeconds);
        setWait(Number.isFinite(s) && s > 0 ? Math.ceil(s) : 10);
      } else setFailed(true);
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  const join = (a: string, b: string) => ts('to', { from: a, to: b });
  const canAll = isSuperAdmin;

  return (
    <BodyPortal>
      <div className="dash-sheet-back" onClick={onClose}>
        <div
          ref={dialog}
          className="dash-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dash-export-title"
          tabIndex={-1}
          data-testid="export-sheet"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key !== 'Tab') return;
            const items = Array.from(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), select, input') ?? []);
            if (!items.length) return;
            const edge = e.shiftKey ? items[0] : items[items.length - 1];
            if (document.activeElement === edge || document.activeElement === dialog.current) {
              e.preventDefault();
              (e.shiftKey ? items[items.length - 1] : items[0]).focus();
            }
          }}
        >
          <div className="dash-sheet-head">
            <h2 id="dash-export-title">{t('title')}</h2>
            <button type="button" aria-label={t('close')} onClick={onClose}>
              <X size={20} aria-hidden />
            </button>
          </div>
          <fieldset>
            <legend>{t('what')}</legend>
            <label className="dash-radio">
              <input type="radio" name="what" checked={what === report} onChange={() => change(() => setWhat(report))} />
              {t('this', { report: tn(report) })}
            </label>
            {canAll && (
              <label className="dash-radio">
                <input type="radio" name="what" checked={what === 'all'} onChange={() => change(() => setWhat('all'))} />
                {t('all')}
              </label>
            )}
          </fieldset>
          <label>
            {t('period')}
            <select data-testid="export-period" value={periodKey} onChange={(e) => change(() => setPeriodKey(e.target.value as PeriodKey))}>
              {PERIODS.map((p) => (
                <option key={p} value={p}>
                  {t(`periods.${p}`)}
                </option>
              ))}
            </select>
          </label>
          {periodKey === 'custom' && (
            <div className="dash-sheet-dates">
              <label>
                {t('from')}
                <input type="date" value={custom.from} max={today} onChange={(e) => change(() => setCustom((c) => ({ ...c, from: e.target.value })))} />
              </label>
              <label>
                {t('to')}
                <input type="date" value={custom.to} max={today} onChange={(e) => change(() => setCustom((c) => ({ ...c, to: e.target.value })))} />
              </label>
            </div>
          )}
          <p className="dash-sheet-range" data-testid="export-range">
            {valid ? rangeLabel(range, today, locale, join) : t('badRange')}
          </p>
          <label>
            {t('detail')}
            <select data-testid="export-group" value={groupBy} onChange={(e) => change(() => setGroup(e.target.value as DashGroupBy))}>
              {(['day', 'week', 'month'] as const).map((g) => (
                <option key={g} value={g} disabled={valid && !allowed(g)}>
                  {t(`group.${g}`)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('compare')}
            <select data-testid="export-compare" value={compared} onChange={(e) => change(() => setCompare(e.target.value as DashCompare))}>
              <option value="prev">{t('comparePrev')}</option>
              <option value="year" disabled={!withYear}>
                {withYear || !valid ? t('compareYear') : t('yearOption', { month: `${monthShort(yearStarts, locale)} ${yearStarts.substring(0, 4)}` })}
              </option>
            </select>
          </label>
          {hasFilters && (
            <label className="dash-radio">
              <input type="checkbox" checked={noFilters} onChange={(e) => change(() => setNoFilters(e.target.checked))} />
              {t('noFilters')}
            </label>
          )}
          {hasMarketing && <p className="dash-sheet-note">{t('marketingNote')}</p>}
          {failed && (
            <p role="alert" className="dash-sheet-error">
              {t('failed')}
            </p>
          )}
          {wait !== null && (
            <p role="alert" className="dash-sheet-error">
              {t('inProgress')}
            </p>
          )}
          {done && (
            <p role="status" className="dash-sheet-note">
              {t('done')}
            </p>
          )}
          {file && !done ? (
            <button type="button" className="dash-primary" onClick={() => share(file)}>
              {t('share')}
            </button>
          ) : (
            <button type="button" className="dash-primary" data-testid="export-run" disabled={busy || !valid || !!wait} aria-busy={busy} onClick={run}>
              {busy ? t('generating') : wait ? t('retryIn', { seconds: wait }) : failed || wait === 0 ? t('retry') : t('download')}
            </button>
          )}
        </div>
      </div>
    </BodyPortal>
  );
}
