'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { PICKING_SUMMARY_KEY, usePickingSummary } from '@/hooks/usePickingSummary';
import { Button } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { ManualRefundDTO } from '@/types/contract';
import { MANUAL_REFUNDS_KEY } from '../manual-refunds/ManualRefundsView';
import { WithdrawalDeliveredRefundDialog } from './WithdrawalDeliveredRefundDialog';
import { SuperAdminOnly } from '@/components/domain/SuperAdminOnly';
import { cn } from '@/lib/cn';
import { ManualCreditSplit } from '@/components/domain/store-credit/OrderCredit';
import { Link } from '@/i18n/navigation';
import { ManualRefundsView } from '../manual-refunds/ManualRefundsView';
import { OperatorRefundsView } from './OperatorRefundsView';
import { SpeiExcessView } from './SpeiExcessView';
import { REFUNDS_TABS, type RefundsTab } from './tabs';

/**
 * **«Reembolsos»** (`DESIGN_SYSTEM §37.20`, HECHOS 2026-10-02): UNA entrada de menú, dos cubetas como pestañas de
 * página — mismo patrón que `/admin/m4` (`M4View`: `replaceState`, la pestaña por defecto **borra** `tab`, flechas,
 * conteo dentro del nombre accesible).
 *
 * - **«Transferencias SPEI»** (`spei`, por defecto): la lista de §37.9a tal cual. Su contador es
 *   `summary.manualRefundsPending` — **la misma fuente que el badge del menú** (⛔ un segundo cálculo).
 * - **«Reembolsos de operadores»** (`operadores`): la vista de §37.11b tal cual. **Sin contador**: es vigilancia.
 *
 * `SuperAdminOnly` envuelve la página ENTERA: al operador no se le pinta ni el `tablist` (S6). Solo se monta la
 * cubeta activa. ⛔ No se comparten filtros entre cubetas: son dos dineros distintos.
 */
export function RefundsView({ initialTab = 'spei', customerUserId }: { initialTab?: RefundsTab; customerUserId?: string }) {
  return (
    <SuperAdminOnly>
      <RefundsTabs initialTab={initialTab} customerUserId={customerUserId} />
    </SuperAdminOnly>
  );
}

