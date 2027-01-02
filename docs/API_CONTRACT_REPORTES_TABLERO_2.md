# API_CONTRACT_REPORTES_TABLERO_2.md — §REPORTES-TABLERO, parte 2: Compras, Inventario, Operación, Marketing
> **APROBADO** (dueño 2027-01-01, misma publicación que la parte 1). Marco común (tira, periodo, `groupBy`, `compare`, títulos `ruleId+vars`, cubos con `change`, matriz de 12 meses, operador sin dinero, sin schema ni jobs, una lectura, < 1 s): `…_TABLERO.md` §1, §4 y §7.

| Ruta (`?from&to&groupBy&compare`) | Rol | Filtros |
|---|---|---|
| `GET /admin/reports/purchases/dashboard` | `super_admin` | `line`, `setId` |
| `GET /admin/reports/inventory/dashboard` | `staff` | `line`, `setId` |
| `GET /admin/reports/operations/dashboard` | `staff` | — |
| `GET /admin/reports/marketing/dashboard` | `super_admin` | `origin` |

## 1. Compras
- **Pagado a vendedores** = efectivo de solicitudes `pagada` por `paidAt` (`memo.inventoryPurchasesCents`, como hoy); lo pagado en crédito va aparte, rotulado. Por línea/colección: se reparte por mayor residuo entre las cartas compradas (peso `approvedPriceCents ?? quotedPriceCents`; `productType`, `card.setId`).
- **Piezas compradas** = piezas de inventario nacidas de esas solicitudes (`sourceSellRequestItemId`, como `buylist/profit`).
- **Por cada $100 de costo vendido entraron $N**: costo neto de IVA de TODA pieza que entró al inventario en el periodo (`createdAt`: compra a clientes, a tiendas, alta manual) ÷ costo neto de las piezas vendidas (sin accesorios). `null` si no hubo venta. Así compara inventario contra inventario; `costMissingCount` visible.
- Respuesta: `figures{paidCents, paidCreditCents, pieces, replenishPer100Cents}`, `buckets`, `byLine[{line,paidCents,previous,series}]`, `matrix.rows` = líneas (pagado), `titles` (`buy.over|under|equal|empty`). Debajo: ganancia de compras, tarifa vs guías y **CSV**, como hoy.

## 2. Inventario
No hay fotos históricas: se **reconstruye con autocomprobación, sin schema**, desde `createdAt` y los movimientos. Límites: el pasado usa el costo de hoy y no hay precio de venta histórico.
- En existencia al cierre del día D = plataforma, `createdAt` ≤ D y estado a D ∈ `in_stock|listed|reserved`, con estado a D = `toStatus` del último movimiento ≤ D (si no hay, `fromStatus` del primero posterior; si no hay movimientos, el actual).
- **Autocomprobación** por pieza: el recorrido completo debe terminar en su condición actual (en existencia o no). Si no, queda fuera de TODA la historia y se cuenta (`unexplainedPieces`, visible). Si en un mes pasan de 1 % de las piezas de entonces ⇒ ese mes `null` = «no disponible».
- Antes de la primera alta ⇒ `null`. **El valor de hoy es la foto viva** (`inventory-value`), nunca la reconstrucción.
- **Bóveda reembolsada `recuperada`** (no escribe movimiento, §M4-SHIP.18.5, se respeta): la entrada se infiere de `AuditLog` `action='order.chargeback_inventory'`, `after.outcome='recuperada'`: para cada id de `after.inventoryItemIds` sin movimiento propio de esa vuelta, hecho `picking→listed` con la fecha del registro (el primero), si la pieza venía de un `refund_return`. Sin registro ⇒ `unexplainedPieces`. ⛔ No usar la fecha del reembolso (hasta recuperarse no estaba en existencia).

