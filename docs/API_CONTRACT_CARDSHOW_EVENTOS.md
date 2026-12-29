# API_CONTRACT — §CARDSHOW-EVENTOS (módulo Card Show: eventos, contactos, página, cobro, mostrador, finanzas)

Fuentes, en orden: `HECHOS.md` filas 2026-12-07 y 2026-12-08 (líneas 448-460) > prototipo v4 aprobado > este contrato >
código. Criterios de aceptación y su numeración: `API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md`. Convenciones generales:
`API_CONTRACT.md`. **Cada entrega (§8) pasa gates `qa` + `seguridad-lead`** (dinero y datos personales).
Regla de conflicto: PROJECT.md > este contrato > código.

## 0. Decisiones cerradas del dueño (literales en `HECHOS.md`, líneas 448-460)
- Todo se paga; sin registro gratis ni doble opt-in; precios desde el panel.
- **Una sola «Entrada general»** (vale todos los días); los torneos son agregados opcionales y exigen la entrada
  de quien juega. Sin «entrada niño». **SUSTITUIDO (por día, dos precios, <12 no paga): `API_CONTRACT_CARDSHOW_BOLETOS.md`.**
- Quien paga da celular y correo; cada asistente solo nombre, apellido y «Es menor de edad» (autoriza quien paga).
  **Todos los QR van al correo de quien paga**; solo él entra a la base de avisos.
- Avisos del próximo evento a todos, sin casilla: finalidad en el aviso de privacidad y baja en cada correo.
- Sin «Estado». Seguimiento automático: «Contactado» = hay nota; «Cerrado» = mesa o patrocinio pagado.
- Un directorio de contactos para todos los eventos, incluido dic-2026.
- `tcghunt.mx/card-show` se arma con el evento; la pestaña de la tienda aparece sola en la fecha de anuncio y se
  quita sola al terminar el último día.
- Sin devoluciones. Cancelar solo antes de que empiece, con reembolso total automático; sin lista de devoluciones
  en efectivo. Apartado de 15 min solo donde hay cupo.
- Puerta: tarjeta (QR en el celular del cliente) o efectivo; corte digital sin PIN; el faltante exige nota y se
  resta del ingreso del evento.
- «Card Show» es línea de negocio en Finanzas; dic-2026 no entra.
- Vocabulario: entrada = acceso, inscripción = torneo, boleto = el QR, compra = lo que se paga. Nunca «IVA»,
  «gratis» ni «confirma tu correo» al cliente.

## 1. Esquema (migraciones **solo aditivas**; ninguna fila existente se modifica ni se borra)
Dinero `Int` en centavos MXN, siempre calculado en servidor. `priceCents` de entrada y torneos ≥ `1000`. Montos
capturados (mesas, patrocinios, gastos, corte): entero `0..100_000_000`.
- **`CardShowEvent`**: `id`, `slug` único, `name`, `shortName`, `venueName`, `venueArea?`, `venueAddress?`,
  `timezone` (default `America/Mexico_City`), `announceAt?`, `salesOpenAt?`, `salesCloseAt?`, `cancelledAt?`,
  `entryName` (default «Entrada general»), `entryNote?`, `entryPriceCents?`, `entryCapacity?` (nulo = sin cupo),
  `maxPerOrder` (1..10, default 10), `doorCardEnabled`, `cashEnabled` (default true), `tablePriceCents?`,
  `rulesJson` (`[{q,a,visible}]`), `pageDraftJson`, `pageJson`, `pagePublishedAt?`, `recapJson?`, `heroImageKey?`,
  `isLegacy` (default false), `privacyVersion`, `version` (entero, concurrencia), `createdAt`, `updatedAt`.
  No hay columna de estado: la etapa se calcula (§2.1).
- **`CardShowEventDay`**: `id`, `eventId`, `date` (único por evento), `opensAt`, `closesAt` (HH:mm locales).
- **`CardShowTournament`**: `id`, `eventId`, `dayId`, `game` (texto libre; sugerencias en frontend), `name`, `format?`,
  `startsAt` (HH:mm), `priceCents`, `capacity?`, `requiresPlayerId`, `minorsPolicy` `with_guardian|adults_only`,
  `prizesText?`, `prizePlannedCostCents?` (informativo, §7), `active`, `sortOrder`.
