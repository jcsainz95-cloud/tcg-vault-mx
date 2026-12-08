import { describe, expect, it } from 'vitest';
import { CS_EMPTY_PAGE, parseCardShowPage, whatsappLabel } from './card-show-page';
import { RAW_ON_SALE_SOON } from './card-show-page.fixtures';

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
  it('un WhatsApp con formato inválido se descarta; venue puede venir como texto', () => {
    const p = parseCardShowPage({ ...RAW_ON_SALE_SOON, contact: { whatsapp: '5500000000', email: 'a@b.mx' }, event: { ...RAW_ON_SALE_SOON.event, venue: 'Expo' } });
    expect(p.contact.whatsapp).toBeNull();
    expect(p.event?.venue.name).toBe('Expo');
  });
  it('whatsappLabel da formato legible', () => expect(whatsappLabel('525512345678')).toBe('+52 55 1234 5678'));
});
