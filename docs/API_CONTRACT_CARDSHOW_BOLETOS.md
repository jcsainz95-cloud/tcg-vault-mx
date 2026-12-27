# §CARDSHOW-BOLETOS — boleto del día y Pase anual, en línea, con QR (HECHOS 2026-12-27)

Manda sobre §CARDSHOW-EVENTOS (`…_EVENTOS.md` y `…_CRITERIOS.md`, aquí «EV»); lo no dicho sigue en EV.
Dinero en centavos enteros MXN, solo en servidor. Cada publicación pasa `qa` y `seguridad-lead`.
**Dos productos y nada más:** boleto del día y «Pase anual» (sin VIP). **La venta de ambos abre el 15-ene-2027**; el lector se necesita el 17-abr.

## 1. Precio y venta del boleto del día
- **Reloj y zona:** hora del servidor, fecha local en `event.timezone`. El reloj del comprador o del mostrador no cuenta.
- **Precio vigente:** `early` si hay precio Early Bird **y** hoy < primer día del evento **y** (`earlyLastDay` vacío o hoy ≤ `earlyLastDay`); si no, `day`. Desde las 00:00 del primer día todo se cobra a precio del día, también el boleto del otro día. En línea y en puerta, la misma función.
- **Monto:** `early` = `día.earlyPriceCents ?? event.earlyPriceCents`; `day` = `día.entryPriceCents ?? event.entryPriceCents`. Las columnas por día nacen vacías y sin control en el panel (mismo precio ambos días).
- **Panel:** «Early Bird», «Precio del día», «Early Bird hasta (opcional)», «Venta en línea» (interruptor, nace apagado). Con los precios vacíos propone 6000 y 10000; no guarda nada hasta que el dueño guarde. Ambos `1000..100000000`; Early Bird > precio del día ⇒ `400 CS_EARLY_ABOVE_DAY`; vacío = no hay Early Bird.
- **Se vende** si: «Venta en línea», evento anunciado y no cancelado, y `salesOpenAt ≤ ahora < salesCloseAt` (el panel propone `salesOpenAt` = 15-ene-2027 00:00; la venta abre sola ese día). Prender sin evento completo ⇒ `409 CS_EVENT_INCOMPLETE`. Apagar solo detiene compras nuevas. El panel dice «Vendiendo ahora» o «No se está vendiendo: <motivo>»; la página, «La venta abre pronto».
- **Sin llaves en el servidor:** `CS_SALES_ENABLED` deja de leerse y sale de `.env.example` (`devops`). El interruptor no se muestra ni el `PATCH` lo acepta hasta la etapa E3.
- **Compra de prueba:** «Comprar antes de abrir» en el panel da una liga firmada (`cs-preview`, 24 h, solo `super_admin`, en el fragmento) que ignora **solo** interruptores y `salesOpenAt` (boleto y pase). Exige evento anunciado; cobro, cupo, correo y finanzas son reales.
- **La venta sigue durante el evento** (cambia EV): `salesCloseAt ≤ fin`; el editor propone `fin`. Un día se vende solo mientras `ahora <` su `closesAt`. La página en `live` puede tener `onSale=true`.
- **Congelado al crear la compra:** `totalCents` y el precio de cada boleto o pase (`priceTier`, `dayId`); ningún cambio posterior la toca.
- **Si cambia mientras compra:** `expectedTotalCents` distinto ⇒ `409 CS_TOTAL_CHANGED {totalCents, tier?}`, sin compra ni cobro; la pantalla muestra el precio nuevo y pide confirmar.
- La compra vive 15 min con cupo y 60 sin cupo, a su precio congelado. Vencida ⇒ EV §5 «pago tardío»: se honra si cabe, sigue anunciado y sin cancelar, el boleto conserva `dayId` y no cerró su día (pase: la venta); si no, reembolso `auto`, sin `paidAt`.

