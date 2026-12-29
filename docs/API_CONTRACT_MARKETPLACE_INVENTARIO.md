# API_CONTRACT_MARKETPLACE_INVENTARIO · Qué tocar para que nada quede parcial (§MARKETPLACE-PROV; 2026-12-19)

Solo documento; **no se construye** («Todavía no arranques»). Citas contrastadas con `production` `ed883393` (2026-12-28). L1..L8 = `API_CONTRACT_MARKETPLACE_LOTES.md`; **L9 = vitrina (§5)**. `HUECO` = no caía en ningún lote; aquí queda asignado. **Cierre:** un lote no se publica si le falta algo de su fila en §3.

## 1. Decisión técnica previa: dónde vive la pieza del proveedor
| | (a) `MarketListing` aparte + `OrderItem.inventoryItemId` nullable + `marketListingId` | (b) `InventoryItem` sombra, `OwnerType=supplier` |
|---|---|---|
| Dinero | Venta de tercero sin costo ni stock: no entra al COGS por accidente | Lector sin filtro de dueño mezcla pieza ajena con propia (inventario, P&L) **sin error visible** |
| Lectores | El tipo pasa a `InventoryItem \| null`: **el compilador marca** cada uno (`\.inventoryItem\b` en `backend/src`: 261 líneas, 76 ficheros; cuántas de `OrderItem`: NO MEDIDO) | Los filtros `platform` excluyen; los demás fallan en silencio |
**Elegida: (a).** El fallo más caro es mezclar GMV ajeno con ingreso propio o vender dos veces; (a) lo vuelve error de compilación y de prueba, y la reserva es propia (`UPDATE … WHERE status='live'`), no la de stock propio (`reservation.ts:34-45`). Candado: `CHECK` en `OrderItem` (una sola de las dos FK) y `MarketSale.listingId` único.
**Pruebas de contrato (L4):** (1) 20 compras simultáneas de una pieza ⇒ 1 gana, 19 reciben 409 `LISTING_NOT_AVAILABLE`; (2) censo en CI de lectores de `orderItem.inventoryItem`, cada uno con caso de tercero; (3) venta de tercero ⇒ COGS e inventario intactos, ingreso propio = comisión; (4) DTOs de cliente sin `supplierId`; `seller` solo con vitrina activa; (5) A contra B ⇒ 404.

