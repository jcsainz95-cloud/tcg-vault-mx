'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { Link } from '@/i18n/navigation';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import { getDisputes, getShipments } from '@/lib/api';
import { canCustomerCancelPickup, cancelMyPickup } from '@/lib/api/shipments-cancel';
import { useErrorMessage } from '@/components/ui/QueryState';
import { CancelledEmptiedNote } from '@/components/domain/CancelledEmptiedNote';
import { PendingWithdrawalActions } from '@/components/domain/PendingWithdrawalActions';
import { CONFIRMING_POLL_MS, isConfirming } from '@/lib/withdrawal-confirming';
import { ApiClientError } from '@/lib/api-client';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Banner } from '@/components/ui/Banner';
import type { ShipmentDTO } from '@/types/contract';
import { PipelineStepper } from '@/components/ui/PipelineStepper';
import { ShipmentTimeline, TrackingLink } from '@/components/domain/ShipmentTrackingExtras';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { QueryState } from '@/components/ui/QueryState';
import { EmptyState } from '@/components/ui/EmptyState';
import { SupportContact } from '@/components/domain/SupportContact';
import { useSupportContact } from '@/hooks/useSupportContact';
import { OrderItemStatusLine } from '@/components/domain/OrderItemStatusLine';
import { useShipmentSteps } from '@/lib/pipelines';

/**
 * Resumen de una línea de la dirección del snapshot del retiro. §33.10c: antepone el
 * destinatario cuando el snapshot lo trae («{name} · {city}, {state}»); un snapshot anterior a
 * v1.67 (ocho campos, sin nombre) se resume solo por ciudad y estado — sin marcar nada al cliente,
 * que no puede arreglar un envío ya creado.
 */
export function addressSummary(snapshot: ShipmentDTO['addressSnapshot']): string {
  if (!snapshot) return '';
  const rec = snapshot as Record<string, unknown>;
  const str = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
  const place = [rec.city, rec.state].filter(str).join(', ');
  const name = str(rec.recipientName) ? rec.recipientName.trim() : '';
  return [name, place].filter(Boolean).join(' · ');
}

const REQUEST_CTA_CLASS =
  'inline-flex min-h-[44px] items-center border border-text px-6 text-[11px] font-medium uppercase tracking-label text-text hover:bg-text hover:text-primary-fg';

/**
 * §33.4 — «Mis retiros» + «Mis disputas», EXTRAÍDOS de `ShipmentsView` (antes `:320-450`) sin
 * cambio funcional, para vivir en la pestaña «Retiros» de la bóveda (`/vault?tab=retiros`):
 * «un retiro es una acción sobre la bóveda». Arriba, el CTA «Solicitar retiro» → `/shipments`,
 * que ahora es SOLO la pantalla de solicitar.
 *
 * Rastreo (contrato §5 · GET /shipments): folio del retiro (deep-link al detalle), `StatusBadge`,
 * etapa legible, guía, dirección resumida (con destinatario, §33.10c), total, stepper e ítems.
 *
 * v1.82 §PNL.1 / DESIGN_SYSTEM §60.1: ⛔ ya no hay «Abrir disputa» ni su modal. Un retiro ENTREGADO
 * lleva UNA sección «¿Problema con tu retiro? Escríbenos» bajo sus cartas. «Mis disputas» solo se
 * pinta si el cliente tiene alguna (lectura de las que existan; sin vacío).
 */
