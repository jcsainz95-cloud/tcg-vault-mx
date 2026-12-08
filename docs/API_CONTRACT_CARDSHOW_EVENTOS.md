# API_CONTRACT — §CARDSHOW-EVENTOS (Card Show por eventos, con cobro)

Fuente: `HECHOS.md` filas 2026-12-07 (pedido, «los estados», respuestas P1-P6). Diseño de origen:
`docs/specs/CARDSHOW_EVENTOS_PROPUESTA.md`. Dinero ⇒ **gates `qa` + `seguridad-lead` en cada entrega**.
Regla de conflicto: PROJECT.md > este contrato > código. Convenciones generales: `API_CONTRACT.md`.

## 0. Decisiones cerradas (dueño)
- **Todo se paga**: entrada y torneos. No hay registro gratis ni doble opt-in en el flujo del evento.
- **Sin devoluciones**; si el evento se cancela, **reembolso total automático**.
- Comprador: nombre, apellido, **celular** y correo. **Cada asistente**: nombre, apellido y **correo**; a cada uno le
  llega su boleto. El celular solo se pide al comprador.
- Sin boleto en la puerta: tarjeta (F1, QR a la misma compra) y efectivo en mostrador (**F2**, fuera de este contrato).
- La columna y el filtro «Estado» salen de **todas** las listas del panel (leads incl. vendedores/patrocinadores, y
  preinscritos). Los sustituyen **Pago** y **Llegó** en la lista de asistentes.
- **La pestaña es automática**: visible desde `announceAt` hasta el fin del último día; sin interruptor manual
  (`announceAt` nulo ⇒ apagada). El «Modo Card Show» actual sigue siendo solo el mostrador del día del evento.
- **Apartado de 15 min solo en renglones con cupo** (`CS_HOLD_MIN`, §3).

## 1. Esquema (migraciones **aditivas**; nada se borra ni se rellena)
Dinero `Int` centavos MXN. Precio mínimo de cualquier renglón: `1000` (MX$10; mínimo de cobro con tarjeta).
- `CardShowEvent`: `id`, `slug` único, `name`, `venueName`, `venueArea`, `timezone` (default `America/Mexico_City`),
  `status` `draft|published`, `announceAt?`, `salesOpenAt?`, `salesCloseAt?`, `cancelledAt?`,
  `privacyVersion`, `createdAt`, `updatedAt`.
- `CardShowEventDay`: `id`, `eventId`, `date` (único por evento), `opensAt`, `closesAt` (HH:mm locales).
- `CardShowTicketType` (entrada): `id`, `eventId`, `dayId?` (nulo = todos los días), `name`, `priceCents ≥ 1000`,
  `capacity?` (**nulo = sin límite**), `active`, `sortOrder`.
- `CardShowTournament`: `id`, `eventId`, `dayId`, `game` (texto; lista sugerida en frontend, sin enum), `name`,
  `format?`, `startsAt`, `endsAt?`, `priceCents ≥ 1000`, `capacity?`, `requiresPlayerId`, `includesEntry`,
  `prizesText?`, `active`, `sortOrder`.
- `CardShowTicketOrder`: `id`, `number` único (`CS-000001`, secuencia), `eventId`, `userId?`, `buyerFirstName`,
  `buyerLastName`, `buyerPhone` (10 dígitos MX), `buyerEmail`, `mailboxHmac`, `totalCents`, `status`
  `pending|paid|expired|refunded|disputed`, `reservedUntil`, `stripePaymentIntentId?` único, `paidAt?`,
  `failureReason?`, `refundId?`, `refundedAt?`, `channel` `online` (F2 añade `door`), `consentAt`, `privacyVersion`,
  `clientKey` único, `accessTokenHash`, `createdAt`, `updatedAt`.
