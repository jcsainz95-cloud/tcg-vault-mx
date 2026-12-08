# Card Show por eventos, con cobro de entrada y torneos — PROPUESTA

Estado: **SUSTITUIDA** (2026-12-07) por `docs/API_CONTRACT_CARDSHOW_EVENTOS.md`, que manda. El dueño respondió
(HECHOS 2026-12-07): todo se paga, sin registro gratis ni doble opt-in; sin devoluciones salvo cancelación; puerta
con tarjeta y efectivo (F2); celular solo del comprador y correo de cada asistente; «Estado» fuera de todas las
listas; pestaña automática por fecha; apartado de 15 min solo con cupo. Lo de abajo queda como razonamiento de
origen; donde contradiga al contrato (lo gratis, P1-P5, `paymentMode`), no vale.
Origen: `HECHOS.md` fila 2026-12-07 «Card Show (próximo evento)…». Dinero ⇒ gates `qa` + `seguridad-lead`.

## 1. Qué hay hoy (medido)
- Un solo evento escrito a mano: `frontend/src/content/card-show.ts:92-310`; caducidad del mostrador fija
  (`card-show.constants.ts:174`), cupo por entorno (`:25`), días `sat|sun` como enum (`schema.prisma:3773`).
- Tablas `CardShowLead` y `CardShowPlayerSignup` (`schema.prisma:3801,3839`): **sin apellido**, un solo campo de
  nombre; teléfono **prohibido** para visitantes (`:3805`); sin dinero («PII · SIN DINERO», `:3745`).
- «Modo Card Show» = enlace secreto del mostrador + registro por QR (HECHOS #175/#176; `ConfigSetting`
  `card_show.mostrador`, `card-show.constants.ts:172`). No tiene relación con el home.
- La tienda cobra con Stripe: reserva con caducidad de 60 min (`orders/reservation.ts:26`), candado por cliente
  (`:127-133`), clave de idempotencia derivada en servidor `pi-order-<id>` (`h2-idempotency-key.spec.ts:25`),
  webhook con firma y `ProcessedStripeEvent` (`payments.service.ts:190-250`).
- `OrderItem.inventoryItemId` es obligatorio (`schema.prisma:1827`): un pedido de la tienda siempre es una pieza
  física con envío. Un boleto no cabe ahí sin tocar pedidos, envíos y reportes.
- «Estado» = filtro y columna del panel (`CardShowAdminView.tsx:259-265,310,407,455`) sobre `status`
  (`schema.prisma:3756,3779`). No hay campo de estado de la República en ningún formulario (Grep: 0).

## 2. Decisiones de diseño que recomiendo
1. **Evento como dato.** El dueño define el evento en el panel; la página, el calendario `.ics`, los datos para
   Google y las preguntas frecuentes con precio se **derivan** de ahí. En código solo queda el texto editorial.
2. **Compra de boletos separada y ligera**, no el carrito de la tienda: mismo Stripe, mismo webhook, mismas reglas
   de dinero, pero tablas propias. Motivo: §1 (pieza física obligatoria, envío, bóveda, reportes de venta de cartas).
   En F1 un boleto no se mezcla con cartas en el mismo pago.
3. **Sin cuenta obligatoria** (HECHOS 2026-12-04: «que no tenga que hacerles usuarios»). Si hay sesión, la compra se
   liga a la cuenta.
4. **Lo gratis usa el mismo camino**: total MX$0 ⇒ sin Stripe, boleto emitido al momento. Un solo flujo, un solo
   listado de asistentes, un solo mostrador.
5. **Anuncio por fecha, no por botón** (regla AUTO): ver §5.
6. **«Los estados» se quitan** (dueño 2026-12-07, HECHOS: es el `status` pendiente/confirmado del doble opt-in y
   su columna y filtro «Estado» en el panel). Salen la columna y el filtro de las dos listas
   (`CardShowAdminView.tsx:259,310,407,455`). Los sustituye lo que sí significa algo: **Pago** (Pagado / Gratis /
   Sin pagar) y **Llegó** (sí/no, con hora), como columnas y filtros. Las tablas nuevas no tienen estado
   «pendiente de confirmar»; la columna `status` vieja se conserva en la base sin mostrarse (aditivo, sin borrar).
   Con pago, pagar ya prueba la intención y no hay correo de confirmación. Para lo **gratis** decide el dueño (P1):
   quitar la confirmación exige que seguridad-lead reevalúe CM-S2 (hoy condiciona el correo a supresión o doble
   opt-in); las bajas y «No fui yo» se respetan en ambos casos.

