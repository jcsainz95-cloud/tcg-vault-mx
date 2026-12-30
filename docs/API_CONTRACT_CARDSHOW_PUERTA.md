# §CARDSHOW-PUERTA — P2: escanear (E6), cobrar en la puerta (E7), cancelar (E5) y resto de finanzas (E8)

Manda sobre `…_BOLETOS.md` («BOL») y sobre EV §3.3, §3.5, §5, §B, §F y §G («EV» = `…_EVENTOS.md` y `…_CRITERIOS.md`) donde difieran. Centavos MXN, solo en servidor. Reloj del servidor, zona del evento. `qa` y `seguridad-lead` en cada publicación. **Primera edición: 17-abr-2027.**

## 0. Punto de partida (leído en `eb0cb138`, sin ejecutar)
- **Hecho:** modelo de llegadas, usos del pase, cortes, reembolsos y `channel='door'` (`schema.prisma:4480-4626`); QR y `check` de solo lectura (`card-show-tickets.service.ts:94-133`); enlace secreto, guard y límite (`card-show-mostrador.service.ts:77-163`, `…guard.ts:13-34`) y su tarjeta en el panel (`MostradorModeCard.tsx`); casillas «Venta en la puerta» (`EventEditor.tsx:214-215`); faltante en resumen y finanzas (E4 §1).
- **A medias:** el mostrador actual es el de dic-2026: busca y marca preinscritos de torneo por `sat|sun`, no boletos (`card-show-mostrador.controller.ts:26-61`, `mostrador/MostradorClient.tsx:30-113`); el enlace caduca por una fecha fija de 2026 o a 24 h, máx. 7 d (`card-show.constants.ts:183-184`); los reembolsos se **leen** con `source cancel|yearend` (`card-show-settlement.service.ts:289-305`) pero solo se **crean** los `auto` y por todo el saldo (`card-show-payments.service.ts:91-95`).
- **Falta:** `scan`, búsqueda y llegada de boletos y pases, lista de respaldo, venta en puerta, efectivo, corte, cancelar y el `finance` del evento.

## 1. Permisos
| Quién | Qué |
|---|---|
| Enlace secreto (`X-Mostrador-Token`), sin usuario ni PIN | escanear, buscar, marcar llegada, resumen del día, vender, cobrar, corte |
| Sesión `super_admin` | crear y revocar el enlace, cancelar evento, finanzas; operador ⇒ `403` |
La sesión de admin **no** abre rutas del mostrador ni el enlace las del panel. Sin enlace vigente ⇒ `401 MOSTRADOR_LINK_INVALID`. `Cache-Control: no-store`.
- **Límites:** mostrador 600/min por enlace (sube de 240; lo comparten todos los teléfonos). Nada del mostrador depende de la IP. `429` con `Retry-After`.

## 2. E6 — escanear, buscar, lista
**Evento y día del mostrador:** evento no legado ni cancelado con un día cuya fecha local es hoy (todo ese día natural). Sin él, se busca en el evento vigente y nada registra (`other_event`).

**Enlace.** `POST /admin/card-show/mostrador/link`: sin `expiresAt` caduca **24 h después del `closesAt` del último día** del evento vigente (sin evento, 24 h); `expiresAt` admite hasta lo mayor entre esa fecha y ahora + 7 d. Desaparece la fecha fija de 2026.

**Se retiran** (ruta y pantalla) `mostrador/search`, `arrive/:id`, `signups`, `visitors` de dic-2026; sus filas no se tocan y `/card-show/registro` queda igual.

### 2.1 Endpoints
- `POST /card-show/mostrador/scan` `{code}` · cuerpo estricto, `code` ≤ 64. El cliente manda solo lo que va tras `#` en la URL del QR; texto que no es esa URL ni un código ⇒ `unknown` sin llamar. Siempre `200` →
  `{result, kind:'day'|'pass'|null, id|null, attendee|null, isMinor|null, number|null, tier|null, date|null, arrivedAt|null, opensFor|null, used|null, entries|null}`. `attendee` = nombre completo; `number` = compra; `opensFor` = ISO desde la que entra. Sin correo, celular ni montos.
- `POST /card-show/mostrador/checkin` `{kind, id}` → la misma respuesta y **la misma función** que `scan` (sustituye «Llegó» de EV §3.5). `id` inexistente ⇒ `unknown`.
- `GET /card-show/mostrador/tickets?q=` → `{items:[{kind, id, attendee, isMinor, number, origin:'online'|'door', date|null, arrivedAt|null, used|null, entries|null}]}`, máx. 20, primero quien no ha llegado. Solo `valid` de compra `paid`: boletos del evento (todos sus días) y pases de su año si es `passEligible`. `q` recortado, < 3 o sin día hoy ⇒ vacío (número de compra desde 1 dígito), > 100 ⇒ `400`; nombre (`nameNorm`, sin acentos ni mayúsculas, comodines literales), número de compra (`CS-000123` o `123`) o código pegado. Nunca busca por correo ni celular. Nunca se escribe en logs.
- `GET /card-show/mostrador/summary` → `{event:{name}|null, day:{date, opensAt, closesAt}|null, sold, arrived, toArrive, passArrived, door:{card, cash}, cashCents, pendingCount, sells:{card:bool, cash:bool}}` (boletos `valid` de hoy; `door` = boletos). Sin día hoy: `event` y `day` `null`, `sells` en `false`.

