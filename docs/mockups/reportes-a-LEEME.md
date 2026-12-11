# Reportes en formato A «Informe de una página» — especificación para el arquitecto
> Diseño (2026-12-10; el dueño eligió A: HECHOS.md, última fila). Maquetas: `reportes-a-<area>-{1280,390}.png`; HTML fuente `reportes-junta-a.html`, `reportes-finanzas-a.html`, `reportes-a-{ventas,compras,inventario,operacion,marketing}.html` + `reportes-base.css` y `reportes-charts.js`. Cifras de EJEMPLO. Contrato: `docs/API_CONTRACT_REPORTES.md` (§n abajo).

## 1. Esqueleto único (todas las áreas)
1. **Titular en palabras** (1 frase + 1-2 de apoyo), por reglas fijas (§3), sin IA.
2. **4-5 cifras clave**: rótulo, cifra, ▲▼ + % y «antes $X», etiqueta en texto (§4) y minigráfica del periodo.
3. **Secciones-pregunta**: título = pregunta de negocio, una frase-respuesta, UNA gráfica, y la tabla de hoy plegada en `<details>` («Ver tabla»). Ninguna tabla desaparece; el CSV se conserva.
4. Celular: una columna; cifras 2×2; barras horizontales (no dependen del ancho); tablas con desplazamiento lateral dentro de su `<details>`.
Accesibilidad: nunca solo color (flecha + texto + etiqueta), `role="img"` + `aria-label` con las cifras, tabla como alternativa. Colores: solo tokens (tinta, grises, bermellón = atención, verde = va bien).

## 2. Áreas: cifras, gráficas, fuente y operador
| Área | Cifras clave | Gráfica → pregunta | Fuente vigente | Operador |
|---|---|---|---|---|
| **Junta** | ventas netas, ganancia bruta, margen, resultado antes de gastos fijos | línea acumulada vs tramo anterior → ¿adelante o atrás?; barras pareadas % venta vs % resultado por línea → ¿qué línea deja el dinero?; ranking de sets; metas (barra con raya de meta); franja «a la fecha»; colas de hoy | `reports/finance/pnl` (§3 `total`, `own.*`, `comparison`), `pnl/series?groupBy=day` (2 llamadas: actual y `previousPeriod`), `pnl/series?groupBy=month…&count=1` (§3b), `reports/sales` (`top.sets`, `customers`), `launch-metrics` (+`goals`), `picking-list/summary`, `inventory-value` | Sin titular de dinero ni cifras `*Cents`: ve colas de hoy y metas en conteos (como hoy, `BoardOperator.test.tsx`) |
| **Finanzas** | las 4 de Junta | cascada horizontal venta bruta → resultado → ¿a dónde se va cada peso?; ranking de líneas con Δ → ¿qué línea aporta más?; columnas por mes/trimestre/semestre/año (en curso rayado) → ¿crece el negocio?; memo; P&L por línea en tabla | `reports/finance/pnl` (`PnlColumn`, `comparison.byLine`, `memo`), `pnl/series?groupBy=month|quarter|semester|year&count=6` (`CalendarBucket`) | No entra (403) |
| **Ventas** | ventas netas, pedidos, ticket, reembolsos | acumulado vs anterior; columnas por día de la semana → ¿qué días se vende?; ranking sets/cartas/sellado; barras partidas nuevos/recurrentes, entrega, tipo de comprador | `reports/sales`: `totals`, `comparison`, `rows`, `bestDays.byWeekday/byHour`, `top`, `customers`, `mix.byDestination/byBuyer` | No entra (403) |
| **Compras** | pagado a vendedores, solicitudes pagadas, tarifa retenida, resultado de guías | 2 barras costo de lo vendido vs pagado → ¿repones al ritmo que vendes?; 2 barras tarifa vs guías → ¿se pagan solas? | `finance/pnl` (`buylistShippingFeeRetainedCents`, `buylistGuideCostCents`, `buylistGuideMarginCents`), `reports/sales` `totals.buylist`, `pnl` `memo.inventoryPurchasesCents`, `total.cogsCents` | No entra (403) |
| **Inventario** (foto de hoy, sin periodo ni Δ) | valor a referencia, a costo, piezas sin precio, custodia | 2 barras referencia vs costo; ranking «Qué reponer»; merma | `inventory-value` (`atReferenceCents`, `atCostCents`, `pendingPriceCount`), `custody-value`, lista `BuyListTab` (campos NO MEDIDOS), `memo.shrinkageCents` | Solo «Por reponer» en unidades (hoy `StockView.tsx:~95`) |
| **Operación** | por reponer (vencidas), por enviar, a bóveda, reembolsos detenidos; + resultado de envíos (solo dueño) | barras de colas con antigüedad → ¿qué urge hoy?; 2 barras envío cobrado vs costo → ¿se paga solo? | `picking-list/summary` (`ship`, `vault`, `toReplace`, `toReplaceOverdue`, `stuckRefunds`, `oldestRequestedAt`, `oldestOpenCaseAt`), `reports/sales` `totals.shipping` | Su pantalla: titular, colas y «¿qué urge?»; sin importes de envío |
| **Marketing** (conserva su selector de semana cerrada) | visitantes, sesiones de Instagram, agregados al carrito, ventas | embudo visitante → ficha → carrito → compra; barras apiladas por día (ya existe, `ResumenCharts.tsx`); avisos; origen de sesiones | panel `/admin/marketing`: tablas `r1`, `r2`, `r3` (`docs/specs/MKT_PANEL_V2.md` §1) | Acceso actual sin cambio (NO MEDIDO qué rol entra hoy); `r3` solo con `privacy:'exact'` |

