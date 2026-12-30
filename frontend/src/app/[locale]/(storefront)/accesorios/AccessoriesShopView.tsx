'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { StoreTabs } from '@/components/domain/StoreTabs';
import { getAccessories } from '@/lib/api';
import { useCart } from '@/lib/cart';
import { useSession } from '@/lib/session';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { cn } from '@/lib/cn';
import {
  ACCESSORIES_PAGE_SIZE as PAGE_SIZE,
  ACCESSORY_Q_MAX,
  accessoriesFiltersKey,
  accessoriesHref,
  parseAccessoriesSearchParams,
  serializeAccessoriesFilters,
  type AccessoryFilters,
} from '@/lib/accessories-url';
import { ACCESSORY_CATEGORIES, type AccessoryCategory, type AccessoryListResponse } from '@/types/contract';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { SignedInAccessoryNotice } from '@/components/domain/accessories/SignedInNotice';
import { Paginator } from '../_shared/Paginator';
import { trackAddAccessory } from '@/lib/measurement/ecommerce';
import { CartAddedToast } from '../catalog/CartAddedToast';
import { AccessoryTile } from './AccessoryTile';

/** §SSR-CATALOGO · edad del dato del servidor → `updatedAt` del navegador (desconocida/ilegible/negativa ⇒ 0 = vieja). */
function updatedAtOf(ageMs: number | null | undefined, now: number): number {
  if (ageMs == null || !Number.isFinite(ageMs) || ageMs < 0) return 0;
  return Math.max(0, now - ageMs);
}

/** Escribe los filtros en la barra de direcciones sin viaje al servidor (`history`, que Next 15 sincroniza). */
function writeFiltersToUrl(filters: AccessoryFilters, mode: 'push' | 'replace'): string | null {
  if (typeof window === 'undefined') return null;
  const current = new URLSearchParams(window.location.search);
  const next = serializeAccessoriesFilters(filters, current).toString();
  if (next === current.toString()) return null;
  const url = `${window.location.pathname}${next ? `?${next}` : ''}`;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
  return next;
}

export interface AccessoriesShopViewProps {
  /** §SSR-CATALOGO: la lectura del servidor para `initialFilters`; ausente ⇒ carga en cliente (como antes). */
  initialData?: AccessoryListResponse | null;
  /** Edad (ms) de `initialData` (cabecera `Date` del backend); `null`/ausente ⇒ vieja ⇒ relee al montar. */
  initialAgeMs?: number | null;
  /** Filtros con que el servidor pidió `initialData`. */
  initialFilters?: AccessoryFilters;
}

/**
 * Pestaña «Accesorios» de la Tienda (`API_CONTRACT §AC.3`, `DESIGN_SYSTEM §AC-UX.1/.2/.4`). El servidor ya ordena
 * (disponibles primero, agotados al final): ⛔ la pantalla no reordena ni calcula precios. Sin cuenta y con cuenta;
 * con cuenta (P-AC-1) el listado es igual pero sin «Agregar» y con el aviso una vez.
 *
 * §SSR-CATALOGO: la URL es la fuente de los filtros (`parseAccessoriesSearchParams`, el mismo parser del servidor ⇒ el
 * primer render del cliente = el del servidor); categorías y paginador son enlaces rastreables.
 */
