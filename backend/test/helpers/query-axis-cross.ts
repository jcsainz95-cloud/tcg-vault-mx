/**
 * query-axis-cross.ts — ⭐⭐ **EL CRUCE de `C-EQ-1`, y sus cuatro listas de clase, en UN solo sitio.**
 *
 * ### Por qué existe: `R1` del techlead, y es la misma lección dos veces
 * `enum-query-census-canary.spec.ts` demuestra que el descubrimiento **muerde** y que **no es
 * ciego**. Hasta hoy lo demostraba sobre una **copia local** del cruce: una `huerfanos()` propia, con
 * tres listas y `noEnum` cruzada **por nombre** — el cruce que `QA-M4` refutó. O sea: *el canario
 * certificaba una operación distinta de la que se embarca*. techlead lo razonó deductivamente y es
 * irrebatible: **el canario no importaba ni una lista del spec, luego revertir la partición no podía
 * poner roja ninguna aserción suya.**
 *
 * ⚠️ **Y el propio canario tenía escrita la regla que incumplía** (`:222-227`): *«si alguien copiara
 * el escáner en el spec, el canario dejaría de cubrirlo sin que nada sonara»*. La costura del
 * **escáner** estaba blindada; la del **cruce** —justo la que este pase cambió— no. *Se encarece con
 * cada regla nueva: hoy la divergencia es una lista, mañana son tres.*
 *
 * ### Qué vive aquí y qué NO
 * Aquí vive **la operación** (`huerfanos`) y las **cuatro listas estáticas** de clase. ⛔ **`REGISTRO`
 * NO**: es la transcripción de §0-Q punto 4, depende de los enums de Prisma y de fixtures HTTP, y es
 * de la suite de integración. Entra al cruce **como parámetro**, que es lo que permite que el canario
 * lo alimente con un registro sintético.
 *
 * ### La propiedad que este fichero hace cierta
 * *Un `@Query` que no esté en NINGUNA de las cinco (cuatro listas + el registro) ⇒ ROJO.* Y ahora la
 * demuestran **sobre el mismo código** el candado (`enum-query-axes.e2e-spec.ts`, por HTTP, contra la
 * app real) y su canario (`enum-query-census-canary.spec.ts`, unitario, sobre fuentes sintéticas).
 */
import type { QueryAxisSite } from './query-axis-census';

/**
 * ⭐⭐ **`NO_ENUM` se parte en DOS, y la partición es el arreglo de `QA-M4`.**
 *
 * ### El defecto, medido
 * Esta lista se cruzaba **entera por nombre**. QA plantó un endpoint NUEVO con `@Query('rarity')`
 * y `@Query('action')` —dos nombres de aquí— y el descubrimiento salió **3/3 VERDE** (censo
 * 176 → 178: el escáner **sí lo veía**; era el cruce el que lo absolvía). Reproducido por mí antes
 * de tocar nada: **3/3 verde** (N=3). Es exactamente el hueco que el canario `m1` ya demuestra
 * cerrado del lado del **registro** —*«un endpoint NUEVO que reusa un nombre ya registrado en OTRA
 * ruta ⇒ huérfano igual»*— y que seguía **abierto de este lado**.
 *
 * ### Por qué NO se cierra pasándolo todo a `MÉTODO /ruta::param`
 * Porque de las dos mitades, **una sí es transversal de verdad y la otra no**, y tratarlas igual
 * rompe algo en las dos direcciones:
 *
 *  - **`TRANSVERSAL` (92 sitios, 14 NOMBRES — medido)** — `?page=`, `?pageSize=`, `?q=`, los
 *    identificadores y los montos. Su dominio es abierto **por la FORMA del valor**: un `?page=` es
 *    un número, un `?setId=` es un uuid y un `?q=` es texto libre **en cualquier ruta, presente o
 *    futura**. Fijarlos **por ruta** obligaría a tocar esta lista en cada endpoint paginado nuevo —
 *    decenas de entradas que solo dicen «esto sigue siendo un número» y que nadie leería. *Una lista
 *    que hay que actualizar para que no moleste es una lista que se actualiza **sin mirar**.*
 *
 *    ⭐⭐ **`R2a` (techlead + `QA-M5`) — la puerta más barata de las cinco, y era la única sin techo.**
 *    QA lo demostró **con mutación, no leyendo**: el experimento de `QA-M4` cambiando solo los
 *    nombres —endpoint nuevo con `@Query('q')` y `@Query('date')`— salió **3/3 VERDE (N=3)**. Se
 *    cierra con **dos** medidas, y hacen falta las dos porque cada una tapa un agujero distinto:
 *
 *     1. **Techo: `toEqual` sobre los nombres** (en el trinquete de `C-EQ-1`). Impide que la lista
 *        **crezca**: `NO_ENUM_TRANSVERSAL.push('kind')` es **una palabra** que exime ese nombre en
 *        **todas** las rutas, presentes y futuras — más barato y más global que añadirlo a
 *        `POR_RUTA`, que al menos obliga a nombrar la ruta. Va con `toEqual` y no con `length <= N`
 *        porque **sustituir** un nombre por otro es igual de peligroso que añadirlo.
 *     2. ⭐ **Afinar el CRITERIO: `?from=`, `?to=` y `?date=` se van a `POR_RUTA`** (21 sitios).
 *        **El techo por sí solo NO pone roja la mutación de QA** —`q` y `date` ya estaban dentro, así
 *        que un endpoint nuevo que los reusara seguía absuelto—, y decir que `R2a` cierra `QA-M5` sin
 *        esto sería afirmar más de lo que el candado sostiene. El criterio correcto es más estrecho
 *        de lo que estaba escrito: se exime por nombre **solo si ningún dominio cerrado plausible
 *        podría llamarse así**. Una «fecha» no lo cumple: `?date=today|yesterday|week` —el caso que
 *        QA puso encima— es un **dominio cerrado con nombre de fecha**, y es plausible porque los
 *        atajos de periodo son lo primero que le piden a un informe.
 *
 *    ⛔ **Lo que se descartó, con el argumento de techlead y no por pereza:** un tope sobre el
 *    **número de sitios** transversales. Pondría roja `QA-M5` entera, sí — pero habría que **subirlo**
 *    en cada endpoint paginado nuevo, y *un tope que hay que subir para que no moleste se sube sin
 *    mirar*. Es la misma frase con la que se justifica cruzar por nombre; no se puede invocar para
 *    una mitad e ignorar en la otra.
 *  - **`POR_RUTA` (38 sitios, fijados con `toEqual` + tope)** — `?rarity=`, `?action=`,
 *    `?entityType=`, las doce banderas booleanas, los veintiún `?from=`/`?to=`/`?date=` de `R2a` y
 *    —desde D56— los **dos** del `/preview` del dial de IVA (`ivaTransferPct`, `samplePriceCents`:
 *    entero acotado e importe, ⛔ no dominios de tokens).
 *    Aquí la exención **no** se sigue del nombre: se sigue de una **medición de ESA ruta**
 *    («`Card.rarity` es `String`, no enum», «esto es un booleano», «esto es una fecha y no atajos»).
 *    Esa medición ⛔ **no se hereda** a una ruta nueva: mañana `?rarity=` puede ser un enum en otro
 *    endpoint, y `?action=` de `/admin/audit-log` es texto libre **porque su columna lo es**, no
 *    porque se llame `action`. Con la lista fijada por llave, el endpoint de `QA-M4` sale
 *    **huérfano** y el descubrimiento se pone ROJO, que es lo que tenía que pasar desde el principio.
 *
 *    Coste, dicho entero: un endpoint NUEVO con rango de fechas cuesta **dos líneas aquí**. Se acepta
 *    porque es raro y porque es exactamente el momento de preguntarse *«¿esto es una fecha o son
 *    atajos?»*. Un endpoint paginado nuevo **no cuesta nada**: `page`/`pageSize`/`q` siguen exentos
 *    por nombre.
 */
