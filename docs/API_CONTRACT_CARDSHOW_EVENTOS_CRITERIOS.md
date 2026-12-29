# §CARDSHOW-EVENTOS — entregas, pantallas, efectivo, finanzas y criterios de aceptación

Complemento de `API_CONTRACT_CARDSHOW_EVENTOS.md` (modelo y endpoints; aquí «§n» numérico remite a él).
Criterios `CSE-<entrega>.<n>`: [B] backend, [F] frontend, [QA], [SEG]. **Cada entrega exige veredicto de `qa` y de
`seguridad-lead` antes de publicarse**; mientras miden, nadie construye encima.

## A. Entregas (cada una publicable sola)
1. **Módulo y contactos, sin cobro.** Migración completa de §1; panel de eventos (crear, duplicar, editar, días,
   entrada, torneos y premios, mesas, patrocinios, gastos, reglas, resumen con resultado y pendientes); directorio
   de contactos con dic-2026, notas, seguimiento automático y CSV con finalidad; ajuste de WhatsApp; «Estado»
   fuera de todo. Ninguna ruta pública nueva; la página actual no cambia.
2. **Página pública y avisos.** Constructor, etapas, pestaña automática, portada y logos, «Avísame del próximo»,
   aviso de privacidad con la finalidad nueva, correo de anuncio con baja. `CS_SALES_ENABLED=false`: el evento se
   anuncia con «La venta abre pronto».
3. **Compra con tarjeta.** Compra, apartado, cobro, boletos con QR, reenvío, «Ventas y asistentes», cancelación con
   reembolso. Enciende `CS_SALES_ENABLED`.
4. **Mostrador.** Búsqueda, llegada, lector de QR, alta en la puerta con tarjeta, pagos pendientes.
5. **Efectivo y corte.** Cobro en efectivo, corte digital, faltante.
6. **Finanzas.** Línea «Card Show» en Finanzas, P&L, Ventas e IVA; mes por mes; «Mis boletos»; «Así fue».
El evento no abre puertas sin las entregas 4 y 5 publicadas.

## B. Pantallas (el prototipo v4 es la referencia de estructura y textos)
- Panel `/admin/card-show`: **Eventos · Contactos · Finanzas**; dentro del evento **Resumen · Editar** (Datos y
  fechas · Entradas y torneos · Mesas y patrocinios · Gastos · Reglas y pendientes) **· Página pública · Ventas y
  asistentes**. Guardado automático con aviso «Guardado». Las pestañas de entregas futuras no se pintan vacías.
- Compra `/card-show/comprar`, 3 pasos: **Elige** («Elige tus boletos»: Entrada general + «Torneos · opcional»;
  «Para jugar un torneo necesitas también tu entrada») → **Quién va** (nombre, apellido, «Es menor de edad», «Soy
  su madre, padre o tutor y autorizo que asista», «¿Quién juega?») → **Paga** («¿Quién paga? Asistente N / Otra
  persona», celular, «Correo · aquí llegan todos los boletos con QR», «Acepto el aviso de privacidad», «Sin
  devoluciones, salvo que el evento se cancele», «Te avisaremos de próximos Card Show; puedes darte de baja»).
  Sin casilla de avisos. Después de pagar: «Qué sigue» (revisa tu correo y spam · reenvía a cada quien su boleto ·
  enseña el QR en la puerta · ayuda).
- `/card-show` sale de `GET /card-show/page` (fecha, sede, precios, lugares, `.ics`, JSON-LD). Sin evento sigue
  indexable y sin JSON-LD de evento. Compra, boleto y mostrador: `noindex`, fuera del sitemap.
- `StorefrontHeader`: «Card Show» → `/card-show` solo con `headerTab`.
- Mostrador: «Buscar a quien llega», «Marcar llegada», insignias «Compró antes» / «En la puerta» (texto, no solo
  color), «Registrar en la puerta», «Pago con tarjeta pendiente», «Corte de caja».
- Dinero con el formateador de la tienda: pesos en pantalla, centavos enteros en la petición. Nunca «IVA»,
  «gratis» ni «confirma tu correo» en textos al cliente.

