'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import type { CardLanguage, MasterSetVariantDTO } from '@/types/contract';

/**
 * §BUYLIST-ES-VISIBLE — UNA regla para «¿esta teja ofrece dos precios?». La usan los botones de la teja y la
 * pista «Toca el precio…» del set (M-4): si una dice sí, la otra también. Todas las cifras son del servidor.
 */
export function hasTwoPrices(quote: MasterSetVariantDTO['quote'], spanishEnabled: boolean | undefined): boolean {
  return (
    spanishEnabled === true &&
    quote?.spanishEligible === true &&
    quote.offers?.es != null &&
    quote.status !== 'precio_pendiente' &&
    quote.quotedPriceCents != null
  );
}

/** Dos botones Inglés / Español con su precio; sin idioma por defecto. El elegido (ya en el carrito) va relleno. */
export function QuoterPickButtons({
  name,
  finishLabel,
  enPrice,
  esPrice,
  selected,
  onAdd,
}: {
  name: string;
  finishLabel: string;
  enPrice: string;
  esPrice: string;
  selected: CardLanguage | null;
  onAdd: (language: CardLanguage) => void;
}) {
  const t = useTranslations('masterSet');
  const rows: { lang: CardLanguage; label: string; price: string; aria: string }[] = [
    {
      lang: 'en',
      label: t('quoterPickEn'),
      price: enPrice,
      aria: t('quoterPickAriaEn', { name, finish: finishLabel, price: enPrice }),
    },
    {
      lang: 'es',
      label: t('quoterPickEs'),
      price: esPrice,
      aria: t('quoterPickAriaEs', { name, finish: finishLabel, price: esPrice }),
    },
  ];
  return (
    <div className="flex flex-col gap-px" role="group" aria-label={name}>
      {rows.map((r) => (
        <Button
          key={r.lang}
          variant={selected === r.lang ? 'primary' : 'secondary'}
          size="sm"
          className="w-full justify-between gap-1 !px-2 !tracking-normal"
          aria-pressed={selected === r.lang}
          onClick={() => onAdd(r.lang)}
          aria-label={r.aria}
        >
          <span>{r.label}</span>
          <span className="whitespace-nowrap font-mono text-[11px] tabular-nums">{r.price} +</span>
        </Button>
      ))}
    </div>
  );
}
