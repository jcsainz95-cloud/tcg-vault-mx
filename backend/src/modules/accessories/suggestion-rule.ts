/**
 * suggestion-rule.ts — «¿Te falta algo?» (API_CONTRACT §SURTIDO; PROJECT §6 punto 28; criterios SUR-1/SUR-2). PURA.
 *
 * Candidatos = `active ∧ disponible > 0 ∧ category ≠ energy ∧ id ∉ exclude` (la consulta filtra `active` y `exclude`;
 * aquí se vuelve a exigir disponible > 0 y no energía, para que la regla no dependa de que la consulta lo haga bien).
 * Orden (función de `seed`, candidatos y N; el orden de entrada no influye):
 *   - categorías por `SHA-256("seed:category")`;
 *   - dentro de cada una, los `suggested` y luego el resto, cada grupo por `SHA-256("seed:id")`;
 *   - se reparte por vueltas: uno por categoría; otra vuelta solo si faltan para N.
 * ⛔ Las energías NUNCA entran (P-EN-2, F3; `D-AC-3`). Las ventas no influyen.
 */
import { createHash } from 'node:crypto';
import { AccessoryCategory } from '@prisma/client';

export interface SuggestionCandidate {
  id: string;
  category: AccessoryCategory;
  suggested: boolean;
  availableQty: number;
}

const hashOf = (seed: number, key: string): string => createHash('sha256').update(`${seed}:${key}`).digest('hex');

const sortByHash = <T>(items: readonly T[], seed: number, keyOf: (item: T) => string): T[] =>
  items
    .map((item) => ({ item, hash: hashOf(seed, keyOf(item)) }))
    .sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0))
    .map((x) => x.item);

export function rankSuggestions<T extends SuggestionCandidate>(candidates: readonly T[], n: number, seed: number): T[] {
  if (!Number.isInteger(n) || n <= 0) return [];
  const pool = candidates.filter((c) => c.category !== 'energy' && c.availableQty > 0);
  const queues = sortByHash([...new Set(pool.map((c) => c.category))], seed, (category) => category).map((category) => {
    const own = pool.filter((c) => c.category === category);
    return [
      ...sortByHash(own.filter((c) => c.suggested), seed, (c) => c.id),
      ...sortByHash(own.filter((c) => !c.suggested), seed, (c) => c.id),
    ];
  });
  const out: T[] = [];
  for (let round = 0; out.length < n && out.length < pool.length; round++) {
    for (const queue of queues) {
      if (round < queue.length && out.length < n) out.push(queue[round]);
    }
  }
  return out;
}
