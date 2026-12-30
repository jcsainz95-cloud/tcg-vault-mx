/** §BALL-2 / CF-2 · el cotizador identifica el patrón por `cardProductId` y NUNCA manda `pattern` (el servidor lo descartaría y cotizaría la reverse normal). */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';

vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
const quote = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/photo', async (orig) => ({ ...(await orig<typeof import('@/lib/api/photo')>()), quotePhoto: quote }));

import { QuoteCard } from './QuoteCard';

const chosen = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Noctowl', setName: 'PRE', setCode: 'PRE', number: '78', language: 'en', finish: 'reverse_holo', stampType: null, imageUrl: null, confidence: 90,
  patternOptions: [{ code: 'poke_ball', label: 'Poke Ball Pattern', cardProductId: 7 }, { code: 'master_ball', label: 'Master Ball Pattern', cardProductId: 8 }],
  reverseNormal: true,
};
const shot = { id: 's1', mode: 'quote', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen, edits: {}, retakeStreak: 0, showManual: false, confirm: { state: 'idle' } };

describe('§BALL-2 · cotizador de foto', () => {
  it('con elección pendiente no cotiza; al elegir manda cardProductId y ninguna clave `pattern`', async () => {
    quote.mockResolvedValue({ status: 'offer', offerCents: 5000 });
    renderWithProviders(<QuoteCard isSuperAdmin={false} onToggleManual={() => {}} shot={shot as never} online onRetake={() => {}} onChoose={() => {}} onRemove={() => {}} />);
    expect(quote).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Dibujo del reverso'), { target: { value: 'master_ball' } });
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(1));
    const body = quote.mock.calls[0][0];
    expect(body.cardProductId).toBe(8);
    expect(body.finish).toBe('reverse_holo');
    expect('pattern' in body).toBe(false);
  });

  it('«Reverse normal» no manda cardProductId ni pattern', async () => {
    quote.mockClear();
    quote.mockResolvedValue({ status: 'offer', offerCents: 5000 });
    renderWithProviders(<QuoteCard isSuperAdmin={false} onToggleManual={() => {}} shot={shot as never} online onRetake={() => {}} onChoose={() => {}} onRemove={() => {}} />);
    fireEvent.change(screen.getByLabelText('Dibujo del reverso'), { target: { value: '__normal__' } });
    await waitFor(() => expect(quote).toHaveBeenCalledTimes(1));
    expect(quote.mock.calls[0][0].cardProductId).toBeUndefined();
    expect('pattern' in quote.mock.calls[0][0]).toBe(false);
  });

  it('sin `reverseNormal` (ASC) la lista no ofrece «Reverse normal»', () => {
    renderWithProviders(<QuoteCard isSuperAdmin={false} onToggleManual={() => {}} shot={{ ...shot, chosen: { ...chosen, reverseNormal: false } } as never} online onRetake={() => {}} onChoose={() => {}} onRemove={() => {}} />);
    const opts = Array.from((screen.getByLabelText('Dibujo del reverso') as HTMLSelectElement).options).map((o) => o.value);
    expect(opts).toEqual(['', 'poke_ball', 'master_ball']);
  });
});