### 2.2 Resultado (en este orden; el primero que aplica; **solo `ok` escribe**)
1. `unknown`: el código no existe, o boleto sin `dayId` (además alerta interna a `internalTo()`, BOL §7; una por boleto y proceso, se reintenta al releer si el correo falla).
2. `not_paid`: fila `reserved` con compra `pending`.
3. `void`: cualquier otra combinación que no sea `valid` + `paid`; evento del boleto cancelado; pase o boleto de año pasado.
4. `other_event`: no hay día hoy; boleto de otro evento; pase de otro año o evento sin `passEligible`.
5. `wrong_day` (boleto): mismo evento, otro día.
6. `already`: boleto con llegada `(ticketId, dayId)`; pase con entrada `(passId, eventId)`. Devuelve `arrivedAt`.
7. `used_up` (pase): usadas ≥ `entries` (las de la temporada menos devueltas).
8. `too_early`: boleto antes de `opensAt`; pase antes de `opensAt` − `earlyMinutes` (30).
9. `ok`.
- Escritura en transacción con la fila del boleto o pase bloqueada (`FOR UPDATE`) y los pasos 2 a 9 releídos dentro; el único que choca ⇒ `already`. Después de `closesAt`, mismo día, se sigue dejando entrar. No hay «deshacer». Reingreso: sello o pulsera (leer otra vez solo dice `already`).

### 2.3 Lista de respaldo (trabajo cada 5 min)
Por cada día de evento no legado ni cancelado con `opensAt − 2 h ≤ ahora ≤ closesAt` y `backupListSentAt` nulo: un correo a `internalTo()` sin CC, con el filtro de `sendSignupInternal`. Filas: nombre abreviado, número de compra, «Boleto» o «Pase», «menor» si aplica; boletos `valid` de ese día y pases `valid` del año sin entrada de esa edición **y con entradas disponibles** (usadas < las que permite `passEntriesAllowed`, igual que el escaneo: la lista nunca deja entrar a quien el lector diría `used_up`; PENDIENTE `backend`); orden por nombre; aviso «Lo vendido después de este correo no aparece». Se manda aunque esté vacía. Candado de trabajo; se marca **tras** enviar; si falla, se reintenta en la siguiente vuelta.

### 2.4 Pantalla `/card-show/mostrador/[token]` (es | en, con el selector actual)
- Portada: conteos, «Escanear» | “Scan”, «Buscar por nombre o número de compra» | “Search by name or purchase number”, «Marcar llegada» | “Check in”.
- Lector: `@zxing/library` 0.21.3 con cámara trasera, intenta con cada cuadro. Sin permiso o sin cámara: «No se pudo abrir la cámara. Toma una foto del QR o busca por nombre.» | “Could not open the camera. Take a photo of the QR or search by name.”, con «Usar foto» | “Use a photo”.
- El resultado ocupa la pantalla, con color **y** texto, y **no se vuelve a leer** hasta tocar «Siguiente» | “Next” (si no, el mismo QR pisa el `ok` con `already`). Tras «Siguiente», el mismo código no se relee por cámara hasta salir 2 s de la vista. «Siguiente» regresa a donde se estaba (lector o búsqueda, limpia).
- «Reintentar» repite la misma petición, con su mismo `attemptId` (§11.2): si la primera sí se guardó y se perdió la respuesta, sale `ok`.

| `result` | es | en |
|---|---|---|
| `ok` boleto | «Pasa» | “Go in” |
| `ok` pase | «PASE ANUAL · Entrada prioritaria» | “ANNUAL PASS · Priority entry” |
| `already` | «Ya entró a las {hora}» · pase «Ya usó esta edición ({hora})» | “Already in at {time}” · “Already used for this edition ({time})” |
| `too_early` | «Entra desde las {hora}» | “Entry from {time}” |
| `used_up` | «Pase sin entradas» | “No entries left on this pass” |
| `wrong_day` | «Es para otro día: {fecha}» | “For another day: {date}” |
| `not_paid` | «Pago sin terminar: no pasa» | “Payment not finished: no entry” |
| `void` | «No válido» | “Not valid” |
| `other_event` | «No es de este evento» | “Not for this event” |
| `unknown` | «No reconocido» | “Not recognised” |
- Menor: «Menor de edad» | “Minor”. Sin red: «Sin conexión: usa la lista de respaldo.» | “No connection: use the backup list.”
- La página guarda el enlace en `localStorage` al validarlo y lo borra con `401`. `/card-show/boleto`, si lo encuentra, ofrece «Registrar entrada» | “Check in” (llama `scan`). QR del boleto y enlace del panel usan siempre `https://tcghunt.mx` (mismo origen para `localStorage`; solo en `localhost` el panel usa el suyo). El QR de pago usa el origen de la pantalla. Redirección real del dominio: NO MEDIDO.

