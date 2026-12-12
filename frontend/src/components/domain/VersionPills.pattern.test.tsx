/** §BALL-12 · el selector de versión de la ficha nombra la versión con patrón y muestra SU precio (del servidor). */
import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import type { VersionOptionDTO } from '@/types/contract';
import { isDefaultVersion, preselectVersionOption, versionRows } from '@/lib/version';
import { VersionPills } from './VersionPills';

const o = (optionKey: string, key: string, pattern: { code: string; label: string } | null, cents: number): VersionOptionDTO => ({
  optionKey,
  version: { key, language: 'en', stamp: null, pattern },
  finish: 'reverse_holo',
  finishLabel: 'reverse_holo',
  fromPriceCents: cents,
  stockCount: 1,
  representativeInventoryItemId: `inv-${optionKey}`,
});
const VERSIONS = [
  o('en', 'en', null, 1600),
  o('en.pb', 'en', { code: 'poke_ball', label: 'Poke Ball Pattern' }, 8220),
  o('en.mb', 'en', { code: 'master_ball', label: 'Master Ball Pattern' }, 31000),
];

describe('§BALL-12 · VersionPills con patrón', () => {
  it.each([['es', 'Poké Ball'], ['en', 'Poké Ball']] as const)('%s: una fila por versión, con rótulo y precio propios', (locale, name) => {
    renderWithIntl(<VersionPills versions={VERSIONS} selectedKey="en" onSelect={() => {}} />, locale);
    const labels = screen.getAllByTestId('version-row-label').map((n) => n.textContent ?? '');
    expect(labels.some((l) => l.startsWith(name))).toBe(true);
    expect(labels.some((l) => l.startsWith('Master Ball'))).toBe(true);
    const pills = screen.getAllByTestId('version-pill');
    expect(pills).toHaveLength(3);
    expect(pills[1].getAttribute('aria-label')).toContain('$82.20');
  });

  it('cada patrón es su propia fila (no se funden con la base) y la preselección nunca es un patrón', () => {
    expect(versionRows(VERSIONS).map((r) => r.id)).toEqual(['base', 'pattern:poke_ball:reverse_holo', 'pattern:master_ball:reverse_holo']);
    expect(preselectVersionOption([VERSIONS[1], VERSIONS[0]], null)?.optionKey).toBe('en');
    expect(isDefaultVersion({ language: 'en', stamp: null, pattern: { code: 'poke_ball' } })).toBe(false);
    expect(isDefaultVersion({ language: 'en', stamp: null })).toBe(true);
  });
});
