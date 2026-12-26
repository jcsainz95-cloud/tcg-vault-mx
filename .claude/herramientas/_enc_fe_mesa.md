# Encargo: `frontend`, §MESA-VERSION — la mesa de compra deja teclear el precio de una versión sin precio y trata como «no vista» la carta «No llegó» que sí llega

Eres un agente nuevo. Rol `frontend`: `frontend/` (incluido `frontend/src/types/contract.ts`) y tu sección de `docs/STATUS.md`. El servidor ya está construido en la misma copia (`414a3848`, `53984870`): no toques `backend/`.

Lee primero ENTEROS: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras) y, en tu copia, `docs/API_CONTRACT_MESA_VERSION.md` (66 líneas; para ti mandan «Aviso y textos», «Señales para la pantalla», los criterios 8 y 16 y los supuestos S1, S2 y S7). De `docs/API_CONTRACT_PATRON_COMPRA.md` solo la regla 9 (cómo se nombra una versión: ya está hecho en `frontend/src/lib/buylist-version.ts`, úsalo). De `docs/DESIGN_SYSTEM.md` solo lo que necesites (Grep).

## De qué va (pantalla «Solicitudes de venta», `/admin/m5`; es dinero: la tienda paga lo que aquí se apruebe)
1. **Versión sin precio (solo con «Precios con evidencia» activa).** Hoy, si llega una versión para la que no hay precio, «Aprobar al pactado» falla y la única salida es «Carta distinta». Ahora el servidor avisa cuándo se puede teclear el monto (`422 VERSION_PRICE_UNAVAILABLE` con `details.manualPriceAllowed === true`): la fila lo explica y ofrece «Bajar precio»; lo que se envíe queda como tope de esa carta y el vendedor decide.
2. **Carta marcada «No llegó» que sí llega (en todos los modos).** Hoy esa fila esconde el selector de lo que llegó si ya había una versión escrita y deja aprobar como lo declarado. Ahora se trata como no vista: hay que elegir qué llegó; si vale menos, el servidor abre la baja al vendedor en vez de aprobar.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/mesa-version`, rama `claude/mesa-version`. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/fe-mesa`; si necesitas servidor real, datos de Postgres en `/var/tmp/fe-mesa-pg`; puertos SOLO 63000-63499.
**A la vez trabaja OTRO agente (`backend`) en esta misma copia**, solo en `backend/test/` y en su sección del tablero. No toques ni commitees nada suyo. `docs/STATUS.md` lo compartís: edita SOLO tu sección y, en el MISMO comando en que commitees esa ruta, comprueba antes con `git -C <copia> diff -- docs/STATUS.md` que el diff solo toca tu sección; si trae líneas de la suya, espera un minuto y vuelve a mirar. Si git dice que el índice está bloqueado, espera y reintenta (no borres el candado).

## PASO 0 — medir ANTES de tocar nada (va lo PRIMERO de tu informe). Si S1 o S7 son falsos: PARA e informa solo eso
- **S1.** Tras recibir la solicitud sin `items` (`M5View.tsx:359-360`), la mesa elige la versión en la fila.
- **S7.** La fila trae `rejectionCode` y `revision.state` (`frontend/src/types/contract.ts:3885`) y el panel «Bajar precio» envía lo elegido.
- **S2 (pantallas).** Con un desglose como el que guarda el servidor para el monto tecleado (`source:'received'`, mercado y castigo `null`; en el admin además `manual:true`), ni la mesa ni el portal del vendedor pintan ningún «MX$0.00» ni un renglón vacío. Si lo pintan, eso también se arregla aquí: dilo.

