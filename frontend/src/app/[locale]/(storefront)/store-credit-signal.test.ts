import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import es from '../../../../messages/es.json';
import { config } from '@/lib/config';
import { fetchStoreCreditBonusForServer } from '@/lib/api/store-credit-server';
import { HomeView } from './HomeView';
import HomePage from './page';
import { generateMetadata as buylistMetadata } from './buylist/page';

/*
 * §CREDITO-TIENDA · la señal de servidor por su camino real (`fetch` doblado, sin modo mock): qué porcentaje se acepta
 * (GC-S1) y que con 0 % la portada y `/buylist` siguen viendo el crédito encendido (GC-T1).
 */
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/home-ssr', () => ({ loadHomeForSSR: async () => ({ featured: null, gems: null }) }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: string }) => {
    const node = namespace.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], es) as Record<string, string>;
    return (k: string) => node[k];
  },
}));

const wasMocks = config.useMocks;
const serve = (storeCredit: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ storeCredit }))));
beforeEach(() => {
  (config as { useMocks: boolean }).useMocks = false;
});
afterEach(() => {
  (config as { useMocks: boolean }).useMocks = wasMocks;
  vi.unstubAllGlobals();
});

/** Las props que la portada le pasa a `HomeView`, buscadas en el árbol que devuelve el componente de servidor. */
function homeViewProps(node: unknown): { creditCopy?: { sellBody: string } } | undefined {
  if (Array.isArray(node)) return node.map(homeViewProps).find(Boolean);
  const el = node as ReactElement<{ children?: unknown; creditCopy?: { sellBody: string } }> | null;
  if (!el || typeof el !== 'object' || !el.props) return undefined;
  return el.type === HomeView ? el.props : homeViewProps(el.props.children);
}

describe('GC-S1 · solo un entero de 0 a 50 enciende el crédito', () => {
  it.each([0, 1, 10, 50])('%s ⇒ ese porcentaje', async (bonusPct) => {
    serve({ bonusPct });
    await expect(fetchStoreCreditBonusForServer()).resolves.toBe(bonusPct);
  });

  it.each([-1, 51, 10.5, 1e9, '10', null, undefined])('%s ⇒ apagado', async (bonusPct) => {
    serve({ bonusPct });
    await expect(fetchStoreCreditBonusForServer()).resolves.toBeNull();
  });
});

describe('GC-T1 · con 0 % el crédito sigue encendido', () => {
  const params = Promise.resolve({ locale: 'es' as const });

  it('la portada manda sus textos con crédito', async () => {
    serve({ bonusPct: 0 });
    expect(homeViewProps(await HomePage({ params }))?.creditCopy?.sellBody).toBe(es.storeCredit.sell.homeSellBody);
    serve(null);
    const off = homeViewProps(await HomePage({ params }));
    expect(off).toBeDefined();
    expect(off!.creditCopy).toBeUndefined();
  });

  it('`/buylist` usa la descripción con crédito', async () => {
    serve({ bonusPct: 0 });
    expect((await buylistMetadata({ params })).description).toBe(es.storeCredit.sell.metaDescription);
    serve(null);
    expect((await buylistMetadata({ params })).description).toBe(es.seo.pages.buylist.description);
  });
});
