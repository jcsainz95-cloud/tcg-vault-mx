# API_CONTRACT_PEDIDOS_FALLIDOS · Motivo del pedido fallido + correo de recuperación (§PEDIDOS-FALLIDOS)

Origen: HECHOS 2026-12-06 (opción B). Módulos `orders`/`payments` ⇒ gates `qa` + `seguridad-lead`. Decisión de fondo: `DECISIONES.md §PEDIDOS-FALLIDOS`. Prefijo de criterios: **PF-**.

## 1. Modelo de datos (migración ADITIVA, sin backfill)
- `enum OrderFailureReason`: `expired` (no terminó de pagar; barrido 60 min), `bank_declined` (el banco/Stripe rechazó), `canceled` (PI cancelado), `superseded` (reinició el checkout), `internal_error` (compensación interna), `other`.
- En `Order` (todas NULL por defecto): `failureReason OrderFailureReason?`, `failureDetail String? @db.VarChar(40)`, `failedAt DateTime?`, `recoveryEmailSentAt DateTime?`.
- `failureDetail`: SOLO el código de Stripe en minúsculas (`decline_code`, si no `code`), validado `^[a-z0-9_]{1,40}$`; si no cumple ⇒ `null`. ⛔ Nunca `message`, PAN, BIN, titular, correo ni IP.
- Índice parcial por SQL crudo: `(failedAt) WHERE status='failed' AND "recoveryEmailSentAt" IS NULL AND "failureReason" IN ('expired','bank_declined')`.
- Pedidos fallidos anteriores quedan con `failureReason = null` ⇒ la UI dice «Sin motivo registrado». ⛔ No se infiere ni se rellena el pasado.

## 2. Escritor único
`failPendingOrder(tx, orderId, { reason, detail? })`: el parámetro `reason` es OBLIGATORIO (el compilador obliga a cada llamador). Mismo `UPDATE` con CAS (`WHERE id AND status='pending'`) fija `status='failed'`, `failureReason`, `failureDetail`, `failedAt=now()`. Quien pierde el CAS no cambia nada (el primer motivo gana, nunca se pisa). `test/orders.failed-writer-lock.spec.ts` se amplía: ningún otro archivo escribe `failureReason|failureDetail|failedAt`; `recoveryEmailSentAt` solo lo escribe el servicio de recuperación (§4).

| Llamador | `reason` | `detail` |
|---|---|---|
| `releaseReservation` (orders.service:1011) | `internal_error` | null |
| sustitución (orders.service:1196) | `superseded` | null |
| barrido TTL (orders.service:1353) | `expired` | null |
| webhook `payment_intent.payment_failed` | `bank_declined` si `last_payment_error.type='card_error'`; si no, `other` | `last_payment_error.decline_code ?? .code` |
| webhook `payment_intent.canceled` | `canceled` | null |
| settle-line:267 (otro pendiente del mismo comprador al liquidar) | `superseded` | null |

`onPaymentFailed/onPaymentCanceled` reciben hoy solo el id: el webhook (payments.service:225/229) pasa también `last_payment_error` (solo `type`, `code`, `decline_code`; el resto se descarta). `failAndRelease` deja de recibir `cause` como cadena de log.

## 3. API admin (aditiva; roles como hoy: staff)
- `GET /admin/orders` y `GET /admin/orders/:id` suman: `failureReason` (enum|null), `failureDetail` (string|null), `failedAt` (ISO|null), `recoveryEmailSentAt` (ISO|null). Presentes en todos los estados (null si no aplica); el panel los muestra solo con `status='failed'`.
- Query nuevo `GET /admin/orders?failureReason=<enum>` · clase **E** de C-EQ-1 (`Object.values(OrderFailureReason)`; vacío ⇒ sin filtro; otro valor ⇒ `400` sin eco). Fila nueva en el REGISTRO de `enum-query-axes.e2e-spec.ts` (trinquete +1). Combinable con `status`.
- La frase en español/inglés la pone el FRONT (`messages`), no el backend. Mapa de `failureDetail` (cualquier otro código ⇒ frase genérica «El banco rechazó el pago»):
  `insufficient_funds` Fondos insuficientes · `card_declined`/`generic_decline`/`do_not_honor` Tarjeta rechazada por el banco · `expired_card` Tarjeta vencida · `incorrect_cvc`/`incorrect_number`/`invalid_cvc` Datos de tarjeta incorrectos · `authentication_required`/`payment_intent_authentication_failure`/`authentication_not_handled` Falló la verificación 3D Secure · `processing_error` Error de procesamiento del banco · `lost_card`/`stolen_card`/`fraudulent`/`pickup_card` ⇒ SOLO «El banco rechazó el pago» (no se revela el motivo).
