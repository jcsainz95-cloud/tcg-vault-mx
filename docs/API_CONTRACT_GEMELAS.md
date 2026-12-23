# API_CONTRACT_GEMELAS — Dos pestañas de invitado 💰

Sobre `a0a22916`. Cierra POOL-Q1. Solo `frontend/`: sin cambio de servidor, API, esquema ni migración.

## 1. Regla
De dos pestañas que reintentan sale un pedido pagable: la ganadora conserva su ventana y paga; la perdedora conserva el carrito y lee por qué. Un pedido creado es una **foto**: cambiar o vaciar el carrito compartido no cierra su ventana.

**Sin servidor:** la perdedora sigue en `409`, sin secreto ni token ajenos; ligar pedidos pide esquema.

## 2. Registro de intentos (`localStorage`, misma tienda)
Entradas `{attemptId, inventoryItemIds, accessoryIds, deckSlugs, reservedUntil?, expiresAt}`. ⛔ Token, `clientSecret`, correo, dirección, folio, importes.
- Se escribe **antes** del `POST` de sesión de invitado (`expiresAt` = ahora + 76 min).
- `201`/`200`: guarda `reservedUntil`, `expiresAt` = eso + 16 min (barrido), y borra las demás entradas que ya tenían `reservedUntil`.
- Rechazo del servidor (`4xx`, `503`): borra **solo la suya**, antes de recotizar. Sin respuesta o `500`: se queda.
- Pago confirmado o SPEI creado: borra las entradas de esas piezas.
- Al leer: descarta lo vencido o mal formado; `expiresAt` nunca a más de 76 min; máx. 10.

**Retenida** = no disponible por el servidor (sin `reservedByYou`) **y** en el registro. No se poda ni se corrige: piezas, ni accesorios o paquetes faltos de existencias (en la cotización y en los errores de sesión); ni el paquete `deck_incomplete` cuyo `slug` está en una entrada con alguna pieza retenida. Lo demás, **como hoy**. Prevalece sobre «sin token ⇒ se poda» (§4-R.3). La vista con cuenta no consulta el registro. Se reevalúa al cambiar este (también desde otra pestaña): si ambas fallan porque otro compró, ambas podan.

Con algo retenido: aviso §4 (no `payError` ni «ya no disponible»; oculto mientras `creating`), PAGAR apagado con ese motivo, y sin total ni importes de envío si no queda nada cobrable (⛔ «MX$0.00»). El aviso va arriba, no en la barra móvil (≤ 120 px): recibe el foco al aparecer y PAGAR lo referencia. Con algo retenido, aunque quede qué cobrar, no se anuncia «El envío cambió a…». Recotiza solo al cambiar el registro, al volver a la pestaña y al llegar `expiresAt`.

**Anuncio de poda** (`tcg.guestPruned`): quien poda avisa a las otras pestañas, que lo dicen solo por piezas de su carrito. Lleva `{at, items:[{inventoryItemId, cardName}]}`; ⛔ lo mismo que el registro. Se borra tras escribirlo; solo se atiende el evento `storage`. Máx. 100 piezas, sin ids repetidos, nombre ≤ 200 caracteres; lo demás se ignora. El nombre se pinta como texto.

## 3. Ventana de pago
Con la ventana de tarjeta abierta, ni `CheckoutView` cambia de vista (carrito vacío, sesión iniciada en otra pestaña) ni la cotización la desmonta. Invitado y cuenta. La cierra solo el comprador o la confirmación. Sustituido el pedido, Stripe rechaza su PI `canceled`.

## 4. Textos (es / en)
`checkout.twin.held`
- es: «Lo que falta está apartado por un pago que empezaste en este navegador. Sigue en tu carrito y aquí no se cobró nada. Termina en la pestaña donde abriste el pago; si la cerraste, podrás intentar de nuevo a más tardar a las {time} (hora de la Ciudad de México).»
- en: "What's missing is on hold for a payment you started in this browser. It's still in your cart and nothing was charged here. Finish in the tab where you opened the payment; if you closed it, you can try again by {time} (Mexico City time)."

`checkout.twin.heldNoTime`: igual, con «en una hora y cuarto como máximo» / "within an hour and 15 minutes at most". `{time}` = `expiresAt`. Sale `heldNoTime` si la entrada que más tarda en caducar no tiene `reservedUntil`.

POOL-Q3, `checkout.retry.ownActive`:
- es: «Este carrito ya está reservado a tu nombre ({orderNumber}), sin cobro doble: si no cambiaste nada, al pagar recuperas ese pedido; si cambiaste algo, uno nuevo lo sustituye.»
- en: "This cart is already reserved for you ({orderNumber}), with no double charge: if nothing changed, paying resumes that order; if you changed something, a new one replaces it."

POOL-Q2 fuera: pide lógica.

## 5. Criterios (`qa`: navegador, backend real, dos pestañas)
- GI-1 Reintento a la vez con el mismo token, Stripe normal y a 9 s; en ambos casos UN PI vivo y carrito intacto en las dos, **10/10** cada uno: (a) carrito igual ⇒ `200`+`200` del mismo PI, pagado en una la otra no cobra; (b) carrito cambiado antes ⇒ `201`+`409` (la perdedora de GI-2 y GI-3).
- GI-2 La ventana de la ganadora sigue abierta y paga **5/5**.
- GI-3 La perdedora muestra `held`, PAGAR apagado, sin «se quitaron»; recargada, igual **5/5**. A 360 px: aviso arriba, con foco y referido por PAGAR; barra ≤ 120 px; sin «El envío cambió».
- GI-4 Pestaña nueva sin token mientras la otra paga: igual que GI-3 **3/3**; también carrito con accesorio y paquete de última existencia **3/3**.
- GI-5 Otro navegador se lleva la pieza: se poda y avisa como hoy, en una y en dos pestañas (avisan ambas; `tcg.guestPruned` no queda guardada) **5/5**.
- GI-6 Vaciar el carrito en B no cierra la ventana de A, invitado y cuenta **3/3** cada uno.
- GI-7 Abandonada la ventana y liberada la reserva, la perdedora paga sin volver a agregar nada **2/2**.

**Candado** (vitest + Playwright, dos páginas de un contexto), rojo al: escribir el registro tras la respuesta; podar sin mirarlo; dejar la entrada tras un `409` propio; restaurar la vista vacía con ventana abierta.

## 6. Ataques (`seguridad-lead`)
Dos PI confirmables; ventana vieja tras sustituir; secretos o datos personales en el registro; escribirlo desde URL, `postMessage` o página ajena; que salga al servidor; registro o `tcg.guestPruned` manipulados o gigantes (no rompen, vacían ni inyectan HTML).

**Límites:** pieza que otro toma tras liberarse la propia (o `deck_incomplete` ajeno junto a una retenida): retenida hasta `expiresAt`, sin cobro. Entre dispositivos o con cuenta, como hoy.

## 7. Tareas
`frontend`: §2–§4 y candado. **AUTO:** todo nace al pagar y caduca solo.
