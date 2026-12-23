# §LECTURA-2 lote F — `embudo` (dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA_2.md` (L2). Sin `schema.prisma`. Gates: `qa` + `seguridad-lead`. Código leído, no ejecutado. `OS`/`GC`/`RV` = `orders.service.ts`/`guest-checkout.service.ts`/`reservation.ts` (`modules/orders/`); `PS` = `payments/payments.service.ts`; `SAS` = `sales-analytics.service.ts`.

## 1. Herramienta y entrada
MCP `embudo` y `GET /api/v1/lectura/embudo`, por un método de `LecturaService`; llave, guard, cupo y auditoría de L2 §1 (`route:'embudo'`, `period` = `desde..hasta`, `rows` = días). `serverInfo.version` `1.6.0`, 9 herramientas (tras D y E); `instructions` la nombra. Solo `preset`, `from`, `to`: los de `ventas`, con su `resolvePeriod` (`sales-period.ts:227`; días de México, últimos 7 por defecto, máx. 366). MCP rechaza otros; REST los ignora.

## 2. Qué es cada cosa con lo que HOY se guarda
La unidad es el **pedido** (`Order`, `schema.prisma:1712`), no la persona.
- **Iniciado** = pedido creado (`createdAt`), al pedir el cobro (`OS:1985`, `GC:694`).
- **Pagado** = `settledAt` no nulo (`PS:404-406`, `:693-697`), aunque después se devuelva. Un `failed` aún puede pagarse (`settleable-order-statuses.ts:20`) y conservar su motivo: manda `settledAt`. Sin él, cada pedido cae en una sola casilla:

| Casilla | Condición | Lo escribe |
|---|---|---|
| `abandonados` | `failed` con `expired` (tarjeta 60 min, `RV:26`; SPEI su plazo, `OS:1979`) | `OS:1441`, `GC:1129-1133` |
| | `failed` con `bank_declined`, `other` o `canceled` | `PS:878-886`, `order-failure.ts:31-36` |
| | `failed` sin motivo | anterior a la migración `20261221100000`, sin relleno |
| `reemplazados` | `failed` + `superseded`: otro pedido tomó su lugar | `OS:1284`, `settle-line.ts:351` |
| `falloTienda` | `failed` + `internal_error`: no se pudo crear el cobro | `OS:1787-1788` |
| `enCurso` | `pending` | — |
| `anulados` | `refunded`/`chargeback` sin haber liquidado | `PS:1056-1058` |

**No deja rastro (FUERA):** quien ve carrito, dirección o envío y se va **antes de crear el pedido**; el envío que se le cotizó; cuántas veces reintentó la tarjeta en el mismo pedido. `ShippingQuoteLog` no sirve: guarda costo del proveedor, sin pedido, 45 días (`schema.prisma:5100-5113`). Guardarlo pide cambiar la base: otro lote (P1).

## 3. Salida
`{calculadoEn, desde, hasta, cobrados, intentos, motivos, porMetodo, porEntrega, envio, porDia}`. Centavos MXN enteros.

**Celda** = `{iniciados, pagados, abandonados, reemplazados, falloTienda, enCurso, anulados, pagadoCents, abandonadoCents, conversionBps, pocosCasos}`, sobre pedidos **creados** en el periodo. `iniciados` = suma de las seis casillas. `conversionBps` = pagados ÷ (pagados + abandonados + falloTienda), mitad arriba; divisor 0 ⇒ `null`. `pocosCasos` = divisor < 5: se muestra igual (`HECHOS.md:432`). `*Cents` = Σ `totalCents` (lo cobrado o lo que se iba a cobrar).

| Campo | Contenido y origen |
|---|---|
| `cobrados` | `{pedidos, totalCents, porEntrega}` por **`settledAt`** en el periodo, estados `settled\|refunded\|chargeback` (`SAS:132`) |
| `intentos` | Celda total |
| `motivos` | `{pedidos, totalCents}` por cada `OrderFailureReason` (`schema.prisma:237-244`) y `sin_motivo`; solo `failed` sin `settledAt`, ceros incluidos. ⛔ Nunca `failureDetail` |
| `porMetodo` | Celda `card` y `spei`: `paymentMethod` (`schema.prisma:1774`) |
| `porEntrega` | Celda `boveda` (`fulfillmentMode=vault`), `domicilio` y `recoger` (`direct_ship` + `fulfillment` `ship`/`pickup_lak`; `:1732,1772`) |
| `envio` | solo `domicilio`: `gratis` (`shippingFeeCents=0`) = Celda; `conCosto` = Celda + `{pagados, abandonados}`, cada uno `{sumaCents, minCents, maxCents}` del envío (vacío ⇒ 0, `null`, `null`) |
| `porDia` | `{dia, iniciados, pagados, abandonados, cobrados}`, día de México, ceros incluidos; `cobrados` por `settledAt`; sin montos |

**Envío mostrado** = `Order.shippingFeeCents` (`schema.prisma:1738`, `GC:704`): lo que ese pedido iba a cobrar de envío al crearse, ya con gratis por monto o por código. No se separa la causa ni se lee el JSON de cotización. Bóveda y recoger no muestran envío: van solo en `porEntrega`. Filas viejas con IVA aparte se emiten tal cual.

**Lecturas honestas** (van en la `description`): quien falla y vuelve a empezar deja un abandonado **y** un pagado; `enCurso` y los pagos tardíos cambian un periodo ya visto; `sin_motivo` puede esconder reemplazos.

