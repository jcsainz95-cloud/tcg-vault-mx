# Encargo `frontend` — boletos del Card Show, E4: el Card Show en la pantalla de Finanzas (CSB-65 y CSB-66)

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas) antes de tocar nada.

- **Copia y rama:** `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, cabeza `75e2e1be` o posterior. Hay un `backend` VIVO en esa copia (sus rutas son `backend/`; tiene archivos suyos sin commitear): no toques nada suyo ni te asustes si la cabeza avanza. No escribas en la copia principal.
- **Carpeta:** `/tmp/claude-0/s/336600705582/scratchpad/fe-cs9` (con su `tmp`). **Puertos:** solo 61500-61999. **Capturas:** `/tmp/claude-0/s/336600705582/scratchpad/cs9-capturas` (esa carpeta NO se borra).
- **Tus rutas:** `frontend/` (incluidos `frontend/src/types/contract.ts`, `frontend/messages/` y `frontend/e2e/`) y tu sección de `docs/STATUS.md`. El contrato y `docs/DECISIONES.md` son del arquitecto: se leen, no se editan.

## Por qué
El dueño pidió que lo que entra por el Card Show (boletos, pases, mesas, patrocinios) se vea como otra línea de su estado de resultados, en el mes de la venta (`HECHOS.md:688`). El servidor de E4 todavía no está construido: tú construyes la pantalla contra el contrato, con respuestas de prueba.

## Contrato (léelo tú; manda lo que diga, no este resumen)
- `docs/API_CONTRACT_CARDSHOW_E4_FINANZAS.md` (69 líneas, entero): §1 las dos claves nuevas de `GET /admin/finance/pnl` (`cardShow` con 15 cifras y `withCardShow.contributionCents`), §3 (el IVA informativo pasa a incluir el del Card Show), §4 lo que NO cambia, §5 la pantalla, §6 los criterios **CSB-65** y **CSB-66**.
- `docs/DECISIONES.md`, sección «§CARDSHOW-E4 · El Card Show en Finanzas» (búscala con Grep; está al final): los textos LITERALES en español e inglés bajo `admin.m7.cardShow.` y cuándo sale cada renglón. Cópialos de ahí, no de este encargo.

## Qué hacer
1. **Tipos.** `PnlDTO` (`frontend/src/types/contract.ts:8139`) gana las dos claves. La pantalla debe aguantar que NO vengan (la tienda y el servidor no se publican a la vez): sin `cardShow` no pinta nada del Card Show y no falla.
2. **Sección «Card Show»** en la pestaña del informe de `/admin/m7`, a la vista (sin plegar), entre las 4 cifras y las preguntas (`frontend/src/app/[locale]/(admin)/admin/m7/M7View.tsx:224` y `:226`). Lee la consulta `finance-pnl` que ya existe (`:156`); no añadas otra petición.
   - Renglones, orden, cuáles son resta y cuáles salen solo si no valen 0: como dice DECISIONES. Todo en 0 ⇒ solo la frase de vacío.
   - Comisión con estimadas: el `~` y la frase con cuántas compras y cuánto. Resultado negativo: el monto con su signo «−» y el aviso.
   - **La pantalla no suma ni resta nada:** cada cifra es la que manda el servidor.
3. **En el pliegue «Ver estado de resultados completo»** (`TableFold id="statement"`, `M7View.tsx:237`): bajo el resultado neto de la tienda (`:403`), los dos renglones nuevos con su ayuda; bajo el IVA informativo (`:384` a `:395`), la nota de IVA del Card Show cuando aplica; y la nota de alcance al pie de la sección.
   - ⚠ El candado de la fórmula (UX-PNL-1) suma solo los `pnl-amount` dentro de los `pnl-line`: los renglones nuevos NO llevan esos enganches. «Resultado neto» de la tienda sigue sin el Card Show dentro (es el rojo de CSB-66).
   - El periodo anterior no trae `cardShow` (§4): los renglones nuevos no llevan columnas de comparación; no las inventes.
4. **Textos:** solo los de DECISIONES, en `frontend/messages/es.json` y `en.json` con las mismas claves (nunca abras esos archivos enteros; inserta con un guion). Si te falta un texto que DECISIONES no trae (p. ej. una etiqueta para lector de pantalla), reutiliza uno existente o ponlo y dímelo como POR RATIFICAR con su literal.

## Pruebas (cada una vista en rojo antes)
- CSB-65: con cifras; vacío; negativo (signo y aviso); con comisión estimada (singular y plural); sin `cardShow` en la respuesta no pinta ni falla; ninguna cifra calculada en pantalla.
- CSB-66: los dos renglones del estado, la nota de IVA y la de alcance; español e inglés sin claves crudas; a 400 px sin desplazamiento horizontal; el «Resultado neto» de la tienda no cambia al llegar `cardShow`.
- Ninguna prueba existente se cambia para que pase (si una cambia por el contrato: `fichero:línea`, antes y después). 0 `skip`/`only`. Si necesitas Playwright, usa el modo de respuestas de prueba que ya existe; cada `mockOnly` NUEVA obliga a un paso de censo de otro rol: evítalas y, si no puedes, dime cuántas y cuáles.

## Medir antes de informar
- vitest completo, `tsc`, lint: rc y k/N.
- Capturas a 390 y a 1280: la sección con cifras, vacía, y en negativo con comisión estimada; y el pliegue abierto con los dos renglones y la nota de IVA. Una sola compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya).

## Tablero e informe
- `docs/STATUS.md` mide 150 de 150 líneas: SUSTITUYE dentro de tu sección; no borres ids abiertos de nadie (tu punto CSB38-ESCALA se queda). Antes de commitearlo, `git diff -- docs/STATUS.md` debe enseñar SOLO tu sección: si trae renglones de otro rol, no los commitees (espera y repite). Commit propio `[skip ci]`; tu último commit, de código.
- Di en el tablero que la pantalla está construida contra respuestas de prueba (el servidor de E4 aún no existe).
- Informe ≤ 12 líneas: commits, k/N, rojos vistos, textos POR RATIFICAR (literales), pruebas previas tocadas, `mockOnly` nuevas, NO MEDIDO, rutas de las capturas y la limpieza (`ps` y `lsof` resumidos).
