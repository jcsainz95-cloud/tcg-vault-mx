# API_CONTRACT_REPORTES_A.md — §REPORTES-A («Informe de una página», 7 áreas, UNA fase)
> Anexo de `API_CONTRACT_REPORTES.md` (= `_R`). Decisión: HECHOS 2026-12-10 («Reportes: opción A…», «…TODO en una sola fase…»). Diseño: `docs/mockups/reportes-a-LEEME.md` y `reportes-a-*.png`. Centavos enteros MXN; `Delta`, `basis`, `kind`, `fmtPct`, periodo y huso = `_R` §2. Gates qa + seguridad-lead. Schema aditivo con migración.

## 1. Regla AUTO
- (a) Sin jobs nuevos: todo se calcula al abrir. (b) Sin proveedor externo: nada que reintentar; si una lectura falla, solo su sección muestra error. (c) Dato dudoso ⇒ contador en la misma cifra (`costMissingCount`, `priceMissingCount`, `fixedCosts.missingCount`), nunca lista. (d) Líneas, sets, meses, secciones y rankings salen de los datos; las constantes viven en ajustes (§3).
- **Excepción AUTO (costo para el dueño):** los importes de gastos fijos no se infieren: los captura UNA vez (≈ 12 números) y rigen «hasta que cambien»; sin captura el resultado se rotula «parcial».
- El servidor decide qué ve cada rol (403 o `null`); el front no filtra ni calcula umbrales; operador: jamás un `*Cents`. Ninguna tabla ni CSV desaparece: van en `<details>`.

