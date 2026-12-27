# Encargo: `arquitecto` (NUEVO), §CARDSHOW-BOLETOS, enmienda 5: lo que los constructores dejaron POR RATIFICAR

Rol `arquitecto`. Sin Bash. DINERO y DATOS PERSONALES. Escribes SOLO `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` y `docs/DECISIONES.md` de la copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`). ⛔ La copia principal `/home/user/tcg-vault-mx`. ⛔ Código, pruebas, `docs/STATUS.md`. En esa copia trabaja A LA VEZ un `backend` (E2b parte 1, cobrar): verás archivos suyos sin commitear en `backend/`; no son tuyos. No commiteas: lo hago yo tras leer tu diff entero.

## Qué hay construido (cabeza `6af6bb6a`)
- Servidor: E1, E2a y los ajustes de las enmiendas 3 y 4-bis. EN CURSO: E2b-1 (cobrar; su encargo cita del anexo las líneas 16, 34, 54-55, 62 y 65-69 y los criterios CSB-6, 9, 10, 31, 35, 36 y 37). DESPUÉS, sin empezar: E2b-2 (correo con QR, `tickets/check`, `tickets/resend`), que construirá lo que tú dejes escrito.
- Pantalla: comprar, pagar, «mis boletos» con «Qué sigue», `/card-show/boleto` (lo que abre el QR), `/card-show/reenviar` e imagen al compartir.
- El anexo va por la enmienda 4-ter (145 líneas MUY largas: léelo por tramos). Lo no dicho ahí sigue en `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` (§4 y §5, líneas 230-256).

## Lo que tienes que decidir (cada punto: ratifica, corrige o descarta, con el porqué en una línea de DECISIONES)
1. **Campos de `POST /card-show/tickets/check`.** §5 línea 58 dice «vista pública de §4» sin nombrarlos. La pantalla ya lee (`frontend/src/lib/api/card-show-tickets.ts`, 63 líneas): `status` (`paid|pending|void`), `kind` (`day|pass`), `attendee` (ya abreviado por el servidor), `event`, `venue`, `date`, `arrivedAt`, `used`, `entries`; con otro `status` o `kind` no enseña ni «Pagado» ni «No válido»: enseña error de consulta. El servidor no existe todavía. Mira que CADA estado posible de boleto, pase y compra del modelo caiga en uno de los tres valores sin que alguien entre con algo que no debía, y quién abrevia el nombre.
2. **Reenvío y el buzón.** §5 línea 59 dice «siempre `202`» y la línea 62 «reenvío 3/h por buzón». La pantalla, ante un `429` sin `Retry-After`, dice «Ya pediste varios reenvíos para ese correo. Espera hasta 1 hora.» Decide qué responde el servidor al pasar el límite de buzón de modo que NADIE pueda saber por la respuesta (ni por su tiempo) si un correo compró, con su criterio y su ROJO, y si ese texto se queda, cambia o se quita.
3. **Dos temporadas del Pase anual** (lo dejó el `backend`; su sección de `docs/STATUS.md`): hoy el público ve la primera temporada CON edición anunciada cuyo último día de venta no pasó; si todas pasaron, la primera con edición anunciada. ¿Vale?
4. **Textos nuevos de pantalla.** Están en `frontend/src/content/card-show-ticket.ts` (38 líneas: `CHECK_COPY`, `RESEND_COPY`) y en `frontend/src/content/card-show-buy.ts` (`TICKETS_COPY.next`, «Qué sigue»). Léelos TODOS y ratifícalos uno por uno; corrige el que le mienta al cliente, prometa algo que el servidor no hace o no diga qué hacer. Contrástalos con lo que decidió el dueño: el correo solo se pide a quien le llegan los QR, y esa persona los reparte (HECHOS.md fila 460); los menores de 12 no pagan ni llevan QR (filas 684 y 686); sin devoluciones salvo evento cancelado (fila 450). `HECHOS.md` está en `/home/user/tcg-vault-mx/HECHOS.md`: solo `Grep`, no lo abras entero.
5. **Por dónde se llega a «Reenviar mis boletos»:** hoy desde «mis boletos» con liga que no sirve, desde el boleto sin código o desconocido y desde comprar («¿Ya compraste?», oculto a medio pago). ¿Basta?
6. **Imagen al compartir** (`frontend/public/card-show/og.png`): ahora dice solo «TCG HUNT .mx» y «Card Show CDMX», sin fecha, sede ni precio. Decide el dueño: que conste en «Revisa el dueño…» (§8) si no está.

## Límites
- Anexo: hoy 145 líneas y 29,688 B; tope 150 líneas y 30,600 B. Aprieta antes de alargar. Los textos ratificados van en `docs/DECISIONES.md` (una entrada, como la de «Textos del panel ratificados»), no en el anexo. `docs/DECISIONES.md` pesa unos 450 KB: solo `Grep` + `Edit`, nunca `Read` entero.
- NO renumeres criterios CSB ni muevas de sitio las líneas 1 a 69: un `backend` las está leyendo por número. Lo nuevo va en líneas que ya existen o después de la 69; si no hay otro remedio, dime en el informe qué números se corrieron.
- Si un punto obliga a cambiar algo que E2b-1 ya construye (líneas 16, 34, 54-55, 62, 65-69), NO lo cambies: dímelo en el informe y lo decido yo.
- No inventes decisiones del dueño. Lo que sea suyo va a §10 como pregunta con valor por defecto.

## Informe (≤ 10 líneas)
Punto por punto: ratificado / corregido (qué) / descartado. Líneas del anexo tocadas. Qué tiene que cambiar el `frontend` (texto exacto viejo → nuevo, con `fichero:línea`) y qué debe construir E2b-2. Preguntas nuevas para el dueño, con su defecto. Tamaño final del anexo en líneas.
