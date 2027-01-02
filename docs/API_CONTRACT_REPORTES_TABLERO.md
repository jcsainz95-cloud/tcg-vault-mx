# API_CONTRACT_REPORTES_TABLERO.md — §REPORTES-TABLERO, parte 1: marco común, Resumen, Finanzas, Ventas
> **APROBADO** (dueño 2027-01-01 22:39 CDMX, «Sí, los 7 juntos»: los 7 reportes salen en UNA publicación). Parte 2 (Compras, Inventario, Operación, Marketing): `…_TABLERO_2.md`. Extiende `…_REPORTES.md` (`_R`) y `…_REPORTES_A.md` (`_RA`); donde difieran, manda este. Gates qa + seguridad-lead. «Resumen» es el nombre visible de «Junta». Se usa en iPhone: 390 px primero.

## 1. Reglas comunes a los 7
- **Sin schema, migraciones ni jobs** (AUTO: se calcula al abrir; líneas y colecciones salen de la pieza y del catálogo).
- **El navegador no calcula dinero, variaciones ni conclusiones**: recibe centavos, puntos base, tramos de cascada y `ruleId+vars`. Solo formatea (incl. `fmtPct`, `_R` §2; ≥ 900 % ⇒ «×N») y dibuja.
- Días civiles `America/Mexico_City`. Dinero solo `super_admin`; `vault_operator` recibe conteos y todo `*Cents` en `null`.
- **Tira de meses** (fija arriba): 24 meses visibles (12 en celular); tocar = ese mes, arrastrar = rango; flechas desplazan el periodo su propio largo; botones 1/3/6/12 meses y Todo (desde el primer mes con datos). Alturas y meses salen de `GET /admin/reports/months` (`staff`): `{ firstDataDay, months:[{month:'YYYY-MM', netSalesCents|null, orders}] }`, del primer mes con datos al actual (máx. 60), sin filtros; `netSalesCents` = la del P&L (operador: `null`, la altura usa `orders`). Una pasada, sin consulta por mes; el front la guarda 5 min.
- **Periodo = `from`..`to`** (no existe `bucket`: tocar un mes, en tira, gráfica o matriz, cambia el periodo). Defecto: los últimos 6 meses (o los que haya). La URL escribe `preset=custom&from&to` (`all` para Todo). **Enlaces viejos** (`preset=today|7d|30d|month|last-month|quarter|year|all|custom`) abren igual que hoy con `parsePeriod` (`_R` §2, con sus avisos); `preset=year` además pone `compare=year`.
- **Detalle (`groupBy`)**: `day` (periodo ≤ 62 días), `week` (≤ 248), `month` (≤ 120 cubos). Defecto `day` si el periodo toca un solo mes, si no `month`. Pedirlo fuera de rango ⇒ `400 {field:'groupBy'}`; el front desactiva la opción.
- **Comparar** (`compare=prev|year`, defecto `prev`; no hay «no comparar»):

| | `prev` | `year` |
|---|---|---|
| Periodo con `from` = día 1 | −N meses (N = meses que toca); mes en curso: mismos días | −12 meses |
| Otro periodo (enlaces 7/30 días) | mismos días inmediatamente antes | −12 meses |
| Cubo mes | −1 mes (en curso: mismos días) | −12 meses |
| Cubo semana o día | −7 días | −12 meses |

Recorte de día inexistente y `basis` (`complete|partial|none`, `dataSince`): `_R` §2. Con `partial` se muestra la variación rotulada «contra lo que hay»; con `none`, «—».
- Errores: 400/422 como `_R`; `to` > hoy ⇒ 400; `setId` inexistente ⇒ 404; sin rol ⇒ 403 + `user.admin_action_denied`. Throttle y auditoría como `/admin/reports/*`.

