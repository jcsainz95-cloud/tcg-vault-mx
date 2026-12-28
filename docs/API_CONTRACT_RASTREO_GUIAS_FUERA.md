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
Alias semilla: `fedex` (fedex, fed ex) · `dhl` · `estafeta` · `ups` · `paquetexpress` (paquetexpress, paquete express) · `ninetynineminutes` (99minutos, 99 minutos, 99 min) · `ampm` · `jtexpress` (jt, j&t).
Además se aceptan sin mantener nada los pares código/etiqueta (`carrierName`, `carrierLabel`) de las tarifas ya compradas (`chosenRateJson`). El texto guardado en `carrier` no se cambia. Número: para consultar se quitan espacios y guiones; se guarda como se escribió.

## 3. Schema (migración sin pasos de datos; compatible hacia atrás)
`ShipmentRequest` gana, todo nulo: `trackingCarrierCode String?`, `trackingFollowSince DateTime?`, `externalTrackingRef String?` (id en la cuenta; **no** es `providerShipmentId`, así no activa cancelar, costos ni «Salida de hoy»), `externalTrackingIssue String?` (`not_found|carrier_unavailable|old_events|stopped`), `externalRegisteredAt DateTime?`.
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

**Dato dudoso (cuarentena automática)**
- Evento sin fecha ⇒ se ignora.
- Evento anterior a `requestedAt − 24 h` ⇒ se ignora y marca `old_events` (número reciclado o mal copiado). Un evento posterior válido limpia la marca.
- Estado desconocido ⇒ igual que hoy (`exception`, sin cambiar el estado del envío).
- Riesgo aceptado: un número ajeno pero reciente y bien formado no se puede distinguir.

**Corregir la guía**: en la misma escritura de `setTracking` que detecta par `(carrier, número)` distinto, se recalcula `trackingCarrierCode`, `trackingFollowSince = ahora` y se anulan `externalTrackingRef`, `externalTrackingIssue`, `externalRegisteredAt`, `carrierStatus`, `carrierStatusAt`, `carrierPolledAt`. Los sellos de correo no se tocan.

## 5. Automático, topes y reintentos
- (a) **Disparo**: `shipment-tracking-poll` (cron cada 10 min); cada guía cada `shipping_tracking_poll_minutes` (60). No-op con `shipping_provider='off'`.
- **Guías ya existentes**: cada ciclo, las `manual` en `guia`/`enviado` sin código (≤ 500) se evalúan; la reconocida recibe código y `trackingFollowSince`. Sin backfill ni botón. Si un despliegue agrega un alias, entran solas. Las ya entregadas en la realidad pasan a `entregado` con su correo en el primer ciclo.
- **Topes**: ≤ 20 guías externas por ciclo, por `carrierPolledAt` (nulos primero), aparte de las 50 actuales; ≤ 1 lectura de la lista de la cuenta por hora, solo si hay 404 sin referencia (compartida por todas).
- **Sin datos**: a las 72 h sin ningún evento ⇒ `not_found` y se consulta 1 vez al día. A los 60 días sin entrega ⇒ `stopped`, no se consulta más.
- (b) **Reintento**: `429`/`5xx` los maneja el cliente actual; un fallo sella `carrierPolledAt` (la guía pasa al final de la cola) y se reintenta en su siguiente turno.
- (d) **Crece solo**: sin tablas por set o carta; los códigos salen de la semilla y de las cotizaciones.

## 6. Registro en Skydropx (condicionado a §0) — nace APAGADO
- Ajuste `shipping_external_tracking_register` (bool, **false**; `PUT /admin/settings`, super_admin, auditado; llave DTO `shippingExternalTrackingRegister`).
- Encendido: guía seguible, ≥ 24 h sin eventos, sin referencia y `externalRegisteredAt` nulo ⇒ CAS que sella `externalRegisteredAt` y después `POST /api/v1/external_shipments {external_shipment:{tracking_number, carrier_name}}`. Sale solo por `client.mutate()` (op `external_register`, PS-99, misma llave de entorno). ≤ 20 al día.
- `202` ⇒ guarda `shipment_id` en `externalTrackingRef`. `422` ⇒ `carrier_unavailable`.
- Sin doble alta: solo `401`/`429` devuelven el sello (no procesado). Ante resultado incierto **no se repite**; la lista de la cuenta lo encuentra si sí entró.
- Los registros externos no pueden ser candidatos en la recuperación de compras en vuelo (§19.28): backend lo cubre con prueba.
- Si la cuenta cobra por registrar es NO MEDIDO.

