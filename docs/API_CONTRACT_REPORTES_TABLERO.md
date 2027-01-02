# API_CONTRACT_REPORTES_TABLERO.md — §REPORTES-TABLERO, entrega 1: Resumen, Finanzas, Ventas
> **PROPUESTO** (dueño 2027-01-01, «que todo sea tipo Dashboard de BI»; la muestra navegable no está aprobada: no se construye hasta que lo esté). Extiende `…_REPORTES.md` (`_R`) y `…_REPORTES_A.md` (`_RA`); donde difieran, manda este. Módulos de dinero ⇒ gates qa + seguridad-lead. «Resumen» es el nombre visible de «Junta» (misma ruta).

## 1. Qué basta y qué se agrega
- **Nuevo:** `GET /admin/reports/finance/dashboard`, UNA lectura para las tres pantallas (cifras, serie por cubo y por línea, comparación, colecciones y detalle de ventas). `pnl/series` no sirve: no filtra por colección y su `groupBy=month` ignora `from/to`.
- **Cambiados (aditivo):** enum `kind` suma `months` y `week` (§3) en todo endpoint que ya lo acepta; `reports/headline` área `ventas` toma `netSalesCents` del P&L (§5).
- **Sin cambio:** `/admin/finance/{pnl,iva,export.csv}`, `reports/sales{,/export.csv}`, `reports/finance/pnl{,/series}`, `fixed-costs*`, `headline`, `settings`, `launch-metrics`, `picking-list/summary`.
- **Sin schema, migraciones, jobs ni proveedores** (AUTO: se calcula al abrir; líneas y colecciones salen de la pieza y del catálogo; un set nuevo aparece solo).

## 2. `GET /admin/reports/finance/dashboard` — solo `super_admin`
| Parámetro | Valores (ausente) |
|---|---|
| `from`,`to` | `YYYY-MM-DD` MX, ambos o ninguno (ninguno = «Todo»: de `firstDataDay` a hoy, `compare=none`) |
| `kind` | como `_R` §2 más `months`,`week` (`span`) |
| `groupBy` | `day|week|month` (`day` si el periodo tiene ≤ 45 días, si no `month`) |
| `compare` | `prev|year|none` (`prev`) |
| `line` | `sealed|raw|graded|accessory|unassigned|all` (`all`) |
| `setId` | id de colección del catálogo (sin filtro) |
| `bucket` | `from` de un cubo de la respuesta: el mes, semana o día tocado |

**Topes:** `day` ≤ 366 días, `week` ≤ 742, `month` ≤ 120 cubos; sin otro tope de periodo. Excederlos ⇒ `400 {field:'groupBy'}`; el front desactiva la opción y sube a la siguiente.
**Errores:** 400/422 como `_R` §2-§3; `bucket` que no inicia un cubo ⇒ 400; `setId` inexistente ⇒ 404; `to` > hoy ⇒ 400. No `super_admin` ⇒ 403 + `user.admin_action_denied`. Throttle y auditoría como `/admin/reports/*`.

```
{ period:{from,to,kind,days,timezone,toDate,groupBy}, filters:{line,setId,setName,bucket}, firstDataDay,
  focus:{from,to,kind,toDate},                       // el cubo tocado; sin bucket = el periodo
  compare:{mode, from,to,clamped, basis, dataSince}|null,
  figures:{ netSalesCents, grossProfitCents, contributionCents, resultCents|null, orders, avgTicketCents|null, pieces : Delta,
            marginBps:{value,previous,diffBps} },    // del focus
  ticketBasis:'order'|'selection',
  fixedCosts:{configured,missingCount,concepts,labelKey,label,applied},
  total: PnlColumn,                                  // focus: TODOS los renglones de _R §3
  waterfall:[{key,cents,startCents,endCents}],       // netSales, cogs, paymentFee, shippingResult, [fixedCosts], result; solo ≠ 0 salvo extremos
  buckets:[{from,to,inProgress,beforeData, total:PnlColumn, orders, pieces, avgTicketCents,
            byLine:{<línea>:{netSalesCents,grossProfitCents,contributionCents,pieces}},
            customers:{newOrders,returningOrders}}],
  trend:[{day,previousDay|null,cumulativeCents,previousCumulativeCents|null}]|null,   // ventas netas; null si > 366 días
  byLine:[{line,netSalesCents,grossProfitCents,contributionCents,marginBps,netSalesShareBps,contributionShareBps,pieces,delta:{netSalesCents,grossProfitCents,contributionCents}}],
  bySet:[{setId,name,netSalesCents,grossProfitCents,pieces}], noSet:{netSalesCents,grossProfitCents},
  topProducts:[{key,name,setName|null,line,pieces,netSalesCents}],   // rankingSize, por netSalesCents
  byWeekdayHour:[{weekday,hour,orders}],             // 168 celdas, hora MX
  customers:{new,returning,distinct},
  costMissingCount, stripeFeeEstimatedOrders, allocationMismatchOrders }
```
`Delta` = `{value,previous,deltaValue,deltaBps|null}`; en las cifras de dinero usa las claves de `_R` (`cents,previousCents,deltaCents,deltaBps`). Toda `*Cents` y `*Bps` es entero y viene del servidor: **el navegador no suma, resta ni calcula variaciones** (tampoco la cascada ni el acumulado).

