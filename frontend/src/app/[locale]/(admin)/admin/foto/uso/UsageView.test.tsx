import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../../messages/es.json';

const usage = vi.fn();
vi.mock('@/lib/api/photo', () => ({ getPhotoUsage: () => usage() }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { UsageView } from './UsageView';

const base = {
  aiEnabled: true, days: [], capUser: 300, capGlobal: 1000,
  total: { shots: 3, aiCalls: 2, tokensIn: 5000, tokensOut: 600, costCentsMxn: 25000, costUnknown: false },
};

function view() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="es" messages={es}>
        <UsageView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('§FOTO · uso: costAlert', () => {
  it('pinta la alarma solo si costAlert.active', async () => {
    usage.mockResolvedValue({ ...base, costAlert: { thresholdCents: 10000, todayCostCents: 25000, active: true } });
    view();
    expect(await screen.findByTestId('cost-alert')).toBeTruthy();
    expect(screen.getByText(/5000 \/ 600/)).toBeTruthy();
  });
  it('sin alarma no hay banner', async () => {
    usage.mockResolvedValue({ ...base, costAlert: { thresholdCents: 10000, todayCostCents: 100, active: false } });
    view();
    await screen.findByTestId('usage-total');
    expect(screen.queryByTestId('cost-alert')).toBeNull();
  });
  it('costUnknown muestra «Desconocido» y no MX$0.00', async () => {
    usage.mockResolvedValue({
      ...base, total: { ...base.total, costCentsMxn: 0, costUnknown: true },
      days: [{ date: '2026-12-11', shots: 1, aiCalls: 1, byKind: {}, byStatus: {}, tokensIn: 1, tokensOut: 1, costCentsMxn: 0, costUnknown: true }],
      costAlert: { thresholdCents: 10000, todayCostCents: 0, active: false },
    });
    view();
    await screen.findByTestId('usage-total');
    expect(screen.getAllByText(/Desconocido \(falta tipo de cambio\)/).length).toBe(2);
  });
});