## 4. Datos personales
Nunca: cliente, correo, pedido, folio, hora, dirección, código postal, guía, código ni monto de descuento, ids de Stripe.
**Riesgo residual:** con pocos pedidos, día + monto + método + entrega puede ser una sola compra.

## 5. Carga y solo lectura
Consulta propia: `createdAt` **o** `settledAt` en el rango; lista blanca `createdAt, settledAt, status, failureReason, paymentMethod, fulfillmentMode, fulfillment, totalCents, shippingFeeCents` (+ `id` solo para lotes de 500). Sin relaciones ni N+1; turno compartido (`first-page-turn.ts`), `429` de L2 §6; MCP ≤ 200 KB. No llama a `report()` ni a Stripe. **Cero escrituras** salvo `lastUsedAt` y `AuditLog`.

## 6. Coherencia
- `cobrados.pedidos`/`totalCents` = `ventas.totals.orders`/`chargedCents`; `cobrados.porEntrega.boveda` = `ventas.mix.byDestination.vault`, `domicilio` + `recoger` = `direct_ship`.
- `intentos.pagados` ≠ `cobrados.pedidos`: uno cuenta por creación y el otro por cobro.
- Panel «Ventas» (filtros «Motivo» y «Tipo de pedido»: «Compra a bóveda», «Envío a domicilio»): su fecha es la de creación **en UTC** (`admin-list-filters.ts:100-103`) y «Motivo» puede traer pedidos ya «Liquidada».
- «Embudo · Marketing» (`headline.service.ts:239-243`) sale de eventos de analítica: no cuadra y no se usa aquí.

## 7. Aceptación (se pone rojo con la mutación)
- F-1: `tools/list` = 9/9 `readOnlyHint`; MCP ≡ REST salvo `calculadoEn`. Mutación: solo REST.
- F-2: un pedido por fila de §2, más pagado con `failureReason`: casillas exactas y suman `iniciados`. Mutación: clasificar por `status` o motivo antes que `settledAt`.
- F-3: `motivos` con los 7, incluido `sin_motivo`. Mutación: omitir los nulos.
- F-4: creado antes del periodo y pagado dentro, y al revés. Mutación: un solo filtro de fecha.
- F-5: `cobrados` = `ventas` con pagado, devuelto, contracargo y bordes 23:30 CDMX. Mutación: solo `settled`, o días UTC.
- F-6: divisor 0, 4 y 5; `reemplazados` y `enCurso` fuera de él. Mutación: dividir entre `iniciados`.
- F-7: envío 0 y > 0 en domicilio, más bóveda y recoger. Mutación: contar bóveda como `gratis`.
- F-8: centinelas en lo prohibido de §4 ⇒ 0 apariciones (respuestas, errores, logs, auditoría); claves ≡ `lectura-keys.json`. Mutación: emitir `failureDetail`.
- F-9: 0 filas cambiadas salvo §5; 5 000 pedidos < 10 s; nunca 2 calculando con `inventario`. Mutación: consulta por pedido.
- F-10: el panel de accesos muestra «Embudo»/«Checkout funnel». Mutación: quitarla de `ROUTE_KEYS`.
- **Ataques (`seguridad-lead`):** llave marketing/JWT/revocada; argumentos forjados o repetidos; periodos de un día encadenados para aislar un pedido o cruzarlo con `ventas_detalle`; acaparar el turno.

## 8. Reparto, AUTO, FUERA
- **backend:** §1-§6, F-1..9. **devops:** nada.
- **frontend (ligero):** `'embudo'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`), etiqueta es/en y frase en la entradilla.
- **AUTO:** (a) bajo demanda, sin job; (b) `GET` idempotente, ante `429` se espera; (c) `sin_motivo` y pocos casos se marcan, sin pendientes; (d) no depende de sets ni cartas.
- **Fuera:** lo de §2 sin rastro; pagos de envío para retirar de bóveda (`ShipmentRequest`); ventas de evento presencial; visitas; pagos SPEI parciales; correos de recuperación.

## 9. Preguntas al dueño (no frenan)
- P1. ¿Quieres saber cuánta gente llega a pagar y se va sin intentarlo, y qué envío vio? Hoy la tienda no lo guarda y es un cambio aparte. **Por defecto: no.**
- P2. Si el cliente cambia su carrito y vuelve a empezar, ¿es abandono? **Por defecto: no, se cuenta aparte.**
- P3. ¿El rechazo del banco cuenta como abandono? **Por defecto: sí, con su motivo.**
- P4. ¿Incluir los pagos de envío para sacar cartas de la bóveda? **Por defecto: no.**

## 10. Supuestos a medir antes de construir (NO MEDIDOS)
1. Cuántos `failed` no tienen motivo y desde cuándo lo hay.
2. Que `cobrados` cuadre con `ventas` en 90 días reales.
3. Que no haya `pending` viejos acumulados (inflan `enCurso`).
4. Que en `domicilio` un envío 0 sea siempre gratis, y que bóveda y recoger tengan 0.
5. Que no haya otro camino que cree o borre pedidos (se hallaron dos al crear, ninguno al borrar).
6. Volumen e índices de `createdAt`/`settledAt`.
7. Si hay pedidos de prueba del equipo (no hay marca; `ventas` también los cuenta).
