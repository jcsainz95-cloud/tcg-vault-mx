'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { QueryState } from '@/components/ui/QueryState';
import { getCsSales, type CsMoney, type CsSales } from '@/lib/api/card-show-sales';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { H3, shortDate, Td, Th } from './shared';

/**
 * «Ventas» (§CARDSHOW-BOLETOS §11). El dueño no es contador: cada cifra dice qué es. ⛔ Aquí no se suma ni se resta: todo
 * sale tal cual del servidor. El Pase anual va aparte y NO cuenta en el evento.
 */
export function SalesTab({ eventId }: { eventId: string }) {
  const t = useTranslations('admin.csx.sales');
  const q = useQuery({ queryKey: ['cs-sales', eventId], queryFn: () => getCsSales(eventId), retry: false });
  return (
    <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()} loading={<p role="status" className="text-sm text-muted">{t('loading')}</p>}>
      {q.data && <Body s={q.data} />}
    </QueryState>
  );
}

function Body({ s }: { s: CsSales }) {
  const t = useTranslations('admin.csx.sales');
  const locale = useLocale() as AppLocale;
  const money = (c: number) => formatMoneyCents(c, locale);
  const e = s.totals;
  const sold = e.early.qty > 0 || e.day.qty > 0 || e.grossCents > 0 || e.pendingCents > 0;
  const qty = (n: number, cents: number) => t('qtyMoney', { n: String(n), amount: money(cents) });
  return (
    <div className="flex flex-col gap-8">
      <section data-testid="cs-sales-event" className="flex flex-col gap-4">
        <H3 first>{t('eventTitle')}</H3>
        {!sold ? (
          <p className="text-sm text-muted">{t('empty')}</p>
        ) : (
          <>
            <MoneyList m={e} money={money} />
            <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
              <div><dt className="text-muted">{t('early')}</dt><dd className="tabular">{qty(e.early.qty, e.early.cents)}</dd></div>
              <div><dt className="text-muted">{t('dayTier')}</dt><dd className="tabular">{qty(e.day.qty, e.day.cents)}</dd></div>
            </dl>
          </>
        )}
      </section>

      {sold && s.days.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <H3 first><span id="cs-sales-days">{t('daysTitle')}</span></H3>
          <p className="text-sm text-muted">{t('daysNote')}</p>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="cs-sales-days">
            <table aria-labelledby="cs-sales-days" className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border-strong">
                  <Th>{t('col.date')}</Th><Th right>{t('col.valid')}</Th><Th right>{t('col.reserved')}</Th><Th right>{t('col.left')}</Th><Th right>{t('col.early')}</Th><Th right>{t('col.day')}</Th>
                </tr>
              </thead>
              <tbody>
                {s.days.map((d) => (
                  <tr key={d.dayId} className="border-b border-border">
                    <Td>{shortDate(d.date, locale)}</Td>
                    <Td right>{d.valid}</Td>
                    <Td right>{d.reserved}</Td>
                    <Td right>{d.capacity === null || d.left === null ? t('noCapacity') : t('leftOf', { left: String(d.left), capacity: String(d.capacity) })}</Td>
                    <Td right>{qty(d.early.qty, d.early.cents)}</Td>
                    <Td right>{qty(d.day.qty, d.day.cents)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {s.pass && (
        <section data-testid="cs-sales-pass" className="flex flex-col gap-4 border border-border bg-surface-2 p-4">
          <H3 first>{t('passTitle', { year: String(s.pass.year) })}</H3>
          <p className="border-l-2 border-accent pl-3 text-sm font-medium text-text">{t('passNotAdded')}</p>
          <ul className="flex flex-col gap-1 text-sm tabular">
            <li>{t('passQty', { n: String(s.pass.qty) })}</li>
            <li>{t('passValid', { n: String(s.pass.valid) })}</li>
            <li>{t('passReserved', { n: String(s.pass.reserved) })}</li>
            <li>{t('passLeft', { left: String(s.pass.left), capacity: String(s.pass.capacity) })}</li>
          </ul>
          <MoneyList m={s.pass} money={money} />
        </section>
      )}
    </div>
  );
}

const FIGURES = [
  ['gross', 'grossCents'], ['card', 'cardCents'], ['cash', 'cashCents'], ['refunded', 'refundedCents'],
  ['disputed', 'disputedCents'], ['net', 'netCents'], ['fee', 'feeCents'], ['pending', 'pendingCents'],
] as const;

function MoneyList({ m, money }: { m: CsMoney; money: (c: number) => string }) {
  const t = useTranslations('admin.csx.sales');
  return (
    <dl className="border-t border-border">
      {FIGURES.map(([key, field]) => (
        <div key={key} data-testid={`cs-money-${key}`} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-border py-3">
          <dt className="min-w-0 flex-1 basis-56">
            <span className="block text-sm font-medium text-text">{t(`money.${key}`)}</span>
            <span className="block text-sm text-muted">{t(`what.${key}`)}</span>
          </dt>
          <dd className="m-0 flex flex-col items-end gap-1">
            <span className="font-serif text-xl tabular text-text">{money(m[field])}</span>
            {key === 'fee' && m.feeMissing > 0 && <span className="border-l-2 border-accent pl-2 text-sm text-text">{t('feeMissing', { n: String(m.feeMissing) })}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
