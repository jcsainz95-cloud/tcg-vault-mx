# §LECTURA-2 lote D — `compras` (dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA_2.md` (L2). Sin `schema.prisma`. Gates: `qa` + `seguridad-lead`. `BS` = `buylist.service.ts`.

## 1. Herramienta y entrada
MCP `compras` y `GET /api/v1/lectura/compras`, por un método de `LecturaService`; llave, guard, cupo y auditoría de L2 §1 (`route:'compras'`, `period` = día MX, `rows` = grupos). `serverInfo.version` `1.4.0`, 7 herramientas; `instructions` la nombra.

**Sin parámetros** (MCP rechaza cualquiera; REST los ignora). Universo fijo: **abiertas, todas**, tengan la edad que tengan; **cerradas** (`pagada`, `rechazada`, `abandonada`, `expirada`; `sell-request-states.ts:44-61`) **creadas** desde el día 1, hora de México, de hace 11 meses (12 meses con el actual).

## 2. Salida
`{ calculadoEn, cerradasDesde, grupos[6], porEstado[11] }` (`cerradasDesde`: día MX `YYYY-MM-DD`). `porEstado` = `{estado, solicitudes, …dinero}` por cada `SellRequestStatus` (`schema.prisma:314-326`), ceros incluidos. Dinero: centavos MXN enteros.

Cada solicitud cae en un solo `motivo`; gana la primera fila que case:

| `grupo` | `motivo` | Condición | Días desde |
|---|---|---|---|
| `sin_compra` | por estado | `rechazada`, `abandonada`, `expirada` | — |
| `pagadas` | `pagada` | `pagada` | — |
| `cliente` | `por_responder_cambio` | abierta con baja viva (`hasLivePendingRevision`), o `adjustmentSentAt` en `verificacion`/`aprobada` (`BS:3450-3461`) | la propuesta más vieja |
| `por_pagar` | `por_pagar` | `aprobada`, o `isPayableSellRequestWithItems` (en el ciclo de oferta sigue en `verificacion`) | `approvedAt ?? verifiedAt` |
| `tienda` | `por_ofertar` | `cotizada` (incluye oferta sin autorizar o cancelada) | `offerIssueClockStartedAt ?? createdAt` |
| `cliente` | `por_aceptar` | `ofertada` | `offerSentAt` |
| `cliente` | `por_entregar_en_persona` | `aceptada`, `deliveryMode=in_person` | el último de `acceptedAt`, `personaMarkedAt` |
| `en_camino` | `aviso_de_envio` | `aceptada`, `sellerShippedDeclaredAt` | esa fecha |
| `tienda` | `por_mandar_guia` | `aceptada`, sin `guideSentAt` (como `BS:3624-3630`) | `acceptedAt` |
| `cliente` | `por_enviar` | `aceptada`, con guía | `guideSentAt` |
| `en_camino` | `en_transito` | `en_transito` | `shipmentConfirmedAt` |
| `tienda` | `por_revisar` | `recibida`, `verificacion` | `receivedAt` |

Fecha ausente ⇒ `createdAt`. **Días** = días de calendario de México entre esa fecha y hoy (`mx-day.ts`). Motivo abierto: `{motivo, solicitudes, antiguedad:{d0a2, d3a7, d8a14, d15omas}}`, solo conteos; cerrado: sin `antiguedad`. Salen todos, ceros incluidos.

**Cada grupo:** `{grupo, solicitudes, motivos[], …dinero}`. **`…dinero`** (igual en grupo y estado): `{cotizadoCents, conOferta, ofrecidoBrutoCents, ofrecidoNetoCents, porPagarCents, pagadoCents, pagadasSinMonto, pctCotizadoBps, pctOfertaBps, lineasSinMercado, pocosVendedores}`.

| Campo | De dónde |
|---|---|
| `cotizadoCents` | Σ `quotedTotalCents` (lo que dio la web al pedir; líneas sin precio suman 0) |
| `conOferta` | solicitudes con `offerState='sent'` y `offerGrossCents` |
| `ofrecidoBrutoCents`, `ofrecidoNetoCents` | Σ `offerGrossCents` y Σ `offerNetCents` de esas: la oferta **vigente** enviada (cancelar borra los montos). No baja con rechazos ni cambios posteriores |
| `porPagarCents` | grupo `por_pagar` y estados `verificacion`/`aprobada`: Σ `projectPayoutNetCents().netCents` (`buylist-payout.ts`) de las clasificadas `por_pagar`; demás filas `null` |
| `pagadoCents` | solo `pagadas`: Σ `payoutNetCents`, lo transferido por SPEI, ya sin envío y con parciales y bajas aceptadas; demás filas `null` |
| `pagadasSinMonto` | `pagada` sin `payoutNetCents`: se cuenta, no suma |
| `pctCotizadoBps` | Σ `quotedPriceCents` / Σ `marketMxnCents`: mercado **guardado al cotizar** |
| `pctOfertaBps` | Σ precio / Σ `offerMarketMxnCents`: mercado **guardado al ofertar**; líneas `offerDecision=buy` de solicitudes `conOferta`. Precio = `offeredPriceCents`; en `pagadas`, solo líneas aceptadas y `agreedPriceCentsOf` |
| `lineasSinMercado` | líneas (una vez) con precio y sin su mercado en alguna de las dos razones |

**Razones:** una línea entra a numerador y denominador solo con **precio y mercado > 0** de esa razón; si falta uno, fuera de ambos. `bps` = razón de sumas × 10 000, redondeada; sin líneas válidas ⇒ `null`. **Nunca el mercado de hoy.** Solo hay pago SPEI, sin crédito de tienda.