## 2. Boleto por día, menores y datos
- **Un boleto = una persona, un día.** Ir los dos días = 2 boletos, 2 QR, al precio vigente. Sin combo.
- `maxPerOrder` cuenta boletos (persona × día). `entryCapacity` pasa a ser cupo **por día**; el panel dice «Cupo por día (vacío = sin cupo)» y «Se aplica a cada día por separado; no cuenta a los menores de 12». `left` y `CS_CAPACITY_BELOW_SOLD` comparan por día.
- **Menores de 12: sin boleto, sin QR, sin pase y sin registro;** no ocupan cupo. El cliente lee «A los niños menores de 12 años no se les cobra» (nunca «gratis»). En la puerta el personal los ve y pasan.
- **12 a 17 años:** pagan; «Es menor de edad» y autorización de quien paga (EV §0).
- **Se pide:** de quien paga, nombre, apellido, celular, correo y aceptar el aviso y «Sin devoluciones, salvo que el evento se cancele» (pase: su texto, §3); de cada persona con boleto o pase, nombre, apellido y si es menor. **No se pide** nacimiento, estado, dirección, identificación, ni correo o celular de asistentes.
- **Torneos:** fuera; `tournaments` en el cuerpo ⇒ `400`. La página no ofrece inscribirse.

## 3. Pase anual
- **Qué es:** $150 (`1000..100000000`, el dueño lo mueve), 3 entradas, una por edición de 2027 (sábado o domingo, al llegar), **200 pases**, entra 30 min antes, **un QR**.
- **Ediciones:** todo evento no legado con primer día en el año del pase cuenta solo (`passEligible`, nace encendido: «Cuenta para el Pase anual»), aunque se dé de alta después de vender. La casilla solo cambia antes de anunciar (`409 CS_EVENT_HAS_PASSES`).
- **Con ventas vivas** (`valid`, o `reserved` vigente), un evento anunciado con boletos, o edición de un año con pases, no admite `announceAt` nulo o futuro ni cambiar de año: `409 CS_EVENT_HAS_SALES`. Reembolsar lo libera solo. La compra revisa el anuncio en su transacción serializable. E2: `backend`; aviso, `frontend`.
- **Temporada** (`CardShowPassSeason`, una por año), con interruptor propio «Venta del Pase anual» (nace apagado; propone 15000, 200, 15-ene-2027).
- **Se vende** si: interruptor, `ahora ≥ salesOpenAt`, dentro del último día, quedan lugares y la primera edición del año está anunciada y no cancelada (cancelada ⇒ `closed`). **Último día** = `salesLastDay`, entero en `season.timezone` (la misma zona en que el panel lee `salesOpenAt` y la del «hoy» del pase); vacío = último día de la primera edición, hasta su `closesAt` en la zona del evento. Se deriva aunque se cancele: no se alarga.
- **Página y correo del pase:** año, entradas, precio y minutos salen de la temporada; fecha y sede, **solo** de ediciones anunciadas (CSE-2.14; la cancelada se rotula). «N ediciones más en 2027: fecha y sede por confirmar», N = `moreEditions` = max(0, `entries` − ediciones anunciadas o canceladas); 0 ⇒ sin renglón. Nada a mano. `pass` es `null` salvo temporada guardada con alguna edición de su año anunciada; si no, el panel dice «Aún no se ve en la página» (`public:false`). `lastSaleDay` público = `salesLastDay`; vacío, el de la primera edición solo si está anunciada, si no `null`.
- **Compra:** a nombre de la persona que entra (datos y menores de §2: 12 a 17 con autorización; menor de 12, sin pase). Una compra es de boletos **o** de pases (`kind`); varios pases, hasta `maxPerOrder`. Mismo cobro, correo y consulta que el boleto. El pase no ocupa cupo por día.
- **Los 200:** candado sobre la temporada; cuentan `reserved|valid` (vencido o reembolsado libera). Sin lugar ⇒ `409 CS_SOLD_OUT {left}` sin cobro; pago tardío sin lugar ⇒ reembolso automático.
- **Orden y evento:** la compra de pases cuelga de la primera edición (`eventId` obligatorio) pero **no es de ese evento**: ventas, asistentes, resultado y cancelación por evento filtran `kind=day`, incluido el cálculo ya publicado.
- **Se cancela una edición:** regla `onCancel = share | all | none` (defecto `share`, pregunta 5), **congelada en cada pase** al comprar. Al pase le toca **solo si la cancelación lo deja corto:** `le quedan > fechas por venir`, con `le quedan` = `entries` − usadas − devueltas y `fechas por venir` = max(`entries`, eventos elegibles del año) − los ya terminados o cancelados (contando este). Con 4 ediciones o entradas gastadas, nada. `share`: ⌊precio / entradas⌋ y una entrada menos; `all`: lo pagado no devuelto y el pase se anula; `none`: nada.
- **Un reembolso de Stripe y una fila por pase y edición** (3 pases en una compra = 3 y 3), llave `re-cs-<passId>-<eventId>`, con ambos en `metadata`; antes de crear se listan los del PaymentIntent (la llave de Stripe caduca) y nunca excede el saldo de la compra. «Devueltas» = filas del pase con `source` `cancel|yearend`. **A mano en Stripe:** `manual` (`passId` solo si la compra tiene un pase); parcial no quita entradas y avisa por correo interno; total anula todos.
- **Texto que acepta quien compra** (con el monto calculado): `share` «Sin devoluciones. Si una edición se cancela o no se realiza y te deja sin fecha para una de tus entradas, te devolvemos $50 por esa entrada.»; `all` «…te devolvemos lo que no se te haya devuelto del pase y deja de valer.»; `none` «Sin devoluciones, aunque una edición se cancele o no se realice.»