## C. Regla AUTO
(a) Etapas, pestaña, apertura y cierre de venta: por fecha, al leer. Trabajos: barrido de apartados (1 min),
sincronía de contactos (despliegue y cada hora), correo de anuncio (5 min), reembolsos de cancelación y correos
(cola), aviso de corte sin cerrar (2 h tras el cierre). (b) Stripe y correo reintentan solos con espera exponencial
e idempotencia por compra. (c) Pago dudoso ⇒ reembolso automático; buzón que rebota ⇒ supresión; aviso de
privacidad sin la finalidad ⇒ fuera de avisos; nunca listas de pendientes. (d) Más eventos, días, torneos o mesas
= filas; contactos, seguimiento, etapas y finanzas se derivan de la fuente.
**Excepciones declaradas (costo para el dueño):** captura los datos del evento, mesas, patrocinios y gastos, que
son dinero que no pasa por la tienda (~15 min por evento con «Duplicar»); ganadores, si quiere publicarlos; al
cancelar, devuelve él mesas y patrocinios ya cobrados. El personal de caja cuenta el efectivo.

## D. Fuera de alcance y preguntas al dueño
Fuera: lista de espera · cambio de titular · códigos de descuento en boletos · cobro en línea de mesas y
patrocinios · envío automático de inscritos al organizador (CSV por torneo) · más de un tipo de entrada.
1. **IVA de mesas y patrocinios** — A: lo cobrado ya incluye IVA, como las entradas (**recomendado**; es el default)
   · B: solo cuenta IVA lo que marques «con factura». Solo afecta la entrega 6.
2. **Menores de dic-2026 con correo propio** — A: no aparecen como contacto ni reciben avisos (**recomendado**; es
   el default de la entrega 1) · B: aparecen y reciben avisos como cualquier contacto.
Pendiente ya conocido: el número real de WhatsApp (se captura en el panel; mientras, no se muestra ninguno).

## F. Finanzas (entrega 6; convenciones de `API_CONTRACT_REPORTES.md`; `CardShowResult` en §7)
- **Fecha de cada peso** (vista por mes): compra = `paidAt`; mesa, patrocinio y gasto = su fecha de pago; faltante =
  fecha del corte; reembolso y contracargo = su fecha (restan de tarjeta). Σ meses = total del evento.
- **Comisión**: `stripeFeeCents` real cuando Stripe lo entrega; mientras, `estimateStripeFeeCents` de la tienda con
  `cardFeeEstimated=true`. Efectivo, mesas y patrocinios: comisión 0.
- **IVA**: `ivaCents` de cada compra, congelado al pagar con las funciones de un pedido (`taxBaseCentsOf` /
  `lineIvaCents`); viaja en `memo.iva` y `/admin/finance/iva` con desglose `cardShow`. Mesas y patrocinios según
  la pregunta 1 de §D. Gastos: monto pagado, sin desglose. El resultado del evento se muestra en pesos cobrados.
- GET `/admin/card-show/finance?eventId` · `super_admin` → `{event: CardShowResult, byMonth:[{month,
  …CardShowResult}], cuts[]}`.
- **P&L general**: `pnl` gana `cardShow: CardShowResult` del periodo y `withCardShow:{contributionCents}` (=
  `total.contributionCents + cardShow.resultCents`). **`own`, `total` y sus invariantes no cambian.**
- **Ventas** (`/admin/reports/sales`, `/sales/today`): desglose `cardShow {orders, tickets, grossCents, cashCents,
  cardCents}`; pedidos y ticket promedio de la tienda no cuentan boletos.
- Eventos `isLegacy` nunca suman. Todo se calcula al leer; un evento nuevo aparece solo.

## G. Efectivo y corte de caja (entrega 5; `X-Mostrador-Token`)
- POST `/card-show/mostrador/orders/:id/cash` `{deviceLabel?}` → `200 {number, status:'paid', totalCents}`. Solo
  compras `door` `pending`, con `cashEnabled`, en día y horario del evento (`409 CS_CASH_NOT_ALLOWED`). `UPDATE …
  WHERE status='pending'` ⇒ `paid`, `paymentMethod='cash'`; cancela el PaymentIntent; repetido ⇒ `200`, un solo
  cobro. El cuerpo no acepta monto. Auditoría `card_show.cash_sale` sin datos personales. Tarjeta que entra
  después ⇒ reembolso automático de la tarjeta.
