import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../../prisma/prisma.service';
import type { DeckMatcherService } from './deck-matcher.service';
import type { LimitlessFetchClient } from './limitless-fetch.client';
import { DecksMetaRefreshService } from './decks-meta-refresh.service';
import {
  findAll,
  findFirst,
  hasClass,
  is,
  MAX_ATTR_CHARS,
  MAX_ATTRS,
  MAX_DEPTH,
  MAX_NODES,
  MAX_TEXT,
  parseDom,
  text,
  textWithout,
  type HtmlLimit,
} from './limitless-dom';
import {
  LimitlessHtmlLimitError,
  parseArchetypeCover,
  parseArchetypeFirstList,
  parseArchetypePage,
  parseDeckListHtml,
  parseDecksIndex,
  parseHomeIndex,
} from './limitless-html.parser';

/**
 * DEPS-DOMUTILS — el HTML de Limitless es de un tercero: topes de profundidad, nodos, atributos y trabajo,
 * cortados con un error tipado, y el refresco que sobrevive a ese error sin pisar nada.
 */
const limitOf = (fn: () => unknown): HtmlLimit | 'none' => {
  try {
    fn();
    return 'none';
  } catch (e) {
    if (e instanceof LimitlessHtmlLimitError) return e.limit;
    throw e;
  }
};

const PARSERS = {
  parseHomeIndex,
  parseArchetypePage,
  parseDeckListHtml,
  parseDecksIndex,
  parseArchetypeFirstList,
  parseArchetypeCover,
};

const attrs = (n: number): string => Array.from({ length: n }, (_, i) => `a${i}`).join(' ');

describe('topes del HTML de Limitless', () => {
  it.each(Object.entries(PARSERS))('%s corta un anidado de 100 000 niveles con error tipado', (_name, parse) => {
    expect(limitOf(() => parse('<div>'.repeat(100_000)))).toBe('depth');
  });

  it('profundidad: en el tope pasa, uno más no (html y body cuentan)', () => {
    expect(limitOf(() => parseDom('<div>'.repeat(MAX_DEPTH - 2)))).toBe('none');
    expect(limitOf(() => parseDom('<div>'.repeat(MAX_DEPTH - 1)))).toBe('depth');
  });

  it.each([
    ['formato <b>', '<b>'],
    ['tablas', '<table><tr><td>'],
    ['templates', '<template>'],
    ['svg', '<svg><g>'],
  ])('profundidad: %s', (_name, unit) => {
    expect(limitOf(() => parseDom(unit.repeat(5_000)))).toBe('depth');
  });

  it.each([
    ['elementos', '<br>'],
    ['comentarios', '<!---->'],
    ['texto reubicado fuera de tabla', '<br>x'],
  ])('nodos: muchos hermanos (%s)', (_name, unit) => {
    expect(limitOf(() => parseDom(unit.repeat(MAX_NODES)))).toBe('nodes');
  });

  it('atributos por etiqueta: en el tope pasa, uno más no', () => {
    expect(limitOf(() => parseDom(`<div ${attrs(MAX_ATTRS)}>`))).toBe('none');
    expect(limitOf(() => parseDom(`<div ${attrs(MAX_ATTRS + 1)}>`))).toBe('attributes');
    expect(limitOf(() => parseDom(`</div ${attrs(MAX_ATTRS + 1)}>`))).toBe('attributes');
  });

  it('atributos: <body> repetido no los acumula sin fin', () => {
    const html = Array.from({ length: MAX_ATTRS + 1 }, (_, i) => `<body a${i}>`).join('');
    expect(limitOf(() => parseDom(html))).toBe('attributes');
  });

  it('trabajo: bloques .leader anidados dentro de los otros topes no cuestan profundidad × nodos', () => {
    const html =
      '<a class="leader-details">' + '<div class="leader">'.repeat(200) + '<div></div>'.repeat(50_000);
    expect(limitOf(() => parseHomeIndex(html))).toBe('work');
  });

  it('una página grande legítima (3 000 cartas) no toca ningún tope', () => {
    const card =
      '<div class="decklist-card" data-set="TWM" data-number="1"><span class="card-count">1</span><span class="card-name">x</span></div>';
    expect(parseDeckListHtml(card.repeat(3_000)).lines).toHaveLength(3_000);
  });
});

