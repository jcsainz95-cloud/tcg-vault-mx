'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { QueryState } from '@/components/ui/QueryState';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { asApiError } from '@/lib/api-client';
import { ApiErrorBanner } from '@/components/supplier/ApiErrorBanner';
import { CardLine } from '@/components/supplier/CardLine';
import { Expiry } from '@/components/supplier/Expiry';
import { OFFER_TONE } from '@/components/supplier/supplier-labels';
import { useRole } from '@/lib/role';
import { formatMoneyCents } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import { listSupplyOffers, respondSupplyOffer, type OfferStatus, type SupplyOfferAdmin } from '@/lib/api/suppliers';

const STATUSES: OfferStatus[] = ['open', 'accepted', 'rejected', 'withdrawn', 'expired'];
/** Errores de «Aceptar» que delatan una fila vieja: el precio cambió (409) o ahora está bloqueada (422). */
const STALE_ROW = /^(SUPPLY_PRICE_CHANGED|ABOVE_|NO_)/;

/** Ofertas recibidas: aceptar o rechazar (super_admin). El servidor aplica el tope duro (422): mercado, o precio comprobado. */
export function OffersTab() {
  const t = useTranslations('admin.suppliers.offers');
  const to = useTranslations('supplier.offerStatus');
  const { isSuperAdmin } = useRole();
  const [status, setStatus] = useState<OfferStatus | ''>('open');
  const query = useQuery({ queryKey: ['admin', 'supply-offers', status], queryFn: () => listSupplyOffers({ status: status || undefined }) });
  return (
    <div className="flex flex-col gap-5">
      <Select label={t('status')} value={status} onChange={(e) => setStatus(e.target.value as OfferStatus | '')} options={[{ value: '', label: t('allStatuses') }, ...STATUSES.map((s) => ({ value: s, label: to(s) }))]} />
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error} onRetry={() => query.refetch()} loading={<Skeleton className="h-32 w-full" />}>
        {query.data && query.data.data.length === 0 ? (
          <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {query.data?.data.map((o) => (
              <li key={o.id} className="py-5">
                <OfferRow o={o} canAct={isSuperAdmin} />
              </li>
            ))}
          </ul>
        )}
      </QueryState>
    </div>
  );
}

function OfferRow({ o, canAct }: { o: SupplyOfferAdmin; canAct: boolean }) {
  const t = useTranslations('admin.suppliers.offers');
  const to = useTranslations('supplier.offerStatus');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  // §8: lo que se paga lo manda el servidor (un servidor anterior no lo manda: nulo, y «Aceptar» apagado).
  const payUnit = o.payUnitCents ?? null;
  const payTotal = o.payTotalCents ?? null;
  const block = o.acceptBlock ?? null;
  const m = useMutation({
    mutationFn: (action: 'accept' | 'reject') => respondSupplyOffer(o.id, action, action === 'accept' ? (payUnit ?? undefined) : undefined),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
    // La fila que se veía ya estaba vieja (otro precio, o ya no se puede aceptar): recargar antes de soltar los botones.
    onError: (e) => (STALE_ROW.test(asApiError(e)?.code ?? '') ? qc.invalidateQueries({ queryKey: ['admin'] }) : undefined),
  });
  // §PROVEEDORES-ANCLA §4: avisos solo en abiertas; sobre el tope manda su aviso. Solo se lee lo que manda el servidor.
  const open = o.status === 'open';
  const overCap = open && o.aboveCap;
  const noRef = o.marketCents == null;
  const paused = open && !o.aboveCap && noRef && o.requestFixedPrice === false;
  const note = open && !o.aboveCap && o.priceBasis === 'unchecked' && o.requestFixedPrice === true && o.capCents != null;
  const cap = o.capCents != null ? formatMoneyCents(o.capCents, locale) : '';
  const canAccept = open && payUnit != null && payTotal != null && block == null && !o.aboveCap && !paused;
  // El precio vigente de la solicitud rebasa el tope (la oferta no): se arregla en «Solicitudes».
  const requestAbove = open && !o.aboveCap && payUnit != null && o.capCents != null && block?.startsWith('ABOVE_') === true;
  const differs = canAccept && payUnit !== o.unitCents;
  const blocked = overCap || paused || requestAbove;
  const whyId = useId();
  return (
    <div className="flex flex-col gap-3">
      <CardLine card={o.card} />
      <p className="text-sm text-text">{o.supplier.businessName}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <Badge tone={OFFER_TONE[o.status]}>{to(o.status)}</Badge>
        {o.isBest && <Badge tone="accent">{t('best')}</Badge>}
        <span className="font-mono text-sm text-text">{t('line', { qty: o.qty, condition: o.condition, unit: formatMoneyCents(o.unitCents, locale) })}</span>
        {!differs && <span className="font-mono text-sm text-text">{t('total', { total: formatMoneyCents(o.totalCents, locale) })}</span>}
        {o.pctOfMarketBps != null && <span className="font-mono text-sm text-muted">{t(o.priceBasis === 'checked' ? 'pctOfChecked' : 'pctOfMarket', { pct: o.pctOfMarketBps / 100 })}</span>}
      </div>
      {blocked && (
        <div id={whyId}>
          <Banner variant={paused ? 'warning' : 'danger'}>
            {overCap
              ? t(o.priceBasis === 'checked' ? 'aboveCheckedWarn' : 'aboveCapWarn', { cap })
              : paused
                ? t(o.priceBasis === 'unchecked' ? 'pausedUnchecked' : 'pausedNoMarket')
                : t('requestAboveCap', { price: formatMoneyCents(payUnit as number, locale), cap })}
          </Banner>
        </div>
      )}
      {differs && (
        <div id={whyId}>
          <Banner variant="warning">{t('payDiffers', { offered: formatMoneyCents(o.unitCents, locale), pay: formatMoneyCents(payUnit as number, locale) })}</Banner>
        </div>
      )}
      {note && <Banner variant="info">{t('uncheckedNote', { cap })}</Banner>}
      {o.status === 'open' && <Expiry iso={o.expiresAt} />}
      <ApiErrorBanner error={m.error} />
      {canAct && o.status === 'open' && (
        <div className="flex flex-wrap gap-3">
          <Button size="sm" loading={m.isPending} disabled={!canAccept} aria-describedby={blocked || differs ? whyId : undefined} onClick={() => m.mutate('accept')}>
            {canAccept ? t('acceptFor', { total: formatMoneyCents(payTotal as number, locale) }) : t('accept')}
          </Button>
          <Button size="sm" variant="secondary" loading={m.isPending} onClick={() => m.mutate('reject')}>{t('reject')}</Button>
        </div>
      )}
    </div>
  );
}
