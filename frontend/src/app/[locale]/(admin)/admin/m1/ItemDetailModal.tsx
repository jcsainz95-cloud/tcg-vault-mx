'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRightLeft, Megaphone, TriangleAlert } from 'lucide-react';
import {
  getAdminInventoryItem,
  updateInventoryItem,
  moveInventoryItem,
  markInventoryItem,
} from '@/lib/api';
import type { InventoryMovementDTO, VaultLocationDTO } from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { formatDate, formatMoneyCents } from '@/lib/format';
import { FinishBadge } from '@/components/domain/FinishBadge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { ManualPriceBadge } from '@/components/domain/ManualPriceBadge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { PriceTag } from '@/components/ui/PriceTag';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { asApiError } from '@/lib/api-client';
import { useRole } from '@/lib/role';
import { PieceHistoryButton } from '@/components/reports/PieceHistoryButton';
import { canEditSealedPiecePrice, canSetSealedPrice, sealedPieceLinkOf } from '@/lib/sealed-price-role';
import { Link } from '@/i18n/navigation';
import { SHEET_ANCHOR_HREF } from './SealedPriceSavedNotice';

export interface ItemDetailModalProps {
  itemId: string | null;
  onClose: () => void;
  locations: VaultLocationDTO[];
  /**
   * §SU-UX.3 (b): ¿`locations` ya llegó del servidor? Solo con `true` se pinta el aviso «no hay destino»; mientras
   * carga (o si falló) se pinta el selector de siempre — ⛔ un «no hay ubicaciones» que en realidad es «no sé».
   * Por defecto `true` (quien no lo pasa entrega una lista ya resuelta).
   */
  locationsReady?: boolean;
}

/**
 * Detalle por pieza (contrato §M1 · GET /admin/inventory/items/:id): folio + acabado +
 * estado + ubicación + historial de movimientos, con las acciones de gestión del operador:
 *  - Publicar / retirar de venta (PATCH :id → status listed|in_stock + listPriceCents manual).
 *  - Mover a otra ubicación (POST :id/move).
 *  - Marcar perdida/dañada (POST :id/mark, nota obligatoria).
 * Cada acción confirma con Banner, muestra el error REAL del contrato y refresca
 * ['admin-inventory'] + el detalle.
 */
