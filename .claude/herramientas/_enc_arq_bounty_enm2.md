# Encargo: `arquitecto`, §BOUNTY-SUGERENCIAS (turno 13) — ronda de RATIFICACIÓN tras construir la enmienda 1

Eres un agente nuevo. Rol `arquitecto`: decides y escribes contrato; no construyes ni tocas código.

Copia `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias`, rama `claude/bounty-sugerencias`, cabeza `bf11a50ca3530eb658425067284e8d05fe635fe8`. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.
Editas SOLO `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` de esa copia (hoy 111 líneas y 16,628 B; tope de esta ronda: 115 líneas y 17,400 B) y UNA línea en tu entrada de `docs/DECISIONES.md` (archivo de ≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas). No toques `docs/API_CONTRACT.md` ni `PROJECT.md`. Puede haber en la copia un cambio de `devops` en `scripts/`: no es tuyo.

## Qué pasó
`backend` y `frontend` construyeron la enmienda 1 (servidor `63228c3a` … `aa4f8028`; pantalla `b993d314`, `20a98ec0`, `bf11a50c`). Los 23 textos del bloque coinciden con tu tabla, carácter por carácter (lo medí, es y en). Quedan cuatro puntos por decidir.

## Qué decidir (cada punto: RATIFICADO, y entonces escríbelo en el anexo con su «Rojo» si hace falta; o NO, y di qué debe hacer el servidor o la pantalla)
1. **Servidor, `skipped` con filtro.** Con solo `finish`, el filtro se aplica ANTES de preciar (`backend/src/modules/pricing/bounty-suggestions.service.ts:132`), así que `skipped` cuenta solo las omitidas de ese acabado. La pantalla siempre manda los dos filtros o ninguno.
2. **Pantalla, dos avisos a la vez.** Tras `422 BOUNTY_BELOW_RULE` el formulario pinta el aviso del rechazo y, además, `changed` o `changedKept` (`frontend/src/app/[locale]/(admin)/admin/m2/bounties/BountySuggestions.tsx:190-200` y `:447-461`).
3. **Pantalla, «Confirma otra vez» con el botón apagado.** El servidor rechaza con `BOUNTY_BELOW_RULE` cuando el precio no supera el piso `min(tarifa, mercado)` (`backend/src/modules/pricing/variant-controls.service.ts:511-533`). Tu regla 2 conserva el precio escrito también tras ese rechazo; tu regla 4 apaga el botón si el precio no supera la tarifa (`BountySuggestions.tsx:424-432`). Resultado, visto en el código: tras un rechazo real, `changedKept` le dice al dueño «Se conserva tu precio (…) … Confirma otra vez.» con el botón apagado y la pista de la tarifa debajo del campo. Lo mismo si cambió la tarifa entre abrir y confirmar y el precio escrito quedó por debajo. ¿Qué debe leer el dueño ahí?
4. **Pantalla, aviso atrasado.** `changedKept` muestra el precio del momento del aviso. Si después el dueño edita el campo, el aviso sigue diciendo el precio anterior hasta el siguiente toque (`BountySuggestions.tsx:302`: escribir no quita el aviso).

## Qué leer
El anexo entero (111 líneas); las líneas citadas; y en la copia principal `HECHOS.md` líneas 28, 29 y 677 (lo que el dueño ya decidió sobre bounties: no lo contradigas ni lo vuelvas a preguntar). Si algún punto toca dinero de un modo que el anexo no prevé, dilo aparte y no lo resuelvas con un texto.

Textos de pantalla: sin primera persona, es y en parejos, sin jerga para quien no es programador.

## Informe (≤ 8 líneas)
Por cada uno de los 4 puntos: RATIFICADO o NO, y qué debe cambiar (o nada). Textos añadidos o cambiados, tal cual. Qué renglones del anexo tocaste. No midas líneas ni bytes: los mido yo.
