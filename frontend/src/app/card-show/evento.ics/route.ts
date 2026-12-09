/**
 * `.ics` del evento vigente (CRITERIOS §B): se arma con `GET /card-show/page`. Sin evento vigente ⇒ `404` (CSE-2.14: un evento sin
 * anunciar no aparece en `.ics`). El `.ics` de diciembre 2026 (`card-show-cdmx.ics`) sigue vivo para los correos viejos.
 */
import { fetchCardShowPage } from '@/lib/api/card-show-page';
import { buildEventIcs } from './ics-event';

export async function GET(): Promise<Response> {
  const page = await fetchCardShowPage();
  const e = page?.event;
  if (!page || !e || e.days.length === 0 || (page.stage !== 'on_sale' && page.stage !== 'live')) {
    return new Response('No hay un evento vigente.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
  return new Response(buildEventIcs(e), {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="card-show.ics"',
      'Cache-Control': 'public, max-age=60, s-maxage=60',
    },
  });
}
