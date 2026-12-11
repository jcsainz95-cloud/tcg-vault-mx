# API_CONTRACT_FOTO · Alta de inventario y cotizador desde el celular con foto (§FOTO)

Origen: HECHOS 2026-12-09 (filas «Alta de inventario con foto», «respuestas del dueño + modo cotizador»), 2026-12-10 (filas «reglas de buylist y NO hay trato por lote», «solo una calculadora», «PILOTO… sin botón de comprar», «Piloto… resultado medido»). Diseño previo de Fable: `docs/mockups/foto-*.png` (superado en lo que contradiga este anexo). Módulos `inventory`+`pricing`+`buylist` = dinero ⇒ gates qa + seguridad-lead. Dinero siempre en centavos enteros MXN. Todo aditivo salvo las 2 tablas nuevas (sección 8).

## 0. Qué es (y qué no)
- **Alta con foto** (modo A): foto → la tienda dice qué carta/slab/sellado es → un toque → pieza creada y publicada con costo de compra prellenado al 70 % del mercado de esa versión.
- **Cotizador** (modo B): la MISMA foto → cuánto podemos pagar con las reglas de la buylist. Es **solo una calculadora**: sin pantalla para el cliente, sin trato por lote (precio carta por carta), sin registro de vendedor, **sin botón de compra**, no escribe nada en inventario. Si el dueño compra, usa el modo Alta.
- Fuera de alcance: lote con total pactado, enseñar la oferta al vendedor, comprar desde el cotizador, Meta/IG.

## 1. Pantallas y roles
Ruta del front: `/admin/foto` (módulo `admin`, solo celular primero; PWA no requerida). Dos pantallas con **color y título distintos** y selector fijo arriba: «Dar de alta» (acento de la tienda) y «Cotizar» (acento ámbar + franja «Solo calculadora — no sube inventario»). El modo activo viaja en cada llamada (`mode`); un cambio de modo en medio de una foto la descarta.

| Rol | Alta | Cotizador |
|---|---|---|
| `super_admin` | ve y edita costo de compra, mercado y curva | ve desglose completo (mercado, idioma, curva, oferta) |
| `vault_operator` | usa el alta; **no ve dinero**: la pieza se crea con el 70 % automático (patrón BR-7 de `API_CONTRACT_BOVEDA_REMEDIAR.md`: todo `admin/vaults` = operador + súper-admin, dinero solo súper-admin) | ve **solo la oferta final** «Ofrece hasta MX$X» (la necesita en la mesa) sin mercado ni desglose |
| `customer`/anónimo/`supplier` | 401/403 | 401/403 |

Flujo del alta (FT-1..FT-8):
- **FT-1** Pantalla: visor de cámara a pantalla completa, botón de disparo, selector de tipo `Carta · Slab · Sellado` (por defecto «Auto»: el servidor decide), contador «N en esta tanda».
- **FT-2** Una pieza por foto en ráfaga: al disparar, la foto se encola y la cámara queda lista para la siguiente sin esperar; cada foto aparece como tarjeta en una tira (estado: leyendo · lista · elegir · repetir · confirmada).
- **FT-3** Tarjeta «lista» (un candidato con confianza ≥ umbral `matched`): carta, set, número, idioma, acabado, estado **NM por defecto**, copias **1** con botón «+1 copia», costo de compra (solo súper-admin) prellenado al 70 %, editable; también se puede cambiar idioma/liga/estado/acabado (cambiar versión recalcula el 70 % con el mercado de ESA versión).
- **FT-4** Si duda: tarjeta «elegir» con **2-3 candidatos** (imagen del catálogo) y un toque elige; ninguna candidata ⇒ buscador manual de la tienda dentro de la misma pantalla.
- **FT-5** «Confirmar» (por tarjeta o «Confirmar todas las listas»): crea la pieza y **la publica sin cola de aprobación** (llama la misma ruta de publicación inmediata que el alta actual). Si el precio de venta no se puede resolver, la pieza se crea sin publicar y la tarjeta lo dice; nunca se inventa precio.
- **FT-6** Doble toque en «Confirmar» o reintento de red ⇒ UNA pieza (idempotencia, sección 6).
- **FT-7** El costo prellenado es `round_half_up(0.70 × marketCents)`; sin mercado (`marketCents = null`) ⇒ la pieza **no se crea**: súper-admin teclea el costo; operador ve «Sin precio de mercado: avisa al dueño» (excepción AUTO documentada, sección 9).
- **FT-8** El operador que confirma queda en `AuditLog` (`inventory.photo_create`, actor, rol, `shotId`, folio) y en la pieza `source='photo'`.