export function AccessoriesShopView({ initialData, initialAgeMs, initialFilters }: AccessoriesShopViewProps = {}) {
  const t = useTranslations('accessories');
  const searchParams = useSearchParams();
  const spKey = searchParams?.toString() ?? '';
  const cart = useCart();
  const { isAuthenticated } = useSession();

  const [filters, setFilters] = useState<AccessoryFilters>(
    () => initialFilters ?? parseAccessoriesSearchParams(searchParams ?? new URLSearchParams()),
  );
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const { category } = filters;
  const page = filters.page ?? 1;
  const [qInput, setQInput] = useState(filters.q ?? '');
  const q = useDebouncedValue(qInput.trim(), 300);
  // Lo último que esta vista escribió en la URL: distingue su propia escritura de un atrás/adelante del navegador.
  const written = useRef(spKey);
  const lastQ = useRef(filters.q ?? '');
  useEffect(() => {
    if (spKey === written.current) return;
    written.current = spKey;
    const parsed = parseAccessoriesSearchParams(new URLSearchParams(spKey));
    lastQ.current = parsed.q ?? '';
    setFilters(parsed);
    setQInput(parsed.q ?? '');
  }, [spKey]);
  /** Parámetros ajenos a los filtros (`utm_*`) que los enlaces conservan. */
  const base = useMemo(() => new URLSearchParams(spKey), [spKey]);

  function update(next: AccessoryFilters, mode: 'push' | 'replace' = 'replace') {
    setFilters(next);
    const w = writeFiltersToUrl(next, mode);
    if (w !== null) written.current = w;
  }

  // La búsqueda (debounced) vuelve a la página 1 y se refleja en la URL, que es compartible.
  useEffect(() => {
    if (q === lastQ.current) return;
    lastQ.current = q;
    const cur = filtersRef.current;
    setFilters({ ...cur, q: q || undefined, page: undefined });
    const w = writeFiltersToUrl({ ...cur, q: q || undefined, page: undefined }, 'replace');
    if (w !== null) written.current = w;
  }, [q]);

  const filtersKey = JSON.stringify(accessoriesFiltersKey(filters));
  // El instante del montaje, fijo: react-query solo lee `initialDataUpdatedAt` al crear la entrada de la clave.
  const [mountedAt] = useState(() => Date.now());
  // La lectura del servidor solo vale para SU clave; otra clave consulta como hoy.
  const initialMatches = !!initialData && !!initialFilters && JSON.stringify(accessoriesFiltersKey(initialFilters)) === filtersKey;
  const query = useQuery({
    queryKey: ['accessories', JSON.parse(filtersKey)],
    queryFn: () => getAccessories({ category: filters.category, q: filters.q, page, pageSize: PAGE_SIZE }),
    initialData: initialMatches ? initialData! : undefined,
    initialDataUpdatedAt: initialMatches ? updatedAtOf(initialAgeMs, mountedAt) : undefined,
    // Techo de frescura ≤ 60 s (ARCHITECTURE §4.DYN (f) 3); el servidor cachea 30 s.
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const resultsRef = useRef<HTMLDivElement>(null);
  function goToPage(p: number) {
    update({ ...filters, page: p <= 1 ? undefined : p }, 'push');
    resultsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  const [addedSignal, setAddedSignal] = useState(0);
  const dismissToast = useCallback(() => setAddedSignal(0), []);
  const { addAccessory } = cart;
  const items = query.data?.items;
  const onAdd = useCallback(
    (id: string) => {
      const added = addAccessory(id, 1);
      setAddedSignal(Date.now());
      // §MKT.H `add_to_cart` (con el modo `off`, no hace nada).
      const item = items?.find((i) => i.id === id);
      if (item) trackAddAccessory(item, added);
    },
    [addAccessory, items],
  );

  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / (query.data?.pageSize ?? PAGE_SIZE)));
  const categoryLinks = useMemo(
    () => [{ key: 'all' as const, value: undefined }, ...ACCESSORY_CATEGORIES.map((c) => ({ key: c, value: c }))],
    [],
  );

  return (
    <div>
      <div className="gutter flex flex-col gap-3 pb-6 pt-9 lg:pt-10">
        <p className="eyebrow">{t('eyebrow')}</p>
        <h1 className="font-serif text-[30px] leading-[1.1] text-text lg:text-[40px]">{t('title')}</h1>
        <p className="max-w-xl text-sm leading-relaxed text-muted">{t('subtitle')}</p>
        {isAuthenticated && <SignedInAccessoryNotice className="max-w-xl" />}
      </div>

      <StoreTabs />

      <nav aria-label={t('categoriesLabel')} className="gutter flex gap-5 overflow-x-auto border-b border-border pt-5 sm:gap-6">
        {categoryLinks.map((c) => {
          const active = c.value === category;
          return (
            <Link
              key={c.key}
              href={accessoriesHref({ category: c.value, q: filters.q }, base)}
              aria-current={active ? 'true' : undefined}
              onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                // Pestaña nueva / ventana nueva: que el navegador siga el enlace.
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                update({ category: c.value, q: filters.q }, 'push');
              }}
              className={cn(
                'whitespace-nowrap border-b-2 pb-3 text-sm transition-colors',
                active ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text',
              )}
            >
              {c.value ? t(`category.${c.value}`) : t('all')}
            </Link>
          );
        })}
      </nav>

      <div className="gutter py-5">
        <div className="flex max-w-md items-center gap-2 border-b border-border-strong pb-2 focus-within:border-text focus-within:shadow-focus">
          <Search size={16} aria-hidden className="text-muted" />
          <label htmlFor="accessories-search" className="sr-only">
            {t('searchLabel')}
          </label>
          <input
            id="accessories-search"
            type="search"
            value={qInput}
            maxLength={ACCESSORY_Q_MAX}
            placeholder={t('searchPlaceholder')}
            onChange={(e) => setQInput(e.target.value)}
            className="min-h-[44px] flex-1 bg-transparent text-[15px] text-text outline-none placeholder:text-muted"
          />
          {qInput && (
            <button type="button" aria-label={t('clearSearch')} onClick={() => setQInput('')} className="p-2 text-muted hover:text-text">
              <X size={16} aria-hidden />
            </button>
          )}
        </div>
      </div>

      <div className="gutter scroll-mt-[var(--app-header-h,0px)] pb-14" ref={resultsRef}>
        {query.isLoading ? (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-busy="true">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex flex-col gap-3">
                <Skeleton className="aspect-square w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            ))}
          </div>
        ) : query.isError ? (
          <Banner
            variant="danger"
            role="alert"
            action={
              <Button variant="secondary" size="sm" onClick={() => query.refetch()}>
                {t('retry')}
              </Button>
            }
          >
            {t('loadError')}
          </Banner>
        ) : total === 0 ? (
          <EmptyAccessories category={category} q={filters.q ?? ''} onClearSearch={() => setQInput('')} />
        ) : (
          <>
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-[34px] xl:grid-cols-5">
              {query.data!.items.map((item, i) => (
                <AccessoryTile key={item.id} item={item} canAdd onAdd={onAdd} eagerImage={i === 0} />
              ))}
            </div>
            <div className="mt-10">
              <Paginator
                page={page}
                totalPages={totalPages}
                onPage={goToPage}
                hrefFor={(p) => accessoriesHref({ ...filters, page: p }, base)}
              />
            </div>
          </>
        )}
      </div>

      <CartAddedToast signal={addedSignal} onDismiss={dismissToast} />
    </div>
  );
}

function EmptyAccessories({
  category,
  q,
  onClearSearch,
}: {
  category?: AccessoryCategory;
  q: string;
  onClearSearch: () => void;
}) {
  const t = useTranslations('accessories');
  return (
    <div className="flex flex-col items-center gap-4 border-y border-border px-6 py-20 text-center">
      {q ? (
        <>
          <h3 className="font-serif text-2xl text-text">{t('emptySearch', { q })}</h3>
          <Button variant="ghost" onClick={onClearSearch}>
            {t('clearSearch')}
          </Button>
        </>
      ) : category ? (
        <>
          <h3 className="font-serif text-2xl text-text">{t('emptyCategory', { category: t(`category.${category}`) })}</h3>
          <Link href="/accesorios" className="text-sm text-accent underline underline-offset-4 hover:text-text">
            {t('seeAll')}
          </Link>
        </>
      ) : (
        <>
          <h3 className="font-serif text-2xl text-text">{t('emptyTitle')}</h3>
          <p className="max-w-md text-sm leading-relaxed text-muted">{t('emptyBody')}</p>
          <Link href="/catalog" className="text-sm text-accent underline underline-offset-4 hover:text-text">
            {t('emptyCta')}
          </Link>
        </>
      )}
    </div>
  );
}
