# Encargo: `backend`, §CARDSHOW-BOLETOS — etapa E2b, parte 2 de 2: ENTREGAR (correo con QR, avisos de reembolso y alertas internas, consulta pública del boleto, «Reenviar mis boletos»)

Rol `backend`. DATOS PERSONALES y dinero ya cobrado. La venta abre el 15-ene-2027. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/cardshow-boletos`, rama `claude/cardshow-boletos`, sobre la cabeza que encuentres: la parte 1 (cobro, avisos de Stripe, reembolsos, trabajos de reloj) ya está; mira `git log --oneline -15` y lee lo que dejó EN COLA y MARCADO (compras con `mailNextAttemptAt`, filas de reembolso con sus marcas de aviso, alertas internas pendientes). ⛔ No escribas en la copia principal `/home/user/tcg-vault-mx`. Puede trabajar ahí a la vez un `frontend` (en `frontend/`): sus cambios no son tuyos. Tú solo `backend/` y tu sección de `docs/STATUS.md` (150 líneas justas: sustituye). Commits con rutas explícitas; no haces push.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-cs5` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-cs5-pg`; puertos SOLO 61000-61499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_CARDSHOW_BOLETOS.md` (163 líneas, varias muy largas: por tramos; versión vigente: commit `89534168`; la enmienda 5 reescribió las líneas 58 y 59 y añadió CSB-41 y CSB-42; las enmiendas 6 y 6-bis añadieron §11, que es de la etapa E3 y NO es tuyo; las líneas 1 a 80 no se movieron). Tu parte: §4 líneas 41-44 (código, qué contiene el QR, QR hecho en casa, qué ve cualquiera que lo abra), §5 líneas 58, 59 y 62 (`tickets/check`, `tickets/resend`, límites), §6 líneas 68 y 70 (avisos y correo), §3 línea 32 (qué dice el correo del pase) y los criterios CSB-11, CSB-12, CSB-14 (la parte de servidor), CSB-31 (el envío del aviso), CSB-38 (el PNG), CSB-41 (`check`) y CSB-42 (reenvío). Lo no dicho sigue en `docs/API_CONTRACT_CARDSHOW_EVENTOS.md` §5. Motivos: `docs/DECISIONES.md`, sección `## §CARDSHOW-BOLETOS` (solo Grep).

