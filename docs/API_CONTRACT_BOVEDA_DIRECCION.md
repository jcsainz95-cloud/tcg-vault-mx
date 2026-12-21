# §BOVEDA-DIRECCION — dirección obligatoria al comprar a bóveda (HECHOS 2026-12-21; zona `orders` 💰: qa + seg.)

Dueño (2026-12-21): «si agrega que pidan direccion para la boveda tambien». Sin migración, sin dial, sin job.

## 1. Alcance
- Se exige **solo** en `POST /checkout/session` (compra en línea con cuenta, que hoy va **siempre** a bóveda: `API_CONTRACT_LAK_SPEI.md` §A.2). Cubre tarjeta, SPEI, piezas, accesorios, `deckPulls`, con código y el reuso `200`.
- El **invitado no puede comprar a bóveda**: `POST /checkout/guest/session` con `vault` ⇒ `VAULT_REQUIRES_ACCOUNT` (`guest-checkout.service.ts:500`). Sin cambio.
- `POST /checkout/quote` **no** se bloquea (el carrito y el total se ven sin dirección).

## 2. Regla del servidor
**Dirección utilizable** = fila de la libreta **del propio `userId`** con `country='MX'`, `recipientName` no vacío y `addressMissing(row) = []` (`users/address-rules.ts`): lo mismo que acepta el retiro. ⛔ Sin validadores nuevos ni copias.

Basta **una** utilizable, sea o no la predeterminada. El body **no cambia** (no viaja `addressId`; si llega, se ignora). Sin utilizable:

| Caso | Respuesta `422` |
|---|---|
| Sin ninguna dirección MX | `ADDRESS_REQUIRED` (**nuevo**) `details:{field:"address"}` |
| La candidata no tiene destinatario | `RECIPIENT_NAME_REQUIRED` `details:{field:"recipientName", addressId}` |
| A la candidata le faltan datos | `ADDRESS_INCOMPLETE` `details:{addressId, missing[]}` |

Candidata = la predeterminada; si no hay, la más reciente (MX).

**Orden:** guardas actuales (correo, `PHONE_REQUIRED`, `NAME_REQUIRED`) ⇒ `400` de `pickup_lak` ⇒ **esta regla** ⇒ lo demás. Va antes de cualquier efecto: ni intento de código consumido, ni orden, ni reserva, ni sustitución de un pedido pendiente, ni `nextval`, ni PaymentIntent.

El webhook y la liquidación (tarjeta o SPEI) **no** vuelven a mirar la dirección: un pago hecho nunca se rechaza por esto.

## 3. Qué se guarda (DECISIÓN POR DEFECTO)
**Solo la libreta**, que la ficha ya enseña (`admin.service.ts:1135`). El pedido **no** cambia: `shippingAddressSnapshot` sigue `null` en bóveda (sus lectores asumen envío), total, envío 0 e IVA idénticos. El retiro sigue pidiendo y congelando su propia dirección.

## 4. Pantalla (`CheckoutView`, con cuenta)
- Se decide con `GET /users/me/addresses` (`complete` + `recipientName`); sin endpoint ni campo nuevo.
- Sin dirección: alta **en la página** (no modal obligatorio) con el formulario de la libreta (`AddressManager`; patrón `InlineAddressCapture` de `BuylistPickupAddressField`). Incompleta: botón «Completar dirección» (`AddressFormModal`, como en Retiros).
- Con una utilizable: resumen de una línea y enlace a su cuenta. **Sin selector** (la elección no se guardaría).
- «Pagar» apagado, con el motivo en `aria-describedby`, hasta tener una; al guardar se enciende sin recargar y sin perder carrito ni código. Los tres `422` del §2 se pintan ahí mismo, nunca como error genérico.
- El envío directo de invitado usa su formulario propio (no la libreta): no se toca.

| | ES | EN |
|---|---|---|
| Título | Tu dirección | Your address |
| Por qué | La pedimos para verificar tu cuenta y poder enviarte tus cartas cuando las retires. Hoy no se envía nada ni se cobra envío. | We ask for it to verify your account and to ship your cards when you withdraw them. Nothing ships today and there is no shipping charge. |
| Falta | Agrega tu dirección para pagar. | Add your address to pay. |
| Incompleta | Completa tu dirección para pagar. | Complete your address to pay. |

