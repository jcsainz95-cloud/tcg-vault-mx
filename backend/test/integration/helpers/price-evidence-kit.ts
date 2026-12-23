/**
 * price-evidence-kit.ts — utilería de las pruebas de §PRECIO-EVIDENCIA (API_CONTRACT_PRECIO_EVIDENCIA §6). TODO simulado: ni TCGCSV ni PPT
 * se tocan (0 créditos), ni TCGdex. Los números son formas MÍNIMAS con las cifras reales medidas (centavos = dólares × 100); no son respuestas
 * crudas de ningún proveedor (licencia).
 */
import { createHash, randomUUID } from 'crypto';
import { Finish } from '@prisma/client';
import { TestingModuleBuilder } from '@nestjs/testing';
import { PrismaService } from '../../../src/prisma/prisma.service';
import { TcgcsvCatalogClient } from '../../../src/modules/pricing/providers/tcgcsv-singles.provider';
import { PptApiClient, PptDailyLimitError, PptHttpError } from '../../../src/modules/pricing/providers/ppt-api.client';
import { TcgdexBulkProvider } from '../../../src/modules/pricing/providers/tcgdex-bulk.provider';

export interface FeedSub {
  sub: 'Normal' | 'Holofoil' | 'Reverse Holofoil' | '1st Edition Holofoil';
  market: number | null;
  low?: number | null;
  mid?: number | null;
  high?: number | null;
}
export interface FeedItem {
  productId: number;
  name: string;
  number: string;
  subs: FeedSub[];
}

/** TCGCSV simulado: un grupo por set (`pptSetId` numérico = groupId). */
export class FakeTcgcsv {
  groups = new Map<number, FeedItem[]>();
  set(groupId: number, items: FeedItem[]): void {
    this.groups.set(groupId, items);
  }
  async listGroups(): Promise<never[]> {
    return [];
  }
  async getProducts(groupId: number) {
    return (this.groups.get(groupId) ?? []).map((i) => ({ productId: i.productId, name: i.name, number: i.number }));
  }
  async getPrices(groupId: number) {
    const out: { productId: number; subTypeName: string; marketPrice: number | null; lowPrice: number | null; midPrice: number | null; highPrice: number | null }[] = [];
    for (const i of this.groups.get(groupId) ?? [])
      for (const s of i.subs) out.push({ productId: i.productId, subTypeName: s.sub, marketPrice: s.market, lowPrice: s.low ?? null, midPrice: s.mid ?? null, highPrice: s.high ?? null });
    return out;
  }
}

export interface SaleSpec {
  date: string;
  market: number;
  volume: number | null;
}
/** PPT simulado: `ok` contesta con la historia pedida; `500` falla; `429` agota la cuota diaria. Registra cada llamada. */
export class FakePpt {
  calls: { path: string; query: Record<string, string>; opts?: unknown }[] = [];
  mode: 'ok' | '500' | '429' = 'ok';
  /** productId → subtipo → ventas NM. Sin entrada ⇒ el subtipo existe sin historia («0 ventas»). */
  history = new Map<number, Record<string, SaleSpec[]>>();
  limited = false;
  /** Cuántas peticiones llegaron con la llave equivocada (`tcgplayerId`, minúscula): PPT real responde 400. */
  badKey400 = 0;
  remaining: number | null = null;
  apiKey(): string | null {
    return 'test-key-not-a-secret';
  }
  dailyRemaining(): number | null {
    return this.remaining;
  }
  effectiveRemaining(): number | null {
    return this.remaining;
  }
  isDailyLimited(): boolean {
    return this.limited;
  }
  dailyResetsAt(): string | null {
    return null;
  }
  async getJson(path: string, query: Record<string, string>, opts?: unknown) {
    this.calls.push({ path, query, opts });
    if ('tcgplayerId' in query && !('tcgPlayerId' in query)) {
      this.badKey400 += 1;
      throw new PptHttpError(400, 'bad key', 'https://ppt.test');
    }
    if (this.mode === '429') {
      this.limited = true;
      throw new PptDailyLimitError('https://ppt.test', null, 0);
    }
    if (this.mode === '500') throw new PptHttpError(500, 'boom', 'https://ppt.test');
    const id = Number(query['tcgPlayerId']);
    const variants: Record<string, unknown> = {};
    for (const [sub, sales] of Object.entries(this.history.get(id) ?? {})) variants[sub] = { 'Near Mint': { history: sales } };
    return { body: { data: { tcgPlayerId: String(id), priceHistory: { variants } }, metadata: { apiCallsConsumed: { total: 3 } } }, dailyRemaining: null, apiCallsConsumed: 3, url: 'https://ppt.test' };
  }
}

