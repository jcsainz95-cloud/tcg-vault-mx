import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen, fireEvent } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { M5View } from './M5View';
import * as api from '@/lib/api';
import { mockAdminBuylistDTO as srv } from '@/lib/mock/fixtures';
import type { CardDTO, SellItemDTO } from '@/types/contract';

/**
 * §NO-LLEGO-APROBADA, regla 5 y NL-7: una carta ya devuelta al vendedor (`pickup.doneAt`) no pinta selector de versión ni
 * botones de decisión; una rechazada sin entregar sí.
 */
vi.mock('@/lib/role', () => ({
  useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }),
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
beforeEach(() => vi.restoreAllMocks());

const card: CardDTO = {
  id: 'c1', externalId: 'c1', name: 'Alakazam', number: '4', rarity: 'Rare', supertype: 'Pokémon', subtypes: [], setId: 'base1',
  setName: 'Base Set', setPtcgoCode: 'BS', imageSmallUrl: '', imageLargeUrl: '', availableFinishes: ['normal'],
};
const rejected: SellItemDTO = {
  id: 'it-1', card, productType: 'raw', finish: 'normal', quotedPriceCents: 10_000, itemStatus: 'rechazada', offerDecision: 'buy',
  rejectionCode: 'other',
  pickup: { method: 'in_person', chosenAt: '2026-09-05T00:00:00Z', doneAt: null, returnDeadlineAt: '2026-09-11T00:00:00Z', abandonDeadlineAt: '2026-10-04T00:00:00Z' },
};
const delivered: SellItemDTO = { ...rejected, pickup: { ...rejected.pickup!, doneAt: '2026-09-06T18:00:00Z' } };

async function open(item: SellItemDTO) {
  vi.spyOn(api, 'getAdminBuylist').mockResolvedValue({
    data: [srv({ id: 'sr-1', userId: 'u1', seller: { id: 'u1', name: 'V', email: 'v@example.com' }, status: 'verificacion', quotedTotalCents: 10_000,
      createdAt: '2026-09-01T00:00:00.000Z', receivedAt: '2026-09-02T00:00:00.000Z', verifiedAt: '2026-09-03T00:00:00.000Z',
      approvedTotalCents: null, offerSentAt: '2026-09-01T10:00:00.000Z', items: [item] })],
    page: 1, pageSize: 25, total: 1,
  });
  renderWithProviders(<M5View />, 'es');
  fireEvent.click(await screen.findByRole('tab', { name: /^Verificando/ }));
  await screen.findByTestId('m5-item-it-1');
}

describe('M5 · §NO-LLEGO-APROBADA NL-7', () => {
  it('fila ya entregada: dice «Entregada el …» y no pinta selector ni botones de decisión', async () => {
    await open(delivered);
    expect(screen.getByTestId('f2-pickup-state-it-1').textContent).toMatch(/^Entregada el /);
    expect(screen.queryByRole('group', { name: /Idioma recibido de/ })).toBeNull();
    for (const action of ['approve', 'reduce', 'reject', 'notreceived']) {
      expect(screen.queryByTestId(`f2-${action}-it-1`)).toBeNull();
    }
    expect(screen.queryByRole('button', { name: 'Ajustar' })).toBeNull();
  });

  it('rechazada sin entregar: conserva el selector y los botones de decisión', async () => {
    await open(rejected);
    expect(screen.getByRole('group', { name: /Idioma recibido de/ })).toBeInTheDocument();
    for (const action of ['approve', 'reject', 'notreceived']) {
      expect(screen.getByTestId(`f2-${action}-it-1`)).toBeInTheDocument();
    }
  });

  it('rechazada «No llegó» (sin recogida): conserva el selector y «Aprobar al pactado»', async () => {
    await open({ ...rejected, rejectionCode: 'not_received', pickup: null });
    expect(screen.getByRole('group', { name: /Idioma recibido de/ })).toBeInTheDocument();
    expect(screen.getByTestId('f2-approve-it-1')).toBeInTheDocument();
  });
});
