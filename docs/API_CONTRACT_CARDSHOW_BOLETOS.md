# §CARDSHOW-BOLETOS — boleto de visitante en línea, por día, con QR (HECHOS 2026-12-27)

Manda sobre §CARDSHOW-EVENTOS (`…_EVENTOS.md` y `…_CRITERIOS.md`, aquí «EV») en lo que toque; lo no dicho aquí sigue igual en EV.
Dinero en centavos enteros MXN, calculado solo en servidor. Cada entrega pasa `qa` y `seguridad-lead`.

## 1. Precio y venta
- **Reloj y zona:** hora del servidor, fecha local en `event.timezone`. El reloj del comprador o del mostrador no cuenta.
- **Precio vigente** (por boleto de un día): `early` si hay precio Early Bird **y** hoy < primer día del evento **y** (`earlyLastDay` vacío o hoy ≤ `earlyLastDay`); si no, `day`. Desde las 00:00 del primer día todo se cobra a precio del día, también el boleto del otro día. En línea y en puerta, la misma función.
- **Monto:** `early` = `día.earlyPriceCents ?? event.earlyPriceCents`; `day` = `día.entryPriceCents ?? event.entryPriceCents`. Las columnas por día nacen vacías y sin control en el panel (mismo precio sábado y domingo).
- **Panel:** «Early Bird», «Precio del día», «Early Bird hasta (opcional)», «Venta en línea» (interruptor, nace apagado). Con los precios vacíos propone 6000 y 10000; no guarda nada hasta que el dueño guarde. Ambos `1000..100000000`; Early Bird mayor que el del día ⇒ `400 CS_EARLY_ABOVE_DAY`. Early Bird vacío = no hay Early Bird.
- **Se vende** si: «Venta en línea» y evento anunciado, no cancelado, y `salesOpenAt ≤ ahora < salesCloseAt`. Prender sin evento completo ⇒ `409 CS_EVENT_INCOMPLETE`. Apagar detiene compras nuevas; las ya creadas pueden pagarse; consultar, reenviar y escanear siguen. El panel dice «Vendiendo ahora» o «No se está vendiendo: <motivo>»; si no se vende, la página dice «La venta abre pronto».
- **Sin llaves en el servidor:** `CS_SALES_ENABLED` deja de leerse (B1) y sale de `.env.example` (`devops`). El dueño no pone ninguna variable nueva. El interruptor no se muestra ni el `PATCH` lo acepta hasta B3.
- **La venta sigue durante el evento** (cambia EV): `salesCloseAt ≤ fin` (no `≤ inicio`); el editor propone `fin`. Un día se vende solo mientras `ahora <` su `closesAt`. La página en `live` puede tener `onSale=true`.
- **Congelado al crear la compra:** `totalCents`, y por boleto `entryPriceCents`, `priceTier`, `dayId`. Un cambio de precio, etapa o interruptor no toca compras creadas ni boletos vendidos.
- **Si cambia mientras compra:** el cuerpo trae `expectedTotalCents`; si no coincide ⇒ `409 CS_TOTAL_CHANGED {totalCents, tier}`, sin compra ni cobro; la pantalla muestra el precio nuevo y pide confirmar otra vez.
- La compra vive 15 min con cupo y 60 sin cupo; en ese plazo se paga a su precio congelado. Vencida ⇒ EV §5 «pago tardío» (se honra a su precio si cabe, el evento no está cancelado y el día no ha cerrado; si no, reembolso automático).

