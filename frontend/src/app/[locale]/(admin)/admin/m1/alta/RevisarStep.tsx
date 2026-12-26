'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { getLocations } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { cn } from '@/lib/cn';
import { CostBox, Money, RemoveButton, Stepper, Thumb, VersionControls, type LineActions } from './LineControls';
import { LineExtras } from './LineExtras';
import { ConfirmClear } from './ConfirmClear';
import { useErrorText } from './use-error-text';
import { useVersionLabels } from './use-labels';
import { totals, versionChoices, hasPatterns, type Acquisition, type LineView, type LotNotice, type UploadJob } from './lot';

const GRID =
  '[@container_(min-width:860px)]:grid [@container_(min-width:860px)]:grid-cols-[3rem_minmax(7rem,1fr)_minmax(12rem,1.4fr)_8rem_8rem_6rem_4rem_2.75rem] [@container_(min-width:860px)]:items-start [@container_(min-width:860px)]:gap-2';
const LABEL = 'font-mono text-[11px] uppercase tracking-[0.06em] text-muted [@container_(min-width:860px)]:hidden';
const SELECT = 'min-h-11 border-b border-border-strong bg-transparent text-sm text-text focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-50';
const LINK = 'min-h-11 text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-40';

export interface RevisarStepProps {
  views: LineView[];
  superAdmin: boolean;
  acq: Acquisition;
  onAcq: (a: Acquisition) => void;
  pct: string;
  pctValid: boolean;
  onPct: (v: string) => void;
  locationId: string;
  onLocation: (id: string) => void;
  job: UploadJob | null;
  uploading: boolean;
  retrying: boolean;
  notice: LotNotice;
  canSubmit: boolean;
  submitPieces: number;
  actions: LineActions;
  onAddMore: () => void;
  onSubmit: () => void;
  onClear: () => void;
  onVersionsChanged: (cardId: string) => void;
}

