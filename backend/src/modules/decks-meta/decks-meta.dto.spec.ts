import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PasteDeckDto } from './decks-meta.controller';

/** §PEGAR-LISTA 4.3: más de 20 000 caracteres ⇒ 400 (lo decide la validación del cuerpo, antes del parser). */
describe('PasteDeckDto — tope del texto pegado', () => {
  const errors = (text: unknown) => validateSync(plainToInstance(PasteDeckDto, { text })).map((e) => e.property);

  it('20 000 caracteres pasan', () => {
    expect(errors('a'.repeat(20_000))).toEqual([]);
  });

  it.each([['20 001 caracteres', 'a'.repeat(20_001)], ['sin texto', undefined], ['no es cadena', 5]])(
    '%s ⇒ inválido',
    (_name, text) => {
      expect(errors(text)).toEqual(['text']);
    },
  );
});
