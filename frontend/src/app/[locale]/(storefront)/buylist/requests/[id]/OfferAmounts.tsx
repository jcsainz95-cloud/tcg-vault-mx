'use client';

import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';

export interface OfferAmountsProps {
  /**
   * Las tres cifras, **de UNA sola fuente** (NV-8): la oferta o `deposit`, nunca mezcladas. Bruto o envío `null`
   * ⇒ solo el neto (pagada con totales incoherentes).
   */
  amounts: { grossCents: number | null; shippingFeeCents: number | null; netCents: number };
  /** Cuántas cartas COMPRAMOS: solo rotula el bruto («Valor de tus 2 cartas»). */
  boughtCount: number;
  /** `in_person` ⇒ sin línea de envío ni texto de guía; el neto sigue siendo el del servidor. */
  deliveryMode?: string | null;
  /** §NETO-VENDEDOR §2 · rótulo del neto; por defecto «Se te depositan». */
  netLabel?: string;
  /** `false` en `estimated`, `paid` y cerrada: la prosa D43 solo acompaña a la cifra que se va a depositar. */
  prose?: boolean;
  /** Aviso bajo el estimado. */
  note?: string;
  /** El neto de la oferta, cuando difiere del depósito («Lo que te ofrecimos»). */
  offeredNetCents?: number;
}

/**
 * **Los TRES montos de la oferta** (DESIGN_SYSTEM §23.5b, espejo de §23.4.2 decisiones 4 y 5).
 *
 * *«La resta se ENSEÑA, no se esconde»*: un correo que anuncie $1,480 y termine en un depósito
 * de $1,350 destruye exactamente la confianza que la oferta vinculante venía a construir.
 *
 * Decisiones de forma, todas normativas:
 * - **Los tres, siempre, en este orden.** El bruto **nunca** aparece sin el envío y el neto al
 *   lado (R1 de §23.0). No hay variante «solo el neto»: §23.5b es explícito en que el portal es
 *   **el único sitio donde el vendedor puede RELEER la resta** —el correo la estrena y el
 *   recordatorio no la repite—, así que aquí el desglose completo es **obligatorio**.
 * - **La única regla de tinta del bloque va encima del neto**, y el signo `−` del envío es
 *   texto: la resta tiene dos canales visuales, no uno.
 * - **El neto es la cifra tipográficamente dominante** (la más grande del bloque) y es la única
 *   vinculante: `netCents` es *lo que se deposita*, siempre (D31 retiró `depositField`, así que
 *   **esto no ramifica**).
 * - **La prosa repite el ENVÍO y el NETO** (`ruleParagraph`, D43): un número que se estrena no
 *   puede vivir en una sola celda —justo la que se salta quien lee en diagonal—. Va en **tinta**,
 *   no en muted: no es letra chica.
 * - ⚠️ **Ninguna cifra se calcula aquí.** No hay `gross - shipping` en este archivo: los tres
 *   llegan congelados del servidor (R4). Si alguna vez no cuadran a la vista, el bug está en el
 *   servidor y hay que verlo, no taparlo con una resta local que siempre «cuadra».
 */
export function OfferAmounts({
  amounts,
  boughtCount,
  deliveryMode,
  netLabel,
  prose = true,
  note,
  offeredNetCents,
}: OfferAmountsProps) {
  const t = useTranslations('buylist.offer');
  // Fuera de `buylist`: ese namespace viaja a la portada (trinquete de bytes, DYN-F10).
  const td = useTranslations('sellerFlujo.deposit');
  const locale = useLocale() as AppLocale;
  const { grossCents, shippingFeeCents, netCents } = amounts;
  const shipping = shippingFeeCents == null ? null : formatMoneyCents(shippingFeeCents, locale);
  const net = formatMoneyCents(netCents, locale);
  const inPerson = deliveryMode === 'in_person';
  const full = grossCents != null && shipping != null;

  return (
    <div data-testid="offer-amounts">
      <dl className="text-sm">
        {full && (
          <div className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-text">{t('grossLabel', { count: boughtCount })}</dt>
            <dd className="tabular font-mono text-text">{formatMoneyCents(grossCents, locale)}</dd>
          </div>
        )}
        {full && !inPerson && (
          <div className="flex items-baseline justify-between gap-4 py-2">
            <dt className="text-text">{t('shippingLabel')}</dt>
            {/* El signo menos es TEXTO y se lee: es uno de los dos canales de la resta. */}
            <dd className="tabular font-mono text-text">{`− ${shipping}`}</dd>
          </div>
        )}
        <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-text pt-4">
          <dt className="text-[15px] font-medium uppercase tracking-[0.06em] text-text">
            {netLabel ?? t('netLabel')}
          </dt>
          <dd
            data-testid="offer-net"
            className="tabular font-mono text-[22px] font-medium leading-none text-text"
          >
            {net}
          </dd>
        </div>
      </dl>
      {prose && !inPerson && shipping != null && (
        <p className="mt-4 text-sm leading-[1.7] text-text">
          {t('ruleParagraph', { shippingAmount: shipping, netAmount: net })}
        </p>
      )}
      {note && <p className="mt-4 text-sm leading-[1.7] text-text">{note}</p>}
      {offeredNetCents != null && (
        <p
          data-testid="deposit-offered"
          className="mt-4 flex items-baseline justify-between gap-4 text-sm text-muted"
        >
          <span>{td('offeredLabel')}</span>
          <span className="tabular font-mono">{formatMoneyCents(offeredNetCents, locale)}</span>
        </p>
      )}
    </div>
  );
}
