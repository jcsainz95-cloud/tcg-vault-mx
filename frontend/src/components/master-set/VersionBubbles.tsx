'use client';

import { useTranslations } from 'next-intl';
import type { CardLanguage, Finish, MasterSetCardCellDTO } from '@/types/contract';

/**
 * §BURBUJAS (HECHOS:591): total + desglose por versión de UNA teja (carta, acabado). Compartida por los
 * tres binders (inventario de la tienda, bóveda desde el panel y bóveda del cliente): todos pintan
 * `BinderTile`, que usa este módulo. Sin el campo `versionsByFinish[finish]` no hay nada que pintar.
 */
export function versionsFor(cell: MasterSetCardCellDTO, finish: Finish) {
  return cell.versionsByFinish?.[finish] ?? null;
}

export function defaultCountFor(cell: MasterSetCardCellDTO, finish: Finish): number {
  return (cell.countsByFinish ?? []).find((c) => c.finish === finish)?.count ?? 0;
}

type Part = { key: string; label: string; total?: boolean };

export function useVersionParts(cell: MasterSetCardCellDTO, finish: Finish): Part[] | null {
  const t = useTranslations('masterSet.versions');
  const v = versionsFor(cell, finish);
  if (!v) return null;
  const def = defaultCountFor(cell, finish);
  const parts: Part[] = [{ key: 'total', label: t('total', { count: v.total }), total: true }];
  if (def > 0) parts.push({ key: 'default', label: t('default', { count: def }) });
  (['en', 'es'] as CardLanguage[]).forEach((l) => {
    // «en» sin liga ES la versión por defecto: nunca viaja en byLanguage; se tolera por robustez.
    const n = v.byLanguage[l] ?? 0;
    if (n > 0 && l !== 'en') parts.push({ key: `lang-${l}`, label: t(`lang_${l}`, { count: n }) });
  });
  if (v.league > 0) parts.push({ key: 'league', label: t('league', { count: v.league }) });
  if (v.pattern > 0) parts.push({ key: 'pattern', label: t('pattern', { count: v.pattern }) });
  return parts;
}

export function VersionBubbles({ cell, finish }: { cell: MasterSetCardCellDTO; finish: Finish }) {
  const t = useTranslations('masterSet.versions');
  const parts = useVersionParts(cell, finish);
  if (!parts) return null;
  const aria = t('aria', { total: parts[0].label, parts: parts.slice(1).map((p) => p.label).join(', ') });
  return (
    <span role="group" aria-label={aria} className="mt-2 flex flex-wrap gap-1" data-testid="version-bubbles">
      {parts.map((p) => (
        <span
          key={p.key}
          data-testid="version-bubble"
          aria-hidden
          className={`max-w-full whitespace-nowrap border px-1.5 py-0.5 font-mono text-[10px] uppercase leading-tight tracking-wide tabular-nums ${
            p.total ? 'border-[color:var(--color-ink)] bg-[color:var(--color-ink)] text-[color:var(--color-on-ink)]' : 'border-border-strong text-muted'
          }`}
        >
          {p.label}
        </span>
      ))}
    </span>
  );
}
