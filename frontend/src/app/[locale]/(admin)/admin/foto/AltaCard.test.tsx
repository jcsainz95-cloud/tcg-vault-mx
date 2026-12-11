import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../messages/es.json';

vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));

import { AltaCard } from './AltaCard';
import { editsFor } from '@/lib/photo/use-photo-shots';

const single = {
  rank: 1, kind: 'single', cardId: 'c1', name: 'Umbreon', setName: 'PRE', setCode: 'PRE', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: null, confidence: 90,
  versions: [
    { language: 'en', stampType: null, finish: 'holofoil', marketCents: 100000, buySuggestedCents: 70000 },
    { language: 'es', stampType: 'league', finish: 'holofoil', cardProductId: 9, marketCents: 75000, buySuggestedCents: 52500 },
  ],
};

function view(chosen: Record<string, unknown>, over: Record<string, unknown> = {}, onEdits = vi.fn()) {
  const shot = { id: 's1', mode: 'alta', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen, edits: editsFor(chosen as never), retakeStreak: 0, showManual: false, confirm: { state: 'idle' }, ...over };
  render(
    <NextIntlClientProvider locale="es" messages={es}>
      <AltaCard shot={shot as never} isSuperAdmin online onRetake={() => {}} onChoose={() => {}} onEdits={onEdits} onToggleManual={() => {}} onConfirm={() => {}} onRemove={() => {}} />
    </NextIntlClientProvider>,
  );
  return onEdits;
}

describe('§FOTO · AltaCard', () => {
  it('«Liga» aparece si versions[] trae fila de liga aunque el candidato no lo fuera, y elige su cardProductId', () => {
    const onEdits = view(single);
    expect(screen.getByRole('option', { name: 'Liga' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Versión'), { target: { value: 'league' } });
    expect(onEdits).toHaveBeenCalledWith({ language: 'en', cardProductId: 9 });
  });

  it('sin fila de liga no hay opción «Liga»', () => {
    view({ ...single, versions: [single.versions[0]] });
    expect(screen.queryByRole('option', { name: 'Liga' })).toBeNull();
  });

  it('slab: campo de certificado prellenado con el leído, editable; y el motivo del servidor, no el genérico', () => {
    const onEdits = view({ ...single, kind: 'slab', cardId: undefined, versions: undefined, cert: '12345678', gradingCompany: 'PSA', gradeValue: '10', prefill: { marketCents: 1, buySuggestedCents: 1 } }, { confirm: { state: 'error', reason: 'generic', message: 'Certificado ya registrado' } });
    const input = screen.getByLabelText('Número de certificado') as HTMLInputElement;
    expect(input.value).toBe('12345678');
    fireEvent.change(input, { target: { value: '999' } });
    expect(onEdits).toHaveBeenCalledWith({ certNumber: '999' });
    expect(screen.getByTestId('confirm-error').textContent).toBe('No se pudo confirmar: Certificado ya registrado');
  });
});
