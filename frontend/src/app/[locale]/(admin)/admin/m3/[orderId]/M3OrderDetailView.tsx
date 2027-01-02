'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { VersionChips } from '@/components/domain/VersionChip';
import { PatternBadge } from '@/components/domain/PatternField';
import { PICKING_SUMMARY_KEY } from '@/hooks/usePickingSummary';
import { chargebackInventory, getAdminOrder, reclaimVault, recordShippedRefundReason, refundToManual, retryRefund } from '@/lib/api';
import { asApiError } from '@/lib/api-client';
import { useRole } from '@/lib/role';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { Banner } from '@/components/ui/Banner';
import { OrderFailureReason } from '@/components/domain/OrderFailureReason';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Textarea } from '@/components/ui/Textarea';
import { AmountBreakdown, appliedDiscountOfOrder } from '@/components/ui/AmountBreakdown';
import { formatDateTimeMx, formatMoneyCents } from '@/lib/format';
import { historicalCardMeta, historicalCardName } from '@/lib/historical-card';
import { cn } from '@/lib/cn';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import type { AdminOrderDetailDTO, ChargebackInventoryRequest, PaymentRefundDTO, ShippedRefundReason, VaultPieceDTO } from '@/types/contract';
import { ADMIN_ORDER_KEY, RefundOrderDialog, refundDialogOrderOfDetail, shippedRefundKey } from '../RefundOrderDialog';
import { ShippedReasonFieldset } from '../ShippedReasonFieldset';
import { VaultPiecesList } from '../VaultPiecesList';
import { inventorySearchHref, lineCardFacts, lineFulfillment, piecesExceptUnassigned } from '@/lib/api/vault-unassigned';
import { CardImage } from '@/components/ui/CardImage';
import { SealedPhoto } from '@/components/domain/SealedPhoto';
import { useFinishLabel } from '@/lib/finish-label';
import { RefundDeliveredItemDialog, type DeliveredRefundTarget } from '../RefundDeliveredItemDialog';
import { RefundAccessoryLineDialog, type AccessoryRefundTarget } from '../RefundAccessoryLineDialog';
import { WhatsappButton } from '../../m4/WhatsappButton';
import { PickupNoData } from '../../m4/PickupNoData';
import { energyBreakdown } from '@/lib/accessories';
import { OrderCreditSplit, CreditOfTotal, ManualCreditSplit } from '@/components/domain/store-credit/OrderCredit';

const DASH = '—';
const TAG = 'font-mono text-[11px] uppercase tracking-[0.06em]';
const LABEL = `${TAG} text-muted`;

/**
 * «Envío a»: la misma forma que «Pedidos por preparar» (M4, `ShipPreparationCard`): Para / calle / ciudad · CP · país / Tel.
 * Lee `shippingAddressSnapshot` (el rol `vault_operator` también lo ve: es la misma dirección que ya ve en M4).
 */
/** §CREDITO-TIENDA C1: alguna fila del pedido devuelve (toda o en parte) como crédito. */
function hasCreditRefund(o: AdminOrderDetailDTO): boolean {
  return [...(o.refunds ?? []), ...(o.manualRefunds ?? [])].some((r) => !!r.creditCents);
}

