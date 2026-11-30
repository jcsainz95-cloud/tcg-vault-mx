import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { FxService } from '../src/modules/pricing/fx.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { BuylistService } from '../src/modules/buylist/buylist.service';
import { UsersService } from '../src/modules/users/users.service';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { StripeService } from '../src/modules/payments/stripe.service';
import { ConfigService } from '@nestjs/config';
import { ivaDialsStub } from './helpers/iva-dials';
import {
  BUY_PREMIUM_FLOOR_POLICY,
  DEFAULT_PRICING_CURVE,
  DEFAULT_SALE_PREMIUM_FLOOR_POLICY,
  PremiumFloorPolicy,
  premiumFloorGuard,
  resolvePendingReason,
} from '../src/common/pricing-curve';

/**
 * E4 (ARCHITECTURE §4.36.5) — GUARDARRAÍL: la rareza sale del PRICING y entra a la VALIDACIÓN.
 *
 * Sustituye al invariante `premium ⇒ pct` de §4.33d, que con la curva queda sin sentido. Sin él, un
 * dato de mercado malo en una carta cara la vendería al piso — la pérdida IRREVERSIBLE que §N.0 manda
 * evitar. Cubre:
 *  - el predicado y el veredicto puros (§4.36.5b), incluida la simetría de los DOS ejes;
 *  - el CICLO COMPLETO: escalar ⇒ inyectar `PriceReference` ⇒ re-resolver ⇒ entrada `resolved` +
 *    pieza publicable, SIN intervención manual (§4.36.5c — comportamiento NUEVO: hasta v1.44 la cola
 *    solo se vaciaba con el override manual);
 *  - la razón (`no_market` vs `premium_at_floor`), que es lo que hace TRIABLE la cola;
 *  - que NO dispara con override ni bounty (decisiones deliberadas del admin).
 */

const CHASE = 'Special Illustration Rare'; // premium en el catálogo canónico (el seed v1.80.8.5 NO la publica)
const BULK = 'Common'; // NO premium
// v1.80.8.5 (`M2-PF`): el guardarraíl se parametriza por la política. `NONE` conserva la aserción
// original (retener toda premium en el piso); `SEED` es el valor sin fila del dial de VENTA.
const NONE: PremiumFloorPolicy = { mode: 'none', rarities: [] };
const SEED = DEFAULT_SALE_PREMIUM_FLOOR_POLICY;