- **`CardShowTable`**: `id`, `eventId`, `number` (1..N, único por evento), `priceCents`, `contactId?`, `paidAt?`,
  `paymentMethod?` `transfer|cash|card|other` (informativo). Libre = sin contacto; apartada = con contacto sin
  `paidAt`; pagada = con `paidAt`.
- **`CardShowSponsorship`**: `id`, `eventId`, `contactId`, `label?`, `amountCents`, `paidAt?`, `paymentMethod?`,
  `logoKey?`, `showOnPage` (default true).
- **`CardShowExpense`**: `id`, `eventId`, `category` `venue|prizes|staff|advertising|other`, `detail`,
  `plannedCents`, `paidCents?`, `paidAt?` (los dos últimos van juntos).
- **`CardShowContact`** (la persona, una sola vez): `id`, `mailboxHmac?` (único cuando no es nulo), `email?`,
  `firstName`, `lastName?`, `nameNorm` (minúsculas, sin acentos; lo calcula el servidor), `phone?`, `brand?`,
  `isMerchant`, `isSponsor`, `noticesUnsubscribedAt?`, `noticesUnsubscribedBy?` `self|panel`, `createdAt`, `updatedAt`.
- **`CardShowContactNote`**: `id`, `contactId`, `eventId`, `text` (1..1000), `followUpOn?` (fecha), `authorUserId`,
  `createdAt`. Solo se agregan; no se editan.
- **`CardShowTicketOrder`** (compra): `id`, `number` único (`CS-000001`), `eventId`, `contactId?`, `userId?`,
  `buyerFirstName`, `buyerLastName`, `buyerPhone`, `buyerEmail`, `mailboxHmac`, `totalCents`, `status`
  `pending|paid|expired|cancelled|refunded|disputed`, `reservedUntil`, `channel` `online|door`, `paymentMethod?`
  `card|cash`, `stripePaymentIntentId?` único, `paidAt?`, `failureReason?`, `refundId?`, `refundedAt?`, `ivaCents?`,
  `stripeFeeCents?`, `cashCutId?`, `deviceLabel?`, `consentAt`, `privacyVersion`, `clientKey` único,
  `accessTokenHash`, `createdAt`, `updatedAt`.
- **`CardShowTicket`** (boleto, uno por asistente): `id`, `orderId`, `eventId`, `firstName`, `lastName`, `nameNorm`,
  `isMinor`, `guardianConsentAt?` (⇔ `isMinor`), `entryPriceCents` (congelado), `status`
  `reserved|valid|expired|cancelled|refunded`, `codeHash` único, `emailSentAt?`. Sin correo ni celular.
- **`CardShowTournamentEntry`** (inscripción): `id`, `ticketId`, `tournamentId`, `orderId`, `playerId?` (solo
  dígitos), `unitPriceCents` (congelado), `status` (como el boleto). Único `(ticketId, tournamentId)`; único parcial
  `(tournamentId, playerId)` sobre `reserved|valid`.
- **`CardShowArrival`**: `id`, `ticketId`, `dayId`, `arrivedAt`; único `(ticketId, dayId)`.
- **`CardShowCashCut`**: `id`, `eventId`, `dayId`, `seq`, `expectedCents`, `countedCents`, `note?`, `closedByName`,
  `closedAt`, `emailSentAt?`; único `(eventId, dayId, seq)`.
- **`CardShowNoticeSend`**: `id`, `eventId`, `contactId`, `kind` `announce`, `status` `queued|sent|skipped`,
  `sentAt?`; único `(eventId, contactId, kind)`.
- Existentes: `CardShowLead` y `CardShowPlayerSignup` **no cambian de forma** (su `status` se conserva y deja de
  mostrarse). `CardShowLeadSource` gana el valor `notify_next` (`ALTER TYPE … ADD VALUE`).
- **Datos que inserta la migración de la entrega 1** (solo `INSERT` en tablas nuevas): un `CardShowEvent`
  `slug='2026-12'`, `isLegacy=true`, con sus dos días (2026-12-05 y 06) y `announceAt` anterior al primer registro.
  Los contactos **no** los crea la migración: los crea el trabajo de sincronía (§2.3), que es repetible.
