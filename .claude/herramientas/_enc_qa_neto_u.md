# Encargo: compuerta de CALIDAD de §NETO-VENDEDOR tras unir §BAJA-ACEPTADA (pasada CORTA)

DINERO, módulo `buylist`. Eres un agente nuevo: no conoces los lotes. `seguridad-lead` mide a la vez, por su cuenta (la fusión, carreras, mutaciones, permisos): no lo repitas.

Lee primero ENTERO `/tmp/claude-0/s/336600705582/scratchpad/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-neto-u`; datos de Postgres: `/var/tmp/qa-neto-u-pg`; puertos SOLO 61500-61999. UNA sola pila; el disco está justo.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor`; la CABEZA a medir y el SHA de lo publicado (`production`) te los doy en el mensaje de arranque. Lee ENTEROS: `docs/API_CONTRACT_NETO_VENDEDOR.md` (50 líneas), `docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas: reglas 4 y 8, BA-17, BA-18) y el borrador de la publicación para el dueño, `/home/user/tcg-vault-mx/.claude/borradores-pr/body_neto_vendedor.md`. De `docs/STATUS.md`: `## Backend`, `## Frontend` y lo que tu sección diga de §NETO-VENDEDOR (veredicto previo, sobre `f266843e`).

## El lote en corto
La página del vendedor («Mis ventas», detalle de una solicitud) le dice cuánto se le deposita: «SE TE DEPOSITAN MX$…», antes de aprobar «SE TE DEPOSITARÍAN (ESTIMADO)» y ya pagado «TE DEPOSITAMOS»; con una baja aceptada, «Aceptaste la propuesta de MX$…» y «LO QUE TE OFRECIMOS». Antes de este lote esa cifra era la de la OFERTA y no bajaba aunque el vendedor aceptara menos. El lote hace que sea la misma cuenta que la mesa («Se deposita») y que el pago. Ya fue APROBADO por las dos compuertas sobre `f266843e`. Lo NUEVO, que es lo que mides:
1. Se unió la cabeza final de §BAJA-ACEPTADA (lo que el vendedor aceptó es lo que se paga), aprobada aparte: commit de fusión `72f5293c`.
2. La «fila mal» (carta comprada con baja aceptada que GUARDA más que lo aceptado; ejemplo: ofertado MX$500.00, aceptado MX$400.00, guardado 50000) se corrige al LEER en un solo lugar (`publishedSellRequest`); el cálculo del depósito del vendedor perdió su corrección propia (commit `7937239a`).
3. Prueba nueva en `backend/test/integration/neto-vendedor.e2e-spec.ts`, bloque «Unión con §BAJA-ACEPTADA».

## Qué mides (UNA pila tuya: Postgres, Redis, API y tienda COMPILADA sin simulados; español; 390 y 1280 px), con k/N
1. Suites: `neto-vendedor` (con el bloque nuevo), `baja-aceptada`, `ajuste-legado`, `photo-stock` (FS-12); unitarias de `buylist`; vitest de la página del vendedor (`SellRequestDetailView.neto`, `SellerVersionOutcome.neto`) y de «Solicitudes de venta»; `tsc --noEmit` de los dos lados.
2. EN PANTALLA, vendedor y dueño (súper-admin) lado a lado, con los textos y cifras LITERALES:
   a) venta sana con baja aceptada (ofertado MX$500.00, aceptado MX$400.00): antes de aprobar, aprobada y pagada;
   b) FILA MAL viva sembrada por la base (guardado 50000, aceptado 40000): la página del vendedor; la mesa («Total aprobado», «Se deposita», el diálogo «Pagar por SPEI» y su botón «Confirmar pago de …»); y el pago, a la primera. Las TRES cifras (vendedor, mesa, sellado en la base) deben ser la misma;
   c) fila mal en una venta de dos cartas con la otra rechazada;
   d) venta que ya pagó el servidor de antes con la cifra vieja (sembrada como pagada): el vendedor ve lo que de verdad se le depositó, no un recálculo;
   e) venta cerrada (rechazada o vencida): sin bloque de depósito.
3. LA BAJA VENCIDA SIN BARRER (deuda declarada NV-Q1): fila mal más otra carta con una propuesta de baja vencida (más de 7 días) sin que haya corrido el barrido. Texto literal de lo que ve el vendedor y de lo que ve la mesa: ¿difieren?, ¿qué pasa si el dueño intenta pagar? Descríbelo con cifras. Es hallazgo solo si la unión lo EMPEORÓ respecto a lo que tu sección decía sobre `f266843e`.
4. Regresión de la página del vendedor respecto a lo aprobado: «SE TE DEPOSITAN», «SE TE DEPOSITARÍAN (ESTIMADO)», «TE DEPOSITAMOS», «LO QUE TE OFRECIMOS», «Valor de tu carta» y «Aceptaste la propuesta de MX$…» siguen saliendo donde salían; las pruebas Playwright reales que existan de la página del vendedor y de «Solicitudes de venta».
5. El flujo completo sano de punta a punta (oferta → el vendedor acepta una baja → verificar → aprobar → pagar), con las cifras del vendedor y de la mesa en cada paso.
6. EL TEXTO PARA EL DUEÑO: recorre el borrador frase por frase y dame la lista de frases FALSAS, IMPRECISAS o que no se pueden comprobar, con el texto literal que sí se ve. (No lo edites: es del orquestador.) Y una comprobación concreta: la publicación de §BAJA-ACEPTADA declara como límite que «la página del vendedor sigue mostrando el depósito anterior» (en su prueba: «SE TE DEPOSITAN MX$320.00» cuando el depósito real era MX$220.00). Con ESTE lote eso debe quedar corregido: dime qué ve ahora el vendedor en ese mismo caso, antes y después de pagar.
7. Juicio de experiencia: ¿el vendedor entiende cuánto recibirá en cada caso?, ¿algo en su página contradice la cifra del depósito?

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
`ids-stamped-ingest` (IDS-B7) roja también en la base. Deudas con fecha: NV-Q1, una sola regla para la baja vencida, y «Valor de tus 0 cartas» (2027-01-31); «OFERTADO NETO» junto a «SE DEPOSITA» en la mesa y otros dos rótulos de la mesa (2027-01-31); la nota del diálogo de pago (2027-01-08); la ficha del cliente en «Usuarios» suma lo guardado; la bitácora no enseña detalle de algunas acciones.

## Informe (≤14 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 7; los textos literales de pantalla de los puntos 2 y 3; la lista del punto 6; hallazgos con id (NV-Q…, siguiendo la numeración que veas en STATUS), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
