/**
 * Mocks de §FOTO (solo con `NEXT_PUBLIC_USE_MOCKS=true`; backend construye en paralelo). Reproducen la FORMA del
 * contrato, incluida la regla de roles (FT-A1): el operador no recibe `prefill` ni `trace`. El «servidor» falso
 * responde por orden de llegada: matched → choose → retake → not_found, y por pista: código de barras ⇒ sellado,
 * `kindHint=slab` ⇒ slab. Sin red (`navigator.onLine=false`) falla como un `fetch` real.
 */
import type { BatchCreateInventoryResponse } from '@/types/contract';
import { ApiClientError } from '@/lib/api-client';
import { findVersion } from '@/lib/photo/versions';
import { mockAnchorCents, mockNoAnchor } from '@/lib/mock/evidence-knobs';
import type {
  ConfirmPhotoInput,
  PhotoCandidate,
  PhotoCandidateVersion,
  PhotoQuoteRequest,
  PhotoQuoteResponse,
  PhotoRecognizeResponse,
  PhotoSettings,
  PhotoStock,
  PhotoUsageResponse,
  RecognizeInput,
} from './photo';

function isSuperAdmin(): boolean {
  if (typeof window === 'undefined') return true;
  return (window.localStorage.getItem('tcg.role') ?? 'super_admin') === 'super_admin';
}

async function wire(ms = 250): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new TypeError('Failed to fetch');
  await new Promise((r) => setTimeout(r, ms));
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new TypeError('Failed to fetch');
}

const IMG = '/icon.png';

/** §BALL: Noctowl PRE 78 con tres versiones de patrón (e2e/capturas con `localStorage['tcg.mock.pattern']='1'`; sin eso, todo igual que antes). */
const PATTERNS = [
  { code: 'poke_ball', label: 'Poke Ball Pattern', cardProductId: 109 },
  { code: 'master_ball', label: 'Master Ball Pattern', cardProductId: 111 },
  { code: 'energy_symbol', label: 'Energy Symbol Pattern', cardProductId: 113 },
];
/** Mercado fijo por producto de patrón (el servidor real lo calcula; el cotizador manda `cardProductId`, nunca `pattern`). */
const PATTERN_MARKET_BY_PRODUCT: Record<number, number> = { 109: 8220, 111: 31000, 113: 5400 };
const NOCTOWL: PhotoCandidate = {
  rank: 1, kind: 'single', cardId: 'mock-noctowl', name: 'Noctowl', setName: 'Prismatic Evolutions', setCode: 'PRE', number: '078',
  language: 'en', finish: 'reverse_holo', stampType: null, imageUrl: IMG, confidence: 95, patternOptions: PATTERNS, reverseNormal: true,
};
function patternMode(): boolean {
  return typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.pattern') === '1';
}

const UMBREON: PhotoCandidate = {
  rank: 1, kind: 'single', cardId: 'mock-umbreon', name: 'Umbreon ex', setName: 'Prismatic Evolutions', setCode: 'PRE', number: '161',
  language: 'en', finish: 'holofoil', stampType: null, imageUrl: IMG, confidence: 93,
};
const PIKACHU = (rank: number, setName: string, setCode: string, number: string, finish: PhotoCandidate['finish']): PhotoCandidate => ({
  rank, kind: 'single', cardId: `mock-pikachu-${rank}`, name: 'Pikachu', setName, setCode, number, language: 'en', finish, stampType: null,
  imageUrl: IMG, confidence: 70 - rank * 4,
});
const SLAB: PhotoCandidate = {
  rank: 1, kind: 'slab', cardId: 'mock-charizard', cert: '84051234', name: 'Charizard', setName: 'Base Set', setCode: 'BS', number: '4',
  language: 'en', finish: 'holofoil', stampType: null, imageUrl: IMG, confidence: 98, gradingCompany: 'PSA', gradeValue: '9',
};
const SEALED: PhotoCandidate = {
  rank: 1, kind: 'sealed', sealedProductId: 'mock-etb', name: 'Elite Trainer Box', setName: 'Scarlet & Violet 151', setCode: 'MEW', number: '',
  language: 'en', finish: 'normal', stampType: null, imageUrl: IMG, confidence: 99,
};

