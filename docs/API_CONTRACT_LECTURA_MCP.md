# §LECTURA-MCP — Conector de Claude (servidor MCP de solo lectura) sobre §LECTURA (anexo; dueño 2026-12-12: «Sí, pídeselo»)

Gates: `qa` + `seguridad-lead` (dinero + token de máquina). Extiende `API_CONTRACT_LECTURA.md` (LEC-n); allí se reemplaza su §5 «REST primero». Convenciones: centavos MXN enteros, errores `{code,message,details}` en REST. Ampliación (`inventario` y siguientes): `API_CONTRACT_LECTURA_2.md`.

## 1. Qué es y por qué
La app de Claude solo acepta **servidores MCP** como «custom connector», no una API suelta. Se añade UNA ruta, `POST /api/v1/lectura/mcp`, que habla MCP y es una envoltura fina de las 3 rutas de §LECTURA: llama a los MISMOS servicios (`SalesAnalyticsService.report()`, `AdminService.pnlReport()` + `FixedCostsService.breakdown()`), así que la paridad es por construcción (⛔ ninguna cifra ni fórmula nueva). Las rutas REST siguen vivas (curl del asistente).

Hechos medidos 2026-12-12 (docs oficiales de Anthropic: support.claude.com/en/articles/11175166; claude.com/docs/connectors/building y /authentication):
- El conector llama desde la nube de Anthropic (IPv4 `160.79.104.0/21` y `153.61.208.0/20`), solo puerto 443. Transporte recomendado: **Streamable HTTP** (SSE es legacy).
- Interfaz Pro/Max, «Sign-in method»: `OAuth`, `API key` o `No sign-in`. Con «API key» + «Send as: Authorization: Bearer», Claude manda `Authorization: Bearer <llave>` fijo.
- `https://tcghunt.mx/api/lectura/ventas` sin token ⇒ 401 JSON `no-store` en producción (el rewrite llega al backend). `api.tcghunt.mx` desde la nube de conectores: **NO MEDIDO** (por eso se usa el dominio de Vercel).

## 2. Decisiones
1. **Autenticación: «API key» con `Authorization: Bearer`**, el MISMO token `finance-reader` (`tcghr_…`) y el MISMO `FinanceReaderTokenGuard` de §LECTURA (caducidad 12 m, revocación inmediata, máx. 3 activos, auditoría). Sin OAuth. **Deuda explícita:** si algún día se quiere «Sign in» sin pegar llave, OAuth exigiría descubrimiento RFC 9728/8414, PKCE S256 y `resource`; no se hace ahora.
2. **Endpoint:** URL pública `https://tcghunt.mx/api/lectura/mcp` = 4.ª regla EXACTA del rewrite de Vercel `/api/lectura/mcp` → `https://api.tcghunt.mx/api/v1/lectura/mcp`. Sigue sin `:path*`; el resto de `/api/*` ⇒ 404.
3. **Servidor a mano, sin dependencia nueva** (RECOMENDADO y DECIDIDO). Razón: el protocolo necesario son 4 métodos JSON-RPC sin sesión ni streaming (~150 líneas con validación); `@modelcontextprotocol/sdk` arrastra un árbol de dependencias (express, zod, eventsource, cors, etc.) y su superficie HTTP propia, en un repo público y en el módulo que toca dinero; cada versión nueva sería código ajeno a auditar. Costo: si el protocolo cambia, se actualiza a mano; se mitiga con negociar versión y tests con un cliente real (LMCP-12). Si el SDK se quisiera luego: versión exacta fijada en `package-lock`, `npm audit` limpio y revisión de seguridad-lead antes de entrar; **como cliente de pruebas SÍ puede usarse como devDependency** (no se despliega).
4. **Stateless:** sin `Mcp-Session-Id`, sin estado entre peticiones, sin SSE. `GET /lectura/mcp` ⇒ `405` con `Allow: POST`. `DELETE` ⇒ `405`.
5. Solo lectura, **0 herramientas de escritura, 0 PII** (mismas proyecciones que §LECTURA).

## 3. Protocolo (JSON-RPC 2.0 sobre `POST`)
Request: `Content-Type: application/json`, cuerpo ≤ 16 KB, un solo objeto (un arreglo/batch ⇒ error `-32600`; fuera del estándar 2025-06-18). Respuesta: `200` `application/json` (nunca `text/event-stream`). Todas las respuestas llevan `Cache-Control: no-store` y `X-Robots-Tag: noindex`.

