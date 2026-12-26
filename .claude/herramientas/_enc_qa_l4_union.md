# Encargo: compuerta de CALIDAD de §EVIDENCIA-L4 tras unirle lo publicado y la PR 223 (pasada CORTA)

DINERO, módulos `buylist` y `pricing`. Eres un agente nuevo: no conoces los lotes. `seguridad-lead` mide a la vez, por su cuenta (la fusión, ataques, carreras, mutaciones): no lo repitas. Lo tuyo: que lo ya aprobado de L4 siga valiendo en la unión, que con el interruptor apagado NADA cambie, y qué pasa donde L4 se cruza con los lotes nuevos.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-l4-u`; datos de Postgres: `/var/tmp/qa-l4-u-pg`; puertos SOLO 60000-60499. UNA sola pila (Postgres, Redis, API). **No compiles la tienda**: el lote es solo `backend/` y su pantalla ya se midió; compílala UNA vez solo si un hallazgo necesita confirmarse en pantalla, y dilo.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/evidencia-l4`, rama `claude/evidencia-l4`. CABEZA a medir: `67a174588f4a461a346d6ed9ca66df3b568f532e` (fusión del orquestador: padres `d3b5a75f` = L4 tal como se aprobó, y `9682291e` = `production` `3f9b8f89` más la PR 223 §NETO-VENDEDOR, en verde y aún sin publicar). Lee ENTERO `docs/API_CONTRACT_EVIDENCIA_L4.md` (50 líneas: reglas 1 a 9, criterios 1 a 14, «Pruebas previas», «Fuera»). Tu veredicto anterior de L4 (2.ª pasada, sobre `0082828e`): `git show d3b5a75f:docs/STATUS.md`, sección `## QA`.

## Qué cambió desde tu veredicto
El código de L4 NO cambió (lo propio de L4 frente a `9682291e`: 12 archivos, `git diff --stat 9682291e 67a17458`). Lo nuevo es lo que entró por el otro lado (`git diff --stat e52f5865 9682291e -- backend`): §AJUSTE-LEGADO, §REFERENCIA-HERMANA, §BAJA-ACEPTADA (rebaja aceptada; «Aprobar al pactado (retira la baja)»), §NO-LLEGO-APROBADA (aprobar una carta marcada «No llegó»; «Quitar de la cuenta») y §NETO-VENDEDOR (campo `deposit` del vendedor). Sin choques de código: en `backend/src/modules/buylist/buylist.service.ts` L4 toca 12 métodos (`batchQuote`, `collectLeagueVersions`, `collectPatternVersions`, `createRequest`, `decideBuyLine`, `deriveOfferLinesBatch`, `derivedLine`, `evidenceBuyRef`, `planReceivedVersion`, `publicBounties`, `quoteCardForFinish`, `reviseItemPrice`) y el otro lado 28 distintos (medido por el orquestador sobre la base `e52f5865`); que no choquen las líneas no dice que no se crucen los comportamientos: eso es lo que mides.

## Paso 0 (si falla, PARA e informa de inmediato: vuelve a `backend`)
`tsc --noEmit` del backend y la suite `price-evidence-l4` sobre la unión. Rojo ⇒ no sigas.

## Qué mides (por HTTP contra tu pila; k/N)
1. SUITES: las de L4 (`price-evidence-l4`, `-etapa1`, `-etapa2`, `-rondaA`, `-rondaB`, `-rondaE`, `-falla`, `buylist-es-f3`) en los dos órdenes; las de integración que trajo el otro lado (`git diff --name-only e52f5865 9682291e -- backend/test/integration`); unitarias del backend.
2. APAGADO NO CAMBIA NADA (es lo que rige hoy en la tienda: el dueño tiene «Precios con evidencia» apagado). Con `price_evidence_mode` en `off`: criterio 6 sobre la unión y, además, compara por HTTP contra una segunda instancia SOLO del backend en `9682291e` (misma base sembrada): cotizar, lote, `versions[]`, vitrina de bounties, crear solicitud, recibir otra versión, aprobar, pagar y el `deposit` del vendedor. Se espera lo mismo en todo y 0 lecturas de `PriceEvidence`. Repite un caso en `shadow`.
3. CRUCES en `on` (lo que nadie ha medido). Copia las cifras literales (centavos) en cada paso:
   a. Baja automática al recibir (criterios 7 y 9: congelado 11371, hoy 2711 ⇒ 2711): qué dice la mesa («Se deposita», por API), qué dice `deposit` y `items[].depositCents` del vendedor, y qué queda sellado al pagar. ¿Las tres iguales? (Era L4-Q2: di si queda cerrado.)
   b. Esa misma línea ya bajada: ¿la mesa puede «Aprobar al pactado (retira la baja)»? Si puede, cuánto paga (¿vuelve a 11371?) y qué lee el vendedor antes y después. Descríbelo sin juzgar si está bien: decide el arquitecto.
   c. Rebaja ACEPTADA por el vendedor (§BAJA-ACEPTADA) y luego llega otra versión con tope de la regla 9: se paga lo aceptado, lo guardado o el tope; nunca más que el tope guardado (criterios 10 y 14).
   d. Carta marcada «No llegó» y luego aprobada (§NO-LLEGO-APROBADA) cuando hoy cotiza menos (sin marca `@anclado`): ¿aplica la baja de la regla 8 o se paga lo congelado? Mesa, vendedor y sellado.
   e. Bounty en pausa (criterio 12, sin ancla): la solicitud, la mesa y el `deposit` del vendedor no enseñan ni 50000000 ni 74160.
4. CRITERIOS 12, 13 y 14 una vez cada uno por HTTP sobre la unión.
5. EL TEXTO PARA EL DUEÑO: lee `/home/user/tcg-vault-mx/.claude/borradores-pr/body_evidencia_l4.md` (59 líneas; solo lectura) y marca cada frase que hoy sea FALSA, imprecisa o ya no aplique (se escribió el 24: desde entonces se publicaron las PR 216 a 222 y el dueño apagó «Precios con evidencia»), con la frase corregida y tu medida.

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
L4-Q4 (tras el `422` de versión sin precio la mesa no puede pagarla; se corrige en §MESA-VERSION, condición para «Activa»), L4-P1, L4-S2, L4-S3, L4-S6, L4-Q1, DT-A28 (`price-evidence-falla` A28 al cruzar la medianoche UTC), NV-Q1 a NV-Q4, NV-Q6, NV-S1, NV-S3, NL-Q1, NL-Q3 a NL-Q7.

## Tu sección de STATUS
La que hay en la copia es la de §NETO-VENDEDOR (se eligió entero el tablero de lo publicado): SUSTITÚYELA por la de este lote conservando compactos los abiertos. Ids de tu sección vieja de L4 que la herramienta marcó ausentes: PN-O2; además los `L4-Q…` (la herramienta no los detecta): su texto está en `git show d3b5a75f:docs/STATUS.md`. Repón los que sigan abiertos y di cuáles das por cerrados.

## Informe (≤14 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar L4 con el interruptor apagado; k/N de los puntos 1 a 5 con las cifras literales del punto 3; L4-Q2: cerrado o no; frases del borrador a corregir; hallazgos nuevos con id (siguiendo `L4-Q…`), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
