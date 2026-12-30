/** §BALL-ASC · M1: el cajón de una carta con casilla «Reverse · patrón» recibe `availableFinishes` + `reverse_holo`. */
import { describe, it, expect, vi } from 'vitest';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import type { MasterSetCardCellDTO, MasterSetVariantDTO } from '@/types/contract';
import { M1View } from './M1View';

const cell = vi.hoisted(() => ({
  cardId: 'asc-1',
  number: '1',
  name: "Erika's Oddish",
  availableFinishes: ['holofoil'],
  countsByFinish: [],
  totalCount: 0,
  isSecretRare: false,
  expectedVariantCount: 1,
  coveredVariantCount: 0,
  variants: [],
  patternReverseOnly: true,
}));
vi.mock('@/components/master-set/MasterSetPanel', () => ({
  MasterSetPanel: ({ onOpenVariant }: { onOpenVariant: (c: MasterSetCardCellDTO, v: MasterSetVariantDTO) => void }) => (
    <button onClick={() => onOpenVariant(cell as unknown as MasterSetCardCellDTO, { finish: 'reverse_holo', count: 0, covered: false })}>
      abrir
    </button>
  ),
}));
vi.mock('./VariantDrawer', () => ({
  VariantDrawer: (p: { finish: string; cardFinishes?: string[] }) => (
    <p data-testid="drawer">
      {p.finish}|{p.cardFinishes?.join(',')}
    </p>
  ),
}));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => {} }),
  usePathname: () => '/admin/m1',
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a href="#">{children}</a>,
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  usePathname: () => '/admin/m1',
}));

describe('§BALL-ASC · cajón desde la casilla de patrón', () => {
  it('abre con finish=reverse_holo y cardFinishes con la casilla de patrón', () => {
    renderWithProviders(<M1View />, 'es');
    fireEvent.click(screen.getByRole('button', { name: 'abrir' }));
    expect(screen.getByTestId('drawer').textContent).toBe('reverse_holo|holofoil,reverse_holo');
  });
});
