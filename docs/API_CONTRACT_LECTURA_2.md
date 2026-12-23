# §LECTURA-2 — Ampliación del conector de lectura (anexo; dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA.md` (LEC) y `API_CONTRACT_LECTURA_MCP.md` (LMCP); lo no dicho aquí rige igual. Un lote por publicación. Gates: `qa` + `seguridad-lead`. **Sin cambios de `schema.prisma` ni migración.** Lo afirmado del código está leído, no ejecutado.

## 1. Lote A: decisiones
- Herramienta MCP `inventario` + `GET /api/v1/lectura/inventario`, ambas por `LecturaService.inventario()`. **Sin regla nueva en Vercel** (el conector entra por `/api/lectura/mcp`); la ruta REST sirve a la paridad.
- Misma llave `finance-reader`, mismo guard, throttle y auditoría (`route:'inventario'`, `period` = día MX, `rows` = filas devueltas). La llave ya pegada pasa a ver **costo por carta** (antes solo el agregado): el dueño lo pidió; `marketing-reader` sigue `401`.
- Solo lectura: cero escrituras (salvo `lastUsedAt` y `AuditLog`), tampoco encolar precios: `salesFor(…, {readOnly:true})` (`listing-price.service.ts:935-956`; precedente `master-set-cost-view.ts:82`).

## 2. Universo: solo inventario de la TIENDA
| Cubeta | Predicado sobre `InventoryItem` (`schema.prisma:1263-1380`) |
|---|---|
| **disponible** | `ownerType='platform'` y `status ∈ {in_stock, listed}` (`listed` = publicada) |
| **apartada** | `status='reserved'` (apartada por un pedido sin pagar) y (`ownerType='platform'` **o** (`ownerType='customer'` y `ownershipStatus='pending'`)) |

- **Las piezas de clientes NO son inventario**: se excluyen por `ownerType='customer'`. La única excepción es la compra a bóveda **aún sin pagar** (el apartado ya la marca `customer`+`pending`, `orders.service.ts:2023-2029`): sigue siendo de la tienda y se cuenta aparte en `apartadasPorPagarBoveda`.
- Fuera: `in_custody`, `picking`, `shipped`, `delivered` (lo pagado pasa a `picking`/`in_custody`, `settle-line.ts:312`), `lost`, `damaged`, `withdrawn`. Accesorios fuera (no son carta ni sellado).
- **Cuadre con el panel** (`admin.service.ts:1969-1996`, solo `platform`): `disponible + apartado − porPagarBoveda` = sus piezas, su costo y su valor a mercado.

## 3. Grano: una fila por artículo idéntico
- Carta sin gradear: `cardId, finish, rawCondition, language, cardProductId`.
- Gradeada: `cardId, finish, gradingCompany, gradeValue, language, cardProductId`.
- Sellado: `sealedProductId` (si falta: `tcgplayerProductId`; si falta: `cardId`+`sealedProductName`) + `sealedCondition, language`.

Solo aparecen artículos con ≥ 1 pieza. **Límite honesto: lo agotado no sale aquí**; para reponer agotados sirven los lotes B (`ventas_detalle`) y C (`demanda`).

## 4. Entrada
`inputSchema` cerrado (`additionalProperties:false`; el validador de `lectura-mcp.ts:101-113` gana el tipo `boolean`). En REST, los mismos nombres, un valor cada uno (LEC-S4).

| Parámetro | Valores (omisión) | Efecto |
|---|---|---|
| `tipo` | `todo` \| `cartas` (raw+graded) \| `sellado` (`todo`) | filtro |
| `texto` | ≤ 80 caracteres | nombre, set o número; contiene, sin mayúsculas ni regex |
| `sinCosto` | boolean (`false`) | solo filas con `piezasSinCosto ≥ 1` |
| `diasMin` | entero 0-3650 | filas cuya pieza más vieja lleva ≥ N días |
| `disponiblesMax` | entero 0-10000 | filas con `disponibles ≤ N` (por reponer) |
| `orden` | `dias` (def., más viejo primero) \| `disponibles` (menos primero) \| `costo` (mayor primero, `null` al final) \| `nombre` | desempate: clave del grupo |
| `limit` | 1-100 (50) | filas por página |
| `cursor` | opaco ≤ 500 | página siguiente; de otro orden o filtros, o alterado ⇒ `400 VALIDATION_ERROR` |

