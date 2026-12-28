'use client';

import { useTranslations } from 'next-intl';
import type { AdminSellItemDTO, BuylistPatternDTO, BuylistStampDTO, CardLanguage, SellRequestStatus } from '@/types/contract';
import { usePatternLabel } from '@/components/domain/PatternText';
import { versionNames, withRef, type LineVersion } from '@/lib/buylist-version';
import { cn } from '@/lib/cn';

/**
 * §BUYLIST-ES F3 (§4.1) · «Idioma recibido: Inglés | Español» por línea, en la mesa de recepción. SIN default (M3, §4.7): arranca vacío y aprobar/ajustar/bajar
 * quedan deshabilitados hasta que el staff toque una opción (tocar «declarado» cuenta). Un toque, objetivo táctil ≥ 44 px, foco visible, radios 0. ⛔ No calcula dinero: solo
 * elige qué versión se manda a `PATCH …/decision` (`receivedLanguage`); el servidor decide si baja, sube o paga igual.
 */
export interface ReceivedPick {
  language: CardLanguage;
  /**
   * §BUYLIST-ES F4 (§4.1): `null` = normal, número = esa liga; `undefined` = la carta no tiene liga que elegir (la dimensión
   * «Versión» no existe y NO se manda `receivedProductId`, para no convertir una promo/deck_exclusive declarada en «normal»).
   */
  productId?: number | null;
}

/**
 * §MESA-VERSION «Señales (b)» · línea REAPARECIDA: se marcó «No llegó», la solicitud sigue en recepción y nadie la recogió ni
 * resolvió. Se trata como no vista (hay que elegir qué llegó, aunque haya versión escrita). Solo campos del DTO admin.
 */
export function isReappearedLine(
  requestStatus: SellRequestStatus,
  item: Pick<AdminSellItemDTO, 'itemStatus' | 'rejectionCode' | 'offerDecision' | 'revision' | 'pickup'>,
): boolean {
  return (
    (requestStatus === 'recibida' || requestStatus === 'verificacion') &&
    item.itemStatus === 'rechazada' &&
    item.rejectionCode === 'not_received' &&
    item.offerDecision === 'buy' &&
    (item.revision == null || item.revision.state === 'cancelled') &&
    item.pickup == null
  );
}

/** Ligas que ofrece el selector «Versión»: las de `versions[]` (valoradas al cotizar) y la declarada. Vacío ⇒ sin fila de versión. */
export type StampChoice = BuylistStampDTO & { pattern?: BuylistPatternDTO };
export function stampChoices(item: Pick<AdminSellItemDTO, 'versions' | 'versionOptions' | 'stamp' | 'pattern'>): StampChoice[] {
  const out = new Map<number, StampChoice>();
  if (item.stamp) out.set(item.stamp.productId, item.stamp);
  // §BALL: una versión con patrón (Poké Ball…) se elige igual que una liga: por su `productId`.
  const asChoice = (p: BuylistPatternDTO): StampChoice => ({ type: 'pattern', label: p.label, productId: p.productId, pattern: p });
  if (item.pattern) out.set(item.pattern.productId, asChoice(item.pattern));
  for (const v of [...(item.versions ?? []), ...(item.versionOptions ?? [])]) {
    if (v.stamp) out.set(v.stamp.productId, v.stamp);
    else if (v.pattern) out.set(v.pattern.productId, asChoice(v.pattern));
  }
  return [...out.values()];
}

/**
 * §PATRON-COMPRA 9c · rótulos del selector (sin idioma por opción): si dos se pintarían igual, la liga pasa a «tipo largo ·
 * rótulo» y, si aún empatan, cada una suma su referencia. Sin empate quedan como están.
 */
export function choiceNames(choices: StampChoice[], base: (c: StampChoice) => string, stampLong: (type: string) => string): Map<number, string> {
  const names = new Map(choices.map((c) => [c.productId, base(c)]));
  const tied = () => {
    const all = [...names.values()];
    return choices.filter((c) => all.filter((x) => x === names.get(c.productId)).length > 1);
  };
  for (const c of tied()) {
    if (!c.pattern) names.set(c.productId, [stampLong(c.type), c.label].filter(Boolean).join(' · '));
  }
  for (const c of tied()) names.set(c.productId, withRef(names.get(c.productId)!, c.productId));
  return names;
}

/** Lo tocado hasta ahora: en una carta con liga son DOS dimensiones y ninguna se rellena sola (BES-1). */
export type PartialPick = { language?: CardLanguage; productId?: number | null };

/** La elección completa (idioma y, si hay liga que elegir, versión) o `null`: mientras sea `null` nada se aprueba ni se baja. */
export function completePick(item: Pick<AdminSellItemDTO, 'versions' | 'versionOptions' | 'stamp' | 'pattern'>, p: PartialPick | null | undefined): ReceivedPick | null {
  if (!p || p.language === undefined) return null;
  if (stampChoices(item).length > 0) return p.productId === undefined ? null : { language: p.language, productId: p.productId };
  return { language: p.language };
}

/** Campos que viajan al servidor (`decision`, `revise-price`): `productId` solo si la carta tiene liga que elegir. */
export function receivedPayload(pick: ReceivedPick | null | undefined): { receivedLanguage?: CardLanguage; receivedProductId?: number | null } {
  if (!pick) return {};
  return { receivedLanguage: pick.language, ...(pick.productId !== undefined ? { receivedProductId: pick.productId } : {}) };
}

