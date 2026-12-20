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

## Seguridad — hallazgos ABIERTOS (seguridad-lead) — compuerta §PRECIO-EVIDENCIA L1 sha 2ab76d7 (vs origin/production): seguridad RECHAZADO (1 alto, 4 medios) · calidad APROBADO CON OBSERVACIONES
- Medido local (BD/Redis propios 55432/56379, copia del árbol, sin clave PPT, PPT/TCGCSV simulados, 0 créditos): specs de los autores etapa1+2 28/28; mis 3 specs de ataque (`gate-sec-*.e2e-spec.ts`, en la copia). Authz OK (operador/cliente/anónimo 403/401; `ppt_evidence_daily_credits`/`price_evidence_max_suspects` por camel, snake, anidado, `__proto__` ⇒ 422, valor sin cambio); estado solo trae el DTO (7 campos, sin PII); correo con nombre `<img onerror>` sale escapado; migración aditiva (migrate deploy desde prod OK, 0 deriva de PriceEvidence, único (cardProductId,finish)); `off`≡`shadow` en centavos; npm audit 0 altos (13+1 moderados previos).
- EV-S1 ALTO (backend; BLOQUEA): el invariante de escritor NO cubre `CardProductResolverService.upsertVariantPrice` (`catalog/card-product-resolver.service.ts:618-666`, auto-enlace/reparación/`resolveCardProductsForSet`): con `on` y veredicto `sin_respaldo`, la fila pasó de 6000 a 100000 centavos USD (market descartado) en 1/1; ablación del control en `pricing.service.ts:~3172` ⇒ `persistMarketReference` también escribe 100000 (con control 6000), o sea el control muerde solo ahí. Cierre: leer `evidenceEmittedUsd` en ese escritor (o pasarlo por `persistMarketReference`) + prueba con el resolver.
- EV-S2 MEDIA (backend; caduca 2027-01-31): el tope de créditos PPT no es tope: `queriesAllowed` (`price-evidence.service.ts:389-397`) cuenta filas con `pptCheckedAt` de hoy, y la siguiente corrida las pone en null (`persist` 479-493) ⇒ 150 llamadas en 30 corridas con presupuesto 10 (alterna 10,0,10,0…); PPT 500 ⇒ 300/300 (los fallos y `no_variant` no se cuentan); dos sets a la vez ⇒ 20 vs 10 en 28/30. Alcance real hoy: 46 sospechosas del feed (≤138 créditos/corrida, 2 cron/día; `POST /admin/jobs/price-ingest` de cualquier super_admin repite). Cierre: contador de LLAMADAS del día (AuditLog/ConfigSetting con candado) antes de llamar.
- EV-S3 MEDIA (backend; caduca 2027-01-31): falla ABIERTA en `on`: cualquier excepción (`applyToRows` 218-224) escribe el set «como hoy» con el market sospechoso; probado con una venta PPT de 30,000,000 USD (desborda INT4 en `jsonb_to_recordset`) y con 200 puntos×volumen 1000 (`Math.max(...)` RangeError, `price-evidence.ts:114`): publicado 100000 y 0 fila de evidencia (2/2; control 6000). Cierre: acotar precio/volumen/longitud en `salesFromHistory` y, ante error en `on`, retener las sospechosas.
- EV-S4 MEDIA (backend; caduca 2027-01-31): `buyAnchor` (`price-evidence.ts:128-134`) y `emittedReference` no se topan en el market: feed con mid invertido (market 100, high 50, mid 400) ⇒ ancla de compra 40000 y referencia publicada 40000 (4× market; 1/1). Datos reales: 0 de 46 sospechosas con mid>market. Cierre: min(ancla, market) y descartar mid > high.
- EV-S5 MEDIA (backend; caduca 2027-01-31): autopromoción: la cuenta de corridas no se reinicia al pasar por `off` y `last` puede ser viejo: 2 corridas en shadow de hace 30 días + filas de entonces ⇒ pasó a `on` en la primera corrida tras volver a `shadow` (1/1; no re-promueve después, marca única). Además `nonSuspectChanges` (`:617-623`) es tautológico (compara lo que el mismo código acaba de escribir) y una sola set por día cuenta como corrida. Cierre: reiniciar al salir de `on`/`off`, exigir cobertura mínima de sets y fecha de `last` reciente.
- EV-S6 BAJA (backend): `queryPpt` sin timeout ni tope de cuerpo (`ppt-api.client.ts:187-239`, `res.json()`); `evidenceBuyRef` consulta por carta (N+1, 1 carta ≈3 ms, 100 pares ≈150-290 ms en frío con 42k filas; cotizador público); el fusible suma por sets en orden (las primeras sets del día ya aplicaron veredicto cuando salta); el cambio `tcgPlayerId` del sync de pago (PE-13) altera también `off` (el contrato lo manda; NO MEDIDO contra PPT real).
- Calidad: `price-evidence.service.ts` 861 líneas mezcla corrida, PPT, correos, calendario/promoción y lectores (separar mail/calendario); pruebas de los autores no cubren el resolver ni valores límite de PPT (EV-S1/S3). Vigentes previos: BC-S4/S5/S6/S7, AF-S1/S2, PA1-S1/S2/S3, PPT-S8/S7, FRENO-S4/S3/S2 (2027-01-31); aceptados PPT-S5, FRENO-S1.
- NO MEDIDO: Semgrep (no instalado), PPT/TCGCSV reales, carrera barrido↔venta en curso (solo lectura de código: filas confirmadas por la transacción), cruce de medianoche (día = UTC; corte a las 18:00 CDMX por código), `trust proxy`/XFF del edge, `gitleaks`.

