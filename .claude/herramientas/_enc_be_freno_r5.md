# Encargo: `backend`, §FRENO-RETENCION — R5 y el juicio que lanza (FR-11, FR-12, FR-13), antes de las compuertas

Rol `backend`. Módulo `pricing` ⇒ DINERO. Arreglo CHICO sobre lo ya construido. Antes de nada lee ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_constructores.md` (26 líneas): rige todo.

## Dónde
- Copia `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion`, rama `claude/freno-retencion`, cabeza `4e939b44ecc9b8a5bfbd2aff0f77b452b3639f35` (el contrato enmendado; el código es el de `36e8f78f`). Nadie más trabaja ahí. Tú solo `backend/` y tu sección de `docs/STATUS.md` (150 líneas justas: no puede crecer). `git commit -- <rutas exactas>`. No escribas en la copia principal.
- Carpeta `/tmp/claude-0/s/336600705582/scratchpad/be-freno2` (con `tmp` como `TMPDIR`); datos de Postgres `/var/tmp/be-freno2-pg`; puertos SOLO 62000-62499.

## Contrato (manda; es del arquitecto)
`docs/API_CONTRACT_FRENO_RETENCION.md` (58 líneas; léelo ENTERO). Lo nuevo: **R5** (§1), los estados `held` y `run` cuando lo que lanza es el juicio y el singular de `run` (§2), los «Errores del servidor» (§2) y los criterios **FR-11, FR-12 y FR-13** (§4). Lo demás quedó ratificado tal cual: no lo toques.

## Qué construyes (un commit por punto, cada uno con su prueba ROJA antes del arreglo)
1. **R5, una decisión vieja no suelta (FR-11, FR-12).** En `pricing/price-review.service.ts`: «vieja» es la decisión que se usa en una ronda POSTERIOR a la que la leyó; hoy se marca con `n > 0` (`:190`), y eso trata como vieja la decisión recién leída cuando lo que se repitió fue la lectura común (FR-12 es su rojo). Con una decisión vieja solo se escribe «cerrar + alta». Si cerraría sin alta (mercado asentado, `:323-332`; o la guarda de 5 min) o el caso vigente está en edad de caducar (las condiciones de `:339`; sin llamar a `holdExpiry`), NO escribe y esa variante cuenta como intento fallido: acaba con fila `held`. La corrida siguiente, con datos nuevos y sin fallo, sí cierra (parte de FR-11).
2. **El juicio que lanza deja fila (FR-13).** Hoy `reportBrakeFailures` no escribe fila si no hay veredicto (`:237`). Con caso vigente ⇒ fila `held` sin `fromCents` ni `toCents`; sin caso ⇒ fila `run` con `entityId` = la variante y `variants: 1`. El resumen (`spend-alerts/spend-digest-sections.ts`) gana el singular de `run` en español e inglés, y el error del servidor su cuarto final, tal como están escritos en §2. La variante sana de la misma tanda recibe su freno.

## Mide y dilo en el informe (no lo decidas por tu cuenta: si el contrato no alcanza, va como POR RATIFICAR)
- La misma variante cuyo juicio lanza en DOS corridas del mismo día: ¿el bloque C cuenta 1 precio o 2? (§2: «`entityId` distintos»; FR-9: «la misma variante cuenta 1».)
- Una variante con fila `run` por juicio y, en otra corrida del día, fila `unheld` o `held`: qué renglones salen.
- Una tanda donde TODO lo que queda por reintentar son decisiones que R5 no deja escribir: ¿se espera 5 s y 30 s para nada? Di qué hace tu código.
- FR-7 y FR-9 siguen verdes sin tocar ningún `expect` (el arquitecto leyó que sus casos abren salto, no asentado: `freno-retencion-resumen.e2e-spec.ts:179-185`; NO lo ejecutó).

## Reglas de este lote
- `backend/prisma` NO cambia (huellas FS-12 = las publicadas). Sin endpoints ni DTOs.
- Ningún `expect` de pruebas previas se quita ni se cambia, tampoco los de las dos suites nuevas del freno (se añaden casos). Sin `new RegExp` armado con argumentos. El fallo se pone EN LA BASE, como en `freno-retencion.e2e-spec.ts`; y lo que crees en la base de pruebas se quita al terminar (funciones y secuencias también: hoy `frr_reject`, `frr_audit`, `frd_reject` y `frr_seq` se quedan; si las quitas, dilo).
- Las esperas, inyectadas (`brakePause`): ninguna prueba duerme 5 s ni 30 s.
- Suites del freno y sus vecinas (`price-review*`, `price-ingest*`, `auto-link*`, `spend-digest*`, `card-link-plan`, `lock-keys.census`) completas, unitarias, `tsc` y lint en verde. Carreras con N ≥ 30 donde el criterio lo pida.

## Informe (≤ 12 líneas)
SHA en orden (el último, de código, SIN `[skip ci]`); por criterio (FR-11, FR-12, FR-13) k/N y su ROJO; las cuatro mediciones de arriba; pruebas existentes tocadas, una por una; POR RATIFICAR; NO MEDIDO; limpieza con `ps` y `lsof`.
