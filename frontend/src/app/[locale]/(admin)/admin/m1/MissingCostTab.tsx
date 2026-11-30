'use client';

import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { CostCaptureField, hasAcquisitionCost } from '@/components/admin/CostCaptureField';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { useIdemKey } from '@/lib/api/use-idem-key';
import { formatDate } from '@/lib/format';
import { acquisitionCostFor, getMissingCost, MISSING_COST_KEY, setItemCost } from '@/lib/api/inventory-cost';
import type { MissingCostItemDTO } from '@/lib/api/inventory-cost';
import { useRole } from '@/lib/role';

/**
 * §PISO-COSTO F0b — Inventario → «Piezas sin costo» (`GET /admin/inventory/missing-cost`, solo `super_admin`).
 * Atajo OPCIONAL: sin capturar nada la pieza sigue fuera del costo promedio y no frena ninguna venta. Cada fila
 * captura su costo (`PATCH /admin/inventory/:itemId/cost`, con `idempotencyKey` estable por intento) o lo marca como
 * «regalo» (0 explícito). El neto lo calcula el servidor; la pantalla solo manda pesos → centavos enteros.
 */
export function MissingCostTab() {
  const t = useTranslations('admin.inventory.missingCost');
  const { isSuperAdmin } = useRole();
  const [saved, setSaved] = useState<string | null>(null);

  const list = useInfiniteQuery({
    queryKey: [...MISSING_COST_KEY, 'list'],
    queryFn: ({ pageParam }) => getMissingCost(pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0);
      return last.items.length > 0 && loaded < last.total ? all.length + 1 : undefined;
    },
    enabled: isSuperAdmin,
  });

  if (!isSuperAdmin) {
    return (
      <Banner variant="info" role="status">
        {t('superOnly')}
      </Banner>
    );
  }

  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  return (
    <section className="flex flex-col gap-4" aria-label={t('title')}>
      <div className="flex flex-col gap-1">
        <h2 className="text-h3">{t('title')}</h2>
        <p className="text-sm text-muted">{t('intro')}</p>
        {list.isSuccess && (
          <p className="font-mono text-xs tabular-nums text-muted" data-testid="missing-cost-total">
            {t('total', { count: total })}
          </p>
        )}
      </div>
      {saved && (
        <Banner variant="success" role="status">
          {t('saved', { name: saved })}
        </Banner>
      )}
      <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => void list.refetch()}>
        {items.length === 0 ? (
          <p className="text-sm text-muted" data-testid="missing-cost-empty">
            {t('empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border border-y border-border">
            {items.map((it) => (
              <MissingCostRow key={it.itemId} item={it} onSaved={setSaved} />
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <div>
            <Button variant="secondary" onClick={() => void list.fetchNextPage()} loading={list.isFetchingNextPage}>
              {t('loadMore')}
            </Button>
          </div>
        )}
      </QueryState>
    </section>
  );
}

function MissingCostRow({ item, onSaved }: { item: MissingCostItemDTO; onSaved: (name: string) => void }) {
  const t = useTranslations('admin.inventory.missingCost');
  const tFinish = useTranslations('finish');
  const tv = useTranslations('version');
  const locale = useLocale() as AppLocale;
  const queryClient = useQueryClient();
  const errorMessage = useErrorMessage('operator');
  const idem = useIdemKey();
  const [price, setPrice] = useState('');
  const [gift, setGift] = useState(false);
  // Llave nueva si cambia el importe o «regalo»: un reintento con otro cuerpo no debe reusar la llave anterior (PC-2).
  const changeAmount = (v: string) => {
    idem.renew();
    setPrice(v);
  };
  const changeGift = (v: boolean) => {
    idem.renew();
    setGift(v);
  };
  const cost = acquisitionCostFor(price, gift);

  const save = useMutation({
    mutationFn: () =>
      setItemCost(item.itemId, {
        costCents: cost!.cents,
        // 0 explícito = regalo: el servidor lo distingue del hueco (`explicitZero`).
        ...(gift ? { explicitZero: true } : {}),
        idempotencyKey: idem.get(),
      }),
    onSuccess: () => {
      idem.renew();
      onSaved(item.card.name);
      void queryClient.invalidateQueries({ queryKey: MISSING_COST_KEY });
      void queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
    },
  });

  const originLabel = (src: string | null) =>
    src === 'compra' || src === 'aportacion_en_especie' || src === 'buylist' ? t(`origin.${src}`) : t('origin.unknown');
  const lang = item.language && item.language !== 'en' ? ` · ${tv(`language.${item.language}`)}` : '';
  return (
    <li className="flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between" data-testid={`missing-cost-row-${item.itemId}`}>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-sm font-medium text-text" lang="en">
          {item.card.name}
        </p>
        <p className="font-mono text-xs text-muted">
          {item.card.setName ? `${item.card.setName} · ` : ''}{tFinish(item.finish)}
          {lang}
          {item.condition ? ` · ${item.condition}` : ''}
        </p>
        <p className="font-mono text-xs text-muted">
          {t('acquiredAt', { date: formatDate(item.acquiredAt, locale) })}
          {` · ${originLabel(item.source)}`}
        </p>
      </div>
      <div className="flex w-full flex-col gap-2 md:w-72">
        <CostCaptureField
          label={t('costLabel')}
          value={price}
          onChange={changeAmount}
          gift={gift}
          onGiftChange={changeGift}
          showError={price.trim() !== ''}
        />
        {save.isError && (
          <Banner variant="danger" role="alert">
            {errorMessage(save.error)}
          </Banner>
        )}
        <Button
          size="sm"
          onClick={() => save.mutate()}
          disabled={!hasAcquisitionCost(price, gift) || save.isPending}
          loading={save.isPending}
        >
          {t('save')}
        </Button>
      </div>
    </li>
  );
}
