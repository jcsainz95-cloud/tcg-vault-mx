/** §BALL-9 · el alta por foto de una carta con patrones nunca elige un Ball sola: exige la elección. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../messages/es.json';

vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { AltaCard } from './AltaCard';
import { editsFor } from '@/lib/photo/use-photo-shots';

const chosen = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Noctowl', setName: 'PRE', setCode: 'PRE', number: '78', language: 'en', finish: 'reverse_holo', stampType: null, imageUrl: null, confidence: 90,
  prefill: { marketCents: 1600, buySuggestedCents: 1100 },
  patternOptions: [{ code: 'poke_ball', label: 'Poke Ball Pattern' }, { code: 'master_ball', label: 'Master Ball Pattern' }],
};

function Wrap({ isSuperAdmin = true, confirm = { state: 'idle' } as Record<string, unknown>, onConfirm = vi.fn() }) {
  const [edits, setEdits] = useState(() => editsFor(chosen as never));
  const shot = { id: 's1', mode: 'alta', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen, edits, retakeStreak: 0, showManual: false, confirm };
  return (
    <NextIntlClientProvider locale="es" messages={es}>
      <AltaCard shot={shot as never} isSuperAdmin={isSuperAdmin} online onRetake={() => {}} onChoose={() => {}} onEdits={(e) => setEdits((p) => ({ ...p, ...e }))} onToggleManual={() => {}} onConfirm={onConfirm} onRemove={() => {}} />
    </NextIntlClientProvider>
  );
}

describe('§BALL-9 · AltaCard con patrones', () => {
  it('sin elegir, «Confirmar» está apagado y el selector pide la versión; elegida (incluso «Reverse normal») se habilita', () => {
    render(<Wrap />);
    const confirm = screen.getByTestId('confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const sel = screen.getByLabelText('Versión') as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(screen.getByText('Elige la versión de esta carta antes de guardar.')).toBeTruthy();
    fireEvent.change(sel, { target: { value: '__normal__' } });
    expect((screen.getByTestId('confirm') as HTMLButtonElement).disabled).toBe(false);
  });

  it('el operador también debe elegir y no ve cifras', () => {
    render(<Wrap isSuperAdmin={false} />);
    expect((screen.getByTestId('confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByTestId('market')).toBeNull();
  });

  it('si el servidor responde PATTERN_CHOICE_REQUIRED sin que la pantalla lo supiera, lo dice', () => {
    render(<Wrap confirm={{ state: 'error', reason: 'patternRequired' }} />);
    expect(screen.getAllByText(/Elige la versión de esta carta/).length).toBeGreaterThan(0);
  });
});
