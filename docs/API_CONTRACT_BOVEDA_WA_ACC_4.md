# API_CONTRACT_BOVEDA_WA_ACC_4 — Regla ESPEJO panel ↔ cliente (2026-12-14)

Principio del dueño (2026-12-14, `HECHOS.md`): «El cliente y yo debemos tener un espejo de todo para ser completamente claros en sus pedidos, muy claro lo que se lleva». Amplía `_3.md` §3.1/§3.2. Todo es ADITIVO y SOLO LECTURA (⛔ sin migración, sin escritura; el dinero que se muestra ya está movido y congelado). Gate `qa` + `seguridad-lead` (módulos `orders`, `vault`, lectura).

## 4.1 Regla
**Lo que el panel muestra de QUÉ se lleva el cliente y EN QUÉ ESTADO está, el cliente lo ve igual.** Misma información, vocabulario de cliente, mismas cantidades. Se excluyen SOLO: costo, margen/comisión interna, notas del staff, ubicación física (cajón/estante/zona), folio interno de pieza, quién operó (nombre/id/email de staff), PII de otros, banderas de revisión/disputa internas. ⛔ Lista blanca: el servidor construye el espejo con una proyección explícita; un campo nuevo del panel NO pasa al cliente salvo que se agregue aquí (default = excluido). El front no calcula nada: pinta lo del servidor. Una sola fuente por dato (misma función de servicio para panel y cliente, distinta proyección) para que la paridad no dependa de dos implementaciones.
**AUTO.** Derivado al leer de las tablas del pedido; sin job ni reintento; piezas, accesorios y estados nuevos se reflejan solos (default excluido ⇒ el criterio de paridad avisa en CI si el panel gana un campo sin clasificar, no el dueño).

