/**
 * §CARDSHOW-PUERTA §2.4 · CSB-83 [F] y CSB-23 [QA]. La cámara y el decodificador son dobles (jsdom no tiene píxeles): la
 * lectura de un QR real con `@zxing` la cubre `qr-read.test.ts` y la medición en navegador. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MostradorClient } from './MostradorClient';
import { SAME_CODE_PAUSE_MS } from './Scanner';

vi.mock('@/lib/config', () => ({ config: { useMocks: false, apiBaseUrl: 'http://api.test/api/v1' } }));

/** Lo que la «cámara» tiene enfrente en cada cuadro. */
const cam = vi.hoisted(() => ({ frame: null as string | null, photo: null as string | null, reads: 0 }));
vi.mock('./qr-read', async (original) => ({
  ...(await original<typeof import('./qr-read')>()),
  readQr: () => {
    cam.reads++;
    return cam.frame;
  },
  readPhoto: async () => cam.photo,
}));

const CODE = 'zUWwgLxDBYpKmWcG29L4uQ';
const QR = `https://tcghunt.mx/card-show/boleto#${CODE}`;
const BASE = {
  result: 'ok', kind: 'day', id: 't-1', attendee: 'Persona Inventada', isMinor: false, number: 'CS-000123', tier: 'regular',
  date: '2027-04-17', arrivedAt: '2027-04-17T16:32:00.000Z', opensFor: null, used: null, entries: null,
};
const SUMMARY = {
  event: { name: 'Card Show de prueba' },
  day: { date: '2027-04-17', opensAt: '2027-04-17T16:00:00.000Z', closesAt: '2027-04-18T01:00:00.000Z' },
  sold: 40, arrived: 12, toArrive: 28, passArrived: 3, door: { card: 0, cash: 0 }, cashCents: 0, pendingCount: 0, sells: { card: false, cash: false },
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let scanAnswer: () => Response | Promise<Response>;
let ticketsAnswer: unknown;
let summaryAnswer: () => Response | Promise<Response>;
let calls: { url: string; init: RequestInit }[];
const posted = (path: string) => calls.filter((c) => c.url.endsWith(path));
const stopTrack = vi.fn();
const getUserMedia = vi.fn();

beforeEach(() => {
  cam.frame = null;
  cam.photo = null;
  cam.reads = 0;
  calls = [];
  scanAnswer = () => json(BASE);
  summaryAnswer = () => json(SUMMARY);
  ticketsAnswer = { items: [] };
  window.localStorage.clear();
  stopTrack.mockReset();
  getUserMedia.mockReset().mockResolvedValue({ getTracks: () => [{ stop: stopTrack, readyState: 'live' }] });
  Object.defineProperty(window.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-MX');
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    if (String(url).endsWith('/summary')) return summaryAnswer();
    if (String(url).includes('/tickets?')) return json(ticketsAnswer);
    return scanAnswer();
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const openScanner = async () => {
  render(<MostradorClient token="ENLACE" />);
  await userEvent.click(await screen.findByRole('button', { name: 'Escanear' }));
};
const result = () => screen.findByTestId('door-result', undefined, { timeout: 3000 });
const resolved = async () => {
  await waitFor(() => expect(screen.getByTestId('door-result').dataset.result).not.toBe('checking'));
  return screen.getByTestId('door-result');
};
const frames = () => act(() => new Promise((r) => setTimeout(r, 80)));

describe('portada', () => {
  it('conteos, botones literales y el enlace se guarda al validarlo (cabecera, nunca en la URL)', async () => {
    render(<MostradorClient token="ENLACE" />);
    expect(await screen.findByText('Card Show de prueba')).toBeInTheDocument();
    expect(screen.getByText('Faltan').parentElement).toHaveTextContent('28');
    expect(screen.getByRole('button', { name: 'Escanear' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar por nombre o número de compra' })).toBeInTheDocument();
    expect(window.localStorage.getItem('cs-mostrador-link')).toBe('ENLACE');
    expect(calls[0]!.url).not.toContain('ENLACE');
    expect((calls[0]!.init.headers as Record<string, string>)['X-Mostrador-Token']).toBe('ENLACE');
  });

  it('CSB-83: 401 ⇒ «Enlace vencido» y se borra el enlace guardado', async () => {
    window.localStorage.setItem('cs-mostrador-link', 'ENLACE');
    summaryAnswer = () => json({ error: { code: 'MOSTRADOR_LINK_INVALID' } }, 401);
    render(<MostradorClient token="ENLACE" />);
    expect(await screen.findByText('Enlace vencido')).toBeInTheDocument();
    expect(window.localStorage.getItem('cs-mostrador-link')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Escanear' })).toBeNull();
  });

  it('sin red al abrir: lo dice, no guarda el enlace sin validar y deja intentar', async () => {
    summaryAnswer = () => Promise.reject(new TypeError('Failed to fetch'));
    render(<MostradorClient token="ENLACE" />);
    expect(await screen.findByText('Sin conexión: usa la lista de respaldo.')).toBeInTheDocument();
    expect(window.localStorage.getItem('cs-mostrador-link')).toBeNull();
    expect(screen.getByRole('button', { name: 'Escanear' })).toBeInTheDocument();
  });

  it('en inglés: botones literales y el selector actual', async () => {
    render(<MostradorClient token="ENLACE" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Cambiar a inglés' }));
    expect(screen.getByRole('button', { name: 'Scan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Search by name or purchase number' })).toBeInTheDocument();
  });
});

describe('lector', () => {
  it('CSB-83: un QR frente a la cámara da UN resultado hasta «Siguiente» (el «Pasa» no se pisa)', async () => {
    await openScanner();
    await waitFor(() => expect(cam.reads).toBeGreaterThan(0));
    cam.frame = QR;
    await result();
    scanAnswer = () => json({ ...BASE, result: 'already' });
    await resolved();
    await frames();
    await frames();
    expect(posted('/scan')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Pasa' })).toBeInTheDocument();
    expect(JSON.parse(posted('/scan')[0]!.init.body as string)).toEqual({ code: CODE, attemptId: expect.any(String) });
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: expect.objectContaining({ facingMode: { ideal: 'environment' } }) }));

    // «Siguiente» vuelve solo al lector; el mismo boleto, aún enfrente, no se relee de inmediato.
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.queryByTestId('door-result')).toBeNull();
    expect(screen.getByTestId('door-video')).toBeInTheDocument();
    await frames();
    expect(posted('/scan')).toHaveLength(1);
    expect(getUserMedia).toHaveBeenCalledTimes(1);
    // El siguiente de la fila sí.
    cam.frame = 'A'.repeat(22);
    await resolved();
    expect(posted('/scan')).toHaveLength(2);
  });

  it('el boleto que SIGUE a la vista tras «Siguiente» no se relee; si sale y vuelve, sí', async () => {
    const wait = () => act(() => new Promise((r) => setTimeout(r, SAME_CODE_PAUSE_MS + 300)));
    await openScanner();
    cam.frame = QR;
    await resolved();
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await wait();
    expect(posted('/scan')).toHaveLength(1);
    cam.frame = null;
    await wait();
    cam.frame = QR;
    await resolved();
    expect(posted('/scan')).toHaveLength(2);
  });

  it('un QR que no es boleto ⇒ «No reconocido» sin llamar al servidor', async () => {
    await openScanner();
    cam.frame = 'https://ejemplo.test/otra-cosa';
    await resolved();
    expect(screen.getByRole('heading', { name: 'No reconocido' })).toBeInTheDocument();
    expect(posted('/scan')).toHaveLength(0);
  });

  it('salir del lector apaga la cámara', async () => {
    await openScanner();
    await waitFor(() => expect(cam.reads).toBeGreaterThan(0));
    await userEvent.click(screen.getByRole('button', { name: /Volver/ }));
    expect(stopTrack).toHaveBeenCalled();
  });

  it('CSB-83: sin cámara ⇒ texto literal, «Usar foto» y búsqueda', async () => {
    getUserMedia.mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    await openScanner();
    expect(await screen.findByText('No se pudo abrir la cámara. Toma una foto del QR o busca por nombre.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Buscar por nombre o número de compra' })).toBeInTheDocument();
    const input = screen.getByLabelText('Usar foto');
    const file = new File(['x'], 'qr.png', { type: 'image/png' });
    cam.photo = null;
    fireEvent.change(input, { target: { files: [file] } });
    expect(await screen.findByText(/No se leyó ningún QR en la foto/)).toBeInTheDocument();
    cam.photo = QR;
    fireEvent.change(input, { target: { files: [file] } });
    await resolved();
    expect(screen.getByRole('heading', { name: 'Pasa' })).toBeInTheDocument();
  });
});

const PASS = { kind: 'pass', date: null, used: 1, entries: 3 };
const CASES: [string, Record<string, unknown>, string, string][] = [
  ['ok boleto', {}, 'Pasa', 'Go in'],
  ['ok pase', PASS, 'PASE ANUAL · Entrada prioritaria', 'ANNUAL PASS · Priority entry'],
  ['already boleto', { result: 'already' }, 'Ya entró a las 10:32', 'Already in at 10:32'],
  ['already pase', { result: 'already', ...PASS }, 'Ya usó esta edición (10:32)', 'Already used for this edition (10:32)'],
  ['too_early', { result: 'too_early', arrivedAt: null, opensFor: '2027-04-17T15:30:00.000Z' }, 'Entra desde las 9:30', 'Entry from 9:30'],
  ['used_up', { result: 'used_up', ...PASS, used: 3 }, 'Pase sin entradas', 'No entries left on this pass'],
  ['wrong_day', { result: 'wrong_day', date: '2027-04-18' }, 'Es para otro día: domingo 18 de abril', 'For another day: Sunday 18 April'],
  ['not_paid', { result: 'not_paid' }, 'Pago sin terminar: no pasa', 'Payment not finished: no entry'],
  ['void', { result: 'void' }, 'No válido', 'Not valid'],
  ['other_event', { result: 'other_event' }, 'No es de este evento', 'Not for this event'],
  ['unknown', { result: 'unknown', kind: null, id: null, attendee: null, number: null }, 'No reconocido', 'Not recognised'],
];

describe('resultados (CSB-83: los textos del anexo en es y en)', () => {
  it.each(CASES)('%s', async (_name, patch, es, en) => {
    scanAnswer = () => json({ ...BASE, ...patch });
    for (const [lang, title, next] of [['es', es, 'Siguiente'], ['en', en, 'Next']] as const) {
      window.localStorage.setItem('cs-mostrador-lang', lang);
      render(<MostradorClient token="ENLACE" />);
      await userEvent.click(await screen.findByRole('button', { name: lang === 'es' ? 'Escanear' : 'Scan' }));
      cam.frame = QR;
      const box = await resolved();
      expect(within(box).getByRole('heading')).toHaveTextContent(title);
      expect(within(box).getByRole('button', { name: next })).toBeInTheDocument();
      cam.frame = null;
      cleanup();
    }
  });

  it('CSB-23: el pase no se ve como un boleto y «ya entró» no se distingue solo por color', async () => {
    const seen: { html: string; text: string }[] = [];
    for (const patch of [{}, PASS, { result: 'already' }]) {
      scanAnswer = () => json({ ...BASE, ...patch });
      await openScanner();
      cam.frame = QR;
      const box = await resolved();
      seen.push({ html: box.innerHTML, text: box.textContent! });
      cam.frame = null;
      cleanup();
    }
    const [ticket, pass, already] = seen as [(typeof seen)[0], (typeof seen)[0], (typeof seen)[0]];
    expect(pass.text).toContain('★');
    expect(pass.html).toContain('border-double');
    expect(ticket.text).not.toContain('★');
    expect(ticket.html).not.toContain('border-double');
    expect(already.text).toContain('!');
    expect(ticket.text).toContain('✓');
  });

  it('menor: «Menor de edad», nombre y compra', async () => {
    scanAnswer = () => json({ ...BASE, isMinor: true });
    await openScanner();
    cam.frame = QR;
    const box = await resolved();
    expect(box).toHaveTextContent('Menor de edad');
    expect(box).toHaveTextContent('Persona Inventada');
    expect(box).toHaveTextContent('CS-000123');
  });

  it('un `result` desconocido nunca se pinta como «Pasa»', async () => {
    scanAnswer = () => json({ ...BASE, result: 'maybe' });
    await openScanner();
    cam.frame = QR;
    const box = await resolved();
    expect(box).toHaveTextContent('No se pudo completar. Inténtalo de nuevo.');
    expect(within(box).queryByRole('heading', { name: 'Pasa' })).toBeNull();
  });
});

describe('sin red', () => {
  it('«Sin conexión: usa la lista de respaldo.», y «Reintentar» manda el mismo código', async () => {
    scanAnswer = () => Promise.reject(new TypeError('Failed to fetch'));
    await openScanner();
    cam.frame = QR;
    const box = await resolved();
    expect(within(box).getByRole('heading', { name: 'Sin conexión: usa la lista de respaldo.' })).toBeInTheDocument();
    scanAnswer = () => json(BASE);
    await userEvent.click(within(box).getByRole('button', { name: 'Reintentar' }));
    await resolved();
    expect(screen.getByRole('heading', { name: 'Pasa' })).toBeInTheDocument();
    const [first, second] = posted('/scan').map((c) => c.init.body as string);
    expect(JSON.parse(first!)).toEqual({ code: CODE, attemptId: expect.any(String) });
    expect(second).toBe(first);
  });

  it('una petición colgada se corta a los 10 s y dice sin conexión', async () => {
    scanAnswer = () => json(BASE);
    await openScanner();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) =>
      new Promise((_ok, fail) => init.signal!.addEventListener('abort', () => fail(new DOMException('abort', 'AbortError')))),
    );
    cam.frame = QR;
    await result();
    await act(() => vi.advanceTimersByTimeAsync(10_100));
    expect(screen.getByRole('heading', { name: 'Sin conexión: usa la lista de respaldo.' })).toBeInTheDocument();
  });

  it('401 al escanear ⇒ enlace vencido y se borra', async () => {
    scanAnswer = () => json({}, 401);
    await openScanner();
    cam.frame = QR;
    expect(await screen.findByText('Enlace vencido')).toBeInTheDocument();
    expect(window.localStorage.getItem('cs-mostrador-link')).toBeNull();
    expect(stopTrack).toHaveBeenCalled();
  });
});

describe('búsqueda y «Marcar llegada»', () => {
  const ITEM = { kind: 'day', id: 't-1', attendee: 'Persona Inventada', isMinor: false, number: 'CS-000123', origin: 'online', date: '2027-04-17', arrivedAt: null, used: null, entries: null };
  const open = async () => {
    render(<MostradorClient token="ENLACE" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Buscar por nombre o número de compra' }));
    return screen.getByRole('searchbox');
  };

  it('con 2 letras no pregunta; con 3 sí, y «Marcar llegada» llama `checkin` y muestra el resultado', async () => {
    ticketsAnswer = { items: [ITEM, { ...ITEM, kind: 'pass', id: 'p-1', attendee: 'Otra Inventada', date: null, used: 1, entries: 3, arrivedAt: '2027-04-17T16:32:00.000Z' }] };
    const box = await open();
    await userEvent.type(box, 'pe');
    await act(() => new Promise((r) => setTimeout(r, 450)));
    expect(calls.some((c) => c.url.includes('/tickets?'))).toBe(false);
    await userEvent.type(box, 'r');
    const rows = await screen.findAllByTestId('door-row');
    expect(calls.at(-1)!.url).toContain('/tickets?q=per');
    expect(rows[1]).toHaveTextContent('Ya usó esta edición (10:32)');
    expect(rows[1]).toHaveTextContent('Pase anual');
    expect(rows[1]).toHaveTextContent('Usadas 1 de 3');
    expect(within(rows[1]!).queryByRole('button')).toBeNull();
    await userEvent.click(within(rows[0]!).getByRole('button', { name: /Marcar llegada/ }));
    await resolved();
    expect(screen.getByRole('heading', { name: 'Pasa' })).toBeInTheDocument();
    expect(JSON.parse(posted('/checkin')[0]!.init.body as string)).toEqual({ kind: 'day', id: 't-1', attemptId: expect.any(String) });
    // «Siguiente» ⇒ búsqueda limpia.
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByTestId('door-row')).toBeNull();
  });
});
