# AMPLÍA `API_CONTRACT_PRECIO_EVIDENCIA.md` (PE-4, 5, 6, 8): evidencia ilegible y empate (EVM-S1/S2)

Arquitecto 2026-12-23; solo `backend/`; qa + seguridad-lead. Sin esquema, pantallas, textos ni ajustes. «Ilegible» = con `on`, leer la evidencia lanza; un fallo no se cachea. `P/` = `backend/src/modules/pricing/`.

## Reglas
- **PE-16 Compra** (`buylist.service.ts:1044-1063`, con `infoForProduct`): raw ilegible, o con evidencia y sin tipo de cambio (`:1057`) ⇒ igual que `buyAnchorUsdCents == null` (`:1055`): referencia `null`. Vale para cotizador, solicitud y mesa. La solicitud no llama a `settlePendingForVariant` (`:2987`) por esa línea.
- **PE-17 Venta** (`P/sale-decision.service.ts:228-250`): nunca `500`. Con fila `ListingPrice`: esa fila, como hoy. Sin fila (también la primera vez): `PriceReference` guardada con su retención; sin ella, `PRICE_PENDING`. El lote queda marcado `evidenceUnreadable` (nuevo).
- **PE-18 Escritor** (`P/price-evidence-writer.ts:41-43`, hoy escribe el market): lectura fallida y modo `on` ⇒ `0` (queda la referencia previa).
- **PE-19 Reprecio de propias** (`P/listing-price.service.ts:659-676,755`): si en un lote falla `loadBatch` (marca PE-17) o `frozenOwnKeys`, toda raw con fila, sin precio a mano ni override, la conserva. El resto se procesa. La corrida termina `failed`, `error='price_evidence_unreadable'` (nuevo); el `daily` se reintenta en el tic siguiente (`:1122`).
- **PE-20 Candado del set** (`P/price-ingest.service.ts:1317-1350`): no se salta. Usa `price_jump_factor` y solo retiene: abre o renueva con `noExpire`; con `openCase` falso no llama a `recordArbiterDecision` (no cierra ni libera).
- **PE-21 Señal** (un punto, nuevo): `logger.warn` con consumidor y nombre del error (sin mensaje ni datos personales), máx. 1 por consumidor/10 min/proceso, y `AuditLog` `pricing.evidence_alarm`, `entityId='unreadable:<día UTC>'`, 1 al día. No hace fallar la petición. Sin correo.
- **PE-22 Desempate** (`P/price-evidence.service.ts:962-975`). Entre productos no `variant` del mismo (carta, acabado) manda la fila: (1) `buyAnchorUsdCents`, `null` primero, luego menor; (2) `sospechosa` > `sin_verificar` > `sin_respaldo`; (3) `sellOwnAnchorUsdCents`, `null` primero, luego menor; (4) mid, igual; (5) market menor; (6) `cardProductId` menor. Además, sobre todas las filas del par: `frozen` si alguna es `sospechosa`; `frozenOwnKeys` la incluye si alguna es `sin_verificar` o sin ancla de venta. Nada depende del orden de lectura, tanda ni caché.
- **PE-23 Modo.** Con `off`/`shadow` todo como hoy, aun ilegible; sin señal.

## Aceptación (mutación = rojo; «romper» = tabla `PriceEvidence` ilegible, `on`)
- **A23** `quote` y `quote/batch` `200`, `precio_pendiente`, sin monto (con y sin `productId`); sin FX igual; la solicitud no crea `PendingPriceEntry`. Rojo: devolver la referencia en el `catch`.
- **A24** Catálogo, ficha y carrito `200`; con fila, mismo precio; sin fila, el de la referencia guardada. Rojo: lanzar o ignorar la fila.
- **A25** Falla `findUnique`: `on` ⇒ 0 escrituras; `off`/`shadow` escribe. Rojo: `return null`.
- **A26** Pieza `sin_verificar` con fila 27900 sigue en 27900 (hoy 14000), corrida `failed`; reparada, `ok`. También fallando solo una de las dos lecturas. Rojo: conjunto vacío en el `catch`.
- **A27** Un salto ≥ factor abre caso; uno vigente no se cierra ni caduca. Rojo: saltar el candado o cerrar.
- **A28** Cada consumidor de PE-16..20 deja `warn` y alarma; 100 peticiones seguidas ⇒ 1 `warn` por consumidor y 1 fila. Rojo: `catch` mudo o sin freno.
- **A29** Inserción permutada (con `null` y empate total), tandas 1, 2, 499, 500, 501, en frío y con caché ⇒ mismo resultado. Rojo: quitar un criterio de PE-22.
- **A30** Caché: antes de 30 s no relee; después sí (`CACHE_TTL_MS`). Rojo: sin caducidad.

## AUTO y qué no cambia
Disparan la petición, el `daily` y la ingesta existentes; se reintentan solos; lo dudoso no se paga ni se libera; nada manual; vale para cualquier set. No cambian: veredictos, PE-14, fórmula, graded, sellado, precio del dueño, contrato HTTP. Fuera: EVM-S3, censo de EVM-Q1 y fallo al leer el modo (`P/price-evidence.service.ts:203-204`).

## Preguntas al dueño (rige el valor por defecto)
1. Si la tienda no puede comprobar un precio de compra, ¿deja de ofrecer hasta que se arregle? **Sí** («precio pendiente»).
2. En ese caso, ¿sigue vendiendo con el último precio guardado? **Sí**.
3. ¿Quieres un correo cuando pase? **No** (queda en el registro).