- Frases por `failureReason`: `expired` «No terminó de pagar (venció la reserva de 60 min)» · `canceled` «Pago cancelado» · `superseded` «Reinició el checkout (otro pedido lo reemplazó)» · `internal_error` «Error interno (se liberó la reserva)» · `other` «Otro motivo» · null «Sin motivo registrado».

## 4. Correo de recuperación (automático, sin intervención)
**Disparo (a):** cron cada 10 min (`OrderRecoveryMailJob`, mismo patrón de los jobs existentes), lote ≤ 50. Elegible si `status='failed'`, `failureReason IN (expired, bank_declined)`, `recoveryEmailSentAt IS NULL` y `failedAt` entre hace 30 min y hace 24 h (el retraso de 30 min deja que el comprador reintente solo; pasadas 24 h ya no se envía y no se reintenta más). `superseded`, `canceled`, `internal_error`, `other` ⇒ nunca.
**Reglas de exclusión (todas se evalúan al enviar; cualquiera ⇒ se omite en silencio):**
1. Interruptor `order_recovery_email_enabled` apagado.
2. El mismo correo (invitado: `guestEmail`; con cuenta: `user.email`, normalizado) tiene un pedido pagado (`status` distinto de `pending|failed`) creado DESPUÉS del fallido.
3. Otro correo de recuperación a ese correo en los últimos **7 días** (consulta por `recoveryEmailSentAt` de pedidos del mismo correo).
4. Baja registrada: `CardShowLead.unsubscribedAt IS NOT NULL` o `suppressedUntil > now()` para ese correo (única lista de bajas que existe hoy; no hay lista global: ver DECISIONES).
5. Usuario con cuenta borrada/suspendida, o sin correo.
6. Tope duro de seguridad: 30 correos/día en total (constante; al llegar, el job se detiene hasta el día siguiente y registra un `warn`; nada pendiente para el dueño).
**Reintento (b):** el servicio RESERVA con CAS (`UPDATE … SET recoveryEmailSentAt=now() WHERE id AND status='failed' AND recoveryEmailSentAt IS NULL`; solo el ganador envía ⇒ máximo UNO por pedido aunque corran dos instancias). Si el proveedor de correo lanza error ANTES de aceptar, se libera la reserva (`recoveryEmailSentAt=null`) y el siguiente ciclo reintenta hasta que se cumpla la ventana de 24 h. Duda de datos (c): correo ausente/ inválido ⇒ se omite sin marcar nada y sin lista de pendientes. Crecimiento (d): todo se deriva del pedido; sin tablas a mano.
**Contenido:** solo transaccional. Asunto «Tu pago en TCG HUNT no se completó» (en: «Your TCG HUNT payment didn't go through»); idioma `order.locale ?? user.locale ?? 'es'`; referencia `orderNumber`; hasta 5 nombres de producto SIN precios, sin importes, sin motivo del banco, sin promociones ni descuentos; un botón «Intentar de nuevo»; pie: «Es un aviso único sobre tu compra; no te enviaremos más». ⛔ Sin píxeles de seguimiento ni UTM. ⛔ No se promete precio ni disponibilidad («los precios y la disponibilidad se confirman al pagar»).
**Envío best-effort POST-job:** fallo del correo nunca afecta al pedido; se loguea sin PII (solo `orderId`).

## 5. Enlace «Intentar de nuevo»
`{APP_BASE_URL}/{locale}/reintentar?t=<token>`.
- Token sin estado: `v1.<orderId>.<expEpochSec>.<HMAC-SHA256>` con clave derivada del secreto de servidor existente con etiqueta de propósito `order-retry` (⛔ distinta del token de seguimiento `OrderAccessToken`, que expone el pedido; ⛔ sin secreto nuevo en env si ya existe uno derivable). TTL **72 h**. Solo sirve para el endpoint de abajo. No es de un solo uso (reproducirlo solo devuelve el mismo carrito sin PII).
- `POST /orders/retry/resolve` · público · body `{ token }` ⇒ `200 { items: [{ productRef, name, qty, available: bool, availableQty }] }`. Sin precios, sin correo, sin dirección, sin `orderId`. Token inválido, vencido o falsificado ⇒ el mismo `404` genérico (sin oráculo); comparación en tiempo constante. Throttle 20/min por IP. `available` se mide al llamar (lo liberado puede haberse vendido).
- Front `/reintentar`: lee `t`, lo quita de la URL (`history.replace`), `Referrer-Policy: no-referrer`, `noindex`; llama al endpoint; mete en el carrito las líneas disponibles (cantidad = `min(qty, availableQty)`), muestra las no disponibles como «Ya no disponible» y lleva al carrito/checkout. Si nada está disponible: mensaje y enlace al catálogo. El invitado vuelve a escribir su correo en el checkout (no se precarga). Los precios son los vigentes al cotizar en el checkout.
- ⛔ No se reanuda el pedido viejo ni su PaymentIntent: se crea un checkout nuevo normal.

## 6. Interruptor (Configuración)
`order_recovery_email_enabled` (booleano en `ConfigSetting`, **default ON** si no hay fila). Entra en `SettingKey` + `SETTING_DTO_MAP` (`PUT /admin/settings`); en Configuración, sección Pedidos: «Enviar correo de recuperación a quien no terminó de pagar». Es atajo opcional de apagado; ningún flujo depende de que el dueño lo toque.

## 7. Criterios de aceptación
**Backend**
- PF-1 Migración aditiva: enum + 4 columnas NULL + índice parcial; `prisma migrate` en BD vacía y con datos; filas viejas intactas (`failureReason IS NULL`). Paridad de enum Prisma↔TS en verde.
- PF-2 `failPendingOrder` exige `reason`; los 6 llamadores de §2 pasan el motivo de la tabla; el motivo se escribe en la MISMA sentencia del CAS. Lock-test ampliado en verde (solo ese helper escribe `failureReason|failureDetail|failedAt`).
- PF-3 Carrera: con dos escritores simultáneos (webhook `canceled` vs barrido) solo uno gana y el motivo es el del ganador; el perdedor no lo pisa (`k/N` repeticiones).
- PF-4 `failureDetail` solo si cumple `^[a-z0-9_]{1,40}$`; un `last_payment_error` con `message`/PAN en el payload JAMÁS llega a la BD ni al log (prueba con payload hostil).
- PF-5 `GET /admin/orders` y `/:id` devuelven los 4 campos; `failureReason=<enum>` filtra; valor inválido ⇒ `400` sin eco; fila C-EQ-1 registrada (clase E).
- PF-6 El job envía a un `expired` y a un `bank_declined` elegibles y NO a `superseded|canceled|internal_error|other`.
- PF-7 Máximo 1 por pedido: dos ejecuciones concurrentes ⇒ 1 correo (`k/N`); fallo del proveedor antes de aceptar ⇒ reserva liberada y reintento en el siguiente ciclo; tras 24 h ya no se reintenta.
- PF-8 Exclusiones: pedido pagado posterior del mismo correo ⇒ no envía; otro correo de recuperación en 7 días ⇒ no envía; `CardShowLead` dado de baja/suprimido ⇒ no envía; interruptor apagado ⇒ no envía; tope 30/día respetado.
- PF-9 Correo: es/en por `order.locale`; sin precios, sin motivo del banco, sin promo; el enlace lleva token válido 72 h.
- PF-10 `POST /orders/retry/resolve`: token válido ⇒ líneas con `available` correcto; vencido/falsificado/ajeno ⇒ mismo `404`; respuesta sin PII ni precios; throttle activo; un pedido ajeno nunca se obtiene manipulando el token (HMAC).
- PF-11 Un pago tardío (`succeeded` tras `failed`) que liquida el pedido NO dispara correo (el CAS de envío exige `status='failed'`).
**Frontend**
- PF-12 Lista de pedidos: columna/etiqueta «Motivo» con la frase en español para cada `failureReason` y `failureDetail`; null ⇒ «Sin motivo registrado»; filtro por motivo. Detalle: motivo, código técnico secundario y «Correo de recuperación enviado el …» o «No enviado».
- PF-13 `/reintentar`: token fuera de la URL tras cargar, `noindex`, `no-referrer`; reconstruye el carrito solo con lo disponible; no disponible visible; 404 genérico ⇒ mensaje amable con enlace al catálogo; es/en; móvil 360 px.
- PF-14 Interruptor en Configuración (sección Pedidos) con su texto.
**QA** (con N): PF-1..PF-14 con evidencia; E2E: pedido vencido por TTL ⇒ motivo «No terminó de pagar» en panel y 1 correo a los 30 min; pago rechazado con tarjeta de prueba `4000000000009995` (fondos) ⇒ «Fondos insuficientes»; reintentar desde el enlace ⇒ carrito con ítems disponibles.
**Seguridad-lead:** sin PII/secretos en `failureDetail`, logs ni correo; token HMAC de propósito único, sin oráculo; sin enumeración por `/orders/retry/resolve`; el correo no puede usarse para enviar a terceros (destino SIEMPRE el correo guardado en el pedido); rate-limit; dinero intacto (el flujo no toca importes).
