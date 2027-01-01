'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getOrder } from '@/lib/api';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents, formatDate } from '@/lib/format';
import { CardImage } from '@/components/ui/CardImage';
import { AmountBreakdown, appliedDiscountOfOrder } from '@/components/ui/AmountBreakdown';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';
import { QueryState } from '@/components/ui/QueryState';
import { Link } from '@/i18n/navigation';
import { historicalCardMeta, historicalCardName } from '@/lib/historical-card';
import { OrderItemStatusLine } from '@/components/domain/OrderItemStatusLine';
import { OrderCreditSplit, RefundCredit, ManualRefundCredit } from '@/components/domain/store-credit/OrderCredit';
import { VersionChips } from '@/components/domain/VersionChip';
import { useVersionText } from '@/components/domain/VersionText';
import { OrderShipmentBlock } from '@/components/domain/OrderShipmentBlock';
import { SupportContact } from '@/components/domain/SupportContact';
import { useSupportContact } from '@/hooks/useSupportContact';
import { TRACKING_STATUS_KEY, TRACKING_STATUS_TONE } from '@/app/[locale]/pedido/tracking-status';
import { OrderAccessoryLines } from '@/components/domain/OrderAccessoryLines';
import { ResumePaymentAction } from '../ResumePaymentAction';

/**
 * 6f (detalle) — Repite el desglose del pago y deja la factura como acción
 * secundaria al pie de la columna de importes. Los artículos son renglones con
 * regla, no tarjetas.
 */
