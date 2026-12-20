# STATUS.md — fotografía del estado (máx. 150 líneas, se sobrescribe; nunca bitácora)

> Reemplaza a `BACKEND_NOTES`, `FRONTEND_NOTES`, `DEVOPS_NOTES`, `PENTEST_NOTES`, `SECURITY_NOTES` y `TECH_DEBT`
> (congelados en `docs/archive/` el 2026-11-06). Cada rol **sobrescribe solo su sección**. Lo cerrado sale; la historia
> está en git. Toda fila lleva fecha de medición; sin fecha = **NO MEDIDO**.
## Infra y arranque (devops) — medido 2026-11-06
- **Producción**: frontend en Vercel, backend + Postgres 16 + Redis 7 en Railway. Publica **solo `production`**.
  Healthcheck `GET /api/v1/health`. No hay staging (blanco de seguridad = local).
- **Local con Docker**: `./scripts/dev-up.sh` (infra) · `./scripts/dev-up.sh --apps` (+ apps) · `./scripts/dev-down.sh`.
  Genera secretos locales; nunca usa valores del repo.
- **Local sin Docker** (ruta nativa, la de los gates): `./scripts/stack-native.sh up` (`--gate` fija el sha servido). I-7 de qa CERRADO 2026-11-23: la paridad del cliente Prisma ya no depende de la variante de awk ni de líneas vacías seguidas (`_prisma_sin_formato`; canario `check-stack-prisma-client.sh` caso 13, VERDE 28/28 con mawk 1.3.4, rojo sobre e6d731fa; `up --seed` ⇒ health 200). NO MEDIDO: gawk y busybox awk (no instalados aquí).
- **Reversa AE-8 `first_edition`** (2026-11-27, DECISIONES §AUTO-ENLACE 16): `scripts/rollback-first-edition.sh` (simulación por
  defecto; `--apply --confirm <huella> --backup-dir`). Correrlo con el código NUEVO aún arriba y `auto_link_enabled=off`, ANTES de
  revertir a 9091542a. Medido en BD local: Prisma de 9091542a 9/16 modelos legibles antes → 16/16 después; 2.ª corrida = 0.
- **Puertos**: local front 3000 · back 3001 · PG 5432 · Redis 6379 · S3 9000; stack efímero (DAST/E2E real) front 3010 · back 3011. Server de Next → backend ahí (2026-12-01): `scripts/staging-api-loopback.js` precargado en el front reenvía su `localhost:3011` a `backend:3001` (antes ECONNREFUSED; medido: health 200, `/sitemap.xml` 200 con 12 fichas, sobrevive a reiniciar el front).
- **Pruebas**: `cd backend && npm test` (jest) · `npm run test:integration` (Postgres real) ·
  `cd frontend && npm test` (vitest) · `npm run test:e2e` (Playwright).
- **CI** (`.github/workflows/ci.yml`): backend, frontend, E2E, SAST (semgrep, gitleaks, trivy, npm audit), DAST (ZAP) y
  ~30 candados en `scripts/check-*.sh`, cada uno con su canario. `doc-size` excluye `docs/archive/` y (DOC-SIZE-PNG,
  2026-12-10) las imágenes binarias: extensión de imagen **y** byte NUL en los primeros 8000 B; un texto renombrado o un
  .md con NUL se sigue midiendo. Medido: `--against-ref 456da3d3` y `97b58c90` rc=0; .md a tope+1 rc=1; canario 54/54 (N=2).
- **`backend-e2e` en 2 partes** (E2E-PRESUPUESTO, 2026-12-09, DEVOPS_NOTES §102.3): los cortes a 35 min eran runner lento
  (×1,4 uniforme, 0 FAIL, specs saliendo hasta el final), no cuelgues; suite en un proceso al ≤5 % de sus techos de tiempo
  y heap. Matriz `jest --shard=i/2`, 35 min por parte, `e2e-ok` exige las 2 partes. Estimado 12-19 min/parte; NO MEDIDO en Actions.
- **Chromium en CI** (CI-APT-LOCK, 2026-11-06): los 5 pasos que lo instalan llaman a `scripts/ci-install-chromium.sh`
  (espera el candado de apt del runner, `DPkg::Lock::Timeout` 300 s, backoff 30/60 s); candado `check-chromium-install.sh`.
