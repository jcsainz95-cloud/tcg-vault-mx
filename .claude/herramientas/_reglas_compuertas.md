# Reglas duras para toda compuerta (qa y seguridad-lead) de esta sesión

Tu carpeta, tus datos de Postgres y tus puertos vienen en tu encargo. Lo demás es igual para todos:

- MIDES sobre TU copia: `git -C <copia compartida> archive <cabeza> | tar -x -C <tu carpeta>`. Nunca corras nada dentro de la copia compartida. NO corriges código: mides, atacas y dictas veredicto.
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos. ⛔ usar o imprimir cualquier llave del entorno de la sesión (hay llaves reales en él: ni siquiera las listes).
- ⛔ proveedores externos reales. La API, al arrancar, intenta consultar proveedores de precios: ANTES del primer arranque de CUALQUIER API (también una instancia vieja de `production`) veta la salida con URLs locales y llaves inventadas. Stripe: solo el doble local de la suite. Solo atacas TU pila local: nada contra la tienda real ni contra internet.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` y, solo si compilas la tienda, `/home/user/tcg-vault-mx/frontend/node_modules` (pesa 840 MB). `npx prisma generate` con entorno limpio. Chromium ya está instalado: ⛔ `playwright install`. Playwright siempre con `--trace off`.
- El disco es limitado: UNA sola pila (no compiles una pila «de antes» salvo que tu encargo lo pida; el «antes» se mide por HTTP o con una segunda instancia SOLO del backend).
- Postgres propio con `ulimit -v 3000000`.
- UNA sola compilación de la tienda a la vez en toda la máquina: antes de `next build` comprueba `pgrep -fc 'next/dist/bin/next'`; si no da 0, espera a que termine la otra.
- `tsc --noEmit` del backend necesita `NODE_OPTIONS=--max-old-space-size=4096`.
- ⛔ `rev` en tuberías. ⛔ `grep -rn` sobre todo el árbol. ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit). ⛔ abrir enteros `frontend/messages/es.json`, `frontend/messages/en.json`, `frontend/src/lib/api.ts`, `fixtures.ts`.
- Hay otros agentes trabajando en la máquina: no detengas procesos que no arrancaste; los tuyos, por PID.
- Cuentas, vendedores y clientes de prueba inventados; ningún nombre ni correo real en nada que escribas.
- Escribes SOLO tu sección de `docs/STATUS.md` en la copia compartida (tope 150 líneas: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` debe dar rc=0). La otra compuerta commitea la suya en la misma copia: edita y commitea en un paso corto, con `git status` limpio antes de editar, y `git commit -m "… [skip ci]" -- docs/STATUS.md`. Si ves archivos ajenos sin commitear, no son tuyos: no los toques ni los añadas.
- ⛔ `commit --amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push`. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N. Lo que te diga el encargo que «dijo» un constructor no es una medida tuya.
- Si una prueba EXISTENTE sale roja, no la cambies: dilo.
- Al terminar: procesos detenidos, carpeta y datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`.
- Tu sección es la fotografía de TODO lo que sigue ABIERTO de tu rol, no solo de este lote: al sustituirla, conserva compactos (id, rol dueño, fecha) los abiertos que ya traía. Si el encargo te pasa una lista de «ids ausentes tras la unión» (sale de `.claude/herramientas/_status_ids.py`), repón los que sigan abiertos y di en tu informe cuáles diste por cerrados.
- ⛔ La copia principal `/home/user/tcg-vault-mx` NO es la tuya ni la compartida del lote: ahí no se escribe ni se commitea nada (ya pasó una vez: un tablero cayó en la rama equivocada). Usa SIEMPRE rutas absolutas y `git -C <copia compartida del encargo> …`; antes de commitear comprueba `git -C <copia> rev-parse --abbrev-ref HEAD`.
- `ss` y `netstat` NO existen en esta máquina. Puertos: `lsof -nP -iTCP -sTCP:LISTEN` y `lsof -nP -iTCP:<puerto>`. ANTES de arrancar comprueba que nadie escucha en tus puertos. Jest de integración abre puertos al azar fuera de tu rango: es normal, pero mátalo por PID al terminar.
- Jest se corre como la CI: con `NODE_ENV=test` (`.github/workflows/ci.yml:146`); con otro valor el límite de peticiones queda activo y da 429 falsos. Una API tuya levantada aparte NO corre en `test`: ahí un 429 es de tu arnés, cuéntalo aparte.
- Nada fuera de tu carpeta del scratchpad y de tus datos en `/var/tmp/<nombre>-pg`: ⛔ `/tmp/<algo>` suelto.
- Limpieza con evidencia: pega en tu informe la salida de `ps -eo pid,etime,cmd | grep -E "node |postgres|redis-server|next" | grep -v grep` y de `lsof -nP -iTCP -sTCP:LISTEN` tras limpiar.
- Suite roja conocida y ajena (2026-12-26): `backend/test/integration/price-evidence-falla.e2e-spec.ts` › A29 sortea identificadores y a veces chocan (`Unique constraint failed on tcgplayerProductId`). Si te sale, repítela una vez y cuéntala k/N; no es de tu lote.
- TODO lo temporal cae en TU carpeta: crea `<tu carpeta>/tmp` y pon `TMPDIR=<tu carpeta>/tmp` en tu entorno limpio ANTES de correr nada (jest, vitest, Playwright y `mktemp` lo respetan). Motivo: la caché por defecto de jest (`/tmp/jest_0`) y las carpetas temporales de vitest y Playwright llenaron 36 GB de `/tmp` el 26-12 y casi dejan la máquina sin disco. Se borra con tu carpeta al terminar. Si algo falla por una ruta de socket demasiado larga, dilo y usa al menos `jest --cacheDirectory <tu carpeta>/.jest-cache`.