## 2. Titular y etiquetas — `GET /admin/reports/headline` (nueva, `staff`)
`?area=junta|finanzas|ventas|compras|inventario|operacion|marketing&from&to&kind` (`area` ausente ⇒ `junta`; `inventario|operacion` ignoran periodo; `marketing` NO acepta `from/to/kind` (400): usa `weekStart` (lunes `YYYY-MM-DD`) | `week` (`YYYY-Www`) | `month`, y sin ellos la última semana cerrada, igual que `GET /admin/marketing/panel`). Los ajustes efectivos de §3 los lee el front con `GET reports/settings`. El servidor NO manda texto: solo `ruleId` + `vars` (§2.1).
```
{ period, previousPeriod, basis, dataSince, area, headline: { ruleId, vars } | null, supporting: [{ ruleId, vars }] (0..3: ≤ 2 de apoyo + `partialNote`),
  figures: { <clave>: { valueKind: cents|count|bps|days, label } },
  goal: { monthlyCents, targetCents, progressCents, progressBps|null } | null }
```
`label` ∈ `good|flat|attention|noCompare|snapshot|info|aboveGoal|belowGoal|belowMinMargin`. **Función pura** `buildHeadline(area, inputs, settings)`: sin reloj, azar, red ni IA; `inputs` = las MISMAS lecturas de la pantalla (`pnl`, `reports/sales`, `picking-list/summary`, `inventory-value`, `aging`, `buylist/profit`, `r1`); mismo input ⇒ mismo texto.
**Reglas (la primera que se cumpla; `U`=`attentionBps` 500, `M`=`marginDropBps` 100; sobre el `deltaBps` ya redondeado). Cifra principal: Junta/Finanzas/Ventas `netSalesCents`; Compras `paidCents`; Operación vencidas; Marketing visitantes.**
| # | `ruleId` | Condición |
|---|---|---|
| 1 | `noBase` | `basis:'none'`, `deltaBps:null` o sin tramo anterior («aún no hay con qué comparar: llevas {value} en {period}») |
| 2 | `moreButLessMargin` | solo P&L (Junta, Finanzas, Ventas): Δ ≥ 0 y `marginBps − previous.marginBps ≤ −M` |
| 3 | `up` | Δ ≥ +U |
| 4 | `down` | Δ ≤ −U |
| 5 | `flat` | resto |
Textos (es/en) = `messages/{es,en}.json` `admin.reports.headline.rules` (cliente) y `headline-phrases.ts` (referencia del servidor); la tabla no los repite. Variante por área: el cliente busca `rules.<area>.<ruleId>` y si no existe `rules.<ruleId>` (hoy `compras.*` y `marketing.*` para 3/4/5). `{prev}` = rótulo `compare.*` de `previousKind` (`_R` §2); `{delta}` = `fmtPct(|deltaBps|)`. Bordes: Δ=+U ⇒ 3; Δ=−U ⇒ 4; Δ=−U+1 ⇒ 5; caída de margen = M ⇒ 2. Cambiar `U`/`M` cambia la regla del mismo caso.
**Apoyo (máx. 2, en orden):** Finanzas `perHundred` (se omite si `netSales ≤ 0`); Ventas `moreOrders`/`higherTicket` (Δ ≥ U); Compras `guidesPay`/`guidesCost` (signo de `guideMarginCents`); P&L `topLine`, `lineDown` (línea cuyo resultado más baja), `ops` (`toReplaceOverdue>0` o `stuckRefunds>0`); Inventario (foto, sin Δ ni `noBase`) titular `stock` + apoyo `idle`; Operación `opsClear`/`opsOverdue` + `ops`; Marketing `funnelDrop` («cifras de la semana», no «tasa de conversión»). `basis:'partial'` añade `partialNote` **después** (total ≤ 3 elementos: 2 de apoyo + la nota).
### 2.1 Servidor ⇄ cliente (forma EXACTA; manda el servidor, `headline.ts`)
`vars`: `Record<string, string|number|boolean|null>`; el cliente da formato por **sufijo**: `*Cents` ⇒ pesos (quita el sufijo: `costCents`→`{cost}`), `*Bps` ⇒ `fmtPct` (`shareBps`→`{share}`), `*Step` ⇒ paso del embudo, `line`/`lowLine` ⇒ clave de línea, `since` ⇒ fecha, resto tal cual; `null` ⇒ «—». Los textos usan los nombres SIN sufijo. `value` + `valueKind` (`cents|count`): el cliente formatea `{value}` según `valueKind` (nunca asume pesos). `{prev}` y `{period}` salen de `previousKind`/`period`.
| `ruleId` | `vars` del servidor |
|---|---|
| `noBase` | `value, valueKind, periodKind` |
| `up/down/flat/moreButLessMargin` | `value, valueKind, deltaBps, previousKind, clamped, toDate` |
| `perHundred` | `x` (pesos enteros de cada $100 = `round_half_away(bps/100)`), `afterFixed` (bool ⇒ «después» si true) |
| `moreOrders/higherTicket` | `deltaBps` |
| `topLine` | `line, shareBps, marginBps, lowLine, lowMarginBps` (`low*` null si coincide) |
| `lineDown` | `line, deltaCents` (negativo) |
| `ops` | `toReplaceOverdue, stuckRefunds` |
| `guidesPay/guidesCost` | `guideMarginCents` (con signo; el cliente muestra el valor absoluto en `guidesCost`) |
| `stock` | `atReferenceCents, atCostCents, pendingPriceCount` |
| `idle` | `idleDays, pieces, costCents, shareBps` |
| `restock` (operador en `inventario`; sustituye a `stockPieces`, que se elimina) | `toRestockCount` (entero ≥ 0, nunca `null`: = `PickingListSummary.toReplace` = `replacementCase.count({status:'open'})`, `shipment-prep.service.ts:1086`; mismo número que «Por reponer» de Operación y `StockView.tsx:175`; solo conteo, sin dinero) |
| `notMeasured` (solo `marketing`, GA4 apagado o sin datos de la semana; texto «aún no medimos esta semana», nunca una cifra) | `{}` |
| `opsClear` / `opsOverdue` | `{}` / `n, days` (`days`=antigüedad del caso abierto más viejo, `null` ⇒ «—») |
| `funnelDrop` | `fromStep, toStep, lostBps` (claves `view_item, add_to_cart, begin_checkout, orders`) |
| `partialNote` | `since` |
`figures` por área (clave = campo del servidor; sin clave ⇒ la cifra no lleva etiqueta): junta/finanzas `netSalesCents, grossProfitCents, marginBps, resultCents`; ventas `netSalesCents, orders, avgTicketCents, refundsCents`; compras `paidCents, retainedFeeCents, profitCents, recoveredBps`; inventario `atReferenceCents, atCostCents, pendingPriceCount, potentialCents, custodyCents, idleCostCents`; inventario/operador `toRestockCount`; operación `toReplaceOverdue, ship, vault, stuckRefunds, oldestOverdueDays`; marketing `visitors, igSessions, carts, orders`. Respuesta: `period/previousPeriod` `null` en `inventario|operacion` (`basis:'none'`) y en `junta` del operador; `dataSince` (top-level, `string|null`) acompaña a `basis:'partial'`; en `marketing` `period` suma `label` y `timezone`. `comparison.total.netSalesCents|grossProfitCents|resultCents|fixedCostsCents` de `pnl` = `Delta` (`cents, previousCents, deltaCents, deltaBps|null`), misma forma que el resto de renglones (`reports-finance.service.ts:119`).
**Etiquetas.** Subir es malo en reembolsos, descuentos, costo de lo vendido, costo de guías, vencidas y dinero parado (`ef=−Δ`; si no `ef=Δ`): `noCompare` si `basis:'none'`/`deltaBps:null`; `snapshot` (foto de hoy); `info` (compras pagadas); `ef ≥ 0` `good`; `−U<ef<0` `flat`; `ef ≤ −U` `attention`. Margen: caída ≥ M `attention`, menor `flat`, ≥ 0 `good`. `marginBps < minMarginBps` ⇒ `belowMinMargin` (gana); con meta, ventas netas ⇒ `aboveGoal` si `progressCents ≥ targetCents`, si no `belowGoal`.
**Rol.** Operador: `operacion|inventario` solo conteos; `junta` ⇒ 200 con `headline:null, supporting:[], figures:{}, goal:null`; `finanzas|ventas|compras` ⇒ 403; `marketing` = permiso `marketing_read` (`super_admin` implícito; operador solo con fila `UserPermission`; si no, 403). `inventario` del operador (aprobado en maqueta `reportes-a-LEEME.md`): titular `restock` (`supporting:[]`; backend toma `toRestockCount` de `prep.summary(role, now).toReplace`, ⛔ `null`/«—» permanente), `figures:{toRestockCount}` y la pantalla muestra SOLO «Por reponer» en unidades (sin `pendingPriceCount`/`idlePieces`/antigüedad). `marketing` sin medición: `headline:{ruleId:'notMeasured',vars:{}}`, `basis:'none'`, `supporting:[]` y cada cifra de `figures` = `null` (jamás 0; la UI pinta «—»); sin `funnelDrop`. Se recupera sola cuando GA4 devuelve datos. Sin sesión 401.
**Meta prorrateada:** `targetCents` = Σ por mes civil MX de `goal×días del periodo en el mes/días del mes` con el prorrateo exacto de `_R` §4 (día d: `floor(m·d/N)−floor(m·(d−1)/N)`); «a la fecha» = días transcurridos; `progressCents` = `netSalesCents`; `progressBps = bpsOf(progress,target)`. Frases en `messages/{es,en}.json` (`admin.reports.headline.*`); % con `fmtPct`.

