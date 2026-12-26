# Encargo: `frontend`, §MESA-ALZA — la mesa enseña la cifra antes de pagar de más (pantalla de DINERO)

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluido `frontend/src/types/contract.ts`) y tu sección `## Frontend` de `docs/STATUS.md`. El servidor lo hace `backend`, quizá a la vez y en esta misma copia; tú no tocas `backend/`.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_MESA_ALZA.md` (108 líneas; enmendado el 26-dic). Lo tuyo: «Señales para la pantalla», «Textos», los criterios 12 a 14 y 19 y el supuesto S5; el resto es contexto. Su cabecera trae las posiciones al día de `938df98a`; lo demás búscalo por nombre (Grep).

## De qué va
En «Solicitudes de venta» (`/admin/m5`), si quien atiende elige una versión recibida que vale MÁS que la pactada, hoy el botón dice «Aprobar al pactado», la barra enseña el depósito viejo y al tocarlo se paga de más sin haber visto la cifra. Con el lote: el botón deja de decir «al pactado» cuando lo elegido es distinto de lo declarado; el primer toque NO guarda: el servidor contesta `409` con las cifras, la fila las enseña y el botón pasa a «Aprobar y pagar {amount}»; solo ese segundo toque guarda. Y si la cuenta es de operador y el alza pasa de su tope, el servidor contesta `403`: la fila lo explica con sus cifras y no hay forma de insistir.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza de partida, tu carpeta, tus puertos y la carpeta de capturas: en el mensaje de arranque. Trabajas con la tienda simulada, que debe responder como dice el contrato (no esperes al servidor).

## PASO 0 — medir ANTES de tocar nada (si S5 es falso de forma que cambie una regla, PARA e informa solo eso)
- **S5:** la mesa lee `error.details` de un error de la decisión; y la cuenta de operador recibe `payout` (la barra «Bruto − Envío = Se deposita») en una solicitud en verificación. Di `fichero:línea`.
- Qué pinta HOY la pantalla ante un `409` que no conoce (es lo que verá quien tenga la pantalla vieja con el servidor nuevo): dilo con el texto exacto.
- Dónde se decide el rótulo del botón de aprobar y dónde se calcula `differs` (`ReceivedVersion.tsx`).

## Superficies, en este orden (commit al cerrar cada una)
1. **Antes del primer toque:** con `differs`, el botón dice «Aprobar lo que llegó» (y su versión «(retira la baja)» con baja viva): son claves NUEVAS (`actions.approveArrived`, `actions.approveArrivedCancels`); `actions.approve` y `actions.approveCancels` NO cambian y siguen para lo declarado. `version.mismatch` pasa al texto nuevo. Sin `differs`, todo igual que hoy.
2. **El `409 PRICE_INCREASE_NOT_CONFIRMED`:** aviso en la fila con `approveCents` y `agreedCents`; el botón cambia a «Aprobar y pagar {amount}» y reenvía la MISMA elección con `expectedApprovedCents`; bajo la barra, una línea aparte con `payout` (la barra conserva sus cifras). Sin barra (solicitud `recibida`) el neto va en el aviso; con `payout:null` no hay línea. Cambiar la elección, recargar o recibir otra respuesta borra aviso, cifra y línea; un segundo `409` las sustituye. ⛔ Nunca reenviar solo: siempre un toque de la persona sobre la cifra que ve.
3. **El `403 OVER_OPERATOR_CAP` de la decisión:** aviso en la fila con sus cuatro cifras, SIN botón de confirmar. No uses el texto de «en persona» del mismo código (`es.json`, clave de `OVER_OPERATOR_CAP` ya existente): es otro caso y sigue igual.
4. **«No llegó» que llega más cara** (criterio 14): mismo flujo que 2; el botón no dice «al pactado».
5. **Recibir con versiones:** hoy la pantalla NO manda `items` al recibir (`receiveBuylistRequest`); compruébalo y, si es así, no hay nada que pintar ahí: dilo. No añadas ese envío.
6. **Insignia y frases que nombraban el botón:** una línea aprobada por más que lo ofrecido lleva la insignia de la clave nueva `status.approvedArrived` (hoy diría «al pactado»); `errors.manualNotApplicable` y `errors.notCheaper` pasan a los textos de la tabla. Son frases de §MESA-VERSION: sus pruebas cambian SOLO en esa frase; di cada una con `fichero:línea`, antes y después.
7. **La baja que la persona vio (regla 11, criterio 19; hallazgo MV-Q14 de calidad):** TODO `approve` envía `expectedRevisionProposedAt` (el `revision.proposedAt` de la baja viva que la fila muestra, o `null` si no muestra ninguna), también el de confirmar la cifra. Ante un `409 CONFLICT` con `CONCURRENT_UPDATE` al decidir (`approve` o `adjust`): recarga la solicitud como `refresh()`, borra aviso y cifra del alza y muestra en la fila `errors.cardChanged`. ⛔ Nunca reenvía solo. Con la tienda simulada basta con que la simulación responda ese `409` y, al recargar, devuelva la baja con el monto nuevo; las dos pestañas contra el servidor real las mide `qa`.

## Cuidados
- La pantalla NO calcula dinero: toda cifra sale de `details` o de `payout`. Formato de moneda, el de la mesa.
- Textos: las frases EXACTAS de la tabla «Textos», es y en, mismas claves en los dos idiomas. Si un caso no tiene frase en el contrato (p. ej. el neto dentro del aviso cuando no hay barra), usa la frase del contrato más cercana y repórtalo POR RATIFICAR; no inventes texto.
- Lo que se le enseña al operador es solo lo que el servidor le manda en el error; no pidas nada más a la API.
- Accesible: el aviso se anuncia (rol de alerta o región viva como los avisos vecinos), foco al botón nuevo, teclado; 390 y 1280 de ancho sin desbordes.
- Filas sin alza: idénticas a hoy (mide con una captura de antes y después).
- La simulación del lote no debe aparecer ni hacer nada en la tienda compilada sin simulación.

## Pruebas
vitest por cada superficie, con rojo primero (di la mutación y k/N): 12 (ignorar el `409`), 13 (texto genérico o el de «en persona»), 14 (botón «al pactado»), 19 (no recargar; no enviar el campo) y «cambiar la elección borra el aviso». Playwright con la tienda simulada para 12, 13, 14 y 19 en es/en a 390 y 1280, con `--trace off`. Si añades pruebas con `mockOnly`, NO corras el censo con `--update`: dilo en el informe (lo actualiza `devops`). Ninguna prueba existente cambia para pasar; si una cambia porque el texto cambió por contrato, dila con `fichero:línea`, antes y después.

## Mide al final (k/N)
`tsc` 0; lint 0; vitest de `admin/m5` y de lo tocado; paridad de claves es/en; `next build` SIN simulación (UNA compilación a la vez en la máquina); Playwright de la mesa; `./scripts/check-secret-defaults.sh` rc=0; `./scripts/check-e2e-skip-census.sh` (di su rc sin actualizarlo).

## Capturas (para el dueño; no las borres)
En la carpeta del mensaje de arranque: es/en × 390/1280 de: botón «Aprobar lo que llegó»; aviso del `409` con el botón de la cifra y la línea bajo la barra; aviso del `403`; la «No llegó» más cara; el aviso de «Esta carta cambió…» (`errors.cardChanged`) con la fila ya recargada; la insignia «Aprobada por lo que llegó». Datos inventados.

## Tablero
`docs/STATUS.md` está al tope de 150 líneas: SUSTITUYE tu sección `## Frontend`, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta, comprobando que tu diff solo toca TU sección; tu ÚLTIMO commit, de código.

## Informe (≤ 14 líneas)
PASO 0 primero; qué construiste por superficie (archivos); cada criterio 12 a 14 y 19 con k/N y su rojo; pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR (textos o casos sin frase); pruebas `mockOnly` nuevas (nombres); lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
