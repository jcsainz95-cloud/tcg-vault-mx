/**
 * RELOJ-EN-PRUEBAS · la cuenta regresiva del Card Show con el reloj FIJADO (nunca el real):
 * antes del evento cuenta; desde el inicio (y mucho después) muestra «ya comenzó».
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { Countdown } from './Countdown';

const TARGET = '2026-12-05T11:00:00-06:00';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderAt(iso: string) {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date(iso));
  render(<Countdown targetIso={TARGET} />);
  act(() => {
    vi.advanceTimersByTime(0);
  });
}

describe('Countdown · reloj fijado', () => {
  it('antes del evento: faltan 2 días y no dice «ya comenzó»', () => {
    renderAt('2026-12-03T11:00:00-06:00');
    expect(screen.queryByText(/ya comenzó/i)).toBeNull();
    expect(screen.getByText('Faltan')).toBeInTheDocument();
  });
  it('después del evento (2026-12-08): muestra «ya comenzó», sin cuenta regresiva', () => {
    renderAt('2026-12-08T12:00:00-06:00');
    expect(screen.getByRole('status')).toHaveTextContent('¡El Card Show ya comenzó!');
    expect(screen.queryByText('Faltan')).toBeNull();
  });
});
