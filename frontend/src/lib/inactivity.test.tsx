import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { InactivityProvider, INACTIVITY_LOGOUT_MS } from './inactivity';
import { pingActivity, useKeepSessionAlive } from './keep-alive';
import { getStoredUser, setStoredUser } from '@/lib/session';
import { getRefreshToken, getToken, setRefreshToken, setToken } from '@/lib/api-client';
import type { UserDTO } from '@/types/contract';

const replace = vi.fn();
vi.mock('@/i18n/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/',
}));

// El cierre por inactividad es SOLO local: nunca debe llamar al logout global (`@/lib/api`) ni a la red.
const logout = vi.fn(() => Promise.resolve());
vi.mock('@/lib/api', () => ({ logout: () => logout() }));
const fetchMock = vi.fn();

const user: UserDTO = {
  id: 'u-1',
  email: 'ash@example.com',
  name: 'Ash',
  role: 'customer',
  locale: 'es',
};

describe('InactivityProvider — auto-logout por inactividad', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    replace.mockClear();
    logout.mockClear();
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    setStoredUser(null);
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('con sesión: cierra solo la sesión local + redirige tras el umbral de inactividad', async () => {
    setStoredUser(user);
    render(
      <InactivityProvider>
        <div>app</div>
      </InactivityProvider>,
    );

    // Antes del umbral no cierra sesión.
    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS - 1000);
    });
    expect(getStoredUser()).not.toBeNull();

    // Al cruzar el umbral se cierra la sesión.
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(getStoredUser()).toBeNull();
    expect(logout).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(replace).toHaveBeenCalledWith({
      pathname: '/login',
      query: { reason: 'inactivity' },
    });
  });

  it('la actividad reinicia el temporizador (no cierra sesión antes de tiempo)', async () => {
    setStoredUser(user);
    render(
      <InactivityProvider>
        <div>app</div>
      </InactivityProvider>,
    );

    // Casi al umbral, hay actividad: se reinicia el contador.
    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS - 1000);
      window.dispatchEvent(new Event('mousemove'));
    });
    // Otro tramo casi completo: sigue sin cerrar porque se reinició.
    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS - 1000);
    });
    expect(getStoredUser()).not.toBeNull();

    // Ahora sí, sin actividad, se cruza el umbral.
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(getStoredUser()).toBeNull();
  });

  it('sin sesión: nunca dispara logout', () => {
    setStoredUser(null);
    render(
      <InactivityProvider>
        <div>app</div>
      </InactivityProvider>,
    );

    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS * 3);
    });
    expect(logout).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it('super_admin: nunca se cierra por inactividad (ni con 3 umbrales)', async () => {
    setStoredUser({ ...user, role: 'super_admin' });
    setToken('a.b.c');
    setRefreshToken('r');
    render(
      <InactivityProvider>
        <div>app</div>
      </InactivityProvider>,
    );
    await act(async () => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS * 3);
      await Promise.resolve();
    });
    expect(getStoredUser()?.role).toBe('super_admin');
    expect(getToken()).toBe('a.b.c');
    expect(getRefreshToken()).toBe('r');
    expect(replace).not.toHaveBeenCalled();
  });

  it('otro rol (customer/vault_operator): cierra solo local, conserva cero tokens y no llama a /auth/logout', async () => {
    for (const role of ['customer', 'vault_operator'] as const) {
      replace.mockClear();
      setStoredUser({ ...user, role });
      setToken('a.b.c');
      setRefreshToken('r');
      const { unmount } = render(
        <InactivityProvider>
          <div>app</div>
        </InactivityProvider>,
      );
      await act(async () => {
        vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS + 1000);
        await Promise.resolve();
      });
      expect(getToken()).toBeNull();
      expect(getRefreshToken()).toBeNull();
      expect(getStoredUser()).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(logout).not.toHaveBeenCalled();
      expect(replace).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it('pingActivity() reinicia el temporizador (operación larga sin interacción)', async () => {
    setStoredUser(user);
    render(
      <InactivityProvider>
        <div>app</div>
      </InactivityProvider>,
    );

    // Casi al umbral, la app emite un ping sintético (no un clic): reinicia el contador.
    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS - 1000);
      pingActivity();
    });
    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS - 1000);
    });
    expect(getStoredUser()).not.toBeNull();

    // Sin más pings, se cruza el umbral y sí cierra sesión.
    await act(async () => {
      vi.advanceTimersByTime(2000);
      await Promise.resolve();
    });
    expect(getStoredUser()).toBeNull();
  });

  it('useKeepSessionAlive mantiene viva la sesión mientras active=true, y la libera al terminar', async () => {
    setStoredUser(user);
    function KeepAlive({ active }: { active: boolean }) {
      useKeepSessionAlive(active);
      return <div>busy</div>;
    }
    const { rerender } = render(
      <InactivityProvider>
        <KeepAlive active />
      </InactivityProvider>,
    );

    // Muy por encima del umbral (3×): el ping periódico (60 s) impide el logout.
    act(() => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS * 3);
    });
    expect(getStoredUser()).not.toBeNull();

    // Termina la operación (active=false): cesan los pings; el InactivityProvider sigue
    // montado, así que el idle-logout vuelve a poder dispararse tras el umbral completo.
    rerender(
      <InactivityProvider>
        <KeepAlive active={false} />
      </InactivityProvider>,
    );
    await act(async () => {
      vi.advanceTimersByTime(INACTIVITY_LOGOUT_MS + 1000);
      await Promise.resolve();
    });
    expect(getStoredUser()).toBeNull();
  });
});
