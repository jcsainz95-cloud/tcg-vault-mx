# API_CONTRACT_MARKETPLACE_INVENTARIO · Qué tocar para que nada quede parcial (§MARKETPLACE-PROV; 2026-12-19)

Solo documento; **no se construye** («Todavía no arranques»). Base: barridos de solo lectura de hoy. L1..L8 = `API_CONTRACT_MARKETPLACE_LOTES.md`; **L9 = vitrina (§5)**. `HUECO` = no caía en ningún lote; aquí queda asignado. **Cierre:** un lote no se publica si le falta algo de su fila en §3.

## 1. Decisión técnica previa: dónde vive la pieza del proveedor
| | (a) `MarketListing` aparte + `OrderItem.inventoryItemId` nullable + `marketListingId` | (b) `InventoryItem` sombra, `OwnerType=supplier` |
|---|---|---|
| Dinero | Venta de tercero sin costo ni stock: no entra al COGS por accidente | Lector sin filtro de dueño mezcla pieza ajena con propia (inventario, P&L) **sin error visible** |
| Lectores | El tipo pasa a `InventoryItem \| null`: **el compilador marca** cada uno (`.inventoryItem` x248 en 71 ficheros, Grep de hoy; cuántos de `OrderItem`: NO MEDIDO) | Los filtros `platform` excluyen; los demás fallan en silencio |
**Elegida: (a).** El fallo más caro es mezclar GMV ajeno con ingreso propio o vender dos veces; (a) lo vuelve error de compilación y de prueba, y la reserva es propia (`UPDATE … WHERE status='live'`), no la de stock propio (`reservation.ts:26`). Candado: `CHECK` en `OrderItem` (una sola de las dos FK) y `MarketSale.listingId` único.
**Pruebas de contrato (L4):** (1) 20 compras simultáneas de una pieza ⇒ 1 gana, 19 reciben 409 `LISTING_NOT_AVAILABLE`; (2) censo en CI de lectores de `orderItem.inventoryItem`, cada uno con caso de tercero; (3) venta de tercero ⇒ COGS e inventario intactos, ingreso propio = comisión; (4) DTOs de cliente sin `supplierId`; `seller` solo con vitrina activa; (5) A contra B ⇒ 404.

