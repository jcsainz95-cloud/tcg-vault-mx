# Encargo de compuertas: §FRENO-RETENCION (lote 12-bis: una escritura fallida no suelta una retención de precio)

Eres un agente nuevo. Mides, atacas y dictas veredicto; NO corriges. Lee primero ENTERO `/home/user/tcg-vault-mx/.claude/herramientas/_reglas_compuertas.md` (28 líneas). Toca `pricing` (dinero): el lote no se publica sin los dos veredictos.

## Qué se revisa
- Copia compartida `/home/user/tcg-vault-mx/.claude/worktrees/freno-retencion`, rama `claude/freno-retencion`. Cabeza de CÓDIGO: `01ee2fe209643a2e0ede57f6fec152177c2b117e` (encima solo puede haber un tablero `[skip ci]` de la otra compuerta: compruébalo).
- El lote es el diff `git -C <copia> diff c5a822f7e3b9f2339bb0e1c7131a99118fe4dd40 01ee2fe2` (14 archivos, +1517 −149): `backend/src/modules/pricing/{price-review.service.ts, price-ingest.service.ts, auto-link-price-gate.service.ts}`, `backend/src/modules/spend-alerts/{spend-digest-sections.ts, spend-alerts.constants.ts}`, pruebas `backend/test/integration/freno-retencion.e2e-spec.ts` y `freno-retencion-resumen.e2e-spec.ts` (nuevas), `backend/test/{card-link-plan.spec.ts, lock-keys.census.spec.ts, price-review.service.spec.ts}`, y el contrato. Sin migración (compruébalo). Solo servidor: no hay pantalla; lo que ve el dueño es el correo del resumen de las 08:00.
- Lo de debajo (`…c5a822f7`, §CORREOS-RESUMEN) YA tiene los dos veredictos sobre `04fff367`: no lo repitas.
- Contrato: `docs/API_CONTRACT_FRENO_RETENCION.md` (59 líneas: R1 a R5, §2 el resumen, criterios FR-1 a FR-14, y FRENO-D3 = lo que el lote deja abierto A PROPÓSITO). Motivos: `docs/DECISIONES.md` (solo Grep `FRENO-RETENCION`).
- De dónde viene (COR-S6, hallazgo de seguridad): un candidato nuevo cerraba el caso viejo y daba de alta otro SIN transacción; si el alta fallaba, la retención se perdía para siempre y el precio del pico quedaba publicado.

## Lo que dijeron los constructores (no es medida tuya)
FR-1 a FR-14 con rojo antes; suites del freno + `ag24-digest` + `correos-resumen` 84/84 EN SERIE; unitarias 12103/12103; `tsc` y lint 0. Integración completa: 330/331 suites sobre `c7aebc25` (roja `ids-stamped-ingest.e2e-spec.ts:89`, que dicen igual de roja en `36e8f78f`, antes de sus cambios); sobre `01ee2fe2` NO MEDIDA. Con `--maxWorkers=2` salen 42 rojas falsas por siembras que chocan en la base compartida: la integración va con `--runInBand`. La primera pasada completa de un constructor murió por memoria: córrela en tandas.

## Carpetas y puertos (UNA pila, solo servidor; NO compiles la tienda)
- `qa`: `/tmp/claude-0/s/336600705582/scratchpad/qa-freno` (con `tmp` como `TMPDIR`), datos `/var/tmp/qa-freno-pg`, puertos SOLO 62000-62499.
- `seguridad-lead`: `/tmp/claude-0/s/336600705582/scratchpad/sg-freno` (con `tmp`), datos `/var/tmp/sg-freno-pg`, puertos SOLO 65000-65499.

