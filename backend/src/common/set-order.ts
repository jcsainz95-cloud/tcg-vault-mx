import { deriveNumberParts } from './card-order';

/**
 * §ORDEN-SET (docs/API_CONTRACT_ORDEN_SET.md §3) — comparador ÚNICO de cartas por set y por número.
 * Lo usan «Pedidos por preparar» (ramas `ship` y `vault`) y «Qué debe haber» de la bóveda admin.
 *
 * Clave: (1) set por `setReleaseDate` desc (fechados primero; empate ⇒ `setKey` asc; con set pero sin
 * fecha ⇒ después, por `setKey`; sin set ⇒ al final); (2) número natural: «tiene número» = cadena `number` no vacía tras trim
 * (`numberPrefix` asc, `numberSort` asc, cadena `number`; sin número ⇒ al final del set); (3) `name` → `language` →
 * `finish` (cadena; null = '') → `folio` → `inventoryItemId`. Orden TOTAL.
 * ⛔ `localeCompare` / `Intl`: solo unidades de código UTF-16 y enteros (§M4P-ORDER).
 */
export interface SetOrderable {
  inventoryItemId: string;
  folio: string;
  card: {
    name: string;
    finish: string;
    setKey?: string | null;
    /** `Card.number` tal como se imprime; «tiene número» = no vacío tras `trim` (§3.2). */
    number?: string | null;
    setReleaseDate?: string | null;
    numberSort?: number | null;
    numberPrefix?: string | null;
    language?: string | null;
  };
}

function cu(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Rango del grupo de set: 0 fechado, 1 con set sin fecha, 2 sin set. */
function setRank(c: SetOrderable['card']): number {
  if (!c.setKey) return 2;
  return c.setReleaseDate ? 0 : 1;
}

/** null ⇒ sin número. Usa las columnas ya derivadas del servidor; solo deriva si faltan (caso raro). */
function numberKeys(c: SetOrderable['card']): { prefix: string; sort: number } | null {
  if (typeof c.number !== 'string' || c.number.trim() === '') return null;
  if (c.numberPrefix != null && c.numberSort != null) return { prefix: c.numberPrefix, sort: c.numberSort };
  const d = deriveNumberParts(c.number);
  return { prefix: d.prefix, sort: d.numberSort };
}

export function compareBySetThenNumber(a: SetOrderable, b: SetOrderable): number {
  const A = a.card;
  const B = b.card;
  const ra = setRank(A);
  const rb = setRank(B);
  if (ra !== rb) return ra - rb;
  if (ra === 0) {
    const d = cu(B.setReleaseDate as string, A.setReleaseDate as string); // desc
    if (d !== 0) return d;
  }
  if (ra !== 2) {
    const k = cu(A.setKey as string, B.setKey as string);
    if (k !== 0) return k;
  }
  const na = numberKeys(A);
  const nb = numberKeys(B);
  if ((na === null) !== (nb === null)) return na ? -1 : 1;
  if (na && nb) {
    const p = cu(na.prefix, nb.prefix) || na.sort - nb.sort || cu(A.number as string, B.number as string);
    if (p !== 0) return p;
  }
  return (
    cu(A.name, B.name) ||
    cu(A.language ?? '', B.language ?? '') ||
    cu(A.finish ?? '', B.finish ?? '') ||
    cu(a.folio, b.folio) ||
    cu(a.inventoryItemId, b.inventoryItemId)
  );
}