## 2. Inventario por área
| Área | Qué tocar | Lote | Riesgo si se olvida |
|---|---|---|---|
| orders | Rama de tercero en checkout e invitado (`orders.service.ts:385,1051`, `guest-checkout.service.ts:746`), un envío por origen, 409 `MARKET_SALES_OFF` | L4 | Doble venta; cobro con dial apagado |
| payments | Sin destino `vault` para tercero (`settle-line.ts:64-77`); reembolso devuelve la pieza al proveedor (`full-refund.service.ts:379,515`); libro `held/release/clawback`; webhooks Stripe al libro (`payments.service.ts:227-275`) | L4 libro, L5 reembolso | Pieza ajena en bóveda; se paga lo reembolsado |
| **HUECO** contracargo | Ningún contrato lo trata (DECISIONES:590: informativo). Propuesta: pregunta 6 | L5 regla, L6 cobro | Pérdida sin dueño |
| pricing | **Precio libre (HECHOS:585):** el motor ya no fija el precio de tercero; solo se **lee** la referencia de mercado (`PriceReference`) para mostrarla y avisar. `ListingPrice` no se crea para tercero y `listing-price.service.ts:69,336` y la fórmula lo ignoran. Cuentas, mínimos y confirmación en contrato §1b | L2 | Motor que reprecie piezas ajenas; vendedor sin referencia |
| shipments | `kind` directo; remitente opción A (`skydropx.adapter.ts:119-138`); fuera de «por preparar» (`shipment-prep.service.ts:186`); cotizar por origen (`shipping-quote.service.ts:257`); guía al libro del proveedor (`spend-control.ts:8-15`) | L4, L5 | Remitente equivocado; el equipo empaca pieza ajena |
| **HUECO** seguro sin tope | HECHOS:348: asegurar al escalón máximo, no bloquear (`label-quote.service.ts:220-229`) | L5 | Guía imposible sobre MX$10,000 |
| disputes, vault, catalog | `MarketDispute` aparte; reposición excluye tercero (`replacement-case.service.ts:83`); `live` en catálogo (`catalog.service.ts:773`); **feed Merchant Center los excluye** (`merchant-feed.service.ts:26`) | L4-L5 | Tienda recompra pieza ajena; Google sin aval fiscal |
| **HUECO** wishlist, cupones | Aviso al pasar a `live` sin proveedor (`wishlist-pieces.ts:6`) L8; cupones (`discount-lines.ts:52-58`): default no aplican (pregunta 5) L4 | L4, L8 | Cliente no se entera; descuento sin dueño |
| auth, supply, uploads | `/supplier/market/*`, 404 entre proveedores (`roles.guard.ts:16-30`); no reusar `SupplyCondition`; **HUECO** rol `supplier` en subidas (`uploads.controller.ts:24`) L2 | L1, L2 | Un proveedor ve a otro; no sube fotos |
| **HUECO** KYC | `canSell`+`KycProfile` (DECISIONES:637) sin lote; KYC es manual. Default: sin KYC (pregunta 7) | L1 | Lista de pendientes |
| buylist | `SellRequest.source='marketplace_offer'` (`schema.prisma:2606`); **HUECO** oferta automática (HECHOS:348, F1) | L7 ampliado | Promesa sin construir |
| modelos, jobs | 13 modelos nuevos (`MarketListing`, `MarketSale`, libro, `SupplierPayout`, `MarketOffer`, etc.) + **L9 `SupplierBrand`**; 8 jobs `market-*` en el lote de su función. Deben ignorar tercero: `order-reservation-sweep`, `listing-price-formula`, `vault-orphan-repair`, `supply-suggest`, `spend-watch` | por lote | Falsos positivos, libro desfasado |
| **HUECO** CSV | `admin.controller.ts:603,648` con columnas de tercero y trío; CSV SPEI nuevo | L4, L6 | CSV mezclado |
| pantallas cliente | Ficha con galería de slab (`CardDetailView.tsx:577,678`), carrito (`lib/cart.ts:37`), checkout sin bóveda (`GuestCheckoutView.tsx:383`), pedido y rastreo con varios envíos (`OrderDetailView.tsx:58-60`), **reclamo del cliente (no existe)**, textos de home (`es.json:267`) | **HUECO** L4 compra, L5 pedido y reclamo | «Bóveda» en pieza que no va |
| admin y panel | Bandeja de 7 colas, M3 filtro de origen, M4 excluir, M6 rol, M10 diales, invitar con comisión (`SuppliersTab.tsx:31`); panel del proveedor: pestañas fijas (`SupplierShell.tsx:12-16`) ⇒ por `marketEnabled`; «Cómo trabajamos» vigente (HECHOS:349, **HUECO**) | L1-L7 | Dueño ciego; panel parcial |
| **HUECO** infra | Clave de cifrado de CLABE en `.env.example` y censo (no existe); throttle de rutas públicas y subidas (`actor-throttler.guard.ts`); CSP y CORS no cambian con un solo origen | L1-L4 | Secreto sin gestión; abuso |
| **HUECO** reportes | Separar tercero **en L4**, antes de que exista una venta: P&L (`pnl-core.ts:399,437`), analítica (`sales-analytics.service.ts:303-332`), MCP (`lectura-mcp.ts:48-69`), inventario (`admin.service.ts:1971`); bloque `marketplace` (`reports-finance.service.ts:214`) y trío en L6 | L4, L6 | P&L que mezcla (riesgo más caro) |
| **HUECO** pruebas | Proveedores A y B en `seed.ts`, `seed-e2e.ts`, `e2e-fixtures.ts:547` (hoy ninguno); e2e de `/proveedores` (ninguno); suites `pnl-*`, `payments.settle-*`, `sales-analytics.*` con caso de tercero; `checkout*.spec` se romperá | L1, cada lote, L6 ensayo | Verde falso |
| **HUECO** textos | Términos del cliente (`terminos/page.tsx:39-61`), privacidad §5 (`privacidad.es.ts:213-218`; `legal-gate.test.ts:118`), FAQ v9 (`faq.es.ts:72,81,216`) ⇒ v10; `como-funciona` (NO MEDIDO); términos del proveedor (no existen) | L1 proveedor, L4 borrador cliente, final antes de L6 | «Bóveda» y «revisada en mano» de pieza ajena |

