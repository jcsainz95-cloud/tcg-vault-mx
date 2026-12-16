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

## Seguridad — hallazgos ABIERTOS (seguridad-lead) — RE-GATE R2 FRENO DE PRECIOS sha 8ee7dd4c (`987df943..8ee7dd4c`; APROBADO, 0 críticos/altos; revisión de diff y código, sin ejecutar e2e en R2: NO MEDIDO)
- FRENO-S1 CERRADO como riesgo aceptado por el dueño por escrito (HECHOS, 2026-12-16: basta una fuente). Residuo documentado: `isStableCapture` exige ≥2 capturas (`robust-market.ts:353`).
- FRENO-S3 BAJA (backend; caduca 2027-01-31): la ventana de 3 días UTC (`price-review.service.ts` ~254-256) mira solo hoy y los 2 días previos; el mínimo sigue siendo 2 capturas, pero ya no cuentan oscilaciones anteriores de la cadena, así que una racha de 2 días con valores ±10 % publica aunque antes fuera volátil. No es más fácil que el mínimo de R1, solo ignora el historial; queda bajo la aceptación de S1 (solo eje venta, piso de costo).
- Verificado R2: cierre por conteo `sup.count!==1 ⇒ null` sin reabrir (CAS por id+`vigenteStatusWhere`, sin carrera nueva); correo solo a dueños, texto con id de caso (cuid, solo al dueño), `escapeHtml` vigente, enlace de `appUrl` fijo sin token ni consulta; `stuckNoticed` con tope 5000 y `Idempotency-Key` del proveedor cubre el vaciado; precio a mano gana antes del aviso.
- FRENO-S2: (b),(d tope) y (c parcial) mitigados o absorbidos por la ventana/tope; abiertos MEDIA/BAJA (backend; caduca 2027-01-31): (a) caducidad de golpe de `kept` antiguos al aplicar 20270113 sin lista previa; (d) aviso stuck solo con edad==3 o ==7 exacta; (e) N+1 por caso vigente (NO MEDIDO con EXPLAIN); (f) `void enqueueVariant` sin `.catch` propio (el método captura).

## QA (qa)
- **2026-12-16 · gate lote 6 freno de 3 días `ddd55ffd..987df943`: RECHAZADO** — 4 bloqueantes (transcrito por el orquestador). FRENO-1 Mewtwo con reloj simulado: día 3 venta 236100→20000, compra pendiente→priced 14270, 1 correo; picos de 1 día no se publican 2/2. Suite: unit 680/680, vitest 672/672, e2e mock 531, e2e back 296/297 (photo-stock FS-12).
- BLOQUEANTES: (1) huella de `photo-stock.e2e-spec.ts:412-413` vieja ⇒ CI rojo (backend); (2) guarda de 5 min solo con `!existing` (`price-review.service.ts:140-152`): aceptar en carrera reabre con base vieja 3/30, viola FRENO-7 (backend); (3) estabilidad sobre toda la cadena (`:224-232`): 1 atípico + 8 días estables ⇒ retiene sin fin (contra HECHOS) ⇒ arquitecto (ventana últimos 3 días) + backend; (4) correo «sin asentarse» antes de `manualPriceActive` ⇒ 1 correo con precio a mano (FRENO-5 pide 0) (backend).
- IMPORTANTE: el correo manda a «Precio a mano en Precios por revisar» pero el caso queda `superseded` sin acciones (`PriceReviewSection.tsx:348`); falta i18n `actions.auto_expire` y `contract.ts:6490` (arquitecto + frontend). MENORES: FRENO-7 débil (`humanWins > -1`), `MX$1685.04` sin miles, `stuckNoticed` sin límite, primer barrido post-despliegue NO MEDIDO.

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

## Backend (backend) — 2026-12-15 · respuesta al rechazo QA del lote 5 (HEAD base 72b72f9e) · local, sin push · pendiente re-gate qa + seguridad-lead
- Correo «Entrega registrada» (BLK-6/12): solo lo entregado (accesorios = cantidad − faltante) y, si el reembolso está `succeeded`, «Reembolsada · MX$X» sin razón; el faltante abierto no aparece (`spei.templates.ts`, `pickup.service.ts`). `boveda-lak.e2e-spec` ajustado + prueba nueva con reembolso `succeeded`.
- Cancelar retiro de Lak (§4.5, BLK-13..16): `POST /shipments/:id/cancel` (dueño, `solicitado|picking`) y `POST /admin/shipments/:id/cancel-pickup` (staff, solo `picking`), un cuerpo `ShipmentsService.cancelPickup` (candado + CAS, custodia vuelve salvo faltante, 0 dinero/paquetería, idempotente, 404 `SHIPMENT_NOT_FOUND` / 409 `SHIPMENT_NOT_CANCELABLE`, correo «Retiro cancelado» 1 vez). IDOR ajeno ⇒ 404 probado.
- e2e rotas por 20270111/20270112: `revertLakSpei` revierte antes ShipmentRequest.fulfillment y `SpeiExcess`; huella congelada de `photo-stock` al día; el guion B de limpieza clasifica `SpeiExcess` como CONSERVAR (G-8). Censo BSD-B23 con `cancelPickup`.
- SPEI manual (merge bb98b114, 20270112): tabla `SpeiExcess` + `approvedBy`/estado `processing` en `SpeiBalanceReturn`; su e2e (`spei-nada-sale-solo`, `lak-spei*`) verde en BD propia.
- Rojo antes de verde: con el código del HEAD base 6/6 pruebas nuevas rojas. Medido: tsc 0, eslint 0, unit 11837 (1 rojo del censo, corregido y verde), e2e en BD propia boveda-lak, lak-spei, lak-spei-gates, spei-nada-sale-solo, photo-stock, pdb-limpieza 77/77, retiro-salida, envio-v2, vault-shipments, shipments-in-person/prep/view: todas PASS. Unit completo tras el último ajuste NO re-medido (solo el censo, 13/13).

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
