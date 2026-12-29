/** `redactBody`: el cuerpo con un secreto (la liga de los boletos) no se escribe en el log del adaptador local. */
import { Logger } from '@nestjs/common';
import { NoopMailAdapter } from '../src/modules/mail/noop-mail.adapter';

describe('NoopMailAdapter', () => {
  afterEach(() => jest.restoreAllMocks());

  it('con `redactBody` no escribe el cuerpo; sin él, sigue escribiéndolo', async () => {
    const lines: string[] = [];
    jest.spyOn(Logger.prototype, 'log').mockImplementation((m: unknown) => void lines.push(String(m)));
    jest.spyOn(Logger.prototype, 'debug').mockImplementation((m: unknown) => void lines.push(String(m)));
    const mail = new NoopMailAdapter();
    await mail.send({ to: 'a@csb.local', subject: 'S', html: '', text: 'liga#t=secreto', redactBody: true });
    expect(lines.join('\n')).not.toContain('secreto');
    await mail.send({ to: 'a@csb.local', subject: 'S', html: '', text: 'liga#t=visible' });
    expect(lines.join('\n')).toContain('visible');
  });
});
