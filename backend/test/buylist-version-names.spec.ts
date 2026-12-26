/** §PATRON-COMPRA 9a-9c — el nombre de cada versión en los correos de la compra, sin infraestructura. Propiedad: backend. */
import { BuyVersionSide, buyVersionNamesOf } from '../src/modules/buylist/buylist-version-names';

const pattern = (productId: number, code: string, label: string): BuyVersionSide => ({ language: 'en', productId, ref: { type: 'event_promo', label, pattern: { code, label, refFinish: 'holofoil' } } });
const normal = (productId: number | null, language: 'en' | 'es' = 'en'): BuyVersionSide => ({ language, productId, ref: null });

describe('§PATRON-COMPRA — buyVersionNamesOf', () => {
  it('patrón → patrón, en inglés y en español: cada uno con su rótulo de la tabla de correos', () => {
    const a = pattern(1, 'energy_symbol', 'Energy Symbol Pattern');
    const b = pattern(2, 'poke_ball', 'Poke Ball Pattern');
    expect(buyVersionNamesOf(a, b, 'es')).toEqual({ declared: 'Inglés · Símbolo de Energía', received: 'Inglés · Poké Ball' });
    expect(buyVersionNamesOf(a, b, 'en-US')).toEqual({ declared: 'English · Energy Symbol', received: 'English · Poké Ball' });
  });
  it('el mismo producto en los dos lados no es empate: sin referencia', () => {
    const a = pattern(1, 'poke_ball', 'Poke Ball Pattern');
    expect(buyVersionNamesOf(a, a, 'es')).toEqual({ declared: 'Inglés · Poké Ball', received: 'Inglés · Poké Ball' });
  });
  it('producto separado sin sufijo frente a la normal: solo el lado con producto suma la referencia', () => {
    expect(buyVersionNamesOf(normal(77), normal(null), 'es')).toEqual({ declared: 'Inglés (ref. 77)', received: 'Inglés' });
  });
  it('idiomas distintos ya distinguen: sin referencia', () => {
    expect(buyVersionNamesOf(normal(77), normal(null, 'es'), 'es')).toEqual({ declared: 'Inglés', received: 'Español' });
  });
});
