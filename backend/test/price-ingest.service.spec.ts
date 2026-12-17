import { PriceIngestService, UnknownPriceProviderError } from '../src/modules/pricing/price-ingest.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { usdToMxnCents } from '../src/common/money';
import { cardNumberVariants } from '../src/modules/pricing/pricing.types';
import { DEFAULT_PRICING_CURVE, DEFAULT_SALE_PREMIUM_FLOOR_POLICY } from '../src/common/pricing-curve';

/**
 * WS-A (v1.14-price-ingest, §4.15c/§4.15d) — PriceIngestService:
 *  - el dial `PRICE_PROVIDER` elige el provider;
 *  - upsert por ACABADO (una persistMarketReference por finish) con el FX del snapshot;
 *  - resolución de carta (externalId primario, (set,number) fallback), omite las no resueltas.
 * + PricingService.persistMarketReference generalizado (source + moneda USD/MXN).
 *
 * v1.22-variantes-orden (§4.22a) — `availableFinishes` DEJA de escribirse aquí: `price-ingest` NUNCA
 * hace `card.update({ availableFinishes })` (autoridad = catalog).
 *
 * v1.22-1 (§4.22g) — Señal C money-safe: en una corrida EXITOSA (`requestOk && rows>0`), por cada
 * carta vista con ≥1 fila válida se REEMPLAZA `Card.pricedFinishesSnapshot` con sus acabados de
 * `market>0 && finishAliasVerified`, y se LLAMA a `FinishReconciler.reconcile(cardIds)` (el ÚNICO
 * escritor de `availableFinishes`). Ante fallo/0 filas NO se toca ningún snapshot (stale money-safe).
 */

/**
 * `providerMock` — por defecto `requestOk: true` (corrida exitosa) y `finishAliasVerified: true` en
 * cada fila (el caso común: acabado de un alias VERIFICADO). Un test puede sobreescribir ambos.
 */
function providerMock(
  source: string,
  rows: Array<Record<string, unknown>>,
  opts: { skipped?: number; requestOk?: boolean } = {},
) {
  const { skipped = 0, requestOk = true } = opts;
  const withVerified = rows.map((r) => ({ finishAliasVerified: true, ...r }));
  return {
    source,
    fetchPricesForSet: jest.fn(async () => ({
      rows: withVerified,
      fetchedRaw: withVerified.length + skipped,
      skipped,
      requestOk,
    })),
  };
}

/** Mock del ÚNICO escritor de `availableFinishes` (FinishReconciler). */
function reconcilerMock() {
  return { reconcile: jest.fn(async () => 0) };
}

// WS-A fix-ppt: releaseDate MODERNO (≥2020) → scope `full` en el provider de paga, sin consultas de
// inventario/rareza (preserva las aserciones existentes; el scope parcial tiene sus propios tests).
const SET = { id: 'local-sv8', externalId: 'sv8', name: 'Surging Sparks', releaseDate: '2024/11/08', pptSetId: '1234' };

function settingsMock(provider: string) {
  return { getString: jest.fn(async () => provider) };
}

/** WS-A fix-ppt: mock del resolvedor de `pptSetId` (devuelve el ya cacheado del set). */
function pptMapperMock() {
  return { resolveForSets: jest.fn(async (sets: Array<{ id: string; pptSetId?: string | null }>) =>
    new Map(sets.map((s) => [s.id, { pptSetId: s.pptSetId ?? '1234' }])),
  ) };
}

/** WS-A fix-ppt: mock de ConfigService (sin diales de scope/throttle configurados). */
function configMock() {
  return { get: jest.fn(() => undefined) };
}


/**
 * §PPT-1: mock de `prisma.cardProduct.findMany` — el casado EXACTO por `tcgplayerProductId`. `links`:
 * tcgPlayerId → cardId (solo productos `set_base` del set pedido). Sin enlace ⇒ no aparece.
 */
function cardProductMock(links: Record<number, string> = { 111: 'db-1' }) {
  return {
    findMany: jest.fn(async ({ where }: any) =>
      (where.tcgplayerProductId.in as number[])
        .filter((n) => links[n] != null)
        .map((n) => ({ tcgplayerProductId: n, cardId: links[n] })),
    ),
  };
}

describe('PriceIngestService.providerFor — el dial PRICE_PROVIDER elige el provider', () => {
  const ppt = providerMock('pokemonpricetracker', []);
  const tcg = providerMock('pokemontcg_io', []);

  function build(dial: string) {
    return new PriceIngestService(
      {} as PrismaService,
      settingsMock(dial) as any,
      {} as PricingService,
      ppt as any,
      tcg as any,
      reconcilerMock() as any,
      pptMapperMock() as any,
      configMock() as any,
    );
  }

  it('dial=pokemonpricetracker → provider de PAGA', async () => {
    expect((await build('pokemonpricetracker').providerFor()).source).toBe('pokemonpricetracker');
  });
  it('dial=pokemontcg_io → provider LEGACY', async () => {
    expect((await build('pokemontcg_io').providerFor()).source).toBe('pokemontcg_io');
  });
  /**
   * ⭐⭐ **CS-D8 — ESTE TEST DEFENDÍA LA CONDUCTA QUE EL CONTRATO PROHÍBE, Y SE INVIERTE.**
   *
   * Se llamaba *«dial desconocido → fallback money-safe a pokemontcg_io (legacy)»* y aseveraba
   * `source === 'pokemontcg_io'`. Dos defectos en una línea:
   *
   * 1. **La conducta.** `API_CONTRACT §M10-PP · I-PP4`: *«⛔ No hay caída automática a otro
   *    proveedor: fallar es fail-closed; aplanar es una pérdida irrecuperable»*. El test ponía en
   *    verde justo la caída automática, y al proveedor **que aplana**.
   * 2. **La frase.** *«money-safe … legacy»* es **la misma que `D-PP-1` retiró de
   *    `settings.constants.ts`**: §M10-PP declara que `pokemontcg_io` ⛔ *«ya no se describe como el
   *    seed money-safe»* (`I-PP1`), precisamente porque escribe precios **aplanados**. La frase
   *    sobrevivía aquí, en el test que guarda la ruta del dinero — que es el peor sitio donde puede
   *    sobrevivir una afirmación falsa: un rojo que **defiende** el defecto le cuesta al siguiente
   *    mucho más caro que el defecto solo.
   */
  it('⭐ dial fuera del enum → FAIL-CLOSED: LANZA (⛔ NO cae al legacy que aplana) — I-PP4', async () => {
    const svc = build('garbage');
    await expect(svc.providerFor()).rejects.toThrow(UnknownPriceProviderError);
    // El mensaje nombra el valor corrupto y la palanca de corrección (I-PP3): un fail-closed que no
    // dice qué corregir obliga a leer el código para operar.
    await expect(svc.providerFor()).rejects.toThrow(/garbage/);
    await expect(svc.providerFor()).rejects.toThrow(/priceProvider/);
  });

  it('⭐ y NO devuelve ningún proveedor: ni el legacy, ni el primario, ni el de paga', async () => {
    const svc = build('garbage');
    // La aserción en negativo es la que mata la reincidencia: si alguien restaura CUALQUIER
    // `return` en esa rama —da igual a cuál de los tres caiga— esto se pone rojo.
    const resuelto = await svc.providerFor().catch(() => 'LANZÓ' as const);
    expect(resuelto).toBe('LANZÓ');
  });

  /**
   * ⚠️ **LA SEÑAL, y por qué es parte del hallazgo y no un extra.**
   *
   * El `throw` a secas convierte una escritura silenciosa y MALA en una NO-escritura silenciosa
   * —mejor para el dinero, pero igual de muda—. En `runBackground()` (el botón «sincronizar ahora»)
   * el barrido es *fire-and-forget*: el operador ya recibió su `200` y la única señal viviría en los
   * logs. `sync-status` es la superficie que el front pollea, así que el fallo tiene que llegar ahí.
   */
  it('⭐ el fail-closed DEJA SEÑAL en sync-status (⛔ no muere en silencio con un 200)', async () => {
    const svc = build('garbage');
    expect(svc.getSyncStatus().lastError).toBeNull(); // antes: nada que reportar
    await expect(svc.providerFor()).rejects.toThrow();

    const st = svc.getSyncStatus();
    expect(st.lastError).toMatch(/garbage/);
    expect(st.lastError).toMatch(/M10-PP/);
    expect(st.running).toBe(false); // murió antes de empezar: no hay barrido en curso
    // ⛔ Y NO se apunta un proveedor «por si acaso»: no se eligió ninguno.
    expect(st.provider).toBeNull();
    expect(st.provider).not.toBe('pokemontcg_io');
  });
});

