// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.tcghunt.mx/card-show"}
/**
 * §CARDSHOW-BOLETOS CSB-38: «mis boletos» y el boleto abierto no mandan `page_view` ni ningún evento, y el fragmento
 * (`#…`) no sale del navegador, tampoco desde la página pública.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { serializeConsent } from '@/lib/measurement/consent';
import { setRuntimeConsent, track } from '@/lib/measurement/track';
import { CardShowMeasurement } from './CardShowMeasurement';

let mockPath = '/card-show';
vi.mock('next/navigation', () => ({ usePathname: () => mockPath }));
vi.mock('@/content/legal/measurement-disclosure', () => ({ MEASUREMENT_DISCLOSURE: null }));

const sent = () => JSON.stringify(((window as unknown as { dataLayer?: ArrayLike<unknown>[] }).dataLayer ?? []).map((a) => Array.from(a)));

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_MODE', 'on');
  vi.stubEnv('NEXT_PUBLIC_GA4_MEASUREMENT_ID', 'G-TEST1234');
  vi.stubEnv('NEXT_PUBLIC_MEASUREMENT_E2E_NOTICE_VERSION', 'e2e-1');
  document.cookie = `th_consent=${serializeConsent({ analytics: true, ads: true, noticeVersion: 'e2e-1', savedOn: '2027-01-20' })}; Path=/`;
  (window as unknown as { next?: unknown }).next = { router: { push: vi.fn(), replace: vi.fn() } };
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  setRuntimeConsent(null);
  const w = window as unknown as Record<string, unknown>;
  delete w.gtag;
  delete w.dataLayer;
  delete w.next;
  document.querySelectorAll('script[data-th-measurement]').forEach((s) => s.remove());
});

describe('medición del Card Show y secretos en el fragmento', () => {
  it.each(['/card-show/boletos', '/card-show/boleto'])('%s: nada se carga, nada se manda', async (path) => {
    mockPath = path;
    window.history.replaceState(null, '', `${path}?o=abc#t=SECRETO`);
    render(<CardShowMeasurement />);
    await new Promise((r) => setTimeout(r, 50));
    track('page_view', { page_location: window.location.href });
    expect((window as unknown as { gtag?: unknown }).gtag).toBeUndefined();
    expect(sent()).not.toContain('SECRETO');
    expect(document.querySelector('script[data-th-measurement]')).toBeNull();
  });

  it('en /card-show sí hay page_view, sin el fragmento', async () => {
    mockPath = '/card-show';
    window.history.replaceState(null, '', '/card-show?utm_source=ig#SECRETO');
    render(<CardShowMeasurement />);
    await waitFor(() => expect(sent()).toContain('page_view'));
    expect(sent()).toContain('utm_source=ig');
    expect(sent()).not.toContain('SECRETO');
  });
});
