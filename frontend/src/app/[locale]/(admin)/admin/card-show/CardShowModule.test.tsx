/**
 * Módulo Card Show (entrega 1, §CARDSHOW-EVENTOS): criterios CSE-1.17 a CSE-1.20 [F]. Se mockea el cliente de la API
 * (formas asumidas del contrato) y se prueba la CONDUCTA: pestañas, «Estado» fuera, editor con guardado automático,
 * pesos en pantalla y centavos en la petición, mapa de mesas accesible, contactos, ficha, notas, baja y CSV con finalidad.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';
import type { CsContactDetail, CsContactListItem, CsEvent } from '@/lib/api/card-show-events';
import { CardShowModule } from './CardShowModule';

const m = vi.hoisted(() => ({
  listCsEvents: vi.fn(), getCsEvent: vi.fn(), createCsEvent: vi.fn(), patchCsEvent: vi.fn(), duplicateCsEvent: vi.fn(), putCsDays: vi.fn(),
  getCsSummary: vi.fn(), createCsTournament: vi.fn(), patchCsTournament: vi.fn(), deleteCsTournament: vi.fn(), putCsTables: vi.fn(), patchCsTable: vi.fn(),
  createCsSponsorship: vi.fn(), patchCsSponsorship: vi.fn(), deleteCsSponsorship: vi.fn(), createCsExpense: vi.fn(), patchCsExpense: vi.fn(), deleteCsExpense: vi.fn(),
  getCsSettings: vi.fn(), putCsSettings: vi.fn(), getCsJakomiCollab: vi.fn(), putCsJakomiCollab: vi.fn(), listCsContacts: vi.fn(), getCsContact: vi.fn(), createCsContact: vi.fn(), addCsNote: vi.fn(),
  unsubscribeCsContact: vi.fn(), exportCsContactsCsv: vi.fn(),
}));
vi.mock('@/lib/api/card-show-events', async (orig) => ({ ...(await orig<typeof import('@/lib/api/card-show-events')>()), ...m }));
vi.mock('@/lib/card-show-admin-api', () => ({
  listCardShowLeads: vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 50 }),
  listCardShowPlayers: vi.fn().mockResolvedValue({ data: [], total: 0, page: 1, pageSize: 50 }),
  exportCardShowLeadsCsv: vi.fn(), exportCardShowPlayersCsv: vi.fn(),
}));
vi.mock('./MostradorModeCard', () => ({ MostradorModeCard: () => null }));

const tables = Array.from({ length: 24 }, (_, i) => ({
  number: i + 1, priceCents: 150000, contactId: i === 18 ? 'c-slabs' : i === 0 ? 'c-sur' : null, contactName: i === 18 ? 'Slabs MX' : i === 0 ? 'Cartas del Sur' : null,
  paidAt: i === 0 ? '2027-01-12T10:00:00Z' : null, paymentMethod: i === 0 ? ('transfer' as const) : null,
}));
const EVENT: CsEvent = {
  id: 'e2', slug: '2027-02', name: 'Card Show Vol. 2', shortName: 'Vol. 2', venueName: 'Expo Reforma', venueArea: null, venueAddress: null, stage: 'on_sale', isLegacy: false,
  announceAt: '2027-01-09T18:00:00Z', salesOpenAt: null, salesCloseAt: null, entryName: 'Entrada general', entryNote: null, entryPriceCents: 25000, entryCapacity: null, maxPerOrder: 10,
  doorCardEnabled: true, cashEnabled: true, tablePriceCents: 150000, rulesJson: [{ q: '¿Hay devoluciones?', a: 'No.', visible: true }], version: 3,
  days: [{ id: 'd1', date: '2027-02-13', opensAt: '10:00', closesAt: '19:00' }, { id: 'd2', date: '2027-02-14', opensAt: '10:00', closesAt: '19:00' }],
  tournaments: [{ id: 't1', dayId: 'd1', game: 'Pokémon TCG', name: 'Pokémon', format: 'Standard', startsAt: '11:00', priceCents: 20000, capacity: 32, requiresPlayerId: true, minorsPolicy: 'with_guardian', prizesText: 'Sobres', prizePlannedCostCents: null, active: true, sortOrder: 0 }],
  tables, sponsorships: [{ id: 's1', contactId: 'c-jak', contactName: 'Jakomi', label: 'Principal', amountCents: 1000000, paidAt: '2027-01-08T00:00:00Z', paymentMethod: null, showOnPage: true }],
  expenses: [{ id: 'x1', category: 'venue', detail: 'Renta 2 días', plannedCents: 1800000, paidCents: 1800000, paidAt: '2027-01-10T00:00:00Z' }],
};
const SUMMARY = {
  stage: 'on_sale' as const, kpis: { entriesSold: 412, tournamentEntries: 88, tablesPaid: 18, tablesTotal: 24 },
  result: { ticketsCardCents: 5824000, ticketsCashCents: 0, tablesCents: 2700000, sponsorshipsCents: 1000000, shortfallCents: 0, incomeCents: 9524000, expensesCents: 4500000, cardFeeCents: 256300, cardFeeEstimated: true, resultCents: 4767700, keepPer100: 50, plannedUnpaidCents: 300000 },
  checklist: [ // claves REALES del backend (card-show-events.service.ts, summary)
    { key: 'venue_days', done: true, blocking: true }, { key: 'announce_sales', done: false, blocking: true }, { key: 'entry', done: true, blocking: true },
    { key: 'tournaments_prizes', done: false, blocking: false }, { key: 'cover', done: false, blocking: false }, { key: 'sponsor_logos', done: false, blocking: false },
    { key: 'mostrador_link', done: false, blocking: false }, { key: 'cuts_unclosed', done: true, blocking: false },
  ], followUpsDue: 2,
};
const C_ANA: CsContactListItem = { id: 'c-ana', name: 'Ana López Ruiz', brand: null, types: ['attendee'], email: 'ana@correo.mx', phone: '5512345678', notAsked: [], events: [{ id: 'e2', shortName: 'Vol. 2' }, { id: 'e1', shortName: 'Dic 26' }], notices: 'yes', firstRegisteredAt: '2026-12-06T18:00:00Z' };
const C_ROD: CsContactListItem = { id: 'c-rod', name: 'Rodrigo', brand: null, types: ['attendee'], email: 'rodrigo@correo.mx', phone: null, notAsked: ['lastName', 'phone'], events: [{ id: 'e1', shortName: 'Dic 26' }], notices: 'yes', firstRegisteredAt: null };
const C_SLABS: CsContactListItem = { id: 'c-slabs', name: 'Slabs MX', brand: 'Slabs MX', types: ['merchant'], email: 'contacto@slabs.mx', phone: '8155667788', notAsked: [], events: [{ id: 'e2', shortName: 'Vol. 2' }], notices: 'yes', followUp: { status: 'contacted', lastNoteAt: '2027-01-26', followUpOn: '2027-02-02', due: false }, firstRegisteredAt: '2026-10-03T12:00:00Z' };
const SLABS_DETAIL: CsContactDetail = {
  id: 'c-slabs', firstName: 'Slabs', lastName: 'MX', brand: 'Slabs MX', email: 'contacto@slabs.mx', phone: '8155667788', types: ['merchant'], notAsked: [], notices: 'yes',
  interestedInNext: [{ kind: 'lead', type: 'merchant', interest: null, raffle: false, isMinor: false, createdAt: '2026-10-03T12:00:00Z' }],
  events: [{ event: { id: 'e2', shortName: 'Vol. 2' }, purchases: [], legacy: [], tables: [{ number: 19, paid: false }], sponsorships: [], followUp: { status: 'contacted', lastNoteAt: '2027-01-26' }, notes: [{ text: 'Aparta mesa 19 <b>hoy</b>', followUpOn: '2027-02-02', author: 'JC', createdAt: '2027-01-26T12:00:00Z' }] }],
};
const ANA_DETAIL: CsContactDetail = {
  id: 'c-ana', firstName: 'Ana', lastName: 'López Ruiz', brand: null, email: 'ana@correo.mx', phone: '5512345678', types: ['attendee'], notAsked: [], notices: 'yes', interestedInNext: [],
  events: [
    { event: { id: 'e2', shortName: 'Vol. 2' }, purchases: [{ number: 'CS-000118', date: '2027-01-11', channel: 'online', paymentMethod: 'card', totalCents: 75000, attendees: [{ name: 'Ana López Ruiz', isMinor: false, entry: true, tournaments: ['Pokémon'], arrived: true }, { name: 'Diego López Ruiz', isMinor: true, entry: true, tournaments: [], arrived: false }] }], legacy: [], tables: [], sponsorships: [], followUp: { status: 'none' }, notes: [] },
    { event: { id: 'e1', shortName: 'Dic 26' }, purchases: [], legacy: [{ kind: 'lead', type: 'visitor', interest: 'pokemon', raffle: false, isMinor: false, createdAt: '2026-12-01T10:00:00Z', arrival: 'sin dato' }, { kind: 'signup', isMinor: false, preRegistration: { game: 'pokemon', day: 'sat' }, createdAt: '2026-12-02T10:00:00Z', arrival: 'sin dato' }], tables: [], sponsorships: [], followUp: { status: 'none' }, notes: [] },
  ],
};

beforeEach(() => {
  m.listCsEvents.mockResolvedValue([
    { id: 'e2', slug: '2027-02', name: 'Card Show Vol. 2', shortName: 'Vol. 2', venueName: 'Expo Reforma', stage: 'on_sale', isLegacy: false, firstDate: '2027-02-13', lastDate: '2027-02-14', kpis: { tables: 24, sponsorships: 1, tournaments: 3, ticketsSold: 412 } },
    { id: 'e1', slug: '2026-12', name: 'Card Show diciembre 2026', shortName: 'Dic 26', venueName: null, stage: 'ended', isLegacy: true, firstDate: '2026-12-05', lastDate: '2026-12-06' },
  ]);
  m.getCsEvent.mockResolvedValue(EVENT);
  m.getCsSummary.mockResolvedValue(SUMMARY);
  m.patchCsEvent.mockImplementation(async (_id: string, b: { version: number }) => ({ ...EVENT, ...b, version: b.version + 1 }));
  m.duplicateCsEvent.mockResolvedValue({ ...EVENT, id: 'e3', name: 'Copia de Vol. 2' });
  m.createCsTournament.mockResolvedValue({});
  m.patchCsTournament.mockResolvedValue({});
  m.putCsTables.mockResolvedValue([]);
  m.patchCsTable.mockResolvedValue({});
  m.createCsExpense.mockResolvedValue({});
  m.getCsSettings.mockResolvedValue({ whatsapp: null });
  m.getCsJakomiCollab.mockResolvedValue(true);
  m.putCsJakomiCollab.mockImplementation(async (v: boolean) => v);
  m.putCsSettings.mockImplementation(async (b: { whatsapp: string | null }) => b);
  m.listCsContacts.mockImplementation(async (f: { type?: string; q?: string }) => {
    const all = [C_ANA, C_ROD, C_SLABS];
    const items = all.filter((c) => (!f.type || c.types.includes(f.type as 'merchant')) && (!f.q || c.name.toLowerCase().includes(f.q.toLowerCase())));
    return { total: items.length, items };
  });
  m.getCsContact.mockImplementation(async (id: string) => (id === 'c-slabs' ? SLABS_DETAIL : ANA_DETAIL));
  m.addCsNote.mockResolvedValue({});
  m.unsubscribeCsContact.mockResolvedValue(undefined);
  m.exportCsContactsCsv.mockResolvedValue({ blob: new Blob(['x'], { type: 'text/csv' }), filename: 'contactos.csv' });
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:x');
  globalThis.URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.clearAllMocks());

const openEvent = async (u: ReturnType<typeof userEvent.setup>) => {
  renderWithProviders(<CardShowModule />, 'es');
  await u.click(await screen.findByRole('button', { name: /Abrir Card Show Vol\. 2/ }));
};
const openEditor = async (u: ReturnType<typeof userEvent.setup>, tab: string) => {
  await openEvent(u);
  await u.click(await screen.findByRole('tab', { name: 'Editar' }));
  await u.click(await screen.findByRole('tab', { name: tab }));
};

describe('módulo: pestañas y «Estado» fuera (CSE-1.18)', () => {
  it('muestra Eventos · Contactos · Finanzas; Finanzas es un marcador de posición', async () => {
    const u = userEvent.setup();
    renderWithProviders(<CardShowModule />, 'es');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Card Show');
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Eventos', 'Contactos', 'Finanzas']);
    await u.click(screen.getByRole('tab', { name: 'Finanzas' }));
    expect(screen.getByTestId('cs-finance-placeholder')).toHaveTextContent('Llega en una entrega posterior.');
  });

  it('la lista de eventos tiene «Etapa» (texto) y ninguna columna ni filtro «Estado»', async () => {
    renderWithProviders(<CardShowModule />, 'es');
    const table = await screen.findByTestId('cs-events-table');
    expect(within(table).getByRole('columnheader', { name: 'Etapa' })).toBeInTheDocument();
    expect(within(table).getByText('Venta abierta')).toBeInTheDocument();
    expect(within(table).getByText('Terminado')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Estado' })).toBeNull();
    expect(screen.queryByLabelText('Estado')).toBeNull();
  });

  it('Duplicar crea un borrador y avisa que no trae fechas ni ventas', async () => {
    const u = userEvent.setup();
    renderWithProviders(<CardShowModule />, 'es');
    await u.click(await screen.findByRole('button', { name: 'Duplicar Vol. 2' }));
    await waitFor(() => expect(m.duplicateCsEvent).toHaveBeenCalledWith('e2'));
    expect(await screen.findByText(/como borrador: copia entradas, torneos, mesas y reglas, sin fechas ni ventas/)).toBeInTheDocument();
  });

  it('el ajuste de WhatsApp valida 52 + 10 dígitos y guarda null al quitarlo', async () => {
    const u = userEvent.setup();
    renderWithProviders(<CardShowModule />, 'es');
    const input = await screen.findByLabelText(/Número \(52 y 10 dígitos\)/);
    await u.type(input, '5512');
    expect(screen.getByText(/Usa el formato 52 y 10 dígitos/)).toBeInTheDocument();
    await u.clear(input);
    await u.type(input, '525512345678');
    await u.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(m.putCsSettings).toHaveBeenCalledWith({ whatsapp: '525512345678' }));
    expect(await screen.findByText('✓ Guardado')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Quitar número' }));
    await waitFor(() => expect(m.putCsSettings).toHaveBeenLastCalledWith({ whatsapp: null }));
  });
});

describe('evento: Resumen · Editar', () => {
  it('Resumen pinta lo que manda el servidor (sin cuentas propias) y Pendientes en texto', async () => {
    const u = userEvent.setup();
    await openEvent(u);
    expect(await screen.findByText('Resultado a la fecha', { selector: 'h3' })).toBeInTheDocument();
    expect(screen.getAllByText('MX$47,677.00').length).toBeGreaterThan(0); // resultCents tal cual
    expect(screen.getByText('MX$95,240.00')).toBeInTheDocument(); // incomeCents
    expect(screen.getByText('te quedan 50 de cada 100 pesos')).toBeInTheDocument();
    for (const label of ['Sede y días', 'Fecha de anuncio y ventana de venta', 'Entrada a la venta', 'Torneos con precio y premios', 'Portada de la página con imagen', 'Logos de patrocinadores', 'Enlace del mostrador', 'Cortes de caja sin cerrar']) expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryByText(/venue_days|announce_sales|sponsor_logos|cuts_unclosed|mostrador_link|tournaments_prizes/)).toBeNull(); // CSE-1.21: ninguna clave cruda
    expect(screen.getAllByText('Falta · no bloquea')).toHaveLength(4);
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Eventos', 'Contactos', 'Finanzas', 'Resumen', 'Editar', 'Página pública', 'Ventas', 'Asistentes']); // E3: «Ventas» y «Asistentes» (§CARDSHOW-BOLETOS §11)
  });

  it('el editor tiene sus cinco pestañas', async () => {
    const u = userEvent.setup();
    await openEvent(u);
    await u.click(await screen.findByRole('tab', { name: 'Editar' }));
    const names = screen.getAllByRole('tab').slice(8).map((x) => x.textContent);
    expect(names).toEqual(['Datos y fechas', 'Entradas y torneos', 'Mesas y patrocinios', 'Gastos', 'Reglas y pendientes']);
  });

  it('Datos y fechas: al salir del campo guarda con la versión y muestra «✓ Guardado»', async () => {
    const u = userEvent.setup();
    await openEditor(u, 'Datos y fechas');
    const name = await screen.findByLabelText('Nombre del evento');
    await u.clear(name);
    await u.type(name, 'Card Show Vol. 2 Reforma');
    await u.tab();
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { name: 'Card Show Vol. 2 Reforma', version: 3 }));
    expect(await screen.findByText('✓ Guardado')).toBeInTheDocument();
  });

  it('una versión vieja (409 CONFLICT) avisa y ofrece recargar', async () => {
    m.patchCsEvent.mockRejectedValueOnce(new ApiClientError(409, { code: 'CONFLICT', message: 'x' }));
    const u = userEvent.setup();
    await openEditor(u, 'Datos y fechas');
    const venue = await screen.findByLabelText('Sede');
    await u.clear(venue);
    await u.type(venue, 'Otra');
    await u.tab();
    expect(await screen.findByText(/Otra persona cambió este evento/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument();
  });

  it('fijar el anuncio con el evento incompleto muestra qué falta (409 CS_EVENT_INCOMPLETE)', async () => {
    m.patchCsEvent.mockRejectedValueOnce(new ApiClientError(409, { code: 'CS_EVENT_INCOMPLETE', message: 'x', details: { missing: ['venue', 'entryPrice'] } }));
    const u = userEvent.setup();
    await openEditor(u, 'Datos y fechas');
    const ann = await screen.findByLabelText(/Fecha de anuncio/);
    fireEvent.change(ann, { target: { value: '2027-01-09T13:00' } });
    await u.click(ann);
    await u.tab();
    expect(await screen.findByText(/falta: la sede, el precio de la entrada/)).toBeInTheDocument();
  });

  it('anunciar sin día en un torneo (duplicado) dice qué falta: «tournamentDay»', async () => {
    m.patchCsEvent.mockRejectedValueOnce(new ApiClientError(409, { code: 'CS_EVENT_INCOMPLETE', message: 'x', details: { missing: ['tournamentDay'] } }));
    const u = userEvent.setup();
    await openEditor(u, 'Datos y fechas');
    const ann = await screen.findByLabelText(/Fecha de anuncio/);
    fireEvent.change(ann, { target: { value: '2027-01-09T13:00' } });
    await u.click(ann);
    await u.tab();
    expect(await screen.findByText(/el día de cada torneo/)).toBeInTheDocument();
  });

  it('un torneo sin día (dayId null) pide elegirlo', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, tournaments: [{ ...EVENT.tournaments[0], dayId: null }] });
    const u = userEvent.setup();
    await openEditor(u, 'Entradas y torneos');
    const day = within(await screen.findByTestId('cs-tour-t1')).getByLabelText('Día') as HTMLSelectElement;
    expect(day.value).toBe('');
    expect(within(day).getByText('Elige el día')).toBeInTheDocument();
  });

  it('Entradas: el precio se teclea en pesos y viaja en centavos; menos de MX$10 se rechaza', async () => {
    const u = userEvent.setup();
    await openEditor(u, 'Entradas y torneos');
    const entry = await screen.findByLabelText('Precio del día');
    await u.clear(entry);
    await u.type(entry, '300.50');
    await u.tab();
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { entryPriceCents: 30050, version: 3 }));
    await u.clear(entry);
    await u.type(entry, '5');
    await u.tab();
    expect(await screen.findAllByText('El precio mínimo es MX$10.')).not.toHaveLength(0);
    expect(m.patchCsEvent).toHaveBeenCalledTimes(1);
  });

  it('Torneos: edita premios y agrega un torneo con precio en centavos', async () => {
    const u = userEvent.setup();
    await openEditor(u, 'Entradas y torneos');
    const prizes = await screen.findByLabelText('Premios');
    await u.clear(prizes);
    await u.type(prizes, 'Playmat');
    await u.tab();
    await waitFor(() => expect(m.patchCsTournament).toHaveBeenCalledWith('e2', 't1', { prizesText: 'Playmat' }));
    const form = screen.getByRole('form', { name: '+ Agregar torneo' });
    await u.type(within(form).getByLabelText('Nombre'), 'One Piece');
    await u.type(within(form).getByLabelText('Precio MX$'), '200');
    await u.type(within(form).getByLabelText('Lugares'), '32');
    await u.click(within(form).getByRole('button', { name: '+ Agregar torneo' }));
    await waitFor(() => expect(m.createCsTournament).toHaveBeenCalledWith('e2', expect.objectContaining({ name: 'One Piece', priceCents: 20000, capacity: 32, dayId: 'd1' })));
  });

  it('Mesas: 24 botones con nombre («Mesa 19 apartada»), mapa sin ancho fijo y alta de mesas', async () => {
    const u = userEvent.setup();
    await openEditor(u, 'Mesas y patrocinios');
    const map = await screen.findByTestId('cs-table-map');
    expect(within(map).getAllByRole('button')).toHaveLength(24);
    expect(within(map).getByRole('button', { name: 'Mesa 19 apartada' })).toBeInTheDocument();
    expect(within(map).getByRole('button', { name: 'Mesa 1 pagada' })).toBeInTheDocument();
    expect(within(map).getByRole('button', { name: 'Mesa 2 libre' })).toBeInTheDocument();
    expect(map.className).toContain('auto-fill'); // se acomoda a 400 px, sin desplazamiento horizontal
    await u.click(within(map).getByRole('button', { name: 'Mesa 19 apartada' }));
    await u.click(screen.getByLabelText('Cobrada'));
    await u.click(screen.getByRole('button', { name: 'Guardar mesa' }));
    await waitFor(() => expect(m.patchCsTable).toHaveBeenCalledWith('e2', 19, expect.objectContaining({ contactId: 'c-slabs', paid: true })));
    await u.click(screen.getByRole('button', { name: 'Aplicar' }));
    await waitFor(() => expect(m.putCsTables).toHaveBeenCalledWith('e2', { count: 24, priceCents: 150000 }));
  });

  it('Gastos: planeado y pagado en centavos, con totales', async () => {
    const u = userEvent.setup();
    await openEditor(u, 'Gastos');
    expect((await screen.findAllByText('MX$18,000.00')).length).toBeGreaterThan(0);
    const form = screen.getByRole('form', { name: '+ Agregar gasto' });
    await u.type(within(form).getByLabelText('Detalle'), 'Lonas');
    await u.type(within(form).getByLabelText('Planeado MX$'), '3000');
    await u.click(within(form).getByRole('button', { name: '+ Agregar gasto' }));
    await waitFor(() => expect(m.createCsExpense).toHaveBeenCalledWith('e2', { category: 'venue', detail: 'Lonas', plannedCents: 300000 }));
  });

  it('Reglas y pendientes: edita una regla y muestra los pendientes', async () => {
    const u = userEvent.setup();
    await openEditor(u, 'Reglas y pendientes');
    const a = await screen.findByLabelText('Respuesta');
    await u.clear(a);
    await u.type(a, 'No, salvo cancelación.');
    await u.tab();
    await waitFor(() => expect(m.patchCsEvent).toHaveBeenCalledWith('e2', { rulesJson: [{ q: '¿Hay devoluciones?', a: 'No, salvo cancelación.', visible: true }], version: 3 }));
    expect(await screen.findByText('Pendientes')).toBeInTheDocument();
  });

  it('un evento legado no se edita (todo deshabilitado) y lo dice', async () => {
    m.getCsEvent.mockResolvedValue({ ...EVENT, isLegacy: true, stage: 'ended' });
    const u = userEvent.setup();
    await openEditor(u, 'Datos y fechas');
    expect(await screen.findByText('Evento de diciembre 2026: no se edita.')).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre del evento')).toBeDisabled();
  });
});

describe('lista de eventos con KPIs del backend', () => {
  it('pinta ticketsSold/tables/tournaments y nunca NaN', async () => {
    renderWithProviders(<CardShowModule />, 'es');
    const table = await screen.findByTestId('cs-events-table');
    expect(table).toHaveTextContent('Entradas vendidas: 412');
    expect(table).toHaveTextContent('Mesas: 24');
    expect(table).not.toHaveTextContent(/NaN|undefined/);
  });
});

describe('contactos (CSE-1.19)', () => {
  it('«Con seguimiento para hoy» siempre manda eventId (el contrato lo exige)', async () => {
    const u = userEvent.setup();
    renderWithProviders(<CardShowModule />, 'es');
    await u.click(screen.getByRole('tab', { name: 'Contactos' }));
    await screen.findByTestId('cs-contacts-table');
    await u.click(screen.getByLabelText('Con seguimiento para hoy'));
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ followUp: 'due', eventId: 'e2' })));
    for (const [args] of m.listCsContacts.mock.calls) if (args.followUp) expect(args.eventId).toBeTruthy();
  });

  it('«Ver contactos» del resumen filtra por el evento abierto', async () => {
    const u = userEvent.setup();
    renderWithProviders(<CardShowModule />, 'es');
    await u.click(await screen.findByRole('button', { name: /Abrir Card Show Vol\. 2/ }));
    await u.click(await screen.findByRole('button', { name: 'Ver contactos' }));
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ followUp: 'due', eventId: 'e2' })));
  });

  const openContacts = async (u: ReturnType<typeof userEvent.setup>) => {
    renderWithProviders(<CardShowModule />, 'es');
    await u.click(screen.getByRole('tab', { name: 'Contactos' }));
  };

  it('lista con «no se pidió» donde aplica; sin columna «Estado»; seguimiento como texto', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    const table = await screen.findByTestId('cs-contacts-table');
    expect(within(table).getByTestId('cs-contact-c-rod')).toHaveTextContent('no se pidió');
    expect(within(table).getByTestId('cs-contact-c-rod')).toHaveTextContent('apellido: no se pidió');
    expect(within(table).getByTestId('cs-contact-c-slabs')).toHaveTextContent(/Contactado · última nota/);
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Contacto', 'Registro', 'Tipo', 'Se registró como', 'Correo', 'Celular', 'Eventos', 'Avisos']);
    expect(within(table).getByTestId('cs-kind-c-ana')).toHaveTextContent('Sin tipo');
    expect(within(table).getByTestId('cs-registered-c-ana')).toHaveTextContent('6 dic 2026');
    expect(within(table).getByTestId('cs-registered-c-rod')).toHaveTextContent('—');
    expect(screen.queryByLabelText('Estado')).toBeNull();
  });

  it('CSC-7: «Registro» es la columna 2 y la fecha de cada fila cae en esa celda', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    const table = await screen.findByTestId('cs-contacts-table');
    const cells = within(within(table).getByTestId('cs-contact-c-ana')).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent('6 dic 2026');
    expect(cells[1]).toContainElement(within(table).getByTestId('cs-registered-c-ana'));
  });

  it('CSC-8: el orden por defecto es «Más recientes», se manda a lista y CSV, y cambiarlo vuelve a la página 1 sin perder filtros', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await screen.findByTestId('cs-contacts-table');
    const sel = screen.getByLabelText('Ordenar');
    expect(sel).toHaveValue('recent');
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual(['Más recientes', 'A-Z']);
    expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'recent' }));
    await u.selectOptions(screen.getAllByLabelText('Tipo')[0], 'merchant');
    await u.selectOptions(sel, 'name');
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ sort: 'name', type: 'merchant', page: 1 })));
    await u.click(screen.getAllByRole('button', { name: /Descargar CSV/ })[0]);
    const dlg = await screen.findByRole('dialog');
    await u.click(within(dlg).getByRole('button', { name: 'Descargar' }));
    await waitFor(() => expect(m.exportCsContactsCsv).toHaveBeenCalledWith(expect.objectContaining({ sort: 'name', type: 'merchant' }), 'notices', undefined));
  });

  it('CSC-8: el panel lateral solo existe con un contacto elegido; cerrar devuelve el ancho completo', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    const table = await screen.findByTestId('cs-contacts-table');
    const layout = screen.getByTestId('cs-contacts-layout');
    expect(layout).toHaveAttribute('data-panel', 'closed');
    expect(layout.className).not.toMatch(/lg:grid-cols/);
    expect(screen.queryByRole('complementary', { name: 'Historial' })).toBeNull();
    expect(screen.queryByText(/Toca un contacto para ver su historial/)).toBeNull();
    await u.click(within(table).getByRole('button', { name: 'Ana López Ruiz' }));
    expect(await screen.findByRole('complementary', { name: 'Historial' })).toBeInTheDocument();
    expect(layout).toHaveAttribute('data-panel', 'open');
    expect(layout.className).toMatch(/lg:grid-cols/);
    await u.selectOptions(screen.getByLabelText('Ordenar'), 'name');
    expect(screen.getByRole('complementary', { name: 'Historial' })).toBeInTheDocument();
    await u.click(await screen.findByRole('button', { name: 'Cerrar' }));
    expect(screen.queryByRole('complementary', { name: 'Historial' })).toBeNull();
    expect(layout).toHaveAttribute('data-panel', 'closed');
  });

  it('filtra por tipo de registro en «Avísame» (CSR-8), incluida la opción «Sin tipo»', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await screen.findByTestId('cs-contacts-table');
    const sel = screen.getByLabelText('Tipo de registro');
    expect(within(sel).getAllByRole('option').map((o) => o.textContent)).toEqual(['Todos', 'Asistente', 'Vendedor', 'Patrocinador', 'Sin tipo']);
    await u.selectOptions(sel, 'none');
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'none' })));
    await u.selectOptions(sel, 'vendor');
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'vendor' })));
  });

  it('el interruptor de Jakomi guarda cardShowJakomiCollab (CSR-15)', async () => {
    const u = userEvent.setup();
    renderWithProviders(<CardShowModule />, 'es');
    const sw = await screen.findByRole('switch', { name: 'Mostrar «× Jakomi» en la página pública' });
    await waitFor(() => expect(sw).toBeEnabled());
    expect(sw).toHaveAttribute('aria-checked', 'true');
    await u.click(sw);
    await waitFor(() => expect(m.putCsJakomiCollab).toHaveBeenCalledWith(false));
  });

  it('los filtros se combinan en la petición y «Quitar filtros» limpia', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await screen.findByTestId('cs-contacts-table');
    await u.selectOptions(screen.getAllByLabelText('Tipo')[0], 'merchant');
    await u.selectOptions(screen.getByLabelText('Evento'), 'e2');
    await u.selectOptions(screen.getByLabelText('Avisos'), 'no');
    await u.click(screen.getByLabelText('En todos los eventos'));
    await u.type(screen.getByLabelText('Buscar'), 'zzz');
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'merchant', eventId: 'e2', notices: 'no', inAll: true, q: 'zzz' })));
    expect(await screen.findByText('Nadie coincide con «zzz».')).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    await waitFor(() => expect(m.listCsContacts).toHaveBeenLastCalledWith(expect.not.objectContaining({ type: expect.anything() })));
    expect(await screen.findByTestId('cs-contacts-table')).toBeInTheDocument();
  });

  it('ficha: historial por evento, menor, llegada «sin dato» y seguimiento', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Ana López Ruiz' }));
    const v2 = await screen.findByTestId('cs-hist-e2');
    expect(v2).toHaveTextContent('Compra CS-000118');
    expect(v2).toHaveTextContent('Diego López Ruiz (menor)');
    expect(v2).toHaveTextContent('no ha llegado');
    expect(screen.getByTestId('cs-hist-e1')).toHaveTextContent('Registro de visitante · interés Pokémon · Registrado el 1 dic 2026 · llegada: sin dato');
    expect(screen.getByTestId('cs-hist-e1')).toHaveTextContent('Preinscrito torneo Pokémon · sábado · Registrado el 2 dic 2026 · llegada: sin dato');
    expect(screen.getByTestId('cs-hist-e1')).not.toHaveTextContent(/undefined|lead|signup/);
  });

  it('CSB-47: la ficha enseña los Pases anuales comprados (compra, total, pago y entradas usadas)', async () => {
    const u = userEvent.setup();
    m.getCsContact.mockResolvedValue({ ...ANA_DETAIL, events: [], passes: [{ number: 'CS-000200', date: '2027-01-20', totalCents: 30000, paymentMethod: 'card', holders: [{ name: 'Ana López Ruiz', used: 1, entries: 3 }, { name: 'Diego López Ruiz', used: 0, entries: 3 }] }] });
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Ana López Ruiz' }));
    const blk = await screen.findByTestId('cs-passes');
    expect(blk).toHaveTextContent('Pases anuales');
    expect(blk).toHaveTextContent('Compra CS-000200 · 20 ene 2027 · Tarjeta · MX$300.00');
    expect(blk).toHaveTextContent('Ana López Ruiz · 1 de 3 entradas usadas');
    expect(blk).toHaveTextContent('Diego López Ruiz · 0 de 3 entradas usadas');
    // Enmienda E3: con pases, «Sin eventos todavía.» contradiría lo que se ve abajo.
    expect(screen.queryByText('Sin eventos todavía.')).toBeNull();
  });

  it.each([[undefined], [[]]])('ficha sin eventos y sin pases (%j): sí dice «Sin eventos todavía.»', async (passes) => {
    const u = userEvent.setup();
    m.getCsContact.mockResolvedValue({ ...ANA_DETAIL, events: [], passes });
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Ana López Ruiz' }));
    expect(await screen.findByText('Sin eventos todavía.')).toBeInTheDocument();
  });

  it.each([[undefined], [[]]])('ficha sin pases (%j): no se pinta el bloque vacío', async (passes) => {
    const u = userEvent.setup();
    m.getCsContact.mockResolvedValue({ ...ANA_DETAIL, passes });
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Ana López Ruiz' }));
    await screen.findByTestId('cs-hist-e2');
    expect(screen.queryByTestId('cs-passes')).toBeNull();
    expect(screen.queryByText('Pases anuales')).toBeNull();
  });

  it('ficha: registro fuera de ventana se muestra en «Interesado en el próximo Card Show»', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Slabs MX' }));
    const blk = await screen.findByTestId('cs-interested-next');
    expect(blk).toHaveTextContent('Interesado en el próximo Card Show');
    expect(blk).toHaveTextContent('Registro de vendedor · Registrado el 3 oct 2026');
    expect(blk).not.toHaveTextContent(/undefined|lead/);
  });

  it('vendedor: nota con fecha de seguimiento; el texto de la nota nunca se pinta como HTML', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Slabs MX' }));
    const hist = await screen.findByTestId('cs-hist-e2');
    expect(hist).toHaveTextContent('Seguimiento: Contactado · última nota');
    expect(hist).toHaveTextContent('Aparta mesa 19 <b>hoy</b>'); // literal, escapado
    expect(hist.querySelector('b b, li b')).toBeNull();
    await u.type(within(hist).getByLabelText('Nota nueva'), 'Pagó por transferencia');
    await u.type(within(hist).getByLabelText('Fecha de seguimiento (opcional)'), '2027-02-02');
    await u.click(within(hist).getByRole('button', { name: 'Guardar nota' }));
    await waitFor(() => expect(m.addCsNote).toHaveBeenCalledWith('c-slabs', { eventId: 'e2', text: 'Pagó por transferencia', followUpOn: '2027-02-02' }));
  });

  it('una nota de más de 1000 caracteres no se envía', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Slabs MX' }));
    const hist = await screen.findByTestId('cs-hist-e2');
    const box = within(hist).getByLabelText('Nota nueva');
    await u.click(box);
    await u.paste('x'.repeat(1001));
    await u.click(within(hist).getByRole('button', { name: 'Guardar nota' }));
    expect(await screen.findByText('La nota admite hasta 1000 caracteres.')).toBeInTheDocument();
    expect(m.addCsNote).not.toHaveBeenCalled();
  });

  it('dar de baja pide confirmación y no se puede deshacer desde el panel', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await u.click(await screen.findByRole('button', { name: 'Ana López Ruiz' }));
    await u.click(await screen.findByRole('button', { name: 'Dar de baja de avisos' }));
    expect(screen.getByText(/Desde el panel no se puede deshacer/)).toBeInTheDocument();
    expect(m.unsubscribeCsContact).not.toHaveBeenCalled();
    await u.click(screen.getByRole('button', { name: 'Sí, dar de baja' }));
    await waitFor(() => expect(m.unsubscribeCsContact).toHaveBeenCalledWith('c-ana'));
  });

  it('el CSV pide finalidad; «Otra» exige nota; manda los filtros vigentes', async () => {
    const u = userEvent.setup();
    await openContacts(u);
    await screen.findByTestId('cs-contacts-table');
    await u.selectOptions(screen.getAllByLabelText('Tipo')[0], 'merchant');
    await u.click(screen.getAllByRole('button', { name: /Descargar CSV/ })[0]);
    const dlg = await screen.findByRole('dialog');
    await u.selectOptions(within(dlg).getByLabelText('Finalidad'), 'other');
    expect(within(dlg).getByRole('button', { name: 'Descargar' })).toBeDisabled();
    await u.type(within(dlg).getByLabelText('Cuál (obligatorio)'), 'Mapa de mesas');
    await u.click(within(dlg).getByRole('button', { name: 'Descargar' }));
    await waitFor(() => expect(m.exportCsContactsCsv).toHaveBeenCalledWith(expect.objectContaining({ type: 'merchant' }), 'other', 'Mapa de mesas'));
  });

  it('CSV: la finalidad «avisos» lo dice y 429 avisa del límite por hora', async () => {
    m.exportCsContactsCsv.mockRejectedValueOnce(new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x' }));
    const u = userEvent.setup();
    await openContacts(u);
    await screen.findByTestId('cs-contacts-table');
    await u.click(screen.getAllByRole('button', { name: /Descargar CSV/ })[0]);
    const dlg = await screen.findByRole('dialog');
    expect(within(dlg).getByText(/deja fuera a quien se dio de baja/)).toBeInTheDocument();
    await u.click(within(dlg).getByRole('button', { name: 'Descargar' }));
    expect(await within(dlg).findByText(/límite de 10 descargas por hora/)).toBeInTheDocument();
    expect(m.exportCsContactsCsv).toHaveBeenCalledWith({ sort: 'recent', type: undefined, eventId: undefined, inAll: undefined, notices: undefined, followUp: undefined, q: undefined }, 'notices', undefined);
  });
});

describe('inglés', () => {
  it('las pestañas salen en inglés sin claves crudas', async () => {
    renderWithProviders(<CardShowModule />, 'en');
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Events', 'Contacts', 'Finance']);
    expect(document.body.textContent).not.toMatch(/admin\.csx/);
  });
});

describe('ficha: estado de la compra que no está pagada (DECISIONES §CARDSHOW-E4, «Ratificación de E3»)', () => {
  const ficha = (status: string | undefined): CsContactDetail => {
    const extra = status === undefined ? {} : { status };
    return {
      ...ANA_DETAIL,
      events: [{ ...ANA_DETAIL.events[0], purchases: [{ ...ANA_DETAIL.events[0].purchases[0], ...extra }] }],
      passes: [{ number: 'CS-000200', date: '2027-01-20', totalCents: 30000, paymentMethod: 'card', holders: [{ name: 'Ana López Ruiz', used: 1, entries: 3 }], ...extra }],
    };
  };
  const LINES = {
    es: ['Compra CS-000118 · 11 ene 2027 · en línea · tarjeta · MX$750.00', 'Compra CS-000200 · 20 ene 2027 · Tarjeta · MX$300.00', 'Contactos'],
    en: ['Purchase CS-000118 · Jan 11, 2027 · online · card · MX$750.00', 'Order CS-000200 · Jan 20, 2027 · Card · MX$300.00', 'Contacts'],
  } as const;

  async function lines(locale: 'es' | 'en', status: string | undefined) {
    const u = userEvent.setup();
    m.getCsContact.mockResolvedValue(ficha(status));
    renderWithProviders(<CardShowModule />, locale);
    await u.click(screen.getByRole('tab', { name: LINES[locale][2] }));
    await u.click(await screen.findByRole('button', { name: 'Ana López Ruiz' }));
    const hist = await screen.findByTestId('cs-hist-e2');
    const passes = screen.getByTestId('cs-passes');
    expect(document.body.textContent).not.toMatch(/admin\.csx|purchaseState/);
    return [screen.getByTestId('cs-purchase-CS-000118').textContent, screen.getByTestId('cs-pass-CS-000200').textContent, hist.textContent + (passes.textContent ?? '')];
  }

  it.each([
    ['es', 'refunded', ' · Devuelta'],
    ['es', 'disputed', ' · En disputa'],
    ['es', 'cancelled', ' · Cancelada'],
    ['en', 'refunded', ' · Refunded'],
    ['en', 'disputed', ' · Disputed'],
    ['en', 'cancelled', ' · Cancelled'],
  ] as const)('%s · %s: las dos líneas de compra terminan en el sufijo', async (locale, status, suffix) => {
    const [purchase, pass] = await lines(locale, status);
    expect(purchase).toBe(`${LINES[locale][0]}${suffix}`);
    expect(pass).toBe(`${LINES[locale][1]}${suffix}`);
  });

  it.each([
    ['es', 'paid'],
    ['es', undefined],
    ['es', 'otro_estado'],
    ['en', 'paid'],
    ['en', undefined],
    ['en', 'otro_estado'],
  ] as const)('%s · %s: sin sufijo ni clave cruda', async (locale, status) => {
    const [purchase, pass, all] = await lines(locale, status);
    expect(purchase).toBe(LINES[locale][0]);
    expect(pass).toBe(LINES[locale][1]);
    expect(all).not.toContain('otro_estado');
  });
});