- **Worktrees de agentes** (2026-12-02): enlazar dependencias SOLO con `scripts/link-worktree-deps.sh <wt>` (relativo, `ln -sfn`,
  idempotente; `--check` ⇒ rc 1 si hay `<app>/node_modules/node_modules`). El enlace absoluto anidado lo crea un `ln -s` a mano
  repetido sobre un enlace a directorio (reproducido); ningún script/Dockerfile/CI/postinstall lo crea; `npm ci` limpio: 0.
- **§FOTO infra** (2026-12-11, contrato ababbb48 FT-27, cierra la parte devops de FO-S2): `.env.example` con `PHOTO_KEEP_ERRORS=false` por defecto y
  `PHOTO_ERRORS_BUCKET=` (bucket R2 privado propio, sin dominio público); `ANTHROPIC_API_KEY` vacía (secreta, solo Railway). Censo env VERDE (82 leídas,
  24 en baseline). CI no necesita llave (proveedor simulado; ningún workflow la recibe). Estado en R2 y Railway: **NO MEDIDO**.
  **PASOS DEL DUEÑO (en orden; no se pide ninguna llave por chat):** 1) Cloudflare > R2 > Create bucket, p. ej. `tcghunt-photo-errors`; NO conectar
  dominio ni activar «Public access» (Settings debe decir «Not allowed»). 2) Ese bucket > Settings > Object lifecycle rules > Add rule `borrar-7d`,
  SIN prefijo (todo el bucket), «Delete uploaded objects» tras 7 días > Save. 3) Credenciales: R2 no ofrece «solo escritura»; lo mínimo es un token
  «Object Read & Write» limitado a los buckets que usa el backend (hoy el backend reutiliza `S3_ACCESS_KEY_ID`; una llave propia de este bucket exige
  variables nuevas en el contrato ⇒ arquitecto). 4) Probar la regla: subir un archivo de prueba y confirmar a los 8 días que desapareció (o, más
  rápido, regla temporal de 1 día, comprobar el borrado y volver a 7). 5) Solo entonces, Railway > servicio backend > Variables: `PHOTO_ERRORS_BUCKET` =
  nombre del bucket y `PHOTO_KEEP_ERRORS=true` > Deploy. **Llave de IA:** console.anthropic.com > API Keys > Create key (y fijar ahí un límite de gasto
  mensual) > pegarla SOLO en Railway > servicio backend > Variables > `ANTHROPIC_API_KEY` > Deploy. Nunca en el repo (público), GitHub Secrets ni chat.
- **§LECTURA + §LECTURA-MCP conectividad** (2026-12-12, API_CONTRACT_LECTURA §4 + _MCP §6; local, sin publicar): los únicos rewrites
  del sitio son **4 reglas EXACTAS** en `frontend/next.config.mjs` (`LECTURA_RUTAS`): `/api/lectura/ventas|finanzas|mas-vendido|mcp` →
  `NEXT_PUBLIC_API_BASE_URL/lectura/<misma>`, sin `:path*` (B1/LEC-S1); prod no-https ⇒ build rojo; middleware fuera. Candado
  `check-lectura-rewrite.sh` (55 variantes de traversal/vecinas, 24 desde `/api/lectura/mcp`) + canario 40/40 (19 mutaciones + control, N=2).
  Medido con `next build` rc 0 + `next start` + eco local: `POST` JSON-RPC de 200 B, 16 383 B y 16 384 B llega como `POST` a
  `/api/v1/lectura/mcp` con cuerpo idéntico (sha256) y `Authorization`, `Content-Type`, `Accept`, `Mcp-Session-Id`, `MCP-Protocol-Version`
  intactas (13/13 ×3); `no-store`/`noindex` de la respuesta = los del backend. `lectura-probe.sh` VERDE contra local: MCP sin token 401 JSON
  `no-store` + `WWW-Authenticate: Bearer`, `GET` 405 `Allow: POST`, `/mcp/x`, `%2e%2e`, `..`, `%2f` ⇒ 404. **`/api/lectura/mcp/` ⇒ 308 a
  `/api/lectura/mcp`** (barra final de Next, sin proxy; el contrato §6 dice 404 ⇒ arquitecto/qa). Streaming: no lo prevé el contrato; si
  llegara, `next start` lo pasa sin gzip y lo bufferiza con gzip. Producción hoy: `POST /api/lectura/mcp` ⇒ 404 HTML (sin publicar), `server:
  Vercel`, sin `cf-ray`. **NO MEDIDO:** WAF/bot-protection/caché de Vercel ante las IPs de Anthropic (`160.79.104.0/21`, `153.61.208.0/20`),
  límite de cuerpo en el borde, LMCP-13 en producción (tras publicar: `./scripts/lectura-probe.sh`; con token solo si `LECTURA_TOKEN` está en
  el entorno). **IP:** `req.ip` = salida de Vercel ⇒ el tope 10 fallos/10 min es compartido con el conector (el de 120/h es por token).