- `CardShowTicket`: `id`, `orderId`, `eventId`, `ticketTypeId?` | `tournamentId?` (**CHECK: exactamente uno**),
  `firstName`, `lastName`, `email`, `playerId?` (solo dígitos), `isMinor`, `guardianConsentAt?` (⇔ `isMinor`),
  `unitPriceCents` (congelado), `status` `reserved|valid|checked_in|expired|refunded|cancelled`, `codeHash` único,
  `checkedInAt?`, `emailSentAt?`. Índice único parcial `(tournamentId, playerId)` sobre
  `reserved|valid|checked_in`. Índices: `(ticketTypeId,status)`, `(tournamentId,status)`, `(orderId)`.
- Existentes: `CardShowLead` y `CardShowPlayerSignup` **no cambian** (historia 2026-12 + vendedores/patrocinadores).
  Su `status` se conserva en la base y deja de mostrarse.

## 2. Endpoints
### Panel (`super_admin`; errores `400 VALIDATION`, `404`, `409`)
- GET|POST `/admin/card-show/events` · GET|PATCH `/admin/card-show/events/:id` → evento con `days`, `ticketTypes`,
  `tournaments` y por renglón `{sold, held, left|null}`.
- POST `…/events/:id/duplicate` → copia días (sin fecha), entradas y torneos; `status=draft`, `announceAt=null`.
- POST `…/events/:id/publish` · `409 CS_EVENT_INCOMPLETE` si falta día, sede o al menos un renglón activo.
- PUT `…/events/:id/days` (lista completa) · `409 CS_DAY_IN_USE` si se quita un día con boletos.
- POST|PATCH|DELETE `…/events/:id/ticket-types[/:tid]` · `…/tournaments[/:tid]` · DELETE solo con 0 boletos
  (`409 CS_ITEM_HAS_TICKETS` ⇒ usar `active=false`); `capacity` < vendidos+apartados ⇒ `409 CS_CAPACITY_BELOW_SOLD
  {sold}`. Cambiar `priceCents` solo afecta compras nuevas.
- GET `…/events/:id/sales` → por renglón `{sold, paidCents, arrived, left|null}` + totales.
- GET `…/events/:id/attendees?q&itemId&arrived&page` → `{number, attendee, email, item, paid:true, arrivedAt|null,
  buyer:{name,phone,email}}` (solo boletos `valid|checked_in`) · GET `…/attendees/export.csv` (mismas columnas +
  `playerId`; neutraliza fórmulas como `csv.util.ts`).
- **Entrega 2:** POST `…/events/:id/cancel` · body `{confirm:<slug>}` → `202`; encola el reembolso total (§4).
- Listas viejas: `GET /admin/card-show/{leads,players}` y sus CSV **dejan de devolver `status`**; el parámetro
  `status` se acepta y se ignora (compatibilidad).

### Público
- GET `/card-show/events/current` · caché 60 s → `{event:null}` o `{event:{slug,name,venue…,days[],ticketTypes[],
  tournaments[],onSale}}` con `priceCents` y `left` (`null` = sin límite; con cupo, número exacto solo si ≤ 10, si
  no `"available"`). Solo si `published`, `announceAt ≤ now ≤ fin del último día`, sin `cancelledAt`.
  **Nunca** entrega nada de un evento no anunciado.
- POST `/card-show/orders` · invitado o cuenta · body estricto `{eventId, clientKey(uuid), buyer:{firstName,lastName,
  phone,email}, tickets:[{itemType:'entry'|'tournament', itemId, firstName, lastName, email, playerId?, isMinor,
  guardianConsent?}], expectedTotalCents, consent:true, formToken, website?}` · 1..10 boletos →
  `201 {orderId, number, accessToken, totalCents, reservedUntil, clientSecret}`. Repetir `clientKey` con el mismo
  cuerpo ⇒ `200` misma compra; con otro cuerpo ⇒ `409 CONFLICT`. Errores: `409 CS_NOT_ON_SALE`, `409 CS_SOLD_OUT
  {itemId,left}`, `409 CS_TOTAL_CHANGED {totalCents}`, `409 CS_PLAYER_ALREADY_IN`, `400 PLAYER_ID_REQUIRED`,
  `400 GUARDIAN_CONSENT_REQUIRED`, `400 PHONE_INVALID`, `429`.
