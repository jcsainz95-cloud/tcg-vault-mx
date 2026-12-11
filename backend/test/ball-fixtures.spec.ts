/** BALL-19: ids reales de TCGCSV (medidos 2026-12-11) y sin repetidos en los fixtures. */
import * as fs from 'fs';
import * as path from 'path';

const dir = path.join(__dirname, 'fixtures', 'tcgcsv');
const groups = JSON.parse(fs.readFileSync(path.join(dir, 'groups.json'), 'utf8')).results as Array<{ groupId: number; name: string }>;

describe('BALL-19 fixtures TCGCSV', () => {
  it('los groupId de groups.json no se repiten', () => {
    const ids = groups.map((g) => g.groupId);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('PRE = 23821, SV08 = 23651, SV07 = 23537', () => {
    const by = (n: string) => groups.find((g) => g.name.startsWith(n))?.groupId;
    expect(by('SV: Prismatic Evolutions')).toBe(23821);
    expect(by('SV08')).toBe(23651);
    expect(by('SV07')).toBe(23537);
  });
  it.each([
    ['products-23821.json', 23821],
    ['products-23651.json', 23651],
    ['products-24541.json', 24541],
    ['products-24325.json', 24325],
  ])('%s: todos sus productos pertenecen a su grupo', (file, gid) => {
    const r = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')).results as Array<{ groupId: number }>;
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((p) => p.groupId === gid)).toBe(true);
  });
});
