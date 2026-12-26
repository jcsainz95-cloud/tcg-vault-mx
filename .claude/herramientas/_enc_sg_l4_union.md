# Encargo: compuerta de SEGURIDAD y CALIDAD TÉCNICA de §EVIDENCIA-L4 tras unirle lo publicado y la PR 223 (pasada CORTA)

DINERO, módulos `buylist` y `pricing`. Eres un agente nuevo: no conoces los lotes. `qa` mide a la vez, por su cuenta (suites, apagado idéntico por HTTP, cruces funcionales, texto para el dueño): no lo repitas. Lo tuyo: la fusión, que ningún camino nuevo pague o anuncie una compra por fuera de la referencia anclada, carreras, mutaciones y permisos.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/sg-l4-u`; datos de Postgres: `/var/tmp/sg-l4-u-pg`; puertos SOLO 61000-61499. UNA sola pila (Postgres, Redis, API); no compiles la tienda (el lote es solo `backend/`).

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l4`, rama `claude/evidencia-l4`. CABEZA a medir: `67a174588f4a461a346d6ed9ca66df3b568f532e` (fusión del orquestador: padres `d3b5a75f` = L4 tal como se aprobó, y `9682291e` = `production` `3f9b8f89` más la PR 223 §NETO-VENDEDOR, en verde y aún sin publicar). Lee ENTERO `docs/API_CONTRACT_EVIDENCIA_L4.md` (50 líneas). Tu veredicto anterior de L4 (2.ª pasada, sobre `4011ce8b`): `git show d3b5a75f:docs/STATUS.md`, sección `## Seguridad`.

## Qué cambió desde tu veredicto
El código de L4 NO cambió. Entró por el otro lado (`git diff --stat e52f5865 9682291e -- backend`): §AJUSTE-LEGADO, §REFERENCIA-HERMANA (`pricing`), §BAJA-ACEPTADA (rebaja aceptada; «Aprobar al pactado (retira la baja)»; migración `20270116000000_baja_aceptada_restore_price`), §NO-LLEGO-APROBADA (aprobar una carta marcada «No llegó»; «Quitar de la cuenta») y §NETO-VENDEDOR (`deposit` del vendedor, solo lectura). En `backend/src/modules/buylist/buylist.service.ts` L4 toca 12 métodos (`batchQuote`, `collectLeagueVersions`, `collectPatternVersions`, `createRequest`, `decideBuyLine`, `deriveOfferLinesBatch`, `derivedLine`, `evidenceBuyRef`, `planReceivedVersion`, `publicBounties`, `quoteCardForFinish`, `reviseItemPrice`) y el otro lado 28 distintos (medido por el orquestador sobre la base `e52f5865`): líneas disjuntas no prueban comportamientos disjuntos.

## Paso 0 (si falla, PARA e informa de inmediato: vuelve a `backend`)
`tsc --noEmit` del backend y la suite `price-evidence-l4` sobre la unión. Rojo ⇒ no sigas.

## Qué mides (k/N; comando o `fichero:línea`)
1. LA FUSIÓN: reprodúcela (`git merge-tree --write-tree d3b5a75f 9682291e`) y compara con `67a17458`: ¿0 diferencias fuera de `docs/STATUS.md`? `backend/prisma` idéntico a `3f9b8f89`. Huellas FS-12: `python3 /home/user/tcg-vault-mx/.claude/herramientas/_fs12.py <tu copia>/backend` (se espera migraciones `ece04042…`, schema `5a6d3729…`).
2. REGLA 1 SOBRE LA UNIÓN («un camino»): en lo que trajo el otro lado, ¿hay algún cálculo NUEVO de un número de compra (oferta, tope, restauración de precio, «pactado», depósito) que lea mercado o evidencia sin pasar por `evidenceBuyRef` o su forma en lote? Lista cada sitio con `fichero:línea` y di si en `on` puede pagar o anunciar más que la referencia anclada. Si lo hay, atácalo por HTTP.
3. PAGAR DE MÁS EN `on` por los caminos nuevos: con una línea bajada por la regla 7/8 (congelado 11371, hoy 2711) o con el tope guardado de la regla 9, intenta por API que se pague más que el tope: aceptar/rechazar una rebaja, «Aprobar al pactado (retira la baja)», marcar «No llegó» y aprobar, «Quitar de la cuenta», reenviar la versión, pagar. Di para cada uno la cifra sellada. Ojo: que el DUEÑO, con su sesión de administrador, decida pagar lo pactado no es un fallo; sí lo es que lo logre un vendedor, que ocurra solo, o que pase del tope guardado de la regla 9 (`OVER_VERSION_CAP`).
4. APAGADO: en `off` y `shadow`, 0 lecturas de `PriceEvidence` en los caminos de L4 y en los nuevos (criterio 6); ningún `@anclado` en solicitudes creadas así.
5. §REFERENCIA-HERMANA × L4: ¿los casos de referencia hermana cambian lo que devuelve o consume `evidenceBuyRef` / `readerForCards`? ¿Puede una referencia hermana hacer pasar por «con ancla» una carta que según la regla 4b debe quedar con el bounty en pausa, o al revés?
6. CARRERAS (5 vías × 20): `reviseItemPrice` (L4-S3: sin CAS, deuda conocida) contra aceptar la rebaja y contra aprobar; recibir otra versión contra pagar. 0 respuestas 500 y nunca un sellado mayor que el tope.
7. MUTANTES sobre la unión (¿siguen rojos?): quitar el tope de la regla 7; marcar `@anclado` en todo modo; dejar el bounty sin ancla (criterio 12); tope guardado solo en `on` (criterio 14). Más los que te sugiera el punto 2.
8. PERMISOS: los endpoints que tocan los cruces siguen exigiendo lo de antes (ajeno 404, sin sesión 401), 10/10.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
L4-S2 (venta, PE-22; lote L6; condición para «Activa»), L4-S3, L4-S6, L4-S7, L4-P1, L4-Q4, DT-A28, NV-S1, NV-S3, NL-S2, el candado de revisión que solo detiene la cotización (anexo, «Fuera»).

## Tu sección de STATUS
La que hay en la copia es la de §NETO-VENDEDOR (se eligió entero el tablero de lo publicado): SUSTITÚYELA por la de este lote conservando compactos los abiertos. Ids de tu sección vieja de L4 que la herramienta marcó ausentes: PE-22 y PE-6; además los `L4-S…` (la herramienta no los detecta): su texto está en `git show d3b5a75f:docs/STATUS.md`. Repón los que sigan abiertos y di cuáles das por cerrados.

## Informe (≤14 líneas)
VEREDICTO de SEGURIDAD y de CALIDAD (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar L4 con el interruptor apagado; resultado de los puntos 1 a 8 con cifras; sitios del punto 2; hallazgos nuevos con id (siguiendo `L4-S…`), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