Flujo del cotizador:
- **FT-9** Misma cámara y mismo reconocimiento (`mode='quote'`), pero tarjeta «Cotizar»: elige candidato, idioma, estado y acabado; muestra la oferta al instante. Sin botón de compra, sin campo de vendedor, sin «lote»; ráfaga permitida (varias tarjetas, cada una su oferta). Nada se guarda salvo el `PhotoRecognition` de costo (sección 4).
- **FT-10** Oferta = `BuylistService.quoteCardForFinish` con la curva vigente (`backend/src/common/pricing-curve.ts`, `resolveBuyFromCurve`), español −15 % ANTES de la curva (`API_CONTRACT_BUYLIST_ES.md`, regla 4 anti-inflado incluida), liga/sello según esa misma regla. El ejemplo de referencia debe reproducirse: mercado 100 000, español −15 000, ajustado 85 000, curva 70 % ⇒ oferta 59 500.
- **FT-11** Estados de oferta: `offer` · `pending_price` (precio pendiente de la inglesa/candado §PRE) ⇒ «Sin oferta: precio pendiente», nunca 0 ni inventada · `no_offer` (la curva no compra ese tramo/carta) con motivo.

## 2. Reconocimiento (servidor)
`POST /admin/photo/recognize` · `multipart/form-data` · `super_admin`, `vault_operator`.
Campos: `image` (JPEG ≤ 1.5 MB), `clientShotId` (UUID v4), `mode` (`alta`|`quote`), `kindHint?` (`single`|`slab`|`sealed`), `barcode?` (string 8-14 dígitos leído en el navegador), `certNumber?` (string 6-12 dígitos, lo teclea el operador si quiere).

200 `{ shotId, status: 'matched'|'choose'|'retake'|'not_found', kind: 'single'|'slab'|'sealed', source: 'printed_number'|'barcode'|'psa_cert'|'ai', read: {name, number, printedTotal, setHint, language, finish, stamp, confidence}|null, candidates: Candidate[0..3], retakeReason?: 'blur'|'glare'|'cropped'|'dark'|'not_a_card' }`.
`Candidate = { rank, kind, cardId?|sealedProductId?|cert?, name, setName, setCode, number, language, finish, stampType|null, imageUrl, confidence(0-100), prefill?: {marketCents, buySuggestedCents} /* solo super_admin y mode=alta */ }`.
Errores: 401/403; 400 `VALIDATION_ERROR` (imagen > 1.5 MB, tipo no JPEG, `clientShotId` mal); 429 `PHOTO_DAILY_CAP` / `PHOTO_RATE`; 503 `RECOGNIZER_UNAVAILABLE` (proveedor caído tras reintentos del servidor; el cliente reintenta, sección 7).