describe('PriceIngestService.ingestSet — precios + Señal C (pricedFinishesSnapshot) + reconcile', () => {
  function prismaMock(overrides: Partial<Record<string, unknown>> = {}) {
    return {
      $executeRaw: jest.fn(async () => 0), // §PRICE-PATTERN 6.6: candado compartido de precios (`pg_advisory_xact_lock_shared`)
      cardSet: { findUnique: jest.fn(async () => SET) },
      cardProduct: cardProductMock(),
      card: {
        findUnique: jest.fn(async ({ where }: any) => (where.externalId === 'sv8-1' ? { id: 'db-1' } : null)),
        findFirst: jest.fn(async ({ where }: any) =>
          where.setId === 'local-sv8' && where.number === '5' ? { id: 'db-5' } : null,
        ),
        // §4.22a — lectura de SOLO LECTURA del catálogo de acabados (drift/`finishNotInCatalog`).
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => ({})),
      },
      // v2.1.1 (§4.36.5b-ter): el pase posterior al barrido re-resuelve las piezas PUBLICADAS del set.
      // Por defecto no hay inventario publicado ⇒ no hay nada que reconciliar.
      inventoryItem: { findMany: jest.fn(async () => []) },
      ...overrides,
    } as any;
  }

  const fx = { rate: 18, bufferPct: 3 };

  /** Filtra los `card.update` que tocan `availableFinishes` (candado: price-ingest JAMÁS lo hace). */
  function availableFinishesUpdates(prisma: any): unknown[] {
    return prisma.card.update.mock.calls.filter(
      ([arg]: [{ data?: Record<string, unknown> }]) => arg?.data && 'availableFinishes' in arg.data,
    );
  }

  it('persiste una referencia por acabado; escribe pricedFinishesSnapshot y reconcilia (NO availableFinishes)', async () => {
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'normal', marketCents: 150, currency: 'USD' },
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'reverse_holo', marketCents: 200, currency: 'USD' },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('local-sv8', fx);

    expect(pricing.persistMarketReference).toHaveBeenCalledTimes(2);
    expect(pricing.persistMarketReference).toHaveBeenCalledWith(
      'db-1', 'normal', { marketCents: 150, currency: 'USD', source: 'pokemonpricetracker' }, fx,
    );
    // v1.22-1 (§4.22g): snapshot REEMPLAZADO con los acabados verificados con market>0.
    expect(prisma.card.update).toHaveBeenCalledWith({
      where: { id: 'db-1' },
      data: { pricedFinishesSnapshot: ['normal', 'reverse_holo'] },
    });
    // CANDADO único escritor: NINGÚN card.update tocó `availableFinishes`.
    expect(availableFinishesUpdates(prisma)).toHaveLength(0);
    // Se delegó al ÚNICO escritor con la carta tocada.
    expect(reconciler.reconcile).toHaveBeenCalledWith(['db-1']);
    expect(res).toMatchObject({ cardCount: 1, priced: 2, unresolved: 0 });
  });

  it('ANTI-INVENCIÓN/SEC-A1: alias SUPUESTO (foil→holofoil) persiste el PRECIO pero NO entra al snapshot', async () => {
    // El proveedor mapeó `foil` (SUPUESTO) → holofoil para el PRECIO, con finishAliasVerified=false.
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'holofoil', marketCents: 300, currency: 'USD', finishAliasVerified: false },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    await svc.ingestSet('local-sv8', fx);

    // El PRECIO sí se persiste (dato inocuo: el quote valida el finish antes de leer precio).
    expect(pricing.persistMarketReference).toHaveBeenCalledWith(
      'db-1', 'holofoil', expect.objectContaining({ marketCents: 300 }), fx,
    );
    // Pero el snapshot NO incluye holofoil (alias no verificado) → queda VACÍO (nada inventado).
    expect(prisma.card.update).toHaveBeenCalledWith({
      where: { id: 'db-1' },
      data: { pricedFinishesSnapshot: [] },
    });
    expect(availableFinishesUpdates(prisma)).toHaveLength(0);
    expect(reconciler.reconcile).toHaveBeenCalledWith(['db-1']);
  });

  it('v1.27 P-13.2: filas FORZADAS (fetchPrintings, finish por etiqueta) ⇒ NO tocan el snapshot pero SÍ se reconcilia y el precio SÍ se persiste', async () => {
    // Corrida en modo por-impresión: TODAS las filas llevan forcedPrinting=true y alias NO verificado.
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'normal', marketCents: 100, currency: 'USD', finishAliasVerified: false, forcedPrinting: true },
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'reverse_holo', marketCents: 200, currency: 'USD', finishAliasVerified: false, forcedPrinting: true },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    await svc.ingestSet('local-sv8', fx);

    // PRECIOS sí (es el prerequisito de datos de P-15: la reverse gana su PriceReference propia)…
    expect(pricing.persistMarketReference).toHaveBeenCalledTimes(2);
    expect(pricing.persistMarketReference).toHaveBeenCalledWith(
      'db-1', 'reverse_holo', expect.objectContaining({ marketCents: 200 }), fx,
    );
    // …pero el snapshot NO se toca (ni se reemplaza ni se limpia: la etiqueta no es evidencia).
    expect(prisma.card.update).not.toHaveBeenCalled();
    // El reconcile SÍ corre (idempotente; repara availableFinishes stale con la fórmula §4.25a).
    expect(reconciler.reconcile).toHaveBeenCalledWith(['db-1']);
    expect(availableFinishesUpdates(prisma)).toHaveLength(0);
  });

  it('v1.27 P-13.2: mezcla lista+forzada ⇒ el snapshot se computa SOLO con la evidencia del modo lista', async () => {
    const provider = providerMock('pokemonpricetracker', [
      // fila de modo LISTA (primaryPrinting, verificada) — SÍ es evidencia:
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'holofoil', marketCents: 300, currency: 'USD' },
      // fila FORZADA — precio sí, evidencia no:
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'normal', marketCents: 100, currency: 'USD', finishAliasVerified: false, forcedPrinting: true },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    await svc.ingestSet('local-sv8', fx);

    // El snapshot SOLO trae el acabado del modo lista (holofoil), jamás el `normal` de etiqueta.
    expect(prisma.card.update).toHaveBeenCalledWith({
      where: { id: 'db-1' },
      data: { pricedFinishesSnapshot: ['holofoil'] },
    });
    expect(reconciler.reconcile).toHaveBeenCalledWith(['db-1']);
  });

  it('MONEY-SAFE STALE: corrida que FALLA (requestOk=false) ⇒ NO se toca ningún snapshot ni se reconcilia', async () => {
    // El proveedor devolvió filas parciales pero la corrida no fue exitosa (fallo transitorio).
    const provider = providerMock(
      'pokemonpricetracker',
      [{ externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'reverse_holo', marketCents: 200, currency: 'USD' }],
      { requestOk: false },
    );
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    await svc.ingestSet('local-sv8', fx);

    // El precio se sigue persistiendo (tolerante), pero el snapshot NO se toca (no destruir evidencia).
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(reconciler.reconcile).not.toHaveBeenCalled();
  });

  it('MONEY-SAFE STALE: corrida exitosa pero 0 filas ⇒ NO se toca ningún snapshot ni se reconcilia', async () => {
    const provider = providerMock('pokemonpricetracker', [], { requestOk: true });
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    await svc.ingestSet('local-sv8', fx);
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(reconciler.reconcile).not.toHaveBeenCalled();
  });

  it('finishNotInCatalog: el proveedor reporta un acabado FUERA de Card.availableFinishes → se LOGUEA', async () => {
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'holofoil', marketCents: 300, currency: 'USD' },
    ]);
    // El catálogo SOLO conoce ['normal'] para db-1 → 'holofoil' es DRIFT.
    const prisma = prismaMock({
      card: {
        findUnique: jest.fn(async ({ where }: any) => (where.externalId === 'sv8-1' ? { id: 'db-1' } : null)),
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => [{ id: 'db-1', externalId: 'sv8-1', availableFinishes: ['normal'] }]),
        update: jest.fn(async () => ({})),
      },
    });
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);
    const warnSpy = jest.spyOn((svc as any).logger, 'warn').mockImplementation(() => {});

    await svc.ingestSet('local-sv8', fx);

    expect(pricing.persistMarketReference).toHaveBeenCalledWith(
      'db-1', 'holofoil', expect.objectContaining({ marketCents: 300 }), fx,
    );
    // La divergencia queda LOGUEADA; el CATÁLOGO (availableFinishes) no se toca directamente.
    expect(availableFinishesUpdates(prisma)).toHaveLength(0);
    expect(warnSpy.mock.calls.some(([msg]) => String(msg).includes('finishNotInCatalog'))).toBe(true);
    warnSpy.mockRestore();
  });

  it('⭐ PPT-1: SIN tcgPlayerId la fila NO casa por (set, número) ni por externalId (antes: db-5)', async () => {
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', setExternalId: 'sv8', number: '5', finish: 'normal', marketCents: 100, currency: 'USD' },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('local-sv8', fx);
    expect(pricing.persistMarketReference).not.toHaveBeenCalled();
    expect(prisma.card.findFirst).not.toHaveBeenCalled();
    expect(prisma.card.findUnique).not.toHaveBeenCalled();
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(res).toMatchObject({ unresolved: 1, unlinked: 1 });
    expect(svc.getSyncStatus().unlinked).toBe(1);
  });

  it('fila que NO resuelve a carta local → se OMITE (no crea referencia ni snapshot huérfano)', async () => {
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'ghost', tcgPlayerId: 999, setExternalId: 'sv8', number: null, finish: 'normal', marketCents: 100, currency: 'USD' },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const reconciler = reconcilerMock();
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconciler as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('local-sv8', fx);
    expect(pricing.persistMarketReference).not.toHaveBeenCalled();
    expect(prisma.card.update).not.toHaveBeenCalled();
    expect(reconciler.reconcile).not.toHaveBeenCalled();
    expect(res.unresolved).toBe(1);
  });

  it('propaga la moneda MXN de la fila (el ingest no convierte MXN)', async () => {
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'holofoil', marketCents: 5000, currency: 'MXN' },
    ]);
    const prisma = prismaMock();
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    await svc.ingestSet('local-sv8', fx);
    expect(pricing.persistMarketReference).toHaveBeenCalledWith(
      'db-1', 'holofoil', { marketCents: 5000, currency: 'MXN', source: 'pokemonpricetracker' }, fx,
    );
  });

  it('set inexistente → no revienta y no persiste nada', async () => {
    const provider = providerMock('pokemonpricetracker', []);
    const prisma = { cardSet: { findUnique: jest.fn(async () => null) }, card: {} } as any;
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('missing', fx);
    expect(res.priced).toBe(0);
    expect(provider.fetchPricesForSet).not.toHaveBeenCalled();
  });
});

