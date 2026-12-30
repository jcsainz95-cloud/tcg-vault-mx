/** §BALL-13 (paridad es/en de los 7 rótulos, código desconocido cae a `label`) y el campo de elección sin predeterminado. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import es from '../../../messages/es.json';
import en from '../../../messages/en.json';
import { PatternBadge, PatternField } from './PatternField';

const CODES = ['poke_ball', 'master_ball', 'friend_ball', 'love_ball', 'quick_ball', 'dusk_ball', 'energy_symbol'] as const;

describe('§BALL-13 · rótulos', () => {
  it('los 7 códigos tienen rótulo en es y en en (paridad de claves)', () => {
    const e = (es as { pattern: { label: Record<string, string> } }).pattern.label;
    const n = (en as { pattern: { label: Record<string, string> } }).pattern.label;
    expect(Object.keys(e).sort()).toEqual([...CODES].sort());
    expect(Object.keys(n).sort()).toEqual([...CODES].sort());
    expect(e.poke_ball).toBe('Poké Ball');
    expect(e.energy_symbol).toBe('Símbolo de Energía');
    expect(n.energy_symbol).toBe('Energy Symbol');
  });

  it.each([['es', 'Símbolo de Energía'], ['en', 'Energy Symbol']] as const)('%s: la insignia usa el rótulo por código', (locale, text) => {
    renderWithIntl(<PatternBadge pattern={{ code: 'energy_symbol', label: 'Energy Symbol Pattern' }} />, locale);
    expect(screen.getByTestId('pattern-badge').textContent).toBe(text);
  });

  it('un código sin rótulo cae al `label` del servidor', () => {
    renderWithIntl(<PatternBadge pattern={{ code: 'great_ball', label: 'Great Ball' }} />);
    expect(screen.getByTestId('pattern-badge').textContent).toBe('Great Ball');
  });
});

describe('§BALL-9 · PatternField', () => {
  const OPTS = [{ code: 'poke_ball', label: 'Poke Ball Pattern' }, { code: 'master_ball', label: 'Master Ball Pattern' }];

  it('sin predeterminado: arranca vacío, ofrece «Reverse normal» y pide elegir', () => {
    const onChange = vi.fn();
    renderWithIntl(<PatternField options={OPTS} value={undefined} onChange={onChange} showRequired />);
    const sel = screen.getByLabelText('Dibujo del reverso') as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(Array.from(sel.options).map((o) => o.textContent)).toEqual(['Elige el dibujo…', 'Reverse normal', 'Poké Ball', 'Master Ball']);
    expect(screen.getByText('Elige el dibujo del reverso antes de guardar.')).toBeTruthy();
    fireEvent.change(sel, { target: { value: 'master_ball' } });
    expect(onChange).toHaveBeenLastCalledWith('master_ball');
  });

  it('«Reverse normal» se manda como null explícito', () => {
    const onChange = vi.fn();
    renderWithIntl(<PatternField options={OPTS} value={undefined} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Dibujo del reverso'), { target: { value: '__normal__' } });
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it('en inglés los rótulos y el aviso salen en inglés', () => {
    renderWithIntl(<PatternField options={OPTS} value={undefined} onChange={() => {}} showRequired />, 'en');
    const sel = screen.getByLabelText('Back pattern') as HTMLSelectElement;
    expect(Array.from(sel.options).map((o) => o.textContent)).toEqual(['Choose the pattern…', 'Regular reverse', 'Poké Ball', 'Master Ball']);
  });
});
