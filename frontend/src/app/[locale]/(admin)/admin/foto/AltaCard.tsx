'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Minus, Plus } from 'lucide-react';
import { Select } from '@/components/ui/Select';
import { Input } from '@/components/ui/Input';
import { formatMoneyCents } from '@/lib/format';
import { centsToPesosInput } from '@/lib/money-input';
import { FINISH_ORDER } from '@/lib/finish';
import { useFinishLabel } from '@/lib/finish-label';
import type { AppLocale } from '@/i18n/routing';
import type { Finish } from '@/types/contract';
import type { PhotoCandidate } from '@/lib/api/photo';
import { findVersion, patternChoiceRequired, patternOptionsOf, reverseNormalOffered } from '@/lib/photo/versions';
import { PatternField } from '@/components/domain/PatternField';
import { versionStock, withCount } from '@/lib/photo/stock';
import { StockLine } from './StockLine';
import { certInvalid, type Shot, type ShotEdits } from '@/lib/photo/use-photo-shots';
import { statusKey, CandidateSummary, NonReadyBody, ShotShell } from './ShotParts';

interface Props {
  shot: Shot;
  isSuperAdmin: boolean;
  online: boolean;
  onRetake: () => void;
  onChoose: (c: PhotoCandidate) => void;
  onEdits: (e: Partial<ShotEdits>) => void;
  onToggleManual: (on: boolean) => void;
  onConfirm: (opts?: { aboveMarketOk?: boolean }) => void;
  onRemove: () => void;
  /** §FOTO-STOCK: copias de esta carta en toda la tanda (suma de tarjetas con la misma `cardId`). */
  requested?: number;
}

/** El 70 % del servidor solo vale para la versión que lo calculó; si el usuario la cambia, lo recalcula el servidor al confirmar. */
function versionChanged(c: PhotoCandidate, e: ShotEdits): boolean {
  return e.finish !== c.finish || e.language !== (c.language === 'es' ? 'es' : 'en') || e.cardProductId !== c.cardProductId;
}

