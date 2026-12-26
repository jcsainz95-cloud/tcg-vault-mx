# Encargo — `frontend` — §CONSOLAS-ANCLA, tres ajustes de pantalla tras construir (Bounties)

Lote «Paneles que dicen lo que la tienda paga». La pantalla ya está construida y subida. El `arquitecto` decidió tres cambios de texto en Bounties y ratificó lo demás. Haces SOLO esos tres. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, del contrato `docs/API_CONTRACT_CONSOLAS_ANCLA.md` de tu copia, el apartado final «Tras construir» (criterios 17, 18 y 19) más la línea de `bounties` en «Textos».

## Los tres cambios (frases EXACTAS del contrato, es y en; claves de `admin.m2.bounties`)
1. **Criterio 17 — «PAGAMOS» en pausa.** En toda fila `en_pausa` (con o sin precio de compra a mano) el precio configurado se queda y debajo, a la vista, `row.payoutPaused`, con el mismo aspecto que la línea de «topado» que ya existe en esa celda. Las demás filas no lo llevan. La ficha del binder NO cambia.
2. **Criterio 18 — frase del grupo de atención.** Con `counts.en_pausa`, `group.attentionHintPaused` en lugar de `group.attentionHint`; sin `counts.en_pausa`, la de siempre.
3. **Criterio 19 — cabecera.** `group.en_pausa` pierde el punto medio: «ATENCIÓN · REBASADOS 0 · SIN PRECIO 1 · EN PAUSA 3».

Dónde: `frontend/src/app/[locale]/(admin)/admin/m2/bounties/BountiesView.tsx` (celda `col.pay`, ≈`:899`; cabecera ≈`:763-771`), `frontend/messages/es.json` y `en.json` (bloque `admin.m2.bounties`: `group` ≈`:6334`, `row`). Nunca abras enteros los `messages/*.json` ni `frontend/src/lib/api.ts`: Grep + Read con `offset`/`limit`.

## Pruebas
- Primero el «Rojo» de cada criterio: escribe la prueba, enséñala en rojo con el código de hoy y después en verde.
- Pruebas existentes que cambian: SOLO `BountiesView.test.tsx:1716` y `:1725` (a «EN PAUSA 1» / «PAUSED 1»). Ningún otro `expect` se toca ni se quita; ningún `skip`/`only`.
- Navegador con la tienda simulada, es y en, a 390 y 1280 de ancho: los tres criterios a la vista. Si añades casos a `e2e/consolas-ancla.spec.ts`, dilo en el informe (el censo E2E lo actualiza `devops`; tú nunca `--update`).
- Medidas: `tsc` 0, lint 0, vitest de la carpeta `m2/bounties` y de textos, paridad de claves es/en.

## Fuera (no lo toques)
Servidor, contrato, binder, «Comprar», «Alta por lote», foto, mesa, y los cuatro puntos ratificados («SIN REBASADOS» sin frase sustituta; nota de «Comprar» solo súper-admin; «En pausa» / «Paused» en el binder; «sugerido» en «Alta por lote»). Si ves algo más, va al informe como POR RATIFICAR, no al código.

## Entrega
- Commits pequeños solo en `frontend/`; tu sección de `docs/STATUS.md` al día (tope 150 líneas, solo tu sección; ese commit con `[skip ci]`; si al llegar hay cambios sin commitear de otro rol en ese archivo, espera a que los commitee y no los pises). Sin `push`.
- Capturas en `/tmp/claude-0/s/336600705582/scratchpad/consolas-capturas` con nombres `vuelta2-*` (no borres las que hay).
- Limpieza: tus procesos por PID, tu carpeta borrada (`rm -rf` con ruta literal, sin barra final), con `ls`, `ps` y `lsof` pegados.

## Informe (≤ 10 líneas)
VEREDICTO; por criterio 17, 18, 19: rojo previo y verde (k/N); navegador es/en 390/1280; medidas; pruebas existentes tocadas (archivo:línea); `mockOnly` o casos E2E nuevos; POR RATIFICAR; lo NO MEDIDO; SHAs en orden; limpieza.
