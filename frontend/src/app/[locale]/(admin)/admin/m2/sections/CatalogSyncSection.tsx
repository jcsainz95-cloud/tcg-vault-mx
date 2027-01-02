'use client';

import { useState, type ReactNode } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import type { AppLocale } from '@/i18n/routing';
import { formatDateTimeMx, formatTimeMx } from '@/lib/format';
import { RefreshCw, Layers } from 'lucide-react';
import type {
  CatalogSyncAllResponse,
  CatalogSyncPromos,
  CatalogSyncStatusResponse,
  RefreshVariantsAllFailure,
  RefreshVariantsStatusResponse,
  RemoteSetDTO,
} from '@/types/contract';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Banner } from '@/components/ui/Banner';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { QueryState, useErrorMessage } from '@/components/ui/QueryState';
import { VerdictNotice } from '@/components/ui/VerdictNotice';
import { EmptyState } from '@/components/ui/EmptyState';
import {
  computeVerdict,
  formatFigure,
  verdictRole,
  verdictTone,
  UNKNOWN_FIGURE,
  type Verdict,
  type VerdictTone,
  type WriteFigure,
} from '@/lib/verdict';
import { SyncProgress } from './shared';
import { UnlinkedPriceFallback } from './UnlinkedPriceFallback';
import { FinishSweepNotice } from './FinishSweepNotice';
import { ImageRepairNotice } from './ImageRepairNotice';
import { AutoLinkSummary } from './AutoLinkSummary';
import { FinishReviewSection } from './FinishReviewSection';
import { LINK_REPAIR_KEY } from './useCatalogSync';
import { LINK_SET_REASONS, groupLabel, readGroupUsed } from '@/lib/api/catalog-link-repair';
import { LinkRepairResultNotice } from './LinkRepairResultNotice';
import type { CatalogSync } from './useCatalogSync';

/**
 * M2 › **Sincronización del catálogo** — `DESIGN_SYSTEM §32` (v4.0, decisión del dueño).
 *
 * Supersede §19.0–§19.4, §19.6, §19.8 y §19.10: **UNA** sección donde había tres grupos, **TRES**
 * acciones donde había ocho, y **ningún** menú de overflow (§32.2 regla 2 — la acción de
 * reparación vivía escondida en un ⋯ y la rutinaria era la que mentía).
 *
 * ⭐ **El corazón: el aviso no puede afirmar más de lo que pasó** (§32.4). El tono sale SIEMPRE de
 * `computeVerdict` sobre las **cifras de escritura**; ⛔ jamás de `mutation.isSuccess` (H10), que
 * es lo que pintaba «191 cartas procesadas · 0 precios» **en verde** sobre un set que no se tocó.
 *
 * Lo que §32 pide y **no** se implementa aquí, por falta de dato en backend (⇒ H4, no invención):
 *  - la columna **`PRECIOS` `N/M`** (§32.15 R5): necesita `pricedVariants`/`variants` en
 *    `remote-sets` (§M2-CS.3). ⛔ No se deriva de `cardCount`: sería otra cifra inventada.
 *  - el **corte de catálogo a la vista antes de apretar** (§32.3): necesita `catalogWindow` en
 *    `remote-sets` (§M2-CS.4). Hoy el corte sólo lo reporta el `202` de la corrida ⇒ el subtítulo
 *    permanente lo pinta **«—»** y la frase dice que no se pudo leer. ⛔ Y **no** hay enlace
 *    «Cambiar la fecha» a M10: §M2-CS.4 derogó ese dial y enlazarlo sería mandar al dueño a un
 *    mando que dejó de existir.
 */

/** `<b>` = cifra de escritura (H3: primera y en negrita) · `<c>` = contexto muted tras «de». */
const RICH = {
  b: (chunks: ReactNode) => <strong className="font-medium tabular text-text">{chunks}</strong>,
  c: (chunks: ReactNode) => <span className="tabular text-muted">{chunks}</span>,
};

/**
 * Un aviso de resultado: **versalita primero**, frase después, color al final (§32.4a).
 *
 * La FORMA ya no vive aquí: es `components/ui/VerdictNotice`, porque §32.4 es transversal y M2 es
 * donde se descubrió, no donde acaba. Lo único que queda en M2 es lo que es de M2: el rótulo del
 * `<details>` técnico, que sale de su propio espacio de nombres.
 */
function ResultNotice({
  label,
  tone,
  role,
  children,
  technical,
  action,
}: {
  label: string;
  tone: VerdictTone;
  role: 'status' | 'alert';
  children: ReactNode;
  technical?: ReactNode;
  action?: ReactNode;
}) {
  const t = useTranslations('admin.m2.catalog');
  return (
    <VerdictNotice
      label={label}
      tone={tone}
      role={role}
      action={action}
      // §32.4c: `jobId` e ids crudos NO van en la frase que lee el dueño; van aquí, plegados.
      technical={technical != null ? { label: t('technicalDetail'), value: technical } : undefined}
    >
      {children}
    </VerdictNotice>
  );
}

/**
 * ⭐ El renglón de **SELECCIÓN** del aviso de «Importar sets nuevos» (§M2-CS.4).
 *
 * Va **después** de la frase del veredicto, en `text-muted` y sin negrita: son cifras de contexto y
 * H3 les prohíbe la primera posición. Su razón de ser es la mitad callada de la decisión: *«no
 * entra, pero se cuenta»* — un set remoto **sin fecha de lanzamiento** queda fuera de la corrida, y
 * hasta hoy la pantalla no tenía cómo decirlo.
 *
 * H4 manda en las tres: lo que no viajó se pinta **«—»**, ⛔ nunca `0` y ⛔ nunca omitido.
 */
