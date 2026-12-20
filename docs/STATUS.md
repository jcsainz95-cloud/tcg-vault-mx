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

- **§SEGURO-DIN medición (2026-12-20)**: `run-prod-probe.sh run --only M-SD` (nuevo; solo cotiza, lista blanca intacta; `test` 7/7). 78 peticiones, `balanceUnchanged:true`, rc 0. Curva = 1 % del valor hasta 5,000; desde 5,500 1 % + 70 (no plana; 10,000 → 170; 25,000 → 320); acepta no redondos, <2,500 y >10,000. Tabla y respuestas M-SD-1..7 en `docs/specs/SEGURO_DIN_CURVA_MEDIDA.md`. NO MEDIDO: reutilización a +15/+60 min.
## Seguridad — hallazgos ABIERTOS (seguridad-lead) — 5.ª compuerta §SEGURO-DIN L1 sha faffb1ee (delta fe1e9446..faffb1ee, 27 ficheros): seguridad APROBADO CON OBSERVACIONES (0 críticos/altos, 1 medio) · calidad APROBADO CON OBSERVACIONES
- Medido local (Postgres 55442, Redis 56389, copia, proveedor doble, 0 guías, 0 llamadas reales). Unit 115/115 (shipping-quote+shipments+dials); e2e 12 suites 289/289 (incluye `seguro-din-l1` 9/9). Una 1.ª tanda dio 86 rojos por MI ablación que dejó piso>tope en la BD (artefacto; limpia 289/289). gitleaks `--redact` sobre el rango: 0 hallazgos; `npm audit --omit=dev`: back 13 moderados, front 1, 0 altos/críticos, sin cambio de dependencias en el lote.
- Dinero: el token firma `h` = hash de (paquete, cajas, kg, D por caja) y `snap` con D y fuente; `gate` lo compara con el perfil del carrito actual: D distinto ⇒ `ok:false`; mismo D con otro valor ⇒ mismo hash y mismo cobro (correcto: el costo depende de D). Medido: 260,000/290,000/300,000 ⇒ D 300,000 hash igual; 300,001 ⇒ 350,000 hash distinto; modo `tiers` ⇒ 1,000,000 hash distinto. Caché `shipq:v1:cp:paquete:kg:D/100` incluye D. Eco que no coincide ⇒ `insuranceCents:null` ⇒ respaldo = ancla ≥ D (por arriba, nunca por debajo; unit + e2e SD-5). Redondeo: D≥valor con 20,000 aleatorios; v=0,-5,1.5,1e300,Infinity ⇒ piso/null; NaN ⇒ NaN (solo entrada corrupta). Costo real vs cobrado cuando el eco falla: NO MEDIDO (carrier real).
- Ajustes: PUT de operador ⇒ 403 `MONEY_OUT` de CLASE (medido 3/3: modo, mismo valor, GET); claves desconocidas/snake_case/curva ⇒ 422 (curva por cualquier camino de `PUT`; los otros escritores de `ConfigSetting` usan claves fijas); piso>tope con dos PUT concurrentes (piso↑ ∥ tope↓): CON candado 0/30 rotos, ABLACIÓN sin `pg_advisory_xact_lock` 28/30 rotos. Auditoría `settings.update` verificada por e2e. Mutaciones en copia (restaurada): `ceil→floor` D 12 rojos; `>=→>` ancla 2; tabla/curva invertida 1; tope ignorado 2; eco siempre ok ⇒ 1/9 e2e (sin unit directo de `insuranceEchoOf`); `ceil→floor` en el proporcional `insurance.ts:80` SOBREVIVE 0 rojos.
- **SD-S1 MEDIO (backend + arquitecto; condición dueño decide techo duro; caduca 2027-01-31; candado: unit que rechace tope > techo):** `shipping_insurance_cap_cents` y `_floor_cents` sin máximo (`shipping-dials.ts` validateInsuranceCap/Floor; medido `PUT cap 99,999,999,999 ⇒ 200`). Solo `super_admin`, pero el tope deja de ser freno: nunca 409 y el respaldo es proporcional sobre la última ancla (15,000 ⇒ 255 estimado vs 220 medido; 25,000 ⇒ 425 vs 320: cobra de más, lado seguro). Riesgo de negocio: asegurar sobre lo que la paquetería paga (condiciones de reclamo NO MEDIDAS).
- SD-S2 BAJO (backend, 2027-01-31): `loadInsuranceSettings` (`insurance-settings.ts:22`) usa `Number()` sin validar. Fila corrupta (solo por SQL directo; el PUT valida): paso -50000 ⇒ D=100,000 para valor 123,456 (SUB-ASEGURA, falla abierto); paso texto/floor NaN ⇒ D=NaN (cerrado: adapter `assertPositiveInt`); paso 0/tope null ⇒ 409; `tiers` null ⇒ 500; curva sin validar forma. Reproducir: `/tmp/claude-0/s/336600705582/scratchpad/seg-seguro/p.ts`. Arreglo: sanear y caer a defecto/`tiers`; la misma validación servirá al job L2.
- SD-S3 BAJO (backend, 2027-01-31): dos implementaciones del respaldo: `insurance.ts:72 insuranceBackupCostFor` (guía) y `ship-quote-math.ts insuranceCostFor` (cotizador) ⇒ deriva (la 1.ª es la del mutante vivo). Unificar. SD-S4 BAJO (backend): el JSDoc de `assertBuylistCrossDials` quedó sobre `assertInsuranceFloorCap` (`settings.service.ts:~935-958`); `view()` hace 6 lecturas más por cotización pública (`Promise.resolve(insurance.tiers)` huele).
- SD-S5 BAJO (frontend, 2027-01-31): `ShippingSection.tsx` `ins.patch()` manda las 4 claves en cada guardado del súper ⇒ puede pisar un cambio reciente de otro súper y audita sin cambio. `InsuranceBlock.tsx:66-68` `?? 0` inalcanzable (`invalid` corta el PUT, ShippingSection.tsx:531) y el servidor lo rechazaría (422). Sin `dangerouslySetInnerHTML`; solo súper edita; curva nunca viaja.
- SD-S6 BAJO (arquitecto): `docs/specs/SEGURO_DIN_CURVA_MEDIDA.md:4` publica el saldo exacto 2,073.30 en repo público (precedente `SKYDROPX_API_PROD_RESULTADOS.md:10`): no es secreto pero es dato de la empresa; sugerido redondear o quitarlo.
- Transición y reversión (riesgo de negocio, sin rechazo): al desplegar, tokens vivos emitidos en `tiers` caen en `ok:false` (hash de D distinto) ⇒ re-cotizar, sin doble cobro ni pedido atorado (pedidos ya cobrados congelan su cargo; la guía en `dynamic` cuesta ≤ lo cobrado). Revertir a `tiers` DESPUÉS de cobrar en `dynamic` hace que la guía cueste hasta MX$170 contra un cobro menor: avisar al dueño. Pedido sobre el tope: se cobra estimado proporcional y la guía da 409 `insurance_tier` hasta subir el tope = igual que antes (SD-22, no nuevo). Sonda `9420c367`: lista blanca intacta (token + cotizaciones), `SKYDROPX_ALLOW_SPEND`/CI/test la frenan, `M-SD` solo cotiza; su prueba NO MEDIDA (prohibido `run-prod-probe.sh`).
- Vigentes previos: BC-S4/S5/S6/S7, AF-S1/S2, PA1-S1/S2/S3, PPT-S8/S7, FRENO-S4/S3/S2, EV-S8, C-B, EV-S10, EV-S11, H7 (2027-01-31); aceptados PPT-S5, FRENO-S1. NO MEDIDO: Semgrep, carrier real (eco/compra/reclamo), XFF del edge, frontend compilado y vitest del lote, medianoche CDMX, `ShippingSection.test.tsx`, camino cliente con NaN de punta a punta.

