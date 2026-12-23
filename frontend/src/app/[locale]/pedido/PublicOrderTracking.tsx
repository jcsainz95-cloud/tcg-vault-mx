'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import type { GuestOrderTrackingDTO } from '@/types/contract';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { OrderAccessoryLines } from '@/components/domain/OrderAccessoryLines';
import { AmountBreakdown, appliedDiscountOfOrder } from '@/components/ui/AmountBreakdown';
import { Button } from '@/components/ui/Button';
import { CardImage } from '@/components/ui/CardImage';
import { PipelineStepper } from '@/components/ui/PipelineStepper';
import { ShipmentTimeline, TrackingLink } from '@/components/domain/ShipmentTrackingExtras';
import { ListingSpec } from '@/components/domain/ListingSpec';
import { VersionChips } from '@/components/domain/VersionChip';
import { useVersionText } from '@/components/domain/VersionText';
import { SupportContact } from '@/components/domain/SupportContact';
import { LakAppointment } from '../(storefront)/checkout/LakAppointment';
import { SpeiInstructions } from '../(storefront)/checkout/SpeiInstructions';
import { SpeiLapsedNotice, useSpeiLapsed } from '../(storefront)/checkout/spei-lapsed';
import { speiUiStatus } from '@/lib/api/lak-spei';
import {
  TRACKING_STATUS_KEY,
  TRACKING_STATUS_TONE,
  TRACKING_STEPS,
  isShortLivedCheckoutToken,
  stepForStatus,
} from './tracking-status';

export interface PublicOrderTrackingProps {
  data: GuestOrderTrackingDTO;
  /** hora del último fetch correcto (frescura, §15.6 · 8) */
  updatedAt: Date;
  isRefreshing: boolean;
  onRefresh: () => void;
  /** abre el formulario neutro de reenvío (§15.7), misma respuesta y mismo límite */
  onResendLink: () => void;
}

/**
 * `PublicOrderTracking` (DESIGN_SYSTEM §15.6, criterios 50, 51, 52) — **superficie de
 * seguridad**.
 *
 * Es una PUERTA SIN CONTRASEÑA: quien tenga el enlace ve la página. Por eso:
 *  - Se pinta EXCLUSIVAMENTE lo que trae el DTO del contrato (§4-G.3) y, de eso, solo la
 *    lista cerrada de §15.6. En particular NO se pintan `emailMasked`,
 *    `shipping.recipientNameMasked` ni `shipping.postalCodeMasked`, aunque el DTO los
 *    traiga: el diseño elige el extremo conservador ("a lo mucho" ⇒ mostrar menos cumple).
 *  - No hay NINGUNA acción que escriba en el pedido: ni cancelar, ni cambiar dirección, ni
 *    reembolsar, ni pedir factura. Las tres acciones permitidas son de solo lectura
 *    (copiar, refrescar, pedir enlace nuevo) más el enlace de "crear cuenta".
 *  - Ningún identificador interno llega a esta pantalla: el DTO no trae `orderId`, `userId`,
 *    `inventoryItemId` ni folios, y este componente no los inventa.
 */
