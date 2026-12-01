import { getSitemapEntries } from '@/lib/sitemap-entries';
import { serializeSitemap } from '@/lib/sitemap-xml';

/**
 * `GET /sitemap.xml`. Antes `app/sitemap.ts`: con el backend caído lanzaba y Next devolvía 500 sin cuerpo (el DAST lo
 * marcó, ZAP 90022). Un route handler deja elegir el código: backend caído ⇒ 503 + `Retry-After: 300` + `no-store`, igual
 * que el feed de Google (`feeds/google-merchant.xml`). Sigue sin publicarse nunca un sitemap recortado (Google des-indexaría
 * fichas). Dinámico, con la memoria de 60 s de `getSitemapEntries`. El matcher del middleware excluye rutas con punto.
 */
export const dynamic = 'force-dynamic';

function unavailable(): Response {
  return new Response('Service Unavailable', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '300' },
  });
}

export async function GET(): Promise<Response> {
  let xml: string;
  try {
    xml = serializeSitemap(await getSitemapEntries());
  } catch {
    console.error('[sitemap] backend no disponible');
    return unavailable();
  }
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml',
      'Cache-Control': 'public, max-age=0, s-maxage=60',
    },
  });
}
