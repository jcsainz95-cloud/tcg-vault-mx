# Encargo: `frontend`, §MESA-ALZA — arreglo corto F5: si la carta cambió y su fila ya no está a la vista, decirlo arriba de la lista

Rol `frontend`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas; se cumplen todas, incluida la de `TMPDIR`).

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`, cabeza `e1c03139`. ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Sin `push`.
- Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-alza2` (créala; ahí tu copia de trabajo, tu `tmp` y tus `node_modules` copiados con `cp -a` desde `/home/user/tcg-vault-mx/frontend/node_modules`). Puertos SOLO 60500-60999. Bórrala al terminar.
- En la máquina trabajan otros dos agentes (puertos 62000-62999): no detengas nada suyo. Antes de un `next build`: `pgrep -fc 'next/dist/bin/next'` debe dar 0; si no da 0, NO compiles (lo hará la CI) y dilo en tu informe.

## Qué
Contrato `docs/API_CONTRACT_MESA_ALZA.md` (109 líneas: léelo ENTERO), sección «Señales para la pantalla», último punto, y la fila nueva de «Textos»:
> `409 CONCURRENT_UPDATE` al decidir (`approve` o `adjust`): recarga como `refresh()`, borra aviso y cifra del alza y muestra en la fila `errors.cardChanged`. Si tras recargar esa fila ya no está a la vista (la solicitud salió de la pestaña o de las vivas), muestra arriba de la lista, como advertencia (`role="alert"`, no el verde de éxito), `errors.cardChangedGone`. Nunca reenvía solo.

Hoy (`frontend/src/app/[locale]/(admin)/admin/m5/M5View.tsx:605` y `:1995`) el aviso solo existe dentro de la fila: si la solicitud ya no está en la pestaña abierta, quien atiende no ve nada. Construye SOLO eso:
1. Clave nueva `admin.m5.flow.f2.revise.errors.cardChangedGone`, es y en EXACTOS como en la tabla del contrato (junto a `cardChanged`).
2. Fila a la vista tras recargar ⇒ como hoy (`cardChanged` en la fila, nada arriba). Fila ausente tras recargar ⇒ la advertencia arriba de la lista, anunciada (`role="alert"`), con el estilo de advertencia que ya usa la mesa, nunca el de éxito. Nunca las dos a la vez. La pantalla no reenvía nada sola.
3. Decide con criterio cuándo se quita la advertencia (mismo criterio que ya sigue `cardChanged`: otra decisión, cambiar la elección) y dilo en tu informe; que no se quede pegada al cambiar de pestaña ni reaparezca sola.
4. Mientras la lista está recargando no decidas todavía si la fila «ya no está»: espera a la lista nueva.

## Pruebas (lo mínimo que lo demuestra)
- vitest en `M5View.mesa-alza.test.tsx`: (a) `409 CONCURRENT_UPDATE` y la fila sigue ⇒ aviso en la fila, nada arriba; (b) `409` y tras recargar la solicitud ya no viene ⇒ advertencia arriba con el texto exacto en es y en, y `role="alert"`; (c) nunca hay una segunda llamada de decisión sola. Cada una vista en ROJO con su mutación (no pintar la advertencia; pintar las dos; decidir antes de la lista nueva).
- NO añadas pruebas Playwright `mockOnly` nuevas (obligaría a otra ronda del censo): si amplías `e2e/buylist-mesa-alza.spec.ts`, que sea dentro de una prueba existente y sin cambiar el número de `mockOnly`. Comprueba `./scripts/check-e2e-skip-census.sh` rc=0.
- Corre: `tsc --noEmit` 0; lint 0; vitest de `admin/m5` e i18n; mismas claves en es y en; `./scripts/check-secret-defaults.sh` rc=0.
- 0 `expect` quitados, 0 skip/only. No toques nada más de la pantalla ni del servidor.

## Entrega
Commits `git commit -- <rutas>` solo de `frontend/` (código y pruebas; SIN `[skip ci]`) y, aparte, tu sección `## Frontend` de `docs/STATUS.md` (sustituye, no crezcas: el archivo está en 150 líneas, que es el tope; commit con `[skip ci]`). Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`. ⛔ `commit --amend`, `add .`/`-A`, `commit -a`, `reset`, `stash`, `rebase`, `push`.

## Informe (≤ 8 líneas)
Qué hiciste y dónde (`fichero:línea`); cuándo se quita la advertencia; pruebas k/N y sus rojos; lo corrido (tsc, lint, vitest, censo, secretos, compilación sí/no); SHA en orden; limpieza con `ls`, `ps` y `lsof`; lo NO MEDIDO.