- GET `/card-show/mostrador/cut` → `{day, expectedCents, cashOrders, lastCut|null}`; `expectedCents` = Σ compras en
  efectivo pagadas ese día sin `cashCutId` (no incluye fondo de cambio).
- POST `/card-show/mostrador/cut` `{countedCents, closedByName, note?, clientKey}` → `201 {seq, expectedCents,
  countedCents, diffCents}`. `closedByName` obligatorio («Tu nombre»); `countedCents ≠ expectedCents` sin `note` ⇒
  `400 CS_CUT_NOTE_REQUIRED`. Sin PIN. Cobro y corte toman el mismo candado por evento y día: `expectedCents` se
  fija dentro de la transacción y esas compras quedan con `cashCutId`. Un cobro posterior abre el corte `seq+1`.
- **Faltante** (`contado < esperado`) = `shortfallCents`, se resta del ingreso del evento en la fecha del corte; el
  sobrante se registra y no suma. Cada corte cerrado se envía por correo a los destinatarios internos (una vez).
- 2 h después del cierre de un día con efectivo sin cortar ⇒ correo interno «corte sin cerrar» y renglón en
  `checklist`; mientras, el resultado usa lo esperado.

## H. Avisos del próximo evento (entrega 2)
- **Base** = contactos con correo, sin baja ni supresión, no menores, cuya `privacyVersion` de origen esté en
  `CS_NOTICE_PRIVACY_VERSIONS` (seguridad-lead mide en la entrega 2 si el aviso de dic-2026 cubre la finalidad; si
  no, esos buzones quedan fuera solos, sin lista de pendientes).
- **Trabajo `card-show-announce-notice`** (cada 5 min): por cada evento que cruzó `announceAt`, encola **un** correo
  por contacto de la base (`CardShowNoticeSend` único ⇒ nunca dos); lotes con reintento exponencial; rebote duro ⇒
  supresión. Cada correo: baja de un clic (`List-Unsubscribe` + enlace firmado), sin precios de terceros.
- «Avísame del próximo» no envía ningún correo al capturar (no sirve para bombardear buzones ajenos).
- **Evento legado**: el trabajo excluye `isLegacy=true`; lo impone además un trigger de BD en los envíos de anuncio
  (`CS_EVENT_LEGACY`), no solo el código.
- **Consentimiento por contacto**: `consentOrigins` (JSON) = lista de `{source, type?, consentAt, privacyVersion}`.
  `purpose=notices` y todo envío de aviso filtran por él contra la lista `CS_NOTICE_PRIVACY_VERSIONS` (config, sin
  desplegar código); sin origen en la lista ⇒ fuera.
- **Identidad del contacto** estable ante cambios de correo: `mailboxAliases` guarda los buzones previos. La baja
  nunca la deshace la sincronización. `panelClearedFields`: lo que el panel vació/editó gana a la sincronización.
- **Entradas**: cualquier cadena con bytes NUL ⇒ `400`. Migración `20261224100000_card_show_contact_identity`:
  solo aditiva.
- **CSV (§3.2)**: enmascara los correos con baja en TODA finalidad; la auditoría de `other` guarda solo
  `purposeNoteLength`, nunca la nota.

## E. Criterios de aceptación
**Entrega 1 — módulo y contactos, sin cobro**
- CSE-1.1 [B] Migración solo aditiva sobre copia de producción: filas de `CardShowLead` y `CardShowPlayerSignup`
  idénticas antes y después (conteo y suma de control); el evento legado y sus 2 días existen una sola vez.
- CSE-1.2 [B] Crear, editar y duplicar evento; PATCH con `version` vieja ⇒ `409`; el duplicado no trae fechas,
  pagos, contactos ni gastos.
- CSE-1.3 [B] `priceCents` no entero o < 1000 ⇒ `400`; `capacity` ≤ 0 ⇒ `400`; monto capturado negativo, decimal o
  sobre el tope ⇒ `400`; `paidOn` futuro ⇒ `400`.
