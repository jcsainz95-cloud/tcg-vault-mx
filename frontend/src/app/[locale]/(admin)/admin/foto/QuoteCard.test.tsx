import { describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../messages/es.json';

const quote = vi.fn();
vi.mock('@/lib/api/photo', async (orig) => ({ ...(await orig<typeof import('@/lib/api/photo')>()), quotePhoto: (b: unknown) => quote(b) }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { QuoteCard } from './QuoteCard';

const slab = {
  rank: 1, kind: 'slab', cardId: 'c-from-candidate', name: 'Charizard', setName: 'BS', setCode: 'BS', number: '4', language: 'en', finish: 'holofoil',
  stampType: null, imageUrl: null, confidence: 95, gradingCompany: 'PSA', gradeValue: '9',
};

function view(chosen: object, trace?: object) {
  quote.mockResolvedValue({ status: 'offer', offerCents: 1000, ...(trace ? { trace } : {}) });
  const shot = { id: 's1', mode: 'quote', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen, edits: null, retakeStreak: 0, showManual: false, confirm: { state: 'idle' } };
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="es" messages={es}>
        <QuoteCard shot={shot as never} isSuperAdmin online onRetake={() => {}} onChoose={() => {}} onToggleManual={() => {}} onRemove={() => {}} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe('§FOTO · QuoteCard', () => {
  it('slab y sellado NO mandan cardId al cotizar, aunque el candidato lo traiga', async () => {
    quote.mockReset();
    view(slab);
    await waitFor(() => expect(quote).toHaveBeenCalled());
    expect(quote.mock.calls[0][0]).not.toHaveProperty('cardId');
    expect(quote.mock.calls[0][0]).toMatchObject({ kind: 'slab' });
  });

  it('el castigo de idioma sale con un solo signo (el servidor ya lo manda negativo)', async () => {
    quote.mockReset();
    const { findByTestId } = view({ ...slab, kind: 'single' }, {
      marketMxnCents: 100000, languagePenalty: { pct: 15, cents: -15000 }, adjustedMarketCents: 85000, curvePct: 70, finalOfferCents: 59500,
    });
    const trace = await findByTestId('trace');
    expect(trace.textContent).not.toMatch(/−-|--|−\s*-/);
    expect(trace.textContent).toMatch(/-\s*MX\$150\.00|−\s*MX\$150\.00/);
  });
});
