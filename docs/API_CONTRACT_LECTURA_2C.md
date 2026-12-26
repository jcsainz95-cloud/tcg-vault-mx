# §LECTURA-2 lote C — `demanda` (dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA_2.md` (L2). Sin `schema.prisma`. Gates: `qa` + `seguridad-lead`. Código leído, no ejecutado. `DGS` = `demand-gaps.service.ts`.

## 1. Herramienta y entrada
MCP `demanda` y `GET /api/v1/lectura/demanda`, por un método de `LecturaService`; llave, guard, cupo y auditoría de L2 §1 (`route:'demanda'`, `period` = día MX, `rows` = filas devueltas). `serverInfo.version` `1.3.0`, 6 herramientas; `instructions` la nombra.

| Parámetro | Valores (omisión) | En el panel |
|---|---|---|
| `orden` | `puntaje` \| `deseos` \| `busquedas` \| `mercado` (`puntaje`) | `sort=score\|wishlist\|search\|market` |
| `direccion` | `asc` \| `desc` (`desc`) | `dir` |
| `limit` | 1-200 (100) | `limit` |

Los tres, clase ORDEN §0-Q (`limit` con cota, validado con `parseQuery`, `DGS:116-129`); otro valor ⇒ `400` con el nombre del conector. REST ignora un parámetro desconocido; MCP lo rechaza.

**Sin cursor:** como el panel; `totalFilas` avisa del corte. Volumen real y peso de 200 filas: NO MEDIDO. MCP > 200 KB ⇒ `isError` pidiendo `limit` menor.

## 2. Salida
`{ calculadoEn, ventanaDias, orden, direccion, totalFilas, terminosSinCarta, fuentes, filas[] }`

| Fila | De dónde sale |
|---|---|
| `tipo` | `carta` \| `pokemon` (`kind`, `DGS:366`) |
| `cardId`, `nombre`, `set` | catálogo (`DGS:367-370`); `pokemon`: especie del catálogo (§3), `cardId` y `set` `null` |
| `numero` | `Card.number`; lo añade `lectura` por `cardId` (el panel no lo trae) |
| `acabado` | el más deseado (`DGS:225-228`); sin deseos `null` |
| `deseos` | cuentas activas distintas que la guardaron (`DGS:216-220`) |
| `personas`, `diasConDosOMas` | señal de búsqueda en `ventanaDias` (`DGS:361`). `personas` suma las de cada día: quien vuelve otro día cuenta otra vez |
| `puntaje`, `senalBaja` | `DGS:374`, `:377` |
| `preciosCalculados` | `true` solo si `tipo=carta` y `deseos>0` |
| `mercadoCents` | centavos MXN: referencia vigente raw NM de ese acabado (`wishlist-market.service.ts:45-66`). El reporte no trae su fecha: no se emite |
| `compraHoyCents` | **precio de compra de hoy** = `buylistTodayCents`: `quotedPriceCents` de `buylist.batchQuote` (el cotizador público), raw NM de ese acabado, sin pedir idioma ni liga (`wishlist-demand.service.ts:165-179`). Ninguna regla nueva |
| `cartasEnCatalogo` | solo `pokemon`: `catalogCount`; si no, `null` |

**`null`:**
- Precios con `preciosCalculados:false`: **no calculados** (el panel solo los calcula para cartas con deseos, `DGS:229-230`), no «sin mercado».
- Precios con `true`: sin referencia, o el cotizador no da precio (pendiente o error). Nunca `0`.
- `deseos`, `personas`, `diasConDosOMas`: con su fuente en `ok`, `0` es medido; si no está `ok`, lo que sería `0` va `null` y lo > 0 se emite, como en el panel, y se lee como **mínimo**, nunca como total.

**`fuentes`** (`DGS:167-194`): `{deseos:'ok'|'error', busquedas:'ok'|'apagadas'|'error', ultimoCruce: ISO|null}` = `sources.wishlist`, `.search`, `.matchedAt`. Si una no está `ok`, la lista está incompleta. `ultimoCruce` viejo (> 2 días): hay búsquedas sin cruzar con su carta. Ambas caídas ⇒ error, nunca lista vacía.

La `description` dice: solo lo agotado; qué es `personas`; `null` contra `0`; `compraHoyCents` es por una copia NM; y, textual, «Si una fuente de `fuentes` no está en `ok`, la lista y `totalFilas` están incompletas, `puntaje`, `senalBaja` y el orden son parciales y toda cifra de esa fuente es un mínimo, nunca el total; una fuente caída no es cero.»

## 3. Datos personales
- **Filas `kind:'term'`: nunca salen** (texto de clientes). Solo `terminosSinCarta` = cuántas hay, antes de `limit`; `null` si `busquedas` no está `ok`.
- Fuera además: `term`, `key` (lo contiene, `DGS:283`), `covered` entero (`DGS:64-68`), imagen, ids de usuario, correos, quién buscó, fecha de cada búsqueda.
- `nombre` sale siempre del catálogo, nunca de lo tecleado. En `pokemon` es la especie que `resolve` deriva de `Card.name` (`speciesName` solo recorta) y `demand-match` guarda cada día; puede ir atrasada, y la fila solo sale si hoy alguna carta la contiene como palabra (`finish`).
- **Mínimo de personas: 1, el del panel** (`HECHOS.md:432`, opción B). El umbral 5 personas y 2 días con ≥2 (`demand.constants.ts:47-49`) no oculta: marca `senalBaja` y manda al final.
- Riesgo aceptado: un conteo de 1 dice que alguien buscó esa carta, no quién; el conector no da identidad con qué cruzarlo.

