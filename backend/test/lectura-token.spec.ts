/**
 * 🔒 §LECTURA (API_CONTRACT_LECTURA §3, LEC-1/2/3/4/7/13 en su parte pura): la puerta de tokens por ALCANCE, el límite de 120/h,
 * `Retry-After`, el formato del claro y las proyecciones. Sin BD: Prisma mockeado; el reloj se inyecta.
 */
import { ExecutionContext } from '@nestjs/common';
import { BusinessException } from '../src/common/business.exception';
import { hashToken } from '../src/modules/marketing/token-crypto';
import { SlidingWindowCounter } from '../src/modules/marketing/rate-limiter';
import { FINANCE_SCOPE, MARKETING_SCOPE, MarketingTokenService } from '../src/modules/marketing/marketing-token.service';
import { FinanceReaderTokenGuard } from '../src/modules/lectura/finance-reader-token.guard';
import { generateLecturaToken, LECTURA_TOKEN_PREFIX } from '../src/modules/lectura/lectura-token-crypto';
import { assertRangeCap, parseTopLimit, projectFixedCosts, projectTop, singleQuery, truncateIp } from '../src/modules/lectura/lectura-projection';
import { toLecturaView } from '../src/modules/lectura/lectura-token-admin.service';

const CLEAR = `${LECTURA_TOKEN_PREFIX}x`.padEnd(48, 'b');
const NOW = new Date('2026-12-12T12:00:00Z');
type Row = { id: string; label: string; tokenHash: string; expiresAt: Date; revokedAt: Date | null; scope: string };
const row = (over: Partial<Row> = {}): Row => ({ id: 't1', label: 'asistente', tokenHash: hashToken(CLEAR), expiresAt: new Date('2030-01-01'), revokedAt: null, scope: 'finance-reader', ...over });
const mockPrisma = (r: Row | null) => ({ marketingApiToken: { findUnique: jest.fn().mockResolvedValue(r), update: jest.fn().mockResolvedValue({}) } }) as never;
const outcome = async (fn: () => Promise<unknown>): Promise<{ status: number; message?: string; details?: Record<string, unknown> }> => {
  try {
    await fn();
    return { status: 200 };
  } catch (e) {
    if (e instanceof BusinessException) return { status: e.getStatus(), message: e.message, details: e.details };
    throw e;
  }
};

