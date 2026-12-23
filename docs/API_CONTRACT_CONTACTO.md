# §CONTACTO — ningún pedido sin nombre y celular (HECHOS:601 y 602, 2026-12-22; zona `orders` 💰: qa + seg.)

Dueño: «Necesito que se capture su WhatsApp el correo está bien pero yo debo de tenerlo hay que cerrar todos los gaps donde no dejan su información»; y sobre recoger en persona: «no debería de pasar esto […] como me coordino con el». Sustituye «el pickup no pide datos» de `API_CONTRACT_LAK_SPEI.md`. Sin migración, sin dial, sin job.

## 1. Huecos (leído del código)
- **Lote 1:** invitado que recoge (no pedía nada), reintento de invitado (reusaba sin actualizar datos) y `line1` vacía por API.
- **Lote 2:** solicitudes viejas de venta a la tienda (§4). **Fuera (P2):** Card Show, «Avísame», lista de deseos (sin dinero).
- **Ya exigen los datos:** compra y retiro con cuenta, crear venta, alta y cuentas viejas (puerta al entrar). Cuántos pedidos toca cada hueco: **NO MEDIDO**.

## 2. Regla
**Ningún pedido ni trámite de dinero se crea sin nombre, apellido y celular válidos, exigidos por el servidor antes de cualquier efecto; a quien ya es cliente se le pide en su siguiente compra o trámite.**
- **Celular válido:** `normalizeMxPhone` (`users/phone-mx.ts`): 10 dígitos MX, se guarda normalizado. Sin SMS ni unicidad.
- **Limpieza de invisibles:** antes de validar y de guardar se **borra** (no se rechaza) todo `\p{Default_Ignorable_Code_Point}` (U+200B, U+3164, U+115F, U+180x, selectores de variación); lo que quede vacío falla como vacío. Aplica a nombre y apellido (`normalizeNamePart`, servidor y front) y, en `session`, a `line1`, colonia, ciudad y estado.
- **Nombre válido:** reglas 1-4 de `users/person-name.ts` sobre el texto limpio. Una cuenta existente con un invisible suelto **no** vuelve a ver la puerta de nombre; una cuyo nombre es solo invisibles la ve con la casilla vacía.
- La puerta al entrar de §CELULAR/§NOMBRE (celular y nombre) **no cambia**; el «no al entrar» aplica a datos nuevos.

## 3. Lote 1 — recoger en persona (se construye primero)
### 3.1 Cuerpo y errores
- `POST /checkout/guest/session`: `shippingAddress` **obligatoria también con `pickup_lak`**, misma forma y validaciones que a domicilio (se quita el `@ValidateIf`, `dto:155`; el bloque `service:525-533` corre siempre). `shippingQuoteId` se ignora; envío 0.
- En `session`, ambas formas: `line1` limpia (§2), con trim, de **1 a 200**; `quote` conserva su tope de 200. Más de 200 ⇒ `400` en los dos.
- `POST /checkout/guest/quote`: **sin cambio** (con `pickup_lak` no se exige ni se envía dirección; no crea nada).
- Errores, idénticos a domicilio:

| Falla | Respuesta |
|---|---|
| Sin `shippingAddress`, o `line1`/colonia/ciudad/estado/CP mal | `400 VALIDATION_ERROR` |
| Nombre o apellido | `400 VALIDATION_ERROR` `details:{field:'recipientFirstName'\|'recipientLastName', reason}` |
| Celular ausente o inválido | `422 PHONE_INVALID` `details:{field:'phone'}` |
| País distinto de MX | `422 ADDRESS_NOT_MX` |

- Orden: `PICKUP_DISABLED` ⇒ `SPEI_UNAVAILABLE` ⇒ estos ⇒ lo demás. Un fallo deja 0 órdenes, reservas, PaymentIntent, intentos de código y sustituciones.
- **Reuso (ambas formas):** el `200` reused exige además que nombre, celular y dirección guardados sean iguales a los enviados (campo a campo); si difieren o faltan ⇒ camino de sustitución que ya existe (`201`, cancela el PI viejo). Excepción: SPEI vigente, manda `API_CONTRACT_SPEI_PANTALLA.md` §2 (los datos se corrigen sin cancelar el cobro).

