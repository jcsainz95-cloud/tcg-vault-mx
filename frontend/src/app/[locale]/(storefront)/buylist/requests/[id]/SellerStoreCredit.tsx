'use client';

/**
 * §CREDITO-TIENDA (`docs/API_CONTRACT_CREDITO_TIENDA.md` §6/§9) · lo que el vendedor ve cuando su oferta trae
 * crédito. Todas las cifras son del servidor (`storeCredit`, `deposit`, `offer`); aquí solo se elige cuál pintar.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { setSellPayoutMethod } from '@/lib/api/store-credit';
import { useStoreCreditError } from '@/components/domain/store-credit/useStoreCreditError';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import type { SellPayoutMethod, SellRequestDetailDTO } from '@/types/contract';
import { OfferAmounts } from './OfferAmounts';

export function useStoreCreditChoice(sellRequestId: string, data: SellRequestDetailDTO | undefined) {
  const t = useTranslations('storeCredit.choose');
  const getError = useStoreCreditError();
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<SellPayoutMethod | null>(null);
  const change = useMutation({
    mutationFn: (method: SellPayoutMethod) => setSellPayoutMethod(sellRequestId, method),
    onSuccess: (detail) => {
      queryClient.setQueryData(['sell-request', sellRequestId], detail);
      void queryClient.invalidateQueries({ queryKey: ['sell-requests'] });
    },
    // Ya pagada o apagado entre medias: se relee lo que de verdad quedó.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['sell-request', sellRequestId] }),
  });
  return {
    choice: picked ?? data?.payoutMethod ?? 'spei',
    setChoice: setPicked,
    change: (method: SellPayoutMethod) => change.mutate(method),
    saving: change.isPending,
    status: change.isError ? (
      <p role="alert" className="text-accent">
        {getError(change.error)}
      </p>
    ) : (
      <p role="status">{change.isPending ? t('saving') : change.isSuccess ? t('saved') : ''}</p>
    ),
  };
}

/**
 * La cifra de «Transferencia». `deposit` viaja `null` cuando ya se eligió crédito (§6) y `offer.netCents` deja de
 * valer en cuanto revisamos las cartas: entonces no se inventa (`null` ⇒ «te la confirmamos al revisar»).
 */
export function cashFigure(data: SellRequestDetailDTO): number | null {
  const server = data.storeCredit?.cashNetCents ?? data.deposit?.netCents;
  if (server != null) return server;
  const untouched = data.status === 'ofertada' || data.status === 'aceptada' || data.status === 'en_transito';
  return untouched ? (data.offer?.netCents ?? null) : null;
}

export function CreditAmounts({ data, offeredBoughtCount }: { data: SellRequestDetailDTO; offeredBoughtCount: number }) {
  const t = useTranslations('storeCredit.detail');
  const credit = data.storeCredit;
  if (!credit) return null;
  const label =
    data.status === 'pagada'
      ? t('netCreditPaid')
      : data.status === 'ofertada' || data.status === 'aceptada' || data.status === 'en_transito'
        ? t('netCredit')
        : t('netCreditEstimated');
  return (
    <div data-testid="credit-amounts">
      <OfferAmounts
        amounts={credit}
        boughtCount={offeredBoughtCount}
        deliveryMode={data.deliveryMode}
        netLabel={label}
        prose={false}
      />
    </div>
  );
}

export function LineCredit({ id, cents }: { id: string; cents: number | undefined }) {
  const t = useTranslations('storeCredit.detail');
  const td = useTranslations('sellerFlujo.deposit');
  const locale = useLocale() as AppLocale;
  return (
    <span className="tabular font-mono text-[15px] text-text" data-testid={`credit-line-${id}`}>
      {cents == null ? td('notInDeposit') : t('lineCredit', { amount: formatMoneyCents(cents, locale) })}
    </span>
  );
}

export function ConfirmAcceptCredit({ count, netCents, condition }: { count: number; netCents: number; condition: string }) {
  const t = useTranslations('storeCredit.detail');
  const locale = useLocale() as AppLocale;
  return <>{t('confirmAccept', { count, amount: formatMoneyCents(netCents, locale), condition })}</>;
}
