/**
 * e2e-fixtures.ts — Constantes DETERMINISTAS del dataset sintético de integración/E2E.
 * Propiedad: backend. Compartido por `prisma/seed-e2e.ts` (el seed) y por las suites
 * de `test/integration/*.e2e-spec.ts` (los asserts). NADA de datos reales de clientes.
 *
 * Todos los montos son enteros en centavos MXN (*Cents), como el resto del sistema.
 */

/**
 * §NOMBRE-APELLIDO: los fixtures de cliente llevan `firstName`/`lastName` válidos (sin ellos `@RequireName()` ⇒ 422 NAME_REQUIRED).
 *
 * ⚠️ v1.51.20 (D11, criterio 128(c)) — **`phone` es obligatorio en TODOS los fixtures de usuario.**
 * `POST /buylist/requests` responde `422 PHONE_REQUIRED` sin celular en la cuenta, así que un
 * fixture sin él haría que **ningún** flujo de venta arrancara. Es `User.phone` —NUESTRO dato para
 * llamar al vendedor (D12)— y **no** el de la etiqueta, que es `Address.phone`. Se parecen y no son
 * el mismo dato: por eso llevan valores DISTINTOS a propósito, para que un test que los confunda
 * falle en vez de pasar por casualidad.
 */
export const E2E_USERS = {
  customer: { email: 'customer@e2e.local', password: 'Customer123!', name: 'E2E Customer', firstName: 'Carlos', lastName: 'Mendoza', role: 'customer' as const, phone: '5511110001' },
  customer2: { email: 'customer2@e2e.local', password: 'Customer123!', name: 'E2E Customer Two', firstName: 'Diana', lastName: 'Ramírez', role: 'customer' as const, phone: '5511110002' },
  operator: { email: 'operator@e2e.local', password: 'Operator123!', name: 'E2E Operator', firstName: 'Omar', lastName: 'Salgado', role: 'vault_operator' as const, phone: '5511110003' },
  admin: { email: 'admin@e2e.local', password: 'Admin123!', name: 'E2E Admin', firstName: 'Alma', lastName: 'Beltrán', role: 'super_admin' as const, phone: '5511110004' },
} as const;

/**
 * v1.67.1 (ARCHITECTURE §4.47.10.4, condición de release de Stream A · techlead F2-1 / QA) — **los tres
 * actores de cuenta que la suite necesitaba y el seed no tenía.** Viven APARTE de `E2E_USERS` a
 * propósito: el bucle del seed y el reset transaccional por-usuario recorren `E2E_USERS`, y ningún
 * spec debe encontrarse de pronto con un «customer» que no puede operar (temporal) o no puede hacer
 * login (solo-Google). Credenciales de FIXTURE de una BD efímera/sintética: no son secretos.
 *
 *  - `temporalCustomer` / `temporalOperator`: `authProvider='local'`, `mustChangePassword=true`,
 *    contraseña temporal DETERMINISTA. Cada siembra **restaura** hash y flag (el E2E que la cambia
 *    la deja cambiada; la siguiente siembra la devuelve). Playwright: login ⇒ `/account/password` o
 *    `/admin/account/password` (§33.8) ⇒ cambio ⇒ aterrizaje por rol.
 *  - `googleOnly`: `passwordHash=NULL`, `authProvider='google'`, `googleId` ficticio,
 *    `name` derivado del correo y `nameSource='derived'`. **No puede hacer login por contraseña**
 *    (ése es el caso): `GET /users/me` ⇒ `hasPassword:false` + `nameSource:'derived'`;
 *    `change-password` ⇒ `422 PASSWORD_NOT_SET`. Backend la ejercita emitiendo el par con
 *    `AuthService.issueTokens`; en Playwright hace falta una sesión inyectada (no hay ID token de Google
 *    en CI).
 */
export const E2E_ACCOUNT_FIXTURES = {
  temporalCustomer: {
    email: 'temporal.customer@e2e.local',
    password: 'Temporal123!',
    name: 'E2E Temporal Customer',
    firstName: 'Tomás',
    lastName: 'Temporal',
    role: 'customer' as const,
    phone: '5511110005',
  },
  temporalOperator: {
    email: 'temporal.operator@e2e.local',
    password: 'Temporal123!',
    name: 'E2E Temporal Operator',
    firstName: 'Tobías',
    lastName: 'Temporal',
    role: 'vault_operator' as const,
    phone: '5511110006',
  },
  googleOnly: {
    email: 'google.only@e2e.local',
    googleId: 'e2e-google-only-sub-0001',
    /** = `email.split('@')[0]`: la regla de derivación de `auth.service.ts` y del backfill M-52b. */
    name: 'google.only',
    phone: '5511110007',
  },
} as const;

/**
 * v1.67.1 (§4.47.10.4 (a), tercer actor) — **el pedido de invitado SIN reclamar cuyo `guestEmail` es el
 * del `customer` del seed** (`emailVerified=true`). Es lo que hace que `GET /orders/claimable` devuelva
 * algo para ese cliente: sin él, `ClaimableOrdersNotice` (F7) solo era medible «con [] no hay nodo».
 *
 * Es un pedido **liquidado y entregado** (`status='settled'`, `direct_ship`): el caso real de quien
 * compró como invitado y luego se registró con el mismo correo. Reclamable = `userId IS NULL AND
 * claimedAt IS NULL AND guestEmail = correo verificado AND settledAt IS NOT NULL` (`order-claim.service.ts`,
 * v1.116.1 PT-CHK-1: solo pedidos cobrados alguna vez; este lo está).
 * Su pieza (`folio`) es PROPIA del fixture (no toca ninguna `E2E-LST-*`): plataforma, `delivered`, sin
 * ubicación (salió de la bóveda). Idempotencia: la siembra borra el pedido por `orderNumber` (reclamado
 * o no) y lo vuelve a declarar; el reclamo de una corrida no sobrevive a la siguiente siembra.
 *
 * Las cifras son del FIXTURE (congeladas, IVA_EXCLUSIVE): ninguna suite las recalcula. No se siembra
 * `stripePaymentIntentId` (columna única, nullable): no hubo cobro real.
 */
export const E2E_GUEST_ORDER = {
  orderNumber: 'TCG-E2E-GUEST-0001',
  folio: 'E2E-GST-SEED-0001',
  guestEmail: E2E_USERS.customer.email,
  recipientName: 'Invitado Del Seed',
  subtotalCents: 120000,
  shippingFeeCents: 18000,
  processingFeeCents: 0,
  ivaCents: 19200,
  totalCents: 157200,
  createdAt: '2026-01-08T15:00:00Z',
  settledAt: '2026-01-08T15:05:00Z',
} as const;

/**
 * v1.51.20 (D36/D37) — **la dirección de ORIGEN del vendedor, sembrada para los DOS customers.**
 * Sin ella `POST /buylist/requests` responde `422 PICKUP_ADDRESS_REQUIRED` y el ciclo no arranca.
 * `phone` es el del DOMICILIO (va impreso en la etiqueta), distinto de `User.phone`.
 */
export const E2E_PICKUP_ADDRESS = {
  line1: 'Av. E2E 123',
  neighborhood: 'Centro',
  city: 'CDMX',
  state: 'CDMX',
  postalCode: '01000',
  country: 'MX',
  phone: '5512345678',
} as const;