## 3. Modelo de datos (todo aditivo; nada se borra ni se rellena)
| Tabla nueva | Campos clave |
|---|---|
| `CardShowEvent` | `slug`, `name`, `venueName`, `venueArea`, `timezone`, `announceAt`, `salesOpenAt`, `salesCloseAt`, `cancelledAt`, `refundPolicy`, `privacyVersion`, `status` (`draft｜published`) |
| `CardShowEventDay` | `eventId`, `date`, `opensAt`, `closesAt` (cualquier número de días; sustituye a `sat｜sun`) |
| `CardShowTicketType` | `eventId`, `dayId?` (vacío = todos los días), `name`, `priceCents` (0 = gratis), `capacity?`, `active`, `sortOrder` |
| `CardShowTournament` | `eventId`, `dayId`, `game` (texto de una lista sugerida: un juego nuevo no pide migración), `name`, `format`, `startsAt`, `endsAt`, `priceCents`, `capacity?`, `requiresPlayerId`, `includesEntry`, `paymentMode` (`online｜door｜external`), `externalUrl?`, `prizesText?`, `active` |
| `CardShowTicketOrder` | `number` (CS-000001), `eventId`, `userId?`, comprador: `firstName`, `lastName`, `phone`, `email`, `mailboxHmac`; `totalCents`, `status` (`pending｜paid｜expired｜cancelled｜refunded`), `reservedUntil`, `stripePaymentIntentId` único, `paidAt`, `channel` (`online｜door`), `doorMethod?`, `failureReason?`, `consentAt`, `privacyVersion`, `marketingOptIn`, `clientKey` único |
| `CardShowTicket` | `orderId`, **uno de** `ticketTypeId｜tournamentId` (CHECK), asistente: `firstName`, `lastName`, `playerId?`, `isMinor`, `guardianName?`, `guardianConsentAt?`; `unitPriceCents` congelado, `status` (`reserved｜valid｜checked_in｜cancelled｜refunded｜expired`), `codeHash` único, `checkedInAt?` |

- **Lo existente convive**: `CardShowLead` y `CardShowPlayerSignup` quedan como historia del evento 2026-12 (lectura
  y exportación). Solo se les añade `eventId?` (nulo en lo viejo) y, para vendedores/patrocinadores que siguen usando
  `CardShowLead`, `lastName?`. No se migran filas viejas a boletos: no pagaron ni dieron apellido/celular.
- Montos `Int` en centavos MXN. Cambiar un precio afecta solo a compras nuevas (el boleto guarda el suyo).
- Bajar un cupo por debajo de lo vendido ⇒ rechazado con el número vendido.

## 4. Compra, cupo y entrada
**Datos obligatorios** (pedido del dueño): nombre, **apellido**, **celular** (10 dígitos MX, `phone.util.ts`) y
**correo** del comprador, en línea, por QR y en mostrador. Cambia la regla vigente «teléfono prohibido en
visitantes» ⇒ versión nueva del aviso de privacidad antes de publicar (ata con CM-S5, `docs/STATUS.md:45`).
**Menores** (regla vigente `isMinor ⇔ guardianConsentAt`): el celular y el correo son del tutor; casilla de tutor.

**Flujo en línea**
1. La página lista entradas y torneos con precio y lugares libres (del servidor).
2. El comprador arma una compra: N entradas + torneos, cada uno con el nombre y apellido de quien asiste (y Player ID
   si el torneo lo exige). Un torneo con `includesEntry` no pide entrada aparte.
3. `POST` crea la compra `pending` y **aparta los lugares 15 min**: dentro de una transacción con
   `pg_advisory_xact_lock` por entrada/torneo se cuenta `reserved vigente + valid + checked_in` contra `capacity`;
   si no cabe ⇒ 409 con lo que queda. Misma ceremonia que `orders/reservation.ts`.
