'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Textarea } from '@/components/ui/Textarea';
import { createCsTournament, deleteCsTournament, patchCsTournament, pesosToCents, centsToPesos, type CsTournament, type CsTournamentInput } from '@/lib/api/card-show-events';
import type { AppLocale } from '@/i18n/routing';
import type { EditorApi } from './EventEditor';
import { CheckField, FormGrid, H3, IntField, MoneyField, TextField, shortDate, useSaver } from './shared';

/** Propuesta del contrato (§CARDSHOW-BOLETOS §1): nada se guarda hasta que el dueño guarde. */
const PROPOSED_EARLY_CENTS = 6000;
const PROPOSED_DAY_CENTS = 10000;

const GAMES = ['Pokémon TCG', 'Magic: The Gathering', 'Lorcana', 'Riftbound', 'One Piece', 'Yu-Gi-Oh!'];

export function TournamentsTab({ api }: { api: EditorApi }) {
  const t = useTranslations('admin.csx.ed');
  const { event: e, patch, refresh } = api;
  const { track } = useSaver();
  const locale = useLocale() as AppLocale;
  const dayOpts = e.days.filter((d) => d.id).map((d) => ({ value: d.id as string, label: shortDate(d.date, locale) }));

  const upd = (tid: string, body: CsTournamentInput) => track(() => patchCsTournament(e.id, tid, body)).then((r) => { refresh(); return r; });
  const del = (tt: CsTournament) => track(() => deleteCsTournament(e.id, tt.id)).then(() => refresh());

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3" aria-labelledby="cs-entry">
        <H3 first><span id="cs-entry">{t('entryTitle')}</span></H3>
        <p className="text-sm text-muted">{t('entryHint')}</p>
        <FormGrid>
          <TextField label={t('entryName')} value={e.entryName} onCommit={(v) => patch({ entryName: v })} />
          <TextField label={t('entryNote')} value={e.entryNote ?? ''} onCommit={(v) => patch({ entryNote: v })} />
        </FormGrid>
        <TicketPrices api={api} />
      </section>

      <section className="flex flex-col gap-4" aria-labelledby="cs-tours">
        <H3><span id="cs-tours">{t('tourTitle')}</span></H3>
        {e.tournaments.length === 0 && <p className="text-sm text-muted">{t('noTournaments')}</p>}
        {e.tournaments.map((tt) => (
          <div key={tt.id} className="flex flex-col gap-3 border border-border p-4" data-testid={`cs-tour-${tt.id}`}>
            <FormGrid cols={3}>
              <TextField label={t('tGame')} value={tt.game} onCommit={(v) => upd(tt.id, { game: v })} />
              <TextField label={t('tName')} value={tt.name} onCommit={(v) => upd(tt.id, { name: v })} />
              <TextField label={t('tFormat')} value={tt.format ?? ''} onCommit={(v) => upd(tt.id, { format: v })} />
              <Select label={t('tDay')} placeholder={t('tPickDay')} options={dayOpts} value={tt.dayId ?? ''} onChange={(ev) => upd(tt.id, { dayId: ev.target.value })} />
              <TextField label={t('tTime')} type="time" value={tt.startsAt.slice(0, 5)} onCommit={(v) => upd(tt.id, { startsAt: v })} />
              <MoneyField label={t('tPrice')} cents={tt.priceCents} min={1000} errorText={t('priceMin')} onCommit={(c) => c != null && upd(tt.id, { priceCents: c })} />
              <IntField label={t('tCap')} value={tt.capacity} nullable onCommit={(n) => upd(tt.id, { capacity: n })} />
              <Select
                label={t('tMinors')}
                options={[{ value: 'with_guardian', label: t('minorsGuardian') }, { value: 'adults_only', label: t('minorsAdults') }]}
                value={tt.minorsPolicy}
                onChange={(ev) => upd(tt.id, { minorsPolicy: ev.target.value as CsTournament['minorsPolicy'] })}
              />
              <MoneyField label={t('tPrizeCost')} cents={tt.prizePlannedCostCents} nullable onCommit={(c) => upd(tt.id, { prizePlannedCostCents: c })} />
            </FormGrid>
            <PrizesField id={tt.id} value={tt.prizesText ?? ''} onCommit={(v) => upd(tt.id, { prizesText: v })} />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row sm:gap-8">
                <CheckField label={t('tPlayerId')} checked={tt.requiresPlayerId} onChange={(v) => upd(tt.id, { requiresPlayerId: v })} />
                <CheckField label={t('tActive')} checked={tt.active} onChange={(v) => upd(tt.id, { active: v })} />
              </div>
              <Button variant="secondary" size="sm" aria-label={t('removeTournament', { name: tt.name })} onClick={() => del(tt)}>
                {t('removeTournament', { name: tt.name })}
              </Button>
            </div>
          </div>
        ))}
        {dayOpts.length === 0 ? <p className="text-sm text-muted">{t('pickDay')}</p> : <NewTournament dayOpts={dayOpts} onCreate={(b) => track(() => createCsTournament(e.id, b)).then((r) => { if (r) refresh(); return r; })} />}
      </section>
    </div>
  );
}