- Cifras: **a costo** (fin del periodo; serie y matriz), **parado > `idleDays`** (antigüedad desde `createdAt` a esa fecha; serie), **meses de inventario** (`costo / (costo vendido de los 90 días previos / 3)`, `null` sin ventas; «pocos datos» si hay < 90 días), **ganancia si se vende** y valor a precio de venta: **solo hoy**, sin serie ni variación.
- `byLine` (valor con serie, meses, parado), `aging.buckets` de hoy (`_RA` §6.2), `demand` = primeras `rankingSize` filas de `reports/demand-gaps` (solo `super_admin`; clientes que la guardaron y búsquedas; hoy).
- **Accesorios**: fuera del valor, como hoy (`excluded:['accessory']`); se muestran unidades en existencia. Su historia de unidades existe (`AccessoryStockMovement`), la de su costo no.
- Operador: piezas, porcentaje parado y unidades; sin `*Cents`, meses ni demanda. Debajo: «Qué reponer», merma, custodia y **CSV**.

## 3. Operación
- **Envíos que entran** = `ShipmentRequest` de salida (`OUTBOUND_ONLY`: envíos directos y retiros de bóveda) por `requestedAt`; **salen** = por `shippedAt` (como `operations/flow`). No se comparan pedidos contra envíos: un pedido a bóveda no se envía.
- **Horas para enviar** = `shippedAt` menos el momento de pago (`Order.settledAt` en envío directo; en retiro `pickingAt ?? requestedAt`), promedio de los enviados en el cubo; `null` sin envíos. Backend confirma qué marca `pickingAt` antes de usarlo; si no es el pago, usa `requestedAt`.
- **Lo que deja el envío** = `sellingCosts.shippingResultCents` del P&L (misma cifra que la cascada de Finanzas; incluye guías de compras a vendedores, se rotula). Solo `super_admin`.
- Respuesta: `figures{shipmentsIn, shipmentsOut, hoursToShip, shippingResultCents|null}`, `buckets`, `matrix`, `titles` (`ops.backlog|allOut|empty`, `ship.pays|costs`). Colas de hoy: `picking-list/summary` (no cambia con el periodo).

## 4. Marketing
**Medido**: hay GA4 (solo quien aceptó cookies) con sesiones por día y origen y eventos del embudo; pedidos de BD; origen de pedido solo con consentimiento. **No hay gasto en anuncios en ningún modelo ni servicio** (grep en `backend/src` y `prisma`) ⇒ «anuncios por pedido» se quita.
- **Privacidad sin cambios**: la ruta es SOLO `super_admin` (ya ve cifras exactas en el panel, incluido el día por día). Otros roles con `marketing:read` siguen viendo el Resumen de hoy; exportaciones, tokens, correo, `aggregates` y «por día solo totales» (`API_CONTRACT_MKT_DIA.md`) no se tocan. Las otras 8 pestañas quedan. Registra `MarketingAccessLog`.
- **Visitas** = sesiones (no personas: no se suman entre días). Día, semana y mes salen de UNA consulta GA4 por fecha, no una por cubo. **Embudo**: visitas → vieron ficha → carrito → empiezan a pagar → compran, todo eventos GA4 (`FUNNEL_EVENTS`, misma población). **Compran de cada 100** = compras GA4 ÷ sesiones GA4. Pedidos pagados de BD (todos) se muestran aparte.
- **Orígenes** = los del panel: Instagram orgánico, Instagram pagado, Google, asistentes de IA, directo/otros. `origin` filtra visitas y pedidos; el embudo queda total (no existe por origen). «Pedidos por origen» = BD, rotulado «solo quien aceptó la analítica». «Compran de cada 100 por origen» se quita: cruzaría dos formas de atribuir.
- GA4 apagado, caído o fuera de huso CDMX ⇒ `measured:false`, `null` y «sin datos de visitas» (se reintenta al volver a abrir); pedidos siguen. Últimos 3 días rotulados «aún procesando». Meses previos a la medición ⇒ `null`, nunca 0.
- Código: archivos nuevos `marketing-dashboard.{controller,service}.ts`; reutiliza las lecturas y el filtro de tráfico propio del panel; en lo existente solo el alta en el módulo (y visibilidad de método si hace falta), por las ramas en cola.

