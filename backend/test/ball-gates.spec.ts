/**
 * ball-gates.spec.ts — §BALL tras los gates, parte unitaria (sin infra): BALL-31 (S3, mapas sin prototipo), BALL-32 (S4, migraciones), CB-11 (B1, acabados de la
 * carta sin patrón) y CB-12 (B2, `versionOptionsOf`). Propiedad: backend.
 */
import * as fs from 'fs';
import * as path from 'path';
import { orderMailVersionTextOf } from '../src/modules/orders/mail/order-notice.templates';
import { KNOWN_PATTERN_CODES, parsePatternSuffix } from '../src/common/variant-product';
import { deriveAvailableFinishesFromProducts } from '../src/common/card-order';
import { versionOptionsOf } from '../src/modules/catalog/catalog.service';
import { versionDtoOf } from '../src/common/card-version';

describe('BALL-31 (S3) — códigos que son propiedades de Object.prototype', () => {
  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__', 'valueOf'])('correo es/en con código «%s»: cae al rótulo congelado, nunca imprime una función', (code) => {
    for (const locale of ['es', 'en'] as const) {
      const text = orderMailVersionTextOf({ language: 'en', stampType: null, stampLabel: null, patternCode: code, patternLabel: `Rótulo <b>${code}</b>`, finish: 'reverse_holo' }, locale);
      expect(text).toContain(`Rótulo <b>${code}</b>`); // el escape de HTML lo hace el layout del correo
      expect(text).not.toMatch(/function|native code|\[object/i);
    }
  });

  it('un código conocido sigue con su texto es/en', () => {
    expect(orderMailVersionTextOf({ language: 'en', stampType: null, stampLabel: null, patternCode: 'poke_ball', patternLabel: 'x', finish: 'reverse_holo' }, 'es')).toContain('Poké Ball');
    expect(orderMailVersionTextOf({ language: 'en', stampType: null, stampLabel: null, patternCode: 'energy_symbol', patternLabel: 'x', finish: 'reverse_holo' }, 'es')).toContain('Símbolo de Energía');
  });

  it.each(['(Constructor Pattern)', '(ToString Pattern)', '(__proto__ Pattern)', '(HasOwnProperty Pattern)'])('el parser con %s no lanza, da un código válido y NO es uno conocido', (suffix) => {
    const p = parsePatternSuffix(`Klink ${suffix}`);
    expect(p).not.toBeNull();
    expect(p!.code).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    expect(KNOWN_PATTERN_CODES.has(p!.code)).toBe(false);
  });
});

describe('BALL-32 (S4) — migraciones de §BALL', () => {
  const dir = path.join(__dirname, '..', 'prisma', 'migrations');
  const files = ['20270101000000_ball_pattern', '20270102000000_ball_order_item_pattern'].map((m) => ({ m, sql: fs.readFileSync(path.join(dir, m, 'migration.sql'), 'utf8') }));

  it.each(files)('$m: CHECK `NOT VALID` y `VALIDATE CONSTRAINT` en OTRA sentencia, reversa en la cabecera', ({ sql }) => {
    const add = sql.match(/ADD CONSTRAINT "([A-Za-z_]+)" CHECK \([\s\S]*?\)\s*NOT VALID;/);
    expect(add).not.toBeNull();
    const name = add![1];
    expect(sql).toMatch(new RegExp(`ALTER TABLE "[A-Za-z]+" VALIDATE CONSTRAINT "${name}";`));
    expect(sql.indexOf('VALIDATE CONSTRAINT')).toBeGreaterThan(sql.indexOf('NOT VALID')); // sentencia aparte, después
    expect(sql.split('\n').slice(0, 4).join('\n')).toMatch(/REVERSA:/);
  });

  it('ninguna migración de §BALL crea índice en `AuditLog` (D18)', () => {
    for (const { sql } of files) expect(sql).not.toMatch(/CREATE\s+(UNIQUE\s+)?INDEX[^;]*"AuditLog"/i);
    expect(fs.readFileSync(path.join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf8')).not.toMatch(/model AuditLog \{[\s\S]*?@@index\(\[entityId, action\]\)[\s\S]*?\n\}/);
  });
});

describe('B1 (CB-11) — `availableFinishes` sale solo de los productos de la carta', () => {
  it('un producto `variant` (patrón) no aporta acabados, aunque tenga precio', () => {
    expect(deriveAvailableFinishesFromProducts([{ kind: 'set_base', finishes: ['normal', 'reverse_holo'] }, { kind: 'variant', finishes: ['holofoil'] }])).toEqual(['normal', 'reverse_holo']);
  });
});

describe('B2 (CB-12) — `versionOptionsOf`: una opción por patrón', () => {
  const g = (lang: 'en' | 'es', pattern: { code: string; label: string } | null, price: number, stock: number, id: string) => ({
    dto: {
      finish: 'reverse_holo' as const,
      displayPriceCents: price,
      stockCount: stock,
      representativeInventoryItemId: id,
      version: versionDtoOf({ language: lang, stamp: pattern ? ({ productId: 900 + price, internalId: `u${price}`, type: 'prize_pack', label: null, finishes: ['holofoil'], inheritsBase: false, pattern: { ...pattern, refFinish: 'holofoil' } } as never) : null }),
    },
    listPriceCents: price,
  });

  it('base y Ball quedan separadas: stock sin sumar, precio y clave propios; `version.key` = `en.<code>`', () => {
    const out = versionOptionsOf([g('en', null, 500, 2, 'base'), g('en', { code: 'poke_ball', label: 'Poke Ball Pattern' }, 9000, 1, 'ball'), g('en', { code: 'master_ball', label: 'Master Ball Pattern' }, 30000, 3, 'master')]);
    expect(out.map((o) => [o.optionKey, o.stockCount, o.fromPriceCents, o.version.pattern?.code ?? null])).toEqual([
      ['en', 2, 500, null],
      ['en.master_ball', 3, 30000, 'master_ball'],
      ['en.poke_ball', 1, 9000, 'poke_ball'],
    ]);
    expect(out[2].representativeInventoryItemId).toBe('ball');
  });

  it('una Ball sola (sin pieza de la base) igual aparece', () => {
    const out = versionOptionsOf([g('es', { code: 'poke_ball', label: 'Poke Ball Pattern' }, 9000, 1, 'ball')]);
    expect(out.map((o) => o.optionKey)).toEqual(['es.poke_ball']);
  });
});