/**
 * Auditoría de precios (2026-08-17) — `hasRecentIngest` alimenta el catch-up al boot:
 * "reciente" = el barrido CONFIRMÓ ≥1 PriceReference NO-manual hoy/ayer. Los overrides manuales del
 * admin NO cuentan como ingesta.
 *
 * ⚠️ **P-53 §4.3 (T-6/CA-6, cierre de ALTO-2):** la señal se mide contra la EVIDENCIA
 * (`evidenceDate ?? capturedDate`), NO `capturedDate` a secas. Con el escritor DIARIO write-on-change,
 * un barrido que confirma precios SIN cambios no escribe fila nueva (no hay `capturedDate` de hoy) —
 * solo avanza `evidenceDate`. Medir SOLO `capturedDate` haría que un día sin cambios devolviera `false`
 * y el boot re-disparara el barrido (podía quemar cuota del proveedor de PAGA). El `OR` con fallback a
 * `capturedDate` (para filas legadas `evidenceDate=null`) evita el re-disparo en el PRIMER boot tras el
 * deploy. Este canario cae en rojo si alguien revierte a un `capturedDate` de nivel superior.
 */
describe('PriceIngestService.hasRecentIngest — señal del catch-up al boot', () => {
  function buildWithRef(row: unknown) {
    const prisma = { priceReference: { findFirst: jest.fn(async () => row) } } as any;
    const svc = new PriceIngestService(
      prisma,
      settingsMock('pokemontcg_io') as any,
      {} as PricingService,
      {} as any,
      {} as any,
      reconcilerMock() as any,
      pptMapperMock() as any,
      configMock() as any,
    );
    return { svc, prisma };
  }

  const ayer00Utc = () => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - 1);
    return d;
  };

  it('hay referencia no-manual reciente → true', async () => {
    const { svc } = buildWithRef({ id: 'ref-1' });
    await expect(svc.hasRecentIngest()).resolves.toBe(true);
  });

  it('T-6/CA-6 · la señal mira EVIDENCIA (evidenceDate), no capturedDate a secas; excluye manuales y acota a ayer 00:00 UTC', async () => {
    const { svc, prisma } = buildWithRef(null);
    await expect(svc.hasRecentIngest()).resolves.toBe(false);

    const where = prisma.priceReference.findFirst.mock.calls[0][0].where;
    expect(where.isManualOverride).toBe(false);
    // MONEY_REF_WHERE: la pregunta es «¿corrió el barrido de MERCADO?» (no un estimado).
    expect(where.refKind).toBe('market');
    // ⛔ CANARIO ALTO-2: NO hay un `capturedDate` de nivel superior — se mide la evidencia.
    expect(where.capturedDate).toBeUndefined();
    expect(Array.isArray(where.OR)).toBe(true);
    expect(where.OR).toHaveLength(2);
    const expected = ayer00Utc();
    // Rama primaria: evidencia reciente (la que puebla el escritor DIARIO write-on-change).
    expect((where.OR[0].evidenceDate.gte as Date).toISOString()).toBe(expected.toISOString());
    // Rama fallback: fila LEGADA (evidenceDate=null) con captura reciente ⇒ no re-dispara el primer boot.
    expect(where.OR[1].evidenceDate).toBeNull();
    expect((where.OR[1].capturedDate.gte as Date).toISOString()).toBe(expected.toISOString());
  });
});

