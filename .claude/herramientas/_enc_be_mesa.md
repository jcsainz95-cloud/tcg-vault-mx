# Encargo: `backend`, §MESA-VERSION — la mesa de compra paga la versión que de verdad llegó (módulo `buylist`, DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. La pantalla la hará `frontend` después, en la misma copia (sus rutas: `frontend/`); tú no la tocas.

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras; tiene reglas NUEVAS de hoy sobre la copia principal, `lsof` y la limpieza); en la copia, el contrato `docs/API_CONTRACT_MESA_VERSION.md` (57 líneas) y `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas; su regla 4 queda enmendada por la regla 8 del primero). De `docs/API_CONTRACT_EVIDENCIA_L4.md` solo los criterios 12 y 14 (líneas 28 y 30).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`, cabeza de partida `763e7d09` (= lo publicado + la PR 223 + los arreglos cuarto, quinto y sexto de «Precios con evidencia» + los contratos). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-mesa`; datos de Postgres: `/var/tmp/be-mesa-pg`; puertos SOLO 62000-62499. A la vez corre una revisión de calidad de OTRO lote con su pila en 60000-60499: no es tuya, no la toques; jest con `--runInBand` para no quitarle la máquina.

## ETAPA 0 — medir ANTES de construir (supuestos del contrato). Si uno falla: PARA e informa solo eso (vuelve al arquitecto)
- **S5.** Reproduce el hallazgo L4-Q5 con la pila real: carta comprada en la oferta, marcada «No llegó», que llega en una versión que hoy vale menos. (a) aprobar con lo que llegó ⇒ ¿`409 ITEM_FINAL`?; (b) aprobar como lo declarado ⇒ ¿paga lo ofertado? Con cifras, en `on` Y en `off` y `shadow` (en `off` usa una versión que valga menos sin evidencia, p. ej. español frente a inglés). Di exactamente qué pasa en cada modo: en producción el modo guardado es, según el dueño, apagado, así que lo de `off` es lo que cambia su tienda.
- **S4.** Ningún otro camino («aceptar» del vendedor, recordatorio, alta al inventario, cierre) recotiza una versión ya escrita y da `422`: `fichero:línea` de cada camino que llama a `planReceivedVersion` o lee `receivedBreakdown`, y una prueba.
- **S2 y S3 (parte de servidor).** Con el desglose de la regla 5 (mercado y castigo `null`), el correo y el DTO del vendedor no pintan ningún «MX$0.00»; con patrón, los dos nombres de versión del correo difieren. (La parte de pantalla la mide `frontend`.)
- S6 no se puede medir antes: mídelo al cerrar la etapa 2 (línea reaparecida → `ajustada`: DTO del vendedor, correo, total, lo que se deposita y vista previa como en una baja cualquiera). Si falla, PARA ahí.

## ETAPA 1 — reglas 1 a 7 (L4-Q4, solo `on`; criterios 1 a 7)
«Bajar precio» (`POST /admin/buylist/items/:itemId/revise-price`) acepta el monto tecleado cuando la versión recibida da `422 VERSION_PRICE_UNAVAILABLE` `no_price`; aprobar responde el mismo `422` más `details.manualPriceAllowed:true` solo si la regla 1 aplica; registro de la regla 5; correo de la regla 6; repetición y carrera de la regla 7. `wrong_card` no se abre.

## ETAPA 2 — regla 8 (L4-Q5, TODOS los modos; criterios 9 a 15)
La línea reaparecida (definición exacta en el contrato) se trata como no vista: 8a a 8h. Solo resta: nunca paga más que la versión llegada ni que lo ofertado, y nada sin el «sí» del vendedor. El `409 ITEM_FINAL` de `writeReceivedVersion` suma `details.itemStatus` (aditivo).

## Cuidados (medidos por el orquestador sobre `763e7d09`; compruébalos)
- `REVISION_RESOLVED_ITEM_STATUSES` (`buylist.service.ts:10926`) incluye `rechazada` y corta «Bajar precio» en `:10951`: la regla 8 lo abre SOLO para la línea reaparecida con versión menor o sin precio. Toda otra `rechazada` sigue en su `409`.
- `admitRejected` (`:9414`) y el `409 ITEM_FINAL` (`:10827-10828`) son el candado de hoy; el pago por lo declarado sale de `:9342-9351`.
- Carrera (8f): si el CAS da `count 0` o `writeReceivedVersion` responde `applied:false`, es `409` con 0 escrituras; NUNCA sigue a aprobar (aprobar pagaría lo ofertado).
- Sin migración: `git -C <copia> diff --quiet 763e7d09 -- backend/prisma` debe dar 0 al final.
- Dinero en centavos enteros. No toques `pricing` ni la cotización: solo `buylist`.
- Pruebas existentes que deben seguir verdes SIN cambiar ningún `expect`: `no-llego-aprobada.e2e-spec.ts` (sus casos `:718-757` usan causa `other` o línea sin oferta), `price-evidence-l4.e2e-spec.ts` (criterio 12: recibir o aprobar sigue en `422`), `buylist-es-f3`, `buylist-es-f4`, `baja-aceptada`, `ajuste-legado`, `neto-vendedor`, `buylist-item-final`, `buylist-reject-items`, `buylist-pay-verdicts`. Si el contrato obliga a cambiar uno, dilo con `fichero:línea`, antes y después.

## Pruebas
Integración nueva por cada criterio 1 a 7 y 9 a 15, con su «Rojo» DEMOSTRADO (aplica la mutación que dice el criterio, comprueba que la prueba se pone roja, restaura; di k/N). Y tres carreras más, forzando el orden y en 20 rondas cada una: (1) aprobar la reaparecida contra `pay-spei` de la misma solicitud; (2) aprobar la reaparecida contra marcarla «No llegó» otra vez; (3) dos «Bajar precio» sobre la reaparecida sin precio. En ninguna puede quedar `approvedPriceCents` mayor que lo que vale la versión llegada sin el «sí», ni un pago con la baja viva.

## Mide al final (k/N, jest con `NODE_ENV=test` y `--runInBand`)
`tsc --noEmit`; lint; tus suites nuevas y todas las de `buylist`, `no-llego`, `baja`, `ajuste`, `neto-vendedor` y `price-evidence-l4`, en los dos órdenes si comparten estado; unitarias del módulo `buylist`; `backend/prisma` sin cambios.

## Informe (≤ 16 líneas)
S5 por modo con cifras, S4, S2, S3 y S6; qué construiste por etapa (archivos); criterios 1 a 7 y 9 a 15 con su k/N y su «Rojo»; las tres carreras; pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas). Si PARAS en la etapa 0, informa solo eso.
