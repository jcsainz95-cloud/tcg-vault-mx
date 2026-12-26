# Encargo: `backend`, §NETO-VENDEDOR — medir la unión con «No llegó» y añadir NV-9 / NV-10 sobre `deposit` (módulo `buylist`, dinero)

Eres un agente nuevo: no conoces los lotes. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor`, cabeza de partida `cd4a12d0` (compruébala con `git log -1`). Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-nv-u`, datos de Postgres en `/var/tmp/be-nv-u-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Por qué
- §NETO-VENDEDOR (campo `deposit` del detalle del vendedor: lo que se le va a depositar) quedó aprobado por calidad y seguridad sobre `0811d015`, unido SOLO a una versión vieja de §BAJA-ACEPTADA. Después se publicó todo lo demás (`production` = `77758e1c`) y está en revisión «No llegó» (§NO-LLEGO-APROBADA, cabeza `1d9df9e8`), que se publica ANTES que este lote.
- El orquestador ya unió `1d9df9e8` aquí (fusión `cd4a12d0`). NO hubo choques de código: `buylist-payout.ts`, `buylist.service.ts` y `frontend/messages/*.json` se unieron solos. Nadie ha medido el resultado. Tú lo MIDES y dejas como pruebas el criterio NV-10 del anexo y `deposit` en los casos de NV-9.

## Lee primero
- ENTERO `docs/API_CONTRACT_NETO_VENDEDOR.md` (55 líneas: §1, §3 con NV-1 a NV-8, §6 con NV-9 y NV-10).
- ENTERO `docs/API_CONTRACT_NO_LLEGO_APROBADA.md` (38 líneas: reglas 1, 2, 4 y 8).
- `backend/src/modules/buylist/buylist-payout.ts`, líneas 140-297: `projectPayoutNetCents` (la suma de la mesa; `:175` ya dice `if (l.itemStatus === 'rechazada') continue;`) y `sellerDepositOf`; e `isCountingLine` (Grep).
- `backend/test/integration/neto-vendedor.e2e-spec.ts` (cómo siembra y cómo lee el DTO del vendedor) y `backend/test/integration/no-llego-aprobada.e2e-spec.ts` (cómo llega por HTTP a «No llegó» → aprobar; el bloque NL-10; la fila vieja y la devuelta). ⛔ leerlos enteros: Grep y Read con offset/limit.
- De `docs/STATUS.md`, tu sección `## Backend` (hoy describe «No llegó»; la sustituirás).

## Paso 0 — MIDE antes de tocar nada, y PARA si no se cumple
a) Sobre `cd4a12d0` sin cambios: las suites de integración `neto-vendedor`, `no-llego-aprobada`, `baja-aceptada` y `ajuste-legado`, y la unitaria `test/buylist.seller-deposit.spec.ts`: k/N de cada una. Si una aserción EXISTENTE sale roja, NO la toques: PARA y dímelo con `fichero:línea`, qué esperaba y qué recibe.
b) Por HTTP, con los centavos del anexo (dos cartas, ofertado 50000 y 30000; envío 18000), dime qué da cada caso en TRES sitios: `payout.netCents` del detalle de admin (la mesa), `deposit.netCents` del detalle del vendedor y lo que sella `pay-spei` (`payoutNetCents`):
   1. NV-10: la de 50000 con rebaja ACEPTADA en 40000 → «No llegó» (`reject` con `reasonCode: 'not_received'`) → `approve`. Se espera 52000 en los tres; línea 40000 y su `depositCents` 40000.
   2. NV-9 sin rebaja: «No llegó» la de 50000 → `approve`, sin `received` y con `received` igual a lo declarado. Se espera 62000 en los tres.
   3. NV-9 ida y vuelta: aprobar → `reject-items` → aprobar. Se espera 62000 en los tres.
   4. Fila vieja (sembrada directo en la base: `aprobada` con `rejectionCode = 'not_received'` sin limpiar). Se espera 62000 en los tres, y leer no escribe.
   5. Tras `pay-spei` del caso 1: `deposit.state = 'paid'`, `netCents` 52000 y, si cuadra, bruto 70000 y envío 18000.
   6. SOLO MEDIR, sin valor esperado: fila vieja a la vez `aprobada` y ya devuelta (`pickupDoneAt` puesto; por la regla de «No llegó», `pay-spei` da `409 PICKUP_ALREADY_DONE`): ¿qué `deposit` lee el vendedor? Dímelo literal. No lo arregles: lo decide el `arquitecto`.
   Si alguno de 1 a 5 no da lo esperado: PARA y dime cuál, con la causa (`fichero:línea`) y tu propuesta mínima. No arregles nada todavía.

## Qué construyes (solo si el Paso 0 salió como se espera)
1. PRUEBAS en `backend/test/integration/neto-vendedor.e2e-spec.ts`, por HTTP: los casos 1 a 5 como aserciones. Rojo primero con mutación: reponer `|| l.rejectionCode === 'not_received'` en `buylist-payout.ts:175` debe poner rojos 1 a 4; hacer que la rama `pagada` de `sellerDepositOf` recalcule en vez de leer lo sellado debe poner rojo el 5. Dime k/N de cada mutante (y devuelve el código a como estaba).
2. NINGÚN cambio en `backend/src/` salvo que el Paso 0 lo pida y yo te lo confirme. No se cambia ninguna aserción existente (de este lote, de «No llegó», de §BAJA-ACEPTADA, de §AJUSTE-LEGADO ni de lo publicado).

## Lo que NO cambia
`frontend/`, `schema.prisma`, migraciones, contratos, textos.

## Mide al final (k/N), sobre el resultado
- Las cuatro suites del Paso 0 en dos órdenes; las demás suites de integración de `buylist` que tocan pagos, bajas, ajustes y recogida (lístalas) y `photo-stock` (FS-12); unitarias de `buylist`; `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado.
- `git diff 1d9df9e8 HEAD -- backend/prisma` VACÍO, y `python3 /home/user/tcg-vault-mx/.claude/herramientas/_fs12.py /home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor/backend` debe dar la huella de migraciones `ece040425ac30bc8934fda1c88367e1eb6aa0456b43f0d11c8ea002d36528b82`, igual a `FROZEN_MIGRATIONS_SHA` de `backend/test/integration/photo-stock.e2e-spec.ts`. Esa constante NO se toca.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: ANTES de arrancar la API o una suite, veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID. La máquina es compartida (4 CPU): jest con `--runInBand` o pocos trabajadores. Disco: no pases de 5 GB.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit).
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge --abort`, `push` (sube el orquestador). DOS commits, en ESTE orden: (1) tu sección `## Backend` de `docs/STATUS.md` (hoy 146 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]` y `git commit -m "…" -- docs/STATUS.md`; (2) AL FINAL, las pruebas (`git commit -m "…" -- <rutas>`), SIN `[skip ci]`, con mensaje que describa el diff. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- Tu sección de STATUS es la fotografía de TODO lo que sigue ABIERTO de tu rol, no solo de este lote. El tablero de esta rama traía antes de la unión, en tu sección, estos ids que la versión actual no trae: FS-12, NV-Q1. Repón los que sigan abiertos (compactos: id, rol dueño, fecha) y dime cuáles das por cerrados.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤14 líneas)
Paso 0 (a: k/N por suite; b: lo que dio cada caso 1 a 6 en los tres sitios); qué pruebas añadiste (archivo y líneas); mutantes k/N; k/N del final; aserciones existentes rojas, si las hay; POR RATIFICAR (incluido el caso 6); lo NO MEDIDO; los SHA de tus commits; limpieza hecha. Última línea: `VEREDICTO: MEDIDA Y CON PRUEBAS` o `VEREDICTO: PARADO` con el motivo.