## 3. Ajustes — `GET/PUT /admin/reports/settings` (nueva; fuera de `/admin/settings`, que es `staff`)
Filas de `ConfigSetting` (sin schema; patrón `SettingKey`: clave + defecto + validador). `PUT /admin/settings` con estas claves ⇒ 422 y `GET /admin/settings` no las lista.
| Campo | Clave | Defecto | Validación (422 `VALIDATION_ERROR`, `details.field`) |
|---|---|---|---|
| `attentionBps` | `reports_attention_bps` | 500 | entero 1..5000 |
| `marginDropBps` | `reports_margin_drop_bps` | 100 | entero 1..2000 |
| `minMarginBps` | `reports_min_margin_bps` | `null` | entero 0..10000 o `null` |
| `monthlyGoalCents` | `reports_sales_goal_month_cents` | `null` | entero 1..10 000 000 000 o `null` |
| `idleDays` | `reports_idle_days` | 90 | entero 7..730 |
| `juntaSections` | `reports_junta_sections` | todas, en este orden | arreglo sin repetidos de `trend|byLine|topSets|goals|toDate|queues` (cifras y titular van siempre primero); `[]` válido; id desconocido 422 |
| `rankingSize` | `reports_ranking_size` | 5 | entero 3..20 |
- `GET` (`staff`): `{ settings, defaults, updatedAt:{campo:ISO|null} }`; al operador solo `juntaSections` (a `goals|queues`) y `rankingSize`. `PUT` (`super_admin`; operador 403): cuerpo parcial; ausente = no cambia; `null` = defecto (borra la fila); clave desconocida 400; una transacción; mismos valores ⇒ 200 sin auditoría.
- Auditoría `AuditLog`: `action:'report_settings.updated'`, `entityType:'report_settings'`, `before/after` solo de lo cambiado. Afecta de inmediato etiquetas y titular de cualquier periodo. Metas de lanzamiento: `launch-metrics.goals`.

