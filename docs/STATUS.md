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

## Seguridad — hallazgos ABIERTOS (seguridad-lead) — 4.ª compuerta §PRECIO-EVIDENCIA L1 sha 6517181a (delta b022a82a..6517181a: 4 ficheros de código en `pricing/` + 2 specs + e2e rondaE; frontend 0, sin migración): seguridad APROBADO CON OBSERVACIONES (0 críticos/altos/medios) · calidad APROBADO CON OBSERVACIONES
- Medido local (BD/Redis propios 55432/56379, copia, `env -u` de la llave PPT, PPT simulado, 0 créditos). Base en mi copia: unit 172/172 y e2e `price-evidence-*` 75/75 (incluye rondaE A22, D1, D4, A12). **C-A CERRADO.**
- Matriz C-A (`on`, market 5000 USD, previa 6000 cts, hoy sin `high`; veredicto guardado × fusible por conteo sí/no; 8 casos × 3 momentos): referencia SIEMPRE 6000 (antes 500000) en corrida 1, 2.ª del mismo día y día siguiente (24/24). Cotizador público `/buylist/quote` y `/buylist/quote/batch` idénticos: 55,620 cts MXN en corte (`sospechosa`/`respaldada` vencida/`sin_respaldo`/`sin_verificar` sin fusible pasan a `sin_verificar`; con fusible `sin_respaldo`/`sin_verificar` siguen) y 334 cts con el ancla de ayer cuando queda congelada por fusible; antes 4,635,000. Fusible de llegada, 30 filas con `high` ayer: pierden 2 o 3 ⇒ 0 alarmas, fila con corte previo sigue en 6000 `sin_verificar` (antes 500000); pierden 5 ⇒ 1 alarma y 6000.
- `shadow` registra el MISMO veredicto que `on` (`sin_verificar`) y el dinero queda como hoy (500000); `off` 0 consultas PPT nuevas, 0 marcas de corrida, filas intactas. Falla de corrida ENTERA con `on` (persist rechazado): filas sin `high` quedan en 6000 y las con `high` se escriben (10000), 1/1. Falla POR FILA de fila efectivamente sospechosa (A22 i, que el backend dejó sin prueba): `sin_verificar`, referencia 6000, compra `null`, la otra fila sigue (1/1).
- Vigilancia (`watchViolations`): fila de corte sin `high` no bloquea (cutRows 1); corte con `high` coherente ⇒ `non_suspect_change`; ancla sobre market ⇒ `emits_over_market`; `coherente` con ancla distinta ⇒ `non_suspect_change`; filas de corte > tope ⇒ `suspects_over_cap` (5/5 como se espera).
- Ataque inverso: 200 filas `coherente` que pierden `high` ⇒ 0 sospechosas, 200 coherentes, 0 consultas PPT, 1 alarma de fusible por llegada (no infla el conteo ni el presupuesto); 200 filas de corte guardadas sin `high` ⇒ 200 consultas (600 créditos) y la 2.ª corrida llega a 300 (900, el tope) y para; sin filas atrapadas (siguen cortadas, reintento diario con prioridad). Otros escritores con corte y sin `high`: resolver 6000, `persistMarketReference` 60 (mid/ancla de ayer), 0 fugas del market. Regresión EV-S7/A19, D1, D4, A12: verdes (75/75); EV-S1..S5, S9 siguen cerrados.
- Mutación (cada una en copia, restaurada, árbol idéntico a 6517181a): `applyInner` sin `effectiveClass` ⇒ A22 a,b,c,d,f,j rojos (6/10); `isLocallySuspect` revertido ⇒ A22 k rojo; `watchViolations` revertido ⇒ A22 h + 1 unit rojos; `requiredSales` sin umbral explícito ⇒ 1 unit rojo pero e2e 10/10 verde (con `high` null, `5*null=0` da 5 por casualidad: solo `undefined` se escapa; lo mata el unit). 4/4 muertos.
- H6 (`coherente` ayer + salto + sin `high` hoy ⇒ publica market, 500000 en 4/4 casos medidos) NO es peor de lo escrito. Residuales BAJOS vigentes (backend, caducan 2027-01-31): EV-S8 (prueba AST: clave dinámica, SQL concatenado, `COPY`), C-B (exentas por nombre de función; llamada con resultado ignorado o en rama muerta), EV-S10, EV-S11; H7 (contrato). Calidad: servicio ~1040 líneas (deuda ya anotada, no bloquea).
- Vigentes previos: BC-S4/S5/S6/S7, AF-S1/S2, PA1-S1/S2/S3, PPT-S8/S7, FRENO-S4/S3/S2 (2027-01-31); aceptados PPT-S5, FRENO-S1. NO MEDIDO: freno reteniendo un candidato real y pieza propia real (solo referencia, ancla y cotizador; e2e de los autores), Semgrep, PPT/TCGCSV reales, error JS en el escritor, agotar el pool con el cotizador, carrera barrido↔venta, medianoche CDMX (día UTC), XFF del edge, `gitleaks`, suite completa.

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

