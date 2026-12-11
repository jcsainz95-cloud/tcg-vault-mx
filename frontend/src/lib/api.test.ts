import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getCatalog,
  getCatalogFacets,
  getPortfolioHistory,
  getBuylistQuote,
  getBuylistQuotePolicy,
  createSellRequest,
  batchQuote,
  BUYLIST_QUOTE_BATCH_MAX,
  loginWithGoogle,
  completeGoogleSignup,
  presignUpload,
  getAdminInventory,
  getAdminInventoryItem,
  updateInventoryItem,
  moveInventoryItem,
  markInventoryItem,
  createLocation,
  createCheckoutSession,
  createShipment,
  listAddresses,
  createAddress,
  updateAddress,
  deleteAddress,
  updateAdminShipmentStatus,
  respondSellRequest,
  getSupportContact,
  refundDeliveredItem,
  previewWithdrawalDeliveredRefund,
  createWithdrawalDeliveredRefund,
  getDisputes,
  getSellRequests,
  getSellRequest,
  respondToSellOffer,
  decideBuylistItem,
  getAdminRejectedBuylistItems,
  getSets,
  listBuylistSets,
} from './api';
import { getToken, setToken } from './api-client';
import { config } from './config';
import * as fx from './mock/fixtures';

// Estas pruebas ejercitan la RAMA MOCK del cliente (config.useMocks = true por defecto
// en test: `vitest.config.ts` declara NEXT_PUBLIC_USE_MOCKS='true'). Verifican que las llamadas nuevas
// de v1.1 devuelven shapes del contrato sin backend (para Vercel).

