import type { Metadata } from 'next';
import '../fonts/google-subsets.css';
import localFont from 'next/font/local';
import { headers } from 'next/headers';
import { NONCE_HEADER } from '@/security/csp';
import { CARD_SHOW } from '@/content/card-show';
import { fetchCardShowPage } from '@/lib/api/card-show-page';
import { CardShowMeasurement } from '@/components/consent/CardShowMeasurement';
import { VisitOriginCapture } from '@/components/consent/VisitOriginCapture';
import '../globals.css';
import './card-show.css';

/**
 * Layout RAÍZ de `/card-show` (API_CONTRACT §CARDSHOW.2, ARCHITECTURE §4.CARDSHOW.a).
 *
 * La landing vive FUERA de `app/[locale]/`: es un árbol raíz propio con su `<html>`, para que la
 * ruta exista SIN prefijo de idioma y el middleware NO la redirija a `/es`. La CSP con nonce sí se
 * aplica (el middleware la pone en todas las rutas del matcher). Un solo idioma: `lang="es-MX"`.
 *
 * Las fuentes se redeclaran aquí (next/font/local exige argumentos literales): son los MISMOS
 * ficheros self-hospedados que usa `app/[locale]/layout.tsx`, sin petición a Google en runtime.
 */
const zenOldMincho = localFont({
  src: [
    { path: '../fonts/zen-old-mincho/zen-old-mincho-latin-400.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/zen-old-mincho/zen-old-mincho-latin-500.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/zen-old-mincho/zen-old-mincho-latin-600.woff2', weight: '600', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-serif',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
  adjustFontFallback: 'Times New Roman',
});
const sans = localFont({
  src: [
    { path: '../fonts/archivo/archivo-latin.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/archivo/archivo-latin.woff2', weight: '500', style: 'normal' },
    { path: '../fonts/archivo/archivo-latin.woff2', weight: '600', style: 'normal' },
    { path: '../fonts/archivo/archivo-latin.woff2', weight: '700', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-sans',
  declarations: [
    { prop: 'font-family', value: "'Archivo'" },
    { prop: 'font-stretch', value: '100%' },
  ],
  fallback: ["'Archivo Fallback'"],
  adjustFontFallback: false,
});
const mono = localFont({
  src: [
    { path: '../fonts/jetbrains-mono/jetbrains-mono-latin.woff2', weight: '400', style: 'normal' },
    { path: '../fonts/jetbrains-mono/jetbrains-mono-latin.woff2', weight: '500', style: 'normal' },
  ],
  display: 'swap',
  variable: '--font-mono',
  declarations: [{ prop: 'font-family', value: "'JetBrains Mono'" }],
  fallback: ["'JetBrains Mono Fallback'"],
  adjustFontFallback: false,
});
const brand = localFont({
  src: [{ path: '../fonts/montserrat/montserrat-700-latin.woff2', weight: '700', style: 'normal' }],
  display: 'swap',
  variable: '--font-brand',
  declarations: [{ prop: 'font-family', value: "'Montserrat'" }],
  fallback: ["'Montserrat Fallback'"],
  adjustFontFallback: false,
});

/** Sin evento vigente es lo que se comparte: sin fechas, sin sede y sin prometer el precio (§CARDSHOW-BOLETOS §8). */
const OG_DESCRIPTION = 'Card Show CDMX: compra-venta de cartas y comunidad.';
// Imagen de compartir: marca y «Card Show CDMX», sin fechas, sede ni precios (la venta cambia; la imagen no).
const OG_IMAGE_URL = '/card-show/og.png';

/** CSR-15: con `brand.jakomi=false` no queda mención de Jakomi ni en las etiquetas de compartir (la página se pide sin caché). */
export async function generateMetadata(): Promise<Metadata> {
  const jakomi = (await fetchCardShowPage())?.brand.jakomi !== false;
  const who = jakomi ? 'TCG HUNT × Jakomi' : 'TCG HUNT';
  const description = `${OG_DESCRIPTION} ${who}.`;
  const title = `Card Show CDMX — ${who}`;
  return {
    // Resuelve URLs relativas de OG/twitter a absolutas (lo exige Next para `openGraph.images`).
    metadataBase: new URL(CARD_SHOW.homeUrl),
    title: 'Card Show — TCG HUNT',
    description: 'El punto de encuentro del Pokémon TCG en México. Regístrate y preinscríbete al torneo.',
    // `<link rel="canonical" href="https://tcghunt.mx/card-show">` (§CARDSHOW.2).
    alternates: { canonical: CARD_SHOW.canonicalUrl },
    robots: { index: true, follow: true },
    openGraph: {
      siteName: 'TCG HUNT',
      title,
      description,
      type: 'website',
      locale: 'es_MX',
      url: CARD_SHOW.canonicalUrl,
      images: [{ url: OG_IMAGE_URL, width: 1200, height: 630, alt: `Card Show CDMX · ${who}` }],
    },
    twitter: { card: 'summary_large_image', title, description, images: [OG_IMAGE_URL] },
  };
}

export default async function CardShowLayout({ children }: { children: React.ReactNode }) {
  // Leer la petición fuerza render POR PETICIÓN: así Next pone el nonce de la CSP de la petición en
  // sus scripts (sin esto saldría prerenderizado con scripts sin nonce; en `enforce` la CSP los
  // bloquearía).
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  return (
    <html
      lang={CARD_SHOW.lang}
      className={`${zenOldMincho.variable} ${sans.variable} ${mono.variable} ${brand.variable}`}
      data-csp={nonce ? 'nonce' : undefined}
    >
      <body className="min-h-dvh bg-bg font-sans text-text antialiased">
        {children}
        {/* ARCHITECTURE §14.4 (D-MKT2-9, C-F9): solo `page_view` a GA4 con una elección ya guardada; con `off`, nada. */}
        <CardShowMeasurement />
        {/* §ORIGEN-VISITA (I-3): la bio de Instagram aterriza aquí; misma pestaña ⇒ sessionStorage compartido con la tienda. */}
        <VisitOriginCapture />
      </body>
    </html>
  );
}
