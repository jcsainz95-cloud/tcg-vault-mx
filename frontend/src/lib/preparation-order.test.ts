import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { codigoDe } from '@/test/strip-comments';
import { groupBySet, sortPreparationItems, sortPreparationOrders } from './preparation-order';
import type { Finish, PreparationItemDTO, PreparationOrderDTO } from '@/types/contract';

/**
 * §ORDEN-SET (`docs/API_CONTRACT_ORDEN_SET.md` §3, CA 1-5 y 10): cartas por set (más nuevo primero)
 * y por número; el cajón YA NO manda. Estas pruebas fallan con el orden viejo (por etiqueta de cajón).
 */
interface Opt {
  set?: string | null;
  date?: string | null;
  number?: string | null;
  name?: string;
  loc?: string | null;
  finish?: Finish;
  folio?: string;
  language?: string | null;
}
function item(id: string, o: Opt = {}): PreparationItemDTO {
  return {
    shipmentItemId: id,
    inventoryItemId: `inv-${id}`,
    folio: o.folio ?? `INV-${id}`,
    quantity: 1,
    card: {
      name: o.name ?? 'X',
      setName: o.set ? `Set ${o.set}` : null,
      finish: o.finish ?? 'normal',
      conditionLabel: 'NM',
      imageSmallUrl: null,
      setKey: o.set ?? null,
      setReleaseDate: o.date ?? null,
      number: o.number ?? null,
      language: o.language ?? null,
    },
    currentLocation: o.loc ? { kind: 'assigned', label: o.loc } : { kind: 'unassigned' },
  };
}
const ids = (xs: PreparationItemDTO[]) => xs.map((i) => i.shipmentItemId);

describe('§ORDEN-SET · cartas por set y número', () => {
  it('CA1: 3 sets salen del más nuevo al más viejo, y el cajón no los reordena', () => {
    const out = sortPreparationItems([
      item('viejo', { set: 'A', date: '2020/01/01', number: '1', loc: 'A01' }),
      item('nuevo', { set: 'C', date: '2025/05/05', number: '1', loc: 'Z99' }),
      item('medio', { set: 'B', date: '2022/02/02', number: '1', loc: null }),
    ]);
    expect(ids(out)).toEqual(['nuevo', 'medio', 'viejo']);
    expect(groupBySet(out).map((g) => g.key)).toEqual(['C', 'B', 'A']);
  });

  it('CA2: «2», «10», «100», «TG05», «TG12», «SV-P 003» en ese orden (numéricos antes que con prefijo)', () => {
    const nums = ['SV-P 003', 'TG12', '100', '2', 'TG05', '10'];
    const out = sortPreparationItems(nums.map((n) => item(n, { set: 'A', date: '2024/01/01', number: n })));
    expect(ids(out)).toEqual(['2', '10', '100', 'SV-P 003', 'TG05', 'TG12']);
  });

  it('CA3: mismo set y número ⇒ nombre, idioma, acabado, folio, id; dos pasadas idénticas', () => {
    const base = { set: 'A', date: '2024/01/01', number: '5' };
    const input = [
      item('f2', { ...base, folio: 'F2' }),
      item('f1', { ...base, folio: 'F1' }),
      item('holo', { ...base, finish: 'holofoil' }),
      item('rev', { ...base, finish: 'reverse_holo' }),
      item('en', { ...base, language: 'EN' }),
      item('es', { ...base, language: 'ES' }),
      item('b', { ...base, name: 'Bulbasaur' }),
      item('a', { ...base, name: 'Abra' }),
    ];
    const a = ids(sortPreparationItems(input));
    expect(a.slice(0, 2)).toEqual(['a', 'b']);
    expect(a.indexOf('en')).toBeLessThan(a.indexOf('es'));
    // acabado = cadena por unidades de código (contrato §3.3): 'holofoil' < 'reverse_holo'
    expect(a.indexOf('holo')).toBeLessThan(a.indexOf('rev'));
    expect(a.indexOf('f1')).toBeLessThan(a.indexOf('f2'));
    expect(ids(sortPreparationItems(input.slice().reverse()))).toEqual(a);
  });

  it('CA4/CA10: set sin fecha tras los fechados y antes de «Sin set»; campos ausentes ⇒ «Sin set»', () => {
    const out = sortPreparationItems([
      item('sinset', {}),
      item('sinfecha', { set: 'Q', date: null, number: '1' }),
      item('fechado', { set: 'A', date: '2019/01/01', number: '1' }),
    ]);
    expect(ids(out)).toEqual(['fechado', 'sinfecha', 'sinset']);
    const g = groupBySet(out);
    expect(g.map((x) => x.title)).toEqual(['Set A', 'Set Q', null]);
  });

  it('CA5: el cajón no altera el orden; «sin ubicar» va en su set. Sin número, al final del set', () => {
    const out = sortPreparationItems([
      item('b', { set: 'A', date: '2024/01/01', number: '2', loc: 'A01' }),
      item('sinnum', { set: 'A', date: '2024/01/01', number: null, name: 'Aaa', loc: 'A00' }),
      item('a', { set: 'A', date: '2024/01/01', number: '1', loc: null }),
    ]);
    expect(ids(out)).toEqual(['a', 'b', 'sinnum']);
  });

  it('número vacío o en blanco = sin número (al final del set); «007» antes que «7» por cadena (unidades de código)', () => {
    const base = { set: 'A', date: '2024/01/01' };
    const mk = (id: string, number: string) => {
      const it = item(id, { ...base, number });
      it.card.numberSort = number.trim() === '' ? 0 : 7;
      it.card.numberPrefix = '';
      return it;
    };
    expect(ids(sortPreparationItems([mk('blank', '  '), mk('z007', '007'), mk('n7', '7')]))).toEqual(['z007', 'n7', 'blank']);
  });

  it('guarda de residuo · sin `localeCompare`/`Intl.Collator` en el comparador', () => {
    const codigo = codigoDe(join(process.cwd(), 'src', 'lib', 'preparation-order.ts'));
    expect(codigo).toContain('compareBySetThenNumber');
    expect(codigo.split('\n').filter((l) => l.trim() !== '').length).toBeGreaterThan(20);
    expect(codigo).not.toMatch(/localeCompare|Intl\.Collator/);
  });
});

