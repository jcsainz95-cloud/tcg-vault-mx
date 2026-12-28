# API_CONTRACT_RASTREO_GUIAS_FUERA — Seguir solas las guías hechas fuera del panel

Pedido del dueño (2026-12-27): «No marcamos como entregado, solo skydropx debería de decirnos solo» y «aunque las hagamos fuera debería de trackearlas». Sigue vigente: en sucursal (`delivered_to_branch`) **no** es entregado (HECHOS); procesos lo más automáticos posible (HECHOS).
Módulos `shipments` / `inventory` / `vault` ⇒ gates qa + seguridad-lead. Fuera: guías de entrada (buylist), comprar, cancelar, dinero, adoptar la guía como comprada en el panel, webhooks (lote aparte, C-SDX-5: solo adelantan el aviso; el sondeo basta).

## 0. Medición previa (backend, solo lectura, antes de codificar)
Con guías reales: `GET /api/v1/shipments/tracking` sobre (M-1) una guía hecha en la página de Skydropx y (M-2) una ajena a la cuenta. Anotar: código `carrier_name`, forma de la fecha, si los `id` de evento son estables. **Todo lo de Skydropx en este anexo es NO MEDIDO** (especificación pública).
Si M-2 devuelve eventos, §6 (registro) y su interruptor **no se construyen**. Si no se puede medir, se construye apagado.

## 1. Qué guías se siguen
**Seguible** = envío de salida ∧ `labelSourceOf = 'manual'` ∧ con número ∧ `trackingCarrierCode ≠ null` ∧ no «recoger en Lak».
| Caso | Cómo |
|---|---|
| (a) comprada en la página de Skydropx con la cuenta de la tienda | §4 por número; si 404, se busca en la lista de la cuenta y se lee por id |
| (b) otra paquetería que Skydropx integra | §4 por número; si hace falta registrarla, §6 |
| (c) paquetería no reconocida o no integrada | no se consulta; el panel lo dice (§8) y «Marcar entregado» a mano sigue igual |

## 2. De texto libre a `carrier_name`
Función pura `resolveCarrierCode(texto)`: minúsculas, sin acentos, partido en palabras; casa una palabra, palabras contiguas o el texto compactado contra los alias. **Exactamente una** paquetería ⇒ su código; cero o dos ⇒ `null` (no se adivina).
Alias semilla: `fedex` (fedex, fed ex) · `dhl` · `estafeta` · `ups` · `paquetexpress` (paquetexpress, paquete express, paquetexpres, paquete expres) · `ninetynineminutes` (ninetynineminutes, 99minutos, 99 minutos, 99 min) · `ampm` · `jtexpress` (jtexpress, jt, j&t) · `sendex` (Skydropx la lista como `provider_name`). «Redpack» y cualquier otra: **NO MEDIDO**, no se siembran (si se compra una tarifa suya, entra sola por el par de abajo).
**Largos (RGF-S1):** `TrackingDto.carrier` `@MaxLength(60)` y `trackingNumber` `@MaxLength(64)` ⇒ `400 VALIDATION_ERROR`, sin escribir nada. `resolveCarrierCode` devuelve `null` sin partir el texto si mide > 60 (cubre filas ya guardadas). Los dos campos del panel llevan el mismo `maxLength`.
Además se aceptan sin mantener nada los pares código/etiqueta (`carrierName`, `carrierLabel`) de las tarifas ya compradas (`chosenRateJson`). El texto guardado en `carrier` no se cambia. Número: para consultar se quitan espacios y guiones; se guarda como se escribió.

