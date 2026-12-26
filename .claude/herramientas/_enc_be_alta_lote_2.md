# Encargo: `backend`, §ALTA-LOTE, segunda vuelta — AL-30, AL-31 y AL-32 (cambio PEQUEÑO, toca dinero)

Eres un agente nuevo. Rol `backend`: `backend/` y tu sección `## Backend` de `docs/STATUS.md`. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (reglas duras).

## Dónde
Copia `/home/user/tcg-vault-mx/.claude/worktrees/alta-lote`, rama `claude/alta-lote`; cabeza de partida: la del mensaje de arranque. En la misma copia trabaja `frontend`: commitea SOLO tus rutas. Tu carpeta: `/tmp/claude-0/s/336600705582/scratchpad/be-alta2`; datos de Postgres: `/var/tmp/be-alta2-pg`; puertos SOLO 62000-62499.

## Qué decidió el arquitecto (léelo en `docs/API_CONTRACT_ALTA_LOTE.md`: AL-21, AL-30, AL-22, AL-31, AL-32; criterios 5, 19 y 21; §9)
El servidor que dejó el agente anterior (`34ac0999`, `fc2f61bb`, `a018b9b6`) contesta `409 IDEMPOTENCY_CONFLICT` a TODO lote sin foto que llega con la misma llave y otro cuerpo. Eso alcanzaba al alta tipo binder y al alta rápida, que conservan la llave tras un error y no manejan ese 409. Decisión:

1. **AL-30.** Campo nuevo opcional en el cuerpo de `POST /admin/inventory/items/batch`, junto a `batchKey`: `onBodyMismatch?: "reject"` (cualquier otro valor ⇒ 400). Sin foto: 409 SOLO si llega el campo, el lote guardado tiene huella y no coincide; sin el campo ⇒ repetición, como antes de este lote. La huella se sigue guardando en todo lote y el campo NO entra en ella. Con foto no cambia nada (FOTO FT-37). Puntos de partida: `dto/inventory.dto.ts:256`, `inventory.service.ts:1800` y `:1946` (los dos `assertReplayMatches`).
2. **AL-30, última frase (dinero):** en la repetición, AL-16 (a quién se le devuelve el costo) se decide por las piezas GUARDADAS, nunca por las líneas del cuerpo recibido; si no se pueden leer, el costo se omite. Hoy `presentBatchResults` recibe las líneas del cuerpo (`inventory.service.ts:1971`, y el reparto en `:2008-2011`): un operador que repite con `compra` una llave que fue de aportación no puede recibir el costo.
3. **AL-32.** Motivo nuevo `removed`: pieza `in_stock` con `firstListedAt` (alguien la retiró) o `lost`, `damaged`, `withdrawn`. Se decide ANTES que el resultado guardado y que el precio (`inventory.service.ts:2042-2048`; el job anota `not_publishable` a las retiradas en `:2114`). `not_publishable` queda solo para lo que la publicación declaró no publicable y nunca salió a la venta. Orden del motivo por línea (`batch-publication.ts:8` y `:25`): `removed` va tras `cost_floor`.
4. **AL-31.** Foto: ya está como lo dejó el agente anterior (envío fresco con las tres claves; repetición y `GET` sin ninguna). No lo cambies; comprueba que el criterio 21 tiene su prueba.

## Pruebas (rojo primero; cada una con su «Rojo» demostrado 1/1)
- Criterio 5 (ajustado): mismo `batchKey` y cuerpo distinto CON `onBodyMismatch:"reject"` ⇒ 409. La prueba existente está en `backend/test/integration/alta-lote-subida.e2e-spec.ts:104`: di antes y después.
- Criterio 19: mismo `batchKey`, cuerpo distinto SIN el campo ⇒ 200 repetición, 0 piezas nuevas; operador que repite con `compra` una llave de aportación no recibe costo.
- Criterio 21: retirada a mano (también después de correr el job) y `lost` / `damaged` / `withdrawn` ⇒ `removed`; repetición y `GET` de un lote por foto sin las tres claves.
- Valor inválido en `onBodyMismatch` ⇒ 400 y 0 piezas.
- Corre jest como la CI: con `NODE_ENV=test` (`.github/workflows/ci.yml:146`); con otro valor el límite de peticiones queda activo y las suites dan 429 falsos.

## Comprobaciones
`tsc --noEmit` 0; lint 0; `alta-lote-*`, `photo.e2e-spec` y las suites de inventario que toquen `items/batch`, en los dos órdenes: k/N; unitarias del módulo `inventory`: k/N. `git diff 3f9b8f894a14b34281280e95796aff1162f23adc -- backend/prisma` vacío. ⛔ tocar `frontend/`.

## Git
Primero tu sección de `docs/STATUS.md` (sustituye la línea «Por ratificar» por lo decidido; el archivo no crece: hoy 143 de 150 líneas), commit `[skip ci]` solo de esa ruta. Después el código y sus pruebas, en uno o dos commits SIN `[skip ci]`.

## Informe (≤ 9 líneas)
Qué cambió, con archivo; cada criterio (5, 19, 21) con su rojo 1/1 y su verde; pruebas existentes tocadas (`fichero:línea`, antes y después; `expect` quitados: número); k/N de las comprobaciones; tus SHA; limpieza hecha; lo NO MEDIDO.
