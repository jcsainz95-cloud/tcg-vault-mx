/**
 * §FRENO-RETENCION «Tope» (FR-18): el CSV adjunto de un bloque C recortado y cómo sale por el adaptador de correo.
 * Sin red: `fetch` se sustituye por un doble que captura el cuerpo.
 */
import { brakeCsv } from '../src/modules/spend-alerts/spend-digest-cap';
import { ResendMailAdapter } from '../src/modules/mail/resend-mail.adapter';

const BOM = '﻿';

describe('CSV «precios por revisar»', () => {
  const unheld = [
    { label: 'Carta A 1 (Set Uno) · Normal', fromCents: 10_000, toCents: 123_456_705 },
    { label: '=HYPERLINK("x") 2 (Set, Dos) · Normal · PSA10', fromCents: null, toCents: 5 },
  ];
  const run = [{ label: 'Carta C 3 (Set Uno) · Normal', fromCents: 7_000, toCents: null }];

  it.each([
    ['es', 'precios-por-revisar-2036-03-02.csv', 'Grupo,Carta,Mercado antes (MXN),Mercado ahora (MXN)', 'Sin retener', 'Sin revisar'],
    ['en', 'prices-to-review-2036-03-02.csv', 'Group,Card,Market before (MXN),Market now (MXN)', 'Not held', 'Unchecked'],
  ] as const)('%s: nombre, BOM, cabecera, orden, pesos con 2 decimales, vacío sin mercado y sin fórmulas vivas', (l, filename, header, notHeld, unchecked) => {
    const a = brakeCsv('2036-03-02', unheld, run, l);
    expect(a.filename).toBe(filename);
    expect(a.contentType).toBe('text/csv');
    expect([...a.content.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(a.content.toString('utf8')).toBe(
      `${BOM}${header}\n` +
        `${notHeld},Carta A 1 (Set Uno) · Normal,100.00,1234567.05\n` +
        `${notHeld},"'=HYPERLINK(""x"") 2 (Set, Dos) · Normal · PSA10",,0.05\n` +
        `${unchecked},Carta C 3 (Set Uno) · Normal,70.00,\n`,
    );
  });

  it('el adaptador entrega el adjunto al proveedor como `text/csv`', async () => {
    const real = global.fetch;
    const fetchDouble = jest.fn(async (_url: unknown, _init?: { body?: unknown }) => new Response(JSON.stringify({ id: 'm1' }), { status: 200 }));
    global.fetch = fetchDouble as unknown as typeof fetch;
    try {
      const a = brakeCsv('2036-03-02', unheld, run, 'es');
      await new ResendMailAdapter('llave-inventada', 'TCG <x@y.z>').send({ to: 't@x.test', subject: 's', html: '<p>h</p>', text: 't', attachments: [a] });
    } finally {
      global.fetch = real;
    }
    const body = JSON.parse(String(fetchDouble.mock.calls[0][1]?.body)) as { attachments: { filename: string; content_type: string; content: { data: number[] } }[] };
    expect(body.attachments).toHaveLength(1);
    expect(body.attachments[0].filename).toBe('precios-por-revisar-2036-03-02.csv');
    expect(body.attachments[0].content_type).toBe('text/csv');
    expect(Buffer.from(body.attachments[0].content.data).toString('utf8')).toContain('Sin retener');
  });
});
