# API_CONTRACT.md — TCG HUNT · API v1
> **Estado vigente.** Índice del código (353 endpoints). Anterior: `docs/archive/API_CONTRACT.md` (`grep`). `PROJECT.md` > contrato > código.
## 0. Convenciones
- **Base**: `/api/v1`, REST/JSON. Fechas ISO-8601 UTC.
- **Auth**: `Authorization: Bearer <access>`. `JwtAuthGuard` es global: todo endpoint exige sesión salvo `@Public()`.
  Refresh en `POST /auth/refresh` (cookie httpOnly o body). Tres JWT distintos por forma y llave (access sin `typ`;
  refresh `typ:"refresh"`; device `typ:"device"`). Contraseña temporal ⇒ solo se permite cambiarla.
- **Roles** (columna «Rol»): `público` = sin token · `cuenta` = cualquier usuario autenticado · `customer` · `staff` =
  `vault_operator` o `super_admin` · `admin` = solo `super_admin`. 💰 = `@MoneyOut` (saca dinero; candado extra).
  Permisos finos (`@RequirePermission`) o correo verificado (`@RequireEmailVerified`): ver el controlador.
- **Dinero**: enteros en **centavos MXN** (`*Cents`), `currency: "MXN"`. El cliente nunca calcula precios.
- **Paginación**: `?page=1&pageSize=20` ⇒ `{ data: [...], page, pageSize, total }`. Filtros de lista admin: `q`, `from`, `to`, `minCents`, `maxCents`.
- **Enum en query**: vacío ⇒ no filtra; válido ⇒ filtra; otro ⇒ `400 VALIDATION_ERROR` (`details.field`, `details.allowed`).
- **Errores**: `{ "error": { "code": "…", "message": "…", "details": {} } }`. Códigos en `backend/src/common/error-codes.ts`.
  Fallo transitorio de BD ⇒ `503 BUSY_TRY_AGAIN`. Throttle ⇒ `429`. Card Show: `403 REGISTRO_CERRADO`, `401 MOSTRADOR_LINK_INVALID`.