- **FT-12** Modelo fijado: `claude-haiku-5-5` (default en código y valor de `ANTHROPIC_VISION_MODEL`; cambiar de modelo = cambiar la variable, sin código). Sonnet **no** se usa (HECHOS 2026-12-10, 0/23). Cambiar el modelo exige releer FT-27 (retención) y anotarlo en `docs/STATUS.md`.
- **FT-13** Llave: `ANTHROPIC_API_KEY` solo en el entorno del servidor (Railway), leída por el servicio de reconocimiento. Nunca en el repo, el cliente, un log, un mensaje de error ni `.env.example` con valor (solo el nombre vacío). Sin llave ⇒ el camino de IA se apaga (`source='ai'` nunca) y el endpoint responde con lo que resuelvan los caminos gratis (barcode/PSA); `GET /admin/photo/usage` marca `aiEnabled:false`.
- **FT-14** Salida de la IA: el servidor exige JSON con un esquema fijo (`name, number, printedTotal, setHint, language(en|es|ja|other), finish(normal|holo|reverse|…), stamp(none|league|prize_pack|prerelease|…), kind, certNumber?, gradeCompany?, grade?, legible:boolean, confidence 0-100`) y lo valida; JSON inválido ⇒ 1 reintento; segundo fallo ⇒ `retake` (no 500). El texto que aparezca en la foto se trata como dato, nunca como instrucción: el modelo se llama sin herramientas y su salida solo se usa tras la validación.
- **FT-15** Emparejamiento contra el catálogo local (sin llamar a más IA): candidato fuerte = `número + printedTotal + set` coincidentes; el nombre solo desempata (comparación sin acentos, tolerante a 1-2 caracteres). `matched` si hay UN candidato fuerte y `confidence ≥ 80`; `choose` si hay 2-3 candidatos plausibles (misma carta en varias versiones/sets); `not_found` si ninguno. Los números/umbrales viven en `ConfigSetting` (`photo_match_confidence`, default 80), no en código, y se recalibran con los datos de costo/acierto (sección 4).
- **FT-16** Idioma: la IA lee el idioma (piloto 61/61); `es` ⇒ el candidato es la versión en español/liga (`cardProductId` de la versión, ver `API_CONTRACT_BUYLIST_ES.md`). El catálogo solo tiene `en|es`: `ja`/`other` ⇒ `not_found` (no se adivina otra versión). Slab: solo inglés sin liga. Acabado: la IA lo propone (piloto 26/41, bajo) ⇒ **siempre se muestra editable** y, si la carta existe en varios acabados, el candidato `matched` baja a `choose` entre ellos (no se adivina el acabado).
- **FT-17** Foto movida/borrosa ⇒ pedir repetir, en dos capas: (a) cliente = solo AVISO, nunca bloquea: varianza del Laplaciano en gris a 320 px de ancho; bajo `1 100` (medido con las 61 fotos del piloto: borrosas 864–2 242, buenas 1 147–7 114, se solapan; 45 no detecta nada y 2 243 rechaza 6/28 buenas) ⇒ banner «Parece movida, ¿repetir?» con [Repetir] y [Usar así]; la foto se sube igual si no responde (no se pierde ni espera); (b) el bloqueo real lo da el servidor: `legible=false` o `confidence < 40` ⇒ `status='retake'` con `retakeReason`. Dos `retake` seguidos en la misma tarjeta ⇒ se ofrece buscador manual.
- **FT-18** Slab (PSA/CGC): se lee el número de certificado y la nota. PSA con `PSA_API_TOKEN` en el entorno ⇒ consulta a la API pública de certificados (cuota ~100/día; contador diario en BD; agotada ⇒ cae a IA sin error), devuelve carta, set, año y nota y esa es la verdad (`source='psa_cert'`); sin llave o sin cuota, o CGC ⇒ lectura por IA del número y la nota (`source='ai'`) y emparejamiento por carta como en FT-15. Nota (`gradeValue`) y empresa son editables. Precio = estimado de graduada vigente (`marketCentsOfIdentity` con `gradingCompany`/`gradeValue`).
- **FT-19** Sellado: el navegador intenta leer el código de barras (API `BarcodeDetector` nativa; respaldo `zxing-wasm` cargado perezosamente) y manda `barcode`; el servidor busca en `SealedBarcode` (sección 8) ⇒ `source='barcode'`, sin llamar a IA. Sin código, sin coincidencia o foto sin barras ⇒ respaldo por IA (nombre del producto y set) y emparejamiento contra `SealedProduct`.
- **FT-20** Cómo se llena `SealedBarcode` sin trabajo manual: (1) el job diario de sincronización de sellado (el de TCGCSV ya existente) guarda el UPC de cada producto que lo traiga; (2) autoaprendizaje: cuando una foto con `barcode` se resolvió por IA y el operador/dueño confirma la pieza, se guarda `upc → producto` con `source='learned'`; (3) un `upc` que ya apunta a otro producto distinto ⇒ la fila nueva se guarda en cuarentena (`quarantined=true`, no se usa) y se registra; sin lista de pendientes para el dueño. Más sets ⇒ más UPC por el job, sin captura.
- **FT-21** Dato dudoso sin humano: confianza baja ⇒ `choose`/`retake`/`not_found` (nunca se crea una pieza sin que el usuario toque «Confirmar»); candidato sin precio de mercado ⇒ FT-7/FT-11. Ninguna pieza se crea ni se cotiza por inferencia silenciosa.

