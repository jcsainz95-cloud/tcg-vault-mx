# Encargo: `backend`, §CARDSHOW-BOLETOS — etapa E2b, parte 1 de 2: COBRAR (avisos de Stripe, compra pagada, pago tardío, reembolsos y disputas, trabajos de reloj). SIN correo ni QR

Rol `backend`. DINERO y DATOS PERSONALES. La venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza que encuentres (E1, E2a y los ajustes ya están). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. A la vez trabaja ahí un `frontend` (en `frontend/`): sus cambios, commiteados o no, no son tuyos. Tú solo `backend/` y tu sección de `docs/STATUS.md` (150 líneas justas: sustituye). Commits con rutas explícitas; no haces push.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-cs4` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-cs4-pg`; puertos SOLO 61000-61499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (144 líneas, varias muy largas: por tramos). Tu parte: §1 línea 16 (vida de la compra y pago tardío por RELOJ y bajo candado), §3 línea 34 (los 200), §5 líneas 54-55 y 62 (`entry.reason`, `clientSecret`, 5 pagos rechazados), §6 líneas 65-69 (todo), §7, y los criterios CSB-6, CSB-9 (pago tardío sin lugar), CSB-10, CSB-31 (la fila `auto` y sus marcas; el envío del aviso es la parte 2), CSB-35, CSB-36 y CSB-37. Lo no dicho sigue en `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` §5 (líneas 239-256). Motivos y descartes: `docs/DECISIONES.md`, sección `## §CARDSHOW-BOLETOS` al final (solo Grep).

## Qué construyes (cada punto con su prueba, ROJA antes)
1. **Un solo desvío en `payments/`** (§6 línea 66): en `handleEvent` (`backend/src/modules/payments/payments.service.ts:211`), dentro del `try` y antes del `switch`, hacia un puerto que vive en `card-show/`. Toda la lógica nueva va en `card-show/`. Es del Card Show si `metadata.kind = 'card_show'` o si su PaymentIntent es de una compra (así se reconocen reembolsos y disputas, que no traen `metadata`). La tienda no ve esos avisos y los suyos no cambian en nada. Solo tipos de `security/stripe-webhook-events.txt`, escritos como `case '…':` (lo único que lee `./scripts/check-stripe-webhook-events.sh`, que debe seguir en rc 0). Tipo no nombrado ⇒ se da por recibido. Puerto sin conectar ⇒ el aviso `card_show` falla para que Stripe reintente.
2. **Compra pagada** (§6 línea 67, CSB-6, CSB-10): `succeeded` verifica monto y moneda ⇒ `paid`, boletos o pases `valid`, `ivaCents` congelado, `stripeFeeCents` real (con reintento si aún no está), contacto dado de alta como dice EV §5, y la compra queda EN COLA de correo (`mailNextAttemptAt`); el envío es la parte 2. Tres entregas del mismo aviso ⇒ un solo cambio. Monto o moneda distintos ⇒ reembolso entero, sin boletos. `payment_failed` ⇒ `failureReason`; `canceled` ⇒ `expired` si seguía `pending`; 5 pagos rechazados, contados en Stripe, vencen la compra.
3. **Pago tardío** (§1 línea 16, CSB-9, CSB-31, CSB-36): una compra vencida POR RELOJ, aunque siga `pending`, se decide bajo el mismo candado de las compras: se honra solo si aún cabe y se cumplen las condiciones de esa línea; si no, reembolso `auto` (fila con ese origen, sin `paidAt`, con sus marcas de aviso pendientes). Nunca dos ganadores del último lugar.
4. **Reembolsos y disputas** (§6 líneas 67-68, CSB-35, CSB-37): ante cualquier aviso de reembolso se LISTAN los reembolsos del PaymentIntent en Stripe y se deja una fila por reembolso (única por su id). Suma igual al total ⇒ `refunded`; parcial ⇒ siguen valiendo. Los del sistema se reconocen por su `metadata`; sin ella, `manual` con alerta interna pendiente. Fallido o cancelado ⇒ `reversedAt`, vuelve el estado anterior y alerta con el monto. Disputa: abierta, ganada (también `funds_reinstated`), perdida y consulta, como dice la línea 67. Reembolso o disputa que llega antes que el cobro ⇒ primero se registra el cobro. `card_show` sin compra ⇒ lo de la línea 67.
5. **Trabajos de reloj** (§6 línea 69): cada minuto, compras vencidas (consultando antes su PaymentIntent); cada 5 min, conciliación de las `pending` contra Stripe con la MISMA transición idempotente (un aviso que nunca llegó se cobra por aquí, CSB-10).
6. **Tres ajustes chicos del contrato:** (a) `clientSecret` nunca `''`: sin él `503 PAYMENT_PROVIDER_UNAVAILABLE`; `null` cuando la compra ya cerró sin cobro (`backend/src/modules/card-show/eventos/card-show-payments.service.ts:23` y `:28`; §5 línea 55). (b) `page` añade `entry.reason` solo con `onSale=false` (§5 línea 54). (c) Primera edición cancelada ⇒ `noEdition`, también antes de abrir (§3 línea 31, CSB-29): mira si `backend/src/modules/card-show/eventos/event-sales.util.ts:158-162` ya lo hace; si no, hazlo tú y cambia por contrato las expectativas que fijan `closed`.

