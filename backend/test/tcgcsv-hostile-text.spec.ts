/**
 * §MOTOR-CARTAS lote 1 · C19 — el texto de TCGCSV es entrada hostil: cada campo al tope y 10 veces sobre el tope, con patrones
 * repetitivos, se procesa en menos de 1 s y sin que nada hostil llegue a las expresiones ni a la base.
 */
import { TcgcsvCatalogClient } from '../src/modules/pricing/providers/tcgcsv-singles.provider';
import { abilityNamesOf, attackNameOf, catalogCardName, contentKeyFromProduct, plainCardText, printedTotalOf, subtypesOf } from '../src/modules/catalog/tcgcsv-expansion';
import { cardNameFromProduct } from '../src/modules/catalog/catalog-identity';
import { parseTcgcsvCardName, stripProductNameSuffixes } from '../src/modules/catalog/tcgcsv-card-name';

const client = new TcgcsvCatalogClient();
const respond = (results: unknown[]): void => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ success: true, results }), { status: 200 }) as never);
};
afterEach(() => jest.restoreAllMocks());

const fill = (unit: string, n: number): string => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
const PATTERNS = ['<strong>Ability ', ' ', '<', '<br ', '[', '( ', ' - 1', '&a', '&#', '{{e}}', '<strong>Poké-Power:', '\t\n'];
const ext = (fields: Record<string, string>) => Object.entries(fields).map(([name, value]) => ({ name, value }));

/** Una habilidad sin cerrar seguida de relleno: el caso que más caro sale a una expresión con cuantificadores que compiten. */
const OPEN_ABILITY = (n: number): string => `<strong>Ability${' '.repeat(n)}<b>`;

describe('§MOTOR-CARTAS C19 — texto hostil', () => {
  it.each([1, 10])('campos a %i veces su tope: extraer y derivar tarda < 1 s', async (times) => {
    const products = PATTERNS.flatMap((p, i) => [
      {
        productId: 1000 + i,
        name: fill(p, 200 * times),
        extendedData: ext({
          Number: fill(p, 200 * times),
          Rarity: fill(p, 200 * times),
          'Card Type': fill(p, 200 * times),
          Stage: fill(p, 200 * times),
          HP: '60',
          CardText: fill(p, 8_000 * times),
          'Attack 1': fill(p, 2_000 * times),
        }),
      },
      { productId: 2000 + i, name: `Carta ${i}`, extendedData: ext({ Number: `${i + 1}/100`, HP: '60', CardText: OPEN_ABILITY(8_000 * times - 30), 'Attack 1': `[G] Golpe${' '.repeat(2_000 * times - 20)}` }) },
    ]);
    respond(products);
    const started = Date.now();
    for (const p of await client.getCardProducts(1)) {
      const name = catalogCardName(cardNameFromProduct(p.name, p.number), p.cardType);
      parseTcgcsvCardName(p.name, p.number);
      stripProductNameSuffixes(p.name);
      subtypesOf(p, name);
      contentKeyFromProduct(p, name || 'x');
      abilityNamesOf(p.cardText ?? '');
      (p.attacks ?? []).forEach(attackNameOf);
      plainCardText(p.cardText ?? '');
    }
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('lo que excede su tope descarta el producto (nombre, número, rareza) o se ignora (texto largo ⇒ sin `contentKey`)', async () => {
    const long = 'x'.repeat(201);
    respond([
      { productId: 1, name: long, extendedData: ext({ Number: '1' }) },
      { productId: 2, name: 'B', extendedData: ext({ Number: long }) },
      { productId: 3, name: 'C', extendedData: ext({ Number: '3', Rarity: long }) },
      { productId: 4, name: 'D', extendedData: ext({ Number: '4', HP: '60', 'Attack 1': '[G] Golpe', CardText: 'y'.repeat(8_001) }) },
      { productId: 5, name: 'E', extendedData: ext({ Number: '5', 'Card Type': long }) },
    ]);
    const out = await client.getCardProducts(1);
    expect(out.map((p) => [p.productId, p.reject ?? null, p.name])).toEqual([
      [1, 'field_too_long', ''],
      [2, 'field_too_long', ''],
      [3, 'field_too_long', ''],
      [4, null, 'D'],
      [5, null, 'E'],
    ]);
    expect([out[3].textTooLong, out[3].cardText, contentKeyFromProduct(out[3], 'D')]).toEqual([true, undefined, null]);
    expect([out[4].cardType, out[4].textTooLong]).toEqual([undefined, true]);
  });

  it('byte nulo y controles, ids y números no representables: nada de eso llega a la base', async () => {
    const products = [
      { productId: 1, name: 'A\u0000B', extendedData: ext({ Number: '1' }) },
      { productId: 2, name: 'B', extendedData: ext({ Number: '2\u0000' }) },
      { productId: 3, name: 'C', extendedData: ext({ Number: '99999999999999/100' }) },
      { productId: 4, name: 'D', extendedData: ext({ Number: '4', Rarity: 'Rare\u0000', Stage: 'Basic\u0000', HP: '60' }) },
      { productId: 99_999_999_999, name: 'E', extendedData: ext({ Number: '5' }) },
    ];
    respond(products);
    const out = await client.getCardProducts(1);
    expect(out.map((p) => [p.productId, p.reject ?? null])).toEqual([[1, 'invalid_text'], [2, 'invalid_text'], [3, 'number_out_of_range'], [4, null]]);
    expect(JSON.stringify(out)).not.toContain('\\u0000');
    respond(products);
    expect((await client.getProducts(1)).map((p) => p.productId)).toEqual([4]);
    respond([{ groupId: 1, name: 'ME9: Con\u0000Nulo', abbreviation: 'A\u0000', publishedOn: 'x'.repeat(500) }, { groupId: 2, name: 'N'.repeat(201) }, { groupId: 99_999_999_999, name: 'Fuera' }]);
    const groups = await client.listGroups();
    expect(groups.map((g) => [g.groupId, g.nameInvalid ?? false, g.nameTooLong ?? false, g.abbreviation ?? null, g.publishedOn ?? null])).toEqual([
      [1, true, false, null, null],
      [2, true, true, null, null],
    ]);
    expect(groups[0].name).toBe('ME9: Con Nulo');
  });

  it('un denominador «/999…» no cabe en `printedTotal` y no cuenta', () => {
    expect(printedTotalOf(['1/99999999999999999999', '2/99999999999999999999', '3/100'])).toBe(100);
    expect(printedTotalOf(['1/99999999999999999999'])).toBeNull();
  });
});
