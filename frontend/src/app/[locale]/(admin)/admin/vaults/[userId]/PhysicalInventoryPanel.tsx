'use client';

import { useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { getAdminVaultPhysicalInventory } from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { Banner } from '@/components/ui/Banner';
import { EmptyState } from '@/components/ui/EmptyState';
import { QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { AppLocale } from '@/i18n/routing';
import type { CustomerPhysicalInventoryDTO, PhysicalInventoryItemDTO, PhysicalState } from '@/types/contract';
import { CardInfo, LABEL, SetGroupedList, TAG, ZonedLocationColumn, useZonedLabel } from '../../m4/prep-shared';
import { sortPreparationItems } from '@/lib/preparation-order';
import { CustomerNameBlock } from '../CustomerNameBlock';
import { PaidUnassignedBlock } from './PaidUnassignedBlock';
import { paidUnassignedLines } from '@/lib/api/vault-unassigned';
import { PhysicalAccessoryList } from '@/components/domain/vault/PhysicalAccessoryList';

export const physicalInventoryQueryKey = (userId: string) => ['admin-vault-physical', userId] as const;

type Group = PhysicalState['state'];

/**
 * ⭐ **El orden en que se VEN los grupos (§36.11, PV-11): anomalías primero** — faltantes → sin ubicar
 * → en su cajón → por colocar → en un retiro. ⚠️ Es OTRO orden que la precedencia con que el servidor
 * decide el estado de cada carta (`physicalStateOf`), y ⛔ la pantalla no recalcula esa precedencia:
 * solo agrupa por `physical.state` tal cual llega.
 */
export const PHYSICAL_GROUP_ORDER: Group[] = ['missing', 'unlocated', 'in_drawer', 'pending_placement', 'in_withdrawal'];

const COUNT_KEY: Record<Group, Exclude<keyof CustomerPhysicalInventoryDTO['counts'], 'accessories' | 'toReplace'>> = {
  missing: 'missing',
  unlocated: 'unlocated',
  in_drawer: 'inDrawer',
  pending_placement: 'pendingPlacement',
  in_withdrawal: 'inWithdrawal',
};

/**
 * **«Qué debe haber»** — la bóveda física de un cliente (`DESIGN_SYSTEM §36.11` · contrato
 * `§M4-VAULT.11`, `GET /admin/vaults/:userId/physical-inventory`). El operador la usa **delante del
 * cajón**, comprobando el archivero contra el sistema. ⛔ **Lectura pura**: ni un botón que corrija
 * nada. ⛔ Sin precios (no es valuación). Sin paginar.
 */
export function PhysicalInventoryPanel({ userId }: { userId: string }) {
  const t = useTranslations('admin.vaults.physical');
  const tv = useTranslations('admin.m4.prep.vault');

  const q = useQuery({
    queryKey: physicalInventoryQueryKey(userId),
    queryFn: () => getAdminVaultPhysicalInventory(userId),
  });
  const notFound = q.error instanceof ApiClientError && q.error.status === 404;

  if (notFound) {
    return (
      <Banner variant="danger" role="alert" title={t('notFound')}>
        {null}
      </Banner>
    );
  }

  return (
    <QueryState
      isLoading={q.isLoading}
      isError={q.isError}
      error={q.error}
      onRetry={() => q.refetch()}
      loading={
        // §8.1: esqueleto con la forma final (persona, cajón, una línea de conteos, dos grupos).
        <div className="flex flex-col gap-4" data-testid="physical-loading">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-72" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      }
    >
      {q.data && <PhysicalInventoryBody data={q.data} t={t} tv={tv} />}
    </QueryState>
  );
}

type Translator = ReturnType<typeof useTranslations>;

function PhysicalInventoryBody({
  data,
  t,
  tv,
}: {
  data: CustomerPhysicalInventoryDTO;
  t: Translator;
  tv: Translator;
}) {
  const zoned = useZonedLabel();
  const { drawer, counts } = data;
  const paid = paidUnassignedLines(data);
  const accessoryItems = data.accessoryItems ?? [];
  const tm = useTranslations('mirror.accessories');

  return (
    <div className="flex flex-col gap-5" data-testid="physical-inventory">
      {/* 1 · La persona — §36.4 tal cual (misma pieza que la tarjeta de la cola). */}
      <CustomerNameBlock name={data.owner.name} email={data.owner.email} testId="physical-owner" />

      {/* 2 · El cajón. */}
      <div className="flex flex-col gap-1" data-testid="physical-drawer">
        {drawer.kind === 'single' && (
          <>
            <span className={LABEL}>{t('drawer.own')}</span>
            <span className="tabular font-mono text-sm text-text">
              {zoned(drawer.location.zone, drawer.location.label)}
            </span>
          </>
        )}
        {drawer.kind === 'multiple' && (
          <>
            <p className={cn(TAG, 'text-accent')}>{tv('drawer.multipleTag')}</p>{' '}
            <p className="text-sm text-text">{t('drawer.multiple', { count: drawer.locations.length })}</p>
            <ul className="flex flex-col gap-0.5">
              {drawer.locations.map((l) => (
                <li key={l.id} className="text-sm text-text">
                  <span className="tabular font-mono">{zoned(l.zone, l.label)}</span> —{' '}
                  {tv('drawer.piecesThere', { count: l.customerPieceCount })}
                </li>
              ))}
            </ul>
          </>
        )}
        {drawer.kind === 'none' && (
          <>
            <p className="text-sm text-text">{t('drawer.none')}</p>
            {counts.pendingPlacement > 0 && <p className="text-sm text-text">{t('drawer.nonePending')}</p>}
          </>
        )}
      </div>

      {/* «k pagadas sin asignar» junto a faltantes: se dice aunque el cliente no tenga piezas a su nombre. */}
      {paid.length > 0 && (
        <p className="text-sm font-medium text-accent" data-testid="physical-paid-unassigned-count">
          {t('paidUnassigned.count', { count: paid.length })}
        </p>
      )}
      <PaidUnassignedBlock lines={paid} userId={data.owner.userId} ownerName={data.owner.name} />

      {data.items.length === 0 && accessoryItems.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} />
      ) : (
        <>
          {/* 3 · Resumen: un conteo en 0 SÍ se dice (es la respuesta a «¿falta algo?»). DOM: `dt`
              (qué) antes que `dd` (cuántos); a la vista, el número primero. */}
          <dl aria-label={t('counts.label')} data-testid="physical-counts" className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-text">
            {PHYSICAL_GROUP_ORDER.map((g) => {
              const n = counts[COUNT_KEY[g]];
              return (
                <div key={g} className="flex flex-row-reverse gap-1" data-count={g}>
                  <dt>{t(`counts.${COUNT_KEY[g]}`, { count: n })}</dt>
                  <dd className="tabular">{n}</dd>
                </div>
              );
            })}
            <div className="flex flex-row-reverse gap-1" data-count="total">
              {/* §36.17: «deben estar en bóveda», ⛔ no «en total» — la lista de clientes cuenta OTRA cosa
                  («a su nombre») y las dos cifras no pueden compartir sustantivo. */}
              <dt>{t('counts.total', { count: counts.total })}</dt>
              <dd className="tabular">{counts.total}</dd>
            </div>
          </dl>
          {/* §36.17: la ayuda, siempre visible bajo el resumen (⛔ ni tooltip ni dentro del `<dl>`). */}
          <p className="text-sm text-muted" data-testid="physical-counts-help">
            {t('counts.help')}
          </p>
          {/* §BOVEDA-WA-ACC_3 (BWA-70): los contadores YA suman unidades de accesorios; se dice cuántas. */}
          {counts.accessories && counts.accessories.total > 0 && (
            <p className="text-sm text-muted" data-testid="physical-counts-accessories">
              {tm('includedInCounts', { count: counts.accessories.total })}
            </p>
          )}

          {/* 4 · Los grupos, anomalías primero. Un grupo vacío NO se pinta (su conteo sí, arriba). */}
          {PHYSICAL_GROUP_ORDER.map((g) => {
            const rows = sortPreparationItems(data.items.filter((i) => i.physical.state === g));
            if (rows.length === 0) return null;
            const headingId = `physical-group-${g}`;
            return (
              <section key={g} aria-labelledby={headingId} data-testid={headingId} className="flex flex-col gap-3">
                <h3
                  id={headingId}
                  className={cn(TAG, g === 'missing' || g === 'unlocated' ? 'text-accent' : 'text-text')}
                >
                  {t(`group.${g}`)} ({rows.length})
                </h3>
                <SetGroupedList
                  testId={`physical-items-${g}`}
                  items={rows}
                  keyOf={(item) => item.inventoryItemId}
                  render={(item) => <PhysicalRow item={item} t={t} />}
                />
              </section>
            );
          })}
          {/* §BOVEDA-WA-ACC_3: accesorios y energías en la MISMA lista (espejo con «Mi bóveda»). */}
          {accessoryItems.length > 0 && (
            <section aria-labelledby="physical-group-accessories" data-testid="physical-accessories-section" className="flex flex-col gap-3">
              <h3 id="physical-group-accessories" className={cn(TAG, 'text-text')}>
                {tm('title')} ({accessoryItems.length})
              </h3>
              <PhysicalAccessoryList items={accessoryItems} testId="physical-accessories" />
            </section>
          )}
        </>
      )}
    </div>
  );
}

function PhysicalRow({ item, t }: { item: PhysicalInventoryItemDTO; t: Translator }) {
  const tp = useTranslations('admin.m4.prep');
  const tShip = useTranslations('status.shipment');
  const zoned = useZonedLabel();
  const locale = useLocale() as AppLocale;
  const loc = item.currentLocation;
  const p = item.physical;
  const folio = item.origin?.orderNumber ?? item.origin?.orderId ?? null;

  let sentence: React.ReactNode = null;
  if (p.state === 'missing') {
    const orderFolio = folio ?? p.placementId;
    const date = (chunks: React.ReactNode) => <time dateTime={p.markedAt}>{chunks}</time>;
    const formatted = formatDate(p.markedAt, locale);
    sentence = p.markedBy.name?.trim()
      ? t.rich('row.missing', { name: p.markedBy.name.trim(), date: formatted, folio: orderFolio, d: date })
      : t.rich('row.missingNoName', { date: formatted, folio: orderFolio, d: date });
  } else if (p.state === 'unlocated') {
    sentence =
      p.reason === 'not_in_customer_drawer' && loc.kind === 'assigned' && item.currentZone
        ? t('row.notInCustomerDrawer', { location: zoned(item.currentZone, loc.label) })
        : t('row.noLocation');
  } else if (p.state === 'pending_placement') {
    const progress = p.prepared ? t('row.prepPrepared') : p.prepStatus === 'picked' ? t('row.prepPicked') : t('row.prepPending');
    sentence = (
      <>
        {t('row.pendingPlacement', { folio: folio ?? p.placementId })} · {progress}
      </>
    );
  } else if (p.state === 'in_withdrawal') {
    sentence = t('row.inWithdrawal', { status: tShip(p.shipmentStatus) });
  }

  return (
    <li
      data-testid={`physical-item-${item.inventoryItemId}`}
      className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0"
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-4">
        {/* Ubicación PRIMERO, en columna, CON su zona (V3, §35.4). Pieza compartida (D6). */}
        <ZonedLocationColumn
          location={loc}
          zone={item.currentZone}
          testId={`physical-location-${item.inventoryItemId}`}
        />
        <div className="flex min-w-0 flex-1 gap-3">
          <CardInfo card={item.card} folio={item.folio} quantity={1} t={tp} />
        </div>
      </div>
      {sentence && <p className="text-sm text-text">{sentence}</p>}
    </li>
  );
}
