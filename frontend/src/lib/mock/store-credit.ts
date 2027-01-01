/**
 * §CREDITO-TIENDA · servidor FALSO (solo compilación de mocks). Datos inventados. Aquí sí se hace la aritmética del
 * contrato §1/§2 porque este módulo ES el servidor; ninguna pantalla la importa.
 *
 * APAGADO por defecto (igual que la semilla del dial): sin encenderlo, ningún DTO gana un campo.
 * Interruptores para recorridos: `localStorage['tcg.mock.storeCredit'] = 'on'`,
 * `…storeCredit.balance` (centavos) y `…storeCredit.methods` (JSON `{ sellRequestId: 'store_credit' }`).
 */
import { ApiClientError } from '@/lib/api-client';
import type {
  AdminBuylistDTO,
  CheckoutQuoteResponse,
  SellPayoutMethod,
  SellRequestDetailDTO,
  SellStoreCreditDTO,
  StoreCreditEntryDTO,
  StoreCreditPageDTO,
  StoreCreditQuoteDTO,
} from '@/types/contract';
import { mockAdminBuylist, mockAdminBuylistDTO, mockSellRequestDetailDTO, mockSellRequests } from './fixtures';

const PCT = 10;
const MIN_CARD = 1000;

const store = () => (typeof window === 'undefined' ? null : window.localStorage);
export const isOn = () => store()?.getItem('tcg.mock.storeCredit') === 'on';
const credit = (cash: number) => Math.floor((cash * (100 + PCT)) / 100);
const balance = () => Number(store()?.getItem('tcg.mock.storeCredit.balance') ?? 77000);

function methods(): Record<string, SellPayoutMethod> {
  return JSON.parse(store()?.getItem('tcg.mock.storeCredit.methods') ?? '{}') as Record<string, SellPayoutMethod>;
}
const methodOf = (id: string): SellPayoutMethod => methods()[id] ?? 'spei';
export function setMethod(id: string, m: SellPayoutMethod): void {
  store()?.setItem('tcg.mock.storeCredit.methods', JSON.stringify({ ...methods(), [id]: m }));
}

export function quoteLine<T extends { quote: { quotedPriceCents: number | null } }>(p: T): T {
  if (!isOn()) return p;
  const cash = p.quote.quotedPriceCents;
  return { ...p, creditPriceCents: cash == null ? null : credit(cash) };
}
export function policy<T extends object>(p: T): T {
  return isOn() ? { ...p, storeCredit: { bonusPct: PCT } } : p;
}
export function bounties<T extends { data: { bountyPriceCents: number }[] }>(r: T): T {
  if (!isOn()) return r;
  return { ...r, data: r.data.map((b) => ({ ...b, creditPriceCents: credit(b.bountyPriceCents) })) };
}

function creditBlock(
  lines: { itemId: string; cash: number }[],
  shippingFeeCents: number,
  canChoose: boolean,
): SellStoreCreditDTO {
  const credited = lines.map((l) => ({ itemId: l.itemId, creditCents: credit(l.cash) }));
  const grossCents = credited.reduce((s, l) => s + l.creditCents, 0);
  return {
    bonusPct: PCT,
    grossCents,
    shippingFeeCents,
    netCents: Math.max(0, grossCents - shippingFeeCents),
    canChoose,
    lines: credited,
    cashNetCents: Math.max(0, lines.reduce((s, l) => s + l.cash, 0) - shippingFeeCents),
  };
}

export function pnl<T extends object>(p: T): T {
  if (!isOn()) return p;
  return {
    ...p,
    storeCreditOutstandingCents: balance() + adjusted,
    storeCreditRedeemedCents: 27000,
    inventoryPurchasesCreditCents: 92000,
    storeCreditBonusCents: 8400,
  };
}

export function sellDetail(d: SellRequestDetailDTO): SellRequestDetailDTO {
  if (!isOn() || !d.offer) return d;
  const payoutMethod = methodOf(d.sellRequestId);
  const bought = d.items.filter((i) => i.offerDecision === 'buy').map((i) => ({ itemId: i.id, cash: i.offeredPriceCents ?? 0 }));
  return {
    ...d,
    payoutMethod,
    storeCredit: {
      ...creditBlock(bought, d.offer.shippingFeeCents, !d.isTerminal && d.status !== 'pagada'),
      cashNetCents: d.offer.netCents,
    },
    ...(payoutMethod === 'store_credit' ? { deposit: null } : {}),
  };
}

export function adminRow(r: AdminBuylistDTO): AdminBuylistDTO {
  if (!isOn() || !r.payout) return r;
  const lines = r.items
    .filter((i) => i.offerDecision !== 'skip' && i.itemStatus !== 'rechazada')
    .map((i) => ({ itemId: i.id, cash: i.agreedPriceCents ?? i.approvedPriceCents ?? i.quotedPriceCents ?? 0 }));
  return { ...r, payoutMethod: methodOf(r.id), storeCredit: creditBlock(lines, r.payout.shippingFeeCents, false) };
}

