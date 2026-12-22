# API_CONTRACT_SPEI_PANTALLA — Ver los datos de transferencia y no pisar un SPEI vigente 💰

Anexo de `API_CONTRACT_LAK_SPEI.md` §B. Fuentes: HECHOS 2026-12-22 (SPEI no enseña los datos; no habilitarlo hasta arreglarlo), 2026-12-11 (reserva SPEI), 2026-12-13 (24 h; «nada sale solo»). Lote `SPEI-PANTALLA`, base `ac1633f1`. Sin `schema.prisma`, sin endpoints ni jobs nuevos. Gates: qa + seguridad-lead. Código citado: leído, no ejecutado.
**Vigente** = `pending` + `spei` + `paymentExpiresAt > ahora`.

## 1. Lo que ve el cliente con cuenta
- SP-1 Tras «Obtener datos de transferencia»: CLABE, banco, referencia, monto, plazo, «Copiar CLABE», enlace de Stripe y «Ver mi pedido» (al detalle); foco en las instrucciones; nunca «Tu carrito está vacío» (10/10). Construido.
- SP-2 Al recargar o volver con carrito vacío: enlace a cada pedido vigente. **Cambia**: no depende de `speiAvailable` (`CheckoutView.tsx:243`); apagar SPEI no oculta pedidos ya creados.
- SP-3 Detalle del pedido vigente: los mismos datos (con parcial: recibido y faltante); si no se leen, aviso y «Reintentar». Construido (`OrderSpeiInstructions.tsx`).
- SP-4 **Cambia**: con `paymentExpiresAt ≤ ahora` y aún `pending` (hasta 15 min antes del barrido) no se muestra CLABE ni «Copiar»; se lee «El plazo venció: no transfieras». Hoy `speiUiStatus(false, …)` nunca da vencido. Rige en detalle y `/pedido`.
- SP-5 **Cambia**: lista y detalle de un `spei` `pending`: sin «Reanudar pago»; en su lugar «Esperando tu transferencia · antes del {fecha y hora}» (o el texto de vencido) y «Ver datos para transferir» (al detalle). Tarjeta: sin cambio.

## 2. Regla: un SPEI vigente **no se sustituye**
Hoy pagar con tarjeta las mismas piezas cancela el cobro SPEI (`orders.service.ts:1922-1935` → `:1243-1284`); la guarda de «voucher» no lo alcanza porque `display_bank_transfer_instructions.expires_at` no existe en Stripe (`stripe.service.ts:299`). Si ya transfirió, paga dos veces.

1. Mismo carrito, `spei`, misma entrega y código ⇒ `200 reused` (como hoy).
2. Si no, y el carrito nuevo comparte alguna pieza con un SPEI vigente propio, o (pedido sin piezas) es el mismo carrito de accesorios ⇒ `409 PAYMENT_IN_PROGRESS`, `details {orderId, orderNumber, paymentMethod:'spei', paymentExpiresAt}`. **Cero escrituras y cero cancelaciones en Stripe**, tampoco de otros pedidos propios: se evalúa antes del bucle de sustitución.
3. Cualquier otro carrito ⇒ pedido nuevo; el SPEI queda intacto y sus accesorios apartados **no** cuentan como disponibles (fuera de `ownAccessoryReservedOf`). Hoy una compra de accesorios con cuenta sustituye todo pendiente que aparte accesorios (`account-accessory-cart.ts:25-31`).
4. Rige en cuenta (`createSession`) e invitado (`guest-checkout.service.ts:639`), y además como guarda dentro de `supersedeOwnOrder`.
5. Excepción: sin `stripePaymentIntentId` y creado hace ≥ 2 min (nunca hubo CLABE) ⇒ sustituible como hoy. Vencido ⇒ sustituible como hoy.

**Pantalla ante ese 409** (cuenta e invitado): «Tu pedido {folio} espera tu transferencia hasta {fecha}. No se cobró nada.» Cuenta: «Ver datos para transferir»; invitado: «Los datos están en el correo "Transferencia pendiente"». Sin «Reintentar en un momento»; cambiar método o carrito quita el aviso y reactiva «Pagar».

