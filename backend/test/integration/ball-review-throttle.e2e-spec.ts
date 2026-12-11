/** BALL-20: tope de 60 req/min de la lista de revisión (el relajo de pruebas se re-activa explícitamente, como `auth-throttle`). Propiedad: backend. */
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

jest.setTimeout(120_000);

describe('E2E — §BALL tope de la lista de revisión', () => {
  let h: E2EHarness;
  let prev: string | undefined;
  let admin: string;

  beforeAll(async () => {
    prev = process.env.E2E_ENABLE_THROTTLER;
    process.env.E2E_ENABLE_THROTTLER = 'true';
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
  });
  afterAll(async () => {
    if (prev === undefined) delete process.env.E2E_ENABLE_THROTTLER;
    else process.env.E2E_ENABLE_THROTTLER = prev;
    if (h) await h.close();
  });

  it('60 lecturas pasan y la 61 ⇒ 429', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 61; i++) codes.push((await h.api('GET', '/admin/inventory/pattern-review?limit=1', { token: admin })).status);
    expect(codes.slice(0, 60).every((c) => c === 200)).toBe(true);
    expect(codes[60]).toBe(429);
  });
});
