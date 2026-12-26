/**
 * §MESA-VERSION · SOLO MOCK (ramas `MOCKS_BUILD` de `api.ts`): con `localStorage['tcg.mock.mesaVersion']='1'` la solicitud
 * `sr-3005` queda con tres casos y responde como el servidor real: `sri-cyc-1` (en español no tiene precio ⇒ `422` con
 * `manualPriceAllowed`), `sri-cyc-2` («No llegó» que sí llega: en español vale menos ⇒ baja) y `sri-cyc-3` (rechazada por otra
 * causa: en español ⇒ `409 ITEM_FINAL`). Sin la llave no cambia nada. Los montos son inventados.
 */
import { ApiClientError } from '@/lib/api-client';
import type { AdminBuylistDTO, BuylistBreakdownDTO, BuylistItemDecisionInput, SellItemDTO } from '@/types/contract';

/** Lo que vale la «No llegó» cuando llega en español. */
const LOWER_CENTS = 6_000;
const DAY_MS = 86_400_000;

const on = () => typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.mesaVersion') === '1';
const seeded = new WeakSet<SellItemDTO>();

export function mockMesaVersionSeed(rows: { id: string; items: SellItemDTO[]; approvedTotalCents?: number | null }[]): void {
  if (!on()) return;
  const req = rows.find((r) => r.id === 'sr-3005');
  // Regla 10: con `tcg.mock.mesaVersionPayable='1'` arranca en «Por pagar» (lo demás decidido; queda la «No llegó»).
  const payable = window.localStorage.getItem('tcg.mock.mesaVersionPayable') === '1';
  for (const it of req?.items ?? []) {
    if (seeded.has(it)) continue;
    seeded.add(it);
    if (payable && it.id === 'sri-cyc-1') {
      Object.assign(it, { itemStatus: 'aprobada', approvedPriceCents: it.offeredPriceCents ?? undefined } satisfies Partial<SellItemDTO>);
      req!.approvedTotalCents = it.approvedPriceCents;
    }
    if (it.id === 'sri-cyc-2') {
      Object.assign(it, {
        itemStatus: 'rechazada',
        rejectionCode: 'not_received',
        rejectedAt: '2026-09-01T16:00:00Z',
        receivedVersionSet: true,
        receivedLanguage: 'en',
        pickup: null,
      } satisfies Partial<SellItemDTO>);
    }
    if (it.id === 'sri-cyc-3') {
      Object.assign(it, {
        offerDecision: 'buy',
        offeredPriceCents: 3_000,
        itemStatus: 'rechazada',
        rejectionCode: 'other',
        rejectedAt: '2026-09-01T16:00:00Z',
        rejectionReason: 'Motivo de demostración',
        pickup: { method: null, chosenAt: null, doneAt: null, returnDeadlineAt: null, abandonDeadlineAt: null },
      } satisfies Partial<SellItemDTO>);
    }
  }
}

const breakdown = (cents: number, manual: boolean): BuylistBreakdownDTO => ({
  marketMxnCents: null,
  languagePenalty: null,
  adjustedMarketCents: cents,
  curveBp: null,
  cap: null,
  source: 'received',
  finalOfferCents: cents,
  ...(manual ? { manual: true as const } : {}),
});

function reopen(item: SellItemDTO, cents: number): void {
  Object.assign(item, {
    itemStatus: 'ajustada',
    rejectionCode: null,
    rejectedAt: null,
    receivedVersionSet: true,
    receivedLanguage: 'es',
    receivedBreakdown: breakdown(cents, false),
    approvedPriceCents: null,
    revision: {
      state: 'pending',
      proposedCents: cents,
      previousCents: item.offeredPriceCents ?? null,
      reasonCode: 'version_mismatch',
      note: null,
      proposedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 7 * DAY_MS).toISOString(),
      respondedAt: null,
    },
  } satisfies Partial<SellItemDTO>);
}

const isReappeared = (item: SellItemDTO) => item.itemStatus === 'rechazada' && item.rejectionCode === 'not_received';

