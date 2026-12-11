import { S3PhotoErrorStore } from '../src/modules/photo/photo-error-store';

const mk = (env: Record<string, string>) => new S3PhotoErrorStore({ get: (k: string) => env[k] } as never);

describe('S3PhotoErrorStore.enabled (FT-27, FO-S2)', () => {
  const saved = { ...process.env };
  beforeEach(() => { delete process.env.PHOTO_KEEP_ERRORS; delete process.env.PHOTO_ERRORS_BUCKET; });
  afterAll(() => { process.env = saved; });
  it('apagado por defecto (variable ausente)', () => expect(mk({ PHOTO_ERRORS_BUCKET: 'b' }).enabled).toBe(false));
  it('sin PHOTO_ERRORS_BUCKET no se guarda aunque esté en true', () => expect(mk({ PHOTO_KEEP_ERRORS: 'true' }).enabled).toBe(false));
  it('solo true + bucket lo encienden; cualquier otro valor lo deja apagado', () => {
    expect(mk({ PHOTO_KEEP_ERRORS: 'true', PHOTO_ERRORS_BUCKET: 'b' }).enabled).toBe(true);
    expect(mk({ PHOTO_KEEP_ERRORS: 'yes', PHOTO_ERRORS_BUCKET: 'b' }).enabled).toBe(false);
  });
});
