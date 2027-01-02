import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import es from '../../../../../messages/es.json';

/* P17 con crédito en tienda: las dos páginas como las sirve Next, con la lectura de `quote-policy` simulada. */
const credit = vi.hoisted(() => ({ pct: null as number | null }));
vi.mock('@/lib/api/store-credit-server', () => ({ fetchStoreCreditPctForContent: async () => credit.pct }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: string; namespace?: string }) =>
    createTranslator({ locale, messages: es, namespace } as never),
}));
vi.mock('@/components/i18n/RouteMessages', () => ({
  RouteMessages: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/i18n/navigation', () => ({
  Link: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { PUBLIC_FAQS } from '@/content/seo/faq.es';
import PreguntasPage from '../preguntas/page';
import ComoFuncionaPage from '../como-funciona/page';

const OFF_TEXT = PUBLIC_FAQS.find((f) => f.id === 'P17')!.answer;
const onText = (pct: number) =>
  `Te pagamos por transferencia SPEI a una CLABE a tu nombre, después de recibir y verificar tus cartas. O, si lo prefieres, en crédito en tienda, con hasta ${pct} % más por tus cartas. El precio de la oferta que aceptaste es el que se paga por cada carta que llegue en NM. La fecha límite para aceptar la oferta y para enviar van con fecha y hora exactas en tu correo.`;

const params = () => Promise.resolve({ locale: 'es' });
const p17 = (c: HTMLElement) => c.querySelector('#p17 [data-faq-answer]')?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-10-18T18:00:00Z'));
});
afterEach(() => {
  credit.pct = null;
  vi.useRealTimers();
  cleanup();
});

describe.each([
  ['encendido 10', 10, onText(10)],
  ['encendido 15', 15, onText(15)],
  ['apagado, sin dato o fallo', null, OFF_TEXT],
  ['0 %', 0, OFF_TEXT],
])('P17 · %s', (_name, pct, expected) => {
  it('/preguntas: DOM y FAQPage dicen lo mismo', async () => {
    credit.pct = pct;
    const { container } = render(await PreguntasPage({ params: params() }));
    expect(p17(container)).toBe(expected);
    const graph = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.innerHTML) as {
      '@graph': { '@type': string; mainEntity?: { acceptedAnswer: { text: string } }[] }[];
    };
    const faq = graph['@graph'].find((n) => n['@type'] === 'FAQPage')!;
    const visible = [...container.querySelectorAll('[data-faq-answer]')].map((e) => e.textContent);
    expect(faq.mainEntity!.map((q) => q.acceptedAnswer.text)).toEqual(visible);
  });

  it('/como-funciona', async () => {
    credit.pct = pct;
    const { container } = render(await ComoFuncionaPage({ params: params() }));
    expect(p17(container)).toBe(expected);
  });
});
