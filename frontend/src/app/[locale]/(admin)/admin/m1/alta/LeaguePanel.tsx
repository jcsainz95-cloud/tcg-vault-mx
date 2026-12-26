'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getCardVersions } from '@/lib/api';
import { PatternField } from '@/components/domain/PatternField';
import type { CardVersionsResponse, Finish, PatternDTO } from '@/types/contract';
import { IdsCaptureFields } from '../IdsCaptureFields';
import { captureModel } from '../ids-capture';
import { hasPatterns, selOf, type LotLine, type VersionSel } from './lot';
import type { PreviewCard } from '@/lib/api/inventory-alta';
import type { CardLanguage } from '@/types/contract';

/**
 * «Versiones de liga» de UNA línea (AL-4, HECHOS:288,290): los mismos controles del alta de siempre (`IdsCaptureFields`:
 * idioma, liga, «+ Versión de liga» y candidatas), leyendo y escribiendo la versión de la línea.
 */
export function LeaguePanel({
  line,
  preview,
  onPick,
  onVersionsChanged,
}: {
  line: LotLine;
  preview: PreviewCard | undefined;
  onPick: (patch: { version?: VersionSel; language?: CardLanguage }) => void;
  onVersionsChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const key = ['card-versions', line.card.id];
  const query = useQuery({ queryKey: key, queryFn: () => getCardVersions(line.card) });
  const data = query.data;
  const base = useMemo(() => (data ? { ...data, combos: data.combos.filter((c) => !c.pattern) } : data), [data]);
  const finish: Finish = line.version?.finish ?? line.card.availableFinishes[0] ?? 'normal';
  const stampId = line.version?.cardProductId ?? null;
  const model = captureModel(base, line.card.availableFinishes, finish, line.language, stampId);
  const patterns = useMemo(() => {
    const m = new Map<string, PatternDTO>();
    for (const v of preview?.versions ?? []) if (v.pattern) m.set(v.pattern.code, v.pattern);
    return [...m.values()];
  }, [preview]);

  const pickFinish = (f: Finish, stamp: number | null = stampId) =>
    onPick({ version: { finish: f, ...(stamp != null ? { cardProductId: stamp } : {}) } });

  function pickStamp(productId: number | null, res: CardVersionsResponse | undefined = data) {
    const finishes = (res?.combos ?? []).filter((c) => (c.stamp?.productId ?? null) === productId).map((c) => c.finish);
    pickFinish(finishes.length === 0 || finishes.includes(finish) ? finish : finishes[0], productId);
  }

  return (
    <div className="flex flex-col gap-4 border border-border-strong p-3">
      <IdsCaptureFields
        card={line.card}
        model={model}
        data={data}
        isLoading={query.isLoading}
        isError={query.isError}
        onRetry={() => void query.refetch()}
        finish={finish}
        onFinish={(f) => pickFinish(f)}
        language={line.language}
        onLanguage={(language) => onPick({ language })}
        onStamp={(id) => pickStamp(id, queryClient.getQueryData<CardVersionsResponse>(key))}
        onAttached={(res) => {
          queryClient.setQueryData(key, res);
          onVersionsChanged();
        }}
        onManualCreated={async (res, f) => {
          await queryClient.refetchQueries({ queryKey: key });
          pickFinish(f, res.stamp.productId);
          onVersionsChanged();
        }}
      />
      {hasPatterns(preview) && finish === 'reverse_holo' && stampId == null && (
        <PatternField
          options={patterns}
          value={line.versionState !== 'set' ? undefined : (line.version?.pattern ?? null)}
          onChange={(p) => {
            const found = preview?.versions?.find((v) => v.finish === 'reverse_holo' && !v.stamp && (v.pattern?.code ?? null) === p);
            onPick({ version: found ? selOf(found) : { finish: 'reverse_holo', ...(p ? { pattern: p } : {}) } });
          }}
        />
      )}
    </div>
  );
}
