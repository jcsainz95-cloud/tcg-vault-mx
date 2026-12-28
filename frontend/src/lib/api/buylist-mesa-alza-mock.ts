/**
 * §MESA-ALZA · SOLO MOCK (ramas `MOCKS_BUILD` de `api.ts`): con `localStorage['tcg.mock.mesaAlza']='1'` la solicitud `sr-3005`
 * responde como el contrato (`docs/API_CONTRACT_MESA_ALZA.md`): `sri-cyc-1` en español vale más que lo pactado, `sri-cyc-2` es
 * una «No llegó» que en español llega más cara. Orden de respuestas: `409 CONCURRENT_UPDATE`, `403`, `409` del alza.
 *  - `tcg.role='vault_operator'`: su tope (inventado) frena `sri-cyc-1` con `403 OVER_OPERATOR_CAP`.
 *  - `tcg.mock.mesaAlzaBaja='1'`: `sri-cyc-1` arranca con una baja viva.
 *  - `tcg.mock.mesaAlzaOtraPestana='1'`: antes de la siguiente aprobación «otra pestaña» cambia SOLO el monto de la baja (una vez).
 *
 * §MESA-ALZA-TOTAL (`docs/API_CONTRACT_MESA_ALZA_TOTAL.md`), mismas cifras, mismo orden (INE → tope del operador → tope por
 * solicitud → confirmación):
 *  - `tcg.mock.mesaAlzaSinIne='1'` / `tcg.mock.mesaAlzaIneRechazada='1'`: el total exige la INE y falta / está rechazada.
 *  - `tcg.mock.mesaAlzaTope='1'`: máximo por solicitud (inventado) por debajo del total; el tope del operador no frena antes.
 *  - `tcg.mock.mesaAlzaAjuste='1'`: `sri-cyc-1` es de una solicitud sin oferta (se puede «Ajustar»).
 *  - Cada envío queda en `window.__mesaAlzaSends` y cada INE «pedida» en `window.__mesaAlzaIneRequests`.
 *  - `tcg.mock.kycSinArchivo='pending'|'verified'`: la cuenta del vendedor queda en ese estado SIN archivo de INE.
 * Sin la llave no cambia nada. Todos los montos son inventados; la proyección del depósito la presta `fixtures.ts`.
 */
import { ApiClientError } from '@/lib/api-client';
import type { AdminBuylistDTO, BuylistItemDecisionInput, KycInfoDTO, SellItemDTO } from '@/types/contract';

/** Lo que vale cada carta cuando llega en español. */
const SPANISH_CENTS: Record<string, number> = { 'sri-cyc-1': 160_000, 'sri-cyc-2': 30_000 };
const OPERATOR_CAP_CENTS = 150_000;
const REQUEST_CAP_CENTS = 100_000;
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
    if (it.id === 'sri-cyc-1' && flag('tcg.mock.mesaAlzaAjuste')) Object.assign(it, { offerDecision: null, offeredPriceCents: null });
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

export function mockKycWithoutFile(dto: KycInfoDTO): KycInfoDTO {
  const status = typeof window === 'undefined' ? null : window.localStorage.getItem('tcg.mock.kycSinArchivo');
  return status === 'pending' || status === 'verified' ? { ...dto, kycStatus: status, ineOnFile: false } : dto;
}

type MockWindow = Window & { __mesaAlzaSends?: unknown[]; __mesaAlzaIneRequests?: string[] };