## Qué construir
- **Tipos** (`frontend/src/types/contract.ts`): lo aditivo del contrato (`manual?: true` en el desglose del admin; `details.manualPriceAllowed`; `details.itemStatus` del `409 ITEM_FINAL`).
- **Señal (a), monto tecleado (criterio 8):** tal cual la sección «Señales para la pantalla». Sin `manualPriceAllowed === true` todo sigue como hoy (mismos textos, misma prueba `M5View.received-version.test.tsx:64` sin tocar). Con ella: el aviso de la fila con el texto nuevo y el botón «Bajar precio» dentro del aviso (abre el panel `reduce` de `BuylistReviewActions.tsx`; hace falta porque con una baja viva la fila no lo trae), el panel con la frase del tope, y el envío con la MISMA elección que se aprobó. Cambiar la elección borra la marca.
- **Señal (b), línea reaparecida (criterio 16):** tal cual «Regla 8, pantalla» y «Señales (b)»: el selector sale también con versión escrita y sin valor por defecto, con su frase encima; «Aprobar al pactado» no se habilita sin elegir y envía lo elegido; el panel «Bajar precio» envía la elección y no deja enviar sin ella. Cada respuesta que lista el contrato tiene su texto claro (incluido el `409 ITEM_FINAL` con `itemStatus:'rechazada'`).
- **Tienda simulada:** que responda como el servidor real en estos casos (el `422` con la marca, la reaparecida que abre baja). Sigue el patrón del lote anterior (`frontend/src/lib/api/buylist-pattern-mock.ts`): nada de la simulación puede aparecer en la tienda compilada para producción; compruébalo.

## Cuidados
- La pantalla NO calcula dinero ni adivina: solo usa las señales escritas en el contrato. Si te falta una señal, no la inventes: dilo en POR RATIFICAR.
- Fuera de este encargo (va en otro lote; no lo arregles): que la mesa avise cuánto se va a pagar cuando llega una versión MÁS cara, y el tope del operador en esa alza. Si tu trabajo lo toca de lado, dilo.
- No cambies qué se manda en una fila normal (sin «No llegó» y con precio): sus pruebas de hoy siguen verdes sin tocar ningún `expect`.
- Textos nuevos en `frontend/messages/es.json` y `en.json`, con las frases EXACTAS del contrato (no abras los archivos enteros: Grep y Read con offset). Nombres de versión: los de `buylist-version.ts`.
- Prueba Playwright nueva con `mockOnly`: dime su nombre exacto y cuántas son; el censo lo actualiza `devops`.

## Pruebas
Unitarias (vitest) para 8 y 16 con su «Rojo» DEMOSTRADO (el del 16: ocultar el selector con `receivedVersionSet`; el del 8: ofrecer el monto sin la marca, y no enviar la elección; comprueba que se pone roja, restaura; di k/N). Navegador (Playwright, `--trace off`), es y en, 390 y 1280: del `422` con marca a la propuesta enviada usando solo lo que dice la pantalla; y la fila «No llegó» de elegir a propuesta enviada.
Capturas (datos inventados, sin nombres ni correos reales) en `/tmp/claude-0/s/336600705582/scratchpad/mesa-capturas`: aviso con su botón, panel con la frase del tope, fila «No llegó» con el selector, y el texto del `ITEM_FINAL`; 390 y 1280.

## Mide al final (k/N)
`tsc --noEmit`; lint; vitest de `m5`, del portal de solicitudes y de `lib/buylist-version`; `next build` (UNA sola compilación a la vez en la máquina: antes, `pgrep -fc 'next/dist/bin/next'` debe dar 0); tus specs de Playwright; `./scripts/check-secret-defaults.sh` rc=0.

## Tablero
`docs/STATUS.md` está en 150 de 150 líneas: SUSTITUYE tu sección, no añadas ni una línea (`bash scripts/check-doc-size.sh` rc=0). Commit propio `[skip ci]` solo de esa ruta.

## Informe (≤ 14 líneas)
PASO 0 primero (S1, S7, S2); qué construiste (archivos); criterios 8 y 16 con k/N y su «Rojo»; pruebas existentes cambiadas (`fichero:línea`); pruebas `mockOnly` nuevas; lo que viste raro en pantalla; POR RATIFICAR; lo NO MEDIDO; tus SHA en orden; limpieza hecha (con las dos salidas que piden las reglas).
