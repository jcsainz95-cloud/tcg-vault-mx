'use client';

import { Fragment } from 'react';
import { useTranslations } from 'next-intl';
import { CardNumberCollection, CardPhotoViewer, type CardIdentity } from '@/components/domain/CardInfoDetail';
import { FinishMark } from '@/components/domain/FinishMark';
import { VersionChips } from '@/components/domain/VersionChip';
import { PatternBadge } from '@/components/domain/PatternField';
import { formatAge, formatDate } from '@/lib/format';
import { groupBySet, type SetOrderable } from '@/lib/preparation-order';
import type { AppLocale } from '@/i18n/routing';
import type { LocationView, PreparationItemDTO, VaultZone } from '@/types/contract';

/**
 * Piezas que comparten la tarjeta de ENVÍO y la de BÓVEDA de «Pedidos a preparar» (§35.3 / §36.2:
 * *misma caja, mismo orden del DOM; lo que cambia es qué hay en cada plano*). Viven aquí para que
 * las dos tarjetas no se separen en silencio: una carta se lee igual se vaya a un domicilio o a un
 * cajón.
 */

/** §32.4: lo desconocido es «—», nunca omitido en silencio. */
export const DASH = '—';

/**
 * Tono del **RÓTULO** (§35.3 regla 1: *el valor pesa más que su etiqueta*). Los rótulos se leen una
 * vez en la vida; los valores, cada vez.
 */
export const LABEL = 'font-mono text-[11px] uppercase tracking-[0.06em] text-muted';

/** Versalita de ESTADO (misma forma que `LABEL`, sin tono: cada uso decide su tinta). */
export const TAG = 'font-mono text-[11px] uppercase tracking-[0.06em]';

type Translator = ReturnType<typeof useTranslations>;

/**
 * **V3 (§36.0) — un cajón o una ubicación se nombra SIEMPRE con su zona**: «Custodia de clientes ·
 * C10-F01-S01». Las etiquetas se repiten entre zonas (`§M4-VAULT.1`), y una sola haría leer
 * `C01-F01-S01 → C01-F01-S01` como «ya está ahí». Las zonas salen de `admin.m1.zone.*`: *un solo
 * nombre para cada zona en todo el back-office* (§36.14).
 */
export function useZonedLabel() {
  const zoneName = useZoneName();
  return (zone: VaultZone, label: string) => `${zoneName(zone)} · ${label}`;
}

/** El nombre de una zona, de `admin.m1.zone.*` (⛔ no se duplica en otro espacio de nombres). */
export function useZoneName() {
  const tZone = useTranslations('admin.m1.zone');
  return (zone: VaultZone) => tZone(zone);
}

/** Antigüedad legible (CA #9) + la fecha absoluta al lado: el «hace N días» nunca la sustituye. */
export function AgeStamp({ iso, locale, t }: { iso: string; locale: AppLocale; t: Translator }) {
  return (
    <p className="flex flex-col items-start gap-0.5 text-sm sm:items-end">
      {/* P-7 / §32.4: `formatAge` devuelve `''` con una fecha ilegible ⇒ «—», nunca una línea en blanco. */}
      <span className="font-medium text-text">{formatAge(iso, locale) || DASH}</span>
      <time dateTime={iso} className="text-xs text-muted">
        {t('requestedAt')} <span>{formatDate(iso, locale) || DASH}</span>
      </time>
    </p>
  );
}

/**
 * La carta (§35.3 plano 2): miniatura, nombre, SET prominente, acabado, condición tal cual viene del
 * back, cantidad solo si no es 1, y el folio detrás (dato de cotejo en mano).
 */