## 7. Contrato de API
Sin rutas ni `@Query` nuevos (C-EQ-1: nada que clasificar; `?alert=true` ahora incluye las seguibles).
`AdminShipmentDTO` gana `externalTracking: null | { state, lastStatus: CarrierStatus|null, lastStatusAt: string|null, checkedAt: string|null }`, con `state ∈ off | waiting | following | unsupported_carrier | not_found | carrier_unavailable | old_events | stopped` (derivado; `null` si no es guía a mano de salida). La respuesta de `POST /admin/shipments/:id/tracking` ya lo trae. Nunca viaja al cliente.

## 8. Panel (tarjeta del envío y aviso al guardar la guía)
| `state` | es | en |
|---|---|---|
| `waiting` | Seguimiento automático: esperando el primer movimiento de la paquetería. | Automatic tracking: waiting for the carrier's first scan. |
| `following` | Seguimiento automático activo. Pasará solo a «enviado» y «entregado». | Automatic tracking is on. It will move to “shipped” and “delivered” on its own. |
| `unsupported_carrier` | No podemos seguir esta guía: no reconocemos la paquetería «{carrier}». Revisa el nombre; si es correcto, márcala como entregada a mano cuando llegue. | We can't track this label: we don't recognize the carrier “{carrier}”. Check the name; if it's right, mark it as delivered by hand when it arrives. |
| `not_found` | Skydropx no encuentra esta guía todavía. Revisa la paquetería y el número; seguimos intentando. | Skydropx can't find this label yet. Check the carrier and number; we keep trying. |
| `carrier_unavailable` | Skydropx no puede seguir guías de {carrier} en tu cuenta. Márcala como entregada a mano cuando llegue. | Skydropx can't track {carrier} labels on your account. Mark it as delivered by hand when it arrives. |
| `old_events` | Los movimientos de este número son anteriores a este envío y no se aplicaron. Revisa el número de guía. | This number's scans are older than this shipment, so they weren't applied. Check the tracking number. |
| `stopped` | Dejamos de consultar esta guía tras 60 días sin entrega. Si ya llegó, márcala como entregada a mano. | We stopped checking this label after 60 days without delivery. If it arrived, mark it as delivered by hand. |
| `off` | Seguimiento automático apagado: Skydropx está desconectado. | Automatic tracking is off: Skydropx is disconnected. |

Con `lastStatus`, segunda línea: «Último movimiento: {status} · {date}» / “Last scan: {status} · {date}” (`status` con las etiquetas `admin.m4.carrierStatus` actuales).
Interruptor (si §6 se construye): «Registrar en Skydropx las guías hechas fuera» / “Register labels made elsewhere in Skydropx”; ayuda: «Solo para guías que no se pueden seguir sin darlas de alta. Se crea un envío externo en tu cuenta; no sabemos si Skydropx lo cobra.» / “Only for labels that can't be tracked without adding them. It creates an external shipment on your account; we don't know whether Skydropx charges for it.”

## 9. Criterios de aceptación
- **RGF-1** Guía a mano reconocida cuyo proveedor responde `delivered` ⇒ sin clic queda `entregado`, piezas movidas y un solo AV-5 y un solo AV-17, aunque el job corra N veces.
- **RGF-2** `delivered_to_branch` ⇒ `enviado` + AV-18; nunca `entregado`.
- **RGF-3** Guía hecha en la página de Skydropx con 404 por número ⇒ se sigue por la lista de la cuenta, sin escribir nada en Skydropx.
- **RGF-4** Paquetería no reconocida o ambigua ⇒ cero llamadas, texto `unsupported_carrier` al guardar, «Marcar entregado» disponible.
- **RGF-5** Corregir número o paquetería reinicia el seguimiento; una lectura en curso del número anterior no produce efecto (prueba de concurrencia `k/N`).
- **RGF-6** Eventos sin fecha o anteriores a `requestedAt − 24 h` ⇒ sin cambio de estado ni correo.
- **RGF-7** Las guías a mano previas en `guia`/`enviado` entran solas en el primer ciclo.
- **RGF-8** Con el interruptor apagado no sale ningún POST. Encendido: como mucho uno por guía, también con ciclos simultáneos y con timeout.
- **RGF-9** Se respetan los topes de §5; `shipping_provider='off'` ⇒ cero llamadas.
- **RGF-10** Guías de entrada, «recoger en Lak», «en persona» y guías compradas en el panel no cambian de comportamiento. «Entregado en persona» sobre una guía a mano sigue funcionando aunque ya tenga `carrierStatus`.

## 10. Preguntas al dueño (rige el valor por defecto)
1. ¿Permites que la tienda dé de alta en tu cuenta de Skydropx las guías hechas fuera (puede tener costo)? **Defecto: apagado**; solo importa si §0 muestra que sin alta no se siguen.
2. Guías que ya se entregaron hace tiempo: al encender esto el cliente recibe el correo «Entregado» con retraso y su plazo de reclamo corre desde que nos enteramos. **Defecto: sí, mismos correos.**
