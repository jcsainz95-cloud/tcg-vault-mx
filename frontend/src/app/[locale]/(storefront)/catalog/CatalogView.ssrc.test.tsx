import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToString } from 'react-dom/server';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import es from '../../../../../messages/es.json';
import * as api from '@/lib/api';
import type { CardDTO, GroupedListingListResponse, GroupedListingSummaryDTO } from '@/types/contract';
import { QUERY_DEFAULTS } from '@/components/Providers';
import { CatalogView, type CatalogInitialPage } from './CatalogView';
import { IDS_EN_SUMMARY } from '@/test/ids-defaults';

/**
 * §SSR-CATALOGO (SSRC-1/4/7) — el HTML del servidor de /catalog con precio y stock EXACTOS del servidor, sin «Sin productos»
 * con el backend caído y sin tejas dentro de un `<div hidden>`. Mutantes: precio multiplicado, stock inventado, orden de las
 * tejas alterado, `initialData` sin pasar.
 */

vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/catalog',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={typeof href === 'string' ? `/es${href}` : '#'} {...props}>
      {children}
    </a>
  ),
}));
const { urlParams } = vi.hoisted(() => ({ urlParams: { current: new URLSearchParams() } }));
vi.mock('next/navigation', () => ({ useSearchParams: () => urlParams.current }));
// `responseAgeMs` vive en `lib/catalog-ssr.ts`, que usa `cache()` de React (solo en el build de servidor): identidad.
vi.mock('react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react')>()),
  cache: <F,>(fn: F) => fn,
}));

function card(id: string): CardDTO {
  return {
    id,
    externalId: `x-${id}`,
    name: `Carta ${id}`,
    number: '1',
    rarity: 'Rare',
    supertype: 'Pokémon',
    subtypes: [],
    setId: 's1',
    setName: 'Set',
    setPtcgoCode: null,
    imageSmallUrl: `https://img.example/${id}-s.png`,
    imageLargeUrl: `https://img.example/${id}-l.png`,
    availableFinishes: ['normal'],
  };
}
function grp(id: string): GroupedListingSummaryDTO {
  return {
    ...IDS_EN_SUMMARY,
    representativeInventoryItemId: `inv-${id}`,
    productType: 'raw',
    rawCondition: 'NM',
    finish: 'normal',
    gradeKey: 'raw:NM',
    stockCount: 1,
    displayPriceCents: 10_000,
    ivaIncluded: true,
    ivaRatePct: 16,
    currency: 'MXN',
    card: card(id),
  };
}
const PAGE1: GroupedListingListResponse = {
  data: ['0b1c2d3e-0000-4000-8000-000000000001', '0b1c2d3e-0000-4000-8000-000000000002'].map(grp),
  page: 1,
  pageSize: 20,
  total: 45,
};
const never = <T,>() => new Promise<T>(() => {});

// Mismas opciones por defecto que la app (`components/Providers.tsx`: `staleTime` 30 s): de ellas depende no repetir.
function wrap(
  node: React.ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { ...QUERY_DEFAULTS, retry: false } } }),
) {
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="es" messages={es}>
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.restoreAllMocks();
  urlParams.current = new URLSearchParams();
  vi.spyOn(api, 'getCatalogFacets').mockImplementation(never);
  window.history.replaceState(null, '', '/es/catalog');
});


const priced = (id: string, cents: number, stock: number): GroupedListingSummaryDTO => ({ ...grp(id), displayPriceCents: cents, stockCount: stock });
const ID = (n: number) => `0b1c2d3e-0000-4000-8000-00000000000${n}`;
const PAGE: GroupedListingListResponse = {
  data: [priced(ID(1), 12_345, 3), priced(ID(2), 900, 1), priced(ID(3), 250_000, 12)],
  page: 1,
  pageSize: 20,
  total: 3,
};
const html = (initialPage?: CatalogInitialPage) =>
  renderToString(wrap(<CatalogView initialPage={initialPage} />));

describe('§SSR-CATALOGO · HTML del servidor de /catalog (SSRC-1)', () => {
  beforeEach(() => {
    vi.spyOn(api, 'getCatalog').mockImplementation(never);
  });
  it('cada teja trae nombre, precio EXACTO de displayPriceCents y enlace a su ficha, en el orden del servidor', () => {
    const out = html({ filters: {}, data: PAGE, ageMs: 0 });
    expect(out).toContain('$123.45');
    expect(out).toContain('$9.00');
    expect(out).toContain('$2,500.00');
    expect(out).not.toMatch(/\$(1,?234\.5|1\.23|143\.20|107\.)/);
    const hrefs = [...out.matchAll(/href="\/es\/catalog\/([^"?]+)"/g)].map((m) => m[1]);
    expect(hrefs.filter((h, i) => hrefs.indexOf(h) === i)).toEqual([ID(1), ID(2), ID(3)]);
    expect(out).toContain('Carta ' + ID(1));
    expect(out).toContain('<img');
  });
  it('el distintivo de stock sale del conteo real: «Queda 1» con 1, «N en stock» con N', () => {
    const out = html({ filters: {}, data: PAGE, ageMs: 0 });
    expect(out).toContain('Queda 1');
    expect(out).toContain('3 en stock');
    expect(out).toContain('12 en stock');
    expect(out.match(/Queda 1/g)).toHaveLength(1);
  });
  it('SSRC-1 · ninguna teja del HTML vive dentro de un <div hidden> ni <template>', () => {
    const out = html({ filters: {}, data: PAGE, ageMs: 0 });
    expect(out).not.toMatch(/<div hidden[\s=>]/);
    expect(out).not.toContain('<template');
    expect(out).not.toContain('id="S:');
  });
  it('SSRC-7 · sin datos del servidor (backend caído) el HTML NO dice «Ninguna carta coincide» ni pinta tejas falsas', () => {
    const out = html(undefined);
    expect(out).not.toContain(es.catalog.emptyTitle);
    expect(out).not.toMatch(/href="\/es\/catalog\/0b1c/);
  });
  it('vacío legítimo (respuesta real con 0) ⇒ «Ninguna carta coincide» en el HTML', () => {
    const out = html({ filters: {}, data: { data: [], page: 1, pageSize: 20, total: 0 }, ageMs: 0 });
    expect(out).toContain(es.catalog.emptyTitle);
  });
});