## 2. Boleto por día, menores y datos
- **Un boleto = una persona, un día.** Ir los dos días = 2 boletos, 2 QR, 2 cobros al precio vigente. Sin combo.
- `maxPerOrder` cuenta boletos **pagados** (persona × día). `entryCapacity` pasa a ser cupo **por día** y cuenta a todos, pases de menor incluidos (candado por día, EV §4).
- **Cupo ya capturado:** se conserva y se lee por día (mismo máximo de personas por día). Desde B1 el panel dice «Cupo por día (vacío = sin cupo)» y «Se aplica a cada día por separado; cuenta a los menores». `left` y `CS_CAPACITY_BELOW_SOLD` comparan por día (el día más vendido).
- **Menores de 12** (11 años o menos; con 12 ya paga): pase sin costo (`priceTier=child`, `entryPriceCents=0`), con QR propio. Solo se pide **cuántos** por día (hasta 10 por compra, tope técnico). Exige ≥ 1 boleto pagado de adulto en la misma compra y día, y marcar «Van con un adulto con boleto y tengo autorización de su madre, padre o tutor». La edad es de palabra. Nunca hay compra de total 0.
- **Menor que se suma después** (no es compra nueva ni cobro: se agrega a una compra `paid` que tenga boleto pagado de adulto ese día, con el día sin cerrar, evento no cancelado, cupo y tope de 10 acumulado por compra; misma autorización). En línea (B2): «Llevo un menor de 12» en la página de mis boletos, aun con la venta apagada; llega por correo con todos los QR. En la puerta (B4): el personal busca al adulto y toca «Agregar menor de 12»; el pase nace con la entrada registrada. Adulto sin boleto: compra con sus menores (en línea o B5).
- **12 a 17 años:** pagan; siguen con «Es menor de edad» y autorización de quien paga (EV §0).
- **Se pide:** de quien paga, nombre, apellido, celular, correo y aceptar el aviso y «Sin devoluciones, salvo que el evento se cancele»; de cada asistente que paga, nombre, apellido y si es menor.
- **No se pide ni se guarda:** nombre, edad o nacimiento del menor de 12 (`firstName`, `lastName`, `nameNorm` = `''`; la pantalla lo rotula «Menor de 12 · con <comprador>»); correo o celular de asistentes; estado, dirección ni identificación.
- **Texto al cliente:** «A los niños menores de 12 años no se les cobra» y «Pase de menor de 12 · sin costo». Nunca «gratis».
- **Torneos:** fuera de este trabajo; `tournaments` en el cuerpo ⇒ `400`. La página no ofrece inscribirse en línea.

## 3. QR, boleto y puerta
- **Código** = HMAC-SHA256(K, `ticketId`) recortado a 128 bits, base64url; en BD solo `codeHash`; se recalcula para reenviar. K se deriva (HKDF, `cs-ticket`) de `CARD_SHOW_LINK_SECRET`; sin él el servidor no arranca (`card-show-tokens.service.ts:66`): no hay «venta prendida sin secreto». Token de compra = igual con `orderId` y etiqueta `cs-order`. Si ese secreto se cambiara, los QR entregados siguen valiendo; al reenviar se reescribe `codeHash` y vale el nuevo.
- **El QR contiene** `https://tcghunt.mx/card-show/boleto#<código>` (en el fragmento: no llega a logs). Sin datos personales.
- **Cualquiera que lo abra ve:** «Pagado» / «Pase de menor · sin costo» / «Pago pendiente» / «No válido» (cancelado, reembolsado o en disputa), evento, sede, **día**, nombre abreviado («Ana L.») y, si ya entró, a qué hora. Nunca correo, celular, monto ni apellido completo.
- **El personal** (enlace secreto del mostrador) escanea y ve nombre completo y un resultado grande, con texto y color: `ok` (registra la entrada en ese acto) · `already` («Ya entró a las 10:32. Pasa solo con sello o pulsera») · `wrong_day` («Es del domingo») · `not_paid` · `void` · `other_event` · `unknown`. Solo `ok` escribe.
- **Una entrada por boleto y día:** `ticket.dayId` = día que corre; `INSERT` en `CardShowArrival` contra su único `(ticketId, dayId)`; el que pierde la carrera recibe `already`. Reingreso: con sello o pulsera; queda registrada la primera.
- **Respaldo sin lector:** búsqueda por nombre o número (EV §3.5, solo boletos del día); o la cámara del teléfono abre el QR y, si ese navegador tiene el enlace del mostrador, la página ofrece «Registrar entrada».
- **Respaldo sin internet:** 2 h antes de abrir cada día, un correo interno con la lista del día (nombre abreviado, número de compra, tipo; menores solo como cuenta). Va a `internalTo()` (`CARD_SHOW_INTERNAL_RECIPIENTS`; vacío ⇒ `DEFAULT_INTERNAL_TO`), sin CC y con el filtro de `sendSignupInternal`. Reintenta hasta el cierre del día; `backupListSentAt` impide repetirlo.
  **Conservación:** el sistema no guarda copia; la del buzón queda hasta que alguien la borre (excepción a AUTO; la revisa `seguridad-lead`).

