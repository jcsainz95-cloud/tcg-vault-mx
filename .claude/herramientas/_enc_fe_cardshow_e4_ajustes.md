# Encargo `frontend` — boletos del Card Show: tres ajustes de pantalla que decidió el arquitecto (Finanzas y ficha de contacto)

Lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (27 reglas) antes de tocar nada.

- **Copia y rama:** `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, cabeza `9ec78eed` o posterior. Hay un `backend` VIVO en esa copia (sus rutas son `backend/`; tiene archivos suyos sin commitear y commitea a ratos): no toques nada suyo ni te asustes si la cabeza avanza. No escribas en la copia principal. ⛔ `git push`.
- **Carpeta:** `/tmp/claude-0/s/336600705582/scratchpad/fe-cs10` (con su `tmp`). **Puertos:** solo 61500-61999. **Capturas:** `/tmp/claude-0/s/336600705582/scratchpad/cs10-capturas` (esa carpeta NO se borra).
- **Tus rutas:** `frontend/` (incluidos `frontend/src/types/contract.ts`, `frontend/src/lib/api/`, `frontend/messages/` y `frontend/e2e/`) y tu sección de `docs/STATUS.md`. El contrato y `docs/DECISIONES.md` son del arquitecto: se leen, no se editan.

## De dónde sale
Otro `frontend` construyó hoy la pantalla de Finanzas del Card Show (`58c2b309`, `6b0513e7`) contra respuestas de prueba, y dejó tres interpretaciones por ratificar. El arquitecto las decidió (commits `632f2bc7` y `9ec78eed`). Los textos LITERALES, en español e inglés, están en `docs/DECISIONES.md`: búscalos con Grep («Puntos de pantalla y de «Ventas»» y «Ratificación de E3 (servidor)», al final del documento). Cópialos de ahí letra por letra, no de este encargo. La pantalla sigue sin sumar ni restar nada.

## Qué hacer
1. **IVA en negativo** (sección «Card Show», `frontend/src/app/[locale]/(admin)/admin/m7/CardShowPnl.tsx`, el renglón `rows.iva` ≈:68, y la nota `CardShowIvaNote` ≈:110). Hoy, cuando `ivaCents < 0`, se lee «− IVA incluido en lo cobrado −MX$689.66» (doble signo; mírala en `/tmp/claude-0/s/336600705582/scratchpad/cs9-capturas/seccion-negativo-estimada-390-es.png`). Decidido: con `ivaCents < 0` el renglón lleva marca «+» (la etiqueta para lector de pantalla que ya existe, `admin.m7.pnl.signAdds`), el monto SIN signo y el texto nuevo `rows.ivaRefunded`; y la nota bajo el IVA informativo usa el texto nuevo `ivaNoteNegative`, también con el monto sin signo. Con `ivaCents ≥ 0` todo queda como está. Quitar el signo no cuenta como calcular (lo dice DECISIONES).
2. **Bloque «IVA cobrado» de la página** (`M7View.tsx` ≈:443-475; la cifra es `iva.data.ivaCollectedCents`). Si `iva.data.cardShow.ivaCollectedCents` no es 0, bajo la cifra va el texto nuevo `admin.m7.iva.cardShowNote` con `amount` = ese campo. Sin `cardShow` en la respuesta, o en 0, nada. El tipo ya existe (`frontend/src/types/contract.ts` ≈:8354, `IvaReportDTO.cardShow?`); su comentario dice que la pantalla no lo pinta: ponlo al día.
3. **Ficha de contacto** (`frontend/src/app/[locale]/(admin)/admin/card-show/_cs/ContactsTab.tsx`: compras de boletos ≈:287-289 y `Passes` ≈:320-345; tipos en `frontend/src/lib/api/card-show-events.ts` ≈:220-246). En las dos listas, si el estado de la compra no es `paid`, la línea termina con el sufijo que dice DECISIONES para `refunded`, `disputed` y `cancelled`. El estado de las compras de boletos el servidor ya lo manda (`status`; contrato: `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` renglones 157-158); el de los pases lo añade el servidor en este mismo lote (contrato: `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` renglón 155). Decláralo OPCIONAL en los tipos: sin estado, o con uno que no conozcas, no se pinta sufijo ni clave cruda.
4. **Textos:** solo los de DECISIONES, en `frontend/messages/es.json` y `en.json` con las mismas claves (nunca abras esos archivos enteros; inserta con un guion). El nombre de las claves de los tres sufijos lo eliges tú (bajo `admin.csx.ct.`). Si te falta un texto que DECISIONES no trae, reutiliza uno existente o dímelo como POR RATIFICAR con su literal.

## Pruebas (cada una vista en rojo antes)
- Punto 1: con `ivaCents < 0`, el renglón lleva la marca de suma, el texto nuevo y el monto sin «−»; la nota del estado usa el texto nuevo; con `ivaCents > 0` no cambia nada de lo que ya probaba `M7View.cardShow.test.tsx`.
- Punto 2: con, sin y en 0; el monto es el del campo, no uno calculado.
- Punto 3: `refunded`, `disputed`, `cancelled`, `paid`, sin estado y un estado desconocido, en las dos listas; español e inglés sin claves crudas.
- Ninguna prueba existente se cambia para que pase (si una cambia por la decisión: `fichero:línea`, antes y después). 0 `skip`/`only`; sin `new RegExp` armado con argumentos. Cada `mockOnly` NUEVA en Playwright obliga a un paso de censo de otro rol: evítalas y, si no puedes, dime cuántas y cuáles.

## Medir antes de informar
- vitest completo, `tsc`, lint: rc y k/N.
- Capturas a 390 y a 1280: la sección con IVA negativo, el pliegue con la nota nueva, el bloque «IVA cobrado» con su nota, y la ficha de un contacto con una compra devuelta y un pase en disputa. Una sola compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya). Sin desplazamiento horizontal a 390.

## Tablero e informe
- `docs/STATUS.md` mide 150 de 150 líneas: SUSTITUYE dentro de tu sección; no borres ids abiertos de nadie. Quita de tu sección lo que ya quedó decidido (la frase de «IVA acumulado… sin texto que lo diga» y el punto CSB38-ESCALA: el arquitecto fijó la exigencia en 8 px por módulo y no hay cambio de código). Antes de commitearlo, `git diff -- docs/STATUS.md` debe enseñar SOLO tu sección: si trae renglones de otro rol, no los commitees (espera y repite). Commit propio `[skip ci]`; tu último commit, de código.
- Informe ≤ 12 líneas: commits, k/N, rojos vistos, textos POR RATIFICAR (literales), pruebas previas tocadas, `mockOnly` nuevas, NO MEDIDO, rutas de las capturas y la limpieza (`ps` y `lsof` resumidos).
