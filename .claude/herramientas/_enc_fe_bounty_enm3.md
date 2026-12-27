# Encargo: `frontend`, §BOUNTY-SUGERENCIAS — enmienda 3 (turno 13): lo que hallaron las compuertas (pantalla de DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluidos `frontend/src/types/contract.ts` y `frontend/e2e/`) y tu sección `## Frontend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`, cabeza `0c50d2c1690bf3966e1eb8e215bccd281ad4ead2`. En esa copia trabaja A LA VEZ un `backend` en `backend/`: no toques lo suyo y commitea SOLO tus rutas (`git commit -- <rutas>`; nunca `add .`). ⛔ No escribas en la copia principal, ni en `backend/`, ni en el contrato.
Tu carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-bounty3` (con `tmp` como `TMPDIR`); puertos SOLO 64500-64999. No necesitas servidor ni base: tienda simulada.

## Por qué vuelve
`qa` y `seguridad-lead` aprobaron el lote (`bc1257d7`), con dos hallazgos MEDIOS de pantalla que se arreglan antes de publicar y varios bajos. El `arquitecto` ya decidió cada uno en la enmienda 3: lee el anexo entero (115 líneas) y su diff, `git -C <copia> diff 25a51d55 0c50d2c1 -- docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md`. Lo que toca a la pantalla, según mi lectura (manda el anexo):

1. **Guardado sin respuesta (BS-Q1 = BS-T2, MEDIA; criterio 19).** Medido 10 de 10: el `PUT` se aplica, la respuesta se pierde, y el toque siguiente dice «Esta carta ya no se sugiere. No se creó nada.» con el bounty YA activo y la lista de abajo sin recargar (`BountySuggestions.tsx:137-141`). Ahora: `PUT` sin respuesta legible o `5xx` ⇒ cierra el formulario, avisa `saveUnknown` FUERA de la fila, recarga sugerencias Y lista, y no reenvía; un `4xx` se queda en la fila como hoy. Y `gone` (al abrir o al confirmar) trae texto nuevo y recarga sugerencias Y lista.
2. **La lista de siempre a un toque (BS-Q2, MEDIA; criterio 20).** Junto al título del bloque, siempre, el enlace `goToList` («Ir a tus bounties»): baja a los filtros de la lista y les da el foco. Con 5 sugerencias se ve sin desplazar a 390×844 y a 1280×800.
3. **Textos (BS-Q4; criterio 22).** `changed` nuevo; `changedSame` cuando el sugerido sigue igual; nuevo arranque de `changedKept` y `changedKeptLow`; tras `BOUNTY_BELOW_RULE` sin cifras nuevas sale SOLO el rechazo; `skipped` pasa a «No se sugieren: {reasons}.» con solo los contadores mayores que 0 unidos con « · » (tres claves nuevas); y `error.BOUNTY_BELOW_RULE` pierde su última frase en es y en. Ese texto lo pintan tres pantallas (`VariantPriceConsole.tsx`, el editor de la lista de bounties y este bloque): comprueba que sus pruebas siguen verdes.
4. **Avisos que pueden leerse dos veces (BS-Q5, BAJA).** `role="alert"`/`"status"` dentro del contenedor que recibe el foco. Déjalo de modo que cada aviso se anuncie una vez y di cómo lo comprobaste sin lector de pantalla.
5. **La simulación frente al servidor (BS-T3, BAJA).** `skipped` debe seguir los filtros como el servidor (§3) y el `PUT` simulado debe rechazar lo que el servidor rechaza (léelo en `backend/src/modules/pricing/variant-controls.service.ts`, la validación de `BOUNTY_BELOW_RULE`); y el `cardId` simulado, la regla nueva del §3 (carácter de control ⇒ `400`; uno que no existe ⇒ `200` vacío).
6. **Una prueba frágil (observación de calidad).** La prueba de navegador del criterio 18 depende de que la tabla desaparezca mientras recarga; si un día conserva los datos previos daría verde falso. Refuérzala.

## PASO 0 — medir antes de tocar (di `fichero:línea`)
Reproduce en vitest el caso del punto 1 (el `PUT` se aplica y la respuesta se pierde) y déjalo ROJO; di qué hace hoy la pantalla con un `5xx` y con un error de red en el guardado; y dónde vive el ancla a la que debe bajar `goToList`. Si algo del anexo no se puede cumplir tal cual, PARA e informa solo eso.

## Pruebas (rojo primero; mutación y k/N)
- vitest: criterio 19 (respuesta perdida y `5xx` ⇒ `saveUnknown`, UN solo `PUT`, lista recargada, nunca «No se creó nada»; `4xx` ⇒ en la fila; `gone` recarga la lista), criterio 20 (enlace presente siempre; al activarlo el foco va a los filtros de la lista) y criterio 22 (`changedSame`, omitidas sin ceros, rechazo solo). Las pruebas existentes cuyo simulacro no cambiaba la fila tras el rechazo SÍ cambian por contrato: dilas con antes y después.
- Playwright con la tienda simulada, es/en a 390×844 y 1280×800, `--trace off`: criterios 19 y 20. ⛔ `RegExp` armados con argumentos de función, `waitForTimeout`, `skip`, `only`. Pruebas `mockOnly` nuevas: NO corras el censo con `--update`; dímelas (lo hace `devops`).
- Textos: compara con un guion TODAS las claves de la tabla del anexo contra `messages/es.json` y `en.json` (incluidas las tres de omitidas y `error.BOUNTY_BELOW_RULE`); frases EXACTAS; paridad de claves.

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/m2`, `components/master-set` y lo tocado; tu Playwright (UNA compilación de la tienda a la vez en la máquina: `pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya; hay otros dos agentes `frontend`); `./scripts/check-e2e-skip-census.sh` (di su rc, sin actualizar). Vitest con pocos hilos.

## Capturas (no las borres)
En `/tmp/claude-0/s/336600705582/scratchpad/bounty-capturas/enm3`, es/en × 390/1280: el bloque con el enlace `goToList` a la vista; la lista tras tocarlo; el aviso `saveUnknown` con la lista ya recargada; el aviso `gone`; `changedSame`; la línea de omitidas sin ceros. Datos inventados. Comprueba que cada captura muestre lo que dice su nombre.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección `## Frontend` (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código y sin `[skip ci]`. No hagas `push`.
Informe (≤ 16 líneas): PASO 0; qué cambiaste (archivos); criterios 19, 20 y 22 con k/N y su rojo; puntos 4 a 6; pruebas existentes cambiadas (`fichero:línea`, antes y después); POR RATIFICAR; `mockOnly` nuevas; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