## QA (qa)
- **sha `6517181a` (delta `b022a82a..6517181a`: ronda E, solo `backend/src/modules/pricing/`; frontend 0 líneas, medido) · §PRECIO-EVIDENCIA L1, 4.ª compuerta: APROBADO CON OBSERVACIONES (qa; seguridad-lead aparte).** Árbol principal, PG 55532/55533, Redis 56479, PPT/TCGCSV simulados, llave sin definir. Navegador: NO MEDIDO (frontend idéntico; vale el panel de la 2.ª compuerta).
- **Regresión [MEDIDO]:** backend jest 687/687 suites (11,938), tsc 0, lint 0, doc-size rc 0. Integración COMPLETA como CI, `--shard=1/2` y `2/2`, BD limpia y Postgres propio cada una: 154/154 + 154/154 = 308/308 suites; 2,341 + 3,181 = 5,522 pruebas verdes, 2 omitidas, 0 rojos (+1 suite y +10 pruebas frente a la 3.ª compuerta). e2e de precio-evidencia (rondaA/B/E, etapa1/2; incluye A12, A19, D1, D4): 5 suites, 75/75.
- **A22 (a)–(k) cubiertas** por `price-evidence-rondaE.e2e-spec.ts:188-305` y 3 unitarias; (i) NO tiene prueba propia en el repo (solo A16): la medí yo, ver abajo. Mutaciones en copia fuera del repo, todas en rojo y restauradas a verde: `effectiveClass` fuera de `applyInner` ⇒ 6 e2e rojas ((a)(b)(c)(d)(f)(j)); `isLocallySuspect` viejo ⇒ (k) roja; `watchViolations` viejo ⇒ (h) roja (e2e + unitaria); umbral sin `high` = 3 ⇒ (d) y unitaria `requiredSales` rojas; quitar la línea explícita ⇒ unitaria roja (el e2e no, porque `null×5=0` también da 5: la línea solo protege `undefined`).
- **Lo que backend dejó a medias, medido [N=1 cada uno]:** (i) fila efectivamente sospechosa (previa `sin_respaldo`, sin `high` hoy) con fallo POR FILA forzado ⇒ `sin_verificar`, referencia 6000 intacta, la sana del set se escribe (1000) y queda `coherente`. (c) previa `sospechosa`, sin `high`, sin fusible: hay 1 consulta; PPT contesta 0 ventas ⇒ `sin_respaldo` (no `sin_verificar`); PPT caído ⇒ `sin_verificar`; ambas con la referencia previa. (k) corrida entera falla: fila sin `high` y sin previo no se escribe; fila con `high` sana sí.
- **Diferencial en HEAD [MEDIDO, 2 sets, 11 cartas, 6 días, día 4 con fusible, + fila «de régimen»: previa de corte y desde el día 5 sin `high`]:** `off` vs `origin/production` 0 diferencias; `shadow` 0 diferencias de dinero (11 filas de evidencia, 12 de auditoría); `on` difiere SOLO en `c2`, `c7` (fusible) y `c8` (régimen): producción publica 385,000 centavos USD desde el día 5 (pieza propia 9,938,700) y con `on` se queda en 74,940 (1,936,900).
- **Calendario [N=1 por caso]:** corrida 3 ⇒ `on` y corta; un día de fusible no cuenta (promueve el día 4, 1 aviso); un solo set no cuenta; el dueño que toca el modo se queda el interruptor 5/5. La no-obstrucción por fila de corte sin `high` y el bloqueo por un `non_suspect_change` real los cubren (h) y A18, verdes.
- **O3 BAJA (arquitecto, 2027-01-31):** el contrato A22(c) dice «sin fusible ⇒ `sin_verificar` y consulta», pero con PPT que contesta 0 ventas el veredicto correcto (y medido) es `sin_respaldo`; el texto debe decir «de corte».
- **O4 BAJA (backend, 2027-01-31):** `isLocallySuspect` (`price-evidence.service.ts:256-260`) congela con la corrida entera caída TODA fila con market y sin `high`, aunque nunca haya sido sospechosa. Hoy 0 filas del feed real sin `high` (0/41,939): sin impacto; añadir prueba propia de (i).
- **O1** (761 filas `1st Edition` sin variante PPT, H7) sigue abierta, BAJA, backend, 2027-01-31. **O2** cerrada antes.
- **NO MEDIDO:** navegador/panel en esta versión, universo entero en BD, graduadas/sellado/auto-enlace en el diferencial, PPT y correo reales, cola BullMQ, carga con 41,939 filas.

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

