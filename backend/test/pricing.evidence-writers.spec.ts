/**
 * §PRECIO-EVIDENCIA PE-8 / EV-S8 — fija la lista CLASIFICADA de escritores de `PriceReference`, medida sobre el AST (API del compilador de TypeScript), no
 * sobre texto. Un escritor nuevo sin clasificar rompe esta prueba: hay que decidir si PASA por el punto único (`evidenceEmittedUsd`,
 * `pricing/price-evidence-writer.ts`) o es EXENTO con motivo. Detecta:
 *  1. cualquier acceso a `.priceReference` (o `['priceReference']`, o desestructurado) que NO sea una lectura directa: método de escritura con cualquier
 *     receptor (`tx`, `db`, alias, delegado guardado en una variable) ⇒ escritor;
 *  2. escrituras ANIDADAS por relación (`priceReferences: { create | connectOrCreate | upsert | update… }`), con los nombres de relación tomados de schema.prisma;
 *  3. SQL crudo (plantillas y cadenas) que mencione la tabla con INSERT / UPDATE / DELETE / MERGE / TRUNCATE;
 *  4. alcance: todo TS/JS que pueda correr contra la BD: `backend/src`, `backend/prisma/*.ts` y `backend/scripts` (sin `*.spec.*` ni tests).
 * Y que los dos escritores gobernados llamen DE VERDAD a `evidenceEmittedUsd` (una llamada en el cuerpo de la función, no texto).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';

const BACKEND = path.join(__dirname, '..');

type Class = { via: 'punto_unico' } | { exento: string };
const CLASSIFIED: Record<string, Class> = {
  'src/modules/pricing/pricing.service.ts#persistMarketReference': { via: 'punto_unico' },
  'src/modules/catalog/card-product-resolver.service.ts#upsertVariantPrice': { via: 'punto_unico' },
  'src/modules/pricing/pricing.service.ts#syncCardPrice': { exento: 'fuentes pokemontcg/PPT sin producto TCGplayer: la evidencia es por producto×acabado' },
  'src/modules/pricing/pricing.service.ts#persistArbiterReferenceIn': { exento: 'fuentes de árbitro tcgdex/cardmarket, sin producto' },
  'src/modules/pricing/pricing.service.ts#promoteRobustReference': { exento: 'precio que el dueño ACEPTÓ en la cola de revisión' },
  'src/modules/pricing/pricing.service.ts#persistGradedEstimateReference': { exento: 'graduadas: fuera del alcance de la evidencia (raw NM)' },
  'src/modules/pricing/pricing.service.ts#persistSealedMarketReference': { exento: 'sellado: fuera del alcance de la evidencia' },
  'src/modules/pricing/pricing.service.ts#applyManualOverride': { exento: 'el precio a mano gana' },
  'src/modules/catalog/auto-link-admin.service.ts#unlink': { exento: 'solo BORRA las referencias automáticas del producto que se desliga; no escribe ningún precio' },
  'src/modules/catalog/graded-estimates.controller.ts#remove': { exento: 'solo BORRA estimados graduados (productType graded); no escribe precios raw' },
  'prisma/prune-p53-price-reference.ts#main': { exento: 'script de poda del histórico: avanza `evidenceDate` y borra duplicados; no escribe precios nuevos' },
  'prisma/seed-e2e.ts#seedE2E': { exento: 'siembra de datos de prueba E2E (no corre contra producción)' },
  'src/modules/catalog/promo-set-products.service.ts#run': { exento: 'solo re-cuelga cardId de filas existentes; no escribe ningún precio' },
  'src/modules/pricing/price-reference-retention.service.ts#deleteDominated': { exento: '§PRECIOS-RETENCION(-2): solo BORRA historia vencida por fuente y ya superada por una fila más nueva de su serie; no escribe precios' },
};

const WRITE_METHODS = new Set(['create', 'createMany', 'createManyAndReturn', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);
const READ_METHODS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow', 'count', 'aggregate', 'groupBy']);
const NESTED_WRITE_KEYS = new Set(['create', 'createMany', 'connectOrCreate', 'upsert', 'update', 'updateMany', 'delete', 'deleteMany', 'set']);
const SQL_WRITE = /\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM|MERGE\s+INTO|TRUNCATE(?:\s+TABLE)?)\s+(?:ONLY\s+)?(?:"?public"?\.)?"?PriceReference"?/i;

function relationNames(): Set<string> {
  const schema = fs.readFileSync(path.join(BACKEND, 'prisma', 'schema.prisma'), 'utf8');
  const out = new Set<string>();
  for (const m of schema.matchAll(/^\s+(\w+)\s+PriceReference(\[\])?\??\s*(@|$)/gm)) out.add(m[1]);
  return out;
}

function enclosingName(node: ts.Node): string {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if ((ts.isMethodDeclaration(n) || ts.isFunctionDeclaration(n)) && n.name) return n.name.getText();
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name)) return n.parent.name.text;
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isPropertyAssignment(n.parent)) return n.parent.name.getText();
  }
  return '<módulo>';
}

/** Escritores de `PriceReference` que ve el AST de un fichero: nombre de la función que lo contiene → motivo(s). */
export function scanSource(text: string, fileName: string, rels: ReadonlySet<string> = relationNames()): Map<string, string[]> {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith('.js') || fileName.endsWith('.mjs') ? ts.ScriptKind.JS : ts.ScriptKind.TS);
  const found = new Map<string, string[]>();
  const add = (node: ts.Node, why: string) => {
    const k = enclosingName(node);
    found.set(k, [...(found.get(k) ?? []), why]);
  };
  const isPR = (n: ts.Node): boolean =>
    (ts.isPropertyAccessExpression(n) && n.name.text === 'priceReference') || (ts.isElementAccessExpression(n) && ts.isStringLiteralLike(n.argumentExpression) && n.argumentExpression.text === 'priceReference');
  const visit = (n: ts.Node): void => {
    // 1) acceso al delegado `priceReference`
    if (isPR(n)) {
      const p = n.parent;
      const method = ts.isPropertyAccessExpression(p) && p.expression === n ? p.name.text : null;
      if (method == null || WRITE_METHODS.has(method) || !READ_METHODS.has(method)) add(n, method ? `escritura/uso no leído: .${method}` : 'delegado priceReference guardado o pasado (alias)');
    }
    // desestructurado: const { priceReference } = tx  /  ({ priceReference: x })
    if (ts.isBindingElement(n)) {
      const nm = (n.propertyName ?? n.name).getText().replace(/['"]/g, '');
      if (nm === 'priceReference') add(n, 'priceReference desestructurado');
    }
    // 2) escritura anidada por relación
    if (ts.isPropertyAssignment(n) && rels.has(n.name.getText().replace(/['"]/g, '')) && ts.isObjectLiteralExpression(n.initializer)) {
      for (const pr of n.initializer.properties) if (pr.name && NESTED_WRITE_KEYS.has(pr.name.getText().replace(/['"]/g, ''))) add(n, `escritura anidada por relación ${n.name.getText()}.${pr.name.getText()}`);
    }
    // 3) SQL crudo
    if (ts.isNoSubstitutionTemplateLiteral(n) || ts.isStringLiteral(n) || ts.isTemplateExpression(n)) {
      const raw = ts.isTemplateExpression(n) ? [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ') : n.text;
      if (SQL_WRITE.test(raw.replace(/\s+/g, ' '))) add(n, 'SQL crudo de escritura sobre PriceReference');
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

/** ¿El cuerpo de la función `name` contiene una LLAMADA real a `evidenceEmittedUsd`? (los comentarios no son AST). */
export function callsEvidencePoint(text: string, fileName: string, name: string): boolean {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  let ok = false;
  const visit = (n: ts.Node): void => {
    if ((ts.isMethodDeclaration(n) || ts.isFunctionDeclaration(n)) && n.name?.getText() === name && n.body) {
      const inner = (c: ts.Node): void => {
        if (ts.isCallExpression(c) && ts.isIdentifier(c.expression) && c.expression.text === 'evidenceEmittedUsd') ok = true;
        ts.forEachChild(c, inner);
      };
      inner(n.body);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return ok;
}

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === 'test' || e.name === 'dist') continue;
      walk(p, out);
    } else if (/\.(ts|js|mjs|cjs)$/.test(e.name) && !/\.(spec|e2e-spec|d)\.ts$/.test(e.name) && !/\.spec\.[mc]?js$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Todo el código que puede correr contra la BD real. `prisma/` solo sus `.ts` de primer nivel (las migraciones son SQL). */
function scope(): string[] {
  const top = fs.existsSync(path.join(BACKEND, 'prisma')) ? fs.readdirSync(path.join(BACKEND, 'prisma')).filter((f) => /\.(ts|js|mjs)$/.test(f) && !/\.(spec|e2e-spec)\./.test(f) && !f.endsWith('.d.ts')).map((f) => path.join(BACKEND, 'prisma', f)) : [];
  return [...walk(path.join(BACKEND, 'src')), ...top, ...walk(path.join(BACKEND, 'scripts'))];
}

function writers(): Map<string, string> {
  const rels = relationNames();
  const found = new Map<string, string>();
  for (const f of scope()) {
    const text = fs.readFileSync(f, 'utf8');
    if (!/priceReference|PriceReference/i.test(text)) continue;
    for (const name of scanSource(text, f, rels).keys()) found.set(`${path.relative(BACKEND, f)}#${name}`, f);
  }
  return found;
}

describe('§PRECIO-EVIDENCIA PE-8: escritores de PriceReference clasificados (AST)', () => {
  const found = writers();
  it('todo escritor está clasificado y todo clasificado existe', () => {
    expect([...found.keys()].sort()).toEqual(Object.keys(CLASSIFIED).sort());
  });
  it('los que pasan por el punto único lo LLAMAN en el cuerpo de la función (no basta el texto)', () => {
    for (const [k, c] of Object.entries(CLASSIFIED)) {
      if (!('via' in c)) continue;
      const [file, name] = k.split('#');
      expect(callsEvidencePoint(fs.readFileSync(path.join(BACKEND, file), 'utf8'), file, name)).toBe(true);
    }
  });
  it('§PRECIOS-RETENCION (PR-S1): la exención de `deleteDominated` vale SOLO para su único SQL de borrado', () => {
    const file = 'src/modules/pricing/price-reference-retention.service.ts';
    const reasons = scanSource(fs.readFileSync(path.join(BACKEND, file), 'utf8'), file).get('deleteDominated');
    expect(reasons).toEqual(['SQL crudo de escritura sobre PriceReference']);
  });
  it('los exentos llevan motivo', () => {
    for (const c of Object.values(CLASSIFIED)) if ('exento' in c) expect(c.exento.length).toBeGreaterThan(15);
  });
});

describe('EV-S8: el detector se pone ROJO con los seis métodos de saltarse el punto único (fixtures)', () => {
  const rels = new Set(['priceReferences']);
  const scan = (src: string, file = 'x.ts') => scanSource(src, file, rels);
  it('1. llamada partida en 2 líneas', () => {
    expect([...scan('class A { async f(tx: any) {\n await tx.priceReference\n  .upsert(\n { } ); } }').keys()]).toEqual(['f']);
  });
  it('2. alias del delegado (const d = tx.priceReference; d.create(...)) y desestructurado', () => {
    expect([...scan('function g(tx: any) { const d = tx.priceReference; return d.create({}); }').keys()]).toEqual(['g']);
    expect([...scan('function g(tx: any) { const { priceReference } = tx; return priceReference.update({}); }').keys()]).toEqual(['g']);
    expect([...scan("function g(tx: any) { return tx['priceReference'].deleteMany({}); }").keys()]).toEqual(['g']);
  });
  it('3. $executeRaw con INSERT / UPDATE / DELETE (plantilla y cadena)', () => {
    expect([...scan('async function h(p: any) { await p.$executeRaw`INSERT INTO "PriceReference" ("id") VALUES (1)`; }').keys()]).toEqual(['h']);
    expect([...scan('async function h(p: any, x: number) { await p.$executeRaw`UPDATE "PriceReference" SET "priceMxnCents" = ${x}`; }').keys()]).toEqual(['h']);
    expect([...scan("async function h(p: any) { await p.$executeRawUnsafe('DELETE FROM \"PriceReference\"'); }").keys()]).toEqual(['h']);
  });
  it('4. escritura anidada por relación hacia PriceReference', () => {
    expect([...scan('async function n(p: any) { await p.card.update({ where: {}, data: { priceReferences: { create: { priceMxnCents: 1 } } } }); }').keys()]).toEqual(['n']);
  });
  it('5. script fuera de src/ (alcance: backend/prisma/*.ts y backend/scripts)', () => {
    const dirs = scope().map((f) => path.relative(BACKEND, f));
    expect(dirs.some((f) => f.startsWith('prisma/') && f.endsWith('.ts'))).toBe(true);
    expect(dirs.some((f) => f.startsWith('scripts/'))).toBe(true);
    expect(dirs.some((f) => f.startsWith('src/'))).toBe(true);
    expect(dirs.some((f) => f.startsWith('prisma/seed-e2e'))).toBe(true);
  });
  it('6. quitar la llamada real dejando el texto en un comentario ⇒ el escritor gobernado deja de pasar', () => {
    const real = 'class R { async upsertVariantPrice() { const e = await evidenceEmittedUsd(deps, a, b, c); return e; } }';
    const fake = 'class R { async upsertVariantPrice() { /* evidenceEmittedUsd(deps, a, b, c) */ const s = "evidenceEmittedUsd("; return s; } }';
    expect(callsEvidencePoint(real, 'r.ts', 'upsertVariantPrice')).toBe(true);
    expect(callsEvidencePoint(fake, 'r.ts', 'upsertVariantPrice')).toBe(false);
  });
  it('controles: las LECTURAS directas no son escritores', () => {
    expect(scan('async function r(p: any) { await p.priceReference.findMany({}); await p.priceReference.count(); await p.$queryRaw`SELECT * FROM "PriceReference"`; }').size).toBe(0);
  });
});