## 4. QR, boleto y puerta
- **Código** = HMAC-SHA256(K, id del boleto o pase) recortado a 128 bits, base64url; en BD solo `codeHash`; se recalcula al reenviar. K por HKDF (`cs-ticket`, `cs-pass`) de `CARD_SHOW_LINK_SECRET`; sin él el servidor no arranca (`card-show-tokens.service.ts:66`). Token de compra = igual con etiqueta `cs-order`. Si el secreto cambiara, los QR entregados siguen valiendo y el reenvío reescribe `codeHash`.
- **El QR contiene** `https://tcghunt.mx/card-show/boleto#<código>` (en el fragmento: no llega a logs). Sin datos personales.
- **Cualquiera que lo abra ve:** «Pagado» / «Pago pendiente» / «No válido» (cancelado, reembolsado, en disputa o de un año pasado), nombre abreviado («Ana L.»); boleto: evento, sede, día y hora de entrada si ya entró; pase: «Pase anual · entrada prioritaria» y «Usadas N de 3». Nunca correo, celular, monto ni apellido completo.
- **El personal** (enlace secreto) escanea y ve nombre completo y un resultado grande, con texto y color: `ok` (registra en ese acto; el pase dice **«PASE ANUAL · Entrada prioritaria»**) · `already` («Ya entró a las 10:32»; en pase, «Ya usó esta edición») · `too_early` («Entra desde las 9:30») · `used_up` · `wrong_day` · `not_paid` · `void` · `other_event` · `unknown`. Solo `ok` escribe.
- **Desde qué hora** (día que corre, hora local): boleto desde `opensAt`; pase desde `opensAt` − 30 min.
- **Una vez:** boleto, único `(ticketId, dayId)` en `CardShowArrival`; pase, único `(passId, eventId)` en `CardShowPassEntry` bajo candado del pase (sábado gasta la edición: domingo da `already`). El que pierde la carrera recibe `already`. Reingreso con sello o pulsera.
- **Sin lector:** búsqueda por nombre o número (EV §3.5, pases incluidos); o la cámara abre el QR y, con el enlace del mostrador, ofrece «Registrar entrada».
- **Sin internet:** 2 h antes de abrir cada día, correo interno con la lista (boletos del día y pases sin usar: nombre abreviado, número, tipo) a `internalTo()`, sin CC, con el filtro de `sendSignupInternal`; reintenta hasta el cierre; `backupListSentAt` impide repetirlo. La copia del buzón queda (excepción a AUTO; la revisa `seguridad-lead`).