export function WithdrawalsList() {
  const t = useTranslations('shipments');
  const tp = useTranslations('shipments.pickup');
  const tv = useTranslations('vault');
  const ts = useTranslations('shipmentStage');
  const locale = useLocale() as AppLocale;
  const shipmentSteps = useShipmentSteps();

  const shipmentsQuery = useQuery({
    queryKey: ['shipments'],
    queryFn: getShipments,
    // §RETIRO-PAGO: mientras un pago se confirma, se vuelve a preguntar (tope 1 min, lo fija la marca).
    refetchInterval: (q) =>
      q.state.data?.some((s) => s.status === 'solicitado' && isConfirming(s.id)) ? CONFIRMING_POLL_MS : false,
  });
  // Lectura en transición (PNL-1): solo para pintar «Mis disputas» si el cliente tiene alguna.
  const disputesQuery = useQuery({ queryKey: ['disputes'], queryFn: getDisputes });
  const disputes = disputesQuery.data ?? [];
  const support = useSupportContact();
  const getError = useErrorMessage();
  const qc = useQueryClient();
  // BLK-13..16: cancelar un retiro en Lak (solo `solicitado|picking`), con confirmación.
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelDone, setCancelDone] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const cancelMutation = useMutation({
    mutationFn: (id: string) => cancelMyPickup(id),
    onSuccess: () => {
      setCancelId(null);
      setCancelError(null);
      setCancelDone(true);
      void qc.invalidateQueries({ queryKey: ['shipments'] });
      void qc.invalidateQueries({ queryKey: ['holdings'] });
      void qc.invalidateQueries({ queryKey: ['vault-accessories'] });
    },
    onError: (e) => {
      setCancelId(null);
      setCancelDone(false);
      setCancelError(e instanceof ApiClientError && tp.has(`cancelErrors.${e.code}`) ? tp(`cancelErrors.${e.code}`) : getError(e));
      void qc.invalidateQueries({ queryKey: ['shipments'] });
    },
  });

  return (
    <div>
      <section className="gutter pb-14 pt-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-serif text-[20px] leading-tight text-text lg:text-[28px]">{t('myShipments')}</h2>
          <Link href="/shipments" className={REQUEST_CTA_CLASS}>
            {tv('requestWithdrawal')}
          </Link>
        </div>
        {cancelDone && (
          <Banner variant="info" role="status" dismissible className="mt-4">
            <p className="text-sm text-text" data-testid="pickup-cancel-done">{tp('cancelDone')}</p>
          </Banner>
        )}
        {cancelError && (
          <Banner variant="danger" role="alert" dismissible className="mt-4">
            <p className="text-sm text-text" data-testid="pickup-cancel-error">{cancelError}</p>
          </Banner>
        )}
        <div className="mt-5">
          <QueryState
            isLoading={shipmentsQuery.isLoading}
            isError={shipmentsQuery.isError}
            error={shipmentsQuery.error}
            onRetry={() => shipmentsQuery.refetch()}
          >
            {(shipmentsQuery.data?.length ?? 0) === 0 ? (
              <EmptyState
                title={t('noShipments')}
                action={
                  <Link href="/shipments" className={REQUEST_CTA_CLASS}>
                    {tv('requestWithdrawal')}
                  </Link>
                }
              />
            ) : (
              shipmentsQuery.data!.map((s) => (
                <div key={s.id} className="border-t border-border pt-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="flex flex-wrap items-center gap-3">
                      {/* Deep-link al detalle/rastreo del retiro (contrato §5 · GET /shipments/:id). */}
                      <Link
                        href={`/shipments/${s.id}`}
                        className="tabular font-mono text-[13px] text-text underline decoration-dotted underline-offset-4 hover:text-accent focus-visible:shadow-focus"
                      >
                        {s.id}
                      </Link>
                      <StatusBadge domain="shipment" value={s.status} />
                      {/* Etapa legible (tabla cliente §5), segundo canal textual del estado. */}
                      <span className="font-mono text-[11px] text-muted">{ts(s.status)}</span>
                    </span>
                    {s.fulfillment === 'pickup_lak' && (
                      <span className="font-mono text-[11px] text-text" data-testid={`pickup-tag-${s.id}`}>{tp('tag')}</span>
                    )}
                    {s.trackingNumber && s.fulfillment !== 'pickup_lak' && (
                      <span className="font-mono text-[11px] text-muted">
                        {s.carrier} · {t('tracking')} {s.trackingNumber}
                      </span>
                    )}
                    {/* ⭐ §43.11 (FS-11): liga solo si Skydropx la dio. */}
                    {s.fulfillment !== 'pickup_lak' && <TrackingLink url={s.trackingUrl} />}
                  </div>
                  <ShipmentTimeline events={s.timeline} className="mt-2" />

                  {/* Destinatario + dirección + total del retiro (contrato §5: addressSnapshot / montos). */}
                  {s.fulfillment !== 'pickup_lak' && (addressSummary(s.addressSnapshot) || s.totalCents != null) && (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted">
                      {addressSummary(s.addressSnapshot) && <span>{addressSummary(s.addressSnapshot)}</span>}
                      {addressSummary(s.addressSnapshot) && s.totalCents != null && <span aria-hidden>·</span>}
                      {s.totalCents != null && (
                        <span className="tabular">
                          {t('withdrawalTotal')}: {formatMoneyCents(s.totalCents, locale)}
                        </span>
                      )}
                    </div>
                  )}

                  <CancelledEmptiedNote shipment={s} className="mt-2 text-[13px] leading-[1.7] text-text" />
                  <PendingWithdrawalActions shipment={s} className="mt-3" />

                  {s.fulfillment === 'pickup_lak' && (
                    <div className="rule-note mt-3" data-testid={`pickup-block-${s.id}`}>
                      {s.pickupDeliveredAt ? (
                        <p className="text-[13px] text-text">{tp('delivered', { date: formatDateTimeMx(s.pickupDeliveredAt, locale) })}</p>
                      ) : (
                        s.pickup && (
                          <>
                            <p className="text-[13px] leading-[1.7] text-text">{tp('address', { address: s.pickup.address })}</p>
                            <p className="mt-1 text-[13px] leading-[1.7] text-muted">{tp('whatsappRule')}</p>
                            <p className="mt-1 text-[13px] leading-[1.7] text-muted">{tp('holdRule')}</p>
                            <a
                              href={s.pickup.whatsappUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`pickup-whatsapp-${s.id}`}
                              className="mt-3 inline-flex min-h-11 items-center border border-text bg-text px-5 font-mono text-[11px] uppercase tracking-label text-bg focus-visible:shadow-focus"
                            >
                              {tp('cta')}
                            </a>
                          </>
                        )
                      )}
                      {canCustomerCancelPickup(s) && (
                        <div className="mt-3">
                          <Button
                            variant="ghost"
                            size="sm"
                            data-testid={`pickup-cancel-${s.id}`}
                            onClick={() => {
                              setCancelDone(false);
                              setCancelError(null);
                              setCancelId(s.id);
                            }}
                          >
                            {tp('cancel')}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="mt-5">
                    <PipelineStepper steps={shipmentSteps} current={s.status} />
                  </div>

                  {/* Cartas incluidas en el retiro (folio, nombre, set): visibles en TODA etapa
                      (rastreo, contrato §5). */}
                  {(s.items?.length ?? 0) > 0 && (
                    <ul className="mt-5">
                      {s.items.map((it) => (
                        <li
                          key={it.inventoryItemId}
                          className="flex flex-wrap items-center gap-3 border-t border-border py-3 text-[13px] first:border-t-0"
                        >
                          <span className="tabular font-mono text-[11px] text-muted">{it.folio}</span>
                          <span className="min-w-0 flex-1 break-words text-text" lang="en">
                            {it.card.name}
                          </span>
                          {/* §37.7 / §37.8f / §60.2: la carta que no salió, se repone o se reembolsó lo dice aquí. */}
                          <OrderItemStatusLine refund={it.refund} className="basis-full" />
                          <span className="hidden truncate font-mono text-[11px] text-muted sm:block" lang="en">
                            {it.card.setName}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* §60.1 b: «Escríbenos» — una por retiro, solo ENTREGADO (antes no aparece). */}
                  {s.status === 'entregado' && (
                    <SupportContact email={support.contact} reference={s.id} kind="withdrawal" className="mt-5" />
                  )}
                </div>
              ))
            )}
          </QueryState>
        </div>
      </section>

      <Modal
        open={cancelId !== null}
        onClose={() => setCancelId(null)}
        title={tp('cancelTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelId(null)}>
              {tp('cancelKeep')}
            </Button>
            <Button
              variant="destructive"
              loading={cancelMutation.isPending}
              onClick={() => cancelId && cancelMutation.mutate(cancelId)}
            >
              {tp('cancelConfirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-text">{tp('cancelBody')}</p>
      </Modal>

      {/* §60.1 c: «Mis disputas» SOLO si tiene alguna — con cero, ni título ni vacío. */}
      {disputes.length > 0 && (
        <section className="gutter border-t border-border pb-14 pt-10">
          <h2 className="font-serif text-[20px] leading-tight text-text lg:text-[28px]">
            {t('dispute.myDisputes')}
          </h2>
          <div className="mt-5">
            {disputes.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-4"
              >
                <span className="flex items-center gap-3">
                  <span className="tabular font-mono text-[13px] text-text">{d.id}</span>
                  <StatusBadge domain="dispute" value={d.status} />
                </span>
                {d.deadlineAt && (
                  <span className="font-mono text-[11px] text-muted">
                    {t('dispute.deadline')} {new Date(d.deadlineAt).toLocaleDateString(locale)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
