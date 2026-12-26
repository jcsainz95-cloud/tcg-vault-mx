# Encargo: `backend`, §NETO-VENDEDOR — NV-11: la carta ya devuelta no suma en `deposit` (módulo `buylist`; solo lectura)

Eres un agente nuevo: no conoces los lotes. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor`, cabeza de partida `1adcdafd` (compruébala con `git log -1`). Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-nv11`, datos de Postgres en `/var/tmp/be-nv11-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Por qué
- §NETO-VENDEDOR: el detalle del vendedor trae `deposit` (lo que se le va a depositar), calculado por `sellerDepositOf` con la misma suma que la mesa. El lote ya está unido con «No llegó» (`cd4a12d0`) y medido (`b42fe910`: NV-9 y NV-10, mesa = `deposit` = sellado).
- Al medir salió un caso (dicho por el `backend` anterior): fila VIEJA a la vez `aprobada` y ya devuelta al vendedor (`pickupDoneAt` puesto). El vendedor lee `deposit` `current` con bruto 80000, envío 18000 y neto 62000, mientras la mesa avisa que no se transfiera y `pay-spei` da `409 PICKUP_ALREADY_DONE`. Se le anuncia un depósito con una carta que ya tiene de vuelta.
- El `arquitecto` decidió (criterio NV-11, última línea del anexo; viñeta al final de `## §NETO-VENDEDOR` en `docs/DECISIONES.md`): esa línea NO suma en `deposit` y su `depositCents` es 0. Es solo lectura: la mesa, el pago y la regla 8 de «No llegó» NO cambian.

## Lee primero
- ENTERO `docs/API_CONTRACT_NETO_VENDEDOR.md` (56 líneas; NV-11 es la última).
- `backend/src/modules/buylist/buylist-payout.ts`, líneas 208-297 (`SellerDepositLine` y `sellerDepositOf`; en `:283` la baja vencida ya se trata como `rechazada`); `backend/src/modules/buylist/buylist-flujo-dto.ts`, líneas 26-36 (`isReturnedStillCounted`); y la única llamada, `buylist.service.ts:3355`.
- `backend/test/integration/neto-vendedor.e2e-spec.ts`: los ayudantes (`rowOf` `:58`, `sale` `:71`, `approve` `:104`, `pay` `:113`, `seen` `:119`, `dep` `:134`) y el bloque de la unión, `:494-572`.
- `backend/test/integration/no-llego-aprobada.e2e-spec.ts`, alrededor de `:507` y `:541`: cómo se hace «Quitar de la cuenta» por la puerta y cómo se siembra la fila devuelta.
- `backend/test/buylist.seller-deposit.spec.ts` (unitaria): con Grep, un caso de la vencida.
⛔ leer enteros los archivos largos: Grep y Read con offset/limit.

## Qué construyes (rojo primero)
1. PRUEBA HTTP NV-11 en `neto-vendedor.e2e-spec.ts`, dentro del bloque de la unión. Dos cartas `aprobada`s de 50000 y 30000, envío 18000; se siembra `pickupDoneAt` en UNA (fila vieja):
   - devuelta la de 50000: el vendedor lee `deposit` `current`, bruto 30000, neto 12000, líneas `[0, 30000]`;
   - devuelta la de 30000: bruto 50000, neto 32000, líneas `[50000, 0]`.
   En las dos: leer no escribe; `pay-spei` sigue dando `409 PICKUP_ALREADY_DONE` sin sellar nada; y tras «Quitar de la cuenta» por la puerta, `pay-spei` con `deposit.netCents` da `200` y sella esa misma cifra. Debe salir ROJA antes del cambio (hoy lee 62000): dime qué recibió.
2. CÓDIGO, lo que decidió el arquitecto, ni más ni menos: en `sellerDepositOf`, rama sin pagar (`:283`), la línea `isReturnedStillCounted` se trata como la vencida (fuera de la suma y `depositCents` 0); `SellerDepositLine` gana `pickupDoneAt`. No se toca `projectPayoutNetCents`, la mesa, `paySpei` ni la rama `pagada`. Si para cumplir NV-11 hiciera falta tocar algo más, PARA y dímelo antes de hacerlo.
3. UNITARIA en `test/buylist.seller-deposit.spec.ts`: la línea que cuenta y ya está devuelta suma 0 y no se escribe nada; y una línea `rechazada` y devuelta (lo normal) da lo mismo que hoy.
4. SOLO MEDIR y decírmelo literal, sin criterio: (i) solicitud de UNA sola carta `aprobada` y ya devuelta: qué `deposit` lee el vendedor; (ii) las claves del DTO del vendedor antes y después de tu cambio: no debe aparecer ninguna nueva (`pickupDoneAt` no sale crudo por tu cambio).
5. MUTANTES (k/N y cuáles pruebas los cazan): quitar la exclusión; aplicar la exclusión también en la rama `pagada`; excluir toda línea con `pickupDoneAt` aunque esté `rechazada` (no debe cambiar nada: di si alguna prueba lo distingue).

## Lo que NO cambia
`frontend/`, `schema.prisma`, migraciones, contratos, textos, la mesa y el pago. Ninguna aserción existente cambia: si una sale roja, NO la toques; PARA y dímelo con `fichero:línea`, qué esperaba y qué recibe.

## Mide al final (k/N), sobre el resultado
`neto-vendedor`, `no-llego-aprobada`, `baja-aceptada` y `ajuste-legado` (integración) en dos órdenes; `photo-stock` (FS-12); unitarias de `buylist`; `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado. `git diff 1d9df9e8 HEAD -- backend/prisma` VACÍO.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: ANTES de arrancar la API o una suite, veta la salida a proveedores con URLs locales y llaves inventadas (el agente anterior dijo que, al vetar bloqueando el dominio del proveedor de precios, jest terminaba con rc=1 por conexiones abiertas aunque todo pasara: cuida que tu veto no deje conexiones colgadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID. La máquina es compartida (4 CPU): jest con `--runInBand` o pocos trabajadores. Disco: no pases de 5 GB.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas.
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge --abort`, `push` (sube el orquestador). DOS commits, en ESTE orden: (1) tu sección `## Backend` de `docs/STATUS.md` (hoy 145 líneas; tope 150: SUSTITUYE tu parte conservando compactos los abiertos que ya trae; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]` y `git commit -m "…" -- docs/STATUS.md`; (2) AL FINAL, código y pruebas (`git commit -m "…" -- <rutas>`), SIN `[skip ci]`, con mensaje que describa el diff. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤12 líneas)
El rojo de NV-11 (qué recibió antes del cambio); qué cambiaste (archivo y líneas); lo que midió el punto 4, literal; mutantes k/N; k/N del final; aserciones existentes rojas, si las hay; POR RATIFICAR; lo NO MEDIDO; los SHA de tus commits; limpieza hecha. Última línea: `VEREDICTO: CONSTRUIDO Y MEDIDO` o `VEREDICTO: PARADO` con el motivo.
