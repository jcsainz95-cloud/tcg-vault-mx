'use client';

import { useId } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { M5_STATUS_TAB } from '@/app/[locale]/(admin)/admin/m5/statusTab';
import { formatDateTimeShortMx } from '@/lib/format';
import type { AppLocale } from '@/i18n/routing';
import type { PieceActorDTO, PieceByFolioDTO } from '@/lib/api/inventory-folio';
import type { SellRequestStatus } from '@/types/contract';

/** Rótulo por clave dinámica del servidor: lo que no tiene texto no se pinta como clave cruda. */
type Dynamic = ((key: string) => string) & { has: (key: string) => boolean };
const label = (t: unknown, key: string): string | null => ((t as Dynamic).has(key) ? (t as Dynamic)(key) : null);

/** Filas etiqueta/valor; las que no traen dato se omiten (§FOLIO-FICHA §3). */
export function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
      {rows
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
    </dl>
  );
}

/** «Origen» e «Historial» de la ficha por folio (§FOLIO-FICHA §3). Solo lectura; sin precios. */
export function PieceByFolioRecord({ piece }: { piece: PieceByFolioDTO }) {
  const t = useTranslations('admin.inventory.pieceDetail');
  const td = useTranslations('admin.m1.detail');
  const tInv = useTranslations('status.inventory');
  const tFailure = useTranslations('admin.m3.failure.reason');
  const tShip = useTranslations('status.shipment');
  const tPurchase = useTranslations('supplier.purchaseStatus');
  const tModules = useTranslations('admin.modules');
  const tM5 = useTranslations('admin.m5.tabs');
  const tSuppliers = useTranslations('admin.suppliers.tabs');
  const tRoles = useTranslations('admin.roles');
  const locale = useLocale() as AppLocale;
  const id = useId();
  const { origin, history } = piece;
  if (!origin || !history) return null;
  const date = (iso: string) => formatDateTimeShortMx(iso, locale);

  function actor(a: PieceActorDTO | undefined): string | null {
    if (!a) return null;
    const role = a.role === 'system' ? t('system') : a.role === 'supplier' ? t('supplierRole') : label(tRoles, a.role);
    if (!a.name) return role;
    return role ? `${a.name} (${role})` : a.name;
  }

  /** «pantalla › pestaña» de la compra. */
  function where(): string | null {
    const p = origin.purchase;
    if (!p) return null;
    if (p.type === 'supplier') {
      const status = p.status ? label(tPurchase, p.status) : null;
      return `${tModules('suppliers')} › ${tSuppliers('purchases')}${status ? ` (${status})` : ''}`;
    }
    const tab = p.status ? M5_STATUS_TAB[p.status as SellRequestStatus] : undefined;
    return tab ? `${tModules('m5')} › ${tM5(tab)}` : null;
  }

  /** Mismo cajón antes y después: se escribe una vez, sin flecha. */
  const drawers = (from: string | null, to: string | null) => {
    if (!from && !to) return null;
    return from === to ? from : `${from ?? t('noLocation')} → ${to ?? t('noLocation')}`;
  };
  const sub = 'mt-3 text-xs font-medium text-muted';
  const row = 'flex flex-col gap-0.5 border-t border-border py-2 [overflow-wrap:anywhere]';
  /** La lista llega cortada a 50: el aviso va debajo, con su total. */
  const truncated = (total: number, shown: number) =>
    total > shown && shown > 0 ? <p className="mt-1 text-xs text-muted">{t('truncated', { total })}</p> : null;

  return (
    <>
      <section aria-labelledby={`${id}-o`} className="mt-5 flex flex-col gap-2" data-testid="piece-origin">
        <h3 id={`${id}-o`} className="eyebrow">{t('origin')}</h3>
        <Rows
          rows={[
            [t('howAdded'), label(t, `how.${origin.how}`) ?? t('how.unknown')],
            [t('addedOn'), date(origin.createdAt)],
            [t('addedBy'), actor(origin.createdBy)],
            [t('purchaseRef'), origin.purchase?.ref ? <span className="font-mono text-xs">{origin.purchase.ref}</span> : null],
            [t('purchaseWhere'), where()],
          ]}
        />
      </section>

      {/* `tabIndex`: con foco aquí las flechas desplazan la ficha (el operador no tiene ningún otro control en el cuerpo). */}
      <section
        aria-labelledby={`${id}-h`}
        tabIndex={0}
        className="mt-5 flex flex-col focus-visible:shadow-focus focus-visible:outline-none"
        data-testid="piece-history"
      >
        <h3 id={`${id}-h`} className="eyebrow">{t('history')}</h3>
        {history.orders.length > 0 && (
          <>
            <h4 className={sub}>{t('orders')}</h4>
            <ul className="mt-1 flex flex-col">
              {history.orders.map((o, i) => {
                const why = o.status === 'failed' && o.failureReason ? label(tFailure, o.failureReason) : null;
                return (
                  <li key={`${o.orderNumber ?? ''}-${i}`} className={row}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      {o.orderNumber && <span className="font-mono text-xs">{o.orderNumber}</span>}
                      <span className="tabular text-xs text-muted">{o.paid ? date(o.date) : t('orderCreated', { date: date(o.date) })}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 text-xs text-muted">
                      <span>{[label(t, `orderStatus.${o.status}`) ?? o.status, why].filter(Boolean).join(' · ')}</span>
                      {o.replaced && <span className="text-accent">{t('orderReplaced')}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
            {truncated(history.ordersTotal, history.orders.length)}
          </>
        )}

        {history.shipments.length > 0 && (
          <>
            <h4 className={sub}>{t('shipments')}</h4>
            <ul className="mt-1 flex flex-col">
              {history.shipments.map((s) => (
                <li key={s.folio} className={row}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-mono text-xs">{s.folio}</span>
                    <span className="text-xs text-muted">{label(tShip, s.status) ?? s.status}</span>
                  </div>
                </li>
              ))}
            </ul>
            {truncated(history.shipmentsTotal, history.shipments.length)}
          </>
        )}

        <h4 className={sub}>{td('movements')}</h4>
        {history.movements.length === 0 ? (
          <p className="text-sm text-muted">{td('noMovements')}</p>
        ) : (
          <ul className="mt-1 flex flex-col">
            {history.movements.map((m, i) => {
              const from = m.fromStatus ? label(tInv, m.fromStatus) : null;
              const to = m.toStatus ? label(tInv, m.toStatus) : null;
              const who = actor(m.by);
              const places = drawers(m.fromLocation, m.toLocation);
              return (
                <li key={`${m.at}-${i}`} className={row}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="font-medium">{label(t, `reason.${m.reason}`) ?? m.reason}</span>
                    <span className="tabular text-xs text-muted">{date(m.at)}</span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 text-xs text-muted">
                    {places && <span className="tabular">{places}</span>}
                    {from && to && from !== to && <span>{from} → {to}</span>}
                    {who && <span>{who}</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {truncated(history.total, history.movements.length)}
      </section>
    </>
  );
}
