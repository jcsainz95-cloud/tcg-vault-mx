/**
 * Simulador de §ALTA-LOTE (modo demo y pruebas de navegador). Las versiones salen del mismo mock que el alta rápida
 * (`getCardVersions`); como el servidor, a quien no es súper-admin NO se le mandan las claves de dinero.
 */
import { getCardVersions, searchBuylistCards } from '@/lib/api';
import { ApiClientError } from '../api-client';
import type { BatchCreateInventoryRequest, CardDTO } from '@/types/contract';
import type { AltaBatchResponse, PreviewCard, PreviewDetail, PreviewResponse } from './inventory-alta';

const batches = new Map<string, AltaBatchResponse>();
let folioSeq = 500;
let cardIndex: Map<string, CardDTO> | null = null;

function isSuperAdmin(): boolean {
  return typeof window === 'undefined' || (window.localStorage.getItem('tcg.role') ?? 'super_admin') === 'super_admin';
}

async function findCard(id: string): Promise<CardDTO | undefined> {
  if (!cardIndex?.has(id)) {
    const all = await searchBuylistCards({ page: 1, pageSize: 1000 });
    cardIndex = new Map(all.data.map((c) => [c.id, c]));
  }
  return cardIndex.get(id);
}

export async function mockPreview(cardIds: string[], detail: PreviewDetail): Promise<PreviewResponse> {
  const money = isSuperAdmin();
  const notFound: string[] = [];
  const cards = await Promise.all(
    cardIds.map(async (cardId): Promise<PreviewCard | null> => {
      const inStore = cardId.length % 4;
      if (detail === 'stock') return { cardId, inStore };
      const card = await findCard(cardId);
      if (!card) {
        notFound.push(cardId);
        return null;
      }
      const data = await getCardVersions(card);
      return {
        cardId,
        inStore,
        versions: data.combos.map((c) => ({
          finish: c.finish,
          finishLabel: c.finishLabel,
          language: c.language,
          stamp: c.stamp,
          pattern: c.pattern ?? null,
          priceSource: c.priceSource ?? null,
          unavailableReason: c.unavailableReason,
          recentPurchaseDaysAgo: null,
          ...(money ? { previewPriceCents: c.previewPriceCents ?? null, buySuggestedCents: c.buySuggestedCents ?? null } : {}),
          ...(money && c.buyNoVerifiedPrice ? { buyNoVerifiedPrice: true as const } : {}),
        })),
      };
    }),
  );
  return { aportacionPctDefault: 70, cards: cards.filter((c): c is PreviewCard => c !== null), notFound };
}

export function mockPostBatch(body: BatchCreateInventoryRequest): Promise<AltaBatchResponse> {
  const prior = batches.get(body.batchKey);
  if (prior) return Promise.resolve({ ...prior, idempotentReplay: true });
  const res: AltaBatchResponse = {
    batchKey: body.batchKey,
    idempotentReplay: false,
    results: body.items.map((item, index) => {
      const folios = Array.from({ length: item.qty ?? 1 }, () => `INV-${String(++folioSeq).padStart(6, '0')}`);
      return { index, ok: true as const, folios, inventoryItemIds: folios.map((f) => `id-${f}`), published: true, publishedCount: folios.length, unpublishedReason: null };
    }),
  };
  batches.set(body.batchKey, res);
  (globalThis as { __thMockLastAltaBatch?: BatchCreateInventoryRequest }).__thMockLastAltaBatch = body;
  return Promise.resolve(res);
}

export function mockGetBatch(batchKey: string): Promise<AltaBatchResponse> {
  const prior = batches.get(batchKey);
  if (prior) return Promise.resolve({ ...prior, idempotentReplay: true });
  return Promise.reject(new ApiClientError(404, { code: 'NOT_FOUND', message: 'Batch not found' }));
}