export function checkoutQuote(q: CheckoutQuoteResponse, useStoreCredit: boolean): CheckoutQuoteResponse {
  const bal = balance();
  if (!isOn() || bal <= 0) return q;
  const total = q.breakdown.totalCents;
  const eligibleCents = q.items.reduce((s, i) => s + i.unitPriceCents, 0);
  let applied = useStoreCredit ? Math.min(bal, eligibleCents) : 0;
  let unavailableReason: StoreCreditQuoteDTO['unavailableReason'] = eligibleCents === 0 ? 'nothing_eligible' : null;
  if (applied > 0 && total - applied > 0 && total - applied < MIN_CARD) {
    applied = total - MIN_CARD;
    if (applied <= 0) {
      applied = 0;
      unavailableReason = 'below_card_minimum';
    }
  }
  return {
    ...q,
    storeCredit: { balanceCents: bal, eligibleCents, appliedCents: applied, cardCents: total - applied, unavailableReason, scope: ['raw'] },
  };
}

const ENTRIES: StoreCreditEntryDTO[] = [
  { id: 'sce-3', kind: 'devolucion', amountCents: 12000, createdAt: '2026-12-28T18:20:00Z', orderNumber: 'TCG-000210', sellRequestId: null, reason: null, actor: null },
  { id: 'sce-2', kind: 'apartado', amountCents: -27000, createdAt: '2026-12-20T17:00:00Z', orderNumber: 'TCG-000198', sellRequestId: null, reason: null, actor: null },
  { id: 'sce-1', kind: 'abono', amountCents: 92000, createdAt: '2026-12-12T16:05:00Z', orderNumber: null, sellRequestId: 'sr-3003', reason: null, actor: null },
];
let entries = [...ENTRIES];
let adjusted = 0;

function page(): StoreCreditPageDTO {
  if (!isOn()) return { balanceCents: 0, reservedCents: 0, frozen: false, data: [], page: 1, pageSize: 10, total: 0 };
  return { balanceCents: balance() + adjusted, reservedCents: 0, frozen: false, data: entries, page: 1, pageSize: 10, total: entries.length };
}

const later = <T,>(v: T) => new Promise<T>((res) => setTimeout(() => res(v), 120));
const fail = (status: number, code: string, details?: Record<string, unknown>) =>
  Promise.reject(new ApiClientError(status, { code, message: code, details }));

export const storeCreditMock = {
  mine: () => later(page()),
  // Apagado el falso se porta como un servidor anterior (404): las pantallas quedan como hoy.
  user: () => (isOn() ? later(page()) : fail(404, 'NOT_FOUND')),
  adjust(_userId: string, body: { amountCents: number; reason: string; clientRequestId: string }) {
    if (entries.some((e) => e.id === body.clientRequestId)) return later(page());
    if (page().balanceCents + body.amountCents < 0) return fail(422, 'STORE_CREDIT_INSUFFICIENT');
    adjusted += body.amountCents;
    entries = [
      { id: body.clientRequestId, kind: 'ajuste', amountCents: body.amountCents, createdAt: new Date().toISOString(), reason: body.reason, actor: { userId: 'u-admin', name: 'Súper admin' } },
      ...entries,
    ];
    return later(page());
  },
  summary: () => {
    const available = isOn() ? page().balanceCents : 0;
    return later({ outstandingCents: available, availableCents: available, reservedCents: 0, accounts: available > 0 ? 1 : 0, frozenAccounts: 0 });
  },
  setPayoutMethod(id: string, method: SellPayoutMethod) {
    const row = mockSellRequests.find((r) => r.sellRequestId === id);
    if (!row) return fail(404, 'NOT_FOUND');
    if (row.status === 'pagada') return fail(409, 'PAYOUT_ALREADY_SETTLED');
    setMethod(id, method);
    return later(sellDetail(mockSellRequestDetailDTO(row)));
  },
  payCredit(id: string, expectedNetCents: number) {
    const row = mockAdminBuylist.find((r) => r.id === id);
    if (!row) return fail(404, 'NOT_FOUND');
    if (methodOf(id) !== 'store_credit') return fail(409, 'PAYOUT_METHOD_MISMATCH', { payoutMethod: methodOf(id) });
    const current = adminRow(mockAdminBuylistDTO(row)).storeCredit?.netCents;
    if (current !== expectedNetCents) return fail(409, 'PAYOUT_CHANGED', { currentNetCents: current });
    row.status = 'pagada';
    for (const it of row.items) if (it.itemStatus === 'aprobada') it.itemStatus = 'pagada';
    return later(adminRow(mockAdminBuylistDTO({ ...row })));
  },
};

// Centinela PROPIO de este módulo (un literal, no un import): si llegara a un build sin mocks, lo caza `postbuild`. Ver sentinel.ts.
(globalThis as { __thMockBundle?: string }).__thMockBundle = 'th-mock-bundle-sentinel-5c1e';