export function OrderDetailView({ orderId }: { orderId: string }) {
  const t = useTranslations('orders');
  const tm = useTranslations('mirror.order');
  const tShip = useTranslations('status.shipment');
  /** Motivo de cancelación traducido una sola vez; sin código conocido → `other` (nunca el texto crudo del servidor). */
  const cancelText = (reason?: string | null) => (reason && tm.has(`withdrawalCancel.${reason}`) ? tm(`withdrawalCancel.${reason}`) : tm('withdrawalCancel.other'));
  /** Traduce desde el enum; el `label` del servidor (ES) solo es respaldo ante un valor desconocido. ⛔ nunca el enum crudo. */
  const vaultStatusText = (vs: { status: string; label: string; cancelReason?: string }) => {
    const key = vs.status === 'cancelled' && vs.cancelReason && tm.has(`vaultCancelReason.${vs.cancelReason}`)
      ? `vaultCancelReason.${vs.cancelReason}`
      : `vaultStatusLabel.${vs.status}`;
    return tm('vaultStatus', { status: tm.has(key) ? tm(key) : vs.label });
  };
  const versionText = useVersionText();
  const tc = useTranslations('checkout');
  const tRoot = useTranslations();
  const locale = useLocale() as AppLocale;
  const [requested, setRequested] = useState(false);
  const query = useQuery({ queryKey: ['order', orderId], queryFn: () => getOrder(orderId) });
  // Suma de lo devuelto por carta (cifras del servidor, solo `submitted|succeeded`); ⛔ no se calcula
  // ningún reembolso aquí: se SUMAN importes ya decididos para una frase de encabezado.
  const partialRefund =
    query.data && query.data.publicStatus !== 'reembolsado'
      ? query.data.items.reduce((acc, it) => acc + (it.refund?.amountCents ?? (it.lineStatus === 'refunded' ? it.refundedCents ?? 0 : 0)), 0)
      : 0;
  const originRefunded = query.data?.fulfillmentMode === 'vault' && query.data.publicStatus === 'reembolsado';
  // §60.1 b · §PNL.1: «Escríbenos» SOLO en un pedido de envío directo cuyo envío está ENTREGADO
  // (el DTO del cliente trae UN `shipment`). Orden a bóveda: nunca (su entrega es el retiro).
  const showSupport =
    query.data?.fulfillmentMode === 'direct_ship' && query.data.shipment?.status === 'entregado';
  const support = useSupportContact();

  return (
    <QueryState
      isLoading={query.isLoading}
      isError={query.isError}
      error={query.error}
      onRetry={() => query.refetch()}
    >
      {query.data && (
        <div>
          {/* §33.3: enlace de vuelta a «Compras y ventas» encima del título del pedido. */}
          <div className="gutter pt-10 lg:pt-[46px]">
            <Link href="/orders" className="font-mono text-[11px] uppercase tracking-label text-muted hover:text-text">
              ← {t('back')}
            </Link>
          </div>
          <div className="gutter flex flex-wrap items-baseline justify-between gap-4 pb-5 pt-4">
            <h1 className="font-serif text-[22px] leading-[1.15] text-text lg:text-[30px]">
              {/* v1.68 §4-R.5: el folio real; el id solo si el servidor manda `null`. */}
              {t('orderNumber', { id: query.data.orderNumber ?? query.data.id })}
            </h1>
            <span className="flex items-center gap-2 font-mono text-[11px] text-muted">
              {/* v1.80.2 (§37.12, PS-UI-1): el pedido se titula con `publicStatus` y los rótulos del
                  seguimiento; ⛔ nunca `status.order.settled` («Liquidada») al cliente. Solo contra un
                  backend anterior (sin `publicStatus`) se cae al badge de siempre. */}
              {query.data.publicStatus ? (
                <span
                  data-testid="order-public-status"
                  className={`font-mono text-[11px] uppercase tracking-label ${TRACKING_STATUS_TONE[query.data.publicStatus]}`}
                >
                  {tRoot(TRACKING_STATUS_KEY[query.data.publicStatus])}
                </span>
              ) : (
                <StatusBadge domain="order" value={query.data.status} />
              )}
              <span aria-hidden>·</span>
              {formatDate(query.data.createdAt, locale)}
            </span>
          </div>
          {/* §37.7: si hubo devolución parcial, se dice arriba de todo, con la cifra del servidor. */}
          {partialRefund > 0 && (
            <p className="gutter pb-4 text-sm text-text" data-testid="order-refunded-partial">
              {t('refundedPartial', { amount: formatMoneyCents(partialRefund, locale) })}
            </p>
          )}

          <div className="grid border-t border-border lg:grid-cols-[1fr_400px]">
            <div className="gutter border-b border-border pb-12 pt-6 lg:border-b-0 lg:border-r">
              <h2 className="eyebrow">{t('items')}</h2>
              <div className="mt-2.5">
                {query.data.items.map((it) => {
                  /*
                   * RENDER DEGRADADO POR CAMPO (contrato §4 «Tolerancia del histórico» punto 4;
                   * ARCHITECTURE §5.2.9). Ésta es la ÚNICA superficie que lee del histórico: su
                   * `card` es `HistoricalOrderItemCardDTO` y CUALQUIER hecho puede faltar.
                   * Interpolarlos a pelo pintaba la línea MUDA —`{it.card.name}` con `name`
                   * ausente rinde cadena vacía, y el `alt` de la miniatura salía `null`—: el
                   * importe estaba bien y aun así la línea no decía nada.
                   * ⛔ El hueco NO se rellena con `GET /catalog/cards/:cardId` ni con ninguna
                   * otra consulta: sería re-resolver un hecho congelado desde el cliente
                   * (§5.2.2). El acta dice lo que registró; si no lo registró, lo dice también.
                   */
                  const { text: itemName, hasName } = historicalCardName(it.card, t('item.unknownCard'));
                  const meta = historicalCardMeta(it.card);
                  return (
                    <div
                      key={it.inventoryItemId}
                      className="flex items-center gap-[18px] border-b border-border py-4 last:border-b-0"
                    >
                      <div className="w-11 shrink-0">
                        {/* `alt` SIEMPRE con texto (WCAG 1.1.1): el nombre real o la etiqueta
                            neutra. Sin `cardId` la imagen es `null` por construcción y aquí
                            queda el pozo de papel quieto, que es el placeholder del contrato. */}
                        <CardImage src={it.card.imageSmallUrl} alt={itemName} className="p-1" />
                      </div>
                      <div className="min-w-0 flex-1">
                        {hasName ? (
                          // datos de catálogo en inglés → lang="en" (DESIGN_SYSTEM §9.2)
                          <span className="text-[15px] text-text" lang="en">
                            {itemName}
                          </span>
                        ) : (
                          /* Etiqueta neutra: mono en versalitas muted, el mismo tratamiento que
                             el resto de etiquetas honestas del sistema (§7.3). Debe leerse
                             DELIBERADA —«esto no consta»— y no como un fallo de carga. NO lleva
                             `lang="en"`: es copy de la interfaz, no un nombre de catálogo. */
                          <span
                            title={t('item.unknownCardHint')}
                            className="font-mono text-[11px] uppercase leading-none tracking-[0.08em] text-muted"
                          >
                            {itemName}
                          </span>
                        )}
                        {/* §IDS.5: versión CONGELADA en el `OrderItem` (no de la pieza): insignias + la línea muted sin el idioma (petición 8). */}
                        <VersionChips version={it.version} size="tile" className="mt-1.5" testId="order-line-version-chips" />
                        {versionText.detail(it.version) && (
                          <p className="mt-1 text-[12px] leading-snug text-muted" data-testid="order-line-version-text">
                            {versionText.detail(it.version)}
                          </p>
                        )}
                        {/* Fragmentos que el acta no registró: se OMITEN. Sin renglón vacío. */}
                        {meta && (
                          <p lang="en" className="mt-1.5 font-mono text-[11px] text-muted">
                            {meta}
                          </p>
                        )}
                        {/* §37.7 / §37.8f / §37.10d: qué pasó con esta carta, si pasó algo. */}
                        {it.lineStatus && it.lineStatus !== 'refunded' && (
                          <p data-testid={`order-line-status-${it.inventoryItemId}`} data-line-status={it.lineStatus} className="mt-1.5 font-mono text-[11px] uppercase tracking-label text-muted">
                            {tm(`lineStatus.${it.lineStatus}`)}
                          </p>
                        )}
                        <OrderItemStatusLine refund={it.refund} refundedCents={it.lineStatus === 'refunded' ? it.refundedCents : null} originRefunded={originRefunded} className="mt-1.5" />
                      </div>
                      {/* El dinero NO vive en el blob (`unitPriceCents` es columna propia de
                          `OrderItem`): un snapshot incompleto no mueve un centavo.
                          💰 §DSC I-3 (914): con código, `unitPriceCents` es lo COBRADO; la línea muestra el exhibido que
                          proyecta el servidor (`unitPriceBeforeDiscountCents`, v1.110.3), como el checkout. ⛔ Sin sumar (DCO-F6). */}
                      <span className="tabular shrink-0 text-[15px] text-text" data-testid={`order-item-price-${it.inventoryItemId}`}>
                        {formatMoneyCents(it.unitPriceBeforeDiscountCents ?? it.unitPriceCents, locale)}
                      </span>
                    </div>
                  );
                })}
              </div>
              {/* §BOVEDA-WA-ACC_3/_4 (espejo): accesorios y energías, con faltante y reembolso. Mismo bloque que el seguimiento. */}
              {(query.data.accessoryLines?.length ?? 0) > 0 && (
                <>
                  <h2 className="eyebrow mt-8">{tm('accessories.label')}</h2>
                  <OrderAccessoryLines lines={query.data.accessoryLines!} locale={locale} t={tm} testId="order-accessories" />
                </>
              )}
            </div>

            <aside className="gutter h-fit pb-12 pt-6 lg:px-10">
              {/* §37.12 «Tu envío»: solo cuando el contrato manda `shipment`/`fulfillmentMode` (aditivo). */}
              {(query.data.shipment !== undefined || query.data.fulfillmentMode) && (
                <OrderShipmentBlock
                  shipment={query.data.shipment}
                  publicStatus={query.data.publicStatus}
                  fulfillmentMode={query.data.fulfillmentMode}
                  className="mb-8 border-b border-border pb-8"
                />
              )}
              {showSupport && (
                <SupportContact
                  email={support.contact}
                  reference={query.data.orderNumber ?? query.data.id}
                  kind="order"
                  className="mb-8 border-t-0 border-b pb-8 pt-0"
                />
              )}
              {/* §BOVEDA-WA-ACC_4 §4.2 (espejo): lo que el servidor manda de envío, reembolsos y retiros; ⛔ sin cálculo. */}
              {query.data.vaultStatus && (
                <p className="mb-6 text-sm text-text" data-testid="order-vault-status">
                  {vaultStatusText(query.data.vaultStatus)}
                </p>
              )}
              {(query.data.vaultPieces?.length ?? 0) > 0 && (
                <section className="mb-8 border-b border-border pb-8" data-testid="order-vault-pieces" aria-label={tm('vaultPiecesTitle')}>
                  <h2 className="eyebrow">{tm('vaultPiecesTitle')}</h2>
                  <ul className="mt-2">
                    {query.data.vaultPieces!.map((p) => (
                      <li key={p.inventoryItemId} data-piece-state={p.physical.state} className="flex flex-wrap items-center justify-between gap-3 py-1 text-sm text-text">
                        <span lang="en">{p.cardName}</span>
                        <span className="font-mono text-[11px] uppercase tracking-label text-muted">{tm(`pieceState.${p.physical.state}`)}</span>
                        {p.withdrawal && (
                          <span data-testid={`order-piece-withdrawal-${p.inventoryItemId}`} className="basis-full font-mono text-[11px] text-muted">
                            {p.withdrawal.status === 'cancelado'
                              ? cancelText(p.withdrawal.cancelReason)
                              : tm.has(`withdrawalStatus.${p.withdrawal.status}`) ? tm(`withdrawalStatus.${p.withdrawal.status}`) : p.withdrawal.statusLabel}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {(query.data.shipments?.length ?? 0) > 0 && (
                <section className="mb-8 border-b border-border pb-8" data-testid="order-shipments" aria-label={tm('shipmentsTitle')}>
                  <h2 className="eyebrow">{tm('shipmentsTitle')}</h2>
                  <ul className="mt-2">
                    {query.data.shipments!.map((sh) => (
                      <li key={sh.id} data-shipment-status={sh.status} className="py-2 font-mono text-[12px] text-text">
                        {tm('shipmentRow', { status: tShip(sh.status), carrier: sh.carrier ?? tm('noCarrier'), tracking: sh.trackingNumber ?? tm('noTracking') })}
                        {sh.status === 'cancelado' && sh.cancelReason && tm.has(`withdrawalCancel.${sh.cancelReason}`) && <> · {cancelText(sh.cancelReason)}</>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {typeof query.data.shippingFeeCents === 'number' && query.data.shippingFeeCents > 0 && (
                <p className="mb-6 flex items-center justify-between text-sm text-text" data-testid="order-shipping-fee" data-cents={query.data.shippingFeeCents}>
                  <span>{tm('shippingFee')}</span>
                  <span className="tabular">{formatMoneyCents(query.data.shippingFeeCents, locale)}</span>
                </p>
              )}
              <AmountBreakdown
                breakdown={query.data.breakdown}
                variant="purchase"
                discount={appliedDiscountOfOrder(query.data.breakdown, query.data.discount)}
              />
              <OrderCreditSplit split={query.data.storeCredit} />
              {(query.data.refunds?.length ?? 0) > 0 && (
                <section className="mt-6" data-testid="order-refunds" aria-label={tm('refundsTitle')}>
                  <h2 className="eyebrow">{tm('refundsTitle')}</h2>
                  <ul className="mt-2">
                    {query.data.refunds!.map((r, i) => (
                      <li key={i} data-refund-state={r.state} data-cents={r.amountCents} className="flex flex-wrap items-center justify-between py-1 text-sm text-text">
                        <span className="text-muted">{tm(`refundState.${r.state}`)}</span>
                        <span className="tabular">{formatMoneyCents(r.amountCents, locale)}</span>
                        <RefundCredit state={r.state} cents={r.creditCents} card={r.cardCents} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {(query.data.manualRefunds?.length ?? 0) > 0 && (
                <section className="mt-6" data-testid="order-manual-refunds" aria-label={tm('manualRefundsTitle')}>
                  <h2 className="eyebrow">{tm('manualRefundsTitle')}</h2>
                  <ul className="mt-2">
                    {query.data.manualRefunds!.map((r, i) => (
                      <li key={i} data-refund-state={r.state} data-cents={r.amountCents} className="flex flex-wrap items-center justify-between py-1 text-sm text-text">
                        <span className="text-muted">{tm(`manualRefundState.${r.state}`)}</span>
                        <span className="tabular">{formatMoneyCents(r.amountCents, locale)}</span>
                        <ManualRefundCredit cents={r.creditCents} transfer={r.transferCents} />
                      </li>
                    ))}
                  </ul>
                </section>
              )}
              {/* v1.68 §4-R.5: `pending` con reserva viva ⇒ «Reanudar pago» (vuelve a /checkout). */}
              <ResumePaymentAction order={query.data} className="mt-6" />

              <div className="mt-7 flex items-center justify-between border-t border-border pt-4 text-[13px] text-muted">
                <span>{t('cfdiStatusLabel')}</span>
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-text">
                  {query.data.cfdiStatus}
                </span>
              </div>

              {requested || query.data.invoiceRequested ? (
                <p className="mt-4 font-mono text-[11px] leading-relaxed text-muted">{tc('cfdiNotice')}</p>
              ) : (
                <>
                  <Button variant="secondary" className="mt-4 w-full" onClick={() => setRequested(true)}>
                    {t('requestInvoice')}
                  </Button>
                  <p className="mt-3.5 font-mono text-[11px] leading-relaxed text-muted">{tc('cfdiNotice')}</p>
                </>
              )}
            </aside>
          </div>
        </div>
      )}
    </QueryState>
  );
}