## 4. Endpoints
- GET `/card-show/offer` (sin caché) → `{selling, reason?, tier, earlyLastDay|null, maxPerOrder, maxChildren, days:[{dayId, date, unitCents, buyable, left|null}]}`. GET `/card-show/page` añade `entry.{tier, dayPriceCents, earlyLastDay}`; `entry.priceCents` = vigente.
- POST `/card-show/orders` · cuerpo estricto `{eventId, clientKey, attendees:[{firstName, lastName, isMinor, guardianConsent?, dayIds[]}], children:[{dayId, count}], childConsent?, payer:{attendeeIndex}|{firstName, lastName}, phone, email, expectedTotalCents, consent:true, formToken, website?}` → `201 {orderId, number, accessToken, totalCents, reservedUntil|null, clientSecret}`.
  Errores: `409 CS_NOT_ON_SALE`, `CS_DAY_CLOSED {dayId}`, `CS_SOLD_OUT {dayId, left}`, `CS_TOTAL_CHANGED`, `CONFLICT`; `400 VALIDATION` (incluye día repetido o ajeno), `GUARDIAN_CONSENT_REQUIRED`, `CS_PAYER_MINOR`, `CS_CHILD_NEEDS_ADULT`, `PHONE_INVALID`; `429`.
- **Idempotencia:** mismo `clientKey` y mismo cuerpo (`requestHash`) ⇒ `200` la misma compra, token y precio, aunque el precio o la venta ya hayan cambiado; otro cuerpo ⇒ `409 CONFLICT`. PaymentIntent con `pi-cs-<orderId>`.
- GET `/card-show/orders/:id` (`X-CS-Order-Token`) → `{number, status, totalCents, buyerEmailMasked, tickets:[{label, date, tier, code, status}]}`; códigos solo con compra pagada; token malo ⇒ `404`.
- PUT `/card-show/orders/:id/children` (`X-CS-Order-Token`) `{children:[{dayId, count}], childConsent}` y POST `/card-show/mostrador/tickets/:id/children` `{count, childConsent}` (el día que corre). `count` = **total** de pases de ese día en la compra: repetir no duplica; bajar o pasar de 10 ⇒ `400`. Candado de la compra y del día. Errores: `409 CS_ORDER_NOT_PAID`, `CS_DAY_CLOSED`, `CS_SOLD_OUT`, `CS_EVENT_CANCELLED`; `400 CS_CHILD_NEEDS_ADULT`, `GUARDIAN_CONSENT_REQUIRED`; `429` (10 cada 10 min por compra).
- POST `/card-show/tickets/check` `{code}` → vista pública de §3 (sustituye el `GET …/:code` de EV); desconocido ⇒ `404`.
- POST `/card-show/tickets/resend` `{email, formToken}` → siempre `202`; solo al mismo correo, compras pagadas del evento vigente.
- POST `/card-show/mostrador/scan` `{code}` (`X-Mostrador-Token`) → `{result, attendee?, tier?, date?, arrivedAt?}`.
- **Límites:** compras 30 cada 10 min por IP (Wi-Fi de la sede) y 5 pendientes por buzón; `check` 60/min por IP; reenvío 3/h por buzón y 10/h por IP; escaneo 240/min por enlace. Tras 5 pagos rechazados la compra vence. Honeypot y `formToken`.

