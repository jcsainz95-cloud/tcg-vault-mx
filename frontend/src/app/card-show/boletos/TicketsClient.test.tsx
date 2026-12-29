/**
 * §CARDSHOW-BOLETOS E2 · «mis boletos» (CSB-13, CSB-14, CSB-38): un QR por boleto o pase que SE DECODIFICA a la liga de
 * §4, nada sin pago, la llave solo en la cabecera.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import { TicketsClient } from './TicketsClient';

/** Lee el QR dibujado como lo haría una cámara: del dibujo a píxeles y de ahí al texto. */
function decode(svg: Element): string {
  const size = Number(svg.getAttribute('viewBox')!.split(' ')[2]);
  const scale = 4;
  const w = size * scale;
  const px = new Uint8ClampedArray(w * w).fill(255);
  for (const [, x, y] of svg.querySelector('path')!.getAttribute('d')!.matchAll(/M(\d+) (\d+)/g)) {
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) px[(Number(y) * scale + dy) * w + Number(x) * scale + dx] = 0;
  }
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(px, w, w)))).getText();
}

const TICKETS = [
  { label: 'Ana Prueba', date: '2027-04-17', tier: 'early', code: 'zUWwgLxDBYpKmWcG29L4uQ', status: 'valid' },
  { label: 'Beto Prueba', date: '2027-04-18', tier: 'early', code: 'AAWwgLxDBYpKmWcG29L4_-', status: 'valid' },
];
const ORDER = { number: 'CS-000001', status: 'paid', kind: 'day', totalCents: 12000, buyerEmailMasked: 'a***@e***.test', tickets: TICKETS };
let answers: (() => Response)[];
let seen: { url: string; headers: Record<string, string> }[];
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
const open = (url = '/card-show/boletos?o=o-1#t=TOK-SECRETO') => {
  window.history.replaceState(null, '', url);
  return render(<TicketsClient />);
};

