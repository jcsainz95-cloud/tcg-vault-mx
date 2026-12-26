'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { StoreTabs } from '@/components/domain/StoreTabs';
import { getSealedGroups, type SealedFilters, type SealedSort } from '@/lib/api';
import {
  SEALED_SUBTYPES,
  type SealedCondition,
  type SealedGroupListResponse,
  type SealedGroupSummaryDTO,
  type SealedSubtype,
} from '@/types/contract';
import type { AppLocale } from '@/i18n/routing';
import { formatMoneyCents } from '@/lib/format';
import { PUBLIC_CONTACT_EMAIL } from '@/lib/about';
import { IvaLabel } from '@/components/ui/IvaLabel';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/cn';
import { CardImage } from '@/components/ui/CardImage';
import { Select } from '@/components/ui/Select';
import { CardSkeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { QueryState } from '@/components/ui/QueryState';
import {
  SEALED_CONDITIONS,
  SEALED_SORTS,
  parseSealedSearchParams,
  sealedFiltersKey,
  sealedHref,
  serializeSealedFilters,
} from '@/lib/sealed-url';
import { StockBadge, stockVariantFromCount } from '../_shared/StockBadge';
import { Paginator } from '../_shared/Paginator';

/** pageSize del contrato (§2, default del backend); fallback del total de páginas. */
const DEFAULT_PAGE_SIZE = 20;

/** §SSR-SELLADO · edad del dato del servidor → `updatedAt` del navegador (desconocida/ilegible/negativa ⇒ 0 = vieja). */
function updatedAtOf(ageMs: number | null | undefined, now: number): number {
  if (ageMs == null || !Number.isFinite(ageMs) || ageMs < 0) return 0;
  return Math.max(0, now - ageMs);
}

/** Escribe los filtros en la barra de direcciones sin viaje al servidor (`history`, que Next 15 sincroniza). */
function writeFiltersToUrl(filters: SealedFilters, mode: 'push' | 'replace'): string | null {
  if (typeof window === 'undefined') return null;
  const current = new URLSearchParams(window.location.search);
  const next = serializeSealedFilters(filters, current).toString();
  if (next === current.toString()) return null;
  const url = `${window.location.pathname}${next ? `?${next}` : ''}`;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
  return next;
}

export interface SealedShopViewProps {
  /** §SSR-SELLADO: la lectura del servidor para `initialFilters`; ausente ⇒ carga en cliente (como antes). */
  initialData?: SealedGroupListResponse | null;
  /** Edad (ms) de `initialData` (cabecera `Date` del backend); `null`/ausente ⇒ vieja ⇒ relee al montar. */
  initialAgeMs?: number | null;
  /** Filtros con que el servidor pidió `initialData`. */
  initialFilters?: SealedFilters;
}

/**
 * ARCHITECTURE §13.8 (c) (v1.115): el buzón del call-out anti-buylist sale de la fuente única del correo público de marca
 * (`lib/about.ts`, `brandEmail('contacto')`); `messages/*.json` solo lleva el hueco `{email}`. El texto que lee el
 * usuario y el `mailto:` del botón usan la MISMA constante: no pueden divergir.
 */
const SEALED_BUYLIST_EMAIL = PUBLIC_CONTACT_EMAIL;

/**
 * Ventana de tienda del producto SELLADO (contrato §2-S · GET /catalog/sealed).
 * UNA sola banda filtrable por set/presentación/condición que muestra SOLO lo que hay en stock,
 * agrupando piezas idénticas (producto TCGCSV + condición) en una teja con su cantidad real.
 *
 * Makeover 1a «Conservadora»: la banda de sellado del sistema — fondo de pozo
 * (surface-2) y TEJAS HORIZONTALES (miniatura cuadrada + nombre en mincho +
 * precio tabular + «N en stock»/«Último» reales del endpoint), como la sección
 * «Producto sellado» del home 1a. SOLO VENTA: el call-out mailto lo deja explícito (§2-S).
 */
export function SealedShopView({ initialData, initialAgeMs, initialFilters }: SealedShopViewProps = {}) {
  const t = useTranslations('sealed');
  const tSub = useTranslations('status.sealedSubtype');
  const searchParams = useSearchParams();
  const spKey = searchParams?.toString() ?? '';

  /**
   * §SSR-SELLADO · la URL es la fuente de los filtros (`parseSealedSearchParams`, el mismo parser del servidor ⇒ el
   * primer render del cliente = el del servidor). D-EQ-3: `?sealedSubtype=` de la redirección de Compra sigue siendo
   * un filtro por derecho propio; `setId`/`condition`/`sort`/`page` también; `q` no (no hay caja de búsqueda).
   */
  const [filters, setFilters] = useState<SealedFilters>(
    () => initialFilters ?? parseSealedSearchParams(searchParams ?? new URLSearchParams()),
  );
  // Lo último que esta vista escribió en la URL: distingue su propia escritura de un atrás/adelante del navegador.
  const written = useRef(spKey);
  useEffect(() => {
    if (spKey === written.current) return;
    written.current = spKey;
    setFilters(parseSealedSearchParams(new URLSearchParams(spKey)));
  }, [spKey]);

  /** Llegó desviado desde Compra: se le dice, o el cambio de URL parece un fallo nuestro. */
  const cameFromCatalog = searchParams?.get('from') === 'compra';
  /** Parámetros ajenos a los filtros (`from=compra`) que los enlaces conservan. */
  const base = useMemo(() => new URLSearchParams(spKey), [spKey]);

  function update(next: SealedFilters, mode: 'push' | 'replace' = 'replace') {
    setFilters(next);
    const w = writeFiltersToUrl(next, mode);
    if (w !== null) written.current = w;
  }

  const filtersKey = JSON.stringify(sealedFiltersKey(filters));
  // El instante del montaje, fijo: react-query solo lee `initialDataUpdatedAt` al crear la entrada de la clave.
  const [mountedAt] = useState(() => Date.now());
  // La lectura del servidor solo vale para SU clave; otra clave consulta como hoy.
  const initialMatches = !!initialData && !!initialFilters && JSON.stringify(sealedFiltersKey(initialFilters)) === filtersKey;
  const query = useQuery({
    queryKey: ['sealed-groups', JSON.parse(filtersKey)],
    queryFn: () => getSealedGroups(filters),
    initialData: initialMatches ? initialData! : undefined,
    initialDataUpdatedAt: initialMatches ? updatedAtOf(initialAgeMs, mountedAt) : undefined,
    // Techo de frescura ≤ 60 s (ARCHITECTURE §4.DYN (f) 3); el servidor cachea 30 s.
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  });

  const total = query.data?.total ?? 0;
  // Paginación sobria (§20.12, D3): mismo Paginator compartido del catálogo.
  const page = filters.page ?? 1;
  const totalPages = Math.max(1, Math.ceil(total / (query.data?.pageSize ?? DEFAULT_PAGE_SIZE)));
  // Ancla del scroll al paginar: la barra de resultados, no el tope de la página.
  const resultsRef = useRef<HTMLDivElement>(null);

  function goToPage(p: number) {
    update({ ...filters, page: p <= 1 ? undefined : p }, 'push');
    // jsdom no implementa scrollIntoView; el guard evita romper los tests.
    resultsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  // Sets presentes en los grupos cargados (para poblar el filtro sin un endpoint extra). Con
  // paginación es una aproximación del universo; el filtro `setId` viaja igual al backend.
  const presentSets = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of query.data?.data ?? []) {
      if (!map.has(g.card.setId)) map.set(g.card.setId, g.card.setName);
    }
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [query.data]);

  return (
    <div>
      {/* Encabezado editorial: título en mincho + subtítulo; pestañas de la Tienda debajo. */}
      <div className="gutter flex flex-col gap-3 pb-6 pt-9 lg:pt-10">
        <h1 className="font-serif text-[30px] leading-[1.1] text-text lg:text-[40px]">{t('title')}</h1>
        <p className="max-w-xl text-[15px] leading-relaxed text-muted">{t('subtitle')}</p>
      </div>

      <StoreTabs />

      {/*
        D-EQ-3 · aviso de procedencia. `role="status"` + `aria-live="polite"`: la página cambió sola
        bajo los pies del usuario, y quien no ve la pantalla necesita que se le diga (§8.2). Es una
        nota de regla (`rule-note`, §7.5 variante sobria), NO un banner de alarma: no ha pasado nada
        malo — lo compró bien, solo estaba llamando a la puerta de al lado.
      */}
      {cameFromCatalog && (
        <div className="gutter">
          <p role="status" aria-live="polite" className="rule-note my-5 text-[13px] leading-relaxed text-muted">
            {t('fromCatalog.body')}
          </p>
        </div>
      )}

      {/* Call-out anti-buylist (§2-S): SOLO VENTA. Reventa por correo, nunca por la plataforma. */}
      <div className="gutter">
        <div className="rule-note my-5 flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-medium text-text">{t('buylistCallout.title')}</p>
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{t('buylistCallout.body', { email: SEALED_BUYLIST_EMAIL })}</p>
          </div>
          <a
            href={`mailto:${SEALED_BUYLIST_EMAIL}`}
            className="mt-2 inline-flex min-h-[44px] shrink-0 items-center self-start border border-text px-5 text-[11px] font-medium uppercase tracking-label text-text hover:bg-text hover:text-primary-fg sm:self-auto"
          >
            {t('buylistCallout.cta')}
          </a>
        </div>
      </div>

      {/* Filtros: set / presentación / condición / orden. */}
      <div className="gutter grid grid-cols-2 gap-4 border-t border-border py-6 sm:grid-cols-4">
        <Select
          label={t('filters.set')}
          value={filters.setId ?? ''}
          onChange={(e) => update({ ...filters, setId: e.target.value || undefined, page: undefined })}
          options={[
            { value: '', label: t('filters.allSets') },
            ...presentSets.map((s) => ({ value: s.id, label: s.name })),
          ]}
        />
        <Select
          label={t('filters.subtype')}
          value={filters.sealedSubtype ?? ''}
          onChange={(e) =>
            update({ ...filters, sealedSubtype: (e.target.value || undefined) as SealedSubtype | undefined, page: undefined })
          }
          options={[
            { value: '', label: t('filters.allSubtypes') },
            ...SEALED_SUBTYPES.map((s) => ({ value: s, label: tSub(s) })),
          ]}
        />
        <Select
          label={t('filters.condition')}
          value={filters.condition ?? ''}
          onChange={(e) =>
            update({ ...filters, condition: (e.target.value || undefined) as SealedCondition | undefined, page: undefined })
          }
          options={[
            { value: '', label: t('filters.allConditions') },
            ...SEALED_CONDITIONS.map((c) => ({ value: c, label: t(`condition.${c}`) })),
          ]}
        />
        <Select
          label={t('sort.label')}
          value={filters.sort ?? ''}
          placeholder="—"
          options={SEALED_SORTS.map((s) => ({ value: s, label: t(`sort.${s}`) }))}
          onChange={(e) => update({ ...filters, sort: (e.target.value || undefined) as SealedSort | undefined, page: undefined })}
        />
      </div>

      {/* §SSR-SELLADO: la presentación también como ENLACES rastreables (`?sealedSubtype=`); el clic filtra sin recargar. */}
      <nav aria-label={t('filters.subtypeNav')} className="gutter flex flex-wrap gap-x-5 gap-y-2 pb-5">
        {[undefined, ...SEALED_SUBTYPES].map((s) => {
          const active = filters.sealedSubtype === s;
          return (
            <Link
              key={s ?? 'all'}
              href={sealedHref({ ...filters, sealedSubtype: s, page: undefined }, base)}
              aria-current={active ? 'true' : undefined}
              onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                update({ ...filters, sealedSubtype: s, page: undefined });
              }}
              className={cn(
                'font-mono text-[11px] uppercase tracking-label underline-offset-4 hover:underline',
                active ? 'text-text underline' : 'text-muted',
              )}
            >
              {s ? tSub(s) : t('filters.allSubtypes')}
            </Link>
          );
        })}
      </nav>

      <div ref={resultsRef} className="gutter scroll-mt-[var(--app-header-h,0px)] flex items-center gap-3 border-b border-border py-4">
        {/* Sin dato (backend caído/cargando) no se afirma «Sin productos»: el conteo espera a la lectura (§SSR-SELLADO SSR-7). */}
        <p className="tabular font-mono text-[11px] text-muted">{query.data ? t('resultsCount', { count: total }) : '\u00a0'}</p>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
        loading={
          <div className="gutter grid grid-cols-2 gap-5 py-9 sm:grid-cols-3 lg:gap-[34px] xl:grid-cols-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardSkeleton key={i} />
            ))}
          </div>
        }
      >
        {(query.data?.data.length ?? 0) === 0 ? (
          <EmptyState title={t('emptyTitle')} body={t('emptyBody')} />
        ) : (
          /* Banda de sellado sobre pozo (home 1a): tejas horizontales en retícula. */
          <>
            <div className="border-b border-border bg-surface-2">
              <div className="gutter grid gap-x-8 gap-y-7 py-9 sm:grid-cols-2 xl:grid-cols-3">
                {query.data!.data.map((group, i) => (
                  <SealedGroupTile key={`${group.representativeItemId}-${group.sealedCondition}`} group={group} priority={i === 0} />
                ))}
              </div>
            </div>
            {/* Con una sola página el Paginator no se renderiza (§20.12). */}
            {totalPages > 1 && (
              <div className="py-10">
                <Paginator
                  page={page}
                  totalPages={totalPages}
                  onPage={goToPage}
                  hrefFor={(p) => sealedHref({ ...filters, page: p }, base)}
                />
              </div>
            )}
          </>
        )}
      </QueryState>
    </div>
  );
}