## 5. Endpoints
- GET `/card-show/offer` (sin caché) → `{selling, reason?, tier, earlyLastDay|null, maxPerOrder, days:[{dayId, date, unitCents, buyable, left|null}], pass:{year, selling, reason?, unitCents, left, entries, earlyMinutes, lastSaleDay, onCancel, moreEditions, editions:[{dates, venueName, cancelled}]}|null}`; sin evento vigente, `noEvent` y `tier:null`; `left` exacto solo ≤ 10 (si no, `'available'`). GET `/card-show/page` añade `entry.{tier, dayPriceCents, earlyLastDay}`, `entry.priceCents` (primer día abierto), `entry.left` (día con más lugares) y `pass` en la raíz. `page` atrasa ≤ 60 s: guardar evento, días o temporada limpia su caché y la web la pide `no-store` (E2).
- `reason`, por prioridad: evento `cancelled, ended, notAnnounced, noDates, noPrice, notOpenYet, closed, switchOff` (`noDates`: sin días o sin ventana); pase `noEdition, noDates, notOpenYet, closed, soldOut, switchOff`; `notSaved`, solo pantalla del panel.
- POST `/card-show/orders` · cuerpo estricto `{kind:'day'|'pass', eventId, clientKey, attendees:[{firstName, lastName, isMinor, guardianConsent?, dayIds?}], payer:{attendeeIndex}|{firstName, lastName}, phone, email, expectedTotalCents, expectedOnCancel?, consent:true, formToken, website?}` (`dayIds` obligatorio en `day`, prohibido en `pass`; `expectedOnCancel` obligatorio en `pass`, distinto ⇒ `409 CS_TERMS_CHANGED`) → `201 {orderId, number, accessToken, totalCents, reservedUntil|null, clientSecret}`. Errores: `409 CS_NOT_ON_SALE`, `CS_DAY_CLOSED {dayId}`, `CS_SOLD_OUT {dayId?, left}`, `CS_TOTAL_CHANGED`, `CONFLICT`; `400 VALIDATION`, `GUARDIAN_CONSENT_REQUIRED`, `CS_PAYER_MINOR`, `PHONE_INVALID`; `429`.
- **Idempotencia:** mismo `clientKey` y cuerpo (`requestHash`) ⇒ `200` la misma compra, token y precio, aunque precio o venta hayan cambiado; otro cuerpo ⇒ `409 CONFLICT`. PaymentIntent `pi-cs-<orderId>`.
- GET `/card-show/orders/:id` (`X-CS-Order-Token`) → `{number, status, kind, totalCents, buyerEmailMasked, tickets:[{label, date?, tier?, code, status, used?, entries?}]}`; códigos solo con compra pagada; token malo ⇒ `404`.
- POST `/card-show/tickets/check` `{code}` → vista pública de §4 (sustituye el `GET …/:code` de EV); desconocido ⇒ `404`.
- POST `/card-show/tickets/resend` `{email, formToken}` → siempre `202`; solo al mismo correo: boletos del evento vigente y pases del año.
- POST `/card-show/mostrador/scan` `{code}` (`X-Mostrador-Token`) → `{result, kind?, attendee?, tier?, date?, arrivedAt?, opensFor?, used?, entries?}`.
- GET|PUT `/admin/card-show/pass-seasons/:year` (`super_admin`) `{priceCents, capacity, salesOpenAt, salesLastDay|null, onlineSalesEnabled, onCancel}` + `{saved, entries, sold, reserved, lastSaleDay, shareCents, sale?, public, editions[] (con announced)}` (sin guardar: `200` con nulos, no crea nada; el evento del panel trae `sale`); `capacity` < vendidos ⇒ `409 CS_CAPACITY_BELOW_SOLD`. El `PATCH` de evento acepta `passEligible`. POST `/admin/card-show/preview-link` → `{url, expiresAt}` (§1; el token viaja como `X-CS-Preview`).
- **Límites:** compras 30/10 min por IP y 5 pendientes por buzón; `check` 60/min por IP; reenvío 3/h por buzón y 10/h por IP; escaneo 240/min por enlace; 5 pagos rechazados (contados en Stripe) vencen la compra. Honeypot y `formToken`.

