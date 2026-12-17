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
const evNum = (e: Record<string, unknown>, k: string): number | null => (typeof e[k] === 'number' && Number.isFinite(e[k]) ? (e[k] as number) : null);
const KNOWN_KINDS = ['group_confirm', 'high_value_veto', 'unlinked_on_sale'];
const KNOWN_ACTIONS = ['confirm_group', 'accept_candidate', 'keep', 'manual_price', 'update_set', 'open_inventory', 'open_exceptions', 'finish_review'];
const KNOWN_REASONS = ['shadow_pass', 'g1_no_product', 'g1_coverage', 'g1_split', 'g2_name_number', 'g3_date', 'g3_tie', 'g4_competitor', 'g4_collisions', 'no_candidates', 'finish_mismatch', 'price_mismatch', 'high_value', 'unlinked_with_pieces'];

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
  const tray = q.data;
  /** Frases SOLO aquí: el servidor manda códigos y datos (contrato §C). Código fuera de la lista ⇒ genérico + código. */
  const known = (list: string[], c: string) => list.includes(c);
  const kindText = (r: TrayRow) => (known(KNOWN_KINDS, r.kind) ? tf(`kind.${r.kind}`) : t('kindUnknown'));
  const rowTitle = (r: TrayRow) => (known(KNOWN_KINDS, r.kind) ? (evStr(r.evidence, 'setName') ?? t('unnamed')) : tf('titleUnknown', { code: r.kind }));
  const detailText = (r: TrayRow) => {
    const e = r.evidence;
    const parts: string[] = [];
    if (r.kind === 'unlinked_on_sale') {
      const u = evNum(e, 'unlinked'), tot = evNum(e, 'total'), pcs = evNum(e, 'pieces');
      if (u != null) parts.push(tot != null ? t('detail.unlinkedOf', { unlinked: u, total: tot }) : t('detail.unlinked', { unlinked: u }));
      if (pcs != null) parts.push(t('detail.pieces', { n: pcs }));
    } else if (known(KNOWN_KINDS, r.kind)) {
      const c = evNum(e, 'cards'), u = evNum(e, 'unlinked');
      if (c != null) parts.push(t('detail.cards', { n: c }));
      if (u != null) parts.push(t('detail.unlinked', { unlinked: u }));
      const pcs = evNum(e, 'pieces');
      if (pcs != null) parts.push(t('detail.pieces', { n: pcs }));
      const g = evStr(e, 'groupName');
      if (g) parts.push(t('detail.suggested', { name: g }));
    }
    return parts.join(' · ');
  };
  /** Empate (`g3_tie`): los candidatos de `evidence.candidates` (nombre y fecha) para que el dueño sepa entre cuáles elegir. */
  const candidatesOf = (r: TrayRow): string[] => {
    const c = r.evidence.candidates;
    if (r.reasonCode !== 'g3_tie' || !Array.isArray(c)) return [];
    return c.flatMap((x) => {
      const o = x && typeof x === 'object' ? (x as Record<string, unknown>) : {};
      const name = evStr(o, 'name');
      if (!name) return [];
      const d = evStr(o, 'publishedOn');
      return [d ? t('candidate', { name, date: d.slice(0, 10) }) : name];
    });
  };
  const reasonText = (r: TrayRow) => (!r.reasonCode ? null : known(KNOWN_REASONS, r.reasonCode) ? tf(`reason.${r.reasonCode}`) : tf('reasonUnknown', { code: r.reasonCode }));
  const actionText = (code: string) => (known(KNOWN_ACTIONS, code) ? tf(`action.${code}`) : tf('actionUnknown', { code }));
  const resolved = tray ? Object.entries(tray.autoResolved).filter(([, n]) => n > 0).map(([k, n]) => tf(`resolved.${k}`, { n })) : [];
  if (tray && tray.quiet.setsFullyLinked && tray.quiet.setsFullyLinked > 0) resolved.push(tf('resolved.setsFullyLinked', { n: tray.quiet.setsFullyLinked }));
  const quiet = tray ? [
    { k: 'promoRoute', n: tray.quiet.promoRoute },
    { k: 'notInProvider', n: tray.quiet.notInProvider },
    { k: 'noMarketWaiting', n: tray.quiet.noMarketWaiting },
    { k: 'casesNoStock', n: tray.quiet.casesNoStock },
    { k: 'groupsNoStock', n: tray.quiet.groupsNoStock },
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
                          <p className="text-xs uppercase tracking-wide text-muted">{kindText(r)}</p>
                          <p className="break-words text-sm font-medium">{rowTitle(r)}</p>
                          {detailText(r) && <p className="break-words text-xs text-muted" data-testid="tray-detail">{detailText(r)}</p>}
                          {reasonText(r) && <p className="break-words text-xs text-muted" data-testid="tray-reason">{reasonText(r)}</p>}
                          {candidatesOf(r).length > 0 && (
                            <ul className="mt-1 list-disc pl-4 text-xs text-muted" data-testid="tray-candidates" aria-label={t('candidatesLabel')}>
                              {candidatesOf(r).map((c) => <li key={c} className="break-words">{c}</li>)}
                            </ul>
                          )}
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
          {resolved.length > 0 && (
            <p className="mt-3 text-xs text-muted" data-testid="tray-resolved">{t('resolvedLead')} {resolved.join(' · ')}</p>
          )}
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