/**
 * WS-A fix-ppt — SCOPE del PO en el provider de PAGA: resolución de `pptSetId`, sets viejos → partial
 * (solo inventario ∪ rares) o skip, y PARADA por cuota diaria.
 */
describe('PriceIngestService — scope PPT (pptSetId + 2020/inventario/rares + daily stop)', () => {
  const fx = { rate: 18, bufferPct: 3 };

  /** Provider de paga mock que devuelve filas fijas (+ dailyLimited opcional). */
  function pptProvider(rows: Array<Record<string, unknown>>, dailyLimited = false) {
    return {
      source: 'pokemonpricetracker',
      fetchPricesForSet: jest.fn(async () => ({
        rows: rows.map((r) => ({ finishAliasVerified: true, ...r })),
        fetchedRaw: rows.length,
        skipped: 0,
        requestOk: true,
        dailyLimited,
      })),
    };
  }

  const OLD_SET = { id: 'old-1', externalId: 'base1', name: 'Base Set', releaseDate: '1999/01/09', pptSetId: '99' };

  /** prisma mock con inventario + cartas (rarity) del set viejo, y resolución por (set, number). */
  function prismaForOldSet(opts: {
    invCardIds?: string[];
    cards?: Array<{ id: string; number: string; rarity: string | null }>;
  }) {
    const cards = opts.cards ?? [];
    return {
      cardSet: { findUnique: jest.fn(async () => OLD_SET), findMany: jest.fn(async () => [OLD_SET]) },
      inventoryItem: {
        findMany: jest.fn(async () => (opts.invCardIds ?? []).map((cardId) => ({ cardId }))),
      },
      cardProduct: cardProductMock({ 201: 'c1', 202: 'c2', 203: 'c3' }),
      card: {
        findMany: jest.fn(async ({ where }: any) => {
          // computeScope pide {setId} → devuelve id+rarity; el drift-read pide {id:{in}} → []
          if (where?.setId) return cards.map((c) => ({ id: c.id, rarity: c.rarity }));
          return [];
        }),
        findUnique: jest.fn(async () => null),
        findFirst: jest.fn(async ({ where }: any) => {
          const c = cards.find((x) => x.number === where.number);
          return c ? { id: c.id } : null;
        }),
        update: jest.fn(async () => ({})),
      },
    } as any;
  }

  it('set VIEJO sin inventario ni rares → scope=skip: NO llama al provider', async () => {
    const provider = pptProvider([]);
    const prisma = prismaForOldSet({ invCardIds: [], cards: [{ id: 'c1', number: '1', rarity: 'Common' }] });
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, {} as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('old-1', fx);
    expect(res.scope).toBe('skip');
    expect(provider.fetchPricesForSet).not.toHaveBeenCalled();
  });

  it('set VIEJO partial → SOLO persiste cartas permitidas (inventario ∪ rares), filtra el bulk', async () => {
    // Catálogo: c1 rara/chase, c2 common (bulk), c3 common pero con inventario.
    // v1.29 (§4.28e): «premium» unificado (buylist) ⇒ «Rare Holo» plano ya NO cuenta como chase; se
    // usa una rareza premium inequívoca («Rare Secret») para el caso «rara en scope de set viejo».
    const cards = [
      { id: 'c1', number: '1', rarity: 'Rare Secret' },
      { id: 'c2', number: '2', rarity: 'Common' },
      { id: 'c3', number: '3', rarity: 'Common' },
    ];
    const prisma = prismaForOldSet({ invCardIds: ['c3'], cards });
    // El provider (barrido del set) devuelve las 3; el ingest debe descartar c2 (bulk sin inventario).
    const provider = pptProvider([
      { externalId: null, tcgPlayerId: 201, setExternalId: '99', number: '1', finish: 'holofoil', marketCents: 500, currency: 'USD' },
      { externalId: null, tcgPlayerId: 202, setExternalId: '99', number: '2', finish: 'normal', marketCents: 50, currency: 'USD' },
      { externalId: null, tcgPlayerId: 203, setExternalId: '99', number: '3', finish: 'normal', marketCents: 80, currency: 'USD' },
    ]);
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('old-1', fx);
    expect(res.scope).toBe('partial');
    // c1 (rara) y c3 (inventario) SÍ; c2 (bulk) NO.
    const pricedCards = (pricing.persistMarketReference.mock.calls as any[]).map((c) => c[0]).sort();
    expect(pricedCards).toEqual(['c1', 'c3']);
    expect(res.cardCount).toBe(2);
  });

  it('provider marca dailyLimited → el resultado propaga la señal de PARADA', async () => {
    const provider = pptProvider([], true);
    // Set moderno (full) para ir directo al provider sin scope DB.
    const prisma = {
      cardSet: { findUnique: jest.fn(async () => ({ ...OLD_SET, releaseDate: '2024/01/01' })) },
      card: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null), findFirst: jest.fn(async () => null), update: jest.fn(async () => ({})) },
    } as any;
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, { persistMarketReference: jest.fn() } as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestSet('old-1', fx);
    expect(res.dailyLimited).toBe(true);
  });

  it('ingestAll DETIENE el barrido al primer set con dailyLimited y reporta pendientes', async () => {
    const provider = pptProvider([], false);
    // 3 sets; el 1º agota la cuota → 2 quedan pendientes.
    const sets = [
      { id: 's1', externalId: 'a', name: 'A', releaseDate: '2024/01/01' },
      { id: 's2', externalId: 'b', name: 'B', releaseDate: '2024/01/01' },
      { id: 's3', externalId: 'c', name: 'C', releaseDate: '2024/01/01' },
    ];
    let call = 0;
    (provider.fetchPricesForSet as jest.Mock).mockImplementation(async () => ({
      rows: [], fetchedRaw: 0, skipped: 0, requestOk: true, dailyLimited: call++ === 0,
    }));
    const prisma = {
      cardSet: {
        findMany: jest.fn(async () => sets),
        findUnique: jest.fn(async ({ where }: any) => sets.find((s) => s.id === where.id)),
      },
      card: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null), findFirst: jest.fn(async () => null), update: jest.fn(async () => ({})) },
    } as any;
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, { persistMarketReference: jest.fn() } as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    const res = await svc.ingestAll(fx);
    expect(res.dailyLimited).toBe(true);
    expect(res.pending).toBe(2); // solo se procesó s1 antes de parar
    expect(provider.fetchPricesForSet).toHaveBeenCalledTimes(1);

    // N-11: el estado observable refleja la PARADA por límite diario.
    const st = svc.getSyncStatus();
    expect(st).toMatchObject({ running: false, total: 3, done: 1, pending: 2, dailyLimited: true, provider: 'pokemonpricetracker' });
    expect(st.finishedAt).not.toBeNull();
  });

  it('N-11: ingestAll publica progreso honesto (running→done/total, finishedAt, dailyRemaining)', async () => {
    const sets = [
      { id: 's1', externalId: 'a', name: 'A', releaseDate: '2024/01/01' },
      { id: 's2', externalId: 'b', name: 'B', releaseDate: '2024/01/01' },
    ];
    const provider = pptProvider([]);
    (provider.fetchPricesForSet as jest.Mock).mockImplementation(async () => ({
      rows: [], fetchedRaw: 0, skipped: 0, requestOk: true, dailyLimited: false, dailyRemaining: 17777,
    }));
    const prisma = {
      cardSet: { findMany: jest.fn(async () => sets), findUnique: jest.fn(async ({ where }: any) => sets.find((s) => s.id === where.id)) },
      card: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null), findFirst: jest.fn(async () => null), update: jest.fn(async () => ({})) },
    } as any;
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, { persistMarketReference: jest.fn() } as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);

    // Antes de arrancar: estado inicial (no corriendo).
    expect(svc.getSyncStatus().running).toBe(false);
    await svc.ingestAll(fx);
    const st = svc.getSyncStatus();
    expect(st).toMatchObject({ running: false, total: 2, done: 2, pending: 0, dailyLimited: false, dailyRemaining: 17777 });
    expect(st.startedAt).not.toBeNull();
    expect(st.finishedAt).not.toBeNull();
    expect(st.lastError).toBeNull();
  });
});