## 5. Cobro, correo y lo automático
- PaymentIntent **solo tarjeta** (`payment_method_types:['card']`: nada de vales que se paguen días después), MXN, `metadata {kind:'card_show', orderId}`. No cambia cómo cobra la tienda ni su verificación bancaria.
- **Webhook** (EV §5): `succeeded` verifica monto y moneda ⇒ `paid`, boletos `valid`, `ivaCents` congelado. Reembolso total ⇒ `refunded` (boletos sin validez); parcial ⇒ siguen válidos y alerta interna; disputa ⇒ `disputed`; disputa ganada ⇒ vuelven a valer.
- **Trabajos:** cada minuto, compras vencidas (antes de vencer consulta el PaymentIntent) y cola de correos; cada 5 min, conciliación de `pending` con PaymentIntent contra Stripe (webhook perdido), con la misma transición idempotente.
- **Correo:** uno, a quien paga, con el total y un QR por boleto rotulado (día, persona), más la liga `/card-show/boletos?o=<orderId>#t=<token>` que los pinta siempre. Reintento exponencial hasta el fin del evento.
- **Si no llega:** los QR ya salen en pantalla al pagar (descargables); «Reenviar mis boletos»; en la puerta, por nombre. Un correo mal escrito se resuelve con la pantalla o la puerta; no hay paso manual del dueño.
- **Cancelar evento:** EV §5 (reembolso total automático, solo antes de `inicio`), pases de menor incluidos.
- **Regla AUTO:** precio, apertura, cierre, vencimiento, reembolso y correos salen del reloj y de Stripe; más eventos o días = filas. Del dueño: capturar evento y precios y prender la venta (una vez por evento; lo pidió así).

## 6. Migración (una, solo aditiva, en B1)
- Enum `CardShowPriceTier = early | day | child`.
- `CardShowEvent`: `earlyPriceCents Int?`, `earlyLastDay Date?`, `onlineSalesEnabled Boolean @default(false)`. `CardShowEventDay`: `earlyPriceCents Int?`, `entryPriceCents Int?`, `backupListSentAt?`.
- `CardShowTicket`: `dayId?` (FK al día; índice `(dayId,status)`; el servicio lo exige), `priceTier?`; CHECK `child ⇔ entryPriceCents=0` y `child ⇒ isMinor` cuando `priceTier` no es nulo.
- `CardShowTicketOrder`: `requestHash?`, `mailAttempts Int @default(0)`, `mailNextAttemptAt?`. Secuencia para `number`.
- **Por qué no toca nada:** solo columnas nulas o con default, un enum, una secuencia y CHECK sobre columnas nuevas; no reescribe ni borra filas y el código publicado las ignora. Los CHECK previos ya admiten precio 0 en boleto y total ≥ 0. Reversa: quitar lo añadido.
- **Si hubiera filas en compras o boletos** (no se espera: el código publicado no las escribe; producción NO MEDIBLE desde aquí): la migración se aplica igual (columnas nulas o con default, CHECK que un `priceTier` nulo cumple) y la secuencia arranca después del mayor `number` existente. Un boleto sin `dayId` no se toca, ocupa cupo en todos los días, el escaneo responde `unknown` y se manda alerta interna.
- Días con boletos `reserved|valid` no se borran ni cambian de fecha, ni se cambia la zona (`409 CS_DAY_IN_USE`); `PUT …/days` conserva los `id`. «Duplicar» copia precios, no `earlyLastDay` ni el interruptor.

## 7. Entregas (una por publicación) y reparto
| # | Qué habilita | `backend` | `frontend` |
|---|---|---|---|
| B1 | El dueño fija ambos precios; la página dice cuál rige y lo de menores. Venta apagada | migración, precio, `offer`, `page`, ventana hasta `fin` | campos del panel, página |
| B2 | Comprar, pagar, QR, correo y consultar el boleto | compras, webhook, trabajos, `check`, `resend` | comprar, boletos, boleto |
| B3 | Ver ventas y asistentes; cancelar con reembolso. **Aparece «Venta en línea»** | EV §3.3 `sales`, `attendees`, `cancel`; el interruptor | esas pantallas e interruptor |
| B4 | Escanear y buscar en la puerta; lista de respaldo | `scan`, búsqueda, llegada, correo interno | mostrador y lector |
| B5 | Alta en la puerta con tarjeta (EV entrega 4, con §1 y §2) | EV §3.5 | EV §B |
| B6 | Efectivo y corte (EV entrega 5) | EV §G | EV §B |
| B7 | Finanzas, P&L, Ventas e IVA; «Mis boletos»; «Así fue» (EV entrega 6) | EV §F | EV §B |

