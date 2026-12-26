# Encargo: `frontend`, §MESA-VERSION segunda vuelta — lo que el panel promete y la solicitud que parecía perderse (pantalla de DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluido `frontend/src/types/contract.ts`) y tu sección `## Frontend` de `docs/STATUS.md`. El servidor lo hace `backend` a la vez y en esta misma copia; tú no tocas `backend/`.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_MESA_VERSION.md` (79 líneas). Lo NUEVO es su último apartado, «Tras las compuertas» (reglas 9 y 10, criterios 17 y 18), y `manualPrice:true` en «Señales para la pantalla (a)».

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza de partida, tu carpeta, tus puertos y la carpeta de capturas: en el mensaje de arranque. El lote ya pasó calidad y seguridad sobre `283eed78`: esta vuelta arregla tres hallazgos de calidad, y volverán a medir SOLO tu diff. Trabajas con la tienda simulada, que debe responder como dice el contrato.

## Superficies, en este orden (commit al cerrar cada una)
1. **Regla 9 (hallazgo MV-Q7): el panel con la marca declara que el precio va a mano.** Con la marca (`ceilingNote` en `BuylistReviewActions.tsx`), el envío lleva además `manualPrice:true`; sin la marca, el cuerpo es EXACTAMENTE el de hoy (sin el campo). Si el servidor contesta `409` con `details.reason === 'MANUAL_PRICE_NOT_APPLICABLE'`: se quita la marca (vuelven el desplegable «Por qué baja» y la fila sin su aviso), se recarga la solicitud, el panel queda abierto y dice la frase EXACTA del contrato (es y en). Nada se reenvía solo. La simulación del lote debe poder contestar ese `409`.
2. **Regla 10 (hallazgo MV-Q6): la baja hecha desde «Por pagar» se anuncia fuera de la ficha.** Con la pestaña «Por pagar» abierta, si «Aprobar al pactado» responde `ajustada` o el panel «Bajar precio» envía con éxito, la solicitud pasa a «Verificando» y hoy desaparece de la lista sin aviso (medido 2/2 por calidad). Debe salir el aviso de página que ya existe (`m5-page-notice`) con su botón «Ir a «Verificando»» y la frase EXACTA del contrato con el folio; la pestaña NO cambia sola. Desde cualquier otra pestaña, todo igual que hoy.
3. **Hallazgo MV-Q8 (acomodo, sin contrato):** en el panel con la marca, «Nota para el vendedor (opcional)» queda DEBAJO de «Enviar propuesta» (medido 4/4 por calidad; hoy el campo se pinta después del botón). Ponla ANTES de los botones, a 390 y a 1280, sin cambiar ningún texto. Sin la marca, el panel queda como está hoy salvo que el mismo cambio de orden sea inevitable: si lo es, dilo y enseña el antes y el después.

## Cuidados
- La pantalla no calcula dinero ni decide el motivo: solo declara `manualPrice:true` cuando tiene la marca.
- Textos: las frases EXACTAS del contrato, es y en, mismas claves en los dos idiomas. No inventes ninguna; lo que falte, POR RATIFICAR.
- Pruebas existentes que el contrato deja cambiar: SOLO `M5View.mesa-version.test.tsx:97,181,199` (suman `manualPrice:true` al cuerpo esperado). Ninguna otra cambia para pasar; si una cambia, dila con `fichero:línea`, antes y después.
- Accesible: la frase del `409` y el aviso de página se anuncian como los avisos vecinos; foco y teclado; 390 y 1280 sin desbordes.
- La simulación no debe aparecer ni hacer nada en la tienda compilada sin simulación.

## Pruebas
vitest con rojo primero (di la mutación y k/N): el cuerpo con y sin la marca; el `409` quita la marca y pinta la frase; el aviso de página desde «Por pagar» por los dos caminos y NO desde otra pestaña; el orden nota → botones. Playwright con la tienda simulada, es/en a 390 y 1280, `--trace off`, para los criterios 17 (su parte de navegador) y 18. Si añades pruebas con `mockOnly`, NO corras el censo con `--update`: dilo (lo actualiza `devops`).

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/m5`, del portal `buylist/requests` y de lo tocado; paridad de claves es/en; `next build` SIN simulación (UNA compilación a la vez en la máquina: antes comprueba `ps -eo pid,args | grep -E '[n]ext build'` vacío); Playwright de la mesa; `./scripts/check-secret-defaults.sh` rc=0; `./scripts/check-e2e-skip-census.sh` (di su rc sin actualizarlo); `git -C <copia> diff --stat <cabeza de partida> -- backend` sin nada tuyo.

## Capturas (para el dueño; no las borres)
En la carpeta del mensaje de arranque, con nombres `vuelta2-*`: es/en × 390/1280 de: el panel con la marca y la nota ANTES del botón; la frase del `409`; el aviso de página en «Por pagar» con su botón. Datos inventados.

## Tablero
`docs/STATUS.md` está al tope de 150 líneas: SUSTITUYE tu sección `## Frontend`, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta, comprobando que tu diff solo toca TU sección (hay otro agente editando la suya); tu ÚLTIMO commit, de código.

## Informe (≤ 12 líneas)
Qué construiste por superficie (archivos y líneas); criterios 17 y 18 con k/N y su rojo; pruebas existentes cambiadas (`fichero:línea`, antes y después); pruebas `mockOnly` nuevas (nombres); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