- GET `/card-show/orders/:id` · cabecera `X-CS-Order-Token` → `{number,status,totalCents,reservedUntil,tickets:[{item,
  attendee,status}]}`; token malo ⇒ `404`.
- GET `/card-show/tickets/:code` · público, 30/min por IP → `{event, item, attendee:'Nombre A.', status}`; nunca
  correo, celular ni Player ID; código desconocido ⇒ `404`.
- Formularios viejos de visitante y jugador (`POST /card-show/leads` tipo `visitor`, `/card-show/players`,
  `/card-show/registro`): con un evento nuevo `published` responden `403 REGISTRO_CERRADO`. `merchant|sponsor`
  siguen igual.

### Mostrador (`X-Mostrador-Token`, como §CARDSHOW-MOSTRADOR) — entrega 3
- GET `/card-show/mostrador/tickets?q=` (nombre, apellido, correo, celular del comprador, Player ID, `number` o
  código) → máx. 20 `{id, attendee, item, paid:true, arrivedAt|null}`.
- POST `/card-show/mostrador/tickets/:id/arrive` → `200 {arrivedAt}`; repetido ⇒ `200` con la hora original.

## 3. Apartado de lugar (solo donde hay cupo)
- El apartado existe para que dos personas no paguen el último lugar de un torneo. **Aplica solo a renglones con
  `capacity`** (torneos con cupo; la entrada solo si el dueño le puso cupo). **Entrada sin cupo: no se aparta nada**,
  no hay candado ni límite de tiempo visible; la compra solo caduca como intento de pago.
- Con cupo: en la transacción de `POST /orders`, `pg_advisory_xact_lock` por renglón (orden fijo por id), cuenta
  `reserved` con `reservedUntil > now` + `valid` + `checked_in`; si no cabe ⇒ `CS_SOLD_OUT`. `reservedUntil = now +
  CS_HOLD_MIN` (15). El frontend muestra el reloj solo si la compra incluye algún renglón con cupo.
- Barrido cada minuto: `pending` con `reservedUntil < now` ⇒ `expired`, boletos `expired`, PaymentIntent cancelado.

## 4. Cobro, webhook y reembolso (entrega 2)
- PaymentIntent MXN por `totalCents` **recalculado en servidor**; clave de idempotencia `pi-cs-<orderId>`;
  `metadata {kind:'card_show', orderId}` (sin PII).
- El webhook de Stripe existente (`payments/webhooks.controller.ts`, firma + `ProcessedStripeEvent`) enruta por
  `metadata.kind`: `payment_intent.succeeded` ⇒ verifica monto y moneda; `UPDATE … WHERE status IN
  ('pending','expired')` ⇒ `paid`; boletos ⇒ `valid`; encola correos. `payment_failed` ⇒ `failureReason`.
  `charge.refunded` ⇒ `refunded`. `charge.dispute.created` ⇒ `disputed`, boletos `cancelled`, alerta interna.
- **Pago tardío** (compra `expired`): con lugar ⇒ se honra; sin lugar o monto distinto ⇒ reembolso automático
  (`re-cs-<orderId>`) y correo al comprador. Sin intervención humana.
- **Correos**: al comprador, recibo con total y lista; a **cada correo de asistente distinto**, sus boletos con QR.
  Buzón dado de baja o suprimido ⇒ ese boleto va al comprador. Sin precios de terceros; sin mencionar IVA.
  Reintento con cola; `emailSentAt` evita duplicados.
- **Cancelar evento**: `cancelledAt`, cierra venta y pestaña, y un trabajo reembolsa cada compra `paid` (lotes,
  reintento exponencial, idempotente por `re-cs-<orderId>`), marca `refunded` y avisa por correo. No existe
  reembolso individual en F1.
- Los ingresos de boletos **no** entran en Ventas/Finanzas de la tienda en F1 (se ven en `…/sales`); F2 los integra.

## 5. Frontend
- Panel `/admin/card-show`: pestañas Eventos · Datos · Entradas · Torneos · Ventas y asistentes · Mostrador ·
  «Evento 2026-12» (listas viejas **sin** columna ni filtro «Estado»).
