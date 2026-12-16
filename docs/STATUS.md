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

## Seguridad — hallazgos ABIERTOS (seguridad-lead) — GATE PPT-MEMORIA-TECHO Lote 1+1b sha f33f1ab (`96ef0de..f33f1ab`, backend 27 ficheros): seguridad APROBADO CON CONDICIONES (0 críticos, 0 altos, 3 medios) · calidad APROBADO CON CONDICIONES
- Medido (Postgres 16 propio, 5.07 M filas, borrado): ablación PPT-22 (filtro SQL+Prisma anulado) ⇒ `ppt-filas-viejas` 4/6 rojos, restaurado 6/6 verde; ablación PPT-1 (quitar `kind:'set_base'` en `price-ingest.service.ts:984`) ⇒ `ppt-casado-exacto` rojo 1/1, restaurado; unit lote 113/113 verdes; `npm audit --omit=dev` backend 0 altos/críticos (13 moderadas, sin cambio de dependencias en el diff); gitleaks NO instalado: revisión manual del diff y del fixture sin credenciales (ids públicos de TCGplayer); la llave solo va en `Authorization` y no se loguea (`ppt-api.client.ts:190`, no tocado). Casado: ids duplicados/negativo/0/cadena/1e21/booleano/objeto ⇒ sin enlace (provider:1621); PPT no puede subir `familyCount` (`robust-market.ts:154`, NON_VOTING); id de otro set o no set_base ⇒ sin fila (e2e); SQL del filtro parametrizado (`Prisma.sql`), NULL de `evidenceDate` bien (probado en SQL y Prisma). Checklist de negocio (carreras, authz/IDOR, JWT, Stripe, PII): el diff no los toca (sin endpoint, sin migración); NO re-medidos.
- PPT-S1 MEDIA (backend; caduca 2027-01-15): un `tcgPlayerId` ≥ 2^31 (acepta `positiveIntId`, `pokemonpricetracker-bulk.provider.ts:1621`) revienta `cardProduct.findMany` (`price-ingest.service.ts:983`) sin try/catch: 30/30 aborta `ingestSet` entero (0 filas válidas del set) y en `ingestAll` (`:727`) corta los sets que faltan. Mismo vector: precio sin tope (`toCents` `:1679` acepta US$1e12; ≥ ~US$21 M desborda INT4 en `persistMarketReference` `:855`). Con PPT-22 una ingesta caída 7 días = precio pendiente. Cierre: tope `≤ 2147483647` y tope de precio con descarte contado, try/catch por fila; prueba hostil.
- PPT-S2 MEDIA (backend+devops; caduca 2027-01-15): apagón de catálogo silencioso. Sin tope ni alarma: `unlinked` solo en memoria de `sync-status` y `logger.log` (`price-ingest.service.ts:943-948`); `hasRecentIngest` (`:610`) es global (tcgcsv tapa la caída de PPT). Efecto: carta con PPT como única fuente sin enlace pierde precio hoy; con enlace, al 8.º día si PPT calla. Sintético local (25 000 cartas): 900/37 500 casillas hoy y 3 600/37 500 (9.6 %) a 7 días; real = M2 NO MEDIDO. Cierre: alarma si `unlinked/entradas` > umbral o si hay casillas PPT-únicas sin captura > 3 días, y correo al dueño.
- PPT-S3 MEDIA (devops/orquestador, antes de que el dueño pegue la consulta): `m1m2_v2.sql` subestima. (a) «enlace» = cualquier `CardProduct` con id > 0, el filtro exige `set_base`: en la siembra da 0 donde lo real es 900; (b) `capturedDate >= hoy-30/-7` ignora `evidenceDate` (write-on-change deja `capturedDate` viejo en precios estables) ⇒ otra fuente fresca parece vieja; (c) `manual` no cuenta como rescate. Sustituir por `scratchpad/q/m1m2_v4.sql` (una pasada, solo SELECT, mismos nombres de `schema.prisma`, 0 temporales: 0.78 s a 5.07 M filas, igual que v2 0.58 s; v3 de 2 pasadas 1.45 s descartada). Añade M3 (riesgo a 7 días) y M4 (debe dar 0: valida la suposición de los 15 exentos).
- PPT-S4 BAJA (backend; caduca 2027-01-31): (a) `fetchFreshForCards` (`provider:640`, no tocado por el lote, ruta `refreshCardPrices` de publicación) toma TODAS las entradas devueltas por `?tcgplayerId=` sin comprobar que su `tcgPlayerId` sea el pedido (PPT-1 pide llave exacta); (b) colisión dentro de (carta, acabado): ids repetidos o impresiones que normalizan igual ⇒ gana la última sin conflicto (`price-ingest.service.ts:830`; medido 500→50000 y «Holofoil» 700 vs «Unlimited Holofoil» 9000): ambiguo ⇒ omitir; (c) el filtro cuenta ancla `"0"`/`""` como enlace (`pricing.service.ts:596`) y el ingest exige > 0; (d) `conditionUsed` ausente se toma como NM (PPT-3 lo acepta; `NM`/`Near-Mint` sí quedan como no-NM); (e) un precio ×100 con id correcto y fuente única sigue llegando a buylist hasta el Lote 3 (PPT-12), igual que WOTC-S3: aceptado por contrato mientras Lote 3 no esté activo (arquitecto).
- Exentos del candado: los 15 revisados; ninguno lee PPT sin enlace hoy. Los que descansan en «PPT escribe `cardProductId` nulo» (`pricing.service.ts:1360,1683,1808`, `effective-variant.ts`, `pattern-reclassify.service.ts`) cumplen en el código actual (todo escritor PPT usa `persistMarketReference` sin producto), historia en producción NO MEDIDA (M4). Fuera del candado (regex solo findMany/findFirst/findUnique): `groupBy` `pricing.service.ts:1407` (productos variant, orden de menor precio; PPT no aplica) y `pattern-reclassify.service.ts:388` (solo enumera combos): no leen PPT sin enlace. Graded (`pricing.service.ts:2407`): filas PSA escritas antes del Lote por número siguen legibles hasta su dial de frescura propio; bajo.
- Calidad: `ingestForSet` mide 207 líneas (`price-ingest.service.ts:765`, ya largo, +40); el filtro existe dos veces (SQL `pricing.service.ts:591` y Prisma `:609`) sin prueba de paridad directa (las dos viven en e2e separados con las mismas 8 filas); `...MONEY_REF_WHERE, AND:[…]` (`supply-suggest.service.ts:106`) pisaría un `AND` futuro de MONEY_REF_WHERE; `loadArbiterDialsSafe` añade lecturas de ajustes por llamada en lecturas calientes. Deuda sin dueño/caducidad en la sección de backend: pedir a backend anotar S1/S4 con fecha.
- FRENO-S1 CERRADO como riesgo aceptado por el dueño (HECHOS 2026-12-16: basta una fuente). Residuo: `isStableCapture` exige ≥2 capturas (`robust-market.ts:353`).
- FRENO-S4 BAJA (backend; caduca 2027-01-31): la imputación asume barrido diario; sin barrido esos días se imputan como capturas observadas (publica el día 3 con 1 observación real). Bajo la aceptación de S1.
- FRENO-S3 BAJA (backend; caduca 2027-01-31): ventana de 3 días ignora historial previo de la cadena; bajo S1.
- FRENO-S2 abiertos MEDIA/BAJA (backend; caduca 2027-01-31): (a) caducidad de golpe de `kept` antiguos al aplicar 20270113; (d) aviso stuck solo con edad==3 o ==7; (e) N+1 por caso vigente (NO MEDIDO); (f) `void enqueueVariant` sin `.catch` propio.
- NO MEDIDO: producción (M1/M2/M4), prueba de paridad SQL↔Prisma sobre datos idénticos, rendimiento en frío de Railway, `npm audit` del frontend (el diff no lo toca), comportamiento real de `?tcgplayerId=` de PPT.


