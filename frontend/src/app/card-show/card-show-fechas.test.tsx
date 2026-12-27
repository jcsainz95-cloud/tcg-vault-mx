import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// §CARDSHOW-FECHAS-2027 (CSF-1 a CSF-6). El reloj se inyecta con `now` (página) y con la hora del sistema (etiquetas).
const api = vi.hoisted(() => ({ page: null as unknown }));
vi.mock('next/font/local', () => ({ default: () => ({ variable: 'f' }) }));
vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('next/link', () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock('@/lib/api/card-show-page', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/card-show-page')>()),
  fetchCardShowPage: async () => api.page,
  postNotify: async () => undefined,
}));
vi.mock('@/lib/card-show-api', async (orig) => ({ ...(await orig<typeof import('@/lib/card-show-api')>()), getFormToken: async () => 'tok' }));

import { parseCardShowPage } from '@/lib/api/card-show-page';
import { RAW_AFTER, RAW_BEFORE, RAW_ON_SALE_OPEN } from '@/lib/api/card-show-page.fixtures';
import { CARD_SHOW_EDITIONS, cardShowShare, currentEditions } from '@/content/card-show-page';
import { formTokenTiming } from './_components/form-shared';
import { PublicPage } from './_page/PublicPage';
import { generateMetadata as layoutMetadata } from './layout';
import { generateMetadata as pageMetadata } from './page';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ALL = '17 y 18 de abril · 21 y 22 de agosto · 27 y 28 de noviembre';
/** Instantes en hora de CDMX (UTC−6, sin horario de verano) y cuántas ediciones siguen vigentes. */
const CLOCK = [
  { at: '2027-04-18T23:59:00-06:00', labels: ['17 y 18 de abril', '21 y 22 de agosto', '27 y 28 de noviembre'], image: 'og-2027-abril.png' },
  { at: '2027-04-19T00:00:00-06:00', labels: ['21 y 22 de agosto', '27 y 28 de noviembre'], image: 'og-2027-agosto.png' },
  { at: '2027-08-23T00:00:00-06:00', labels: ['27 y 28 de noviembre'], image: 'og-2027-noviembre.png' },
  { at: '2027-11-29T00:00:00-06:00', labels: [] as string[], image: 'og.png' },
];
const TODAY = new Date('2026-12-28T08:30:00-06:00');
const VETOED = /(?<!\p{L})(boletos?|entradas?|preventa|pases?|precios?|gratis|comprar)(?!\p{L})|\$/iu;
const before = (now: Date) => render(<PublicPage page={parseCardShowPage(RAW_BEFORE)} now={now} />);
const fact = (label: string) => screen.getByText(label, { selector: 'dt' }).nextElementSibling as HTMLElement;

async function tags(now: Date, jakomi: boolean) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  api.page = parseCardShowPage({ ...RAW_BEFORE, brand: { jakomi } });
  const m = await layoutMetadata();
  const og = m.openGraph as { title: string; description: string; images: { url: string; alt: string; width: number; height: number }[] };
  const tw = m.twitter as { title: string; description: string; images: string[] };
  return { og, tw };
}