describe('E4 — veredicto puro (§4.36.5)', () => {
  it('premium + floor ⇒ premium_at_floor en los DOS ejes (pagar de menos = vender de menos)', () => {
    // Con la política de COMPRA (constante) y con `none`: la aserción original. Con el seed de VENTA,
    // una SIR sigue retenida (no está en la lista).
    for (const policy of [NONE, BUY_PREMIUM_FLOOR_POLICY, SEED]) {
      expect(premiumFloorGuard(CHASE, 'floor', policy)).toBe('premium_at_floor');
      expect(resolvePendingReason('floor', CHASE, policy)).toBe('premium_at_floor');
    }
  });

  it('NO premium en el piso ⇒ se publica (una Common al piso es legítima)', () => {
    for (const policy of [NONE, SEED]) expect(resolvePendingReason('floor', BULK, policy)).toBeNull();
  });

  it('sin mercado ⇒ no_market para CUALQUIER rareza (el piso NO gana)', () => {
    for (const policy of [NONE, SEED]) {
      expect(resolvePendingReason('pending', BULK, policy)).toBe('no_market');
      expect(resolvePendingReason('pending', CHASE, policy)).toBe('no_market');
    }
  });

  it('override y bounty NUNCA disparan el guardarraíl (§4.36.6)', () => {
    for (const policy of [NONE, SEED]) {
      expect(resolvePendingReason('override', CHASE, policy)).toBeNull();
      expect(resolvePendingReason('bounty', CHASE, policy)).toBeNull();
    }
  });

  it('market ⇒ se publica', () => {
    for (const policy of [NONE, SEED]) expect(resolvePendingReason('market', CHASE, policy)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// CICLO COMPLETO sobre el eje de VENTA (publicación) con PricingService REAL.
// ---------------------------------------------------------------------------

interface PendingRow {
  id: string;
  cardId: string;
  productType: string;
  gradeKey: string;
  finish: string;
  cardProductId: number | null;
  sealedProductId: string | null;
  context: string;
  status: string;
  reason: string | null;
  resolvedAt: Date | null;
}

function harness(rarity: string | null) {
  const item = {
    id: 'it-1',
    cardId: 'c1',
    productType: 'raw',
    rawCondition: 'NM',
    sealedSubtype: null,
    gradingCompany: null,
    gradeValue: null,
    certNumber: null,
    finish: 'normal',
    ownerType: 'platform',
    status: 'in_stock',
    listPriceCents: null,
    tcgplayerProductId: null,
    folio: 'INV-1',
    card: { id: 'c1', rarity, rarityCanonical: rarity, setId: 's1', name: 'X', number: '1' },
  };
  const pendingStore: PendingRow[] = [];
  let pendSeq = 0;
  /** Referencia de mercado inyectable — simula lo que escribe el barrido `price-ingest`. */
  const market: { cents: number | null } = { cents: null };

  const matchKey = (e: PendingRow, w: Record<string, unknown>) =>
    e.cardId === w.cardId &&
    e.productType === w.productType &&
    e.gradeKey === w.gradeKey &&
    e.finish === w.finish &&
    e.status === w.status;

  const prisma = {
    $executeRaw: jest.fn(async () => 0), // §BUYLIST-ES §4.5: candado por llave de la cola
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
    inventoryItem: {
      findMany: jest.fn(async () => [item]),
      updateMany: jest.fn(async ({ where, data }: { where: { id: string; status: { in: string[] } }; data: Record<string, unknown> }) => {
        if (item.id === where.id && where.status.in.includes(item.status)) {
          Object.assign(item, data);
          return { count: 1 };
        }
        return { count: 0 };
      }),
    },
    variantPriceOverride: { findMany: jest.fn(async () => []) },
    pendingPriceEntry: {
      findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
        pendingStore.find((e) => matchKey(e, where)) ?? null,
      ),
      create: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `pend-${++pendSeq}`,
          resolvedAt: null,
          reason: null,
          cardProductId: null,
          sealedProductId: null,
          ...data,
        } as PendingRow;
        pendingStore.push(row);
        return row;
      }),
      update: jest.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = pendingStore.find((e) => e.id === where.id);
        if (row) Object.assign(row, data);
        return row;
      }),
      updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        let count = 0;
        for (const e of pendingStore) {
          if (matchKey(e, where)) {
            Object.assign(e, data);
            count++;
          }
        }
        return { count };
      }),
    },
    priceReference: { findMany: jest.fn(async () => []) },
  } as unknown as PrismaService;

  const settings = { ...ivaDialsStub(), getNumber: jest.fn(async () => 70), getRaw: jest.fn(async () => null) } as unknown as SettingsService;
  const pricing = new PricingService(prisma, settings, {} as FxService, {} as never, {} as never, {} as never);
  jest.spyOn(pricing, 'loadPricingCurve').mockResolvedValue(DEFAULT_PRICING_CURVE);
  // v1.80.8.5 (`M2-PF`): el dial de VENTA en su seed (sin fila). Las chases de este ciclo son SIR ⇒
  // retenidas igual que antes.
  jest.spyOn(pricing, 'loadSalePremiumFloorPolicy').mockResolvedValue(DEFAULT_SALE_PREMIUM_FLOOR_POLICY);
  jest.spyOn(pricing, 'loadSealedSpreads').mockResolvedValue({
    spreadPctBySubtype: {},
    fallbackPct: 25,
    sourceOn: false,
  });
  jest.spyOn(pricing, 'saleRetentionFor').mockResolvedValue(new Map()); // §PISO-COSTO F0: el cuerpo único lee la retención del candado
  // El lote de referencias devuelve lo que el "barrido" haya escrito hasta el momento.
  jest.spyOn(pricing, 'getReferencesBatch').mockImplementation(async (keys) => {
    const m = new Map<string, { status: 'priced' | 'pending'; referenceMxnCents?: number }>();
    if (market.cents != null) {
      for (const k of keys) {
        m.set(`${k.cardId}|${k.productType}|${k.gradeKey}|${k.finish}`, {
          status: 'priced',
          referenceMxnCents: market.cents,
        });
      }
    }
    return m as never;
  });
  const inventory = new InventoryService(prisma, pricing, settings);
  const publish = () => inventory.bulkPublish({ items: [{ inventoryItemId: 'it-1' }] } as never, 'admin');
  return { item, pendingStore, market, publish, pricing };
}

