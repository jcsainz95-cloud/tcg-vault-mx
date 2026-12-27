# Encargo: `arquitecto`, §CARDSHOW-BOLETOS — ratificar lo que dejó abierto E2b parte 2 («entregar»: QR, correos, consulta y reenvío)

Rol `arquitecto`. No tienes Bash: mides con Read/Grep; yo commiteo y mido tamaños. Es DINERO (avisos de dinero devuelto) y DATOS PERSONALES. La venta abre el 15-ene-2027.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`, cabeza `6d418137`). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx` (ahí solo lees `HECHOS.md:684-692`, lo que el dueño ya decidió: no se le vuelve a preguntar).
- A la vez trabaja en esa copia un `backend` construyendo E3 (§11 del anexo) en `backend/`: no toques nada suyo.
- Tus archivos: `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (anexo) y `docs/DECISIONES.md` (sección «§CARDSHOW-BOLETOS · Ratificación de E2a y decisiones para E2b», desde `:1453`; solo Grep + Edit, pesa 470 KB). ⛔ `PROJECT.md` y `docs/API_CONTRACT.md` (llenos).

## Qué pasó
`backend` construyó E2b parte 2 (commits `b9d2d814`, `1cda3d94`, `1d12cdb0`, `a13d6138`, `6d418137`; tablero en `docs/STATUS.md`, sección Backend). Dejó puntos POR RATIFICAR; añado dos míos (6 y 3-bis). Decide cada uno: «queda como está» o «cambia a …». No te propongo la respuesta.

1. **Reenvío con ficha mala.** `POST /card-show/tickets/resend` con `formToken` inválido o vencido responde `400 VALIDATION_ERROR` (`backend/src/modules/card-show/eventos/card-show-tickets.service.ts:61-63`). El anexo, línea 59, dice «siempre `202`».
2. **Reembolso hecho a mano.** Una fila `CardShowRefund` con `source: 'manual'` avisa a quien pagó Y manda alerta interna (`…/eventos/card-show-mail-queue.service.ts:190-213`). El anexo (§6, líneas 67-70) no dice a quién se avisa en ese caso.
3. **QR con variantes.** `ticketQrPng` prueba hasta 7 combinaciones (nivel de corrección y margen) hasta que el lector de `@zxing` lee el PNG (`…/eventos/card-show-qr.util.ts:60-75`). Medido por `backend`: 96 de 2000 no se leían al primer intento y 0 de 2000 con variantes.
   3-bis (mío). Si NINGUNA combinación se lee, hoy se envía la primera sin dejar rastro ni avisar a nadie (`:62-71`: `chosen ??= img`). ¿Qué debe pasar entonces? Es el boleto que el comprador enseña en la puerta.
4. **Rótulo del QR.** De quién es y para qué día va en el nombre del adjunto (`qr-<n>-<nombre>-<día|pase>.png`, anexo línea 43) y en el cuerpo del correo, no dentro de la imagen.
5. **Alertas internas de dinero.** Salen a `internalTo()` sin copia y descartan SIEMPRE cualquier buzón del dominio del tercero (regla M-89 que ya existía en `…/card-show/card-show-mail.service.ts:276-284`; ahora también en `:371-374`).
6. (mío) **`tickets/check`, boleto reservado de un evento cancelado.** El anexo, línea 58, dice «`pending` = `reserved` y compra `pending`», sin condición. El código responde `void` si el evento está cancelado, el boleto no tiene día o es de un año pasado, también cuando el boleto está `reserved` con compra `pending` (`…/eventos/card-show-tickets.service.ts:38-44`). ¿Cuál manda? Si manda el código, la línea 58 queda falsa.
7. **Correo de boletos sin llave de idempotencia.** Los avisos de dinero llevan llave del proveedor (`cs-refund:…`, `cs-alert:…`); el correo de boletos no: un corte justo después de que el proveedor acepta puede mandarlo dos veces (mismos QR; no mueve dinero). «Reenviar mis boletos» manda ese mismo correo a propósito. ¿Límite aceptado o debe llevar llave (y cuál)?

Para cada punto que CAMBIE: qué debe hacer `backend` (una frase), el criterio CSB que lo cubre o uno nuevo con su **Rojo**, y si cambia algo que ve el comprador o el dueño, el LITERAL del texto en `docs/DECISIONES.md`.

## Límites (los mido yo al recibir)
- Anexo: hoy 166 líneas / 35,271 B; tope **168 líneas / 35,400 B**. Corrige en su sitio la línea que quede falsa; lo demás (el porqué, los literales, los límites aceptados) va en `docs/DECISIONES.md`, que no tiene tope.
- ⛔ Añadir o quitar líneas ANTES de la 150 del anexo: `backend` construye §11 citando esos números de línea. Editar dentro de una línea sí.
- Cuida los Edit: ni líneas pegadas ni frases que desaparezcan al acortar; no borres encabezados.
- Si un punto cambia dinero o lo que el dueño decidió, PARA y dímelo como PREGUNTA AL DUEÑO con su valor por defecto; no lo decidas tú.

## Informe (≤ 12 líneas)
Por punto: decisión en una frase; línea del anexo tocada (antes → después) o «sin cambio»; qué le toca a `backend` y con qué rojo, o «nada». Archivos tocados. NO MEDIDO.