## 3. Schema (migración sin pasos de datos; compatible hacia atrás)
`ShipmentRequest` gana, todo nulo: `trackingCarrierCode String?`, `trackingFollowSince DateTime?`, `externalTrackingRef String?` (id en la cuenta; **no** es `providerShipmentId`, así no activa cancelar, costos ni «Salida de hoy»), `externalTrackingIssue String?` (`not_found|carrier_unavailable|old_events|stopped|duplicate_number`; sin CHECK, no pide migración), `externalRegisteredAt DateTime?`.
Dos CHECK se **ensanchan** (DROP + ADD; ninguna fila existente deja de cumplir):
- `shipment_carrier_status_requires_provider`: admite también `trackingCarrierCode IS NOT NULL`.
- `shipment_delivered_notice_skydropx_only`: admite además `labelSource='manual' ∧ trackingCarrierCode IS NOT NULL` (con `labelSource` no nulo). Al asignar el código, una fila legada con `labelSource` nulo recibe `'manual'`.
Reversión: el código anterior ignora las columnas; los CHECK ensanchados pueden quedarse.

## 4. Lectura (mismo job, mismo cuerpo de efectos)
- **Llave de guía** `guideKeyOf(row)` = `providerShipmentId` ?? `ext:{code}:{número}`. Se guarda en `ShipmentCarrierEvent.providerShipmentId` y la usan la línea del cliente y `carrierAlert`.
- Puerto: `trackByNumber(code, number) → {found, events[]}` (GET; 404 ⇒ `found:false`). La llave de evento es `estado:fecha` (no el `id` del proveedor). `RecentProviderShipment` gana `trackingNumber`.
- `applyCarrierStatus` es **el único cuerpo** de efectos: admite guía de Skydropx o seguible. El evento lleva la llave con la que se leyó; bajo el candado, si no coincide con la de la fila (se corrigió el número mientras tanto) ⇒ no se aplica nada.
- Efectos y correos idénticos: `picked_up|in_transit|last_mile` ⇒ `enviado` + AV-5; `delivered` ⇒ `entregado` + AV-17; sucursal ⇒ `enviado` + AV-18 (nunca entregado); intento ⇒ AV-19; devoluciones/problemas ⇒ AG-11/12/28 y `carrierAlert`; el cliente ve la misma línea de tiempo. Sin liga de rastreo nueva.
- `notifyCarrier`, `carrierAlertActive`, `customer-timeline`, `pollable` y `refresh-tracking` pasan a usar el mismo predicado «Skydropx o seguible».

**Dato dudoso (cuarentena automática; en la duda no se aplica)**
- Evento sin fecha, o fechado > 24 h en el futuro ⇒ se ignora. Fecha **sin zona** (solo guías de fuera) ⇒ hora de `America/Mexico_City` (NO MEDIDO; §0 lo confirma). Las guías compradas en el panel no cambian.
- **Ventana:** se cree desde `max(requestedAt − 24 h, labelCapturedAt − 7 días)`; con `labelCapturedAt` nulo, `requestedAt − 24 h`. Lo anterior se ignora y marca `old_events`; un evento posterior válido limpia la marca. Los 7 días cubren capturar la guía después de dejar el paquete.
- **Número repetido (RGF-S2):** el número normalizado (sin espacios ni guiones, sin distinguir mayúsculas; **sin mirar la paquetería**) está en otro envío no `cancelado`, de cualquier origen o estado ⇒ **ninguna** de las guías de fuera implicadas aplica eventos (ni estado, ni piezas, ni correo al cliente, ni aviso interno), no se consulta al proveedor y quedan `duplicate_number`.
  - Única excepción, «misma caja»: mismo dueño (mismo `userId` no nulo, o dos pedidos de invitado con el mismo correo), mismo CP, calle y número, y `labelCapturedAt` de ambas con ≤ 24 h de diferencia (alguno nulo ⇒ no aplica la excepción). Entonces se siguen las dos.
  - Se evalúa **bajo el candado** de `applyCarrierStatus`, antes de consultar en el sondeo (marca y sella `carrierPolledAt`) y en `setTracking` (la marca sale en la respuesta). Es derivado: al dejar de estar repetido, el siguiente turno limpia la marca **antes** de leer y sigue solo (se revisa cada `shipping_tracking_poll_minutes`).
  - Lo ya aplicado antes de capturar el segundo número no se deshace.