describe('PricingService.persistMarketReference — generalizado (source + moneda USD/MXN)', () => {
  // v1.29 (M-31): la clave gana `cardProductId`; el fallback (cardProductId=null) usa findFirst +
  // create/update (Prisma no tipa null en la clave compuesta). Los tests asertan sobre create.data.
  function pricingSvc(existing: unknown) {
    const prisma: any = {
      $executeRaw: jest.fn(async () => 0), // §PRICE-PATTERN 6.6: candado compartido de precios
      priceReference: {
        findFirst: jest.fn(async () => existing),
        create: jest.fn(async () => ({})),
        update: jest.fn(async () => ({})),
      },
    };
    const svc = new PricingService(prisma as PrismaService, {} as any, {} as any, {} as any, {} as any, {} as any);
    return { svc, prisma };
  }

  it('USD → convierte con FX+colchón, guarda priceUsdCents + fxRate/fxBufferPct + source del provider', async () => {
    const { svc, prisma } = pricingSvc(null);
    await svc.persistMarketReference(
      'c1', 'holofoil', { marketCents: 1000, currency: 'USD', source: 'pokemonpricetracker' }, { rate: 18, bufferPct: 10 },
    );
    const arg = prisma.priceReference.create.mock.calls[0][0];
    expect(arg.data).toMatchObject({
      cardId: 'c1', productType: 'raw', gradeKey: 'raw:NM', finish: 'holofoil',
      source: 'pokemonpricetracker',
      priceUsdCents: 1000,
      priceMxnCents: usdToMxnCents(1000, 18, 10), // 19800
      fxRate: 18, fxBufferPct: 10,
      isManualOverride: false,
    });
  });

  it('MXN → SIN conversión ni colchón; priceUsdCents/fx* = null', async () => {
    const { svc, prisma } = pricingSvc(null);
    await svc.persistMarketReference(
      'c1', 'normal', { marketCents: 5000, currency: 'MXN', source: 'pokemonpricetracker' }, { rate: 18, bufferPct: 10 },
    );
    const arg = prisma.priceReference.create.mock.calls[0][0];
    expect(arg.data).toMatchObject({
      source: 'pokemonpricetracker',
      priceMxnCents: 5000, // sin ×FX
      priceUsdCents: null,
      fxRate: null,
      fxBufferPct: null,
    });
  });

  it('respeta el override manual del admin (fila de hoy isManualOverride=true → NO escribe)', async () => {
    const { svc, prisma } = pricingSvc({ isManualOverride: true, priceMxnCents: 999 });
    await svc.persistMarketReference(
      'c1', 'normal', { marketCents: 500, currency: 'USD', source: 'pokemonpricetracker' }, { rate: 18, bufferPct: 0 },
    );
    expect(prisma.priceReference.create).not.toHaveBeenCalled();
    expect(prisma.priceReference.update).not.toHaveBeenCalled();
  });
});

