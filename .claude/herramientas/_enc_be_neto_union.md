# Encargo: `backend`, §NETO-VENDEDOR — unir la cabeza final de §BAJA-ACEPTADA y dejar UNA sola corrección de la «fila mal» (módulo `buylist`, dinero)

Eres un agente nuevo: no conoces los lotes. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí (salvo lo que la unión trae sola).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor`, cabeza de partida `871c4efc`. Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-neto-u`, datos de Postgres en `/var/tmp/be-neto-u-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Por qué
- §NETO-VENDEDOR (lo que el vendedor ve como «se te depositan») ya fue aprobado por las dos compuertas, pero esta rama salió de una cabeza VIEJA de §BAJA-ACEPTADA (`f8fb83de`). §BAJA-ACEPTADA terminó en `1791d54b` (rama `origin/claude/baja-aceptada`, aprobada por las dos compuertas) y se publica ANTES: hay que unirla aquí.
- §BAJA-ACEPTADA trajo su regla 8, «lo que se lee es lo que se sella»: una «fila mal» (guarda 50000 aunque el vendedor aceptó 40000) se PUBLICA a lo aceptado en toda lectura, con UNA función: `publishedSellRequest` (`backend/src/modules/buylist/buylist-published.ts`). En su rama, `getMine` ya hace `const req = publishedSellRequest(found)`.
- En esta rama, `sellerDepositOf` (`backend/src/modules/buylist/buylist-payout.ts:240`) corrige la fila mal POR SU CUENTA (`:283`: `isAboveAcceptedPrice(l) ? { ...l, approvedPriceCents: l.revisedPriceCents } : l`), con condiciones distintas (no mira `closedAt`, `paidAt` ni el estado de la línea). DECISIÓN DEL ARQUITECTO (opción B, ya en el contrato): queda una sola corrección; `sellerDepositOf` recibe la solicitud YA publicada y pierde la suya.

## Lee primero
- ENTERO `docs/API_CONTRACT_NETO_VENDEDOR.md` (50 líneas); fíjate en la línea «Fila mal».
- De la otra rama, SIN cambiar de rama (`git show 1791d54b:<ruta>`): `docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas: reglas 4 y 8, BA-17, BA-18) y `backend/src/modules/buylist/buylist-published.ts` (38 líneas).
- `backend/src/modules/buylist/buylist-payout.ts`, SOLO `sellerDepositOf` y sus tipos (≈`:205-300`).
- `backend/src/modules/buylist/buylist.service.ts`, SOLO `getMine` (≈`:3315-3375`; Grep `async getMine`).
- Cómo siembran: `backend/test/integration/neto-vendedor.e2e-spec.ts` y, en la otra rama, el bloque BA-17 de `backend/test/integration/baja-aceptada.e2e-spec.ts`.
- De `docs/STATUS.md`, tu sección `## Backend`.

## Paso 0 — MIDE antes de construir, y PARA si no se cumple
a) Ensayo: `git merge-tree --write-tree --name-only HEAD 1791d54b` debe marcar conflicto SOLO en `backend/src/modules/buylist/buylist-payout.ts`, `backend/src/modules/buylist/buylist.service.ts` y `docs/STATUS.md` (medido por el orquestador hoy). Si choca algo más (pruebas, `schema.prisma`, la migración), PARA y dímelo.
b) Supuesto del arquitecto, NO MEDIDO: «una solicitud VIVA (estado no terminal) con `closedAt` puesto no es alcanzable, y aunque lo fuera `pay-spei` no la paga». Con la opción B, en ese estado el depósito mostraría lo GUARDADO (hoy mostraría lo aceptado). Mídelo en el código: (i) cada escritura de `closedAt` en `backend/src/modules/buylist/` con el estado que deja esa misma escritura; (ii) la guarda de `paySpei` (qué exige de `status`, `closedAt`, `paidAt`). Si hay un camino que deje `closedAt` con estado no terminal Y `pay-spei` la pagaría, PARA antes de construir. Si no es pagable, sigue y dímelo con `fichero:línea`.

