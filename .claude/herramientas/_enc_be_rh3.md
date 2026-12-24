# Encargo: `backend`, vuelta 3 de §REFERENCIA-HERMANA (URGENTE, DINERO; `pricing` y `catalog`)

Eres un agente nuevo: no conoces el lote. Rol `backend`: tus rutas son `backend/` (incluidas sus pruebas) y tu sección `## Backend` de `docs/STATUS.md`. Nada fuera de ahí.

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/referencia-hermana`, rama `claude/referencia-hermana`; la CABEZA de partida te la doy en el mensaje de arranque. Editas y commiteas en esa copia (nadie más la usa ahora). Todo lo que EJECUTES (Postgres, Redis, pruebas, `migrate deploy`) usa TU carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-rh3`, datos de Postgres en `/var/tmp/be-rh3-pg` y puertos SOLO 63000-63499. No dejes nada sin versionar en la copia (ni `node_modules`, ni `dist`).

## Lee primero
- ENTERO: `docs/API_CONTRACT_REFERENCIA_HERMANA.md` (52 líneas). Lo NUEVO de esta vuelta: §3 «Primer enlace» (antes del tope), §4 «Reintento», «Última pasada» y «No aborta», §5 (el censo suma `finalPassCases` y `finalPassRows`), RH-13 y RH-14 (reescritos), RH-15 (lista literal) y RH-16 a RH-19.
- ENTERA, por partes (Read con offset/limit): `backend/prisma/migrations/20270117000000_sibling_reference_cases/migration.sql`.
- Por partes (Grep y Read con offset/limit): `backend/test/integration/sibling-reference-migration.e2e-spec.ts` (el ayudante que ejecuta el SQL y los bloques RH-12, RH-13, RH-14 y RH-15) y `backend/src/modules/catalog/card-product-resolver.service.ts:240-275`.
- De `docs/STATUS.md`: tu sección `## Backend` (cómo midió la vuelta anterior).

## Por qué hay otra vuelta
La vuelta 2 (`713c719e`) dejó RH-11 a RH-15 en verde con este reintento: 12 intentos, espera de 5 s por fila, peor caso ≈71 s. Diseño lo cambió por tres cosas medidas en un lote hermano con la misma familia de migración (dicho por `seguridad-lead`):
1. Con `statement_timeout` de 3 s o 10 s fijado en la base o el rol y una fila retenida, `prisma migrate deploy` aborta `57014` y queda `P3009` hasta `migrate resolve`.
2. El `INSERT` del rastro final, fuera del `EXCEPTION`, aborta `55P03` si `AuditLog` está bloqueado.
3. La cota es por fila y no por intento: en un intento se puede esperar 5 s en CADA fila retenida y vuelta a tomar; con 12 intentos y 5 filas pasa de los 300 s de arranque (`railway.json:9`), y una migración cortada a medias acaba igual que una abortada.
Una migración ya aplicada en producción no se puede cambiar: entra ahora o nunca. Además, el constructor anterior halló (por lectura, sin medir) que el tope `maxLinks` se cuenta ANTES de poner los normales primero: RH-19.

## Paso 0 — MIDE antes de construir, y PARA si algo no se cumple
a) `FOR UPDATE … NOWAIT` dentro del `BEGIN … EXCEPTION`: con una fila tomada por un rival da `55P03` al instante, y al deshacerse el bloque se sueltan las filas tomadas en ese intento (el rival puede escribirlas mientras el SQL duerme).
b) Última pasada con `FOR UPDATE … SKIP LOCKED` «por carta entera»: que después de tomar se puede saber qué cartas tienen TODAS sus candidatas tomadas (casos y filas) y no tocar las demás. Di qué pasa con los candados tomados de una carta que no se toca (se quedan hasta el final: ¿importa?).
c) `SET statement_timeout = 0;` → `DO` → `RESET statement_timeout;` como tres sentencias del archivo: mide cómo lo ejecuta `prisma migrate deploy` de verdad, con un `statement_timeout` de 3 s por defecto en la base de prueba: sin el `SET` aborta `57014`; con él no; al terminar la sesión vuelve a su valor.
d) Rojos previos sobre la cabeza de partida: RH-13 nuevo, RH-14 nuevo (la carta libre A debe quedar corregida), RH-16, RH-17, RH-18 y RH-19.
Si a), b) o c) no se cumplen: PARA y dímelo (no inventes otra salida).