## Lo que NO entra (parte 2, justo después)
Enviar correos (boletos con QR, aviso de reembolso, alertas internas), generar el QR, `tickets/check`, `tickets/resend`. Aquí cada cosa que debe avisar queda MARCADA para la cola y probada como pendiente. Tampoco: interruptores y liga de prueba (E3), cancelar evento (P2).

## Paso 0 (mide y repórtalo ANTES de construir; si algo contradice al contrato, PARA e informa)
1. `handleEvent` hoy: dónde se marca el aviso como procesado, qué pasa si el manejador lanza, y qué hace hoy con un PaymentIntent `card_show` (`fichero:línea`).
2. El doble local de Stripe de la suite: cómo se simulan avisos, reembolsos listados, disputas y la comisión del cobro. ⛔ Stripe real, ⛔ llaves de la sesión.
3. De dónde saca hoy la tienda la comisión real de un cobro y el IVA congelado; reutilízalo.
4. El candado de cupo de E2a y cómo lo toma la decisión del pago tardío sin interbloqueos con una compra que llega a la par.
5. Cómo registra la tienda sus trabajos de reloj y qué garantiza que dos procesos no hagan lo mismo a la vez.
6. `backend/prisma` NO cambia (la migración ya trae `auto` y las tres marcas de aviso). Si crees que falta una columna: PARA e informa.

## Reglas de dinero y datos
- Centavos enteros. Nada se recalcula al cobrar: manda lo congelado en la compra. Toda transición es idempotente y se puede repetir (aviso repetido, trabajo repetido, reinicio a media transición).
- Todo reembolso que cree el sistema lleva llave de idempotencia y `metadata`, y nunca excede lo cobrado menos lo ya devuelto.
- En `payments/` cambia SOLO el desvío. 0 `expect` cambiados en las suites de `payments`, `orders` e `inventory`; córrelas completas y da su k/N.
- Ni el código de un boleto o pase, ni el token de la compra, ni correos, nombres o teléfonos en logs, auditoría o `metadata` de Stripe. Datos de prueba inventados.

## Pruebas
Rojo primero. Reloj y Stripe de prueba inyectados. Concurrencia REAL contra Postgres para CSB-36 (varias rondas; di k/N). CSB-35 contra la aplicación ARMADA (el módulo real con su puerto conectado), no contra el servicio suelto. Avisos fuera de orden y repetidos. Sin `new RegExp` armado con argumentos. Al final: integración COMPLETA (todas las suites, no solo `card-show*`), unitarias, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint, con `NODE_ENV=test`; huellas FS-12 sin cambio.
Si tu contexto se acerca al límite, PARA en un punto cerrado (commit hecho) y di cuáles quedaron: es mejor que entregar a medias.

## Informe (≤ 14 líneas)
Paso 0 con `fichero:línea`; SHA en orden (el último, de código, SIN `[skip ci]`); k/N de cada criterio con su rojo; pruebas existentes tocadas (una por una); POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