## 3. Datos personales
- Montos y `pct` **salen siempre** (sin nada que sumar: monto `0`, `pct` `null`). `pocosVendedores:true` si **alguna** cifra de la fila viene de solo 1 o 2 vendedores distintos (marca, no oculta; `HECHOS.md:432`).
- Nunca: id, folio, `userId` (solo se usa para contar), nombre, correo, teléfono, CLABE, INE, dirección, guía, referencia SPEI, motivos o notas escritas, fotos, cartas, líneas ni fechas de una solicitud.
- La `description` dice: cerradas = creadas en la ventana, no pagadas en ella (lo pagado por día está en `ventas`); **lo por pagar está en el grupo `por_pagar`, no en el estado `aprobada`**; `null` contra `0`; lo que falta por pagar es `porPagarCents`; lo ofrecido es antes de revisar; qué es `pocosVendedores`.
## 4. Carga y solo lectura
- Consulta propia en `lectura`, con lista blanca de columnas, por lotes de 500 y sin N+1. No usa las proyecciones del panel. Funciones puras compartidas, sin copiar reglas.
- Toma el turno compartido (`first-page-turn.ts`); espera, `429` y `Retry-After` de L2 §6. Peso con volumen real: NO MEDIDO.
- **Cero escrituras** salvo `lastUsedAt` y `AuditLog`.

## 5. Coherencia con el panel
«Solicitudes de venta» (M5, `GET /admin/buylist`): `porEstado` = `total` de `?status=X` (estado crudo); en cerradas, con `from` = `cerradasDesde` **como fecha-hora ISO** (00:00 MX). Montos de `porEstado` = suma de esos campos en todas sus páginas. `por_pagar` = filas `isPayable=true` más las `aprobada` sin él, quitando las de `por_responder_cambio`; `porPagarCents` = su `payout.netCents`. `por_mandar_guia` = `awaitingGuide=true` sin las que ya avisaron envío.
Diferencias legítimas: el panel cuenta horas y aquí días de México; en «Cerradas» no corta a 12 meses; `ventas` agrupa por día de pago.

## 6. Aceptación
- D-1: `tools/list` = 7/7 `readOnlyHint` (sustituye C-1); MCP ≡ REST salvo `calculadoEn`. Mutación: registrar solo REST.
- D-2: 11 estados y cada fila de §2, con `verificacion` pagable, no pagable y con baja viva: un solo grupo y motivo; Σ `grupos.solicitudes` = Σ `porEstado`. Mutación: `por_pagar` solo `aprobada`.
- D-3: §5 cuadra contra el panel (incluido `isPayable`); cerrada de hace 13 meses fuera, abierta de 13 meses dentro, borde de mes a las 23:00 MX. Mutación: cortar en UTC o filtrar abiertas por fecha.
- D-4: parciales, baja aceptada, oferta cancelada o sin autorizar, `pagada` sin `payoutNetCents`; línea sin precio y línea sin mercado, en las dos razones: cifras de §2; con rechazo parcial, `porPagarCents` < `ofrecidoNetoCents`. Mutación: `approvedTotalCents` como pagado o por pagar, ofrecido como por pagar, mercado de hoy o línea incompleta al denominador.
- D-5: en grupo y estado, monto y `pct` **salen** con 1, 2 y 3 vendedores; 1 y 2 marcan, 3 no; 3 solicitudes de uno solo, marca; 3 vendedores y una sola oferta, marca. Mutación: contar solicitudes u ocultar el monto.
- D-6 (fuga): centinelas en todo lo prohibido de §3 ⇒ 0 apariciones en REST, MCP, errores, logs y auditoría; claves ≡ `lectura-keys.json`. Mutación: añadir `userId` o el id.
- D-7: antigüedad en 2/3, 7/8 y 14/15 días; `por_pagar` sin `approvedAt` cuenta desde `verifiedAt`. Mutación: restar horas o saltar a `createdAt`.
- D-8: 0 filas cambiadas salvo lo de §4; con `inventario` a la vez nunca 2 calculando; 2 000 solicitudes < 10 s.
- D-9: panel «Acceso de lectura» muestra «Compras a clientes» / «Customer buy-ins».

**Ataques (`seguridad-lead`):** llave marketing/JWT/revocada; argumentos forjados; identificar a un vendedor por campos prohibidos o cruce con las otras 6; acaparar el turno.

## 7. Reparto y AUTO
- **backend:** método, REST, MCP, auditoría, D-1..8. Comprobar al construir (NO MEDIDO): `sellerShippedDeclaredAt`, `personaMarkedAt`, entrega en persona y caducidad de `cotizada`; toda pagable da `isFinal=true` (si no, parar y avisar).
- **frontend (ligero):** `'compras'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`), etiqueta es/en y entradilla (D-9).
- **devops:** nada. **Fuera:** cambiar el panel.
- **AUTO:** (a) bajo demanda; lo vencido lo mueve el barrido de buylist; (b) `GET` idempotente, ante `429` se espera; (c) sin mercado o sin monto: se cuenta y no suma, sin lista de pendientes; (d) la ventana avanza sola.

## 8. Preguntas al dueño (no frenan)
- P1. Si un monto viene de 1 o 2 vendedores, ¿lo oculto? **Por defecto: no; lo marco como «pocos vendedores»** (como decidiste en Demanda sin stock, `HECHOS.md:432`).
- P2. Las cerradas son de los últimos 12 meses; no se pide un mes suelto. **Por defecto: así.**
- P3. ¿Quieres además las cartas que más compras? **Por defecto: no.**
