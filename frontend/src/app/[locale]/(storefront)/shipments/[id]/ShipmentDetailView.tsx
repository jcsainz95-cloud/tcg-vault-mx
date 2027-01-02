'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getShipment } from '@/lib/api';
import type { AppLocale } from '@/i18n/routing';
import type { AddressDTO, BreakdownDTO, ShipmentDTO } from '@/types/contract';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { Link } from '@/i18n/navigation';
import { VAULT_WITHDRAWALS_HREF } from '../../vault/vaultTabs';
import { CardImage } from '@/components/ui/CardImage';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PipelineStepper } from '@/components/ui/PipelineStepper';
import { ShipmentTimeline, TrackingLink } from '@/components/domain/ShipmentTrackingExtras';
import { AmountBreakdown, type BreakdownView } from '@/components/ui/AmountBreakdown';
import { QueryState } from '@/components/ui/QueryState';
import { FinishBadge } from '@/components/domain/FinishBadge';
import { OrderItemStatusLine } from '@/components/domain/OrderItemStatusLine';
import { SupportContact } from '@/components/domain/SupportContact';
import { useSupportContact } from '@/hooks/useSupportContact';
import { useShipmentClientSteps } from '@/lib/pipelines';
import { PendingWithdrawalActions } from '@/components/domain/PendingWithdrawalActions';
import { CONFIRMING_POLL_MS, clearConfirming, isConfirming, markConfirming } from '@/lib/withdrawal-confirming';

/** Parámetros que Stripe añade a `return_url`; incluyen el `client_secret`. */
const STRIPE_RETURN_PARAMS = [
  'payment_intent',
  'payment_intent_client_secret',
  'setup_intent',
  'setup_intent_client_secret',
  'redirect_status',
  'redirect_pm_type',
  'source',
  'source_type',
  'source_redirect_slug',
];

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/**
 * §RETIRO-PAGO §4, retorno con redirección: `succeeded|pending` ⇒ «confirming»; `failed` ⇒ «declined». Después quita
 * de la URL todos los parámetros de Stripe, antes de cualquier efecto que pida datos (como `useStripTokenFromUrl`).
 */