/**
 * ⭐ v1.81 (M-64 = `M-SDX-C`, API_CONTRACT §M4-SHIP.19.5) — **el catálogo de CP del arnés.**
 *
 * En producción la tabla `PostalCode` la llena devops desde SEPOMEX (`scripts/geo/import-sepomex.ts`); la migración
 * la deja VACÍA, y vacía ⇒ toda dirección nueva es `422 POSTAL_CODE_UNKNOWN`. El arnés siembra solo los CP que sus
 * pruebas usan (backend y Playwright: 44100 en `guest-checkout`/`checkout-retry`, 06600 en `buylist`), con la forma
 * de SEPOMEX (colonia, municipio/alcaldía, estado). ⛔ Son datos de PRUEBA escritos a mano, no una copia de SEPOMEX:
 * nada de producción debe leerlos como fuente.
 */
export const E2E_POSTAL_CODES: readonly { postalCode: string; neighborhood: string; municipality: string; state: string }[] = [
  { postalCode: '01000', neighborhood: 'San Ángel', municipality: 'Álvaro Obregón', state: 'Ciudad de México' },
  { postalCode: '01000', neighborhood: 'Centro', municipality: 'Álvaro Obregón', state: 'Ciudad de México' },
  { postalCode: '06600', neighborhood: 'Juárez', municipality: 'Cuauhtémoc', state: 'Ciudad de México' },
  { postalCode: '06600', neighborhood: 'Roma Norte', municipality: 'Cuauhtémoc', state: 'Ciudad de México' },
  { postalCode: '14210', neighborhood: 'Jardines de la Montaña', municipality: 'Tlalpan', state: 'Ciudad de México' },
  { postalCode: '44100', neighborhood: 'Guadalajara Centro', municipality: 'Guadalajara', state: 'Jalisco' },
  { postalCode: '64000', neighborhood: 'Monterrey Centro', municipality: 'Monterrey', state: 'Nuevo León' },
];

/**
 * ⚠️ v1.67 (`M-52`) — **QUIEN RECIBE en la dirección por defecto de los DOS customers.**
 *
 * **Por qué existe y no es una constante más:** `M-52` añadió `Address.recipientName` y la puerta
 * `422 RECIPIENT_NAME_REQUIRED` en `POST /shipments[/quote]`, pero el seed de los customers
 * principales siguió creando la fila **sin destinatario**. Resultado medido: desde el 2026-09-11 la
 * pantalla de retiro se quedaba en *«Falta el nombre de quien recibe»* y el smoke de
 * *retirar → envío* **moría antes de llegar al cobro** — un gate de dinero ciego, con **cero**
 * respuestas ≥ 400 que lo delataran.
 *
 * ⛔ **NO va dentro de `E2E_PICKUP_ADDRESS`**, aunque se siembren juntos, por DOS razones medidas:
 *  1. `resolvePickupAddressSnapshot` (buylist) **no congela `recipientName`** — el contrato lo deja
 *     fuera de `M-52` a propósito (§7: *«follow-up del stream buylist, `D-CTA-5`»*). Meterlo en la
 *     constante lo colaría en `SellRequest.pickupAddressSnapshot` (`seed-e2e.ts:698`) y el fixture
 *     dejaría de parecerse a lo que el producto escribe.
 *  2. `buylist-cycle.e2e-spec.ts:1411` deriva de esa constante las PARTES del domicilio que **ningún
 *     correo del ciclo puede llevar** (criterio 173h). El destinatario no es una parte del domicilio:
 *     ensanchar esa lista cambiaría el significado de una prueba de PII sin decirlo.
 *
 * ⚠️ **Por qué NO es `User.name` (no se copia a ciegas de los fixtures de cuenta, que sí usan
 * `f.name`):** el contrato prohíbe **dos veces** derivar el destinatario del nombre de la cuenta
 * (§3 *«⛔ Sin fallback a `User.name`: puede ser un nombre fabricado»*; §M4 *«copiado de
 * `Address.recipientName` tal cual, ⛔ jamás de `User.name`»*). Si el fixture los hiciera coincidir,
 * una regresión que reintrodujera ese fallback **pintaría el nombre correcto por casualidad** y la
 * suite no la vería. Es EXACTAMENTE la disciplina que este fichero ya aplica a `User.phone` vs
 * `Address.phone`: *valores DISTINTOS a propósito, para que un test que los confunda falle en vez de
 * pasar por casualidad*. Y es fiel al dominio: `Address.recipientName` es «quien recibe en ESTA
 * dirección» (`schema.prisma:562`), que puede no ser el titular.
 *
 * Distinto por customer: un test que confunda las dos libretas falla en vez de pasar.
 */
export const E2E_ADDRESS_RECIPIENT: Readonly<Record<string, string>> = {
  [E2E_USERS.customer.email]: 'Rosa Elena Domínguez',
  [E2E_USERS.customer2.email]: 'Héctor Domínguez Cruz',
};

/**
 * v1.51.20 (M-46, §4.39) — **las DOS solicitudes de venta del seed.** Existen porque `seed-e2e` no
 * creaba **ninguna** `SellRequest`, y ésa era la razón de raíz de que **doce** pruebas de UI del
 * ciclo se saltaran siempre (`test.skip('sin solicitud ofertada en este entorno')`): el arnés no
 * puede fabricar una oferta emitida desde la UI —hace falta un operador con la mesa de decisión— y
 * sin dato en la BD el gate del frontend **nunca corría de verdad**.
 *
 * ⚠️ **El ORDEN de creación importa y es normativo para la suite del portal.** `listMine` ordena por
 * `createdAt desc`, y `buylist-offer.spec.ts` tiene un caso que exige que **la PRIMERA fila NO tenga
 * oferta** (mira el estado previo). Por eso la `ofertada` se siembra **antes** (queda más abajo) y la
 * `cotizada` **después** (queda arriba). *Un fixture cuyo orden se elige a ciegas es un test que se
 * salta solo.*
 */
export const E2E_SELL_REQUESTS = {
  /** `ofertada` con la oferta ENVIADA: los tres montos congelados y el plazo vivo. */
  offered: {
    folioHint: 'e2e-offered',
    /** charizard NM: la curva paga 50 % de $1,000. Es el BRUTO congelado de la oferta. */
    grossCents: 50000,
    /** Tarifa de envío congelada al ofertar (D25/D31: una sola banda, siempre se descuenta). */
    shippingFeeCents: 18000,
    /** NETO ANUNCIADO = max(0, bruto − envío). Es la cifra vinculante frente al vendedor. */
    netCents: 32000,
  },
  /** `cotizada` sin oferta: la fila que el portal pinta como «te debemos una respuesta». */
  quoted: { folioHint: 'e2e-quoted' },
} as const;

/**
 * v1.86 (§AC, BACKEND_NOTES §83.seed) — `ptcgoCode: 'EEB'`: el emparejador de decks (`deck-matcher.service.ts`)
 * casa SOLO por `ptcgoCode` + número y no hay endpoint que escriba el código de un set. Sin él, los casos E2E del
 * deck de energías (FRONTEND_NOTES §107.real, `DECK_SEED`) se saltan por dato del seed. 3 letras a propósito: los
 * fixtures propios de `decks-meta-*.e2e-spec` usan códigos de 4, así que no pueden colisionar.
 */
export const E2E_SET = { externalId: 'e2e-base', name: 'E2E Base Set', series: 'E2E', releaseDate: '1999/01/09', ptcgoCode: 'EEB' } as const;

/**
 * v1.22-variantes-orden (§4.22e) — SEGUNDO set sintético, dedicado al ORDEN NATURAL del número.
 * Vive aparte de `E2E_SET` a propósito: `E2E Base Set` es la base de los flujos de dinero
 * (cotizador/checkout/bóveda) y sus 6 cartas están cableadas en asserts de varias suites; meterle
 * cartas nuevas cambiaría totales y páginas de esas pruebas. Aquí se prueba SOLO el orden:
 * `"2"` antes que `"10"` (nunca lexicográfico) y `"TG01"` AL FINAL (promo/subset con prefijo).
 */
