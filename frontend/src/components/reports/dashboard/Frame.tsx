'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Download, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import { getSets } from '@/lib/api';
import { PeriodNoticeBanner } from '@/components/domain/PeriodSelector';
import { useRole } from '@/lib/role';
import { monthShort } from '@/lib/reports/dashboard/format';
import { addMonths, DASH_LINES, DASH_ORIGINS, monthOf, yearReady } from '@/lib/reports/dashboard/state';
import type { DashBasis, DashCompare, DashLine, DashOrigin } from '@/types/reports-dashboard';
import type { ExportKey } from '@/lib/api/reports-dashboard';
import { TimeStrip } from './TimeStrip';
import { ExportSheet } from './ExportSheet';
import type { Dash } from './useDash';

export type DashReport = Exclude<ExportKey, 'all'>;
export type FilterKind = 'line' | 'set' | 'origin';

const NAV: { report: DashReport; href: string; operator: boolean }[] = [
  { report: 'summary', href: '/admin/reportes', operator: true },
  { report: 'finance', href: '/admin/m7', operator: false },
  { report: 'sales', href: '/admin/m9', operator: false },
  { report: 'purchases', href: '/admin/reportes/compras', operator: false },
  { report: 'inventory', href: '/admin/reportes/inventario', operator: true },
  { report: 'operations', href: '/admin/reportes/operacion', operator: true },
  { report: 'marketing', href: '/admin/marketing', operator: false },
];

/** Los siete reportes, a un toque; conservan el periodo. */
function ReportNav({ current, search }: { current: DashReport; search: string }) {
  const t = useTranslations('admin.dash');
  const { isSuperAdmin } = useRole();
  const q = new URLSearchParams(search);
  q.delete('metric');
  q.delete('origin');
  const keep = q.toString() ? `?${q.toString()}` : '';
  // La pestaña vigente se deja a la vista moviendo SOLO la barra (⛔ `scrollIntoView`: movería la página).
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bar.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && bar.current) bar.current.scrollLeft = el.offsetLeft - 16;
  }, [current]);
  return (
    <nav ref={bar} className="dash-nav" aria-label={t('nav.label')}>
      {NAV.filter((n) => isSuperAdmin || n.operator).map((n) => (
        <Link key={n.report} href={`${n.href}${keep}`} aria-current={n.report === current ? 'page' : undefined}>
          {t(`nav.${n.report}`)}
        </Link>
      ))}
    </nav>
  );
}

export function useLineName() {
  const t = useTranslations('admin.dash.line');
  return (key: string) => (t.has(key) ? t(key) : key);
}