/**
 * P-6 (2026-08-18) — el proveedor de paga publica `cardNumber`, que puede venir con el total del
 * set (`"104/159"`) o con ceros a la izquierda (`"004"`), mientras `Card.number` viene de
 * pokemontcg.io (`"104"`). El fallback `(set, number)` tolera esas formas SIN adivinar la carta.
 */
describe('cardNumberVariants — formas equivalentes del número de carta', () => {
  it('corta el total del set: "104/159" → incluye "104"', () => {
    expect(cardNumberVariants('104/159')).toContain('104');
  });

  it('tolera el relleno de ceros en ambos sentidos', () => {
    expect(cardNumberVariants('004')).toEqual(expect.arrayContaining(['4', '04']));
    expect(cardNumberVariants('4')).toEqual(expect.arrayContaining(['04', '004']));
  });

  it('NO toca los números alfanuméricos (TG01, SV107) ni devuelve el valor exacto', () => {
    expect(cardNumberVariants('TG01')).toEqual([]);
    expect(cardNumberVariants('104')).not.toContain('104');
    expect(cardNumberVariants('  ')).toEqual([]);
  });
});

describe('PriceIngestService — §PPT-1 casado EXACTO por tcgPlayerId (sin fallback por número/nombre)', () => {
  const fx = { rate: 18, bufferPct: 3 };

  /** `anchors`: Card.tcgplayerId del set (respaldo del set_base cuando no hay CardProduct). */
  function build(
    rows: any[],
    opts: {
      links?: Record<number, string>;
      anchors?: Array<{ id: string; tcgplayerId: string }>;
      finishes?: Record<number, string[]>;
    } = {},
  ) {
    const base = cardProductMock(opts.links ?? {});
    const cardProduct = {
      findMany: jest.fn(async (a: any) =>
        (await base.findMany(a)).map((p: any) => ({ ...p, finishes: opts.finishes?.[p.tcgplayerProductId] ?? [] })),
      ),
    };
    const prisma = {
      cardSet: { findUnique: jest.fn(async () => SET) },
      cardProduct,
      card: {
        findUnique: jest.fn(async () => null),
        update: jest.fn(async () => ({})),
        // Un número que SÍ casaría por el fallback viejo: si alguien lo repone, esto lo devuelve.
        findFirst: jest.fn(async () => ({ id: 'db-por-numero' })),
        findMany: jest.fn(async (args: any) => {
          if (args?.where?.tcgplayerId) return opts.anchors ?? [];
          if (args?.where?.number) return [{ id: 'db-por-variante' }];
          return [];
        }),
      },
    } as any;
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const provider = providerMock('pokemonpricetracker', rows);
    const svc = new PriceIngestService(prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any, {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);
    return { svc, prisma, pricing, cardProduct };
  }

  const prismatic = (tcgPlayerId: number, marketCents: number) => ({
    externalId: `mongo-${tcgPlayerId}`, tcgPlayerId, setExternalId: 'sv8', number: '070/131',
    finish: 'holofoil', marketCents, currency: 'USD', finishAliasVerified: true,
  });

  it('⭐ «Prismatic ×55»: 3 entradas, MISMO número y MISMA impresión (0.16/0.32/5.27) ⇒ cada una toma SOLO su carta', async () => {
    const { svc, pricing, prisma } = build(
      [prismatic(610425, 16), prismatic(610587, 32), prismatic(610688, 527)],
      { links: { 610425: 'c-archaludon', 610587: 'c-pokeball', 610688: 'c-masterball' } },
    );

    const res = await svc.ingestSet('local-sv8', fx);

    const calls = (pricing.persistMarketReference.mock.calls as any[]).map((c) => [c[0], c[2].marketCents]);
    expect(calls).toEqual([['c-archaludon', 16], ['c-pokeball', 32], ['c-masterball', 527]]);
    expect(prisma.card.findFirst).not.toHaveBeenCalled(); // NINGÚN casado por (set, número)
    expect(res).toMatchObject({ priced: 3, unresolved: 0, unlinked: 0 });
  });

  it('PPT-1: el casado por producto se acota a set_base de ESTE set (stamped/variant/otro set ⇒ sin enlace)', async () => {
    const { svc, cardProduct } = build([prismatic(610425, 16)], { links: {} });
    await svc.ingestSet('local-sv8', fx);
    expect(cardProduct.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tcgplayerProductId: { in: [610425] }, kind: 'set_base', card: { setId: 'local-sv8' } },
      }),
    );
  });

  it('PPT-1: sin CardProduct, ancla Card.tcgplayerId del set; si identifica 2 cartas ⇒ ambiguo ⇒ sin enlace', async () => {
    const ok = build([prismatic(777, 100)], { anchors: [{ id: 'db-ancla', tcgplayerId: '777' }] });
    await ok.svc.ingestSet('local-sv8', fx);
    expect(ok.pricing.persistMarketReference).toHaveBeenCalledWith('db-ancla', 'holofoil', expect.objectContaining({ marketCents: 100 }), fx);

    const amb = build([prismatic(777, 100)], { anchors: [{ id: 'a', tcgplayerId: '777' }, { id: 'b', tcgplayerId: '777' }] });
    const res = await amb.svc.ingestSet('local-sv8', fx);
    expect(amb.pricing.persistMarketReference).not.toHaveBeenCalled();
    expect(res.unlinked).toBe(1);
  });

  it('PPT-1: tcgPlayerId negativo/0/ausente (manual o sin dato) ⇒ sin enlace; no se consulta ningún fallback', async () => {
    const { svc, pricing, prisma } = build([
      { ...prismatic(0, 100), tcgPlayerId: -5 },
      { ...prismatic(0, 100), tcgPlayerId: null },
    ]);
    const res = await svc.ingestSet('local-sv8', fx);
    expect(pricing.persistMarketReference).not.toHaveBeenCalled();
    expect(prisma.card.findFirst).not.toHaveBeenCalled();
    expect(res.unresolved).toBe(2);
  });

  it('PPT-3: fila no-Near-Mint ⇒ se CUENTA (nonNm) y NO se persiste como precio', async () => {
    const { svc, pricing } = build(
      [{ ...prismatic(610425, 16), nonNm: true }, { ...prismatic(610425, 18), finish: 'reverse_holo' }],
      { links: { 610425: 'c1' } },
    );
    const res = await svc.ingestSet('local-sv8', fx);
    expect(pricing.persistMarketReference).toHaveBeenCalledTimes(1);
    expect(pricing.persistMarketReference).toHaveBeenCalledWith('c1', 'reverse_holo', expect.anything(), fx);
    expect(res.nonNm).toBe(1);
    expect(svc.getSyncStatus().nonNm).toBe(1);
  });

  it('PPT-4: unlinked cuenta ENTRADAS distintas (no filas) y se acumula en sync-status', async () => {
    const { svc } = build([
      prismatic(1, 10), { ...prismatic(1, 10), finish: 'reverse_holo' }, prismatic(2, 10),
    ]);
    const res = await svc.ingestSet('local-sv8', fx);
    expect(res.unlinked).toBe(2);
    expect(svc.getSyncStatus().unlinked).toBe(2);
  });

  it('⭐ PPT-24: «Unlimited Holofoil» (requiresProductFinish) escribe SOLO si el producto casado declara holofoil', async () => {
    const unl = { ...prismatic(610425, 8000), requiresProductFinish: 'holofoil' };
    // Base Unlimited sobre producto con holofoil ⇒ 1 fila.
    const ok = build([unl], { links: { 610425: 'c1' }, finishes: { 610425: ['holofoil', 'normal'] } });
    await ok.svc.ingestSet('local-sv8', fx);
    expect(ok.pricing.persistMarketReference).toHaveBeenCalledTimes(1);
    expect(ok.pricing.persistMarketReference).toHaveBeenCalledWith('c1', 'holofoil', expect.objectContaining({ marketCents: 8000 }), fx);
    // Sobre un producto 1st Edition (sin holofoil) ⇒ 0 filas.
    const first = build([unl], { links: { 610425: 'c1' }, finishes: { 610425: ['first_edition_holofoil'] } });
    await first.svc.ingestSet('local-sv8', fx);
    expect(first.pricing.persistMarketReference).not.toHaveBeenCalled();
    // Sin producto (solo ancla Card.tcgplayerId) no se puede confirmar ⇒ 0 filas.
    const anchor = build([{ ...unl, tcgPlayerId: 777 }], { anchors: [{ id: 'db-ancla', tcgplayerId: '777' }] });
    await anchor.svc.ingestSet('local-sv8', fx);
    expect(anchor.pricing.persistMarketReference).not.toHaveBeenCalled();
  });

  it('el proveedor LEGACY pokemontcg_io conserva su casado por externalId (PPT-1 es solo de PPT)', async () => {
    const prisma = {
      cardSet: { findUnique: jest.fn(async () => SET) },
      card: {
        findUnique: jest.fn(async ({ where }: any) => (where.externalId === 'sv8-1' ? { id: 'db-1' } : null)),
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => ({})),
      },
    } as any;
    const pricing = { persistMarketReference: jest.fn(async () => {}) };
    const provider = providerMock('pokemontcg_io', [
      { externalId: 'sv8-1', setExternalId: 'sv8', number: '1', finish: 'normal', marketCents: 100, currency: 'USD' },
    ]);
    const svc = new PriceIngestService(prisma, settingsMock('pokemontcg_io') as any, pricing as any, {} as any, provider as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any);
    await svc.ingestSet('local-sv8', fx);
    expect(pricing.persistMarketReference).toHaveBeenCalledWith('db-1', 'normal', expect.anything(), fx);
  });
});