- **Enums nuevos (líneas canónicas; migración `20261223100000_card_show_eventos`; el guard `enum-values-parity` los
  tiene en `SIN_LINEA_CANONICA` apuntando aquí, §0 no los conoce):**
  `CardShowMinorsPolicy = with_guardian | adults_only` ·
  `CardShowPaymentMethod = transfer | cash | card | other` ·
  `CardShowExpenseCategory = venue | prizes | staff | advertising | other` ·
  `CardShowUnsubBy = self | panel` ·
  `CardShowOrderStatus = pending | paid | expired | cancelled | refunded | disputed` ·
  `CardShowOrderChannel = online | door` ·
  `CardShowOrderPayMethod = card | cash` ·
  `CardShowTicketStatus = reserved | valid | expired | cancelled | refunded` ·
  `CardShowNoticeKind = announce` ·
  `CardShowNoticeStatus = queued | sent | skipped`.

Clasificación §0-Q punto 4 (C-EQ-1) de contactos: ver `API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md` §«Clasificación §0-Q».

## 2. Reglas derivadas (se calculan al leer; nada se captura a mano)
### 2.1 Etapas (zona del evento; `inicio` = apertura del primer día, `fin` = cierre del último)
- **Panel** `stage`: `cancelled` · `draft` (sin `announceAt`) · `scheduled` (`announceAt` futuro) · `announced` ·
  `on_sale` (`salesOpenAt ≤ ahora < salesCloseAt`, antes de `inicio`, y `CS_SALES_ENABLED`, §8) · `live`
  (`inicio..fin`) · `ended`.
- **Evento vigente**: no legado, no cancelado, con `announceAt ≤ ahora ≤ fin`. Solo puede haber uno: fijar un
  `announceAt` cuya ventana se cruce con otro evento ⇒ `409 CS_EVENT_OVERLAP`.
- **Página pública** `stage`: `on_sale` (hay evento vigente y `ahora < inicio`; trae `onSale` verdadero o falso) ·
  `live` · `after` (sin evento vigente y el último terminó hace ≤ 30 días) · `before` (lo demás).
- **Pestaña de la tienda** `headerTab` = hay evento vigente. Sin interruptor manual.
- No hay botón «publicar evento»: fijar `announceAt` exige evento completo (≥ 1 día, sede, `entryPriceCents`,
  ventana de venta coherente) o `409 CS_EVENT_INCOMPLETE {missing[]}`.
### 2.2 Seguimiento de vendedores y patrocinadores (por contacto y evento)
`closed` si tiene mesa o patrocinio con `paidAt` en ese evento; si no, `contacted` si tiene alguna nota de ese
evento; si no, `none`. `followUpDue` = la última nota trae `followUpOn ≤ hoy` y no está `closed`.
### 2.3 Identidad y directorio
- Una persona = un `mailboxHmac` (la misma función de buzón de §CARDSHOW.8). Contactos sin correo (vendedor
  capturado a mano) no se fusionan solos.
- **Trabajo `card-show-contacts-sync`** (al desplegar y cada hora; idempotente por `mailboxHmac`): crea o completa
  contactos a partir de `CardShowLead` (tipo `merchant`/`sponsor` ⇒ `isMerchant`/`isSponsor`), `CardShowPlayerSignup`
  y compras pagadas. Nunca pisa un dato capturado con uno vacío; una baja o supresión en cualquier fuente ⇒
  `noticesUnsubscribedAt`. La compra pagada además hace el alta en su misma transacción.
- **Menores**: una preinscripción con `isMinor=true` (`schema.prisma:3847`) no crea contacto ni recibe avisos; si su
  buzón ya es de un contacto adulto, aparece en su historial como «(menor)». Los asistentes de compras nuevas
  nunca son contactos (no tienen correo). Pregunta abierta 2 (§8).
- **Evento de un registro viejo**: el evento con `announceAt ≤ createdAt ≤ fin`; fuera de toda ventana = «interesado
  en el próximo». Sin tabla de asignación.
- **«No se pidió»**: el detalle devuelve `notAsked[]` (p. ej. `lastName`, `phone`) cuando el dato es nulo y ninguna
  fuente de ese contacto lo pedía. El frontend pinta «no se pidió», nunca un vacío.
### 2.4 Avisos del próximo evento
Un correo por contacto y evento al cruzar `announceAt`, con baja de un clic; base, trabajo y exclusiones en
`…_CRITERIOS.md` §H.

