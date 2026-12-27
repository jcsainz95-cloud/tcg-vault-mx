'use client';

import { forwardRef, useEffect } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { ApiClientError } from '@/lib/api-client';
import { formatMoneyCents } from '@/lib/format';
import { Banner } from '@/components/ui/Banner';
import type { AppLocale } from '@/i18n/routing';
import type { BuylistIncreasePayout, BuylistIneMissing, BuylistOverRequestCap } from '@/types/contract';
import type { ReceivedPick } from './ReceivedVersion';

/**
 * §MESA-ALZA y §MESA-ALZA-TOTAL (`docs/API_CONTRACT_MESA_ALZA*.md`) · las respuestas del alza y sus avisos en la fila.
 * ⛔ No calcula dinero: cada cifra es la que manda el servidor en `error.details`; aquí solo se le da formato.
 *  - `409 PRICE_INCREASE_NOT_CONFIRMED`: se enseña la cifra; solo otro toque, con `expectedApprovedCents`, guarda. Ese botón
 *    está apagado hasta marcar la casilla del aviso (criterio 20: un doble toque no alcanza a leer la cifra). Con
 *    `ineMissing` el toque además pide la INE; con `overRequestCap` autoriza pasar el máximo por solicitud. Se reenvía LA
 *    MISMA decisión que provocó el aviso (`approve`, o `adjust` con su monto).
 *  - `403 OVER_OPERATOR_CAP`, `422 INE_REQUIRED` y `422 BUYLIST_LIMIT_EXCEEDED` (`per_request_raise`): se explican; sin botón.
 */
interface RiseBase {
  requestId: string;
  itemId: string;
  approveCents: number;
  agreedCents: number;
  /** `dataUpdatedAt` de la lista cuando llegó la respuesta: si la lista se recarga, el aviso y su cifra dejan de valer. */
  seenAt: number;
  /** La respuesta fue a una decisión `approve` (no a un `adjust`). */
  fromApprove: boolean;
  /** La mandó el botón de la fila, no el diálogo «Ajustar». */
  fromRow: boolean;
}

export type PriceRise =
  | (RiseBase & {
      kind: 'confirm';
      payout: BuylistIncreasePayout | null;
      received?: ReceivedPick;
      /** Solo si el aviso vino de un `adjust`: el monto tecleado que se reenvía. */
      adjustCents?: number;
      ineMissing: BuylistIneMissing | null;
      /** Con `ineMissing` manda aquel aviso y esto es `null`. */
      overRequestCap: BuylistOverRequestCap | null;
    })
  | (RiseBase & { kind: 'cap' | 'requestCap'; grossCents: number; capCents: number })
  | (RiseBase & { kind: 'ineRequested' })
  | (RiseBase & { kind: 'ineRejected'; grossCents: number });

const cents = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const obj = (v: unknown) => (v ?? {}) as Record<string, unknown>;

function payoutOf(v: unknown): BuylistIncreasePayout | null {
  const p = obj(v);
  return cents(p.grossCents) && cents(p.shippingFeeCents) && cents(p.netCents)
    ? { grossCents: p.grossCents, shippingFeeCents: p.shippingFeeCents, netCents: p.netCents }
    : null;
}

/** `null` = no es un error del alza (o no trae sus cifras): el llamador sigue su ruta de siempre. */
export function priceRiseFrom(
  e: unknown,
  o: {
    requestId: string;
    itemId: string;
    seenAt: number;
    decision: 'approve' | 'adjust';
    fromRow: boolean;
    approvedPriceCents?: number;
    received?: ReceivedPick;
  },
): PriceRise | null {
  if (!(e instanceof ApiClientError)) return null;
  const d = e.details ?? {};
  const { approveCents, agreedCents } = d;
  if (!cents(approveCents) || !cents(agreedCents)) return null;
  const base = {
    requestId: o.requestId,
    itemId: o.itemId,
    seenAt: o.seenAt,
    fromApprove: o.decision === 'approve',
    fromRow: o.fromRow,
    approveCents,
    agreedCents,
  };
  if (e.status === 409 && e.code === 'PRICE_INCREASE_NOT_CONFIRMED') {
    const ine = obj(d.ineMissing);
    const over = obj(d.overRequestCap);
    const ineMissing = cents(ine.grossCents) ? { grossCents: ine.grossCents } : null;
    return {
      ...base,
      kind: 'confirm',
      payout: payoutOf(d.payout),
      received: o.received,
      adjustCents: o.decision === 'adjust' ? o.approvedPriceCents : undefined,
      ineMissing,
      overRequestCap:
        !ineMissing && cents(over.grossCents) && cents(over.capCents) ? { grossCents: over.grossCents, capCents: over.capCents } : null,
    };
  }
  if (e.status === 403 && e.code === 'OVER_OPERATOR_CAP' && cents(d.grossCents) && cents(d.capCents)) {
    return { ...base, kind: 'cap', grossCents: d.grossCents, capCents: d.capCents };
  }
  if (e.status === 422 && e.code === 'INE_REQUIRED') {
    if (d.reason === 'missing') return { ...base, kind: 'ineRequested' };
    if (d.reason === 'rejected' && cents(d.grossCents)) return { ...base, kind: 'ineRejected', grossCents: d.grossCents };
  }
  if (e.status === 422 && e.code === 'BUYLIST_LIMIT_EXCEEDED' && d.scope === 'per_request_raise' && cents(d.wouldBeCents) && cents(d.capCents)) {
    return { ...base, kind: 'requestCap', grossCents: d.wouldBeCents, capCents: d.capCents };
  }
  return null;
}