- **Entrega vieja (RGF-S5):** si una lectura trae `delivered` con fecha anterior a `ahora − 7 días` ⇒ el envío avanza y mueve piezas igual, pero esa lectura **no manda correos al cliente** (AV-5, 17, 18, 19), ni podrán salir después. Avisos internos sin cambio; `deliveredAt` sigue siendo cuando nos enteramos.
- Estado desconocido ⇒ igual que hoy (`exception`, sin cambiar el estado del envío).
- Riesgo aceptado: un número ajeno, reciente y que no esté capturado en ningún otro envío no se puede distinguir.

**Corregir la guía**: en la misma escritura de `setTracking` que detecta par `(carrier, número)` distinto, se recalcula `trackingCarrierCode`, `trackingFollowSince = ahora` y se anulan `externalTrackingRef`, `externalTrackingIssue`, `externalRegisteredAt`, `carrierStatus`, `carrierStatusAt`, `carrierPolledAt`. Los sellos de correo no se tocan.

## 5. Automático, topes y reintentos
- (a) **Disparo**: `shipment-tracking-poll` (cron cada 10 min); cada guía cada `shipping_tracking_poll_minutes` (60). No-op con `shipping_provider='off'`.
- **Guías ya existentes**: cada ciclo, las `manual` en `guia`/`enviado` sin código (≤ 500) se evalúan; la reconocida recibe código y `trackingFollowSince`. Sin backfill ni botón. Si un despliegue agrega un alias, entran solas. Las ya entregadas en la realidad pasan solas a `entregado` (correo solo si la entrega es de ≤ 7 días, §4).
- **Topes**: ≤ 20 guías externas por ciclo, por `carrierPolledAt` (nulos primero), aparte de las 50 actuales; ≤ 1 lectura de la lista de la cuenta por hora, solo si hay 404 sin referencia (compartida por todas).
- **Sin datos**: a las 72 h sin ningún evento ⇒ `not_found`; `not_found` y `carrier_unavailable` se consultan 1 vez al día. A los 60 días sin entrega ⇒ `stopped`, no se consulta más.
- (b) **Reintento**: `429`/`5xx` los maneja el cliente actual; un fallo sella `carrierPolledAt` (la guía pasa al final de la cola) y se reintenta en su siguiente turno.
- (d) **Crece solo**: sin tablas por set o carta; los códigos salen de la semilla y de las cotizaciones.

## 6. Registro en Skydropx (condicionado a §0) — nace APAGADO
- Ajuste `shipping_external_tracking_register` (bool, **false**; `PUT /admin/settings`, super_admin, auditado; llave DTO `shippingExternalTrackingRegister`).
- Encendido: guía seguible, ≥ 24 h sin eventos, sin referencia, `externalRegisteredAt` nulo, 404 por número **y** lista de la cuenta leída **completa** (`readable ∧ coversFrom`) sin ese número (RGF-S3: lista truncada ⇒ ⛔ sin POST; con > 60 envíos en la cuenta no se registra nada mientras el orden de la lista no esté verificado, y RGF-3 tampoco halla guías fuera de esos 60) ⇒ CAS que sella `externalRegisteredAt` y después `POST /api/v1/external_shipments {external_shipment:{tracking_number, carrier_name}}`. Sale solo por `client.mutate()` (op `external_register`, PS-99, misma llave de entorno). ≤ 20 al día.
- `202` ⇒ guarda `shipment_id` en `externalTrackingRef`. `422` ⇒ `carrier_unavailable`.
- Sin doble alta: solo lo que demuestra que no se procesó (`401`, `429`, fallo de token o candado de gasto cerrado: no salió) devuelve el sello. Ante resultado incierto **no se repite**; la lista de la cuenta lo encuentra si sí entró.
- Los registros externos no pueden ser candidatos en la recuperación de compras en vuelo (§19.28): backend lo cubre con prueba.
- Si la cuenta cobra por registrar es NO MEDIDO.