export const E2E_ORDER_SET = {
  externalId: 'e2e-order',
  name: 'E2E Order Set',
  series: 'E2E',
  releaseDate: '2022/11/11',
  printedTotal: 20,
} as const;

/**
 * Cartas del catálogo sintético. `rarity` (crudo) se colapsa a su rareza canónica vía
 * `normalizeRarity` (catálogo canónico de rarezas); esa canónica YA NO selecciona una regla de
 * precio (v2.0, §4.36: una sola curva para todos), solo alimenta el guardarraíl premium-en-el-
 * piso (`premiumFloorGuard`) — Common→comun, Reverse Holo→reverse_holo, Rare Holo/Rare
 * Secret→ex_plus (premium). `refNmCents` es la referencia (valor de mercado) para raw:NM, que la
 * curva interpola para dar venta/compra.
 *
 * v1.22-variantes-orden (§4.22e) — `availableFinishes` se siembra SIEMPRE de forma EXPLÍCITA:
 * depender del `@default([normal])` del schema es justo lo que hacía que el bug del PO (una sola
 * casilla por carta) no pudiera fallar en ningún E2E (defecto VAR-3, ARCHITECTURE §9). El conjunto
 * cumple el mínimo normativo: `reverse` tiene DOS variantes (['normal','reverse_holo'] → dos
 * casillas: normal a la izquierda, reverse holo a la derecha) y el resto UNA (['normal'] → una
 * casilla, jamás relleno). El orden del array es el canónico `FINISH_ORDER`.
 *
 * v1.27.1 (P-13-fix, §4.25e) — se siembran también las columnas de ENTRADA de forma COHERENTE con la
 * fórmula VIGENTE del reconciliador: `availableFinishes == composeAvailableFinishes(structuralFinishes,
 * pricedFinishesSnapshot, rarity)` (la unión VUELVE — recupera el reverse del común — y se filtra
 * `normal` solo si la rareza es premium). Cuando no se declaran, el seed usa `structuralFinishes =
 * catalogFinishes = availableFinishes` y snapshot vacío. `reverse` es el caso de DOS casillas:
 * rareza Reverse Holo (NO premium) ⇒ la unión no se filtra; TCGCSV resolvió AMBAS impresiones
 * (`structuralFinishes=['normal','reverse_holo']`) y PPT confirma el reverse con precio
 * (`pricedFinishesSnapshot=['reverse_holo']`). Su `catalogFinishes` queda en `['normal']` a propósito:
 * es la señal débil write-only que nadie lee en producción — la estructura manda. Un reconcile sobre
 * estos fixtures es un NO-OP (dato consistente); ningún total/página de las suites de dinero cambia.
 */
