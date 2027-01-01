/**
 * seed-e2e.ts — SEED SINTÉTICO para integración/E2E. Propiedad: backend.
 * =============================================================================
 * Puebla la base con datos FICTICIOS y DETERMINISTAS (usuarios de cada rol,
 * catálogo, referencias de precio, inventario de plataforma y de bóveda de
 * cliente) para poder correr la suite `test/integration/*.e2e-spec.ts` de forma
 * repetible. NADA de datos reales de clientes (ver scripts/seed-synthetic.sh).
 *
 * Uso:
 *   npm run seed:synthetic        # CLI (lo invoca scripts/seed-synthetic.sh y CI)
 *   import { seedE2E } from './seed-e2e'  // reutilizable desde las suites (beforeAll)
 *
 * Requiere: DATABASE_URL + migraciones aplicadas (`prisma migrate deploy`).
 * Idempotente (E2E-1): se puede correr N veces sobre la MISMA DB —el mismo día o en días
 * DISTINTOS, sobre una BD limpia o sobre una que dejó sucia una corrida fallida— sin romper y
 * dejando siempre el MISMO estado. Todos los fixtures con clave única usan `upsert`; además
 * resetea el estado transaccional por-usuario, el estado E2E que no cuelga de userId
 * (ProcessedStripeEvent + InventoryMovement de piezas de plataforma) y las `PriceReference` de
 * las cartas del fixture (borra-y-declara, §6: su clave única incluye `capturedDate`, así que
 * «actualizar la del día» NO basta para ser idempotente entre días). De modo que una 2ª corrida
 * de `test:integration` vuelve a partir de cero.
 */
import { Finish, Prisma, PriceRefKind, PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash } from 'crypto';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { SETTING_DEFAULTS, SettingKey } from '../src/modules/settings/settings.constants';
import { deriveNumberParts } from '../src/common/card-order';
import {
  E2E_ACCOUNT_FIXTURES,
  E2E_CARDS,
  E2E_KYC_FIXTURES,
  E2E_KYC_INE_IMAGES,
  E2E_GUEST_ORDER,
  E2E_ORDER_CARDS,
  E2E_ORDER_SET,
  E2E_FOLIOS,
  E2E_LIST_OVERRIDE_CENTS,
  E2E_LOCATIONS,
  E2E_ADDRESS_RECIPIENT,
  E2E_PICKUP_ADDRESS,
  E2E_POSTAL_CODES,
  E2E_SEALED_LISTED,
  E2E_SELL_REQUESTS,
  E2E_SET,
  E2E_SETTINGS,
  E2E_SPEI_FIXTURE,
  E2E_STALE_ESTIMATES,
  E2E_GEM_ESTIMATES,
  E2E_IDS,
  E2E_USERS,
} from './e2e-fixtures';
import { assertSeedTarget } from './seed-target-guard';
import { featuredKeyOf } from '../src/modules/catalog/featured-selection';
import { tryBuildGradeKey } from '../src/modules/pricing/pricing.types';
import { portadaEffectiveFrom, portadaServedDay } from '../src/common/portada-day';

/** Todos los correos que este seed gobierna (usuarios por rol + actores de cuenta de §4.47.10.4). */
const E2E_FIXTURE_EMAILS: string[] = [
  ...Object.values(E2E_USERS).map((u) => u.email),
  ...Object.values(E2E_ACCOUNT_FIXTURES).map((u) => u.email),
  // P-78: los tres actores de identidad. Entran aquí para que el borrado de `BillingProfile` del
  // paso 3 los alcance (misma razón que los de §4.47.10.4); su `KycProfile` lo restaura su propia
  // siembra (paso 12), que es más fuerte que un borrado: deja el estado EXACTO, no «vacío».
  ...Object.values(E2E_KYC_FIXTURES).map((u) => u.email),
  // P-REL-3: el cliente de la cubeta SPEI (paso 13).
  E2E_SPEI_FIXTURE.customer.email,
];

function todayUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/**
 * v1.50.3-e — fecha de captura RETRODATADA, en la misma convención date-only UTC que `todayUtc()`.
 * Es lo único que la API del contrato no puede producir: `POST /admin/pricing/override` escribe
 * SIEMPRE con la fecha de hoy (a propósito: el manual se refresca recapturándolo, §4.38m), así que
 * sin esto el fixture no puede ofrecer una fila **vencida** de forma estable.
 */
function daysAgoUtc(days: number): Date {
  const d = todayUtc();
  d.setUTCDate(d.getUTCDate() - days);
  return d;
}

