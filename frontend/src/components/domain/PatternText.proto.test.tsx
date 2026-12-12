/** CF-11 / BALL-31: un código `constructor`, `toString` o `__proto__` nunca imprime una función ni un rótulo heredado. */
import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import { PatternBadge } from './PatternField';

describe('BALL-31 · rótulos por clave propia (Object.hasOwn)', () => {
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf'])('%s cae al texto del servidor (o al código), escapado', (code) => {
    renderWithIntl(<PatternBadge pattern={{ code, label: 'Otro <b>x</b>' }} />);
    const el = screen.getByTestId('pattern-badge');
    expect(el.textContent).toBe('Otro <b>x</b>');
    expect(el.innerHTML).not.toContain('<b>');
    expect(el.textContent).not.toMatch(/function|native code/);
  });
  it('sin `label`, muestra el código tal cual', () => {
    renderWithIntl(<PatternBadge pattern={{ code: 'constructor', label: '' }} />, 'en');
    expect(screen.getByTestId('pattern-badge').textContent).toBe('constructor');
  });
});