function SelectionLine({
  selection,
  text,
}: {
  selection: { date: string | null; outOfRange: WriteFigure; unknownDate: WriteFigure };
  text: (vars: { date: string; outOfRange: string; unknownDate: string }) => string;
}) {
  return (
    <p className="mt-2 text-xs text-muted">
      <span className="tabular">
        {text({
          date: selection.date ?? UNKNOWN_FIGURE,
          outOfRange: formatFigure(selection.outOfRange),
          unknownDate: formatFigure(selection.unknownDate),
        })}
      </span>
    </p>
  );
}

/** Lista de sets fallidos: es una lista de HECHOS, no un resumen — se conserva tal cual (§32.14). */
function FailureList({
  failures,
  sets,
  title,
}: {
  failures: RefreshVariantsAllFailure[];
  sets: RemoteSetDTO[] | undefined;
  title: string;
}) {
  if (failures.length === 0) return null;
  return (
    <div className="mt-2 flex flex-col gap-1">
      <p className="font-medium">{title}</p>
      <ul className="list-disc pl-5">
        {failures.map((f) => {
          const name = sets?.find((s) => s.id === f.setId)?.name ?? f.setId;
          return (
            <li key={f.setId}>
              <span lang="en" className="font-medium">{name}</span>{' '}
              <span className="tabular text-muted">({f.setId})</span> —{' '}
              {/* `code` es `string | null` (§M2-CS.0): sin código se pinta sólo el mensaje. */}
              {f.message || f.code || UNKNOWN_FIGURE}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * §PROMOS-MASTERSET (contrato §5): qué promos entraron/omitidas en la corrida. Es una lista de HECHOS
 * (incluye `skipped_needs_super_admin`): una promo omitida jamás se calla. Sin `promos` (backend previo)
 * no se pinta nada, ni un cero.
 */
/** Tope de intentos del job diario (AUTO_CATALOGO §A(b): `attempts: 6`). */
export const CATALOG_JOB_MAX_ATTEMPTS = 6;

/**
 * §AUTO: «Última actualización automática: hoy 01:12 · reintento 2 de 6». Solo informa (no es tarea del
 * dueño). Campos ausentes (backend previo) ⇒ nada; `lastSuccessAt: null` ⇒ «sin registro» (no «nunca»).
 */
export function AutoStatusLine({ status, now }: { status: CatalogSyncStatusResponse | undefined; now?: Date }) {
  const t = useTranslations('admin.m2.catalog');
  const locale = useLocale() as AppLocale;
  if (!status || status.lastSuccessAt === undefined) return null;
  if (status.lastSuccessAt === null) {
    return <p className="text-xs text-muted" data-testid="auto-status">{t('autoStatus.none')}</p>;
  }
  const at = new Date(status.lastSuccessAt);
  if (Number.isNaN(at.getTime())) return null;
  const day = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(d);
  const today = day(now ?? new Date()) === day(at);
  const time = formatTimeMx(status.lastSuccessAt, locale);
  const when = today ? t('autoStatus.today', { time }) : formatDateTimeMx(status.lastSuccessAt, locale);
  const retry =
    typeof status.attempt === 'number' && status.attempt > 1
      ? t('autoStatus.retry', { attempt: status.attempt, max: CATALOG_JOB_MAX_ATTEMPTS })
      : '';
  const key = status.lastTrigger === 'admin' ? 'autoStatus.manual' : 'autoStatus.auto';
  return (
    <p className="text-xs text-muted" data-testid="auto-status">
      {t(key, { when })}
      {retry}
    </p>
  );
}

/** §MOTOR-CARTAS B11: colecciones que no han entrado, una línea cada una. Vacío o ausente ⇒ nada. */
export function ExpansionsPendingNotice({ items }: { items: CatalogSyncStatusResponse['expansionsPending'] }) {
  const t = useTranslations('admin.m2.catalog.expansionsPending');
  if (!items || items.length === 0) return null;
  return (
    <Banner variant="warning" role="status" title={t('title')}>
      <ul className="list-disc pl-5" data-testid="expansions-pending">
        {items.map((x) => (
          <li key={x.groupId}>
            <span lang="en" className="font-medium">{x.name}</span>
            {' · '}
            {t('row', { days: Math.max(0, x.days) })}
            {' · '}
            {t(t.has(`reason.${x.reason}`) ? `reason.${x.reason}` : 'reason.other')}
          </li>
        ))}
      </ul>
      <p className="mt-1">{t('lead')}</p>
    </Banner>
  );
}

/** Umbral de aciertos de la compuerta Black Star (AUTO_CATALOGO §B); solo para el rótulo «k de 30». */
export const PROMO_GATE_NEEDED = 30;

/** Solo lectura: compuerta Black Star + descubrimiento + ligas (los llena el servidor; nada se calcula aquí). */
export function PromoAutoFacts({ promos }: { promos: CatalogSyncPromos | undefined }) {
  const t = useTranslations('admin.m2.catalog');
  if (!promos || (!promos.gate && !promos.discovery && !promos.links)) return null;
  const { gate, discovery, links } = promos;
  return (
    <div className="flex flex-col gap-1 text-xs" data-testid="promo-auto-facts">
      {gate && (
        <p className="tabular" data-testid="promo-gate">
          {t(gate.open ? 'promosGateOpen' : 'promosGate', {
            k: gate.k, need: PROMO_GATE_NEEDED, n: gate.n, f: gate.f, expansions: gate.expansions,
          })}
        </p>
      )}
      {discovery && <p className="tabular text-muted" data-testid="promo-discovery">{t('promosDiscovery', discovery)}</p>}
      {links && <p className="tabular text-muted" data-testid="promo-links">{t('promosLinks', links)}</p>}
    </div>
  );
}

export function PromosSummary({ promos }: { promos: CatalogSyncPromos | undefined }) {
  const t = useTranslations('admin.m2.catalog');
  if (!promos) return null;
  // Un estado que el front no conoce nunca se pinta como clave cruda.
  const statusText = (key: string) => (t.has(key) ? t(key) : t('promosStatusUnknown'));
  if (promos.sets.length === 0 && promos.tcgcsv.length === 0) {
    return promos.gate || promos.discovery || promos.links ? (
      <div className="mt-2 flex flex-col gap-1" data-testid="promos-summary">
        <p className="font-medium">{t('promosTitle')}</p>
        <PromoAutoFacts promos={promos} />
      </div>
    ) : null;
  }
  const count = (st: string) => promos.sets.filter((x) => x.status === st).length;
  const problems = promos.sets.filter((x) => x.status === 'missing_remote' || x.status === 'error');
  return (
    <div className="mt-2 flex flex-col gap-1" data-testid="promos-summary">
      <p className="font-medium">{t('promosTitle')}</p>
      <p className="text-xs text-muted">{t('promosLead')}</p>
      <PromoAutoFacts promos={promos} />
      {promos.sets.length > 0 && (
        <p className="tabular">
          {t('promosSets', { created: count('created'), updated: count('updated'), unchanged: count('unchanged') })}
        </p>
      )}
      {(problems.length > 0 || promos.tcgcsv.length > 0) && (
        <ul className="list-disc pl-5">
          {problems.map((x) => (
            <li key={x.setId}>
              <span className="tabular">{x.setId}</span> — {statusText(`promosSetStatus.${x.status}`)}
            </li>
          ))}
          {promos.tcgcsv.map((g) => (
            <li key={String(g.groupId)}>
              {t('promosTcgcsvRow', {
                groupId: String(g.groupId),
                status: statusText(`promosTcgcsvStatus.${g.status}`),
                created: g.created,
                updated: g.updated,
              })}
              {g.errorCode ? <span className="tabular text-muted"> ({g.errorCode})</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ────────────────────────── VISTAS PURAS: hechos → veredicto ──────────────────────────
 * Cada acción tiene una función pura que traduce lo medido en {veredicto, frase, variables}.
 * Viven fuera del componente a propósito: **no tienen acceso a `isSuccess`**, así que el tono no
 * puede volver a salir de ahí (H10), y se pueden poner en rojo con una tabla de casos.
 */

type Vars = Record<string, string | number>;
export type ActionView =
  | { state: 'running'; phraseKey: string; vars: Vars; done: number; total: number }
  | { state: 'result'; verdict: Verdict; phraseKey: string; vars: Vars; jobId?: string | null };

/**
 * Una cifra que llega de la red **puede no llegar**, por mucho que el tipo la declare presente: un
 * despliegue anterior a v1.66 no manda las cifras de selección. `undefined` ⇒ `null` = «no viajó»
 * ⇒ se pinta «—» (H4). ⛔ Nunca `?? 0`: ese cero afirma que se contó.
 */
function figureOrUnknown(value: number | undefined): WriteFigure {
  return typeof value === 'number' ? value : null;
}

/**
 * ⭐ **La SELECCIÓN que rigió la corrida** (§M2-CS.4 · §M2-CS.1): el corte, lo que quedó fuera por
 * fecha y **lo que quedó fuera por no tener fecha**. Las tres son cifras de **contexto**: ⛔ no son
 * escrituras, no entran en `computeVerdict` y **no pueden abrir la frase** del aviso (H3).
 *
 * Existe porque la decisión de §M2-CS.4 es *«no entra, pero **se cuenta**; nunca excluido en
 * silencio»* — y esa decisión es **inalcanzable** si la pantalla no puede leer el tercer campo.
 *
 * **Dos fuentes, una sola verdad:** el `202` hace **eco** al arrancar y el `summary` es el registro
 * **canónico** al terminar. Se prefiere el `summary`, pero **sólo si es el del barrido que ESTA
 * corrida lanzó** (mismo `jobId`): atribuirle a una corrida la selección de otra es la misma
 * familia de mentira que §32 corrige.
 */
export function selectionOf(args: {
  launched: CatalogSyncAllResponse | null;
  status: CatalogSyncStatusResponse | undefined;
}): { date: string | null; outOfRange: WriteFigure; unknownDate: WriteFigure } | null {
  const { launched, status } = args;
  if (launched == null) return null;
  const summary = status != null && status.jobId === launched.jobId ? status.summary : null;
  const src = summary ?? launched;
  return {
    // El corte es una FECHA, no una cifra: vacío o ausente ⇒ «—», jamás una fecha inventada.
    date: typeof src.fromReleaseDate === 'string' && src.fromReleaseDate !== '' ? src.fromReleaseDate : null,
    outOfRange: figureOrUnknown(src.setsSkippedOutOfRange),
    unknownDate: figureOrUnknown(src.setsSkippedUnknownDate),
  };
}

/** ¿Terminó el barrido que ESTA acción lanzó? Se compara por `jobId`: el estado vive en memoria. */
type SweepPhase = 'pending' | 'running' | 'finished' | 'lost';
function sweepOf(status: CatalogSyncStatusResponse | undefined, jobId: string): SweepPhase {
  if (status == null) return 'pending';
  if (status.jobId !== jobId) return 'lost'; // DEV-1: el proceso se reinició y perdió el estado
  if (status.running) return 'running';
  return status.finishedAt == null ? 'pending' : 'finished';
}

/**
 * ACCIÓN 1 · «Importar sets nuevos» (§32.5a).
 *
 * ⚠ `setsQueued: 0` **es ambiguo**: significa «no había nada que encolar» **y** «se rechazó la
 * corrida porque ya había un barrido en curso». Sólo con `remaining: 0` se puede DEMOSTRAR que no
 * faltaba nada ⇒ `SIN CAMBIOS`. Con sets pendientes sin encolar no se sabe qué pasó ⇒
 * `NO SE SABE`. ⛔ Nunca «el catálogo está al día» sobre una corrida rechazada.
 */
export function importNewView(args: {
  launched: CatalogSyncAllResponse | null;
  failed: boolean;
  status: CatalogSyncStatusResponse | undefined;
}): ActionView | null {
  const { launched, failed, status } = args;
  if (failed) {
    return { state: 'result', verdict: computeVerdict({ nothingRan: true, writes: [], failedOrPending: true, hadWork: true }), phraseKey: 'result.importNew.failed', vars: {} };
  }
  if (launched == null) return null;

  if (launched.setsQueued === 0) {
    if (launched.remaining === 0) {
      const date = launched.fromReleaseDate;
      // Cero DEMOSTRABLE: no faltaba ningún set desde el corte. `SIN CAMBIOS`, y NO es verde.
      return {
        state: 'result',
        verdict: computeVerdict({ nothingRan: false, writes: [0], failedOrPending: false, hadWork: false }),
        phraseKey: date ? 'result.importNew.noChanges' : 'result.importNew.noChangesUnknownDate',
        vars: date ? { date } : {},
      };
    }
    return {
      state: 'result',
      verdict: computeVerdict({ nothingRan: false, writes: [null], failedOrPending: true, hadWork: true }),
      phraseKey: 'result.importNew.ambiguous',
      vars: { remaining: launched.remaining },
    };
  }

  const phase = sweepOf(status, launched.jobId);
  if (phase === 'running' && status != null) {
    return {
      state: 'running',
      phraseKey: 'result.importNew.running',
      vars: { done: Math.min(status.done, status.total), total: status.total },
      done: status.done,
      total: status.total,
    };
  }
  if (phase === 'pending' || phase === 'running') {
    return {
      state: 'running',
      phraseKey: 'result.importNew.running',
      vars: { done: status?.done ?? 0, total: status?.total ?? launched.setsQueued },
      done: status?.done ?? 0,
      total: status?.total ?? launched.setsQueued,
    };
  }
  if (phase === 'lost') {
    return {
      state: 'result',
      verdict: computeVerdict({ nothingRan: false, writes: [null], failedOrPending: true, hadWork: true }),
      phraseKey: 'result.importNew.lostState',
      vars: {},
    };
  }

  const summary = status?.summary ?? null;
  const total = status?.total ?? 0;
  const done = status?.done ?? 0;
  if (summary == null) {
    // El barrido terminó y el sistema no reporta qué escribió. Honesto y pobre, pero honesto.
    return {
      state: 'result',
      verdict: computeVerdict({ nothingRan: false, writes: [null], failedOrPending: false, hadWork: true }),
      phraseKey: 'result.importNew.unknownSummary',
      vars: {},
    };
  }
  const verdict = computeVerdict({
    nothingRan: false,
    // ⭐ Cifras de ESCRITURA del barrido de catálogo. ⛔ `setsTotal` no entra: es contexto.
    // ⛔ Y no hay cifra de precios, y es deliberado: este barrido no escribe precios (§M2-CS.1).
    writes: [summary.setsWritten, summary.cardsUpserted],
    // `total > done` = barrido cortado a media: sets encolados que NO se llegaron a intentar
    // (`I-CS2`). No es un cero: es trabajo sin hacer, y por eso degrada a PARCIAL.
    failedOrPending: summary.setsFailed > 0 || total > done,
    hadWork: summary.setsTotal > 0,
  });
  const vars: Vars = {
    written: summary.setsWritten,
    cards: summary.cardsUpserted,
    total: summary.setsTotal,
    failed: summary.setsFailed,
  };
  const phraseKey =
    verdict === 'notDone'
      ? 'result.importNew.notDone'
      : verdict === 'partial'
        ? 'result.importNew.partial'
        : verdict === 'noChanges'
          ? 'result.importNew.noChangesUnknownDate'
          : 'result.importNew.done';
  return { state: 'result', verdict, phraseKey, vars, jobId: status?.jobId ?? null };
}

/**
 * ACCIÓN 2 · «Sincronizar todo (forzar)» — dos fases, **un** veredicto (§32.5b).
 *
 * H7 (manda la fase peor) se aplica así: las **cifras que deciden** son las de la fase 2
 * —variantes y precios—, porque es lo que la acción promete y lo que el dueño vino a preguntar;
 * la fase 1 entra por su **fallo** (⇒ `PARCIAL`, regla dura 4) y por sus cartas en la frase.
 * ⛔ Si la fase 2 escribió 0 y 0, ninguna cantidad de cartas de la fase 1 lo vuelve verde.
 */
export function forceAllView(args: {
  launchFailed: boolean;
  phase: 'catalog' | 'variants' | null;
  catalogStatus: CatalogSyncStatusResponse | undefined;
  variantsStatus: RefreshVariantsStatusResponse | undefined;
  secondHalfMissing: boolean;
  stateLost: boolean;
  started: boolean;
}): ActionView | null {
  const { launchFailed, phase, catalogStatus, variantsStatus, secondHalfMissing, stateLost, started } = args;
  if (launchFailed) {
    return { state: 'result', verdict: 'failed', phraseKey: 'result.forceAll.failed', vars: {} };
  }
  if (phase === 'catalog' && catalogStatus != null && catalogStatus.running) {
    return {
      state: 'running',
      phraseKey: 'forceAll.phase1',
      vars: { done: Math.min(catalogStatus.done, catalogStatus.total), total: catalogStatus.total },
      done: catalogStatus.done,
      total: catalogStatus.total,
    };
  }
  if (phase === 'variants' && variantsStatus != null && variantsStatus.running) {
    return {
      state: 'running',
      phraseKey: 'forceAll.phase2',
      vars: { done: Math.min(variantsStatus.done, variantsStatus.total), total: variantsStatus.total },
      done: variantsStatus.done,
      total: variantsStatus.total,
    };
  }
  if (stateLost) {
    return {
      state: 'result',
      verdict: computeVerdict({ nothingRan: false, writes: [null], failedOrPending: true, hadWork: true }),
      phraseKey: 'result.forceAll.unknown',
      vars: {},
    };
  }
  if (secondHalfMissing) {
    // Versalita propia (§32.5b): el trabajo quedó a medias y hay palanca para terminarlo.
    return { state: 'result', verdict: 'partial', phraseKey: 'result.forceAll.secondHalf', vars: {} };
  }
  if (!started) return null;
  if (phase != null) return null; // encadenando entre fases: sin veredicto todavía

  const summary = variantsStatus?.summary ?? null;
  const catalogSummary = catalogStatus?.summary ?? null;
  const catalogPhaseFailed =
    catalogSummary != null && catalogSummary.setsFailed > 0 && catalogSummary.setsWritten === 0;
  if (summary == null) {
    return {
      state: 'result',
      verdict: computeVerdict({ nothingRan: false, writes: [null], failedOrPending: false, hadWork: true }),
      phraseKey: 'result.forceAll.unknown',
      vars: {},
    };
  }
  const measured = computeVerdict({
    nothingRan: false,
    // ⭐ La cifra que DECIDE es la de la fase 2 —variantes—. Los precios no cuentan: §MOTOR-CARTAS B9,
    // ninguna acción de catálogo los escribe (`pricesUpserted` llega siempre 0). La fase 1 entra por su FALLO (⇒ PARCIAL, regla dura 4) y por sus cartas en
    // la frase. ⛔ Si la fase 2 escribió 0, ninguna cantidad de cartas de la fase 1 lo
    // vuelve verde (§32.5b, fila «fase 2 escribió 0 y 0» ⇒ NO SE HIZO).
    writes: [summary.cardProductsUpserted],
    failedOrPending:
      summary.setsFailed > 0 ||
      summary.pending > 0 ||
      catalogPhaseFailed ||
      (catalogSummary?.setsFailed ?? 0) > 0,
    hadWork: summary.setsTotal > 0,
  });
  // H1: `HECHO` exige que NINGUNA cifra de escritura sea desconocida. Si la fase 1 no dejó
  // resumen, sus cartas se pintan «—» y el verde se degrada: no se afirma lo que no se contó.
  const verdict: Verdict = measured === 'done' && catalogSummary == null ? 'partial' : measured;
  const vars: Vars = {
    variants: summary.cardProductsUpserted,
    cards: catalogSummary?.cardsUpserted ?? UNKNOWN_FIGURE,
    sets: summary.setsTotal,
    failed: summary.setsFailed,
    pending: summary.pending,
  };
  const phraseKey =
    verdict === 'notDone'
      ? 'result.forceAll.notDone'
      : verdict === 'partial'
        ? catalogPhaseFailed
          ? 'result.forceAll.catalogPhaseFailed'
          : 'result.forceAll.partial'
        : verdict === 'noChanges'
          ? 'result.forceAll.notDone'
          : 'result.forceAll.done';
  return { state: 'result', verdict, phraseKey, vars, jobId: variantsStatus?.jobId ?? null };
}

/* ─────────────────────────────────── LA SECCIÓN ─────────────────────────────────── */

export function CatalogSyncSection({ catalog }: { catalog: CatalogSync }) {
  const t = useTranslations('admin.m2.catalog');
  const tv = useTranslations('common.verdict');
  const tc = useTranslations('common');
  const tu = useTranslations('admin.m2.catalog.unlinkedPrice');
  const tuf = tu as unknown as (k: string, v?: Record<string, unknown>) => string;
  const format = useFormatter();
  const getError = useErrorMessage('operator');

  const {
    remoteSets,
    remoteSetsDegraded,
    syncStatus,
    refreshVariantsStatus,
    phase2Status,
    batchBusy,
    catalogBusy,
    importNewMutation,
    forceAllMutation,
    refreshVariantsAllMutation,
    forceAllPhase,
    secondHalfMissing,
    forceAllStateLost,
    finishSecondHalf,
    repairSetMutation,
    repairPhase,
    repairFailedPhase,
    repairImported,
  } = catalog;

  const [forceConfirmOpen, setForceConfirmOpen] = useState(false);

  /**
   * §32.4c — «el aviso no se autodestruye»: el veredicto permanece hasta que el dueño **lanza
   * otra acción** o recarga. Aquí se hace explícito ese «hasta»: al lanzar una acción se limpian
   * los avisos de las otras dos, para que nunca convivan dos veredictos de dos corridas distintas
   * (que es como se lee un verde viejo como si fuera de la corrida nueva).
   */
  const startAction = (run: () => void, keep: 'import' | 'force' | 'repair') => {
    if (keep !== 'import') importNewMutation.reset();
    if (keep !== 'force') {
      forceAllMutation.reset();
      refreshVariantsAllMutation.reset();
    }
    if (keep !== 'repair') repairSetMutation.reset();
    run();
  };

  /** §32.7.5 — una operación de catálogo a la vez; las demás `disabled` con el motivo anunciado. */
  // M-3: también ocupado si el botón de la lista de «sin ligar» (misma clave de mutación) está corriendo.
  const otherRepairRunning = useIsMutating({ mutationKey: LINK_REPAIR_KEY }) > 0;
  const busy = catalogBusy || repairSetMutation.isPending || otherRepairRunning;
  const busyProps = (mine: boolean) =>
    ({
      disabled: busy && !mine,
      'aria-describedby': busy && !mine ? 'm2-reason-busy' : undefined,
      title: busy && !mine ? t('busyReason') : undefined,
    }) as const;

  const importView = importNewView({
    launched: importNewMutation.data ?? null,
    failed: importNewMutation.isError,
    status: syncStatus.data,
  });
  const forceView = forceAllView({
    launchFailed: forceAllMutation.isError || refreshVariantsAllMutation.isError,
    phase: forceAllPhase,
    catalogStatus: syncStatus.data,
    // ⛔ Sólo el status del barrido que ESTA corrida lanzó: un `summary` ajeno no se atribuye.
    variantsStatus: phase2Status,
    secondHalfMissing,
    stateLost: forceAllStateLost,
    started: forceAllMutation.isSuccess || refreshVariantsAllMutation.isSuccess,
  });
  /** La selección que rigió ESTA corrida de «Importar sets nuevos» (§M2-CS.4). Contexto, no trabajo. */
  const importSelection = selectionOf({
    launched: importNewMutation.data ?? null,
    status: syncStatus.data,
  });

  const renderNotice = (view: ActionView, extra?: ReactNode, action?: ReactNode) => {
    if (view.state === 'running') {
      // H6 — «encolado» NO es «hecho»: un trabajo en curso se reporta como ESTADO, con la barra.
      const phrase = t(view.phraseKey, view.vars);
      const compact = t('figure.progress', {
        done: Math.min(view.done, view.total),
        total: view.total,
      });
      return (
        <>
          <ResultNotice label={tv('inProgress')} tone="info" role="status">
            {phrase}
            {/* El contexto de la corrida (p. ej. su SELECCIÓN) vale igual mientras corre: es lo
                que ya se sabe del `202`, y esperar al final para decirlo no lo haría más cierto. */}
            {extra}
          </ResultNotice>
          {/* La frase de fase vive en el aviso (aria-live) y en el NOMBRE de la barra; el rótulo
              visible de la barra es la cifra corta, para no decir dos veces lo mismo (§32.10). */}
          <SyncProgress
            running
            done={view.done}
            total={view.total}
            labels={{ running: compact, runningHint: t('forceAll.phaseHint'), done: compact, srLabel: phrase }}
          />
        </>
      );
    }
    const label =
      view.phraseKey === 'result.forceAll.secondHalf'
        ? t('forceAll.secondHalfMissing')
        : tv(view.verdict);
    const body =
      view.phraseKey === 'result.forceAll.secondHalf'
        ? t('forceAll.secondHalfBody')
        : t.rich(view.phraseKey, { ...RICH, ...view.vars });
    return (
      <ResultNotice
        label={label}
        tone={verdictTone(view.verdict)}
        role={verdictRole(view.verdict)}
        technical={view.jobId ? view.jobId : undefined}
        action={action}
      >
        {body}
        {extra}
      </ResultNotice>
    );
  };

  const setColumns: Column<RemoteSetDTO>[] = [
    {
      key: 'name',
      header: t('set'),
      // F1 (§AUTO-ENLACE): el resultado de la acción vive JUNTO a la fila pulsada, no al final de la tabla.
      render: (s) => (
        <div className="flex min-w-0 flex-col gap-2">
          <span lang="en">{s.name}</span>
          {(() => {
            // Lectura tolerante (§AUTO-ENLACE 4b): sin campos ⇒ nada; motivo desconocido ⇒ no se pinta.
            const group = readGroupUsed(s.groupUsed);
            const reason = (LINK_SET_REASONS as readonly string[]).includes(s.reason ?? '') ? s.reason : null;
            const again = s.availableAgainAt ?? s.nextAttemptAt ?? null;
            if (!group && !reason && !again) return null;
            return (
              <p className="text-xs font-normal text-muted" data-testid={`set-group-${s.id}`}>
                {group ? tu('groupLine', { name: groupLabel(group, tuf), via: tuf(`via.${group.via}`) }) : tu('groupNone')}
                {reason && ` · ${tuf(`setReason.${reason}`)}`}
                {again &&
                  ` · ${tu('nextAttempt', { when: format.dateTime(new Date(again), { timeStyle: 'short' }) })}`}
              </p>
            );
          })()}
          {repairSetMutation.variables?.id === s.id && (
            <div data-testid={`set-result-${s.id}`} className="font-normal">
              {repairPhase != null && (
                <p role="status" className="text-sm text-muted">
                  {t(repairPhase === 'catalog' ? 'repairSet.phase1' : 'repairSet.phase2', { name: s.name })}
                </p>
              )}
              {repairPhase == null && (repairSetMutation.isSuccess || repairSetMutation.isError) && (
                <LinkRepairResultNotice
                  name={s.name}
                  result={repairSetMutation.data?.link}
                  imported={repairSetMutation.data?.imported ?? repairImported}
                  failedPhase={repairSetMutation.isError ? repairFailedPhase : null}
                  linkSkipped={repairSetMutation.isSuccess && repairSetMutation.data?.link == null}
                  error={repairSetMutation.isError ? repairSetMutation.error : undefined}
                />
              )}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'release',
      header: t('releaseDate'),
      render: (s) => <span className="tabular">{s.releaseDate ?? UNKNOWN_FIGURE}</span>,
    },
    {
      key: 'imported',
      header: t('imported'),
      render: (s) =>
        s.imported ? (
          <Badge tone="success" shape="soft">{t('yes')}</Badge>
        ) : (
          <Badge tone="neutral" shape="outline">{t('no')}</Badge>
        ),
    },
    {
      key: 'cardCount',
      header: t('cardCount'),
      align: 'right',
      render: (s) => (
        <span className="tabular">
          {s.cardCount}
          {s.printedTotal ? <span className="text-muted"> / {s.printedTotal}</span> : null}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      // §32.2: **UN** botón por fila, no tres, y ninguno en un menú ⋯. Es la herramienta de
      // REPARACIÓN, así que NO lleva confirmación (§32.7: la fricción aquí era el defecto), y
      // hace SIEMPRE las dos fases (regla dura 3). Se habilita también en sets NO importados:
      // esa fila es justo lo que reemplazó al `backfill` a ciegas (§32.1).
      render: (s) => {
        const mine = repairSetMutation.isPending && repairSetMutation.variables?.id === s.id;
        return (
          <Button
            size="sm"
            variant="secondary"
            loading={mine}
            aria-label={t('repairSet.aria', { name: s.name })}
            {...busyProps(mine)}
            onClick={() => startAction(() => repairSetMutation.mutate(s), 'repair')}
          >
            <RefreshCw size={14} aria-hidden /> {t('repairSet.label')}
          </Button>
        );
      },
    },
  ];

  return (
    <section
      role="group"
      aria-labelledby="m2-catalog-sync"
      className="flex flex-col gap-3 border-t border-border pt-8"
    >
      {/* Motivo de deshabilitado (§32.10): `title` **y** `aria-describedby`, nunca sólo el color. */}
      <span id="m2-reason-busy" className="sr-only">{t('busyReason')}</span>

      <div className="flex flex-col gap-1">
        <p className="font-mono text-xs uppercase tracking-[0.18em] text-muted">{t('section.eyebrow')}</p>
        <h2 id="m2-catalog-sync" className="text-h2 font-semibold">{t('section.title')}</h2>
        <p className="text-sm text-muted">{t('section.subtitle')}</p>
      </div>

      {/* Los DOS botones globales son `secondary` (§32.2): el `primary` del panel es «Actualizar
          precios ahora» y sigue siendo único. Dos primarios compitiendo es lo que produce el
          «botón obvio» que se apretó a ciegas. En móvil apilan a ancho completo (§32.9). */}
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start">
        <div className="flex flex-col gap-1 sm:max-w-xs">
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            loading={importNewMutation.isPending}
            {...busyProps(importNewMutation.isPending)}
            onClick={() => startAction(() => importNewMutation.mutate(), 'import')}
          >
            <Layers size={18} aria-hidden /> {t('importNew.label')}
          </Button>
          {/* Subtítulo PERMANENTE (§32.2/§32.6): no un `title`, no un tooltip, no un popover.
              Es lo que reemplaza a los `*Hint` muertos. ⚠ La fecha del corte todavía no se puede
              leer antes de lanzar (§M2-CS.4 la pone en `remote-sets.catalogWindow`, aún no
              implementado) ⇒ H4: se dice que no se pudo leer, no se inventa una fecha. */}
          <p className="text-xs text-muted">{t('importNew.cutoffUnknown')}</p>
        </div>
        <div className="flex flex-col gap-1 sm:max-w-xs">
          <Button
            variant="secondary"
            className="w-full sm:w-auto"
            loading={forceAllMutation.isPending || forceAllPhase != null}
            {...busyProps(forceAllMutation.isPending || forceAllPhase != null)}
            onClick={() => setForceConfirmOpen(true)}
          >
            <RefreshCw size={18} aria-hidden /> {t('forceAll.label')}
          </Button>
          <p className="text-xs text-muted">{t('forceAll.subtitle')}</p>
        </div>
      </div>

      {/* ── Avisos de las dos acciones globales (§32.4c: el veredicto PERMANECE, no es un toast) ── */}
      {importView != null &&
        renderNotice(
          importView,
          <>
            {/* La selección acompaña al aviso en TODOS sus estados (también «en curso»): el `202`
                ya la trae y callarla hasta el final sería volver a excluir en silencio. */}
            {importSelection != null && (
              <SelectionLine
                selection={importSelection}
                text={(vars) => t('importNew.selection', vars)}
              />
            )}
            {importView.state === 'result' && syncStatus.data?.summary?.failures?.length ? (
              <FailureList
                failures={syncStatus.data.summary.failures}
                sets={remoteSets.data}
                title={t('refreshVariantsAllFailuresTitle', {
                  count: syncStatus.data.summary.setsFailed,
                })}
              />
            ) : null}
            {importView.state === 'result' && <PromosSummary promos={syncStatus.data?.summary?.promos} />}
          </>,
        )}
      {importNewMutation.isError && (
        <Banner variant="danger" role="alert" title={tc('errorTitle')}>
          {getError(importNewMutation.error)}
        </Banner>
      )}

      {forceView != null &&
        renderNotice(
          forceView,
          forceView.state === 'result' && phase2Status?.summary ? (
            <>
              <PromosSummary promos={syncStatus.data?.summary?.promos} />
              {phase2Status.summary.pending > 0 && (
                <p className="mt-1">
                  {t('refreshVariantsAllPending', { pending: phase2Status.summary.pending })}
                </p>
              )}
              <FailureList
                failures={phase2Status.summary.failures}
                sets={remoteSets.data}
                title={t('refreshVariantsAllFailuresTitle', {
                  count: phase2Status.summary.setsFailed,
                })}
              />
            </>
          ) : undefined,
          forceView.state === 'result' && forceView.phraseKey === 'result.forceAll.secondHalf' ? (
            <Button size="sm" variant="secondary" loading={batchBusy} onClick={finishSecondHalf}>
              {t('forceAll.secondHalfCta')}
            </Button>
          ) : undefined,
        )}
      {refreshVariantsAllMutation.isError && (
        <Banner variant="danger" role="alert" title={tc('errorTitle')}>
          {t('refreshVariantsAllError')} {getError(refreshVariantsAllMutation.error)}
        </Banner>
      )}

      {/* ── La tabla, y su acción de reparación por fila ── */}
      <AutoLinkSummary fallback={syncStatus.data?.autoLink} />
      <AutoStatusLine status={syncStatus.data} />
      <ExpansionsPendingNotice items={syncStatus.data?.expansionsPending} />
      <UnlinkedPriceFallback report={syncStatus.data?.unlinkedPrice} />
      <FinishSweepNotice report={syncStatus.data?.finishSweep} />
      <ImageRepairNotice report={syncStatus.data?.imageRepair} />
      <FinishReviewSection />
      <p className="text-sm text-muted">{t('section.repairLead')}</p>
      {/* pokemontcg.io caído ⇒ el servidor responde SOLO los sets locales con `degraded:true`. Una lista
          incompleta presentada como completa miente: se avisa, y «Reintentar» es solo un atajo (se
          vuelve a pedir sola al refrescar la pantalla). */}
      {remoteSetsDegraded.data === true && (
        <Banner
          variant="warning"
          role="status"
          title={t('degradedTitle')}
          action={
            <Button size="sm" variant="secondary" onClick={() => remoteSets.refetch()}>
              {t('degradedRetry')}
            </Button>
          }
        >
          {t('degradedBody')}
        </Banner>
      )}
      <QueryState
        isLoading={remoteSets.isLoading}
        isError={remoteSets.isError}
        error={remoteSets.error}
        onRetry={() => remoteSets.refetch()}
      >
        {/* §32.8: la tabla vacía POR ERROR jamás se presenta como «no hay sets» — de eso se
            encarga `QueryState`, que pinta el error con «Reintentar» y no llega hasta aquí. */}
        {remoteSets.data &&
          (remoteSets.data.length > 0 ? (
            <div className="rounded-lg border border-border bg-surface p-2">
              <DataTable columns={setColumns} rows={remoteSets.data} rowKey={(s) => s.id} />
            </div>
          ) : (
            <EmptyState
              title={t('setsEmpty')}
              body={t('setsEmptyCutoff', { date: UNKNOWN_FIGURE })}
              action={
                <Button
                  variant="secondary"
                  {...busyProps(false)}
                  onClick={() => startAction(() => importNewMutation.mutate(), 'import')}
                >
                  {t('importNew.label')}
                </Button>
              }
            />
          ))}
      </QueryState>

      {/* Confirmación de la acción 2 (§32.7): el diálogo es donde vive la explicación de las dos
          fases — parte de lo que decían las `*Hint` muertas, ahora en una superficie que se ve. */}
      <Modal
        open={forceConfirmOpen}
        onClose={() => setForceConfirmOpen(false)}
        title={t('syncAllForceConfirmTitle')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForceConfirmOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button
              loading={forceAllMutation.isPending}
              onClick={() => {
                setForceConfirmOpen(false);
                startAction(() => forceAllMutation.mutate(), 'force');
              }}
            >
              {t('syncAllForceConfirmCta')}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted">{t('syncAllForceConfirmBody')}</p>
      </Modal>
    </section>
  );
}