/**
 * v2.1.1 (P-48, §4.36.5b-ter / E4-ter) — CONTINUIDAD DEL GUARDARRAÍL.
 *
 * §4.36.5c ató la SALIDA de la cola al barrido diario, pero la ENTRADA quedó atada solo a eventos de
 * publicación: el guardarraíl se cerraba solo y NO se abría solo, así que cada degradación futura del
 * feed dependía de que alguien pulsara «publicar». Aquí se cierra la asimetría: el MISMO pase que ya
 * cierra entradas ahora también las ABRE, re-resolviendo las piezas publicadas del set repreciado.
 */
describe('PriceIngestService — E4-ter: el barrido ABRE la cola, no solo la cierra (§4.36.5b-ter)', () => {
  const fx = { rate: 18, bufferPct: 3 };
  const listedItem = (over: Record<string, unknown> = {}) => ({
    id: 'inv-1',
    cardId: 'db-1',
    productType: 'raw',
    finish: 'normal',
    rawCondition: 'NM',
    gradingCompany: null,
    gradeValue: null,
    ownerType: 'platform',
    status: 'listed',
    listPriceCents: null,
    // Illustration Rare = rareza PREMIUM: si el precio cae al piso, el guardarraíl dispara.
    card: { rarity: 'Illustration Rare', rarityCanonical: null },
    ...over,
  });

  function buildIngest(items: Record<string, unknown>[], referenceMxnCents: number | null) {
    const settled: Array<{ reason: unknown; key: Record<string, unknown> }> = [];
    const prisma: any = {
      cardSet: { findUnique: jest.fn(async () => SET) },
      cardProduct: cardProductMock(),
      card: {
        findUnique: jest.fn(async ({ where }: any) => (where.externalId === 'sv8-1' ? { id: 'db-1' } : null)),
        findFirst: jest.fn(async () => null),
        findMany: jest.fn(async () => []),
        update: jest.fn(async () => ({})),
      },
      inventoryItem: { findMany: jest.fn(async () => items) },
    };
    const real = PricingService.prototype;
    const pricing: any = {
      persistMarketReference: jest.fn(async () => {}),
      loadSalePremiumFloorPolicy: jest.fn(async () => DEFAULT_SALE_PREMIUM_FLOOR_POLICY),
      loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
      gradeKeyFor: jest.fn(() => 'raw:NM'),
      tryGradeKeyFor: jest.fn(() => 'raw:NM'),
      getReferencesBatch: jest.fn(async () =>
        referenceMxnCents == null
          ? new Map()
          : new Map([['db-1|raw|raw:NM|normal', { status: 'priced', referenceMxnCents }]]),
      ),
      getVariantOverridesBatch: jest.fn(async () => new Map()),
      // CUERPO REAL del seam de venta: el barrido no puede concluir algo distinto del storefront.
      decideSalePrice: jest.fn(real.decideSalePrice),
      settlePendingForVariant: jest.fn(async (reason: unknown, key: Record<string, unknown>) => {
        settled.push({ reason, key });
        return reason != null ? 'pend-1' : undefined;
      }),
    };
    const provider = providerMock('pokemonpricetracker', [
      { externalId: 'sv8-1', tcgPlayerId: 111, setExternalId: 'sv8', number: '1', finish: 'normal', marketCents: 150, currency: 'USD' },
    ]);
    const svc = new PriceIngestService(
      prisma, settingsMock('pokemonpricetracker') as any, pricing as any, provider as any,
      {} as any, reconcilerMock() as any, pptMapperMock() as any, configMock() as any,
    );
    return { svc, pricing, settled, prisma };
  }

  it('feed DEGRADADO: la pieza publicada entra a la cola tras el barrido, SIN intervención manual', async () => {
    // Mercado absurdo ($10) para una premium ⇒ la curva la manda al PISO ⇒ `premium_at_floor`.
    const h = buildIngest([listedItem()], 1000);
    await h.svc.ingestSet('local-sv8', fx);
    expect(h.settled).toHaveLength(1);
    expect(h.settled[0].reason).toBe('premium_at_floor');
    expect(h.settled[0].key).toMatchObject({ cardId: 'db-1', productType: 'raw', finish: 'normal' });
  });

  /**
   * PF-5 (v1.80.8.5, API_CONTRACT §M2 `M2-PF`) — la reconciliación de `price-ingest` re-resuelve con la
   * política de VENTA: con el seed, la `Double Rare` raw `listed` en el piso CIERRA su fila (reason null)
   * y la `Special Illustration Rare` queda `premium_at_floor`. Con `none`, las dos `premium_at_floor`.
   */
  it.each([
    ['seed', DEFAULT_SALE_PREMIUM_FLOOR_POLICY, [null, 'premium_at_floor']],
    ['none', { mode: 'none' as const, rarities: [] }, ['premium_at_floor', 'premium_at_floor']],
  ])('PF-5 · dial %s: DR y SIR `listed` en el piso', async (_g, policy, expected) => {
    const dr = listedItem({ id: 'inv-dr', cardId: 'db-dr', card: { rarity: 'Double Rare', rarityCanonical: 'Double Rare' } });
    const sir = listedItem({
      id: 'inv-sir',
      cardId: 'db-sir',
      card: { rarity: 'Special Illustration Rare', rarityCanonical: 'Special Illustration Rare' },
    });
    const h = buildIngest([dr, sir], 1000);
    h.pricing.loadSalePremiumFloorPolicy.mockResolvedValue(policy);
    h.pricing.getReferencesBatch.mockResolvedValue(
      new Map([
        ['db-dr|raw|raw:NM|normal', { status: 'priced', referenceMxnCents: 1000 }],
        ['db-sir|raw|raw:NM|normal', { status: 'priced', referenceMxnCents: 1000 }],
      ]),
    );
    await h.svc.ingestSet('local-sv8', fx);
    expect(h.settled.map((s) => [s.key.cardId, s.reason])).toEqual([
      ['db-dr', expected[0]],
      ['db-sir', expected[1]],
    ]);
    // El cierre de la DR es POR SU EJE (el seam lo recibe con `context='inventory'`).
    expect(h.pricing.settlePendingForVariant.mock.calls.every((c: unknown[]) => c[2] === 'inventory')).toBe(true);
  });

  it('feed que DEJA de reportar la variante: entra como `no_market`', async () => {
    const h = buildIngest([listedItem()], null);
    await h.svc.ingestSet('local-sv8', fx);
    expect(h.settled[0].reason).toBe('no_market');
  });

  it('mercado SANO: el mismo pase CIERRA (reason=null) — la salida sigue siendo simétrica', async () => {
    const h = buildIngest([listedItem()], 100000);
    await h.svc.ingestSet('local-sv8', fx);
    expect(h.settled).toHaveLength(1);
    expect(h.settled[0].reason).toBeNull();
  });

  it('override manual POR PIEZA: el barrido no opina sobre su cola (ni abre ni cierra)', async () => {
    const h = buildIngest([listedItem({ listPriceCents: 9900 })], null);
    await h.svc.ingestSet('local-sv8', fx);
    expect(h.settled).toHaveLength(0);
  });

  it('el pase NO cambia el status de la pieza (§4.36.5b-bis decisión 3): nunca escribe inventoryItem', async () => {
    const h = buildIngest([listedItem()], 1000);
    await h.svc.ingestSet('local-sv8', fx);
    expect(h.prisma.inventoryItem.update).toBeUndefined();
    expect(h.prisma.inventoryItem.updateMany).toBeUndefined();
  });

  it('falla-seguro: si la reconciliación revienta, la ingesta NO se cae (los precios ya se persistieron)', async () => {
    const h = buildIngest([listedItem()], 1000);
    h.pricing.settlePendingForVariant.mockRejectedValue(new Error('boom'));
    await expect(h.svc.ingestSet('local-sv8', fx)).resolves.toMatchObject({ priced: 1 });
  });
});