## Backend (backend) — 2026-12-20 · §SEGURO-DIN L1 (SD-1..15, SD-19..24) · local, sin push · pendiente gate qa + seguridad-lead
- Regla: `insurance.ts` (`insuranceDeclaredFor`, respaldo por arriba curva ∪ tabla, `insuranceCoverageForSettings`); ajustes `shipping_insurance_{mode,step_cents,floor_cents,cap_cents,curve_auto}` (defecto por código, sin migración; cap ≥ floor en transacción; curva: PUT 422). Guía: `label-quote.service.ts`; cliente: `ship-profile.ts` (`perBoxCoverageOf`, D en la clave de caché), `shipping-quote.service.ts` (warn `insurance_echo_mismatch`, snapshot con `declaredPerBoxCents`/`insuranceSource` solo en `dynamic`).
- Pruebas: unit `seguro-din.l1.spec.ts` 26; e2e `seguro-din-l1.e2e-spec.ts` 9; rojas tras mutar (ceil→floor: 12; sin warn: 1). Existentes de escalones fijan modo `tiers` (sdx-d2b, bsd-b2-inbound, env3, shipping-quote.service.spec); solo `sdx-d.dials.spec` amplía su lista cerrada con las 5 claves nuevas.
- Verificación: unit 688 suites / 11,964 verdes; tsc y lint 0 errores; e2e afectados 9 suites verdes (Postgres propio). NO MEDIDO: integración completa; L2 no construido.

