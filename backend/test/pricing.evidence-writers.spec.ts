/**
 * §PRECIO-EVIDENCIA PE-8 — fija la lista CLASIFICADA de escritores de `PriceReference`. Un escritor nuevo sin clasificar rompe esta prueba: hay que
 * decidir si PASA por el punto único (`evidenceEmittedUsd`, `pricing/price-evidence-writer.ts`) o es EXENTO con motivo.
 */
import * as fs from 'fs';
import * as path from 'path';

const SRC = path.join(__dirname, '..', 'src');
const WRITE = /priceReference\.(upsert|update|create|updateMany|createMany)\(/;

type Class = { via: 'punto_unico' } | { exento: string };
const CLASSIFIED: Record<string, Class> = {
  'modules/pricing/pricing.service.ts#persistMarketReference': { via: 'punto_unico' },
  'modules/catalog/card-product-resolver.service.ts#upsertVariantPrice': { via: 'punto_unico' },
  'modules/pricing/pricing.service.ts#syncCardPrice': { exento: 'fuentes pokemontcg/PPT sin producto TCGplayer: la evidencia es por producto×acabado' },
  'modules/pricing/pricing.service.ts#persistArbiterReferenceIn': { exento: 'fuentes de árbitro tcgdex/cardmarket, sin producto' },
  'modules/pricing/pricing.service.ts#promoteRobustReference': { exento: 'precio que el dueño ACEPTÓ en la cola de revisión' },
  'modules/pricing/pricing.service.ts#persistGradedEstimateReference': { exento: 'graduadas: fuera del alcance de la evidencia (raw NM)' },
  'modules/pricing/pricing.service.ts#persistSealedMarketReference': { exento: 'sellado: fuera del alcance de la evidencia' },
  'modules/pricing/pricing.service.ts#applyManualOverride': { exento: 'el precio a mano gana' },
  'modules/catalog/promo-set-products.service.ts#run': { exento: 'solo re-cuelga cardId de filas existentes; no escribe ningún precio' },
};

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts')) out.push(p);
  }
  return out;
}

function writers(): Map<string, string> {
  const found = new Map<string, string>();
  for (const f of walk(SRC)) {
    const lines = fs.readFileSync(f, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!WRITE.test(line) || /^\s*(\/\/|\*)/.test(line)) return;
      let name = '?';
      for (let j = i; j >= 0; j -= 1) {
        const m = /^ {2}(?:private |public |protected )?(?:static )?(?:async )?([A-Za-z0-9_]+)\s*(?:<[^>]*>)?\(/.exec(lines[j]);
        if (m && !['if', 'for', 'while', 'switch', 'constructor'].includes(m[1])) {
          name = m[1];
          break;
        }
      }
      found.set(`${path.relative(SRC, f)}#${name}`, f);
    });
  }
  return found;
}

describe('§PRECIO-EVIDENCIA PE-8: escritores de PriceReference clasificados', () => {
  const found = writers();
  it('todo escritor está clasificado y todo clasificado existe', () => {
    expect([...found.keys()].sort()).toEqual(Object.keys(CLASSIFIED).sort());
  });
  it('los que pasan por el punto único lo llaman', () => {
    for (const [k, c] of Object.entries(CLASSIFIED)) {
      if (!('via' in c)) continue;
      expect(fs.readFileSync(found.get(k) as string, 'utf8')).toContain('evidenceEmittedUsd(');
    }
  });
  it('los exentos llevan motivo', () => {
    for (const c of Object.values(CLASSIFIED)) if ('exento' in c) expect(c.exento.length).toBeGreaterThan(15);
  });
});