/**
 * ¿El botón de la fila queda apagado mientras está este aviso?
 *  - por confirmar: hasta marcar la casilla de ESTE aviso;
 *  - tope (operador o por solicitud): si el tope fue de «Aprobar» con esta elección (el de un monto tecleado no lo apaga);
 *  - INE (`422`): si lo mandó el botón de la fila. Sin esto, el segundo toque de un doble toque sobre «Confirmar…» caería
 *    en «Aprobar al pactado», que tras un `adjust` sí guardaría.
 */
export function riseBlocksApprove(rise: PriceRise, read: boolean): boolean {
  if (rise.kind === 'confirm') return !read;
  if (rise.kind === 'cap' || rise.kind === 'requestCap') return rise.fromApprove;
  return rise.fromRow;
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

/** El último botón tocado con puntero (el teclado no cuenta): dónde y cuándo. */
let lastPress: { x: number; y: number; at: number } | null = null;
const SECOND_TAP_MS = 600;
const SECOND_TAP_PX = 24;

/**
 * Criterio 20: al aparecer el aviso la pantalla se desplaza y el segundo toque de un doble toque puede caer en la casilla, que
 * quedaría marcada sin que nadie leyera la cifra. Un clic en el mismo sitio de un botón recién tocado no marca.
 */
function isSecondTap(e: Event): boolean {
  const m = e as MouseEvent;
  return (
    m.detail > 0 &&
    lastPress != null &&
    Date.now() - lastPress.at < SECOND_TAP_MS &&
    Math.abs(m.clientX - lastPress.x) <= SECOND_TAP_PX &&
    Math.abs(m.clientY - lastPress.y) <= SECOND_TAP_PX
  );
}

/** Se monta con la mesa: anota los toques en botones antes de que exista ningún aviso. */
export function usePressMemory() {
  useEffect(() => {
    const remember = (e: MouseEvent) => {
      if (e.detail > 0 && (e.target as Element | null)?.closest?.('button')) lastPress = { x: e.clientX, y: e.clientY, at: Date.now() };
    };
    document.addEventListener('click', remember, true);
    return () => document.removeEventListener('click', remember, true);
  }, []);
}

/** `id` de la frase de la casilla: el botón apagado la señala como su descripción. */
export const readCheckId = (itemId: string) => `price-rise-read-${itemId}`;

export const PriceRiseNotice = forwardRef<
  HTMLDivElement,
  { rise: PriceRise; inlinePayout: boolean; read: boolean; onRead: (read: boolean) => void }
>(function PriceRiseNotice({ rise, inlinePayout, read, onRead }, ref) {
  const t = useTranslations('admin.m5.flow.f2.increase');
  const locale = useLocale() as AppLocale;
  const money = (v: number) => formatMoneyCents(v, locale);
  const amounts = { amount: money(rise.approveCents), agreed: money(rise.agreedCents) };
  let text: string;
  if (rise.kind === 'confirm') {
    text = rise.ineMissing ? t('noticeIne', { ...amounts, gross: money(rise.ineMissing.grossCents) }) : t('notice', amounts);
  } else if (rise.kind === 'cap' || rise.kind === 'requestCap') {
    const figures = { ...amounts, gross: money(rise.grossCents), cap: money(rise.capCents) };
    text = rise.kind === 'cap' ? t('overCap', figures) : t('overRequestCap', figures);
  } else {
    text = rise.kind === 'ineRequested' ? t('ineRequested') : t('ineRejected', { gross: money(rise.grossCents) });
  }
  const overRequest = rise.kind === 'confirm' ? rise.overRequestCap : null;
  const readKey = rise.kind !== 'confirm' ? null : rise.ineMissing ? 'readCheckIne' : overRequest ? 'readCheckCap' : 'readCheck';
  return (
    // El botón de esa fila queda apagado (con el tope, o hasta marcar la casilla): el aviso recibe el foco.
    <div
      ref={ref}
      data-testid={`price-rise-${rise.itemId}`}
      tabIndex={-1}
      className="focus-visible:shadow-focus focus-visible:outline-none"
    >
      <Banner variant="warning" role="alert" className="mt-2">
        <span className="tabular block">{text}</span>
        {overRequest && (
          <span className="tabular block">
            {t('overRequest', { gross: money(overRequest.grossCents), cap: money(overRequest.capCents) })}
          </span>
        )}
        {/* Sin barra «Bruto − Envío = Se deposita» (solicitud `recibida`), el neto va en el aviso. */}
        {rise.kind === 'confirm' && inlinePayout && rise.payout && <IncreasePayoutLine payout={rise.payout} />}
      </Banner>
      {readKey && (
        <label className="mt-1 flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-text focus-within:shadow-focus"
          onClick={(e) => {
            if (!(e.target instanceof HTMLInputElement) && isSecondTap(e.nativeEvent)) e.preventDefault();
          }}
        >
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-text"
            checked={read}
            onChange={(e) => {
              if (!isSecondTap(e.nativeEvent)) onRead(e.target.checked);
            }}
          />
          <span className="tabular" id={readCheckId(rise.itemId)}>
            {t(readKey, { amount: amounts.amount })}
          </span>
        </label>
      )}
    </div>
  );
});
