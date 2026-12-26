# Encargo — `arquitecto` — §CONSOLAS-ANCLA, enmienda corta tras construir la pantalla

Lote «Paneles que dicen lo que la tienda paga». La pantalla ya está construida (cabeza `8e8c70c6` de `claude/consolas-ancla`); el servidor está terminando. El `frontend` dejó siete puntos que el contrato no decide. Decide cada uno: **o lo ratificas tal como quedó** (una línea en el contrato) **o lo cambias** (texto EXACTO es/en + criterio de aceptación con su «Rojo»). No hay nada que rediseñar.

## Dónde escribes (y dónde no)
- SOLO en la copia `/home/user/tcg-vault-mx/.claude/worktrees/consolas-ancla`: `docs/API_CONTRACT_CONSOLAS_ANCLA.md` (102 líneas; apartado NUEVO al final, «Tras construir», sin renumerar reglas ni criterios y sin quitar ningún encabezado) y `docs/DECISIONES.md` (una viñeta DENTRO de la entrada de §CONSOLAS-ANCLA; solo Grep + Edit, pesa ≈460 KB).
- ⛔ No escribas en `/home/user/tcg-vault-mx` (copia principal). ⛔ No toques código, `PROJECT.md`, `API_CONTRACT.md` ni `schema.prisma`. En esa copia trabaja a la vez un `backend`: no toques nada fuera de esos dos archivos.
- Lee con Grep + Read con `offset`/`limit`; nunca abras enteros `frontend/messages/es.json`, `en.json` ni `frontend/src/lib/api.ts`.

## Los siete puntos (todo medido en esa copia; rutas relativas a ella)
Ruta de Bounties: `frontend/src/app/[locale]/(admin)/admin/m2/bounties/`. Textos: `frontend/messages/es.json` / `en.json` (mismas líneas en los dos).

1. **«PAGAMOS» en una fila en pausa.** En Bounties la columna «PAGAMOS» (`col.pay`, `es.json:6353`; celda en `BountiesView.tsx:899`) muestra el precio configurado del bounty (en la captura, MX$8,500.00) también cuando el estado es `en_pausa`, y debajo no dice nada; `payoutCents` llega `null`. El patrón que ya existe en esa celda (comentario «§M2-B.11 punto 8», justo debajo): arriba lo configurado y una segunda línea SOLO cuando lo que se paga difiere («Se pagan {amount} · topado por…», «PENDIENTE · retenido»). Que hoy no paga solo lo dice el texto para lector de pantalla del estado (`en_pausaAria`). ¿La fila en pausa necesita decir a la vista que hoy no paga? Mira también la ficha del binder (`components/master-set/VariantPriceConsole.tsx`, aviso de pausa) por si aplica lo mismo.
2. **La frase del grupo de atención.** `group.attentionHint` (`es.json:6337`): «Están encendidos y no pagan premium. Cada uno pide una decisión.» / «These are on and paying no premium. Each one needs a decision.» encabeza ahora también a los pausados, de los que tu propio texto dice «Vuelve solo; mientras, puedes fijar la compra a mano.»
3. **La cabecera del grupo.** Quedó «ATENCIÓN · REBASADOS 0 · SIN PRECIO 1 · EN PAUSA · 3» (`BountiesView.tsx:763-766`: `group.attentionCounts` «REBASADOS {outbid} · SIN PRECIO {noPrice}» más `group.en_pausa` «EN PAUSA · {count}», que el contrato da en su línea 49). Dos formas de contar en la misma línea.
4. **«SIN REBASADOS».** Con 0 rebasados, 0 sin precio y algún pausado, la pantalla ya NO enuncia `zero.outbid` (`es.json:6449`: «Ningún bounty rebasado. Todos los encendidos pagan por encima de la tarifa vigente.»), porque sería falso; no dice nada en su lugar (`bounty-view-model.ts`, `zeroStatement`).
5. **«Comprar».** La nota «Sin precio comprobado hoy: escribe lo que pagaste.» solo la ve el súper-admin (la marca `buyNoVerifiedPrice` solo viaja a él, regla 3); el operador ve el campo vacío con la ayuda de siempre (`m1/QuickAdd.tsx`).
6. **Binder.** La celda dice «En pausa» / «Paused» (`admin.bounty.paused`, `es.json:9830`); el contrato (fila «Binder» de «Superficies») solo da el español.
7. **«Alta por lote».** Sin precio comprobado y con precio de compra a mano, el sugerido sale de ese precio a mano (regla 6) y conserva el rótulo «sugerido» (`admin.lot.suggested`, `es.json:1795`; `m1/alta/LineControls.tsx`).

Capturas (solo para mirar, no se copian al repo): `/tmp/claude-0/s/336600705582/scratchpad/consolas-capturas/` (`bounties-en-pausa-es-1280.png`, `binder-bounty-en-pausa-es-1280.png`, `alta-por-lote-superadmin-es-1280.png`, `comprar-vacio-es-1280.png`).

## Reglas
- Cada frase nueva o cambiada: EXACTA, en español y en inglés, con su clave; usa las palabras que ya están en pantalla («precio comprobado» / “verified price”, «En pausa» / “Paused”). Comprueba con Grep cada nombre de pantalla y cada clave que cites.
- Lo que cambie de pantalla lleva criterio de aceptación numerado a continuación de los que hay (17, 18…), con su «Rojo», y dice si alguna prueba existente debe cambiar (archivo y línea).
- Si un punto pide algo del servidor, dilo aparte y con la clave exacta; no lo des por hecho.
- Nada de esto cambia cuánto se paga; si crees que algún punto sí, PARA y dímelo en el informe.
- Preguntas al dueño: ninguna si puedes evitarlo; si hay una, con valor por defecto y en llano.

## Informe (≤ 12 líneas)
Por cada punto: RATIFICADO o CAMBIA (y qué). Líneas finales del contrato, si quitaste o moviste algo, y lo que NO pudiste comprobar. No tienes Bash: el orquestador mide tamaños, lee tu diff entero y commitea.