export const NO_ENUM_TRANSVERSAL: readonly string[] = [
  // Paginación y búsqueda libre (§0, línea de «filtros de lista admin»).
  'page',
  'pageSize',
  'q',
  // Identificadores.
  'setId',
  'cardId',
  'userId',
  'actorUserId',
  'locationId',
  'groupId',
  // Montos y fechas.
  'minCents',
  'maxCents',
  'minPriceCents',
  'maxPriceCents',
  'quotedTotalCents',
];

/**
 * ⭐ **La exención que es una medición DE ESA RUTA, y por eso va por `MÉTODO /ruta::param`.**
 *
 * Texto libre sobre columnas `String` del schema (medido 2026-09-13: `Card.rarity`,
 * `AuditLog.action`, `AuditLog.entityType` son `String`, no enums) y banderas booleanas
 * (`'true'`/`'1'`). ⛔ **Fijada con `toEqual` y con tope**: un `@Query('rarity')` en una ruta nueva
 * no hereda esta exención — hay que medir la ruta nueva y escribirla aquí a mano.
 */
export const NO_ENUM_POR_RUTA: readonly string[] = [
  // §REPORTES-TABLERO: `from`/`to` (fecha `YYYY-MM-DD`, formato estricto) de los cinco tableros y del export; no son un conjunto de tokens.
  'GET /admin/reports/finance/dashboard::from',
  'GET /admin/reports/finance/dashboard::to',
  'GET /admin/reports/purchases/dashboard::from',
  'GET /admin/reports/purchases/dashboard::to',
  'GET /admin/reports/inventory/dashboard::from',
  'GET /admin/reports/inventory/dashboard::to',
  'GET /admin/reports/operations/dashboard::from',
  'GET /admin/reports/operations/dashboard::to',
  'GET /admin/reports/marketing/dashboard::from',
  'GET /admin/reports/marketing/dashboard::to',
  'GET /admin/reports/export.xlsx::from',
  'GET /admin/reports/export.xlsx::to',
  // §CREDITO-TIENDA §7: bandera estricta `true|false` (otro valor ⇒ 400 {field}); no es un conjunto de tokens.
  'DELETE /admin/users/:id::forfeitStoreCredit',
  'GET /admin/audit-log::action',
  'GET /admin/audit-log::entityType',
  'GET /admin/buylist::awaitingGuide',
  // 💰 rev BSD-1.3 punto 4 (B-3): bandera `true` de las guías de entrada atascadas (clase L del contrato, como `offerReissueAlert`).
  'GET /admin/buylist::inboundLabelAlert',
  'GET /admin/buylist::live',
  'GET /admin/buylist::offerReissueAlert',
  // §BUYLIST-FLUJO F2 (B-2): monto en centavos tecleado (formato estricto `^\d{1,9}$` en el controlador), no un enum; como `refund-preview::amountCents`.
  'GET /admin/buylist/items/:itemId/revise-price/preview::revisedPriceCents',
  'GET /admin/buylist/pending-shipment-confirmation::onlyAlerts',
  'GET /admin/inventory/sealed-products::principalOnly',
  // §BALL (ratificado por el arquitecto, API_CONTRACT_BALL §9 / CB-1): `pattern` es un CÓDIGO ABIERTO derivado del nombre del producto (`poke_ball`, `other`…; los nuevos entran solos),
  // no un enum cerrado; se valida por FORMA (`^[a-z][a-z0-9_]{0,39}$|none`, 400 con `details.field`). `setCode` (= `ptcgoCode ?? externalId` del set; CB-2)/`cursor`/`limit`: filtro de set y paginación de la lista de revisión.
  'GET /admin/inventory/items::pattern',
  'GET /admin/inventory/pattern-review::pattern',
  'GET /admin/inventory/pattern-review::setCode',
  'GET /admin/inventory/pattern-review::cursor',
  'GET /admin/inventory/pattern-review::limit',
  'GET /admin/orders::guest',
  'GET /admin/orders::needsManual',
  // 💰 §PROV F1 (ids de filtro del portal de proveedores; ⚠️ PENDIENTE de ratificar por el arquitecto): igualdad exacta con un uuid,
  // no un conjunto de tokens. Los `supplierId` del token JAMÁS se leen de aquí: son filtros del PANEL del dueño (staff).
  // §FICHA-CLIENTE (contrato §1b, `GET /admin/users/:id/notes`; ⚠️ PENDIENTE de ratificar por el arquitecto): paginación — `cursor` = id (uuid) opaco de la
  // última nota (otro formato ⇒ 400) y `limit` = entero 1..50 (otro ⇒ 400). Ni uno ni otro es un conjunto de tokens.
  // §AUTO-ENLACE §10 (orquestador, encargo 2026-11-27; backend mide): paginación/ventana numérica, no tokens de un enum. `days` entero 1..60 (422 fuera de rango,
  // `AutoLinkAdminService.runs`), `cursor` opaco que emite el servidor (id de pieza) y `limit` entero acotado (`FinishReviewService.list`, tope 50).
  // §PISO-COSTO F3 (API_CONTRACT_PISO_COSTO §4 «Clase de @Query»; `transcrita`): `priceCents` = entero `^\\d{1,9}$` (centavos tecleados; otro ⇒ 422 `COST_FLOOR_PRICE_INVALID`) y
  // `pieceId` = uuid (otro ⇒ 422 `VALIDATION_ERROR`). Igualdad con un valor, no un conjunto de tokens.
  'GET /admin/cost-floor/skus/:skuKey/simulate::priceCents',
  'GET /admin/cost-floor/skus/:skuKey/simulate::pieceId',
  // §CARDSHOW-EVENTOS entrega 1 (⚠️ PENDIENTE de ratificar por el arquitecto): `eventId` = id de evento (igualdad exacta; desconocido ⇒ 400 {field}),
  // `inAll` = bandera `true|false` (otro ⇒ 400) y `purposeNote` = texto libre de la finalidad `other` (≤ 300). Ninguno es un conjunto de tokens.
  'GET /admin/card-show/contacts::eventId',
  'GET /admin/card-show/contacts::inAll',
  'GET /admin/card-show/contacts/export.csv::eventId',
  'GET /admin/card-show/contacts/export.csv::inAll',
  'GET /admin/card-show/contacts/export.csv::purposeNote',
  // §CARDSHOW-BOLETOS §11 (E3): `dayId` = id de un día de ese evento (otro ⇒ 400 {field}); `purposeNote` = texto libre. Ninguno es un conjunto de tokens.
  'GET /admin/card-show/events/:id/attendees::dayId',
  'GET /admin/card-show/events/:id/attendees/export.csv::dayId',
  'GET /admin/card-show/events/:id/attendees/export.csv::purposeNote',
  'GET /admin/catalog/auto-link-runs::days',
  'GET /admin/catalog/finish-review::cursor',
  'GET /admin/catalog/finish-review::limit',
  'GET /admin/users/:id/notes::cursor',
  'GET /admin/users/:id/notes::limit',
  'GET /admin/supply-offers::requestId',
  'GET /admin/supply-offers::supplierId',
  'GET /admin/supply-purchases::supplierId',
  'GET /buylist/cards::rarity',
  'GET /catalog/cards::gradingHighlight',
  'GET /catalog/cards::rarity',
  'POST /admin/catalog/backfill::force',
  'POST /admin/catalog/refresh-variants-all::force',
  'POST /admin/catalog/sync-all::force',

  // ⭐⭐ **`?from=` · `?to=` · `?date=` — MOVIDOS aquí desde `TRANSVERSAL` (21 sitios, medido).**
  //
  // Es una desviación deliberada de la dirección recibida, y su motivo es el criterio de la propia
  // partición: un nombre solo puede eximirse **por nombre** si su dominio es abierto **por la FORMA
  // del valor**, en cualquier ruta presente o futura. `?page=` es un número y `?q=` es texto libre —
  // eso se cumple. ⛔ **Una «fecha» no**: el caso que QA puso encima (`?date=today|yesterday|week`)
  // es un **dominio cerrado con nombre de fecha**, y es plausible precisamente porque los atajos de
  // periodo son la primera cosa que le pide un operador a un informe.
  //
  // **Y es lo que hace que `QA-M5` pase a morder.** El techo de nombres que pidió techlead impide que
  // la lista **crezca** (una palabra que absuelve globalmente), pero NO pone roja la mutación de QA:
  // `?q=` y `?date=` ya estaban dentro, así que un endpoint nuevo que los reusara seguía absuelto.
  // Con `?date=` aquí, ese endpoint sale **huérfano** por su mitad de fecha. Su `?q=` sigue exento, y
  // eso es correcto: no hay un `?q=` de dominio cerrado.
  //
  // Coste, dicho entero: un endpoint NUEVO con rango de fechas cuesta **dos líneas aquí**. Se acepta
  // porque es raro y porque es exactamente el momento en que conviene preguntarse *«¿esto es una
  // fecha o son atajos?»*. ⛔ Lo que NO se hizo —y se descartó con el argumento de techlead, no por
  // pereza— es un tope sobre el **número de sitios transversales**: ése habría que **subirlo** en cada
  // endpoint paginado nuevo, y *un tope que hay que subir para que no moleste se sube sin mirar*.
  'GET /admin/audit-log::from',
  'GET /admin/audit-log::to',
  'GET /admin/buylist::from',
  'GET /admin/buylist::to',
  'GET /admin/dashboard::from',
  'GET /admin/dashboard::to',
  'GET /admin/finance/export.csv::from',
  'GET /admin/finance/export.csv::to',
  'GET /admin/finance/iva::from',
  'GET /admin/finance/iva::to',
  'GET /admin/finance/pnl::from',
  'GET /admin/finance/pnl::to',
  'GET /admin/orders::from',
  'GET /admin/orders::to',
  'GET /admin/reports/export.csv::from',
  'GET /admin/reports/export.csv::to',
  'GET /admin/reports/launch-metrics::from',
  'GET /admin/reports/launch-metrics::to',
  'GET /admin/reports/pricing-brackets::from',
  'GET /admin/reports/pricing-brackets::to',
  'GET /admin/shipments/picking-list::date',

  // ⭐⭐ **`GET /admin/settings/iva-transfer/preview` — los DOS ejes del preview del dial de IVA**
  // (`API_CONTRACT §M10-IVA.2`, `N-IVA9-1` **RESUELTO en v1.75**).
  //
  // **Medición que los sitúa aquí y ⛔ NO en `TRANSVERSAL`:**
  //  - `ivaTransferPct` es un **ENTERO ACOTADO `[0,100]`**, ⛔ no un dominio de tokens. Su validador
  //    vive en `settings.controller.ts` (`parseRequiredIntQuery`) y **rechaza con `400` + `details.
  //    {field}`** cualquier cosa fuera del rango — ⛔ no ignora, ⛔ no clampa.
  //  - `samplePriceCents` es un **IMPORTE** en `[1, 100_000_000]`, misma clase que `minCents`/
  //    `maxCents`, que §0-Q punto 7 ya excluye. Su cota superior ⛔ no es higiene: sin ella
  //    `grossUpTotal` **lanza** y la ruta es un `500` desde la barra de direcciones.
  //
  // ⛔ **`NO_ENUM_TRANSVERSAL` NO se toca**: la exención es **de esta ruta**, no del nombre. Mañana
  // un `?ivaTransferPct=` en otro endpoint tendría que declararse de nuevo, y debe.
  'GET /admin/settings/iva-transfer/preview::ivaTransferPct',
  'GET /admin/settings/iva-transfer/preview::samplePriceCents',

  // ⭐ §M4-SHIP (v1.80.x; QA BLOQ-2(a) sobre `c20451f`): fechas (`from`/`to`, «Borde de día»), un booleano (`overdue`)
  // y un entero (`amountCents` de la vista previa del reembolso de un caso) — sin enum detrás, como sus vecinos.
  'GET /admin/finance/shrinkage::from',
  'GET /admin/finance/shrinkage::to',
  'GET /admin/refunds::from',
  'GET /admin/refunds::to',
  'GET /admin/replacement-cases::overdue',
  'GET /admin/replacement-cases/:id/refund-preview::amountCents',
  // 💰 v1.80.12.12 (S-GAS-2, `API_CONTRACT.md:27916`): el folio del envío — un FORMATO (`^ENV-\d{6,}$`), igualdad exacta,
  // fuera de formato ⇒ `400 VALIDATION_ERROR {field:'folio'}` (sin `allowed`). Medido en `parseFolioFilter`
  // (`shipments.service.ts`) y por HTTP en `sdx-d2c-cierre.e2e-spec.ts`.
  'GET /admin/shipments::folio',
  // 💰 D2g (v1.80.12.13, §19.32.1: «`?subjectUserId=` (uuid) y `?from=&to=` ⛔ no son §0-Q»): la persona vigilada (uuid; fuera de
  // forma ⇒ `400 {field:'subjectUserId'}`) y los días MX sobre `firstOccurredAt` (`YYYY-MM-DD`; fuera ⇒ `400 {field}`), en la
  // lista y en el resumen (`spend-alerts-panel.service.ts`, `mx-day.ts`; medidos en `sdx-d2g-panel.e2e-spec.ts`).
  'GET /admin/spend-alerts::subjectUserId',
  'GET /admin/spend-alerts::from',
  'GET /admin/spend-alerts::to',
  'GET /admin/spend-alerts/summary::from',
  'GET /admin/spend-alerts/summary::to',
  // 💰 C2 (v1.80.12.14, §19.33.9): el tablero de salida de D2d — `?date=` es una FECHA `YYYY-MM-DD` (formato, ⛔ no tokens), como
  // el `?date=` de «Pedidos a preparar» (`picking-list::date`, arriba). `admin-shipments.controller.ts` → `departure.service.ts`.
  'GET /admin/shipments/departure::date',
  // 💰 D2f (§19.22.3): la búsqueda de Carta Porte en M10 — `?description=` es TEXTO LIBRE (3..60 tras trim; fuera ⇒ `400
  // {field:'description'}` sin `allowed`) que viaja tal cual a `GET /shipments/consignment_notes?description=` de Skydropx: ⛔ no
  // es un dominio de tokens. `admin-shipping.controller.ts` → `shipping-config.ts` (`parseConsignmentDescription`).
  'GET /admin/shipping/catalogs/consignment-notes::description',

  // 💰 v1.82 (§PNL.3, `API_CONTRACT` «Previsualización — GET …/withdrawal-delivered/preview?shipmentItemId=…&amountCents=A»):
  // un id de línea (`shipmentItemId`, abierto) y el MISMO entero que la vista previa del caso — sin enum detrás. ⚠️ El tope
  // sube 44 → 46: pendiente de que el arquitecto lo ratifique (BACKEND_NOTES §58.6).
  'GET /admin/manual-refunds/withdrawal-delivered/preview::shipmentItemId',
  'GET /admin/manual-refunds/withdrawal-delivered/preview::amountCents',

  // 💰 §AN (API_CONTRACT §15.2: «`C-EQ-1` gana … `from`/`to` en su lista de no-enums»): días de México `YYYY-MM-DD` de la
  // analítica de ventas; fuera de forma o día imposible ⇒ `400 VALIDATION_ERROR {field}` sin `allowed` (`sales-period.ts`
  // `readYmd`; medido en `test/sales-analytics.units.spec.ts` AN-B-14 y por HTTP en `sales-analytics.e2e-spec.ts`).
  // 💰 §REPORTES-CEO F2b: fechas `YYYY-MM-DD` (forma inválida ⇒ 400 {field}; inexistente o año fuera de 2020..2100 ⇒ 422 {field}), `count` (entero 1..12 ⇒ 400) y `asOf` (fecha ≤ hoy MX): no son enums.
  'GET /admin/reports/finance/pnl::from',
  'GET /admin/reports/finance/pnl::to',
  'GET /admin/reports/finance/pnl/series::from',
  'GET /admin/reports/finance/pnl/series::to',
  'GET /admin/reports/finance/pnl/series::count',
  'GET /admin/reports/finance/pnl/series::asOf',
  // 💰 §REPORTES-A: fechas `YYYY-MM-DD` (forma ⇒ 400 {field}; inexistente o fuera de 2020..2100 ⇒ 422 {field}), `cumulative` (bandera `0|1`, otra cosa ⇒ 400),
  // `includeArchived` (bandera) y la semana/mes cerrado del panel de Marketing (`week|weekStart|month`, validados por `resolvePanelPeriod`): no son enums.
  'GET /admin/reports/finance/pnl/series::cumulative',
  'GET /admin/reports/finance/fixed-costs::from',
  'GET /admin/reports/finance/fixed-costs::to',
  // §LECTURA (API_CONTRACT_LECTURA §2; ⚠️ PENDIENTE de ratificar por el arquitecto): `from`/`to` (días MX `YYYY-MM-DD`, 400/422 `{field}` sin `value`, como el panel) de las tres rutas de lectura,
  // `limit` (entero 1-50, 400 `{field}`) de `mas-vendido` y `limit` (entero 1-200, 400 `{field}`) de `GET /admin/lectura/accesos`. Ninguno es un conjunto de tokens.
  'GET /lectura/ventas::from',
  'GET /lectura/ventas::to',
  'GET /lectura/finanzas::from',
  'GET /lectura/finanzas::to',
  'GET /lectura/mas-vendido::from',
  'GET /lectura/mas-vendido::to',
  'GET /lectura/mas-vendido::limit',
  // §LECTURA-2 lote A (API_CONTRACT_LECTURA_2 §4, ratificado): texto libre, enteros acotados y cursor opaco.
  'GET /lectura/inventario::texto',
  'GET /lectura/inventario::diasMin',
  'GET /lectura/inventario::disponiblesMax',
  'GET /lectura/inventario::limit',
  'GET /lectura/inventario::cursor',
  'GET /admin/lectura/accesos::limit',
  'GET /admin/reports/headline::from',
  'GET /admin/reports/headline::to',
  'GET /admin/reports/headline::week',
  'GET /admin/reports/headline::weekStart',
  'GET /admin/reports/headline::month',
  'GET /admin/reports/buylist/profit::from',
  'GET /admin/reports/buylist/profit::to',
  'GET /admin/reports/buylist/series::from',
  'GET /admin/reports/buylist/series::to',
  'GET /admin/reports/operations/flow::from',
  'GET /admin/reports/operations/flow::to',
  'GET /admin/fixed-costs::includeArchived',
  // §SPEI (API_CONTRACT_LAK_SPEI §B.4): rango de días de las finanzas por método de pago (forma `YYYY-MM-DD` ⇒ 400 `{field}`); no son enums.
  'GET /admin/spei/finance::from',
  'GET /admin/spei/finance::to',
  // §FOTO (API_CONTRACT_FOTO FT-30): días MX `YYYY-MM-DD` del consumo (forma o rango > 92 días ⇒ 400 VALIDATION_ERROR `{field}`); no son enums.
  'GET /admin/photo/usage::from',
  'GET /admin/photo/usage::to',
  'GET /admin/reports/sales::from',
  'GET /admin/reports/sales::to',
  'GET /admin/reports/sales/export.csv::from',
  'GET /admin/reports/sales/export.csv::to',

  // 💰 rev v1.86⟨accesorios⟩ (BACKEND_NOTES §83.ceq1; ratificado en v1.86.5, `179d8163`: «⛔ no es §0-Q — formato, no
  // tokens; punto 7»): `GET /accessories/suggestions::exclude` — CSV de ≤ 50 UUID; fuera de forma ⇒ `400 {field:'exclude'}`
  // sin `allowed` (`parseExclude`, `accessories/accessory-input.ts`). ⛔ `?active=`/`?soldOut=` del panel ya NO van aquí:
  // v1.86.5 los hace clase L `true|false` ⇒ `REGISTRO`.
  'GET /accessories/suggestions::exclude',
  // §SURTIDO: `?seed=` es un entero 0..2147483647 (400 `{field:'seed'}` sin `allowed`, `parseSeed`), no un conjunto de tokens.
  'GET /accessories/suggestions::seed',

  // ⭐ C-EQ-1 v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW.15, contrato en `cb83a81`): los ejes del panel SIN
  // dominio de tokens. `?from=`/`?to=` son días/fechas sobre `createdAt` (fuera de forma ⇒ `400 {field}`
  // SIN `allowed`, medido en `dateRange`, `card-show.service.ts`), no un conjunto cerrado. `?mesa=` es un
  // ENTERO de telemetría cuya conducta es INTENCIONAL (se ignora fuera de forma; ⛔ no cambia, decisión del
  // arquitecto) y `?token=` del one-click es un token de enlace opaco, ⛔ no un conjunto de tokens.
  'GET /admin/card-show/leads::from',
  'GET /admin/card-show/leads::to',
  'GET /admin/card-show/leads/export.csv::from',
  'GET /admin/card-show/leads/export.csv::to',
  'GET /admin/card-show/players::from',
  'GET /admin/card-show/players::to',
  'GET /admin/card-show/players/export.csv::from',
  'GET /admin/card-show/players/export.csv::to',
  'GET /card-show/ir/:destino::mesa',
  'POST /card-show/unsubscribe-oneclick::token',
  // ⭐ §CARDSHOW-EVENTOS E2 (API_CONTRACT_CARDSHOW_E2_FORMAS §6-bis; clasificado por el arquitecto): `t` de la baja de un clic (GET sin efecto y POST) =
  // token opaco firmado, no un conjunto de tokens; inválido ⇒ `200 {ok:true}` (no revela). `as` de la vista previa NO está aquí: es un SELECTOR cerrado (REGISTRO).
  'GET /card-show/notices/unsubscribe::t',
  'POST /card-show/notices/unsubscribe::t',

  // ⭐ C-EQ-1 v1.104⟨ceq1-mkt⟩ (API_CONTRACT §0-Q nota `CEQ-MKT-1`, §MKT.E; ARCHITECTURE §4.37.1-b) — 37 llaves del Panel de
  // Marketing que salieron del `@Query()` entero, ninguna un conjunto de tokens. `week` (`YYYY-Www`), `weekStart`
  // (`YYYY-MM-DD`, lunes) y `month` (`YYYY-MM`) son FORMATOS; `from`/`to`/`day`/`preset` son PROHIBIDOS en estas cinco
  // rutas (dominio aceptado VACÍO: cualquier valor no vacío ⇒ `400`) y se declaran con nombre solo para que lleguen a la
  // validación. Las dos de `annotations` son días `YYYY-MM-DD`. Autorizado: tope +37 (70 → 107).
  // §MKT.G (2026-12-30): mismos siete parámetros de periodo que `aggregates`.
  'GET /admin/marketing/paid-orders::week',
  'GET /admin/marketing/paid-orders::weekStart',
  'GET /admin/marketing/paid-orders::month',
  'GET /admin/marketing/paid-orders::from',
  'GET /admin/marketing/paid-orders::to',
  'GET /admin/marketing/paid-orders::day',
  'GET /admin/marketing/paid-orders::preset',
  'GET /admin/marketing/aggregates::week',
  'GET /admin/marketing/aggregates::weekStart',
  'GET /admin/marketing/aggregates::month',
  'GET /admin/marketing/aggregates::from',
  'GET /admin/marketing/aggregates::to',
  'GET /admin/marketing/aggregates::day',
  'GET /admin/marketing/aggregates::preset',
  'GET /admin/marketing/panel::week',
  'GET /admin/marketing/panel::weekStart',
  'GET /admin/marketing/panel::month',
  'GET /admin/marketing/panel::from',
  'GET /admin/marketing/panel::to',
  'GET /admin/marketing/panel::day',
  'GET /admin/marketing/panel::preset',
  'GET /admin/marketing/export::week',
  'GET /admin/marketing/export::weekStart',
  'GET /admin/marketing/export::month',
  'GET /admin/marketing/export::from',
  'GET /admin/marketing/export::to',
  'GET /admin/marketing/export::day',
  'GET /admin/marketing/export::preset',
  'GET /admin/marketing/export/todo::week',
  'GET /admin/marketing/export/todo::weekStart',
  'GET /admin/marketing/export/todo::month',
  'GET /admin/marketing/export/todo::from',
  'GET /admin/marketing/export/todo::to',
  'GET /admin/marketing/export/todo::day',
  'GET /admin/marketing/export/todo::preset',
  'GET /admin/marketing/weekly-excel::week',
  'GET /admin/marketing/weekly-excel::weekStart',
  'GET /admin/marketing/weekly-excel::month',
  'GET /admin/marketing/weekly-excel::from',
  'GET /admin/marketing/weekly-excel::to',
  'GET /admin/marketing/weekly-excel::day',
  'GET /admin/marketing/weekly-excel::preset',
  'GET /admin/marketing/annotations::from',
  'GET /admin/marketing/annotations::to',

  // 💰 v1.110⟨descuentos⟩ (API_CONTRACT §DSC.7, tope 107 → 116 ratificado en v1.110.2): `?batchId=` de la lista de códigos
  // (id de lote, igualdad exacta: ⛔ no un conjunto de tokens) y `?from=`/`?to=` de los reportes de código y de lote, JSON y CSV
  // (días MX `YYYY-MM-DD`, `parseMxDayFilter` de `spend-alerts/mx-day.ts`; fuera de forma ⇒ `400 {field}` sin `allowed`).
  'GET /admin/discount-codes::batchId',
  'GET /admin/discount-codes/:id/report::from',
  'GET /admin/discount-codes/:id/report::to',
  'GET /admin/discount-codes/:id/report.csv::from',
  'GET /admin/discount-codes/:id/report.csv::to',
  'GET /admin/discount-code-batches/:id/report::from',
  'GET /admin/discount-code-batches/:id/report::to',
  'GET /admin/discount-code-batches/:id/report.csv::from',
  'GET /admin/discount-code-batches/:id/report.csv::to',
];