export const E2E_CARDS = {
  charizard: { externalId: 'e2e-charizard', name: 'E2E Charizard', number: '4', rarity: 'Rare Holo', refNmCents: 100000, availableFinishes: ['normal'] }, // ex_plus, ref 1000.00
  common: { externalId: 'e2e-common', name: 'E2E Pidgey', number: '16', rarity: 'Common', refNmCents: 5000, availableFinishes: ['normal'] }, // comun
  // DOS casillas ESTRUCTURALES (§4.25a): TCGCSV resolvió ambas; PPT confirma el reverse con precio (snapshot = observabilidad).
  reverse: { externalId: 'e2e-reverse', name: 'E2E Reverse Bird', number: '17', rarity: 'Reverse Holo', refNmCents: 3000, availableFinishes: ['normal', 'reverse_holo'], catalogFinishes: ['normal'], structuralFinishes: ['normal', 'reverse_holo'], pricedFinishesSnapshot: ['reverse_holo'] }, // reverse_holo — DOS casillas (§4.22c), sostenidas por la ESTRUCTURA
  graded: { externalId: 'e2e-graded', name: 'E2E Graded Star', number: '20', rarity: 'Rare Holo', refPsa10Cents: 500000, availableFinishes: ['normal'] }, // graded PSA10
  // v2.0 (P-48): con la CURVA de compra, $6,000 de mercado ⇒ 50 % (tramo plano final) ⇒ 300000 =
  // EXACTAMENTE el umbral de INE y el tope por solicitud, que es el borde que el E2E necesita probar
  // (el cap se evalúa ANTES que el INE y usa `>`, así que el empate pasa el cap y dispara el INE).
  highvalue: { externalId: 'e2e-highvalue', name: 'E2E High Value', number: '25', rarity: 'Rare Holo', refNmCents: 600000, availableFinishes: ['normal'] },
  nopref: { externalId: 'e2e-nopref', name: 'E2E No Price', number: '99', rarity: 'Rare Secret', availableFinishes: ['normal'] }, // ex_plus SIN referencia → precio pendiente
  /**
   * v2.1.7 — carta PREMIUM con mercado ABSURDO (MX$10): el caso del GUARDARRAÍL, que hasta ahora no
   * existía en datos reales. Con el seed de la curva:
   *   VENTA:  1000 × 1.60 = 1600 < piso 2500  ⇒ basis 'floor'  ⇒ `premium_at_floor` (NO se publica)
   *   COMPRA: 1000 × 0.30 =  300 >  bin  100  ⇒ basis 'market' ⇒ SÍ se cotiza
   * Es además el escenario EXACTO de S48-M1 (las dos caras no resuelven juntas), así que la cola de
   * triage y su asimetría quedan cubiertas con datos de verdad y no solo en forma.
   *
   * v1.80.8.5 (API_CONTRACT §M2 `M2-PF`): sigue RETENIDA en VENTA porque su rareza (`Rare Secret` ⇒
   * canónica `Secret Rare`) NO está en el seed del dial `premiumFloorSalePublish` (`only` Double Rare /
   * Rare Holo EX). ⚠️ Cambiarle la rareza a una de esas dos la PUBLICARÍA al piso y vaciaría su fila.
   */
  floorpremium: { externalId: 'e2e-floor-premium', name: 'E2E Floor Premium', number: '98', rarity: 'Rare Secret', refNmCents: 1000, availableFinishes: ['normal'] },
  /**
   * v1.89⟨bmk⟩ (API_CONTRACT §BMK.2, BACKEND_NOTES §86, hallazgo de QA sobre `342f84dc`) — la carta del
   * GUARDARRAÍL del eje de COMPRA. `floorpremium` cubre el de VENTA pero en COMPRA se cotiza (300 > bin),
   * y antes de esta carta NINGUNA carta sembrada caía en «precio pendiente CON mercado > 0 guardado»:
   * todas las pendientes eran pendientes por falta de mercado. Con el seed de la curva:
   *   COMPRA: 200 × 0.30 =  60 <  bin  100  ⇒ basis 'floor'  ⇒ `premium_at_floor` ⇒ `precio_pendiente`,
   *           `referencePrice = {status:"pending"}` aunque el mercado guardado (200) sea > 0 (BMK-2).
   *   VENTA:  200 × 1.60 = 320 < piso 2500 ⇒ basis 'floor'  ⇒ retenida (`Secret Rare` fuera del dial).
   * Número `100`: entra AL FINAL del orden natural del set (detrás de `99`), así que no desplaza a
   * ninguna carta existente en el binder. Sin inventario y sin fila de cola sembrada: no toca ningún
   * conteo de la cola de precio pendiente ni de catálogo publicado. ⚠️ Subirle el mercado a ~MX$3.34 o
   * más (×0.30 ≥ bin) la saca del guardarraíl; cambiarle la rareza a una no-premium, también.
   */
  binpremium: { externalId: 'e2e-bin-premium', name: 'E2E Bin Premium', number: '100', rarity: 'Rare Secret', refNmCents: 200, availableFinishes: ['normal'] },
  /**
   * v1.50.3-d (§4.38i.9, petición de frontend vía arquitecto) — **la carta con grupo raw publicado Y
   * slab PSA 10 publicado del MISMO grado**. Es la ÚNICA situación que la API no puede fabricar sola
   * (publicar una pieza física es inventario, no precios), y sin ella tres cosas no eran verificables
   * de punta a punta contra el stack vivo:
   *   1. el **pre-vuelo de INV-D** del back-office (`publishedSlabGrades` viaja POR grupo raw, así que
   *      hace falta que la carta TENGA grupo raw — la gradeada `graded` de arriba no lo tiene);
   *   2. el **`SLAB_PUBLISHED`** de la lista de revisión (§4.38n) en modo real;
   *   3. el **`409` del `DELETE`** de §4.38(q) — es exactamente la situación que esa guarda protege.
   *
   * `refPsa10Cents` NO es un estimado del gancho: es la **referencia de MERCADO** de la pieza PSA 10
   * publicada (la fila y el estimado son la MISMA clave — ése es todo el problema de INV-D). Por eso
   * la ficha NO la muestra como estimado: `usable()` la omite por tener slab publicado.
   *
   * ⚠️ **Sin fila PSA 9 a propósito.** Un estimado de PSA 9 aquí es exactamente lo que la API sí puede
   * sembrar (`POST /admin/pricing/override` con `intent:"graded_estimate"`, que en ese grado no choca
   * con ninguna pieza publicada), y es lo que hace falta para ver `reason: SLAB_PUBLISHED` en la lista
   * de revisión — el arnés lo captura cuando lo necesita y lo retira con el `DELETE` nuevo. Ponerlo en
   * el seed haría que la ficha de esta carta mostrara el gancho de forma permanente, y el arnés del
   * front elige su carta «sin gancho» tomando el primer grupo NO raw del catálogo.
   *
   * Precio raw deliberadamente BAJO (por debajo de `common`, MX$600): el arnés del front toma las DOS
   * raw MÁS CARAS como cartas del escenario, y sembrarles estimados sobre una carta con slab publicado
   * chocaría contra INV-D con un `409` en la propia siembra.
   */
  slabbed: { externalId: 'e2e-slab-raw', name: 'E2E Slab And Raw', number: '30', rarity: 'Rare Holo', refNmCents: 30000, refPsa10Cents: 800000, availableFinishes: ['normal'] },
  /**
   * v1.50.3-d (§4.38i.9) — **TERCERA carta raw publicada.** Con solo dos (charizard y common) el arnés
   * del front no podía cubrir a la vez «un solo grado» (ficha informa, teja no promueve) y «dos grados
   * SIN destacar»: un caso pisaba al otro sobre la misma carta. Su precio queda entre `common` y
   * `slabbed` para que el orden por precio del arnés sea estable y esta sea la 3ª raw, no una de las
   * dos del escenario.
   */
  thirdraw: { externalId: 'e2e-third-raw', name: 'E2E Third Bird', number: '31', rarity: 'Common', refNmCents: 40000, availableFinishes: ['normal'] },
  /**
   * v1.50.3-e (§4.38i.9) — **CUARTA carta raw publicada, y LIBRE**: nace SIN ninguna fila de estimado
   * y ningún caso la deja con estado propio.
   *
   * La razón va más allá del hueco puntual que la pidió: con tres cartas, los escenarios empezaban a
   * **reciclarse** entre casos, y un fixture que obliga a reciclar crea **acoplamiento entre pruebas**
   * —la que corre segunda hereda el estado que dejó la primera—, que es exactamente lo que un fixture
   * sintético existe para evitar. Aquí la usa el caso de la **red de coherencia con UN SOLO grado**
   * (§4.38n.2-ter): PSA 10 por debajo del raw, **sin** PSA 9.
   *
   * Precio DEBAJO de `thirdraw` y ENCIMA de `slabbed`: el arnés del front toma las dos raw más caras
   * como cartas de escenario y `thirdraw` como la tercera; entrar por debajo de ambas deja ese orden
   * intacto y hace de ésta la CUARTA por precio, que es lo que su nombre promete.
   */
  fourthraw: { externalId: 'e2e-fourth-raw', name: 'E2E Fourth Bird', number: '32', rarity: 'Common', refNmCents: 35000, availableFinishes: ['normal'] },
  /**
   * v1.50.3-e (petición de QA) — **la carta de las DOS filas que la API del contrato NO puede
   * fabricar**: un estimado con `capturedDate` VIEJA y un estimado de origen **automático**
   * (`isManualOverride: false`). El `POST /admin/pricing/override` escribe **siempre** manual y
   * **siempre** con la fecha de hoy, así que sin seed no había forma de ejercitar contra el stack vivo
   * ni `?reason=STALE` con una fila **automática**, ni el sabor de `isManual: false` del diagnóstico.
   *
   * Sin ella, esas dos superficies solo estaban cubiertas por unitarios con dobles: el E2E fabricaba lo
   * rancio con un `updateMany` de `capturedDate` sobre una fila MANUAL (caso `8d`), que es el otro
   * sabor — el que tiene el remedio **opuesto** (recapturar vs. mirar el ingest, §4.38n.2-bis).
   *
   * **Carta PROPIA y no una reutilizada, por la misma razón que `fourthraw`**: sus filas viven ahí
   * permanentemente (siempre rancias, por construcción), y colgarlas de una carta de escenario habría
   * metido ruido `STALE` en todos los casos que la usan.
   *
   * Las cifras son COHERENTES a propósito (PSA 10 > raw, muy por debajo del múltiplo máximo, PSA 10 >
   * PSA 9): así esta carta **nunca** entra al filtro por defecto de la lista de revisión —que es la
   * señal de incoherencia y no debe ensuciarse— y solo aparece bajo el opt-in `?reason=STALE`.
   * Precio raw por debajo de todas las demás raw publicadas: entra al final del orden por precio.
   */
  staleest: { externalId: 'e2e-stale-est', name: 'E2E Stale Estimate', number: '33', rarity: 'Common', refNmCents: 25000, availableFinishes: ['normal'] },
  /**
   * v1.86 (§AC, BACKEND_NOTES §83.seed) — las DOS cartas del deck de energías de E2E (`frontend/e2e/utils/
   * accessories-scenario.ts` `DECK_SEED`: `EEB 40` y `EEB 41`, dos copias cada una). El arnés cura el deck por API
   * y el emparejador las casa por `ptcgoCode` + número; cada una lleva DOS piezas `listed` (`E2E_FOLIOS.deck*`)
   * porque con Stripe de prueba la sesión de un idioma deja apartada una y la del otro usa la segunda.
   *
   * Precio NM **MX$50**, por debajo de TODAS las raw publicadas: el arnés de `grading.ts` ordena las raw por precio
   * descendente y toma las primeras; entrando al final ese orden no se mueve. Ningún estimado ni estado propio.
   */
  deckember: { externalId: 'e2e-ac-deck-ember', name: 'E2E Deck Ember', number: '40', rarity: 'Common', refNmCents: 5000, availableFinishes: ['normal'] },
  deckspark: { externalId: 'e2e-ac-deck-spark', name: 'E2E Deck Spark', number: '41', rarity: 'Common', refNmCents: 5000, availableFinishes: ['normal'] },
  /**
   * v1.113.3 (hallazgo 5 de QA/tester-e2e de la release de la portada) — **la carta que pasa el gate de la vitrina**
   * («Joyas para gradear»). Ninguna carta del seed lo pasaba, así que la vitrina nunca se veía en un gate local. Raw
   * publicada (`E2E_FOLIOS.listedGemHunt`) con estimados PSA 10 y PSA 9 FRESCOS (`E2E_GEM_ESTIMATES`) y coherentes: PSA 10 >
   * raw y ≤ 100×, PSA 10 ≥ PSA 9, y PSA 9 ≥ (raw + costo de gradeo) × 1.3 con los diales de seed.
   *
   * ⛔ **El seed NO enciende el dial** (`grading_hook_enabled` sigue `off`): encenderlo autoriza la obtención de paga y es
   * del dueño (§4.38r.3). Con el dial encendido (el arnés del front lo enciende con su guarda), esta carta sale en la
   * vitrina sin sembrar nada más. Precio NM MX$60, de los más bajos: el arnés de `grading.ts` toma las raw más caras.
   */
  gemhunt: { externalId: 'e2e-gem-hunt', name: 'E2E Gem Hunt', number: '34', rarity: 'Common', refNmCents: 6000, availableFinishes: ['normal'] },
  /**
   * v1.116.3⟨ids⟩ (API_CONTRACT §IDS, petición de frontend `e2e/ids-real.spec.ts`) — **la carta de las versiones de liga**.
   * Sin ella el stack sembrado no tenía ningún `CardProduct stamped` (ni este entorno tiene salida a tcgcsv.com para que el
   * barrido o `attach` lo traigan), y la fila «De liga», la faceta `stamped` y el filtro solo se medían contra mocks.
   * Su producto de liga, sus piezas y su candidata: `E2E_IDS`.
   *
   * **Carta PROPIA y no una reutilizada**: colgar la liga de una carta de escenario le cambiaría su ficha (selector de
   * versiones) y su rejilla (una teja por versión) a pruebas que no la esperan. **Con pieza inglesa sin liga**: así la carta
   * tiene, como cualquier otra del seed, una teja con el enlace llano a su ficha (`seo-raw-html.spec.ts` C2 lo exige de cada
   * carta de la página).
   * Precios a propósito en MEDIO de las raw publicadas: por debajo de `staleest` (los arneses del front toman las raw más
   * CARAS) y por encima de las del deck y de `gemhunt` (`accessories-scenario.ts` toma la más BARATA).
   */
  league: { externalId: 'e2e-league', name: 'E2E League Bird', number: '35', rarity: 'Common', refNmCents: 20000, availableFinishes: ['normal'] },
} as const;