## Frontend (frontend) — 2026-12-20 · §SEGURO-DIN L1 (SD-21/22) · local, sin push · pendiente gate qa + seguridad-lead
- SD-21 Ajustes → Envíos: `m10/sections/InsuranceBlock.tsx` (modo «Por valor real»/«Por niveles, como antes», paso, mínimo, tope, ejemplo vivo, curva `shippingInsuranceCurveAuto` solo lectura). Solo `super_admin` edita y manda las 4 claves; la curva nunca viaja. Tabla de respaldo = la de siempre. Tipos en `contract.ts` junto a `ShippingInsuranceTier`.
- SD-21 «Capturar guía»: `m4/capture/QuoteViews.tsx` línea «Asegurado D (valor V) · seguro X · fuente cotización/curva de respaldo» (D=`coverageCents`, V=`insuredValueCents`, X=`breakdown.insuranceCents` y fuente de la tarifa elegida).
- SD-22: checkout sin cambios (cero archivos de checkout en el diff). Pruebas: ShippingSection+m4 29 archivos/404 verdes; i18n 650; tsc 0; lint rc 0.
- NO MEDIDO: servidor real (claves camelCase supuestas), captura visual a 390 px, lector de pantalla, contraste numérico.
- PE-15 (anterior): `PriceEvidenceSection.tsx`, 13/13, sin cambios.


## Cierre de stream / release (devops)
Último publicado: `production` = `5db6984e` (PR #121, 2026-11-05). `main` va **587 commits detrás** de `production`
(medido 2026-11-06 con `git rev-list --left-right --count origin/main...origin/production`).
- Correcciones de gate (2026-12-18): C1 cerrado: `ids-quick-add.spec.ts:49` vuelve a `masterSet.searchSet` (carpeta ADMIN `/es/admin/m1`, BCA-7); los otros 7 specs reetiquetados entran por `/es/buylist` (cotizador) = correctos. Vacío doble cerrado: con 0 sets y 0 cartas un solo estado «Sin resultados / No encontramos sets ni cartas con ese nombre.» (`emptyIndexQuoterTitle` es/en; `QuoterCardSearch` prop `hideWhenEmpty`); otros modos igual. BC-S2: `QuoterCardSearch.test.tsx` exige `AbortSignal` y `aborted` de la 1.ª petición; mutación (quitar `{ signal }`) ⇒ roja, restaurada. Abiertos (no tocados): BC-S3, filtro por subcadena del número. Playwright (CI=1, build+start): 8 specs 60/60 por config por defecto (ids-quick-add 7/7, buylist-bmk 2/2, buylist 37/37, master-set-plate 8/8, master-set 3/3, miv-market-iva 1/1, sell-cart-persist 2/2) + measurement-on 39/39 con `playwright.measurement-on.config.ts` (la por defecto lo ignora). Vitest master-set+buylist+i18n 215/215, tsc 0, lint 0 errores. NO MEDIDO: lector de pantalla.