## 3. E7 — cobrar en la puerta (solo boletos del día; el pase se compra en la web desde el celular mientras esté en venta)
**Abierta** solo en el día de hoy con `opensAt ≤ ahora ≤ closesAt`; fuera ⇒ `409 CS_DOOR_CLOSED {method|null}`. Tarjeta exige `doorCardEnabled`, efectivo `cashEnabled`. El alta no lleva método: se cierra (`method:null`) solo sin día abierto o con las **dos** casillas apagadas; la del método se exige al cobrar (`pay`, `cash`; `{method}`) y la pantalla oculta el apagado (`sells`). No la afectan «Venta en línea», `salesOpenAt` ni `salesCloseAt`.

- `POST /card-show/mostrador/orders` · estricto `{clientKey, attendees:[{firstName, lastName, isMinor, guardianConsent?}], payer:{attendeeIndex}|{firstName, lastName}, phone, email, expectedTotalCents, consent:true}` → `201 {orderId, number, accessToken, totalCents, reservedUntil|null}`. Mismas validaciones, idempotencia (`clientKey` + `requestHash`), candado de compras y turno `CS_BUSY` que en línea. El servidor pone `eventId`, el día de hoy, `channel='door'`, precio del día (`dayPrice`). **No crea PaymentIntent.**
  - `expectedTotalCents`: la web suma `days[].unitCents` de `GET /card-show/offer` (día de hoy) por persona; sin ese dato manda `0`. Distinto del servidor ⇒ `409 CS_TOTAL_CHANGED {totalCents, tier}`: se enseña ese total y se vuelve a tocar. La suma de la web nunca se enseña ni se cobra; lo que se cobra y se confirma es el `totalCents` de la compra.
  - 1 a 10 personas por compra (tope técnico). **El máximo de 5 por correo no aplica**, y estas compras no cuentan para el tope en línea.
  - Cupo por día: vacío ⇒ sin límite; con cupo, `vendidos + apartados + n > cupo` ⇒ `409 CS_SOLD_OUT`; si cabe, aparta 15 min (nunca «sin apartado»).
  - Sin pagar a los 15 min ⇒ `expired`. Por enlace: 60 altas/min y 60 personas apartadas sin pagar (`429`; §11.4).
- `GET …/mostrador/orders/pending` → `{items:[{orderId, number, label:'Ana L. + 2 más', totalCents, reservedUntil}]}` · `GET …/orders/:id` → `{number, status, paymentMethod|null, totalCents}` (cada 3 s) · `POST …/orders/:id/cancel` → la misma forma: cancela el cobro y deja `cancelled`; idempotente (si ya no estaba `pending`, devuelve su estado); pagada ⇒ `409 CS_ORDER_CLOSED`; cobro que Stripe no deja cancelar ⇒ `409 CS_PAYMENT_IN_PROGRESS`.
- **Tarjeta:** el personal muestra un QR con `<sitio>/card-show/pagar?o=<orderId>#t=<accessToken>` (dibujado en la web, sin terceros). El cliente paga en su celular: `POST /card-show/orders/:id/pay` (`X-CS-Order-Token`, 600/10 min por IP) → `{number, totalCents, reservedUntil, holdSeconds, clientSecret}`; solo `door` `pending` sin vencer y con `doorCardEnabled`; token malo o compra en línea ⇒ `404`; cerrada ⇒ `409 CS_ORDER_CLOSED`. PaymentIntent `pi-cs-<orderId>` creado aquí; su id se guarda bajo candado y, si la compra ya no está `pending`, se cancela. Luego, el mismo webhook y conciliación; ya pagada, `pagar` abre «mis boletos».
  - El `accessToken` sale solo en el alta (abre también los boletos): el QR se vuelve a enseñar solo en el teléfono que capturó (`sessionStorage`); en otro, efectivo, o cancelar y capturar de nuevo.
  - **Cobro cancelado en Stripe** (`payment_intent.canceled`, aviso o conciliación): **no** vence una compra de puerta viva, porque lo cancela el propio `cash`/`cancel`; la vence su reloj (15 min) y el trabajo de cada minuto. Mientras tanto admite efectivo; `pay` ⇒ `409 CS_ORDER_CLOSED` (para tarjeta, capturar de nuevo).
