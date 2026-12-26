import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockAnchorCents, mockNoAnchor, mockVersionsEvidence } from './evidence-mock';

/** §CONSOLAS-ANCLA: las perillas del simulador vienen APAGADAS y no existen fuera de un build de simulación. */
afterEach(() => {
  vi.unstubAllEnvs();
  window.localStorage.clear();
});

const versions = { combos: [], candidates: [] };

describe('perillas del simulador de §CONSOLAS-ANCLA', () => {
  it('sin perilla, el simulador responde como antes (mismo objeto)', () => {
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'true');
    expect(mockNoAnchor('c1')).toBe(false);
    expect(mockAnchorCents('c1', 100_000)).toBeNull();
    expect(mockVersionsEvidence('c1', versions, () => null)).toBe(versions);
  });

  it('con perilla: solo las cartas listadas, o todas con `*`', () => {
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'true');
    window.localStorage.setItem('tcg.mock.noAnchor', 'c1,c2');
    window.localStorage.setItem('tcg.mock.anchorCap', '*');
    expect([mockNoAnchor('c2'), mockNoAnchor('c3'), mockNoAnchor(undefined)]).toEqual([true, false, false]);
    expect(mockAnchorCents('c3', 100_000)).toBe(60_000);
  });

  it('fuera de un build de simulación la clave del navegador no hace nada', () => {
    vi.stubEnv('NEXT_PUBLIC_USE_MOCKS', 'false');
    window.localStorage.setItem('tcg.mock.noAnchor', '*');
    expect(mockNoAnchor('c1')).toBe(false);
  });
});
