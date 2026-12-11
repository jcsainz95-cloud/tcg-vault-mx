/**
 * photo.units.spec.ts — §FOTO: higiene de la llave (FT-13/FT-A6), costo por llamada (FT-29) y lectura segura de los diales (FT-15/28).
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { PHOTO_SETTING_DEFAULTS, PhotoConfigService } from '../src/modules/photo/photo-config.service';
import { PhotoService } from '../src/modules/photo/photo.service';

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });

describe('FT-A6 · la llave solo vive en el entorno', () => {
  const files = walk(join(__dirname, '..', 'src'));
  it('ningún literal con forma de llave de Anthropic en src/', () => {
    const hits = files.filter((f) => /sk-ant-[A-Za-z0-9_-]{8,}/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('solo vision.provider.ts lee ANTHROPIC_API_KEY, y nunca la interpola en un log, error o mensaje', () => {
    const readers = files.filter((f) => /process\.env\.ANTHROPIC_API_KEY/.test(readFileSync(f, 'utf8'))).map((f) => f.split('src/')[1]);
    expect(readers).toEqual(['modules/photo/vision.provider.ts']);
    const src = readFileSync(join(__dirname, '..', 'src/modules/photo/vision.provider.ts'), 'utf8');
    expect(src).not.toMatch(/(logger|Error)\([^)]*apiKey/);
    expect(src).not.toMatch(/\$\{[^}]*apiKey[^}]*\}[^;]*(logger|throw)/);
  });
});

describe('FT-29 · costo por llamada', () => {
  const svc = (rate: number | Error) =>
    new PhotoService(
      {} as never, {} as never, {} as never, {} as never,
      { getCurrent: async () => { if (rate instanceof Error) throw rate; return { rate }; } } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never,
    );
  const s = { ...PHOTO_SETTING_DEFAULTS };
  it('micro-USD = ceil(tokens × USD/MTok); centavos MXN = ceil(µUSD × tc / 10 000)', async () => {
    expect(await svc(18.5).costOf(1000, 100, s)).toEqual({ costMicroUsd: 150, costCentsMxn: 1 });
    expect(await svc(18.5).costOf(1_000_000, 0, s)).toEqual({ costMicroUsd: 100_000, costCentsMxn: 185 });
    expect(await svc(20).costOf(1_000_001, 0, s).then((r) => r.costCentsMxn)).toBe(Math.ceil((Math.ceil(100_000.1) * 20) / 10_000));
  });
  it('sin tokens cuesta 0; sin tipo de cambio queda registrado el USD y 0 centavos (no se inventa un tipo de cambio)', async () => {
    expect(await svc(18.5).costOf(0, 0, s)).toEqual({ costMicroUsd: 0, costCentsMxn: 0 });
    expect(await svc(new Error('fx')).costOf(1000, 100, s)).toEqual({ costMicroUsd: 150, costCentsMxn: 0 });
  });
});

describe('FT-15/28 · diales leídos de ConfigSetting', () => {
  const cfg = (rows: { key: string; valueJson: unknown }[]) => new PhotoConfigService({ configSetting: { findMany: async () => rows } } as never);
  it('sin filas ⇒ defaults documentados (80 / 300 / 1000 / MX$100)', async () => {
    expect(await cfg([]).get()).toMatchObject({ photo_match_confidence: 80, photo_daily_cap_user: 300, photo_daily_cap_global: 1000, photo_cost_alert_cents: 10_000 });
  });
  it('un valor corrupto o fuera de rango en BD NO se usa (jamás un tope 0 por accidente)', async () => {
    const got = await cfg([
      { key: 'photo_daily_cap_user', valueJson: 0 },
      { key: 'photo_daily_cap_global', valueJson: 'mil' },
      { key: 'photo_match_confidence', valueJson: 150 },
      { key: 'photo_cost_alert_cents', valueJson: 5000 },
    ]).get();
    expect(got).toMatchObject({ photo_daily_cap_user: 300, photo_daily_cap_global: 1000, photo_match_confidence: 80, photo_cost_alert_cents: 5000 });
  });
});