### 3.2 Qué se guarda (domicilio: sin cambio)
`shippingAddressSnapshot` = `{ pickup:'lak', recipientName, phone, address:{ line1, line2, neighborhood, city, state, postalCode, country, references } }`. Los campos de más dentro de `shippingAddress` se ignoran y no se guardan (no dan `400`), igual que a domicilio.
- Nombre y celular **arriba**: los leen sin cambio la tarjeta, WhatsApp, búsquedas, reclamo y relleno de celular.
- Dirección **anidada**: para guía y cotización el pedido sigue «sin dirección» (`shipmentAddressMissing`), falla cerrado. El CHECK `Order_direct_ship_has_address_chk` se cumple.
- El `ShipmentRequest` copia el snapshot como hoy y conserva `fulfillment='ship'`. ⛔ No ponerle `pickup_lak`: ese campo es del retiro de bóveda (aviso de vencido, «Cancelar retiro», correos propios).
- Reclamo: para la libreta se usa `{recipientName, phone, ...address}` (solo cobrados, como hoy).

### 3.3 Nadie lo trata como enviable
- Predicado único `isPickup` (`pickup-shipment.ts`: envío **o** pedido `pickup_lak`) ⇒ `409 CONFLICT` en: cotizar y comprar guía (sin guía no hay seguro), `…/tracking`, pasar a `guia|enviado` (`PATCH …/status`), «Salida de hoy»/rastreo y corregir dirección. `assertCanAdvance` solo niega `guia` (lo usa «Entregado en persona»).
- ⛔ El permiso de cancelar desde `picking` **no** se amplía: sigue solo para el retiro de bóveda.
- **Salida de lo que ya quedó en `guia`** (guía puesta antes del lote): `POST /admin/shipments/:id/delivered-in-person` acepta además `guia` si `isPickup`, preparado, `labelSource` `manual` o nulo, sin `providerShipmentId` ni compra en curso. En la misma escritura (CAS): `entregado`, `labelSource='in_person'`, `carrier` y `trackingNumber` nulos (los anteriores van en `before` de la bitácora). `shippingCostCents` y su IVA anotados con esa guía se **conservan** y siguen contando en Finanzas como costo de envío (solo en el total; el panel no permite corregirlo en ese pedido). Piezas, correo, respuesta e idempotencia: los de siempre. Sin `isPickup`, `guia` sigue en `409 SHIPMENT_HAS_LABEL`.
- Con guía Skydropx: `409 SHIPMENT_HAS_LABEL`; primero se anula (`label/cancel`, sin cambio en servidor: no compra ni manda correo) y luego «Entregado en persona». Solo si `fulfillment='pickup_lak'` (fuera, textos sin cambio): botón «Anular guía» / "Void label"; título y botones de la ventana, los de siempre; cuerpo «Se cancela en Skydropx y el saldo regresa; si Skydropx no devuelve todo, la diferencia queda como ajuste en «Finanzas». El pedido no se cancela: vuelve a «preparado» para que lo entregues en persona. No se compra otra guía y el cliente no recibe correo por anularla.» / "It's cancelled in Skydropx and the balance comes back; if Skydropx doesn't return all of it, the difference is recorded as an adjustment in “Finance”. The order isn't cancelled: it goes back to “prepared” so you can hand it over in person. No other label is bought and the customer gets no email for voiding it."; final «Guía anulada. Entrega el pedido con «Entregado en persona».» / "Label voided. Hand the order over with “Delivered in person”."
- `GET …/departure` excluye lo que es `isPickup`, de los grupos y de `manualPending`.
- Panel («Envíos», pickup en `guia`): botón «Entregado en persona» y aviso «Se recoge en persona: la guía anotada antes no se usa. Cuando lo entregues, pulsa «Entregado en persona».» / "Picked up in person: the label recorded earlier isn't used. When you hand it over, press “Delivered in person”." Con guía Skydropx, sin botón y «Se recoge en persona. Pulsa «Anular guía» y después «Entregado en persona».» / "Picked up in person. Press “Void label”, then “Delivered in person”."
- Front M4: sin «Capturar guía», sin «dirección incompleta» ni «corregir»; tarjeta y **hoja de impresión** sin bloque «a dónde» (nombre, «Recoge en persona» y, en pantalla, celular); dicen «Para entregar» (no «Para enviar») y «Paso 2 de 2 · Empaca y entrégalo en persona», «Deshacer preparado» avisa que para entregar habrá que prepararlo otra vez, y en «Envíos» no hay «Marcar enviado».

