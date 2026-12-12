import { isVariantProductName, parsePatternSuffix } from '../src/common/variant-product';
import * as fs from 'fs';
import * as path from 'path';

/** BALL-1: reconocimiento genérico por nombre. */
describe('BALL-1 parsePatternSuffix', () => {
  it.each([
    ['Eevee (Poke Ball Pattern) 074/131', null], // número tras el paréntesis no es sufijo final
    ['Eevee (Poke Ball Pattern)', 'poke_ball'],
    ['Eevee (Master Ball Pattern)', 'master_ball'],
    ['Chikorita (Friend Ball)', 'friend_ball'],
    ['Chikorita (Love Ball)', 'love_ball'],
    ['Chikorita (Quick Ball)', 'quick_ball'],
    ['Chikorita (Dusk Ball)', 'dusk_ball'],
    ['Chikorita (Energy Symbol Pattern)', 'energy_symbol'],
    ['Chikorita (Great Ball Pattern)', 'great_ball'],
    ['Chikorita (Pokéball)', 'poke_ball'],
    ['Chikorita (Poké Ball Pattern)', 'poke_ball'],
    ['Ultra Ball', null],
    ['Poké Ball', null],
    ['Ultra Ball (Ball League)', null],
    ['Erika\'s Tangela - 007/217 (Energy Symbol Pattern)', 'energy_symbol'],
  ])('%s ⇒ %s', (name, code) => {
    expect(parsePatternSuffix(name)?.code ?? null).toBe(code);
  });

  it('nombre > 200 ⇒ no patrón (sin ReDoS)', () => {
    expect(parsePatternSuffix(`${'x'.repeat(200)} (Poke Ball Pattern)`)).toBeNull();
  });

  it('slug vacío o > 40 ⇒ other con el rótulo original', () => {
    expect(parsePatternSuffix('X (Pattern)')).toEqual({ code: 'other', label: 'Pattern' });
    const long = 'a'.repeat(45);
    expect(parsePatternSuffix(`X (${long} Ball)`)?.code).toBe('other');
  });

  it('el rótulo conserva el texto original', () => {
    expect(parsePatternSuffix('Eevee (Poke Ball Pattern)')?.label).toBe('Poke Ball Pattern');
  });

  it('coincide con isVariantProductName en todos los productos de los fixtures reales', () => {
    const dir = path.join(__dirname, 'fixtures', 'tcgcsv');
    for (const f of ['products-23821.json', 'products-24541.json', 'products-24325.json']) {
      for (const p of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).results as { name: string }[]) {
        if (parsePatternSuffix(p.name) != null) expect(isVariantProductName(p.name)).toBe(true);
      }
    }
  });
});