describe('api (rama mock, v1.1)', () => {
  it('getCatalog filtra por rareza cruda (multi) sobre inventario publicado', async () => {
    const res = await getCatalog({ rarity: ['Illustration Rare'] });
    expect(res.data.length).toBeGreaterThan(0);
    expect(res.data.every((l) => l.card.rarity === 'Illustration Rare')).toBe(true);
  });

  it('getCatalog nunca devuelve grupos "precio pendiente" ni agotados (Compra = con precio y stock)', async () => {
    const res = await getCatalog({});
    expect(res.data.length).toBeGreaterThan(0);
    // v1.38-grouped-listings: cada GRUPO trae stockCount≥1 (vivo) y salePriceCents del grupo (nunca 0).
    expect(res.data.every((g) => g.stockCount >= 1 && g.displayPriceCents > 0)).toBe(true);
  });

  it('getCatalog filtra por rango de precio (centavos)', async () => {
    const res = await getCatalog({ maxPriceCents: 50000 });
    expect(res.data.every((l) => (l.displayPriceCents ?? 0) <= 50000)).toBe(true);
  });

  it('getCatalogFacets devuelve rarezas, sets con año (desc) y rango de precio', async () => {
    const f = await getCatalogFacets();
    expect(f.rarities.length).toBeGreaterThan(0);
    expect(f.sets.length).toBeGreaterThan(0);
    // sets ordenados por año descendente
    const years = f.sets.map((s) => s.year ?? 0);
    expect([...years].sort((a, b) => b - a)).toEqual(years);
    expect(f.price.currency).toBe('MXN');
  });

  it('getCatalogFacets expone las facetas de acabado (v1.6-finish)', async () => {
    const f = await getCatalogFacets();
    expect(f.finishes.length).toBeGreaterThan(0);
    // Todos los acabados de la faceta pertenecen al enum Finish.
    const valid = new Set(['normal', 'reverse_holo', 'holofoil', 'first_edition_holofoil']);
    expect(f.finishes.every((x) => valid.has(x))).toBe(true);
  });

  it('getCatalog filtra por acabado (v1.6-finish): solo listings de ese finish', async () => {
    const res = await getCatalog({ finish: 'reverse_holo' });
    expect(res.data.length).toBeGreaterThan(0);
    expect(res.data.every((l) => l.finish === 'reverse_holo')).toBe(true);
  });

  it('getPortfolioHistory devuelve serie ordenada + change con dirección', async () => {
    const h = await getPortfolioHistory('1m');
    expect(h.range).toBe('1m');
    expect(h.points.length).toBeGreaterThan(1);
    expect(['up', 'down', 'flat']).toContain(h.change.direction);
    // fechas ascendentes
    const dates = h.points.map((p) => p.date);
    expect([...dates].sort()).toEqual(dates);
  });

  it('buylist v2.0: la cotización sale de la CURVA sobre el mercado — la rareza NO la decide', async () => {
    // Ultra Rare y Common cotizan por el MISMO camino (curva sobre el mercado de su variante): la
    // rareza viaja como dato informativo del catálogo, no como selector de regla (criterio 84).
    const ultra = await getBuylistQuote({ cardId: 'c-milotic-fa', productType: 'raw', rawCondition: 'NM' });
    expect(ultra.rarity).toBe('Ultra Rare');
    expect(ultra.priceBasis).toBe('market');
    expect(ultra.quote.status).toBe('cotizada');
    // ref MX$2,100 > último punto (MX$500) ⇒ tramo plano final 50% ⇒ MX$1,050.
    expect(ultra.quote.quotedPriceCents).toBe(105_000);

    const common = await getBuylistQuote({ cardId: 'c-pikachu', productType: 'raw', rawCondition: 'NM' });
    expect(common.rarity).toBe('Common');
    expect(common.priceBasis).toBe('market');
    // Una Common cara deja de cotizar al bin de bulk: el mercado manda (era el bug de P-48).
    // ref MX$95 cae en el tramo $25→$100 ⇒ pct interpolado 39.33% ⇒ MX$37.36.
    expect(common.quote.quotedPriceCents).toBe(3_736);
  });

  /**
   * El mock del cotizador INTERPOLA (v2.1.7). Antes aplicaba el pct del primer punto a todo el
   * dominio: QA midió **67% de diferencia** contra el backend vivo (MX$300 vs MX$500 para un
   * mercado de MX$1,000) con constantes idénticas — divergencia pura de evaluación. Este test fija
   * que el modo demo reproduce la **prueba de mesa normativa** del eje de compra (ARCHITECTURE
   * §4.36.1), que es lo que lo vuelve una demo honesta en vez de una cifra inventada.
   *
   * Sigue sin ser la autoridad: el monto que se paga lo deriva SIEMPRE el backend (SEC-A1).
   */
  it('el mock del cotizador reproduce la prueba de mesa de COMPRA (§4.36.1)', () => {
    const table: [number, number][] = [
      [50, 100], // gana el bin
      [1_000, 300], // 30% (tramo plano inicial)
      [2_500, 750], // 30% (punto exacto)
      [10_000, 4_000], // 40% (punto exacto)
      [30_000, 13_500], // 45% interpolado
      [50_000, 25_000], // 50% (punto exacto)
    ];
    for (const [marketCents, expected] of table) {
      expect(fx.mockDemoBuyQuote(marketCents).cents, `mercado ${marketCents}`).toBe(expected);
    }
    // Sin dato de mercado NO se cotiza: el bin no rellena el hueco (§4.36.0).
    expect(fx.mockDemoBuyQuote(null)).toEqual({ cents: null, basis: 'pending' });
  });

  it('buylist v2.0: `appliedRule` YA NO existe en la respuesta (no hay reglas, hay curva)', async () => {
    const q = await getBuylistQuote({ cardId: 'c-pikachu', productType: 'raw', rawCondition: 'NM' });
    expect('appliedRule' in q).toBe(false);
  });

  it('buylist: carta sin market price (Zapdos) escala a precio pendiente (adquisición)', async () => {
    const q = await getBuylistQuote({ cardId: 'c-zapdos', productType: 'raw', rawCondition: 'NM' });
    expect(q.quote.status).toBe('precio_pendiente');
    expect(q.quote.quotedPriceCents).toBeNull();
  });

  it('buylist v2.0: el acabado YA NO selecciona regla — solo elige DE QUÉ VARIANTE se lee el mercado', async () => {
    const q = await getBuylistQuote({
      cardId: 'c-pikachu',
      productType: 'raw',
      rawCondition: 'NM',
      finish: 'reverse_holo',
    });
    expect(q.finish).toBe('reverse_holo');
    expect(q.priceBasis).toBe('market');
    // Mismo cálculo que en `normal`, sobre el mercado del reverse (ref × 1.25 = MX$118.75 en el
    // mock): el acabado dejó de tener regla de precio propia (§N.4). Con el pct interpolado del
    // tramo $25→$100 ⇒ MX$48.06.
    expect(q.quote.quotedPriceCents).toBe(4_806);
  });

  it('buylist (v1.6-finish): sin finish la respuesta ecoa el default normal', async () => {
    const q = await getBuylistQuote({ cardId: 'c-pikachu', productType: 'raw', rawCondition: 'NM' });
    expect(q.finish).toBe('normal');
    expect(q.priceBasis).toBe('market');
  });

  // ---- Batch quote (contrato §6 · POST /buylist/quote/batch, v1.15) ----
  it('batchQuote (v1.15): cotiza N cartas en 1 request, ecoando index/cardId y el MISMO monto que el por-carta', async () => {
    const res = await batchQuote([
      { cardId: 'c-pikachu', productType: 'raw', rawCondition: 'NM' },
      { cardId: 'c-charizard', productType: 'raw', rawCondition: 'NM' },
    ]);
    expect(res.results).toHaveLength(2);
    // index 0 = correlación posicional; cardId ecoado.
    const r0 = res.results[0];
    expect(r0).toMatchObject({ index: 0, cardId: 'c-pikachu', ok: true });
    if (r0.ok) expect(r0.quote.quotedPriceCents).toBe(3_736);
    const r1 = res.results[1];
    expect(r1).toMatchObject({ index: 1, cardId: 'c-charizard', ok: true });
    // Coincide EXACTAMENTE con el quote por-carta (misma función de precio).
    const single = await getBuylistQuote({ cardId: 'c-charizard', productType: 'raw', rawCondition: 'NM' });
    if (r1.ok) expect(r1.quote.quotedPriceCents).toBe(single.quote.quotedPriceCents);
  });

  it('batchQuote (v1.15): TOLERANTE por-ítem — una carta inexistente sale ok:false NOT_FOUND sin tumbar las demás', async () => {
    const res = await batchQuote([
      { cardId: 'c-pikachu', productType: 'raw', rawCondition: 'NM' },
      { cardId: 'c-does-not-exist', productType: 'raw', rawCondition: 'NM' },
    ]);
    // HTTP 200 con resultado/error por índice: la válida cotiza; la inválida trae su error.
    const ok = res.results[0];
    const bad = res.results[1];
    expect(ok.ok).toBe(true);
    expect(bad).toMatchObject({ index: 1, cardId: 'c-does-not-exist', ok: false });
    if (!bad.ok) expect(bad.error.code).toBe('NOT_FOUND');
  });

  it('batchQuote (v1.15): acabado fuera de availableFinishes sale ok:false FINISH_NOT_AVAILABLE (por-ítem, SEC-A1)', async () => {
    // Pikachu (Base Set) NO tiene holofoil disponible → error de ESE ítem, no del lote.
    const res = await batchQuote([
      { cardId: 'c-pikachu', productType: 'raw', rawCondition: 'NM', finish: 'holofoil' },
    ]);
    const r = res.results[0];
    expect(r).toMatchObject({ index: 0, cardId: 'c-pikachu', ok: false });
    if (!r.ok) expect(r.error.code).toBe('FINISH_NOT_AVAILABLE');
  });

  it('batchQuote (v1.15): vacío o sobre-cap (>50) es error de request (400 VALIDATION_ERROR)', async () => {
    await expect(batchQuote([])).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
    const overCap = Array.from({ length: BUYLIST_QUOTE_BATCH_MAX + 1 }, () => ({
      cardId: 'c-pikachu',
      productType: 'raw' as const,
      rawCondition: 'NM' as const,
    }));
    await expect(batchQuote(overCap)).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
  });

  it('presignUpload (mock) devuelve maxBytes como tope de tamaño del presign', async () => {
    const p = await presignUpload({ purpose: 'kyc_ine', contentType: 'image/jpeg', contentLength: 1234 });
    expect(p.uploadKey).toMatch(/^kyc_ine\//);
    expect(p.method).toBe('PUT');
    // El presign trae el límite de tamaño (fuente única de verdad en cliente).
    expect(typeof p.maxBytes).toBe('number');
    expect(p.maxBytes).toBeGreaterThan(0);
  });

  it('loginWithGoogle (mock, cuenta existente) deja sesión y marca authProvider=google', async () => {
    setToken(null);
    window.localStorage.setItem('tcg.mock.googleExisting', '1');
    const res = await loginWithGoogle('mock-id-token');
    window.localStorage.removeItem('tcg.mock.googleExisting');
    if ('pendingSignup' in res) throw new Error('esperaba sesión');
    expect(res.user.authProvider).toBe('google');
    expect(getToken()).toBe('mock.session.token');
    // §CELULAR: cuenta vieja sin celular ⇒ la puerta del layout lo pedirá.
    expect(res.user.phoneRequired).toBe(true);
    // La sesión no se filtra a las pruebas de dinero de abajo (que correrían con `phoneRequired:true`).
    window.localStorage.removeItem('tcg.user');
  });

  it('§CELULAR-ALTA loginWithGoogle (mock, correo nuevo) NO deja sesión: devuelve pendingSignup', async () => {
    setToken(null);
    window.localStorage.removeItem('tcg.user');
    const res = await loginWithGoogle('mock-id-token');
    expect('pendingSignup' in res).toBe(true);
    expect(getToken()).toBeNull();
    expect(window.localStorage.getItem('tcg.user')).toBeNull();
  });

  it('§CELULAR-ALTA completeGoogleSignup (mock): celular válido ⇒ sesión con phoneRequired:false; token malo ⇒ SIGNUP_EXPIRED; celular falso ⇒ PHONE_INVALID', async () => {
    await expect(completeGoogleSignup({ signupToken: 'viejo', phone: '5512345678', firstName: 'Ana', lastName: 'López' })).rejects.toMatchObject({ code: 'SIGNUP_EXPIRED', status: 401 });
    await expect(completeGoogleSignup({ signupToken: 'mock-signup-token', phone: '0000000000', firstName: 'Ana', lastName: 'López' })).rejects.toMatchObject({ code: 'PHONE_INVALID', status: 422 });
    const res = await completeGoogleSignup({ signupToken: 'mock-signup-token', phone: '+52 55 8821 4739', firstName: 'Ana', lastName: 'López' });
    expect(res.user.phoneRequired).toBe(false);
    expect(res.user.phone).toBe('5588214739');
    window.localStorage.removeItem('tcg.user');
  });

  it('§CELULAR (mock): con phoneRequired las rutas de dinero responden 422 PHONE_REQUIRED antes de cualquier efecto', async () => {
    window.localStorage.setItem(
      'tcg.user',
      JSON.stringify({ id: 'u', email: 'g@example.com', name: 'G', role: 'customer', locale: 'es', phoneRequired: true }),
    );
    try {
      for (const call of [
        () => createCheckoutSession(['x']),
        () => createSellRequest({ items: [], addressId: 'addr-1' } as never),
      ]) {
        await expect(call()).rejects.toMatchObject({ status: 422, code: 'PHONE_REQUIRED' });
      }
    } finally {
      window.localStorage.removeItem('tcg.user');
    }
  });
});

describe('api (rama mock) · §NOMBRE-APELLIDO (NA-3/NA-4/NA-6/NA-7)', () => {
  const stored = (extra: Record<string, unknown>) =>
    window.localStorage.setItem(
      'tcg.user',
      JSON.stringify({ id: 'u', email: 'jcsainz95@gmail.com', name: 'jcsainz', role: 'customer', locale: 'es', ...extra }),
    );
  afterEach(() => window.localStorage.removeItem('tcg.user'));

  it('NA-4: con nameRequired las rutas de dinero responden 422 NAME_REQUIRED (details.field=firstName) antes de cualquier efecto', async () => {
    stored({ nameRequired: true, phoneRequired: false });
    await expect(createCheckoutSession(['x'])).rejects.toMatchObject({ status: 422, code: 'NAME_REQUIRED', details: { field: 'firstName' } });
    await expect(createSellRequest({ items: [], addressId: 'addr-1' } as never)).rejects.toMatchObject({ code: 'NAME_REQUIRED' });
  });

  it('NA-7: updateMe con un solo campo ⇒ 400 pair_required; con la pareja inválida ⇒ 400 con field y reason', async () => {
    stored({ nameRequired: true });
    const { updateMe } = await import('./api');
    await expect(updateMe({ firstName: 'Ana' })).rejects.toMatchObject({ status: 400, details: { field: 'lastName', reason: 'pair_required' } });
    await expect(updateMe({ firstName: 'Juan2', lastName: 'Pérez' })).rejects.toMatchObject({ status: 400, details: { field: 'firstName', reason: 'bad_chars' } });
    await expect(updateMe({ firstName: 'Ana', lastName: 'jcsainz' })).rejects.toMatchObject({ details: { field: 'lastName', reason: 'looks_like_username' } });
  });

  it('NA-6: la pareja válida deriva `name`, marca nameSource=user y apaga nameRequired; luego las rutas de dinero ya no piden nombre', async () => {
    stored({ nameRequired: true, nameSuggestion: null, phoneRequired: false });
    const { updateMe } = await import('./api');
    const me = await updateMe({ firstName: ' María  José ', lastName: 'de la Garza Pérez' });
    expect(me).toMatchObject({
      name: 'María José de la Garza Pérez',
      firstName: 'María José',
      lastName: 'de la Garza Pérez',
      nameSource: 'user',
      nameRequired: false,
      nameSuggestion: null,
    });
    await expect(createCheckoutSession(['x'])).resolves.toBeDefined();
  });

  it('NA-3: register y el alta solo-correo guardan `name` derivado de las dos casillas', async () => {
    const { register, registerEmailOnly } = await import('./api');
    const a = await register({ email: 'ana@x.mx', password: 'Abcdef123!', firstName: 'Ana', lastName: 'López', phone: '5512345678' });
    expect(a.user).toMatchObject({ name: 'Ana López', firstName: 'Ana', lastName: 'López', nameRequired: false });
    const b = await registerEmailOnly({ email: 'bea@x.mx', firstName: 'Bea', lastName: 'Ruiz' });
    expect(b.user).toMatchObject({ name: 'Bea Ruiz', firstName: 'Bea', lastName: 'Ruiz' });
    window.localStorage.removeItem('tcg.user');
  });

  it('NA-8: el alta Google valida la pareja y nunca fabrica el nombre del correo', async () => {
    await expect(
      completeGoogleSignup({ signupToken: 'mock-signup-token', phone: '5588214739', firstName: 'google', lastName: 'user2' }),
    ).rejects.toMatchObject({ status: 400, details: { field: 'lastName' } });
    const ok = await completeGoogleSignup({ signupToken: 'mock-signup-token', phone: '5588214739', firstName: 'Nora', lastName: 'Ruiz' });
    expect(ok.user).toMatchObject({ name: 'Nora Ruiz', firstName: 'Nora', lastName: 'Ruiz' });
  });

  it('§6: la dirección de cuenta valida cada parte (reglas 1–4) y guarda recipientName unido; PATCH con la pareja re-une', async () => {
    const { createAddress, updateAddress } = await import('./api');
    const base = { line1: 'Calle 1', neighborhood: 'Centro', city: 'CDMX', state: 'CDMX', postalCode: '06000', country: 'MX', phone: '5512345678' };
    await expect(createAddress({ ...base, recipientFirstName: 'Ana', recipientLastName: 'x' })).rejects.toMatchObject({
      status: 400,
      details: { field: 'recipientLastName', reason: 'too_short' },
    });
    const made = await createAddress({ ...base, recipientFirstName: ' Tía ', recipientLastName: 'Rosa  Núñez' });
    expect(made.recipientName).toBe('Tía Rosa Núñez');
    const patched = await updateAddress(made.id, { recipientFirstName: 'Rosa', recipientLastName: 'Núñez' });
    expect(patched.recipientName).toBe('Rosa Núñez');
  });

  it('B-1: el mock de PATCH dirección rechaza `recipientName` suelto (400 use_first_last) y la pareja a medias (pair_required), como el servidor', async () => {
    const { createAddress, updateAddress } = await import('./api');
    const base = { line1: 'Calle 1', neighborhood: 'Centro', city: 'CDMX', state: 'CDMX', postalCode: '06000', country: 'MX', phone: '5512345678' };
    const made = await createAddress({ ...base, recipientFirstName: 'Ana', recipientLastName: 'López' });
    await expect(updateAddress(made.id, { recipientName: 'Ana López' })).rejects.toMatchObject({
      status: 400,
      details: { field: 'recipientName', reason: 'use_first_last' },
    });
    await expect(updateAddress(made.id, { recipientFirstName: 'Ana' })).rejects.toMatchObject({ status: 400, details: { reason: 'pair_required' } });
  });

  it('I-2: el mock de account-setup y set-password rechaza `name` suelto (use_first_last)', async () => {
    const { accountSetup } = await import('./api');
    await expect(accountSetup({ token: 'ok', name: 'Ana López', password: 'longenough1' } as never)).rejects.toMatchObject({
      status: 400,
      details: { reason: 'use_first_last' },
    });
  });
});

describe('api (rama mock) · M1 gestión de inventario (Ola 2)', () => {
  it('getAdminInventory pagina y filtra por status/zone/q (contrato §M1)', async () => {
    const all = await getAdminInventory();
    expect(all.page).toBe(1);
    expect(all.total).toBe(all.data.length);

    const listed = await getAdminInventory({ status: 'listed' });
    expect(listed.data.length).toBeGreaterThan(0);
    expect(listed.data.every((i) => i.status === 'listed')).toBe(true);

    const byFolio = await getAdminInventory({ q: 'inv-000110' });
    expect(byFolio.data.map((i) => i.folio)).toEqual(['INV-000110']);

    const byZone = await getAdminInventory({ zone: 'customer_custody' });
    expect(byZone.data.every((i) => i.location?.zone === 'customer_custody')).toBe(true);
  });

  it('getAdminInventoryItem devuelve el detalle + historial de movimientos', async () => {
    const detail = await getAdminInventoryItem('inv-1001');
    expect(detail.folio).toBe('INV-000101');
    expect(detail.movements.length).toBeGreaterThan(0);
    expect(detail.movements.some((m) => m.reason === 'alta')).toBe(true);
  });

  it('updateInventoryItem publica con listPriceCents y bloquea gradeada sin cert (mock de la invariante v1.2)', async () => {
    const updated = await updateInventoryItem('inv-1010', { status: 'listed', listPriceCents: 123456 });
    expect(updated.status).toBe('listed');
    expect(updated.listPriceCents).toBe(123456);
    // Revertir para no ensuciar otros asserts del archivo.
    await updateInventoryItem('inv-1010', { status: 'in_stock' });

    // Gradeada publicada exige certNumber: vaciarlo y publicar debe fallar 422.
    await expect(
      updateInventoryItem('inv-1001', { status: 'listed', certNumber: '' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('moveInventoryItem cambia la ubicación y registra el movimiento (reason=move)', async () => {
    const moved = await moveInventoryItem('inv-1010', { toLocationId: 'loc-1', note: 'reacomodo' });
    expect(moved.location?.id).toBe('loc-1');
    const detail = await getAdminInventoryItem('inv-1010');
    expect(detail.movements[0]).toMatchObject({ reason: 'move', toLocationId: 'loc-1', note: 'reacomodo' });
  });

  it('markInventoryItem marca perdida/dañada y registra el movimiento', async () => {
    const marked = await markInventoryItem('inv-1010', { mark: 'damaged', note: 'esquina doblada' });
    expect(marked.status).toBe('damaged');
    const detail = await getAdminInventoryItem('inv-1010');
    expect(detail.movements[0]).toMatchObject({ reason: 'damaged', toStatus: 'damaged' });
  });

  it('createLocation deriva label = box-row-slot y la deja disponible en getLocations', async () => {
    const created = await createLocation({ zone: 'platform_stock', box: 'C77', row: 'F03', slot: 'S09' });
    expect(created.label).toBe('C77-F03-S09');
    const byLocation = await getAdminInventory({ locationId: created.id });
    expect(byLocation.total).toBe(0);
  });
});

// ---- WS-F · flujos de dinero del cliente (rama MOCK) ----
describe('api (rama mock) · WS-F checkout + shipments + direcciones', () => {
  it('createCheckoutSession devuelve orderId, breakdown y stripe.clientSecret (contrato §4)', async () => {
    // v1.38-grouped-listings: el catálogo devuelve GRUPOS; el add-to-cart de 1 usa la pieza
    // representativa (más barata). El carrito/checkout sigue por-pieza (inventoryItemId).
    const group = (await getCatalog({})).data[0];
    const res = await createCheckoutSession([group.representativeInventoryItemId]);
    expect(res.orderId).toMatch(/^ord-/);
    expect(res.stripe?.clientSecret).toBeTruthy();
    expect(res.stripe?.paymentIntentId).toBeTruthy();
    // D9: la comisión va dentro del precio ⇒ compra a bóveda: total = subtotal = precio exhibido, sin comisión encima.
    expect(res.breakdown.processingFeeCents).toBe(0);
    expect(res.breakdown.totalCents).toBe(group.displayPriceCents);
  });

  it('createShipment cobra el envío settled y devuelve clientSecret; MX-only y ITEM_NOT_SETTLED', async () => {
    // inv-1002 (Blastoise) es settled; addr-1 es MX en fixtures.
    const res = await createShipment(['inv-1002'], 'addr-1');
    expect(res.shipmentId).toMatch(/^shp-/);
    expect(res.status).toBe('solicitado');
    expect(res.stripe?.clientSecret).toBeTruthy();
    expect(res.breakdown.subtotalCents).toBe(17500); // tarifa fija MX$175

    // inv-1006 (Latias) es pending → 422 ITEM_NOT_SETTLED.
    await expect(createShipment(['inv-1006'], 'addr-1')).rejects.toMatchObject({
      code: 'ITEM_NOT_SETTLED',
      status: 422,
    });
  });

  it('CRUD de direcciones: list → create (MX) → set default → delete (contrato §1)', async () => {
    const before = await listAddresses();
    const created = await createAddress({
      recipientFirstName: 'Ana', recipientLastName: 'López',
      line1: 'Calle 5 de Mayo 10',
      neighborhood: 'americana', // v1.81: de la lista del CP; se guarda la grafía canónica
      city: 'tecleada',
      state: 'tecleado',
      postalCode: '44100',
      country: 'MX',
      phone: '3312345678',
      isDefault: true,
    });
    // v1.81 (§M4-SHIP.19.5): colonia, municipio y estado CANÓNICOS del CP; `complete` derivado.
    expect(created).toMatchObject({ neighborhood: 'Americana', city: 'Guadalajara', state: 'Jalisco', references: null, complete: true });
    expect(created.id).toBeTruthy();
    const after = await listAddresses();
    expect(after.length).toBe(before.length + 1);
    // isDefault=true deja como no-default a las demás.
    expect(after.filter((a) => a.isDefault).length).toBe(1);

    // v1.81: con colonia, tocar la ciudad vuelve a escribir el municipio canónico del CP.
    const updated = await updateAddress(created.id, { city: 'Cholula' });
    expect(updated.city).toBe('Guadalajara');

    await deleteAddress(created.id);
    const final = await listAddresses();
    expect(final.find((a) => a.id === created.id)).toBeUndefined();
  });

  it('createAddress rechaza país != MX (422 ADDRESS_NOT_MX)', async () => {
    await expect(
      createAddress({
        recipientFirstName: 'Ana', recipientLastName: 'López',
        line1: '5th Ave 1',
        neighborhood: 'Midtown',
        city: 'NYC',
        state: 'NY',
        postalCode: '10001',
        country: 'US',
        phone: '2120000000',
      }),
    ).rejects.toMatchObject({ code: 'ADDRESS_NOT_MX', status: 422 });
  });
});

describe('api (rama mock) · WS-F Pass 2 (F4/F5/F6)', () => {
  it('F4 · updateAdminShipmentStatus permite la transición legal y devuelve el nuevo estado', async () => {
    // shp-7001 está en `enviado`; enviado→entregado es legal (tabla TRANSITIONS).
    const res = await updateAdminShipmentStatus('shp-7001', 'entregado');
    expect(res.status).toBe('entregado');
  });

  it('F4 · updateAdminShipmentStatus rechaza una transición ilegal con 409 CONFLICT', async () => {
    // shp-7002 está en `entregado` (terminal): cualquier transición es ilegal.
    await expect(updateAdminShipmentStatus('shp-7002', 'picking')).rejects.toMatchObject({
      code: 'CONFLICT',
      status: 409,
    });
  });

  it('F5 · respondSellRequest accept mueve los ítems `ajustada` → `aprobada`', async () => {
    const res = await respondSellRequest('sr-3002', 'accept');
    expect(res.status).toBe('aprobada');
    const list = await getSellRequests();
    const req = list.find((r) => r.sellRequestId === 'sr-3002')!;
    expect(req.items.every((it) => it.itemStatus !== 'ajustada')).toBe(true);
    expect(req.items.some((it) => it.itemStatus === 'aprobada')).toBe(true);
  });

  it('§PNL.1 · createDispute ya no existe en el cliente (POST /disputes ⇒ 410): nadie puede llamarlo', async () => {
    const mod = await import('./api');
    expect('createDispute' in mod).toBe(false);
  });

  it('§PNL.1 · getSupportContact (mock) devuelve un buzón no vacío', async () => {
    const res = await getSupportContact();
    expect(res.contact).toContain('@');
  });

  // ---- v1.18-buylist-rejects (§M5) ----
  it('v1.18 · decideBuylistItem reject SIN motivo (o corto) → 400 VALIDATION_ERROR (espeja al backend)', async () => {
    await expect(decideBuylistItem('sri-9', { decision: 'reject' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      status: 400,
    });
    await expect(
      decideBuylistItem('sri-9', { decision: 'reject', reason: 'ab' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', status: 400 });
  });

  it('v1.18 · reject con motivo fija rejectedAt + plazos (7d/30d), anula el precio aprobado y aparece en rejected-items', async () => {
    const res = await decideBuylistItem('sri-9', {
      decision: 'reject',
      reasonCode: 'other',
      reason: 'no es NM: doblez central',
    });
    expect(res.itemStatus).toBe('rechazada');
    expect(res.rejectionReason).toBe('no es NM: doblez central');
    expect(res.approvedPriceCents).toBeUndefined();
    expect(res.rejectedAt).toBeTruthy();
    const DAY = 24 * 3600 * 1000;
    const t0 = new Date(res.rejectedAt!).getTime();
    expect(new Date(res.returnDeadlineAt!).getTime()).toBe(t0 + 7 * DAY);
    expect(new Date(res.abandonDeadlineAt!).getTime()).toBe(t0 + 30 * DAY);

    // La pestaña «Piezas rechazadas» (transversal) lo lista con seller + reason + plazos.
    const page = await getAdminRejectedBuylistItems();
    const row = page.data.find((r) => r.id === 'sri-9')!;
    expect(row).toBeTruthy();
    expect(row.sellRequestId).toBe('sr-3002');
    expect(row.seller?.email).toContain('@');
    expect(row.reason).toBe('no es NM: doblez central');
    expect(row.returnDeadlineAt).toBe(res.returnDeadlineAt);
    expect(row.abandonDeadlineAt).toBe(res.abandonDeadlineAt);
  });

  it('F2b · reject SIN reasonCode ⇒ 400 field=reasonCode (el rechazo siempre lleva causa)', async () => {
    await expect(decideBuylistItem('sri-1', { decision: 'reject', reason: 'no es NM' })).rejects.toMatchObject({
      status: 400,
      details: { field: 'reasonCode' },
    });
  });

  it('F2b · «No llegó» no sale en rejected-items (nada que recoger) y no trae pickup', async () => {
    const res = await decideBuylistItem('sri-f2-4', { decision: 'reject', reasonCode: 'not_received' });
    expect(res.rejectionCode).toBe('not_received');
    expect(res.pickup).toBeNull();
    const page = await getAdminRejectedBuylistItems();
    expect(page.data.find((r) => r.id === 'sri-f2-4')).toBeUndefined();
  });
});

// ---- WS-F · rama REAL (fetch stubeado, config.useMocks=false) ----
describe('api (rama REAL) · WS-F endpoints, headers y errores', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  const originalUseMocks = config.useMocks;

  function makeRes(status: number, body: unknown) {
    return { status, ok: status >= 200 && status < 300, headers: new Headers(), json: async () => body } as unknown as Response;
  }

  beforeEach(() => {
    config.useMocks = false;
    setToken('access-token'); // evita interceptor de refresh; añade Authorization
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    config.useMocks = originalUseMocks;
    setToken(null);
    vi.unstubAllGlobals();
  });

  it('createCheckoutSession → POST /checkout/session con Idempotency-Key', async () => {
    fetchMock.mockResolvedValueOnce(
      makeRes(201, {
        orderId: 'ord-1',
        breakdown: { subtotalCents: 1000, ivaCents: 160, ivaRatePct: 16, processingFeeCents: 90, totalCents: 1250, currency: 'MXN' },
        stripe: { paymentIntentId: 'pi_1', clientSecret: 'pi_1_secret' },
      }),
    );
    const res = await createCheckoutSession(['inv-1'], 'bp-1');
    expect(res.stripe?.clientSecret).toBe('pi_1_secret');

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/checkout/session');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ inventoryItemIds: ['inv-1'], billingProfileId: 'bp-1' });
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();
  });

  it('createCheckoutSession propaga 403 EMAIL_NOT_VERIFIED (banner de verificación en la vista)', async () => {
    fetchMock.mockResolvedValueOnce(
      makeRes(403, { error: { code: 'EMAIL_NOT_VERIFIED', message: 'verify email' } }),
    );
    await expect(createCheckoutSession(['inv-1'])).rejects.toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
      status: 403,
    });
  });

  it('createShipment → POST /shipments con Idempotency-Key y propaga 403 EMAIL_NOT_VERIFIED', async () => {
    fetchMock.mockResolvedValueOnce(
      makeRes(201, {
        shipmentId: 'shp-1',
        status: 'solicitado',
        breakdown: { subtotalCents: 17500, ivaCents: 2800, ivaRatePct: 16, processingFeeCents: 900, totalCents: 21200, currency: 'MXN' },
        stripe: { paymentIntentId: 'pi_s', clientSecret: 'pi_s_secret' },
      }),
    );
    const res = await createShipment(['inv-1002'], 'addr-1');
    expect(res.stripe?.clientSecret).toBe('pi_s_secret');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/shipments');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ inventoryItemIds: ['inv-1002'], addressId: 'addr-1' });
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBeTruthy();

    fetchMock.mockResolvedValueOnce(
      makeRes(403, { error: { code: 'EMAIL_NOT_VERIFIED', message: 'verify email' } }),
    );
    await expect(createShipment(['inv-1002'], 'addr-1')).rejects.toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
      status: 403,
    });
  });

  it('direcciones REAL: list (unwrap data), create (POST), update (PATCH), delete (DELETE 204)', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { data: [{ id: 'a1', line1: 'x', city: 'c', state: 's', postalCode: '00000', country: 'MX', phone: '5550000000' }] }));
    const list = await listAddresses();
    expect(list).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/users/me/addresses');

    fetchMock.mockResolvedValueOnce(makeRes(201, { id: 'a2', line1: 'y', city: 'c', state: 's', postalCode: '11111', country: 'MX', phone: '5551111111' }));
    await createAddress({ recipientFirstName: 'Ana', recipientLastName: 'Pérez', line1: 'y', neighborhood: 'n', city: 'c', state: 's', postalCode: '11111', country: 'MX', phone: '5551111111' });
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');

    fetchMock.mockResolvedValueOnce(makeRes(200, { id: 'a2', line1: 'y', city: 'c', state: 's', postalCode: '11111', country: 'MX', phone: '5551111111', isDefault: true }));
    const upd = await updateAddress('a2', { isDefault: true });
    expect(upd.isDefault).toBe(true);
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(String(fetchMock.mock.calls[2][0])).toContain('/users/me/addresses/a2');

    fetchMock.mockResolvedValueOnce(makeRes(204, {}));
    await deleteAddress('a2');
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
  });

  it('F4 · updateAdminShipmentStatus → PATCH /admin/shipments/:id/status body { to }', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { id: 'shp-1', status: 'enviado' }));
    const res = await updateAdminShipmentStatus('shp-1', 'enviado');
    expect(res.status).toBe('enviado');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/admin/shipments/shp-1/status');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({ to: 'enviado' });
  });

  it('F5 · respondSellRequest → POST /buylist/requests/:id/respond body { decision }', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { id: 'sr-1', status: 'aprobada' }));
    const res = await respondSellRequest('sr-1', 'accept');
    expect(res.status).toBe('aprobada');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/buylist/requests/sr-1/respond');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ decision: 'accept' });
  });

  it('v1.18 · getAdminRejectedBuylistItems → GET /admin/buylist/rejected-items con paginación y userId', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { data: [], page: 2, pageSize: 50, total: 0 }));
    await getAdminRejectedBuylistItems({ page: 2, pageSize: 50, userId: 'u-1' });
    const [url] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/admin/buylist/rejected-items');
    expect(String(url)).toContain('page=2');
    expect(String(url)).toContain('pageSize=50');
    expect(String(url)).toContain('userId=u-1');
  });

  it('v1.18 · decideBuylistItem reject → PATCH con body { decision, reason } (contrato §M5)', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { id: 'sri-1', itemStatus: 'rechazada' }));
    await decideBuylistItem('sri-1', { decision: 'reject', reason: 'no es NM: esquina doblada' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/admin/buylist/items/sri-1/decision');
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({
      decision: 'reject',
      reason: 'no es NM: esquina doblada',
    });
  });

  it('§PNL.1 · getSupportContact → GET /support/contact (sin cuerpo) y devuelve `{ contact }` tal cual', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { contact: 'otro@x' }));
    const res = await getSupportContact();
    expect(res).toEqual({ contact: 'otro@x' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/support\/contact$/);
    expect(init.method ?? 'GET').toBe('GET');
  });

  it('§PNL.2 · refundDeliveredItem → POST /admin/orders/:id/items/:orderItemId/refund-delivered, cuerpo sin amountCents', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(201, { refund: { id: 'pr-1' } }));
    await refundDeliveredItem('ord-1', 'oi-1', { reason: 'not_arrived', note: 'abc', expectedRefundCents: 31458 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/admin\/orders\/ord-1\/items\/oi-1\/refund-delivered$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ reason: 'not_arrived', note: 'abc', expectedRefundCents: 31458 });
  });

  it('§PNL.3 · preview → GET …/withdrawal-delivered/preview?shipmentItemId&amountCents; create → POST …/withdrawal-delivered', async () => {
    fetchMock.mockResolvedValueOnce(makeRes(200, { amountCents: 100 }));
    await previewWithdrawalDeliveredRefund('sit-1', 100);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/admin\/manual-refunds\/withdrawal-delivered\/preview\?shipmentItemId=sit-1&amountCents=100$/);
    fetchMock.mockResolvedValueOnce(makeRes(200, { amountCents: null }));
    await previewWithdrawalDeliveredRefund('sit-1', null);
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/preview\?shipmentItemId=sit-1$/);
    fetchMock.mockResolvedValueOnce(makeRes(201, { manualRefund: { id: 'mr-1' } }));
    await createWithdrawalDeliveredRefund({ shipmentItemId: 'sit-1', reason: 'not_arrived', note: 'abc', amountCents: 100 });
    const [url, init] = fetchMock.mock.calls[2];
    expect(String(url)).toMatch(/\/admin\/manual-refunds\/withdrawal-delivered$/);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body as string)).toEqual({ shipmentItemId: 'sit-1', reason: 'not_arrived', note: 'abc', amountCents: 100 });
  });

  it('F6 · getDisputes → GET /disputes (unwrap data)', async () => {
    fetchMock.mockResolvedValueOnce(
      makeRes(200, {
        data: [
          { id: 'dsp-1', inventoryItemId: 'inv-1', type: 'condition_raw', status: 'abierta', description: 'x', deadlineAt: '2026-08-24T00:00:00Z', createdAt: '2026-08-17T00:00:00Z' },
        ],
      }),
    );
    const list = await getDisputes();
    expect(list).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/disputes');
    expect(fetchMock.mock.calls[0][1].method ?? 'GET').toBe('GET');
  });
});