| Método | Respuesta |
|---|---|
| `initialize` | `{protocolVersion, capabilities:{tools:{listChanged:false}}, serverInfo:{name:"tcg-hunt-lectura", version}, instructions}`. `protocolVersion`: eco de la del cliente si es `2025-06-18`, `2025-03-26` o `2024-11-05`; si no, `2025-06-18`. `instructions` (es): «Solo lectura de ventas y finanzas de TCG HUNT; dinero en centavos MXN; días de México; sin datos personales.» |
| `notifications/initialized` (y cualquier otra `notifications/*`, sin `id`) | `202 Accepted`, sin cuerpo |
| `ping` | `{}` |
| `tools/list` | las 3 herramientas de §4 (sin paginación) |
| `tools/call` | `{content:[{type:"text",text:<JSON.stringify del MISMO cuerpo que devuelve la ruta REST>}], isError:false}` |
| otro método | error `-32601` |

Errores: JSON inválido `-32700`; forma inválida `-32600`; `params` inválidos o herramienta desconocida `-32602`; validación de negocio (rango inválido, > tope, parámetro repetido) ⇒ resultado de herramienta con `isError:true` y `text` = `code`+`message` del 400 equivalente (sin `details.value`), para que el modelo lo corrija; fallo interno `-32603` genérico (sin traza). Auth: **HTTP `401`** (no un JSON-RPC 200) con el cuerpo `{code:"UNAUTHENTICATED",message}` idéntico y genérico de §LECTURA, más `WWW-Authenticate: Bearer`; `429` con `Retry-After`.

Cabecera `Origin`: Claude (servidor a servidor) no la envía. Si viene y no es de `claude.ai`/`claude.com`/`*.anthropic.com` ⇒ `403` (anti DNS-rebinding). Sin CORS. `Accept` no se exige estricto (se acepta `*/*`, `application/json`, o ambos).

## 4. Herramientas (todas `annotations:{readOnlyHint:true, destructiveHint:false, idempotentHint:true, openWorldHint:false}`)
`inputSchema` JSON Schema con `additionalProperties:false`; fechas `YYYY-MM-DD` (días de México, inclusivos). Parámetros repetidos no existen en JSON; un tipo erróneo ⇒ `-32602`.

| Herramienta | Servicio (el mismo que la ruta REST) | Parámetros | Tope |
|---|---|---|---|
| `ventas` | = `GET /lectura/ventas` | `preset?`, `from?`, `to?`, `groupBy?` (day/week/month), `topSort?`, `kind?` (enums = los del panel, §15.1) | 366 d |
| `finanzas` | = `GET /lectura/finanzas` (`{pnl,fixedCosts}`) | `from`, `to` (obligatorios), `kind?` | 400 d |
| `mas_vendido` | = `GET /lectura/mas-vendido` | `preset?`, `from?`, `to?`, `topSort?`, `limit?` (1-50, def. 10) | 366 d |

Descripciones (es, textuales para `description`):
- `ventas`: «Ventas de la tienda en un periodo (días de México): pedidos, cobrado, venta neta, reembolsos, ticket promedio, comparación con el periodo anterior, más vendido y mezcla por tipo de producto. Montos en centavos MXN. Solo agregados; sin datos de clientes. Máx. 366 días.»
- `finanzas`: «Estado de resultados del periodo: ventas, venta neta, costo del producto, envíos, comisiones de Stripe, reembolsos, margen y utilidad, más gastos fijos prorrateados por concepto. Montos en centavos MXN. La utilidad NO resta gastos fijos; si los restas, dilo como cálculo tuyo. Máx. 400 días.»
- `mas_vendido`: «Cartas, sets y producto sellado más vendidos del periodo (piezas y venta neta en centavos MXN). Los accesorios no aparecen aquí, solo agregados en `ventas`. Máx. 366 días.»

Implementación: la lógica de cada ruta REST se extrae a un método de servicio compartido (`LecturaService.ventas|finanzas|masVendido(params)`) que usan AMBOS controladores; ⛔ copiar validaciones. Los mismos topes y validadores (`sales-period.ts`, `pnlReport`).

## 5. Seguridad y operación
- Guard + throttle de §LECTURA: 120 peticiones/h por token (cada `POST` autenticado cuenta, inicialización incluida; uso normal ≈ 3-6 por conversación); 10 fallos/10 min por IP **solo** para token inválido/ausente; un token válido nunca se bloquea por IP (LEC-S2). IP = `req.ip`.
- Token `marketing-reader` o de otro alcance, caducado o revocado ⇒ `401` (idéntico a REST) y cuenta como fallo de IP.
- Auditoría: cada `tools/call` exitosa ⇒ `lectura.read` con `after={ruta:'ventas'|'finanzas'|'mas-vendido', periodo, filas, canal:'mcp'}`; `GET /admin/lectura/accesos` la lista igual (la columna `route` mantiene el nombre corto; `canal` no cambia el DTO de accesos). `initialize`/`tools/list` NO se auditan, sí cuentan en el throttle y actualizan `lastUsedAt`. ⛔ Nunca token, hash, cabecera ni cuerpo en logs.
- Los logs de aplicación registran método MCP, nombre de herramienta, estado y duración; ⛔ no argumentos ni resultados.
- Tamaño: respuesta ≤ ~200 KB (las rutas ya acotan filas por rango); si un rango la superara ⇒ `isError:true` pidiendo un rango menor.