export function PublicOrderTracking({
  data,
  updatedAt,
  isRefreshing,
  onRefresh,
  onResendLink,
}: PublicOrderTrackingProps) {
  const t = useTranslations('track');
  const versionText = useVersionText();
  const tRoot = useTranslations();
  const locale = useLocale() as AppLocale;
  const [copied, setCopied] = useState<'order' | 'tracking' | null>(null);

  const step = stepForStatus(data.status);
  // §SPEI B.3: «esperando transferencia» / «pago parcial» se derivan de `pendiente_pago` + `spei` (sin estado nuevo en el servidor).
  const isSpei = data.paymentMethod === 'spei';
  const speiPending = isSpei && data.status === 'pendiente_pago';
  const speiStatus = speiUiStatus(!speiPending, data.speiReceivedCents);
  // §SPEI-PANTALLA SP-4: plazo vencido y aún pendiente (antes del barrido): sin CLABE, «no transfieras».
  const speiLapsed = useSpeiLapsed(data.paymentExpiresAt ?? data.payment?.expiresAt) && speiPending;
  // SP-24: sin pagar nunca se dice «pagado» ni se manda a soporte sin más; cada caso tiene su nota.
  const unpaid = !data.paidAt;
  const cancelledUnpaid = unpaid && data.status === 'cancelado';
  // «Venció»: cancelado sin pagar + SPEI + `paymentExpiresAt` pasado (sin estado nuevo en el servidor). Sin CLABE.
  const speiExpired = cancelledUnpaid && isSpei && !!data.paymentExpiresAt && Date.parse(data.paymentExpiresAt) <= Date.now();
  // SP-31: el buzón lo manda el servidor en el propio DTO.
  const contact = data.support.evidenceContact;
  const hasSpeiBlock = !!(
    data.payment?.kind === 'spei' && data.payment.clabe && data.payment.bankName && data.payment.reference && data.payment.expiresAt
  );
  const unpaidNote = speiExpired
    ? 'speiExpiredNote'
    : cancelledUnpaid
    ? 'unpaid.cancelled'
    : data.status !== 'pendiente_pago' || !unpaid
    ? null
    : speiLapsed
    ? 'unpaid.lapsed'
    : !isSpei
    ? 'unpaid.pending'
    : speiStatus === 'partial'
    ? hasSpeiBlock ? 'unpaid.partial' : 'unpaid.partialNoDetails'
    : hasSpeiBlock ? 'unpaid.waiting' : 'unpaid.waitingNoDetails';
  const statusLabel = speiExpired || speiLapsed
    ? tRoot('status.tracking.expired')
    : speiPending
    ? tRoot(speiStatus === 'partial' ? 'status.tracking.partialPayment' : 'status.tracking.waitingTransfer')
    : tRoot(TRACKING_STATUS_KEY[data.status]);
  // §LAK A.1.4: «Recoger en persona» no tiene guía ni envío: el avance es pagado → preparando → entregado.
  const isPickup = data.fulfillment === 'pickup_lak';
  const steps = isPickup ? TRACKING_STEPS.filter((k) => k !== 'guia' && k !== 'enviado') : TRACKING_STEPS;

  async function copy(value: string, what: 'order' | 'tracking') {
    try {
      await navigator.clipboard?.writeText(value);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      /* sin clipboard: el valor sigue visible y seleccionable */
    }
  }

  const stepDates: Partial<Record<string, string>> = {
    pagado: data.paidAt,
    enviado: data.shipping.shippedAt,
    entregado: data.shipping.deliveredAt,
  };

  return (
    <div className="gutter max-w-3xl py-12">
      {/* 1 · Número de pedido — único identificador en pantalla. */}
      <p className="eyebrow">{t('orderLabel')}</p>
      <div className="mt-3 flex flex-wrap items-baseline gap-4">
        <h1 data-testid="tracking-order-number" className="font-mono text-[26px] leading-none text-text">
          {data.orderNumber}
        </h1>
        <Button variant="ghost" size="sm" onClick={() => copy(data.orderNumber, 'order')}>
          {copied === 'order' ? t('copied') : t('copyOrderNumber')}
        </Button>
        <span aria-live="polite" className="sr-only">
          {copied ? t('copied') : ''}
        </span>
      </div>

      {/* 2 · Estado. */}
      <section aria-labelledby="tracking-status" className="mt-10 border-t border-border pt-8">
        <h2 id="tracking-status" className="eyebrow">
          {t('statusLabel')}
        </h2>
        <p
          data-testid="tracking-status-label"
          className={`mt-3 font-mono text-[11px] uppercase tracking-label ${TRACKING_STATUS_TONE[data.status]}`}
        >
          {statusLabel}
        </p>
        {step ? (
          <div className="mt-5">
            <PipelineStepper
              current={step}
              steps={steps.map((key) => {
                const date = stepDates[key];
                return {
                  key,
                  label: date
                    ? `${tRoot(TRACKING_STATUS_KEY[key])} · ${formatDate(date, locale)}`
                    : tRoot(TRACKING_STATUS_KEY[key]),
                };
              })}
            />
            {/* ⭐ §43.11 (FS-10): movimientos bajo el estado (el título sigue siendo `publicStatus`). */}
            <ShipmentTimeline events={data.shipping.timeline} className="mt-4" />
          </div>
        ) : (
          // Reembolsado / cancelado / en revisión: sin detalles del proceso (§15.6).
          <p className="mt-4 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]" data-testid={speiExpired ? 'tracking-spei-expired' : undefined}>
            {t(unpaidNote ?? 'supportNote', { contact })}
          </p>
        )}
        {/* SP-31: en todo SPEI pendiente de pago; sin buzón se omite solo esta frase. */}
        {speiPending && unpaid && contact && (
          <p data-testid="tracking-delivery-fix" className="mt-4 text-sm leading-relaxed text-muted [overflow-wrap:anywhere]">
            {tRoot('checkout.spei.deliveryFix', { contact })}
          </p>
        )}
      </section>

      {/* §SPEI B.1.11: con el pedido pendiente y SPEI, el bloque de instrucciones SOLO si `payment.kind==='spei'` (pagado con tarjeta es {brand,last4}). */}
      {speiLapsed && <SpeiLapsedNotice className="mt-10" />}
      {speiPending && !speiLapsed && hasSpeiBlock && data.payment?.kind === 'spei' && (
        <SpeiInstructions
          clabe={data.payment.clabe!}
          bankName={data.payment.bankName!}
          reference={data.payment.reference!}
          amountCents={data.payment.amountCents ?? data.breakdown.totalCents}
          amountRemainingCents={data.payment.amountRemainingCents ?? data.breakdown.totalCents}
          expiresAt={data.payment.expiresAt!}
          hostedInstructionsUrl={data.payment.hostedInstructionsUrl}
          status={speiStatus}
          receivedCents={data.speiReceivedCents}
        />
      )}

      {!isPickup && (
        <>
      {/* 3 · Guía (solo cuando existe). Sin URL de rastreo inventada: texto copiable. */}
      <section aria-labelledby="tracking-label-section" className="mt-10 border-t border-border pt-8">
        <h2 id="tracking-label-section" className="eyebrow">
          {t('trackingLabel')}
        </h2>
        {data.shipping.trackingNumber ? (
          <div className="mt-3 flex flex-wrap items-baseline gap-4">
            <span className="text-sm text-text">{data.shipping.carrier}</span>
            <span className="font-mono text-[15px] text-text">{data.shipping.trackingNumber}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => copy(data.shipping.trackingNumber ?? '', 'tracking')}
            >
              {copied === 'tracking' ? t('copied') : t('copyTracking')}
            </Button>
            {/* ⭐ §43.11: la liga VIENE del servidor o no existe (la regla de arriba sigue en pie). */}
            <TrackingLink url={data.shipping.trackingUrl} labelKey="track.trackingLink" />
          </div>
        ) : (
          <p className="mt-3 font-mono text-[11px] uppercase tracking-label text-muted">
            {t('trackingPending')}
          </p>
        )}
      </section>
        </>
      )}

      {/* 4 · Artículos — sin folio de inventario ni ningún id interno. */}
      <section aria-labelledby="tracking-items" className="mt-10 border-t border-border pt-8">
        <h2 id="tracking-items" className="eyebrow">
          {t('itemsLabel')}
        </h2>
        <ul className="mt-4">
          {data.items.map((item, i) => (
            <li key={`${item.setName}-${item.number}-${i}`} className="flex items-center gap-5 border-b border-border py-4">
              <div className="w-14 shrink-0">
                <CardImage src={item.imageSmallUrl} alt={item.name} className="p-1" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-serif text-[17px] font-medium leading-tight text-text" lang="en">
                  {item.name}
                </p>
                {/* v1.94⟨sellado-display⟩: `number` es del single ANCLA; para un sellado no identifica la
                    pieza y no se pinta (§4-G). `name`/`imageSmallUrl` vienen resueltos server-side. */}
                <p className="mt-1.5 font-mono text-[11px] text-muted" lang="en" data-testid="tracking-item-meta">
                  {item.productType === 'sealed' ? item.setName : `${item.setName} · #${item.number}`}
                </p>
                {/* §IDS.5: versión congelada del pedido (insignias + línea muted sin el idioma, petición 8); inglés sin liga, nada. */}
                <VersionChips version={item.version} size="tile" className="mt-1.5" testId="tracking-version-chips" />
                {versionText.detail(item.version) && (
                  <p className="mt-1 text-[12px] leading-snug text-muted" data-testid="tracking-version-text">
                    {versionText.detail(item.version)}
                  </p>
                )}
                <ListingSpec
                  className="mt-1.5"
                  productType={item.productType}
                  rawCondition={item.rawCondition}
                  sealedSubtype={item.sealedSubtype}
                  finish={item.finish}
                  finishLabel={item.finishLabel}
                  gradingCompany={item.gradingCompany}
                  gradeValue={item.gradeValue}
                  compact
                />
              </div>
              {/* 💰 §DSC I-3 (914): con código, `unitPriceCents` es lo COBRADO; se pinta el exhibido del servidor (v1.110.3, DCO-F6). */}
              <span className="tabular text-[17px] font-medium text-text">
                {formatMoneyCents(item.unitPriceBeforeDiscountCents ?? item.unitPriceCents, locale)}
              </span>
            </li>
          ))}
        </ul>
        {/* §AC.12 / §AC-UX.13: accesorios después de las cartas. ⛔ Sin costo ni ids internos. */}
        {(data.accessoryLines?.length ?? 0) > 0 && (
          <OrderAccessoryLines lines={data.accessoryLines!} locale={locale} t={t} testId="tracking-accessories" />
        )}
      </section>

      {/* 5 · Total (SP-24: «pagado» solo con `paidAt`) — el mismo desglose que recibió por correo, en solo lectura. */}
      <section aria-labelledby="tracking-total" className="mt-10 border-t border-border pt-8">
        <h2 id="tracking-total" className="eyebrow">
          {t(unpaid ? 'totalOrderLabel' : 'totalPaidLabel')}
        </h2>
        <div className="mt-4 max-w-[420px]">
          <AmountBreakdown
            breakdown={data.breakdown}
            variant="purchase"
            discount={appliedDiscountOfOrder(data.breakdown, data.discount)}
            // Vencido o cancelado sin pagar: ya no hay nada «a pagar».
            totalLabel={cancelledUnpaid || speiLapsed ? tRoot('common.total') : undefined}
          />
        </div>
      </section>

      {/* 6 · Pago: una sola línea. Nada más que marca + terminación (criterio 51). */}
      {isSpei && !unpaid && (
        <section aria-labelledby="tracking-payment" className="mt-10 border-t border-border pt-8">
          <h2 id="tracking-payment" className="eyebrow">
            {t('paymentLabel')}
          </h2>
          <p className="mt-3 font-mono text-[13px] uppercase tracking-label text-text">{t('paidWithSpei')}</p>
        </section>
      )}
      {!unpaid && data.payment?.last4 && (
        <section aria-labelledby="tracking-payment" className="mt-10 border-t border-border pt-8">
          <h2 id="tracking-payment" className="eyebrow">
            {t('paymentLabel')}
          </h2>
          <p className="mt-3 font-mono text-[13px] uppercase tracking-label text-text">
            {t('paidWithCard', { last4: data.payment.last4 })}
          </p>
        </section>
      )}

      {/* 7 · Envío: ciudad y estado. Sin calle, número, colonia, CP ni destinatario. */}
      {isPickup ? (
        // §LAK A.2: el bloque `pickup` solo viaja con el pedido pagado y sin entregar; con SPEI sin pagar, la cita espera.
        data.pickup || speiPending ? (
          <LakAppointment
            className="mt-10 border-t border-border pt-8"
            folio={data.orderNumber}
            place={data.pickup ? { name: '', address: data.pickup.address } : undefined}
            awaitingPayment={speiPending}
          />
        ) : (
          <section className="mt-10 border-t border-border pt-8">
            <p className="text-sm text-text">{t('pickupTitle')}</p>
          </section>
        )
      ) : (
        <section className="mt-10 border-t border-border pt-8">
          <p className="text-sm text-text">
            {t('shipToLabel', { city: data.shipping.city, state: data.shipping.state })}
          </p>
        </section>
      )}

      {/* 8 · Frescura + acciones de SOLO LECTURA. */}
      <div className="mt-10 flex flex-wrap items-center gap-4 border-t border-border pt-8">
        <p className="text-xs text-muted">
          {t('updatedAt', {
            time: new Intl.DateTimeFormat(locale === 'es' ? 'es-MX' : 'en-US', {
              hour: '2-digit',
              minute: '2-digit',
            }).format(updatedAt),
          })}
        </p>
        <Button variant="ghost" size="sm" loading={isRefreshing} onClick={onRefresh}>
          {t('refresh')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onResendLink}>
          {t('resendCta')}
        </Button>
      </div>

      {/*
       * v1.21.1 (§4-G.7a): si el token que abrió esta página es el de CHECKOUT (120 min, el
       * puente post-3DS), se avisa de que es temporal y de que el enlace duradero llega por
       * correo — para que nadie lo guarde como favorito y se quede sin acceso en 2 h. El
       * enlace de 90 días no dispara este aviso. Es solo copy: no cambia el acceso.
       */}
      {isShortLivedCheckoutToken(data.tokenExpiresAt) && (
        <p data-testid="temporary-link-notice" className="mt-4 text-xs leading-relaxed text-muted">
          {t('temporaryLinkNotice')}
        </p>
      )}

      {/* §60.1 b · §PNL.1: «¿Problema con tu pedido? Escríbenos» SOLO con el pedido ENTREGADO
          (antes no aparece). El correo sale de `support.evidenceContact` del propio DTO. La página
          no abre nada: no escribe en el pedido. */}
      {data.status === 'entregado' && (
        <SupportContact
          email={data.support.evidenceContact}
          reference={data.orderNumber}
          kind="order"
          className="mt-10 pt-8"
        />
      )}

      {/* Reclamo (enlace secundario): NO prellena ni muestra el correo — la página no lo
          conoce en pantalla (§15.6 · 4). */}
      {data.claim.available && (
        <section className="mt-10 border-t border-border pt-8">
          <Link href="/register" className="text-sm text-accent underline underline-offset-4 hover:text-text">
            {t('createAccountCta')}
          </Link>
          <p className="mt-2 text-xs leading-relaxed text-muted">{t('createAccountHint')}</p>
        </section>
      )}
    </div>
  );
}
