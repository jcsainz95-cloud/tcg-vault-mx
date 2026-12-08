/** E2 §5: la versión del aviso de privacidad del backend es IGUAL a la del texto del front (lectura del archivo; no se importa código del front). */
import { readFileSync } from 'fs';
import { join } from 'path';
import { DEFAULT_PRIVACY_VERSION, currentPrivacyVersion } from '../src/modules/card-show/privacy-version';

describe('PRIVACY_POLICY_VERSION', () => {
  it('el default del backend == `version` de frontend/src/content/legal/privacidad.es.ts', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'frontend', 'src', 'content', 'legal', 'privacidad.es.ts'), 'utf8');
    const m = /^\s*version:\s*'([^']+)'\s*,/m.exec(src);
    expect(m).not.toBeNull();
    expect(DEFAULT_PRIVACY_VERSION).toBe((m as RegExpExecArray)[1]);
    expect(DEFAULT_PRIVACY_VERSION).toBe('0.7-provisional-2026-12-08');
  });
  it('el env la sobrescribe; vacío o ausente ⇒ el default (nunca «provisional»)', () => {
    expect(currentPrivacyVersion({ get: () => undefined })).toBe(DEFAULT_PRIVACY_VERSION);
    expect(currentPrivacyVersion({ get: () => '  ' })).toBe(DEFAULT_PRIVACY_VERSION);
    expect(currentPrivacyVersion({ get: () => ' x ' })).toBe('x');
  });
});