## 3. Endpoints
### 3.1 Panel — evento (`super_admin`; errores `400 VALIDATION`, `404`, `409`) — entrega 1
- GET|POST `/admin/card-show/events` → lista con `stage`, fechas y cifras clave · GET|PATCH `…/events/:id`
  (PATCH parcial con `version`; versión vieja ⇒ `409 CONFLICT`) · evento legado ⇒ `409 CS_EVENT_LEGACY` en toda
  escritura.
- POST `…/events/:id/duplicate` → copia datos, entrada, torneos, premios, reglas, número y precio de mesas y página;
  **sin** fechas, `announceAt`, ventas, contactos, pagos ni gastos.
- PUT `…/events/:id/days` (lista completa) · `409 CS_DAY_IN_USE` si se quita un día con torneos o llegadas.
- POST|PATCH|DELETE `…/events/:id/tournaments[/:tid]` · DELETE solo con 0 inscripciones (`409 CS_ITEM_HAS_TICKETS` ⇒
  `active=false`); `capacity` bajo lo vendido + apartado ⇒ `409 CS_CAPACITY_BELOW_SOLD {sold}`. Un precio nuevo solo
  afecta compras nuevas.
- PUT `…/events/:id/tables` `{count, priceCents}` → crea 1..N; bajar N solo quita mesas libres (`409
  CS_TABLE_IN_USE {numbers[]}`) · PATCH `…/tables/:number` `{contactId?|null, priceCents?, paid?, paidOn?,
  paymentMethod?}`.
- POST|PATCH|DELETE `…/events/:id/sponsorships[/:sid]` `{contactId, label?, amountCents, paid?, paidOn?,
  paymentMethod?, showOnPage?}`.
- POST|PATCH|DELETE `…/events/:id/expenses[/:xid]` `{category, detail, plannedCents, paidCents?, paidOn?}`.
- `paid:true` fija `paidAt` (`paidOn`, default hoy; nunca futuro); `paid:false` lo borra. Cada cambio de dinero deja
  auditoría `card_show.{table|sponsorship|expense}_*` con ids y montos, sin datos personales.
- GET `…/events/:id/summary` → `{stage, kpis, result (§7), checklist[{key, done, blocking}], followUpsDue}`.
  `checklist` se calcula (sede y días, anuncio y venta, entrada, torneos con precio y premios, portada, logos
  faltantes, enlace del mostrador, cortes sin cerrar).
- GET|PUT `/admin/card-show/settings` → `{whatsapp: string|null}` (`^52\d{10}$`; `ConfigSetting`
  `card_show.contact`). Nulo ⇒ ninguna pantalla pinta WhatsApp; queda `contacto@tcghunt.mx`.
- Compatibilidad: `GET /admin/card-show/{leads,players}` y sus CSV dejan de devolver `status`; `?status=` se acepta
  y se ignora. El panel ya no los usa (los sustituye Contactos).
### 3.2 Panel — contactos (`super_admin`) — entrega 1
- GET `/admin/card-show/contacts?type=attendee|merchant|sponsor&eventId&inAll&notices=yes|no&followUp&q&page` →
  `{total, items:[{id, name, brand, types[], email, phone, notAsked[], events[{id, shortName}], notices:
  'yes'|'unsubscribed'|'no_email', followUp?, firstRegisteredAt: string|null}]}`. `firstRegisteredAt` (ISO UTC,
  aditivo, derivado al leer) = la fecha más antigua entre los registros del contacto (`createdAt` de leads y
  preinscripciones, compras cuando existan) y, si no hay otro, el `createdAt` de su alta manual; `null` solo si
  nada la tiene (si la alta manual es anterior a su primer registro, gana el registro: «si no hay otro»). La lista muestra la columna «Registro» (fecha CDMX). `q` busca en `nameNorm`, marca y correo, sin acentos ni
  mayúsculas. Contacto con baja ⇒ correo enmascarado en la lista.
- GET `…/contacts/:id` → ficha: datos, `notAsked[]`, y por evento: compras (solo con `paidAt`: número, fecha, canal, forma de pago,
  total, `status` —si no es `paid`, sufijo: DECISIONES §CARDSHOW-E4—, asistentes con entrada, torneos y llegada), registros viejos (tipo, interés, rifa, preinscripción;
  llegada «sin dato»; cada uno con su fecha `createdAt`, visible en la ficha), mesas, patrocinios, `followUp`, notas `[{text, followUpOn, author, createdAt}]`, e `interestedInNext: LegacyEntry[]` (mismas formas
  `{kind, type, createdAt, …}` que los registros viejos por evento; los de §2.3 fuera de toda ventana; `[]` si no hay,
  nunca boolean). La ficha los pinta en un bloque «Interesado en el próximo Card Show» con la fecha de cada registro.
