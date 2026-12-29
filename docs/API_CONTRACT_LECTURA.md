# §LECTURA — API de solo lectura para el asistente del dueño (anexo; HECHOS 2026-12-12: «Mándale las ventas nada más y luego hay que hacer un API no o mcp» · «Sí, pídeselo»)

Gates: `qa` + `seguridad-lead` (dinero + token de máquina). Convenciones del contrato principal (centavos MXN enteros, `{code,message,details}`). Precedente reutilizado: `marketing-token.guard.ts`, `marketing-token.service.ts`, `POST /admin/marketing/tokens`, `GET /admin/marketing/aggregates` (§13.4.2).

## 1. Qué es
El asistente Claude del dueño lee los números de la tienda **sin entrar al panel**, con un token propio de alcance `finance-reader`. Solo `GET`, solo agregados de dinero y «lo más vendido». **Cero cifras nuevas**: cada respuesta es la salida del MISMO servicio que alimenta el panel (paridad por construcción, ⛔ ninguna fórmula reescrita).

## 2. Endpoints de lectura (base `/api/v1/lectura`; token `finance-reader`)
Todos: `@Public()` + `FinanceReaderTokenGuard`, `GET`, `Cache-Control: no-store`, `X-Robots-Tag: noindex`.

| Ruta | Fuente (la misma que el panel) | Parámetros |
|---|---|---|
| `GET /lectura/ventas` | `SalesAnalyticsService.report()` = `GET /admin/reports/sales` (`admin.controller.ts:630`, `SalesReportDTO`) | `preset` `from` `to` `groupBy` `topSort` `kind` (iguales al panel, §15.1) |
| `GET /lectura/finanzas` | `AdminService.pnlReport()` = `GET /admin/finance/pnl` (pestaña Finanzas) **+** `FixedCostsService.breakdown()` | `from` `to` (`YYYY-MM-DD`, obligatorios) `kind` |
| `GET /lectura/mas-vendido` | el bloque `top` de la MISMA llamada a `report()` | `preset` `from` `to` `topSort` `limit` (1-50, def. 10) |

**`/lectura/ventas`** → el `SalesReportDTO` íntegro: `period`, `previousPeriod`, `firstDataDay`, `groupBy`, `totals`, `previousTotals`, `comparison`, `rows` (pedidos, cobrado, venta neta, reembolsos, ticket por día/semana/mes), `top`, `customers` (solo conteos `new/returning/distinct`), `bestDays`, `mix`.

**`/lectura/finanzas`** → `{ pnl, fixedCosts }`:
- `pnl` = la respuesta de `pnlReport` tal cual: planos de `PnlComponents` (`incomeCents`, `shippingRevenueCents`, `cogsCents`, `stripeFeesCents`, `shippingCostCents`, `refundsCents`, `profitCents`, …) + `statement` (`salesCents`, `returnsAndRefunds`, `netRevenueCents`, `costOfSales`, `grossMarginCents`, `ebitdaCents`, `iva` MEMO, `netResultCents`) + `stripeFeeEstimatedOrders/Cents`, `feeIncludedSince` y la comparación contra el periodo anterior. Con ellos el asistente ve: ventas, venta neta, costo de producto (`cogsCents`), envíos, comisiones de Stripe, reembolsos, margen y utilidad.
- `fixedCosts` = `breakdown(from,to)`: por concepto (nombre del concepto + centavos prorrateados) y total. Proyección: solo `concept`/`label`, `cents`, `totalCents`; ⛔ sin notas libres ni ids de usuario.
- El `profitCents` del panel NO resta gastos fijos (`pnl-core.ts:130`); el asistente los recibe por separado y NO inventa «utilidad después de gastos fijos»: si la calcula, lo dice como suya.
- Card Show: `pnl` trae además `cardShow` y `withCardShow`; qué viajan y la descripción de `finanzas` en MCP, en `API_CONTRACT_CARDSHOW_E4_FINANZAS.md` §4 («Entrada del conector»).

**`/lectura/mas-vendido`** → `{ period, sort, cards[{cardId,name,number,setName,finish,productType,pieces,netCents}], sets[], sealed[] }` (las tres listas de `top`, recortadas a `limit`). Límite honesto: accesorios NO salen en `top`; solo agregados en `mix.byProductType.accessory` de `/lectura/ventas`.

**Periodos (§15.2):** rangos libres en **días de México** (`America/Mexico_City`), `from`/`to` inclusivos, resueltos en el servidor con `sales-period.ts` (ventas/más vendido) y los validadores de `pnlReport` (finanzas). Rango inválido ⇒ `400 VALIDATION_ERROR` sin `details.value` (mismo comportamiento que el panel).