/**
 * v1.116.3⟨ids⟩ (API_CONTRACT §IDS.1/.3/.4/.5) — **las versiones de liga del seed**, sobre `E2E_CARDS.league`:
 *  - `stamped`: un `CardProduct kind='stamped'` colgado (League Cup, grupo 1539) con su PROPIA `PriceReference` raw NM
 *    `holofoil` (`refNmCents`, MXN nativo, manual como el resto del seed). Acabado `holofoil` a propósito: la carta base es
 *    `normal`, así que la ficha pinta la fila sin liga y la de liga con acabados distintos (y la clave lógica
 *    `(carta, raw, raw:NM, acabado)` de `seed-idempotency` no se repite).
 *  - `pieces`: cuatro piezas `listed` de plataforma con folio PROPIO (`E2E-IDS-*`, fuera de `E2E_FOLIOS` y fuera del prefijo
 *    `E2E-LST-` que alimenta Destacadas): `(en, P)` y `(es, P)` del producto y `(es, null)`/`(en, null)` de la carta base. Con
 *    ellas `versions[]` de la ficha = `en`, `es`, luego la fila de liga `en.P.holofoil`/`es.P.holofoil` (la forma de IDS-B8).
 *    `createdAt` VIEJO y fijo (`piecesCreatedAt`) — DEFENSA, no requisito (TL-IDS-6): con fecha vieja las tejas de esta
 *    carta van al final de la rejilla `newest`. Las pruebas `@real` que toman «el primer grupo» (`catalog-freshness`,
 *    `pricing-curve`, `seo-raw-html` C2) leen el enlace y el precio de CADA versión desde `f2cd0e31` (frontend; NO MEDIDO por
 *    backend), así que ya no necesitan que esta carta quede atrás; la fecha solo evita que una prueba nueva que asuma «primer
 *    grupo = sin liga» falle por el seed. Retirarla exige antes la ablación con QA (seed sin la fecha ⇒ suites `@real` verdes).
 *  - `candidate`: una `StampedProductCandidate` SIN colgar (Prize Pack, 22880) para la captura de la carta. Un `attach` de una
 *    prueba la consume; la siembra siguiente borra el producto que ese `attach` creó (y sus referencias) y la repone.
 * ⛔ `tcgplayerProductId` fuera de los rangos aleatorios de las suites (700M–890M, 990M+) y del sellado (`610000001`).
 */
export const E2E_IDS = {
  stamped: {
    tcgplayerProductId: 620000001,
    name: 'E2E League Bird - 35/102 (League Cup)',
    stampType: 'league' as const,
    stampLabel: null,
    sourceGroupId: 1539,
    finish: 'holofoil' as const,
    refNmCents: 12000,
  },
  pieces: [
    { folio: 'E2E-IDS-0001', language: 'en' as const, stamped: true, acquisitionCostCents: 6000 },
    { folio: 'E2E-IDS-0002', language: 'es' as const, stamped: true, acquisitionCostCents: 5000 },
    { folio: 'E2E-IDS-0003', language: 'es' as const, stamped: false, acquisitionCostCents: 8000 },
    { folio: 'E2E-IDS-0004', language: 'en' as const, stamped: false, acquisitionCostCents: 9000 },
  ],
  piecesCreatedAt: '2024-01-01T00:00:00.000Z',
  candidate: {
    tcgplayerProductId: 620000002,
    groupId: 22880,
    name: 'E2E League Bird - 35/102',
    stampType: 'prize_pack' as const,
    stampLabel: null,
    finishes: ['normal'] as const,
  },
  /**
   * v1.116.4⟨ids⟩ (QA sobre `f2cd0e31`: criterios 963–968 sin medir en navegador) — un Meta deck PUBLICADO (curado, `manual`)
   * con UNA línea: `quantity` × la carta de liga, casada. Con las cuatro piezas de arriba el surtido de §IDS.6 da 3 = las dos
   * sin liga (`en`, `es`) + la de liga más barata (la de liga solo entra porque no alcanzan las sin liga): tres tramos en
   * `units`. No crea piezas (no mueve los conteos `@real` del catálogo). Lo mide el `@real` de frontend.
   */
  metaDeck: { slug: 'e2e-ids-deck-liga', name: 'E2E Deck de liga', rank: 10, quantity: 3 },
} as const;

/**
 * v1.50.3-e — los estimados PSA de `staleest`, con su ANTIGÜEDAD y su ORIGEN. Se declaran aquí (y no
 * enterrados en el seed) porque son el ORÁCULO de los tests: `capturedDate` a `daysAgo` días de hoy y
 * `isManual` explícito por fila.
 *
 * - **PSA 10 automática y la MÁS ANTIGUA de las dos**: por eso el diagnóstico reporta `isManual:
 *   false` para esta carta (§4.38n.2-bis: `isManual` describe **la fila que se está reportando**, la
 *   que `pickBestRef` eligió entre las candidatas consideradas). Es el sabor cuyo remedio es **mirar
 *   el ingest**, no la carta.
 * - **PSA 9 manual**, también rancia: las dos ventanas de frescura (automática `freshnessDays`,
 *   manual `manualFreshnessDays`) tienen seed 30, y 120 / 90 días las rebasan **con margen** para que
 *   ningún cambio razonable de dial vuelva fresca una fila que el fixture promete rancia.
 */