describe('profundidad: cada una de las dos defensas, sola', () => {
  // Reubicado fuera de la tabla: la pila de parse5 queda un nivel más honda que el árbol.
  const fostered = (divs: number) => `${'<div>'.repeat(divs)}<table><div>`;
  // `</form>` saca el formulario de la pila, no del árbol: el árbol crece el doble que la pila.
  const forms = (n: number) => '<form><div></form>'.repeat(n);

  it('la pila corta durante el análisis aunque el árbol final no pase del tope', () => {
    expect(limitOf(() => parseDom(fostered(MAX_DEPTH - 4)))).toBe('none');
    expect(limitOf(() => parseDom(fostered(MAX_DEPTH - 3)))).toBe('depth');
  });

  it('el árbol se corta aunque la pila no pase del tope', () => {
    const units = MAX_DEPTH / 2 - 1; // html + body + 2 por unidad
    expect(limitOf(() => parseDom(forms(units)))).toBe('none');
    expect(limitOf(() => parseDom(forms(units + 1)))).toBe('depth');
  });
});

it('text() entrega como mucho MAX_TEXT caracteres', () => {
  const dom = parseDom(`<div>  ${'a'.repeat(MAX_TEXT + 500)}</div>`);
  expect(text(dom, findFirst(dom, null, is('div')))).toHaveLength(MAX_TEXT);
});

describe('bytes de atributo: los clones de las etiquetas de formato no multiplican sin fin', () => {
  const huge = 'x'.repeat(100_000);
  const manyClasses = Array.from({ length: 20_000 }, (_, i) => `c${i}`).join(' ');
  const blocks = '<p>x</p>'.repeat(100);

  it('en el tope pasa, un carácter más no', () => {
    const tag = (chars: number) => `<div id="${'x'.repeat(chars - 'id'.length)}">`;
    expect(limitOf(() => parseDom(tag(MAX_ATTR_CHARS)))).toBe('none');
    expect(limitOf(() => parseDom(tag(MAX_ATTR_CHARS + 1)))).toBe('attribute-size');
  });

  it.each([
    ['class enorme', `<p><b class="${manyClasses}"></p>${blocks}`],
    ['href enorme', `<p><a href="/${huge}"></p>${blocks}`],
    ['src enorme', `<p><i src="${huge}"></p>${blocks}`],
    ['data-* enorme', `<p><font data-x="${huge}"></p>${blocks}`],
    ['nombre de atributo enorme', `<p><em ${huge}></p>${blocks}`],
    ['muchos atributos medianos', `<p><strong ${attrs(100).replace(/a(\d+)/g, `a$1="${'v'.repeat(1_000)}"`)}></p>${blocks}`],
    ['etiquetas anidadas', `<p><b id="${huge}"><i id="${huge}"><u id="${huge}"></p>${blocks}`],
    // La reparación de `</b>` clona hasta 8 veces sin reconstrucción de por medio.
    ['agencia de adopción', `<b id="${'x'.repeat(600_000)}">${'<div>'.repeat(8)}</b>`],
  ])('%s: las seis funciones cortan con error tipado', (_name, html) => {
    for (const parse of Object.values(PARSERS)) expect(limitOf(() => parse(html))).toBe('attribute-size');
  });

  it('un atributo enorme SIN clones se analiza', () => {
    expect(limitOf(() => parseHomeIndex(`<a href="/${'x'.repeat(2_500_000)}"></a>${blocks}`))).toBe('none');
  });
});

describe('trabajo: cada visita cuesta según los atributos del elemento', () => {
  const heavy = `class="y ${'x'.repeat(64_000)}"`;

  it('como candidato de una búsqueda', () => {
    const dom = parseDom(`<div ${heavy}></div>`);
    findAll(dom, null, is('', 'nada'));
    expect(dom.work).toBeGreaterThanOrEqual(1_000);
  });

  it('como antecesor', () => {
    const dom = parseDom(`<div ${heavy}><i></i></div>`);
    const before = dom.work;
    findAll(dom, null, is('', 'nada'), is('i'));
    expect(dom.work - before).toBeGreaterThanOrEqual(2_000); // candidato y antecesor
  });

  it('al saltar subárboles en textWithout', () => {
    const dom = parseDom(`<a><div ${heavy}></div></a>`);
    const a = findFirst(dom, null, is('a'))!;
    const before = dom.work;
    textWithout(dom, a, is('', 'nada'));
    expect(dom.work - before).toBeGreaterThanOrEqual(1_000);
  });

  it('visitar muchas veces un atributo grande agota el tope', () => {
    const html = `<div class="leader" id="${'x'.repeat(1_000_000)}">${'<div class="leader"></div>'.repeat(2_000)}`;
    const dom = () => parseDom(html);
    expect(
      limitOf(() => {
        const d = dom();
        for (let i = 0; i < 1_000; i++) findFirst(d, null, is('div'));
      }),
    ).toBe('work');
  });
});

