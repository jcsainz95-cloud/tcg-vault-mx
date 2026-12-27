# Encargo: `arquitecto`, §BOUNTY-SUGERENCIAS (turno 13) — ENMIENDA 3: lo que hallaron las dos compuertas

Eres un agente nuevo. Rol `arquitecto`: decides y escribes contrato; no construyes ni tocas código.

Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`, cabeza `25a51d5531415808bc4be71443b00e3b887b1a5f` (código `bc1257d7`; encima solo tableros). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.
Editas SOLO `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` de esa copia (hoy 111 líneas y 17,212 B; tope de esta ronda: 118 líneas y 18,400 B) y UNA línea en tu entrada de `docs/DECISIONES.md` (archivo de ≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas). No toques `docs/API_CONTRACT.md` ni `PROJECT.md`.

## Qué pasó
`qa` y `seguridad-lead` midieron el lote entero (`bc1257d7`): las dos aprobaron y nada condiciona publicar, pero dejaron hallazgos del lote. Dos son MEDIOS y se arreglan antes de publicar; los demás son bajos y entran en la misma ronda. Sus tableros están en `docs/STATUS.md` de la copia (secciones `## QA` y `## Seguridad`; busca `BS-`).

## Qué decidir (cada punto: la regla, su texto es/en si lo lleva, y su criterio con «Rojo»)
1. **Guardado cuya respuesta se pierde (BS-Q1 = BS-T2; MEDIA; es un bounty, o sea dinero).** Medido (calidad 10/10, seguridad 1/1): el `PUT` se aplica en el servidor y la respuesta no llega al navegador. En el toque siguiente la pantalla vuelve a pedir la fila (tu regla 1 de §4), la fila ya no viene (el bounty quedó encendido y §1 lo excluye) y pinta `gone`: «Esta carta ya no se sugiere. No se creó nada.», con el bounty YA activo. Además la lista de bounties de abajo no se recarga (`frontend/src/app/[locale]/(admin)/admin/m2/bounties/BountySuggestions.tsx:137-141`: `gone()` solo vuelve a pedir las sugerencias). Captura: `/tmp/claude-0/s/336600705582/scratchpad/bounty-capturas/qa/10-no-se-creo-nada-es-390.png`. La pantalla no sabe si se creó algo: decide qué debe leer y ver el dueño cuando la fila ya no viene, y cuando un guardado termina sin respuesta. Ningún texto puede afirmar lo que la pantalla no sabe.
2. **La lista de siempre no queda a la vista (BS-Q2; MEDIA).** Tu §1 dice «la pantalla pinta 5 (la lista actual queda a la vista)». Medido con 5 sugerencias: la tabla de bounties empieza en y=2179 a 390×844 y en y=1656 a 1280×800, sin ningún atajo. Capturas `01-bloque-es-390.png` y `01-bloque-es-1280.png` de esa carpeta. Decide cómo se cumple, o cambia la promesa; deja un criterio que se pueda medir en navegador.
3. **`cardId` inválido (BS-Q3 = BS-S1; BAJA).** Tu §3 dice `400 VALIDATION_ERROR`. Medido: `?cardId=%00` ⇒ `500` (3 de 3 formas; `backend/src/modules/pricing/bounty-suggestions.controller.ts:22`) y `?cardId=x` ⇒ `200` vacío. Define qué es «inválido» (forma) frente a «no existe», y qué responde cada caso.
4. **Textos (BS-Q4; BAJA).** (a) `changed` dice «El campo ya tiene el sugerido nuevo» también cuando el sugerido no cambió (cambió solo el inventario o el historial). (b) La línea `skipped` pinta contadores en 0 («0 sin precio de mercado confiable…») cuando solo alguno es mayor que 0. (c) Tras un `422 BOUNTY_BELOW_RULE` real con un precio MENOR que la tarifa, el formulario muestra el texto anterior al lote `errors.BOUNTY_BELOW_RULE`: «…Con el mismo importe no sería una oferta.» (`frontend/messages/es.json:11858`). Decide cada uno; si (c) no es de este lote, dilo y queda anotado aparte.

No decidas aquí (son de construcción y ya tienen dueño): el `role="alert"` que puede leerse dos veces (BS-Q5), la exportación sin consumidor en `demand.module.ts` (BS-T1), la simulación que no sigue los filtros (BS-T3).

## Qué leer
El anexo entero (111 líneas); las líneas citadas; las dos secciones del tablero; y en la copia principal `HECHOS.md` líneas 28, 29 y 677 (lo que el dueño ya decidió sobre bounties: no lo contradigas ni lo vuelvas a preguntar). Si algún punto toca dinero de un modo que el anexo no prevé, dilo aparte y no lo resuelvas con un texto.

Textos de pantalla: sin primera persona, es y en parejos, sin jerga para quien no es programador. Actualiza la línea «Reparto» de §6 con los criterios nuevos.

## Informe (≤ 10 líneas)
Por cada uno de los 4 puntos: qué decidiste y qué debe cambiar `backend` o `frontend`. Textos añadidos o cambiados, tal cual. Criterios nuevos con su número. Qué renglones del anexo tocaste. No midas líneas ni bytes: los mido yo.
