# Encargo: `arquitecto`, §NO-LLEGO-APROBADA — decidir cómo convive con §BAJA-ACEPTADA antes de unir las dos ramas (módulo `buylist`, dinero)

Eres un agente nuevo: no conoces los lotes. NO tienes Bash: el orquestador mide tamaños y commitea. Escribes SOLO en la copia `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada`, y SOLO estos dos archivos: `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` y `docs/DECISIONES.md`.

## Por qué
- §NO-LLEGO-APROBADA (rama `claude/no-llego-aprobada`, cabeza `f5135840`): aprobada por calidad y seguridad; espera turno. Regla madre: «Aprobar es decir que la carta sí está; la ya devuelta no se aprueba».
- §BAJA-ACEPTADA (rama `claude/baja-aceptada`, cabeza `8d17ee19`): aprobada por las dos compuertas; se publica ANTES. Regla madre: «lo que el vendedor aceptó es lo que se paga». Esa rama ya trae dentro §AJUSTE-LEGADO y todo lo publicado hoy.
- Las dos tocan la MISMA función (`itemDecision`). «No llegó» se construyó SIN la rebaja aceptada, y las compuertas hallaron (dicho por ellas, en la rama de «No llegó» sola):
  - NL-Q2 (`qa`, 2 de 2): carta con rebaja ACEPTADA (ofertado 50000, aceptado 40000) → «No llegó» → aprobar DESDE LA MESA: la fila queda en 50000 y se depositan MX$620.00 cuando lo aceptado daba MX$520.00. La mesa aprueba SIN `received` cuando la versión ya está confirmada (`frontend/src/app/[locale]/admin/m5/M5View.tsx:1845-1851`).
  - NL-S5 (`seguridad-lead`, 1 de 1): lo mismo por API con la versión sin confirmar.
- El anexo de «No llegó», regla 4, dice: «Fallan sin escribir: baja aceptada (`409`) …». El de la rebaja aceptada, regla 1, dice: «Línea `accepted`: `approve` (estado no final) escribe `approvedPriceCents = revisedPriceCents` … también tras rechazarla», y BA-2: «Aceptar una, `reject`, `approve`: esa línea 40000, también en total y pago». Así como están, un lector no sabe cuál manda. Antes de que `backend` una las ramas hace falta UNA regla escrita.

## Lee (rutas absolutas; ⛔ Read completo de archivos de más de 120 líneas: Grep y Read con offset/limit)
1. ENTERO `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada/docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas).
2. ENTERO `/home/user/tcg-vault-mx/.claude/worktrees/baja-aceptada/docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas). ⛔ NO lo edites: ese lote está aprobado y es el siguiente en publicarse.
3. El código YA UNIDO, en copias de solo lectura que dejó el orquestador (la unión automática de las dos ramas):
   - `/tmp/claude-0/s/336600705582/scratchpad/nl-union-lectura/buylist.service.UNIDO.ts` (11,970 líneas). `itemDecision` empieza en `:8994`. Guardas del ciclo de oferta ≈`:8690-8745`; «ya devuelta» `:9056-9058`; versión recibida `:9096-9160`; rechazo `:9165-9245`; aprobar y ajustar `:9257-9420`; guardas de pago e inventario: Grep `isReturnedStillCounted`. Tiene UN solo bloque en conflicto (`:9202-9230`, en el RECHAZO): un lado trae la transacción única con la solicitud bloqueada (§AJUSTE-LEGADO regla 9) y el otro añade `alreadyReturned`; `backend` conservará las dos cosas. Lo demás se unió solo: léelo como quedará.
   - `/tmp/claude-0/s/336600705582/scratchpad/nl-union-lectura/buylist-payout.UNIDO.ts` (203 líneas; se unió sin conflicto).
4. Los hallazgos: en `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada/docs/STATUS.md`, Grep `NL-Q2`, `NL-S5`, `NL-S1`.
5. Las pruebas, solo títulos (Grep `describe(\|it(`): `/home/user/tcg-vault-mx/.claude/worktrees/no-llego-aprobada/backend/test/integration/no-llego-aprobada.e2e-spec.ts` (NL-6 en ≈`:558`) y `/home/user/tcg-vault-mx/.claude/worktrees/baja-aceptada/backend/test/integration/baja-aceptada.e2e-spec.ts` (BA-2).

