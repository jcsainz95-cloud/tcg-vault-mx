'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { LeaguePanel } from './LeaguePanel';
import type { LineActions } from './LineControls';
import type { LineView } from './lot';

const LINK = 'min-h-11 text-left text-xs text-text underline underline-offset-4 hover:text-accent focus-visible:shadow-focus focus-visible:outline-none disabled:opacity-40';

/** «Otra versión» (otra línea de la misma carta, AL-6) y «Versiones de liga» (AL-4). */
export function LineExtras({ view, actions, disabled, onVersionsChanged }: { view: LineView; actions: LineActions; disabled: boolean; onVersionsChanged: (cardId: string) => void }) {
  const t = useTranslations('admin.lot');
  const [open, setOpen] = useState(false);
  const { line } = view;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap gap-x-4">
        <button type="button" className={LINK} disabled={disabled} onClick={() => actions.another(line.id)}>
          {t('anotherVersion')}
        </button>
        <button type="button" className={LINK} disabled={disabled} aria-expanded={open && !disabled} onClick={() => setOpen((o) => !o)}>
          {t('leagueVersions')}
        </button>
      </div>
      {open && !disabled && (
        <LeaguePanel
          line={line}
          preview={view.card}
          onPick={(patch) => {
            if (patch.version) actions.version(line.id, patch.version);
            if (patch.language) actions.language(line.id, patch.language);
          }}
          onVersionsChanged={() => onVersionsChanged(line.card.id)}
        />
      )}
    </div>
  );
}
