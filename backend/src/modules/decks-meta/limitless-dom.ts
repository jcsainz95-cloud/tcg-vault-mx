/**
 * DECKS-META — árbol mínimo de SOLO LECTURA sobre `parse5` para los parsers de Limitless (DEPS-DOMUTILS).
 * Sustituye a `cheerio` (su cadena `domutils` recorre con recursión y no acota la profundidad).
 *
 * El HTML es de un TERCERO, así que el análisis está acotado y ⛔ no hay recursión:
 *  - `MAX_DEPTH`, `MAX_NODES`, `MAX_ATTRS` cortan DURANTE el análisis de parse5 (no después), porque el coste
 *    cuadrático ocurre dentro de parse5. Pasarlos lanza `LimitlessHtmlLimitError`.
 *  - `MAX_ATTR_CHARS` acota los BYTES de atributo de todos los elementos CREADOS, clones incluidos: parse5
 *    clona las etiquetas de formato abiertas (`<b>`, `<a>`, `<font>`…) en cada bloque siguiente, y un
 *    atributo enorme se multiplica por el número de clones. Se corta al crear el clon, antes de usarlo.
 *  - `MAX_WORK` acota las búsquedas posteriores (elementos visitados + antecesores subidos, cada visita
 *    según el tamaño de sus atributos, + texto leído). Ningún nodo retiene cachés.
 *    Sin él, bloques anidados dentro del tope de profundidad cuestan profundidad × nodos (segundos de CPU).
 *  - `text()` devuelve como mucho `MAX_TEXT` caracteres desde el primer no-blanco (las regex no ven más).
 */
import { Parser, defaultTreeAdapter, type DefaultTreeAdapterMap, type DefaultTreeAdapterTypes as T } from 'parse5';

/** Fixtures reales de Limitless: profundidad ≤ 16, ≤ 2 500 nodos, ≤ 9 atributos por etiqueta. */
export const MAX_DEPTH = 256;
export const MAX_NODES = 100_000;
export const MAX_ATTRS = 128;
/**
 * Caracteres de nombres y valores de atributo, sumados sobre los elementos creados. Las páginas guardadas
 * suman menos de 100 000 (etiqueta mayor: menos de 1 000).
 */
export const MAX_ATTR_CHARS = 4_000_000;
export const MAX_TEXT = 10_000;
/** Las páginas reales gastan menos de 50 000. */
export const MAX_WORK = 5_000_000;

export type HtmlLimit = 'depth' | 'nodes' | 'attributes' | 'attribute-size' | 'work';

export class LimitlessHtmlLimitError extends Error {
  constructor(readonly limit: HtmlLimit) {
    super(`HTML de Limitless rechazado: supera el tope de ${limit}`);
    this.name = 'LimitlessHtmlLimitError';
  }
}

/**
 * Elemento. El contenido de `<template>` es un FRAGMENTO aparte (igual que lo veía `cheerio`): cuenta para
 * el texto y para las búsquedas de todo el documento, pero no tiene antecesores fuera de él ni lo alcanza un
 * `find` hecho desde fuera.
 */
export interface El {
  tag: string;
  attrs: T.Element['attrs'];
  parent: El | null;
  /** 0 = documento; >0 = contenido de un `<template>`. */
  fragment: number;
  children: El[];
  /** Posición en `Dom.all` (orden de documento). Sus descendientes son `all.slice(index + 1, end)`. */
  index: number;
  end: number;
  textStart: number;
  textEnd: number;
  /** Lo que cuesta visitarlo (`MAX_WORK`): 1 + una unidad por cada 64 caracteres de atributo. */
  cost: number;
}

export type Match = (el: El) => boolean;

export interface Dom {
  all: El[];
  /** Hijos elemento del documento. */
  roots: El[];
  /** Todo el texto del documento en orden (sin comentarios). */
  source: string;
  /** `nextInk[i]` = primer índice ≥ i de `source` que no es espacio. */
  nextInk: Int32Array;
  /** Gastado de `MAX_WORK`. */
  work: number;
}

function charge(dom: Dom, units: number): void {
  dom.work += units;
  if (dom.work > MAX_WORK) throw new LimitlessHtmlLimitError('work');
}

function attrChars(attrs: T.Element['attrs']): number {
  let chars = 0;
  for (const a of attrs) chars += a.name.length + a.value.length;
  return chars;
}

