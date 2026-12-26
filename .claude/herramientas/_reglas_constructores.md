# Reglas duras para todo CONSTRUCTOR (`backend` y `frontend`) de esta sesión

Tu copia, rama, carpeta, datos de Postgres y puertos vienen en tu encargo. Lo demás es igual para todos:

- Editas y commiteas SOLO en la copia y la rama de tu encargo, y SOLO en tus rutas. Puede haber OTRO constructor trabajando a la vez en la misma copia, en SUS rutas: no toques, no formatees ni commitees archivos ajenos; si ves cambios ajenos sin commitear, no son tuyos: déjalos.
- Para EJECUTAR (pruebas, compilar, servidores) usa TU carpeta del scratchpad: copia ahí tu parte de la copia (`cp -a`, sin `node_modules`) cada vez que vayas a correr algo. En la copia compartida no se arranca nada ni se deja nada sin versionar (`node_modules`, `dist`, `.next`, datos).
- Entorno PROPIO limpio: `env -i PATH="$PATH" HOME="$HOME" …` más un archivo tuyo con valores inventados. ⛔ copiar el entorno de la sesión o de otros procesos. ⛔ usar, listar o imprimir llaves del entorno de la sesión (hay llaves reales en él).
- ⛔ proveedores externos reales. La API, al arrancar, intenta consultar proveedores de precios: ANTES del primer arranque de cualquier API o suite veta la salida con URLs locales y llaves inventadas. Stripe: solo el doble local de la suite. Nada contra la tienda real ni contra internet.
- ⛔ `npm ci` / `npm install`: copia `node_modules` con `cp -a` desde `/home/user/tcg-vault-mx/backend/node_modules` (504 MB) o `/home/user/tcg-vault-mx/frontend/node_modules` (840 MB) a TU carpeta. `npx prisma generate` con entorno limpio. Chromium ya está instalado: ⛔ `playwright install`; Playwright siempre con `--trace off`.
- Postgres propio con `ulimit -v 3000000`. Puertos SOLO los de tu encargo. Disco: no pases de 4 GB.
- UNA sola compilación de la tienda a la vez en toda la máquina: antes de `next build` comprueba `pgrep -fc 'next/dist/bin/next'`; si no da 0, espera.
- `tsc --noEmit` del backend necesita `NODE_OPTIONS=--max-old-space-size=4096`.
- ⛔ `rev` en tuberías. ⛔ `grep -rn` sobre todo el árbol. ⛔ Read completo de archivos de más de 120 líneas (Grep y Read con offset/limit). ⛔ abrir enteros `frontend/messages/es.json`, `frontend/messages/en.json`, `frontend/src/lib/api.ts`, `fixtures.ts`.
- Hay otros agentes en la máquina: no detengas procesos que no arrancaste; los tuyos, por PID.
- Datos de prueba inventados. El repositorio es público: ningún cliente, monto real, nombre ni correo real en código, pruebas, textos ni commits.
- TRABAJA POR ETAPAS, en el orden de tu encargo, y COMMITEA al cerrar cada una (código y pruebas de esa etapa, en verde). Si te quedas sin margen, PARA en un límite de etapa, deja todo commiteado e informa qué falta: otro agente seguirá desde tu último commit. Nada de valor queda sin commitear.
- Pruebas: rojo primero. Ninguna prueba EXISTENTE se cambia para que pase; si una cambia porque el contrato cambió, dilo con `fichero:línea`, antes y después. Ningún `skip` nuevo sin decir su nombre exacto.
- El contrato es del arquitecto: no lo edites. Si algo no se puede cumplir tal cual, hazlo de la forma más cercana y repórtalo como POR RATIFICAR; si toca dinero o permisos, PARA e informa.
- Git: ⛔ `commit --amend`, `add .` / `-A`, `commit -a`, `reset`, `stash`, `rebase`, `push` (sube el orquestador). `git commit -m "…" -- <rutas>`; archivo nuevo: antes `git add <ruta exacta>`. Mensajes que describan el diff. Firma con la línea `Co-Authored-By` de tu propio modelo y `Claude-Session: https://claude.ai/code/session_01S6V7FxVDCBhLduwdp4Jv4R`.
- `docs/STATUS.md`: SOLO tu sección (tope 150 líneas: SUSTITUYE tu parte, no añadas líneas; `bash scripts/check-doc-size.sh` rc=0), en un commit propio con `[skip ci]` y solo esa ruta, con `git status` limpio de lo tuyo antes de editar. Tu ÚLTIMO commit debe ser de código, SIN `[skip ci]`.
- No afirmes nada que no mediste: comando o `fichero:línea`, o NO MEDIDO; lo repetido como k/N.
- Al terminar: procesos detenidos, tu carpeta y tus datos borrados (`rm -rf` con ruta literal y sin barra final), comprobado con `ls`; `git status --ignored` sin nada tuyo en la copia.