## Qué construyes (cada punto con su prueba, ROJA antes)
1. **El QR, hecho en casa** (§4 línea 43, CSB-38): PNG generado en el servidor al enviar, sin guardarlo y sin pedir nada a terceros. Dependencia nueva ÚNICA y exacta: `@zxing/library` 0.21.3 (la misma de `frontend`); `sharp` ya está. **Única excepción a la regla de no instalar, y solo así:** en TU carpeta, con entorno limpio, `env -i PATH="$PATH" HOME="$HOME" npm install --save-exact --ignore-scripts --package-lock-only @zxing/library@0.21.3` (solo reescribe `package.json` y `package-lock.json`; no ejecuta nada ni baja `node_modules`). Para correr, copia con `cp -a` a tu `node_modules` las carpetas `@zxing/library`, `@zxing/text-encoding` y `ts-custom-error` desde `/home/user/tcg-vault-mx/frontend/node_modules`. Revisa el diff del `package-lock.json`: solo esas tres entradas (y sus sumas), nada más cambia. Commitea `package.json` y `package-lock.json` juntos; que `npm ci` cuadre lo decide la CI. Si algo no sale así, PARA e informa. ⛔ cualquier otro `npm install`. La prueba DECODIFICA el PNG y exige la URL exacta de §4 línea 42.
2. **Correo de boletos** (§6 línea 70, CSB-10, CSB-11): uno por compra, a quien paga, con total, un QR rotulado por boleto o pase como adjunto (nombre de archivo como dice §4, SANEADO: sin rutas, sin saltos de línea, sin caracteres raros aunque el nombre de la persona los traiga) y la liga a sus boletos. Sale de la cola que dejó la parte 1; falla 3 veces ⇒ sale al 4.º, una sola vez; reintento hasta el fin del evento (pase: hasta el fin de su año; línea 70, cambiado en la enmienda 5). El código reenviado es idéntico al entregado.
3. **Avisos de dinero devuelto y alertas internas** (§6 línea 68, CSB-31): el aviso a quien pagó cuando se le devuelve dinero (pago tardío sin lugar, reembolso) y las alertas internas (reembolso `manual`, reembolso fallido con su monto, disputa, cobro `card_show` sin compra), con sus marcas: falla 3 veces ⇒ sale 1 vez al 4.º. Destinatarios internos por la función que ya existe (`internalTo()`); ninguna dirección escrita en el código ni en pruebas.
4. **`POST /card-show/tickets/check`** (§4 línea 44, §5 línea 58, CSB-12, CSB-41): lo que ve cualquiera con el código. La línea 58 da la lista CERRADA de campos (los que la pantalla ya lee en `frontend/src/lib/api/card-show-tickets.ts`) y cómo se decide `status`: solo boleto o pase `valid` con compra `paid`, sin evento cancelado ni año pasado, es `paid`; todo estado no nombrado cae en `void`. El nombre lo abrevia el servidor. Nunca correo, celular, monto ni apellido completo; código alterado o desconocido ⇒ `404`; no escribe nada. El código viaja en el cuerpo, nunca en la ruta ni en logs. ROJO de CSB-41: decidir mirando solo el boleto (una disputa o un evento cancelado con el reembolso en cola seguirían «Pagado»); recorre TODAS las combinaciones de estado de boleto o pase × compra.
5. **`POST /card-show/tickets/resend`** (§5 líneas 59 y 62, CSB-42): SIEMPRE `202`, exista o no el correo y TAMBIÉN pasado el límite de 3 por hora del buzón (cuenta haya o no compra; el exceso se descarta en silencio; el único `429` es el de IP). Responde ANTES de buscar compras, para que ni la respuesta ni su tiempo digan si un correo compró. Después encola, solo si no lo estaba, lo que dice la línea 59 (qué compras, qué boletos y pases, a qué correo, con qué QR). Con su `formToken`. ROJO de CSB-42: un `429` de buzón, o una respuesta que espere a la búsqueda (pruébalo con la búsqueda bloqueada).
6. **Lo que la parte 1 haya dejado anotado como pendiente para ti** en su sección de `docs/STATUS.md`.

## Lo que NO entra
Pantallas (`frontend`), interruptores y liga de prueba (E3), ventas y asistentes (E3), finanzas (E4), cancelar evento, escáner y lista de respaldo (P2).

## Paso 0 (mide y repórtalo ANTES de construir; si algo contradice al contrato, PARA e informa)
1. Generar y decodificar un PNG de QR en Node con `@zxing/library` y `sharp` (§4 línea 43): tamaño del archivo y tiempo por QR; con 6 boletos en una compra, cuánto pesa el correo.
2. Cómo manda adjuntos el puerto de correo (`backend/src/modules/mail/mail.port.ts:23`) y qué hace el correo del Card Show que ya existe cuando el proveedor falla.
3. Qué dejó marcado la parte 1 y con qué nombres (`fichero:línea`).
4. Dónde vive el límite por IP y por buzón que ya usa el módulo, para reutilizarlo.

## Reglas de datos
- Ni el código de un boleto o pase ni el token de la compra en logs, auditoría, asunto del correo o `metadata`. En la base, solo el hash.
- Ningún correo, nombre ni teléfono real en pruebas ni en el repo. Textos del correo en español claro, sin jerga; menores: nada que no esté ya en la compra.
- El correo no promete nada que el contrato no diga (devoluciones: el texto que la compra aceptó).
- `payments/`, `orders/`, `inventory/`: 0 cambios.

## Pruebas
Rojo primero. Reloj y correo de prueba inyectados; nunca un proveedor real. Sin `new RegExp` armado con argumentos. Al final: integración COMPLETA, unitarias, `tsc` (`NODE_OPTIONS=--max-old-space-size=4096`) y lint, con `NODE_ENV=test`; `./scripts/check-secret-defaults.sh` rc 0 si añadiste cadenas con forma de secreto; huellas FS-12 sin cambio (`backend/prisma` NO cambia: si crees que falta algo, PARA e informa).
Si tu contexto se acerca al límite, PARA en un punto cerrado (commit hecho) y di cuáles quedaron.

## Informe (≤ 14 líneas)
Paso 0 con cifras; SHA en orden (el último, de código, SIN `[skip ci]`); k/N de cada criterio con su rojo; pruebas existentes tocadas (una por una); POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof` (carpeta, datos y puertos).
