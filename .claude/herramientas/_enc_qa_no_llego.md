# Encargo: compuerta de CALIDAD (pruebas, pantalla y experiencia) de §NO-LLEGO-APROBADA

DINERO, módulo `buylist`. Eres un agente nuevo: no conoces el lote. `seguridad-lead` mide a la vez, por su cuenta (carreras por HTTP, ataques, mutaciones, permisos): no lo repitas.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-nl`; datos de Postgres: `/var/tmp/qa-nl-pg`; puertos SOLO 60000-60499. UNA sola pila; el disco está justo.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`. La CABEZA a medir y el SHA de lo publicado (`production`, de donde nace la rama) te los doy en el mensaje de arranque. Lee ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (37 líneas; fíjate en §5 «Para el dueño» y §6 «Límites»). De `docs/STATUS.md`: `## Backend` y `## Frontend`. El diff del lote es corto: `git diff <production>..<cabeza> --stat` y, de `frontend/src`, entero.

## El lote en corto (lo que ve el dueño)
En «Solicitudes de venta» (`/admin/m5`), el dueño revisa las cartas que un vendedor le mandó. Puede marcar una carta como «No llegó» y, si después aparece, aprobarla con «Aprobar al pactado». Antes de este lote, esa carta aprobada NO sumaba en «Se deposita»: con cartas de MX$500.00 y MX$300.00 y envío de MX$180.00, la mesa enseñaba MX$120.00 en vez de MX$620.00, y al confirmar el pago por SPEI con esa cifra el sistema lo rechazaba. Además se podía aprobar (y pagar) una carta no aceptada que ya se le había devuelto al vendedor (botón «Entregada»). El lote: (1) la carta aprobada suma, venga de donde venga; (2) al aprobar una carta que estaba no aceptada se limpia su recogida; (3) lo ya «Entregada» no se aprueba ni se ajusta, y su fila ya no pinta el selector ni los botones de decisión; (4) dos avisos nuevos en español: «Esta carta ya se le devolvió al vendedor; no se aprueba ni se ajusta. No se guardó nada.» y «No se marcó como entregada porque la carta cambió. No la devuelvas todavía: revisa su estado.»; (5) si «Entregada» y aprobar se pulsan a la vez, solo una gana.
Sin migración ni cambios en la base de datos.

## Qué mides (UNA pila tuya: Postgres, Redis, API y tienda COMPILADA sin simulados; español; la mesa a 1280 px y la página del vendedor a 390 y 1280 px), con k/N y los TEXTOS Y CIFRAS LITERALES de pantalla
1. Suites: `no-llego-aprobada` (integración); vitest de `admin/m5` (incluidas las dos pruebas nuevas del lote); unitarias de `buylist`; `tsc --noEmit` de los dos lados; paridad de textos es/en.
2. EL CASO DEL DUEÑO, en pantalla y de punta a punta (dos cartas, MX$500.00 y MX$300.00; envío MX$180.00), con la solicitud ya recibida:
   a) marca una carta «No llegó»: qué dicen «Total aprobado» y «Se deposita»;
   b) la aprueba con «Aprobar al pactado»: ¿«Se deposita» sube SIN recargar la página?, ¿a qué cifra?;
   c) «Pagar por SPEI» → «Confirmar pago de …»: la cifra del diálogo, que sella a la primera, y lo que queda en «Cerradas» («Monto neto depositado»);
   d) lo mismo en el otro orden (aprobar → «No llegó» → aprobar) y con la versión recibida ya confirmada.
   Repite (a)-(c) contra la base (una segunda instancia SOLO del backend de `production`, o por HTTP) para dejar medido el «antes».
3. LO YA DEVUELTO: carta «No aceptar» (causa distinta de «No llegó») → el vendedor elige cómo recoger → «Entregada». La fila: ¿qué pinta (texto «Entregada el …»)?, ¿quedan selector o botones de decisión? Y la carta no aceptada SIN entregar: conserva sus botones.
4. LOS DOS AVISOS, provocados con dos pestañas del mismo dueño (una se queda vieja): (i) pestaña A marca «Entregada»; pestaña B, sin recargar, pulsa «Aprobar al pactado» (y, aparte, «Bajar precio»/ajustar): texto literal del aviso, ¿cierra el modal?, ¿la lista se recarga sola y la fila queda sin botones?; (ii) pestaña A aprueba la carta; pestaña B, sin recargar, pulsa «Entregada»: texto literal, recarga. ¿Algún caso deja ver inglés crudo o «Error del servidor. Intenta de nuevo.»? ¿El aviso se entiende sin saber de sistemas?
5. LA PÁGINA DEL VENDEDOR en cada paso del punto 2 y del 3: qué ve de la carta («no llegó», aprobada, su recogida), y tras aprobar una carta que estaba no aceptada: ¿desaparece el bloque de recogida?, ¿le queda algún texto que contradiga que se le va a pagar? ¿Qué correos salen en cada paso (los que capture la pila local; di el asunto literal)? El contrato declara que NO sale correo al aprobar una rechazada: confírmalo.
6. LOS LÍMITES DEL ANEXO §6, medidos en pantalla para poder decírselos bien al dueño (texto literal de lo que la mesa contesta en cada uno): (i) «No llegó» que llegó en una versión que vale menos; (ii) «No llegó» sobre una carta con rebaja ya aceptada por el vendedor; (iii) solicitud ya cerrada; (iv) fila vieja aprobada y ya entregada (sembrada): cómo se ve y cómo se saca con la casilla y el rechazo múltiple (causa «Otra»), y que después se puede pagar; (v) el arreglo que NO se debe recomendar («rechazar como Otra y aprobar») con una sola carta: qué pasa de verdad.
7. REGRESIÓN de la mesa: aprobar, «No aceptar», «No llegó», «Bajar precio», rechazo múltiple, «Entregada» y el pago siguen funcionando como antes en una solicitud normal; las pruebas Playwright reales que existan de «Solicitudes de venta» y de la página del vendedor.
8. EL TEXTO PARA EL DUEÑO: si existe `/home/user/tcg-vault-mx/.claude/borradores-pr/body_no_llego_aprobada.md`, recórrelo frase por frase y dame la lista de frases FALSAS, IMPRECISAS o que no se pueden comprobar, con el texto literal que sí se ve. (No lo edites: es del orquestador.) Si no existe, dame tú los textos literales de pantalla que el dueño necesita para: qué hacer si marcó «No llegó» y sí venía; qué NO hacer; y qué ve si pulsa algo sobre una carta ya entregada.
9. Juicio de experiencia: ¿el dueño puede equivocarse y pagar de más o devolver una carta que va a pagar?, ¿qué le falta ver?

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
`ids-stamped-ingest` (IDS-B7) roja también en la base. Límites declarados en el anexo §6 (con rol y fecha). La baja vencida sin barrer (NV-Q1) y la nota del diálogo de pago (SPEI-NOTA-FALSA) son deudas de otros lotes. La página del vendedor todavía no enseña la cifra del depósito con la cuenta de la mesa: eso es otro lote (§NETO-VENDEDOR), aún sin publicar.

## Informe (≤14 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 7; los textos y cifras literales de los puntos 2, 3, 4 y 6; la lista del punto 8; hallazgos con id (NL-Q1, NL-Q2, …), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit de STATUS; limpieza hecha.