- CSE-1.4 [B] Toda ruta del módulo: sin sesión `401`; `admin`, `staff`, `supplier` y cliente `403`.
- CSE-1.5 [B] `announceAt` con evento incompleto ⇒ `409 CS_EVENT_INCOMPLETE {missing}`; ventana cruzada ⇒ `409
  CS_EVENT_OVERLAP`; `stage` correcto en cada borde con reloj inyectado.
- CSE-1.6 [B] Mesas: `count=24` crea 1..24 y repetirlo no duplica; bajar a 10 con la mesa 19 apartada ⇒ `409` con
  `numbers`; marcar y desmarcar pago deja una auditoría cada vez, sin datos personales.
- CSE-1.7 [B] Evento legado: toda escritura ⇒ `409 CS_EVENT_LEGACY`; su `result` va en ceros.
- CSE-1.8 [B] `summary.result`: mesas pagadas X, patrocinios pagados Y, gastos pagados Z ⇒ `incomeCents = X+Y`,
  `resultCents = X+Y−Z`; lo planeado sin pagar no resta; sin ingresos `keepPer100 = null`. Solo enteros.
- CSE-1.9 [B] Sincronía de contactos: M buzones distintos ⇒ M contactos (menos los solo-menor); correrla 3 veces ⇒
  0 altas y 0 cambios nuevos; baja o supresión en una fuente ⇒ contacto con baja; un dato capturado no se pisa.
- CSE-1.10 [B] Preinscripción `isMinor` sin fuente adulta ⇒ no hay contacto; con fuente adulta ⇒ sale en su
  historial marcada como menor.
- CSE-1.11 [B] `followUp`: sin nota `none`; con nota `contacted`; con mesa o patrocinio pagado `closed`; al
  desmarcar el pago vuelve. No existe columna que lo guarde.
- CSE-1.12 [B] Búsqueda sin acentos ni mayúsculas («lopez» ⇒ «López», «kobo» ⇒ «Kōbō»); los filtros de tipo,
  evento, «en todos» y avisos se combinan.
- CSE-1.13 [B] Contacto solo de dic-2026 ⇒ `notAsked` trae `lastName` y `phone`; con una fuente que sí lo pidió,
  no.
- CSE-1.14 [B] CSV: sin `purpose` ⇒ `400`; `other` sin nota ⇒ `400`; `notices` excluye bajas y sin correo; 1
  auditoría sin datos personales; celdas que empiezan con `= + - @` neutralizadas; 11.ª descarga en 1 h ⇒ `429`.
- CSE-1.14b [B] CSV: baja enmascarada con cualquier `purpose`; auditoría de `other` solo con `purposeNoteLength`.
  Cambiar el correo conserva la identidad; la sincronización no revierte baja ni campo vaciado; NUL ⇒ `400`.
- CSE-1.15 [B] Listas y CSV viejos de leads y jugadores ya no traen `status`; `?status=` no falla.
- CSE-1.16 [B] Notas: vacía o > 1000 ⇒ `400`; `author` sale de la sesión; no hay edición ni borrado. WhatsApp con
  formato inválido ⇒ `400`; `null` se acepta.
- CSE-1.17 [F] Un evento completo (2 días, entrada, 4 torneos con premios, 24 mesas, 2 patrocinios, 5 gastos) se
  captura sin recargar, con guardado automático visible; pesos en pantalla, centavos en la petición.
- CSE-1.18 [F] Ninguna pantalla del módulo tiene columna o filtro «Estado»; el seguimiento se lee como texto
  («Sin nota todavía», «Contactado · última nota…», «Cerrado · …»).
- CSE-1.19 [F] Contactos: filtros, ficha con historial por evento, nota nueva con fecha de seguimiento, baja de
  avisos con confirmación, «no se pidió» donde aplica, estado vacío con «Quitar filtros»; el CSV pide finalidad.
- CSE-1.20 [F] Mapa de mesas: cada mesa es un botón con nombre («Mesa 19 apartada»); a 400 px no hay
  desplazamiento horizontal. «Duplicar» deja el evento en «Borrador» con fechas vacías.
- CSE-1.21 [QA] Recorrido real en escritorio y a 400 px; ES/EN sin claves crudas; el resultado del resumen es la
  suma de lo capturado, al centavo.
