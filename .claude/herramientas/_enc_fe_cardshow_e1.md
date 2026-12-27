# Encargo: `frontend`, §CARDSHOW-BOLETOS — etapa E1 (panel de precios y del Pase anual, y la página pública)

Rol `frontend` (UX/UI + front). Hay fecha del dueño: la venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, cabeza `cf5507d7bae5dab4d7175c17e8d97ac1d5fde97c`. A la vez trabaja ahí un `backend` en `backend/`: tú solo `frontend/`, `docs/DESIGN_SYSTEM.md` si hiciera falta y tu sección de `docs/STATUS.md`.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-cs1` (con `tmp` como `TMPDIR`); puertos SOLO 61500-61999. Capturas en `/tmp/claude-0/s/336600705582/scratchpad/cs1-capturas` (esa carpeta NO se borra).

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (143 líneas: léelo ENTERO, por tramos). Tu parte de E1 es la fila «E1» de la tabla del §8: panel (precios, Pase anual) y página. Lo de diciembre (pantallas del prototipo, §B) sigue en `docs/API_CONTRACT_CARDSHOW_EVENTOS_CRITERIOS.md` (solo `Grep` + tramos). El servidor de E1 se construye a la vez: trabaja contra el contrato con datos simulados (`frontend/src/types/contract.ts` y los simulados del módulo).

## Qué construyes
1. **Panel del evento** (`/admin/card-show`, editor del evento): «Early Bird», «Precio del día», «Early Bird hasta (opcional)», con la propuesta de 60 y 100 pesos que no guarda nada hasta que el dueño guarde; error claro si Early Bird es mayor que el precio del día; «Cupo por día (vacío = sin cupo)» con su nota; casilla «Cuenta para el Pase anual»; apertura de venta propuesta el 15-ene-2027 y cierre propuesto al fin del evento; el estado «Vendiendo ahora» o «No se está vendiendo: <motivo>» (§1, §2, §3).
2. **Panel del Pase anual** (temporada del año; §3 y `GET|PUT /admin/card-show/pass-seasons/:year`): precio, cupo, apertura, último día (vacío = el de la primera edición), regla si se cancela una edición con el texto EXACTO que leerá el comprador en cada regla, vendidos y apartados, y la lista de ediciones.
3. **Página pública** (`/card-show`): precio vigente y el otro precio según §1 y §5; «A los niños menores de 12 años no se les cobra»; el Pase anual con lo que manda «Página y correo del pase» del §3 (fecha y sede SOLO de ediciones anunciadas; lo demás «por confirmar»; ningún mes escrito a mano); mientras no se venda, «La venta abre pronto».
⛔ Los dos interruptores de venta («Venta en línea» y «Venta del Pase anual») NO se muestran en E1 (son de E3). ⛔ Nada de comprar, pagar ni QR (E2).

## Paso 0 (mide y repórtalo antes de construir)
Qué enseña hoy el editor del evento sobre precio, cupo y venta, y qué enseña hoy la página sobre la entrada (`fichero:línea` y los textos actuales de `messages` que vas a tocar); qué pruebas existentes los fijan.

## Reglas de este lote
- Textos en `es` y `en` con las mismas claves. Al cliente nunca «gratis», «IVA» ni «confirma tu correo». Los textos literales del anexo se copian tal cual; los que redactes tú van en tu informe como tabla (clave, es, en) para que el arquitecto los ratifique.
- El dinero se pinta con el formateador de la tienda, desde centavos; un precio ausente no se pinta como cero.
- Celular primero: 390 px y 1280 px, es y en. Accesible con teclado; errores junto al campo.
- Pruebas: rojo primero; vitest de cada regla visible (precio vigente y el otro; Early Bird mayor que el día; propuesta que no guarda; pase con una edición anunciada y dos «por confirmar»; edición cancelada rotulada; interruptores ausentes) y Playwright del panel y de la página con datos simulados. Si añades pruebas `mockOnly`, di sus nombres (el censo lo actualiza `devops`). Sin `new RegExp` armado con argumentos de función. Ninguna prueba existente se cambia para que pase.
- UNA compilación de la tienda a la vez en la máquina (`pgrep -fc 'next/dist/bin/next'` debe dar 0 antes de la tuya).

## Informe (≤ 14 líneas)
Paso 0; SHA en orden; k/N por regla con su rojo; mutaciones; tabla de textos nuevos; `mockOnly` nuevas; pruebas existentes cambiadas con `fichero:línea`; POR RATIFICAR; NO MEDIDO; cuáles capturas miraste; limpieza con `ps` y `lsof`.