Notas de fuente: (a) el embudo de Marketing mezcla personas y eventos: se rotula «cifras de la semana», no «tasa de conversión». (b) Ruta exacta de `picking-list/summary`, `inventory-value`, `custody-value`: contrato general, no medidas aquí línea por línea.

## 3. Titular en palabras (reglas; primera que se cumpla)
Entradas: Δ de la cifra principal del área (`deltaBps`), Δ de margen en puntos, `basis`, y los contadores de atención. `U` = umbral de atención (§5, por defecto 5 %), `M` = caída de margen (por defecto 1.0 pt).
| # | Condición | Frase (es; en con la misma estructura) |
|---|---|---|
| 1 | `basis:'none'` o sin periodo anterior | «Aún no hay con qué comparar: llevas {cifra} en {periodo}.» |
| 2 | ventas Δ ≥ 0 y margen cae ≥ `M` | «Vendes más que {anterior}, pero cada peso deja menos.» |
| 3 | ventas Δ ≥ +`U` | «Vas mejor que {anterior}: vendes {Δ} más.» |
| 4 | ventas Δ ≤ −`U` | «Vas atrás de {anterior}: vendes {Δ} menos.» |
| 5 | resto | «Vas parejo con {anterior}.» |
Frase de apoyo (hasta 2, en este orden): línea con mayor parte del resultado y la de menor margen («{línea} es {x} % de la venta y deja {m} % de margen»); línea cuyo resultado baja; pendiente operativo si `toReplaceOverdue > 0` o `stuckRefunds > 0`. `basis:'partial'` añade «contra lo que hay (datos desde …)».
Por área: Finanzas «De cada $100 que vendes te quedan ${contribution/netSales} antes de gastos fijos; {antes} eran ${…}». Ventas: compara Δ pedidos vs Δ ticket («llegan más pedidos» / «cada cliente gasta más»). Compras: Δ pagado + signo de `buylistGuideMarginCents`. Inventario: valor, costo y `pendingPriceCount`. Operación: vencidas + antigüedad del más viejo. Marketing: Δ visitantes + el paso del embudo con mayor caída.
Todas las frases viven en `messages/{es,en}.json` con variables; el % siempre con `fmtPct` (§2 del contrato). El front no inventa cifras: solo elige frase y sustituye valores del servidor.