## 5. Criterios de aceptación (además de TB-1..16)
- **TB-17** Σ pagado por línea = total = `memo.inventoryPurchasesCents`; Σ cubos = total; razón por $100 exacta con alta manual y sin ventas (`null`).
- **TB-18** Inventario con historia sembrada (venta, baja, ajuste, contracargo, reembolso) ⇒ cierres exactos (N ≥ 100); pieza sin movimiento que explique su estado ⇒ contada en `unexplainedPieces`; 1 % ⇒ mes `null`; hoy = `inventory-value`.
- **TB-19** Todo cambio que mete o saca una pieza de «en existencia» queda fechado: movimiento o la inferencia de §2 (lista en el informe, k/N).
- **TB-20** Entran/salen = conteo directo; horas con pago 23:30 MX; retiro de bóveda incluido.
- **TB-21** Marketing: operador, `marketing:read` sin ser dueño, cliente y token ⇒ 403/401; auditor de cruces y candados de privacidad existentes verdes sin editarse.
- **TB-22** GA4 caído: la pantalla responde, sin ceros falsos.
- **TB-23** p95 < 1 s en inventario con 6 000 piezas y 24 meses; marketing < 1 s más la respuesta de GA4 (tope 5 s y luego `measured:false`).

## 6. Ganancia si se vende (QA-TB)
`figures.potentialProfitCents` = Σ (referencia − costo) **solo de piezas con precio**; `figures.saleValueCents` no cambia; `figures.pendingPriceCount` (nombre de `inventory-value`, respeta filtros; operador también) se muestra junto a la cifra: «N piezas sin precio, fuera del cálculo». Sin piezas con precio ⇒ `null`. Misma corrección en `inventory-value.potentialCents` (y sus `breakdown` no cambian); `atCostCents` sigue con TODAS las piezas. Estimada, antes de comisiones e impuestos.

## 7. Exportar a Excel (los 7; dueño 2027-01-01 22:40)
**Botón «Exportar»** en cada reporte → hoja desde abajo: qué (este reporte / los 7); periodo propio, precargado con el de pantalla y sin cambiarla (lo que veo · este mes · mes pasado · 3/6/12 meses · este año · desde/hasta); detalle día/semana/mes; comparar; filtros activos, con «exportar sin filtros».

`GET /admin/reports/export.xlsx?report=summary|finance|sales|purchases|inventory|operations|marketing|all&from&to&groupBy&compare&line&setId&origin&locale=es|en`
- **Misma fuente que la pantalla**: llama a los mismos servicios de los dashboards y solo da formato; ninguna cifra nueva (salvo Marketing, abajo). `line`/`setId` aplican donde la pantalla los admite; cada hoja dice cuáles aplicó. Los CSV de hoy no cambian.
- **Libro**: «Portada» (periodo, comparación, filtros, generado en hora de México, cobertura: `basis`, costos faltantes, meses «no disponible», fotos de hoy) y una hoja por reporte: cifras, tabla por cubo, tabla de cada tarjeta y matriz. Las frases de conclusión no se exportan. Nombre: `tcghunt-<reporte|todos>-<from>_<to>.xlsx`.
- **Celdas**: dinero = número en pesos (`centavos/100`) con formato de moneda; porcentajes = número con formato; `null` = texto «no disponible», nunca 0. Todo texto pasa por `xlsxTextValue` de `marketing/export/cell-safety.ts` y ninguna celda es fórmula. `exceljs`, ya en uso.
- **Rol**: `super_admin` todo. `vault_operator` solo `inventory|operations`, sin columnas de dinero (no vacías: ausentes); `all` y el resto ⇒ 403. Otros ⇒ 403/401. Throttle propio 10/min; auditoría `report.exported` (actor, reporte, periodo, filtros) y `MarketingAccessLog` si lleva Marketing.
- **Marketing NO copia la pantalla** (el archivo se comparte, y `marketing-period.ts` prohíbe rango libre y día fuera de pantalla porque restando dos rangos se despejan cifras ocultas): usa las lecturas de las exportaciones de hoy (`screen('r'|'b', …, 'small_cells')`), un bloque por **mes cerrado completo** dentro del periodo (`groupBy=month`) o por **semana cerrada** (`day|week`). Sin días, sin `origin`, sin `compare=year`; lo no cerrado o parcial no entra y la Portada lo dice (sin ninguno ⇒ hoja «no disponible»).
- **Topes**: `day` ≤ 366 días (más que en pantalla), `week` ≤ 742, `month` ≤ 120; Marketing ≤ 12 meses o 26 semanas. Rebasar ⇒ `400 VALIDATION_ERROR {field:'groupBy', allowed}` antes de generar; en Marketing se toman los más recientes y la Portada lo dice. Nunca recorte silencioso de los demás.
- **GA4 caído o lento** (5 s por consulta, 20 s en total): 200; lo de GA4 sale «no disponible» con nota y el resto del libro completo. Un fallo de la base sí es error: no se entrega un libro a medias.
- **Un libro a la vez por proceso**, sus reportes en serie. Si hay otro, espera hasta 5 s; luego `429 EXPORT_IN_PROGRESS`, `Retry-After: 10`, `details.retryAfterSeconds` ⇒ «se está generando otro archivo» (distinto de `429 RATE_LIMITED`). El turno se libera también si falla.
- **Uso interno** (`report=all`): la Portada dice «Uso interno. Para compartir con Marketing, exporta solo el reporte de Marketing» (solo esa hoja protege celdas pequeñas; ninguna lleva datos de clientes).
- **iPhone**: se descarga como blob autenticado; con `navigator.canShare({files})` se ofrece «Guardar o compartir» (segundo toque si se perdió el gesto), si no, enlace `download`. Botón con estado «generando» y reintento.