export function RevisarStep(props: RevisarStepProps) {
  const { views, superAdmin, acq, actions, uploading } = props;
  const t = useTranslations('admin.lot');
  const tm = useTranslations('admin.m1');
  const contribution = acq === 'aportacion_en_especie';
  const [confirming, setConfirming] = useState(false);
  const locations = useQuery({ queryKey: ['locations'], queryFn: getLocations });
  const sum = totals(views);
  const sendIsBlocked = views.some((v) => v.blocks);
  const loading = views.some((v) => v.loading && !v.line.apart);

  // Una línea no cambia de grupo mientras se está escribiendo en ella: pasa al salir del campo.
  const [focused, setFocused] = useState<string | null>(null);
  const held = useRef(new Map<string, boolean>());
  const pendingGroup = (v: LineView) => {
    if (focused === v.line.id && held.current.has(v.line.id)) return held.current.get(v.line.id)!;
    held.current.set(v.line.id, v.issue !== null);
    return v.issue !== null;
  };
  const first = views.filter((v) => pendingGroup(v));
  const ready = views.filter((v) => !first.includes(v));

  const row = (v: LineView) => (
    <ReviewRow
      key={v.line.id}
      view={v}
      superAdmin={superAdmin}
      contribution={contribution}
      busy={uploading}
      actions={actions}
      onVersionsChanged={props.onVersionsChanged}
      onFocusChange={(on) => setFocused((f) => (on ? v.line.id : f === v.line.id ? null : f))}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <dl className="flex flex-wrap gap-x-10 gap-y-3" data-testid="lot-summary">
        <Figure label={t('summaryPieces')}>{sum.pieces}</Figure>
        <Figure label={t('summaryPaid')}>{contribution ? '—' : <Money cents={sum.paid} />}</Figure>
        {superAdmin && (
          <Figure label={t('summarySell')}>
            <Money cents={sum.sell} />
            <span className="block font-sans text-xs text-muted">{t('beforeFloor')}</span>
            {sum.unpricedPieces > 0 && <span className="block font-sans text-xs text-muted">{t('unpriced', { count: sum.unpricedPieces })}</span>}
          </Figure>
        )}
      </dl>

      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <label className="flex flex-col text-sm">
          <span className="eyebrow">{t('gotThem')}</span>
          <select className={SELECT} value={acq} disabled={uploading} onChange={(e) => props.onAcq(e.target.value as Acquisition)}>
            <option value="compra">{t('purchase')}</option>
            <option value="aportacion_en_especie">{t('contribution')}</option>
          </select>
        </label>
        {contribution && (
          <label className="flex flex-col text-sm">
            <span className="eyebrow">{tm('acquisitionPct')}</span>
            <input
              className={cn(SELECT, 'w-28 font-mono', !props.pctValid && 'border-2 border-accent')}
              inputMode="numeric"
              aria-invalid={!props.pctValid || undefined}
              value={props.pct}
              disabled={uploading}
              onChange={(e) => props.onPct(e.target.value)}
            />
          </label>
        )}
        <label className="flex flex-col text-sm">
          <span className="eyebrow">{t('location')}</span>
          <select className={SELECT} value={props.locationId} disabled={uploading} onChange={(e) => props.onLocation(e.target.value)}>
            <option value="">{tm('locationNone')}</option>
            {(locations.data ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={cn(LINK, 'text-sm')} disabled={uploading || views.length === 0} onClick={() => setConfirming(true)}>
          {tm('batchClear')}
        </button>
      </div>

      {confirming && !uploading && (
        <ConfirmClear
          onYes={() => {
            setConfirming(false);
            props.onClear();
          }}
          onNo={() => setConfirming(false)}
        />
      )}

      {props.notice && (
        <Banner variant="danger" role="alert">
          {t(`notice.${props.notice}`)}
        </Banner>
      )}

      {first.length > 0 && (
        <section aria-label={t('checkFirst')} className="flex flex-col">
          <h2 className="flex items-baseline justify-between border-b-2 border-accent pb-1 font-serif text-lg text-text">
            <span>{t('checkFirst')}</span>
            <span className="font-mono text-sm">{first.length}</span>
          </h2>
          <ul className="flex flex-col">{first.map(row)}</ul>
        </section>
      )}

      <section aria-label={t('readyGroup')} className="flex flex-col">
        <h2 className="flex items-baseline justify-between border-b border-border-strong pb-1 font-serif text-lg text-text">
          <span>{t('readyGroup')}</span>
          <span className="font-mono text-sm">{ready.length}</span>
        </h2>
        {ready.length > 0 && (
          <div aria-hidden className={cn('hidden border-b border-border py-1 font-mono text-[11px] uppercase tracking-[0.06em] text-muted', GRID)}>
            <span />
            <span>{t('col.card')}</span>
            <span>{t('col.version')}</span>
            <span>{t('col.copies')}</span>
            <span>{t('col.cost')}</span>
            <span>{superAdmin ? t('col.sell') : ''}</span>
            <span>{t('col.inStore')}</span>
            <span />
          </div>
        )}
        <ul className="flex flex-col">{ready.map(row)}</ul>
      </section>

      <div className="sticky bottom-0 z-10 flex flex-col gap-2 border-t-4 border-double border-border-strong bg-bg py-3 [@container_(min-width:860px)]:flex-row [@container_(min-width:860px)]:items-center [@container_(min-width:860px)]:justify-between" data-testid="lot-foot">
        <p className="text-sm text-text" role="status">
          {uploading && props.job
            ? `${t('uploading', { done: props.job.done, total: props.job.total })}${props.retrying ? ` · ${t('retrying')}` : ''}`
            : loading
              ? t('footWaiting')
              : sendIsBlocked
                ? t('footBlocked')
                : t('footReady')}
        </p>
        <div className="grid grid-cols-2 gap-2 [@container_(min-width:860px)]:flex">
          <Button variant="secondary" className="min-h-11" disabled={uploading} onClick={props.onAddMore}>
            {t('addMore')}
          </Button>
          <Button className="min-h-11" disabled={!props.canSubmit} loading={uploading} onClick={props.onSubmit}>
            {t('submit', { count: props.submitPieces })}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono text-2xl tabular-nums text-text [@container_(min-width:860px)]:text-3xl">{children}</dd>
    </div>
  );
}

function ReviewRow({
  view,
  superAdmin,
  contribution,
  busy,
  actions,
  onVersionsChanged,
  onFocusChange,
}: {
  view: LineView;
  superAdmin: boolean;
  contribution: boolean;
  busy: boolean;
  actions: LineActions;
  onVersionsChanged: (cardId: string) => void;
  onFocusChange: (on: boolean) => void;
}) {
  const t = useTranslations('admin.lot');
  const tv = useTranslations('version');
  const errorText = useErrorText();
  const { versionName } = useVersionLabels();
  const { line, pricing } = view;
  const code = [line.card.setCode, line.card.number].filter(Boolean).join(' ') || line.card.setName;
  const disabled = busy || Boolean(line.apart);

  let notice: string | null = null;
  if (view.issue === 'apart') notice = t('apart', { folios: line.apart!.folios.join(', ') });
  else if (view.issue === 'failed') notice = line.failure!.code === 'NOT_SENT' ? t('notSent') : t('failed', { reason: errorText(line.failure!.code, line.failure!.message) });
  else if (view.issue === 'version') {
    const names = versionChoices(view.card).map((c) => versionName(c, hasPatterns(view.card)));
    notice = t('noVersion', { name: line.card.name, list: names.join(', ') || tv('language.en') });
  } else if (view.issue === 'cost') notice = t('noCost');
  else if (view.issue === 'price') notice = contribution ? t('noPriceContribution') : t('noPrice');
  else if (view.issue === 'duplicate') notice = t('duplicate', { days: view.duplicateDays! });

  return (
    <li
      id={`lot-line-${line.id}`}
      tabIndex={-1}
      aria-label={line.card.name}
      className="border-b border-border py-3 outline-none focus-visible:shadow-focus"
      onFocus={() => onFocusChange(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusChange(false);
      }}
    >
      <div className={cn('flex flex-col gap-2', GRID)}>
        <Thumb src={line.card.imageSmallUrl} name={line.card.name} />
        <div className="min-w-0">
          <p lang="en" className="font-semibold text-text">
            {line.card.name}
          </p>
          <p className="font-mono text-[11px] text-muted">{code}</p>
        </div>
        <VersionControls view={view} actions={actions} disabled={disabled} />
        <Stepper view={view} actions={actions} disabled={disabled} />
        <div className="flex flex-col gap-1">
          <span aria-hidden className={LABEL}>
            {t('costPerPiece')}
          </span>
          <CostBox view={view} actions={actions} disabled={disabled} contribution={contribution} />
        </div>
        <div className="flex items-baseline justify-between gap-2 text-sm">
          {superAdmin && (
            <>
              <span className={LABEL}>{t('col.sell')}</span>
              {pricing.sell != null ? <Money cents={pricing.sell} /> : <span>—</span>}
            </>
          )}
        </div>
        <div className="flex items-baseline justify-between gap-2 text-sm">
          <span className={LABEL}>{t('col.inStore')}</span>
          <span className="font-mono tabular-nums">{view.card?.inStore ?? '—'}</span>
        </div>
        <RemoveButton view={view} actions={actions} disabled={busy} />
      </div>
      <div className="flex flex-col gap-1 [@container_(min-width:860px)]:pl-14">
        {notice && <p className="text-sm font-bold text-accent">{notice}</p>}
        {view.issue === 'duplicate' && (
          <div className="flex flex-wrap gap-x-4 text-sm">
            <button type="button" className={LINK} disabled={disabled} onClick={() => actions.keepDuplicate(line.id)}>
              {t('keepDuplicate')}
            </button>
            <button type="button" className={LINK} disabled={disabled} onClick={() => actions.remove(line.id)}>
              {t('removeDuplicate')}
            </button>
          </div>
        )}
        {!line.apart && <LineExtras view={view} actions={actions} disabled={disabled} onVersionsChanged={onVersionsChanged} />}
      </div>
    </li>
  );
}