- **Efectivo:** `POST …/mostrador/orders/:id/cash` `{deviceLabel?}` → `200 {number, status:'paid', totalCents}`; el cuerpo no acepta monto. **Primero** se cancela el PaymentIntent si existe (si Stripe no lo deja cancelar ⇒ `409 CS_PAYMENT_IN_PROGRESS`, no se cobra); **después**, en transacción, `pending` ⇒ `paid`, `paymentMethod='cash'` (si apareció un PaymentIntent distinto, se repite). Así nunca hay dos cobros y el efectivo no depende de Stripe cuando no hubo tarjeta. Repetido ⇒ `200`. Vencida o cancelada ⇒ `409 CS_ORDER_CLOSED`. Congela `ivaCents`, `stripeFeeCents=0`; auditoría `card_show.cash_sale` sin datos personales.
- **Al pagarse** (tarjeta o efectivo): boletos `valid` **con llegada de hoy**, mismo correo con QR, contacto sin consentimiento de avisos. En puerta, todo pago tardío ⇒ reembolso `auto` (§11.1).

### 3.1 Corte de caja (EV §G con estos cambios)
- `GET …/mostrador/cut` → `{days:[{dayId, date, expectedCents, cashOrders, lastCut|null}]}` (`lastCut` = `{seq, expectedCents, countedCents, diffCents, closedByName, closedAt}`): hoy y todo día, **de cualquier evento**, con efectivo sin cortar. El corte se cierra solo desde el mostrador; el panel (E8) solo lo lee. `expectedCents` = Σ compras en efectivo pagadas de ese día sin `cashCutId`.
- `POST …/mostrador/cut` `{dayId, countedCents, closedByName, note?, clientKey}` → `201 {seq, expectedCents, countedCents, diffCents}` (mismo `clientKey` ⇒ `200` el mismo corte). `countedCents` entero ≥ 0; distinto de lo esperado sin `note` ⇒ `400 CS_CUT_NOTE_REQUIRED`. Cobro y corte, mismo candado por evento y día.
- Faltante resta del ingreso; sobrante no suma. Un cobro capturado por error no se deshace: sale como faltante, con nota. Correo del corte a `internalTo()` y, 2 h tras `closesAt` con efectivo sin cortar, un aviso «corte sin cerrar»: ambos por trabajo con reintento, una vez.

### 3.2 Pantallas y textos (es | en)
- Cancelar cobro y cerrar corte piden un segundo toque. Textos de estado, alta, pago y corte no listados aquí: `frontend/src/lib/card-show-door-sale-i18n.ts`.
- «Registrar en la puerta» | “Sell at the door” · casilla «Aceptó el aviso de privacidad y que no hay devoluciones, salvo que el evento se cancele» | “Accepted the privacy notice and that there are no refunds unless the event is cancelled” · «Cobrar en efectivo» | “Take cash” → «Confirma: recibiste {monto} en efectivo» | “Confirm you received {amount} in cash” · «Cobrar con tarjeta» | “Card payment” → «Que escanee este código con su celular para pagar» | “Have them scan this code with their phone to pay” · «Pago con tarjeta pendiente» | “Card payment pending” · «Cancelar cobro» | “Cancel charge” · «Atender al siguiente» | “Next customer”.
- `CS_DOOR_CLOSED`: «La venta en la puerta no está abierta en este momento.» | “Door sales are not open right now.” · `CS_SOLD_OUT`: «Ya no quedan lugares para hoy. No se cobró.» | “No places left today. Nothing was charged.” · `CS_PAYMENT_IN_PROGRESS`: «El pago con tarjeta está en curso o ya se hizo. No cobres efectivo; espera el resultado.» | “A card payment is in progress or done. Do not take cash; wait for the result.” · `CS_ORDER_CLOSED`: «Ese cobro ya venció. Captúralo de nuevo.» | “That charge expired. Enter it again.”
- «Corte de caja» | “Cash count” · «Debía haber» | “Expected” · «Contado» | “Counted” · «Cuadra» | “Balanced” · «Faltan {monto}» | “{amount} short” · «Sobran {monto}» | “{amount} over” · «Nota (obligatoria si no cuadra)» | “Note (required if it does not balance)” · «Tu nombre» | “Your name” · «Cerrar corte» | “Close count”.
- `/card-show/pagar` (solo es; en de referencia; sin medición, `noindex`, navegación completa): «Paga tu boleto» / “Pay for your ticket” · cerrada: «Este cobro ya no está abierto. Pide en la puerta que lo generen de nuevo.» / “This charge is no longer open. Ask at the door to create it again.”