## 2. Inventario por área
| Área | Qué tocar | Lote | Riesgo si se olvida |
|---|---|---|---|
| orders | Rama de tercero en checkout e invitado (`orders.service.ts:1038-1098,1858`, `guest-checkout.service.ts:752`), un envío por origen, 409 `MARKET_SALES_OFF`; congelar en `OrderItem` versión, patrón e idioma (`schema.prisma:1907-1916`); sin recoger en Lak ni SPEI según §7-15/16 | L4 | Doble venta; cobro con dial apagado |
| payments | Sin destino `vault` para tercero (`settle-line.ts:75,309-325`); reembolso devuelve la pieza al proveedor (`refunds/full-refund.service.ts:379,507-515`); libro `held/release/clawback`; webhooks Stripe al libro (`payments.service.ts:211-275`) | L4 libro, L5 reembolso | Pieza ajena en bóveda; se paga lo reembolsado |
| **HUECO** contracargo | Ningún contrato lo trata (hoy informativo en reportes, DECISIONES:603). Propuesta: §7-6 | L5 regla, L6 cobro | Pérdida sin dueño |
| pricing | **Precio libre (HECHOS:585):** el motor ya no fija el precio de tercero; solo se **lee** la referencia de mercado (`PriceReference`) para mostrarla y avisar. `ListingPrice` no se crea para tercero (su alcance es `ownerType='platform'`, `listing-price.service.ts:112-126`); tampoco los pisos de curva y de decks. La referencia sigue «Precios con evidencia» (contrato §1b). Cuentas, mínimos y confirmación en contrato §1b | L2 | Motor que reprecie piezas ajenas; vendedor sin referencia |
| shipments | `kind` directo; remitente opción A (`skydropx.adapter.ts:82,136-177`); fuera de «por preparar» (`shipment-prep.service.ts:187-188`); cotizar por origen (`shipping-quote/shipping-quote.service.ts:176,233`; el cobro por CP está apagado, HECHOS:588, así que hoy es tarifa fija por paquete, §7-17); guía al libro del proveedor y contra el tope de gasto de la tienda (`spend-control.ts:21-45`); «entregado» por rastreo (`carrier-status.service.ts:301-304`) | L4, L5 | Remitente equivocado; el equipo empaca pieza ajena |
| **HUECO** seguro sin tope | HECHOS:348: asegurar al tope (`shipping_insurance_cap_cents`), no bloquear; hoy 409 (`label-quote.service.ts:221-231`) | L5 | Guía imposible sobre MX$10,000 |
| disputes, vault, catalog | `MarketDispute` aparte; reposición excluye tercero (`replacement-case.service.ts:270,458`); `live` en catálogo (`catalog.service.ts:776`); **feed Merchant Center los excluye** (`merchant-feed.service.ts:24`) | L4-L5 | Tienda recompra pieza ajena; Google sin aval fiscal |
| **HUECO** wishlist, cupones | Aviso al pasar a `live` sin proveedor (`wishlist-pieces.ts:6,34`) L8; cupones (`discount-lines.ts:51-59`): default no aplican (§7-5) L4 | L4, L8 | Cliente no se entera; descuento sin dueño |
| auth, supply, uploads | `/supplier/market/*`, 404 entre proveedores (`roles.guard.ts:16-30`); no reusar `SupplyCondition`; **HUECO** subidas: `supplier` no puede llamar `/uploads` (`uploads.controller.ts:24`) ⇒ `/supplier/market/uploads` L2 | L1, L2 | Un proveedor ve a otro; no sube fotos |
| **HUECO** KYC | `canSell`+`KycProfile` (DECISIONES:650) sin lote; KYC es manual. **(D, dueño 2026-12-28)** sin KYC ni INE al alta, solo CLABE y titular; INE al comprarle: §7-18, abierta | L1 | Lista de pendientes |
| buylist | columna nueva `SellRequest.source='marketplace_offer'` (`schema.prisma:2646`); envío 0, topes e INE (contrato §2, §7-18/19); **HUECO** oferta automática (HECHOS:348, F1) | L7 ampliado | Proveedor recibe menos de lo ofrecido u oferta imposible sobre MX$3,000 |
| publicado después del diseño | Binder con versiones, alta por lote, decks («Agregar de jalón» y piso), Destacadas, «Proveedores» de mayoreo, conector de lectura (`lectura-mcp.ts:49-95`), bounties: **todos siguen siendo solo inventario propio**; prueba con caso de tercero en L4 | L4 | Pieza ajena contada o mostrada como propia |
| modelos, jobs | 13 modelos nuevos (`MarketListing`, `MarketSale`, libro, `SupplierPayout`, `MarketOffer`, etc.) + **L9 `SupplierBrand`**; 8 jobs `market-*` en el lote de su función. Deben ignorar tercero: `order-reservation-sweep`, `listing-price-formula`, `vault-orphan-repair`, `supply-suggest`, `spend-watch` | por lote | Falsos positivos, libro desfasado |
| **HUECO** CSV | `admin.controller.ts:603,648,696` con columnas de tercero y trío; CSV SPEI nuevo | L4, L6 | CSV mezclado |
| pantallas cliente | Ficha con galería de slab (`CardDetailView.tsx:551-683`), carrito (`lib/cart.ts:37-41`), checkout sin bóveda, Lak ni SPEI (`GuestCheckoutView.tsx:197-199,389-395`), pedido y rastreo con varios envíos (el cliente hoy recibe UN `shipment`, `OrderDetailView.tsx:57-60`), **reclamo del cliente (no existe)**, textos de home (`es.json:270`) | **HUECO** L4 compra, L5 pedido y reclamo | «Bóveda» en pieza que no va |
| admin y panel | Bandeja de 7 colas, M3 filtro de origen, M4 excluir, M6 rol, M10 diales, invitar con comisión (`SuppliersTab.tsx:31`); panel del proveedor: pestañas fijas (`SupplierShell.tsx:12-16`) ⇒ por `marketEnabled`; «Cómo trabajamos» vigente (HECHOS:349, **HUECO**) | L1-L7 | Dueño ciego; panel parcial |
| **HUECO** infra | Cifrado de CLABE: ya existe (`PII_ENCRYPTION_KEY`, `.env.example:286`), se reusa; throttle de rutas públicas y subidas (`actor-throttler.guard.ts`); CSP y CORS no cambian con un solo origen | L1-L4 | Secreto sin gestión; abuso |
| **HUECO** reportes | Separar tercero **en L4**, antes de que exista una venta: P&L (`pnl-core.ts:409,437`, `pnl-lines.ts:157-186`), analítica (`sales-analytics.service.ts:304-336`), MCP (`lectura-mcp.ts:49-95`), inventario (`admin.service.ts:1971`); bloque `marketplace` (`reports-finance.service.ts:214`) y trío en L6 | L4, L6 | P&L que mezcla (riesgo más caro) |
| **HUECO** pruebas | Proveedores A y B en `seed.ts`, `seed-e2e.ts`, `e2e-fixtures.ts` (hoy ninguno); e2e de `/proveedores` (ninguno); suites `pnl-*`, `payments.settle-*`, `sales-analytics.*` con caso de tercero; `checkout*.spec` se romperá | L1, cada lote, L6 ensayo | Verde falso |
| **HUECO** textos | Términos del cliente (`terminos/page.tsx:39-61`), privacidad §5 (`privacidad.es.ts:213-218`; `legal-gate.test.ts:118`), FAQ v9 (`faq.es.ts:72,81,216`) ⇒ v10; `como-funciona` (NO MEDIDO); términos del proveedor (no existen) | L1 proveedor, L4 borrador cliente, final antes de L6 | «Bóveda» y «revisada en mano» de pieza ajena |