- `/card-show`: fecha, sede, entradas, torneos, precios, lugares, `.ics`, JSON-LD y respuestas con precio salen de
  `events/current`; `content/card-show.ts` conserva solo texto editorial. Sin evento: resumen + sin JSON-LD de
  evento; la página sigue indexable. `/card-show/comprar`, `/card-show/boleto/[code]`, mostrador: `noindex`, fuera
  del sitemap.
- `StorefrontHeader`: entrada «Card Show» → `/card-show` solo si `events/current` trae evento; franja en el home.
- Precios con el formateador de la tienda; nunca «IVA», nunca «gratis».

## 6. Criterios de aceptación
**Entrega 1 — modelo, panel y limpieza (sin cobro)**
- CSE-1 [B] Migración solo aditiva; aplica sobre copia de producción sin tocar filas existentes.
- CSE-2 [B] Crear, editar, duplicar y publicar evento; `publish` incompleto ⇒ `409 CS_EVENT_INCOMPLETE`.
- CSE-3 [B] `priceCents` no entero, < 1000 o ausente ⇒ `400`; `capacity` 0 o negativa ⇒ `400`; nula = sin límite.
- CSE-4 [B] Todas las rutas del panel: sin sesión `401`, `admin`/`staff`/`supplier`/cliente `403`.
- CSE-5 [B] DELETE de renglón con boletos ⇒ `409`; bajar cupo bajo lo vendido ⇒ `409` con `sold`.
- CSE-6 [B] `events/current` devuelve `{event:null}` para `draft`, `announceAt` futuro o nulo, evento
  terminado o cancelado; prueba con reloj inyectado en cada borde.
- CSE-7 [B] Listas y CSV viejos ya no traen `status`; `?status=` no falla.
- CSE-8 [F] Panel: un evento completo (2 días, 2 entradas, 3 torneos) se captura sin recargar; montos en pesos en
  pantalla, centavos en la petición.
- CSE-9 [F] Ninguna lista del panel de Card Show muestra columna o filtro «Estado» (incl. vendedores/patrocinadores).
- CSE-10 [F] «Duplicar» deja fechas vacías y obliga a capturarlas antes de publicar.
- CSE-11 [QA] Recorrido real del panel en escritorio y celular; textos ES/EN sin claves crudas.
- CSE-12 [SEG] Un evento no anunciado no aparece en ninguna respuesta pública, HTML, sitemap ni `.ics`.
- CSE-13 [SEG] Validación estricta (propiedades extra ⇒ `400`); textos del panel no se pintan como HTML.

**Entrega 2 — compra, cobro, boletos y reembolso**
- CSE-14 [B] El total se calcula en servidor; `expectedTotalCents` distinto ⇒ `409 CS_TOTAL_CHANGED`; ningún campo
  de precio del cliente se usa.
- CSE-15 [B] Mismo `clientKey` + mismo cuerpo, 2 veces en paralelo ⇒ 1 compra y 1 PaymentIntent.
- CSE-16 [B] Cupo 1, 20 compras simultáneas ⇒ exactamente 1 `201` y 19 `CS_SOLD_OUT`.
- CSE-17 [B] Entrada sin `capacity`: 50 compras simultáneas ⇒ 50 `201`, sin candado ni `CS_SOLD_OUT`.
- CSE-18 [B] Apartado vencido libera el lugar en ≤ 2 min y cancela el PaymentIntent.
- CSE-19 [B] Mismo evento de Stripe entregado 3 veces ⇒ 1 cambio de estado, 1 juego de correos.
- CSE-20 [B] Monto o moneda del PaymentIntent ≠ compra ⇒ no emite boletos, reembolsa y alerta.
- CSE-21 [B] Pago tardío con lugar ⇒ `paid`; sin lugar ⇒ reembolso automático y correo.
- CSE-22 [B] Comprador sin apellido, celular o correo ⇒ `400`; asistente sin nombre, apellido o correo ⇒ `400`.
- CSE-23 [B] Torneo con `requiresPlayerId` sin Player ID ⇒ `400`; mismo Player ID dos veces en el torneo ⇒ `409`.
- CSE-24 [B] `isMinor` sin `guardianConsent` ⇒ `400`.
- CSE-25 [B] 3 asistentes con 3 correos ⇒ 1 recibo + 3 correos de boleto, cada uno solo con lo suyo; 2 asistentes
  con el mismo correo ⇒ 1 correo con ambos.
