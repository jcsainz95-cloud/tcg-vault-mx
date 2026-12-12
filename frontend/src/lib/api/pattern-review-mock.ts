/** Mocks de la lista de revisión de versiones (§BALL §5): 4 piezas de 3 sets, una de ellas «Holofoil disfrazado». */
import { ApiClientError } from '../api-client';
import type { PatternReviewItemDTO, PatternReviewResponse, SetItemPatternRequest, SetItemPatternResponse } from '@/types/contract';
import type { PatternReviewQuery } from './pattern-review';

const P = (code: string, label: string) => ({ code, label });
const POKE = P('poke_ball', 'Poke Ball Pattern');
const MASTER = P('master_ball', 'Master Ball Pattern');
const ENERGY = P('energy_symbol', 'Energy Symbol Pattern');

const ITEMS: PatternReviewItemDTO[] = [
  { itemId: 'rv-1', folio: 'INV-001204', cardId: 'c-noctowl', name: 'Noctowl', setCode: 'PRE', number: '078', language: 'en', finish: 'reverse_holo', status: 'in_stock', unitPriceCents: 1500, reason: 'reverse_in_pattern_set', reverseNormal: true,
    options: [{ pattern: POKE, cardProductId: 7001, salePriceCents: 8900 }, { pattern: MASTER, cardProductId: 7002, salePriceCents: 33000 }] },
  { itemId: 'rv-2', folio: 'INV-001377', cardId: 'c-klink', name: 'Klink', setCode: 'BLK', number: '061', language: 'en', finish: 'reverse_holo', status: 'listed', unitPriceCents: 1200, reason: 'reverse_in_pattern_set', reverseNormal: true,
    options: [{ pattern: POKE, cardProductId: 7011, salePriceCents: 4200 }, { pattern: MASTER, cardProductId: 7012, salePriceCents: null }] },
  { itemId: 'rv-3', folio: 'INV-001402', cardId: 'c-gible', name: 'Gible', setCode: 'WHT', number: '040', language: 'es', finish: 'holofoil', status: 'in_stock', unitPriceCents: 3000, reason: 'disguised_holofoil', reverseNormal: true,
    options: [{ pattern: POKE, cardProductId: 7021, salePriceCents: 5100 }] },
  { itemId: 'rv-4', folio: 'INV-001511', cardId: 'c-pikachu', name: 'Pikachu', setCode: 'ASC', number: '057', language: 'en', finish: 'reverse_holo', status: 'in_stock', unitPriceCents: 900, reason: 'reverse_in_pattern_set', reverseNormal: false,
    options: [{ pattern: ENERGY, cardProductId: 7031, salePriceCents: 5400 }, { pattern: POKE, cardProductId: 7032, salePriceCents: 8200 }] },
];

const done = new Set<string>();
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function mockReview(q: PatternReviewQuery): Promise<PatternReviewResponse> {
  await wait(200);
  const live = ITEMS.filter((i) => !done.has(i.itemId));
  const items = live.filter((i) => (!q.setCode || i.setCode === q.setCode) && (!q.pattern || i.options.some((o) => o.pattern.code === q.pattern)));
  const bySet: Record<string, number> = {};
  for (const i of live) bySet[i.setCode] = (bySet[i.setCode] ?? 0) + 1;
  return { items, nextCursor: null, totals: { total: live.length, bySet }, customerOwnedExcluded: 2 };
}

export async function mockSet(itemId: string, body: SetItemPatternRequest): Promise<SetItemPatternResponse> {
  await wait(250);
  const item = ITEMS.find((i) => i.itemId === itemId);
  if (!item) throw new ApiClientError(404, { code: 'NOT_FOUND', message: 'not found' });
  if ('revert' in body) {
    if (!done.has(itemId)) throw new ApiClientError(409, { code: 'NOTHING_TO_REVERT', message: 'nothing to revert' });
    done.delete(itemId); // vuelve a la lista con su acabado original
    return { itemId, folio: item.folio, from: { cardProductId: body.expectedCardProductId, finish: 'reverse_holo' }, to: { cardProductId: null, finish: item.finish }, unitPriceCents: item.unitPriceCents, priceRefreshQueued: false };
  }
  const opt = body.pattern ? item.options.find((o) => o.pattern.code === body.pattern) : null;
  if (body.pattern && !opt) throw new ApiClientError(422, { code: 'PATTERN_NOT_FOUND', message: 'no pattern' });
  if (opt && opt.salePriceCents == null) throw new ApiClientError(409, { code: 'NO_TARGET_PRICE', message: 'no price' });
  done.add(itemId);
  return {
    itemId, folio: item.folio,
    from: { cardProductId: body.expectedCardProductId, finish: item.finish },
    to: { cardProductId: opt?.cardProductId ?? body.expectedCardProductId, finish: opt ? 'reverse_holo' : item.finish },
    unitPriceCents: opt ? opt.salePriceCents : item.unitPriceCents, priceRefreshQueued: !!opt && opt.salePriceCents === null,
  };
}
