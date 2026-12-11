import { afterEach, describe, expect, it } from 'vitest';
import { mockQuote, mockRecognize, mockUsage } from './photo-mock';

const img = new Blob(['x']);
afterEach(() => window.localStorage.removeItem('tcg.role'));

describe('§FOTO mocks · regla de roles del contrato (FT-A1) y ejemplo FT-10', () => {
  it('súper-admin: trace y prefill; ejemplo mercado 100 000, español −15 000 ⇒ oferta 59 500', async () => {
    const q = await mockQuote({ cardId: 'c', finish: 'holofoil', language: 'es', condition: 'NM', kind: 'single' });
    expect(q.offerCents).toBe(59500);
    expect(q.trace).toMatchObject({ marketMxnCents: 100000, languagePenalty: { cents: -15000 }, adjustedMarketCents: 85000, curvePct: 70, finalOfferCents: 59500 });
    const r = await mockRecognize({ image: img, clientShotId: 'abcdefgh-1', mode: 'alta' });
    expect(r.candidates[0].prefill).toEqual({ marketCents: 100000, buySuggestedCents: 70000 });
    expect((await mockUsage()).total.shots).toBeGreaterThan(0);
  });

  it('operador: oferta sí, pero `trace` AUSENTE (no null), sin prefill y sin uso (403)', async () => {
    window.localStorage.setItem('tcg.role', 'vault_operator');
    const q = await mockQuote({ cardId: 'c', finish: 'holofoil', language: 'es', condition: 'NM', kind: 'single' });
    expect(q.offerCents).toBe(59500);
    expect('trace' in q).toBe(false);
    const r = await mockRecognize({ image: img, clientShotId: 'abcdefgh-2', mode: 'alta' });
    expect(r.candidates.every((c) => !('prefill' in c))).toBe(true);
    await expect(mockUsage()).rejects.toMatchObject({ status: 403 });
  });

  it('precio pendiente nunca es 0 ni inventado', async () => {
    expect(await mockQuote({ cardId: 'mock-pending', finish: 'normal', language: 'en', condition: 'NM', kind: 'single' })).toEqual({ status: 'pending_price', offerCents: null });
  });
});