describe('LEC-4/LEC-1/2/3 — MarketingTokenService.verify por alcance', () => {
  it('finance-reader ⇒ pasa con su alcance', async () => {
    const svc = new MarketingTokenService(mockPrisma(row()));
    await expect(svc.verify(CLEAR, '1.1.1.1', NOW, FINANCE_SCOPE)).resolves.toEqual({ id: 't1', label: 'asistente' });
  });
  it('LEC-4: un token marketing-reader en el alcance de lectura ⇒ 401 (y al revés)', async () => {
    const mk = new MarketingTokenService(mockPrisma(row({ scope: 'marketing-reader' })));
    expect((await outcome(() => mk.verify(CLEAR, '1.1.1.1', NOW, FINANCE_SCOPE))).status).toBe(401);
    const fin = new MarketingTokenService(mockPrisma(row({ scope: 'finance-reader' })));
    expect((await outcome(() => fin.verify(CLEAR, '1.1.1.1', NOW, MARKETING_SCOPE))).status).toBe(401);
    // por defecto (sin 4.º argumento) sigue siendo marketing: el comportamiento previo no cambia.
    expect((await outcome(() => fin.verify(CLEAR, '1.1.1.1', NOW))).status).toBe(401);
  });
  it('LEC-4: el token del otro alcance cuenta como fallo de IP (10 ⇒ 429)', async () => {
    const svc = new MarketingTokenService(mockPrisma(row({ scope: 'marketing-reader' })));
    for (let i = 0; i < 10; i++) await outcome(() => svc.verify(CLEAR, '8.8.8.8', new Date(NOW.getTime() + i), FINANCE_SCOPE));
    expect((await outcome(() => svc.verify(CLEAR, '8.8.8.8', new Date(NOW.getTime() + 11), FINANCE_SCOPE))).status).toBe(429);
  });
  it('LEC-S2: IP bloqueada por 12 tokens basura ⇒ la basura sigue en 429 y el token VÁLIDO desde esa IP pasa (en ambos alcances)', async () => {
    for (const scope of [FINANCE_SCOPE, MARKETING_SCOPE]) {
      const svc = new MarketingTokenService(mockPrisma(row({ scope })));
      // el `findUnique` responde solo al hash del token bueno; el resto es basura.
      const find = jest.fn().mockImplementation(async ({ where }: { where: { tokenHash: string } }) => (where.tokenHash === hashToken(CLEAR) ? row({ scope }) : null));
      (svc as unknown as { prisma: unknown }).prisma = { marketingApiToken: { findUnique: find, update: jest.fn().mockResolvedValue({}) } };
      const statuses: number[] = [];
      for (let i = 0; i < 12; i++) statuses.push((await outcome(() => svc.verify(`basura${i}`, '9.9.9.9', new Date(NOW.getTime() + i), scope))).status);
      expect(statuses).toEqual([...Array(10).fill(401), 429, 429]);
      expect((await outcome(() => svc.verify(CLEAR, '9.9.9.9', new Date(NOW.getTime() + 20), scope))).status).toBe(200);
      expect((await outcome(() => svc.verify('basura-otra', '9.9.9.9', new Date(NOW.getTime() + 21), scope))).status).toBe(429);
      expect((await outcome(() => svc.verify(undefined, '9.9.9.9', new Date(NOW.getTime() + 22), scope))).status).toBe(429);
    }
  });
  it('LEC-1/2/3: faltante, inexistente, revocado y caducado ⇒ 401 con el MISMO mensaje genérico', async () => {
    const msgs = new Set<string | undefined>();
    for (const [bearer, r] of [
      [undefined, row()],
      ['basura', null],
      [CLEAR, row({ revokedAt: new Date('2026-01-01') })],
      [CLEAR, row({ expiresAt: new Date('2026-12-12T11:59:59Z') })],
      [CLEAR, row({ scope: 'marketing-reader' })],
    ] as const) {
      const o = await outcome(() => new MarketingTokenService(mockPrisma(r)).verify(bearer, '2.2.2.2', NOW, FINANCE_SCOPE));
      expect(o.status).toBe(401);
      msgs.add(o.message);
    }
    expect([...msgs]).toEqual(['Invalid or missing token']);
  });
  it('LEC-2: caduca justo en expiresAt (reloj inyectado)', async () => {
    const svc = new MarketingTokenService(mockPrisma(row({ expiresAt: new Date('2026-12-12T12:00:00Z') })));
    expect((await outcome(() => svc.verify(CLEAR, '3.3.3.3', NOW, FINANCE_SCOPE))).status).toBe(401);
    expect((await outcome(() => svc.verify(CLEAR, '3.3.3.3', new Date(NOW.getTime() - 1), FINANCE_SCOPE))).status).toBe(200);
  });
  it('LEC-13: la petición 121 de la hora ⇒ 429 con retryAfterSeconds; la 120 todavía pasa; el límite de marketing sigue en 60', async () => {
    const svc = new MarketingTokenService(mockPrisma(row()));
    for (let i = 0; i < 120; i++) expect((await outcome(() => svc.verify(CLEAR, '4.4.4.4', new Date(NOW.getTime() + i), FINANCE_SCOPE))).status).toBe(200);
    const o = await outcome(() => svc.verify(CLEAR, '4.4.4.4', new Date(NOW.getTime() + 120), FINANCE_SCOPE));
    expect(o.status).toBe(429);
    expect(o.details?.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(o.details?.retryAfterSeconds).toBeLessThanOrEqual(3600);
    // pasada la hora, vuelve a dejar pasar.
    expect((await outcome(() => svc.verify(CLEAR, '4.4.4.4', new Date(NOW.getTime() + 3_700_000), FINANCE_SCOPE))).status).toBe(200);
    const mk = new MarketingTokenService(mockPrisma(row({ scope: 'marketing-reader' })));
    for (let i = 0; i < 60; i++) await mk.verify(CLEAR, '5.5.5.5', new Date(NOW.getTime() + i));
    expect((await outcome(() => mk.verify(CLEAR, '5.5.5.5', new Date(NOW.getTime() + 60)))).status).toBe(429);
  });
  it('LEC-13: los fallos de una IP no bloquean a otra', async () => {
    const svc = new MarketingTokenService(mockPrisma(null));
    for (let i = 0; i < 10; i++) await outcome(() => svc.verify('bad', '6.6.6.6', new Date(NOW.getTime() + i), FINANCE_SCOPE));
    expect((await outcome(() => svc.verify('bad', '6.6.6.6', new Date(NOW.getTime() + 11), FINANCE_SCOPE))).status).toBe(429);
    expect((await outcome(() => svc.verify('bad', '7.7.7.7', new Date(NOW.getTime() + 11), FINANCE_SCOPE))).status).toBe(401);
  });
});

describe('SlidingWindowCounter.retryAfterSeconds', () => {
  it('segundos hasta que el evento que estorba salga de la ventana (≥ 1)', () => {
    const w = new SlidingWindowCounter(10_000, 2);
    w.record('k', 0);
    w.record('k', 4_000);
    expect(w.retryAfterSeconds('k', 5_000)).toBe(5); // el de t=0 sale a los 10 s
    expect(w.retryAfterSeconds('nada', 5_000)).toBe(1);
  });
});

describe('FinanceReaderTokenGuard — Retry-After en 429 y bearer solo de la cabecera', () => {
  const http = (headers: Record<string, string>) => {
    const res = { setHeader: jest.fn() };
    const req: Record<string, unknown> = { headers, ip: '9.9.9.9', socket: {} };
    const context = { switchToHttp: () => ({ getRequest: () => req, getResponse: () => res }) } as unknown as ExecutionContext;
    return { req, res, context };
  };
  it('éxito ⇒ adjunta lecturaToken {id,label} sin claro ni hash', async () => {
    const guard = new FinanceReaderTokenGuard(new MarketingTokenService(mockPrisma(row())));
    const { req, context } = http({ authorization: `Bearer ${CLEAR}` });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.lecturaToken).toEqual({ id: 't1', label: 'asistente' });
    expect(JSON.stringify(req.lecturaToken)).not.toContain(CLEAR);
  });
  it('sin «Bearer » ⇒ 401', async () => {
    const guard = new FinanceReaderTokenGuard(new MarketingTokenService(mockPrisma(row())));
    expect((await outcome(() => guard.canActivate(http({ authorization: CLEAR }).context))).status).toBe(401);
  });
  it('429 ⇒ cabecera Retry-After entera ≥ 1', async () => {
    const guard = new FinanceReaderTokenGuard(new MarketingTokenService(mockPrisma(null)));
    for (let i = 0; i < 10; i++) await outcome(() => guard.canActivate(http({ authorization: 'Bearer bad' }).context));
    const h = http({ authorization: 'Bearer bad' });
    expect((await outcome(() => guard.canActivate(h.context))).status).toBe(429);
    expect(h.res.setHeader).toHaveBeenCalledWith('Retry-After', expect.stringMatching(/^[1-9]\d*$/));
  });
});

