import {
  assertFirstLastName,
  assertRecipientFirstLast,
  isNameRequired,
  nameSuggestionFor,
  assertLegacyNameUsable,
} from '../src/modules/users/person-name';
import { NameRequiredGuard } from '../src/common/guards/name-required.guard';
import { RequireName } from '../src/common/decorators/require-name.decorator';
import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';

const reasonOf = (f: () => unknown) => {
  try {
    f();
  } catch (e: any) {
    return { code: e.response?.code, ...e.response?.details };
  }
  return null;
};

describe('assertFirstLastName (§NOMBRE-APELLIDO §2, NA-1/NA-2)', () => {
  it.each([
    ['María José', 'Pérez'],
    ['Ana', 'de la Garza Pérez'],
    ['Sean', "O'Neil"],
    ['Luis', 'Núñez-Ruiz'],
    ['Li', 'Wu'],
    ['Ana', "D’Angelo"],
  ])('acepta «%s» «%s»', (f, l) => {
    const r = assertFirstLastName(f, l, { account: { email: 'x1y2@correo.mx' } });
    expect(r.name).toBe(`${f} ${l}`.replace('’', "'"));
  });

  it('guarda tal cual con espacios colapsados', () => {
    expect(assertFirstLastName('  María   José ', ' de la  Garza  Pérez ')).toEqual({
      firstName: 'María José',
      lastName: 'de la Garza Pérez',
      name: 'María José de la Garza Pérez',
    });
  });

  it.each([
    ['jc_sainz95', 'Sainz', 'firstName', 'bad_chars'],
    ['jcsainz95', 'Sainz', 'firstName', 'bad_chars'],
    ['Juan2', 'Sainz', 'firstName', 'bad_chars'],
    ['a', 'Sainz', 'firstName', 'too_short'],
    ['aaaa', 'Sainz', 'firstName', 'repeated'],
    ['xx', 'Sainz', 'firstName', 'repeated'],
    ['test', 'Sainz', 'firstName', 'not_a_name'],
    ['Juan', 'Prueba', 'lastName', 'not_a_name'],
    ['😀', 'Sainz', 'firstName', 'bad_chars'],
    ['user@x', 'Sainz', 'firstName', 'bad_chars'],
    ['Juan', 'a@b', 'lastName', 'bad_chars'],
    ['Juan', 'x'.repeat(61), 'lastName', 'too_long'],
    ['', 'Sainz', 'firstName', 'too_short'],
    [undefined, 'Sainz', 'firstName', 'too_short'],
    [42, 'Sainz', 'firstName', 'too_short'],
  ])('rechaza «%s» «%s» ⇒ 400 {field:%s, reason:%s}', (f, l, field, reason) => {
    expect(reasonOf(() => assertFirstLastName(f, l))).toEqual({ code: 'VALIDATION_ERROR', field, reason });
  });

  it('regla 5: un campo individual igual a la parte local (>= 7 letras, sin separadores) ⇒ looks_like_username', () => {
    expect(reasonOf(() => assertFirstLastName('jcsainz', 'Rivas', { account: { email: 'jcsainz95@x.mx' } }))).toEqual({
      code: 'VALIDATION_ERROR',
      field: 'firstName',
      reason: 'looks_like_username',
    });
    expect(reasonOf(() => assertFirstLastName('Juan', 'jcsainzxx', { account: { email: 'jcsainzxx@x.mx' } }))).toMatchObject({ field: 'lastName', reason: 'looks_like_username' });
  });

  it('regla 5: ya NO se compara firstName+lastName concatenados (jc + sainz con jcsainz95@ ⇒ aceptado)', () => {
    expect(assertFirstLastName('jc', 'sainz', { account: { email: 'jcsainz95@x.mx' } }).name).toBe('jc sainz');
  });

  it.each(['ana.lopez@x.mx', 'analopez@x.mx'])('regla 5: «Ana»/«López» con %s ⇒ aceptados', (email) => {
    expect(assertFirstLastName('Ana', 'López', { account: { email } }).name).toBe('Ana López');
  });

  it('regla 5: «Garcia» con garcia@ NO se rechaza (parte local < 7 letras)', () => {
    expect(assertFirstLastName('Ana', 'Garcia', { account: { email: 'garcia@x.mx' } }).name).toBe('Ana Garcia');
  });

  it('regla 5: parte local con separador no se compara (carlos.mendez ⇒ «carlosmendez» como campo se acepta)', () => {
    expect(assertFirstLastName('Carlos', 'Mendez', { account: { username: 'carlos.mendez' } }).name).toBe('Carlos Mendez');
    expect(assertFirstLastName('Carlosmendez', 'Ruiz', { account: { username: 'carlos.mendez' } }).firstName).toBe('Carlosmendez');
  });

  it('regla 5 también contra el username del staff (sin separadores)', () => {
    expect(reasonOf(() => assertFirstLastName('Carlosmendez', 'Ruiz', { account: { username: 'carlosmendez' } }))).toMatchObject({ field: 'firstName', reason: 'looks_like_username' });
  });

  it('§6 dirección/invitado: solo reglas 1–4, details.field recipient*; une recipientName', () => {
    expect(assertRecipientFirstLast('Ana', 'Pérez')).toEqual({ recipientName: 'Ana Pérez' });
    expect(reasonOf(() => assertRecipientFirstLast('Ana', 'x1'))).toEqual({ code: 'VALIDATION_ERROR', field: 'recipientLastName', reason: 'bad_chars' });
    expect(reasonOf(() => assertRecipientFirstLast('', 'Pérez'))).toMatchObject({ field: 'recipientFirstName' });
  });
});