## 2. `GET /admin/reports/finance/dashboard` — `super_admin`; sirve las tres pantallas
`?from&to&groupBy&compare&line=sealed|raw|graded|accessory|unassigned|all&setId` (`from`,`to` obligatorios).
```
{ period:{from,to,days,toDate,groupBy}, compare:{mode,from,to,clamped,basis,dataSince}, filters:{line,setId,setName}, firstDataDay,
  figures:{ netSalesCents, grossProfitCents, resultCents|null, contributionCents, orders, avgTicketCents|null, pieces : Delta,
            marginBps:{value,previous,diffBps} }, ticketBasis:'order'|'selection',
  fixedCosts:{configured,missingCount,concepts,labelKey,label,applied}, total: PnlColumn,
  buckets:[{from,to,inProgress,beforeData, values:{<métrica>}, change:{<métrica>:{previous,deltaBps|diffBps|null}}, basis}],
  salesBridge:[{key,label|null,cents}], ordersBridge:[{key:'orders'|'ticket',cents}]|null, waterfall:[{key,cents,startCents,endCents}],
  byLine:[{line, netSalesCents, grossProfitCents, marginBps, previous:{…}, series:[netSalesCents por cubo]}],
  collections:{ points:[{setId,name,netSalesCents,marginBps,pieces}], avgNetSalesCents, avgMarginBps },
  products:[{key,name,setName|null,line,pieces,netSalesCents,previousNetSalesCents|null}],          // rankingSize
  hours:[{weekday,block,orders}],                                   // 7×8 bloques de 3 h
  customers:{returningOrders,newOrders,previousReturningOrders,previousNewOrders,returningBps|null},
  purchasesPaidCents: Delta,
  matrix:{ months:['YYYY-MM'], rows:[{key, values:[…|null], change}], setRows:[{setId|null,name, values:[netSalesCents], change}] },
  titles:{ lead, sub, <tarjeta>: {ruleId,vars} }, costMissingCount, stripeFeeEstimatedOrders, allocationMismatchOrders }
```
`Delta` = `{cents|value, previous…, deltaCents|deltaValue, deltaBps|null}`. Métricas de cubo: `netSales, grossProfit, marginBps, result, orders, avgTicket, pieces`.
- **Variación por fila** (del servidor, `number|null`; fórmula de `deltaBps`; `null` si el anterior es 0/`null` o `basis:'none'`): `byLine[].changeBps` (ventas netas), `.grossProfitChangeBps`, `.marginDiffBps`; `products[].changeBps`; `customers.returningChangeBps`, `.newChangeBps`. Resto: `…_2` §8.
- **Matriz**: los 12 meses que terminan en el mes de `to` (solo desde el primer mes con datos), con los filtros de línea/colección y sin depender del largo del periodo. `change` = periodo elegido contra su comparación. Filas: `netSales, grossProfit, marginBps, result, orders, avgTicket, purchasesPaid` (Resumen) y `netSales, cogs, grossProfit, paymentFee, shipping, fixedCosts, result, resultBps` (estado de resultados). `setRows`: 10 colecciones con más venta en esos meses + «Otras» (`setId:null`).
- **Puente de ventas** (anterior → actual): sin filtro de línea, un paso por línea (≠ 0, de mayor a menor |Δ|); con `line`, por colección: 3 mayores + «Otras» (y «Sin colección» si aplica). Σ pasos = Δ de ventas netas, al centavo.
- **Puente pedidos/ticket** (Ventas): con `S` ventas netas y `N` pedidos, `orders = round_half_away((N1−N0)·S0/N0)` (BigInt) y `ticket = (S1−S0) − orders`: cierra siempre. Se rotula «más/menos pedidos» y «más/menos venta neta por pedido» (no es el «ticket promedio»). `N0=0` o `N1=0` ⇒ `null`.

