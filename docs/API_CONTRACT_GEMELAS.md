# API_CONTRACT_GEMELAS — Dos pestañas de invitado 💰

Sobre `a0a22916`. Cierra POOL-Q1. Solo `frontend/`: sin servidor, API, esquema ni migración.

## 1. Regla
De dos pestañas que reintentan sale un pedido pagable: la ganadora conserva su ventana y paga; la perdedora (`409`, sin secreto ni token ajenos) conserva el carrito y lee por qué. Un pedido creado es una **foto**: cambiar el carrito compartido no cierra su ventana.

## 2. Registro de intentos (`localStorage`)
`{attemptId, inventoryItemIds, accessoryIds, deckSlugs, paymentIntentId?, reservedUntil?, expiresAt}`. ⛔ Token, `clientSecret`, correo, dirección, folio, importes.
- Se escribe **antes** del `POST` de sesión de invitado (`expiresAt` = ahora + 76 min).
- `201`/`200`: guarda `paymentIntentId`, `reservedUntil` y `expiresAt` = este + 16 min; borra las demás con `reservedUntil` que compartan algún id.
- `4xx`/`503`: borra **solo la suya**, antes de recotizar. Sin respuesta o `500`: se queda.
- Pago confirmado o SPEI creado: borra las entradas de esas piezas.
- Vuelta de 3DS (ocurre en el seguimiento público, `/pedido?token=…`, no en el checkout) con `redirect_status` `succeeded`|`processing` y el `payment_intent` de una entrada: quita sus ids del carrito, la entrada y el token de reintento; se lee antes de limpiar la URL. Borra también las entradas que compartan esos ids.
- Al leer: descarta lo vencido o mal formado; `expiresAt` ≤ 76 min; máx. 10.

**Retenida** = no disponible por el servidor (sin `reservedByYou`) **y** en el registro. No se poda ni corrige: piezas, accesorios o paquetes sin existencias (en cotización y errores de sesión), y el paquete `deck_incomplete` cuyo `slug` está en una entrada con alguna pieza retenida. Lo demás, **como hoy**. Prevalece sobre «sin token ⇒ se poda» (§4-R.3). La vista con cuenta no consulta el registro. Se reevalúa al cambiar este: si ambas fallan porque otro compró, ambas podan.

Con algo retenido: aviso §4 (no `payError` ni «ya no disponible»; oculto mientras `creating`), PAGAR apagado; sin total ni importes de envío si no queda nada cobrable (⛔ «MX$0.00»); nunca «El envío cambió a…». El aviso va arriba, no en la barra móvil, y PAGAR lo referencia; se anuncia al aparecer (región viva) y toma el foco solo si sale tras pulsar PAGAR. Recotiza solo al cambiar el registro, al volver a la pestaña y al llegar `expiresAt`.

**Salida siempre:** el aviso lista cada retenida por nombre con «Quitar» (sale del carrito; un paquete, su `deckPull`); solo quita el cliente. Sin retenidas, PAGAR vuelve con la cotización nueva y cobra lo que muestra. No se paga dejándolas dentro: obligaría a filtrar sesión y envío y a no vaciarlas al confirmar. Quitadas las cartas de un deck, su paquete ya no está retenido: sale como hoy, con aviso.

**Anuncio de poda** (`tcg.guestPruned`): quien poda avisa a las otras pestañas, que lo dicen solo por piezas de su carrito. `{at, items:[{inventoryItemId, cardName}]}`, con los ⛔ del registro. Se borra tras escribirlo; solo se atiende el evento `storage`. Máx. 100 piezas sin ids repetidos, nombre ≤ 200 caracteres y pintado como texto.

## 3. Ventana de pago
Con la ventana de tarjeta abierta, ni `CheckoutView` cambia de vista (carrito vacío, sesión iniciada en otra pestaña) ni la cotización la desmonta. Invitado y cuenta. La cierra solo el comprador o la confirmación. Sustituido el pedido, Stripe rechaza su PI `canceled`.

**Excepción:** si la cuenta que abrió la ventana cierra sesión o cambia de usuario, se cierra y la vista se rehace de cero: ningún dato del anterior (dirección, correo, nombre, SPEI) visible ni prellenado. El pedido queda pendiente («Reanudar pago»). Cargar la sesión no es cambio. Se rehace aun sin ventana abierta, y vacía la caché de consultas.