**Errores:** `401 UNAUTHENTICATED` (falta, inválido, revocado, caducado, de otro alcance; mensaje genérico e idéntico) · `429 RATE_LIMITED` con `Retry-After` · `400` · `404` ruta desconocida. ⛔ Ningún endpoint de escritura bajo `/lectura`.

## 3. Token `finance-reader` (administración; solo `super_admin`)
Reutiliza `MarketingApiToken` con una columna **aditiva** `scope String @default('marketing-reader')`; filas existentes quedan intactas. (Migración aditiva, sin tocar datos.)
- `POST /admin/lectura/tokens` · `super_admin` · body `{label}` → `201 {id,label,scope,expiresAt,token}`. `token` (claro, `tcghr_`+32 bytes base64url) se devuelve **una sola vez**; en BD solo SHA-256 (`token-crypto.hashToken`), comparación en tiempo constante. Caducidad = creación + 12 meses (como PV-B3). Máx. 3 activos por scope (4.º ⇒ `409`).
- `GET /admin/lectura/tokens` · `super_admin` → lista sin hash ni claro: `id,label,createdAt,expiresAt,revokedAt,lastUsedAt,status`.
- `POST /admin/lectura/tokens/:id/revoke` · `super_admin` · idempotente (revocar dos veces ⇒ 200, un solo evento). Efecto inmediato, sin desplegar.
- `GET /admin/lectura/accesos?limit=` · `super_admin` → últimos accesos. **Forma canónica (la que publica el backend):** `{tokenId, label, route, period, ip, createdAt}`; `tokenId`, `label`, `route`, `period` e `ip` pueden ser `null`; `route` es el nombre corto (`'ventas'|'finanzas'|'mas-vendido'`); `ip` truncada.
- Auditoría en `AuditLog`: `lectura.token_created|revoked` (actor = super_admin) y `lectura.read` (`entityId`=tokenId, `after`={ruta, periodo, filas}, `ip`); ⛔ nunca el claro, el hash ni la cabecera.
- **Aislamiento de alcance:** `MarketingTokenService.verify` filtra `scope='marketing-reader'`; el nuevo guard exige `scope='finance-reader'`. Un token del otro alcance ⇒ `401` y cuenta como fallo de IP.
- **Throttle:** 120 peticiones/hora por token (ventana deslizante, `SlidingWindowCounter`); 10 fallos/10 min por IP ⇒ 429, **solo para peticiones con token inválido o sin token**: un token VÁLIDO nunca se bloquea por la IP (LEC-S2), así la IP compartida de Vercel no corta al asistente; el tope por token sigue en 120/h. La IP es `req.ip` (con `trust proxy`), no se parsea `X-Forwarded-For` a mano.
- **Tope de rango (LEC-S3):** `finanzas` admite hasta 400 días; `ventas` y `mas-vendido` heredan el tope del panel de 366 días (más ⇒ `400` «period longer than 366 days»); sobre el tope de `finanzas` ⇒ `400 VALIDATION_ERROR`. Parámetros repetidos (`from[]=`, `from=a&from=b`) ⇒ `400 VALIDATION_ERROR` (LEC-S4).

## 4. Cómo llega el asistente (conectividad; DECIDIDO opción A)
Medido 2026-12-12 desde el entorno en la nube (dato del encargo): `api.tcghunt.mx` ⇒ proxy de salida `502 connect_unreachable` (3/3); `tcghunt.mx` (Vercel) responde, `/api/v1/health` ⇒ 404 (sin rewrite).
- **Opción A (elegida):** rewrite de Vercel con **tres reglas exactas, sin `:path*`** (B1/LEC-S1): `/api/lectura/ventas`, `/api/lectura/finanzas` y `/api/lectura/mas-vendido` → `https://api.tcghunt.mx/api/v1/lectura/<misma>` (`frontend/vercel.json` o `rewrites()` de `next.config.mjs`). Cualquier otra ruta, incluidas las codificadas (`%2e%2e`), ⇒ 404 en Vercel. Se conserva el dominio que ya alcanza el entorno, la cabecera `Authorization` pasa tal cual y la lista de rutas expuestas es de 3 (`ventas`, `finanzas`, `mas-vendido`), no la API entera. Es nuestro: no depende de la red de Anthropic.
- Opción B (averiguar por qué `api.tcghunt.mx` no responde desde esa red): descartada como camino principal; probablemente es la lista de dominios permitidos del entorno del dueño, fuera de nuestro control.
- Al devops le toca: (1) el rewrite, (2) que ninguna regla de Vercel/Cloudflare (WAF, bot-fight, caché) lo bloquee ni cachee (`no-store` se respeta), (3) `trust proxy` y `X-Forwarded-For` correctos de Vercel a Railway, (4) comprobar con `curl` desde fuera que `/api/lectura/ventas` sin token ⇒ `401` JSON (y no 404/502), (5) CORS no hace falta (no es navegador). Registrar en `docs/STATUS.md`.