function useStripeReturn(shipmentId: string): { declined: boolean } {
  const [declined, setDeclined] = useState(false);
  useIsoLayoutEffect(() => {
    const url = new URL(window.location.href);
    const present = STRIPE_RETURN_PARAMS.filter((k) => url.searchParams.has(k));
    if (present.length === 0) return;
    const status = url.searchParams.get('redirect_status');
    if (status === 'succeeded' || status === 'pending') markConfirming(shipmentId);
    if (status === 'failed') {
      clearConfirming(shipmentId);
      setDeclined(true);
    }
    present.forEach((k) => url.searchParams.delete(k));
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [shipmentId]);
  return { declined };
}

/** Lee un campo string de un `addressSnapshot` de forma tolerante (forma abierta del contrato §5). */
function addrField(snapshot: ShipmentDTO['addressSnapshot'], key: keyof AddressDTO): string | undefined {
  if (!snapshot) return undefined;
  const value = (snapshot as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Construye la vista del desglose (para AmountBreakdown, variante envío) a partir de los montos del
 * retiro (contrato §5: `shippingFeeCents` = subtotal). `ivaRatePct` no viaja en el DTO de rastreo →
 * se deriva de iva/fee (default 16 si no se puede). Devuelve null si el retiro no trae montos (p. ej.
 * aún `solicitado` sin desglose).
 *
 * ⚠️⚠️ **`priceConvention` / `ivaIncluded` VAN AUSENTES A PROPÓSITO — hueco de contrato, §M10-IVA.4.**
 * `ShipmentDTO` (contrato §5) **no trae la convención de precio**, y este objeto lo compone el
 * cliente: **no hay ningún campo del que leerla**. ⛔ No se inventa ninguna de las dos —rellenar
 * `IVA_EXCLUSIVE` sería cierto hoy y falso tras el encendido; `IVA_INCLUSIVE` sería falso para todo
 * retiro ya cobrado (criterio **190**)— y `AmountBreakdown` responde a la ausencia **no afirmando
 * ninguna convención**.
 *
 * ⛔ **Y NO se deduce de la aritmética.** Sería tentador mirar si `total == subtotal + iva + fee`
 * (exclusivo) o `total == subtotal + fee` (inclusivo) y decidir; **eso es inventar una regla que el
 * contrato no tiene**, con un importe fiscal de por medio y sin nada que la ponga roja si cambia el
 * gross-up.
 *
 * ⇒ **SOLICITUD AL ARQUITECTO**: `priceConvention` (o `ivaIncluded`) en `ShipmentDTO`.
 * Registrada en `docs/FRONTEND_NOTES.md`. `// MOCK: pendiente de contrato`
 */
function shipmentBreakdown(s: ShipmentDTO): BreakdownView | null {
  if (s.totalCents == null) return null;
  const subtotalCents = s.shippingFeeCents ?? 0;
  const ivaCents = s.ivaCents ?? 0;
  const ivaRatePct = subtotalCents > 0 ? Math.round((ivaCents / subtotalCents) * 100) : 16;
  return {
    subtotalCents,
    ivaCents,
    ivaRatePct,
    processingFeeCents: s.processingFeeCents ?? 0,
    totalCents: s.totalCents,
    currency: 'MXN',
  };
}

/**
 * Detalle / rastreo de un retiro del cliente (contrato §5 · GET /shipments/:id, v1.17). Es el destino
 * del deep-link del badge "EN RETIRO" de la bóveda (`HoldingDTO.activeShipmentId`). Muestra la etapa
 * legible (tabla §5), la línea de tiempo, la dirección, el total desglosado, la guía/tracking y las
 * cartas incluidas (folio, nombre, set, acabado). Estados de carga/error/no-encontrado explícitos.
 */
export function ShipmentDetailView({ shipmentId }: { shipmentId: string }) {
  const t = useTranslations('shipments');
  const ts = useTranslations('shipmentStage');
  const locale = useLocale() as AppLocale;
  const steps = useShipmentClientSteps();
  const support = useSupportContact();
  const { declined } = useStripeReturn(shipmentId);
  const query = useQuery({
    queryKey: ['shipment', shipmentId],
    queryFn: () => getShipment(shipmentId),
    refetchInterval: (q) =>
      q.state.data?.status === 'solicitado' && isConfirming(shipmentId) ? CONFIRMING_POLL_MS : false,
  });

  return (
    <div>
      <div className="gutter pb-5 pt-10 lg:pt-[46px]">
        {/* §33.4: la lista de retiros vive en la pestaña «Retiros» de la bóveda. */}
        <Link
          href={VAULT_WITHDRAWALS_HREF}
          className="font-mono text-[11px] uppercase tracking-label text-muted hover:text-text"
        >
          ← {t('backToList')}
        </Link>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {query.data && (
          <div>
            <div className="gutter flex flex-wrap items-baseline justify-between gap-4 border-t border-border pb-5 pt-6">
              <h1 className="font-serif text-[22px] leading-[1.15] text-text lg:text-[30px]">
                {t('detailTitle', { id: query.data.id })}
              </h1>
              <span className="flex items-center gap-2 font-mono text-[11px] text-muted">
                <StatusBadge domain="shipment" value={query.data.status} />
                {query.data.requestedAt && (
                  <>
                    <span aria-hidden>·</span>
                    {formatDate(query.data.requestedAt, locale)}
                  </>
                )}
              </span>
            </div>

            {/* Etapa legible (tabla §5) + línea de tiempo del rastreo. */}
            <div className="gutter border-t border-border pb-8 pt-6">
              <p className="font-serif text-[18px] leading-tight text-text">{ts(query.data.status)}</p>
              {query.data.status === 'cancelado' && query.data.cancelReason === 'emptied_by_refund' && (
                <p className="mt-2 text-[14px] text-text" data-testid="cancelled-emptied-note">
                  {(query.data.refundedCents ?? 0) > 0
                    ? t('cancelledEmptiedRefunded', { amount: formatMoneyCents(query.data.refundedCents ?? 0, locale) })
                    : t('cancelledEmptied')}
                </p>
              )}
              {query.data.status === 'enviado' && (
                <p className="mt-2 text-[14px] text-muted" data-testid="left-vault-note">
                  {t('leftVaultNote')}
                </p>
              )}
              <PendingWithdrawalActions shipment={query.data} declined={declined} className="mt-4" />
              <div className="mt-5">
                <PipelineStepper
                  steps={steps}
                  current={query.data.status}
                  errored={query.data.status === 'cancelado'}
                />
              </div>
              {query.data.trackingNumber && (
                <p className="mt-5 font-mono text-[12px] text-muted">
                  {query.data.carrier} · {t('tracking')} {query.data.trackingNumber}
                </p>
              )}
              {/* ⭐ §43.11 (FS-11): liga solo si Skydropx la dio; movimientos del servidor. */}
              <TrackingLink url={query.data.trackingUrl} className="mt-2 inline-block" />
              <ShipmentTimeline events={query.data.timeline} className="mt-4" />
            </div>

            <div className="grid border-t border-border lg:grid-cols-[1fr_360px]">
              {/* Cartas incluidas en el retiro. */}
              <div className="gutter border-b border-border pb-10 pt-6 lg:border-b-0 lg:border-r">
                <h2 className="eyebrow">{t('itemsInWithdrawal')}</h2>
                <div className="mt-3">
                  {query.data.items.map((it) => (
                    <div
                      key={it.inventoryItemId}
                      className="flex items-center gap-4 border-b border-border py-4 last:border-b-0"
                    >
                      <div className="w-11 shrink-0">
                        <CardImage src={it.card.imageSmallUrl} alt={it.card.name} className="p-1" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[15px] text-text" lang="en" data-testid="shipment-item-name">
                          {it.card.name}
                        </p>
                        {/* v1.94.1⟨sellado-display⟩: `card.number` es el del SINGLE ANCLA; para un sellado
                            NO identifica la pieza, así que se oculta (espejo de GuestTrackingItemDTO §4-G).
                            `name`/`imageSmallUrl` YA vienen resueltos server-side (contrato §5): no se
                            deriva identidad en el cliente. El `setName` (= set del sellado) sí es legítimo. */}
                        <p className="mt-1 break-words font-mono text-[11px] text-muted" lang="en" data-testid="shipment-item-meta">
                          {it.productType === 'sealed'
                            ? it.card.setName
                            : `${it.card.setName} · ${it.card.number}`}
                        </p>
                        {/* `_4` §4.1: solo «Reembolsada · MX$X» (reembolso ejecutado); reemplazo y faltante en curso no se ven. */}
                        <OrderItemStatusLine refund={it.refund} className="mt-1.5" />
                        {/* En móvil acabado y folio bajan de renglón para no estrujar el nombre. */}
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:hidden">
                          {it.finish && <FinishBadge finish={it.finish} />}
                          <span className="tabular font-mono text-[11px] text-muted">{it.folio}</span>
                        </div>
                      </div>
                      <div className="hidden shrink-0 items-center gap-4 sm:flex">
                        {it.finish && <FinishBadge finish={it.finish} />}
                        <span className="tabular font-mono text-[11px] text-muted">{it.folio}</span>
                      </div>
                    </div>
                  ))}
                </div>
                {(query.data.vaultAccessoryLines ?? []).length > 0 && (
                  <div className="mt-6" data-testid="shipment-accessories">
                    <h2 className="eyebrow">{t('accessoriesInWithdrawal')}</h2>
                    <ul className="mt-3">
                      {(query.data.vaultAccessoryLines ?? []).map((l) => (
                        <li key={l.id} className="border-b border-border py-3 last:border-b-0">
                          <p className="text-[15px] text-text">
                            {l.name} ×{l.quantity}
                          </p>
                          {l.refund?.state === 'succeeded' && (
                            <p className="mt-1 font-mono text-[11px] text-muted" data-testid={`shipment-acc-refunded-${l.id}`}>
                              {t('accRefunded', { amount: formatMoneyCents(l.refund.refundCents, locale) })}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              <aside className="gutter h-fit pb-10 pt-6 lg:px-8">
                {/* Dirección de envío (snapshot). */}
                <h2 className="eyebrow">{t('shippingAddress')}</h2>
                <address className="mt-3 not-italic text-[13px] leading-relaxed text-text">
                  {addrField(query.data.addressSnapshot, 'line1') ? (
                    <>
                      {/* §33.10c: el destinatario antecede a la calle; un snapshot anterior a v1.67
                          (sin nombre) no marca nada al cliente (no puede arreglar un envío creado). */}
                      {addrField(query.data.addressSnapshot, 'recipientName') && (
                        <div className="font-medium">{addrField(query.data.addressSnapshot, 'recipientName')}</div>
                      )}
                      <div>{addrField(query.data.addressSnapshot, 'line1')}</div>
                      {addrField(query.data.addressSnapshot, 'line2') && (
                        <div>{addrField(query.data.addressSnapshot, 'line2')}</div>
                      )}
                      <div>
                        {[
                          addrField(query.data.addressSnapshot, 'neighborhood'),
                          addrField(query.data.addressSnapshot, 'city'),
                          addrField(query.data.addressSnapshot, 'state'),
                          addrField(query.data.addressSnapshot, 'postalCode'),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </div>
                    </>
                  ) : (
                    <span className="text-muted">{t('addressUnavailable')}</span>
                  )}
                </address>

                {/* §60.1 b: «¿Problema con tu retiro? Escríbenos» — solo ENTREGADO. */}
                {query.data.status === 'entregado' && (
                  <SupportContact email={support.contact} reference={query.data.id} kind="withdrawal" className="mt-8" />
                )}

                {/* Total del retiro desglosado (si el DTO trae montos). */}
                {(() => {
                  const breakdown = shipmentBreakdown(query.data!);
                  return breakdown ? (
                    <div className="mt-8 border-t border-border pt-6">
                      <h2 className="eyebrow mb-2">{t('withdrawalTotal')}</h2>
                      <AmountBreakdown breakdown={breakdown} variant="shipment" />
                    </div>
                  ) : null;
                })()}
              </aside>
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}