describe('LEC-7 — formato del claro y vista sin secretos', () => {
  it('tcghr_ + 32 bytes base64url (43 chars), distinto cada vez; su hash no lo contiene', () => {
    const a = generateLecturaToken();
    expect(a).toMatch(/^tcghr_[A-Za-z0-9_-]{43}$/);
    expect(generateLecturaToken()).not.toBe(a);
    expect(hashToken(a)).not.toContain(a.slice(6));
  });
  it('la vista no lleva token, hash ni ids de usuario; status derivado', () => {
    const base = { id: 'i', label: 'l', createdAt: new Date('2026-01-01'), expiresAt: new Date('2027-01-01'), revokedAt: null, lastUsedAt: null };
    const v = toLecturaView({ ...base, tokenHash: 'h', createdByUserId: 'u' } as never, NOW);
    expect(Object.keys(v).sort()).toEqual(['createdAt', 'expiresAt', 'id', 'label', 'lastUsedAt', 'revokedAt', 'status']);
    expect(v.status).toBe('active');
    expect(toLecturaView({ ...base, revokedAt: new Date() }, NOW).status).toBe('revoked');
    expect(toLecturaView({ ...base, expiresAt: new Date('2026-06-01') }, NOW).status).toBe('expired');
  });
});

describe('LEC-8/mas-vendido — proyecciones', () => {
  it('fixedCosts: solo {label,cents} por concepto + total + periodo; sin id ni nada más', () => {
    const out = projectFixedCosts({ period: { from: '2021-03-01', to: '2021-03-31' }, concepts: [{ id: 'uuid-secreto', name: 'Renta', cents: 1234, extra: 'nota' } as never], totalCents: 1234, configured: 1, missingCount: 0, conceptsCount: 1 } as never);
    expect(out).toEqual({ period: { from: '2021-03-01', to: '2021-03-31' }, concepts: [{ label: 'Renta', cents: 1234 }], totalCents: 1234 });
    expect(JSON.stringify(out)).not.toContain('uuid-secreto');
  });
  it('mas-vendido recorta las tres listas a limit', () => {
    const top = { sort: 'net', cards: [1, 2, 3], sets: [1, 2, 3], sealed: [1, 2, 3] };
    expect(projectTop({ p: 1 }, top, 2)).toEqual({ period: { p: 1 }, sort: 'net', cards: [1, 2], sets: [1, 2], sealed: [1, 2] });
  });
  it('limit: 1-50, def. 10; fuera de forma ⇒ null', () => {
    expect([undefined, '', '1', '50', ' 7 '].map(parseTopLimit)).toEqual([10, 10, 1, 50, 7]);
    expect(['0', '51', '-1', '1.5', 'abc', '1e1', '0010x'].map(parseTopLimit)).toEqual([null, null, null, null, null, null, null]);
  });
  it('LEC-S3: más de 400 días ⇒ 400 VALIDATION_ERROR; 400 exactos pasan; fechas ilegibles las valida el panel', () => {
    expect(() => assertRangeCap('2021-01-01', '2022-02-04')).not.toThrow(); // 400 días
    expect(() => assertRangeCap('2021-01-01', '2022-02-05')).toThrow(); // 401 días
    expect(() => assertRangeCap('basura', '2022-02-05')).not.toThrow();
    expect(() => assertRangeCap(undefined, undefined)).not.toThrow();
  });
  it('LEC-S4: un parámetro que no es un solo texto (arreglo/objeto) ⇒ 400', () => {
    expect(() => singleQuery({ from: '2021-01-01', to: undefined })).not.toThrow();
    for (const v of [['a', 'b'], [''], { x: '1' }]) expect(() => singleQuery({ from: v })).toThrow();
  });
  it('IP truncada (v4 ⇒ último octeto fuera; v6 ⇒ 3 grupos)', () => {
    expect(truncateIp('203.0.113.7')).toBe('203.0.113.0');
    expect(truncateIp('::ffff:203.0.113.7')).toBe('203.0.113.0');
    expect(truncateIp('2001:db8:85a3:8d3:1319:8a2e:370:7348')).toBe('2001:db8:85a3::');
    expect(truncateIp(null)).toBeNull();
  });
});
