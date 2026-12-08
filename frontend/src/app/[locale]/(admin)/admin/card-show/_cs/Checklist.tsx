'use client';

import { useTranslations } from 'next-intl';
import type { CsSummary } from '@/lib/api/card-show-events';
import { Eyebrow } from './shared';

/** Claves que manda el servidor (`summary.checklist[].key`, card-show-events.service.ts) → clave de mensajes. */
export const CHECK_KEY: Record<string, string> = {
  venue_days: 'venueDays', announce_sales: 'announceSales', entry: 'entry', tournaments_prizes: 'tournaments',
  cover: 'cover', sponsor_logos: 'logos', mostrador_link: 'mostradorLink', cuts_unclosed: 'cuts',
};

/** «Pendientes» del evento: lo calcula el servidor (`summary.checklist`); aquí solo se pinta, en texto. */
export function Checklist({ items }: { items: CsSummary['checklist'] }) {
  const t = useTranslations('admin.csx.ev');
  return (
    <div className="flex flex-col">
      <Eyebrow>{t('pending')}</Eyebrow>
      <ul className="mt-2 divide-y divide-border border-y border-border">
        {items.map((c) => (
          <li key={c.key} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span>{(() => { const k = CHECK_KEY[c.key] ?? c.key; return t.has(`check.${k}`) ? t(`check.${k}`) : c.key; })()}</span>
            <span className={c.done ? 'font-mono text-[11px] uppercase tracking-[0.06em] text-muted' : 'font-mono text-[11px] uppercase tracking-[0.06em] text-accent'}>
              {c.done ? t('done') : c.blocking ? t('missing') : t('missingSoft')}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