/** parse5 con los topes puestos en sus propios puntos de inserción. */
function parseCapped(html: string): T.Document {
  let nodes = 0;
  let attributeChars = 0;
  const count = (): void => {
    if (++nodes > MAX_NODES) throw new LimitlessHtmlLimitError('nodes');
  };
  const counted = (parent: T.ParentNode, insert: () => void): void => {
    const before = parent.childNodes.length;
    insert();
    if (parent.childNodes.length > before) count();
  };

  const parser = new Parser<DefaultTreeAdapterMap>({
    treeAdapter: {
      ...defaultTreeAdapter,
      // Por aquí pasan los elementos de la fuente Y los clones de formato (que comparten `attrs`).
      createElement: (tag, ns, attrs) => {
        count();
        attributeChars += attrChars(attrs);
        if (attributeChars > MAX_ATTR_CHARS) throw new LimitlessHtmlLimitError('attribute-size');
        return defaultTreeAdapter.createElement(tag, ns, attrs);
      },
      createCommentNode: (data) => {
        count();
        return defaultTreeAdapter.createCommentNode(data);
      },
      insertText: (parent, text) => counted(parent, () => defaultTreeAdapter.insertText(parent, text)),
      insertTextBefore: (parent, text, ref) =>
        counted(parent, () => defaultTreeAdapter.insertTextBefore(parent, text, ref)),
      // `<html>`/`<body>` repetidos acumulan atributos en el primero.
      adoptAttributes: (recipient, attrs) => {
        defaultTreeAdapter.adoptAttributes(recipient, attrs);
        if (recipient.attrs.length > MAX_ATTRS) throw new LimitlessHtmlLimitError('attributes');
      },
    },
  });

  // Profundidad = tamaño de la pila de elementos abiertos.
  const onItemPush = parser.onItemPush.bind(parser);
  parser.onItemPush = (node, tid, isTop) => {
    if (parser.openElements.stackTop >= MAX_DEPTH) throw new LimitlessHtmlLimitError('depth');
    onItemPush(node, tid, isTop);
  };

  // Atributos por etiqueta: hay que cortar en el tokenizador, antes de que exista el elemento. Es API
  // `protected` de parse5: si una versión la renombra, falla ruidoso (y el spec de topes se pone rojo).
  const tokenizer = parser.tokenizer as unknown as {
    _leaveAttrName?: () => void;
    currentToken: { attrs: unknown[] };
  };
  const leaveAttrName = tokenizer._leaveAttrName?.bind(tokenizer);
  if (!leaveAttrName) throw new Error('parse5 cambió: falta Tokenizer._leaveAttrName');
  tokenizer._leaveAttrName = () => {
    leaveAttrName();
    if (tokenizer.currentToken.attrs.length > MAX_ATTRS) throw new LimitlessHtmlLimitError('attributes');
  };

  parser.tokenizer.write(html, true);
  return parser.document;
}

type Task = { node: T.ChildNode; parent: El | null; depth: number; fragment: number } | { close: El };

export function parseDom(html: string): Dom {
  const document = parseCapped(html);
  const all: El[] = [];
  const roots: El[] = [];
  const chunks: string[] = [];
  let length = 0;

  const stack: Task[] = [];
  const push = (nodes: T.ChildNode[], parent: El | null, depth: number, fragment: number): void => {
    for (let i = nodes.length - 1; i >= 0; i--) stack.push({ node: nodes[i], parent, depth, fragment });
  };
  push(document.childNodes, null, 1, 0);
  let fragments = 0;

  for (let task = stack.pop(); task; task = stack.pop()) {
    if ('close' in task) {
      task.close.end = all.length;
      task.close.textEnd = length;
      continue;
    }
    const { node, parent, depth, fragment } = task;
    if (node.nodeName === '#text') {
      const value = (node as T.TextNode).value;
      chunks.push(value);
      length += value.length;
      continue;
    }
    if (!('tagName' in node)) continue; // comentario, doctype
    // La reparación de etiquetas mal anidadas puede dejar un árbol más hondo que la pila de parse5.
    if (depth > MAX_DEPTH) throw new LimitlessHtmlLimitError('depth');

    const el: El = {
      tag: node.tagName,
      attrs: node.attrs,
      parent,
      fragment,
      children: [],
      index: all.length,
      end: 0,
      textStart: length,
      textEnd: 0,
      cost: 1 + (attrChars(node.attrs) >> 6),
    };
    all.push(el);
    if (parent) {
      if (parent.fragment === fragment) parent.children.push(el);
    } else if (fragment === 0) roots.push(el);
    stack.push({ close: el });
    if ('content' in node) {
      // Raíz nueva: sus elementos no tienen antecesores (`parent: null`).
      push((node as T.Template).content.childNodes, null, depth + 1, ++fragments);
    } else push(node.childNodes, el, depth + 1, fragment);
  }

  const source = chunks.join('');
  const nextInk = new Int32Array(source.length + 1);
  nextInk[source.length] = source.length;
  const blank = /\s/;
  for (let i = source.length - 1; i >= 0; i--) nextInk[i] = blank.test(source[i]) ? nextInk[i + 1] : i;

  return { all, roots, source, nextInk, work: 0 };
}