- POST `/admin/card-show/contacts` `{firstName, lastName?, brand?, email?, phone?, isMerchant?, isSponsor?}` (alta
  manual de vendedor o patrocinador; correo ya existente ⇒ `200` con el contacto existente actualizado) · PATCH
  `…/contacts/:id` (mismos campos).
- POST `…/contacts/:id/notes` `{eventId, text, followUpOn?}` → `201`; `author` = sesión.
- POST `…/contacts/:id/unsubscribe` → baja de avisos desde el panel (idempotente; el panel no puede revertirla).
- GET `…/contacts/export.csv?<mismos filtros>&purpose=notices|vendor_followup|event_logistics|other&purposeNote` ·
  `purpose` obligatorio (`other` exige nota) · auditoría `card_show.contacts_export {purpose, filtros, filas}` sin
  datos personales · `purpose=notices` excluye solo bajas, supresiones y sin correo · neutraliza fórmulas
  (`csv.util.ts`) · 10 descargas/h · columna `fecha_registro` = `firstRegisteredAt` en fecha CDMX `YYYY-MM-DD`
  (vacía si `null`); con `purpose=notices` se **omite** la columna `fecha_registro` (minimización).
### 3.3 Panel — página, ventas y cancelación
- **Entrega 2:** GET|PUT `…/events/:id/page` (borrador, guardado automático) · POST `…/page/publish` · GET
  `…/page/preview?as=before|on_sale|live|after` (misma forma que la pública, desde el borrador) · POST
  `…/events/:id/hero-image` y `…/sponsorships/:sid/logo` (PNG/JPG/WebP ≤ 2 MB, recodificada en servidor; nunca SVG).
- Página = `{sections:[{id, visible, texts}]}`; `id` ∈ `hero|partners|when|entry|tournaments|vendors|faq`, el orden
  es el de la lista; `texts` solo en `hero` (`eyebrow?`, `title`, `titleAccent`, `lede`) y `when` (`howToArrive[]`);
  texto plano con tope de longitud. Lo demás sale del evento. `recapJson` = `{winners:[{tournamentId, place,
  name}]}` (opcional; lo escribe el dueño con permiso del jugador).
- **Entrega 3:** GET `…/events/:id/sales` → por concepto `{priceCents, sold, left|null}` + totales tarjeta/efectivo ·
  GET `…/events/:id/attendees?origin&arrived&tournamentId&q&page` → `{attendee, isMinor, items, origin, paymentMethod,
  arrivals[], order:{number, buyerName}}` (solo boletos `valid`) · `…/attendees/export.csv` (+ `playerId`; exige
  `purpose` como 3.2) · POST `…/orders/:id/resend` (atajo opcional).
- **Entrega 3:** POST `…/events/:id/cancel` `{confirm:<name>}` → `202`. Solo con `ahora < inicio` (`409
  CS_EVENT_STARTED`). Efectos en §5.
- **Entrega 5:** GET `…/events/:id/cuts` → cortes cerrados y efectivo esperado sin cortar por día.
### 3.4 Público
- **Entrega 2 — formas exactas en `API_CONTRACT_CARDSHOW_E2_FORMAS.md` (manda):** GET `/card-show/page` (caché 60 s) ·
  GET `/card-show/header` `{headerTab}` · POST `/card-show/notify` (`202`; 6.ª/h ⇒ `429`) · POST
  `/card-show/notices/unsubscribe?t=` (el GET ya no da de baja) · GET `/card-show/images/:key`. **Nunca** entrega nada
  de un evento sin anunciar, ni montos de mesas, patrocinios o gastos.
