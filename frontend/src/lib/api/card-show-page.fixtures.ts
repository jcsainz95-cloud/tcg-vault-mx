/**
 * Fixtures de `GET /card-show/page` con la FORMA del contrato (§3.4): `{stage, headerTab, contact, event|null, sections[],
 * notifyOpen, recap|null}`; precios en `priceCents` enteros; `left` = `null` | número (≤ 10) | `"available"`. Sin campos inventados:
 * en E1 una forma supuesta dio «MX$NaN». Solo pruebas.
 */
export const RAW_EVENT = {
  slug: '2027-02',
  name: 'Card Show Vol. 2',
  venue: { name: 'Expo Reforma', area: 'Salón B', address: 'Av. Morelos 67, Juárez, CDMX' },
  days: [
    { date: '2027-02-13', opensAt: '10:00', closesAt: '19:00' },
    { date: '2027-02-14', opensAt: '10:00', closesAt: '19:00' },
  ],
  entry: { name: 'Entrada general', note: 'Vale sábado y domingo · menores entran con su tutor', priceCents: 15000, left: null, reason: 'notOpenYet' },
  tournaments: [
    { id: 't1', name: 'Pokémon TCG', game: 'Pokémon TCG', format: 'Estándar', date: '2027-02-13', startsAt: '11:00', priceCents: 30000, left: 6, minorsPolicy: 'with_guardian', requiresPlayerId: false, prizesText: '1.º caja de sobres' },
    { id: 't2', name: 'Lorcana', game: 'Lorcana', format: 'Core', date: '2027-02-14', startsAt: '11:00', priceCents: 20000, left: 0, minorsPolicy: 'with_guardian', requiresPlayerId: false, prizesText: null },
    { id: 't3', name: 'Magic', game: 'Magic', format: 'Commander', date: '2027-02-14', startsAt: '14:00', priceCents: 25000, left: 'available', minorsPolicy: 'adults_only', requiresPlayerId: false, prizesText: 'Sobres por mesa ganada' },
  ],
  onSale: false,
  salesOpenAt: '2027-01-10T18:00:00Z',
  tablesPaid: 18,
  tablesLeft: 6,
  partners: [{ name: 'Jakomi', logoUrl: '/api/v1/card-show/images/logo-jakomi' }],
  vendors: ['Cartas del Sur', 'Slabs MX'],
  heroImageUrl: '/api/v1/card-show/images/hero-2027-02',
  startsAt: '2027-02-13T16:00:00Z',
  endsAt: '2027-02-15T01:00:00Z',
  timezone: 'America/Mexico_City',
  shortName: 'Card Show Vol. 2',
  faq: [{ q: '¿Hay devoluciones?', a: 'No. Solo se devuelve el total si el evento se cancela.' }],
};

export const RAW_SECTIONS = [
  { id: 'hero', visible: true, texts: { eyebrow: 'Vol. 2', title: 'Card Show', titleAccent: 'CDMX 2027', lede: 'Dos días de torneos e intercambio.' } },
  { id: 'partners', visible: true, texts: {} },
  { id: 'when', visible: true, texts: { howToArrive: ['Metro Juárez, a 4 minutos a pie', 'Estacionamiento público en la sede'] } },
  { id: 'entry', visible: true, texts: {} },
  { id: 'tournaments', visible: true, texts: {} },
  { id: 'vendors', visible: true, texts: {} },
  { id: 'faq', visible: true, texts: {} },
];

const CONTACT = { whatsapp: null, email: 'contacto@tcghunt.mx' };

export const RAW_BEFORE = { stage: 'before', headerTab: false, contact: CONTACT, event: null, sections: [], notifyOpen: true, recap: null };
export const RAW_ON_SALE_SOON = { stage: 'on_sale', headerTab: true, contact: CONTACT, event: RAW_EVENT, sections: RAW_SECTIONS, notifyOpen: false, recap: null };
export const RAW_ON_SALE_OPEN = { ...RAW_ON_SALE_SOON, event: { ...RAW_EVENT, onSale: true } };
export const RAW_LIVE = { ...RAW_ON_SALE_SOON, stage: 'live' };
export const RAW_AFTER = {
  stage: 'after',
  headerTab: false,
  contact: CONTACT,
  event: null,
  sections: [],
  notifyOpen: true,
  recap: { name: 'Card Show Vol. 2', dates: ['2027-02-13', '2027-02-14'], attendees: 470, tournaments: 4, tables: 18, winners: [{ tournamentName: 'Pokémon TCG', place: 1, name: 'Ana <b>López</b>' }] },
};
/** `pass` de `/card-show/page` y `/card-show/offer` (API_CONTRACT_CARDSHOW_BOLETOS §5). */
export const RAW_PASS = {
  year: 2027,
  selling: false,
  reason: 'notOpenYet',
  unitCents: 15000,
  left: 200,
  entries: 3,
  earlyMinutes: 30,
  lastSaleDay: '2027-04-18',
  onCancel: 'share',
  moreEditions: 2,
  editions: [{ dates: ['2027-04-17', '2027-04-18'], venueName: 'Sede de prueba', cancelled: false }],
};

/** Modo MOCKS (Playwright): en venta pronto, con Early Bird y Pase anual con una sola edición anunciada. */
export const RAW_BOLETOS = {
  ...RAW_ON_SALE_SOON,
  event: {
    ...RAW_EVENT,
    days: [{ date: '2027-04-17', opensAt: '10:00', closesAt: '19:00' }, { date: '2027-04-18', opensAt: '10:00', closesAt: '18:00' }],
    entry: { name: 'Entrada general', note: null, priceCents: 6000, left: null, tier: 'early', dayPriceCents: 10000, earlyLastDay: null, reason: 'notOpenYet' },
    heroImageUrl: null,
    partners: [],
    tournaments: [],
  },
  pass: RAW_PASS,
};
