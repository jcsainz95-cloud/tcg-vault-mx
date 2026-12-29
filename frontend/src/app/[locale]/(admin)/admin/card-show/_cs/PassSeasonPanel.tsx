'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { QueryState } from '@/components/ui/QueryState';
import { Select } from '@/components/ui/Select';
import { PASS_TERMS } from '@/content/card-show-page';
import { asApiError } from '@/lib/api-client';
import { centsToPesos, pesosToCents } from '@/lib/api/card-show-events';
import { getCsPassSeason, putCsPassSeason, type CsPassCancelRule, type CsPassSeason, type CsPassSeasonInput } from '@/lib/api/card-show-pass';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { SaleStatusLine } from './SaleStatusLine';
import { SaleSwitch } from './SaleSwitch';
import { PreviewLink } from './PreviewLink';
import { passSaleStatus, proposedOpenAt } from './sale-status';
import { H3, isoToLocalInput, localInputToIso, shortDate } from './shared';

/** Propuestas del contrato (§CARDSHOW-BOLETOS §3): nada se guarda hasta que el dueño guarde. */
const PROPOSED = { priceCents: 15000, capacity: 200 };
const FIRST_SEASON = 2027;
const RULES: readonly CsPassCancelRule[] = ['share', 'all', 'none'];

/** Panel del Pase anual: una temporada por año. */
export function PassSeasonPanel() {
  const t = useTranslations('admin.csx.pass');
  const first = Math.max(FIRST_SEASON, new Date().getFullYear());
  const [year, setYear] = useState(first);
  const q = useQuery({ queryKey: ['cs-pass-season', year], queryFn: () => getCsPassSeason(year), retry: false });
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6" aria-labelledby="cs-pass">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <H3 first><span id="cs-pass">{t('title')}</span></H3>
          <p className="mt-1 max-w-[60ch] text-sm text-muted">{t('lede')}</p>
        </div>
        <div className="w-32">
          <Select label={t('season')} options={[first, first + 1].map((y) => ({ value: String(y), label: String(y) }))} value={String(year)} onChange={(e) => setYear(Number(e.target.value))} />
        </div>
      </div>
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p className="text-sm text-muted" aria-busy="true">…</p>}>
        {q.data && <PassForm key={year} season={q.data} />}
      </QueryState>
    </section>
  );
}

interface Draft { price: string; capacity: string; openAt: string; lastDay: string; onCancel: CsPassCancelRule }

const draftOf = (s: CsPassSeason): Draft => ({
  price: centsToPesos(s.priceCents ?? (s.saved ? null : PROPOSED.priceCents)),
  capacity: s.capacity != null ? String(s.capacity) : s.saved ? '' : String(PROPOSED.capacity),
  openAt: s.salesOpenAt ? isoToLocalInput(s.salesOpenAt) : s.saved ? '' : proposedOpenAt(new Date()),
  lastDay: (s.salesLastDay ?? '').slice(0, 10),
  onCancel: s.onCancel,
});

type Errors = Partial<Record<'price' | 'capacity' | 'openAt', string>>;

