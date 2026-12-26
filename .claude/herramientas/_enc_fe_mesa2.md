# Encargo: `frontend`, §MESA-VERSION — ajuste corto del panel «Bajar precio» y de un texto, antes de las compuertas

Eres un agente nuevo (el anterior se quedó sin margen). Rol `frontend`: `frontend/` y tu sección de `docs/STATUS.md`. No toques `backend/` ni el contrato.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_MESA_VERSION.md` (68 líneas; para ti mandan «Aviso y textos» —líneas 28 a 32— y «Señales para la pantalla»).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`, cabeza `2d3d2f58344fad9f90926cc1ccd42dd99786d7c8`. Ahora mismo nadie más trabaja en esa copia. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-mesa2`; puertos SOLO 63000-63499. No hace falta servidor real ni Postgres.

## Qué hay ya
La pantalla del lote está construida (`c77aad9b`), con sus pruebas de navegador (`963803a3`, `frontend/e2e/buylist-mesa-version.spec.ts`, 8 `mockOnly`) y el censo E2E al día (`d1d3c90f`: 207/51). El arquitecto ratificó casi todo y pidió DOS cambios (`2d3d2f58`); son todo tu encargo.

## Qué cambiar
1. **Texto `revise.errors.notCheaper`** (`frontend/messages/es.json:4632` y `en.json:4632`): pasa a ser, literal, el de «Aviso y textos» («No se propuso ninguna baja. Recarga la solicitud. Si la carta sigue marcada «No llegó»…» y su inglés). Motivo: el servidor manda esa misma respuesta (`409 REVISION_ALREADY_RESOLVED` con `details.itemStatus:'rechazada'`) también cuando la fila en pantalla está vieja y la carta se rechazó por otra vía; el texto de antes afirmaba una causa que podía ser falsa.
2. **Panel «Bajar precio» CON la marca** (hoy la marca llega al panel como `ceilingNote`, `frontend/src/app/[locale]/(admin)/admin/m5/BuylistReviewActions.tsx`):
   - no se pinta el desplegable «Por qué baja» (`:292-298`); en su lugar el texto fijo «Motivo: llegó otra versión. Así se le dirá al vendedor.» / «Reason: a different version arrived. That's what the seller will be told.»;
   - la nota se ve SIEMPRE y es opcional (`:331-339`), con la etiqueta «Nota para el vendedor (opcional)» / «Note to the seller (optional)»; válida si está vacía o tiene de 3 a 500 caracteres (`:270`);
   - se envía SIEMPRE `reasonCode:'condition_mismatch'` (`:253`), aunque antes se hubiera elegido otro motivo en ese mismo panel (con `other` y nota vacía el servidor respondería `400`);
   - claves nuevas en `es.json` y `en.json` para el texto fijo y la etiqueta, con las frases EXACTAS del contrato.
   **SIN la marca todo queda como hoy**: desplegable, nota solo con «otro», mismo envío. Sus pruebas de antes de este lote siguen verdes sin tocar ningún `expect`.
3. **Tienda simulada** (`frontend/src/lib/api/buylist-mesa-version-mock.ts`): comprueba que, para el monto tecleado, guarda el motivo `version_mismatch` y la nota sea cual sea el motivo enviado, igual que el servidor (`backend/src/modules/buylist/buylist.service.ts:11288` y `:11315`); si no, corrígelo.

## Cuidados
- La pantalla no calcula dinero ni adivina. Si te falta una señal, no la inventes: POR RATIFICAR.
- Fuera de este encargo (no lo arregles; dilo si lo tocas de lado): que aparezca precio para esa versión entre el aviso con la marca y el envío del panel; y el alza cuando llega una versión más cara.
- Mira el panel a 390 y a 1280, en español y en inglés: sin desbordes horizontales (mídelo: `scrollWidth <= clientWidth` del panel) y con el texto fijo y la nota legibles.
- No cambies el NÚMERO de usos de `mockOnly` en `frontend/e2e/` (el censo ya está en 207/51). Al final `./scripts/check-e2e-skip-census.sh` debe dar rc=0; ⛔ `--update` (es de `devops`). Si de verdad necesitas una prueba `mockOnly` más, dilo en el informe con su nombre exacto.

## Pruebas
Vitest, rojo primero, con su «Rojo» DEMOSTRADO (k/N): (a) con la marca no hay desplegable, están el texto fijo y la nota, y el cuerpo enviado lleva `condition_mismatch` aunque antes se eligiera «otro» (Rojo: pintar el desplegable; Rojo: enviar el motivo elegido); (b) nota de 1 o 2 caracteres no deja enviar, vacía sí; (c) sin la marca, el panel es el de hoy. Las pruebas de ESTE lote que dependan del desplegable con la marca o del texto viejo se ajustan al contrato nuevo: dilo con `fichero:línea`, antes y después. Navegador (Playwright, `--trace off`): tu spec sigue 8 de 8 (es/en, 390/1280).
Capturas nuevas (datos inventados) en `/tmp/claude-0/s/336600705582/scratchpad/mesa-capturas`, sobrescribiendo las cuatro `panel-tope-*.png` (es/en, 390/1280): panel con el texto fijo, la nota y la frase del tope.

## Mide al final (k/N)
`tsc --noEmit`; lint; vitest de `m5`, del portal de solicitudes, de `lib/buylist-version`, del desglose y la paridad de textos es/en; `next build` 1/1 (UNA sola compilación a la vez: antes, `pgrep -fc 'next/dist/bin/next'` debe dar 0) y que la simulación no aparezca en la tienda compilada para producción; tus specs de Playwright; `./scripts/check-secret-defaults.sh`, `bash scripts/check-doc-size.sh` y el censo E2E, los tres rc=0.

## Tablero
`docs/STATUS.md` está en 150 de 150 líneas: SUSTITUYE líneas de tu sección, no añadas ninguna. Quita de ella lo que ya quedó ratificado (el POR RATIFICAR de `notCheaper` y el del renglón de botones) y deja lo que sigue abierto. Commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código y sin `[skip ci]`.

## Informe (≤ 10 líneas)
Qué cambiaste (archivos); pruebas (a), (b), (c) con k/N y sus «Rojos»; pruebas de este lote ajustadas (`fichero:línea`, antes y después); pruebas de antes del lote tocadas (debe ser ninguna); lo que viste en pantalla (desbordes medidos); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