- CSE-26 [B] Asistente con buzón suprimido ⇒ su boleto llega al comprador.
- CSE-27 [B] Cancelar evento con N compras pagadas ⇒ N reembolsos, 0 duplicados aunque el trabajo se reinicie a
  la mitad; un fallo de Stripe se reintenta solo.
- CSE-28 [B] `charge.refunded` y `charge.dispute.created` dejan los boletos sin validez.
- CSE-29 [B] Formularios viejos de visitante/jugador ⇒ `403 REGISTRO_CERRADO` con evento nuevo publicado.
- CSE-30 [F] Compra de 1 entrada + 1 torneo para 2 personas completa con tarjeta de prueba; el reloj de apartado
  aparece solo si hay un renglón con cupo.
- CSE-31 [F] Agotado, total cambiado y pago rechazado muestran mensaje claro y dejan reintentar sin recapturar.
- CSE-32 [F] Ningún texto dice «IVA», «gratis» ni «confirma tu correo».
- CSE-33 [QA] Compra real de punta a punta en modo prueba de Stripe: correos recibidos, QR abre el boleto.
- CSE-34 [QA] Doble clic en pagar y recarga a media compra ⇒ 1 cobro.
- CSE-35 [SEG] `GET /orders/:id` sin token o con el de otra compra ⇒ `404`; ids no enumerables.
- CSE-36 [SEG] El código del boleto solo existe como hash en base; no aparece en logs ni en `metadata` de Stripe.
- CSE-37 [SEG] Límites por IP y global en `POST /orders`; 10 boletos máx.; honeypot y `formToken` vigentes.
- CSE-38 [SEG] Webhook sin firma válida ⇒ rechazo; un evento `kind=card_show` nunca toca pedidos de la tienda ni
  al revés.

**Entrega 3 — página, pestaña y mostrador**
- CSE-39 [F] `/card-show` pinta fecha, sede, precios y torneos del evento; cambiar un precio en el panel se ve en
  ≤ 2 min sin desplegar.
- CSE-40 [F] La entrada «Card Show» del encabezado y la franja del home aparecen solo con evento anunciado y
  desaparecen solas al terminar o cancelar; no hay interruptor para ello en el panel.
- CSE-41 [F] JSON-LD de evento solo con evento anunciado; páginas de compra, boleto y mostrador con `noindex`.
- CSE-42 [B] Búsqueda de mostrador por apellido, correo, celular, Player ID, número y código; token inválido `401`.
- CSE-43 [B] «Llegó» desde 2 dispositivos a la vez ⇒ 1 marca, misma hora en ambas respuestas.
- CSE-44 [QA] Recorrido en tablet y celular: escanear QR impreso ⇒ compra; escanear boleto ⇒ «Llegó».
- CSE-45 [SEG] La página pública del boleto y el mostrador no exponen correo ni celular; el mostrador nunca
  devuelve boletos sin pagar como válidos.

## 7. Regla AUTO
Anuncio y cierre por fecha (calculado al leer); barrido de apartados cada minuto; correos y reembolsos en cola con
reintento; pago dudoso ⇒ reembolso automático, no lista de pendientes; más días, juegos o eventos = filas, sin
código. **Excepción declarada:** nombre, fechas, precios y cupos los captura el dueño (~10 min con «Duplicar»).

## 8. Fuera de F1
Efectivo en mostrador y corte diario · lista de espera · lector QR integrado · boletos en Finanzas · «Mis boletos»
· cambio de titular · códigos de descuento · envío de inscritos al organizador.