**Regla 6** (máx. 3): sin cambio de cifra; el SPEI ya no sustituido sigue contando hasta pagarse o vencer. **Regla 9**: la sustitución deja de ser fuente de dinero huérfano de un SPEI vigente.
**Costo**: quien quiera pasarse a tarjeta con las mismas piezas espera al vencimiento (≤ plazo, hoy 24 h) con la pieza apartada (P-SP-1).

## 3. Dinero tras sustituir o vencer (sin cambio)
- El pedido queda fallido o vencido y **no revive** (regla 10). El dinero queda en el saldo del Customer en Stripe; `spei-balance-return` lo **marca** (`late` o `partial_expired`, o `excess` si ya estaba pagado: regla 14 y `API_CONTRACT_SPEI_EXCEDENTE.md` §2). **Nada se devuelve solo**: el dueño pulsa «Devolver»; avisos a 30/60/75 días. El cliente no recibe aviso hasta que Stripe confirma la devolución.
- Regla 13 (`spei-reconcile`): solo recupera pagos que entraron al cobro (`succeeded`), no dinero sobre un cobro cancelado.
- La frase «devolución automática» de la regla 9 y SPEI-11/13 está superada por el anexo de excedente.

## 4. Criterios para `qa` (SPEI local; 10/10 en los de pantalla)
SP-1…5 y:
- SP-6 SPEI vigente + mismas piezas con tarjeta (cuenta e invitado con token) ⇒ 409; pedido `pending`, PI sin cancelar, piezas `reserved`, 0 PI nuevos. Igual al agregar o quitar una pieza.
- SP-7 Mismo carrito con SPEI ⇒ `200 reused`, misma CLABE, 1 pedido.
- SP-8 Carrito sin piezas en común (cartas, accesorios) ⇒ pedido nuevo, SPEI intacto; con la última unidad de un accesorio apartada por él ⇒ sin existencias.
- SP-9 Tarjeta vigente ⇒ sustitución y «Reanudar pago» como hoy (regresión §4-R.2 verde).
- SP-10 Vencido: el barrido cancela y libera; transferencia posterior ⇒ 1 marca `late`, 0 devoluciones.

## 5. Ataques para `seguridad-lead`
- Carrera: SPEI y tarjeta en paralelo (dos pestañas), N ≥ 10 ⇒ nunca un SPEI con CLABE entregada queda cancelado.
- Carrito mixto (una pieza del SPEI + otras) y pedido de tarjeta propio a la vez: el 409 no cancela ningún PI.
- `details` del 409 y la lista no revelan pedidos ajenos; invitado sin token o con token de otro ⇒ `ITEM_UNAVAILABLE`.
- Acaparar: el cambio no permite pasar de 3 pendientes por cuenta/correo/IP ni del tope global.

## 6. Tareas
- **backend**: §2 (puntos 1-5) en cuenta e invitado; quitar la rama muerta de `stripe.service.ts:299`; pruebas SP-6…10.
- **frontend**: SP-2, SP-4, SP-5 y aviso del 409 (es/en); pruebas. `ResumePaymentAction` recibe `paymentMethod` y `paymentExpiresAt` (la lista ya los manda, `orders.service.ts:2503-2504`).
- **devops**: nada.

**AUTO**: (a) `order-reservation-sweep` cada 15 min vence y libera; el 409 es inmediato. (b) Sin llamadas nuevas a Stripe; los reintentos de §B.4 no cambian. (c) Dudoso ⇒ no se cancela. (d) No depende de sets ni cartas. Sin pasos nuevos para el dueño («Devolver» ya era la excepción declarada).

## Preguntas abiertas
- **P-SP-1** Si el cliente pidió transferencia y prefiere tarjeta, ¿puede cancelarla él? **Por defecto: no**; espera a que venza (24 h). Alternativa: botón «Ya no voy a transferir» con confirmación; si aun así transfiere, el dinero queda en «Saldos a favor SPEI» y lo devuelves tú.
