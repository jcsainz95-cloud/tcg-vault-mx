# Encargo: `backend`, §MESA-ALZA — ningún alza se aprueba sin ver la cifra ni por encima del tope de quien atiende (módulo `buylist`: DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. La pantalla la hará `frontend` (sus rutas: `frontend/`, incluido `frontend/src/types/contract.ts`), quizá a la vez y en esta misma copia; tú no la tocas.

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_MESA_ALZA.md` (108 líneas: es TODO tu encargo; enmendado el 26-dic con las reglas 10 a 12 y los criterios 15 a 18, que también son tuyos). Su cabecera trae las posiciones al día de `938df98a`; lo demás búscalo por NOMBRE (Grep), no por número. De `docs/API_CONTRACT_MESA_VERSION.md` solo las reglas 8 y 12 y los criterios 20 y 21 (Grep): el candado de la decisión (`...seen`, `DecisionSnapshot`) ya existe y NO se afloja; sus pruebas (`mesa-version.e2e-spec.ts`, 63) siguen verdes sin tocarlas.

## De qué va
En la mesa de compra («Solicitudes de venta», `/admin/m5`), cuando llega una versión que vale MÁS que la pactada, hoy «Aprobar» paga el valor de la versión sin enseñar la cifra y sin mirar el tope de la cuenta de operador (hallazgos PC-S1 y PC-Q1, y la «No llegó» que llega más cara). El lote pone dos frenos en el servidor: (a) el tope de quien atiende, el MISMO que al ofertar, se mira también al subir un pago; (b) TODO rol tiene que confirmar la cifra exacta antes de que un alza se guarde. No cambia cuánto se cotiza, se ofrece ni vale cada versión.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza`, rama `claude/mesa-alza`. Cabeza de partida, tu carpeta, tus datos de Postgres y tus puertos: en el mensaje de arranque. La rama trae lo publicado más otros lotes ya revisados que esperan publicación (no son tu encargo).

## ETAPA 0 — medir ANTES de tocar nada (va lo PRIMERO de tu informe). Si S1 a S4 fallan, PARA e informa solo eso
- **Base sana:** `tsc --noEmit` 0 y en verde sin tocar nada: `mesa-version`, `patron-compra`, `no-llego-aprobada`, `price-evidence-l4`, `buylist-pay-verdicts`. Di k/N.
- **S1:** PC-S1 y la «No llegó» que llega más cara se REPRODUCEN en la base (`200`, `aprobada` al valor de la versión). Déjalos como pruebas que hoy pasan «en rojo de negocio»: serán tus criterios 1 y 8.
- **S2:** con el candado de la decisión (`runWithSellRequestLocked`: serializable + `SELECT … FOR UPDATE`), la segunda aprobación simultánea LEE lo que escribió la primera. Mídelo con dos peticiones a la vez, 20 rondas.
- **S3:** lista (`fichero:línea`) de TODA prueba existente que aprueba un alza (guarda más que el pactado) o que afirma el `after` de la bitácora de `buylist.item.approve|adjust`. Son las únicas que el contrato deja cambiar.
- **S4:** la frase «Con «Precios con evidencia» en «Activa»» del contrato, caso por caso, con datos (el arquitecto solo la leyó). Si alguno no es como dice, PARA.
- **S7 (solo informa, no para):** sobre el código de partida, los dos casos del súper-admin (solicitud de 250000 que un alza lleva a 320000: sin INE; con INE): qué responden `approve` y `pay-spei`. El tercer caso (operador con override) se mide al cerrar la etapa 1.

## ETAPA 1 — el tope en la decisión (reglas 1 a 5, 8 y 9; criterios 1, 4, 5, 6, 7 y la parte de tope de 8 y 10)
`PATCH /admin/buylist/items/:itemId/decision` (`approve` y `adjust`): en un ALZA, el bruto de la regla 2 contra el tope del operador, DENTRO de la transacción con candado; si pasa del tope, `403 OVER_OPERATOR_CAP` con sus `details` y NADA escrito (ni versión, ni monto, ni total, ni correo, ni bitácora). Hoy `itemDecision` se llama SIN el actor (`admin-buylist.controller.ts`, método de la decisión): hay que pasárselo. Reusa `assertPersonaCap`. Regla 10: el `403` se evalúa en la MISMA transacción con candado y DESPUÉS de que el CAS case (releer, escribir con el CAS, evaluar con lo releído; el `throw` lo deshace todo). Commit.