## 3. Cierre por lote (todo es obligatorio para publicar)
| Lote | Pantalla | Correo | Texto | Reporte | Prueba |
|---|---|---|---|---|---|
| L1 | Aceptar, panel vacío, invitar, M6, M10 | Invitación, re-aceptar, CLABE | Términos proveedor | Auditoría | LOTES §3, semilla A/B |
| L2 | Mis piezas, cuarentena | Aprobada/rechazada | «Solo NM» (HECHOS:345) | — | NM, cert, subida |
| L3 | Bandeja, tablero | Sección en el resumen de las 8:00 | — | Tablero | Colas vacías |
| L4 | Ficha, carrito, checkout, M3, M4 | Pedido sin proveedor | FAQ v10, privacidad, términos | P&L, analítica, MCP, CSV | 5 de §1 |
| L5 | Ventas, reclamo, rastreo, Faltas | Venta, guía, cancelación, reclamo, falta; cliente: paquetes, reembolso | Reclamo 7 d, riesgo > 10k | Reembolsos | Plazos, contracargo |
| L6 | Pagos, SPEI | Lote pagado | Finales | `marketplace`, CSV SPEI | Ensayo con mocks |
| L7 | Ofertas | Oferta nueva, vendida, retirada, aceptada, sin envío, pagada (la vencida va solo en panel; catálogo completo en `…_PANEL.md`) | Opcional | Buylist | Cooldown, tope |
| L8 | Demanda, evento | Evento | Pack | — | N ≥ 5 |
L9 (vitrina): pantalla, texto y prueba en §5.
Además (dueño 2026-12-28): suspender y eliminar cierran por lote según contrato §4b; fotos (§6c) y guía de regreso (§5b) en L5-L6; un envío por tienda (§6d, PANEL §5) en L4-L5.

