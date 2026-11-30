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
  revokeCostFloorSku,
  simulateCostFloor,
} from '@/lib/api/cost-floor';
import type {
  CostFloorListDTO,
  CostFloorSimulationDTO,
  CostFloorSkuDTO,
  CostFloorStatus,
} from '@/lib/api/cost-floor';
import { parseCostPesos } from '@/lib/api/inventory-cost';
import { useIdemKey } from '@/lib/api/use-idem-key';
import { formatCount, formatMoneyCents, formatSignedMoneyCents } from '@/lib/format';
import { useRole } from '@/lib/role';

/**
 * §PISO-COSTO F3 — Inventario → «Frenadas por costo» (`docs/API_CONTRACT_PISO_COSTO.md` §4 y §6, solo `super_admin`).
 * Lista los SKU que se venderían con pérdida (frenados) o que el dueño liberó con un precio mínimo. El modo
 * (`shadow` = prueba) se dice arriba, en claro. ⛔ Ninguna cifra de dinero se calcula aquí (PC-20): costo, equilibrio,
 * sugerido y margen llegan del servidor (lista y `simulate`); el front solo convierte pesos tecleados a centavos.
 */
type Filter = 'all' | CostFloorStatus;
const FILTERS: Filter[] = ['all', 'blocked', 'released'];

/** Pesos enteros tecleados → centavos (×100). `null` si trae centavos o no es número: el servidor exige múltiplo de 100. */
function parseWholePesos(raw: string): number | null {
  const cents = parseCostPesos(raw);
  return cents != null && cents % 100 === 0 ? cents : null;
}

/** bps → «10.5 %» (solo presentación del porcentaje que manda el servidor). */
function formatBps(bps: number, locale: AppLocale): string {
  return `${new Intl.NumberFormat(locale === 'es' ? 'es-MX' : 'en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(bps / 100)} %`;
}

