# Encargo `backend` — resolver UN choque de fusión en la rama de boletos (lo publicado en la PR 232 contra el lote del Card Show)

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas) antes de tocar nada. Tarea corta.

- **Copia y rama:** `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, cabeza `68bb9aed`. Hay una **FUSIÓN EN CURSO** (sin commitear) de lo publicado `f1c0d23ccc216582ba3b756df89d7c941f5f96a2` (PR 232: la lectura de inventario del conector). La inicié yo y **la commiteo yo**: tú NO commiteas nada. ⛔ `git merge --abort`, `reset`, `stash`, `checkout` de otra rama, `push`. Eres el único agente en esa copia.
- **Carpeta:** `/tmp/claude-0/s/336600705582/scratchpad/be-csu` (con su `tmp`). **Datos:** `/var/tmp/be-csu-pg`. **Puertos:** solo 61000-61499.
- **Tu ruta en conflicto (la única):** `backend/test/integration/enum-query-axes.e2e-spec.ts`, dos bloques con marcas (≈:2448-2453 y ≈:2554-2562). `docs/STATUS.md` ya lo resolví yo: no lo toques.

## Qué pasó
Las dos ramas subieron los mismos dos contadores de la tabla C-EQ-1 partiendo de la misma base:
- La rama de boletos (E3): `REGISTRO` 139 → 148 y `NO_ENUM_POR_RUTA` 172 → 175.
- Lo publicado (§LECTURA-2): `REGISTRO` 139 → 142 y `NO_ENUM_POR_RUTA` 172 → 177.

## Qué hacer
1. Resuelve los dos bloques conservando los comentarios de AMBOS lados (el de §CARDSHOW-BOLETOS y el de §LECTURA-2) y poniendo en cada `expect` el total que de verdad mide el archivo unido. No des la suma por buena sin medirla: corre el spec y mira.
2. Git unió solo el resto del archivo: comprueba que las filas que añadió cada lado están TODAS y ninguna repetida (las de `GET /lectura/inventario` y las de `…/events/:id/attendees` y su `export.csv`, y las demás de boletos), y que no quedó ninguna marca de conflicto en el archivo.
3. Las dos ramas tocan también el conector: `backend/src/modules/lectura/lectura-mcp.ts` y los fixtures `backend/test/integration/fixtures/lectura-keys.json` y `lectura-mcp-tools.json` (git los unió solo; yo ya vi que el de herramientas trae `inventario` y que la descripción de `finanzas` nombra el Card Show). Comprueba con las pruebas que la unión es coherente.
4. Corre, con tu entorno propio y en tandas (`--runInBand`): `enum-query-axes.e2e-spec.ts`; las de lectura (`lectura.e2e-spec.ts`, `lectura-mcp.e2e-spec.ts`, `lectura-inventario.e2e-spec.ts`, y las unitarias `lectura-mcp.spec.ts` y `lectura-inventario.spec.ts`); `card-show-boletos-e4-finanzas.e2e-spec.ts` (CSB-64 usa el conector); y `tsc --noEmit`.
5. Si algo sale rojo POR LA UNIÓN, arréglalo dentro de tus rutas (`backend/`) y dime `fichero:línea`, antes y después: irá dentro del commit de fusión. Si sale rojo por otra causa, no lo persigas: dímelo.
6. Al terminar: `git add backend/test/integration/enum-query-axes.e2e-spec.ts` (y cualquier otro archivo de `backend/` que hayas tenido que tocar, por su ruta exacta) y deja la fusión EN CURSO, sin commitear. No toques `backend/prisma`, `payments`, `orders`, `inventory` ni los paquetes.

## Informe (≤ 8 líneas)
Los dos totales finales y cómo los mediste; k/N de cada suite; archivos tocados además del de la tabla (`fichero:línea`); `git status --short` resumido (debe quedar sin `UU`); NO MEDIDO; y la limpieza (carpeta y datos borrados, `ps` y `lsof` resumidos).