- CSE-1.22 [QA] Sobre copia de producción: contactos = buzones distintos medidos con una consulta independiente;
  10/10 fichas al azar coinciden con sus filas de origen.
- CSE-1.23 [SEG] Nada del módulo responde sin `super_admin`; la entrega no añade ninguna ruta pública.
- CSE-1.24 [SEG] Validación estricta (propiedad extra ⇒ `400`); notas, nombres y detalles nunca se pintan como
  HTML; `mailboxHmac` no sale en ninguna respuesta; logs y auditoría sin correo, celular ni nombre.
- CSE-1.25 [B+F] Fecha de registro (dueño 2026-12-09): contacto con 2 registros (2026-10-03 y 2026-11-20) ⇒
  `firstRegisteredAt` = 2026-10-03; alta manual sin otros registros ⇒ su `createdAt`; la lista muestra «Registro»;
  cada registro legado en la ficha muestra su fecha; el CSV trae `fecha_registro` `YYYY-MM-DD` en hora CDMX (un
  registro a las 23:30 CDMX no cambia de día por UTC); campo aditivo, sin migración ni cambio en filas existentes.

**Entrega 2 — página pública y avisos**
- CSE-2.1 [B] `GET /card-show/page` en cada borde con reloj inyectado: `before`, `on_sale`, `live`, `after` y
  `headerTab`; evento sin anunciar o cancelado nunca viaja; con `CS_SALES_ENABLED=false`, `onSale=false`.
- CSE-2.2 [B] Página: `id` desconocido ⇒ `400`; el borrador no se ve público hasta publicar; la vista previa sí.
- CSE-2.3 [B] Imágenes: SVG, > 2 MB o no-imagen ⇒ `400`; se recodifican y pierden metadatos.
- CSE-2.4 [B] `notify`: siempre `202`; repetido no duplica; 0 correos al capturar; 6.ª en 1 h por IP ⇒ `429`.
- CSE-2.5 [B] Al cruzar `announceAt` sale 1 correo por contacto elegible; reiniciar el trabajo a media cola ⇒ 0
  duplicados; bajas, supresiones, menores, sin correo y versiones de privacidad fuera de la lista ⇒ 0 correos.
- CSE-2.5b [B] Sin ningún `privacyVersion` de `consentOrigins` en `CS_NOTICE_PRIVACY_VERSIONS` ⇒ 0 correos y fuera
  de `purpose=notices`; añadir la versión a la config lo incluye sin desplegar; un origen válido basta.
- CSE-2.5c [B] Evento `isLegacy=true`: 0 encolados; un `INSERT` directo de envío lo rechaza el trigger (`CS_EVENT_LEGACY`).
- CSE-2.6 [B] Baja de un clic desde el correo; token alterado ⇒ `200` sin efecto; después 0 avisos y el contacto
  sale con baja en el panel.
- CSE-2.7 [B] La respuesta pública no trae montos de mesas, patrocinios ni gastos, ni datos de contactos; solo
  nombres con mesa pagada o `showOnPage`. Formularios viejos de visitante y jugador ⇒ `403 REGISTRO_CERRADO`.
- CSE-2.8 [F] Las 4 etapas se ven como el prototipo; un precio cambiado en el panel se ve en ≤ 2 min sin desplegar.
- CSE-2.9 [F] La pestaña «Card Show» aparece y desaparece sola; no hay interruptor en el panel.
- CSE-2.10 [F] Constructor: ocultar y reordenar secciones, «ver como» las 4 etapas, «Publicar cambios».
- CSE-2.11 [F] Sin WhatsApp configurado no hay ningún enlace `wa.me` ni número de ejemplo; con valor, sí.
- CSE-2.12 [F] JSON-LD de evento solo con evento vigente; el aviso de privacidad publicado declara la finalidad de
  avisos y cómo darse de baja.
- CSE-2.13 [QA] Recorrido a 400, 700 y 1280 px; correo de anuncio real recibido y su baja funciona.
- CSE-2.14 [SEG] Un evento sin anunciar no aparece en respuesta pública, HTML, sitemap, `.ics` ni vista previa sin
  sesión.
- CSE-2.15 [SEG] Veredicto escrito: ¿el aviso de privacidad de dic-2026 cubre los avisos? Fija
  `CS_NOTICE_PRIVACY_VERSIONS`. Subidas: tipo real verificado y nombre generado. `notify` no enumera ni bombardea.

