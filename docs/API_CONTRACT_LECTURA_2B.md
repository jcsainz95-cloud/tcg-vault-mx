# §LECTURA-2 lote B — `ventas_detalle` (dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA_2.md` (L2). Sin cambios de `schema.prisma`. Gates: `qa` + `seguridad-lead`. Código leído, no ejecutado. `SAS` = `sales-analytics.service.ts`.

MCP `ventas_detalle` y `GET /api/v1/lectura/ventas-detalle`, ambas por un método de `LecturaService`; llave, guard, throttle y auditoría de L2 §1 (`route:'ventas-detalle'`, `period` = `desde..hasta`, `rows` = filas devueltas). Solo lectura, sin encolar precios.

## 1. Grano
- Una fila por **día × artículo idéntico**. Artículo = `groupKeyOf` de la pieza (`lectura-inventario.ts:158`), para que «quedan» case con `inventario`; sus atributos son los de hoy (puede diferir del acabado de `ventas.top`, `SAS:405`).
- Entran sin gradear, gradeadas y sellado (P1). Accesorios sin fila (no están en L2 §2); solo suman en `periodo`.
- Venta: pedidos `settled|refunded|chargeback` por `settledAt`, como `ventas` (`SAS:120,132`); `dia` = día de México. Se incluyen los reembolsados (difiere de `top`, `SAS:379`) para cuadrar.

## 2. Entrada (cerrada)
| Parámetro | Valores (omisión) |
|---|---|
| `preset`, `from`, `to` | los de `ventas`, con su `resolvePeriod` (`sales-period.ts:227`; últimos 7 días, máx. `SALES_MAX_DAYS`) |
| `tipo`, `texto`, `sinCosto` | como L2 §4 |
| `orden` | `dia` (def., reciente primero) \| `venta` \| `piezas` (mayor primero) \| `margen` (por `margenCents`, no el de tras reembolso; menor primero, `null` al final). Desempate: `dia` descendente y huella del artículo, **nunca hora ni id de venta** |
| `limit`, `cursor` | 1-100 (50); opaco como L2 §4, clave derivada propia: cursor de otra herramienta, orden, filtros o fechas ⇒ `400` |

`preset` relativo que cambia de día entre páginas ⇒ `400`.

§0-Q (`transcrita`): `preset`, `tipo`, `sinCosto` clase L; `orden` clase ORDEN. REST ignora un parámetro desconocido, como `inventario` (no es falla); MCP lo rechaza.

**Turno:** comparte con `inventario` **el mismo** (`first-page-turn.ts`; hoy privado, `lectura-inventario.service.ts:53`: pasa a proveedor común), porque también lee mucho y protege el checkout; espera, `429` y `Retry-After` de L2 §6. No llama a `inventario` con el turno tomado (se bloquearía). Lecturas por lotes, sin N+1; MCP ≤ 200 KB, si no `isError` pidiendo `limit` o periodo menor (`lectura-mcp.ts:208`).

## 3. Salida
`{ calculadoEn, desde, hasta, orden, totalFilas, siguienteCursor, filas[], totales|null, periodo|null }`. Dinero en **centavos MXN enteros, sin IVA**, como `finanzas`.

Fila: `dia` + identidad de L2 §5 (`tipo, cardId, nombre, numero, set, acabado, condicion, gradeadora, grado, idioma, version`) +

| Campo | Definición |
|---|---|
| `piezas` | vendidas ese día |
| `ventaNetaCents` | `netRevenueCents` del pedido repartido entre todos sus renglones, accesorios incluidos, igual que `mix.byProductType` (`SAS:322-343`, `allocateByWeight`, mismos ids) |
| `costoNetoCents` | Σ costo − IVA del costo (`admin/pnl-lines.ts:310`) de las piezas con costo conocido; ninguna ⇒ `null` |
| `piezasSinCosto`, `ventaNetaSinCostoCents` | regla «sin costo» de L2 §5 (`hasKnownCost`) y su venta |
| `margenCents` | `ventaNetaCents − ventaNetaSinCostoCents − costoNetoCents`; ninguna con costo ⇒ `null` |
| `reembolsoCents` | mercancía neta devuelta **ese día** (§4) |
| `reembolsoSinCostoCents` | parte de `reembolsoCents` de piezas sin costo (§4, `hasKnownCost`) |
| `margenTrasReembolsoCents` | `(margenCents ?? 0) − (reembolsoCents − reembolsoSinCostoCents)`; `null` solo si `margenCents` es `null` y esa resta es `0` |
| `quedan`, `apartadas` | **hoy**, `bucketOf` (L2 §2); agotado = `0`. Se repiten por día: no se suman |

**Costo desconocido:** se marca y no entra al margen, porque contarlo como 0 inflaría la ganancia. Capturarlo después corrige días pasados. Devolver una pieza sin costo no baja el margen: su venta nunca entró.

`totales` = `{piezas, ventaNetaCents, costoNetoCents, ventaNetaSinCostoCents, piezasSinCosto, margenCents, reembolsoCents, reembolsoSinCostoCents, margenTrasReembolsoCents}` de todo lo filtrado (mismas reglas de `null`); solo 1.ª página. Σ filas = `totales` en los 9, con `null` como `0`.