### 3.4 Back-office
- Tarjeta: nombre y botón de WhatsApp del cliente (salen de `recipientName`/`phone`).
- Detalle M3: además la dirección anidada bajo «Domicilio del cliente (recoge en persona: no se envía)».
- **Pedidos viejos** (`pickup_lak` sin nombre ni celular): en vez de `nameMissing` («hueco del registro»): «Pedido hecho antes de pedir nombre y celular. El cliente agenda su cita por WhatsApp; si no ha escrito, escríbele a su correo.» / «Order placed before we asked for name and mobile. The customer books by WhatsApp; if they haven't written, email them.» El correo es enlace `mailto:` con el folio en el asunto. «Sin WhatsApp» se queda.
- Pedidos `pending` creados antes del cambio aún se pueden pagar (tarjeta 60 min, SPEI ≤ 72 h): ⛔ el webhook nunca rechaza dinero por falta de datos; se ven como viejos.

### 3.5 Pantalla y textos
- `GuestCheckoutView` / `validateGuestForm`: con recoger, **el mismo formulario y validaciones** que a domicilio; los `400/422` se pintan en su campo; no se pide cotización. Título «Tus datos» / «Your details»; falta: «Para pagar, completa tus datos.» / «To pay, complete your details.» Si lo que frena PAGAR es el correo sin confirmar, el motivo ofrece «Ir a la casilla», que lleva a ella.
- `checkout…pickupLak.hint` ES: «Agendas tu cita por WhatsApp después de pagar. Sin cita no podemos entregarte. Te pedimos nombre, celular y domicilio para coordinar contigo; no se envía nada.» EN: "You schedule your appointment on WhatsApp after paying. Without an appointment we can't hand it over. We ask for your name, mobile number and address so we can reach you; nothing is shipped."
- Al recoger, ninguna ayuda habla de envío ni paquetería (a domicilio no cambian):
  - Celular: «10 dígitos. Lo usamos para coordinar contigo la entrega por WhatsApp.» / "10 digits. We use it to arrange your pickup on WhatsApp."
  - `geo.manualHint`, `geo.cpNotInCatalog`, `geo.manualAllIntro`: sin la última cláusula («La/los revisamos antes de enviar»; EN "We check it/them before shipping").
  - Referencias: «Referencias (opcional)» / "References (optional)"; ayuda «Hasta {max} caracteres.» / "Up to {max} characters."
- Correo de confirmación: ninguna plantilla promete «sin dirección»; sin cambio y sin PII nueva.
- Aviso de privacidad (solo existe en español), renglón del comprador sin cuenta: «correo, nombre de quien recibe, teléfono y dirección (también si recoges en persona, para coordinar la entrega)».

### 3.6 Variante si el dueño responde «sin dirección»
Cuerpo `pickupContact:{firstName,lastName,phone}` (mismas reglas y códigos) y `shippingAddress` ignorada; snapshot `{ pickup:'lak', recipientName, phone }`; pantalla y hint solo con nombre y celular; privacidad sin cambio; §3.3, §3.4 y reuso igual.

### 3.7 Automático y despliegue
Lo dispara la compra; sin proveedor nuevo ni captura del equipo; lo inválido se rechaza al momento; no depende de sets ni de contar datos en producción. Errores de forma (sin dirección, calle, CP) salen antes que `PICKUP_DISABLED`; los de nombre, celular y país, después. Back y front en la **misma** publicación. Reversa: revertir código (los snapshots nuevos se leen sin daño y siguen sin ser cotizables).

## 4. Huecos restantes (un lote por publicación, HECHOS:537)
2. **Venta a la tienda, solicitudes viejas:** `@RequirePhone()` + `@RequireName()` en `respond`, `offer-response`, `revision-response`, `pickup`, `declare-shipped` y `pickup-address` de la solicitud. Por defecto: todas; el front ya trae la puerta.
3. **Card Show / avisos:** solo si el dueño contesta que sí a P2.
4. **Previo al lote 1, al siguiente (`PENDIENTES.md`):** CT-S4 (NUL o cuerpo > 100 KB ⇒ `500`), CT-Q3 («Cancelar retiro» en pedido de invitado), CT-Q4 (búsqueda sensible a mayúsculas), CT-Q5 («El envío cambió a MX$0.00»).