## 4. Flujo del proveedor invitado
| # | Paso | Proveedor ve | Cliente ve | Dueño | Dinero |
|---|---|---|---|---|---|
| 1 | Invitación | Correo con su comisión (default 10 %, mínimo 7.4 % con los diales propuestos) y términos; enlace 14 días | — | **Único acto humano** | — |
| 2 | Activar | Contraseña, términos, CLABE y titular validados; cambio de CLABE: 72 h de espera y aviso al correo anterior | — | — | — |
| 3 | Subir pieza | Carta suelta **solo NM** o slab con cert único y 2 fotos; **fija su precio público** y ve al instante comisión, «Tú recibes» y el precio de mercado de referencia (contrato §1b) | — | — | — |
| 4 | Cuarentena y publicada | Aprobada sola; dudosa **por algo que no es el precio** (cert repetido, fotos, NM) ⇒ «en revisión» con motivo (a 7 días se rechaza sola). Precio muy lejos del mercado: solo pide confirmar, no frena; luego «en vivo» | Producto de TCG HUNT, «Sale en ≤ N días»; menor precio primero, empate lo propio | Ve en su tablero quién publica bajo la tienda | Precio = el del vendedor; no hay precio de motor |
| 5 | Venta | «Venta por enviar» sin datos del cliente; 12 h para confirmar | Pedido normal | — | Stripe cobra; libro `held` |
| 6 | Guía y envío | Etiqueta (remitente TCG HUNT, dirección real del proveedor) y foto del paquete; 2 días hábiles | Guía y rastreo de TCG HUNT | — | Guía la paga el cliente; seguro hasta MX$10,000 |
| 7 | Entrega | 7 días de ventana, luego «liberable» | Puede reclamar con fotos | Solo reclamos dudosos | Retenido, luego `release` |
| 8 | Pago quincenal | Estado de cuenta con trío por venta | — | **Excepción declarada:** días 15 y fin de mes descarga el lote SPEI y marca pagado, solo `super_admin` (DECISIONES:642) | Precio − comisión (el costo de cobro sale de ella) |
**Ramas.** *No confirma (12 h) o no envía (2 días hábiles):* se cancela, se reembolsa sola y es falta (paquetería retrasada no). *Reclamo:* 72 h para responder; sin respuesta ⇒ reembolso y falta; regresa a la tienda con guía nueva (HECHOS:346). *Contracargo:* **HUECO** (§7-6). *Venta por fuera con evidencia:* el dueño suspende o elimina (contrato §4b); la falta sigue. *Faltas:* 3 puntos pausa, 5 retención, 8 baja; caducan a 180 días; contactar al cliente suma 3. *Oferta directa:* 72 h; si acepta, buylist y SPEI al aprobar la revisión; rechazar no castiga. *Compra garantizada:* sin venta tras N días ofrece sola (L7). Correo fallido: cola con reintento. Dato dudoso: se rechaza o va a cuarentena, nunca a lista de pendientes.

