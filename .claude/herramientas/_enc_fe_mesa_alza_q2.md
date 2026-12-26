# Encargo: `frontend`, §MESA-ALZA — arreglo MA-Q2: al confirmar un alza, la barra de pago tapa el botón «Aprobar y pagar» y su aviso

Rol `frontend`. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas; se cumplen todas, incluida la de `TMPDIR`).

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza: en el mensaje de arranque. ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Sin `push`.
- Tu carpeta, puertos y vecinos: en el mensaje de arranque. Antes de un `next build`: `pgrep -fc 'next/dist/bin/next'` debe dar 0; si no da 0, espera a que termine la otra compilación.

## El hallazgo (de la `qa`, tablero `docs/STATUS.md:109`; es MEDIO y del comportamiento nuevo: se arregla antes de publicar)
En «Solicitudes de venta» › «Verificando», con una carta cuya versión o idioma recibidos la vuelven un alza: el primer toque en «Aprobar lo que llegó» no guarda nada y la pantalla enseña el aviso con la cifra y el botón «Aprobar y pagar {amount}» (contrato `docs/API_CONTRACT_MESA_ALZA.md`, «Señales para la pantalla»). Medido por ella: **si esa carta está pegada a la barra de pago de abajo, tras el primer toque la barra crece y TAPA el botón «Aprobar y pagar» (0 de 9 puntos visibles a 390 px; 3 de 9 a 1280) y el aviso (0 de 9), en 3 de 3 tamaños** (390×844, 1280×720, 1280×900). No se guarda nada mal: quien atiende no ve el botón ni la cifra que debe confirmar. Sus capturas: `/tmp/claude-0/s/336600705582/scratchpad/alza-capturas/qa/c6-visibilidad-*-junto-a-la-barra.png` (míralas con Read; no las borres).

## Qué construyes (SOLO esto)
1. Tras el primer toque, el aviso del alza y el botón «Aprobar y pagar {amount}» quedan ENTEROS a la vista y tocables sin que la persona tenga que desplazar la página, también cuando la carta es la última antes de la barra y cuando la barra crece. En los 3 tamaños, en es y en.
2. Tú eliges cómo (que la lista deje hueco para la barra, llevar la fila a la vista, que la barra no crezca sobre la fila…): dilo en tu informe con su porqué. No lo resuelvas escondiendo datos de la barra que hoy se enseñan.
3. ⛔ No cambia qué se envía al servidor ni cuándo: el segundo toque sigue siendo un clic explícito; nada se confirma solo; ni textos ni contrato cambian. ⛔ Nada del servidor.
4. Que el arreglo no rompa lo que ya mide la suite de la mesa (aviso de «la carta cambió», advertencia de fila ausente, el `403` del tope).

## Opcionales, SOLO si cada uno es un cambio de pocas líneas, con su prueba y sin tocar contrato ni textos (si dudas, NO lo hagas y dilo)
- **MA-Q1:** tras «la carta cambió» la pestaña queda fija y buscar un folio de otra etapa dice «Ninguna solicitud coincide» (antes de ese aviso la mesa saltaba sola a la etapa del folio).
- **MA-Q3:** tras el `403` del tope o tras ese aviso, el foco del teclado cae al `body` (debería quedar en el aviso); y la cifra del alza a la vista no se refresca sola.

## Pruebas (lo mínimo que lo demuestra)
- La tapadura es de maquetación: se demuestra en NAVEGADOR, no en jsdom. Reproduce primero el fallo en ROJO (carta pegada a la barra, primer toque, botón y aviso tapados: mide con `elementFromPoint` en 9 puntos de cada uno, o equivalente) en los 3 tamaños, y luego el mismo chequeo en verde. Di k/N antes y después.
- Déjalo como candado dentro de una prueba Playwright EXISTENTE de `frontend/e2e/buylist-mesa-alza.spec.ts`, sin cambiar el número de pruebas `mockOnly` (`./scripts/check-e2e-skip-census.sh` rc=0). Si de verdad hace falta una prueba nueva, NO corras `--update` (es de `devops`): dilo en tu informe con el motivo.
- Corre: `tsc --noEmit` 0; lint 0; vitest de `admin/m5` e i18n; mismas claves en es y en; la spec Playwright de la mesa de alzas completa; `./scripts/check-secret-defaults.sh` rc=0.
- 0 `expect` quitados, 0 skip/only nuevos.

## Entrega
Commits `git commit -- <rutas>` solo de `frontend/` (código y pruebas; SIN `[skip ci]`) y, aparte, tu sección `## Frontend` de `docs/STATUS.md` (sustituye, no crezcas: el archivo está en 150 líneas, que es el tope; `bash scripts/check-doc-size.sh` rc=0; commit con `[skip ci]`). Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`. ⛔ `commit --amend`, `add .`/`-A`, `commit -a`, `reset`, `stash`, `rebase`, `push`.

## Informe (≤ 10 líneas)
Causa (por qué crece la barra y por qué tapa) con `fichero:línea`; qué cambiaste y por qué así; k/N de visibilidad antes y después en los 3 tamaños; qué opcionales hiciste o dejaste y por qué; lo corrido (tsc, lint, vitest, Playwright, censo, secretos, compilación sí/no); SHA en orden; limpieza con `ls`, `ps` y `lsof`; lo NO MEDIDO.