export function declaredPick(item: Pick<AdminSellItemDTO, 'language' | 'stamp' | 'pattern' | 'versions' | 'versionOptions'>): ReceivedPick {
  return {
    language: item.language === 'es' ? 'es' : 'en',
    ...(stampChoices(item).length > 0 ? { productId: item.stamp?.productId ?? item.pattern?.productId ?? null } : {}),
  };
}

/**
 * §MESA-ALZA «Señales»: lo elegido es DISTINTO de lo declarado (elección completa). Gobierna el aviso de la fila y el rótulo
 * del botón de aprobar, que entonces no promete «al pactado».
 */
export function pickDiffers(
  item: Pick<AdminSellItemDTO, 'language' | 'stamp' | 'pattern' | 'versions' | 'versionOptions'>,
  pick: PartialPick | null | undefined,
): boolean {
  const done = completePick(item, pick);
  if (done == null) return false;
  const declared = declaredPick(item);
  return done.language !== declared.language || (done.productId ?? null) !== (declared.productId ?? null);
}

export function ReceivedVersionSelector({
  item,
  pick,
  onChange,
  disabled = false,
}: {
  item: AdminSellItemDTO;
  /** `null` = el operador AÚN no confirmó lo recibido (BES-1): ningún botón marcado y aprobar queda bloqueado. */
  pick: PartialPick | null;
  onChange: (next: PartialPick) => void;
  disabled?: boolean;
}) {
  const t = useTranslations('admin.m5.flow.f2.version');
  const tn = useTranslations('sellerFlujo.version.name');
  const patternName = usePatternLabel();
  const td = useTranslations('versionDetail');
  const stampLong = (type: string) => (td.has(`long.${type}`) ? td(`long.${type}`) : '');
  const declared = declaredPick(item);
  const options: CardLanguage[] = ['en', 'es'];
  const stamps = stampChoices(item);
  const labels = choiceNames(stamps, (o) => (o.pattern ? patternName(o.pattern) : o.label || tn('league')), stampLong);
  const stampOpts: { productId: number | null; label: string }[] = [
    { productId: null, label: tn('normal') },
    ...stamps.map((o) => ({ productId: o.productId, label: labels.get(o.productId)! })),
  ];
  const cur: PartialPick = pick ?? {};
  const done = completePick(item, pick);
  const differs = pickDiffers(item, pick);
  const sideOf = (lang: CardLanguage, productId: number | null | undefined): LineVersion => {
    const o = stamps.find((c) => c.productId === productId);
    return { language: lang, stamp: o && !o.pattern ? o : null, pattern: o?.pattern ?? null };
  };
  /** Lo declarado, como se le nombra frente a lo tocado (regla de dos lados de 9c). */
  const declaredName = () =>
    stamps.length > 0 && done != null
      ? versionNames(sideOf(declared.language, declared.productId), sideOf(done.language, done.productId), { t: (k) => (k === 'en' || k === 'es' ? t(k) : tn(k)), patternName, stampLong }, true).declared
      : t(declared.language);
  return (
    <div className="flex basis-full flex-col gap-1" data-testid={`received-version-${item.id}`}>
      <span className="eyebrow" id={`received-lang-label-${item.id}`}>
        {t('label')}
      </span>
      <div role="group" aria-label={t('group', { card: item.card.name })} className="flex w-full max-w-[320px]">
        {options.map((lang, i) => {
          const selected = pick != null && pick.language === lang;
          return (
            <button
              key={lang}
              type="button"
              aria-pressed={selected}
              disabled={disabled}
              data-lang={lang}
              onClick={() => {
                if (!selected) onChange({ ...cur, language: lang });
              }}
              className={cn(
                'flex min-h-[44px] flex-1 flex-col items-center justify-center border border-border-strong px-3 py-1 text-[13px] font-semibold focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                i === 1 && '-ml-px',
                selected ? 'bg-text text-primary-fg' : 'bg-transparent text-text hover:border-text',
              )}
            >
              {t(lang)}
              {declared.language === lang && <span className="text-[11px] font-normal leading-tight opacity-80">{t('declared')}</span>}
            </button>
          );
        })}
      </div>
      {stamps.length > 0 && (
        <>
          <span className="eyebrow mt-1">{t('versionLabel')}</span>
          <div role="group" aria-label={t('versionGroup', { card: item.card.name })} className="flex w-full max-w-[420px] flex-wrap">
            {stampOpts.map((o, i) => {
              const selected = pick != null && pick.productId !== undefined && pick.productId === o.productId;
              return (
                <button
                  key={o.productId ?? 'normal'}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  data-stamp={o.productId ?? 'normal'}
                  onClick={() => {
                    if (!selected) onChange({ ...cur, productId: o.productId });
                  }}
                  className={cn(
                    'flex min-h-[44px] flex-1 flex-col items-center justify-center border border-border-strong px-3 py-1 text-[13px] font-semibold focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                    i > 0 && '-ml-px',
                    selected ? 'bg-text text-primary-fg' : 'bg-transparent text-text hover:border-text',
                  )}
                >
                  {o.label}
                  {(declared.productId ?? null) === o.productId && <span className="text-[11px] font-normal leading-tight opacity-80">{t('declared')}</span>}
                </button>
              );
            })}
          </div>
        </>
      )}
      {done == null && (
        <span className="text-xs leading-[1.5] text-accent" data-testid={`received-version-confirm-${item.id}`}>
          {t('confirmHint')}
        </span>
      )}
      {differs && (
        <span className="text-xs leading-[1.5] text-muted" data-testid={`received-version-mismatch-${item.id}`}>
          {t('mismatch', { declared: declaredName() })}
        </span>
      )}
    </div>
  );
}