describe('hasClass: palabra entera entre blancos', () => {
  it.each([
    ['leader', true],
    ['a leader b', true],
    ['\tleader\n', true],
    ['leader-x xleader leaders', false],
    ['xleader leader', true],
    ['leade r', false],
    ['', false],
  ])('%j', (value, expected) => {
    const dom = parseDom(`<div class="${value}">`);
    expect(hasClass(findFirst(dom, null, is('div'))!, 'leader')).toBe(expected);
  });
});

describe('<template>: fragmento aparte', () => {
  const card =
    '<div class="decklist-card" data-set="A" data-number="1"><span class="card-count">2</span><span class="card-name">x</span></div>';

  it('el recorrido de la lista no entra; la búsqueda de todo el documento sí ve su contenido', () => {
    expect(parseDeckListHtml(`<template>${card}</template>`).lines).toEqual([]);
    expect(parseHomeIndex('<template><div class="leader"></div></template>').totalBlocks).toBe(1);
  });

  it('no se cruza desde fuera: ni find() ni antecesores', () => {
    expect(
      parseHomeIndex('<div class="top-leaders"><template><div class="leader"></div></template></div><p class="leader">')
        .totalBlocks,
    ).toBe(2); // ninguno cuelga de `.top-leaders` ⇒ respaldo `.leader`
    const inside = '<div class="leader"><template><a class="leader-details" href="/decks/1">a</a></template></div>';
    expect(parseHomeIndex(inside).leaders[0].archetypeId).toBeNull();
  });
});

describe('el refresco sobrevive a un HTML que pasa los topes', () => {
  const DEEP = '<div>'.repeat(5_000);
  const HOME = ['101', '102']
    .map(
      (id) =>
        `<div class="leader"><a class="leader-details" href="/decks/${id}"><div class="text-lg font-bold">1. D${id}</div></a><a class="leader-decklist" href="/decks/list/${id}"></a></div>`,
    )
    .join('');
  const env: Record<string, string> = {
    META_FETCH_DELAY_MS: '0',
    META_CANARY_MIN_DECKS: '1',
    META_CANARY_CARDS_MIN: '1',
    META_CANARY_CARDS_MAX: '999',
    META_CANARY_MATCH_FLOOR: '0',
    META_CANARY_UNMATCHED_SET_MAX_RATIO: '1',
  };

  function harness(home: string) {
    const client = {
      fetchDecksIndex: jest.fn(async () => DEEP),
      fetchHome: jest.fn(async () => home),
      fetchDeckList: jest.fn(async () => DEEP),
    };
    // Cualquier escritura de decks pasa por `$transaction`: es el testigo de «se conservó lo anterior».
    const prisma = {
      configSetting: { findMany: jest.fn(async () => [{ key: 'decks_meta_autofetch', valueJson: 'on' }]) },
      $transaction: jest.fn(),
      metaFetchRun: { create: jest.fn(async (_: { data: { applied: boolean; note: string } }) => ({})) },
    };
    const service = new DecksMetaRefreshService(
      prisma as unknown as PrismaService,
      { get: (k: string) => env[k] } as unknown as ConfigService,
      { matchLines: jest.fn() } as unknown as DeckMatcherService,
      client as unknown as LimitlessFetchClient,
    );
    return { service, prisma };
  }

  it('clones con atributo enorme: resuelve, no publica y deja rastro', async () => {
    const hostile = `<p><a href="/${'x'.repeat(100_000)}"></p>${'<p>x</p>'.repeat(100)}`;
    const { service, prisma } = harness(hostile);

    const result = await service.run({});

    expect(result.skipped).toBe(false);
    if (result.skipped) return;
    expect(result.report.applied).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(result.report.errors.join(' | ')).toContain('supera el tope de attribute-size');
  });

  it.each([
    ['índice, portada y listas', HOME],
    ['índice y portada', DEEP],
  ])('%s hostiles: resuelve, no publica y deja rastro', async (_name, home) => {
    const { service, prisma } = harness(home);

    const result = await service.run({});

    expect(result.skipped).toBe(false);
    if (result.skipped) return;
    expect(result.report.applied).toBe(false);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(result.report.errors.join(' | ')).toContain('supera el tope de depth');
    expect(prisma.metaFetchRun.create).toHaveBeenCalledTimes(1);
    const { data } = prisma.metaFetchRun.create.mock.calls[0][0];
    expect(data.applied).toBe(false);
    expect(data.note).toContain('supera el tope de depth');
  });
});
