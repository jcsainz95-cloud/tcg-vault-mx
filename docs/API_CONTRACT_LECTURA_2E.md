# §LECTURA-2 lote E — `alertas` (dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA_2.md` (L2). Sin `schema.prisma`. Gates: `qa` + `seguridad-lead`. Código leído, no ejecutado. `P/` = `backend/src/modules/pricing/`; `CAS` = `P/cost-floor-admin.service.ts`.

## 1. Herramienta
MCP `alertas` y `GET /api/v1/lectura/alertas`, por un método de `LecturaService`; llave, guard, cupo y auditoría de L2 §1 (`route:'alertas'`, `period` = día MX, `rows` = filas). `serverInfo.version` `1.5.0`, 8 herramientas (tras D). **Sin parámetros** (MCP los rechaza; REST los ignora).
Salida `{calculadoEn, dia, preciosDetenidos, ventasBajoCosto, frenoCosto}`. Centavos MXN enteros; días de México; `null` = no se sabe o no aplica. Listas de ≤ 50 filas con `totalFilas`; conteos y sumas cubren todo. «Carta» = `{tipo, nombre, numero, set, acabado, condicion, gradeadora, grado, idioma, version}` (L2 §5).

## 2. `preciosDetenidos`: tres cosas, nunca sumadas
| Campo | De dónde |
|---|---|
| `porRevisar` `{casos, conservados, totalFilas, filas}` | `PriceReviewCase` `open` y `kept`: ambos retienen (`P/review-vigente.ts:13`). Panel «Precios por revisar» |
| su fila | Carta + `{estado, ultimoSanoCents, propuestoCents, dias}`: `baselineMxnCents`, `proposedMxnCents` (`schema.prisma:1674-1676`); días desde `chainStartedAt ?? createdAt`; más viejo primero |
| `sinPrecio.venta` `{entradas, porMotivo, totalFilas, filas}` | `PendingPriceEntry` `open`, `context=inventory` (`P/pricing.service.ts:3864-3894`); motivo `no_market`, `premium_at_floor` o `desconocido`. Fila: Carta + `{motivo, dias}` |
| `sinPrecio.compra` `{entradas, porMotivo}` | ídem, `context=buylist`; **sin filas** |
| `porEvidencia` `{modo, detenidos}` | `price_evidence_mode` `off`\|`shadow`\|`on` sale `apagada`\|`vigilando`\|`activa`; con `on`, `PriceEvidence` `verdict='sospechosa'` (no se escribe precio nuevo, `P/price-evidence-writer.ts:38`); si no, `null` |

`ultimoSanoCents` es la base del freno, no siempre el precio de tienda (el de a mano gana, `P/pricing.service.ts:1077-1078`).

## 3. `ventasBajoCosto`: ya ocurridas, últimos 30 días
`{desde, hasta, piezas, ventaNetaCents, costoNetoCents, perdidaCents, piezasSinCosto, ventaNetaSinCostoCents, totalFilas, filas}`.
- Universo, `dia`, reparto de la venta y «sin costo»: los de `API_CONTRACT_LECTURA_2B.md` §1 y §3 (`lectura-ventas-detalle.ts:199-220`; `hasKnownCost`, `lectura-inventario.ts:171`). Sin IVA, envío ni comisión.
- Se juzga **cada renglón**: entra si su venta neta < su costo neto; una ganancia del mismo día no tapa la pérdida. Accesorios fuera.
- Fila por día × artículo, solo con esos renglones: `dia` + Carta + `{piezas, ventaNetaCents, costoNetoCents, perdidaCents}`; mayor pérdida primero.
- Sin costo nunca entra; `piezasSinCosto` y su venta cuentan **todos** los renglones así. Un reembolso posterior no quita la venta.
- Lo publicado hoy bajo costo ya lo da §4 (en `prueba`, lo frenado **sigue a la venta**; y `liberadosBajoCosto`).

## 4. `frenoCosto`: la pantalla «Frenadas por costo»
| Campo | De dónde |
|---|---|
| `modo` | `apagado`\|`prueba`\|`encendido` = `off`\|`shadow`\|`on` (`P/cost-floor.service.ts:93-111`) |
| `parametros` `{costoMinimoCents, margenRecuperacionBps, margenSugeridoBps, incluyeCargoFijo}` | `minCostCents, marginBps, suggestMarginBps, includeFixed` |
| `frenadosProductos`, `liberadosProductos` | `CostFloorSku` por `status` (`CAS:200-201`) |
| `piezasPropiasFrenadas`, `piezasPropiasLiberadas` | piezas con precio a mano (`CAS:377-384`) |
| `perdidaEstimadaCents` | como el encabezado (`CAS:232`) |
| `liberadosBajoCosto` | `CostFloorSku` `released` con `belowCost` |
| `piezasSinCosto` | `UNKNOWN_COST_WHERE` (`backend/src/modules/inventory/cost-capture.ts:16-21`) = pestaña «Piezas sin costo» |
| `totalFilas`, `filas` | productos y piezas, mayor pérdida primero (`CAS:211-214`): Carta + `{clase: producto\|pieza, estado: frenada\|liberada, piezas, costoNetoPromedioCents, mercadoCents, precioPropioCents, minimoCents, perdidaTotalCents, piezasSinCosto, costoDudoso}` (`CAS:267-291`) |

Con `apagado`: salen `modo`, `parametros` y `piezasSinCosto`; lo demás `null` y sin filas (la tabla puede guardar filas viejas). Solo cartas sin gradear.

