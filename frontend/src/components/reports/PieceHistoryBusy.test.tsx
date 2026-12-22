import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, fireEvent, act } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { config } from '@/lib/config';
import * as download from '@/lib/download';
import { MOCK_CUSTOMER_PIECE } from '@/lib/api/inventory-folio';
import { PieceByFolioDialog } from '@/components/domain/PieceByFolioDialog';
import { PieceHistoryCard } from './PieceHistoryCard';
import { PieceHistoryButton } from './PieceHistoryButton';

/** §BITACORA §2 «Un turno»: `429 EXPORT_BUSY` se reintenta solo (3 veces, `Retry-After`); el 429 por minuto, no. */
vi.mock('@/lib/role', () => ({ useRole: () => ({ role: 'super_admin', setRole: () => {}, isSuperAdmin: true, canSwitchRole: false }) }));

const BUSY_ES = 'Hay otra descarga en curso.';
const answer = (code: string, retryAfter?: string) => () =>
  new Response(JSON.stringify({ error: { code, message: 'x' } }), { status: 429, headers: retryAfter ? { 'Retry-After': retryAfter } : {} });
const busy = answer('EXPORT_BUSY', '10');
const ok = () => new Response('\uFEFFFolio\r\n', { status: 200 });

const fetchMock = vi.fn<(url: unknown) => Promise<Response>>();
const serve = (...answers: (() => Response)[]) => {
  let i = 0;
  fetchMock.mockImplementation(async () => answers[Math.min(i++, answers.length - 1)]!());
};
let save: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  config.useMocks = false;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  save = vi.spyOn(download, 'downloadBlobFile').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  config.useMocks = true;
});

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const cardButton = (name = 'Descargar historial (CSV)') => screen.getByRole('button', { name: new RegExp(name.replace(/[()]/g, '\\$&')) });
async function startCard(locale: 'es' | 'en' = 'es') {
  renderWithProviders(<PieceHistoryCard />, locale);
  fireEvent.change(screen.getByLabelText(locale === 'es' ? 'Folio de la pieza' : 'Item ID'), { target: { value: 'INV-1' } });
  fireEvent.click(cardButton(locale === 'es' ? undefined : 'Download history (CSV)'));
  await tick(1);
}

describe('EXPORT_BUSY', () => {
  it('reintenta a los 10 s y termina bien; mientras tanto el botón carga y no se puede relanzar', async () => {
    serve(busy, ok);
    await startCard();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cardButton()).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // editar un campo o enviar de nuevo no abre una segunda descarga
    fireEvent.change(screen.getByLabelText('Folio de la pieza'), { target: { value: 'INV-2' } });
    fireEvent.submit(cardButton().closest('form')!);
    await tick(9_000);
    expect(cardButton()).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(1_100);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledTimes(1);
    expect(cardButton()).not.toBeDisabled();
  });

  it.each([
    ['respeta Retry-After', '3', 3_000],
    ['sin cabecera legible espera 10 s', undefined, 10_000],
  ])('%s', async (_name, header, wait) => {
    serve(answer('EXPORT_BUSY', header), ok);
    await startCard();
    await tick(wait - 100);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await tick(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['es', BUSY_ES],
    ['en', 'Another download is in progress.'],
  ] as const)('3 reintentos agotados ⇒ aviso (%s), sin archivo', async (locale, message) => {
    serve(busy);
    await startCard(locale);
    await tick(29_000);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await tick(2_000);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    await tick(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(save).not.toHaveBeenCalled();
  });

  it('429 del límite por minuto (otro código): su aviso de siempre y sin reintento', async () => {
    serve(answer('RATE_LIMITED', '10'), ok);
    await startCard();
    expect(screen.getByRole('alert')).toHaveTextContent('Demasiadas solicitudes, intenta más tarde.');
    await tick(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['botón del detalle de pieza', <PieceHistoryButton key="b" folio="INV-1" />],
    ['ficha de «Buscar por folio»', <PieceByFolioDialog key="d" piece={MOCK_CUSTOMER_PIECE} onClose={() => {}} />],
  ])('%s: reintenta y, agotados, avisa', async (_name, ui) => {
    serve(busy);
    renderWithProviders(ui);
    const button = screen.getByRole('button', { name: /Descargar historial de esta pieza/ });
    fireEvent.click(button);
    await tick(1);
    expect(button).toBeDisabled();
    await tick(31_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(screen.getByRole('alert')).toHaveTextContent(BUSY_ES);
    expect(button).not.toBeDisabled();
  });

  it('con una en curso, otro botón de la misma pantalla queda deshabilitado', async () => {
    serve(busy, ok);
    renderWithProviders(
      <>
        <PieceHistoryButton folio="INV-1" />
        <PieceHistoryButton folio="INV-2" />
      </>,
    );
    const [a, b] = screen.getAllByRole('button', { name: /Descargar historial de esta pieza/ });
    fireEvent.click(a!);
    await tick(1);
    expect(b).toBeDisabled();
    await tick(11_000);
    expect(b).not.toBeDisabled();
  });
});
