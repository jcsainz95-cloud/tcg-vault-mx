import { describe, expect, it } from 'vitest';
import { normalizeNamePart, validateNamePart } from './validate';

/** §CONTACTO §2 (CT-14): los invisibles se BORRAN antes de validar y de guardar; lo que quede vacío falla como vacío. */
describe('validateNamePart · invisibles', () => {
  it.each([
    ['An\u200Ba', 'Ana'],
    ['Ana\uFE0F', 'Ana'],
    ['\u3164Ana', 'Ana'],
    ['An\u115Fa\u180B', 'Ana'],
    ['\uFEFFAna', 'Ana'],
  ])('%j ⇒ pasa y se manda %j', (raw, clean) => {
    expect(normalizeNamePart(raw)).toBe(clean);
    expect(validateNamePart(raw)).toBeNull();
  });
  it.each(['\u3164\u3164', '\u115F\u115F', '\u200B\uFE0F'])('solo invisibles %j ⇒ vacío', (raw) => {
    expect(normalizeNamePart(raw)).toBe('');
    expect(validateNamePart(raw)).toBe('empty');
  });
  it('lo que no es invisible sigue igual: bidi visible como control se borra y los símbolos se rechazan', () => {
    expect(validateNamePart('Ana2')).toBe('bad_chars');
    expect(validateNamePart('José María')).toBeNull();
    expect(validateNamePart("O'Ñú")).toBeNull();
  });
});
