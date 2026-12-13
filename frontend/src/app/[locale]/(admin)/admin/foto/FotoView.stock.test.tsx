import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import es from '../../../../../../messages/es.json';

const confirm = vi.fn();
let shots: unknown[] = [];
vi.mock('@/lib/photo/use-photo-shots', async (orig) => ({
  ...(await orig<typeof import('@/lib/photo/use-photo-shots')>()),
  usePhotoShots: () => ({ shots, online: true, storageError: false, addShot: vi.fn(), choose: vi.fn(), setEdits: vi.fn(), toggleManual: vi.fn(), remove: vi.fn(), confirm: (...a: unknown[]) => confirm(...a), queueHasRoom: () => true }),
}));
vi.mock('@/lib/role', () => ({ useRole: () => ({ isSuperAdmin: false }) }));
vi.mock('@/i18n/navigation', () => ({ Link: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock('./PhotoCamera', () => ({ PhotoCamera: () => null }));

import { FotoView } from './FotoView';

const cand = (id: string, stock: unknown) => ({ rank: 1, kind: 'single', cardId: id, name: `Carta ${id}`, setName: 'PRE', setCode: 'PRE', number: '1', language: 'en', finish: 'holofoil', stampType: null, imageUrl: null, confidence: 90, stock });
const shot = (id: string, chosen: object, quantity: number) => ({
  id, mode: 'alta', createdAt: 1, thumb: 'blob:x', status: 'ready', response: null, chosen,
  edits: { quantity, language: 'en', finish: 'holofoil', costInput: null }, retakeStreak: 0, showManual: false, confirm: { state: 'idle' },
});

function view() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="es" messages={es}><FotoView /></NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  confirm.mockReset();
  confirm.mockResolvedValue(undefined);
});

describe('§FOTO-STOCK · alta sin tope (FS-13, FS-14)', () => {
  it('pasa el «tope» (8 + 3 > 10) ⇒ confirma directo, sin diálogo ni aviso, sin overCapOk', async () => {
    shots = [shot('s1', cand('c1', { total: 8, cap: 10, byVersion: [] }), 3)];
    view();
    expect(screen.queryByTestId('stock-warning')).toBeNull();
    fireEvent.click(screen.getByTestId('confirm'));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('s1', expect.anything()));
    expect(JSON.stringify(confirm.mock.calls)).not.toMatch(/overCap/i);
    expect(screen.queryByTestId('over-cap-dialog')).toBeNull();
  });

  it('muestra solo «En tienda N» (sin «de 10»), sin colores de alerta', () => {
    shots = [shot('s1', cand('c1', { total: 8, cap: 10, byVersion: [] }), 3)];
    view();
    expect(screen.getByTestId('stock-line').textContent).toContain('En tienda 8');
    expect(screen.getByTestId('stock-line').textContent).not.toContain('de 10');
    expect(screen.getByTestId('stock').getAttribute('data-tone')).toBe('neutral');
  });

  it('stock:null ⇒ «No se pudo contar» y aun así confirma sin pedir nada', async () => {
    shots = [shot('s1', cand('c1', null), 1)];
    view();
    expect(screen.getByTestId('stock-unknown').textContent).toContain('No se pudo contar');
    fireEvent.click(screen.getByTestId('confirm'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
  });

  it('«Confirmar todas» confirma cada tarjeta lista, sin preguntar por tope', async () => {
    shots = [shot('s1', cand('c1', { total: 8, cap: 10, byVersion: [] }), 3), shot('s2', cand('c2', { total: 1, cap: 10, byVersion: [] }), 1)];
    view();
    fireEvent.click(screen.getByTestId('confirm-all'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
  });
});
