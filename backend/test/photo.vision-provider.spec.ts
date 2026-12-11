/**
 * photo.vision-provider.spec.ts — §FOTO FT-12/13/26/40 y FT-A6/FT-A7: lo que sale hacia Anthropic, reintentos y la llave. `fetch` SIMULADO (nunca red).
 */
import { ANTHROPIC_URL, AnthropicVisionProvider, VISION_SYSTEM_PROMPT, VisionUnavailableError, visionUserText } from '../src/modules/photo/vision.provider';

const okBody = { content: [{ type: 'text', text: '{"ok":1}' }], usage: { input_tokens: 1200, output_tokens: 80 }, model: 'claude-haiku-5-5' };
const resp = (status: number, body: unknown = okBody) => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;
const SECRET = 'sk-ant-test-0123456789';
const img = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const mk = (fetchImpl: jest.Mock, extra: Record<string, unknown> = {}) => {
  const sleeps: number[] = [];
  const p = new AnthropicVisionProvider({ apiKey: SECRET, model: 'claude-haiku-5-5', fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async (ms) => void sleeps.push(ms), ...extra });
  return { p, sleeps };
};

describe('FT-13 · llave solo del entorno', () => {
  it('sin llave ⇒ apagado y call lanza Unavailable', async () => {
    const f = jest.fn();
    const prev = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;
    const q = new AnthropicVisionProvider({ fetchImpl: f as unknown as typeof fetch });
    expect(q.enabled).toBe(false);
    await expect(q.call({ imageJpeg: img })).rejects.toBeInstanceOf(VisionUnavailableError);
    expect(f).not.toHaveBeenCalled();
    if (prev !== undefined) process.env.ANTHROPIC_API_KEY = prev;
  });
  it('el modelo sale del entorno', async () => {
    const f = jest.fn().mockResolvedValue(resp(200));
    const prev = process.env.ANTHROPIC_VISION_MODEL;
    process.env.ANTHROPIC_VISION_MODEL = 'claude-otro-modelo';
    const p = new AnthropicVisionProvider({ apiKey: SECRET, fetchImpl: f as unknown as typeof fetch });
    await p.call({ imageJpeg: img });
    expect(JSON.parse(f.mock.calls[0][1].body).model).toBe('claude-otro-modelo');
    if (prev === undefined) delete process.env.ANTHROPIC_VISION_MODEL;
    else process.env.ANTHROPIC_VISION_MODEL = prev;
  });
});

describe('FT-26 / FT-A7 · lo único que sale es la imagen y el prompt fijo', () => {
  it('el cuerpo = modelo + prompt fijo + imagen base64 + frase fija; sin id, sin shotId, sin herramientas', async () => {
    const f = jest.fn().mockResolvedValue(resp(200));
    const { p } = mk(f);
    const out = await p.call({ imageJpeg: img, kindHint: 'sealed' });
    expect(out).toMatchObject({ inputTokens: 1200, outputTokens: 80, model: 'claude-haiku-5-5', text: '{"ok":1}' });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe(ANTHROPIC_URL);
    const body = JSON.parse(init.body);
    expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'system', 'thinking']);
    expect(body.system).toBe(VISION_SYSTEM_PROMPT);
    expect(body.tools).toBeUndefined();
    expect(body.messages).toHaveLength(1);
    const [image, text] = body.messages[0].content;
    expect(image).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img.toString('base64') } });
    expect(text).toEqual({ type: 'text', text: visionUserText('sealed') });
    // La llave viaja SOLO en la cabecera, nunca en el cuerpo.
    expect(init.body).not.toContain(SECRET);
    expect(init.headers['x-api-key']).toBe(SECRET);
    expect(Object.keys(init.headers).sort()).toEqual(['anthropic-version', 'content-type', 'x-api-key']);
  });
  it('el prompt fijo no contiene datos de usuario y la frase sin hint es fija', () => {
    expect(visionUserText()).toBe('Identify the item in the image.');
    expect(VISION_SYSTEM_PROMPT).not.toMatch(/user|usuario|folio|precio|cost/i);
  });
});

describe('FT-40 · reintentos 1 s / 3 s solo en 429/5xx/timeout', () => {
  it('429 → 503 → ok: 3 intentos, esperas 1000 y 3000', async () => {
    const f = jest.fn().mockResolvedValueOnce(resp(429)).mockResolvedValueOnce(resp(503)).mockResolvedValueOnce(resp(200));
    const { p, sleeps } = mk(f);
    await expect(p.call({ imageJpeg: img })).resolves.toMatchObject({ text: '{"ok":1}' });
    expect(f).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1000, 3000]);
  });
  it('red caída (timeout) en todos los intentos ⇒ Unavailable tras 3 intentos', async () => {
    const f = jest.fn().mockRejectedValue(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
    const { p, sleeps } = mk(f);
    await expect(p.call({ imageJpeg: img })).rejects.toBeInstanceOf(VisionUnavailableError);
    expect(f).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1000, 3000]);
  });
  it('400/401 NO se reintentan', async () => {
    for (const st of [400, 401, 404]) {
      const f = jest.fn().mockResolvedValue(resp(st));
      const { p, sleeps } = mk(f);
      await expect(p.call({ imageJpeg: img })).rejects.toBeInstanceOf(VisionUnavailableError);
      expect(f).toHaveBeenCalledTimes(1);
      expect(sleeps).toEqual([]);
    }
  });
  it('FT-A6: ni el error ni el log contienen la llave', async () => {
    const logs: string[] = [];
    const spy = jest.spyOn(process.stdout, 'write').mockImplementation((c: unknown) => (logs.push(String(c)), true));
    const f = jest.fn().mockRejectedValue(new Error(`boom ${SECRET}`));
    const { p } = mk(f);
    let msg = '';
    try {
      await p.call({ imageJpeg: img });
    } catch (e) {
      msg = (e as Error).message;
    }
    spy.mockRestore();
    expect(msg).not.toContain(SECRET);
    expect(logs.join('')).not.toContain(SECRET);
  });
});
