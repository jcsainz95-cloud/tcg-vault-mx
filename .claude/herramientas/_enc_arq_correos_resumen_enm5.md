# Encargo: `arquitecto`, §CORREOS-RESUMEN — enmienda 5 (corta): el correo manda al dueño a un campo cuyo número no es lo que paga el cliente (COR-Q7)

Rol `arquitecto` (sin Bash). Copia `/home/user/tcg-vault-mx/.claude/worktrees/correos-resumen`, rama `claude/correos-resumen`, cabeza `48090b3a504c7eaa7fe36a86deff9bbd0d389f14`. ⛔ No escribas en la copia principal ni en otras copias. Tú no commiteas.

Editas SOLO `docs/API_CONTRACT_CORREOS_RESUMEN.md` (hoy 105 líneas y 16,111 B; tope: 110 líneas y 16,800 B) y UNA línea en tu entrada de `docs/DECISIONES.md` (≈450 KB: Grep y Edit, nunca Read completo; sin pegar líneas ajenas). Sin `API_CONTRACT.md`.

## El hallazgo (calidad, 27-dic; MEDIA; medido en navegador con datos de prueba; es/en, 1280 y 390)
El cierre del bloque A (`docs/API_CONTRACT_CORREOS_RESUMEN.md:50`) le dice al dueño: «Si alguno no te parece: Inventario (editar) → Master Set → la carta → Precios → Venta → «Override» → «Guardar precios».» La ruta existe con esos nombres y en ese orden (4 de 4). Pero lo que se escribe en «Override» de «Venta» es el precio ANTES de IVA y de la comisión de cobro: con 1,300 / 1,400 / 1,500 la tienda cobra MX$1,574 / 1,695 / 1,816 (dicho por calidad; la fórmula está en `backend/src/common/money.ts:670-671`). Ni el correo ni la consola lo dicen: tras guardar, la consola muestra «Efectivo MX$1,234.00» y «Los cambios pisan lo que ve el cliente · queda en bitácora.» (`frontend/messages/es.json:9551-9555`; captura en `/tmp/claude-0/s/336600705582/scratchpad/correos-capturas-r3/es-1280-p5-guardado.png`).

Contexto del dueño (`/home/user/tcg-vault-mx/HECHOS.md`, solo lectura): `:70` (del sellado dijo «yo lo voy a meter con iva»), `:161` a `:163` y `:298` (los precios de venta que ve el cliente son finales, con IVA). No hay ninguna palabra suya sobre cómo quiere escribir el precio de venta de una carta suelta.

## Qué te pido (decide tú)
1. Qué debe decir el correo para que el dueño, siguiendo esa ruta, no se equivoque sobre lo que va a pagar el cliente. Texto EXACTO es/en, en llano (el correo es interno, solo lo lee él). Debe caber en ESTE lote: solo el texto del correo (servidor).
2. Su criterio con «Rojo:», y qué prueba existente cambia (`fichero:línea` si la puedes localizar; si no, dilo).
3. Lo que queda FUERA de este lote: la consola misma (qué dice junto a «Override» y «Efectivo», y si el dueño debería escribir el precio final). Déjalo como una línea en «Fuera» con el id COR-Q7 y, si hace falta, una pregunta al dueño con valor por defecto. No rediseñes la consola aquí.

## Límites
- No toques nada más del contrato. Si el texto nuevo cita una cifra o una regla (IVA, comisión), que sea cierta con cualquier ajuste de la tienda: compruébala con `fichero:línea` o no la cites.
- Nombres de PANTALLA como están en `frontend/messages/es.json` (⛔ abrirlo entero: Grep).

## Informe (≤ 8 líneas)
El texto decidido es/en; el criterio y su «Rojo»; la prueba que cambia; la línea de «Fuera» y la pregunta al dueño (si la hay); qué renglones tocaste. No midas líneas ni bytes.