/** Suscripciones del arnés: TCGCSV, PPT y TCGdex simulados (el arnés levanta la app real contra Postgres real). */
export function withFakes(tcgcsv: FakeTcgcsv, ppt: FakePpt): (b: TestingModuleBuilder) => TestingModuleBuilder {
  return (b) =>
    b
      .overrideProvider(TcgcsvCatalogClient)
      .useValue(tcgcsv)
      .overrideProvider(PptApiClient)
      .useValue(ppt)
      .overrideProvider(TcgdexBulkProvider)
      .useValue({ resolveTcgdexSetId: async () => null, fetchSetPrices: async () => [] });
}

let seq = 0;
export interface Fixture {
  setId: string;
  setExternalId: string;
  groupId: number;
  cardIds: string[];
  productIds: number[];
}
export function newFixture(prisma: PrismaService, tag: string): Promise<Fixture> {
  seq += 1;
  const groupId = 700_000 + Math.floor(Math.random() * 200_000);
  return prisma.cardSet
    .create({ data: { externalId: `pe-${tag}-${randomUUID().slice(0, 6)}`, name: `Set Evidencia ${tag} ${seq}`, pptSetId: String(groupId) } })
    .then((s) => ({ setId: s.id, setExternalId: s.externalId, groupId, cardIds: [], productIds: [] }));
}

let nextProduct = 60_000_000 + Math.floor(Math.random() * 1_000_000);
/** Carta + producto TCGplayer local con esos acabados. Devuelve ids. */
export async function addProduct(prisma: PrismaService, fx: Fixture, name: string, finishes: Finish[]): Promise<{ cardId: string; cardProductId: string; productId: number; number: string }> {
  seq += 1;
  nextProduct += 1;
  const number = String(seq);
  const card = await prisma.card.create({
    data: {
      externalId: `pe-${fx.setExternalId}-${seq}`,
      setId: fx.setId,
      name,
      number,
      rarity: 'Rare',
      rarityCanonical: 'Rare',
      imageSmallUrl: `https://images.pokemontcg.io/pe/${seq}.png`,
      availableFinishes: finishes,
    },
  });
  const cp = await prisma.cardProduct.create({ data: { cardId: card.id, tcgplayerProductId: nextProduct, kind: 'set_base', name, finishes } });
  fx.cardIds.push(card.id);
  fx.productIds.push(nextProduct);
  return { cardId: card.id, cardProductId: cp.id, productId: nextProduct, number };
}

/**
 * ⛔ Ningún `.catch` mudo (QA-EF4): si algo no se puede borrar, la suite se pone roja. Primero lo que referencia a la carta con `RESTRICT`
 * (solicitudes de venta incluidas; la solicitud se va solo si todas sus líneas eran de estas cartas).
 */