## Qué construyes
1. La migración, según §4 del anexo: `SET` / `RESET`; `set_config('lock_timeout','5s',true)` antes del bloque; casos y filas con `NOWAIT` (las filas, antes del `DELETE`); todo o nada cada segundo hasta 75 s de `clock_timestamp()` (ya sin número fijo de intentos); al agotar, UNA última pasada `SKIP LOCKED` por carta entera; lo que quede, un `sibling_deferred` por caso y fila (`attempts` = intentos todo o nada hechos); diferidos y censo, cada uno en su propio bloque con los mismos dos errores; el censo suma `finalPassCases` y `finalPassRows` y `deferredCases` / `deferredRows` cuentan solo lo que quedó. Solo se atrapan `deadlock_detected` y `lock_not_available`. Comentario de cabecera fiel a lo que hace.
2. `card-product-resolver.service.ts` (≈`:248-268`): recorrer los normales primero ANTES del tope `maxLinks` y quitar el orden posterior (RH-19).
3. Pruebas, rojo primero: RH-13 y RH-14 reescritos; RH-15 ajustado (claves del censo, lista literal de las 15 acciones previas más las cinco, y que una sexta acción la ponga roja); RH-16 a RH-19; el ayudante ejecuta el SQL en sus 3 sentencias; FS-12 (solo la constante `FROZEN_MIGRATIONS_SHA`: dime la huella vieja y la nueva).
4. Tiempo de la batería. Cada escenario que agota el corte dura 75 s o más. La batería permanente no debe sumar más de unos 3 minutos por esto: UN escenario corre el archivo tal cual (RH-14: 75 a 90 s de verdad); los demás pueden correr el mismo SQL con el corte sustituido por uno corto desde el ayudante (sustitución exacta de UNA aparición, comprobada) más una prueba que fije que el archivo dice 75 s. Las duraciones reales con el archivo tal cual (RH-16, y RH-18 con 1, 3, 5 y 10 cartas) las mides TÚ una vez a mano y las reportas; las repetirá `seguridad-lead`. Repórtalo como POR RATIFICAR.

## Lo que NO tocas
- `backend/src/modules/pricing/`, `settings.controller.ts`, `card-link-plan.ts`, `schema.prisma`, `frontend/`, el contrato y cualquier documento fuera de tu sección de `docs/STATUS.md`.
- Pruebas existentes: solo pueden cambiar las que nombra el anexo en su línea «Pueden cambiar» (`ids-stamped-ingest`, `stamped-ingest-verdict.spec`, `auto-link-*.spec`, `sibling-reference*`, FS-12). Si cae otra: NO la cambies; PARA y dímelo. Ninguna prueba saltada (`skip`) ni a medias.
- `ids-stamped-ingest` ya estaba roja antes de tu vuelta (deuda conocida IDS-B7): no la arregles; di si sigue igual.

## Mide al final (k/N)
Las suites `sibling-reference*` en tres órdenes; RH-13 5/5 y 30/30; RH-14 real (segundos); RH-16 (segundos); RH-17 también por `migrate deploy`; RH-18 con 1, 3, 5 y 10 cartas (segundos, lo aplicado, ninguna carta a medias) y soltando a los 70 s; RH-19 con `variant`, `promo` y `deck_exclusive`; unitarias de `catalog` y `pricing`; las suites de integración de precios, catálogo, compra y las que leen migraciones (lístalas); `photo-stock` (FS-12); `tsc --noEmit` (`NODE_OPTIONS=--max-old-space-size=4096`); lint; mutaciones (los rojos que nombra cada criterio, más los de la vuelta anterior); `prisma migrate deploy` en base vacía, con contaminados, por segunda vez y SIN la carpeta (con `migrate status`); cuánto tarda ahora la batería de la migración.

## Reglas duras
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos; ⛔ usar, listar o imprimir llaves del entorno de la sesión (las hay reales). ⛔ proveedores externos reales: si arrancas la API, ANTES veta la salida a proveedores (URLs locales y llaves inventadas). Stripe: solo el doble local de la suite.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules`; `npx prisma generate` con entorno limpio.
- Postgres propio con `ulimit -v 3000000`. No detengas procesos que no arrancaste; los tuyos, por PID. Otro agente corre pruebas en la máquina: no lances más de una batería a la vez.
- ⛔ `rev` en tuberías; ⛔ `grep -rn` sobre todo el árbol; ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit).
- Datos de prueba inventados; ningún nombre ni correo real.
- Git en la copia: `git commit -m "…" -- <rutas>` (archivo nuevo: antes `git add <ruta exacta>`). ⛔ `--amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push`. DOS commits: (1) código (`backend/…`), mensaje que describa el diff, SIN `[skip ci]`; (2) tu sección de `docs/STATUS.md` (hoy 135 líneas; tope 150: SUSTITUYE tu parte; `bash scripts/check-doc-size.sh` rc=0), con `[skip ci]`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` limpio en la copia.

## Informe (≤14 líneas)
Paso 0 (a, b, c, d); qué cambiaste (archivos); k/N y segundos de todo lo medido; mutaciones (vivas y muertas); huella de FS-12 vieja → nueva; cuánto tarda la batería; POR RATIFICAR; lo NO MEDIDO; los dos SHA; limpieza hecha.