## QA (qa)
- **2026-12-16 · re-gate R3 freno de 3 días `8ee7dd4c..5d7c0a0a`: APROBADO** — 0 bloqueantes, 1 importante (transcrito por el orquestador). Mercado plano: no publica el día 2, publica el día 3 con 1 correo (también `kept`). Sonda sin regresiones: Mewtwo venta 236100→20000 y compra priced, 1 correo MX$1,685.04; picos y ruidosos 7/7 sin publicar; atípico + 8 días estables publica día 3; precio a mano 0 correos 4/4; carrera de aceptar 0/30 + 0/30.
- Suite: e2e back 297/297 (5395 pruebas; kyc-ine-links y piso-costo-m8 verdes), e2e mock 531, unit 680/680, tsc/eslint limpios.
- IMPORTANTE (siguiente lote; = FRENO-S4 de seguridad): `price-review.service.ts:261` imputa el candidato vigente en días sin mercado (caso 0) o sin barrido ⇒ con datos viejos días 1-2 publica el día 3 con 1 sola captura real (exige estar a ±10 % del candidato del día 0). NO MEDIDO en producción.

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

## Backend (backend) — 2026-12-16 · §PPT-MEMORIA-TECHO Lotes 1 (e4a95d5) + 1b «Cierre del casado» (PPT-22..24; contrato 6b07427) · rama del worktree, sin push · pendiente UNA ronda qa + seguridad-lead
- Lote 1 (PPT-1..5): casado exacto por `tcgPlayerId` en `price-ingest.service.ts` (`resolveExactTcgplayerIds`), precio por `variants[impresión]`, `nonNm`/`unlinked` en `sync-status`, PPT en familia `tcgplayer` (`robust-market.ts:88`).
- PPT-23: el graded (`resolveGradedCardId`) casa SOLO por `tcgPlayerId` exacto (ancla `Card.tcgplayerId` o `CardProduct` set_base del alcance; id ambiguo ⇒ no entra). Sin enlace ⇒ 0 filas. Sustituye el descarte provisional por (set, número): con id exacto no hace falta.
- PPT-24: `unlimitedholofoil → holofoil` solo en `BULK_VARIANT_TO_FINISH` (no en VERIFIED); la fila lleva `requiresProductFinish` y el ingest la escribe solo si el producto casado tiene `holofoil` en `CardProduct.finishes` (1st Edition / solo ancla ⇒ 0 filas).
- PPT-22: `pricing.service.ts` `pptStaleOrUnlinkedExclusion` filtra en la LECTURA (`getReferencesBatchWithTier` y el SELECT de acabados con precio): PPT raw sin enlace, o más vieja que `priceArbiterFreshnessDays`, no cotiza. No se borra nada; sin otra fuente ⇒ «pendiente».
- PPT-22 ampliada: el filtro (`pptStaleOrUnlinkedWhere`, `pricing.service.ts`) también en `set-value.service.ts` (valor del set) y `supply-suggest.service.ts` (`marketJumps`); candado `test/pricing.money-ref-lock.spec.ts` exige filtro o `PPT-22-EXEMPT: <motivo>` en todo lector de dinero (15 exentos escritos). Sellado y `admin.service` exentos con motivo.
- Sin migración, sin cambio de contrato/schema. Pruebas y mutaciones (N=3 rojas): ver informe; e2e `ppt-casado-exacto` y `ppt-filas-viejas` en Postgres propio.
- NO MEDIDO: gitleaks; M1/M2 contra producción.

