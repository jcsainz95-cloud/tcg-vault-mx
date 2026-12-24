# Encargo: `backend`, §BAJA-ACEPTADA — unir lo publicado hoy (`production`) y MEDIR que su migración entra en orden invertido (módulo `buylist`, dinero)

Eres un agente nuevo: no conoces los lotes. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí (salvo lo que la unión trae sola). NO construyes funcionalidad: unes, mides y paras si algo no cuadra.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/baja-aceptada`, rama `claude/baja-aceptada`, cabeza de partida `1791d54b` (aprobada por calidad y seguridad). Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-ba-u`, datos de Postgres en `/var/tmp/be-ba-u-pg` y puertos SOLO 62000-62499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Por qué
- §BAJA-ACEPTADA («lo que el vendedor aceptó es lo que se paga») es la siguiente publicación. Hoy se publicó otra (§REFERENCIA-HERMANA): `production` = `24d83f1287c6365ccac78f20054c95fd4386a8ac`, que trae la migración `20270117000000_sibling_reference_cases` (YA APLICADA en la tienda real) y cambió la constante `FROZEN_MIGRATIONS_SHA` de `backend/test/integration/photo-stock.e2e-spec.ts` (FS-12).
- Esta rama trae la migración `20270116000000_baja_aceptada_restore_price`, con fecha ANTERIOR a la `20270117`. En la tienda real se aplicará DESPUÉS de la `20270117`: orden invertido. El contenedor migra con `prisma migrate deploy` al arrancar (`Dockerfile.backend`, ≈`:139-146`); si esa orden fallara, la tienda NO arranca y no hay marcha atrás fácil. Nadie lo ha medido: es tu Paso 0 b.

## Lee primero
- ENTERO `docs/API_CONTRACT_BAJA_ACEPTADA.md` (54 líneas): regla 6 (la migración de datos) y sus criterios BA de migración.
- `backend/prisma/migrations/20270116000000_baja_aceptada_restore_price/migration.sql` entero.
- `backend/test/integration/photo-stock.e2e-spec.ts`, SOLO ≈`:395-430` (las dos constantes `FROZEN_SCHEMA_SHA` y `FROZEN_MIGRATIONS_SHA` y cómo se calculan).
- `Dockerfile.backend`, SOLO ≈`:115-150` (qué corre antes de arrancar: censo previo y `migrate deploy`).
- De `docs/STATUS.md`, tu sección `## Backend`.

## Paso 0 — MIDE antes de unir, y PARA si no se cumple
a) `git fetch origin production` y comprueba que `origin/production` es `24d83f12…`. Ensayo: `git merge-tree --write-tree --name-only HEAD origin/production` debe marcar conflicto SOLO en `backend/test/integration/photo-stock.e2e-spec.ts` y `docs/STATUS.md` (medido por el orquestador hoy). Si choca algo más, PARA y dímelo.
b) ORDEN INVERTIDO, con Postgres propio y vacío:
   1. Desde un `git archive` de `origin/production` en tu carpeta: `npx prisma migrate deploy` (quedan aplicadas todas las de la tienda, incluida la `20270117`).
   2. Siembra por SQL o con el cliente: al menos 3 «filas mal» de las que la regla 6 debe corregir (línea con baja `accepted` y `approvedPriceCents > revisedPriceCents`, en solicitud viva y sin pagar; una de ellas `convertida_inventario`) y al menos 4 que NO debe tocar (pagada, cerrada, guardado por debajo de lo aceptado, baja `pending`). Datos inventados.
   3. Desde el árbol de la UNIÓN (el de «Qué haces», punto 1, ya resuelto): `npx prisma migrate deploy` otra vez. Debe aplicar EXACTAMENTE una migración (`20270116000000_baja_aceptada_restore_price`), con rc=0. Copia literal lo que imprime Prisma (sin secretos).
   4. Comprueba: en `_prisma_migrations` las dos filas (`20270116…` y `20270117…`) con `finished_at` puesto y `rolled_back_at` nulo; las filas sembradas quedaron como dice la regla 6 (las 3 corregidas, las 4 intactas, totales recalculados, bitácora `buylist.item.accepted_price_restore`); `npx prisma migrate status` dice que la base está al día; un tercer `migrate deploy` no aplica nada (rc=0). Di cuánto tardó el paso 3.
   5. Si `migrate deploy` se niega, avisa de historial divergente o falla: PARA y dímelo con el texto literal. ⛔ renombrar o editar la migración por tu cuenta (eso lo decide `arquitecto`).