## 4.2 `AdminOrderDetailDTO` → `OrderDetailDTO`, campo por campo
| Campo del panel | Cliente | Motivo / forma |
|---|---|---|
| `id`, `orderNumber`, `createdAt`, `settledAt`, `reservedUntil` | SÍ (ya) | Identidad y fechas. |
| `status` | **SÍ (ya sale)**, junto con `publicStatus` | `ResumePaymentAction.tsx:46` lo lee para reanudar el pago; el front no lo muestra como texto (se pinta `publicStatus`). |
| `fulfillmentMode` | SÍ (ya) | Destino: `vault` = bóveda, `ship` = domicilio. |
| `fulfillment` (`ship`/`pickup`) y `pickup` | SÍ | Domicilio / recoger en tienda; mismo bloque que en la lista. |
| `shippingAddressSnapshot` | SÍ, solo `shipTo` (ya en `shipment`) | Nombre, ciudad, estado y CP; ⛔ calle y teléfono (ya los capturó él). |
| `breakdown`, `discount` | SÍ (ya) | Totales cobrados. |
| `shippingFeeCents` | **SÍ (nuevo)** | Envío cobrado, en el cobro del pedido; 0 si no aplica. |
| `paymentMethod`, `payment`, `speiReceivedCents`, `paymentExpiresAt` | SÍ (ya, lista) | Método e instrucciones. |
| `paymentMethodBrand`, `paymentMethodLast4` | **SÍ (nuevo)** | Es su tarjeta; ya la ve en el recibo de Stripe. |
| `stripePaymentIntentId` | ya sale; ⛔ se retira del contrato nuevo (no se usa en front) | Interno; no se elimina del actual (no rompe). |
| `cfdiStatus`, `invoiceRequested` | SÍ (ya) | Facturación suya. |
| `items[]` cartas: `inventoryItemId`, `card`, `unitPriceCents`, `version`, `finishLabel`, descuentos | SÍ (ya) | Qué carta lleva. |
| `items[].refund` | SÍ (ya) | Con monto y `kind`; solo `submitted|succeeded`. |
| `items[].replacement` | SÍ (ya) | Pieza reemplazada y su reembolso (`CustomerReplacementInfo`). |
| `items[].fulfillmentState` | **SÍ (nuevo), `lineStatus`**: `ready` (assigned) · `replaced` · `preparing` (needs_attention/unassigned) | Estado de la línea sin jerga; ⛔ `fulfillmentFailedReason/At`. |
| `items[].replacedInventoryItemId`, `folio`, `replacedFolio` | NO | Folios internos. Se espeja con `replacement` (carta nueva: `replacedCard` con `card` + `finishLabel`, **nuevo**). |
| `items[].remedy` | NO | Incluye `operatorName` y folio internos; el efecto (asignada/reemplazada) ya va en `lineStatus`. |
| `items[].deliveredRefund`, `orderItemId` | NO | Controles de dinero del panel. |
| `items[].setKey`, `imageUrl`, `finish` | SÍ (ya en `card`) | Identificación visible. |
| `accessoryLines[]` | **SÍ (nuevo)** (`_3` §3.2) + `missingQty` y `missingRefund` | Ver §4.3. |
| `shipments[]` (retiro/envío asociado) | **SÍ (nuevo) `shipments[]`** `{id, status, kind, requestedAt, carrier, trackingNumber, trackingUrl?, missingCount}`; `shipment` (singular) se conserva | ⛔ `preparedAt` y quién preparó. |
| `vaultPlacement` | **SÍ (nuevo) `vaultStatus`** `{status}` | Si está colocado, por colocar, etc.; ⛔ `id`. |
| `vaultPieces` | SÍ, como `vaultPieces[]` proyectadas: carta + `physical` del cliente (§4.4) | ⛔ folio, ubicación, zona, `markedBy`. |
| `refundedCents`, `refunds[]` | **SÍ (nuevo)** `refunds: { amountCents, state: 'pending'|'succeeded'|'failed', kind, createdAt }[]` + `refundedCents` | Reembolsos con monto y estado; ⛔ nota, actor, `idempotencyKey`, ids de Stripe. |
| `manualRefundedCents`, `manualRefunds` | SÍ solo `{amountCents, state:'pending'|'paid'|'cancelled'}` (la misma info que ya ve en `replacement.refund.byTransferCents`) | ⛔ CLABE, titular, motivo y quién pagó. |
| `refundReviewPending`, `fullRefundReview`, `chargebackNeedsManual`, `disputeOutcome`, `shipmentShipped` | NO | Estado interno de revisión/disputa de dinero. |
| `failureReason`, `failureDetail`, `failedAt`, `recoveryEmailSentAt` | NO | Operación interna (el cliente ya recibe su correo de recuperación). |
| `guestEmail`, `claimedAt`, `isGuestOrder`, `customer` | NO | Es su propio pedido; PII/identidad ya conocida. |
| costos, márgenes, notas, `vault_operator` | NO | Interno (excluidos del DTO admin de accesorios también: ⛔ `unitCostCents`). |

## 4.3 Líneas de accesorio del cliente (amplía `_3` §3.2)
`OrderDetailDTO.accessoryLines[]` = `Omit<OrderAccessoryLineDTO,'deliveredRefund'> & { missingQty: number; missingRefund: { state: 'offered'|'refunded'|'closed'; lastAttemptFailed: boolean; refundCents?: number } | null }`. `missingQty` = `ShipmentAccessoryLine.missingQty` en líneas directas (la de retiro de custodia, `ShipmentVaultAccessoryLine`, en las de bóveda); `missingRefund` solo cuando hay faltante, con el mismo contenido que el panel: **`refundCents` solo cuando `state='refunded'`** (regla vigente §2.6d: ⛔ sin monto antes). Paquete de energías: UNA línea (`kind` paquete, `components[]` por energía con su cantidad); su faltante se expresa en unidades del paquete.
`GuestOrderTrackingDTO` NO cambia (sin faltante; lo ve por correo).