## 6. Devops (conectividad)
Añadir la 4.ª regla exacta a `frontend/vercel.json` (o `rewrites()`), sin `:path*`. Verificar con `curl` desde fuera tras desplegar y dejar evidencia en `docs/STATUS.md`: `POST /api/lectura/mcp` sin token ⇒ `401` JSON `no-store` (no 404/502); `GET` ⇒ `405` o `401` (sin token primero); rutas vecinas (`/api/lectura/mcp/x`, `/api/lectura/mcp/`, `/api/lectura/%2e%2e/health`) ⇒ `404`. WAF/bot-fight/caché de Vercel o Cloudflare no deben bloquear las IPs de Anthropic ni cachear `POST`. Se actualiza `scripts/lectura-probe.sh` con el caso MCP. Si Vercel diera timeout/limite de cuerpo, se anota en STATUS (no se espera: cuerpos < 16 KB, respuesta < 200 KB).

## 7. Qué hace el dueño (nunca pasar la llave por chat)
1. Panel › Reportes › Ajustes › «Acceso de lectura» › **Crear acceso**; copiar el token (se muestra una vez).
2. En Claude › Settings › Connectors › **Add custom connector**: URL `https://tcghunt.mx/api/lectura/mcp`.
3. «Sign-in method» = **API key**; «Send as» = **Authorization: Bearer**; pegar la llave ahí (solo ahí; nunca en un chat).
4. Para cortar: **Revocar** en el mismo panel (inmediato). Excepción AUTO ya declarada en §LECTURA: al año caduca y hay que crear otro y pegarlo de nuevo (aviso desde 30 días antes). El panel muestra estos pasos (texto nuevo, §9).

## 8. Regla AUTO
(a) Sin job: lectura bajo demanda; la caducidad se avisa al abrir el panel. (b) Reintento: todo es idempotente; ante `429` Claude espera `Retry-After`. (c) Datos dudosos: se devuelve lo que muestra el panel con sus marcas; sin cuarentena. (d) Crecimiento: más sets/cartas salen solos; una herramienta nueva exige su propia entrada de contrato y su snapshot (LEC-9). Un cambio de versión de MCP se detecta por el cliente real en CI (LMCP-12).