Cursor por llave (último valor de orden + clave), no por posición. Si el inventario cambia entre páginas puede repetirse u omitirse una fila: cada respuesta trae `calculadoEn`.

## 5. Salida
`{ calculadoEn, dia, orden, totalFilas, siguienteCursor|null, filas[], totales|null }`

Fila: `{ tipo, cardId (null en sellado), nombre, numero, set, acabado, condicion, gradeadora, grado, idioma, version (etiqueta de liga/patrón|null), disponibles, disponiblesPublicadas, apartadas, apartadasPorPagarBoveda, costo, venta, mercado, dias }`. Todo dinero en **centavos MXN enteros**; `null` = no se sabe, nunca `0` inventado.

- `costo` = `{totalCents, netoCents, minCents, maxCents, promedioCents, piezasSinCosto}`, sobre disponibles + apartadas **con costo conocido**. `totalCents` = Σ `acquisitionCostCents` (lo pagado, IVA dentro); `netoCents` = Σ `acquisitionCostCents − acquisitionCostIvaCents` (`cost-capture.ts:62-64`); `promedioCents` = total ÷ piezas con costo, redondeo mitad arriba. Si ninguna tiene costo, los cinco son `null`.
- **Sin costo** = costo `NULL`, o `0` con `costExplicit=false` (la regla de `cost-capture.ts:16-21`, aplicada aquí a todo tipo y también a apartadas; la lista del panel solo mira raw disponible). Un regalo (`0`, `costExplicit=true`) es costo conocido 0.
- `venta` = `{minCents, maxCents, precioListaMinCents, precioListaMaxCents, disponibleCents, apartadoCents, piezasPrecioPendiente, piezasFrenadas}`. `min/max/disponibleCents` = el precio **que el cliente ve y paga** por las disponibles (IVA y comisión dentro, sin envío), de `ListingPriceService.salesFor` (la función de catálogo y carrito; `in_stock` = el que tendría al publicarse). `precioLista*` = `listPriceCents` de la misma decisión, antes de IVA trasladado y comisión (`money.ts:662-672`). Apartadas: `apartadoCents` = `OrderItem.unitPriceCents` del pedido `reservedByOrderId` (lo comprometido; sin renglón ⇒ cuenta como pendiente). `held` (freno de costo) ⇒ `piezasFrenadas`; `pending` ⇒ `piezasPrecioPendiente`; ninguna suma.
- `mercado` = `{cents, fecha}` por pieza: `PatrimonyValuationService.valuePieces` (`patrimony-valuation.service.ts:52-96`), la valuación del panel; `fecha` = `capturedDate`. Sin referencia ⇒ `{null, null}`. Puede diferir del mercado que exhibe la ficha (éste no aplica la retención del candado de precios).
- `dias` = `{max, min, altaMasAntigua, altaMasReciente}`: días de calendario de México desde `createdAt` (alta de la pieza) a hoy, igual que `inventory/aging` (`reports-a.service.ts:272`). No es desde la publicación.

**`totales`** = `{disponible, apartado}`, cada uno `{piezas, costoCents, costoNetoCents, ventaCents, mercadoCents, piezasSinCosto, piezasSinPrecio, piezasSinMercado}`; `apartado` añade `porPagarBoveda {piezas, costoCents, mercadoCents}`. Cubren **todo lo que pasa los filtros**, no solo la página; sin filtros = toda la tienda. Viajan **solo en la primera página** (sin `cursor`); después `null`.

