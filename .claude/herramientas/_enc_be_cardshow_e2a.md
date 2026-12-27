# Encargo: `backend`, §CARDSHOW-BOLETOS — etapa E2a (CREAR la compra: precio congelado, cupos con candado, idempotencia y PaymentIntent; SIN webhook ni correo)

Rol `backend`. DINERO y DATOS PERSONALES. Fecha del dueño: la venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`. Parte de la cabeza que encuentres (E1 ya está: servidor `a98c87ad`, pantalla `34c4d2cc`; puede haber encima un commit de `devops`). A la vez trabajan ahí un `arquitecto` (en `docs/`), `devops` y luego un `frontend` (en `frontend/`): tú solo `backend/` y tu sección de `docs/STATUS.md` (el archivo está en 150 líneas justas: no puede crecer). `git commit -- <rutas exactas>`; si git dice que el índice está ocupado, espera y reintenta. No escribas en la copia principal.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-cs2` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-cs2-pg`; puertos SOLO 61000-61499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (143 líneas, ENTERO por tramos). Tu parte: §1 (congelado al crear, `CS_TOTAL_CHANGED`, vida de la compra), §2 (qué se pide, menores, torneos fuera), §3 (compra de pases: `kind`, los 200 con candado, `expectedOnCancel` y `CS_TERMS_CHANGED`, de qué evento cuelga), §5 (`POST /card-show/orders`, idempotencia, `GET /card-show/orders/:id`, límites de compra, honeypot y `formToken`) y el primer renglón de §6 (PaymentIntent solo tarjeta, MXN, `metadata`). De diciembre siguen `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` §3.4, §4 y §5 y los criterios CSE-3.x (salvo torneos y boleto sin día) de `…_EVENTOS_CRITERIOS.md`: `Grep` + tramos.
Criterios tuyos, cada uno con su ROJO medido: CSB-5, CSB-7, CSB-8, CSB-9 (la parte de crear; el pago tardío es E2b), CSB-15 (ahora en la compra) y, de CSB-12, lo que toca a la compra (código y token fuera de logs, de la base salvo el hash, y de Stripe).

## Lo que NO entra (es E2b, otro encargo, justo después)
Webhook, conciliación, `paid`/`valid`, filas de reembolso, trabajos de vencidas y de correo, correo y QR, `tickets/check`, `tickets/resend`; interruptores y liga de compra de prueba (E3). Tras E2a una compra se puede CREAR (queda `pending`, boletos o pases `reserved`) pero nada la marca pagada. Para el público la venta sigue apagada: nadie puede prender el interruptor todavía; en tus pruebas enciéndelo directo en la base, como hizo E1.

## Arreglo previo de E1 (hallazgo; va primero y con su prueba roja)
`publicPass` (`card-show-boletos.service.ts`) manda `lastSaleDay` sacado de la primera edición aunque NO esté anunciada: una fecha de un evento sin anunciar viaja sin sesión en `offer` y `page` (§3: «fecha y sede, solo de ediciones anunciadas»). El arquitecto está diciendo ahora qué valor exacto va (te lo paso si llega mientras trabajas); lo mínimo, ya: que esa fecha no viaje. El panel (`pass-seasons`) sí la sigue viendo.

## Paso 0 (mide y repórtalo ANTES de construir; si algo contradice al contrato, PARA e informa)
1. El doble local de Stripe de la suite: cómo se crean y leen PaymentIntent en pruebas. ⛔ Stripe real, ⛔ llaves de la sesión.
2. Cómo reconoce HOY el webhook de la tienda sus pagos (`backend/src/modules/payments/`): qué pasaría hoy si llega un evento de un PaymentIntent con `metadata.kind = 'card_show'` (¿lo ignora, falla, toca un pedido?). Solo mídelo, con `fichero:línea`: en E2a NO se cambia `payments/`.
3. La secuencia `card_show_order_number_seq` y cómo sale `number`; qué campos entran en `requestHash` y cómo se normalizan.
4. Qué candado usarás para el cupo por día y para los 200 pases, y por qué no admite dos ganadores (mira `runSerializable` y el candado de cupo que ya existe en el módulo).
5. Para E2b, solo medir y sin instalar nada: cómo manda adjuntos o imágenes incrustadas `CardShowMailService`, y si `backend/package-lock.json` ya trae alguna librería que genere QR.

## Reglas de dinero y datos
- El precio SIEMPRE lo calcula el servidor (`dayPrice`, temporada); del cuerpo solo se compara `expectedTotalCents`. Centavos enteros. Total, precio por boleto o pase, `priceTier`, `dayId` y `onCancel` quedan congelados al crear.
- Cupo por día y los 200: cuentan `reserved` vigentes y `valid`; un `reserved` vencido libera. 20 compras a la vez ⇒ exactamente las que caben, nunca una más.
- Menores de 12: no existen en el cuerpo (ningún campo, ninguna fila). 12 a 17: `isMinor` + `guardianConsent`. Quien paga no puede ser menor.
- Ni el código del boleto o pase ni el token de la compra se guardan en claro, ni salen en logs, auditoría o `metadata` de Stripe. Ningún correo, nombre o teléfono real en pruebas ni en el repo.
- `payments/`, `orders/`, `inventory/` de la tienda: 0 cambios en E2a.

## Pruebas
Rojo primero. Reloj inyectado. Concurrencia REAL contra Postgres (20 a la vez) para CSB-8 y CSB-9. 0 `expect` quitados o cambiados en pruebas existentes (si el contrato obliga a cambiar una: `fichero:línea`, antes y después). Sin `new RegExp` armado con argumentos en pruebas. Suites `card-show*` completas, unitarias, `tsc` y lint en verde. `backend/prisma` NO cambia: si crees que falta una columna, PARA e informa (la migración aún no está publicada y la decide el arquitecto).

## Informe (≤ 14 líneas)
Paso 0 con `fichero:línea`; SHA en orden (el último, de código, SIN `[skip ci]`); k/N de cada criterio con su rojo; pruebas existentes tocadas; POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
