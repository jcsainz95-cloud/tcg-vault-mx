# Encargo: compuerta de CALIDAD de §EVIDENCIA-L6 tras unirle L5, L4 y lo publicado (pasada CORTA)

DINERO, módulo `pricing`: el precio de VENTA de las cartas. Eres un agente nuevo: no conoces los lotes. `seguridad-lead` mide a la vez, por su cuenta (la fusión, lectura del código unido, importador y barrido reales, mutantes): no lo repitas. Lo tuyo: que lo ya aprobado de L6 siga valiendo en la unión, que con el interruptor apagado NADA cambie, y qué pasa donde L6 se cruza con §REFERENCIA-HERMANA (PR 218, ya publicada), que tocó los mismos archivos.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-l6-u`; datos de Postgres: `/var/tmp/qa-l6-u-pg`; puertos SOLO 60000-60499. UNA sola pila (más una segunda API de la base, misma base de datos sembrada, para comparar). No compiles la tienda: el lote es solo `backend/`, sin pantalla.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l6`, rama `claude/evidencia-l6`. CABEZA a medir y BASE de comparación: los dos SHA del mensaje de arranque (la cabeza es la fusión del orquestador de `db5bb84f` = L6 tal como se aprobó con la cabeza de L5; la base es esa cabeza de L5, que ya trae L4, `production` `3f9b8f89` y la PR 223, y NO trae L6). Lee ENTERO `docs/API_CONTRACT_EVIDENCIA_L6.md` (51 líneas: modelo, reglas 1 a 5, criterios 1 a 13). Tu veredicto anterior: `git show db5bb84f:docs/STATUS.md`, sección `## QA`.

## Qué cambió desde tu veredicto
El código de L6 NO cambió (11 archivos, +1138/−56 frente a `625e0796`). Entró por el otro lado lo publicado en las PR 216 a 222, la 223, y el final de L4 y L5. En `backend/src/modules/pricing` el otro lado tocó `auto-link-price-gate.service.ts`, `price-ingest.service.ts`, `pricing.service.ts` y `stamped-ingest.service.ts` (es §REFERENCIA-HERMANA: la carta normal deja de tomar referencias de precio de sus versiones hermanas; suites `sibling-reference.e2e-spec.ts` y `sibling-reference-migration.e2e-spec.ts`; migración `20270117000000_sibling_reference_cases`). L6 y el otro lado tocaron LOS DOS `price-ingest.service.ts` y `pricing.service.ts`; git los unió solo (medido por el orquestador). Ahí está el riesgo.

## Paso 0 (si falla, PARA e informa de inmediato: vuelve a `backend`)
`tsc --noEmit` del backend; `price-evidence-l6`, `price-evidence-l6-liga` y `sibling-reference` sobre la unión.

## Qué mides (por HTTP contra tu pila; k/N; cifras literales en centavos)
1. SUITES: todas las `price-evidence-*`, `buylist-es-f3` y `sibling-reference*` en los dos órdenes; unitarias de `pricing`.
2. APAGADO NO CAMBIA NADA (es lo que rige hoy: el dueño dijo el 23 que apagó «Precios con evidencia»). Con `price_evidence_mode` en `off` y en `shadow`, compara unión contra base: ficha, carrito, cobro (doble local de Stripe, nunca Stripe real) y fila de precio de cartas con hermanas (`promo`, `deck_exclusive`, `stamped`, patrón), antes y después de la corrida `daily`. Se espera todo igual y 0 lecturas de `PriceEvidence`.
3. EN `on`, una variante de cada criterio por HTTP: 1, 3, 9, 10, 12 y 13 (normal en 106000 aunque la fila de la hermana daría 3700 o 1035100; cada versión conserva por SU fila).
4. CRUCE CON §REFERENCIA-HERMANA:
   a. L6-S4 era la condición para «Activa»: carta sin historia, versión `sin_verificar`, normal sana, corrida `daily`: en el lote solo, la normal pasaba de 106000 a 7300 en 6/10. Repítelo sobre la unión (10 veces por tipo de hermana). Se espera 0/10: di la cifra.
   b. Un caso de referencia hermana (hermana cara recién entrada): la normal no toma su precio ni en `off` ni en `on` (10/10), y el caso que abre §REFERENCIA-HERMANA se abre igual que en la base.
5. COMPRA (criterio 7): cotización y lote de la normal iguales que en la base, en los dos órdenes venta/compra dentro de 30 s.
6. EL TEXTO PARA EL DUEÑO: lee `/home/user/tcg-vault-mx/.claude/borradores-pr/body_evidencia_l6.md` (54 líneas; solo lectura) y marca cada frase FALSA, imprecisa o que ya no aplique, con la frase corregida y tu medida. Se escribió el 24: desde entonces se publicaron las PR 216 a 222 (incluida §REFERENCIA-HERMANA, la 218), y L4 y L5 se publicarán ANTES que este; esta PR se abrirá cuando L5 esté publicada.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
L6-S1 (lo arregla §REFERENCIA-HERMANA: di si en la unión queda cerrado), L6-S3, L6-S5, L6-Q2, L6-Q3; lo abierto de L4 y L5 que ya está en el tablero (L4-S2 es justo lo que este lote cierra; L4-S3, L4-S6, L4-S7, L4-S8 = lo mismo del lado COMPRA, fuera de este lote; L4-Q1, L4-Q4, L4-Q5, L4-Q6, L4-P1, L5-Q7, L5-Q8, L5-S3); QA-EM1; PN-O2; DT-A28.

## Tu sección de STATUS
La que hay en la copia es la de L5 unido. SUSTITUYE el veredicto por el de este lote y conserva compactos los abiertos que sigan abiertos (los `L4-Q…` y `L5-Q…` del tablero y tus `L6-Q…` de `git show db5bb84f:docs/STATUS.md`; la herramienta de ids no detecta esos prefijos). Tope 150 líneas: no añadas líneas netas.

## Informe (≤12 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar L6 con el interruptor apagado; k/N de los puntos 1 a 5 con cifras; L6-S4 y L6-S1: cerrados o no en la unión; frases del borrador a corregir; hallazgos nuevos con id (siguiendo `L6-Q…`), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