- **Entrega 3:** POST `/card-show/orders` · invitado o cuenta · cuerpo estricto `{eventId, clientKey(uuid),
  attendees:[{firstName, lastName, isMinor, guardianConsent?, tournaments:[{tournamentId, playerId?}]}],
  payer:{attendeeIndex}|{firstName, lastName}, phone, email, expectedTotalCents, consent:true, formToken,
  website?}` · 1..`maxPerOrder` asistentes → `201 {orderId, number, accessToken, totalCents, reservedUntil|null,
  clientSecret}`. Mismo `clientKey` y cuerpo ⇒ `200` misma compra; otro cuerpo ⇒ `409 CONFLICT`. Errores: `409
  CS_NOT_ON_SALE`, `409 CS_SOLD_OUT {tournamentId|entry, left}`, `409 CS_TOTAL_CHANGED {totalCents}`, `409
  CS_PLAYER_ALREADY_IN`, `400 PLAYER_ID_REQUIRED`, `400 GUARDIAN_CONSENT_REQUIRED`, `400 CS_PAYER_MINOR`, `400
  CS_TOURNAMENT_ADULTS_ONLY`, `400 PHONE_INVALID`, `429`.
- **Entrega 3:** GET `/card-show/orders/:id` · `X-CS-Order-Token` → `{number, status, totalCents, reservedUntil,
  buyerEmailMasked, tickets:[{attendee, items, code}]}` (los códigos solo con la compra pagada); token malo ⇒ `404`.
- **Entrega 3:** GET `/card-show/tickets/:code` · 30/min por IP → `{event, attendee, isMinor, entry, tournaments[],
  days[], venue, status}`; nunca correo, celular ni Player ID; desconocido ⇒ `404`.
- **Entrega 3:** POST `/card-show/tickets/resend` `{email, formToken}` → siempre `202`; reenvía los boletos de las
  compras pagadas del evento vigente a ese mismo correo; 3/h por buzón.
- **Entrega 6:** GET `/me/card-show/tickets` → boletos de las compras de la cuenta.
- Formularios viejos de visitante y jugador (`POST /card-show/leads` tipo `visitor`, `/card-show/players`,
  `/card-show/registro`): con evento vigente no legado ⇒ `403 REGISTRO_CERRADO`. `merchant|sponsor` siguen igual
  y alimentan Contactos.
### 3.5 Mostrador (`X-Mostrador-Token`, enlace secreto de §CARDSHOW-MOSTRADOR; sin token ⇒ `401 MOSTRADOR_LINK_INVALID`)
El día es el día del evento que corre en su zona horaria (o `?dayId`). Límite 240/min por `sha256(token)`.
- **Entrega 4:** GET `/card-show/mostrador/summary` → `{day, preRegistered, arrivedPre, toArrive, door:{card, cash},
  cashCents}` (boletos pagados; `cashCents` desde la entrega 5).
- **Entrega 4:** GET `…/mostrador/tickets?q=` → máx. 20, primero quien no ha llegado: `{id, attendee, isMinor, items,
  origin:'online'|'door', arrivedAt|null}`. `q` (≥ 2) busca en `nameNorm` **sin acentos ni mayúsculas**, por número
  de compra, código de boleto o Player ID exacto. Nunca devuelve correo ni celular, ni busca por ellos.
- **Entrega 4:** POST `…/mostrador/tickets/:id/arrive` → `200 {arrivedAt}`; repetido ⇒ `200` con la hora original.
- **Entrega 4 — alta en la puerta:** POST `…/mostrador/orders` · mismo cuerpo que `POST /card-show/orders` sin
  `formToken`/`website` (varios asistentes, **un solo pagador**) → `201 {orderId, number, totalCents,
  reservedUntil, payUrl}`. Compra `pending`, `channel='door'`, siempre con `reservedUntil` = +15 min. `payUrl` (solo
  sirve para pagar esa compra) se muestra como **QR**.
- **Entrega 4:** GET `…/mostrador/orders?status=pending` → lista «Pago con tarjeta pendiente» `{orderId, label,
  totalCents, reservedUntil}` (`label` = «Nombre A. + 2 más») · GET `…/mostrador/orders/:id` → `{number, status,
  totalCents}` (consulta cada 3 s) · POST `…/mostrador/orders/:id/cancel` → `cancelled`, libera lugares, cancela el
  PaymentIntent; idempotente.
- Compra `door` pagada ⇒ sus boletos nacen `valid` con llegada del día. Máx. 30 compras `door` pendientes a la vez
  y 20 altas/min (`429`).
- **Entrega 5:** POST `…/mostrador/orders/:id/cash` · GET|POST `…/mostrador/cut` (§6).