export function CostFloorTab() {
  const t = useTranslations('admin.inventory.costFloor');
  const { isSuperAdmin } = useRole();
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<CostFloorSkuDTO | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const locale = useLocale() as AppLocale;

  const list = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'list', filter, page],
    queryFn: () => getCostFloorSkus(filter, page),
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
      <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => void list.refetch()}>
        {data && data.items.length === 0 ? (
          <p className="text-sm text-muted" data-testid="cost-floor-empty">
            {t('empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {data?.items.map((s) => (
              <CostFloorRow key={s.skuKey} sku={s} onRelease={() => setEditing(s)} onDone={setDone} />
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
          sku={editing}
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

/** §4 informativo (sin acciones): precios a mano y descuentos bajo costo. Todo viene calculado del servidor. */
function InfoSection({ data }: { data: CostFloorListDTO }) {
  const t = useTranslations('admin.inventory.costFloor.info');
  const locale = useLocale() as AppLocale;
  const money = (c: number) => formatMoneyCents(c, locale);
  const owner = data.ownerBelowCost ?? [];
  const disc = data.discountBelowCost ?? [];
  const ownerCount = data.totals.ownerBelowCostCount ?? owner.length;
  const discCount = data.totals.discountBelowCostCount ?? disc.length;
  if (ownerCount === 0 && discCount === 0) return null;
  return (
    <details className="border-t border-border pt-3" data-testid="cost-floor-info">
      <summary className="cursor-pointer text-sm font-medium text-text focus-visible:shadow-focus">
        {t('summary')} ({ownerCount + discCount})
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        <p className="text-sm text-muted">{t('intro')}</p>
        <div className="flex flex-col gap-1" data-testid="cost-floor-info-owner">
          <h3 className="text-sm font-medium text-text">
            {t('ownerTitle')} ({ownerCount})
          </h3>
          <ul className="flex flex-col gap-1 font-mono text-xs tabular-nums text-text">
            {owner.map((o) => (
              <li key={`${o.pieceId}-${o.source}`}>
                {t('ownerRow', {
                  name: o.cardName,
                  price: money(o.priceCents),
                  net: money(o.netCents),
                  cost: money(o.avgCostNetCents),
                  loss: money(o.lossCents),
                })}{' '}
                <span className="text-muted">({t(`source.${o.source}`)})</span>
              </li>
            ))}
          </ul>
          {ownerCount > owner.length && <p className="text-xs text-muted">{t('more', { count: ownerCount - owner.length })}</p>}
        </div>
        <div className="flex flex-col gap-1" data-testid="cost-floor-info-discount">
          <h3 className="text-sm font-medium text-text">
            {t('discountTitle')} ({discCount})
          </h3>
          <ul className="flex flex-col gap-1 font-mono text-xs tabular-nums text-text">
            {disc.map((d) => (
              <li key={`${d.orderId}-${d.skuKey}`}>
                {t('discountRow', {
                  name: d.cardName,
                  code: d.code,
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
  sku,
  onRelease,
  onDone,
}: {
  sku: CostFloorSkuDTO;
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
  const money = (c: number) => formatMoneyCents(c, locale);

  const revoke = useMutation({
    mutationFn: () => revokeCostFloorSku(sku.skuKey),
    onSuccess: () => {
      setConfirmRevoke(false);
      onDone(t('revoked', { name: sku.card.name }));
      void qc.invalidateQueries({ queryKey: COST_FLOOR_KEY });
    },
  });

  const lang = sku.language && sku.language !== 'en' ? ` · ${tv(`language.${sku.language}`)}` : '';
  const blocked = sku.status === 'blocked';
  return (
    <li className="flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between" data-testid={`cost-floor-row-${sku.skuKey}`}>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-text">
          <span lang="en">{sku.card.name}</span>
          <Badge tone={blocked ? 'danger' : 'info'} shape="outline">
            {t(`status.${sku.status}`)}
          </Badge>
          {sku.suspect && <Badge tone="warning">{t('suspect')}</Badge>}
          {sku.belowCost && <Badge tone="warning">{t('belowCost')}</Badge>}
        </p>
        <p className="font-mono text-xs text-muted">
          {sku.card.setName ? `${sku.card.setName} · ` : ''}
          {tFinish(sku.finish)}
          {lang}
          {sku.ligaLabel ? ` · ${sku.ligaLabel}` : ''}
        </p>
        <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-text sm:grid-cols-3">
          <Stat label={t('col.pieces')} value={formatCount(sku.piecesCount, locale)} />
          <Stat label={t('col.avgCost')} value={money(sku.avgCostNetCents)} />
          <Stat label={t('col.minMax')} value={`${money(sku.minCostCents)} – ${money(sku.maxCostCents)}`} />
          <Stat label={t('col.market')} value={money(sku.marketPriceCents)} />
          <Stat label={t('col.estLoss')} value={`${money(sku.estLossPerPieceCents)} · ${money(sku.estLossTotalCents)}`} />
          {sku.minPriceCents != null && <Stat label={t('col.minPrice')} value={money(sku.minPriceCents)} />}
          {sku.zeroCostPieces > 0 && <Stat label={t('col.zeroCost')} value={formatCount(sku.zeroCostPieces, locale)} />}
        </dl>
        {sku.expiresInDays != null && (
          <p className="font-mono text-xs text-muted">{t('expiresIn', { days: sku.expiresInDays })}</p>
        )}
      </div>
      <div className="flex w-full flex-col gap-2 md:w-60">
        <Button size="sm" onClick={onRelease}>
          {blocked ? t('release') : t('edit')}
        </Button>
        {!blocked &&
          (confirmRevoke ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted">{t('revokeConfirm')}</p>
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
              {t('revoke')}
            </Button>
          ))}
        {revoke.isError && (
          <Banner variant="danger" role="alert">
            {errorMessage(revoke.error)}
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
  sku,
  onClose,
  onReleased,
}: {
  sku: CostFloorSkuDTO;
  onClose: () => void;
  onReleased: (name: string) => void;
}) {
  const t = useTranslations('admin.inventory.costFloor');
  const locale = useLocale() as AppLocale;
  const qc = useQueryClient();
  const errorMessage = useErrorMessage('operator');
  const idem = useIdemKey();
  const confirmId = useId();
  const money = (c: number) => formatMoneyCents(c, locale);

  // Precarga: el mínimo actual si se edita; si no, el sugerido del servidor (en pesos tecleables).
  const initialCents = sku.status === 'released' && sku.minPriceCents ? sku.minPriceCents : sku.suggestedPriceCents;
  const [price, setPrice] = useState(String(Math.round(initialCents / 100)));
  const [confirmLoss, setConfirmLoss] = useState(false);
  const cents = parseWholePesos(price);

  // `simulate` con un pequeño retardo: el margen se actualiza mientras se teclea sin una petición por letra.
  const [debounced, setDebounced] = useState<number | null>(cents);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(cents), 300);
    return () => clearTimeout(id);
  }, [cents]);

  const typed = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'sim', sku.skuKey, debounced],
    queryFn: () => simulateCostFloor(sku.skuKey, debounced!),
    enabled: debounced != null && debounced > 0,
    retry: false,
  });
  const suggested = useQuery({
    queryKey: [...COST_FLOOR_KEY, 'sim', sku.skuKey, sku.suggestedPriceCents],
    queryFn: () => simulateCostFloor(sku.skuKey, sku.suggestedPriceCents),
    retry: false,
  });

  const release = useMutation({
    mutationFn: () =>
      releaseCostFloorSku(sku.skuKey, {
        priceCents: cents!,
        ...(confirmLoss ? { confirmLoss: true } : {}),
        idempotencyKey: idem.get(),
      }),
    onSuccess: () => {
      idem.renew();
      void qc.invalidateQueries({ queryKey: COST_FLOOR_KEY });
      void qc.invalidateQueries({ queryKey: ['admin-inventory'] });
      onReleased(sku.card.name);
    },
  });

  const sim = typed.data && typed.data.at.priceCents === cents ? typed.data : null;
  // El servidor decide si hay pérdida (`positive`) y, si no confirmaron, responde 422 `COST_FLOOR_LOSS_UNCONFIRMED`.
  const loss = sim ? !sim.at.positive : release.error instanceof ApiClientError && release.error.code === 'COST_FLOOR_LOSS_UNCONFIRMED';
  const lossBlocked = loss && !confirmLoss;
  const lossUnconfirmed422 = release.error instanceof ApiClientError && release.error.code === 'COST_FLOOR_LOSS_UNCONFIRMED';

  return (
    <Modal
      open
      onClose={onClose}
      title={t('modal.title', { name: sku.card.name })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            onClick={() => release.mutate()}
            loading={release.isPending}
            disabled={cents == null || cents <= 0 || lossBlocked || !sim}
          >
            {t('modal.confirm')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{t('modal.intro')}</p>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-xs tabular-nums text-text">
          <Stat label={t('col.avgCost')} value={money(sku.avgCostNetCents)} />
          <Stat label={t('col.minMax')} value={`${money(sku.minCostCents)} – ${money(sku.maxCostCents)}`} />
          <Stat label={t('col.market')} value={money(sku.marketPriceCents)} />
          <Stat label={t('col.breakeven')} value={money(sku.breakevenCents)} />
          <Stat label={t('col.suggested')} value={money(sku.suggestedPriceCents)} />
        </dl>
        {suggested.data && <MarginLine label={t('modal.atSuggested')} at={suggested.data.at} testId="cost-floor-margin-suggested" />}
        <Input
          label={t('modal.priceLabel')}
          prefix="MX$"
          inputMode="decimal"
          value={price}
          onChange={(e) => {
            idem.renew();
            setConfirmLoss(false);
            setPrice(e.target.value);
          }}
          error={price.trim() !== '' && cents == null ? t('modal.priceInvalid') : undefined}
          hint={t('modal.priceHint')}
        />
        {sim && <MarginLine label={t('modal.atTyped')} at={sim.at} testId="cost-floor-margin-typed" />}
        {typed.isError && (
          <Banner variant="danger" role="alert">
            {errorMessage(typed.error)}
          </Banner>
        )}
        {(loss || lossUnconfirmed422) && (
          <div className="flex flex-col gap-2 border-l-2 border-accent pl-3" data-testid="cost-floor-loss">
            <p className="text-sm text-accent">
              {t('modal.lossWarning', { loss: money(sku.estLossPerPieceCents) })}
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
            {errorMessage(release.error)}
          </Banner>
        )}
      </div>
    </Modal>
  );
}
