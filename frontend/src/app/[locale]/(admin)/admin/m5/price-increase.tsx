'use client';

import { forwardRef } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { ApiClientError } from '@/lib/api-client';
import { formatMoneyCents } from '@/lib/format';
import { Banner } from '@/components/ui/Banner';
import type { AppLocale } from '@/i18n/routing';
import type { BuylistIncreasePayout } from '@/types/contract';
import type { ReceivedPick } from './ReceivedVersion';

/**
 * §MESA-ALZA (`docs/API_CONTRACT_MESA_ALZA.md`) · las dos respuestas del alza y sus avisos en la fila. ⛔ No calcula dinero:
 * cada cifra es la que manda el servidor en `error.details`; aquí solo se le da formato.
 *  - `409 PRICE_INCREASE_NOT_CONFIRMED`: se enseña la cifra; solo otro toque, con `expectedApprovedCents`, guarda. Ese botón
 *    está apagado hasta marcar la casilla del aviso (criterio 20: un doble toque no alcanza a leer la cifra).
 *  - `403 OVER_OPERATOR_CAP` de la decisión: se explica con sus cuatro cifras; sin botón de confirmar.
 */
interface RiseBase {
  requestId: string;
  itemId: string;
  approveCents: number;
  agreedCents: number;
  /** `dataUpdatedAt` de la lista cuando llegó la respuesta: si la lista se recarga, el aviso y su cifra dejan de valer. */
  seenAt: number;
}

export type PriceRise =
  | (RiseBase & { kind: 'confirm'; payout: BuylistIncreasePayout | null; received?: ReceivedPick })
  | (RiseBase & { kind: 'cap'; grossCents: number; capCents: number; fromApprove: boolean });

const cents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

function payoutOf(v: unknown): BuylistIncreasePayout | null {
  const p = v as Partial<BuylistIncreasePayout> | null | undefined;
  return p && cents(p.grossCents) && cents(p.shippingFeeCents) && cents(p.netCents)
    ? { grossCents: p.grossCents, shippingFeeCents: p.shippingFeeCents, netCents: p.netCents }
    : null;
}

/** `null` = no es un error del alza (o no trae sus cifras): el llamador sigue su ruta de siempre. */
export function priceRiseFrom(
  e: unknown,
  o: { requestId: string; itemId: string; seenAt: number; fromApprove: boolean; received?: ReceivedPick },
): PriceRise | null {
  if (!(e instanceof ApiClientError)) return null;
  const d = e.details ?? {};
  const { approveCents, agreedCents } = d;
  if (!cents(approveCents) || !cents(agreedCents)) return null;
  const base = { requestId: o.requestId, itemId: o.itemId, seenAt: o.seenAt, approveCents, agreedCents };
  if (e.status === 409 && e.code === 'PRICE_INCREASE_NOT_CONFIRMED') {
    return { ...base, kind: 'confirm', payout: payoutOf(d.payout), received: o.received };
  }
  if (e.status === 403 && e.code === 'OVER_OPERATOR_CAP' && cents(d.grossCents) && cents(d.capCents)) {
    return { ...base, kind: 'cap', grossCents: d.grossCents, capCents: d.capCents, fromApprove: o.fromApprove };
  }
  return null;
}

/** «Si apruebas el alza: bruto − envío = se depositarían neto», con las tres cifras del servidor. */
export function IncreasePayoutLine({ payout }: { payout: BuylistIncreasePayout }) {
  const t = useTranslations('admin.m5.flow.f2.increase');
  const locale = useLocale() as AppLocale;
  return (
    <span className="tabular block" data-testid="increase-payout">
      {t('payout', {
        gross: formatMoneyCents(payout.grossCents, locale),
        fee: formatMoneyCents(payout.shippingFeeCents, locale),
        net: formatMoneyCents(payout.netCents, locale),
      })}
    </span>
  );
}

/** `id` de la frase de la casilla: el botón apagado la señala como su descripción. */
export const readCheckId = (itemId: string) => `price-rise-read-${itemId}`;

export const PriceRiseNotice = forwardRef<
  HTMLDivElement,
  { rise: PriceRise; inlinePayout: boolean; read: boolean; onRead: (read: boolean) => void }
>(function PriceRiseNotice({ rise, inlinePayout, read, onRead }, ref) {
  const t = useTranslations('admin.m5.flow.f2.increase');
  const locale = useLocale() as AppLocale;
  const amounts = { amount: formatMoneyCents(rise.approveCents, locale), agreed: formatMoneyCents(rise.agreedCents, locale) };
  return (
    // El botón de esa fila queda apagado (con el tope, o hasta marcar la casilla): el aviso recibe el foco.
    <div
      ref={ref}
      data-testid={`price-rise-${rise.itemId}`}
      tabIndex={-1}
      className="focus-visible:shadow-focus focus-visible:outline-none"
    >
      <Banner variant="warning" role="alert" className="mt-2">
        <span className="tabular block">
          {rise.kind === 'confirm'
            ? t('notice', amounts)
            : t('overCap', { ...amounts, gross: formatMoneyCents(rise.grossCents, locale), cap: formatMoneyCents(rise.capCents, locale) })}
        </span>
        {/* Sin barra «Bruto − Envío = Se deposita» (solicitud `recibida`), el neto va en el aviso. */}
        {rise.kind === 'confirm' && inlinePayout && rise.payout && <IncreasePayoutLine payout={rise.payout} />}
      </Banner>
      {rise.kind === 'confirm' && (
        <label className="mt-1 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-text focus-within:shadow-focus">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-text" checked={read} onChange={(e) => onRead(e.target.checked)} />
          <span className="tabular" id={readCheckId(rise.itemId)}>
            {t('readCheck', { amount: amounts.amount })}
          </span>
        </label>
      )}
    </div>
  );
});
