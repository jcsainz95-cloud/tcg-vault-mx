# Encargo: `backend`, §EVIDENCIA-L6 — L6-Q4: la suite `price-evidence-l6` choca con el límite de peticiones (solo PRUEBAS; cambio PEQUEÑO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l6`, rama `claude/evidencia-l6`; cabeza de partida: la del mensaje de arranque. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-l6q4`; datos de Postgres: `/var/tmp/be-l6q4-pg`; puertos SOLO 61500-61999.

## El hallazgo (dicho por `qa` el 2026-12-26; reprodúcelo PRIMERO)
`backend/test/integration/price-evidence-l6.e2e-spec.ts` corrido ENTERO da 56/60 en 3/3 corridas: 4 casos `C1` / `C1-C2 (c)` reciben HTTP 429 en el carrito (`POST /checkout/guest/quote`: `@Throttle({ default: { ttl: 60_000, limit: 30 } })`, `backend/src/modules/orders/guest-orders.controller.ts:41`); las otras 4 superficies de esos casos dan 106000. Esos casos solos (`-t '\(c\)'`) pasan 5/5. Igual sobre `db5bb84f` (L6 antes de la unión): no lo trae la unión. El 24 de diciembre el archivo pasó entero en las dos compuertas, con la máquina más cargada: depende de lo rápido que corra.

## Qué haces
1. Reprodúcelo: archivo completo, 3 corridas; k/N y duración de cada una.
2. Arréglalo EN LA PRUEBA, con el mecanismo que ya usen otras suites del repo para no chocar con ese límite (búscalo: `grep -ln "ThrottlerGuard\|ThrottlerStorage\|X-Forwarded-For\|x-forwarded-for" backend/test`), y di cuál es y en qué suite lo viste.
3. ⛔ Código de producto (`backend/src`): el límite de 30 por minuto al visitante es una protección real y se queda como está. ⛔ quitar o debilitar un `expect`; ⛔ `skip`; ⛔ esperas fijas para dejar pasar el minuto; ⛔ reintentar el 429 en bucle; ⛔ bajar el número de casos.
4. Si ningún mecanismo existente sirve sin tocar producto, PARA e informa con opciones.
5. Mide el mismo riesgo en las demás suites `price-evidence-*` y `sibling-reference*`: cuántas llamadas a `guest/quote` hace cada archivo en una corrida (si alguna pasa de 30 en un minuto, dilo; no las cambies sin decirlo).

## Candado (lo pidió `qa`)
El archivo completo en verde 3/3, con cada corrida en MENOS de 60 s (di la duración). Y todas las `price-evidence-*` más `sibling-reference*` en los dos órdenes: k/N. `tsc --noEmit` 0.

## Git
Primero tu sección de `docs/STATUS.md` (una línea sobre L6-Q4, sin crecer el archivo: 149 de 150 líneas hoy), commit `[skip ci]` solo de esa ruta. Después UN commit con el arreglo (solo archivos bajo `backend/test`), SIN `[skip ci]`. `git diff --stat <cabeza de partida> -- backend/src backend/prisma` debe quedar vacío.

## Informe (≤ 9 líneas)
Reproducción (k/N, duración); causa en una línea; mecanismo usado y de qué suite lo tomaste; `expect` antes y después (número; 0 quitados); candado (3/3 y duraciones); las demás suites (llamadas a `guest/quote` por archivo); los dos órdenes (k/N); tus SHA; limpieza hecha.