## 6. Cobro, correo, automático y finanzas
- PaymentIntent **solo tarjeta** (`payment_method_types:['card']`), MXN, `metadata {kind:'card_show', orderId}`. No cambia cómo cobra la tienda.
- **Webhook** (EV §5): `succeeded` verifica monto y moneda ⇒ `paid`, boletos o pases `valid`, congela `ivaCents`; guarda `stripeFeeCents` real (con reintento).
- **Todo dinero devuelto es una fila** `CardShowRefund` (una por reembolso, única por id de Stripe), venga del sistema o del panel de Stripe: Σ = total ⇒ `refunded` (sin validez); parcial ⇒ siguen válidos y, si no lo pidió el sistema, alerta interna. Disputa ⇒ fila y `disputed`; ganada ⇒ `reversedAt` y vuelven a valer. El de una compra nunca honrada es `auto` y no entra en finanzas. Cada aviso (cliente o alerta) se marca en su fila y la cola de cada minuto lo reintenta.
- **Trabajos:** cada minuto, compras vencidas (consulta antes el PaymentIntent) y cola de correos; cada 5 min, conciliación de `pending` contra Stripe, con la misma transición idempotente; reembolsos por cancelación con reintento exponencial.
- **Correo:** uno, a quien paga, con total, un QR rotulado por boleto o pase y la liga `/card-show/boletos?o=<orderId>#t=<token>`. En cola mientras `mailNextAttemptAt` no sea nulo (se fija al pasar a `paid`); reintento hasta el fin del evento (pase: de la primera edición). Si no llega: pantalla al pagar, «Reenviar mis boletos» o nombre en la puerta.
- **Cancelar evento** (solo antes de `inicio`): boletos del día, reembolso total automático (EV §5); pases, §3.
- **Línea «Card Show» en el estado de resultados:** ingreso de boletos y pases completo **en el mes de `paidAt`** (el pase no se reparte por edición); reembolso y disputa restan en el mes de su fecha; comisión, en el de la venta. `pnl` gana `cardShow` (con `passCents` aparte) y `withCardShow`; `own` y `total` no cambian (EV §F). `/admin/finance/iva` desglosa `cardShow`. El resultado por evento no incluye pases; el del periodo sí.
- La línea se calcula al leer (retroactiva). **Publicada antes del cierre del 31-ene.**
- **Regla AUTO:** todo sale del reloj y de Stripe; más ediciones = filas. Del dueño: dar de alta cada evento y precios y prender la venta (lo pidió así).

## 7. Migración (una sola, solo aditiva, en E1; sirve a las dos publicaciones)
- La fuente es `20270118000000_card_show_boletos/migration.sql`, ratificada: sus `CHECK`, `stripeRefundId` obligatorio y único (en disputa, el id de la disputa), `dayId` con `ON DELETE SET NULL` y pase sin `emailSentAt`.
- **Se le añade antes de publicar P1** (`backend`, E2): `auto` en `CardShowRefundSource`; `noticeSentAt?`, `noticeAttempts @default(0)` y `noticeNextAttemptAt?` en `CardShowRefund`. Con eso a E2…E8 no les falta columna.
- No reescribe filas. Reversa: quitar lo añadido.
- **Si hubiera filas** previas (no se espera; producción NO MEDIBLE): la secuencia arranca tras el mayor `number`; un boleto sin `dayId` ocupa cupo en todos los días y al escanear da `unknown` con alerta interna.
- Días con boletos `reserved|valid` no se borran ni cambian de fecha o zona (`409 CS_DAY_IN_USE`); `PUT …/days` conserva los `id`. «Duplicar» copia precios, no `earlyLastDay` ni interruptores.