## 4. E5 — cancelar un evento (`super_admin`; solo `ahora < opensAt` del primer día)
- `GET /admin/card-show/events/:id/cancel-preview` → `{allowed, reason?:'started'|'cancelled'|'legacy', dayOrders, dayCents, passEntries, passCents, manualReturns:[{kind:'table'|'sponsorship', label, amountCents}]}`.
- `POST /admin/card-show/events/:id/cancel` `{confirm:<name exacto>}` → `202` = preview + `{cancelledAt}`. `confirm` distinto ⇒ `400`; iniciado ⇒ `409 CS_EVENT_STARTED`; legado ⇒ `404`; repetido ⇒ `202` sin efectos nuevos. No se descancela. Auditoría `card_show.event_cancel`.
- **En una transacción, con el candado de compras:** `cancelledAt`; compras `pending` de ese evento ⇒ `cancelled` (su PaymentIntent lo cancela el trabajo; si aun así cobra ⇒ pago tardío ⇒ `auto`); y **una tarea por compra afectada** (`CardShowCancelTask`): boletos `paid|disputed` del evento y pases con `paidAt` de temporada del mismo año si el evento era `passEligible`.
- **Trabajo `card-show-cancel-refunds`** (cada minuto, lotes de 20): lista primero los reembolsos en Stripe y no repite.
  - Boletos: todo el saldo, `source='cancel'`, llave `re-cs-cancel-<orderId>-<devueltoCents>`.
  - Pases: por pase, BOL §3 (`onCancel` congelado; «le quedan > fechas por venir» evaluado **a `cancelledAt`**), `refunds.create` con monto, llave `re-cs-<passId>-<eventId>`, fila única `(passId, eventId)`. `all` topa al saldo de la compra. `none` o no corto ⇒ nada que devolver. Comprados después de la cancelación ⇒ solo el cierre de año (BOL §10, 6).
  - `disputed` ⇒ se revisa cada 24 h y se devuelve solo si la disputa se gana.
  - Fallo ⇒ espera exponencial 1 min → 6 h, sin fin; a las 24 h sin lograrlo, alerta interna diaria con número y monto (excepción: saldo o caída de Stripe).
  - Sigue siendo **un solo** `refunds.create` en `CardShowPaymentsService` (BOL §6, CSB-51), ahora con `source` y monto opcional.
- **Aviso:** un correo por tarea, al liquidarse (o al decidir que no hay devolución), con reintento; los avisos por fila ignoran `source='cancel'`. es (en): «El {evento} se canceló.» (“{event} has been cancelled.”) + según el caso: «Te devolvemos {monto} a tu tarjeta; tu banco puede tardar unos días.» (“We are refunding {amount} to your card; your bank may take a few days.”) · «Tu Pase anual sigue valiendo para {n} entradas.» (“Your annual pass is still valid for {n} entries.”) · «Tu Pase anual sigue valiendo.» (“Your annual pass is still valid.”) · «Tu Pase anual deja de valer.» (“Your annual pass is no longer valid.”)
- **Panel** (es | en): «Cancelar evento» | “Cancel event” · «Se devolverán {monto} a {n} compras de boletos y {monto2} por {m} entradas de Pase.» | “{amount} will be refunded to {n} ticket purchases and {amount2} for {m} pass entries.” · «No se puede deshacer. Escribe el nombre del evento para confirmar.» | “This cannot be undone. Type the event name to confirm.” · «Por devolver a vendedores y patrocinadores (fuera de la tienda)» | “To return to vendors and sponsors (outside the store)” · «Devoluciones: {hechas} de {total}» | “Refunds: {done} of {total}” (el evento del panel trae `cancel:{at, total, done}|null`) · «El evento ya empezó: no se puede cancelar.» | “The event has started: it cannot be cancelled.”
- Venta, pestaña y página ya filtran `cancelledAt`. **Manual (excepción):** mesas y patrocinios cobrados fuera de la tienda. Efectivo de boletos no puede existir antes de abrir.

## 5. E8 — resto de finanzas (solo lectura, sin migración)
- `GET /admin/card-show/finance?eventId` (`super_admin`; sin `eventId`, el vigente o el último no legado; ajeno ⇒ `404`; sin eventos, ceros) → `{eventId|null, event:CardShowResult, byMonth:[{month, …CardShowResult}], cuts:[{date, seq, expectedCents, countedCents, diffCents, closedByName, note|null, closedAt}], pass:{year, netCents}|null}`. Fórmula EV §7 con devoluciones ya restadas (BOL §12.2); el pase va aparte y no suma al evento; mes en America/Mexico_City. Sustituye `GET …/events/:id/cuts`.
- `reports/sales` y `/sales/today` ganan `cardShow:{orders, tickets, passes, grossCents, cardCents, cashCents, refundedCents}` (por `paidAt`; devoluciones por `refundedAt`). Pedidos y ticket promedio de la tienda no cambian.
- `reports/finance/pnl` y `pnl/series` ganan `cardShow` (forma E4 §1) por periodo y punto; `own` y `total` no cambian. El conector `ventas` gana el mismo `cardShow`, solo cifras.
- Pantalla: pestaña «Finanzas» | “Finance” de `/admin/card-show` con «Este evento» | “This event”, «Tienda vs. Card Show» | “Store vs. Card Show” (lee `pnl`) y «Mes por mes» | “Month by month”; en los informes de Ventas, renglón «Card Show». La pantalla no suma ni resta.
- **Fuera de P2:** «Mis boletos», «Así fue», torneos, reembolso de fin de año (antes de dic-2027).

