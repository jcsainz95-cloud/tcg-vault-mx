'use client';

/**
 * §NETO-VENDEDOR §2 (`docs/API_CONTRACT_NETO_VENDEDOR.md`) · el depósito que lee el vendedor es el que se le va a
 * depositar. Todo lo manda el servidor (`deposit`, `items[].depositCents`): aquí solo se elige QUÉ pintar.
 */
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import type { SellItemDTO, SellRequestDetailDTO } from '@/types/contract';
import { OfferAmounts } from './OfferAmounts';

/** La línea comprada cuyo importe en el depósito ya no es el ofrecido; `null` ⇒ se pinta como hoy. */
export function changedDeposit(line: SellItemDTO | undefined): { depositCents: number; offeredCents: number } | null {
  if (!line || line.offerDecision !== 'buy') return null;
  const { depositCents, offeredPriceCents } = line;
  if (typeof depositCents !== 'number' || typeof offeredPriceCents !== 'number') return null;
  return depositCents === offeredPriceCents ? null : { depositCents, offeredCents: offeredPriceCents };
}

export function LineDeposit({ id, depositCents, offeredCents }: { id: string; depositCents: number; offeredCents: number }) {
  const t = useTranslations('sellerFlujo.deposit');
  const tr = useTranslations('sellerFlujo.revision');
  const locale = useLocale() as AppLocale;
  return (
    <span className="flex flex-col items-end gap-1" data-testid={`deposit-line-${id}`}>
      {depositCents === 0 ? (
        <span className="text-sm text-muted">{t('notInDeposit')}</span>
      ) : (
        <>
          <span className="tabular font-mono text-[15px] text-text">{formatMoneyCents(depositCents, locale)}</span>
          <span className="text-[13px] text-muted" data-testid={`deposit-before-${id}`}>
            {tr('before', { amount: formatMoneyCents(offeredCents, locale) })}
          </span>
        </>
      )}
    </span>
  );
}

/**
 * El bloque de los montos. «Sin cambio» (y servidor sin el campo) es el bloque de siempre con las cifras de `offer`;
 * las tres cifras salen siempre de una sola fuente.
 */
export function SellerAmounts({
  data,
  offeredBoughtCount,
}: {
  data: SellRequestDetailDTO;
  /** Cartas compradas según la oferta (rótulo del bruto cuando las cifras son las de `offer`). */
  offeredBoughtCount: number;
}) {
  const t = useTranslations('sellerFlujo.deposit');
  const { deposit, deliveryMode } = data;
  const offer = data.offer ?? null;
  const differs = !!deposit && !!offer && deposit.netCents !== offer.netCents;

  const fromDeposit = (netLabel?: string, prose = false, note?: string) =>
    deposit ? (
      <OfferAmounts
        amounts={deposit}
        boughtCount={data.items.filter((l) => (l.depositCents ?? 0) > 0).length}
        deliveryMode={deliveryMode}
        netLabel={netLabel}
        prose={prose}
        note={note}
        offeredNetCents={differs ? offer?.netCents : undefined}
      />
    ) : null;

  if (deposit?.state === 'paid') return fromDeposit(t('paidLabel'));
  if (!offer) return null;
  // Cerrada sin pago, o pagada sin dato: lo que se ofreció, dicho como tal. `undefined` = servidor anterior.
  if (data.isTerminal && deposit !== undefined) {
    return (
      <OfferAmounts
        amounts={offer}
        boughtCount={offeredBoughtCount}
        deliveryMode={deliveryMode}
        netLabel={t('offeredLabel')}
        prose={false}
      />
    );
  }
  if (data.status === 'ofertada' || !differs) {
    return <OfferAmounts amounts={offer} boughtCount={offeredBoughtCount} deliveryMode={deliveryMode} />;
  }
  if (deposit.state === 'current') return fromDeposit(undefined, true);
  return fromDeposit(
    t('netEstimatedLabel'),
    false,
    t(deposit.pendingRevision ? 'estimatePendingNote' : 'estimateNote'),
  );
}
