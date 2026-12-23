# AMPLÍA `API_CONTRACT_PRECIO_EVIDENCIA.md` (PE-4, 5, 6, 8): evidencia ilegible y empate (EVM-S1/S2)

Arquitecto 2026-12-23; solo `backend/`; qa + seguridad-lead. Sin esquema, pantallas, textos ni ajustes. «Ilegible» = con `on`, leer la evidencia lanza; un fallo no se cachea. `P/` = `backend/src/modules/pricing/`.

## Reglas
- **PE-16 Compra** (`buylist.service.ts:1044-1063`, con `infoForProduct`): raw ilegible, o con evidencia y sin tipo de cambio (`:1057`) ⇒ referencia `null` y **bounty apagado** (sin mercado se paga entero, `backend/src/common/money.ts:259`: perdería su tope). El precio de compra a mano (`:299`) sí se ofrece. Vale en cotizador, solicitud y mesa; la solicitud no llama a `settlePendingForVariant` (`:2987`) por esa línea. Legible: sin cambio.
- **PE-17 Venta** (`P/sale-decision.service.ts:228-250`): nunca `500`. Con fila **vigente** (`currentRowsFor`, `P/listing-price.service.ts:891`): esa fila. Sin ella (no hay, otra versión, o fórmula desactualizada `:893`): en vivo con la `PriceReference` guardada y su retención; sin referencia, `PRICE_PENDING`. El lote queda marcado `evidenceUnreadable` (nuevo). Residual: con `listado` nunca sale más barata; **con `alto` una `sin_respaldo` puede salir al mid, más barata** que su ancla.
- **PE-18 Escritor** (`P/price-evidence-writer.ts:41-43`): en el `catch`, relee el modo por el mismo `tx`: `on` ⇒ `0` (queda la previa); otro ⇒ `null`; si la relectura lanza (`tx` abortada, `25P02`), relanza el error original: nada se escribe en ningún modo, como hoy. Solo `warn` (pasar `warn` también en `catalog/card-product-resolver.service.ts:653`).
- **PE-19 Reprecio de propias** (`P/listing-price.service.ts:659-676,755`): si en un lote falla `loadBatch` (marca PE-17) o `frozenOwnKeys`, toda raw con fila, sin precio a mano ni override, la conserva. El resto se procesa. La corrida termina `failed`, `error='price_evidence_unreadable'` (nuevo). `dailyTick` (`:1122`) y `formulaTick` (`:1075`) no relanzan si la última corrida con ese error empezó hace < 60 min (≤ 24/día cada uno). Si además cambió la fórmula, rige «en vivo» de PE-17 hasta reparar.
- **PE-20 Candado del set** (`P/price-ingest.service.ts:1317-1350`): no se salta. Usa `price_jump_factor` y solo retiene: abre o renueva con `noExpire`; con `openCase` falso no llama a `recordArbiterDecision` (no cierra ni libera).
- **PE-21 Señal** (un punto, nuevo): `logger.warn` con consumidor y nombre del error (sin mensaje ni datos personales), máx. 1 por consumidor/10 min/proceso, y `AuditLog` `pricing.evidence_alarm`, `entityId='unreadable:<día UTC>'`, 1 al día. No hace fallar la petición. Sin correo.
- **PE-22 Desempate** (`P/price-evidence.service.ts:962-975`). Entre productos no `variant` del mismo (carta, acabado) manda la fila: (1) `buyAnchorUsdCents`, `null` primero, luego menor; (2) `sospechosa` > `sin_verificar` > `sin_respaldo`; (3) `sellOwnAnchorUsdCents`, `null` primero, luego menor; (4) mid, igual; (5) market menor (empate en 1-5 = filas idénticas en lo que se emite). Además, sobre todas las filas del par: `frozen` si alguna es `sospechosa`; `frozenOwnKeys` la incluye si alguna es `sin_verificar` o sin ancla de venta. Nada depende del orden de lectura, tanda ni caché.
- **PE-23 Modo.** Con `off`/`shadow` todo como hoy, aun ilegible; sin señal.

## Aceptación (mutación = rojo; «romper» = tabla `PriceEvidence` ilegible, `on`)
- **A23** `quote` y `quote/batch` `200` (con y sin `productId`; sin FX igual): sin precio a mano, `precio_pendiente` sin monto, también con bounty 60000; a mano 55000 ⇒ 55000 (con o sin bounty). La solicitud no congela 60000 ni crea `PendingPriceEntry`. Rojo: devolver la referencia o dejar el bounty.
- **A24** Catálogo, ficha y carrito `200`; con fila vigente, mismo precio; sin ella, el de la referencia guardada. Rojo: lanzar o ignorar la fila.
- **A25** (a) `findUnique` falla por error inyectado, `tx` sana: `on` ⇒ `0`; `off`/`shadow` ⇒ `null`. Rojo: `return null` siempre. (b) Tabla ilegible real: 0 referencias escritas en los tres modos (sin mutación exigida).
- **A26** Pieza `sin_verificar` con fila 27900 sigue en 27900 (hoy 14000), corrida `failed`; reparada, `ok`. También fallando solo una de las dos lecturas. A los 15 min el tic no relanza; a los 60 sí. Rojo: conjunto vacío en el `catch`, o sin freno.
- **A27** Un salto ≥ factor abre caso; uno vigente no se cierra ni caduca. Rojo: saltar el candado o cerrar.
- **A28** Cada consumidor de PE-16, 17, 19 y 20 deja `warn` y alarma (PE-18, solo `warn`); 100 peticiones seguidas ⇒ 1 `warn` por consumidor y 1 fila. Rojo: `catch` mudo o sin freno.
- **A29** Inserción permutada (con `null` y empate total), tandas 1, 2, 499, 500, 501, en frío y con caché ⇒ mismo resultado. Rojo: quitar uno de (1)-(5) o una de las dos «alguna».
- **A30** Caché: antes de 30 s no relee; después sí (`CACHE_TTL_MS`). Rojo: sin caducidad.

## AUTO y qué no cambia
Petición, `daily` e ingesta existentes, con reintento solo; nada manual; vale para cualquier set. No cambian: veredictos, PE-14, fórmula, graded, sellado, precio del dueño, contrato HTTP. Fuera: EVM-S3, censo de EVM-Q1, fallo al leer el modo (`P/price-evidence.service.ts:203-204`) y las filas `versions[]` de liga/patrón (`buylist.service.ts:1679,1725`: sin ancla ni PE-16; fila propia).

## Preguntas al dueño (rige el valor por defecto)
1. Si la tienda no puede comprobar un precio de compra, ¿deja de ofrecer hasta que se arregle? **Sí** («precio pendiente»; tu precio de compra a mano sí se ofrece, la recompensa se pausa).
2. En ese caso, ¿sigue vendiendo con el último precio guardado? **Sí**.
3. ¿Quieres un correo cuando pase? **No** (queda en el registro).
4. Una carta con precio de mercado raro, sin referencia de compra y con recompensa, ¿paga la recompensa completa? **Sí**, como hoy.