/** `null` = no es un caso de §MESA-ALZA: sigue el mock de siempre. */
export function mockMesaAlzaDecide(req: Row, item: SellItemDTO, input: BuylistItemDecisionInput, project: Project): SellItemDTO | null {
  if (!on() || input.decision === 'reject') return null;
  const log = window as MockWindow;
  (log.__mesaAlzaSends ??= []).push({ itemId: item.id, ...input });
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
  const agreedCents = item.offeredPriceCents ?? item.quotedPriceCents ?? 0;
  const adjust = input.decision === 'adjust';
  const approveCents = adjust ? input.approvedPriceCents : input.receivedLanguage === 'es' ? SPANISH_CENTS[item.id] : undefined;
  if (approveCents == null || (adjust && (approveCents <= agreedCents || approveCents <= (item.approvedPriceCents ?? 0)))) return null;
  // La carta que sube cuenta siempre en el total: la «No llegó» como si ya estuviera de vuelta, y la de una solicitud sin
  // oferta como comprada (la proyección solo suma `buy`; sin esto, tras «Ajustar» ningún tope llegaba a frenar).
  const lines = req.items.map((it) => (it.id === item.id ? { ...it, itemStatus: 'verificacion' as const, offerDecision: 'buy' as const } : it));
  const projected = project({ items: lines, offerShippingFeeCents: req.offerShippingFeeCents }, item.id, approveCents);
  const { grossCents, shippingFeeCents, netCents } = projected;
  const operator = window.localStorage.getItem('tcg.role') === 'vault_operator';
  const line = { itemId: item.id, agreedCents, approveCents };
  const overRequest = flag('tcg.mock.mesaAlzaTope') && grossCents > REQUEST_CAP_CENTS;
  // `adjust` no pide la cifra (excepción de §MESA-ALZA regla 6), salvo sin INE.
  const needsGross = !operator && overRequest && !adjust;
  const overRequestCap = needsGross ? { grossCents, capCents: REQUEST_CAP_CENTS } : null;
  const notConfirmed = (ineMissing: { grossCents: number } | null) =>
    new ApiClientError(409, {
      code: 'PRICE_INCREASE_NOT_CONFIRMED',
      message: 'This approval pays more than agreed; confirm the amount',
      details: { ...line, payout: { grossCents, shippingFeeCents, netCents }, ineMissing, overRequestCap },
    });
  const rejected = flag('tcg.mock.mesaAlzaIneRechazada');
  if (rejected || flag('tcg.mock.mesaAlzaSinIne')) {
    if (!rejected && input.expectedApprovedCents !== approveCents) throw notConfirmed({ grossCents });
    if (!rejected) (log.__mesaAlzaIneRequests ??= []).push(item.id);
    throw new ApiClientError(422, {
      code: 'INE_REQUIRED',
      message: 'INE on file is required for the request total',
      details: { sellRequestId: (req as { id: string }).id, grossCents, ...line, reason: rejected ? 'rejected' : 'missing' },
    });
  }
  if (operator && !flag('tcg.mock.mesaAlzaTope') && grossCents > OPERATOR_CAP_CENTS) {
    throw new ApiClientError(403, {
      code: 'OVER_OPERATOR_CAP',
      message: 'The gross exceeds the operator offer cap',
      details: { itemId: item.id, grossCents, capCents: OPERATOR_CAP_CENTS, agreedCents, approveCents },
    });
  }
  if (operator && overRequest) {
    throw new ApiClientError(422, {
      code: 'BUYLIST_LIMIT_EXCEEDED',
      message: 'Per-request cap exceeded by the raised total',
      details: { scope: 'per_request_raise', capCents: REQUEST_CAP_CENTS, wouldBeCents: grossCents, ...line },
    });
  }
  if (!adjust && (input.expectedApprovedCents !== approveCents || (needsGross && input.expectedRequestGrossCents !== grossCents))) {
    throw notConfirmed(null);
  }
  Object.assign(item, {
    itemStatus: 'aprobada',
    approvedPriceCents: approveCents,
    receivedVersionSet: true,
    receivedLanguage: input.receivedLanguage ?? item.receivedLanguage,
    rejectionCode: null,
    rejectedAt: null,
    revision: item.revision?.state === 'pending' ? { ...item.revision, state: 'cancelled' } : (item.revision ?? null),
  } satisfies Partial<SellItemDTO>);
  req.approvedTotalCents = req.items.reduce((sum, i) => sum + (i.itemStatus === 'rechazada' ? 0 : (i.approvedPriceCents ?? 0)), 0);
  return { ...item };
}
