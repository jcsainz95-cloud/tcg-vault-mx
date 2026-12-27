# §LECTURA-2 — Ampliación del conector de lectura (anexo; dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA.md` (LEC) y `API_CONTRACT_LECTURA_MCP.md` (LMCP); lo no dicho aquí rige igual. Un lote por publicación. Gates: `qa` + `seguridad-lead`. **Sin cambios de `schema.prisma` ni migración.** Lo afirmado del código está leído, no ejecutado.

## 1. Lote A: decisiones
- Herramienta MCP `inventario` + `GET /api/v1/lectura/inventario`, ambas por `LecturaService.inventario()`. **Sin regla nueva en Vercel** (el conector entra por `/api/lectura/mcp`).
- Misma llave `finance-reader`, mismo guard, throttle y auditoría (`route:'inventario'`, `period` = día MX, `rows` = filas devueltas). La llave ya pegada pasa a ver **costo por carta** : el dueño lo pidió; `marketing-reader` sigue `401`.
- Solo lectura: cero escrituras (salvo `lastUsedAt` y `AuditLog`), tampoco encolar precios: `salesFor(…, {readOnly:true})`.

## 2. Universo: solo inventario de la TIENDA
| Cubeta | Predicado sobre `InventoryItem`  |
|---|---|
| **disponible** | `ownerType='platform'` y `status ∈ {in_stock, listed}` (`listed` = publicada) |
| **apartada** | `status='reserved'` (apartada por un pedido sin pagar) y (`ownerType='platform'` **o** (`ownerType='customer'` y `ownershipStatus='pending'`)) |

- **Las piezas de clientes NO son inventario**: se excluyen por `ownerType='customer'`. La única excepción es la compra a bóveda **aún sin pagar** (`orders.service.ts:2023-2029`): sigue siendo de la tienda y se cuenta aparte en `apartadasPorPagarBoveda`.
- Fuera: `in_custody`, `picking`, `shipped`, `delivered`, `lost`, `damaged`, `withdrawn`. Accesorios fuera (no son carta ni sellado).
- **Cuadre con el panel** (solo `platform`): `disponible + apartado − porPagarBoveda` = sus piezas, su costo y su valor a mercado.

## 3. Grano: una fila por artículo idéntico
- Carta sin gradear: `cardId, finish, rawCondition, language, cardProductId`.
- Gradeada: `cardId, finish, gradingCompany, gradeValue, language, cardProductId`.
- Sellado: `sealedProductId` (si falta: `tcgplayerProductId`; si falta: `cardId`+`sealedProductName`) + `sealedCondition, language`.

`cardProductId` cuenta solo si es liga, patrón, promo o Deck Exclusive (otro = sin él). Solo artículos con ≥ 1 pieza: **lo agotado no sale**; para reponerlo, lotes B y C.

## 4. Entrada
`inputSchema` cerrado (`additionalProperties:false`; el validador gana `boolean`). En REST, los mismos nombres, un valor cada uno (LEC-S4). En la `description` de `inventario`, tras «null = no se sabe.», textual: «`costo.totalCents` y `costoCents` llevan IVA; `netoCents` y `costoNetoCents`, no. `porPagarBoveda` ya va dentro de `apartado` (y `apartadasPorPagarBoveda` dentro de `apartadas`): no lo sumes otra vez.»

| Parámetro | Valores (omisión) | Efecto |
|---|---|---|
| `tipo` | `todo` \| `cartas` (raw+graded) \| `sellado` (`todo`) | filtro |
| `texto` | ≤ 80 caracteres | nombre, set o número; contiene, sin mayúsculas, acentos ni regex |
| `sinCosto` | boolean (`false`) | solo filas con `piezasSinCosto ≥ 1` |
| `diasMin` | entero 0-3650 | filas cuya pieza más vieja lleva ≥ N días |
| `disponiblesMax` | entero 0-10000 | filas con `disponibles ≤ N` (por reponer) |
| `orden` | `dias` (def., más viejo primero) \| `disponibles` (menos primero) \| `costo` (mayor primero, `null` al final) \| `nombre` | desempate: clave del grupo |
| `limit` | 1-100 (50) | filas por página |
| `cursor` | opaco ≤ 500 | página siguiente; de otro orden o filtros, o alterado ⇒ `400 VALIDATION_ERROR` |

§0-Q: `tipo` y `sinCosto` (`true|false`) clase L, `orden` clase ORDEN; otro token ⇒ `400 {field, allowed}`. Cursor por llave, con HMAC de clave derivada de `JWT_ACCESS_SECRET` (rotarlo ⇒ `400`). Entre páginas, un cambio puede repetir u omitir una fila.

## 5. Salida
`{ calculadoEn, dia, orden, totalFilas, siguienteCursor|null, filas[], totales|null }`

`version`: `null` = carta base; liga = su texto de `versionInternalLineOf` sin idioma; patrón = su rótulo; promo/Deck Exclusive = `Promo · `/`Deck Exclusive · ` + `CardProduct.name`; nunca un código. Fila: `{ tipo (raw|graded|sealed), cardId (null en sellado), nombre, numero, set, acabado, condicion, gradeadora, grado, idioma, version, disponibles, disponiblesPublicadas, apartadas, apartadasPorPagarBoveda, costo, venta, mercado, dias }`. Todo dinero en **centavos MXN enteros**; `null` = no se sabe, nunca `0` inventado.