**Entrega 3 — compra con tarjeta, boletos y cancelación**
- CSE-3.1 [B] Total calculado en servidor; `expectedTotalCents` distinto ⇒ `409 CS_TOTAL_CHANGED`; ningún precio
  del cliente se usa.
- CSE-3.2 [B] Mismo `clientKey` y cuerpo, 2 veces en paralelo ⇒ 1 compra y 1 PaymentIntent.
- CSE-3.3 [B] Torneo con cupo 1 y 20 compras simultáneas ⇒ 1 `201` y 19 `CS_SOLD_OUT`; entrada sin cupo y 50
  simultáneas ⇒ 50 `201` con `reservedUntil=null`.
- CSE-3.4 [B] Apartado vencido libera el lugar en ≤ 2 min y cancela el PaymentIntent.
- CSE-3.5 [B] Mismo evento de Stripe 3 veces ⇒ 1 cambio de estado y 1 correo; monto o moneda distintos ⇒ sin
  boletos, reembolso y alerta; pago tardío con lugar ⇒ `paid`, sin lugar ⇒ reembolso y correo.
- CSE-3.6 [B] Sin celular o correo de quien paga ⇒ `400`; asistente sin nombre o apellido ⇒ `400`; un asistente con
  `email` o `phone` ⇒ `400` (propiedad extra); el mismo torneo dos veces en un asistente ⇒ `400`.
- CSE-3.7 [B] `requiresPlayerId` sin Player ID ⇒ `400`; Player ID repetido en el torneo ⇒ `409`; menor sin
  `guardianConsent` ⇒ `400`; menor como pagador ⇒ `400`; menor en torneo `adults_only` ⇒ `400`.
- CSE-3.8 [B] 3 asistentes ⇒ 1 correo, a quien paga, con 3 QR distintos; 0 correos a nadie más.
- CSE-3.9 [B] Compra pagada ⇒ 1 contacto del comprador (la segunda compra del mismo buzón no duplica); los
  asistentes no son contactos.
- CSE-3.10 [B] Cancelar antes del inicio con N compras ⇒ N reembolsos, 0 duplicados aunque el trabajo se reinicie;
  desde el inicio ⇒ `409 CS_EVENT_STARTED`; la respuesta lista mesas y patrocinios cobrados por devolver.
- CSE-3.11 [B] `charge.refunded` y `charge.dispute.created` dejan los boletos sin validez. `resend`: siempre `202`,
  solo al mismo correo, la 4.ª en 1 h no envía.
- CSE-3.12 [F] Compra de 2 entradas + 1 torneo en 3 pasos con los textos de §B; el reloj sale solo con cupo; más
  torneos que entradas bloquea con mensaje claro.
- CSE-3.13 [F] Agotado, total cambiado y pago rechazado dejan reintentar sin recapturar; tras pagar, «Qué sigue» y
  un boleto con QR por asistente.
- CSE-3.14 [F] No hay casilla de avisos ni los textos «IVA», «gratis» o «confirma tu correo». «Ventas y
  asistentes» muestra origen, pago y llegada, sin «Estado».
- CSE-3.15 [QA] Compra real de punta a punta en modo prueba de Stripe; doble clic y recarga a media compra ⇒ 1
  cobro.
- CSE-3.16 [SEG] `GET /orders/:id` sin token o con el de otra compra ⇒ `404`; el código del boleto solo existe como
  hash y no aparece en logs ni en Stripe; límites, honeypot y `formToken` vigentes.
- CSE-3.17 [SEG] Webhook sin firma válida ⇒ rechazo; un evento `kind=card_show` nunca toca pedidos de la tienda ni
  al revés.

**Entrega 4 — mostrador**
- CSE-4.1 [B] Búsqueda sin acentos, por número de compra, código y Player ID; nunca por correo o celular; token
  inválido ⇒ `401`.
- CSE-4.2 [B] «Marcar llegada» desde 2 dispositivos ⇒ 1 llegada con la misma hora; la del sábado no marca domingo.
- CSE-4.3 [B] `summary` con 5 boletos en línea (2 llegaron) y 3 de puerta ⇒ `{5, 2, 3, door:3}`; pendientes,
  vencidos y reembolsados no cuentan.