const resolved = (itemId: string) =>
  new ApiClientError(409, { code: 'REVISION_ALREADY_RESOLVED', message: 'Item already resolved', details: { itemId, itemStatus: 'rechazada' } });

/** `null` = este caso no es de §MESA-VERSION: sigue el mock de siempre. */
export function mockMesaVersionDecide(item: SellItemDTO, input: BuylistItemDecisionInput): SellItemDTO | null {
  if (!on() || input.decision !== 'approve' || !input.receivedLanguage) return null;
  const spanish = input.receivedLanguage === 'es';
  if (item.id === 'sri-cyc-1' && spanish && !item.receivedVersionSet) {
    throw new ApiClientError(422, {
      code: 'VERSION_PRICE_UNAVAILABLE',
      message: 'No price is available for the received version',
      details: { reason: 'no_price', itemId: item.id, receivedKey: 'es', manualPriceAllowed: true },
    });
  }
  if (isReappeared(item)) {
    if (spanish) reopen(item, LOWER_CENTS);
    else Object.assign(item, { itemStatus: 'aprobada', rejectionCode: null, rejectedAt: null, approvedPriceCents: item.offeredPriceCents });
    return { ...item };
  }
  if (item.itemStatus === 'rechazada' && spanish) {
    throw new ApiClientError(409, {
      code: 'CONFLICT',
      message: 'This card was already resolved; its received version can no longer be set',
      details: { itemId: item.id, reason: 'ITEM_FINAL', itemStatus: 'rechazada' },
    });
  }
  return null;
}

/**
 * §MESA-VERSION regla 9: con `localStorage['tcg.mock.mesaVersionPriceBack']='1'` (puesto después de obtener la marca) el
 * precio «ya apareció» y el envío con `manualPrice:true` no se guarda.
 */
export function mockMesaVersionAssertManual(item: SellItemDTO, manualPrice: boolean | undefined): void {
  if (!on() || !manualPrice || window.localStorage.getItem('tcg.mock.mesaVersionPriceBack') !== '1') return;
  throw new ApiClientError(409, {
    code: 'CONFLICT',
    message: 'A hand-entered price no longer applies to this card',
    details: { reason: 'MANUAL_PRICE_NOT_APPLICABLE', itemId: item.id },
  });
}

/** «Bajar precio» de la reaparecida. `false` = no es este caso (sigue el mock de siempre). */
export function mockMesaVersionReviseReappeared(item: SellItemDTO, cents: number, receivedLanguage: string | undefined): boolean {
  if (!on() || !isReappeared(item)) return false;
  if (receivedLanguage !== 'es') throw resolved(item.id);
  if (cents > LOWER_CENTS) {
    throw new ApiClientError(422, { code: 'OVER_VERSION_CAP', message: 'Over the received version cap', details: { capCents: LOWER_CENTS } });
  }
  reopen(item, cents);
  return true;
}

/** Tras el «Bajar precio» de siempre: la línea sin precio guarda lo recibido como el servidor (desglose sin mercado, `manual`). */
export function mockMesaVersionAfterRevise(item: SellItemDTO, cents: number, receivedLanguage: 'en' | 'es' | undefined): void {
  // Como el servidor: al re-proponer (versión ya guardada a mano, sin `received*` en el cuerpo) sigue siendo `version_mismatch`.
  if (!on() || item.id !== 'sri-cyc-1' || (receivedLanguage !== 'es' && !item.receivedBreakdown?.manual)) return;
  Object.assign(item, { receivedVersionSet: true, receivedLanguage: 'es', receivedBreakdown: breakdown(cents, true) });
  if (item.revision) item.revision = { ...item.revision, reasonCode: 'version_mismatch' };
}

/** La vista previa admite toda reaparecida (§8e): `true` = contarla al monto tecleado sin las guardas de línea resuelta. */
export function mockMesaVersionPreviews(item: SellItemDTO): boolean {
  return on() && isReappeared(item);
}