- **Webhooks Stripe**: `POST /webhooks/stripe` (público, firma obligatoria, idempotente por id de evento; eventos suscritos en `security/stripe-webhook-events.txt`).
- **Enums/DTOs**: `backend/prisma/schema.prisma`, `backend/src/common/enum-values.ts` y `…/modules/<módulo>/dto/`.
- LAK/SPEI: `docs/API_CONTRACT_LAK_SPEI.md` · seguro de envío dinámico (sustituye §M4-SHIP.19.19.5): `docs/API_CONTRACT_SEGURO_DINAMICO.md`.
## 1. Endpoints por módulo
### accessories
- GET `/accessories` · público
- GET `/accessories/suggestions` · público
- GET `/accessories/:id` · público
- GET `/accessories/:id/photo/:version/:variant` · público
- GET `/admin/accessories` · staff
- GET `/admin/accessories/:id` · staff
- POST `/admin/accessories` · staff
- PATCH `/admin/accessories/:id` · staff
- POST `/admin/accessories/:id/activate` · admin
- POST `/admin/accessories/:id/deactivate` · admin
- DELETE `/admin/accessories/:id` · admin
- POST `/admin/accessories/:id/photo` · staff
- POST `/admin/accessories/:id/stock` · staff
- GET `/admin/accessories/:id/stock-movements` · staff
### admin
- GET `/admin/shipping/packages` · staff
- PUT `/admin/shipping/packages` · admin
- GET `/admin/shipping/catalogs` · admin
- GET `/admin/shipping/catalogs/consignment-notes` · admin
- GET `/admin/shipping/balance` · admin
- GET `/admin/users` · staff
- GET `/admin/users/:id` · staff
- GET `/admin/users/:id/audit` · staff
- PATCH `/admin/users/:id/kyc` · admin
- GET `/admin/users/:id/kyc/ine-links` · admin
- PATCH `/admin/users/:id/status` · admin
- DELETE `/admin/users/:id` · admin
- GET `/admin/finance/shrinkage` · admin
- GET `/admin/finance/pnl` · admin · +`stripeFeeEstimatedOrders`, `stripeFeeEstimatedCents`, `feeIncludedSince` (solo-JSON; D9 §8.1)
- GET `/admin/finance/inventory-value` · admin
- GET `/admin/finance/custody-value` · admin
- GET `/admin/finance/iva` · admin
- GET `/admin/finance/export.csv` · admin
- GET `/admin/reports/sales` · admin
- GET `/admin/reports/sales/export.csv` · admin
- GET `/admin/reports/sales/today` · admin
- GET `/admin/reports/launch-metrics` · admin
- GET `/admin/reports/pricing-brackets` · admin
- GET `/admin/reports/export.csv` · admin
- GET `/admin/dashboard` · staff
### auth
- POST `/auth/register` · público
- POST `/auth/register/email-only` · público
- POST `/auth/account-setup` · público
- POST `/auth/set-password` · customer
- POST `/auth/login` · público
- POST `/auth/google` · público
- POST `/auth/refresh` · público
- POST `/auth/logout` · cuenta
- POST `/auth/change-password` · cuenta
- POST `/auth/verify-email/resend` · cuenta
- POST `/auth/verify-email` · público
- POST `/auth/forgot-password` · público
- POST `/auth/reset-password` · público
### buylist
- GET `/admin/buylist` · staff
- GET `/admin/buylist/rejected-items` · staff
- GET `/admin/buylist/offers/pending-authorization` · staff
- GET `/admin/buylist/live-sellers` · staff
- GET `/admin/buylist/pending-shipment-confirmation` · staff
- GET `/admin/buylist/guides/pending-cancellation` · staff
- GET `/admin/buylist/:id` · staff
- GET `/admin/buylist/:id/decision-table` · staff
- GET `/admin/buylist/:id/reveal-clabe` · admin 💰
- POST `/admin/buylist/:id/offer` · staff
- PATCH `/admin/buylist/:id/pickup-address` · staff
- POST `/admin/buylist/:id/decline-accepted` · staff
- POST `/admin/buylist/:id/receive` · staff · `receivedVia?`,`idChecked?` (PUT/DELETE `/admin/buylist/:id/in-person`: `API_CONTRACT_BUYLIST_PERSONA.md`)
- POST `/admin/buylist/:id/verify` · staff
- POST `/admin/buylist/:id/reject-items` · staff
- PATCH `/admin/buylist/items/:itemId/decision` · staff
- GET `/buylist/cards` · público
- GET `/buylist/sets` · público
- POST `/buylist/quote` · público · `API_CONTRACT_BUYLIST_ES.md` · `/admin/cost-floor/*` (`super_admin`): `API_CONTRACT_PISO_COSTO.md`
- POST `/buylist/quote/batch` · público · máx. 50 · 30/min por IP (§BUYLIST-429); 429 con `Retry-After`
- GET `/buylist/bounties` · público
- GET `/buylist/quote-policy` · público
- POST `/buylist/requests` · cuenta
- GET `/buylist/requests` · cuenta
- GET `/buylist/requests/:id` · cuenta
- PATCH `/buylist/requests/:id/pickup-address` · cuenta
- POST `/buylist/requests/:id/respond` · cuenta
- POST `/buylist/requests/:id/offer-response` · cuenta
- POST `/buylist/requests/:id/declare-shipped` · cuenta
### card-show (módulo completo ⇒ `API_CONTRACT_CARDSHOW_EVENTOS.md` §3 + `…_CRITERIOS.md`)
- GET `/admin/card-show/{leads,players}` · admin
- POST `/admin/card-show/leads/:id/release` · admin
- POST `/admin/card-show/reopen-sending` · admin
- GET `/admin/card-show/{leads,players}/export.csv` · admin
- GET|POST|DELETE `/admin/card-show/mostrador/link` · super_admin · GET → `{active, expiresAt|null, createdAt|null}` (nunca token)
- GET `/card-show/mostrador/search` · POST `…/arrive/:id` · POST `…/signups` · token `X-Mostrador-Token` (§CARDSHOW-MOSTRADOR). «Nuevo» ya NO usa `…/signups` (compat.).
- POST `/card-show/mostrador/visitors` · token `X-Mostrador-Token` · POST `/card-show/registro` · público · GET `/card-show/registro/estado` · público (cuerpos ⇒ `DECISIONES.md` §MOVIDOS-CONTRATO)
- GET `/card-show/{form-token,tournament/count}` · público
- POST `/card-show/{leads,players,confirm}` · público
- POST `/card-show/{cancel,unsubscribe,unsubscribe-oneclick}` · público
- Entrega 2 (formas en `API_CONTRACT_CARDSHOW_E2_FORMAS.md`): GET `/card-show/{page,header}` · POST `/card-show/notify` · POST `/card-show/notices/unsubscribe?t=` · GET `/card-show/images/:key` · público
- §CS-RECUPERA (`API_CONTRACT_CARDSHOW_RECUPERA.md`): `POST /card-show/notify` gana `kind` (`attendee`*|`vendor`|`sponsor`) + `firstName,lastName,phone,brand,vendorGame?`; `GET /card-show/{page,header}` gana `brand:{jakomi}`; Contactos filtra por `kind`
- POST `/card-show/webhooks/resend` · público
- GET `/card-show/ir/:destino` · POST `/card-show/click` · público
### catalog
- GET `/admin/catalog/remote-sets` · admin
- GET `/admin/catalog/sync-status` · admin — autoenlace ⇒ `API_CONTRACT_AUTOENLACE.md`
- POST `/admin/catalog/unify-rarities` · admin
- POST `/admin/catalog/sync` · admin — `shadowed: string[]`
- POST `/admin/catalog/refresh-variants` · admin
- GET `/admin/catalog/refresh-variants-status` · admin
- POST `/admin/catalog/{refresh-variants-all,sync-all,backfill}` · admin
- POST `/admin/catalog/{finish-sweep,image-repair}` · super_admin — 200 resumen o `{skipped:'disabled'|'running'}` (image-repair suma `'upstream'`); 429 `RATE_LIMITED` + `retryAfterSeconds` si otra corrida manual <10 min. `sync-status.imageRepair` aditivo (DECISIONES §IMAGENES-REPARA)
- GET `/admin/catalog/tcgcsv-groups` · POST `/admin/catalog/import-tcgcsv-set` · solo `super_admin` (formas y errores ⇒ `DECISIONES.md` §MOVIDOS-CONTRATO)
- GET `/catalog/featured` · público
- GET `/catalog/cards` · cuenta · `/catalog/search-assist` ⇒ `API_CONTRACT_BUSCADOR.md` · `q` casa la colección: §BUSCADOR-COLECCION
- GET `/catalog/facets` · cuenta
- GET `/catalog/sitemap` · `/catalog/merchant-feed` (DTO: spec `GOOGLE_SHOPPING_E_INDEXACION` §B) · público
- GET `/catalog/sealed` · cuenta
- GET `/catalog/sealed/:inventoryItemId` · público
- GET `/catalog/sealed/:inventoryItemId/value-history` · público
- GET `/catalog/cards/:cardId` · público
- GET `/catalog/listings/:inventoryItemId` · público
- GET `/catalog/sets` · público
- GET `/catalog/featured-set/value-history` · público
- GET `/catalog/sets/:id/value-history` · público
- GET `/admin/pricing/graded-estimates/budget` · admin
- GET `/admin/pricing/graded-estimates` · admin
- PUT `/admin/pricing/graded-estimates` · admin
- GET `/admin/pricing/graded-estimates/preview` · admin
- GET `/admin/pricing/graded-estimates/review` · admin
- DELETE `/admin/pricing/graded-estimates/:cardId/:gradeValue` · admin
### decks-meta
- GET `/admin/decks-meta` · staff
- GET `/admin/decks-meta/preview` · staff
- GET `/admin/decks-meta/unmatched` · staff
- POST `/admin/decks-meta` · staff
- GET `/admin/decks-meta/dial` · staff
- PUT `/admin/decks-meta/dial` · admin
- PUT `/admin/decks-meta/:id` · staff
- GET `/decks-meta` · público
- GET `/decks-meta/:slug` · público
- POST `/decks-meta/paste` · público
### discounts
- GET `/admin/discount-codes` · admin
- POST `/admin/discount-codes` · admin
- POST `/admin/discount-codes/preview` · admin
- GET `/admin/discount-codes/:id` · admin
- PATCH `/admin/discount-codes/:id` · admin
- POST `/admin/discount-codes/:id/pause` · admin
- POST `/admin/discount-codes/:id/resume` · admin
- DELETE `/admin/discount-codes/:id` · admin
- GET `/admin/discount-codes/:id/report` · admin
- GET `/admin/discount-codes/:id/report.csv` · admin
- GET `/admin/discount-codes/:id/audit` · admin
- POST `/admin/discount-code-batches` · admin
- GET `/admin/discount-code-batches` · admin
- GET `/admin/discount-code-batches/:id` · admin
- PATCH `/admin/discount-code-batches/:id` · admin
- POST `/admin/discount-code-batches/:id/pause` · admin
- POST `/admin/discount-code-batches/:id/resume` · admin
- GET `/admin/discount-code-batches/:id/codes.csv` · admin
- GET `/admin/discount-code-batches/:id/report` · admin
- GET `/admin/discount-code-batches/:id/report.csv` · admin
- GET `/admin/discount-code-batches/:id/audit` · admin
### disputes
- POST `/disputes` · cuenta
- GET `/disputes` · cuenta
- GET `/disputes/:id` · cuenta
- GET `/admin/disputes` · staff
- GET `/admin/disputes/:id` · staff
### health
- GET `/health` · público
- POST `/telemetry/csp` · público
- POST `/telemetry/client-error` · público
### inventory
- GET `/admin/inventory/master-sets` · staff
- GET `/admin/inventory/master-sets/:setId` · staff
- GET `/admin/inventory/sealed-sets` · staff
- GET `/admin/inventory/sealed-sets/:setId` · staff
- GET `/admin/inventory/graded` · staff
- GET `/admin/inventory/sealed-catalog` · staff
- GET `/admin/inventory/sealed-products` · staff
- POST `/admin/inventory/sealed-products/sync` · admin
- GET `/admin/inventory/sealed-products/sync/candidates` · admin
- POST `/admin/inventory/sealed-sets/:setId/groups` · admin
- GET `/admin/inventory/sealed-price-sheet` · staff
- PUT `/admin/inventory/sealed-products/:sealedProductId/sale-price` · admin
- GET `/admin/inventory/sealed-price-status` · staff
- PUT `/admin/inventory/sealed-sets/:setId/set-main-group` · admin
- DELETE `/admin/inventory/sealed-sets/:setId/groups/:groupId` · admin
- POST `/admin/inventory/items/batch` · staff
- POST `/admin/inventory/items/bulk-publish` · staff
- POST `/admin/inventory/publish-all` · staff
- POST `/admin/inventory/adjustments` · staff
- POST `/admin/inventory/items/bulk-remove` · staff · `versionKey?`; varias versiones sin él ⇒ 422 `VERSION_CHOICE_REQUIRED` (`API_CONTRACT_BALL.md` §BALL-ASC)
- GET `/admin/inventory/export.xlsx` · staff
- POST `/admin/inventory/items` · staff
- GET `/admin/inventory/items` · staff
- GET `/admin/inventory/pending-publish` · staff
- GET `/admin/inventory/cards/:cardId/versions` · staff
- POST `/admin/inventory/stamped-candidates/:tcgplayerProductId/attach` · staff
- GET `/admin/inventory/items/:id` · staff
- PATCH `/admin/inventory/items/:id` · staff
- POST `/admin/inventory/items/:id/move` · staff
- POST `/admin/inventory/items/:id/mark` · staff
- GET `/admin/locations` · staff
- POST `/admin/locations` · staff
### marketing
- GET `/admin/marketing/annotations` · cuenta
- POST `/admin/marketing/annotations` · cuenta
- PATCH `/admin/marketing/annotations/:id` · cuenta
- DELETE `/admin/marketing/annotations/:id` · cuenta
- GET `/admin/marketing/tokens` · admin
- POST `/admin/marketing/tokens` · admin
- POST `/admin/marketing/tokens/:id/revoke` · admin
- GET `/admin/marketing/aggregates` · cuenta
- GET `/admin/marketing/panel` · cuenta
- GET `/admin/marketing/periods` · cuenta
- GET `/admin/marketing/export` · cuenta
- GET `/admin/marketing/export/todo` · cuenta
- GET `/admin/marketing/weekly-excel` · cuenta
- **§MKT-V2** (`docs/specs/MKT_PANEL_V2.md`): `pantalla` pasa a `r|a|b|c|d|e|f|g|h` (`r` = Resumen; detalle spec §1). `r2` suma AV7 (§GSHOP).
- POST `/marketing/search-miss` · público · `{term≤80, kind:'card'|'sealed'}` ⇒ `204`; `413` si cuerpo >1 KB; `429` por throttle; sin eco, sin identificador (c6).
- Sin endpoint para el correo del lunes (job interno `marketing-weekly-digest`, idempotente por semana).
- GET `/admin/marketing/paid-orders` · token `marketing-reader` (§MKT.G)