/**
 * Teja HORIZONTAL agregada del sellado (§7.1b + banda 1a): miniatura cuadrada
 * (object-contain, la caja no se recorta), nombre en mincho, renglón mono con
 * set · presentación (+ condición si trae detalle), precio «desde» tabular y el
 * distintivo real de stock. Toda la teja enlaza a la ficha por `representativeItemId`.
 */
function SealedGroupTile({ group, priority = false }: { group: SealedGroupSummaryDTO; priority?: boolean }) {
  const t = useTranslations('sealed');
  const tSub = useTranslations('status.sealedSubtype');
  const locale = useLocale() as AppLocale;
  const href = `/sellado/${group.representativeItemId}`;

  return (
    <Link href={href} className="flex items-start gap-4 border-t border-border-strong pt-4">
      {/* Miniatura cuadrada sobre papel: imagen de catálogo remota, sin recortes. */}
      <CardImage
        src={group.imageUrl ?? undefined}
        alt={group.productName}
        priority={priority}
        className="aspect-auto h-[88px] w-[88px] shrink-0 border border-border bg-surface p-1.5"
      />
      <div className="min-w-0">
        <p className="font-serif text-base leading-[1.3] text-text" lang="en">
          {group.productName}
        </p>
        <p className="mt-1.5 font-mono text-[10px] uppercase leading-snug tracking-[0.08em] text-muted">
          <span lang="en">{group.card.setName}</span>
          {group.sealedSubtype && <> · {tSub(group.sealedSubtype)}</>}
          {group.sealedCondition === 'minor_box_damage' && (
            <>
              {' · '}
              <span className="text-accent">{t('condition.minor_box_damage')}</span>
            </>
          )}
        </p>
        <p className="tabular mt-3 text-base font-medium leading-none text-text">
          {formatMoneyCents(group.fromPriceCents, locale)}
        </p>
        {/* ⛔ §M10-IVA.3 — `fromPriceCents` CONSERVA el nombre y CAMBIA el significado: bajo
            `IVA_INCLUSIVE` **ya lleva el IVA dentro**. Por eso el sufijo ya no es el literal
            `withoutIva`: lo dice `ivaIncluded`, que viaja por grupo. */}
        <p className="mt-1.5 font-mono text-[10px] leading-none text-muted">
          {t('fromPrice')} ·{' '}
          <IvaLabel
            ivaIncluded={group.ivaIncluded}
            ivaRatePct={group.ivaRatePct}
            className="text-[10px] leading-none"
          />
        </p>
        <StockBadge
          variant={stockVariantFromCount(group.availableCount)}
          count={group.availableCount}
          className="mt-2"
        />
      </div>
    </Link>
  );
}
