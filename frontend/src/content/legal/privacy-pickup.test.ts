import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** §CONTACTO §3.5: el renglón de compra sin cuenta ya no dice «de envío» (el aviso solo existe en español). */
describe('aviso de privacidad · recoger en persona', () => {
  it('dice que la dirección también se pide si recoges en persona', () => {
    const src = readFileSync(join(__dirname, 'privacidad.es.ts'), 'utf8');
    expect(src).toContain(
      '**Si compras sin cuenta:** correo, nombre de quien recibe, teléfono y dirección (también si recoges en persona, para coordinar la entrega).',
    );
    expect(src).not.toContain('teléfono y dirección de envío.');
  });
});
