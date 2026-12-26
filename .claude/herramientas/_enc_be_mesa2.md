# Encargo: `backend`, §MESA-VERSION — pruebas que faltan tras la ratificación del contrato (SOLO pruebas; módulo `buylist`, DINERO)

Eres un agente nuevo. Rol `backend`. El servidor del lote ya está construido por otro `backend` (`414a3848` reglas 1 a 7, `53984870` regla 8, `9d6a91f7` prueba A29). El arquitecto ratificó lo construido y reescribió parte del contrato (`05035dc7`): pide pruebas que hoy no existen. **Tu trabajo es SOLO `backend/test/` y tu sección `## Backend` de `docs/STATUS.md`. No toques `backend/src`.** Si una prueba contradice al contrato, PARA e informa con `fichero:línea` (no arregles el servidor).

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en la copia, `docs/API_CONTRACT_MESA_VERSION.md` (66 líneas; para ti mandan la regla 7, 8h, 8i y los criterios 14 y 15). El archivo de pruebas del lote es `backend/test/integration/mesa-version.e2e-spec.ts` (721 líneas: Grep de `it(` primero; léelo por tramos).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-mesa2`; datos de Postgres: `/var/tmp/be-mesa2-pg`; puertos SOLO 62000-62499; jest con `NODE_ENV=test` y `--runInBand`.
**A la vez trabaja OTRO agente (`frontend`) en esta misma copia**, solo en `frontend/` y en su sección del tablero. No toques ni commitees nada suyo. `docs/STATUS.md` lo compartís: edita SOLO tu sección y, en el MISMO comando en que commitees esa ruta, comprueba antes con `git -C <copia> diff -- docs/STATUS.md` que el diff solo toca tu sección; si trae líneas de la suya, espera un minuto y vuelve a mirar. Si git dice que el índice está bloqueado, espera y reintenta (no borres el candado).

## Qué falta (por cada punto: si YA hay una prueba que lo afirma entero, no la dupliques; dime su nombre y línea)
1. **Criterio 14(b), orden forzado y determinista.** `pay-spei` lee la baja viva fuera de su transacción y otra vez dentro (regla 8i; la relectura está en `buylist.service.ts` ≈`:12043-12048`). Entre las dos lecturas llama a `adminCycleDials()` (≈`:12009`): espía ese método para que, justo ahí, se confirme la reapertura de una línea reaparecida (aprobarla como la versión que llegó y vale menos ⇒ queda `ajustada` con baja `pending`). Resultado exigido: `409 REVISION_PENDING` con `details.itemIds` = esa línea; 0 pago (ningún movimiento de dinero, solicitud sin sellar como pagada, total intacto). **Rojo:** quita la relectura de dentro de la transacción ⇒ la prueba se pone roja (y di qué quedó escrito: eso es lo que el arreglo evita); restaura. k/N.
2. **Regla 7, frase nueva** (solo `on`): baja viva previa por condición (sin versión escrita) + versión sin precio + el MISMO monto ⇒ propuesta nueva `version_mismatch` que reemplaza a la anterior, correo nuevo, `revisionProposedAt` nuevo y recordatorio a cero; repetir el mismo acto ⇒ 0 escrituras y 0 correos.
3. **8h:** (i) rebaja ACEPTADA con OTRA versión ya escrita ⇒ `409 VERSION_ALREADY_SET`, 0 escrituras; (ii) línea sin oferta, con monto (enviado u omitido) mayor que lo que vale lo llegado ⇒ `422 OVER_VERSION_CAP` antes que `ITEM_FINAL`, 0 escrituras y 0 correos.
4. **Criterio 15:** con la baja propuesta, `rejectionCode` es `null`; el vendedor rechaza o vence ⇒ `rechazada` (`revision_declined` / `revision_expired`) con recogida y la línea no suma. **Rojo:** dejar `not_received` al reabrir ⇒ roja mientras la baja está viva.
5. **Criterio 14(a) y 14(c):** confirma que lo que hay afirma lo que dice el contrato nuevo: (a) dos aprobaciones ⇒ una `200` y una `409`, con su Rojo (ignorar que el CAS de 8f no casó); (c) contra `reject-items` solo estados finales coherentes (sin Rojo propio).
Para demostrar un «Rojo» SÍ puedes cambiar `backend/src` un momento en tu copia, pero se restaura antes de cualquier commit: al final `git -C <copia> diff --quiet 05035dc7 -- backend/src` debe dar 0.

## Tablero
Tu sección `## Backend` de `docs/STATUS.md` (el archivo está en 150 de 150 líneas: sustituye, no añadas; `bash scripts/check-doc-size.sh` rc=0). Corrige dos cosas viejas: «formato 9c en ligas por ratificar» ya se ratificó (`f0ee55aa`); y los POR RATIFICAR de §MESA-VERSION quedaron ratificados sin cambio de código (`05035dc7`). Commit propio `[skip ci]` solo de esa ruta.

## Mide al final (k/N)
`tsc --noEmit` (con `NODE_OPTIONS=--max-old-space-size=4096`); lint; `mesa-version.e2e-spec.ts` entera 3 veces seguidas; y, por tocar el pago, `buylist-pay-verdicts`, `neto-vendedor`, `no-llego-aprobada` y `baja-aceptada`; 0 `expect` quitados o aflojados en pruebas que ya existían; `backend/src` y `backend/prisma` sin cambios.

## Informe (≤ 12 líneas)
Por cada punto 1 a 5: prueba nueva (nombre y línea) o la que ya lo cubría; k/N y su «Rojo»; cualquier contradicción con el contrato (`fichero:línea`); lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas). Si PARAS, informa solo eso.
