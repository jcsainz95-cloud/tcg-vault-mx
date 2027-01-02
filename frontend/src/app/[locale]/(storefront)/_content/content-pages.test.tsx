import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';

/*
 * §E4/§E6 — las páginas de contenido renderizadas COMO LAS SIRVE NEXT (el componente de servidor
 * entero, con sus traducciones reales), y el candado del brief: el texto del JSON-LD es IDÉNTICO al
 * visible, y «Última revisión: <fecha>» se ve.
 */
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace?: string }) =>
    createTranslator({ locale, messages: locale === 'en' ? en : es, namespace } as never),
}));
// §DYN.6.7 (c1): el reparto de textos por ruta lo vigilan `layout.messages.test.tsx` y `RouteMessages.render.test.tsx`;
// aquí se mide el HTML del servidor (sin provider de cliente), así que `RouteMessages` pasa a sus hijos tal cual.
vi.mock('@/components/i18n/RouteMessages', () => ({
  RouteMessages: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-client-link="" {...props}>
      {children}
    </a>
  ),
}));
// GF-T2: cualquier `Link` de cliente queda marcado, venga de next-intl o de Next.
vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} data-client-link="" {...props}>
      {children}
    </a>
  ),
}));

import { PUBLIC_FAQS } from '@/content/seo/faq.es';
import { config } from '@/lib/config';
import PreguntasPage from '../preguntas/page';
import ComoFuncionaPage from '../como-funciona/page';
import GuiasPage from '../guias/page';
import GuiaPage, { generateStaticParams } from '../guias/[slug]/page';

type Graph = { '@graph': Record<string, unknown>[] };

/*
 * FE-MKT-T1: el día «ya vencida» se DERIVA de los datos vivos (mediodía CDMX del día siguiente al `validThrough`), no
 * se escribe a mano: renovar las FAQ cada mes mueve la fecha y estas pruebas siguen midiendo lo mismo sin reescribirse.
 */
function dayAfter(ymd: string): Date {
  const d = new Date(`${ymd}T18:00:00Z`); // 12:00 en CDMX
  d.setUTCDate(d.getUTCDate() + 1);
  return d;
}
const ALL_FAQS_GONE = dayAfter(PUBLIC_FAQS.map((f) => f.validThrough).sort().at(-1)!);
const P7_GONE = dayAfter(PUBLIC_FAQS.find((f) => f.id === 'P7')!.validThrough);

function jsonLdOf(container: HTMLElement): Graph {
  const scripts = container.querySelectorAll('script[type="application/ld+json"]');
  expect(scripts).toHaveLength(1);
  return JSON.parse(scripts[0].innerHTML) as Graph;
}

function node(graph: Graph, type: string): Record<string, unknown> | undefined {
  return graph['@graph'].find((n) => n['@type'] === type);
}