/**
 * §CARDSHOW-BOLETOS §1 y §2: Early Bird, precio del día, hasta cuándo, cupo por día y si cuenta para el Pase anual.
 * Con los dos precios vacíos se PROPONEN 60 y 100 pesos como borrador: nada se guarda hasta pulsar «Guardar precios».
 */
function TicketPrices({ api }: { api: EditorApi }) {
  const t = useTranslations('admin.csx.ed');
  const { event: e, patch } = api;
  const [crossError, setCrossError] = useState<'early' | 'day' | null>(null);
  const early = e.earlyPriceCents ?? null;
  const day = e.entryPriceCents;
  const proposing = early === null && day === null && !e.isLegacy;
  const [lastDay, setLastDay] = useState((e.earlyLastDay ?? '').slice(0, 10));
  useEffect(() => setLastDay((e.earlyLastDay ?? '').slice(0, 10)), [e.earlyLastDay]);

  const commitPrice = (which: 'early' | 'day', c: number | null) => {
    const nextEarly = which === 'early' ? c : early;
    const nextDay = which === 'day' ? c : day;
    if (nextEarly !== null && nextDay !== null && nextEarly > nextDay) { setCrossError(which); return; }
    setCrossError(null);
    void patch(which === 'early' ? { earlyPriceCents: c } : { entryPriceCents: c });
  };

  return (
    <>
      {proposing ? (
        <ProposedPrices onSave={(p) => void patch(p)} />
      ) : (
        <FormGrid>
          <MoneyField
            label={t('earlyPrice')} cents={early} nullable min={1000} max={100000000} errorText={t('priceMin')}
            error={crossError === 'early' ? t('earlyAboveDay') : undefined}
            hint={t('earlyHint')}
            onCommit={(c) => commitPrice('early', c)}
          />
          <MoneyField
            label={t('entryPrice')} cents={day} min={1000} max={100000000} errorText={t('priceMin')}
            error={crossError === 'day' ? t('earlyAboveDay') : undefined}
            hint={t('dayHint')}
            onCommit={(c) => c != null && commitPrice('day', c)}
          />
        </FormGrid>
      )}
      <FormGrid>
        <Input
          label={t('earlyLastDay')} type="date" value={lastDay} hint={t('earlyLastDayHint')}
          onChange={(ev) => setLastDay(ev.target.value)}
          onBlur={() => { if (lastDay !== (e.earlyLastDay ?? '').slice(0, 10)) void patch({ earlyLastDay: lastDay === '' ? null : lastDay }); }}
        />
        <IntField label={t('entryCapacity')} value={e.entryCapacity} nullable hint={t('capacityHint')} onCommit={(n) => patch({ entryCapacity: n })} />
      </FormGrid>
      <CheckField label={t('passEligible')} checked={e.passEligible !== false} onChange={(v) => patch({ passEligible: v })} />
      <p className="text-sm text-muted">{t('priceNote')}</p>
    </>
  );
}

const priceOk = (c: number | null): c is number => c !== null && c >= 1000 && c <= 100000000;