/**
 * v1.113.3 (hallazgo 5) — los estimados de `E2E_CARDS.gemhunt`: MANUALES y de HOY (el seed los re-declara en cada corrida,
 * así que nunca envejecen). PSA 10 = MX$1,800 cae en el primer escalón de costo (MX$700); PSA 9 = MX$1,500 deja upside de
 * sobra contra (raw + MX$700) × 1.3 con la curva de seed. Los mide `test/integration/graded-estimate-seed-gem.e2e-spec.ts`.
 */
export const E2E_GEM_ESTIMATES = [
  { gradeValue: '10', gradeKey: 'graded:PSA:10', priceMxnCents: 180000 },
  { gradeValue: '9', gradeKey: 'graded:PSA:9', priceMxnCents: 150000 },
] as const;

export const E2E_STALE_ESTIMATES = [
  { gradeValue: '10', gradeKey: 'graded:PSA:10', priceMxnCents: 250000, daysAgo: 120, isManual: false },
  { gradeValue: '9', gradeKey: 'graded:PSA:9', priceMxnCents: 150000, daysAgo: 90, isManual: true },
] as const;

/**
 * Cartas del `E2E_ORDER_SET`, declaradas a propósito en orden NO natural para que el seed no pueda
 * "acertar" por accidente. El orden ESPERADO de `GET /buylist/cards?setId=<e2e-order>` es:
 * `2` → `10` → `SV107` → `TG01`. Antes de v1.22 salía `10, 2, SV107, TG01` (Card.number es String,
 * orden lexicográfico — defecto ORD-1).
 * - `orderTwo` lleva reverse holo para que el binder de este set también pruebe las dos casillas.
 * - Hay DOS prefijos de promo (`SV` y `TG`): `SV107` y `TG01` colisionarían si el orden dependiera
 *   solo de `numberSort` con un único prefijo — los dos prefijos ejercitan la agrupación por
 *   `numberPrefix` (la razón de ser de la columna, §4.22b: `TG12` y `GG12` empatan en 1000012).
 *   `SV` < `TG` alfabéticamente, por eso `SV107` sale ANTES que `TG01` pese a su parte numérica mayor.
 */
export const E2E_ORDER_CARDS = {
  orderTen: { externalId: 'e2e-order-10', name: 'E2E Order Ten', number: '10', rarity: 'Common', availableFinishes: ['normal'] },
  orderTwo: { externalId: 'e2e-order-2', name: 'E2E Order Two', number: '2', rarity: 'Common', availableFinishes: ['normal', 'reverse_holo'] },
  orderShiny: { externalId: 'e2e-order-sv107', name: 'E2E Order Shiny Vault', number: 'SV107', rarity: 'Rare Shiny', availableFinishes: ['normal'] },
  orderPromo: { externalId: 'e2e-order-tg01', name: 'E2E Order Trainer Gallery', number: 'TG01', rarity: 'Trainer Gallery Rare Holo', availableFinishes: ['normal'] },
} as const;

/**
 * Orden natural ESPERADO de `E2E_ORDER_SET` — oráculo del test de integración
 * `test/integration/buylist-cards-order.e2e-spec.ts` (§4.22 «Tests obligatorios»): numéricos puros
 * por entero, promos AL FINAL agrupados por prefijo alfabético (`SV` antes que `TG`).
 */
export const E2E_ORDER_EXPECTED_NUMBERS = ['2', '10', 'SV107', 'TG01'] as const;

/**
 * Orden natural ESPERADO de `E2E_SET` (`GET /buylist/cards?setId=<e2e-base>`) — oráculo del test
 * de integración `buylist-cards-order.e2e-spec.ts` (orden + paginación sin huecos ni duplicados).
 */
// v2.1.7: entra `98` (E2E Floor Premium, la carta del guardarraíl). El oráculo se mantiene EXPLÍCITO
// —y no derivado de `E2E_CARDS`— a propósito: si se derivara, un fixture mal ordenado se auto-
// justificaría y el test dejaría de comprobar el orden natural, que es justo lo que vigila.
// v1.50.3-d: entran `30` (E2E Slab And Raw, la carta de INV-D) y `31` (la tercera raw publicada).
// v1.50.3-e: entran `32` (la CUARTA raw, libre) y `33` (la carta de los estimados rancios/automáticos).
// v1.86 (§83.seed): entran `40` y `41` (las cartas del deck de energías de E2E).
// v1.89⟨bmk⟩: entra `100` (E2E Bin Premium, el guardarraíl de COMPRA) — al final, numérico tras `99`.
// v1.116.3⟨ids⟩: entra `35` (E2E League Bird, la carta de las versiones de liga, `E2E_IDS`).
export const E2E_SET_EXPECTED_NUMBERS = ['4', '16', '17', '20', '25', '30', '31', '32', '33', '34', '35', '40', '41', '98', '99', '100'] as const;

/**
 * Piezas físicas (InventoryItem) deterministas por folio. Los `E2E-LST-*` son de la
 * PLATAFORMA y vendibles; `E2E-CUS-*` están en la bóveda del `customer` para probar
 * portafolio/retiro sin depender del webhook; el `E2E-STK-*` es de la PLATAFORMA y **NO**
 * vendible todavía — vive en la cola de «listas para publicar» (§4.39m.1).
 */
export const E2E_FOLIOS = {
  listedCharizard: 'E2E-LST-0001', // platform listed, sin listPrice → salePrice = ref×(1+markup)
  listedCommonOverride: 'E2E-LST-0002', // platform listed, listPrice override 60000
  listedGraded: 'E2E-LST-0003', // platform listed graded PSA10
  listedPending: 'E2E-LST-0004', // nopref → precio pendiente, sellable=false
  custSettled: 'E2E-CUS-0001', // customer, settled, in_custody (charizard) → retirable
  custPending: 'E2E-CUS-0002', // customer, pending, in_custody (common) → NO retirable
  // v1.50.3-d (§4.38i.9): las DOS piezas de `slabbed` — el grupo raw y el SLAB PSA 10 — sobre la MISMA
  // carta. Ese cruce es lo que hace disparar INV-D (la fila del estimado y la referencia de mercado
  // del slab son la misma clave).
  listedSlabRaw: 'E2E-LST-0005', // platform listed raw de la carta que ADEMÁS tiene slab publicado
  listedSlab: 'E2E-LST-0006', // platform listed graded PSA10 de esa MISMA carta → dispara INV-D
  listedThirdRaw: 'E2E-LST-0007', // platform listed raw: la TERCERA carta raw publicada
  // v1.50.3-e (§4.38i.9): la CUARTA raw publicada y LIBRE (sin estimados ni estado heredado), y la
  // carta de los estimados RANCIOS/AUTOMÁTICOS que la API del contrato no puede fabricar.
  listedFourthRaw: 'E2E-LST-0008',
  listedStaleEst: 'E2E-LST-0009',
  // v1.86 (§83.seed): DOS piezas `listed` de plataforma por cada carta del deck de energías de E2E.
  listedDeckEmber1: 'E2E-LST-0010',
  listedDeckEmber2: 'E2E-LST-0011',
  listedDeckSpark1: 'E2E-LST-0012',
  listedDeckSpark2: 'E2E-LST-0013',
  // v1.113.3 (hallazgo 5): la raw publicada de `E2E_CARDS.gemhunt`, la carta que pasa el gate de la vitrina.
  listedGemHunt: 'E2E-LST-0014',
  /**
   * ⚠️ v2.1.10 — **LA PIEZA QUE HABITA LA COLA DE «LISTAS PARA PUBLICAR»** (§4.39m.1, criterio 125).
   *
   * **Por qué existe.** El predicado de esa cola es `ownerType='platform' ∧ status='in_stock' ∧
   * (sin ubicación ∨ precio no resoluble)`, y **el seed no dejaba NI UNA sola pieza `in_stock`**:
   * las nueve `E2E-LST-*` nacen `listed`. La cola salía **vacía por falta de dato**, no porque el
   * back-office estuviera al día — y la pantalla que existe para que *«una carta comprada y pagada
   * no se quede quieta sin que nada lo señale»* se verificaba **sin nada que señalar**. El hueco es
   * **preexistente** (el seed nunca sembró `in_stock`, ni una vez en toda su historia) y solo se vio
   * cuando la suite E2E completa corrió por primera vez contra el stack real.
   *
   * **Por qué le falta el PRECIO (⭐ Errata SU-1, API_CONTRACT §M1-SU, 2026-10-07).** Hasta SU-1 era una
   * raw SIN caja CON precio (`missing: ['location']`). Desde SU-1 la ubicación **no es requisito para
   * publicar** (HECHOS «La ubicación (cajón) NO es requisito para publicar, por ahora»): esa pieza ya
   * no le falta nada y saldría de la cola. Ahora es la carta `nopref` (sin `PriceReference`), **sin
   * caja y sin precio** ⇒ `missing: ['price']`, `resolvedSalePriceCents: null`, `priceBasis: 'pending'`.
   * Así la fila ejercita el otro lado del invariante de dinero de la cola —**el «no resoluble» viaja
   * como `null`, jamás como `MX$0.00`**, §7.3—. El nombre del folio se conserva (lo citan el contrato
   * y otras suites): «NoLocation» sigue siendo verdad, solo dejó de ser la razón de estar en la cola.
   *
   * ⚠️ **NO le pongas precio ni la publiques «para dejarla bonita»**: en cuanto no le falte nada,
   * la auto-publicación la saca sola (sin botón, D10) y la cola vuelve a quedar vacía.
   */
  pendingPublishNoLocation: 'E2E-STK-0001',
} as const;