- **Dependencias** (SC-5, 2026-12-02): next/eslint-config-next 15.5.29; `qs` override `~6.16.2`. `npm audit --omit=dev`: front
  1→0, back 4→2. Queda `@nestjs/core` ≤11.1.17 (GHSA-36xv-jgw5-4q75): solo se arregla en 11.1.18+, mayor (hoy 10.4.22) ⇒ arquitecto.

## Seguridad — hallazgos ABIERTOS (seguridad-lead) — 3.ª compuerta §PRECIO-EVIDENCIA L1 sha b022a82a (delta d7deb282..b022a82a: 5 ficheros backend +323/−37, frontend 0): seguridad APROBADO CON OBSERVACIONES (0 críticos/altos; C-A media) · calidad APROBADO CON OBSERVACIONES
- Medido local (BD/Redis propios, copia, llave PPT sin definir, PPT simulado, 0 créditos). Base en mi copia: unit 167/167, e2e `price-evidence-*` 65/65. Mutación: volver a la rama vieja de `if (fuse)` ⇒ D1(a) y D1(b) rojas (2/29); quitar la llamada del resolver dejando comentario ⇒ prueba AST roja (1/10).
- Cierre (mismos PoC): EV-S7 CERRADO: `coherente` ayer + 6000→500000 + fusible por conteo, `on`: referencia 6000 (la previa; antes 500000), veredicto `sospechosa`, ancla de compra = la de ayer, cotizador `POST /buylist/quote/batch` por HTTP 334 cts MXN (con el market sería 4,635,000); (b) `respaldada` fuera de ±10 % igual; (c) dentro de memoria publica 500000 (A19c); (d) `sin_respaldo` ayer ⇒ mid 6000; (e) A12 ⇒ sigue cortada, 1 alarma; `shadow` y `off` 500000 como hoy. EV-S9 CERRADO: sin `content-length` y con `content-length` mentiroso lee 2048 KB y corta (antes 401 MB). EV-S1 6000/6000 (congelada intacta), EV-S2 10 llamadas con tope 10 (+0/30 sobre tope con 2 sets, 0/30 con 20 reservas paralelas, PPT 500 ⇒ 10), EV-S3 6000, EV-S4 `null`, EV-S5 sin promoción en reentrada: todos siguen CERRADOS. EV-S6 CERRADO (EV-S9). EV-S10 y EV-S11 BAJAS sin cambio (el delta no los toca).
- EV-S8 PARCIAL, deuda REDUCIDA (BAJA, backend, caduca 2027-01-31): mis seis saltos antiguos y los de formato (partida en 2 líneas, alias, desestructurado, `INSERT/UPDATE/DELETE`, anidada, script en `scripts/` y `prisma/`, comentario) ya se detectan (20 variantes, 14 detectadas). SIGUEN pasando sin ponerse roja la prueba (`pricing.evidence-writers.spec.ts`): clave dinámica `tx['price'+'Reference']`, `tx[k]`, plantilla y `(p as any)[model]` (4); SQL armado por concatenación o tabla en variable (2); `COPY`; `.sql` (fuera de alcance, nadie los ejecuta desde el código).
- C-B BAJA (backend, 2027-01-31): la clasificación es por NOMBRE de función: una escritura NUEVA dentro de una exenta (p. ej. segundo `priceReference.create` en `applyManualOverride`) da la misma clave ⇒ prueba verde (medido); y `callsEvidencePoint` acepta la llamada con resultado ignorado y en rama muerta (`if (false)`) (medido; en otra función sí falla). Cierre: contar escrituras por función exenta o exigir que el resultado alimente el valor escrito.
- C-A MEDIA (backend; recomiendo cerrar antes de publicar; si no, dueño+caducidad 2027-01-31, candado: alarma si una fila con veredicto guardado pierde `high`): con `high` ausente la clase local es `coherente` (`price-evidence.ts:46-51`) y el fusible por conteo NO rescata, porque `pv` cae a la clase de hoy. Medido con `on` (5 filas, market 5000 USD, mismo set): `sospechosa` congelada ayer ⇒ publica 500000 cts y el cotizador ofrece 4,635,000 cts MXN (vs 55,620 en corte, 83×) con y sin fusible; `respaldada` fuera de memoria igual (2/2); `sin_respaldo` ayer sin fusible ⇒ se descorta el corte y sube a 500000 (con fusible por conteo sigue cortada). Fusible por llegada: de 30 filas con `high` ayer pierden 2 o 3 ⇒ 0 alarmas y la fila queda en 500000; 5 ⇒ 1 alarma pero igual 500000. NO cae en H6 (que habla de filas que nunca tuvieron `high`: 0/45,849): aquí es la TRANSICIÓN de una fila con veredicto guardado. Precondición real: TCGCSV entrega `highPrice` nulo en filas concretas (hoy 0 observado); el umbral de 90 % deja pasar hasta 10 % del feed. Exposición: por fila, hasta su market (máx. visto 9200 USD). Cierre: si el previo es de corte/`sospechosa` y hoy falta `high`, conservar el veredicto previo (o `sospechosa`).
- Regresión (delta no toca estos módulos: `git diff --stat` solo service rama fuse, `ppt-api.client`, pruebas): authz estado dueño 200 / operador 403 / cliente 403 / anónimo 401; PUT del modo por operador 403; `ppt_evidence_daily_credits`, `price_evidence_max_suspects`, `price_evidence_owner_set` (camel, snake, anidado, `__proto__`) ⇒ 422 y valores intactos (900/5000); presupuesto exacto bajo carrera; falla cerrada por fila/por set sin cambio (e2e 65/65). Calidad: rama fuse legible y probada (D1 a–f, 4 mutantes de ayer + 2 de hoy muertos); servicio ~1030 líneas, deuda de partirlo ya anotada (no bloquea).
- Vigentes previos: BC-S4/S5/S6/S7, AF-S1/S2, PA1-S1/S2/S3, PPT-S8/S7, FRENO-S4/S3/S2 (2027-01-31); aceptados PPT-S5, FRENO-S1; H7 (contrato). NO MEDIDO: freno reteniendo un candidato real y pieza propia real en el PoC de EV-S7 (solo ancla y referencia; el e2e de los autores lo cubre), Semgrep, PPT/TCGCSV reales, error JS en el escritor, agotar el pool con el cotizador, carrera barrido↔venta, medianoche CDMX (día UTC), XFF del edge, `gitleaks`, suite completa 307/307.

