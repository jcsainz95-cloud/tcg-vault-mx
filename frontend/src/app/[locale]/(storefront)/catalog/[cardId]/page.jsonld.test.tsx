import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import es from '../../../../../../messages/es.json';
import en from '../../../../../../messages/en.json';
import { mockGroupedDetail } from '@/lib/mock/fixtures';

/*
 * HECHOS 2026-12-02 (Search Console: «Se debe especificar "price" … en "offers"»): ficha de carta AGOTADA ⇒ `Product`
 * SIN `offers`; en stock ⇒ `offers.price`; nunca un `Offer` sin `price` (variantes incluidas).
 */
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace?: string }) =>
    createTranslator({ locale, messages: locale === 'en' ? en : es, namespace } as never),
}));
vi.mock('@/components/i18n/RouteMessages', () => ({
  RouteMessages: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('./CardDetailView', () => ({ CardDetailView: () => null }));
const ssr = vi.hoisted(() => ({ detail: null as unknown }));
vi.mock('@/lib/catalog-ssr', () => ({
  DETAIL_NOT_FOUND: 'not_found',
  loadCardDetailForSSR: async () => ssr.detail,
  loadShippingRuleForSSR: async () => ({ cardsOnlyFeeCents: 10000, sealedFeeCents: 20000, freeFromCents: 400000, currency: 'MXN' }),
}));

import CardPage from './page';

afterEach(cleanup);

function graph(container: HTMLElement): Record<string, unknown>[] {
  const s = container.querySelector('script[type="application/ld+json"]')!;
  return (JSON.parse(s.innerHTML) as { '@graph': Record<string, unknown>[] })['@graph'];
}
const params = (cardId: string) => Promise.resolve({ locale: 'es' as const, cardId });
const none = Promise.resolve({});

describe('JSON-LD de la ficha de carta', () => {
  it('agotada (sin listings, una sola versión) ⇒ Product sin `offers`', async () => {
    const d = mockGroupedDetail('c-ids-dedenne-084');
    ssr.detail = { ...d, listings: [], versions: undefined };
    const { container } = render(await CardPage({ params: params(d.card.id), searchParams: none }));
    const p = graph(container).find((n) => n['@type'] === 'Product')!;
    expect(p).not.toHaveProperty('offers');
    expect(p.name).toBeTruthy();
    expect(container.querySelector('script[type="application/ld+json"]')!.innerHTML).not.toMatch(/"@type"\s*:\s*"Offer"/);
  });

  it('en stock ⇒ `offers.price` presente', async () => {
    const d = mockGroupedDetail('c-ids-dedenne-084');
    ssr.detail = { ...d, versions: undefined };
    const { container } = render(await CardPage({ params: params(d.card.id), searchParams: none }));
    const p = graph(container).find((n) => n['@type'] === 'Product')!;
    expect((p.offers as Record<string, unknown>).price).toMatch(/^\d+\.\d{2}$/);
  });

  it('con versiones: todo `Offer` lleva `price`', async () => {
    const d = mockGroupedDetail('c-ids-pikachu-057');
    ssr.detail = d;
    const { container } = render(await CardPage({ params: params(d.card.id), searchParams: none }));
    const g = graph(container).find((n) => n['@type'] === 'ProductGroup')!;
    for (const v of g.hasVariant as Record<string, unknown>[]) {
      expect((v.offers as Record<string, unknown>).price).toBeTruthy();
    }
  });
});