describe('nameRequired / nameSuggestion (NA-4, NA-5)', () => {
  it('NA-4: name «jcsainz» sin firstName ⇒ requerido y SIN sugerencia (parece username)', () => {
    const u = { name: 'jcsainz', nameSource: 'user', email: 'jcsainz95@x.mx', role: 'customer' };
    expect(isNameRequired(u)).toBe(true);
    expect(nameSuggestionFor(u)).toBeNull();
  });
  it('NA-5: «Ana López Ruiz» sin firstName ⇒ sugerencia {Ana, López Ruiz}', () => {
    const u = { name: 'Ana López Ruiz', nameSource: 'user', email: 'ana@x.mx', role: 'customer' };
    expect(isNameRequired(u)).toBe(true);
    expect(nameSuggestionFor(u)).toEqual({ firstName: 'Ana', lastName: 'López Ruiz' });
  });
  it('nameSource derived ⇒ sin sugerencia', () => {
    expect(nameSuggestionFor({ name: 'Ana López', nameSource: 'derived', email: 'q@x.mx', role: 'customer' })).toBeNull();
  });
  it('completo y válido ⇒ no requerido, sin sugerencia; staff nunca requerido', () => {
    const ok = { firstName: 'Ana', lastName: 'López', name: 'Ana López', email: 'zz@x.mx', role: 'customer' };
    expect(isNameRequired(ok)).toBe(false);
    expect(nameSuggestionFor(ok)).toBeNull();
    expect(isNameRequired({ name: 'x', role: 'super_admin', username: 'admin' })).toBe(false);
  });
  it('firstName/lastName guardados pero que fallan la política contra el correo ⇒ se reevalúa sola', () => {
    expect(isNameRequired({ firstName: 'jcsainz', lastName: 'Rivas', email: 'jcsainz95@x.mx', role: 'customer' })).toBe(true);
  });
});

describe('NameRequiredGuard (NA-4)', () => {
  class Plain { handler() {} }
  class Gated { @RequireName() handler() {} }
  const ctx = (cls: new () => { handler(): void }, user: unknown) =>
    ({ getHandler: () => cls.prototype.handler, getClass: () => cls, switchToHttp: () => ({ getRequest: () => ({ user }) }) }) as unknown as ExecutionContext;
  const guard = new NameRequiredGuard(new Reflector());
  const customer = { role: 'customer', dbEmail: 'jcsainz95@x.mx', email: 'jcsainz95@x.mx' };

  it('sin @RequireName ⇒ pasa', () => expect(guard.canActivate(ctx(Plain, { ...customer }))).toBe(true));
  it('cliente sin nombre/apellidos ⇒ 422 NAME_REQUIRED details.field=firstName', () => {
    expect(reasonOf(() => guard.canActivate(ctx(Gated, { ...customer })))).toEqual({ code: 'NAME_REQUIRED', field: 'firstName' });
  });
  it('cliente completo ⇒ pasa; staff ⇒ pasa; sin usuario ⇒ 401', () => {
    expect(guard.canActivate(ctx(Gated, { ...customer, firstName: 'Juan', lastName: 'Sainz' }))).toBe(true);
    expect(guard.canActivate(ctx(Gated, { role: 'super_admin' }))).toBe(true);
    expect(() => guard.canActivate(ctx(Gated, undefined))).toThrow();
  });
});

describe('I-1 / NA-S1 / NA-S3', () => {
  it('I-1: letras Unicode cuentan (\\p{L}): «李明» válido, longitud mínima 2 caracteres y 2 letras, «李李» ⇒ repeated', () => {
    expect(assertFirstLastName('李明', '王芳').firstName).toBe('李明');
    expect(reasonOf(() => assertFirstLastName('李', '王芳'))).toMatchObject({ field: 'firstName', reason: 'too_short' });
    expect(reasonOf(() => assertFirstLastName('李李', '王芳'))).toMatchObject({ reason: 'repeated' });
  });
  it('NA-S1: «José» en NFD se guarda en NFC', () => {
    const r = assertFirstLastName('Jose\u0301', 'Pe\u0301rez');
    expect(r.firstName).toBe('José'.normalize('NFC'));
    expect(r.firstName.length).toBe(4);
    expect(r.lastName).toBe('Pérez'.normalize('NFC'));
  });
  it('NA-S3: name suelto con cuenta que ya tiene el par ⇒ use_first_last; sin par ⇒ aplica §2', () => {
    expect(reasonOf(() => assertLegacyNameUsable('Ana López', { firstName: 'Ana', lastName: 'López' }))).toMatchObject({ reason: 'use_first_last' });
    expect(reasonOf(() => assertLegacyNameUsable('Ana', {}))).toMatchObject({ reason: 'use_first_last' });
    expect(reasonOf(() => assertLegacyNameUsable('Ana x1', {}))).toMatchObject({ reason: 'bad_chars' });
    expect(() => assertLegacyNameUsable('Ana López', {})).not.toThrow();
  });
});