/**
 * v1.51.4/v1.51.5 (D41/D43) + v1.51.3 (D36/D37) — el ESPEJO mock de la política del cotizador y
 * de las tres puertas nuevas de `POST /buylist/requests`. Si el mock deja de espejar el contrato,
 * la UI se prueba contra una mentira: por eso el shape se afirma campo por campo.
 */
describe('api · buylist quote-policy (D43) y las puertas de POST /buylist/requests (D36/D37)', () => {
  const ITEMS = [{ cardId: 'c-charizard', productType: 'raw' as const, rawCondition: 'NM' as const }];

  it('getBuylistQuotePolicy devuelve el mínimo y solo los diales de idioma de §BUYLIST-ES (⛔ sin `shippingFeeCents`)', async () => {
    const policy = await getBuylistQuotePolicy();
    // La lista de lo que NO lleva es CERRADA: cualquier dial extra en ruta pública es un defecto.
    expect(Object.keys(policy)).toEqual(['minimumRequestCents', 'spanishEnabled', 'leagueEnabled', 'spanishPenaltyPct']);
    expect(typeof policy.minimumRequestCents).toBe('number');
    expect('shippingFeeCents' in policy).toBe(false);
  });

  it('getBuylistQuotePolicy REAL → GET /buylist/quote-policy (sin body, sin params)', async () => {
    const originalUseMocks = config.useMocks;
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ minimumRequestCents: 50000 }),
    } as unknown as Response);
    config.useMocks = false;
    vi.stubGlobal('fetch', fetchMock);
    try {
      await expect(getBuylistQuotePolicy()).resolves.toEqual({ minimumRequestCents: 50000 });
      const [url, init] = fetchMock.mock.calls[0];
      expect(String(url)).toContain('/buylist/quote-policy');
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.body).toBeUndefined();
    } finally {
      config.useMocks = originalUseMocks;
      vi.unstubAllGlobals();
    }
  });

  it('sin `addressId` NO se crea nada: 422 PICKUP_ADDRESS_REQUIRED (hermano de CLABE_REQUIRED)', async () => {
    await expect(
      // @ts-expect-error — el tipo YA lo exige; el test cubre al cliente desactualizado.
      createSellRequest({ items: ITEMS, clabe: '002010077777777771' }),
    ).rejects.toMatchObject({ status: 422, code: 'PICKUP_ADDRESS_REQUIRED' });
  });

  it('`addressId` ajeno o inexistente: 422 PICKUP_ADDRESS_NOT_FOUND (misma respuesta, anti-IDOR)', async () => {
    await expect(
      createSellRequest({ items: ITEMS, addressId: 'addr-de-otro', clabe: '002010077777777771' }),
    ).rejects.toMatchObject({ status: 422, code: 'PICKUP_ADDRESS_NOT_FOUND' });
  });

  it('con dirección propia crea la solicitud y devuelve el shape del contrato', async () => {
    const res = await createSellRequest({
      items: ITEMS,
      addressId: fx.mockAddresses[0].id,
      clabe: '002010077777777771',
    });
    expect(res.status).toBe('cotizada');
    expect(res.items).toHaveLength(1);
    expect(res.quotedTotalCents).toBeGreaterThan(0);
  });

  it('por debajo del mínimo: 422 BUYLIST_MINIMUM_NOT_MET con el `shortfallCents` del SERVIDOR', async () => {
    // Zapdos entra en `precio_pendiente` ⇒ aporta 0 al total ⇒ la solicitud no alcanza el mínimo.
    await expect(
      createSellRequest({
        items: [{ cardId: 'c-zapdos', productType: 'raw', rawCondition: 'NM', finish: 'holofoil' }],
        addressId: fx.mockAddresses[0].id,
        clabe: '002010077777777771',
      }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'BUYLIST_MINIMUM_NOT_MET',
      details: {
        minimumCents: fx.mockBuylistQuotePolicy.minimumRequestCents,
        totalCents: 0,
        shortfallCents: fx.mockBuylistQuotePolicy.minimumRequestCents,
      },
    });
  });
});