/** Tarjeta del ALTA (FT-3..FT-8): lo que se confirma entra al inventario y se publica. */
export function AltaCard({ shot, isSuperAdmin, online, onRetake, onChoose, onEdits, onToggleManual, onConfirm, onRemove, requested }: Props) {
  const t = useTranslations('admin.photo.card');
  const ts = useTranslations('admin.photo.status');
  const tf = useTranslations('admin.photo.fields');
  const tp = useTranslations('pattern');
  const locale = useLocale() as AppLocale;
  const fl = useFinishLabel();
  const c = shot.chosen;
  const e = shot.edits;
  const ready = (shot.status === 'ready' || shot.status === 'confirmed') && c && e;

  if (!ready) {
    return (
      <ShotShell shot={shot} tone="alta" statusLabel={ts(statusKey(shot))} onRemove={onRemove}>
        <NonReadyBody shot={shot} onRetake={onRetake} onChoose={onChoose} onManual={onChoose} onToggleManual={onToggleManual} />
      </ShotShell>
    );
  }

  const done = shot.confirm.state === 'done' ? shot.confirm : null;
  const saving = shot.confirm.state === 'saving';
  const prefill = c.prefill;
  const changed = versionChanged(c, e);
  // Idioma y liga son controles independientes (ES + Liga es una versión válida).
  const leagueOf = (lang: string): number | undefined =>
    c.versions
      ? c.versions.find((v) => v.language === lang && v.cardProductId !== undefined)?.cardProductId
      : c.cardProductId !== undefined && (c.language === 'es' ? 'es' : 'en') === lang ? c.cardProductId : undefined;
  const anyLeague = leagueOf('en') !== undefined || leagueOf('es') !== undefined;
  const leagueHere = leagueOf(e.language);
  const langs: Array<'en' | 'es'> = c.versions ? (['en', 'es'] as const).filter((l) => c.versions!.some((v) => v.language === l)) : ['en', 'es'];
  const langLabel = e.language === 'es' ? tf('versionEs') : tf('versionEn');
  const versionLabel = e.cardProductId !== undefined ? `${langLabel} · ${tf('versionLeague')}` : langLabel;
  const certBad = c.kind === 'slab' && certInvalid(e.certNumber);
  const certServerErr = shot.confirm.state === 'error' && shot.confirm.reason === 'cert';
  // FT-3/FT-22: con `versions[]` el mercado y el 70 % son los de la versión elegida (sin multiplicar aquí).
  const hasVersions = isSuperAdmin && c.kind === 'single' && c.versions !== undefined;
  const ver = hasVersions ? findVersion(c, e) : undefined;
  // §BALL-22/CF-4: el dinero se pinta solo si el campo viene en la respuesta. Con la elección de patrón pendiente, ningún monto
  // (el mercado de la reverse normal no es el del patrón); sin `versions[]`, el `prefill` no sirve para un patrón elegido.
  const patternNeeded = c.kind === 'single' && patternChoiceRequired(c, e.finish);
  const patternPicked = patternNeeded && typeof e.pattern === 'string';
  const moneyBlocked = patternNeeded && (e.pattern === undefined || (patternPicked && !hasVersions));
  const verHasMoney = ver != null && (ver.marketCents !== undefined || ver.buySuggestedCents !== undefined);
  const cur = moneyBlocked
    ? null
    : hasVersions
      ? ver == null || verHasMoney
        ? { market: ver?.marketCents ?? null, buy: ver?.buySuggestedCents ?? null }
        : null
      : prefill && !changed
        ? { market: prefill.marketCents, buy: prefill.buySuggestedCents }
        : null;
  const marketMissing = isSuperAdmin && cur !== null && cur.market === null;
  const costValue = e.costInput ?? (cur?.buy != null ? centsToPesosInput(cur.buy) : '');
  const err = shot.confirm.state === 'error' ? shot.confirm.reason : null;
  // §CONSOLAS-ANCLA: hay mercado pero `buy:null` = sin precio comprobado (o el servidor lo dijo al confirmar). El
  // súper-admin no confirma sin un costo escrito; borrar lo tecleado vuelve a apagar el botón.
  const noVerified = isSuperAdmin && ((cur !== null && cur.market !== null && cur.buy === null) || err === 'noVerified');
  const needsCost =
    (isSuperAdmin && (marketMissing || (!prefill && !hasVersions && e.costInput === null)) && e.costInput === null) ||
    (noVerified && costValue.trim() === '');
  // §BALL-9: carta con versiones de patrón + reverse ⇒ la elección es obligatoria (sin predeterminado).
  const patternOptions = patternOptionsOf(c);
  const needsPattern = patternChoiceRequired(c, e.finish);
  const patternPending = needsPattern && e.pattern === undefined;

  return (
    <ShotShell shot={shot} tone="alta" statusLabel={ts(statusKey(shot))} onRemove={onRemove}>
      <CandidateSummary c={c} />
      {!done && <StockLine c={c} requested={requested ?? e.quantity} alta />}

      {done ? (
        <div role="status" className="flex flex-col gap-1 border-l-2 border-success pl-3 text-sm">
          <p className="font-medium">{t('created', { folios: done.folios.join(', ') })}</p>
          {done.published === false && <p className="text-accent">{c.kind === 'slab' && !e.certNumber?.trim() ? t('notPublishedNoCert') : t('notPublished')}</p>}
          {done.published === true && <p className="text-muted">{t('publishedOk')}</p>}
          {done.alreadyApplied && <p className="text-muted">{t('alreadyApplied')}</p>}
        </div>
      ) : (
        <>
          {c.kind === 'single' && (
            <div className="grid grid-cols-2 gap-3">
              <Select
                label={tf('language')}
                value={e.language}
                onChange={(ev) => {
                  const lang = ev.target.value === 'es' ? 'es' : 'en';
                  onEdits({ language: lang, cardProductId: e.cardProductId !== undefined ? leagueOf(lang) : undefined });
                }}
                options={langs.map((l) => ({ value: l, label: withCount(l === 'es' ? tf('versionEs') : tf('versionEn'), versionStock(c, (v) => v.language === l)) }))}
              />
              {anyLeague && (
                <Select
                  label={tf('leagueLabel')}
                  value={e.cardProductId !== undefined ? 'league' : 'none'}
                  onChange={(ev) => onEdits({ cardProductId: ev.target.value === 'league' ? leagueHere : undefined })}
                  options={[
                    { value: 'none', label: withCount(tf('leagueNone'), versionStock(c, (v) => v.language === e.language && v.finish === e.finish && v.cardProductId === undefined && !v.pattern)) },
                    ...(leagueHere !== undefined ? [{ value: 'league', label: withCount(tf('versionLeague'), versionStock(c, (v) => v.language === e.language && v.finish === e.finish && v.cardProductId === leagueHere && !v.pattern)) }] : []),
                  ]}
                />
              )}
              <Select
                label={tf('finish')}
                value={e.finish}
                onChange={(ev) => onEdits({ finish: ev.target.value as Finish })}
                options={FINISH_ORDER.map((f) => ({ value: f, label: withCount(fl(f) ?? f, versionStock(c, (v) => v.language === e.language && v.finish === f)) }))}
              />
            </div>
          )}
          {needsPattern && (
            <PatternField
              options={patternOptions}
              value={e.pattern}
              allowNormal={reverseNormalOffered(c)}
              onChange={(v) => onEdits({ pattern: v })}
              showRequired={patternPending}
            />
          )}
          {c.kind === 'single' && <p className="font-mono text-xs uppercase tracking-wide text-muted">{tf('conditionNm')}</p>}

          {c.kind === 'slab' && (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2"><Input label={tf('certNumber')} value={e.certNumber ?? ''} inputMode="numeric" maxLength={20} onChange={(ev) => onEdits({ certNumber: ev.target.value })} hint={tf('certHint')} error={certBad ? t('certInvalid') : certServerErr ? t('errCert') : undefined} /></div>
              <Select
                label={tf('company')}
                value={e.gradingCompany ?? 'PSA'}
                onChange={(ev) => onEdits({ gradingCompany: ev.target.value })}
                options={[{ value: 'PSA', label: 'PSA' }, { value: 'CGC', label: 'CGC' }]}
              />
              <Input label={tf('grade')} value={e.gradeValue ?? ''} maxLength={4} onChange={(ev) => onEdits({ gradeValue: ev.target.value })} />
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <span className="eyebrow" id={`qty-${shot.id}`}>{tf('copies')}</span>
            <div className="flex items-center gap-2" role="group" aria-labelledby={`qty-${shot.id}`}>
              <button type="button" aria-label={tf('lessCopy')} disabled={e.quantity <= 1} onClick={() => onEdits({ quantity: e.quantity - 1 })} className="inline-flex h-11 w-11 items-center justify-center border border-border-control disabled:opacity-40">
                <Minus size={16} aria-hidden />
              </button>
              <output aria-live="polite" data-testid="quantity" className="min-w-[2ch] text-center font-mono text-lg">{e.quantity}</output>
              <button type="button" onClick={() => onEdits({ quantity: Math.min(99, e.quantity + 1) })} className="inline-flex min-h-[44px] items-center gap-1 border border-text px-3 text-xs uppercase tracking-wide hover:bg-text hover:text-primary-fg">
                <Plus size={14} aria-hidden /> {tf('plusCopy')}
              </button>
            </div>
          </div>

          {isSuperAdmin ? (
            <div className="flex flex-col gap-1">
              {changed && !hasVersions && (
                <p className="font-mono text-xs text-muted" data-testid="market-recalc">
                  {t('marketRecalc', { version: versionLabel })}
                </p>
              )}
              {cur?.market != null && (
                <p className="font-mono text-xs text-muted" data-testid="market">{t('market', { amount: formatMoneyCents(cur.market, locale) })}</p>
              )}
              {noVerified && <p role="alert" data-testid="no-verified" className="text-sm text-accent">{t('noVerifiedOwner')}</p>}
              {marketMissing && <p role="alert" data-testid="no-market" className="text-sm text-accent">{hasVersions ? t('noMarketVersion') : t('noMarketOwner')}</p>}
              <Input
                label={tf('cost')}
                inputMode="decimal"
                prefix="MX$"
                value={costValue}
                onChange={(ev) => onEdits({ costInput: ev.target.value })}
                hint={changed && !hasVersions && e.costInput === null && !noVerified ? t('costServerRecalc') : !marketMissing && !noVerified ? t('costHint') : undefined}
              />
            </div>
          ) : (
            <p className="text-xs text-muted">{t('costAutomatic')}</p>
          )}

          {err === 'patternRequired' && !needsPattern && (
            <p role="alert" className="text-sm text-accent" data-testid="confirm-error">{tp('serverRequired')}</p>
          )}
          {err && err !== 'cert' && err !== 'patternRequired' && !(err === 'noVerified' && isSuperAdmin) && (
            <p role="alert" className="text-sm text-accent" data-testid="confirm-error">
              {err === 'offline' ? t('errOffline') : err === 'noMarket' ? (isSuperAdmin ? t('noMarketOwner') : t('noMarketOperator')) : err === 'aboveMarket' ? t('errAboveMarket') : err === 'aboveVerified' ? t('errAboveVerified') : err === 'noVerified' ? t('noVerifiedOperator') : err === 'patternNotFound' ? tp('notFound') : err === 'patternMismatch' ? tp('finishMismatch') : t('errGeneric')}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="confirm"
              disabled={!online || saving || needsCost || certBad || patternPending}
              aria-busy={saving || undefined}
              onClick={() => onConfirm()}
              className="min-h-[48px] flex-1 bg-accent px-4 text-xs uppercase tracking-[0.16em] text-accent-fg disabled:bg-surface disabled:text-muted disabled:outline disabled:outline-1 disabled:outline-border-control"
            >
              {!online ? t('noSignal') : saving ? t('saving') : t('confirm')}
            </button>
            {(err === 'aboveMarket' || err === 'aboveVerified') && isSuperAdmin && (
              <button type="button" disabled={!online || saving} onClick={() => onConfirm({ aboveMarketOk: true })} className="min-h-[48px] border border-text px-4 text-xs uppercase tracking-wide">
                {t('confirmAnyway')}
              </button>
            )}
          </div>
        </>
      )}
    </ShotShell>
  );
}