## 4.4 «Qué debe haber» ↔ «Mi bóveda»
- **Endpoint nuevo `GET /vault/physical-inventory`** (cliente autenticado; el `userId` sale de la sesión, ⛔ no hay parámetro). MISMA función de servicio que `GET /admin/vaults/:userId/physical-inventory` con otra proyección.
- **Pasa:** `counts` completo (incluido `counts.accessories`, `_3` §3.1), `items[]` con `card` (nombre, set, acabado, condición, fotos), `physical.state` ∈ `in_drawer|pending_placement|missing|in_withdrawal` (+ `shipmentStatus`; `prepared`), `origin.orderId/orderNumber`; `accessoryItems[]` completo (`custodyQty, pendingQty, missingQty, inWithdrawalQty, totalQty, orderRefs`, foto, categoría); `unassignedLines` ⇒ NO (cobrado sin pieza se muestra en el pedido como `lineStatus='preparing'`).
- **No pasa:** `inventoryItemId`, `folio`, `currentLocation`, `currentZone`, `drawer`, `owner.email/phone`, `physical.markedBy`, `placementId`, `unlocated` (anomalía interna: el cliente ve esas piezas como `in_drawer`; en `counts.unlocated` va 0 y se suman a `inDrawer`), `remedy`.
- **Paridad de contadores:** `counts` del cliente = los del panel con `unlocated` plegado en `inDrawer`.

## Criterios
- **BWA-77** Paridad de pedido (bloqueante): para un pedido de prueba con 2 cartas (una reemplazada), 1 paquete de energías, 1 accesorio suelto con 1 faltante reembolsado, envío cobrado y retiro asociado, el conjunto `{línea, cantidad, `lineStatus`/estado, monto de reembolso y estado}` es IDÉNTICO entre `GET /admin/orders/:id` y `GET /orders/:id`, salvo los campos excluidos de §4.2 (diferencia = lista exacta de exclusiones; N≥10 pedidos aleatorios de cada modo `vault` y `ship`).
- **BWA-78** Lista blanca: el cuerpo de `GET /orders/:id` no contiene ninguna de: `unitCostCents`, costo/margen, `folio`, `replacedFolio`, `remedy`, `operatorName`, `markedBy`, `idempotencyKey`, `stripeRefundId`, CLABE, `preparedAt`, notas, ubicación ni `placementId` (prueba de claves prohibidas, 0 hallazgos). Mutante «campo nuevo del panel fluye al cliente por defecto» muere.
- **BWA-79** Clasificación obligatoria: una prueba compara las claves de `AdminOrderDetailDTO` contra la tabla §4.2; una clave sin clasificar ⇒ falla CI (default = excluido).
- **BWA-80** Pedido con faltante en accesorio: `missingQty=1` y `missingRefund.state='offered'` sin `refundCents`; tras `refund-missing` exitoso `state='refunded'` con `refundCents` igual al monto del panel; en `closed` sin monto.
- **BWA-81** Destino y envío: pedido `vault` ⇒ `fulfillmentMode='vault'`, `vaultStatus` y `vaultPieces[]` con `physical`; pedido `ship` ⇒ `shipments[]` con carrier/guía y `shippingFeeCents` igual al panel; retiro cancelado por reembolso ⇒ `cancelReason` visible.
- **BWA-82** Espejo de bóveda: para un cliente de prueba (cartas y accesorios en cajón, por colocar, en retiro y faltantes), `GET /vault/physical-inventory` y el panel coinciden en `counts` (con `unlocated` plegado en `inDrawer`) y en cada `{carta|accesorio, estado, cantidad}`; ⛔ claves de §4.4 «No pasa» ausentes (0 hallazgos); el cliente no puede pedir otro `userId` (parámetro ignorado, 0 filas ajenas, N≥10 pares).
- **BWA-83** Caso paquete de energías (con `BWA-69`): el cliente ve «Energía Fuego ×5 en tu cajón» y «Energía Agua ×3 por colocar», y en el pedido UNA línea de paquete con `components`; mismas cifras que el panel.
