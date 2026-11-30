'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { Badge } from '@/components/ui/Badge';
import type { MasterSetVariantDTO } from '@/types/contract';
import { skuSalePriceCents } from '@/lib/cost-view';
import { formatCount, formatMoneyCents, formatSignedMoneyCents } from '@/lib/format';
import type { SkuCostDTO, VariantCostViewDTO } from '@/types/contract';

/**
 * §MS (`API_CONTRACT_MOTOR_PRECIO.md`, MS-9): costo, precio de venta y margen del master set de M1 (`platform`,
 * solo `super_admin`). ⛔ El front NO calcula dinero: pinta tal cual lo que trae `costView`; `null` ⇒ «—», nunca 0.
 * Si `costView` no existe (otro scope o rol) los componentes no pintan NADA. Textos en `admin.inventory.costFloor.ms`.
 */
const DASH = '—';

/** bps → «10.5 %» (solo presentación del porcentaje que manda el servidor). */
function bpsLabel(bps: number, locale: AppLocale): string {
  return `${new Intl.NumberFormat(locale === 'es' ? 'es-MX' : 'en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bps / 100)} %`;
}

/** Insignia de la teja: el peor margen de la variante; chip si algún SKU está frenado/liberado. */
export function CostCellBadge({ costView }: { costView: VariantCostViewDTO | undefined }) {
  const t = useTranslations('admin.inventory.costFloor.ms');
  const locale = useLocale() as AppLocale;
  if (!costView) return null;
  const bps = costView.worstMarginBps;
  const floor = costView.skus.find((s) => s.costFloor?.status === 'blocked') ?? costView.skus.find((s) => s.costFloor);
  return (
    <span className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] uppercase tracking-wide" data-testid="ms-cost-cell">
      <span className="text-muted">{t('worstMargin')}</span>
      <span
        className={`tabular-nums normal-case tracking-normal ${bps != null && bps < 0 ? 'text-accent' : 'text-text'}`}
        data-negative={bps != null && bps < 0 ? 'true' : 'false'}
      >
        {bps != null ? bpsLabel(bps, locale) : DASH}
      </span>
      {floor?.costFloor && <Badge tone={floor.costFloor.status === 'blocked' ? 'danger' : 'info'}>{floorLabel(t, floor.costFloor)}</Badge>}
    </span>
  );
}

function floorLabel(t: ReturnType<typeof useTranslations>, f: NonNullable<SkuCostDTO['costFloor']>): string {
  if (f.status === 'released') return t('floor.released');
  return f.mode === 'shadow' ? t('floor.blockedTest') : t('floor.blocked');
}

/** Cajón: una fila por SKU (idioma/liga). */
export function CostSkuRows({ costView }: { costView: VariantCostViewDTO | undefined }) {
  const t = useTranslations('admin.inventory.costFloor.ms');
  if (!costView) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={t('title')} data-testid="ms-cost-drawer">
      <h3 className="text-h3">{t('title')}</h3>
      {costView.skus.length === 0 ? (
        <p className="text-sm text-muted" data-testid="ms-cost-empty">
          {t('empty')}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {costView.skus.map((s) => (
            <SkuRow key={s.skuKey} sku={s} />
          ))}
        </ul>
      )}
    </section>
  );
}

function SkuRow({ sku }: { sku: SkuCostDTO }) {
  const t = useTranslations('admin.inventory.costFloor.ms');
  const tv = useTranslations('version');
  const locale = useLocale() as AppLocale;
  const money = (c: number | null) => (c != null ? formatMoneyCents(c, locale) : DASH);
  const blocked = sku.costFloor?.status === 'blocked' && sku.costFloor.mode === 'on';
  const lang = sku.language ? tv(`language.${sku.language}`) : null;
  const negative = sku.marginCents != null && sku.marginCents < 0;
  const costRange =
    sku.minCostCents != null && sku.maxCostCents != null && sku.minCostCents !== sku.maxCostCents
      ? ` (${money(sku.minCostCents)} – ${money(sku.maxCostCents)})`
      : '';
  return (
    <li className="flex flex-col gap-1 py-2" data-testid={`ms-cost-sku-${sku.skuKey}`}>
      <p className="flex flex-wrap items-center gap-2 font-mono text-xs text-text">
        <span>{[lang, sku.ligaLabel].filter(Boolean).join(' · ') || t('sku')}</span>
        {sku.costFloor && <Badge tone={sku.costFloor.status === 'blocked' ? 'danger' : 'info'}>{floorLabel(t, sku.costFloor)}</Badge>}
        {sku.suspect && <Badge tone="warning">{t('suspect')}</Badge>}
        {sku.ownPricedPieces > 0 && <Badge tone="neutral">{t('ownPriced', { count: sku.ownPricedPieces })}</Badge>}
      </p>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-text sm:grid-cols-4">
        <Cell label={t('avgCost')} value={`${money(sku.avgCostNetCents)}${costRange}`} />
        <Cell label={t('salePrice')} value={blocked ? t('notOffered') : money(skuSalePriceCents(sku))} testId="ms-sale" />
        <Cell
          label={blocked ? t('lossAtMarket') : t('margin')}
          value={
            sku.marginCents != null && sku.marginBps != null
              ? `${formatSignedMoneyCents(sku.marginCents, locale)} · ${bpsLabel(sku.marginBps, locale)}`
              : DASH
          }
          negative={negative}
          testId="ms-margin"
        />
        <Cell label={t('pieces')} value={sku.zeroCostPieces > 0 ? t('zeroCost', { pieces: formatCount(sku.piecesCount, locale), zero: formatCount(sku.zeroCostPieces, locale) }) : formatCount(sku.piecesCount, locale)} />
      </dl>
    </li>
  );
}

function Cell({ label, value, negative, testId }: { label: string; value: string; negative?: boolean; testId?: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[10px] uppercase tracking-wide text-muted">{label}</dt>
      <dd className={negative ? 'text-accent' : undefined} data-testid={testId} data-negative={negative ? 'true' : undefined}>
        {value}
      </dd>
    </div>
  );
}

/** Cajón de M1: costo por SKU de cada acabado que trae `costView` (si ninguno lo trae, no pinta nada). */
export function CostByVariant({ variants }: { variants: MasterSetVariantDTO[] }) {
  const tFinish = useTranslations('finish');
  const withCost = variants.filter((v) => v.costView);
  if (withCost.length === 0) return null;
  return (
    <>
      {withCost.map((v) => (
        <div key={`cost-${v.finish}`} className="flex flex-col gap-1">
          <p className="font-mono text-[10px] uppercase tracking-wide text-muted">{tFinish(v.finish)}</p>
          <CostSkuRows costView={v.costView} />
        </div>
      ))}
    </>
  );
}
