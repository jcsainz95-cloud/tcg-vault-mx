# Encargo: `backend`, §BOUNTY-SUGERENCIAS — la lectura que le sugiere al dueño qué bounties crear (módulo `pricing`, DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. Más tarde `frontend` construirá el bloque de pantalla en la misma copia (sus rutas: `frontend/`).

Lee primero ENTEROS, en este orden: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y el contrato `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` (102 líneas) en la copia. Manda el contrato, no este encargo.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`, cabeza de partida `c93d4bcecdfd9bc176520f041ebad92ff206c49f` (= `production` `79358b57` + el contrato; compruébala y `status --short` vacío; si no coincide, PARA). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-bounty`; datos de Postgres: `/var/tmp/be-bounty-pg`; puertos SOLO 64000-64499. Hay agentes ajenos en 62000-62499 y 63500-63999.

## ETAPA 0 — medir ANTES de construir (§7 del contrato). Si una sale mal: PARA e informa de inmediato (vuelve al arquitecto)
- **S1:** el módulo nuevo puede importar `demand` y `pricing` sin ciclo de dependencias (hoy `DemandModule` exporta solo `DemandMatchService`: `backend/src/modules/demand/demand.module.ts`). Di cómo lo mediste (arranque real de la app, no lectura).
- **S2:** existe un lector reutilizable de los productos con sello para `pieceVersionOf` (`common/card-version.ts`): `fichero:línea`.
- **S3:** ventas e inventario «sueltos sin gradear» equivalen a `raw:NM`: di si hay otra condición o tipo que el filtro deba excluir.
- **S5:** el lote «demanda» del conector (rama `claude/lectura2-c`, `153f3fef4fb92c265b246a88f9c09e8655ccf8f2`; léela con `git -C <copia> diff`/`show` por SHA, sin cambiar de rama) no cambia la firma de `DemandGapsService.report` ni choca con tu cambio en `demand.module.ts`.
- (S4 se mide al cerrar la etapa 2.)

## ETAPA 1 — precio y cantidad (§2; criterio 4)
La función del precio sugerido, UNA sola vez y en el servidor, en centavos enteros, con sus unitarias (los tres ejemplos del criterio 4 y un barrido: siempre entero, `> T`, `≤ M`).

## ETAPA 2 — la lectura (§1, §3, §5; criterios 1, 2, 3, 5, 9, 10, 11, 13)
`GET /api/v1/admin/pricing/bounty-suggestions[?cardId=&finish=]`, `super_admin`, controlador propio, solo lectura: 0 escrituras en cualquier tabla y 0 trabajos encolados (criterio 8, tu parte). Lista blanca de claves: exactamente las de §3. Lecturas en lote (criterio 11).
**S4:** con datos sembrados a escala del catálogo (di cuántas cartas, variantes, renglones vendidos y filas de demanda sembraste; si no hay un dato mejor, 20,000 cartas, cifra del orquestador NO MEDIDA en la tienda real), mide tiempo de respuesta (p50 y p95 de 20 llamadas) y número de sugerencias. Si pasa de 3 s: PARA e informa.

## ETAPA 3 — lo sugerido se puede crear y paga lo que dice (criterios 6 y 12)
Cada fila emitida, mandada tal cual al `PUT /admin/pricing/variant-controls/:cardId/:finish` REAL, responde `200` y queda activa; con historial de 3, `targetQty=5`. En `off`, `shadow` y `on`, `suggestedPriceCents` es lo que paga el cotizador tras el alta; en `on`, la variante con evidencia no sale y se cuenta.

## Cuidados (medidos por el orquestador; compruébalos)
- Tras unir lo publicado (#228) dos referencias del contrato se movieron: `readerForCards` está hoy en `modules/pricing/price-evidence.service.ts:1075` y `getReferencesBatch` en `modules/pricing/pricing.service.ts:1531`. Busca por nombre, no por línea.
- ⛔ `backend/prisma`: idéntico a `79358b57` (sin migración). ⛔ cambiar cómo paga o se apaga un bounty, el tablero público, el alta desde el binder, la lista de «Bounties», «Demanda sin stock» o el conector (sección «NO cambia» del contrato): sus suites siguen verdes sin tocarlas.
- Si un censo existente (lista de rutas, de controladores, de permisos; p. ej. `backend/test/admin-bounties.routes.spec.ts`, `pricing.*-census.spec.ts`) se pone rojo SOLO porque existe la ruta o el módulo nuevos, puedes AÑADIRLE la entrada (solo líneas añadidas, ninguna quitada ni cambiada) e informarlo con `fichero:línea`. Cualquier otro cambio en una prueba existente ⇒ PARA.
- Ningún id, correo ni nombre de cliente en la respuesta ni en los registros: solo conteos.

## Pruebas
Integración nueva por cada criterio tuyo (1 a 6 y 9 a 13), con su «Rojo» DEMOSTRADO (aplica la mutación que dice el criterio, comprueba que la prueba se pone roja, restaura; di k/N). Reloj fingido para los 90 días (no dependas de la fecha real).

## Mide al final (k/N)
`tsc --noEmit`; lint; tus suites nuevas; las existentes de bounties, `variant-controls`, `demand`, `sales-analytics` y cotizador que tocan lo mismo; **las unitarias ENTERAS** (hoy 697 suites: el 27-dic un censo de otra carpeta dejó roja la CI de un lote que corrió solo una parte); `./scripts/check-secret-defaults.sh`; `git -C <copia> diff 79358b57 --stat -- backend/prisma` vacío. Roja local conocida y ajena: `backend/test/integration/ids-stamped-ingest.e2e-spec.ts:89`.

## Informe (≤ 16 líneas)
S1 a S5 con cifras; qué construiste por etapa (archivos); cada criterio con su k/N y su «Rojo»; pruebas existentes tocadas (`fichero:línea`, +N −0); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza con `ls`, `ps` y `lsof` pegados. Si PARAS en la etapa 0 o en S4, informa solo eso.
