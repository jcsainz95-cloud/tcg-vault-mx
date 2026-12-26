/**
 * §ALTA-LOTE — servidor falso de la consulta y la subida por lote, del lado de Playwright: se intercepta la RED
 * (la clave `tcg.mock.altaNet` hace que el simulador de la página salga de verdad), así que una respuesta se puede
 * cortar, y lo confirmado sobrevive a recargar la página. Datos inventados.
 */
import type { Page, Route } from '@playwright/test';

export interface SentItem {
  cardId: string;
  qty: number;
  acquisitionCostCents?: number;
  acquisitionPct?: number;
}
export interface SentBatch {
  batchKey: string;
  items: SentItem[];
}
type Result = Record<string, unknown>;

export type Fault = 'abort-after-commit' | 'gateway-before-commit' | { failItem: (item: SentItem) => boolean } | undefined;

export interface FakeAlta {
  /** Piezas CREADAS en el «inventario»: el número que delata un duplicado. */
  pieces: () => number;
  posts: SentBatch[];
  gets: string[];
  previews: { cardIds: string[]; detail: string }[];
  /** Falla a aplicar en la siguiente petición de subida (una sola vez). */
  faults: Fault[];
}

const HEADERS = { 'access-control-allow-origin': '*' };
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, headers: HEADERS, contentType: 'application/json', body: JSON.stringify(body) });

const PATTERNS = [
  { code: 'poke_ball', label: 'Poke Ball' },
  { code: 'master_ball', label: 'Master Ball' },
];

function versionsOf(cardId: string, money: boolean) {
  const finishLabel: Record<string, string> = { normal: 'non_holo', holofoil: 'holo', reverse_holo: 'reverse_holo' };
  const list: { finish: string; pattern: { code: string; label: string } | null }[] =
    cardId === 'c-eevee'
      ? [{ finish: 'normal', pattern: null }, { finish: 'reverse_holo', pattern: null }, ...PATTERNS.map((pattern) => ({ finish: 'reverse_holo', pattern }))]
      : [{ finish: 'holofoil', pattern: null }];
  return list.flatMap(({ finish, pattern }) =>
    ['en', 'es'].map((language) => ({
      finish,
      finishLabel: finishLabel[finish],
      language,
      stamp: null,
      pattern,
      priceSource: 'own_market',
      unavailableReason: null,
      recentPurchaseDaysAgo: cardId === 'c-blastoise' && language === 'en' ? 4 : null,
      ...(money ? { previewPriceCents: 23400, buySuggestedCents: 11700 } : {}),
    })),
  );
}

export async function fakeAlta(page: Page, opts: { operator?: boolean } = {}): Promise<FakeAlta> {
  const batches = new Map<string, Result>();
  let seq = 0;
  const fake: FakeAlta = { pieces: () => seq, posts: [], gets: [], previews: [], faults: [] };
  let held: SentBatch | null = null;

  const commit = (body: SentBatch, bad: (i: SentItem) => boolean = () => false): Result => {
    const prior = batches.get(body.batchKey);
    if (prior) return { ...prior, idempotentReplay: true };
    const res = {
      batchKey: body.batchKey,
      idempotentReplay: false,
      results: body.items.map((item, index) => {
        if (bad(item)) return { index, ok: false, error: { code: 'CARD_NOT_FOUND', message: 'not found' } };
        const folios = Array.from({ length: item.qty }, () => `INV-${String(++seq).padStart(6, '0')}`);
        return { index, ok: true, folios, inventoryItemIds: folios, published: true, publishedCount: folios.length, unpublishedReason: null };
      }),
    };
    batches.set(body.batchKey, res);
    return res;
  };

  await page.context().addInitScript(
    ([role]) => {
      window.localStorage.setItem('tcg.mock.altaNet', '1');
      window.localStorage.setItem('tcg.role', role);
    },
    [opts.operator ? 'vault_operator' : 'super_admin'],
  );

  // Por CONTEXTO: dos pestañas hablan con el mismo «servidor».
  await page.context().route('**/admin/inventory/items/batch**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...HEADERS, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (url.pathname.endsWith('/batch/preview')) {
      const body = req.postDataJSON() as { cardIds: string[]; detail: string };
      fake.previews.push(body);
      return json(route, 200, {
        aportacionPctDefault: 65,
        notFound: [],
        cards: body.cardIds.map((cardId) => ({ cardId, inStore: 1, ...(body.detail === 'full' ? { versions: versionsOf(cardId, !opts.operator) } : {}) })),
      });
    }
    if (req.method() === 'GET') {
      const key = decodeURIComponent(url.pathname.split('/').pop()!);
      fake.gets.push(key);
      const found = batches.get(key);
      return found ? json(route, 200, { ...found, idempotentReplay: true }) : json(route, 404, { error: { code: 'NOT_FOUND', message: 'nf' } });
    }
    const body = req.postDataJSON() as SentBatch;
    fake.posts.push(body);
    const fault = fake.faults.shift();
    if (held) {
      commit(held); // la petición que «se quedó arriba» confirma tarde
      held = null;
    }
    if (fault === 'abort-after-commit') {
      commit(body);
      return route.abort('connectionreset');
    }
    if (fault === 'gateway-before-commit') {
      held = body;
      return route.fulfill({ status: 502, headers: HEADERS, contentType: 'text/html', body: '<html>Bad gateway</html>' });
    }
    return json(route, 200, commit(body, typeof fault === 'object' ? fault.failItem : undefined));
  });
  return fake;
}