#### §MKT.G · Pedidos pagados por anuncio, EXACTOS (única excepción a «< 5»; `DECISIONES.md` §MKT-PAGADOS)
- **Auth** igual que `aggregates` (`@Public` + `MarketingApiTokenGuard`; 401/429; nunca 403); `no-store`; `MarketingAccessLog` `screen:'paid-orders'`.
- **Query:** exactamente uno de `week`|`weekStart`|`month` (solo cerrados, como `aggregates`) o `day=YYYY-MM-DD` (día CDMX 00:00-23:59, hoy o anterior). 400: ninguno, dos, formato o fecha inexistente, `day` futuro, `from`/`to`/`preset`. Sin `pantalla`. `day` también en `aggregates` (solo cerrados, §MKT.I); panel y exports lo siguen rechazando.
- **200** `{period:{kind,from,to,label}, timezone:'America/Mexico_City', utmMedium:'paid', measured, rows:[{utmContent:string|null, paidOrders:int, collectedCents:int}], totals:{paidOrders,collectedCents}}`. Sin más campos. Con `day`: `period:{kind:'day', from:day, to:day, complete}` (sin `label`); `measured` se evalúa del lunes de esa semana al `day`.
- **Hoy** (`complete:false`): solo pedidos con `settledAt` anterior al último corte CDMX 00:00, 06:00, 12:00 o 18:00 (antes de las 06:00 ⇒ `rows:[]`). Día anterior: completo, `complete:true`. La suma de los 7 días cerrados = `weekStart` de esa semana, total y por `utmContent`.
- **Límite:** los 60/h del token, compartidos con `aggregates`. `MarketingAccessLog.filters` `{period:day, kind:'day'}`.
- **Atribución de pedidos y solicitudes** (NORMATIVA; dueño 2027-01-01; una sola `effectiveOrigin`; se calcula al leer, sin schema ni backfill), en orden: (1) gana la **visita** completa (source, medium, content; ⛔ nunca se mezclan campos) si hay `visitUtmSource`, `visitUtmMedium='paid'`, y ni ella ni el primer origen (si lo hay) son tráfico propio; (2) si no, el primer origen si hay `firstUtmSource` (un primer origen `paid` sigue contando aunque la visita sea otra cosa); (3) si no, la visita (`visitUtmSource` o `visitReferrer`). Después se excluye el tráfico propio por la fuente ganadora. Visita `paid` sin `utm_content` ⇒ `null` (no hereda el del primer origen); sin `utm_source` válido no gana. Cambia el reparto, nunca qué pedidos tienen origen.
  - **Aplica a** b1 (ganadora por visita: prefijo «visita · »), b2, b3, g1, `paid-orders` y sus deltas, avisos, panel, exports, `aggregates`, weekly-excel y correo. **No cambia:** f3 (cubetas por dato guardado, no por atribución), tablas GA4/Search Console, envíos a GA4/Meta ni b5/b6.