## 7. Contrato de API
Sin rutas ni `@Query` nuevos (C-EQ-1: nada que clasificar; `?alert=true` ahora incluye las seguibles).
`AdminShipmentDTO` gana `externalTracking: null | { state, lastStatus: CarrierStatus|null, lastStatusAt: string|null, checkedAt: string|null, duplicateFolio: string|null }`, con `state ∈ off | waiting | following | unsupported_carrier | not_found | carrier_unavailable | old_events | stopped | duplicate_number` (derivado; `null` si no es guía a mano de salida, está `cancelado` o se entregó sin haber sido seguida). `duplicateFolio` = folio de un envío con el mismo número, solo con `duplicate_number`. La respuesta de `POST /admin/shipments/:id/tracking` ya lo trae. Nunca viaja al cliente.

## 8. Panel (tarjeta del envío y aviso al guardar la guía)
| `state` | es | en |
|---|---|---|
| `waiting` | Seguimiento automático: esperando el primer movimiento de la paquetería. | Automatic tracking: waiting for the carrier's first scan. |
| `following` | Seguimiento automático activo. El envío se actualiza solo con lo que reporte la paquetería. | Automatic tracking is on. This shipment updates on its own as the carrier reports. |
| `unsupported_carrier` | No podemos seguir esta guía: no reconocemos la paquetería «{carrier}». Revisa el nombre; si es correcto, actualiza el envío a mano con sus botones. | We can't track this label: we don't recognize the carrier “{carrier}”. Check the name; if it's right, update the shipment by hand with its buttons. |
| `not_found` | Skydropx no encuentra esta guía todavía. Revisa la paquetería y el número; seguimos intentando. | Skydropx can't find this label yet. Check the carrier and number; we keep trying. |
| `carrier_unavailable` | Skydropx no puede seguir guías de {carrier} en tu cuenta. Actualiza el envío a mano con sus botones. | Skydropx can't track {carrier} labels on your account. Update the shipment by hand with its buttons. |
| `old_events` | Este número tiene movimientos demasiado antiguos para este envío y no se aplicaron. Revisa el número; si es correcto, actualiza el envío a mano con sus botones. | This number has scans too old for this shipment, so they weren't applied. Check the number; if it's right, update the shipment by hand with its buttons. |
| `stopped` | Dejamos de consultar esta guía (60 días sin entrega, o ya no reconocemos la paquetería). Revisa el nombre; si es correcto, actualiza el envío a mano con sus botones. | We stopped checking this label (60 days without delivery, or we no longer recognize the carrier). Check the name; if it's right, update the shipment by hand with its buttons. |
| `duplicate_number` | Este número de guía también está en el envío {folio}. No aplicamos sus movimientos ni avisamos al cliente. Corrige el que esté mal; si van en la misma caja, actualízalos a mano. | This tracking number is also on shipment {folio}. We aren't applying its scans or emailing the customer. Fix the wrong one; if they share a box, update them by hand. |
| `off` | Seguimiento automático apagado: Skydropx está desconectado. | Automatic tracking is off: Skydropx is disconnected. |

`{folio}` = `duplicateFolio`; `duplicate_number` pide atención (mismo estilo y `role=alert` al guardar que `old_events`). Con `lastStatus`, segunda línea: «Último movimiento: {status} · {date}» / “Last scan: {status} · {date}” (`status` con las etiquetas `admin.m4.carrierStatus` actuales). En `entregado`/`cancelado` se oculta la línea de estado y queda el último movimiento. La tarjeta de una guía a mano muestra `carrierAlert` como la comprada.
Interruptor (si §6 se construye): «Registrar en Skydropx las guías hechas fuera» / “Register labels made elsewhere in Skydropx”; ayuda: «Solo para guías que no se pueden seguir sin darlas de alta. Se crea un envío externo en tu cuenta; no sabemos si Skydropx lo cobra.» / “Only for labels that can't be tracked without adding them. It creates an external shipment on your account; we don't know whether Skydropx charges for it.”

