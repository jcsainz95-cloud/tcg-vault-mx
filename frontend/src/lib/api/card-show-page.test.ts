import { afterEach, describe, expect, it, vi } from 'vitest';
import { assetUrl, CS_EMPTY_PAGE, fetchCardShowHeaderTab, parseCardShowPage, whatsappLabel } from './card-show-page';
import { RAW_AFTER, RAW_ON_SALE_SOON } from './card-show-page.fixtures';

describe('parseCardShowPage', () => {
  it('lee la forma del contrato sin inventar nada', () => {
    const p = parseCardShowPage(RAW_ON_SALE_SOON);
    expect(p.stage).toBe('on_sale');
    expect(p.headerTab).toBe(true);
    expect(p.contact).toEqual({ whatsapp: null, email: 'contacto@tcghunt.mx' });
    expect(p.event?.entry.priceCents).toBe(15000);
    expect(p.event?.tournaments.map((t) => t.left)).toEqual([6, 0, 'available']);
    expect(p.event?.venue.name).toBe('Expo Reforma');
    expect(p.sections.map((s) => s.id)).toHaveLength(7);
  });
  it('un precio ausente queda en null (nunca NaN) y basura devuelve la página neutra', () => {
    const p = parseCardShowPage({ ...RAW_ON_SALE_SOON, event: { ...RAW_ON_SALE_SOON.event, entry: { name: 'x' } } });
    expect(p.event?.entry.priceCents).toBeNull();
    expect(parseCardShowPage('nope')).toBe(CS_EMPTY_PAGE);
    expect(parseCardShowPage(null)).toBe(CS_EMPTY_PAGE);
  });
  it('un WhatsApp con formato inválido se descarta', () => {
    const p = parseCardShowPage({ ...RAW_ON_SALE_SOON, contact: { whatsapp: '5500000000', email: 'a@b.mx' } });
    expect(p.contact.whatsapp).toBeNull();
  });
  it('whatsappLabel da formato legible', () => expect(whatsappLabel('525512345678')).toBe('+52 55 1234 5678'));
  it('heroImageUrl y logoUrl relativos se completan con el origen de la API', () => {
    const p = parseCardShowPage(RAW_ON_SALE_SOON);
    expect(p.event?.heroImageUrl).toBe('http://localhost:3001/api/v1/card-show/images/hero-2027-02');
    expect(p.event?.partners[0].logoUrl).toBe('http://localhost:3001/api/v1/card-show/images/logo-jakomi');
    expect(assetUrl(null)).toBeNull();
  });
  it('recap: fechas como arreglo y ganadores con tournamentName', () => {
    const p = parseCardShowPage(RAW_AFTER);
    expect(p.recap?.dates).toEqual(['2027-02-13', '2027-02-14']);
    expect(p.recap?.winners[0].tournament).toBe('Pokémon TCG');
  });
});

describe('fetchCardShowHeaderTab', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('lee {headerTab} de /card-show/header', async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ headerTab: true }) });
    vi.stubGlobal('fetch', f);
    expect(await fetchCardShowHeaderTab()).toBe(true);
    expect(String(f.mock.calls[0][0])).toMatch(/\/card-show\/header$/);
  });
  it('error HTTP o de red ⇒ false', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));
    expect(await fetchCardShowHeaderTab()).toBe(false);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('net')));
    expect(await fetchCardShowHeaderTab()).toBe(false);
  });
});