## 4. Cupo y apartado (solo donde hay cupo)
- Con `capacity` (torneos; la entrada solo si tiene `entryCapacity`): en la transacción de la compra,
  `pg_advisory_xact_lock` por renglón en orden fijo; ocupados = `reserved` con `reservedUntil > ahora` + `valid`; si
  no cabe ⇒ `CS_SOLD_OUT`. `reservedUntil = ahora + CS_HOLD_MIN` (15). Compra en línea sin renglones con cupo ⇒
  `reservedUntil = null`, sin reloj en pantalla; caduca solo como intento de pago (60 min).
- Reglas de la compra: cada inscripción cuelga de un boleto de la misma compra; un asistente no repite torneo; menor
  en torneo `adults_only` ⇒ `400`; quien paga es un asistente adulto u «otra persona».
- Barrido cada minuto: `pending` vencida ⇒ `expired` (boletos e inscripciones también), PaymentIntent cancelado.

## 5. Cobro, webhook, correos y cancelación (entrega 3)
- PaymentIntent MXN por `totalCents` recalculado en servidor; idempotencia `pi-cs-<orderId>`; `metadata
  {kind:'card_show', orderId}` sin datos personales.
- El webhook existente (firma + `ProcessedStripeEvent`) enruta por `metadata.kind`. `payment_intent.succeeded` ⇒
  verifica monto y moneda; `UPDATE … WHERE status IN ('pending','expired')` ⇒ `paid`, boletos `valid`, congela
  `ivaCents`, da de alta el contacto y encola correos. `payment_failed` ⇒ `failureReason`. `charge.refunded` ⇒
  `refunded`. `charge.dispute.created` ⇒ `disputed`, boletos `cancelled`, alerta interna.
- **Pago tardío** (compra `expired` o `cancelled`): si aún cabe se honra; si no, o si el monto no coincide,
  reembolso automático (`re-cs-<orderId>`) y correo. Sin intervención humana.
- **Correos**: **uno solo, a quien paga**, con el recibo y **todos los boletos con su QR** (uno por asistente; el
  mismo QR sirve para entrada y torneos). En cola con reintento; `emailSentAt` evita duplicados. Sin «IVA».
- **Después de pagar**, la pantalla muestra «Qué sigue»: revisa tu correo (y spam), reenvía a cada quien su boleto,
  enseña el QR en la puerta, y el contacto de ayuda (§3.1 settings).
- **Cancelar evento** (solo antes de `inicio`): `cancelledAt`, cierra venta y pestaña; un trabajo reembolsa cada
  compra `paid` (todas son de tarjeta), en lotes, con reintento exponencial e idempotencia `re-cs-<orderId>`; marca
  `refunded` y avisa por correo. No hay reembolso individual. **Excepción declarada (AUTO):** mesas y patrocinios se
  cobran fuera de la tienda; la respuesta y el panel listan «Por devolver a vendedores y patrocinadores» con montos.

## 6. Efectivo y corte de caja (entrega 5)
Endpoints `…/mostrador/orders/:id/cash` y `…/mostrador/cut`, candados, faltante y aviso de corte sin cerrar:
`…_CRITERIOS.md` §G.

## 7. Resultado del evento (desde la entrega 1; Finanzas completas en la entrega 6)
- **Resultado del evento** = entradas e inscripciones con tarjeta + en efectivo + mesas pagadas + patrocinios
  pagados − gastos pagados − comisión de tarjeta − faltante de corte. Forma `CardShowResult` (en `summary` desde
  la entrega 1): `{ticketsCardCents, ticketsCashCents, tablesCents, sponsorshipsCents, shortfallCents, incomeCents,
  expensesCents, cardFeeCents, cardFeeEstimated, resultCents, keepPer100: number|null, plannedUnpaidCents}`.
  `incomeCents` = los cuatro ingresos − `shortfallCents`; `resultCents` = `incomeCents − expensesCents −
  cardFeeCents`; `keepPer100` = ⌊`resultCents`·100 / `incomeCents`⌋ (nulo sin ingresos); `plannedUnpaidCents`
  (gastos planeados sin pagar y premios planeados sin gasto) es informativo y no resta.
- Fechas, comisión, IVA, vista por mes, P&L general y Ventas: `…_CRITERIOS.md` §F.

## 8. Entregas, pantallas, regla AUTO, preguntas al dueño, finanzas y criterios
En `API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md` (§A entregas · §B pantallas · §C AUTO · §D fuera de alcance y
preguntas · §E criterios · §F finanzas · §G efectivo y corte · §H avisos). Las etiquetas «Entrega N» de este documento remiten a su §A.
