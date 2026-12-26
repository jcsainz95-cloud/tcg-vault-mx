import { describe, it, expect } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import type { BuylistPatternDTO, BuylistStampDTO, SellItemDTO } from '@/types/contract';
import { SellerVersionOutcome } from './SellerVersionOutcome';

/**
 * §PATRON-COMPRA criterio 18 (regla 9) · el portal nombra lo declarado y lo recibido con patrón. Datos como los manda el
 * servidor (9d): el patrón en `pattern`/`receivedPattern` con `productId`, y `stamp`/`receivedStamp` en `null`.
 */
const POKE: BuylistPatternDTO = { productId: 610001, code: 'poke_ball', label: 'Poke Ball Pattern' };
const MASTER: BuylistPatternDTO = { productId: 610002, code: 'master_ball', label: 'Master Ball Pattern' };
const RARE: BuylistPatternDTO = { productId: 610003, code: 'sin_texto', label: 'Patrón Estrella' };
const PP: BuylistStampDTO = { productId: 648703, type: 'prize_pack', label: 'Prize Pack' };
const LG: BuylistStampDTO = { productId: 648704, type: 'league', label: 'Liga 2025' };

type Side = { stamp?: BuylistStampDTO; pattern?: BuylistPatternDTO };
const line = (d: Side, r: Side, o: Partial<SellItemDTO> = {}): SellItemDTO =>
  ({
    id: 'i1',
    card: { id: 'c', name: 'Carta' },
    itemStatus: 'recibida',
    language: 'en',
    stamp: d.stamp ?? null,
    pattern: d.pattern ?? null,
    receivedVersionSet: true,
    receivedLanguage: 'en',
    receivedStamp: r.stamp ?? null,
    receivedPattern: r.pattern ?? null,
    ...o,
  }) as SellItemDTO;

const arrived = (l: SellItemDTO, locale: 'es' | 'en' = 'es') => {
  const r = renderWithIntl(<SellerVersionOutcome line={l} />, locale);
  const text = screen.queryByTestId('seller-version-arrived-i1')?.textContent ?? null;
  r.unmount();
  return text;
};

describe('SellerVersionOutcome · §PATRON-COMPRA 18', () => {
  it.each([
    ['Poké Ball → Master Ball', { pattern: POKE }, { pattern: MASTER }, 'Master Ball', 'Poké Ball'],
    ['Master Ball → Poké Ball', { pattern: MASTER }, { pattern: POKE }, 'Poké Ball', 'Master Ball'],
    ['patrón → normal', { pattern: POKE }, {}, 'Normal', 'Poké Ball'],
    ['normal → patrón', {}, { pattern: MASTER }, 'Master Ball', 'Normal'],
    ['patrón sin texto propio: el `label` del servidor', { pattern: RARE }, { pattern: POKE }, 'Poké Ball', 'Patrón Estrella'],
  ])('%s, en es y en', (_n, d, r, got, said) => {
    expect(arrived(line(d, r))).toBe(`Llegó como Inglés · ${got}; declaraste Inglés · ${said}`);
    expect(arrived(line(d, r), 'en')).toBe(`Arrived as English · ${got}; you declared English · ${said}`);
  });

  it('el mismo patrón declarado y recibido: no pinta nada', () => {
    expect(arrived(line({ pattern: POKE }, { pattern: POKE }))).toBeNull();
  });

  it('baja pendiente: la frase del desenlace lleva los mismos dos nombres', () => {
    renderWithIntl(
      <SellerVersionOutcome
        line={line({ pattern: MASTER }, { pattern: POKE }, { revision: { state: 'pending', proposedCents: 5000, previousCents: 9000, proposedAt: null, expiresAt: null } })}
      />,
    );
    expect(screen.getByTestId('seller-version-outcome-i1')).toHaveTextContent('Carta llegó como Inglés · Poké Ball y declaraste Inglés · Master Ball');
  });

  it('9c · dos ligas del mismo idioma: tipo largo y rótulo, aunque los rótulos ya difirieran', () => {
    expect(arrived(line({ stamp: PP }, { stamp: LG }))).toBe(
      'Llegó como Inglés · De liga (promo de la Liga) · Liga 2025; declaraste Inglés · De liga (Prize Pack) · Prize Pack',
    );
  });

  it('9c · dos ligas sin nada que las distinga: cada lado suma su referencia; sin rótulo no se escribe ese tramo', () => {
    expect(arrived(line({ stamp: { ...PP, label: '' } }, { stamp: { ...PP, label: '', productId: 9 } }))).toBe(
      'Llegó como Inglés · De liga (Prize Pack) (ref. 9); declaraste Inglés · De liga (Prize Pack) (ref. 648703)',
    );
  });

  it('9c · dos patrones con igual rótulo: cada lado suma su referencia', () => {
    expect(arrived(line({ pattern: POKE }, { pattern: { ...POKE, productId: 9 } }), 'en')).toBe(
      'Arrived as English · Poké Ball (ref. 9); you declared English · Poké Ball (ref. 610001)',
    );
  });

  it('9c · sin empate (ligas en idiomas distintos) queda como siempre', () => {
    expect(arrived(line({ stamp: PP }, { stamp: LG }, { receivedLanguage: 'es' }))).toBe('Llegó como Español · Liga 2025; declaraste Inglés · Prize Pack');
  });
});
