/**
 * error-codes.ts — Códigos de error estables (i18n en frontend). API_CONTRACT §0.
 * El backend NO devuelve texto traducido: devuelve `errorCode` + un mensaje EN de fallback.
 */
export const ErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  INTERNAL: 'INTERNAL',
  /**
   * ⭐⭐ `§0-T` (v1.76) — **el fallo TRANSITORIO del motor deja de ser un `500`.**
   * *Un `500` afirma «se rompió algo». Cuando Postgres aborta una transacción serializable, o una
   * transacción no cabe en su ventana, ⛔ no se rompió nada y ⛔ no se escribió nada: el motor hizo
   * su trabajo.* Sale con `503` y `Retry-After: 1`, y `details` **vacío**.
   * ⛔ **No es un código de negocio y no sustituye a ninguno**: una `BusinessException` sale intacta
   * y a la primera — es una decisión, no una carrera.
   */
  BUSY_TRY_AGAIN: 'BUSY_TRY_AGAIN',
  // §REPORTES-TABLERO-2 §7: ya se está generando otro libro (429 con `Retry-After`; distinto de RATE_LIMITED).
  EXPORT_IN_PROGRESS: 'EXPORT_IN_PROGRESS',

  // Auth
  EMAIL_TAKEN: 'EMAIL_TAKEN',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  USER_BLOCKED: 'USER_BLOCKED',
  // v1.3.1: gestión de usuarios por admin (M6).
  USER_DELETED: 'USER_DELETED',
  CANNOT_DELETE_SELF: 'CANNOT_DELETE_SELF',
  // v1.1: login con Google (verificación server-side del ID token).
  GOOGLE_TOKEN_INVALID: 'GOOGLE_TOKEN_INVALID',
  GOOGLE_EMAIL_UNVERIFIED: 'GOOGLE_EMAIL_UNVERIFIED',
  // v1.5: verificación de correo + recuperación self-service (Resend).
  EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED', // acción sensible con emailVerified=false (guard)
  EMAIL_VERIFY_TOKEN_INVALID: 'EMAIL_VERIFY_TOKEN_INVALID', // token de verificación inválido/expirado/usado
  RESET_TOKEN_INVALID: 'RESET_TOKEN_INVALID', // token de reset inválido/expirado/usado
  // v1.67 (Stream A, contrato §0 / §1 «Contraseña temporal obligatoria», ARCHITECTURE §4.47):
  // 403 — la sesión es válida pero la cuenta tiene `mustChangePassword=true` y la ruta no está en
  // la allowlist (`@AllowPasswordChangeRequired()`: change-password, logout, GET /users/me).
  // ⛔ NO es 401: el interceptor del cliente trata 401 como sesión muerta.
  PASSWORD_CHANGE_REQUIRED: 'PASSWORD_CHANGE_REQUIRED',
  // 422 — POST /auth/change-password: `currentPassword` no verifica contra `passwordHash`.
  // ⛔ 422 y no 401 A PROPÓSITO (un dedazo en la actual cerraría la sesión). details.field.
  CURRENT_PASSWORD_INCORRECT: 'CURRENT_PASSWORD_INCORRECT',
  // 422 — POST /auth/change-password: `newPassword === currentPassword` (tras verificar la actual).
  PASSWORD_SAME_AS_CURRENT: 'PASSWORD_SAME_AS_CURRENT',
  // 422 — POST /auth/change-password sobre `passwordHash IS NULL` (solo-Google): no hay actual que
  // probar y este endpoint NO crea contraseñas (remedio: forgot-password). ARCHITECTURE §4.47.3.
  PASSWORD_NOT_SET: 'PASSWORD_NOT_SET',
  // 429 — v1.80 (C7, ARCHITECTURE §4.57): demasiados intentos de contraseña CONTRA LA MISMA CUENTA
  // (`POST /auth/login`, por correo normalizado) o desde la misma sesión (`change-password`, por
  // userId). Cabecera `Retry-After` + details { retryAfterSeconds }. Idéntico exista o no la cuenta.
  // Distinto de RATE_LIMITED porque el remedio difiere: restablecer la contraseña también lo levanta.
  TOO_MANY_PASSWORD_ATTEMPTS: 'TOO_MANY_PASSWORD_ATTEMPTS',
  // 403 — v1.80.9 (§M6-U.8 (c), criterio 269): una cuenta del equipo SIN correo intenta una acción de cliente (las
  // cinco rutas con `@RequireEmailVerified`). Lo emite `EmailVerifiedGuard` ANTES de mirar `emailVerified`.
  ACCOUNT_WITHOUT_EMAIL: 'ACCOUNT_WITHOUT_EMAIL',
  // 422 — v1.117 (§CTA.7): `POST /auth/account-setup` con un token inválido, caducado, usado o de otro tipo. details {}.
  ACCOUNT_SETUP_TOKEN_INVALID: 'ACCOUNT_SETUP_TOKEN_INVALID',
  // 422 — v1.117 (§CTA.7): `POST /auth/set-password` o `PATCH /users/me/email` sobre una cuenta sin `setupPending`. details {}.
  ACCOUNT_SETUP_NOT_PENDING: 'ACCOUNT_SETUP_NOT_PENDING',
  // 409 — v1.80.9 (§M6-U.6): `POST /admin/users` con un nombre de usuario ya usado (sin distinguir mayúsculas: se
  // guarda canónico). Lo decide el índice único (`P2002` sobre `username`). Solo `super_admin` lo ve.
  USERNAME_TAKEN: 'USERNAME_TAKEN',
  // 422 — POST /shipments/quote | /shipments con un `addressId` cuya fila tiene `recipientName IS NULL`
  // (dirección anterior a M-52). Emisor: módulo `shipments` (Stream A · B5). details { field, addressId }.
  RECIPIENT_NAME_REQUIRED: 'RECIPIENT_NAME_REQUIRED',

  // Money-out / roles
  MONEY_OUT_FORBIDDEN: 'MONEY_OUT_FORBIDDEN',

  // Catalog / pricing
  PRICE_PENDING: 'PRICE_PENDING',
  // v1.31 (formalizado; §Convenciones/Errores del contrato): una FUENTE EXTERNA de datos no está
  // disponible o devolvió payload inválido (timeout/red, 401/403/5xx, parse fallido). Aplica a TCGCSV
  // (espejo de precios/estructura de TCGplayer) y a pokemontcg.io (metadata). NO es un 500 crudo: el
  // backend remapea el fallo remoto a 502 con mensaje accionable. Money-safe (todo el fetch ocurre
  // ANTES de escribir). Emisores: familia TCGCSV del sellado (§M2 groups/products), sync/sync-all
  // (pokemontcg.io) y la familia refresh-variants (§M2 — M-34/M-35). En el batch refresh-variants-all
  // NO se propaga como HTTP: se captura por-set y va a summary.failures[].code. 502. §AUTO-ENLACE (contrato §3): en `link-repair`/`confirm`/`cards` el proveedor caído
  // es 503 (`BusinessException.retriable`), mensaje fijo, nunca 502.
  UPSTREAM_ERROR: 'UPSTREAM_ERROR',
  // §AUTO-ENLACE fase 3 (contrato §3): el `groupId` elegido para confirmar no existe en `listGroups` de TCGCSV. 422.
  GROUP_NOT_FOUND: 'GROUP_NOT_FOUND',
  // §AUTO-ENLACE §9.4 (confirmación por carta): 422 `PRODUCT_NOT_CANDIDATE` (el producto no es candidato de esa carta); 409 `PRODUCT_TAKEN` (otro lo ligó entre medias).
  PRODUCT_NOT_CANDIDATE: 'PRODUCT_NOT_CANDIDATE',
  PRODUCT_TAKEN: 'PRODUCT_TAKEN',
  // §9.6 (iv) `unlink`: 409 si el job no corrió sobre ese set en los últimos 7 días.
  NOTHING_TO_UNLINK: 'NOTHING_TO_UNLINK',
  // §AUTO-ENLACE fase 4 (contrato §8b, `finish-review`): 409. `ITEM_LOCKED` (venta/reserva/custodia/dueño ≠ plataforma), `NO_TARGET_PRICE` (sin precio del
  // acabado destino), `STALE` (el acabado ya no es el que vio el cliente), `ALREADY_RESOLVED` (ya hay una decisión contraria).
  ITEM_LOCKED: 'ITEM_LOCKED',
  NO_TARGET_PRICE: 'NO_TARGET_PRICE',
  STALE: 'STALE',
  ALREADY_RESOLVED: 'ALREADY_RESOLVED',
  // v1.31 (formalizado; refresh-variants M-34): se intentó refrescar variantes/precios de un set que NO
  // existe en BD, o existe pero SIN cartas. La reparación solo-TCGCSV NO importa el set (no llama a
  // pokemontcg.io); mensaje accionable ("impórtalo primero con POST /admin/catalog/sync"). Se usa 409
  // (no 404) a propósito: el front trata 404/405 como "endpoint no desplegado" (isEndpointMissing) y un
  // SET_NOT_IMPORTED real con 404 se confundiría con eso. Lo emite POST /admin/catalog/refresh-variants;
  // en el batch se captura por-set y va a summary.failures[].code. 409.
  SET_NOT_IMPORTED: 'SET_NOT_IMPORTED',
  // P-PROMOS (§5.12): import de cartas desde un grupo TCGCSV. 409 si el grupo ya empata con un set de pokemontcg.io
  // (esa vía es `sync`); 404 si el groupId no está en la lista de grupos de TCGCSV.
  TCGCSV_GROUP_COVERED: 'TCGCSV_GROUP_COVERED',
  TCGCSV_GROUP_UNKNOWN: 'TCGCSV_GROUP_UNKNOWN',
  // P-PROMOS (§5.12, 2.ª ronda): 409 import simultáneo del mismo grupo; 503 pokemontcg.io no respondió (fail-closed, 0 filas);
  // 503 la transacción falló/venció (rollback total).
  TCGCSV_IMPORT_IN_PROGRESS: 'TCGCSV_IMPORT_IN_PROGRESS',
  POKEMONTCG_UNAVAILABLE: 'POKEMONTCG_UNAVAILABLE',
  TCGCSV_IMPORT_FAILED: 'TCGCSV_IMPORT_FAILED',
  // v1.6-finish: el `finish` enviado no está en Card.availableFinishes (SEC-A1). 422.
  // Afecta POST /buylist/quote, POST /buylist/requests, POST /admin/inventory/items.
  FINISH_NOT_AVAILABLE: 'FINISH_NOT_AVAILABLE',
  // v1.30 (§4.29c): la LÍNEA de buylist trae un `productId` (CardProduct separado) que NO existe. 422
  // (quote por-carta / requests) o `ok:false` por-ítem (quote/batch). Afecta POST /buylist/quote[/batch]
  // y POST /buylist/requests.
  PRODUCT_NOT_FOUND: 'PRODUCT_NOT_FOUND',
  // v1.30 (§4.29c): el `productId` existe pero NO cuelga del `cardId` de la línea — rechazo validado,
  // NUNCA fusión silenciosa con la carta de set. Mismos endpoints/forma que PRODUCT_NOT_FOUND.
  PRODUCT_CARD_MISMATCH: 'PRODUCT_CARD_MISMATCH',
  // §BALL (API_CONTRACT_BALL §4/§5): 422 del alta/foto con patrón y de la reclasificación; `CUSTOMER_PIECE` = pieza de un cliente (no se toca su tenencia).
  PATTERN_FINISH_MISMATCH: 'PATTERN_FINISH_MISMATCH',
  PATTERN_NOT_FOUND: 'PATTERN_NOT_FOUND',
  PATTERN_CHOICE_REQUIRED: 'PATTERN_CHOICE_REQUIRED',
  // §BALL §5 (CB-14): 422 `USE_REVERT` (`pattern:null` sobre pieza con producto de patrón); 409 `NOTHING_TO_REVERT` (sin evento que deshacer).
  USE_REVERT: 'USE_REVERT',
  NOTHING_TO_REVERT: 'NOTHING_TO_REVERT',
  CUSTOMER_PIECE: 'CUSTOMER_PIECE',
  // v1.116⟨ids⟩ (§IDS.4/.8): `attach` de un producto de liga que ya está colgado de una carta.
  STAMPED_PRODUCT_TAKEN: 'STAMPED_PRODUCT_TAKEN',
  // v1.28 (P-18/P-22, §M2 variant-controls): bounty con `enabled:true` sin `priceCents > 0`
  // (efectivo tras el merge con la fila existente). El bounty es SIEMPRE precio explícito,
  // jamás calculado. 422.
  BOUNTY_PRICE_REQUIRED: 'BOUNTY_PRICE_REQUIRED',
  // v1.51.1/v1.51.2 (D32/D35, §M2 variant-controls) — **HERMANO EXACTO del anterior**, y la razón es
  // la misma: *un bounty sin precio no es un bounty; uno sin meta, tampoco*. Dispara cuando la
  // petición dejaría un **bounty VIVO sin objetivo válido**: `targetQty` `null` explícito (que en
  // este endpoint LIMPIA), `0`, negativo o no entero, con `enabled:true`.
  // ⚠️ **La OMISIÓN no es una de sus entradas** (D35): omitido sobre una fila sin objetivo ⇒ **2** por
  // defecto; sobre una fila con objetivo ⇒ se conserva. *Un default es para «no lo dije», no para
  // «dije que ninguno».* Sin este código, un `targetQty: null` dejaba el bounty vivo SIN techo: la
  // mesa de decisión nunca pintaba «no comprar» por muchas copias que se acumularan.
  // `details: { field: 'bounty.targetQty' }`. 422.
  BOUNTY_TARGET_REQUIRED: 'BOUNTY_TARGET_REQUIRED',
  // v1.28 (P-18/P-22): `bounty.priceCents` por DEBAJO del sugerido de compra por regla del
  // momento (cuando el sugerido resuelve; con sugerido pending se ACEPTA — el bounty es el caso
  // donde más se necesita un precio explícito). Si no es más que la regla, no es bounty. 422.
  BOUNTY_BELOW_RULE: 'BOUNTY_BELOW_RULE',
  // v2.2 (Q2, §M2-B.9): `DELETE …/variant-controls/:cardId/:finish/bounty` sobre una variante que NO
  // tiene bounty en alcance (§M2-B.0). La variante/carta existe, pero no hay nada de bounty que
  // eliminar. 404.
  BOUNTY_NOT_FOUND: 'BOUNTY_NOT_FOUND',
  // v2.0 (P-48, §4.36.3 / API_CONTRACT §Errores) — códigos de la CURVA. Todos son 422, todos se
  // validan AL GUARDAR (no solo en runtime), todos se evalúan sobre el OBJETO COMPLETO y todos
  // indican QUÉ PUNTO lo rompe en `details: { axis, index, marketCents, … }` (criterio 87).
  // Los emiten `PUT /admin/pricing/curve` y —los que impiden calcular— `POST .../curve/preview`.
  CURVE_EMPTY: 'CURVE_EMPTY', // sin puntos no hay curva que interpolar
  DUPLICATE_BREAKPOINT: 'DUPLICATE_BREAKPOINT', // dos puntos en el mismo mercado ⇒ interpolación ambigua
  SALE_BELOW_MARKET: 'SALE_BELOW_MARKET', // algún multiplierBp < 10000: la venta caería bajo el mercado
  SALE_CURVE_NOT_MONOTONIC: 'SALE_CURVE_NOT_MONOTONIC', // más mercado produciría MENOS precio
  // v2.1.4 (V9): simétrico del anterior en el eje de COMPRA — más mercado PAGARÍA menos. V6 ataba la
  // compra solo en RELATIVO (por debajo de la venta), así que el monto absoluto podía bajar. Misma
  // clase que I1, sin la amplificación de la escalera: pierde dinero en silencio.
  BUY_CURVE_NOT_MONOTONIC: 'BUY_CURVE_NOT_MONOTONIC',
  BUY_ABOVE_SALE: 'BUY_ABOVE_SALE', // la compra alcanza o supera la venta en algún punto del dominio
  BIN_ABOVE_FLOOR: 'BIN_ABOVE_FLOOR', // binCents >= floorCents (ambos ejes saturando en su constante)
  ROUNDING_LADDER_INVALID: 'ROUNDING_LADDER_INVALID', // escalera mal formada (o frontera no múltiplo del paso)
  // v1.37 (pricing por tiers, P-34, §4.33d): en PUT /admin/pricing/tier-map o PUT /admin/pricing/tiers,
  // la edición dejaría una rareza `premium:true` (catálogo canónico, §4.28e) resolviendo en un tier cuya
  // regla de COMPRA es `fixed` (con el seed: T0/T1). Guardarraíl money-safe: una chase jamás cotiza al bin
  // fijo barato de bulk, aunque el dueño edite el mapa. Se valida sobre el producto (tiers × mapa) completo,
  // por eso lo emiten AMBOS PUT. `details.offending: [{ rarity, tierId }]`. El eje de VENTA no lo dispara. 422.
  PREMIUM_RARITY_FIXED_TIER: 'PREMIUM_RARITY_FIXED_TIER',
  // v1.37 (pricing por tiers, P-34): en PUT /admin/pricing/tier-map, una key de `assignments` NO es una
  // rareza canónica del catálogo (§4.28c). Money-safe: el mapa solo asigna tiers a rarezas conocidas; una
  // key desconocida se rechaza en vez de crear una entrada muerta. Distinto de VALIDATION_ERROR. 422.
  UNKNOWN_RARITY: 'UNKNOWN_RARITY',
  // v1.50-graded-estimate («gancho de grading», §4.38d / §M2). Invariantes de la tabla de escalones de
  // COSTO de gradeo, validados en CADA `PUT /admin/pricing/graded-estimates` (fail-closed). Son códigos
  // propios —y no un VALIDATION_ERROR genérico— porque el error es ENTRE FILAS y el editor de M2 tiene
  // que poder señalar QUÉ par de escalones no empalma. 422.
  GRADING_TIERS_EMPTY: 'GRADING_TIERS_EMPTY', // I1: array vacío (sin tabla no hay gate; jamás costo 0).
  GRADING_TIERS_NOT_CONTIGUOUS: 'GRADING_TIERS_NOT_CONTIGUOUS', // I3/I4: hueco, solape, desorden o no arranca en 0.
  GRADING_TIERS_NOT_OPEN_ENDED: 'GRADING_TIERS_NOT_OPEN_ENDED', // I5: el ÚLTIMO escalón (y solo él) debe ser abierto.
  // v1.50 (§4.38f / §2): `?sort=grading_showcase` SIN `?gradingHighlight=true`. Fail-closed: si se
  // aceptara, los grupos NO destacados irían a la cola del listado con clave de orden indefinida y la
  // vitrina podría pintarlos al paginar. Mejor un error honesto que una superficie comercial
  // contaminada. 400.
  GRADING_SORT_REQUIRES_FILTER: 'GRADING_SORT_REQUIRES_FILTER',
  // v1.50.2 (INV-D, §4.38l / §M2) — la colisión entre el ESTIMADO y el SLAB REAL publicado. La fila del
  // «valor estimado si se gradea» y la referencia de mercado de una pieza PSA N **publicada** son LA
  // MISMA FILA (`cardId` + `graded` + `gradeKey` + `finish='normal'`), así que un «estimado» tecleado
  // sobre una carta con slab publicado **cambia el precio de venta real de esa pieza**.
  //
  // `intent` es OBLIGATORIO (no opcional-con-default) a propósito: un default a `"market"` sería
  // FAIL-OPEN — el operador que olvida el campo obtendría, en silencio, la ruta que MUEVE DINERO. Se
  // acepta un breaking chico en una ruta `super_admin` a cambio de que la ambigüedad sea imposible de
  // expresar. Misma doctrina que «sin escalón no hay destacado» y «AUSENTE ≠ INVÁLIDA». 422.
  GRADED_INTENT_REQUIRED: 'GRADED_INTENT_REQUIRED',
  // Se intentó fijar un ESTIMADO (`intent:"graded_estimate"`) sobre una carta que YA tiene >= 1 slab
  // publicado de ese grado: esa fila es el precio de mercado REAL de esas piezas. 409 (conflicto de
  // ESTADO, no de forma: el mismo body es válido en cuanto deje de haber slabs publicados).
  GRADED_ESTIMATE_SLAB_PUBLISHED: 'GRADED_ESTIMATE_SLAB_PUBLISHED',
  // v1.50.3-g (M-44, §4.38l.4.10 · SEC-M43-1) — se intentó BAJAR la naturaleza de la fila del DÍA:
  // `intent:"graded_estimate"` sobre una fila que ya existe con `refKind='market'`. Como `refKind` NO
  // está en la `@@unique`, esa escritura **reusa la misma fila**: la reclasifica Y le pisa el monto, o
  // sea que un verbo INFORMATIVO destruye un dato de DINERO. La guarda hermana
  // (`GRADED_ESTIMATE_SLAB_PUBLISHED`) solo ve `platform + listed`, así que no cubre el slab en
  // `in_stock`/`reserved`/`picking`/envío ni el de **custodia de cliente** — el hueco que el blue team
  // reprodujo en vivo (`500000 · market → 1234 · graded_estimate`, pieza real invisible y sin cola).
  //
  // Regla sin sujeto (§4.38l.4.3 regla 2, ampliada): *la naturaleza de una fila solo se SUBE, y solo por
  // acto humano declarado (`intent:"market"`); BAJARLA no es una operación que ofrezca este sistema.*
  // 409 y no 422: el body es sintácticamente impecable — el conflicto es con el ESTADO del recurso, y
  // lo que hay que cambiar es la INTENCIÓN, no el cuerpo.
  GRADED_ESTIMATE_WOULD_DEGRADE_MARKET_REF: 'GRADED_ESTIMATE_WOULD_DEGRADE_MARKET_REF',
  // ⭐ v1.70 (P-83, API_CONTRACT §M2-SK norma SK-3 · §0) — 422. `POST /admin/pricing/override` con
  // `productType:"sealed"` y `gradeKey:"sealed"` (la constante legada = pieza SIN mapeo). `'sealed'` es
  // clave de COLA, nunca de PRECIO: la fila no la lee nadie (la publicación lee `sealed:tcg:<id>`) y no
  // distingue un producto de otro. `details: { gradeKey: "sealed", remedy: "map_or_price_the_piece" }`.
  // Remedio: mapear la pieza a su presentación (M2) o fijar `InventoryItem.listPriceCents` de ESA pieza.
  SEALED_MARKET_KEY_REQUIRED: 'SEALED_MARKET_KEY_REQUIRED',
  // ⭐ v1.91⟨precios⟩ (M-75, API_CONTRACT §PRE.F) — 422. `POST /admin/pricing/review-queue/:id/resolve`
  // con un `action` fuera de `accept|keep|manual`. (`manual` sin `manualPriceMxnCents` ⇒ `VALIDATION_ERROR`.)
  PRICE_REVIEW_INVALID_ACTION: 'PRICE_REVIEW_INVALID_ACTION',
  // v1.50.3 (§4.38n.3 / §M2) — `GET /admin/pricing/graded-estimates/review` con una clave de config
  // PRESENTE-pero-INVÁLIDA de la que depende la coherencia (hoy `graded_estimate_max_raw_multiple`).
  //
  // Aplicación de `AUSENTE ≠ INVÁLIDA`: el dial `off` es una **decisión** y esta lista la tolera (evalúa
  // igual, para poder limpiar ANTES de encender); una clave corrupta es **intención perdida**. Una lista
  // de revisión calculada contra un umbral basura es PEOR que no tener lista: marcaría —o dejaría de
  // marcar— cartas por una razón que no es la que el operador cree, y ésta es precisamente la superficie
  // que existe para que el operador CONFÍE en lo que ve. 409 (conflicto de ESTADO: el mismo request es
  // válido en cuanto la clave se corrija).
  GRADED_CONFIG_INVALID: 'GRADED_CONFIG_INVALID',

  // Checkout / orders
  ITEM_UNAVAILABLE: 'ITEM_UNAVAILABLE',
  BILLING_PROFILE_REQUIRED: 'BILLING_PROFILE_REQUIRED',
  // v1.68 (§4-R.2, P-59) — reintento del MISMO cliente con carrito DISTINTO (sustitución): el
  // PaymentIntent del intento anterior no se pudo cancelar porque Stripe lo reporta `processing`,
  // `succeeded` o `requires_capture` — el pago PUEDE o YA se consumó. ⛔ Cero escritura: no se
  // libera, no se reserva, no se crea orden ni PI («un cobro por pieza», regla 1). El front lleva al
  // cliente a ese pedido. `details: { orderId, orderNumber }`. 409. Audiencia: cliente.
  PAYMENT_IN_PROGRESS: 'PAYMENT_IN_PROGRESS',
  // §BOVEDA-COBRADA-SIN-PIEZAS R1(a) — la orden de ESTE intento ya no es vigente (otra petición del mismo cliente la sustituyó
  // mientras se creaba su PaymentIntent). El PI recién creado se cancela y su `clientSecret` ⛔ nunca se entrega. El front
  // recarga el carrito. 409. Audiencia: cliente.
  ORDER_SUPERSEDED: 'ORDER_SUPERSEDED',

  // Inventory (M1) — WS-E hardening
  // Una pieza cuyo status de ORIGEN no es seguro para listar (reserved/in_custody/picking/
  // shipped/delivered/lost/damaged/withdrawn) NO puede re-publicarse a `listed`. Guardarraíl
  // anti-double-sell del bulk-publish: solo se listan piezas en {in_stock, listed}. 422.
  ITEM_NOT_PUBLISHABLE: 'ITEM_NOT_PUBLISHABLE',
  // v1.20-master-set-everywhere: POST /admin/inventory/adjustments sobre una pieza NO ajustable.
  // Solo piezas ownerType=platform con status ∈ {in_stock, listed} admiten perdida|danada|
  // error_captura; una reserved/vendida/en-custodia/enviada o ya terminal se resuelve por su
  // flujo dueño (M3/M4/`mark`), no por ajuste. 422.
  ITEM_NOT_ADJUSTABLE: 'ITEM_NOT_ADJUSTABLE',
  // P-29 (baja rápida por cantidad): POST /admin/inventory/items/bulk-remove pidió dar de baja
  // N piezas de un (cardId, finish[, condición]) pero solo hay M < N piezas ajustables
  // (ownerType=platform ∧ status ∈ {in_stock, listed}). No se baja NADA (atómico): «no bajar más
  // de las que hay». `details.available`/`details.requested`. 422. PENDIENTE de formalizar en
  // API_CONTRACT por el arquitecto (patrón de los códigos M1 dedicados de arriba).
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK',
  // §BALL-ASC C (API_CONTRACT_BALL): baja rápida sin `versionKey` con ≥ 2 versiones en existencia en la casilla. Nada se baja.
  // `details.versions: [{ version: VersionDTO, available }]`. 422.
  VERSION_CHOICE_REQUIRED: 'VERSION_CHOICE_REQUIRED',
  // v1.39-sealed-product-module (P-38, §4.34d): el `sealedProductId` de una línea de alta de sellado
  // NO existe o está inactivo (soft-deleted). El backend deriva la identidad del sellado desde el
  // `SealedProduct` persistido; un id muerto no puede dar identidad. 422 (por-línea en el lote).
  SEALED_PRODUCT_NOT_FOUND: 'SEALED_PRODUCT_NOT_FOUND',
  // 💰 v1.83 (§M11-SP.4): un escritor de `listPriceCents` (alta, lote, «encontrada», línea de `bulk-publish`, `PATCH`)
  // recibió precio para una pieza SELLADA ligada a un `SealedProduct`: el precio del sellado es del producto y lo pone
  // el dueño con `PUT /admin/inventory/sealed-products/:id/sale-price`. `details: { sealedProductId, itemId? }`. Todo o
  // nada (un lote entero se rechaza). Lo recibe cualquier rol, también el dueño. 422.
  SEALED_PRICE_IS_PER_PRODUCT: 'SEALED_PRICE_IS_PER_PRODUCT',
  // v1.39.1 (P-38, §4.34d): se envió `manualMarketMxnCents` en una línea de alta de sellado cuyo
  // mercado YA está resuelto (live/caché priced). El override manual SOLO llena el HUECO de precio
  // (mercado null): JAMÁS pisa un mercado vivo. Money-safe. NO se dispara por rol (vault_operator+ lo
  // permite, decisión del humano v1.39.1). 422 (por-línea en el lote).
  MANUAL_MARKET_NOT_ALLOWED: 'MANUAL_MARKET_NOT_ALLOWED',

  // Payments / Stripe
  AMOUNT_TOO_LOW: 'AMOUNT_TOO_LOW', // B2: por debajo del mínimo de Stripe MX
  // MS-2 (BE-27): el importe agregado del pedido (totalCents) no es representable en Int32
  // (> MAX_CENTS = 2_147_483_647). Un agregado NO se puede clampar en silencio (recortar = subcobro):
  // se RECHAZA el checkout con 422 en vez de reventar al persistir la Order (excepción Postgres = DoS).
  AMOUNT_TOO_LARGE: 'AMOUNT_TOO_LARGE',
  // §LAK / §SPEI (API_CONTRACT_LAK_SPEI §B.3): 409 la opción no está disponible (interruptor apagado, o la cuenta de Stripe aún no tiene SPEI).
  PICKUP_DISABLED: 'PICKUP_DISABLED', // 409 `lak_pickup_enabled=off`
  SPEI_UNAVAILABLE: 'SPEI_UNAVAILABLE', // 409 `spei_mode=off` o sin capacidad en Stripe
  SPEI_PENDING_LIMIT: 'SPEI_PENDING_LIMIT', // 409 más de 3 pedidos SPEI pendientes por correo/cuenta o IP, o tope global `spei_max_pending_global`
  SPEI_INSTRUCTIONS_UNAVAILABLE: 'SPEI_INSTRUCTIONS_UNAVAILABLE', // 503 Stripe creó la transferencia pero no se pudieron leer CLABE/referencia: nada se cobra, reintentar
  SPEI_BALANCE_NOT_ZERO: 'SPEI_BALANCE_NOT_ZERO', // 409 `POST /admin/spei/returns/:id/resolve`: el Customer aún tiene saldo en Stripe (usar `returnedOutsideStripe:true` si se devolvió fuera)
  SPEI_EXCESS_CLOSED: 'SPEI_EXCESS_CLOSED', // 409 `POST /admin/spei-excesses/:id/(return|resolve)`: la marca ya no está abierta (§SPEI-NADA-SALE-SOLO)
  SPEI_EXCESS_NOT_RETURNABLE: 'SPEI_EXCESS_NOT_RETURNABLE', // 409 `…/return`: Stripe ya pasó el saldo a nuestra cuenta (`transferred`), no hay saldo que devolver o el Customer está congelado
  CARD_DECLINED: 'CARD_DECLINED', // B1: StripeCardError mapeado a error de negocio legible
  PAYMENT_PROVIDER_UNAVAILABLE: 'PAYMENT_PROVIDER_UNAVAILABLE', // A2: fallo del PI → reintento

  // ── 💰 v1.110⟨descuentos⟩ (API_CONTRACT §0, §DSC.6) — códigos de descuento (solo session y POST /shipments) ──────────
  // 422 GENÉRICO: no existe, archivado, pausado, fuera de vigencia, agotado o agotado para este cliente. ⛔ Sin `details`,
  // mismo cuerpo y estado en los seis casos (criterio 907).
  DISCOUNT_CODE_INVALID: 'DISCOUNT_CODE_INVALID',
  // 422 — vigente pero no aplica a este carrito o retiro. `details: { reason, … }`.
  DISCOUNT_CODE_NOT_APPLICABLE: 'DISCOUNT_CODE_NOT_APPLICABLE',
  // 429 — bloqueo por intentos fallidos. `details: { retryAfterSeconds }` + cabecera `Retry-After`.
  DISCOUNT_CODE_RATE_LIMITED: 'DISCOUNT_CODE_RATE_LIMITED',
  // 💰 v1.110.1 (§0, §DSC.7) — admin (`super_admin`): 409 el texto ya existe (también archivado) · 409 campo no editable tras
  // el primer uso `{ lockedFields }` · 409 límite total por debajo de los usos `{ inUse }` · 409 archivar con usos.
  DISCOUNT_CODE_TAKEN: 'DISCOUNT_CODE_TAKEN',
  DISCOUNT_CODE_LOCKED: 'DISCOUNT_CODE_LOCKED',
  DISCOUNT_CODE_LIMIT_BELOW_USES: 'DISCOUNT_CODE_LIMIT_BELOW_USES',
  DISCOUNT_CODE_HAS_USES: 'DISCOUNT_CODE_HAS_USES',

  // Shipments
  ADDRESS_NOT_MX: 'ADDRESS_NOT_MX',
  ITEM_NOT_SETTLED: 'ITEM_NOT_SETTLED',
  // SEC-H1 (WS-H): un item cuyo `status` no es `in_custody` (p. ej. ya `withdrawn` tras un
  // envío entregado, conservando ownershipStatus='settled') es INELEGIBLE para un nuevo
  // retiro. Criterio de escritura idéntico al flag de lectura `withdrawable` del HoldingDTO
  // (settled && status==='in_custody' && sin envío activo). 422. API_CONTRACT §5.
  ITEM_NOT_IN_CUSTODY: 'ITEM_NOT_IN_CUSTODY',
  ITEM_IN_ANOTHER_SHIPMENT: 'ITEM_IN_ANOTHER_SHIPMENT',

  // Buylist
  // v1.53 (§4.40.3.3 · API_CONTRACT §Errores, **MONEY**): se envió `productType` distinto de `"raw"` a
  // una ruta de buylist. **El cotizador y el pipeline de compra son SOLO raw** (`PROJECT.md` §E, §K
  // LOCKED, criterio 61). Afecta `POST /buylist/quote`, `POST /buylist/quote/batch` y
  // `POST /buylist/requests`. `details: { index?, productType }` (`index` sólo en las rutas con
  // `items[]`, para que el front señale la línea).
  //
  // **Por qué es un 422 de NEGOCIO y no el 400 de un `@IsIn` en el ValidationPipe** — la razón es
  // concreta y medible: en `/quote/batch` los errores son POR-ÍTEM (`ok:false`, HTTP 200). Un `@IsIn`
  // que falle en el pipe **tumba el request entero con 400** y se lleva por delante **las otras 49
  // líneas raw legítimas** del grid. Un rechazo de regla de negocio degrada por-ítem; uno de forma,
  // no. Por eso este código entra al allowlist de degradación por-ítem del batch junto a `NOT_FOUND`,
  // `FINISH_NOT_AVAILABLE`, `PRODUCT_NOT_FOUND` y `PRODUCT_CARD_MISMATCH`. En `/quote` y `/requests`
  // es un 422 de request completo (y en `requests`, la solicitud NO se crea).
  //
  // **Guardarraíl de dinero, no cosmética:** sin él una línea graduada se cotizaba contra
  // `graded:PSA:10` —el grado MÁS CARO— porque el grado real nunca se captura. El bloqueo lo aplica
  // SIEMPRE el backend; el selector del cotizador es sólo UI (SEC-A1).
  BUYLIST_RAW_ONLY: 'BUYLIST_RAW_ONLY',
  // §BUYLIST-ES F1 (API_CONTRACT_BUYLIST_ES §2): 400. Español pedido para una línea que no puede serlo (producto separado/promo/variante, graduada)
  // o con el interruptor `buylist_spanish_enabled` apagado (o el castigo inválido ⇒ falla cerrado).
  LANGUAGE_NOT_ELIGIBLE: 'LANGUAGE_NOT_ELIGIBLE',
  LANGUAGE_NOT_AVAILABLE: 'LANGUAGE_NOT_AVAILABLE',
  // §BUYLIST-ES F3/F4 (API_CONTRACT_BUYLIST_ES §3.4, §4.1, §9): 400 `STAMP_NOT_AVAILABLE` (producto de liga con el dial apagado, ajeno, sin ese acabado);
  // 422 `VERSION_PRICE_UNAVAILABLE` (recepción sin precio para lo recibido; `details.reason` = `no_price` | `wrong_card`);
  // 422 `OVER_VERSION_CAP` (monto revisado sobre la oferta congelada de lo recibido); 422 `ES_OVER_CAP` (precio de staff en línea ES sobre min(EN viva, referencia), tope duro);
  // 409 `VERSION_ALREADY_SET` (lo recibido ya se decidió y se pide otra versión); 409 `VERSION_MISMATCH_PENDING` (aprobar al pactado una baja `version_mismatch` viva).
  STAMP_NOT_AVAILABLE: 'STAMP_NOT_AVAILABLE',
  VERSION_PRICE_UNAVAILABLE: 'VERSION_PRICE_UNAVAILABLE',
  OVER_VERSION_CAP: 'OVER_VERSION_CAP',
  ES_OVER_CAP: 'ES_OVER_CAP',
  VERSION_ALREADY_SET: 'VERSION_ALREADY_SET',
  VERSION_MISMATCH_PENDING: 'VERSION_MISMATCH_PENDING',
  // §MESA-ALZA: 409 — `approve` guardaría más que lo pactado y falta (o no coincide) `expectedApprovedCents`. `details: { itemId, agreedCents, approveCents, payout }`.
  PRICE_INCREASE_NOT_CONFIRMED: 'PRICE_INCREASE_NOT_CONFIRMED',
  // §4.7: 409 al aprobar/ajustar sin versión recibida confirmada (dial del español encendido, o línea ES/liga).
  VERSION_NOT_CONFIRMED: 'VERSION_NOT_CONFIRMED',
  VERSION_REQUIRES_REVIEW: 'VERSION_REQUIRES_REVIEW',
  // ⚠️ v1.54 · **B-3 — BACKSTOP, y HOY ES INALCANZABLE.** No es un caso de negocio ni un error del
  // actor: dispara solo si `BUYLIST_ACCEPTED_PRODUCT_TYPES` autoriza un `productType` para el que
  // `BuylistService.gradeKeyInputFor` **no sabe derivar la identidad de la variante** (p. ej. añadir
  // `'graded'` a la lista **sin** hacer `M-49`, que es quien captura la identidad del slab). Con la
  // lista vigente (`['raw']`) **no puede dispararse**.
  //
  // ⚠️ **v1.55 — ATRIBUCIÓN CORREGIDA.** Este comentario decía que *«la contradicción se grita además
  // al arrancar»* y se leía como si el arranque la **detuviera**. **`BuylistService.onModuleInit`
  // hace `logger.error` y la app arranca igual**: un despliegue con la lista ensanchada y la rama sin
  // escribir **sube en verde**. El que de verdad frena el desajuste es
  // **`test/buylist.grade-key-derivation.spec.ts`**, que ensancha la lista viva (helper
  // `withAcceptedProductTypes`) y **rompe el build**; el aviso de arranque es la segunda línea, y
  // ESTE código es la tercera —la única que actúa por petición—.
  //
  // **500 y no 422** (misma doctrina que `OFFER_PROJECTION_INCOMPLETE` / `OFFERED_PRICE_MISSING`): el
  // cliente no lo causó y **no hay nada que pueda corregir**. Y **lanza en vez de degradar** porque
  // vive en el camino del DINERO: una lectura puede decir «no sé contar»; una cotización no puede
  // poner un número sobre una identidad que no sabe expresar. `details: { productType }`.
  BUYLIST_LINE_NOT_KEYABLE: 'BUYLIST_LINE_NOT_KEYABLE',
  BUYLIST_LIMIT_EXCEEDED: 'BUYLIST_LIMIT_EXCEEDED',
  // §FOTO-STOCK §7: 409 `{cardId,maxAcceptable,cards}` la solicitud pública pasaría el tope por carta (todo-o-nada); 503 `BUYLIST_CAP_UNAVAILABLE` si falla el conteo.
  BUYLIST_CARD_CAP: 'BUYLIST_CARD_CAP',
  BUYLIST_CAP_UNAVAILABLE: 'BUYLIST_CAP_UNAVAILABLE',
  // §FOTO-STOCK §8: 409 `{open,max}` la persona (userId o misma CLABE) ya tiene el máximo de solicitudes de venta abiertas.
  BUYLIST_OPEN_LIMIT: 'BUYLIST_OPEN_LIMIT',
  INE_REQUIRED: 'INE_REQUIRED',
  // ⭐ v1.69 (P-78, API_CONTRACT §M6-K.2.2) — 422. `GET /admin/users/:id/kyc/ine-links` sobre un
  // usuario que EXISTE y NO tiene INE completo: sin `KycProfile`, o con UNA SOLA de las dos keys.
  // ⛔ NO es 404 y la diferencia importa: el recurso *usuario* existe y la respuesta es ACCIONABLE
  // («pídeselo»), no «te equivocaste de URL». `details: { frontOnFile, backOnFile }` le dice al
  // revisor CUÁL falta, que es justo lo que va a tener que pedirle al cliente.
  INE_NOT_ON_FILE: 'INE_NOT_ON_FILE',
  // ⭐ v1.69 (P-78, API_CONTRACT §M6-K.4) — 422. `PATCH /admin/users/:id/kyc` con
  // `kycStatus:'rejected'` y SIN motivo (ausente o vacío tras `trim()`).
  // `details: { field: 'rejectionReason' }`. El motivo LE LLEGA AL CLIENTE (`GET /users/me/kyc`):
  // sin él, el cliente ve «rechazado» y no sabe qué corregir — un rechazo que no se puede corregir
  // no es un rechazo, es un callejón. ⚠️ El caso inverso (motivo SIN rechazar) es
  // `VALIDATION_ERROR`, no éste: no es «falta un dato», es «este dato aquí no significa nada».
  KYC_REJECTION_REASON_REQUIRED: 'KYC_REJECTION_REASON_REQUIRED',
  // ⭐⭐ v1.70 (C15 / SEC-PII-1, `docs/SECURITY_NOTES.md §4.1`) — 422. La key de INE que el cliente
  // manda **no la emitió este servidor para él**, o **su objeto no existe**. Cubre los DOS caminos
  // de escritura: `PUT /users/me/kyc` (§1) y `POST /buylist/requests` (§6).
  //
  // EL DEFECTO QUE CIERRA, y estaba VIVO EN PRODUCCIÓN desde antes de P-78: las dos compuertas de
  // cumplimiento medían `ineFrontKey != null && ineBackKey != null` — **un booleano que escribía el
  // cliente**. Con `{front:'a', back:'b'}` un vendedor por encima del umbral pasaba el intake Y la
  // emisión de la oferta, y **cobraba a su CLABE sin habernos dado jamás una identificación**.
  //
  // ⚠️ UN SOLO CÓDIGO PARA LOS TRES FALLOS (forma, dueño, existencia) A PROPÓSITO: distinguirlos le
  // diría al cliente CUÁL falló, que es un oráculo gratis sobre qué keys existen y de quién son.
  // `details: { field }` dice QUÉ CAMPO, no por qué.
  INE_UPLOAD_KEY_INVALID: 'INE_UPLOAD_KEY_INVALID',
  // ⭐⭐ v1.71 (D-INE-UMBRAL, decisión del dueño 2026-09-15 «umbral, luego bloqueo» · API_CONTRACT
  // §M5-K, D51 reescrita) — 422. `POST /buylist/requests` cuando la solicitud cae AL/POR ENCIMA del
  // umbral INE (mismo `ineRequired` que la puerta `INE_REQUIRED`, o sea `>= INE_THRESHOLD_CENTS` **o**
  // `hasPendingLine` — no `>= threshold` a secas, para no reabrir el bypass de «precio pendiente» de
  // C15) Y el vendedor tiene la identidad **rechazada** (`kycStatus === 'rejected'`).
  //
  // ⛔ EXCEPCIÓN ACOTADA A D51: `kycStatus` NO gatea dinero en ningún OTRO endpoint (ni ofertar, ni
  // pagar) ni por DEBAJO del umbral — ahí el comportamiento actual queda intacto (montos chicos se
  // dejan crear aunque la INE esté rechazada). Bloquea SOLO `rejected` (NO `none`/`pending`: no toca a
  // quien apenas se verifica). No reabre la pregunta 40 (cotejo INE↔titular de la CLABE, cerrada por
  // «no existe fuente»): gatea sobre el VEREDICTO del admin, que ya existe, no sobre el nombre.
  //
  // `details: {}` VACÍO — misma doctrina que `INE_REQUIRED` (§M6-K.5 / v1.69): NI el umbral NI PII
  // (jamás `rejectionReason`) viajan al vendedor. El motivo lo lee solo el propio usuario por
  // `GET /users/me/kyc`. Filas legacy `rejected` sin `rejectionReason` (pre-M-54) se bloquean igual,
  // con mensaje genérico.
  KYC_REJECTED: 'KYC_REJECTED',
  // ⭐ v1.70 (C20 / SEC-PII-7) — 500. `DELETE /admin/users/:id` en modo HARD cuando la imagen de INE
  // **no se pudo borrar del bucket**. La cascada borraría la fila `KycProfile` con sus keys dentro,
  // así que el ÚNICO puntero a esa imagen desaparecería y la purga de retención **nunca** la
  // alcanzaría. Se aborta el borrado: el `super_admin` reintenta cuando el storage responda.
  // ⛔ 500 y no 422: el actor no hizo nada mal y no hay nada que pueda corregir en su petición.
  INE_PURGE_FAILED: 'INE_PURGE_FAILED',
  CLABE_NOT_OWN_NAME: 'CLABE_NOT_OWN_NAME',
  CLABE_INVALID: 'CLABE_INVALID',
  // v1.15: POST /buylist/requests sin `clabe` en el body Y sin CLABE en archivo
  // (KycProfile.clabeEnc vacío). Distinto de CLABE_INVALID (formato) y CLABE_NOT_OWN_NAME.
  CLABE_REQUIRED: 'CLABE_REQUIRED',
  // §BUYLIST-FLUJO F1a (API_CONTRACT_BUYLIST_FLUJO §2): `reveal-clabe` sin CLABE (antes 404 NOT_FOUND) => 422 con remedio.
  CLABE_MISSING: 'CLABE_MISSING',
  // §BUYLIST-FLUJO F1a: `pay-spei` con `expectedNetCents` distinto del neto que sellaria => 409, sin efectos.
  PAYOUT_CHANGED: 'PAYOUT_CHANGED',
  // §BUYLIST-FLUJO F2c (API_CONTRACT_BUYLIST_FLUJO §3): `pay-spei` con una baja de precio pendiente => 409 `{itemIds}`;
  // `revise-price` con valor no menor (≥ ofertado o ≤ 0) => 422; la linea ya fue resuelta (o se contesto lo contrario) => 409.
  REVISION_PENDING: 'REVISION_PENDING',
  REVISION_NOT_LOWER: 'REVISION_NOT_LOWER',
  REVISION_ALREADY_RESOLVED: 'REVISION_ALREADY_RESOLVED',
  REVISION_CHANGED: 'REVISION_CHANGED',
  // §BUYLIST-FLUJO F2c (anexo §5): cambiar el metodo de recoger con `pickupDoneAt` ya puesto => 409.
  PICKUP_ALREADY_DONE: 'PICKUP_ALREADY_DONE',
  // ===== v1.51.20 · LA PUERTA DEL CICLO — `POST /buylist/requests` (§6, D11/D18/D36/D37) =====
  // v1.51.3 (D36/D37, criterio 128) — **sin `addressId` en el body**. HERMANO EXACTO de
  // `CLABE_REQUIRED` en forma y en remedio: sin dirección de ORIGEN no se puede imprimir la etiqueta
  // que D16 promete poner nosotros ⇒ *sin dirección no se crea la solicitud*.
  // ⚠️ NO HAY FALLBACK a la dirección `isDefault`: la libreta tiene N filas y elegir por el vendedor
  // es elegir DE DÓNDE SALEN SUS CARTAS. La comodidad va en la pantalla (preselección), la
  // afirmación va en el contrato. `details: { field: "addressId" }`. 422.
  PICKUP_ADDRESS_REQUIRED: 'PICKUP_ADDRESS_REQUIRED',
  // v1.51 (D18, criterio 132(b)) — el TOTAL COTIZADO BRUTO queda por debajo de
  // `buylistMinimumRequestCents` (default MX$500). Borde **INCLUSIVO**: exactamente el mínimo SÍ se
  // crea (criterio 158(a)). El descuento de envío NO se resta antes de comparar.
  // ⚠️ Son DOS frentes y éste es el (b): el (a) —que el botón del cotizador no proceda— vive en el
  // front con `GET /buylist/quote-policy`. El (b) existe porque *el cotizador es superficie de
  // cliente y se puede saltar*: mandar la solicitud directo al backend tampoco la crea.
  // `details: { minimumCents, totalCents, shortfallCents }` — el faltante lo calcula el SERVIDOR
  // (criterio 132(a): *un «no» seco manda al vendedor a otro lado; un «te faltan $120» lo manda a
  // agregar otra carta*). Una línea `precio_pendiente` aporta 0 al total (§4.39o.8). 422.
  BUYLIST_MINIMUM_NOT_MET: 'BUYLIST_MINIMUM_NOT_MET',
  // v1.51 (D11, criterio 128(c)) — el usuario **no tiene celular** en su cuenta. `User.phone` es
  // nullable en el schema aunque el registro local ya lo exija, así que las cuentas de **Google** y
  // las **viejas** lo tienen vacío. Sin celular, no hay solicitud: el remedio es `PATCH /users/me` y
  // reintentar. `details: { field: "phone" }`. 422.
  PHONE_REQUIRED: 'PHONE_REQUIRED',
  // §NOMBRE-APELLIDO — la cuenta no tiene nombre y apellidos válidos (se completan con `PATCH /users/me`). `details: { field: "firstName" }`. 422.
  NAME_REQUIRED: 'NAME_REQUIRED',
  // §CELULAR — celular vacío/inválido al escribirlo (registro, PATCH /users/me, M6). `details: { field: "phone" }`. 422.
  PHONE_INVALID: 'PHONE_INVALID',
  // §CELULAR-ALTA (v2 §6.2) — `POST /auth/google/complete` con `signupToken` vencido/inválido. 401; el front reinicia Google.
  SIGNUP_EXPIRED: 'SIGNUP_EXPIRED',
  // v1.51 (D9/D30, criterios 119/124/150) — `PATCH /admin/buylist/items/:itemId/decision` con
  // `approvedPriceCents` en el body sobre una solicitud del CICLO DE OFERTA
  // (`offerSentAt IS NOT NULL`). **El monto no se toma del cliente ni del admin**: `approve` lo fija
  // server-side desde `SellRequestItem.offeredPriceCents`, que es la cifra que el vendedor aceptó
  // línea por línea. ⚠️ Precedencia: `NO_LIVE_ADJUSTMENT` (terminal) GANA sobre ésta.
  // `details: { itemId, offeredPriceCents }`. 422.
  OFFER_PRICE_IMMUTABLE: 'OFFER_PRICE_IMMUTABLE',
  // ⚠️ v1.51.20 (§0, §M5, ARCHITECTURE §4.39(i) 6-bis) — `decision:"approve"` DENTRO del ciclo
  // (`offerSentAt IS NOT NULL`) sobre una línea con `offerDecision != 'buy'`: **una carta que NO
  // compramos** (`skip`, o una línea sin decisión). `details: { itemId, offerDecision }`. **No escribe
  // nada.** 422.
  //
  // **El guardarraíl que es, y no era cosmético.** `offeredPriceCents` es `null` en TODA línea `skip`,
  // así que un `?? 0` dejaba la línea **`aprobada` con monto cero** — y `aprobada` es exactamente:
  //   (1) el **único** estado que `convert-to-inventory` admite (su guarda única es
  //       `422 ITEM_NOT_APPROVED`) ⇒ **una carta que nunca compramos entraba al inventario VENDIBLE**
  //       con `acquisitionCostCents = 0` ⇒ M7 reportando **100 % de margen sobre mercancía ajena**; y
  //   (2) el estado que **saca la línea de §H** —los plazos 7d/30d se anclan en `rejectedAt`, que solo
  //       escribe `reject`— ⇒ **el reloj de devolución del vendedor no arrancaba nunca** y su carta
  //       desaparecía en silencio, sin correo y sin fila en ninguna cola.
  // **El remedio NO es aprobarla más barata: es `decision:"reject"` con motivo**, que ancla §H y manda
  // el correo por carta. ⚠️ **Fuera del ciclo NO EXISTE**: `offerDecision` es `null` en toda línea
  // pre-ciclo, y aplicarlo allí rompería la cohorte legacy entera.
  // **Hermano de `ITEM_NOT_APPROVED`, y no el mismo:** aquél dice «esta línea aún no está aprobada»;
  // éste dice **«esta línea no se puede aprobar: no la compramos»**.
  ITEM_NOT_OFFERED: 'ITEM_NOT_OFFERED',
  // ⚠️⚠️ v1.58 · **§M5-R / BL-39 — «NO SE APRUEBA LO QUE NO HA LLEGADO». MERCANCÍA AJENA.**
  // `PATCH /admin/buylist/items/:itemId/decision` con **`decision:"approve"`** sobre una línea cuya
  // SOLICITUD PADRE no tiene constancia de recepción (**`sellRequest.receivedAt IS NULL`**).
  // `details: { sellRequestId, status }`. **No escribe nada.** 422.
  //
  // **Qué cierra:** `aprobada` es el **único** estado que `convert-to-inventory` admite ⇒ sin este
  // término **una carta que nunca recibimos podía quedar aprobada y entrar al inventario vendible**,
  // con su costo capitalizado en el P&L de M7. Es **el espejo de §M5-P** por el lado de la mercancía:
  // allá el dinero que sale, aquí la mercancía que entra, **y el mismo ancla** (`receivedAt`: un
  // escritor, una vez, nadie lo limpia, columna desde la migración inicial).
  //
  // **Nombra la SOLICITUD, no la línea, porque el remedio es sobre la solicitud:** `POST …/receive`,
  // el acto nombrado, idempotente y auditado. *El error nombra la palanca* (misma disciplina que
  // `grossShortfallCents`).
  //
  // **`422` y no `409`:** no es un choque de concurrencia ni una fila cerrada; es una **precondición
  // que falta con remedio a un clic**. Misma familia que `ITEM_NOT_OFFERED`/`OFFER_PRICE_IMMUTABLE`.
  //
  // ⛔ **`convert-to-inventory` NO gana una segunda guarda:** con esto `aprobada` se vuelve
  // **inalcanzable** sin recepción y `422 ITEM_NOT_APPROVED` **vuelve a bastar** — literalmente lo que
  // v1.51.20 decidió para el caso gemelo de la línea `skip`. *Una invariante se cierra en el verbo que
  // PRODUCE el estado, no en cada verbo que lo consume; duplicar la guarda duplica la regla, y la
  // copia se desfasa.*
  // ⛔ **Solo `approve`:** `reject` es la dirección segura (quita el monto, cierra solicitudes,
  // desatasca filas) y gatearlo dejaría filas sin salida; `adjust` no existe en el ciclo.
  REQUEST_NOT_RECEIVED: 'REQUEST_NOT_RECEIVED',
  // ⚠️⚠️ v1.61 · **§M5-V / BL-45 — «NO SE PAGA LO QUE NO SE HA JUZGADO». DINERO SALIENTE + MERCANCÍA.**
  // `POST /admin/buylist/:id/pay-spei`, **dentro del ciclo** (`offerSentAt IS NOT NULL`), con al menos
  // una **línea COMPRADA** (`offerDecision='buy'`) **sin veredicto de verificación**
  // (`itemStatus ∉ {aprobada, rechazada, convertida_inventario}`).
  // `details: { sellRequestId, pendingDecisionItemIds: string[] }`. **No escribe nada y no paga.** 422.
  //
  // **Qué cierra, y son DOS cosas con UNA causa:** pagar sin veredictos deja las líneas fuera de
  // `aprobada` —el **único** estado que `convert-to-inventory` admite— **y** la solicitud queda
  // `pagada` (terminal) ⇒ `itemDecision` responde `409 NO_LIVE_ADJUSTMENT` ⇒ **la mercancía pagada no
  // se puede convertir NUNCA, por ninguna ruta de la API** (verificado por barrido exhaustivo de las
  // once rutas del ciclo sobre una fila pagada; `BACKEND_NOTES` §0.45.2). Además `approvedTotalCents`
  // se queda `null` y la tarjeta «buylist del periodo» reporta **MX$0** sobre dinero que salió.
  //
  // **Nombra la LÍNEA porque el remedio es por línea:** `PATCH /admin/buylist/items/:itemId/decision`
  // con `approve` o `reject` — los **dos** desenlaces de `PROJECT.md` §P.5. *El error nombra la palanca.*
  //
  // ⚠️ **El término `offerDecision='buy'` es OBLIGATORIO:** las líneas **`skip`** se quedan en
  // `verificacion` a propósito y **jamás pueden aprobarse** (`ITEM_NOT_OFFERED`) ⇒ sin él **toda
  // oferta con cherry-pick sería impagable**, que es el camino normal del ciclo.
  //
  // ⛔ **Solo dentro del ciclo:** fuera, `respond(accept)` aprueba en bloque las `ajustada` y deja
  // legítimamente sin veredicto individual a las demás. **No es una excepción legacy en una guarda de
  // dinero** (§M5-P norma 1): `offerSentAt` es un hecho sellado una vez que el pagador no elige.
  ITEMS_NOT_DECIDED: 'ITEMS_NOT_DECIDED',
  // ⚠️ v1.51.20 — **BACKSTOP, no error de cliente.** `approve` sobre una línea `offerDecision='buy'`
  // cuyo `offeredPriceCents` es `null`: viola el invariante que la emisión garantiza **sin excepción**
  // (`buy ⇒ offeredPriceCents IS NOT NULL`). `details: { itemId }`. **No escribe nada y no paga.** 500.
  //
  // **Es `500` y no `422` a propósito** (misma doctrina que `OFFER_PROJECTION_INCOMPLETE`): el operador
  // **no lo causó y no puede resolverlo**; un `422` culparía a quien pulsó el botón. **Si dispara, se
  // arregla el bug** — no se paga un `0` ni se «rescata» con la cascada del costo de adquisición.
  // **Discriminador con `ITEM_NOT_OFFERED`, una sola pregunta: ¿le debemos dinero a esta línea?**
  // **No** ⇒ `422` accionable. **Sí, y no sabemos cuánto** ⇒ `500`.
  OFFERED_PRICE_MISSING: 'OFFERED_PRICE_MISSING',
  // Una carta rechazada en verificación (resultado NO-NM, PROJECT §H) NUNCA puede
  // convertirse en InventoryItem vendible: convert-to-inventory exige itemStatus='aprobada'.
  ITEM_NOT_APPROVED: 'ITEM_NOT_APPROVED',
  // B-4 / S-B5: la decisión carta-por-carta aprobó un `approvedPriceCents` por encima de la
  // cota (≤ quoted × factor y ≤ tope AML por solicitud). Defensa de dinero saliente. 422.
  APPROVED_PRICE_CAP_EXCEEDED: 'APPROVED_PRICE_CAP_EXCEEDED',
  // v1.24-buylist-request-reject: POST /admin/buylist/:id/reject (cierre explícito «Rechazar
  // solicitud») sobre una solicitud que aún tiene ≥1 ítem NO-rechazado (itemStatus != 'rechazada',
  // p. ej. aprobada/ajustada/convertida_inventario/verificacion). El botón NO rechaza ítems en
  // cascada (eso es cherry-pick por-ítem); sólo sella una solicitud ya sin ítems vivos. 422.
  // `details.nonRejectedItemStatuses: SellItemStatus[]` (los status vivos). API_CONTRACT §0/§M5.
  REQUEST_HAS_NON_REJECTED_ITEMS: 'REQUEST_HAS_NON_REJECTED_ITEMS',
  // v1.51 · BL-2 (API_CONTRACT §6, ARCHITECTURE §4.39(b.2)) — POST /buylist/requests/:id/respond
  // (accept|decline) sobre una solicitud SIN ajuste vivo que responder. Precondición:
  // `closedAt IS NULL ∧ adjustmentSentAt IS NOT NULL ∧ status ∈ {verificacion, aprobada}`.
  // Cubre `pagada` (EL DINERO YA SALIÓ), `rechazada`, `abandonada` y el re-`accept` sobre un ajuste
  // ya consumido. NO es idempotente en 200: este verbo mueve dinero y un 200 silencioso en la
  // segunda llamada esconde justo lo que hay que ver. `details.status`. 409.
  NO_LIVE_ADJUSTMENT: 'NO_LIVE_ADJUSTMENT',
  // v1.51 · criterio 150 por lo negativo — el flujo `ajustada` NO existe en el ciclo de OFERTA:
  // `respond` y `itemDecision(adjust)` quedan prohibidos si `offerSentAt IS NOT NULL`.
  // `details.status`. 409.
  // ✅ v1.51.5 (§4.39b.3): **YA SE EMITE en `respond`** — la columna `offerSentAt` existe desde M-46,
  // así que el bloqueo del `TODO` desapareció y se cableó.
  // ✅ v1.51.20 · **BL-27**: **YA SE EMITE también en `itemDecision(adjust)`**, con el pre-check y con
  // la guarda del MOTOR (`offerSentAt` en el `where`). Hasta ese pase estaba cableada **solo** en
  // `respond`, y por la puerta del ítem se podía reescribir el precio de una oferta ya ACEPTADA.
  ADJUST_NOT_ALLOWED_IN_OFFER_CYCLE: 'ADJUST_NOT_ALLOWED_IN_OFFER_CYCLE',

  // ===================== v1.51 · CICLO DE ADQUISICIÓN — LA OFERTA (§M5 / §4.39h) =====================
  // `POST /admin/buylist/:id/offer` sobre una solicitud que no está `cotizada`, o con una oferta ya
  // preparada/enviada. `details: { status, offerState }`. 409.
  OFFER_NOT_ALLOWED: 'OFFER_NOT_ALLOWED',
  // Sobre una oferta YA ENVIADA. Una oferta enviada NO SE EDITA: se cancela y se emite otra
  // (criterio 145) — el precio ofertado es vinculante desde el correo (D2/D9). `details.status`. 409.
  OFFER_ALREADY_SENT: 'OFFER_ALREADY_SENT',
  OFFER_PRICE_CHANGED: 'OFFER_PRICE_CHANGED',
  // v1.51.3 (D36) — SIN DIRECCIÓN DE ORIGEN NO SE OFERTA. Ofertar es comprometer dinero Y prometer
  // una etiqueta: si el hueco se descubriera al capturar la guía, ya le habríamos escrito al vendedor
  // que le compramos y estaríamos incumpliendo un contrato por un dato que nunca pedimos.
  // ⚠️ PROHIBIDO rellenarla leyendo la libreta viva. `details: { sellRequestId }`. 422.
  PICKUP_ADDRESS_MISSING: 'PICKUP_ADDRESS_MISSING',
  // Las líneas del body no cubren EXACTAMENTE los ítems de la solicitud. Sin esto, una línea olvidada
  // saldría del correo sin que nadie decidiera nada sobre ella.
  // `details: { missingItemIds, unknownItemIds }`. 422.
  OFFER_LINES_MISMATCH: 'OFFER_LINES_MISMATCH',
  // Línea `buy` sin monto resoluble y sin override. **La oferta NO sale a medias**: o se le pone
  // precio a mano (con motivo) o esa línea se marca `skip`. `details.itemIds`. 422.
  OFFER_LINE_NOT_PRICEABLE: 'OFFER_LINE_NOT_PRICEABLE',
  // Override sin motivo (criterio 148a). *Sin motivo no hay override*: es lo que convierte un número
  // a mano en una decisión revisable en vez de una cifra huérfana. `details.itemIds`. 422.
  OVERRIDE_REASON_REQUIRED: 'OVERRIDE_REASON_REQUIRED',
  // v1.51.2 (D34) — PISO DE NETO PARA EMITIR: `offerNetCents < buylistMinimumOfferNetCents`. El
  // umbral es INCLUSIVO (D40): exactamente el piso SÍ se emite. ⚠️ Gobierna la EMISIÓN, JAMÁS el
  // pago (`payoutNetCents` no tiene más piso que el cero).
  // `details: { grossCents, shippingFeeCents, netCents, minimumNetCents, requiredGrossCents,
  // grossShortfallCents }` — el faltante va en BRUTO porque es la palanca del operador. 422.
  // ⚠️ `OFFER_NET_NOT_POSITIVE` (v1.51.1) **NO EXISTE**: su nombre describía la regla vieja.
  OFFER_NET_BELOW_MINIMUM: 'OFFER_NET_BELOW_MINIMUM',
  // ⚠️ v1.51.16 · **BL-24** (§4.39h paso 7-bis / §M5) — **GUARDA DE PROYECCIÓN: no se emite una
  // oferta que el portal no podría mostrar.** Es un **500, NO un 422**, y la diferencia es el punto:
  // el operador **no hizo nada mal y no puede corregir nada** en esa pantalla — es **nuestro**
  // defecto. Va **AL FINAL** de la secuencia, después de todo lo que él sí puede arreglar.
  //
  // El defecto que cierra: el portal no pinta una oferta incompleta (R2, y es correcto), así que el
  // vendedor **no puede aceptar**… **pero el barrido sigue contando sus 2 días hábiles** y acaba
  // mandándole un correo que dice que **no respondió**. *Falló nuestra proyección y la factura le
  // llegaba a él.* Al fallar la guarda **no se sella `offerSentAt`** ⇒ la solicitud se queda
  // `cotizada` ⇒ la mira la **regla 7 del barrido (NUESTRO plazo)**, no la 1 (el del vendedor).
  //
  // `details: { missing: string[], sellRequestId }` — `missing` **nombra lo que falta**
  // (`terms.rule`, `lines[<itemId>].offerDecision`, …). 500.
  // ⚠️ **Es un BACKSTOP: si alguna vez dispara, se arregla el bug — no se vuelve parte del flujo.**
  OFFER_PROJECTION_INCOMPLETE: 'OFFER_PROJECTION_INCOMPLETE',
  // `POST …/offer/authorize` sobre algo que no está esperando autorización. DOS candados a propósito
  // (§4.39h): `offerState='pending_authorization' ∧ status='cotizada' ∧ closedAt IS NULL` — el
  // segundo existe para que perder el primero no resucite una solicitud TERMINAL con un correo
  // vinculante. `details: { offerState, status }`. 409.
  OFFER_NOT_PENDING_AUTHORIZATION: 'OFFER_NOT_PENDING_AUTHORIZATION',
  // `POST …/offer/cancel` sin oferta viva, o sobre una solicitud que ya avanzó más allá de
  // `ofertada` (una `aceptada` NO se cancela por esta vía). `details: { status, offerState }`. 409.
  OFFER_NOT_CANCELLABLE: 'OFFER_NOT_CANCELLABLE',
  // `POST /buylist/requests/:id/offer-response` sobre una solicitud que no está `ofertada`.
  // `details.status`. 409.
  OFFER_NOT_PENDING: 'OFFER_NOT_PENDING',
  // El plazo de aceptación (2 días hábiles, congelado al comunicar la oferta) ya venció. Aceptar
  // después NO funciona y NO tiene efecto. `details.offerAcceptDeadlineAt`. 409.
  OFFER_EXPIRED: 'OFFER_EXPIRED',

  // ===================== v1.51 · CICLO — GUÍA Y TRÁNSITO (§M5 / §4.39) =====================
  // `POST /admin/buylist/:id/guide` sobre algo que no está `aceptada`. **La guía se compra AL
  // ACEPTAR, no al ofertar** (D21, criterio 137): ofertar a diez personas y comprar diez etiquetas
  // por adelantado sería tirar el dinero de las que digan que no. `details.status`. 409.
  // v1.51.4 (BL-13) — `PATCH /admin/buylist/:id/pickup-address`: el `addressId` no existe **o no es
  // del vendedor de esta solicitud** — MISMA respuesta para los dos casos (distinguirlas sería un
  // oráculo de existencia de direcciones ajenas). `details.addressId`. 422.
  PICKUP_ADDRESS_NOT_FOUND: 'PICKUP_ADDRESS_NOT_FOUND',
  // v1.51.4 (BL-13) — ya no se puede corregir: terminal, envío confirmado, o el vendedor **ya
  // declaró que lo depositó** (⇒ la etiqueta está USADA y cambiar la fila no mueve la caja; ahí el
  // remedio es humano). ⚠️ `guideSentAt` NO es precondición: es la ventana que esta ruta cubre.
  // `details: { status, guideSentAt, sellerShippedDeclaredAt }`. 409.
  PICKUP_ADDRESS_LOCKED: 'PICKUP_ADDRESS_LOCKED',
  GUIDE_NOT_ALLOWED: 'GUIDE_NOT_ALLOWED',
  // v1.51.4 (BL-13) — hay una cancelación de guía PENDIENTE: capturar la etiqueta nueva pisaría el
  // número de la vieja y la cola pediría cancelar *la que ya es la buena*. Serializa lo que la
  // operación ya exige: **una etiqueta viva por solicitud**. *Dos etiquetas vivas para un paquete es
  // cómo se paga dos veces y se pierde una caja.*
  // `details: { carrier, trackingNumber, guideCancellationPendingAt }`. 409.
  GUIDE_CANCELLATION_PENDING: 'GUIDE_CANCELLATION_PENDING',
  // `confirm-shipment` (admin) y `declare-shipped` (cliente) exigen `status='aceptada'`.
  // Regla dura (criterio 114): **no existe** ninguna secuencia que lleve una solicitud a
  // `en_transito` sin haber pasado por `ofertada` y `aceptada`. `details.status`. 409.
  NOT_ACCEPTED: 'NOT_ACCEPTED',
  // v1.68 (§M5-S, P-58) — `receive` / `verify` sobre una solicitud VIVA que no está en el paso
  // predecesor (`receive` solo desde `en_transito`, `verify` solo desde `recibida`). GENÉRICO a
  // propósito: un solo rótulo y un solo mensaje i18n para cualquier verbo con predecesor;
  // `details.verb` lo especializa. ⛔ No se acuñan `NOT_IN_TRANSIT`/`NOT_RECEIVED`.
  // Terminal/cerrada NO es esto: es `409 CONFLICT` (§M5-T gana).
  // `details: { verb, from, allowedFrom: string[], idempotentOn }`. 409. Audiencia: operador.
  INVALID_TRANSITION: 'INVALID_TRANSITION',
  // `guide/cancellation-done` sin tarea abierta. La cola **NO desaparece sola** (criterio 139): sale
  // únicamente por este endpoint, porque *una etiqueta comprada y olvidada es dinero tirado que nadie
  // ve*. `details: { guideCancellationPendingAt, guideCancellationDoneAt }`. 409.
  NO_PENDING_GUIDE_CANCELLATION: 'NO_PENDING_GUIDE_CANCELLATION',
  // v1.51.3 (D39) — `POST /admin/buylist/:id/decline` sobre algo que no es una `cotizada` abierta.
  // ⚠️ NO se puede declinar una `ofertada`: hay una oferta VINCULANTE en la bandeja del vendedor, y
  // el correo 4 afirma que NUNCA ofertamos. La vía correcta es `offer/cancel` y declinar después.
  // Sin `200` idempotente: este verbo manda un correo a una persona. `details: { status, offerState }`. 409.
  DECLINE_NOT_ALLOWED: 'DECLINE_NOT_ALLOWED',
  // §BUYLIST-PERSONA (docs/API_CONTRACT_BUYLIST_PERSONA.md) — marcar/quitar la entrega en persona y recibirla.
  // 403 — el operador marca solo con bruto ≤ su tope de ofertas. `details: { grossCents, capCents }`.
  OVER_OPERATOR_CAP: 'OVER_OPERATOR_CAP',
  // 409 — la solicitud ya está `en_transito` (o el vendedor ya declaró envío): no se marca ni se quita.
  PERSONA_ALREADY_SHIPPED: 'PERSONA_ALREADY_SHIPPED',
  // 409 — desde `recibida` en adelante ni se marca ni se quita.
  PERSONA_LOCKED: 'PERSONA_LOCKED',
  // 409 — la solicitud no está en un estado abierto previo a la recepción (cotizada sin oferta, cerrada, cancelada).
  PERSONA_NOT_ALLOWED: 'PERSONA_NOT_ALLOWED',
  // 409 — «ya lo mandé» (declare-shipped) o compra de guía sobre una solicitud marcada en persona.
  PERSONA_IN_PERSON: 'PERSONA_IN_PERSON',
  // 409 — `receive` con `receivedVia='in_person'` sobre una solicitud que NO está marcada.
  PERSONA_NOT_MARKED: 'PERSONA_NOT_MARKED',
  // 422 — `receive` sobre una marcada sin `idChecked: true` (INE cotejada).
  PERSONA_ID_CHECK_REQUIRED: 'PERSONA_ID_CHECK_REQUIRED',

  // Guest checkout (v1.21) — API_CONTRACT §0 / §4-G. Todos ADITIVOS: ningún código previo cambia.
  // El invitado eligió destino bóveda. NO es un error de UI: es la señal del UPSELL (criterio 48),
  // con `details.upsell=true`. La bóveda exige cuenta por decisión de producto (PROJECT §C/§J). 422.
  VAULT_REQUIRES_ACCOUNT: 'VAULT_REQUIRES_ACCOUNT',
  // Se llamó un endpoint /checkout/guest/* con una SESIÓN VÁLIDA. Un invitado nunca toca un
  // endpoint `customer` y viceversa (invariante §4-G.0-3). 409.
  ALREADY_AUTHENTICATED: 'ALREADY_AUTHENTICATED',
  // Enlace de seguimiento: el hash NO existe (token inventado/manipulado/de un pedido borrado).
  // Mensaje genérico: NO dice si el pedido existe (criterio 52). 404.
  INVALID_TOKEN: 'INVALID_TOKEN',
  // El token existe pero `expiresAt < now`. Mensaje neutro + oferta de reenvío (criterio 53). 410.
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  // El token dejó de valer: el pedido se reclamó, se emitió uno nuevo (rotación) o soporte lo rotó.
  // `details.reason = CLAIMED | ROTATED | SUPPORT`. 410.
  TOKEN_REVOKED: 'TOKEN_REVOKED',
  // Reclamo: el pedido ya está vinculado a una cuenta (una sola vez, criterio 55). 409.
  ORDER_ALREADY_CLAIMED: 'ORDER_ALREADY_CLAIMED',
  // Reclamo: el correo VERIFICADO de la sesión no es el `guestEmail` del pedido. 403.
  CLAIM_EMAIL_MISMATCH: 'CLAIM_EMAIL_MISMATCH',
  // Reenvío de enlace sobre un pedido fuera del tope de edad (GUEST_TRACKING_MAX_AGE_DAYS).
  // SOLO lo devuelve el endpoint ADMIN (§4-G.9b); el reenvío público responde 202 siempre
  // (devolverlo ahí sería un oráculo de existencia). 422.
  GUEST_ORDER_TOO_OLD: 'GUEST_ORDER_TOO_OLD',

  // Disputes
  DISPUTE_WINDOW_CLOSED: 'DISPUTE_WINDOW_CLOSED',
  NOT_RAW: 'NOT_RAW',
  // 410 — v1.82 (§PNL.1, `HECHOS.md:44`): `POST /disputes` ya no crea disputas. `details: { supportContact }`.
  // Sale ANTES de validar el cuerpo y de leer la pieza (un 403/422 según la pieza sería un oráculo).
  DISPUTES_DISCONTINUED: 'DISPUTES_DISCONTINUED',

  // ── MODO del tipo de cambio (v1.63/v1.63.1 · API_CONTRACT §M2-F · ARCHITECTURE §4.43) ──
  // Las DOS mitades del invariante I-FX4 («no existe manual sin número»), disparadas por la MISMA
  // regla cruzada en las DOS puertas que escriben la tasa:
  //  · `PUT /admin/fx/mode {mode:"manual"}` SIN tasa manual guardada — no hay número al que volver.
  //    `details: { savedManualRate: null }`. **El modo NO cambia.** 422.
  FX_MANUAL_RATE_MISSING: 'FX_MANUAL_RATE_MISSING',
  //  · `PUT /admin/settings {"fxManualOverrideRate": null}` con el modo RESUELTO en `manual` —
  //    borrarlo dejaría «manual sin número», que caería al fallback duro de 18 por la puerta de
  //    atrás. **Sin escritura parcial.** 422.
  FX_MANUAL_RATE_REQUIRED: 'FX_MANUAL_RATE_REQUIRED',
  // v1.63.1 (hallazgo de seguridad) — `PUT /admin/fx/mode {mode:"auto"}` con
  // `automatic.status === "missing"` y SIN `acknowledgeNoAutomaticRate: true`. Es el ÚNICO caso en
  // que el resultado del interruptor lo elige una CONSTANTE ESCONDIDA (el fallback de 18): sin fila
  // de Banxico, un clic lleva de 19.0 a 18 — ~5% instantáneo sobre todo el catálogo, en los DOS
  // sentidos. `details: { currentRate, fallbackRate: 18 }`. **El modo NO cambia.** 422.
  // ⛔ NO se pide con `stale`: ahí hay un número real que el humano puede ver y juzgar.
  FX_NO_AUTOMATIC_RATE: 'FX_NO_AUTOMATIC_RATE',

  // ── DIAL DE TRASLACIÓN DEL IVA (v1.64/v1.74 · API_CONTRACT §M10-IVA.2/§M10-IVA.9 · ARCH §4.55) ──
  // Los DOS códigos del ACUSE de `PUT /admin/settings/iva-transfer`, que es la **única** puerta del
  // dial `iva_transfer_pct`. ⛔ Ninguno de los dos aparece jamás en superficie de cliente: el dial
  // viaja solo en `/admin/*` (criterio 209).
  //  · El `PUT` **cambia el valor** y viene SIN `acknowledgement` (o sin alguno de sus dos campos).
  //    El criterio 188 exige que el costo en PESOS se haya mostrado antes de guardar, y *una norma
  //    que solo vive en la UI no se puede poner roja desde el servidor*. **La fila NO se escribe.** 422.
  IVA_TRANSFER_ACK_REQUIRED: 'IVA_TRANSFER_ACK_REQUIRED',
  //  · El `previewedNetDeltaCents` del acuse NO coincide con el que el servidor recalcula para ese
  //    `samplePriceCents` y ese `ivaTransferPct` ⇒ el dueño está confirmando una cifra que ya no es
  //    la suya. `details: { expectedNetDeltaCents }`. **Sin escritura parcial.** 409.
  IVA_TRANSFER_ACK_STALE: 'IVA_TRANSFER_ACK_STALE',

  // Sellado / producto cerrado (v1.23-sealed-sales) — endpoints FEATURE-FLAGGED de §2-S.
  // El dial que gobierna el endpoint (`sealed_value_trend` / `sealed_restock_alerts`) está en `off`.
  // Se sirve como 404 (el recurso no existe públicamente hasta encender el flag). API_CONTRACT §2-S.
  FEATURE_DISABLED: 'FEATURE_DISABLED',

  // ⭐⭐ v1.69 (P-78, API_CONTRACT §M6-K.2.2/K.2.4) — **500, y es el código del FALLO CERRADO.**
  // La bitácora de `user.kyc.reveal_ine` NO pudo escribirse ⇒ **los enlaces firmados se descartan y
  // el cuerpo no sale**. Una URL prefirmada que nadie recibió no es una fuga; una mirada a una
  // identidad que no dejó fila SÍ es un agujero en la promesa de «queda constancia de quién miró».
  // ⛔ Es 500 y no 422 a propósito (doctrina de `BusinessException.internal`): el actor no hizo nada
  // mal y **no hay nada que pueda corregir** — si dispara, se arregla la BD, no la petición.
  AUDIT_WRITE_FAILED: 'AUDIT_WRITE_FAILED',

  // ── COLOCACIÓN EN BÓVEDA (v1.79/v1.79.1/v1.79.3 · API_CONTRACT §0 y §M4-VAULT.5/.10) ──────────
  // 422 — `POST /admin/vault-placements/:id/confirm`: el cajón no sirve. `details.reason`:
  // `not_found | inactive | not_customer_custody | not_customer_drawer` (+ `customerDrawers`) |
  // `location_required` (+ `pickedCount`, v1.79.3). Se valida ANTES de reclamar ⇒ no escribió nada.
  LOCATION_NOT_AVAILABLE: 'LOCATION_NOT_AVAILABLE',
  // 409 — la colocación ya no está `pending` (los cuatro verbos). `details`: `{status:'placed',
  // location:{id,label,zone}}` | `{status:'cancelled', cancelReason}`. Un helper, ⛔ cuatro copias.
  PLACEMENT_NOT_PENDING: 'PLACEMENT_NOT_PENDING',
  // 409 — `confirm` sobre una colocación `pending` sin «preparado». `details: { preparation }`.
  PLACEMENT_NOT_PREPARED: 'PLACEMENT_NOT_PREPARED',
  // 409 — `PATCH …/prep-items/:id` con el pedido ya preparado. `details: { preparedAt }`.
  PREPARATION_CLOSED: 'PREPARATION_CLOSED',
  // 409 — `POST …/prepared` con ≥1 carta colocable sin marcar. `details: { pendingCount }`.
  PREPARATION_INCOMPLETE: 'PREPARATION_INCOMPLETE',
  // 409 — `PATCH …/prep-items/:id` a `picked|missing` sobre una carta bloqueada. `details: { reason }`.
  PREP_ITEM_BLOCKED: 'PREP_ITEM_BLOCKED',

  // ── DECKS-META (Fase 1, API_CONTRACT §13 / DECKS_META_ARCH.md §7) ─────────────────────────────
  // 404 — `GET /decks-meta/:slug` con un slug que no corresponde a ningún deck publicado.
  DECK_NOT_FOUND: 'DECK_NOT_FOUND',
  // 409 — `POST /admin/jobs/decks-meta-refresh` con una corrida de OTRO tipo (ensayo vs publicación) en curso;
  // `details {runningJobId, runningDryRun}` (API_CONTRACT_DECKS_META §1).
  REFRESH_BUSY: 'REFRESH_BUSY',
  // 422 — `POST /decks-meta/paste` con texto vacío o sin NINGUNA línea de carta válida (el parser no
  // pudo extraer una sola línea). Distinto de VALIDATION_ERROR (forma del body): el body es válido,
  // pero su contenido no es una lista parseable. API_CONTRACT §13.
  DECK_LIST_UNPARSEABLE: 'DECK_LIST_UNPARSEABLE',

  // ── §M4-SHIP (v1.80…v1.80.6 · API_CONTRACT §0) — «Pedidos por preparar», cubeta ENVÍO, el libro de
  // reembolsos, el apartado «Por reponer», la cubeta SPEI y el reembolso total de bóveda ────────────
  // 409 — un verbo de preparación de envío sobre un envío que NO está `picking`. `details: { status }`.
  SHIPMENT_NOT_IN_PREPARATION: 'SHIPMENT_NOT_IN_PREPARATION',
  // 409 — guía (`tracking` / `→guia`) sobre un envío `picking` sin «preparado». `details: { preparation }`.
  SHIPMENT_NOT_PREPARED: 'SHIPMENT_NOT_PREPARED',
  // 404 — §BOVEDA-LAK 4.5: cancelar un retiro inexistente o AJENO (sin revelar cuál).
  SHIPMENT_NOT_FOUND: 'SHIPMENT_NOT_FOUND',
  // 409 — §BOVEDA-LAK 4.5: cancelar un retiro que no es `pickup_lak` o cuyo estado ya no lo permite.
  SHIPMENT_NOT_CANCELABLE: 'SHIPMENT_NOT_CANCELABLE',
  // 409 — §RETIRO-PAGO §1: reanudar el cobro de algo que no es un retiro con envío `solicitado`. `details: { status }`.
  SHIPMENT_NOT_PAYABLE: 'SHIPMENT_NOT_PAYABLE',
  // 409 — §PERSONA: «Entregado en persona» sobre un envío con guía o compra de guía en curso.
  SHIPMENT_HAS_LABEL: 'SHIPMENT_HAS_LABEL',
  // 409 — cambiar la marca de una carta de envío que YA se reembolsó. `details: { refundId }`.
  PREP_ITEM_REFUNDED: 'PREP_ITEM_REFUNDED',
  // 409 💰 — el importe confirmado (`expectedRefundCents` / `expected*`) no es el vigente. `details: { refundCents }`.
  REFUND_PREVIEW_STALE: 'REFUND_PREVIEW_STALE',
  // 409 💰 — una carta faltante no se puede reembolsar por esta vía. `details: { lines: [{ shipmentItemId, reason }] }`.
  REFUND_NOT_AVAILABLE: 'REFUND_NOT_AVAILABLE',
  // 409 💰 — v1.82 (§PNL.2/§PNL.3): una carta YA ENTREGADA no se puede reembolsar (directo) ni devolver por SPEI
  // (retiro) por la vía pedida. `details: { reason, refundId?, manualRefundId? }`. Cero escrituras, cero Stripe.
  ITEM_REFUND_NOT_AVAILABLE: 'ITEM_REFUND_NOT_AVAILABLE',
  // 403 💰 — el operador superaría su tope de 24 h. `details: { capCents, usedCents, requestedCents }`.
  MONEY_OUT_LIMIT_EXCEEDED: 'MONEY_OUT_LIMIT_EXCEEDED',
  // 409 — `PATCH …/status {to:'cancelado'}` sobre un envío pagado (o `solicitado` ya cobrado). `details: { status }`.
  PAID_SHIPMENT_NOT_CANCELLABLE: 'PAID_SHIPMENT_NOT_CANCELLABLE',
  // 409 💰 — `retry` sobre una fila que no está `requested`. `details: { status }`.
  REFUND_NOT_RETRYABLE: 'REFUND_NOT_RETRYABLE',
  // 409 — cambiar la marca de una carta que ya abrió un caso «Por reponer». `details: { caseId, status }`.
  PREP_ITEM_IN_REPLACEMENT: 'PREP_ITEM_IN_REPLACEMENT',
  // 409 — guía de un retiro con casos `open`. `details: { caseIds }`.
  SHIPMENT_HAS_OPEN_REPLACEMENTS: 'SHIPMENT_HAS_OPEN_REPLACEMENTS',
  // 409 — verbo de resolución sobre un caso ya resuelto. `details: { status, resolvedAt }`.
  CASE_NOT_OPEN: 'CASE_NOT_OPEN',
  // 422 — la pieza propuesta no sirve para reponer. `details: { reason, mismatch? }`.
  REPLACEMENT_NOT_ELIGIBLE: 'REPLACEMENT_NOT_ELIGIBLE',
  // 409 💰 — el reembolso de un caso no está disponible. `details: { reason: 'no_origin_order' | 'legacy_convention' }`.
  CASE_REFUND_NOT_AVAILABLE: 'CASE_REFUND_NOT_AVAILABLE',
  // 409 — reponer/reembolsar/pasar a SPEI un caso cuya orden de origen ya no está `settled`. `details: { originStatus }`.
  CASE_ORIGIN_NOT_SETTLED: 'CASE_ORIGIN_NOT_SETTLED',
  // 409 — anular un caso cuya orden de origen SIGUE `settled`. `details: { originStatus }`.
  CASE_NOT_VOIDABLE: 'CASE_NOT_VOIDABLE',
  // 422 💰 — el monto capturado supera 2×R sin `confirmAboveReference:true`. `details: { referenceCents, confirmAboveCents, limitCents }`.
  CASE_REFUND_CONFIRMATION_REQUIRED: 'CASE_REFUND_CONFIRMATION_REQUIRED',
  // 422 💰 — el monto capturado supera k×R (dial). `details: { referenceCents, limitCents }`.
  CASE_REFUND_ABOVE_LIMIT: 'CASE_REFUND_ABOVE_LIMIT',
  // 409 💰 — verbo de la cubeta SPEI sobre una fila que no está `pending`. `details: { status }`.
  MANUAL_REFUND_NOT_PENDING: 'MANUAL_REFUND_NOT_PENDING',
  // 422 — `reveal-clabe` / `paid` sin CLABE registrada.
  CLABE_NOT_ON_FILE: 'CLABE_NOT_ON_FILE',
  // 409 💰 — `to-manual` sobre una fila que no es `case_refund` `failed`. `details: { kind } | { status }`.
  REFUND_NOT_CONVERTIBLE: 'REFUND_NOT_CONVERTIBLE',
  // 409 — `prepared` con líneas bloqueadas cuya orden de origen sigue `settled`. `details: { lines }`.
  PREPARATION_HAS_BLOCKED_LINES: 'PREPARATION_HAS_BLOCKED_LINES',
  // 409 💰 — preparar/guía/enviado de un DIRECTO cuya orden ya no está `settled`. `details: { orderStatus }`.
  ORDER_NOT_SETTLED: 'ORDER_NOT_SETTLED',
  // 409 💰 — `paid` con un `revealToken` que ya no corresponde a la CLABE vigente. `details: { clabeUpdatedAt }`.
  CLABE_CHANGED_SINCE_REVEAL: 'CLABE_CHANGED_SINCE_REVEAL',
  // 422 💰 — `paid` sin la confirmación reforzada que el estado exige. `details: { required, clabeUpdatedAt?, originStatus? }`.
  MANUAL_REFUND_CONFIRMATION_REQUIRED: 'MANUAL_REFUND_CONFIRMATION_REQUIRED',
  // 409 💰 — `retry` mientras otro intento de esa fila habla con Stripe. `details: { attemptStartedAt }`.
  REFUND_ATTEMPT_IN_PROGRESS: 'REFUND_ATTEMPT_IN_PROGRESS',
  // 409 💰 — `reissue` sobre una fila que no está `cancelled` o que ya tiene re-emisión viva.
  MANUAL_REFUND_NOT_CANCELLED: 'MANUAL_REFUND_NOT_CANCELLED',
  // 409 💰 — M3 total (tx1) sobre una orden `vault` con una carta en un retiro preparado o en `guia`. `details: { items }`.
  VAULT_PIECE_IN_PACKED_WITHDRAWAL: 'VAULT_PIECE_IN_PACKED_WITHDRAWAL',
  // 409 💰 — retiro: una línea `picked` disponible cuya compra de origen se está devolviendo. `details: { items }`.
  WITHDRAWAL_LINE_ORIGIN_REFUNDED: 'WITHDRAWAL_LINE_ORIGIN_REFUNDED',
  // 422 💰 — `POST /shipments` con una pieza cuya compra de origen se está devolviendo (`classifyItems`).
  ITEM_ORIGIN_REFUNDED: 'ITEM_ORIGIN_REFUNDED',
  // 422 💰 — M3 total con cartas ya en manos del cliente sin `confirmPiecesWithCustomer:true`. `details: { required, items }`.
  REFUND_CONFIRMATION_REQUIRED: 'REFUND_CONFIRMATION_REQUIRED',
  // 409 💰 v1.80.8.6 (§M4-SHIP.18.12 (4)/(6)) — motivo «tras envío» sobre una orden que NO salió: M3 con
  // `shippedReason` sin envío `enviado|entregado`, o `shipped-refund-reason` con `fullRefundAfterShipment=false`.
  // `details: { afterShipment: false }`. No escribió nada.
  SHIPPED_REFUND_REASON_NOT_APPLICABLE: 'SHIPPED_REFUND_REASON_NOT_APPLICABLE',
  // 409 💰 v1.80.8.6 (§M4-SHIP.18.12 (6)) — `shipped-refund-reason` con un motivo DISTINTO del ya registrado (el
  // mismo ⇒ `200 already_recorded`). `details: { reason }` (A-2, v1.80.8.7: ⛔ sin `recordedBy`). No escribió nada.
  SHIPPED_REFUND_REASON_ALREADY_SET: 'SHIPPED_REFUND_REASON_ALREADY_SET',
  // Envíos con Skydropx (§M4-SHIP.19.4 (5), §19.19.3 matriz). Los lanza `shipping-provider/`.
  // 502 — respuesta no transitoria ni rechazo de negocio (`403`, `404`, segundo `401`, redirección, cuerpo
  // ilegible). `details: { provider, op, status, reason? }` (`reason:'edge_blocked'` = borde, §19.19.3 (0)).
  SHIPPING_PROVIDER_ERROR: 'SHIPPING_PROVIDER_ERROR',
  // 503 — transitorio (red, timeout, `5xx` tras reintentos, `429` tras 3 esperas). `details: { provider, op }`.
  SHIPPING_PROVIDER_BUSY: 'SHIPPING_PROVIDER_BUSY',
  // 422 — el proveedor rechazó (`400`/`422`). `details: { provider, op, providerCode?, providerMessage? }`.
  SHIPPING_PROVIDER_REJECTED: 'SHIPPING_PROVIDER_REJECTED',
  // 409 — falta configuración: `details: { missing: ['env' | 'allow_spend' | 'insurance_tier' | …] }`.
  SHIPPING_PROVIDER_NOT_CONFIGURED: 'SHIPPING_PROVIDER_NOT_CONFIGURED',
  // ⭐ v1.81 fase C (M-64, §M4-SHIP.19.5 / .19.20.1) — la dirección.
  // ⭐ v1.80.12.5 (§M4-SHIP.19.25.1): `NEIGHBORHOOD_NOT_IN_POSTAL_CODE` RETIRADO (ningún emisor; la colonia escrita a
  // mano se acepta). `POSTAL_CODE_UNKNOWN` queda SOLO como el `404` de `GET /geo/postal-codes/:cp` (ningún verbo de
  // escritura lo emite). `details: { postalCode }`.
  POSTAL_CODE_UNKNOWN: 'POSTAL_CODE_UNKNOWN',
  // 422 — §BOVEDA-DIRECCION: comprar a bóveda sin ninguna dirección MX en la libreta. `details: { field: 'address' }`.
  ADDRESS_REQUIRED: 'ADDRESS_REQUIRED',
  // 422 — retiro (y compra a bóveda, §BOVEDA-DIRECCION) con una dirección de la libreta `complete=false`. `details: { addressId, missing }`.
  ADDRESS_INCOMPLETE: 'ADDRESS_INCOMPLETE',
  // 409 — corregir la dirección (u otro verbo de guía) de un envío que ya tiene guía. `details: { labelSource }`.
  SHIPMENT_ALREADY_LABELED: 'SHIPMENT_ALREADY_LABELED',
  // ⭐💰 409 — v1.80.12.3 (§M4-SHIP.19.23.3, D2a): hay un reclamo de compra vivo (`labelProcessingSince ≠ null`, sin
  // `labelSource`: la compra salió o está saliendo a Skydropx). Sin `details`. Catálogo del contrato: `API_CONTRACT.md:7259`.
  LABEL_IN_PROGRESS: 'LABEL_IN_PROGRESS',
  // ⭐💰 Skydropx D2b/D2c (§M4-SHIP.19.6–.8, §19.18.4, §19.29.4; catálogo §0 del contrato). Los emite `shipments/`.
  // 422 — la dirección del envío no se puede comprar: `details: { missing: ShipmentAddressMissingField[] }` (§19.22.2).
  SHIPMENT_ADDRESS_INCOMPLETE: 'SHIPMENT_ADDRESS_INCOMPLETE',
  // 422 — `rateId` no está en la cotización indicada.
  RATE_NOT_IN_QUOTE: 'RATE_NOT_IN_QUOTE',
  // 409 — §ENV3: el `shippingQuoteId` caducó, no es válido o ya no corresponde al CP/carrito: `details: { newQuote: ShippingQuoteDTO }`.
  SHIPPING_QUOTE_STALE: 'SHIPPING_QUOTE_STALE',
  // 503 — §ENV3: ni Skydropx ni la tabla de respaldo pueden cotizar este envío (tabla vacía). Nunca se cobra un precio inventado.
  SHIPPING_QUOTE_UNAVAILABLE: 'SHIPPING_QUOTE_UNAVAILABLE',
  // 409 — cotización vencida o de otra dirección: `details: { quote: ShipmentQuoteDTO, reason: 'expired'|'address_changed' }`.
  QUOTE_EXPIRED: 'QUOTE_EXPIRED',
  // 409 — las cifras que vio el operador ya no son las de la tarifa: `details: { priceCents, marginCents }`.
  LABEL_PREVIEW_STALE: 'LABEL_PREVIEW_STALE',
  // 422 — falta confirmar margen negativo / entrega en sucursal: `details: { required, marginCents? }`.
  LABEL_CONFIRMATION_REQUIRED: 'LABEL_CONFIRMATION_REQUIRED',
  // 409 — saldo de Skydropx insuficiente: `details: { requiredCents }` (⛔ sin el saldo, T.11).
  SHIPPING_INSUFFICIENT_BALANCE: 'SHIPPING_INSUFFICIENT_BALANCE',
  // 404 — sin etiqueta que servir: `details: { labelSource? }`.
  LABEL_NOT_AVAILABLE: 'LABEL_NOT_AVAILABLE',
  // 409 — la guía no se puede cancelar: `details: { reason: 'not_provider'|'already_picked_up'|'status', carrierStatus? }`.
  LABEL_NOT_CANCELLABLE: 'LABEL_NOT_CANCELLABLE',
  // 409 — `label/release` no aplica: `details: { reason, retryAfterSeconds?, otherShipmentId? }` (§19.18.4, §19.26.3).
  LABEL_NOT_RELEASABLE: 'LABEL_NOT_RELEASABLE',
  // 403 💰 — TG-1/TG-2 (§19.29.4): `details: { limit: 'daily_spend'|'reissue' }` (⛔ sin cifras).
  LABEL_PURCHASE_LIMIT: 'LABEL_PURCHASE_LIMIT',
  // 🔒💰 D2g (§M4-SHIP.19.30.2 (1), C-21 (a)): un no dueño intentó MOVER un dial del dueño (`OWNER_ONLY_SETTING_KEYS`).
  // 403 — `details: { keys: string[] }` (nombres del DTO, camelCase, ordenados). Nada se escribe.
  OWNER_ONLY_SETTING: 'OWNER_ONLY_SETTING',
  // 🔒 D2g (§M4-SHIP.19.30.2 (2), C-21 (b)): restablecer/bloquear/borrar la cuenta del dueño desde otra cuenta. 403 sin `details`.
  OWNER_ACCOUNT_PROTECTED: 'OWNER_ACCOUNT_PROTECTED',

  // ===== v1.86⟨accesorios⟩ (§AC.13) — los 15 de la tabla, de una vez (streams A y B los comparten; añadidos por (A)) =====
  ACCESSORY_NOT_FOUND: 'ACCESSORY_NOT_FOUND', // 404 ficha pública (inexistente o inactivo, sin distinguir)
  ACCESSORY_UNAVAILABLE: 'ACCESSORY_UNAVAILABLE', // 409 sesión `{accessoryId, reason}`
  ACCESSORY_INSUFFICIENT_STOCK: 'ACCESSORY_INSUFFICIENT_STOCK', // 409 sesión `{accessoryId, availableQty}`
  ACCESSORIES_REQUIRE_DIRECT_SHIP: 'ACCESSORIES_REQUIRE_DIRECT_SHIP', // 422 checkout con cuenta
  ENERGY_BUNDLE_INVALID: 'ENERGY_BUNDLE_INVALID', // 422 sesión `{deckSlug, reason}`
  ACCESSORY_NOT_ACTIVATABLE: 'ACCESSORY_NOT_ACTIVATABLE', // 422 activar `{missing}`
  ENERGY_TYPE_TAKEN: 'ENERGY_TYPE_TAKEN', // 409 activar `{accessoryId}`
  ACCESSORY_ACTIVE: 'ACCESSORY_ACTIVE', // 409 cambiar la categoría energía↔otra de uno activo
  ACCESSORY_HAS_SALES: 'ACCESSORY_HAS_SALES', // 409 borrar
  FORBIDDEN_FIELD: 'FORBIDDEN_FIELD', // 403 operador con campo ★ `{fields}`
  STOCK_CONFLICT: 'STOCK_CONFLICT', // 409 ajuste `{stockQty}`
  STOCK_BELOW_RESERVED: 'STOCK_BELOW_RESERVED', // 409 ajuste `{reservedQty}`
  PHOTO_INVALID: 'PHOTO_INVALID', // 422 foto `{reason}`
  ACCESSORY_REFUND_EXCEEDS: 'ACCESSORY_REFUND_EXCEEDS', // 409 entregado por unidad `{refundableQty}`
  BUNDLE_REFUND_REQUIRES_DECK: 'BUNDLE_REFUND_REQUIRES_DECK', // 409 paquete sin su deck reembolsado
  // §BOVEDA-WA-ACC (docs/API_CONTRACT_BOVEDA_WA_ACC.md §2.6/§2.7)
  ACCESSORY_CUSTODY_INSUFFICIENT: 'ACCESSORY_CUSTODY_INSUFFICIENT', // 409 retiro `{accessoryId, available}`
  BUNDLE_PARTIALLY_WITHDRAWN: 'BUNDLE_PARTIALLY_WITHDRAWN', // 409 reembolso de un paquete con algún componente ya retirado
  BUNDLE_PARTIAL_MISSING: 'BUNDLE_PARTIAL_MISSING', // 409 preparar un paquete con faltante parcial de sus componentes (todo o nada, P-AC-3)
  VAULT_ACCESSORY_PENDING: 'VAULT_ACCESSORY_PENDING', // 409 dar por preparado un retiro con accesorios sin palomear `{pendingAccessoryCount}` (BWA-23)
  ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL: 'ACCESSORY_UNITS_IN_OPEN_WITHDRAWAL', // 409 refund-delivered de unidades que están en un retiro aún no enviado `{shipmentId}`; la vía es marcarlas `missing` (§2.6b, BWA-28)
  REFUND_ALREADY_COVERED: 'REFUND_ALREADY_COVERED', // 409 refund-missing sobre una línea `closed`: el reembolso total ya devolvió ese monto (§2.6d, BWA-37)
  MISSING_REFUND_LOCKED: 'MISSING_REFUND_LOCKED', // 409 marcar/desmarcar/cambiar `missingQty` de una línea con fila de reembolso de faltante VIVA `{lineId}` (§2.6i, BWA-59)
  REFUND_NOT_OFFERED: 'REFUND_NOT_OFFERED', // 409 refund-missing sin faltante ofrecido (`refundState≠offered`) (§2.6, BWA-27)

  // ── rev v1.87⟨wishlist⟩ (API_CONTRACT §WSH.4 / §WSH.6) ─────────────────────────────────────────────────────────────
  // 409 — `POST /wishlist` con la misma (carta, acabado) ya deseada (criterio 804). `details: { wishlistItemId, maxPct }`.
  WISHLIST_DUPLICATE: 'WISHLIST_DUPLICATE',
  // 422 — el tope por cuenta (dial `wishlist_max_per_account`, criterio 803). `details: { limit, count }`.
  WISHLIST_LIMIT_REACHED: 'WISHLIST_LIMIT_REACHED',
  // 404 — `POST /wishlist/mail-actions`: token que no cuadra o `id` inexistente (⛔ no distingue cuál). Sin `details`.
  WISHLIST_LINK_INVALID: 'WISHLIST_LINK_INVALID',

  // ── v1.93⟨cardshow⟩ (API_CONTRACT §CARDSHOW) — landing del Card Show ──────────────────────────────────────────────
  // 413 — cuerpo del POST de la landing > 4 KB (§CARDSHOW.11.v). Sin `details`.
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  // 400 — token de formulario caducado (> 2 h desde `iat`, §CARDSHOW.5). El front pide otro y reintenta una vez.
  FORM_EXPIRED: 'FORM_EXPIRED',
  // 410 — token de enlace (confirmar/cancelar/baja) YA usado (§CARDSHOW.6). ⛔ No distingue de inexistente.
  LINK_ALREADY_USED: 'LINK_ALREADY_USED',
  // 400 — token de enlace inválido / alterado / de otro propósito / id de otra fila (§CARDSHOW.6). Sin `details`.
  LINK_INVALID: 'LINK_INVALID',
  // ── §CARDSHOW-MOSTRADOR (DECISIONES.md) — mostrador de check-in ──
  // 401 — enlace del mostrador ausente / incorrecto / vencido / revocado (MISMO cuerpo para todos). Sin `details`.
  MOSTRADOR_LINK_INVALID: 'MOSTRADOR_LINK_INVALID',
  // 403 — autorregistro por QR con el «Modo Card Show» apagado o vencido. Sin `details`.
  REGISTRO_CERRADO: 'REGISTRO_CERRADO',
  // 409 — la preinscripción está `cancelled` y no se puede marcar «Llegó».
  SIGNUP_CANCELLED: 'SIGNUP_CANCELLED',
  // 409 — cupo del torneo Pokémon del día lleno (alta o «Llegó» de pending/waitlist). Sin waitlist en el mostrador.
  CUPO_LLENO: 'CUPO_LLENO',
  // 409 — ya existe una inscripción viva igual; `details.existing` = misma forma que un item de search.
  DUPLICATE: 'DUPLICATE',

  // ── v1.112⟨meta-prueba⟩ (API_CONTRACT §0, §MKT.H.12) ─────────────────────────────────────────────────────────────────
  // 409 — `POST /admin/measurement/meta-test-event`: `META_PIXEL_ID` o `META_CAPI_TOKEN` falta o no tiene forma (§MKT.H.1).
  // `details: { reason: 'missing_config' | 'invalid_config' }`; ⛔ sin valores ni el nombre de cuál. No sale nada a Meta.
  MEASUREMENT_META_NOT_CONFIGURED: 'MEASUREMENT_META_NOT_CONFIGURED',

  // §PROV F1 (API_CONTRACT_PROVEEDORES.md §7): portal de proveedores.
  FORBIDDEN_ROLE: 'FORBIDDEN_ROLE',
  SUPPLIER_SUSPENDED: 'SUPPLIER_SUSPENDED',
  INVITE_INVALID: 'INVITE_INVALID',
  INVITE_EXPIRED: 'INVITE_EXPIRED',
  WEAK_PASSWORD: 'WEAK_PASSWORD',
  CARD_NOT_FOUND: 'CARD_NOT_FOUND',
  ABOVE_MARKET_CAP: 'ABOVE_MARKET_CAP',
  ABOVE_CHECKED_CAP: 'ABOVE_CHECKED_CAP',
  NO_CHECKED_PRICE: 'NO_CHECKED_PRICE',
  SUPPLY_PRICE_CHANGED: 'SUPPLY_PRICE_CHANGED',
  FIXED_PRICE_REQUIRED: 'FIXED_PRICE_REQUIRED',
  NO_MARKET: 'NO_MARKET',
  QTY_BELOW_RESERVED: 'QTY_BELOW_RESERVED',
  REQUEST_NOT_OPEN: 'REQUEST_NOT_OPEN',
  REQUEST_EXPIRED: 'REQUEST_EXPIRED',
  ALREADY_OFFERED: 'ALREADY_OFFERED',
  QTY_EXCEEDS_OPEN: 'QTY_EXCEEDS_OPEN',
  CONDITION_BELOW_MIN: 'CONDITION_BELOW_MIN',
  COUNTER_NOT_ENABLED: 'COUNTER_NOT_ENABLED',
  COVERED: 'COVERED',
  ALREADY_PUBLISHED: 'ALREADY_PUBLISHED', // §PROV-F4: la sugerida ya se publicó
  ALREADY_COVERED: 'ALREADY_COVERED', // §PROV-F4.6b: ya hay una solicitud abierta de esa carta/acabado
  MARKET_UNAVAILABLE: 'MARKET_UNAVAILABLE', // §PROV-F4 (F4-5): 503 reintentable; el mercado de una solicitud nacida en carrera no se precargó tras 5 intentos
  QUARANTINED: 'QUARANTINED', // §PROV-F4.6b: sin mercado o salto de mercado > 30 %
  BUDGET_EXCEEDED: 'BUDGET_EXCEEDED', // §PROV-F4.6b: el cupo abierto a la vez no alcanza
  IDEMPOTENCY_KEY_REUSED: 'IDEMPOTENCY_KEY_REUSED', // §PROV-F4.6b: misma Idempotency-Key con otro cuerpo
  PURCHASE_EXPIRED: 'PURCHASE_EXPIRED',
  UNITS_EXCEED_QTY: 'UNITS_EXCEED_QTY',
  UNITS_MISMATCH: 'UNITS_MISMATCH',
  ADJUST_REQUIRED: 'ADJUST_REQUIRED',
  OK_NOT_NM: 'OK_NOT_NM',
  ALREADY_PAID_DIFFERENT: 'ALREADY_PAID_DIFFERENT',
  NOTHING_TO_PAY: 'NOTHING_TO_PAY',
  INVALID_STATE: 'INVALID_STATE',
  // §ALTA-LIGA-2: la carta ya tiene un producto/candidata REAL del mismo tipo de sello; se ata con `attach` (409).
  USE_EXISTING: 'USE_EXISTING',
  // §ALTA-LIGA-2: el alta chocó con una fusión en curso y no obtuvo el candado en 3 s ×2 (409, `Retry-After: 2`, reintentable; nunca 500).
  VERSION_BUSY: 'VERSION_BUSY',
  // §FICHA-CLIENTE (contrato §1b): el cliente ya tiene 200 notas internas vivas (409).
  NOTE_LIMIT: 'NOTE_LIMIT',

  // §BOVEDA-REMEDIAR (anexo BR): 409 el resultado real difiere de `confirmOutcome` (details { outcome, folio }); 409 línea no remediable
  // con el botón (pedido no liquidado/de bóveda, reembolsada, `double_charge`, identidad incompleta); 422 sin mercado y sin `costCents`;
  // 422 `costCents` fuera de 0…mercado. Emisor: `vault` (POST /admin/vaults/:userId/unassigned-lines/:orderItemId/remedy).
  REMEDY_OUTCOME_CHANGED: 'REMEDY_OUTCOME_CHANGED',
  REMEDY_NOT_ELIGIBLE: 'REMEDY_NOT_ELIGIBLE',
  COST_REQUIRED: 'COST_REQUIRED',
  COST_OUT_OF_RANGE: 'COST_OUT_OF_RANGE',

  // §PISO-COSTO F0b (API_CONTRACT_MOTOR_PRECIO): 422. Un alta de tipo `compra` sin `acquisitionCostCents` (0 explícito SÍ vale:
  // regalo/promo). Emisor: `inventory` (alta única, por lote y graduadas). details { field: 'acquisitionCostCents' }.
  ACQUISITION_COST_REQUIRED: 'ACQUISITION_COST_REQUIRED',
  // §PISO-COSTO F0b: 422. Convertir a inventario una línea de buylist SIN precio pactado/aprobado/cotizado: antes el costo caía a 0
  // en silencio. La línea no se convierte y conserva su estado. Emisor: `buylist` (convert-to-inventory). details { itemId }.
  BUYLIST_COST_MISSING: 'BUYLIST_COST_MISSING',
  // §PISO-COSTO F0b CB-1b: 422. Costo > 0 cuyo neto queda en 0 (`ivaCents ≥ costCents`) sin `explicitZero:true`; con `ivaCents > costCents` siempre.
  // Emisores: `inventory` (alta única/lote por línea, PATCH de costo). details { field: 'ivaCents' }.
  COST_NET_ZERO: 'COST_NET_ZERO',
  // §PISO-COSTO F1-F3 (freno por costo, API_CONTRACT_PISO_COSTO §4). Emisor: `pricing` (cost-floor admin).
  // 409: `release` sobre un SKU en estado normal (sin fila). details { skuKey }.
  COST_FLOOR_NOT_BLOCKED: 'COST_FLOOR_NOT_BLOCKED',
  // 422: `priceCents` fuera de [2500, cota del validador de precio manual]. details { min, max }.
  COST_FLOOR_PRICE_INVALID: 'COST_FLOOR_PRICE_INVALID',
  // 422: el precio liberado deja el neto por debajo del costo y no llegó `confirmLoss:true`. details { estLossPerPieceCents, netCents, avgCostNetCents }.
  COST_FLOOR_LOSS_UNCONFIRMED: 'COST_FLOOR_LOSS_UNCONFIRMED',
  // §CARDSHOW-EVENTOS entrega 1 (API_CONTRACT_CARDSHOW_EVENTOS §3.1; todos 409, panel `super_admin`).
  // CS_EVENT_LEGACY: el evento dic-2026 es de solo lectura. CS_EVENT_INCOMPLETE {missing[]}: fijar `announceAt` exige evento completo.
  // CS_EVENT_OVERLAP {eventId}: solo un evento vigente. CS_DAY_IN_USE {dates[]}: se quita un día con torneos o llegadas.
  // CS_ITEM_HAS_TICKETS: DELETE de un torneo con inscripciones (desactívalo). CS_CAPACITY_BELOW_SOLD {sold}. CS_TABLE_IN_USE {numbers[]}.
  CS_EVENT_LEGACY: 'CS_EVENT_LEGACY',
  CS_EVENT_INCOMPLETE: 'CS_EVENT_INCOMPLETE',
  CS_EVENT_OVERLAP: 'CS_EVENT_OVERLAP',
  CS_DAY_IN_USE: 'CS_DAY_IN_USE',
  CS_ITEM_HAS_TICKETS: 'CS_ITEM_HAS_TICKETS',
  CS_CAPACITY_BELOW_SOLD: 'CS_CAPACITY_BELOW_SOLD',
  CS_TABLE_IN_USE: 'CS_TABLE_IN_USE',
  // §CARDSHOW-BOLETOS E1. CS_EARLY_ABOVE_DAY (400) {field}: Early Bird > precio del día. CS_EVENT_HAS_PASSES (409): «Cuenta
  // para el Pase anual» solo cambia antes de anunciar.
  CS_EARLY_ABOVE_DAY: 'CS_EARLY_ABOVE_DAY',
  CS_EVENT_HAS_PASSES: 'CS_EVENT_HAS_PASSES',
  // §CARDSHOW-BOLETOS E2 `POST /card-show/orders`. 409: CS_NOT_ON_SALE · CS_DAY_CLOSED {dayId} · CS_SOLD_OUT {dayId?, left, pending} ·
  // CS_TOTAL_CHANGED {totalCents, tier?} · CS_TERMS_CHANGED {onCancel}. 400: CS_PAYER_MINOR · GUARDIAN_CONSENT_REQUIRED.
  CS_NOT_ON_SALE: 'CS_NOT_ON_SALE',
  CS_DAY_CLOSED: 'CS_DAY_CLOSED',
  CS_SOLD_OUT: 'CS_SOLD_OUT',
  CS_TOTAL_CHANGED: 'CS_TOTAL_CHANGED',
  CS_TERMS_CHANGED: 'CS_TERMS_CHANGED',
  // §12.1 a) (409 {max:5}, sin compra ni cobro): ese correo pasaría de 5 boletos (o 5 pases) con esta compra.
  CS_ACCOUNT_LIMIT: 'CS_ACCOUNT_LIMIT',
  // §12.4 (503 + `Retry-After: 5`, sin compra): demasiadas compras a la vez; el mismo `clientKey` reintenta.
  CS_BUSY: 'CS_BUSY',
  // §CARDSHOW-PUERTA §3 (E7). 409: CS_DOOR_CLOSED {method: 'card'|'cash'|null} · CS_PAYMENT_IN_PROGRESS (el cobro con tarjeta no
  // se pudo cancelar o ya se hizo: no se cobra efectivo) · CS_ORDER_CLOSED (compra vencida, cancelada o ya pagada).
  CS_DOOR_CLOSED: 'CS_DOOR_CLOSED',
  CS_PAYMENT_IN_PROGRESS: 'CS_PAYMENT_IN_PROGRESS',
  CS_ORDER_CLOSED: 'CS_ORDER_CLOSED',
  // §3.1 (400) {field:'note'}: el contado no cuadra y no hay nota.
  CS_CUT_NOTE_REQUIRED: 'CS_CUT_NOTE_REQUIRED',
  // §11.3 (409) {expectedCents}: lo esperado cambió desde que se vio en la pantalla; no nace el corte.
  CS_CUT_EXPECTED_CHANGED: 'CS_CUT_EXPECTED_CHANGED',
  // 409 (PATCH de evento y PUT de días): con ventas vivas no se retira el anuncio ni se cambia de año.
  CS_EVENT_HAS_SALES: 'CS_EVENT_HAS_SALES',
  CS_PAYER_MINOR: 'CS_PAYER_MINOR',
  GUARDIAN_CONSENT_REQUIRED: 'GUARDIAN_CONSENT_REQUIRED',
  // §REPORTES-A / API_CONTRACT_REPORTES §4 (gastos fijos; `super_admin`). NAME_TAKEN 409 (nombre repetido sin distinguir mayúsculas);
  // MONTH_LOCKED 422 (mes anterior a la última fila o al mes en curso); MONTH_TAKEN 409 (mismo mes, otro monto); AMOUNT_INVALID 422
  // (no entero o < 0); ARCHIVED 409 (cambiar el monto de un concepto archivado).
  FIXED_COST_NAME_TAKEN: 'FIXED_COST_NAME_TAKEN',
  FIXED_COST_MONTH_LOCKED: 'FIXED_COST_MONTH_LOCKED',
  FIXED_COST_MONTH_TAKEN: 'FIXED_COST_MONTH_TAKEN',
  FIXED_COST_AMOUNT_INVALID: 'FIXED_COST_AMOUNT_INVALID',
  FIXED_COST_ARCHIVED: 'FIXED_COST_ARCHIVED',
  // §FOTO (API_CONTRACT_FOTO): 429 PHOTO_DAILY_CAP `{scope,resetAt}` y PHOTO_RATE `{retryAfterSeconds}`; 503 RECOGNIZER_UNAVAILABLE (proveedor caído tras reintentos);
  // 409 IDEMPOTENCY_CONFLICT (mismo `batchKey`/`clientShotId`, cuerpo distinto); 400 COST_ABOVE_MARKET (costo > mercado sin `confirmAboveMarket`);
  // 422 PHOTO_MARKET_UNAVAILABLE (sin precio de mercado: el alta por foto no se crea, FT-7).
  PHOTO_DAILY_CAP: 'PHOTO_DAILY_CAP',
  PHOTO_RATE: 'PHOTO_RATE',
  RECOGNIZER_UNAVAILABLE: 'RECOGNIZER_UNAVAILABLE',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  COST_ABOVE_MARKET: 'COST_ABOVE_MARKET',
  PHOTO_MARKET_UNAVAILABLE: 'PHOTO_MARKET_UNAVAILABLE',
  // §ALTA-LOTE (API_CONTRACT_ALTA_LOTE AL-25): 422 `{index}` — la línea `index` del lote pide una ubicación que no existe.
  LOCATION_NOT_FOUND: 'LOCATION_NOT_FOUND',
  // §CREDITO-TIENDA (API_CONTRACT_CREDITO_TIENDA §6-§7). 409 PAYOUT_METHOD_MISMATCH {payoutMethod} · 409 PAYOUT_ALREADY_SETTLED ·
  // 422 STORE_CREDIT_UNAVAILABLE · 409 STORE_CREDIT_CHANGED {appliedCents, cardCents} · 422 STORE_CREDIT_NOT_COMBINABLE {with} ·
  // 422 STORE_CREDIT_INSUFFICIENT · 409 STORE_CREDIT_BALANCE_PRESENT {balanceCents, reservedCents}.
  PAYOUT_METHOD_MISMATCH: 'PAYOUT_METHOD_MISMATCH',
  PAYOUT_ALREADY_SETTLED: 'PAYOUT_ALREADY_SETTLED',
  STORE_CREDIT_UNAVAILABLE: 'STORE_CREDIT_UNAVAILABLE',
  STORE_CREDIT_CHANGED: 'STORE_CREDIT_CHANGED',
  STORE_CREDIT_NOT_COMBINABLE: 'STORE_CREDIT_NOT_COMBINABLE',
  STORE_CREDIT_INSUFFICIENT: 'STORE_CREDIT_INSUFFICIENT',
  STORE_CREDIT_BALANCE_PRESENT: 'STORE_CREDIT_BALANCE_PRESENT',
  // SC-1/SC-2/SC-4: método fijado al revelar la CLABE · abono a cuenta no activa · reversa de un abono ya gastado.
  PAYOUT_METHOD_LOCKED: 'PAYOUT_METHOD_LOCKED',
  STORE_CREDIT_ACCOUNT_NOT_ACTIVE: 'STORE_CREDIT_ACCOUNT_NOT_ACTIVE',
  STORE_CREDIT_ALREADY_SPENT: 'STORE_CREDIT_ALREADY_SPENT',
} as const;

export type ErrorCodeType = (typeof ErrorCode)[keyof typeof ErrorCode];