## QA (qa)
- **sha `b022a82a` (delta `d7deb282..b022a82a`: 5 ficheros backend; frontend 0 líneas, medido) · §PRECIO-EVIDENCIA L1, 3.ª compuerta: APROBADO CON OBSERVACIONES (qa; seguridad-lead aparte).** Árbol principal, PG 55532 (+55533 para la 2.ª parte), Redis 56479, PPT/TCGCSV simulados, llave sin definir. Panel admin y frontend: sin cambios, vale lo medido en la 2.ª compuerta (`d7deb282`).
- **Regresión [MEDIDO]:** backend jest 687/687 suites (11,933), tsc 0, lint 0, doc-size verde. Integración COMPLETA en BD limpia como CI (`--shard=1/2` y `2/2`, 6 GB, cada parte con SU Postgres): 154/154 + 153/153 = 307/307 suites; 2,336 + 3,176 = 5,512 pruebas verdes, 2 omitidas; 0 rojos. Una corrida en un solo proceso se queda sin memoria a los 6 GB tras 243 suites (por eso CI la reparte); un rojo de rendimiento (`piso-costo-rendimiento`) bajo carga de otra compuerta pasó en la corrida limpia.
- **A19 (a)–(e) y A12, mutaciones en copia del árbol (rojo comprobado y restaurado a verde; `git status` limpio):** fusible a la línea vieja ⇒ D1(a) y D1(b) rojas (2 de 65; (c)(d)(e) son controles que siguen verdes); sin `Math.min` del tope ⇒ D4 roja; lector por trozos revertido a `res.text()` ⇒ unitaria EV-S9 del cliente PPT roja; prueba AST: 6 casos rojos al romper cada detector (1+2 llamada/alias, 2 desestructurado, 3 SQL, 4 anidada, 5 alcance solo `src/`, 6 llamada por texto) y un escritor nuevo sin clasificar en `src/`, `prisma/` y `scripts/` ⇒ roja las 3 veces.
- **O2 CERRADO** (el e2e D4 caza quitar el tope). **O1** (761 filas `1st Edition` sin variante PPT) sigue abierta: el contrato la declara H7; backend, 2027-01-31.
- **Diferencial en HEAD [MEDIDO, 2 sets, 10 cartas, 6 días, día 4 con fusible]:** `off` vs `origin/production` 0 diferencias; `shadow` 0 diferencias de dinero (solo 10 filas de evidencia y 12 de auditoría); `on` solo difiere en Umbreon y en la sospechosa nueva del día del fusible: producción publica 500 USD (pieza propia 1,292,300 centavos), con `on` queda la referencia previa (50 USD; pieza 130,200).
- **Calendario [N=1 por caso]:** la corrida 3 promueve a `on`; un día con fusible no cuenta (promueve el día 4 y sale 1 aviso «hoy no se aplicó la revisión nueva»); un solo set no cuenta; el dueño que toca el modo se lo queda 5/5 días. Correos y textos: el delta no los toca.
- **Mi fallo 1/2 explicado:** era mi guion, no el producto. Mi `UPDATE "PriceReference" SET "capturedDate" = "capturedDate" - 1` choca con la clave única según el orden físico de las filas (`23505`). Guion original: con carga (carga ≈ 3.5, fusible de la otra compuerta) 10/10 fallan; sin carga propia (carga ≈ 1.5, otra compuerta) 5/10; con el desplazamiento en dos pasos 10/10 pasan y 0 diferencias en la comparación.
- **NO MEDIDO:** universo entero en BD, graduadas/sellado/auto-enlace en el diferencial, PPT y correo reales, cola BullMQ, EN en navegador, carga con 41,939 filas, el panel admin en esta versión (frontend idéntico, no repetido).