## Frontend (frontend) — 2026-12-14 · espejo cliente ↔ dueño (BWA-68..83, lado pantalla) · local, sin push · pendiente gate qa + seguridad-lead
- «Qué debe haber» (panel): accesorios en la misma lista (`PhysicalInventoryPanel.tsx`), filas por `accessoryId` con foto y cantidad por estado (cajón, por colocar, faltante, retiro); energías por energía, paquete solo en la referencia del pedido. Contadores = los del servidor (suman unidades); línea «incluye k unidades» con `counts.accessories`. Pieza compartida `components/domain/vault/PhysicalAccessoryList.tsx`.
- «Mi bóveda»: pestaña nueva «Tu cajón» (`vault/VaultPhysicalPanel.tsx`) sobre `GET /vault/physical-inventory` (`getVaultPhysicalInventory` en `lib/api.ts`; petición real en `lib/api/vault-physical.ts`). Sin folio ni ubicación; `unlocated` ya viene plegado.
- Pedido del cliente: `OrderAccessoryLines.tsx` (bloque compartido con el seguimiento de invitado) + faltante y reembolso con monto solo si `refunded`; envío cobrado, reembolsos con monto y estado, retiros, estado de línea y de bóveda (`OrderDetailView.tsx`); conteo de accesorios en el listado (`OrdersView.tsx`).
- Tipos según contrato en `types/contract.ts` (`PhysicalAccessoryItemDTO`, `CustomerVaultPhysicalInventoryDTO`, `CustomerOrderAccessoryLineDTO`, campos nuevos de `OrderDetailDTO`/`OrderSummaryDTO`); mock único en `lib/mock/mirror.ts` (el cliente es proyección del DTO del panel).
- Medido 2026-12-14: tsc 0 errores; eslint 0 errores; vitest src/lib+test+vault+orders+admin/vaults+pedido+components 282/282 archivos, 3481/3481 tests (incl. `lib/mock/mirror.parity.test.tsx` 4/4). E2E mock `mirror.spec.ts` + `m4-vault-placement` + `vault` + `accessories` + `orders-resume`: 16/16 en la última corrida de bóveda+espejo (la corrida previa de 37: 29 verdes, 6 saltadas, 2 rojas por un data-testid repetido, corregido). Tope de portada (`check-home-bundle`, postbuild): NO MEDIDO (no se corrió `npm run build`); `mirror.ts` lleva el centinela y se importa solo desde `api.ts`.
- Pendiente de backend (contrato): `lineStatus`, `shipments[]`, `refunds[]`, `shippingFeeCents`, `vaultStatus`, `missingQty/missingRefund` en `GET /orders/:id` y `accessoryUnits` en `GET /orders`; la pantalla los trata como opcionales. `replacedCard` (§4.2) no se pinta aún. Móvil de la pestaña nueva NO medido.

- Portada y deseos (opción A con botones de B, HECHOS 2026-12-14): menú con «Lista de deseos» + insignia de cuántas cartas (`StorefrontHeader.tsx`, lee `GET /wishlist` con la misma clave que la página); franja «Tu bóveda» oculta si el valor del servidor es 0 (`HomeView.tsx`); página de deseos con una nota, «Agregar una carta» único, «Hoy pagarías hasta … con IVA», sin línea de último aviso y tope +5/+10/+16 como botones (`aria-pressed`, «Guardar» al cambiar). Sin cambio de números ni reglas.
- Medido 2026-12-14: tsc 0 errores; eslint 0 errores; vitest completo 7655 verdes salvo el canario de `frontend-never-multiplies` (re-apuntado a 128-144, luego 20/20); `layout.messages` verde (nav +~60 B). E2E mock wishlist+account+stream-a-navigation 32/32 (2 skipped), lead-image+header-cart-mobile 9/9. NO MEDIDO: móvil 390 px de la insignia a ojo.

## Cierre de stream / release (devops)
Último publicado: `production` = `5db6984e` (PR #121, 2026-11-05). `main` va **587 commits detrás** de `production`
(medido 2026-11-06 con `git rev-list --left-right --count origin/main...origin/production`).
