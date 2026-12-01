import { readFileSync } from 'fs';
import { join } from 'path';
import { compareBySetThenNumber } from '../src/common/set-order';

/** §ORDEN-SET CA 8 — vectores compartidos con el frontend (`test/fixtures/set-order-vectors.json`). */
interface Vec {
  id: string; folio: string; name: string; finish: string | null; language: string | null;
  setKey: string | null; setReleaseDate: string | null; number: string | null; numberSort: number | null; numberPrefix: string | null;
}
const file = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'set-order-vectors.json'), 'utf8')) as {
  cases: { name: string; items: Vec[]; expected: string[] }[];
};
const toOrderable = (v: Vec) => ({
  inventoryItemId: v.id,
  folio: v.folio,
  card: { name: v.name, finish: v.finish as string, setKey: v.setKey, setReleaseDate: v.setReleaseDate, number: v.number, numberSort: v.numberSort, numberPrefix: v.numberPrefix, language: v.language },
});

describe('§ORDEN-SET vectores compartidos', () => {
  it('hay al menos 12 casos (CA1-CA3 + 9 bordes)', () => expect(file.cases.length).toBeGreaterThanOrEqual(12));
  it.each(file.cases.map((c) => [c.name, c] as const))('%s', (_n, c) => {
    const xs = c.items.map(toOrderable);
    expect([...xs].sort(compareBySetThenNumber).map((x) => x.inventoryItemId)).toEqual(c.expected);
    expect([...xs].reverse().sort(compareBySetThenNumber).map((x) => x.inventoryItemId)).toEqual(c.expected);
  });
});