## 4. Áreas: cifras, gráfica → pregunta, campo exacto, rol
Cada cifra = valor + `Delta` + «antes $X» + `label` (de `headline.figures`). «Tabla» = la de hoy, plegada (CSV intacto).
- **Junta.** Cifras de `GET /admin/reports/finance/pnl`: ventas netas `total.netSalesCents`, ganancia bruta `total.grossProfitCents`, margen `total.marginBps`, resultado (`total.resultCents` si `fixedCosts.configured>0`; si no `total.contributionCents` «antes de gastos fijos»). Gráficas: línea acumulada vs tramo anterior «¿vas adelante?» (2 × `pnl/series?groupBy=day&cumulative=1`: actual y `previousPeriod`); barras pareadas `netSalesShareBps` vs `contributionShareBps` por línea «¿qué línea deja el dinero?»; sets `reports/sales.top.sets`; metas (`goal` solo dueño; `GET /admin/reports/launch-metrics`, que pasa a `staff` por ser solo conteos `users, salesSettled, buylistPaid, withdrawalsNoDispute, goals`); franja «a la fecha» (4 × `pnl/series?groupBy=month|quarter|semester|year&count=1`); colas `picking-list/summary`. Secciones y orden = `juntaSections`. Operador: solo `queues` y `goals` en conteos, sin titular.
- **Finanzas** (403 al operador). Las 4 cifras. Cascada `grossSalesCents → resultCents` «¿a dónde se va cada peso?» (pasos `discounts, refunds, cogs, paymentFee, shippingResult, fixedCosts`, solo ≠ 0); barras por línea con `comparison.byLine` «¿qué línea aporta más?»; columnas mes/trimestre/semestre/año (`pnl/series` de calendario; en curso rayado por `toDate`) «¿crece el negocio?». Tablas: P&L por línea, memo, gastos fijos.
- **Ventas** (403). `reports/sales.totals` (ventas netas, pedidos, ticket, reembolsos). Acumulado vs anterior; `bestDays.byWeekday` «¿qué días se vende?»; `top.*` a `rankingSize`; `customers`, `mix.*`; avance de `goal`.
- **Compras** (403). `memo.inventoryPurchasesCents` (pagado), `totals.buylist`, `buylistShippingFeeRetainedCents`, `buylistGuideMarginCents`, ganancia `buylist/profit.totals.profitCents`. `total.cogsCents` vs `memo.inventoryPurchasesCents` «¿repones al ritmo que vendes?»; tarifa vs guías `memo.buylist` «¿se pagan solas?»; `buylist/series` «¿cuándo compras?»; pagado vs `recoveredBps`.
- **Inventario** (foto de hoy: sin periodo ni Δ). Cifras: `inventory-value` `atReferenceCents`, `atCostCents`, `pendingPriceCount`, **`potentialCents` = referencia − costo** (aditivo, del servidor), `custody-value`, `aging.idle.costCents`. Gráficas: referencia vs costo; **antigüedad** `aging.buckets` con raya en `idleDays` «¿cuánto dinero está parado?»; «Qué reponer» (lista actual a `rankingSize`); merma `aging.shrinkage90d`. Operador: «Por reponer» y piezas de antigüedad.
- **Operación.** `picking-list/summary`: `toReplaceOverdue`, `ship`, `vault`, `stuckRefunds`, `oldestRequestedAt`/`oldestOpenCaseAt`. Barras de colas con antigüedad «¿qué urge hoy?»; entran vs salen por día `operations/flow`; solo dueño: envío cobrado vs costo (`reports/sales totals.shipping`, `shippingResultCents`) «¿se paga solo?». Operador: colas, antigüedades, flujo y titular `ops*`, sin importes.
- **Marketing** (selector propio). `r1` (visitantes, sesiones de Instagram, carrito, ventas), embudo, barras por día (`ResumenCharts.tsx`), avisos, origen `r2`; `r3` solo con `privacy:'exact'`. Rol del panel.
- **Aditivos en `pnl`:** cada `PnlColumn` de las 5 líneas suma `netSalesShareBps` y `contributionShareBps` = `round_half_away(columna·10000/own.total.<renglón>)` (`null` si total ≤ 0; pueden ser negativos). `pnl/series?groupBy=day|week&cumulative=1`: cada cubo suma `cumulative:{netSalesCents,grossProfitCents,contributionCents}` desde `period.from` (el último = `total`).

