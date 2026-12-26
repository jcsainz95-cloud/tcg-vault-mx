# Encargo: `backend`, §MESA-VERSION segunda vuelta — la prueba del minuto y la regla 9 (módulo `buylist`: DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. La pantalla la hace `frontend` a la vez y en esta misma copia; tú no tocas `frontend/`.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_MESA_VERSION.md` (79 líneas). Lo NUEVO es su último apartado, «Tras las compuertas»: la regla 9 y el criterio 17 son tuyos; la regla 10 y el criterio 18 son de `frontend`.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Cabeza de partida, tu carpeta, tus datos de Postgres y tus puertos: en el mensaje de arranque. El lote ya pasó calidad y seguridad sobre `283eed78`: esta vuelta arregla lo que encontraron, y volverán a medir SOLO tu diff. Cuanto más chico, mejor.

## ETAPA A — la prueba que depende del minuto (SOLO pruebas)
Es el encargo `/home/user/tcg-vault-mx/.claude/herramientas/_enc_be_mesa3.md` (léelo entero y hazlo tal cual: reproducir el rojo, arreglar SOLO `backend/test/integration/mesa-version.e2e-spec.ts`, buscar el mismo patrón en las suites vecinas y solo informarlo). Commit propio, SIN `[skip ci]`, solo ese archivo.

## ETAPA B — regla 9: lo enviado con la marca se guarda como salida a mano o no se guarda (hallazgos MV-Q7 de calidad y MV-S8 de seguridad)
- **Antes de tocar nada, reproduce el defecto** (k/N) y déjalo como prueba: marca obtenida en `on` (`422` con `manualPriceAllowed:true`); antes de enviar `revise-price` con 3000 y el motivo de relleno: (a) se cambia el modo a `off` o a `shadow`; (b) aparece precio para esa versión; (c) lo mismo sobre una línea reaparecida. Hoy guarda `condition_mismatch`, el correo dice «otra condición» y el tope es la cotización, no lo tecleado.
- **Construye la regla 9 tal como está escrita:** `manualPrice?: boolean` en el DTO de `revise-price` (lo que no sea booleano ⇒ `400`); con `true`, sigue solo si en ESTE acto es salida a mano o si la versión enviada es la ya guardada a mano; si no ⇒ `409` (`BusinessException.conflict('MANUAL_PRICE_NOT_APPLICABLE', …, { itemId })`, como los demás `409` del archivo), 0 escrituras y 0 correos, y ANTES que `OVER_VERSION_CAP`, `VERSION_ALREADY_SET`, el `REVISION_ALREADY_RESOLVED` de 8e y el retorno idempotente. Sin el campo o con `false`: EXACTAMENTE como hoy.
- **Criterio 17 (tu parte):** (a), (b) y (c) ⇒ `409`, línea intacta (mismos campos que antes del acto), 0 correos; tras un envío a mano con éxito, repetirlo ⇒ `200` sin escribir. Sus dos «Rojo» DEMOSTRADOS (ignorar `manualPrice`; exigir salida a mano sin mirar lo guardado): aplica la mutación, comprueba el rojo, restaura; k/N.
- La vista previa (`revise-price/preview`) y `approve` no cambian. Si para cumplir la regla tuvieras que tocarlos, PARA e informa.

## Cuidados
- Esta regla solo AÑADE un rechazo: no abre ningún camino nuevo para guardar o pagar. Dinero en centavos enteros. Sin migración (`git -C <copia> diff --quiet 3f9b8f89 -- backend/prisma` rc=0).
- Ninguna prueba existente cambia un `expect` (la etapa A cambia la suya como dice su encargo). Las llamadas existentes a `revise-price` sin el campo deben seguir igual: es la demostración de «como hoy».
- Ninguna prueba nueva debe depender de la hora ni del minuto en que corre.
- FUERA (no lo arregles): MV-S9 (bitácora), MV-S10 (correos sin límite), MV-T1 (regla duplicada). Si los tocas de lado, dilo.

## Mide al final (k/N, jest con `NODE_ENV=test` y `--runInBand`)
`tsc --noEmit` 0; lint 0; `mesa-version` completa 3 de 3 corridas; `patron-compra`, `no-llego-aprobada`, `baja*`, `neto-vendedor`, `buylist-pay-verdicts`, `price-evidence-l4`; unitarias de `buylist`; `git -C <copia> diff --stat <cabeza de partida> -- frontend` vacío; `./scripts/check-secret-defaults.sh` rc=0.

## Tablero
`docs/STATUS.md` está al tope de 150 líneas: SUSTITUYE tu sección `## Backend`, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta, comprobando que tu diff solo toca TU sección (hay otro agente editando la suya).

## Informe (≤ 12 líneas)
Etapa A (cómo reprodujiste el rojo, k/N; antes y después del `expect`; el mismo patrón en otras suites con `fichero:línea` o «ninguno»); etapa B (defecto reproducido k/N; archivos y líneas cambiadas; criterio 17 con k/N y sus dos «Rojo»); lo que cambia en una respuesta que el contrato NO declara; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