## Deuda técnica activa (todas las secciones)
| ID | Qué | Dueño | Medido | Cierre |
|---|---|---|---|---|
| **DT-API** | `frontend/src/lib/api.ts` monolítico: **396 628 bytes**. Dividir por dominio (`lib/api/{catalog,orders,vault,buylist,admin,auth,marketing}.ts`) con un `index.ts` que re-exporte para no romper imports | frontend | 2026-11-06 | `wc -c frontend/src/lib/api.ts` < 20 000 y suite vitest verde |
| **DT-DOCS-PARIDAD** | ~35 pruebas de paridad (mocks↔contrato, enums, TECH_DEBT, DESIGN_SYSTEM, PROJECT) y 3 scripts de CI leen `docs/archive/` (congelado). Ya no detectan deriva contra el contrato vivo | arquitecto + backend + frontend | 2026-11-06 | `git grep -l "docs/archive\|'archive'" -- backend/test frontend/src scripts` vacío, con fuentes ejecutables (enums en código) |
| DT-I18N | `messages/es.json` y `en.json` gigantes: partir por scope (`i18n/message-scopes.ts` ya existe) | frontend | NO MEDIDO | tamaño por fichero < 100 KB |
| DT-FIXTURES | `fixtures.ts` / mocks grandes en `frontend/src/lib/mock/` | frontend | NO MEDIDO | — |
| TL-CTA-* | Fichas abiertas del techlead sobre «cuenta con solo el correo» (16, 17, 19, 20, 22, 23) | backend + frontend | 2026-11-04 | ver `docs/archive/TECH_DEBT.md` §CTA |
| TL-MKT2-3…8, TL-MKT3-3/4, TL-MKT4-1…5 | Deuda del stream de marketing (edad del dato servidor→cliente, sellos de OPS) | varios | 2026-10-31 | ver archivo |
| TL-A2-2 | Cajón: la segunda lectura (`stamped=true`) se trunca (`VariantDrawer.tsx` ~L178, ~L426) y no se avisa al admin | frontend | 2026-11-06 | aviso «Mostrando las primeras n» + prueba |
| TL-ALTA-1 | Sin foco/aviso de error en la captura de idioma/versión: `useIdsCapture.ts:73,79`, `ids-capture.ts:145,161` (y ficha original) | frontend | 2026-11-06 | ver `docs/archive/TECH_DEBT.md` TL-ALTA-1 |
| Registro histórico | 172 filas en `docs/archive/TECH_DEBT.md` (sin re-medir): se migran aquí **solo** al tocar su módulo | dueño del módulo | 2026-11-06 | — |

