import { Prisma } from '@prisma/client';
import { currentPrivacyVersion, LEGACY_NOTICE_PRIVACY_VERSIONS } from '../privacy-version';

/**
 * notice-consent.util.ts — §CARDSHOW-EVENTOS entrega 2, CSE-S1 (CRITERIOS §H «Consentimiento por contacto»). Funciones PURAS: qué contactos
 * pueden recibir avisos según la `privacyVersion` de sus orígenes de consentimiento. Las usan el trabajo de anuncio Y el CSV `purpose=notices`.
 */

/**
 * Versiones elegibles = `CS_NOTICE_PRIVACY_VERSIONS` (coma-separado, leída EN CADA LLAMADA) ∪ {versión vigente}. CSE-S1: la vigente solo cuenta
 * para consentimientos GRABADOS con ella (leads `notify_next`, compras futuras); los contactos anteriores (otra `privacyVersion`) siguen
 * dependiendo de la lista, que la fija seguridad-lead. Nunca queda vacía: la vigente siempre está.
 */
export function noticePrivacyVersions(config: { get(key: string): string | undefined }): string[] {
  const raw = config.get('CS_NOTICE_PRIVACY_VERSIONS') ?? process.env.CS_NOTICE_PRIVACY_VERSIONS ?? '';
  const listed = String(raw).split(',').map((v) => v.trim()).filter((v) => v !== '');
  return [...new Set([...listed, ...LEGACY_NOTICE_PRIVACY_VERSIONS, currentPrivacyVersion(config)])]; // CSR-21: 0.7 y la vigente (0.8)
}

/** CSE-S1: ¿algún origen de consentimiento del contacto tiene una `privacyVersion` de la lista? Sin lista ⇒ `false`. */
export function hasNoticeConsent(consentOrigins: unknown, versions: readonly string[]): boolean {
  if (versions.length === 0 || !Array.isArray(consentOrigins)) return false;
  return (consentOrigins as { privacyVersion?: unknown }[]).some((o) => o && typeof o.privacyVersion === 'string' && versions.includes(o.privacyVersion));
}

/** Filtro Prisma de la base de avisos: con correo, sin baja ni supresión, con un origen de consentimiento válido. */
export function noticeBaseWhere(versions: readonly string[]): Prisma.CardShowContactWhereInput {
  if (versions.length === 0) return { id: { in: [] } };
  return {
    email: { not: null },
    noticesUnsubscribedAt: null,
    OR: versions.map((v) => ({ consentOrigins: { array_contains: [{ privacyVersion: v }] } })),
  };
}

