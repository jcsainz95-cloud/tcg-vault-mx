'use client';

import { useEffect, useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { ApiClientError } from '@/lib/api-client';
import {
  COST_FLOOR_KEY,
  getCostFloorSkus,
  releaseCostFloorSku,
  releaseCostFloorPiece,
  revokeCostFloorPiece,
  revokeCostFloorSku,
  simulateCostFloor,
} from '@/lib/api/cost-floor';
import type {
  CostFloorItemDTO,
  CostFloorKindFilter,
  CostFloorListDTO,
  CostFloorSimulationDTO,
  CostFloorSkuDTO,
  CostFloorStatus,
} from '@/lib/api/cost-floor';
import { parseCostPesos } from '@/lib/api/inventory-cost';
import { useIdemKey } from '@/lib/api/use-idem-key';
import { formatBpsPct, formatCount, formatMoneyCents, formatSignedMoneyCents } from '@/lib/format';
import { useRole } from '@/lib/role';

/**
 * §PISO-COSTO F3 — Inventario → «Frenadas por costo» (`docs/API_CONTRACT_PISO_COSTO.md` §4 y §6, solo `super_admin`).
 * Lista los SKU que se venderían con pérdida (frenados) o que el dueño liberó con un precio mínimo. El modo
 * (`shadow` = prueba) se dice arriba, en claro. ⛔ Ninguna cifra de dinero se calcula aquí (PC-20): costo, equilibrio,
 * sugerido y margen llegan del servidor (lista y `simulate`); el front solo convierte pesos tecleados a centavos.
 */
type Filter = 'all' | CostFloorStatus;
const FILTERS: Filter[] = ['all', 'blocked', 'released'];
const KIND_FILTERS: CostFloorKindFilter[] = ['all', 'sku', 'piece'];

/** Pesos enteros tecleados → centavos (×100). `null` si trae centavos o no es número: el servidor exige múltiplo de 100. */
function parseWholePesos(raw: string): number | null {
  const cents = parseCostPesos(raw);
  return cents != null && cents % 100 === 0 ? cents : null;
}

const formatBps = formatBpsPct;

const DASH = '—';

/** 409 `COST_FLOOR_NOT_BLOCKED` con `details.reason='shadow'` (PC-33): el modo prueba solo informa. */
function isShadow409(err: unknown): boolean {
  return err instanceof ApiClientError && err.code === 'COST_FLOOR_NOT_BLOCKED' && err.details?.reason === 'shadow';
}

export function CostFloorTab() {
  const t = useTranslations('admin.inventory.costFloor');
  const { isSuperAdmin } = useRole();
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [kind, setKind] = useState<CostFloorKindFilter>('all');
  const [editing, setEditing] = useState<CostFloorItemDTO | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const locale = useLocale() as AppLocale;

  const list = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'list', filter, kind, page],
    queryFn: () => getCostFloorSkus(filter, page, kind),
    enabled: isSuperAdmin,
  });

  if (!isSuperAdmin) {
    return (
      <Banner variant="info" role="status">
        {t('superOnly')}
      </Banner>
    );
  }

  const data = list.data;
  return (
    <section className="flex flex-col gap-4" aria-label={t('title')}>
      <div className="flex flex-col gap-1">
        <h2 className="text-h3">{t('title')}</h2>
        <p className="text-sm text-muted">{t('intro')}</p>
      </div>
      {data && (
        <Banner variant={data.mode === 'on' ? 'success' : 'warning'} role="status" title={t(`mode.${data.mode}.title`)}>
          <span data-testid="cost-floor-mode" data-mode={data.mode}>
            {t(`mode.${data.mode}.body`)}
          </span>
        </Banner>
      )}
      {data && (
        <p className="font-mono text-xs tabular-nums text-muted" data-testid="cost-floor-totals">
          {t('totals', {
            blocked: data.totals.blocked,
            released: data.totals.released,
            blockedPieces: data.totals.blockedPieces ?? 0,
            releasedPieces: data.totals.releasedPieces ?? 0,
            loss: formatMoneyCents(data.totals.estLossTotalCents, locale),
          })}
        </p>
      )}
      {done && (
        <Banner variant="success" role="status">
          {done}
        </Banner>
      )}
      <div className="flex gap-4 border-b border-border" role="group" aria-label={t('filterLabel')}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => {
              setFilter(f);
              setPage(1);
            }}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm ${filter === f ? 'border-primary text-text' : 'border-transparent text-muted hover:text-text'}`}
          >
            {t(`filter.${f}`)}
          </button>
        ))}
      </div>
      <div className="flex gap-4 border-b border-border" role="group" aria-label={t('kindLabel')}>
        {KIND_FILTERS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              setPage(1);
            }}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm ${kind === k ? 'border-primary text-text' : 'border-transparent text-muted hover:text-text'}`}
          >
            {t(`kind.${k}`)}
          </button>
        ))}
      </div>
      <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => void list.refetch()}>
        {data && data.items.length === 0 ? (
          <p className="text-sm text-muted" data-testid="cost-floor-empty">
            {t('empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {data?.items.map((s) => (
              <CostFloorRow key={`${s.kind}-${s.id}`} item={s} canAct={data.mode === 'on'} onRelease={() => setEditing(s)} onDone={setDone} />
            ))}
          </ul>
        )}
      </QueryState>
      {data && data.total > data.pageSize && (
        <Pager data={data} onPage={setPage} />
      )}
            {data && page === 1 && <InfoSection data={data} />}
      {editing && (
        <ReleaseModal
          item={editing}
          onClose={() => setEditing(null)}
          onReleased={(name) => {
            setEditing(null);
            setDone(t('released', { name }));
          }}
        />
      )}
    </section>
  );
}

