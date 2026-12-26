# Encargo: compuerta de CALIDAD (QA + E2E + UX) de §NETO-VENDEDOR tras unir «No llegó» y lo publicado (pasada CORTA)

DINERO, módulo `buylist`. Eres un agente nuevo: no conoces los lotes. `seguridad-lead` mide a la vez, por su cuenta (la fusión, API, carreras, mutaciones, permisos): no lo repitas. Lo tuyo es lo que VE el vendedor en su página, lo que ve el dueño en la mesa y los correos.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-nv-u`; datos de Postgres: `/var/tmp/qa-nv-u-pg`; puertos SOLO 60000-60499. UNA sola pila (Postgres, Redis, API y la tienda compilada UNA vez, sin simulados); el «antes» no se compila: ya está medido.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor`; la CABEZA a medir, lo que dijo el constructor y lo que decidió el arquitecto te los doy en el mensaje de arranque. Lee ENTEROS: `docs/API_CONTRACT_NETO_VENDEDOR.md` (§2 pantalla, §3, §4 y §6) y `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas). De `docs/STATUS.md`: `## Backend` y tu sección. Tu veredicto anterior de este lote (sobre `0811d015`) está en `git show 116f5981:docs/STATUS.md` (sección `## QA`, líneas NV-Q…).

## El lote en corto
La página del vendedor (detalle de su solicitud de venta) le dice cuánto se le deposita: «SE TE DEPOSITAN MX$…»; antes de aprobar, «SE TE DEPOSITARÍAN (ESTIMADO)»; ya pagado, «TE DEPOSITAMOS». Antes de este lote esa cifra era la de la OFERTA y no cambiaba aunque el vendedor aceptara una rebaja o una carta quedara fuera. El lote hace que sea la misma cuenta que la mesa («Se deposita») y que el pago. Fue APROBADO por las dos compuertas sobre `0811d015`, unido SOLO a una versión vieja de la rebaja aceptada. Lo NUEVO, que es lo que mides:
1. Se unió «No llegó» (§NO-LLEGO-APROBADA, `1d9df9e8`), que trae además todo lo publicado desde entonces (la rebaja aceptada final, §AJUSTE-LEGADO, el buscador del celular). Fusión `cd4a12d0`, sin choques de código.
2. Con «No llegó» dentro, una carta marcada «No llegó» y luego aprobada vuelve a sumar en la mesa; el depósito del vendedor debe decir LO MISMO (criterios NV-9 y NV-10 del anexo; pruebas nuevas en `backend/test/integration/neto-vendedor.e2e-spec.ts:494-572`).

## Qué mides (por PANTALLA, sin simulados; español; k/N). Base: dos cartas de MX$500.00 y MX$300.00, envío MX$180.00
1. NV-10 EN PANTALLA (3 de 3): rebaja de la de MX$500.00 ACEPTADA en MX$400.00 → «No llegó» → aprobar en la mesa. Copia LITERAL el bloque del vendedor (rótulo y cifras) en tres momentos: con la carta en «No llegó», ya aprobada y ya pagada. Se espera MX$120.00, luego MX$520.00 (igual que «Se deposita» y que «Confirmar pago de MX$520.00» en la mesa) y, pagada, «TE DEPOSITAMOS» MX$520.00. Calidad dejó dicho en «No llegó» que la página del vendedor seguía leyendo MX$620.00 tras pagarle MX$520.00 (BA-Q2): di con todas las letras si con este lote quedó corregido.
2. NV-9 EN PANTALLA (3 de 3): lo mismo sin rebaja: MX$120.00 → MX$620.00 → pagada MX$620.00. ¿La página del vendedor cambia sola o hay que recargar? Dilo.
3. LA CARTA EN «No llegó», vista por el vendedor: qué dice esa carta en su página (literal) y si algo contradice la cifra del depósito.
4. REGRESIÓN CORTA de lo ya aprobado: UNA pasada en español e inglés, a 390 px, de dos filas del §2 del anexo: «sin cambio de cifra» (texto idéntico al de hoy, sin «estimado») y «baja aceptada» (220, con «Lo que te ofrecimos»). Más el vitest de la página del vendedor (`SellRequestDetailView.neto`, `SellerVersionOutcome.neto`).
5. CORREOS (buzón local): lista TODOS los que salen en los flujos 1 y 2, con asunto y cifra. Se espera el de pago con la cifra depositada y ninguno que prometa otra cifra.
6. NV-11, LA CARTA YA DEVUELTA (última línea del anexo). Fila vieja: una carta `aprobada` que además ya se le devolvió al vendedor (`pickupDoneAt` puesto). Por la tienda ya no se llega a ese estado: SIÉMBRALA en tu base. El arquitecto decidió que esa carta NO suma en lo que lee el vendedor.
   - Con las dos cartas aprobadas y devuelta la de MX$500.00: copia LITERAL el bloque del vendedor y lo que dice de esa carta (se espera «SE TE DEPOSITAN MX$120.00» y, en la carta, «No entra en el depósito»; di si algo de su página la sigue dando por comprada) y lo que enseña la mesa (se espera «No transfieras: hay una carta que ya se devolvió al vendedor.», sin cifra «Se deposita» ni botón de pagar, y «Quitar de la cuenta»). Pulsa «Quitar de la cuenta» y copia otra vez las dos pantallas: se espera MX$120.00 en las dos y «Confirmar pago de MX$120.00».
   - Con UNA sola carta, aprobada y devuelta: copia LITERAL el bloque del vendedor (se espera MX$0.00 y «Valor de tus 0 cartas», que ya es deuda conocida) y di si un vendedor lo entendería.
7. EL TEXTO PARA EL DUEÑO: lee `/home/user/tcg-vault-mx/.claude/borradores-pr/body_neto_vendedor.md` (64 líneas; solo lectura; las marcas «AL ABRIR» las cierra el orquestador) y marca cada frase que, con «No llegó» y la rebaja aceptada ya publicados, sea FALSA, imprecisa o ya no aplique, con la frase corregida y tu medida. La viñeta «Caso raro, solo en solicitudes viejas…» es nueva: confírmala o corrígela con lo que midas en el punto 6. Datos para comprobar: la rebaja aceptada se publicó como PR 219 y «No llegó» es la PR 222.
8. SUITES: integración `neto-vendedor` y `no-llego-aprobada`; vitest de la mesa (`m5`); `tsc` de backend y frontend; paridad de textos es/en; el Playwright real que exista de la página del vendedor y de «Solicitudes de venta».

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
NV-Q1 (baja vencida sin barrer: el vendedor y la mesa difieren; 2027-01-31), NV-Q2 a NV-Q4 (pantalla, bajas, 2027-01-31), §AJUSTE-PANTALLA, NL-Q1, NL-Q3 a NL-Q7 (pantalla de la mesa), el orden de las cartas en la mesa (ORDEN-CARTAS-SOLICITUD), la bitácora sin detalle.

## Tu sección de STATUS
Ids que traía tu sección antes de las uniones y que la versión actual no trae: AL-Q4, BA-Q3, BA-Q4, CT-Q3, NV-Q1 a NV-Q5. Su texto está en `git show 116f5981:docs/STATUS.md` y en `git show 77758e1c:docs/STATUS.md`. Repón los que sigan abiertos y di cuáles das por cerrados.

## Informe (≤14 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 8 con los textos LITERALES que pide cada uno; BA-Q2: corregido o no; frases del borrador a corregir; hallazgos nuevos con id (siguiendo tu numeración NV-Q…), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
