'use client';

import { useTranslations } from 'next-intl';
import { formatMoneyCents } from '@/lib/format';
import { energyBreakdown } from '@/lib/accessories';
import type { AppLocale } from '@/i18n/routing';
import type { CustomerOrderAccessoryLineDTO } from '@/types/contract';

type Translator = (key: string, values?: Record<string, string | number>) => string;

/**
 * §AC.12 / §AC-UX.13 + §BOVEDA-WA-ACC_3/_4: líneas de accesorios de un pedido. Bloque COMPARTIDO por el seguimiento del
 * invitado (`track`) y el detalle del cliente (`mirror.order`): `t` es el traductor del espacio que trae `accessories.*`.
 * Lo cobrado (`lineTotalBeforeDiscountCents ?? lineTotalCents`) lo manda el servidor; ⛔ sin costo ni ids internos.
 * Faltante y reembolso (`missingQty`, `missingRefund`) solo viajan en el pedido del cliente; el monto, solo con `refunded`.
 */
export function OrderAccessoryLines({
  lines,
  locale,
  t,
  testId,
}: {
  lines: CustomerOrderAccessoryLineDTO[];
  locale: AppLocale;
  t: Translator;
  testId: string;
}) {
  const ta = useTranslations('accessories');
  if (lines.length === 0) return null;
  return (
    <ul className="mt-2" data-testid={testId} aria-label={t('accessories.label')}>
      {lines.map((l) => {
        // 💰 §DSC I-3 (914): `lineTotalCents` es lo COBRADO; el renglón dice el exhibido del servidor (v1.110.3, DCO-F6).
        const total = formatMoneyCents(l.lineTotalBeforeDiscountCents ?? l.lineTotalCents, locale);
        const mr = l.missingRefund;
        return (
          <li key={l.id} data-line-id={l.id} data-qty={l.quantity} className="flex flex-col gap-1 border-b border-border py-4">
            <p className="text-[15px] text-text">
              {l.kind === 'energy_bundle'
                ? t('accessories.bundleLine', { deck: l.deckName ?? l.name, total })
                : t('accessories.line', { name: l.name, n: l.quantity, total })}
            </p>
            {l.components.length > 0 && <p className="font-mono text-xs text-muted">{energyBreakdown(l.components, ta)}</p>}
            {l.refundedQty > 0 && <p className="font-mono text-xs text-muted">{t('accessories.refunded', { k: l.refundedQty })}</p>}
            {(l.missingQty ?? 0) > 0 && (
              <p data-missing-qty={l.missingQty} className="font-mono text-xs font-medium text-accent">
                {t('accessories.missingQty', { n: l.missingQty ?? 0 })}
              </p>
            )}
            {mr && (
              <p data-refund-state={mr.state} className="font-mono text-xs text-muted">
                {mr.state === 'refunded' && typeof mr.refundCents === 'number'
                  ? t('accessories.missingRefund.refunded', { amount: formatMoneyCents(mr.refundCents, locale) })
                  : t(`accessories.missingRefund.${mr.state === 'refunded' ? 'closed' : mr.state}`)}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