function Filters({ dash, kinds, setName }: { dash: Dash; kinds: FilterKind[]; setName: string | null }) {
  const t = useTranslations('admin.dash.filters');
  const to = useTranslations('admin.dash.origin');
  const locale = useLocale() as AppLocale;
  const line = useLineName();
  const { state, update, range, firstMonth } = dash;
  const sets = useQuery({ queryKey: ['dash-sets'], queryFn: getSets, staleTime: 5 * 60_000, enabled: kinds.includes('set'), retry: false });
  // «Año pasado» solo se puede cuando ya hay algo un año atrás.
  const withYear = yearReady(range, firstMonth);
  const yearStarts = addMonths(firstMonth ?? monthOf(range.to), 12);
  const monthShortYear = `${monthShort(yearStarts, locale)} ${yearStarts.substring(0, 4)}`;
  const options = (sets.data ?? []).map((s) => ({ id: s.id, name: s.name })).sort((a, b) => a.name.localeCompare(b.name));
  if (state.setId && !options.some((o) => o.id === state.setId)) options.unshift({ id: state.setId, name: setName ?? t('thisSet') });
  const chips: { id: string; label: string; clear: () => void }[] = [];
  if (kinds.includes('line') && state.line) chips.push({ id: 'line', label: line(state.line), clear: () => update({ line: null }) });
  if (kinds.includes('set') && state.setId) chips.push({ id: 'set', label: setName ?? options.find((o) => o.id === state.setId)?.name ?? t('thisSet'), clear: () => update({ setId: null }) });
  if (kinds.includes('origin') && state.origin) chips.push({ id: 'origin', label: to(state.origin), clear: () => update({ origin: null }) });

  return (
    <div className="dash-filters" data-testid="filters">
      <label>
        {t('compare')}
        <select value={state.compare} className={state.compare === 'year' ? 'dash-active' : undefined} onChange={(e) => update({ compare: e.target.value as DashCompare })}>
          <option value="prev">{t('prev')}</option>
          <option value="year" disabled={!withYear}>
            {withYear ? t('year') : t('yearOption', { month: monthShortYear })}
          </option>
        </select>
      </label>
      {kinds.includes('line') && (
        <label>
          {t('line')}
          <select value={state.line ?? ''} className={state.line ? 'dash-active' : undefined} onChange={(e) => update({ line: (e.target.value || null) as DashLine | null })}>
            <option value="">{t('allLines')}</option>
            {DASH_LINES.map((l) => (
              <option key={l} value={l}>
                {line(l)}
              </option>
            ))}
          </select>
        </label>
      )}
      {kinds.includes('set') && (
        <label>
          {t('set')}
          <select value={state.setId ?? ''} className={state.setId ? 'dash-active' : undefined} onChange={(e) => update({ setId: e.target.value || null })}>
            <option value="">{t('allSets')}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {kinds.includes('origin') && (
        <label className="dash-wide">
          {t('origin')}
          <select value={state.origin ?? ''} className={state.origin ? 'dash-active' : undefined} onChange={(e) => update({ origin: (e.target.value || null) as DashOrigin | null })}>
            <option value="">{t('allOrigins')}</option>
            {DASH_ORIGINS.map((o) => (
              <option key={o} value={o}>
                {to(o)}
              </option>
            ))}
          </select>
        </label>
      )}
      {chips.length > 0 && (
        <div className="dash-chips" data-testid="chips">
          {chips.map((c) => (
            <button key={c.id} type="button" onClick={c.clear} aria-label={t('remove', { name: c.label })}>
              {c.label}
              <X size={14} aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** El marco de los 7 reportes: pestañas, tira de meses fija, filtros, «Exportar» y la rejilla. */
export function DashFrame({
  dash,
  report,
  title,
  filters = [],
  compare,
  setName = null,
  showExport = true,
  tabs,
  children,
}: {
  dash: Dash;
  report: DashReport;
  /** Sin título cuando la pantalla ya tiene su `h1` (Marketing). */
  title?: string;
  filters?: FilterKind[];
  compare?: { from: string; to: string; basis: DashBasis } | null;
  setName?: string | null;
  showExport?: boolean;
  /** Pestañas propias de la pantalla (Marketing): entre la tira y los filtros (`_TABLERO` §5). */
  tabs?: React.ReactNode;
  children: React.ReactNode;
}) {
  const t = useTranslations('admin.dash');
  const { isSuperAdmin } = useRole();
  const [exporting, setExporting] = useState(false);
  const canExport = showExport && (isSuperAdmin || report === 'inventory' || report === 'operations');
  return (
    <div className="dash" data-testid={`dash-${report}`}>
      <ReportNav current={report} search={dash.search} />
      <TimeStrip
        months={dash.months}
        range={dash.range}
        today={dash.today}
        all={dash.state.mode === 'all'}
        compare={compare}
        onRange={dash.setRange}
        onAll={() => dash.update({ mode: 'all', from: null, to: null, groupBy: null })}
      />
      <div className="dash-body">
        <PeriodNoticeBanner notice={dash.notice} />
        <div className="dash-title-row">
          {title ? <h1>{title}</h1> : <span />}
          {canExport && (
            <button type="button" className="dash-export" data-testid="export-button" onClick={() => setExporting(true)}>
              <Download size={16} aria-hidden />
              {t('export.button')}
            </button>
          )}
        </div>
        {tabs}
        <Filters dash={dash} kinds={filters} setName={setName} />
        {children}
      </div>
      {exporting && <ExportSheet dash={dash} report={report} filters={filters} onClose={() => setExporting(false)} />}
    </div>
  );
}