function RefundsTabs({ initialTab, customerUserId }: { initialTab: RefundsTab; customerUserId?: string }) {
  const tModules = useTranslations('admin.modules'); // §37.2a-2: h1 = rótulo del menú (candado P66-2)
  const t = useTranslations('admin.refundsPage');
  const summary = usePickingSummary();
  const [tab, setTab] = useState<RefundsTab>(initialTab);
  const tabRefs = useRef<Record<RefundsTab, HTMLButtonElement | null>>({ spei: null, operadores: null, saldos: null });
  const tw = useTranslations('admin.refundsPage.withdrawalDelivered');
  const tCredit = useTranslations('storeCredit.admin.refund');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  // §60.4 — «Devolver una carta de un retiro entregado» (PNL-3).
  const [wdOpen, setWdOpen] = useState(false);
  const [wdDone, setWdDone] = useState<ManualRefundDTO | null>(null);

  const selectTab = useCallback((next: RefundsTab) => {
    setTab(next);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (next === REFUNDS_TABS[0]) url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }, []);

  function onTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, current: RefundsTab) {
    const idx = REFUNDS_TABS.indexOf(current);
    let next: RefundsTab | null = null;
    if (e.key === 'ArrowRight') next = REFUNDS_TABS[(idx + 1) % REFUNDS_TABS.length];
    else if (e.key === 'ArrowLeft') next = REFUNDS_TABS[(idx - 1 + REFUNDS_TABS.length) % REFUNDS_TABS.length];
    else if (e.key === 'Home') next = REFUNDS_TABS[0];
    else if (e.key === 'End') next = REFUNDS_TABS[REFUNDS_TABS.length - 1];
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  }

  useEffect(() => {
    if (initialTab !== REFUNDS_TABS[0]) tabRefs.current[initialTab]?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // `null` (operador) o `0` ⇒ sin número, igual que el badge del menú.
  const speiPending = summary.data?.manualRefundsPending ?? 0;
  const label = (key: RefundsTab) => (key === 'spei' ? t('tabs.spei') : key === 'saldos' ? t('tabs.saldos') : t('tabs.operators'));
  const accessibleName = (key: RefundsTab) =>
    key === 'spei' && speiPending > 0 ? `${t('tabs.spei')}, ${t('tabs.speiCount', { count: speiPending })}` : label(key);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-h1 font-bold">{tModules('refunds')}</h1>
        <p className="text-sm text-muted">{t('hint')}</p>
        {/* §40.6: «por revisar» NO es una tercera cubeta (son pedidos, viven en «Ventas»). Sin número. */}
        <Link href="/admin/m3?refundReview=pending" className="text-sm text-text underline underline-offset-4 hover:text-accent" data-testid="refunds-review-link">
          {t('reviewLink')}
        </Link>
        <div className="mt-2">
          <Button variant="secondary" size="sm" onClick={() => setWdOpen(true)} data-testid="refunds-withdrawal-delivered-cta">
            {tw('cta')}
          </Button>
        </div>
      </div>

      {customerUserId && (
        <div className="flex flex-wrap items-center gap-3 border border-border bg-surface-2 px-3 py-2 text-sm" data-testid="refunds-customer-filter">
          <span>{t('customerFilter')}</span>
          <Link href="/admin/refunds" className="text-accent underline underline-offset-2" data-testid="refunds-customer-filter-clear">
            {t('customerFilterClear')}
          </Link>
        </div>
      )}

      {wdDone && (
        <Banner key={wdDone.id} variant="info" role="status" dismissible>
          <p className="text-sm text-text" data-testid="refunds-withdrawal-delivered-done">
            {wdDone.creditCents && wdDone.transferCents === 0
              ? tCredit('allCredit', {
                  amount: formatMoneyCents(wdDone.creditCents, locale),
                  customer: wdDone.beneficiaryName?.trim() || wdDone.customer.fullName?.trim() || wdDone.customer.email,
                })
              : tw('done', {
                  // §CREDITO-TIENDA: lo que de verdad se transfiere; la parte de crédito se dice abajo.
                  amount: formatMoneyCents(wdDone.transferCents ?? wdDone.amountCents, locale),
                  customer: wdDone.beneficiaryName?.trim() || wdDone.customer.fullName?.trim() || wdDone.customer.email,
                  clabe: wdDone.clabeOnFile ? 'yes' : 'no',
                })}
          </p>
          <ManualCreditSplit m={wdDone} />
          <Link href={`/admin/manual-refunds/${wdDone.id}`} className="text-sm text-text underline underline-offset-4 hover:text-accent">
            {tw('viewTransfer')}
          </Link>
        </Banner>
      )}

      <div className="flex gap-5 overflow-x-auto border-b border-border" role="tablist" aria-label={tModules('refunds')}>
        {REFUNDS_TABS.map((key) => {
          const active = tab === key;
          return (
            <button
              key={key}
              ref={(el) => {
                tabRefs.current[key] = el;
              }}
              type="button"
              role="tab"
              id={`refunds-tab-${key}`}
              aria-selected={active}
              aria-controls={`refunds-panel-${key}`}
              aria-label={accessibleName(key)}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(key)}
              onKeyDown={(e) => onTabKeyDown(e, key)}
              className={cn(
                '-mb-px inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap border-b-2 px-1 text-sm',
                active ? 'border-text text-text' : 'border-transparent text-muted hover:text-text',
              )}
            >
              <span>{label(key)}</span>
              {key === 'spei' && speiPending > 0 && (
                <span aria-hidden data-testid="refunds-tab-badge-spei" className="tabular font-mono text-[11px] text-muted">
                  {speiPending}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`refunds-panel-${tab}`} aria-labelledby={`refunds-tab-${tab}`}>
        {tab === 'spei' && <ManualRefundsView customerUserId={customerUserId} />}
        {tab === 'operadores' && <OperatorRefundsView customerUserId={customerUserId} />}
        {tab === 'saldos' && <SpeiExcessView />}
      </div>

      <WithdrawalDeliveredRefundDialog
        open={wdOpen}
        onClose={() => setWdOpen(false)}
        onDone={(m) => {
          setWdOpen(false);
          setWdDone(m);
          selectTab('spei');
          void qc.invalidateQueries({ queryKey: MANUAL_REFUNDS_KEY });
          void qc.invalidateQueries({ queryKey: PICKING_SUMMARY_KEY });
        }}
      />
    </div>
  );
}