## 3. Precios (centavos enteros MXN)
- **FT-22** Alta: `marketCents = InventoryService.marketCentsOfIdentity(...)` (misma función y fuente que §BOVEDA-REMEDIAR; por acabado, versión español/liga y sellado con el dial `sealedPriceSource`); costo prellenado = `roundHalfUp(0.70 × marketCents)` con `roundHalfUp` de `pricing-curve.ts`. Español/liga y acabado cambian la identidad ⇒ el mercado y el 70 % se recalculan al cambiarlos.
- **FT-23** Confirmar = `POST /admin/inventory/items/batch` (existente; nombres del DTO vigente, no inventados): body `{ batchKey: clientShotId, items:[línea] }` (+ cabecera `Idempotency-Key` igual), línea `{ productType:'raw'|'graded'|'sealed', source:'photo', rawCondition:'NM', qty, finish, language?, cardProductId?, cardId?, gradingCompany?, gradeValue?, certNumber?, sealedProductId?, acquisitionCostCents?, confirmAboveMarket? }`; `acquisitionType` NO se manda (el servidor fija `compra`). Publicación inmediata tras crear. Costo: si falta `acquisitionCostCents` o el rol es `vault_operator`, el servidor pone el 70 % (el operador nunca decide dinero; su costo se **ignora** y se audita `inventory.photo_cost_ignored`); `super_admin` puede mandar entero ≥ 0; si supera el mercado ⇒ 400 `COST_ABOVE_MARKET` `details{index,marketCents}` salvo `confirmAboveMarket:true`. Sin mercado ⇒ 422 `PHOTO_MARKET_UNAVAILABLE` (todo el lote, nada creado). Respuesta 200 `{batchKey, idempotentReplay, alreadyApplied?:true, summary, results:[{index, ok:true, folios, inventoryItemIds, acquisitionCostCents?, published:boolean}|{index, ok:false, error:{code,message}}]}`; al operador se le **quita** `acquisitionCostCents`. `published` = la pieza quedó a la venta (false ⇒ creada sin publicar, la tarjeta lo dice, FT-5); solo viene en el procesamiento fresco: en replay (`alreadyApplied:true`) falta y el cliente no afirma «publicada».
- **FT-24** Cotizador: `POST /admin/photo/quote` · `super_admin`, `vault_operator` · body `{ cardId (obligatorio si kind='single'), finish, language:'en'|'es', cardProductId?, condition:'NM' (la buylist solo acepta NM), kind:'single'|'slab'|'sealed', gradingCompany?:'PSA'|'CGC', gradeValue?, sealedProductId? }` ⇒ `200 { status:'offer'|'pending_price'|'no_offer', offerCents:int|null, reason?, trace? }`. `reason` ∈ `not_bought` (slab/sellado: hoy la buylist solo compra cartas sueltas ⇒ siempre `no_offer`, no se consulta precio), `language_not_bought`, `precio_pendiente`. `trace` (= `{marketMxnCents|null, languagePenalty:{pct,cents}, adjustedMarketCents|null, curvePct|null, finalOfferCents}`) **solo `super_admin`**; el operador recibe `trace` ausente (no `null`). Solo lectura: cero escrituras en `InventoryItem`, `BuylistRequest` ni movimientos.
- **FT-25** Sin precio de mercado ⇒ jamás 0: `pending_price`/FT-7. Toda cifra mostrada es la que devuelve el servidor; el cliente no calcula dinero.

