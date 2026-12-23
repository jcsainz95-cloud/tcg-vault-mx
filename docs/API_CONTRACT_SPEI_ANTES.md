# API_CONTRACT_SPEI_ANTES — Condiciones para encender transferencias 💰
Tope 2027-01-05. Encender es del dueño. Completa `SPEI_PANTALLA` §2.5 y §6, `SPEI_EXCEDENTE` §2 y `POOL_T1` §4. Gates: `qa` + `seguridad-lead`.
**Ningún lote lleva migración ni toca `schema.prisma`**, ni crea endpoints o códigos; la única migración de la pila es la de SPEI-TTL-24 (`20270116000000_spei_ttl_24h`). Cada lote se revierte revirtiendo su publicación. Fuera: GEM-S3, SPS-7, SPQ-13 y el resto de `SPEI-BAJOS`.
## 0. Lotes (una cosa por publicación, HECHOS:537)
| Orden | Lote | Quién | Por qué |
|---|---|---|---|
| 1 | L1 vencido sin barrer | backend | Pone la guarda de correo que L3 usa |
| 2 | L2 saldo fuera de la transacción | backend | El más delicado; no depende de L1 |
| 3 | L3 reintento del correo y SA-Q2 | backend | Después de L1 |
| aparte | L4 bóveda sin pago y texto del 409 | frontend | En paralelo |
| aparte | L5 barra a 360 px | frontend | En paralelo; puede nacer de `production` |

L1–L3 tocan `spei.service.ts`: se construyen en serie. Se publica de uno en uno.
## 1. L1 — Vencido sin barrer (SPS-6, SPQ-12, SPS-8)
**El código difiere de la fila.** Con `reservedUntil = paymentExpiresAt` (así nace y se renueva, `orders.service.ts:1223,2006`), un vencido no es reusable (`heldAlive` falso, `:1197-1216`) y se sustituye: `201`, no `503`. El `503` pide `reservedUntil` futuro con plazo pasado: lo deja `extendBlockedReservation` (Stripe no dejó cancelar) o un sembrado de prueba (S1).
- V-1 Un `spei` con `paymentExpiresAt ≤ ahora` **nunca se reusa**, diga lo que diga `reservedUntil`: una condición en `isReusable` (`orders.service.ts:1208`), común a cuenta e invitado.
- V-2 Mismo carrito (cuenta, o invitado que manda su token vigente en `retryOfCheckoutToken`) ⇒ sustitución de siempre: `201` con pedido, CLABE, plazo y correo nuevos; el viejo `failed` y su PI cancelado; si no se puede cancelar, rige `POOL_T1`, **salvo** vencido con PI aún `requires_action` ⇒ `503 PAYMENT_PROVIDER_UNAVAILABLE`, cero escrituras (el `409` diría «en curso o cobrado»: falso); `processing`/`succeeded` ⇒ `409` sin `paymentMethod`. **A5** (cuenta e invitado con token): cancelar falla y se lee `requires_action` ⇒ `503`; `succeeded` ⇒ `409`; quitar la excepción. Que venció lo dicen detalle y `/pedido` (SP-4).
- V-3 Invitado **sin** token (lo normal, `SPEI_PANTALLA` §1): piezas `409 ITEM_UNAVAILABLE` hasta el barrido (≤ 15 min); accesorios, según existencias. Sin cambio. SPS-6 y SPQ-12 difieren por el token.
- V-4 Abono parcial sobre vencido: se **guarda** `speiReceivedCents` (da el motivo `partial_expired`) y **no sale correo**.
- V-5 Ningún correo con CLABE (pendiente, recordatorio, parcial) sale con el plazo cumplido: guarda única en `SpeiMailService`, sin dejar `OrderNotice`. El «venció» (`spei.templates.ts:186`) no cambia.
- V-6 El dinero del pedido sustituido se marca como hoy y no sale solo (HECHOS:539). Sustituir no manda «venció» (**aceptado**).
- V-7 (SA-Q1) Invitado, carrito **sin piezas**, token válido de su correo (pedido T, en cualquier estado): al crear, la misma `tx` anota en `AuditLog` (`order.guest_retry_claimed`, `entityId` T, `after.orderId` el nuevo, `createdAt` de la app). Bajo `lockReservationGate`, antes de decidir: anotación de T de menos de 2 min (`PI_ATTACH_WINDOW_MS`) con su pedido aún `pending` ⇒ `409 ORDER_SUPERSEDED` sin `details`, cero escrituras. Igual en tarjeta y SPEI, haya o no PI adjunto. Con piezas no se mira (ya dan `409 ITEM_UNAVAILABLE`, `POOL_T1` PT-2); la cuenta ya queda cubierta (puerta y búsqueda por `userId`).