## 5. Fronteras (todo endpoint de este anexo)
1. **Periodo anterior** = `_R` §2 (`kind`, `clamped`, `basis`); meta, fijos y cohortes usan el mismo `previousPeriod`.
2. **Huso** `America/Mexico_City`, semiabierto; cubos diarios en día MX (23:30 MX cae en su día). Fechas inválidas: `_R` §2.
3. **«A la fecha»** (`period.toDate`): meta y fijos por días transcurridos; rótulo del servidor.
4. **Sin datos:** `basis:'none'` ⇒ `noBase`; Δ `null` = «—» (nunca 0 %); sin ventas ⇒ `marginBps` y participaciones `null`; series con todos los días en 0; denominador 0 ⇒ `null`.
5. **Parcial:** `basis:'partial'` ⇒ `partialNote`; antes de 2020 ⇒ ceros. **Foto de hoy** (`aging`): `asOf` = hoy MX; ignora `from/to`.

## 6. Los 4 datos nuevos (`GET`, `super_admin` salvo nota; centavos enteros; `period/previousPeriod/comparison` de `_R` §2)
### 6.1 (a) `GET /admin/reports/buylist/profit?from&to&kind`
Cohorte = `SellRequest` pagadas con `paidAt` en el periodo; piezas = `InventoryItem.sourceSellRequestItemId`; «vendida» = en un `OrderItem` de pedido `settled` (no `refunded`) **a la fecha de consulta** (rótulo «de lo comprado en el periodo, lo ya vendido a hoy»). Ingreso por pieza = neto sin IVA y con descuento (reparto de `_R` §3); costo = `acquisitionCostCents − acquisitionCostIvaCents` (nulo ⇒ 0, suma a `costMissingCount`).
`{ period, previousPeriod, comparison, totals:{ requestsPaid, paidCents (Σ payoutNetCents), piecesBought, piecesSold, piecesUnsold, soldRevenueNetCents, soldCostCents, retainedFeeCents, guideCostCents, profitCents, marginBps|null, recoveredBps|null }, potential:{ pieces, costCents, listCents, potentialCents }, requests:[{ requestId, folio, paidAt, paidCents, piecesBought, piecesSold, profitCents }] (50 máx., `profitCents` asc), costMissingCount }`.
`profitCents = soldRevenueNetCents − soldCostCents − guideCostCents + retainedFeeCents` (guía y tarifa de la solicitud completa; lo no vendido va APARTE en `potential`, rotulado, fuera de la suma); `recoveredBps = soldRevenueNetCents/paidCents`; `Delta` en `paidCents`, `profitCents`, `soldRevenueNetCents`. Índice `SellRequest @@index([paidAt])`; el enlace usa el `@unique` de `schema.prisma:1283`.
### 6.2 (b) `GET /admin/reports/inventory/aging` (`staff`)
Inventario propio en venta (mismo predicado y MISMA función que `inventory-value`; accesorios fuera: `excluded:['accessory']`). Antigüedad = días MX desde `InventoryItem.createdAt` hasta `asOf`.
`{ asOf, idleDays, buckets:[{ key:'0-30'|'31-60'|'61-90'|'91-180'|'181+', pieces, costCents, listCents }], byLine:{ sealed, raw, graded: buckets[] }, total, idle:{ days, pieces, costCents, listCents, shareBps|null }, cogs90Cents, daysOfInventory:number|null, shrinkage90d:{ pieces, costCents }, costMissingCount, priceMissingCount }`.
`idle` = piezas con antigüedad `> idleDays` (ajuste). `daysOfInventory = total.costCents/(cogs90Cents/90)` a 1 decimal, `null` si `cogs90Cents=0`; `cogs90Cents` = `cogsCents` del P&L de los 90 días MX hasta ayer; `shrinkage90d` = fuente de `finance/shrinkage`. Operador: `pieces` y `shareBps`; todo `*Cents` y `daysOfInventory` `null`. Σ cubos = `total` = lo que suma `inventory-value`.
### 6.3 (c) Series diarias
- `GET /admin/reports/buylist/series?from&to&groupBy=day|week`: `{ period, buckets:[{ from, to, requestsPaid, paidCents, retainedFeeCents, guideCostCents }], total }` por `SellRequest.paidAt` en día MX (misma función de `pnl-core.ts:443-458`). Σ `paidCents` = `memo.inventoryPurchasesCents`; Σ tarifa y guías = `memo.buylist`. `day` > 366 días ⇒ 400.
- `GET /admin/reports/operations/flow?from&to` (`staff`, conteos): `{ period, days:[{ day, ordersIn, shipmentsIn, shipmentsOut }], total }` con `Order.settledAt`, `ShipmentRequest.requestedAt` y `.shippedAt` (`schema.prisma:1994,1996`; sin tabla nueva). > 366 días ⇒ 400. Índices `ShipmentRequest(requestedAt)` y `(shippedAt)`.
### 6.4 (d) Gastos fijos y resultado después de gastos fijos
Se construye tal cual `_R` §4 (rutas `/admin/fixed-costs`, errores `FIXED_COST_*`, prorrateo exacto por día, lista precargada, pesos) con estas decisiones:
- **Schema:** `FixedCostConcept { id uuid; name; nameKey @unique (minúsculas, sin espacios dobles); presetKey? @unique; archivedAt?; createdAt; createdById? }` y `FixedCostAmount { id uuid; conceptId → concept (onDelete Restrict); effectiveMonth @db.Date; monthlyCents Int; createdAt; createdById?; @@unique([conceptId, effectiveMonth]); @@index([effectiveMonth]) }`. Migración `<UTC>_reports_a_fixed_costs`: tablas, `CHECK ("monthlyCents" >= 0)`, `CHECK` de día 1 en `effectiveMonth`, `INSERT … ON CONFLICT ("presetKey") DO NOTHING` con la lista de `_R` §4 (sin montos). Reversa `DROP TABLE`.
- **Archivar:** `DELETE /admin/fixed-costs/:id` cuenta desde el MES del archivado (periodos pasados no cambian); cambiar el monto de un archivado ⇒ 409 `FIXED_COST_ARCHIVED`. `GET /admin/fixed-costs` suma `missingCount` y por concepto `archived`.
- **Captura:** Finanzas › pestaña «Gastos fijos» (concepto, monto vigente, «Cambiar desde…», «Archivar», «Agregar»); `super_admin`; auditoría `fixed_cost.*`. Única entrada manual de este anexo.
- **Periodos:** monto del mes = última fila con `effectiveMonth ≤ mes`; fijos del periodo = Σ por mes civil MX y concepto con prorrateo por día (mes completo = monto exacto; el tramo anterior igual).
- **Resultado:** `PnlColumn` de `total`, `own.total` y `previous.total` pasa de `null` a `fixedCostsCents` (≥ 0) y `resultCents = contributionCents − fixedCostsCents`. `PnlReport` y `CalendarBucket` suman `fixedCosts:{ configured, missingCount, concepts }` (activos con monto / sin monto / total); `Renglón` suma ambos. El invariante `total.contributionCents == profitCents` NO cambia. Rótulo (del servidor): `configured=0` «Resultado antes de gastos fijos»; `missingCount=0` «Resultado»; `missingCount>0` «Resultado (parcial: faltan {n} gastos fijos por capturar)».

