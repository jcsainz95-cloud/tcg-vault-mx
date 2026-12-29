import type { CsPublicPage } from '@/lib/api/card-show-page';
import { dayEndIso, dayStartIso, endIso, startIso } from './format';

const SITE = 'https://tcghunt.mx';

/**
 * JSON-LD `Event` de `/card-show` (CSE-2.12): SOLO con evento vigente (`on_sale` o `live`). Sin evento, o en `before`/`after`,
 * devuelve `null` y la página sigue indexable sin JSON-LD de evento. Todo sale de la respuesta pública (nunca de un
 * evento sin anunciar: el servidor no lo manda). `offers` solo con la venta abierta; el precio es el que ya cobra la tienda.
 */
export function cardShowEventJsonLd(page: CsPublicPage): Record<string, unknown> | null {
  const e = page.event;
  if (!e || (page.stage !== 'on_sale' && page.stage !== 'live')) return null;
  const start = startIso(e);
  const end = endIso(e);
  if (!start || !end) return null;
  const price = e.entry.priceCents;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.name,
    url: `${SITE}/card-show`,
    inLanguage: 'es-MX',
    startDate: start,
    endDate: end,
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    ...(e.heroImageUrl ? { image: [e.heroImageUrl] } : {}),
    ...(e.days.length > 1 ? { subEvent: e.days.map((d) => ({ '@type': 'Event', name: e.name, startDate: dayStartIso(d), endDate: dayEndIso(d) })) } : {}),
    location: {
      '@type': 'Place',
      name: e.venue.name,
      address: {
        '@type': 'PostalAddress',
        streetAddress: e.venue.address ?? e.venue.name,
        ...(e.venue.area ? { addressLocality: e.venue.area } : {}),
        addressCountry: 'MX',
      },
    },
    organizer: { '@type': 'Organization', name: 'TCG HUNT', url: SITE },
    ...(page.stage === 'on_sale' && e.onSale && price !== null
      ? {
          offers: {
            '@type': 'Offer',
            name: e.entry.name,
            price: (price / 100).toFixed(2),
            priceCurrency: 'MXN',
            url: `${SITE}/card-show`,
            availability:
              e.entry.left !== 0 ? 'https://schema.org/InStock' : e.entry.pending ? 'https://schema.org/LimitedAvailability' : 'https://schema.org/SoldOut',
          },
        }
      : {}),
  };
}
