/**
 * privacy-version.ts — ÚNICO lugar del backend con la versión vigente del aviso de privacidad (API_CONTRACT_CARDSHOW_E2_FORMAS §5).
 * Debe ser igual a `version` de `frontend/src/content/legal/privacidad.es.ts` (lo comprueba `card-show-privacy-version.units.spec.ts`);
 * `version` sube SOLO si cambia lo consentido en un formulario (un cambio del aviso ajeno a ellos, p. ej. de medición, no la
 * mueve); cuando sube, suben ambos en el mismo commit. `PRIVACY_POLICY_VERSION` (env) puede sobrescribirla; producción no la fija.
 */
export const DEFAULT_PRIVACY_VERSION = '0.8-provisional-2026-12-09';

export function currentPrivacyVersion(config: { get(key: string): string | undefined }): string {
  return (config.get('PRIVACY_POLICY_VERSION') ?? '').trim() || DEFAULT_PRIVACY_VERSION;
}

/** CSR-21: el aviso 0.7 (solo correo) sigue valiendo para los avisos de correo de quien ya dio su consentimiento con él. */
export const LEGACY_NOTICE_PRIVACY_VERSIONS: readonly string[] = ['0.7-provisional-2026-12-08'];
