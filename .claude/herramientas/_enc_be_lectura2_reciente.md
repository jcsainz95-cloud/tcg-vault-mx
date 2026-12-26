# Encargo: `backend`, §LECTURA-2A-RECIENTE — orden `recientes` en la consulta `inventario` del conector (lote CHICO)

Rol `backend`. Copia `/home/user/tcg-vault-mx/.claude/worktrees/lectura2-a-reciente`, rama `claude/lectura2-a-reciente`, cabeza `d1172ca9` (lote A aprobado + lo publicado + el contrato de este lote). ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas, léelas ENTERAS).
Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-reciente` (con su `tmp` como `TMPDIR`). Datos de Postgres: `/var/tmp/be-reciente-pg`. Puertos: SOLO 60000-60499. Hay otros tres agentes pesados midiendo: corre SOLO las suites de este encargo, nunca la integración completa.

## Contrato (del arquitecto; no lo edites)
`docs/API_CONTRACT_LECTURA_2A_RECIENTE.md` (47 líneas: léelo ENTERO) sobre `docs/API_CONTRACT_LECTURA_2.md` (103 líneas, lote A). Pedido del dueño (2026-12-26): que `inventario` permita pedir lo más nuevo primero, para que marketing vea qué se acaba de subir. Misma llave, guard, cupo, turno y auditoría; la salida no cambia; sin migración ni pantalla.

## Paso 0: MIDE antes de construir (va en tu informe, con `fichero:línea`; no cambies nada por esto)
El orden usa el `createdAt` de la pieza más nueva de cada artículo. El arquitecto dejó SIN COMPROBAR si algún flujo crea una pieza de la TIENDA (`ownerType='platform'`) que no es un alta real y saldría como «recién subida». Crean piezas cuatro archivos de `backend/src/modules`: `inventory/inventory.service.ts`, `buylist/buylist.service.ts`, `supply/supply-purchase.service.ts` y `vault/vault-remedy.service.ts`. Di, de cada uno, qué crea y cuándo; y di qué pasa con la pieza de un pedido cancelado o reembolsado (¿vuelve con su `createdAt` original o se crea otra?). Si alguno haría mentir a «qué se acaba de subir», repórtalo como POR RATIFICAR y sigue: no lo arregles.

## Etapas (commitea al cerrar cada una)
1. **Rojo primero:** pruebas de R-1 a R-8 (unit y e2e de `lectura-inventario`), en rojo por la razón que dice la columna «Rojo» del contrato.
2. **Código:** lo mínimo del §4 del contrato (`lectura-inventario.ts` y `lectura-mcp.ts`). `buildGroups`, `Group` y el servicio no cambian.
3. **Candados y versión:** SOLO la lista CERRADA del §4. Cualquier otro `expect` existente que falle es HALLAZGO: no lo ajustes, repórtalo.
4. **Medición:** unit `lectura-*` y `lectura-mcp`; e2e `lectura*`, `enum-query-axes` y `query-axis-cross`; `tsc --noEmit`; lint de lo tocado. Mutaciones: por cada criterio R-1 a R-6, rompe el código como dice su «Rojo» y comprueba que la prueba cae (k/N).

## Límites
- No toques pruebas ni código fuera de `backend/src/modules/lectura/` y de las pruebas de `lectura` del §4. Nada de `frontend/`.
- Los lotes B a F ya construidos tocan estos mismos archivos: cambia lo MÍNIMO y sin reformatear líneas vecinas (cada línea de más es un choque al unir).
- `./scripts/check-secret-defaults.sh` rc=0 si añades cualquier cadena con forma de secreto o llave.
- Tablero: tu sección de `docs/STATUS.md` (en esta rama es el del 22-dic, 130 líneas: SUSTITUYE líneas tuyas, tope 150), en commit propio con `[skip ci]`; tu ÚLTIMO commit es de código, sin `[skip ci]`.

## Informe (≤ 12 líneas)
Paso 0; SHAs por etapa; resultados k/N de cada suite y de las mutaciones; `expect` existentes cambiados con `fichero:línea` antes y después; POR RATIFICAR; NO MEDIDO; limpieza (salidas de `ps` y `lsof` resumidas).