let counter = 0;

/** §FOTO-STOCK: existencias fijas de fixture. `localStorage['tcg.mock.stock']='null'` simula el conteo caído (`stock:null`); `'full'` deja Umbreon en 10. */
let mockCap = 10;
let mockOpen = 3;
const STOCK_BY_CARD: Record<string, PhotoStock['byVersion']> = {
  'mock-umbreon': [
    { language: 'es', stampType: null, finish: 'holofoil', cardProductId: null, count: 5 },
    { language: 'en', stampType: null, finish: 'holofoil', cardProductId: null, count: 3 },
  ],
  'mock-noctowl': [
    { language: 'en', stampType: null, finish: 'reverse_holo', cardProductId: 109, count: 1 },
    { language: 'en', stampType: null, finish: 'reverse_holo', cardProductId: null, count: 1 },
  ],
};
function stockOf(cardId: string | undefined): PhotoStock | null {
  if (typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.stock') === 'null') return null;
  // `'full'`: Umbreon ya está en el tope (10) para ver el aviso del cotizador.
  const full = typeof window !== 'undefined' && window.localStorage.getItem('tcg.mock.stock') === 'full' && cardId === 'mock-umbreon';
  const byVersion = full ? [{ ...STOCK_BY_CARD['mock-umbreon'][0], count: 6 }, { ...STOCK_BY_CARD['mock-umbreon'][1], count: 4 }] : (cardId && STOCK_BY_CARD[cardId]) || [];
  return { total: byVersion.reduce((n, v) => n + v.count, 0), cap: mockCap, byVersion };
}

function withPrefill(c: PhotoCandidate, mode: RecognizeInput['mode']): PhotoCandidate {
  const sa = isSuperAdmin();
  const alta = mode === 'alta';
  const market = c.kind === 'sealed' ? 120000 : c.kind === 'slab' ? 450000 : 100000;
  // §CONSOLAS-ANCLA: sin precio comprobado el servidor manda `buy:null`; con él por debajo del mercado, 70 % del menor.
  const noAnchor = mockNoAnchor(c.cardId);
  const cap = c.cardId ? mockAnchorCents(c.cardId, market) : null;
  const out: PhotoCandidate = alta && sa ? { ...c, prefill: { marketCents: market, buySuggestedCents: noAnchor ? null : Math.round((cap ?? market) * 0.7) } } : { ...c };
  if (c.kind === 'single') {
    // Cifras fijas de fixture (el servidor real las calcula): es vale distinto; es·liga 750/525; es·reverse sin mercado.
    // El operador recibe las mismas filas SIN cifras (FT-3); §FOTO-STOCK: `versions` viaja también en el cotizador, solo con conteos.
    const rows: PhotoCandidateVersion[] = [
      { language: 'en', stampType: null, finish: c.finish, marketCents: market, buySuggestedCents: 70000 },
      { language: 'es', stampType: null, finish: c.finish, marketCents: 60000, buySuggestedCents: 42000 },
      { language: 'es', stampType: 'league', finish: c.finish, cardProductId: 9, marketCents: 75000, buySuggestedCents: 52500 },
      { language: 'en', stampType: null, finish: 'reverse_holo', marketCents: null, buySuggestedCents: null },
    ];
    if (c.patternOptions) {
      for (const { cardProductId, ...p } of c.patternOptions) {
        const m = PATTERN_MARKET_BY_PRODUCT[cardProductId] ?? null;
        rows.push({ language: 'en', stampType: null, finish: 'reverse_holo', cardProductId, pattern: p, marketCents: m, buySuggestedCents: Math.round((m ?? 0) * 0.7) });
      }
    }
    const stock = stockOf(c.cardId);
    const counted = rows.map((r) => ({
      ...r,
      stockCount: (stock?.byVersion ?? []).filter((b) => b.language === r.language && b.finish === r.finish && (b.cardProductId ?? undefined) === r.cardProductId).reduce((n, b) => n + b.count, 0),
    }));
    const money = noAnchor ? counted.map((r) => ({ ...r, buySuggestedCents: null })) : counted;
    out.versions = alta && sa ? money : counted.map(({ marketCents: _m, buySuggestedCents: _b, ...rest }) => rest);
    out.stock = stock;
  }
  return out;
}

export async function mockRecognize(input: RecognizeInput): Promise<PhotoRecognizeResponse> {
  await wire(400);
  const shotId = `shot-${input.clientShotId.slice(0, 8)}`;
  const read = { name: 'Umbreon ex', number: '161', printedTotal: 131, setHint: 'PRE', language: 'en', finish: 'holo', stamp: 'none', confidence: 90 };
  if (input.barcode || input.kindHint === 'sealed') {
    return { shotId, status: 'matched', kind: 'sealed', source: input.barcode ? 'barcode' : 'ai', read: null, candidates: [withPrefill(SEALED, input.mode)] };
  }
  if (input.kindHint === 'slab') {
    return { shotId, status: 'matched', kind: 'slab', source: 'psa_cert', read: null, candidates: [withPrefill(SLAB, input.mode)] };
  }
  if (patternMode()) return { shotId, status: 'matched', kind: 'single', source: 'printed_number', read: { ...read, name: 'Noctowl', number: '78', finish: 'reverse' }, candidates: [withPrefill(NOCTOWL, input.mode)] };
  const n = counter % 4;
  counter += 1;
  if (n === 0) return { shotId, status: 'matched', kind: 'single', source: 'printed_number', read, candidates: [withPrefill(UMBREON, input.mode)] };
  if (n === 1) {
    return {
      shotId, status: 'choose', kind: 'single', source: 'ai', read: { ...read, name: 'Pikachu', number: '25' },
      candidates: [
        withPrefill(PIKACHU(1, 'Celebrations', 'CEL', '005', 'holofoil'), input.mode),
        withPrefill(PIKACHU(2, 'Base Set', 'BS', '58', 'normal'), input.mode),
        withPrefill(PIKACHU(3, 'Scarlet & Violet 151', 'MEW', '025', 'reverse_holo'), input.mode),
      ],
    };
  }
  if (n === 2) return { shotId, status: 'retake', kind: 'single', source: 'ai', read: null, candidates: [], retakeReason: 'blur' };
  return { shotId, status: 'not_found', kind: 'single', source: 'ai', read: null, candidates: [] };
}

/** Ejemplo del contrato (FT-10): mercado 100 000, español −15 %, ajustado 85 000, curva 70 % ⇒ 59 500. */
export async function mockQuote(req: PhotoQuoteRequest): Promise<PhotoQuoteResponse> {
  await wire(200);
  if (req.cardId === 'mock-pending') return { status: 'pending_price', offerCents: null };
  if (req.sealedProductId || req.kind === 'sealed') return { status: 'no_offer', offerCents: null, reason: 'not_bought' };
  // El servidor real identifica el patrón por `cardProductId`; ausente = reverse normal (§BALL-2).
  const patternMarket = req.cardProductId !== undefined ? PATTERN_MARKET_BY_PRODUCT[req.cardProductId] : undefined;
  const market = patternMarket ?? (req.kind === 'slab' ? 450000 : 100000);
  const penalty = req.language === 'es' ? Math.round(market * 0.15) : 0;
  const adjusted = market - penalty;
  const offer = Math.round(adjusted * 0.7);
  const out: PhotoQuoteResponse = { status: 'offer', offerCents: offer };
  if (isSuperAdmin()) {
    out.trace = {
      marketMxnCents: market, languagePenalty: { pct: req.language === 'es' ? 15 : 0, cents: -penalty || 0 },
      adjustedMarketCents: adjusted, curvePct: 70, finalOfferCents: offer,
    };
  }
  return out;
}

export async function mockUsage(): Promise<PhotoUsageResponse> {
  await wire(150);
  if (!isSuperAdmin()) throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
  const days = Array.from({ length: 5 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 11, 11 - i));
    return {
      date: d.toISOString().slice(0, 10), shots: 40 + i * 3, aiCalls: 30 + i, byKind: { single: 38 + i, slab: 1, sealed: 1 },
      byStatus: { matched: 25, choose: 8, retake: 4, not_found: 3 }, tokensIn: 52000 + i * 1000, tokensOut: 6000, costCentsMxn: 180 + i * 10, costUnknown: false,
    };
  });
  return {
    aiEnabled: true, days,
    total: { shots: days.reduce((n, d) => n + d.shots, 0), aiCalls: days.reduce((n, d) => n + d.aiCalls, 0), tokensIn: days.reduce((n, d) => n + d.tokensIn, 0), tokensOut: days.reduce((n, d) => n + d.tokensOut, 0), costCentsMxn: days.reduce((n, d) => n + d.costCentsMxn, 0), costUnknown: false },
    capUser: 300, capGlobal: 1000,
    costAlert: { thresholdCents: 10000, todayCostCents: 180, active: false },
  };
}