## 4. Textos (es / en)
`checkout.twin.held`
- es: «Lo que falta está apartado por un pago que empezaste en este navegador. Sigue en tu carrito y aquí no se cobró nada. Si abriste el pago en otra pestaña, termínalo ahí; si no, podrás intentar de nuevo a más tardar a las {time} (hora de la Ciudad de México).»
- en: "What's missing is on hold for a payment you started in this browser. It's still in your cart and nothing was charged here. If you opened the payment in another tab, finish it there; if not, you can try again by {time} (Mexico City time)."

`checkout.twin.heldNoTime`: igual, con «en una hora y cuarto como máximo» / "within an hour and 15 minutes at most". `{time}` = `expiresAt`; sale si la entrada que más tarda no tiene `reservedUntil`.

`checkout.twin.remove`: «Quitar» / "Remove". `.unnamed`: «Producto apartado» / "Held item". `.removeHint`, si queda algo cobrable: «Para pagar lo demás ahora, quita lo apartado.» / "To pay for the rest now, remove the held items."

POOL-Q3, `checkout.retry.ownActive`:
- es: «Este carrito ya está reservado a tu nombre ({orderNumber}), sin cobro doble: si no cambiaste nada, al pagar recuperas ese pedido; si cambiaste algo, uno nuevo lo sustituye.»
- en: "This cart is already reserved for you ({orderNumber}), with no double charge: if nothing changed, paying resumes that order; if you changed something, a new one replaces it."

POOL-Q2 fuera: pide lógica.

## 5. Criterios (`qa`: navegador, backend real, dos pestañas)
- GI-1 Reintento a la vez, mismo token, Stripe normal y a 9 s; UN PI vivo y carritos intactos, **10/10** cada caso: (a) carrito igual ⇒ `200`+`200` del mismo PI, pagado en una la otra no cobra; (b) cambiado antes ⇒ `201`+`409` (la perdedora).
- GI-2 La ganadora sigue con su ventana y paga **5/5**.
- GI-3 La perdedora muestra `held`, PAGAR apagado, sin «se quitaron»; recargada, igual **5/5**. A 360 px: aviso arriba, con foco si sale tras pulsar PAGAR y referido por PAGAR; barra ≤ 120 px; sin «El envío cambió».
- GI-4 Pestaña nueva sin token mientras la otra paga: como GI-3 **3/3**; también con accesorio y paquete de última existencia **3/3**.
- GI-5 Otro navegador se lleva la pieza: se poda y avisa como hoy, en una y dos pestañas (ambas; `tcg.guestPruned` no queda) **5/5**.
- GI-6 Vaciar el carrito en B no cierra la ventana de A, invitado y cuenta **3/3** cada uno.
- GI-7 Abandonada la ventana y liberada la reserva, la perdedora paga sin volver a agregar **2/2**.
- GI-8 Ganadora cerrada + pieza nueva: al quitar las retenidas se paga solo la nueva, por el total mostrado **3/3**. Con deck retenido, sin sus cartas su paquete sale con aviso.
- GI-9 Tras 3DS pagado, ni `held` ni esas piezas **2/2**; con `payment_intent` inventado nada cambia **2/2**.
- GI-10 Cerrar sesión, o entrar otra cuenta, con la ventana abierta: cumple §3 **3/3** cada uno.

**Candado** (vitest + Playwright, dos páginas), rojo al: escribir el registro tras la respuesta; podar sin mirarlo; dejar la entrada tras un `409` propio; restaurar la vista vacía con ventana abierta. e2e: «retenida + pieza nueva: hay salida», «cerrar sesión con la ventana abierta».

## 6. Ataques (`seguridad-lead`)
Dos PI confirmables; ventana vieja tras sustituir; URL de vuelta forjada (`redirect_status` + `payment_intent`) contra el carrito, el registro o el token de reintento de otra persona; secretos o datos personales en el registro; escribirlo desde URL (salvo 3DS), `postMessage` o página ajena; que salga al servidor; registro o `tcg.guestPruned` manipulados o gigantes (no rompen, vacían ni inyectan HTML).

**Límites:** pieza que otro toma tras liberarse la propia (o `deck_incomplete` ajeno junto a una retenida): retenida hasta `expiresAt`, sin cobro. Entre dispositivos o con cuenta, como hoy. 3DS que no vuelve: aviso hasta `expiresAt`. GEM-Q4 (la perdedora no sabe que se pagó): aceptado. Al salir la cuenta, lo apartado por su pedido pendiente sale del carrito como invitado («ya no está disponible»); se retoma entrando, con «Reanudar pago»: aceptado.

## 7. Tareas
`frontend`: §2–§4 y candado. **AUTO:** todo nace al pagar y caduca solo.