function ShipToBlock({ order }: { order: AdminOrderDetailDTO }) {
  const td = useTranslations('admin.m3.detail');
  const tm4 = useTranslations('admin.m4');
  const s = (order.shippingAddressSnapshot ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof s[k] === 'string' ? (s[k] as string).trim() : '');
  const street = [str('line1'), str('line2'), str('neighborhood')].filter(Boolean).join(', ');
  const place = [str('city'), str('state')].filter(Boolean).join(', ');
  const hasAddress = Boolean(street || place || str('postalCode'));
  return (
    <div className="flex flex-col gap-1 text-sm text-text" data-testid="m3-ship-to">
      <span className={LABEL}>{td('shipTo')}</span>
      {!hasAddress ? (
        <p className="text-muted" data-testid="m3-ship-to-missing">{td('shipToMissing')}</p>
      ) : (
        <>
          {str('recipientName') && (
            <p>
              <span className={LABEL}>{tm4('recipient')}</span> <span>{str('recipientName')}</span>
            </p>
          )}
          <p>{street || DASH}</p>
          <p>
            {place}
            {place && ' · '}
            <span className={LABEL}>{tm4('postalCode')}</span> <span className="tabular">{str('postalCode') || DASH}</span>
            {str('country') && ` · ${str('country')}`}
          </p>
          {str('phone') && (
            <p>
              <span className={LABEL}>{tm4('phone')}</span> <span className="tabular">{str('phone')}</span>
              <WhatsappButton phone={str('phone')} recipientName={str('recipientName')} folio={order.orderNumber ?? order.id} testId="m3-whatsapp" />
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** §CONTACTO §3.4: quién recoge y su domicilio (anidado en el snapshot: no se envía nada a él). */
function PickupCustomerBlock({ order }: { order: AdminOrderDetailDTO }) {
  const tm4 = useTranslations('admin.m4');
  const s = (order.shippingAddressSnapshot ?? {}) as Record<string, unknown>;
  const text = (o: Record<string, unknown>, k: string) => (typeof o[k] === 'string' ? (o[k] as string).trim() : '');
  const name = text(s, 'recipientName');
  const phone = text(s, 'phone');
  const a = s.address !== null && typeof s.address === 'object' ? (s.address as Record<string, unknown>) : null;
  const folio = order.orderNumber ?? order.id;
  if (!name && !phone) {
    return <PickupNoData email={order.customer?.email ?? order.guestEmail} folio={folio} testId="m3-pickup-nodata" />;
  }
  return (
    <div className="flex flex-col gap-1" data-testid="m3-pickup-customer">
      {name && <p>{name}</p>}
      {phone && (
        <p>
          <span className={LABEL}>{tm4('phone')}</span> <span className="tabular">{phone}</span>
          <WhatsappButton phone={phone} recipientName={name} folio={folio} isLak testId="m3-whatsapp" />
        </p>
      )}
      {a && (
        <div className="flex flex-col gap-1" data-testid="m3-pickup-address">
          <span className={LABEL}>{tm4('pickupContact.addressTitle')}</span>
          <p className="[overflow-wrap:anywhere]">{[text(a, 'line1'), text(a, 'line2'), text(a, 'neighborhood')].filter(Boolean).join(', ') || DASH}</p>
          <p>
            {[text(a, 'city'), text(a, 'state')].filter(Boolean).join(', ')} · <span className={LABEL}>{tm4('postalCode')}</span>{' '}
            <span className="tabular">{text(a, 'postalCode') || DASH}</span>
          </p>
          {text(a, 'references') && <p className="[overflow-wrap:anywhere]">{text(a, 'references')}</p>}
        </div>
      )}
    </div>
  );
}

/**
 * **Detalle M3 de una orden** (`DESIGN_SYSTEM §37.10/§37.11a`). Cliente (el comprador), cartas, envíos de este
 * pedido (enlace a «Pedidos por preparar»), reembolsos del libro y —solo súper-admin— transferencias SPEI y
 * «Pasar a transferencia» sobre una fila `failed`; en una compra a bóveda, `vaultPieces` con «Reclamar»
 * (`reclaim-vault`, v1.80.6 con selección por carta) y la confirmación física (`chargeback-inventory`).
 */
const SEALED_SUBTYPES = new Set(['box', 'etb', 'bundle', 'tin', 'blister', 'upc', 'collection']);

export function M3OrderDetailView({ orderId }: { orderId: string }) {
  const t = useTranslations('admin.m3');
  const td = useTranslations('admin.m3.detail');
  const tAdm = useTranslations('admin');
  const tSealedSub = useTranslations('status.sealedSubtype');
  const tv = useTranslations('admin.m3.vaultRefund');
  const tr = useTranslations('admin.m3.refunds');
  const tcr = useTranslations('storeCredit.admin.refund');
  const tsh = useTranslations('admin.m3.shipments');
  const tRole = useTranslations('admin.m3.role');
  const tRefund = useTranslations('status.paymentRefund');
  const tManual = useTranslations('admin.manualRefunds');
  const tManualStatus = useTranslations('status.manualRefund');
  const tShipStatus = useTranslations('status.shipment');
  const trr = useTranslations('admin.m3.refundReview');
  const tsr = useTranslations('admin.m3.shippedReason');
  const tOrders = useTranslations('orders');
  const tc = useTranslations('common');
  const tfu = useTranslations('admin.m3.fulfillment');
  const tfail = useTranslations('admin.m3.failure');
  const finishLabel = useFinishLabel();
  const tm = useTranslations('admin');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const getError = useErrorMessage('operator');
  const qc = useQueryClient();

  const query = useQuery({ queryKey: [...ADMIN_ORDER_KEY, orderId], queryFn: () => getAdminOrder(orderId) });
  const o = query.data ?? null;

  const [refundOpen, setRefundOpen] = useState(false);
  const [notice, setNotice] = useState<{ role: 'status' | 'alert'; text: string; link?: { href: string; label: string } } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reclaimOpen, setReclaimOpen] = useState<VaultPieceDTO[] | null>(null);
  const [reclaimPicked, setReclaimPicked] = useState<string[]>([]);
  const [reclaimUnpacked, setReclaimUnpacked] = useState(false);
  const [reclaimNote, setReclaimNote] = useState('');
  const [invOutcome, setInvOutcome] = useState<ChargebackInventoryRequest['outcome'] | ''>('');
  const [invNote, setInvNote] = useState('');
  const [toManualTarget, setToManualTarget] = useState<PaymentRefundDTO | null>(null);
  // §60.3 — «Reembolsar esta carta» (pedido directo ENTREGADO, súper-admin).
  const [deliveredTarget, setDeliveredTarget] = useState<DeliveredRefundTarget | null>(null);
  const tdr = useTranslations('admin.m3.deliveredRefund');
  // 💰 §AC.10 (2) + v1.86.2 — «Reembolsar unidades» de un renglón de accesorio entregado (súper-admin).
  const [accTarget, setAccTarget] = useState<AccessoryRefundTarget | null>(null);
  const tacc = useTranslations('admin.m3.accessories');
  const taccessories = useTranslations('accessories');
  // §40.3 (c) — registro ÚNICO del motivo de un reembolso tras el envío hecho desde Stripe.
  const [reviewReason, setReviewReason] = useState<ShippedRefundReason | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewConfirmOpen, setReviewConfirmOpen] = useState(false);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (reclaimOpen || toManualTarget || reviewConfirmOpen) cancelRef.current?.focus();
  }, [reclaimOpen, toManualTarget, reviewConfirmOpen]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ADMIN_ORDER_KEY });
    void qc.invalidateQueries({ queryKey: ['admin-orders'] });
    void qc.invalidateQueries({ queryKey: ['admin-preparation-queue'] });
    void qc.invalidateQueries({ queryKey: PICKING_SUMMARY_KEY });
  };

  const isVault = o?.fulfillmentMode === 'vault';
  // §BOVEDA-COBRADA-SIN-PIEZAS: alguna línea «requiere atención» ⇒ explicación corta de qué puede hacer el dueño.
  const needsAttention = (o?.items ?? []).some((it) => lineFulfillment(it, false)?.kind === 'attention');
  const packed = (o?.vaultPieces ?? []).filter((p) => p.state === 'in_packed_withdrawal');
  const pendingConfirm = (o?.vaultPieces ?? []).filter((p) => p.pendingConfirmation);

  const reclaim = useMutation({
    mutationFn: (v: { note: string; confirmUnpacked: boolean; inventoryItemIds?: string[] }) => reclaimVault(orderId, v),
    onMutate: () => setError(null),
    onSuccess: (res) => {
      setReclaimOpen(null);
      setReclaimNote('');
      setReclaimUnpacked(false);
      setNotice({ role: 'status', text: res.reclaimed.length > 0 ? tv('reclaim.done', { count: res.reclaimed.length }) : tv('reclaim.nothing') });
      refresh();
    },
    onError: (e) => {
      setReclaimOpen(null);
      const err = asApiError(e);
      if (err?.status === 409 && err.code === 'CONFLICT' && err.details?.reason === 'not_closed') setError(tv('reclaim.notClosed'));
      else if (err?.status === 409 && err.code === 'CONFLICT' && err.details?.reason === 'not_vault') setError(tv('reclaim.notVault'));
      else setError(getError(e));
    },
  });

  const inventory = useMutation({
    mutationFn: (body: ChargebackInventoryRequest) => chargebackInventory(orderId, body),
    onMutate: () => setError(null),
    onSuccess: (res) => {
      setInvNote('');
      setInvOutcome('');
      setNotice({ role: 'status', text: tv('inventory.done', { outcome: res.outcome }) });
      refresh();
    },
    onError: (e) => {
      const err = asApiError(e);
      if (err?.status === 409 && err.code === 'CONFLICT') {
        setError(o?.chargebackNeedsManual ? tv('inventory.conflict') : tv('inventory.alreadyResolved'));
        refresh();
      } else setError(getError(e));
    },
  });

  const toManual = useMutation({
    mutationFn: (refundId: string) => refundToManual(refundId),
    onMutate: () => setError(null),
    onSuccess: (res) => {
      setToManualTarget(null);
      setNotice({ role: 'status', text: tManual('toManual.done', { link: res.id }), link: { href: `/admin/manual-refunds/${res.id}`, label: tr('viewTransfer') } });
      refresh();
    },
    onError: (e) => {
      setToManualTarget(null);
      const err = asApiError(e);
      if (err?.status === 409 && err.code === 'REFUND_NOT_CONVERTIBLE') {
        const status = err.details?.status;
        setError(typeof status === 'string' ? tManual('toManual.notConvertibleStatus', { status: tRefund.has(status) ? tRefund(status) : status }) : tManual('toManual.notConvertibleKind'));
      } else if (err?.status === 409 && err.code === 'CASE_ORIGIN_NOT_SETTLED') {
        // v1.84 LIVE-5 (§14.5): con `reason` la orden sigue `settled` y el motivo es del COBRO ⇒ el mensaje sigue a `reason`.
        const reason = err.details?.reason === 'charge_disputed' || err.details?.reason === 'payment_other_mode' ? err.details.reason : 'status';
        setError(tManual('toManual.originNotSettled', { reason, status: String(err.details?.originStatus ?? 'refunded') }));
      } else setError(getError(e));
    },
  });

  /**
   * 💰 `POST /admin/orders/:id/shipped-refund-reason` (§M4-SHIP.18.12 (6)). Solo registra: ⛔ no mueve dinero, cartas
   * ni correos. Registro FINAL: el `409 …ALREADY_SET` nombra el motivo que ganó (traducido, ⛔ crudo).
   */
  const recordReview = useMutation({
    mutationFn: (v: { reason: ShippedRefundReason; note: string }) =>
      recordShippedRefundReason(orderId, { reason: v.reason, ...(v.note.trim() ? { note: v.note.trim() } : {}) }),
    onMutate: () => setError(null),
    onSuccess: (res, v) => {
      setReviewConfirmOpen(false);
      setReviewNote('');
      setReviewReason(null);
      setNotice({ role: 'status', text: res.outcome === 'already_recorded' ? trr('alreadyRecorded') : trr('recorded', { reason: tsr(v.reason) }) });
      refresh();
      void qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (e) => {
      setReviewConfirmOpen(false);
      const err = asApiError(e);
      if (err?.status === 409 && err.code === 'SHIPPED_REFUND_REASON_ALREADY_SET') {
        const won = err.details?.reason;
        setError(trr('error.alreadySet', { reason: typeof won === 'string' && tsr.has(won) ? tsr(won) : '—' }));
        refresh();
      } else if (err?.status === 409 && err.code === 'SHIPPED_REFUND_REASON_NOT_APPLICABLE') {
        setError(trr('error.notApplicable'));
        refresh();
      } else if (err?.status === 403 && err.code === 'MONEY_OUT_FORBIDDEN') {
        setError(trr('error.forbidden'));
      } else if (err?.status === 400 && err.code === 'VALIDATION_ERROR') {
        // Conserva lo elegido.
        setError(trr('error.invalid'));
      } else setError(getError(e));
    },
  });

  const retry = useMutation({
    mutationFn: (refundId: string) => retryRefund(refundId),
    onSuccess: (res) => {
      setNotice({ role: 'status', text: res.creditCents && res.creditCents >= res.amountCents ? tcr(`status.${res.status}`) : tRefund(res.status) });
      refresh();
    },
    onError: (e) => setError(getError(e)),
  });

  const customerName = o?.customer?.fullName?.trim() || (o?.customer ? t('nameMissing') : o?.guestEmail ? t('guest') : DASH);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/admin/m3" className="font-mono text-[11px] uppercase tracking-label text-muted hover:text-text">
          ← {td('back')}
        </Link>
      </div>
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error} onRetry={() => query.refetch()}>
        {o && (
          <div className="flex flex-col gap-6">
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h1 className="text-h1 font-bold">{td('title', { ref: o.orderNumber ?? o.id })}</h1>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <StatusBadge domain="order" value={o.status} />
                  {o.fulfillmentMode && <span className={cn(TAG, 'text-muted')}>{td(`mode.${o.fulfillmentMode}`)}</span>}
                  {o.status === 'pending' && o.paymentMethod === 'spei' && (
                    <span className={cn(TAG, 'text-accent')} data-testid="m3-waiting-transfer">{tAdm('m4.statusActions.inPerson.waitingTransferTag')}</span>
                  )}
                  {o.fulfillmentMode && o.fulfillment === 'pickup_lak' && (
                    <span className={cn(TAG, 'text-text')} data-testid="m3-pickup-lak">{tAdm('m4.statusActions.inPerson.pickupTag')}</span>
                  )}
                  <span className="tabular text-muted">{formatDateTimeMx(o.createdAt, locale)}</span>
                </div>
                {o.status === 'pending' && o.paymentMethod === 'spei' && o.payment && (
                  <p className="text-sm text-text" data-testid="m3-spei-status">
                    {td('speiLine', {
                      received: formatMoneyCents(o.speiReceivedCents ?? 0, locale),
                      remaining: formatMoneyCents(o.payment.amountRemainingCents, locale),
                      expires: formatDateTimeMx(o.paymentExpiresAt ?? o.payment.expiresAt, locale),
                    })}
                  </p>
                )}
                <p className="text-sm text-text" data-testid="m3-customer">
                  <span className={LABEL}>{td('customer')}</span> {customerName}
                  {o.customer?.email && <span className="text-muted"> · {o.customer.email}</span>}
                  {!o.customer && o.guestEmail && <span className="text-muted"> · {o.guestEmail}</span>}
                </p>
                {o.fulfillmentMode === 'direct_ship' && (o.fulfillment ?? 'ship') === 'ship' && <ShipToBlock order={o} />}
                {o.fulfillmentMode === 'direct_ship' && o.fulfillment === 'pickup_lak' && (
                  <div className="flex flex-col gap-1 text-sm text-text" data-testid="m3-ship-to">
                    <span className={LABEL}>{td('shipTo')}</span>
                    <p data-testid="m3-ship-to-pickup">{td('shipToPickup')}</p>
                    {o.pickup?.address && <p className="[overflow-wrap:anywhere]">{o.pickup.address}</p>}
                    <PickupCustomerBlock order={o} />
                  </div>
                )}
                {/* 💰 §DSC-UX.5 / §DSC.6 (914): fila «Código» del pedido en Ventas; la de «Descuento (CÓDIGO)» va en el desglose. */}
                {o.discount && (
                  <p className="text-sm text-text" data-testid="m3-discount-code">
                    <span className={LABEL}>{td('discountCode')}</span> <span className="font-mono font-semibold">{o.discount.code}</span>
                  </p>
                )}
              </div>
              <div className="flex flex-col items-end gap-2">
                <p className="tabular text-lg font-semibold text-text" data-testid="m3-total">{formatMoneyCents(o.breakdown.totalCents, locale)}</p>
                {o.status === 'settled' && (
                  <Button variant="destructive" size="sm" disabled={!isSuperAdmin} title={!isSuperAdmin ? tm('masked') : undefined} onClick={() => setRefundOpen(true)} data-testid="m3-refund-cta">
                    {t('refund')}
                  </Button>
                )}
              </div>
            </header>

            {notice && (
              <Banner key={notice.text} variant="info" role={notice.role} dismissible>
                <p className="text-sm text-text" data-testid="m3-notice">
                  {notice.text}
                </p>
                {notice.link && (
                  <Link href={notice.link.href} className="text-text underline underline-offset-4 hover:text-accent">
                    {notice.link.label}
                  </Link>
                )}
              </Banner>
            )}
            {error && (
              <Banner variant="danger" role="alert" title={tc('errorTitle')}>
                {error}
              </Banner>
            )}
            {o.chargebackNeedsManual && (
              <Banner variant="warning" role="status" title={td('needsManual')}>
                {td('needsManualBody')}
              </Banner>
            )}
            {/* §40.3 (c-1): el predicado es del servidor (`fullRefundReview.pending`), ⛔ no se recalcula aquí. */}
            {o.fullRefundReview?.pending === true && (
              <Banner variant="warning" role="status" title={trr('bannerTitle')}>
                <span data-testid="m3-refund-review-banner">{trr('bannerBody')}</span>
              </Banner>
            )}
            {/* §40.4 + contrato v1.80.8.7 (A-1): ⇔ `refunded ∧ settledAt === null`. ⛔ Clave ausente ≠ null. */}
            {o.status === 'refunded' && o.settledAt === null && (
              <Banner variant="info" role="status" title={t('unsettledRefund.title')}>
                <span data-testid="m3-unsettled-refund">{t('unsettledRefund.body')}</span>
              </Banner>
            )}

            {/* §PEDIDOS-FALLIDOS (PF-12): motivo + código técnico secundario + estado del correo de recuperación. */}
            {o.status === 'failed' && (
              <section className="flex flex-col gap-1 border border-border bg-surface p-4 text-sm" data-testid="m3-failure-panel">
                <h2 className="text-h2 font-semibold">{tfail('label')}</h2>
                <OrderFailureReason reason={o.failureReason} detail={o.failureDetail} withHint showTechnical testId="m3-failure-reason" />
                <p className="text-muted" data-testid="m3-recovery-email">
                  {o.recoveryEmailSentAt
                    ? tfail('recoverySent', { date: formatDateTimeMx(o.recoveryEmailSentAt, locale) })
                    : tfail('recoveryNotSent')}
                </p>
              </section>
            )}

            <div className="grid gap-8 lg:grid-cols-[1fr_360px]">
              <div className="flex flex-col gap-8">
                {/* §40.3 (c): formulario ÚNICO (súper-admin) o el texto del operador — antes de «Cartas». */}
                {o.fullRefundReview?.pending === true &&
                  (isSuperAdmin ? (
                    <section className="flex flex-col gap-3" data-testid="m3-refund-review">
                      <h2 className="text-h2 font-semibold">{trr('formTitle')}</h2>
                      <ShippedReasonFieldset name="m3-refund-review-reason" legend={trr('legend')} value={reviewReason} onChange={setReviewReason} />
                      <Textarea label={trr('noteLabel')} value={reviewNote} maxLength={500} counter={{ max: 500 }} onChange={(e) => setReviewNote(e.target.value)} />
                      <p className="text-xs text-muted">{trr('effect')}</p>
                      <Button variant="primary" className="self-start" disabled={reviewReason === null || recordReview.isPending} loading={recordReview.isPending} onClick={() => setReviewConfirmOpen(true)}>
                        {trr('cta')}
                      </Button>
                    </section>
                  ) : (
                    <p className="text-sm text-muted" data-testid="m3-refund-review-operator">
                      {trr('operatorOnly')}
                    </p>
                  ))}
                {/* §40.3 (d): lectura del motivo ya registrado — los dos roles, ⛔ sin editar. */}
                {o.fullRefundReview?.afterShipment === true && o.fullRefundReview.pending === false && (
                  <section className="flex flex-col gap-1 text-sm text-text" data-testid="m3-refund-review-done">
                    <h2 className="text-h2 font-semibold">{trr('doneTitle')}</h2>
                    {o.fullRefundReview.reason && <p>{trr('reasonLine', { reason: tsr(o.fullRefundReview.reason) })}</p>}
                    {o.fullRefundReview.note !== null && <p>{trr('noteLine', { note: o.fullRefundReview.note })}</p>}
                    {o.fullRefundReview.recordedAt && (
                      <p className="tabular text-muted">
                        {trr('byLine', {
                          name: o.fullRefundReview.recordedBy?.name?.trim() || t('nameMissing'),
                          date: formatDateTimeMx(o.fullRefundReview.recordedAt, locale),
                        })}
                      </p>
                    )}
                    <p className="text-muted">{trr('cardsStayed')}</p>
                  </section>
                )}

                <section className="flex flex-col gap-2">
                  <h2 className="text-h2 font-semibold">{td(
                      (() => {
                        const lines = (o.items ?? []).map((it) => lineCardFacts(it as unknown as Parameters<typeof lineCardFacts>[0]).isSealed);
                        const n = lines.filter(Boolean).length;
                        return n === 0 ? 'items' : n === lines.length ? 'itemsSealed' : 'itemsMixed';
                      })(),
                    )}</h2>
                  <ul className="flex flex-col divide-y divide-border border-y border-border">
                    {(o.items ?? []).map((it) => {
                      const { text: name } = historicalCardName(it.card, tOrders('item.unknownCard'));
                      const dr = it.deliveredRefund ?? null;
                      const fulfillment = lineFulfillment(it, isVault && o.status === 'settled');
                      const facts = lineCardFacts(it as unknown as Parameters<typeof lineCardFacts>[0]);
                      // §60.3 a: botón SOLO con `refundable` ∧ súper-admin ∧ la llave del verbo. ⛔ Al operador, nada.
                      const canRefund = isSuperAdmin && dr?.kind === 'refundable' && !!it.orderItemId;
                      const notRefundableText =
                        isSuperAdmin && dr?.kind === 'not_refundable' && dr.reason !== 'not_direct_ship'
                          ? tdr(`notRefundable.${dr.reason}`)
                          : null;
                      return (
                        <li
                          key={it.inventoryItemId}
                          className={cn(
                            'flex flex-wrap items-start justify-between gap-2 py-3 text-sm text-text',
                            fulfillment?.kind === 'attention' && 'border-l-2 border-l-accent bg-accent/5 pl-3',
                          )}
                        >
                          <span className="flex min-w-0 items-start gap-3">
                            {/* Dueño 2026-11-26: miniatura, set (nombre y clave), número, condición y folio para saber QUÉ reponer. */}
                            {facts.isSealed ? (
                              <SealedPhoto src={facts.imageUrl} alt="" compact />
                            ) : (
                              <CardImage src={facts.imageUrl} alt="" className="w-12 shrink-0" />
                            )}
                            <span className="flex min-w-0 flex-col gap-1">
                            <span lang="en" className="font-medium">{name}</span>
                            <span className="font-mono text-xs text-muted" data-testid={`m3-item-facts-${it.inventoryItemId}`}>
                              {(facts.isSealed
                                ? [
                                    facts.sealedSubtype && SEALED_SUBTYPES.has(facts.sealedSubtype) ? tSealedSub(facts.sealedSubtype) : null,
                                    facts.folio,
                                  ]
                                : [
                                    facts.setName ? (facts.setCode ? `${facts.setName} (${facts.setCode})` : facts.setName) : null,
                                    facts.number ? `#${facts.number}` : null,
                                    facts.condition,
                                    finishLabel(facts.finish),
                                    facts.folio,
                                  ]
                              )
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                            {fulfillment?.kind === 'attention' && inventorySearchHref(facts) && (
                              <Link
                                href={inventorySearchHref(facts)!}
                                className="inline-flex min-h-[44px] items-center self-start text-xs text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none"
                                data-testid={`m3-item-search-inventory-${it.inventoryItemId}`}
                              >
                                {tfu('searchInventory')}
                              </Link>
                            )}
                            {/* §IDS.5: versión congelada del `OrderItem` (insignias; el detalle del proveedor en admin). */}
                            <VersionChips version={it.version} size="tile" testId={`m3-item-version-${it.inventoryItemId}`} />
                            {/* §BALL-12: versión con patrón congelada en la línea (nunca de la pieza viva). */}
                            {it.version?.pattern && <PatternBadge pattern={it.version.pattern} />}
                            {fulfillment && (
                              <span
                                className={cn('text-xs', fulfillment.kind === 'attention' ? 'font-medium text-accent' : 'text-muted')}
                                data-testid={`m3-item-fulfillment-${it.inventoryItemId}`}
                                data-kind={fulfillment.kind}
                              >
                                {fulfillment.kind === 'in_vault' && tfu('inVault')}
                                {fulfillment.kind === 'replaced' &&
                                  (fulfillment.from && fulfillment.to
                                    ? tfu('replaced', { from: fulfillment.from, to: fulfillment.to })
                                    : tfu('replacedNoFolio'))}
                                {fulfillment.kind === 'attention' &&
                                  tfu('attention', { reason: tfu(`reason.${fulfillment.reasonKey}`) })}
                              </span>
                            )}
                            {it.remedy && (
                              <span className="text-xs text-muted" data-testid={`m3-item-remedy-${it.inventoryItemId}`}>
                                {tfu('remedied', {
                                  name: it.remedy.operatorName,
                                  date: formatDateTimeMx(it.remedy.at, locale),
                                  outcome: tfu(`remedyOutcome.${it.remedy.outcome}`),
                                  folio: it.remedy.folio,
                                })}
                              </span>
                            )}
                            </span>
                          </span>
                          <span className="flex flex-wrap items-baseline gap-3">
                            {/* 💰 §DSC I-3 (914): el exhibido del servidor (v1.110.3, DCO-F6), como el checkout; lo COBRADO va debajo. */}
                            <span className="tabular" data-testid={`m3-item-price-${it.inventoryItemId}`}>
                              {formatMoneyCents(it.unitPriceBeforeDiscountCents ?? it.unitPriceCents, locale)}
                            </span>
                            {canRefund && dr?.kind === 'refundable' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                data-testid={`m3-item-refund-${it.orderItemId}`}
                                onClick={() => {
                                  setError(null);
                                  setDeliveredTarget({
                                    orderId,
                                    orderItemId: it.orderItemId!,
                                    cardName: name,
                                    cardMeta: historicalCardMeta(it.card) ?? '',
                                    amountCents: dr.amountCents,
                                  });
                                }}
                              >
                                {tdr('cta', { amount: formatMoneyCents(dr.amountCents, locale) })}
                              </Button>
                            )}
                          </span>
                          {(it.unitDiscountCents ?? 0) > 0 && (
                            <span className="basis-full tabular text-xs text-muted" data-testid={`m3-item-charged-${it.inventoryItemId}`}>
                              {td('chargedWithDiscount', { amount: formatMoneyCents(it.unitPriceCents, locale) })}
                            </span>
                          )}
                          {notRefundableText && (
                            <span className="basis-full text-xs text-muted" data-testid={`m3-item-not-refundable-${it.inventoryItemId}`}>
                              {notRefundableText}
                            </span>
                          )}
                          {it.refund && (
                            <span className="basis-full tabular text-muted">
                              {td('itemRefunded', { amount: formatMoneyCents(it.refund.amountCents, locale), status: it.refund.creditCents && it.refund.creditCents >= it.refund.amountCents ? tcr(`status.${it.refund.status}`) : tRefund(it.refund.status) })}
                              {it.refund.deliveredReason && <> · {tsr(it.refund.deliveredReason)}</>}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {needsAttention && (
                    <p className="border-l-2 border-l-accent pl-3 text-sm text-text" role="note" data-testid="m3-attention-help">
                      {tfu('attentionHelp')}
                    </p>
                  )}
                </section>

                {/* 💰 §AC.12 / §AC-UX.13 — renglones de accesorio y paquetes. ⛔ Sin costo. El botón SOLO con
                    `deliveredRefund.kind = 'refundable'` y súper-admin (AC-F19); el importe es del servidor. */}
                {(o.accessoryLines?.length ?? 0) > 0 && (
                  <section className="flex flex-col gap-2" data-testid="m3-accessories">
                    <h2 className="text-h2 font-semibold">{tacc('title')}</h2>
                    <ul className="flex flex-col divide-y divide-border border-y border-border">
                      {o.accessoryLines!.map((l) => {
                        // v1.86.3 (§AC.19.6): `id` y `kind` obligatorios; el paquete se reconoce por `kind`.
                        const isBundle = l.kind === 'energy_bundle';
                        const key = l.id;
                        // 💰 §DSC I-3 (914): `lineTotalCents` es lo COBRADO; el renglón dice el exhibido del servidor (v1.110.3,
                        // DCO-F6) y, con código, lo cobrado.
                        const discounted = (l.unitDiscountCents ?? 0) > 0;
                        const total = formatMoneyCents(l.lineTotalBeforeDiscountCents ?? l.lineTotalCents, locale);
                        const dr = l.deliveredRefund;
                        const canRefund = isSuperAdmin && dr?.kind === 'refundable' && dr.amountByQtyCents.length > 0;
                        return (
                          <li key={key} data-testid={`m3-accessory-${key}`} className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm text-text">
                            <span className="flex flex-col">
                              <span>{isBundle ? tacc('bundleLine', { deck: l.deckName ?? l.name, total }) : tacc('line', { name: l.name, n: l.quantity, total })}</span>
                              {isBundle && l.components.length > 0 && (
                                <span className="font-mono text-xs text-muted">{energyBreakdown(l.components, taccessories)}</span>
                              )}
                              {discounted && (
                                <span className="tabular text-xs text-muted" data-testid={`m3-accessory-charged-${key}`}>
                                  {td('chargedWithDiscount', { amount: formatMoneyCents(l.lineTotalCents, locale) })}
                                </span>
                              )}
                              {l.refundedQty > 0 && <span className="font-mono text-xs text-muted">{tacc('refunded', { k: l.refundedQty })}</span>}
                            </span>
                            {canRefund && dr?.kind === 'refundable' && (
                              <Button
                                variant="ghost"
                                size="sm"
                                data-testid={`m3-accessory-refund-${l.id}`}
                                onClick={() => {
                                  setError(null);
                                  setAccTarget({
                                    orderId,
                                    lineId: l.id,
                                    name: isBundle && l.deckName ? tacc('bundleLine', { deck: l.deckName, total }) : l.name,
                                    isBundle,
                                    amountByQtyCents: dr.amountByQtyCents,
                                  });
                                }}
                              >
                                {tacc('refundCta')}
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

                {/* §37.10b — solo órdenes `vault`. */}
                {isVault && piecesExceptUnassigned(o.vaultPieces ?? [], o.items).length > 0 && (
                  <section className="flex flex-col gap-3" data-testid="m3-vault-pieces">
                    <h2 className="text-h2 font-semibold">{tv('piecesTitle')}</h2>
                    <VaultPiecesList
                      pieces={piecesExceptUnassigned(o.vaultPieces ?? [], o.items)}
                      actions={(p) =>
                        p.state === 'in_packed_withdrawal' && isSuperAdmin ? (
                          <Button size="sm" variant="secondary" className="self-start" onClick={() => openReclaim([p])}>
                            {tv('reclaim.cta')}
                          </Button>
                        ) : null
                      }
                    />
                    {isSuperAdmin && packed.length > 1 && (
                      <Button variant="secondary" className="self-start" onClick={() => openReclaim(packed)}>
                        {tv('reclaim.ctaAll')}
                      </Button>
                    )}
                  </section>
                )}

                {/* Confirmación física (`chargeback-inventory`): directo `refunded`/`chargeback` o `vault` `refunded`. */}
                {o.chargebackNeedsManual && (o.fulfillmentMode === 'direct_ship' || (isVault && o.status === 'refunded')) && (
                  <section className="flex flex-col gap-3" data-testid="m3-inventory-form">
                    <h2 className="text-h2 font-semibold">{tv('inventory.title')}</h2>
                    <fieldset className="flex flex-col gap-2">
                      <legend className={cn(LABEL, 'mb-1')}>{isVault ? tv('inventory.legend') : tv('inventory.legendDirect')}</legend>
                      <label className="flex items-start gap-3 text-sm text-text">
                        <input type="radio" name="inv-outcome" className="mt-0.5 h-5 w-5 accent-text" checked={invOutcome === 'recuperada'} onChange={() => setInvOutcome('recuperada')} />
                        <span>
                          {tv('inventory.recovered')}
                          {isVault && <span className="block text-muted">{tv('inventory.recoveredHint')}</span>}
                        </span>
                      </label>
                      <label className="flex items-start gap-3 text-sm text-text">
                        <input type="radio" name="inv-outcome" className="mt-0.5 h-5 w-5 accent-text" checked={invOutcome === 'no_recuperada'} onChange={() => setInvOutcome('no_recuperada')} />
                        {tv('inventory.notRecovered')}
                      </label>
                      {/* ⛔ «Re-expedir» no se pinta en bóveda (una compra a bóveda no tiene envío que re-expedir). */}
                      {!isVault && o.disputeOutcome === 'won' && (
                        <label className="flex items-start gap-3 text-sm text-text">
                          <input type="radio" name="inv-outcome" className="mt-0.5 h-5 w-5 accent-text" checked={invOutcome === 'reexpedir'} onChange={() => setInvOutcome('reexpedir')} />
                          {tv('inventory.reship')}
                        </label>
                      )}
                    </fieldset>
                    <Textarea label={tv('inventory.note')} value={invNote} maxLength={500} counter={{ max: 500 }} onChange={(e) => setInvNote(e.target.value)} />
                    <Button
                      variant="primary"
                      className="self-start"
                      disabled={!invOutcome || invNote.trim().length < 3 || (isVault && pendingConfirm.length === 0)}
                      loading={inventory.isPending}
                      onClick={() => invOutcome && inventory.mutate({ outcome: invOutcome, note: invNote.trim() })}
                      data-testid="m3-inventory-confirm"
                    >
                      {tv('inventory.confirm')}
                    </Button>
                  </section>
                )}

                <section className="flex flex-col gap-2" data-testid="m3-shipments">
                  <h2 className="text-h2 font-semibold">{tsh('title')}</h2>
                  {!o.shipments || o.shipments.length === 0 ? (
                    <p className="text-sm text-muted">{tsh('none')}</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-border border-y border-border">
                      {o.shipments.map((s) => (
                        <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm text-text">
                          <span className="tabular font-mono">{s.id}</span>
                          <StatusBadge domain="shipment" value={s.status} />
                          <span className="text-muted">{s.preparedAt ? tsh('prepared', { date: formatDateTimeMx(s.preparedAt, locale) }) : tsh('notPrepared')}</span>
                          {s.trackingNumber && <span className="tabular text-muted">{tsh('tracking', { carrier: s.carrier ?? DASH, number: s.trackingNumber })}</span>}
                          <Link href={s.status === 'picking' ? '/admin/m4' : '/admin/m4?tab=envios'} className="underline underline-offset-4 hover:text-accent">
                            {tsh('view')}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="flex flex-col gap-2" data-testid="m3-refunds">
                  <h2 className="text-h2 font-semibold">{tr('title')}</h2>
                  <p className="tabular text-sm text-text">
                    {/* §CREDITO-TIENDA C1: con crédito en las filas, los totales ya no son «por Stripe» ni «transferido». */}
                    {/* Con `refundTotals` del servidor, una sola línea con el reparto (ya incluye las manuales). */}
                    {o.refundTotals?.creditCents ? (
                      <span data-testid="m3-refund-totals">
                        {tcr('totals', {
                          card: formatMoneyCents(o.refundTotals.cardCents, locale),
                          credit: formatMoneyCents(o.refundTotals.creditCents, locale),
                        })}
                      </span>
                    ) : (
                      <>
                        {hasCreditRefund(o)
                          ? tcr('returnedTotal', { amount: formatMoneyCents(o.refundedCents ?? 0, locale) })
                          : tr('byStripe', { amount: formatMoneyCents(o.refundedCents ?? 0, locale) })}
                        {isSuperAdmin && typeof o.manualRefundedCents === 'number' && <> · {hasCreditRefund(o) ? tcr('manualTotal', { amount: formatMoneyCents(o.manualRefundedCents, locale) }) : tr('byTransfer', { amount: formatMoneyCents(o.manualRefundedCents, locale) })}</>}
                      </>
                    )}
                  </p>
                  {!o.refunds || o.refunds.length === 0 ? (
                    <p className="text-sm text-muted">{tr('none')}</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-border border-y border-border">
                      {o.refunds.map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-3 py-3 text-sm text-text" data-testid={`m3-refund-${r.id}`}>
                          <span className="tabular">
                            {tr('row', {
                              kind: tr(`kind.${r.kind}`),
                              amount: formatMoneyCents(r.amountCents, locale),
                              status: r.creditCents && r.creditCents >= r.amountCents ? tcr(`status.${r.status}`) : tRefund(r.status),
                              name: r.requestedBy.name?.trim() || DASH,
                              role: tRole(r.requestedBy.role),
                              date: formatDateTimeMx(r.requestedAt, locale),
                            })}
                          </span>
                          {r.status === 'requested' && (isSuperAdmin || (r.kind !== 'order_full' && r.kind !== 'case_refund' && r.kind !== 'item_delivered')) && (
                            <Button size="sm" variant="ghost" loading={retry.isPending && retry.variables === r.id} onClick={() => retry.mutate(r.id)}>
                              {tr('retry')}
                            </Button>
                          )}
                          {isSuperAdmin && r.kind === 'case_refund' && r.status === 'failed' && (
                            <Button size="sm" variant="secondary" onClick={() => setToManualTarget(r)} data-testid={`m3-to-manual-${r.id}`}>
                              {tManual('toManual.cta')}
                            </Button>
                          )}
                          <CreditOfTotal cents={r.creditCents} total={r.amountCents} card={r.cardCents} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {isSuperAdmin && o.manualRefunds && (
                    <>
                      <h3 className={cn(LABEL, 'mt-2')}>{tr('transfers')}</h3>
                      {o.manualRefunds.length === 0 ? (
                        <p className="text-sm text-muted">{tr('transfersNone')}</p>
                      ) : (
                        <ul className="flex flex-col divide-y divide-border border-y border-border">
                          {o.manualRefunds.map((m) => (
                            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3 text-sm text-text">
                              <span className="tabular">{formatMoneyCents(m.transferCents ?? m.amountCents, locale)}</span>
                              <span className={cn(TAG, 'text-muted')}>{tManualStatus(m.status)}</span>
                              <Link href={`/admin/manual-refunds/${m.id}`} className="underline underline-offset-4 hover:text-accent">
                                {tr('viewTransfer')}
                              </Link>
                              <ManualCreditSplit m={m} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </section>
              </div>
              <aside className="h-fit">
                <AmountBreakdown breakdown={o.breakdown} variant="purchase" discount={appliedDiscountOfOrder(o.breakdown, o.discount)} />
                <OrderCreditSplit split={o.storeCredit} />
              </aside>
            </div>
          </div>
        )}
      </QueryState>

      <RefundOrderDialog
        order={o ? refundDialogOrderOfDetail(o) : null}
        open={refundOpen}
        onClose={() => setRefundOpen(false)}
        onDone={(res, info) => {
          setRefundOpen(false);
          setNotice({
            role: 'status',
            text: info.shippedReason
              ? t(`shippedRefund.${shippedRefundKey('done', info.contents)}`, { ref: o?.orderNumber ?? res.orderId, reason: tsr(info.shippedReason) })
              : t('refundDone', { orderId: res.orderId }),
          });
        }}
      />

      <RefundAccessoryLineDialog
        target={accTarget}
        onClose={() => setAccTarget(null)}
        onDone={() => {
          setAccTarget(null);
          setNotice({ role: 'status', text: tacc('done') });
          refresh();
        }}
      />

      <RefundDeliveredItemDialog
        target={deliveredTarget}
        onClose={() => setDeliveredTarget(null)}
        onStale={refresh}
        onClosedWith={(msg) => {
          setDeliveredTarget(null);
          setError(msg);
          refresh();
        }}
        onDone={(d) => {
          setDeliveredTarget(null);
          setNotice({
            role: 'status',
            text: d.refund.creditCents
              ? `${tcr(d.refund.creditCents >= d.refund.amountCents ? 'allCreditOfTotal' : 'creditOfTotal', { credit: formatMoneyCents(d.refund.creditCents, locale) })} ${tcr('deliveredDone', { amount: formatMoneyCents(d.refund.amountCents, locale) })}`
              : tdr('done', {
              amount: formatMoneyCents(d.refund.amountCents, locale),
              state: d.refund.status === 'requested' ? 'requested' : 'accepted',
              card: d.cardName,
              reason: tsr(d.reason),
            }),
          });
          refresh();
        }}
      />

      {/* §40.3 (c) — confirmación del registro FINAL (foco inicial en «Cancelar»). */}
      <Modal
        open={reviewConfirmOpen}
        onClose={() => setReviewConfirmOpen(false)}
        title={trr('confirmTitle', { reason: reviewReason ? tsr(reviewReason) : '—' })}
        footer={
          <>
            <Button ref={cancelRef} variant="secondary" onClick={() => setReviewConfirmOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button
              variant="primary"
              loading={recordReview.isPending}
              disabled={reviewReason === null || recordReview.isPending}
              onClick={() => reviewReason && recordReview.mutate({ reason: reviewReason, note: reviewNote })}
              data-testid="m3-refund-review-confirm"
            >
              {trr('confirm')}
            </Button>
          </>
        }
      >
        <p>{trr('confirmBody')}</p>
      </Modal>

      {/* §37.10c — «Reclamar» (v1.80.6: casilla por carta para acotar `inventoryItemIds`). */}
      <Modal
        open={reclaimOpen !== null}
        onClose={() => setReclaimOpen(null)}
        title={tv('reclaim.title', { count: reclaimOpen?.length ?? 1 })}
        footer={
          <>
            <Button ref={cancelRef} variant="secondary" onClick={() => setReclaimOpen(null)}>
              {tc('cancel')}
            </Button>
            <Button
              variant="secondary"
              disabled={!reclaimUnpacked || reclaimNote.trim().length < 3}
              loading={reclaim.isPending}
              onClick={() =>
                reclaim.mutate({
                  note: reclaimNote.trim(),
                  confirmUnpacked: true,
                  ...(reclaimOpen && reclaimPicked.length > 0 && reclaimPicked.length < packed.length ? { inventoryItemIds: reclaimPicked } : {}),
                })
              }
              data-testid="m3-reclaim-confirm"
            >
              {tv('reclaim.confirm')}
            </Button>
          </>
        }
      >
        {reclaimOpen && (
          <div className="flex flex-col gap-3 text-sm text-text">
            <p>{tv('reclaim.body', { count: reclaimOpen.length, items: reclaimOpen.map((p) => `${p.cardName} · ${p.folio}`).join(', ') })}</p>
            {packed.length > 1 && (
              <fieldset className="flex flex-col gap-1">
                <legend className={cn(LABEL, 'mb-1')}>{tv('reclaim.pick')}</legend>
                {packed.map((p) => (
                  <label key={p.inventoryItemId} className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-text"
                      checked={reclaimPicked.includes(p.inventoryItemId)}
                      onChange={(e) => setReclaimPicked((cur) => (e.target.checked ? [...cur, p.inventoryItemId] : cur.filter((x) => x !== p.inventoryItemId)))}
                    />
                    <span lang="en">{p.cardName}</span> <span className="tabular font-mono text-muted">{p.folio}</span>
                  </label>
                ))}
                <p className="text-muted">{tv('reclaim.pickHint')}</p>
              </fieldset>
            )}
            <label className="flex items-start gap-3">
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-text" checked={reclaimUnpacked} onChange={(e) => setReclaimUnpacked(e.target.checked)} data-testid="m3-reclaim-unpacked" />
              {tv('reclaim.unpacked', { count: reclaimPicked.length > 0 ? reclaimPicked.length : reclaimOpen.length })}
            </label>
            <Textarea label={tv('reclaim.note')} value={reclaimNote} maxLength={500} counter={{ max: 500 }} onChange={(e) => setReclaimNote(e.target.value)} />
          </div>
        )}
      </Modal>

      {/* §37.9c — «Pasar a transferencia (SPEI)» sobre una fila `failed` de un caso. */}
      <Modal
        open={toManualTarget !== null}
        onClose={() => setToManualTarget(null)}
        title={
          toManualTarget?.creditCents && !toManualTarget.cardCents
            ? tcr('toManualTitle')
            : tManual('toManual.title', {
                amount: formatMoneyCents((toManualTarget?.creditCents ? toManualTarget.cardCents : toManualTarget?.amountCents) ?? 0, locale),
              })
        }
        footer={
          <>
            <Button ref={cancelRef} variant="secondary" onClick={() => setToManualTarget(null)}>
              {tc('cancel')}
            </Button>
            <Button variant="secondary" loading={toManual.isPending} onClick={() => toManualTarget && toManual.mutate(toManualTarget.id)}>
              {tManual('toManual.confirm')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-text">{toManualTarget?.creditCents ? tcr('toManualBody', { amount: formatMoneyCents(toManualTarget.amountCents, locale) }) : tManual('toManual.body')}</p>
        {toManualTarget && <CreditOfTotal cents={toManualTarget.creditCents} total={toManualTarget.amountCents} card={toManualTarget.cardCents} />}
      </Modal>
    </div>
  );

  function openReclaim(pieces: VaultPieceDTO[]) {
    setReclaimOpen(pieces);
    setReclaimPicked(pieces.length === packed.length ? [] : pieces.map((p) => p.inventoryItemId));
    setReclaimUnpacked(false);
    setReclaimNote('');
    setError(null);
  }
}

export type { AdminOrderDetailDTO };
