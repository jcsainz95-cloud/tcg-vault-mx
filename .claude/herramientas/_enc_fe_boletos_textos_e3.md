# Encargo: `frontend`, §CARDSHOW-BOLETOS E3 — aplicar los textos ratificados del panel

Copia: `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos` (rama `claude/cardshow-boletos`, cabeza `4ba9523d`). ⛔ La copia principal no es tuya: todo `git` con `git -C <copia>`. No haces `push`. En esa copia puede trabajar a la vez un `backend` (en `backend/`) y un `arquitecto` (en `docs/`): sus cambios no son tuyos; mira `git log -3` y `git status` antes de cada commit y commitea solo tus rutas.
Reglas duras: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (léelas ENTERAS otra vez). Carpeta `/tmp/claude-0/s/336600705582/scratchpad/fe-cs7` (con `TMPDIR` dentro). Sin servidor, sin `next build`, sin Playwright: vitest, `tsc --noEmit` y lint.

## Qué hay
Otro `frontend` construyó E3 (interruptores de venta, «Comprar antes de abrir», pestañas «Ventas» y «Asistentes», pases en la ficha de contacto: commits `0c42aa8b` a `405bacfd`) y dejó sus textos POR RATIFICAR. El `arquitecto` los ratificó y cambió 11.

## De dónde copias (no de este encargo)
- `docs/DECISIONES.md`, renglón «E3 · Textos del panel ratificados (es/en)» y la lista «Literales que van en `frontend/messages/{es,en}.json`» justo debajo (búscalo con `Grep`; ⛔ no abras ese archivo entero).
- `docs/API_CONTRACT_CARDSHOW_BOLETOS.md` líneas 151 y 155 y el criterio CSB-49.

## Qué haces
1. Pon los 11 literales, es y en, EXACTOS (⛔ no abras enteros `frontend/messages/es.json` ni `en.json`: `Grep` por clave y `Edit`).
2. `admin.csx.sales.feeMissing` lleva plural: pasa `n` como NÚMERO (hoy va como texto en `SalesTab.tsx`, cerca de la línea 111). Prueba con n = 1 y n = 3, es y en.
3. Ficha de contacto: con pases y sin eventos NO se pinta «Sin eventos todavía.» (`ContactsTab.tsx`, cerca de la línea 227); sin pases y sin eventos, sí. El texto no cambia.
4. Día sin cupo en «Ventas» › «Por día»: prueba que dice «Sin límite».
5. Ajusta las pruebas que citen los textos viejos. Lista cada `expect` cambiado con `fichero:línea`, antes y después. Rojo primero en 2, 3 y 4.
6. SOLO MIRAR Y DECIR (no lo cambies): qué enseña el panel del Pase anual si el servidor rechaza prenderlo (`PassSeasonPanel.tsx`, cerca de la línea 144) y si el aviso «No se prendió. Falta: …» del evento queda arriba o debajo del interruptor.

## Cierre
- ⛔ `skip`/`only`; ⛔ `new RegExp(` armado con argumentos. es y en con las mismas claves.
- vitest de lo tocado y la carpeta del panel del Card Show (k/N), `tsc --noEmit`, lint.
- Tu sección de `docs/STATUS.md` en commit propio con `[skip ci]` SUSTITUYENDO (tablero en 150 de 150: no añadas líneas); tu último commit, de código y sin `[skip ci]`.
- Limpieza: procesos por PID y `fe-cs7` borrada; comprobado con `ls`, `ps` y `lsof`.

## Informe (≤ 10 líneas)
LISTO / NO LISTO; commits; las 11 claves puestas (sí/no cada idioma); 2, 3 y 4 con su rojo y k/N; pruebas cambiadas; lo que viste en 6; NO MEDIDO; limpieza.
