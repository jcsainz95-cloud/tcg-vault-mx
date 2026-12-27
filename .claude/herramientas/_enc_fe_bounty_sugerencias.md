# Encargo: `frontend`, §BOUNTY-SUGERENCIAS — el bloque «Sugerencias» en la pantalla «Bounties» (pantalla de DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluidos `frontend/src/types/contract.ts` y `frontend/e2e/`) y tu sección `## Frontend` de `docs/STATUS.md`. El servidor lo construye `backend` a la vez y en esta misma copia (sus rutas: `backend/`): no lo esperes, trabaja con la tienda simulada, que debe responder como dice el contrato.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` (102 líneas). Lo tuyo: §3 (la forma de la respuesta), §4 (pantalla, pasos 1 a 4 y la tabla de textos) y los criterios 6, 7, 8 y 13; el resto es contexto. Manda el contrato.

## De qué va
El dueño pidió que el apartado «Bounties» (`/admin/m2/bounties`) le sugiera qué pedir, con base en lo vendido y en lo que piden los clientes. El bloque solo SUGIERE: nada se crea sin dos toques suyos («Crear bounty» abre el formulario en la fila, con precio y cantidad ya llenos y editables; «Confirmar bounty» guarda).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`. La cabeza de partida del lote es `c93d4bcecdfd9bc176520f041ebad92ff206c49f`; encima puede haber ya commits de `backend`: parte de la cabeza que encuentres y no toques sus archivos. Tu carpeta, tus puertos y la carpeta de capturas: en el mensaje de arranque.

## PASO 0 — medir ANTES de tocar nada (di `fichero:línea`; si algo impide cumplir §4 tal cual, PARA e informa solo eso)
- Cómo pide hoy su lista `BountiesView.tsx` y dónde encaja una petición PROPIA del bloque (la lista no puede esperar a las sugerencias).
- Dónde valida y convierte el precio el editor que ya existe (`BountyRowEditor.tsx`): se reutiliza, sin segunda copia de la regla.
- Qué manda hoy el `PUT /admin/pricing/variant-controls/:cardId/:finish` de `frontend/src/lib/api.ts` (búscalo por nombre; ⛔ abrir el archivo entero) y que mandar SOLO `{ bounty: {…} }` no toca los precios a mano.
- Dónde se usa `admin.m2.bounties.empty.body` (el contrato lo cambia a `emptyBody`).

## Superficies, en este orden (commit al cerrar cada una)
1. **El bloque:** arriba de la lista, con su petición propia; pinta 20 filas y «Ver más ({count})» enseña otras 20 SIN volver a pedir (criterio 13). Cada fila dice el motivo en llano con los textos de la tabla (vendidas, te quedan, clientes, personas, «Hoy pagas… · Mercado… · Sugerido…»). Estados: cargando, vacío, error con «Reintentar», avisos `searchOff`, `demandError`, `salesError` y la línea `skipped`.
2. **De sugerencia a bounty (§4, pasos 1 a 4; criterios 6, 7 y 8):** al abrir y al confirmar se vuelve a pedir ESA fila; si cambió tarifa, mercado, inventario o historial: no guarda, pinta lo nuevo, repone el precio sugerido y exige otro toque; si la fila ya no viene: no guarda, avisa y recarga. Si no cambió: el `PUT` con `targetQty = priorAcquiredQty + cantidad`. Precio menor o igual a la tarifa: botón apagado con la pista existente; precio mayor que el mercado: se permite, con `capHint`. Tras guardar se refrescan sugerencias y lista.
3. **El estado vacío de la lista** con el texto nuevo `emptyBody`.

## Cuidados
- La pantalla NO calcula el precio sugerido ni ninguna cifra de dinero: todo sale de la respuesta. Formato de moneda y de fecha, los de la pantalla «Bounties».
- Textos: las frases EXACTAS de la tabla, es y en, mismas claves en los dos idiomas. Caso sin frase en el contrato: usa la más cercana y repórtalo POR RATIFICAR; no inventes texto.
- ⛔ Nunca guardar al primer toque ni reenviar solo. ⛔ Ningún dato de clientes: solo los conteos que manda el servidor.
- La lista de «Bounties», su editor, apagar y eliminar NO cambian: sus pruebas siguen verdes sin tocarlas. El alta desde el binder tampoco.
- Accesible: teclado, foco al formulario al abrirlo, avisos anunciados; 390 y 1280 de ancho sin desbordes.
- La simulación del lote no debe aparecer ni hacer nada en la tienda compilada sin simulación.

## Pruebas
vitest por cada superficie, con rojo primero (di la mutación y k/N): 7 (confirmar sin volver a pedir la fila), 8 (guardar al primer toque), 6 (`targetQty = cantidad`), 13 (pedir de nuevo al «Ver más», o pintar más de 20). Playwright con la tienda simulada para 6, 7, 8 y 13 en es/en a 390 y 1280, con `--trace off`. Si añades pruebas con `mockOnly`, NO corras el censo con `--update`: dilo en el informe (lo actualiza `devops`). Ninguna prueba existente cambia para pasar; si una cambia porque el texto cambió por contrato (`empty.body`), dila con `fichero:línea`, antes y después.

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/m2` y de lo tocado; paridad de claves es/en; `next build` SIN simulación (UNA compilación a la vez en la máquina); tu Playwright; `./scripts/check-secret-defaults.sh` rc=0; `./scripts/check-e2e-skip-census.sh` (di su rc sin actualizarlo).

## Capturas (para el dueño; no las borres)
En la carpeta del mensaje de arranque, es/en × 390/1280: el bloque con sugerencias; el formulario abierto; el aviso de «Cambió el precio o tu inventario…»; el estado vacío; el error con «Reintentar»; la línea de lo que no se sugiere. Datos inventados.

## Tablero
`docs/STATUS.md`: SUSTITUYE tu sección `## Frontend`, sin pasar de 150 líneas (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta, comprobando que tu diff solo toca TU sección; tu ÚLTIMO commit, de código.

## Informe (≤ 14 líneas)
PASO 0 primero; qué construiste por superficie (archivos); cada criterio 6, 7, 8 y 13 con k/N y su rojo; pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR; pruebas `mockOnly` nuevas (nombres); lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