## 4. Reembolsos
- **Restan en el día del reembolso**, nunca en el de la venta: regla R-3 de `ventas` (`sales-figures.ts:98`), así un periodo cerrado no cambia.
- Filas de `refundRowsInPeriod` (`pnl-core.ts:258`), solo `merchNetCents`. Atribución de `pnl-lines.ts:331-346`: con `orderItemId`, a su artículo; con `orderAccessoryLineId`, fuera de filas; del pedido entero, repartido por lo cobrado; sin pedido, fuera.
- Un reembolso de una venta anterior crea fila con `piezas:0`, venta y costo `0`.
- El costo **no se revierte** aunque la pieza vuelva al stock (igual que `finanzas`, `pnl-core.ts:436`).

## 5. Cuadre
`periodo` (solo 1.ª página; **ignora filtros**) = `{ventaNetaCents, ventaNetaFueraDeFilasCents, ventaNetaContracargoCents, costoNetoCents, reembolsoMercanciaCents, reembolsoFueraDeFilasCents, reembolsoEnvioCents}`. «Fuera de filas» = accesorios o sin artículo.

Mismas fechas, sin cambios de datos, al centavo:
1. `ventaNetaCents` = `ventas.totals.netSalesCents` = Σ filas sin filtros + `ventaNetaFueraDeFilasCents`.
2. Σ piezas y venta por `tipo` = `ventas.mix.byProductType.{raw,graded,sealed}`.
3. `reembolsoMercanciaCents + reembolsoEnvioCents` = `ventas.totals.refunds.netCents`; `reembolsoMercanciaCents` = Σ filas + `reembolsoFueraDeFilasCents`.
4. `ventaNetaCents − ventaNetaContracargoCents` = `finanzas.pnl.incomeCents`.
5. `periodo.costoNetoCents` = `finanzas.pnl.cogsCents` (pedidos `settled|refunded`, con accesorios, `pnl-core.ts:407`).

Diferencias legítimas, por nombre: **contracargo** (está en `ventas`, no en `finanzas`); **costo de contracargos** (en filas, no en `periodo.costoNetoCents`); **venta sin costo** (`finanzas` la cuenta como ganancia, aquí no hay margen); **envío, comisiones, compensaciones y gastos fijos** (no están en el margen por carta).

## 6. Privacidad
Nunca: pedido, folio, hora, cliente, comprador invitado/cuenta, destino, código ni monto de descuento, ids de pieza o renglón.
**Riesgo:** con poco volumen, carta + día suele ser una sola venta: quien ya sepa quién compró esa carta ese día ve su importe y qué más salió ese día. Se acepta (P3): solo lo ve quien tiene la llave del dueño, que ya lo ve en el panel, y ocultar filas de 1 pieza vaciaría el reporte.

## 7. AUTO
(a) bajo demanda, sin job; (b) `GET` idempotente, ante `429` se espera `Retry-After`; (c) sin costo se marca y no suma, sin lista de pendientes; (d) sets y cartas salen de las ventas.

## 8. Aceptación (`qa`)
- B-1: `tools/list` = 5, todas `readOnlyHint` (sustituye L2-2); versión `1.2.0`; `instructions` lo nombra; MCP ≡ REST salvo `calculadoEn`.
- B-2: cuadres §5.1-5 con raw, gradeada, sellado, accesorio, paquete, descuento, contracargo y ambas convenciones de IVA.
- B-3: venta 23:30 CDMX cae en ese día; dos pedidos, mismo artículo y día ⇒ una fila.
- B-4: reembolso de pieza, total y SPEI de venta anterior: en su día; periodo de la venta intacto.
- B-5: costo `NULL`, `0` sin marca y regalo en una fila ⇒ margen y contadores exactos.
- B-6: `quedan`/`apartadas` = `inventario`; agotado `0`; pieza de cliente pagada no cuenta.
- B-7: en los 4 órdenes, cada fila una vez; Σ filas = `totales`; `limit` 101 o cursor ajeno/alterado ⇒ `400`.
- B-8: claves ≡ `lectura-keys.json`; nada de lo prohibido en §6.
- B-9: 0 escrituras salvo `lastUsedAt`/`AuditLog`; con 5 000 renglones, 1.ª página < 10 s.
- B-10: 8 peticiones mezcladas con `inventario` ⇒ nunca 2 calculando; `200` o `429`, 0 `5xx`; turno libre tras error.
- B-11: venta sin costo devuelta el mismo día ⇒ margen y tras `null`; otro día ⇒ fila `piezas:0`, ambos `0`. Fila mixta (ventas 1000 con costo 300 y 500 sin él, ambas devueltas) ⇒ margen 700, `reembolsoSinCostoCents` 500, tras −300. Venta sin costo y devolución `r` con costo en una fila ⇒ `null` y `−r`.

**Ataques (`seguridad-lead`):** llave marketing/JWT/revocada; argumentos extra o repetidos; cursor forjado o cruzado; `texto` hostil; acaparar el turno con periodos máximos; reconstruir un pedido o persona con orden, paginación o filtros; ids en cursor, errores o auditoría.

## 9. Tareas
- **backend:** §1-§6, B-1..11, candados de L2 §8.
- **frontend:** `'ventas-detalle'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`), etiqueta es/en y entradilla.
- **devops:** nada.

## 10. Preguntas al dueño (no frenan)
- P1. ¿Además de cartas, sellado y accesorios? **Por defecto:** sellado por fila; accesorios solo en la suma.
- P2. Si devuelves dinero, ¿se resta el día de la devolución, como en Finanzas? **Por defecto: sí.**
- P3. Si ese día solo se vendió una carta, ¿se muestra? (sin nombre ni hora) **Por defecto: sí.**
- P4. ¿Venta y costo sin IVA, como en Finanzas? **Por defecto: sí.**
