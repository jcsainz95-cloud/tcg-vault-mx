# Encargo: `backend`, §MESA-VERSION — la mesa de compra paga la versión que de verdad llegó (módulo `buylist`, DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. La pantalla la hará `frontend` después, en la misma copia (sus rutas: `frontend/`); tú no la tocas.

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras: la copia principal no es tuya, `lsof` porque `ss` no existe, jest con `NODE_ENV=test`, limpieza con evidencia); en la copia, el contrato `docs/API_CONTRACT_MESA_VERSION.md` (58 líneas), `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas; su regla 4 queda enmendada por la regla 8 del primero) y `docs/API_CONTRACT_PATRON_COMPRA.md` (39 líneas: el lote anterior, ya construido debajo de ti; de ahí salen los nombres de versión). De `docs/API_CONTRACT_EVIDENCIA_L4.md` solo los criterios 12 y 14 (líneas 28 y 30).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`, cabeza de partida `93bbd7255e80dae265f0f8a3eb9adf39c3d7381e` (= lo publicado + la PR 223 + los arreglos cuarto, quinto y sexto de «Precios con evidencia» + el arreglo de cartas con patrón §PATRON-COMPRA, ya revisado). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-mesa`; datos de Postgres: `/var/tmp/be-mesa-pg`; puertos SOLO 62000-62499. A la vez corre una revisión de calidad de OTRO lote con su pila en 60000-60499: no es tuya, no la toques; jest con `--runInBand` para no quitarle la máquina.

## ETAPA 0 — ya medida por otro `backend` el 26-dic sobre `763e7d09` (antes del lote de patrón). NO la repitas entera
- **S5 CIERTO en `off`, `shadow` y `on` (6/6):** carta comprada en la oferta, marcada «No llegó», que llega en una versión que vale menos: «No llegó» otra vez y aprobar lo llegado ⇒ `409 ITEM_FINAL`; aprobar como lo declarado ⇒ `200` y paga 37080 cuando lo llegado vale 31518 (español) o 6112 (liga); tras baja automática + «No llegó»: `422 OVER_VERSION_CAP` y `409 VERSION_ALREADY_SET`. **S4 CIERTO** (`planReceivedVersion` solo se llama desde cuatro sitios). **S2 de servidor CIERTO.** S3 pasó al lote de patrón y ya está hecho.
- **Tu humo (10 minutos):** repite UN caso de S5 en `off` sobre tu cabeza de partida (el lote de patrón tocó `buylist.service.ts`). Si ya no se reproduce, PARA e informa solo eso.
- **S6** no se puede medir antes: mídelo al cerrar la etapa 2 (línea reaparecida → `ajustada`: DTO del vendedor, correo, total, lo que se deposita y vista previa como en una baja cualquiera). Si falla, PARA ahí.

## ETAPA 1 — reglas 1 a 7 (L4-Q4, solo `on`; criterios 1 a 7)
«Bajar precio» (`POST /admin/buylist/items/:itemId/revise-price`) acepta el monto tecleado cuando la versión recibida da `422 VERSION_PRICE_UNAVAILABLE` `no_price`; aprobar responde el mismo `422` más `details.manualPriceAllowed:true` solo si la regla 1 aplica; registro de la regla 5; correo de la regla 6; repetición y carrera de la regla 7. `wrong_card` no se abre.

## ETAPA 2 — regla 8 (L4-Q5, TODOS los modos; criterios 9 a 15)
La línea reaparecida (definición exacta en el contrato) se trata como no vista: 8a a 8h. Solo resta: nunca paga más que la versión llegada ni que lo ofertado, y nada sin el «sí» del vendedor. El `409 ITEM_FINAL` de `writeReceivedVersion` suma `details.itemStatus` (aditivo).

## ETAPA 3 — aparte y al final: una prueba ajena que falla al azar en la CI (commit propio, SOLO pruebas)
`backend/test/integration/price-evidence-falla.e2e-spec.ts` › A29 sortea sus identificadores (`64_000_000 + Math.floor(Math.random() * 900_000)`, 501 cartas con hasta 4 productos, dos corridas por prueba) y a veces chocan: `Unique constraint failed on the fields: (tcgplayerProductId)` en su propio `cardProduct.createMany` (medido en la CI del 26-dic). Haz que los rangos no puedan chocar (ni entre las dos corridas ni con restos de una corrida anterior en la misma base), sin quitar ni aflojar ningún `expect`. Corre esa suite 20 veces seguidas y di k/20.

## Cuidados (compruébalos; los números de línea son de tu cabeza de partida)
- Los nombres de versión de TODO correo salen de `backend/src/modules/buylist/buylist-version-names.ts` (`buyVersionNamesOf`, regla 9 del lote de patrón): no escribas otra forma de nombrar. El DTO ya trae `pattern.productId` y `receivedPattern`.
- `REVISION_RESOLVED_ITEM_STATUSES` (`buylist.service.ts:10935`) incluye `rechazada` y corta «Bajar precio»: la regla 8 lo abre SOLO para la línea reaparecida con versión menor o sin precio. Toda otra `rechazada` sigue en su `409`.
- `admitRejected` (`:9430`) y el `409 ITEM_FINAL` de `writeReceivedVersion` (`:10765`) son el candado de hoy. `planReceivedVersion` está en `:10538` y se llama en `:8153`, `:9200`, `:11029` y `:11050`.
- Carrera (8f): si el CAS da `count 0` o `writeReceivedVersion` responde `applied:false`, es `409` con 0 escrituras; NUNCA sigue a aprobar (aprobar pagaría lo ofertado).
- Sin migración: `git -C <copia> diff --quiet 3f9b8f89 -- backend/prisma` debe dar 0 al final.
- Dinero en centavos enteros. No toques `pricing` ni la cotización: solo `buylist`.
- Pruebas existentes que deben seguir verdes SIN cambiar ningún `expect`: `patron-compra.e2e-spec.ts`, `buylist-version-names.spec.ts`, `no-llego-aprobada.e2e-spec.ts` (sus casos de causa `other` o línea sin oferta), `price-evidence-l4.e2e-spec.ts` (criterio 12: recibir o aprobar sigue en `422`), `buylist-es-f3`, `buylist-es-f4`, `baja-aceptada`, `ajuste-legado`, `neto-vendedor`, `buylist-item-final`, `buylist-reject-items`, `buylist-pay-verdicts`. Si el contrato obliga a cambiar uno, dilo con `fichero:línea`, antes y después.
- Dos hallazgos de las revisiones del lote de patrón que NO son de este encargo (van en un lote aparte; no los arregles): el alza por versión más cara sin pasar por el tope del operador (PC-S1) y que la mesa no avisa cuánto se paga (PC-Q1). Si tu trabajo los toca de lado, dilo.

## Pruebas
Integración nueva por cada criterio 1 a 7 y 9 a 15, con su «Rojo» DEMOSTRADO (aplica la mutación que dice el criterio, comprueba que la prueba se pone roja, restaura; di k/N). Y tres carreras más, forzando el orden y en 20 rondas cada una: (1) aprobar la reaparecida contra `pay-spei` de la misma solicitud; (2) aprobar la reaparecida contra marcarla «No llegó» otra vez; (3) dos «Bajar precio» sobre la reaparecida sin precio. En ninguna puede quedar `approvedPriceCents` mayor que lo que vale la versión llegada sin el «sí», ni un pago con la baja viva.

## Mide al final (k/N, jest con `NODE_ENV=test` y `--runInBand`)
`tsc --noEmit`; lint; tus suites nuevas y todas las de `buylist`, `patron-compra`, `no-llego`, `baja`, `ajuste`, `neto-vendedor` y `price-evidence-l4`, en los dos órdenes si comparten estado; unitarias del módulo `buylist`; `backend/prisma` sin cambios; `./scripts/check-secret-defaults.sh` rc=0.

## Tablero
`docs/STATUS.md` está en 150 de 150 líneas: SUSTITUYE tu sección `## Backend`, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit debe ser de código.

## Informe (≤ 16 líneas)
El humo de S5 y S6; qué construiste por etapa (archivos); criterios 1 a 7 y 9 a 15 con su k/N y su «Rojo»; las tres carreras; la etapa 3 (k/20); pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas). Si PARAS, informa solo eso.