Criterios, cada uno con su mutación:
- A1 Cuenta e invitado con token, plazo pasado y `reservedUntil` futuro, piezas y solo accesorios ⇒ `201`, otro `orderId`. Quitar V-1.
- A2 Vigente, mismo carrito ⇒ `200 reused`, misma CLABE. Invertir la comparación de V-1.
- A3 Parcial sobre vencido ⇒ recibido guardado, 0 correos `spei_partial`; tras barrer, 1 «venció» y marca `partial_expired`. Quitar V-5.
- A4 Parcial sobre vigente ⇒ 1 correo. Invertir V-5.
- A6 Dos a la vez, mismo token, solo accesorios, 10 por caso: SPEI (reserva pasada, futura, barrido) y tarjeta (pasada, carrito cambiado) ⇒ **50/50** un `201` y un `409 ORDER_SUPERSEDED`, 1 `pending`, apartado de 1 pedido. Piezas invitado **20/20** `201` + `409 ITEM_UNAVAILABLE`; cuenta, piezas y accesorios, **20/20** cada una con 1 `pending`. **Legítimo** (una petición sola), **10/10** por método ⇒ `201`: token sin anotación; anotación > 2 min o su pedido `failed`; en tarjeta, el token del `201` recién dado, carrito cambiado. Rojo: anotar el pedido nuevo como T ⇒ este último; no leerla ⇒ `201`+`201`; anotar solo si T era `pending` ⇒ barrido; quitar los 2 min o el `pending` ⇒ el `201`; mirarla con piezas ⇒ PT-2.
## 2. L2 — Saldo de Stripe fuera de la transacción (`SPEI-SALDO-EN-TX`)
Caminos: `markBalance` (`spei.service.ts:413`, candado bloqueante) y «Devolver» (`returnExcess`, `:553`). Indirectas, por lectura: en ambas `tx` solo hay `returnPlan` y auditoría (base de datos); `requestReturn` corre fuera; «resolver» y cuarentena ya leen fuera; el checkout solo llama `pendingCount`/`pendingTotal`. No hallé una tercera (S4).
- D-1 Orden: **huella** → leer saldo (sin transacción ni candado) → `tx` con el candado de hoy → releer huella → escribir solo si es igual.
- D-2 Huella del Customer: todas sus `SpeiBalanceReturn` (`id, status, amountCents, frozenCents, updatedAt`) y `SpeiExcess` (`id, status, amountCents, balanceCentsAtResolve`); sin `lastNoticeDays`.
- D-3 El cálculo (en vuelo, piso, resuelto, marca abierta) usa **las filas comparadas**, no una segunda consulta: hay escritores sin candado.
- D-4 Huella distinta ⇒ rollback y repetir desde D-1, máximo 3. Agotado: `markBalance` ⇒ `unknown` (webhook `200`; lo retoma el barrido de 04:30 UTC); «Devolver» ⇒ `503 BUSY_TRY_AGAIN` (`es.json:9978`).
- D-5 Lectura fallida ⇒ cero escrituras y el piso no baja. «Devolver» mira primero si ya existe `manual:{id}` (⇒ `repeated`); si no, `503 PAYMENT_PROVIDER_UNAVAILABLE` (`es.json:9975`).
- D-6 Sin cambio: candado `try` en «Devolver», fila antes de Stripe, llave `spei-return-manual:{id}`, códigos `409`. ⛔ Nada se devuelve solo.