## 6. Rendimiento y tamaño
Base de producción: se lee **solo** `status ∈ {in_stock, listed, reserved}` (índice `status`), nunca el histórico vendido; una lectura ligera para agrupar, filtrar y ordenar; precio y mercado en lotes de ≤ 500 piezas (todo en la 1.ª página, solo la página después). Sin N+1. Sin tope de piezas que obligue a alguien a actuar. Respuesta ≤ 200 KB (`MCP_MAX_RESULT_BYTES`); si se excediera, `isError` pidiendo `limit` menor.

## 7. (g) `mas_vendido` devuelve 10 aunque se pida 50
**Medido** (orquestador, producción, 2026-12-22 15:10 UTC): periodo 2026-01-01..12-22, `limit:50`, `topSort:pieces` ⇒ 10 `cards`, 10 `sets`, 3 `sealed`. **Causa:** `TOP_LIMIT = 10` (`sales-analytics.service.ts:90`) recorta las tres listas dentro de `report()` (`:420-422`); `projectTop` (`lectura-projection.ts:32-39`) vuelve a recortar una lista que ya trae ≤ 10. **Arreglo:** `report()` acepta un tope interno opcional (def. 10, no expuesto como parámetro HTTP del panel) y `masVendido` le pasa su `limit`. Panel y `ventas` siguen en 10.

## 8. Criterios de aceptación (L2-n)
| # | Criterio |
|---|---|
| L2-1 | Con `limit: N` (1-50) y ≥ N cartas vendidas en el periodo, `cards` trae N; igual `sets` y `sealed`, cada una con su propio total (si hay M < N, trae M). Siembra con ≥ 51 cartas y ≥ 11 sets. Sin `limit` ⇒ 10. Panel y `ventas` sin cambio; las primeras 10 ≡ `top` del panel |
| L2-2 | `tools/list` = EXACTAMENTE 4 herramientas, todas `readOnlyHint` (sustituye el «3» de LMCP-2); `instructions` nombra inventario; `serverInfo.version` `1.1.0`; MCP ≡ REST salvo `calculadoEn` |
| L2-3 | Matriz `ownerType` × 10 `status` × `ownershipStatus`: solo cuentan las celdas de §2; una pieza de cliente en bóveda pagada no mueve ningún número |
| L2-4 | Sin filtros: piezas, `costoCents` y `mercadoCents` cuadran al centavo con `GET /admin/finance/inventory-value` según §2 |
| L2-5 | `venta` de una fila ≡ precio de la ficha pública de esa pieza; con precio del dueño, pendiente, frenada y apartada (= renglón del pedido) |
| L2-6 | Costos distintos en una fila (p. ej. 100, 101, `NULL`, 0 sin marca, 0 regalo) ⇒ total, neto, min, max, promedio entero y `piezasSinCosto=2` exactos |
| L2-7 | Recorrer todas las páginas en los 4 órdenes, sin cambios de datos: cada fila una vez, `totalFilas` = suma; Σ filas = `totales`; `limit` 101 y cursor alterado ⇒ error |
| L2-8 | Días: pieza creada 23:30 (CDMX) cuenta desde ese día; `diasMin` incluye el borde |
| L2-9 | 0 datos personales con pedidos, invitado y bóveda sembrados (correo, nombre, dirección, teléfono, ids de pedido/cliente, `folio`, `certNumber`, ubicación): 0 apariciones; claves ≡ `lectura-keys.json` |
| L2-10 | Con 5 000 piezas sembradas la 1.ª página responde en < 10 s y las consultas crecen por lote, no por pieza; 0 filas nuevas o cambiadas fuera de `lastUsedAt`/`AuditLog` |

**Candados que se amplían a propósito:** entrada `"inventario"` en `fixtures/lectura-keys.json` (lista cerrada, revisada por `seguridad-lead`), 4.ª herramienta en `fixtures/lectura-mcp-tools.json` y la lista de nombres de `lectura-mcp.spec.ts:20`.

