'use client';

import { useLocale, useTranslations } from 'next-intl';
import { formatDateTimeMx } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { SellPayoutMethod, SellRequestDTO } from '@/types/contract';

/**
 * §BUYLIST-PERSONA (vendedor): el dueño acordó con él la entrega en persona ⇒ no hay guía que imprimir.
 * ⛔ Sin dirección ni punto (el lugar y la hora son los que acordaron por mensaje) y sin cifras: solo el plazo del servidor.
 * Textos en `sellerFlujo.persona` (nunca en `buylist`, que viaja con la portada).
 */
export function SellerInPersonNote({ data }: { data: Pick<SellRequestDTO, 'personaDueAt'> & { payoutMethod?: SellPayoutMethod } }) {
  const t = useTranslations('sellerFlujo.persona');
  const tCredit = useTranslations('storeCredit.detail');
  const locale = useLocale() as AppLocale;
  return (
    <section className="gutter mt-6" data-testid="seller-in-person-note">
      <h2 className="eyebrow">{t('title')}</h2>
      <p className="mt-2 max-w-[62ch] text-sm leading-[1.7] text-text">{t('body')}</p>
      <p className="mt-2 max-w-[62ch] text-sm leading-[1.7] text-text">{data.payoutMethod === 'store_credit' ? tCredit('bringCredit') : t('bring')}</p>
      {data.personaDueAt && <p className="mt-2 text-sm text-muted">{t('due', { datetime: formatDateTimeMx(data.personaDueAt, locale) })}</p>}
    </section>
  );
}