## 6. Migración (solo aditiva salvo lo dicho; reversa: quitar lo añadido)
- E6: ninguna.
- E7: `CardShowCashCut.clientKey String? @unique`; `CardShowEventDay.cutReminderSentAt DateTime?`; `doorCardEnabled` pasa a nacer en `true` y **se pone `true` en los eventos no legados** (única fila existente que cambia: hasta hoy la casilla no hacía nada; así la tarjeta en puerta no espera a que alguien la marque).
- E5: tabla `CardShowCancelTask {id, eventId, orderId, attempts @default(0), nextAttemptAt?, settledAt?, noticeSentAt?, noticeAttempts @default(0), createdAt}`, `@@unique([eventId, orderId])`, `@@index([settledAt, nextAttemptAt])`.
- E8: ninguna. `CHECK` previos de la migración de boletos frente a efectivo y `door`: NO MEDIDO, `backend` lo revisa en E7.

## 7. AUTO
| Flujo | Disparo | Fallo de proveedor | Dato dudoso | Crece |
|---|---|---|---|---|
| Escaneo y búsqueda | el personal | sin proveedor; sin red, la lista | resultado negativo, no escribe | días y pases salen de la BD |
| Lista de respaldo | trabajo 5 min | reintenta hasta el cierre | — | por día de evento |
| Puerta | el personal y el webhook | efectivo sin Stripe; conciliación 5 min | reembolso `auto` | — |
| Corte | el personal; aviso por trabajo | reintento | sin corte, rige lo esperado y avisa | por día |
| Cancelar | decisión del dueño; trabajo 1 min | espera exponencial | disputa: espera | tareas = compras |
**Excepciones con costo:** generar y compartir el enlace (~1 min por edición; BOL §10, 10); cancelar (decisión de negocio) y devolver mesas y patrocinios; contar el efectivo.

## 8. C-EQ-1 (`@Query` nuevos; todo `400` es `VALIDATION_ERROR {field}`, sin eco)
| Ruta | Param | Clase | Vacío | Fuera de dominio |
|---|---|---|---|---|
| `GET /card-show/mostrador/tickets` | `q` | no-enum (transversal) | lista vacía | > 100 o con `NUL` ⇒ `400` |
| `GET /admin/card-show/finance` | `eventId` | no-enum (`NO_ENUM_POR_RUTA`) | vigente o último | `404` |
Ninguna otra ruta nueva tiene `@Query` (por eso `orders/pending` es ruta). Al retirar `mostrador/search`, `backend` quita su eje `day` del censo.

## 9. Entregas y publicaciones
| Orden | `backend` | `frontend` (en paralelo, contra este contrato) | Espera |
|---|---|---|---|
| 1. E6 lector | §1, §2.1, §2.2, enlace y retiro | §2.4 | — |
| 2. E6 lista | §2.3 | — | 1 (puede ir junto a 3) |
| 3. E7 tarjeta | migración E7, alta, pendientes, `pay`, llegada al pagar | alta, QR, `/card-show/pagar` | 1 |
| 4. E7 efectivo | `cash`, corte, correos | cobro y corte | 3 |
| **Publicación P2a** | E6 + E7 | | gates; antes del **20-mar-2027** (deja ensayo) |
| 5. E5 | migración E5, cancelar y trabajo | botón, vista previa y avance | — (no depende de 1-4) |
| 6. E8 | §5 | §5 | 4 |
| **Publicación P2b** | E5 + E8 | | gates; antes del 17-abr |

**Dos publicaciones (recomendado):** P2a lleva solo lo que impide abrir las puertas; cancelar y finanzas tienen salida mientras tanto (Stripe y el resumen del evento) y no deben retrasar el ensayo. Un commit por etapa. Si cancelar urge antes, E5 puede publicarse sola.
**Revisa el dueño** antes del 17-abr: cada teléfono del personal lee un QR (antes del día sale «No es de este evento», eso basta), hay internet en la puerta, y el día llega la lista; una venta de prueba en puerta solo es posible en horario del evento (se ensaya en pruebas con reloj simulado).

