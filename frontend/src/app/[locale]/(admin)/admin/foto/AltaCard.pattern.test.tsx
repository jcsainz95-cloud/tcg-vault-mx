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
  patternOptions: [{ code: 'poke_ball', label: 'Poke Ball Pattern', cardProductId: 7 }, { code: 'master_ball', label: 'Master Ball Pattern', cardProductId: 8 }],
  reverseNormal: true,
};
// ASC: sin reverse base (`reverseNormal:false`); el súper-admin recibe `versions[]` con el mercado de cada patrón.
const asc = {
  ...chosen, reverseNormal: false, prefill: { marketCents: 1600, buySuggestedCents: 1100 },
  versions: [
    { language: 'en', stampType: null, finish: 'reverse_holo', marketCents: 1600, buySuggestedCents: 1100 },
    { language: 'en', stampType: null, finish: 'reverse_holo', cardProductId: 7, pattern: { code: 'poke_ball', label: 'Poke Ball Pattern' }, marketCents: 8220, buySuggestedCents: 5700 },
  ],
};

function Wrap({ cand = chosen as Record<string, unknown>, isSuperAdmin = true, confirm = { state: 'idle' } as Record<string, unknown>, onConfirm = vi.fn() }) {
  const [edits, setEdits] = useState(() => editsFor(cand as never));
  const shot = { id: 's1', mode: 'alta', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen: cand, edits, retakeStreak: 0, showManual: false, confirm };
  return (
    <NextIntlClientProvider locale="es" messages={es}>
      <AltaCard shot={shot as never} isSuperAdmin={isSuperAdmin} online onRetake={() => {}} onChoose={() => {}} onEdits={(e) => setEdits((p) => ({ ...p, ...e }))} onToggleManual={() => {}} onConfirm={onConfirm} onRemove={() => {}} />
    </NextIntlClientProvider>
  );
}

describe('§BALL-22 / CF-3/CF-4 · dinero y «Reverse normal»', () => {
  it('con la elección pendiente el súper-admin no ve ningún monto (ni el del reverse normal)', () => {
    render(<Wrap cand={asc} />);
    expect(screen.queryByTestId('market')).toBeNull();
    expect(screen.queryByText(/\d+\.\d{2}/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Dibujo del reverso'), { target: { value: 'poke_ball' } });
    expect(screen.getByTestId('market').textContent).toContain('82.20');
  });

  it('sin `prefill` en la respuesta no se pinta monto; con `reverseNormal:false` no se ofrece «Reverse normal»', () => {
    const { prefill: _p, ...noMoney } = asc;
    render(<Wrap cand={noMoney} isSuperAdmin={false} />);
    expect(screen.queryByTestId('market')).toBeNull();
    const opts = Array.from((screen.getByLabelText('Dibujo del reverso') as HTMLSelectElement).options).map((o) => o.value);
    expect(opts).toEqual(['', 'poke_ball', 'master_ball']);
  });

  it('con `reverseNormal:true` sí se ofrece', () => {
    render(<Wrap />);
    const opts = Array.from((screen.getByLabelText('Dibujo del reverso') as HTMLSelectElement).options).map((o) => o.value);
    expect(opts).toContain('__normal__');
  });
});

describe('§BALL-9 · AltaCard con patrones', () => {
  it('sin elegir, «Confirmar» está apagado y el selector pide la versión; elegida (incluso «Reverse normal») se habilita', () => {
    render(<Wrap />);
    const confirm = screen.getByTestId('confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const sel = screen.getByLabelText('Dibujo del reverso') as HTMLSelectElement;
    expect(sel.value).toBe('');
    expect(screen.getByText('Elige el dibujo del reverso antes de guardar.')).toBeTruthy();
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
    expect(screen.getAllByText(/Elige el dibujo del reverso/).length).toBeGreaterThan(0);
  });
});
