import { describe, it, expect } from 'vitest';
import {
  displayNamePart,
  fullNameOf,
  normalizeNamePart,
  validateFirstLast,
  validateNamePart,
} from './validate';

/** §NOMBRE-APELLIDO NA-1/NA-2 · el espejo local de `assertFirstLastName` (`API_CONTRACT_NOMBRE_APELLIDO.md` §2). */
describe('validateNamePart · rechazos de §2 (NA-1)', () => {
  it.each([
    ['jc_sainz95', 'bad_chars'],
    ['jcsainz95', 'bad_chars'],
    ['Juan2', 'bad_chars'],
    ['user@x', 'bad_chars'],
    ['a@b', 'bad_chars'],
    ['😀', 'bad_chars'],
    ['Ana.', 'bad_chars'],
    ['a', 'too_short'],
    ['', 'empty'],
    ['   ', 'empty'],
    ['aaaa', 'repeated'],
    ['xx', 'repeated'],
    ['Ñññ', 'repeated'],
    ['李李', 'repeated'],
    ['n\u0303n\u0303', 'repeated'],
    ['test', 'not_a_name'],
    ['Prueba', 'not_a_name'],
    ['ADMIN', 'not_a_name'],
    ['sin apellido', 'not_a_name'],
    ['x'.repeat(61), 'too_long'],
  ] as const)('«%s» ⇒ %s', (raw, reason) => {
    // «sin apellido» entra en la lista como `sinapellido`: el campo completo se compara sin espacios ni acentos.
    expect(validateNamePart(raw)).toBe(reason);
  });

  it('«Juan2» y «jcsainz95» NUNCA pasan (dígitos)', () => {
    expect(validateNamePart('Juan2')).not.toBeNull();
    expect(validateNamePart('jcsainz95')).not.toBeNull();
  });
});

describe('validateNamePart · aceptados de §2 (NA-2)', () => {
  it.each(['María José', 'de la Garza Pérez', "O'Neil", 'Núñez-Ruiz', 'Li', 'Ñandú', 'Müller', 'D’Angelo', '  Ana   Luisa  '])(
    '«%s» pasa',
    (raw) => {
      expect(validateNamePart(raw)).toBeNull();
    },
  );

  it('se guarda tal cual, con espacios colapsados y ’→\'', () => {
    expect(normalizeNamePart('  María   José ')).toBe('María José');
    expect(normalizeNamePart('D’Angelo')).toBe("D'Angelo");
    expect(validateFirstLast({ firstName: '  María   José ', lastName: ' de la Garza  Pérez ' }).value).toEqual({
      firstName: 'María José',
      lastName: 'de la Garza Pérez',
    });
  });
});

describe('validateFirstLast · regla 5 contra la cuenta', () => {
  it('«jcsainz» con jcsainz95@… ⇒ looks_like_username; «jc»+«sainz» ya no', () => {
    const e = { email: 'jcsainz95@gmail.com' };
    expect(validateFirstLast({ firstName: 'jcsainz', lastName: 'Pérez' }, e).errors.firstName).toBe('looks_like_username');
    expect(validateFirstLast({ firstName: 'jc', lastName: 'sainz' }, e).ok).toBe(true);
  });
  it('«Ana»/«López» con ana.lopez@ y analopez@ ⇒ aceptados', () => {
    for (const email of ['ana.lopez@x.mx', 'analopez@x.mx'])
      expect(validateFirstLast({ firstName: 'Ana', lastName: 'López' }, { email }).ok).toBe(true);
  });
  it('un campo igual a una parte local de ≥ 7 letras ⇒ looks_like_username', () => {
    const r = validateFirstLast({ firstName: 'Cardenas', lastName: 'Lopez' }, { email: 'cardenas@x.mx' });
    expect(r.errors.firstName).toBe('looks_like_username');
  });
  it('«Garcia» con garcia@… NO se rechaza (6 letras, solo un campo)', () => {
    expect(validateFirstLast({ firstName: 'Ana', lastName: 'Garcia' }, { email: 'garcia@x.mx' }).ok).toBe(true);
  });
  it('contra el usuario del equipo', () => {
    expect(validateFirstLast({ firstName: 'Luis', lastName: 'Pérez' }, { username: 'luis.p' }).ok).toBe(true);
    expect(validateFirstLast({ firstName: 'Luis', lastName: 'Pérezgil' }, { username: 'pérezgil' }).errors.lastName).toBe(
      'looks_like_username',
    );
  });
  it('sin cuenta (invitado / dirección) no hay regla 5', () => {
    expect(validateFirstLast({ firstName: 'jc', lastName: 'sainz' }).ok).toBe(true);
  });
});

describe('total de 120 caracteres (M-12)', () => {
  const sixty = 'a'.repeat(30) + 'b'.repeat(30);
  it('cada parte en 60 pero juntas > 120 ⇒ error en Apellidos', () => {
    const r = validateFirstLast({ firstName: sixty, lastName: sixty });
    expect(r.ok).toBe(false);
    expect(r.errors).toEqual({ lastName: 'too_long_total' });
  });
  it('justo 120 (con el espacio) pasa', () => {
    expect(validateFirstLast({ firstName: sixty, lastName: sixty.slice(1) }).ok).toBe(true);
  });
});

describe('presentación', () => {
  it('displayNamePart pone inicial mayúscula sin cambiar lo guardado', () => {
    expect(displayNamePart('maría josé')).toBe('María José');
    expect(displayNamePart("o'neil núñez-ruiz")).toBe("O'Neil Núñez-Ruiz");
  });
  it('fullNameOf prefiere la pareja y cae al name heredado', () => {
    expect(fullNameOf({ name: 'x', firstName: 'Ana', lastName: 'López' })).toBe('Ana López');
    expect(fullNameOf({ name: 'Ana López Ruiz', firstName: null, lastName: null })).toBe('Ana López Ruiz');
  });
});