- **Publicar** cada entrega lo condiciona solo lo que mide el equipo (§8, `qa` y `seguridad-lead`); B3 además exige el veredicto de que el aviso de privacidad cubre la compra. **Prender la venta** (B1–B3 publicadas) y **abrir puertas** (además B4–B6) los condiciona lo que revisa el dueño; va en la PR como «qué revisas tú»:
  - Al prender: compra 1 boleto con su tarjeta (cobro real; si lo quiere de vuelta lo reembolsa en Stripe y el boleto se anula solo); ve que llega el correo y se ven los QR; con otro teléfono lee el QR y dice «Pagado». Si falla, apaga el interruptor.
  - Antes de puertas (B4–B6): en cada teléfono del personal (iPhone, Android) el lector lee un QR y la segunda lectura dice «Ya entró»; hay internet en la puerta; llegó la lista de respaldo.
- Hasta B7 los boletos no aparecen en Ventas, IVA ni P&L; B7 va antes del primer cierre de mes con ventas. Torneos: después, en entrega propia.
- **Paso 0:** (a) si el envío actual admite QR incrustado o adjunto; (b) librerías de QR y de lectura en JavaScript (sin depender del lector nativo); (c) `grep`: nada escribe compras ni boletos. El equipo no puede medir clientes de correo, cámaras ni internet de la sede: los cubre el dueño.

