# Encargo: `frontend`, §BOUNTY-SUGERENCIAS — ajustar la pantalla a la enmienda 1 del contrato (pantalla de DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluidos `frontend/src/types/contract.ts` y `frontend/e2e/`) y tu sección `## Frontend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`, cabeza `aa4f8028799a9b8b283612dfce7fa213d13b2d71` (el servidor de la enmienda ya está ahí; no hay otro constructor en la copia). ⛔ No escribas en la copia principal ni en `backend/` ni en el contrato.
Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-bounty2` (con `tmp` como `TMPDIR`); puertos SOLO 64500-64999. No necesitas servidor ni base: tienda simulada.

## Qué cambió en el contrato (léelo tú, no me creas)
El bloque «Sugerencias» de «Bounties» (`/admin/m2/bounties`) ya está construido sobre la versión anterior del anexo. La enmienda es exactamente este diff: `git -C <copia> diff 6dd97bcf e692f6eb -- docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` (27 líneas nuevas, 19 quitadas). Lee el anexo entero (110 líneas) y ese diff. Lo que toca a la pantalla, según mi lectura (manda el anexo):
1. **Se ven 5, no 20** (línea 10 y criterio 13): la respuesta trae todas; la pantalla pinta 5, y «Ver más ({count})» cuenta TODAS las ocultas y añade 20 sin volver a pedir.
2. **El precio que el dueño escribió se conserva** (línea 33 y criterio 18): al confirmar, si cambió algo y él NO tocó el precio, el campo pasa al sugerido nuevo con el aviso `changed`; si escribió el suyo, se queda, con el aviso `changedKept` (trae `{price}` y `{suggested}`), cero `PUT`, y el toque siguiente manda ese precio. Igual tras un rechazo `BOUNTY_BELOW_RULE`.
3. **`cardId` y `finish` son opcionales e independientes** (§3): la tienda simulada debe responder como el servidor nuevo (uno solo ⇒ `200` filtrado; ya no `400` por venir sin pareja).
4. **Textos:** compara TODAS las claves de la tabla del anexo contra `messages/es.json` y `en.json` y deja las frases EXACTAS (al menos `changed`, `changedKept` y `showMore`). Sin primera persona, es y en parejos.

## PASO 0 — medir antes de tocar (di `fichero:línea`)
- Dónde decide hoy la pantalla cuántas filas pinta y qué cuenta «Ver más».
- Dónde repone el precio al detectar un cambio, y cómo sabe (o no) si el dueño tocó el campo.
- Qué hace hoy tras `BOUNTY_BELOW_RULE`.
- Qué prueba existente afirma lo de antes (p. ej. `BountySuggestions.test.tsx:266-278`): esa SÍ cambia por contrato; dila con antes y después.
Si algo del anexo no se puede cumplir tal cual, PARA e informa solo eso.

## Pruebas (rojo primero; mutación y k/N)
- vitest: criterio 13 (se ven 5; «Ver más» enseña 20 más sin pedir; el contador son todas las ocultas; rojo: pedir de nuevo o pintar 20 de entrada) y criterio 18 (precio escrito ⇒ se conserva, `changedKept`, cero `PUT`, el toque siguiente manda ESE precio; rojo: reponer siempre el sugerido); más: precio sin tocar ⇒ pasa al sugerido nuevo con `changed`; y el caso `BOUNTY_BELOW_RULE`.
- Playwright con la tienda simulada, es/en a 390 y 1280, `--trace off`: 13 y 18. ⛔ `RegExp` armados con argumentos de función (los marca Semgrep). Si puedes, cambia el `waitForTimeout(600)` de `frontend/e2e/admin-bounty-suggestions.spec.ts` por una condición real. Pruebas `mockOnly` nuevas: NO corras el censo con `--update`; dímelas (lo hace `devops`).
- Las demás pruebas del bloque y de la lista siguen verdes sin tocarlas.

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/m2` y de lo tocado; paridad de claves es/en; tu Playwright (UNA compilación de la tienda a la vez en la máquina: `pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya; hay una revisión de calidad que también compila); `./scripts/check-e2e-skip-census.sh` (di su rc, sin actualizar).

## Capturas (no las borres)
En `/tmp/claude-0/s/336600705582/scratchpad/bounty-capturas/enm1`, es/en × 390/1280: el bloque con 5 filas y «Ver más»; tras «Ver más»; el aviso `changed`; el aviso `changedKept` con el precio escrito en el campo. Datos inventados. Comprueba que cada captura muestre lo que dice su nombre.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección `## Frontend` (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código. No hagas `push`.
Informe (≤ 14 líneas): PASO 0; qué cambiaste (archivos); criterios 13 y 18 con k/N y su rojo; pruebas existentes cambiadas (`fichero:línea`, antes y después); POR RATIFICAR; `mockOnly` nuevas; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