function params(locale: string): Promise<{ locale: string }>;
function params<E extends Record<string, string>>(
  locale: string,
  extra: E,
): Promise<{ locale: string } & E>;
function params(locale: string, extra: Record<string, string> = {}) {
  return Promise.resolve({ locale, ...extra });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-18T18:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe('/preguntas (§E4)', () => {
  it.each(['es', 'en'])('%s: FAQPage idéntico al texto visible, pregunta por pregunta', async (locale) => {
    const { container } = render(await PreguntasPage({ params: params(locale) }));
    const visibleQ = [...container.querySelectorAll('[data-faq-question]')].map((e) => e.textContent);
    const visibleA = [...container.querySelectorAll('[data-faq-answer]')].map((e) => e.textContent);
    const faq = node(jsonLdOf(container), 'FAQPage') as {
      mainEntity: { name: string; acceptedAnswer: { text: string } }[];
    };
    expect(visibleQ).toHaveLength(23);
    expect(faq.mainEntity.map((q) => q.name)).toEqual(visibleQ);
    expect(faq.mainEntity.map((q) => q.acceptedAnswer.text)).toEqual(visibleA);
  });

  it('«Última revisión: <fecha>» visible + BreadcrumbList con URL absolutas', async () => {
    const { container, getByText } = render(await PreguntasPage({ params: params('es') }));
    expect(getByText('Última revisión: 2026-10-23 · manual v9')).toBeVisible();
    const bc = node(jsonLdOf(container), 'BreadcrumbList') as {
      itemListElement: { item: string }[];
    };
    expect(bc.itemListElement.map((i) => i.item)).toEqual([
      'https://tcghunt.mx/es',
      'https://tcghunt.mx/es/preguntas',
    ]);
  });

  it('en: aviso en inglés de que el contenido está en español', async () => {
    const { getByText } = render(await PreguntasPage({ params: params('en') }));
    expect(getByText('This content is available in Spanish only.')).toHaveAttribute('lang', 'en');
    expect(getByText('Last reviewed: 2026-10-23 · manual v9')).toBeVisible();
  });

  it('con todas las FAQ vencidas: estado vacío y SIN FAQPage', async () => {
    vi.setSystemTime(ALL_FAQS_GONE);
    const { container, getByRole } = render(await PreguntasPage({ params: params('es') }));
    expect(getByRole('status')).toHaveTextContent('Estamos revisando estas respuestas.');
    expect(node(jsonLdOf(container), 'FAQPage')).toBeUndefined();
  });
});

describe('/como-funciona (§E4)', () => {
  it('pinta las respuestas compuestas, «Última revisión» y WebPage sin FAQPage duplicado', async () => {
    const { container, getByText } = render(await ComoFuncionaPage({ params: params('es') }));
    expect(getByText('Última revisión: 2026-10-23 · manual v9')).toBeVisible();
    const text = container.textContent ?? '';
    expect(text).toContain('Cotizar es gratis, sin cuenta y sin compromiso.');
    expect(text).toContain('Su costo es una tarifa fija que se descuenta de lo que te pagamos');
    const graph = jsonLdOf(container);
    expect(node(graph, 'WebPage')).toMatchObject({ url: 'https://tcghunt.mx/es/como-funciona' });
    expect(node(graph, 'FAQPage')).toBeUndefined();
  });

  it.each([
    ['es', 'Todo lo que puedes hacer en TCG HUNT', 'En esta guía', 'Busca tu carta'],
    ['en', 'Everything you can do at TCG HUNT', 'In this guide', 'Find your card'],
  ])('%s: la guía va arriba, en su idioma, con índice de anclas que existen', async (locale, title, index, first) => {
    const { container, getByRole } = render(await ComoFuncionaPage({ params: params(locale) }));
    expect(getByRole('heading', { level: 2, name: title })).toBeVisible();
    expect(getByRole('heading', { level: 4, name: first })).toBeVisible();
    const anchors = [...getByRole('navigation', { name: index }).querySelectorAll('a')].map((a) => a.getAttribute('href')!);
    expect(anchors).toHaveLength(5);
    for (const a of anchors) expect(container.querySelector(a)).not.toBeNull();
    // La guía va antes de la primera pregunta, y `lang="es"` queda SOLO en las preguntas.
    const feature = container.querySelector('[data-guide-feature]')!;
    const question = container.querySelector('[data-faq-question]')!;
    expect(feature.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(feature.closest('[lang]')).toBeNull();
    expect(question.closest('[lang]')).toHaveAttribute('lang', 'es');
    expect(container.textContent).toContain(locale === 'en' ? 'Last reviewed: 2026-10-23' : 'Última revisión: 2026-10-23');
    expect(container.textContent?.includes('This content is available in Spanish only.')).toBe(locale === 'en');
    // Enlaces con el idioma de la página; `/card-show`, sin prefijo.
    const hrefs = [...container.querySelectorAll('[data-guide-feature] a')].map((e) => e.getAttribute('href')!);
    expect(hrefs).toHaveLength(26);
    for (const h of hrefs) expect(h === '/card-show' || h === `/${locale}` || h.startsWith(`/${locale}/`), h).toBe(true);
    expect(hrefs).toContain('/card-show');
    // GF-T2: la guía son `<a>` normales: 0 JavaScript de cliente y nada que precargar.
    expect(container.querySelector('[data-guide-feature] [data-client-link]')).toBeNull();
  });

  it.each(['es', 'en'])('%s: con todas las FAQ vencidas la guía sigue y el bloque de preguntas no se pinta', async (locale) => {
    vi.setSystemTime(ALL_FAQS_GONE);
    const { container, queryByRole } = render(await ComoFuncionaPage({ params: params(locale) }));
    expect(container.querySelectorAll('[data-guide-feature]').length).toBeGreaterThan(20);
    expect(container.querySelector('[data-faq-question]')).toBeNull();
    expect(container.querySelector('[data-content-date]')).toBeNull();
    expect(queryByRole('status')).toBeNull();
    expect(container.textContent).not.toContain('Spanish only');
    expect(node(jsonLdOf(container), 'WebPage')).toMatchObject({ dateModified: '2027-01-01' });
  });
});

describe('/como-funciona · crédito en tienda (§CREDITO-TIENDA)', () => {
  // Camino real de la señal: sin modo mock, con `fetch` doblado.
  const wasMocks = config.useMocks;
  beforeEach(() => {
    (config as { useMocks: boolean }).useMocks = false;
  });
  afterEach(() => {
    (config as { useMocks: boolean }).useMocks = wasMocks;
    vi.unstubAllGlobals();
  });
  const policy = (storeCredit: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify({ storeCredit }), { status }));
  const feature = (c: HTMLElement, id: string) => c.querySelector(`[data-guide-feature="${id}"]`);

  it.each([
    ['es', 'Cobra en crédito en tienda', 'Usa tu crédito al pagar', 'En crédito recibes hasta 17 % más', 'Si eliges transferencia'],
    ['en', 'Get paid in store credit', 'Pay with your store credit', 'In store credit you get up to 17% more', 'If you choose bank transfer'],
  ])('%s encendido: salen vender y comprar con el porcentaje vivo', async (locale, sell, buy, pct, spei) => {
    const fetchSpy = policy({ bonusPct: 17 });
    vi.stubGlobal('fetch', fetchSpy);
    const { container } = render(await ComoFuncionaPage({ params: params(locale) }));
    expect(feature(container, 'cobra-credito')!.querySelector('h4')).toHaveTextContent(sell);
    expect(feature(container, 'cobra-credito')!.textContent).toContain(pct);
    expect(feature(container, 'usa-credito')!.querySelector('h4')).toHaveTextContent(buy);
    expect(feature(container, 'spei')!.textContent).toContain(spei);
    expect(fetchSpy).toHaveBeenCalledWith(expect.stringMatching(/\/buylist\/quote-policy$/), { next: { revalidate: 300 } });
  });

  it.each(['es', 'en'])('%s con 0 %%: sale el crédito, sin porcentaje', async (locale) => {
    vi.stubGlobal('fetch', policy({ bonusPct: 0 }));
    const { container } = render(await ComoFuncionaPage({ params: params(locale) }));
    for (const id of ['cobra-credito', 'usa-credito']) expect(feature(container, id)!.textContent).not.toContain('%');
  });

  it.each([
    ['apagado', () => policy(null)],
    ['API con error 500', () => policy({ bonusPct: 17 }, 500)],
    ['API caído', () => vi.fn(async () => Promise.reject(new TypeError('fetch failed')))],
    ['API lento', () => vi.fn(() => new Promise<Response>(() => {}))],
  ])('%s: ni rastro del crédito y la guía sigue completa', async (_caso, double) => {
    vi.stubGlobal('fetch', double());
    for (const locale of ['es', 'en']) {
      const { container, unmount } = render(await ComoFuncionaPage({ params: params(locale) }));
      expect(container.querySelectorAll('[data-guide-feature]')).toHaveLength(26);
      expect(container.innerHTML).not.toMatch(/cr[eé]dito en tienda|store credit|usar mi crédito|usa-credito|cobra-credito/i);
      expect(feature(container, 'spei')!.textContent).not.toMatch(/Si eliges|If you choose/);
      unmount();
    }
  });
});

describe('/guias (§E6)', () => {
  it('el índice enlaza las 4 guías', async () => {
    const { container } = render(await GuiasPage({ params: params('es') }));
    const hrefs = [...container.querySelectorAll('h2 a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual([
      '/guias/que-es-nm',
      '/guias/carta-pirata-5-senales',
      '/guias/como-guardar-tus-cartas',
      '/guias/que-es-una-sir',
    ]);
  });

  it.each(generateStaticParams().map((p) => p.slug))(
    '%s: Article.headline = <h1>, fecha visible, cierre a catálogo o cotizador',
    async (slug) => {
      const { container, getByRole } = render(await GuiaPage({ params: params('es', { slug }) }));
      const h1 = getByRole('heading', { level: 1 }).textContent;
      const graph = jsonLdOf(container);
      const article = node(graph, 'Article') as { headline: string; datePublished: string };
      expect(article.headline).toBe(h1);
      expect(container.querySelector('[data-content-date]')).toHaveTextContent(
        `Publicada: ${article.datePublished}`,
      );
      const hrefs = [...container.querySelectorAll('a')].map((a) => a.getAttribute('href'));
      expect(hrefs.some((h) => h === '/catalog' || h === '/buylist')).toBe(true);
      const bc = node(graph, 'BreadcrumbList') as { itemListElement: unknown[] };
      expect(bc.itemListElement).toHaveLength(3);
    },
  );

  it('R1: con P7 vencida, `que-es-nm` da 404 y sale del índice (se retira entera, no a medias)', async () => {
    vi.setSystemTime(P7_GONE);
    await expect(GuiaPage({ params: params('es', { slug: 'que-es-nm' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    const { container } = render(await GuiasPage({ params: params('es') }));
    const hrefs = [...container.querySelectorAll('h2 a')].map((a) => a.getAttribute('href'));
    expect(hrefs).not.toContain('/guias/que-es-nm');
    expect(hrefs).toHaveLength(3);
  });

  it('un slug que no es de las 4 ⇒ 404', async () => {
    await expect(GuiaPage({ params: params('es', { slug: 'inventada' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
  });
});
