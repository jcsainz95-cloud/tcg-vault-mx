import { useLocale } from 'next-intl';
import es from './messages.es.json';
import en from './messages.en.json';
import type { NameField, NameReason } from './validate';

/**
 * §NOMBRE-APELLIDO · textos propios (es/en), fuera de `messages/*.json` a propósito: la puerta «completa tus datos» vive
 * en el layout raíz y el trinquete de bytes de la portada (`layout.messages.test`) no admite más namespaces.
 * Paridad es/en fijada en `copy.test.ts`.
 */
export type NameCopy = typeof es;

export function nameCopyFor(locale: string): NameCopy {
  return locale === 'en' ? (en as NameCopy) : es;
}

export function useNameCopy(): NameCopy {
  return nameCopyFor(useLocale());
}

/** Mensaje para un campo y un motivo (local o del servidor). Motivo desconocido ⇒ el genérico amable, nunca «inválido». */
export function nameErrorText(
  copy: NameCopy,
  field: NameField,
  reason: NameReason | string | undefined,
  audience: 'self' | 'admin' = 'self',
): string {
  const src = audience === 'admin' ? copy.errorsAdmin : copy.errors;
  const table = src[field] as Record<string, string>;
  return (reason && table[reason]) || src.generic;
}
