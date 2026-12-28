/**
 * Lo que se comparte no lleva «Entrada libre» ni diciembre (§CARDSHOW-BOLETOS §8). Las fechas sí van mientras haya ediciones
 * vigentes: manda §CARDSHOW-FECHAS-2027 (literales en `card-show-fechas.test.tsx`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateMetadata } from './layout';

vi.mock('next/font/local', () => ({ default: () => ({ variable: 'x', className: 'x', style: {} }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/api/card-show-page', () => ({ fetchCardShowPage: async () => null }));

afterEach(() => vi.useRealTimers());

describe('card-show/layout · metadatos', () => {
  it.each([
    ['con ediciones vigentes', '2026-12-28T12:00:00-06:00', true],
    ['sin ediciones vigentes', '2027-11-29T12:00:00-06:00', false],
  ])('%s: sin diciembre, «gratis» ni «Entrada libre»; fechas solo si hay vigentes', async (_n, at, dated) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(at));
    const md = await generateMetadata();
    const text = JSON.stringify([md.title, md.description, md.openGraph, md.twitter]);
    expect(text).not.toMatch(/diciembre|entrada libre|gratis/i);
    expect(/\b\d{1,2} y \d{1,2} de /i.test(text)).toBe(dated);
    expect(md.openGraph?.description).toContain('Card Show');
  });
});