## 3. Filtros y reparto (una sola regla, `_R` §3)
- Se reparte cada pedido completo entre TODAS sus partidas (mayor residuo) y después se toman las de la línea o colección: envío y comisión filtrados son su parte según lo cobrado, y las partes suman el total al centavo.
- Colección = `sealedProduct.setId` en sellado; si no, `card.setId`. Accesorios y «Sin línea» (`unassigned`) no tienen colección. «Sin línea» cuenta en el total sin filtro y solo se ve si ≠ 0.
- `byLine` ignora `line`; `collections`/`setRows` ignoran `setId` (se resalta la elegida). Todo lo demás respeta ambos.
- **Gastos fijos** no se reparten: con `line` o `setId`, `applied:false`, `resultCents`/`fixedCostsCents` `null`, y se muestra `contributionCents` rotulado «antes de gastos fijos». Sin filtro, `resultCents = contributionCents − fijos` prorrateados por día (también por cubo y por mes de la matriz). Rótulos de faltantes: `_RA` §6.4.
- **Pedidos** = cobrados distintos (`settled|refunded|chargeback`) con ≥ 1 partida de la selección; las líneas no suman el total. **Piezas** = `reports/sales.totals.pieces`.
- **Ticket** = lo que pagó el cliente ÷ pedidos (HECHOS 2026-10-06), igual que `reports/sales`. Con filtro = parte cobrada de la selección ÷ pedidos que la incluyen (`ticketBasis:'selection'`, rotulado).
- **Regresa** = el cliente (`customerKeyOf`) tiene un pedido cobrado anterior a ese.
- **Misma cifra**: ventas netas, ganancia y resultado = P&L por línea en todas las pantallas. Cambio visible, se declara en la PR: Ventas deja de mostrar arriba «ventas antes de reembolsos».

## 4. Títulos con conclusión (los decide el servidor: `ruleId+vars`)
Función pura `dashboard-titles.ts` (mismo patrón que `headline`, `_RA` §2.1; común a las 7). El front tiene la frase completa en `es` y `en` por `ruleId`, con ICU `plural`/`select` (nunca concatena género ni número; `grain` = `month|week|day` elige la variante; meses y montos los formatea él).

| Tarjeta | Reglas (la primera que aplica) |
|---|---|
| Frase principal `lead` | `empty` (sin datos) · `noBase` · `same` (\|Δ\| < 1 %) · `more` · `less`; `ratio` en `vars` si ≥ 900 % |
| Subtítulo `sub` | ganancia `up|down|flat`; margen `held` (\|Δ\| < 0.3 pt) · `up` · `down`; `belowMin` si < `minMarginBps` |
| Gráfica principal | `empty` · `single` (1 cubo) · `flat` (todos los cerrados iguales) · `onlyClosed` (1 cubo cerrado) · `leastBad` (el mejor es negativo) · `peak` (métricas neutras: compras) · `bestWorst` |
| Puente | `noBase` · `flat` (Δ = 0 o < 1 %) · `partOf` (el mayor paso del mismo signo, ≤ Δ: «de ahí viene N %») · `drives` (paso > Δ) |
| Pedidos/ticket | `noBase` · `flat` · `byOrders` · `byTicket` (mayor \|efecto\|; empate ⇒ pedidos) |
| Cascada | `empty` · `keeps` («de cada $100 te quedan $N») · `loses` |
| Productos / clientes | `top` · `returning` · `empty` |

El cubo en curso no compite por mejor/peor. Empates: gana el más antiguo. En métricas «menor es mejor» se invierte. Negativos: «menor pérdida», nunca «mejor ganancia». Operador: ninguna `vars` con dinero.

## 5. Pantallas
Orden en las 7: barra de reportes, tira, (solo Marketing: sus pestañas), filtros y contenido. En las otras 8 pestañas de Marketing no hay tira (usan su selector).
Bajo la tira: Comparar, Línea, Colección, fichas quitables; todo en la URL (`preset,from,to,groupBy,compare,line,setId,metric`). Tocar una cifra cambia la gráfica principal; cada gráfica tiene su tabla; arriba de la gráfica el valor, abajo la variación por cubo (en `year`, columna gris del año pasado).

