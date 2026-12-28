'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents, formatSignedMoneyCents } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { PnlCardShowDTO, PnlDTO } from '@/types/contract';

/**
 * §CARDSHOW-BOLETOS E4 (CSB-65/66; `API_CONTRACT_CARDSHOW_E4_FINANZAS.md` §5, textos de `DECISIONES.md` §CARDSHOW-E4).
 * El Card Show en Finanzas. ⛔ Aquí no se suma ni se resta: cada cifra es la que manda el servidor (las condiciones solo
 * deciden qué se pinta). ⛔ Ningún enganche de la fórmula de la tienda (`pnl-line`/`pnl-amount`, UX-PNL-1): el Card Show
 * NO está dentro del «Resultado neto».
 */

function Row({ label, value, deduct, add, total, subtotal }: { label: string; value: string; deduct?: boolean; add?: boolean; total?: boolean; subtotal?: boolean }) {
  const t = useTranslations('admin.m7');
  return (
    <div
      data-testid="cardshow-row"
      {...(deduct || add ? { 'data-sign': add ? '+' : '−' } : {})}
      className={cn(
        'flex items-start justify-between gap-3 py-1.5 text-sm',
        subtotal && 'border-t border-dashed border-border font-medium',
        total && 'border-t-2 border-border-strong pt-3 font-semibold',
      )}
    >
      <span className="flex min-w-0 flex-1 items-start gap-2">
        <span aria-hidden="true" className={cn('w-4 shrink-0 tabular font-semibold', add ? 'text-text' : 'text-danger')}>
          {add ? '+' : deduct ? '−' : ''}
        </span>
        {deduct && <span className="sr-only">{t('pnl.signSubtracts')}</span>}
        {add && <span className="sr-only">{t('pnl.signAdds')}</span>}
        <span data-testid="cardshow-label" className={subtotal || total ? 'text-text' : 'text-muted'}>{label}</span>
      </span>
      <span data-testid="cardshow-amount" className={cn('tabular', deduct ? 'text-danger' : 'text-text', !total && !subtotal && 'font-medium')}>
        {value}
      </span>
    </div>
  );
}

/** La sección visible de la pestaña del informe. Sin `data` (servidor sin E4, o aún cargando) no pinta nada. */
export function CardShowSection({ data }: { data?: PnlCardShowDTO }) {
  const t = useTranslations('admin.m7.cardShow');
  const locale = useLocale() as AppLocale;
  if (!data) return null;
  const money = (cents: number) => formatSignedMoneyCents(cents, locale);
  const empty = Object.values(data).every((v) => v === 0);
  const estimated = data.cardFeeEstimatedOrders > 0;
  return (
    <section data-testid="cardshow-section" aria-labelledby="cardshow-title" className="flex flex-col gap-3">
      <h2 id="cardshow-title" className="text-h2 font-semibold">{t('title')}</h2>
      {empty ? (
        <p data-testid="cardshow-empty" className="text-sm text-muted">{t('empty')}</p>
      ) : (
        <>
          <p className="text-sm text-muted">{t('intro')}</p>
          <div className="flex flex-col border border-border bg-surface p-5">
            <Row label={t('rows.tickets')} value={money(data.ticketsCardCents)} />
            {data.ticketsCashCents !== 0 && <Row label={t('rows.ticketsCash')} value={money(data.ticketsCashCents)} />}
            <Row label={t('rows.pass')} value={money(data.passCents)} />
            <Row label={t('rows.tables')} value={money(data.tablesCents)} />
            <Row label={t('rows.sponsorships')} value={money(data.sponsorshipsCents)} />
            <Row deduct label={t('rows.refunds')} value={money(data.refundsCents)} />
            {data.shortfallCents !== 0 && <Row deduct label={t('rows.shortfall')} value={money(data.shortfallCents)} />}
            <Row subtotal label={t('rows.gross')} value={money(data.grossCents)} />
            {/* IVA negativo (devoluciones): «+», otro rótulo y el monto sin signo — no es una cuenta (DECISIONES). */}
            {data.ivaCents < 0 ? (
              <Row add label={t('rows.ivaRefunded')} value={formatMoneyCents(Math.abs(data.ivaCents), locale)} />
            ) : (
              <Row deduct label={t('rows.iva')} value={money(data.ivaCents)} />
            )}
            <Row subtotal label={t('rows.income')} value={money(data.incomeCents)} />
            <Row deduct label={t('rows.expenses')} value={money(data.expensesCents)} />
            <Row deduct label={t('rows.fee')} value={`${estimated ? '~' : ''}${money(data.cardFeeCents)}`} />
            {estimated && (
              <p data-testid="cardshow-fee-estimated" className="pb-1.5 pl-6 text-xs text-muted">
                {t('feeEstimated', { count: data.cardFeeEstimatedOrders, amount: money(data.cardFeeEstimatedCents) })}
              </p>
            )}
            <Row total label={t('rows.result')} value={money(data.resultCents)} />
            {data.resultCents < 0 && (
              <p data-testid="cardshow-negative" className="pt-1 text-xs text-danger">{t('negative')}</p>
            )}
          </div>
          <p data-testid="cardshow-scope" className="text-xs text-muted">{t('scope')}</p>
        </>
      )}
    </section>
  );
}

/** Los dos renglones bajo el «Resultado neto» de la tienda (sin columnas de comparación: `previous` no trae Card Show). */
export function CardShowStatement({ data, total }: { data?: PnlCardShowDTO; total?: PnlDTO['withCardShow'] }) {
  const t = useTranslations('admin.m7.cardShow');
  const locale = useLocale() as AppLocale;
  if (!data) return null;
  const tone = (cents: number) => (cents < 0 ? 'text-danger' : 'text-text');
  return (
    <div data-testid="pnl-cardshow-block" className="flex flex-col gap-1 border-t border-dashed border-border pt-2">
      <div data-testid="pnl-cardshow-result" className="flex items-start justify-between gap-3 text-sm">
        <span className="min-w-0 flex-1 text-muted">{t('statementResult')}</span>
        <span className={cn('tabular font-medium', tone(data.resultCents))}>{formatSignedMoneyCents(data.resultCents, locale)}</span>
      </div>
      {total && (
        <div data-testid="pnl-cardshow-total" className="flex items-start justify-between gap-3 text-sm font-semibold">
          <span className="min-w-0 flex-1 text-text">{t('statementTotal')}</span>
          <span className={cn('tabular', tone(total.contributionCents))}>{formatSignedMoneyCents(total.contributionCents, locale)}</span>
        </div>
      )}
      <p className="text-xs text-muted">{t('statementHelp')}</p>
    </div>
  );
}

/** Nota bajo el IVA informativo: el total de ese bloque ya trae el IVA del Card Show. Solo si no es 0. */
export function CardShowIvaNote({ data }: { data?: PnlCardShowDTO }) {
  const t = useTranslations('admin.m7.cardShow');
  const locale = useLocale() as AppLocale;
  if (!data || data.ivaCents === 0) return null;
  return (
    <p data-testid="pnl-cardshow-iva-note" className="text-xs text-muted">
      {t(data.ivaCents < 0 ? 'ivaNoteNegative' : 'ivaNote', { amount: formatMoneyCents(Math.abs(data.ivaCents), locale) })}
    </p>
  );
}