## 5. REST primero, MCP después (DECIDIDO)
Primero **solo REST**: el asistente usa `curl` con la cabecera `Authorization: Bearer $TIENDA_LECTURA_TOKEN` (mismo patrón que `TIENDA_PANEL_TOKEN` de marketing). Es lo más simple que funciona y ya cubre el 100 % de lo pedido. El servidor MCP (conector de Claude, envoltura fina de estas 3 rutas) vive en `API_CONTRACT_LECTURA_MCP.md` (LMCP-1..16; dueño 2026-12-12).

## 6. Qué hace el dueño (sin pasar secretos por chat)
1. En el panel › Ajustes › «Acceso de lectura» pulsa **Crear acceso**; copia el token que se muestra UNA vez.
2. Lo guarda como secreto `TIENDA_LECTURA_TOKEN` en el entorno de su sesión de Claude con el formulario seguro de secretos (nunca en el chat ni en un archivo).
3. Para cortar el acceso: **Revocar** en el mismo lugar (inmediato).
Excepción a la regla AUTO (costo para el dueño): al año el token caduca y hay que crear otro y volver a guardarlo; el panel avisa con un aviso visible desde 30 días antes y el asistente recibe `401` claro al caducar. No hay forma automática de re-entregar un secreto sin exponerlo.

## 7. Regla AUTO
(a) Sin job: lectura bajo demanda; el aviso de caducidad se calcula al abrir el panel. (b) Reintento: son `GET` idempotentes; ante `429` el asistente espera `Retry-After`. (c) Datos dudosos: no hay cuarentena; se devuelve lo que el panel muestra, con sus marcas (`shippingCostMissingCount`, `stripeFeeEstimated*`, `basis`). (d) Crecimiento: más cartas/sets salen solos en `top`; un campo NUEVO en los DTO no se cuela solo: el test de forma (LEC-9) falla hasta que seguridad-lead lo revise.