Invariantes: DI-1 sin doble devolución (una fila por marca, una llave en Stripe). DI-2 sin doble marca (una `open` por Customer; lo devuelto o resuelto no se re-marca). DI-3 no se marca ni devuelve con un saldo leído antes del último cambio de ese Customer en la base.

- B1 `connection_limit=5`, lectura de saldo a 8 s, 5 eventos a la vez ⇒ cliente ajeno < 3 s, 0 `500`. Meter adentro la lectura de `:413`.
- B2 Igual con «Devolver» en 5 marcas de 5 clientes. Meter adentro la de `:553`.
- B3 Lectura A retenida; «Devolver» termina; se suelta A ⇒ 0 marcas nuevas, 1 devolución. Quitar la comparación de huella.
- B4 A lee 10,000; llega dinero y B marca 15,000; A sigue ⇒ 15,000. Misma mutación.
- B5 Lectura A retenida; «Marcar como resuelto»; A sigue ⇒ no reabre. Quitar `SpeiExcess` de la huella.
- B6 24 clics en «Devolver» ⇒ 1 fila, 1 reembolso. Quitar la comprobación de fila previa y hacer aleatoria la llave.
- B7 Lectura fallida ⇒ 0 escrituras, `frozenCents` intacto. Tratar el fallo como saldo 0.

**Hallazgo fuera del lote (NO MEDIDO):** «Marcar como resuelto» (`:597-611`) no mira si hay un «Devolver» en vuelo: podrías pagar por fuera lo que Stripe ya está devolviendo.
## 3. L3 — El correo «Transferencia pendiente» se reintenta solo (`SPEI-CORREO-REINTENTO`)
Hoy un fallo borra la marca (`spei-mail.service.ts:69-72`) y nadie vuelve a llamar (`orders.service.ts:2133`, `guest-checkout.service.ts:842`).
- C-1 Disparo: el barrido de 15 min, junto a los recordatorios (`order-reservation-sweep.service.ts:39`). Sin job nuevo.
- C-2 Candidatos: `spei`, `pending`, con PI, plazo futuro, ≥ 2 min de creados y sin `OrderNotice` `spei_instructions`. Con Stripe en `requires_action` e instrucciones, se envía por el mismo camino idempotente; monto = lo que falta (SP-29).
- C-3 Fallo de Stripe o del correo ⇒ siguiente pasada, hasta que venza; no detiene a los demás pedidos ni al barrido.
- C-4 El informe diario suma, solo si hay: «Transferencias sin correo de datos: N ({folios})» / «Transfer orders missing their details email: N ({folios})»: creados en las últimas 24 h, hace ≥ 1 h, no pagados y sin marca (`spend-digest.service.ts:125-136`).
- C-5 Sin botón ni pantalla. Más pedidos no piden trabajo manual (tope global 30, ajustable).

- C1 El correo falla al crear (cuenta e invitado) y luego funciona ⇒ 1 correo tras el barrido. Quitar la llamada de C-1.
- C2 Dos barridos a la vez ⇒ 1 correo. Enviar sin `sendOnce`.
- C3 Pagado o cancelado sin marca ⇒ 0 correos. Quitar el filtro de estado.
- C4 Stripe falla en el pedido A ⇒ B recibe el suyo. Quitar la captura por pedido.
- C5 Correo que siempre falla ⇒ el barrido termina bien y el folio sale en el informe. Quitar la línea de C-4.
- C6 (SA-Q2) `spei` vencido con reserva viva: antes de pagar no se dice «que espera tu transferencia» (es/en, cuenta e invitado). Decidir por `reservedUntil`.
## 4. L4 — Detalle con cuenta de un pedido sin pagar (`PEDIDO-TOTAL-PAGADO`)
Hoy `OrderShipmentBlock.tsx:41-53` dice «En tu bóveda» (`es.json:1614`) con solo `fulfillmentMode='vault'`. Se decide con `status`, que ya viaja; vale para tarjeta y transferencia.
| `status` | Bloque «Tu envío» |
|---|---|
| `settled` | como hoy |
| `pending`, plazo no vencido | «Aún no está en tu bóveda: entra cuando se registre tu pago.» / «Not in your vault yet: it goes in once your payment is recorded.», sin «Ver mi bóveda» |
| `spei` vencido, `failed`, `refunded`, `chargeback` | sin la sección de bóveda |

