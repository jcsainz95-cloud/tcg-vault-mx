# §CONTACTO — ningún pedido sin nombre y celular (HECHOS:601 y 602, 2026-12-22; zona `orders` 💰: qa + seg.)

Dueño: «Necesito que se capture su WhatsApp el correo está bien pero yo debo de tenerlo hay que cerrar todos los gaps donde no dejan su información»; y sobre recoger en persona: «no debería de pasar esto […] como me coordino con el». Sustituye «el pickup no pide datos» de `API_CONTRACT_LAK_SPEI.md`. Sin migración, sin dial, sin job.

## 1. Inventario (leído del código; nada ejecutado)
| Camino | Exige hoy (¿servidor?) | Evidencia | Estado |
|---|---|---|---|
| Invitado a domicilio | nombre, apellido, celular, dirección (servidor); `line1` acepta vacío por API | `guest-checkout.service.ts:525-533`; `guest-checkout.dto.ts:35` | **hueco menor** |
| Invitado recoger en persona | nada | `guest-checkout.service.ts:514,525,699` | **HUECO** |
| Reintento invitado (`retryOfCheckoutToken`) | valida el cuerpo, pero al reusar devuelve el pedido viejo sin actualizar sus datos | `guest-checkout.service.ts:623-636` | **HUECO** |
| Compra con cuenta a bóveda (tarjeta, SPEI, reuso) | celular y nombre (servidor); dirección: §BOVEDA-DIRECCION, en construcción | `orders.controller.ts:59-62` | sin hueco |
| Enlace de pedido fallido `/orders/retry/resolve` | no crea nada: rearma el carrito | `order-retry.controller.ts:19-24` | sin hueco |
| Reclamo `POST /orders/claim` | celular (servidor); nombre no; no crea trámite | `order-claim.service.ts:104-117` | sin hueco |
| Retiro de bóveda con envío | celular, nombre, dirección completa con destinatario (servidor) | `shipments.controller.ts:30-33`; `shipments.service.ts:679-686` | sin hueco |
| Retiro que se recoge en Lak | celular y nombre; sin dirección a propósito | `shipments.controller.ts:30-33`; `shipments.service.ts:838-857` | sin hueco |
| Venta a la tienda: crear solicitud | celular, nombre, dirección de origen (servidor) | `buylist.controller.ts:135-139`; `buylist.service.ts:2586-2610` | sin hueco |
| Venta: aceptar oferta/revisión, declarar envío, cómo recoger | sin guarda en servidor; la pantalla sí pide (puerta) | `buylist.controller.ts:187-298` | **hueco** (solo solicitudes viejas) |
| Alta: correo, solo-correo, Google nuevo, alta por admin | celular y nombre (servidor) | `auth.service.ts:210-211,257-260,960,1045`; `admin.service.ts:848-850` | sin hueco |
| Cuentas anteriores a §CELULAR/§NOMBRE | puerta al entrar + guardas en dinero + job de relleno | `PhoneGateForm.tsx:48`; `phone-required.guard.ts:23` | sin hueco |
| Envíos, colocaciones, «Por reponer» | los crea el sistema; el cliente no captura | `shipment-prep.service.ts:1083`; `payments.service.ts:738` | no aplica |
| Disputas | retiradas (`410`) | `disputes.controller.ts:22-25` | no aplica |
| Card Show, «Avísame», lista de deseos | no son pedido ni trámite de dinero; registro de vendedor exige celular, `leads` opcional | `card-show-signup.service.ts:62-63`; `card-show.service.ts:188` | fuera (P2) |

Cuántos pedidos reales toca cada hueco: **NO MEDIDO**.