## 3. Cierre por lote (todo es obligatorio para publicar)
| Lote | Pantalla | Correo | Texto | Reporte | Prueba |
|---|---|---|---|---|---|
| L1 | Aceptar, panel vacío, invitar, M6, M10 | Invitación, re-aceptar, CLABE | Términos proveedor | Auditoría | LOTES §3, semilla A/B |
| L2 | Mis piezas, cuarentena | Aprobada/rechazada | «Solo NM» (HECHOS:345) | — | NM, cert, subida |
| L3 | Bandeja, tablero | Resumen diario (**HUECO**) | — | Tablero | Colas vacías |
| L4 | Ficha, carrito, checkout, M3, M4 | Pedido sin proveedor | FAQ v10, privacidad, términos | P&L, analítica, MCP, CSV | 5 de §1 |
| L5 | Ventas, reclamo, rastreo, Faltas | Venta, guía, cancelación, reclamo, falta; cliente: paquetes, reembolso | Reclamo 7 d, riesgo > 10k | Reembolsos | Plazos, contracargo |
| L6 | Pagos, SPEI | Lote pagado | Finales | `marketplace`, CSV SPEI | Ensayo con mocks |
| L7 | Ofertas | Oferta nueva, vendida, retirada, aceptada, sin envío, pagada (la vencida va solo en panel; catálogo completo en `…_PANEL.md`) | Opcional | Buylist | Cooldown, tope |
| L8 | Demanda, evento | Evento | Pack | — | N ≥ 5 |
L9 (vitrina): pantalla, texto y prueba en §5.

## 4. Flujo del proveedor invitado
| # | Paso | Proveedor ve | Cliente ve | Dueño | Dinero |
|---|---|---|---|---|---|
| 1 | Invitación | Correo con su comisión (default 10 %, mínimo 7.4 %) y términos; enlace 14 días | — | **Único acto humano** | — |
| 2 | Activar | Contraseña, términos, CLABE y titular validados; cambio de CLABE: 72 h de espera y aviso al correo anterior | — | — | — |
| 3 | Subir pieza | Carta suelta **solo NM** o slab con cert único y 2 fotos; **fija su precio público** y ve al instante comisión, «Tú recibes» y el precio de mercado de referencia (contrato §1b) | — | — | — |
| 4 | Cuarentena y publicada | Aprobada sola; dudosa **por algo que no es el precio** (cert repetido, fotos, NM) ⇒ «en revisión» con motivo (a 7 días se rechaza sola). Precio muy lejos del mercado: solo pide confirmar, no frena; luego «en vivo» | Producto de TCG HUNT, «Sale en ≤ N días»; menor precio primero, empate lo propio | Ve en su tablero quién publica bajo la tienda | Precio = el del vendedor; no hay precio de motor |
| 5 | Venta | «Venta por enviar» sin datos del cliente; 12 h para confirmar | Pedido normal | — | Stripe cobra; libro `held` |
| 6 | Guía y envío | Etiqueta (remitente TCG HUNT, dirección real del proveedor) y foto del paquete; 2 días hábiles | Guía y rastreo de TCG HUNT | — | Guía la paga el cliente; seguro hasta MX$10,000 |
| 7 | Entrega | 7 días de ventana, luego «liberable» | Puede reclamar con fotos | Solo reclamos dudosos | Retenido, luego `release` |
| 8 | Pago quincenal | Estado de cuenta con trío por venta | — | **Excepción declarada:** días 15 y fin de mes descarga el lote SPEI y marca pagado, solo `super_admin` (DECISIONES:602) | Precio − comisión (el costo de cobro sale de ella) |
**Ramas.** *No confirma (12 h) o no envía (2 días hábiles):* se cancela, se reembolsa sola y es falta (paquetería retrasada no). *Reclamo:* 72 h para responder; sin respuesta ⇒ reembolso y falta; regresa a la tienda con guía nueva (HECHOS:346). *Contracargo:* **HUECO** (pregunta 6). *Faltas:* 3 puntos pausa, 5 retención, 8 baja; caducan a 180 días; contactar al cliente suma 3. *Oferta directa:* 72 h; si acepta, buylist y SPEI al aprobar la revisión; rechazar no castiga. *Compra garantizada:* sin venta tras N días ofrece sola (L7). Correo fallido: cola con reintento. Dato dudoso: se rechaza o va a cuarentena, nunca a lista de pendientes.