const applied = new Set<string>();
let folio = 5000;

export async function mockConfirm(i: ConfirmPhotoInput): Promise<BatchCreateInventoryResponse & { alreadyApplied?: boolean }> {
  await wire(300);
  if (i.finish === 'reverse_holo' && i.candidate.patternOptions?.length && i.pattern === undefined) {
    return { batchKey: i.clientShotId, idempotentReplay: false, alreadyApplied: false, summary: { requested: 1, createdItems: 0, failedLines: 1 }, results: [{ index: 0, ok: false, error: { code: 'PATTERN_CHOICE_REQUIRED', message: 'Pattern choice required' } }] } as BatchCreateInventoryResponse;
  }
  if (mockNoAnchor(i.candidate.cardId) && (!isSuperAdmin() || i.costCents === undefined)) {
    throw new ApiClientError(422, { code: 'PHOTO_MARKET_UNAVAILABLE', message: 'No verified price', details: { reason: 'no_verified_price' } });
  }
  const anchor = i.candidate.cardId ? mockAnchorCents(i.candidate.cardId, findVersion(i.candidate, i)?.marketCents ?? null) : null;
  if (anchor != null && i.costCents !== undefined && i.costCents > anchor && !i.confirmAboveMarket) {
    throw new ApiClientError(400, { code: 'COST_ABOVE_MARKET', message: 'Cost above verified price', details: { marketCents: anchor, reason: 'above_verified_price' } });
  }
  const again = applied.has(i.clientShotId);
  applied.add(i.clientShotId);
  // El 70 % de la versión elegida (idioma + liga + acabado) sale de la fila del fixture; solo el súper-admin lo recibe.
  const row = isSuperAdmin() ? findVersion(i.candidate, i) : undefined;
  const cost = i.costCents ?? row?.buySuggestedCents ?? undefined;
  const folios = Array.from({ length: i.quantity }, () => `INV-${String((folio += 1)).padStart(6, '0')}`);
  return {
    batchKey: i.clientShotId, idempotentReplay: again, alreadyApplied: again,
    summary: { requested: 1, createdItems: again ? 0 : i.quantity, failedLines: 0 },
    results: [{ index: 0, ok: true, folios, inventoryItemIds: folios.map((f) => `id-${f}`), ...(cost !== undefined ? { acquisitionCostCents: cost } : {}), ...(again ? {} : { published: !(i.candidate.kind === 'slab' && !i.certNumber) }) }],
  };
}

export async function mockGetSettings(): Promise<PhotoSettings> {
  await wire(150);
  if (!isSuperAdmin()) throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
  return { photo_max_copies_per_card: mockCap, buylist_max_open_requests: mockOpen, photo_daily_cap_user: 300, photo_daily_cap_global: 1000 };
}

export async function mockPatchSettings(body: { photo_max_copies_per_card?: number; buylist_max_open_requests?: number }): Promise<PhotoSettings> {
  await wire(150);
  if (!isSuperAdmin()) throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
  const bad = (field: string) => new ApiClientError(400, { code: 'VALIDATION_ERROR', message: 'invalid', details: { fields: [{ field, message: 'range' }] } });
  const v = body.photo_max_copies_per_card;
  if (v !== undefined && (!Number.isInteger(v) || v < 1 || v > 1000)) throw bad('photo_max_copies_per_card');
  const o = body.buylist_max_open_requests;
  if (o !== undefined && (!Number.isInteger(o) || o < 1 || o > 20)) throw bad('buylist_max_open_requests');
  if (v !== undefined) mockCap = v;
  if (o !== undefined) mockOpen = o;
  return mockGetSettings();
}