## 5. Criterios (qa)
- **CT-1** Recoger sin `shippingAddress` por API ⇒ `400`; con cada dato mal, la tabla de §3.1; siempre con los ceros de §3.1 (tarjeta y SPEI; piezas, solo accesorios, `deckPulls`, con código).
- **CT-2** Recoger con datos válidos ⇒ envío 0, mismo total que antes, 0 llamadas a Skydropx, snapshot de §3.2, celular normalizado.
- **CT-3** `line1` vacío o solo espacios ⇒ `400` en ambas formas de entrega.
- **CT-4** Reintento con los mismos datos ⇒ `200` reused; con otro celular, nombre o calle, o sobre un pendiente sin datos ⇒ `201` con los nuevos y el PI viejo cancelado. SPEI vigente: SP-12.
- **CT-5** Pagado: tarjeta M4 con nombre y WhatsApp, sin «Sin nombre registrado», sin «Capturar guía»; búsqueda por nombre lo halla; la hoja impresa no trae dirección.
- **CT-6** En un pickup de invitado: cotizar, comprar guía, `tracking`, `guia`, `enviado` y corregir dirección ⇒ `409`; «Entregado en persona» sigue funcionando y «cancelar» desde `picking` sigue negado.
- **CT-7** Pickup viejo sin datos: texto de §3.4 con enlace de correo; no rompe tarjeta, detalle, lista ni impresión; se puede entregar.
- **CT-8** Pantalla ES/EN y móvil: mismo formulario al elegir recoger; cambiar de forma de entrega no pierde lo escrito; textos de §3.5; `grep "No pedimos dirección" frontend/messages` = 0.
- **CT-9** A domicilio y bóveda sin cambios (salvo CT-3, CT-4 y §2); reclamo copia celular y guarda la dirección en la libreta.
- **CT-10** Pickup en `guia` (manual o sin origen): «Entregado en persona» ⇒ `200`, §3.3, piezas salen una vez; repetir ⇒ `200` sin correo. No pickup en `guia` ⇒ `409`. Skydropx ⇒ `409`, y tras anular ⇒ `200`.
- **CT-11** Ese pickup no sale en «Salida de hoy» (grupos ni contador); la fila trae botón y aviso de §3.3, ES/EN. Con guía Skydropx: «Anular guía» y su ventana de §3.3, sin «comprar otra» ni «correo con la guía nueva»; al anular, 0 correos y aparece «Entregado en persona». Un envío a domicilio conserva sus textos.
- **CT-12** `line1` de 200 ⇒ pasa; de 201 ⇒ `400` en `session` (`ship` y `pickup_lak`) y en `quote` a domicilio.
- **CT-13** `line1`, colonia, ciudad o estado solo invisibles ⇒ `400` en `session`; mezclados con texto ⇒ se guarda limpio.
- **CT-14** Nombre solo invisibles ⇒ `400`; `Ana`+U+FE0F ⇒ se guarda `Ana`; cuenta que ya lo tenía ⇒ `nameRequired:false`.
- **CT-15** Al recoger, ES/EN: textos de §3.5 y ningún «paquetería», «enviar», «repartidor» ni «guía» en las ayudas.
- **CT-16** El `mailto:` de §3.4 codifica el correo (`a?bcc=x@dominio` no añade parámetros); una sola lista de claves de dirección.

## 6. Ataques (seguridad-lead)
- Saltarse la pantalla: API sin datos, `null`, tipos raros, campos extra, `fulfillment` mezclado, `quote` seguido de `session`.
- Celular basura (`0000000000`, `1234567890`, letras, arreglo); nombre de un carácter, repetido, solo marcas, solo invisibles (U+3164, U+115F, U+200B), bidi, HTML; `line1` de espacios o de 201+.
- Reintento de un pago viejo sin datos (token propio y ajeno); pagar el `clientSecret` viejo (no debe duplicar pedido).
- Carreras: dos `session` con datos distintos y el mismo token; reintento contra webhook. Un solo pedido vivo, datos del que se cobra.
- Forzar guía o seguro sobre un pickup con rol operador.
- PII: `/pedido` y el seguimiento público no dan celular, calle ni nombre completo (solo `recipientNameMasked`); errores y logs sin valores.

## 7. Preguntas al dueño (no frenan; se construye el valor por defecto)
1. **P1** A quien recoge, ¿además de nombre y WhatsApp le pedimos dirección? Por defecto **sí** (la nombraste). Si no: §3.6.
2. **P2** En Card Show y «Avísame cuando vuelva» (no hay dinero), ¿celular obligatorio? Por defecto **no** (menos gente se apuntaría).
3. **P3** A quienes ya compraron para recoger sin datos, ¿se les manda un correo aparte pidiéndolos? Por defecto **no** (su confirmación trae el botón de cita; la tarjeta te deja escribirles).