export function CardInfo({
  card,
  folio,
  quantity,
  nameId,
  t,
  version,
  versionInternalLine,
  isSealed,
}: {
  card: PreparationItemDTO['card'];
  folio: string;
  quantity: number;
  /** §IDS.5: versión congelada del pedido (insignias de 26 px, «se quedan» — marketing). */
  version?: PreparationItemDTO['version'];
  /** §IDS.5: línea interna de backend, como TEXTO mono (único sitio donde «sello» y mayúsculas son correctos). */
  versionInternalLine?: string | null;
  /** Id del nombre de la carta: lo usa el `role="group"` de los controles de palomeo (§36.5). */
  nameId?: string;
  /** BD-8: pieza sellada ⇒ sin «Número» ni «Colección». Si falta, se lee `card.isSealed`. */
  isSealed?: boolean;
  t: Translator;
}) {
  const identity: CardIdentity = {
    name: card.name,
    number: card.number,
    setName: card.setName,
    setCode: card.setCode,
    setPrintedTotal: card.setPrintedTotal,
    imageSmallUrl: card.imageSmallUrl,
    imageLargeUrl: card.imageLargeUrl,
    sealed: isSealed ?? card.isSealed === true,
  };
  return (
    <>
      {/* §BOVEDA-DETALLE: foto de fila 88 px (80 en escritorio); un toque abre el visor con `imageLargeUrl ?? imageSmallUrl`
          (BD-4). Sin ninguna foto queda el pozo de papel, sin disparador. */}
      <CardPhotoViewer
        card={identity}
        thumbClassName="w-[88px] shrink-0 self-start sm:w-20"
        testId="prep-photo"
        extra={
          <>
            <p className="flex flex-wrap items-center gap-2 self-stretch text-sm">
              <FinishMark finish={card.finish} band={false} />
              <span className="text-text">{card.conditionLabel}</span>
            </p>
            <p className={`self-stretch ${LABEL}`}>
              {t('folio')} <span className="tabular">{folio}</span>
            </p>
          </>
        }
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p id={nameId} className="font-serif text-lg leading-tight text-text" lang="en">
          {card.name}
        </p>
        {/* BD-1/2/3: número (con total) y colección (con código) SIN abrir nada; catálogo ⇒ lang="en" (BD-9). */}
        <CardNumberCollection card={identity} testIdPrefix="prep" />
        {!identity.sealed && !card.setName && !card.number && (
          <p className="text-sm font-semibold text-text">{DASH}</p>
        )}
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <FinishMark finish={card.finish} band={false} />
          {/* ⛔ La condición NO se recompone aquí: viene compuesta del back (`conditionLabel`). */}
          <span className="text-text">{card.conditionLabel}</span>
          {quantity !== 1 && <span className="tabular text-text">×{quantity}</span>}
        </p>
        {/* §IDS-UX.4 «Pedidos por preparar»: insignias por pieza + la línea interna de backend tal cual. */}
        <VersionChips version={version} size="sheet" testId="prep-version-chips" />
        {/* §BALL-12: el patrón de la línea (Poké Ball…) para surtir la pieza correcta. */}
        {version?.pattern && <PatternBadge pattern={version.pattern} />}
        {versionInternalLine && (
          <p className="font-mono text-[11px] tracking-[0.04em] text-text" data-testid="prep-version-line">
            {versionInternalLine}
          </p>
        )}
        <p className={LABEL}>
          {t('folio')} <span className="tabular">{folio}</span>
        </p>
      </div>
    </>
  );
}

/**
 * **La columna de ubicación ACTUAL de una carta, con su zona** (V3 · §35.4: ubicación primero y en
 * columna). Una sola pieza para la tarjeta de bóveda (`prep-location-*`) y la vista «Qué debe haber»
 * (`physical-location-*`): antes eran dos copias idénticas (D6 del techlead).
 *
 * - Asignada y con zona ⇒ rótulo «Ubicación · <zona>» + etiqueta.
 * - Asignada sin zona (dato no conforme) ⇒ rótulo genérico «Ubicación» + etiqueta.
 * - Sin asignar ⇒ «Ubicación» + «Sin ubicación» en acento (la ausencia se dice).
 */
export function ZonedLocationColumn({
  location,
  zone,
  testId,
}: {
  location: LocationView;
  zone: VaultZone | null;
  testId: string;
}) {
  const tp = useTranslations('admin.m4.prep');
  const tv = useTranslations('admin.m4.prep.vault');
  const zoneName = useZoneName();
  return (
    <div data-testid={testId} className="flex shrink-0 flex-col gap-0.5 sm:w-40">
      {location.kind === 'assigned' ? (
        <>
          <span className={LABEL}>{zone ? tv('item.locationLabel', { zone: zoneName(zone) }) : tp('location')}</span>
          <span className="tabular text-sm text-text">{location.label}</span>
        </>
      ) : (
        <>
          <span className={LABEL}>{tp('location')}</span>
          <span className="text-sm text-accent">{tp('unassigned')}</span>
        </>
      )}
    </div>
  );
}

/**
 * §ORDEN-SET: cartas ya ordenadas (`sortPreparationItems`) agrupadas por set, con título por grupo
 * («Sin set» al final). Cada grupo es una lista; el cajón sigue en cada fila.
 */
export function SetGroupedList<T extends SetOrderable>({
  items,
  keyOf,
  render,
  testId,
}: {
  items: T[];
  keyOf: (item: T) => string;
  render: (item: T) => React.ReactNode;
  testId: string;
}) {
  const t = useTranslations('admin.m4.prep');
  return (
    <div className="flex flex-col gap-4" data-testid={testId}>
      {groupBySet(items).map((g, i) => (
        <div key={`${g.key}-${i}`} data-testid={`${testId}-set`} className="flex flex-col gap-3">
          <h4 className={`${TAG} text-text`}>{g.title ?? t('noSet')}</h4>
          <ul className="flex flex-col gap-3">
            {g.items.map((it) => (
              <Fragment key={keyOf(it)}>{render(it)}</Fragment>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