function PassForm({ season }: { season: CsPassSeason }) {
  const t = useTranslations('admin.csx.pass');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(() => draftOf(season));
  const [errors, setErrors] = useState<Errors>({});
  const [saved, setSaved] = useState(false);
  useEffect(() => setD(draftOf(season)), [season]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setSaved(false); setErrors({}); setD((x) => ({ ...x, [k]: v })); };

  const save = useMutation({
    // Guardar no prende ni apaga: el interruptor viaja como está HOY en el servidor, no como se cargó la pantalla.
    mutationFn: async (body: Omit<CsPassSeasonInput, 'onlineSalesEnabled'>) =>
      putCsPassSeason(season.year, { ...body, onlineSalesEnabled: (await getCsPassSeason(season.year)).onlineSalesEnabled }),
    onSuccess: (r) => { setSaved(true); qc.setQueryData(['cs-pass-season', season.year], r); },
    onError: (e) => {
      const err = asApiError(e);
      if (err?.code === 'CS_CAPACITY_BELOW_SOLD') setErrors({ capacity: t('capBelow', { sold: Number((err.details as { sold?: number } | undefined)?.sold ?? season.sold) }) });
    },
  });

  const tSale = useTranslations('admin.csx.sale.switch');
  const ready = season.saved && season.priceCents !== null && season.capacity !== null && season.salesOpenAt !== null;
  // El interruptor cambia sobre lo GUARDADO y recién leído; lo escrito sin guardar no viaja.
  const toggle = useMutation({
    mutationFn: async (onlineSalesEnabled: boolean) => {
      const s = await getCsPassSeason(season.year);
      return putCsPassSeason(season.year, {
        priceCents: s.priceCents as number, capacity: s.capacity as number, salesOpenAt: s.salesOpenAt as string,
        salesLastDay: s.salesLastDay, onCancel: s.onCancel, onlineSalesEnabled,
      });
    },
    onSuccess: (r) => qc.setQueryData(['cs-pass-season', season.year], r),
    onError: () => void qc.invalidateQueries({ queryKey: ['cs-pass-season', season.year] }),
  });

  const submit = (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaved(false);
    const priceCents = pesosToCents(d.price);
    const capacity = /^\d+$/.test(d.capacity.trim()) ? Number(d.capacity) : null;
    const salesOpenAt = localInputToIso(d.openAt);
    const next: Errors = {};
    if (priceCents === null || priceCents < 1000) next.price = t('priceMin');
    else if (priceCents > 100000000) next.price = t('priceMax');
    if (capacity === null) next.capacity = t('capInvalid');
    if (salesOpenAt === null) next.openAt = t('openRequired');
    setErrors(next);
    if (priceCents === null || capacity === null || salesOpenAt === null || Object.keys(next).length > 0) return;
    save.mutate({ priceCents, capacity, salesOpenAt, salesLastDay: d.lastDay === '' ? null : d.lastDay, onCancel: d.onCancel });
  };

  // El monto de «share» lo calcula el SERVIDOR (§3); aquí no se divide nada. Con un precio sin guardar, todavía no hay monto.
  const shareCents = pesosToCents(d.price) === season.priceCents ? season.shareCents : null;
  const terms: Record<CsPassCancelRule, string> = {
    share: PASS_TERMS.share(shareCents === null ? '[monto al guardar]' : formatMoneyCents(shareCents, 'es')),
    all: PASS_TERMS.all,
    none: PASS_TERMS.none,
  };
  // §3: `public:false` = la página aún no enseña el pase; se dice por qué con lo que el servidor ya manda.
  const hidden = season.public === false
    ? [
        season.saved ? null : t('notVisibleSave'),
        season.editions.some((e) => e.announced !== false) ? null : t('notVisibleEdition', { year: String(season.year) }),
      ].filter(Boolean)
    : null;
  const failed = save.isError && asApiError(save.error)?.code !== 'CS_CAPACITY_BELOW_SOLD';

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <SaleSwitch
          label={tSale('pass')}
          on={season.onlineSalesEnabled}
          openDate={season.salesOpenAt ? shortDate(season.salesOpenAt, locale) : null}
          busy={toggle.isPending}
          disabled={!ready}
          onChange={(v) => toggle.mutate(v)}
        />
        {!ready && <p className="text-sm text-muted">{tSale('savePassFirst')}</p>}
        {toggle.isError && <Banner variant="danger" role="alert">{tSale('failed')}</Banner>}
        <SaleStatusLine testId="cs-pass-status" status={passSaleStatus(season, new Date())} />
        <PreviewLink kind="pass" />
      </div>
      {!season.saved && <p className="text-sm text-muted">{t('proposal')}</p>}
      <form className="flex flex-col gap-5" onSubmit={submit} noValidate>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
          <Input label={t('price')} inputMode="decimal" value={d.price} hint={t('priceHint')} error={errors.price} onChange={(e) => set('price', e.target.value)} />
          <Input label={t('capacity')} inputMode="numeric" value={d.capacity} error={errors.capacity} onChange={(e) => set('capacity', e.target.value)} />
          <Input label={t('openAt')} type="datetime-local" value={d.openAt} error={errors.openAt} onChange={(e) => set('openAt', e.target.value)} />
          <Input
            label={t('lastDay')} type="date" value={d.lastDay}
            hint={season.lastSaleDay ? t('lastDayNow', { date: shortDate(season.lastSaleDay, locale) }) : t('lastDayHint')}
            onChange={(e) => set('lastDay', e.target.value)}
          />
        </div>
        <fieldset className="m-0 flex flex-col gap-3 border-0 p-0">
          <legend className="eyebrow mb-2 p-0">{t('ruleTitle')}</legend>
          <p className="text-sm text-muted">{t('ruleNote')}</p>
          {RULES.map((r) => (
            <label key={r} className="flex min-h-[44px] items-start gap-3 border border-border p-3">
              <input type="radio" name="cs-pass-rule" value={r} checked={d.onCancel === r} onChange={() => set('onCancel', r)} className="mt-1 h-5 w-5 shrink-0 accent-[var(--color-accent,#b31217)]" />
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium text-text">{t(`rule.${r}`)}</span>
                <span lang="es" className="text-sm text-muted">«{terms[r]}»</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="sm" loading={save.isPending}>{t('save')}</Button>
          <span role="status" className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{saved ? t('saved') : ''}</span>
          {hidden && (
            <p data-testid="cs-pass-hidden" className="min-w-0 border-l-2 border-accent pl-3 text-sm text-text">
              <span className="block font-medium">{t('notVisible')}</span>
              {hidden.length > 0 && <span className="block text-muted">{hidden.join(' ')}</span>}
            </p>
          )}
        </div>
        {failed && <Banner variant="danger" role="alert">{t('saveError')}</Banner>}
      </form>

      <p data-testid="cs-pass-sold" className="text-sm tabular">{t('sold', { sold: season.sold, reserved: season.reserved })}</p>

      <div className="flex flex-col gap-2">
        <p className="eyebrow">{t('editions', { year: String(season.year) })}</p>
        {season.editions.length === 0 ? (
          <p className="text-sm text-muted">{t('noEditions')}</p>
        ) : (
          <ul data-testid="cs-pass-editions" className="border-t border-border">
            {season.editions.map((ed, i) => (
              <li key={`${i}-${ed.dates.join()}`} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 border-b border-border py-3 text-sm">
                <span className="font-mono">{ed.dates.length > 0 ? ed.dates.map((x) => shortDate(x, locale)).join(' · ') : t('noDate')}</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{ed.venueName ?? t('noVenue')}</span>
                {ed.cancelled && <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-accent">{t('cancelled')}</span>}
                {ed.announced === false && <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted">{t('unannounced')}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