## Qué haces
1. LA UNIÓN (commit de fusión, SIN `[skip ci]`): `git merge --no-commit --no-ff origin/production`.
   - `docs/STATUS.md`: NO lo mezcles a mano: `git checkout --ours -- docs/STATUS.md && git add docs/STATUS.md`.
   - `backend/test/integration/photo-stock.e2e-spec.ts`: el ÚNICO trozo en conflicto debe ser la línea de `FROZEN_MIGRATIONS_SHA`. Si el conflicto abarca algo más, PARA. Ponle el valor que dé `python3 /home/user/tcg-vault-mx/.claude/herramientas/_fs12.py /home/user/tcg-vault-mx/.claude/worktrees/baja-aceptada/backend` («huella de migraciones») calculado sobre el árbol YA unido. ESTÁS AUTORIZADO a cambiar SOLO esa constante. `FROZEN_SCHEMA_SHA` (`5a6d3729ca5195a10e5b650d2935fe8c00190e8efcad6d986d92e5d64310a8da`) NO cambia y la «huella de schema.prisma» del mismo guion debe dar ese valor; si no, PARA.
   - `docs/DECISIONES.md` se une sola: ANTES de commitear corre, dentro de la copia, `python3 /home/user/tcg-vault-mx/.claude/herramientas/_verify_union.py docs/DECISIONES.md` (debe dar 0 líneas ausentes de cada lado y 0 marcas).
   - `git diff origin/production HEAD -- backend/prisma/schema.prisma` (tras la fusión) debe salir VACÍO, y en `backend/prisma/migrations` la única diferencia con `origin/production` debe ser la carpeta `20270116000000_baja_aceptada_restore_price`.
   - `git add` SOLO de las rutas que resolviste, cada una por su ruta exacta; después `git commit -m "…"` sin rutas (es una fusión). Si te atoras a media fusión: ⛔ `merge --abort`, ⛔ `reset`; PARA y dímelo.
   - Para medir el Paso 0 b.3 ANTES de commitear la fusión puedes sacar el árbol unido con `git write-tree` y `git archive <ese árbol>`; o commitear la fusión y medir después: en ese caso, si el Paso 0 b falla, NO deshagas nada: PARA y dímelo.
2. No se espera ningún cambio de código. Si una prueba EXISTENTE (de esta rama o de lo publicado) sale roja sobre la unión: NO la cambies; PARA y dímelo con `fichero:línea`, qué esperaba y qué recibe.

## Mide al final (k/N), sobre la unión
Integración: `baja-aceptada`, `ajuste-legado`, `photo-stock`, `sibling-reference` y `sibling-reference-migration` (cada una; `baja-aceptada` en dos órdenes). Unitarias de `buylist`. `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`). eslint del archivo que tocaste.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: si arrancas la API o una suite, ANTES veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` a TU carpeta (trabaja sobre un `git archive` en tu carpeta para EJECUTAR; nunca dejes `node_modules` ni `dist` en la copia compartida); `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID. La máquina es compartida (4 CPU): jest con `--runInBand` o pocos trabajadores. Disco: no pases de 5 GB.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit).
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `merge --abort`, `push` (sube el orquestador). DOS commits, en este orden: (1) la fusión, SIN `[skip ci]`; (2) tu sección `## Backend` de `docs/STATUS.md` (hoy 143 líneas; tope 150: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]` y `git commit -m "…" -- docs/STATUS.md`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤12 líneas)
Paso 0 a; Paso 0 b (texto literal de Prisma al aplicar en orden invertido, las dos filas de `_prisma_migrations`, filas corregidas e intactas k/N, tiempo); la huella nueva de migraciones y la de esquema; k/N de cada suite; pruebas existentes rojas, si las hay; lo NO MEDIDO; los dos SHA; limpieza hecha. Última línea: `VEREDICTO: UNIDA Y MEDIDA` o `VEREDICTO: PARADO` con el motivo.