/**
 * ⭐ **La cola de enrutamiento: ejes de dominio CERRADO medido que §0-Q NO registra.**
 *
 * Salieron **de este descubrimiento**, no de una lista que alguien recordara — que es exactamente
 * la diferencia que `C-EQ-1` existe para marcar. Cada uno lleva su medición y su dueño. ⛔ **No se
 * arreglan aquí**: la clase la decide el arquitecto (regla 9) y el código es de otros work
 * streams. Están fijados con `toEqual` ⇒ **la cola no puede crecer en silencio**.
 *
 * | Eje | Conducta medida (2026-09-13) | Por qué incumple §0-Q | Stream |
 * |---|---|---|---|
 * | `/vault/sealed?sealedSubtype=` · `?condition=` | `vault.service.ts` `if (q.x && SET.has(q.x))` ⇒ **el filtro se IGNORA EN SILENCIO** | punto 1 ⛔ «prohibido ignorar el filtro»: *el fallo se ve y la cola falsa no*. Es el defecto de `?kycStatus=` que `A5` cerró, vivo en la bóveda del CLIENTE | Inventario y vault |
 * | `/admin/vaults/:userId/sealed?sealedSubtype=` · `?condition=` | ídem (mismo servicio) | ídem | Inventario y vault |
 * | `/admin/shipments?kind=` | `shipments.service.ts` `if (kind === 'guest_direct_ship')…` ⇒ **ignora en silencio** lo desconocido | punto 1 fila 3: debería ser `400` | Órdenes y dinero |
 * | `/admin/users/:id/audit?scope=` | `admin.controller.ts` cae al default `target` ante basura ⇒ **clamp silencioso** | punto 6 ⛔ «prohibido el clamp silencioso»: devuelve una lista distinta de la pedida | Admin y auditoría |
 * | `/admin/pricing/graded-estimates/review?reason=` | `400` con `details.{field,invalid,allowed}` | **CUARTA forma de `details`**: `invalid` no es `invalidStatus` (punto 2) ni está declarada | Catálogo y precios |
 * | `/admin/finance/export.csv?report=` · `/admin/reports/export.csv?report=` | `admin.service.ts` `if(report==='pnl')…if(report==='iva')…` ⇒ **cualquier otra cosa cae a `inventory`** | punto 1 fila 3 con el signo peor: devuelve **otro informe** del pedido | Admin y auditoría |
 * | `?range=` ×4 (`/catalog/…/value-history`, `/vault/portfolio/history`) | `normalizeRange` ⇒ **clamp silencioso a `'1m'`** | punto 6 ⛔ clamp silencioso | Catálogo y precios · Inventario y vault |
 * | `?sort=` ×8 (catálogo, sellado, master-sets, bóvedas) | todos caen a su default ante basura | punto 6 ⛔ clamp silencioso; y §0-Q **no declara su dominio** (solo registra el de `bounties`) | varios |
 * | `/catalog/cards?sealedSubtype=` | sigue vivo y filtrando | **RETIRADO del contrato en v1.73** (§2 y §0-Q punto 7): su cura es **quitar el parámetro**, no arreglarlo ⇒ `D-EQ-3`, **frontend primero** | Catálogo y precios |
 */