## Backend (backend) — 2026-12-20 · §PRECIO-EVIDENCIA L1 ronda E (C-A: un `high` ausente hoy ya no borra el veredicto) · local, sin push · pendiente 4.ª compuerta qa + seguridad-lead
- Etapas previas: A `9ba52c4`, B `846df410`, C `d7deb282`, D `b022a82a`. Ronda E: sin migración, sin cambio de contrato ni de fusible.
- PE-2 clase efectiva: `effectiveClass` (price-evidence.ts): market > 0, sin `high` y veredicto GUARDADO ∈ {sin_respaldo, sin_verificar, sospechosa, respaldada} ⇒ `sospechosa`; si no, la clase local. Se usa al clasificar en `applyInner`; rige en `shadow` y `on`. PE-4: `requiredSales` sin `high` ⇒ 5 (explícito y tipado). Vigilancia: una fila de corte sin `high` guardado no cuenta `non_suspect_change` (sí `cutRows` y `emits_over_market`). Falla de la corrida entera con `on`: tampoco se escribe una fila con market y sin `high` (`isLocallySuspect`).
- Pruebas: unit `price-evidence.spec` y `price-evidence-promotion.spec`; e2e `price-evidence-rondaE` A22 (a)-(h),(j),(k) con cotizador público en (a) y (c), rojas antes del arreglo (8/10 e2e y 4 unit). NO MEDIDO: A22(i) (falla por fila de una efectiva sospechosa, solo cubierta por A16); residual H6 abierto a propósito.
- Verificación: unitarias 687 suites / 11 938; lint y tsc limpios; e2e `price-evidence-*` 75/75; integración `--shard=1/2` 154 suites 2343 tests y `2/2` 154 suites 3181 tests, cada una en BD limpia: 0 fallos.

## §PRECIO-EVIDENCIA PE-15 (frontend) — 2026-12-19 · L1 sección admin · local, sin push · pendiente gate qa + seguridad-lead
- M10 «Precios con evidencia»: `m10/sections/PriceEvidenceSection.tsx` (junto al freno por costo), solo dueño (`useIsOwner`). Modo `priceEvidenceMode` y política `thinMarketSellPolicy` por `PUT /admin/settings`; estado por `GET /admin/pricing/evidence/status` (`lib/api/price-evidence.ts`, tipos en `contract.ts`). Cifras del servidor tal cual.
- Modos «Apagada / Vigilando / Activa»; a «Activa» confirma con `wouldChange` leído al abrir; salir avisa; fusible = aviso en llano; 422 `VALIDATION` por `useErrorMessage`. H4: línea `autoPromotion` (pending/done/disabled; ausente ⇒ sin línea) y aviso mientras `pending`.
- Pruebas: `PriceEvidenceSection.test.tsx` 13/13; i18n 6/6; tsc 0; eslint de lo tocado 0.
- NO MEDIDO: servidor real (construido contra el DTO escrito), lector de pantalla, contraste numérico, captura visual.

## Cierre de stream / release (devops)
Último publicado: `production` = `5db6984e` (PR #121, 2026-11-05). `main` va **587 commits detrás** de `production`
(medido 2026-11-06 con `git rev-list --left-right --count origin/main...origin/production`).
- Correcciones de gate (2026-12-18): C1 cerrado: `ids-quick-add.spec.ts:49` vuelve a `masterSet.searchSet` (carpeta ADMIN `/es/admin/m1`, BCA-7); los otros 7 specs reetiquetados entran por `/es/buylist` (cotizador) = correctos. Vacío doble cerrado: con 0 sets y 0 cartas un solo estado «Sin resultados / No encontramos sets ni cartas con ese nombre.» (`emptyIndexQuoterTitle` es/en; `QuoterCardSearch` prop `hideWhenEmpty`); otros modos igual. BC-S2: `QuoterCardSearch.test.tsx` exige `AbortSignal` y `aborted` de la 1.ª petición; mutación (quitar `{ signal }`) ⇒ roja, restaurada. Abiertos (no tocados): BC-S3, filtro por subcadena del número. Playwright (CI=1, build+start): 8 specs 60/60 por config por defecto (ids-quick-add 7/7, buylist-bmk 2/2, buylist 37/37, master-set-plate 8/8, master-set 3/3, miv-market-iva 1/1, sell-cart-persist 2/2) + measurement-on 39/39 con `playwright.measurement-on.config.ts` (la por defecto lo ignora). Vitest master-set+buylist+i18n 215/215, tsc 0, lint 0 errores. NO MEDIDO: lector de pantalla.
