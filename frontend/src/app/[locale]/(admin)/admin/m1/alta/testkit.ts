/** Datos INVENTADOS para las pruebas de «Alta por lote» (solo los importan pruebas). */
import { vi } from 'vitest';
import * as api from '@/lib/api';
import * as alta from '@/lib/api/inventory-alta';
import type { AltaBatchResponse, PreviewCard, PreviewDetail, PreviewVersion } from '@/lib/api/inventory-alta';
import type { BatchCreateInventoryRequest, CardDTO, Finish, FinishLabel } from '@/types/contract';

export function card(id: string, name: string, finishes: Finish[] = ['holofoil']): CardDTO {
  return {
    id,
    externalId: id,
    name,
    number: id.replace(/\D/g, '') || '1',
    rarity: 'Common',
    supertype: 'Pokémon',
    subtypes: [],
    setId: 'set-x',
    setName: 'Set X',
    setPtcgoCode: 'SET',
    imageSmallUrl: '',
    imageLargeUrl: '',
    availableFinishes: finishes,
  };
}

export const CARD_A = card('c1', 'Carta A');
export const CARD_B = card('c2', 'Carta B', ['normal', 'reverse_holo']);
export const CARD_C = card('c3', 'Carta C');
export const CARDS = [CARD_A, CARD_B, CARD_C];

export function version(patch: Partial<PreviewVersion> & { finish: Finish; finishLabel: FinishLabel }): PreviewVersion {
  return {
    language: 'en',
    stamp: null,
    pattern: null,
    priceSource: 'own_market',
    unavailableReason: null,
    recentPurchaseDaysAgo: null,
    previewPriceCents: 23456,
    buySuggestedCents: 11111,
    ...patch,
  };
}

const both = (v: PreviewVersion): PreviewVersion[] => [v, { ...v, language: 'es' }];

export function previewCardOf(id: string): PreviewCard {
  if (id === 'c2') {
    return {
      cardId: id,
      inStore: 2,
      versions: [
        ...both(version({ finish: 'normal', finishLabel: 'non_holo' })),
        ...both(version({ finish: 'reverse_holo', finishLabel: 'reverse_holo' })),
        ...both(version({ finish: 'reverse_holo', finishLabel: 'reverse_holo', pattern: { code: 'poke_ball', label: 'Poke Ball' } })),
        ...both(version({ finish: 'reverse_holo', finishLabel: 'reverse_holo', pattern: { code: 'master_ball', label: 'Master Ball' } })),
      ],
    };
  }
  return { cardId: id, inStore: 0, versions: both(version({ finish: 'holofoil', finishLabel: 'holo' })) };
}

/** Lo que manda el servidor a quien NO es súper-admin: sin las claves de dinero. */
export function withoutMoney(c: PreviewCard): PreviewCard {
  return {
    ...c,
    versions: c.versions?.map((v) => {
      const out = { ...v };
      delete out.previewPriceCents;
      delete out.buySuggestedCents;
      return out;
    }),
  };
}

export interface FakeOpts {
  cards?: CardDTO[];
  preview?: (id: string) => PreviewCard;
  operator?: boolean;
  post?: (body: BatchCreateInventoryRequest) => Promise<AltaBatchResponse>;
}

export function fakeServer(opts: FakeOpts = {}) {
  const cards = opts.cards ?? CARDS;
  window.localStorage.setItem('tcg.role', opts.operator ? 'vault_operator' : 'super_admin');
  vi.spyOn(api, 'listBuylistSets').mockResolvedValue([]);
  vi.spyOn(api, 'searchBuylistCards').mockImplementation(async (f = {}) => {
    const q = (f.q ?? '').toLowerCase();
    const data = cards.filter((c) => c.name.toLowerCase().includes(q));
    return { data, page: 1, pageSize: 50, total: data.length };
  });
  const preview = vi.spyOn(alta, 'previewBatch').mockImplementation(async (ids: string[], detail: PreviewDetail) => ({
    aportacionPctDefault: 65,
    notFound: [],
    cards: ids.map((id) => {
      const c = (opts.preview ?? previewCardOf)(id);
      if (detail === 'stock') return { cardId: id, inStore: c.inStore };
      return opts.operator ? withoutMoney(c) : c;
    }),
  }));
  let seq = 100;
  const post = vi.spyOn(alta, 'postAltaBatch').mockImplementation(
    opts.post ??
      (async (body) => ({
        batchKey: body.batchKey,
        results: body.items.map((item, index) => {
          const folios = Array.from({ length: item.qty ?? 1 }, () => `INV-${String(++seq).padStart(6, '0')}`);
          return { index, ok: true as const, folios, inventoryItemIds: folios, published: true, publishedCount: folios.length, unpublishedReason: null };
        }),
      })),
  );
  return { preview, post };
}
