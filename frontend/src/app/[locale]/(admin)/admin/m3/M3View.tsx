'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useLocale, useTranslations } from 'next-intl';
import { getAdminOrders } from '@/lib/api';
import { useRole } from '@/lib/role';
import { Link } from '@/i18n/navigation';
import type { AppLocale } from '@/i18n/routing';
import type { AdminOrderDTO } from '@/types/contract';
import { formatMoneyCents, formatDate } from '@/lib/format';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { orderUnassignedCount, type OrderModeFilter } from '@/lib/api/vault-unassigned';
import { Banner } from '@/components/ui/Banner';
import { OrderFailureReason } from '@/components/domain/OrderFailureReason';
import { ORDER_FAILURE_REASONS, type OrderFailureReason as FailureReasonT } from '@/types/contract';
import { QueryState } from '@/components/ui/QueryState';
import { EmptyState } from '@/components/ui/EmptyState';
import { RefundOrderDialog, shippedRefundKey } from './RefundOrderDialog';
// TL-ENV-F2: el conversor único; inválido/vacío ⇒ `null` (filtro sin aplicar).
import { pesosToCentsOrNull as pesosToCents } from '@/lib/money-input';

const TAG = 'font-mono text-[11px] uppercase tracking-[0.06em]';


const M3_PAGE_SIZE = 25;

