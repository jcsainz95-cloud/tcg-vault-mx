import { describe, it, expect } from 'vitest';
import { adjustLinesToCaps, type CapLine } from './adjust-to-caps';

const line = (id: string, cardId: string, quantity: number): CapLine => ({ id, quantity, card: { id: cardId } });

describe('§FOTO-STOCK §7 · adjustLinesToCaps (M-3)', () => {
  it('sin cupos del servidor no recorta nada (antes de pulsar, caps = {})', () => {
    expect(adjustLinesToCaps([line('a', 'c1', 5)], {})).toEqual([]);
  });
  it('cupo 1: la línea de 3 baja a 1 (no se quita)', () => {
    expect(adjustLinesToCaps([line('a', 'c1', 3)], { c1: 1 })).toEqual([{ kind: 'set', id: 'a', quantity: 1 }]);
  });
  it('cupo 1 con una línea de 1: queda igual', () => {
    expect(adjustLinesToCaps([line('a', 'c1', 1)], { c1: 1 })).toEqual([]);
  });
  it('cupo 2 compartido entre dos versiones de la misma carta, en orden', () => {
    const ops = adjustLinesToCaps([line('a', 'c1', 1), line('b', 'c1', 3), line('z', 'c2', 4)], { c1: 2 });
    expect(ops).toEqual([{ kind: 'set', id: 'b', quantity: 1 }]);
  });
  it('cupo 1 con dos líneas: la segunda se quita', () => {
    expect(adjustLinesToCaps([line('a', 'c1', 1), line('b', 'c1', 2)], { c1: 1 })).toEqual([{ kind: 'remove', id: 'b' }]);
  });
  it('cupo 0 quita todas las líneas de la carta y no toca las demás', () => {
    expect(adjustLinesToCaps([line('a', 'c1', 2), line('z', 'c2', 2)], { c1: 0 })).toEqual([{ kind: 'remove', id: 'a' }]);
  });
  it('cupo mayor o igual a lo pedido no cambia nada', () => {
    expect(adjustLinesToCaps([line('a', 'c1', 2)], { c1: 2 })).toEqual([]);
    expect(adjustLinesToCaps([line('a', 'c1', 2)], { c1: 9 })).toEqual([]);
  });
});
