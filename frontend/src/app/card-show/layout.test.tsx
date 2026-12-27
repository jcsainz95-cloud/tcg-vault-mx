/**
 * §CARDSHOW-BOLETOS E2a: lo que se comparte sin evento vigente no lleva fechas ni «Entrada libre».
 */
import { describe, expect, it, vi } from 'vitest';
import { generateMetadata } from './layout';

vi.mock('next/font/local', () => ({ default: () => ({ variable: 'x', className: 'x', style: {} }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock('@/lib/api/card-show-page', () => ({ fetchCardShowPage: async () => null }));

describe('card-show/layout · metadatos', () => {
  it('sin fechas, sin diciembre y sin «gratis» ni «Entrada libre»', async () => {
    const md = await generateMetadata();
    const text = JSON.stringify([md.title, md.description, md.openGraph, md.twitter]);
    expect(text).not.toMatch(/diciembre|entrada libre|gratis/i);
    expect(text).not.toMatch(/\b\d{1,2} y \d{1,2} de |\bde 20\d\d\b/i);
    expect(md.openGraph?.description).toContain('Card Show');
  });
});