- **Población** = g1: `settledAt` en el periodo, estado `settled|refunded|chargeback`, origen efectivo con medium `paid`, sin tráfico propio. `collectedCents` = Σ`totalCents` (envío y comisión incluidos; no resta reembolsos). `totals` = g1 exacto.
- `utmContent`: revalidado con `parseFirstUtm` (`[a-z0-9._-]{1,64}`); ausente o inválido ⇒ `null`. Orden: pedidos desc, clave asc, `null` al final. Sin filas ⇒ `[]`.
- **Dato personal en `utm_content`:** quitando `._-`, racha de 10-14 dígitos (teléfono) o CURP completa ⇒ clave fija `(oculto)` (suma pedidos y MX$; `totals` igual). Mismo helper en la clave de b3 y en `paidByPiece`.
- Tipo propio: no usa `CellPrivacy` ni `ExactPrivacy`; no entra en `aggregates`, `panel`, exports ni correo.
- **Anti-despeje** (`small_cells`): CONOCIDAS al planificar solo g1, b2 «Promoción» (≡ `totals`) y b3 solo-paid. b1 `fuente / paid` es celda normal (<5 ⇒ oculta, incógnita, puede ser tapadera). b3 mixta con `0 < total − paid < 5` se oculta.

#### §MKT.H · Accesorios y mazos ⇒ `DECISIONES.md` §MOVIDOS-CONTRATO