## 8. Dos publicaciones; etapas en orden (`backend` y `frontend` en paralelo, commit al cerrar cada etapa)
| Etapa | `backend` | `frontend` | Espera |
|---|---|---|---|
| **P1 «Vender»**, antes del 15-ene ||||
| E1 precios y pase | hecha | hecha | |
| E2 comprar | compras (ambos `kind`), cupos, webhook, filas de reembolso, trabajos, `check`, `resend` | comprar, boletos, boleto | E1 |
| E3 ver ventas | EV §3.3 `sales`, `attendees`, pases vendidos, interruptores | esas pantallas | E2 |
| E4 finanzas | línea `pnl`, desglose IVA | Finanzas | E2 |
| **P2 «Puerta»**, antes del 17-abr ||||
| E5 cancelar | reembolsos de §3 y EV §5 | botón y aviso | pregunta 5 |
| E6 escanear | `scan`, búsqueda, lista de respaldo | mostrador y lector | E2 |
| E7 cobrar en puerta | EV §3.5 y §G (tarjeta, efectivo, corte), solo boletos del día | EV §B | E6 |
| E8 resto de finanzas | EV §F restante (mesas, patrocinios, gastos, Ventas) | EV §B | E4 |

- **P1 es UNA publicación con E1 a E4.** Solo si E4 se atrasa sale E1–E3 y E4 aparte.
- **E2 además:** `backend`, lo nuevo de §3 y §5; `frontend`, «Último día de venta: {fecha}», sin «Hoy se vende»; apertura propuesta = la mayor entre 15-ene-2027 y hoy, 00:00; `card-show/layout.tsx` sin fechas de diciembre ni «Entrada libre». Ratificados `MX$50.00`, «[monto al guardar]» y `/card-show` solo en español.
- Sale con la venta apagada. Condición de P1: veredicto de que el aviso de privacidad cubre la compra. Fuera de ambas: torneos, «Mis boletos», «Así fue».
- **Hasta P2** no hay botón de cancelar: si hiciera falta, se apaga la venta y se reembolsa en Stripe (el sistema lo registra solo; excepción temporal a AUTO).
- QR incrustado o adjunto; librerías de QR y de lectura (no el lector nativo).
- **Qué revisa el dueño** (en la PR). Antes del 15-ene: anunciar abril con sede, precios y pase; con «Comprar antes de abrir» pagar 1 boleto, leer su QR con otro teléfono; prender ambos interruptores. Antes del 17-abr: cada teléfono del personal lee un QR («Ya entró» la segunda vez), hay internet en la puerta y llegó la lista.
## 9. Criterios (verde esperado · **rojo** = lo que debe hacer fallar la prueba). Reloj y Stripe de prueba inyectados.
De EV siguen CSE-3.x (salvo torneos y boleto sin día), 4.x, 5.x y 6.x en la etapa que les toca.
- CSB-1 (E1) Víspera 23:59:59 ⇒ 6000 `early`; primer día 00:00 ⇒ 10000 `day`, ambos días; `earlyLastDay` entero es `early`. **Rojo:** UTC o fecha del boleto.
- CSB-2 (E1) Sin Early Bird ⇒ `day`; Early > día, decimal o < 1000 ⇒ `400`. **Rojo:** quitar la validación.
- CSB-3 (E1) Vende solo con interruptor, anuncio y ventana, sin mirar `CS_SALES_ENABLED`; en `live` vende el día abierto; 14-ene 23:59 no, 15-ene 00:00 sí (boleto y pase). **Rojo:** leer la variable o ignorar la apertura.
- CSB-4 (E1) Postgres local con 2 compras y 3 boletos previos: tras migrar, conteos y sumas idénticos y el siguiente `number` no choca. **Rojo:** alterar una columna o secuencia desde 1.
- CSB-5 (E2) Total = Σ precios del servidor; precio cambiado antes de enviar ⇒ `CS_TOTAL_CHANGED`, 0 compras y 0 PaymentIntent; `pass` con `dayIds` o `day` sin ellos ⇒ `400`. **Rojo:** usar un precio del cuerpo.
- CSB-6 (E2) Compra creada a 6000 (o pase a 15000) y pagada tras subir el precio ⇒ cobra y guarda lo congelado. **Rojo:** recalcular en el webhook.
- CSB-7 (E2) Mismo `clientKey` 2 veces en paralelo ⇒ 1 compra, 1 PaymentIntent, mismo token; otro cuerpo ⇒ `409`. **Rojo:** quitar `requestHash`.
- CSB-8 (E2) Cupo 1 del sábado y 20 compras ⇒ 1 `201`, 19 `CS_SOLD_OUT`; domingo intacto; un pase no lo consume. **Rojo:** sin candado o cupo global.
- CSB-9 (E2) 199 pases y 20 compras simultáneas ⇒ 1 `201`, 19 `CS_SOLD_OUT`, nunca 201 pases; pago tardío del que ya no cabe ⇒ reembolso, sin QR. **Rojo:** contar sin candado o ignorar los `reserved`.
- CSB-10 (E2) Webhook 3 veces ⇒ 1 cambio y 1 correo; nunca entregado ⇒ la conciliación la paga; monto o moneda distintos ⇒ reembolso sin boletos. **Rojo:** apagar conciliación o verificación.
- CSB-11 (E2) El correo falla 3 veces ⇒ sale al 4.º, una vez; código reenviado idéntico. **Rojo:** código aleatorio.
- CSB-12 (E2) [SEG] `check` no devuelve correo, celular, monto ni apellido completo (boleto y pase); código alterado ⇒ `404`; código y token fuera de logs, BD (salvo hash) y Stripe; `kind=card_show` no toca pedidos de la tienda. **Rojo:** código en la ruta.
- CSB-13 (E2) [F] A 400 px: 2 personas en 1 o 2 días, y 2 pases; total antes de pagar; un QR por boleto o pase; se lee el texto de menores sin ningún campo para ellos; sin «gratis», «IVA», «confirma tu correo» ni casilla de avisos. **Rojo:** cualquiera de esos textos o campo.
- CSB-14 (E2) [QA] Doble clic y recarga ⇒ 1 PaymentIntent y 1 cargo; el QR del correo capturado se decodifica por programa y abre «Pagado». **Rojo:** 2 cargos o QR ilegible.
- CSB-15 (E2) Último día del pase: a `closesAt` −1 s vende, en `closesAt` no; con la primera edición cancelada no se alarga; con `salesLastDay` vende a las 23:59:59 de ese día en `season.timezone` (ya es el siguiente en UTC) y a las 00:00 no. **Rojo:** UTC o derivar de la siguiente edición.
- CSB-16 (E3) «Ventas» separa `early|day|pass`; Σ = Σ `totalCents` pagados; el evento de abril no suma pases. **Rojo:** no filtrar `kind`.
- CSB-17 (E4) Pase pagado el 20-ene ⇒ 15000 completos en enero y 0 en abril, agosto y noviembre; reembolso de 5000 en abril resta en abril y enero no cambia; redelivery no duplica; Σ meses = total; `own` y `total` idénticos con y sin Card Show. **Rojo:** fechar por la edición o restar en el mes de la venta.
- CSB-18 (E5) [SEG] Cancelar abril con boletos y pases: boletos, reembolso total; pases, 5000 cada uno y quedan 2 entradas; reiniciar a media cola ⇒ 0 duplicados; `all` y `none` cumplen §3; desde `inicio` ⇒ `409`. **Rojo:** devolver el pase entero con `share` o sin idempotencia.
- CSB-24 (E5) 3 pases en una compra, edición cancelada ⇒ 3 reembolsos y 3 filas; repetir a las 25 h ⇒ 0 nuevos. Con 4 ediciones o 3 entradas gastadas ⇒ 0. Parcial a mano ⇒ fila `manual`, entradas intactas, sin exceder el saldo. **Rojo:** un reembolso por compra, o devolver sin comparar con las fechas por venir.
- CSB-25 (E2) [F] Cada `onCancel` muestra su texto; si cambia antes de enviar ⇒ `CS_TERMS_CHANGED`; los vendidos conservan el suyo. Agosto sin anunciar: sin fecha ni sede, «por confirmar». **Rojo:** texto fijo o meses escritos.
- CSB-26 (E3) [SEG] Antes del 15 e interruptores apagados: con liga vigente se compra; sin ella, vencida o alterada ⇒ `CS_NOT_ON_SALE`; solo `super_admin` la emite; respeta cupo y precio. **Rojo:** que el público compre.
- CSB-27 (E2) [SEG] Con boleto o pase vivo, retirar el anuncio o mover la edición a 2028 ⇒ `409`; reembolsado ⇒ pasa; compra a la par ⇒ nunca ambos. **Rojo:** vigilar solo la casilla.
- CSB-28 (E2) [SEG] Primera edición sin anunciar ⇒ su fecha no viaja en `offer` ni `page`; ninguna anunciada ⇒ `pass:null`. **Rojo:** derivarla.
- CSB-29 (E2) Abril cancelada, agosto anunciada ⇒ «1 edición más» y «ya cerró»; noviembre cancelada sin anunciar ⇒ sin renglón. **Rojo:** no contar canceladas o decir «abre pronto».
- CSB-30 (E2) Guardar temporada o precio ⇒ el siguiente `page` de la web lo trae. **Rojo:** `revalidate: 30`.
- CSB-31 (E2) Pago tardío sin lugar ⇒ fila `auto`, sin `paidAt`; su aviso falla 3 veces y sale 1 vez al 4.º. **Rojo:** fila `manual` o aviso sin marca.
- CSB-32 (E2) [F] El 1-jul-2027 propone abrir ese día (antes del 15-ene, el 15); apagada, no se lee «Hoy se vende». **Rojo:** fecha fija.
- CSB-33 (E2) Pase de menor sin autorización ⇒ `400 GUARDIAN_CONSENT_REQUIRED`. **Rojo:** validar solo boletos.
- CSB-19 (E6) 2 lecturas simultáneas de boleto ⇒ 1 `ok`, 1 `already`; pase leído 2 veces en paralelo, sábado y domingo de la misma edición ⇒ 1 `ok` y 1 fila. **Rojo:** leer y escribir sin el único o único por día.
- CSB-20 (E6) Pase usado en abril, agosto y noviembre ⇒ 3 `ok`; 4.ª edición ⇒ `used_up`; evento sin `passEligible` o de otro año ⇒ sin escribir. **Rojo:** un solo uso total, o sin tope de 3.
- CSB-21 (E6) `opensAt` 10:00: pase 9:29 `too_early`, 9:30 `ok`; boleto 9:59 `too_early`, 10:00 `ok`. Boleto del domingo en sábado ⇒ `wrong_day`; reembolsado ⇒ `void`; pendiente ⇒ `not_paid`. **Rojo:** misma hora para ambos o no comparar `dayId`.
- CSB-22 (E6) [SEG] Sin enlace vigente ⇒ `401`; `check` nunca escribe; la lista de respaldo sale 1 vez por día a `internalTo()`, sin apellido completo, correo ni celular. **Rojo:** registrar desde `check` o 2 correos.
- CSB-23 (E6) [QA] Cámara simulada o imagen: lector, «Registrar entrada» y búsqueda; el pase dice «PASE ANUAL · Entrada prioritaria»; `already` se distingue por texto, no solo color. **Rojo:** pase que se vea igual que un boleto.