**Ataques (`seguridad-lead`):** colar piezas de clientes o vendidas; cursor forjado (no debe ampliar universo ni campos); `texto` con comodines/SQL/enorme; 120 primeras páginas por hora como carga; escrituras o encolados escondidos en `salesFor`/`valuePieces`; `texto`, cursor o resultados en logs; token `marketing-reader` y JWT ⇒ `401`.

## 9. Tareas, dueño y regla AUTO
- **backend:** `LecturaService.inventario`, ruta REST, herramienta MCP, tope de (g), L2-1..10. No toca `orders`/`payments`; `sales-analytics` solo el parámetro de tope.
- **frontend (mínimo):** `'inventario'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`) y su etiqueta es/en («Inventario»/«Inventory»); si el texto de la sección dice «ventas y finanzas», sumar inventario.
- **devops:** nada.
- **Dueño tras publicar:** abrir Claude y preguntar por el inventario; si no aparece la herramienta, desconectar y volver a conectar el conector (misma llave salvo que Claude la pida). Si Claude refresca solo la lista: NO MEDIDO.
- **AUTO:** (a) bajo demanda, sin job; (b) `GET` idempotente, ante `429` se espera `Retry-After`; (c) sin costo, sin precio o frenado se marca y no suma, sin lista de pendientes para nadie; (d) sets y cartas nuevos salen solos.
- **No cambia:** precios, inventario, pedidos, panel, llaves, ni las cifras de `ventas`/`finanzas`.

## 10. Lotes B a F (solo ruta; cada uno se diseña en su pasada)
| Lote · herramienta | Sale de | Campos previstos | Datos personales / cómo se evitan | Dudas |
|---|---|---|---|---|
| B `ventas_detalle` | renglones R-2 de `sales-analytics.service.ts:369-422`; costo por línea en `admin/pnl-lines.ts:222`; «quedan» = §2 | carta, día, piezas, venta neta, costo, margen, quedan | sin pedido, hora ni cliente; agrupado por carta y día | costo desconocido y reembolsos en el margen |
| C `demanda` | `demand/demand-gaps.service.ts` (`GET /admin/reports/demand-gaps`) | carta, deseos, personas y días de búsqueda, mercado, compra de hoy | **los términos sin carta son texto escrito por clientes: no se emiten** (solo conteo); solo nombre canónico de carta/Pokémon; mínimo de personas | ¿mínimo 2 o 3 personas? |
| D `compras` | `SellRequest` (`schema.prisma:2646`), `admin-buylist.controller.ts:48` | por estado: solicitudes, ofrecido, pagado, % de mercado, días sin respuesta | sin id, folio, nombre, CLABE, INE, dirección, notas ni fotos; solo agregados por estado y antigüedad | quién debe la respuesta en cada estado; % contra mercado de cuándo |
| E `alertas` | `price-review.service.ts` (`PriceReviewCase`), `cost-floor.controller.ts:43`, `cost-floor-admin.service.ts:485` | precios detenidos, ventas bajo costo, estado del freno | solo cartas y montos; sin quién compró ni códigos de descuento | «ventas bajo costo»: ¿ya ocurridas o publicables hoy? |
| F `embudo` | `Order` (`schema.prisma:1712`: `status`, `failureReason`, `shippingFeeCents`) | iniciados, pagados, abandonados, motivo, envío mostrado | solo conteos y sumas por periodo; motivo del catálogo cerrado; rangos de envío si hay < 5 casos | pedidos viejos sin motivo (sin backfill); ¿se guarda el envío visto antes de crear el pedido? NO MEDIDO |

## 11. Preguntas al dueño (no frenan el lote A)
1. ¿La misma llave puede ver el costo por carta? **Por defecto: sí.**
2. «Precio de venta» = lo que paga el cliente, con el de antes de comisión al lado. **Por defecto: así.**
3. «Días en stock» desde que la pieza se dio de alta, no desde que se publicó. **Por defecto: alta.**
4. ¿Ver aquí las cartas agotadas? **Por defecto: no; llegan con `ventas_detalle` y `demanda`.**
