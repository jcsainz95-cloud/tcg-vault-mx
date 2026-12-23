import { describe, expect, it } from 'vitest';
import { pickupMailto } from './PickupNoData';

/** §CONTACTO CT-16 (CT-S5): el correo va codificado; nada de él puede añadir parámetros al `mailto:`. */
describe('pickupMailto', () => {
  it('un correo con `?bcc=` no añade parámetros', () => {
    const href = pickupMailto('a?bcc=x@dominio.com', 'Pedido 1');
    const url = new URL(href);
    expect([...url.searchParams.keys()]).toEqual(['subject']);
    expect(href).toBe('mailto:a%3Fbcc%3Dx@dominio.com?subject=Pedido%201');
  });
  it('`&`, `#` y `%` también quedan codificados', () => {
    expect(pickupMailto('a&cc=b#c%@dominio.com', 's')).toBe('mailto:a%26cc%3Db%23c%25@dominio.com?subject=s');
  });
  it('un correo normal se lee igual', () => {
    expect(pickupMailto('recoge@example.com', 's')).toBe('mailto:recoge@example.com?subject=s');
  });
});