export const SIN_CLASE_DECLARADA: readonly string[] = [
  // 💰 §PROV F1 (⚠️ PENDIENTE de ratificar por el arquitecto: su fila en §0-Q punto 4 no existe). Dominio cerrado MEDIDO; la conducta YA
  // cumple §0-Q (`parseEnumFilter`: fuera de dominio ⇒ `400 VALIDATION_ERROR {field, allowed}`, vacío ≡ ausente), así que pasan al
  // `REGISTRO` cuando el arquitecto escriba las filas. Dominios: estado de proveedor {invited,active,suspended}; de solicitud
  // {open,filled,closed,expired}; de oferta {open,countered,accepted,rejected,withdrawn,expired}; de acuerdo
  // {agreed,collected,verified,paid,cancelled}; `finish` = enum `Finish`.
  'GET /admin/suppliers::status',
  'GET /admin/supply-offers::status',
  'GET /admin/supply-purchases::status',
  'GET /admin/supply-requests::status',
  // 💰 §PROV-F4 (ídem; ⚠️ PENDIENTE de ratificar por el arquitecto): estado de sugerida {draft,published,skipped}; `parseEnumFilter` ⇒ fuera de dominio 400 {field, allowed}.
  'GET /admin/supply-suggestions::status',
  'GET /admin/supply-requests/market-check::finish',
  'GET /supplier/offers::status',
  // DINERO (`?report=` ×2, `?reason=`): 3 gates aparte, NO en este lote.
  'GET /admin/finance/export.csv::report',
  'GET /admin/pricing/graded-estimates/review::reason',
  'GET /admin/reports/export.csv::report',
  // `D-EQ-3` — frontend primero (retirar el parámetro, no arreglarlo).
  'GET /catalog/cards::sealedSubtype',
  // `?range=` de `value-history` ×3 — stream `catalog` (otro work stream; este pase no lo toca).
  'GET /catalog/featured-set/value-history::range',
  'GET /catalog/sealed/:inventoryItemId/value-history::range',
  'GET /catalog/sets/:id/value-history::range',
];