/** Texto del elemento sin blancos en los extremos, acotado a `MAX_TEXT`. */
export function text(dom: Dom, el: El | undefined): string {
  if (!el) return '';
  const start = Math.min(dom.nextInk[el.textStart], el.textEnd);
  const value = dom.source.slice(start, Math.min(el.textEnd, start + MAX_TEXT)).trimEnd();
  charge(dom, value.length >> 6);
  return value;
}

/** Texto del elemento SIN los subárboles que casen `skip`. */
export function textWithout(dom: Dom, el: El, skip: Match): string {
  let out = '';
  let from = el.textStart;
  for (let i = el.index + 1; i < el.end && out.length < MAX_TEXT; i++) {
    const d = dom.all[i];
    charge(dom, d.cost);
    if (!skip(d)) continue;
    out += dom.source.slice(from, Math.min(d.textStart, from + MAX_TEXT));
    from = d.textEnd;
    i = d.end - 1;
  }
  out += dom.source.slice(from, Math.min(el.textEnd, from + MAX_TEXT));
  return out.slice(0, MAX_TEXT);
}

export function attr(el: El | undefined, name: string): string | undefined {
  if (!el) return undefined;
  for (let i = el.attrs.length - 1; i >= 0; i--) if (el.attrs[i].name === name) return el.attrs[i].value;
  return undefined;
}

const SPACE = /\s/;

/** Como `classList.contains`, sin trocear `class` ni retener nada por nodo. */
export function hasClass(el: El, name: string): boolean {
  const value = attr(el, 'class') ?? '';
  for (let at = value.indexOf(name); at !== -1; at = value.indexOf(name, at + 1)) {
    const end = at + name.length;
    if ((at === 0 || SPACE.test(value[at - 1])) && (end === value.length || SPACE.test(value[end]))) return true;
  }
  return false;
}

/** `tag.c1.c2` (`tag` vacío = cualquiera). */
export function is(tag: string, ...classes: string[]): Match {
  return (el) => (!tag || el.tag === tag) && classes.every((c) => hasClass(el, c));
}

/**
 * Combinador descendiente de CSS: `chain` de fuera hacia dentro; el último casa con el elemento. Con
 * `scope`, los antecesores solo se buscan DENTRO de él (como `find()`).
 */
function matches(dom: Dom, el: El, chain: Match[], scope: El | null): boolean {
  charge(dom, el.cost);
  if (!chain[chain.length - 1](el)) return false;
  let i = chain.length - 2;
  for (let p = el.parent; i >= 0 && p && p !== scope; p = p.parent) {
    charge(dom, p.cost);
    if (chain[i](p)) i--;
  }
  return i < 0;
}

function inScope(dom: Dom, el: El, chain: Match[], scope: El | null): boolean {
  return (!scope || el.fragment === scope.fragment) && matches(dom, el, chain, scope);
}

/** Descendientes de `scope` (o todo el documento) que casan, en orden de documento. */
export function findAll(dom: Dom, scope: El | null, ...chain: Match[]): El[] {
  const out: El[] = [];
  const to = scope ? scope.end : dom.all.length;
  for (let i = scope ? scope.index + 1 : 0; i < to; i++) {
    if (inScope(dom, dom.all[i], chain, scope)) out.push(dom.all[i]);
  }
  return out;
}

export function findFirst(dom: Dom, scope: El | null, ...chain: Match[]): El | undefined {
  const to = scope ? scope.end : dom.all.length;
  for (let i = scope ? scope.index + 1 : 0; i < to; i++) {
    if (inScope(dom, dom.all[i], chain, scope)) return dom.all[i];
  }
  return undefined;
}