## `qa` mide (k/N)
1. **Alcance:** archivos fuera de lo listado, `backend/prisma`, `expect` quitados o debilitados en pruebas previas (FR-3 prohíbe cambiar `expect` de las suites de freno y evidencia; a un doble solo se le puede añadir `$transaction` y `$executeRaw`), `skip`/`only`.
2. **Criterios FR-1 a FR-14**, uno por uno: ¿su prueba mide lo que el criterio dice, incluido el ROJO que el contrato nombra? Elige al menos 5 (entre ellos FR-1, FR-4, FR-11 y FR-14) y comprueba el rojo tú, por mutación en TU copia. FR-4 pide N≥30.
3. **Integración COMPLETA** sobre `01ee2fe2`, `--runInBand`, en tandas: k/N de suites y de pruebas. Cada roja: ¿es del lote? (`ids-stamped-ingest.e2e-spec.ts:89`: mide si sale igual en `c5a822f7`.) Unitarias, `tsc`, lint.
4. **El correo como lo lee el dueño** (no es programador): genera el resumen con fallos `held`, `unheld` y `run`, en español y en inglés, y léelo entero. ¿Cada renglón dice qué pasó, si su tienda está vendiendo a un precio sin revisar y QUÉ HACER? ¿Los nombres de pantalla que cita existen tal cual en `frontend/messages/es.json`? ¿Singular y plural, 1 y 100? ¿Algo que le mienta o lo asuste sin motivo? Pega los textos literales.
5. **Sin fallos, nada cambia:** un día normal da el mismo resumen que antes del lote (`empty` incluido) y el barrido tarda lo mismo (0 esperas).

## `seguridad-lead` mide (k/N) y ataca
1. **La promesa del lote:** ¿queda ALGÚN camino por el que una retención vigente se pierda por una escritura fallida, una carrera o un reintento? Rompe cada escritura (alta, cierre, bitácora, lectura común) antes, durante y después; dos barridos a la vez; barrido contra `resolve` del panel; confirmar enlace; «un set» desde el panel; proceso que muere a medias. Di el caso exacto y si el precio del pico llega a leerse en venta o en compra.
2. **R5** (una decisión de una ronda anterior no suelta): mercado asentado, guarda de 5 min y edad de caducar. ¿Algún entrelazado la burla? ¿Puede dejar un caso retenido PARA SIEMPRE (el daño contrario)?
3. **Candado por variante y transacción (R1/R4):** orden de candados, interbloqueos con otros candados del módulo (`backend/test/lock-keys.census.spec.ts`), transacciones largas con las esperas de 5 s y 30 s dentro o fuera. ¿Cuánto puede alargarse el barrido en el peor caso y qué pasa si se encima con el siguiente?
4. **Las filas `pricing.brake_failed` y el resumen:** qué guardan (¿algún dato de personas o secreto?), a quién llega el correo, FR-14 (una variante cuenta una vez), y si alguien puede inflar o tapar el aviso.
5. **Lo que el lote deja abierto (FRENO-D3):** confirma por medida qué queda sin cubrir (salto NUEVO cuya anotación falla en todos sus intentos; proceso que muere entre escribir el precio y juzgarlo) y si el correo lo avisa. Ya está en fila como lote propio (FRENO-JUZGAR-ANTES): di si a tu juicio CONDICIONA publicar este.
6. **Calidad técnica:** `price-review.service.ts` creció +326: ¿se entiende y se puede mantener? ¿Las pruebas cuidan de verdad la transacción y el candado (quítalos: ¿roja?)? `./scripts/check-secret-defaults.sh` rc.

## Tablero e informe
Tu sección de `docs/STATUS.md` en la copia compartida (150 líneas hoy, tope 150): SUSTITUYE lo de este lote y conserva compactos tus abiertos de otros lotes. Commit propio `[skip ci]`, solo esa ruta, con `git status` limpio antes de editar (la otra compuerta commitea la suya en la misma copia).
Hallazgos nuevos: ids desde COR-Q11 (`qa`), COR-S9 o COR-T4 (`seguridad-lead`), con severidad, rol dueño y fecha.
Informe (≤ 14 líneas): veredicto (`qa`: calidad y lectura del dueño; `seguridad-lead`: seguridad y calidad técnica) y si algo CONDICIONA publicar; cada punto con su k/N; hallazgos; NO MEDIDO; limpieza con `ps` y `lsof` pegados.