beforeEach(() => {
  answers = [() => json(ORDER)];
  seen = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    seen.push({ url, headers: init?.headers as Record<string, string> });
    return (answers.length > 1 ? answers.shift()! : answers[0])();
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('«Mis boletos»', () => {
  it('pagada: un QR por boleto, rotulado, que decodifica a la liga del boleto', async () => {
    open();
    const qrs = await screen.findAllByRole('img', { name: /Código QR/ });
    expect(qrs.map((q) => q.getAttribute('aria-label'))).toEqual(['Código QR de Ana Prueba, Sábado, 17 de abril', 'Código QR de Beto Prueba, Domingo, 18 de abril']);
    expect(qrs.map(decode)).toEqual(TICKETS.map((t) => `https://tcghunt.mx/card-show/boleto#${t.code}`));
  });

  it('CSB-38: junto a cada QR, a la vista y sin abrir nada, qué decir si no se lee en la puerta', async () => {
    open();
    const qrs = await screen.findAllByRole('img', { name: /Código QR/ });
    const texts = screen.getAllByText('Si tu QR no se lee en la puerta, di tu nombre o tu número de compra.');
    expect(texts).toHaveLength(qrs.length);
    texts.forEach((t, i) => {
      // En la misma tarjeta que su QR (una captura de ese boleto lo incluye) y sin nada que lo esconda al imprimir.
      expect(t.closest('li')).toBe(qrs[i].closest('li'));
      expect(t.closest('details, [hidden], [aria-hidden="true"]')).toBeNull();
      expect(t.className).not.toMatch(/hidden|sr-only/);
    });
  });

  it('CSB-38: sin QR (sin pago) no se habla de la puerta', async () => {
    answers = [() => json({ ...ORDER, status: 'expired' })];
    open();
    await screen.findByText('Esta compra venció y no tiene boletos.');
    expect(screen.queryByText(/no se lee en la puerta/)).toBeNull();
  });

  it('pagada: «Qué sigue» con correo y spam, reenviar a cada quien, puerta y el contacto de la página (EV §5)', async () => {
    window.history.replaceState(null, '', '/card-show/boletos?o=o-1#t=TOK-SECRETO');
    render(<TicketsClient contact={{ email: 'ayuda@ejemplo.test', whatsapp: '525500000000' }} />);
    const next = (await screen.findByRole('heading', { name: 'Qué sigue' })).parentElement as HTMLElement;
    expect(next).toHaveTextContent('Revisa tu correo (y la carpeta de spam)');
    expect(next).toHaveTextContent('Reenvía a cada quien sus boletos: hay un QR por persona y por día.');
    expect(next).toHaveTextContent('Enseña el QR en la puerta.');
    expect(within(next).getByRole('link', { name: 'ayuda@ejemplo.test' })).toHaveAttribute('href', 'mailto:ayuda@ejemplo.test');
    expect(within(next).getByRole('link', { name: /WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/525500000000');
  });

  it('pase sin contacto configurado: habla de «su pase» y no inventa contacto', async () => {
    answers = [() => json({ ...ORDER, kind: 'pass', tickets: [{ label: 'Ana Prueba', code: TICKETS[0].code, status: 'valid', used: 0, entries: 3 }] })];
    open();
    const next = (await screen.findByRole('heading', { name: 'Qué sigue' })).parentElement as HTMLElement;
    expect(next).toHaveTextContent('Reenvía a cada quien su pase.');
    expect(within(next).queryByRole('link')).toBeNull();
  });

  it('sin pago confirmado no hay «Qué sigue»', async () => {
    answers = [() => json({ ...ORDER, status: 'expired' })];
    open();
    await screen.findByText('Esta compra venció y no tiene boletos.');
    expect(screen.queryByRole('heading', { name: 'Qué sigue' })).toBeNull();
  });

  it('la llave viaja solo en la cabecera y no se guarda', async () => {
    open();
    await screen.findAllByRole('img', { name: /Código QR/ });
    expect(seen[0].url).toContain('/card-show/orders/o-1');
    expect(seen[0].url).not.toContain('TOK-SECRETO');
    expect(seen[0].headers['X-CS-Order-Token']).toBe('TOK-SECRETO');
    expect(JSON.stringify([{ ...window.sessionStorage }, { ...window.localStorage }])).not.toContain('TOK-SECRETO');
    expect(document.body.innerHTML).not.toContain(TICKETS[0].code);
  });

  it('Pase anual: rótulo «Pase anual» y entradas usadas', async () => {
    answers = [() => json({ ...ORDER, kind: 'pass', tickets: [{ label: 'Ana Prueba', code: TICKETS[0].code, status: 'valid', used: 1, entries: 3 }] })];
    open();
    expect(await screen.findByRole('img', { name: 'Código QR de Ana Prueba, Pase anual' })).toBeInTheDocument();
    expect(screen.getByText('Usadas 1 de 3')).toBeInTheDocument();
  });

  it('pago pendiente: lo dice, vuelve a consultar sola con pausa creciente y al confirmarse enseña los QR', async () => {
    vi.useFakeTimers();
    const pending = () => json({ ...ORDER, status: 'pending', tickets: TICKETS.map((t) => ({ ...t, code: null, status: 'reserved' })) });
    answers = [pending, pending, () => json(ORDER)];
    open();
    const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await tick(0);
    expect(screen.getByText(/Pago pendiente/)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Código QR/ })).toBeNull();
    await tick(3_000);
    expect(seen).toHaveLength(2);
    await tick(4_000);
    expect(seen).toHaveLength(2); // la segunda pausa es más larga
    await tick(1_000);
    expect(seen).toHaveLength(3);
    vi.useRealTimers();
    expect(await screen.findAllByRole('img', { name: /Código QR/ })).toHaveLength(2);
  });

  it.each([
    ['expired', 'Esta compra venció y no tiene boletos.'],
    ['refunded', 'Esta compra se reembolsó. Sus boletos ya no sirven.'],
    ['disputed', 'Esta compra está en aclaración con el banco. Sus boletos no sirven.'],
    ['cancelled', 'Esta compra se canceló. No tiene boletos.'],
  ])('%s: lo dice sin QR', async (status, text) => {
    answers = [() => json({ ...ORDER, status })];
    open();
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /Código QR/ })).toBeNull();
  });

  const AUTO = 'Recibimos tu pago, pero no pudimos completar tu compra: no se emitieron boletos ni pases. Te devolvemos todo; tu banco puede tardar unos días en reflejarlo.';

  it.each(['expired', 'refunded', 'pending'])('CSB-76 `autoRefund` (%s): «se devolvió todo», sin «Esta compra venció», sin QR', async (status) => {
    answers = [() => json({ ...ORDER, status, autoRefund: true, tickets: [] })];
    open();
    expect(await screen.findByText(AUTO)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Esta compra venció|Pago pendiente|Sus boletos ya no sirven/);
    expect(screen.queryByRole('img', { name: /Código QR/ })).toBeNull();
  });

  it.each(['/card-show/boletos', '/card-show/boletos?o=o-1', '/card-show/boletos#t=x'])('%s: liga incompleta, mensaje claro y ninguna consulta', async (url) => {
    open(url);
    expect(await screen.findByText('Esta liga no sirve. Ábrela tal como te llegó en el correo.')).toBeInTheDocument();
    expect(seen).toHaveLength(0);
  });

  it('llave mala (404): el mismo mensaje, sin detalles', async () => {
    answers = [() => json({ error: { code: 'NOT_FOUND' } }, 404)];
    open();
    expect(await screen.findByText('Esta liga no sirve. Ábrela tal como te llegó en el correo.')).toBeInTheDocument();
  });

  it('liga que no sirve: se llega a «Reenviar mis boletos»', async () => {
    open('/card-show/boletos');
    expect(await screen.findByRole('link', { name: 'Reenviar mis boletos' })).toHaveAttribute('href', '/card-show/reenviar');
  });

  it('sin conexión: se puede reintentar', async () => {
    answers = [() => json({}, 503), () => json(ORDER)];
    open();
    (await screen.findByRole('button', { name: 'Reintentar' })).click();
    await waitFor(() => expect(screen.getAllByRole('img', { name: /Código QR/ })).toHaveLength(2));
  });
});
