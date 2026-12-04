import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MostradorModeCard } from './MostradorModeCard';

vi.mock('next-intl', () => ({ useLocale: () => 'es' }));
const api = vi.hoisted(() => ({ get: vi.fn(), create: vi.fn(), revoke: vi.fn() }));
vi.mock('@/lib/card-show-admin-api', () => ({
  getMostradorLink: api.get,
  createMostradorLink: api.create,
  revokeMostradorLink: api.revoke,
}));

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MostradorModeCard />
    </QueryClientProvider>,
  );
}

describe('MostradorModeCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.get.mockResolvedValue({ active: false, expiresAt: null, createdAt: null });
  });

  it('encender muestra el enlace completo una vez, con aviso y caducidad', async () => {
    api.create.mockResolvedValue({ token: 'TOK123', expiresAt: '2026-12-07T05:59:59.000Z' });
    renderCard();
    await userEvent.click(await screen.findByRole('switch'));
    expect(await screen.findByTestId('mostrador-url')).toHaveTextContent(`${window.location.origin}/card-show/mostrador/TOK123`);
    expect(screen.getByText(/solo se muestra ahora/)).toBeInTheDocument();
    expect(screen.getByText(/Caduca el/)).toBeInTheDocument();
  });

  it('apagar pide confirmación y revoca', async () => {
    api.get.mockResolvedValue({ active: true, expiresAt: '2026-12-07T05:59:59.000Z', createdAt: '2026-12-04T10:00:00.000Z' });
    api.revoke.mockResolvedValue(undefined);
    renderCard();
    await userEvent.click(await screen.findByRole('switch'));
    expect(api.revoke).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    await vi.waitFor(() => expect(api.revoke).toHaveBeenCalledTimes(1));
  });
});
