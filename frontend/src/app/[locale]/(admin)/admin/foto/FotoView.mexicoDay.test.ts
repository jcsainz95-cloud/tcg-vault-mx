import { describe, expect, it } from 'vitest';
import { mexicoDateKey } from './FotoView';

describe('§FOTO · pie «Hoy» en huso de México', () => {
  it('00:35 de México del 11 dic (06:35Z) sigue siendo 11; 23:30 MX del 10 dic (05:30Z del 11) es 10', () => {
    expect(mexicoDateKey(new Date('2026-12-11T06:35:00Z'))).toBe('2026-12-11');
    expect(mexicoDateKey(new Date('2026-12-11T05:30:00Z'))).toBe('2026-12-10');
    expect(mexicoDateKey(new Date('2026-12-11T05:59:59Z'))).toBe('2026-12-10');
    expect(mexicoDateKey(new Date('2026-12-11T06:00:00Z'))).toBe('2026-12-11');
  });
});