export async function cleanup(prisma: PrismaService, fx: Fixture[]): Promise<void> {
  const cardIds = fx.flatMap((f) => f.cardIds);
  const setIds = fx.map((f) => f.setId);
  const requests = await prisma.sellRequest.findMany({ where: { items: { some: { cardId: { in: cardIds } } } }, select: { id: true } });
  await prisma.sellRequestItem.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.sellRequest.deleteMany({ where: { id: { in: requests.map((r) => r.id) }, items: { none: {} } } });
  // Piezas propias de los tests (reprecio): sin borrarlas la carta y el set NO se pueden borrar y contaminan a otras suites (p. ej. `precios-auto-pa1`).
  await prisma.listingPrice.deleteMany({ where: { inventoryItem: { cardId: { in: cardIds } } } });
  await prisma.inventoryItem.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.priceEvidence.deleteMany({ where: { cardProduct: { cardId: { in: cardIds } } } });
  await prisma.priceReviewCase.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.priceReference.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.variantPriceOverride.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.cardProduct.deleteMany({ where: { cardId: { in: cardIds } } });
  await prisma.card.deleteMany({ where: { id: { in: cardIds } } });
  await prisma.cardSet.deleteMany({ where: { id: { in: setIds } } });
}

/** Huella de las tablas de precio/venta/cotización de esas cartas (columnas estables; sin ids ni marcas de tiempo). A10. */
export async function hashPriceTables(prisma: PrismaService, cardIds: string[]): Promise<string> {
  const h = createHash('sha256');
  const add = (label: string, rows: unknown): void => {
    h.update(`${label}:${JSON.stringify(rows, (_k, v) => (typeof v === 'bigint' ? Number(v) : v))}\n`);
  };
  add('PriceReference', await prisma.$queryRaw`SELECT "cardId","finish","source","gradeKey","productType","priceUsdCents","priceMxnCents","isManualOverride","capturedDate" FROM "PriceReference" WHERE "cardId" = ANY(${cardIds}::text[]) ORDER BY "cardId","finish","source","capturedDate"`);
  add('PriceReviewCase', await prisma.$queryRaw`SELECT "cardId","finish","status","proposedMxnCents","baselineMxnCents" FROM "PriceReviewCase" WHERE "cardId" = ANY(${cardIds}::text[]) ORDER BY "cardId","finish","createdAt"`);
  add('PendingPriceEntry', await prisma.$queryRaw`SELECT "cardId","finish" FROM "PendingPriceEntry" WHERE "cardId" = ANY(${cardIds}::text[]) ORDER BY "cardId","finish"`);
  add('VariantPriceOverride', await prisma.$queryRaw`SELECT "cardId","finish" FROM "VariantPriceOverride" WHERE "cardId" = ANY(${cardIds}::text[]) ORDER BY "cardId","finish"`);
  add('InventoryItem', await prisma.$queryRaw`SELECT "cardId","finish","status","listPriceCents" FROM "InventoryItem" WHERE "cardId" = ANY(${cardIds}::text[]) ORDER BY "folio"`);
  add('ListingPrice', await prisma.$queryRaw`SELECT lp."variantKey",lp."status",lp."unitPriceCents",lp."listPriceCents",lp."referenceMxnCents" FROM "ListingPrice" lp JOIN "InventoryItem" i ON i.id = lp."inventoryItemId" WHERE i."cardId" = ANY(${cardIds}::text[]) ORDER BY i."folio"`);
  add('SellRequestItem', await prisma.$queryRaw`SELECT count(*)::int AS n FROM "SellRequestItem" s WHERE s."cardId" = ANY(${cardIds}::text[])`);
  add('SellRequest', await prisma.$queryRaw`SELECT count(*)::int AS n FROM "SellRequest"`);
  add('ConfigSetting', await prisma.$queryRaw`SELECT "key","valueJson" FROM "ConfigSetting" WHERE "key" NOT LIKE 'price_evidence%' AND "key" NOT LIKE 'thin_market%' AND "key" NOT LIKE 'ppt_evidence%' AND "key" NOT LIKE 'listing_price%' ORDER BY "key"`);
  add('CardProduct', await prisma.$queryRaw`SELECT "id","finishes" FROM "CardProduct" WHERE "cardId" = ANY(${cardIds}::text[]) ORDER BY "id"`);
  return h.digest('hex');
}