/**
 * v1.51 (M-46) — el DETALLE del vendedor y la RESPUESTA A LA OFERTA. Contrato §6.
 * Se prueban las dos ramas: la real (URL, método y **forma exacta del body**) y la mock
 * (que hace de servidor falso y replica la tabla de transición, incluidos sus dos `409`).
 */
describe('api · el ciclo de la oferta del buylist (contrato §6, v1.51)', () => {
  const originalUseMocks = config.useMocks;
  afterEach(() => {
    config.useMocks = originalUseMocks;
    setToken(null);
    vi.unstubAllGlobals();
  });

  it('rama REAL: offer-response manda EXACTAMENTE { decision } — ningún monto viaja (SEC-A1)', async () => {
    config.useMocks = false;
    setToken('access-token');
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ sellRequestId: 'sr-1', status: 'aceptada', isTerminal: false, offer: {} }),
    } as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    await respondToSellOffer('sr-1', 'accept');
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/buylist/requests/sr-1/offer-response');
    expect(init.method).toBe('POST');
    // La defensa es la FORMA del DTO: no hay campo de monto que manipular.
    expect(JSON.parse(init.body as string)).toEqual({ decision: 'accept' });
  });

  it('rama REAL: el detalle pega a GET /buylist/requests/:id', async () => {
    config.useMocks = false;
    setToken('access-token');
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ sellRequestId: 'sr-1', status: 'cotizada', isTerminal: false, items: [], offer: null }),
    } as unknown as Response);
    vi.stubGlobal('fetch', fetchMock);

    const res = await getSellRequest('sr-1');
    expect(String(fetchMock.mock.calls[0][0])).toContain('/buylist/requests/sr-1');
    expect(res.offer).toBeNull();
  });

  it('mock: el detalle trae la oferta con los tres montos y el desglose por línea', async () => {
    const res = await getSellRequest('sr-3003');
    expect(res.offer).not.toBeNull();
    expect(res.offer!.grossCents).toBe(102000);
    expect(res.offer!.shippingFeeCents).toBe(18000);
    expect(res.offer!.netCents).toBe(84000);
    expect(res.offer!.terms.perLineConditionLabel).toBeTruthy();
    // Criterio 118: las líneas `skip` SÍ se muestran, y sin monto.
    const skipped = res.offer!.lines.filter((l) => l.offerDecision === 'skip');
    expect(skipped).toHaveLength(1);
    expect(skipped[0].offeredPriceCents).toBeNull();
  });

  it('mock: la LISTA no reparte la oferta (v1.51.8: `offer` es solo del DETALLE)', async () => {
    const list = await getSellRequests();
    const row = list.find((r) => r.sellRequestId === 'sr-3003')!;
    expect(row).toBeDefined();
    expect('offer' in row).toBe(false);
    // …pero `isTerminal` sí viaja en las dos proyecciones.
    expect(row.isTerminal).toBe(false);
  });

  it('mock: 404 en una solicitud que no existe (el contrato no usa 403 aquí)', async () => {
    await expect(getSellRequest('sr-inexistente')).rejects.toMatchObject({ status: 404 });
  });

  it('mock: `accept` mueve a `aceptada` — NUNCA a `aprobada` (no habilita el pago)', async () => {
    // La rama mock MUTA la fila en memoria (igual que el backend muta la suya). Se restaura al
    // salir para no dejar el servidor falso en un estado que dependa del orden de las pruebas.
    const row = fx.mockSellRequests.find((r) => r.sellRequestId === 'sr-3003')!;
    const snapshot = { status: row.status, offerAcceptedAt: row.offerAcceptedAt };
    try {
      await runAcceptScenario();
    } finally {
      row.status = snapshot.status;
      row.offerAcceptedAt = snapshot.offerAcceptedAt;
    }
  });

  async function runAcceptScenario() {
    const res = await respondToSellOffer('sr-3003', 'accept');
    expect(res.status).toBe('aceptada');
    expect(res.acceptedAt).toBeTruthy();
    expect(res.isTerminal).toBe(false);
    // Segunda llamada: ya no hay oferta pendiente que responder.
    await expect(respondToSellOffer('sr-3003', 'accept')).rejects.toMatchObject({
      status: 409,
      code: 'OFFER_NOT_PENDING',
    });
  }
});
/**
 * **DT-Gd · el servidor falso no puede prometer más que el backend real** (ARCHITECTURE §4.41.5
 * y §4.41.6, contrato `GET /catalog/sets` / `GET /buylist/sets`).
 *
 * `logoUrl` entra en **`GET /buylist/sets`** —clave SIEMPRE presente, `null` cuando el proveedor
 * no publica logo— y **NO entra** en `GET /catalog/sets`. Los dos endpoints salían del MISMO
 * `fx.mockSets`, así que en modo mock el catálogo rendía un campo que el backend real **nunca
 * manda**: exactamente «el mock promete más que el backend», la clase de divergencia que ya costó
 * un defecto en producción (§34).
 *
 * ⚠️ **Se comprueba con `in`, no con `?.` ni con `toBeUndefined()`, y es la parte que importa:**
 * lo que el contrato distingue es **clave ausente** (catálogo) de **clave presente con valor
 * nulo** (cotizador), y `undefined` los confunde a los dos. El tipo ya impide construirlos mal;
 * esto defiende el RUNTIME del servidor falso, que es lo que el tipo no ve.
 */
