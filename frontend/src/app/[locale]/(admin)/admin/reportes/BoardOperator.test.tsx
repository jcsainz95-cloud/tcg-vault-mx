import { describe, it, expect, vi, afterEach } from 'vitest';
import type { ReactNode } from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { DEFAULT_STATE } from '@/lib/reports/dashboard/state';
import { SummaryScreen } from '@/components/reports/dashboard/screens/Summary';
import * as api from '@/lib/api';

vi.mock('@/lib/role', () => ({ useRole: () => ({ role: 'vault_operator', setRole: () => {}, isSuperAdmin: false, canSwitchRole: false }) }));
vi.mock('@/i18n/navigation', () => ({
  usePathname: () => '/admin/reportes',
  Link: ({ href, children, ...rest }: { href: unknown; children: ReactNode }) => (
    <a href={typeof href === 'string' ? href : '#'} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock('@/hooks/usePickingSummary', () => ({
  usePickingSummary: () => ({ isLoading: false, isError: false, refetch: () => {}, data: { ship: 0, vault: 0, toReplace: 0, toReplaceOverdue: 0, stuckRefunds: 0, oldestRequestedAt: null, oldestOpenCaseAt: null, manualRefundsPending: null } }),
}));
afterEach(() => vi.restoreAllMocks());

/** F2b: la franja «A la fecha» es dinero ⇒ solo súper-admin; el operador ni la ve ni dispara sus llamadas. */
describe('Resumen · franja «A la fecha» para el operador', () => {
  it('no se pinta y no pide pnl/series, ni al abrir lo conservado', async () => {
    const cal = vi.spyOn(api, 'getPnlCalendar');
    renderWithProviders(<SummaryScreen initial={DEFAULT_STATE} notice={null} />, 'es');
    const fold = (await screen.findByTestId('fold-legacy')) as HTMLDetailsElement;
    fold.open = true;
    fireEvent(fold, new Event('toggle'));
    await within(fold).findByTestId('q-metas');
    expect(screen.queryByTestId('franja-to-date')).toBeNull();
    expect(cal).not.toHaveBeenCalled();
  });
});
