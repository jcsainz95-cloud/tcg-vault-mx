# Encargo — `backend` — §BOUNTY-SUGERENCIAS, enmienda 3 (turno 13): lo que hallaron las compuertas (arreglo chico)

Lee ENTERO antes de empezar: `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas) y el anexo `docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md` de TU copia (115 líneas). Lo que cambió del anexo: `git -C <copia> diff 25a51d55 0c50d2c1 -- docs/API_CONTRACT_BOUNTY_SUGERENCIAS.md`.

- Copia: `/home/user/tcg-vault-mx/.claude/worktrees/bounty-sugerencias` · rama `claude/bounty-sugerencias` · cabeza `0c50d2c1690bf3966e1eb8e215bccd281ad4ead2`. No escribas en la copia principal.
- Carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-bounty3` (con su `tmp`) · datos de Postgres `/var/tmp/be-bounty3-pg` · puertos 63000-63499.
- Tus rutas: `backend/` y tu sección de `docs/STATUS.md`. En esa copia trabaja A LA VEZ un `frontend` en `frontend/`: no toques lo suyo, y commitea SOLO tus rutas (`git commit -- <rutas>`; nunca `add .`).

## Por qué vuelve
`qa` y `seguridad-lead` aprobaron el lote (`bc1257d7`) y dejaron dos hallazgos bajos del servidor, que se arreglan antes de publicar.

## Qué hacer
1. **`cardId` inválido (BS-S1 = BS-Q3; criterio 21 y §3 del anexo).** Medido por las dos compuertas: `GET /api/v1/admin/pricing/bounty-suggestions?cardId=%00` ⇒ `500` (3 de 3 formas; `backend/src/modules/pricing/bounty-suggestions.controller.ts:19-26`). El anexo ahora dice: `cardId` repetido, de más de 200 caracteres o con un carácter de control (U+0000–001F, U+007F; **se mira antes de recortar**) ⇒ `400 VALIDATION_ERROR`; vacío o solo espacios ≡ ausente; uno que no existe ⇒ `200` sin filas; no se exige UUID. Rojo primero: prueba de integración con `%00`, `a%01` y `%7F` ⇒ `400`, y `x` ⇒ `200` con `rows: []`; hoy la primera da `500`. Di qué responde un valor que es SOLO un carácter de control que además es espacio (tabulador, salto de línea) y por qué, con la frase del anexo que lo decide.
2. **Exportación sin consumidor (BS-T1).** `backend/src/modules/demand/demand.module.ts:20-21` exporta `DemandGapsService` con un comentario de otro lote y sin consumidor en este árbol (dicho por seguridad). Compruébalo con `grep` acotado a `backend/src`; si es cierto, quítala (o corrige el comentario si sí hay consumidor) y di cuál era.

## Fuera de este arreglo (no lo toques)
- BS-S2 (el `PUT variant-controls` que reescribe el contador de piezas compradas con un valor leído antes): es anterior al lote y va en trabajo aparte.
- Cualquier cambio de fórmula, de orden o de la forma de la respuesta.

## Mide al final (k/N)
`tsc --noEmit` (con `NODE_OPTIONS=--max-old-space-size=4096`) 0; lint 0; unitarias de `pricing` y `demand`; integración del lote (`bounty-suggestions*`) y el censo `enum-query-axes` (sigue en 140); tu prueba nueva roja sin el arreglo (k/N). Jest como la CI (`NODE_ENV=test`), `--maxWorkers=2`: la máquina está compartida con otros tres agentes. Ninguna prueba existente pierde un `expect`.

## Tablero e informe
`docs/STATUS.md`: SUSTITUYE tu sección (tope 150 líneas; `bash scripts/check-doc-size.sh` rc=0), commit propio `[skip ci]` solo de esa ruta; tu ÚLTIMO commit, de código y sin `[skip ci]`. No hagas `push`.
Informe (≤ 10 líneas): qué cambiaste (`fichero:línea`); criterio 21 con k/N y su rojo; BS-T1; pruebas existentes cambiadas (ninguna, o cuál); POR RATIFICAR; NO MEDIDO; SHA en orden; limpieza con `ps` y `lsof` resumidos.