export async function seedE2E(prisma: PrismaClient): Promise<void> {
  // 0. ⚠️ FAIL-CLOSED (N1, 2026-09-11): antes de la PRIMERA consulta, el seed comprueba a qué BD apunta
  // `DATABASE_URL` y se niega si no es local / servicio de compose / staging (escotilla explícita
  // `SEED_E2E_ALLOW_HOST=<host>`). Las tres rutas de invocación pasan por aquí; ver seed-target-guard.ts.
  assertSeedTarget();
  // 1. Diales M10: defaults + fija los deterministas que usa la matemática de la suite.
  for (const [key, value] of Object.entries(SETTING_DEFAULTS)) {
    await prisma.configSetting.upsert({
      where: { key },
      create: { key, valueJson: value as object, updatedBy: 'seed-e2e' },
      update: {},
    });
  }
  for (const [key, value] of Object.entries(E2E_SETTINGS)) {
    await prisma.configSetting.upsert({
      where: { key },
      create: { key, valueJson: value as unknown as object, updatedBy: 'seed-e2e' },
      update: { valueJson: value as unknown as object, updatedBy: 'seed-e2e' },
    });
  }

  // 2. Usuarios (uno por rol) con password determinista.
  const userIds: Record<string, string> = {};
  for (const u of Object.values(E2E_USERS)) {
    const created = await prisma.user.upsert({
      where: { email: u.email },
      create: {
        email: u.email,
        passwordHash: await argon2.hash(u.password),
        name: u.name,
        firstName: u.firstName,
        lastName: u.lastName,
        role: u.role,
        locale: 'es',
        // ⚠️ v1.51.20 (D11, criterio 128(c)): SIN celular, `POST /buylist/requests` responde
        // `422 PHONE_REQUIRED` y NINGÚN flujo de venta arranca. Va también en el `update` porque una
        // BD ya sembrada por una corrida anterior tiene los usuarios creados y sin teléfono.
        phone: u.phone,
        // v1.5: fixtures deterministas verificados (staff v1.5-6; y el customer E2E para que el
        // EmailVerifiedGuard no bloquee los flujos de comprar/retirar/vender de la suite).
        emailVerified: true,
      },
      update: { status: 'active', role: u.role, emailVerified: true, phone: u.phone, firstName: u.firstName, lastName: u.lastName },
    });
    userIds[u.email] = created.id;
  }
  const customerId = userIds[E2E_USERS.customer.email];
  const ids = Object.values(userIds);

  // 3. Reset del estado TRANSACCIONAL de E2E (para determinismo entre corridas/archivos).
  //
  // 3-pre. Pedidos de INVITADO (v1.21/M-25). No cuelgan de `userId` —por definición— así que las
  // reglas por-usuario de abajo NUNCA los alcanzaban y se ACUMULABAN corrida tras corrida. No es
  // cosmético: `GET /admin/shipments` pagina con un tope DURO de 100 (el contrato lo capa), y al
  // pasar de 100 envíos `picking` históricos el envío recién creado dejó de caber en la página y
  // el caso «el envío de invitado aparece en la cola de M4» empezó a fallar SOLO en las máquinas
  // con historial — el mismo modo de fallo que BLOQ-A (el arnés se rompe por su propia operación,
  // y en CI —BD efímera— nunca se ve). Se acota al dominio RESERVADO `@example.com` (RFC 2606), que
  // es el que usan TODOS los fixtures de invitado de la suite y que ningún cliente real puede tener.
  // Primero los envíos (FK `orderId` es `Restrict`), luego los pedidos (cascada a OrderItem y a
  // OrderAccessToken). Los pedidos de invitado ya RECLAMADOS también entran: nacieron invitados
  // (`guestEmail` es inmutable) y su envío tiene `userId = null`, así que sin esto bloquearían por
  // Restrict el borrado por-usuario de más abajo.
  const guestOrders = await prisma.order.findMany({
    where: { guestEmail: { endsWith: '@example.com' } },
    select: { id: true },
  });
  const guestOrderIds = guestOrders.map((o) => o.id);
  if (guestOrderIds.length > 0) {
    // M-92: el USO de un código cuelga de la orden o del retiro con FK `Restrict` ⇒ se borra ANTES que sus padres
    // (sin esto, una corrida de `frontend/e2e/discount-codes.spec.ts` dejaba la resiembra en `P2003`).
    await prisma.discountRedemption.deleteMany({
      where: { OR: [{ orderId: { in: guestOrderIds } }, { shipmentRequest: { orderId: { in: guestOrderIds } } }] },
    });
    await prisma.shipmentRequest.deleteMany({ where: { orderId: { in: guestOrderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: guestOrderIds } } });
  }

  // §CREDITO-TIENDA: el libro y los apartados cuelgan de órdenes y solicitudes con FK `Restrict` ⇒ van ANTES. El libro es
  // solo-agregar (trigger): en ESTA base desechable se apaga dentro de la misma transacción que borra.
  const creditOfFixtures = { userId: { in: ids } };
  if ((await prisma.storeCreditEntry.count({ where: creditOfFixtures })) > 0) {
    await prisma.$transaction([
      prisma.$executeRawUnsafe('ALTER TABLE "StoreCreditEntry" DISABLE TRIGGER "StoreCreditEntry_append_only"'),
      prisma.storeCreditEntry.deleteMany({ where: creditOfFixtures }),
      prisma.$executeRawUnsafe('ALTER TABLE "StoreCreditEntry" ENABLE TRIGGER "StoreCreditEntry_append_only"'),
    ]);
  }
  await prisma.storeCreditHold.deleteMany({ where: creditOfFixtures });
  await prisma.storeCreditAccount.deleteMany({ where: creditOfFixtures });
  await prisma.dispute.deleteMany({ where: { userId: { in: ids } } });
  // M-92: usos de códigos sobre órdenes y retiros de los usuarios del fixture (FK `Restrict` a ambos padres), y su
  // bloqueo por usuario del límite de intentos (`user:<id>`, sin FK): si no, el cliente E2E nace bloqueado. Las claves
  // `ip:`/`email:` son HMAC con la clave PII del proceso que las escribió y el seed no puede derivarlas: caducan solas.
  await prisma.discountRedemption.deleteMany({
    where: { OR: [{ order: { userId: { in: ids } } }, { shipmentRequest: { userId: { in: ids } } }] },
  });
  await prisma.discountCodeThrottle.deleteMany({ where: { key: { in: ids.map((id) => `user:${id}`) } } });
  // Incluye los envíos que cuelgan de una orden del fixture sin `userId` propio (FK `Restrict` a la orden).
  await prisma.shipmentRequest.deleteMany({ where: { OR: [{ userId: { in: ids } }, { order: { userId: { in: ids } } }] } }); // cascada a ShipmentItem
  await prisma.sellRequest.deleteMany({ where: { userId: { in: ids } } }); // cascada a SellRequestItem
  // v1.79 (M-59): la colocación en bóveda cuelga de la orden con FK `Restrict` (y sus filas por carta
  // de `OrderItem`, también `Restrict`) ⇒ se borran ANTES que las órdenes de los usuarios del fixture.
  await prisma.vaultPlacementItem.deleteMany({ where: { placement: { order: { userId: { in: ids } } } } });
  await prisma.vaultPlacement.deleteMany({ where: { order: { userId: { in: ids } } } });
  await prisma.order.deleteMany({ where: { userId: { in: ids } } }); // cascada a OrderItem
  await prisma.kycProfile.deleteMany({ where: { userId: { in: ids } } });
  // v1.67.1 (2026-09-11, medido): el perfil de facturación lleva `rfcEnc` cifrado con la clave PII
  // del PROCESO que lo escribió. En el stack nativo no hay `PII_ENCRYPTION_KEY` ⇒ clave efímera por
  // arranque ⇒ una fila del PUT de una corrida anterior devuelve 500 en la siguiente
  // («Unsupported state or unable to authenticate data»). Mismo motivo por el que `kycProfile` ya se
  // borraba. Por correo (relación) para alcanzar TAMBIÉN a los actores de §4.47.10.4, que se
  // upsertean más abajo y no están en `ids`. El seed NO siembra ningún `BillingProfile`: el 404 es
  // el vacío que la sección prueba.
  await prisma.billingProfile.deleteMany({
    where: { user: { email: { in: E2E_FIXTURE_EMAILS } } },
  });

  // 3b. Idempotencia CROSS-RUN (E2E-1). Hay estado E2E que NO cuelga de userId y que las
  // suites de webhook mutan; si no se resetea, una 2ª corrida de `test:integration` sobre la
  // MISMA DB rompe:
  //   - ProcessedStripeEvent(id=evt_e2e_succeeded_fixed): persistiría de la corrida anterior;
  //     el guard de idempotencia de PaymentsService haría no-op → la orden NO liquidaría y el
  //     test "el webhook FIRMADO liquida la orden" fallaría.
  //   - InventoryMovement de piezas de PLATAFORMA (settle/chargeback_return): se acumularían y
  //     el assert "settleMovements === 1" contaría 2+.
  // Se limpian aquí (idempotencia real, no solo dentro de una corrida).
  // QA-2 (BACKEND_NOTES §84.cierre): la pieza SELLADA del fixture (`E2E_SEALED_LISTED`, v1.87.4) no está en `E2E_FOLIOS`
  // (los candados que cuentan piezas por ese mapa no deben moverse) ⇒ su folio se suma AQUÍ, solo al reset de movimientos.
  const e2eItems = await prisma.inventoryItem.findMany({
    where: { folio: { in: [...Object.values(E2E_FOLIOS), E2E_SEALED_LISTED.folio, ...E2E_IDS.pieces.map((p) => p.folio)] } },
    select: { id: true },
  });
  await prisma.inventoryMovement.deleteMany({ where: { itemId: { in: e2eItems.map((i) => i.id) } } });
  await prisma.processedStripeEvent.deleteMany({
    where: { OR: [{ id: 'evt_e2e_succeeded_fixed' }, { id: { startsWith: 'evt_e2e' } }] },
  });
  // techlead-5 (BACKEND_NOTES §84.cierre): el «avísame» sin sesión de los E2E (`frontend/e2e/wishlist.spec.ts`) apunta
  // correos únicos `…@e2e.local` que no cuelgan de ningún usuario ⇒ se acumulaban entre corridas (y cuentan contra
  // `sealed_restock_max_pending_per_email` si se repite uno). Se purgan SOLO las de dominio `@e2e.local`, pendientes o no.
  await prisma.sealedRestockSubscription.deleteMany({
    where: { email: { endsWith: '@e2e.local', mode: 'insensitive' } },
  });

  // 4. Ubicaciones (una por zona).
  const platformLoc = await prisma.vaultLocation.upsert({
    where: {
      zone_box_row_slot: {
        zone: E2E_LOCATIONS.platform.zone,
        box: E2E_LOCATIONS.platform.box,
        row: E2E_LOCATIONS.platform.row,
        slot: E2E_LOCATIONS.platform.slot,
      },
    },
    create: { ...E2E_LOCATIONS.platform },
    update: {},
  });
  const custodyLoc = await prisma.vaultLocation.upsert({
    where: {
      zone_box_row_slot: {
        zone: E2E_LOCATIONS.custody.zone,
        box: E2E_LOCATIONS.custody.box,
        row: E2E_LOCATIONS.custody.row,
        slot: E2E_LOCATIONS.custody.slot,
      },
    },
    create: { ...E2E_LOCATIONS.custody },
    update: {},
  });

  // 5. Set + cartas del catálogo sintético (datos en inglés, como pokemontcg.io).
  const set = await prisma.cardSet.upsert({
    where: { externalId: E2E_SET.externalId },
    create: { ...E2E_SET },
    // §83.seed: una BD sembrada antes de v1.86 tiene el set con `ptcgoCode` null ⇒ se CORRIGE, no se deja.
    update: { ptcgoCode: E2E_SET.ptcgoCode },
  });
  // v1.22-variantes-orden (§4.22e): SEGUNDO set, dedicado al orden natural ("2" < "10" < "TG01").
  const orderSet = await prisma.cardSet.upsert({
    where: { externalId: E2E_ORDER_SET.externalId },
    create: { ...E2E_ORDER_SET },
    update: { printedTotal: E2E_ORDER_SET.printedTotal },
  });
  const cardIds: Record<string, string> = {};
  const seedCards = async (
    setId: string,
    cards: readonly {
      externalId: string;
      name: string;
      number: string;
      rarity: string;
      availableFinishes: readonly Finish[];
      // v1.22-1 (§4.22g/§4.22h): columnas de ENTRADA. Si no se declaran, ruta CATÁLOGO
      // (`catalogFinishes = availableFinishes`, snapshot vacío).
      catalogFinishes?: readonly Finish[];
      // v1.26 (§4.24a): entrada ESTRUCTURAL. Sin declarar ⇒ = catalogFinishes.
      structuralFinishes?: readonly Finish[];
      pricedFinishesSnapshot?: readonly Finish[];
    }[],
  ) => {
    for (const c of cards) {
      // §4.22e — `availableFinishes` EXPLÍCITO (nunca el @default del schema) y en orden canónico
      // FINISH_ORDER; `numberSort`/`numberPrefix` (M-26) con la MISMA función que usa el sync.
      const parts = deriveNumberParts(c.number);
      // Columnas de entrada COHERENTES con `availableFinishes`. Sin declarar ⇒ catalog = available,
      // snapshot = []. v1.27: `catalogFinishes` es señal DÉBIL write-only (nadie la lee en
      // producción); se siembra solo por realismo del dato persistido.
      const catalogFinishes = [...(c.catalogFinishes ?? c.availableFinishes)];
      const pricedFinishesSnapshot = [...(c.pricedFinishesSnapshot ?? [])];
      // v1.27.1 (P-13-fix, §4.25e): el reconciliador compone la UNIÓN structural ∪ snapshot menos
      // `normal` si la rareza es premium (`availableFinishes = composeAvailableFinishes(
      // structuralFinishes, pricedFinishesSnapshot, rarity)`). Sin declarar structural ⇒ =
      // catalogFinishes; `reverse` (Reverse Holo, no premium) declara AMBAS impresiones y el snapshot
      // aporta/confirma el reverse — un reconcile sobre los fixtures es NO-OP, no colapsa casillas.
      const structuralFinishes = [...(c.structuralFinishes ?? catalogFinishes)];
      const card = await prisma.card.upsert({
        where: { externalId: c.externalId },
        create: {
          externalId: c.externalId,
          setId,
          name: c.name,
          number: c.number,
          numberSort: parts.numberSort,
          numberPrefix: parts.prefix,
          rarity: c.rarity,
          supertype: 'Pokémon',
          subtypes: [],
          imageSmallUrl: `https://img.e2e.local/${c.externalId}.png`,
          imageLargeUrl: `https://img.e2e.local/${c.externalId}_hires.png`,
          availableFinishes: [...c.availableFinishes],
          catalogFinishes,
          structuralFinishes,
          pricedFinishesSnapshot,
        },
        // Idempotencia (E2E-1): una 2ª corrida sobre una BD vieja debe CORREGIR las variantes y las
        // claves de orden, no dejarlas como estaban (si no, el bug del PO sobreviviría al re-seed).
        update: {
          rarity: c.rarity,
          numberSort: parts.numberSort,
          numberPrefix: parts.prefix,
          availableFinishes: [...c.availableFinishes],
          catalogFinishes,
          structuralFinishes,
          pricedFinishesSnapshot,
        },
      });
      cardIds[c.externalId] = card.id;
    }
  };
  await seedCards(set.id, Object.values(E2E_CARDS));
  await seedCards(orderSet.id, Object.values(E2E_ORDER_CARDS));

  // 5-bis. v1.116.3⟨ids⟩ (§IDS.1/.3) — el producto de LIGA de `E2E_CARDS.league` (`E2E_IDS.stamped`). Upsert por su
  // `tcgplayerProductId` (`@unique`): el `id` interno es ESTABLE entre siembras (lo lleva la clave de su `PriceReference`,
  // que `seed-idempotency` compara), y el `update` lo devuelve a la carta y forma declaradas si una corrida lo tocó.
  const leagueCardId = cardIds[E2E_CARDS.league.externalId];
  const stampedProduct = await prisma.cardProduct.upsert({
    where: { tcgplayerProductId: E2E_IDS.stamped.tcgplayerProductId },
    create: {
      cardId: leagueCardId,
      tcgplayerProductId: E2E_IDS.stamped.tcgplayerProductId,
      kind: 'stamped',
      name: E2E_IDS.stamped.name,
      finishes: [E2E_IDS.stamped.finish],
      stampType: E2E_IDS.stamped.stampType,
      stampLabel: E2E_IDS.stamped.stampLabel,
      sourceGroupId: E2E_IDS.stamped.sourceGroupId,
    },
    update: {
      cardId: leagueCardId,
      kind: 'stamped',
      name: E2E_IDS.stamped.name,
      finishes: [E2E_IDS.stamped.finish],
      stampType: E2E_IDS.stamped.stampType,
      stampLabel: E2E_IDS.stamped.stampLabel,
      sourceGroupId: E2E_IDS.stamped.sourceGroupId,
    },
  });

  // Limpia colas de precio pendiente de las cartas E2E (se regeneran en los flujos).
  await prisma.pendingPriceEntry.deleteMany({ where: { cardId: { in: Object.values(cardIds) } } });

  // 6. Referencias de precio del día (valor de mercado). `nopref` queda SIN referencia.
  //
  // IDEMPOTENCIA ENTRE DÍAS Y ENTRE CORRIDAS (E2E-1 · BLOQ-A de QA). La `@@unique` de
  // `PriceReference` incluye `capturedDate`, y la versión anterior de este helper buscaba la fila
  // existente FILTRANDO por `capturedDate: day`: sembrar HOY sobre una BD sembrada AYER no
  // actualizaba nada — INSERTABA una segunda fila de la misma clave lógica. El fixture del slab
  // acababa con dos `graded:PSA:10` y el criterio 8 de `graded-estimate.e2e-spec` reventaba en la
  // SEGUNDA corrida. El mismo agujero dejaba pasar la basura de una corrida FALLIDA (estimados a
  // medio recapturar, y las filas que el caso `8d` ENVEJECE a 40 días para probar la caducidad):
  // el arnés dejaba de ser repetible por su propia operación, y en CI —BD efímera— siempre verde.
  //
  // Ahora el seed DECLARA el estado completo de esta tabla para las cartas del fixture: borra TODAS
  // sus referencias (cualquier día, cualquier acabado, cualquier `cardProductId`) y escribe
  // exactamente las de abajo. Sembrar N veces, el mismo día o en días distintos, sobre una BD
  // limpia o sobre una sucia, deja SIEMPRE el mismo estado. Va en UNA transacción para que un
  // stack vivo (`up --seed`) nunca observe la ventana intermedia sin precio, que despublicaría
  // piezas por PRICE_PENDING.
  const day = todayUtc();
  const priceRefs: Prisma.PriceReferenceCreateManyInput[] = [];
  const priceRef = (
    cardExt: string,
    productType: 'raw' | 'graded' | 'sealed',
    gradeKey: string,
    priceMxnCents: number,
    finish: 'normal' | 'reverse_holo' | 'holofoil' | 'first_edition_holofoil' = 'normal',
  ) => {
    // v1.29 (M-31): la clave gana `cardProductId`; el seed usa el fallback null.
    priceRefs.push({
      cardId: cardIds[cardExt],
      productType,
      gradeKey,
      finish,
      source: 'manual',
      priceMxnCents,
      capturedDate: day,
      isManualOverride: true,
      cardProductId: null,
    });
  };
  priceRef(E2E_CARDS.charizard.externalId, 'raw', 'raw:NM', E2E_CARDS.charizard.refNmCents);
  priceRef(E2E_CARDS.common.externalId, 'raw', 'raw:NM', E2E_CARDS.common.refNmCents);
  priceRef(E2E_CARDS.reverse.externalId, 'raw', 'raw:NM', E2E_CARDS.reverse.refNmCents);
  priceRef(E2E_CARDS.graded.externalId, 'graded', 'graded:PSA:10', E2E_CARDS.graded.refPsa10Cents);
  priceRef(E2E_CARDS.highvalue.externalId, 'raw', 'raw:NM', E2E_CARDS.highvalue.refNmCents);
  // v2.1.7: mercado ABSURDO para una premium ⇒ la venta aterriza en el PISO (guardarraíl §4.36.5).
  priceRef(E2E_CARDS.floorpremium.externalId, 'raw', 'raw:NM', E2E_CARDS.floorpremium.refNmCents!);
  // v1.89⟨bmk⟩ (§BMK.2): mercado de MX$2 para una premium ⇒ también la COMPRA cae al bin ⇒ `precio_pendiente`
  // con mercado > 0 guardado. Es la carta que ejercita BMK-2 contra el stack vivo (BACKEND_NOTES §86).
  priceRef(E2E_CARDS.binpremium.externalId, 'raw', 'raw:NM', E2E_CARDS.binpremium.refNmCents);
  // v1.50.3-d (§4.38i.9) — la carta con raw publicado Y slab PSA 10 publicado. Las DOS filas son de la
  // MISMA carta y NO significan lo mismo: `raw:NM` es el mercado del single, y `graded:PSA:10` es la
  // referencia de mercado REAL del slab publicado — **no** un estimado del gancho, aunque sea la misma
  // clave que usaría un estimado (eso ES INV-D, §4.38l). El `DELETE` de §4.38(q) responde `409` sobre
  // ella y este seed es lo que lo vuelve verificable de punta a punta.
  priceRef(E2E_CARDS.slabbed.externalId, 'raw', 'raw:NM', E2E_CARDS.slabbed.refNmCents);
  priceRef(E2E_CARDS.slabbed.externalId, 'graded', 'graded:PSA:10', E2E_CARDS.slabbed.refPsa10Cents);
  // v1.50.3-d — la TERCERA carta raw publicada (§4.38i.9).
  priceRef(E2E_CARDS.thirdraw.externalId, 'raw', 'raw:NM', E2E_CARDS.thirdraw.refNmCents);
  // v1.50.3-e — la CUARTA raw publicada y LIBRE: SOLO su referencia raw. **Ninguna fila de estimado a
  // propósito**: nace limpia para que el caso que la use no herede el estado de otro (§4.38i.9).
  priceRef(E2E_CARDS.fourthraw.externalId, 'raw', 'raw:NM', E2E_CARDS.fourthraw.refNmCents);
  // v1.50.3-e (petición de QA) — la carta de los estimados que la API NO puede fabricar: su raw, más
  // las DOS filas `graded:PSA:*` con `capturedDate` VIEJA, una de ellas **automática**
  // (`isManualOverride: false`, `source` de proveedor). Sin ellas, `?reason=STALE` con origen
  // automático y el `isManual: false` del diagnóstico solo existían en unitarios con dobles: el
  // override manual escribe siempre manual y siempre con fecha de hoy.
  priceRef(E2E_CARDS.staleest.externalId, 'raw', 'raw:NM', E2E_CARDS.staleest.refNmCents);
  // v1.86 (§83.seed) — las dos cartas del deck de energías de E2E: solo su raw NM (MX$50, la más barata).
  priceRef(E2E_CARDS.deckember.externalId, 'raw', 'raw:NM', E2E_CARDS.deckember.refNmCents);
  priceRef(E2E_CARDS.deckspark.externalId, 'raw', 'raw:NM', E2E_CARDS.deckspark.refNmCents);
  // v1.113.3 (hallazgo 5) — la carta de la vitrina: su raw y sus DOS estimados del gancho, MANUALES y de HOY.
  priceRef(E2E_CARDS.gemhunt.externalId, 'raw', 'raw:NM', E2E_CARDS.gemhunt.refNmCents);
  // v1.116.3⟨ids⟩ — la carta de liga: su raw NM SIN liga (de él sale `(es, null)` = R × X, §IDS.2) y la referencia PROPIA de
  // su producto de liga (`cardProductId` = el UUID interno, como escribe el barrido de §IDS.3), en otro acabado.
  priceRef(E2E_CARDS.league.externalId, 'raw', 'raw:NM', E2E_CARDS.league.refNmCents);
  priceRefs.push({
    cardId: leagueCardId,
    productType: 'raw',
    gradeKey: 'raw:NM',
    finish: E2E_IDS.stamped.finish,
    source: 'manual',
    priceMxnCents: E2E_IDS.stamped.refNmCents,
    capturedDate: day,
    isManualOverride: true,
    cardProductId: stampedProduct.id,
  });
  for (const e of E2E_GEM_ESTIMATES) {
    priceRefs.push({
      cardId: cardIds[E2E_CARDS.gemhunt.externalId],
      productType: 'graded',
      gradeKey: e.gradeKey,
      finish: 'normal',
      source: 'manual',
      refKind: PriceRefKind.graded_estimate,
      priceMxnCents: e.priceMxnCents,
      capturedDate: day,
      isManualOverride: true,
      cardProductId: null,
    });
  }
  for (const e of E2E_STALE_ESTIMATES) {
    priceRefs.push({
      cardId: cardIds[E2E_CARDS.staleest.externalId],
      productType: 'graded',
      gradeKey: e.gradeKey,
      finish: 'normal',
      // Las DOS señales de origen se siembran COHERENTES entre sí: el resolver considera manual una
      // fila con `isManualOverride` **o** con `source: 'manual'` (§4.38m), así que una fila «automática»
      // con `source: 'manual'` sería un dato imposible que volvería verde una prueba por el motivo
      // equivocado.
      source: e.isManual ? 'manual' : 'pokemonpricetracker',
      // v1.50.3-f (M-43, §4.38l.4.2) — **NATURALEZA explícita: son ESTIMADOS del gancho, no dinero.**
      // Es la única carta del fixture cuyas filas `graded:PSA:*` son estimados: las de `graded` y
      // `slabbed` son la referencia de MERCADO de sus slabs publicados y se quedan con el default
      // `market` (sembrarlas como estimado las dejaría **sin precio**, que es exactamente el efecto
      // que M-43 produce y que el cut-over existe para evitar).
      refKind: PriceRefKind.graded_estimate,
      priceMxnCents: e.priceMxnCents,
      // Sin `priceUsdCents`: el monto es MXN nativo y NINGUNA FX puede reinterpretarlo (`liveMxnCents`
      // solo recalcula cuando hay USD). El fixture promete un número, no una conversión del día.
      capturedDate: daysAgoUtc(e.daysAgo),
      isManualOverride: e.isManual,
      // PSA-ACABADO: una fila AUTOMÁTICA solo se lee si lleva el sello por acabado (las previas no).
      estimateFinishScoped: !e.isManual,
      cardProductId: null,
    });
  }
  // El BORRA-Y-DECLARA atómico. `deleteMany` acotado a las cartas del fixture: el seed sintético no
  // gobierna —ni toca— referencias de ninguna otra carta que hubiera en la BD.
  await prisma.$transaction([
    prisma.priceReference.deleteMany({ where: { cardId: { in: Object.values(cardIds) } } }),
    prisma.priceReference.createMany({ data: priceRefs }),
  ]);

  // 6-ter. v1.116.3⟨ids⟩ (§IDS.4) — la CANDIDATA sin colgar de la carta de liga (`E2E_IDS.candidate`). Si una corrida la
  // colgó con `attach`, ese `CardProduct` se borra aquí (sus `PriceReference` ya cayeron en el borra-y-declara de arriba:
  // son de una carta del fixture) y la candidata vuelve. Las piezas que una prueba diera de alta sobre ese producto son de
  // esa prueba: las retira ella (como `ids-real.spec.ts` retira la suya).
  // v1.116.5⟨ids⟩ (M-95c): `InventoryItem.cardProductId` tiene FK Restrict ⇒ un producto con piezas no se borra. Si una prueba
  // dejó piezas sobre la candidata colgada, el seed PARA nombrándolas (⛔ no las retira por su cuenta: no son suyas).
  const blocking = await prisma.inventoryItem.findMany({
    where: { cardProductId: E2E_IDS.candidate.tcgplayerProductId },
    select: { folio: true },
  });
  if (blocking.length > 0) {
    throw new Error(
      `seed-e2e: la candidata ${E2E_IDS.candidate.tcgplayerProductId} quedó colgada con piezas (${blocking.map((b) => b.folio).join(', ')}); ` +
        'retíralas (borra la pieza) antes de resembrar: M-95c no deja borrar un CardProduct con piezas.',
    );
  }
  await prisma.priceReference.deleteMany({
    where: { cardProduct: { tcgplayerProductId: E2E_IDS.candidate.tcgplayerProductId } },
  });
  await prisma.cardProduct.deleteMany({
    where: { tcgplayerProductId: E2E_IDS.candidate.tcgplayerProductId, kind: 'stamped' },
  });
  await prisma.stampedProductCandidate.upsert({
    where: {
      tcgplayerProductId_cardId: { tcgplayerProductId: E2E_IDS.candidate.tcgplayerProductId, cardId: leagueCardId },
    },
    create: {
      tcgplayerProductId: E2E_IDS.candidate.tcgplayerProductId,
      cardId: leagueCardId,
      groupId: E2E_IDS.candidate.groupId,
      name: E2E_IDS.candidate.name,
      stampType: E2E_IDS.candidate.stampType,
      stampLabel: E2E_IDS.candidate.stampLabel,
      finishes: [...E2E_IDS.candidate.finishes],
      refreshedAt: day,
    },
    update: {
      groupId: E2E_IDS.candidate.groupId,
      name: E2E_IDS.candidate.name,
      stampType: E2E_IDS.candidate.stampType,
      stampLabel: E2E_IDS.candidate.stampLabel,
      finishes: [...E2E_IDS.candidate.finishes],
      refreshedAt: day,
    },
  });

  // 6-bis. COLA DE PRECIO PENDIENTE (v2.1.7) — la cola de triage de P-48 no tenía NINGÚN dato real:
  // sus `counts` estaban verificados en forma pero no en número. Se siembran las DOS razones, y las
  // dos son ESTADOS VERDADEROS de estas cartas, no filas decorativas:
  //
  //   · `no_market`        → `nopref` NO tiene `PriceReference` (ningún flujo se la da).
  //   · `premium_at_floor` → `floorpremium` es premium con mercado de MX$10: la venta cae al piso.
  //     (v1.80.8.5, `M2-PF`: sigue retenida porque `Secret Rare` no está en el seed del dial
  //     `premiumFloorSalePublish`; una `Double Rare`/`Rare Holo EX` en su lugar se publicaría al piso.)
  //
  // Estables durante la suite: el eje de COMPRA sí resuelve para `floorpremium`, pero desde v2.1.6
  // un cierre del eje de compra NO puede cerrar un `premium_at_floor` abierto por `inventory`
  // (S48-M1) — así que una cotización de buylist no vacía esta cola por accidente. Eso es
  // precisamente lo que protege esa corrección, y aquí queda ejercitado con datos reales.
  const seedPending = async (
    cardExt: string,
    reason: 'no_market' | 'premium_at_floor',
    gradeKey = 'raw:NM',
  ) => {
    const cardId = cardIds[cardExt];
    const existing = await prisma.pendingPriceEntry.findFirst({
      where: { cardId, productType: 'raw', gradeKey, finish: 'normal', status: 'open' },
    });
    if (existing) {
      await prisma.pendingPriceEntry.update({ where: { id: existing.id }, data: { reason } });
      return;
    }
    await prisma.pendingPriceEntry.create({
      data: {
        cardId,
        productType: 'raw',
        gradeKey,
        finish: 'normal',
        // El eje de VENTA es quien escala en `inventory` (§4.36.5b).
        context: 'inventory',
        status: 'open',
        reason,
      },
    });
  };
  await seedPending(E2E_CARDS.nopref.externalId, 'no_market');
  await seedPending(E2E_CARDS.floorpremium.externalId, 'premium_at_floor');

  // 7. Inventario. Los E2E-LST-* se RESETEAN a plataforma/listed en cada corrida.
  const upsertItem = async (
    folio: string,
    create: Record<string, unknown>,
    reset: Record<string, unknown>,
  ) => {
    await prisma.inventoryItem.upsert({
      where: { folio },
      create: { folio, ...(create as object) } as never,
      update: reset as never,
    });
  };

  // Plataforma, vendibles.
  await upsertItem(
    E2E_FOLIOS.listedCharizard,
    {
      cardId: cardIds[E2E_CARDS.charizard.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 70000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );
  await upsertItem(
    E2E_FOLIOS.listedCommonOverride,
    {
      cardId: cardIds[E2E_CARDS.common.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      listPriceCents: E2E_LIST_OVERRIDE_CENTS,
      acquisitionType: 'compra',
      acquisitionCostCents: 3000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: E2E_LIST_OVERRIDE_CENTS },
  );
  await upsertItem(
    E2E_FOLIOS.listedGraded,
    {
      cardId: cardIds[E2E_CARDS.graded.externalId],
      productType: 'graded',
      gradingCompany: 'PSA',
      gradeValue: '10',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 350000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );
  // Precio pendiente (nopref) → sellable=false.
  await upsertItem(
    E2E_FOLIOS.listedPending,
    {
      cardId: cardIds[E2E_CARDS.nopref.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );

  // ⭐ v1.87.4⟨wishlist⟩ (WSH-F5) — la pieza SELLADA a la venta (ver `E2E_SEALED_LISTED`). Anclada a la carta `thirdraw`
  // del set E2E (el sellado se ancla a una carta del set, `schema.prisma`); `GET /catalog/cards` no emite sellados (H9),
  // así que la vitrina de singles no cambia. El reset devuelve estado, precio y MAPEO (un flujo puede desmapearla).
  {
    const sealedReset = {
      ownerType: 'platform',
      ownerUserId: null,
      ownershipStatus: null,
      status: 'listed',
      listPriceCents: E2E_SEALED_LISTED.listPriceCents,
      tcgplayerProductId: E2E_SEALED_LISTED.tcgplayerProductId,
      tcgplayerGroupId: E2E_SEALED_LISTED.tcgplayerGroupId,
      sealedProductName: E2E_SEALED_LISTED.productName,
      locationId: platformLoc.id,
    };
    await upsertItem(
      E2E_SEALED_LISTED.folio,
      {
        cardId: cardIds[E2E_CARDS.thirdraw.externalId],
        productType: 'sealed',
        rawCondition: null,
        sealedSubtype: E2E_SEALED_LISTED.sealedSubtype,
        sealedCondition: E2E_SEALED_LISTED.sealedCondition,
        acquisitionType: 'compra',
        acquisitionCostCents: 300000,
        ...sealedReset,
      },
      sealedReset,
    );
  }

  // v1.50.3-d (§4.38i.9) — las DOS piezas de la carta de INV-D, sobre la MISMA carta: el grupo raw
  // publicado y el slab PSA 10 publicado. Con las dos a la vez, `getPublishedSlabGradesBatch` devuelve
  // `['10']` para esa carta y por fin se puede ejercitar contra el stack vivo lo que hasta ahora solo
  // existía en pruebas unitarias: el pre-vuelo del back-office, el `SLAB_PUBLISHED` de la lista de
  // revisión y el `409` del `DELETE` de §4.38(q).
  await upsertItem(
    E2E_FOLIOS.listedSlabRaw,
    {
      cardId: cardIds[E2E_CARDS.slabbed.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 20000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );
  await upsertItem(
    E2E_FOLIOS.listedSlab,
    {
      cardId: cardIds[E2E_CARDS.slabbed.externalId],
      productType: 'graded',
      gradingCompany: 'PSA',
      gradeValue: '10',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 500000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );
  // v1.50.3-d — la TERCERA raw publicada (§4.38i.9): permite cubrir «un solo grado» y «dos grados sin
  // destacar» a la vez, sin que un caso pise al otro sobre la misma carta.
  await upsertItem(
    E2E_FOLIOS.listedThirdRaw,
    {
      cardId: cardIds[E2E_CARDS.thirdraw.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 25000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );

  // v1.50.3-e (§4.38i.9) — la CUARTA raw publicada y LIBRE. Existe para que los escenarios dejen de
  // reciclarse entre casos: un fixture que obliga a reutilizar la misma carta crea ACOPLAMIENTO entre
  // pruebas (la segunda hereda el estado de la primera), que es justo lo que un fixture sintético
  // existe para evitar. No lleva NINGUNA fila de estimado: quien la use la captura y la retira.
  await upsertItem(
    E2E_FOLIOS.listedFourthRaw,
    {
      cardId: cardIds[E2E_CARDS.fourthraw.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 22000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );
  // v1.50.3-e (QA) — la pieza raw de la carta de los estimados RANCIOS. Tiene que estar PUBLICADA:
  // la lista de revisión (y el `preview`) solo producen filas para cartas con **grupo raw publicado**,
  // así que sin esta pieza las dos filas de estimado no serían observables por ninguna superficie.
  await upsertItem(
    E2E_FOLIOS.listedStaleEst,
    {
      cardId: cardIds[E2E_CARDS.staleest.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 15000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );

  // v1.113.3 (hallazgo 5) — la raw publicada de la carta de la vitrina (sin ella el gate da `NOT_PUBLISHED`).
  await upsertItem(
    E2E_FOLIOS.listedGemHunt,
    {
      cardId: cardIds[E2E_CARDS.gemhunt.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'listed',
      acquisitionType: 'compra',
      acquisitionCostCents: 3000,
      locationId: platformLoc.id,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
  );

  // v1.86 (§83.seed) — DOS piezas `listed` de plataforma por carta del deck de energías de E2E (FRONTEND_NOTES
  // §107.real). Se RESETEAN a plataforma/listed en cada corrida, como el resto de `E2E-LST-*`: un caso que dejó una
  // apartada por una sesión de pago no contamina la siguiente corrida.
  for (const [folio, cardExt] of [
    [E2E_FOLIOS.listedDeckEmber1, E2E_CARDS.deckember.externalId],
    [E2E_FOLIOS.listedDeckEmber2, E2E_CARDS.deckember.externalId],
    [E2E_FOLIOS.listedDeckSpark1, E2E_CARDS.deckspark.externalId],
    [E2E_FOLIOS.listedDeckSpark2, E2E_CARDS.deckspark.externalId],
  ] as const) {
    await upsertItem(
      folio,
      {
        cardId: cardIds[cardExt],
        productType: 'raw',
        rawCondition: 'NM',
        ownerType: 'platform',
        status: 'listed',
        acquisitionType: 'compra',
        acquisitionCostCents: 2000,
        locationId: platformLoc.id,
      },
      { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'listed', listPriceCents: null },
    );
  }

  // v1.116.3⟨ids⟩ (§IDS.5) — las CUATRO piezas de versión de la carta de liga (`E2E_IDS.pieces`): `(en, P)` y `(es, P)` del
  // producto de liga en su acabado, y `(es, null)`/`(en, null)` de la carta base. Plataforma/`listed` y RESETEADAS en cada
  // corrida (idioma, producto y acabado incluidos: I-7 prohíbe cambiar `cardProductId` por API, pero una BD vieja se corrige
  // aquí), con `createdAt` viejo y fijo: van al final de la rejilla `newest` (razón en `E2E_IDS`).
  const idsCreatedAt = new Date(E2E_IDS.piecesCreatedAt);
  for (const p of E2E_IDS.pieces) {
    const version = {
      language: p.language,
      cardProductId: p.stamped ? E2E_IDS.stamped.tcgplayerProductId : null,
      finish: p.stamped ? E2E_IDS.stamped.finish : ('normal' as const),
      createdAt: idsCreatedAt,
    };
    await upsertItem(
      p.folio,
      {
        cardId: leagueCardId,
        productType: 'raw',
        rawCondition: 'NM',
        ...version,
        ownerType: 'platform',
        status: 'listed',
        acquisitionType: 'compra',
        acquisitionCostCents: p.acquisitionCostCents,
        locationId: platformLoc.id,
      },
      {
        cardId: leagueCardId,
        ...version,
        ownerType: 'platform',
        ownerUserId: null,
        ownershipStatus: null,
        status: 'listed',
        listPriceCents: null,
        locationId: platformLoc.id,
      },
    );
  }

  // v1.116.4⟨ids⟩ (§IDS.6, criterios 963–968) — el Meta deck de liga (`E2E_IDS.metaDeck`): upsert por `slug`; la lista es
  // INMUTABLE (modelo), así que solo se crea una nueva si la vigente no es exactamente la del fixture (la anterior queda
  // `supersededById`, como hace el refresco). Idempotente: una segunda siembra no escribe nada.
  {
    const md = E2E_IDS.metaDeck;
    const leagueCard = await prisma.card.findUniqueOrThrow({
      where: { id: leagueCardId },
      select: { name: true, number: true, set: { select: { ptcgoCode: true } } },
    });
    const deck = await prisma.metaDeck.upsert({
      where: { slug: md.slug },
      create: { slug: md.slug, name: md.name, source: 'manual', published: true, rank: md.rank, imageCardId: leagueCardId },
      update: { name: md.name, source: 'manual', published: true, pausedByOperator: false, rank: md.rank, imageCardId: leagueCardId },
    });
    const current = deck.currentListId
      ? await prisma.metaDeckList.findUnique({ where: { id: deck.currentListId }, include: { cards: true } })
      : null;
    const line = current?.cards.length === 1 ? current.cards[0] : null;
    const sameList = line != null && line.matchedCardId === leagueCardId && line.quantity === md.quantity && line.matchStatus === 'matched';
    if (!sameList) {
      const list = await prisma.metaDeckList.create({
        data: {
          deckId: deck.id,
          formatLabel: 'E2E',
          activeMarksSnapshot: [],
          cards: {
            create: [
              {
                rawName: leagueCard.name,
                rawSetCode: leagueCard.set.ptcgoCode ?? 'E2E',
                rawNumber: leagueCard.number,
                quantity: md.quantity,
                group: 'pokemon',
                matchStatus: 'matched',
                matchedCardId: leagueCardId,
              },
            ],
          },
        },
      });
      if (current) await prisma.metaDeckList.update({ where: { id: current.id }, data: { supersededById: list.id } });
      await prisma.metaDeck.update({ where: { id: deck.id }, data: { currentListId: list.id } });
    }
  }

  // ⚠️ v2.1.10 — LA ÚNICA PIEZA `in_stock` DEL FIXTURE: la que habita la COLA DE «LISTAS PARA
  // PUBLICAR» (§4.39m.1, criterio 125). Ver el porqué largo en `E2E_FOLIOS.pendingPublishNoLocation`.
  //
  // Reproduce el estado en que nace una pieza CONVERTIDA desde M5 (`convertToInventory`): plataforma,
  // `in_stock`, `acquisitionType='buylist'`, SIN ubicación (la conversión no la exige). ⭐ Errata SU-1
  // (API_CONTRACT §M1-SU): la ubicación ya NO es requisito para publicar, así que una pieza con precio
  // resoluble ya no habita la cola. Por eso la carta es `nopref` (SIN `PriceReference`): el precio NO
  // resuelve ⇒ `missing: ['price']`, `resolvedSalePriceCents: null`, `priceBasis: 'pending'`.
  //
  // ⚠️ **NO lleva `sourceSellRequestItemId`.** Esa FK es única y colgarla de una de las dos
  // `SellRequest` del ciclo marcaría esa línea como YA CONVERTIDA, rompiendo las pruebas del ciclo
  // que la necesitan viva. El contrato la declara `string | null` (§11), así que ausente es un valor
  // legítimo de la fila, no un hueco.
  //
  // ⚠️ El `reset` la devuelve a `in_stock` SIN ubicación en cada siembra (E2E-1): si una corrida la
  // ubica —o la auto-publicación la saca porque alguien le puso caja—, la siguiente corrida vuelve a
  // encontrar la cola con trabajo. Un fixture que solo funciona la primera vez es un test que se
  // apaga solo.
  await upsertItem(
    E2E_FOLIOS.pendingPublishNoLocation,
    {
      // SU-1: la carta SIN referencia de mercado ⇒ el precio de venta no resuelve (lo que le falta).
      cardId: cardIds[E2E_CARDS.nopref.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'platform',
      status: 'in_stock',
      acquisitionType: 'buylist',
      // El BRUTO que se le ofertó al vendedor (precio capturado a mano en M5: sin mercado no hay curva).
      acquisitionCostCents: 2500,
      // locationId AUSENTE: como nace una pieza convertida. Desde SU-1 no es lo que la retiene.
    },
    {
      // SU-1: el reset también re-apunta la carta — una BD sembrada antes de SU-1 la tiene en `common` (con
      // precio), y sin esto la pieza saldría de la cola en la primera corrida.
      cardId: cardIds[E2E_CARDS.nopref.externalId],
      ownerType: 'platform',
      ownerUserId: null,
      ownershipStatus: null,
      status: 'in_stock',
      locationId: null,
      listPriceCents: null,
    },
  );

  // Bóveda del cliente: un settled (retirable) y un pending (NO retirable).
  await upsertItem(
    E2E_FOLIOS.custSettled,
    {
      cardId: cardIds[E2E_CARDS.charizard.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'customer',
      ownerUserId: customerId,
      ownershipStatus: 'settled',
      status: 'in_custody',
      acquisitionType: 'compra',
      locationId: custodyLoc.id,
    },
    { ownerType: 'customer', ownerUserId: customerId, ownershipStatus: 'settled', status: 'in_custody', locationId: custodyLoc.id },
  );
  await upsertItem(
    E2E_FOLIOS.custPending,
    {
      cardId: cardIds[E2E_CARDS.common.externalId],
      productType: 'raw',
      rawCondition: 'NM',
      ownerType: 'customer',
      ownerUserId: customerId,
      ownershipStatus: 'pending',
      status: 'in_custody',
      acquisitionType: 'compra',
      locationId: custodyLoc.id,
    },
    { ownerType: 'customer', ownerUserId: customerId, ownershipStatus: 'pending', status: 'in_custody', locationId: custodyLoc.id },
  );

  // 8. Dirección MX por defecto de los DOS customers.
  //
  // ⚠️ v1.51.20 (D36/D37): antes solo la tenía `customer`, y desde que `POST /buylist/requests` exige
  // `addressId` eso dejaba a `customer2` **sin poder crear ninguna solicitud** — y `customer2` es
  // justo quien ejercita `CLABE_NOT_OWN_NAME` en la suite. Sirve para DOS cosas a la vez: destino de
  // los retiros de la bóveda y ORIGEN de las solicitudes de venta.
  //
  // ⚠️ v1.67 (`M-52`) — **Y CON `recipientName`.** Esta fila nacía SIN destinatario mientras el
  // bucle de fixtures de cuenta (§12) sí lo ponía: **un campo nuevo rellenado en la mitad de los
  // sitios**. Desde que `POST /shipments[/quote]` exige destinatario (`422
  // RECIPIENT_NAME_REQUIRED`), eso dejaba la pantalla de retiro en «Falta el nombre de quien
  // recibe» y el smoke de *retirar → envío* moría ANTES del cobro — sin una sola respuesta ≥ 400
  // que lo delatara. El valor NO es `User.name` a propósito: ver `E2E_ADDRESS_RECIPIENT`.
  //
  // ⚠️ **Se RESTAURA en cada siembra, no solo al crear.** El bucle reusa la fila existente
  // (`findFirst`), así que un `create` con el campo no arregla ninguna BD ya sembrada — ni la que
  // `vault-shipments.e2e-spec.ts:38` deja con `recipientName: null` adrede para reproducir el caso
  // «fila anterior a M-52». Misma disciplina que los fixtures temporales, que restauran hash y flag
  // cada vez: *una siembra que no restaura el invariante deja el fixture a merced de la corrida
  // anterior.*
  const addressIdByUser: Record<string, string> = {};
  for (const email of [E2E_USERS.customer.email, E2E_USERS.customer2.email]) {
    const uid = userIds[email];
    const recipientName = E2E_ADDRESS_RECIPIENT[email];
    // ⚠️ `orderBy` EXPLÍCITO, y no es cosmético: `findFirst` sin orden devuelve **la fila que el
    // planificador quiera**, y una BD de larga vida tiene más de una dirección por customer (las que
    // crea `account-profile.e2e-spec.ts` por `POST /users/me/addresses`). Sin orden, la siembra
    // remediaba **una dirección al azar** y podía dejar la PREDETERMINADA sin destinatario — que es
    // justo la que la pantalla de retiro auto-selecciona. Se prefiere la predeterminada; a igualdad,
    // la más antigua (la del propio seed).
    const existingAddr = await prisma.address.findFirst({
      where: { userId: uid },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    if (existingAddr) {
      // ⛔ Solo `recipientName`: NO se toca `isDefault`. Forzarlo aquí marcaría como predeterminada
      // una fila que quizá creó un spec, y dejaría DOS predeterminadas para el mismo usuario.
      await prisma.address.update({ where: { id: existingAddr.id }, data: { recipientName } });
      addressIdByUser[email] = existingAddr.id;
    } else {
      addressIdByUser[email] = (
        await prisma.address.create({
          data: { userId: uid, ...E2E_PICKUP_ADDRESS, recipientName, isDefault: true },
        })
      ).id;
    }
  }

  // 9. ⚠️ LAS DOS SOLICITUDES DE VENTA DEL CICLO (M-46, §4.39).
  //
  // **Por qué existen:** el seed no creaba NINGUNA `SellRequest`, y ésa era la razón de raíz de que
  // DOCE pruebas de UI del ciclo se saltaran siempre (`test.skip('sin solicitud ofertada en este
  // entorno')`). El arnés del frontend **no puede fabricar una oferta emitida desde la UI** —hace
  // falta un operador trabajando la mesa de decisión— así que sin dato en la BD el gate del portal
  // del vendedor **nunca corría de verdad**: *ochenta tests en verde que no tocaban el ciclo*.
  //
  // ⚠️ **El ORDEN es normativo.** `listMine` ordena `createdAt desc` y la suite del portal exige que
  // **la primera fila NO tenga oferta**. La `ofertada` se siembra PRIMERO (queda debajo) y la
  // `cotizada` DESPUÉS (queda arriba). Se fuerzan `createdAt` explícitos para no depender de la
  // resolución del reloj entre dos inserts consecutivos.
  //
  // ⚠️ **Los montos se congelan como los congela `POST …/offer`**, no se recalculan aquí: bruto =
  // lo que la curva paga por el charizard NM, envío = el dial vigente, neto = `max(0, bruto − envío)`.
  // Si el seed inventara su propia aritmética, el portal mostraría una oferta que el backend no
  // habría podido emitir.
  const charizardId = cardIds[E2E_CARDS.charizard.externalId];
  const pickupSnapshot: Prisma.InputJsonValue = {
    ...E2E_PICKUP_ADDRESS,
    capturedAt: new Date('2026-01-05T15:00:00Z').toISOString(),
    addressId: addressIdByUser[E2E_USERS.customer.email],
  };
  const offered = E2E_SELL_REQUESTS.offered;
  await prisma.sellRequest.create({
    data: {
      userId: customerId,
      status: 'ofertada',
      quotedTotalCents: offered.grossCents,
      createdAt: new Date('2026-01-05T15:00:00Z'),
      pickupAddressSnapshot: pickupSnapshot,
      // La oferta ENVIADA: `offerState='sent'` es lo ÚNICO que hace que `offer` viaje al cliente.
      offerState: 'sent',
      offerPreparedBy: userIds[E2E_USERS.operator.email],
      offerPreparedAt: new Date('2026-01-06T15:00:00Z'),
      offerSentAt: new Date('2026-01-06T15:00:00Z'),
      offerGrossCents: offered.grossCents,
      offerShippingFeeCents: offered.shippingFeeCents,
      offerNetCents: offered.netCents,
      // ⚠️ Plazo VIVO y lejano: un deadline pasado convertiría la oferta en `OFFER_EXPIRED` y el
      // portal dejaría de ofrecer aceptar — la prueba se saltaría igual que sin fixture.
      offerAcceptDeadlineAt: new Date('2099-12-31T23:59:59Z'),
      items: {
        create: [
          {
            cardId: charizardId,
            productType: 'raw',
            rawCondition: 'NM',
            finish: 'normal',
            rarity: E2E_CARDS.charizard.rarity,
            priceBasis: 'market',
            marketMxnCents: E2E_CARDS.charizard.refNmCents,
            quotedPriceCents: offered.grossCents,
            itemStatus: 'cotizada',
            // El desglose línea por línea que el criterio 118 exige: qué compramos y a cuánto.
            offerDecision: 'buy',
            offeredPriceCents: offered.grossCents,
          },
        ],
      },
    },
  });
  await prisma.sellRequest.create({
    data: {
      userId: customerId,
      status: 'cotizada',
      quotedTotalCents: offered.grossCents,
      createdAt: new Date('2026-01-07T15:00:00Z'),
      pickupAddressSnapshot: pickupSnapshot,
      items: {
        create: [
          {
            cardId: charizardId,
            productType: 'raw',
            rawCondition: 'NM',
            finish: 'normal',
            rarity: E2E_CARDS.charizard.rarity,
            priceBasis: 'market',
            marketMxnCents: E2E_CARDS.charizard.refNmCents,
            quotedPriceCents: offered.grossCents,
            itemStatus: 'cotizada',
          },
        ],
      },
    },
  });

  // 10. ⚠️ v1.67.1 — LOS TRES ACTORES DE CUENTA (ARCHITECTURE §4.47.10.4 (a); condición de release de
  // Stream A). Ver el porqué de cada uno en `E2E_ACCOUNT_FIXTURES` / `E2E_GUEST_ORDER`.
  //
  // 10a. Contraseña TEMPORAL (cliente y operador). El `update` RESTAURA hash + flag en cada siembra:
  // el E2E que cambia la contraseña la deja cambiada y `mustChangePassword=false`; sin esto, la
  // segunda corrida no tendría temporal que probar (E2E-1: un fixture que solo funciona la primera
  // vez es un test que se apaga solo).
  for (const u of [E2E_ACCOUNT_FIXTURES.temporalCustomer, E2E_ACCOUNT_FIXTURES.temporalOperator]) {
    const passwordHash = await argon2.hash(u.password);
    await prisma.user.upsert({
      where: { email: u.email },
      create: {
        email: u.email,
        passwordHash,
        name: u.name,
        firstName: u.firstName,
        lastName: u.lastName,
        nameSource: 'user',
        role: u.role,
        locale: 'es',
        phone: u.phone,
        authProvider: 'local',
        emailVerified: true,
        mustChangePassword: true,
      },
      update: {
        passwordHash,
        name: u.name,
        firstName: u.firstName,
        lastName: u.lastName,
        nameSource: 'user',
        role: u.role,
        phone: u.phone,
        authProvider: 'local',
        status: 'active',
        emailVerified: true,
        mustChangePassword: true,
      },
    });
  }
  // 10b. Cuenta SOLO-GOOGLE: sin contraseña, nombre derivado del correo y MARCADO `derived`.
  {
    const g = E2E_ACCOUNT_FIXTURES.googleOnly;
    await prisma.user.upsert({
      where: { email: g.email },
      create: {
        email: g.email,
        passwordHash: null,
        name: g.name,
        nameSource: 'derived',
        role: 'customer',
        locale: 'es',
        phone: g.phone,
        authProvider: 'google',
        googleId: g.googleId,
        emailVerified: true,
      },
      update: {
        // Un E2E que le cree contraseña (forgot-password) o le edite el nombre deja la fila cambiada;
        // la siembra la devuelve al caso que existe para probar.
        passwordHash: null,
        name: g.name,
        nameSource: 'derived',
        role: 'customer',
        phone: g.phone,
        authProvider: 'google',
        googleId: g.googleId,
        status: 'active',
        emailVerified: true,
        mustChangePassword: false,
      },
    });
  }

  // 11. Pedido de INVITADO sin reclamar con el correo del `customer` (tercer actor de §4.47.10.4).
  //
  // Borra-y-declara por `orderNumber` (único): si una corrida lo RECLAMÓ, el paso 3 ya lo borró
  // (pasó a `userId = customer`); si no, sigue aquí con `userId = null` y hay que borrarlo a mano
  // (el reset por-usuario no lo alcanza). Sin envío asociado (no se siembra `ShipmentRequest`), así
  // que el `delete` no choca con el `Restrict` de `ShipmentRequest.orderId`.
  const prevGuest = await prisma.order.findUnique({
    where: { orderNumber: E2E_GUEST_ORDER.orderNumber },
    select: { id: true },
  });
  if (prevGuest) {
    await prisma.shipmentRequest.deleteMany({ where: { orderId: prevGuest.id } });
    await prisma.order.delete({ where: { id: prevGuest.id } }); // cascada a OrderItem y OrderAccessToken
  }
  // La pieza VENDIDA de ese pedido: propia del fixture, plataforma (un invitado nunca tiene bóveda,
  // §4-G.0-1), `delivered` y sin ubicación. El reset la devuelve a ese estado en cada siembra.
  await upsertItem(
    E2E_GUEST_ORDER.folio,
    {
      cardId: charizardId,
      productType: 'raw',
      rawCondition: 'NM',
      finish: 'normal',
      ownerType: 'platform',
      status: 'delivered',
      acquisitionType: 'compra',
      acquisitionCostCents: 70000,
    },
    { ownerType: 'platform', ownerUserId: null, ownershipStatus: null, status: 'delivered', locationId: null, listPriceCents: null },
  );
  const guestItem = await prisma.inventoryItem.findUniqueOrThrow({
    where: { folio: E2E_GUEST_ORDER.folio },
    select: { id: true },
  });
  await prisma.order.create({
    data: {
      userId: null,
      // `guestEmail` va NORMALIZADO (trim + lowercase), como lo escribe el checkout de invitado.
      guestEmail: E2E_GUEST_ORDER.guestEmail.trim().toLowerCase(),
      orderNumber: E2E_GUEST_ORDER.orderNumber,
      fulfillmentMode: 'direct_ship',
      // Misma forma que `GuestAddressSnapshot` (9 campos, `recipientName` DENTRO del snapshot: canónico).
      shippingAddressSnapshot: {
        ...E2E_PICKUP_ADDRESS,
        line2: null,
        recipientName: E2E_GUEST_ORDER.recipientName,
      },
      shippingFeeCents: E2E_GUEST_ORDER.shippingFeeCents,
      locale: 'es',
      status: 'settled',
      subtotalCents: E2E_GUEST_ORDER.subtotalCents,
      processingFeeCents: E2E_GUEST_ORDER.processingFeeCents,
      ivaCents: E2E_GUEST_ORDER.ivaCents,
      totalCents: E2E_GUEST_ORDER.totalCents,
      ivaRatePct: 16,
      priceConvention: 'IVA_EXCLUSIVE',
      feeConvention: 'FEE_ON_TOP',
      cfdiStatus: 'registrado',
      paymentMethodBrand: 'visa',
      paymentMethodLast4: '4242',
      createdAt: new Date(E2E_GUEST_ORDER.createdAt),
      settledAt: new Date(E2E_GUEST_ORDER.settledAt),
      claimedAt: null,
      items: {
        create: [
          {
            inventoryItemId: guestItem.id,
            // `FrozenCardFacts` (§5.2): los 8 hechos congelados, sin presentación.
            cardSnapshot: {
              cardId: charizardId,
              name: E2E_CARDS.charizard.name,
              setName: E2E_SET.name,
              number: E2E_CARDS.charizard.number,
              productType: 'raw',
              rawCondition: 'NM',
              gradingCompany: null,
              gradeValue: null,
            },
            unitPriceCents: E2E_GUEST_ORDER.subtotalCents,
            finish: 'normal',
          },
        ],
      },
    },
  });

  // 12. ⭐⭐ P-78 (§M6-K) — LOS TRES ACTORES DE IDENTIDAD, con sus imágenes EN EL BUCKET.
  //
  // ### El hueco que cierra (medido por frontend, `FRONTEND_NOTES §71.7`)
  // El paso 3 **borra** todos los `KycProfile` y hasta hoy nadie sembraba ninguno ⇒ en el stack real
  // **no existía un solo usuario con INE en el expediente**, ni objeto que pintar. Cinco casos de
  // `kyc-identity.spec.ts` seguían contra simulación **con el servidor ya entregado** (`c80bc26`).
  //
  // ### ⚠️ El borrado del paso 3 NO se toca, y TIENE razón de ser — medido antes de tocarlo
  // Su comentario lo dice y el código lo confirma: `clabeEnc`/`rfcEnc` se cifran con la clave PII
  // **del proceso que los escribió**, y en el stack nativo esa clave es **efímera por arranque** ⇒
  // una fila de una corrida anterior devuelve `500` («Unsupported state or unable to authenticate
  // data») en la siguiente. Por eso **se siembra DESPUÉS del borrado** y **sin una sola columna de
  // PII cifrada**: las llaves del INE son cadenas en claro y no tienen ese problema.
  // Y por eso el `update` de abajo pone `clabeEnc`/`clabeHmac` a `null`: si un E2E le guarda una
  // CLABE a estos actores, la siguiente siembra la retira en vez de dejar una bomba de relojería.
  //
  // ### Idempotencia REAL, que es lo que hace útil al fixture
  // El `update` restaura **todas** las columnas de la decisión (`kycStatus`, llaves,
  // `rejectionReason`, `reviewedAt/By`, `verifiedAt/By`): la corrida que RECHAZA a `kyc.reject` deja
  // la fila rechazada, y la siguiente siembra la devuelve a `pending`. *Un fixture que solo funciona
  // la primera vez es un test que se apaga solo* (E2E-1).
  for (const f of Object.values(E2E_KYC_FIXTURES)) {
    const passwordHash = await argon2.hash(f.password);
    // `derived` = nombre FABRICADO del correo (P-73): es el caso que hace legible el cotejo de
    // §M6-K.3. `kyc.none` lleva nombre tecleado para que el contraste exista.
    const nameSource = f.name === f.email.split('@')[0] ? 'derived' : 'user';
    const user = await prisma.user.upsert({
      where: { email: f.email },
      create: {
        email: f.email,
        passwordHash,
        name: f.name,
        nameSource,
        role: 'customer',
        locale: 'es',
        phone: f.phone,
        authProvider: 'local',
        emailVerified: true,
      },
      update: {
        passwordHash,
        name: f.name,
        nameSource,
        role: 'customer',
        phone: f.phone,
        authProvider: 'local',
        status: 'active',
        emailVerified: true,
        mustChangePassword: false,
      },
      select: { id: true },
    });
    const kyc = {
      kycStatus: f.kycStatus,
      ineFrontKey: f.frontKey,
      ineBackKey: f.backKey,
      // Estado de decisión LIMPIO en cada siembra (§M6-K.4/K.7).
      rejectionReason: null,
      reviewedAt: null,
      reviewedBy: null,
      verifiedAt: null,
      verifiedBy: null,
      // ⛔ Ninguna PII cifrada: ver arriba (clave efímera por proceso).
      clabeEnc: null,
      clabeHmac: null,
      capPerRequestCentsOverride: null,
      capPerMonthCentsOverride: null,
    };
    await prisma.kycProfile.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...kyc },
      update: kyc,
    });
    // ⭐ v1.70 (`C15`): el PERMISO de subida de cada key. Sin él, el fixture tendría keys que el
    // producto **rechazaría** al re-registrarlas (`422 INE_UPLOAD_KEY_INVALID`) — un dato de prueba
    // que el sistema no aceptaría no sirve para medir el sistema.
    for (const key of [f.frontKey, f.backKey]) {
      if (!key) continue;
      await prisma.kycUploadGrant.upsert({
        where: { objectKey: key },
        create: { userId: user.id, objectKey: key, contentType: E2E_KYC_INE_IMAGES.contentType },
        update: { userId: user.id },
      });
    }
    // Dirección de origen: `kyc.review` la necesita para que el panel de cotejo de §M6-K.3 tenga
    // algo que enseñar al lado del documento (y para poder vender, D36/D37).
    //
    // ⚠️ **Aquí `f.name` SÍ es el valor correcto** —y es la ÚNICA dirección del seed donde lo es—
    // porque el panel de cotejo de §M6-K.3 existe para comparar el nombre de la cuenta con el del
    // documento: un destinatario distinto del titular volvería el fixture mudo justo en lo que la
    // pantalla mide. Para los customers principales la elección es la opuesta y por la razón
    // simétrica (ver `E2E_ADDRESS_RECIPIENT`): allí coincidir escondería un fallback prohibido.
    //
    // ⚠️ **Se RESTAURA, no solo se crea.** Este bloque era `if (!address) create`, así que una BD ya
    // sembrada se quedaba con lo que hubiera: puesto el campo a `NULL` por una corrida previa, la
    // siguiente siembra **no lo devolvía** (medido). Es la MISMA forma del defecto de `M-52` en
    // §8 —un invariante de fixture que la siembra no reafirma— y se cierra igual.
    const address = await prisma.address.findFirst({
      where: { userId: user.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    if (address) {
      await prisma.address.update({ where: { id: address.id }, data: { recipientName: f.name } });
    } else {
      await prisma.address.create({
        data: { userId: user.id, ...E2E_PICKUP_ADDRESS, recipientName: f.name, isDefault: true },
      });
    }
  }
  // 12a. ⭐ v1.81 (M-64): el catálogo de CP del arnés (`E2E_POSTAL_CODES`). Idempotente (`@@unique([postalCode,
  // neighborhood])` + `skipDuplicates`): re-sembrar no duplica ni pisa lo que un spec haya añadido.
  await prisma.postalCode.createMany({ data: [...E2E_POSTAL_CODES], skipDuplicates: true });

  // 12b. Las DOS imágenes, EN EL BUCKET. Sin el objeto se mediría un marco vacío (`naturalWidth`
  // = 0), que es peor que no medir: el `<img>` existe y el test pasa por la forma.
  // **Best effort a propósito:** el seed corre también donde no hay object storage (`npm run
  // seed:synthetic` a secas). Si no hay, **avisa fuerte** y sigue — las filas quedan sembradas y lo
  // único que falla es lo que de verdad necesita el bucket.
  await seedIneObjects();

  // 13. ⭐ P-REL-3 — LA CUBETA SPEI: dos `ManualRefund` `pending` con su caso `refunded` (ver `E2E_SPEI_FIXTURE`).
  await seedSpeiBucket(prisma, {
    adminId: userIds[E2E_USERS.admin.email],
    operatorId: userIds[E2E_USERS.operator.email],
    cardId: charizardId,
    custodyLocationId: custodyLoc.id,
  });

  // 14. §DYN.2 — Destacadas VIGENTES al sembrar (ver `seedFeaturedSelection`).
  await seedFeaturedSelection(prisma);
}

/** Marca de la selección que escribe el seed (en `dials`, que es libre): la distingue de una calculada por la app. */
const SEED_FEATURED_SOURCE = 'seed-e2e';

/**
 * Paso 14 (§DYN.2) — **una selección de Destacadas vigente para el día de portada que se sirve**, para que `GET
 * /catalog/featured` traiga datos en un stack recién sembrado. Sin esto la portada sale vacía hasta el primer tic de
 * `featured-rotation` (hasta 15 min; medido por frontend) y las pruebas `@real` tenían que forzarla con `POST
 * /admin/jobs/featured-rotation {force:true}`. §DYN.2 no norma un arranque del job: lo hace el seed.
 *
 * Es un FIXTURE, no un sorteo: las piezas `E2E-LST-*` de plataforma, raw/graded, en orden de folio, una por llave. Con la
 * FORMA de un sorteo real (tester-e2e IMPORTANTE-1): tantos lugares como `featuredRandomSlots + featuredNewArrivalSlots` (10
 * con el seed), y las DOS últimas llaves por folio son «recién llegadas» (`firstListedAt` dentro de la ventana; las demás, 60
 * días atrás) y ocupan los lugares `new_arrival` del principio, como `selectFeatured`. Así «Recién llegada» sale en un stack
 * recién sembrado (criterios 923 y 939 (b)), y también en el sorteo real del tic o de `force`, que lee las mismas fechas.
 * El sorteo real (`selectFeatured`, por `P`) necesita el cuerpo de venta y vive en la app; la lectura
 * (§DYN.2.2) ya omite lo que no tenga grupo vivo (vendido, sin precio). Con ella, el tic ve el día como existente y no lo
 * reescribe (portada estable durante la suite); `force` la sustituye, y al día siguiente el tic calcula la suya.
 *
 * Idempotente: re-sembrar borra y reescribe SOLO la del seed (misma composición). Una selección CALCULADA por la app para ese
 * día (tic o `force`) no se toca: ya es vigente.
 */
async function seedFeaturedSelection(prisma: PrismaClient): Promise<void> {
  const hourRow = await prisma.configSetting.findUnique({ where: { key: SettingKey.FEATURED_ROTATION_HOUR } });
  const hour = typeof hourRow?.valueJson === 'number' ? hourRow.valueJson : (SETTING_DEFAULTS[SettingKey.FEATURED_ROTATION_HOUR] as number);
  const day = portadaServedDay(new Date(), hour);
  const businessDate = new Date(`${day}T00:00:00.000Z`);
  const effectiveFrom = portadaEffectiveFrom(day, hour);
  const dial = async (key: string): Promise<number> => {
    const row = await prisma.configSetting.findUnique({ where: { key } });
    return typeof row?.valueJson === 'number' ? row.valueJson : (SETTING_DEFAULTS[key as keyof typeof SETTING_DEFAULTS] as number);
  };
  const randomSlots = await dial(SettingKey.FEATURED_RANDOM_SLOTS);
  const newArrivalSlots = await dial(SettingKey.FEATURED_NEW_ARRIVAL_SLOTS);

  const items = await prisma.inventoryItem.findMany({
    where: { folio: { startsWith: 'E2E-LST-' }, ownerType: 'platform', status: 'listed', productType: { in: ['raw', 'graded'] } },
    orderBy: { folio: 'asc' },
    select: { id: true, cardId: true, productType: true, rawCondition: true, gradingCompany: true, gradeValue: true, finish: true },
  });
  const keys = new Map<string, { cardId: string; productType: 'raw' | 'graded'; gradeKey: string; finish: Finish }>();
  const idsByKey = new Map<string, string[]>();
  for (const it of items) {
    const gradeKey = tryBuildGradeKey(it);
    if (gradeKey == null) continue;
    const k = { cardId: it.cardId, productType: it.productType as 'raw' | 'graded', gradeKey, finish: it.finish };
    const kk = featuredKeyOf(k);
    if (!keys.has(kk)) keys.set(kk, k);
    idsByKey.set(kk, [...(idsByKey.get(kk) ?? []), it.id]);
  }
  // «Recién llegadas»: las DOS últimas llaves por folio (`firstListedAt` 1 h antes del inicio del día de portada, o de ahora
  // si es antes: dentro de cualquier ventana ≥ 1 día). El resto, 60 días atrás (fuera de la ventana máxima de 30). Se
  // escribe en cada siembra (idempotente: mismas llaves) y ANTES de mirar si hay selección: el tic y `force` la leen también.
  const recentKeys = [...keys.keys()].slice(-2);
  const recentAt = new Date(Math.min(Date.now(), effectiveFrom.getTime()) - 60 * 60_000);
  const oldAt = new Date(effectiveFrom.getTime() - 60 * 86_400_000);
  const recentIds = recentKeys.flatMap((k) => idsByKey.get(k) ?? []);
  await prisma.inventoryItem.updateMany({ where: { id: { in: items.map((i) => i.id).filter((id) => !recentIds.includes(id)) } }, data: { firstListedAt: oldAt } });
  await prisma.inventoryItem.updateMany({ where: { id: { in: recentIds } }, data: { firstListedAt: recentAt } });

  const existing = await prisma.featuredSelection.findUnique({ where: { businessDate } });
  if (existing) {
    const source = (existing.dials as { source?: unknown } | null)?.source;
    if (source !== SEED_FEATURED_SOURCE) return;
    await prisma.featuredSelection.delete({ where: { businessDate } });
  }
  // La forma de `selectFeatured`: primero los lugares `new_arrival` (hasta `featuredNewArrivalSlots`), luego `pool` hasta
  // completar `featuredRandomSlots + featuredNewArrivalSlots` lugares (≤ 20, el CHECK de M-93).
  const na = recentKeys.slice(0, Math.max(0, newArrivalSlots)).map((k) => keys.get(k)!);
  const naSet = new Set(na.map(featuredKeyOf));
  const total = Math.min(20, randomSlots + newArrivalSlots);
  const pool = [...keys.values()].filter((k) => !naSet.has(featuredKeyOf(k))).slice(0, Math.max(0, total - na.length));
  const picks = [
    ...na.map((k) => ({ slotKind: 'new_arrival' as const, ...k })),
    ...pool.map((k) => ({ slotKind: 'pool' as const, ...k })),
  ];
  await prisma.featuredSelection.create({
    data: {
      businessDate,
      effectiveFrom: portadaEffectiveFrom(day, hour),
      // 32 bytes hex deterministas: la columna guarda la semilla del sorteo; aquí no hay sorteo.
      seed: createHash('sha256').update(`${SEED_FEATURED_SOURCE}:${day}`).digest('hex'),
      dials: { source: SEED_FEATURED_SOURCE, rotationHour: hour },
      poolCount: pool.length,
      newArrivalCandidates: recentKeys.length,
      forcedByUserId: null,
      items: { create: picks.map((k, i) => ({ position: i + 1, ...k })) },
    },
  });
}

/**
 * Paso 13 (P-REL-3). **Idempotente con IDs estables**: todo se encuentra por su clave única (`email`, `folio`,
 * `orderNumber`, `orderId`, `orderItemId`, `placementItemId`, `idempotencyKey`) y se RESTAURA, no se recrea — el spec
 * puede guardar ids entre corridas y una segunda siembra deja exactamente el mismo estado.
 *
 * Lo que el E2E puede mover y la siembra devuelve:
 *  - `paid` / `cancelled` ⇒ la fila vuelve a `pending` con TODOS los sellos de pago y cancelación a `null`
 *    (`paidAt`, `paidByUserId`, `speiReference`, `paidNote`, `paidClabeHmac`, `cancelled*`, `paidNotifiedAt`);
 *  - `reissue` de la cancelada ⇒ la re-emisión (`reissue:<id>`, viva, mismo caso y canal) se BORRA **antes** de volver
 *    la original a `pending` — si no, el índice único parcial `ManualRefund_live_per_case_source_key` lo impediría.
 *    Se borra TODA fila del cliente que no sea una de las dos claves fijas (una re-emisión de re-emisión incluida),
 *    soltando antes `reissuedFromId` (FK `Restrict` entre ellas);
 *  - `PUT /users/me/kyc {clabe}` ⇒ se borra su `KycProfile` (sin CLABE; clave PII efímera, ver el paso 3).
 */
async function seedSpeiBucket(
  prisma: PrismaClient,
  ctx: { adminId: string; operatorId: string; cardId: string; custodyLocationId: string },
): Promise<void> {
  const F = E2E_SPEI_FIXTURE;
  const passwordHash = await argon2.hash(F.customer.password);
  const user = await prisma.user.upsert({
    where: { email: F.customer.email },
    create: {
      email: F.customer.email,
      passwordHash,
      name: F.customer.name,
      nameSource: 'user',
      role: 'customer',
      locale: 'es',
      phone: F.customer.phone,
      authProvider: 'local',
      emailVerified: true,
    },
    update: {
      passwordHash,
      name: F.customer.name,
      nameSource: 'user',
      role: 'customer',
      phone: F.customer.phone,
      authProvider: 'local',
      emailVerified: true,
      status: 'active',
      mustChangePassword: false,
    },
  });
  await prisma.kycProfile.deleteMany({ where: { userId: user.id } });

  // Re-emisiones y cualquier otra fila del cliente fuera de las dos claves fijas.
  const fixedKeys = Object.values(F.rows).map((r) => r.idempotencyKey);
  const stray = { customerUserId: user.id, idempotencyKey: { notIn: fixedKeys } };
  await prisma.manualRefund.updateMany({ where: stray, data: { reissuedFromId: null } });
  await prisma.manualRefund.deleteMany({ where: stray });

  // La orden de bóveda `settled` (origen de los dos casos).
  const orderData = {
    userId: user.id,
    fulfillmentMode: 'vault' as const,
    status: 'settled' as const,
    subtotalCents: F.order.subtotalCents,
    shippingFeeCents: 0,
    processingFeeCents: F.order.processingFeeCents,
    ivaCents: F.order.ivaCents,
    ivaRatePct: 16,
    totalCents: F.order.totalCents,
    priceConvention: 'IVA_INCLUSIVE' as const, feeConvention: 'FEE_ON_TOP' as const,
    // M-50: toda orden `IVA_INCLUSIVE` archiva el dial con el que se derivaron sus precios (y viceversa;
    // candado `iva-price-convention.e2e-spec.ts`). 100 = el default de `IVA_TRANSFER_PCT`.
    ivaTransferPct: 100,
    locale: 'es' as const,
    createdAt: new Date(F.order.createdAt),
    settledAt: new Date(F.order.settledAt),
  };
  const order = await prisma.order.upsert({
    where: { orderNumber: F.order.orderNumber },
    create: { orderNumber: F.order.orderNumber, ...orderData },
    update: orderData,
  });
  const settledAt = new Date(F.order.settledAt);
  const resolvedAt = new Date(F.order.resolvedAt);
  const placementData = {
    status: 'placed' as const,
    createdAt: settledAt,
    preparedAt: settledAt,
    preparedByUserId: ctx.operatorId,
    placedAt: settledAt,
    placedByUserId: ctx.operatorId,
    locationId: ctx.custodyLocationId,
    cancelledAt: null,
    cancelledByUserId: null,
    cancelReason: null,
  };
  const placement = await prisma.vaultPlacement.upsert({
    where: { orderId: order.id },
    create: { orderId: order.id, ...placementData },
    update: placementData,
  });

  for (const [k, r] of Object.entries(F.rows)) {
    const missingReason = k === 'pay' ? ('not_found' as const) : ('damaged' as const);
    // La pieza original, como la deja `originalToPlatform`: plataforma, `lost|damaged`, sin dueño.
    const pieceState = {
      ownerType: 'platform' as const,
      ownerUserId: null,
      ownershipStatus: null,
      status: missingReason === 'not_found' ? ('lost' as const) : ('damaged' as const),
      locationId: null,
      listPriceCents: null,
    };
    const piece = await prisma.inventoryItem.upsert({
      where: { folio: r.folio },
      create: {
        folio: r.folio,
        cardId: ctx.cardId,
        productType: 'raw',
        rawCondition: 'NM',
        finish: 'normal',
        acquisitionType: 'compra',
        acquisitionCostCents: 20000,
        ...pieceState,
      },
      update: pieceState,
    });
    const orderItem =
      (await prisma.orderItem.findFirst({ where: { orderId: order.id, inventoryItemId: piece.id } })) ??
      (await prisma.orderItem.create({
        data: {
          orderId: order.id,
          inventoryItemId: piece.id,
          cardSnapshot: { cardId: ctx.cardId, name: E2E_CARDS.charizard.name, setName: E2E_SET.name, number: E2E_CARDS.charizard.number, productType: 'raw', rawCondition: 'NM', gradingCompany: null, gradeValue: null },
          unitPriceCents: r.unitPriceCents,
          finish: 'normal',
        },
      }));
    const vpiData = { prepStatus: 'missing' as const, prepMarkedAt: settledAt, prepMarkedByUserId: ctx.operatorId, missingReason };
    const vpi = await prisma.vaultPlacementItem.upsert({
      where: { orderItemId: orderItem.id },
      create: { placementId: placement.id, orderItemId: orderItem.id, inventoryItemId: piece.id, ...vpiData },
      update: vpiData,
    });
    const caseData = {
      source: 'vault_purchase' as const,
      status: 'refunded' as const,
      customerUserId: user.id,
      originalInventoryItemId: piece.id,
      missingReason,
      originOrderItemId: orderItem.id,
      openedAt: settledAt,
      openedByUserId: ctx.operatorId,
      resolvedAt,
      resolvedByUserId: ctx.adminId,
      replacementInventoryItemId: null,
      replacementShipmentItemId: null,
      voidNote: null,
      refundAmountCents: r.amountCents,
      refundReason: r.refundReason,
      refundPaidRefCents: r.unitPriceCents,
      refundMarketRefCents: null,
      refundMarketRefDate: null,
      refundAboveRefConfirmed: false,
    };
    const kase = await prisma.replacementCase.upsert({
      where: { placementItemId: vpi.id },
      create: { placementItemId: vpi.id, ...caseData },
      update: caseData,
    });
    const mrData = {
      source: 'case_excess' as const,
      status: 'pending' as const,
      customerUserId: user.id,
      replacementCaseId: kase.id,
      paymentRefundId: null,
      orderId: order.id,
      amountCents: r.amountCents,
      merchandiseCents: r.merchandiseCents,
      merchandiseIvaCents: r.merchandiseIvaCents,
      processingFeeCents: r.processingFeeCents,
      compensationCents: r.compensationCents,
      createdAt: resolvedAt,
      createdByUserId: ctx.adminId,
      paidAt: null,
      paidByUserId: null,
      speiReference: null,
      paidNote: null,
      paidClabeHmac: null,
      cancelledAt: null,
      cancelledByUserId: null,
      cancelNote: null,
      reissuedFromId: null,
      announcedNotifiedAt: resolvedAt,
      paidNotifiedAt: null,
    };
    await prisma.manualRefund.upsert({
      where: { idempotencyKey: r.idempotencyKey },
      create: { idempotencyKey: r.idempotencyKey, ...mrData },
      update: mrData,
    });
  }
}

/**
 * Sube las dos imágenes del fixture de INE al object storage, con **llave determinista** (una
 * segunda corrida **sobrescribe el mismo objeto** en vez de dejar un huérfano — la misma disciplina
 * que §M6-K.4.1 le impone al producto).
 *
 * ⚠️ Lee `S3_*` del entorno con **los mismos defaults que `UploadsService`**: si alguien cambia el
 * bucket en un sitio y no en el otro, el fixture apunta a un objeto que la app no sirve. No se
 * reusa `UploadsService` porque su API es `presign`/`presignGet`/`deleteObject` (lo que el producto
 * necesita) y **añadirle un `putObject` solo para el seed** sería ensanchar la superficie del
 * servicio de PII por una comodidad de fixture.
 */
async function seedIneObjects(): Promise<void> {
  const endpoint = process.env.S3_ENDPOINT;
  if (!endpoint) {
    console.warn(
      '[seed-e2e] S3_ENDPOINT no definido: NO se suben las imágenes del INE. Las filas quedan ' +
        'sembradas, pero la pantalla de revisión pintaría un marco vacío y el `GET` real del ' +
        'enlace (G-3) no se puede medir.',
    );
    return;
  }
  const bucket = process.env.S3_BUCKET ?? 'tcg-photos';
  const client = new S3Client({
    region: process.env.S3_REGION ?? 'us-east-1',
    endpoint,
    forcePathStyle: (process.env.S3_FORCE_PATH_STYLE ?? 'true') === 'true',
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? 'minioadmin',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? 'minioadmin',
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  const objetos: { key: string; body: Buffer }[] = [];
  for (const f of Object.values(E2E_KYC_FIXTURES)) {
    if (f.frontKey) objetos.push({ key: f.frontKey, body: Buffer.from(E2E_KYC_INE_IMAGES.front, 'base64') });
    if (f.backKey) objetos.push({ key: f.backKey, body: Buffer.from(E2E_KYC_INE_IMAGES.back, 'base64') });
  }
  try {
    for (const o of objetos) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: o.key,
          Body: o.body,
          ContentType: E2E_KYC_INE_IMAGES.contentType,
        }),
      );
    }
    console.log(`✓ seed-e2e: ${objetos.length} imágenes de INE sembradas en ${bucket}.`);
  } catch (e) {
    console.warn(
      `[seed-e2e] No se pudieron subir las imágenes del INE a ${bucket} (${(e as Error).message}). ` +
        'Las filas quedan sembradas; lo que NO se puede medir sin ellas es la pantalla de revisión ' +
        'con documento y el `GET` real del enlace firmado (G-3).',
    );
  }
}

// --------- CLI runner (npm run seed:synthetic / prisma db seed en modo synthetic) ---------
if (require.main === module) {
  const prisma = new PrismaClient();
  seedE2E(prisma)
    .then(() => console.log('✓ seed-e2e: dataset sintético cargado (determinista).'))
    .catch((e) => {
      console.error('✗ seed-e2e falló:', e);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
