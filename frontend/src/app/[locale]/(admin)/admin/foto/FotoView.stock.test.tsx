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

describe('§FOTO-STOCK · diálogo del alta (FS-7, FS-10)', () => {
  it('pasa el tope ⇒ diálogo con el texto exacto; «Dar de alta igual» manda overCapOk; «Cancelar» no confirma', async () => {
    shots = [shot('s1', cand('c1', { total: 8, cap: 10, byVersion: [] }), 3)];
    view();
    fireEvent.click(screen.getByTestId('confirm'));
    expect((await screen.findByTestId('over-cap-text')).textContent).toBe('Ya tienes 8; con estas 3 pasarías de 10');
    fireEvent.click(screen.getByTestId('over-cap-no'));
    await waitFor(() => expect(screen.queryByTestId('over-cap-dialog')).toBeNull());
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm'));
    fireEvent.click(await screen.findByTestId('over-cap-yes'));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('s1', expect.objectContaining({ overCapOk: true })));
  });

  it('límite exacto (7 + 3) confirma sin diálogo', async () => {
    shots = [shot('s1', cand('c1', { total: 7, cap: 10, byVersion: [] }), 3)];
    view();
    fireEvent.click(screen.getByTestId('confirm'));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith('s1', expect.objectContaining({ overCapOk: false })));
    expect(screen.queryByTestId('over-cap-dialog')).toBeNull();
  });

  it('stock:null ⇒ «No se pudo contar» y pide la misma confirmación', async () => {
    shots = [shot('s1', cand('c1', null), 1)];
    view();
    expect(screen.getByTestId('stock-unknown').textContent).toContain('No se pudo contar');
    fireEvent.click(screen.getByTestId('confirm'));
    expect((await screen.findByTestId('over-cap-text')).textContent).toContain('No pudimos contar');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('la tanda suma las copias de la misma carta en varias tarjetas (5 + 4 sobre 3 en tienda)', async () => {
    shots = [shot('s1', cand('c1', { total: 3, cap: 10, byVersion: [] }), 5), shot('s2', cand('c1', { total: 3, cap: 10, byVersion: [] }), 4)];
    view();
    expect(screen.getAllByTestId('stock-warning')[0].textContent).toBe('Ya tienes 3; con estas 9 pasarías de 10');
  });

  it('«Confirmar todas» pregunta por cada carta que pasa el tope y salta la que no', async () => {
    shots = [shot('s1', cand('c1', { total: 8, cap: 10, byVersion: [] }), 3), shot('s2', cand('c2', { total: 1, cap: 10, byVersion: [] }), 1)];
    view();
    fireEvent.click(screen.getByTestId('confirm-all'));
    fireEvent.click(await screen.findByTestId('over-cap-no'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(confirm).toHaveBeenCalledWith('s2', expect.anything());
  });

  it('409 del servidor ⇒ pregunta con SUS cifras y reintenta con la confirmación', async () => {
    shots = [shot('s1', cand('c1', { total: 1, cap: 10, byVersion: [] }), 1)];
    confirm.mockResolvedValueOnce({ overCap: { total: 10, requested: 1, cap: 10 }, cards: [{ cardId: 'c1', total: 10, requested: 1, cap: 10 }] }).mockResolvedValueOnce(undefined);
    view();
    fireEvent.click(screen.getByTestId('confirm'));
    expect((await screen.findByTestId('over-cap-text')).textContent).toBe('Ya tienes 10; con esta pasarías de 10');
    fireEvent.click(screen.getByTestId('over-cap-yes'));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(confirm.mock.calls[1][1]).toMatchObject({ overCapOk: true });
  });

  it('409 con varias cartas: el diálogo las lista todas', async () => {
    shots = [shot('s1', cand('c1', { total: 1, cap: 10, byVersion: [] }), 1), shot('s2', cand('c2', { total: 1, cap: 10, byVersion: [] }), 1)];
    confirm.mockResolvedValueOnce({
      overCap: { total: 10, requested: 1, cap: 10 },
      cards: [{ cardId: 'c1', total: 10, requested: 1, cap: 10 }, { cardId: 'c2', total: 9, requested: 3, cap: 10 }],
    });
    view();
    fireEvent.click(screen.getAllByTestId('confirm')[0]);
    const list = await screen.findByTestId('over-cap-list');
    expect(list.textContent).toContain('Carta c1');
    expect(list.textContent).toContain('Ya tienes 9; con estas 3 pasarías de 10');
  });
});