## 4. Privacidad, costo y topes
- **FT-26** A Anthropic se envía **solo** la imagen reducida (lado largo ≤ 1280 px, JPEG calidad ~0.8, re-codificada en el navegador con canvas, lo que elimina EXIF/GPS) y el prompt fijo del sistema. Nunca: nombre, correo, id de usuario, id de pedido, folios, precios ni costos. La imagen no lleva más contexto que el `kindHint`.
- **FT-27** Fotos: **no se guardan**. El servidor las procesa en memoria y las descarta al responder; el navegador las borra de su cola al confirmarse. Excepción automática: si el resultado es `retake`/`not_found` tras el segundo intento, la imagen reducida se guarda en almacenamiento privado (sin URL pública) con borrado automático a **7 días**, solo para calibrar umbrales; **`PHOTO_KEEP_ERRORS` viene APAGADO por defecto (`false`; solo `true` lo enciende)** y devops lo pone en `true` únicamente cuando la regla de borrado a 7 días ya exista en R2 (verificada con una prueba de ciclo de vida). Ubicación: un **bucket R2 privado propio** (`PHOTO_ERRORS_BUCKET`, sin dominio público ni `S3_PUBLIC_URL`), nunca el prefijo `photo-errors/` de `S3_BUCKET` (público); sin URL firmada ni lectura por la API: solo se lee con credenciales de consola para calibrar. Si falta `PHOTO_ERRORS_BUCKET` o la regla, no se guarda nada. Registro de cada llamada = solo metadatos (sección 8), sin imagen. **Se promete** solo lo nuestro: no guardamos las fotos (salvo lo anterior) y a Anthropic solo llega la imagen reducida sin EXIF ni identificadores (FT-26). **NO se promete** «Anthropic no la guarda»: no hay garantía contractual de retención cero (**NO MEDIDO** con la cuenta del dueño); impacto bajo, foto de producto sin personas ni datos del cliente. Política de privacidad del sitio: sin cambio (herramienta interna, sin datos de clientes); el texto de UI/ayuda no debe decir «no sale de nuestro servidor».
- **FT-28** Tope: por usuario/día (zona `America/Mexico_City`) `photo_daily_cap_user` (default 300) y global `photo_daily_cap_global` (default 1 000), en `ConfigSetting`, editables por `super_admin`; además 30 solicitudes/min por usuario (`PHOTO_RATE`, `Retry-After`). Tope alcanzado ⇒ 429 `PHOTO_DAILY_CAP` con `resetAt`; el cliente deja la foto en cola (sección 7). Un `retake` detectado en el cliente no consume tope.
- **FT-29** Costo por llamada: cada llamada a Anthropic escribe `PhotoRecognition` con `model`, `inputTokens`, `outputTokens`, `costMicroUsd` (precio por millón de tokens en `ConfigSetting`, no en código) y `costCentsMxn` (centavos enteros, redondeo hacia arriba, con el tipo de cambio que ya usa la tienda). Llamadas que no tocan la IA (barcode, PSA, caché) cuestan 0 y también se registran (`source`).
- **FT-30** `GET /admin/photo/usage?from&to` (YYYY-MM-DD, default últimos 3 días, máx. 92) · `super_admin` ⇒ `{ aiEnabled, days:[{date, shots, aiCalls, byKind, byStatus, tokensIn, tokensOut, costCentsMxn, costUnknown}], total:{shots, aiCalls, tokensIn, tokensOut, costCentsMxn, costUnknown}, capUser, capGlobal, costAlert }`; lo muestra `/admin/foto/uso`. Operador ⇒ 403. `costUnknown:boolean` (en cada día y en `total`) = true si no existe ningún FxRate: costo 0 ¢ con `costMicroUsd>0`; con FxRate actual o previo se usa el último conocido.
- **FT-31** Alarma automática: `usage.costAlert = {thresholdCents, todayCostCents, active}` (`active` = costo del día > `photo_cost_alert_cents`, default MX$100); la pinta `/admin/foto/uso` (no hay otro panel de alertas) y backend la loguea; no corta el servicio (tope duro: FT-28).
- **FT-32** Solo se registra el consumo, no se cobra a nadie: sin dinero que mover ⇒ sin flujo de reembolso.

