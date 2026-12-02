import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { ApiClientError } from '@/lib/api-client';

vi.mock('@/lib/api/catalog-image-repair', () => ({ runImageRepair: vi.fn() }));
import { runImageRepair } from '@/lib/api/catalog-image-repair';
import { ImageRepairNotice } from './ImageRepairNotice';

const report = {
  lastRunAt: '2026-12-02T06:00:00Z', imagesMissing: 12, imagesRepaired: 30, unresolved: 12, rejected: 0, capped: false,
  sets: [{ setId: 's1', name: 'Temporal Forces', missing: 9 }],
};

describe('ImageRepairNotice', () => {
  beforeEach(() => vi.mocked(runImageRepair).mockReset());

  it('null no pinta nada', () => {
    const { container } = renderWithProviders(<ImageRepairNotice report={null} />);
    expect(container.querySelector('[data-testid="image-repair"]')).toBeNull();
  });

  it('muestra cifras y sets', () => {
    renderWithProviders(<ImageRepairNotice report={report} />);
    expect(screen.getByTestId('image-repair-summary').textContent).toMatch(/30 reparadas.*12 cartas/);
    expect(screen.getByTestId('image-repair-sets').textContent).toContain('Temporal Forces: 9');
  });

  it('skipped upstream ⇒ error claro, no «terminada»', async () => {
    vi.mocked(runImageRepair).mockResolvedValueOnce({ skipped: 'upstream' });
    renderWithProviders(<ImageRepairNotice report={report} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reparar imágenes ahora' }));
    await waitFor(() => expect(screen.getByTestId('image-repair-feedback').textContent).toContain('no respondió'));
    const fb = screen.getByTestId('image-repair-feedback');
    expect(fb.textContent).not.toMatch(/terminada|apagada|en curso/);
    expect(fb.getAttribute('role')).toBe('alert');
  });

  it('429 ⇒ espera N min', async () => {
    const err = new ApiClientError(429, { code: 'RATE_LIMITED', message: 'x', details: { retryAfterSeconds: 420 } });
    vi.mocked(runImageRepair).mockRejectedValueOnce(err);
    renderWithProviders(<ImageRepairNotice report={report} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reparar imágenes ahora' }));
    await waitFor(() => expect(screen.getByTestId('image-repair-feedback').textContent).toContain('7 min'));
  });
});