/**
 * ⭐ **`EQ-D1` (este pase) — CUATRO ejes salieron de la cola (16 → 12) al migrarse a
 * `parseEnumFilter` y ganar su fila de §0-Q punto 4:**
 *  - `GET /admin/shipments::kind` — clase R `{guest_direct_ship, vault_withdrawal}` (§M4). Antes se
 *    ignoraba en silencio; ahora fuera de dominio ⇒ `400`.
 *  - `GET /admin/users/:id/audit::scope` — clase R `{target, actor, both}` (§M6). Antes clampaba a
 *    `target`; ahora fuera de dominio ⇒ `400`.
 *  - `GET /catalog/sealed::sort` — ORDEN `{newest, price_asc, price_desc}` (§2-S). Antes clamp al
 *    default; ahora ⇒ `400`.
 *  - `GET /catalog/cards::sort` — ORDEN `{newest, price_asc, price_desc, grading_showcase}` (§2).
 *    Ídem.
 * ⭐ **`EQ-D1` LOTE 2 (este pase) — CINCO ejes MÁS salieron de la cola (12 → 7) al migrarse a
 * `parseEnumFilter`. A diferencia de lote 1, su fila de §0-Q punto 4 NO existe todavía (son MODOS de
 * la consulta, clase L/ORDEN sin enum en el schema), así que entran al `REGISTRO` como
 * `PENDIENTE-ARQUITECTO` (regla 9), igual que la bóveda de `EQ-D0`:**
 *  - `GET /admin/inventory/master-sets::sort` · `GET /admin/vaults/:userId/master-sets::sort` ·
 *    `GET /vault/master-sets::sort` — un solo dominio `{release_desc, completion_asc, pieces_desc}`
 *    (`master-set.service.ts` `sortSummaries`). Antes: clamp silencioso al default `release_desc`.
 *  - `GET /admin/vaults::sort` — dominio `{value_desc, pieces_desc, name_asc}`
 *    (`admin-vaults.service.ts` `sortRows`). Antes: clamp silencioso al default `value_desc`.
 *  - `GET /vault/portfolio/history::range` — clase L `{5d,15d,1m,3m,6m,1y,ytd,all}`
 *    (`vault.service.ts` `normalizeRange`). Antes: clamp silencioso al default `1m`.
 * Los 7 que quedan son DINERO (`?report=` ×2 finanzas; `graded-estimates/review?reason=` pricing),
 * `?sealedSubtype=` de `/catalog/cards` (retirar el param, `EQ-D3`) y `?range=` ×3 de `value-history`
 * (stream `catalog` — otro work stream).
 */

