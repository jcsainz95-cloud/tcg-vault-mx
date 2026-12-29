import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { NONCE_HEADER } from '@/security/csp';
import { JsonLd } from '@/components/seo/JsonLd';
import { CARD_SHOW } from '@/content/card-show';
import { cardShowShare } from '@/content/card-show-page';
import { CS_EMPTY_PAGE, fetchCardShowPage, parseCardShowPage, type CsPublicPage } from '@/lib/api/card-show-page';
import { config } from '@/lib/config';
import { PublicPage } from './_page/PublicPage';
import { cardShowEventJsonLd } from './_page/event-jsonld';
import { rangeLabel } from './_page/format';

/**
 * `/card-show` sale de `GET /card-show/page` (CRITERIOS §B): 4 etapas (antes, en venta, en vivo, después). Server Component: todo
 * el contenido va en el HTML inicial; el formulario «Avísame del próximo» es la única isla de cliente (más la cuenta regresiva).
 * Sin evento vigente la página sigue indexable y SIN JSON-LD de evento. Un evento sin anunciar nunca llega aquí: el servidor no
 * lo manda (CSE-2.14).
 *
 * `fetch` con `no-store`: la ruta ya se pinta por petición (nonce de la CSP) y cada visita pide `/card-show/page`; la única caché
 * es la de 60 s del servidor, que se limpia al guardar en el panel (CSB-30).
 */
export async function generateMetadata(): Promise<Metadata> {
  const page: CsPublicPage = (await fetchCardShowPage()) ?? CS_EMPTY_PAGE;
  const e = page.event;
  if (!e || (page.stage !== 'on_sale' && page.stage !== 'live')) {
    return {
      title: 'Card Show — TCG HUNT',
      description: 'El Card Show de TCG HUNT: torneos, compra-venta de cartas y comunidad. Deja tu correo y te avisamos del próximo.',
    };
  }
  const when = rangeLabel(e.days);
  const description = [when, e.venue.name].filter(Boolean).join(' · ') || 'Card Show de TCG HUNT.';
  const title = `${e.name} — TCG HUNT`;
  const image = e.heroImageUrl ?? `${CARD_SHOW.homeUrl}/card-show/${cardShowShare('TCG HUNT').image}`;
  return {
    title,
    description,
    openGraph: { siteName: 'TCG HUNT', title, description, type: 'website', locale: 'es_MX', url: CARD_SHOW.canonicalUrl, images: [{ url: image, alt: e.name }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  };
}

/**
 * SOLO en modo MOCKS (`NEXT_PUBLIC_USE_MOCKS`, que se hornea en el build y nunca está en producción): la cookie
 * `cs-mock-page=boletos` pinta un escenario de prueba. Sin cookie, la página de mocks sigue neutra.
 */
async function mockScenario(): Promise<CsPublicPage | null> {
  if (!config.useMocks || (await cookies()).get('cs-mock-page')?.value !== 'boletos') return null;
  const { RAW_BOLETOS } = await import('@/lib/api/card-show-page.fixtures');
  return parseCardShowPage(RAW_BOLETOS);
}

export default async function CardShowPage() {
  // Leer la petición fuerza render por petición con el nonce de la CSP (igual que el layout).
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const page = (await mockScenario()) ?? (await fetchCardShowPage()) ?? CS_EMPTY_PAGE;
  const ld = cardShowEventJsonLd(page);
  return (
    <>
      {ld ? <JsonLd data={ld} nonce={nonce} /> : null}
      <PublicPage page={page} />
    </>
  );
}