function Pager({ data, onPage }: { data: CostFloorListDTO; onPage: (p: number) => void }) {
  const t = useTranslations('admin.inventory.costFloor.pager');
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  return (
    <nav className="flex items-center justify-between gap-3" aria-label={t('label')} data-testid="cost-floor-pager">
      <Button size="sm" variant="secondary" disabled={data.page <= 1} onClick={() => onPage(data.page - 1)}>
        {t('prev')}
      </Button>
      <p className="font-mono text-xs tabular-nums text-muted" aria-live="polite">
        {t('of', { page: data.page, pages, total: data.total })}
      </p>
      <Button size="sm" variant="secondary" disabled={data.page >= pages} onClick={() => onPage(data.page + 1)}>
        {t('next')}
      </Button>
    </nav>
  );
}

/** §4 informativo (sin acciones): descuentos que bajaron una venta de costo. Todo viene calculado del servidor. */
function InfoSection({ data }: { data: CostFloorListDTO }) {
  const t = useTranslations('admin.inventory.costFloor.info');
  const locale = useLocale() as AppLocale;
  const money = (c: number) => formatMoneyCents(c, locale);
  const disc = data.discountBelowCost ?? [];
  const discCount = data.totals.discountBelowCostCount ?? disc.length;
  if (discCount === 0) return null;
  return (
    <details className="border-t border-border pt-3" data-testid="cost-floor-info">
      <summary className="cursor-pointer text-sm font-medium text-text focus-visible:shadow-focus">
        {t('summary')} ({discCount})
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        <p className="text-sm text-muted">{t('intro')}</p>
        <div className="flex flex-col gap-1" data-testid="cost-floor-info-discount">
          <h3 className="text-sm font-medium text-text">
            {t('discountTitle')} ({discCount})
          </h3>
          <ul className="flex flex-col gap-1 font-mono text-xs tabular-nums text-text">
            {disc.map((d, i) => (
              <li key={`${d.orderId}-${d.skuKey}-${d.at}-${i}`}>
                {t('discountRow', {
                  name: d.cardName,
                  code: d.code ?? DASH,
                  paid: money(d.paidCents),
                  net: money(d.netCents),
                  cost: money(d.costCents),
                  loss: money(d.lossCents),
                })}
              </li>
            ))}
          </ul>
          {discCount > disc.length && <p className="text-xs text-muted">{t('more', { count: discCount - disc.length })}</p>}
        </div>
      </div>
    </details>
  );
}