## 10. Criterios (siguen EV CSE-4.x a 6.x salvo rutas, textos y torneos cambiados aquí, y CSB-18 a 24). Reloj y Stripe de prueba inyectados
- CSB-79 (E6) [B] Tabla completa fila × compra × evento × día × hora da el resultado de §2.2 en ese orden; solo `ok` crea filas. **Rojo:** `ok` de un reembolsado o `already` antes que `void`.
- CSB-80 (E6) [SEG] `checkin` de un `id` reembolsado ⇒ `void`; antes de abrir ⇒ `too_early`; búsqueda con 1 letra ⇒ vacía, `%` literal; ninguna respuesta del mostrador trae correo, celular o monto de una compra en línea. **Rojo:** búsqueda que marca sin reglas.
- CSB-81 (E6) [B] Enlace sin `expiresAt` vale hasta 24 h tras el último cierre; las 4 rutas viejas ⇒ `404`. **Rojo:** fecha de 2026.
- CSB-82 (E6) [B] Abre 10:00: a las 7:59 nada, 8:00 un correo; falla 3 veces ⇒ sale al 4.º; dos procesos ⇒ 1; sin apellido completo; un pase sin entradas disponibles no sale. **Rojo:** marcar antes de enviar; pase `used_up` en la lista.
- CSB-83 (E6) [F] A 400 px: un QR frente a la cámara da un solo resultado hasta «Siguiente»; los 10 resultados con sus textos en es y en; sin cámara, foto y búsqueda; `401` borra el enlace guardado. **Rojo:** `ok` pisado por `already`.
- CSB-84 (E7) [B] Precio del día; buzón con 5 en línea compra 3 en puerta ⇒ `201`; 11 personas ⇒ `400`; fuera de horario o casilla apagada ⇒ `409`; con venta en línea apagada, vende. **Rojo:** `CS_ACCOUNT_LIMIT` en puerta.
- CSB-85 (E7) [SEG] Cupo 1 y 20 altas a la vez ⇒ 1 `201`; vacío ⇒ 20. **Rojo:** compra sin apartado en puerta.
- CSB-86 (E7) [SEG] Sin PaymentIntent, efectivo con Stripe caído ⇒ `paid`; `pay` y `cash` a la par ⇒ un solo cobro (N≥20 corridas); cobro que no se cancela ⇒ `409`, sin `paid`. **Rojo:** marcar efectivo antes de cancelar.
- CSB-87 (E7) [B] Pagada en puerta ⇒ 1 llegada por boleto hoy, origen `door`, 1 correo; escanearla da `already`; `pay` de compra en línea o token ajeno ⇒ `404`. **Rojo:** boletos sin llegada.
- CSB-88 (E7) [B] Corte: mismo `clientKey` ⇒ 1; cobro y corte a la par ⇒ cada compra en un corte; el sábado sin cortar aparece el domingo; aviso 1 vez. **Rojo:** `expected` calculado fuera del candado.
- CSB-89 (E5) [B] La vista previa iguala lo devuelto; `confirm` malo ⇒ `400`; 2 POST ⇒ mismas tareas; apartados cancelados; pago tardío ⇒ `auto`. **Rojo:** reembolsar dentro de la petición.
- CSB-90 (E5) [SEG] Stripe falla N veces y el proceso se reinicia ⇒ 0 duplicados, también a las 25 h; disputada no se devuelve hasta ganarse; 1 correo por compra y evento, también con `none`. **Rojo:** confiar solo en la llave.
- CSB-91 (E8) [B] Σ `byMonth` = `event`; el pase no suma al evento; `own`, `total` y ticket promedio idénticos con y sin Card Show. **Rojo:** boletos en pedidos de la tienda.

## 11. Arreglos tras compuertas (P2a). Construir antes del ensayo (20-mar-2027); prevalece sobre lo anterior
**11.1 CSP-S2, doble cobro (`backend`, `frontend`).** Compra de puerta vencida por reloj = muerta, aunque el trabajo no haya corrido.
- Asentar un cobro de puerta con la compra no `pending` o `ahora ≥ reservedUntil` ⇒ **nunca** `paid` ni llegada, aunque quepa: reembolso `auto` (aviso, conciliación, `pay` y trabajo). Costo aceptado: un pago a última hora que Stripe confirme tarde se devuelve y se captura de nuevo.
- `cash` sobre una vencida por reloj aún `pending`: intenta cancelar el cobro y vencerla; responda o no Stripe, `409 CS_ORDER_CLOSED`.
- `pay` cierra **60 s antes** (`409 CS_ORDER_CLOSED`); su `reservedUntil` y `holdSeconds` ya traen ese minuto descontado. `/card-show/pagar` cuenta con `holdSeconds` (no el reloj del celular); al llegar a 0 quita el botón y el formulario (salvo confirmación en curso) y muestra el texto de cerrada, que añade: «Si ya se te cobró, se devuelve solo a tu tarjeta.» | “If you were charged, it is refunded to your card automatically.”
- CSB-92 [B][QA] Vencida con PaymentIntent, **sin** correr el trabajo: `cash` cancela el cobro; recaptura en efectivo y confirmar el viejo ⇒ un solo cobro retenido (N≥30); si Stripe ya cobró ⇒ 1 reembolso, vieja no `paid`. **Rojo:** hoy, `paid/card` + efectivo.
- CSB-93 [B] A 59 s del vencimiento `pay` ⇒ `409`; a 61 s ⇒ `200` con `holdSeconds` 1. La compra en línea tardía que cabe sigue quedando `paid`.
- CSB-94 [F] Con `/card-show/pagar` abierta, al agotarse `holdSeconds` no queda botón de pagar y se lee el texto. **Rojo:** botón activo.