## 5. Datos personales
Nunca: cliente, vendedor, pedido, folio, hora, código ni monto de descuento, `refId`, ids de pieza o caso, `releasedBy`, `resolvedByUserId`, `quotesSnapshot`.
**Riesgo residual:** carta + día + importe puede ser una sola venta (igual que `ventas_detalle`).

## 6. Carga y solo lectura
Consulta propia con lista blanca de columnas, por lotes de 500, sin N+1; turno compartido (`first-page-turn.ts`), `429` de L2 §6. No llama a `list()` ni `getQueue()` del panel ni encola precios. **Cero escrituras** salvo `lastUsedAt` y `AuditLog`. Reutiliza las reglas puras.

## 7. Coherencia con el panel
- `casos` = contador «Por revisar»; `conservados` = total de «Conservados».
- `sinPrecio` = conteos de «Cola de precio pendiente», Venta y Compra (`inventario` cuenta piezas, no entradas).
- `frenoCosto` = encabezado y filas de «Frenadas por costo» (en `prueba`, caché de 60 s).
- `ventasBajoCosto` = `ventas_detalle` si todo el artículo-día pierde; en mixtos, `perdidaCents` ≥ −`margenCents`. La lista «Descuentos que bajaron una venta de costo (30 días)» del panel difiere: solo con descuento, resta comisión y filtra por creación (`CAS:485-505`).
- `porEvidencia` no tiene cifra en el panel.

## 8. Aceptación (se pone rojo con la mutación)
- E-1: `tools/list` = 8/8 `readOnlyHint`; MCP ≡ REST salvo `calculadoEn`. Mutación: solo REST.
- E-2: casos en los 5 estados: solo `open` y `kept`. Mutación: solo `open`.
- E-3: entradas de los 4 contextos y resueltas: solo §2; `compra` sin filas. Mutación: quitar `context`.
- E-4: `porEvidencia` en `off`, `shadow`, `on`. Mutación: contar fuera de `on`.
- E-5: bajo costo, igual, ganancia del mismo artículo y día, sin costo, regalo, días 30 y 31. Mutación: juzgar la suma, o costo `null` = 0.
- E-6: freno en los 3 modos = `GET /admin/cost-floor/skus` (`apagado`: §4). Mutación: leer `CostFloorPiece` en `shadow`.
- E-7: 60 filas ⇒ 50, `totalFilas` y sumas de 60. Mutación: sumar la página.
- E-8: centinelas en lo prohibido de §5 ⇒ 0 apariciones (respuestas, errores, logs, auditoría); claves ≡ `lectura-keys.json`. Mutación: exponer `refId`.
- E-9: 0 filas cambiadas salvo §6; con `inventario` a la vez nunca 2 calculando; 5 000 piezas < 10 s. Mutación: encolar un precio.
- E-10: el panel de accesos muestra «Alertas» / «Alerts». Mutación: quitarla de `ROUTE_KEYS`.
- **Ataques (`seguridad-lead`):** llave marketing/JWT/revocada; argumentos forjados; deducir comprador, vendedor o descuento cruzando herramientas; acaparar el turno.

## 9. Reparto y AUTO
- **backend:** §1-§7, E-1..9. **devops:** nada.
- **frontend (ligero):** `'alertas'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`), etiqueta es/en y frase en la entradilla.
- **AUTO:** (a) bajo demanda; (b) `GET` idempotente, ante `429` se espera; (c) lo dudoso se marca, sin pendientes para nadie; (d) sets y cartas salen solos.
- **Fuera:** resolver, liberar o cambiar el freno; graduadas y sellado en el freno; elegir fechas; avisos proactivos; cambiar el panel.

## 10. Preguntas al dueño (no frenan)
- P1. ¿«Precios detenidos» = saltos raros, cartas sin precio y precios sin ventas que los respalden? **Por defecto: las tres, por separado.**
- P2. ¿Ventas bajo costo = las que ya pasaron en 30 días? Lo publicado hoy sale en el freno. **Por defecto: sí.**
- P3. ¿Cuenta como pérdida la venta que solo pierde por la comisión de cobro? **Por defecto: no.**

## 11. Supuestos a medir antes de construir (NO MEDIDOS)
1. Modo real del freno y, en `prueba`, que `CostFloorSku` tenga filas que cuadren con la pantalla.
2. Cuántos casos `open` y `kept` hay; si los `kept` son alertas vigentes o historia acumulada.
3. Que las entradas `open` de `PendingPriceEntry` no sean en su mayoría de cartas que ya tienen precio.
4. Cuántos renglones vendidos en 30 días tienen costo (si casi ninguno, el bloque dice poco).
5. `price_evidence_mode` real y cuántas `sospechosa` hay.

## 12. Pruebas que ya estaban y ratificaciones
- En las 11 rojas de A-D solo se permite: `'alertas'` al final de las listas y su frase en `instructions`; `1.4.0`→`1.5.0`; `TOOLS.length` 7→8; esas cifras en sus títulos; en `lectura-mcp-tools.json`, solo la entrada nueva; en LEC-9, apartar `alertas` como los otros lotes y exigir `alertas.length > 0` (su forma la cierra E-8). Nada más: ni importes u otras aserciones, ni borrar o saltar.
- Ratificado: con `apagado`, `totalFilas` `null`; casos con `idioma` `null` (no se guarda); en el freno, producto sin `condicion` y pieza con `piezasSinCosto` y `costoDudoso` `null`; `instructions` nombra `alertas`.
