import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mockMesaVersionAfterRevise } from './buylist-mesa-version-mock';
import type { SellItemDTO } from '@/types/contract';

/** §MESA-VERSION regla 5 en la tienda simulada: el monto tecleado se guarda como `version_mismatch` y conserva la nota. */
const line = (extra: Partial<SellItemDTO> = {}) =>
  ({ id: 'sri-cyc-1', revision: { state: 'pending', reasonCode: 'condition_mismatch', note: 'Nota de demostración' }, ...extra }) as SellItemDTO;

beforeEach(() => window.localStorage.setItem('tcg.mock.mesaVersion', '1'));
afterEach(() => window.localStorage.removeItem('tcg.mock.mesaVersion'));

describe('mock §MESA-VERSION · «Bajar precio» con monto tecleado', () => {
  it('primera propuesta: `version_mismatch` sea cual sea el motivo enviado, con la nota', () => {
    const item = line();
    mockMesaVersionAfterRevise(item, 3000, 'es');
    expect(item.revision).toMatchObject({ reasonCode: 'version_mismatch', note: 'Nota de demostración' });
  });

  it('re-proponer sin `received*` (versión ya guardada a mano): sigue `version_mismatch`', () => {
    const item = line();
    mockMesaVersionAfterRevise(item, 3000, 'es');
    item.revision = { ...item.revision!, reasonCode: 'condition_mismatch', note: null };
    mockMesaVersionAfterRevise(item, 2000, undefined);
    expect(item.revision).toMatchObject({ reasonCode: 'version_mismatch', note: null });
    expect(item.receivedBreakdown?.finalOfferCents).toBe(2000);
  });
});