## QA (qa)
- **sha `2ab76d7` (vs `origin/production`) · §PRECIO-EVIDENCIA L1: APROBADO CON OBSERVACIONES (qa; el veredicto de `seguridad-lead` es aparte).** Medido sobre `git archive` entero; Postgres 55532 / Redis 56479 propios, PPT y TCGCSV simulados (0 créditos, sin clave).
- **Suites [MEDIDO]:** jest unitarias 684/684 (11,912) con env limpio; `tsc` 0, lint 0, `nest build` 0; e2e `price-evidence-etapa1`+`etapa2` 28/28 en BD limpia; regresión 45 specs buylist/pricing/inventory/freno/dyn-listing/`precios-auto-pa1` 45/45 (690) en BD limpia (`precios-auto-pa1` pasa: era BD sucia); front tsc/eslint 0, `PriceEvidenceSection` 12/12, paridad i18n 51/51; `check-doc-size` verde.
- **A1-A7, A9-A13 cubiertas** (A8 = Lote 2). Mutación en COPIA fuera del repo: corte sin respaldo, ancla de compra min→mid, invariante de escritor (PE-8) y fusible PE-14: las 4 pasaron a rojo y volvieron a verde. La mutación del ancla de compra solo la cazó la unitaria (el e2e PE-5/6 no).
- **Universo real [MEDIDO, 41,939 filas]:** coherente 39,369 · sospechosa 46 · mercado_bajo 2,398 · clase D 126 = el contrato; 33 sospechosas con historial: 26 se cortan, 7 se conservan (= autor). Umbreon H29 = sin_respaldo (2 ventas); Gyarados LC holo coherente; reverse mercado_bajo.
- **Modos [MEDIDO, 1 escenario de 3 filas, stack en proceso]:** `off` = `origin/production` construido aparte (referencia, oferta de compra, precio de pieza propia idénticos; 0 filas de evidencia, 0 auditoría); `shadow` igual a `off` en precios + 3 filas de evidencia; `on` solo mueve Umbreon (ref 3,850→749.40 USD, oferta 3,568,950→694,694 c, pieza propia 9,938,700→1,936,900 c); control y reverse sin cambio.
- **Sección admin vs servidor REAL (Playwright 390 px y 1280):** ver estado, cambiar modo (con confirmación y «1 precio cambiaría»), salir de Encendida (aviso), política; todo persiste al recargar; 422 forzado = «Revisa los datos ingresados.»; sin desborde. No dueño (super_admin): GET 403 y PUT con cambio 403 `OWNER_ONLY_SETTING`; operador 403; cliente 403 y no ve la sección. Textos claros.
- **H1 MEDIA (backend; 2027-01-31):** volver de `off` a `shadow` cuenta corridas viejas: con 2 corridas `shadow` previas y nunca promovida, promueve a `on` en la 1.ª corrida nueva (`price-evidence.service.ts:586-597`; spec en copia: modo=on). Tras una promoción SÍ queda candado (no re-promueve, T2).
- **H2 MEDIA (backend; 2027-01-31):** la autopromoción no exige ninguna verificación exitosa: con PPT caído en las corridas previas (todo `sin_verificar`) promueve igual (`:597-603`; T3 modo=on) y cortaría las 46 sospechosas, también las 7 respaldadas, hasta que PPT vuelva.
- **H3 BAJA (backend):** correo de limpieza/vista previa se «reclama» antes de enviar (`:650`, `:672`) y `mailOwner` traga errores (`:736`): un fallo de envío o falta de dueño lo pierde sin reintento; si un día no hay corrida, el de ayer no sale. Sin FX salen «MX$0.00» (`:713`); «1 precios», «Los 1 cambios» (`:679-680`). A7 (×10 ⇒ 1 corte, 1 correo) sí cubierto.
- **H4 BAJA (frontend):** el panel no dice en qué corrida va la autopromoción (`shadowRuns` existe en el DTO).
- NO MEDIDO: PPT real, correo real, cola BullMQ/scheduler (backend con NODE_ENV=test), Gyarados reverse en Lote 3, carga con 41,939 filas en BD, EN en navegador, lector de pantalla. Capturas: `/tmp/claude-0/s/336600705582/scratchpad/gate-qa/shots`.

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

