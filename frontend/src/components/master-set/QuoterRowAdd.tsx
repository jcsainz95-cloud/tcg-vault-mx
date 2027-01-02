'use client';

import { useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { formatMoneyCents } from '@/lib/format';
import { CreditQuoteLine } from '@/components/domain/store-credit/CreditQuoteLine';
import type { AppLocale } from '@/i18n/routing';
import type {
  CardDTO,
  CardLanguage,
  Finish,
  MasterSetCardCellDTO,
  MasterSetVariantDTO,
} from '@/types/contract';
import { hasTwoPrices, QuoterPickButtons } from './QuoterPickButtons';

/** §BUYLIST-AGREGAR-FILA AF-7: tiempo en que un segundo toque se toma por rebote del primero. */
export const ROW_ADD_LOCK_MS = 400;

/**
 * Lo que el carrito de venta (dueño: BuylistView/useSellCart) le presta a la fila. `onAdd` ES `addFromMasterSet`:
 * la fila no arma la línea ni calcula dinero (AF-1); `qtyOf`/`onRemove` leen y tocan la lista existente (AF-7).
 */
export interface RowSell {
  onAdd: (
    cell: MasterSetCardCellDTO,
    variant: MasterSetVariantDTO,
    setPtcgoCode: string | null,
    language?: CardLanguage,
  ) => void;
  spanishEnabled?: boolean;
  qtyOf: (cardId: string, finish: Finish, language: CardLanguage) => number;
  onRemove: (cardId: string, finish: Finish, language: CardLanguage) => void;
}

/** Un acabado ya cotizado (status cotizada y centavos > 0, regla de BC-12): lo único que da botón. */
export interface RowFinishQuote {
  finish: Finish;
  quote: NonNullable<MasterSetVariantDTO['quote']>;
}

/** Celda mínima que `addFromMasterSet` lee (cardId, name, number, imageSmallUrl); el resto no se usa. */
function cellOfCard(card: CardDTO): MasterSetCardCellDTO {
  return {
    cardId: card.id,
    number: card.number,
    name: card.name,
    imageSmallUrl: card.imageSmallUrl,
    availableFinishes: card.availableFinishes,
    countsByFinish: [],
    totalCount: 0,
    isSecretRare: false,
    expectedVariantCount: 0,
    coveredVariantCount: 0,
    variants: [],
  } as MasterSetCardCellDTO;
}

/**
 * Botones «Agregar» de UNA fila del buscador (AF-2..AF-7). Son hermanos de la zona táctil de la fila, nunca hijos.
 * Cada botón mide ≥ 44 px (los de `Button size="sm"` lo cumplen en móvil; aquí se fuerza también en escritorio).
 */
export function QuoterRowAdd({
  card,
  setPtcgoCode,
  finishes,
  sell,
}: {
  card: CardDTO;
  setPtcgoCode: string | null;
  finishes: RowFinishQuote[];
  sell: RowSell;
}) {
  const t = useTranslations('masterSet');
  const tFinish = useTranslations('finish');
  const locale = useLocale() as AppLocale;
  const lastTap = useRef(new Map<string, number>());
  const wraps = useRef(new Map<string, HTMLDivElement | null>());
  const [live, setLive] = useState('');
  if (finishes.length === 0) return null;
  const multi = finishes.length > 1;
  const money = (c: number) => formatMoneyCents(c, locale);

  const add = (f: RowFinishQuote, language: CardLanguage, explicit: boolean) => {
    const key = `${f.finish}:${language}`;
    const now = Date.now();
    const prev = lastTap.current.get(key);
    if (prev != null && now - prev < ROW_ADD_LOCK_MS) return; // un doble toque = 1 alta
    lastTap.current.set(key, now);
    sell.onAdd(cellOfCard(card), { finish: f.finish, count: 0, covered: true, quote: f.quote }, setPtcgoCode, explicit ? language : undefined);
    setLive(t('rowAddedLive', { name: card.name, finish: tFinish(f.finish) }));
  };

  const remove = (f: RowFinishQuote, language: CardLanguage) => {
    // El foco pasa al botón de agregar ANTES de quitar «Quitar» del DOM: nunca se pierde.
    const wrap = wraps.current.get(f.finish);
    const target = wrap?.querySelector<HTMLButtonElement>(`[data-add="${language}"]`)
      ?? wrap?.querySelectorAll<HTMLButtonElement>('[role="group"] button')[language === 'en' ? 0 : 1];
    target?.focus();
    sell.onRemove(card.id, f.finish, language);
    setLive(t('rowRemovedLive', { name: card.name, finish: tFinish(f.finish) }));
  };

  const removeButton = (f: RowFinishQuote, language: CardLanguage) => (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      className="min-w-[44px] sm:min-h-[44px]"
      data-testid="row-remove"
      aria-label={t('rowRemoveAria', { name: card.name, finish: tFinish(f.finish) })}
      onClick={() => remove(f, language)}
    >
      {t('rowRemove')}
    </Button>
  );

  return (
    <div className="flex flex-col gap-2 pb-2 pl-[52px]" data-testid="card-search-add">
      <p role="status" className="sr-only">{live}</p>
      {finishes.map((f) => {
        const finishLabel = tFinish(f.finish);
        const enCents = f.quote.quotedPriceCents as number;
        const two = hasTwoPrices(f.quote, sell.spanishEnabled);
        const enQty = sell.qtyOf(card.id, f.finish, 'en');
        const esQty = two ? sell.qtyOf(card.id, f.finish, 'es') : 0;
        const wrapRef = (el: HTMLDivElement | null) => {
          wraps.current.set(f.finish, el);
        };
        if (two) {
          const esCents = f.quote.offers?.es as number;
          return (
            <div key={f.finish} ref={wrapRef} className="flex flex-col items-start gap-1" data-finish={f.finish}>
              {multi && <span className="font-mono text-[11px] uppercase tracking-label text-muted">{finishLabel}</span>}
              <QuoterPickButtons
                name={card.name}
                finishLabel={finishLabel}
                enPrice={money(enCents)}
                esPrice={money(esCents)}
                selected={esQty > 0 ? 'es' : enQty > 0 ? 'en' : null}
                onAdd={(lang) => add(f, lang, true)}
              />
              {([['en', enQty], ['es', esQty]] as [CardLanguage, number][])
                .filter(([, n]) => n > 0)
                .map(([lang, n]) => (
                  <div key={lang} className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-success" data-testid="row-in-list">
                      {t('rowInListLang', { lang: t(lang === 'en' ? 'quoterPickEn' : 'quoterPickEs'), n })}
                    </span>
                    {removeButton(f, lang)}
                  </div>
                ))}
            </div>
          );
        }
        const price = money(enCents);
        const label = enQty > 0
          ? multi ? `${finishLabel} · ${t('rowInList', { n: enQty })}` : t('rowInList', { n: enQty })
          : multi ? t('rowFinishButton', { finish: finishLabel, price }) : t('rowAdd');
        return (
          <div key={f.finish} ref={wrapRef} className="flex flex-wrap items-center gap-2" data-finish={f.finish}>
            <Button
              variant={enQty > 0 ? 'primary' : 'secondary'}
              size="sm"
              type="button"
              className="min-w-[44px] sm:min-h-[44px]"
              data-add="en"
              data-testid="row-add"
              aria-label={
                enQty > 0
                  ? t('rowInListAria', { name: card.name, finish: finishLabel, n: enQty, price })
                  : t('rowAddAria', { name: card.name, finish: finishLabel, price })
              }
              onClick={() => add(f, 'en', false)}
            >
              {multi && enQty === 0 && <span aria-hidden="true">+ </span>}
              {label}
            </Button>
            {enQty > 0 && removeButton(f, 'en')}
            <CreditQuoteLine cents={f.quote.creditPriceCents} />
          </div>
        );
      })}
    </div>
  );
}