#### §MKT.I · `aggregates?pantalla=a|f&day=` (día CDMX cerrado, lista blanca) ⇒ `API_CONTRACT_MKT_DIA.md`

### measurement
- POST `/admin/measurement/meta-test-event` · admin
- POST `/measurement/banner-response` · público

### orders
- GET `/admin/orders` · staff
- GET `/admin/orders/:id` · staff · `failureReason` ⇒ API_CONTRACT_PEDIDOS_FALLIDOS.md
- POST `/admin/orders/:id/tracking-link` · staff
- POST `/admin/orders/:id/chargeback-inventory` · staff
- POST `/admin/orders/:id/refund` · staff 💰
- POST `/admin/orders/:id/items/:orderItemId/refund-delivered` · staff 💰
- POST `/admin/orders/:id/accessory-lines/:lineId/refund-delivered` · staff 💰
- POST `/admin/orders/:id/shipped-refund-reason` · staff 💰
- POST `/admin/orders/:id/reclaim-vault` · admin
- POST `/checkout/guest/quote` · público
- GET `/checkout/shipping-rule` · público (umbral + `v3Enabled`) · POST `/checkout/shipping-quote` · público · `{cp, items[]}` ⇒ `{quoteId, shippingFeeCents, service, etaDays, expiresAt}`; `guest/quote`/`session` reciben `shippingQuoteId` (vencido ⇒ 409 `SHIPPING_QUOTE_STALE`); 404 apagado; 503 `SHIPPING_QUOTE_UNAVAILABLE`
- POST `/checkout/guest/session` · público
- POST `/orders/guest/track` · público
- POST `/orders/guest/resend-link` · público
- POST `/checkout/quote` · cuenta
- POST `/checkout/session` · cuenta · 422 sin dirección (`_BOVEDA_DIRECCION`)
- GET `/orders` · cuenta
- GET `/orders/claimable` · cuenta
- POST `/orders/claim` · cuenta
- GET `/orders/:orderId` · cuenta
- POST `/orders/:orderId/request-invoice` · cuenta
- GET `/support/contact` · público

