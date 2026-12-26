import type { CardDTO } from '@/types/contract';

// TL-DYN3R-2 · centinela PROPIO de este módulo (candado de `lib/home-bundle.test.ts`).
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';

const stripZeros = (s: string) => s.replace(/^0+(?=\d)/, '');

/**
 * MOCK de `q` en `GET /catalog/cards` (la regla real es del servidor, `backend/src/common/card-search.ts`): subcadena del
 * nombre, número («078» ≡ «78») o código impreso + número («PRE 078»).
 */
export function mockCardMatchesQuery(card: Pick<CardDTO, 'name' | 'number' | 'setPtcgoCode'>, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (card.name.toLowerCase().includes(q)) return true;
  const m = /^(?:([a-z]{2,5})[\s-]*)?(\d{1,3})$/.exec(q);
  if (!m) return false;
  const [, code, number] = m;
  if (code && card.setPtcgoCode?.toLowerCase() !== code) return false;
  return stripZeros(card.number.toLowerCase()) === stripZeros(number);
}
