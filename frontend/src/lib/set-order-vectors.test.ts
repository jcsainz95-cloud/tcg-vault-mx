import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sortPreparationItems, type SetOrderable } from '@/lib/preparation-order';
import type { Finish } from '@/types/contract';

/**
 * §ORDEN-SET CA 8: vectores compartidos con el servidor (`backend/test/fixtures/set-order-vectors.json`,
 * los escribe backend; allí se prueba el comparador del servidor). Mismo archivo, dos comparadores: si divergen,
 * una de las dos pruebas se pone roja. Si el archivo no está, la prueba se omite (no hay nada que comparar).
 */
const FILE = join(__dirname, '../../../backend/test/fixtures/set-order-vectors.json');

interface VItem {
  id: string;
  folio: string;
  name: string;
  finish: string | null;
  language: string | null;
  setKey: string | null;
  setReleaseDate: string | null;
  number: string | null;
  numberSort: number | null;
  numberPrefix: string | null;
}
interface VCase {
  name: string;
  items: VItem[];
  expected: string[];
}

const toOrderable = (v: VItem): SetOrderable => ({
  inventoryItemId: v.id,
  folio: v.folio,
  card: {
    name: v.name,
    finish: v.finish as Finish | null,
    language: v.language,
    setKey: v.setKey,
    setReleaseDate: v.setReleaseDate,
    number: v.number,
    numberSort: v.numberSort,
    numberPrefix: v.numberPrefix,
  },
});

describe.skipIf(!existsSync(FILE))('§ORDEN-SET vectores compartidos con el servidor', () => {
  const cases: VCase[] = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as { cases: VCase[] }).cases : [];
  it('el archivo trae casos', () => {
    expect(cases.length).toBeGreaterThan(0);
  });
  for (const c of cases) {
    it(`${c.name}: orden esperado, también con la entrada al revés`, () => {
      const items = c.items.map(toOrderable);
      expect(sortPreparationItems(items).map((i) => i.inventoryItemId)).toEqual(c.expected);
      expect(sortPreparationItems(items.slice().reverse()).map((i) => i.inventoryItemId)).toEqual(c.expected);
    });
  }
});