En `pending` y `failed` tampoco se pintan `order-vault-status` ni `order-vault-pieces`.
- E1 Cada fila, es/en: fuera de `settled`, 0 «En tu bóveda»/«In your vault». Quitar la condición de `status`.
- E2 `settled` (también con reembolso parcial) sin cambio. Ocultar el bloque siempre.
- E3 `error.ORDER_SUPERSEDED` (es/en) deja de decir «Tu carrito cambió»: textos en `DECISIONES` (SPEI-ANTES L1, ratificación). Volver al viejo ⇒ rojo.
## 5. L5 — Barra de pago a 360 px (`PAGO-BARRA-360-SPEI`)
Solo acomodo: **directo a `frontend`**, sin regla de contrato (`CheckoutPayBar.tsx:194-231`).
- F1 360 px, es, transferencia, invitado y cuenta: total entero (`scrollWidth ≤ clientWidth`), sin cruzarse con la caja del botón ni scroll horizontal; en inglés y a 390, sin recortes. Rojo antes del arreglo; quitarlo lo devuelve a rojo.
## 6. AUTO
L1: en la petición y el barrido. L2: webhooks y barrido diario reintentan solos; «Devolver» sigue siendo botón por decisión del dueño (HECHOS:539). L3: barrido de 15 min. L4/L5: sin proceso. Ante la duda no se marca ni se cancela.
## 7. Supuestos a medir antes de construir (si uno falla, PARAR)
- S1 (L1) Con ambas fechas pasadas hoy sale `201`; el `503` de `qa` y seguridad exige `reservedUntil` futuro. Reproducir ambos.
- S2 (L1) Stripe real deja cancelar un PI `requires_action` con abono parcial y el dinero vuelve al saldo.
- S3 (L2) Un reembolso de saldo `succeeded` ya está restado al leer el saldo.
- S4 (L2) Ninguna otra llamada a Stripe de SPEI ocurre con transacción abierta.
- S5 (L3) Producción envía con el adaptador que lanza error al fallar (`resend-mail.adapter.ts:47`), no con el que no envía.
- S6 (L3) El informe diario sale aunque su única novedad sea operativa; el barrido corre cada 15 min en producción.
- S7 (L4) Qué mandan `vaultStatus`/`vaultPieces` en `pending` y `failed`.
- S8 (L5) El defecto se reproduce en esta pila.
- S9 (L1, V-7) El token de un pedido `failed` (sustituido o barrido) aún valida; ninguna prueba o flujo espera `201` repitiendo el token viejo en < 2 min.
## 8. Lo que no se puede saber
Si un correo «enviado» llegó (rebote, spam, dirección mal escrita). Si el proceso muere entre reservar la marca y enviar, queda como enviado y no se reintenta (cerrarlo pide migración). Los fallos pasados solo dejan registro de servidor. SPEI con Stripe real no está medido.
## Preguntas al dueño
- **P-A1** Si una transferencia venció y el cliente vuelve a pagar, ¿le damos datos nuevos de una vez? **Por defecto: sí**, como con tarjeta.
- **P-A2** Si el correo con los datos falla, se reintenta solo y aparece en tu informe diario. ¿Quieres además un botón para reenviarlo? **Por defecto: no.**
