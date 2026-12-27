# Encargo: CONFIRMACIÓN CORTA del freno tras COR-Q14 y COR-Q16 — `qa` y `seguridad-lead`

Eres un agente nuevo. Tu rol, tu carpeta, tus datos de Postgres y tus puertos te los da el mensaje de lanzamiento. Mides y dictas veredicto; no corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (28 líneas).

Copia compartida: `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion` (rama `claude/freno-retencion`). Mides sobre TU copia (`git archive` de la cabeza). Solo servidor: ⛔ no compiles la tienda. Lo que ve el dueño es el correo del resumen de las 08:00.

## Qué se confirma (SOLO esto)
Las dos compuertas ya aprobaron `fd6596450dc203c83f0dd825f1162143b21a21f0` con observaciones; nada de aquel veredicto se repite. Desde ahí hay un cambio chico: `git -C <copia> diff fd6596450dc203c83f0dd825f1162143b21a21f0 5cc4d95435b6f34f7b64c1e8f56c221f59c93985 -- backend docs/API_CONTRACT_FRENO_RETENCION.md` (léelo entero; son unas 60 líneas).
- **COR-Q14 (MEDIO de calidad):** el «Qué hacer» del grupo `run` («No pude revisar si N precios cambiaron de golpe…») ahora lleva el mismo aviso que el de `unheld`: en Venta el número es antes de IVA y comisión y el precio queda fijo. Literal ES/EN: anexo `docs/API_CONTRACT_FRENO_RETENCION.md` línea 29; criterio FR-15 en la línea 52 (rojo: `run` sin el aviso). Código: `backend/src/modules/spend-alerts/spend-digest-sections.ts` (constante única `OVERRIDE_HOW`).
- **COR-Q16 (BAJO de calidad):** prueba nueva de frontera del tope en `backend/test/integration/freno-retencion-tope.e2e-spec.ts` (2 bloques con 100 cartas justas, y con 101).
- Dicho por `backend` (compruébalo tú, no lo des por bueno): suites de freno, resumen, ventas y jobs 233/233; rojo visto 2/23 sin el paréntesis y 1/10 con `<=` cambiado a `<` en `spend-digest-cap.ts:55`.

## Si eres `qa` (UNA pila, solo servidor; correo capturado, nunca un proveedor real)
1. El correo ES y EN con los dos grupos (`unheld` y `run`) dice los dos «Qué hacer» EXACTOS del anexo, en texto y en HTML, con 1, 2 y 100 cartas. Guarda una muestra ES y una EN en tu carpeta de muestras.
2. Mutación: quita el paréntesis solo de `run` ⇒ debe salir roja alguna prueba (k/N). Mutación de COR-Q16 (`<=` a `<`) ⇒ roja. Ninguna mutación se commitea.
3. Día sin fallos del freno: el correo es idéntico al de `fd659645` (compara texto y HTML).
4. Tamaño: HTML del peor caso que ya midió la ronda anterior (8 bloques) con el texto nuevo, en bytes, y cuánto creció respecto a `fd659645`. El recorte de Gmail empieza cerca de 102,000 bytes: di cuánto margen queda y con qué supuestos; lo que no puedas armar, NO MEDIDO.
5. Regresión corta: suites de freno y de resumen (`--runInBand`, `NODE_ENV=test`), `tsc`, lint. Ningún `expect` debilitado: los dos literales cambiados en `freno-retencion-avisos.e2e-spec.ts:30` y `:45` siguen al contrato.

## Si eres `seguridad-lead`
1. El cambio es una constante de texto y pruebas: confirma que NADA más cambió (archivos tocados; `backend/prisma`, `price-ingest`, `mail-shell.ts`, adjuntos y CSV sin diferencias) y que el texto nuevo no lleva datos de clientes, montos reales ni nada controlado por un tercero.
2. El aviso dice la verdad: comprueba en el código de la consola de precios (solo lectura) que el «Override» de Venta se guarda antes de IVA y comisión y que queda fijo hasta quitarlo. Si el correo afirmara algo que el sistema no hace, es hallazgo.
3. Regresión corta de lo tuyo: suites del freno; `./scripts/check-secret-defaults.sh` solo si ves alguna cadena con forma de llave en el diff.

## Veredicto y tablero
- Veredicto sobre `5cc4d95435b6f34f7b64c1e8f56c221f59c93985`: APROBADO, APROBADO CON OBSERVACIONES o RECHAZADO, y si algo CONDICIONA publicar. Hallazgos con id (calidad desde COR-Q17; seguridad desde COR-S14; técnica desde COR-T9), severidad, rol dueño, `fichero:línea` y k/N.
- `docs/STATUS.md` mide 148 de 150 líneas: SUSTITUYE dentro de TU sección (hay otra compuerta escribiendo la suya a la vez: solo tu sección, y comprueba `git status` antes de commitear). Marca COR-Q14 y COR-Q16 como cerrados solo si lo mediste. Commit propio `[skip ci]`, solo esa ruta, sin push.
- Informe ≤ 12 líneas: veredicto, k/N, mutaciones, bytes medidos, NO MEDIDO y limpieza (`ps` y `lsof` resumidos).