## Backend (backend) — 2026-12-21 · §PRECIO-EVIDENCIA L1 ronda D (EV-S7..S9, QA O2) · local, sin push · pendiente 3.ª compuerta qa + seguridad-lead
- Etapas previas: A `9ba52c4`, B `846df410`, C `d7deb282`. Ronda D (este commit): sin migración ni cambio de contrato.
- D1 EV-S7: bajo fusible «rigen los de ayer» = solo un veredicto de corte de ayer, o una `respaldada` que `memoryHolds` sostiene con el market de HOY; lo demás lo manda la clase local de hoy (`coherente`/`mercado_bajo` de ayer ya no absuelven un salto; sospechosa ⇒ `sospechosa`, congelada con `on`). `price-evidence.service.ts` (rama `if (fuse)`). Pruebas rondaB D1(a..f) (a y b vistas en rojo).
- D2 EV-S8: `test/pricing.evidence-writers.spec.ts` reescrita sobre el AST de TypeScript (receptor cualquiera, alias, desestructurado, partida en 2 líneas, SQL crudo, escritura anidada por relación, alcance src + prisma/*.ts + scripts, y la llamada REAL a `evidenceEmittedUsd` en el cuerpo); lista de exentos cerrada (+4 que ahora ve: 2 borrados, poda P53, seed E2E). Fixtures de los 6 casos y 2 mutaciones sobre código real: rojas.
- D3 EV-S9: `ppt-api.client.ts` con `maxBodyBytes` lee por trozos y corta/cancela al pasar el tope (opt-in; la sincronización no cambia); unit con cuerpo «infinito»: lee ≤ tope + un trozo (rojo al quitar el lector). D4 QA O2: e2e del tope al market en el punto único (rojo sin `Math.min`).
- Pruebas: unitarias 687 suites / 11 933; lint y tsc limpios; integración COMPLETA en BD limpia 307/307 suites, 5514/5514 (incluye `price-evidence-*`). NO MEDIDO: EV-S10, EV-S11 y QA O1 (deuda anotada, no tocada).

## §PRECIO-EVIDENCIA PE-15 (frontend) — 2026-12-19 · L1 sección admin · local, sin push · pendiente gate qa + seguridad-lead
- M10 «Precios con evidencia»: `m10/sections/PriceEvidenceSection.tsx` (junto al freno por costo), solo dueño (`useIsOwner`). Modo `priceEvidenceMode` y política `thinMarketSellPolicy` por `PUT /admin/settings`; estado por `GET /admin/pricing/evidence/status` (`lib/api/price-evidence.ts`, tipos en `contract.ts`). Cifras del servidor tal cual.
- Modos «Apagada / Vigilando / Activa»; a «Activa» confirma con `wouldChange` leído al abrir; salir avisa; fusible = aviso en llano; 422 `VALIDATION` por `useErrorMessage`. H4: línea `autoPromotion` (pending/done/disabled; ausente ⇒ sin línea) y aviso mientras `pending`.
- Pruebas: `PriceEvidenceSection.test.tsx` 13/13; i18n 6/6; tsc 0; eslint de lo tocado 0.
- NO MEDIDO: servidor real (construido contra el DTO escrito), lector de pantalla, contraste numérico, captura visual.

## Cierre de stream / release (devops)
Último publicado: `production` = `5db6984e` (PR #121, 2026-11-05). `main` va **587 commits detrás** de `production`
(medido 2026-11-06 con `git rev-list --left-right --count origin/main...origin/production`).
- Correcciones de gate (2026-12-18): C1 cerrado: `ids-quick-add.spec.ts:49` vuelve a `masterSet.searchSet` (carpeta ADMIN `/es/admin/m1`, BCA-7); los otros 7 specs reetiquetados entran por `/es/buylist` (cotizador) = correctos. Vacío doble cerrado: con 0 sets y 0 cartas un solo estado «Sin resultados / No encontramos sets ni cartas con ese nombre.» (`emptyIndexQuoterTitle` es/en; `QuoterCardSearch` prop `hideWhenEmpty`); otros modos igual. BC-S2: `QuoterCardSearch.test.tsx` exige `AbortSignal` y `aborted` de la 1.ª petición; mutación (quitar `{ signal }`) ⇒ roja, restaurada. Abiertos (no tocados): BC-S3, filtro por subcadena del número. Playwright (CI=1, build+start): 8 specs 60/60 por config por defecto (ids-quick-add 7/7, buylist-bmk 2/2, buylist 37/37, master-set-plate 8/8, master-set 3/3, miv-market-iva 1/1, sell-cart-persist 2/2) + measurement-on 39/39 con `playwright.measurement-on.config.ts` (la por defecto lo ignora). Vitest master-set+buylist+i18n 215/215, tsc 0, lint 0 errores. NO MEDIDO: lector de pantalla.
