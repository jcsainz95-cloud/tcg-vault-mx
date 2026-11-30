import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCostFloorCount } from './useCostFloorCount';
import * as cf from '@/lib/api/cost-floor';

/** PC-37: la insignia solo llama a `/count` (nunca al listado) y suma `blocked + blockedPieces`; `off` ⇒ 0. */
vi.mock('@/lib/role', () => ({ useRole: () => ({ isSuperAdmin: true }) }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ ready: true, user: { mustChangePassword: false } }) }));

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('useCostFloorCount (PC-37)', () => {
  beforeEach(() => vi.restoreAllMocks());

  it('suma blocked + blockedPieces y no toca el listado', async () => {
    const count = vi.spyOn(cf, 'getCostFloorCount').mockResolvedValue({ mode: 'on', blocked: 3, released: 1, blockedPieces: 4, releasedPieces: 0 });
    const list = vi.spyOn(cf, 'getCostFloorSkus');
    const { result } = renderHook(() => useCostFloorCount(), { wrapper });
    await waitFor(() => expect(result.current).toBe(7));
    expect(count).toHaveBeenCalledTimes(1);
    expect(list).not.toHaveBeenCalled();
  });

  it('modo off no alarma (0)', async () => {
    vi.spyOn(cf, 'getCostFloorCount').mockResolvedValue({ mode: 'off', blocked: 5, released: 0, blockedPieces: 0, releasedPieces: 0 });
    const { result } = renderHook(() => useCostFloorCount(), { wrapper });
    await waitFor(() => expect(result.current).toBe(0));
  });
});