## 2. Regla
**Ningún pedido ni trámite de dinero se crea sin nombre, apellido y celular válidos, exigidos por el servidor antes de cualquier efecto; a quien ya es cliente se le pide en su siguiente compra o trámite.**
- **Celular válido:** `normalizeMxPhone` (`users/phone-mx.ts`): 10 dígitos MX, se guarda normalizado. Sin SMS ni unicidad.
- **Nombre válido:** reglas 1-4 de `users/person-name.ts`. **Se añade:** se rechaza (`reason:'bad_chars'`) todo `\p{Default_Ignorable_Code_Point}` (p. ej. U+3164, U+115F, que hoy cuentan como letra: leído, no ejecutado). Mismo cambio en `validateNamePart` del front.
- La puerta al entrar de §CELULAR/§NOMBRE (celular y nombre) **no cambia**; el «no al entrar» aplica a datos nuevos.

## 3. Lote 1 — recoger en persona (se construye primero)
### 3.1 Cuerpo y errores
- `POST /checkout/guest/session`: `shippingAddress` **obligatoria también con `pickup_lak`**, misma forma y validaciones que a domicilio (se quita el `@ValidateIf`, `dto:155`; el bloque `service:525-533` corre siempre). `shippingQuoteId` se ignora; envío 0.
- Para ambas formas de entrega: `line1` con trim y mínimo 1.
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
`shippingAddressSnapshot` = `{ pickup:'lak', recipientName, phone, address:{ line1, line2, neighborhood, city, state, postalCode, country, references } }`.
- Nombre y celular **arriba**: los leen sin cambio la tarjeta, WhatsApp, búsquedas, reclamo y relleno de celular.
- Dirección **anidada**: para guía y cotización el pedido sigue «sin dirección» (`shipmentAddressMissing`), falla cerrado. El CHECK `Order_direct_ship_has_address_chk` se cumple.
- El `ShipmentRequest` copia el snapshot como hoy y conserva `fulfillment='ship'`. ⛔ No ponerle `pickup_lak`: ese campo es del retiro de bóveda (aviso de vencido, «Cancelar retiro», correos propios).
- Reclamo: para la libreta se usa `{recipientName, phone, ...address}` (solo cobrados, como hoy).

### 3.3 Nadie lo trata como enviable
- Predicado único `isPickup = shipment.fulfillment='pickup_lak' || order.fulfillment='pickup_lak'` ⇒ `409 CONFLICT` en: cotizar y comprar guía (`label-quote.service.ts:471` y relectura `label-purchase.service.ts:401`; con ello no hay seguro), captura manual `…/tracking` (`shipments.service.ts:2521`), pasar a `guia|enviado` (`:2070`, `shipment-prep.service.ts:1292`) y corregir dirección (`shipment-address.service.ts:208`). Hoy esas guardas miran solo el envío y **no** cubren al invitado que recoge.
- ⛔ El permiso de cancelar desde `picking` (`:2074`) **no** se amplía: sigue solo para el retiro de bóveda.
- Front M4: sin «Capturar guía», sin «dirección incompleta» ni «corregir»; tarjeta y **hoja de impresión** sin bloque «a dónde» (nombre, «Recoge en persona» y, en pantalla, celular).

### 3.4 Back-office
- Tarjeta: nombre y botón de WhatsApp del cliente (salen de `recipientName`/`phone`).
- Detalle M3: además la dirección anidada bajo «Domicilio del cliente (recoge en persona: no se envía)».
- **Pedidos viejos** (`pickup_lak` sin nombre ni celular): en vez de `nameMissing` («hueco del registro»): «Pedido hecho antes de pedir nombre y celular. El cliente agenda su cita por WhatsApp; si no ha escrito, escríbele a su correo.» / «Order placed before we asked for name and mobile. The customer books by WhatsApp; if they haven't written, email them.» El correo es enlace `mailto:` con el folio en el asunto. «Sin WhatsApp» se queda.
- Pedidos `pending` creados antes del cambio aún se pueden pagar (tarjeta 60 min, SPEI ≤ 72 h): ⛔ el webhook nunca rechaza dinero por falta de datos; se ven como viejos.