## 5. §MARKET-VITRINA · mini sitio del proveedor (**decidido A+B**, dueño 2026-12-19, HECHOS última fila)
Modifica HECHOS:342 y DECISIONES:561 solo para proveedores con vitrina. **Opcional por proveedor** (a confirmar). No cambia: datos del cliente ocultos, cobro, garantía, guía y correos con TCG HUNT.
- **A:** vitrina `/es/t/<slug>` con tema acotado, franja fija «Compra protegida por TCG HUNT», pie con razón social; mismo origen (carrito `lib/cart.ts:110`, sesión, CSP, CORS).
- **B:** `seller{displayName, slug}` en el DTO del catálogo y la ficha **solo con vitrina activa** (enlaza a ella); nunca `supplierId`. Sin vitrina: marca blanca, sale como «TCG HUNT» (contrato §6d). Con ella, el nombre agrupa el paquete en carrito, pedido, rastreo y correos. Dominio propio descartado.
- **Comisión (a confirmar):** con vitrina activa, **11.5 % (1150 bps) sustituye** la comisión por proveedor en todas sus ventas (no solo las del enlace; `viaSlug` solo mide). Piso 740: 1150 ≥ 740, sin conflicto; si `cardCostBps` sube y el piso supera 1150, el servidor eleva a ese piso (nunca vende bajo margen mínimo). Al apagarla, las ventas **nuevas** vuelven a su comisión normal; las ya creadas conservan la suya (congelada en `MarketSale`). Apagar por falta grave o 3 reportes también aplica solo.
- **Indexación (a confirmar):** nace `noindex`; pasa a indexable sola con ≥ 5 piezas live y 0 reportes. B no entra al feed de Google.
- **Fiscal:** el cliente ve quién vende ⇒ pregunta para el contador (DECISIONES:641). **Venta por fuera:** la marca ayuda a encontrarlo; se mitiga sin contacto ni enlaces en la vitrina, 3 puntos por contactar al cliente y, con evidencia, suspensión o baja por el dueño (contrato §4b); no se cierra del todo.