- CSE-4.4 [B] Alta en la puerta con 3 asistentes y 1 pagador: total del servidor y los mismos `409`; al pagarse,
  boletos válidos con llegada de hoy y origen `door`; 15 min sin pagar ⇒ `expired` y lugar libre.
- CSE-4.5 [B] La lista de pendientes trae solo compras `door` sin pagar; «Cancelar cobro» libera el lugar. 21.ª alta
  en 1 min y 31.ª pendiente ⇒ `429`, sin afectar la compra en línea.
- CSE-4.6 [F] Conteos en portada, insignias con texto, alta de varios asistentes, QR de pago, paso solo a «pagado»
  sin recargar y «Atender al siguiente mientras paga». Lector de QR con cámara; sin permiso sirve la búsqueda.
- CSE-4.7 [QA] En tablet y celular reales: un alta pagada aparece en ≤ 10 s y los conteos cuadran con el panel.
- CSE-4.8 [SEG] Con el token no se obtiene correo ni celular por ninguna ruta; `payUrl` solo paga esa compra;
  veredicto explícito sobre mostrar el nombre completo de menores en el mostrador.

**Entrega 5 — efectivo y corte**
- CSE-5.1 [B] Efectivo con 2 pulsaciones simultáneas ⇒ 1 compra `paid`, 1 correo, 1 auditoría. Sobre compra en
  línea, pagada, vencida, fuera de día o con `cashEnabled=false` ⇒ `409`. El cuerpo no acepta monto.
- CSE-5.2 [B] Tarjeta que entra tras el efectivo ⇒ reembolso automático; nunca dos cobros vivos.
- CSE-5.3 [B] Cobro y corte simultáneos ⇒ cada compra en efectivo queda en exactamente un corte; Σ cortes del día
  = Σ efectivo del día.
- CSE-5.4 [B] Contado ≠ esperado sin nota ⇒ `400`; sin `closedByName` ⇒ `400`; mismo `clientKey` ⇒ el mismo corte.
- CSE-5.5 [B] Faltante de MX$200 ⇒ `shortfallCents = 20000` y el ingreso baja eso; un sobrante no suma. Día con
  efectivo sin cortar 2 h tras el cierre ⇒ 1 correo interno y renglón en pendientes.
- CSE-5.6 [F] Cobro: monto del servidor en grande y confirmación en 2 pasos. Corte: «Debía haber · Contado ·
  Resultado», nota obligatoria si no cuadra, «Tu nombre».
- CSE-5.7 [QA] Jornada simulada: 3 en efectivo + 2 con tarjeta en puerta + 4 en línea ⇒ el corte cuadra al centavo
  con el panel.
- CSE-5.8 [SEG] Sin token vigente no hay cobro ni corte; cada uno queda auditado; veredicto sobre el riesgo del
  enlace compartido sin PIN (decisión del dueño, HECHOS 455).

**Entrega 6 — finanzas, «Mis boletos» y «Así fue»**
- CSE-6.1 [B] `finance`: `event` cumple la fórmula de §7; Σ `byMonth` = `event` en cada clave; una compra pagada en
  enero para un evento de febrero cuenta en enero.
- CSE-6.2 [B] Comisión real, estimada (marcada) o 0 en efectivo; `ivaCents` = el de la función de la tienda;
  `memo.iva` = `/admin/finance/iva`, ambos con boletos.
- CSE-6.3 [B] `pnl`: `own` y `total` idénticos con y sin boletos en el periodo (no regresión; M-1 sigue 200/200);
  `withCardShow` = suma exacta. `reports/sales`: pedidos y ticket promedio de la tienda intactos.
- CSE-6.4 [B] El evento legado nunca suma; el reembolso por cancelación resta en su fecha; cifras solo para
  `super_admin`.
- CSE-6.5 [F] Finanzas del Card Show: «Este evento», «Tienda vs. Card Show» y «Mes por mes»; sin evento, ceros.
  «Mis boletos» con QR y estado vacío. «Así fue» con cifras automáticas y ganadores opcionales.
