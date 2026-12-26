import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ReactNode } from 'react';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import es from '../../../../../messages/es.json';
import en from '../../../../../messages/en.json';
import { AdminDashboard } from './AdminDashboard';

/** §EVIDENCIA-L5 criterio 7: el aviso de falla en Inicio, solo para la cuenta del dueño. */

const who = vi.hoisted(() => ({ isOwner: true }));
vi.mock('./_owner/useIsOwner', () => ({ useIsOwner: () => ({ isOwner: who.isOwner, known: true, userId: 'u1' }) }));
const health = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/price-evidence', async (orig) => ({ ...(await orig<typeof import('@/lib/api/price-evidence')>()), getPriceEvidenceHealth: health }));
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }) }));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  who.isOwner = true;
  health.mockReset();
});

describe('§EVIDENCIA-L5 · Inicio', () => {
  it.each([
    ['es', es, true],
    ['es', es, false],
    ['en', en, true],
    ['en', en, false],
  ] as const)('%s, now=%#: aviso arriba con el enlace al modo', async (locale, m, _v) => {
    const now = _v;
    health.mockResolvedValue({ readFailure: { now, recordedAt: now ? null : '2026-12-23T18:00:00.000Z' } });
    renderWithProviders(<AdminDashboard />, locale);
    const box = await screen.findByTestId('price-evidence-failure');
    const F = m.admin.m10.priceEvidence.failure;
    expect(box.textContent).toContain((now ? F.now : F.recorded).split('</strong>')[0].replace('<strong>', ''));
    const link = screen.getByRole('link', { name: now ? F.link : F.linkView });
    expect(link.getAttribute('href')).toBe('/admin/m10#precios-evidencia');
    expect(box.querySelector('button')).toBeNull();
    // Arriba: antes que las tarjetas del tablero.
    const first = await screen.findByText(m.admin.dashboard.workQueue);
    expect(box.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([
    ['es', 'recorded', 'Ver el modo', 'Ver y cambiar el modo'],
    ['es', 'now', 'Ver y cambiar el modo', 'Ver el modo'],
    ['en', 'recorded', 'View mode', 'View and change mode'],
    ['en', 'now', 'View and change mode', 'View mode'],
  ] as const)('%s · %s: el enlace se llama «%s»', async (locale, variant, name, other) => {
    const now = variant === 'now';
    health.mockResolvedValue({ readFailure: { now, recordedAt: now ? null : '2026-12-23T18:00:00.000Z' } });
    renderWithProviders(<AdminDashboard />, locale);
    await screen.findByTestId('price-evidence-failure');
    expect(screen.getByRole('link', { name }).getAttribute('href')).toBe('/admin/m10#precios-evidencia');
    expect(screen.queryByRole('link', { name: other })).toBeNull();
  });

  it('sin falla no hay aviso', async () => {
    health.mockResolvedValue({ readFailure: null });
    renderWithProviders(<AdminDashboard />, 'es');
    await screen.findByText(es.admin.dashboard.workQueue);
    expect(screen.queryByTestId('price-evidence-failure')).toBeNull();
  });

  it('una cuenta no dueña ni siquiera lo pide', async () => {
    who.isOwner = false;
    health.mockResolvedValue({ readFailure: { now: true, recordedAt: null } });
    renderWithProviders(<AdminDashboard />, 'es');
    await screen.findByText(es.admin.dashboard.workQueue);
    expect(health).not.toHaveBeenCalled();
    expect(screen.queryByTestId('price-evidence-failure')).toBeNull();
  });
});
