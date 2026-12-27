# Encargo: `arquitecto`, §PROVEEDORES-ANCLA (turno 11) — ratificación tras construir el servidor (módulo de DINERO)

Eres un agente nuevo. Rol `arquitecto`: decides y escribes contrato; no construyes ni tocas código.

Copia `/home/user/tcg-vault-mx/.claude/worktrees/proveedores-ancla`, rama `claude/proveedores-ancla`, cabeza `2eb3caf2b45397aec992cded55641b806661e944` (el `backend` terminó; falta la pantalla, que espera tu respuesta). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.

Escribes SOLO `docs/API_CONTRACT_PROVEEDORES_ANCLA.md` (hoy 80 líneas y 11,448 B; tope 84 líneas y 12,300 B) y, si cambia una decisión, UNA línea dentro de tu entrada «§PROVEEDORES-ANCLA» de `docs/DECISIONES.md` (línea 1415; ≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas). No toques `docs/API_CONTRACT.md` ni `PROJECT.md`.

Lo que el dueño ya decidió (no se le vuelve a preguntar; `/home/user/tcg-vault-mx/HECHOS.md:285`, `:287`, `:341`): no paga más que el mercado; tope de oferta = 100 % del mercado. Este lote solo puede BAJAR lo que se paga.

## Lo que el constructor dejó POR RATIFICAR (dicho por él; el código lo leí yo)
**(a) Toca dinero — acabado de una sugerida.** `pickFinish` elige el acabado de MENOR precio (`backend/src/modules/supply/supply-suggest.logic.ts:120-132`). El §2 dice que «acabado… usa ref». Caso: el acabado que hoy se elegiría por el crudo está en pausa (`ref` null) y otro acabado sí tiene `ref`, pero cuesta MÁS que el crudo del primero. El §2 literal saltaría al segundo y lo publicaría: la tienda pagaría más por esa carta que hoy. El constructor NO salta: la deja `skipped` con `skipReason:'unverified'` sobre el acabado de hoy (`supply-suggest.service.ts`, en `run`: `pickBy('ref')`, y si su precio supera al de `pickBy('raw')`, se queda con el de hoy y marca `unverified`). Si el otro acabado cuesta menos que el crudo del primero, sí salta a él.
**(b) Crudo null con ancla.** El §1 dice `ref` y `cap` null; no dice `basis`. El servidor devuelve `priceBasis:'market'` (`supply-pricing.service.ts`: `paused(raw)` y `apply`, «sin crudo no hay ni ref ni cap… aunque haya ancla»). Di qué `basis` rige y qué lee el dueño en ese caso.
**(c) GET de sugeridas.** El §2 «Forma» dice que `draft`/`skipped` se calculan al leer; el criterio 9 dice que en «Apagada» y «Vigilando» todo queda como hoy. El servidor recalcula SOLO en «Activa» (`quoteIfActive`); fuera enseña lo guardado con `priceBasis:'market'`.

## Lo que vi yo al leer su diff (decide si es hallazgo o está bien)
**(d)** En «Activa», el GET recalcula también las filas `skipped` cuyo motivo es `market_jump` (se guardan con `unitCents:null`): ahora enseñan un precio por pieza calculado con el número de hoy, justo el que la cuarentena por salto pone en duda. Publicarla a mano sigue dando 409 (`publishTx`). ¿Debe enseñarse ese precio?
**(e)** Sin precio de mercado y con precio fijo, hoy no hay tope (igual que antes del lote). Con (b) eso sigue así aunque exista un precio comprobado. ¿Queda escrito como límite o como pregunta al dueño?

## Qué necesito de ti
Para cada punto: RATIFICADO, RATIFICADO CON CAMBIO (di el cambio exacto y a quién le toca: `backend` o `frontend`) o NO (di la regla). Si un punto mueve un texto de la tabla del §4 o un criterio del §5, escríbelo en el anexo. Si algo que ve o paga el dueño cambia respecto de lo que ya decidió, va como pregunta con respuesta por defecto en el §7. No reabras lo demás.

## Informe (≤ 8 líneas)
Veredicto por punto (a) a (e), qué renglones del anexo cambiaron, y si queda trabajo para el `backend` antes de que entre el `frontend`. No midas líneas ni bytes: los mido yo.