## 4. Carga y solo lectura
- **Toma siempre el turno compartido** (`first-page-turn.ts`): cada llamada recalcula todo, con una cotización en serie por carta deseada. Espera, `429` y `Retry-After` de L2 §6; parámetro inválido ⇒ `400` sin turno.
- **Cero escrituras** salvo `lastUsedAt` y `AuditLog`. Hoy el reporte puede encolar precios: `cardIdsWithSellable` y `sellableByIds` llegan a `salesFor` sin `readOnly` (`catalog.service.ts:848`, `listing-price.service.ts:954`). El conector pasa `{readOnly:true}` por toda esa cadena; el panel no cambia.

## 5. Coherencia con el panel
El servicio entrega **todas** las filas ya ordenadas (sin el `limit` ni el tope 1000 del CSV); `lectura` quita las `term`, **después** corta por `limit` y proyecta por lista blanca. Ninguna fórmula copiada.
Cuadra contra `GET /admin/reports/demand-gaps` con mismo orden y dirección: mismas filas no-`term`, mismo orden y cifras; `totalFilas` + `terminosSinCarta` = `totalRows` (con `busquedas:'ok'`).
Diferencias legítimas: **términos sin carta**, **`covered`**, **corte** (el panel cuenta los términos dentro de su `limit`), **número de carta**, **instante de lectura**.
**Sin tope de 300 Pokémon:** `cardsByNames` descarta sin aviso los nombres tras el 300 ⇒ `finish` lo llama en lotes de **≤ 100 nombres**, uno tras otro (cambia panel y conector por igual; `MATCHER_NAMES_CAP` no se toca). Si un lote falla o vence, **falla el reporte entero** (panel, REST y MCP): nunca filas parciales ni un `fuentes` inventado. `cartasEnCatalogo` topa en 500 por nombre.

## 6. Aceptación
- C-1: `tools/list` = 6/6 `readOnlyHint` (sustituye B-1); MCP ≡ REST salvo `calculadoEn`.
- C-2: §5 en 8/8 combinaciones de `orden` × `direccion`, con fila de deseos, solo búsqueda, ambas, `pokemon`, `term` y `covered`; con `limit:1` y un término primero en el panel, sale la primera no-`term`; con 301 nombres Pokémon sin stock salen 301 filas `pokemon`.
- C-3: términos centinela sembrados (sin carta y `covered`): 0 apariciones en REST, MCP, errores, logs y auditoría; claves ≡ `lectura-keys.json`. «gengarr» cruzado sale como «Gengar», 0 veces lo tecleado; un `matchedName` sin carta hoy no sale.
- C-4: `compraHoyCents` = `/buylist/quote` de ese acabado NM; solo búsqueda ⇒ `preciosCalculados:false` y ambos `null`.
- C-5: cada fuente caída y búsquedas apagadas (3/3) ⇒ `fuentes` y `null` de §2; ambas ⇒ error. Si falla `readAllForDemand`: cifras > 0 presentes; ceros y `terminosSinCarta` `null`.
- C-6: con piezas sin fila de precio, 0 filas nuevas o cambiadas (tampoco `ListingPriceRun`) salvo lo de §4.
- C-7: 8 peticiones mezcladas con `inventario` y `ventas_detalle` ⇒ nunca 2 calculando; `200` o `429`, 0 `5xx`; turno libre tras error.
- C-8: 300 cartas deseadas y 1 000 buscadas ⇒ respuesta < 10 s.
- C-9: panel «Acceso de lectura» muestra «Demanda sin stock» / «Demand without stock».
- C-10 (L2B-Q2): la `description` de `ventas_detalle` contiene, textual, «La venta TOTAL del periodo es `periodo.ventaNetaCents` (incluye accesorios e ignora los filtros); `totales.ventaNetaCents` solo suma las filas que pasan los filtros (todas las páginas), sin accesorios ni venta sin artículo.» Candado: `lectura-mcp-tools.json` y `lectura-mcp.spec.ts`.
- C-11 (§5, lotes): con 301 nombres, ninguna llamada a `cardsByNames` del reporte lleva más de 100 (**Rojo:** lotes de 300). Forzando el fallo del segundo lote: panel y REST `500`, MCP error, 0 filas; la petición siguiente `200` (**Rojo:** `200` con menos filas). El «0 `5xx`» de C-7 es por concurrencia, no por este fallo.

**Ataques (`seguridad-lead`):** llave marketing/JWT/revocada; argumentos extra, repetidos o forjados (`limit` 0, 201, `005`); término hostil o con datos personales buscado para que salga; personas por conteos chicos; cruce con las otras 5; acaparar el turno.

## 7. Reparto y AUTO
- **backend:** método de `DGS` con filas completas y `readOnly`; exportarlo a `lectura`; REST, MCP, auditoría; lotes de ≤ 100 (§5); frase de §2; C-1..8, C-10 y C-11.
- **frontend (ligero):** `'demanda'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`), etiqueta es/en y entradilla (C-9).
- **devops:** nada. **Fuera:** cambiar el panel (salvo §5), precios para solo-búsqueda, fecha del mercado, `covered`, cursor.
- **AUTO:** (a) bajo demanda; cruza el job diario `demand-match`; (b) `GET` idempotente, ante `429` se espera; (c) término sin carta: solo se cuenta; sin precio: `null`; (d) sets y cartas salen del catálogo.

## 8. Preguntas al dueño (no frenan)
- P1. ¿Oculto las cartas que solo buscaron 1 o 2 personas? **Por defecto: no; salen como «pocas señales».**
- P2. Lo buscado que nadie guardó sale sin mercado ni precio de compra, como en tu pantalla. ¿Lo calculamos después? **Por defecto: no.**
- P3. De las búsquedas que no son una carta solo digo cuántas son. **Por defecto: sí.**