## 4. Etiqueta de cada cifra
«Va bien» Δ ≥ 0 · «Parejo» −`U` < Δ < 0 · «Atención» Δ ≤ −`U` (margen: caída ≥ `M`). En cifras donde subir es malo (reembolsos, costo de guías, descuentos) el sentido se invierte. Con meta o mínimo configurado (§5) la etiqueta pasa a compararse contra la meta («Sobre la meta / Bajo la meta», «Bajo el margen mínimo»). `basis:'none'` ⇒ «Sin comparación»; foto de hoy ⇒ «Foto de hoy»; cifra informativa (compras pagadas) ⇒ «Informativo».

## 5. DINÁMICO
**Se calcula solo de los datos (nada fijo en el código):** todas las cifras, Δ y tramo anterior; qué líneas existen (salen de `own.*`: una línea nueva aparece sola); número de meses/columnas (`count`); ranking y su tamaño; ejes y escalas de las gráficas; titular y etiquetas; rótulos «a la fecha», `clamped`, `partial`; días de la semana; colas y antigüedades; avisos de Marketing; qué secciones ve cada rol (lo decide el servidor: 403 o `null`, nunca el front).
**Configurable por el súper-admin desde el panel (REQUIERE dato y ruta nuevos; patrón `SettingKey` de §3b, con auditoría):**
| Ajuste | Por defecto | Efecto |
|---|---|---|
| Umbral de «Atención» `U` | 5 % | etiquetas y reglas 3-4 del titular |
| Caída de margen `M` | 1.0 pt | regla 2 y etiqueta de margen |
| Margen bruto mínimo | vacío (sin regla) | «Bajo el margen mínimo» en Junta y Finanzas; raya en la gráfica por línea |
| Meta mensual de ventas netas | vacía | barra de avance con raya de meta en Junta y Ventas (prorrateada por día en «a la fecha») |
| Días para «dinero parado» | 90 | corte de la gráfica de antigüedad (Inventario) |
| Áreas y orden de la Junta | todas | qué secciones se pintan |
| Tamaño del ranking | 5 | sets/cartas/reposición visibles antes de «Ver tabla» |
Propuesta de forma (a decidir por el arquitecto): `GET/PUT /admin/reports/settings` solo `super_admin`, valores enteros (bps, centavos, días), ausente ⇒ valor por defecto; el servidor los devuelve en la respuesta de cada reporte para que el front no tenga constantes. Las metas de lanzamiento ya llegan del servidor (`launch-metrics.goals`).

## 6. Requiere dato o endpoint nuevo (en las maquetas va con borde punteado «Requiere dato nuevo»)
- **Ajustes de §5** (ruta y claves nuevas).
- **Compras › ¿cuánto deja lo que compramos?** ⇒ `GET /admin/reports/buylist/profit` (§5 F4, diseñado, sin construir: sin ruta en `backend/src/**/*.controller.ts`).
- **Compras › pagado por día** ⇒ serie diaria de compras (no existe: `pnl/series` no lleva `memo`).
- **Inventario › antigüedad / dinero parado** ⇒ `GET /admin/reports/inventory/aging` (§5 F4, sin construir).
- **Operación › entran vs salen por día** ⇒ historia de la cola (hoy solo conteo de foto).
- **Resultado después de gastos fijos** ⇒ F3 (§4; `fixedCostsCents`/`resultCents` hoy `null`): al llegar, la cascada de Finanzas gana un paso y la cifra clave cambia de nombre sola.
- **Inventario › «ganancia potencial»** (referencia − costo) y las participaciones % por línea: hoy las derivaría el front con `bpsOf`; preferible que el servidor las entregue.
- Recompra a 90 días (`reports/sales/repeat`, §5 F4) mejoraría «¿quién compra?»; hoy se usa `customers.new/returning`.