### payments
- GET `/admin/manual-refunds/withdrawal-delivered/preview` · operador+
- POST `/admin/manual-refunds/withdrawal-delivered` · operador+
- GET `/admin/manual-refunds` · operador+
- GET `/admin/manual-refunds/:id` · operador+
- GET `/admin/manual-refunds/:id/reveal-clabe` · operador+
- POST `/admin/manual-refunds/:id/paid` · operador+
- POST `/admin/manual-refunds/:id/cancel` · operador+
- POST `/admin/manual-refunds/:id/reissue` · operador+
- POST `/admin/refunds/:id/to-manual` · staff 💰
- POST `/admin/refunds/:id/retry` · staff
- GET `/admin/refunds/operator-summary` · admin
- GET `/admin/refunds` · admin
- POST `/webhooks/stripe` · público

### pricing
- GET `/admin/pricing/bounties` · admin
- POST `/admin/pricing/sync` · admin
- GET `/admin/pricing/sync-status` · admin
- GET `/admin/pricing/pending` · admin
- GET `/admin/pricing/review-queue` · admin
- POST `/admin/pricing/review-queue/:id/resolve` · admin ⇒ FRENO_PRECIO · PPT_MEMORIA_TECHO
- PUT `/admin/pricing/variant-controls/:cardId/:finish` · admin
- DELETE `/admin/pricing/variant-controls/:cardId/:finish/bounty` · admin
- GET `/admin/pricing/card/:cardId` · admin
- GET `/admin/pricing/curve` · admin
- PUT `/admin/pricing/curve` · admin · GET·PUT `/admin/pricing/decks-floor` ⇒ `_PISO_DECKS`
- POST `/admin/pricing/curve/preview` · admin
- GET `/admin/pricing/rarities` · admin
- GET `/admin/pricing/sealed-spreads` · admin
- PUT `/admin/pricing/sealed-spreads` · admin
- GET `/admin/fx` · admin
- PUT `/admin/fx` · admin
- PUT `/admin/fx/mode` · admin
- GET `/admin/pricing/sealed/unmapped` · admin
- GET `/admin/pricing/sealed/tcgcsv/groups` · admin
- GET `/admin/pricing/sealed/tcgcsv/groups/:groupId/products` · admin
- PUT `/admin/pricing/sealed/items/:itemId/mapping` · admin