export function M3View({
  initialRefundReview = false,
  initialMismatch = false,
  initialMode = '',
}: { initialRefundReview?: boolean; initialMismatch?: boolean; initialMode?: OrderModeFilter } = {}) {
  const t = useTranslations('admin.m3');
  const tModules = useTranslations('admin.modules'); // §37.2: h1 = rótulo del menú
  const tt = useTranslations('admin.m3.table');
  const tm = useTranslations('admin');
  const te = useTranslations('error');
  const locale = useLocale() as AppLocale;
  const { isSuperAdmin } = useRole();
  const tsr = useTranslations('admin.m3.shippedReason');
  const [refundTarget, setRefundTarget] = useState<AdminOrderDTO | null>(null);
  const [refundDone, setRefundDone] = useState<string | null>(null);

  // --- Filtros + paginación server-side (v1.25-buylist-orders-pagination · GET /admin/orders) ---
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [minPesos, setMinPesos] = useState('');
  const [maxPesos, setMaxPesos] = useState('');
  // §40.3 (b): «Solo reembolsos por revisar», sincronizado con `?refundReview=pending`.
  const [refundReview, setRefundReview] = useState(initialRefundReview);
  // §BOVEDA-COBRADA-SIN-PIEZAS: «Con cartas sin asignar» (`?mismatch=true`) y «Compra a bóveda / Envío a domicilio».
  const [mismatch, setMismatch] = useState(initialMismatch);
  const [mode, setMode] = useState<OrderModeFilter>(initialMode);
  // §PEDIDOS-FALLIDOS (PF-12): filtro «Motivo» (clase E; vacío ⇒ sin filtro).
  const tf = useTranslations('admin.m3.failure');
  const [failureReason, setFailureReason] = useState<FailureReasonT | ''>('');
  // Debounce (P-5): el estado del input es inmediato (UX), pero sólo el VALOR DEBOUNCED alimenta el
  // `queryKey`/params server-side — así no se dispara un fetch por pulsación. Las fechas (`type=date`)
  // cambian de golpe y no necesitan debounce.
  const debouncedSearch = useDebouncedValue(search);
  const debouncedMinPesos = useDebouncedValue(minPesos);
  const debouncedMaxPesos = useDebouncedValue(maxPesos);
  const minCents = pesosToCents(debouncedMinPesos);
  const maxCents = pesosToCents(debouncedMaxPesos);
  const q = debouncedSearch.trim() === '' ? undefined : debouncedSearch.trim();
  // Cualquier cambio de filtro vuelve a la página 1.
  function resetPage() {
    setPage(1);
  }
  // Marcar/desmarcar REEMPLAZA la entrada del historial (como §37.20 b) y vuelve a la página 1.
  function changeRefundReview(next: boolean) {
    setRefundReview(next);
    resetPage();
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('refundReview', 'pending');
    else url.searchParams.delete('refundReview');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }

  function syncUrl(name: string, value: string | null) {
    resetPage();
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }

  const query = useQuery({
    queryKey: [
      'admin-orders',
      page,
      q ?? '',
      from,
      to,
      minCents ?? '',
      maxCents ?? '',
      refundReview ? 'review' : '',
      mismatch ? 'mismatch' : '',
      mode,
      failureReason,
    ],
    queryFn: () =>
      getAdminOrders({
        page,
        pageSize: M3_PAGE_SIZE,
        q,
        from: from || undefined,
        to: to || undefined,
        minCents: minCents ?? undefined,
        maxCents: maxCents ?? undefined,
        ...(refundReview ? { refundReview: 'pending' as const } : {}),
        ...(mismatch ? { mismatch: true } : {}),
        ...(mode ? { fulfillmentMode: mode } : {}),
        ...(failureReason ? { failureReason } : {}),
      }),
  });
  const totalPages =
    query.data && query.data.pageSize > 0
      ? Math.max(1, Math.ceil(query.data.total / query.data.pageSize))
      : 1;

  // Reembolso TOTAL, excepcional (contrato §M3 · POST /admin/orders/:id/refund, super_admin, money-out):
  // vive en `RefundOrderDialog` (§37.10: vaultPieces, confirmación de piezas, retiro empacado).
  function openRefund(order: AdminOrderDTO) {
    setRefundTarget(order);
    setRefundDone(null);
  }
  function closeRefund() {
    setRefundTarget(null);
  }

  // §37.11: la fila dice QUIÉN compró (nombre + correo; «Invitado» si no hay cuenta) y cuánto se le devolvió.
  function customerCell(o: AdminOrderDTO) {
    const name = o.customer?.fullName?.trim();
    const email = o.customer?.email ?? o.guestEmail ?? null;
    return (
      <span className="flex flex-col">
        <span>{name || (o.isGuestOrder || !o.customer ? t('guest') : t('nameMissing'))}</span>
        {email && <span className="text-xs text-muted">{email}</span>}
      </span>
    );
  }

  const columns: Column<AdminOrderDTO>[] = [
    {
      key: 'id',
      header: tt('order'),
      render: (o) => (
        <Link href={`/admin/m3/${o.id}`} className="tabular font-medium underline underline-offset-4 hover:text-accent" data-testid={`m3-order-link-${o.id}`}>
          {o.orderNumber ?? o.id}
        </Link>
      ),
    },
    { key: 'customer', header: tt('customer'), render: customerCell },
    {
      key: 'status',
      header: tt('status'),
      // §40.3 (a): la marca es TEXTO (no depende del color) y la ven los dos roles (N-15).
      render: (o) => (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatusBadge domain="order" value={o.status} />
          {/* §SPEI B.3: «Esperando transferencia» se deriva de `pending` + `spei` (sin estado nuevo); §LAK: «Recoger en persona». */}
          {o.status === 'pending' && o.paymentMethod === 'spei' && (
            <span className="font-mono text-[11px] uppercase tracking-label text-accent" data-testid={`m3-waiting-transfer-${o.id}`}>
              {tm('m4.statusActions.inPerson.waitingTransferTag')}
            </span>
          )}
          {o.fulfillment === 'pickup_lak' && (
            <span className="font-mono text-[11px] uppercase tracking-label text-text" data-testid={`m3-pickup-lak-${o.id}`}>
              {tm('m4.statusActions.inPerson.pickupTag')}
            </span>
          )}
          {o.status === 'failed' && (
            <span className="text-xs text-muted" data-testid={`m3-failure-${o.id}`}>
              <OrderFailureReason reason={o.failureReason} detail={o.failureDetail} />
            </span>
          )}
          {orderUnassignedCount(o) > 0 && (
            <span className={`${TAG} text-accent`} data-testid={`m3-unassigned-chip-${o.id}`}>
              {t('unassigned.chip', { n: orderUnassignedCount(o) })}
            </span>
          )}
          {o.refundReviewPending === true && (
            <span className={`${TAG} text-accent`} data-testid={`m3-review-chip-${o.id}`}>
              {t('refundReview.chip')}
            </span>
          )}
        </span>
      ),
    },
    { key: 'total', header: tt('total'), numeric: true, render: (o) => formatMoneyCents(o.totalCents, locale) },
    {
      key: 'refunded',
      header: tt('refunded'),
      numeric: true,
      render: (o) => (o.refundedCents ? <span className="tabular">{formatMoneyCents(o.refundedCents, locale)}</span> : <span className="text-muted">—</span>),
    },
    { key: 'date', header: tt('date'), render: (o) => formatDate(o.createdAt, locale) },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (o) => (
        <span className="flex items-center justify-end gap-2">
          <Link href={`/admin/m3/${o.id}`} className="text-sm underline underline-offset-4 hover:text-accent">
            {t('viewDetail')}
          </Link>
          {o.status === 'settled' && isSuperAdmin && (
            <Button variant="destructive" size="sm" onClick={() => openRefund(o)}>
              {t('refund')}
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        {/* §37.2a-2: el h1 es el rótulo del menú (`admin.modules.m3`). */}
        <h1 className="text-h1 font-bold">{tModules('m3')}</h1>
        {isSuperAdmin && (
          <Link href="/admin/refunds?tab=operadores" className="text-sm underline underline-offset-4 hover:text-accent" data-testid="m3-operator-refunds-link">
            {t('operatorRefundsLink')}
          </Link>
        )}
      </div>
      {!isSuperAdmin && <Banner variant="warning">{te('MONEY_OUT_FORBIDDEN')}</Banner>}
      {refundDone && (
        <Banner variant="success" role="status">
          {refundDone}
        </Banner>
      )}

      {/* Buscador (folio/orderNumber + comprador) + filtros de fecha y monto, todos server-side. */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-56">
          <Input
            label={t('searchLabel')}
            value={search}
            placeholder={t('searchPlaceholder')}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
          />
        </div>
        <div className="w-40">
          <Input
            label={t('filters.dateFrom')}
            type="date"
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              resetPage();
            }}
          />
        </div>
        <div className="w-40">
          <Input
            label={t('filters.dateTo')}
            type="date"
            value={to}
            onChange={(e) => {
              setTo(e.target.value);
              resetPage();
            }}
          />
        </div>
        <div className="w-32">
          <Input
            label={t('filters.minAmount')}
            type="text"
            inputMode="decimal"
            prefix="MX$"
            value={minPesos}
            onChange={(e) => {
              setMinPesos(e.target.value);
              resetPage();
            }}
          />
        </div>
        <div className="w-32">
          <Input
            label={t('filters.maxAmount')}
            type="text"
            inputMode="decimal"
            prefix="MX$"
            value={maxPesos}
            onChange={(e) => {
              setMaxPesos(e.target.value);
              resetPage();
            }}
          />
        </div>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            className="h-5 w-5 accent-text"
            checked={refundReview}
            onChange={(e) => changeRefundReview(e.target.checked)}
            data-testid="m3-refund-review-filter"
          />
          {t('refundReview.filter')}
        </label>
        <div className="w-52">
          <Select
            label={t('modeFilter.label')}
            options={[
              { value: '', label: t('modeFilter.all') },
              { value: 'vault', label: t('modeFilter.vault') },
              { value: 'direct_ship', label: t('modeFilter.direct_ship') },
            ]}
            value={mode}
            onChange={(e) => {
              const v = e.target.value as OrderModeFilter;
              setMode(v);
              syncUrl('fulfillmentMode', v || null);
            }}
            data-testid="m3-mode-filter"
          />
        </div>
        <div className="w-60">
          <Select
            label={tf('filterLabel')}
            options={[
              { value: '', label: tf('filterAll') },
              ...ORDER_FAILURE_REASONS.map((r) => ({ value: r, label: tf(`reason.${r}`) })),
            ]}
            value={failureReason}
            onChange={(e) => {
              setFailureReason(e.target.value as FailureReasonT | '');
              resetPage();
            }}
            data-testid="m3-failure-filter"
          />
        </div>
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-text">
          <input
            type="checkbox"
            className="h-5 w-5 accent-text"
            checked={mismatch}
            onChange={(e) => {
              setMismatch(e.target.checked);
              syncUrl('mismatch', e.target.checked ? 'true' : null);
            }}
            data-testid="m3-mismatch-filter"
          />
          {t('unassigned.filter')}
        </label>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {query.data &&
          (query.data.data.length === 0 ? (
            mismatch ? (
              <EmptyState title={t('unassigned.emptyTitle')} body={t('unassigned.emptyBody')} />
            ) : refundReview ? (
              <EmptyState title={t('refundReview.emptyTitle')} body={t('refundReview.emptyBody')} />
            ) : (
              <EmptyState title={t('empty')} />
            )
          ) : (
            <div className="flex flex-col gap-4">
              <div className="rounded-lg border border-border bg-surface p-2">
                <DataTable columns={columns} rows={query.data.data} rowKey={(o) => o.id} />
              </div>
              {/* Paginación server-side (page/pageSize/total del contrato v1.25). */}
              {totalPages > 1 && (
                <div className="flex items-center gap-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    {t('prev')}
                  </Button>
                  <span className="tabular text-xs text-muted">
                    {t('pageInfo', { page: query.data.page, totalPages })}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    {t('next')}
                  </Button>
                </div>
              )}
            </div>
          ))}
      </QueryState>

      <RefundOrderDialog
        order={refundTarget}
        open={!!refundTarget}
        onClose={closeRefund}
        onDone={(res, info) => {
          const ref = refundTarget?.orderNumber ?? res.orderId;
          closeRefund();
          setRefundDone(
            info.shippedReason
              ? t(`shippedRefund.${shippedRefundKey('done', info.contents)}`, { ref, reason: tsr(info.shippedReason) })
              : t('refundDone', { orderId: res.orderId }),
          );
        }}
      />
    </div>
  );
}