## 7. Permisos y migraciones (todo aditivo)
Dinero (`profit`, `buylist/series`, fijos, `headline` finanzas/ventas/compras) = `super_admin`; `staff` solo `GET reports/settings`, `headline` (`operacion|inventario|junta`), `inventory/aging`, `operations/flow`, recortados a conteos. Operador en ruta de dinero ⇒ 403 `FORBIDDEN` + `user.admin_action_denied`. Migraciones `<UTC>_reports_a_fixed_costs` y `<UTC>_reports_a_indexes` (3 `CREATE INDEX` sin `CONCURRENTLY`; `OrderItem.inventoryItemId` solo si backend mide que falta); reversa `DROP`. Ajustes sin migración.

## 8. Criterios de aceptación (cada uno con su N en el informe de qa)
- **RA-1** `buildHeadline`: ≥ 40 casos (5 reglas × 7 áreas; bordes ±U, ±U∓1, caída = M y M−1; `deltaBps:null`; `basis` none/partial/complete; 0-3 apoyos) ⇒ `ruleId/vars` exactos, **40/40**; dos corridas idénticas; con otros `U/M` ≥ 4 casos cambian de regla.
- **RA-2** cada `ruleId` en `es` y `en` con las mismas variables; sin `undefined`/`{` al renderizar; barrido de `%` (M-9 de `_R`). Matriz de etiquetas (subir bueno/malo × Δ −U−1, −U, −1, 0, +1 × `basis`) exacta; `minMarginBps` y meta sustituyen.
- **RA-3** roles (§7): cada ruta nueva como operador/cliente/anónimo; respuestas de operador recorridas: **0** `*Cents` ≠ `null`.
- **RA-4** ajustes: bordes por campo (0, 1, máx., máx.+1, no entero, `"x"`, `null`) ⇒ aceptado/422 exacto; PUT parcial no toca el resto; mismos valores ⇒ 0 filas de auditoría, cambio ⇒ 1 fila; `PUT /admin/settings` con esas claves ⇒ 422.
- **RA-5** meta: mes completo = meta exacta; Σ de cualquier partición = meta (0 centavos).
- **RA-6** `buylist/profit`: ≥ 6 solicitudes sembradas (toda vendida, parcial, nada, sin costo, con descuento, fuera de periodo) ⇒ `profitCents` al centavo; `potential` fuera de la suma.
- **RA-7** `inventory/aging`: Σ cubos = `total` = `inventory-value` (N ≥ 20 BD); fronteras 30/31, 90/91, 180/181; `idleDays=60`; `cogs90Cents=0` ⇒ `null`; `EXPLAIN` sin `Seq Scan` con 50 000 piezas.
- **RA-8** `buylist/series` Σ = `memo` en **200/200** rangos aleatorios; compra 23:30 MX en su día; `operations/flow` = conteo directo; > 366 días ⇒ 400; `cumulative` final = `total`.
- **RA-9** fijos: CR-9..12 de `_R`; Σ de cualquier partición = suma (N ≥ 200, 0 centavos); un cambio no altera meses pasados; los 4 rótulos de §6.4; `resultCents = contributionCents − fixedCostsCents` en N ≥ 200; `contributionCents == profitCents` intacto; migración 2 veces ⇒ mismas filas; mismo nombre con otras mayúsculas ⇒ 409.
- **RA-10** participaciones: fórmula en N ≥ 100 BD; un `productType` nuevo aparece sin código. Fronteras de §5 con reloj fijo (`toDate`, `clamped`, sin ventas, `none`/`partial`, tienda nueva): sin 500 ni `NaN`.
- **RA-11** dinámico: ningún umbral, meta, línea ni tamaño de ranking en `frontend/src/**/reports/**` (barrido); `rankingSize` 3 y 20 ⇒ N filas y el resto en la tabla; `juntaSections` reordenado ⇒ la Junta pinta eso.
- **RA-12** 7 áreas × 1280/390 px: titular, 4-5 cifras, secciones-pregunta con UNA gráfica y tabla en `<details>`; `aria-label`; nunca solo color (E2E, N=14).
- **RA-13** `prisma migrate diff` vacío; reversa probada; integración COMPLETA del backend en local antes de la PR.
**Fuera de alcance:** caja disponible, dinero comprometido, recompra a 90 días, marketplace, dólares en gastos fijos.