**A en detalle.** Ruta `[locale]/(merchant-site)/t/[slug]` con layout propio (`(storefront)/layout.tsx:28-41` fija cabecera y pie de TCG HUNT; precedente `card-show/layout.tsx`). `SupplierBrand{supplierId, slug, displayName, tagline ≤ 140, logoUrl, coverUrl, coverPosition, styleKey, accentHex, fontKey}`. API: `GET /market/vitrina/:slug` ⇒ `VitrinaDTO` (sin `supplierId`) y `…/listings`; `GET/PUT /supplier/market/brand` (+ logo); `POST …/report` (anónimo, con throttle).
- **Reutiliza:** variables CSS (`globals.css:14`: `--color-accent`, `--color-ink`, `--color-bg` en un contenedor), `CatalogTile`, `GradedCertChip`, `PriceTag`, carrito y checkout. **Crea:** ruta, `SupplierBrand`, pestaña «Mi vitrina», ficha ligera, subida de logo y foto de encabezado (abajo; `PhotoUploader` es solo INE y accesorios), metadata propia (`[locale]/layout.tsx:128-134`).
- **Obstáculos medidos:** logo con colores fijos (`LogoTcgHunt.tsx:39-42`) ⇒ usa el suyo; 37 hex fijos en 13 ficheros no se tocan, el tema mueve 3 variables; fuentes literales (`[locale]/layout.tsx:37-103`) ⇒ lista fija; optimizador de imágenes cerrado (`image-optimizer-hosts.mjs:22-36`) ⇒ `<img>` crudo (CSP permite `https:`, `csp.ts:151`); `localePrefix:'always'` (`routing.ts:9`).- **AUTO:** el color se oscurece solo hasta contraste AA (4.5:1); texto corto sin URL, teléfono, correo ni @usuario (se rechaza al guardar); logo raster ≤ 512 KB, sin SVG; nombre contra lista reservada («TCG HUNT», PSA…); 3 reportes distintos ⇒ vuelve sola al tema neutro y queda como evidencia de falta.
**Estilos y foto de encabezado** (dueño 2026-12-28: «Dales mas estilos no ? y que puedna subir foto para un header tipo»; los números de abajo son default del arquitecto).
- **Estilos:** `SupplierBrand` suma `styleKey`, lista cerrada de **20** (dueño 2026-12-28: «generales mas estilos porfa alrededor de 20»): `noc` Nocturna (default), `gal` Galería, `foil` Foil, `carp` Carpeta, `cartel` Cartel 90, `barrio` Aparador, `neon` Neón, `lujo` Negro y oro, `pizarra` Pizarrón, `min` Minimal, `acua` Acuarela, `diario` Periódico, `comic` Cómic, `plano` Plano, `arc` Arcade, `term` Terminal, `vhs` Videocasete, `sticker` Estampas, `picado` Papel picado y `dojo` Dojo (maqueta `recorrido.html#estilos`, en 5 familias). Otro valor ⇒ `400 VALIDATION_ERROR {field:'styleKey', allowed}`. Van en el código: un estilo nuevo llega por despliegue.
- **Foto:** opcional; sin ella, el encabezado propio del estilo. `PUT /supplier/market/brand/cover` (multipart, campo `file`) y `DELETE …/cover`; `coverPosition` `top|center|bottom` (default `center`) va en `PUT …/brand` y el front recorta con él, sin volver a subir. `coverUrl` la arma el servidor (el `PUT` no la acepta).
- **Validación:** solo PNG/JPG reales por firma **y** decodificador; ≤ 4 MB; ≥ 1200 × 400 px ya orientada; ≤ 40 MP. Se recodifica a WebP (cabe en 1600 px) sin metadatos (EXIF/GPS). Si no cumple ⇒ `400 VALIDATION_ERROR {field:'file', reason}` y queda la anterior. Throttle: 10 subidas por hora.
- **Reutiliza** el patrón de Card Show (no el presign de R2: ahí el archivo no se reprocesa): multer en memoria (`card-show-eventos.controller.ts:32-36`), firma (`accessory-photo.ts:34-39`, aquí sin WebP), recodificado (`card-show-image.util.ts:28-44`), bytes en tabla con clave aleatoria como `CardShowImage` (`schema.prisma:4493`; aquí `SupplierBrandImage`) y reemplazo en una transacción (`card-show-page.service.ts:143-149`). Se sirve en `GET /market/vitrina/images/:key` con las cabeceras de `card-show-public.controller.ts:78` (caché 5 min: lo retirado desaparece en ese plazo). El logo usa la misma vía, con su tope de 512 KB.
- **Reemplazo y borrado:** la anterior se borra en la misma transacción. Con ≥ 1 reporte se conserva 180 días como evidencia, sin servirse; la purga un job diario `market-vitrina-purge` (si falla, lo hace la corrida siguiente).
- **3 reportes (automático):** tema neutro = estilo, color, letra, logo y foto propios dejan de mostrarse; foto y logo quedan de evidencia. El vendedor sale solo subiendo imágenes nuevas (las reportadas, idénticas, se rechazan) o quitándolas; si reincide en 180 días, sigue neutro 180 días.
- **El dueño puede quitar la foto** (`DELETE /admin/market/vitrina/:supplierId/cover`, `super_admin`, auditado, con aviso E38). Es atajo, no paso obligatorio.
- **Límite:** que la foto no traiga teléfono, redes, QR ni enlaces **no se comprueba solo**. Queda prohibido en los términos y lo frenan los reportes y el dueño; entretanto la foto es visible.
- **Prueba:** estilo inválido; WebP/SVG/renombrado, > 4 MB y chica ⇒ 400; salida sin EXIF; reemplazo y borrado; 3 reportes ⇒ la imagen deja de servirse; **contraste AA (≥ 4.5:1) del texto en cada uno de los 20 estilos**, recorriendo la lista del código (con color propio extremo y con foto de encabezado; un estilo sin caso ⇒ rojo).

**Lote:** **L9**, tras L6; depende de L4 y de `marketSalesEnabled`. Qué más muestra B: LOTES tras la tabla. Reescribir FAQ y términos.