describe('E4 — ciclo completo de la cola (§4.36.5c): escalar ⇒ mercado real ⇒ cerrar SOLA', () => {
  it('chase SIN mercado ⇒ no publica, escala con reason="no_market"', async () => {
    const h = harness(CHASE);
    const res = await h.publish();
    expect(res.results[0]).toMatchObject({ ok: false, error: { code: 'PRICE_PENDING' } });
    expect(h.item.status).toBe('in_stock');
    expect(h.pendingStore).toHaveLength(1);
    expect(h.pendingStore[0]).toMatchObject({ status: 'open', reason: 'no_market', context: 'inventory' });
  });

  it('chase con mercado ABSURDO (aterriza en el piso) ⇒ el GUARDARRAÍL bloquea y la razón CAMBIA', async () => {
    const h = harness(CHASE);
    await h.publish(); // no_market
    // El barrido escribe un dato malo: $1 de mercado en una Special Illustration Rare.
    h.market.cents = 100;
    const res = await h.publish();
    expect(res.results[0]).toMatchObject({ ok: false, error: { code: 'PRICE_PENDING' } });
    expect((res.results[0] as { error: { message: string } }).error.message).toMatch(
      /Premium rarity resolved to the floor/,
    );
    expect(h.item.status).toBe('in_stock');
    // La MISMA entrada (dedupe por clave), con la razón ACTUALIZADA: la cola refleja el problema
    // VIGENTE, que es lo que la hace triable.
    expect(h.pendingStore).toHaveLength(1);
    expect(h.pendingStore[0]).toMatchObject({ status: 'open', reason: 'premium_at_floor' });
  });

  it('el siguiente barrido escribe mercado REAL ⇒ publica y la entrada se cierra SOLA', async () => {
    const h = harness(CHASE);
    await h.publish();
    h.market.cents = 100;
    await h.publish();
    expect(h.pendingStore[0].status).toBe('open');

    // price-ingest corrige el dato: $500 de mercado.
    h.market.cents = 50000;
    const res = await h.publish();

    expect(res.results[0]).toMatchObject({ ok: true, salePriceCents: 57500 }); // $500 × 1.15
    expect(h.item.status).toBe('listed');
    // SALIDA SIMÉTRICA, sin intervención manual.
    expect(h.pendingStore[0].status).toBe('resolved');
    expect(h.pendingStore[0].resolvedAt).toBeInstanceOf(Date);
  });

  it('una NO premium en el piso SÍ se publica (el guardarraíl no es un piso por rareza)', async () => {
    const h = harness(BULK);
    h.market.cents = 100; // $1 de mercado ⇒ $1.60 ⇒ gana el piso $25 ⇒ redondeo ⇒ $25
    const res = await h.publish();
    expect(res.results[0]).toMatchObject({ ok: true, salePriceCents: 2500 });
    expect(h.item.status).toBe('listed');
    expect(h.pendingStore).toHaveLength(0);
  });

  it('rareza SIN clasificar (null) no dispara el guardarraíl', async () => {
    const h = harness(null);
    h.market.cents = 100;
    const res = await h.publish();
    expect(res.results[0].ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Efecto en las superficies de lectura y de cobro.
// ---------------------------------------------------------------------------

function listingHarness(rarity: string | null, referenceMxnCents: number | null) {
  const pricing = {
    loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
    // v1.80.8.5 (`M2-PF`): el dial de VENTA en su seed; CHASE (SIR) sigue retenida.
    loadSalePremiumFloorPolicy: jest.fn(async () => DEFAULT_SALE_PREMIUM_FLOOR_POLICY),
    // v2.1.1 (§4.36.5b): el seam de VENTA devuelve una DECISIÓN (monto + veredicto). El mock usa
    // el CUERPO REAL (`PricingService.prototype`): es puro y no toca `this`, así que el test no
    // puede divergir de producción ni reimplementar la matemática.
    decideSalePrice: jest.fn(PricingService.prototype.decideSalePrice),
    // v1.114 (§DYN.5.9): sin caso de revisión vigente ⇒ la entrada del cuerpo de venta no cambia.
    saleRetentionFor: jest.fn(async () => new Map()),
    gradeKeyFor: jest.fn(() => 'raw:NM'),
    tryGradeKeyFor: jest.fn(() => 'raw:NM'),
    getReference: jest.fn(async () =>
      referenceMxnCents == null ? { status: 'pending' } : { status: 'priced', referenceMxnCents },
    ),
    // v2.1.1: el seam single delega en `decideSalePrice` y en `loadPricingCurve` del propio mock;
    // se usa el CUERPO REAL para que el test no reimplemente la precedencia de venta.
    computeSalePriceForItem: jest.fn(PricingService.prototype.computeSalePriceForItem),
    getVariantOverride: jest.fn(async () => null),
    getVariantOverridesBatch: jest.fn(async () => new Map()),
    settlePendingForVariant: jest.fn(async () => undefined),
  } as unknown as PricingService;
  const item = {
    id: 'i1',
    cardId: 'c1',
    productType: 'raw',
    rawCondition: 'NM',
    sealedSubtype: null,
    gradingCompany: null,
    gradeValue: null,
    certNumber: null,
    status: 'listed',
    finish: 'normal',
    ownerType: 'platform',
    folio: 'INV-1',
    listPriceCents: null,
    createdAt: new Date('2026-08-01'),
    card: {
      id: 'c1',
      externalId: 'x',
      name: 'N',
      number: '1',
      rarity,
      supertype: 'Pokémon',
      subtypes: [],
      setId: 's',
      imageSmallUrl: null,
      imageLargeUrl: null,
      availableFinishes: ['normal'],
      set: { id: 's', name: 'Set' },
    },
  };
  return { pricing, item };
}

describe('E4 — efecto del guardarraíl en Compra y en el checkout', () => {
  it('la ficha NO publica una chase en el piso: sellable=false y priceBasis="pending"', async () => {
    const { pricing, item } = listingHarness(CHASE, 100);
    const dto = await new CatalogService({} as PrismaService, pricing, ivaDialsStub() as never).toListingDTO(item as never);
    expect(dto.sellable).toBe(false);
    expect(dto.displayPriceCents).toBeUndefined();
    expect(dto.priceBasis).toBe('pending');
    // v2.1.9 (D2): la frase que estaba aquí («la referencia sigue viajando porque el DTO alimenta
    // superficies admin») quedó DEROGADA — `toPublicPriceInfo` ya recortaba por superficie, así que
    // la premisa era falsa. Con `priceBasis='pending'` el número NO viaja en superficie pública.
    expect(dto.referenceValue).toEqual({ status: 'priced' });
  });

  it('la misma carta con mercado REAL sí se publica', async () => {
    const { pricing, item } = listingHarness(CHASE, 50000);
    const dto = await new CatalogService({} as PrismaService, pricing, ivaDialsStub() as never).toListingDTO(item as never);
    expect(dto.sellable).toBe(true);
    expect(dto.displayPriceCents).toBe(66700); // `P` de `L = 57500`
    expect(dto.priceBasis).toBe('market');
  });

  it('el checkout tampoco la cobra (cierra la puerta de atrás por inventoryItemId)', async () => {
    const { pricing, item } = listingHarness(CHASE, 100);
    const prisma = { inventoryItem: { findMany: jest.fn(async () => [item]) } } as unknown as PrismaService;
    const settings = {
      getNumber: jest.fn(async () => 16),
      getStripeFee: jest.fn(async () => ({ stripePct: 0.036, stripeFixedCents: 300, stripeFeeIvaPct: 0.16 })),
      // ⭐ D56: los dos diales que derivan `P` (§4.44.b). Neutro = el arranque del sistema.
      ...ivaDialsStub(),
    } as unknown as SettingsService;
    const orders = new OrdersService(prisma, pricing, settings, {} as StripeService, {} as CatalogService);
    await expect(orders.quote(['i1'])).rejects.toMatchObject({ code: 'PRICE_PENDING' });
  });
});

describe('E4 — guardarraíl del eje de COMPRA (§4.36.5, simetría money-safe)', () => {
  function buylistFor(rarity: string, referenceMxnCents: number | null, override?: Record<string, unknown>) {
    const prisma = {
      card: {
        findUnique: jest.fn(async () => ({ id: 'c1', rarity, availableFinishes: ['normal'] })),
        // v2.1.1: `createRequest` carga las cartas EN LOTE (mata el N+1 que hacía un
        // `findUnique` por ítem). El mock delega en el MISMO `findUnique` del fixture
        // (`this` = este objeto `card`), para no duplicar datos ni criterios.
        findMany: jest.fn(async function (this: any, args: any) {
          const ids: string[] = args?.where?.id?.in ?? [];
          const rows = await Promise.all(ids.map((id) => this.findUnique({ where: { id } })));
          return rows.filter(Boolean);
        }),
      },
    } as unknown as PrismaService;
    const pricing = {
      loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
      // v2.1.1 (§4.36.5b): el seam de VENTA devuelve una DECISIÓN (monto + veredicto). El mock usa
      // el CUERPO REAL (`PricingService.prototype`): es puro y no toca `this`, así que el test no
      // puede divergir de producción ni reimplementar la matemática.
      decideSalePrice: jest.fn(PricingService.prototype.decideSalePrice),
      // v1.114 (§DYN.5.9): sin caso de revisión vigente ⇒ la entrada del cuerpo de venta no cambia.
      saleRetentionFor: jest.fn(async () => new Map()),
      gradeKeyFor: jest.fn(() => 'raw:NM'),
      tryGradeKeyFor: jest.fn(() => 'raw:NM'),
      getReference: jest.fn(async () =>
        referenceMxnCents == null ? { status: 'pending' } : { status: 'priced', referenceMxnCents },
      ),
      getVariantOverride: jest.fn(async () => override ?? null),
      getVariantOverridesBatch: jest.fn(async () => new Map()),
      escalatePending: jest.fn(),
      settlePendingForVariant: jest.fn(async () => undefined),
    } as unknown as PricingService;
    const settings = { getRaw: jest.fn(), getNumber: jest.fn(async () => 0) } as unknown as SettingsService;
    return {
      svc: new BuylistService(
        prisma,
        pricing,
        settings,
        {} as UsersService,
        new PiiCryptoService(new ConfigService({})),
      ),
      pricing,
    };
  }

  it('una chase que aterriza en el BIN NO se cotiza: precio_pendiente (no se ofrece $1)', async () => {
    const { svc } = buylistFor(CHASE, 100); // $1 de mercado ⇒ 30 % = $0.30 ⇒ gana el bin $1
    const q = await svc.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(q.quote.status).toBe('precio_pendiente');
    expect(q.quote.quotedPriceCents).toBeNull();
    expect(q.priceBasis).toBe('pending');
  });

  it('READ-ONLY: el quote público NO escribe en la cola aunque el guardarraíl dispare (v1.12)', async () => {
    const { svc, pricing } = buylistFor(CHASE, 100);
    await svc.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(pricing.escalatePending).not.toHaveBeenCalled();
    expect(pricing.settlePendingForVariant).not.toHaveBeenCalled();
  });

  it('una Common en el bin SÍ se cotiza (bulk legítimo, $1)', async () => {
    const { svc } = buylistFor(BULK, 100);
    const q = await svc.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(q.quote.quotedPriceCents).toBe(100);
    expect(q.priceBasis).toBe('floor');
  });

  it('un OVERRIDE de compra desactiva el guardarraíl (decisión deliberada del admin)', async () => {
    const { svc } = buylistFor(CHASE, 100, { buyOverrideCents: 50 });
    const q = await svc.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(q.quote.quotedPriceCents).toBe(50); // ABSOLUTO: incluso por debajo del bin
    expect(q.priceBasis).toBe('override');
  });

  it('un BOUNTY sin tope desactiva el guardarraíl; TOPADO contra el bin en una chase ⇒ precio_pendiente (v1.80.2)', async () => {
    // ⭐⭐ EXPECTATIVA INVERTIDA en v1.80.2 (API_CONTRACT §M2-B.11 punto 8, prueba BG-1; BACKEND_NOTES
    // §0.57). Hasta v1.80.1 esta prueba afirmaba que una chase con mercado corrupto de MX$1 y bounty de
    // MX$9,000 cotizaba **MX$1** (`basis bounty`): la lectura literal del tope, reportada al arquitecto
    // en §0.55.3 (commit `c77ebc8`). La norma nueva: el bounty TOPADO paga el mercado, así que el
    // guardarraíl evalúa el basis de la CURVA (aquí `floor`) ⇒ NO se cotiza.
    const { svc } = buylistFor(CHASE, 100, { bountyEnabled: true, bountyPriceCents: 900000 });
    const q = await svc.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(q.quote.status).toBe('precio_pendiente');
    expect(q.quote.quotedPriceCents).toBeNull();
    expect(q.priceBasis).toBe('pending');
    // …y un bounty SIN tope (bounty 250 < mercado 300, curva aún en el bin) sigue exento: paga lo decidido.
    const { svc: sinTope } = buylistFor(CHASE, 300, { bountyEnabled: true, bountyPriceCents: 250 });
    const q2 = await sinTope.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(q2.quote.quotedPriceCents).toBe(250);
    expect(q2.priceBasis).toBe('bounty');
  });

  it('un BOUNTY sin mercado (curva pendiente) paga el bounty completo y no dispara el guardarraíl', async () => {
    const { svc } = buylistFor(CHASE, null, { bountyEnabled: true, bountyPriceCents: 900000 });
    const q = await svc.publicQuote('c1', 'raw', 'NM', 'normal');
    expect(q.quote.quotedPriceCents).toBe(900000);
    expect(q.priceBasis).toBe('bounty');
  });
});

/**
 * v2.1.1 (P-48, gate techlead — BLOQUEO 1) — CANDADO DE ARQUITECTURA del eje de VENTA.
 *
 * El hallazgo no fue «a `master-set` se le olvidó una llamada»: fue que el seam **cargaba config y
 * delegaba**, así que el guardarraíl vivía FUERA y cada consumidor tenía que acordarse de invocarlo.
 * Uno de cinco no se acordó. La regla «un solo cuerpo» no se sostiene con disciplina, se sostiene con
 * tipos — y este test es la parte mecánica de esa garantía: **ningún módulo de servicio fuera de
 * `pricing/` puede volver a llamar a la función PURA de venta**, que es la que devuelve monto sin
 * veredicto. Si alguien lo intenta, el precio y el veredicto vuelven a poder separarse.
 */
describe('candado — el eje de VENTA solo se resuelve por el SEAM (§4.36.5b)', () => {
  const SRC = join(__dirname, '..', 'src');

  function walk(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      const full = join(dir, e.name);
      if (e.isDirectory()) return walk(full);
      return e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts') ? [full] : [];
    });
  }

  /**
   * v2.1.4 (techlead) — la raíz del barrido es **`src/` COMPLETO**, no `src/modules/`. Antes solo
   * miraba `modules/`, así que `src/jobs/` quedaba fuera del candado… y `src/jobs/` es exactamente
   * donde viviría un repriciador nocturno: el sitio con más razones para llamar a la función pura y
   * saltarse el veredicto. Un candado con un agujero justo en el punto de mayor riesgo no es candado.
   *
   * Exclusiones: `common/` (ahí VIVE la función pura) y `modules/pricing/` (ahí vive el seam
   * `decideSalePrice` y el composer del binder, que aplica el guardarraíl explícitamente en el mismo
   * archivo).
   */
  const ALLOWED = [join('src', 'common'), join('src', 'modules', 'pricing')];

  it('NINGÚN archivo de `src/` (incluido `src/jobs/`) importa `computeSalePriceFromCurve` fuera de las dos zonas permitidas', () => {
    const offenders = walk(SRC)
      .filter((f) => !ALLOWED.some((a) => f.includes(a)))
      .filter((f) => /\bcomputeSalePriceFromCurve\b/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('el candado REALMENTE cubre `src/jobs/` (si el barrido no lo alcanzara, este test lo delata)', () => {
    const scanned = walk(SRC);
    expect(scanned.some((f) => f.includes(join('src', 'jobs')))).toBe(true);
    // Y la zona excluida es sólo la que debe serlo.
    expect(scanned.some((f) => f.includes(join('src', 'common', 'pricing-curve.ts')))).toBe(true);
  });

  it('los consumidores del eje de venta pasan por el seam (`decideSalePrice`/`computeSalePriceForItem`)', () => {
    const consumers = [
      // v1.113⟨portada⟩ (§DYN.5.1): catálogo y checkout ya no llaman al seam a mano: los dos (y el escritor del precio del
      // día) pasan por el cuerpo ÚNICO extraído, que es el que llama al seam. Ver el `it` siguiente.
      join(SRC, 'modules', 'pricing', 'sale-decision.service.ts'),
      // v2.1.1 (§4.36.5b-ter): el barrido también re-resuelve, y por el MISMO cuerpo.
      join(SRC, 'modules', 'pricing', 'price-ingest.service.ts'),
    ];
    for (const f of consumers) {
      expect(readFileSync(f, 'utf8')).toMatch(/\.(decideSalePrice|computeSalePriceForItem)\(/);
    }
  });

  it('v1.113⟨portada⟩ (§DYN.5.1): catálogo, rejilla de sellado y checkout NO tienen copia del cuerpo: usan `SaleDecisionService`', () => {
    for (const f of [
      join(SRC, 'modules', 'catalog', 'catalog.service.ts'),
      join(SRC, 'modules', 'catalog', 'sealed-catalog.service.ts'),
      join(SRC, 'modules', 'orders', 'orders.service.ts'),
    ]) {
      const src = readFileSync(f, 'utf8');
      expect({ f, seam: /\.(decideSalePrice|computeSalePriceForItem|resolveSealedSalePrice)\(/.test(src) }).toEqual({ f, seam: false });
      expect(src).toContain('new SaleDecisionService(this.pricing)');
    }
  });

  it('§PISO-COSTO F0 (MP-3): binder (`master-set`), cola/admin de inventario (`inventory`) y wishlist NO llaman al seam: leen el cuerpo único', () => {
    for (const f of [
      join(SRC, 'modules', 'inventory', 'master-set.service.ts'),
      join(SRC, 'modules', 'wishlist', 'wishlist-market.service.ts'),
    ]) {
      const src = readFileSync(f, 'utf8');
      expect({ f, seam: /\.(decideSalePrice|computeSalePriceForItem)\(/.test(src) }).toEqual({ f, seam: false });
    }
    // `inventory.service` conserva `resolveSealedSalePrice` (sellado: otra cadena, sin curva) pero NUNCA la curva de raw/graded.
    const inv = readFileSync(join(SRC, 'modules', 'inventory', 'inventory.service.ts'), 'utf8');
    expect({ seam: /\.(decideSalePrice|computeSalePriceForItem)\(/.test(inv) }).toEqual({ seam: false });
  });

  it('el seam SUPRIME el monto cuando bloquea: `pendingReason != null` ⇒ `priceCents === null` y basis `pending`', () => {
    const decide = PricingService.prototype.decideSalePrice;
    // Premium con mercado absurdo ⇒ piso ⇒ bloqueada.
    const blocked = decide({
      referenceMxnCents: 1000,
      rarityCanonical: 'Special Illustration Rare',
      curve: DEFAULT_PRICING_CURVE,
      // v1.80.8.5: el seed no publica SIR ⇒ sigue bloqueada (con `none` también).
      premiumFloorPolicy: SEED,
    });
    expect(blocked.pendingReason).toBe('premium_at_floor');
    expect(blocked.priceCents).toBeNull();
    expect(blocked.basis).toBe('pending');
    // …pero el diagnóstico sigue visible para que el dueño vea POR QUÉ se bloqueó.
    expect(blocked.marketMxnCents).toBe(1000);
    expect(blocked.curveQuoteCents).toBe(2500);
  });

  it('criterio 84: la RAREZA no mueve el monto — solo puede suprimirlo', () => {
    const decide = PricingService.prototype.decideSalePrice;
    const args = { referenceMxnCents: 100000, curve: DEFAULT_PRICING_CURVE, premiumFloorPolicy: SEED };
    const comun = decide({ ...args, rarityCanonical: 'Common' });
    const chase = decide({ ...args, rarityCanonical: 'Special Illustration Rare' });
    expect(chase.priceCents).toBe(comun.priceCents);
    expect(chase.pendingReason).toBeNull();
  });
});