/** Borrador de los precios propuestos: salir de un campo no guarda nada; el botón guarda los dos a la vez. */
function ProposedPrices({ onSave }: { onSave: (p: { earlyPriceCents: number | null; entryPriceCents: number }) => void }) {
  const t = useTranslations('admin.csx.ed');
  const [early, setEarly] = useState(centsToPesos(PROPOSED_EARLY_CENTS));
  const [day, setDay] = useState(centsToPesos(PROPOSED_DAY_CENTS));
  const [errors, setErrors] = useState<{ early?: string; day?: string }>({});
  const save = () => {
    const d = pesosToCents(day);
    const b = early.trim() === '' ? null : pesosToCents(early);
    const next: { early?: string; day?: string } = {};
    if (!priceOk(d)) next.day = t('priceMin');
    if (early.trim() !== '' && !priceOk(b)) next.early = t('priceMin');
    else if (b !== null && d !== null && b > d) next.early = t('earlyAboveDay');
    setErrors(next);
    if (priceOk(d) && !next.early) onSave({ earlyPriceCents: b, entryPriceCents: d });
  };
  return (
    <div className="flex flex-col items-start gap-3 border-l-2 border-border-strong pl-3">
      <p className="text-sm text-muted">{t('pricesProposal')}</p>
      <div className="w-full">
        <FormGrid>
          <Input label={t('earlyPrice')} inputMode="decimal" value={early} hint={t('earlyHint')} error={errors.early} onChange={(ev) => { setErrors({}); setEarly(ev.target.value); }} />
          <Input label={t('entryPrice')} inputMode="decimal" value={day} hint={t('dayHint')} error={errors.day} onChange={(ev) => { setErrors({}); setDay(ev.target.value); }} />
        </FormGrid>
      </div>
      <Button variant="secondary" size="sm" onClick={save}>{t('savePrices')}</Button>
    </div>
  );
}

function PrizesField({ id, value, onCommit }: { id: string; value: string; onCommit: (v: string) => void }) {
  const t = useTranslations('admin.csx.ed');
  const [v, setV] = useState(value);
  return <Textarea label={t('tPrizes')} id={`prizes-${id}`} rows={2} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v !== value) onCommit(v); }} />;
}

function NewTournament({ dayOpts, onCreate }: { dayOpts: { value: string; label: string }[]; onCreate: (b: CsTournamentInput) => Promise<unknown> }) {
  const t = useTranslations('admin.csx.ed');
  const blank = { game: GAMES[0], name: '', format: '', dayId: dayOpts[0].value, startsAt: '11:00', price: '', cap: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState<string | undefined>();
  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cents = pesosToCents(f.price);
    if (!f.name.trim()) return;
    if (cents === null || cents < 1000) { setErr(t('priceMin')); return; }
    setErr(undefined);
    const cap = f.cap.trim() === '' ? null : Number(f.cap);
    if (cap !== null && (!Number.isInteger(cap) || cap <= 0)) return;
    const r = await onCreate({ game: f.game, name: f.name.trim(), format: f.format.trim() || null, dayId: f.dayId, startsAt: f.startsAt, priceCents: cents, capacity: cap, requiresPlayerId: false, minorsPolicy: 'with_guardian', active: true });
    if (r) setF({ ...blank, dayId: f.dayId });
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border border-border bg-surface-2 p-4" aria-label={t('addTournament')}>
      <FormGrid cols={3}>
        <Select label={t('tGame')} options={GAMES.map((g) => ({ value: g, label: g }))} value={f.game} onChange={(e) => setF({ ...f, game: e.target.value })} />
        <Input label={t('tName')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Input label={t('tFormat')} value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })} />
        <Select label={t('tDay')} options={dayOpts} value={f.dayId} onChange={(e) => setF({ ...f, dayId: e.target.value })} />
        <Input label={t('tTime')} type="time" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} />
        <Input label={t('tPrice')} inputMode="decimal" value={f.price} error={err} onChange={(e) => setF({ ...f, price: e.target.value })} />
        <Input label={t('tCap')} inputMode="numeric" value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} />
      </FormGrid>
      <div><Button type="submit" size="sm">{t('addTournament')}</Button></div>
    </form>
  );
}