## 5. Sin señal
- **FT-33** Sin conexión o 503 ⇒ la foto se guarda en el dispositivo (IndexedDB, hasta 100 fotos / 80 MB) con su `clientShotId`; la tarjeta dice «Guardada · esperando señal» y **no muestra precio ni nombre inventados**. Al volver la red (evento `online` o cada 30 s con reintento exponencial 2-60 s, máx. 10 intentos por foto) se envía sola, en orden; no requiere que el usuario abra nada ni pulse reintentar. Pasados 10 intentos la tarjeta pide «Repetir» (excepción: no se descarta la foto sin avisar).
- **FT-34** Confirmar y cotizar **requieren servidor** (el precio es del servidor); sin señal esos botones están en gris con «Sin señal». El 70 % y las ofertas nunca se calculan localmente.
- **FT-35** Mismo `clientShotId` enviado dos veces ⇒ la segunda respuesta sale de la caché (24 h) sin otra llamada a la IA ni otro cobro de tope.

## 6. Idempotencia y concurrencia
- **FT-36** `clientShotId` único por foto: `PhotoRecognition` tiene `UNIQUE(userId, clientShotId)`; respuesta cacheada en `resultJson` (sin imagen) 24 h.
- **FT-37** Confirmar = `items/batch` con `batchKey = clientShotId`: dos confirmaciones concurrentes ⇒ 1 pieza (200 con `alreadyApplied:true`); mismas llaves con cuerpo distinto ⇒ 409 `IDEMPOTENCY_CONFLICT`.
- **FT-38** El tope diario se descuenta con `UPDATE … SET n = n + 1 WHERE n < cap` (atómico); 20 solicitudes en paralelo con tope 10 ⇒ exactamente 10 pasan.
- **FT-39** El contador diario de PSA usa el mismo patrón atómico.

## 7. Reintentos y proveedor caído (AUTO)
- **FT-40** Servidor: la llamada a Anthropic con timeout 20 s, 3 intentos en total (1 + 2 reintentos, esperas 1 s y 3 s) solo en 429/5xx/timeout; tercer fallo ⇒ 503 `RECOGNIZER_UNAVAILABLE` (se libera el cupo del tope) y el cliente aplica FT-33. Sin intervención del dueño.
- **FT-41** Disparadores: no hay cron; todo es por evento (foto). Los únicos jobs son el de TCGCSV ya existente (llena UPC, FT-20) y el borrado a 7 días de FT-27 (regla de ciclo de vida del almacenamiento, no un cron propio).

