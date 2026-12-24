# Encargo: compuerta de CALIDAD (QA + E2E + UX) de §NO-LLEGO-APROBADA tras unir §BAJA-ACEPTADA (pasada CORTA)

DINERO, módulo `buylist`. Eres un agente nuevo: no conoces los lotes. `seguridad-lead` mide a la vez, por su cuenta (API, carreras, mutaciones): no lo repitas. Lo tuyo es lo que VE el dueño en la mesa, lo que ve el vendedor y los correos.

Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (reglas duras). Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/qa-nl-u`; datos de Postgres: `/var/tmp/qa-nl-u-pg`; puertos SOLO 60000-60499. UNA sola pila (Postgres, Redis, API y la tienda compilada UNA vez); el «antes» no se compila: ya está medido.

## Dónde
Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, rama `claude/no-llego-aprobada`; la CABEZA a medir, el SHA de la fusión y lo que dijo el constructor te los doy en el mensaje de arranque. Lee ENTEROS: `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas) y `docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas: reglas 1 y 8; BA-2). De `docs/STATUS.md`: `## Backend` y lo que tu sección diga de §NO-LLEGO-APROBADA (veredicto previo, sobre `d0f2572c`).

## El lote en corto
§NO-LLEGO-APROBADA: el dueño marca «No llegó» una carta de una venta, luego resulta que sí venía y la aprueba; la carta debe volver a sumar a lo que se deposita. Fue APROBADO por las dos compuertas sobre `d0f2572c`, construido SIN §BAJA-ACEPTADA («lo que el vendedor aceptó es lo que se paga»). Lo NUEVO, que es lo que mides:
1. Se unió §BAJA-ACEPTADA (`8d17ee19`, que trae además §AJUSTE-LEGADO y lo publicado).
2. Regla 4 NUEVA: una carta rechazada con rebaja ACEPTADA (ofertado MX$500.00, aceptado MX$400.00) se aprueba SIEMPRE a lo aceptado, con o sin versión confirmada, sin el correo de alza por versión; si lo recibido vale menos que lo aceptado, la tienda no deja aprobar. Antes, en esta rama sola, tu hallazgo NL-Q2: la fila quedaba en MX$500.00 y se depositaban MX$620.00 cuando lo aceptado daba MX$520.00 (2 de 2).
3. Criterio nuevo NL-10.

## Qué mides (por PANTALLA, sin simulados; k/N)
Base de las pruebas: dos cartas de MX$500.00 y MX$300.00, envío MX$180.00, inglés, español apagado.
1. NL-Q2 RE-MEDIDO (3 de 3): rebaja aceptada de MX$500.00 a MX$400.00 con la versión ya confirmada → «No llegó» → aprobar desde la mesa. Copia LITERAL lo que enseña la fila ANTES de aprobar (rótulo y cifra; se espera que aún diga MX$500.00: deuda de pantalla conocida) y DESPUÉS (se espera «Aprobada con la baja aceptada» con MX$400.00); «Se deposita» MX$520.00 sin recargar; el diálogo «Confirmar pago de MX$520.00»; el pago entra a la primera; «Monto neto depositado MX$520.00»; y la página del vendedor enseña lo mismo. Di cómo se llama el botón que el dueño pulsa en esa fila.
2. VERSIÓN SIN CONFIRMAR con rebaja aceptada → «No llegó» → aprobar: la mesa pide la versión. Eligiendo la misma: queda en MX$400.00. Eligiendo una que vale MÁS: queda en MX$400.00. Eligiendo una que vale MENOS que lo aceptado: copia LITERAL el aviso que sale y di si la fila queda igual que antes del intento.
3. EL CASO DEL DUEÑO sin rebaja (3 de 3, en corto): «No llegó» → aprobar ⇒ de MX$120.00 a MX$620.00 sin recargar; pago a la primera.
4. CORREOS (buzón local): lista TODOS los que salen en los flujos 1 y 2, con asunto y cifra. Se espera: ninguno de alza con rebaja aceptada; ninguno que prometa MX$500.00; el de pago con la cifra depositada.
5. CARTA YA DEVUELTA (regla 8), en corto: «No transfieras: hay una carta que ya se devolvió al vendedor.», «Quitar de la cuenta» (2 de 2). Y la fila sembrada a la vez devuelta y con rebaja aceptada mal guardada: qué enseña la mesa (no debe haber cifra «Se deposita» ni botón de pagar).
6. EL TEXTO PARA EL DUEÑO: lee `/home/user/tcg-vault-mx/.claude/borradores-pr/body_no_llego_aprobada.md` (83 líneas; solo lectura) y marca cada frase que, con la unión, sea FALSA, imprecisa o ya no aplique (en especial el límite de la «rebaja aceptada» y «los tres casos de avísame», que ahora deben ser dos), con la frase corregida y tu medida.
7. SUITES: integración `no-llego-aprobada` y `baja-aceptada`; unitarias de `buylist`; vitest de la mesa (`m5`); `tsc` de backend y frontend; paridad de textos es/en; el Playwright real del lote (la vez anterior: 9 de 10 y 1 saltado por tu pila sin precios de mercado: dime si ahora puedes sembrarlos).

## Conocido y ajeno (no es hallazgo salvo que resulte PEOR de lo declarado)
NL-Q1 (excepción a AUTO sin escribir en PROJECT; ahora son DOS casos de «avísame»: versión que vale menos y solicitud cerrada), NL-Q3 a NL-Q6 (pantalla, bajas), el aviso equivocado en «versión que vale menos» sin rebaja, la carta devuelta que ya está en inventario (sin botón), la bitácora sin detalle.

## Informe (≤14 líneas)
VEREDICTO (APROBADO / APROBADO CON OBSERVACIONES / RECHAZADO) y si algo CONDICIONA publicar; k/N de los puntos 1 a 7 con los textos LITERALES que pide cada uno; NL-Q2: cerrado o no; frases del borrador a corregir; hallazgos nuevos con id (siguiendo tu numeración NL-Q…), severidad, rol dueño y fecha; lo NO MEDIDO; SHA de tu commit; limpieza hecha.