describe('CSF-1 y CSF-2 · etapa `before`', () => {
  it('rótulo «Fechas 2027», un renglón por edición y entradilla nueva', () => {
    const { container } = before(TODAY);
    const dd = fact('Fechas 2027');
    expect(dd.textContent).toBe('17 y 18 de abril\n21 y 22 de agosto\n27 y 28 de noviembre');
    expect(dd.className).toContain('whitespace-pre-line');
    expect(screen.getByText('Ya hay fechas para 2027. Deja tu correo y te avisamos antes que a nadie.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Por anunciar|se anuncia pronto/);
    for (const kept of ['Próximo Card Show', 'Muy pronto', 'Próximamente']) expect(container.textContent).toContain(kept);
  });

  it('CSF-2: al enviar, la confirmación junto a las fechas no dice «cuando se anuncie»', async () => {
    formTokenTiming.minAgeMs = 0;
    formTokenTiming.slackMs = 0;
    const u = userEvent.setup();
    const { container } = before(TODAY);
    await u.click(screen.getByLabelText('Asistente'));
    await u.type(screen.getByLabelText(/Correo/), 'persona@ejemplo.invalid');
    await u.click(screen.getByRole('checkbox'));
    await u.click(screen.getByRole('button', { name: 'Avísame' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Listo. Te avisaremos al correo sobre el próximo Card Show.');
    expect(container.textContent).not.toMatch(/cuando se anuncie|se anuncia pronto/);
  });

  it('CSF-6: ningún vetado en el texto visible', () => {
    const { container } = before(TODAY);
    expect(container.textContent).not.toMatch(VETOED);
    expect('compra-venta').not.toMatch(VETOED);
  });
});

describe('CSF-3 · etiquetas de compartir', () => {
  for (const [jakomi, who] of [[true, 'TCG HUNT × Jakomi'], [false, 'TCG HUNT']] as const) {
    it(`literales en Open Graph y Twitter (${who})`, async () => {
      const { og, tw } = await tags(TODAY, jakomi);
      for (const t of [og, tw]) {
        expect(t.title).toBe(`Card Show CDMX 2027 — ${who}`);
        expect(t.description).toBe(`Card Show CDMX 2027: ${ALL}. ${who}.`);
      }
      expect(og.images).toEqual([{ url: '/card-show/og-2027-abril.png', width: 1200, height: 630, alt: `Card Show CDMX 2027: ${ALL} · ${who}` }]);
      expect(tw.images).toEqual(['/card-show/og-2027-abril.png']);
      const all = JSON.stringify([og, tw]);
      expect(all).not.toMatch(/diciembre|2026|Entrada libre|San José/i);
      expect(all).not.toMatch(VETOED);
      if (!jakomi) expect(all).not.toContain('Jakomi');
    });
  }
});

describe('CSF-5 · caducidad sola (reloj de CDMX)', () => {
  it('la lista tiene las tres ediciones de 2027', () => {
    expect(CARD_SHOW_EDITIONS.map((e) => e.days)).toEqual([
      ['2027-04-17', '2027-04-18'],
      ['2027-08-21', '2027-08-22'],
      ['2027-11-27', '2027-11-28'],
    ]);
  });

  for (const c of CLOCK) {
    it(`${c.at}: ${c.labels.length} vigentes en página, «after», etiquetas e imagen`, async () => {
      const now = new Date(c.at);
      expect(currentEditions(now).map((e) => e.label)).toEqual(c.labels);
      const joined = c.labels.join(' · ');

      const { container } = before(now);
      if (c.labels.length === 0) {
        expect(fact('Fechas').textContent).toBe('Por anunciar');
        expect(container.textContent).toContain('El próximo Card Show se anuncia pronto.');
      } else {
        expect(fact(c.labels.length === 1 ? 'Fecha 2027' : 'Fechas 2027').textContent).toBe(c.labels.join('\n'));
        // CSF-2: con una sola fecha la entradilla va en singular.
        const lede = c.labels.length === 1 ? 'Ya hay fecha para 2027.' : 'Ya hay fechas para 2027.';
        expect(screen.getByText(`${lede} Deja tu correo y te avisamos antes que a nadie.`)).toBeInTheDocument();
      }
      cleanup();

      const after = render(<PublicPage page={parseCardShowPage(RAW_AFTER)} now={now} />);
      expect(after.container.textContent).toContain(
        c.labels.length === 0
          ? 'Fecha por anunciar. Deja tu correo y te avisamos.'
          : `${c.labels.length === 1 ? 'Próxima fecha' : 'Próximas fechas'}: ${joined} de 2027. Deja tu correo y te avisamos.`,
      );

      const { og, tw } = await tags(now, false);
      expect(og.title).toBe(c.labels.length ? 'Card Show CDMX 2027 — TCG HUNT' : 'Card Show CDMX — TCG HUNT');
      expect(og.description).toBe(c.labels.length ? `Card Show CDMX 2027: ${joined}. TCG HUNT.` : 'Card Show CDMX: compra-venta de cartas y comunidad. TCG HUNT.');
      expect(og.images[0].alt).toBe(c.labels.length ? `Card Show CDMX 2027: ${joined} · TCG HUNT` : 'Card Show CDMX · TCG HUNT');
      expect(og.images[0].url).toBe(`/card-show/${c.image}`);
      expect(tw.images).toEqual([`/card-show/${c.image}`]);
      expect(tw.title).toBe(og.title);
      expect(tw.description).toBe(og.description);
    });
  }

  it('`page.tsx`: la imagen de respaldo de un evento sin portada sigue la misma elección', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const raw = { ...RAW_ON_SALE_OPEN, event: { ...(RAW_ON_SALE_OPEN.event as object), heroImageUrl: null } };
    api.page = parseCardShowPage(raw);
    for (const c of CLOCK) {
      vi.setSystemTime(new Date(c.at));
      const m = await pageMetadata();
      expect((m.twitter as { images: string[] }).images).toEqual([`https://tcghunt.mx/card-show/${c.image}`]);
    }
  });
});

describe('CSF-4 y CSF-6 · imágenes', () => {
  it.each(['og-2027-abril.png', 'og-2027-agosto.png', 'og-2027-noviembre.png', 'og.png'])('%s: PNG de 1200×630 y menos de 300 KB', (name) => {
    const file = join(process.cwd(), 'public/card-show', name);
    const png = readFileSync(file);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect(statSync(file).size).toBeLessThan(300 * 1024);
  });

  it('los textos de los que salen las imágenes no traen vetados, sede, Jakomi ni 2026', () => {
    const times = ['2026-12-28', '2027-04-19', '2027-08-23', '2027-11-29'];
    const texts = times.map((d) => cardShowShare('TCG HUNT', new Date(`${d}T12:00:00-06:00`)).imageLines);
    expect(texts.map((l) => l.length)).toEqual([4, 3, 2, 1]);
    for (const line of texts.flat()) {
      expect(line).not.toMatch(VETOED);
      expect(line).not.toMatch(/Jakomi|San José|diciembre|2026/);
    }
  });
});