## 10. Preguntas abiertas al dueño (rige el defecto)
1. ¿Early Bird hasta? La víspera. 2. ¿Mismo precio ambos días? Sí. 3. ¿Reingreso? Sí, con sello. 4. ¿Torneos? Después.
5. (confirmada, HECHOS :692) Cancelada una edición, el pase sin fecha recupera esa entrada ($50).
6. ¿Y si en 2027 hay menos de 3 ediciones sin cancelación formal? Lo mismo, automático el 1-ene-2028: por pase, max(0, `entries` − ediciones realizadas − devueltas); se construye antes de dic-2027.
7. (confirmada, :692) La venta del pase cierra con el último día de la edición de abril.
8. ¿Mueves el precio del pase? Sí.
9. ¿Pase personal? Sí, con nombre, sin identificación.
10. ¿Pases y boletos en una compra? No; varios pases sí.
11. ¿El pase ocupa cupo por día? No.
12. ¿Pase en mostrador? No; en línea.
13. ¿El boleto entra antes de la hora? No.
14. ¿Reembolsos y comisiones como las demás ventas? Sí.
15. ¿Puerta con tarjeta y efectivo antes de abril? Sí. 16. ¿Lista de respaldo en el buzón interno? Sí. 17. ¿El pase se ve antes de anunciar una edición? No.