## 6. Incoherencias
| Incoherencia | Estado |
|---|---|
| Mínimo MX$1,500 (DECISIONES:547,607) vs sueltas NM baratas | **Al dueño** (§7-4) |
| `PENDIENTES.md:272` SPEI-STRIPE sigue listado; ya existe (`stripe.service.ts:416,478`) | **Orquestador** (fila suya) |
## 7. Preguntas al dueño (lista única; si no contestas rige el default)
Ya contestado, no se repregunta: ~~1. mini sitio~~ (A+B) · ~~2. comisión con página~~ (11.5 %) · ~~precio libre, incluso más barato que la tienda~~ · ~~textos sin «revisamos»~~ · ~~más estilos y foto de encabezado en el mini sitio~~ (sí; §5; dueño 2026-12-28) · ~~cuántos estilos~~ (alrededor de 20; §5; dueño 2026-12-28) · ~~qué se ve en «Marketplace»~~ (todo, con tu inventario y la marca blanca; contrato §6e; dueño 2026-12-28) · ~~banner a juego con el estilo del vendedor~~ · ~~bandeja de avisos~~ (pedida) · tandas del 2026-11-22 (HECHOS:339-349: invitación, envío directo, guía que paga el cliente, quincena, seguro, faltas) · ~~10a bandeja~~ (solo avisos, sin chat; dueño 2026-12-28) · ~~7 INE al alta~~ (no: solo CLABE con titular; dueño 2026-12-28) · ~~27 colchón de la última quincena~~ (**NO**, «No retener el dinero»; contrato §5; dueño 2026-12-28) · ~~28 guía de regreso~~ (el default: el vendedor si procede, la tienda si no; §5b; dueño 2026-12-28) · suspender y eliminar vendedor, fotos de evidencia y un envío por tienda (contrato §4b, §6c, §6d; dueño 2026-12-28) · ~~29 y 2b nombre del vendedor~~ (solo quien paga mini sitio; dueño 2026-12-28: «Solo de las que pagan mini sitio las demas son white label»; lectura del orquestador: los demás salen como «TCG HUNT», contrato §6d).
**L1** = **Sí**: se necesita antes de construir la primera publicación. «no (Ln)»: espera a ese lote.

