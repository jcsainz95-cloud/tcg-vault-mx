import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import es from '../../../messages/es.json';
import en from '../../../messages/en.json';
import { GUIDE_GROUPS, GUIDE_TITLE, guideGroups, type GuideLocale } from './guia-funciones';
import { AUTHENTICITY_CLAIM_PATTERNS, FORBIDDEN_PHRASES } from '@/lib/seo-content';

const LOCALES: readonly GuideLocale[] = ['es', 'en'];
const FEATURES = GUIDE_GROUPS.flatMap((g) => g.features);
const APP = resolve(__dirname, '../../app');

function textsOf(locale: GuideLocale): string[] {
  return [
    GUIDE_TITLE[locale],
    ...GUIDE_GROUPS.map((g) => g.title[locale]),
    ...FEATURES.flatMap((f) => [f.name[locale], f.body[locale], f.link.label[locale]]),
  ];
}

function values(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  return Object.values(node as Record<string, unknown>).flatMap(values);
}

describe('§GUIA-FUNCIONES — contenido', () => {
  it('cinco grupos en orden y las mismas funciones en ES y EN, sin huecos', () => {
    expect(GUIDE_GROUPS.map((g) => g.title.es)).toEqual(['Comprar', 'Armar tu mazo', 'Tu bóveda', 'Vender', 'Estar al tanto']);
    const ids = FEATURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'buscar', 'sueltas', 'gradeadas', 'sellado', 'accesorios', 'psa10', 'invitado', 'tarjeta', 'entrega', 'seguimiento',
      'meta-decks', 'pegar-lista',
      'guardar', 'valor', 'master-set', 'retiro',
      'cotizar', 'espanol-liga', 'bounties', 'guia-envio', 'spei', 'vender-sellado',
      'deseos', 'guias', 'card-show', 'factura',
    ]);
    for (const locale of LOCALES) for (const t of textsOf(locale)) expect(t.trim()).not.toBe('');
    // EN es inglés de verdad: ninguna frase se copió del español.
    for (const f of FEATURES) expect(f.body.en).not.toBe(f.body.es);
  });

  it('cada enlace apunta a una ruta que existe', () => {
    for (const f of FEATURES) {
      const path = f.link.href.split('?')[0].replace(/^\//, '');
      const dirs = f.link.raw ? [APP] : [resolve(APP, '[locale]/(storefront)'), resolve(APP, '[locale]')];
      expect(dirs.some((d) => existsSync(resolve(d, path, 'page.tsx'))), f.link.href).toBe(true);
    }
    expect(FEATURES.filter((f) => f.link.raw).map((f) => f.link.href)).toEqual(['/card-show']);
  });

  it.each(LOCALES)('%s: lo citado entre comillas es texto que de verdad sale en pantalla', (locale) => {
    const screen = values(locale === 'es' ? es : en);
    const pattern = locale === 'es' ? /«([^»]+)»/g : /“([^”]+)”/g;
    const quoted = FEATURES.flatMap((f) => [...f.body[locale].matchAll(pattern)].map((m) => m[1]));
    expect(quoted.length).toBeGreaterThan(5);
    for (const q of quoted) {
      // `<b>` de los textos ricos no se ve; la puntuación final tampoco se cita.
      expect(screen.some((v) => v.replace(/<\/?b>/g, '').includes(q)), q).toBe(true);
    }
  });

  it.each(LOCALES)('%s: sin frases prohibidas, ni custodia/reclamos, ni cifras del panel, ni emojis', (locale) => {
    const banned: readonly RegExp[] = [
      ...FORBIDDEN_PHRASES,
      ...AUTHENTICITY_CLAIM_PATTERNS,
      // Custodia y reclamos los redacta otro hilo.
      /sin costo|gratis|free of charge|\bfree\b|l[ií]mite|\blimit\b|disputa|dispute|reclam|\bclaim\b|compensa|reembols|refund/i,
      /custodia|custody/i,
      // Apagado o sin confirmar.
      /cr[eé]dito en tienda|store credit|boleto|ticket|marketplace|transferencia|bank transfer/i,
      // Cifras que el dueño mueve en el panel.
      /MX\$|\$\s?\d|\d\s?%|\d+\s?(d[ií]as|days|horas|hours)/i,
      /\p{Extended_Pictographic}/u,
    ];
    for (const text of textsOf(locale)) for (const re of banned) expect(text, `${re}`).not.toMatch(re);
  });

  it('crédito apagado = la guía de siempre; encendido suma dos funciones en su grupo', () => {
    expect(guideGroups(null)).toBe(GUIDE_GROUPS);
    const on = guideGroups(10).flatMap((g) => g.features.map((f) => `${g.id}/${f.id}`));
    expect(on).toHaveLength(FEATURES.length + 2);
    expect(on.indexOf('comprar/usa-credito')).toBe(on.indexOf('comprar/tarjeta') + 1);
    expect(on.indexOf('vender/cobra-credito')).toBe(on.indexOf('vender/spei') + 1);
  });

  it.each(LOCALES)('%s encendido: citas reales, sin cifras a mano ni frases prohibidas', (locale) => {
    const screen = values(locale === 'es' ? es : en);
    const added = guideGroups(37)
      .flatMap((g) => g.features)
      .filter((f) => ['usa-credito', 'cobra-credito'].includes(f.id))
      .map((f) => `${f.name[locale]} ${f.body[locale]}`);
    expect(added).toHaveLength(2);
    const text = added.join(' ');
    expect(text.match(/\d+/g)).toEqual(['37']);
    // El crédito tiene tope en el valor de mercado: el porcentaje se promete «hasta», nunca seco.
    expect(text).toContain(locale === 'es' ? 'hasta 37 % más' : 'up to 37% more');
    const quoted = [...text.matchAll(locale === 'es' ? /«([^»]+)»/g : /“([^”]+)”/g)].map((m) => m[1]);
    expect(quoted).toHaveLength(1);
    for (const q of quoted) expect(screen.some((v) => v.includes(q)), q).toBe(true);
    for (const re of [...FORBIDDEN_PHRASES, ...AUTHENTICITY_CLAIM_PATTERNS, /\p{Extended_Pictographic}/u]) {
      expect(text).not.toMatch(re);
    }
  });
});
