'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { STALE_PRODUCT_CODES } from '../ids-capture';

/** Mensaje de una línea que no subió, en el contexto del alta (AL-4: errores por código). */
export function useErrorText() {
  const t = useTranslations('admin.m1');
  const tl = useTranslations('admin.lot');
  const tc = useTranslations('common');
  const tRoot = useTranslations();
  return useCallback(
    (code: string, message?: string) => {
      if (code === 'NOT_SENT') return tl('notSent');
      if (STALE_PRODUCT_CODES.includes(code)) return t('versionRefreshed');
      if (t.has(`errorByCode.${code}`)) return t(`errorByCode.${code}`);
      if (code === 'PATTERN_CHOICE_REQUIRED') return tRoot('pattern.serverRequired');
      if (code === 'PATTERN_NOT_FOUND') return tRoot('pattern.notFound');
      if (code === 'PATTERN_FINISH_MISMATCH') return tRoot('pattern.finishMismatch');
      if (tRoot.has(`admin.costCapture.errors.${code}`)) return tRoot(`admin.costCapture.errors.${code}`);
      if (tRoot.has(`error.${code}`)) return tRoot(`error.${code}`);
      return message || tc('errorGeneric');
    },
    [t, tl, tc, tRoot],
  );
}
