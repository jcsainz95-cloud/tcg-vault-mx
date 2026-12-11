'use client';

import { useTranslations } from 'next-intl';
import type { PatternDTO } from '@/types/contract';

/**
 * §BALL (`API_CONTRACT_BALL.md` §4): rótulo es/en de una versión con patrón por su `code`; un código sin clave
 * (`pattern.label.<code>`) cae al `label` del servidor, ya humanizado. Vive en el namespace `pattern`, fuera de la portada.
 */
export function usePatternLabel(): (p: Pick<PatternDTO, 'code' | 'label'>) => string {
  const t = useTranslations('pattern');
  return (p) => (t.has(`label.${p.code}`) ? t(`label.${p.code}`) : p.label || p.code);
}