/**
 * Los `@Query()` **sin nombre** (la query entera). El escáner no puede ver sus llaves, así que el
 * hueco se cierra **diciéndolo**: cada sitio se declara con dónde vive su lista de llaves. Un
 * `@Query()` desnudo nuevo ⇒ **rojo**, porque sería un endpoint entero fuera del inventario.
 */
export const QUERY_SIN_NOMBRE: readonly string[] = [
  // `ADMIN_USERS_QUERY_KEYS` (`admin.controller.ts`): `q status kycStatus page pageSize`. Lee la
  // query ENTERA a propósito (`D-A5-3`): con params sueltos, una llave desconocida se descartaba
  // en silencio y el operador recibía el padrón entero con cara de cola filtrada.
  'GET /admin/users::<sin nombre>',
  // `RejectedItemsQueryDto`: `userId page pageSize` — los tres NO son de dominio cerrado.
  'GET /admin/buylist/rejected-items::<sin nombre>',
];

/** Las cinco fuentes de clase que absuelven a un eje. Ninguna otra cosa lo absuelve. */
export interface ListasDeClase {
  /** Exentos **por nombre**: su dominio es abierto por la FORMA del valor (`?page=` es un número). */
  readonly transversal: readonly string[];
  /** Exentos **por `MÉTODO /ruta::param`**: la exención es una medición DE ESA RUTA y no se hereda. */
  readonly porRuta: readonly string[];
  /** Las llaves del `REGISTRO` de §0-Q punto 4 (`MÉTODO /ruta::param`). */
  readonly registro: readonly string[];
  /** La cola de enrutamiento: dominio cerrado medido que §0-Q todavía no registra. */
  readonly sinClase: readonly string[];
  /** Las rutas con `@Query()` SIN NOMBRE (el escáner no puede ver sus llaves). */
  readonly sinNombre: readonly string[];
}

/**
 * ⭐ **El cruce.** Devuelve las llaves de los ejes que **ninguna** de las cinco listas absuelve.
 *
 * ⚠️ El orden de los filtros no es estético: `transversal` va **por `param`** y las otras cuatro van
 * **por `key`**. Confundir las dos es exactamente el defecto de `QA-M4`, y por eso los dos tipos de
 * lista tienen nombres distintos en la interfaz en vez de un `string[]` genérico.
 */
export function huerfanos(sites: readonly QueryAxisSite[], listas: ListasDeClase): string[] {
  return sites
    .filter(
      (s) =>
        !(s.param !== null && listas.transversal.includes(s.param)) &&
        !listas.porRuta.includes(s.key) &&
        !listas.registro.includes(s.key) &&
        !listas.sinClase.includes(s.key) &&
        !listas.sinNombre.includes(s.key),
    )
    .map((s) => s.key);
}
