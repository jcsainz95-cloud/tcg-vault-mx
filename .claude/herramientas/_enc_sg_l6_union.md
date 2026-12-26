# Encargo: compuerta de SEGURIDAD y CALIDAD TÉCNICA de §EVIDENCIA-L6 tras unirle L5, L4 y lo publicado (pasada CORTA)

DINERO, módulo `pricing`: el precio de VENTA de las cartas. Eres un agente nuevo: no conoces los lotes. `qa` mide a la vez, por su cuenta (suites, apagado idéntico por HTTP contra la base, criterios en `on`, texto para el dueño): no lo repitas. Lo tuyo: la fusión, el código unido donde L6 y §REFERENCIA-HERMANA tocaron los mismos archivos, que ninguna pieza conserve o ancle su precio con evidencia o referencias ajenas, y los escritores reales.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/sg-l6-u`; datos de Postgres: `/var/tmp/sg-l6-u-pg`; puertos SOLO 61000-61499. UNA sola pila (Postgres, Redis, API; proveedor de precios SIMULADO por ti, nunca el real); no compiles la tienda (el lote es solo `backend/`).

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l6`, rama `claude/evidencia-l6`. CABEZA a medir y BASE: los dos SHA del mensaje de arranque (la cabeza es la fusión del orquestador de `db5bb84f` = L6 tal como se aprobó con la cabeza de L5; la base es esa cabeza de L5, que ya trae L4, `production` `3f9b8f89` y la PR 223, y NO trae L6). Lee ENTERO `docs/API_CONTRACT_EVIDENCIA_L6.md` (51 líneas). Tu veredicto anterior (2.ª pasada, sobre `901b88bf`): `git show db5bb84f:docs/STATUS.md`, sección `## Seguridad`.

## Qué cambió desde tu veredicto
El código de L6 NO cambió (11 archivos, +1138/−56 frente a `625e0796`). Entró por el otro lado lo publicado en las PR 216 a 222, la 223, y el final de L4 y L5. En `backend/src/modules/pricing` el otro lado tocó `auto-link-price-gate.service.ts`, `price-ingest.service.ts`, `pricing.service.ts` y `stamped-ingest.service.ts` (§REFERENCIA-HERMANA, PR 218: la carta normal deja de tomar referencias de sus versiones hermanas; es el arreglo de tu L6-S1). L6 y el otro lado tocaron LOS DOS `price-ingest.service.ts` y `pricing.service.ts`; git los unió solo (medido por el orquestador).

## Paso 0 (si falla, PARA e informa de inmediato: vuelve a `backend`)
`tsc --noEmit` del backend; `price-evidence-l6` y `sibling-reference` sobre la unión.

## Qué mides (k/N; comando o `fichero:línea`)
1. LA FUSIÓN: reprodúcela (`git merge-tree --write-tree db5bb84f <base>`) y compara con la cabeza: se espera diferencia SOLO en `docs/DECISIONES.md` (entradas de los dos lados) y `docs/STATUS.md` (el de la base). `backend/prisma` idéntico a `3f9b8f89`. Huellas FS-12: `python3 /home/user/tcg-vault-mx/.claude/herramientas/_fs12.py <tu copia>/backend` (se espera migraciones `ece04042…`, schema `5a6d3729…`).
2. EL CÓDIGO UNIDO: lee en `pricing.service.ts` y `price-ingest.service.ts` las funciones que tocaron los dos lados. ¿Queda algún camino por el que (i) la normal lea evidencia o referencias de `stamped`/`promo`/`deck_exclusive`/patrón para su precio de VENTA, o (ii) una versión conserve o ancle con la fila de otra? Lista cada sitio con `fichero:línea`; si lo hay, atácalo por HTTP.
3. L6-S1 y L6-S4 SOBRE LA UNIÓN con los escritores reales (importar → barrer → `daily`; los dos órdenes de inserción; hermana Staff, `promo` y `deck_exclusive`; carta sin historia): ¿la normal toma el precio de la hermana (antes 16/32 en L6-S1 y 6/10, 6/10, 7/10 en L6-S4)? Se espera 0. Di si L6-S1 y L6-S4 quedan CERRADOS. L6-S4 era la condición para «Activa».
4. `off` y `shadow`: 0 lecturas de `PriceEvidence` con piezas de producto; en `on`, a lo más 3 lecturas más por tanda (regla 4) y 1,300 pares con tantas consultas como la base (criterio 8).
5. MUTANTES sobre la unión (¿siguen rojos?): `infoFor` de venta sin filtrar `kind` (criterio 1); `frozenOwnKeys` sin filtro (3); contar filas en vez de productos (12); conservar por (carta, acabado) (10); y quitar el filtro de hermanas de §REFERENCIA-HERMANA.
6. CALIDAD TÉCNICA: tu L6-Q3 decía que «qué producto tiene precio propio» estaba escrito 3 veces (`price-evidence.service.ts:1151`, `pricing.service.ts:1386` y `:1400`): con §REFERENCIA-HERMANA dentro, ¿hay una cuarta copia o dos definiciones que ya no coinciden? `fichero:línea`.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
L6-S3, L6-S5, L6-Q2, L6-Q3; L4-S8 (lo mismo del lado COMPRA: una normal sin precio de mercado cotiza con el ancla de su promo; el anexo de L6 dice «COMPRA: no cambia»; va en lote propio); L4-S3, L4-S6, L4-S7, L4-P1, L4-Q1, L4-Q4, L4-Q5, L4-Q6, L5-S3, L5-Q7, L5-Q8; PE-6; EVM-S1; DT-A28.

## Tu sección de STATUS
La que hay en la copia es la de L5 unido. SUSTITUYE el veredicto de cabecera por el de este lote y conserva compactos los abiertos que sigan abiertos (los `L4-S…` y `L5-S…` del tablero y tus `L6-S…` de `git show db5bb84f:docs/STATUS.md`; la herramienta de ids no detecta esos prefijos). Tope 150 líneas: no añadas líneas netas.

## Informe (≤12 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar L6 con el interruptor apagado; resultado de los puntos 1 a 6 con cifras; L6-S1 y L6-S4: cerrados o no; L4-S2: cerrado o no en la unión; hallazgos nuevos con id (siguiendo `L6-S…`), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