**Criterios**
- **TB-24** Cada cifra y tabla del archivo = respuesta del dashboard con los mismos parámetros, al centavo (6 reportes, N ≥ 50).
- **TB-25** Exportar un periodo distinto al de pantalla da ese periodo y no cambia la pantalla ni su URL; «sin filtros» no manda ninguno.
- **TB-26** Operador: solo Inventario y Operación, 0 importes en todo el `.xlsx`; `all` y dinero ⇒ 403; cliente y anónimo 403/401.
- **TB-27** Colección, producto o vendedor que empiece con `= + - @`, tabulador o salto ⇒ texto, 0 fórmulas.
- **TB-28** Marketing: mismas celdas ocultas que la exportación de hoy para ese periodo; auditor de cruces verde; 0 filas diarias o de rango libre.
- **TB-29** GA4 caído: el libro de los 7 sale; topes rebasados ⇒ 400 sin archivo; `null` nunca sale 0.
- **TB-30** iPhone real (Safari): el archivo se guarda y abre en Excel/Numbers (verificación manual declarada).

## 8. Variación por fila, §0-Q y desviaciones (2027-01-02)
Variación (`number|null`, regla de `…_TABLERO.md` §2):
- Compras `byLine[].changeBps` (pagado).
- Inventario `byLine[].costChangeBps` (operador `null`), `.piecesChangeBps`.
- Marketing `byOrigin[].changeBps` (visitas), `.paidOrdersChangeBps`; `funnel[].changeBps` y `funnel[].passBps` (paso ÷ anterior; `null` en el primero o si el anterior es 0). TB-10 incluye estos.

**§0-Q, RATIFICADO** (clase L, 19 ejes): `groupBy` y `compare` en los 5 `…/dashboard`; `line` en finance, purchases, inventory; `origin` en marketing; `report`, `groupBy`, `compare`, `line`, `locale` en `export.xlsx`. `from`/`to` de esas 6 rutas en `NO_ENUM_POR_RUTA` (189→201). `setId` es identificador (404).
**Formas RATIFICADAS:** métrica `contribution` (la que se dibuja con filtro); `setRows` `setId:null` + `name:null` = «Otras» (incluye sin colección); ruleIds `inv.empty|noBase|same|more|less` y `mkt.unmeasured|empty|noBase|same|more|less`.
El detalle plegado de Ventas usa el `groupBy` de la pantalla.
