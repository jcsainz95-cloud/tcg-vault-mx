/** §EVIDENCIA-L3 R7 — qué fila es «retirada» (`isRetiredRow`) y qué se registra de un error (`errorTag`). */
import { errorTag } from '../src/modules/pricing/error-tag';
import { isRetiredRow } from '../src/modules/pricing/retired-row';

describe('isRetiredRow', () => {
  const raw = { productType: 'raw' as const };
  const owner = { priceBasis: 'override' as const, fixedDisplayCents: null };

  it('solo una fila `priced` puede ser retirada', () => {
    expect((['priced', 'held', 'pending'] as const).map((status) => isRetiredRow(raw, { ...owner, status }, false))).toEqual([true, false, false]);
  });

  it('no lo es con precio fijo vigente, con mínimo del freno, sin base de dueño ni fuera de raw', () => {
    const row = { ...owner, status: 'priced' as const };
    expect([
      isRetiredRow(raw, row, true),
      isRetiredRow(raw, { ...row, fixedDisplayCents: 61_200 }, false),
      isRetiredRow(raw, { ...row, priceBasis: 'market' }, false),
      isRetiredRow(raw, { ...row, priceBasis: null }, false),
      isRetiredRow({ productType: 'sealed' }, row, false),
    ]).toEqual([false, false, false, false, false]);
  });
});

describe('errorTag', () => {
  it('clase y código de Prisma; nunca el mensaje', () => {
    const known = Object.assign(new Error('correo@cliente.example'), { code: 'P2021', meta: { table: 'x' } });
    const init = Object.assign(new Error('postgres://u:p@h'), { errorCode: 'P1001' });
    expect([errorTag(known), errorTag(init), errorTag(new TypeError('dato')), errorTag(Object.assign(new Error('x'), { code: 5 }))]).toEqual([
      'Error P2021', 'Error P1001', 'TypeError', 'Error',
    ]);
  });
});