## Qué construyes
1. LA UNIÓN (commit de fusión): `git merge --no-commit --no-ff 1791d54b`.
   - `buylist-payout.ts` y `buylist.service.ts`: conserva AMBOS lados (lo de §BAJA-ACEPTADA entero y lo de §NETO-VENDEDOR entero). `isAboveAcceptedPrice` queda definida UNA vez, con el texto de `1791d54b`; dime si las dos versiones diferían.
   - `docs/STATUS.md`: NO lo mezcles a mano: `git checkout --ours -- docs/STATUS.md && git add docs/STATUS.md`.
   - `docs/DECISIONES.md` se une sola: comprueba que no quedó ninguna marca de conflicto y que no perdió entradas (`git diff --stat` contra los dos padres).
   - `git add` SOLO de las rutas que resolviste, cada una por su ruta exacta; después `git commit -m "…"` sin rutas (es una fusión). Si te atoras a media fusión: ⛔ `merge --abort`, ⛔ `reset`; PARA y dímelo.
   - Tras la fusión: `git diff 1791d54b HEAD -- backend/prisma` debe salir VACÍO (ni esquema ni migraciones cambian respecto a §BAJA-ACEPTADA) y `python3 /tmp/claude-0/s/336600705582/scratchpad/_fs12.py <copia>/backend` debe dar la huella `b16baa26ad35e5a85dd8d2717518fb2913324b05cc2966d483dd83477e17a513`, igual a `FROZEN_MIGRATIONS_SHA` en `backend/test/integration/photo-stock.e2e-spec.ts:413`. Esa constante NO se toca a mano: llega de la unión. Si no coincide, PARA.
2. OPCIÓN B (commit de código aparte): en `sellerDepositOf` borra la corrección propia de la fila mal (el `map` de `:281-284` solo trata las vencidas); en `getMine`, la llamada `sellerDepositOf({ ...req, lines: req.items }, …)` debe usar la `req` YA publicada (la de `publishedSellRequest(found)`), no la fila leída. Hoy hay UNA sola llamada a `sellerDepositOf(` en `src`; si tras la unión hay más, todas reciben la solicitud publicada. ⛔ llamar a `publishedSellRequest` desde `buylist-payout.ts` (import circular: `buylist-published.ts` ya importa de ahí).
3. PRUEBA NUEVA en `backend/test/integration/neto-vendedor.e2e-spec.ts`, por HTTP contra el detalle del vendedor (`getMine`), no sobre la función pura; rojo primero. Casos:
   - fila mal viva con la línea `aprobada`; fila mal viva con la línea `convertida_inventario`;
   - ya corregida (guardado = aceptado);
   - pagada: publica lo SELLADO, no recalcula;
   - cerradas `rechazada`, `expirada` y `abandonada`: `deposit: null`;
   - guardado 30000 por DEBAJO de lo aceptado: no se sube;
   - fila mal junto a una carta rechazada; fila mal junto a una baja vencida sin barrer.
   En cada NO pagada: `deposit.netCents` = el `payout` del detalle de admin = lo que sella `pay-spei`; la suma de `items[].depositCents` = `approvedTotalCents` publicado (con todo decidido); y la fila guardada INTACTA después del `GET` (leer no escribe).
   Mutación que debe salir ROJA: quitar `publishedSellRequest` de `getMine`. Añade las que se te ocurran y dime k/N.

## Lo que NO cambia
`frontend/`, `schema.prisma`, la migración, el contrato, los textos, `paySpei`, la mesa, ni ninguna prueba EXISTENTE (de §NETO-VENDEDOR o de §BAJA-ACEPTADA). El arquitecto dice que ninguna aserción existente cambia (la unitaria `backend/test/buylist.seller-deposit.spec.ts:77-81` solo exige que no mute). Si una aserción existente se pone roja: NO la cambies; PARA y dímelo con `fichero:línea`, qué esperaba y qué recibe.

## Mide al final (k/N)
`neto-vendedor` y `baja-aceptada` (integración) en dos órdenes; `buylist.seller-deposit.spec.ts` y el resto de unitarias de `buylist`; las suites de integración de `buylist` que tocan pagos, bajas y ajustes (lístalas; incluye `ajuste-legado` y `photo-stock`); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); eslint de lo tocado; tus mutaciones.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: si arrancas la API, ANTES veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` de tu cabeza en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste (hay otros dos agentes con su Postgres en los puertos 60001 y 60500: no son tuyos); los tuyos, por PID. La máquina es compartida (4 CPU): jest con `--runInBand` o pocos trabajadores.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit; `buylist.service.ts` tiene más de 11,000 líneas).
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge --abort`, `push`. TRES commits: (1) la fusión; (2) código y prueba (`git commit -m "…" -- <rutas>`), mensaje que describa el diff, SIN `[skip ci]`; (3) tu sección `## Backend` de `docs/STATUS.md` (hoy 144 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤12 líneas)
Paso 0 (a y b, con `fichero:línea`); cómo resolviste cada conflicto; qué cambiaste (archivos y líneas); k/N de todo; mutaciones; aserciones existentes rojas, si las hay; POR RATIFICAR; lo NO MEDIDO; los tres SHA; limpieza hecha.
