# Encargo: `frontend`, §CARDSHOW-BOLETOS — etapa E2a de pantalla (ajustes de la enmienda 3 al panel y a la página de E1; TODAVÍA SIN comprar)

Rol `frontend` (UX/UI + front). Fecha del dueño: la venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza que encuentres (hoy `ca0d01b59e9490be46542170d7bba2e6efe6b160`). A la vez trabaja ahí un `backend` en `backend/` (verás cambios suyos sin commitear: no son tuyos, no los toques): tú solo `frontend/`, `docs/DESIGN_SYSTEM.md` si hiciera falta y tu sección de `docs/STATUS.md` (150 líneas justas: no puede crecer). `git commit -- <rutas exactas>`; si git dice que el índice está ocupado, espera y reintenta.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-cs2` (con `tmp` como `TMPDIR`); puertos SOLO 61500-61999. Capturas en `/tmp/claude-0/s/336600705582/scratchpad/cs2-capturas` (esa carpeta NO se borra).

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (150 líneas). La enmienda 3 ratificó tu E1 (`MX$50.00`, «[monto al guardar]», `/card-show` solo en español, el vocabulario de motivos) y te deja estos cambios. Lee: §3 líneas 28-36, §5 líneas 52-55 y 61, §8 línea 97 («E2 además») y los criterios CSB-28, CSB-29, CSB-30 y CSB-32 (líneas 125-130).

## Qué cambias (cada punto con su prueba, ROJA antes del arreglo)
1. **«N ediciones más» lo manda el servidor** (§3 y CSB-29): la página pinta `pass.moreEditions`; 0 o ausente ⇒ sin ese renglón. Se quita la resta que hoy hace la pantalla. El servidor aún no lo manda (lo construye otro agente en esta misma publicación).
2. **Pase que ya cerró** (CSB-29): con `pass.reason = 'closed'` la página NO dice «La venta abre pronto»: dice que la venta del pase ya cerró. Revisa qué dice hoy la página para cada motivo del pase (`noEdition`, `noDates`, `notOpenYet`, `closed`, `soldOut`, `switchOff`) y que ninguno prometa algo falso; lo mismo para el boleto del día.
3. **El pase solo sale si el servidor lo manda** (§3): con `pass: null` no hay sección del pase. En el panel, con `public: false`, junto al botón de guardar la temporada se lee «Aún no se ve en la página» y por qué (falta anunciar una edición de ese año); con `public` ausente no se dice nada.
4. **«Último día de venta: {fecha}»** (§8 y CSB-32): sustituye a «Hoy se vende hasta el {fecha}…» (`admin.csx.pass.lastDayNow`); apagada o sin vender no se lee «Hoy se vende» en ningún lado.
5. **Apertura propuesta** (CSB-32): la mayor entre el 15-ene-2027 y hoy, a las 00:00, en la zona del evento (en el pase, la de la temporada); hoy es fija (`sale-status.ts`, `proposedSalesWindow`, y la propuesta de `PassSeasonPanel.tsx`). Reloj inyectado en la prueba: el 1-jul-2027 propone ese día; el 10-ene-2027 propone el 15.
6. **La página se pide sin caché** (§5 y CSB-30): hoy `fetchCardShowPage` usa `revalidate: 30` (`frontend/src/lib/api/card-show-page.ts:313`); pasa a `no-store`. Mide y di qué le hace eso a la página (si deja de ser estática) y corrige el comentario de `frontend/src/app/card-show/page.tsx:18`.
7. **Aviso de «con ventas vivas»** (§3): el editor del evento traduce `409 CS_EVENT_HAS_SALES` a un mensaje claro junto a lo que el dueño intentó (quitar el anuncio o mover la edición a otro año con boletos o pases vendidos), en es y en.
8. **`frontend/src/app/card-show/layout.tsx:71`**: fuera las fechas de diciembre y «Entrada libre» del texto que se comparte cuando no hay evento vigente; texto neutro, sin fechas, sin «gratis».
9. Limpia las dos menciones que quedan de `CS_SALES_ENABLED` (`PublicPage.tsx:29` y el título de `PublicPage.test.tsx:24`; el título de una prueba puede cambiar, sus `expect` no).

## Lo que NO entra (es el siguiente encargo de pantalla)
Comprar, pagar, «Mis boletos», la pantalla del boleto y el QR; los dos interruptores de venta (E3). No recorras la pantalla contra el servidor real todavía: el servidor está a medio construir; eso va en el encargo de comprar.

## Paso 0 (mide y repórtalo antes de construir)
Para cada punto: `fichero:línea` de lo que hay hoy y la clave de `messages` que toca, y qué pruebas existentes lo fijan.

## Reglas de este lote
- Textos en `es` y `en` con las mismas claves. Al cliente nunca «gratis», «IVA» ni «confirma tu correo». Los literales del anexo se copian tal cual; los que redactes tú van en tu informe como tabla (clave, es, en).
- Un precio o una fecha ausente no se pinta como cero ni se inventa.
- Celular primero: 390 px y 1280 px. Capturas de: la página con el pase cerrado, el panel con «Aún no se ve en la página» y el aviso de ventas vivas.
- Pruebas: rojo primero; vitest por punto. Cúbrelo con vitest y con los casos de navegador que ya existen; si aun así añades pruebas `mockOnly`, di cuántas y sus nombres (el censo lo actualiza `devops`). Sin `new RegExp` armado con argumentos de función. Ninguna prueba existente se cambia para que pase; las que cambien porque el contrato cambió, una por una con `fichero:línea`, antes y después.
- UNA compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya).

## Informe (≤ 12 líneas)
Paso 0; SHA en orden (el último, de código, SIN `[skip ci]`); k/N por punto con su rojo; tabla de textos nuevos o cambiados; `mockOnly` nuevas; pruebas existentes cambiadas; POR RATIFICAR; NO MEDIDO; qué capturas miraste; limpieza con `ps` y `lsof`.
