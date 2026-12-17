'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/Button';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { formatMoneyCents } from '@/lib/format';
import { getPricingTray, runTrayAction, type PricingTray, type TrayRow } from '@/lib/api/pricing-tray';
import { useRole } from '@/lib/role';
import type { AppLocale } from '@/i18n/routing';

const evStr = (e: Record<string, unknown>, k: string): string | null => (typeof e[k] === 'string' && e[k] ? (e[k] as string) : null);
const evNum = (e: Record<string, unknown>, k: string): string | null => (typeof e[k] === 'number' && Number.isFinite(e[k]) ? String(e[k]) : null);

export const PRICING_TRAY_KEY = ['pricing-tray'] as const;

/**
 * §PRECIOS-AUTO PA-1 — UNA bandeja de precios (solo super_admin; el servidor responde 403 a otro rol). Lista lo que
 * pide al dueño (≤ 20 filas + «y N más»), una fila = una decisión = un botón. El ruido (promos, sets sin proveedor…)
 * solo se cuenta. En PA-1 la autoconfirmación está en sombra: aquí NUNCA se dice que algo «se confirmó solo».
 */
export function PricingTraySection() {
  const { isSuperAdmin } = useRole();
  const q = useQuery({ queryKey: PRICING_TRAY_KEY, queryFn: getPricingTray, retry: false, enabled: isSuperAdmin });
  if (!isSuperAdmin) return null;
  return <TrayBody q={q} />;
}

function TrayBody({ q }: { q: ReturnType<typeof useQuery<PricingTray>> }) {
  const t = useTranslations('admin.m2.tray');
  const tf = t as unknown as (k: string, v?: Record<string, unknown>) => string;
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');
  const run = useMutation({
    mutationFn: (row: TrayRow) => (row.action ? runTrayAction(row.action) : Promise.resolve()),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: PRICING_TRAY_KEY });
      qc.invalidateQueries({ queryKey: ['link-exceptions'] });
      qc.invalidateQueries({ queryKey: ['catalog-sync-status'] });
    },
  });
  const has = (k: string) => (t as unknown as { has: (k: string) => boolean }).has(k);
  /** Frases SOLO aquí: el servidor manda códigos y datos (contrato §C). Faltante ⇒ «—», nunca un número inventado. */
  const rowTitle = (r: TrayRow) => tf(`row.${r.kind}`, {
    name: evStr(r.evidence, 'setName') ?? evStr(r.evidence, 'cardName') ?? t('unnamed'),
    n: evNum(r.evidence, 'n') ?? '—',
  });
  const reasonText = (r: TrayRow) => (!r.reasonCode ? null : has(`reason.${r.reasonCode}`) ? tf(`reason.${r.reasonCode}`) : tf('reasonUnknown', { code: r.reasonCode }));
  const actionText = (code: string) => (has(`action.${code}`) ? tf(`action.${code}`) : tf('actionUnknown', { code }));
  const tray = q.data;
  const quiet = tray ? [
    { k: 'promoRoute', n: tray.quiet.promoRoute },
    { k: 'notInProvider', n: tray.quiet.notInProvider },
    { k: 'noMarketWaiting', n: tray.quiet.noMarketWaiting },
    { k: 'casesNoStock', n: tray.quiet.casesNoStock },
  ].filter((x) => (x.n ?? 0) > 0) : [];

  return (
    <section aria-labelledby="pricing-tray-h" className="border border-ink p-4" data-testid="pricing-tray">
      <h2 id="pricing-tray-h" className="text-h3 font-bold">{t('title')}</h2>
      <p className="mt-1 text-sm text-muted">{t('lead')}</p>
      <div className="mt-3">
        <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => void q.refetch()} loading={<p role="status" className="text-sm text-muted" data-testid="tray-loading">{t('loading')}</p>}>
          {tray && tray.needsOwner.length === 0 && tray.moreCount === 0 && (
            <p role="status" className="text-sm" data-testid="tray-empty">{t('empty')}</p>
          )}
          {tray && tray.needsOwner.length > 0 && (
            <>
              <p className="text-sm font-medium" data-testid="tray-count">{t('count', { n: tray.needsOwner.length + tray.moreCount })}</p>
              <ul className="mt-2 divide-y divide-border" data-testid="tray-rows">
                {tray.needsOwner.map((r) => {
                  const pending = run.isPending && run.variables?.key === r.key;
                  const failed = run.isError && run.variables?.key === r.key;
                  return (
                    <li key={`${r.kind}:${r.key}`} className="py-2" data-testid="tray-row">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs uppercase tracking-wide text-muted">{tf(`kind.${r.kind}`)}</p>
                          <p className="break-words text-sm font-medium">{rowTitle(r)}</p>
                          {reasonText(r) && <p className="break-words text-xs text-muted" data-testid="tray-reason">{reasonText(r)}</p>}
                          {r.valueCents != null && <p className="text-xs text-muted">{formatMoneyCents(r.valueCents, locale)}</p>}
                        </div>
                        {r.action && r.action.method === 'GET' ? (
                          <Link href={r.action.path} className="inline-flex min-h-[44px] items-center border border-ink px-3 text-sm underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" aria-label={`${actionText(r.action.code)}: ${rowTitle(r)}`}>
                            {actionText(r.action.code)}
                          </Link>
                        ) : r.action ? (
                          <Button size="sm" variant="secondary" aria-label={`${actionText(r.action.code)}: ${rowTitle(r)}`} loading={pending} disabled={run.isPending} onClick={() => run.mutate(r)}>
                            {actionText(r.action.code)}
                          </Button>
                        ) : (
                          <span className="text-xs text-muted" data-testid="tray-info">{t('informative')}</span>
                        )}
                      </div>
                      {failed && <p role="alert" className="mt-1 border-l-2 border-danger pl-2 text-sm text-danger" data-testid="tray-action-error">{getError(run.error)}</p>}
                    </li>
                  );
                })}
              </ul>
              {tray.moreCount > 0 && <p className="mt-2 text-sm text-muted" data-testid="tray-more">{t('more', { n: tray.moreCount })}</p>}
            </>
          )}
          {tray && tray.needsOwner.length === 0 && tray.moreCount > 0 && <p className="text-sm text-muted" data-testid="tray-more">{t('more', { n: tray.moreCount })}</p>}
          {quiet.length > 0 && (
            <p className="mt-3 text-xs text-muted" data-testid="tray-quiet">
              {t('quietLead')} {quiet.map((x) => tf(`quiet.${x.k}`, { n: x.n })).join(' · ')}
            </p>
          )}
        </QueryState>
      </div>
    </section>
  );
}