### settings
- GET `/admin/settings` · staff
- PUT `/admin/settings` · staff (`skydropx_origin_snapshot` = dirección de la tienda; `reference` ≤ 70 ⇒ 422; `postalCode` 5 dígitos)
- GET `/admin/settings/iva-transfer` · staff
- GET `/admin/settings/iva-transfer/preview` · staff
- PUT `/admin/settings/iva-transfer` · staff
- GET `/admin/audit-log` · staff (query `action`). `PUT /admin/settings` con `pattern_correction_cap` ⇒ 422.

### shipments
- GET `/admin/shipments` · staff · **§ENVIOS-ARCHIVO**: `?view=active|archived|all` (`active` = `solicitado,picking,guia,enviado`; `archived` = `entregado,cancelado`; ausente = `active`). `status` explícito manda; `q`/`folio`/`userId`/`alert=true`/`labelSource` ⇒ `all` salvo `view` explícito. Orden `requestedAt desc, id desc`
- GET `/admin/shipments/picking-list/summary` · staff
- GET `/admin/shipments/picking-list` · staff
- GET `/admin/shipments/departure` · staff
- POST `/admin/shipments/departed` · staff
- POST `/admin/shipments/:id/refresh-tracking` · staff
- GET `/admin/shipments/:id/label.pdf` · staff
- GET `/admin/shipments/:id` · staff
- PATCH `/admin/shipments/:id/prep-items/:shipmentItemId` · staff
- PATCH `/admin/shipments/:id/prep-accessory-lines/:lineId` · staff
- POST `/admin/shipments/:id/prepared` · staff
- DELETE `/admin/shipments/:id/prepared` · staff
- PUT `/admin/shipments/:id/address` · staff
- POST `/admin/shipments/:id/quote` · staff
- GET `/admin/shipments/:id/quote` · staff
- POST `/admin/shipments/:id/label` · staff
- POST `/admin/shipments/:id/label/cancel` · staff
- POST `/admin/shipments/:id/label/release` · admin 💰
- PATCH `/admin/shipments/:id/status` · staff
- POST `/admin/shipments/:id/tracking` · staff
- POST `/admin/shipments/:id/delivered-in-person` · staff 💰 · 409 si no preparado o con guía (§PERSONA) · retiro: `withdrawn` en `enviado` (§RETIRO-SALIDA)
- POST `/admin/buylist/:id/inbound-shipment` · staff
- GET `/buylist/requests/:id/label.pdf` · cuenta
- POST `/shipments/quote` · cuenta
- POST `/shipments` · cuenta
- GET `/shipments` · cuenta
- GET `/shipments/:id` · cuenta

### shipping-provider
- GET `/geo/postal-codes/:cp` · público

### spend-alerts
- GET `/admin/spend-alerts` · staff
- GET `/admin/spend-alerts/summary` · staff
- GET `/admin/spend-alerts/:id` · staff
- POST `/admin/spend-alerts/seen` · staff

### uploads
- POST `/uploads/kyc-ine` · cuenta · multipart `file` ⇒ `API_CONTRACT_SUBIDA_INE.md` (sustituye `/uploads/presign`)

### users
- PATCH `/users/me/email` · customer
- GET `/me/pendings` · cuenta
- GET `/users/me` · cuenta
- POST `/users/me/lock-notice/dismiss` · cuenta
- PATCH `/users/me` · cuenta
- GET `/users/me/addresses` · cuenta
- POST `/users/me/addresses` · cuenta
- PATCH `/users/me/addresses/:id` · cuenta
- DELETE `/users/me/addresses/:id` · cuenta
- GET `/users/me/billing-profile` · cuenta
- PUT `/users/me/billing-profile` · cuenta
- GET `/users/me/kyc` · cuenta
- PUT `/users/me/kyc` · cuenta

### vault
- GET `/admin/replacement-cases` · staff
- GET `/admin/replacement-cases/:id` · staff
- GET `/admin/replacement-cases/:id/refund-preview` · admin
- POST `/admin/replacement-cases/:id/replace` · staff
- POST `/admin/replacement-cases/:id/refund` · staff 💰
- POST `/admin/replacement-cases/:id/void` · staff 💰
- GET `/admin/vaults` · GET `/admin/vaults/:userId/master-sets` · GET `/admin/vaults/:userId/master-sets/:setId` · GET `/admin/vaults/:userId/sealed` · GET `/admin/vaults/:userId/physical-inventory` — todos staff
- PATCH `/admin/vault-placements/:placementId/prep-items/:placementItemId` · POST `/admin/vault-placements/:placementId/prepared` · DELETE `/admin/vault-placements/:placementId/prepared` · POST `/admin/vault-placements/:placementId/confirm` — todos staff
- GET `/vault/holdings` · GET `/vault/portfolio/history` · GET `/vault/master-sets` · GET `/vault/master-sets/:setId` · GET `/vault/sealed` · GET `/vault/holdings/:inventoryItemId` — todos cuenta
- Detalle de carta: `API_CONTRACT_BOVEDA_DETALLE.md`; `_BOVEDA_WA_ACC`(`_2`), `_BOVEDA_LAK`