## 9. Criterios de aceptación
- **RGF-1** Guía a mano reconocida cuyo proveedor responde `delivered` ⇒ sin clic queda `entregado`, piezas movidas y un solo AV-5 y un solo AV-17, aunque el job corra N veces.
- **RGF-2** `delivered_to_branch` ⇒ `enviado` + AV-18; nunca `entregado`.
- **RGF-3** Guía hecha en la página de Skydropx con 404 por número ⇒ se sigue por la lista de la cuenta, sin escribir nada en Skydropx.
- **RGF-4** Paquetería no reconocida o ambigua ⇒ cero llamadas, texto `unsupported_carrier` al guardar, «Marcar entregado» disponible.
- **RGF-5** Corregir número o paquetería reinicia el seguimiento; una lectura en curso del número anterior no produce efecto (prueba de concurrencia `k/N`).
- **RGF-6** Eventos sin fecha, > 24 h en el futuro o anteriores a la ventana de §4 (incluido 9 días antes de capturar) ⇒ sin cambio de estado ni correo; 6 días antes de capturar (pedido anterior a eso) ⇒ sí se aplica.
- **RGF-7** Las guías a mano previas en `guia`/`enviado` entran solas en el primer ciclo.
- **RGF-8** Con el interruptor apagado no sale ningún POST. Encendido: como mucho uno por guía, también con ciclos simultáneos y con timeout.
- **RGF-9** Se respetan los topes de §5; `shipping_provider='off'` ⇒ cero llamadas.
- **RGF-10** Guías de entrada, «recoger en Lak», «en persona» y guías compradas en el panel no cambian de comportamiento. «Entregado en persona» sobre una guía a mano sigue funcionando aunque ya tenga `carrierStatus`.
- **RGF-11** (candado e2e) Mismo número en 2 envíos de clientes distintos, con el proveedor diciendo `delivered` ⇒ ninguno avanza, cero correos al cliente, cero llamadas, los dos `duplicate_number`; escrito con espacios, guiones u otra paquetería, igual. Al corregir uno, ambos se siguen solos. Mismo cliente y dirección: capturados con ≤ 24 h ⇒ se siguen los dos; con > 24 h ⇒ ninguno. Captura simultánea con el sondeo: `k/N`.
- **RGF-12** (candado e2e) Paquetería de 3000 palabras o número de 65 caracteres ⇒ `400 VALIDATION_ERROR`; una fila ya guardada así no frena el sondeo ni el detalle.
- **RGF-13** `delivered` de hace > 7 días ⇒ `entregado`, piezas movidas y cero correos al cliente, también en ciclos posteriores; de ≤ 7 días ⇒ RGF-1.
- **RGF-14** Lista de la cuenta truncada o ilegible ⇒ cero POST aun con el interruptor encendido.

## 10. Preguntas al dueño (rige el valor por defecto)
1. ¿Permites que la tienda dé de alta en tu cuenta de Skydropx las guías hechas fuera (puede tener costo)? **Defecto: apagado**; solo importa si §0 muestra que sin alta no se siguen.
2. Guías ya entregadas hace tiempo: ¿quieres que el cliente reciba «Entregado» aunque haya pasado más de una semana? **Defecto: no**; se marcan entregadas sin correo (las de ≤ 7 días sí avisan) y su plazo de reclamo corre desde que nos enteramos.

## 11. Límite conocido (se le dice al dueño; excepción a la regla AUTO)
Se actualizan **a mano**, con los botones del envío, las guías de fuera: de una paquetería no reconocida o que Skydropx no puede seguir en la cuenta, con número repetido sin ser «misma caja», con movimientos fuera de la ventana de §4, o sin entrega tras 60 días. Costo: un clic o dos por envío, solo en esos casos; el panel lo dice en la tarjeta. No hay alternativa automática sin arriesgar un «Entregado» falso al cliente.