## Backend (backend) — 2026-12-20 · §PRECIO-EVIDENCIA L1 ronda de correcciones, ETAPAS A+B+C · local, sin push · pendiente nueva compuerta qa + seguridad-lead
- Etapas: A `9ba52c4`, B `846df410`, C (este commit). B: presupuesto duradero `PriceEvidenceBudget`, fallo cerrado, tope/coherencia, autopromoción solo en el estreno (`price_evidence_owner_set`), `autoPromotion` en el estado.
- C1 (PE-14): con `on` una sospechosa SIN veredicto vigente queda CONGELADA: no se emite (se descarta la fila y el punto único `evidenceEmittedUsd` devuelve 0), conserva ancla de ayer o ninguna, y el freno no libera su candidato (`EvidenceInfo.frozen`). En `shadow`/`off` como hoy.
- C2: 2+ días seguidos sin contar por `cobertura_baja`/`sin_base` ⇒ UNA alarma por racha con numerador/denominador (`coverageStreakStart`). C3: pruebas A18 (retenida no bloquea; emite/ofrece > market bloquea, ahora también por anclas) y A21 e2e `bulkPublish({repriceFresh})` con `off`.
- C4 (universo 41 939 filas en BD, 213 sets, simulado): días 1-2 en shadow 40 113/40 113; día 3 promueve; 46 cortes, todas sospechosas, 0 filas sin corte alteradas; un set suelto: 228/40 113 no cuenta. Tiempo por barrido: off 214 s, shadow ~206-221 s, on ~212-224 s; PPT 46 consultas/día (138 créditos).
- C5: `etapa2` dejaba piezas propias (cartas/sets sin borrar) y `precios-auto-pa1` dependía del orden: ahora el `cleanup` del kit las borra y `pa1` fija sus precondiciones. Hallazgos de la integración completa: el writer único leía por un cliente aparte (agotaba el pool, `auto-link-card-confirm`) ⇒ usa el `tx` del llamador; huella FS-12 al día; `PriceEvidence*` clasificadas «conservar» en la limpieza PDB (G-8) + helper `revertPriceEvidence`.
- Integración completa en UNA BD limpia: 307/307 suites, 5507/5507 tests; unitarias 687/687 (11 925); lint y tsc limpios.
- NO MEDIDO: nada del universo contra PPT real (0 créditos); cobertura con datos de producción (base: filas por fecha efectiva, 4 días).

## §PRECIO-EVIDENCIA PE-15 (frontend) — 2026-12-19 · L1 sección admin · local, sin push · pendiente gate qa + seguridad-lead
- M10 «Precios con evidencia»: `m10/sections/PriceEvidenceSection.tsx` (junto al freno por costo), solo dueño (`useIsOwner`). Modo `priceEvidenceMode` y política `thinMarketSellPolicy` por `PUT /admin/settings`; estado por `GET /admin/pricing/evidence/status` (`lib/api/price-evidence.ts`, tipos en `contract.ts`). Cifras del servidor tal cual.
- Modos «Apagada / Vigilando / Activa»; a «Activa» confirma con `wouldChange` leído al abrir; salir avisa; fusible = aviso en llano; 422 `VALIDATION` por `useErrorMessage`. H4: línea `autoPromotion` (pending/done/disabled; ausente ⇒ sin línea) y aviso mientras `pending`.
- Pruebas: `PriceEvidenceSection.test.tsx` 13/13; i18n 6/6; tsc 0; eslint de lo tocado 0.
- NO MEDIDO: servidor real (construido contra el DTO escrito), lector de pantalla, contraste numérico, captura visual.

## Cierre de stream / release (devops)
Último publicado: `production` = `5db6984e` (PR #121, 2026-11-05). `main` va **587 commits detrás** de `production`
(medido 2026-11-06 con `git rev-list --left-right --count origin/main...origin/production`).
- Correcciones de gate (2026-12-18): C1 cerrado: `ids-quick-add.spec.ts:49` vuelve a `masterSet.searchSet` (carpeta ADMIN `/es/admin/m1`, BCA-7); los otros 7 specs reetiquetados entran por `/es/buylist` (cotizador) = correctos. Vacío doble cerrado: con 0 sets y 0 cartas un solo estado «Sin resultados / No encontramos sets ni cartas con ese nombre.» (`emptyIndexQuoterTitle` es/en; `QuoterCardSearch` prop `hideWhenEmpty`); otros modos igual. BC-S2: `QuoterCardSearch.test.tsx` exige `AbortSignal` y `aborted` de la 1.ª petición; mutación (quitar `{ signal }`) ⇒ roja, restaurada. Abiertos (no tocados): BC-S3, filtro por subcadena del número. Playwright (CI=1, build+start): 8 specs 60/60 por config por defecto (ids-quick-add 7/7, buylist-bmk 2/2, buylist 37/37, master-set-plate 8/8, master-set 3/3, miv-market-iva 1/1, sell-cart-persist 2/2) + measurement-on 39/39 con `playwright.measurement-on.config.ts` (la por defecto lo ignora). Vitest master-set+buylist+i18n 215/215, tsc 0, lint 0 errores. NO MEDIDO: lector de pantalla.
