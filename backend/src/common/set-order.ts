import { FINISH_ORDER } from './card-order';

/**
 * §ORDEN-SET (docs/API_CONTRACT_ORDEN_SET.md §3) — comparador ÚNICO de cartas por set y por número.
 * Lo usan «Pedidos por preparar» (ramas `ship` y `vault`) y «Qué debe haber» de la bóveda admin.
 *
 * Clave: (1) set por `setReleaseDate` desc (fechados primero; empate ⇒ `setKey` asc; con set pero sin
 * fecha ⇒ después, por `setKey`; sin set ⇒ al final); (2) número natural con las columnas ya derivadas
 * (`numberPrefix` asc, `numberSort` asc; sin número ⇒ al final del set); (3) `name` → `language` →
 * acabado (`FINISH_ORDER`) → `folio` → `inventoryItemId`. Orden TOTAL.
 * ⛔ `localeCompare` / `Intl`: solo unidades de código UTF-16 y enteros (§M4P-ORDER).
 */
export interface SetOrderable {
  inventoryItemId: string;
  folio: string;
  card: {
    name: string;
    finish: string;
    setKey?: string | null;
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
  const hasA = A.numberSort != null && A.numberPrefix != null;
  const hasB = B.numberSort != null && B.numberPrefix != null;
  if (hasA !== hasB) return hasA ? -1 : 1;
  if (hasA && hasB) {
    const p = cu(A.numberPrefix as string, B.numberPrefix as string);
    if (p !== 0) return p;
    const n = (A.numberSort as number) - (B.numberSort as number);
    if (n !== 0) return n;
  }
  const fa = FINISH_ORDER.indexOf(A.finish as never);
  const fb = FINISH_ORDER.indexOf(B.finish as never);
  return (
    cu(A.name, B.name) ||
    cu(A.language ?? '', B.language ?? '') ||
    fa - fb ||
    cu(a.folio, b.folio) ||
    cu(a.inventoryItemId, b.inventoryItemId)
  );
}
