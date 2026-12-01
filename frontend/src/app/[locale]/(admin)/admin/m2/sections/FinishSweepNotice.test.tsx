import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test/render';
import { FinishSweepNotice } from './FinishSweepNotice';

describe('FinishSweepNotice', () => {
  it('sin finishSweep no pinta nada', () => {
    const { container } = renderWithIntl(<FinishSweepNotice report={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
  it('cuenta corregidas y no corregidas con su motivo', () => {
    renderWithIntl(<FinishSweepNotice report={{ lastRunAt: '2026-12-01T10:00:00Z', evaluated: 6, corrected: 3, excluded: [{ reason: 'reserved', count: 2 }, { reason: 'movement:sale', count: 4 }, { reason: 'order', count: 1 }, { reason: 'status', count: 1 }, { reason: 'first_edition_review', count: 1 }] }} />);
    expect(screen.getByTestId('finish-sweep-summary').textContent).toContain('corregido: 3');
    expect(screen.getByTestId('finish-sweep-summary').textContent).toContain('No corregidas: 9');
    expect(screen.getByText(/2 · está reservada/)).toBeInTheDocument();
    expect(screen.getByText(/4 · tiene movimientos de dinero/)).toBeInTheDocument();
    expect(screen.getByText(/1 · ya tiene ventas/)).toBeInTheDocument();
    expect(screen.getByText(/1 · no está a la venta/)).toBeInTheDocument();
    expect(screen.getByText(/1 · es primera edición/)).toBeInTheDocument();
  });
  it('motivo desconocido cae a «otro motivo» y en inglés también', () => {
    renderWithIntl(<FinishSweepNotice report={{ lastRunAt: null, evaluated: 1, corrected: 0, excluded: [{ reason: 'zzz', count: 1 }] }} />, 'en');
    expect(screen.getByText(/1 · other reason/)).toBeInTheDocument();
    expect(screen.getByText(/first finish check has not run/)).toBeInTheDocument();
  });
});
