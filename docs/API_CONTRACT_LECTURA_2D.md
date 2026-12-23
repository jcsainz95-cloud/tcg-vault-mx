# §LECTURA-2 lote D — `compras` (dueño 2026-12-22, `HECHOS.md:608`)

Extiende `API_CONTRACT_LECTURA_2.md` (L2). Sin `schema.prisma`. Gates: `qa` + `seguridad-lead`. Código leído, no ejecutado. `BS` = `buylist.service.ts`.

## 1. Herramienta y entrada
MCP `compras` y `GET /api/v1/lectura/compras`, por un método de `LecturaService`; llave, guard, cupo y auditoría de L2 §1 (`route:'compras'`, `period` = día MX, `rows` = grupos). `serverInfo.version` `1.4.0`, 7 herramientas; `instructions` la nombra.

**Sin parámetros** (MCP rechaza cualquiera; REST los ignora), por sencillez del lote. Universo fijo: **abiertas, todas**, tengan la edad que tengan; **cerradas** (`pagada`, `rechazada`, `abandonada`, `expirada`; `sell-request-states.ts:44-61`) **creadas** desde el día 1, hora de México, de hace 11 meses (12 meses con el actual).

## 2. Salida
`{ calculadoEn, cerradasDesde, grupos[6], porEstado[11] }`. `porEstado` = `{estado, solicitudes, …dinero}` por cada `SellRequestStatus` (`schema.prisma:314-326`), ceros incluidos. Dinero: centavos MXN enteros.

**Grupos y quién debe la respuesta.** Cada solicitud cae en un solo `motivo`; gana la primera fila que case:

| `grupo` | `motivo` | Condición | Días desde |
|---|---|---|---|
| `sin_compra` | por estado | `rechazada`, `abandonada`, `expirada` | — |
| `pagadas` | `pagada` | `pagada` | — |
| `cliente` | `por_responder_cambio` | abierta con baja viva (`hasLivePendingRevision`), o `adjustmentSentAt` en `verificacion`/`aprobada` (`BS:3450-3461`) | la propuesta más vieja |
| `por_pagar` (debe la tienda) | `por_pagar` | `aprobada` | `approvedAt` |
| `tienda` | `por_ofertar` | `cotizada` (incluye oferta sin autorizar o cancelada) | `offerIssueClockStartedAt ?? createdAt` |
| `cliente` | `por_aceptar` | `ofertada` | `offerSentAt` |
| `cliente` | `por_entregar_en_persona` | `aceptada`, `deliveryMode=in_person` | el último de `acceptedAt`, `personaMarkedAt` |
| `en_camino` | `aviso_de_envio` | `aceptada`, `sellerShippedDeclaredAt` | esa fecha |
| `tienda` | `por_mandar_guia` | `aceptada`, sin `guideSentAt` (como `BS:3624-3630`) | `acceptedAt` |
| `cliente` | `por_enviar` | `aceptada`, con guía | `guideSentAt` |
| `en_camino` | `en_transito` | `en_transito` | `shipmentConfirmedAt` |
| `tienda` | `por_revisar` | `recibida`, `verificacion` | `receivedAt` |

Fecha ausente ⇒ `createdAt`. **Días** = días de calendario de México entre esa fecha y hoy (`mx-day.ts`). Motivo abierto: `{motivo, solicitudes, antiguedad:{d0a2, d3a7, d8a14, d15omas}}`, solo conteos; cerrado: sin `antiguedad`.

**Cada grupo:** `{grupo, solicitudes, motivos[], …dinero}`. **`…dinero`** (igual en grupo y estado): `{cotizadoCents, conOferta, ofrecidoBrutoCents, ofrecidoNetoCents, pagadoCents, pagadasSinMonto, pctCotizadoBps, pctOfertaBps, lineasSinMercado, pocosVendedores}`; `motivos` solo cuenta.

| Campo | De dónde |
|---|---|
| `cotizadoCents` | Σ `quotedTotalCents` (lo que dio la web al pedir; líneas sin precio suman 0) |
| `conOferta` | solicitudes con `offerState='sent'` y `offerGrossCents` |
| `ofrecidoBrutoCents`, `ofrecidoNetoCents` | Σ `offerGrossCents` y Σ `offerNetCents` de esas: la oferta **vigente** enviada (cancelar borra los montos, `BS:5050`, `:5777`). No baja con rechazos ni cambios posteriores |
| `pagadoCents` | solo `pagadas`: Σ `payoutNetCents`, lo transferido por SPEI, ya sin envío y con parciales y bajas aceptadas (`BS:11461-11486`); en las demás filas `null` |
| `pagadasSinMonto` | `pagada` sin `payoutNetCents`: se cuenta, no suma |
| `pctCotizadoBps` | Σ `quotedPriceCents` / Σ `marketMxnCents`: mercado **guardado al cotizar** |
| `pctOfertaBps` | Σ precio / Σ `offerMarketMxnCents`: mercado **guardado al ofertar** (`schema.prisma:2948-2950`); líneas `offerDecision=buy` de solicitudes `conOferta`. Precio = `offeredPriceCents`; en `pagadas`, solo líneas aceptadas y `agreedPriceCentsOf` (`buylist-flujo-dto.ts:40`) |
| `lineasSinMercado` | líneas con precio de oferta y sin ese mercado: fuera de numerador y denominador |

`bps` = razón de sumas × 10 000, redondeada (4 000 = 40 %). Sin líneas con mercado ⇒ `null`. **Nunca se usa el mercado de hoy** ni se rellena el que falta. No hay crédito de tienda ni bono: solo existe el pago SPEI (`schema.prisma` sin columna de crédito).