### 3.5 Pantalla y textos
- `GuestCheckoutView` / `validateGuestForm`: con recoger, **el mismo formulario y validaciones** que a domicilio; los `400/422` se pintan en su campo; no se pide cotización. Título «Tus datos» / «Your details»; falta: «Para pagar, completa tus datos.» / «To pay, complete your details.»
- `checkout…pickupLak.hint` ES: «Agendas tu cita por WhatsApp después de pagar. Sin cita no podemos entregarte. Te pedimos nombre, celular y domicilio para coordinar contigo; no se envía nada.» EN: "You schedule your appointment on WhatsApp after paying. Without an appointment we can't hand it over. We ask for your name, mobile number and address so we can reach you; nothing is shipped."
- Correo de confirmación: ninguna plantilla promete «sin dirección»; sin cambio y sin PII nueva.
- Aviso de privacidad: ya cubre nombre, teléfono y dirección sin cuenta (`privacidad.es.ts:129-130`), pero dice «de envío». Ajustar ese renglón (ES y EN, con sus pruebas literales): «correo, nombre de quien recibe, teléfono y dirección (también si recoges en persona, para coordinar la entrega)».

### 3.6 Variante si el dueño responde «sin dirección»
- Cuerpo: con `pickup_lak`, campo `pickupContact:{firstName,lastName,phone}` (mismas reglas y códigos); `shippingAddress` sigue ignorada.
- Snapshot: `{ pickup:'lak', recipientName, phone }`.
- Pantalla: solo nombre, apellido y celular; el hint dice «nombre y celular»; el aviso de privacidad no cambia.
- §3.3, §3.4 y el reuso quedan igual.

### 3.7 Automático y despliegue
Lo dispara la compra; sin proveedor nuevo ni captura del equipo; lo inválido se rechaza al momento; no depende de sets. Back y front en la **misma** publicación. Reversa: revertir código (los snapshots nuevos se leen sin daño y siguen sin ser cotizables).

## 4. Huecos restantes (un lote por publicación, HECHOS:537)
2. **Venta a la tienda, solicitudes viejas:** `@RequirePhone()` + `@RequireName()` en `respond`, `offer-response`, `revision-response`, `pickup`, `declare-shipped` y `pickup-address` de la solicitud. Por defecto: todas; el front ya trae la puerta.
3. **Card Show / avisos:** solo si el dueño contesta que sí a P2.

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

## 6. Ataques (seguridad-lead)
- Saltarse la pantalla: API sin datos, `null`, tipos raros, campos extra, `fulfillment` mezclado, `quote` seguido de `session`.
- Celular basura (`0000000000`, `1234567890`, letras, arreglo); nombre de un carácter, repetido, solo marcas, invisibles (U+3164, U+115F, U+200B), bidi, HTML; `line1` de espacios.
- Reintento de un pago viejo sin datos (token propio y ajeno); pagar el `clientSecret` viejo (no debe duplicar pedido).
- Carreras: dos `session` con datos distintos y el mismo token; reintento contra webhook. Un solo pedido vivo, datos del que se cobra.
- Forzar guía o seguro sobre un pickup con rol operador.
- PII: `/pedido` y el seguimiento público no dan celular, calle ni nombre completo (solo `recipientNameMasked`); errores y logs sin valores.

## 7. Preguntas al dueño (no frenan; se construye el valor por defecto)
1. **P1** A quien recoge, ¿además de nombre y WhatsApp le pedimos dirección? Por defecto **sí** (la nombraste). Si no: §3.6.
2. **P2** En Card Show y «Avísame cuando vuelva» (no hay dinero), ¿celular obligatorio? Por defecto **no** (menos gente se apuntaría).
3. **P3** A quienes ya compraron para recoger sin datos, ¿se les manda un correo aparte pidiéndolos? Por defecto **no** (su confirmación trae el botón de cita; la tarjeta te deja escribirles).
