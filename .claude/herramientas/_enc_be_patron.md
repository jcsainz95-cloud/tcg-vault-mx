# Encargo: `backend`, §PATRON-COMPRA — en la compra de cartas, la versión con patrón se nombra y se puede elegir (módulo `buylist`, DINERO)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. La pantalla (portal y mesa) la hará `frontend` después, en la misma copia y en SUS rutas (`frontend/`, incluido `frontend/src/types/contract.ts`): tú no las tocas.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_PATRON_COMPRA.md` (35 líneas: es todo el contrato del lote).

## De qué va
Arregla algo YA publicado. Con una carta de patrón (Poké Ball, Master Ball y parecidos): el correo al vendedor llama «De liga» al patrón (medido 1/1); y, leído pero NO MEDIDO, el servidor manda `pattern` sin `productId` y `versions[]` sin `pattern`, así que la mesa solo deja completar «Normal» y el portal no ve el cambio de patrón. Si es cierto, es dinero: al vendedor se le puede abrir una baja que no toca, o subir el pago sin que nadie lo vea.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/patron-compra`, rama `claude/patron-compra`. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-patron`; datos de Postgres: `/var/tmp/be-patron-pg`; puertos SOLO 62000-62499. A la vez corre una revisión de calidad de OTRO lote con su pila en 60000-60499: no es tuya, no la toques; jest con `--runInBand`.

## ETAPA 0 — S8a: MEDIR lo que pasa HOY, antes de tocar código (va lo PRIMERO de tu informe, con cifras)
Con la pila real y «Precios con evidencia» en `off` (así está, según el dueño, la tienda), y además en `on` si no te cuesta:
1. Cotiza y crea una solicitud con una línea declarada con patrón (carta con dos patrones y versión normal, cada una con su precio; que la normal valga MENOS que el patrón declarado, y otro caso en que valga MÁS). Di si la llave del patrón (`idioma.productId`) queda en `versionOffers` de la línea.
2. El JSON exacto que reciben el vendedor y el admin para esa línea en `pattern`, `stamp`, `versions[]` y `versionOptions[]`.
3. Qué responde y qué escribe `approve` (decisión de la mesa) con `receivedLanguage` y: (a) `receivedProductId: null` (lo único que la pantalla podría mandar hoy); (b) el `productId` del patrón declarado; (c) el del otro patrón. Para cada uno: estado de la línea, monto, si se abrió una baja al vendedor, si subió sin su «sí», y qué correo salió.
PARA e informa solo eso si el DTO YA trae `pattern.productId` y `versions[].pattern` (lo leído sería falso). Si no, sigue.

## ETAPA 1 — regla 9a, 9b y 9c en el correo (criterio 17)
El nombre de la versión deja de decidirse con un booleano. La tabla de rótulos es UNA, compartida con los correos de pedidos (`backend/src/modules/orders/mail/order-notice.templates.ts:33-36`), sin segunda copia: si la mueves o la exportas, los correos de pedidos no cambian ni una letra (sus pruebas, sin tocar ningún `expect`).

## ETAPA 2 — regla 9d: DTO aditivo
`pattern` suma `productId`; aparece `receivedPattern` (mismas condiciones que `receivedStamp`); en admin, `versions[]` y `versionOptions[]` suman `pattern`. `stamp` sigue `null` en un patrón. Solo se añaden campos: ninguno existente cambia de forma.

## Cuidados
- El cálculo del dinero NO cambia en este lote (`planReceivedVersion` no se toca): solo cambia qué nombre se lee y qué `productId` puede llegar. Si para cumplir un criterio tendrías que tocar el cálculo, PARA e informa.
- Sin migración: `git -C <copia> diff --quiet 763e7d09 -- backend/prisma` debe dar 0 al final.
- Pruebas existentes que deben seguir verdes SIN cambiar ningún `expect`: `ball-buylist.e2e-spec.ts`, `buylist-es-f3`, `buylist-es-f4`, `buylist.e2e-spec.ts`, `baja-aceptada`, `ajuste-legado`, `no-llego-aprobada`, `neto-vendedor`, `price-evidence-l4`, y las unitarias de los correos de pedidos y de `buylist`. Si el contrato obliga a cambiar uno, dilo con `fichero:línea`, antes y después.
- Los datos de prueba de `pattern` deben imitar al servidor real (los de hoy pueden traer un `productId` que el servidor no manda: dilo si lo ves).

## Pruebas
Integración nueva para el criterio 17 (los tres correos: baja, recordatorio y alza; Poké Ball → Master Ball, al revés, y patrón → normal; código sin fila; dos ligas y dos patrones de igual rótulo) con su «Rojo» DEMOSTRADO (vuelve al booleano, comprueba que se pone roja, restaura; di k/N). Y una por cada campo de 9d, para vendedor y para admin.

## Mide al final (k/N, jest con `NODE_ENV=test` y `--runInBand`)
`tsc --noEmit`; lint; tus pruebas nuevas; las suites de arriba; `backend/prisma` sin cambios.

## Informe (≤ 14 líneas)
ETAPA 0 primero (puntos 1, 2 y 3 con cifras y por modo); qué construiste por etapa (archivos); criterio 17 con su k/N y su «Rojo»; pruebas existentes cambiadas (`fichero:línea`); POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
