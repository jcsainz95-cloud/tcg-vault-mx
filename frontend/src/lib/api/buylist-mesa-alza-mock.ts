/**
 * §MESA-ALZA · SOLO MOCK (ramas `MOCKS_BUILD` de `api.ts`): con `localStorage['tcg.mock.mesaAlza']='1'` la solicitud `sr-3005`
 * responde como el contrato (`docs/API_CONTRACT_MESA_ALZA.md`): `sri-cyc-1` en español vale más que lo pactado, `sri-cyc-2` es
 * una «No llegó» que en español llega más cara. Orden de respuestas: `409 CONCURRENT_UPDATE`, `403`, `409` del alza.
 *  - `tcg.role='vault_operator'`: su tope (inventado) frena `sri-cyc-1` con `403 OVER_OPERATOR_CAP`.
 *  - `tcg.mock.mesaAlzaBaja='1'`: `sri-cyc-1` arranca con una baja viva.
 *  - `tcg.mock.mesaAlzaOtraPestana='1'`: antes de la siguiente aprobación «otra pestaña» cambia SOLO el monto de la baja (una vez).
 * Sin la llave no cambia nada. Todos los montos son inventados; la proyección del depósito la presta `fixtures.ts`.
 */
import { ApiClientError } from '@/lib/api-client';
import type { AdminBuylistDTO, BuylistItemDecisionInput, SellItemDTO } from '@/types/contract';

/** Lo que vale cada carta cuando llega en español. */
const SPANISH_CENTS: Record<string, number> = { 'sri-cyc-1': 160_000, 'sri-cyc-2': 30_000 };
const OPERATOR_CAP_CENTS = 150_000;
const SHIPPING_CENTS = 9_900;

type Row = { id: string; items: SellItemDTO[]; approvedTotalCents?: number | null; offerShippingFeeCents?: number };
type Project = (
  row: { items: AdminBuylistDTO['items']; offerShippingFeeCents?: number },
  itemId: string,
  cents: number,
) => { grossCents: number; shippingFeeCents: number; netCents: number };

const flag = (key: string) => typeof window !== 'undefined' && window.localStorage.getItem(key) === '1';
const on = () => flag('tcg.mock.mesaAlza');
const seeded = new WeakSet<SellItemDTO>();

export function mockMesaAlzaSeed(rows: Row[]): void {
  if (!on()) return;
  const req = rows.find((r) => r.id === 'sr-3005');
  for (const it of req?.items ?? []) {
    if (seeded.has(it)) continue;
    seeded.add(it);
    req!.offerShippingFeeCents = SHIPPING_CENTS;
    if (it.id === 'sri-cyc-1' && flag('tcg.mock.mesaAlzaBaja')) {
      Object.assign(it, {
        itemStatus: 'ajustada',
        revision: {
          state: 'pending',
          proposedCents: 60_000,
          previousCents: it.offeredPriceCents ?? null,
          reasonCode: 'condition_mismatch',
          note: null,
          proposedAt: '2026-09-02T10:00:00.000Z',
          expiresAt: new Date(Date.now() + 6.5 * 86_400_000).toISOString(),
          respondedAt: null,
        },
      } satisfies Partial<SellItemDTO>);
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
  }
}

/** `null` = no es un caso de §MESA-ALZA: sigue el mock de siempre. */
export function mockMesaAlzaDecide(req: Row, item: SellItemDTO, input: BuylistItemDecisionInput, project: Project): SellItemDTO | null {
  if (!on() || input.decision !== 'approve') return null;
  if (flag('tcg.mock.mesaAlzaOtraPestana') && item.revision?.state === 'pending') {
    window.localStorage.removeItem('tcg.mock.mesaAlzaOtraPestana');
    item.revision = { ...item.revision, proposedCents: 55_000, proposedAt: '2026-09-02T11:00:00.000Z' };
  }
  const liveAt = item.revision?.state === 'pending' ? (item.revision.proposedAt ?? null) : null;
  if (input.expectedRevisionProposedAt !== undefined && input.expectedRevisionProposedAt !== liveAt) {
    throw new ApiClientError(409, {
      code: 'CONFLICT',
      message: 'This card was modified by another operation; nothing was changed. Please retry.',
      details: { itemId: item.id, reason: 'CONCURRENT_UPDATE' },
    });
  }
  const approveCents = SPANISH_CENTS[item.id];
  if (input.receivedLanguage !== 'es' || approveCents == null) return null;
  const agreedCents = item.offeredPriceCents ?? item.quotedPriceCents ?? 0;
  // La «No llegó» cuenta como si ya estuviera de vuelta para la proyección.
  const lines = req.items.map((it) => (it.id === item.id ? { ...it, itemStatus: 'verificacion' as const } : it));
  const projected = project({ items: lines, offerShippingFeeCents: req.offerShippingFeeCents }, item.id, approveCents);
  if (window.localStorage.getItem('tcg.role') === 'vault_operator' && projected.grossCents > OPERATOR_CAP_CENTS) {
    throw new ApiClientError(403, {
      code: 'OVER_OPERATOR_CAP',
      message: 'The gross exceeds the operator offer cap',
      details: { itemId: item.id, grossCents: projected.grossCents, capCents: OPERATOR_CAP_CENTS, agreedCents, approveCents },
    });
  }
  if (input.expectedApprovedCents !== approveCents) {
    const { grossCents, shippingFeeCents, netCents } = projected;
    throw new ApiClientError(409, {
      code: 'PRICE_INCREASE_NOT_CONFIRMED',
      message: 'This approval pays more than agreed; confirm the amount',
      details: { itemId: item.id, agreedCents, approveCents, payout: { grossCents, shippingFeeCents, netCents } },
    });
  }
  Object.assign(item, {
    itemStatus: 'aprobada',
    approvedPriceCents: approveCents,
    receivedVersionSet: true,
    receivedLanguage: 'es',
    rejectionCode: null,
    rejectedAt: null,
    revision: item.revision?.state === 'pending' ? { ...item.revision, state: 'cancelled' } : (item.revision ?? null),
  } satisfies Partial<SellItemDTO>);
  req.approvedTotalCents = req.items.reduce((sum, i) => sum + (i.itemStatus === 'rechazada' ? 0 : (i.approvedPriceCents ?? 0)), 0);
  return { ...item };
}
