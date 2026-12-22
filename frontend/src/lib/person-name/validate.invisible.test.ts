import { describe, expect, it } from 'vitest';
import { validateNamePart } from './validate';

/** §CONTACTO §2: un carácter invisible no es un nombre (`\p{L}` daría U+3164 y U+115F por letra). */
describe('validateNamePart · invisibles', () => {
  it.each(['ㅤㅤ', 'ᅟᅟ', 'An​a', 'An‮a', 'Anaﾠ'])('%j ⇒ bad_chars', (raw) => {
    expect(validateNamePart(raw)).toBe('bad_chars');
  });
  it('los nombres con acentos siguen pasando', () => {
    expect(validateNamePart('José María')).toBeNull();
    expect(validateNamePart("O'Ñú")).toBeNull();
  });
});