export const E2E_LOCATIONS = {
  platform: { zone: 'platform_stock' as const, box: 'E2E', row: 'F01', slot: 'S01', label: 'E2E-F01-S01' },
  custody: { zone: 'customer_custody' as const, box: 'E2E', row: 'F01', slot: 'S01', label: 'E2E-F01-S01' },
} as const;

export const E2E_LIST_OVERRIDE_CENTS = 60000; // listPriceCents del common override

/**
 * ⭐ v1.87.4⟨wishlist⟩ (WSH-F5, petición de frontend) — UNA pieza SELLADA a la venta en el seed: plataforma, `listed`, con
 * precio propio y MAPEADA a un `tcgplayerProductId`. Sin ella `GET /catalog/sealed` daba `total: 0` contra el stack y el
 * «avísame» con el cuerpo de la pantalla `{ email, inventoryItemId }` no se podía medir de punta a punta (la ficha
 * `/es/sellado/{id}` necesita un grupo publicado). Folio PROPIO (`E2E-SLD-*`, fuera de `E2E_FOLIOS`: ningún bucle de
 * piezas del seed la recorre). Los ids son aleatorios: frontend la encuentra por NOMBRE — en pantalla, la teja de
 * `/es/sellado` muestra `productName`; por API, `GET /catalog/sealed?q=E2E Third Bird` (el `q` del grid busca por el nombre
 * de la CARTA ancla, `E2E_CARDS.thirdraw`, no por el del producto) y se filtra la teja por `productName`. El seed la RESETEA en cada corrida (estado, dueño,
 * precio y mapeo), así que un flujo que la venda o la desmapee no envenena la siguiente.
 * ⛔ `tcgplayerProductId` fuera de los rangos aleatorios de las suites (700M–890M, 990M+).
 */
export const E2E_SEALED_LISTED = {
  folio: 'E2E-SLD-0001',
  productName: 'E2E Surging Sparks Booster Box',
  sealedSubtype: 'box' as const,
  sealedCondition: 'mint' as const,
  tcgplayerProductId: 610000001,
  tcgplayerGroupId: 61001,
  listPriceCents: 450000,
} as const;

/**
 * Diales M10 que el seed FIJA (update) para que la matemática del checkout sea
 * determinista en la suite, aunque staging tenga overrides previos.
 */
export const E2E_SETTINGS = {
  iva_pct: 16,
  sales_markup_pct: 15,
  stripe_fee_pct: 0.036,
  stripe_fee_fixed_cents: 300,
  shipping_fee_cents: 17500,
  buylist_cap_per_request_cents: 300000,
  buylist_cap_per_month_cents: 1000000,
  ine_threshold_cents: 300000,
  // §FOTO-STOCK §7: la compra pública topa las copias por carta (default 10). Las suites e2e reutilizan las mismas cartas del seed en
  // decenas de solicitudes; el tope se prueba en `buylist-card-cap.e2e-spec.ts`, que fija el suyo. Aquí se aparta (máximo del rango).
  photo_max_copies_per_card: 1000,
  // §FOTO-STOCK §8: máximo de solicitudes abiertas por persona (default 3). Las suites e2e acumulan muchas solicitudes por cliente
  // y por CLABE; el límite se prueba en `buylist-open-limit.e2e-spec.ts`, que fija el suyo. Aquí se aparta (máximo del rango).
  buylist_max_open_requests: 20,
} as const;

/**
 * ⭐⭐ **P-78 (§M6-K) — LOS TRES ACTORES DE IDENTIDAD, y cada uno existe por un motivo medido.**
 * (backend, 2026-09-11; hueco levantado por frontend: `FRONTEND_NOTES §71.7`.)
 *
 * **El hueco, dicho con la medición:** `seed-e2e.ts` **borra** todos los `KycProfile` de los actores
 * E2E (paso 3) y **no siembra ninguno** ⇒ en el stack real **no hay un solo usuario con INE en el
 * expediente**, ni objeto en el bucket que pintar. Por eso cinco casos de `kyc-identity.spec.ts`
 * seguían contra simulación **pese a que el servidor de §M6-K existe desde `c80bc26`**.
 *
 * **Viven APARTE de `E2E_USERS`, igual que `E2E_ACCOUNT_FIXTURES`, y por la misma razón:** el bucle
 * del seed y el **reset transaccional por-usuario** recorren `E2E_USERS`, así que un actor metido
 * ahí se llevaría por delante (o le llegaría) estado de otras suites. Aquí el estado lo restaura
 * **su propia siembra**, en cada corrida.
 *
 * | Actor | Por qué existe |
 * |---|---|
 * | **`review`** | Un `KycProfile` con **las DOS** llaves **y sus DOS objetos en el bucket**. Sin el objeto se mediría **un marco vacío**, que es peor que no medir: el `<img>` existiría y `naturalWidth` sería 0 |
 * | **`reject`** | **Desechable.** Rechazar **escribe una decisión sobre una persona**; hacerlo sobre el `customer` compartido dejaría al resto de las suites con un KYC rechazado que no pidieron — la misma contaminación entre suites que ya costó una tanda |
 * | **`none`** | Estado de identidad **FIJO**. El KYC del `customer` del seed depende del **orden** en que corran las suites (el flujo de venta sube INE y lo deja en `pending`), así que afirmar «sin INE» sobre él mediría el **orden de ejecución**, no el producto |
 *
 * **`nameSource: 'derived'`** en `review` y `reject` **es parte del fixture, no un descuido**: es el
 * caso que hace legible el cotejo (§M6-K.3) — un nombre **fabricado del correo** (P-73) contra el
 * que el revisor tiene que comparar la INE. `none` lleva nombre tecleado (`user`) para que el
 * contraste exista.
 *
 * ⛔ **Ninguno lleva CLABE.** No es olvido: `clabeEnc` se cifra con la clave PII **del proceso que
 * lo escribió**, y en el stack nativo esa clave es **efímera por arranque** ⇒ una fila sembrada por
 * el proceso del seed daría `500` al leerla desde el servidor. Es exactamente el motivo por el que
 * el paso 3 del seed borra los `KycProfile`, y por eso estos se siembran **con las columnas que NO
 * son PII cifrada**: las llaves del INE son cadenas en claro.
 *
 * ⚠️ **v1.70 (`C15`): las keys tienen la FORMA CANÓNICA** (`kyc_ine/<AAAA-MM-DD>/<uuid>.<ext>`) y el
 * seed les siembra su **`KycUploadGrant`**. No es cosmético: desde `C15` una key sin permiso —o con
 * otra forma— **no se puede volver a registrar**, así que un fixture con keys inventadas sería un
 * fixture que el producto rechaza. *El dato de prueba tiene que ser un dato que el sistema aceptaría.*
 *
 * Credenciales de FIXTURE de una BD sintética/efímera: **no son secretos**, misma doctrina que
 * `E2E_USERS`/`E2E_ACCOUNT_FIXTURES`.
 */