## 8. Datos (migración aditiva; backend la escribe, arquitecto aprueba el SQL)
- `PhotoRecognition { id, userId, clientShotId, mode, kind, source, status, model?, inputTokens, outputTokens, costMicroUsd, costCentsMxn, resultJson, createdAt }` + `UNIQUE(userId, clientShotId)` + índice `(createdAt)`. Sin columna de imagen.
- `SealedBarcode { upc (UNIQUE entre no cuarentena), sealedProductId, source('tcgcsv'|'learned'), quarantined, createdAt }`.
- `InventoryItem.source`: columna de texto NULL **nueva** (no existía; sin backfill: NULL = alta no-foto); `PhotoCounter` (topes atómicos FT-38/39). Migración `20261229000000_photo_alta_cotizador`, con reversa en su cabecera.
- `ConfigSetting`: `photo_match_confidence`, `photo_retake_confidence` (FT-17b, 40), `photo_daily_cap_user`, `photo_daily_cap_global`, `photo_cost_alert_cents`, `photo_price_in_usd_per_mtok`, `photo_price_out_usd_per_mtok`, `photo_psa_daily_cap`.
- Rutas: `POST /admin/photo/recognize`, `POST /admin/photo/quote`, `GET /admin/photo/usage`, `GET|PATCH /admin/photo/settings` (`super_admin`; enteros con rango; los 2 precios decimales ≥ 0).

## 9. Checklist AUTO (regla del dueño 2026-11-09)
| Pregunta | Respuesta |
|---|---|
| (a) qué lo dispara | Cada foto (evento) y el job diario ya existente de TCGCSV para UPC; sin cron nuevo |
| (b) reintentos | Servidor FT-40; cliente FT-33; PSA agotada ⇒ IA sin error |
| (c) dato dudoso sin humano | `choose`/`retake`/`not_found`, cuarentena de UPC en conflicto, nada se crea sin «Confirmar» |
| (d) crece con más sets | Emparejamiento contra el catálogo y UPC derivados de las fuentes; umbrales y precios en `ConfigSetting`; sin tablas a mano |
| Excepción | Sin precio de mercado, el operador no puede dar de alta (el dueño teclea el costo) |

## 10. Criterios de aceptación medibles
- **FT-A1** Matriz de roles de sección 1: operador no recibe `prefill`, `trace`, `marketCents`, `costCents` ni `usage` (403/ausente) — test de contrato por rol.
- **FT-A2** Idempotencia FT-36..39: pruebas de concurrencia (2 confirmaciones ⇒ 1 pieza; 20 llamadas con tope 10 ⇒ 10).
- **FT-A3** Cotizador reproduce el ejemplo de FT-10 y coincide con `POST /buylist/quote` para 20 cartas aleatorias (misma oferta en centavos); escribe 0 filas de inventario.
- **FT-A4** Alta: costo = 70 % de `marketCentsOfIdentity` en 20 identidades (inglés, español, liga, slab, sellado), redondeo half-up exacto.
- **FT-A5** Reconocimiento con el API real (no un agente equivalente) sobre las 61 fotos del piloto: se reporta `k/N` de carta exacta, nombre, idioma, acabado, costo total y tiempo medio. Meta no vinculante: carta exacta ≥ 37/61 (lo medido por el lector equivalente); si queda por debajo, se informa antes de publicar. Slabs y sellado: **NO MEDIDO** hasta que el dueño aporte ≥ 20 fotos de cada uno.
- **FT-A6** Llave: `Grep` de `sk-ant` y del valor en el árbol y en el bundle del cliente ⇒ 0; ningún log ni respuesta de error la contiene.
- **FT-A7** Privacidad: la solicitud a Anthropic (prueba con proveedor simulado) no contiene id de usuario ni texto distinto del prompt fijo; la imagen sale sin EXIF.
- **FT-A8** Sin señal (E2E con red cortada): foto queda en cola, no se muestra precio, y al volver la red se procesa sin tocar nada.
- **FT-A9** Foto borrosa: con las 61 fotos del piloto y umbral 1 100: **0/28 buenas con aviso** (vinculante) y se reporta `k/12` borrosas con aviso del cliente y `k/12` con `retake` del servidor (informativo; el piloto dio 3/12 de fallo IA en borrosas, HECHOS 2026-12-10). Ninguna foto se bloquea en el cliente.
- **FT-A10** `usage` suma exactamente `Σ costCentsMxn` de `PhotoRecognition` del rango; tope y alarma probados.
- **FT-A11** Cotizador: en pantalla no existen botón de compra, campo de vendedor ni lote (E2E de ausencia).

