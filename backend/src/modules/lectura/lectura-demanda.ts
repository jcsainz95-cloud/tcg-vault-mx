/**
 * lectura-demanda.ts — 🔒 §LECTURA-2 lote C (API_CONTRACT_LECTURA_2C): la parte PURA de `demanda`. Recibe el reporte «Demanda sin
 * stock» del panel con TODAS sus filas ya ordenadas y solo quita, corta y proyecta. ⛔ Ninguna fórmula propia.
 * ⛔ Datos personales (§3): las filas `term` son texto de clientes y NUNCA salen (solo se cuentan); la proyección es por LISTA
 * BLANCA (ni `term`, ni `key`, ni `covered`, ni imagen).
 */
import { parseEnumFilter } from '../../common/enum-filter';
import { DEMAND_DIRS, type DemandSort } from '../demand/demand.constants';
import type { DemandGapsResponse, DemandRowDTO } from '../demand/demand-gaps.service';

export const DEMANDA_ORDENES = ['puntaje', 'deseos', 'busquedas', 'mercado'] as const;
export type DemandaOrden = (typeof DEMANDA_ORDENES)[number];
export const DEMANDA_DIRECCIONES = DEMAND_DIRS;
export type DemandaDireccion = (typeof DEMANDA_DIRECCIONES)[number];

const SORT_OF: Record<DemandaOrden, DemandSort> = { puntaje: 'score', deseos: 'wishlist', busquedas: 'search', mercado: 'market' };

export interface DemandaRawQuery {
  orden?: string;
  direccion?: string;
  limit?: string;
}

/** Clase ORDEN (§0-Q): vacío ≡ ausente; otro token ⇒ 400 con el nombre del CONECTOR. `limit` lo valida el `parseQuery` del panel. */
export function parseDemandaOrder(q: DemandaRawQuery): { orden: DemandaOrden; direccion: DemandaDireccion; sort: DemandSort } {
  const orden = parseEnumFilter('orden', q.orden, DEMANDA_ORDENES) ?? 'puntaje';
  const direccion = parseEnumFilter('direccion', q.direccion, DEMANDA_DIRECCIONES) ?? 'desc';
  return { orden, direccion, sort: SORT_OF[orden] };
}

type CatalogRow = DemandRowDTO & { kind: 'card' | 'pokemon' };

/** §5: primero se quitan los términos y DESPUÉS se corta por `limit`. */
export function selectDemandaRows(rows: readonly DemandRowDTO[], limit: number) {
  const catalog = rows.filter((r): r is CatalogRow => r.kind === 'card' || r.kind === 'pokemon');
  return { page: catalog.slice(0, limit), totalFilas: catalog.length, terms: rows.filter((r) => r.kind === 'term').length };
}

/** ⛔ Lista blanca: exactamente estas claves (`lectura-keys.json`). */
function rowOf(r: CatalogRow, sources: DemandGapsResponse['sources'], numbers: ReadonlyMap<string, string>) {
  const wishlist = r.signals.find((s) => s.kind === 'wishlist');
  const search = r.signals.find((s) => s.kind === 'search');
  const isCard = r.kind === 'card';
  const deseos = wishlist?.count ?? 0;
  const priced = isCard && deseos > 0;
  // Con la fuente en `ok`, `0` es medido; si no, lo que sería `0` es desconocido.
  const measured = (n: number, ok: boolean) => (n === 0 && !ok ? null : n);
  return {
    tipo: isCard ? ('carta' as const) : ('pokemon' as const),
    cardId: r.cardId,
    nombre: r.cardName,
    set: r.setName,
    numero: r.cardId == null ? null : (numbers.get(r.cardId) ?? null),
    acabado: r.finish,
    deseos: measured(deseos, sources.wishlist === 'ok'),
    personas: measured(search?.count ?? 0, sources.search === 'ok'),
    diasConDosOMas: measured(search?.days ?? 0, sources.search === 'ok'),
    puntaje: r.score,
    senalBaja: r.lowSignal,
    preciosCalculados: priced,
    mercadoCents: priced ? r.marketCents : null,
    compraHoyCents: priced ? r.buylistTodayCents : null,
    cartasEnCatalogo: isCard ? null : (r.catalogCount ?? null),
  };
}

export function demandaOut(
  report: DemandGapsResponse,
  q: { orden: DemandaOrden; direccion: DemandaDireccion },
  selected: ReturnType<typeof selectDemandaRows>,
  numbers: ReadonlyMap<string, string>,
) {
  const { sources } = report;
  return {
    calculadoEn: report.generatedAt,
    ventanaDias: report.windowDays,
    orden: q.orden,
    direccion: q.direccion,
    totalFilas: selected.totalFilas,
    terminosSinCarta: sources.search === 'ok' ? selected.terms : null,
    fuentes: {
      deseos: sources.wishlist,
      busquedas: sources.search === 'off' ? ('apagadas' as const) : sources.search,
      ultimoCruce: sources.matchedAt,
    },
    filas: selected.page.map((r) => rowOf(r, sources, numbers)),
  };
}
