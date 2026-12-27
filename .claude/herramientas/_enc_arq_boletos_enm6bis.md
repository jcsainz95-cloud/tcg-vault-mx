# Encargo: `arquitecto`, §CARDSHOW-BOLETOS — enmienda 6-bis (cinco huecos de «ver ventas» antes de construir E3)

Rol `arquitecto`. Trabajo corto. No hay Bash: lees con `Read` (por tramos) y `Grep`, escribes con `Edit`.

## Dónde
- `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos/docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (160 líneas MUY largas: léelo por tramos con `offset`/`limit`; lo tuyo es §11, líneas 150 a 160, y la línea 99) y `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos/docs/DECISIONES.md` (472 KB: SOLO `Grep` + `Edit`; busca «6 · Ventas (anexo §11)»). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`.
- La enmienda 6 (§11) está en el árbol SIN commitear: la escribió otro arquitecto hace unos minutos; tú la completas. Sin commit (lo hago yo).
- Contexto del mismo anexo: línea 16 (pago tardío), líneas 66 a 68 (avisos de Stripe, filas de reembolso, «Compra nunca honrada: `auto`, ni ingreso ni devolución en finanzas»), línea 23 (qué datos se piden), CSB-16, CSB-43 y CSB-44. Del contrato de eventos (`docs/API_CONTRACT_CARDSHOW_EVENTOS.md` de esa copia): líneas 167 a 171 (exportación de contactos) y 180 a 183 (ventas y asistentes).

## Lo que falta (decides tú; no te dicto la solución)
1. **`refunded` y `net` con un pago tardío sin lugar.** Línea 151: «`qty|cents|gross`: con `paidAt`, aunque se devuelva (`auto` no). `refunded|disputed`: filas sin `reversedAt`; `net` las resta». Leído al pie de la letra, la fila `auto` (no tiene `reversedAt`) entra en `refunded` y `net` resta un dinero que nunca entró en `gross`: al dueño no le cuadra. Déjalo dicho sin ambigüedad y que un criterio lo ejercite con su ROJO (CSB-43 solo comprueba Σ días = `gross`).
2. **`card` y `cash`:** no dice de qué son parte ni qué deben sumar.
3. **`fee`:** la comisión llega «con reintento» (línea 67). Mientras a una compra no le ha llegado, ¿qué ve el dueño? Que la pantalla no dé por completa una cifra que no lo está.
4. **CSV de asistentes:** «como EV §3.2» no dice qué columnas lleva. La lista dice «sin correo ni celular»; ¿el CSV también? Son datos personales: que quede escrito qué lleva y qué no, y que un criterio lo cubra.
5. **«Revisa el dueño» (línea 99):** al acortar se perdieron tres precisiones de la lista que copio en la publicación: «anunciar abril **con sede, precios** y pase», «(si no, **avisar** sin prender la venta)» y «**cada teléfono** del personal lee un QR». Se recortaron solo por el tope: repónlas, o dime por qué sobran.

## Límites
- El anexo puede llegar a **165 líneas y 34,500 B**. NO muevas de sitio las líneas 1 a 149 (hay encargos que las citan por número; la 99 se edita en su sitio) ni renumeres criterios: lo nuevo va dentro de las líneas de §11 o al final. Cada criterio nuevo, con su ROJO.
- No inventes decisiones del dueño: lo suyo va a §10 con valor por defecto. Lo que ya decidió está en `/home/user/tcg-vault-mx/HECHOS.md` (solo `Grep`).
- El porqué de cada cosa, en una línea de DECISIONES (junto a «6 · Ventas»).
- Relee los tramos que toques: un `Edit` puede pegar dos líneas o comerse un encabezado.

## Informe (≤ 6 líneas)
Qué quedó escrito y en qué línea por cada punto; tamaño final en líneas; si algo cambia lo que `backend` o `frontend` construyen; preguntas nuevas para el dueño.