## 8-bis. Clasificación §0-Q (C-EQ-1) de este anexo
| Ruta | Parámetro | Clase |
|---|---|---|
| `GET reports/headline` | `area` | **L** (`HEADLINE_AREAS`; ausente ⇒ `junta`, otro ⇒ 400) |
| `GET reports/headline`, `buylist/profit` | `kind` | **L** (`PERIOD_KIND_VALUES`) |
| `GET reports/buylist/series` | `groupBy` | **L** (`day|week`) |
| `headline` (`weekStart`/`week`/`month`), `from/to`, `launch-metrics` | — | fechas, no enum |
Backend: REGISTRO 119→123 y `NO_ENUM_POR_RUTA` +15 ya hechos (STATUS «Backend»); `enum-query-axes` debe seguir verde.

## 8-ter. Cambios pendientes por rol (decididos PROJECT > contrato > código)
**Backend:** (1) `headline.ts:238` `xCents`→`x` = `round_half_away(bpsOf(...)/100)` en pesos (hoy manda bps con nombre `Cents`) y `headline.ts:321-323` `from/to`→`fromStep/toStep`, `lostBps`; ajustar `headline-phrases.ts` y pruebas RA-1. (2) `GET /admin/reports/launch-metrics` a `staff` (`admin.controller.ts:618` clase `@Roles(super_admin)` ⇒ el operador recibe 403 hoy); solo conteos. (3) `headline.ts:vars` ya cumplen §2.1; `HeadlineItem.vars` conserva `boolean`. (4) `opsOverdue.days`: medir que `oldestOpenCaseAt` (`headline.service.ts:91`) sea del caso VENCIDO; si no, usar la antigüedad del más viejo vencido (**NO MEDIDO**).
**Frontend:** (1) `lib/reports/headline.ts:21-30`: formatear `value` por `valueKind` (hoy `value` pasa crudo; el mock usa `valueCents`), resolver `lowLine` como línea, `afterFixed` ⇒ clave `perHundredAfter`, `{prev}` por `previousKind` (+`clamped`,`toDate`) con respaldo en fechas, `guideMarginCents` en valor absoluto para `guidesCost`. (2) `messages/{es,en}.json` `headline.rules` (`es.json:8244-8265`): renombrar `financeShare/financeShareAfter`→`perHundred`/`perHundredAfter`; añadir `stockPieces`, variantes `compras.*`/`marketing.*` de `up|down|flat`; placeholders sin sufijo del §2.1 (`share, margin, cost, atReference, atCost, pendingPrice, pieces, idleDays, toReplaceOverdue, stuckRefunds, guideMargin, fromStep, toStep, lost`); `steps` con `view_item, add_to_cart, begin_checkout, orders`. (3) Claves de `figures` = las del servidor (`netSalesCents, grossProfitCents, marginBps, resultCents, paidCents, retainedFeeCents, profitCents, atReferenceCents, pendingPriceCount, custodyCents…`; `PnlFigures.tsx:32-44`, `PurchasesView.tsx:71-75`, `StockView.tsx:103-107`, `OpsView.tsx:65-69`); `requestsPaid`, `guideMargin`, `shippingResult` sin etiqueta. (4) Marketing: `ResumenScreen.tsx:190` y `lib/api/reports-a.ts:28-29` mandan `weekStart` (no `from/to`, 400). (5) `types/reports-a.ts:17` `vars` admite `boolean`; `HeadlineDTO` suma `dataSince`; `supporting` hasta 3. (6) `BoardView.tsx:66` `launch-metrics` ya no es solo dueño (tras backend 2); el mock del operador sin `*Cents`. (7) mocks/pruebas (`reports-a.ts`, `reports-kit.test.tsx:19-24`) a la forma del §2.1.

## 9. Preguntas abiertas
Ninguna bloquea. Defaults: meta mensual y margen mínimo vacíos (los fija el dueño); «ganancia de compras» = cohorte por fecha de pago (si prefiere «lo vendido en el periodo» cambia solo la cohorte).