4. Stripe PaymentIntent con monto **calculado en servidor**, clave `pi-cs-<orderId>` y `metadata.kind=card_show`.
5. El webhook existente enruta por `metadata.kind`; verifica monto y moneda contra la compra; marca `paid`, pasa los
   boletos a `valid` y manda **un** correo con un QR por boleto. Idempotente por `event.id` y por `UPDATE … WHERE
   status='pending'`.
6. **Pago que llega tarde** (apartado ya vencido): si aún hay lugar se honra; si no, **reembolso automático** con
   reintento y correo al comprador. Nadie tiene que revisar una lista.
7. Barrido cada minuto: compras `pending` vencidas ⇒ `expired`, lugares libres. Pago fallido ⇒ motivo guardado y
   correo de «inténtalo de nuevo» con los mismos topes de §PEDIDOS-FALLIDOS (#177).

**Boleto**: código aleatorio de 128 bits; en base solo su hash. El QR abre una página `noindex` que muestra
«Pagado · Juan P. · Torneo X» sin celular ni correo.

**Mostrador** (el enlace secreto actual): buscar por nombre, apellido, celular, correo, Player ID o código;
cada resultado dice **Pagado / Gratis / Sin pagar**; «Llegó» es un `UPDATE … WHERE status='valid'` (dos tabletas no
lo marcan doble). Leer el QR con la cámara del celular abre el boleto en el mostrador (F1); lector integrado en F2.

**Sin boleto en la puerta**: F1, el QR impreso lleva a la misma compra y pagan con tarjeta en su celular (cero
trabajo nuevo, cero efectivo en el sistema). F2, si el dueño lo pide (P4): «Cobrado en efectivo» en mostrador, con
monto del servidor, registro por dispositivo y **corte del día enviado solo** al cierre. Riesgo a decidir por
seguridad-lead: el enlace del mostrador es compartido, así que el efectivo solo se concilia con el corte.

**Devoluciones**: política por evento (P3). Cancelar el evento desde el panel ⇒ reembolso total automático de todas
las compras, por lotes y con reintento. Reembolso individual = atajo opcional del panel.

**Fiscal**: precio final, sin mencionar IVA (HECHOS, regla de marca). Cómo factura hoy la tienda: **NO MEDIDO**; el
boleto seguiría la misma regla que un pedido. **Correo**: el boleto es transaccional (no pide confirmar correo);
novedades solo con casilla aparte sin marcar y respetando bajas y supresión (CM-S2). Lo gratis conserva el
anti-abuso actual (token de formulario, límites por IP y por buzón).

## 5. Pestaña en la tienda y anuncio
- `GET /card-show/events/current` (público, caché 60 s): devuelve el evento **solo si** `status=published` y
  `announceAt ≤ ahora ≤ fin del último día`. Antes de `announceAt` el servidor no entrega nada del evento (secreto
  hasta el anuncio). `StorefrontHeader.tsx` pinta la entrada «Card Show» y una franja en el home cuando hay evento.
- **Se enciende y se apaga sola** por fecha. El interruptor actual pasa a llamarse **«Modo mostrador»** y sigue
  siendo del día del evento; propongo que también se encienda solo en los días del evento, con apagado manual.
- **SEO**: `/card-show` se queda indexada todo el año (hoy `layout.tsx:81`); sin evento anunciado muestra el
  resumen y «Avísame del próximo» y **no** emite datos de evento para Google; con evento, emite fecha, sede y
  precios reales. Compra, boleto, mostrador y registro: siempre `noindex` y fuera del sitemap.

## 6. Panel «Card Show»
1. **Eventos**: lista, «Nuevo» y «Duplicar el anterior».
2. **Datos**: nombre, sede, días y horarios, fecha de anuncio, apertura y cierre de venta, devoluciones.
3. **Entradas**: nombre, día o pase completo, precio, cupo, activa.
4. **Torneos**: juego, día, hora, formato, precio, cupo, ¿Player ID?, ¿incluye entrada?, cobro en línea / en sitio /
   inscripción externa (caso bracket3.net), premios.
5. **Ventas y asistentes**: vendido y cobrado, lugares libres, llegadas, búsqueda, CSV (con lista por torneo y
   Player ID para el organizador), reembolso.
6. **Mostrador**: enlace y QR (lo de hoy). Las listas viejas quedan en una pestaña «Evento 2026-12».

## 7. Regla AUTO
- (a) Disparo: anuncio y cierre por fecha (calculado al leer); barrido de apartados cada minuto; reembolsos por
  cancelación como trabajo en cola; corte del día al cerrar cada jornada.
- (b) Reintento: webhook de Stripe reintenta solo; correos y reembolsos con cola y reintento exponencial.
- (c) Dudoso: pago sin compra que coincida o con monto distinto ⇒ no emite boleto, reembolso automático y alerta.
- (d) Crecimiento: más días, juegos, torneos o eventos = filas nuevas, sin código ni migración.
- **Excepción declarada**: nombre, fechas, precios y cupos los captura el dueño (decisión de negocio; ~10 min por
  evento con «Duplicar»).

## 8. Candados de dinero y seguridad
Centavos enteros; precio y total solo del servidor (el cliente manda ids y cantidades); clave de idempotencia de la
compra (`clientKey`) y del cobro (`pi-cs-<id>`); firma del webhook + `ProcessedStripeEvent`; verificación de monto;
candado de cupo por renglón; tope de boletos por compra (propuesta: 10) y límites por IP; códigos solo como hash;
rutas del panel solo super admin; PII fuera de logs y de `metadata` de Stripe; borrado automático de datos de
asistentes 12 meses después del evento (propuesta). Gates obligatorios: `qa` + `seguridad-lead` en cada entrega.

## 9. Plan por fases
| Fase | Qué entra | Tamaño |
|---|---|---|
| **F1 — vender** | Tablas de §3; panel Eventos/Datos/Entradas/Torneos/Ventas; página pública desde datos; compra sin cuenta con Stripe, apartado 15 min, correo con QR; mostrador con Pagado/Llegó; pestaña en la tienda por fecha; apellido+celular+correo obligatorios; aviso de privacidad nuevo | **Grande**: 3 entregas (modelo+panel · compra+webhook · página+pestaña+mostrador), cada una con gates |
| **F2 — operar** | Efectivo en puerta + corte; reembolso por cancelación y política; lista de espera; lector QR integrado; ingresos de boletos en Finanzas; «Mis boletos» con cuenta | Mediano: 2 entregas |
| **F3 — crecer** | Envío automático de inscritos al organizador; códigos de descuento en boletos; cambio de titular | Chico-mediano |
Si P3 = A, el reembolso automático por cancelación sube a F1 (si no, cancelar obligaría a reembolsar a mano).

## 10. Preguntas para el dueño
- **P1 Registros gratis: ¿siguen confirmando su correo?** A: no; el registro vale al momento y recibe un solo
  correo con su boleto y un enlace «No fui yo». B: sí, solo en torneos gratis con cupo, para que nadie aparte
  lugares con correos falsos. **Recomiendo A** (los lugares gratis se protegen con tope por celular y correo).
- **P2 La pestaña del home.** A: se enciende sola en la fecha de anuncio que pongas en el evento y se apaga al
  terminar; el interruptor de hoy se llama «Modo mostrador» y es solo del día del evento. B: un solo interruptor
  manual «Modo Card Show» para las dos cosas. **Recomiendo A.**
- **P3 Devoluciones.** A: sin devolución; si cancelamos el evento, reembolso total automático. B: devolución a
  quien la pida hasta 7 días antes. **Recomiendo A.**
- **P4 Quien llega sin boleto.** A: solo tarjeta, escaneando el QR y pagando en su celular. B: tarjeta y también
  efectivo, registrado en el mostrador con corte diario automático (llega en la fase 2). **Recomiendo B.**
- **P5 Varios asistentes en una compra.** A: celular y correo solo de quien compra; de los demás, nombre y apellido.
  B: celular y correo de cada asistente. **Recomiendo A** (menos fricción y menos datos de menores).