describe('api (rama mock) · las DOS formas de set, una por endpoint (DT-Gd)', () => {
  it('getSets (`/catalog/sets`) NO emite la clave `logoUrl` — §4.41.5 «NO entra»', async () => {
    const sets = await getSets();
    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every((s) => !('logoUrl' in s))).toBe(true);
  });

  it('listBuylistSets (`/buylist/sets`) emite `logoUrl` SIEMPRE, con `null` cuando no hay logo', async () => {
    const sets = await listBuylistSets();
    expect(sets.length).toBeGreaterThan(0);
    // Clave presente en TODAS: es el invariante de §4.41.6 (nunca omitida, nunca `""`).
    expect(sets.every((s) => 'logoUrl' in s)).toBe(true);
    expect(sets.every((s) => typeof s.logoUrl === 'string' || s.logoUrl === null)).toBe(true);
    expect(sets.every((s) => s.logoUrl !== '')).toBe(true);
    // Y el fixture ejercita LOS DOS casos en la misma página: si todos tuvieran logo, el
    // monograma de DESIGN_SYSTEM §24.5 no se vería jamás fuera de producción.
    expect(sets.some((s) => s.logoUrl !== null)).toBe(true);
    expect(sets.some((s) => s.logoUrl === null)).toBe(true);
  });

  it('el plegado del master combinado (P-27) conserva el logo DEL PRINCIPAL, no el del subset', async () => {
    const sets = await listBuylistSets();
    const celebrations = sets.find((s) => s.id === 'cel25');
    expect(celebrations).toBeDefined();
    // `cel25c` (Classic Collection, `logoUrl: null`) se pliega dentro de `cel25`…
    expect(celebrations!.partSetIds).toEqual(['cel25', 'cel25c']);
    expect(sets.some((s) => s.id === 'cel25c')).toBe(false);
    // …y la teja usa el logo del principal (contrato `GET /catalog/sets`, nota de P-27).
    expect(celebrations!.logoUrl).toBe('https://images.pokemontcg.io/cel25/logo.png');
  });
});