**11.2 CSP-Q1, reintento (`backend`, `frontend`).** `scan` y `checkin` aceptan `attemptId?` (UUID), nuevo en cada lectura o toque y repetido solo por «Reintentar». Se guarda en la llegada o entrada (`attemptId String?` en `CardShowArrival` y `CardShowPassEntry`, migración aditiva). En el paso `already`: mismo `attemptId` y `arrivedAt` hace ≤ 5 min ⇒ `ok` sin escribir. Los pasos anteriores mandan igual.
- CSB-95 [B][F][QA] Respuesta perdida + «Reintentar» ⇒ «Pasa» y 1 fila; otra lectura del mismo QR (otro `attemptId` o ninguno) ⇒ `already`; mismo `attemptId` a los 6 min ⇒ `already`; reembolsado entre ambos ⇒ `void`. **Rojo:** hoy `already`.

**11.3 CSP-Q2, corte (`backend`, `frontend`).** `POST …/mostrador/cut` exige `seenExpectedCents` (el «Debía haber» en pantalla). Tras resolver `clientKey` repetido y bajo el candado, si difiere ⇒ `409 CS_CUT_EXPECTED_CHANGED {expectedCents}`, sin corte. La pantalla relee cada 5 s; si la cifra cambia (o llega ese `409`) la actualiza, desarma la confirmación, conserva lo capturado y avisa: «Entró otro cobro en efectivo. Ahora debía haber {monto}; cuenta otra vez.» | “Another cash payment came in. Expected is now {amount}; count again.”
- CSB-96 [B][F] Cobro desde otro teléfono entre abrir y cerrar ⇒ cifra nueva y aviso, también con nota escrita; ningún corte nace con un esperado que no se vio. **Rojo:** pide nota sobre la cifra vieja.

**11.4 CSP-S1, enlace sin identidad (`backend`, `frontend`).** No hay login del personal. El enlace caduca como hoy (§2), sin paso manual; fuera de un día de evento no busca nombres (§2.1), no vende ni cobra. Tope: 60 personas apartadas sin pagar (§3). La pantalla genera sola una etiqueta `AP-XXXX` por aparato (`localStorage`), la muestra y la manda como `deviceLabel` en `cash`; el correo del corte desglosa ese efectivo por etiqueta. Ayuda a cuadrar, **no** autentica (se puede falsificar). Riesgo que queda: quien tenga el enlace el día del evento marca efectivo falso o cierra un corte; se ve al sumar cortes contra la caja.
- CSB-97 [B][F] Sin día hoy, `tickets?q=` ⇒ vacío; con día, 2 letras ⇒ vacío y 3 buscan (la pantalla lo dice); la persona 61 apartada ⇒ `429`; dos aparatos ⇒ dos etiquetas en el correo. **Rojo:** hoy busca cualquier día con 2 y admite 990 apartados.

**11.5 CSP-Q4 (`frontend`).** Compra pendiente abierta en un teléfono sin su QR: «Si está pagando con tarjeta, no cobres efectivo.» | “If they are paying by card, do not take cash.”; efectivo pasa a botón secundario (conserva el segundo toque) y no hay principal.
- CSB-98 [F] Desde «pendientes» en otro teléfono no hay botón principal de efectivo y se lee el aviso. **Rojo:** hoy es el principal.

**11.6 CSP-S3: se acepta, la migración no cambia.** Los borradores deben quedar encendidos (si no, alguien tendría que marcar la casilla) y un cancelado nunca vende.

**11.7 CSP-S4 y S5 (`backend`, sin cambio de contrato).** S4, antes del 20-mar-2027: ningún correo de la lista pasa de 90 KB; si no cabe, sale en partes «1 de N» y se marca tras la última. S5, antes del 10-abr-2027: un solo filtro de buzón interno.
- CSB-99 [B] 1 000 filas ⇒ cada parte < 90 KB, cada fila una vez; fallo en la parte 2 ⇒ se reintenta. **Rojo:** un correo de >90 KB.

**PREGUNTAS AL DUEÑO** (ninguna bloquea; rige el defecto):
1. Enlace: ¿lo generas el mismo día y lo revocas al cerrar? Defecto: opcional; caduca solo 24 h después.
2. Caja: ¿quién la cuenta? Defecto: un solo encargado cuenta y suma **todos** los cortes del día.
3. CSP-Q5, lista de respaldo: ¿quién la tiene en la puerta? Defecto: sigue solo al buzón interno y el encargado lo abre en su celular (excepción manual; sin destinatarios nuevos con nombres).