## 8. Criterios de aceptación (LEC-n; cada uno con su prueba)
| # | Criterio | Prueba |
|---|---|---|
| LEC-1 | Sin cabecera `Authorization`, o con basura ⇒ `401` en las 3 rutas | e2e: 3 rutas × {sin, basura} = 6/6 |
| LEC-2 | Token caducado ⇒ `401` | e2e con `expiresAt` en el pasado (reloj inyectado) |
| LEC-3 | Token revocado ⇒ `401` en la siguiente petición, sin desplegar; revocar 2 veces ⇒ un solo `lectura.token_revoked` | e2e |
| LEC-4 | El token `marketing-reader` ⇒ `401` en `/lectura/*`; el `finance-reader` ⇒ `401` en `/admin/marketing/aggregates` | e2e en ambos sentidos |
| LEC-5 | Ni el operador (`vault_operator`), ni un `customer`, ni siquiera el `super_admin` con JWT leen `/lectura/*` (⇒ `401`); y el token `finance-reader` ⇒ `401` en CUALQUIER ruta `/admin/*` y `/users/*` | e2e: 4 principales × `/lectura/ventas` + token × muestra de 10 rutas admin |
| LEC-6 | Solo `super_admin` crea/lista/revoca tokens y ve accesos; operador ⇒ `403` AUDITADO (`attempted:'lectura_token'`); `POST` por token ⇒ `401` | e2e |
| LEC-7 | El claro se muestra una sola vez (`POST` lo trae; `GET` nunca); la BD guarda solo hash; el claro no aparece en logs ni `AuditLog` | test unitario + grep de logs en e2e + `SELECT` de la fila |
| LEC-8 | **0 datos personales**: ninguna respuesta de las 3 rutas contiene correos, teléfonos, nombres de persona, direcciones ni ids de usuario/pedido | test con fixtures sembradas con correo/nombre/dirección conocidos ⇒ `JSON.stringify(body)` no contiene ninguno (0/N); más barrido de claves prohibidas (`email`,`name` de persona,`address`,`phone`,`userId`,`orderId`) |
| LEC-9 | Forma cerrada: el conjunto de claves de cada respuesta coincide con un snapshot revisado; una clave nueva rompe el test | snapshot de claves recursivas en CI |
| LEC-10 | **Paridad**: para el mismo rango (≥ 5 rangos: hoy, 7 d, mes, mes pasado, libre cruzando fin de mes) `/lectura/ventas` ≡ `GET /admin/reports/sales` y `/lectura/finanzas.pnl` ≡ `GET /admin/finance/pnl` (`deepEqual`, mismos centavos); `fixedCosts` ≡ `breakdown` | e2e 5/5 rangos × 2 + `mas-vendido.cards` ≡ `top.cards` recortado |
| LEC-11 | Días de México: un pedido a las 23:30 del 31 (CDMX) cae en el día 31 y no en el 1; `from`/`to` inclusivos | e2e con pedidos en fronteras (reusa los casos de §15.2) |
| LEC-12 | Solo lectura: `POST/PUT/PATCH/DELETE` bajo `/lectura` ⇒ `404`/`405`; las 3 rutas no escriben en BD salvo `lastUsedAt` y `AuditLog` | test de rutas + conteo de filas antes/después |
| LEC-13 | Throttle: petición 121 en una hora ⇒ `429` con `Retry-After`; 10 tokens inválidos desde una IP ⇒ `429` a esa IP, no a otra | e2e con reloj inyectado |
| LEC-14 | Auditoría: cada lectura exitosa deja `lectura.read` con tokenId, ruta y periodo; `GET /admin/lectura/accesos` la lista; sin claro ni hash | e2e |
| LEC-15 | Máx. 3 tokens activos `finance-reader`; el 4.º ⇒ `409`; caducidad = +12 meses | e2e |
| LEC-16 | Conectividad: desde fuera, `GET https://tcghunt.mx/api/lectura/ventas` sin token ⇒ `401` JSON con `Cache-Control: no-store`; con token válido ⇒ `200`; el resto de `/api/*` en `tcghunt.mx` sigue en `404`, incluidas `/api/lectura/`, `/api/lectura/x`, `/api/lectura/ventas/x` y `/api/lectura/%2e%2e/health` | `curl` de devops tras desplegar; evidencia en `docs/STATUS.md` |
| LEC-17 | Las migraciones son aditivas: filas de `marketing-reader` existentes siguen válidas y `aggregates` responde igual | e2e de regresión de marketing (suite actual verde) |
| LEC-S2 | Un token válido con la IP en 429 por fallos ajenos ⇒ `200`; el tope de IP solo cuenta/bloquea token inválido o ausente | e2e |
| LEC-S3 | `finanzas`: > 400 días ⇒ `400 VALIDATION_ERROR`, 400 exactos ⇒ `200`; `ventas` y `mas-vendido`: > 366 días ⇒ `400` «period longer than 366 days», 366 exactos ⇒ `200` | e2e 3 × 2 |
| LEC-S4 | `from[]=…` y `from=a&from=b` (igual `to`) ⇒ `400 VALIDATION_ERROR` | e2e |
| LEC-18 | Panel: «Acceso de lectura» solo para `super_admin`, token mostrado una vez con «Copiar», estado/caducidad/último uso, aviso a 30 días, revocar con confirmación; operador no ve la sección | e2e UI + captura |

## 9. Tareas
- **backend**: columna `scope` + migración aditiva; `FinanceReaderTokenGuard` (parametrizar `MarketingTokenService` por scope, sin duplicar), `LecturaController` (3 rutas, solo llaman a `SalesAnalyticsService`/`AdminService.pnlReport`/`FixedCostsService`), `LecturaAdminController` (4 rutas), proyección de `fixedCosts`, auditoría `lectura.*`, suites LEC-1..15 y 17. Módulos `orders/payments` NO se tocan. Estimado: ~450 líneas + ~600 de pruebas.
- **frontend**: sección «Acceso de lectura» en Ajustes (super_admin): crear/mostrar una vez/copiar, lista, revocar, aviso de caducidad, lista de accesos recientes; textos es/en; LEC-18. ~250 líneas + pruebas.
- **devops**: sección 4 (rewrite, WAF/caché, `trust proxy`, `curl` de verificación LEC-16). ~15 líneas de configuración.
- **seguridad-lead / qa**: LEC-4, 5, 7, 8, 9, 13 y la paridad LEC-10 con datos reales de producción en solo lectura.

## 10. Preguntas abiertas
Ninguna bloquea. Las lecturas nuevas (inventario, compras y demás) viven en `API_CONTRACT_LECTURA_2.md`, cada una con su paridad y su alcance de datos.
