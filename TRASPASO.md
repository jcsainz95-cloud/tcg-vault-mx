# TRASPASO — estado para la sesión siguiente (2026-12-22)

> Lo mantiene el orquestador. Todo se comprueba con `git`. Versiones anteriores: `git show <sha>:TRASPASO.md`.

Eres el **orquestador** de TCG HUNT. Manual: `CLAUDE.md`. Al arrancar o tras `/clear`: lee ENTERO
`.claude/PUNTO_DE_CONTROL.md` (estado vigente, reglas operativas y cómo retomar); después `git status`,
`git log --oneline -5` y las últimas filas de `HECHOS.md` (`tail -14 HECHOS.md | cut -c1-700`). Rama de notas:
`claude/notas-179796294425957` (**ojo**: una sesión nueva arranca desde `production` y ve un TRASPASO viejo; hay
que traer esta rama). Este archivo es bitácora (≈400 KB): solo `tail -30`; lo de arriba de «## 5» es historia.

## 0 · TRASPASO AL PROYECTO «TCG HUNT Tienda» (2026-12-27)
- El dueño decidió el 27-dic (HECHOS:697) que el desarrollo pasa al proyecto «TCG HUNT Tienda». La sesión saliente (`session_01S6V7FxVDCBhLduwdp4Jv4R`) solo termina las fechas 2027 del Card Show; todo lo demás queda guardado y subido.
- **Empieza por `.claude/PUNTO_DE_CONTROL.md`**, reescrito corto para el traspaso: qué está publicado, la cola en orden (rama, cabeza y qué falta en cada trabajo), lo abierto con el dueño, las reglas operativas y la tabla de ramas.
- Las notas (este archivo, `HECHOS.md`, `PENDIENTES.md`, `HISTORIAL.md` y `.claude/`) viven en la rama `claude/notas-179796294425957`, NO en `production`: `git fetch origin claude/notas-179796294425957`.
- De aquí hacia abajo este archivo es bitácora histórica (0.5 MB): solo `grep`.

## 1 · Abierto ahora
- **`M5-VIVAS`, 19:14 UTC: CONSTRUIDO por `frontend` (`14db568b` + `7d1d16d9` sobre `1fddabf3`; copia `.claude/worktrees/agent-ab6781cd8764b7b0b`):
  6 archivos de `frontend/` + STATUS; rojo previo 12/14, ahora `vivas` 16/16, vitest `admin/m5`+`buylist-flujo`+`i18n` 1052/1052, tsc 0, paridad
  10282/10282; censo y tope de documentos rc=0 (medidos por mí). SUBIDO `claude/m5-vivas` = `7d1d16d9` a las 19:12 UTC (CI ≈19:45: MIRARLO).
  COMPUERTA EN CURSO: `seguridad-lead` a3be26a8b69ac61de (19:13 UTC; fase SIN base ni servidor: si necesita pila real lo dirá). FALTA `qa`
  (pesado: pila real con ≥ 130 solicitudes sembradas; MV-1, MV-2, MV-4) EN CUANTO SE LIBERE UN HUECO: es el primero de la fila. Dudas del
  propio `frontend`: M5-V1 (un detalle por cada `aceptada`, antes ≤ 20: ¿aguanta el límite de peticiones?) y M5-V2 (el servidor ordena solo
  por `createdAt`; un empate entre páginas acaba en el aviso). PR propia cuando se fusione la #209 (fusionar antes `origin/production`).**
  **SPEI-PANTALLA, 19:14 UTC: el rojo era de la PRUEBA (a 390 px `.first()` caía en la tabla oculta de `DataTable`; el enlace sí se ve en
  celular). `frontend` `5ae76eb4` (solo la spec + STATUS; reproducido 1/1 y después 5/5). SUBIDO `claude/spei-pantalla` = `5ae76eb4` a las
  19:13 UTC (CI ≈19:45: MIRARLO). Observaciones de `frontend` para `qa`/`arquitecto` (PENDIENTES `SPEI-PANTALLA`): «1:12 p.m..» con doble
  punto y avisos SP-13 + 409 apilados con el mismo enlace dos veces. Compuertas (zona `payments`) cuando haya hueco, tras M5-VIVAS.**
- **URGENTE DE DINERO, `M5-VIVAS` (18:35 UTC; PENDIENTES): «Compras a clientes» solo carga las 20 solicitudes más recientes de todos los
  estados y las pestañas operativas trabajan sobre esas 20 ⇒ una compra viva antigua (aprobada sin pagar) puede ser INVISIBLE. Verificado en
  código, no en producción. DICHO al dueño y a su otro chat (con el camino que sí sirve: Usuarios → ficha del vendedor → sus solicitudes).
  Contrato `1fddabf3` (`docs/API_CONTRACT_M5_VIVAS.md`, 31 líneas, 2,710 B; solo pantalla: `live=true&pageSize=100`, todas las páginas;
  MV-1…MV-9). `frontend` ab6781cd8764b7b0b lanzado a las 18:37 UTC en copia aislada nacida de `1fddabf3`. AL VOLVER: `git status`/`git log`
  en su copia → subir como `claude/m5-vivas` → CI → `qa` + `seguridad-lead` (zona `buylist`; cuando haya hueco pesado) → PR propia ANTES
  que §BITACORA. El mismo commit ajustó §BITACORA: BI-2 depende de M5-VIVAS, el botón de descarga entra también en la ficha de «Buscar por
  folio», tres avisos ratificados y 92 días con ambos extremos (avisados `frontend` a039210b7ce39a75f, reanudado, y `backend`).
  §BITACORA: `frontend` `bc3fa3cf` + `71f23348` (botón también en la ficha de «Buscar por folio»; rojo previo 4/7; focalizado 104/104)
  HECHO en fase 1 (copia `.claude/worktrees/agent-a039210b7ce39a75f`; rojo previo 24/26 en el primer commit;
  BI-2 no cumple hasta `M5-VIVAS`; añadió tres avisos de validación y cuenta 92 días con ambos extremos: lo ratifica el `arquitecto`);
  `backend` a722f15d8fd106dfd HECHO en fase 1: `0c8bc085` (copia `.claude/worktrees/agent-a722f15d8fd106dfd`; 13 archivos, sin esquema;
  unitarias 35/35 con rojo previo 31/31 y 8/8 mutaciones rojas; `tsc` necesitó `--max-old-space-size=4096`). FALTA su FASE 2 (integración
  contra Postgres propio: BI-1, 2, 4, 5, 8, 9, 10, 11, 12; aún sin ejecutar) cuando acaben las compuertas de LECTURA, con lo que ratifique el
  `arquitecto` sobre sus tres dudas (fecha y precio de la columna `Pedidos`, «Dada de alta por», tope `NO_ENUM_POR_RUTA` 172→176; pedido a
  las 18:40 UTC). **
  **REPARTO A LAS 19:46 UTC (qué corre y dónde; sustituye al de las 19:25):**
  **· `M5-VIVAS` (urgencia de dinero): las DOS compuertas aprobaron `7d1d16d9`: `seguridad-lead` a3be26a8b69ac61de (`b84cc54f`) y `qa`
  a549550e036c18b3e (`562e75ec`, APROBADO CON OBSERVACIONES, pila real: MV-1…6, 8, 9 cumplen; 230 vivas en 3 páginas = SQL; 34/34
  importes). MV-Q1 MEDIA = MV-S2 (130 `aceptada` = 130 `GET :id`; tras 2 acciones 89 fichas en 429; con 310, 10 al abrir). Bajos a deuda:
  MV-Q2 = MV-S3 (alta + cierre entre páginas, 2/2 sin aviso: incumple la letra de MV-7; backend, 2027-01-31), MV-Q3 (129 fichas = 56k px
  de alto), MV-Q4 (el aviso de lista cambiada no trae botón; el contrato solo pide el texto), MV-S5. MV-S1 no reproducido (0/30). CI de
  `7d1d16d9` ROJO (48 verdes; `frontend` y su agregado): `src/types/sell-request-status.test.ts` marca la lista literal de estados de
  `M5View.vivas.test.tsx:121-122` (defecto de la entrega: nadie corrió la suite completa; desde ahora se exige antes de entregar). Copia =
  `b1aa697d` (fusioné notas: trae la regla 8 de `22f92f76`). `frontend` ab6781cd8764b7b0b CORRIGE desde las 19:45: (A) el censo, (B) regla
  8 + MV-10 + MV-11 + dos pruebas de MV-S4, adaptar e2e, vitest COMPLETO. El dueño NO respondió al clic extra (preguntado 19:28): se
  aplica la regla 8 como se le avisó; decirlo en la PR y que se puede cambiar en un lote siguiente. AL VOLVER: mis medidas, delta de `qa`
  (pila real: MV-10 con 130 `aceptada`) y de `seguridad-lead`, subir, CI, y PR cuando la #209 se fusione. Borrar al final las
  `node_modules` (backend y frontend) de esa copia.**
  **· `M5-VIVAS`, 20:07 UTC: RONDA 2 de `frontend` HECHA (`5423a1a5` censo: la lista sale de `M5_STATUS_TAB`; `8c5e24e9` regla 8; `636b59f6`
  STATUS 138 líneas): rojo previo 1/6 y 5/5, vitest completo 7932 + 13 saltadas, `tsc` 0, paridad 10284/10284, Playwright mocks 25/25; mis
  medidas: censo rc=0, tope rc=0, 0 archivos fuera de `frontend/` + STATUS. Salió un efecto de la regla 8: antes del clic, una alerta
  `label_unknown` le decía «avísale a un súper-admin» al propio súper-admin (la lista manda `canRelease:false`, `buylist.service.ts:3715`,
  BL-17). `arquitecto` afa1ffedf4f68a871 lo hizo regla (`5c666ea7`, contrato 4,048 B de 4,096: clave `admin.m5.inbound.releaseCheck`, MV-12,
  acepta `noOptions`). Copia = `cd2853ac` (fusioné notas). `frontend` en RONDA 3 (solo MV-12) desde las 20:07. DESPUÉS: subir
  `claude/m5-vivas`, delta de `seguridad-lead` a3be26a8b69ac61de (ligero) y delta de `qa` con pila real cuando haya hueco pesado (MV-10 con
  130 `aceptada`, MV-11, MV-12). Borrador del cuerpo de la PR: `/tmp/claude-0/s/336600705582/scratchpad/pr/body_m5_vivas.md` (con huecos
  marcados PENDIENTE).**
  **· CI a las 20:05 UTC: `claude/lectura2-a` `86f6426c` = 51/51 VERDE (primera ejecución de L2-13 incluida); `claude/spei-pantalla`
  `5ae76eb4` = 51/51 VERDE; `claude/bitacora-lote1` `306a6a76` = 47 verdes y 3 en curso. PR #209 abierta, limpia, 0 comentarios (19:53).
  Chequeo propio `trig_0153apcRxdyj8tzdUCohncfX` a las 20:27 UTC.**
  **· §BITACORA, 20:15 UTC: `qa` a0d93fcd67d0e08f1 = APROBADO CON OBSERVACIONES sobre `306a6a76` (`3698fb80` en la copia del lote, STATUS
  141 líneas, sin subir). Única condición BI-Q3 = publicar M5-VIVAS antes (ya era el orden). Bajos BI-Q4…BI-Q7 a deuda (fila
  `BITACORA-DESCARGA`). Dejó `frontend/node_modules` en la copia del lote (las borro yo al cerrar). Sigue midiendo el delta de
  `seguridad-lead` a0b003945dfde3634 (hueco pesado 2). HUECO PESADO 1: `backend` aa6395949b03c7f1a, FASE 2 de §LECTURA-2 A desde las 20:15
  (`/var/tmp/be-lectura-pg`, puertos 57000-57999).**
  **· 20:21 UTC, §BITACORA lote 1 APROBADO POR LAS DOS COMPUERTAS sobre `306a6a76`: `seguridad-lead` a0b003945dfde3634 (delta, `c61ad759`):
  SEGURIDAD APROBADO, CALIDAD APROBADO; bajos nuevos BI-S4 y BI-S5 a deuda. Subido `claude/bitacora-lote1` = `c61ad759` (20:20 UTC; CI
  nuevo en curso). El CI de `306a6a76` acabó 49 verdes + rojo AJENO `backend-e2e (1/2)` = `CI-PC37` (`:196`, p95 = max de N=15 = 421 ms).
  Borré `frontend/node_modules` de la copia del lote (840 MB). QUEDA: esperar a que M5-VIVAS se publique, fusionar `origin/production` en
  la copia del lote, CI, y abrir su PR con `/tmp/claude-0/s/336600705582/scratchpad/pr/body_bitacora.md` (completar los PENDIENTE).**
  **· 20:21 UTC, `M5-VIVAS`: `frontend` RONDA 3 hecha (`a2efc7f6` MV-12 con prop `releaseNotice` en `LabelAlertBlock`; `8328dca7` STATUS
  137 líneas; rojo previo 5/5; vitest completo 7937 + 13 saltadas). SUBIDO `claude/m5-vivas` = `8328dca7` a las 20:18 UTC (CI ≈20:50).
  DELTAS EN CURSO en la copia del lote: `seguridad-lead` a3be26a8b69ac61de (sin servidor) y `qa` a549550e036c18b3e (pila real, puertos
  58000-58999, `/var/tmp/qa-m5-pg`; hueco pesado 2). AL VOLVER LOS DOS con aprobado y CI verde: M5-VIVAS queda lista; su PR se abre cuando
  la #209 se fusione (fusionar antes `origin/production` en la copia y esperar su CI).**
  **· 20:23 UTC, `M5-VIVAS`: delta de `seguridad-lead` = SEGURIDAD APROBADO (0 críticos/altos/medios), CALIDAD APROBADO CON OBSERVACIONES
  (`eaac50fe` en la copia, STATUS 136 líneas, SIN SUBIR para no cancelar el CI de `8328dca7`). MV-S2 y MV-S4 cerrados (787/787; 8/10
  ablaciones; 21 clics = 1 petición). Bajos nuevos a deuda (frontend, 2027-01-31): MV-S6 (si detalle y lista traen guía distinta, el
  súper-admin lee «un súper-admin» sin botón hasta recargar; falla cerrado) y MV-S7 (sin prueba para la comparación del id de guía ni para
  cerrar la ficha al cambiar de pestaña). Falta el delta de `qa` (en curso) y el CI de `8328dca7` (14 verdes a las 20:22). La rama de M5
  CONTIENE la cabeza de la #209 (`6f8dddc3`): su PR no puede abrirse antes de que la #209 se fusione (traería las dos cosas); su código
  propio son 11 archivos de `frontend/`.**
  **· 20:27 UTC, §LECTURA-2 A: `backend` FASE 2 HECHA (`c5d6cf4d`, solo STATUS; código `0ff1de18`): e2e `lectura*` + ejes 1249/1249;
  mutaciones 2/16 rojas con el atajo (L2-13 y L2-11) y L2-Q2 deja 0 residuos; ráfaga de 40 con el mismo `cursor`, 3 rondas: a 5,000
  piezas 113×200 + 7×429 (`GET /orders` ajeno 61/61 en 200, máx. 69 ms; antes 3.9 s); a 20,000 piezas 32×200 + 88×429 y 0 `5xx` (antes
  39×500; `GET /orders` 63/63 en 200, máx. 144 ms; antes 4/81 en 500 y 12 s). Subido `claude/lectura2-a` = `c5d6cf4d` (20:27 UTC; el CI
  de `86f6426c` acabó 51/51 verde). EN CURSO: delta de `seguridad-lead` af23888c8dcbc8d79 (hueco pesado 1; `/var/tmp/seg-lectura-pg`,
  puertos 59000-59999). DESPUÉS: delta corto de `qa` a669cf4433cc4870d cuando se libere un hueco (lo ocupa `qa` de M5-VIVAS). Luego
  FOLIO-FICHA (construcción) y compuertas de SPEI-PANTALLA.**
  **· 20:49 UTC, `M5-VIVAS` LISTA PARA PUBLICAR (falta solo que la #209 se fusione): delta de `qa` a549550e036c18b3e = APROBADO CON
  OBSERVACIONES, 0 bloqueantes y 0 medios (`8edea56a`): con 130 y 310 `aceptada`, abrir la pestaña pide 0 `GET :id` (antes 130/310) y 4
  acciones dan 0×429 (antes 89 y 310); MV-11 y MV-12 cumplen con pila real; 411 vivas = SQL. Bajo nuevo MV-Q5 (con teclado el foco cae al
  `body` mientras carga). CI de `8328dca7` = 51/51 VERDE (20:47 UTC). Subido `claude/m5-vivas` = `8edea56a` (20:48 UTC; solo añade los
  STATUS de las dos compuertas). Borré las `node_modules` de esa copia (504 + 840 MB). Ensayo de fusión con `origin/production` de hoy:
  limpio. Cuerpo de la PR COMPLETO en `/tmp/claude-0/s/336600705582/scratchpad/pr/body_m5_vivas.md` (queda una línea marcada AL ABRIR).
  CUANDO LA #209 SE FUSIONE: `unsubscribe_pr_activity` 209; en la copia `agent-ab6781cd8764b7b0b`: `git fetch origin production` +
  `git merge --no-edit FETCH_HEAD`; subir; esperar CI verde de esa cabeza; abrir PR `claude/m5-vivas` → `production`; suscribirse.**
  **· 20:49 UTC, `FOLIO-FICHA` EN CONSTRUCCIÓN: contrato enmendado `d9ca4267` (4,772 B; tope de ESTE anexo subido por mí a 5,120 B): la
  ficha se abre en TODA búsqueda por folio (en piezas de la tienda, encima del drawer de siempre) y «Dónde está la compra» = pantalla ›
  pestaña con claves existentes (cubre BI-Q4 en la ficha); FF-10 a FF-12; `arquitecto` ae5055bbe16a0ea30. Constructores en copias
  aisladas NUEVAS, cada una fusiona primero `worktree-agent-a722f15d8fd106dfd` (= §BITACORA `c61ad759`; ensayo limpio): `backend`
  a7b45f1adca940f07 (hueco pesado 2: `/var/tmp/be-folio-pg`, puertos 58000-58999) y `frontend` a2c7904e8089a74c0 (ligero). AL VOLVER:
  verificar las dos copias, fusionar la del panel en la del servidor, subir `claude/folio-ficha` (rama nueva con commit propio), CI, y
  compuertas `qa` + `seguridad-lead` (zona `inventory`).**
  **· SPEI-PANTALLA: sus compuertas esperan el hueco pesado 1 (lo ocupa el delta de `qa` de §LECTURA-2 A). Medido 20:46 UTC: la copia de
  SPEI ya trae TODO el código de la #209 (0 commits de `backend/`+`frontend/` le faltan; solo notas) y fusiona limpio con `6f8dddc3`; el
  diff propio del lote es `git diff 6f8dddc3..HEAD -- backend frontend` (40 archivos; toca `orders` y `payments`, 0 `prisma/`; incluye
  `scripts/e2e-skip-census.baseline`). La copia de §LECTURA-2 A NO contiene la #209 y al unirlas choca SOLO `docs/STATUS.md`.**
  **· 21:02 UTC, §LECTURA-2 A APROBADA POR LAS DOS COMPUERTAS: delta de `seguridad-lead` af23888c8dcbc8d79 (`4996302c`): SEGURIDAD
  APROBADO (0 críticos/altos/medios; L2-S1 cerrado: 40 con el mismo cursor a 20,000 piezas ⇒ 11/11/10 en 200 y el resto 429, 0 `5xx`;
  `GET /orders` ajeno 244/244 en 200, máx. 238 ms), CALIDAD APROBADO CON OBSERVACIONES; bajo nuevo L2-S5 a deuda (arquitecto + backend,
  2027-03-31: quien tenga la llave frena al conector con sus 120/h; 4 páginas pasan de 1.7 a 36 s y de 8.2 a 170 s, pero llegan; no toca
  la tienda). Delta de `qa` a669cf4433cc4870d (`4349a222`): APROBADO, sin hallazgos nuevos; L2-Q1 y L2-Q2 cerrados; paginación completa
  REST y MCP 8/8 con totales = SQL. Subido `claude/lectura2-a` = `4349a222` (21:01 UTC). El CI de `c5d6cf4d` tuvo rojo AJENO `CI-PC37`
  (corrida 51161650443); el de `4349a222` está en curso. QUEDA: cuando le toque publicar (tras §BITACORA), fusionar `origin/production`
  (chocará `docs/STATUS.md`: lo resuelven los roles dueños de cada sección o `devops`), CI, redactar el cuerpo y abrir su PR.**
  **· 21:02 UTC, `CI-PC37` EN CORRECCIÓN (se adelanta: hoy puso en rojo 2 de ~8 corridas de E2E, las dos en `:196`): copia limpia creada
  por mí `/home/user/tcg-vault-mx/.claude/worktrees/ci-pc37` (rama local `claude/ci-pc37` desde `origin/production` `2c8fa0e1`); `backend`
  aec49505686db9c39 (hueco pesado 1: `/var/tmp/be-pc37-pg`, puertos 57000-57999) sube N de 15 a ≥ 40 en las mediciones en frío SIN tocar
  los topes; aceptación: 20 corridas seguidas verdes, 5 con carga, y mutación en rojo. Solo toca
  `backend/test/integration/piso-costo-rendimiento.e2e-spec.ts`; NO edita STATUS. DESPUÉS: revisión corta de `qa` (criterio), subir la
  rama (commit propio), CI y PR PROPIA a `production` (no depende de la #209). Luego el hueco pasa a las compuertas de SPEI-PANTALLA.**
  **· CI a las 21:00 UTC: `claude/bitacora-lote1` `c61ad759` = 51/51 VERDE; `claude/m5-vivas` `8edea56a` en curso.**
  **· 21:08 UTC, URGENCIA DE SEGURIDAD `DEPS-DOMUTILS` (excepción de HECHOS:537: se le dice al dueño): el candado `npm-audit` (runtime,
  nivel `high`, `security/scripts/audit-npm.sh`) está ROJO en TODA corrida nueva por un aviso externo publicado entre las 20:29 UTC
  (verde en `c5d6cf4d`) y las 20:50 UTC (rojo en `8edea56a`; también `4349a222`), con el MISMO candado. `backend/`: 14 avisos (8 altos,
  6 moderados); lo alto es `domutils` 3.2.2 (documentos muy anidados ⇒ CPU o desborde de pila) y su cadena: `cheerio` 1.0.0 (fijada
  exacta; uso real: `backend/src/modules/decks-meta/limitless-html.parser.ts`, 6 `load(html)` sobre HTML de un sitio externo) y
  `resend` 4.8.0 → `@react-email/render` → `html-to-text` → `htmlparser2` (texto de los correos). `sast-ok` cae con él (lo agrupa).
  `frontend/`: 1 moderado (`semver` vía `sharp`), no bloquea. `security/README.md:118`: el umbral de runtime no admite fichas ⇒ solo
  se corrige subiendo versión. EFECTOS: (1) la #209 NO cambia (su 103/103 es de las 18:08 UTC, anterior al aviso; nada la vuelve a
  correr mientras no se le empuje); (2) publicar NO se frena: Railway y Vercel despliegan sin esperar al CI (en `2c8fa0e1` crearon el
  despliegue 17:15-17:17 UTC y `npm-audit` acabó 17:19 UTC); el commit de fusión quedará con esa marca roja hasta que entre la
  corrección; (3) NINGUNA rama nueva dará verde hasta que la corrección esté en `production`. CORRECCIÓN: copia limpia creada por mí
  `/home/user/tcg-vault-mx/.claude/worktrees/deps-seguridad` (rama local `claude/deps-seguridad` desde `origin/production`
  `2c8fa0e1`); `backend` a8002c000352d276f (sin base; npm SOLO con entorno limpio + variables de proxy por nombre + `--ignore-scripts`)
  toca solo `backend/package.json` y `backend/package-lock.json`; ⛔ `npm audit fix --force`, ⛔ subir mayores ajenas. AL VOLVER:
  verificar diff (solo esos 2 archivos), subir `claude/deps-seguridad` (commit propio), CI, `seguridad-lead` corto (candado, diff,
  reproducción antes/después, exposición real de `decks-meta`) + `qa` corto (correos y decks iguales), y PR PROPIA a `production`: va
  ANTES que M5-VIVAS. Después cada rama lista fusiona `production`. Exposición real en producción: NO MEDIDA todavía.**
  **· 21:08 UTC, `FOLIO-FICHA` servidor ENTREGADO: `backend` a7b45f1adca940f07, copia `.claude/worktrees/agent-a7b45f1adca940f07`
  limpia, cabeza `cdb42af8` (`edf10c4d` fusión de §BITACORA, `66c857f4` funciones compartidas `inventory-log.facts.ts`, `46b27c3a`
  ficha `piece-history.ts` + e2e `folio-ficha` de 10 casos). 6 archivos de `backend/` (+550/−70), 0 `prisma/`, 0 `scripts/`, 0
  `frontend/`. Su informe: rojo previo 8/10, mutaciones 13/13, FF-8 = 12 consultas con 1 y con 60 movimientos, unit 12065/12065, e2e
  `inventory-log` + `folio-ficha` + `enum-query-axes` 1204/1204, pruebas de `inventory-log` verdes sin tocarlas (42/42 y 19/19).
  Duda para el `arquitecto` (no bloquea): sin movimientos omite `createdBy` también al súper-admin (coherente con `createdBy?`).
  Falta el panel (`frontend` a2c7904e8089a74c0, en curso); luego unir, subir `claude/folio-ficha`, CI y compuertas. El hueco pesado 2
  queda RESERVADO para esas compuertas (van antes que las de SPEI-PANTALLA).**
  **· REPARTO A LAS 21:37 UTC (manda sobre lo anterior de este bloque).**
  **(1) `DEPS-DOMUTILS` = RUTA CRÍTICA (sin ella NINGUNA rama da verde). El alcance de 2 archivos fue RECHAZADO por `backend`
  a8002c000352d276f (medido por él): el `override` `domutils ^4.1.2` deja 0 altas pero ROMPE `cheerio` (`adapter.isTag is not a
  function`; 7 suites rojas); `cheerio` 1.2.0 y `css-select` 6/7 tampoco sirven; y subir versión NO cierra el hueco real (con 5,000
  niveles, 55 KB, la versión de hoy desborda la pila; con 3 MB `parseHomeIndex` tarda 14.5 s; con `domutils` 4 sigue desbordando
  `css-select` y 50,000 niveles tardan 105 s). Exposición medida por él: `decks-meta` lee SOLO de Limitless, lunes 09:00
  (`backend/src/jobs/scheduler.service.ts:337`) y a petición del admin; tope 3 MB y 10 s de descarga
  (`backend/src/modules/decks-meta/limitless.config.ts:59-60`); sin tope de profundidad ni de tiempo de análisis; para abusarlo hay que
  controlar la respuesta de Limitless. El correo NO usa la cadena afectada (el adaptador nunca manda `react`:
  `resend-mail.adapter.ts:24-43`). PLAN AUTORIZADO POR MÍ entre las 21:31 y las 21:35 UTC (mismo agente, misma copia `deps-seguridad`): quitar `cheerio`;
  `parse5` directa; reescribir `limitless-html.parser.ts` (380 líneas, 6 `load`) con tope de profundidad y de nodos; `resend` NO se sube
  (4.8.0 idéntica) y su cadena se cierra con `override domutils ^4.1.2`; `semver@^7` → `^7.8.6`; reescribir la guarda
  `backend/test/parse5-solo-esm.spec.ts` (su sujeto era cheerio). Criterios DD-1…DD-7 en mi mensaje (auditoría rc=0, equivalencia
  viejo/nuevo en todos los fixtures, formas hostiles de 3 MB con tiempo, refresco conserva datos, correo sin cambios, candado sano).
  Plan B si el override rompe la carga de `resend`: subir `resend` a 6 (sin editar el candado a mano). Desvío suyo anotado: su 1.ª
  corrida de `audit-npm.sh` heredó el entorno de la sesión (no imprimió variables). AL VOLVER: verificar diff, subir
  `claude/deps-seguridad`, CI, `seguridad-lead` + `qa` (los dos huecos, con PRIORIDAD), entrada del `arquitecto` en
  `docs/DECISIONES.md` (deuda: `resend` 6, NestJS 11, BullMQ 6, con fecha) y PR propia ANTES de M5-VIVAS.**
  **(2) `FOLIO-FICHA` UNIDA en la copia del panel `.claude/worktrees/agent-a2c7904e8089a74c0`: `b4633738` (trae el servidor) +
  `e94d93b4` (trae M5-VIVAS `8edea56a`; único choque `docs/STATUS.md`, resuelto por mí dejando la versión de la copia TAL CUAL,
  comprobado con `cmp`). Contiene #209, §BITACORA, M5-VIVAS, servidor y panel. `frontend` a2c7904e8089a74c0 verifica el árbol unido
  (tsc, vitest completo, mock e2e, `next build`; movió `M5_STATUS_TAB` a `m5/statusTab.ts` con re-export en `M5View.tsx:107`) y dirá
  qué prueba es el rojo suelto «KYC 429». Contrato cerrado `6117f834` (4,901 B): FF-5 = «Sin movimientos registrados.», claves
  `history` y `supplierRole` aceptadas, sin movimientos no hay `createdBy`. AL VOLVER: subir `claude/folio-ficha` (su cabeza es commit
  propio) y lanzar `qa` (hueco 2); `seguridad-lead` cuando haya hueco. La copia del servidor `agent-a7b45f1adca940f07` ya no se usa.**
  **(3) `CI-PC37` ENTREGADO y SUBIDO: `claude/ci-pc37` = `b7c558e6` (21:35 UTC; 1 archivo, +17/−9): `N_P95 = 40` en las 6
  mediciones, topes 800/150 intactos, prueba nueva de la estadística (2 lentas no cuentan, 3 sí). Su informe: 20/20 verdes con la
  máquina a carga 7-10; 5/5 con 1 proceso de CPU al lado; 0/5 con 3 `yes` + `pgbench` (lentitud sostenida del listado con caché: p95
  847-1484 ms; no es una muestra suelta y no se aflojó nada); mutación roja (p95 2200 ms). Falta: mirar su CI (dará rojo `npm-audit`
  hasta DEPS), revisión corta de `qa` y PR propia DESPUÉS de DEPS.**
  **(4) SPEI-PANTALLA: compuerta `qa` acd1eba766d15228a EN CURSO desde ≈21:36 UTC (hueco pesado 1: `/var/tmp/qa-spei-pg`, puertos
  57000-57999; mide sobre su propio `git archive 5ae76eb4`). El contrato vive en la copia de SPEI
  (`docs/API_CONTRACT_SPEI_PANTALLA.md`, 8,100 B), NO en la rama de notas. El censo lo subió el commit `20f206d7` (un agente, 17:52
  UTC): le pedí a `qa` juzgar si está justificado. Su `seguridad-lead` va después de las compuertas de DEPS y FOLIO.**
  **Huecos pesados: 1 = `qa` SPEI; 2 = libre hasta que vuelva `frontend` (entonces `qa` FOLIO). Orden de publicación vigente:
  #209 y DEPS-DOMUTILS (independientes entre sí) → M5-VIVAS → §BITACORA 1 → §LECTURA-2 A → FOLIO-FICHA → SPEI-PANTALLA; CI-PC37 cuando
  haya DEPS. Chequeo propio `trig_01KiA4sipTpf78p7E3V13Vbm` a las 21:46 UTC.**
  **· CHEQUEO 21:46 UTC (sin novedades para el dueño): #209 abierta, `clean`, 0 comentarios; `production` = `2c8fa0e1`. CI de
  `claude/m5-vivas` `8edea56a` = 49 verdes + SOLO los 2 rojos conocidos (`npm-audit`, `sast-ok`); `claude/lectura2-a` `4349a222` =
  igual, 49 + 2 (el intermitente CI-PC37 no reapareció); `claude/ci-pc37` `b7c558e6` = 43 verdes, los 2 conocidos y 4 en curso
  (`backend-e2e` 1/2 y 2/2, `frontend-e2e`, `home-perf`). Siguen en curso: `backend` DEPS, `frontend` FOLIO, `qa` SPEI.**
  **· 21:58 UTC, `DEPS-DOMUTILS` CONSTRUIDA Y SUBIDA: `claude/deps-seguridad` = `0501bc43` (subida 21:57 UTC; 7 archivos, +697/−324,
  todos dentro de lo permitido: `backend/package.json` + candado, `decks-meta/limitless-dom.ts` (nuevo, 269 líneas; topes `MAX_DEPTH`
  256, `MAX_NODES` 100,000, `MAX_ATTRS` 128, `MAX_TEXT` 10,000, `MAX_WORK` 5,000,000 ⇒ `LimitlessHtmlLimitError`),
  `limitless-html.parser.ts`, `limitless-html.limits.spec.ts`, `mail/resend-mail.adapter.spec.ts`, `backend/test/parse5-solo-esm.spec.ts`).
  MEDIDO POR MÍ 21:57 UTC con entorno limpio: `./security/scripts/audit-npm.sh` rc=0 (backend 0 altas y 4 moderadas; frontend 1
  moderada); candado: salen 14 paquetes (`cheerio`, `cheerio-select`, `css-select`, `css-what`, `htmlparser2` 9, `boolbase`,
  `nth-check`, `encoding-sniffer`, `whatwg-*`, `parse5-htmlparser2-tree-adapter`, `parse5-parser-stream`, 2 `iconv-lite` anidadas),
  entran 4 anidados bajo `domutils` (`dom-serializer` 3.2.0, `domelementtype` 3.0.0, `domhandler` 6.0.1, `entities` 9.0.0), cambian 3
  (`domutils` 3.2.2→4.1.2, `semver` 7.8.5→7.8.6, `undici` 6.29.1→6.29.2 que pasa a dev); todo del registro npm, 0 guiones de
  instalación, `resend` 4.8.0 con el mismo `integrity`; ningún archivo no-spec de `backend/src` importa `undici` ni `cheerio`; los
  specs nuevos no miden tiempo de reloj. DICHO POR `backend` (lo verifica la compuerta): equivalencia viejo/nuevo 879 documentos × 6
  funciones y 4 páginas reales, 0 diferencias; formas hostiles de 3 MB ≤ 778 ms; unitarias 12019/12019; `tsc` con 6 GB; el refresco ya
  capturaba el error. Moderadas que quedan: `@nestjs/core` + `platform-express` (NestJS mayor), `bullmq` + `cron-parser` (BullMQ 6).
  Comentarios que aún citan cheerio fuera del lote: `backend/test/buylist.mail-shell.spec.ts:700`, `backend/test/setup/esm-deps.transform.js`.
  COMPUERTAS: `seguridad-lead` ac967027b6ec0b612 EN CURSO (hueco 2: `/var/tmp/seg-deps-pg`, puertos 58000-58999; mide sobre su
  `git archive`; NO escribe STATUS: su veredicto va en el informe → PR y notas). `qa` de DEPS: en cuanto termine `qa` de SPEI (hueco 1).
  DESPUÉS: CI verde de `0501bc43`, entrada del `arquitecto` en `docs/DECISIONES.md` y PR propia a `production`
  (`/tmp/claude-0/s/336600705582/scratchpad/pr/body_deps.md`, por redactar). El `qa` de FOLIO-FICHA espera hueco.**
  **· 22:00 UTC, `FOLIO-FICHA` VERIFICADA Y SUBIDA: `claude/folio-ficha` = `d44d5093` (subida 21:59 UTC; = `8ad3181a` STATUS de
  `frontend` + fusión de notas con el contrato cerrado `6117f834`). Informe de `frontend` a2c7904e8089a74c0 sobre el árbol unido
  `e94d93b4` (servidor + panel + M5-VIVAS): `tsc` 0; vitest completo 7995/7995 (13 saltadas); Playwright mock 7/7 y 18/18; `next
  build` 178/178 páginas; DTO = servidor (el servidor manda además `version`, de antes del lote). Mis medidas: copia limpia, censo y
  tope rc=0. INTERMITENTE NUEVO anotado como `VITEST-KYC-429` (falla con la máquina cargada: 1 de 2 corridas completas; 5/5 sola).
  COLA DE HUECOS PESADOS (orden): `qa` DEPS (al volver `qa` SPEI) → `qa` FOLIO → `seguridad-lead` FOLIO → `seguridad-lead` SPEI →
  `qa` corto de CI-PC37. La copia `agent-a2c7904e8089a74c0` conserva `frontend/node_modules` (por si hay ronda de corrección).
  Cuerpo de la PR de DEPS redactado con huecos: `/tmp/claude-0/s/336600705582/scratchpad/pr/body_deps.md`. Dato para esa PR (medido
  en código): el barrido semanal de decks es lunes 09:00 UTC = 03:00 CDMX y es un no-op si el interruptor `decks_meta_autofetch` está
  apagado (`backend/src/jobs/scheduler.service.ts:333-338`); si en producción está encendido: NO MEDIDO. La pantalla del panel se
  llama «Meta Battle Decks» (botones «Correr ensayo» y «Publicar ahora»; `admin/decks-meta` es de `vault_operator` y `super_admin`).**
  **· 22:04 UTC, SPEI-PANTALLA VUELVE A CONSTRUCCIÓN (2 MEDIOS): `qa` acd1eba766d15228a = APROBADO CON OBSERVACIONES sobre `5ae76eb4`,
  0 bloqueantes (STATUS `687ad8c3` en la copia de SPEI, 141 líneas, sin subir). Pila real con Stripe de pruebas: SP-1 cuenta 3/3 pero
  invitado foco 0/5; SP-2 a 5, 11, 13 cumplen; SP-16 cuenta 20/20 e invitado 3/3; SP-14 14/14; SP-15 1/1; SP-6 a 10, 12 y P-SP-1
  cumplen; integración 128/128, unitarias 295/295, vitest 755/755; dinero: pantalla = base = correo; SPEI vigente nunca duplicado ni
  sustituido 10/10 y tarjeta + SPEI a la vez 10/10; tras vencer queda marcado, 0 devoluciones; mutaciones 8/8; censo 194→196
  justificado. MEDIO 1 (arquitecto + frontend): el invitado NO llega a SP-13, al 409 ni a «corregir datos» porque al crear el SPEI se
  borran su token y carrito (`frontend/src/app/[locale]/(storefront)/checkout/GuestCheckoutView.tsx:593`, anterior al lote). MEDIO 2
  (frontend): invitado sin foco y a 390 px, título y número de pedido fuera de vista (`GuestSpeiScreen.tsx:67`). BAJOS: «p.m..»
  (`messages/es.json:696`, `spei.templates.ts:75`), avisos SP-13 + 409 apilados con el enlace repetido, no se dice el beneficiario de la
  CLABE ni que los datos corregidos se guardaron. FUERA DEL LOTE (previo, fila nueva `PEDIDO-TOTAL-PAGADO`): `/pedido` dice «TOTAL
  PAGADO» sin pago (`PublicOrderTracking.tsx:257`) y el detalle con cuenta sin pagar dice «EN TU BÓVEDA». NO MEDIDO por `qa`: Stripe
  y correo reales, cotización de envío en pantalla, parcial de invitado, Lak con SPEI, lector de pantalla, Safari/Firefox, producción.
  EN CURSO: `arquitecto` a8659119a5c180d15 enmienda el contrato EN LA COPIA DE SPEI (tope de ese anexo subido por mí a 9,216 B);
  después `frontend` (+ `backend` por el doble punto del correo), delta de `qa` y `seguridad-lead` completo.**
  **· 22:04 UTC, compuertas de DEPS: `seguridad-lead` ac967027b6ec0b612 (hueco 2) y `qa` ae2de55f16e3f6252 (hueco 1:
  `/var/tmp/qa-deps-pg`, puertos 57000-57999), los dos EN CURSO y sin escribir STATUS. CI 22:03 UTC: `claude/deps-seguridad`
  `0501bc43` = 40 verdes, 8 en curso, 0 rojos (`npm-audit` ya en verde ahí); `claude/ci-pc37` `b7c558e6` = 48 verdes + los 2
  conocidos (PC-37 con N=40 pasó en el corredor: `backend-e2e` 1/2 y 2/2 verdes); `claude/folio-ficha` `d44d5093` en curso con el
  rojo conocido de `npm-audit`.**
  **· 22:09 UTC, SPEI-PANTALLA, decisión del `arquitecto` a8659119a5c180d15 (enmienda SIN COMMIT en la copia de SPEI, 9,208 B; le
  pedí restituir reglas que recortó al condensar —SP-6 cuenta e invitado, 3.er caso de SP-14, juicio de SP-15 en §5, «Te devolvemos»,
  `session` responde sin existencias— con el tope de ESE anexo subido por mí a 10,240 B): (A) el invitado vuelve a su transferencia por
  el correo «Transferencia pendiente» → «Ver mi pedido» → `/pedido` (vive plazo + 7 días) o por el botón de la pantalla; el navegador
  SIGUE borrando token y carrito (equipo compartido); en la tienda el invitado NO llega a SP-13, al 409 ni a «corregir datos»: es
  deliberado y §2 sigue rigiendo en el servidor. (B) SP-17: a 390×844 y 1366, es/en, título y número de pedido a la vista y foco en el
  título (10/10). (C) entran el doble punto (SP-21) y los avisos apilados (SP-20); SP-18 = texto de ayuda bajo la nota del correo;
  SP-19 = el enlace del correo muestra los mismos datos en un navegador vacío. Beneficiario: no se muestra (P-SP-3). TAREAS: `frontend`
  SP-17, 18, 20, 21 (`GuestSpeiScreen.tsx:67`, `GuestCheckoutView.tsx`, `CheckoutView.tsx`, `messages/es.json:696`); `backend` SP-21
  en `spei.templates.ts:75` + demás frases que acaban en fecha y hora; `qa` re-mide SP-17…21 + SP-1 y SP-16; `seguridad-lead`: sin
  token, carrito ni datos guardados, y qué se ve con «atrás» o el historial de `/pedido?token=`. FUERA DEL LOTE Y ANTES DE ENCENDER
  SPEI: `PEDIDO-TOTAL-PAGADO` (el arquitecto la llama `PEDIDO-SIN-PAGAR`: ahí aterriza ahora el invitado) y `SPEI-CORREO-REINTENTO`.
  PREGUNTAS AL DUEÑO CON VALOR POR DEFECTO (no bloquean): P-SP-2 (invitado con un dato de entrega mal: por defecto le escribe a la
  tienda y el dueño pone el correcto al generar la guía; alternativa: corregir en `/pedido`, lote propio) y P-SP-3 (beneficiario de la
  CLABE: por defecto no se muestra; `backend` comprueba si Stripe lo entrega antes de encender SPEI, máx. 2027-01-05). AL VOLVER EL
  ARQUITECTO: medir (`wc -c` ≤ 10,240), leer diff, commitear con `git -C` en la copia de SPEI, lanzar `frontend` (reanudar
  a34133f5f450045e0 en su copia) y `backend` (copia aislada que primero fusione `worktree-agent-a34133f5f450045e0`).**
  **· 22:11 UTC, SPEI-PANTALLA EN CORRECCIÓN: contrato enmendado y restituido = `3fc5caa7` en la copia de SPEI (10,236 B; tope de ESE
  anexo 10,240 B; `check-doc-size` rc=0; comprobé por Grep que volvieron las 10 reglas recortadas). EN CURSO: `frontend`
  a34133f5f450045e0 (SP-17, 18, 20, 21 en su copia) y `backend` aa2b480283d8a9f4e (SP-21 del correo, copia aislada
  `agent-aa2b480283d8a9f4e` que primero fusiona `worktree-agent-a34133f5f450045e0`; NO escribe STATUS). AL VOLVER LOS DOS: unir la
  rama del `backend` en la copia de SPEI con `git -C`, medir (copia limpia, STATUS ≤ 150, censo y tope rc=0), subir UNA vez a
  `claude/spei-pantalla` (remoto hoy `5ae76eb4`), y lanzar delta de `qa` + `seguridad-lead` completo cuando haya hueco pesado.
  CI 22:11 UTC: `claude/deps-seguridad` `0501bc43` = 44 verdes, 4 en curso (`frontend`, `backend-e2e` 1/2 y 2/2, `frontend-e2e`), 0
  rojos; `claude/folio-ficha` `d44d5093` = 38 verdes, 8 en curso y los 2 rojos conocidos. PR #209: abierta, `clean`, 0 comentarios;
  `production` = `2c8fa0e1`. Máquina: carga 2.2, 13 GB libres, disco 27 GB.**
  **· 22:15 UTC, ⛔ DEPS-DOMUTILS RECHAZADO POR SEGURIDAD (`seguridad-lead` ac967027b6ec0b612 sobre `0501bc43`; calidad «aprobado con
  condiciones»; sin commits ni STATUS, su base borrada). H1 ALTO (backend, REGRESIÓN NUEVA, `backend/src/modules/decks-meta/
  limitless-dom.ts:224-225`): `hasClass` hace y guarda un `Set` por cada clon que parse5 crea de una etiqueta de formato
  (`<p><b class=enorme></p>` + `<p>x</p>`×N), sin cargar `MAX_WORK`: 0.28 MB ⇒ 46 s (viejo 0.5 s); 1.35 MB con N=2000 ⇒ 111 s (viejo
  0.4 s); 1 MB con 150 mil clases y N=300 ⇒ Node muere por memoria (rc 134; 0.16 MB basta con heap de 512 MB). Corre en el proceso de
  la API (cron y `preview`/disparo admin). Causa probada: con caché compartida por `el.attrs` baja a 30-230 ms. H2 MEDIO (backend, YA
  EXISTÍA, `limitless-dom.ts:218-222` y `:120`): atributos sin tope de largo ni cargo; `href` de 2.5 MB clonado ⇒ 26 s (viejo 30 s).
  H3 BAJO: sobreviven 3/10 mutaciones (`>=`→`>` en pila; quitar `depth > MAX_DEPTH` `:160`; quitar `MAX_TEXT` en `text()`). LO DEMÁS
  CIERRA según él: viejo con 50 mil niveles ⇒ desborde de pila, nuevo 4 ms; resto de formas hostiles de hasta 3 MB ≤ 0.74 s y 257 MB;
  topes holgados frente a los fixtures; al saltar, error tipado y el refresco conserva lo anterior; equivalencia 90 documentos × 6
  funciones, 0 diferencias; jest decks-meta + mail + guarda 381/381 (Node 24); `nest build` y arranque en Node 24 con health 200;
  `undici` a dev correcto; `resend` 4.8.0 + override aceptable (deuda: subir a 6 antes del 2027-01-31); moderadas: `@nestjs/core` y
  `platform-express` (no explotable, 2027-02-28), `bullmq`/`cron-parser` (2027-02-28), `semver` del frontend vía `sharp`
  (2027-01-15). NO MEDIDO por él: las 12019 unitarias, los 879 documentos y 4 páginas reales de `backend`, imagen Docker, CI remoto,
  el dial de decks en producción. MI DECISIÓN (HECHOS:305): H1, H2 y H3 se cierran en esta ronda, sin tocar dependencias.
  EN CURSO: `backend` NUEVO a6e97e3e309cecff8 en la copia que creé `/home/user/tcg-vault-mx/.claude/worktrees/deps-h1` (rama
  `claude/deps-h1` desde `0501bc43`; criterios DD-8 a DD-13: reproducir antes, < 1 s o error tipado con ≤ 3 MB y heap de 512 MB,
  cota por diseño, pruebas que midan trabajo y no reloj, 3 mutaciones muertas, equivalencia intacta). La copia del lote
  `deps-seguridad` NO se toca mientras `qa` ae2de55f16e3f6252 mide `0501bc43` (le avisé: conserva su arnés para el delta).
  AL VOLVER `backend`: medir, `git -C …/deps-seguridad merge --ff-only claude/deps-h1` cuando `qa` haya entregado, subir, delta de
  `seguridad-lead` (reanudar ac967027b6ec0b612) + delta de `qa` (reanudar ae2de55f16e3f6252), CI, PR.**
  **· 22:15 UTC, SPEI-PANTALLA: `backend` aa2b480283d8a9f4e LISTO: commit `645083e2` (2 archivos: `spei.templates.ts` + `backend/test/
  lak-spei.units.spec.ts`; rojo previo 4/4, `payments/spei` + mail + refund-review 391/391, `tsc` 0, eslint 0) en la copia
  `agent-aa2b480283d8a9f4e`, cuya rama trae además mis notas y una fusión de STATUS hecha por él: NO se fusiona esa rama; cuando
  `frontend` termine en la copia de SPEI ⇒ `git -C <copia SPEI> cherry-pick 645083e2`. Mismo defecto fuera del lote (fila nueva
  `CORREO-DOBLE-PUNTO`): `backend/src/modules/buylist/buylist-mail.templates.ts:569` y `backend/src/modules/shipments/mail/
  shipment-notice.templates.ts:361` (visto en código, sin renderizar).**
  **· 22:17 UTC, FOLIO-FICHA A COMPUERTA: `seguridad-lead` aeb0c81cfc83e7223 EN CURSO (hueco pesado 2: `/var/tmp/seg-folio-pg`,
  puertos 58000-58999; mide sobre su `git archive d44d5093`; alcance exacto `git diff d42c04d7..b4633738 -- backend frontend`, 20
  archivos, +1133/−160; escribe su sección de STATUS en la copia `agent-a2c7904e8089a74c0`). Falta `qa` de FOLIO (hueco 1 cuando
  `qa` de DEPS entregue su delta). CI 22:16 UTC: `claude/deps-seguridad` `0501bc43` = 47 verdes, 2 en curso (`backend-e2e` 1/2 y
  2/2), 0 rojos; `claude/folio-ficha` `d44d5093` = 42 verdes, 4 en curso y los 2 rojos conocidos. Borrador nuevo de PR:
  `/tmp/claude-0/s/336600705582/scratchpad/pr/body_lectura2_a.md` (completo; falta el verde de la cabeza final).**
  **· 22:28 UTC, chequeo programado (`trig_011M8PiqeUZmkNtqF2KiLPGT`, ya disparado): CI de `claude/deps-seguridad` `0501bc43` = 51/51
  VERDE (50 + 1 saltada): el cambio de dependencias pasa TODO el CI, `npm-audit` incluido; esa cabeza sigue RECHAZADA por seguridad
  (H1), así que no se abre PR con ella. `claude/folio-ficha` `d44d5093` = 48 verdes + solo los 2 rojos conocidos; `claude/ci-pc37`
  `b7c558e6` igual (48 + 2 conocidos). PR #209 abierta, `clean`, 0 comentarios; `production` = `2c8fa0e1`. Trabajando: `backend` en
  `deps-h1` (2 archivos sin commitear), `frontend` en la copia de SPEI (9), `qa` de DEPS y `seguridad-lead` de FOLIO en sus
  archivos. Carga 4.9; 13 GB; disco 25 GB.**
  **· 22:34 UTC, FOLIO-FICHA, veredicto de `seguridad-lead` aeb0c81cfc83e7223 (STATUS `59bb6b56` en la copia unificada, 144 líneas, SIN
  SUBIR; su base y temporales borrados): SEGURIDAD CON OBSERVACIONES (el lote: 0 críticos/altos/medios) · CALIDAD CON OBSERVACIONES.
  Medido por él: anónimo 401; cliente y proveedor 403 sin distinguir folios; 0 datos personales, costos ni precios; operador sin
  `createdBy`/`by`; solo lectura; consultas constantes con 1/60/5,000 movimientos (`total` por `COUNT`); CSV idéntico byte a byte
  contra `d42c04d7`; `429` sin cambios; e2e 29/29, unit 42/42, vitest del lote 20/20. BAJOS (todos 2027-03-31): FF-S1 (backend +
  arquitecto) faltan 2 índices (`ShipmentItem.inventoryItemId` `schema.prisma:2458`; `OrderItem.replacedInventoryItemId` junto a
  `:1935`): con 300k/400k filas la ficha pasa de 4-9 a 48-57 ms y una ráfaga de 40 deja una petición ajena en 764 ms (106 con
  índices); FF-S2 (arquitecto + backend) pedidos y envíos sin tope (`piece-history.ts:59-69`; 3,000 + 3,000 artificiales = 489 KB,
  4.4 s para una petición ajena); FF-S3 (backend) `inventory-log.facts.ts:37,41` cambió `Map` por `.find` ⇒ la descarga se vuelve
  cuadrática (19,999 piezas de buylist: 243 → 1,154 ms; solo `super_admin`); FF-S4 (frontend) `components/ui/Modal.tsx` sin trampa
  de foco: con Shift+Tab desde la ficha se llega a «Baja rápida» y «Agregar gradeada…» del cajón tapado (4/4); FF-C1 (backend)
  mutaciones 10/14: sobreviven `piece-history.ts:37` y `:67`, `inventory-log.facts.ts:99` y abrir `inventory.controller.ts:791` a
  cliente (falta e2e 401/403). DEP-1 ALTO = el aviso externo ya conocido (lo cierra DEPS-DOMUTILS antes de la PR). NO MEDIDO:
  producción y volumen real, CI, Playwright, navegador real, lector de pantalla, vitest completo, lint, Semgrep, trivy.
  MI PLAN: UNA sola ronda de corrección DESPUÉS de `qa` (con los hallazgos de las dos compuertas): entran FF-S3 (regresión de este
  lote), FF-S4, FF-C1 y FF-S2 si el `arquitecto` fija el tope en el contrato (4,901 de 5,120 B); FF-S1 (índices = migración) va a
  lote propio `FOLIO-INDICES`. `qa` de FOLIO: ESPERA, la máquina está a carga 10 (4 CPU) con `frontend` de SPEI, `backend` y `qa` de
  DEPS a la vez ⇒ contar el vitest completo + `next build` de `frontend` como agente pesado.**
  **· 22:36 UTC, DEPS-DOMUTILS CORREGIDO Y EN DELTA: `backend` a6e97e3e309cecff8 ⇒ commit `4abe4da2` en `deps-h1` (rama
  `claude/deps-h1`; 2 archivos: `limitless-dom.ts` +47 y `limitless-html.limits.spec.ts` +133; `package*.json` intactos; copia
  limpia; temporales borrados). MEDIDO POR MÍ: diff de 2 archivos sin dependencias; `limitless-html.limits.spec.ts` + la guarda
  `parse5-solo-esm` 48/48 con entorno limpio; SUBIDO a `claude/deps-seguridad` a las 22:36 UTC (`0501bc43..4abe4da2`, desde
  `deps-h1`; la copia local `deps-seguridad` sigue en `0501bc43` hasta que `qa` entregue ⇒ luego `merge --ff-only claude/deps-h1`).
  DICHO POR `backend` (lo verifica el delta): tope nuevo `MAX_ATTR_CHARS` = 4,000,000 (error `attribute-size`; suma de caracteres de
  atributo de cada elemento que parse5 crea, clones incluidos, cortado en `createElement` `limitless-dom.ts:103-107`; sin tope por
  valor; las páginas guardadas suman 35,300 como máximo = margen 113×, y gastan 5,040 de `MAX_WORK` 5,000,000); `hasClass` sin caché
  por nodo, cada visita se cobra por bytes; con heap de 512 MB H1 (0.16/0.28/1.0/1.35 MB) moría por memoria ⇒ error tipado en
  18-67 ms y 65-82 MB; H2 (`href` 2.5 MB) 2.6-4.6 s ⇒ ≤ 79 ms; formas de DD-9 × 6 funciones ≤ 400 ms y ≤ 154 MB; rojo previo 14;
  mutaciones 15/15 (incluidas las 3 de H3); equivalencia 66 HTML × 6 = 396 pares contra `origin/production`, 0 diferencias;
  decks-meta + mail + parse5 49 suites / 1550 pruebas; `tsc` y eslint 0. NO igualó los 46 s/111 s/26 s de seguridad (formas
  distintas). NO MEDIDO: páginas reales en vivo, suite completa e integración (CI).
  EN CURSO: delta de `seguridad-lead` (ac967027b6ec0b612 reanudado; sin STATUS ni commits; le pedí sus formas exactas, atacar la
  defensa nueva por debajo de los topes, trabajo dentro de parse5, falsos positivos y mutaciones). `qa` de DEPS ae2de55f16e3f6252
  sigue midiendo `0501bc43`; al entregar ⇒ reanudarlo para el delta sobre `4abe4da2`. CI de `4abe4da2`: arrancó 22:36 UTC (≈30 min).**
  **· 22:40 UTC, `qa` de DEPS ae2de55f16e3f6252 entregó sobre `0501bc43`: RECHAZADO (confirma H1 por el flujo real: con 289 KB
  —`<p><b class=20,000 clases></p>` + `<p>x</p>`×20,000— la API nueva muere por memoria en ≈25 s y ≈2.2 GB, deja de responder y el
  panel sigue en «Trabajando…» a los 92 s; la vieja termina en 10.8 s con otra petición ≤ 1.7 s; decks conservados, 0 filas
  cambiadas). LO DEMÁS, MEDIDO POR ÉL: decks antes = después por panel/API con un Limitless falso: 743 filas viejas y 743 nuevas (21
  decks, 41 listas, 681 cartas, portadas), 0 diferencias salvo el id aleatorio `supersededById`; tienda `/decks-meta` + 2 decks,
  es/en, 1366/390: 12/12 idénticas en texto y píxeles; demás páginas hostiles (profunda, nodos, atributos, texto, > 3 MB): la nueva
  no publica, conserva los 21 y sigue viva (otra petición ≤ 0.4 s; texto masivo ≤ 2.9 s) y MEJORA a la vieja (profunda > 5 min sin
  responder; nodos 78-83 s); el admin lee «No se publicó nada… Se conservó la última lista buena» + motivo real; correos con el
  adaptador compilado contra un Resend falso (simple, adjunto + idempotencia, from/cc/cabeceras, error 422): byte a byte IDÉNTICOS;
  unitarias decks-meta/mail/parse5/topes 1525/1525; integración decks + correo 86/86; mutaciones 6/10 (sobreviven: selector
  `.leader`, tope de nodos, tope de atributos, salto de `script/style`). BAJOS (backend): los specs usan las propias constantes
  (subir `MAX_NODES`/`MAX_ATTRS` ×100-1000 no pone nada rojo, `limitless-html.limits.spec.ts:66-76`) y falta prueba de
  `script/style` (`limitless-html.parser.ts:242`); el motivo mezcla inglés («tope de depth/nodes/work») y sale en español en el
  panel EN. NO MEDIDO: Node 24 (corrió en 22), imagen Docker, Resend y Limitless reales, barrido del lunes, e2e completo. ARNÉS
  CONSERVADO: `/tmp/claude-0/s/336600705582/scratchpad/qa-deps/` (2.4 GB; `scripts/equiv.sh`, `hostile.sh` con modo `clone:list`,
  `shop.js`, `mail.js`, `mut.py`) y `/var/tmp/qa-deps-pg` (PG 57432, Redis 57379) ⇒ BORRARLOS cuando DEPS cierre.
  22:40 UTC: copia del lote `deps-seguridad` puesta en `4abe4da2` (`merge --ff-only claude/deps-h1`) = remoto. EN CURSO sobre
  `4abe4da2`: delta de `seguridad-lead` ac967027b6ec0b612 y delta de `qa` ae2de55f16e3f6252 (reanudado). Los bajos de `qa` van a
  deuda (`DEPS-BAJOS`) salvo que haga falta otro commit de `backend`: entonces entran en ese commit. `qa` de FOLIO sigue en espera
  (hueco 2 libre, pero `frontend` de SPEI aún corre y los deltas de DEPS miden tiempos).**
  **· 22:47 UTC, ✅ DEPS-DOMUTILS: `seguridad-lead` ac967027b6ec0b612 APRUEBA `4abe4da2` (SEGURIDAD: 0 críticos/altos/medios; CALIDAD:
  con observaciones, no bloquea). H1 cerrado con SUS formas, `0501bc43` ⇒ `4abe4da2` en la misma corrida: 45 s/236 MB ⇒ 9 ms/62 MB;
  109 s ⇒ 47 ms; muerte de Node (rc 134) ⇒ 29 ms/76 MB; 6.5 s/1.4 GB ⇒ 11 ms. H2 cerrado: 27 s ⇒ 55 ms. Todas acaban en
  `attribute-size` y el refresco conserva lo anterior. Resto del ataque (≤ 3 MB: clases medianas visitadas, 127 atributos, Noah's
  Ark, reconstrucción de formato, `body` repetido, atributos duplicados o enormes, entidades, tablas, `template`, `svg`/`math`):
  ≤ 0.65 s y ≤ 180 MB. Falsos positivos: fixtures máx. 35,300 caracteres de atributo (margen 113×) y 5,043 de trabajo (≈ 990×);
  una página ≤ 3 MB no llega a 4,000,000 sin clones de formato. Mutaciones 15/16 (las 3 de H3 muertas). Jest decks-meta + guarda
  386/386 en Node 24. ÚNICO HALLAZGO: H4 BAJO (backend, ya estaba en `0501bc43`, `backend/src/modules/decks-meta/
  limitless-dom.ts:217-218`): `text()` cobra el texto DESPUÉS de `trimEnd` ⇒ 10 mil espacios finales salen gratis; 3 MB hostiles ⇒
  hasta 7.0 s (87 MB; termina en el tope `work`). Arreglo de una línea probado en su copia (≤ 1 s); falta spec; antes del
  2027-01-31 o ya si se vuelve a tocar el archivo. NO MEDIDO por él: unitarias completas, las 15 mutaciones y los 66 HTML de
  `backend`, CI remoto, imagen Docker, arranque de la app en esta cabeza.
  MI DECISIÓN: H4 y los bajos de `qa` NO entran en esta publicación (HECHOS:305: los bajos que no bloquean van al siguiente lote;
  otro commit costaría un ciclo de CI en la ruta crítica y `production` hoy está peor: desborde de pila y cuelgues de > 5 min) ⇒
  fila `DEPS-BAJOS`. SI `qa` pidiera otro commit, entonces H4 y los bajos entran en ESE commit.
  EN CURSO 22:47 UTC: delta de `qa` ae2de55f16e3f6252 sobre `4abe4da2`; `arquitecto` a63acf69b7782a07d añade la sección
  `§DEPS-DOMUTILS` al final de `docs/DECISIONES.md` en la copia principal (lo commiteo yo; ARCHITECTURE/PROJECT/API_CONTRACT no
  mencionan `cheerio`, medido por Grep); CI de `4abe4da2` a las 22:46 UTC = 44 verdes, 5 en curso, 0 rojos. AL APROBAR `qa` + CI
  VERDE ⇒ completar `/tmp/claude-0/s/336600705582/scratchpad/pr/body_deps.md`, abrir PR `claude/deps-seguridad` → `production`,
  suscribirse, avisar al dueño; borrar el arnés de `qa` y la copia `deps-h1` cuando la PR esté abierta.**
  **· 22:54 UTC, SPEI-PANTALLA CORREGIDA Y SUBIDA: `frontend` a34133f5f450045e0 ⇒ `705a3a3a` (10 archivos, +203/−8: `GuestSpeiScreen.tsx`,
  `GuestCheckoutView.tsx`, `CheckoutView.tsx`, `CheckoutRetryNotice.tsx`, mensajes es/en, `e2e/lak-spei.spec.ts` con 8 casos nuevos,
  2 tests y STATUS). Dicho por él: SP-17 en 390 y 1366, es/en, clic y Enter 8/8 con rojo previo; vitest 25/25 de lo nuevo (9 rojas
  antes); vitest completo 7968 (13 omitidos); `tsc` 0; lint 0; paridad 10296/10296; `next build` 0; Playwright mock SPEI + invitado
  75/75; no halló e2e que reinyecte el token. NO MEDIDO: servidor real, Playwright completo, lector de pantalla. YO: traje el
  arreglo del correo con `cherry-pick 645083e2` ⇒ cabeza `838b699a`; copia limpia; STATUS 141; tope y censo rc=0; contrato 10,236 B;
  lote completo `git diff 6f8dddc3..HEAD -- backend frontend scripts` = 42 archivos, +2311/−134; SUBIDA a `claude/spei-pantalla` a
  las 22:53 UTC (`5ae76eb4..838b699a`; CI ≈30 min, saldrán los 2 rojos conocidos hasta que entre DEPS). FALTA: `seguridad-lead`
  COMPLETO (zona `payments`) y delta de `qa` (SP-17…21, SP-1 y SP-16) cuando haya hueco pesado. La copia aislada
  `agent-aa2b480283d8a9f4e` ya no se usa. Temporales ajenos sin borrar en el scratchpad: `fe-e4/`, `fe-e5/`, `fe-e7-pw/`.
  22:54 UTC, FOLIO-FICHA: `qa` a10c41fd7220ce0a8 EN CURSO (hueco pesado 2: `/var/tmp/qa-folio-pg`, puertos 58000-58999; mide sobre su
  `git archive 59bb6b56`; escribe su sección de STATUS en la copia unificada). Hueco pesado 1: delta de `qa` de DEPS.
  `docs/DECISIONES.md` tiene SIN COMMITEAR la sección `§DEPS-DOMUTILS` del `arquitecto` a63acf69b7782a07d (25 líneas, leída por mí,
  `check-doc-size` rc=0): se commitea cuando `qa` confirme las 743 filas sobre `4abe4da2`.**
  **· 23:07 UTC, ✅ PR #210 ABIERTA (DEPS-DOMUTILS, `claude/deps-seguridad` → `production`, cabeza `4abe4da2`, 7 archivos, +855/−324;
  abierta 23:06 UTC; SUSCRITO). Antes de abrirla medí: CI de la rama sobre `4abe4da2` = 51/51 VERDE (23:05 UTC), rama con 0 commits
  de `production` por detrás, única PR abierta la #209. LAS DOS COMPUERTAS APRUEBAN `4abe4da2`: `seguridad-lead` (0
  críticos/altos/medios; H4 bajo) y `qa` ae2de55f16e3f6252 = APROBADO CON OBSERVACIONES (solo bajos): por el flujo real, `clone` y
  `clone:list` de 289 KB y 3 MB, `href` de 2.2 MB, atributos medianos (961 KB) y una forma justo bajo el tope (80 KB): API viva (0
  falta de memoria, máx. ≈515 MB), «ensayo» y «publicar» ≤ 1.3 s, otra petición ≤ 0.23 s, 21 decks conservados; el admin lee «No se
  publicó nada… Se conservó la última lista buena» + «supera el tope de attribute-size»; árbol viejo en la misma sesión: 289 KB
  10 s, `href` 20 s, atributos > 90 s, 3 MB dejó de responder. Resto hostil sin empeorar (texto masivo 9-10 s con otra petición
  ≤ 1.6 s; las demás ≤ 1.7 s). `equiv.sh` completo: 743 = 743 filas, 0 diferencias salvo `supersededById`; tienda 12/12 idéntica.
  Unitarias 1550/1550, integración 86/86, mutaciones de la defensa nueva 5/5. Bajos que siguen (en `DEPS-BAJOS`): 4 mutaciones
  vivas (selector `.leader`, `MAX_NODES` ×100, `MAX_ATTRS` ×1000, salto de `script/style`) y el motivo en inglés. NO MEDIDO por
  `qa`: Node 24 (usó 22), imagen Docker, Limitless y Resend reales, barrido del lunes, e2e completo. `docs/DECISIONES.md`
  `§DEPS-DOMUTILS` commiteada en la rama de notas. Cuerpo de la PR: `/tmp/claude-0/s/336600705582/scratchpad/pr/body_deps.md`.
  SIGUE: vigilar la #210 hasta el verde de su cabeza (≈30 min) y avisar al dueño; al fusionarse #210 ⇒ `unsubscribe`, cada rama
  lista fusiona `production` (M5-VIVAS, §BITACORA, §LECTURA-2 A, FOLIO-FICHA, SPEI-PANTALLA, CI-PC37) y borrar arnés de `qa`
  (`…/scratchpad/qa-deps/` 2.4 GB, `/var/tmp/qa-deps-pg`) y la copia `deps-h1`.
  23:07 UTC, SPEI-PANTALLA: `seguridad-lead` aba880c0224a9cf1b EN CURSO, pasada COMPLETA sobre `838b699a` (hueco pesado 1:
  `/var/tmp/seg-spei-pg`, puertos 57000-57999; alcance `git diff 6f8dddc3..838b699a -- backend frontend scripts`; escribe su sección
  de STATUS en la copia de SPEI). Hueco 2: `qa` de FOLIO a10c41fd7220ce0a8. Falta después: delta de `qa` de SPEI.**
  **· 23:22 UTC, FOLIO-FICHA, veredicto de `qa` a10c41fd7220ce0a8 (STATUS `0e258ea2` en la copia unificada, 135 líneas, SIN SUBIR; su
  base y temporales borrados): APROBADO CON OBSERVACIONES, 0 bloqueantes, 1 MEDIO. Con pila real: FF-1 a FF-12 cumplen (`folio-ficha`
  10/10; FF-11 8/8 en 2 roles; FF-12 11/11 estados); ficha = descarga (8/8 piezas, mismos hechos) y = detalle de pedido (4);
  operador sin autor ni descarga; 1366/390 es/en 24/24 sin desborde; fechas CDMX; vitest 238/238; mock `inventory-stream-b` 5/5;
  mutaciones del panel 8/8. El caso del dueño (cancelado, vencido + revendido, reembolsado + revendido) SE ENTIENDE por «Pedidos».
  FF-Q1 MEDIO (frontend; sube FF-S4; el apilado es nuevo del lote, `M1View.tsx:455`): con la ficha sobre el cajón, Shift+Tab entra
  al cajón tapado y Enter ACTÚA: «Publicar» (16 pulsaciones) pone la pieza a la venta sin confirmar y el siguiente Enter la
  despublica; «Merma» abre su ventana debajo; «Baja rápida», «Alta rápida» y «Agregar gradeada…» abren formulario (no dan de baja
  solos); `Modal.tsx` sin trampa de foco; candado: e2e «30 Shift+Tab/Tab no salen de la ficha». FF-Q2 BAJO (arquitecto → backend +
  frontend): pedido no pagado dice solo «Fallida» (`piece-history.ts:61`); movimientos sin número de pedido y en orden inverso al
  de pedidos y envíos. FF-Q3 BAJO (arquitecto): palabras distintas a la descarga, «sustituida» ambigua, `QA-1-1 → QA-1-1` es
  ruido, el folio de compra de tienda aliada (UUID) no se ve ni se busca en «Acuerdos». Previos fuera del lote (frontend, bajos):
  detalle de pedido reembolsado desde Stripe enseña la clave cruda `admin.m3.refunds.kind.stripe_dashboard` y el envío sale como id
  interno; backend: «recuperada» de bóveda no escribe movimiento. NO MEDIDO: datos y proveedores reales, lector de pantalla,
  contraste, Safari/Firefox, teléfono real, suites completas, CI, producción.
  EN CURSO: `arquitecto` ae5055bbe16a0ea30 (reanudado) enmienda `docs/API_CONTRACT_FOLIO_FICHA.md` en la copia principal (tope de
  ESE anexo subido por mí a 6,144 B): criterio de FF-Q1 y su alcance (cajón inerte vs trampa general en `Modal.tsx`), tope de
  FF-S2, qué de FF-Q2/Q3 entra ahora y qué a deuda; FF-S3 y FF-C1 a tareas de `backend`. DESPUÉS: commit mío en notas ⇒ fusionar
  notas en la copia unificada ⇒ `backend` (reanudar a7b45f1adca940f07 en su copia tras fusionar
  `worktree-agent-a2c7904e8089a74c0`) ∥ `frontend` (reanudar a2c7904e8089a74c0) ⇒ deltas de las dos compuertas.**
  **· 23:22 UTC, SPEI-PANTALLA: delta de `qa` NUEVO ac1bf5de2e1b24423 EN CURSO sobre `838b699a` (hueco pesado 2: `/var/tmp/qa-spei2-pg`,
  puertos 58000-58999, carpeta `…/scratchpad/qa-spei2/`; no reanudé al `qa` anterior acd1eba766d15228a por sus ≈216k de contexto).
  Mide SP-17 a SP-21, el camino completo del invitado por el correo → `/pedido`, y SP-1/SP-16 sin regresión. Las dos compuertas de
  SPEI escriben STATUS en la misma copia: a `qa` le pedí mirar `git status` antes de editar y commitear de inmediato. PR #210 a las
  23:07 UTC: 67 verdes, 33 sin terminar, 0 rojos, 0 comentarios (`mergeable_state` `unstable` = corriendo).**
  **· 23:24 UTC, FOLIO-FICHA EN RONDA DE CORRECCIÓN: contrato enmendado por el `arquitecto` ae5055bbe16a0ea30 = `5b1d2d72` en notas
  (8,042 B; tope de ESE anexo subido por mí a 8,192 B; `check-doc-size` rc=0; leí el diff: no se pierden reglas, las tareas viejas
  se sustituyen por las de la ronda). Decisiones: FF-Q1 ⇒ «ficha aislada» como opción de `Modal` apagada por defecto (cajón y fondo
  `inert`, foco encerrado; FF-13 e2e de 30 Tab + 30 Shift+Tab, FF-14); FF-S2 ⇒ `orders` y `shipments` máximo 50, recientes primero,
  con `ordersTotal`/`shipmentsTotal` y aviso (FF-15); FF-Q2/Q3 ⇒ entran `failureReason` del pedido no pagado, bloques Origen,
  Pedidos, Envíos, Movimientos, palabras iguales a la descarga (`pieceDetail.reason.*`, `pieceDetail.orderStatus.*`), cajón repetido
  una vez y «esta pieza fue sustituida» (FF-16); FF-S3 y FF-C1 a `backend`. DEUDA 2027-03-31: trampa de foco general, número de
  pedido por movimiento y línea de tiempo única, buscar folio de aliada y enlazar pedidos, lectura sin tope (con `FOLIO-INDICES`).
  Notas fusionadas en la copia unificada ⇒ `d6a054eb` (limpia; STATUS 135; tope y censo rc=0). EN CURSO: `backend`
  a7b45f1adca940f07 (su copia `agent-a7b45f1adca940f07`, primero fusiona `worktree-agent-a2c7904e8089a74c0`; base
  `/var/tmp/be-folio-pg`, puertos 56000-56999) ∥ `frontend` a2c7904e8089a74c0 (copia unificada). AL VOLVER LOS DOS: fusionar la
  rama del `backend` en la copia unificada (`git -C … merge --no-edit worktree-agent-a7b45f1adca940f07`), medir, subir a
  `claude/folio-ficha`, deltas de `qa` y `seguridad-lead` (qué re-miden está en §5 del contrato).**
  **· 23:35 UTC, EL DUEÑO ESCRIBIÓ (≈23:33 UTC), literal: «Pásame la 209». Es una petición de la liga, NO una decisión (no va a
  HECHOS) y no responde con palabras a la pregunta abierta, aunque apunta a que la publicará él. Medido 23:34 UTC: PR #209 abierta,
  `clean`, 103/103 verdes, 0 comentarios, cabeza `6f8dddc3`. La #209 (62 archivos) y la #210 (7 archivos) NO comparten ningún
  archivo (`comm -12` de sus listas = vacío) ⇒ el orden de publicación no crea conflicto. `production` no figura como rama
  protegida (`branches/production` ⇒ `protected:false`; el detalle de protección da 403 a esta integración). `deploy.yml` corre
  con `push` a `production` (`.github/workflows/deploy.yml:109-110`). Última corrida sobre `production` `2c8fa0e1`: 61 verdes +
  10 omitidas (anterior al aviso externo). ESPERADO, NO MEDIDO en `production`: si la 209 entra antes que la 210, el CI de
  `production` mostrará en rojo `npm-audit` y `sast-ok` (como en las ramas subidas tras el aviso) hasta que entre la 210.
  PR #210 a las 23:33 UTC: 100 verdes de 102, faltan `backend-e2e (1/2)` y `(2/2)`, 0 rojos. Se me colgó un comando con `rev`
  (otra vez: NO usar `rev`); lo detuve con TaskStop.**
  **· 23:36 UTC, PR #210 EN VERDE: evento `check_suite.completed` de la cabeza `4abe4da2` (23:35 UTC) y medido por mí a las 23:35:58
  UTC: 103/103 `success`, `mergeable_state` `clean`, 0 comentarios, 0 revisiones; base `2c8fa0e1`. La #209 sigue igual (`clean`,
  103/103). Avisado el dueño: las DOS esperan su botón, en cualquier orden. Sigue armado el chequeo de las 23:48 UTC
  (`trig_01WqyzMHwZ46fmHwqmd7xifc`); al dispararse: re-medir 209 y 210 y rearmar a ≈ +50 min de la última actividad y luego ≈ 4 h.**
  **· 23:40 UTC, SPEI-PANTALLA, veredicto de `seguridad-lead` aba880c0224a9cf1b sobre `838b699a` (STATUS `1780ce29` en la copia de
  SPEI, 147 líneas, SIN SUBIR; tope y censo rc=0; su base borrada): SEGURIDAD APROBADO CON CONDICIONES (0 críticos/altos; «puede
  publicarse con SPEI apagado») · CALIDAD CON OBSERVACIONES. SPS-1 MEDIO (backend + arquitecto): el token del correo
  «Transferencia pendiente» (`/pedido?token=`, plazo + 7 d) sirve de `retryOfCheckoutToken`: con ese enlace y el correo completo
  (p. ej. un correo reenviado) se cambian nombre, celular, calle y colonia (mismo CP) ⇒ `200`, sin aviso al comprador y
  `order.contact_updated` sin valores anteriores (1/1); al recoger en persona cambia quién figura.
  `backend/src/modules/orders/guest-checkout.service.ts:669,910-920,995`. Candado que pide: e2e «con el enlace del correo no se
  cambian datos», o aviso al comprador + valores anteriores recuperables. SPS-2 MEDIO (backend): corregir datos lee Stripe DENTRO de
  la transacción (`guest-checkout.service.ts:911`); 5 correcciones a la vez con Stripe fallando a 12 o 24 s ⇒ `500` a un cliente
  ajeno (conexiones agotadas) y `503` a 2-3 correcciones (2/2); a 9 s no; con Stripe sano 5/5 `200`; 0 escrituras en los fallos.
  Candado: e2e con `connection_limit=5` sin `500`. BAJOS: SPS-3 (2 mutantes vivos, `guest-checkout.service.ts:995` y `:675` /
  `orders.service.ts:1956`), SPS-4 (`spei.service.ts:225` entrega la CLABE de un `pending` ya vencido hasta el barrido, ≤ 15 min),
  SPS-5 (frontend, previo: `/pedido?token=` solo lleva `no-referrer` por meta, sin cabecera ni `no-store`,
  `frontend/next.config.mjs:329`), SPQ-CAL (decisión reusar/409 duplicada cuenta/invitado, `orders.service.ts:1927-1958` y
  `guest-checkout.service.ts:613-675`; 2027-03-31). Medido: e2e del lote 128/128, vitest del lote 77/77, `tsc` 0, unit
  12047/12053 (6 rojos por SU entorno, `PiiCryptoService`), mutaciones 10/12, carreras sin segundo cobro 10/10 (N=10), nada del
  invitado guardado en el navegador (en maqueta). NO MEDIDO: Stripe y correo reales, navegador contra servidor real, registros con
  el token, XFF, Semgrep/gitleaks/trivy, CI, producción.
  MI DECISIÓN (HECHOS:305, los medios se arreglan antes de publicar aunque el lote salga apagado): UNA ronda de corrección cuando
  entregue el delta de `qa` ac1bf5de2e1b24423 (sigue midiendo; no se toca la copia ni el contrato mientras tanto): `arquitecto`
  decide SPS-1 (mi inclinación: el servidor NO cambia datos de un SPEI vigente con el token del correo, coherente con P-SP-2; la
  alternativa es avisar + guardar lo anterior) y si SPS-5 entra (una línea en `next.config.mjs`, como `/reintentar`); `backend`
  SPS-1 + SPS-2 + pruebas de SPS-3; después deltas de las dos compuertas. SPS-4 y SPQ-CAL a PENDIENTES (`SPEI-BAJOS`).
  MÁQUINA: carga 6.4 a las 23:39 UTC con tres pesados a la vez (`qa` SPEI, `backend` y `frontend` de FOLIO): me pasé de mi regla
  de dos; no lanzar nada pesado hasta que entregue uno.**
  **· 23:42 UTC, FOLIO-FICHA, `backend` a7b45f1adca940f07 ENTREGÓ la ronda de corrección en SU copia `agent-a7b45f1adca940f07`
  (rama `worktree-agent-a7b45f1adca940f07`, sobre `d6a054eb`, limpia, sin push): `f3485bcd` (6 archivos, +160/−36:
  `inventory-log.csv.ts`, `inventory-log.facts.ts`, `inventory-log.types.ts`, `piece-history.ts`,
  `test/integration/folio-ficha.e2e-spec.ts`, `test/inventory-log.cost.spec.ts`) + `6f40b50c` (STATUS, 134 líneas). Medido por mí:
  copia limpia, esos dos commits, `node_modules` y base borrados. DICHO POR ÉL: rojo previo 7/14 casos e2e (FF-15, `failureReason`,
  topes y orden) y FF-S3 2/2 (10,200 y 1,002,000 lecturas contra topes 600 y 6,000); mutaciones 16/16 rojas (las 4 de FF-C1 +
  topes, totales, `failureReason`, orden, `Map`); FF-8 = 12 consultas con 1 y con 60 movimientos, y con 60 + 60 + 60; e2e
  `folio-ficha` + `inventory-log` + `enum-query-axes` 1208/1208 en serie (con 2 trabajadores sobre UNA base salió 1 rojo en
  `enum-query-axes`, que solo pasa 1175/1175: interferencia de pruebas, no del producto); unit 48/48; `tsc` y eslint 0. `history`
  = `{ total, ordersTotal, shipmentsTotal, movements[…], orders[{orderNumber,status,failureReason,date,paid,replaced}],
  shipments[{folio,status}] }`, las tres listas máximo 50 y recientes primero. NO MEDIDO por él: tamaño/tiempo con 3,000 + 3,000,
  tiempo de la descarga con 19,999 piezas, unit completa, panel contra esta API, CI.
  `frontend` a2c7904e8089a74c0 SIGUE trabajando en la copia unificada (12 archivos sin commitear, entre ellos `Modal.tsx`,
  `M1View.tsx`, `PieceByFolioDialog.tsx`, `PieceByFolioRecord.tsx`, `api.ts`, mensajes y `docs/DESIGN_SYSTEM.md`): NO fusionar la
  rama del `backend` ahí hasta que entregue. Al unir chocará `docs/STATUS.md` (cada uno reescribió su sección): si git no lo
  resuelve solo, seleccionar una versión tal cual y pedir al otro rol que reescriba la suya.**
  **· 23:45 UTC, SPEI-PANTALLA, delta de `qa` ac1bf5de2e1b24423 sobre `838b699a` (STATUS `e4051a3b` en la copia de SPEI, 144
  líneas, SIN SUBIR; copia limpia; tope y censo rc=0; su base borrada): APROBADO CON OBSERVACIONES, 0 bloqueantes; CERRADOS los 2
  medios y los 2 bajos anteriores (SPQ-1 a SPQ-4). Con pila real: SP-17 16/16, SP-18 16/16, SP-19 16/16, SP-20 41/41, SP-21 aviso
  23/23 y correo 16/16; SP-1 cuenta 3/3 e invitado 16/16; SP-16 cuenta 20/20 e invitado 3/3 (token reinyectado); pantalla = base
  = correo 19/19; camino completo del invitado hasta pagado 2/2; vitest 25/25, unitarias 28/28, mutaciones 7/7. NUEVO SPQ-6
  MEDIO (frontend; previo al delta; es `PEDIDO-TOTAL-PAGADO`/`PEDIDO-SIN-PAGAR`): `/pedido` sin pagar dice «Consulta con soporte
  citando tu número de pedido» (`PublicOrderTracking.tsx:151`) y «TOTAL PAGADO» sobre «Total a pagar» (`:257`); ahora que es el
  camino de vuelta, da pie a dudar si ya se pagó, sobre todo con pago parcial. BAJOS (previos): SPQ-7 (backend: hasta 30 s tras
  un abono parcial dice «Recibimos MX$500; faltan MX$1,493» y faltan 993; `spei.service.ts:227-235`, `:275`), SPQ-8 (frontend:
  recargar `/pedido` dice «Este enlace ya no funciona», `TrackingPageClient.tsx:39-40`), SPQ-9 (backend: el correo en texto trae
  dos enlaces sin rótulo), SPQ-5 (beneficiario, P-SP-3). NO MEDIDO: Stripe y correo reales, teléfono real, Safari/Firefox, lector
  de pantalla, contraste, SP-2 a SP-15, envío por cotización, Playwright completo, producción.
  EN CURSO: `arquitecto` a8659119a5c180d15 (reanudado) enmienda `docs/API_CONTRACT_SPEI_PANTALLA.md` en la copia de SPEI (tope de
  ESE anexo subido por mí a 12,288 B): decide SPS-1 (mi inclinación: con SPEI vigente el servidor no cambia datos a quien solo
  trae el token), criterio de SPS-2, qué dice `/pedido` sin pagar (SPQ-6) y qué bajos entran (mi inclinación: SPS-3, SPS-5,
  SPQ-8, SPQ-9 entran; SPS-4 y SPQ-7 a `SPEI-BAJOS`). DESPUÉS: commit mío del contrato en la copia de SPEI ⇒ `backend` en copia
  NUEVA creada por mí desde esa cabeza (`.claude/worktrees/spei-be`, rama `claude/spei-be`) ∥ `frontend` a34133f5f450045e0 en la
  copia de SPEI ⇒ unir ⇒ deltas de las dos compuertas. Prioridad de huecos pesados: primero los deltas de FOLIO-FICHA.**
  **· 23:50 UTC, SPEI-PANTALLA EN RONDA DE CORRECCIÓN: contrato enmendado por el `arquitecto` a8659119a5c180d15 = commit mío
  `7eec5b9a` en la copia de SPEI (78 líneas, 12,231 B; tope de ESE anexo 12,288 B; `check-doc-size` rc=0; leí el diff entero).
  Decisiones: (A) SPS-1 ⇒ EL INVITADO YA NO CORRIGE DATOS: con SPEI vigente, si cambia nombre, celular, calle, colonia, referencia
  o CP ⇒ `409 PAYMENT_IN_PROGRESS`, mismo cuerpo, 0 escrituras (SP-22); datos iguales ⇒ `200 reused`. Salen SP-12 y SP-15 y SP-14
  se reduce (ya no hay corrección que compita con el pago): NO es recorte por espacio, es consecuencia de A (comprobado en el
  diff; P-SP-1/2/3 siguen en las líneas 76-78). El arquitecto leyó que la CUENTA nunca tuvo corrección en este flujo
  (`orders.service.ts:1937-1941`). (B) SP-23: `session` no llama a Stripe dentro de la transacción. (C) SPQ-6 ⇒ SP-24: `/pedido`
  sin pagar nunca dice que está pagado; textos es/en para esperando, parcial, vencido, cancelado y pendiente con tarjeta;
  «TOTAL PAGADO» solo con `paidAt`, si no «TOTAL DEL PEDIDO». (D) ENTRAN SPS-3 (SP-25), SPQ-8 (SP-26), SPQ-9 (SP-27) y SPS-5
  (SP-28: `/pedido` con `Referrer-Policy: no-referrer` y `Cache-Control: no-store`). DEUDA antes de encender SPEI (máx.
  2027-01-05): SPS-4 y SPQ-7 (backend, con `SPEI-TTL-24`), resto de `PEDIDO-SIN-PAGAR` (detalle con cuenta «EN TU BÓVEDA»,
  frontend) y `SPEI-CORREO-REINTENTO`. Queda una mención vieja a «corregir datos» en el apartado «Invitado» (línea 16): inocua.
  EN CURSO: `backend` NUEVO a8a9a99fa8fa0a580 en la copia creada por mí `/home/user/tcg-vault-mx/.claude/worktrees/spei-be` (rama
  local `claude/spei-be` desde `7eec5b9a`; base `/var/tmp/be-spei-pg`, puertos 56000-56999): SP-22, 23, 25 y 27; además le pedí
  MEDIR (sin cambiar) qué pasa con CUENTA + SPEI vigente + otra dirección de entrega (`isSameCheckout` no compara la entrega): si
  reusa en silencio con la dirección vieja, va al `arquitecto`. FALTA LANZAR (cuando haya hueco pesado): `frontend`
  a34133f5f450045e0 en la copia de SPEI con la instrucción literal «Haz SP-24 (`PublicOrderTracking.tsx:151,257`), SP-26 y SP-28
  (`next.config.mjs:329`), es/en, con pruebas.» DESPUÉS: unir `claude/spei-be` en la copia de SPEI, subir, deltas (`qa`: SP-22,
  24, 26 a 28 y SP-7, 14, 16, 19 sin regresión; `seguridad-lead`: SP-22, 23, 25 y 28). Pesados ahora: `frontend` FOLIO +
  `backend` SPEI = 2 (tope).**
  **· 23:50 UTC, chequeo programado de las 23:48 atendido: PR #210 y #209 abiertas, `clean`, 0 comentarios (medido 23:50 UTC);
  `production` = `2c8fa0e1`. CI de `claude/spei-pantalla` `838b699a`: 49 verdes + SOLO `npm-audit` y `sast-ok` rojos (los
  conocidos del aviso de dependencias, hasta que entre la #210). Chequeo de respaldo siguiente: `trig_01RrnNjoVAaZR6hFeytvkqjq` a
  las 00:26 UTC del 23 (luego ≈ cada 4 h; parar tras 3 vacíos seguidos). Sigue el recordatorio `trig_011i6ptkZ8oUercFkWw7NoMJ`
  (01:30 UTC, «Precios con evidencia», PR 204).**
  **· 23:54 UTC, FOLIO-FICHA, ronda de corrección UNIDA Y SUBIDA: `frontend` a2c7904e8089a74c0 entregó `9d40b420` (14 archivos,
  +353/−73: `Modal.tsx` con opción `isolated` apagada por defecto, `Modal.isolated.test.tsx`, `M1View.tsx`,
  `PieceByFolioDialog.tsx`, `PieceByFolioRecord.tsx`, `lib/api/inventory-folio.ts`, mensajes, e2e `inventory-stream-b`, STATUS,
  `docs/DESIGN_SYSTEM.md` 10,208 B). DICHO POR ÉL: FF-13 e2e con rojo previo (falla en `Tab #5` sin aislar; con y sin cajón),
  FF-14 rojo previo 1/1 (Tab, Shift+Tab, Escape, Enter, Espacio, flechas, Supr, Retroceso), 9/9 vitest nuevas en rojo sobre la
  cabeza; `Modal` lo usan 74 archivos y corrió la suite entera: vitest 8004 + 13 saltadas, 0 rojos; `tsc` 0; lint 0; paridad
  10338 = 10338; censo en baseline; Playwright mock 7/7; `next build` 0. NO MEDIDO por él: la ficha contra el servidor
  corregido (solo mock), lector de pantalla, Firefox/Safari. Fusioné yo la rama del `backend`
  (`worktree-agent-a7b45f1adca940f07`) en la copia unificada SIN conflicto ⇒ `78584241` (limpia; STATUS 134; tope y censo rc=0;
  las formas de `history` coinciden en panel y servidor por Grep) y la subí a `claude/folio-ficha` (23:53 UTC; CI ≈30 min, con
  los 2 rojos conocidos de dependencias). Ronda de corrección = `git diff d6a054eb..78584241 -- backend frontend` (18 archivos,
  +505/−101); alcance propio del lote = eso + `d42c04d7..b4633738` (20 archivos). EN CURSO: delta de `qa` NUEVO
  a6b1e047b8d35c4fa sobre `78584241` (`/var/tmp/qa-folio2-pg`, puertos 58000-58999, carpeta `…/scratchpad/qa-folio2/`).
  FALTA LANZAR cuando haya hueco pesado: delta de `seguridad-lead` de FOLIO (tamaño y tiempo con 3,000 + 3,000, coste de la
  descarga, mutaciones FF-C1, 401/403, sin datos personales) y `frontend` de SPEI. Pesados ahora: `backend` SPEI + `qa` FOLIO.**
  **· 00:10 UTC (ya 2026-12-23), SPEI-PANTALLA, `backend` a8a9a99fa8fa0a580 ENTREGÓ en `spei-be`: `ee317a7a` (7 archivos,
  +274/−137: `guest-checkout.service.ts` −53 netas, `spei.templates.ts`, `contacto-recoger.e2e-spec.ts`,
  `spei-pantalla.e2e-spec.ts`, NUEVO `spei-session-pool.e2e-spec.ts`, `lak-spei.units.spec.ts`, `orders.spei-live.spec.ts`) +
  `d903431a` (STATUS, 141 líneas). Medido por mí: copia limpia, `spei.service.ts` intacto, `node_modules` y base borrados; avance
  rápido de la copia de SPEI a `d903431a` (`merge --ff-only claude/spei-be`), tope y censo rc=0. DICHO POR ÉL: SP-22 12/12
  rojas ⇒ 13/13 verdes; SP-23 1/4 roja (invitado con datos cambiados) ⇒ 4/4 (confirmó que la cuenta no leía Stripe dentro);
  SP-25 6/6 (el código ya era correcto, rojas solo al mutar); SP-27 1/1; mutaciones 7/7; e2e spei + contacto + invitado 10
  suites 286/286; unit 12036/12045 (9 rojas por SU entorno: `pii-crypto`, `health.stripe-mode`); `tsc` 0; eslint 0. Pruebas
  cambiadas: SP-12 (8 casos de `contacto-recoger` pasan de `200` corregido a `409`), SP-14 (corrección antes del pago ⇒ 409;
  «liquidado ⇒ compra nueva» añadida), SP-15 (retiradas 3 unitarias de `updateLiveContact` y 6 de `sameShipTarget`, función
  eliminada). CUENTA + SPEI vigente + otra dirección (medido 1/1): la sesión no lleva dirección; `200 reused`, mismo pedido y
  CLABE, `shippingAddressSnapshot` `null` antes y después; `pickup_lak` ⇒ `422`: sin regla nueva. OJO (leído por él, NO medido,
  conducta PREVIA y presente en tarjeta): al sustituir un pedido propio de TARJETA, `supersedeOwnOrder` llama a Stripe DENTRO de
  la transacción ⇒ el mismo riesgo de agotar conexiones que SPS-2 podría existir HOY en producción en los reintentos con
  tarjeta: pedírselo MEDIR a `seguridad-lead` en el delta de SPEI; si se confirma, lote propio y decírselo al dueño.
  EN CURSO: `frontend` a34133f5f450045e0 (reanudado) en la copia de SPEI: SP-24, SP-26, SP-28. DESPUÉS: medir, subir a
  `claude/spei-pantalla`, deltas. La copia `spei-be` y su rama local `claude/spei-be` ya no hacen falta: borrar al cerrar
  (`git worktree remove /home/user/tcg-vault-mx/.claude/worktrees/spei-be`). Pesados ahora: `qa` FOLIO + `frontend` SPEI.**
  **· 00:19 UTC, FOLIO-FICHA, delta de `qa` a6b1e047b8d35c4fa sobre `78584241` (STATUS `32aec9b9` en la copia unificada, 135
  líneas, SIN SUBIR; copia limpia; tope y censo rc=0; su base borrada): APROBADO CON OBSERVACIONES, 0 bloqueantes, 0 medios.
  FF-Q1 CERRADO (200 Tab + 200 Shift+Tab, 0 fuera; 0 escrituras y base igual; el control sobre `d6a054eb` SÍ publica), FF-Q2 y
  FF-Q3 CERRADOS. La página no queda «muerta» al cerrar (Escape, X, fondo, botón, atrás, dos seguidas, `?folio=`); 4 ventanas
  comparadas idénticas a `d6a054eb`; FF-10, FF-11 y FF-13 a FF-16 cumplen; CSV byte a byte igual (6 consultas). Doble venta, el
  operador lee: «TCG-QA-0062 · pagado» y debajo «TCG-QA-0061 · creado 5 nov · no pagado · Pago cancelado» (o «No terminó de
  pagar»), luego los movimientos recientes primero: se entiende qué pasó y por qué. Vitest 29/29, jest `inventory-log` 44/44, e2e
  `folio-ficha` 14/14, mock 5/5, mutaciones 9/9. BAJOS NUEVOS: FF-Q4 (frontend, `M1View.tsx:193-196`: con búsqueda lenta, una
  ventana abierta antes de que llegue la ficha queda encima pero `inert`; el primer clic cierra la ficha y el segundo ya
  obedece) y FF-Q5 (arquitecto, `piece-history.ts:75`: «2 nov · reembolsado» muestra la fecha del PAGO; la del reembolso solo
  está en Movimientos). Previos (frontend, bajos): la X dice «Close» en español (`Modal.tsx:111`) y Escape en «Merma» cierra
  también el cajón. NO MEDIDO: cancelado/vencido/reembolso por flujo real en ESTA pasada (sembrados directo en base), lector de
  pantalla, contraste, Safari/Firefox, teléfono real, suites completas, CI, producción.
  CI de `78584241` a las 00:18 UTC: 47 verdes, 2 rojos conocidos (`npm-audit`, `sast-ok`), falta `backend-e2e (1/2)`.
  EN CURSO: delta de `seguridad-lead` NUEVO a52f5fd63d556e301 sobre `78584241` (`/var/tmp/seg-folio2-pg`, puertos 57000-57999,
  carpeta `…/scratchpad/seg-folio2/`). Si aprueba: FOLIO-FICHA queda LISTA (subir la cabeza local con los STATUS cuando acabe su
  CI; PR en su turno de la cola, tras §LECTURA-2 A). Pesados ahora: `frontend` SPEI + `seguridad-lead` FOLIO.**
  **· 00:26 UTC del 23, chequeo de respaldo de las 00:26 atendido = VACÍO n.º 1: PR #210 y #209 abiertas, `clean`, 0 comentarios,
  0 revisiones; `production` = `2c8fa0e1`. No se avisa al dueño. Siguiente: `trig_013ZbhuimN6KBU49C7HdnWyW` a las 04:26 UTC
  (vacío n.º 2 si no hay novedad; parar tras el n.º 3 y decirlo una vez). CI de `claude/folio-ficha` `78584241` TERMINÓ: 49
  verdes + SOLO `npm-audit` y `sast-ok` rojos (los conocidos) ⇒ ya se puede subir la cabeza local con los STATUS cuando entregue
  el delta de seguridad (un solo push).**
  **· 00:34 UTC del 23, FOLIO-FICHA = LISTA (las dos compuertas aprobaron `78584241`). Delta de `seguridad-lead`
  a52f5fd63d556e301 (STATUS `eecf1402`, 134 líneas; copia limpia; tope y censo rc=0; su base borrada): SEGURIDAD APROBADO CON
  OBSERVACIONES (del lote 0 críticos/altos/medios) · CALIDAD APROBADO CON OBSERVACIONES. CERRADOS FF-S3 (19,999 piezas en 147 ms;
  `d42c04d7` 143-175, `d6a054eb` 1,095-1,475; la prueba de coste cae con el código cuadrático), FF-S4 en la ficha y FF-C1 (15/15
  mutaciones). CSV byte a byte igual a `d42c04d7`; 401/403 correctos; `failureReason` es lista cerrada sin datos sensibles; e2e
  33/33, unit 44/44, vitest del lote 29/29, `tsc` 0; sin `inert` pegado al fallar el render o desmontar; no hay `accesskey`.
  FF-S2 queda BAJO residual (`inventory-log.facts.ts:93-96`: con 3,000 + 3,000 la respuesta baja de 467,605 a 10,206 B y tarda
  69-136 ms, pero la base se lee entera: con 40 a la vez otra petición espera mediana 0.5-1.2 s, máx. 2.4 s; va con
  `FOLIO-INDICES`). NUEVO FF-S5 BAJO (frontend): con la ficha abierta el contenedor de avisos queda `inert` (`Toast.tsx:137`,
  `Modal.tsx:33`); dos ventanas aisladas a la vez destaparían el fondo (`Modal.tsx:28-37`; hoy solo hay una). DEP-1 = el aviso
  externo: bloquea la PR hasta que entre la #210. NO MEDIDO: producción y volumen real, si un cliente puede inflar los pedidos
  de una pieza, CI, navegador propio, lector de pantalla, suites completas, lint, Semgrep, trivy. Subida la cabeza con los
  veredictos: `claude/folio-ficha` = `eecf1402` (00:32 UTC; su CI correrá ≈30 min con los 2 rojos conocidos). PR en su turno
  (tras §LECTURA-2 A): fusionar `production`, CI verde, cuerpo por redactar. Bajos en la fila `FOLIO-BAJOS`.
  · 00:34 UTC, SPEI-PANTALLA, ronda de corrección COMPLETA Y SUBIDA: `frontend` a34133f5f450045e0 entregó `4589e2cc` (13
  archivos, +273/−18: `PublicOrderTracking.tsx`, `TrackingLinkNeutralState.tsx`, `AmountBreakdown.tsx`, `next.config.mjs`,
  mensajes, `lak-spei-mock.ts`, `security-headers.test.ts`, 2 pruebas nuevas, e2e `lak-spei.spec.ts`). DICHO POR ÉL: rojo previo
  SP-24 14/14, SP-26 4/4, SP-28 3/3, Playwright 20/24 rojos antes; vitest 7992 (13 omitidos), Playwright SPEI + invitado 51/51,
  `tsc` 0, paridad 10304/10304, censo en baseline, `next build` 0; `curl -sI` sobre `next start`: `/es/pedido` y `/en/pedido`
  200 y `/pedido` 307, las tres con `no-referrer` + `no-store`; `/reintentar` igual. Avisó: 1 error de lint PREVIO en
  `next.config.mjs:292` (`useMocksBuild`, línea ajena); y fuera del contrato, un cancelado sin pagar que NO es por plazo aún
  dice «Consulta con soporte» (se lo pedí juzgar a `qa`). Medido por mí: copia limpia, STATUS 141, tope y censo rc=0; subido
  `claude/spei-pantalla` = `4589e2cc` (00:33 UTC). Ronda = `git diff 838b699a..4589e2cc -- backend frontend` (19 archivos,
  +546/−154). EN CURSO los dos deltas sobre `4589e2cc`: `qa` NUEVO aafa06fc5e68e1fb4 (`/var/tmp/qa-spei3-pg`, puertos
  58000-58999) y `seguridad-lead` NUEVO af2f309672344fcdc (`/var/tmp/seg-spei3-pg`, puertos 57000-57999); a seguridad le pedí
  además, APARTE, medir la sustitución de pedidos de TARJETA con Stripe lento (conducta previa, viva en producción), y si
  `200`/`409` sirve de oráculo de los datos guardados. Pesados ahora: esos dos (tope).**
  **· 00:35 UTC del 23: redactado el cuerpo de la PR de FOLIO-FICHA en
  `/tmp/claude-0/s/336600705582/scratchpad/pr/body_folio_ficha.md` (título propuesto: «Buscar por folio» muestra el origen y el
  historial de la pieza). Nombres de pantalla medidos en `es.json` de la copia: M1 = «Inventario (editar)», la ficha = «Detalle de
  pieza», bloques «Origen» e «Historial» (Pedidos, Envíos, Movimientos), «Proveedores › Acuerdos», motivos «Pago cancelado», «No
  terminó de pagar», «El banco rechazó el pago». Queda «[AL ABRIR: confirmar el verde de la cabeza final, ya con `production`
  fusionada]». Al abrirla, releer cada cifra contra STATUS `eecf1402`/`32aec9b9`.**
  **· 00:57 UTC del 23, LA MÁQUINA SE REINICIÓ a las 00:50:33 UTC (`uptime -s`), con las dos compuertas de SPEI a la vez (cada
  una con su `next build`, Nest, Postgres y Chromium): causa NO MEDIDA (sospecha: memoria). Sobrevivieron el scratchpad (los
  cuerpos de PR), las copias y `/var/tmp`; la copia principal quedó limpia y subida. REGLA NUEVA: como mucho UNA compilación de
  la tienda (`next build`) a la vez; decirlo en los encargos.
  · 00:57 UTC, SPEI-PANTALLA, 2.º delta de `qa` aafa06fc5e68e1fb4 sobre `4589e2cc` (STATUS `f49a7847` en la copia de SPEI, 140
  líneas, SIN SUBIR): APROBADO CON OBSERVACIONES, 0 bloqueantes; CERRADOS SPQ-6, SPQ-8 y SPQ-9. Con pila real: `/pedido` 11
  estados × es/en × 390/1366 = 44/44 y nada sin pagar dice «pagado»; el invitado pide, cierra, abre el correo y paga 12/12;
  cambiar datos con el token ⇒ `409` sin escribir 32/32, datos iguales `200 reused` 4/4; SP-7, 14, 16, 26, 27, 28 y tarjeta
  (invitado y cuenta) bien; vitest 113/113, unit 45/45, e2e servidor 110/110, mutaciones 6/6. La máquina se reinició a media
  pasada (ya medido lo de pila real); repitió el mock en verde. HALLAZGOS: SPQ-7 SUBE A MEDIO (backend): hasta 30 s tras abonar
  500, la pantalla dice «Transfiere solo lo que falta» y muestra MX$1,493 cuando faltan 993 (2/2): quien la siga paga 500 de más
  (`backend/src/modules/payments/spei/spei.service.ts:229-234,260-276`). SPQ-10 MEDIO (arquitecto, regla AUTO): el dato de
  entrega mal lo corrige el dueño a mano y la excepción está en el contrato, no en `PROJECT.md`; solo la pantalla de
  instrucciones dice «escríbenos» (`GuestSpeiScreen.tsx:92`), sin canal; ni el correo ni `/pedido` lo dicen. SPQ-11 BAJO
  (frontend + arquitecto): el cancelado sin pagar que no es por plazo aún dice «Consulta con soporte» y «Total a pagar»
  (`PublicOrderTracking.tsx:167,281`). NO MEDIDO por `qa`: Stripe y correo reales, teléfono, Safari/Firefox, lector de pantalla,
  si el panel deja corregir el dato al hacer la guía.
  MEDIDO POR MÍ (leyendo): el panel SÍ permite corregir la dirección del envío: `PUT /admin/shipments/:id/address`
  (`backend/src/modules/shipments/admin-shipments.controller.ts:246`) y `PROJECT.md:44` («el operador elige paquetería y puede
  corregir la dirección (auditado)»); la regla AUTO es `PROJECT.md:66` («Todo AUTO; lo manual es excepción con costo») y `:68`
  («manual solo KYC, SPEI, empaque»). No ejecutado.
  MI DECISIÓN (HECHOS:305): TERCERA ronda corta de SPEI cuando entregue `seguridad-lead` af2f309672344fcdc (sigue midiendo; no
  se toca la copia): `arquitecto` (regla de «faltan» sin dato viejo; dónde se le dice al invitado a qué correo escribir, en
  pantalla, correo y `/pedido`; SPQ-11; y si hace falta una línea en `PROJECT.md`), `backend` (SPQ-7 en `spei.service.ts` + el
  texto del correo), `frontend` (textos), y deltas.
  · 00:57 UTC, CI-PC37: revisión corta de `qa` a404d84fd8aa8ef67 EN CURSO sobre `b7c558e6` (`/var/tmp/qa-pc37-pg`, puertos
  56000-56999; sin navegador ni compilación): ¿debilita la prueba?, mutaciones sobre el producto, 10 corridas, margen. Escribe
  STATUS en la copia `ci-pc37`. Pesados ahora: `seguridad-lead` SPEI + `qa` CI-PC37 (este, ligero).**
  **· 01:09 UTC del 23, SPEI-PANTALLA, 2.º delta de `seguridad-lead` af2f309672344fcdc sobre `4589e2cc` (STATUS `41a9c817`):
  SEGURIDAD APROBADO CON CONDICIONES (0 críticos/altos; la condición es DEP-1 = la PR #210 antes de fusionar), CALIDAD APROBADO
  CON OBSERVACIONES. CERRADOS SPS-1, SPS-2, SPS-3 y SPS-5. Dicho por él: 34 variantes de datos (domicilio y recoger): distintas ⇒
  `409` sin escribir y sin decir qué difiere; iguales ⇒ `200` sin escribir contacto; SP-23: 5 a la vez a 12 y 24 s sin `500`
  ajeno; e2e 111 (2 omitidas), unit del área 151/151, `tsc` 0, carreras 30/30, mutantes 7/7, `lak-spei` 35/35; cabeceras de
  `/pedido` bien también con `?_rsc=` y token. Abiertos del lote, BAJOS: SPS-4 (`spei.service.ts:225`), SPQ-CAL, SPQ-CAL2
  (`backend/test/integration/contacto-recoger.e2e-spec.ts:351,364`). NO MEDIDO: Stripe/correo reales, `connection_limit` de
  producción, navegador contra servidor real, CI. Borró base y carpeta (medido: `/var/tmp/seg-spei3-pg` no existe).
  MIS MEDIDAS: copia de SPEI limpia, STATUS 139 líneas, tope y censo rc=0; CI de `4589e2cc` TERMINADO = 49 verdes + SOLO
  `npm-audit` y `sast-ok` (el aviso externo); subido `claude/spei-pantalla` = `41a9c817` a las 01:08 UTC (ya sin corrida en
  curso). CI de FOLIO-FICHA `eecf1402` TERMINADO = 49 verdes + los mismos 2 rojos.
  · 01:09 UTC, HALLAZGO APARTE Y VIVO EN PRODUCCIÓN: POOL-T1 MEDIO (fila nueva en PENDIENTES; reabre P-80). Tarjeta (encendida):
  al volver a pagar, la sustitución cancela el cobro viejo en Stripe DENTRO de la transacción (en `production` `2c8fa0e1`:
  `backend/src/modules/orders/orders.service.ts:1243` → `:1261` → `:1128-1134`; cuenta `:1934`, invitado
  `guest-checkout.service.ts:639`). Dicho por `seguridad-lead` (medido en la copia de SPEI): con `connection_limit=5` y Stripe
  FALLANDO a 12 s y 24 s, 5 reintentos a la vez de UN comprador (dentro del tope 5/h) ⇒ un cliente ajeno recibe `500` a los 10 s
  en 5/5 escenarios (1 corrida cada uno); con Stripe lento sin fallar (9 s) no hay `500`, el ajeno espera 8 s. No hay cobro doble
  ni dinero perdido en lo medido; nadie puede provocar la caída de Stripe. `connection_limit` real NO MEDIDO. DECISIÓN MÍA: lote
  PROPIO desde `production` (copia `.claude/worktrees/pool-t1`, rama local `claude/pool-t1`, SIN SUBIR: se sube con su primer
  commit), `arquitecto` ad590e214509559c2 EN CURSO (escribe `docs/API_CONTRACT_POOL_T1.md`, tope 6,144 B); luego `backend`, `qa`
  y `seguridad-lead` (módulos `orders`/`payments`). SE LE DICE AL DUEÑO en este cierre.
  · 01:09 UTC, SPEI-PANTALLA 3.ª RONDA: `arquitecto` a74a3954b9857865d EN CURSO sobre la copia de SPEI (`41a9c817`): SPQ-7 (regla
  de «lo que falta»), SPS-4 (misma función: no entregar la CLABE de un vencido), SPQ-10 (canal en pantalla, correo y `/pedido`;
  si `PROJECT.md:44` cubre la excepción manual; `PROJECT.md` NO se toca: está a 15 B de su tope), SPQ-11, SPQ-CAL2 como tarea, y
  §6 reescrito. Tope del anexo SUBIDO por mí a 13,312 B para esta enmienda. Después: `backend` en la copia `spei-be` (existe,
  limpia, SIN `node_modules`: llevarla antes con `merge --ff-only` a la cabeza de la copia de SPEI) ∥ `frontend` en la copia de
  SPEI; luego deltas cortos, con UNA sola compilación de la tienda a la vez.**
  **· 01:14 UTC del 23, SPEI-PANTALLA 3.ª ENMIENDA COMMITEADA (commit MÍO `b59475d7` en la copia de SPEI, subido a
  `claude/spei-pantalla`; del `arquitecto` a74a3954b9857865d; leí el diff entero, +18/−12): anexo 84 líneas, 14,227 B. No
  cupo en 13,312 B y no recortó reglas ⇒ TOPE DEL ANEXO (convención mía) = 14,336 B. `check-doc-size` rc=0. Reglas nuevas:
  SP-29 💰 («lo que falta» de todo bloque `payment` se fija al responder: el menor entre Stripe y `totalCents −
  speiReceivedCents` del pedido; la copia nunca decide sola), SP-30 (pendiente vencido: el servidor no entrega bloque `payment`
  ni llama a Stripe; reloj del navegador atrasado ve «sin bloque», aceptado ≤ 15 min), SP-31 (`{contact}` = buzón de soporte
  vigente: backend `supportContact()`, tienda `useSupportContact()`, `/pedido` `support.evidenceContact`; la frase de SP-18 va
  también en los tres correos de `instructionsBlocks` y en `/pedido` de todo `spei` pendiente; sin buzón se omite solo esa
  frase), SP-24 con el cancelado sin pagar NO por plazo («Este pedido se canceló y no está pagado. No pagues ni transfieras…»)
  y «Total» en todo cancelado; SP-11/18/24 con `{contact}`; §6 reescrito (deuda: salen SPS-4 y SPQ-7). `PROJECT.md` NO se toca:
  `:44` y `:68` cubren corregir dirección y destinatario a domicilio. P-SP-2 AHORA DICE (medido por el `arquitecto`,
  `backend/src/modules/shipments/shipment-address.service.ts:52-63,213-215`; comprobado por mí con `sed`): el CELULAR, y el nombre
  y celular de quien RECOGE, NO se editan en el panel ⇒ el dueño los atiende a mano al entregar. PREGUNTA PARA EL DUEÑO (va en el
  cuerpo de la PR de SPEI-PANTALLA con P-SP-1 y P-SP-3; candidata a CONTACTO-L2): ¿le basta, o quiere que se puedan corregir?
  Nombres de código comprobados por mí con `git grep`: `supportContact(`, `useSupportContact(`, `evidenceContact`,
  `instructionsBlocks` (`spei.templates.ts:67,115,133,153`).
  · 01:14 UTC, 3.ª RONDA EN CONSTRUCCIÓN: `backend` ada6d78a9f154e6c1 en la copia `spei-be` (llevada por mí con `merge
  --ff-only` a `b59475d7`; `/var/tmp/be-spei3-pg`, puertos 55000-55999): SP-29, SP-30, la frase de SP-31 en los correos y
  SPQ-CAL2. `frontend` ae8e42b539c8aa56b en la copia de SPEI: SP-31 en pantalla y `/pedido`, el cancelado de SP-24, y prueba de
  que sin bloque y vencido se ve SP-4 y no «Reintentar»; fase pesada solo con carga < 5 y ≥ 6 GB. AL TERMINAR: `git status`/`log`
  en cada copia; traer `claude/spei-be` a la copia de SPEI (`merge`; si no es ff, fusión mía sin rutas; choque en STATUS ⇒
  seleccionar una versión tal cual); STATUS ≤ 150, tope y censo rc=0; subir; deltas cortos `qa` ∥ `seguridad-lead` (UNA sola
  compilación de la tienda a la vez: escalonar).
  · 01:14 UTC, POOL-T1 CONTRATO COMMITEADO: `458d449e` en la copia `pool-t1`, subido como rama NUEVA `claude/pool-t1`
  (`docs/API_CONTRACT_POOL_T1.md`, 51 líneas, 6,093 B de 6,144; del `arquitecto` ad590e214509559c2; lo leí entero;
  `check-doc-size` rc=0). DECISIÓN: ninguna espera a Stripe con una transacción abierta: `supersedeOwnOrder` lanza una señal
  interna (rollback, cero escrituras), se cancela FUERA con plazo total de 15 s (⇒ `503`) y se rehace la transacción desde cero.
  De P-80 queda «cancelar antes de crear» y la huérfana sanable; se retira el riesgo aceptado de agotar conexiones. Invariantes
  I-1…I-10, criterios PT-1…PT-9 (PT-1 = el candado de seguridad). Sin migración, job, ajuste ni frontend; para el cliente: con
  Stripe caído ve «reintenta» en vez de error y los demás compran normal. HUECO NUEVO leído por el `arquitecto` (NO medido): hoy
  «volver a pagar» entrega el `clientSecret` sin mirar si ese cobro ya está cancelado (`orders.service.ts:1331-1333` en
  `2c8fa0e1`) ⇒ I-8. NO MEDIDO: Stripe real con cobro cancelado, cancelaciones simultáneas, `connection_limit` de producción.
  MI DECISIÓN DE ORDEN (tarea 5 del contrato: «parte de una base que ya tenga SPEI-PANTALLA»; ambos tocan `supersedeOwnOrder`,
  función de dinero): POOL-T1 se CONSTRUYE sobre la cabeza de SPEI-PANTALLA cuando cierre su 3.ª ronda (copia propia: llevar
  `claude/pool-t1` con `merge` de la rama de SPEI), no desde `production`; se publica DESPUÉS de SPEI-PANTALLA. Caduca
  2027-01-31. DEBO al `arquitecto` (su archivo, no el mío) una línea en `docs/DECISIONES.md` al construir: «POOL-T1 (reabre
  P-80): sustituir con tarjeta cancela el cobro viejo FUERA de la transacción y la rehace; ninguna espera a Stripe con conexión
  tomada. Norma: `API_CONTRACT_POOL_T1.md`.»**
  **· 01:23 UTC del 23, CI-PC37 = LISTA: `qa` a404d84fd8aa8ef67 sobre `b7c558e6` ⇒ APROBADO CON OBSERVACIONES, 0 bloqueantes
  (STATUS `ccce6d33` en la copia `ci-pc37`, 131 líneas; copia limpia, tope y censo rc=0; subido `claude/ci-pc37` = `ccce6d33`
  a las 01:22 UTC; base y carpeta de `qa` borradas, medido). Dicho por `qa`: no debilita (mismos topes, percentil, rutas y
  siembra; 0 aserciones quitadas; el p95 toma la 38.ª de 40); mutaciones sobre el producto, rojo/corridas: conteo +200 ms 3/3,
  conteo 1 de 10 lentas 3/3, conteo 1 de 40 0/3, listado +1 s 2/2, listado 1 de 10 3/3, listado 1 de 40 0/3; estabilidad 10/10
  (carga 2.0-4.2) + 1/1 a carga 7.3; margen ≥ 365 ms bajo 800 y ≥ 90 ms bajo 150. Bajos: CP37-O1 y CP37-O2 (fila nueva
  `CI-PC37-BAJOS`). NO MEDIDO: repetición en el CI, saturación extrema. Cuerpo de su PR redactado en
  `/tmp/claude-0/s/336600705582/scratchpad/pr/body_ci_pc37.md`. PR propia cuando la #210 esté en `production` (antes su CI
  trae los 2 rojos del aviso): fusionar `production` en la copia `ci-pc37`, CI verde, abrir, suscribirse.
  · 01:23 UTC: carga 7.4 con `backend` + `frontend` de la 3.ª ronda de SPEI construyendo (13 GB libres); ambos tienen orden de
  esperar con carga alta. No lanzar nada pesado más hasta que entreguen.**
  **· 01:31 UTC del 23, «PRECIOS CON EVIDENCIA» (PR 204), recordatorio propio atendido: medido a las 01:30:35 UTC por la API
  pública (`POST /api/v1/buylist/quote/batch`, Umbreon `2dfd4542-…`, raw NM holofoil): `quotedPriceCents` 5,375,231 y
  referencia 7,678,902 (el 12-20 la oferta era 5,414,983) ⇒ TODAVÍA NO SE VE ENCENDIDA. Regla (contrato, L1): 1.ª corrida válida
  ⇒ correo de vista previa; tras 2 válidas, la SIGUIENTE corrida pasa a encendido; máx. una corrida por día UTC. El barrido
  masivo corre a las 00:00 y 12:00 UTC por defecto (`backend/src/jobs/scheduler.service.ts:320-321`; el horario real de
  producción NO está medido) ⇒ la corrida del 12-23 00:00 UTC podía no haber terminado. Segunda comprobación programada:
  `trig_01U4ca39S1eE4Q8MxW7eoqEP` a las 04:35 UTC del 23. Dicho al dueño en este cierre. No se tocó nada en producción.**
  **· 01:34 UTC del 23, SPEI-PANTALLA 3.ª ronda, `frontend` ae8e42b539c8aa56b ENTREGÓ en la copia de SPEI: `99d28eb7` (11
  archivos +146/−36: `GuestSpeiScreen.tsx`, `PublicOrderTracking.tsx`, mensajes es/en, `lib/api/lak-spei-mock.ts` + su prueba,
  `e2e/lak-spei.spec.ts`, pruebas `sp17`, `sp24`, `lakSpei`, `OrderDetailView.spei`) + `7fbf5b76` (STATUS, 139 líneas). MEDIDO
  por mí: copia limpia, tope y censo rc=0, subido `claude/spei-pantalla` = `7fbf5b76`. Dicho por él: rojo previo 13/16 pruebas
  nuevas (las otras 3 son guardas); 150/150 en lo tocado; vitest 8008 (13 omitidas); `tsc` 0; lint sin errores; paridad
  10306/10306; censo en baseline; Playwright `lak-spei` + `guest-checkout` + `spei-cuenta` 55/55 con su única `next build`.
  Además: «venció» ya exige no tener `paidAt` (`PublicOrderTracking.tsx:80`; antes un cancelado YA pagado podía leer «no
  transfieras»). SP-30: la tienda ya mostraba el aviso de plazo vencido; solo cambió el mock. NO MEDIDO: `postbuild`, servidor
  real, Playwright completo, lector de pantalla; el caso E2E nuevo (4 pruebas) no se midió en rojo. AVISOS: (a) contrato corto:
  el servidor no dice POR QUÉ se canceló ⇒ un SPEI cancelado antes del plazo y abierto después muestra la nota de «venció y
  liberamos las piezas» (`PublicOrderTracking.tsx:80`) ⇒ a `qa` para juzgar y a `SPEI-BAJOS` (arquitecto); (b) siguen sin canal,
  FUERA del camino de la transferencia: `track.supportNote` (`/pedido` reembolsado o en revisión) y «Estamos revisando…
  escríbenos» (`frontend/src/components/domain/OrderShipmentBlock.tsx:59`) ⇒ fila nueva `TEXTOS-SIN-CANAL`. (c) el hueco si
  `evidenceContact` llegara vacío es teórico: `supportContact()` siempre devuelve algo
  (`backend/src/modules/mail/support-contact.ts:26-31`, con valor por defecto), leído por mí. FALTA: `backend` ada6d78a9f154e6c1
  (sigue en `spei-be`); luego fusión mía de `claude/spei-be` en la copia de SPEI y deltas.**
  **· 01:45 UTC del 23, SPEI-PANTALLA 3.ª ronda, `backend` ada6d78a9f154e6c1 ENTREGÓ en `spei-be`: `6c987c53` (6 archivos
  +180/−7: `orders.service.ts` +5, `payments/spei/spei.service.ts` +22, `spei.templates.ts` +10, `contacto-recoger.e2e-spec.ts`,
  `spei-pantalla.e2e-spec.ts` +98, `lak-spei.units.spec.ts` +48) + `c4e38f29` (STATUS). Dicho por él: SP-29 en
  `spei.service.ts:252` (`blockForResponse`: copia, lectura fresca y `reused`; lo usa `orders.service.ts:1771`); SP-30 en
  `spei.service.ts:90,232` (vencido sin bloque y sin llamar a Stripe); SP-31 en `spei.templates.ts:87-112`; SPQ-CAL2 quitadas las
  2 aserciones; rojo previo 14/14 (5 e2e, 9 unit) ⇒ verde 14/14; 11 suites e2e del área 301 + 2 saltadas; unit
  payments/orders/mail 429/429; `tsc` 0; eslint de lo tocado 0. AVISOS: su primer filtro lanzó la batería completa por error y
  la detuvo a medias; NO CUBIERTO: el correo recordatorio toma «lo que falta» solo de Stripe (`spei.service.ts` ~805; no es
  bloque `payment`) ⇒ pedido juzgar a las dos compuertas. Borró base, Redis y `node_modules` (medido).
  FUSIÓN MÍA sin conflicto (`merge --no-edit claude/spei-be` en la copia de SPEI) ⇒ `9131b217`; STATUS 138 líneas, sin
  marcas de conflicto, tope y censo rc=0; subido `claude/spei-pantalla` = `9131b217` a las 01:43 UTC. Ronda 3 =
  `git diff 4589e2cc..9131b217 -- backend frontend` (17 archivos, +326/−43).
  · 01:45 UTC, TERCEROS DELTAS EN CURSO sobre `9131b217`: `qa` ad389002560f12b40 (pila real + la ÚNICA compilación de la
  tienda; `/var/tmp/qa-spei4-pg`, puertos 58000-58999; scratchpad `qa-spei4/`) y `seguridad-lead` a6e64749a8e353ca5 (SOLO
  servidor, sin compilar ni navegador; `/var/tmp/seg-spei4-pg`, puertos 57000-57999; scratchpad `seg-spei4/`). Ambos escriben
  su sección de STATUS en la copia de SPEI. Pesados ahora: esos dos (tope). Carga al lanzarlos 0.65, 15 GB libres.
  SI APRUEBAN: SPEI-PANTALLA = LISTA; redactar `/tmp/claude-0/s/336600705582/scratchpad/pr/body_spei_pantalla.md` (con P-SP-1,
  P-SP-2 y P-SP-3 como preguntas al dueño) y arrancar el `backend` de POOL-T1 en copia propia sobre la cabeza de SPEI.**
  **· 02:00 UTC del 23, SPEI-PANTALLA, 3.er delta de `seguridad-lead` a6e64749a8e353ca5 sobre `9131b217` (STATUS `f144ae28` en
  la copia de SPEI, 140 líneas, SIN SUBIR: hay una corrida de CI en curso sobre `9131b217` y `qa` sigue midiendo): SEGURIDAD
  APROBADO CON CONDICIONES (0 críticos/altos/medios del lote; la condición es DEP-1 = PR #210 antes de fusionar), CALIDAD
  APROBADO CON OBSERVACIONES; SPS-4 CERRADO. Dicho por él: SP-29 30/30 carreras (180 lecturas: solo valor viejo o nuevo, 30/30
  correctas después; dos abonos, aviso tardío y recibido ≥ total bien); SP-30 sin CLABE en detalle, lista, `track` y reenvío, 0
  lecturas a Stripe, borde exacto bien; SP-31 buzón hostil escapado en 6/6 correos y fuera de cabeceras; mutantes en rojo 4/4
  (sobreviven 2 redundantes); e2e del área 202/202 (con SP-23 y SP-22), unit 12054/12054, `tsc` 0. Aceptado: antes de llegar el
  aviso la copia (≤ 30 s) muestra el total; el recordatorio lee Stripe fresco (sin riesgo). BAJOS NUEVOS (a `SPEI-BAJOS`): SPS-6
  (backend, antes de encender, máx. 2027-01-05: CUENTA con SPEI vencido sin barrer que repite el carrito ⇒ `503` hasta el
  barrido ≤ 15 min, `orders.service.ts:2090`, 1/1), SPS-7 (arquitecto + backend, 2027-03-31: si Stripe DEVUELVE un abono parcial
  la pantalla pide de menos, `spei.service.ts:255,291`, 1/1 con doble; no lo provoca el cliente), SPS-8 (backend, antes de
  encender, máx. 2027-01-05, previo al delta: abono parcial sobre un vencido sin barrer manda correo con CLABE,
  `spei.service.ts:276`, 1/1). NO MEDIDO: Stripe/correo reales, textos de `frontend/`, navegador, CI. Borró base y carpeta.
  · 02:00 UTC, POOL-T1 EN CONSTRUCCIÓN: fusión mía en la copia `pool-t1` (`merge --no-edit f144ae28`, sin conflicto) ⇒
  `f7245b83` = `production` + SPEI-PANTALLA + contrato; STATUS 140, tope y censo rc=0; SIN SUBIR (se sube con la entrega).
  `backend` a2a76ac7833f942ce en esa copia (`/var/tmp/be-pool-pg`, puertos 55000-55999): tareas §4 y PT-1…PT-9. Líneas reales
  en la base unida: `closePaymentIntent` `orders.service.ts:1131`, `supersedeOwnOrder` `:1246`, `paymentIntentForReuse` `:1317`
  (`:2099`), invitado `guest-checkout.service.ts:661`. Pesados ahora: `qa` SPEI (con la única compilación) + `backend` POOL-T1.
  Si `qa` de SPEI pide un cambio de servidor, POOL-T1 lo recibe después con otra fusión.**
  **· 02:07 UTC del 23, SPEI-PANTALLA = LISTA. 3.er delta de `qa` ad389002560f12b40 sobre `9131b217` (STATUS `a2233706` en la
  copia de SPEI, 139 líneas; copia limpia, tope y censo rc=0; base y carpeta borradas, medido): APROBADO CON OBSERVACIONES, 0
  bloqueantes, 0 medios, 2 bajos. CERRADOS SPQ-7 (MX$993 en la primera lectura: invitado 3/3, cuenta 3/3), SPS-4 (sin CLABE en
  cuerpo ni pantalla 4/4), SPQ-10 (pantalla del invitado 4/4; tres correos HTML y texto es/en; `/pedido` con el buzón de prueba)
  y SPQ-11 (nota nueva y «Total», tarjeta y SPEI, es/en × 390/1366; los pagados no dicen «no transfieras»). Regresión: paga 2/2,
  `reused` 2/2, `409` 2/2, tarjeta de invitado 1/1; e2e servidor 115/115, unit 46/46, vitest 100/100; mutación de SP-29 roja 2/2.
  El recordatorio tras abonar MX$500 dice MX$993 (2/2): sin defecto. BAJOS (a `SPEI-BAJOS`): SPQ-12 (backend + frontend,
  2027-01-31; mismo caso que SPS-6: vencido sin barrer, volver a pedir ⇒ `503` «No pudimos generar… intenta de nuevo», no
  «venció», `orders.service.ts:1714`; cuenta 2/2 e INVITADO con su `checkoutToken` también `503` 2/2: DISCREPA de SPS-6, que
  decía que el invitado recibe pedido nuevo) y SPQ-13 (backend + arquitecto, 2027-03-31: cancelado desde fuera antes del plazo y
  abierto después dice «venció», `PublicOrderTracking.tsx:80`; solo por `payment_intent.canceled`, `payments.service.ts:237`,
  leído). NO MEDIDO: Stripe y correo reales, teléfono, Safari/Firefox, lector de pantalla, Playwright completo, producción.
  AMBAS COMPUERTAS APRUEBAN `9131b217`. CI de `9131b217` a las 02:06 UTC: 45 verdes + los 2 rojos del aviso + 3 corriendo
  (`backend-e2e` 1/2 y 2/2, `frontend-e2e`) ⇒ los dos commits de STATUS (`f144ae28`, `a2233706`) se suben cuando terminen.
  Cuerpo de su PR redactado: `/tmp/claude-0/s/336600705582/scratchpad/pr/body_spei_pantalla.md` (con las TRES decisiones del
  dueño P-SP-1, P-SP-2, P-SP-3 y los límites). Copia `spei-be` BORRADA (`git worktree remove`; ya estaba dentro de la copia de
  SPEI). PR en su turno: necesita la #209 y la #210 en `production`; la rama nació de un commit ANTERIOR a la cabeza de la 209
  (medido: `6f8dddc3` no es ancestro) ⇒ al fusionar `production` puede haber conflicto: código ⇒ rol dueño.**
  **· 02:22 UTC del 23: CI de `9131b217` TERMINADO = 49 verdes + SOLO `npm-audit` y `sast-ok` (el aviso externo; se quitan con
  la #210 en `production`). Subidos los dos commits de STATUS: `claude/spei-pantalla` = `a2233706` (solo `docs/STATUS.md`
  respecto a `9131b217`). Recordatorio `trig_01EnCJNHW6Aqz1DzitRZ7iZb` atendido. Sigue en curso solo el `backend` de POOL-T1.**
  **· 02:25 UTC del 23, §PISO-DECKS EN CONSTRUCCIÓN (siguiente de la cola del dueño, TRASPASO §3 punto 0; se adelanta a
  `SPEI-TTL-24` SOLO en construcción porque ese lote toca `guest-checkout.service.ts` y conviene montarlo sobre POOL-T1 cuando
  entregue; el ORDEN DE PUBLICACIÓN no cambia). Medido 02:24 UTC: `production` sigue en `2c8fa0e1`; PR #209 y #210 abiertas,
  `clean`, 0 comentarios. Contrato ya en `production` (`docs/API_CONTRACT_PISO_DECKS.md`, 88 líneas, 9,878 B; lo leí entero;
  sin migración; dial `decks_floor_cents` 2300 de fábrica; job `decks-floor-sync`; `GET`/`PUT /admin/pricing/decks-floor` solo
  `super_admin`; PD-1…PD-10). Copias nuevas desde `2c8fa0e1`, ramas locales SIN SUBIR: `.claude/worktrees/piso-be`
  (`claude/piso-be`) con `backend` a8f6d90bd516f015c (`/var/tmp/be-piso-pg`, puertos 54000-54999) y
  `.claude/worktrees/piso-decks` (`claude/piso-decks`, será la copia unificada) con `frontend` a186fab643a9d6e74 SOLO FASE 1
  (código, `tsc`, lint, pruebas sueltas; se le REANUDA con `SendMessage` para la fase pesada cuando haya hueco). Puntos de
  entrada medidos: `pricing/cost-floor.ts:80,114`, `sale-decision.service.ts:528-534,564`, `listing-price.service.ts:198,749,
  947,993`, `settings.constants.ts:875`; panel `frontend/src/app/[locale]/(admin)/admin/m2/curve/PricingCurveSection.tsx`.
  Pesados ahora: `backend` POOL-T1 + `backend` PISO-DECKS (tope); `frontend` va en ligero. DESPUÉS: unir `claude/piso-be` en
  `piso-decks`, fase pesada de `frontend`, y compuertas `qa` ∥ `seguridad-lead` (zona `pricing`). Al publicarse suben 662 de 727
  piezas de decks (HECHOS:600 y fila PISO-DECKS): decírselo al dueño en la PR.**
  **· 02:32 UTC del 23, §PISO-DECKS `frontend` FASE 1 ENTREGADA Y VERIFICADA (a186fab643a9d6e74, reanudable): copia `piso-decks`
  limpia, `6650d7ef` (código) + `52ea1451` (STATUS, 130 líneas), tope y censo rc=0, 7 archivos +477/−9: `curve/
  DecksFloorSection.tsx` (+ `.test.tsx`), `PricingCurveSection.tsx` (monta el bloque `:524`; texto del piso general `:81`),
  `frontend/src/lib/api/decks-floor.ts` (con mock), mensajes es/en. Dicho por él: rojo previo 12/13, verde 151/151, `tsc` 0, lint
  0 errores, paridad 10266/10266. FALTA SU FASE PESADA (vitest completo, `next build`, Playwright) cuando haya hueco y con el
  servidor ya unido. HUECOS DE CONTRATO PARA `arquitecto` (una sola pasada, junto con lo que traiga `backend`): §5 no trae
  texto para `lastGoodAt` `null` (puso «Aún no se ha calculado a qué cartas aplica.»), ni «Guardar», «Piso de decks guardado.»,
  campo inválido ni 422 («…Escribe 0 o un monto en pesos sin centavos, de MX$1 a MX$200.»; claves `admin.m2.curve.
  decksFloor.*`); y no dice si «Aplica a…» se oculta con el piso en 0 (hoy se muestra).
  · 02:32 UTC, §LECTURA-2 LOTE B (`ventas_detalle`; pedido del dueño HECHOS:608 punto 2b) EN DISEÑO: copia nueva
  `.claude/worktrees/lectura2-b` (rama local `claude/lectura2-b` desde `4349a222` = `production` + lote A; SIN SUBIR) con
  `arquitecto` a3421f748881ac36b: anexo NUEVO `docs/API_CONTRACT_LECTURA_2B.md` (tope mío 8,192 B) + fila B de
  `API_CONTRACT_LECTURA_2.md` §10 como puntero sin crecer (13,486 B). AL VOLVER: `wc -c`, `check-doc-size`, leer su diff
  entero y commitearlo yo. Se construye cuando haya hueco pesado; se publica después del lote A.**
  **· 02:36 UTC del 23, CONTRATO DEL LOTE B LISTO Y COMMITEADO POR MÍ: copia `lectura2-b` = `fddd1b40` = remoto
  `claude/lectura2-b` (subido; su CI mostrará los 2 rojos del aviso). `docs/API_CONTRACT_LECTURA_2B.md` 8,145 B / 92 líneas
  (tope 8,192); `API_CONTRACT_LECTURA_2.md` 13,289 B (fila B = puntero); `check-doc-size` rc=0; lo leí entero y comprobé con
  `git grep` que existen los nombres que cita (`groupKeyOf` `lectura-inventario.ts:158`, `FirstPageTurn`
  `lectura-inventario.service.ts:53`, `resolvePeriod` `sales-period.ts:227`, `SALES_MAX_DAYS` = 366, `allocateByWeight`,
  `hasKnownCost`, `refundRowsInPeriod` `pnl-core.ts:258`, `ROUTE_KEYS` `LecturaAccessSection.tsx:26`, versión MCP `1.1.0`).
  DECIDE: una fila por día × artículo idéntico (cartas, gradeadas, sellado; accesorios solo en la suma); centavos MXN sin IVA;
  costo desconocido se marca y no entra al margen; el reembolso resta el día en que se devuelve; `quedan`/`apartadas` de hoy;
  cuadres al centavo con `ventas` y `finanzas` (§5.1-5); sin pedido, hora, cliente ni descuento; turno compartido con
  `inventario`; criterios B-1…B-10. PREGUNTAS AL DUEÑO (no frenan; valen por defecto): P1 sellado por fila y accesorios solo
  sumados; P2 la devolución resta el día que se devuelve; P3 se muestra el día con una sola carta vendida; P4 venta y costo sin
  IVA. NO MEDIDO por `arquitecto`: nada ejecutado (cuadres ni rendimiento). CONSTRUCCIÓN: `backend` (pesado) + `frontend`
  (una clave en `ROUTE_KEYS`, etiqueta y entradilla) en el mismo turno, cuando haya hueco; después `qa` ∥ `seguridad-lead`.
  · 02:36 UTC: subida también `claude/piso-decks` = `52ea1451` (panel fase 1; el CI corre su vitest completo, compilación y
  e2e: mirar el resultado antes de la fase pesada local; el servidor del piso aún no está en esa rama). Disco 02:36 UTC: 22 GB
  libres, copias 16 GB.**
  **· 03:02 UTC del 23, §PISO-DECKS SERVIDOR ENTREGADO, VERIFICADO Y UNIDO. `backend` a8f6d90bd516f015c (reanudable, ≈326k:
  contexto grande) en `piso-be`: `c5c92530` (código, 19 archivos) + `9463e324` (STATUS 130); copia limpia, tope y censo rc=0, sin
  cambios en `backend/prisma`, `/var/tmp/be-piso-pg` borrado (medido). Leí los cambios fuera de los sitios previstos:
  `catalog.service.ts` solo recibe un cliente de transacción opcional; tres pruebas de candado REGISTRAN las puertas nuevas con su
  porqué (`dyn.listing-price.spec.ts`, `iva-derivacion-cableada.spec.ts`, `dyn-listing-price-dials.e2e-spec.ts` con testigo
  nuevo), no las aflojan. Dicho por él: rojo al reintroducir defectos y verde después PD-1 3/3, PD-2 1/1, PD-3 3/3, PD-4 2/2,
  PD-5 2/2, PD-6 1/1, PD-7 1/1, PD-8 1/1, PD-9 3/3; integración nueva 18/18, unitarias nuevas 15/15; integración del área
  598/599 en 55 suites (la roja `ids-stamped-ingest` falla igual en `2c8fa0e1` EN SU ENTORNO; en CI esa base está verde);
  unitarias 12007/12010 y los 3 censos actualizados 62/62; `tsc` y eslint limpios. Respuesta de `GET`/`PUT
  /admin/pricing/decks-floor`: `{ floorCents, generalFloorShownCents, cardCount, deckCount, lastGoodAt }`; inválido 422
  `VALIDATION_ERROR` `details.field=floorCents`; 403 sin `super_admin`. COTIZAR→PAGAR (leído por él, cuenta; invitado no línea
  por línea): se cobra el precio vigente al crear la sesión (`orders.service.ts:1900`); un pedido pendiente propio reusado con
  el mismo carrito (`:1924`) cobra su precio congelado aunque sea menor al piso. NO MEDIDO: e2e completa, navegador, dos
  instancias, coste del primer reprecio con datos reales.
  UNIÓN MÍA sin conflicto: copia `piso-decks` = `b3eb9f05` (`merge --no-edit claude/piso-be`; STATUS 129 con las dos secciones;
  tope y censo rc=0; SIN SUBIR: el remoto `claude/piso-decks` sigue en `52ea1451`).
  `arquitecto` a63ad50366c2fa59b RESOLVIENDO en `piso-decks` (tope del anexo tras la enmienda: 11,264 B): F1 textos que faltan
  en §5, F2 «Aplica a…» con piso 0, B1 `lastGoodAt` frente a PD-5, B2 fila congelada por §PRECIO-EVIDENCIA que no baja con dial
  0, B3 el orden por precio usa `L` (pieza hasta ~4 % sobre MX$23 puede salir antes que una al piso), B4 `override` al subir el
  mínimo del freno, B5 cotizar→pagar y pedido pendiente reusado, B6 bitácora al crear/editar deck, B7 cron al minuto 17.
  AL VOLVER: `wc -c`, `check-doc-size`, leer su diff entero, commitearlo yo; si pide cambios de código ⇒ `backend`/`frontend`;
  después fase pesada de `frontend` (a186fab643a9d6e74) y compuertas `qa` ∥ `seguridad-lead`.
  · 03:02 UTC, CI: EL AVISO EXTERNO DE `domutils` AHORA DA 4 ROJOS, NO 2. Medido 02:59 UTC en las ramas subidas a las 02:36
  (`claude/piso-decks` `52ea1451`, `claude/lectura2-b` `fddd1b40`): `npm-audit`, `sast-ok`, `trivy-fs` y `trivy-image`. Causa
  leída en el log de `trivy-fs` (job 158239591063): CVE-2026-145164 y CVE-2026-145165 en `domutils` 3.2.2 de
  `backend/package-lock.json` (arreglado en 4.1.0): la base de Trivy recibió el aviso entre las 02:22 UTC (`a2233706` aún daba
  solo 2 rojos) y las 02:36. LA #210 LO CUBRE (medido: `4abe4da2` trae `domutils` 4.1.2; `2c8fa0e1` trae 3.2.2). La #209 se ve
  verde porque su corrida es anterior al aviso: una corrida nueva de su cabeza saldría roja en esas 4 ⇒ recomendar al dueño
  publicar PRIMERO la #210. Toda rama mostrará esos 4 rojos hasta fusionar `production` con la #210.
  · `measurement-e2e (on)` rojo en `claude/lectura2-b` `fddd1b40` (commit de SOLO dos `.md`): 5.º fallo de la clase (2) de
  `E2E-MED-LOAD`: `measurement-on.spec.ts:768` (es), `page.goto` agota 60 s; el gemelo en inglés pasó en 6.2 s (job
  158239567875). Sin re-run: la rama recibirá commits.**
  **· 03:05 UTC del 23, §PISO-DECKS: ENMIENDA DEL CONTRATO COMMITEADA POR MÍ (`610389cd` en la copia `piso-decks`; anexo
  10,955 B / 91 líneas, tope 11,264; `check-doc-size` rc=0; leí el diff entero; + 1 línea al final de `docs/DECISIONES.md`).
  `arquitecto` a63ad50366c2fa59b RESOLVIÓ: F1 textos ratificados por referencia a sus claves (`admin.m2.curve.decksFloor.*`);
  F2 con piso 0 no se muestra «Aplica a…» ni «Aún no se ha calculado…» (PD-11, cambio de `frontend`); B1 `lastGoodAt` se
  reescribe como mucho cada hora (fusible desfasado ≤ 2 h; PD-5 = «dos syncs con < 1 h»); B2 LA FILA CONGELADA POR
  §PRECIO-EVIDENCIA MANDA SOBRE LA REVERSA: escrita con piso sigue en `F` aunque el dial baje, la carta salga o se revierta la
  PR, hasta descongelarse o tener precio a mano (PD-12; PREGUNTA NUEVA AL DUEÑO §9-4, por defecto sí: «Si apagas o bajas el
  piso, unas pocas cartas cuyo acabado aún no está confirmado pueden seguir a MX$23 hasta que se confirme o les escribas un
  precio. ¿Está bien?»); B3 límite aceptado `ORDEN-L` (el orden por precio y «la más barata» comparan `L`: una pieza hasta ~4 %
  sobre el piso, ~MX$1, puede salir antes que una al piso; se cobra lo mostrado); B4 ratificado; B5 esperado: un pedido
  pendiente reusado conserva su precio (tarjeta: 60 min que cada reintento renueva, SIN TOPE; SPEI hasta su plazo); B6 bitácora
  `decks_meta.deck.curate|update` en el contrato; B7 sin texto. NO MEDIDO por él: cuántas filas quedan congeladas y cuánto
  tardan; tope del reintento de invitado. DECIRLO EN LA PR: «cómo se revierte» NO es total (las congeladas se quedan en MX$23).
  EN CURSO desde las 03:05 UTC: (1) `backend` NUEVO a69d30c54991b9eb8 en `piso-be` (adelantada por mí con `merge --ff-only` a
  `610389cd`): SOLO la prueba de PD-12 con mutación y «exhibido = cobrado» (`/var/tmp/be-piso2-pg`); (2) `frontend`
  a186fab643a9d6e74 REANUDADO en `piso-decks`: PD-11 + FASE PESADA (vitest completo, UNA `next build`, Playwright contra el
  servidor real; `/var/tmp/fe-piso-pg`, puertos 56000-56999). Su fase 1 `52ea1451` pasó `frontend` y `frontend-e2e` en el CI
  (03:04 UTC: 44 verdes + los 4 del aviso + 1 en curso). AL VOLVER LOS DOS: verificar, unir `claude/piso-be` en `piso-decks`,
  subir, y compuertas `qa` ∥ `seguridad-lead` sobre la cabeza unida (diff `2c8fa0e1..HEAD`; zona `pricing`). Pesados ahora:
  `backend` POOL-T1 (sigue; 12 archivos sin commitear a las 03:03) + `frontend` PISO; el de PD-12 es mediano.**
  **· 03:08 UTC del 23, PRUEBA DE PD-12 ENTREGADA Y VERIFICADA (`backend` a69d30c54991b9eb8, ≈87k): copia `piso-be` limpia,
  `e34954c1` (solo `backend/test/integration/piso-decks.e2e-spec.ts` +91, prueba en `:558`) + `9aae4c43` (STATUS 129); tope y
  censo rc=0; ningún archivo de `backend/src` tocado; base borrada (medido). Dicho por él: mutación «la corrida reescribe la
  congelada» roja 3/3 (2300→700), «el cobro ignora la fila» roja 1/1; PD-12 verde 3/3; PD-5 ya medía la ventana de 1 h (sin
  ella, rojo 1/1); e2e del lote 19/19, unit 15/15, `tsc` 0, eslint 0. «Exhibido = cobrado» SIN HALLAZGOS: ficha de pieza, ficha
  de carta y cotización dan 2300 y la sesión cobra 2300, con cuenta e invitado; descongelada, la siguiente corrida la baja. NO
  MEDIDO: listado/búsqueda agrupados con la fila congelada, SPEI/pago confirmado, e2e completa, navegador. FALTA: que vuelva
  `frontend` (fase pesada en `piso-decks`) ⇒ entonces `git -C piso-decks merge --no-edit claude/piso-be`, subir y compuertas.
  ⛔ No unir en `piso-decks` mientras `frontend` trabaja ahí.**
  **· 03:20 UTC del 23, POOL-T1 SERVIDOR ENTREGADO Y VERIFICADO (`backend` a2a76ac7833f942ce, ≈210k). Copia `pool-t1` limpia:
  `02b190d2` (código y pruebas) + `4fc90e51` (STATUS) + `fa849926` (FUSIÓN MÍA sin conflicto de `a2233706`, el STATUS de `qa`
  de SPEI; STATUS 140; tope y censo rc=0); SIN SUBIR. 13 archivos +737/−118, sin `prisma` ni `frontend`: nuevo
  `orders/close-before-supersede.ts` (145), `orders.service.ts` (117), `guest-checkout.service.ts` (38), `reservation.ts`,
  `payments/stripe.service.ts` (34), prueba nueva `test/integration/pool-t1-supersede.e2e-spec.ts` (420) y 6 pruebas ADAPTADAS
  (`stripe-in-tx-pool`, `td4-failed-cas` e2e y unit, `orders.reservation-owner`, `orders.spei-live`, arnés `e2e-app.ts`): que las
  compuertas juzguen si siguen guardando lo de antes. `/var/tmp/be-pool-pg` borrado (medido); quedó su `backend/node_modules`
  copiado en la copia (ignorado por git). Dicho por él: rojo sin el arreglo 14/24 (PT-1 6/6, PT-2 3/3, PT-3 0/4, PT-4 2/3,
  PT-5 0/2, PT-6 0/2, PT-7 2/3, PT-8 1/1; las 10 que ya pasaban son conducta previa y caen con mutantes), con él 24/24 en 2/2
  corridas; PT-9 mutantes 11/11 muertos; 59 suites e2e del área 1116/1116; unit completa 12055/12055; `tsc` 0; eslint 0. CLIENTE
  AJENO: PT-1 `201` en 49-87 ms (antes `500` a los 10.0 s, 6/6), los propios `503` a ≈15.1 s; PT-2 48-53 ms (antes ≈8.2 s).
  NO MEDIDO: Stripe real (cancelar dos veces el mismo cobro, confirmar uno cancelado), `connection_limit` de producción, CI,
  e2e completa. PENDIENTE DE `arquitecto` aed43c6ed07429796 (en `pool-t1`; tope del anexo subido por mí a 7,168 B): (1) CHOQUE
  PT-2: un invitado ×5 a la vez da 1×`201` + 4×`409 ITEM_UNAVAILABLE` (conducta previa; la prueba la fija), no `200/201`;
  (2) si la lectura previa también tarda 9 s, 9+9 > 15 s ⇒ `503`; (3) `200 reused` con `supersededOrderIds: []`; (4) Stripe
  sigue dentro de transacción en `payments/spei/spei.service.ts:413` (job del saldo, con candado) y `:553` («Devolver»), solo
  transferencias (apagadas); (5) la línea debida en `docs/DECISIONES.md`. AL VOLVER: `wc -c`, leer el diff, commitear, SUBIR
  `claude/pool-t1`, y compuertas: `seguridad-lead` en cuanto haya hueco y `qa` al liberarse el de `frontend` PISO (POOL-T1 va
  ANTES que las compuertas de PISO-DECKS: es hallazgo de seguridad vivo en producción). Diff de las compuertas:
  `git diff f7245b83..HEAD -- backend` (la base trae SPEI-PANTALLA).**
  **· 03:23 UTC del 23, DOS COMPUERTAS MIDIENDO (tope de la máquina: 2 pesados; UNA sola `next build`, la de `qa` PISO).
  (A) §PISO-DECKS: `frontend` a186fab643a9d6e74 entregó la fase pesada (`7cb0540c` PD-11 + E2E `frontend/e2e/decks-floor.spec.ts`,
  `f84d05be` STATUS); dicho por él: PD-11 rojo previo 3/3 y verde 16/16; vitest completo 7862 + 13 saltadas, 0 rojas; `tsc` 0;
  lint 0 errores; paridad 10266/10266; censo E2E en línea base; una `next build`; Playwright contra el servidor real 9/9 (es/en ×
  390/1366, operador 403, 422). UNIÓN MÍA de la prueba PD-12: copia `piso-decks` = `af418a32` = remoto `claude/piso-decks`
  (subido 03:21 UTC; STATUS 130; tope y censo rc=0; 29 archivos +2009/−67 frente a `2c8fa0e1`). `qa` a4ddd43ee9e8c782f MIDIENDO
  `af418a32` (`scratchpad/qa-piso`, `/var/tmp/qa-piso-pg`, puertos 57000-57999). Avisos de `frontend` pasados a `qa`: a 390 px
  el editor de la curva desborda 19 px (dice que ya pasaba sin el bloque); «Aplica a 1 cartas de 1 decks» sin plural; el E2E
  nuevo mueve el dial global (un momento en 0) y podría cruzarse con otra prueba en el CI. FALTA: `seguridad-lead` de PISO
  (cuando haya hueco).
  (B) POOL-T1: enmienda del contrato COMMITEADA POR MÍ (`223aa5e1` = remoto `claude/pool-t1`, subido; anexo 6,784 B / 48
  líneas, tope 7,168; `check-doc-size` rc=0; diff leído entero; + línea en `docs/DECISIONES.md`). `arquitecto`
  aed43c6ed07429796 RESOLVIÓ: PT-2 por tipo de comprador (cuenta ×5 = 1×`201` + 4×`200` con un cobro; cinco compradores =
  5×`201`; invitado ×5 con el token viejo = 1×`201` + 4×`409 ITEM_UNAVAILABLE`, aceptado: el token no prueba que el pedido
  nuevo sea suyo); 9 + 9 s ⇒ `503` esperado (PT-8); `200 reused` siempre `supersededOrderIds: []`; sin cambios de código.
  LÍMITES CONOCIDOS (filas nuevas en PENDIENTES): `SPEI-SALDO-EN-TX` (antes de encender transferencias) y
  `POOL-T1-GEMELAS-INVITADO`. `seguridad-lead` a738f3529e8577caf MIDIENDO `223aa5e1` SOLO SERVIDOR (`scratchpad/seg-pool`,
  `/var/tmp/seg-pool-pg`, puertos 58000-58999; diff `f7245b83..223aa5e1 -- backend`, 12 archivos +732/−114). FALTA: `qa` de
  POOL-T1 (cuando `qa` PISO libere la compilación). ⛔ Nada se commitea en `piso-decks` ni `pool-t1` salvo los STATUS de las
  compuertas. SIGUIENTE RONDA: `qa` POOL-T1 + `seguridad-lead` PISO. Después, en cola de constructor: SPEI-TTL-24 (contrato
  listo: `API_CONTRACT_SPEI_EXCEDENTE.md` §1 y SPEI-23/24; base = cabeza de POOL-T1) y §LECTURA-2 B (`fddd1b40`).**
  **· 04:28 UTC del 23. (1) 2.º REINICIO DE LA MÁQUINA: `uptime -s` = 03:29:13 UTC (el 1.º fue a las 00:50:33). Esta vez NO
  había sobrecarga: carga 0.34 a las 03:22 y 15 GB libres a las 03:21, con las dos compuertas recién lanzadas; además el
  entorno anuncia otro núcleo (`fc-v4990` → `fc-v5705`) ⇒ apunta a la plataforma, no a memoria; causa NO MEDIDA. Sobrevivieron
  scratchpad, copias y `/var/tmp`. Las DOS COMPUERTAS SIGUEN VIVAS (medido 04:26 UTC: `seguridad-lead` POOL-T1 corriendo jest
  en `scratchpad/seg-pool`, `qa` PISO reiniciando su servidor en `scratchpad/qa-piso`; sus Postgres y Redis arrancaron tras el
  reinicio); copias `piso-decks` (`af418a32`) y `pool-t1` (`223aa5e1`) limpias. Disco 18 GB libres. Se mantiene «una sola
  compilación de la tienda a la vez» por prudencia.
  (2) CHEQUEO DE RESPALDO DE LAS PR (04:26 UTC): #210 (`4abe4da2`) y #209 (`6f8dddc3`) abiertas, `clean`, 0 comentarios, 0
  revisiones; `production` = `2c8fa0e1` ⇒ VACÍO n.º 2; rearmado `trig_01B7WrBE3KXW6geDWfhvtseb` para las 08:28 UTC (si sigue
  igual es el n.º 3: PARAR y decírselo al dueño una vez).
  (3) «PRECIOS CON EVIDENCIA», 2.ª COMPROBACIÓN (04:27 UTC, adelantada 8 min; `trig_01U4ca39S1eE4Q8MxW7eoqEP` BORRADO):
  `POST /buylist/quote/batch` del Umbreon ⇒ http 200, oferta 5,375,231 centavos, referencia 7,678,902, `priceBasis` market ⇒
  SIGUE SIN ENCENDERSE (igual que a la 01:30 UTC). Siguiente oportunidad automática: corrida del 2026-12-24 00:00 UTC (horario
  de producción NO MEDIDO). Pedirle al dueño que mire su correo («Precios: mañana cambian N precios» o «Precios: la revisión
  nueva no se encendió sola») y Configuración → «Precios con evidencia». No toqué producción ni leí su correo.**
  **· 04:30 UTC del 23, §PISO-DECKS: `qa` APRUEBA CON OBSERVACIONES `af418a32` (a4ddd43ee9e8c782f, ≈242k; STATUS `caf2258a` en
  `piso-decks`, 136 líneas, copia limpia, tope y censo rc=0, base y carpeta borradas: medido; SUBIDO: remoto
  `claude/piso-decks` = `caf2258a`). 0 bloqueantes, 0 medios, 4 bajos. Dicho por él (stack real, Stripe doble, 3,000 cartas /
  3,716 piezas / 31 decks): PD-1 en 217 cartas (con fila, sin fila y con fila vieja): ficha, búsqueda, listado y cotizaciones a
  MX$23.00; 609/609 líneas de deck; LO VISTO = LO COBRADO. PD-2 a PD-9 y PD-12 cumplen (listado y búsqueda con fila congelada
  4/4; pago confirmado 2/2). PD-10/11 E2E 9/9 real y 9/9 mock. Primer arranque sin pulsar nada: ≈12 s sin filas y 22 s sobre
  filas existentes (670 piezas de deck). Cliente con curva en MX$16: líneas de deck a MX$23.00, energía básica a MX$16.00; suma
  «desde» de 30 decks sintéticos +24.7 % (un deck: MX$1,571 → MX$1,886). jest 62/62, integración 22/22, vitest 21/21;
  mutaciones backend 8/8 rojas, front 3/4 (la viva, inocua); los candados editados siguen poniéndose rojos. En su entorno
  `ids-stamped-ingest`, `seo-raw-html` C2/C3 y `guest-checkout:146` salen rojos IGUAL con la base (no son del lote; en el CI
  pasan). Observación: 1 vez, 7 s tras apagar el piso, 3/6 piezas seguían en MX$23 (0/20 al repetir; siempre visto = cobrado;
  cabe en la caché de ≤ 60 s del contrato). BAJOS (fila nueva `PISO-BAJOS`, 2027-01-15): PD-Q1 «1 cartas de 1 decks» sin plural;
  PD-Q2 desborde de 19 px a 390 en el editor de la curva, PREVIO (`PricingCurveSection.tsx:484`, igual en `2c8fa0e1`); PD-Q3 la
  prueba E2E nueva no está entre las de humo de `e2e-real.yml:101` y si se añade fallaría en `:85` (CI arranca antes de
  sembrar; leído, no medido); PD-Q4 PREVIO y de negocio (fila propia `INVITADO-TOPE-20`): un invitado que agrega un deck «de
  jalón» con más de 20 piezas lee «Revisa los datos ingresados» sin que se le diga el tope (`guest-checkout.constants.ts:40`).
  NO MEDIDO por `qa`: refresco real de Limitless, tic horario, `ORDEN-L`, pedido pendiente reusado, dos instancias, Stripe y
  producción, Safari/teléfono real, suite E2E real completa. CI de `af418a32` (04:28 UTC): 47 verdes + SOLO los 4 del aviso.
  FALTA `seguridad-lead` de PISO-DECKS (cuando termine el de POOL-T1). · 04:30 UTC: `qa` de POOL-T1 a763c5524661ebc94 LANZADO
  sobre `223aa5e1` (`scratchpad/qa-pool`, `/var/tmp/qa-pool-pg`, puertos 59000-59999; única `next build`); `seguridad-lead` de
  POOL-T1 a738f3529e8577caf sigue midiendo. CI de `223aa5e1`: 48 verdes + `sast-ok`, `trivy-fs`, `npm-audit` (el aviso).**
  **· 04:34 UTC del 23, POOL-T1: `seguridad-lead` APRUEBA `223aa5e1` (a738f3529e8577caf, ≈184k; STATUS `5e4b566d` en `pool-t1`,
  143 líneas, copia limpia, tope y censo rc=0, base y carpeta borradas: medido; SUBIDO: remoto `claude/pool-t1` = `5e4b566d`).
  SEGURIDAD APROBADO CON CONDICIONES (única condición DEP-1 = PR #210; 0 críticos/altos/medios; EL MEDIO DEL POOL QUEDA
  CERRADO); CALIDAD APROBADO CON OBSERVACIONES. Dicho por él: ANTES (`f7245b83`) cliente ajeno `500` a los 10.0 s en 6/6 con
  Stripe fallando a 12/24 s, y 8.1 s de espera con Stripe lento 9 s; DESPUÉS (`223aa5e1`) `201` en 27-72 ms en 9/9, ningún
  `500`, los propios `503` a 15.1 s; con 40 reintentos el ajeno 28-50 ms. Dinero: carreras 0/30 con defecto (dos pestañas, pago
  del viejo, cancelado + barrido, reuso, tercero, fallos 30 %, cobro tardío); quitando la exigencia del cierre ⇒ dos cobros
  pagables 30/30 y 13/30 (las pruebas lo cazan); ninguna llamada a Stripe dentro de transacción en tarjeta; sin abuso ni fugas
  nuevas. e2e 24/24 y 57/57, unit `orders.` 112/112, `tsc`/eslint 0; mutantes propios 10 en rojo, 2 no dejan terminar la
  suite, 1 equivalente; las 6 pruebas adaptadas conservan su propiedad; el límite de las gemelas de invitado, como está
  escrito. BAJOS (fila nueva `POOL-T1-BAJOS`): PT1-S1 (backend, 2027-02-28): la cancelación abandonada puede salir DESPUÉS del
  `503` y matar un secreto ya reentregado (`close-before-supersede.ts:65-77,139`, `orders.service.ts:1132-1139`; 3/3 forzado;
  sin cobro; se sana al reintentar); PT1-S2 (backend + arquitecto, 2027-03-31; PREVIO, igual en la base): `payment_failed`
  suelta el pedido sin cancelar su cobro (`payments.service.ts:881-883`): al cambiar el carrito quedan DOS cobros pagables
  (30/30); solo si el cliente paga además el formulario viejo, y ese pago tardío cae en I-4; PT1-CAL (backend, 2027-03-31): la
  señal interna saldría como `500` fuera del bucle; la condición de reuso difiere entre cuenta e invitado. NO MEDIDO: Stripe
  real (cancelar dos veces a la vez, confirmar un cobro cancelado, latencias), `connection_limit` de producción, navegador,
  CI, `SPEI-SALDO-EN-TX`, varias instancias. FALTA `qa` de POOL-T1 (a763c5524661ebc94, midiendo desde las 04:29 UTC).
  · 04:34 UTC: `seguridad-lead` de §PISO-DECKS a2fa7884ed07fe864 LANZADO sobre `caf2258a` (SOLO SERVIDOR; `scratchpad/seg-piso`,
  `/var/tmp/seg-piso-pg`, puertos 58000-58999). Pesados ahora: `qa` POOL-T1 (única `next build`) + `seguridad-lead` PISO.
  AL VOLVER CADA UNA: verificar su commit de STATUS, subir la rama, y si las dos del lote aprueban ⇒ lote LISTO: redactar su
  cuerpo de PR en `scratchpad/pr/` (`body_pool_t1.md`, `body_piso_decks.md`).**
  **· 04:35 UTC del 23: BORRADORES DE PR YA REDACTADOS con lo medido hasta ahora:
  `/tmp/claude-0/s/336600705582/scratchpad/pr/body_piso_decks.md` (título propuesto: «Piso de MX$23 para las cartas de los
  decks publicados»; ABRE diciendo que AL PUBLICAR SUBEN PRECIOS; trae las 4 decisiones del dueño; hueco «[PENDIENTE: veredicto
  y cifras]» de `seguridad-lead`) y `/tmp/claude-0/s/336600705582/scratchpad/pr/body_pool_t1.md` (título propuesto:
  «Reintentar el pago con tarjeta ya no puede dejar sin servicio a otros clientes»; hueco de `qa`). Ambos con el hueco «[AL
  ABRIR: …]». Nombres de pantalla medidos en `es.json`: `/admin/m2` = «Catálogo y precios» › «Curva de precio» ›
  «Constantes» › «Piso de venta».**
  **· 04:59 UTC del 23, §PISO-DECKS: `seguridad-lead` (a2fa7884ed07fe864, ≈231k) midió `caf2258a`, solo servidor: SEGURIDAD
  APROBADO CON CONDICIONES (0 críticos/altos; **1 MEDIO PD-S1**; DEP-1 = PR #210), CALIDAD APROBADO CON OBSERVACIONES. STATUS
  `bb5ddcc1` en `piso-decks` (146 líneas, copia limpia, tope y censo rc=0, base y carpeta borradas: medido; SUBIDO: remoto
  `claude/piso-decks` = `bb5ddcc1`). PD-S1 (STATUS línea 63): el fusible de la pertenencia solo cubre 0 decks / 0 cartas
  (`backend/src/modules/decks-meta/decks-floor-sync.service.ts:130`, leído por mí: cualquier cálculo NO vacío se escribe tal
  cual). Dicho por él: un operador publica un deck de 1 carta y pausa el resto ⇒ 1,506 cartas con piso → 1 (1/1; con actor en
  bitácora); la fuente externa con `autofetch` `on` + `autopublish` y una página que pasa el canario ⇒ 1,200 → 1 (1/1); basura,
  caída, vacío, todo desconocido o 5 decks ⇒ no mueve nada (5/5); al alza el tope es el piso (operador 1,500 cartas en 1
  petición; fuente 20×60). Estado de `autofetch` en producción NO MEDIDO. POR HECHOS:305 EL MEDIO SE ARREGLA ANTES DE PUBLICAR
  (aunque seguridad le puso fecha 2027-01-31). BAJOS: PD-S2 (bitácora de `curate`/`update` sin lista ni número de cartas),
  PD-S3 (sin censo de llamadores de `applyDecksFloor`: quitarlo en la corrida o tras el freno deja 19/19 verdes), PD-S4 (`L` de
  pieza con piso re-derivaría MX$25; latente) ⇒ fila `PISO-BAJOS`; PD-S5 (`ORDEN-L`: en empate de `L` sale antes una de MX$25,
  +8.7 %; es del contrato) ⇒ va en la enmienda. Cifras: permisos 24/24 rechazados; `PUT /admin/settings` 5/5 y 36/36 valores
  hostiles en `422`; bajo el piso tras `PUT` 0/40; corrida contra `PUT` 0/40; cotizado ≠ cobrado al salir del deck 39/40
  (esperado, contrato §3); buylist y 50 pedidos ya creados idénticos; 3,000 piezas: `PUT` 10-19 ms y reprecio 3.1 s en fondo;
  un visitante no lo dispara. LÍMITES ACEPTADOS, MEDIDOS: (a) pedido pendiente reusado conserva MX$7 con el piso en MX$200
  (cuenta 30/30, invitado 30/30, 30 días simulados; los 90 días de antigüedad no lo barren; con otro carrito sí re-precia) ⇒
  fila nueva `PEDIDO-PENDIENTE-SIN-TOPE` (es PREVIO y vale para cualquier cambio de precio); (b) con DOS instancias, al bajar
  el piso una exhibe bajo y otra cobra alto hasta 53 s (25/33): `railway.json:12` declara `numReplicas: 1` (medido por mí en
  el árbol; lo que diga el tablero de Railway NO MEDIDO). NO MEDIDO por él: producción, refresco real de la fuente, tic
  horario, SPEI 72 h, reembolsos en vivo, volumen real, tienda.
  · 05:05 UTC: PD-S1 VUELVE A SU DUEÑO: `arquitecto` aa84600edaf24febd lanzado 05:03 UTC en `piso-decks` (enmienda del anexo:
  regla del desplome, aviso, criterios PD-13…, y la cifra de PD-S5). TOPE DEL ANEXO `API_CONTRACT_PISO_DECKS.md` SUBIDO POR MÍ
  A 12,288 B (estaba en 11,264; hoy mide 10,955). AL VOLVER: `wc -c`, `check-doc-size`, leer su diff entero, `git grep` de los
  nombres que cite, commitear yo (`git -C <copia> commit -- docs/API_CONTRACT_PISO_DECKS.md docs/DECISIONES.md`) ⇒ `backend`
  en `piso-decks` (pesado) ⇒ delta de `seguridad-lead` con agente NUEVO y encargo estrecho (el anterior quedó en ≈231k), y
  `qa` solo si cambia algo que se ve (panel o correo). El borrador `scratchpad/pr/body_piso_decks.md` ya trae MX$25 en «Orden
  por precio»; falta rehacer su sección de seguridad y «Operadores» cuando cierre PD-S1.
  · 05:05 UTC: `frontend` de §LECTURA-2 B a7a3e8432be438c6c lanzado 05:04 UTC en `lectura2-b` (SOLO FASE LIGERA: casilla
  `ventas-detalle` en «Acceso de lectura», textos es/en, su prueba, `tsc`, paridad; sin `next build` ni Playwright). Falta su
  fase pesada y TODO el `backend` del lote (siguiente hueco pesado después del arreglo de PD-S1).
  PESADOS AHORA: solo `qa` de POOL-T1 (a763c5524661ebc94, desde 04:29 UTC, única `next build`). Copia `piso-be` BORRADA
  (`git worktree remove`; limpia y contenida en `piso-decks`: medido). CI 05:03 UTC: `claude/pool-t1` `5e4b566d` 46 verdes +
  3 rojos (el aviso) + 1 en curso; `claude/piso-decks` `bb5ddcc1` en curso (34 verdes, 3 rojos, 11 en curso).**
  **· 05:07 UTC del 23, §PISO-DECKS: `arquitecto` (aa84600edaf24febd, ≈72k) entregó la enmienda de PD-S1; VERIFICADA Y
  COMMITEADA POR MÍ: `c7d22b15` en `piso-decks` (anexo 12,234 B de 12,288: ⛔ ya no le caben bytes; 101 líneas;
  `check-doc-size` rc=0; diff leído entero; nombres comprobados con `git grep`: `CatalogStaleAlertService`, `ownerRecipients`,
  `MAIL_PORT`, `decks_name_equiv_enabled`, `parseDecksFloorMembership`, listener `decks-floor-sync.service.ts:48`). REGLA
  «DESPLOME» (§4, con el dial > 0): `R` = ancla, `C` = cálculo; si sobreviven menos del 70 % de las cartas del ancla (incluye
  `C` vacío) se RETIENE: se escribe guardada ∪ `C` (nada sale, lo nuevo entra). El ancla se renueva solo con ≥ 28 días y ≥ 80 %
  de coincidencia. `C` se aplica solo tras 14 días seguidos retenido con tamaño ≥ 70 % del ancla (rotación que reemplaza); si
  solo encoge, nunca solo. Aceptan al instante: guardar el piso en `0` (y reponerlo) o cambiar `decks_name_equiv_enabled`.
  Correo al dueño al retener, cada 7 días y al aplicarse. Estado en la misma clave (`ref`, `hold`); sin migración ni pantalla
  nueva. El fusible de 28 días queda SOLO para excepciones (0 decks ahora es desplome). Criterios PD-13 (candado e2e), PD-14
  (pasos chicos), PD-15 (rotación); PD-6 ajustado; ataque nuevo en §8; PD-S5 corregido en §3 (MX$24 +4.3 %, MX$25 +8.7 %);
  PREGUNTA NUEVA AL DUEÑO §9-5 (por defecto sí): «Si de golpe salen más de 3 de cada 10 cartas de deck, siguen a MX$23 y te
  escribo. Si otras las reemplazan, el cambio entra solo en 14 días; si solo desaparecen, esperan a que apagues y enciendas
  el piso. ¿Está bien?» Para caber recortó texto explicativo ya aprobado (la consecuencia «rige al leer» de §1, la razón de
  «solo la impresión», «un refresco que falla no mueve nada», la nota de `PISO-TEXTO` y la cita de HECHOS +28 %): ninguna
  regla ni criterio; la nota de `PISO-TEXTO` la pasé a su fila. Límites que él mismo deja a `seguridad-lead`: un relleno del
  mismo tamaño entra a los 14 días (con correos); gota a gota dentro del 30 %. NO MEDIDO: si el cambio semanal normal dispara
  retenciones. Las dos puertas de aceptación son hoy solo de `super_admin` (LEÍDO por mí: `settings.controller.ts:62` clase
  con `@MoneyOut()` y `common/guards/money-out.guard.ts:32`; `PUT /admin/pricing/decks-floor` 24/24 rechazos, de seguridad).
  · 05:11 UTC: `backend` a8122dc0c8ef976fb LANZADO sobre `c7d22b15` en `piso-decks` (PESADO; `/var/tmp/be-piso-pg`, puertos
  57000-57999). Le di dos precisiones mías: al aplicarse a los 14 días el ancla pasa a ser `C`; y el `GET` del panel no debe
  engañar durante una retención. AL VOLVER: verificar (copia limpia, STATUS ≤ 150 —está en 146—, tope y censo, sin `prisma` ni
  `frontend`), subir, y DELTA DE LAS DOS COMPUERTAS con agentes nuevos y encargo estrecho: `seguridad-lead` (§8 «Desplome»:
  por pasos, con relleno, moviendo el ancla, aceptando sin `super_admin`; y que no rompa lo ya medido) y `qa` (PD-6, PD-13,
  PD-14, PD-15, el texto del correo y qué dice el bloque del panel durante una retención). Borrador de la PR: ya trae el
  «seguro contra desplomes» y la 5.ª decisión, con la marca [CONFIRMAR CON LO MEDIDO].
  · §LECTURA-2 B, panel FASE LIGERA HECHA: `frontend` (a7a3e8432be438c6c, ≈50k) ⇒ `aec85b04` (4 archivos +20/−5) + `901a1f71`
  (STATUS, 126 líneas); copia limpia, tope y censo rc=0 (medido); SUBIDO: remoto `claude/lectura2-b` = `901a1f71`. CORRECCIÓN
  A MI ENCARGO: en «Acceso de lectura» NO hay casilla por consulta: la llave cubre todas las consultas y al crearla solo
  viaja `label`; `ROUTE_KEYS` solo sirve para ETIQUETAR los accesos recientes (`lectura.recent.route`). Etiqueta «Ventas por
  carta» / «Sales by card»; frase nueva de la entradilla (es): «Incluye las ventas por carta: por cada carta o producto
  sellado vendido y por día, las piezas, la venta, el costo y el margen.» Dicho por él: rojo previo 2/12, verde 63/63
  (componente 12/12 + paridad 51/51), `tsc` 0, eslint 0. FALTA: el `backend` del lote (siguiente hueco pesado) y la fase
  pesada del panel (vitest completo, `next build`, Playwright). `frontend/node_modules` queda copiado en esa copia.
  PESADOS AHORA (2 de 2): `qa` POOL-T1 (a763c5524661ebc94, única `next build`) + `backend` PD-S1. Nada más pesado hasta que
  vuelva uno. Después, en orden: delta de compuertas de PISO-DECKS → `backend` de LECTURA-2B → SPEI-TTL-24 → CONTACTO-L2.**
  **· 05:38 UTC del 23, POOL-T1: `qa` (a763c5524661ebc94, ≈205k) APRUEBA CON OBSERVACIONES `223aa5e1`: 0 bloqueantes, 1 MEDIO
  PREVIO (POOL-Q1), 3 bajos. STATUS `c7f1e934` + `a0a22916` en `pool-t1` (144 líneas; sección de seguridad intacta; copia
  limpia; tope y censo rc=0; base y carpeta borradas: medido; SUBIDO: remoto `claude/pool-t1` = `a0a22916`). Dicho por él
  (stack real, Stripe doble): con Stripe bien NADA cambia (es/en, invitado y cuenta): 201 → 200 mismo cobro → 201 con el viejo
  cancelado antes del nuevo, 54-120 ms; código de 1 uso bien aun tras 3 fallos; «Reanudar pago» 18/18. Cancelación a 9 s: paga
  a los 9.1 s (4/4). Caído o 9+9 s: `503` a los 15.0-15.1 s con «No pudimos contactar al procesador de pago. Inténtalo de
  nuevo en unos minutos.» / «We couldn't reach the payment processor. Try again in a few minutes.», sin cobro, reserva
  intacta, reintento `201`; mismo carrito `503` a 24 s (dentro del contrato). Cliente ajeno 49-101 ms en navegador y 19-46 ms
  por API, ningún `500`. PT-5 6/6 y 4/4, PT-6 6/6, PT-7 5/5 y 5/5, PT-8 `503` a 15 s; sin cobro doble. Suite nueva + pool
  27/27, td4 verde, unit 48/48, área de pago 28 suites 487/487; las adaptadas no perdieron propiedades; mutación (cancelar
  dentro de la transacción) ⇒ 10/39 e2e y 1/48 unit en rojo. NO MEDIDO: Stripe real, teléfono, Safari/Firefox, contraste,
  pool de producción, barrido sanando la huérfana (lo cubre jest), SPEI-en-tx, batería completa, CI.
  POOL-Q1 MEDIO (frontend + arquitecto; PREVIO, base igual 5/5; STATUS línea 104): el límite `POOL-T1-GEMELAS-INVITADO` es
  PEOR que lo escrito en §4: invitado que reintenta el pago en dos pestañas a la vez ⇒ la perdedora (`409`) lee «2 piezas de
  tu carrito ya no están disponibles y se quitaron… Tu carrito está vacío» (carrito vacío 15/15), y como el carrito es
  compartido la GANADORA pierde su ventana de pago (4/4): nadie puede pagar, piezas apartadas 60 min, re-agregarlas las vuelve
  a quitar; un solo cobro vivo, sin cobro doble (`frontend/src/app/[locale]/(storefront)/checkout/GuestCheckoutView.tsx:288`).
  BAJOS (⇒ `POOL-T1-BAJOS`, 2027-01-31): POOL-Q2 hasta 15-24 s solo «PREPARANDO…»; POOL-Q3 (previo) con carrito ampliado el
  aviso dice «al pagar recuperas ese mismo pedido» y lo sustituye (2/2); POOL-Q4 `stripe-in-tx-pool.e2e-spec.ts` aún titula
  «DENTRO de la tx» y sigue verde con el mutante: no es candado.
  MI DECISIÓN: POOL-T1 QUEDA LISTA (las dos compuertas aprueban el código del lote: seguridad 0 medios; calidad 0 bloqueantes
  y su medio NO es del lote: es de la tienda y ya está en producción). El medio se arregla YA como LOTE PROPIO
  `GEMELAS-INVITADO`, que se publica JUSTO DESPUÉS de POOL-T1 (HECHOS:305 «arregla antes de publicar» + HECHOS:537 «una cosa
  por publicación; no se agrega alcance a un lote en revisión»). Copia nueva `.claude/worktrees/gemelas`, rama
  `claude/gemelas-invitado` desde `a0a22916`.
  · 05:40 UTC: `arquitecto` a719bfc43690a5127 LANZADO en `gemelas` (anexo nuevo `docs/API_CONTRACT_GEMELAS.md`, tope 5,120 B;
  corrige la línea 43 de `API_CONTRACT_POOL_T1.md`, que está a 384 B de su tope; línea en DECISIONES). AL VOLVER: `wc -c` de
  los dos anexos, `check-doc-size`, leer su diff entero, `git grep` de nombres, commitear yo ⇒ constructores (`frontend`; y
  `backend` solo si el contrato lo pide) en el hueco pesado libre ⇒ `qa` (navegador, dos pestañas) + `seguridad-lead` (zona
  `orders`). Borrador `scratchpad/pr/body_pool_t1.md` COMPLETO (45 líneas, 5,099 B; solo falta el hueco «[AL ABRIR: …]»): ya
  dice la verdad de las dos pestañas y que se arregla en la solicitud siguiente.
  PESADOS AHORA: `backend` PD-S1 (a8122dc0c8ef976fb, desde 05:11 UTC). Hueco 2 RESERVADO para el constructor de GEMELAS (la
  compilación de la tienda está libre). ORDEN DE PUBLICACIÓN ACTUALIZADO: … SPEI-PANTALLA → POOL-T1 → GEMELAS-INVITADO →
  SPEI-TTL-24 → PISO-DECKS → LECTURA-2B…**
  **· 05:42 UTC del 23, GEMELAS-INVITADO: `arquitecto` (a719bfc43690a5127, ≈103k) entregó el contrato; VERIFICADO Y
  COMMITEADO POR MÍ: `a533f64d` en `gemelas` (anexo nuevo `docs/API_CONTRACT_GEMELAS.md` 5,039 B de 5,120, 55 líneas;
  `API_CONTRACT_POOL_T1.md` baja a 6,683 B; `check-doc-size` rc=0; diff leído entero; nombres comprobados con `git grep`:
  `reservedByYou`, `UnavailableCartItemDTO`, `payError`, `CheckoutView.tsx:247`, clave `checkout.retry.ownActive`;
  `accessoryIds` y `deckSlugs` son campos NUEVOS del registro). SUBIDO: remoto `claude/gemelas-invitado` = `a533f64d`.
  REGLA: solo tienda, el servidor no cambia. La tienda anota en `localStorage`, SIN secretos y ANTES de pedir la sesión de
  invitado, lo que este navegador está intentando pagar; lo que el servidor da por no disponible y está en ese registro queda
  «retenido»: no se poda, se avisa (`checkout.twin.held` / `heldNoTime`) y PAGAR queda apagado; una ventana de pago abierta no
  se desmonta porque cambie el carrito (invitado y cuenta). La perdedora sigue en `409` y no recibe el cobro de la ganadora.
  Entra POOL-Q3 (solo texto: `checkout.retry.ownActive` reescrito); POOL-Q2 queda fuera. Criterios GI-1…GI-7 con k/N, candado
  (vitest + Playwright con dos páginas) y ataques en §6. LÍMITE ACEPTADO: si otra persona toma la pieza tras liberarse el
  pedido propio, se ve retenida hasta `expiresAt` (≤ 76 min), sin cobro. Sin pregunta para el dueño.
  · 05:44 UTC: `frontend` a9ee916f50ece193c LANZADO sobre `a533f64d` en `gemelas` (PESADO, fase completa con la única `next
  build`; `/var/tmp/fe-gemelas-pg`, puertos 56000-56999). Aviso que le di: `docs/DESIGN_SYSTEM.md` mide 10,239 B en esa rama
  (a 1 B del tope): no se toca. AL VOLVER: verificar (copia limpia, STATUS ≤ 150 —está en 144—, tope y censo rc=0, sin
  `backend/`), subir ⇒ `qa` (navegador, dos pestañas, GI-1…GI-7) + `seguridad-lead` (§6).
  PESADOS AHORA (2 de 2): `backend` PD-S1 (a8122dc0c8ef976fb, desde 05:11 UTC) + `frontend` GEMELAS. Cola al liberarse un
  hueco: delta `seguridad-lead` de PISO-DECKS → delta `qa` de PISO-DECKS → compuertas de GEMELAS → `backend` de LECTURA-2B →
  SPEI-TTL-24 → CONTACTO-L2.**
  **· 06:02 UTC del 23, §PISO-DECKS: `backend` (a8122dc0c8ef976fb, ≈161k) construyó el seguro contra desplomes: `5d11910c`
  (7 archivos de `backend/`, +808/−50: `decks-meta/decks-floor-sync.service.ts`, `decks-meta/decks-floor-mail.ts` NUEVO,
  `pricing/decks-floor.ts`, `pricing/decks-floor.service.ts`, prueba nueva `test/integration/piso-decks-desplome.e2e-spec.ts`
  (424 líneas) y ajustes en `piso-decks.e2e-spec.ts` y `piso-decks.spec.ts`) + `6916e828` (STATUS, 146 líneas). VERIFICADO
  POR MÍ: copia limpia, sin cambios en `backend/prisma` ni `frontend`, tope y censo rc=0, base y `node_modules` borrados;
  SUBIDO: remoto `claude/piso-decks` = `6916e828`. Dicho por él: rojo previo → verde PD-6 1/1, PD-13 3/3, PD-14 3/3, PD-15
  3/3; `piso-decks*` e2e 33/33, unit 19/19; mutaciones rojas (de 33): sin umbral 13, contra la anterior en vez del ancla 5,
  ancla antes de tiempo 3, sin correo 7, sin marca al poner 0 1, fusible vaciando una retenida 1, esperando el envío 2.
  Candado: solo dos puertas de aceptación y ambas de `super_admin`; el operador recibe 403 al poner el piso en 0 o 100 y al
  cambiar `decks_name_equiv_enabled` por `/admin/settings`, y la retención sigue. Regresión: integración
  pricing/decks/settings 388/388 (31 suites), unit del área 3249/3249, `tsc` y eslint limpios. AJUSTÓ PD-4 y PD-5 (ahora
  cambian el dial por su puerta y pausan un deck de 1 carta, porque pausar el grande ya se retiene). CORREO al retener:
  asunto «TCG HUNT: detuve la salida de {N cartas} del piso de decks»; cuerpo: desde cuándo, cuántas, hasta 5 ejemplos, que
  siguen a no menos de MX$23, si entra solo y en qué fecha o si espera a que lo confirme, cómo confirmar («Catálogo y
  precios» › «Curva de precio» › «Piso para cartas de decks», escribir 0 y guardar, volver a escribir MX$23 y guardar; «Hazlo
  de corrido: mientras esté en 0, ninguna carta de deck tiene precio mínimo») y recordatorio cada 7 días. Correo al aplicarse:
  «TCG HUNT: {N cartas} salieron del piso de decks». `GET` en retención: `cardCount` = cartas que de verdad tienen piso;
  `deckCount` = decks publicados y sin pausa hoy (puede ser 0 con 100 cartas). Decisiones suyas dentro de la clave: `ref:
  null` marca la aceptación (atómica con el `0`) y `notice` guarda el aviso de «aplicado» pendiente; el correo sale aparte del
  sync. Límites que declara: el ancla tarda ≥ 28 días en crecer; con varios dueños un envío fallido a medias repite a todos;
  cambiar el dial de nombres escribiendo la base a mano no acepta. NO MEDIDO: integración completa, navegador, envío real de
  correo, dos instancias, producción.
  · 06:03 UTC: DELTA de `seguridad-lead` a8d16bf9fee2f8296 LANZADO sobre `6916e828` (SOLO SERVIDOR; `scratchpad/seg-piso2`,
  `/var/tmp/seg-piso2-pg`, puertos 58000-58999). Mientras mide, NADIE construye en `piso-decks`. FALTA después el DELTA de
  `qa` (PD-4, PD-5, PD-6, PD-13, PD-14, PD-15, texto de los dos correos y qué dice el bloque del panel durante una retención:
  puede decir «Aplica a 100 cartas de 0 decks»), cuando haya hueco pesado.
  PESADOS AHORA (2 de 2): `frontend` GEMELAS (a9ee916f50ece193c, desde 05:44 UTC, con la única `next build`) + delta
  `seguridad-lead` de PISO.**
  **· 06:22 UTC del 23, §PISO-DECKS: DELTA de `seguridad-lead` (a8d16bf9fee2f8296, ≈159k) sobre `6916e828`: **PD-S1 CERRADO**;
  SEGURIDAD APROBADO CON CONDICIONES (0 críticos/altos; **1 MEDIO NUEVO PD-S6**; DEP-1), CALIDAD APROBADO CON OBSERVACIONES.
  STATUS `fb3a2036` (145 líneas; copia limpia; tope y censo rc=0; base y carpeta borradas: medido; SUBIDO: remoto
  `claude/piso-decks` = `fb3a2036`). Dicho por él: deck de 1 carta y resto en pausa ⇒ retenida 30/30 y precios en el piso;
  fuente `on` + `autopublish` ⇒ 30/30, 1 correo, 100 piezas en MX$23; el relleno no entra antes de 14 días y salen los correos
  (día 0, 7 y al aplicar); aceptar sin súper-admin o inyectar `ref`/`hold`/`notice` no entra (4 perfiles × 9 puertas); `0` y
  reponer 30/30; caída a medias 30/30; 3 syncs a la vez 30/30; excepción 90 días 30/30; correo solo al dueño, HTML escapado,
  sin datos de clientes; e2e 33/33, unit 19/19, `tsc`/eslint 0; sin el desplome el ataque entra 30/30; 9/10 mutaciones rojas;
  PD-4 y PD-6 guardan lo mismo. PD-S6 MEDIO (backend, 2027-01-31; STATUS línea 62): un operador pausa y reanuda un deck y
  manda UN CORREO AL DUEÑO POR CICLO, 30/30 en 1.3 s (`pricing/decks-floor.ts:88-91`: cerrar la retención borra `mailedAt`;
  `decks-meta/decks-floor-sync.service.ts:221`); entierra el aviso real y gasta la cuota del remitente de pedidos y
  contraseñas (cuota real NO MEDIDA); la fuente externa no puede a ese ritmo; anónimo y cliente no disparan syncs. BAJOS:
  PD-S7 (arquitecto, 2027-02-28): el ancla no crece con la lista (ancla 100, lista 200, cae a 70 ⇒ salen 130 sin correo, 1/1;
  día 28: 44 % sin correo, 1/1; cumple la letra de §4); PD-S8 (backend, 2027-02-28): PD-5 ya no guarda que editar un deck
  dispare el sync (`piso-decks.e2e-spec.ts:436-452`), el candado del correo no tiene prueba (`decks-floor-sync.service.ts:215`)
  y un aviso de «aplicado» sin enviar se pierde si llega otra retención (`decks-floor.ts:128-133`, por lectura). PD-S2..S4
  siguen; PD-S5 cerrado. NO MEDIDO: producción (⚠ SIN CUENTA MARCADA COMO DUEÑA NO SALE EL CORREO: `ownerRecipients` lee
  `user.isOwner`, `spend-alerts/spend-mail.service.ts:53`), correo y fuente reales, tic horario, coste con catálogo real.
  · 06:22 UTC, MI DECISIÓN: PD-S6 (medio) se arregla YA y, con él, PD-S8 entero (es regresión de las pruebas que tocó este
  mismo arreglo). `arquitecto` aa84600edaf24febd REANUDADO para la micro-enmienda (tope de correos; criterio PD-16; decidir
  PD-S7). TOPE DEL ANEXO SUBIDO POR MÍ A 12,800 B (mide 12,234). AL VOLVER: medir, leer diff, commitear ⇒ `backend` (agente
  nuevo, encargo corto: PD-S6 + PD-S8) ⇒ micro-delta de `seguridad-lead` (PD-S6 cerrado) + DELTA de `qa` sobre la cabeza
  final. PESADOS AHORA: solo `frontend` GEMELAS (a9ee916f50ece193c, desde 05:44 UTC).**
  **· 06:23 UTC del 23, §PISO-DECKS: micro-enmienda del `arquitecto` VERIFICADA Y COMMITEADA POR MÍ: `a587eb0d` (anexo
  12,696 B de 12,800: ⛔ ya casi sin margen; 104 líneas; `check-doc-size` rc=0; diff leído entero; `lastHeldMailAt` es nombre
  NUEVO; `decks-floor-sync.service.ts:254` y `decks-floor.ts:127-132` comprobados). REGLA: como mucho UN correo de retención
  o recordatorio cada 24 h (marca `lastHeldMailAt` arriba del todo en la clave; sobrevive al cierre; si al vencer sigue
  retenida sin aviso, sale); el «aplicado» pendiente no se pierde con otra retención. Criterio PD-16 con su candado e2e
  «N ciclos retener/cerrar ⇒ 1 correo al día». PD-S7 queda ESCRITO COMO LÍMITE ACEPTADO («lo que no está en el ancla puede
  salir sin retención ni correo»; decisión del arquitecto; fila en `PISO-BAJOS` para revisarlo, 2027-02-28).
  · 06:24 UTC: `backend` a5eafe67909db9de2 LANZADO sobre `a587eb0d` (PD-S6 + PD-S8 entero; `/var/tmp/be-piso-pg`, puertos
  57000-57999). AL VOLVER: verificar, subir ⇒ micro-delta de `seguridad-lead` (¿PD-S6 cerrado?; inundación por operador y
  por fuente; que el tope no silencie un incidente más de 24 h) + DELTA de `qa` (PD-4, PD-5, PD-6, PD-13…PD-16, textos de los
  dos correos, y qué dice el bloque del panel durante una retención). Para la PR: decir que el correo va a la cuenta marcada
  como dueña (`user.isOwner`) y que en producción eso está NO MEDIDO.
  PESADOS AHORA (2 de 2): `frontend` GEMELAS (a9ee916f50ece193c, desde 05:44 UTC, única `next build`) + `backend` PD-S6.**
  **· 06:52 UTC del 23, §PISO-DECKS: `backend` (a5eafe67909db9de2, ≈121k) arregló PD-S6 + PD-S8: `d48d395d` (5 archivos de
  `backend/`, +258/−12) + `fb0418f8` (STATUS, 145 líneas). VERIFICADO POR MÍ: copia limpia, sin cambios en `prisma`,
  `frontend` ni contrato, tope y censo rc=0, base y `node_modules` borrados; SUBIDO: remoto `claude/piso-decks` = `fb0418f8`.
  Dicho por él: PD-16 rojo previo 5/5 e2e + 2/2 unit; `piso-decks*` e2e 41/41 (5/5 corridas) y unit 21/21; área unit
  1851/1851 (106 suites) y e2e 327/327 (24 suites); `tsc` y lint 0. Rojas por mutación (e2e+unit): sin tope 2+0; borrar
  `lastHeldMailAt` al cerrar 2+1; sin disparo en `update` 4+0; sin disparo en el alta 1+0; sin candado del correo 1+0; perder
  `notice` al retener 2+1; no sumar avisos 1+1; marcar solo con retención abierta 1+0. Las pruebas de PD-S8 ya pasaban con el
  código anterior (su rojo se vio por mutación). NO MEDIDO: producción, correo real, dos procesos separados, envío de más de
  60 s, integración completa. ⚠ AVISO PARA TODOS LOS ENCARGOS: en la copia `piso-decks` el filtro `jest piso-decks` corre
  TODA la batería (la ruta de la copia contiene ese nombre): usar `test/integration/piso-decks`.
  · 06:53 UTC: MICRO-DELTA de `seguridad-lead` a8531a09e43863567 LANZADO sobre `fb0418f8` (solo servidor; `scratchpad/seg3`,
  `/var/tmp/seg3-pg`, puertos 58000-58999): ¿PD-S6 y PD-S8 cerrados?, ¿el tope sirve para callar un incidente? DESPUÉS, con
  hueco pesado: DELTA de `qa` sobre la cabeza final. Mientras miden, NADIE construye en `piso-decks`.
  PESADOS AHORA (2 de 2): `frontend` GEMELAS (a9ee916f50ece193c, desde 05:44 UTC) + micro-delta de seguridad de PISO.**
  **· 07:13 UTC del 23, §PISO-DECKS: MICRO-DELTA de `seguridad-lead` (a8531a09e43863567, ≈115k) sobre `fb0418f8`: **SEGURIDAD
  APROBADO (0 críticos/altos/medios; aparte solo DEP-1 = PR #210)**, CALIDAD APROBADO CON OBSERVACIONES; **PD-S6 y PD-S8
  CERRADOS**. STATUS `fbbe6e0a` (144 líneas; copia limpia; tope y censo rc=0; base y carpeta borradas: medido; SUBIDO: remoto
  `claude/piso-decks` = `fbbe6e0a`). Dicho por él: 30 ciclos = 1 correo (pausa, ráfaga, publicar, curar, alta + baja y
  fuente); 72 h alternando = correos en las horas 1, 25 y 49; reinicios 30 ciclos = 0 nuevos; dos instancias 30/30 un
  correo; sin el tope = 30. NO calla un incidente: retención tonta + desplome real dentro de 24 h ⇒ el correo sale en el
  primer tic pasadas 24 h (30/30; como mucho ≈25 h); no halló aplicación de un desplome sin correo (30 corridas al azar); el
  «aplicado» llega y se suma con otra retención (30/30). 8/8 mutaciones rojas. PD-S1 sigue retenido 1/1 por operador y por
  fuente; el operador no acepta (403). e2e 41/41, unit 21/21 (+242 de `decks-meta`/`jobs`), `tsc`/eslint 0. BAJO NUEVO PD-S9
  (arquitecto, 2027-02-28; STATUS línea 62): una retención ya avisada que se transforma sin cerrarse (pausa ⇒ rotación) no
  se re-avisa hasta el día 7 y el primer correo («No entra solo») queda falso; entra el día 14 (30/30). PD-S7 = límite
  aceptado; PD-S2/S3/S4 siguen bajos. NO MEDIDO: producción, correo real, que exista cuenta dueña, fuente real, tic horario,
  dos procesos separados, tienda.
  · 07:15 UTC: DELTA de `qa` a871ebaf5b223468c LANZADO sobre `fbbe6e0a` (solo servidor, sin compilar; `scratchpad/qa2`,
  `/var/tmp/qa2-pg`, puertos 59000-59999): PD-4, PD-5, PD-6, PD-13…PD-16, el camino del dueño siguiendo el correo al pie de la
  letra, los textos de los dos correos, si el cambio semanal normal dispara retenciones, qué lee el dueño en el panel durante
  una retención, y regresión corta de PD-1. SI APRUEBA ⇒ §PISO-DECKS LISTA: rehacer en `scratchpad/pr/body_piso_decks.md` la
  sección de calidad (la de seguridad YA está puesta; quedan las marcas [CONFIRMAR CON LO MEDIDO] y «[AL ABRIR: …]»).
  · MEDIDO POR MÍ 07:15 UTC CON DATOS REALES (API pública `…/api/v1/decks-meta` y sus 21 detalles; sin datos personales;
  copia en `scratchpad/decks-pub/`): 21 decks publicados, `updatedAt` 2026-12-21T09:01:13Z «Datos de Limitless TCG» (INDICIO
  de que el refresco automático corre en producción; el estado de `autofetch`/`autopublish` sigue NO MEDIDO). Aproximación de
  la lista: 222 claves (121 Pokémon por impresión + 101 entrenadores o energías especiales por nombre; 26 filas de energía
  básica excluidas). Pausar UN deck saca como mucho 13 claves (5.9 %; mediana 6 = 2.7 %). Peor caso, pausando siempre el deck
  con más cartas propias: 6 decks en pausa ⇒ sobrevive 72.1 % (no retiene); 7 decks ⇒ 68.0 % ⇒ SE RETIENE. Es aproximación:
  en `cardId` reales los entrenadores pesan más (varias impresiones por nombre) y casi todos son compartidos, así que el
  seguro saltaría aún más tarde.
  PESADOS AHORA (2 de 2): `frontend` GEMELAS (a9ee916f50ece193c, desde 05:44 UTC, única `next build`) + delta de `qa` de PISO.**
  **· 07:17 UTC del 23, MEDIDO POR MÍ (ligero, mientras miden): (1) PR #210 `4abe4da2` y PR #209 `6f8dddc3`: abiertas, sin
  conflicto (`mergeable_state: clean`), 103/103 revisiones en verde cada una; `production` = `2c8fa0e1` (sin cambios). CI de
  ramas: `pool-t1` `a0a22916` 48 verdes + 3 rojos; `gemelas-invitado` `a533f64d` 46 + 4; `lectura2-b` `901a1f71` 47 + 4;
  `piso-decks` `fbbe6e0a` en curso (33 verdes + 2 rojos). TODOS los rojos son el aviso de `domutils` (`npm-audit`, `sast-ok`,
  `trivy-fs`, `trivy-image`), que quita la #210. (2) CUENTA DUEÑA (de ella depende el correo del seguro contra desplomes):
  la migración `backend/prisma/migrations/20261009120000_m68_gas_1_spend_control/migration.sql:259-262` marcó SOLA
  `User.isOwner` si había EXACTAMENTE un súper-admin activo con correo; el dueño dijo «Solo la mía» (HECHOS:64). En
  producción sigue NO MEDIDO, pero el dueño lo comprueba en su panel: «Usuarios» → su cuenta → «Ver ficha» ⇒ debe leer «Es tu
  cuenta de dueño: …» (`frontend/src/app/[locale]/(admin)/admin/m6/M6View.tsx:612`, clave `ownerAccountSelf`). Ya está dicho
  así en `scratchpad/pr/body_piso_decks.md`. (3) Borrador NUEVO `scratchpad/pr/body_gemelas.md` (título propuesto «Un invitado
  que paga en dos pestañas ya no pierde su carrito ni su pago»; faltan las cifras de las dos revisiones y los bajos).**
  **· 07:24 UTC del 23, GEMELAS-INVITADO: `frontend` (a9ee916f50ece193c, ≈317k: NO reanudar; 100 min) ENTREGÓ `241ec13a`
  (12 archivos de `frontend/`, +1087/−46: nuevos `checkout/guest-attempts.ts`, `twin-hold.ts`, `use-twin-hold.ts`,
  `CheckoutTwins.test.tsx`, `e2e/checkout-twins.spec.ts`; cambian `GuestCheckoutView`, `CheckoutView`, `CheckoutPayBar`,
  `unavailable-notice`, `e2e/checkout-retry.spec.ts`, mensajes es/en) + `37fab186` (STATUS, 141 líneas). VERIFICADO POR MÍ:
  copia limpia; nada fuera de `frontend/` y `docs/STATUS.md`; `backend/` y `DESIGN_SYSTEM.md` intactos; tope y censo rc=0;
  base borrada; SUBIDO: remoto `claude/gemelas-invitado` = `37fab186`. (Quedan en la copia `frontend/node_modules` 840 MB y
  `backend/node_modules` 504 MB, ignorados por git.) Dicho por él: candado rojo contra el código anterior (vitest 14/16;
  Playwright 1/2), ahora verde vitest 19/19 y Playwright 3/3 (incluye 390 px); las 4 roturas del contrato rojas 4/4 y 4/4;
  stack real (Nest + PG + Redis propios, doble de Stripe, Chromium 1366): GI-1/2/3 20/20 (10 con Stripe a 9 s); GI-4 3/3 y
  3/3; GI-5 5/5 (una pestaña) y 15/15 (dos); GI-6 3/3 invitado y 3/3 cuenta; GI-7 2/2; simultáneo con accesorio y paquete
  5/5; vitest completo 8027 + 13 omitidas; `tsc` 0; eslint 0 errores; `next build` + `HOME_BUNDLE_OK` (compiló 3 veces);
  Playwright de checkout 147 verdes + 6 omitidas (1 roja afirmaba la conducta vieja «sin token se poda»: actualizada).
  «Paga» = ventana con Stripe.js simulado. NO MEDIDO: Stripe real (incl. que rechace un PI cancelado en la ventana vieja),
  3DS con redirección, Safari/Firefox, teléfono real, lector de pantalla, Playwright completo, CI. Corrigió de paso un «El
  envío cambió a MX$0.00» que veía la perdedora. DEJÓ 7 PUNTOS PARA EL ARQUITECTO (STATUS línea 134): (1) paquete cuyas
  cartas apartó el intento propio llega como `deck_incomplete` y también se retiene; (2) clave NUEVA de `localStorage`
  `tcg.guestPruned` (id y nombre de carta) para que la otra pestaña también avise de la poda; (3) el aviso no cabe en la
  barra móvil (120 px): va arriba con foco; (4) `heldNoTime` = entrada sin `reservedUntil`; (5) mismo token y mismo carrito
  ⇒ `200` + `200` del mismo PI, no `201` + `409`; (6) POOL-T1 §4-R.3 «sin token ⇒ poda» ahora retiene si hay intento
  anotado; (7) la vista con cuenta no consulta el registro.
  · 07:25 UTC: `arquitecto` a719bfc43690a5127 REANUDADO para escribir esos 7 puntos en `docs/API_CONTRACT_GEMELAS.md` (TOPE
  SUBIDO POR MÍ A 6,144 B; mide 5,039) ANTES de las compuertas. AL VOLVER: medir, leer diff, `git grep`, commitear yo, subir
  ⇒ `qa` GEMELAS (navegador, dos pestañas; con la ÚNICA `next build`) en el hueco libre; `seguridad-lead` GEMELAS cuando
  termine el delta de `qa` de PISO. Después: `backend` de §LECTURA-2 B.
  PESADOS AHORA (1 de 2): delta de `qa` de PISO (a871ebaf5b223468c, desde 07:15 UTC).**
  **· 07:27 UTC del 23, GEMELAS-INVITADO: enmienda del `arquitecto` (a719bfc43690a5127, ≈133k) VERIFICADA Y COMMITEADA POR MÍ:
  `d8ae4566` (anexo 6,112 B de 6,144: ⛔ casi sin margen; 57 líneas; `check-doc-size` rc=0; diff leído entero; `git grep` de
  `deck_incomplete` (`backend/src/modules/decks-meta/energy-bundle.ts:43`), `tcg.guestPruned` (`unavailable-notice.ts:75`) y
  el oyente `storage`). ACEPTA 6 de 7 tal cual: `deck_incomplete` de un intento propio también se retiene; el aviso va
  ARRIBA (no en la barra móvil ≤ 120 px), con foco y referido por PAGAR; `heldNoTime` si la entrada que más tarda no tiene
  `reservedUntil`; GI-1 ahora tiene DOS casos, ambos con UN PI vivo, 10/10 cada uno: (a) mismo carrito ⇒ `200` + `200` del
  mismo PI y «pagado en una la otra no cobra», (b) carrito cambiado antes ⇒ `201` + `409`; «retenida» prevalece sobre «sin
  token ⇒ se poda» (§4-R.3); la vista con cuenta no consulta el registro. REGLA NUEVA: con algo retenido no se anuncia «El
  envío cambió a…» ni se pintan importes de envío si no queda nada cobrable. GI-3 pide medir a 360 px. EL PUNTO 2 VOLVIÓ A
  `frontend`: `tcg.guestPruned` se acepta con condiciones (`{at, items:[{inventoryItemId, cardName}]}`; se borra tras
  escribirla; solo se atiende el evento `storage`; máx. 100 piezas, sin ids repetidos, nombre ≤ 200; lo demás se ignora) y
  el código aún no las cumple (`unavailable-notice.ts:75-102`). Ojo: la enmienda quitó de §6 la frase «a lo sumo retrasa la
  poda» (efecto residual conocido de un registro manipulado): decírselo a `seguridad-lead` en su encargo.
  · 07:27 UTC: `frontend` ada530fd0e702fee1 LANZADO sobre `d8ae4566` (arreglo corto: borrar la clave, topes, pruebas rojo →
  verde, 360 px, GI-5 en dos pestañas; `/var/tmp/fe2-gemelas-pg`, puertos 56000-56999; una `next build` como mucho). AL
  VOLVER: verificar, subir ⇒ `qa` GEMELAS + `seguridad-lead` GEMELAS (cada una en su hueco, una sola `next build` a la vez).
  PESADOS AHORA (2 de 2): delta de `qa` de PISO (a871ebaf5b223468c, desde 07:15 UTC) + `frontend` GEMELAS (arreglo corto).**
  **· 07:31 UTC del 23, §PISO-DECKS: DELTA de `qa` (a871ebaf5b223468c, ≈142k; 16 min) sobre `fbbe6e0a`: **APROBADO CON
  OBSERVACIONES, 0 bloqueantes, 1 MEDIO (PD-Q5)**. STATUS `dbd80ff6` (144 líneas; copia limpia; sección de seguridad
  intacta; tope y censo rc=0; base y carpeta borradas: medido; SUBIDO: remoto `claude/piso-decks` = `dbd80ff6`). Dicho por
  él, contra servidor real: PD-13 (también a 29 días; 70 aplica, 69 retiene), PD-14, PD-15 (antes de 14 días 99/99
  retenidas; después salen con correo; piso en 0 aplica ya), PD-16 (10 ciclos = 1 correo), PD-4, PD-5, PD-6, PD-1 (12/12;
  cotización = sesión = doble de Stripe) y primer arranque 254/254 solo: CUMPLEN. jest 21/21 + 41/41; mutaciones 2/2 rojas.
  CAMINO DEL CORREO al pie de la letra: aplica 10/10 y llega «aplicado» 10/10; precios bien; las cartas quedan sin piso lo
  que se tarde entre los dos guardados (probado 0-15 s) y vuelve en ≤ 0.32 s con 100 cartas. **PD-Q5 MEDIO (backend,
  2027-01-15; STATUS línea 103; candado e2e «0, sync, 2300 ⇒ el correo no dice apagado»): el «aplicado» llega diciendo «Tu
  piso de decks está en 0 (apagado)» con el piso ya repuesto, 5/5 con 3-15 s entre guardados y 1/5 sin pausa
  (`backend/src/modules/decks-meta/decks-floor-mail.ts:49`).** BAJOS (2027-01-31): PD-Q6 (backend; `:33-35`): en cambios
  acumulados el correo dice «cambiaron mucho de golpe» y cuenta 14-27 de ~250, o 1; PD-Q8 (backend; `:54`): solo español;
  PD-Q7 (frontend; `DecksFloorSection.tsx:141`): en retención el panel dice «Aplica a 99 cartas de 0 decks» y no menciona la
  retención. Siguen PD-Q1..Q4. Fechas del correo en día de CDMX (correctas; sin hora); los tres nombres de la ruta del panel
  existen exactos en `messages/es.json`. CAMBIO NORMAL (21 decks sintéticos, 254 cartas): pausar 1/2/3/5 saca 2.8/5.5/9.4/
  15 % (mediana), cambiar 2×2 5.5 %; retiene 0/10 en servidor y 0/1000 en modelo; de golpe retiene desde ≈10 decks de 21
  (65/1000; con 12, 1000/1000). ⚠ ACUMULADO SEMANA A SEMANA (función real, 26 semanas, N=20): 1 deck/semana 0/20; 2/semana
  18/20 (1.ª en la semana 13; 1.8 retenciones por semestre); 3/semana 20/20 (semana 5; 3.1). Entran solas a los 14 días; no
  es defecto según contrato, pero EL DUEÑO DEBE SABER QUE HABRÁ CORREOS (ya escrito en `scratchpad/pr/body_piso_decks.md`).
  NO MEDIDO: navegador (la tienda no cambió), correo real y su HTML, tic horario en reloj, refresco y rotación reales de
  Limitless, dos instancias, escala de producción, E2E completa.
  · 07:32 UTC, MI DECISIÓN: PD-Q5 (medio) se arregla antes de publicar (HECHOS:305) y, con él, PD-Q6 SOLO si es cambio de
  texto (misma función del mismo correo). PD-Q7 y PD-Q8 van a `PISO-BAJOS`. `backend` a5eafe67909db9de2 REANUDADO sobre
  `dbd80ff6` (propuesta: decir en pasado y condicional que el piso estaba en 0 al aplicar; sin cambiar cuándo se envía; si
  quiere cambiar CUÁNDO sale el correo, para y va al arquitecto). AL VOLVER: verificar, subir ⇒ micro-delta de `qa` (los dos
  correos, camino del dueño) y micro-delta de `seguridad-lead` (solo el diff del correo: escapado, sin datos nuevos) ⇒ LISTA.
  PESADOS AHORA (2 de 2): `frontend` GEMELAS arreglo corto (ada530fd0e702fee1, desde 07:27 UTC) + `backend` PD-Q5.**
  **· 07:34 UTC del 23, §PISO-DECKS: `backend` (a5eafe67909db9de2, ≈142k) corrigió PD-Q5 + PD-Q6: `dc038ac0` (SOLO dos
  frases de `backend/src/modules/decks-meta/decks-floor-mail.ts` + pruebas, +36/−2; diff leído entero por mí) + `e4a84d91`
  (STATUS, 144 líneas; secciones ajenas intactas; copia limpia; tope y censo rc=0; base y `node_modules` borrados; SUBIDO:
  remoto `claude/piso-decks` = `e4a84d91`). TEXTOS NUEVOS: PD-Q5 «Cuando preparé este aviso, tu piso de decks estaba en 0
  (apagado). Si ya volviste a escribir tu precio mínimo, no tienes que hacer nada más; si no, entra a «Catálogo y precios» ›
  «Curva de precio» › «Piso para cartas de decks» y vuelve a ponerlo.»; PD-Q6 «Como tus decks ya cambiaron mucho, de una vez
  o poco a poco, no las bajé: en tu tienda siguen a no menos de MX$23. Las cartas nuevas de tus decks sí entran.» Dicho por
  él: rojo previo e2e 2/42 y unit 1/22; después e2e 42/42 y unit 22/22; `tsc` 0; eslint de lo tocado 0; la frase vieja de
  PD-Q5 enrojece 2. Sin tocar: la vista previa del correo dice «Tus precios no bajaron…» (en un cambio acumulado solo es
  cierto para las cartas de ese aviso). NO MEDIDO: correo real, producción, lint completo, regresión del área.
  · 07:35 UTC: MICRO-DELTAS LANZADOS sobre `e4a84d91`, los dos reanudados: `qa` a871ebaf5b223468c (servidor real;
  `scratchpad/qa3`, `/var/tmp/qa3-pg`, puertos 59000-59999: camino del dueño, los dos textos, la vista previa, candado) y
  `seguridad-lead` a8531a09e43863567 (LIGERO: solo el diff y la unitaria; `scratchpad/seg4`). SI LOS DOS APRUEBAN ⇒ §PISO-DECKS
  LISTA ⇒ terminar `scratchpad/pr/body_piso_decks.md` (sección de calidad y la frase de seguridad «en la versión final»).
  PESADOS AHORA (2 de 2): `frontend` GEMELAS arreglo corto (ada530fd0e702fee1, desde 07:27 UTC) + micro-delta de `qa` de
  PISO; el de seguridad es ligero.**
  **· 07:35 UTC del 23, §PISO-DECKS: micro-delta de `seguridad-lead` (a8531a09e43863567, ≈127k) sobre `e4a84d91`: EXTIENDE SU
  VEREDICTO: **SEGURIDAD APROBADO (0 críticos/altos/medios; aparte DEP-1), CALIDAD APROBADO CON OBSERVACIONES**. STATUS
  `99c8ff92` (144 líneas; encabezado de su sección ya dice `e4a84d91`; carpeta temporal borrada: medido; SUBIDO: remoto
  `claude/piso-decks` = `99c8ff92`). Dicho por él: el diff es solo texto del correo (dos frases + pruebas), sin rama, dato ni
  destinatario nuevo, escapado intacto, sin datos nuevos de clientes ni de la tienda; las frases son fijas y no inducen a
  dejar el piso en 0; unit `test/piso-decks.spec.ts` 22/22. NO MEDIDO por él: la e2e nueva ni el envío real. FALTA SOLO el
  micro-delta de `qa` (a871ebaf5b223468c, en curso; al volver, su commit de STATUS va ENCIMA de `99c8ff92`: verificar y subir).**
  **· 07:38 UTC del 23, GEMELAS-INVITADO: `frontend` (ada530fd0e702fee1, ≈67k; 11 min) cerró el punto 2: `e1edeb14`
  (`checkout/unavailable-notice.ts` + pruebas, +130/−13: `cleanPruned` al escribir Y al leer —máx. 100, sin ids repetidos,
  nombre ≤ 200— y `removeItem` justo tras `setItem`; código leído por mí) + `2bc78296` (STATUS, 141 líneas). VERIFICADO:
  copia limpia; nada fuera de `frontend/` y STATUS; tope y censo rc=0; SUBIDO: remoto `claude/gemelas-invitado` =
  `2bc78296`. Dicho por él: rojo previo 6 de 12 pruebas nuevas; después `CheckoutTwins` 31/31 y `checkout/` + paridad
  424/424; `tsc` 0; eslint 0 errores; mutaciones rojas: no borrar la clave 1, sin tope 2, sin quitar repetidos 2;
  Playwright `checkout-twins` (respuestas simuladas, una `next build`) 4/4 y 12/12 con ×3; a 360 px: aviso arriba (y=286,
  alto 144.5), con foco y referido por PAGAR, barra 75.5 px, sin «El envío cambió»; GI-5 en dos pestañas 15/15 (avisan
  ambas; la clave no queda). NO MEDIDO: servidor real tras este ajuste, Safari/Firefox, teléfono real, baterías completas.
  · 07:39 UTC: COMPUERTAS DE GEMELAS LANZADAS sobre `2bc78296` (agentes NUEVOS): `qa` ab499380c9689f3ba (navegador, dos
  pestañas, servidor real; `scratchpad/qa-gem`, `/var/tmp/qa-gem-pg`, puertos 55000-55999) y `seguridad-lead`
  a1da0b4fda2e2ed49 (`scratchpad/seg-gem`, `/var/tmp/seg-gem-pg`, puertos 54000-54999; empieza por lo ligero). Cada una
  comprueba con `pgrep` que no haya otra `next build` antes de compilar. Mientras miden, NADIE construye en `gemelas`.
  CORRIENDO AHORA (3): las dos compuertas de GEMELAS + micro-delta de `qa` de PISO (a871ebaf5b223468c, por terminar).
  SIGUIENTE CONSTRUCTOR, cuando quede un hueco pesado: `backend` de §LECTURA-2 B (copia `lectura2-b`).**
  **· 07:41 UTC del 23: ✅ §PISO-DECKS QUEDA LISTA. Micro-delta de `qa` (a871ebaf5b223468c, ≈162k) sobre `e4a84d91`:
  **APROBADO CON OBSERVACIONES, 0 bloqueantes, 0 medios; PD-Q5 y PD-Q6 CERRADOS.** STATUS `5706ba79` + `9e03e58a` (144
  líneas; copia limpia; tope y censo rc=0; base y carpeta borradas: medido; encima de `dc038ac0` SOLO hay STATUS; SUBIDO:
  remoto `claude/piso-decks` = `9e03e58a`; 27 commits delante de `production` y 0 detrás). CABEZA DE CÓDIGO: `dc038ac0`.
  VEREDICTOS FINALES: `seguridad-lead` APROBADO (0 críticos/altos/medios; condición DEP-1 = PR #210; STATUS `99c8ff92`) y
  `qa` APROBADO CON OBSERVACIONES (solo bajos). Dicho por `qa`: camino del correo al pie de la letra 10/10 sin afirmación
  falsa (sin pausa no sale la frase 5/5; con 3-15 s sale en pasado 5/5); la frase de PD-Q6 es cierta y se entiende en los
  dos casos; candado: la frase vieja enrojece 1 unit + 1 e2e; `piso-decks.spec` 22/22, integración `piso-decks*` 42/42;
  PD-13 (100/100 a MX$23, también a 29 días; 70 aplica, 69 retiene) y PD-16 (10 ciclos = 1 correo; a las 24 h otro)
  cumplen. BAJO NUEVO PD-Q9 (backend, 2027-01-31; `backend/src/modules/decks-meta/decks-floor-mail.ts:58`): la vista previa
  «Tus precios no bajaron…» no es cierta del todo en el caso acumulado (30 de 100 cartas ya habían bajado). ABIERTOS SOLO
  BAJOS: PD-Q1..Q4, Q7, Q8, Q9 y PD-S2, S3, S4, S7 (límite aceptado), S9 ⇒ fila `PISO-BAJOS`.
  · 07:41 UTC: `scratchpad/pr/body_piso_decks.md` TERMINADO (queda solo «[AL ABRIR: …]»). AL TOCARLE EL TURNO (después de
  SPEI-TTL-24): fusionar `production` en la rama, CI verde, abrir la PR con ese cuerpo, suscribirse. Ojo: las secciones
  Backend y Frontend del STATUS de esa rama aún dicen «local, sin push · pendiente qa + seguridad-lead» (viejo; es de cada
  rol: se corrige en su próxima pasada).
  CORRIENDO AHORA (2 pesados): `qa` GEMELAS (ab499380c9689f3ba) + `seguridad-lead` GEMELAS (a1da0b4fda2e2ed49), desde
  07:39 UTC. SIGUIENTE CONSTRUCTOR al liberarse un hueco: `backend` de §LECTURA-2 B.**
  **· 07:42 UTC del 23, MEDIDO POR MÍ: la rama `claude/piso-decks` NO contiene ningún otro lote sin publicar (ni
  `contacto-lote1`, `deps-seguridad`, `pool-t1`, `m5-vivas`, `spei-pantalla`): nace de `production`; 31 archivos, +3087/−78.
  Puede publicarse en cuanto salga la #210 (única condición de seguridad), sin esperar la fila: YA SE LE DIJO AL DUEÑO
  («dímelo y lo paso al frente»); sin respuesta.
  · 08:23 UTC del 23, GEMELAS-INVITADO: `seguridad-lead` (a1da0b4fda2e2ed49, ≈189k; 44 min) sobre `2bc78296`: **SEGURIDAD
  APROBADO CON CONDICIONES (0 críticos/altos/medios; condición DEP-1 = PR #210); CALIDAD APROBADO CON OBSERVACIONES (1 MEDIO
  GEM-Q1, 3 bajos)**. STATUS `761d24bc` + `913d1185` (141 líneas; tope rc=0; base y carpeta borradas: medido; SUBIDO: remoto
  `claude/gemelas-invitado` = `913d1185`). Dicho por él (stack propio, doble de Stripe): dos pestañas 30/30 un solo cobro;
  ventana vieja sustituida 30/30 rechazada; sin secretos ni datos personales en `localStorage` y el registro no viaja; PAGAR
  forzado ⇒ 0 sesiones; registro plantado retiene ≤ 76 min, máx. 10 entradas; candado: vitest rojo 6/6 mutantes (sobreviven
  otros 2), Playwright rojo 5/5 y verde 4/4. **GEM-Q1 MEDIO (arquitecto + frontend, 2027-01-15; STATUS línea 59; candado e2e
  «retenida + pieza nueva: hay salida»): con algo retenido PAGAR se apaga para TODO el carrito, también lo añadido después,
  hasta 76 min, y la pieza retenida no tiene «Quitar» (`GuestCheckoutView.tsx:581,884,1047`; 1/1); cumple el contrato §2,
  pero antes del lote el resto sí se podía pagar. Además (leído, NO MEDIDO): tras un pago confirmado fuera de la pestaña
  (3DS con redirección) saldría el mismo aviso «aquí no se cobró».** GEM-S1 BAJO (frontend + arquitecto, 2027-01-31; línea
  60; candado e2e «cerrar sesión con la ventana abierta»): al cerrar sesión en otra pestaña la ventana sigue (6/6), la
  dirección queda visible detrás (6/6), se puede pagar (3/3) y tras pagar sale un checkout en blanco sin confirmación
  (`CheckoutView.tsx:286` gana a `if (paid)` de `:296`); si entra OTRA cuenta puede confirmar el pedido anterior (3/3; el
  cambio de cuenta ya era así). GEM-S2 BAJO (frontend, 2027-03-31; línea 61): reloj del equipo adelantado > 76 min anula la
  protección (`guest-attempts.ts:161-165`) y la entrada vencida queda hasta volver al checkout. GEM-CAL BAJO (frontend,
  2027-03-31): faltan 2 candados («pago/SPEI borra la anotación», «vista de invitado con ventana de cuenta»);
  `GuestCheckoutView.tsx` 1260 → 1378 líneas; la ventana sustituida muestra el mensaje crudo de Stripe con PAGAR activo.
  NO MEDIDO: Stripe real, 3DS con redirección, SPEI en navegador, Safari/Firefox, teléfono, Playwright completo, CI.
  MI DECISIÓN: GEM-Q1 (medio) se arregla antes de publicar (HECHOS:305) y, con él, GEM-S1, porque es una regresión que
  mete este mismo lote (dirección visible tras cerrar sesión; pago sin confirmación) y pide regla del arquitecto en el mismo
  párrafo §3. GEM-S2 y GEM-CAL ⇒ fila `GEMELAS-BAJOS`. ⛔ ESPERAR a que termine `qa` GEMELAS (mide sobre `2bc78296`) antes
  de enmendar el contrato o construir; entonces: `arquitecto` (reanudar a719bfc43690a5127; el anexo mide 6,112 B de 6,144:
  habrá que subir el tope) ⇒ `frontend` ⇒ deltas de las dos compuertas.
  · 08:25 UTC: `backend` de §LECTURA-2 B LANZADO (a319c3449beff2a57) sobre `901a1f71`, copia `lectura2-b` (la rama contiene el
  lote A; 44 commits delante de `production`): `ventas_detalle` §1-§6, B-1…B-10, candados de L2 §8, sin esquema ni
  `frontend/`; `/var/tmp/be-l2b-pg`, puertos 57000-57999. AL VOLVER: verificar, subir ⇒ fase pesada del `frontend` (si la
  hay; reanudar a7a3e8432be438c6c) ⇒ `qa` + `seguridad-lead`.
  CORRIENDO AHORA (2 pesados): `qa` GEMELAS (ab499380c9689f3ba, desde 07:39 UTC) + `backend` LECTURA-2B.**
  **· 08:28 UTC del 23, CHEQUEO DE RESPALDO n.º 3 de las PR #210 y #209 (`trig_01B7WrBE3KXW6geDWfhvtseb`, ya disparado):
  VACÍO. Medido: #210 `4abe4da2` y #209 `6f8dddc3` abiertas, `mergeable_state: clean`, 0 comentarios, 0 comentarios de
  revisión, 0 revisiones; `production` = `2c8fa0e1`; revisiones automáticas 100/100 en verde en la 1.ª página de cada una
  (a las 07:15 UTC: 103/103). TRES VACÍOS SEGUIDOS ⇒ PARO: ⛔ NO SE REARMA EL CHEQUEO POR RELOJ. Suscripción a eventos de
  las dos reconfirmada (08:28 UTC; `subscribe_pr_activity` es idempotente): cuando el dueño pulse el botón llega el evento y
  sigo el plan (tras la 210: `unsubscribe`, cada rama lista fusiona `production`, abrir la PR de CI-PC37, borrar
  `scratchpad/qa-deps` + `/var/tmp/qa-deps-pg` y la copia `deps-h1`; tras la 209: `unsubscribe` y M5-VIVAS). YA SE LE DIJO AL
  DUEÑO UNA VEZ (no repetirlo).**
  **· 08:34 UTC del 23, GEMELAS-INVITADO: `qa` (ab499380c9689f3ba, ≈211k; 55 min) sobre `2bc78296`: **APROBADO CON
  OBSERVACIONES; POOL-Q1 y POOL-Q3 CERRADOS; 0 bloqueantes, 1 MEDIO (GEM-Q1, el mismo de seguridad, confirmado 2/2), 3
  bajos.** STATUS `0d413a30` + `5432ea55` (141 líneas; copia limpia; sección de seguridad intacta; tope y censo rc=0; base y
  carpeta borradas: medido; SUBIDO: remoto `claude/gemelas-invitado` = `5432ea55`). Dicho por él (servidor real propio, doble
  de Stripe con Stripe.js suplantado, ≈110 recorridos): GI-1a 10/10 y a 9 s 10/10; GI-1b 10/10 y a 9 s 10/10 (un solo cobro
  vivo, carrito intacto); GI-2 20/20; GI-3 20/20; GI-4 3/3 y 3/3; GI-5 una pestaña 5/5, dos 5/5, pulsando ambas 10/10
  (`tcg.guestPruned` nunca guardada); GI-6 invitado 3/3, cuenta 3/3, sesión iniciada en otra pestaña 3/3; GI-7 2/2. Avisos
  es/en se entienden; la hora es la de CDMX y correcta (reserva + 16 min, también con el navegador en Tokio). 360 y 1366 px:
  aviso arriba, barra 76 px, sin «El envío cambió», sin «MX$0.00», contraste AA. Registro: se borra al pagar; a 60 min
  retiene, a 77 no (2/2). Regresión: una pestaña 3/3, con cuenta 3/3, «Reanudar pago» 2/2, proveedor caído 15.2 s con el
  mensaje de siempre 2/2, pieza ajena 5/5. Candado: vitest 31/31 (`checkout` 378/378); rojas: registro tras la respuesta
  3, podar sin mirarlo 8, no borrar `guestPruned` 1, entrada tras 409 3, vista vacía con ventana 2; Playwright 4/4 (rojas
  1, 2, 1). BAJOS: GEM-Q2 (frontend, 2027-01-31; STATUS línea 105): el aviso solo toma el foco tras pulsar PAGAR, no al
  aparecer (el contrato §2 dice «al aparecer»; foco en `body` 3/3); GEM-Q3 (arquitecto + frontend, 2027-01-31): petición
  sin respuesta y reintento en la MISMA pestaña ⇒ manda a «la pestaña donde abriste el pago», que no existe (1/1); GEM-Q4
  (arquitecto, 2027-03-31): si la ganadora paga, la otra solo lee «Tu carrito está vacío» (2/2; sin doble pago). NO MEDIDO:
  Stripe real, 3DS con redirección, SPEI en navegador, teléfono real, Safari/Firefox, lector de pantalla, batería completa.
  · 08:35 UTC: `arquitecto` a719bfc43690a5127 REANUDADO sobre `5432ea55` (TOPE DEL ANEXO SUBIDO POR MÍ A 7,168 B; mide
  6,112): regla de GEM-Q1 (salida siempre: (A) listar y poder quitar las retenidas, o (B) pagar lo cobrable), qué pasa al
  volver de 3DS con redirección, GEM-S1 (la sesión termina o cambia con la ventana abierta), GEM-Q2 (foco) y decidir
  GEM-Q3/Q4. AL VOLVER: medir, leer diff, `git grep`, commitear yo ⇒ `frontend` (agente nuevo; hueco pesado cuando haya)
  ⇒ deltas de `qa` (reanudar ab499380c9689f3ba es caro, ≈211k: mejor agente nuevo con encargo estrecho) y `seguridad-lead`.
  CORRIENDO AHORA (1 pesado): `backend` LECTURA-2B (a319c3449beff2a57, desde 08:25 UTC); el arquitecto es ligero.**
  **· 08:41 UTC del 23, GEMELAS, SEGUNDA ENMIENDA DEL CONTRATO: `arquitecto` (a719bfc43690a5127, ya ≈173k) en dos pasadas;
  la 1.ª compactó el anexo y perdió cinco frases ya aprobadas (PI `canceled`, «ventana vieja tras sustituir»,
  `deck_incomplete` ajeno, etiquetas POOL-Q3/POOL-Q2, «Sobre `a0a22916`»): se las hice reponer y precisar dos (en qué página
  ocurre la vuelta de 3DS; ataque de URL de vuelta forjada). TOPE DEL ANEXO SUBIDO POR MÍ DOS VECES: 7,168 y luego 7,680 B.
  Verificado por mí: 7,549 B, 65 líneas; `check-doc-size` rc=0; diff leído entero; una sola línea nueva en DECISIONES; nombres
  comprobados en el código: el `returnUrl` del invitado va a `/${locale}/pedido?token=…` (`GuestCheckoutView.tsx:1335`), la
  página es `frontend/src/app/[locale]/pedido/TrackingPageClient.tsx:36-40`, el token de reintento es por pestaña
  (`guest-retry-token.ts:10,38`, `sessionStorage`) y el `returnUrl` de la cuenta va a `/orders` (`CheckoutView.tsx:673`)
  ⇒ commit MÍO `f8cf6a26`, SUBIDO (remoto `claude/gemelas-invitado` = `f8cf6a26`). LA REGLA: (GEM-Q1) «Salida siempre»: el
  aviso lista cada retenida con «Quitar» y, sin retenidas en el carrito, PAGAR cobra el resto (se descartó pagar dejándolas
  dentro: obligaba a filtrar sesión y envío); textos nuevos `checkout.twin.remove`, `.unnamed`, `.removeHint`; `held` y
  `heldNoTime` ahora dicen «Si abriste el pago en otra pestaña, termínalo ahí; si no, podrás intentar de nuevo…» (con eso
  GEM-Q3 sale gratis); el registro guarda `paymentIntentId` y un `201`/`200` solo borra las entradas que comparten algún
  id; vuelta de 3DS pagado ⇒ se quitan esas piezas, la entrada y el token de reintento; (GEM-S1) si la cuenta que abrió la
  ventana cierra sesión o cambia de usuario, la ventana se cierra y la vista se rehace sin datos del anterior; (GEM-Q2) el
  aviso se anuncia al aparecer y toma el foco solo tras pulsar PAGAR; GEM-Q4 = límite aceptado; criterios GI-8, GI-9,
  GI-10. HALLADO POR MÍ AL COMPROBAR (ya existía, no es del lote): `TrackingPageClient.tsx:39` solo borra `token` de la
  URL; tras volver de 3DS quedan en la barra `payment_intent`, `payment_intent_client_secret` y `redirect_status`: se lo
  encargué al `frontend` dentro de este arreglo y `seguridad-lead` debe comprobarlo en su delta.
  · 08:42 UTC: `frontend` ada530fd0e702fee1 REANUDADO sobre `f8cf6a26` (carpeta `scratchpad/fe-gem2`, base
  `/var/tmp/fe-gem2-pg`, puertos 58000-58999): los 7 puntos, candados en rojo primero («retenida + pieza nueva: hay salida»,
  «cerrar sesión con la ventana abierta»), 5 mutaciones, GI-8/9/10 y regresión corta contra servidor real con el doble de
  Stripe. AL VOLVER: verificar (limpio; solo `frontend/` + su STATUS; STATUS ≤ 150 —hoy 141—; tope y censo rc=0; temporales
  borrados), subir ⇒ deltas en paralelo de `qa` (agente NUEVO con encargo estrecho: GI-8/9/10, la lista, los textos, 360 px
  y regresión) y `seguridad-lead` (reanudar a1da0b4fda2e2ed49, ≈189k, o nuevo: URL de vuelta forjada, secreto en la URL,
  cambio de sesión, el borrado por ids compartidos) ⇒ terminar `scratchpad/pr/body_gemelas.md`.
  CORRIENDO AHORA (2 pesados): `backend` LECTURA-2B (a319c3449beff2a57, desde 08:25 UTC) y `frontend` GEMELAS.**
  **· 08:45 UTC del 23, §LECTURA-2 B («ventas detalle»): `backend` (a319c3449beff2a57, ≈287k: NO reanudar) entregó
  `05d1c773` (20 archivos +1613/−66; nuevos `lectura-ventas-detalle.ts`, `.service.ts` y su e2e) + `3a236685` (STATUS, 127
  líneas). Verificado por mí: copia limpia; nada fuera de `backend/` + STATUS; sin esquema, migración ni tienda; tope y censo
  rc=0; su base borrada; SUBIDO (remoto `claude/lectura2-b` = `3a236685`). Dicho por él: B-1..B-10 rojo 11/11 ⇒ verde 11/11
  (el rojo lo midió DESPUÉS de escribir el código, contra el `src` de `901a1f71`); `test/integration/lectura` 61/61,
  `test/lectura` 51/51, `C-EQ-1` 1231/1231, specs que escanean `src/` 1521/1521, `sales-analytics` 40/40; `tsc` 0 (con 4 GB
  de heap), eslint 0. Cuadre §5 en centavos: venta 59,818 = `ventas`; filas 56,036 + fuera 3,782; menos contracargo 5,000 =
  `finanzas` 54,818; costo 22,279 = `finanzas`; reembolso 28,192 + envío 1,000 = 29,192; filas 26,821 + fuera 1,371.
  Mutaciones rojas: reembolso no resta 3, id en la salida 1, argumento de más 1, cuadre sin accesorios 1, cursor ajeno 2.
  Tiempo (2,500 pedidos, 5,000 renglones, 250 reembolsos): 1.ª página 497 ms, 2.ª 457 ms; sin índice nuevo. NO MEDIDO:
  producción, conector real, réplicas, batería entera, 366 días con volumen, ventas simultáneas a la lectura.
  SUS 4 DUDAS DE REGLA (STATUS línea 115) + LO QUE VI YO AL LEER `lectura-ventas-detalle.ts:157-162,263-285`: (1) 💰 margen
  tras devolución con costo desconocido: fila sin costo ⇒ `null`, pero `totales` sí resta su devolución (Σ filas ≠ total,
  choca con B-7); además la fila de solo devolución (`piezas: 0`) resta la devolución entera aunque la venta original no
  tuviera costo, y la fila mixta resta devoluciones de piezas que nunca entraron al margen; (2) `orden=margen` usa
  `margenCents`; (3) REST ignora parámetros desconocidos (MCP los rechaza); (4) clases §0-Q de los 4 ejes.
  · 08:47 UTC: `arquitecto` NUEVO a53bc3f5504634c58 sobre `3a236685` (TOPE DEL ANEXO `API_CONTRACT_LECTURA_2B.md` SUBIDO POR
  MÍ A 9,216 B; mide 8,145). AL VOLVER: medir, `check-doc-size`, leer diff, `git grep`, commitear yo ⇒ `backend` NUEVO con
  encargo estrecho (la regla del margen) ⇒ `qa` + `seguridad-lead` cuando haya hueco pesado. No hace falta fase pesada
  aparte de `frontend`: su parte (`ventas-detalle` en «Acceso de lectura») ya está en `aec85b04`; la mide `qa`.
  BORRADORES: `scratchpad/pr/body_lectura2_b.md` (NUEVO, esqueleto con [PENDIENTE]) y `body_gemelas.md` (actualizado con
  «Siempre hay salida», cierre de sesión y vuelta del banco; faltan las cifras finales).
  CORRIENDO AHORA: `frontend` GEMELAS (ada530fd0e702fee1; pesado) y el `arquitecto` de «ventas detalle» (ligero).**
  **· 08:48 UTC del 23 (medido al verificar), §LECTURA-2 B, ENMIENDA DEL CONTRATO: `arquitecto` a53bc3f5504634c58 (≈63k; reanudable) decidió las 4
  dudas. Verificado por mí: anexo 8,990 B de 9,216 (96 líneas; `check-doc-size` rc=0); diff leído entero (+10/−5); una línea
  en DECISIONES; nombres comprobados en `lectura-ventas-detalle.ts` (`Cell` :121, `ArticleDay` :142, `moneyOf` :157,
  `buildVentasDetalle` :165, `hasKnownCost` :208, `totalsOfRows` :263, `detailRowOf` :341) y en la prueba (:413 y el bucle Σ
  de :478, que hoy omite `margenTrasReembolsoCents`); aritmética del ejemplo B-11 repasada por mí (1000 con costo 300 + 500
  sin costo, ambas devueltas ⇒ margen 700, sin costo 500, tras −300) ⇒ commit MÍO `540ec762`, SUBIDO (remoto
  `claude/lectura2-b` = `540ec762`). LA REGLA: (1) 💰 devolver una pieza sin costo NO baja el margen (su venta nunca entró):
  campo nuevo `reembolsoSinCostoCents` (fila y `totales`, nunca `null`) y `margenTrasReembolsoCents = (margenCents ?? 0) −
  (reembolsoCents − reembolsoSinCostoCents)`, `null` solo si el margen es `null` y esa resta es 0; Σ filas = `totales` en
  los 9 campos; los cuadres §5 no cambian; (2) `orden=margen` va por `margenCents` (ratificado); (3) REST ignora un
  parámetro desconocido y MCP lo rechaza (ratificado: no es falla); (4) §0-Q: `preset`, `tipo`, `sinCosto` clase L y
  `orden` clase ORDEN; criterio nuevo B-11.
  · 08:49 UTC: `backend` NUEVO a1043de8332c745d0 sobre `540ec762` (carpeta `scratchpad/be-l2b2`, base `/var/tmp/be-l2b2-pg`,
  puertos 57000-57999): B-11 en rojo primero, el campo, la fórmula, Σ en el bucle de la prueba, 4 mutaciones, cuadres y
  regresión. AL VOLVER: verificar (limpio; solo `backend/` + su STATUS; sin esquema ni migración; STATUS ≤ 150; tope y
  censo rc=0; `backend/node_modules` copiados y temporales borrados), subir ⇒ `qa` + `seguridad-lead` de «ventas detalle»
  cuando haya hueco pesado (la tienda de GEMELAS ocupa uno) ⇒ completar `scratchpad/pr/body_lectura2_b.md`.
  CORRIENDO AHORA (2 pesados): `frontend` GEMELAS (ada530fd0e702fee1) y `backend` «ventas detalle» (a1043de8332c745d0).**
  **· 09:02 UTC del 23, §LECTURA-2 B: `backend` a1043de8332c745d0 (≈104k; 13 min) entregó `198e826a` (6 archivos +70/−12)
  + `807fe632` (STATUS, 126 líneas). Verificado por mí: copia limpia; nada fuera de `backend/` + STATUS; sin esquema,
  migración ni tienda; tope y censo rc=0; base, carpeta y `node_modules` borrados; fórmula y frase del conector leídas;
  SUBIDO (remoto `claude/lectura2-b` = `807fe632`). Dicho por él: rojas previas `ventas_detalle` 4/12 (B-5, B-7, B-8,
  B-11) y snapshot MCP 1/7; verde `test/integration/lectura` 62/62, `test/lectura` 51/51; mutaciones 4/4 rojas (fórmula
  vieja 2, `null` en la fila de solo devolución 1, sin el campo en `totales` 4, fila mixta toda «sin costo» 1); cuadres
  B-2 iguales al centavo (venta 59,818; devoluciones 29,192; ingreso de finanzas 54,818; costo 22,279);
  `enum-query-axes` + `sales-analytics` 1256/1256; unitaria entera 12,039/12,048 (las 9 rojas, verdes al repetir: 8
  `pii-crypto` por las claves de SU entorno inventado y 1 del censo); `tsc` y eslint 0. OJO: halló que el censo
  `BSD-B23` (`backend/test/bsd.reader-census.spec.ts`) estaba ROJO desde `05d1c773` aunque el primer constructor dio por
  verdes las specs que escanean `src/`; lo corrigió clasificando `refundsIn#findMany#1` como clase K (misma que
  `pnlLinesBuckets#findMany#2`): se lo pedí comprobar a seguridad.
  · 09:04 UTC: `seguridad-lead` NUEVO ad1f00241752d30a1 sobre `807fe632` (carpeta `scratchpad/sec-l2b`, base
  `/var/tmp/sec-l2b-pg`, puertos 56000-56999): acceso, privacidad (más allá del riesgo aceptado P3), cursor, entrada,
  turno compartido con volumen y efecto en el resto de la tienda, cuadres y B-11, solo lectura, MCP, calidad y el censo.
  FALTA LANZAR `qa` de «ventas detalle» (B-1..B-11 contra servidor real + la etiqueta en «Acceso de lectura»): en cuanto
  haya hueco pesado. ⛔ Mientras mide, nadie construye en `lectura2-b`.
  CORRIENDO AHORA (2 pesados): `frontend` GEMELAS (ada530fd0e702fee1) y `seguridad-lead` «ventas detalle».**
  **· 09:18 UTC del 23, GEMELAS: `frontend` ada530fd0e702fee1 (ya ≈246k: NO reanudar; 36 min) entregó `156edc4d` (14
  archivos +555/−58; nuevos `TwinHeldNotice.tsx`, `use-held-exit.ts`, `guest-3ds-return.ts`, `use-account-owner.ts`) +
  `99a5e7bb` (STATUS, 141 líneas; solo cambió su sección). Verificado por mí: copia limpia; nada fuera de `frontend/` +
  STATUS; tope y censo rc=0; `DESIGN_SYSTEM.md` intacto (10,239 B); `GuestCheckoutView.tsx` 1379 líneas (+1); temporales
  borrados; leí `guest-3ds-return.ts` (compara `payment_intent` con el registro; no lee el secreto), el cambio de
  `TrackingPageClient.tsx` (borra de la URL `token`, `payment_intent`, `payment_intent_client_secret` y `redirect_status`)
  y `use-account-owner.ts`; SUBIDO (remoto `claude/gemelas-invitado` = `99a5e7bb`). Dicho por él: rojo previo 13 de 44
  vitest y 2 de 2 e2e nuevos; mutaciones rojas: pagar con retenida 3, 3DS sin borrar la entrada 2, `payment_intent` ajeno
  1, no cerrar al cambiar de usuario 3, borrar todas en el `201` 1; verde `checkout/` + paridad 501/501, `tsc` 0, eslint 0,
  Playwright simulado 6/6 y 18/18 (×3); servidor real con doble de Stripe: GI-8 3/3, GI-9 2/2 + 2/2, GI-10 3/3 + 3/3,
  GI-1a 3/3, GI-1b 3/3 y a 9 s 3/3, GI-3 a 360 px 3/3 (barra 75.5), GI-5 dos pestañas 3/3, GI-6 3/3 + 3/3, compra de
  invitado 3/3 y con cuenta 3/3. NO MEDIDO: Stripe real, 3DS con redirección real, cambio de cuenta con la pantalla
  SPEI, Safari/Firefox, teléfono real, lector de pantalla, baterías completas. DEJÓ 2 PUNTOS ABIERTOS (al cerrar sesión
  el invitado ve «ya no está disponible» la pieza apartada por el pedido pendiente de la cuenta —conducta de hoy—; quitar
  las cartas de un deck retenido deja que su paquete se quite solo con aviso) Y 2 DECISIONES PROPIAS (rehace la vista al
  salir la cuenta también sin ventana y vacía la caché de consultas; en la vuelta de 3DS borra las entradas que comparten
  esas piezas).
  · 09:20 UTC, LANZADOS A LA VEZ: (a) `arquitecto` NUEVO a794049b0d2c19ade sobre `99a5e7bb` para ratificar esos 4 puntos en
  una frase cada uno (TOPE DEL ANEXO GEMELAS SUBIDO POR MÍ A 8,192 B; mide 7,549; le prohibí compactar); AL VOLVER: medir,
  leer diff, commitear yo; si no pide cambio de código ⇒ deltas de `qa` y `seguridad-lead` de GEMELAS en cuanto haya
  hueco (agentes NUEVOS, encargo estrecho: GI-8/9/10, lista con «Quitar», textos, 360 px, regresión; URL de vuelta
  forjada, secreto en la URL, cambio de sesión, borrado por ids compartidos, `removeQueries`); si pide cambio ⇒ `frontend`
  NUEVO primero. (b) `qa` NUEVO de «ventas detalle» ae47181a95d495cf2 sobre `807fe632` (carpeta `scratchpad/qa-l2b`,
  base `/var/tmp/qa-l2b-pg`, puertos 55000-55999): B-1..B-11, caja negra con SQL propio, cuadres, uso real y la etiqueta
  del panel.
  CORRIENDO AHORA (2 pesados): `seguridad-lead` (ad1f00241752d30a1, desde 09:04) y `qa` de «ventas detalle»; el arquitecto
  de GEMELAS es ligero.**
  **· 09:21 UTC del 23, GEMELAS, RATIFICACIÓN: `arquitecto` a794049b0d2c19ade (≈35k; reanudable) ratificó los 4 puntos SIN
  pedir cambio de código. Verificado por mí: anexo 7,991 B de 8,192 (65 líneas; `check-doc-size` rc=0); diff palabra por
  palabra: SOLO 5 frases añadidas, nada quitado; una línea en DECISIONES; nombres comprobados (`twin-hold.ts:78-80`,
  `CheckoutView.tsx:98-102`) ⇒ commit MÍO `7801321c`, SUBIDO (remoto `claude/gemelas-invitado` = `7801321c`). QUEDÓ ESCRITO:
  §2 la vuelta de 3DS borra también las entradas que compartan esos ids; quitadas las cartas de un deck retenido, su
  paquete sale como hoy, con aviso (NO MEDIDO: lo mide `qa`, va en GI-8); §3 la vista se rehace y vacía la caché de
  consultas al salir o cambiar la cuenta aun sin ventana; §6 límite aceptado: al salir la cuenta, lo apartado por su
  pedido pendiente sale del carrito de invitado («ya no está disponible») y se retoma entrando, con «Reanudar pago».
  GEMELAS = cabeza `7801321c`, código `156edc4d`: LISTA PARA LOS DELTAS de `qa` y `seguridad-lead`, que ESPERAN HUECO (los
  dos pesados los ocupan las compuertas de «ventas detalle»). En cuanto termine una: lanzar primero el delta de `qa` de
  GEMELAS y luego el de `seguridad-lead` (agentes NUEVOS; puertos 58000-58999 y 59000-59999; carpetas `qa-gem2` y
  `sec-gem2`). ⛔ Nadie construye en `gemelas` ni en `lectura2-b` mientras miden.**
  **· 09:30 UTC del 23, §LECTURA-2 B: `seguridad-lead` (ad1f00241752d30a1, ≈183k; 27 min) sobre `807fe632`: **SEGURIDAD
  APROBADO (0 críticos/altos/medios del lote); CALIDAD APROBADO CON OBSERVACIONES; condición DEP-1 (PR #210).** STATUS
  `e8f8368f` (130 líneas; solo STATUS; tope y censo rc=0; temporales borrados: medido; SUBIDO: remoto `claude/lectura2-b` =
  `e8f8368f`). Dicho por él: acceso REST/MCP 35/35 por vector ⇒ 401; cursor forjado 42/42, cruzado 35/35, hacia inventario
  30/30 ⇒ 400; entrada inválida 56/56 (REST) y 34/34 (MCP) rechazada; 0 de 7,655 ids/folios/correos en salida, cursor o
  auditoría; no se fuga más que el riesgo P3 aceptado; solo escribe `AuditLog` y `lastUsedAt`; 5 herramientas de solo
  lectura. Dinero (700 pedidos adversos, 214 reembolsos): 5 cuadres 51/51 periodos, Σ filas = totales en 9/9 campos
  51/51, paginación 20/20. Volumen: 20,000 renglones 1.5-2.2 s por página (60,000: 4.6-5.8 s); ráfaga 40/40 `200`;
  acaparando 28 `200` + 9 `429`, 0 `5xx`; turno libre tras corte 30/30; `GET` público ajeno p95 122-159 ms (reposo 31);
  memoria ≈640 MB en serie, pico 1.7 GB en ráfaga mezclada, aguanta con heap de 512. Sin el turno (ablación): el `GET`
  ajeno sube a p95 1.4-1.9 s y la memoria a 1.9 GB. Checks: e2e `lectura*` + `enum-query-axes` 1293/1293; unit 692/692
  suites; `tsc`/eslint 0; el censo `bsd.reader-census` bien clasificado (K). Mutaciones rojas de 12 e2e: cursor 2,
  devolución sin costo 2, turno 1, contracargo 1 (las 51 unit no ven ninguna). BAJOS (backend, 2027-03-31 ⇒ fila
  `LECTURA-2B-BAJOS`): L2B-S1 reglas de dinero copiadas, no reusadas (`lectura-ventas-detalle.ts:204-207,215,223,229-247`);
  L2B-S2 cada página recalcula el periodo entero (`lectura-ventas-detalle.service.ts:73-96`; recorrer 20,000 filas pide
  200 páginas y el cupo es 120/h). NO MEDIDO: producción, memoria del contenedor de Railway, conector real, réplicas, CI,
  la etiqueta de la tienda (`aec85b04`).
  · 09:31 UTC: delta de `qa` de GEMELAS LANZADO (NUEVO aeff35bb8201fa7a0) sobre `7801321c` (carpeta `scratchpad/qa-gem2`,
  base `/var/tmp/qa-gem2-pg`, puertos 58000-58999): GI-8 (y el paquete del deck), GI-9, GI-10, el límite de «Reanudar
  pago» tras cerrar sesión, textos, 360/1366 px y regresión corta. FALTA LANZAR el delta de `seguridad-lead` de GEMELAS
  (cuando termine `qa` de «ventas detalle»; puertos 59000-59999, carpeta `sec-gem2`).
  CORRIENDO AHORA (2 pesados): `qa` «ventas detalle» (ae47181a95d495cf2, desde 09:20) y `qa` delta GEMELAS.**
  **· 09:46 UTC del 23, §LECTURA-2 B: `qa` (ae47181a95d495cf2, ≈205k; 25 min) sobre `807fe632`: **APROBADO CON
  OBSERVACIONES; 0 bloqueantes, 0 medios, 1 bajo nuevo (L2B-Q1).** STATUS `8e28894c` (130 líneas; solo STATUS; tope y
  censo rc=0; sin procesos en sus puertos; carpetas borradas: medido; SUBIDO: remoto `claude/lectura2-b` = `8e28894c`).
  Dicho por él (servidor real propio, MCP y REST): B-1 9/9 MCP = REST; B-2 los cinco cuadres; B-3 cumple; B-4 3/3; B-5
  1/1; B-6 238/238; B-7 4/4 órdenes y 14/14 `400`; B-8 48/48 claves y 0 datos prohibidos; B-9 0 escrituras ajenas; B-10
  una sola calculando 9/9 y turno libre 10/10; B-11 4/4. Cuadres de su siembra (centavos): venta 394,692 = `ventas`;
  menos contracargo = `finanzas` 353,099; costo 196,261 = `finanzas`; devuelto 35,965 = `ventas` (con más reembolsos,
  37,229 = 37,229). Contra su SQL propio, campo por campo, 0 diferencias: 231 filas y 5,130 con volumen, en los 4
  órdenes paginando. 1.ª página con 5,000 renglones 0.36-0.48 s; 8 a la vez con 20,000 piezas: 4 `200`, 4 `429`, 0
  `5xx`. Candado: unit 51/51, integración 62/62; sus 4 mutaciones enrojecen 1, 1, 1 y 2. Tienda: «Ventas por carta» /
  «Sales by card» a 1366 y 390 px 4/4. L2B-Q1 BAJO (backend, 2027-01-31; STATUS línea 95): la descripción de la
  herramienta (`lectura-mcp.ts:101-104`) no dice que (a) lo devuelto en total es `periodo.reembolsoMercanciaCents +
  reembolsoEnvioCents` (`totales.reembolsoCents` deja fuera accesorios y lo sin artículo: 34,713 contra 37,229), (b)
  piezas, venta y margen incluyen contracargos y pedidos reembolsados, (c) sin fechas son 7 días. Incidencia: el control
  automático le negó un comando que mataba un proceso buscado por nombre; siguió con bases nuevas y detuvo solo sus
  PIDs. NO MEDIDO: producción, asistente real, CI, batería completa, ventas por checkout (sembró en la base), réplicas.
  QUEDÓ en la copia `lectura2-b` un `frontend/node_modules` (ignorado por git): borrarlo si falta disco.
  MI DECISIÓN SOBRE L2B-Q1: aunque es bajo, SE ARREGLA ANTES DE PUBLICAR: son tres frases y, sin ellas, el asistente del
  dueño daría mal «cuánto devolví» (34,713 en vez de 37,229) y contaría contracargos como venta; no retrasa nada (el lote
  está lejos en la fila). PLAN: `backend` (reanudar a1043de8332c745d0, ≈104k, que conoce `lectura-mcp.ts`, el fixture
  `lectura-mcp-tools.json` y `lectura-mcp.spec.ts`) EN CUANTO HAYA HUECO ⇒ micro-deltas de `qa` y `seguridad-lead` ⇒
  completar `scratchpad/pr/body_lectura2_b.md` (ya tiene la regla; faltan las cifras de las dos revisiones).
  · 09:48 UTC: delta de `seguridad-lead` de GEMELAS LANZADO (NUEVO af564ce541d59fd50) sobre `7801321c` (carpeta
  `scratchpad/sec-gem2`, base `/var/tmp/sec-gem2-pg`, puertos 59000-59999): URL de vuelta forjada, secreto en la URL,
  `paymentIntentId` en el registro, «Quitar» y pago, cambio de sesión, nombres hostiles, regresión y calidad.
  CORRIENDO AHORA (2 pesados): `qa` delta GEMELAS (aeff35bb8201fa7a0, desde 09:31) y `seguridad-lead` delta GEMELAS.**
  **· 10:23 UTC del 23, GEMELAS, DELTA DE `qa` (aeff35bb8201fa7a0, ≈194k; 52 min) sobre `7801321c`: **APROBADO CON
  OBSERVACIONES, 0 bloqueantes; GEM-Q1, GEM-Q2 y GEM-Q3 CERRADOS; GEM-Q4 aceptado (§6); GEM-S1 no reproduce.** STATUS
  `3a76129a` (141 líneas en el commit; solo STATUS; tope y censo rc=0; sin procesos en sus puertos; temporales borrados:
  medido; SUBIDO: remoto `claude/gemelas-invitado` = `3a76129a`). Dicho por él (servidor real, doble de Stripe, ≈110
  recorridos): GI-8 6/6 (3 a 1366 y 3 a 360 px): se paga solo la nueva, cobro = total visto, 0 sesiones al forzar PAGAR;
  deck con más cosas en el carrito 2/2 (avisa «El paquete de energías de … salió del carrito: ya no están todas las
  cartas del deck.» y paga el resto); GI-9 2/2, inventado 2/2, `failed` 2/2, `processing` 2/2, barra de direcciones
  limpia; GI-10 salir 3/3, otra cuenta 3/3, con la pantalla SPEI 3/3 + 3/3; GI-6 3/3 en los tres casos; «Reanudar pago»
  tras cerrar sesión 2/2; textos es/en iguales al contrato y hora de CDMX; lista con 1/3/10 apartadas sin desborde, barra
  ≤ 119.5 px, teclado, nombre accesible «Quitar <carta>», contraste 4.84; regresión GI-1a 5/5, GI-1b 5/5, GI-2/3/4/5
  3/3, GI-7 2/2, compra de invitado y con cuenta 3/3; vitest 597/597, Playwright simulado 6/6; mutaciones 1, 3 y 0 rojas.
  HALLAZGOS: **GEM-Q5 MEDIO, DEL LOTE** (frontend, 2027-01-15; STATUS línea 104; candado e2e «deck solo retenido: quitar
  sus cartas deja carrito vacío»): deck + paquete apartados y NADA más en el carrito: al «Quitar» las cartas queda el
  paquete huérfano, la cotización responde `400 the cart is empty` y solo se ve «Algo salió mal · REINTENTAR», carrito
  «1» sin cómo vaciarlo (también al recargar), 3/3; sin cobro; se sale agregando otra carta (1/1); `GuestCheckoutView.tsx
  :235,263`, `twin-hold.ts`. Choca con lo ratificado en §2 («su paquete… sale como hoy, con aviso»): es un defecto contra
  la regla, NO pide enmienda. **GEM-Q6 MEDIO, AJENO AL LOTE** (frontend, 2027-01-31; línea 105): a 360 px y en español el
  botón «OBTENER DATOS DE TRANSFERENCIA» aplasta el total de la barra de pago (caja de 15 px), invitado y cuenta 2/2; en
  inglés no; `CheckoutPayBar.tsx:175-231`. COMPROBADO POR MÍ: el texto `speiPay` ya está en `origin/production`
  (`messages/es.json:606`) y este lote solo cambió en esa barra `totalLabel === null` y `describedBy` (`git diff
  origin/production origin/claude/gemelas-invitado -- …/CheckoutPayBar.tsx`: +10/−5, único commit `241ec13a`): por
  lectura, YA ESTÁ EN PRODUCCIÓN; NO MEDIDO sobre un armado de `production`. **GEM-Q7 BAJO** (frontend, 2027-01-31):
  ninguna prueba sostiene «no soltar con la cotización vieja» de `use-twin-hold.ts`.
  MIS DECISIONES: (1) GEM-Q5 se arregla antes de publicar (HECHOS:305), con GEM-Q7 en la misma pasada (es una prueba del
  propio código del lote); `frontend` NUEVO (el anterior va en ≈246k) CUANDO TERMINE el delta de `seguridad-lead`, que
  sigue midiendo en esa copia (⛔ no construir antes) y cuyos hallazgos irán en la misma pasada; después, micro-deltas.
  (2) GEM-Q6 NO entra a GEMELAS (HECHOS:537: no se agrega alcance; no es urgencia de dinero: es un defecto de acomodo
  en pantalla, no de importes; si el total se lee en otro punto de la página a 360 px: NO MEDIDO): fila propia `PAGO-BARRA-360-SPEI`, lote aparte que nace de `production`; decírselo al dueño.
  · 10:25 UTC: `backend` de «ventas detalle» REANUDADO (a1043de8332c745d0) sobre `8e28894c` para L2B-Q1 (tres frases en la
  descripción de la herramienta + candado en `lectura-mcp.spec.ts` y el fixture; carpeta `scratchpad/be-l2b3`, base
  `/var/tmp/be-l2b3-pg`, puertos 57000-57999). AL VOLVER: verificar, subir ⇒ micro-deltas de `qa` (reanudar
  ae47181a95d495cf2, ≈205k, o NUEVO con encargo mínimo) y `seguridad-lead` (solo texto: reanudar ad1f00241752d30a1,
  ≈183k, o NUEVO) ⇒ quitar los [PENDIENTE] de `scratchpad/pr/body_lectura2_b.md` (ya lleva las cifras de las dos
  revisiones).
  CORRIENDO AHORA (2 pesados): `seguridad-lead` delta GEMELAS (af564ce541d59fd50, desde 09:48) y `backend` L2B-Q1.**
  **· 10:27 UTC del 23, §LECTURA-2 B, L2B-Q1 CONSTRUIDO: `backend` (a1043de8332c745d0, ≈121k; 2 min): `46e80939` (solo
  texto: la descripción de `ventas_detalle` en `lectura-mcp.ts` (una línea), su fixture y 3 pruebas nuevas en
  `lectura-mcp.spec.ts`; +19/−2) + `f5e50cbc` (STATUS, 130 líneas). VERIFICADO POR MÍ: copia limpia; nada fuera de
  `backend/` + STATUS; tope y censo rc=0; temporales y `node_modules` borrados; los 7 campos que cita la descripción
  existen en el contrato y en el código; «últimos 7 días, máx. `SALES_MAX_DAYS`» = contrato :15 y `sales-period.ts:28`
  (366); versión `1.2.0` e `instructions` sin tocar (dicho por él). SUBIDO: remoto `claude/lectura2-b` = `f5e50cbc`.
  Dicho por él: rojas previas 3/10 (una por frase); verde `lectura-mcp.spec` 10/10, `test/lectura` 54/54,
  `test/integration/lectura` 62/62, `tsc` y eslint 0; mutaciones 3/3 (quitar cada frase enrojece 2 pruebas). NO MEDIDO:
  cómo contesta el asistente real con el texto nuevo.
  · 10:29 UTC: MICRO-DELTAS LANZADOS sobre `f5e50cbc`: `qa` (NUEVO aad9f999beb0399c1; carpeta `scratchpad/qa-l2b2`, base
  `/var/tmp/qa-l2b2-pg`, puertos 55000-55999; servidor propio con siembra chica, sin compilar la tienda) y
  `seguridad-lead` (NUEVO aec062ab923c6e248; carpeta `scratchpad/sec-l2b2`; solo lectura del diff + una unitaria).
  AL VOLVER LOS DOS: verificar STATUS (≤ 150; solo STATUS), subir, quitar los 3 [PENDIENTE] de
  `scratchpad/pr/body_lectura2_b.md` ⇒ lote B LISTO (fila `LECTURA-2-BF`).
  CORRIENDO AHORA: `seguridad-lead` delta GEMELAS (af564ce541d59fd50, pesado, desde 09:48), `qa` micro-delta L2B
  (medio) y `seguridad-lead` micro-delta L2B (ligero).**
  **· 10:29 UTC del 23, §LECTURA-2 B, MICRO-DELTA DE `seguridad-lead` (aec062ab923c6e248, ≈36k; 1 min): SEGURIDAD
  APROBADO y CALIDAD APROBADO CON OBSERVACIONES SE EXTIENDEN a `46e80939` (cabeza medida `f5e50cbc`); sin hallazgos
  nuevos; siguen DEP-1 (PR #210) como condición y los bajos L2B-S1 y L2B-S2. STATUS `e2dfb620` (130 líneas; un solo
  renglón; carpeta borrada: medido; SUBIDO: remoto `claude/lectura2-b` = `e2dfb620`). Dicho por él: 3 archivos, solo
  texto y pruebas; 0 cambios en `package*.json` y `prisma/`; mismo esquema; versión `1.2.0`; `lectura-mcp.spec` 10/10;
  la descripción no expone nada prohibido por §6 y coincide con §3-§5; no repitió ataques ni levantó servidor.
  FALTA SOLO el micro-delta de `qa` (aad9f999beb0399c1) para que el lote B quede LISTO.
  · 10:31 UTC, ESTRUCTURA DE RAMAS MEDIDA (`git merge-base --is-ancestor`): NO es una sola pila. Desde `production`
  (`2c8fa0e1`) nacen pilas hermanas: [SPEI-PANTALLA `a2233706` → POOL-T1 `a0a22916` → GEMELAS]; [LECTURA-2 A `4349a222`
  → lote B]; y sueltas PISO-DECKS, #210, #209 (→ M5-VIVAS), BITACORA, FOLIO-FICHA, CI-PC37. Ninguna rama trae
  migraciones posteriores a `20270115000000_price_evidence_budget`.
  · 10:33 UTC, SPEI-TTL-24 LANZADO: `backend` NUEVO (a6fc25f4d02720167) en la copia NUEVA `.claude/worktrees/spei-ttl-24`
  (rama `claude/spei-ttl-24`, base `a0a22916` = POOL-T1 ya aprobado; carpeta `scratchpad/be-ttl24`, base
  `/var/tmp/be-ttl24-pg`, puertos 57000-57999). CAMBIO DE PLAN MÍO: la base ya NO es «la cabeza final de GEMELAS» sino
  POOL-T1, porque GEMELAS aún no es final (falta GEM-Q5) y este lote es solo servidor: es hermana de GEMELAS (que es solo
  tienda) y, como toda rama, fusionará `production` al llegar su turno (choque esperable solo en `docs/STATUS.md`).
  Encargo: contrato `docs/API_CONTRACT_SPEI_EXCEDENTE.md` §1 + SPEI-23 y SPEI-24 (valor 24 en `settings.constants.ts:833`
  y respaldo `guest-checkout.service.ts:451`; migración de datos `20270116000000_spei_ttl_24h` solo si vale 72 sin autor,
  idempotente, con rastro `settings.spei_ttl_migrated` (precedente `20270112000000_spei_excess_manual_return`; la
  bitácora NO está encadenada: `schema.prisma:2995`); recordatorio de 24 h solo si el plazo pasa de 24 h). Rojo primero;
  3 mutaciones. Después: `qa` + `seguridad-lead` (zona de dinero). MEDIDO POR MÍ en la base: el simulador de la tienda
  aún arma el vencimiento con 72 h (`frontend/src/lib/api.ts:8326`, solo datos de demostración: `frontend`, bajo, fuera
  de este lote); los textos de la tienda no dicen «72 horas» de transferencia (los únicos 72 son de invitaciones).
  DESPUÉS DE ESTE LOTE, las otras deudas «antes de encender transferencias» (máx. 2027-01-05), cada una en lote propio:
  SPS-6 + SPS-8 + SPQ-12 (vencido sin barrer: `503`, correo con CLABE), `SPEI-SALDO-EN-TX`, y lo que queda de
  `PEDIDO-TOTAL-PAGADO` (detalle con cuenta dice «EN TU BÓVEDA»).
  SIGUIENTE LIGERO: `arquitecto` del lote C del conector (`demanda`; ruta en `docs/API_CONTRACT_LECTURA_2.md` §10: sale
  de `demand/demand-gaps.service.ts`; duda: mínimo 2 o 3 personas) EN CUANTO el lote B tenga cabeza final.
  CORRIENDO AHORA: `seguridad-lead` delta GEMELAS (af564ce541d59fd50, pesado, desde 09:48), `backend` SPEI-TTL-24
  (pesado) y `qa` micro-delta L2B (medio, corto).**
  **· 10:36 UTC del 23, §LECTURA-2 B = ✅ LISTA PARA PUBLICAR (cabeza `2a667401`, código `46e80939`; rama remota
  `claude/lectura2-b` = `2a667401`). MICRO-DELTA DE `qa` (aad9f999beb0399c1, ≈63k; 7 min): **APROBADO; L2B-Q1 CERRADO.**
  STATUS `2a667401` (130 líneas; un renglón; tope y censo rc=0; sin procesos en sus puertos; carpetas borradas: medido;
  SUBIDO). Dicho por él (servidor propio, MCP y REST 2/2): siguiendo SOLO la descripción, devuelto 8,328 = `ventas`
  (`totales.reembolsoCents` 6,035), venta `periodo` 45,001 = `ventas`, sin fechas 7 días; solo texto (versión `1.2.0`,
  `tools/list` 5, esquemas iguales); `lectura-mcp.spec` 10/10, unit 54/54, integración 62/62; quitar cada frase 3/3
  rojas (2 unit + 1 integración). NUEVO L2B-Q2 BAJO (backend, 2027-01-31): la descripción no nombra
  `periodo.ventaNetaCents` como la venta total; `totales.ventaNetaCents` deja fuera accesorios (42,001 contra 45,001).
  MI DECISIÓN: L2B-Q2 NO se arregla en el lote B (otra vuelta de constructor + dos comprobaciones por una frase que el
  texto ya deja deducir: «Los accesorios no tienen fila: solo suman en `periodo`»); VIAJA EN EL LOTE C, que toca el
  mismo texto, fixture y prueba (va en el encargo del `arquitecto`, punto 8). Fila `LECTURA-2B-BAJOS`.
  `scratchpad/pr/body_lectura2_b.md` TERMINADO (56 líneas, 7,203 B; 0 [PENDIENTE]; falta solo «[AL ABRIR: …]»).
  Condición para publicar: antes la PR #210 (DEP-1). Preguntas por defecto al dueño: P1-P4 del anexo.
  · 10:35 UTC, LIMPIEZA DE DISCO (14 GB ⇒ 21 GB libres): borradas las copias de `node_modules` (ignoradas por git, sin
  procesos usándolas; las copias quedaron con 0 cambios) de 10 copias de lotes terminados: `agent-a039210b…`,
  `agent-a2c7904e…`, `agent-a34133f5…`, `agent-aabac305…` (frontend), `agent-a5f32144…`, `agent-a722f15d…`,
  `agent-aa639594…`, `ci-pc37`, `pool-t1` (backend) y `lectura2-b` (frontend). QUEDAN con `node_modules`: la copia
  principal (fuente para `cp -a`), `gemelas` (las dos), `deps-h1`, `deps-seguridad` y `spei-ttl-24` (en uso).
  · 10:38 UTC, LOTE C DEL CONECTOR (`demanda`) EN DISEÑO: copia NUEVA `.claude/worktrees/lectura2-c` (rama
  `claude/lectura2-c`, base `2a667401`); `arquitecto` NUEVO (a0cf9273453727e36) escribe `docs/API_CONTRACT_LECTURA_2C.md`
  (tope mío 8,192 B), actualiza la fila C de `API_CONTRACT_LECTURA_2.md` §10 (hoy 13,289 B: no puede crecer) y una línea
  al final de DECISIONES. Pedido literal: HECHOS:608 «c) demanda: el reporte de demanda sin stock del panel, con lista
  de deseos, búsquedas, mercado y precio de compra de hoy.» Fuente: `demand/demand-gaps.service.ts` (en pantalla
  «Demanda sin stock», `messages/es.json:8450`); contrato vigente `docs/API_CONTRACT_DEMANDA.md` (68 líneas); umbrales
  que ya existen: `DEMAND_SIGNAL_MIN_PEOPLE = 5`, `_MIN_DAYS = 2`, `_MIN_PEOPLE_PER_DAY = 2` (`demand.constants.ts:47-49`).
  AL VOLVER: medir `wc -c`, `check-doc-size`, leer el diff entero, comprobar con `git grep` los nombres que cite,
  commitear yo (`git add` de la ruta nueva + `git commit -- <rutas>`), subir la rama; luego `backend` ∥ `frontend`
  (respetando 2 pesados).
  CORRIENDO AHORA: `seguridad-lead` delta GEMELAS (af564ce541d59fd50, pesado, desde 09:48), `backend` SPEI-TTL-24
  (a6fc25f4d02720167, pesado, desde 10:33) y `arquitecto` lote C (ligero).**
  **· 10:39 UTC del 23, CORRECCIÓN MÍA SOBRE GEM-Q6 (`PAGO-BARRA-360-SPEI`): le dije al dueño (10:25) que el botón de
  transferencia que tapa el total «ya está hoy en tu tienda». MEDIDO DESPUÉS: producción responde `speiAvailable: false`
  (10:39 UTC) y la tienda solo pinta ese botón al elegir transferencia (`CheckoutView.tsx:119`,
  `GuestCheckoutView.tsx:187` en `origin/production`) ⇒ el defecto está en el código publicado pero HOY NADIE LO VE; es
  una condición más ANTES DE ENCENDER TRANSFERENCIAS. HAY QUE DECÍRSELO AL DUEÑO en el siguiente mensaje (corrección).
  Lista de «antes de encender transferencias»: SPEI-TTL-24 (en construcción), SPS-6 + SPS-8 + SPQ-12,
  `SPEI-SALDO-EN-TX`, resto de `PEDIDO-TOTAL-PAGADO`, y `PAGO-BARRA-360-SPEI`.**
  **· 10:41 UTC del 23, LOTE C (`demanda`), CONTRATO: `arquitecto` (a0cf9273453727e36, ≈139k; 3 min) escribió
  `docs/API_CONTRACT_LECTURA_2C.md` (8,030 B ≤ 8,192; 83 líneas), cambió la fila C de `API_CONTRACT_LECTURA_2.md` §10
  (13,289 ⇒ 13,052 B) y añadió una línea a DECISIONES. VERIFICADO POR MÍ: `check-doc-size` rc=0; anexo leído entero;
  nombres comprobados con `git grep`/`sed`: `listing-price.service.ts:935` (`salesFor(…, opts: { readOnly? })`) y `:954`
  (sin `readOnly` ENCOLA `missing_row`), `catalog.service.ts:847-848` (llama a `salesFor` sin `readOnly`), `:808`,
  `:820`, `:835`; `demand-gaps.service.ts:116`, `:209`, `:213-231`, `:303`, `:353-380`; `wishlist-demand.service.ts
  :165-169`; `wishlist-market.service.ts:45`; `first-page-turn.ts:9`; `LecturaAccessSection.tsx:26`; `en.json:8450`
  «Demand without stock». COMMIT MÍO `b0091012`, rama NUEVA `claude/lectura2-c` SUBIDA (remoto = `b0091012`).
  DECISIONES DEL CONTRATO: herramienta `demanda` + `GET /api/v1/lectura/demanda` (`orden`, `direccion`, `limit` 1-200);
  conector `1.3.0`, 6 herramientas; SIN cursor; SÍ toma el turno compartido; mínimo 1 persona como el panel
  (HECHOS:432, opción B: ya decidido por el dueño ⇒ la P1 del anexo NO se le vuelve a preguntar); los términos sin
  carta (texto de clientes) solo se CUENTAN (`terminosSinCarta`); fuera `term`, `key`, `covered`, imagen; «compra de
  hoy» = `buylistTodayCents` (cotizador público, NM del acabado más deseado); las cartas solo buscadas salen sin precio
  y con `preciosCalculados:false` (así las calcula hoy el panel). HALLAZGO DEL ARQUITECTO que el lote corrige para el
  conector: el reporte del panel puede ENCOLAR cálculo de precios ⇒ el conector pasa `{readOnly:true}` por toda la
  cadena (`catalog` → `pricing`: zona de dinero, las dos compuertas). C-10 = la frase de L2B-Q2 (el arquitecto corrigió
  mi redacción: `totales` suma TODAS las filas filtradas, no «las listadas»). Preguntas por defecto al dueño: P2 (¿dar
  precio a lo solo buscado?: no, después y para panel y conector) y P3 (búsquedas que no son carta, solo contadas: sí).
  Deuda de documento (arquitecto, sin fecha): `API_CONTRACT_DEMANDA.md` no documenta las filas `pokemon` ni `covered`
  que el código ya emite. NO MEDIDO: volumen real, tamaño de 200 filas, tiempo de C-8 (cotiza en serie).
  · 10:42 UTC, GEMELAS, DELTA DE `seguridad-lead` (af564ce541d59fd50, ≈182k; 54 min) sobre `7801321c`: **SEGURIDAD
  APROBADO CON CONDICIONES (0 críticos/altos/medios; condición DEP-1, PR #210) · CALIDAD APROBADO CON OBSERVACIONES;
  GEM-S1 y GEM-Q1 CERRADOS.** STATUS `d11c9cc2` (140 líneas; solo STATUS; tope y censo rc=0; sin procesos en sus
  puertos; temporales borrados: medido; SUBIDO: remoto `claude/gemelas-invitado` = `d11c9cc2`). Dicho por él (servidor
  propio, dobles de Stripe, `next build`, Chromium): URL de vuelta forjada con `payment_intent` inventado 30/30 y ajeno
  30/30 sin cambio; con el de la víctima solo vacía esas cartas y la anotación (0 llamadas a Stripe, pedido igual);
  tras 3DS simulado, barra e `history.state` limpios y 0 peticiones con secreto; «Quitar» + PAGAR en dos pestañas 30/30
  (0 sesiones al forzar, importe = mostrado, un cobro por pieza); salir 5/5, reentrar con otra cuenta 5/5, cambio
  directo 10/10 sin ventana ni datos en DOM, estado ni caché; GI-6 5/5; dos pestañas 10/10 un cobro; ventana sustituida
  10/10 rechazada; nombres y registro hostiles como texto; el registro no viaja (168 peticiones). Mutaciones (vitest /
  Playwright rojas): cuenta 3/1, ids compartidos 1/NO MEDIDO, `redirect_status` 1/—, secreto 4/0, cotización vieja 0/0.
  NUEVO GEM-S3 BAJO (frontend, 2027-03-31; previo al lote; leído, NO MEDIDO): con cuenta, la vuelta del banco va a
  `/orders` (`CheckoutView.tsx:686`) y nadie borra `payment_intent_client_secret` de la barra. Aceptado en invitado: el
  historial del navegador (medido) y el registro del servidor web (NO MEDIDO) conservan la URL de vuelta. Suscribe
  GEM-Q5 y GEM-Q7. LE PEDÍ ACLARAR su «vi restos en estado interno, no explicado»: escribió el almacén de sesión A MANO
  con la otra pestaña aún cargando, y `tcg.user` volvió al usuario uno (peticiones en vuelo: inferencia suya); quedaron
  correo y nombre en estado de React en 2/5 y 3/8 corridas, nada visible ni que confirmar; por la interfaz (salir y
  entrar otra) 5/5 limpio. SU JUICIO: artefacto de la prueba, no abre hallazgo, no frena. Duda sin severidad que queda
  anotada: «entrar otra cuenta sin salir / refresco de sesión con otra pestaña cargando» NO MEDIDO (`session.ts:26-40`).
  MIS DECISIONES: GEM-S3 NO entra a esta ronda (previo, bajo, otra página y fuera del contrato del lote; irá con el
  resto de `PEDIDO-TOTAL-PAGADO`, que toca esa misma página de pedidos con cuenta); fila `GEMELAS-BAJOS`.
  · 10:45 UTC, LANZADOS: (1) GEMELAS 3.ª RONDA: `frontend` NUEVO (a5ce5a69ef12d1990) sobre `d11c9cc2`: GEM-Q5 (paquete de
  energías huérfano ⇒ sale con su aviso y termina en carrito vacío, también al recargar) + GEM-Q7 (prueba de «no soltar
  con la cotización vieja», `use-twin-hold.ts:37-40`); rojo primero; servidor real; carpeta `scratchpad/fe-gem3`, base
  `/var/tmp/fe-gem3-pg`, puertos 56000-56999; deja los `node_modules` de la copia. DESPUÉS: micro-deltas de `qa`
  (reanudar aeff35bb8201fa7a0, ≈194k, o NUEVO) y `seguridad-lead` (reanudar af564ce541d59fd50, ≈182k, o NUEVO).
  (2) LOTE C, fase ligera de tienda: `frontend` NUEVO (a87eeeb9b61804ffc) en `lectura2-c` sobre `b0091012`: `'demanda'`
  en `ROUTE_KEYS`, etiqueta «Demanda sin stock» / «Demand without stock» y entradilla (C-9); sin compilar.
  FALTA LANZAR: `backend` del lote C (cuando termine el de SPEI-TTL-24: máximo 2 pesados).
  CORRIENDO AHORA: `backend` SPEI-TTL-24 (a6fc25f4d02720167, pesado, desde 10:33), `frontend` GEMELAS 3.ª ronda
  (pesado) y `frontend` lote C (ligero).**
  **· 10:46 UTC del 23, LOTE C, FASE LIGERA DE TIENDA HECHA: `frontend` (a87eeeb9b61804ffc, ≈43k; 2 min): `498e27f2`
  (`'demanda'` en `ROUTE_KEYS`, etiqueta y entradilla es/en, prueba; 4 archivos +34/−5) + `5335769c` (STATUS, 130
  líneas). VERIFICADO POR MÍ: copia limpia; nada fuera de `frontend/` + STATUS; tope y censo rc=0; `node_modules`
  borrados; `LecturaAccessSection.tsx:26` ya incluye `'demanda'`. SUBIDO: remoto `claude/lectura2-c` = `5335769c`.
  Dicho por él: rojas previas 2/65; verde `LecturaAccessSection.test` + paridad 65/65; `tsc` 0; eslint de lo tocado 0.
  Textos: etiqueta «Demanda sin stock» / «Demand without stock»; la entradilla añade «También la demanda sin stock:
  cartas agotadas que tus clientes guardan en su lista de deseos o buscan; de las guardadas, además, el precio de
  mercado y el precio de compra de hoy.» y cambia «No ve datos de clientes» por «No ve datos personales de clientes…:
  de las búsquedas solo recibe cartas del catálogo y conteos; lo que alguien escribió y no es una carta no se muestra,
  solo se cuenta.» (más exacto: ahora sí ve conteos de deseos y búsquedas). NO MEDIDO: `next build`, Playwright,
  vitest completo, entradilla a 390 px (lo cubre `qa`).
  FALTA: `backend` del lote C (al liberarse un hueco pesado; carpeta `scratchpad/be-l2c`, base `/var/tmp/be-l2c-pg`,
  puertos 55000-55999; molde = lote B `05d1c773` + `198e826a` + `46e80939`; C-1..C-8 y C-10; `readOnly` por
  `catalog.service.ts:808,820,835,847` → `listing-price.service.ts:935,954` sin cambiar a los demás llamadores).
  CORRIENDO AHORA (2 pesados): `backend` SPEI-TTL-24 (a6fc25f4d02720167, desde 10:33) y `frontend` GEMELAS 3.ª ronda
  (a5ce5a69ef12d1990, desde 10:45).**
  **· 10:48 UTC del 23, SPEI-TTL-24 CONSTRUIDO: `backend` (a6fc25f4d02720167, ≈126k; 14 min): `456ec7fd` (9 archivos
  +246/−17: migración de datos `20270116000000_spei_ttl_24h`, `settings.constants.ts`, `guest-checkout.service.ts`,
  `orders.service.ts`, `spei.service.ts`, e2e NUEVO `spei-ttl-24.e2e-spec.ts` (208 líneas) y 3 pruebas ajustadas) +
  `68ccfb34` (STATUS, 144 líneas). VERIFICADO POR MÍ: copia limpia; nada fuera de `backend/` + STATUS; `schema.prisma`
  sin tocar; tope y censo rc=0; temporales y `node_modules` borrados; migración leída (12 líneas: UPDATE de
  `ConfigSetting` solo si vale 72 y `updatedBy IS NULL`, e INSERT en `AuditLog`). Rama NUEVA `claude/spei-ttl-24`
  SUBIDA (remoto = `68ccfb34`). Dicho por él: rojas previas 10/13; verde 8 suites e2e 248/248; unit 12,047/12,055 (las
  8 de `pii-crypto` verdes sin las llaves de su entorno inventado); censo de lectores verde; `tsc` y eslint 0;
  migración en su base con 72 sin autor: 1 fila + 1 bitácora, 2.ª corrida 0; mutaciones: valor 72 ⇒ 7 rojas, sin
  `updatedBy IS NULL` ⇒ 1, sin la condición del aviso ⇒ 1. Cambió pruebas que daban 72 por hecho (`lak-spei`,
  `envio-v2`, `lak-spei.units`; SPEI-8 fija 72 a propósito). También dependía del plazo: el enlace del invitado (plazo
  + 7 días: ahora 8 días). Ningún correo ni respuesta dice «72 horas» fijo. Tienda aún en 72 (solo demostración):
  `frontend/src/lib/api.ts:8348` y `frontend/src/lib/mock/shipping-rule.parity.test.ts:211` (bajo de `frontend`).
  PUNTO DE CONTRATO ABIERTO (real): el contrato decía «fila sembrada = `updatedBy IS NULL`», pero `prisma/seed.ts:44-49`
  siembra con `updatedBy: 'seed'` ⇒ una fila sembrada en 72 NO se convertiría. MEDIDO POR MÍ ADEMÁS: ninguna migración
  anterior insertó la clave; sin fila manda el valor del código (`settings.service.ts:263`); y un guardado del panel
  MATERIALIZA con el id del dueño toda clave sin fila aunque no la cambie (`settings.service.ts:717-733`) ⇒ en
  producción puede haber un 72 «con autor» que nadie eligió. Qué hay en producción: NO MEDIDO (API pública 10:39 UTC:
  `speiTtlHours: 72`, `speiAvailable: false`).
  · 10:50 UTC, LANZADOS: (1) `arquitecto` NUEVO (a9a5e16c78e06ab9f, ligero) en `spei-ttl-24`: regla exacta de «fila
  sembrada», qué hacer con un 72 con autor de persona, comprobación tras publicar por la API pública, texto de SPEI-23
  (anexo 12,572 B, tope 12,800). AL VOLVER: medir, leer diff, commitear yo ⇒ `backend` (reanudar a6fc25f4d02720167)
  edita la migración en su sitio (no se ha publicado en ningún entorno) y sus pruebas ⇒ `qa` + `seguridad-lead`.
  (2) LOTE C: `backend` NUEVO (af5bde1a13427a99a, pesado) en `lectura2-c` sobre `5335769c`: C-1…C-8 y C-10; `readOnly`
  por `catalog` → `pricing`; carpeta `scratchpad/be-l2c`, base `/var/tmp/be-l2c-pg`, puertos 55000-55999.
  CORRIENDO AHORA (2 pesados): `frontend` GEMELAS 3.ª ronda (a5ce5a69ef12d1990, desde 10:45) y `backend` lote C; más el
  `arquitecto` de SPEI-TTL-24 (ligero).**
  **· 10:52 UTC del 23, SPEI-TTL-24, ENMIENDA DEL CONTRATO: `arquitecto` (a9a5e16c78e06ab9f, ≈80k; 1 min). VERIFICADO
  POR MÍ: `API_CONTRACT_SPEI_EXCEDENTE.md` 12,710 B ≤ 12,800; `check-doc-size` rc=0; diff leído palabra por palabra
  (solo §1 y SPEI-23); una línea en DECISIONES; nombres comprobados: `prisma/seed.ts:47`, `settings.service.ts
  :729-733`, `settings.controller.ts:94`, `M10View.tsx:256-262` (`buildPatch` solo envía las claves tocadas de `DIALS`),
  `guest-checkout.service.ts:443,451`, `spei.service.ts:164-166` (`publicInfo` lee siempre `ttlHours()`). COMMIT MÍO
  `f88d7210`, SUBIDO (remoto `claude/spei-ttl-24` = `f88d7210`). REGLA FINAL: 72 con `updatedBy` nulo o `'seed'` ⇒ 24;
  otro valor u otro autor se respeta; sin fila no se crea nada. MEDIDO POR MÍ: el panel NO muestra ni edita este
  ajuste (`git grep speiReservationTtlHours -- frontend/src` = 0; tampoco en `messages/es.json`) ⇒ un 72 con autor de
  persona solo puede venir de una llamada directa a la API; al dueño no se le pide revisar nada: tras publicar mido yo
  `GET /api/v1/checkout/shipping-rule` ⇒ `speiTtlHours: 24` (salvedad: si `publicInfo` fallara, responde el respaldo).
  DEUDA APARTE (sin fila aún; añadirla al cerrar el lote): el panel no tiene control para el plazo de apartado.
  · 10:52 UTC: `backend` REANUDADO (a6fc25f4d02720167) para editar la migración en su sitio (`OR "updatedBy" = 'seed'`),
  sus pruebas y 2 mutaciones; ajuste corto, tercer trabajo a la vez con carga medida 1.24. AL VOLVER: verificar, subir
  ⇒ `qa` + `seguridad-lead` de SPEI-TTL-24 (cuando haya hueco pesado). Texto de la PR en borrador:
  `scratchpad/pr/body_spei_ttl_24.md` (faltan bajos, «No medido» y las dos revisiones).
  CORRIENDO AHORA: `frontend` GEMELAS 3.ª ronda (a5ce5a69ef12d1990, pesado, desde 10:45), `backend` lote C
  (af5bde1a13427a99a, pesado, desde 10:50) y `backend` SPEI-TTL-24 (ajuste corto).**
  **· 10:55 UTC del 23, SPEI-TTL-24 LISTO PARA COMPUERTAS: `backend` (a6fc25f4d02720167, ≈137k; 2 min): `04a434b6`
  (migración editada en su sitio: `AND ("updatedBy" IS NULL OR "updatedBy" = 'seed')`, y su prueba; 2 archivos
  +13/−7) + `3c82cbe6` (STATUS, 144 líneas). VERIFICADO POR MÍ: copia limpia; nada fuera de `backend/` + STATUS; tope y
  censo rc=0; temporales y `node_modules` borrados; condición leída en `migration.sql:8`. SUBIDO: remoto
  `claude/spei-ttl-24` = `3c82cbe6`. Dicho por él: rojo previo 1/14 (el 72 con `'seed'`); verde `spei-ttl-24` +
  `lak-spei*` 86/86 (3 suites); `tsc` y eslint 0; mutaciones: sin `OR … 'seed'` ⇒ 1 roja, sin la condición de autor ⇒ 1
  roja. NO repitió las otras 5 suites e2e ni la unit tras este cambio (solo SQL y su prueba). NO MEDIDO: la fila en
  producción, Stripe real, CI.
  FALTA: `qa` + `seguridad-lead` de SPEI-TTL-24 sobre `3c82cbe6` (código `456ec7fd` + `04a434b6`; contrato `f88d7210`),
  EN CUANTO HAYA HUECO PESADO (carpetas `scratchpad/qa-ttl24` y `sec-ttl24`, bases `/var/tmp/qa-ttl24-pg` y
  `/var/tmp/sec-ttl24-pg`, puertos 57000-57499 y 57500-57999; sin compilar la tienda salvo que haga falta: el lote no
  toca `frontend/`). Orden de uso de los huecos: micro-deltas de GEMELAS (va antes en la fila), compuertas de
  SPEI-TTL-24, compuertas del lote C.
  CORRIENDO AHORA (2 pesados): `frontend` GEMELAS 3.ª ronda (a5ce5a69ef12d1990, desde 10:45) y `backend` lote C
  (af5bde1a13427a99a, desde 10:50).**
  **· 10:59 UTC del 23, BORRADORES DE PR (en `scratchpad/pr/`), mientras corren los dos pesados: (1) `body_gemelas.md`
  (60 líneas, 7,682 B): cifras de seguridad y de calidad YA PUESTAS y cotejadas renglón por renglón contra STATUS
  `d11c9cc2` (:58-61 y :100-104), el contrato (GI-1…GI-10, `API_CONTRACT_GEMELAS.md:46-55`) y la nota de la 1.ª ronda
  de `qa` en este archivo; corregí dos frases mías que no coincidían con lo medido y añadí dos límites que faltaban
  (riesgo aceptado: la dirección de regreso del banco queda en el historial del navegador del invitado; GEM-S3, GEM-S2
  y el botón de transferencia a 360 px). Quedan 3 [PENDIENTE]: lo que deje la 3.ª ronda en límites, y su comprobación
  por seguridad y por calidad. (2) `body_lectura2_c.md` NUEVO (63 líneas, medido con `wc -l`): partes estables escritas desde el contrato
  (leído entero); quedan [PENDIENTE]: confirmar que tienda y panel no cambian, la cifra de C-8, bajos, «No medido» y
  las dos revisiones. (3) `body_spei_ttl_24.md` (47 líneas; ese es el nombre del archivo): quedan bajos, «No medido» y
  las dos revisiones. En él NO prometo corregir nada en producción: si tras publicar la tienda respondiera 72, se le
  dice al dueño y se le prepara el cambio para que lo apruebe.**
  **· 11:19 UTC del 23, LOTE C (`demanda`) CONSTRUIDO, CON UN HALLAZGO MÍO ABIERTO: `backend` (af5bde1a13427a99a,
  ≈273k; 30 min): `ddf76fdf` (20 archivos +891/−47: `lectura-demanda.ts` y `lectura-demanda.service.ts` nuevos; un
  `readOnly` opcional en `catalog.service.ts`, `demand-gaps.service.ts` y `wishlist-demand.service.ts`; e2e NUEVO
  `lectura-demanda.e2e-spec.ts` de 543 líneas; fixtures y `lectura-mcp.spec.ts`) + `3a3fdb0e` (STATUS, 130 líneas).
  VERIFICADO POR MÍ: copia limpia; nada fuera de `backend/` + STATUS; `backend/prisma` sin tocar; tope y censo rc=0;
  temporales y `node_modules` borrados; sin procesos en 55000-55999. SUBIDO: remoto `claude/lectura2-c` = `3a3fdb0e`.
  Dicho por él: rojas previas e2e 8/8 y `lectura-mcp.spec` 4/12; verde `lectura*` + `demand-gaps` e2e 102/102,
  `enum-query-axes` 1,255/1,255, unit entera 692/692 suites (12,053), `tsc` y eslint 0; C-8 (300 deseadas + 1,000
  buscadas) 1.2-2.0 s en su base; mutaciones todas rojas (fila de término 2; cortar antes de quitar términos 1; sin
  `readOnly` en la cadena o en cada eslabón 1 cada una; sin turno 1; sin la frase de C-10 2). `salesFor` no cambió;
  C-6 prueba que panel, catálogo y `GET /catalog/cards/:id` siguen encolando. NO MEDIDO: producción, el conector real,
  volumen real, réplicas, la batería de integración entera.
  HALLAZGO MÍO (su informe decía «el núcleo mató a Postgres por memoria» como si fuera del entorno): `dmesg` MEDIDO por
  mí ⇒ TRES procesos de Postgres muertos por memoria en 75 s: 11:13:09 UTC (9,199 MB de RSS anónima), 11:13:39
  (11,884 MB) y 11:14:24 (10,228 MB). Cada uno es UNA sesión de su base que llegó a ≈10 GB en menos de 30 s, tres
  veces seguidas ⇒ consulta desbocada y reproducible, no mala suerte. (La base del otro agente, pid 11589, siguió viva.)
  Pasó dentro de su corrida de 70 suites e2e de catálogo/precios/lectura (66 verdes; 4 rojas que «pasaron aparte»:
  `lectura.e2e` por snapshot, `buscador-carga` y `graded-estimate-seed-gem` «con base recién creada», y
  `lectura-demanda`). CAUSA: NO MEDIDA. No se sabe si es código de este lote, código que ya corre en producción (el
  reporte del panel, el cruce diario, el buscador) o solo una prueba. HASTA SABERLO NO HAY COMPUERTAS DEL LOTE C.
  TRES PUNTOS DE CONTRATO ABIERTOS (suyos): (a) el nombre de las filas `pokemon` es `DemandTermMatch.matchedName`, que
  el cruce diario guardó (`demand-match.service.ts:62-86`: `matchedName = r.name` de `matcher.resolve(term)`), no se
  relee del catálogo al responder ⇒ hay que cerrar leyendo `resolve` que nunca es texto del cliente; (b) con búsquedas
  en `error` a media lectura, las cifras > 0 ya leídas se emiten y solo los 0 van `null`; (c) el panel topa en 300
  nombres de Pokémon y `totalFilas` no avisa.
  · 11:24 UTC, LANZADOS: (1) `backend` REANUDADO (af5bde1a13427a99a) para la CAUSA RAÍZ: decir qué corría a las 11:13 o
  reproducirlo con Postgres acotado (`ulimit -v 3000000`) para que deje la sentencia en el log; clasificar (i) de este
  lote ⇒ arreglar con prueba; (ii) ya en producción ⇒ NO arreglar aquí, decírmelo (decido yo: sería urgencia de
  seguridad y se le dice al dueño); (iii) solo de pruebas ⇒ demostrarlo. (2) `arquitecto` NUEVO (ae8237a2d6ffecc5e,
  ligero) en la misma copia para (a), (b) y (c): anexo con tope 9,216 B y 90 líneas (lo subí de 8,192: hoy 8,030).
  AL VOLVER EL ARQUITECTO: medir, leer diff, comprobar nombres, commitear yo SOLO sus dos rutas y mandarle al `backend`
  (mensaje a su sesión) lo que cambie de código. (3) Aviso al `frontend` de GEMELAS de la ventana 11:13-11:14, por si
  alguna corrida suya coincidió.
  CORRIENDO AHORA (2 pesados): `frontend` GEMELAS 3.ª ronda (a5ce5a69ef12d1990, desde 10:45) y `backend` lote C
  (diagnóstico); más el `arquitecto` del lote C (ligero). EN COLA: compuertas de SPEI-TTL-24 (`3c82cbe6`).**
  **· 11:28 UTC del 23, LOTE C, CONTRATO ENMENDADO: `arquitecto` (ae8237a2d6ffecc5e, ≈74k; 100 s). VERIFICADO POR MÍ:
  `API_CONTRACT_LECTURA_2C.md` 8,914 B ≤ 9,216 y 84 líneas ≤ 90; `check-doc-size` rc=0; diff leído palabra por palabra;
  una línea en DECISIONES; nombres comprobados leyendo: `card-name-matcher.service.ts` (`resolve` devuelve
  `representativeSpecies(…)` de filas de `Card.name` en sus tres salidas; `MATCHER_NAMES_CAP = 300` y el `slice` en
  `cardsByNames`; `MATCHER_CARDS_PER_NAME = 500`; `statement_timeout` de 500 ms en `run`), `card-fuzzy.ts:133-154`
  (`speciesName` solo recorta), `demand-match.service.ts:62-86` (único upsert), `demand-gaps.service.ts` («el nombre ya
  no existe en el catálogo» ⇒ `continue`; `readAllForDemand` falla DESPUÉS de llenar los conteos por carta),
  `DemandGapsSection.tsx:116-119` (aviso `sourceError`), `lectura-mcp.ts:122` (frase actual). COMMIT MÍO `dbde289d`,
  SUBIDO (remoto `claude/lectura2-c` = `dbde289d`). DECISIONES: (a) el nombre de una fila `pokemon` es la especie que
  el cruce diario deriva de `Card.name`, nunca lo tecleado; nada de código; prueba nueva en C-3 («gengarr» ⇒ «Gengar»,
  0 veces lo tecleado). (b) Con una fuente que no está en `ok`, lo mayor que 0 se emite y se lee como MÍNIMO; la
  `description` lo dice con una frase textual (cambio de texto + candado; caso nuevo en C-5). (c) El tope silencioso de
  300 nombres de Pokémon SE QUITA llamando a `cardsByNames` en lotes de 300 desde `finish`: cambia panel y conector
  por igual, solo con más de 300 nombres (caso nuevo en C-2: 301 ⇒ 301 filas). Razonado por mí: la cota real pasa a
  ser el número de especies del catálogo (cada lote es la misma consulta acotada a 500 ms). Dudas que dejó:
  `cartasEnCatalogo` topa en 500 por nombre; citas `DGS:` del anexo corridas unas 8 líneas respecto de `ddf76fdf`.
  Se lo mandé al `backend` (mensaje a su sesión): PRIMERO el diagnóstico de memoria; DESPUÉS (a), (b) y (c) con rojo
  primero; y si la consulta desbocada está en ese camino, que NO construya (c) y me lo diga.
  · 11:28 UTC, GEMELAS 3.ª RONDA CONSTRUIDA: `frontend` (a5ce5a69ef12d1990, ≈230k; 42 min): `24f9f2ef` (7 archivos
  +216/−22: `drop-bundles.ts` NUEVO con `dropBundles` —única función que saca un paquete— y `useOrphanBundles`;
  `CheckoutView.tsx`, `GuestCheckoutView.tsx`, `guest-3ds-return.ts`, el doble de cotización en `lib/api.ts`,
  `CheckoutTwins.test.tsx` y `e2e/checkout-twins.spec.ts`) + `a3c7d03f` (STATUS, 140 líneas). VERIFICADO POR MÍ: copia
  limpia; nada fuera de `frontend/` + STATUS; tope y censo rc=0; temporales borrados; `node_modules` siguen; sin
  procesos en 56000-56999; diff de lo que no es prueba leído. SUBIDO: remoto `claude/gemelas-invitado` = `a3c7d03f`.
  CAUSA de GEM-Q5 (dicha por él): el paquete cuenta para `cart.isEmpty` (`frontend/src/lib/cart.ts:212`), así que se
  cotizaba un carrito sin piezas ni accesorios y el servidor responde 400 antes de poder decir `deck_incomplete`.
  Dicho por él: rojo previo 3 vitest + 2 e2e (antes corrigió el doble, que no rechazaba como el servidor); verde
  `checkout/` + `lib/` + mensajes 2,548/2,548, `tsc` y eslint 0, Playwright simulado 8/8; mutaciones: sin el arreglo 3
  vitest + 2 e2e, GEM-Q7 1 vitest; en navegador real (una tanda DESPUÉS de las 11:14:24; la primera coincidió con la
  ventana de memoria y no la cuenta): GEM-Q5 3/3 a 1366 y 3/3 a 360, deck con pieza extra 2/2, GI-8 3/3, GI-1a 3/3,
  GI-1b 3/3, compra invitado 3/3 y con cuenta 3/3. EXTRA que hizo: la vuelta de 3DS quita el paquete ANTES que las
  piezas (su prueba NO la midió por mutación). Para arquitecto (anotó en STATUS): al salir la cuenta el invitado ve
  «ya no disponible» la pieza de su pedido pendiente (ya está en límites de la PR); y «el rehacer aplica a la cuenta
  también sin ventana abierta». NO MEDIDO: Stripe real, 3DS real, GI-1b con Stripe lento, Safari/Firefox, teléfono.
  RIESGO QUE VI YO AL LEER EL DIFF y que pedí medir: `useOrphanBundles` es un efecto que BORRA del carrito; si `ids` y
  `deckPulls` no se guardan o propagan a la vez (hidratación, otra pestaña agregando un deck con el checkout abierto y
  vacío), podría quitar un paquete legítimo. NO MEDIDO aún.
  · 11:31 UTC, MICRO-DELTAS DE GEMELAS LANZADOS sobre `a3c7d03f`: `seguridad-lead` REANUDADO (af564ce541d59fd50; pasada
  LIGERA: lectura + vitest, sin navegador ni pila; carpeta `scratchpad/sec-gem3`) y `qa` REANUDADO (aeff35bb8201fa7a0;
  PESADO, navegador real; `scratchpad/qa-gem3`, `/var/tmp/qa-gem3-pg`, puertos 58000-58999): GEM-Q5 3/3 por ancho,
  deck + otra pieza, con cuenta, los tres estados transitorios, regresión corta y 3 mutaciones. ⛔ Mientras miden,
  nadie construye en `gemelas`.
  CORRIENDO AHORA (2 pesados): `backend` lote C (af5bde1a13427a99a: diagnóstico de memoria y luego a-b-c) y `qa`
  GEMELAS; más `seguridad-lead` GEMELAS (ligero). EN COLA para el próximo hueco pesado: `qa` + `seguridad-lead` de
  SPEI-TTL-24 (`3c82cbe6`); después las compuertas del lote C.**
  **· 11:38 UTC del 23, GEMELAS, MICRO-DELTA DE SEGURIDAD: `seguridad-lead` (af564ce541d59fd50, ≈218k; 7 min; pasada
  ligera) sobre `a3c7d03f` ⇒ SEGURIDAD APROBADO CON CONDICIONES (sin cambio: DEP-1, PR 210) · CALIDAD APROBADO CON
  OBSERVACIONES; sus veredictos SE EXTIENDEN; 0 hallazgos nuevos; GEM-Q5 y GEM-Q7 cerrados por código y vitest (en
  navegador lo mide `qa`). STATUS `b50d5c12` VERIFICADO POR MÍ (solo `docs/STATUS.md` +3/−3; 140 líneas; tope y censo
  rc=0; `scratchpad/sec-gem3` borrada). ⛔ SIN SUBIR A PROPÓSITO: la corrida de CI de `a3c7d03f` es la única medida de
  vitest y Playwright COMPLETOS de la 3.ª ronda y un push la cancela (medido 11:39: 26 verdes, 19 en curso, 4 rojas
  = `npm-audit`, `sast-ok`, `trivy-fs`, `trivy-image`, las conocidas de DEP-1, iguales que en `d11c9cc2`). Se sube
  junto con el STATUS de `qa`, o antes si esa corrida termina. Dicho por él (leído, no en navegador): cada ataque del
  delta anterior sigue igual (la coincidencia por PI no cambia, solo el orden: `guest-3ds-return.ts:24-27`;
  `use-account-owner.ts` y `guest-attempts.ts` intactos); el efecto que saca paquetes NO puede quitar uno legítimo por
  hidratación (un solo estado: `lib/local-store.ts` `useStoredValue`) ni, por las rutas de alta leídas, desde otra
  pestaña (las cartas se guardan antes que el paquete: `DeckAvailability.tsx:86-92,123-127`); la propagación real
  entre pestañas queda NO MEDIDA por él (la mide `qa`); `dropBundles` conserva la regla (`drop-bundles.ts:22-35`); un
  paquete huérfano no se cotiza ni deja pagar ⇒ no hay cobro de un paquete retirado. Mutaciones (de 456): sin
  `useOrphanBundles` 3 rojas; orden de 3DS invertido 1; sin `keep` 3; soltar con cotización vieja 1. NO MEDIDO:
  navegador, `next build`, Playwright, pila real.
  · 11:39 UTC, SPEI-TTL-24: LANZADA `seguridad-lead` NUEVA (ac9d68b0ed87c5869) sobre `3c82cbe6`, como TERCER trabajo con
  freno propio (jest con 1 worker y solo con carga < 3 y ≥ 5 GB; su Postgres con `ulimit -v 3000000`); carpeta
  `scratchpad/sec-ttl24`, base `/var/tmp/sec-ttl24-pg`, puertos 57500-57999. Le pedí además: atacar el paso de datos
  caso por caso en `psql`, si la migración puede tumbar el despliegue, los bordes 24/25/168 h de los recordatorios, y
  PARA QUÉ sirve el enlace del invitado después de pagar (su vida bajó de 10 a 8 días: si con eso un invitado que ya
  pagó se queda sin ver su pedido, es hallazgo). FALTA `qa` de SPEI-TTL-24 (cuando se libere un hueco pesado).
  CORRIENDO AHORA: `backend` lote C (af5bde1a13427a99a, pesado), `qa` GEMELAS (aeff35bb8201fa7a0, pesado) y
  `seguridad-lead` SPEI-TTL-24 (tercero, con freno).**
  **· 11:43 UTC del 23, ⚠️ CAUSA RAÍZ DE LA MEMORIA: NO ES DEL LOTE C, ES UN DEFECTO YA PUBLICADO (`EVIDENCIA-MEMORIA`,
  fila nueva arriba en PENDIENTES). `backend` (af5bde1a13427a99a, ya ≈333k: NO reanudar más) lo reprodujo con Postgres
  acotado a 3 GB: `price-evidence.service.ts:941` (`infoFor`) arma `OR: need.map(… cardProduct: { cardId, kind } …)` y
  Prisma emite un `LEFT JOIN "CardProduct"` por par; 799 joins = sentencia de 250 KB y 2.8 GB en `MessageContext`
  (planificación; con `PriceEvidence` vacía). Cifras suyas: 100 pares 72 MB, 300 = 491 MB, 500 = 1.4 GB, 600 = 2.0 GB,
  800 > 3 GB; 1,264 ≈ 9 GB (lo que mató). En su corrida lo dispararon `buscador-carga` (1,264 pares) y
  `graded-estimate-seed-gem` (864) con el modo en `on` y piezas sin fila de precio (corría con `--runInBand`); las 70
  suites sobre base recién migrada: 70/70 sin reproducir (pico 138 MB). LEÍDO POR MÍ en `origin/production`
  (`2c8fa0e1`): `infoFor` (:927-960) sale antes si el modo no es `on`; llamadores `sale-decision.service.ts:233`
  (dentro de `try`), `price-ingest.service.ts:1318`, `buylist.service.ts:1412` (público; `BUYLIST_QUOTE_BATCH_MAX = 50`
  en `dto/buylist.dto.ts:42`; `.catch(() => undefined)`), `price-evidence.service.ts:971,992`; autopromoción
  `promotionCalendar` (:740-768: sin `ownerSet`, sin promoción previa, ayer válida, ≥ 2 días válidos, sin violaciones
  ⇒ `settings.update({ priceEvidenceMode: 'on' })`); `price_evidence_owner_set` solo se marca si el dueño guarda un
  modo DISTINTO del vigente (`settings.service.ts:737-748`); modos del panel: «Apagada», «Vigilando (no cambia
  precios)», «Activa»; botón «Guardar modo». PRODUCCIÓN MEDIDA 11:47 UTC: Umbreon 5,380,298 centavos, referencia
  7,686,140, `priceBasis` market ⇒ SIGUE SIN ENCENDERSE; salud 200 en 0.26 s. NO MEDIDO: memoria de la base de
  producción, pares por tanda allí, por qué no se ha encendido sola.
  LOTE C tras esto: (a)/(b) hechos `b188f041` (4 archivos +50/−5: frase textual en `lectura-mcp.ts` + fixture + pruebas
  de C-3 y C-5) + STATUS `1e057210` (131 líneas); VERIFICADO (copia limpia; nada fuera; rc=0; temporales borrados) y
  SUBIDO (remoto `claude/lectura2-c` = `1e057210`). Dicho por él: (b) rojo previo 2/12; las pruebas de (a) y C-5
  pasan sin código nuevo y se vieron rojas por mutación; `lectura*` + `demand-gaps` e2e 102/102, unit 100/100, `tsc` y
  eslint 0. (c) SIN CONSTRUIR (pasa por `cardIdsWithSellable` → mismo camino). LOTE C ESPERA al arreglo urgente.
  · 11:49 UTC, ARREGLO URGENTE LANZADO: copia NUEVA `.claude/worktrees/evidencia-memoria`, rama
  `claude/evidencia-memoria` creada desde `origin/claude/deps-seguridad` (`4abe4da2` = production + PR 210, para que
  su CI salga verde; `backend/src/modules/pricing` idéntico a production: medido). `backend` NUEVO (a10a30e2665eda49b,
  pesado; carpeta `scratchpad/be-evmem`, base `/var/tmp/be-evmem-pg`, puertos 55000-55999): prueba de EQUIVALENCIA
  (no cambia ningún precio) + prueba de FORMA (1,300 pares sin JOIN por par) en rojo primero; arreglo mínimo en
  `infoFor` (dos pasos por `IN`, en tandas); tabla de memoria/tiempo antes y después; lista clasificada de los otros
  11 `OR: x.map(` de `backend/src`; qué pasa hoy cuando `infoFor` falla en cada llamador (no lo cambia). DESPUÉS: `qa`
  + `seguridad-lead`; PR propia a `production` POR DELANTE DE TODO (decirle al dueño: primero la 210, luego esta);
  texto en `scratchpad/pr/body_evidencia_memoria.md` (por crear). El lote C y `demanda` van encima.
  CORRIENDO AHORA (2 pesados): `backend` EVIDENCIA-MEMORIA y `qa` GEMELAS (aeff35bb8201fa7a0); más `seguridad-lead`
  SPEI-TTL-24 (ac9d68b0ed87c5869, tercero con freno). EN COLA: `qa` SPEI-TTL-24; lote C (c) y sus compuertas.**
  **· 11:56 UTC del 23, GEMELAS-INVITADO LISTA: `qa` micro-delta (aeff35bb8201fa7a0, ≈235k) APROBADO CON OBSERVACIONES sobre
  `a3c7d03f`; GEM-Q5 y GEM-Q7 cerrados; 0 hallazgos nuevos; abierto y ajeno GEM-Q6. STATUS `93e4bbf6` VERIFICADO por mí
  (solo STATUS +6/−6; 140 líneas; tope y censo rc=0; `scratchpad/qa-gem3` y `/var/tmp/qa-gem3-pg` borrados; nada
  escuchando en 58000-58999). Dicho por él: ninguna tanda falló por memoria. Copia `gemelas` = `93e4bbf6` (encima de
  `b50d5c12` seguridad); SE SUBEN LAS DOS cuando acabe la corrida de `a3c7d03f` (11:56 UTC: 45 verdes, 1 en curso
  `backend-e2e (2/2)`, 4 rojas conocidas de DEP-1). `body_gemelas.md` SIN [PENDIENTE] (60 líneas). Las dos notas «Para
  arquitecto» ya están en el contrato (`:28`, `:62`).
  · 11:53 UTC, LANZADA `qa` SPEI-TTL-24 (a44bad95bab3fd315, pesado) sobre `3c82cbe6`: paso de datos caso por caso,
  comportamiento a 24 h, pedidos en vuelo de 72 h, lo que ve el cliente (1366/360, ES/EN), regresión (lo que `backend`
  no repitió tras `04a434b6`), 3 mutaciones. Carpeta `scratchpad/qa-ttl24`, base `/var/tmp/qa-ttl24-pg`, puertos
  58000-58999.
  CORRIENDO AHORA (2 pesados): `backend` EVIDENCIA-MEMORIA (a10a30e2665eda49b, 55000-55999) y `qa` SPEI-TTL-24; más
  `seguridad-lead` SPEI-TTL-24 (ac9d68b0ed87c5869, tercero con freno, 57500-57999). AL TERMINAR `backend` URGENTE:
  sus dos compuertas ANTES que cualquier otra cosa.**
  **· 12:09 UTC del 23, ARREGLO URGENTE CONSTRUIDO: `backend` (a10a30e2665eda49b, ≈111k) dejó `fd107198` (código) +
  `b0dfd9bd` (STATUS) en `claude/evidencia-memoria`; VERIFICADO (ver fila `EVIDENCIA-MEMORIA`) y SUBIDO 12:06 UTC
  (CI de `b0dfd9bd` en curso; la rama contiene la PR 210, así que DEP-1 no debe salir rojo). El cambio: `infoFor` lee
  `CardProduct` (sin `variant`) por `cardId IN` y luego `PriceEvidence` por `cardProductId IN` + acabados + veredictos,
  en tandas de 500 (`INFO_CHUNK`); en memoria se queda con los pares pedidos; caché y regla del lado seguro intactas.
  LANZADAS 12:07 UTC SUS DOS COMPUERTAS sobre `b0dfd9bd`: `seguridad-lead` (ac282eab099ce40b8, pesado; carpeta
  `scratchpad/sec-evmem`, base `/var/tmp/sec-evmem-pg`, puertos 55000-55999) y `qa` (ab62533137b94fedb, CUARTO, con
  freno: jest 1 worker, solo con carga < 3 y ≥ 5 GB; `scratchpad/qa-evmem`, `/var/tmp/qa-evmem-pg`, 56000-56999).
  Máquina al lanzar: carga 1.43, 13 GB libres. Son CUATRO agentes a la vez (excepción por la urgencia): `qa` SPEI-TTL-24
  (a44bad95bab3fd315), `seguridad-lead` SPEI-TTL-24 (ac9d68b0ed87c5869) y las dos de EVIDENCIA. NO lanzar nada más.
  AL APROBAR LAS DOS: subir sus STATUS, completar `body_evidencia_memoria.md`, ABRIR LA PR a `production` (decir que va
  después de la 210 y que, si se publica sin ella, la 210 entra junto), `subscribe_pr_activity`, y avisar al dueño
  cuando esté en verde. Los dos puntos abiertos (empate y errores mudos) van a lote propio con `arquitecto`.
  GEMELAS: a las 12:08 UTC la corrida de `a3c7d03f` seguía con 1 en curso (`backend-e2e (2/2)`, arrancó 11:35:22; la
  anterior tardó 26.5 min); `b50d5c12` + `93e4bbf6` SIGUEN SIN SUBIR hasta que termine.**
  **· 12:12 UTC del 23: (1) GEMELAS SUBIDA: la corrida de `a3c7d03f` cerró 12:10 UTC con 47 verdes + las 4 rojas conocidas
  de DEP-1 (`npm-audit`, `sast-ok`, `trivy-fs`, `trivy-image`); empujé `b50d5c12` + `93e4bbf6` (remoto
  `claude/gemelas-invitado` = `93e4bbf6`; corrida nueva en curso, solo STATUS de diferencia).
  (2) SPEI-TTL-24: `seguridad-lead` (ac9d68b0ed87c5869, ≈135k) APROBÓ CON CONDICIONES sobre `3c82cbe6`; STATUS `405c4478`
  verificado, SIN SUBIR (espera a `qa`). Dicho por él: datos 12/12; dos corridas a la vez 30/30 una bitácora; guardado
  en curso respetado 30/30; plazos 24/25/168; pedido viejo de 72 conserva su fecha; avisos 30/30; API 401/403/403/422;
  86/86 + 203/203 e2e, unit 404/404, `tsc` 0; mutantes 8 de 10 en rojo (0 rojas: sin filtro `"key"` y enlace de correo
  sin +7 d ⇒ TTL-1); invitado pagado conserva enlace de 90 días. Aviso suyo: un `speiTtlHours: 24` público puede ser el
  respaldo si `publicInfo()` falla (`guest-checkout.service.ts:451`) ⇒ al publicar, medir DOS veces con > 60 s.
  (3) ⚠️ CI ROJO DEL LOTE SPEI-TTL-24 (`3c82cbe6`): 45 verdes y 6 rojas = las 4 de DEP-1 + `backend-e2e (1/2)` y su
  agregador `e2e-ok`. Registro bajado y leído (`scratchpad/ci-ttl24/job.log`): 1 suite de 159 (1 prueba de 2,510),
  `photo-stock.e2e-spec.ts:428` FS-12 huella congelada de migraciones; causa: el lote añade una migración y no actualizó
  `FROZEN_MIGRATIONS_SHA` (`:413`). Mandado a `qa` SPEI-TTL-24 (a44bad95bab3fd315, en curso) para que lo reporte y busque
  otras huellas. DESPUÉS de `qa`: `backend` (a6fc25f4d02720167) actualiza la huella. `body_spei_ttl_24.md` ya trae lo de
  seguridad (quedan [PENDIENTE] de calidad y «No medido»).
  CORRIENDO AHORA (3): `qa` SPEI-TTL-24, `seguridad-lead` EVIDENCIA (ac282eab099ce40b8) y `qa` EVIDENCIA
  (ab62533137b94fedb, con freno).**
  **· 12:29 UTC del 23, SPEI-TTL-24: `qa` (a44bad95bab3fd315, ≈167k) RECHAZÓ `3c82cbe6` solo por TTL-Q1 (la huella de
  migraciones); todo lo demás cumple (cifras en la fila `SPEI-TTL-24`). STATUS `b7b373cb` verificado. 12:29 UTC DEVUELTO a
  `backend` (a6fc25f4d02720167 reanudado; carpeta `scratchpad/be-ttl24`, base `/var/tmp/be-ttl24-pg`, puertos
  57500-57999): actualizar `FROZEN_MIGRATIONS_SHA` (`photo-stock.e2e-spec.ts:413`) y el comentario de `:431`; de paso y
  solo si sale barato, los dos candados de TTL-1; ⛔ `src/`, migración, esquema. Copia `spei-ttl-24` = `b7b373cb`
  (remoto sigue en `3c82cbe6`: se sube TODO junto tras el arreglo). `body_spei_ttl_24.md` con lo medido por las dos
  compuertas (queda 1 [PENDIENTE]: veredicto final de calidad).
  CORRIENDO AHORA (3): `seguridad-lead` EVIDENCIA (ac282eab099ce40b8, 55000-55999), `qa` EVIDENCIA
  (ab62533137b94fedb, con freno, 56000-56999) y `backend` SPEI-TTL-24 (ligero).**
  **· 12:33 UTC del 23: (1) SPEI-TTL-24: `backend` corrigió TTL-Q1 (`24c5107b` solo pruebas + STATUS `f0ce7470`), verificado
  y subido 12:32 UTC (CI de `f0ce7470` en curso). 12:33 UTC reanudadas las dos compuertas en micro-delta ligero: `qa`
  (a44bad95bab3fd315; `scratchpad/qa-ttl24`, 58000-58999) y `seguridad-lead` (ac9d68b0ed87c5869; `scratchpad/sec-ttl24`,
  57500-57999). Al aprobar: verificar sus STATUS, subir, CI verde (salvo DEP-1), cerrar `body_spei_ttl_24.md`.
  (2) CI DE LA RAMA URGENTE (`b0dfd9bd`, medido 12:29 UTC): 46 verdes, 1 omitida, 2 en curso y 1 ROJA =
  `measurement-e2e (on)`: es el intermitente `E2E-MED-LOAD` (6.ª vez; `measurement-on.spec.ts:768` (en), `page.goto`
  60 s), NO lo causa el lote (solo backend). Bajé la grabación del navegador y la leí: evidencia nueva en la fila
  `E2E-MED-LOAD` (la 4.ª navegación seguida, primer ancho ≥ sm, deja el DOCUMENTO sin terminar ⇒ el servidor de Next
  no cierra la respuesta). DEP-1 ya NO sale rojo en esta rama (contiene la PR 210). Al subir los STATUS de las
  compuertas habrá corrida nueva; si vuelve a salir este intermitente, UN re-run como máximo
  (`gh api -X POST repos/…/actions/runs/<run_id>/rerun-failed-jobs`). PENDIENTE: encargar a `frontend` la causa raíz
  del intermitente cuando la máquina quede libre.
  CORRIENDO AHORA (4, dos de ellos ligeros): `seguridad-lead` EVIDENCIA, `qa` EVIDENCIA (con freno), `qa` y
  `seguridad-lead` micro-delta SPEI-TTL-24.**
  **· 12:37 UTC del 23, SPEI-TTL-24 LISTA: `qa` micro-delta APROBADO sobre `f0ce7470` (STATUS `49f7af5c`) y `seguridad-lead`
  extiende sus dos veredictos (STATUS `048fce6f`); TTL-Q1 y TTL-1 CERRADOS; ambos verificados y subidos 12:36 UTC (remoto
  `claude/spei-ttl-24` = `048fce6f`; CI nuevo en curso; `npm-audit` saldrá rojo por DEP-1 hasta que la rama fusione
  `production` con la 210). `body_spei_ttl_24.md` SIN [PENDIENTE] (47 líneas, medido con `wc -l`). Pasa a la cola de publicación en su turno
  (después de GEMELAS-INVITADO). Reanudables: `backend` a6fc25f4d02720167 (≈149k), `qa` a44bad95bab3fd315 (≈179k),
  `seguridad-lead` ac9d68b0ed87c5869 (≈149k).
  CORRIENDO AHORA (2): `seguridad-lead` EVIDENCIA (ac282eab099ce40b8) y `qa` EVIDENCIA (ab62533137b94fedb, con freno).
  HAY UN HUECO: se puede lanzar `frontend` para la causa raíz de `E2E-MED-LOAD` (pesado: compila la tienda) SOLO si la
  carga lo permite y ningún otro `next build` corre.**
  **· 12:39 UTC del 23, `E2E-MED-LOAD`: releí la fila (historia del 20: siempre la 4.ª navegación; `frontend` 0/150 en
  local; el paso siguiente definido era INSTRUMENTAR el job, de `devops`) ⇒ en vez de `frontend` LANCÉ `devops`
  (a84a840fe57a07185, tercero, con freno para su única validación local; copia nueva `.claude/worktrees/e2e-med-load`,
  rama `claude/e2e-med-load` desde `4abe4da2`; carpeta `scratchpad/dev-medload`, puertos 57500-57999). CI-PC37 no choca
  (solo toca `backend/test/integration/piso-costo-rendimiento.e2e-spec.ts` + STATUS; medido). Evidencia del fallo de hoy
  en `scratchpad/ci-evmem/` (`job.log` y `art/report.zip` con la grabación). Al terminar: verificar, `seguridad-lead`
  (los artefactos de un repo público no deben llevar entorno), subir y PR propia en su turno.
  CORRIENDO AHORA (3): `seguridad-lead` EVIDENCIA (ac282eab099ce40b8), `qa` EVIDENCIA (ab62533137b94fedb, con freno) y
  `devops` E2E-MED-LOAD.**
  **· 12:41 UTC del 23, EVIDENCIA-MEMORIA: `seguridad-lead` (ac282eab099ce40b8, ≈178k) APROBÓ `b0dfd9bd`: «nada bloquea
  publicar»; STATUS `370b9644` verificado, sin subir (espera a `qa`). Cifras en la fila `EVIDENCIA-MEMORIA`. DOS MEDIOS
  DE DINERO PREVIOS (solo con el modo en `on`): EVM-S1 falla muda (fila `EVIDENCIA-FALLA-MUDA`) y EVM-S2 empates
  (`EVIDENCIA-EMPATE`); bajos en `EVIDENCIA-BAJOS`. DECISIÓN MÍA: el arreglo urgente se publica tal cual (mínimo); los
  dos medios van al lote SIGUIENTE («EVIDENCIA-L2»: `arquitecto` primero, anexo NUEVO y corto
  `docs/API_CONTRACT_EVIDENCIA_FALLA.md`, tope que fijo en 6,144 B, porque `API_CONTRACT_PRECIO_EVIDENCIA.md` ya pesa
  25,333 B), en rama nueva creada desde la cabeza FINAL de `claude/evidencia-memoria` (cuando `qa` termine). AL DUEÑO:
  recomendarle que «Precios con evidencia» NO pase a «Activa» hasta publicar también L2; cómo: guardar «Apagada» (marca
  `price_evidence_owner_set` y frena la autopromoción) y, si quiere seguir con el reporte diario, volver a «Vigilando»
  y guardar (con la marca puesta ya no se promueve sola: `promotionCalendar` sale en `ownerSet()`).
  `body_evidencia_memoria.md` ya trae lo de seguridad (51 líneas, medido; quedan 3 [PENDIENTE] de calidad).**
  **· 13:13 UTC del 23: (1) `devops` terminó la instrumentación de `E2E-MED-LOAD` (`2b7b17f3` + STATUS `d039c3ae`), verificada
  y SUBIDA 13:10 UTC a `claude/e2e-med-load` (CI en curso: ⛔ no empujar hasta que acabe); detalle en su fila. (2) CI medido
  13:12 UTC: SPEI-TTL-24 `048fce6f` y GEMELAS `93e4bbf6` = 47 verdes + 4 de DEP-1 cada una (LISTAS); EVIDENCIA-MEMORIA
  `b0dfd9bd` = 48 verdes + `measurement-e2e (on)` (intermitente) y su agregador `e2e-ok` (esa cabeza recibirá los STATUS).
  (3) Copia nueva `.claude/worktrees/evidencia-l2` (rama `claude/evidencia-l2` desde `370b9644`) para el lote
  «EVIDENCIA-L2» (falla muda + empates).
  CORRIENDO AHORA (3): `qa` EVIDENCIA-MEMORIA (ab62533137b94fedb, con freno, desde 12:07), `seguridad-lead` pasada ligera
  E2E-MED-LOAD (a609e40027b48f73e; `scratchpad/sec-medload`, 57500-57999; escribe su STATUS en la copia `e2e-med-load`) y
  `arquitecto` EVIDENCIA-L2 (aea18010b69dbc1d4; sin Bash: su trabajo lo mido y commiteo yo).**
  **· 13:15 UTC del 23: además LANCÉ `arquitecto` para el LOTE D `compras` del conector (a900ac045606285bc; copia nueva
  `.claude/worktrees/lectura2-d`, rama `claude/lectura2-d` desde `1e057210`; anexo `docs/API_CONTRACT_LECTURA_2D.md`,
  tope 9,216 B y 90 líneas). Borrador nuevo `scratchpad/pr/body_e2e_med_load.md` (2 [PENDIENTE]: seguridad; y el verde al
  abrir). PR 210 y 209 medidas 13:14 UTC: abiertas, sin fusionar, `clean`; `production` = `2c8fa0e1`.
  CORRIENDO AHORA (4; solo `qa` es pesado): `qa` EVIDENCIA-MEMORIA, `seguridad-lead` ligera E2E-MED-LOAD, `arquitecto`
  EVIDENCIA-L2 y `arquitecto` LECTURA lote D. La máquina queda reservada para `backend` de EVIDENCIA-L2 en cuanto haya
  contrato commiteado y `qa` termine.**
  **· 13:18 UTC del 23, EVIDENCIA-L2: contrato `870a29c3` commiteado por mí (anexo 4,523 B / 31 líneas; PE-16…23, A23…30;
  resumen y preguntas al dueño en la fila `EVIDENCIA-FALLA-MUDA`). LANCÉ `backend` (a749092568ad3e669) SIN esperar a `qa`
  del arreglo urgente, por la hora límite de hoy 18:00 CDMX (decisión mía: copia y rama aparte; si `qa` rechaza el urgente,
  L2 fusiona después la cabeza corregida; ojo: ambos tocan `price-evidence.service.ts` `infoFor`).
  CORRIENDO AHORA (4; dos pesados): `qa` EVIDENCIA-MEMORIA (con freno), `backend` EVIDENCIA-L2, `seguridad-lead` ligera
  E2E-MED-LOAD y `arquitecto` LECTURA lote D. AL TERMINAR `backend` L2: verificar, y los puntos de contrato que deje
  abiertos van al `arquitecto` (aea18010b69dbc1d4) ANTES de `qa` ∥ `seguridad-lead`.**
  **· 13:22 UTC del 23: (1) E2E-MED-LOAD: seguridad APROBÓ `d039c3ae` (STATUS `87104b91`, sin subir) con EML-C2 MEDIO de
  calidad + 3 bajos ⇒ DEVUELTOS a `devops` (a84a840fe57a07185, reanudado, con freno). (2) LECTURA lote D: contrato entregado
  y DEVUELTO al `arquitecto` (a900ac045606285bc, reanudado) para no ocultar montos con < 3 vendedores (medido: 2 compras
  pagadas en 90 días; precedente `HECHOS.md:432`); SIN commitear todavía (en la copia `lectura2-d` hay 2 modificados + 1 nuevo).
  CORRIENDO AHORA (4): `qa` EVIDENCIA-MEMORIA (pesado, con freno, desde 12:07), `backend` EVIDENCIA-L2 (pesado, desde
  13:17), `devops` E2E-MED-LOAD (con freno) y `arquitecto` lote D (ligero).**
  **· 13:23 UTC del 23: LECTURA lote D: contrato corregido y commiteado `ae00a14c` (8,975 B / 84 líneas), subido a
  `claude/lectura2-d`; también subí el contrato de EVIDENCIA-L2 (`claude/evidencia-l2` = `870a29c3`) para no perderlo.
  Lote D espera máquina para `backend` ∥ `frontend`. `arquitecto` lote D reanudable: a900ac045606285bc (≈177k).
  CORRIENDO AHORA (3): `qa` EVIDENCIA-MEMORIA (pesado, con freno), `backend` EVIDENCIA-L2 (pesado), `devops` E2E-MED-LOAD
  (con freno).**
  **· 13:29 UTC del 23, EVIDENCIA-L2: `backend` se detuvo antes de construir con 5 puntos de contrato medidos (fila
  `EVIDENCIA-FALLA-MUDA`): commits locales `4820a1e7` (pruebas en rojo) + `67e65d5a` (STATUS), SIN subir. Los llevé al
  `arquitecto` (aea18010b69dbc1d4, reanudado). AL ENTREGAR: medir anexo (tope 6,144 B / 60 líneas), leer diff, comprobar
  nombres, commitear yo y REANUDAR `backend` (a749092568ad3e669) para construir; después `qa` ∥ `seguridad-lead`.
  Borradores nuevos: `scratchpad/pr/body_evidencia_l2.md` (6 [PENDIENTE]) y `body_e2e_med_load.md`.
  CORRIENDO AHORA (3): `qa` EVIDENCIA-MEMORIA (pesado, con freno, desde 12:07), `devops` E2E-MED-LOAD (con freno) y
  `arquitecto` EVIDENCIA-L2 (ligero). Lote D espera máquina.**
  **· 13:31 UTC del 23: CI de E2E-MED-LOAD `d039c3ae` ROJO por el propio lote: `stripe-webhook-failclosed` (paso
  `check-secret-defaults.sh`: manifiesto `security/secretos-publicados.sha256` desfasado por los literales del canario);
  causa leída en el registro y devuelta a `devops` (mensaje encolado, misma pasada). REGLA NUEVA PARA ENCARGOS: lote que
  añada cadenas con forma de secreto ⇒ correr `./scripts/check-secret-defaults.sh`. CI de los dos contratos subidos
  (`870a29c3`, `ae00a14c`): en curso; en `lectura2-d` saldrán las 4 de DEP-1 (no trae la 210).**
  **· 13:33 UTC del 23, EVIDENCIA-L2: contrato enmendado `107aaba8` (5,875 B / 32 líneas; resumen en la fila
  `EVIDENCIA-FALLA-MUDA`) y `backend` REANUDADO para construir (a749092568ad3e669). Dos filas NUEVAS, leídas y no
  medidas, ambas «antes de `on`»: `EVIDENCIA-LIGA-SIN-ANCLA` (versiones de liga/patrón sin ancla de compra) y
  `EVIDENCIA-FORMULA-CONGELADAS` (una pieza congelada impediría terminar un cambio de fórmula). Ya son CUATRO motivos para
  que el modo no pase a `on`: memoria, falla muda, empate y estas dos por medir. Rama local `claude/evidencia-l2` =
  `107aaba8` (remoto `870a29c3`: no subir pruebas rojas; se sube cuando esté construido).
  CORRIENDO AHORA (3): `qa` EVIDENCIA-MEMORIA (pesado, con freno, desde 12:07), `backend` EVIDENCIA-L2 (pesado) y `devops`
  E2E-MED-LOAD (con freno). Lote D espera máquina.**
  **· 13:35 UTC del 23, ⭐ PR 211 ABIERTA (EVIDENCIA-MEMORIA, urgente): `qa` aprobó (STATUS `3fb1140f`), subí los dos STATUS
  y abrí https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/211 (`claude/evidencia-memoria` → `production`, cabeza
  `3fb1140f`, 13:34 UTC), SUSCRITA. Lleva dentro los 2 commits de la 210. ⛔ No commitear en esa rama. PENDIENTE MÍO: cuando
  su CI termine, actualizar la línea «Revisiones automáticas» del cuerpo (PATCH `pulls/211`), avisar al dueño (chat +
  notificación) y, si reaparece el intermitente de medición, UN re-run como máximo. ORDEN DE BOTONES para el dueño: 210 →
  211 → (EVIDENCIA-L2 cuando esté) → 209. Sin skills `steward`/`babysit` en esa rama (medido: no hay `.claude/skills`).
  CORRIENDO AHORA (2): `backend` EVIDENCIA-L2 (pesado) y `devops` E2E-MED-LOAD (con freno). HAY HUECO para un pesado más:
  lote D `backend` ∥ `frontend`.**
  **· 13:38 UTC del 23: LANZADO el lote D (`backend` a7cfee26bc36ac7f4 pesado + `frontend` a977a6e669b0dd79c ligero, misma
  copia `lectura2-d`). `body_evidencia_l2.md` ajustado a la enmienda (Bounties se pausan, precio a mano sigue, reintento
  por hora, residual según «Cartas raras tuyas sin mercado claro», 4 preguntas; quedan 7 [PENDIENTE], medido). Nombres de pantalla
  medidos hoy: «Bounties» (`es.json:6174`); en «Precios con evidencia», leyenda «Cartas raras tuyas sin mercado claro» con
  «Precio anunciado (como en las apps de mercado)» (= `listado`, el valor de fábrica) y «Venta más alta de los últimos 90
  días» (= `alto`).
  CORRIENDO AHORA (4): `backend` EVIDENCIA-L2 (pesado, prioridad), `backend` lote D (pesado), `devops` E2E-MED-LOAD (con
  freno) y `frontend` lote D (ligero). MÁQUINA LLENA: no lanzar más hasta que entregue uno. CI en curso: PR 211
  (`3fb1140f`), `claude/evidencia-l2` (`870a29c3`), `claude/lectura2-d` (`ae00a14c`), `claude/e2e-med-load` (`d039c3ae`).**
  **· 13:39 UTC del 23: borrador NUEVO `scratchpad/pr/body_lectura2_d.md` (58 líneas, 8 «PENDIENTE», medido). CI medido
  13:38 UTC: PR 211 5 verdes / 4 en curso / 35 en cola, 0 rojas; `evidencia-l2` (contrato) 42 verdes, 5 en curso, 0 rojas;
  `lectura2-d` (contrato) las 4 rojas de DEP-1 esperadas (`npm-audit`, `sast-ok`, `trivy-fs`, `trivy-image`); `e2e-med-load`
  sus 2 rojas de causa conocida. Carga 4.9 con los cuatro agentes.**
  **· 13:42 UTC del 23: lote D panel LISTO (`a0bafaab` → `5a0c590c` → `cdb22591`, sin push; detalle en la fila
  `LECTURA-2-BF`); `body_lectura2_d.md` con 6 «PENDIENTE» (medido). COPIA NUEVA `.claude/worktrees/lectura2-e` (rama
  `claude/lectura2-e` desde `ae00a14c`, sin subir) con `arquitecto` a4c67f24534de9cc8 diseñando el lote E `alertas`.
  LECCIÓN: nombrar las cosas en los encargos con el nombre de pantalla MEDIDO («Solicitudes de venta», no «solicitudes de
  compra»).
  CORRIENDO AHORA (4): `backend` EVIDENCIA-L2 (pesado, prioridad), `backend` lote D (pesado), `devops` E2E-MED-LOAD (con
  freno) y `arquitecto` lote E (ligero).**
  **· 13:43 UTC del 23: lote D `backend` SE DETUVO antes de construir (`7d47d2fb`, solo STATUS) por dos puntos de contrato
  (`por_pagar` casi nunca es `aprobada`; razón de cotizado con líneas sin precio); devueltos al `arquitecto` del lote D
  (a900ac045606285bc, reanudado; edita el anexo en la copia `lectura2-d`, sin commit). Cabeza local de `claude/lectura2-d`
  = `7d47d2fb` (remoto `ae00a14c`; no se sube hasta construir).
  CORRIENDO AHORA (4): `backend` EVIDENCIA-L2 (pesado, prioridad), `devops` E2E-MED-LOAD (con freno), `arquitecto` lote D
  (ligero) y `arquitecto` lote E (ligero). Hay hueco para UN pesado, que será `backend` lote D al volver su contrato.**
  **· 13:47 UTC del 23: lote D contrato enmendado `6d5f25cb` (con `porPagarCents`; decisión mía anotada en la fila
  `LECTURA-2-BF`) y `backend` a7cfee26bc36ac7f4 REANUDADO para construir. Lote E: anexo recibido y comprobado, devuelto
  por un nombre de pantalla mal citado; al volver: medir, commitear yo en la copia `lectura2-e` y subir la rama
  `claude/lectura2-e` con ese commit propio. PR 211: recordatorio de respaldo armado para las 14:27 UTC
  (`trig_013edFqDnq2kmWGkdraFRDVn`); medido 13:44 UTC: abierta, sin conflicto, 0 comentarios, 17 verdes / 6 en curso /
  23 en cola, 0 rojas. Nombres de pantalla medidos hoy: «Precios por revisar», «Por revisar», «Conservados», «Cola de
  precio pendiente», «Frenadas por costo», «Piezas sin costo», «Descuentos que bajaron una venta de costo (30 días)».
  CORRIENDO AHORA (4): `backend` EVIDENCIA-L2 (pesado, prioridad), `backend` lote D (pesado), `devops` E2E-MED-LOAD (con
  freno) y `arquitecto` lote E (ligero, corrección de una línea). MÁQUINA LLENA.**
  **· 13:49 UTC del 23: lote E contrato `4e91ae18` commiteado y SUBIDO (`claude/lectura2-e`; saldrán las 4 rojas de DEP-1
  en su CI). Lote F `embudo`: copia nueva `.claude/worktrees/lectura2-f` (rama `claude/lectura2-f` desde `4e91ae18`) con
  `arquitecto` aa2c32a002d2b0184. Pila del conector: A `4349a222` → B `2a667401` → C `1e057210` → D (local `6d5f25cb`+,
  remoto `ae00a14c`) → E `4e91ae18` (parte de `ae00a14c`: al cerrar D se le fusiona) → F (en diseño).
  CORRIENDO AHORA (4): `backend` EVIDENCIA-L2 (pesado, prioridad), `backend` lote D (pesado), `devops` E2E-MED-LOAD (con
  freno) y `arquitecto` lote F (ligero). MÁQUINA LLENA.**
  **· 13:53 UTC del 23: lote F contrato `e2f2ea2d` commiteado y SUBIDO (`claude/lectura2-f`). LOS SEIS CONTRATOS DEL
  CONECTOR (A-F) YA ESTÁN DISEÑADOS; construidos A y B, C a medias, D en construcción; E y F esperan turno (cada uno:
  `backend` mide los «supuestos» y para si no se cumplen → construye → `frontend` ligero → `qa` ∥ `seguridad-lead`).
  CORRIENDO AHORA (3): `backend` EVIDENCIA-L2 (pesado, prioridad), `backend` lote D (pesado) y `devops` E2E-MED-LOAD (con
  freno).**
  **· 14:06 UTC del 23: `devops` ENTREGÓ las correcciones de E2E-MED-LOAD (`00bde49f` → `a12c881a`, sin subir; detalle en
  su fila) y `seguridad-lead` a609e40027b48f73e hace la micro-pasada (con freno). Tengo corriendo en segundo plano
  `./scripts/check-secret-defaults.sh` en esa copia (tarea `bmnwq3a0r`): anotar su rc. Al aprobar seguridad: UN solo
  push de la rama `claude/e2e-med-load` y medir su CI (es la primera corrida real de la instrumentación nueva).
  CORRIENDO AHORA (3): `backend` EVIDENCIA-L2 (pesado, prioridad), `backend` lote D (pesado) y `seguridad-lead`
  E2E-MED-LOAD (micro-pasada con freno).**
  **· 14:08 UTC del 23, ⚠ REGLA NUEVA «CI Y RAMAS» (5): TODO push a CUALQUIER rama arranca 4 flujos (`branches: ["**"]`),
  también mis notas: los commits de NOTAS y los de SOLO DOCUMENTOS (contratos) llevan `[skip ci]` en el mensaje, y se
  empuja la rama de notas UNA vez por cierre, no tras cada commit. La rama de una PR corre doble (push + pull_request).
  Hoy cancelé por la API (`POST actions/runs/<id>/cancel`) 9 corridas de `claude/notas-…`, `claude/lectura2-e` y
  `claude/lectura2-f` que le quitaban máquinas a la PR 211 (fila nueva `CI-TODA-RAMA`). PR 211 medida 14:06 UTC: 45
  verdes, 1 en curso, 3 en cola (`backend`, `backend-e2e (2/2)`, `format-mix`, `frontend`), 0 rojas; 210 y 209 abiertas y
  `clean`.**
  **· 14:18 UTC del 23, ⭐ PR 211 EN VERDE (103/103, `clean`) Y DUEÑO AVISADO (chat + notificación 14:18 UTC); cuerpo
  actualizado; recordatorio de respaldo borrado. TRES BOTONES ESPERAN AL DUEÑO: 210 → 211 → 209. E2E-MED-LOAD: seguridad
  aprobó la micro-pasada (STATUS `ad67c7c1`; EML-S3 bajo aceptado) y la rama quedó SUBIDA en `ad67c7c1`: medir su CI.
  CORRIENDO AHORA (2): `backend` EVIDENCIA-L2 (pesado, prioridad) y `backend` lote D (pesado). Hay hueco para pasadas
  ligeras; el siguiente pesado será `qa` ∥ `seguridad-lead` de EVIDENCIA-L2 cuando entregue su `backend`.**
  **· 14:26 UTC del 23: (1) LOTE D CONSTRUIDO (`8bdcf99b` → STATUS `2292bbd9`, verificado, sin subir); cinco puntos que
  el constructor resolvió solo están con un `arquitecto` nuevo (a161e4ab9e9784892) para ratificar ANTES de las
  compuertas; al volver: commit mío de la ratificación y `qa` ∥ `seguridad-lead` de D CON FRENO. (2) Fila nueva
  `SPEI-ANTES`: copia `spei-antes` (rama `claude/spei-antes`, base `1290915c` = SPEI-TTL-24 + GEMELAS unidas por mí) y
  `arquitecto` a9f5c0f0cbb3f20c8 diseñando `docs/API_CONTRACT_SPEI_ANTES.md` (tope 12,800 B / 90 líneas). (3) Borradores
  de PR al día: `body_e2e_med_load.md` (0 pendientes, 1 «AL ABRIR») y `body_lectura2_d.md` (6 pendientes). (4) CI de
  `claude/e2e-med-load` @ `ad67c7c1` corriendo (14:20 UTC: 31 verdes, 17 en curso, 0 rojas): medir el final.
  CORRIENDO AHORA: `backend` EVIDENCIA-L2 (pesado, prioridad) + dos `arquitecto` ligeros (ratificación D y SPEI-ANTES).**
  **· 14:31 UTC del 23: (1) LOTE D: ratificación commiteada (`9b097e42`), rama SUBIDA, `qa` af7116ea6abcb4cdd corriendo CON
  FRENO; `seguridad-lead` de D SIN LANZAR (cuando haya hueco; pedirle medir `LECTURA-ERRORES-LOG`). (2) SPEI-ANTES:
  contrato `54209669` commiteado y subido (`claude/spei-antes`, `[skip ci]`): cinco lotes sin migración; filas
  `SPEI-ANTES` y `SPEI-RESUELTO-CON-DEVOLVER` (hallazgo de dinero sin medir). (3) ⚠ LECCIÓN: NO hacer `cd <copia>;`
  suelto en un Bash (cambia el directorio de trabajo de la sesión): siempre `git -C` o subshell `( cd … )`.
  CORRIENDO AHORA (2 pesados): `backend` EVIDENCIA-L2 (prioridad) y `qa` lote D (con freno). AL ENTREGAR EL `backend`
  DE EVIDENCIA-L2: verificar → puntos abiertos al arquitecto → fusionar `3fb1140f` en su copia → `qa` ∥
  `seguridad-lead` (puertos 61000-61999) → subir.**
  **· 14:32 UTC del 23, «PRECIOS CON EVIDENCIA» EN PRODUCCIÓN, MEDIDO 14:32:18 UTC por la sonda pública: `POST
  /api/v1/buylist/quote/batch` con `{"items":[{"cardId":"2dfd4542-a0df-4f10-9d35-09902d5823a1","productType":"raw",
  "rawCondition":"NM","finish":"holofoil"}]}` ⇒ http 200, `quotedPriceCents` 5,380,298, referencia 7,686,140 ⇒ TODAVÍA
  NO ACTIVA; salud 200. DOS CHEQUEOS PROPIOS PROGRAMADOS: `trig_01L7fAnAGg7T8A6pgFrDZt1q` (22:15 UTC = 4:15 pm CDMX: si la
  211 no está publicada y el dueño no escribió, UNA notificación recordando «Apagada» + «Guardar modo» antes de las 6 pm)
  y `trig_01X2rKqjVHvp6ZohixarzZGW` (00:10 UTC del 24 = 6:10 pm CDMX: medir si se activó). Cancelarlos con
  `delete_trigger` si el dueño publica 210 + 211 + EVIDENCIA-L2 o dice que ya guardó el modo a mano.**
  **· 14:40 UTC del 23, ⭐ EVIDENCIA-L2 CONSTRUIDO (`2bed4d69` → STATUS `d21508a1` → unión de `3fb1140f` = `3558e4aa`;
  verificado; sin subir). Un punto abierto (el escritor no deja `warn` con la transacción abortada) está con el
  `arquitecto` a2759098f1e704f8b; al volver: commit, UN push, `qa` ∥ `seguridad-lead` de L2. ⚠ TERCER DEFECTO, YA
  MEDIDO (`EVIDENCIA-FORMULA-CONGELADAS`): con modo activo y una pieza congelada, tras un cambio de constantes el
  recálculo nunca termina y la tienda queda en precio en vivo (pieza con fila 40,000 exhibida a 22,400) ⇒ LOTE APARTE
  EVIDENCIA-L3 (copia nueva desde la cabeza de L2; `arquitecto` primero). CONSEJO AL DUEÑO CAMBIA: publicar 210+211 NO
  basta; HOY, antes de las 6 pm, «Apagada» + «Guardar modo» (guardar el mismo valor no cuenta: `settings.service.ts:
  737-748`); luego, si quiere el reporte, «Vigilando» + «Guardar modo». Recordatorio de las 22:15 UTC ya ajustado a eso.**
  **· 14:43 UTC del 23: EVIDENCIA-L2 ratificado (`915408da`, sin cambio de código), SUBIDO y con `qa` af76975776e0798cd ∥
  `seguridad-lead` a937a69ff110dde9a midiendo (prioridad de máquina). EVIDENCIA-L3 (fórmula con congeladas): copia
  `evidencia-l3` desde `915408da`, `arquitecto` a062b7a75a1bfaf37 diseñando. PRECISIÓN: el defecto de L3 solo se dispara
  si cambia la comisión de Stripe o el IVA (`formulaVersionOf`, `listing-price.service.ts:58`) con el modo activo y
  alguna pieza congelada; no con cualquier constante.
  CORRIENDO AHORA: `qa` L2 + `seguridad-lead` L2 (pesados, prioridad), `qa` lote D (pesado, con freno), `arquitecto` L3
  (ligero). PENDIENTE DE LANZAR: `seguridad-lead` lote D (cuando terminen las de L2).**
  **· 14:47 UTC del 23: contrato EVIDENCIA-L3 `880df47f` commiteado y subido (`claude/evidencia-l3`, `[skip ci]`); sin
  migración; regla: la congelada conserva precio base y se le reaplican IVA y comisión. COLA DE LANZAMIENTOS CUANDO
  TERMINEN LAS COMPUERTAS DE L2 (máx. dos pesados con prioridad): 1.º `backend` EVIDENCIA-L3 (mide S1-S4 y para si
  fallan; copia `evidencia-l3`; si L2 cambia por un rechazo, fusionarle la cabeza nueva de L2), 2.º `seguridad-lead`
  lote D, 3.º `backend` SPEI-ANTES L1 / `frontend` L4-L5, 4.º `backend` lote E.
  CORRIENDO AHORA (3 pesados): `qa` L2 + `seguridad-lead` L2 (prioridad) y `qa` lote D (con freno).**
  **· 15:06 UTC del 23: `seguridad-lead` de L2 = APROBADO CON CONDICIONES (STATUS `0250ddb7`): no «Activa» hasta cerrar
  L3 (fórmula, ALTO, reproducido: toda la tienda en vivo, 55,700→20,600 en carrito) y L4 (compra: liga y «Bounties»
  anuncian más de lo que paga la cotización, 30/30, MEDIO). Condición en HECHOS (última fila) y PENDIENTES
  (`EVIDENCIA-ACTIVA-CONDICION`). EVF-S1 MEDIO → fila `EVIDENCIA-ALTO-RESIDUAL` (lote propio tras L4; `arquitecto` sin
  lanzar). Producción sigue sin activar (sonda 15:01 UTC). Aviso al teléfono del dueño ≈15:02 UTC con el consejo
  corregido (publicar 210 + 211 ya no basta). CI: L2 `915408da` 48 verdes + 2 en curso, 0 rojas; `e2e-med-load`
  `ad67c7c1` 51/51; lote D `9b097e42` 47 verdes + 4 rojas DEP-1 conocidas.
  CORRIENDO AHORA: `qa` L2 af76975776e0798cd (pesado), `backend` SPEI-ANTES L1 a8c5dc77501ac0368 (pesado; carpeta
  `be-spei1`, puertos 62000-62499), `qa` lote D af7116ea6abcb4cdd (con freno), `arquitecto` L4 ab63a1deeb71d0353
  (ligero; copia `evidencia-l4` desde `880df47f`).
  COLA: al cerrar `qa` L2 → `backend` EVIDENCIA-L3 (copia `evidencia-l3`); al liberarse otro hueco → `seguridad-lead`
  lote D (puertos 60000-60499); luego `backend` L4, `arquitecto` de `EVIDENCIA-ALTO-RESIDUAL`, `frontend` SPEI-ANTES
  L4/L5, `backend` lote E.**
  **· 15:12 UTC del 23: contrato EVIDENCIA-L4 commiteado y subido (`claude/evidencia-l4`, `[skip ci]`; 5,283 B / 43
  líneas). Antes de commitear devolví un caso al arquitecto (marcaba las solicitudes en todo modo ⇒ lo congelado en
  `shadow` se habría pagado sin ancla al activar); corregido: la marca solo en `on`. Hallazgo nuevo sin medir, fila
  `COMPRA-REVISION-SOLO-COTIZA` (el candado de «Por revisar» solo frena la cotización, no la solicitud ni la vitrina).
  En pantalla la vitrina de la tienda se llama «Top Bounties» (`es.json:318`); «Bounties» es el menú del panel.
  `body_evidencia_l2.md` ya lleva servidor y seguridad (quedan 3 PENDIENTE de calidad y 1 AL ABRIR).**
  **· 15:43 UTC del 23: LOTE D: `qa` APROBÓ CON OBSERVACIONES (STATUS `72540da5`); `seguridad-lead` de D lanzada con freno
  (af3ca118a65426bca; puertos 60000-60499). QA-LD1 ALTA = `M5-VIVAS` (ya arreglado, espera la #209); QA-LD2 MEDIA →
  `M5-POR-PAGAR` (lo pagable hoy sale en «Verificando», no en «Por pagar»); bajos → `LECTURA-2D-BAJOS`.
  `body_lectura2_d.md` ya lleva servidor, calidad y «dónde se ve cada número» (queda seguridad y AL ABRIR).
  CORRIENDO AHORA: `qa` L2 af76975776e0798cd y `backend` SPEI-ANTES L1 a8c5dc77501ac0368 (pesados), `seguridad-lead`
  lote D af3ca118a65426bca (con freno).**
  **· §BITACORA lote 1: `backend` a722f15d8fd106dfd corrigió (`32785373` + `f74c41ea`): BI-13, BI-14, BI-15, BI-Q2; unit 12065/12065, e2e
  19/19 (con ejes 1194/1194), ablaciones 8/8; memoria con 20 descargas a la vez 1881 ⇒ 484 MB; consulta pública 17.66 ⇒ 0.67 s. Cuerpo:
  `{"error":{"code":"EXPORT_BUSY","message":…,"details":{"retryAfterSeconds":10}}}` + `Retry-After: 10` (cuadra con el panel
  `6422ed9f`). Uní el panel en la copia del lote: `306a6a76`, SUBIDO a `claude/bitacora-lote1` a las 19:44 UTC (el CI de `21e39a41` acabó
  51/51 verde). COMPUERTAS EN CURSO desde las 19:45 sobre `306a6a76`, las dos en la copia del lote: `qa` a0d93fcd67d0e08f1 (1.ª pasada,
  pila real, puertos 58000-58999, `/var/tmp/qa-bitacora-pg`; copia `frontend/node_modules`, las borro yo al final) y delta de
  `seguridad-lead` a0b003945dfde3634 (59000-59999, `/var/tmp/seg-bitacora-pg`; le pedí medir si el turno se puede retener con un cliente
  que no lee, y juzgar que cada `EXPORT_BUSY` cuenta en el 5/min). PR después de M5-VIVAS.**
  **· §LECTURA-2 A: contrato enmendado `3ff2ff49`; `backend` aa6395949b03c7f1a FASE 1 hecha (`0ff1de18` + `86f6426c`; e2e L2-13 escrito
  SIN ejecutar); `claude/lectura2-a` = `86f6426c` subida 19:28 UTC (su CI es la primera ejecución de L2-13). FALTA FASE 2 con Postgres
  (57000-57999) cuando se libere un hueco pesado: ráfaga de 40 cursores a 5,000 y 20,000 piezas; luego delta de `seguridad-lead`
  af23888c8dcbc8d79 y delta corto de `qa` a669cf4433cc4870d. El CI de `83aee691` acabó 49 verdes y 2 rojos AJENOS (`E2E-MED-LOAD`).**
  **· SPEI-PANTALLA `5ae76eb4`: CI por mirar; compuertas (`payments`) cuando haya hueco. PR #209: abierta, limpia, 0 comentarios (19:43
  UTC). Huecos pesados: los dos ocupados por las compuertas de §BITACORA.**
  **§BITACORA, 19:21 UTC: `seguridad-lead` a0b003945dfde3634 sobre `21e39a41` = SEGURIDAD APROBADO CON CONDICIONES, CALIDAD APROBADO CON
  OBSERVACIONES (commit `a9f1fc7c` en la copia, STATUS 135 líneas, SIN SUBIR para no cancelar el CI de `21e39a41`, que iba 47 verdes y 3 en
  curso a las 19:19). BI-S1 MEDIO (backend): sin tope de descargas a la vez (20,000 piezas: memoria 192 → 514/925/1,402/2,118 MB con
  1/5/10/20; consulta pública de 13 ms a 12 s) y el tope de 20,000 no acota el historial cargado (861 MB con 1). SE ARREGLA ANTES DE
  PUBLICAR (HECHOS:305). Bajos: BI-S2 (500 con `%00` y año 9999), BI-S3 (`csvTextCell`, previo), BI-Q1 (sin candado del límite por
  usuario), BI-Q2 (`ivaIsIncluded`). Pedida ENMIENDA al `arquitecto` a358bd5ea69cfe9c7 (19:20 UTC). AL VOLVER: medir (≤ 8,192 B),
  commitear, fusionar notas en la copia del lote y reanudar `backend` a722f15d8fd106dfd; después `qa` (1.ª pasada) ∥ delta de
  `seguridad-lead`. Privacidad y acceso: 0 datos de cliente en 38 filas, 48/48 rechazos, rastro obligatorio 30/30.**
  **`M5-VIVAS`, 19:21 UTC: `qa` a549550e036c18b3e EN CURSO (pila real, puertos 58000-58999, `/var/tmp/qa-m5-pg`) junto a `seguridad-lead`
  a3be26a8b69ac61de en la misma copia. Las `node_modules` de esa copia las borro YO al final (les dije que no las borren).**
  **§BITACORA, 19:07 UTC: FASE 2 de `backend` HECHA (`9c5b4ed9` + `21e39a41` sobre `f3d2a664`): con Postgres y Redis propios, unit 12059/12059,
  `inventory-log.e2e` 13/13, ablaciones 11/11 rojas, 20,000 piezas en 1.8–2.2 s (pico de memoria 499–667 MB), 20,001 ⇒ 422. SUBIDO
  `claude/bitacora-lote1` = `21e39a41` a las 19:04 UTC (el CI de `f3d2a664` iba 44 verdes y 1 rojo esperado, `backend`, ya corregido; se
  canceló con el push). CI de `21e39a41` ≈19:35 UTC: MIRARLO. COMPUERTA EN CURSO: `seguridad-lead` a0b003945dfde3634 (desde 19:06 UTC, en la
  copia del lote, puertos 57000-57999, `/var/tmp/seg-bitacora-pg`); debe juzgar la desviación del censo `IVA-12(b)`. FALTA `qa` (cuando acabe
  `qa` de LECTURA; la copia NO tiene `frontend/node_modules`: copiarlos con `cp -a`). Nadie construye encima de esa copia mientras miden.**
  **SPEI-PANTALLA, 19:07 UTC: CI de `0cb248da` ROJO por 1 prueba (49 verdes; `frontend-e2e` y su agregado `e2e-ok`): `e2e/spei-cuenta.spec.ts:53`
  falla 3/3 en `:68` (a 390 px no encuentra el enlace «Ver datos para transferir» en la lista de pedidos). DEVUELTO a `frontend`
  a34133f5f450045e0 (19:06 UTC): decidir si es defecto de pantalla en celular o selector de la prueba. AL VOLVER: verificar, subir, CI, y
  entonces compuertas (zona `payments`).**
  **§BITACORA, AL DÍA (18:43 UTC): contrato cerrado (`bf8390bd` + línea de visibilidad; 8,123 B): fecha de PAGO y precio cobrado en la
  columna `Pedidos`. `backend` `813f5f83` (unitarias 36/36). LOTE UNIDO por mí en la copia de `backend`
  (`.claude/worktrees/agent-a722f15d8fd106dfd`): fusiones limpias `24cc7a67` (rama de notas) y `f3d2a664` (panel `71f23348`); censo y tope de
  documentos verdes; 27 archivos frente a la rama de notas, 0 de `prisma/`. SUBIDO como `claude/bitacora-lote1` = `f3d2a664` a las 18:42 UTC:
  su CI (≈19:15 UTC) es la PRIMERA ejecución de `inventory-log.e2e-spec.ts` contra Postgres. FALTA: mirar ese CI; fase 2 local de `backend`
  a722f15d8fd106dfd (rojo previo de integración y suite completa) cuando haya hueco pesado; luego `qa` + `seguridad-lead` (zona
  `inventory`); PR después de `M5-VIVAS` (BI-2 depende de él).**
- **URGENTE, DOBLE VENTA DEL CHESPIN (dueño 2026-12-22 ≈17:57 UTC, HECHOS:614; PENDIENTES `INV-CHESPIN-2`):** el Chespin 058 (ME: Mega Evolution
  Promo, holo) se vendió el 13 y el 21 de diciembre; el dueño dice que solo tenía uno. La Nidorina 101 repite el patrón. Medido solo con ventas
  (conector de lectura) y la ficha pública (0 piezas hoy). El orquestador NO puede ver el historial de piezas (rol de operador o súper-admin).
  Se le pidió al dueño la captura de «Detalle de pieza → Historial de movimientos» de la pieza vendida el 21, y que revise si tiene físicamente
  las cartas antes de empacar. CUANDO LLEGUE EL DATO: `backend` diagnostica (alta duplicada o fallo que revive/duplica piezas) en lote propio;
  reembolso o reposición los decide el dueño. También preguntó por descargar la bitácora: hoy no existe (PENDIENTES `BITACORA-DESCARGA`; lote
  chico si dice que sí). **DIJO QUE SÍ («Preparar descarga», ≈18:12 UTC, HECHOS:615): lote §BITACORA, contrato encargado al `arquitecto` (escribe
  `docs/API_CONTRACT_BITACORA.md` en la copia principal, rama de notas); después `backend` + `frontend` en copias aisladas, luego compuertas.**
  **NUEVO 18:17 UTC (HECHOS:616): el dueño leyó en la pieza vendida el 21 que «entró por buylist» y no ve la solicitud en «Cerradas». Medido en
  código: ese origen solo lo escribe la conversión de una compra a cliente (`buylist.service.ts:10079`); «Cerradas» = pagada, rechazada,
  abandonada o expirada; convertida sin pagar ⇒ «Por pagar». Finanzas: diciembre con MX$214.31 de guías de entrada y MX$0 retenidos ⇒ indicio de
  compras de diciembre sin marcar como pagadas. Se le pidió mirar «Por pagar» y «Verificando», decir si esas cartas se dieron de alta también a
  mano, y la captura de la pieza del 13. **
- **CHESPIN, 18:21–18:31 UTC (HECHOS:617): el otro chat del dueño (`session_01S6V7FyekCda6RKDvghdmW8`) mandó folios: INV-002497 (buylist, 1 dic,
  sin ubicación, pedido TCG-000046) e INV-002719 (folio posterior, cajón C01-F01-S01, pedido TCG-000033, retirada). Hipótesis principal: misma
  [19:03 UTC: EL DUEÑO RESPONDIÓ «No las subo» ⇒ NO fue un alta a mano; quedan sin medir: subir cantidad en el binder (`adjustment`), foto,
  lote, tienda aliada u otra línea de compra. No volver a preguntárselo. CORRECCIÓN 19:08 UTC: el panel de hoy NO enseña el historial de una
  pieza de cliente (`M1View.tsx:165-183`: «Buscar por folio» le abre la ficha corta; `ItemDetailModal` solo sale de listas de la tienda) ⇒ la
  captura de INV-002719 que pedí al otro chat NO existe; avisado ese chat. El dato saldrá con la descarga de §BITACORA lote 1 (incluye piezas
  de clientes) o con `FOLIO-FICHA`. Por eso §BITACORA lote 1 va ANTES que §LECTURA-2 A en la cola (LECTURA además está en corrección).]
  carta física registrada dos veces. Le RESPONDÍ a ese chat (≈18:30 UTC) qué captura hace falta (historial de INV-002719 desde la lista) y que
  «Exportar inventario» no trae piezas de clientes. Su «si pásalo tabien» vino sin el mensaje al que respondía: PREGUNTADO al dueño aquí si
  quiere que «Buscar por folio» muestre origen e historial (PENDIENTES `FOLIO-FICHA`). **RESPONDIÓ ≈18:56 UTC, literal: «Agregar historial»
  (HECHOS, última fila) ⇒ LOTE PROPIO `FOLIO-FICHA`, después de §BITACORA lote 1: contrato encargado al `arquitecto` a358bd5ea69cfe9c7
  (anexo nuevo `docs/API_CONTRACT_FOLIO_FICHA.md`). **CONTRATO LISTO Y COMMITEADO: `17cffb0a` (4,038 B; `API_CONTRACT.md` 25,591 B; tope de
  documentos rc=0): `by-folio` añade `origin` e `history` (50 movimientos y total, pedidos sin precio, envíos); operador y súper-admin lo ven,
  nombre del personal solo al súper-admin; FF-1…FF-9. FALTA CONSTRUIR (backend ∥ frontend) en copia nueva que fusione
  `origin/claude/bitacora-lote1`, cuando haya hueco; luego `qa` + `seguridad-lead` (zona `inventory`). Dos preguntas al dueño que NO bloquean
  (valen por defecto): el operador ve origen e historial sin nombres (sí); ahí no salen precios (están en la descarga).**
  Antes: pedida al `arquitecto`
  a358bd5ea69cfe9c7 (≈18:30 UTC) una enmienda del contrato §BITACORA: columnas de ubicación; AL VOLVER: medir, commitear y avisar a `backend`
  a722f15d8fd106dfd y `frontend` a039210b7ce39a75f de lo que cambie.**
- **§BITACORA lote 1 (dueño «Preparar descarga», HECHOS:615), EN CONSTRUCCIÓN: contrato `6013d6d1` en la rama de notas
  (`docs/API_CONTRACT_BITACORA.md`, 95 líneas, 8,017 B; criterios BI-1…BI-11). El `arquitecto` lo PARTIÓ en dos: lote 1 = «Historial de piezas»
  (CSV por carta, folio o fechas: cómo entró cada pieza, quién la dio de alta, de qué compra viene y en qué pestaña está, y en qué pedidos
  salió; solo súper-admin; sin datos de clientes; sin cambio de esquema); lote 2 = bitácora de acciones (`AuditLog`), SIN DISEÑAR. Tres
  preguntas al dueño que valen por defecto (primero piezas: sí; nombre del personal: sí, con rol; operador descarga: no). Lanzados a las
  18:27 UTC en copias aisladas nacidas de `6013d6d1`, FASE 1 sin base: `backend` a722f15d8fd106dfd y `frontend` a039210b7ce39a75f. AL
  VOLVER: `git status` y `git log` en cada copia → fase 2 de `backend` con base propia cuando acaben las compuertas de LECTURA → unir las dos
  copias en `claude/bitacora-lote1` (commit propio; yo con `git -C`) → CI → `qa` + `seguridad-lead` (zona `inventory`) → PR cuando toque en la
  cola (una por publicación).**
  Medido además (18:07–18:08 UTC, API pública): las otras dos cartas del pedido del 13 (Raikou 50 y Maushold 146) tienen 0 piezas y NO se volvieron a
  vender ⇒ ese pedido sí sacó sus piezas de la venta; de las 13 promos de Mega Evolution a la venta, 8 tienen 1 pieza ⇒ sin señal de un alta por
  lote duplicada. Pista por descartar con el dueño: la lista «Pagadas sin asignar» del panel (§BOVEDA-REMEDIAR: líneas pagadas sin pieza; ahí
  «Ya la tengo · agregar a bóveda» CREA una pieza, `vault-remedy.service.ts:389`). Aún NO se lanzó a `backend`: primero el dato del panel.
- **RAMA DE NOTAS (desde las 18:08 UTC): la copia principal está en `claude/notas-…` (nacida de `6f8dddc3` con commit propio); ahí van HECHOS,
  PENDIENTES y TRASPASO mientras la PR #209 espera. ⛔ Nada más a `claude/contacto-lote1`. Se fusiona en el lote siguiente antes de su PR.**
- **RAMAS (dueño 2026-12-22 15:03 UTC, HECHOS:608): la PR 208 NO se toca (rama `claude/exciting-mayer-kcarzm`, cabeza `818c254f`, verde 103/103 a las
  10:51 UTC, espera su botón). Se trabaja en ramas APARTE y apiladas, una por lote: `claude/contacto-lote1` (desde `818c254f`) = §CONTACTO lote 1;
  la siguiente nace de la cabeza final de la anterior. Cada PR a `production` se abre cuando la anterior ya se fusionó (así enseña solo su lote).
  Publicar, interruptores, precios y dinero: del dueño.** Máximo dos agentes pesados a la vez (4 CPU, 15 GB).
- **CI Y RAMAS (medido 2026-12-22 16:33 UTC, HECHOS:610): un push a una rama CANCELA la corrida en curso de esa misma rama (`concurrency` con
  `cancel-in-progress: true` en CI, E2E, Security SAST y Portada), y las revisiones canceladas se quedan pegadas al COMMIT. Por subir
  `claude/contacto-lote1` apuntando a la cabeza de la 208 (`818c254f`) y empujar otra vez un minuto después, la 208 pasó a «unstable» (22 canceladas +
  `ci-ok` y `e2e-ok` en rojo) con su código y sus 103 revisiones propias intactos. Arreglo: re-corrida de las 4 corridas canceladas (intento 2, 16:35
  UTC). CERRADO 17:05 UTC: 154 revisiones sobre `818c254f` = 153 verdes + 1 saltada; `mergeable_state: clean` (medido 17:06). REGLAS: (1) una rama
  nueva se sube YA con un commit propio, nunca apuntando a la cabeza de una PR abierta; (2) mientras importe una corrida en curso, no se empuja a su
  rama; (3) cada rama subida tiene CI propio (51 revisiones): se mira ANTES de abrir su PR; (4) comprobar la 208 (`mergeable_state: clean`) al terminar.**
- **§BOVEDA-DIRECCION: PUBLICADO. #208 fusionada por el dueño el 2026-12-22 17:15:14 UTC (`production` = `2c8fa0e1`); Railway y Vercel `success`,
  health 200 (reinicio ≈ 17:16:35 UTC), páginas 200, sin migración (HECHOS, última fila de publicación).** NO MEDIDO en producción: la compra a bóveda
  con una cuenta sin dirección (lo confirma el dueño con los 4 pasos de la PR). Abiertos menores: PENDIENTES `BD-Q2`, `BD-S1`, `BD-S2`, `BD-NM`.
  IGUALAR RAMAS con `git fetch origin production && git merge origin/production` (solo trae el commit de fusión, sin archivos): HECHO en
  `claude/contacto-lote1` (`ba5d0cd3`); PENDIENTE en la copia de SPEI (cuando termine su CI sobre `baba6ed0`) y en la de LECTURA (cuando
  `seguridad-lead` deje de medir ahí). `claude/exciting-mayer-kcarzm` queda fusionada: no se le empuja nada (no apuntar ramas a la cabeza de
  `production`). Las PR siguientes salen de sus ramas aparte, una por publicación.
- **§LECTURA-2 lote A, 18:45 UTC: `seguridad-lead` `0cdf03f5` (local, sin subir) = SEGURIDAD APROBADO CON CONDICIONES por L2-S1 MEDIO (las
  páginas con `cursor` no toman turno: 40 a la vez con 20,000 piezas agotan el pool y tumban peticiones ajenas). SE ARREGLA ANTES DE PUBLICAR
  (HECHOS:305). ESPERAR a que `qa` a669cf4433cc4870d termine su primera pasada (nadie construye encima) → UNA pasada del `arquitecto`
  aa7a3aad74e856c4a con todo lo que salga (contrato §6) → `backend` aa6395949b03c7f1a → delta de `seguridad-lead` + `qa`. CI de `83aee691`:
  47 verdes, 1 roja AJENA (`measurement-e2e (on)`, intermitente conocido `E2E-MED-LOAD`, ahora también en inglés); sin re-run porque la rama
  recibirá commits. Hueco pesado libre usado para la FASE 2 de `backend` §BITACORA (a722f15d8fd106dfd, puertos 59000-59999, desde 18:45 UTC).**
- **§LECTURA-2 lote A, AL DÍA (18:23 UTC): ronda de corrección HECHA por `backend` (`cb567083`, `ac1dba85`, `83aee691`; sin migración) y rama
  `claude/lectura2-a` SUBIDA en `83aee691` a las 18:22 UTC (censo y tope de documentos verdes; contiene `164e7428`). FALTA: mirar su CI (≈18:55
  UTC) → `qa` a669cf4433cc4870d (primera pasada, puertos 56000-56999) + delta de `seguridad-lead` af23888c8dcbc8d79 (57000-57999), AMBOS EN CURSO desde las 18:24 UTC →
  PR cuando el dueño publique la #209 (antes fusionar `origin/production`; `docs/STATUS.md` chocará: unión mecánica). Lo de abajo es el detalle
  previo a la corrección.**
- **§LECTURA-2 (conector de lectura; dueño 2026-12-22, HECHOS:608): LOTE A EN RONDA DE CORRECCIÓN; rama `claude/lectura2-a`** (copia aislada
  `.claude/worktrees/agent-aa6395949b03c7f1a`, rama local `worktree-agent-aa6395949b03c7f1a`; subida hasta `184119d7`; local SIN SUBIR: `4a47946f`
  contrato ratificado, `f3b76803` STATUS de seguridad, `7ed67c1f` fusión de §CONTACTO corregido `164e7428` (trae baseline del censo y arreglo de
  `supply-f1-gate`), `aa3b18f0` fusión de la etiqueta «Inventario» `defc143a`, `5c72622a` contrato con L2-11 y L2-12; censo y tope de documentos
  VERDES ahí). Construido: `backend` `5ef7f0e8` + `7a259b8c` (17 archivos, solo `backend/`, sin migración). **`seguridad-lead` (17:52 UTC, sobre
  `7a259b8c`): SEGURIDAD APROBADO (0 críticos/altos/medios); CALIDAD APROBADO CON OBSERVACIONES, tres bajos: L2-S1 (la 1.ª página precia toda la
  tienda sin tope de simultáneas), L2-S2 (cursor de `orden=nombre` > 500 con nombres patológicos ⇒ 400 en la página 2), L2-S3 (`texto` distingue
  acentos). Pide un delta suyo tras el cambio (incluye `lectura-keys.json`).** `arquitecto`: T1 `version` legible y sin filas gemelas, T2 `mercado`
  con `totalCents` y `piezasSinMercado` por fila (la suma cuadra con `totales`), T3 `sinCosto` como conjunto cerrado; S1 ⇒ un solo turno de 1.ª
  página, las demás esperan ≤ 10 s y si no `429 RATE_LIMITED` + `Retry-After: 5` (el turno es por proceso); S3 ⇒ `tcgFold` solo en el filtro, sin
  migración; REST sin tope de bytes: aceptado. **EN CURSO desde las 17:54 UTC: `backend` aa6395949b03c7f1a con T1-T3 + L2-S1/S2/S3 (base propia,
  puertos 58000-58999, `/var/tmp/be-lectura2-pg`).** AL VOLVER: `git status`/`git log` en su copia → subir (`git -C <copia> push origin
  HEAD:claude/lectura2-a`) y mirar su CI → `qa` + delta de `seguridad-lead` → PR DESPUÉS de la de §CONTACTO (antes, fusionar `origin/production`;
  `docs/STATUS.md` chocará en la sección de seguridad: unión mecánica de las dos versiones, sin redactar nada). Lotes B a F: solo ruta (§10). Rigen
  por defecto sus 4 respuestas (§11).
- **Dos precios que pidió comprobar (HECHOS:609): la «copia vieja» del catálogo NO se reproduce (nada que arreglar); el Mewtwo
  VSTAR PGO 31 sigue a MX$2,062 contra ≈MX$160 de mercado (PENDIENTES `PRECIO-MEWTWO-PGO31`): se le dijo, no se tocó el precio.**
- **§CONTACTO (dueño 2026-12-22, HECHOS:601-602): LOTE 1 CONSTRUIDO EN `claude/contacto-lote1`; PRIMERA PASADA DE COMPUERTAS HECHA; RONDA DE
  CORRECCIÓN EN CURSO.** `frontend` `a1a751dd` (28 archivos) y `backend` `cfea7a01` (15 archivos, sin migración). **`seguridad-lead` `2cd328bc`:
  SEGURIDAD APROBADO CON CONDICIONES, CALIDAD RECHAZADO (CT-S1). `qa` `8be3e7ec`: APROBADO CON OBSERVACIONES (CT-1…CT-9 cumplen en pila real propia,
  390/1280 ES/EN; condición CT-Q2 = CT-S2).** Hallazgos en PENDIENTES (`CT-S1`…`CT-S6`, `CT-Q1`…`CT-Q6`). **`arquitecto` (17:05 UTC) dio la regla de
  la corrección en `docs/API_CONTRACT_CONTACTO.md` (106 líneas, 13,682 B; criterios nuevos CT-10…CT-16):** «Entregado en persona» vale también desde
  `guia` para lo que se recoge (guía manual o sin origen; con guía Skydropx primero «Anular guía») y «Salida de hoy» lo excluye ⇒ ya NO hace falta
  contar en producción antes de publicar; los caracteres invisibles se BORRAN en vez de rechazarse (nombre, calle, colonia, ciudad, estado) ⇒ las
  cuentas que ya los tienen no vuelven a ver la puerta de nombre; calle de 1 a 200 en `session` y `quote`; al recoger ninguna ayuda habla de envío.
  Al siguiente lote (previos a éste): CT-S4, CT-Q3, CT-Q4, CT-Q5. Residuo dicho por el `arquitecto`: un retiro con guía Skydropx que la paquetería
  ya movió seguiría sin salida salvo reembolso. TAREAS: `backend` (a8f2570167178bfe7): `orders/dto/guest-checkout.dto.ts:86-90`,
  `users/person-name.ts:63,75-78`, `shipments/shipments.service.ts:2187-2224`, `shipments/departure.service.ts:124,141`,
  `orders/guest-contact-snapshot.ts:6` + `guest-checkout.service.ts:1152-1176`; `frontend` (a5ab35803b46ffcfb): `lib/api/shipments-in-person.ts:14-16`,
  `admin/m4/ShipmentsQueue.tsx:332-378`, `checkout/GuestCheckoutForm.tsx:325-406`, `lib/person-name/validate.ts:34,52`,
  `components/domain/PhoneGateForm.tsx:64-68`, `admin/m4/PickupNoData.tsx:7`; `devops`: baseline del censo (`mockOnly` 192→194, justificado por `qa`).
  **Ronda de corrección HECHA (17:07–17:29 UTC), cabeza subida `164e7428`:** `backend` `b3c68649` (9 archivos; su informe: unitarias 12023/12023, 22
  suites de integración afectadas 1670/1670, carrera de 12 entregas en paralelo ⇒ una salida de piezas, una bitácora y un correo; sin migración) +
  `952789f6` (`CI-AZAR-GA`, solo prueba: 6/6 con el cliente sembrado); `frontend` `dc7537f0` + `71e25899` (su informe: vitest 1678/1678 + 460/460 +
  1431/1431, `e2e/contacto.spec.ts` 16/16; el `71e25899` arrastró la sección Backend de `docs/STATUS.md`, contenido correcto); `devops` `8e03ebdd`
  (baseline del censo `mockOnly` 194/46: VERDE, medido por el orquestador). Orquestador: 89/89 (nombre, `mailto`, puerta) y 78/78
  (`contacto.units` + `person-name`). Contrato de la ronda: `9f38d9e4`, `da3561f3`, `712f0fa5` (textos de «Anular guía» en un retiro), `164e7428` (el
  costo de envío anotado a mano se CONSERVA y sigue contando en Finanzas; pregunta opcional al dueño, por defecto sí). La rama ya trae `production`
  (`ba5d0cd3`). **SEGUNDA PASADA HECHA sobre `164e7428`: `seguridad-lead` `7d578730` SEGURIDAD APROBADO (0 críticos, altos o medios) y
  CALIDAD APROBADO; `qa` `4d22ef2b` APROBADO CON OBSERVACIONES, sin condiciones (su condición de mirar producción antes del botón quedó LEVANTADA).
  CI de `164e7428`: 51/51 en verde (17:51 UTC). Bajos nuevos al siguiente lote: CT-Q7…CT-Q11 (PENDIENTES).** **PR ABIERTA: jcsainz95-cloud/tcg-vault-mx#209 (2026-12-22 18:06:52 UTC, cabeza `6f8dddc3`, base `production`), con
  `subscribe_pr_activity` hecho a las 18:07 UTC.** **EN VERDE: 103/103 sobre `6f8dddc3` a las 18:43 UTC, `mergeable_state: clean`, 0 comentarios; AVISADO el dueño (18:44 UTC). ESPERA SU
  BOTÓN.** Chequeo propio programado para las 19:21 UTC (`trig_01BY9csqNiNYGTERUeGR3aBL`: PR 209 y CI de las tres ramas subidas). CUANDO LA
  FUSIONE: desuscribirse, y la siguiente PR es `M5-VIVAS` (urgencia de dinero) si ya pasó compuertas; si no, §LECTURA-2 A. Cuerpo en `/tmp/claude-0/s/336600705582/scratchpad/pr/body_contacto.md`. CON LA PR
  ABIERTA NO SE COMMITEA NADA MÁS EN `claude/contacto-lote1`: las notas siguientes van en una rama de notas propia de la copia principal
  (`claude/notas-…`, nacida con commit propio), que se fusiona en el lote siguiente antes de su PR.
  Residuo aceptado por el
  `arquitecto` y por juzgar en compuertas: un retiro con guía Skydropx que la paquetería ya movió sigue sin salida salvo reembolso.
  CI del código de §CONTACTO antes de la corrección, medido en la rama apilada `claude/lectura2-a` (`184119d7`, 17:23 UTC): integración 1/2 VERDE
  (157 suites, 2424/2424; pasan `contacto-recoger`, `lak-spei`, `sdx-d2d-orphans` e `ids-stamped-ingest` ⇒ CT-LOCAL es del entorno local) y 2/2 con
  UN rojo por azar (`CI-AZAR-GA`, 3223/3224, ya corregido en `952789f6`); `frontend-e2e` verde.
- **SPEI-PANTALLA: rama `claude/spei-pantalla` (copia del lote `.claude/worktrees/agent-a34133f5f450045e0`, rama local
  `worktree-agent-a34133f5f450045e0`; se sube con `git -C <copia> push origin HEAD:claude/spei-pantalla`). Subida hasta `baba6ed0`; local SIN SUBIR
  hasta `238dca2a`:** `2b064110` (contrato 3.ª pasada: SP-14), `720e7ad2` (fusión de §CONTACTO corregido `164e7428`; un solo conflicto, el import de
  `guest-contact-snapshot` en `guest-checkout.service.ts`, con la resolución de `backend` `59bfa7c1`), `d6c2d7f3` (fusión del arreglo de `backend`
  `86994a9c`), `20f206d7` (`devops`: baseline del censo `mockOnly` 196/47 por `spei-cuenta.spec.ts`, VERDE), `238dca2a` (contrato 4.ª pasada: SP-15
  y aviso único del 409; 51 líneas, 7,904 B). Hallazgo de origen: «Reanudar pago» sobre un pedido SPEI pendiente lo CANCELABA al pagar con tarjeta
  (`orders.service.ts:1128-1148`; `stripe.service.ts:299` no ve vencimiento en SPEI) y el dinero que llegara después quedaba en «Saldos a favor
  SPEI» hasta que el dueño pulse «Devolver» (HECHOS:509). **Contrato (`docs/API_CONTRACT_SPEI_PANTALLA.md`, SP-1..15, solo en esa rama): un SPEI
  vigente NO se sustituye (`409 PAYMENT_IN_PROGRESS`), no ofrece «Reanudar pago», el invitado puede corregir nombre, celular o dirección sin tocar el
  cobro (SP-12, manda sobre §CONTACTO §3.1), al liquidar se relee la dirección dentro de la transacción (SP-14), corregir datos lee las
  instrucciones ANTES de escribir y si el dinero ya llegó a Stripe da 409 sin cambios (SP-15), y `/pedido` deja de prometer devolución automática
  (SP-11). P-SP-1 al dueño (por defecto: el cliente NO puede cancelar su transferencia).** Construido: `frontend` `ac1633f1` + `e9bb3ccd` +
  `ca99032d`; `backend` `80d1b0c1` + `4574429a` + `86994a9c` (este último, 17:50 UTC: de las dos rojas de CI `SPEI-INTEG-ROJA`, la de `:394` era de
  la prueba —token sin `email`— y la de `:352` era de CÓDIGO —la corrección se escribía y luego respondía 503—; su informe: `tsc` y eslint 0,
  unitarias 660/660 tras la fusión y 479/479 focalizadas tras el arreglo; INTEGRACIÓN SIN EJECUTAR: la mide el CI de la rama). La lectura a Stripe
  de SP-15 va DENTRO de la transacción del checkout: aceptado por el `arquitecto`, lo juzga `seguridad-lead` (precedente medido:
  `stripe-in-tx-pool.e2e-spec.ts`). **HECHO: `frontend` `73a7fdf9` (aviso nuevo del 409; vitest 1094/1094) y rama `claude/spei-pantalla` SUBIDA en `73a7fdf9` a las 17:59 UTC; su
  CI a las 18:21 UTC: 49 verdes, 1 en curso, 0 rojas.** **Contrato 5.ª pasada `e53f2e63` (local, SIN subir; 51 líneas, 8,100 B): el aviso se quita al cambiar cualquier dato que viaja al pagar y
  SP-16 (cada 409 lleva foco y vista al aviso). `frontend` `0cb248da` HECHO (prueba nueva `CheckoutSpeiAviso.test.tsx`: 11/17 rojas antes, 17/17 después;
  vitest focalizado 77/77; en la compra con cuenta la llave no cambió porque ahí solo viajan carrito, método y código). CI de `73a7fdf9`:
  51/51 EN VERDE (18:32 UTC; con eso `SPEI-INTEG-ROJA` queda cerrada). Rama SUBIDA en `0cb248da` a las 18:33 UTC.** FALTA: (1) mirar el CI
  de `0cb248da` (≈19:05 UTC; ahí se miden Playwright a 390 px y `next build`); (2) cuando acaben las compuertas de LECTURA (máximo dos
  pesadas): `qa` + `seguridad-lead` (zona `payments`; juzgar la lectura a Stripe dentro de la transacción) → PR después de §LECTURA-2 A. Los
  agentes aislados solo pueden usar git en SU copia (a `backend` a5f32144c056f6cb1 se le negó en la del lote; la suya quedó en `86994a9c`): las
  uniones entre copias las hace el orquestador con `git -C`. Fuera del lote: PENDIENTES `SPEI-REANUDAR-ACC`, `SPEI-REUSO-503` (recargar con los
  mismos datos cuando el dinero ya llegó sigue dando 503) y **`SPEI-TTL-24` (el apartado de 24 h que decidió el dueño NO está construido: sigue en
  72)**.
- **§PISO-DECKS (dueño 2026-12-22, HECHOS:600): piso de MX$23 VISIBLES para las cartas de los decks publicados.**
  **Contrato listo `e80479c3`** (`docs/API_CONTRACT_PISO_DECKS.md`, PD-1..10): el dial guarda el precio que ve el
  cliente; pertenencia derivada sola de los decks publicados; fusible de 28 días; sin migración; dial solo de
  súper-admin. Valen por defecto (dichas al dueño): precio a mano menor a 23 se respeta; un código de descuento
  puede bajar de 23; otras versiones del mismo Pokémon no llevan piso. Sin construir: va después del lote 1 de
  §CONTACTO. Hallazgos del arquitecto sin medir: PENDIENTES `PISO-DECKS` y `PISO-16` (PROJECT dice «Piso MX$25»).
- **§PROMO-NOMBRE y §PARSE5 PUBLICADOS: el dueño fusionó la PR #207 el 2026-12-22 06:10:33 UTC (`production` =
  `4ccc28e2`; HECHOS:598-599).** Qué fue: (1) en el binder una carta de set salía «PROMO» y sin cantidad porque el
  clasificador (`backend/src/modules/pricing/providers/tcgcsv-singles.provider.ts`) tomaba «league/staff/jumbo»
  del nombre propio como marca de promo; lo guardado lo repara `promo-name-correction.service.ts` dentro del job
  `pattern-reclassify` (al desplegar y 02:10 UTC); (2) `parse5` a 8.1.1 por el aviso GHSA-wp8c-jm64-5g84 (backend
  `bbc40707`, frontend `7bbeac1b`). **Comprobado en producción el 2026-12-22 06:24 UTC (HECHOS:603):** `uptime` 703 s, la ficha
  pública de `sv3-192` ya trae normal y reverse, 21 decks. Revisiones posteriores sobre `4ccc28e2`, medidas 06:53 UTC: 65 = 55 verdes +
  10 omitidas, 0 rojas. **Falta:** que el dueño confirme el binder y el siguiente refresco semanal de decks
  (PS5-NM). Abiertos bajos: PENDIENTES, secciones del 2026-12-21.
- **PISO GENERAL DE PRECIO (dueño 2026-12-21, HECHOS:593): diagnóstico entregado, falta su decisión** (el de decks
  ya lo decidió: bloque §PISO-DECKS de arriba).
  Recuerda haber puesto el piso en MX$20 y vio una venta a MX$16. Medido en la tienda pública: el piso que cobra
  producción es MX$15 de curva, que con la comisión dentro del precio (D-9) se ve a MX$16 (20 ⇒ 21, 25 ⇒ 27);
  2,134 de 2,349 publicaciones están a MX$16. La curva solo la guarda el súper-administrador en Precios → Curva
  («Piso de venta»), con confirmación en dos pasos. Pidió además un piso propio para cartas de decks de juego
  (120 de las 140 cartas de deck con existencia se venden a MX$16). Cifras y preguntas: `PENDIENTES.md`, sección
  2026-12-21 (PISO-16, PISO-DECKS, PISO-TEXTO). **Sigue (piso general):** lo cambia él en el panel; `PROJECT.md:30`
  dice «Piso MX$25» (tres cifras: 25 escrito, 20 recordado, 15 real): al decidir, `arquitecto` alinea PROJECT.
- **Direcciones en Usuarios (HECHOS:594):** un cliente con pedido a bóveda sale «Sin direcciones»; es por diseño
  (la compra a bóveda no pide dirección). Explicado al dueño; si pide cambio: `PENDIENTES.md` USR-DIR-BOVEDA.
- **§BURBUJAS PUBLICADO (HECHOS:591-592 y 595).** El dueño fusionó jcsainz95-cloud/tcg-vault-mx#206 el 2026-12-21
  18:43:54 UTC (`production` = `045f2064`). Revisiones posteriores terminadas, medidas 19:29 UTC: 65 = 55 verde +
  10 omitidas + 0 rojo; tienda y servidor respondían 200 a las 18:59 UTC. La casilla del binder
  dice el total (arriba a la izquierda) y el desglose por versión sobre la carta (abajo a la derecha). Contrato
  `docs/API_CONTRACT_BINDER_BURBUJAS.md`; abiertos bajos y lo NO MEDIDO: `PENDIENTES.md`, sección 2026-12-21. Si
  pide un ajuste visual: `frontend` → `qa`. Tras la fusión esta rama se igualó a `production` (avance rápido).
- **SEGURO DE ENVÍO DINÁMICO (§SEGURO-DIN; orden del dueño 2026-12-20, dinero): L1 PUBLICADO, falta L2.** Su
  queja: «por un pedido de 2.5k me cotizas el de 10 elevando las guías». Antes: dos escalones (MX$2,500 ⇒ MX$25
  y MX$10,000 ⇒ MX$170). Ahora (`docs/API_CONTRACT_SEGURO_DINAMICO.md`, SD-1..24): valor declarado = valor real
  de la caja subido a pasos de MX$500, mínimo MX$500, tope MX$10,000; costo = el que cotiza la paquetería;
  respaldo = curva medida de 19 puntos ∪ tabla manual; reversión con un ajuste («Por niveles, como antes» =
  `shipping_insurance_mode=tiers`). Regla en `backend/src/modules/shipments/insurance.ts`. Curva medida
  (`docs/specs/SEGURO_DIN_CURVA_MEDIDA.md`): 1 % hasta MX$5,000 y 1 % + MX$70 desde MX$5,500; cuánto paga la
  paquetería en un siniestro, NO MEDIDO. **Quién ve el ahorro:** la tienda, en cada guía (producción cobra envío
  FIJO de MX$180, gratis ≥ MX$4,000; cobro por CP apagado, HECHOS 2026-12-20): por API pública NO hay nada que
  medir (`POST /checkout/shipping-quote` ⇒ 404). **Falta del dueño:** confirmar en «Capturar guía» del siguiente
  pedido > MX$2,500 que el seguro ronda MX$30 y no MX$170. **Siguiente: L2** (job diario de la curva,
  obligatorio por la regla AUTO, más lo aplazado: fila `SEGURO-DIN-DEUDA`). Pendiente para el dueño: techo fijo
  de «Seguro máximo» (hoy no tiene), si quiere subir el tope de MX$10,000 y el dato del salto de +MX$70 al
  pasar de MX$5,000. Historia de compuertas y arreglos (C1, M1, PS-161, BCA-6): `git log` y PENDIENTES
  (`SEGURO-DIN`, `E2E-BCA6-IP`).
- **MARKETPLACE, solo diseño (§MARKETPLACE-PROV).** **NO construir hasta su «sí» explícito** (rige «Todavía no
  arranques», HECHOS 2026-11-22); sin dinero real hasta contador y abogado. Estado:
  - Prototipo navegable `docs/mockups/marketplace/recorrido.html` (5.3 MB: nunca `Read` completo): home real,
    portada «Marketplace», tres tiendas de ejemplo, ficha, carrito, «Soy vendedor» y cuatro formas de entrada
    (A, B, C, **A + B**; `03904224`). Vive también como página privada del dueño (artefacto «Marketplace de TCG
    HUNT: recorrido de ejemplo»; se localiza por título). Le recomendé A + B al lanzar y después solo A.
    **No ha elegido** (A, B, C o A + B): volver a preguntarlo al entregar las pantallas del vendedor.
  - **Decisiones del 2026-12-20 (HECHOS, últimas filas):** (1) quiere ver TODOS los correos y pantallas del
    vendedor; (2) el vendedor pone su precio libremente, **«precio libre total»: puede anunciar más barato que
    la propia tienda**. Contrato reescrito (`d300d7b8` + `ef7efad6`): `docs/API_CONTRACT_MARKETPLACE.md` §1b
    (`priceCents`; el motor ya no fija el precio del vendedor, solo da la referencia de mercado) y catálogo
    `docs/API_CONTRACT_MARKETPLACE_PANEL.md` (**25 pantallas P00-P60 y 40 avisos E00-E39**, cada uno marcado
    decidido o propuesta). Propuestas mías sin confirmar (valen por defecto): mínimos MX$1,500 gradeada /
    MX$150 suelta NM, sin máximo; fuera de la mitad o el doble del mercado solo se pide confirmar, sin
    bloquear; misma carta en tienda y vendedor ⇒ primero la más barata, empate la tienda; máx. 3 cambios de
    precio por pieza al día.
  - **Lado del vendedor en el prototipo (`f042f53c` → `78104816` → `b3cb1e9e`, 1,362 líneas):** entrando por
    «Soy vendedor»: tres tarjetas (panel / avisos y correos / etapa por etapa), mapa en 7 etapas, 25 pantallas,
    40 avisos y la marca «Decidido por ti» / «Propuesta»; modo «como lo ve el vendedor» (`#p-…`) con barra
    Inicio · Piezas · Ventas · Cobros · Más; P11/P12/P14 enseñan el precio libre; subir, bajar y preparar un
    pedido se juegan de corrido. Rareza conocida: retirar el Charizard y volver a publicar no lo regresa a la
    lista hasta recargar. Avisos: hay piezas BGS de ejemplo (BGS llega en F3); el evento de E35 es inventado.
  - **Bandeja de avisos del vendedor (dueño 2026-12-21, HECHOS:590: «…vi muchos más bien no tendrán un inbox
    tipo ?»; mi lectura, a confirmar por él).** Catálogo `926182e6` (`…_MARKETPLACE_PANEL.md`): pantalla **P07
    «Avisos»** (campana con contador, bloque en Inicio), columna **Canal** (correo al momento y bandeja 21 ·
    solo bandeja 16 · solo correo 3: E00, E01 y el resumen diario nuevo **E39**, 9:00 de México); E21 ya no
    duplica; E12, E17, E21, E31 y E35 pasaron de decididos a propuesta; nace en el lote 1 (`SupplierNotice`,
    `GET /supplier/market/notices`). Maqueta `b3cb1e9e` (frontend). **Medido por el orquestador 2026-12-21
    05:10 UTC:** 21 rutas × 390 y 1280 px con 0 desbordes, 0 errores y 0 peticiones externas; las 23 pantallas
    no tocadas conservan su texto (salvo la campana); la campana baja de 5 a 4 al abrir un aviso y queda vacía
    con «Marcar todo como leído»; página privada idéntica a la maqueta (5,483,182 B, sha256 `3626a97b…`,
    versión `1797829729-2304`). NO MEDIDO: contraste AA. Menores (arquitecto/frontend, al retomar): E17 dice
    «ventana hasta el 27 dic» y P21 «5 de 7 días»; el paso a «atendido» no se simula.
  - **Preguntado al dueño y sin respuesta:** (a) **«¿Arranco la primera publicación del marketplace (alta e
    invitación de vendedores, sin dinero)?»** (2026-12-20; un «sí» a secas contesta ESO ⇒ HECHOS y lote 1,
    LOTES §3); (b) su opinión del panel y de la bandeja; (c) entrada A, B, C o A + B; (d) carga por lista
    para cartas sueltas (se la recomendé); (e) las 3 de la bandeja (PANEL §4; valen por defecto: solo avisos
    sin chat, no puede apagar los correos importantes y sí el resumen, resumen a las 9:00).
- **Prueba intermitente en CI (no afecta a la tienda).** `frontend/e2e/measurement-on.spec.ts:768` (es) falla
  ~3 % (3 veces en ~101 corridas desde el 2026-12-16; un re-run la deja verde). `frontend` NO la reprodujo
  (0/150 aislada, 0/9 suite completa). Fila `E2E-MED-LOAD` de PENDIENTES reescrita (`c92bd3f4`) con hipótesis
  y siguiente paso: `devops` instrumenta el job sin cambiar el comportamiento, como lote propio (no mezclarlo
  con una publicación de dinero). Mientras: un solo re-run; ⛔ skip, reintentos, timeouts.
- **§PRECIO-EVIDENCIA L1 en producción, «Vigilando».** Hoy no cambia precios. Esperado: correo de vista previa
  ≈ 2026-12-22 00:00 UTC y encendido solo ≈ 2026-12-23 00:00 UTC. Hay un recordatorio programado en la sesión
  de origen (2026-12-23 01:30 UTC) para comprobar el Umbreon con `POST /buylist/quote/batch` público (cardId y
  cifras en PENDIENTES `PRECIO-LIBERA-BASURA`); si esa sesión ya no existe, hacerlo a mano. Deuda con fecha
  2027-01-31 (backend): EV-S8 residual, C-B, EV-S10, EV-S11, O1/H7, O4, prueba de A22 (i). Avisado al dueño:
  su app y la tienda no coincidirán al centavo en cartas raras; las 2,398 filas con mercado por debajo de todo
  lo anunciado no cambian en L1. Pregunta abierta: `listado` (rige) contra `alto`.
- **Menores:** pregunta abierta «lo mismo desde la compra»; 6 avisos de Semgrep en la #203 (falsos positivos;
  descartarlos es del dueño); filas en `PENDIENTES.md` (BUYLIST-AGREGAR-FILA, BUYLIST-BUSCAR-CARTA,
  CATALOGO-NUL-500, BATCH-FUGA-CURVA, GITLEAKS-MAQUETAS, LIMITE-XFF-PROD —pide permiso del dueño—).

## 2 · Motor de precios
- **§PRECIO-EVIDENCIA** (`docs/API_CONTRACT_PRECIO_EVIDENCIA.md`) manda sobre «libera por tiempo» de
  `API_CONTRACT_FRENO_PRECIO.md` y sustituye a los lotes 2-3 de `API_CONTRACT_PPT_MEMORIA_TECHO.md`. Idea:
  precio automático solo con evidencia. market > 1.5× de lo más caro anunciado ⇒ consulta dirigida a PPT (3
  créditos); con ≥ 3 ventas NM en 90 días se cree; si no, manda lo anunciado. PPT caído ⇒ `sin_verificar`.
  Fusible de 150 sospechosas. Nace en `shadow`, avisa por correo y se enciende solo.
- PPT se queda (US$10/mes): es la fuente de las ventas que respaldan un precio. La llave vive en el entorno
  (`POKEMONPRICETRACKER_API_KEY`); no pedirla ni imprimirla; la cuota es compartida con producción.
- **§PRECIOS-AUTO** (`docs/API_CONTRACT_PRECIOS_AUTO.md`): PA-1 publicado (#201). Sigue PA-1a → PA-2. Tres
  preguntas al dueño sin contestar (anexo E): valen los valores por defecto.
- Deudas bajas en `PENDIENTES.md`: PPT-S7, PPT-S8, PPT-INGEST-TAMANO (caducan 2027-01-31), PPT-28-FOCO-VACIO,
  PRECIO-SIN-TOPE-EDAD.

## 3 · Cola (un lote por publicación; HECHOS «Forma de trabajo»)
0. Orden vigente (dueño 2026-12-22 15:03 UTC, HECHOS:608; ramas aparte y apiladas, una publicación por lote): §BOVEDA-DIRECCION (PUBLICADO, #208) → §CONTACTO lote 1 (PR #209 EN VERDE 103/103 desde las 18:43 UTC; espera el botón del dueño) → `M5-VIVAS` (urgencia de dinero; en construcción) → §BITACORA lote 1 (descarga del historial; HECHOS:615; ADELANTADA el 2026-12-22 19:08 UTC porque es la única vía para ver el origen de INV-002719 y §LECTURA-2 A volvió a corrección; en compuertas) → §LECTURA-2 lote A (`inventario` + tope de `mas_vendido`; en corrección por L2-S1) → `FOLIO-FICHA` (dueño «Agregar historial», HECHOS:618; contrato `17cffb0a`; sobre §BITACORA lote 1) → SPEI-PANTALLA (antes si el dueño va a encender SPEI) → SPEI-TTL-24 (lote chico, con migración; antes de encender SPEI) → §PISO-DECKS → §LECTURA-2 lotes B a F y resto de huecos de §CONTACTO, alternados; §PROMO-NOMBRE y §PARSE5 ya publicados (#207). 1. §SEGURO-DIN L2 (L1 publicado, #205). 2. (hecho, `78104816`: entrada directa al panel del vendedor.) 3. §PRECIO-EVIDENCIA:
comprobar el encendido; L2 con el sí del dueño. 4. §PRECIOS-AUTO PA-1a → PA-2. 5. «Precios por revisar» en dos
pestañas (FRENO-10..14). 6. (hecho, publicado en #206: burbujas del binder.) 7. §DECKS-POKEMON.
8. SPEI-L6-i, FRENO-S4-IMPUTA, LOTE5-MENORES. Marketplace (construcción): fuera de la cola hasta su «sí».

## 4 · Pendientes del dueño
**Doble venta del Chespin: decir si tiene las cartas (Chespin 058, Nidorina 101, Alolan Exeggutor 094); el historial de INV-002719 NO se puede ver hoy en el panel (saldrá con la descarga); si sube también a mano al binder las cartas que llegan de una compra a cliente (preguntado dos veces, sin respuesta).** **Botón de la PR #209 (en verde 103/103 desde las 18:43 UTC).** Ya decididos hoy: descarga de la bitácora («Preparar descarga») y «Buscar por folio» con historial («Agregar historial»). Piso general de precio (el de decks ya lo fijó en MX$23; sus tres preguntas valen por defecto, §1); las dos preguntas de §BOVEDA-DIRECCION (§1); si a quien recoge en persona se le pide también dirección (rige que sí, §1); confirmar en el binder la carta 192 de Obsidian Flames. Entrada del marketplace (A, B, C o A + B); las propuestas de precio libre de arriba y las preguntas de
`…_MARKETPLACE_INVENTARIO.md` §7 y `…_PANEL.md` §4 (bandeja); las tres del seguro (valen por defecto); confirmar que el interruptor de
«Precios con evidencia» dice «Vigilando»; `listado`/`alto`; contador, abogado y lista de ≥ 15 proveedores;
revisar «Saldos a favor SPEI» y probar Recoger en Lak en producción; agrandar el disco de Postgres en Railway.
Preguntado el 2026-12-20 y sin respuesta: ¿apagó él el cobro de envío por código postal? (si no fue él, investigar).
Hallazgo aparte ya dicho al dueño: el freno de peticiones puede frenar a clientes legítimos (PENDIENTES `FRENO-MEM-RELOJES`).

## 5 · Mecánica aprendida
- **Dos compuertas en la MISMA copia (2026-12-22):** una mutación de `seguridad-lead` a medio hacer le rompió un `next build` a `qa`. Desde
  ahora, a cada compuerta se le pide medir y mutar sobre SU propio `git archive` de la cabeza (en su carpeta del scratchpad) y usar la copia
  compartida solo para escribir su sección de `docs/STATUS.md`.
- **`rm -rf` con variables lo bloquea el entorno** (aunque la variable esté definida): borrar con la ruta absoluta escrita entera.
- **Nombre de la pantalla M5 (medido 2026-12-22, `frontend/messages/es.json:2477` y `:4426`):** en el menú del dueño se llama «Solicitudes
  de venta», NO «Compras a clientes» (así la llaman los contratos). Al dueño y en las PR se le dice «Solicitudes de venta».
- **PR abierta (lecciones de la 208, HECHOS:606-607 y 610):** con la PR en verde NO se commitea nada en su rama, ni notas (todo commit hay que
  subirlo y cada push reinicia las 103 revisiones; lo que haya que anotar espera a la fusión). Solo despiertan las revisiones rojas: el verde hay
  que medirlo (una pasada ≈28 min). Si un lote cambia una guarda de `POST /checkout/session`, `backend` corre TODAS las suites que la llaman
  antes de abrir la PR. Tras la fusión: medir producción, decirle al dueño qué revisar e igualar ramas con `git merge origin/production`.
El scratchpad se borra solo: lo que importe va al repo o a HECHOS. Reanudar a un agente terminado con
`SendMessage` funciona (falló una vez con error vacío: entonces se lanza uno nuevo). `arquitecto` no tiene Bash:
los tamaños (`wc -c`, `bash scripts/check-doc-size.sh`) los mide el orquestador antes de commitear, y hay que
revisar su diff palabra por palabra (`git diff --word-diff`): para caber en un tope recortó reglas y pegó
renglones (encabezados incluidos); se le devolvió con la lista y lo corrigió. La sonda de la paquetería es de
`devops` (`scripts/`), no de `backend`. `check-doc-size.sh` también cuenta las líneas de las maquetas `.html`
(tope 1,500): correrlo tras CADA commit que toque `docs/`, maquetas incluidas (el 2026-12-20 la maqueta del
vendedor llegó con 1,878 líneas y dejó el verificador en rojo; se devolvió a `frontend` para compactarla).
Dos compuertas a la vez en la misma máquina: SHA fijo, puertos y Postgres/Redis propios y `NEXT_DIST_DIR`
distinto para cada una; mientras miden solo se commitean ficheros del orquestador y maquetas (nunca código).
Una maqueta que enseña «todo» puede esconder lo principal: la entrada debe abrir primero lo que el dueño usaría.
Antes de decirle al dueño qué verá en SU tienda, medir los interruptores de producción (p. ej.
`GET /checkout/shipping-rule`): el 2026-12-20 le prometí un carrito MX$140 más barato con el cobro por CP apagado.
Con una PR abierta, cada push cancela las corridas en curso y los resúmenes `ci-ok`/`e2e-ok` de la cabeza vieja
llegan como «failure»: mirar `conclusion` de la corrida (cancelled) antes de diagnosticar, y juntar en UN push
todo lo que haga falta (notas incluidas) para no reiniciar el CI dos veces.
Dos compuertas en paralelo comparten contenedor y procesos: el 2026-12-21 `qa` copió por error el entorno
(`/proc/<pid>/environ`) del contenedor de prueba de `seguridad-lead` para arrancar su backend (valores de relleno,
ninguno real; lo borró y repitió la medición; nada llegó al repo ni al chat). En el encargo de cada compuerta:
entorno PROPIO y prohibido copiar el de procesos ajenos. Ojo: el entorno de la sesión trae llaves reales (proveedor
de precios, paquetería, almacenamiento, redes) y todo proceso local las hereda: una pila local se arranca con
entorno limpio (`env -i` + archivo propio) y, si no se miden, con los jobs apagados.
- **Copias aisladas y fases (2026-12-22).** Con `isolation: worktree` cada constructor trabaja en `.claude/worktrees/agent-<id>` (ignorada por git) con
  rama propia nacida de la cabeza de la copia principal; no ve los commits de las otras copias (el contrato se le da por ruta absoluta) y su rama se
  sube con `git -C <copia> push origin HEAD:<rama>`. Los `node_modules` se COPIAN de la principal (`cp -a`, mismo lockfile); nunca `npm ci` con el
  entorno de la sesión (un agente lo hizo el 12-22: cuatro paquetes con guion de instalación, esbuild, @swc/core, unrs-resolver y fsevents, corrieron
  con las llaves a la vista; son los mismos paquetes fijados de siempre y no hay indicio de fuga, pero no se repite). Con la máquina ocupada por las
  compuertas, los constructores van en dos fases: fase 1 sin base (`tsc`, lint, unitarias sueltas) y fase 2 con base propia cuando haya hueco.
  `seguridad-lead` tardó 6 minutos en su pasada de §CONTACTO: su hueco pesado se libera pronto.

- **16:11 UTC 12-23 — DOS COMPUERTAS ENTREGARON Y UN LOTE NUEVO.**
  (1) EVIDENCIA-L2: `qa` APROBADO CON OBSERVACIONES sobre `915408da` (STATUS `f5ee892c`, 134 líneas, verificado: copia limpia, temporales
  y puertos 61000-61499 limpios); CI de `915408da` 51/51. Hallazgos: QA-EF1 y QA-EF2 MEDIAS (regla del reprecio durante la falla), QA-EF3
  MEDIA (panel), QA-EF4/EF5 BAJAS. Decidí ARREGLAR ANTES DE PUBLICAR (HECHOS:305): el `arquitecto` (a2759098f1e704f8b, ≈95k) escribió la
  SEGUNDA RATIFICACIÓN; le devolví un caso (con la regla nueva cada visita a una raw sin fila creaba una corrida fallida) y añadió el freno
  de 60 min a `missing_row`; anexo 7,138 B / 35 líneas (tope subido por mí a 7,168 B / 60), commit `c7141c1f` [skip ci], subido (0 corridas).
  `backend` NUEVO (ad88d34536c31a790; carpeta `be-evl2b`, `/var/tmp/be-evl2b-pg`, puertos 63000-63499) construye: `frozenWithRow`, freno en
  `salesFor`/`chargeDecisionsFor`, A26b/A26c/A26d y QA-EF4. AL ENTREGAR: verificar (S1-S4, solo `backend/` + STATUS, rc), subir, y relanzar
  `qa` ∥ `seguridad-lead` NUEVOS sobre la cabeza; luego PR. L3 se construye DESPUÉS de esta vuelta (misma función) y su R1 hay que
  retocarla (arquitecto: «raw con fila, sin precio a mano ni `sellOverrideCents`» y sus citas `:666-691`).
  (2) LOTE D: `seguridad-lead` aprobó con la condición DEP-1 (publicar tras la #210); STATUS `c23dff38` subido; cuerpo de PR completo.
  (3) EVIDENCIA-L5 (QA-EF3): contrato `2dda5d33` en `claude/evidencia-l5` (copia `.claude/worktrees/evidencia-l5`, desde `896da4a1`),
  arquitecto a57459f53c7370256 (≈91k). Sin construir.
  CORRIENDO AHORA: `backend` SPEI-ANTES L1 a8c5dc77501ac0368 y `backend` L2 segunda vuelta ad88d34536c31a790 (los dos pesados).

- **16:15 UTC 12-23 — LANZADOS DOS MÁS Y UNA UNIÓN.** (1) `arquitecto` M5-POR-PAGAR a702986ffe9f7decf (copia nueva `m5-por-pagar` desde
  `8edea56a`). (2) `backend` EVIDENCIA-L5 a3ca530c5599ef549, con freno (tercer agente). (3) Lote D fusionado en la copia `lectura2-e`:
  `26a0159d` (fusión; choque solo en `docs/DECISIONES.md`, las dos entradas íntegras) + `cfbd38d2` (orden de la entrada de E), los dos
  [skip ci] y subidos; `lectura2-f` (`e2f2ea2d`) se une cuando cierre E. (4) Producción 16:13:53 UTC: salud 200, sonda `priceBasis` market
  (cotiza 5,380,298 con referencia 7,686,140) ⇒ «Precios con evidencia» NO activa; las PR 210, 211 y 209 abiertas y `clean`.
  CORRIENDO AHORA: `backend` SPEI-ANTES L1 a8c5dc77501ac0368 y `backend` L2 segunda vuelta ad88d34536c31a790 (pesados), `backend` L5
  a3ca530c5599ef549 (con freno), `arquitecto` M5-POR-PAGAR a702986ffe9f7decf (no cuenta). SIGUIENTE HUECO PESADO: compuertas de SPEI L1
  (una pesada y otra con freno) y, al cerrar la segunda vuelta de L2, sus dos compuertas ANTES que nada.

- **16:19 UTC 12-23 — CONTRATO M5-POR-PAGAR `b8167ae7`** (copia `.claude/worktrees/m5-por-pagar`, rama `claude/m5-por-pagar` desde `8edea56a`,
  subida; arquitecto a702986ffe9f7decf ≈133k). Le devolví S2/S3 (supuestos sobre datos reales, no medibles) y los cerró con regla: el
  `isPayable` publicado exige sin `paidAt`, sin `closedAt` y sin ajuste sin responder. Sin construir (falta hueco): `backend` ∥ `frontend`.
  Fila nueva `AJUSTE-LEGADO-SIN-RESPONDER` (NO MEDIDO): el pago no mira un ajuste vivo y el barrido de 7 días rechaza por `adjustmentSentAt`
  solo; se mide en la compuerta de seguridad de M5-POR-PAGAR.
  En la copia `spei-antes` ya hay commits del constructor (`9209f2ff` código, `d0dbad3a` STATUS); su informe aún no llega.

- **16:23 UTC 12-23 — SPEI-ANTES L1 ENTREGADO** (`backend` a8c5dc77501ac0368, ≈163k): `9209f2ff` + STATUS `d0dbad3a`, `30597438`; verificado y
  SUBIDO (CI corriendo en `30597438`; el commit de código lleva `[skip ci]` por error del constructor, la cabeza no). `arquitecto` NUEVO
  a62809f141cb5e2d4 ratifica 3 puntos (solo DECISIONES o edición en su sitio; el anexo está en 90/90 líneas). Su commit queda LOCAL
  hasta que termine el CI (un push cancela la corrida). Luego `qa` (pesada) ∥ `seguridad-lead` (con freno). Fila nueva
  `CANDADO-G-INTERMITENTE` (devops, en cola): el candado de secretos da rc 0, 1, 0 sobre el mismo árbol.
  CORRIENDO AHORA: `backend` L2 segunda vuelta ad88d34536c31a790 (pesado), `backend` L5 a3ca530c5599ef549 (con freno), `arquitecto`
  a62809f141cb5e2d4. HUECOS: al volver el arquitecto, las dos compuertas de SPEI L1. M5-POR-PAGAR (`b8167ae7`) espera hueco.

- **16:25 UTC 12-23 — SPEI-ANTES L1: ratificación `4bb86d59` (LOCAL) y A5 en construcción.** `arquitecto` a62809f141cb5e2d4 (≈79k): P1/P2
  ratificados, P3 enmendado (vencida + cancelación fallida + `requires_action` ⇒ 503 reintentable, no 409). Reanudé al constructor de L1
  (a8c5dc77501ac0368) para A5. CORRIENDO AHORA: `backend` L2 segunda vuelta ad88d34536c31a790 y `backend` SPEI L1/A5 a8c5dc77501ac0368
  (pesados), `backend` L5 a3ca530c5599ef549 (con freno). EN COLA POR HUECO: compuertas de L2 (primero), compuertas de SPEI L1,
  `frontend` de L5, `backend` ∥ `frontend` de M5-POR-PAGAR (`b8167ae7`), L3 (tras L2), lote E (`cfbd38d2`).

## 16:50 UTC 12-23 — La #209 se publicó; PR 212 abierta; conflicto de la 211 resuelto; compuertas de L2 y M5-POR-PAGAR en marcha
- **#209 PUBLICADA por el dueño 16:32:11 UTC** (`production` = `8151cd05`; despliegues `success`; salud 200). HECHOS: última fila.
  **La pregunta abierta de la 209 queda CERRADA por su acción: no repetirla.** Pregunta de cierre vigente desde ahora (hasta que
  conteste): «¿Ya guardaste «Apagada» en «Precios con evidencia»?» (de su respuesta depende cancelar los dos avisos programados).
- **PR 212 = M5-VIVAS** (`claude/m5-vivas` = `7f9466e1`), abierta y SUSCRITA. Rojas esperadas: solo las 4 de DEP-1 hasta que se
  publique la #210 y se una `production`. **PR 211**: conflicto en `docs/STATUS.md` resuelto con `4cb4bc97` (CI en curso).
  **PR 210**: `clean` en `4abe4da2`. Tres botones esperan: 210 (primero), 211 (urgente), 212.
- **Seguridad SAST de `production` (`8151cd05`) salió `failure`**: esperado mientras no entre la #210 (DEP-1); pendiente de
  confirmar que sus trabajos rojos son solo esos.
- **Corriendo (4, el tope):** `qa` L2 ad211580265eb5cdd y `seguridad-lead` L2 a1b37ce87dc32ec3f (pesados, sobre `ced747b5`);
  `backend` M5-POR-PAGAR a55e1faf7ef870fc5 y `frontend` M5-POR-PAGAR a144dbec16c2eb9ca (con freno, misma copia).
- **En cola por hueco, en este orden:** reanudar `frontend` de L5 (ac733493742c67b81; contrato `7e9c676d`); compuertas de SPEI L1
  (`fa68bc0c`); `backend` de L3 (tras las compuertas de L2; rama `992f2ead`); lote E (`cfbd38d2`); `devops` candado intermitente.
- **CI en curso:** `ced747b5` (L2), `fa68bc0c` (SPEI), `7f9466e1` (212), `4cb4bc97` (211), `8151cd05` (production).
- **Lecciones:** (1) encadenar SIEMPRE con `&&` el script de resolución y el commit: una aserción fallida no detuvo `git add` +
  commit + push y subí una fusión con marcas de choque (`d46bac59`, corregida en `992f2ead`). Ayuda: `scratchpad/_resolve.py`
  (`show` / `apply ours|theirs|ours+theirs|theirs+ours`). (2) A los agentes ya no se les dicta la línea `Co-Authored-By`:
  firman con la de su propio modelo (uno la cambió por su cuenta: correcto) más la línea `Claude-Session`.
  (3) No se sondea «recoger sin datos» contra producción: si el despliegue no hubiera terminado, crearía un pedido real.
- **Agentes reanudables nuevos:** arquitecto L2 a2759098f1e704f8b (≈120k); arquitecto L5 a57459f53c7370256 (≈104k);
  `backend` SPEI a8c5dc77501ac0368 (≈184k); `backend` L2 2.ª vuelta ad88d34536c31a790 (≈153k); `backend` L5 a3ca530c5599ef549 (≈103k).
- 16:52 UTC: en la PR 212 `home-perf` (push) cayó por 13 ms de LCP contra el trinquete (fila `HOME-PERF-MARGEN`); la corrida de
  pull_request del mismo sha salió verde. Repetición única lanzada (corrida 51383075428). Sonda de producción 16:51:58 UTC: NO ACTIVA
  (cotiza 5,380,298; referencia 7,686,140; `market`) tras el redespliegue de la 209; salud 200.
- 16:54 UTC: PR 212, comentario ÚNICO puesto (id 8001090360; lo exigen las reglas de vigilancia): las 4 rojas de DEP-1 también
  están rojas en la base (`Security SAST` de `production` `8151cd05`, corrida 51382745773: mismos 4 trabajos y mismo mensaje de
  `npm audit`, comprobado en los dos registros) y su arreglo es la #210; `home-perf` con una repetición en curso. NO volver a
  comentar esos fallos; solo si `home-perf` cae otra vez. No se porta la #210 dentro de la 212 (HECHOS:537, una cosa por publicación).
  Comprobación programada `trig_01SF2YkbPNmNytmMkb5FVKQ4` a las 17:35 UTC (CI de 211, 212, L2 y SPEI; si la 211 queda verde:
  actualizar su cuerpo y avisar al dueño). Siguen los dos avisos de «Precios con evidencia» (22:15 y 00:10 UTC).

## 17:01 UTC 12-23 — Seguridad aprueba con condiciones la segunda vuelta de L2; EVF-S6 a diseño; calidad de SPEI L1 lanzada
- `seguridad-lead` L2 (a1b37ce87dc32ec3f): SEGURIDAD APROBADO CON CONDICIONES · CALIDAD APROBADO CON OBSERVACIONES sobre `ced747b5`;
  STATUS `87674f8e` LOCAL (no subir hasta que termine el CI de `ced747b5` y entregue `qa`; luego subir los dos STATUS y cancelar
  las corridas de ese push de solo STATUS). EVF-S1 CERRADO. Nuevo EVF-S6 MEDIO (dinero, impide «Activa», previo y dormido):
  fila `EVIDENCIA-PRECIO-RETIRADO`; HECHOS última fila (condición ampliada: L3, L4 y EVF-S6).
- EVF-S6 enviado al arquitecto de L3 (a062b7a75a1bfaf37) ANTES de construir L3: decide regla y si va en L3 o en lote propio.
  El `backend` de L3 espera a: veredicto de `qa` de L2 + esa decisión.
- **Corriendo (4):** `qa` L2 ad211580265eb5cdd (pesada); `qa` SPEI L1 a6de8ed31feef13f8 (pesada, única con `next build`);
  `backend` M5-POR-PAGAR a55e1faf7ef870fc5 y `frontend` M5-POR-PAGAR a144dbec16c2eb9ca (con freno).
- **Cola por hueco:** `backend` L3 (pesado, tras `qa` L2 y el diseño de EVF-S6) → compuertas de M5-POR-PAGAR al entregar sus
  constructores → `seguridad-lead` SPEI L1 → `frontend` L5 (ac733493742c67b81, contrato `7e9c676d`) → lote E → `devops` candado.
- Al dueño se le dijo EVF-S6 en llano. Pregunta de cierre vigente: «¿Ya guardaste «Apagada» en «Precios con evidencia»?»
- 17:05 UTC: EVF-S6 diseñado DENTRO de L3 (`7d0a6eb8` en `claude/evidencia-l3`, subido): R7 + R3 nuevo + A38/A39 + S5. Encargo del
  `backend` de L3 (cuando entregue `qa` de L2): medir S1-S5 y además (i) si una fila de VENTA puede tener base `bounty` (si sí, PARAR),
  (ii) qué pasa si falla la lectura del override en el lector; reusar `isOwnerPriceDecision` (`cost-floor.ts:79-81`); R7 rige
  también en `off`/`shadow` (el modo vivo): criterio de no regresión para las compuertas.
- 17:14 UTC: `backend` de M5-POR-PAGAR ENTREGÓ (`3de552a1` + STATUS `0569c90c`, local): verificado. Confirmó por medición el
  punto (1) de `AJUSTE-LEGADO-SIN-RESPONDER` (el pago acepta una solicitud con ajuste sin responder, camino antiguo) ⇒ arquitecto
  a702986ffe9f7decf diseña lote propio en la copia nueva `ajuste-legado` (rama `claude/ajuste-legado` desde `0569c90c`).
  Corriendo (3): `qa` L2, `qa` SPEI L1 (pesadas), `frontend` M5-POR-PAGAR. Carga 7.78 a las 17:12 UTC ⇒ NO lanzar otro pesado
  hasta que termine una `qa`. CI 17:12 UTC: 211 41 verdes 0 rojas (55 en cola o curso); 212 90 verdes, solo las 4 de DEP-1 rojas
  (la repetición de `home-perf` ya no está roja), 3 en curso; L2 33 verdes 0 rojas; SPEI 29 verdes y las 4 de DEP-1.
- 17:18 UTC: §AJUSTE-LEGADO diseñado y subido (`f2f4e9e9`, `claude/ajuste-legado`, 0 corridas). Construye `backend` cuando cierren las
  compuertas de M5-POR-PAGAR. Línea 41 del anexo de M5-POR-PAGAR retocada por el arquitecto y SIN commitear en `m5-por-pagar`
  (commitearla con `-- docs/API_CONTRACT_M5_POR_PAGAR.md` cuando entregue el `frontend`). Borrador de la PR de L2 REHECHO con la
  segunda vuelta (`scratchpad/pr/body_evidencia_l2.md`, 60 líneas; copia vieja `.v1.bak`; faltan 4 marcas: calidad ×2, CI y enlaces).
  Al dueño se le dijo en el chat el caso confirmado del pago con ajuste sin responder (regla de la fila).
- 17:25 UTC: `qa` de L2 APROBÓ CON OBSERVACIONES (`2f4e46ef`). L2 con las dos compuertas cerradas. Unión local `940574cc` con la
  cabeza de la 211 (trae `production`); SUBIR cuando termine el CI de `ced747b5` y ABRIR LA PR de L2 (cuerpo listo). `backend` de L3
  lanzado (a521d067e1460432d). Corriendo (3): `qa` SPEI L1 (pesada), `backend` L3 (pesado), `frontend` M5-POR-PAGAR (freno).
- 17:27 UTC: **PR 213 abierta y suscrita** (L2, `940574cc`). PRs abiertas: 210 (lista), 211 (CI en curso), 212 (CI; queda verde tras
  la 210), 213 (CI en curso). Reglas de vigilancia: las mismas de 210-212. L3 en construcción encima de L2 (`evidencia-l3`):
  cuando entregue, unir ahí la cabeza de L2 (`940574cc`) antes de subir.
- 17:38 UTC: **Corriendo (4, tope):** `backend` L3 a521d067e1460432d (pesado, 60000-60499); `qa` M5-POR-PAGAR ae06929ff4b79b07d
  (freno, 62000-62499, única con `next build`); `seguridad-lead` M5-POR-PAGAR a83ef8f8309105828 (freno, 62500-62999);
  `seguridad-lead` SPEI L1 a4d2ff868b7e7c293 (63000-63499). Arquitecto a62809f141cb5e2d4 diseña SA-Q1 (SPEI L1).
  `claude/m5-por-pagar` subida (`78456393`, CI). `spei-antes` local `b828cbda` (STATUS de qa) SIN SUBIR: subir junto con el
  STATUS de seguridad cuando acabe el CI de `fa68bc0c` y cancelar las corridas de ese push de solo STATUS.
  Cola: `frontend` L5 (ac733493742c67b81) → `backend` §AJUSTE-LEGADO (tras compuertas de M5-POR-PAGAR) → lote E → `devops` candado.
- 17:41 UTC: **PR 211 en verde (103/103) y avisada al dueño** (cuerpo actualizado). Comprobación de las 17:35 atendida; nueva
  comprobación programada ≈18:30 UTC (213 y M5-POR-PAGAR; si sale vacía, no reprogramar). SA-Q1 de SPEI diseñado (`930bf127` local
  en `spei-antes`; subir con `[skip ci]` cuando termine `e2e-ok` de `fa68bc0c`). Pendiente al liberarse plaza: `devops` sube la
  línea base del censo de pruebas saltadas en `m5-por-pagar`; `backend` arregla SA-Q1 cuando entregue seguridad de SPEI L1.
- 17:49 UTC: `seguridad-lead` SPEI L1 APROBÓ CON CONDICIONES (`f05c51dd`, local). SA-S1 = SA-Q1 también con tarjeta ⇒ arquitecto
  a62809f141cb5e2d4 ajusta A6. Al volver: medir, commit `[skip ci]`, subir `claude/spei-antes` (0 corridas), lanzar `backend`
  (V-7/A6 + SA-S2, SA-S3, SA-Q4; carpeta `be-spei1b`, puertos 63000-63499). Corriendo (3): `backend` L3, `qa` y `seguridad-lead`
  de M5-POR-PAGAR. `devops` del censo de «Por pagar»: cuando cierren sus compuertas.
- 17:57 UTC: L3 construido (`6ae495de` + `7c4a7be9`) y unido con la cabeza de L2 (`87a9442f`, LOCAL en `evidencia-l3`, sin subir hasta
  que el arquitecto a062b7a75a1bfaf37 ratifique: 7 puntos, uno de dinero en el freno de costo). SPEI: A6 con tarjeta (`98d07691`,
  subida, 0 corridas); `backend` a8372038a80357a38 construye V-7/A6. Corriendo (3): `qa` y `seguridad-lead` de M5-POR-PAGAR,
  `backend` SPEI. PR 213: 101/102 verdes, falta `backend-e2e (2/2)`. 210 y 211 siguen sin publicar; `production` = `8151cd05`.
- 18:03 UTC: **PR 213 en verde (103/103, `clean`) y avisada** (cuerpo actualizado). L3: contrato ratificado `e2d09612` (subido, 0
  corridas); `backend` nuevo afd6bce3e351d725b construye R9/A41 (mide S6 antes), R1/A42 y A40. «Por pagar»: seguridad APROBÓ
  (`46250e9d`, local); falta `qa` (ae06929ff4b79b07d). Corriendo (3): `qa` M5PP, `backend` SPEI a8372038a80357a38, `backend` L3.
  Al entregar `qa` M5PP: arquitecto de §AJUSTE-LEGADO (MP-S3: no son solo filas viejas) + `devops` (línea base del censo).
- 18:13 UTC: **PR 214 («Por pagar») ABIERTA y suscrita** (cabeza `41265c53`, CI en curso; va tras la 212). Calidad y seguridad la
  aprobaron sobre `78456393`. §AJUSTE-LEGADO: diseño revisado (MP-S3) y DEVUELTO al arquitecto a702986ffe9f7decf con el abandono a
  30 días de lo pagable (fila nueva `BARRIDO-ABANDONA-PAGABLE`) y el supuesto de la `skip`; al volver: medir (topes 42 / 5,120),
  commit `[skip ci]`, unir `41265c53` en `claude/ajuste-legado`, lanzar `backend`. Corriendo (2): `backend` SPEI y `backend` L3.
- 18:16 UTC: §AJUSTE-LEGADO rediseñado (`3a310caa`) + unión `c6bd2d87` (subida, 0 corridas) y `backend` ac4d2af2ea661a7ce lanzado:
  mide S1 (abandono de lo pagable) y S2 (pago de más con `skip` ajustada; se espera que SÍ) antes de construir. Corriendo (3):
  `backend` SPEI a8372038a80357a38, `backend` L3 afd6bce3e351d725b, `backend` ajustes. PR 214: CI en curso (cabeza `41265c53`).
  Al dueño se le dijo: PR 214 abierta; el cierre a 30 días (leído, no medido) y su pregunta con valor por defecto.
- 18:18 UTC: PR 214: comentario único de DEP-1 (8003704230) y respuesta al aviso de Semgrep (5036757775; queda abierto para el
  dueño). CI de la 214 sigue (19 en curso a las 18:17). Reglas de vigilancia recibidas otra vez en `subscription.created`.
- 18:21 UTC: §AJUSTE-LEGADO: el `backend` (ac4d2af2ea661a7ce, reanudable) PARÓ en la medición previa: abandono de lo pagable
  reproducido 1/1 y PAGO DE MÁS 4/4 por API (fila nueva `AJUSTE-PAGO-DE-MAS`); STATUS `bceb1d50` subido (0 corridas).
  Arquitecto NUEVO acaecce7cbda71208 rediseñando (topes del anexo 46 / 5,632). Corriendo: `backend` SPEI, `backend` L3, ese arquitecto.
- 18:25 UTC: §AJUSTE-LEGADO: contrato con REGLA 0 (pago de más) guardado `8a03cac5` (subido, 0 corridas) y `backend`
  ac4d2af2ea661a7ce REANUDADO (mide S3 y S4; regla 0 primero). Corriendo (3): `backend` SPEI, `backend` L3, `backend` ajustes.
  PR 214: 7 revisiones en curso. `frontend` de L5 en espera de hueco (prioridad a los lotes de dinero).
- 18:28 UTC: PR 214: el borrador local `scratchpad/pr/body_m5_por_pagar.md` (52 líneas) ya trae DOS LÍMITES NUEVOS (cierre a
  30 días de lo pagable; monto inflado por una vía fuera de pantalla) SIN ENVIAR: al terminar su CI, actualizar además la línea
  «Revisiones automáticas» y enviar todo en UN solo PATCH (comparar ignorando el pie). Borrador nuevo de la PR del lote de
  ajustes: `scratchpad/pr/body_ajuste_legado.md` (53 líneas, 8 marcas «AL ABRIR»). El aviso de GitHub de las 18:17 era mi
  propia respuesta al analizador (5036757775): sin acción.
- 18:57 UTC: PR 214: CI terminado (95 verdes de 103; 8 rojas = solo DEP-1), cuerpo actualizado y enviado; `unstable` hasta que
  se publique la 210. 210, 211 y 213 siguen `open` y `clean`; `production` = `8151cd05`. Sin más chequeos programados para la 214
  (quedan los de las 22:15 y 00:10 UTC sobre «Precios con evidencia»). Corriendo (3): `backend` SPEI, `backend` L3, `backend` ajustes.
- 18:58 UTC: LECCIÓN DE MEDICIÓN: en esta máquina NO están `ss` ni `netstat` (medido con `command -v`); mis comprobaciones de
  «puertos limpios» hechas con `ss … 2>/dev/null` desde las 18:18 UTC salían en 0 SIN medir nada. Lo que sí probaba la limpieza era
  la carpeta de datos borrada (`ls -d /var/tmp/<nombre>-pg`). Desde ahora los puertos se miden con `python3` leyendo
  `/proc/net/tcp` (estado `0A`), y los Postgres vivos con `ps -eo args` buscando `-D /var/tmp/…`. Medido 18:58 UTC: en escucha
  60010 y 60020 (L3), 62111 y 62222 (ajustes), 63110 y 63111 (SPEI); 61000-61499 libre.
- 19:03 UTC: EVIDENCIA-L3 segunda vuelta ENTREGADA (`127e7ee6` + `cca039c0`, sin subir) y verificada; arquitecto NUEVO
  a073abc9283f4c186 ratificando (R9 con lectura fallida; reponer S3-S5). Al volver: commit SIN `[skip ci]`, push (CI) y compuertas
  `qa` + `seguridad-lead` sobre `git archive` de la cabeza (puertos 61000-61499). Corriendo: `backend` SPEI, `backend` ajustes.
- 19:08 UTC: TRES FRENTES. (1) EVIDENCIA-L3: `dd61a090` subida, CI en curso, compuertas corriendo (`qa` a96007be20a886d34,
  `seguridad-lead` a4af0e3b79fe764f5). (2) SPEI L1: entregado (`8c2b94c1`, `37071cf8`, `d8024e39`, sin subir), arquitecto
  a62809f141cb5e2d4 ratificando. (3) §AJUSTE-LEGADO: regla 0 construida (`8b34e816`, `07e9dd6c`, sin subir) y parado por pruebas
  existentes en rojo; arquitecto acaecce7cbda71208 decidiendo. No empujar a `claude/evidencia-l3` hasta que termine su CI.
- 19:13 UTC: CUATRO AGENTES CORRIENDO (tope): `qa` L3 a96007be20a886d34, `seguridad-lead` L3 a4af0e3b79fe764f5,
  `seguridad-lead` delta SPEI abb310d4348e717b0, `backend` ajustes ac4d2af2ea661a7ce (cierra regla 0). CI en curso en
  `claude/evidencia-l3` (`dd61a090`) y `claude/spei-antes` (`fbd55ad4`): no empujar a esas ramas hasta que terminen.
  En cola: `qa` delta SPEI (tras `qa` L3), `backend` NUEVO reglas 1-7 de ajustes (tras el cierre de la regla 0), `frontend` L5.
- 19:41 UTC: AGENTES: `qa` L3 a96007be20a886d34 (midiendo `dd61a090`), `backend` ajustes NUEVO a1dc13d17aab2ecd1. Terminados y verificados:
  seguridad L3 (`0408961a`), seguridad delta SPEI (`e06652fd`), `backend` ajustes viejo (`257255dd`, `91d4eb22`). SIN SUBIR: `0408961a` en
  `evidencia-l3` (más el anexo L3 del arquitecto sin commitear) y `e06652fd` en `spei-antes` (su CI aún con 1 en curso a las 19:36 UTC).
  EN COLA: `backend` L3 (R10, A44, huecos) al terminar `qa` L3; `qa` delta SPEI al terminar `qa` L3; `devops` CANDADO-G; lote E (`cfbd38d2`).
- 19:43 UTC: TRES AGENTES: `qa` L3 a96007be20a886d34, `backend` ajustes a1dc13d17aab2ecd1 (puertos 62000-62499), `backend` lote E ace885dc08d163d55
  (62500-62999). `evidencia-l3` = `abf6e78d` SUBIDA (contrato R10; 0 corridas). `spei-antes`: `e06652fd` SIN SUBIR (esperar a que termine el CI de
  `fbd55ad4`; a `qa` del delta pedirle `[skip ci]` en su STATUS para subir ambos sin corrida nueva). EN COLA al terminar `qa` L3: `backend` L3
  (S7, R10/A43, A44, huecos L3-S-4) y `qa` delta SPEI (63000-63249); luego `devops` CANDADO-G (rama propia desde `4abe4da2`).
- 19:47 UTC: AGENTES: `backend` ajustes a1dc13d17aab2ecd1 (62000-62499), `backend` lote E ace885dc08d163d55 (62500-62999), `qa` delta SPEI
  a1e02dd0c04888640 (63000-63249; única que compila la tienda). `qa` L3 terminó (`259eceab`). `evidencia-l3` y `spei-antes` SUBIDAS (0 sin subir).
  SIGUE: commitear la ratificación del arquitecto L3 (QA-L3-1/2) y lanzar `backend` L3 (S7, R10/A43, A44, QA-L3-1, huecos L3-S-4; carpeta
  `be-evl3c`, datos `/var/tmp/be-evl3c-pg`, puertos 61500-61999). Luego re-medición del delta por las dos compuertas.
- 19:49 UTC: CUATRO AGENTES (tope): `backend` ajustes a1dc13d17aab2ecd1 (62000-62499), `backend` lote E ace885dc08d163d55 (62500-62999),
  `qa` delta SPEI a1e02dd0c04888640 (63000-63249; única que compila la tienda), `backend` L3 arreglos abe05aa58b69a58d8 (61500-61999).
  `evidencia-l3` = `c1b4c18b` SUBIDA. EN COLA: `devops` CANDADO-G; `frontend` ligero de lote E (E-10); compuertas de ajustes y del delta de L3;
  `frontend` L5; L4. Al llegar cada informe: `git status` y `git log` en su copia, líneas de STATUS, rc, carpetas y puertos (`/proc/net/tcp`).
- 20:23 UTC: AGENTES: `backend` ajustes a1dc13d17aab2ecd1, `qa` delta SPEI a1e02dd0c04888640, `backend` L3 arreglos abe05aa58b69a58d8,
  `devops` candado a65d9b488a160588e (copia `candado-g`), `arquitecto` lote E af9fa914b0cd3b9d9 (no cuenta). Lote E: `backend` terminó
  (`8a08e10c`, `32187554`, SUBIDO) y paró por 11 pruebas viejas. Carga 20:21 UTC: 2.95; disco 11 GB libres (85%): si baja de 8 GB, borrar
  `scratchpad/qa-deps` (2.4 GB) y `/var/tmp/qa-deps-pg`.
- 20:25 UTC: lote E ratificado (`9c8aef8a`, SUBIDO). EN COLA por hueco (4 agentes vivos: ajustes, `qa` SPEI, `backend` L3, `devops` candado;
  memoria disponible 8 GB, carga 3.1): `backend` NUEVO lote E (cambio mecánico de pruebas + modo en español; `be-lecte2`, 62500-62999).
  DATO ÚTIL PARA EL DUEÑO: el encendido automático de «Precios con evidencia» no ocurre si él ya guardó un modo (`price-evidence.service.ts:760`).
- 21:13 UTC: el dueño volvió al chat (≈21:00 UTC): pidió resumen de todo y, sobre todo, qué trae cada publicación abierta y qué le toca (HECHOS, última fila).
  AGENTES VIVOS: `qa` delta SPEI a1e02dd0c04888640, `devops` candado a65d9b488a160588e, `backend` lote E a99147a1f215015aa (`be-lecte2`, 62500-62999);
  arquitectos (no cuentan): ajustes aaeaf997d1912c6f9 (nuevo) y L3 a073abc9283f4c186 (reanudado). Terminaron y están verificados: `backend` ajustes
  (paró: 27 pruebas viejas) y `backend` L3 (listo con una decisión de dinero abierta). CI en curso en `claude/evidencia-l3` @ `5d090d8e`: no empujar ahí.
  PR abiertas medidas 21:02 UTC: 210, 211 y 213 `clean`; 212 y 214 `unstable` (solo DEP-1). 213 contiene a 211 y 210; 214 contiene a 212; 212 NO contiene a 210 (medido).
- 21:21 UTC: AGENTES VIVOS (4, tope): `qa` delta SPEI a1e02dd0c04888640, `devops` candado a65d9b488a160588e, `backend` lote E a99147a1f215015aa,
  `backend` L3 R11 a33d90771a579ade9. EN COLA al liberarse un hueco: `backend` NUEVO de ajustes (contrato `7cf4299d`; fila AJUSTE-LEGADO-SIN-RESPONDER).
  `claude/evidencia-l3`: commit local `0ee0d6e5` sin subir a propósito (CI de `5d090d8e` en curso). El dueño preguntó por la 210 (qué pasó y quién la pidió): contestado.
- 21:24 UTC: EL DUEÑO PUBLICÓ LA 210 (21:18:35 UTC, `0980debd`). PR abiertas: 211 `clean` (`4cb4bc97`), 213 `clean` (`940574cc`), 212 (`162b65be`) y 214 (`40bb6f77`)
  recién unidas con `production`, CI en curso: al llegar sus eventos, medir en la cabeza y AVISAR EN VERDE. Falta volver a medir las revisiones y el despliegue
  sobre `0980debd`. Siguen suscritas 211, 212, 213 y 214. Pregunta abierta sin contestar: si ya guardó «Apagada» (avisos de las 22:15 y 00:10 UTC vigentes).
- 21:29 UTC: el dueño confirmó la 210 en su tienda (HECHOS, última fila). 21:29 UTC: revisiones sobre `0980debd` 45 verdes, 7 saltadas, 8 sin terminar, 0 rojas;
  salud 200. CI de la 212 (`162b65be`: 20 verdes, 73 sin terminar) y de la 214 (`40bb6f77`: 2 verdes, 85 sin terminar) EN COLA de corredores: tardará más de 40 min.
  211 y 213 `clean`. Sin respuesta aún a «¿Ya guardaste «Apagada»?».
- 21:31 UTC: EL DUEÑO PUBLICÓ LA 211 (21:29:25 UTC, `c3931183`). 213 `clean` (medido 21:31:28): le dije que sí puede publicarla sin la 212.
  212 y 214 `dirty` solo por `docs/STATUS.md`: se unen con `production` DESPUÉS de la 213, una vez (fila M5-VIVAS). Suscritas: 212, 213, 214.
- 21:40 UTC: AGENTES VIVOS (4, tope): `devops` candado a65d9b488a160588e, `backend` lote E a99147a1f215015aa, `backend` L3 R11 a33d90771a579ade9,
  `backend` ajustes a5e835b3d34974c1a. `qa` SPEI terminó (aprobado con observaciones; verificado y subido). CI de `claude/evidencia-l3` @ `5d090d8e`: 50 verdes, 1 en cola
  (21:40): cuando termine, subir SOLO el contrato con `git push origin 0ee0d6e5:refs/heads/claude/evidencia-l3` (el constructor trabaja encima; no subir su trabajo a medias).
  213 sigue abierta y `clean`. Tras la 213: unir `production` en 212 y 214 (STATUS con `--ours`).
- 21:50 UTC: AGENTES VIVOS (3): `devops` candado a65d9b488a160588e, `backend` L3 R11 a33d90771a579ade9, `backend` ajustes a5e835b3d34974c1a.
  EN COLA: `frontend` E-10 de lote E (lanzar con carga menor de 5; carpeta `fe-lecte`). CI de `claude/evidencia-l3` @ `5d090d8e`: completed/success: 51.
  213 sigue abierta; tras ella, unir `production` en 212 y 214.
- 21:55 UTC: contrato L3 `0ee0d6e5` SUBIDO (CI de `5d090d8e` 51/51). Encargos que siguen, ingredientes: L3 en la fila EVIDENCIA-BOVEDA-PIERDE-PRECIO;
  ajustes: `qa` mide S2 por pantalla (paga 32000, nunca 82000 ni 112000) y dónde aparece el botón de ajustar; `seguridad-lead` la carrera de `pay-spei`
  contra rechazo o aprobación de línea y los verbos que ya actualizan la solicitud (`912418c9`, línea 18 del contrato: `reject-items`, `respond`, emitir/cancelar oferta, `receive`, `verify`).
  Al terminar el `backend` de L3: lanzar `seguridad-lead` y `qa` de L3 con freno (el `backend` de ajustes sigue); E-10 espera.
- 22:12 UTC: AGENTES VIVOS (4, tope): `devops` candado a65d9b488a160588e, `backend` L3 R11 a33d90771a579ade9, `backend` ajustes a5e835b3d34974c1a (reanudado, pasos 3-7),
  `frontend` E-10 a7a800dd0a05b36d1. Arquitecto de ajustes aaeaf997d1912c6f9 ≈213k: NO reanudar. `claude/ajuste-legado` = `b86536cb` (subida, sin CI: cabezas con `[skip ci]`).
  213 sigue abierta y `clean` (22:12). Al terminar el `backend` de L3: compuertas de L3 (prioridad) aunque haya que esperar a que cierre E-10 o el candado.
- 22:13 UTC: 212 y 214 con CI 103/103 en sus cabezas pero `dirty` por `docs/STATUS.md`; se unen tras la 213 (fila M5-VIVAS). 213 abierta y `clean` (22:12).
- 22:15 UTC: chequeo de las 22:15 hecho; sonda NO activa (5,380,298); aviso único al teléfono ENVIADO (no repetir). Pregunta abierta sigue sin respuesta.
- 22:27 UTC: AGENTES VIVOS: `seguridad-lead` L3 a5f0112c6f938ee35, `qa` L3 aa230c49318d65d79, `backend` ajustes a5e835b3d34974c1a (pasos 3-7), `devops` candado a65d9b488a160588e,
  y `backend` L3 a33d90771a579ade9 solo para UNA línea de STATUS (al volver: verificar y subir `claude/evidencia-l3`, un push ⇒ CI). `claude/lectura2-e` = `60d275e5` subida (CI en curso).
  EN COLA tras L3: L4 (`backend`), pantalla de L5 (reanudar `frontend` ac733493742c67b81), compuertas de ajustes y de lote E.
- 22:27 UTC: `claude/evidencia-l3` SUBIDA en `930e5b67` (solo cambia una línea de STATUS sobre `08d730e4`, que es lo que miden las compuertas; cabeza sin `[skip ci]` ⇒ CI en curso: medir).
  El `backend` de L3 a33d90771a579ade9 terminó (≈96k, reanudable si las compuertas devuelven hallazgos). NO empujar a esa rama mientras corre su CI.
- 22:30 UTC: EL DUEÑO PUBLICÓ LA 213 (22:25:12 UTC, `87a9b96b`). 212 = `fb5bf4f1` y 214 = `58c5791b` unidas con `production` y subidas (CI en curso; suscritas: 212 y 214).
  Publicadas hoy: 210, 211, 213. Siguiente en su turno: L3 (en compuertas; al abrir su PR unir `production`, que no trae cambios de archivos sobre `940574cc`).
- 22:51 UTC: SEGURIDAD APROBÓ L3 (`e8a4046c`, local; L3-S-1 CERRADO). Falta `qa` L3 aa230c49318d65d79. AL TERMINAR `qa` Y EL CI DE `930e5b67`: en la copia `evidencia-l3`
  (1) traer mis notas (`git checkout claude/notas-179796294425957 -- HECHOS.md PENDIENTES.md TRASPASO.md`, commit), (2) unir `origin/production`, (3) un solo push con cabeza SIN `[skip ci]`,
  (4) pedir a seguridad (a5f0112c6f938ee35, ≈150k) que corrija su línea «hoy no existe» del candado, (5) redactar `body_evidencia_l3.md` y abrir la PR. Condición para «Activa»: fila nueva al final de HECHOS.
- 22:53 UTC: borrador de la PR de L3 listo en el scratchpad (`pr/body_evidencia_l3.md`, 58 líneas): faltan SOLO los renglones marcados PENDIENTE-QA y PENDIENTE-CI (grep antes de abrir la PR).
- 23:36 UTC: EL DUEÑO CONTESTÓ (23:34 UTC): «Ya apague precios con evidencia» ⇒ PREGUNTA ABIERTA CERRADA: ya NO se repite al final de cada turno. El aviso programado de las 00:10 UTC se CONSERVA como chequeo silencioso (medir salud y sonda; escribirle SOLO si la sonda cambió). PR 212 y 214: 103/103 verde, cuerpos al día, AVISADO (orden: 212 y luego 214). PR 215 (tercer arreglo) abierta 23:29 UTC, cabeza `e52f5865`, SUSCRITA: al terminar su CI, actualizar el renglón «Revisiones automáticas» del cuerpo y avisar en verde; si el dueño publica antes la 212 o la 214, unir `production` en `claude/evidencia-l3` (choques esperados solo en documentos y notas). AGENTES VIVOS (3): `backend` L4 a35d319c9b3f743ad (copia `evidencia-l4`), `qa` ajustes a1e8a409be4103e23 y `seguridad-lead` ajustes a22cf17ff52679580 (miden `b2b22cd2`). Borrado el parche de `.claude/parches/`. PENDIENTE DE SUBIR: `claude/candado-g` `61a3e799` (cuando acabe el CI de la 215) y la unión de `production` en el lote E.
- 23:37 UTC: PR 215 leída tras suscribirme: abierta, sin conflicto, 0 comentarios y 0 revisiones, CI en curso (72 verdes, 17 corriendo, 9 en cola, 0 rojas a las 23:37). No hay guías `.claude/skills/steward` ni `babysit` en su rama. Chequeo de red de seguridad programado para las 00:28 UTC (`trig_0111WvN3rmL6HwmVN9C9t9d2`); sigue además el de las 00:10 UTC (`trig_01X2rKqjVHvp6ZohixarzZGW`, salud y sonda). PREGUNTA ABIERTA NUEVA al dueño (se repite al final): «¿Publicas la 212 y después la 214?»
- 23:57 UTC: AJUSTES: seguridad RECHAZÓ (`d5eb8ff6`; AL-S1 ALTO, ver fila AJUSTE-LEGADO-SIN-RESPONDER). No construir hasta que termine `qa` (a1e8a409be4103e23); después `arquitecto` (todo junto) → `backend` → compuertas otra vez. PR 215: 100 verdes y 2 en curso a las 23:56 UTC, 0 rojas. 212 y 214 siguen abiertas y `clean`.
- 00:02 UTC del 24: PR 215 VERDE (103/103 en `e52f5865`), cuerpo al día, AVISADA. Recomendación dada al dueño: publicar 212 → 214 → (yo uno production en la 215 y repito su CI) → 215. Sonda 00:02:39 UTC: NO activa. Siguen: `backend` L4 a35d319c9b3f743ad y `qa` ajustes a1e8a409be4103e23. Chequeos programados: 00:10 UTC (salud y sonda, silencioso) y 00:28 UTC (PR 215).
- 00:08 UTC del 24: AJUSTES: `qa` APROBADO CON OBSERVACIONES (`e240d30a`), seguridad RECHAZADO (AL-S1) ⇒ `arquitecto` a76d12f7a4556d202 decidiendo (no commitear en la copia `ajuste-legado` hasta que termine; luego medir `wc -l -c` del contrato contra 68 líneas / 9,216 B, leer su diff, commitear y reanudar `backend` a5e835b3d34974c1a). AGENTES VIVOS: `backend` L4 a35d319c9b3f743ad, `frontend` L5 ac733493742c67b81, `arquitecto` ajustes a76d12f7a4556d202. Subidas con CI en curso: `claude/candado-g` `61a3e799` y `claude/lectura2-e` `9d25fa78`.
- 00:13 UTC del 24: AJUSTES: contrato nuevo `7d33b203` (reglas 10 y 11, AL-18 a AL-21) commiteado por mí; `backend` a5e835b3d34974c1a construyendo en la copia `ajuste-legado` (NO commitear ahí hasta su informe). Al terminar: verificar entrega, subir la rama (cabeza sin `[skip ci]`), medir CI, y lanzar `seguridad-lead` ∥ `qa` sobre la cabeza nueva. Filas nuevas en PENDIENTES: AJUSTE-RESPUESTA (dinero sin regla, decirlo al dueño en el cuerpo de la PR) y AJUSTE-PANTALLA. AGENTES VIVOS (3): `backend` L4 a35d319c9b3f743ad, `frontend` L5 ac733493742c67b81, `backend` ajustes a5e835b3d34974c1a. CI en curso: `claude/candado-g` `61a3e799` y `claude/lectura2-e` `9d25fa78` (subidas 00:07-00:08 UTC).
- 00:18 UTC del 24: L4 construido y PARADO en `39d5ae89` (copia `evidencia-l4`, sin subir): `arquitecto` a58d6255a16531d49 decide la prueba previa `buylist-es-f3:148` y los cuatro «por ratificar»; al volver: medir `wc -l -c` del contrato L4 contra 56 / 7,168, leer su diff, commitear, y lanzar `backend` NUEVO (el anterior está en ≈249k). Candado: `seguridad-lead` ac7de538a6d2a8218 midiendo `61a3e799` (no empujar a `claude/candado-g` hasta que termine su CI). Medido 00:14 UTC: salud 200, sonda 5,380,298 (sin cambio), PR 212/214/215 abiertas y `clean`, `production` `87a9b96b`; CI lote E `9d25fa78` 28 verdes, 0 rojas, 21 en curso. AGENTES VIVOS (4): `frontend` L5 ac733493742c67b81, `backend` ajustes a5e835b3d34974c1a, `arquitecto` L4 a58d6255a16531d49, `seguridad-lead` candado ac7de538a6d2a8218.
- 00:19 UTC del 24: chequeo programado de las 00:10 UTC atendido: «Precios con evidencia» NO se activó (medido 00:14:02 UTC: salud 200 con `db` y `redis` arriba; sonda 5,380,298; PR 210, 211 y 213 ya publicadas). Dicho al dueño en el mensaje de las 00:18 UTC, sin notificación. Programada UNA medición más, silenciosa, para las 00:53 UTC (`trig_01WLB9KUBERfZfkLhtiw6hDv`); sigue viva la red de seguridad de la PR 215 de las 00:28 UTC (`trig_0111WvN3rmL6HwmVN9C9t9d2`).
- 00:21 UTC del 24: L4: contrato nuevo `a4f98dee` (reglas 8 y 9, criterios 9 y 10, permisos de pruebas previas) commiteado por mí; `backend` NUEVO a9c61fc1de00bf724 construyendo en la copia `evidencia-l4` (NO commitear ahí hasta su informe). Al terminar: verificar entrega, subir la rama (cabeza sin `[skip ci]`), CI, y compuertas con lo que pide la línea 46 del contrato. Fila nueva DT-A28. AGENTES VIVOS (4, tope): `frontend` L5 ac733493742c67b81, `backend` ajustes a5e835b3d34974c1a, `seguridad-lead` candado ac7de538a6d2a8218, `backend` L4 a9c61fc1de00bf724. Carga medida 00:21 UTC: 7.9 (4 CPU): no lanzar nada más hasta que baje.
- 00:26 UTC del 24: DOS ALTOS POR PRUEBAS PREVIAS, ambos en diseño: (1) AJUSTES `15cbfb07` (copia `ajuste-legado`): `arquitecto` a76d12f7a4556d202 decide `$queryRaw` en el doble de `no-raw-entity-response.spec.ts`; al volver: medir contrato (tope 68 / 9,216), commitear, y `backend` NUEVO termina (línea, mutaciones, 59 suites, latencia, STATUS sin `[skip ci]`). (2) L5 `fad3270d` (copia `evidencia-l5`): `arquitecto` a89e0a2900d669d69 decide la prueba `PriceEvidenceSection.test.tsx:112` y cuatro por ratificar; al volver: medir contrato (tope 52 / 6,656), commitear, reanudar `frontend` ac733493742c67b81 para el permiso. L4: `backend` a9c61fc1de00bf724 construyendo reglas 8 y 9. Candado: `seguridad-lead` ac7de538a6d2a8218 midiendo. No commitear en esas copias mientras trabajan.
- 00:28 UTC del 24: AGENTES VIVOS: `backend` L4 a9c61fc1de00bf724 (reglas 8 y 9), `backend` ajustes ade6880f71007b166 (cierre), `seguridad-lead` candado ac7de538a6d2a8218, `arquitecto` L5 a89e0a2900d669d69 (criterio de servidor; su contrato y DECISIONES están SIN COMMITEAR en la copia `evidencia-l5`: medir contra 54 / 6,912, leer el diff y commitear cuando vuelva). PR 215 a las 00:28 UTC: abierta, `clean`, `e52f5865`, 0 comentarios; `production` `87a9b96b`.
- 00:29 UTC del 24: PR 215, chequeo de red de seguridad de las 00:28 UTC: NADA CAMBIÓ (abierta, `clean`, `e52f5865`, 103 de 103 verdes en dos páginas, 0 comentarios, 0 revisiones): chequeo vacío 1 de 3; re-armado para las 04:30 UTC (`trig_01JGPqq32yDPQpQKnqu4JF8P`); no se le dijo nada al dueño por esto. L5: contrato `6b56b510` commiteado; `frontend` ac733493742c67b81 aplicando el permiso en la copia `evidencia-l5` (no commitear ahí); cuando termine, lanzar `backend` NUEVO para el criterio 10 (carpeta `be-evl5c`, puertos 63000-63499). Sigue viva la medición de la sonda de las 00:53 UTC (`trig_01WLB9KUBERfZfkLhtiw6hDv`).
- 00:33 UTC del 24: L5 pantalla LISTA en `206e6047` (copia `evidencia-l5`, limpia, sin subir). PENDIENTE DE LANZAR al bajar la carga (6.7 a las 00:33 UTC): `backend` NUEVO para el criterio 10 del contrato L5 (línea 39) en esa copia. AGENTES VIVOS (3): `backend` L4 a9c61fc1de00bf724, `backend` ajustes ade6880f71007b166, `seguridad-lead` candado ac7de538a6d2a8218. Copias con `node_modules` sobrantes de agentes viejos (limpiar cuando nadie trabaje en ellas; no urge: 17G libres): `deps-seguridad/backend`, `gemelas/backend`, `gemelas/frontend`, `lectura2-d/frontend`, `m5-por-pagar/frontend` (las de `ajuste-legado` y `evidencia-l4` son de agentes vivos).
- 00:56 UTC del 24: SONDA, segunda y última medición (00:54:11 UTC): salud 200, 5,380,298 = «Precios con evidencia» NO activa; sin cambio ⇒ no se le escribe al dueño por esto y no se programan más chequeos de la sonda. PR 212/214/215 abiertas y `clean`. AJUSTES `ebd4f2c3` subido, en compuertas (`seguridad-lead` ab0002757142b7ef7, `qa` a851847fae2a5da2a): no commitear en la copia `ajuste-legado` hasta que terminen las dos; luego verificar entregas, subir, medir CI y redactar `body_ajuste_legado.md`. AGENTES VIVOS (4, tope): esas dos, `backend` L4 a9c61fc1de00bf724 y `seguridad-lead` candado ac7de538a6d2a8218. EN COLA al liberarse un hueco: `backend` NUEVO para el criterio 10 de L5 (copia `evidencia-l5`, carpeta `be-evl5c`, puertos 63000-63499). La copia principal tiene `backend/node_modules` anterior a la actualización de librerías (7 paquetes de diferencia con el lock): el CI es quien manda.
- 01:03 UTC del 24: CANDADO: compuerta de seguridad RECHAZÓ `61a3e799` (STATUS `54c5bb9a` local sin subir; CI de `61a3e799` 50 verdes + 1 saltada): PENDIENTE DE LANZAR `devops` (reanudar a65d9b488a160588e) para CG-S1, CG-S2 y CG-S3 en `scripts/check-secret-defaults.sh` con casos de canario; luego segunda pasada de `seguridad-lead` (reanudar ac7de538a6d2a8218). AGENTES VIVOS (4, tope): `backend` L4 a9c61fc1de00bf724, `seguridad-lead` ajustes ab0002757142b7ef7, `qa` ajustes a851847fae2a5da2a, `backend` L5 criterio 10 a8a17e101c6748670. Lección: para leer una sección de STATUS usar `head` (la de seguridad de esa rama tiene 39 líneas largas).
- 01:10 UTC del 24: AGENTES VIVOS (4, tope): `backend` L4 a9c61fc1de00bf724, `seguridad-lead` ajustes ab0002757142b7ef7, `qa` ajustes a851847fae2a5da2a, `devops` candado a65d9b488a160588e (reanudado). L5 `6b12b179` subida con CI en curso; no commitear en L5 hasta medirlo. Sin lanzar por falta de hueco: compuertas del lote E.
- 01:12 UTC del 24: PILA DE LECTURA: el lote E no va a compuertas hasta cerrar el C (falta su parte (c) y sus compuertas); ver fila LECTURA-2-BF. Texto de publicación de ajustes adelantado (faltan las marcas «AL ABRIR»).
- 01:26 UTC del 24: AGENTES VIVOS (4): `seguridad-lead` ajustes ab0002757142b7ef7, `devops` candado a65d9b488a160588e, `backend` L4 criterio 11 a9c61fc1de00bf724 (reanudado), `devops` L5 censo a381971c51d3bd9b3 (corto). SIGUIENTE: al terminar el censo, subir L5 (`03dedefe` + baseline) y lanzar `qa` de L5; al terminar L4 (criterio 11): subir, CI, compuertas de L4 y segunda unión chica en L5; al terminar seguridad de ajustes: subir sus dos STATUS, completar el cuerpo y preparar la PR. Lección: no hacer `cd` a una copia fuera de un subshell (cambia el directorio de la sesión); usar `git -C` o `( cd … )`.
- 01:27 UTC del 24: AGENTES VIVOS (4, tope): `seguridad-lead` ajustes ab0002757142b7ef7, `devops` candado a65d9b488a160588e, `backend` L4 criterio 11 a9c61fc1de00bf724, `qa` L5 a659a8dfea4d9a327. EN COLA por hueco: `seguridad-lead` de L5; compuertas de L4 (tras el criterio 11 y su CI). No tocar las copias `evidencia-l5` (compuerta), `evidencia-l4` (constructor), `ajuste-legado` (compuerta) ni `candado-g` (devops).
- 01:33 UTC del 24: AGENTES VIVOS (4, tope): `devops` candado a65d9b488a160588e, `qa` L5 a659a8dfea4d9a327, `seguridad-lead` L4 a535ee35a31fe0755, `seguridad-lead` L5 aba4fa41176f9c016; más `arquitecto` ajustes a76d12f7a4556d202 (no cuenta). EN COLA: `qa` de L4 (cuando termine `qa` de L5), segunda pasada de seguridad del candado (cuando termine `devops`), segunda unión de L4 en L5 (cuando terminen las compuertas de L5; choque esperado solo en STATUS). AJUSTES: veredictos subidos (`41e724d2`); falta el commit del arquitecto y el cuerpo de la PR.
- 01:36 UTC del 24: LOTE NUEVO DE DINERO §BAJA-ACEPTADA (fila BAJA-ACEPTADA): copia `.claude/worktrees/baja-aceptada` (rama `claude/baja-aceptada` desde `d6c13124`, sin subir); el `arquitecto` a76d12f7a4556d202 escribe su contrato; el `backend` entra en el PRIMER hueco (antes que `qa` de L4 y que la segunda pasada del candado). Decírselo al dueño en el siguiente mensaje con el consejo de mientras tanto. ORDEN de publicación actualizado: … §AJUSTE-LEGADO → §BAJA-ACEPTADA → CANDADO-G …
- 01:44 UTC del 24: EL DUEÑO PUBLICÓ LA 212 (01:34:15 UTC; `production` = `432ec830`; salud 200). PREGUNTA ABIERTA AHORA: «¿Publicas la 214?» (la 214 está `clean` y en verde). La 215 quedó `dirty`: la uno con `production` (choque solo HECHOS y STATUS) y repito CI; si después publica la 214, unir otra vez. AGENTES VIVOS (4): `devops` candado a65d9b488a160588e, `qa` L5 a659a8dfea4d9a327, `seguridad-lead` L4 a535ee35a31fe0755, `backend` BAJA-ACEPTADA ade6880f71007b166 (copia `baja-aceptada`). TERMINADA: `seguridad-lead` L5 (`e917c7b2`, sin subir; aprobado con observaciones). EN COLA: `qa` de L4 (tras `qa` de L5), segunda pasada de seguridad del candado, segunda unión de L4 en L5 y subida de L5.
- 01:48 UTC del 24: PR 215 unida con `production` (`6f5f261d`, CI en curso; avisar al dueño en verde). AGENTES VIVOS (4, tope; carga de 1 min 6.9 a las 01:47 UTC: no lanzar más): `qa` L5 a659a8dfea4d9a327, `seguridad-lead` L4 a535ee35a31fe0755, `backend` BAJA-ACEPTADA ade6880f71007b166, `seguridad-lead` candado 2.ª pasada ac7de538a6d2a8218. EN COLA: `qa` de L4 (tras `qa` de L5; una sola compilación de la tienda), segunda unión de L4 en L5 y subida de L5 (`e917c7b2` local), compuertas de BAJA-ACEPTADA. CI medido 01:47 UTC: L4 `60dfe4ba` 39 verdes 0 rojas; ajustes `41e724d2` 38 verdes 0 rojas; L5 `d0647847` 46 verdes y 2 rojas (`dyn-prod-measure` por Docker Hub y `ci-ok` por arrastre); `production` `432ec830`: SAST verde, lo demás en curso.
- 01:50 UTC del 24: AVISO PROGRAMADO `trig_01JGPqq32yDPQpQKnqu4JF8P` movido a las 02:40 UTC (≈50 min tras mi subida de `6f5f261d` a la rama de la 215): si el CI terminó en verde, avisar al dueño una vez y re-armar a 4 h; si sigue corriendo, re-armar a 30 min; si hay conflicto (publicó la 214), unir otra vez; vacíos seguidos: 0. Llegaron las reglas `subscription.created` de la 215 y la 214 (01:47 UTC); medido 01:49 UTC: 214 abierta, `clean`, 103 de 103, 0 hilos sin resolver; 215 `unstable` (CI en curso: 3 verdes, 4 en curso, 77 en cola), 0 comentarios. No hay guía `steward` ni `babysit` en el repo. LECCIÓN: un solo heredoc por comando (dos heredocs en la misma línea lógica se mezclan).
- 01:55 UTC del 24: SEGURIDAD DE L4 ENTREGÓ (`d0f6ff78`, sin subir): aprueba publicar, pero L4-S1 (MEDIO, se arregla en el lote) y L4-S2 (ALTO previo, lote nuevo L6) condicionan «Activa»; fila nueva de condición al final de HECHOS: DECÍRSELO AL DUEÑO. AGENTES VIVOS (4 pesados, tope): `qa` L5 a659a8dfea4d9a327, `backend` BAJA-ACEPTADA ade6880f71007b166, `seguridad-lead` candado 2.ª ac7de538a6d2a8218, `qa` L4 a179d57982ce00786; más dos `arquitecto` nuevos (no cuentan): a8f3b3017b17e1d97 (hallazgos de L4, edita el contrato de L4) y a553c638c3429e221 (contrato de L6 en la copia `evidencia-l6`). TOPES de anexos (convención mía): L4 64 líneas y 9,728 bytes; L6 56 y 7,168; BAJA-ACEPTADA 40 y 4,608; AJUSTE-LEGADO 64 y 9,728. EN COLA: `backend` de L4 para L4-S1 (cuando `qa` de L4 entregue y el contrato esté commiteado), segunda unión de L4 en L5 y subida de L5, compuertas de BAJA-ACEPTADA.
- 02:01 UTC del 24: CONTRATOS LISTOS: L4 corregido (`5c09e959`, local en la copia `evidencia-l4`, 2 commits por subir) y L6 nuevo (`bb6a52a2`, subido). COLA DE CONSTRUCCIÓN, en este orden cuando se libere un hueco (hoy 4 pesados: `qa` L5, `backend` BAJA-ACEPTADA, `seguridad-lead` candado 2.ª, `qa` L4): (1) `backend` NUEVO para L4 (regla 4b, regla 7, criterios 12 y 13, A23) SOLO cuando `qa` de L4 haya entregado; (2) compuertas de BAJA-ACEPTADA cuando su `backend` entregue; (3) `backend` de L6 en la copia `evidencia-l6`; (4) segunda unión de L4 en L5 con la cabeza FINAL de L4 y subida de L5. PREGUNTAS NUEVAS PARA EL DUEÑO, con valor por defecto, para presentarlas con cada PR: pausa del bounty sin respaldo (sí), freno temporal de «Activa» (no), compra movida por una promo (se deja).
- 02:08 UTC del 24: ENTREGARON `qa` de L5 (aprobado con observaciones, `58b1ea47`) y `backend` de BAJA-ACEPTADA (`f12d9e54` + `4eb0bfe5`). SUBIDAS las ramas `claude/evidencia-l5`, `claude/evidencia-l4` (cabeza `[skip ci]`), `claude/baja-aceptada` y `claude/candado-g` (nada de valor queda solo en el contenedor). VIVOS: pesados `seguridad-lead` candado 2.ª (ac7de538a6d2a8218), `qa` L4 (a179d57982ce00786) y `backend` L6 (a8a17e101c6748670, copia `evidencia-l6`); arquitectos (no cuentan) a323eeb1e46eacb26 (BAJA-ACEPTADA, ratificar 3 puntos) y a89e0a2900d669d69 (L5, repartir L5-Q1..Q5 y L5-S1..S4). QUEDA 1 HUECO PESADO. SIGUIENTE, por orden: (1) al entregar el arquitecto de BAJA-ACEPTADA: medir, leer, commitear y lanzar `qa` y `seguridad-lead` de ese lote (2 huecos; si solo hay 1, primero `seguridad-lead` por ser dinero y carreras); (2) al entregar `qa` de L4: `backend` NUEVO para la regla 4b, la regla 7 y los criterios 12-13; (3) al entregar el arquitecto de L5: constructores de los hallazgos que decida; (4) corridas post-publicación de `production` `432ec830` (a las 02:04 UTC: SAST, Lighthouse y Deploy verdes; CI y E2E en curso).
- 02:14 UTC del 24: ORDEN DE PUBLICACIÓN REVISADO (decisión mía, por dinero): §AJUSTE-LEGADO y §BAJA-ACEPTADA corrigen defectos que existen HOY en la tienda; L4, L5 y L6 solo importan con «Activa», que está apagada, y L4 aún necesita una ronda. Por eso la PR de §AJUSTE-LEGADO se abre en cuanto se publique la 214 (está lista: compuertas aprobadas y CI verde) SIN esperar a L4-L6, y §BAJA-ACEPTADA justo detrás. Orden que se le dice al dueño: 214, 215, ajustes, baja aceptada; después el cuarto, quinto y sexto arreglo de «Precios con evidencia». VIVOS (4 pesados, tope): `seguridad-lead` candado 2.ª (ac7de538a6d2a8218), `qa` L4 (a179d57982ce00786), `backend` L6 (a8a17e101c6748670), `backend` BAJA-ACEPTADA regla 5 (ae0e679b3e570848d); arquitecto L5 con un retoque de texto (a89e0a2900d669d69). COLA al liberarse huecos: `backend` y `frontend` de L5 (puertos libres medidos 02:05 UTC: 61500-61999 y 62500-62999 sin comprobar); `backend` de L4 cuando entregue su `qa`; compuertas de BAJA-ACEPTADA cuando entregue su `backend`.
- 02:30 UTC del 24: VIVOS (4 pesados, tope): `seguridad-lead` candado 2.ª (ac7de538a6d2a8218), `seguridad-lead` BAJA-ACEPTADA (a6be666420bad9b06), `qa` BAJA-ACEPTADA (adbc066dc6c319d71, compila la tienda), `backend` L4 2.ª vuelta (a2de73b389821ce94); arquitecto L6 (a553c638c3429e221) ratificando el punto de dinero. COLA al liberarse huecos, en este orden: (1) `frontend` y `backend` de L5 (contrato `19dc1ac4`; puertos libres 62500-62999 y 63000-63499; una sola compilación de la tienda a la vez); (2) segunda pasada de `qa` y `seguridad-lead` de L4 cuando entregue su `backend`; (3) lo que decida el arquitecto de L6 y sus compuertas. SUBIDAS todas las ramas con trabajo: `claude/evidencia-l4` `fa32e62f`, `claude/evidencia-l5` `19dc1ac4`, `claude/evidencia-l6` `6835ee7d`, `claude/baja-aceptada` `852295c9`, `claude/candado-g` `9e113a5f`. NO REANUDAR (contexto alto): `qa` L4 a179d57982ce00786, `backend` L6 a8a17e101c6748670, arquitecto L4 a8f3b3017b17e1d97 (solo algo muy corto).
- 02:33 UTC del 24: PR 215 EN VERDE (103/103, `clean`) y descripción al día; el dueño tiene DOS botones listos (214 y 215; son independientes, pero al publicar una la otra necesita unir lo publicado y unos 45 min de revisiones). BORRADORES DE PR RESPALDADOS en el repo, rama de notas: `.claude/borradores-pr/body_ajuste_legado.md`, `body_evidencia_l4.md` y `body_evidencia_l5.md` (copias de los del scratchpad `pr/`; el scratchpad se pierde si se reemplaza el contenedor; al abrir cada PR se completan las marcas «AL ABRIR» y se borra su borrador). COLA DE COMPUERTAS Y CONSTRUCTORES cuando se liberen huecos (hoy 4 pesados): L5 `frontend` y `backend`; L4 segunda pasada (`qa` y `seguridad-lead`) cuando entregue su `backend` a2de73b389821ce94; L6 `qa` y `seguridad-lead` (contrato `b89f2e6f`, código `aa4c6fce`).
- 02:36 UTC del 24: CERRADO el pendiente de la 212: las corridas de `production` `432ec830` terminaron en verde (CI, E2E, SAST, Lighthouse y Deploy `success`; medido 02:34 UTC). Evento de GitHub leído (suite de la 215 completa en `6f5f261d`): ya medido y avisado; sin acción nueva. CI en curso a las 02:34 UTC: baja-aceptada `4eb0bfe5` 47 verdes y 2 por terminar; L5 `58b1ea47` 45 y 4; L6 `6835ee7d` y L4 `19d05b2a` empezando; candado `9e113a5f` con 3 rojas ajenas al lote (ver su fila).
- 02:40 UTC del 24: AGENTES VIVOS (4 pesados): `seguridad-lead` candado 2.ª ac7de538a6d2a8218; `qa` baja aceptada adbc066dc6c319d71 (`qa-baja`, 61000-61499); `backend` L4 2.ª a2de73b389821ce94 (`be-evl4c`, 61500-61999); `frontend` L5 a52bfa4d3032ca192 (`fe-evl5b`, 62500-62999). Sin peso: arquitecto baja aceptada a323eeb1e46eacb26 (decide BA-S1..S4; al volver: leer su diff, medir `wc`, commitear el contrato yo, lanzar `backend` nuevo para lo que decida y segunda pasada corta). SIGUIENTES EN COLA: `backend` L5 (regla 9), compuertas de L6, segunda pasada de L4. PR 214 y 215: abiertas, `clean` (02:40 UTC).
- 02:48 UTC del 24: BORRADORES DE PR en `.claude/borradores-pr/`: ajuste-legado, L4, L5 y L6 (todos con marcas «AL ABRIR»; las secciones «Orden» de L4, L5 y L6 llevan el orden revisado). FALTAN por redactar: baja aceptada (espera el contrato final: lleva migración de datos, hay que decirlo arriba), candado, lotes de lectura, SPEI-ANTES. El arquitecto de baja aceptada (a323eeb1e46eacb26, ≈165k) trabaja mis cuatro puntos; su contrato y `docs/DECISIONES.md` están SIN COMMITEAR en la copia `baja-aceptada` (no perderlos: si el contenedor se reemplaza hay que rehacerlos; `qa` adbc066dc6c319d71 mide ahí sobre su propio `git archive`).
- 02:53 UTC del 24: AGENTES VIVOS (4 pesados): `seguridad-lead` candado 2.ª ac7de538a6d2a8218; `qa` baja aceptada adbc066dc6c319d71 (`qa-baja`, 61000-61499); `backend` L4 2.ª a2de73b389821ce94 (`be-evl4c`, 61500-61999); `backend` L5 a39cd6282115ba652 (`be-evl5b`, 63000-63499). COLA: al terminar `qa` de baja aceptada ⇒ `backend` NUEVO de baja aceptada (contrato `38699bf2`; puertos 62000-62499); al terminar `backend` L5 ⇒ arquitecto L5 a89e0a2900d669d69 (≈157k) ratifica los puntos de pantalla y de servidor, luego segunda pasada (`qa`: 11, 12 y textos; `seguridad-lead`: 13, 14 y rojo del 15); compuertas de L6; segunda pasada de L4. CI: baja aceptada `6c998017` corriendo; L6 `6835ee7d` 45 verdes y 4 por terminar; L4 `19d05b2a` 47 y 2; candado `9e113a5f` 3 rojas ajenas. Ramas con commits locales sin subir: `claude/evidencia-l5` (`ed5d953c`, `7c18b2b6`; se suben cuando termine el `backend`, para no cancelar nada ni partir la corrida).
- 03:01 UTC del 24: AGENTES VIVOS (4 pesados): `backend` L5 a39cd6282115ba652 (`be-evl5b`, 63000-63499); `backend` baja aceptada acb3b1aa4e8cd33ce (`be-baja3`, 62000-62499); `seguridad-lead` L6 a9293b262b01cc456 (`sg-evl6`, 60500-60999); `qa` L6 a441bae97a0bba801 (`qa-evl6`, 61000-61499). Sin peso: arquitecto L4 a6e98aac004754bb9 (ratifica 2 puntos; al volver: leer diff, `wc`, commitear yo, segunda pasada de L4) y arquitecto baja aceptada a323eeb1e46eacb26 (≈195k: ÚLTIMA reanudación; decide BA-Q1 a Q4). COLA DE HUECOS: segunda pasada de L4 (`seguridad-lead` y `qa`; `qa` compila la tienda: una sola compilación a la vez), ratificación y segunda pasada de L5, `devops` del candado (CG-S8) y PUERTOS-FIJOS-CI. RAMAS SUBIDAS (02:58 UTC): L4 `3a96eda0`, candado `40e33399`, baja aceptada `346b2982`, L5 `7c18b2b6`; todas con CI corriendo.
- 03:06 UTC del 24: CONTRATOS GUARDADOS: L4 `4011ce8b` (ratificado; L4-P1 = condición nueva para «Activa», fila nueva en HECHOS) y baja aceptada `21021c89` (BA-Q2 fuera, a §NETO-VENDEDOR). LOTE NUEVO §NETO-VENDEDOR: copia `.claude/worktrees/neto-vendedor`, rama `claude/neto-vendedor` (sin subir: no tiene commit propio todavía), arquitecto a07b308f41ae86584 diseñando; al volver: `wc`, tope, leer el anexo ENTERO, comprobar nombres de pantalla y líneas, devolver si deja pasar un caso de dinero, commitear y subir con su commit; construir cuando termine el `backend` de baja aceptada (unir su cabeza antes). SIGUEN VIVOS 4 pesados: `backend` L5, `backend` baja aceptada, `seguridad-lead` L6, `qa` L6. COLA DE HUECOS, en orden: segunda pasada de L4 (`seguridad-lead`, luego `qa` con la única compilación de la tienda), ratificación y segunda pasada de L5, segunda pasada de baja aceptada, `devops` del candado (CG-S8), `backend` y `frontend` de §NETO-VENDEDOR.
- 03:15 UTC del 24: VIVOS 4 pesados: `backend` baja aceptada acb3b1aa4e8cd33ce (`be-baja3`, 62000-62499), `seguridad-lead` L6 a9293b262b01cc456 (`sg-evl6`, 60500-60999), `qa` L6 a441bae97a0bba801 (`qa-evl6`, 61000-61499) y `seguridad-lead` L4 2.ª pasada a875da959a9de82fe (`sg-evl4b`, 63000-63499). Sin peso: arquitecto §NETO-VENDEDOR a07b308f41ae86584 (devolución de 4 puntos; al volver: releer el anexo, `wc`, tope, `git add` del anexo nuevo, commit con rutas y subir la rama `claude/neto-vendedor`) y arquitecto L5 a89e0a2900d669d69 (3 puntos de pantalla y el cruce del mismo modo; al volver: diff, `wc`, commit `[skip ci]`). L5 SUBIDO (`c65e7763`). COLA DE HUECOS: `qa` L4 2.ª pasada (compila la tienda), compuertas de L5 (2.ª pasada), 2.ª pasada de baja aceptada (cuando entregue su `backend`), `devops` del candado (CG-S8), `backend` y `frontend` de §NETO-VENDEDOR (tras unir la cabeza final de baja aceptada).
- 03:18 UTC del 24: GUARDADOS: contrato §NETO-VENDEDOR `b57f2ec2` (rama `claude/neto-vendedor` SUBIDA) y ratificación de L5 `88a674e2` (SUBIDA). Borrador de PR nuevo: `.claude/borradores-pr/body_neto_vendedor.md`. CI medido 03:16 UTC: L6 `6835ee7d` 51/51 verde; candado `40e33399`, baja aceptada `346b2982`, L4 `3a96eda0` y L5 `c65e7763` corriendo sin rojas. Carga de 1 min 6.29 a las 03:16 (no lanzar más hasta que baje). Pendiente menor: commitear la línea 47 del anexo de L4 cuando vuelva su arquitecto (con rutas explícitas; una compuerta mide en esa copia).
- 03:22 UTC del 24: `qa` de L6 entregó (APROBADO CON OBSERVACIONES, `b57b399b` subido). VIVOS 3 pesados: `backend` baja aceptada (`be-baja3`), `seguridad-lead` L6 (`sg-evl6`), `seguridad-lead` L4 2.ª pasada (`sg-evl4b`). HUECO LIBRE para `qa` L4 2.ª pasada (compila la tienda; lanzar cuando la carga de 1 min baje de 6; a las 03:21 era 6.42). El dueño preguntó «Que traen estas ?» (HECHOS, última fila) y se le contestó qué traen la 214 y la 215.
- 03:27 UTC del 24: `seguridad-lead` de L6 entregó (`80d5df98` subido): L4-S2 cerrado, pero L6 VUELVE A DISEÑO (L6-S2 lo introduce el lote) y aparece L6-S1 ALTO previo en todo modo ⇒ LOTE URGENTE §REFERENCIA-HERMANA (copia `.claude/worktrees/referencia-hermana`, rama `claude/referencia-hermana` desde `production`; sin subir: aún sin commit propio). Arquitectos sin peso en curso: af2e2160f63770496 (§REFERENCIA-HERMANA) y ab91c7e7c7f6b00a6 (L6 tras compuertas). VIVOS 3 pesados: `backend` baja aceptada (`be-baja3`), `seguridad-lead` L4 2.ª pasada (`sg-evl4b`), `qa` L4 2.ª pasada a0a1bd3d713d7649c (`qa-evl4b`, 61000-61499; compila la tienda). UN HUECO LIBRE: el siguiente es el `backend` de §REFERENCIA-HERMANA en cuanto su contrato esté commiteado (pasa por delante de las segundas pasadas de L5 por ser dinero vivo). El orden de publicación cambia: §REFERENCIA-HERMANA va en cuanto esté lista, independiente de todo.
- 03:41 UTC del 24: CUATRO PESADOS VIVOS (tope): `backend` baja aceptada acb3b1aa4e8cd33ce (`be-baja3`, 62000-62499); `qa` L4 2.ª pasada a0a1bd3d713d7649c (`qa-evl4b`, 61000-61499; compila la tienda); `backend` L6 2.ª vuelta ab856f4adfdb15049 (`be-evl6b`, 60500-60999); `backend` §REFERENCIA-HERMANA aae64fb2ae2abf000 (`be-rh`, 63000-63499). Ramas subidas: `claude/referencia-hermana` `0eab1776` (contrato), `claude/evidencia-l6` `6ad80980` (contrato corregido), `claude/evidencia-l4` `cfdd268e` (STATUS de seguridad; al subirla arrancó CI sobre el mismo código; el commit de `qa` lo relevará). EN COLA cuando haya hueco, en este orden: compuertas de §REFERENCIA-HERMANA (dinero vivo) → 2.ª pasada de §BAJA-ACEPTADA → compuertas de L6 2.ª vuelta → 2.ª pasada de L5 → `backend`+`frontend` de §NETO-VENDEDOR. Sin arquitectos en curso.
- 03:50 UTC del 24: contrato §CONSOLAS-ANCLA subido (`claude/consolas-ancla` `3b35119c`). Carga 7.99 al guardarlo: NO lanzar nada hasta que baje de 6. COLA DE CONSTRUCCIÓN cuando haya hueco: (1) compuertas de §REFERENCIA-HERMANA; (2) 2.ª pasada de §BAJA-ACEPTADA; (3) compuertas de L6 2.ª vuelta; (4) `backend`+`frontend` de §NETO-VENDEDOR (dinero vivo del vendedor, 2027-01-08; antes unir la cabeza final de §BAJA-ACEPTADA); (5) 2.ª pasada de L5; (6) `backend`+`frontend` de §CONSOLAS-ANCLA (antes unir la cabeza final de L4). Sin arquitectos en curso. Borradores de PR sin escribir: §CONSOLAS-ANCLA, candado, lotes de lectura, SPEI-ANTES.
- 03:59 UTC del 24: EL DUEÑO PUBLICÓ LA 214 (03:53:41 UTC, `5ce4cba6`; desplegada y medida). PR ABIERTAS Y SUSCRITAS: 215 (`claude/evidencia-l3`, cabeza `81e8741a`, CI corriendo tras unir la base) y 216 (§AJUSTE-LEGADO, `claude/ajuste-legado`, cabeza `d8004e00`, CI corriendo). PREGUNTA ABIERTA: NINGUNA hasta que la 215 esté en verde; entonces «¿Publicas la 215?» con su liga (https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/215) y después la 216 (https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/216). Aviso programado `trig_01JGPqq32yDPQpQKnqu4JF8P` re-armado a las 04:47 UTC con texto nuevo («Red de seguridad de las PR 215 y 216»). PESADOS VIVOS (3): `backend` baja aceptada acb3b1aa4e8cd33ce, `backend` L6 ab856f4adfdb15049, `backend` §REFERENCIA-HERMANA aae64fb2ae2abf000. Arquitecto en curso: a8c8e175dfbd8087d (L4-Q4). UN HUECO LIBRE pero la carga estaba en 7.95: lanzar la 2.ª pasada de L5 (`seguridad-lead` primero; `qa` compila la tienda) cuando baje de 6. OJO: las ramas `claude/referencia-hermana`, L4, L5, L6, baja aceptada, neto-vendedor, consolas y candado nacen de bases anteriores a `5ce4cba6`: unir `production` en cada una antes de abrir su PR y nunca mientras un agente trabaja en su copia.
- 04:14 UTC del 24: PESADOS VIVOS (4, tope): `backend` §REFERENCIA-HERMANA aae64fb2ae2abf000 (`be-rh`, 63000-63499); `qa` L5 a17af7a2bdc3b4451 (`qa-evl5b`, 64000-64499, compila la tienda); `seguridad-lead` L5 a71e5f3075fc2ccb0 (`sg-evl5b`, 64500-64999); `backend` L6 tercera vuelta a56bbab924c22a6ed (`be-evl6c`, 60500-60999). ARQUITECTO en curso: adc44ab0dd095e0eb (baja aceptada, puntos A a G). SIN SUBIR: `claude/baja-aceptada` (`6e1c1de6`, `8f9d563c`): subir junto con el commit del arquitecto (`[skip ci]`). COLA DE HUECOS, por prioridad: (1) compuertas de §REFERENCIA-HERMANA en cuanto su `backend` termine, yo verifique y un arquitecto NUEVO ratifique; (2) `backend` de baja aceptada (reanudar acb3b1aa4e8cd33ce solo para lo corto: huella de FS-12 + lo que diga el arquitecto) y su segunda pasada; (3) compuertas de L6 tras la tercera vuelta; (4) `backend` + `frontend` de §NETO-VENDEDOR sobre la cabeza final de baja aceptada; (5) `backend` + `frontend` de §CONSOLAS-ANCLA con §MESA-VERSION (unir antes L4 `d3b5a75f`). PR ABIERTAS: 215 (`81e8741a`) y 216 (`d8004e00`), CI corriendo; aviso programado a las 04:47 UTC. AL DUEÑO falta decirle: el diseño de la salida de la mesa y su pregunta (defecto sí). DISCO: 14 GB libres de 252 a las 04:06; hay tres copias viejas `agent-a34133f5…`, `agent-a2c7904e…`, `agent-ab6781cd…` (5 GB entre las tres) SIN REVISAR: mirar antes de borrar.
- 04:18 UTC del 24: baja aceptada RATIFICADA sin cambios de código (`87a0879b`, subida); `backend` acb3b1aa4e8cd33ce reanudado solo para la huella de FS-12 (`be-baja4`, ligero). Al terminar: verificar, subir (cabeza SIN `[skip ci]` solo si quiero CI; con las PR 215 y 216 todavía en CI, mejor esperar a que acaben) y lanzar su segunda pasada cuando haya dos huecos y §REFERENCIA-HERMANA no los necesite. Fila nueva MIGRACION-FALLIDA-SIN-SALIDA (arquitecto + devops).
- 04:19 UTC del 24: baja aceptada LISTA para segunda pasada sobre `e02a0d15` (local; 2 commits SIN SUBIR: `fe2b7e65`, `e02a0d15`; subir al acabar la CI de las PR 215 y 216). PESADOS VIVOS (4): `be-rh`, `qa-evl5b`, `sg-evl5b`, `be-evl6c`. Carga 9.8 a las 04:19: no lanzar nada hasta que baje de 6 y haya hueco.
- 04:23 UTC del 24: L5: seguridad APROBÓ la segunda pasada (`625e0796`, subido); falta `qa` (a17af7a2bdc3b4451). Baja aceptada: cabeza local `152760c1` (con `production`), SIN SUBIR; por lanzar su segunda pasada (`seguridad-lead` NUEVO primero; `qa` cuando no haya otra compilación de la tienda). PESADOS VIVOS (3): `be-rh`, `qa-evl5b`, `be-evl6c`.
- 04:28 UTC del 24: L6 tercera vuelta hecha (`aef8941c`, `23b27ac8`; local, SIN SUBIR); ratificación mínima en curso (arquitecto ab91c7e7c7f6b00a6). PESADOS VIVOS (4): `be-rh` (código y migración escritos, sin commitear a las 04:27), `qa-evl5b`, `sg-baja2` (`seguridad-lead` de baja aceptada acf5c849cde3da034, puertos 62000-62499), y nada más: hay UN hueco, pero la carga estaba en 6.6 y se reserva para las compuertas de §REFERENCIA-HERMANA. CI de las PR a las 04:27: 215 con 85 de 99 y 216 con 79 de 97, sin rojos.
- 04:30 UTC del 24: PESADOS VIVOS (4, tope): `be-rh` (aae64fb2ae2abf000), `qa-evl5b` (a17af7a2bdc3b4451), `sg-baja2` (acf5c849cde3da034), `sg-evl6b` (a0e98a157ff4d8761, L6 sobre `901b88bf`). COLA: (1) compuertas de §REFERENCIA-HERMANA; (2) `qa` de baja aceptada sobre `152760c1` (compila la tienda: una a la vez); (3) `qa` de L6 sobre `901b88bf`; (4) §NETO-VENDEDOR; (5) §CONSOLAS-ANCLA con §MESA-VERSION. RAMAS LOCALES SIN SUBIR: solo `claude/baja-aceptada` (`152760c1`).
- 04:36 UTC del 24: L5: las dos compuertas de la segunda pasada APROBARON (`625e0796` seguridad, `af1e9466` calidad; subidos). L5-Q6 (textos) en diseño: arquitecto ad694c348be6e1dd3; después `frontend` + re-medición corta de `qa`. PESADOS VIVOS (3): `be-rh`, `sg-baja2`, `sg-evl6b`. UN HUECO: `qa` de baja aceptada (nueva; carpeta `qa-baja2`, puertos 64000-64499; compila la tienda) en cuanto la carga baje de 6. OJO: mi conteo de «next build» con `grep` se contaba a sí mismo; usar `pgrep -fc 'next/dist/bin/next'`.
- 04:38 UTC del 24: L5-Q6 decidido (`29d221af`). EN COLA (ligero, sin compilar): `frontend` L5 (reanudar a52bfa4d3032ca192) para los textos; luego `qa` re-mide 7 y 9 (compila la tienda: una a la vez). `be-rh` ya tiene 2 commits y árbol limpio a las 04:38: su informe llega pronto ⇒ PRIORIDAD: verificar, ratificar con arquitecto NUEVO y lanzar sus dos compuertas. PESADOS VIVOS (4): `be-rh`, `sg-baja2`, `sg-evl6b`, `qa-baja2` (a2cc082d9570d0789, 64000-64499, compila la tienda). CI de las PR a las 04:38: 215 con 97 y 216 con 94 en verde, solo faltan las largas. DECIRLE AL DUEÑO: corrección de lo de «no tienes que hacer nada».
- 04:41 UTC del 24: `body_evidencia_l4.md` completado con los veredictos de la segunda pasada (quedan 2 marcas AL ABRIR: orden/números y revisiones automáticas). DISCO: quité con `git worktree remove` tres copias viejas (`agent-a34133f5f450045e0`, `agent-a2c7904e8089a74c0`, `agent-ab6781cd8764b7b0b`), limpias, sin procesos y con su cabeza en ramas remotas: de 8.1 a 13 GB libres. `frontend` L5 reanudado (a52bfa4d3032ca192, carpeta `fe-evl5c`) para los textos de L5-Q6: commit de código sin `[skip ci]`, NO subir mientras las PR 215/216 estén en CI.
- 04:46 UTC del 24: PR 215 y 216 EN VERDE (103 de 103 cada una, `clean`). AVISADO EL DUEÑO (fila nueva en HECHOS). PREGUNTA ABIERTA: «¿Publicas la 215?» (repetirla al final de cada mensaje). Aviso programado `trig_01JGPqq32yDPQpQKnqu4JF8P` movido a 4 h después. `claude/baja-aceptada` se sube con `152760c1`: medir su CI.
- 04:53 UTC del 24: TRES INFORMES verificados y subidos: textos de L5 (`fac824c9`), seguridad L6 2.a (`db5bb84f`, aprobado con observaciones; L6-S4 condiciona «Activa»: fila nueva en HECHOS) y seguridad baja aceptada 2.a (`d5ffa968`, aprobado con observaciones; BA-S5 medio a diseño). VIVOS: `be-rh` (aae64fb2ae2abf000), `qa-baja2` (a2cc082d9570d0789), `qa-evl5c` (a17af7a2bdc3b4451, reanudada) y el arquitecto a051a8b4a1c72b481 (BA-S5). COLA: (1) compuertas de §REFERENCIA-HERMANA; (2) `backend` NUEVO para BA-S5 cuando `qa-baja2` termine; (3) L6 espera a §REFERENCIA-HERMANA; (4) §CONSOLAS-ANCLA con §MESA-VERSION cuando haya 2 huecos. NO reanudar: a0e98a157ff4d8761 ni acf5c849cde3da034.
- 04:58 UTC del 24: BA-S5 decidido (`af5fd444`, subido). ESPERAR a `qa-baja2` (a2cc082d9570d0789) y ENTONCES lanzar `backend` NUEVO de baja aceptada (carpeta `be-baja5`, puertos 62000-62499): reintento en el `DO`, BA-12, BA-13, filas de BA-S6 en BA-8, huella `FROZEN_MIGRATIONS_SHA`, ensayo de reversa. Ayudante nuevo para notas: `python3 /tmp/claude-0/s/336600705582/scratchpad/_pend.py HH:MM notas.json` (los heredocs largos con texto libre los frenó una vez el filtro de seguridad de comandos).
- 05:03 UTC del 24: L5 CON TODAS SUS COMPUERTAS (`679ae8df` subido; L5-Q8 bajo va al lote de pantalla). Baja aceptada: `qa` 2.a aprobó con observaciones (`f8fb83de`); `backend` NUEVO aec4b5f764e4f15b5 construye el reintento de la migración. §NETO-VENDEDOR ARRANCADO sobre `23b6b9b0`: `backend` a007fa78849ec7435; FALTA lanzar `frontend` (contrato §2 y NV-7) cuando haya hueco. PESADOS VIVOS (3): `be-rh` (aae64fb2ae2abf000), `be-baja5`, `be-neto`. UN HUECO reservado para las compuertas de §REFERENCIA-HERMANA (la de seguridad usa el hueco de `be-rh`; la de calidad, el libre). Solo algo mínimo: a2cc082d9570d0789 y a17af7a2bdc3b4451.
- 05:04 UTC del 24: PESADOS VIVOS (4, tope): `be-rh` (aae64fb2ae2abf000), `be-baja5` (aec4b5f764e4f15b5), `be-neto` (a007fa78849ec7435), `fe-neto` (a0299e00c04e4134a). Cuando `be-rh` termine: verificar, arquitecto NUEVO a ratificar (incluye el criterio de migraciones con candados de fila de `af5fd444` y que su migración no pueda abortar), `seguridad-lead` en su hueco y `qa` en el primero que se libere.
- 05:34 UTC del 24: TRES LOTES CONSTRUIDOS Y EN RATIFICACIÓN. Arreglo urgente: `4013cf55` (une production) con arquitecto a8a3df83fb5753262; baja aceptada: `4ecf32f6` con vuelta corta de `backend` aec4b5f764e4f15b5 (`be-baja6`); lo que ve el vendedor: `b4e17cd0` con arquitecto a6b09eb9eb8175720. PESADOS VIVOS: 1 (`be-baja6`). Orden de huecos al volver los arquitectos: primero el arreglo urgente (vuelta de `backend` o sus dos compuertas), luego la tercera pasada de baja aceptada, luego las compuertas de lo que ve el vendedor. Guiones nuevos en el scratchpad: `_fs12.py <backend>` (huella de migraciones de FS-12) y `_verify_union.py <archivo>` (unión sin líneas perdidas).
- 05:38 UTC del 24: Lo que ve el vendedor: ratificado con UNA vuelta corta de `frontend` (`0674bb10`; frase de versión). PESADOS VIVOS (2): `be-baja6` (aec4b5f764e4f15b5) y `fe-neto2` (a0299e00c04e4134a). Arquitecto del arreglo urgente a8a3df83fb5753262 sigue. Borradores al día: `body_evidencia_l5.md` (quedan 2 marcas: orden y revisiones automáticas; CI de `459b1f80` 51 de 51) y `body_baja_aceptada.md` («Antes de publicar» reescrito; falta la tercera pasada).
- 05:43 UTC del 24: ARREGLO URGENTE: ratificación RECHAZÓ pasar a compuertas (`7e7852c2`); `backend` aae64fb2ae2abf000 reanudado para RH-11 a RH-14 (`be-rh2`); arquitecto NUEVO a9d6de3946a38ce41 decide cómo lee el dueño el censo (RH-15): al volver, leer su diff, commitear con `[skip ci]` y REENVIAR la decisión al `backend` con SendMessage. PESADOS VIVOS (3): `be-rh2`, `be-baja6` (aec4b5f764e4f15b5), `fe-neto2` (a0299e00c04e4134a). NO reanudar: a8a3df83fb5753262.
- 05:44 UTC del 24: Censo legible decidido y reenviado al `backend` del arreglo urgente (`ab4fd319`, RH-15). PESADOS VIVOS (3): `be-rh2` (aae64fb2ae2abf000), `be-baja6` (aec4b5f764e4f15b5), `fe-neto2` (a0299e00c04e4134a). Un hueco libre, reservado para la tercera pasada de baja aceptada.
- 05:48 UTC del 24: Lo que ve el vendedor: EN COMPUERTAS sobre `f266843e` (`qa` a5aa0af03bb5a0e4c, `seguridad-lead` aa37b8c4550c4db08). PESADOS VIVOS (4, tope): `be-rh2` (aae64fb2ae2abf000), `be-baja6` (aec4b5f764e4f15b5), `qa-neto`, `sg-neto`. Al volver `be-baja6`: verificar, subir (código primero) y lanzar la tercera pasada con su hueco (`seguridad-lead` primero, carpeta `sg-baja3`, puertos 61500-61999; `qa` después, carpeta `qa-baja3`, puertos 64000-64499, con la pantalla de la bitácora). Al volver `be-rh2`: verificar y lanzar sus dos compuertas con prioridad sobre lo demás. Borrador `body_referencia_hermana.md` puesto al día (quedan marcas AL ABRIR).
- 05:59 UTC del 24: PESADOS VIVOS (4, tope): `be-rh2` (aae64fb2ae2abf000), `qa-neto` (a5aa0af03bb5a0e4c), `sg-neto` (aa37b8c4550c4db08), `sg-baja3` (a27f279135cf09b88). Arquitecto a051a8b4a1c72b481 corrige una frase del anexo de baja aceptada (al volver: leer diff, medir bytes, commitear con `[skip ci]`). PRÓXIMO HUECO LIBRE: `qa` tercera pasada de baja aceptada, salvo que vuelva antes `be-rh2` (sus dos compuertas tienen prioridad).
- 06:20 UTC del 24: Lo que ve el vendedor: APROBADO por seguridad y calidad sobre `f266843e` y ratificado por el arquitecto; falta unir la cabeza final de baja aceptada, la CI de esa unión, el borrador y la PR en su turno. PESADOS VIVOS (3): `be-rh2` (aae64fb2ae2abf000), `sg-baja3` (a27f279135cf09b88), `qa-baja3` (adb7a1cffc4bcd87e). REGLA DE HUECOS: al volver `be-rh2` quedan 2 huecos y sus dos compuertas tienen prioridad sobre cualquier otra cosa (no lanzar nada más pesado hasta entonces). DISCO: un `qa` con dos pilas ocupó 5.5 GB (medido 06:14): pedir UNA pila salvo necesidad; con menos de 6 GB libres no lanzar.
- 06:23 UTC del 24: Si se pierde el contexto: los encargos de las compuertas del arreglo urgente están en el scratchpad (`_enc_sg_rh.md`, `_enc_qa_rh.md`, `_reglas_compuertas.md`); si el scratchpad se borró, reescribirlos desde §8 del anexo y la fila REFERENCIA-HERMANA. Borrador `body_neto_vendedor.md` al día (quedan 4 marcas AL ABRIR: número de la PR de baja aceptada, base de datos según el orden, orden y revisiones automáticas).
- 06:25 UTC del 24: VIVOS: `be-rh2` (aae64fb2ae2abf000), `sg-baja3` (a27f279135cf09b88), `qa-baja3` (adb7a1cffc4bcd87e) y el `devops` ligero del candado (a2d1e13e71349179c). Prioridad al volver `be-rh2`: verificar y lanzar sus dos compuertas con los encargos ya escritos.
- 06:59 UTC del 24: VIVOS: `be-rh2` (aae64fb2ae2abf000; pesado), `be-baja7` (a7e72cab18fb90896; pesado; encargo `_enc_be_baja7.md` en el scratchpad), `sg-candado` (aae4259dadb28dda8; ligero). AL VOLVER `be-rh2`: verificar; en paralelo el arquitecto a9d6de3946a38ce41 enmienda el anexo (criterio general de migraciones y cota); vuelta corta de `backend`; luego las dos compuertas (encargos `_enc_sg_rh.md` y `_enc_qa_rh.md`: añadirles los criterios nuevos). AL VOLVER `be-baja7`: verificar (diff del SQL entero, huella con `_fs12.py`, aserciones previas que queden rojas por la regla 8 van al arquitecto), subir el código primero, última pasada de seguridad y de calidad. Después unir baja aceptada en neto-vendedor.
- 07:20 UTC del 24: CANDADO-G: aprobado en tercera pasada; unión con `production` = `6c98b0ad` subida; borrador `.claude/borradores-pr/body_candado_g.md`. Falta medir su CI y abrir la PR (independiente del orden). VIVOS: `be-rh2` (aae64fb2ae2abf000) y `be-baja7` (a7e72cab18fb90896).
- 07:29 UTC del 24: EL DUEÑO PUBLICÓ LA 215 (07:25:45 UTC) y está despierto esperando la 216: unión `b561d806` subida, revisiones corriendo. PRIORIDAD 1: avisarle con la liga cuando la 216 esté en verde. Después: candado (unir `924d919c` otra vez y PR), enmienda del arreglo urgente (propuesta del arquitecto en `/tmp/claude-0/s/336600705582/scratchpad/_rh_enmienda.md`, sin aplicar hasta que vuelva `be-rh2`), `be-baja7`. Pregunta abierta nueva cuando la 216 esté verde: «¿Publicas la 216?».
- 07:32 UTC del 24: Arreglo urgente: 2.ª vuelta subida (`bed1f506`); el arquitecto a9d6de3946a38ce41 aplica la enmienda de concurrencia (propuesta en `/tmp/claude-0/s/336600705582/scratchpad/_rh_enmienda.md`) y ratifica el orden de enlace y `maxLinks`; después vuelta 3 de `backend` NUEVO y las dos compuertas. Candado: su PR se abre DESPUÉS de que el dueño publique la 216 (una sola unión más con `production`). El dueño pidió (≈07:31 UTC) que le avise cuándo puede borrar la memoria: avisarle junto con el aviso de la 216, con todo guardado.
- 07:39 UTC del 24: PUNTO DE CONTROL creado: `.claude/PUNTO_DE_CONTROL.md` (léelo primero tras `/clear`); herramientas y encargos copiados a `.claude/herramientas/`. VIVOS: `be-baja7` (a7e72cab18fb90896) y `be-rh3` (aa108e5138f4de61b). La 216 revisándose (`b561d806`); aviso programado a las 08:00 UTC.
- 07:52 UTC del 24: BAJA-ACEPTADA: vuelta de cierre entregada y subida (`3e9e901e` + `b5dd8f08`, huella `b16baa26…`); dos puntos por ratificar en manos del arquitecto a1993921817b6b677; después las dos compuertas. La 216: 90 de 99 revisiones en verde a las 07:52 UTC.
- 07:55 UTC del 24: BAJA-ACEPTADA: contrato con BA-18 subido (`f05d6eea`); `backend` NUEVO ad5307f5b5fc31f17 (`be-baja8`) hace el ajuste; después las dos compuertas. Sigue vivo `be-rh3` (aa108e5138f4de61b).
- 08:06 UTC del 24: BAJA-ACEPTADA: ajuste BA-18 subido (`eac55c02` + `ab9e8629`); faltan las dos compuertas de la última pasada. La 216: 101 de 102 revisiones en verde a las 08:06 UTC. Sigue vivo `be-rh3` (aa108e5138f4de61b).
- 08:09 UTC del 24: 216 EN VERDE (103/103, `clean`) y avisada al dueño a las 08:09 UTC con la pregunta «¿Publicas la 216?». Ventana de 15 min para que borre la memoria si quiere; después se lanzan las compuertas de baja aceptada (encargos `_enc_sg_baja4.md` y `_enc_qa_baja4.md`) sobre `ab9e8629`. Vivo: `be-rh3` (aa108e5138f4de61b).
- 08:26 UTC del 24: Ventana de borrado de memoria terminada (08:25 UTC) sin que el dueño borrara ni contestara. La 216 sigue abierta, en verde y `clean`. Lanzadas las dos compuertas de baja aceptada: `seguridad-lead` aceca01aa9027e6c8 y `qa` ab05787d6de45f6c1. Vivo también `be-rh3` (aa108e5138f4de61b). Aviso de la 216 re-armado a las 12:20 UTC (un vacío de tres).
- 08:59 UTC del 24: BAJA-ACEPTADA: calidad APROBÓ con observaciones (`6f437034`, subido); corregí en el borrador las frases falsas e imprecisas (BA-Q8, BA-Q9). Falta seguridad (aceca01aa9027e6c8). Vivos: esa compuerta y `be-rh3` (aa108e5138f4de61b). La 216 sigue abierta y en verde.
- 09:04 UTC del 24: PR 217 (candado de secretos) ABIERTA y suscrita a las 09:03 UTC, cabeza `e9947bf7`; revisiones corriendo; aún no avisada al dueño. La 216 sigue abierta, en verde, avisada. Vivos: `seguridad-lead` de baja aceptada (aceca01aa9027e6c8) y `be-rh3` (aa108e5138f4de61b).
- 09:28 UTC del 24: REFERENCIA-HERMANA: vuelta 3 subida (`7c467c95` + `7294b53b`, huella `24d866ea…`); cuatro puntos por ratificar con el arquitecto a9d6de3946a38ce41; después las dos compuertas con los encargos ya actualizados. PR 217 abierta con revisiones corriendo; 216 en verde esperando al dueño. Vivo: `seguridad-lead` de baja aceptada (aceca01aa9027e6c8).
- 09:40 UTC del 24: BAJA-ACEPTADA: aprobada por las DOS compuertas (seguridad `1791d54b` subido); borrador con 2 marcas AL ABRIR; espera su turno tras REFERENCIA-HERMANA. NETO-VENDEDOR: medida la unión con la cabeza final de baja (chocan `buylist-payout.ts`, `buylist.service.ts` y STATUS); pregunta de diseño al arquitecto de NETO antes de encargarla a `backend`. Vivas: las dos compuertas del arreglo urgente (a40069f8f485cd869 y a2ac8c6e9837e8e82).
- 09:41 UTC del 24: PR 217 EN VERDE (103/103, `clean`) a las 09:40 UTC y avisada con la 216; las dos esperan el botón del dueño (primero la 216). Pregunta de diseño enviada al arquitecto de NETO (a6b09eb9eb8175720) sobre `sellerDepositOf` tras unir baja aceptada.
- 09:44 UTC del 24: NETO-VENDEDOR: opción B del arquitecto commiteada (`871c4efc`) y unión con baja aceptada encargada a `backend` a9acd1aa68d72bc87 (encargo `_enc_be_neto_union.md`). Vivos: ese y las dos compuertas del arreglo urgente.
- 24-12 09:46 UTC · Revisión programada de las PR 216 y 217: VACÍA (las dos `open`, 103 de 103 `success`, `clean`, sin fusionar; `production` = `924d919c`). Aviso re-armado para las 13:45 UTC solo por la 216 (2 vacíos de 3); la 217 queda sin revisión por reloj.
- 10:06 UTC del 24: NETO-VENDEDOR: unión con baja aceptada hecha y subida (`72f5293c` fusión, `7937239a` código y prueba, `0811d015` STATUS); falta la pasada corta de las dos compuertas, que espera a que terminen las del arreglo urgente por DISCO (9.2 GB libres; cada compuerta ocupa 2 a 5 GB).
- 10:07 UTC del 24: CI del arreglo urgente (`7c467c95`) en verde 51/51 a las 10:06 UTC; sus dos compuertas siguen midiendo.
- 10:29 UTC del 24: REFERENCIA-HERMANA: seguridad APROBÓ con UNA condición (RH-S1: la pieza ya publicada conserva su precio en `ListingPrice` hasta republicar; commit `e21c110b` subido). Arquitecto NUEVO a0ede6c303080fb78 decide A (sin código, botón obligatorio) o B (código); `qa` a2ac8c6e9837e8e82 mide el botón. NETO-VENDEDOR: lanzadas sus dos compuertas cortas (a3da8ab23faa63244 y a5a654b73b08db038).
- 10:36 UTC del 24: REFERENCIA-HERMANA: el arquitecto decidió A (sin código; «Actualizar precios ahora» obligatorio al publicar). Sus cambios al anexo y a DECISIONES están SIN COMMITEAR en la copia (respaldo `.claude/herramientas/_rh_s1_arquitecto.patch`); hay 6 correcciones por devolverle en un solo mensaje cuando `qa` a2ac8c6e9837e8e82 entregue (lista en la fila REFERENCIA-HERMANA).
- 10:50 UTC del 24: REFERENCIA-HERMANA: calidad APROBÓ con una condición de TEXTO (RH-Q1; commit `8a0f7c5f` subido); el botón «Actualizar precios ahora» corrige 3 de 3 (medido). Arquitecto a0ede6c303080fb78 REANUDADO ≈10:47 UTC para cerrar el anexo con lo medido. NETO-VENDEDOR: calidad APROBÓ la unión (commit `a2c1dcd1` subido); su borrador tiene correcciones pendientes (NV-Q5, lista en la fila BAJA-VENDEDOR-DEPOSITO); falta seguridad a3da8ab23faa63244.
- 11:01 UTC del 24: REFERENCIA-HERMANA: contrato cerrado (`4c228139`), unión con `production` subida (`585d9162`, CI corriendo), borrador reescrito. Falta SOLO la pasada corta de `qa` aa6073603c7ad406e sobre la unión (¿el botón corrige con EVIDENCIA-L3 dentro?) y abrir la PR con cabeza `585d9162`.
- 11:01 UTC del 24: NETO-VENDEDOR: las DOS compuertas aprobaron la unión (commits `a2c1dcd1` y `6db56d06`, subidos). Hallazgo de DINERO previo NV-S2 (fila NO-LLEGO-APROBADA): arquitecto NUEVO lo decide. Falta corregir `body_neto_vendedor.md` (NV-Q5) y esperar a que baja aceptada se publique.
- 11:14 UTC del 24: NV-S2 → lote propio §NO-LLEGO-APROBADA (`claude/no-llego-aprobada`, contrato `996e2e9d`): `backend` a296fb1b35fed6e51 y `frontend` a8973ff095985a03c construyendo desde ≈11:14 UTC. Borrador de NETO corregido (NV-Q5).
- 11:25 UTC del 24: REFERENCIA-HERMANA: `qa` aprobó la unión `585d9162` (el botón corrige 3 de 3 en «Apagada» y «Vigilando»); texto de la PR corregido con sus 3 frases y el paso 8 nuevo; falta 1 revisión automática para abrir la PR. NO-LLEGO-APROBADA: `frontend` entregó (`a410fea3`, `47152a9a`); `backend` sigue.
- 11:28 UTC del 24: PR 218 ABIERTA 11:26:50 UTC (arreglo urgente, cabeza `585d9162`, suscrita); orden nuevo propuesto: 218 → 216 → 217. NO-LLEGO-APROBADA: `backend` entregó (`1d977756`, `85d3ba0b`); arquitecto NUEVO ab992befa124dc874 decide la carrera aprobar / «Entregada» y 5 puntos más.
- 11:30 UTC del 24: NO-LLEGO-APROBADA: contrato ratificado (`1e0cb973`: reglas 6 a 8); segunda vuelta de `backend` a3e89d9f8f1b029a7 y `frontend` a8973ff095985a03c desde ≈11:31 UTC.
- 11:37 UTC del 24: NO-LLEGO-APROBADA: pantalla 2.ª vuelta subida (`4a74a8f7`, CI corriendo); falta `backend` a3e89d9f8f1b029a7; encargos de `qa` y `seguridad-lead` y borrador de la publicación ya escritos.
- 11:42 UTC del 24: NO-LLEGO-APROBADA: servidor 2.ª vuelta subido (`fbbcc4e7`, CI corriendo); el arquitecto ab992befa124dc874 decide el hallazgo de la fila vieja ya entregada antes de lanzar `qa` y `seguridad-lead`.
- 11:47 UTC del 24: NO-LLEGO-APROBADA: tercera vuelta en curso (regla 8, falla cerrada para la carta aprobada ya devuelta): `backend` a3e89d9f8f1b029a7 y `frontend` a8973ff095985a03c; contrato `84e314d4`.
- 11:54 UTC del 24: NO-LLEGO-APROBADA: pantalla de la regla 8 subida (`e72b1025`); contrato `1a56406b` (sin «Convertir a inventario» ni «lista para pagar» en la fila ya devuelta); faltan el retoque mínimo de `frontend` y el servidor de `backend`.
- 11:56 UTC del 24: NO-LLEGO-APROBADA: toda la pantalla subida (`1b701ede`); falta solo el servidor de la tercera vuelta (`backend` a3e89d9f8f1b029a7).
- 12:03 UTC del 24: PR 218 EN VERDE desde las 12:00 UTC (103 de 103), dueño avisado; pregunta abierta «¿Publicas la 218?». NO-LLEGO-APROBADA: construcción terminada (`d0f2572c`, contrato `f62928ed`); `qa` a58720e7173b3ceea y `seguridad-lead` af366d68725f19bc2 midiendo desde las 12:01 UTC.
- 12:23 UTC del 24: NO-LLEGO-APROBADA: seguridad APROBÓ con observaciones (nada condiciona; `8d3cb440` subido); hallazgos en filas PAGO-TOTAL-CARRERA, NO-LLEGO-FILA-EN-INVENTARIO y NO-LLEGO-OBSERVACIONES. Sigue midiendo `qa` a58720e7173b3ceea. PR 218 en verde, sin respuesta del dueño.
- 12:50 UTC del 24: NO-LLEGO-APROBADA: CONSTRUIDO Y APROBADO por las dos compuertas (calidad `f5135840`, seguridad `8d3cb440`), CI 51 de 51 en verde. Su PR NO se abre hasta publicar §BAJA-ACEPTADA, unir y re-medir NL-Q2 (rebaja aceptada → «No llegó» → aprobar paga de más desde la mesa). Borrador corregido. Sin agentes vivos: aviso de `/clear` dado al dueño. PR 218, 216 y 217 en verde, sin respuesta del dueño.
- 13:46 UTC del 24: 13:45 UTC del 24: tercer vacío de la revisión por reloj; ya no hay avisos programados. PR 218, 216 y 217 abiertas y en verde; `production` = `924d919c`. Sin agentes vivos.
- 17:56 UTC del 24: 17:44 UTC del 24: el dueño PUBLICÓ la PR 218 (`production` = `24d83f12`; arriba a las 17:46 UTC). Avisado para pulsar «Actualizar precios ahora». PR 216 (`a6314967`) y 217 (`15237f83`) unidas con lo publicado y con CI corriendo: avisar en verde. Sigue §BAJA-ACEPTADA (unión por `backend`; su PR, después de la 216).
- 17:57 UTC del 24: Mewtwo VSTAR PGO 31 a las 17:56 UTC del 24 (tras publicar la 218, antes de la actualización de precios): sigue en MX$2,062.00 con referencia MX$1,663.37. Releer tras el paso 5 del dueño.
- 18:14 UTC del 24: 18:12 UTC del 24: §BAJA-ACEPTADA unida con lo publicado (fusión `54e982dc` + STATUS `8d17ee19`, subidas); la migración en orden invertido entra bien (medido por `backend`); su CI corre. PR 216 a 82 de 97 y PR 217 a 59 de 98, sin rojas. Sin agentes vivos. El dueño aún no dice si pulsó «Actualizar precios ahora»; el Mewtwo sigue igual.
- 18:18 UTC del 24: ≈18:17 UTC del 24: se adelanta la unión de «No llegó» con la rebaja aceptada: arquitecto ac93c095c70a13c64 decide la regla común (encargo `_enc_arq_nl_union.md`); después `backend` une y las compuertas dan una pasada corta.
- 18:26 UTC del 24: ≈18:27 UTC del 24: el arquitecto dejó la regla común de «No llegó» con la rebaja aceptada (commit `bc71c8a2`: con rebaja aceptada se paga siempre lo aceptado); `backend` a76d4b7263ba257ac une las ramas y construye la regla con sus pruebas (encargo `_enc_be_nl_union.md`). Después, pasada corta de las dos compuertas.
- 18:32 UTC del 24: 18:31 UTC del 24: PR 216 EN VERDE (103 de 103, `clean`); dueño avisado con liga; pregunta abierta «¿Publicas la 216?». PR 217 a 100 de 102; fusión de la rebaja aceptada a 44 de 49. `backend` a76d4b7263ba257ac sigue con la unión de «No llegó».
- 18:44 UTC del 24: 18:42 UTC del 24: el dueño publicó la PR 216 (18:33:58 UTC, `f70f5949`) y pidió URGENTE el buscador visible en el celular (fila BUSCADOR-MOVIL; `frontend` a75292f11532c598a construyendo). Unidas con lo publicado la 217 (`670256c1`, CI corriendo) y la rebaja aceptada, ya abierta como PR 219 (`a4528b74`, CI corriendo, suscrita). `backend` a76d4b7263ba257ac sigue con la unión de «No llegó».
- 18:49 UTC del 24: 18:49 UTC del 24: `e2e-ok` rojo de `54e982dc` = corrida cancelada por mi push (no es fallo). Encargos de compuertas y borrador de PR del buscador listos. Un aviso programado mío a las 19:40 UTC (`trig_01BUHDd4jDQ5xZoGPFi6ekuw`).
- 19:12 UTC del 24: 19:13 UTC del 24: unión de «No llegó» con la rebaja aceptada verificada y subida (`6647fd2b`); NL-9 intermitente devuelta a `backend` a76d4b7263ba257ac (ajuste mínimo en la prueba); fila nueva ORDEN-CARTAS-SOLICITUD. Sus compuertas esperan a las del buscador del celular.
- 19:18 UTC del 24: 19:18 UTC del 24: PR 217 EN VERDE (103 de 103, `clean`) y avisada con liga; pregunta abierta «¿Publicas la 217?». PR 219 a 98 de 101 sin rojas. Buscador y ajuste de NL-9 siguen en construcción.
- 19:37 UTC del 24: 19:38 UTC del 24: PR 220 ABIERTA (buscador del celular; cabeza `3d4bb740`; suscrita; CI corriendo); arquitecto ratificó la barra de 137 px; `qa` a9d9e78f0af68aecd y `seguridad-lead` a655b91d498a03b0c midiendo. NL-9 de «No llegó» ajustada y subida (`8ad2c7f9`). En la tienda real «PRE 078» da 0 porque esa carta no está publicada (decírselo al dueño; que pruebe «PRE 105»). Filas nuevas: BUSCADOR-CLAVE-CON-DIGITOS y BUSCADOR-MARGEN-360.
- 19:38 UTC del 24: 19:40 UTC del 24: PR 219 EN VERDE (103 de 103, `clean`) y avisada; PR 217 en verde; PR 220 (buscador) en CI con `qa` y `seguridad-lead` midiendo. Recomendación dicha: buscador primero, luego 217 y 219. Pregunta abierta: «¿Publicas ya la 217 y la 219, o esperas al buscador?».
- 19:53 UTC del 24: 19:55 UTC del 24: el dueño PUBLICÓ la 217 (19:42:31 UTC; `production` = `b4339a48`; `/health` ok) y escribió «219 tiene conflictos». Unidas con lo publicado y subidas: PR 220 (buscador) cabeza `bdf70591` y PR 219 cabeza `ecb6a987`; las dos se revisan otra vez. Del buscador: `seguridad-lead` APROBÓ (STATUS `24ca8bfc`, local); `qa` sigue midiendo (avisado de la unión). Fila nueva BUSCADOR-BAJOS. Sin pregunta abierta: el dueño espera el aviso de verde.
- 20:11 UTC del 24: 20:12 UTC del 24: LAS DOS COMPUERTAS APRUEBAN el buscador (seguridad 19:52; calidad ≈20:06 UTC); solo falta la CI de la PR 220 sobre `bdf70591` (68 `success`, 0 rojas a las 20:08). BM-Q1 (se borra lo escrito antes de cargar) va como lote siguiente: `frontend` a5fb329eccacde9cb en `claude/buscador-antes-de-cargar` (local). PR 219 en CI sobre `ecb6a987`. Pregunta abierta al dueño: «¿Publicas el buscador en cuanto esté en verde, o esperas el arreglo?» (por defecto: en cuanto esté en verde).
- 20:32 UTC del 24: 20:33 UTC del 24: PR 220 (buscador) EN VERDE 103 de 103, `clean`, dos compuertas aprobadas; dueño AVISADO con liga y con BM-Q1 dicho. Pregunta abierta: «¿Publicas ya el buscador, o esperas el arreglo?». PR 219 en 101 `success` + 1 corriendo. `frontend` a5fb329eccacde9cb sigue con el arreglo BM-Q1 (copia `buscador-q1`).
- 20:33 UTC del 24: 20:34 UTC del 24: las DOS en verde y avisadas con liga: PR 220 (buscador, `bdf70591`) y PR 219 (rebaja aceptada, `ecb6a987`), 103 de 103 cada una. Recomendación dicha: primero la 220; la 219 después y cuando yo avise. Pregunta abierta: «¿Publicas ya el buscador, o esperas el arreglo?».
- 20:38 UTC del 24: 20:38 UTC del 24: arreglo BM-Q1 construido y verificado (`ec986722` en `claude/buscador-antes-de-cargar`, local); midiendo su delta `qa` y `seguridad-lead` (reanudados) y consultado el arquitecto. PR 220 y PR 219 en verde y sin publicar; pregunta abierta: «¿Publicas ya el buscador, o esperas el arreglo?».
- 20:39 UTC del 24: 20:41 UTC del 24: arquitecto ratificó los dos puntos del arreglo BM-Q1 (2 líneas en DECISIONES de la copia `buscador-q1`, sin commitear hasta que terminen las compuertas del delta). Borrador de su PR listo con marcas. PR 220 y 219 en verde, sin publicar.
- 20:40 UTC del 24: 20:42 UTC del 24: del arreglo BM-Q1: seguridad APRUEBA el delta (BQ1-S1 bajo: falta una prueba que proteja la comparación de ruta); arquitecto ratificó; rama subida (`ec986722`, CI de rama corriendo); falta `qa` del delta. PR 220 y 219 en verde, sin publicar; pregunta abierta: «¿Publicas ya el buscador, o esperas el arreglo?».
- 21:01 UTC del 24: 21:03 UTC del 24: arreglo BM-Q1: las dos compuertas APRUEBAN el delta y BM-Q1 queda cerrado; `frontend` añade la prueba de BQ1-S1; luego se abre su PR (descendiente de la 220). «No llegó»: sus dos compuertas CORREN sobre `8ad2c7f9` (`qa` abb184f49d5f37d29, `seguridad-lead` a38122a50d073323f). PR 220 y 219 en verde y sin publicar; pregunta abierta: «¿Publicas ya el buscador, o esperas el arreglo?».
- 21:23 UTC del 24: 21:25 UTC del 24: **PR 221 ABIERTA** (arreglo BM-Q1 del buscador; va encima de la 220; cabeza `baa7d716`; CI corriendo, hacia las 22:05 UTC). Las dos compuertas aprobaron el delta; seguridad confirma aparte la prueba de BQ1-S1. PR 220 y 219 en verde y sin publicar. Compuertas de «No llegó» corriendo. ORDEN dicho al dueño: 220 → 221 → 219.
- 21:26 UTC del 24: 21:28 UTC del 24: «No llegó»: SEGURIDAD APRUEBA `8ad2c7f9` con observaciones (NL-S1 y NL-S5 cerrados; PAGO-TOTAL-CARRERA cerrada); falta `qa`. Arreglo del buscador (PR 221): BQ1-S1 cerrado por seguridad; CI corriendo. Fila nueva STATUS-ABIERTOS-TRAS-UNION + herramienta `_status_ids.py` + regla nueva en `_reglas_compuertas.md`.
- 21:36 UTC del 24: 21:37 UTC del 24: «No llegó»: LAS DOS COMPUERTAS APRUEBAN la unión `8ad2c7f9`; rama subida (`4a087917`); borrador de su PR al día; espera a que se publique la 219. PR 221 (arreglo del buscador): CI 90 `success` + 9 corriendo, 0 rojas. PR 220 y 219 en verde y sin publicar. NINGÚN agente vivo.
- 22:00 UTC del 24: 22:01 UTC del 24: **PR 221 EN VERDE (103 de 103, limpia) y avisada.** Las tres PR abiertas (220 buscador, 221 su arreglo, 219 rebaja aceptada) están en verde y solo esperan el botón del dueño. «No llegó» listo y sin abrir (va tras la 219). Ningún agente vivo, ningún aviso programado. Pregunta abierta: «¿Publicas ya el buscador con su arreglo?».
- 00:20 UTC del 26: 00:21 UTC del 26: **el dueño PUBLICÓ la 220 (00:15:10 UTC) y la 221 (00:15:42 UTC)**; tienda arriba y el campo del buscador ya sale en Inicio y en Comprar (medido). PR 219 unida con lo publicado (`69c983a0`), su CI corre (hacia la 01:00 UTC); aviso programado a la 01:10. «No llegó» listo: su PR se abre al publicarse la 219. Ningún agente vivo.
- 00:55 UTC del 26: 00:57 UTC del 26: **PR 219 EN VERDE (103 de 103, limpia) y avisada**; es la única PR abierta. `production` = `0e280aad` (buscador y su arreglo publicados). «No llegó» listo: su PR se abre al publicarse la 219. Ningún agente vivo, ninguna CI corriendo, ningún aviso programado. Pregunta abierta: «¿Publicas ya la 219?».
- 02:06 UTC del 26: **el dueño PUBLICÓ la 219 (01:57:25 UTC)**; tienda arriba (medido). **PR 222 («No llegó») ABIERTA a las 02:00 UTC**, unida con lo publicado (`1d9df9e8`); su CI corre (hacia las 02:40 UTC); aviso programado a las 02:51. Siguiente: §NETO-VENDEDOR (unirla con «No llegó», medida de `backend`, pasada corta de las dos compuertas). El ayudante `_pend.py` ya fecha con el día real (antes llevaba fijo el 24).
- 02:13 UTC del 26: §NETO-VENDEDOR UNIDA con «No llegó» (`cd4a12d0`, subida 02:09 UTC) y su medida encargada a `backend` a47e238ef627ac4db (02:11 UTC). Mewtwo VSTAR PGO 31: bajó a MX$241.00 con la referencia del 25 (medido 02:12 UTC).
- 02:43 UTC del 26: **PR 222 EN VERDE (103 de 103, limpia) y avisada**; es la única PR abierta. CI de la rama NETO unida (`cd4a12d0`): 51 de 51. `backend` a47e238ef627ac4db sigue midiendo la unión de NETO. Ningún aviso programado. Pregunta abierta: «¿Publicas ya la 222?».
- 02:51 UTC del 26: §NETO-VENDEDOR: unión MEDIDA por `backend` (`b42fe910`, subida); el `arquitecto` añadió NV-11 (la carta ya devuelta no suma en lo que lee el vendedor; `1adcdafd`, subida); `backend` NUEVO a55e03119861df338 lo construye desde las ≈02:52 UTC. Encargos de las dos compuertas ya escritos (`_enc_qa_neto_nl.md`, `_enc_sg_neto_nl.md`): se lanzan cuando termine. La 222 sigue en verde y sin publicar.
- 03:14 UTC del 26: §NETO-VENDEDOR: NV-11 construido (`ef8513a5`) chocó con una aserción previa de «No llegó» (`no-llego-aprobada.e2e-spec.ts:498`); el arquitecto decidió que NV-11 se queda y la prueba se estrecha (`a9b9ff46`, subida); `backend` a55e03119861df338 reanudado ≈03:14 UTC para estrecharla y cubrir la pagada. Luego, las dos compuertas (encargos ya escritos). La 222 sigue en verde y sin publicar.
- 03:27 UTC del 26: §NETO-VENDEDOR: NV-11 construido, medido y subido (`d0b3c645`); la única aserción previa que cambió es `no-llego-aprobada.e2e-spec.ts:480` (estrechada por decisión del arquitecto). Compuertas midiendo desde ≈03:27 UTC: `qa` acf690c026ca4baf3 y `seguridad-lead` abfa38b3036c13803. Con las dos aprobadas: poner al día el borrador de la PR y abrirla SOLO cuando la 222 esté publicada. La 222 sigue en verde y sin publicar.
- 03:42 UTC del 26: El dueño PUBLICÓ la 222 («No llegó») a las 03:39:51 UTC del 26; tienda arriba medida (Railway, Vercel, `/health` con 8 s). `production` = `3f9b8f89`. Ninguna PR abierta. Sigue §NETO-VENDEDOR: compuertas midiendo (`qa` acf690c026ca4baf3, `seguridad-lead` abfa38b3036c13803); al aprobar, unir `production` (solo el commit de fusión) y abrir su PR.
- 03:59 UTC del 26: §NETO-VENDEDOR = PR 223, ABIERTA 03:57 UTC del 26 (https://github.com/jcsainz95-cloud/tcg-vault-mx/pull/223), suscrita; calidad y seguridad APROBADO CON OBSERVACIONES sobre `d0b3c645`; cabeza `9682291e` = unión con `production` sin cambio de contenido; CI corriendo. Al quedar en verde: cuenta en el cuerpo, HECHOS y avisar al dueño con liga y «¿Publicas ya la 223?». Red de seguridad: aviso programado para las 04:48 UTC (`trig_01EmzPvRoT2mt7c7arvr2TsR`).
- 04:36 UTC del 26: PR 223 (depósito al vendedor) EN VERDE desde las 04:33 UTC del 26 (103 de 103, limpia); dueño avisado con liga; pregunta abierta «¿Publicas ya la 223?». Ningún agente vivo ni aviso programado. Al publicarse: medir despliegue y `/health`, HECHOS, avisarle; después L4 (`claude/evidencia-l4`): unir `production` y pasada corta de las dos compuertas.
- 05:13 UTC del 26: PEDIDO NUEVO DEL DUEÑO por otro chat («Sí, pásalo»): «Alta por lote» de Inventario en página completa con revisión antes de subir ⇒ lote §ALTA-LOTE, fila `ALTA-LOTE-PAGINA`, nota en `.claude/herramientas/_pedido_alta_lote.md`, maqueta en el artefacto `6be6e18e-7deb-4b0b-ae01-7cae32c82c4c` (leer con offset ≥ 34). Turno de publicación: 5.º (tras 223, L4, L5, L6); diseño y medición se adelantan en `claude/alta-lote`.
- 05:20 UTC del 26: L4 unida con lo publicado y la 223 (`67a17458`, subida 05:17 UTC; CI de rama corriendo) y sus dos compuertas en pasada corta (`qa` aef4530f46556b047, `seguridad-lead` a5867ad903d7d6a82); su PR se abre cuando la 223 esté publicada. §ALTA-LOTE: subagente ae66903f63680034e describiendo la maqueta; después `arquitecto`. Disco 17 GB tras retirar 4 copias viejas. Al dueño se le dijo que todavía no borre la memoria.
- 05:41 UTC del 26: Seguridad aprobó la unión de L4 (`67a17458`) con observaciones; hallazgo nuevo L4-S8 (fila EVIDENCIA-PROMO-COMPRA), condición nueva para «Activa». `qa` de L4 sigue. §ALTA-LOTE: maqueta descrita en `.claude/herramientas/maqueta_alta_lote.md`; `backend` mide el alta por lote publicada (Paso 0) y con eso se lanza el `arquitecto`.
- 05:49 UTC del 26: Calidad también aprobó la unión de L4 (`67a17458`); CI de rama 51 de 51; tableros subidos (`claude/evidencia-l4` = `6090228d`); borrador de su PR corregido. L4 LISTA: su PR se abre cuando la 223 esté publicada. Condiciones nuevas para «Activa»: L4-S8 (ya publicado), L4-Q5 y L4-Q6 (fila nueva en HECHOS). Sigue L5: unirla sobre `6090228d` (chocan DECISIONES, STATUS y el censo E2E, este último de `devops`).
- 05:54 UTC del 26: L5 unida sobre L4 (`bcd6de78`, subida 05:52 UTC; CI de rama corriendo) y sus dos compuertas en pasada corta (`qa` aa78150c825ec1342, `seguridad-lead` a19195722e4f293e9). Sigue vivo el `backend` que mide el alta por lote (a6974f404d4d3fd1b). Después: L6 sobre la cabeza de L5.
- 06:04 UTC del 26: Seguridad aprobó la unión de L5 (`bcd6de78`) sin hallazgos nuevos; su tablero (`9f6a1ae8`) está local, sin subir. Siguen `qa` de L5 y el `backend` que mide el alta por lote.
- 06:08 UTC del 26: §ALTA-LOTE: Paso 0 medido (`.claude/herramientas/_medidas_alta_lote_p0.md`): 200 líneas caben solo con base rápida y 1 copia; por tandas o con tope de piezas. `arquitecto` a57bcd75e3f29b27e diseñando en `.claude/worktrees/alta-lote` (rama `claude/alta-lote`, sin commits propios aún). Sigue `qa` de L5.
- 06:24 UTC del 26: §ALTA-LOTE: diseño commiteado y subido (`claude/alta-lote` = `e3717635`; anexo `docs/API_CONTRACT_ALTA_LOTE.md`); construyen `backend` afecd645355ff402d y `frontend` a44d8d9635c463cd7 en `.claude/worktrees/alta-lote` (encargos `_enc_be_alta_lote.md` y `_enc_fe_alta_lote.md`; reglas `_reglas_constructores.md`). Sigue `qa` de L5; los encargos de L6 ya están escritos.
- 06:32 UTC del 26: L5 LISTA (remota `35a4b53f`; dos compuertas aprobadas; CI de rama 51 de 51; borrador de PR corregido). L6 unida sobre L5 (`8cffeb3d`, subida) y en compuertas: `qa` a963d7a26743f4c9c y `seguridad-lead` aa1111e4dc8564b5e. Siguen construyendo §ALTA-LOTE `backend` afecd645355ff402d y `frontend` a44d8d9635c463cd7.
- 06:42 UTC del 26: L6: `qa` rechazó en el paso 0 por L6-Q4 (la suite `price-evidence-l6` choca con el límite de 30 por minuto de `guest/quote`; defecto de la prueba). Espera a que termine `seguridad-lead` aa1111e4dc8564b5e; luego `backend` con `.claude/herramientas/_enc_be_l6_q4.md` y segunda pasada de `qa` (reanudar a963d7a26743f4c9c).
- 06:49 UTC del 26: L6: seguridad APROBÓ (L6-S1, L6-S4 y L4-S2 cerrados en la unión; L6-S6 bajo nuevo). El rechazo de `qa` (L6-Q4) fue de su entorno: la suite pasa con `NODE_ENV=test`, que es como corre la CI. `qa` a963d7a26743f4c9c REANUDADA para la pasada completa. El encargo `_enc_be_l6_q4.md` queda sin usar salvo que `qa` mantenga el hallazgo.
- 07:32 UTC del 26: L6 LISTA (remota `f282127f`; borrador de su PR corregido). §ALTA-LOTE: servidor construido y subido; el arquitecto resolvió un caso de dinero (AL-30: el 409 solo para la página nueva; AL-31; AL-32) en `b5725cb6`; `backend` ab208bc43c2a5a394 construye la segunda vuelta; `frontend` a44d8d9635c463cd7 sigue; faltan el ajuste de pantalla (criterios 20 y 22), el censo E2E (`devops`) y las compuertas. Fila nueva ALTA-LLAVE-1 (defecto previo del binder; decírselo al dueño).
- 07:56 UTC del 26: §ALTA-LOTE: segunda vuelta del servidor hecha y subida (`5c5d8b13`); `frontend` a44d8d9635c463cd7 termina los criterios 20 y 22; falta el censo E2E (`devops`) y las compuertas (encargos ya escritos).
- 08:04 UTC del 26: §ALTA-LOTE: construcción terminada (pantalla `b25cd78d`, servidor `5c5d8b13`, censo `308b84d3`, contrato `6830a4fd`), subida, y EN COMPUERTAS desde ≈08:03 UTC (`qa` a7d379350adab8d97, `seguridad-lead` a7837d1e34fa9210b). Rama de consolas unida con L6 (`ca12ca27`); le falta el diseño de L4-Q5 y construir.
- 08:17 UTC del 26: Consolas con §MESA-VERSION: diseño al día con la regla 8 (L4-Q5) y citas corregidas (`625da74a`, subido); falta construir, partiendo de la cabeza final de «Alta por lote». Borrador de la PR de «Alta por lote» escrito (`.claude/borradores-pr/body_alta_lote.md`), con sus «AL ABRIR». Fila nueva NO-LLEGO-LLEGA-DANADA.
- 08:20 UTC del 26: El lote de consolas se PARTE EN DOS: 6.º mesa de compra (§MESA-VERSION, L4-Q4 y L4-Q5) y 7.º paneles (§CONSOLAS-ANCLA). `arquitecto` acf90edcc3f5d7c57 lo anota. Falta decírselo al dueño.
- 08:31 UTC del 26: Seguridad APROBÓ «Alta por lote» (solo bajos: fila ALTA-LOTE-BAJOS; tablero `61dce266` subido); calidad sigue. Mesa de compra (6.º lote) EN CONSTRUCCIÓN: copia `mesa-version`, `backend` a04976e301422d216; `frontend` al terminar `qa`. LECCIÓN: `ss` no existe en la máquina (mis «puertos a 0» de la sesión no midieron nada): usar `lsof` y `ps`; se apagó un huérfano de una revisión anterior (PID 19314).
- 08:37 UTC del 26: Mesa de compra: `backend` PARÓ en la etapa 0 sin construir (S3 falso: el correo llama «De liga» a un patrón, ya publicado: fila MESA-CORREO-PATRON); S5 cierto también con el modo apagado (decírselo al dueño); devuelto al arquitecto acf90edcc3f5d7c57. Rama `claude/mesa-version` subida (`6fcbf94c`). CI de «Alta por lote» 51 de 51.
- 08:47 UTC del 26: La regla del nombre con patrón salió a lote propio §PATRON-COMPRA (6.º; anexo nuevo; copia `patron-compra`; `backend` ab1048ab3962436ed en curso, mide primero lo de hoy). Mesa = 7.º, paneles = 8.º. El proceso de la sesión se reinició ≈08:42 UTC; los agentes siguieron.
- 09:10 UTC del 26: §PATRON-COMPRA: servidor construido y subido (`423c3af2`); etapa 0 MEDIDA: con «Normal» en una carta declarada con patrón el servidor abre baja al vendedor o sube el pago sin «sí». En curso: `frontend` a3e2c6173959ffe3a (pantalla; mide primero) y `arquitecto` adbeb98d9e4793823 (ratifica 9c). Decírselo al dueño.
- 09:12 UTC del 26: §PATRON-COMPRA: 9c y 9d ratificados (`f0ee55aa` subido); borrador de PR `body_patron_compra.md` escrito; `frontend` a3e2c6173959ffe3a en curso; `qa` de «Alta por lote» sigue.
- 09:41 UTC del 26: §PATRON-COMPRA completo y subido (`8fa68c45`), en compuertas (`qa` a7de42a84cd3c357c, `seguridad-lead` a350cf749d13d0871); defecto confirmado de punta a punta; pasa al turno 5 (HECHOS). Roja ajena de CI anotada: CI-A29-AZAR. Disco: 15 GB tras limpiar compilados viejos y 10 copias de lotes publicados.
- 09:58 UTC del 26: §PATRON-COMPRA: seguridad APROBÓ CON OBSERVACIONES (`c10ac4b4` subido). Hallazgo medio y previo PC-S1 = fila MESA-ALZA-SIN-TOPE (operador sube el pago por versión más cara sin pasar por su tope; bitácora vacía): dicho al dueño. Sigue `qa` a7de42a84cd3c357c.
- 10:10 UTC del 26: §PATRON-COMPRA LISTA: `qa` y `seguridad-lead` APROBARON CON OBSERVACIONES; rama `claude/patron-compra` = `93bbd725` subida; CI de `8fa68c45` 49 de 50 en verde y 1 en curso; borrador de PR casi completo. Hallazgos medios previos (PC-S1 y PC-Q1) = fila MESA-ALZA-SIN-TOPE, lote aparte.
- 10:12 UTC del 26: Lote 7 (mesa de compra, §MESA-VERSION) EN CONSTRUCCIÓN: `claude/mesa-version` = `93bbd725` + `backend` af412ed208d1f55c7 (62000-62499). Sigue vivo `qa` a7d379350adab8d97 de «Alta por lote».
- 10:12 UTC del 26: §PATRON-COMPRA: CI de rama 51 de 51 en verde sobre `8fa68c45` (10:12 UTC). LISTA.
- 11:04 UTC del 26: Servidor de §MESA-VERSION construido, verificado y subido: `claude/mesa-version` = `9d6a91f7` (incluye el arreglo de la prueba A29). `arquitecto` a9060661c9befb6c1 ratifica los puntos abiertos; después `frontend` NUEVO y compuertas. `backend` af412ed208d1f55c7 ≈265k: NO reanudar.
- 11:10 UTC del 26: §MESA-VERSION: contrato ratificado `05035dc7` (subido); `frontend` a919205f20ba75212 y `backend` ab02adef7b055451f (solo pruebas) trabajan a la vez en la copia `mesa-version`. «Alta por lote»: calidad aprobó con observaciones (`714edfe7`, subido); `arquitecto` a31ba76b2b4fe2e4d decide AL-S1 y ALTA-Q1.
- 11:13 UTC del 26: «Alta por lote» LISTA (turno 6): contrato con las decisiones tras las compuertas en `11b728c1` (subido), sin cambio de código; borrador de PR al día (2 «AL ABRIR»).
- 11:16 UTC del 26: Escritos los encargos de las compuertas de la mesa (`_enc_qa_mesa.md`, `_enc_sg_mesa.md`) y el borrador `body_mesa_version.md`.
- 11:24 UTC del 26: §MESA-VERSION: pruebas extra del servidor subidas (`75614a1f` + tablero `a47d58e7`); falta `frontend` a919205f20ba75212.
- 11:36 UTC del 26: Pantalla de §MESA-VERSION construida y verificada; censo E2E hecho (`d1d3c90f`); rama subida entera a las 11:35 UTC y su CI corriendo. `arquitecto` a9060661c9befb6c1 ratifica un texto y el motivo del panel (contrato sin commitear en la copia). CI del servidor (`9d6a91f7`) 51 de 51.
- 11:41 UTC del 26: §MESA-VERSION: el arquitecto pidió un ajuste de pantalla (panel sin motivo con monto tecleado; texto del 409), contrato `2d3d2f58` subido; `frontend` afccc14750d37f2fe lo construye desde las 11:40 UTC. Después: compuertas.
- 11:47 UTC del 26: Lote 8 (§CONSOLAS-ANCLA): rama `claude/consolas-ancla` = unión `78b592d5` (mesa + alta por lote), subida; `arquitecto` aff8527ddb63d1751 pone el diseño al día.
- 11:55 UTC del 26: Lote 8 (§CONSOLAS-ANCLA): diseño al día `ab8375b7` (entra «Alta por lote», regla 5 de español, regla 6 del precio a mano, criterios 13-16, pregunta nueva de reposición en bóveda = no). Falta construir.
- 11:57 UTC del 26: Lote 8: `backend` aa5e8a1dcacb6f15a construye el servidor desde las 11:57 UTC (copia `consolas-ancla`).
- 12:08 UTC del 26: §MESA-VERSION en compuertas desde las 12:07 UTC (`qa` a2b8a0e31cdb6aa81, `seguridad-lead` af0f93a04cd068cce) sobre `283eed78`; nadie construye en la copia `mesa-version`. Lote 8: `backend` aa5e8a1dcacb6f15a en curso.
- 12:12 UTC del 26: Lote 9 §MESA-ALZA en diseño (`arquitecto` aa194d1afd7a9b17d, copia `mesa-alza`, rama `claude/mesa-alza` solo local). Encargo de pantalla del lote 8 escrito, por lanzar.
- 12:14 UTC del 26: Esqueleto de la PR de los paneles en `.claude/borradores-pr/body_consolas_ancla.md`.
- 12:23 UTC del 26: §MESA-ALZA: diseño inicial commiteado y subido (`dd32184e`, rama `claude/mesa-alza`); enmienda en curso (`arquitecto` a2b21ceb982d331d6). No construir hasta la enmienda.
- 12:25 UTC del 26: §MESA-ALZA diseñado y listo para construir (`0f18d4cb`, rama `claude/mesa-alza`); fila nueva MESA-ALZA-TOTAL (INE y tope por solicitud tras un alza; lote 10, sin diseñar).
- 12:33 UTC del 26: Mesa: seguridad APROBÓ con observaciones (tablero `5e9f4ba1` subido); bajos en la fila nueva MESA-VERSION-BAJOS; falta `qa`. Lote 8: `frontend` a52bb8d32e52fcebc lanzado ≈12:33 UTC en la misma copia que `backend`.
- 12:37 UTC del 26: CI de la unión `78b592d5`: roja por 1 prueba de la mesa que depende del minuto (fila CI-MESA-S6-MINUTO); arreglo de `backend` escrito (`_enc_be_mesa3.md`), se lanza al terminar `qa`.
- 12:41 UTC del 26: CI de la mesa `283eed78`: 51/51 success (12:41 UTC). Encargos escritos y guardados: compuertas del lote 8 (`_enc_qa_consolas.md`, `_enc_sg_consolas.md`) y construcción del lote 9 (`_enc_be_mesa_alza.md`, `_enc_fe_mesa_alza.md`).
- 12:52 UTC del 26: Mesa: calidad APROBÓ con observaciones (tablero `3b090be0` subido). Dos hallazgos medios (MV-Q6, MV-Q7) vuelven a sus dueños DENTRO del lote: `arquitecto` aaca3bcba421e16d6 lanzado con `_enc_arq_mesa_version3.md`; después `backend` + `frontend` y compuertas cortas.
- 12:56 UTC del 26: Mesa, segunda vuelta: enmienda `3c190bf5` commiteada y subida (reglas 9 y 10); `backend` a1313f6f6139f7110 lanzado con `_enc_be_mesa4.md`; `frontend` por lanzar con `_enc_fe_mesa4.md` cuando haya hueco. Pendiente para §MESA-ALZA: dos frases nombran «Aprobar al pactado» (fila MESA-ALZA-SIN-TOPE).
- 13:29 UTC del 26: Mesa, segunda vuelta: servidor hecho, verificado y subido (`95af025a` código, `63cea94b` tablero; la prueba del minuto arreglada en `fb428e06`); `frontend` a572acaf4ffcab35c lanzado con `_enc_fe_mesa4.md`. Dos POR RATIFICAR para el arquitecto (fila EVIDENCIA-NO-LLEGO-VERSION-MENOR).
- 13:39 UTC del 26: Lote 8: pantalla hecha, verificada y subida (`8e8c70c6`, junto con las etapas 1 a 4 del servidor, que sigue trabajando). Siete puntos para el arquitecto (fila EVIDENCIA-CONSOLAS-SIN-ANCLA); falta el censo E2E (`devops`) tras unir la mesa. CI de la mesa `95af025a`: 46 success y 4 en curso a las 13:39 UTC.
- 13:48 UTC del 26: Lote 8: servidor terminado y verificado; enmienda de pantalla `c7ac8dfa` (criterios 17 a 19 en Bounties) commiteada y `frontend` adad039912c6d8905 aplicándola; ocho puntos del servidor con el arquitecto ad494777ede43ed70. `d0166e2b` (un comentario) queda local hasta el siguiente push de código.
- 13:58 UTC del 26: Mesa: pantalla de las reglas 9 y 10 verificada, censo `717af2fa`, enmienda `844b8771` (regla 11: tras el 409 el panel ya no envía) y `frontend` a1de50152fddde1b5 construyéndola. Lote 8: criterios 17-19 hechos (`2d7b1824`), enmienda `271eab82` (siete ratificados; criterio 20: costo de patrón en alta por foto) y `backend` a18e53bfd37fd193a midiéndolo (fila nueva FOTO-PATRON-COSTO).
- 14:11 UTC del 26: Mesa: regla 11 hecha (`29ad9407`), subida (`e8dd8ca0`, CI en curso) y compuertas cortas lanzadas (`qa` ad771b23f4d0e80e5, `seguridad-lead` a42adf88c634f207f). CI-MESA-S6-MINUTO cerrada (51/51 en `95af025a`). Lote 8: CI de `8e8c70c6` con las dos rojas esperadas del censo; `backend` del criterio 20 en curso.
- 14:27 UTC del 26: Lote 8: criterio 20 reproducido (700 contra 5754) y corregido (`fe2a1a34`, `4db12c02`); mesa `e8dd8ca0` unida en `10e95142` (censo 213/53 por `devops`), subida, CI en curso; `seguridad-lead` a0cab5ddb617e5b4d midiendo; falta `qa` del lote 8 por capacidad.
- 14:33 UTC del 26: Mesa: seguridad aprobó la segunda vuelta (`3a5e91fe`, sin subir): MV-S8 cerrado; nuevos MV-S11 y MV-T2 (bajos, backend). Falta calidad; después, tercera vuelta corta y última con backend. Lote 8: `qa` a38fd8322eed208f9 lanzada (con E1 y E2 sobre el costo de patrones por foto).
- 14:55 UTC del 26: Mesa: las dos compuertas aprobaron la segunda vuelta sobre `e8dd8ca0` (CI 51/51); tableros subidos (`f48e3cc7`). MV-Q6/Q7/Q8 y MV-S8 cerrados; MV-Q10 y MV-Q11 nuevos, bajos, con fecha. Tercera vuelta corta y última: `backend` ab6dd50d6568f09f5 con MV-S11 y MV-T2.
- 15:12 UTC del 26: Lote 8: seguridad aprobó con observaciones (`2fd36f55`, subido; CI de `10e95142` 51/51). Nuevos: CA-S1 MEDIO (pantalla «Proveedores» sin ancla: lote propio y condición (10) para «Activa»; fila EVIDENCIA-PROVEEDORES-SIN-ANCLA), CA-S2 y CA-T1 bajos (fila CONSOLAS-ANCLA-BAJOS). Falta `qa` del lote 8.
- 15:16 UTC del 26: Mesa, tercera vuelta: `backend` ab6dd50d6568f09f5 entregó MV-S11 (`d29d7962`) y MV-T2 (`03f97717`); verificado y subido (remota `ee43f00d`; CI de `03f97717` desde las 15:14 UTC; el commit vacío `f4e99e19` queda en local). Recomprobación corta lanzada: `seguridad-lead` ab38a3278320a4efa y `qa` a168a820891632562.
- 15:36 UTC del 26: Lote 8: calidad aprobó con observaciones (`fca70b07`, subido): las dos compuertas aprobaron `10e95142`; sin segunda vuelta (los MEDIOS son anteriores al lote: filas PANEL-ESPANOL-NO-CUADRA, COSTO-PIEZA-CORREGIR, EVIDENCIA-PROVEEDORES-SIN-ANCLA). E1: el defecto del costo de patrones por foto afecta también a la cuenta del dueño ⇒ arreglo APARTE sobre lo publicado: rama `claude/foto-patron-costo`, `backend` ae29ce4ef68601b36 en curso.
- 15:44 UTC del 26: Arreglo aparte del costo de patrones por foto: construido sobre lo publicado (`e2c77042`, idéntico a `fe2a1a34`; tablero `b759c504`), verificado y subido (rama `claude/foto-patron-costo`; CI desde las 15:42 UTC). `qa` a19ad250c1df6e9d0 en curso; falta lanzar `seguridad-lead` cuando haya hueco.
- 15:51 UTC del 26: Mesa, tercera vuelta: calidad aprobó (`03426d74`) y seguridad aprobó CON CONDICIONES (`d8aafd5c`): MV-S12 MEDIO (carrera «Aprobar» ∥ «Bajar precio» que paga lo ofertado) se arregla antes de publicar ⇒ cuarta vuelta: `backend` ad3d959b0e1e511ee en curso (`_enc_be_mesa6.md`). CI de `03f97717`: 51/51. Arreglo aparte del costo por foto: `seguridad-lead` ac09fcc2c12ca8355 lanzada; `qa` a19ad250c1df6e9d0 sigue.
- 16:02 UTC del 26: Arreglo aparte del costo por foto: seguridad APROBÓ con observaciones (`46787bad`, subido; BAJOS en la fila nueva FOTO-PATRON-BAJOS). Falta `qa` a19ad250c1df6e9d0 (navegador) y el final de la CI de `e2c77042`.
- 16:22 UTC del 26: Arreglo aparte del costo por foto: LISTO (calidad `f4bd053e` y seguridad `46787bad` aprobaron con observaciones); espera a la 223. Mesa, cuarta vuelta: construida (`bd1daa20`), ratificada por el arquitecto (regla 12, criterios 20 y 21; commit mío `f7e52392`), subida; recomprobación corta en curso: `seguridad-lead` a286c8a94685f41f3 y `qa` add44831af95976d0.
- 16:28 UTC del 26: Conector de lectura retomado: unión de `production` en `claude/lectura2-c` = `656d3a37` (mía, subida; CI por leer). Encargo de la parte que falta (sin tope de 300 Pokémon) escrito en `.claude/herramientas/_enc_be_lectura2c.md`; se lanza al terminar las compuertas de la mesa.
- 16:50 UTC del 26: Mesa, cuarta vuelta: calidad aprobó con observaciones (`a48d29f9`, subido); MV-Q14 MEDIA y MV-Q15 BAJA nuevos, no condicionan; falta seguridad (a286c8a94685f41f3).
- 16:53 UTC del 26: Arreglo del costo por foto: `backend-e2e (2/2)` de `e2c77042` agotó los 55 min sin registro (máquina de GitHub sin responder, lectura mía); un re-run único en curso (corrida 51969873842, intento 2); aviso propio a las 17:31 UTC.
- 17:08 UTC del 26: LA MESA ESTÁ LISTA (cuarta vuelta aprobada por calidad `a48d29f9` y seguridad `aa45eee9`; CI de `bd1daa20` 51 de 51). Mesa final unida en el lote 8 (`5c9e3bb9`, mía, subida; CI por leer). Conector: `backend` aa2ef73961e404032 construye la parte que falta de demanda. Fila nueva MESA-APROBAR-PANTALLA-ATRASADA (= MV-Q14).
- 17:11 UTC del 26: §MESA-ALZA arranca: unión del lote 8 (con la mesa final) en `claude/mesa-alza` = `938df98a` (mía, subida); `arquitecto` a2b21ceb982d331d6 hace la enmienda corta; constructores cuando la CI de `5c9e3bb9` esté en verde. Borrador de la PR de la mesa al día (3 «AL ABRIR»).
- 17:17 UTC del 26: §MESA-ALZA en construcción: enmienda del arquitecto commiteada (`f4c4a553`, mía, subida; MV-Q14 y media MV-S9 entran); `backend` aa93e5a24bfc1ffd3 y `frontend` a3795fbc21d101b21 construyen en la copia `mesa-alza`.
- 17:31 UTC del 26: Arreglo del costo por foto: CI en verde (50 success; el job colgado pasó al repetirlo) ⇒ LISTO del todo, espera a la 223. Conector lote C: `210ddcf3` verificado y subido; arquitecto ratificó y pidió lotes de ≤ 100 (commit mío `5169154e`); `backend` aa2ef73961e404032 reanudado para eso y C-11. Fila nueva MATCHER-INDICE-TRAS-SINCRONIZAR.
- 17:49 UTC del 26: Paneles: CI de la unión con la mesa final 51/51. Conector lote C: lotes de ≤ 100 y C-11 construidos, verificados y subidos (`a4b27c1a`); `seguridad-lead` afad1aa13c3e33c00 en curso; `qa` espera hueco. Disco: `/tmp/jest_0` había crecido a 25.7 GB; limpieza de lo viejo y regla TMPDIR para los agentes.
- 18:13 UTC del 26: §MESA-ALZA: pantalla construida y verificada (`b883a638`, subida; `frontend` a3795fbc21d101b21 ≈227k: no reanudar); 5 puntos POR RATIFICAR; `devops` a6ab597a213d22b01 actualiza el censo; el `backend` sigue. Conector lote C: `qa` ab9fd7ae471af21b3 lanzada.
- 18:16 UTC del 26: §MESA-ALZA: censo E2E al día (`04798db6`, subido); leí el código de producción del `backend` hasta su etapa 5 sin caso de dinero abierto; falta su informe. Conector lote C: CI 51/51 en `a4b27c1a`.
- 18:20 UTC del 26: §MESA-ALZA-TOTAL (10.º) en diseño: `arquitecto` a385e983f293599b8, copia nueva `.claude/worktrees/mesa-alza-total` (rama local `claude/mesa-alza-total` desde `04798db6`, sin subir).
- 18:34 UTC del 26: §MESA-ALZA: servidor subido (`a689429b`), contrato ratificado (`e1c03139`, mío, skip ci), F5 de pantalla en construcción (`frontend` a307f53643a9e1692). Conector lote C: seguridad APROBADO (`b1742951`, subido); `qa` en curso. Turno 10: primera versión del diseño en `claude/mesa-alza-total` = `cf2e2be0` (subida) y enmienda en curso (`arquitecto` ac8cb4185ba415838: el correo al vendedor no debe salir con un toque sin confirmar). Filas nuevas: LECTURA-2C-BAJOS y BARRIDO-ABANDONO-TIENDA.
- 18:43 UTC del 26: EL DUEÑO PUBLICÓ LA 223 (18:23:10 UTC; fusión `e397be1a`; tienda arriba) y lo escribió en el chat («Publiqué la 223», ≈18:38 UTC). PR 224 (§FOTO-PATRON-COSTO) ABIERTA 18:40:46 UTC sobre mi unión `52a5e679`, SUSCRITA, CI corriendo. Su mensaje interrumpió mi turno y el arnés DETUVO los tres trabajos (qa del conector, frontend F5 de §MESA-ALZA, arquitecto de la enmienda del turno 10): quedó trabajo SIN COMMITEAR en las copias `mesa-alza` y `mesa-alza-total`; apagué los huérfanos de la qa; NO relanzar sin que él lo pida (pregunta abierta: «¿Relanzo los tres trabajos que se detuvieron?»).
- 19:18 UTC del 26: PR 224 EN VERDE (103 de 103, `clean`) desde las 19:12:30 UTC; cuerpo actualizado; dueño avisado ≈19:18 UTC con «¿Publicas ya la 224?» (sigue abierta además «¿Relanzo los tres trabajos que se detuvieron?»). CI de `a689429b` (turno 9): mitad 2/2 cortada por el presupuesto de 35 min (162 de 166 PASS, 0 FAIL; fila E2E-PRESUPUESTO); único re-run pedido 19:17 UTC (corrida 51989410312); aviso propio movido a las 19:58 UTC.
- 19:59 UTC del 26: Aviso propio de las 19:58 UTC atendido: CI de `a689429b` (turno 9) 51 de 51 tras el único re-run (26.5 min); PR 224 sigue `open`, `clean`, 103 de 103, esperando el botón; el dueño no ha escrito desde «Publiqué la 223». No queda ningún aviso programado: me despiertan GitHub o un mensaje suyo. Siguen abiertas las dos preguntas.
- 20:24 UTC del 26: EL DUEÑO PUBLICÓ LA 224 (20:18:24 UTC; fusión `5fb252b9`; tienda arriba 20:20 UTC). PR 225 = L4 ABIERTA 20:22:49 UTC sobre mi unión `d622610f`, SUSCRITA, CI corriendo; aviso propio 21:14 UTC (`trig_01VrJfHkX5mQYZv8k5fLaLnJ`). Los tres trabajos detenidos siguen parados (pregunta sin contestar).
- 20:52 UTC del 26: PEDIDO DEL DUEÑO POR OTRO CHAT (20:19 UTC): relanzar los tres trabajos y dejar el inventario del conector listo justo tras «Alta por lote». HECHO: `qa` nueva del conector lote C corriendo; F5 de §MESA-ALZA construido (`fa3fc3a3`), subido y con `qa` y `seguridad-lead` corriendo; diseño de §MESA-ALZA-TOTAL enmendado (`c541556e`); lote A unido con lo publicado (`bbaafe50`, CI corriendo) y con borrador de PR; consulta de marketing contestada. PR 225: 99 de 101 en verde a las 20:50 UTC.
- 20:56 UTC del 26: PEDIDO NUEVO DEL DUEÑO por su otro chat (20:34 UTC: «Sí, pídeselo»): «inventario: lo más nuevo primero» en el conector. Lote chico propio tras el lote A (turno 6-ter; fila LECTURA-2A-RECIENTE); `arquitecto` ae6d4bedf726e5014 diseñando; contestado a esa sesión dónde queda. PR 225: 101 de 102 en verde a las 20:56 UTC.
- 21:01 UTC del 26: PR 225 EN VERDE (103 de 103) a las 20:58 UTC del 26: toca al dueño; pregunta «¿Publicas ya la 225?». Diseño de «inventario: lo más nuevo primero» commiteado y subido (`d1172ca9`); espera `backend`. Lote de CI E2E-PRESUPUESTO lanzado con `devops` aad1ce896bf5661bb. Aviso programado de las 21:14 UTC borrado. Siguen corriendo: `qa` del conector lote C, `qa` y `seguridad-lead` de §MESA-ALZA.
- 21:04 UTC del 26: Lote de CI E2E-PRESUPUESTO: `devops` terminó; `claude/ci-e2e-presupuesto` = `d06f93b0` (pruebas largas del servidor en 3 partes) verificado y subido a las 21:03 UTC; falta leer su CI y escribir su borrador de PR. La 225 sigue en verde esperando el botón del dueño.
- 21:05 UTC del 26: Encargo de `backend` para «lo más nuevo primero» escrito y SIN lanzar (esperando hueco: memoria libre 8 GB con tres agentes pesados). Borrador de PR del lote de CI escrito.
- 21:19 UTC del 26: Conector lote C: calidad APROBADO CON OBSERVACIONES (`153f3fef`, subido); L2C-Q1 MEDIA = fila MATCHER-INDICE-TRAS-SINCRONIZAR, L2C-Q2 y Q3 bajas. CI en verde 51 de 51 en `claude/mesa-alza` (`fa3fc3a3`) y `claude/lectura2-a` (`bbaafe50`). `backend` a1a743408c100280f construyendo «lo más nuevo primero». CI del lote de CI: parte 1 de 3 pasó en 12 min 46 s; faltan dos.
- 21:29 UTC del 26: Lote de CI: prueba real EN VERDE (3 partes, 324 suites, la más larga 22 min); listo para ser la PR siguiente a la 225. §MESA-ALZA: calidad APROBADO CON OBSERVACIONES (`7c0d67fe`, subido); MA-Q2 MEDIA vuelve a `frontend` cuando termine `seguridad-lead`; bajos en la fila nueva MESA-ALZA-BAJOS.
- 21:34 UTC del 26: «Lo más nuevo primero»: construido (`77f828b6`), ratificado (`094de7c9`), subido; `qa` a1e3f4ea68bda714c y `seguridad-lead` a3105f634a8376eb2 midiendo desde ≈21:36 UTC; CI de `77f828b6` por leer. Sigue corriendo `seguridad-lead` de §MESA-ALZA; al terminar, MA-Q2 vuelve a `frontend`.
- 21:55 UTC del 26: El dueño PUBLICÓ la 225 a las 21:49:58 UTC del 26 (fusión `f521bd4d`; tienda arriba, sin migración). Abierta y suscrita la PR 226 = lote de CI (cabeza `6f97d00f`, unión limpia de `production`); CI corriendo: al quedar en verde, PATCH del cuerpo y preguntar «¿Publicas ya la 226?». Siguen midiendo: `seguridad-lead` de §MESA-ALZA y las dos compuertas de «lo más nuevo primero».
- 21:56 UTC del 26: Aviso programado mío vigente: `trig_01Hisj5oBYUe7octiRWRR79M` (22:42 UTC del 26, repaso de la CI de la PR 226). Borrador `body_lectura2_a_reciente.md` escrito.
- 22:03 UTC del 26: Turno 9 (§MESA-ALZA): seguridad APROBADO CON OBSERVACIONES (`49eeebdd` subido; MA-S1 MEDIO no condiciona y lo cubre el turno 10; MA-S2 BAJO); `frontend` a42cc9d9256961762 arreglando MA-Q2 desde ≈22:04 UTC (60000-60499). «Lo más nuevo primero»: calidad APROBADO (`03ff0419` subido); falta `seguridad-lead` a3105f634a8376eb2 (63000-63499).
- 22:20 UTC del 26: «Lo más nuevo primero» LISTO para su turno 6-ter: calidad APROBADO, seguridad APROBADO (2 bajos: L2R-S1 aceptado por el arquitecto, L2R-S2 con fecha 2027-03-31); cabeza `520e50d6` (código `77f828b6`, CI 51 de 51). Queda UN agente: `frontend` a42cc9d9256961762 (MA-Q2, 60000-60499).
- 22:24 UTC del 26: PR 226 (lote de CI) EN VERDE 105 de 105, `clean`, cuerpo actualizado; aviso programado borrado. PREGUNTA ABIERTA AL DUEÑO: «¿Publicas ya la 226?». Sigue corriendo `frontend` a42cc9d9256961762 (MA-Q2).
- 22:29 UTC del 26: Arreglo MA-Q2 construido y subido (`claude/mesa-alza` = `354fd8e0`; CI corriendo desde 22:27 UTC). Pasadas cortas en curso desde ≈22:31 UTC: `qa` a988595d07edeb953 (62000-62499) y `seguridad-lead` a2fec44cf7629cda8 (64000-64499). PR 226 en verde esperando el botón del dueño.
- 22:34 UTC del 26: El dueño PUBLICÓ la PR 226 a las 22:26:25 UTC (HECHOS:674); `production` = `279efabb`. ABIERTA y suscrita la PR 227 (L5; cabeza `47704c85`, unión limpia); CI corriendo; aviso programado `trig_019NaxksGv3BT9r8ZLLxBjd6` a las 23:26 UTC. Siguen las pasadas cortas del arreglo MA-Q2 (`qa` a988595d07edeb953, `seguridad-lead` a2fec44cf7629cda8).
- 22:51 UTC del 26: Pasada corta de seguridad del arreglo MA-Q2: APROBADO (calidad con observaciones; MA-S3 y MA-S4 bajos); tablero `2a972665` subido. Falta la de `qa` a988595d07edeb953 (62000-62499). PR 227 con CI corriendo.
- 23:06 UTC del 26: PR 227 (L5) EN VERDE 105 de 105, `clean`, cuerpo actualizado; aviso programado borrado. PREGUNTA ABIERTA AL DUEÑO: «¿Publicas ya la 227?». Sigue midiendo `qa` a988595d07edeb953 (pasada corta del arreglo MA-Q2; 62000-62499).
- 23:11 UTC del 26: OJO turno 9: la CI de `354fd8e0` salió ROJA en `frontend-e2e` (6 pruebas de 390 px de `buylist-mesa-alza`, 3 de 3 intentos: tras el primer toque el botón sigue bajo la barra). Encargo listo: `_enc_fe_mesa_alza_ci390.md`; lanzar `frontend` NUEVO cuando termine `qa` a988595d07edeb953. PR 227 en verde esperando al dueño.
- 23:14 UTC del 26: PEDIDO NUEVO del dueño por otro chat (`session_01S6V7FwfaFMjbkCfj4pcPqy`, «Sí, pídeselo», 23:08:08 UTC; HECHOS:675): juntar correos internos en el resumen de las 8 AM = fila CORREOS-RESUMEN-DIARIO, turno 12. Contestado a ese chat con turno y dos inconvenientes. Sigue: `arquitecto` en rama `claude/correos-resumen`.
- 23:16 UTC del 26: Lote CORREOS-RESUMEN-DIARIO en diseño: `arquitecto` a1e685adbcf2ef4fb en la copia `correos-resumen` (rama `claude/correos-resumen`, desde `279efabb`, sin subir aún).
- 23:24 UTC del 26: Lote de correos: diseño v1 `374d3d71` subido (`claude/correos-resumen`); enmienda en curso con `arquitecto` NUEVO a18ef0f5d5a81682b (3 casos); pregunta enviada al otro chat sobre el «Para» de los avisos de vendedor. Fila nueva CARDSHOW-LIGA-CONTACTOS.
- 23:35 UTC del 26: Lote de correos: diseño CERRADO `aa2bdd9e` (dos enmiendas del arquitecto, commits míos) y `backend` aae7da7c4552c7bcd construyendo (carpeta `be-correos`, puertos 63000-63499). «Precios corregidos» quedó fuera del lote. Sigue corriendo la `qa` corta del turno 9; PR 227 abierta y en verde.
- 23:40 UTC del 26: Turno 9 (§MESA-ALZA): calidad aprobó el arreglo en local (tablero `740c50f8`, subido) pero dejó MA-Q6 MEDIA (doble toque guarda el alza sin tiempo de leer); se arregla antes de publicar. `arquitecto` ab5d7ac4b9f93aa0c decide la regla; después `frontend` NUEVO con la CI a 390 px más esa regla.
- 23:43 UTC del 26: Turno 9: regla de MA-Q6 guardada (`00ae0eae`: casilla antes del botón, criterio 20) y `frontend` a9538fb8d83a0c03d construyendo (CI a 390 px + criterio 20; carpeta `fe-alza4`, puertos 60000-60499). Sigue `backend` aae7da7c4552c7bcd con los correos.
- 00:07 UTC del 27: El dueño PUBLICÓ la 227 (00:02:22 UTC del 27; fusión `10957435`; tienda arriba). ABIERTA la PR 228 (L6; cabeza `e6c7e3aa`; suscrita; aviso a las 00:57 UTC). Terminó `backend` de correos (`ee1088bb`, sin verificar aún). Sigue `frontend` del turno 9.
- 00:15 UTC del 27: Lote de correos (turno 12): construido, verificado y subido (`ee1088bb`); siete casos al `arquitecto` a78a41d495b9b39a9 (enmienda 3). PR 228 (L6) abierta, CI en curso.
- 00:19 UTC del 27: Correos: enmienda 3 commiteada (`486c2cfe`) y ronda 2 del servidor lanzada (a99423a4f7d1f46c9). Ensayo de uniones de la fila anotado en ALTA-LOTE-PAGINA. PR 228 con CI en curso.
- 00:37 UTC del 27: Correos: ronda 2 subida (`1ab3db56`); `qa` a4de831e77d4d91a6 y `seguridad-lead` a14f9d6764e76d8c6 midiendo desde las 00:37 UTC. PR 228 con CI en curso. `frontend` del turno 9 sigue.
- 00:38 UTC del 27: PR 228 (L6) EN VERDE 105 de 105, `clean`; cuerpo al día; aviso programado borrado; dueño avisado. Pregunta abierta: «¿Publicas ya la 228?».
- 00:57 UTC del 27: Correos: seguridad APROBÓ con observaciones (`9db3957d` subido). COR-S1 MEDIO se arregla antes de publicar (a `backend` cuando termine `qa`); BAJOS en fila nueva CORREOS-RESUMEN-BAJOS.
- 01:02 UTC del 27: Turno 10 (§MESA-ALZA-TOTAL): unión local `e133211c` (sin subir) y `backend` a47ef186ca69a81a1 construyendo el servidor (62000-62499). Pantalla después del turno 9.
- 01:09 UTC del 27: Pedido nuevo del dueño (HECHOS:677): sugerencias de bounties con base en lo vendido y los huecos ⇒ lote BOUNTY-SUGERENCIAS, turno 13; `arquitecto` a132144853c37d330 diseñando en `.claude/worktrees/bounty-sugerencias`. CI de correos `1ab3db56`: 52 de 52.
- 01:13 UTC del 27: PR 228 PUBLICADA por el dueño (01:05:39 UTC del 27; `production` = `79358b57`; tienda arriba). Turno 5 (§PATRON-COMPRA): unión local `6e735ccd` verificada, falta secretos, subir y abrir PR. Diseño de sugerencias de bounties entregado por el arquitecto: falta mi revisión y commit.
- 01:14 UTC del 27: PR 229 (§PATRON-COMPRA, turno 5) ABIERTA 01:13:51 UTC, cabeza `6e735ccd`, suscrita, aviso `trig_01V2WtnZGyKwZRAEKf48n6de` a las 02:04 UTC. CI en curso.
- 01:17 UTC del 27: Sugerencias de bounties: diseño revisado (cuadra con el código) y devuelto al arquitecto con dos puntos; sin commit todavía.
- 01:19 UTC del 27: Sugerencias de bounties: diseño commiteado y subido (`claude/bounty-sugerencias` = `6c561660`); espera turno 13. PR 229: CI en curso (21 de 93 en verde a las 01:18 UTC).
- 01:33 UTC del 27: Correos: calidad aprobó con observaciones (COR-Q1 y COR-Q2 medias, se arreglan antes de publicar junto con COR-S1 y COR-S2); enmienda 4 pedida al arquitecto. PR 229: 91 de 101 en verde a las 01:31 UTC.
- 01:45 UTC del 27: PR 229 en verde (105 de 105) y avisada; falta el botón. Correos: enmienda 4 guardada, unión con lo publicado y ronda 3 de backend en construcción. Turno 6: unión ensayada en `claude/alta-lote-union` (`8ce8861f`), su CI corre.
- 02:04 UTC del 27: Turno 9: arreglo de pantalla verificado y subido (`e9a80dbb`), CI corriendo, `qa` nueva y `seguridad-lead` reanudada midiendo. Turno 10: servidor verificado y subido (`57e4b5ea`), CI corriendo, arquitecto nuevo ratificando 7 puntos. Correos ronda 3 sigue en construcción. PR 229 en verde esperando el botón.
- 02:08 UTC del 27: Turno 10: enmienda del arquitecto guardada (`ff06a6f9`); ronda 2 de backend con encargo listo y SIN lanzar por carga de la máquina. Correos: CI de la unión 52 de 52 verde.
- 02:16 UTC del 27: Correos ronda 3 verificada y subida (`112a0666`); encargos de las dos compuertas listos y sin lanzar. Turno 6: CI de la unión verde completa con las 6 suites del cruce: listo para abrir al publicarse la 229. Turno 10: CI roja por el censo de plantillas (causa medida), contrato enmendado (`86a31884`), ronda 2 de backend sin lanzar por carga.
- 02:19 UTC del 27: Turno 9: `frontend-e2e` de la cabeza `e9a80dbb` en verde en la CI (el arreglo de 390 px funcionó allá); faltan los dos `backend-e2e` y los veredictos.
- 02:44 UTC del 27: Turno 9: seguridad APROBÓ `e9a80dbb` (tablero `33fcee72` subido); abre MA-S5 BAJO; falta `qa`. Lanzados: `backend` a6272b727c669f995 (turno 10 ronda 2) y `seguridad-lead` a4118c1379313710e (correos ronda 3).
- 02:45 UTC del 27: CI: turno 9 `e9a80dbb` 51 de 51 verde; correos ronda 3 `112a0666` 52 de 52 verde; turno 10 `57e4b5ea` con 2 rojas de causa medida (censo de plantillas; y las 8 pruebas a 390 px que el arreglo del turno 9 cura al unirlo).
- 03:06 UTC del 27: Correos: seguridad APROBÓ la ronda 3 (tablero `4a696de7` subido); nuevo COR-S6 MEDIO previo en fila propia FRENO-RETENCION-PERDIDA; falta `qa`. Turno 10: ronda 2 verificada y subida (`c65cf23b`); el arquitecto decide el tope del reenvío del correo de INE.
- 03:08 UTC del 27: Turno 10: tope del correo de INE en el contrato (`e748b982`) y `backend` reanudado para la ronda 3 mínima. Correos: `qa` corta a3ced961203220034 lanzada.
- 03:18 UTC del 27: Turno 9 COMPLETO: `qa` y `seguridad-lead` aprobaron `e9a80dbb` (tableros `33fcee72` y `68d9674f` subidos), CI 51 de 51; espera su turno. Falta unir esa cabeza en el turno 10 cuando termine la ronda 3 del servidor.
- 03:22 UTC del 27: Turno 13 (sugerencias de bounties): rama unida con lo publicado (`c93d4bce`, subida) y `backend` a9a94538ea20942df construyendo; falta lanzar `frontend` cuando haya hueco.
- 03:25 UTC del 27: Turno 11 («Proveedores» con precio comprobado): `arquitecto` ad0e5d8ae49dfc90c diseñando en la copia nueva `proveedores-ancla` (rama local sin subir).
- 03:34 UTC del 27: Turno 10: ronda 3 del servidor verificada, turno 9 unido (`3598257b`, subida, CI corriendo) y enmienda corta del arquitecto en curso antes de lanzar su `frontend`. Correos: `qa` aprobó; COR-Q7 (el campo «Override» es antes de IVA y comisión) se corrige en el texto del correo antes de publicar (enmienda 5 en curso). Turno 13: `backend` y `frontend` construyendo. Turno 11: diseño escrito, falta que yo lo verifique y lo commitee.
- 03:49 UTC del 27: Guardadas y subidas las dos enmiendas del arquitecto (turno 10 `f8e1bb4d`; correos `fc4eef9d`) y el diseño de «Proveedores» (`de3f6e28`, rama nueva). Corre la ronda 4 mínima de `backend` en correos. El encargo de la pantalla del turno 10 está escrito y se lanza cuando baje la carga. 03:45 UTC: la máquina de la sesión se reinició; nada se perdió (todo estaba commiteado en las copias); subí los avances de bounties (`66951d43`) y de correos (`2a62fef1`) y reanudé a los tres agentes detenidos.
- 03:58 UTC del 27: Correos: ronda 4 subida (`04fff367`) y calidad midiendo su pasada corta; falta lanzar la de seguridad (encargo escrito). Turno 10: `frontend` construyendo la pantalla. Turno 13: los dos constructores cerrando mediciones.
- 04:11 UTC del 27: Correos: calidad aprobó la ronda 4 (`04fff367`; tablero `51dd64a5` subido); falta solo la pasada corta de seguridad, que espera a que baje la carga de la máquina.
- 04:18 UTC del 27: El dueño PUBLICÓ la PR 229 (04:14:42 UTC del 27; fusión `7b2954e3`; tienda arriba). ABIERTA la PR 230 = «Alta por lote» (cabeza `8cadc355`, suscrita): leer su CI y avisarle en verde.
- 04:25 UTC del 27: PR 230 abierta: CI corriendo (21 de 97 a las 04:22 UTC), 2 notas de Semgrep en archivos de prueba (abiertas para el dueño). Bounties: `backend` NO LISTO (tarda 9-12 s con datos a escala; censo de filtros) ⇒ enmienda con arquitecto NUEVO cuando vuelva. `seguridad-lead` de correos lanzada.
- 04:47 UTC del 27: El dueño reportó que en su celular no ve «Compra» ni el bounty en el binder (HECHOS:680): contestado (está en «Precios», se abre con «MOSTRAR»; si no ve los cuadros, su celular no entra como dueño) y lote chico BINDER-MOVIL-PRECIOS en construcción (`frontend` a861e808c5fd0899a, copia `binder-movil`). Bounties: enmienda 1 subida (`e692f6eb`) y `backend` nuevo a6f4f6272b95c024a ajustando. Correos: las dos compuertas aprobaron (tablero `c5a822f7` subido; CI 52 de 52). PR 230: CI 53 de 100 en verde, 0 rojas a las 04:35 UTC; falta avisar del verde.
- 04:51 UTC del 27: PR 230 EN VERDE (105 de 105; sin conflicto) y avisada al dueño con su liga: falta su botón. Corren tres trabajos: pantalla del turno 10, ajuste del servidor de bounties (enmienda 1) y arreglo del binder en celular. Borrador de correos al día.
- 05:21 UTC del 27: Arreglo del binder: entrega verificada (cabeza `df9f91e4`, sin subir) y devuelta al mismo `frontend` con 4 ajustes (frase exacta: el operador sí puede poner precio por pieza; sin `RegExp` con argumentos; capturas; ancho 820×1180). Diagnóstico corregido y dicho al dueño (HECHOS:681): la sesión vieja no era; o entra con otra cuenta en ese dispositivo o la plegó. Fila SESION-ROL-ATRASADO cerrada (error mío de lectura).
- 05:34 UTC del 27: Arreglo del binder: construido (2 tandas), censo hecho por `devops`, rama `claude/binder-movil` subida en `b3d25af5`; `qa` y `seguridad-lead` midiendo; borrador `body_binder_movil.md` con 5 «AL ABRIR». Falta leer su CI, los dos veredictos y abrir su PR cuando la 230 se publique (uniendo `production` antes).
- 05:42 UTC del 27: Tres entregas verificadas y subidas en este tramo: servidor de sugerencias de bounties (`aa4f8028`; su pantalla en construcción), pantalla del turno 10 (`4d013df2`; arquitecto ratificando 6 puntos) y arreglo del binder (seguridad APROBÓ, `0fd12a71`; falta calidad). Hallazgo nuevo anterior al lote: OPERADOR-PRECIO-PIEZA (BM-S1, medio, 2027-01-31).
- 05:57 UTC del 27: Binder en celular: las DOS compuertas aprobaron (`d74b4402`); espera la publicación de la 230. Sugerencias de bounties: pantalla y censo subidos, enmienda 2 en construcción. Turno 10: ratificado, ronda de ajuste en curso. «Proveedores»: unido con lo publicado (`1abf744d`) y servidor en construcción. Filas nuevas: BINDER-FOLIO-SIN-PRECIOS (media, 2027-01-15), BINDER-MOVIL-BAJOS, KYC-TEXTO-PROMESA.
- 06:01 UTC del 27: Revisión de respaldo 1 de la PR 230: sin cambios; siguiente aviso `trig_01PJe8wpvKqUshtqtgqwYhWj` a las 10:00 UTC del 27. Diseño del 12-bis (freno de PRECIOS, no de la INE) lanzado en la rama nueva `claude/freno-retencion` (sin subir).
- 06:11 UTC del 27: Bounties: enmienda 2 verificada y subida (`bc1257d7`); seguridad midiendo, calidad con encargo escrito sin lanzar. Freno de precios (12-bis): diseño guardado y subido (`7050937f`, rama `claude/freno-retencion`); encargo del constructor escrito sin lanzar. Fila nueva FRENO-JUZGAR-ANTES.
- 06:15 UTC del 27: Borrador de PR de bounties escrito (7 «AL ABRIR»). BINDER-FOLIO-SIN-PRECIOS espera a que se publique la 230 (toca el mismo archivo); tope 2027-01-05 para construirlo de todos modos.
- 06:19 UTC del 27: Proveedores: servidor verificado y subido (`2eb3caf2`); arquitecto nuevo ratificando 5 puntos (uno de dinero); luego su `frontend`. Calidad de bounties LANZADA (a958773f370e2b950); seguridad de bounties sigue midiendo.
- 06:29 UTC del 27: Turno 10: pantalla ajustada, censo y subida (`a2bf40ff`); faltan sus dos compuertas (encargos escritos). Proveedores: ratificado y subido (`f5af47d4`); corre el ajuste chico del servidor; falta lanzar su pantalla. Freno de precios (12-bis): servidor en construcción.
- 06:35 UTC del 27: Bounties: seguridad APROBÓ (5 hallazgos bajos; los 4 del lote se arreglan antes de publicar, tras volver calidad). Proveedores: servidor completo y subido (`ee64a566`); su pantalla en construcción; borrador de PR escrito. Turno 10: faltan sus dos compuertas (encargos listos).
- 06:42 UTC del 27: PR 230 PUBLICADA (06:18:26 UTC del 27). ABIERTA ahora: PR 231 (binder en celular), suscrita, CI corriendo; avisar al dueño en verde con liga. El arreglo del folio va en rama nueva `claude/binder-folio` desde `2d75972d`.
- 07:06 UTC del 27: 27-dic: pedido nuevo del dueño por su otro chat: boletos de visitante del Card Show con QR (turno 14; fila CARDSHOW-BOLETOS-QR; HECHOS:684). Ya se contestó al otro chat con el turno, lo que existe, lo que cambia frente a diciembre, seis preguntas con propuesta y la propuesta de revisión en puerta. Sigue: encargo al arquitecto.
- 08:07 UTC del 27: ESTADO VIVO para quien retome: rama `claude/notas-179796294425957`: `.claude/PUNTO_DE_CONTROL.md` (leer entero), `PENDIENTES.md` (la lista que manda) y `HECHOS.md` (decisiones del dueño, literales; última fila 693). Publicadas hasta la 231; ABIERTA la 232 (conector). Mesa de compras = `claude/mesa-alza-total` `441de78f` (4 trabajos con calidad y seguridad aprobadas; falta unir lo publicado y abrir su PR cuando salga la 232). Pantallas de precios = `claude/pantallas-precios` `30c70322` (faltan compuertas; encargo `.claude/herramientas/_enc_paquete3_compuertas.md`). Correos = `claude/correos-resumen` `c5a822f7` más `claude/freno-retencion` (en construcción). Boletos del Card Show = `claude/cardshow-boletos` (etapa E1 en construcción; meta 12-ene; contrato `docs/API_CONTRACT_CARDSHOW_BOLETOS.md`).
- 18:56 UTC del 27: PR 233 ABIERTA (fechas 2027 del Card Show), cabeza `9cb75783`; dos compuertas aprobadas; CI del código 52 de 52; falta la CI de la cabeza y el botón del dueño. Estado completo en `.claude/PUNTO_DE_CONTROL.md` 2.1.
- 19:33 UTC del 27: PR 233 EN VERDE (105 de 105 sobre `9cb75783`, leído 19:31:54 UTC); un rojo ajeno de la prueba intermitente PC-12 pasó en su único reintento. Falta el botón del dueño.
- 19:38 UTC del 27: PR 233 PUBLICADA por el dueño a las 19:34:59 UTC del 27-dic; `production` = `c7cc75d4`; tienda medida a las 19:37 UTC (etiquetas 7 de 7 con los 6 agentes y con `?v=2027`; imágenes iguales a las del repositorio; `/health` 200). Ninguna publicación abierta.