## 5. §MARKET-VITRINA · mini sitio del proveedor (**decidido A+B**, dueño 2026-12-19, HECHOS última fila)
Modifica HECHOS:342 y DECISIONES:555 solo para proveedores con vitrina. **Opcional por proveedor** (a confirmar). No cambia: datos del cliente ocultos, cobro, garantía, guía y correos con TCG HUNT.
- **A:** vitrina `/es/t/<slug>` con tema acotado, franja fija «Compra protegida por TCG HUNT», pie con razón social; mismo origen (carrito `lib/cart.ts:89`, sesión, CSP, CORS).
- **B:** `seller{displayName, slug}` en el DTO del catálogo y la ficha **solo con vitrina activa** (enlaza a ella); nunca `supplierId`. Sin vitrina: sin nombre. Dominio propio descartado.
- **Comisión (a confirmar):** con vitrina activa, **11.5 % (1150 bps) sustituye** la comisión por proveedor en todas sus ventas (no solo las del enlace; `viaSlug` solo mide). Piso 740: 1150 ≥ 740, sin conflicto; si `cardCostBps` sube y el piso supera 1150, el servidor eleva a ese piso (nunca vende bajo margen mínimo). Al apagarla, las ventas **nuevas** vuelven a su comisión normal; las ya creadas conservan la suya (congelada en `MarketSale`). Apagar por falta grave o 3 reportes también aplica solo.
- **Indexación (a confirmar):** nace `noindex`; pasa a indexable sola con ≥ 5 piezas live y 0 reportes. B no entra al feed de Google.
- **Fiscal:** el cliente ve quién vende ⇒ pregunta para el contador (DECISIONES:580). **Venta por fuera:** la marca ayuda a encontrarlo; se mitiga sin contacto ni enlaces en la vitrina y 3 puntos por contactar al cliente; no se cierra del todo.

**A en detalle.** Ruta `[locale]/(merchant-site)/t/[slug]` con layout propio (`(storefront)/layout.tsx:29-42` fija cabecera y pie de TCG HUNT; precedente `card-show/layout.tsx`). `SupplierBrand{supplierId, slug, displayName, tagline ≤ 140, logoUrl, coverUrl, accentHex, fontKey}`. API: `GET /market/vitrina/:slug` ⇒ `VitrinaDTO` (sin `supplierId`) y `…/listings`; `GET/PUT /supplier/market/brand` (+ logo); `POST …/report` (anónimo, con throttle).
- **Reutiliza:** variables CSS (`globals.css:14`: `--color-accent`, `--color-ink`, `--color-bg` en un contenedor), `CatalogTile`, `GradedCertChip`, `PriceTag`, carrito y checkout. **Crea:** ruta, `SupplierBrand`, pestaña «Mi vitrina», ficha ligera, subida de logo (`PhotoUploader` es solo INE y accesorios), metadata propia (`[locale]/layout.tsx:128-134`).
- **Obstáculos medidos:** logo con colores fijos (`LogoTcgHunt.tsx:39-42`) ⇒ usa el suyo; 37 hex fijos en 13 ficheros no se tocan, el tema mueve 3 variables; fuentes literales (`[locale]/layout.tsx:37-103`) ⇒ lista fija; optimizador de imágenes cerrado (`image-optimizer-hosts.mjs:22-36`) ⇒ `<img>` crudo (CSP permite `https:`, `csp.ts:151`); `localePrefix:'always'` (`routing.ts:9`).- **AUTO:** el color se oscurece solo hasta contraste AA (4.5:1); texto corto sin URL, teléfono, correo ni @usuario (se rechaza al guardar); logo raster ≤ 512 KB, sin SVG; nombre contra lista reservada («TCG HUNT», PSA…); 3 reportes distintos ⇒ vuelve sola al tema neutro y queda como evidencia de falta.
**Lote:** **L9**, tras L6; depende de L4 y de `marketSalesEnabled`. Qué más muestra B: LOTES tras la tabla. Reescribir FAQ y términos.