## 8. Criterios (cada uno: verde esperado · **rojo** = lo que debe hacer fallar la prueba)
De EV siguen CSE-3.x (salvo torneos y boleto sin día) para B2–B3, CSE-4.x para B4–B5, 5.x para B6 y 6.x para B7.
- CSB-1 (B1) Reloj inyectado a las 23:59:59 de la víspera ⇒ 6000 `early`; a las 00:00:00 del primer día ⇒ 10000 `day`, ambos días. Con `earlyLastDay`, ese día entero es `early`. **Rojo:** calcular en UTC o por la fecha del boleto.
- CSB-2 (B1) Sin Early Bird ⇒ `day`; Early > día, decimal o < 1000 ⇒ `400`. **Rojo:** quitar la validación.
- CSB-3 (B1) Vende solo con interruptor, anuncio y ventana, con o sin `CS_SALES_ENABLED` puesta; en `live` vende el día abierto, no el cerrado. **Rojo:** leer la variable o conservar `now < inicio`.
- CSB-4 (B1) En Postgres local: migraciones hasta la publicada, sembrar filas en las tablas `CardShow*` (incluidas 2 compras y 3 boletos), aplicar la nueva: conteos y sumas de control de las columnas previas idénticos, y el siguiente `number` no choca. **Rojo:** alterar una columna, exigir `dayId` `NOT NULL` o arrancar la secuencia en 1. Con cupo 500 ya sembrado, `left` es 500 por día.
- CSB-5 (B2) Total = Σ precio vigente por boleto pagado; menor 0. Precio cambiado entre pantalla y envío ⇒ `CS_TOTAL_CHANGED`, 0 compras, 0 PaymentIntent. **Rojo:** usar un precio del cuerpo.
- CSB-6 (B2) Compra creada a 6000 y pagada tras subir el precio o pasar a `day` ⇒ cobra y guarda 6000 `early`. **Rojo:** recalcular en el webhook.
- CSB-7 (B2) Mismo `clientKey` 2 veces en paralelo ⇒ 1 compra, 1 PaymentIntent, mismo token; otro cuerpo ⇒ `409`. **Rojo:** quitar `requestHash`.
- CSB-8 (B2) Cupo 1 del sábado y 20 compras ⇒ 1 `201` y 19 `CS_SOLD_OUT`; el domingo intacto. **Rojo:** sin candado o cupo global.
- CSB-9 (B2) 2 adultos × 2 días + 1 menor el sábado ⇒ 5 boletos, 5 códigos, 4 cobrados. Menor sin adulto ese día, sin autorización u 11 menores ⇒ `400`. **Rojo:** contar al menor en el total o guardar su nombre.
- CSB-10 (B2) Webhook 3 veces ⇒ 1 cambio y 1 correo; webhook nunca entregado ⇒ la conciliación la marca pagada; monto o moneda distintos ⇒ reembolso sin boletos. **Rojo:** apagar la conciliación o la verificación.
- CSB-11 (B2) El proveedor de correo falla 3 veces ⇒ sale en el 4.º intento, una vez; el código reenviado es el mismo. **Rojo:** código aleatorio.
- CSB-12 (B2) [SEG] `check` no devuelve correo, celular, monto ni apellido completo; código alterado ⇒ `404`; código y token ausentes de logs, BD (salvo hash) y Stripe; `kind=card_show` nunca toca pedidos de la tienda. **Rojo:** código en la ruta.
- CSB-13 (B2) [F] 2 personas, 1 o 2 días y menores, en celular a 400 px; total antes de pagar; tras pagar, un QR por boleto; sin «gratis», «IVA», «confirma tu correo» ni casilla de avisos. **Rojo:** cualquiera de esos textos.
- CSB-14 (B2) [QA] Con el doble local de Stripe y navegador de escritorio: doble clic y recarga ⇒ 1 PaymentIntent y 1 cargo; el QR del mensaje capturado por el doble de correo se decodifica por programa y abre «Pagado». **Rojo:** 2 cargos o QR que no decodifica a la URL del boleto.
- CSB-20 (B2) Compra pagada de 1 adulto: `PUT …/children` count 2, dos veces en paralelo ⇒ 2 pases, `totalCents` igual, 0 PaymentIntent nuevos, sin nombre; día sin adulto, compra sin pagar, 11 o cupo lleno ⇒ error. **Rojo:** semántica de «sumar», o sin candado.
- CSB-15 (B3) Cancelar con N compras ⇒ N reembolsos, 0 duplicados al reiniciar; desde `inicio` ⇒ `409`. «Ventas» cuenta por día y por `early|day|child`; Σ = Σ `totalCents` pagados. **Rojo:** sin idempotencia `re-cs-<orderId>`.
- CSB-16 (B4) 2 escaneos simultáneos ⇒ 1 `ok`, 1 `already`, 1 llegada. **Rojo:** leer y luego escribir sin el único.
- CSB-17 (B4) Boleto del domingo escaneado el sábado ⇒ `wrong_day` sin escribir; reembolsado ⇒ `void`; pendiente ⇒ `not_paid`. **Rojo:** no comparar `dayId`.
- CSB-18 (B4) [SEG] Sin enlace vigente ⇒ `401`, sin llegada; `check` público nunca escribe. **Rojo:** registrar desde `check`.
- CSB-19 (B4) [QA] En navegador de escritorio, con cámara simulada o imagen de QR entregada al lector: lector, «Registrar entrada» desde la URL y búsqueda; `already` se distingue por texto, no solo color. **Rojo:** un segundo ingreso que se vea igual que el primero.
- CSB-21 (B4) «Agregar menor» con adulto pagado hoy ⇒ pase con llegada; sin boleto de hoy o sin autorización ⇒ error; repetir no duplica. **Rojo:** crear el pase sin adulto pagado.
- CSB-22 (B4) [SEG] La lista de respaldo sale 1 vez por día a `internalTo()`, sin CC, sin apellido completo, correo, celular ni nombres de menores. **Rojo:** correr el trabajo 2 veces y que salgan 2 correos.

## 9. Preguntas abiertas al dueño (rige el defecto)
1. ¿Hasta cuándo Early Bird? La víspera (o antes). 2. ¿Menores de 12? Con adulto con boleto, pase con QR, sin tope por adulto (solo el técnico de 10 por compra).
3. ¿Mismo precio ambos días? Sí. 4. ¿Reingreso el mismo día? Sí, con sello o pulsera. 5. ¿Torneos? Después. 6. ¿Fecha para abrir la venta de abril? Sin respuesta.
7. Si pones cupo, ¿los menores ocupan lugar? Sí. 8. ¿Puerta con tarjeta y efectivo (B5, B6) antes de abril? Sí.
9. ¿La lista de respaldo puede quedarse en el buzón interno? Sí.
