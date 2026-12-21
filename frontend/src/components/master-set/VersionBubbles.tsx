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

/**
 * Pila SOBRE el arte, esquina inferior derecha del `span.relative` de TileHeader: SOLO el desglose por
 * versión (Inglés, Español, De liga, Patrón; únicamente cuenta > 0, ver `useVersionParts`), en burbujas
 * claras de fondo sólido. NO lleva «Total N»: el total es el globo oscuro de arriba-izquierda. Sin
 * otras versiones aparte de la inglesa sin liga (teja «normal») no se pinta nada. El `aria-label` del
 * grupo sí dice el total y las partes. No se atenúa con `dimmed` (vive fuera del arte atenuado).
 */
export function VersionBubbles({ cell, finish }: { cell: MasterSetCardCellDTO; finish: Finish }) {
  const t = useTranslations('masterSet.versions');
  const parts = useVersionParts(cell, finish);
  if (!parts) return null;
  const rest = parts.filter((p) => !p.total);
  if (!rest.some((p) => p.key !== 'default')) return null;
  const aria = t('aria', { total: parts[0].label, parts: rest.map((p) => p.label).join(', ') });
  return (
    <span
      role="group"
      aria-label={aria}
      className="pointer-events-none absolute bottom-1 right-1 flex max-w-[calc(100%-0.5rem)] flex-col items-end gap-0.5"
      data-testid="version-bubbles"
    >
      {rest.map((p) => (
        <span
          key={p.key}
          data-testid="version-bubble"
          aria-hidden
          className="max-w-full whitespace-nowrap border border-[color:var(--color-ink)] bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase leading-tight tracking-wide tabular-nums text-text"
        >
          {p.label}
        </span>
      ))}
    </span>
  );
}