- CSE-6.6 [QA] Un evento de prueba completo (línea, puerta con tarjeta, efectivo con faltante, mesas, patrocinios,
  gastos) cuadra al centavo entre resumen, Finanzas, Ventas, IVA y P&L.
- CSE-6.7 [SEG] `/me/card-show/tickets` solo devuelve boletos de la propia cuenta; los reportes no exponen datos
  personales de asistentes.

## Clasificación §0-Q punto 4 (C-EQ-1) — directorio de contactos
| Ruta | Param | Clase | Dominio / notas |
|---|---|---|---|
| `GET /admin/card-show/contacts` y `…/export.csv` | `type` | **R** | Literal `attendee\|merchant\|sponsor` (`CONTACT_TYPES`); NO enum Prisma (precedente DECISIÓN B `kind`/`scope`). Vacío ⇒ sin filtro; otro ⇒ `400`. |
| ídem | `notices` | **R** | Literal `yes\|no` (`NOTICES_FILTER_VALUES`); derivado de bajas/correo. Vacío ⇒ sin filtro. |
| ídem | `followUp` | **R** | Literal `none\|contacted\|closed\|due` (`FOLLOW_UP_FILTER_VALUES`, §2.2); requiere `eventId`. Vacío ⇒ sin filtro. |
| `…/contacts/export.csv` | `purpose` | **SELECTOR** | `notices\|vendor_followup\|event_logistics\|other` (`EXPORT_PURPOSES`); obligatorio, sin «todos» (§0-Q 6-bis). |

Entrega 2: `t` (unsubscribe, token opaco, no-enum) y `as` (preview, selector `before|on_sale|live|after`, fuera ⇒ 400): ver `API_CONTRACT_CARDSHOW_E2_FORMAS.md` §6-bis.

Sin eco del valor. `eventId`, `inAll`, `q`, `page`, `purposeNote` ⇒ no-enum. `inAll` = contacto en todos los eventos
anunciados y no cancelados. Con estas 7 filas backend pasa sus 7 ejes de `PENDIENTE-ARQUITECTO` a `transcrita` (26 ⇒ 19).

## Clasificación §0-Q punto 4 (C-EQ-1) — «Asistentes» (§CARDSHOW-BOLETOS §11)
Rutas: `GET /admin/card-show/events/:id/attendees` y `…/attendees/export.csv` (mismos ejes; `purpose` y `purposeNote` solo en la descarga). Todo `400` es `VALIDATION_ERROR {field}` (con `allowed` en las clases E, L y SELECTOR), sin `details.value`. Todas las filas nacen `transcrita`.

| Param | Clase | Dominio | Vacío o ausente | Fuera de dominio |
|---|---|---|---|---|
| `kind` | **E** | `Object.values(CardShowOrderKind)` = `day\|pass` | `day` (defecto de §11; nunca mezcla) | `400` |
| `tier` | **E** | `Object.values(CardShowPriceTier)` = `early\|day` | sin filtro | `400` |
| `origin` | **E** | `Object.values(CardShowOrderChannel)` = `online\|door` | sin filtro | `400` |
| `arrived` | **L** | `yes\|no` (calculado: hay llegada en esta edición) | sin filtro | `400` |
| `purpose` | **SELECTOR** | `EXPORT_PURPOSES` = `notices\|vendor_followup\|event_logistics\|other` | `400` | `400` |
| `dayId` | no-enum (`NO_ENUM_POR_RUTA`) | id de un día de ESE evento | sin filtro | `400` (ajeno o inexistente) |
| `q` | no-enum (transversal) | nombre o número; se recorta a 120 | sin filtro | con `NUL` ⇒ `400` |
| `page` | no-enum (transversal) | entero `^\d{1,6}$`, mínimo 1 | `1` | `400` |
| `purposeNote` | no-enum (`NO_ENUM_POR_RUTA`) | texto de hasta 300, sin `NUL`; obligatorio si `purpose=other` | sin nota; con `other` ⇒ `400` | `400` |

Con `kind=pass`, `dayId` y `tier` se validan igual y no filtran (el pase no tiene día ni tarifa). `backend`: parámetros con nombre (`QUERY_SIN_NOMBRE` no sube); las clases E se derivan del enum de Prisma, sin transcribirlo.