### wishlist
- GET `/wishlist` · GET `/wishlist/preview` · POST `/wishlist` · PATCH `/wishlist/:id` · DELETE `/wishlist/:id` · PUT `/wishlist/alerts` — todos cuenta
- POST `/wishlist/mail-actions` · público
- GET `/admin/reports/wishlist-demand` · GET `/admin/reports/wishlist-demand/export.csv` — admin ⇒ API_CONTRACT_DEMANDA.md
- **Siempre activa (ARCH §5.14).** Sin `wishlistEnabled` (PUT con ella ⇒ 422) ni `404 FEATURE_DISABLED`.

## §SURTIDO · `GET /accessories/suggestions?exclude=&seed=` (sustituye el orden de §AC.3)
- `200 {items: AccessoryCardDTO[]}`, máx. `accessory_suggestion_count` (3; 0..6; 0 ⇒ `[]`); el front topa en 3. `Cache-Control: public, max-age=60`. `exclude` sin cambio.
- `seed?`: entero decimal 0..2147483647; ausente o vacío ⇒ al azar; otra cosa (o repetido) ⇒ `400 VALIDATION_ERROR` `details.field='seed'`.
- Candidatos: `active ∧ disponible > 0 ∧ category ≠ energy ∧ id ∉ exclude`.
- Función pura de (seed, candidatos, N). Categorías ordenadas por `SHA-256("seed:category")`; dentro de cada una, los `suggested` y luego el resto, cada grupo por `SHA-256("seed:id")`. Se reparte por vueltas: uno por categoría; otra vuelta solo si faltan para N. `items` sale en ese orden. Ventas no influyen.
- Front: una `seed` al azar por visita al checkout (ni cambiar destino ni iniciar sesión la regeneran), parte de la clave de caché.
- Con sesión también se muestra; lo agregado va en `accessoryLines` (bóveda, `_BOVEDA_WA_ACC` §2.1).

## §DYN.7 DYN-D1 · Meta de velocidad de la portada en celular (prórroga: pase del arquitecto 2027-01-01)
- Dueño 2027-01-01 (`HECHOS.md`, «Sí, prórroga al 31 de marzo»). La meta 936 en celular (LCP ≤ 2.5 s) sigue en **solo reporte hasta el 2027-03-31 inclusive**; `home-perf-mobile-goal-expiry` es **rojo desde el 2027-04-01** (`FECHA_LIMITE="2027-04-01"`) si celular sigue en trinquete.
- Trinquete, umbrales y portada (opción A) **sin cambio**; `mobile-ratchet.json` no se toca y este pase **no** autoriza subirlo.
- Antes de caducar, el orquestador vuelve a preguntar al dueño con una medición nueva (opción B con su número). Otra prórroga exige otro sí en `HECHOS.md` y otro pase. Detalle original (v1.114.2): `docs/archive/API_CONTRACT.md` §DYN.7.

## 2. Alta rápida y cajón del binder ⇒ `DECISIONES.md` §MOVIDOS-CONTRATO

## 3-6. D9, PSA-ACABADO, PROMOS-MASTERSET y AUTO ⇒ `DECISIONES.md` §MOVIDOS-CONTRATO
Aparte: mesa `API_CONTRACT_BUYLIST_MESA.md`; celular `_CELULAR`, `_CONTACTO`; `_FICHA_CLIENTE`; flujo `_BUYLIST_FLUJO`; `_MARKETPLACE`; `_REPORTES`; `_REPORTES_A` (`/admin/reports/*`); `_FOTO` (`/admin/photo/*`); `_FOTO_STOCK` (existencias, topes); `visitOrigin` `_ORIGEN`, `_BITACORA`, `_M5_VIVAS`, `_FOLIO_FICHA` (prefijo `API_CONTRACT`).
