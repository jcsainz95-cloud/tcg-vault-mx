import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, fireEvent, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import * as api from '@/lib/api';
import { ApiClientError } from '@/lib/api-client';
import { mockSettings } from '@/lib/mock/fixtures';
import es from '../../../../../../../messages/es.json';
import en from '../../../../../../../messages/en.json';
import { PriceEvidenceSection } from './PriceEvidenceSection';

/** §EVIDENCIA-L5 (docs/API_CONTRACT_EVIDENCIA_L5.md): modo desde los ajustes, aviso de falla y llegada con `#`. */

const role = vi.hoisted(() => ({ isOwner: true }));
vi.mock('../../_owner/useIsOwner', () => ({ useIsOwner: () => ({ isOwner: role.isOwner, known: true, userId: 'u1' }) }));
const status = vi.hoisted(() => vi.fn());
const health = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/price-evidence', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/price-evidence')>()),
  getPriceEvidenceStatus: status,
  getPriceEvidenceHealth: health,
}));
vi.mock('@/i18n/navigation', () => ({ Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

type Mode = 'off' | 'shadow' | 'on';
const server = { mode: 'on' as Mode };
const boom = () => new ApiClientError(500, { code: 'INTERNAL', message: 'x' });
const report = (over = {}) => ({
  mode: 'on',
  sellPolicy: 'listado',
  shadowRuns: 2,
  lastRunAt: null,
  counts: { coherente: 1, respaldada: 0, sinRespaldo: 0, sinVerificar: 0, mercadoBajo: 0 },
  wouldChange: 0,
  fuseTripped: false,
  ...over,
});
const BROKEN_NOW = { readFailure: { now: true, recordedAt: null } };
const RECORDED_AT = '2026-12-23T18:00:00.000Z';
const BROKEN_BEFORE = { readFailure: { now: false, recordedAt: RECORDED_AT } };
const radio = (m: Mode) => screen.getByTestId(`price-evidence-mode-${m}`) as HTMLInputElement;
const settings = () => vi.spyOn(api, 'getSettings').mockImplementation(async () => ({ ...mockSettings, priceEvidenceMode: server.mode }));

beforeEach(() => {
  vi.restoreAllMocks();
  status.mockReset();
  health.mockReset();
  status.mockResolvedValue(report());
  health.mockResolvedValue({ readFailure: null });
  role.isOwner = true;
  server.mode = 'on';
  window.location.hash = '';
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('§EVIDENCIA-L5 · el modo no depende del informe', () => {
  it('criterio 5: con el informe en 500 marca «Activa», apaga con confirmación y el aviso se quita sin recargar', async () => {
    status.mockRejectedValue(boom());
    settings();
    health.mockImplementation(async () => (server.mode === 'on' ? BROKEN_NOW : { readFailure: null }));
    const put = vi.spyOn(api, 'updateSettings').mockImplementation(async (p) => {
      server.mode = p.priceEvidenceMode as Mode;
      return mockSettings;
    });
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await waitFor(() => expect(radio('on').checked).toBe(true));
    await screen.findByTestId('price-evidence-failure');
    fireEvent.click(radio('off'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    expect((await screen.findByTestId('price-evidence-disable-note')).textContent).toBe(es.admin.m10.priceEvidence.disable.body);
    expect(put).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('price-evidence-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ priceEvidenceMode: 'off' }));
    await waitFor(() => expect(screen.queryByTestId('price-evidence-failure')).toBeNull());
    await waitFor(() => expect(radio('off').checked).toBe(true));
  });

  it('regla 3: sin informe, pasar a «Activa» sigue bloqueado', async () => {
    server.mode = 'shadow';
    status.mockRejectedValue(boom());
    settings();
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await waitFor(() => expect(radio('shadow').checked).toBe(true));
    fireEvent.click(radio('on'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    await screen.findByText(es.admin.m10.priceEvidence.enable.countError);
    expect((screen.getByTestId('price-evidence-confirm') as HTMLButtonElement).disabled).toBe(true);
    expect(put).not.toHaveBeenCalled();
  });

  it('cuatro casos · informe caído y ajustes bien: se guarda «Vigilando» desde «Activa»', async () => {
    status.mockRejectedValue(boom());
    settings();
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await waitFor(() => expect(radio('on').checked).toBe(true));
    fireEvent.click(radio('shadow'));
    fireEvent.click(screen.getByTestId('price-evidence-mode-save'));
    fireEvent.click(await screen.findByTestId('price-evidence-confirm'));
    await waitFor(() => expect(put).toHaveBeenCalledWith({ priceEvidenceMode: 'shadow' }));
  });

  it.each([
    ['bien', () => status.mockResolvedValue(report())],
    ['caído', () => status.mockRejectedValue(boom())],
  ])('cuatro casos · informe %s y ajustes caídos: error con reintento y el modo no se guarda', async (_n, arrange) => {
    arrange();
    vi.spyOn(api, 'getSettings').mockRejectedValue(boom());
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findAllByRole('button', { name: es.common.retry });
    await waitFor(() => expect(screen.queryByText(es.common.loading)).toBeNull());
    expect(screen.getAllByRole('button', { name: es.common.retry })).toHaveLength(_n === 'bien' ? 1 : 2);
    expect(screen.queryByTestId('price-evidence-mode-on')).toBeNull();
    expect(screen.queryByTestId('price-evidence-mode-save')).toBeNull();
    expect(put).not.toHaveBeenCalled();
  });

  it('criterio 6: ajustes «off» e informe «on» ⇒ marca «Apagada»', async () => {
    server.mode = 'off';
    settings();
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    await waitFor(() => expect(radio('off').checked).toBe(true));
    expect(radio('on').checked).toBe(false);
  });

  it.each([
    ['los ajustes fallan', () => vi.spyOn(api, 'getSettings').mockRejectedValueOnce(boom())],
    ['los ajustes no traen el modo', () => vi.spyOn(api, 'getSettings').mockResolvedValueOnce({ ...mockSettings, priceEvidenceMode: undefined })],
  ])('regla 2: si %s hay error con reintento y ningún modo supuesto', async (_n, first) => {
    server.mode = 'off';
    const spy = first();
    spy.mockImplementation(async () => ({ ...mockSettings, priceEvidenceMode: server.mode }));
    renderWithProviders(<PriceEvidenceSection />, 'es');
    const retry = await screen.findByRole('button', { name: es.common.retry });
    expect(screen.queryByTestId('price-evidence-mode-on')).toBeNull();
    expect(screen.queryByTestId('price-evidence-mode-save')).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(radio('off').checked).toBe(true));
  });
});

describe('§EVIDENCIA-L5 · regla 7: tras guardar, la marca queda en lo enviado y con el foco', () => {
  const hang = () => new Promise<never>(() => {});
  const press = (testid: string) => {
    const b = screen.getByTestId(testid);
    b.focus();
    fireEvent.click(b);
  };

  it.each([
    ['guardado directo', 'off', 'shadow', false],
    ['diálogo al salir de «Activa»', 'on', 'off', true],
    ['diálogo al pasar a «Activa»', 'shadow', 'on', true],
  ] as const)('criterio 11 · %s, con la relectura sin responder', async (_n, from, to, dialog) => {
    const read = settings().mockResolvedValueOnce({ ...mockSettings, priceEvidenceMode: from });
    read.mockImplementation(hang);
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await waitFor(() => expect(radio(from).checked).toBe(true));
    fireEvent.click(radio(to));
    press('price-evidence-mode-save');
    if (dialog) {
      await waitFor(() => expect((screen.getByTestId('price-evidence-confirm') as HTMLButtonElement).disabled).toBe(false));
      press('price-evidence-confirm');
    }
    await screen.findByText(es.admin.m10.priceEvidence.saved);
    expect(put).toHaveBeenCalledWith({ priceEvidenceMode: to });
    expect(read).toHaveBeenCalledTimes(2);
    expect(radio(to).checked).toBe(true);
    expect(radio(from).checked).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(radio(to)));
  });

  it('criterio 11 · política, con la relectura sin responder', async () => {
    status.mockResolvedValueOnce(report()).mockImplementation(hang);
    settings();
    const put = vi.spyOn(api, 'updateSettings').mockResolvedValue(mockSettings);
    renderWithProviders(<PriceEvidenceSection />, 'es');
    const alto = (await screen.findByTestId('price-evidence-policy-alto')) as HTMLInputElement;
    fireEvent.click(alto);
    press('price-evidence-policy-save');
    await screen.findByText(es.admin.m10.priceEvidence.policy.saved);
    expect(put).toHaveBeenCalledWith({ thinMarketSellPolicy: 'alto' });
    expect(alto.checked).toBe(true);
    await waitFor(() => expect(document.activeElement).toBe(alto));
  });

  it('el foco no se le quita a quien ya se movió a otro control mientras guardaba', async () => {
    server.mode = 'off';
    settings();
    let finish: () => void = () => {};
    vi.spyOn(api, 'updateSettings').mockImplementation(
      () => new Promise((r) => (finish = () => r(mockSettings))),
    );
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await waitFor(() => expect(radio('off').checked).toBe(true));
    fireEvent.click(radio('shadow'));
    press('price-evidence-mode-save');
    const other = await screen.findByTestId('price-evidence-policy-listado');
    other.focus();
    server.mode = 'shadow';
    await act(async () => finish());
    await screen.findByText(es.admin.m10.priceEvidence.saved);
    expect(document.activeElement).toBe(other);
  });
});

describe('§EVIDENCIA-L5 · regla 8: cada caja dice qué falló', () => {
  it.each([
    ['es', 'el informe', es, true, false],
    ['es', 'los ajustes', es, false, true],
    ['es', 'los dos', es, true, true],
    ['en', 'el informe', en, true, false],
    ['en', 'los ajustes', en, false, true],
    ['en', 'los dos', en, true, true],
  ] as const)('criterio 12 (%s) · falla %s', async (locale, _n, m, reportDown, settingsDown) => {
    if (reportDown) status.mockRejectedValue(boom());
    if (settingsDown) vi.spyOn(api, 'getSettings').mockRejectedValue(boom());
    else settings();
    renderWithProviders(<PriceEvidenceSection />, locale);
    const E = m.admin.m10.priceEvidence.loadError;
    const expected = [...(reportDown ? [E.report] : []), ...(settingsDown ? [E.mode] : [])];
    await waitFor(() => expect(screen.queryByText(m.common.loading)).toBeNull());
    await waitFor(() => expect(screen.getAllByRole('button', { name: m.common.retry })).toHaveLength(expected.length));
    const boxes = screen.getAllByRole('alert');
    expect(boxes.map((b) => b.querySelector('p')?.textContent)).toEqual(expected);
    expect(screen.queryByText(m.common.errorTitle)).toBeNull();
  });
});

describe('§EVIDENCIA-L5 · aviso en la sección', () => {
  it.each([
    ['es', es],
    ['en', en],
  ] as const)('criterio 7 (%s): texto de cada variante, sin enlace ni botón de cerrar', async (locale, m) => {
    settings();
    const F = m.admin.m10.priceEvidence.failure;
    const plain = (s: string) => s.replace(/<\/?strong>/g, '');
    health.mockResolvedValue(BROKEN_NOW);
    const a = renderWithProviders(<PriceEvidenceSection />, locale);
    let box = await screen.findByTestId('price-evidence-failure');
    expect(box.textContent).toBe(plain(F.now));
    expect(box.querySelector('a, button')).toBeNull();
    a.unmount();
    health.mockResolvedValue(BROKEN_BEFORE);
    renderWithProviders(<PriceEvidenceSection />, locale);
    box = await screen.findByTestId('price-evidence-failure');
    const when = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(RECORDED_AT));
    expect(box.textContent).toBe(plain(F.recorded).replace('{when}', when));
  });

  it('regla 4: si la lectura de salud falla no se pinta nada', async () => {
    settings();
    health.mockRejectedValue(boom());
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    await waitFor(() => expect(health).toHaveBeenCalled());
    expect(screen.queryByTestId('price-evidence-failure')).toBeNull();
  });

  it('criterio 8: se quita a los 5 minutos de que el servidor deje de reportar la falla', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    settings();
    health.mockResolvedValueOnce(BROKEN_NOW).mockResolvedValue({ readFailure: null });
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-failure');
    await act(() => vi.advanceTimersByTimeAsync(4 * 60_000));
    expect(screen.queryByTestId('price-evidence-failure')).not.toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await waitFor(() => expect(screen.queryByTestId('price-evidence-failure')).toBeNull());
  });
});

describe('§EVIDENCIA-L5 · regla 6: llegada con #precios-evidencia', () => {
  let grow: () => void = () => {};
  let scroll = vi.fn();
  beforeEach(() => {
    grow = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private cb: () => void) {}
        observe() {
          grow = this.cb;
        }
        disconnect() {
          grow = () => {};
        }
      },
    );
    scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    settings();
  });
  afterEach(() => {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it('desplaza sin animación hasta la sección y repite mientras la página crece', async () => {
    window.location.hash = '#precios-evidencia';
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    scroll.mockClear();
    act(() => grow());
    act(() => grow());
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll).toHaveBeenLastCalledWith({ block: 'start', behavior: 'instant' });
    expect(scroll.mock.contexts.at(-1)).toBe(screen.getByTestId('price-evidence-section'));
    expect(screen.getByTestId('price-evidence-section').className).toContain('scroll-mt-24');
  });

  it.each(['wheel', 'touchstart', 'pointerdown', 'keydown'])('se suelta para siempre al primer %s', async (type) => {
    window.location.hash = '#precios-evidencia';
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    scroll.mockClear();
    window.dispatchEvent(new Event(type));
    act(() => grow());
    expect(scroll).not.toHaveBeenCalled();
  });

  it('se suelta a los 10 segundos', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    window.location.hash = '#precios-evidencia';
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    await act(() => vi.advanceTimersByTimeAsync(9_000));
    scroll.mockClear();
    act(() => grow());
    expect(scroll).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1_500));
    scroll.mockClear();
    act(() => grow());
    expect(scroll).not.toHaveBeenCalled();
  });

  it.each(['un gesto', 'los 10 segundos'])('criterio 15: soltada la llegada por %s, no queda oyente en la ventana', async (how) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const types = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const live = new Set<string>();
    const ids = new Map<unknown, number>();
    const key = (type: string, fn: unknown, o: unknown) => {
      if (!ids.has(fn)) ids.set(fn, ids.size);
      const capture = typeof o === 'boolean' ? o : !!(o as AddEventListenerOptions | undefined)?.capture;
      return `${type}:${ids.get(fn)}:${capture}`;
    };
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    vi.spyOn(window, 'addEventListener').mockImplementation((type, fn, o) => {
      if (types.includes(type)) live.add(key(type, fn, o));
      add(type, fn, o);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, fn, o) => {
      live.delete(key(type, fn, o));
      remove(type, fn, o);
    });
    window.location.hash = '#precios-evidencia';
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    expect(live.size).toBe(types.length);
    if (how === 'un gesto') window.dispatchEvent(new Event('wheel'));
    else await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect([...live]).toEqual([]);
  });

  it('sin # no se mueve nada', async () => {
    renderWithProviders(<PriceEvidenceSection />, 'es');
    await screen.findByTestId('price-evidence-current');
    act(() => grow());
    expect(scroll).not.toHaveBeenCalled();
  });
});