- `costo` = `{totalCents, netoCents, minCents, maxCents, promedioCents, piezasSinCosto}`, sobre disponibles + apartadas **con costo conocido**. `totalCents` = Σ `acquisitionCostCents` (lo pagado, IVA dentro); `netoCents` = Σ `acquisitionCostCents − acquisitionCostIvaCents` (`cost-capture.ts:62-64`); `promedioCents` = total ÷ piezas con costo, redondeo mitad arriba. Si ninguna tiene costo, los cinco son `null`.
- **Sin costo** = costo `NULL`, o `0` con `costExplicit=false` (regla de `cost-capture.ts:16-21`, aquí para todo tipo y apartadas). Un regalo (`0`, `costExplicit=true`) es costo conocido 0.
- `venta` = `{minCents, maxCents, precioListaMinCents, precioListaMaxCents, disponibleCents, apartadoCents, piezasPrecioPendiente, piezasFrenadas}`. `min/max/disponibleCents` = el precio **que el cliente ve y paga** por las disponibles (IVA y comisión dentro, sin envío), de `ListingPriceService.salesFor` (`in_stock` = el que tendría al publicarse). `precioLista*` = `listPriceCents` de la misma decisión, antes de IVA trasladado y comisión. Apartadas: `apartadoCents` = `OrderItem.unitPriceCents` del pedido `reservedByOrderId` (lo comprometido; sin renglón ⇒ cuenta como pendiente). `held` (freno de costo) ⇒ `piezasFrenadas`; `pending` ⇒ `piezasPrecioPendiente`; ninguna suma. `disponibleCents`/`apartadoCents`: cubeta sin piezas `0`; ninguna con precio `null`; si faltan algunas, suma las conocidas.
- `mercado` = `{cents, fecha, totalCents, piezasSinMercado}`, con `valuePieces` (la valuación del panel): `totalCents` = Σ de las piezas con referencia (Σ filas = `totales`); `cents` = unitario si todas ellas coinciden, si no `null`; `fecha` = `capturedDate` de la más vieja. Ninguna con referencia ⇒ los tres primeros `null`. Puede diferir de la ficha (no aplica la retención del candado).
- `dias` = `{max, min, altaMasAntigua, altaMasReciente}`: días de calendario de México desde `createdAt` (alta de la pieza) a hoy, igual que `inventory/aging` (`reports-a.service.ts:272`).

**`totales`** = `{disponible, apartado}`, cada uno `{piezas, costoCents, costoNetoCents, ventaCents, mercadoCents, piezasSinCosto, piezasSinPrecio, piezasSinMercado}`; `apartado` añade `porPagarBoveda {piezas, costoCents, mercadoCents}`. Cubren **todo lo que pasa los filtros**, no solo la página; sin filtros = toda la tienda. Viajan **solo en la primera página** (sin `cursor`); después `null`.

## 6. Rendimiento y tamaño
Base de producción: se lee **solo** `status ∈ {in_stock, listed, reserved}` (índice `status`), nunca el histórico vendido; una lectura ligera para agrupar, filtrar y ordenar; precio y mercado en lotes de ≤ 500 piezas (todo en la 1.ª página, solo la página después). Sin N+1 ni tope de piezas. **Un solo `inventario` calculándose a la vez por proceso, con o sin `cursor`** (protege el checkout): los demás esperan su turno ≤ 10 s sin leer inventario; si no llega, `429 RATE_LIMITED` + `Retry-After: 5`, `details.retryAfterSeconds:5` (MCP: `isError`). Un cursor inválido da `400` sin esperar turno. MCP ≤ 200 KB (`MCP_MAX_RESULT_BYTES`), si no `isError` pidiendo `limit` menor; REST sin tope de bytes (`limit` ≤ 100): aceptado.

## 7. (g) `mas_vendido` devuelve 10 aunque se pida 50
`report()` acepta un tope interno opcional (def. 10, sin parámetro HTTP) y `masVendido` le pasa su `limit`; panel y `ventas` siguen en 10.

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
| L2-11 | 5 000 piezas, 8 primeras páginas simultáneas: nunca > 1 preciando; cada una `200` o el `429` de §6, 0 errores 500. Espera forzada a 0 ⇒ la 2.ª `429`; liberado el turno (también si la 1.ª falló) ⇒ `200` |
| L2-12 | `texto` = `pokemon`, `POKÉMON` o `Pokémon` ⇒ las mismas filas, por nombre y por set |
| L2-13 | e2e: el mismo `cursor` 40 veces a la vez (5 000 piezas) ⇒ nunca > 1 leyendo inventario; cada una `200` o el `429` de §6, 0 `5xx`. Espera 0 ⇒ la 2.ª `429`; cursor inválido ⇒ `400` sin turno |

**Candados ampliados:** `lectura-keys.json` (lo revisa `seguridad-lead`), `lectura-mcp-tools.json`, `lectura-mcp.spec.ts`, `enum-query-axes`/`query-axis-cross`.

## 9. Tareas, dueño y regla AUTO
- **backend:** §1-§7, L2-1..13 (L2-1 limpia su siembra aunque falle); no toca `orders`/`payments`.
- **frontend:** `'inventario'` en `ROUTE_KEYS`, etiqueta es/en y texto de la sección.
- **Deuda (caduca 2027-03-31):** L2-S4, dos productos con el mismo texto dan filas gemelas (los totales cuadran; arreglo: sufijo `#productId` solo si chocan); L2-Q3, `LecturaAccessSection.tsx:83-84` desborda a 390 px.
- **devops:** nada.
- **Dueño tras publicar:** preguntar a Claude por el inventario; si no aparece, reconectar el conector.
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
1. ¿La misma llave ve el costo por carta? **Por defecto: sí.**
2. ¿Precio = lo que paga el cliente, con el de antes de comisión al lado? **Por defecto: sí.**
3. ¿Días desde el alta o desde publicar? **Por defecto: alta.**
4. ¿Agotadas aquí? **Por defecto: no; lotes B y C.**