export const E2E_KYC_FIXTURES = {
  review: {
    email: 'kyc.review@e2e.local',
    password: 'KycReview123!',
    /** = `email.split('@')[0]`: nombre FABRICADO ⇒ `nameSource='derived'` (el caso del cotejo). */
    name: 'kyc.review',
    phone: '5511110008',
    frontKey: 'kyc_ine/2026-09-12/e2e0a001-0000-4000-8000-000000000001.png',
    backKey: 'kyc_ine/2026-09-12/e2e0a001-0000-4000-8000-000000000002.png',
    kycStatus: 'pending' as const,
  },
  reject: {
    email: 'kyc.reject@e2e.local',
    password: 'KycReject123!',
    name: 'kyc.reject',
    phone: '5511110009',
    frontKey: 'kyc_ine/2026-09-12/e2e0a002-0000-4000-8000-000000000001.png',
    backKey: 'kyc_ine/2026-09-12/e2e0a002-0000-4000-8000-000000000002.png',
    kycStatus: 'pending' as const,
  },
  none: {
    email: 'kyc.none@e2e.local',
    password: 'KycNone123!',
    name: 'E2E Sin Identidad',
    phone: '5511110010',
    frontKey: null,
    backKey: null,
    kycStatus: 'none' as const,
  },
} as const;

/**
 * Las DOS imágenes del fixture de INE. **PNG de verdad** (16×10, color sólido) y **distintas entre
 * sí**: un test que confunda frente con reverso tiene que poder fallar. Se siembran en el bucket con
 * **llave determinista**, así que una segunda corrida **sobrescribe el mismo objeto** en vez de
 * dejar un huérfano — la misma disciplina que §M6-K.4.1 impone al producto.
 *
 * ⛔ No son fotos de una identificación real ni se parecen a una: son 160 píxeles de color plano.
 */
export const E2E_KYC_INE_IMAGES = {
  front: 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR42mOQz99EEmIY1TA0NQAAGTvIAcHNKH4AAAAASUVORK5CYII=',
  back: 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR42mPY5C9PEmIY1TA0NQAAq960AatE4Y4AAAAASUVORK5CYII=',
  contentType: 'image/png',
} as const;

/**
 * ⭐ P-REL-3 (release s5) — **LA CUBETA SPEI SEMBRADA**: dos `ManualRefund` `pending` para el E2E realOnly de
 * `GET /admin/manual-refunds` (pagar / cancelar). Sin esto, en local no existe forma de obtener una: la única vía del
 * producto es el reembolso de un caso con Stripe (`case_excess`) o una fila de Stripe fallida (`stripe_failed`).
 *
 * **La cadena sembrada es la que el producto habría dejado** tras `POST /admin/replacement-cases/:id/refund` con todo
 * el importe a SPEI: orden de bóveda `settled` del cliente (⇒ ⛔ nunca `422 origin_not_settled`) → su colocación
 * `placed` → una línea `missing` por carta → `ReplacementCase` `vault_purchase` **`refunded`** con la captura completa →
 * la pieza original pasada a **plataforma** (`lost`, como la deja `originalToPlatform`) → `ManualRefund` `case_excess`
 * `pending`, ya anunciada (`announcedNotifiedAt` sellado ⇒ el seed no dispara `AV-14`).
 *
 * **Cliente PROPIO y desechable** (no el `customer` compartido): pagar escribe `paidClabeHmac` y la CLABE es de una
 * persona; el reset por-usuario de `E2E_USERS` además borra `ShipmentRequest`/`Order` en cascada y chocaría con el
 * `Restrict` de `ReplacementCase`. Vive aparte, como `E2E_KYC_FIXTURES`, y su propia siembra lo restaura.
 *
 * **Importes** — la identidad es la del CHECK `ManualRefund_amount_identity_chk`:
 * `amountCents = merchandiseCents + processingFeeCents + compensationCents`, con el **IVA DENTRO de la mercancía**
 * (`merchandiseIvaCents` es informativo: `IVA_INCLUSIVE`, `iva = m − floor(m / 1.16)`). Todos > 0.
 *
 * ⛔ **La CLABE NO se siembra**: `clabeEnc` se cifra con la clave PII del PROCESO (efímera por arranque en el stack
 * nativo), así que la pone el spec con `PUT /users/me/kyc {clabe}` como este cliente. Cada siembra BORRA su
 * `KycProfile` (vuelve a «sin CLABE»). Tras ponerla, `clabeUpdatedAt > createdAt` ⇒ `clabeChangedRecently: true` y
 * `paid` exige `confirmRecentClabeChange: true` (si no, `422 MANUAL_REFUND_CONFIRMATION_REQUIRED
 * {required:['recent_clabe_change']}`).
 *
 * Credenciales de FIXTURE de una BD sintética/efímera: no son secretos (misma doctrina que `E2E_USERS`).
 */
export const E2E_SPEI_FIXTURE = {
  customer: {
    email: 'spei.refund@e2e.local',
    password: 'SpeiRefund123!',
    /** Nombre tecleado (`nameSource='user'`): es el `beneficiaryName` de la cubeta mientras no haya `legalName`. */
    name: 'Ana Transferencia E2E',
    phone: '5511110011',
  },
  order: {
    orderNumber: 'TCG-E2E-SPEI-0001',
    subtotalCents: 80000,
    processingFeeCents: 4617,
    ivaCents: 11035, // 80000 − floor(80000 / 1.16)
    totalCents: 84617,
    createdAt: '2026-01-10T15:00:00Z',
    settledAt: '2026-01-10T15:05:00Z',
    resolvedAt: '2026-01-12T18:00:00Z',
  },
  rows: {
    /** La que el spec PAGA. */
    pay: {
      idempotencyKey: 'e2e:mr-pay',
      folio: 'E2E-SPEI-0001',
      unitPriceCents: 50000,
      merchandiseCents: 50000,
      merchandiseIvaCents: 6897, // 50000 − floor(50000 / 1.16)
      processingFeeCents: 1500,
      compensationCents: 2000,
      amountCents: 53500,
      refundReason: 'E2E SPEI — carta no encontrada al colocar (pagar)',
    },
    /** La que el spec CANCELA (y puede re-emitir: la siembra borra la re-emisión). */
    cancel: {
      idempotencyKey: 'e2e:mr-cancel',
      folio: 'E2E-SPEI-0002',
      unitPriceCents: 30000,
      merchandiseCents: 30000,
      merchandiseIvaCents: 4138, // 30000 − floor(30000 / 1.16)
      processingFeeCents: 900,
      compensationCents: 600,
      amountCents: 31500,
      refundReason: 'E2E SPEI — carta dañada al colocar (cancelar)',
    },
  },
} as const;