/**
 * ⭐ §M4-VAULT.3 (v1.79) — la cola MEZCLADA: `requestedAt` asc; EMPATE exacto ⇒ `ship` antes que
 * `vault`, y dentro de la misma cubeta por `shipmentId`/`placementId` en unidades de código. ⛔ El
 * empate no se deja al orden de llegada.
 */
describe('§M4-VAULT.3 · orden de la cola mezclada (envío + bóveda)', () => {
  const at = '2026-09-01T10:00:00Z';
  const ship = (id: string, requestedAt = at): PreparationOrderDTO => ({
    destination: 'ship',
    shipmentId: id,
    kind: 'vault_withdrawal',
    orderId: null,
    orderNumber: null,
    requestedAt,
    customer: { userId: null, email: null, lastName: null, fullName: null },
    shipTo: { recipientName: null, line1: 'x', city: 'x', state: 'x', postalCode: '1', country: 'MX', phone: '1' },
    preparation: { status: 'in_progress', refundPreviewCents: 0, total: 0, pending: 0, picked: 0, missing: 0, blocked: 0 },
    items: [],
  });
  const vault = (id: string, requestedAt = at): PreparationOrderDTO => ({
    destination: 'vault',
    placementId: id,
    orderId: 'o',
    orderNumber: null,
    requestedAt,
    customer: { userId: 'u', email: 'u@x', lastName: null, fullName: null },
    suggestedLocation: { source: 'none' },
    preparation: { status: 'in_progress', total: 0, pending: 0, picked: 0, missing: 0, blocked: 0 },
    items: [],
  });
  const ref = (o: PreparationOrderDTO) => (o.destination === 'ship' ? o.shipmentId : o.placementId);

  it('lo más viejo primero, sin importar la cubeta', () => {
    const out = sortPreparationOrders([ship('s1', '2026-09-03T00:00:00Z'), vault('v1', '2026-09-02T00:00:00Z')]);
    expect(out.map(ref)).toEqual(['v1', 's1']);
  });

  it('empate exacto: envío antes que bóveda, y dentro de cada cubeta por id en unidades de código', () => {
    const out = sortPreparationOrders([vault('vb'), vault('va'), ship('sb'), ship('sB'), ship('sa')]);
    // 'B' (0x42) < 'a' (0x61) < 'b' (0x62): unidades de código, no orden alfabético de locale.
    expect(out.map(ref)).toEqual(['sB', 'sa', 'sb', 'va', 'vb']);
  });
});