export function ItemDetailModal({ itemId, onClose, locations, locationsReady = true }: ItemDetailModalProps) {
  const t = useTranslations('admin.m1');
  const tsp = useTranslations('admin.sealedProductPrice');
  const tc = useTranslations('common');
  const tFin = useTranslations('finish');
  const { role, isSuperAdmin } = useRole();
  // Etiquetas de estado de inventario ya existentes (catálogo global `status.inventory`).
  const tInv = useTranslations('status.inventory');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const getError = useErrorMessage('operator');

  const detail = useQuery({
    queryKey: ['admin-inventory-item', itemId],
    queryFn: () => getAdminInventoryItem(itemId!),
    enabled: !!itemId,
  });
  const item = detail.data;

  // --- Publicar / retirar de venta ---
  // El operador captura el precio en PESOS; se convierte a centavos con Math.round.
  // Es un precio de venta MANUAL (override), no una derivación en cliente (SEC-A1).
  const [price, setPrice] = useState('');
  const priceCents = price.trim() === '' ? undefined : Math.round(Number(price) * 100);
  const priceInvalid = price.trim() !== '' && (!Number.isFinite(priceCents!) || priceCents! < 0);
  /**
   * §M11-SP.13.5.1 — por el helper único (`sealedPieceLinkOf` / `canEditSealedPiecePrice`), que decide por
   * `productType` PRIMERO. LIGADO ⇒ el precio es del producto (sin input, ⛔ `listPriceCents` en el PATCH, UX-SP-10).
   * SIN producto ⇒ precio por pieza antes de IVA, solo el dueño (§M11-SP.3). Clave ausente (`'unknown'`) ⇒ sin input
   * (falla cerrado).
   */
  const isSealed = item?.productType === 'sealed';
  const sealedLink = item ? sealedPieceLinkOf(item) : 'unknown';
  const sealedLinked = sealedLink === 'linked';
  const sealedUnlinked = sealedLink === 'unlinked';
  const canSetSealed = canSetSealedPrice(role);
  const canEditSealedPiece = item ? canEditSealedPiecePrice(role, item) : false;
  // Sin producto, el dueño escribe el precio a mano para publicar (§39); el personal no tiene campo (lo resuelve el
  // servidor o responde `422 PRICE_PENDING`).
  const sealedNeedsPrice = canEditSealedPiece && priceCents == null && item?.listPriceCents == null;
  const showPriceInput = !isSealed || canEditSealedPiece;

  const publish = useMutation({
    mutationFn: (status: 'listed' | 'in_stock') =>
      updateInventoryItem(itemId!, {
        status,
        // ⛔ Sellado ligado: nunca `listPriceCents` (el precio es del producto, `422 SEALED_PRICE_IS_PER_PRODUCT`).
        ...(priceCents != null && showPriceInput ? { listPriceCents: priceCents } : {}),
      }),
    onSuccess: () => {
      setPrice('');
      void qc.invalidateQueries({ queryKey: ['admin-inventory'] });
      void qc.invalidateQueries({ queryKey: ['admin-inventory-item', itemId] });
    },
  });

  // --- Mover de ubicación ---
  const [toLocationId, setToLocationId] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const move = useMutation({
    // El destino viaja como VARIABLE de la mutación: el aviso de éxito lee su etiqueta de ahí
    // (`move.variables`), no de la respuesta. La respuesta del move trae `location` desde `6e3b1b7`
    // (backend de esta rama, `inventory.service.ts · moveItem`); production `a2da420` aún sirve la
    // fila de `toAdminInventoryItemRow` (solo `locationId`) y con ella pintaba «Item movido a .».
    // Front y back se publican por separado: la etiqueta elegida vale con las dos formas.
    mutationFn: (vars: { toLocationId: string; note?: string }) => moveInventoryItem(itemId!, vars),
    onSuccess: () => {
      setToLocationId('');
      setMoveNote('');
      void qc.invalidateQueries({ queryKey: ['admin-inventory'] });
      void qc.invalidateQueries({ queryKey: ['admin-inventory-item', itemId] });
      // Una pieza en `picking` vive también en «Pedidos a preparar» (M4): su ubicación cambió allí.
      void qc.invalidateQueries({ queryKey: ['admin-preparation-queue'] });
    },
  });

  // --- Marcar perdida / dañada (nota OBLIGATORIA por contrato) ---
  const [markKind, setMarkKind] = useState<'lost' | 'damaged'>('lost');
  const [markNote, setMarkNote] = useState('');
  // §7.6: las acciones destructivas exigen confirmación (M3/M8 ya confirman) → paso extra.
  const [markConfirmOpen, setMarkConfirmOpen] = useState(false);
  const mark = useMutation({
    mutationFn: () => markInventoryItem(itemId!, { mark: markKind, note: markNote.trim() }),
    onSuccess: () => {
      setMarkNote('');
      setMarkConfirmOpen(false);
      void qc.invalidateQueries({ queryKey: ['admin-inventory'] });
      void qc.invalidateQueries({ queryKey: ['admin-inventory-item', itemId] });
    },
  });

  // El estado de las acciones no cruza entre piezas.
  useEffect(() => {
    setPrice('');
    setToLocationId('');
    setMoveNote('');
    setMarkKind('lost');
    setMarkNote('');
    setMarkConfirmOpen(false);
    publish.reset();
    move.reset();
    mark.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemId]);

  const locationLabel = (id?: string | null) =>
    id ? (locations.find((l) => l.id === id)?.label ?? id) : '—';

  // Solo tiene sentido mover/marcar piezas operables; una vendida/enviada/perdida no.
  const canPublish = item?.status === 'in_stock';
  const canUnlist = item?.status === 'listed';
  const canOperate = item?.status === 'in_stock' || item?.status === 'listed';
  /**
   * Hueco 1 (auditoría del operador, 2026-09-29) — una carta VENDIDA en preparación (`picking`) tiene
   * que poder ubicarse o corregirse: sin esto el operador no tenía ningún camino en la UI para decir
   * dónde está una pieza «Sin ubicar» de un pedido cobrado
   * (`POST /admin/inventory/items/:id/move` sobre `picking` → 200, medido por el orquestador).
   * ⛔ SOLO «Mover de ubicación»: la merma sigue restringida a `canOperate`.
   *
   * **Destinos: solo `platform_stock` activos, para TODA pieza de plataforma** (QA IMPORTANTE sobre
   * `4ca6c45`, 2026-09-29): hasta entonces el filtro de zona solo se aplicaba en `picking`, y en
   * `in_stock`/`listed` el selector ofrecía cajones de «Custodia de clientes», que el backend rechaza
   * con `422 LOCATION_NOT_AVAILABLE reason=not_platform_stock`. Una pieza de la tienda —vendida o
   * no— vive en un estante de la tienda; los cajones de custodia son de un cliente concreto y se
   * asignan por la colocación (§M4-VAULT), nunca desde aquí. `canMove` solo es cierto en
   * `in_stock|listed|picking`, que son estados de pieza de PLATAFORMA; una pieza de cliente
   * (`in_custody`) no entra en esta sección.
   *
   * ⚠️ **Quién restringe de verdad (C-1 del techlead, 2026-09-29).** El backend de production
   * (`a2da420`) **NO restringe hoy** ni el estado de la pieza ni la zona del destino en `move`/`mark`:
   * QA movió una carta de cliente al estante con 200. Las guardas llegan en esta rama
   * (`claude/arreglos-operador`): `backend/src/modules/inventory/item-location.rules.ts` —
   * `assertOperable` (plataforma: `move` en `in_stock|listed|reserved|picking`, `mark` solo en
   * `in_stock|listed` ⇒ si no, `422 ITEM_NOT_ADJUSTABLE`) y `assertMoveDestination` (pieza de
   * plataforma ⇒ solo `platform_stock` activo, si no `422 LOCATION_NOT_AVAILABLE`). Con ese backend
   * desplegado, el backend rechaza y **este filtro es presentación**; hasta entonces es la única
   * barrera, y por eso no se relaja.
   */
  const isPicking = item?.status === 'picking';
  const canMove = canOperate || isPicking;
  const moveTargets = locations.filter(
    (l) => l.id !== item?.location?.id && l.zone === 'platform_stock' && l.isActive,
  );
  /**
   * §SU-UX.3 (b) (Errata SU-1): sin destino, el `Select` vacío y «Mover» no sirven. Dos casos, porque `moveTargets`
   * excluye la ubicación actual: no existe ninguna `platform_stock` activa ⇒ `noTargets`; la pieza ya está en la
   * única ⇒ `noOtherTarget`. Solo con la lista resuelta (`locationsReady`).
   */
  const noTargetKind: 'noTargets' | 'noOtherTarget' | null =
    !locationsReady || moveTargets.length > 0
      ? null
      : locations.some((l) => l.zone === 'platform_stock' && l.isActive)
        ? 'noOtherTarget'
        : 'noTargets';

  return (
    <>
    <Modal
      open={!!itemId}
      onClose={onClose}
      title={t('detail.title')}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {tc('close')}
        </Button>
      }
    >
      <QueryState
        isLoading={detail.isLoading}
        isError={detail.isError}
        error={detail.error}
        onRetry={() => detail.refetch()}
      >
        {item && (
          <div className="flex flex-col gap-5">
            {/* Cabecera: folio + carta + acabado + estado + ubicación */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="tabular text-h3 font-semibold">{item.folio}</span>
                <StatusBadge domain="inventory" value={item.status} />
                {item.finish && <FinishBadge finish={item.finish} productType={item.productType} />}
                {/* INV-3: precio manual (override) — badge sobrio compartido; ignora las reglas globales.
                    `hasManualPrice` (dentro del componente) espeja el motor: sellado exige override `> 0`. */}
                {/* §M11-SP.13.6: sellado ligado ⛔ sin badge (el detalle no trae `sealedPriceOrigin`). */}
                {!sealedLinked && <ManualPriceBadge item={item} />}
              </div>
              <p className="text-sm">
                <span lang="en" className="font-medium">{item.card.name}</span>{' '}
                <span lang="en" className="text-muted">· {item.card.setName}</span>
              </p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="text-muted">{t('table.type')}</dt>
                {/* §9.2: nunca el enum crudo → label legible. */}
                <dd>{t(`productTypeLabel.${item.productType}`)}</dd>
                <dt className="text-muted">{t('table.location')}</dt>
                <dd className="tabular">{item.location?.label ?? '—'}</dd>
                {item.productType === 'graded' && (
                  <>
                    <dt className="text-muted">{t('gradeValue')}</dt>
                    <dd className="tabular">{item.gradingCompany} {item.gradeValue}</dd>
                    <dt className="text-muted">{t('detail.certNumber')}</dt>
                    <dd className="tabular">{item.certNumber ?? '—'}</dd>
                  </>
                )}
                <dt className="text-muted">{t('table.reference')}</dt>
                <dd>
                  {item.referenceValue ? (
                    <PriceTag reference={item.referenceValue} mode="reference" />
                  ) : (
                    '—'
                  )}
                </dd>
                <dt className="text-muted">{t('listPrice')}</dt>
                {sealedLinked ? (
                  <dd className="flex flex-col" data-testid="detail-sealed-price-by-product">
                    <span>{t('detail.sealedPriceByProduct')}</span>
                    <Link href={SHEET_ANCHOR_HREF} className="w-fit text-xs text-text underline underline-offset-4 hover:text-accent">
                      {t('detail.seeSheet')}
                    </Link>
                  </dd>
                ) : (
                  <dd className="tabular">
                    {item.listPriceCents != null ? formatMoneyCents(item.listPriceCents, locale) : '—'}
                  </dd>
                )}
              </dl>
            </div>

            {/* Confirmaciones de acción (Banner) */}
            {publish.isSuccess && (
              <Banner variant="success" role="status">
                {publish.variables === 'listed'
                  ? t('publish.success', { folio: item.folio })
                  : t('publish.unlistSuccess', { folio: item.folio })}
              </Banner>
            )}
            {move.isSuccess && (
              <Banner variant="success" role="status">
                {t('move.success', { label: locationLabel(move.variables?.toLocationId) })}
              </Banner>
            )}
            {mark.isSuccess && (
              <Banner variant="success" role="status">
                {t('mark.success', { mark: t(`mark.${markKind}`) })}
              </Banner>
            )}

            {/* Publicar / retirar de venta */}
            {(canPublish || canUnlist) && (
              <section className="flex flex-col gap-3 rounded-lg border border-border p-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Megaphone size={16} aria-hidden /> {t('publish.title')}
                </h3>
                {canPublish && showPriceInput && (
                  <>
                    <Input
                      label={isSealed ? t('publish.priceLabelSealed') : t('publish.priceLabel')}
                      type="text"
                      inputMode="decimal"
                      prefix="MX$"
                      value={price}
                      onChange={(e) => setPrice(e.target.value)}
                      error={priceInvalid ? t('publish.priceInvalid') : undefined}
                    />
                    {!isSealed && <p className="text-xs text-muted">{t('publish.priceHint')}</p>}
                  </>
                )}
                {canPublish && sealedUnlinked && !canSetSealed && (
                  <p className="text-xs text-muted">{t('publish.priceRequiredSealed')}</p>
                )}
                {publish.isError && publishError(publish.error)}
                <div className="flex gap-2">
                  {canPublish && (
                    <Button
                      onClick={() => publish.mutate('listed')}
                      disabled={publish.isPending || priceInvalid || sealedNeedsPrice}
                      loading={publish.isPending}
                    >
                      {t('publish.action')}
                    </Button>
                  )}
                  {canUnlist && (
                    <Button
                      variant="secondary"
                      onClick={() => publish.mutate('in_stock')}
                      disabled={publish.isPending}
                      loading={publish.isPending}
                    >
                      {t('publish.unlist')}
                    </Button>
                  )}
                </div>
              </section>
            )}

            {/* Mover de ubicación (también en `picking`: hueco 1) */}
            {canMove && (
              <section className="flex flex-col gap-3 rounded-lg border border-border p-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <ArrowRightLeft size={16} aria-hidden /> {t('move.title')}
                </h3>
                {noTargetKind ? (
                  <div className="flex flex-col gap-1" data-testid="move-no-target">
                    <p className="text-sm text-muted">{t(`move.${noTargetKind}`)}</p>
                    {/* M1View lee `?locations=open` y abre «Ubicaciones» (SU-UX.3 (b)); se cierra la ficha antes. */}
                    <Link
                      href="/admin/m1?locations=open"
                      onClick={onClose}
                      className="w-fit text-xs text-text underline underline-offset-4 hover:text-accent"
                    >
                      {t('move.manageLocations')}
                    </Link>
                  </div>
                ) : (
                <>
                <Select
                  label={t('move.target')}
                  placeholder={t('move.targetPlaceholder')}
                  options={moveTargets.map((l) => ({ value: l.id, label: `${l.label} · ${t(`zone.${l.zone}`)}` }))}
                  value={toLocationId}
                  onChange={(e) => setToLocationId(e.target.value)}
                />
                <Input
                  label={t('move.note')}
                  value={moveNote}
                  onChange={(e) => setMoveNote(e.target.value)}
                />
                {move.isError && (
                  <Banner variant="danger" role="alert" title={t('move.error')}>
                    {getError(move.error)}
                  </Banner>
                )}
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => move.mutate({ toLocationId, note: moveNote || undefined })}
                    disabled={!toLocationId || move.isPending}
                    loading={move.isPending}
                  >
                    {t('move.action')}
                  </Button>
                </div>
                </>
                )}
              </section>
            )}

            {/* Marcar perdida / dañada */}
            {canOperate && (
              <section className="flex flex-col gap-3 rounded-lg border border-border p-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <TriangleAlert size={16} aria-hidden /> {t('mark.title')}
                </h3>
                <Banner variant="warning">{t('mark.warning')}</Banner>
                <Select
                  label={t('mark.kind')}
                  options={[
                    { value: 'lost', label: t('mark.lost') },
                    { value: 'damaged', label: t('mark.damaged') },
                  ]}
                  value={markKind}
                  onChange={(e) => setMarkKind(e.target.value as 'lost' | 'damaged')}
                />
                <Input
                  label={t('mark.note')}
                  required
                  value={markNote}
                  onChange={(e) => setMarkNote(e.target.value)}
                />
                {mark.isError && (
                  <Banner variant="danger" role="alert" title={t('mark.error')}>
                    {getError(mark.error)}
                  </Banner>
                )}
                <div>
                  <Button
                    variant="destructive"
                    onClick={() => setMarkConfirmOpen(true)}
                    disabled={markNote.trim() === '' || mark.isPending}
                    loading={mark.isPending}
                  >
                    {t('mark.action')}
                  </Button>
                </div>
              </section>
            )}

            {/* Historial de movimientos */}
            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t('detail.movements')}</h3>
              {isSuperAdmin && <PieceHistoryButton key={item.id} folio={item.folio} />}
              {(item.auditEvents ?? []).filter((e) => e.action === 'inventory.finish_corrected').length > 0 && (
                <ul className="flex flex-col gap-2" data-testid="item-audit-events">
                  {(item.auditEvents ?? [])
                    .filter((e) => e.action === 'inventory.finish_corrected')
                    .map((e) => {
                      const code = e.after?.finish ?? '';
                      const fin = code && (tFin as unknown as { has: (k: string) => boolean }).has(code) ? tFin(code as 'normal') : code;
                      return (
                        <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                          <span className="font-medium">{t('detail.finishCorrected', { finish: fin })}</span>
                          <span className="tabular text-xs text-muted">{formatDate(e.createdAt, locale)}</span>
                        </li>
                      );
                    })}
                </ul>
              )}
              {item.movements.length === 0 ? (
                <p className="text-sm text-muted">{t('detail.noMovements')}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {item.movements.map((m: InventoryMovementDTO) => (
                    <li
                      key={m.id}
                      className="flex flex-col gap-0.5 rounded-md border border-border px-3 py-2 text-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{t(`movementReason.${m.reason}`)}</span>
                        <span className="tabular text-xs text-muted">
                          {formatDate(m.createdAt, locale)}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted">
                        {(m.fromLocationId || m.toLocationId) && (
                          <span className="tabular">
                            {locationLabel(m.fromLocationId)} → {locationLabel(m.toLocationId)}
                          </span>
                        )}
                        {m.fromStatus && m.toStatus && m.fromStatus !== m.toStatus && (
                          <span>
                            {tInv(m.fromStatus)} → {tInv(m.toStatus)}
                          </span>
                        )}
                        {m.note && <span>{m.note}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </QueryState>
    </Modal>

      {/* Confirmación de acción destructiva (§7.6): marcar perdida/dañada mueve el item a
          reposición y queda en bitácora; se pide confirmar antes de disparar la mutación. */}
      <Modal
        open={markConfirmOpen}
        onClose={() => setMarkConfirmOpen(false)}
        title={t('mark.confirmTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMarkConfirmOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button variant="destructive" loading={mark.isPending} onClick={() => mark.mutate()}>
              {t('mark.confirmCta', { mark: t(`mark.${markKind}`) })}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <p>{t('mark.confirmQuestion', { mark: t(`mark.${markKind}`) })}</p>
          {mark.isError && (
            <Banner variant="danger" role="alert" title={t('mark.error')}>
              {getError(mark.error)}
            </Banner>
          )}
        </div>
      </Modal>
    </>
  );

  /** Los errores de publicar, con los textos propios del sellado (§70.3 (c)); ⛔ solo toast: va junto al botón. */
  function publishError(error: unknown) {
    const sealed = isSealed;
    const linked = sealedLinked;
    const err = asApiError(error);
    if (sealed && err?.status === 422 && err.code === 'SEALED_PRICE_IS_PER_PRODUCT') {
      return (
        <Banner variant="danger" role="alert" title={t('publish.error')}>
          <p>{tsp('errors.perProduct')}</p>
          <Link href={SHEET_ANCHOR_HREF} className="text-text underline underline-offset-4 hover:text-accent">
            {tsp('errors.perProductLink')}
          </Link>
        </Banner>
      );
    }
    if (linked && err?.status === 422 && err.code === 'PRICE_PENDING') {
      return (
        <Banner variant="danger" role="alert" title={t('publish.error')}>
          {t('publish.sealedPricePending')}
        </Banner>
      );
    }
    if (sealed && !linked && err?.status === 403) {
      return (
        <Banner variant="danger" role="alert" title={t('publish.error')}>
          {tsp('errors.ownerOnly')}
        </Banner>
      );
    }
    return (
      <Banner variant="danger" role="alert" title={t('publish.error')}>
        {getError(error)}
      </Banner>
    );
  }
}