## 3. Periodos y comparación
| Filtro en pantalla | `from`..`to` | `kind` |
|---|---|---|
| Este mes / Mes pasado | mes calendario (en curso hasta hoy) | `month` |
| 3 / 6 / 12 meses | día 1 de hace 2 / 5 / 11 meses .. hoy | `months` |
| Elegir meses | día 1 del primero .. fin del último (u hoy) | `months` |
| Este año | 1-ene .. hoy | `year` |

Se conservan Hoy, 7 días, 30 días, trimestre y Todo (en «Más periodos»), con su `kind` de `_R` §2.
- `months` (nuevo): `from` = día 1; se desplaza N meses atrás (N = meses que toca el tramo), con el recorte `clamped` y la regla de mismo tramo de `_R` §2. `from` que no es día 1 ⇒ `span`. `toDate` = `to` anterior al fin de su mes.
- `week` (nuevo): 1..7 días ⇒ los mismos días −7. Más días ⇒ `span`.
- `compare=year`: `from`/`to` −12 meses, mismo recorte, cualquier `kind`. `none` ⇒ `compare:null`, `previous` y deltas `null`.
- **Cubo tocado (`bucket`)**: las cifras, cascada, líneas, colecciones, rankings y calor son de ese cubo; `buckets` sigue trayendo todo el periodo (el tocado se resalta). `focus.kind`: mes ⇒ `months` (mes contra mes anterior, mismos días), semana ⇒ `week`, día ⇒ `day` (mismo día de la semana anterior, regla vigente; la muestra usa la víspera y NO se sigue).
- **Meses sin datos:** el cubo viene con ceros; anterior a la primera venta ⇒ `beforeData:true` («sin ventas aún»). Comparación sin base ⇒ `basis:'none'` y «—»; parcial ⇒ «contra lo que hay».
- **Mes en curso:** `inProgress:true`, rayado y rotulado «en curso»; cifras a hoy, comparación contra los mismos días.

## 4. Filtros y reparto (una sola regla, la de `_R` §3)
- Se reparte el pedido completo entre TODAS sus partidas (mayor residuo) y **después** se toman las de la línea o colección pedida. Así envío y comisión al filtrar por colección son su parte según lo cobrado, y las partes suman el total al centavo.
- Colección = `sealedProduct.setId` en sellado; si no, `card.setId`. **Accesorios y «Sin línea» no tienen colección**: con `setId` salen en cero (`accessory` + `setId` ⇒ vacío con texto) y van en `noSet`: Σ`bySet` + `noSet` = total.
- **Sin línea** (`unassigned`, `_R` §3): cuenta en el total sin filtro; se muestra como renglón propio si ≠ 0; se filtra tocándolo; no hay botón fijo. Con filtro de otra línea o colección no entra.
- `byLine` ignora el filtro `line` y `bySet` ignora `setId` (para poder cambiar de uno a otro); ambos respetan lo demás.
- **Gastos fijos:** con `line` o `setId` NO se reparten: `applied:false`, `resultCents:null`, `fixedCostsCents:null`, la cifra muestra `contributionCents` rotulada **«antes de gastos fijos»**. Sin filtro: `resultCents = contributionCents − fijos` prorrateados por día (`_R` §4), también por cubo (mes completo = monto exacto; en curso = días transcurridos). `configured=0` o faltantes ⇒ rótulos de `_RA` §6.4.
- **Pedidos** = pedidos cobrados distintos (`settled|refunded|chargeback`) con ≥ 1 partida de la selección; un pedido con varias líneas cuenta 1 en el total y 1 en cada línea, así que **las líneas no suman el total** (se rotula). El contracargo cuenta como pedido, no como dinero (como hoy).
- **Piezas:** como `reports/sales.totals.pieces` (accesorios incluidos).
- **Ticket:** sin filtro = `sales.totals.avgTicketCents` (lo que pagó el cliente ÷ pedidos, HECHOS 2026-10-06), `ticketBasis:'order'`. Con filtro = parte del cobrado de la selección ÷ pedidos que la incluyen, `'selection'`, rotulado «por pedido, solo esta selección». Sin pedidos ⇒ `null`.
- **Clientes por cubo:** pedido «que regresa» = el cliente (`customerKeyOf`) tiene un pedido cobrado anterior a ese. `customers` conserva la definición de `reports/sales`.

