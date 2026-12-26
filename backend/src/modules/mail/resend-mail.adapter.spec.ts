import { ResendMailAdapter } from './resend-mail.adapter';

/**
 * DEPS-DOMUTILS — el cuerpo que el adaptador entrega al SDK, con sus claves EXACTAS. El texto plano lo ponen
 * nuestras plantillas; ⛔ nunca `react`: esa opción es la única que hace al SDK cargar `@react-email/render`
 * (y con él `html-to-text` → `htmlparser2` → `domutils`, forzada por `override` a una mayor que no usan).
 */
describe('ResendMailAdapter → emails.send', () => {
  const run = async (msg: Parameters<ResendMailAdapter['send']>[0]) => {
    const adapter = new ResendMailAdapter('re_test', 'TCG <x@y.z>');
    const send = jest.fn(async (_body: Record<string, unknown>, _opts?: unknown) => ({ data: { id: 'm1' }, error: null }));
    (adapter as unknown as { resend: { emails: { send: typeof send } } }).resend = { emails: { send } };
    await adapter.send(msg);
    return send.mock.calls[0];
  };

  it('mensaje mínimo', async () => {
    const [body, opts] = await run({ to: 't@x', subject: 's', html: '<p>h</p>', text: 't' });
    expect(Object.keys(body).sort()).toEqual(['from', 'html', 'subject', 'text', 'to']);
    expect(body.text).toBe('t');
    expect(opts).toBeUndefined();
  });

  it('mensaje con todo lo opcional', async () => {
    const [body, opts] = await run({
      to: 't@x',
      subject: 's',
      html: '<p>h</p>',
      text: 't',
      from: 'o@y.z',
      cc: 'c@y.z',
      headers: { 'List-Unsubscribe': '<mailto:u@y.z>' },
      attachments: [{ filename: 'a.pdf', content: Buffer.from('x'), contentType: 'application/pdf' }],
      idempotencyKey: 'k1',
    });
    expect(Object.keys(body).sort()).toEqual(['attachments', 'cc', 'from', 'headers', 'html', 'subject', 'text', 'to']);
    expect(opts).toEqual({ idempotencyKey: 'k1' });
  });
});
