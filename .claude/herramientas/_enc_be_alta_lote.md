# Encargo: `backend`, §ALTA-LOTE — el servidor de la página nueva de «Alta por lote» (módulo `inventory`, DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. A la vez, `frontend` construye la página en la misma copia (sus rutas: `frontend/`).

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras); el contrato `docs/API_CONTRACT_ALTA_LOTE.md` (93 líneas) en la copia; `/home/user/tcg-vault-mx/.claude/herramientas/_medidas_alta_lote_p0.md` (lo que otro `backend` midió hoy del alta publicada, con su método: no lo repitas).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote`, rama `claude/alta-lote`, cabeza de partida `e3717635` (= `production` `3f9b8f89` + el contrato). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-alta`; datos de Postgres: `/var/tmp/be-alta-pg`; puertos SOLO 62000-62499.

## ETAPA 0 — medir ANTES de construir (§9 del contrato). Si una sale mal: PARA e informa de inmediato (vuelve al arquitecto)
- **M4:** quién reutiliza hoy un `batchKey` con otro cuerpo (binder, alta rápida, foto, pantallas viejas): `fichero:línea`. Si alguien lo hace a propósito, AL-21 lo rompería.
- **M3:** pieza de COMPRA sin precio de mercado: ¿se publica sola cuando llega el precio? Esperado: sí (di por qué disparador y cómo lo mediste). Si no: PARA. Además: qué estado tiene una pieza frenada por piso de costo (¿llega a `listed`?) y en qué modo arranca ese freno.
- **M2:** tanda de 50 líneas / 100 piezas con +3 ms por consulta, sobre el alta de HOY: 5/5 sin 503 (mismo método de latencia que las medidas).
- (M1 se mide al cerrar la etapa 1.)

## ETAPA 1 — consulta para revisar (AL-17, AL-18, AL-19, AL-29; criterios 1 a 4)
`POST /admin/inventory/items/batch/preview`, solo lectura. Reutiliza el decisor de `GET …/cards/:cardId/versions` (`inventory/inventory-versions.service.ts:118`) resuelto en lote, sin segunda copia de la regla; `inStore` con `countStockGroups` (`inventory/photo-stock.ts`), solo raw y gradeadas; `recentPurchaseDaysAgo` con UNA consulta agrupada; `aportacionPctDefault` del ajuste `SettingKey.APORTACION_PCT`. Quien no es `super_admin`: claves de dinero AUSENTES (no `null`) en todos los niveles. 0 escrituras y 0 trabajos encolados, también con cartas sin precio.
**M1:** 200 cartas, `detail:"full"`: p95 ≤ 2 s y SQL(50 cartas) − SQL(1 carta) ≤ 10. Si no se cumple: PARA.

## ETAPA 2 — la subida dice la verdad (AL-16, AL-21, AL-22, AL-25; criterios 5, 6, 8 y 9)
Huella del cuerpo para todo lote (hoy solo foto: `assertPhotoReplayMatches`, `inventory.service.ts:1925-1962`): misma llave y otro cuerpo ⇒ `409 IDEMPOTENCY_CONFLICT`; lotes viejos sin huella repiten como hoy. Cada resultado `ok` dice `published`, `publishedCount` y `unpublishedReason`, también en la repetición (ahí se LEE el estado actual, no se publica). Ubicación inexistente ⇒ `422 LOCATION_NOT_FOUND` con `details.index`, antes de la transacción, 0 piezas, llave libre. A quien no es `super_admin` no se le devuelve `acquisitionCostCents` en líneas de aportación.

## ETAPA 3 — publicación por pieza, reintento y consulta del lote (AL-23, AL-24; criterios 7 y 9)
Resultado de publicación POR PIEZA en `resultJson` y marca `publishPending`. Job `batch-publish-retry` cada 5 min: solo lotes `kind='create'` con la marca, de 2 min a 24 h; pasa a `publishCreated` SOLO las piezas sin resultado final (ninguno o `busy_retry`) que sigan `in_stock` y con `firstListedAt` nulo; nunca el lote entero. `GET /admin/inventory/items/batch/:batchKey`: el cuerpo de la repetición; solo el autor (`InventoryBatch.actorUserId`) o `super_admin`; cualquier otro ⇒ `404`.

## Cuidados (medidos por el orquestador; compruébalos)
- `publishCreated` (`inventory.service.ts:913`) no lanza y su comentario (`:905-907`) explica por qué la repetición NO publica: no re-publicar lo que alguien retiró a mano. `claimListed` (`:2926`) es el único que escribe `firstListedAt`.
- El `409 CONFLICT` «batch is being processed; retry» (`:1916`) ya existe para el doble envío: debe seguir igual (la página lo trata como «sin respuesta»).
- `InventoryBatch` (`id` = llave, `actorUserId`, `kind` de texto libre, `resultJson`): SIN migración. ⛔ `backend/prisma`: debe quedar idéntico a `3f9b8f89`.
- El alta por foto (`source:'photo'`), el binder y el alta de una pieza no cambian de comportamiento: sus suites siguen verdes sin tocarlas. Si AL-16 o AL-22 cambian lo que afirma una prueba existente, dilo con `fichero:línea`.
- Dinero en centavos enteros. Nada de esto toca la cola de precios.

## Pruebas
Integración nueva por cada criterio 1 a 9, con su «Rojo» DEMOSTRADO (aplica la mutación que dice el criterio, comprueba que la prueba se pone roja, restaura; di k/N). Y dos más: doble envío simultáneo con la misma llave ⇒ N piezas; el job corriendo a la vez que una subida del mismo lote ⇒ ninguna pieza publicada dos veces.

## Mide al final (k/N)
`tsc --noEmit`; tus suites nuevas y las existentes que tocan `items/batch`, foto, binder y master-set, en los dos órdenes si comparten estado; unitarias del módulo `inventory`; `git diff 3f9b8f89 --stat -- backend/prisma` vacío.

## Informe (≤ 16 líneas)
M1 a M4 con cifras; qué construiste por etapa (archivos); criterios 1 a 9 con su k/N y su «Rojo»; pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha. Si PARAS en la etapa 0 o en M1, informa solo eso.