## 5. Misma cifra en todas las pantallas
- **Ventas netas, ganancia, resultado** = P&L por línea (`_R` §3) en las tres pantallas, titular incluido. Cambio visible, se declara en la PR: Ventas deja de mostrar arriba «ventas sin IVA antes de reembolsos»; esa columna queda en el detalle diario con ese rótulo.
- **Titular** (`reports/headline`): se pide con `focus.from/to/kind`; se pinta solo con `compare=prev`, sin `line`, `setId` ni `bucket` (no los acepta).
- Bloques plegados que llaman rutas viejas reciben `focus.from/to/kind`; pintan comparación solo con `compare=prev`; con `line`/`setId` llevan el aviso «este bloque muestra toda la tienda».

## 6. Pantallas: dónde queda cada cosa
Filtros comunes arriba, fichas quitables y todo en la URL (`preset, from, to, groupBy, compare, line, setId, bucket, metric`). Tocar una cifra cambia la gráfica principal (`metric`, solo front); cada gráfica alterna con su tabla.
| Pantalla | Cifras | Gráficas | Se conserva debajo |
|---|---|---|---|
| Resumen | ventas netas, ganancia bruta, margen, resultado, pedidos | principal por línea, líneas, colecciones, «hoy» (`picking-list/summary`, no cambia con filtros) | «¿vas adelante?» (`trend`), metas, franja «a la fecha»; orden por `juntaSections` (mismos ids). Operador: solo colas y metas en conteos, sin pedir el dashboard |
| Finanzas | ventas netas, ganancia bruta, margen, resultado | principal, cascada, líneas, estado de resultados por cubo (`buckets`) | plegados: estado de resultados completo (con `pnl`), tabla por línea, memo, IVA, consolidados; **Card Show** (aparte, no suma arriba), **crédito en tienda**, **CSV** y pestaña **Gastos fijos** sin cambio |
| Ventas | ventas netas, pedidos, ticket, piezas | principal, líneas, colecciones, productos, día×hora, nuevos/recurrentes | plegados: detalle diario y **CSV** (`reports/sales`, topa 366 días), top cartas/sets/sellado, destino y comprador, reembolsos, «Ventas de hoy» |

## 7. Implementación (backend)
`pnlLinesBuckets` aprende a etiquetar cada reparto con colección (sin fórmula nueva de dinero; `pnl` y `pnl/series` no cambian una cifra). Pedidos, piezas y ticket salen de las funciones de `sales-analytics`. Dos barridos como máximo de cada fuente (periodo y tramo anterior), sin consulta por cubo.

## 8. Criterios de aceptación (qa informa N de cada uno)
- **TB-1** Sin filtros, `total` = `total` de `reports/finance/pnl` del mismo `focus`, y `total.contributionCents` = `finance/pnl.profitCents`: N ≥ 200 rangos.
- **TB-2** Σ cubos = `total` en cada renglón (incluidos fijos y resultado), en `day|week|month`: 0 centavos, N ≥ 200.
- **TB-3** Σ líneas (5) = total; Σ`bySet` + `noSet` = total; filtrar por una línea o colección devuelve exactamente su fila (N ≥ 100, con pedidos de varias líneas y colecciones, envío, comisión y reembolsos parciales).
- **TB-4** Pedido con 2 líneas: 1 pedido en total, 1 en cada línea.
- **TB-5** Con `line`/`setId`: `resultCents`, `fixedCostsCents` = `null` y rótulo «antes de gastos fijos».
- **TB-6** Sin filtros, `orders`, `pieces`, `avgTicketCents` = `reports/sales.totals` (rangos ≤ 366 días).
- **TB-7** Comparación, reloj fijo: mes en curso, mes cerrado, 3/6/12 meses, este año, cubo mes/semana/día, `year` con 29-feb, `none`, tienda nueva: tramos exactos y `basis` correcto; sin `NaN` ni 500.
- **TB-8** Pedido a las 23:30 MX cae en su día, mes, hora y comparación.
- **TB-9** Operador, cliente y anónimo: 403/401; el operador en Resumen no recibe ningún `*Cents`.
- **TB-10** Barrido del front: ninguna suma, resta o porcentaje de dinero en `reports/**` ni en las tres vistas.
- **TB-11** Recargar o compartir la URL reproduce la misma pantalla; tocar mes, línea o colección cambia todas las cifras filtrables y deja su ficha.
- **TB-12** Cada elemento de «Se conserva debajo» (§6) sigue visible y sus CSV idénticos a los de hoy.
- **TB-13** Cifra «ventas netas» idéntica en Resumen, Finanzas, Ventas y titular con los mismos filtros.
- **TB-14** `month` con periodo de 10 años responde; `day` > 366 ⇒ 400; 1280 y 390 px sin desborde.

**Preguntas para el dueño:** ninguna (solo falta su visto bueno a la muestra).