## 5. Otros caminos (DECISIÓN POR DEFECTO: solo la compra en línea del cliente)
| Camino | ¿Aplica? |
|---|---|
| Compra en línea con cuenta | **Sí** |
| Compra de invitado (solo domicilio) y su reclamo `POST /orders/claim` | No: ya traen dirección de envío |
| Reembolsos, `reclaim-vault`, reposiciones, colocaciones, reparaciones automáticas | Exentos (operador o sistema) |
| Venta por operador, mostrador/Card Show, canje de saldo | No crean pedidos ni piezas en bóveda hoy (los únicos `order.create` son el de cuenta y el de invitado) |
| Buylist | No entra a la bóveda del cliente; ya exige `addressId` |

Si nace otro camino de compra del cliente a bóveda, reusa la misma comprobación del servidor.

**No retroactivo:** ver bóveda, pedidos y retirar no cambian; se pide en la siguiente compra. Borrar la dirección después se permite (`DELETE` sin cambio).

## 6. Automático y despliegue
Lo dispara la propia compra; sin proveedor nuevo ni captura del equipo; lo incompleto no cuenta y lo completa el cliente; no depende de sets ni cartas. Back y front salen en la **misma** publicación. Reversa: revertir el código (no hay datos que deshacer). Las pruebas de checkout con cuenta necesitan sembrar una dirección utilizable (⛔ no relajar la regla).

## 7. Criterios (qa)
- **BD-1** Cuenta sin direcciones ⇒ session `422 ADDRESS_REQUIRED`; 0 órdenes, 0 reservas, 0 PI, sin intento de código consumido.
- **BD-2** Solo incompletas o sin destinatario ⇒ el `422` del §2 con el `addressId` de la candidata; mismos ceros.
- **BD-3** Con una utilizable (aunque otra, la predeterminada, esté incompleta) ⇒ session como hoy.
- **BD-4** Total, IVA, comisión y envío idénticos a antes; `shippingAddressSnapshot` `null`.
- **BD-5** Se exige igual con SPEI, solo accesorios, `deckPulls`, con código y al reusar un pedido pendiente (que queda intacto si falla).
- **BD-6** Sin cambio: `quote`, invitado, reclamo, bóveda, pedidos, retiro y webhooks.
- **BD-7** UI sin dirección: alta en la página, «Pagar» apagado con motivo; al guardar paga sin recargar, con carrito y código. ES y EN, también en móvil.
- **BD-8** UI incompleta: «Completar dirección» y luego paga.
- **BD-9** Tras comprar, la ficha del cliente enseña la dirección.
- **BD-10** Borrar la dirección tras crear la sesión ⇒ el pago liquida normal; la siguiente compra vuelve a pedirla.

## 8. Ataques (seguridad-lead)
- Saltarse la pantalla llamando al API (sin dirección, con `pickup_lak`, con campos extra como `addressId` u objeto `address`).
- Dirección **ajena** por id en el body, o `PATCH`/`DELETE` de ella: nunca cuenta ni se modifica; los `422` jamás traen datos de otra cuenta.
- Fila incompleta heredada, destinatario solo espacios, país distinto de MX.
- Carrera borrar ↔ pagar: aceptada **sin candado** (ningún importe ni envío sale de esa fila); verificar que no produce `500` ni doble orden.
- Los `422` y logs sin PII (solo ids y nombres de campo).

## 9. Preguntas al dueño
1. Si el cliente borra su dirección después de comprar, ¿quieres que la ficha conserve la que tenía al comprar? **Recomiendo no** (se le vuelve a pedir en su siguiente compra; conservarla guarda más datos personales y toca el pedido).
2. A quienes ya compraron sin dirección, ¿se les pide al entrar, sin esperar a otra compra? **Recomiendo no** (estorba a quien solo quiere ver su bóveda; al retirar la dan de todos modos).