| # | Pregunta | Default recomendado | L1 |
|---|---|---|---|
| 0 | ¿Arranco la primera publicación (alta e invitación) y después los pasos sin dinero? | Sí, con la venta apagada | **Sí** |
| 10b | ¿El vendedor puede apagar correos? | Solo el resumen diario; no los de plazos, dinero o seguridad | no (L1, va con default) |
| 10c | ¿A qué hora le llega su resumen diario? | 9:00 de México, solo si hay algo sin leer | no (L1, dial) |
| 23 | ¿Quiénes son los 15 o más vendedores y con qué comisión cada uno? | 10 % sugerido (mínimo 7.4 %); tú la cambias al invitar | no (L1, se usa al invitar) |
| 24 | ¿Los vendedores reales suben piezas antes de poder vender? | Sí, en cuanto el abogado dé los términos; antes solo personas de prueba | no (L2) |
| 4 | ¿Precio mínimo de una pieza? | Gradeadas MX$1,500; sueltas MX$150; sin máximo | no (L2) |
| 9a | Precio a menos de la mitad o más del doble del mercado (o sin mercado): ¿solo le pedimos confirmar? | Sí, nunca se bloquea | no (L2) |
| 9d | ¿Máximo 3 cambios de precio por pieza al día, ninguno si un cliente la está pagando? | Sí | no (L2) |
| 21 | ¿Aceptamos cartas en español de los vendedores? | No al inicio; solo inglés, con todas sus versiones (patrones y liga) | no (L2) |
| 22 | ¿El vendedor carga por lote, como tu alta por lote, o una por una? | Una por una al inicio; lote después | no (L2) |
| 9c | Misma carta tuya y de vendedor: ¿cuál se ve primero? | La más barata; empate, la tuya | no (L4) |
| 5 | ¿Tus cupones aplican a piezas de vendedor? | No | no (L4) |
| 12 | ¿Las piezas de vendedor salen en «Destacadas» de tu portada? | No al inicio | no (L4) |
| 13 | Tu portada dice «verificadas y con condición garantizada»: ¿qué dice cuando haya piezas de vendedores? | Quitar «verificadas» y dejar «condición garantizada» | no (L4) |
| 15 | ¿Se puede pagar por transferencia un carrito con piezas de vendedor? (las devoluciones por transferencia no salen solas) | No: solo tarjeta | no (L4) |
| 16 | ¿Se puede «recoger en Lak» un carrito con piezas de vendedor? (salen directo del vendedor) | No: ese carrito solo con envío | no (L4) |
| 17 | ¿Aplica el envío gratis desde MX$4,000 a los paquetes de vendedor? | No: cada paquete de vendedor lo paga el cliente (aunque diga «TCG HUNT»); el gratis cuenta solo lo que sale de tu tienda | no (L4) |
| 25 | ¿Qué teléfono va en la guía, el del cliente o el de la tienda? | El del cliente; lo confirmas al ver una guía real | no (L5) |
| 20 | Si la paquetería nunca marca «entregado», ¿cuándo se le paga al vendedor? | A los 15 días de enviado, sin reclamo ni aviso de extravío o devolución | no (L5) |
| 6 | Contracargo de una venta ya pagada al vendedor: ¿quién pierde? | El vendedor: se descuenta de su siguiente pago y se pausa hasta saldar | no (L5) |
| 30 | Si un vendedor también es tu tienda de mayoreo, ¿suspenderlo o eliminarlo le quita las dos cosas? | Sí, y la confirmación te lo avisa | no (L1, va con default) |
| 31 | En un reclamo que procede, ¿cuándo se le devuelve el dinero al cliente? | Cuando la paquetería registra la pieza de regreso; si no la entrega en 7 días, se cierra sin reembolso; «no llegó»: al resolver | no (L5) |
| 3 | Compra garantizada: ¿a los cuántos días sin vender le compramos? | 60 días, máximo 100 % del mercado | no (L7) |
| 18 | ¿Las compras a vendedores respetan tus topes de «te compramos» (MX$3,000 por solicitud, MX$10,000 al mes)? | No cuentan para esos topes; INE obligatoria desde MX$3,000 | no (L7) |
| 19 | Si le compras una pieza, ¿el envío a tu tienda lo pagas tú y él recibe limpio lo ofrecido? | Sí | no (L7) |
| 26 | ¿Retoque de fotos, «esto buscan tus clientes» y modo evento salen antes de vender? | Después del paso 3, en los huecos | no (L8) |
| 2a | ¿La página propia es opcional y sus 11.5 % aplican a todas las ventas de ese vendedor? | Sí | no (L9) |
| 2c | ¿Su página aparece en Google solo con 5 o más piezas y sin reportes? | Sí | no (L9) |
| 11 | ¿Por dónde entra el cliente a las tiendas desde tu portada: A, B, C o A + B? | A + B, apuntando a «Tiendas» (con 32 = no: a «Marketplace», más enlace en el menú) | no (L9) |
| 32 | **PROPUESTA, sin confirmar** (tu pregunta: «el boton de comprar y marketplace debriamos de hacerlos uno mismo?»): ¿botón único «Comprar», sin página ni enlace «Marketplace», con filtro por tienda y fila «Tiendas» arriba? (contrato §6e) | Sí; con la venta de vendedores apagada, «Comprar» queda como hoy | no (L9) |
| 14 | ¿Qué frase lleva el sello de quien tiene mini sitio (solo ellos lo llevan): «Vendedor seleccionado por TCG HUNT» o «compra garantizada»? | «Vendedor seleccionado por TCG HUNT» | no (L9) |
| 8 | ¿Cuándo hablas con contador y abogado (facturas, retenciones, términos)? Al abogado, además: ¿la ley de consumo obliga a decirle al cliente que vende un tercero (marca blanca)?, y qué deben decir factura, términos y privacidad (quién recibe las fotos del reclamo) | Queda en Pendientes; la venta no se puede encender sin su visto bueno | no (frena L6) |