## ETAPA 2 — la confirmación de la cifra (regla 6; criterios 2, 3 y el resto de 8 y 10)
`expectedApprovedCents` (entero, opcional) en el DTO de la decisión. Un alza por `approve` sin él, o con otro número, ⇒ `409 PRICE_INCREASE_NOT_CONFIRMED` con `details` y `payout` (o `null` sin oferta), sin escribir nada. Única excepción, la del contrato (lo guardado ES lo tecleado). Orden de errores (regla 10): los de hoy, luego `409 CONCURRENT_UPDATE`, luego el `403`, luego el `409` del alza. Lo confirmado es lo escrito: criterios 15 y 16, con su orden forzado y sus «Rojo». Commit.

## ETAPA 3 — recibir con versiones (regla 4, criterio 9)
`POST /admin/buylist/:id/receive` con `items`: todas sus líneas suman juntas; si el bruto pasa del tope, `403` y no hay transición, ni versiones, ni correo. El criterio 9 trae las cifras de (a) y (b): las dos. Commit.

## ETAPA 4 — bitácora (criterio 11)
El `after` de toda `buylist.item.approve|adjust` con éxito lleva las claves del contrato, puestas por el servidor (lo GUARDADO, no lo enviado). Eso incluye la decisión que REABRE una «No llegó» en versión menor (regla 8 de §MESA-VERSION; hoy deja `after` vacío: hallazgo MV-S9 de seguridad): pruébalo también. Y la otra mitad de MV-S9 (regla 12, criterio 18): la bitácora de `buylist.item.revise_price` anota el monto y el motivo que ESTE acto dejó en la línea, no los enviados. Commit.

## ETAPA 5 — la baja que la persona vio (regla 11; criterio 17; hallazgo MV-Q14 de calidad)
`expectedRevisionProposedAt` (ISO o `null`, opcional) en el DTO de `approve`. Antes de cualquier escritura: `null` con baja viva, o una fecha que no es la de la baja de la línea, ⇒ `409 CONFLICT` `CONCURRENT_UPDATE`, 0 escrituras y 0 correos. Ausente ⇒ como hoy (las pruebas existentes, que no lo envían, no cambian: mídelo). El CAS suma `revisionProposedAt` (se compara por instante). Repetir un `approve` ya aplicado con la misma fecha ⇒ `200`. Commit.

**Si al cerrar la etapa 2 vas justo de margen, PARA ahí con todo commiteado e informa qué falta: otro agente seguirá desde tu último commit.**

## Cuidados
- Una decisión que NO es un alza (al pactado, baja, rechazo, repetir un monto ya aprobado) no se bloquea ni lee nada nuevo: mide que hace las mismas consultas que antes.
- Igual en `off`, `shadow` y `on`. Solo `vault_operator` tiene tope; la confirmación es para todo rol.
- Lo que el operador puede ver de nuevo es SOLO lo que el contrato declara (lo que vale la versión de ESA línea y el neto proyectado, dentro del `409`/`403`). Nada más en ninguna respuesta.
- Dinero en centavos enteros. Sin migración: `git -C <copia> diff --quiet 3f9b8f89 -- backend/prisma` rc=0 al final.
- FUERA (no lo construyas; si lo tocas de lado, dilo): INE y tope por solicitud sobre el total tras un alza (lote siguiente), «en persona», aviso automático al dueño, líneas aprobadas antes del lote, estados o columnas nuevas.
- Pruebas existentes: solo pueden cambiar las de tu lista S3, y solo para añadir `expectedApprovedCents` o las claves nuevas de bitácora (también las de `revise_price`); di cada una con `fichero:línea`, antes y después. Otra roja ⇒ PARA.

## Pruebas
Integración por cada criterio 1 a 11 y 15 a 18, con su «Rojo» DEMOSTRADO (aplica la mutación que dice el criterio, comprueba que la prueba se pone roja, restaura; di k/N). El criterio 7 son 20 rondas. Ninguna prueba nueva debe depender de la hora ni del minuto en que corre (no compares correos enteros entre dos actos).

## Mide al final (k/N, jest con `NODE_ENV=test` y `--runInBand`)
`tsc --noEmit`; lint; tus suites nuevas y TODAS las de `buylist`, `mesa-version`, `patron-compra`, `no-llego*`, `baja*`, `neto-vendedor`, `price-evidence-*`; unitarias de `buylist`; S7 tercer caso; `backend/prisma` sin cambios; `./scripts/check-secret-defaults.sh` rc=0.

## Tablero
`docs/STATUS.md` está al tope de 150 líneas: SUSTITUYE tu sección `## Backend`, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código.

## Informe (≤ 16 líneas)
ETAPA 0 primero (base, S1 a S4, S7); qué construiste por etapa (archivos); cada criterio con su k/N y su «Rojo»; pruebas existentes cambiadas (`fichero:línea`, antes y después); lo que cambia en una respuesta que el contrato NO declara; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas). Si PARAS, informa solo eso.
