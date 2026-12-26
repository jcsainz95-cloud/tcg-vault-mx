# Encargo: `frontend`, §PATRON-COMPRA — el portal del vendedor y la mesa de compra nombran y dejan elegir la versión con patrón

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluido `frontend/src/types/contract.ts`) y tu sección de `docs/STATUS.md`. El servidor ya lo hizo `backend` en la misma copia (sus SHA vienen en el mensaje que te lanza): no toques `backend/`.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_PATRON_COMPRA.md` (35 líneas: es todo el contrato del lote). De `docs/DESIGN_SYSTEM.md` solo lo que necesites (Grep).

## De qué va
Arregla algo YA publicado. En la compra de cartas a clientes, una carta con patrón (Poké Ball, Master Ball y parecidos): la mesa («Solicitudes de venta», fila de la carta, selector «Idioma recibido» / versión) solo dejaba completar «Normal» y la marcaba como la declarada; y el portal del vendedor no veía un cambio de patrón. El servidor ya manda lo que faltaba (regla 9d): `pattern.productId`, `receivedPattern`, y `pattern` dentro de `versions[]` y `versionOptions[]` del admin.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/patron-compra`, rama `claude/patron-compra`. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-patron`; si necesitas servidor real, datos de Postgres en `/var/tmp/fe-patron-pg`; puertos SOLO 63000-63499.

## PASO 0 — S8b: MEDIR lo de HOY antes de tocar nada (va lo PRIMERO de tu informe)
Con los componentes reales y una línea como la mandaba el servidor ANTES de este lote (`pattern` = `{code,label}` SIN `productId`; `stamp` `null`; `versions[]` y `versionOptions[]` sin `pattern`; el JSON exacto que midió `backend` viene en el mensaje que te lanza):
1. Mesa: qué opciones salen en el selector de versión, cuál sale marcada «declarado», cuál completa la elección, y qué viaja al servidor al pulsar «Aprobar al pactado».
2. Portal: con patrón declarado y otro patrón recibido, ¿sale «llegó como …; declaraste …»?
Si los dos ya hacen lo correcto, PARA e informa solo eso.

## Qué construir (reglas 9a, 9b, 9c en pantalla; criterios 18 y 19)
- Tipos del contrato (`frontend/src/types/contract.ts`): los campos aditivos de 9d.
- `frontend/src/lib/buylist-version.ts`: la versión se compara por el `productId` de `stamp` o de `pattern`; el nombre sigue 9a (el patrón con su rótulo, nunca «De liga»), 9b (`usePatternLabel`; código sin texto ⇒ el `label` que manda el servidor) y 9c (desempate solo si dos nombres quedan iguales).
- Portal (`frontend/src/app/[locale]/(storefront)/buylist/requests/[id]/SellerVersionOutcome.tsx`): criterio 18.
- Mesa (`frontend/src/app/[locale]/(admin)/admin/m5/ReceivedVersion.tsx` y lo que haga falta en `M5View.tsx`): criterio 19. «declarado» marca el patrón declarado; elegirlo aprueba al pactado (viaja su `productId`); los demás patrones y «Normal» se pueden elegir y viaja su `productId` (o `null`).
- No hay valor por defecto nuevo: quien atiende sigue teniendo que tocar lo que recibió.

## Cuidados
- Dinero: la pantalla no calcula nada; solo manda qué versión llegó. No cambies qué se manda en una línea SIN patrón (liga o normal): sus pruebas de hoy siguen verdes sin tocar ningún `expect`.
- Los datos de prueba de `pattern` deben imitar al servidor real. Si alguna prueba de hoy pasaba solo porque su dato traía un `productId` que el servidor no mandaba, dilo con `fichero:línea`.
- Textos nuevos en `frontend/messages/es.json` y `en.json` (no abras los archivos enteros: Grep y Read con offset).
- Prueba Playwright nueva con `mockOnly`: dime su nombre exacto y cuántas son; el censo lo actualiza `devops`.

## Pruebas
Unitarias (vitest) para 18 y 19 con su «Rojo» DEMOSTRADO (quita el cambio, comprueba que se pone roja, restaura; di k/N). Navegador (Playwright, `--trace off`), es y en, 390 y 1280: la fila de la mesa con una carta de dos patrones (elegir el declarado, elegir el otro, elegir «Normal») y el portal con el aviso de cambio de patrón.
Capturas (datos inventados, sin nombres ni correos reales) en `/tmp/claude-0/s/336600705582/scratchpad/patron-capturas`: mesa 390 y 1280, portal 390 y 1280.

## Mide al final (k/N)
`tsc --noEmit`; lint; vitest de `m5`, del portal de solicitudes y de `lib/buylist-version`; `next build` (UNA sola compilación a la vez en la máquina: antes, `pgrep -fc 'next/dist/bin/next'` debe dar 0); tus specs de Playwright.

## Informe (≤ 14 líneas)
PASO 0 primero; qué construiste (archivos); criterios 18 y 19 con k/N y su «Rojo»; pruebas existentes cambiadas (`fichero:línea`); pruebas `mockOnly` nuevas; lo que viste raro en pantalla; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
