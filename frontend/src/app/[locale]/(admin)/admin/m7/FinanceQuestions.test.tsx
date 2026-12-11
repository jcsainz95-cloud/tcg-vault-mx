import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { mockPnlReport } from '@/lib/mock/pnl-lines';
import type { PnlReportDTO } from '@/types/reports-pnl';
import { FinanceQuestions } from './FinanceQuestions';

/** §REPORTES-A: el rótulo de «Resultado» en la cascada sale de `fixedCosts` del servidor, igual que la cifra de arriba (es/en). */
function lastStepLabel(d: PnlReportDTO, locale: 'es' | 'en'): string {
  renderWithProviders(<FinanceQuestions query={{ data: d, isLoading: false, isError: false, error: null, refetch: (async () => undefined) as never }} />, locale);
  const t = within(screen.getByTestId('finance-questions')).getAllByRole('table', { hidden: true })[0];
  return within(t).getAllByRole('row', { hidden: true }).at(-1)!.textContent ?? '';
}
const base = mockPnlReport({});
const withFx = (fixedCosts: PnlReportDTO['fixedCosts'], result: number | null): PnlReportDTO => ({ ...base, fixedCosts, total: { ...base.total, resultCents: result, fixedCostsCents: result == null ? null : 1000 } });

describe('FinanceQuestions · rótulo de Resultado (3 estados)', () => {
  it.each([
    ['es', { configured: 0, missingCount: 13, concepts: 13 }, null, 'Resultado antes de gastos fijos'],
    ['es', { configured: 10, missingCount: 3, concepts: 13 }, 500_000, 'Resultado (parcial: faltan 3 gastos fijos por capturar)'],
    ['es', { configured: 13, missingCount: 0, concepts: 13 }, 500_000, 'Resultado'],
    ['en', { configured: 0, missingCount: 13, concepts: 13 }, null, 'Result before fixed costs'],
    ['en', { configured: 10, missingCount: 3, concepts: 13 }, 500_000, 'Result (partial: 3 fixed costs still to enter)'],
    ['en', { configured: 13, missingCount: 0, concepts: 13 }, 500_000, 'Result'],
  ] as const)('%s %j', (locale, fx, result, label) => {
    const txt = lastStepLabel(withFx(fx, result), locale);
    expect(txt.startsWith(label)).toBe(true);
    if (label === 'Resultado' || label === 'Result') expect(txt).not.toMatch(/antes|before|parcial|partial/);
  });
});