## 6. Incoherencias
| Incoherencia | Estado |
|---|---|
| «Pieza ≤ MX$10,000» y 422 `PIECE_ABOVE_INSURANCE_CAP` (DECISIONES:557, contrato `:62`, LOTES `:25`) vs «sin tope» (HECHOS:348) | **Corregido** en las tres |
| Compra garantizada F1 (HECHOS:348) vs oferta automática F2 (contrato `:19,71`, DECISIONES:575) | **Corregido**: F1, L7 (pregunta 3) |
| Mínimo MX$1,500 (DECISIONES:541,606) vs sueltas NM baratas | **Al dueño** (pregunta 4) |
| `PENDIENTES.md:170-171`: SPEI «no manda customer»; ya existe (`stripe.service.ts:231,394`) | **Orquestador** (fila suya) |
| «Primero lo propio» (DECISIONES:580) y «precio = motor» vs precio libre (HECHOS:585) | **Corregido** en contrato §1b y DECISIONES: menor precio primero, empate lo propio (a confirmar) |

## 7. Preguntas al dueño (default si no contestas)
1. ~~Mini sitio~~ **Contestada:** A+B (2026-12-19).
2. ~~Comisión por enlace~~ **Contestada:** 11.5 % con vitrina. Dudas nuevas: (a) ¿opcional por proveedor y 11.5 % en todas sus ventas, sustituyendo su comisión? Default: sí. (b) ¿«Vendido por» solo en catálogo y ficha (no correos, guía ni pedido)? Default: sí. (c) ¿Indexable con ≥ 5 piezas y sin reportes? Default: sí.
3. **Compra garantizada:** ¿a los cuántos días sin vender le compramos? Default: 60 días, tope 100 % del mercado.
4. **Mínimo de precio de sueltas NM:** el de MX$1,500 era para alto valor. Default: solo slabs; sueltas con mínimo MX$150 (dial, propuesta).
5. **Cupones en piezas de proveedor:** Default: no aplican.
6. **Contracargo ya pagado al proveedor:** Default: se descuenta del siguiente lote y se pausan sus ventas hasta saldar.
7. **¿Pedimos INE al proveedor (KYC)?** Default: no en F1; basta CLABE con titular validado.
8. **¿Cuándo hablas con contador y abogado** (CFDI, retenciones, términos, vitrina)? Default: queda en Pendientes; el servidor no deja encender la venta sin su visto bueno.
9. **Precio libre (HECHOS:585), a confirmar:** (a) mínimos conservados, sin máximo; (b) fuera de la mitad o el doble del mercado solo se pide confirmar, sin bloquear; sin referencia se publica con la misma confirmación; (c) **decidido:** el vendedor puede publicar más barato que la tienda («precio libre total», HECHOS 2026-12-20); a confirmar solo el orden: menor precio primero, empate lo propio; (d) máx. 3 cambios de precio por pieza al día, no se cambia una pieza apartada. Defaults: todo sí.
10. **Bandeja de avisos del vendedor (HECHOS:590):** ver las 3 preguntas en `API_CONTRACT_MARKETPLACE_PANEL.md` §4 (chat, apagar correos, hora del resumen).
