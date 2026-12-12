'use client';

import { useMessages, useTranslations } from 'next-intl';
import type { PatternDTO } from '@/types/contract';

/**
 * §BALL (`API_CONTRACT_BALL.md` §4): rótulo es/en de una versión con patrón por su `code`; un código sin clave
 * (`pattern.label.<code>`) cae al `label` del servidor, ya humanizado. Vive en el namespace `pattern`, fuera de la portada.
 */
export function usePatternLabel(): (p: Pick<PatternDTO, 'code' | 'label'>) => string {
  const t = useTranslations('pattern');
  const messages = useMessages() as { pattern?: { label?: Record<string, unknown> } };
  const labels = messages.pattern?.label;
  // BALL-S3 / CF-11: `constructor`, `toString`, `__proto__` NO son rótulos aunque el objeto los herede: solo claves propias.
  return (p) =>
    labels && Object.hasOwn(labels, p.code) && typeof labels[p.code] === 'string'
      ? t(`label.${p.code}`)
      : p.label || p.code;
}