| Pantalla | Cifras | Tarjetas | Se conserva debajo, plegado |
|---|---|---|---|
| Resumen | ventas netas, ganancia bruta, margen, resultado, pedidos, ticket | principal, puente, líneas en misma escala, matriz, «hoy» (`picking-list/summary`) | colecciones, metas (`launch-metrics`, meta mensual), franja «a la fecha»; `juntaSections` sigue ordenando y ocultando. Operador: solo colas y metas en conteos |
| Finanzas | ventas netas, ganancia bruta, margen, resultado | principal, cascada, estado de resultados (matriz), margen y ganancia por línea | estado completo, tabla por línea, memo, IVA, consolidados, **Card Show** (aparte, no suma), **crédito en tienda**, **CSV**, pestaña **Gastos fijos** |
| Ventas | ventas netas, pedidos, ticket, piezas, margen | principal, pedidos/ticket, cuadrante venta-margen, productos, matriz de colecciones, día×3 h, nuevos/regresan | detalle diario y **CSV** (`reports/sales`, topa 366 días), top cartas/sets/sellado, destino y comprador, reembolsos, «Ventas de hoy» |

Los bloques plegados usan sus rutas de hoy con `from/to`, sin comparación propia, y con `line`/`setId` activos avisan «este bloque muestra toda la tienda».

## 6. Tienda joven (primera venta 2026-10-10)
La tira empieza en oct-2026; los botones de 6/12/Todo toman lo que haya; la matriz trae solo esas columnas. Nov contra oct = «contra lo que hay». `compare=year` queda desactivado («habrá con qué comparar desde oct-2027») y un periodo sin nada anterior muestra cifras y barras sin variación, el puente con «todavía no hay periodo anterior» y sin frases de subida o baja. Nunca 0 % ni ceros antes de la primera venta (`beforeData`).

## 7. Rendimiento
Una lectura por pantalla (+ `months` y colas de hoy). El servidor barre UNA vez `[min(inicio de comparación, inicio de matriz), to]` por día·línea·colección (`pnlLinesBuckets` etiquetando colección, sin fórmula nueva) y agrega en memoria; ninguna consulta por cubo, mes ni colección. Meta p95 < 1 s con 24 meses y 6 000 piezas.

## 8. Criterios de aceptación (qa informa N)
- **TB-1** Sin filtros, `total` = `reports/finance/pnl` del rango y `total.contributionCents` = `finance/pnl.profitCents`: N ≥ 200.
- **TB-2** Σ cubos = `total` por renglón (fijos y resultado incluidos) en `day|week|month`; columna de matriz = P&L de ese mes; `months` = matriz: 0 centavos.
- **TB-3** Σ líneas = total; filtrar línea o colección devuelve su parte exacta (N ≥ 100 con pedidos mixtos, envío, comisión, reembolsos parciales).
- **TB-4** Pedido con 2 líneas: 1 en total, 1 en cada línea.
- **TB-5** Con filtro: resultado y fijos `null` y «antes de gastos fijos».
- **TB-6** Sin filtro, pedidos, piezas y ticket = `reports/sales.totals`.
- **TB-7** Comparaciones con reloj fijo: cada fila de §1, mes en curso, 29-feb, tienda nueva: tramos y `basis` exactos; sin `NaN` ni 500.
- **TB-8** Pedido 23:30 MX cae en su día, mes y bloque.
- **TB-9** Operador, cliente, anónimo: 403/401 en rutas de dinero; respuestas de operador con 0 `*Cents` ≠ `null`.
- **TB-10** Barrido del front: sin aritmética de dinero, porcentajes ni reglas de título.
- **TB-11** URL reproduce la pantalla; 9 enlaces `preset=` viejos abren; tocar mes, línea o colección cambia todo lo filtrable.
- **TB-12** Lo «conservado» sigue visible; CSV idénticos a hoy.
- **TB-13** Ventas netas idénticas en tira, Resumen, Finanzas y Ventas.
- **TB-14** Los dos puentes cierran al centavo en N ≥ 500 casos (con negativos y `N0=0`).
- **TB-15** Cada `ruleId` con ≥ 1 caso y sus bordes (1 cubo, vacío, empate, negativos, en curso), en `es` y `en`, singular y plural.
- **TB-16** p95 < 1 s con 24 meses sembrados; 390 y 1280 px sin desborde de página.
