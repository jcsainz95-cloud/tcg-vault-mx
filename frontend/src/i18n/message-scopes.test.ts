import { describe, expect, it } from 'vitest';
import { scopeMessages } from './message-scopes';

describe('ámbito de la portada', () => {
  const messages = { common: {}, sealed: { title: 'T', pageSuffix: ' — página {page}' }, admin: { x: 'y' } };
  it('no manda `sealed.pageSuffix` (solo servidor) pero sí el resto de `sealed`', () => {
    expect(scopeMessages(messages, 'home')).toEqual({ sealed: { title: 'T' } });
  });
  it('el ámbito storefront conserva el catálogo completo (menos admin y shell)', () => {
    expect(scopeMessages(messages, 'storefront')).toEqual({ sealed: messages.sealed });
  });
});