function CostFloorRow({
  item,
  canAct,
  onRelease,
  onDone,
}: {
  item: CostFloorItemDTO;
  /** Solo en modo `on` (PC-33): en `shadow`/`off` la lista solo informa. */
  canAct: boolean;
  onRelease: () => void;
  onDone: (msg: string) => void;
}) {
  const t = useTranslations('admin.inventory.costFloor');
  const tFinish = useTranslations('finish');
  const tv = useTranslations('version');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const errorMessage = useErrorMessage('operator');
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const money = (c: number | null) => (c != null ? formatMoneyCents(c, locale) : DASH);
  const isPiece = item.kind === 'piece';

  const revoke = useMutation({
    mutationFn: () => (item.kind === 'piece' ? revokeCostFloorPiece(item.id) : revokeCostFloorSku(item.skuKey)),
    onSuccess: () => {
      setConfirmRevoke(false);
      onDone(t(isPiece ? 'owner.revoked' : 'revoked', { name: item.card.name }));
      void qc.invalidateQueries({ queryKey: COST_FLOOR_KEY });
      void qc.invalidateQueries({ queryKey: ['admin-inventory'] });
    },
  });

  const lang = item.language && item.language !== 'en' ? ` · ${tv(`language.${item.language}`)}` : '';
  const blocked = item.status === 'blocked';
  return (
    <li className="flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between" data-testid={`cost-floor-row-${item.id}`} data-kind={item.kind}>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-text">
          <span lang="en">{item.card.name}</span>
          <Badge tone={blocked ? 'danger' : 'info'} shape="outline">
            {t(`status.${item.status}`)}
          </Badge>
          {item.kind === 'piece' && <Badge tone="neutral">{t('owner.chip')}</Badge>}
          {item.kind === 'sku' && item.suspect && <Badge tone="warning">{t('suspect')}</Badge>}
          {item.belowCost && <Badge tone="warning">{t('belowCost')}</Badge>}
        </p>
        <p className="font-mono text-xs text-muted">
          {item.card.setName ? `${item.card.setName} · ` : ''}
          {tFinish(item.finish)}
          {lang}
          {item.ligaLabel ? ` · ${item.ligaLabel}` : ''}
        </p>
        <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-text sm:grid-cols-3">
          {item.kind === 'sku' ? (
            <>
              <Stat label={t('col.pieces')} value={formatCount(item.piecesCount, locale)} />
              <Stat label={t('col.avgCost')} value={money(item.avgCostNetCents)} />
              <Stat label={t('col.minMax')} value={`${money(item.minCostCents)} – ${money(item.maxCostCents)}`} />
            </>
          ) : (
            <>
              <Stat label={t('owner.col.ownPrice')} value={`${money(item.ownPriceCents)} (${t(`owner.source.${item.source}`)})`} />
              <Stat label={t('owner.col.net')} value={money(item.netCents)} />
              <Stat label={t('col.avgCost')} value={money(item.avgCostNetCents)} />
            </>
          )}
          <Stat label={t('col.market')} value={money(item.marketPriceCents)} />
          <Stat
            label={t('col.estLoss')}
            value={item.kind === 'piece' ? money(item.estLossPerPieceCents) : `${money(item.estLossPerPieceCents)} · ${money(item.estLossTotalCents)}`}
          />
          {item.minPriceCents != null && <Stat label={t('col.minPrice')} value={money(item.minPriceCents)} />}
          {item.kind === 'sku' && item.zeroCostPieces > 0 && <Stat label={t('col.zeroCost')} value={formatCount(item.zeroCostPieces, locale)} />}
        </dl>
        {item.kind === 'piece' && item.minSource && (
          <p className="font-mono text-xs text-muted">{t(`owner.minSource.${item.minSource}`)}</p>
        )}
        {item.kind === 'sku' && item.expiresInDays != null && (
          <p className="font-mono text-xs text-muted">{t('expiresIn', { days: item.expiresInDays })}</p>
        )}
      </div>
      <div className="flex w-full flex-col gap-2 md:w-60">
        {canAct && (blocked || item.kind === 'sku') && (
          <Button size="sm" onClick={onRelease}>
            {blocked ? t('release') : t('edit')}
          </Button>
        )}
        {canAct &&
          !blocked &&
          (confirmRevoke ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted">{t(isPiece ? 'owner.revokeConfirm' : 'revokeConfirm')}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => revoke.mutate()} loading={revoke.isPending}>
                  {t('revokeYes')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirmRevoke(false)}>
                  {t('cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => setConfirmRevoke(true)}>
              {isPiece ? t('owner.revoke') : t('revoke')}
            </Button>
          ))}
        {revoke.isError && (
          <Banner variant="danger" role="alert">
            {isShadow409(revoke.error) ? t('shadowBlocked') : errorMessage(revoke.error)}
          </Banner>
        )}
      </div>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[10px] uppercase tracking-eyebrow text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Margen del servidor: $ y %, en rojo si negativo. Nunca se calcula aquí. */
function MarginLine({ label, at, testId }: { label: string; at: CostFloorSimulationDTO['at']; testId: string }) {
  const locale = useLocale() as AppLocale;
  const t = useTranslations('admin.inventory.costFloor');
  return (
    <div className="flex flex-col gap-0.5 border-t border-border pt-2" data-testid={testId} data-positive={at.positive}>
      <p className="eyebrow">{label}</p>
      <p className="font-mono text-sm tabular-nums text-text">
        {t('modal.salePrice', { price: formatMoneyCents(at.priceCents, locale), net: formatMoneyCents(at.netCents, locale) })}
      </p>
      <p className={`font-mono text-sm tabular-nums ${at.positive ? 'text-success' : 'text-accent'}`}>
        {t('modal.margin', {
          cents: formatSignedMoneyCents(at.marginCents, locale),
          pct: formatBps(at.marginBps, locale),
        })}
      </p>
    </div>
  );
}

function ReleaseModal({
  item,
  onClose,
  onReleased,
}: {
  item: CostFloorItemDTO;
  onClose: () => void;
  onReleased: (name: string) => void;
}) {
  const t = useTranslations('admin.inventory.costFloor');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const errorMessage = useErrorMessage('operator');
  const idem = useIdemKey();
  const confirmId = useId();
  const money = (c: number | null) => (c != null ? formatMoneyCents(c, locale) : DASH);
  const sku: CostFloorSkuDTO | undefined = item.kind === 'sku' ? item : undefined;
  const piece = item.kind === 'piece' ? item : undefined;
  const skuKey = item.skuKey;
  const name = item.card.name;
  const pieceId = piece?.id;
  // Pieza que sigue el mínimo vigente de su SKU: solo se muestra y se confirma (no se envía `priceCents`, 422 si se envía).
  const fixedMin = piece && piece.minSource === 'sku' && piece.minPriceCents ? piece.minPriceCents : null;

  // Semilla de `simulate`: el sugerido del SKU si lo tenemos; en pieza, una sonda neutra (MX$1) solo para que el servidor
  // devuelva sugerido y equilibrio (no es un cálculo de dinero ni el precio propio de la pieza). Después se simula AL sugerido.
  const seedCents = sku?.suggestedPriceCents ?? 100;
  const base = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'sim', skuKey, seedCents, pieceId ?? null],
    queryFn: () => (pieceId ? simulateCostFloor(skuKey, seedCents, pieceId) : simulateCostFloor(skuKey, seedCents)),
    retry: false,
    enabled: fixedMin == null,
  });
  const suggestedCents = sku?.suggestedPriceCents ?? base.data?.suggestedPriceCents ?? null;
  const atSuggestedQ = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'sim', skuKey, suggestedCents, pieceId ?? null],
    queryFn: () => simulateCostFloor(skuKey, suggestedCents!, pieceId),
    retry: false,
    enabled: fixedMin == null && piece != null && suggestedCents != null && suggestedCents > 0,
  });
  const atSuggested = sku ? base.data : atSuggestedQ.data;

  // Precarga: el mínimo actual si se edita un SKU liberado; si no, el sugerido del servidor (en pesos tecleables).
  const initialCents = sku?.status === 'released' && sku.minPriceCents && !piece ? sku.minPriceCents : suggestedCents;
  const [price, setPrice] = useState(initialCents != null ? String(Math.round(initialCents / 100)) : '');
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched && price === '' && suggestedCents != null) setPrice(String(Math.round(suggestedCents / 100)));
  }, [touched, price, suggestedCents]);
  const [confirmLoss, setConfirmLoss] = useState(false);
  const cents = parseWholePesos(price);

  // `simulate` con un pequeño retardo: el margen se actualiza mientras se teclea sin una petición por letra.
  const [debounced, setDebounced] = useState<number | null>(cents);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(cents), 300);
    return () => clearTimeout(id);
  }, [cents]);

  const typed = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'sim', skuKey, debounced, pieceId ?? null],
    queryFn: () => (pieceId ? simulateCostFloor(skuKey, debounced!, pieceId) : simulateCostFloor(skuKey, debounced!)),
    enabled: fixedMin == null && debounced != null && debounced > 0,
    retry: false,
  });

  const release = useMutation({
    mutationFn: () => {
      const loss = confirmLoss ? { confirmLoss: true as const } : {};
      if (piece) {
        return releaseCostFloorPiece(piece.id, {
          ...(fixedMin == null ? { priceCents: cents! } : {}),
          ...loss,
          idempotencyKey: idem.get(),
        });
      }
      return releaseCostFloorSku(skuKey, { priceCents: cents!, ...loss, idempotencyKey: idem.get() });
    },
    onSuccess: () => {
      idem.renew();
      void qc.invalidateQueries({ queryKey: COST_FLOOR_KEY });
      void qc.invalidateQueries({ queryKey: ['admin-inventory'] });
      onReleased(name);
    },
  });

  const sim = typed.data && typed.data.at.priceCents === cents ? typed.data : null;
  // El servidor decide si hay pérdida (`positive`) y, si no confirmaron, responde 422 `COST_FLOOR_LOSS_UNCONFIRMED`.
  const lossUnconfirmed422 = release.error instanceof ApiClientError && release.error.code === 'COST_FLOOR_LOSS_UNCONFIRMED';
  const loss = fixedMin != null ? Boolean(piece?.belowCost) || lossUnconfirmed422 : sim ? !sim.at.positive : lossUnconfirmed422;
  const lossBlocked = loss && !confirmLoss;
  const stats = sku ?? base.data ?? null;
  const lossPerPiece = sku?.estLossPerPieceCents;

  return (
    <Modal
      open
      onClose={onClose}
      title={t('modal.title', { name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => release.mutate()}
            loading={release.isPending}
            disabled={fixedMin != null ? lossBlocked : cents == null || cents <= 0 || lossBlocked || !sim}
          >
            {fixedMin != null ? t('owner.modal.confirmFixed') : t('modal.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{piece ? t('owner.modal.intro') : t('modal.intro')}</p>
        {fixedMin != null ? (
          <p className="font-mono text-sm tabular-nums text-text" data-testid="cost-floor-owner-fixed-min">
            {t('owner.modal.fixedMin', { min: money(fixedMin) })}
          </p>
        ) : (
          <>
            {stats && (
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-text">
                <Stat label={t('col.avgCost')} value={money(stats.avgCostNetCents)} />
                {sku && <Stat label={t('col.minMax')} value={`${money(sku.minCostCents)} – ${money(sku.maxCostCents)}`} />}
                <Stat label={t('col.market')} value={money(stats.marketPriceCents)} />
                <Stat label={t('col.breakeven')} value={money(stats.breakevenCents)} />
                <Stat label={t('col.suggested')} value={money(stats.suggestedPriceCents)} />
              </dl>
            )}
            {atSuggested && <MarginLine label={t('modal.atSuggested')} at={atSuggested.at} testId="cost-floor-margin-suggested" />}
            <Input
              label={t('modal.priceLabel')}
              prefix="MX$"
              inputMode="decimal"
              value={price}
              onChange={(e) => {
                idem.renew();
                setTouched(true);
                setConfirmLoss(false);
                setPrice(e.target.value);
              }}
              error={price.trim() !== '' && cents == null ? t('modal.priceInvalid') : undefined}
              hint={t('modal.priceHint')}
            />
            {sim && <MarginLine label={t('modal.atTyped')} at={sim.at} testId="cost-floor-margin-typed" />}
            {typed.isError && (
              <Banner variant="danger" role="alert">
                {isShadow409(typed.error) ? t('shadowBlocked') : errorMessage(typed.error)}
              </Banner>
            )}
          </>
        )}
        {loss && (
          <div className="flex flex-col gap-2 border-l-2 border-accent pl-3" data-testid="cost-floor-loss">
            <p className="text-sm text-accent">
              {lossPerPiece != null && !piece ? t('modal.lossWarning', { loss: money(lossPerPiece) }) : t('owner.modal.lossWarning')}
            </p>
            <label htmlFor={confirmId} className="flex cursor-pointer items-center gap-3 text-sm text-text">
              <input
                id={confirmId}
                type="checkbox"
                checked={confirmLoss}
                onChange={(e) => {
                  idem.renew();
                  setConfirmLoss(e.target.checked);
                }}
                className="h-4 w-4 shrink-0 cursor-pointer appearance-none border border-border-strong checked:border-text checked:bg-text focus-visible:shadow-focus"
              />
              {t('modal.confirmLoss')}
            </label>
          </div>
        )}
        {release.isError && !lossUnconfirmed422 && (
          <Banner variant="danger" role="alert">
            {isShadow409(release.error) ? t('shadowBlocked') : errorMessage(release.error)}
          </Banner>
        )}
      </div>
    </Modal>
  );
}
