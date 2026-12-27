# Encargo: `frontend`, §CARDSHOW-BOLETOS — ajustes de la enmienda 5 (reenvío sin pista de quién compró, dos textos y la liga fija a «Reenviar mis boletos»)

Rol `frontend`. Trabajo CORTO y sin pila: no levantas servidor ni base de datos. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas).

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza que encuentres. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. A la vez trabaja ahí un `backend` (en `backend/`): verás archivos suyos sin commitear; no son tuyos, no los toques ni los commitees. Tú solo `frontend/` y tu sección de `docs/STATUS.md` (150 líneas justas: sustituye; mira `git diff -- docs/STATUS.md` antes de commitearla y, si trae cambios fuera de tu sección, no los commitees y dímelo). Commits con rutas explícitas; no haces push.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-cs5` (con `tmp` como `TMPDIR`). Sin puertos. Trabaja sobre un `git archive` de la cabeza COMMITEADA en tu carpeta (no sobre el árbol compartido) y trae solo tus archivos de vuelta.

## Contrato (manda)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` de esa copia (148 líneas muy largas: por tramos), enmienda 5, commit `8f102a8e`: §5 líneas 58 y 59 (`tickets/check` y `tickets/resend`), §8 «E2 además» y los criterios CSB-41 y CSB-42; los textos, en `docs/DECISIONES.md` (busca con `Grep` «5 · Textos de `boleto`» y «5 · Reenvío»; ese archivo pesa 450 KB: nunca lo abras entero).

## Qué cambias (cada punto con su prueba, ROJA antes)
1. **El reenvío ya no distingue «buzón».** El servidor responde siempre `202`, también pasado el límite por correo; el único `429` es el de IP y trae `Retry-After`. Quita `RESEND_COPY.mailbox` (`frontend/src/content/card-show-ticket.ts`) y en `frontend/src/app/card-show/reenviar/ResendClient.tsx` (`failureText`) usa `tooMany` SOLO con `429` y `retryAfter`; cualquier otro fallo, `failed`. ROJO: un `429` sin `Retry-After` que diga «Ya pediste varios reenvíos para ese correo».
2. **Texto `done` del reenvío**, exacto: «Si hay boletos con ese correo, te los volvemos a enviar; cada correo admite hasta 3 envíos por hora. Revisa tu correo y la carpeta de spam en unos minutos. Si no llega, revisa que sea el correo con el que compraste o inténtalo en 1 hora.»
3. **«Qué sigue», boleto del día** (`TICKETS_COPY.next.forward` en `frontend/src/content/card-show-buy.ts`), exacto: «Reenvía a cada quien sus boletos: hay un QR por persona y por día.» El del pase se queda: «Reenvía a cada quien su pase.»
4. **Liga fija en la página pública.** `/card-show` (`frontend/src/app/card-show/_page/PublicPage.tsx`) enseña SIEMPRE «¿Ya compraste? Reenviar mis boletos» hacia `/card-show/reenviar`, haya o no venta (agotado, cerrada, sin evento). Hoy con la venta cerrada no hay camino desde ahí. Enlace de carga completa, mínimo 44 px de alto, y que no compita con el botón de comprar. ROJO: página sin venta que no trae la liga.
5. **Comentario viejo:** quita de `frontend/src/lib/api/card-show-tickets.ts` la frase «El contrato no nombra los campos…»: ya los nombra (§5 línea 58). Comprueba que lo que lee la pantalla es justo esa lista y que «Usadas N de M» sale de `used` y `entries`.

## Lo que NO entra
Interruptores, «ver ventas», asistentes y liga de prueba (E3); todo P2. Nada de `backend/`.

## Pruebas
Rojo primero. Las pruebas existentes que fijan los textos viejos se cambian por contrato y se listan una por una en el informe. Sin `skip`/`only`, sin `new RegExp` armado con argumentos. Corre vitest de `src/app/card-show` y `src/content` completos, `tsc` y lint. Si añades o cambias una prueba de Playwright con `mockOnly`, dímelo (el censo lo recuenta `devops`). NO compiles la tienda ni corras Playwright (la máquina va llena; las pantallas las recorren después las revisiones): la liga nueva se prueba con vitest.

## Informe (≤ 8 líneas)
SHA en orden (el de `docs/STATUS.md` con `[skip ci]` ANTES; el último, de código, SIN `[skip ci]`); rojo k/N por punto; pruebas existentes cambiadas (una por una); NO MEDIDO; limpieza (`fe-cs5` borrada, sin procesos tuyos).