## 11. Lo que necesita el dueño
- Una cuenta de Anthropic **con saldo** (consola de la API) y crear una llave de API; la llave la carga **devops** como secreto `ANTHROPIC_API_KEY` en el entorno de Railway (nunca por chat ni en el repo; si ya existe en el chat, revocarla). Opcional: `PSA_API_TOKEN` (PSA, gratis, ~100 certificados/día).
- Fotos de slabs y de sellado (≥ 20 de cada una) para medir esas dos rutas; el piloto solo tuvo cartas sueltas.

## 13. Errores servidor ⇄ cliente (forma exacta; manda sobre el texto anterior)
Cuerpo de error = convención del contrato (`code`, `message`, `details`).
| Código · HTTP | Ruta | `details` | El cliente hace |
|---|---|---|---|
| `VALIDATION_ERROR` 400 | recognize, quote, usage, settings | `{fields:[{field, message}]}` (forma real del backend) | no reintenta; «Repite la foto» o corrige |
| `PHOTO_RATE` 429 | recognize | `{retryAfterSeconds}` + cabecera `Retry-After` | espera ese tiempo, **no** cuenta intento |
| `PHOTO_DAILY_CAP` 429 | recognize | `{scope:'user'\|'global', resetAt ISO}` | foto en cola hasta `resetAt`, **no** cuenta intento, avisa «Tope diario» (no pasa a «Repetir») |
| `RECOGNIZER_UNAVAILABLE` 503 | recognize | — | FT-33 (cola, 10 intentos, 2-60 s) |
| `CONFLICT` 409 | recognize | — | mismo `clientShotId` aún procesándose: reintento corto |
| `COST_ABOVE_MARKET` 400 | items/batch | `{index, marketCents}` | solo súper-admin: pide confirmar y reenvía con `confirmAboveMarket:true` (mismo `batchKey` sólo si el cuerpo no fue aceptado antes) |
| `PHOTO_MARKET_UNAVAILABLE` 422 | items/batch | `{index}` | operador: «Sin precio de mercado: avisa al dueño»; súper-admin: teclea costo |
| `IDEMPOTENCY_CONFLICT` 409 | items/batch | — | mismo `batchKey` con cuerpo distinto: genera `clientShotId` nuevo solo si el usuario lo pide; no reintenta solo |
| línea `ok:false` (200) | items/batch | `error.code` (`PRICE_PENDING`, `VALIDATION_ERROR`…) | muestra el motivo; sin precio ⇒ «Sin precio» |
| 401/403 | todas | — | sesión/permiso |
Campos que pueden venir `null`: `read.*` (salvo `name`, `confidence`), `Candidate.imageUrl`, `stampType`, `trace.marketMxnCents|adjustedMarketCents|curvePct`, `prefill.marketCents|buySuggestedCents`. `usage.*.costUnknown` (boolean, nunca null) true ⇒ UI «costo desconocido», no MX$0.00. `Candidate` suma `gradingCompany?`, `gradeValue?`, `cardProductId?` (slab y versión de liga). `prefill` solo súper-admin en `mode=alta`.

## 12. Preguntas abiertas (no bloquean; se construye con la recomendación)
1. Operador **sin ver dinero** en el alta (70 % automático) y **solo la oferta final** en el cotizador. Recomendado por el patrón BR-7; si el operador debe teclear lo que pagó, requiere cambiar la regla de roles.
2. Guardar 7 días solo las fotos con error para recalibrar (FT-27). Recomendado: sí.
