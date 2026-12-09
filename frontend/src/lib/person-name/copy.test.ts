import { describe, it, expect } from 'vitest';
import es from './messages.es.json';
import en from './messages.en.json';
import { nameCopyFor, nameErrorText } from './copy';

function keysOf(o: unknown, p = ''): string[] {
  return o && typeof o === 'object'
    ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keysOf(v, p ? `${p}.${k}` : k))
    : [p];
}

describe('textos del nombre y apellidos (es/en)', () => {
  it('paridad es/en: mismas claves', () => {
    expect(keysOf(es).sort()).toEqual(keysOf(en).sort());
  });
  it('ningún mensaje de error es «inválido» a secas ni vacío', () => {
    for (const copy of [es, en]) {
      for (const f of ['firstName', 'lastName'] as const) {
        for (const [reason, text] of Object.entries(copy.errors[f])) {
          expect(text.length, `${f}.${reason}`).toBeGreaterThan(12);
          expect(text).not.toMatch(/^(inv[aá]lid|invalid)\.?$/i);
        }
      }
    }
  });
  it('un motivo desconocido del servidor cae al texto genérico amable', () => {
    expect(nameErrorText(nameCopyFor('es'), 'firstName', 'algo_nuevo')).toBe(es.errors.generic);
    expect(nameErrorText(nameCopyFor('en'), 'lastName', undefined)).toBe(en.errors.generic);
  });
  it('los mensajes de la historia: «Escribe tu apellido» y «Solo letras, sin números, @ ni _»', () => {
    expect(es.errors.lastName.empty).toBe('Escribe tu apellido');
    expect(es.errors.firstName.bad_chars).toBe('Solo letras, sin números, @ ni _');
  });
});