## 3. Datos personales
- Montos y `pct` **salen siempre** (sin nada que sumar: monto `0`, `pct` `null`). `pocosVendedores:true` si **alguna** cifra de la fila viene de solo 1 o 2 vendedores distintos (como `senalBaja`: marca, no oculta; `HECHOS.md:432`).
- Nunca: id, folio, `userId` (solo se usa para contar), nombre, correo, teléfono, CLABE, INE, dirección, guía, referencia SPEI, motivos o notas escritas, fotos, cartas, líneas ni fechas de una solicitud. Sin «top de cartas compradas».
- La `description` dice: cerradas = creadas en la ventana, no pagadas en ella (lo pagado por día está en `ventas`); `null` contra `0`; ofrecido es antes de revisar; qué es `pocosVendedores`.
- Riesgo aceptado: una fila marcada puede ser el importe de una persona, sin decir de quién. `ventas` ya da hoy `buylist.paidNetCents` aunque sea un solo pago (`sales-analytics.service.ts:163`, `:184`).

## 4. Carga y solo lectura
- Consulta propia en `lectura`, con lista blanca de columnas (sin CLABE, snapshots ni textos), por lotes de 500 y sin N+1. No usa las proyecciones del panel. Funciones puras compartidas, sin copiar reglas.
- Toma el turno compartido (`first-page-turn.ts`); espera, `429` y `Retry-After` de L2 §6. Peso con volumen real: NO MEDIDO.
- **Cero escrituras** salvo `lastUsedAt` y `AuditLog`.

## 5. Coherencia con el panel
«Solicitudes de venta» (M5, `GET /admin/buylist`, `admin-buylist.controller.ts:64`): `porEstado` = `total` de `?status=X`; en cerradas, con `from` = `cerradasDesde` **como fecha-hora ISO** (una fecha sola la lee en UTC, `admin-list-filters.ts:79-104`). Los montos de `porEstado` = suma de esos campos en todas sus páginas; grupos = suma de sus solicitudes. `por_mandar_guia` = `awaitingGuide=true` sin las que ya avisaron envío o tienen baja viva.
Diferencias legítimas: el panel cuenta horas (`statusClock`, `buylist-payout.ts:87-121`) y aquí días de México; en «Cerradas» no corta a 12 meses; `ventas` agrupa por día de pago, no de creación.

## 6. Aceptación (cada candado se pone rojo con la mutación dicha)
- D-1: `tools/list` = 7/7 `readOnlyHint` (sustituye C-1); MCP ≡ REST salvo `calculadoEn`. Mutación: registrar solo REST.
- D-2: siembra con los 11 estados y cada fila de §2: cada solicitud en un solo grupo y motivo; Σ `grupos.solicitudes` = Σ `porEstado`. Mutación: cambiar el orden de dos condiciones.
- D-3: §5 cuadra contra el panel; cerrada de hace 13 meses fuera, abierta de 13 meses dentro, borde de mes a las 23:00 MX. Mutación: cortar en UTC o filtrar abiertas por fecha.
- D-4: parciales, baja aceptada, oferta cancelada, sin autorizar, `pagada` sin `payoutNetCents` y línea sin mercado dan las cifras de §2. Mutación: usar `approvedTotalCents` como pagado o el mercado vivo.
- D-5 (marca): en grupo y estado, el monto y el `pct` **salen** con 1, 2 y 3 vendedores; 1 y 2 marcan, 3 no; 3 solicitudes de un mismo vendedor, marca; 3 vendedores y una sola oferta, marca. Mutación: contar solicitudes u ocultar el monto.
- D-6 (fuga): centinelas en todos los campos prohibidos de §3 ⇒ 0 apariciones en REST, MCP, errores, logs y auditoría; claves ≡ `lectura-keys.json`. Mutación: añadir `userId` o el id a la respuesta.
- D-7: antigüedad en 2/3, 7/8 y 14/15 días. Mutación: restar horas.
- D-8: 0 filas cambiadas salvo lo de §4; con `inventario` a la vez nunca 2 calculando; 2 000 solicitudes < 10 s.
- D-9: panel «Acceso de lectura» muestra «Compras a clientes» / «Customer buy-ins».

**Ataques (`seguridad-lead`):** llave marketing/JWT/revocada; argumentos forjados (`userId`, `from`); identificar a un vendedor por campos prohibidos o cruce con las otras 6; acaparar el turno.

## 7. Reparto y AUTO
- **backend:** método, REST, MCP, auditoría, D-1..8.
- **frontend (ligero):** `'compras'` en `ROUTE_KEYS` (`LecturaAccessSection.tsx:26`), etiqueta es/en y entradilla (D-9).
- **devops:** nada. **Fuera:** cambiar el panel, rango de fechas, top de cartas, mercado de hoy.
- **AUTO:** (a) bajo demanda; los estados vencidos los mueve ya el barrido de buylist; (b) `GET` idempotente, ante `429` se espera; (c) sin mercado o sin monto: se cuenta y no suma, sin lista de pendientes; (d) la ventana avanza sola y los lotes crecen con el volumen.

## 8. Preguntas al dueño (no frenan)
- P1. Si un monto viene de 1 o 2 vendedores, ¿lo oculto? **Por defecto: no; lo marco como «pocos vendedores»** (como decidiste en Demanda sin stock, `HECHOS.md:432`).
- P2. Las cerradas son de los últimos 12 meses; no se pide un mes suelto, para no agrandar el lote. **Por defecto: así.**
- P3. ¿Quieres además las cartas que más compras? **Por defecto: no.**
