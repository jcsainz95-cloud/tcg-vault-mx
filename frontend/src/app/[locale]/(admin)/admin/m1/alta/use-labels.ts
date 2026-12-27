'use client';

import { useCallback } from 'react';
import { useTranslations } from 'next-intl';
import { usePatternLabel } from '@/components/domain/PatternText';
import { stampWithFinishLabel } from '../IdsCaptureFields';
import type { PreviewVersion } from '@/lib/api/inventory-alta';
import type { VersionText } from './lot';

/** Los rótulos de versión (los mismos que el alta rápida: acabado, liga y patrón). */
export function useVersionLabels() {
  const tIds = useTranslations('admin.m1.ids');
  const tv = useTranslations('version');
  const tp = useTranslations('pattern');
  const pattern = usePatternLabel();

  const versionName = useCallback(
    (v: Pick<PreviewVersion, 'finishLabel' | 'stamp' | 'pattern'>, patterned: boolean) => {
      if (v.pattern) return pattern(v.pattern);
      const finish = tv(`finishLabel.${v.finishLabel}`);
      if (v.stamp) return `${stampWithFinishLabel(tIds, tv, v.stamp, null)} (${finish})`;
      return patterned && v.finishLabel === 'reverse_holo' ? tp('normal') : finish;
    },
    [pattern, tIds, tv, tp],
  );

  /** «Inglés, Holo» de una línea ya subida. */
  const lineName = useCallback(
    (l: VersionText) => {
      const parts = [tv(`language.${l.language}`)];
      if (l.finishLabel) parts.push(versionName({ finishLabel: l.finishLabel, stamp: l.stamp, pattern: l.pattern }, l.normalPattern));
      return parts.join(', ');
    },
    [tv, versionName],
  );

  return { versionName, lineName };
}