## Qué decides (cada respuesta con `fichero:línea` del código UNIDO; lo que no puedas leer, dilo como NO LEÍDO)
a) Línea con rebaja ACEPTADA que está `rechazada` (por «No llegó» con sus datos de recogida, o por otra causa) y SIN entregar: qué pasa, con código HTTP y qué se escribe, en cada caso: `approve` sin `received`; `approve` con `received` igual a la versión ya confirmada; `approve` con `received` distinto; `approve` con `received` cuando la versión NO estaba confirmada; `adjust`. Lo esperado por la regla madre de la rebaja aceptada es que NUNCA se pague más de lo aceptado (40000, no 50000), y por la regla 2 de «No llegó», que al aprobar se anulen causa, recogida, fecha y motivo. Di si el código unido ya lo cumple o qué le falta.
b) Reescribe la regla 4 del anexo de «No llegó» (y lo que haga falta de la 2) para que diga lo MISMO que la regla 1 y BA-2 de la rebaja aceptada: ninguna frase de este anexo puede contradecir aquel.
c) NL-6: qué queda. Y AÑADE el criterio de dinero que falta: rebaja aceptada → «No llegó» → aprobar sin `received` ⇒ línea 40000, y esa misma cifra en el total, en «Se deposita» de la mesa, en la página del vendedor y en lo que sella `pay-spei`; causa y recogida anuladas. Con su «Rojo:» (el defecto que debe detectar: tomar lo ofertado).
d) «Qué líneas suman al depósito»: la regla 1 de «No llegó» y la de la rebaja aceptada (`countingLineWhere()`, regla 8 «lo que se lee es lo que se sella», `publishedSellRequest`) deben ser UNA sola definición tras la unión. Léelo en `buylist-payout.UNIDO.ts` y di si lo es; si hay dos que difieren, di cuál manda (la regla, no el código).
e) ¿Puede una fila ser a la vez «fila vieja» de «No llegó» (cuenta y ya se devolvió: regla 8) y «fila mal» de la rebaja aceptada (guarda más de lo aceptado)? Si puede: quién gana al pagar y al pasar a inventario (lo seguro es NO pagar: `409 PICKUP_ALREADY_DONE`) y qué cifra enseña la mesa.
f) Límite «pagar mientras otra pestaña cambia una carta» (NL-S1, §6 del anexo): la unión trae la transacción única en el rechazo. Lee si aprobar y ajustar también quedan dentro de una sola transacción con la solicitud bloqueada. NO lo des por cerrado (nadie lo ha medido): di qué debe RE-MEDIR `seguridad-lead` sobre la unión y deja el límite escrito como «a re-medir en la unión» si el código lo sugiere.

## Topes y forma
- `docs/API_CONTRACT_NO_LLEGO_APROBADA.md`: hoy 38 líneas / 5,441 B. Tope 38 líneas / 5,888 B: NO puedes añadir líneas; reescribe en su sitio (te sobran unos 440 B). El orquestador lo mide; si te pasas, te lo devuelve.
- `docs/DECISIONES.md` (1,288 líneas: ⛔ leerlo entero): la entrada de este lote empieza en `:1281` («## §NO-LLEGO-APROBADA · Aprobar es decir que la carta sí está…»). Añade DENTRO de esa entrada (al final de ella) un párrafo corto y fechado «Unión con §BAJA-ACEPTADA (2026-12-24)»: qué manda y por qué. No abras una entrada nueva ni toques otras.
- ⛔ `PROJECT.md` (12,273 de 12,288 B), `docs/API_CONTRACT.md` (25,591 de 25,600 B), `docs/ARCHITECTURE.md`, el anexo de la rebaja aceptada, `docs/STATUS.md`, y cualquier código o prueba.
- Los nombres de código que cites (campos, códigos de error, funciones) y los de pantalla, cópialos del código que leíste; el orquestador los comprueba con Grep antes de commitear.

## PARA y dímelo (sin escribir nada) si
- el código unido no puede dar el resultado correcto de dinero sin cambiar una regla del anexo de la rebaja aceptada;
- hace falta una decisión del dueño (de negocio o de dinero) que no esté ya en los dos anexos;
- encuentras un camino por el que, tras la unión, se pague MÁS de lo aceptado o se pague una carta ya devuelta.

## Informe (≤14 líneas)
Los seis puntos (a-f), cada uno en una línea con su `fichero:línea`; qué reescribiste (líneas del anexo); lista corta de lo que `backend` debe construir y MEDIR en la unión (pruebas nuevas con su «Rojo:», y qué hacer si NL-6 o BA-2 se ponen rojas); qué deben re-medir `qa` y `seguridad-lead`; lo NO LEÍDO; lo que necesita al dueño, si algo.
