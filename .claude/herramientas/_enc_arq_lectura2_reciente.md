# Encargo: `arquitecto`, §LECTURA-2A-RECIENTE — «inventario: lo más nuevo primero» (lote CHICO)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-a-reciente`, rama `claude/lectura2-a-reciente`, cabeza `bbaafe50` (= lote A aprobado `4349a222` + lo publicado `5fb252b9`). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Cero lecturas completas de archivos de más de 120 líneas (Grep + Read con `offset`/`limit`).

## De dónde sale (palabras del dueño, 2026-12-26, a su otro chat; copiadas por el servidor)
- 20:19 UTC: «Checa lo de marketing para que pueda tener conexión al inventario y hacer posts no quiero que creen otro tipo de acceso pueden tener acceso ellos lee lo que está escrito y hable con ellos antes»
- 20:34 UTC: a la pregunta de ese chat «¿Le pido a desarrollo que agregue lo más nuevo primero?» contestó: «Sí, pídeselo».
- Nota de ese chat (NO son palabras del dueño): que `inventario` permita pedir lo más nuevo primero según la fecha de alta más reciente de cada artículo (`altaMasReciente`); es para que marketing vea qué se acaba de subir y haga publicaciones; mismo conector y misma llave.

## Alcance (HECHOS:537: lotes chicos, una cosa por publicación)
SOLO eso: poder pedir lo más nuevo primero en `inventario`, por REST y por MCP. Publicación propia, justo DESPUÉS del lote A y antes del B. Misma llave, guard, cupo, turno y auditoría; sin migración; el orden por omisión no cambia. Filtros nuevos, ocultar costos a marketing, fotos o ligas NO entran: van a «Fuera».

## Hechos leídos por el orquestador en esa copia (compruébalos, no los repitas)
- `backend/src/modules/lectura/lectura-inventario.ts`: `:18` `INVENTARIO_ORDENES = ['dias','disponibles','costo','nombre']`; `:116` omisión `'dias'`; `:236` `altaMasReciente = toMexicoCityDateKey(...createdAt)` (es un DÍA de México, no una hora); `:307-320` `sortPosOf` / `compareSortPos` (posición `s` + desempate `k`, huella de la clave del grupo); `:334-347` cursor `{o, f, s, k}` firmado; de otro orden o filtros ⇒ `400`.
- `backend/src/modules/lectura/lectura-mcp.ts:93`: descripción del parámetro `orden` (es lo que lee el asistente: la «pantalla» de esta función); `:186` `serverInfo.version`.
- Enumeran los órdenes: `backend/test/lectura-inventario.spec.ts`, `backend/test/integration/lectura-inventario.e2e-spec.ts`, `backend/test/integration/enum-query-axes.e2e-spec.ts` y el candado `lectura-mcp-tools.json` (búscalo con Glob).
- Contrato del lote A: `docs/API_CONTRACT_LECTURA_2.md` (103 líneas, 13,486 B): §4 tabla de `orden`, §5 salida, §8 criterios L2-1 a L2-13 (`tools/list` = EXACTAMENTE 4; `serverInfo.version` `1.1.0`).
- **Los lotes B a F ya construidos (ramas `claude/lectura2-b` … `-f`) modifican `lectura-inventario.ts` (≈83 líneas), `lectura-inventario.service.ts`, `lectura-mcp.ts` (≈28) y una línea de `docs/API_CONTRACT_LECTURA_2.md`.** Lo que este lote toque ahí chocará al unirlos: tenlo presente al decidir DÓNDE escribes y qué tan chico pides el cambio.

## Decide tú (no te dicto la solución)
1. Nombre y significado exacto del orden nuevo, y su desempate. La fecha es por día: ¿basta para «lo que se acaba de subir» cuando hay muchas altas el mismo día? Decide, y si cambia algo de la salida, justifícalo.
2. Sobre qué piezas se calcula la fecha más reciente de un artículo (disponibles, apartadas): léelo y dilo, y qué ve marketing cuando la pieza más nueva se vende.
3. Paginación con el orden nuevo (mismo esquema de cursor; mezcla ⇒ `400`).
4. Texto EXACTO que lee el asistente para saber cuándo usarlo.
5. Versión del servidor, candados que cambian y la lista CERRADA de `expect` de pruebas existentes que pueden cambiar.
6. Criterios con su rojo. Mínimo: orden correcto con altas de varios días; paginado completo sin perder ni repetir filas (datos quietos); cursor de otro orden ⇒ `400`; omisión intacta; `tools/list` sigue en 4; la llave `marketing-reader` sigue en `401`; los totales no cambian con el orden.
7. Reversa, «Fuera» y, solo si de verdad deciden algo, preguntas al dueño con su defecto (máximo 2).

## Dónde escribes
El contrato (anexo propio o el del lote A: decide con el choque de arriba a la vista; lo quiero en 60 líneas o menos) y su entrada `§LECTURA-2A-RECIENTE` en `docs/DECISIONES.md` (Grep + Edit; nunca entero). Nada más. `PROJECT.md` está en 12,273 de 12,288 B: si crees que una regla de negocio debe ir ahí, dímelo en vez de editarlo.

## Informe (≤ 8 líneas)
Qué decidiste en 1 a 5 y por qué; archivos y líneas; lo NO comprobado; preguntas al dueño.
