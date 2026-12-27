# Encargo: `arquitecto`, §MESA-ALZA-TOTAL (turno 10) — ronda de RATIFICACIÓN de la pantalla

Eres un agente nuevo. Rol `arquitecto`: decides y escribes contrato; no construyes ni tocas código.

Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-alza-total`, rama `claude/mesa-alza-total`, cabeza `4d013df2d743703cab43bd227baf11eb92f4018b`. ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.
Editas SOLO `docs/API_CONTRACT_MESA_ALZA_TOTAL.md` de esa copia (hoy 109 líneas y 18,676 B; tope de esta enmienda: 114 líneas y 19,400 B) y UNA línea en tu entrada de `docs/DECISIONES.md` (archivo de ≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas). No toques `docs/API_CONTRACT.md` ni `PROJECT.md`.

## Qué pasó
El `frontend` construyó la pantalla del lote (commits `c8c5bcd2` … `4d013df2` sobre `f8e1bb4d`; resumen en `docs/STATUS.md`, sección Frontend). Dejó cuatro cosas POR RATIFICAR y yo añado dos. Los textos nuevos de pantalla coinciden con tu tabla, carácter por carácter (lo medí, es y en).

## Qué decidir (cada punto: RATIFICADO, y entonces escríbelo en el anexo con su «Rojo» si hace falta; o NO, y di qué debe hacer la pantalla)
1. **Tu supuesto S6 era falso en parte.** En una línea YA APROBADA existe «Ajustar» y no había botón donde confirmar. El constructor lo añadió junto a la insignia (`frontend/src/app/[locale]/(admin)/admin/m5/BuylistReviewActions.tsx:160-180`): reenvía `adjust` con el monto tecleado y `expectedApprovedCents`.
2. **«Aprobar» apagado.** Tras un toque que confirmó, el botón de la fila queda apagado hasta que llega la lista nueva (`M5View.tsx:443-446`, `:702-706`, `:2075-2081`); y un `422` de INE o un tope que respondió al botón de la FILA lo deja apagado mientras su aviso siga a la vista (`price-increase.tsx`, función `riseBlocksApprove`). Si la recarga de la lista falla, sigue apagado hasta recargar la página.
3. **Doble toque y la casilla.** Un clic a menos de 24 px y de 600 ms del último botón tocado con puntero NO marca la casilla (`price-increase.tsx`: `usePressMemory`, `isSecondTap`; el teclado no cuenta). Es una heurística: puede ignorar un toque legítimo muy rápido en el mismo punto.
4. **Dónde vive un texto.** `offerIneRejected` está en `admin.m5.flow.f2.increase` y se elige en `frontend/src/components/ui/QueryState.tsx:247-252` cuando el error es `INE_REQUIRED`, quien lee es el operador y `details.reason` es `rejected` (dicho por el constructor: no cupo en `error`, que viaja con la portada y tiene tope de peso).
5. **(mío) Una prueba ahora LEE tu anexo.** `frontend/src/lib/error-audience.test.ts:242-258` busca la fila que empieza por `| Oferta sin INE (` y aplica sus tres sustituciones «a» → «b» al texto de DESIGN_SYSTEM §26. Esa fila pasa a ser dato que una prueba interpreta (prefijo y sintaxis). ¿Lo aceptas (y lo dejas dicho en el anexo, para que nadie la reformatee), o el texto vigente debe vivir en otro sitio?
6. **(mío) Criterio 14, visto en captura** (`/tmp/claude-0/s/336600705582/scratchpad/total-capturas/cuenta-sin-archivo-es-390.png`): a la cuenta `verified` o `pending` sin archivo se le pinta TODO como `none`, y eso incluye `account.kyc.noneBody`: «Solo te la pedimos si una venta supera nuestro límite. Si la subes ahora, no volvemos a pedírtela.» A esa persona justo se le vuelve a pedir porque la retención borró su archivo. ¿Ese texto le dice la verdad? Decide si el criterio 14 debe fijar los textos de ese estado, o si queda así y por qué.

## Qué leer
El anexo entero; las líneas citadas; `docs/STATUS.md` (sección Frontend, hacia la línea 141); y en la copia principal `HECHOS.md` líneas 22 y 404-408 (lo que el dueño ya decidió sobre la INE; :408 literal: «Lo de la INE ya funciono no le movamos mas»): no lo contradigas ni lo vuelvas a preguntar. Si algún punto toca dinero o permisos de un modo que el anexo no prevé, dilo aparte y no lo resuelvas con un texto.

Textos de pantalla: sin primera persona, es y en parejos, sin jerga para quien no es programador.

## Informe (≤ 9 líneas)
Por cada uno de los 6 puntos: RATIFICADO o NO, y qué debe cambiar la pantalla (o nada). Textos añadidos o cambiados, tal cual. Qué renglones del anexo tocaste. No midas líneas ni bytes: los mido yo.