## 9. Criterios de aceptación (LMCP-n)
| # | Criterio | Prueba |
|---|---|---|
| LMCP-1 | `initialize` correcto: eco de versión soportada, fallback `2025-06-18` si no, `serverInfo`, `capabilities.tools`; `notifications/initialized` ⇒ `202` sin cuerpo; `ping` ⇒ `{}` | e2e 3 versiones + 1 desconocida |
| LMCP-2 | `tools/list` devuelve EXACTAMENTE 3 herramientas (`ventas`,`finanzas`,`mas_vendido`), todas `readOnlyHint:true`, con `inputSchema` y descripción en español; ninguna de escritura | snapshot del JSON |
| LMCP-3 | **Paridad**: para ≥ 5 rangos (hoy, 7 d, mes, mes pasado, libre cruzando fin de mes) `JSON.parse(content[0].text)` ≡ cuerpo de la ruta REST homóloga (`deepEqual`, mismos centavos) en las 3 herramientas | e2e 5 × 3 = 15/15 |
| LMCP-4 | Sin `Authorization`, basura, o token `marketing-reader` ⇒ HTTP `401` con cuerpo genérico idéntico al REST y `WWW-Authenticate`, en `initialize`, `tools/list` y `tools/call` | e2e 3 métodos × 3 casos = 9/9 |
| LMCP-5 | Token revocado ⇒ `401` en la siguiente petición; caducado ⇒ `401`; `finance-reader` sigue `401` en `/admin/*` | e2e (reusa LEC-2/3/5) |
| LMCP-6 | **0 PII**: con fixtures sembradas (correo, nombre, dirección, teléfono, ids), `JSON.stringify` de TODAS las respuestas MCP no contiene ninguno (0/N) y las claves de `text` coinciden con el snapshot de LEC-9 | test igual a LEC-8/9 sobre MCP |
| LMCP-7 | Topes y validación: `ventas`/`mas_vendido` 366 d exactos ⇒ ok, 367 ⇒ `isError:true`; `finanzas` 400 ⇒ ok, 401 ⇒ `isError:true`; falta `from`/`to` en `finanzas` ⇒ `-32602`; propiedad extra o tipo erróneo ⇒ `-32602`; sin `details.value` | e2e 3 × 2 + 3 |
| LMCP-8 | Transporte: `GET`/`DELETE`/`PUT` ⇒ `405` con `Allow: POST`; batch (arreglo) ⇒ `-32600`; JSON roto ⇒ `-32700`; cuerpo > 16 KB ⇒ `413`; método desconocido ⇒ `-32601`; herramienta desconocida ⇒ `-32602`; `Origin` ajeno ⇒ `403`; sin `Origin` ⇒ ok | e2e |
| LMCP-9 | **Todas** las respuestas (200, 202, 401, 403, 405, 413, 429) llevan `Cache-Control: no-store` y `X-Robots-Tag: noindex`; ninguna es `text/event-stream` | e2e barrido de cabeceras |
| LMCP-10 | Throttle: la petición 121 de una hora (cualquier método) ⇒ `429` + `Retry-After`; token válido con IP en 429 por fallos ajenos ⇒ `200` (LEC-S2); 10 tokens inválidos ⇒ `429` solo a esa IP | e2e con reloj inyectado |
| LMCP-11 | Auditoría: cada `tools/call` ok deja `lectura.read` con `canal:'mcp'`, ruta y periodo, y aparece en `/admin/lectura/accesos`; `initialize`/`tools/list` no; ni claro, ni hash, ni argumentos en logs | e2e + grep de logs |
| LMCP-12 | **Cliente MCP real**: el SDK oficial `@modelcontextprotocol/sdk` en modo cliente (`StreamableHTTPClientTransport`, devDependency de pruebas) y, una vez, MCP Inspector, contra el servidor local con cabecera Bearer: conecta, lista 3 herramientas y llama las 3 con resultado ≡ REST | e2e con cliente real 3/3 + captura de Inspector en STATUS |
| LMCP-13 | Conectividad (devops, tras desplegar): `POST https://tcghunt.mx/api/lectura/mcp` sin token ⇒ `401` JSON `no-store`; con token `initialize` ⇒ `200`; `/api/lectura/mcp/x`, `/api/lectura/mcp/`, `/api/lectura/%2e%2e/health` ⇒ `404`; el resto de `/api/*` sigue `404` | `curl` + `lectura-probe.sh`; evidencia en STATUS |
| LMCP-14 | Solo lectura: ninguna herramienta escribe en BD salvo `lastUsedAt` y `AuditLog`; sin dependencias de producción nuevas (`package.json` dependencies sin cambios) | conteo de filas antes/después + diff de `package.json` |
| LMCP-15 | Prueba real de dueño (una vez, tras publicar): el conector «Add custom connector» con API key muestra las 3 herramientas y responde «ventas de ayer» | captura/nota del orquestador; NO MEDIDO hasta entonces |
| LMCP-16 | Panel: la sección «Acceso de lectura» muestra la URL del conector (con «Copiar») y los 3 pasos de §7; texto es/en; la llave sigue mostrándose una sola vez | e2e UI + captura |

## 10. Tareas
- **backend**: `LecturaService` compartido (refactor sin cambio de salida: LEC-10 sigue verde), `LecturaMcpController` (`POST` + `405` para otros métodos) con JSON-RPC a mano, esquemas de las 3 herramientas, `Origin` allowlist, límite de cuerpo 16 KB en esa ruta, auditoría `canal:'mcp'`, suites LMCP-1..12 y 14. ~250 líneas + ~400 de pruebas. `@modelcontextprotocol/sdk` solo `devDependency` fijada exacta (sin `^`).
- **devops**: §6 (4.ª regla, WAF/caché, `lectura-probe.sh`, LMCP-13).
- **frontend**: textos del panel «Acceso de lectura»: URL con «Copiar» + 3 pasos (es/en), LMCP-16. ~40 líneas.
- **qa / seguridad-lead**: LMCP-3..11 y 14; revisar que el JSON-RPC a mano no acepte nada fuera de la lista y que ningún log guarde argumentos.

## 11. Preguntas abiertas
Ninguna bloquea. (1) `api.tcghunt.mx` desde la nube de conectores: NO MEDIDO; irrelevante mientras se use `tcghunt.mx`. (2) OAuth: deuda diferida (§2.1).
