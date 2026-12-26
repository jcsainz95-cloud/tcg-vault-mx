# §ALTA-LOTE · Paso 0: medidas del alta por lote PUBLICADA (dicho por `backend`, 2026-12-26)

Medido sobre `production` `3f9b8f89` en copia propia, sin red exterior. Rutas bajo `backend/src/modules/`; `S` = `inventory/inventory.service.ts`. Encargo: `_enc_be_alta_p0.md`. Nada de esto lo midió el orquestador: es el informe del agente, ordenado.

## 1. Cómo es hoy
- Ruta `POST /admin/inventory/items/batch`: `inventory/inventory.controller.ts:419-470` → `S:1719`.
- UNA transacción (`S:1781`), sin `timeout` ni `maxWait` propios (rigen los de Prisma: 5 s y 2 s), no `Serializable`. Las lecturas (`S:1809`) y los folios (`S:1818`) van FUERA de la transacción.
- Publica DESPUÉS del commit, pieza por pieza (`S:1888`, `S:3821`).
- Por línea (`inventory/dto/inventory.dto.ts:205-263`): `cardId`, `finish`, `language`, `cardProductId`, `pattern`, `qty` 1 a 500 (`dto:58`), costo, ubicación, compra o aportación. Del lote entero solo `batchKey`.
- Tope: 200 líneas; SIN tope de piezas. SQL dentro de la transacción: ≈6.5 por línea, +3 por copia extra.
- `batchKey` = id de `InventoryBatch`. Repetirlo devuelve lo guardado (`idempotentReplay:true`) y no vuelve a publicar. Si la transacción revierte, la llave queda libre.
- Devuelve por línea `index`, `ok`, folios, ids y costo, o `error{code,message}`. NO dice qué se publicó ni por qué no. El alta por foto añade solo `published` (sí o no, sin motivo), y la repetición no lo trae.

## 2. Una línea mala (1 de 5)
- NO es todo o nada. Carta inexistente `NOT_FOUND`, versión de otra carta `PRODUCT_CARD_MISMATCH`, sin costo `ACQUISITION_COST_REQUIRED`, aportación sin precio `PRICE_PENDING`: responde 200, 4 piezas escritas, `results[2]={index:2,ok:false,error}` (la línea se identifica solo por índice).
- Compra de una carta sin precio: 200, 5 escritas; esa queda `in_stock` con `ok:true` (entra y no se publica, sin decirlo).
- Costo −5: 400 «items.2.acquisitionCostCents must not be less than 0», 0 piezas (idioma inválido, igual).
- Ubicación inexistente: 500 `INTERNAL`, sin decir la línea, 0 piezas.
- Foto con una sin precio: 422 `PHOTO_MARKET_UNAVAILABLE`, `details.index=1`.
- Reenviar el lote corregido con el MISMO `batchKey` tras un fallo parcial: repetición, 0 piezas nuevas (la corrección se ignora).

## 3. Tiempo sin latencia añadida (5 corridas; respuesta mediana/máxima; transacción; SQL total hasta responder, incluye el trabajo posterior al commit)
| Líneas | Respuesta | Transacción | SQL |
|---|---|---|---|
| 1 | 74 / 96 ms | 13 ms | 59 |
| 50 | 1369 / 1602 ms | 0.38 s | 2729 |
| 100 | 2792 / 2865 ms | 0.73 s | 5213 |
| 200 | 5664 / 6020 ms | 1.45 s | 9998 |
| 200 × 3 copias (600 piezas) | 16099 / 16466 ms | 2.8 a 3.6 s | 30791 |

≈50 SQL por línea en total (154 con 3 copias).

## 4. Con latencia por consulta (solo Postgres): +1.05 ms y +3.04 ms
- A 1 ms: 200 × 1 pasa 5/5 (transacción 2.6 a 2.9 s; respuesta 11 a 12 s); 200 × 2 pasa 3/3 (3.9 a 4.3 s); 150 × 3 pasa 3/3 (3.6 a 4.4 s); 200 × 3 falla 3/3.
- A 3 ms (1 copia): 125 pasa 3/3 (3.3 s); 150 pasa 3/3 (3.9 a 4.5 s; responde en ≈17 s); 160 pasa 2/3; 175, 0/3; 200, 0/5.
- El fallo: 503 `{"error":{"code":"BUSY_TRY_AGAIN","message":"the request could not be completed right now; try again","details":{}}}`, 0 piezas, sin registro de lote. Reintentar con el mismo `batchKey` da 503 otra vez (5/5): ni duplica ni bloquea.
- Doble envío (200 líneas, sin latencia): 200 piezas; el segundo recibe la repetición.
- Cabe con margen: a 1 ms, 200 líneas de 1 copia (con ≈400 piezas ya va justo); a 3 ms, ≈100 líneas (estimado desde 125 = 3.3 s; 100 no se midió con latencia).

## 5. Consulta de versiones (`GET /admin/inventory/cards/:cardId/versions`)
- `inventory/inventory.controller.ts:745`, `inventory/inventory-versions.service.ts:118`.
- Al rol `vault_operator` NO se le mandan `previewPriceCents` (precio de VENTA), `baseReferenceMxnCents` ni `buySuggestedCents` (`inventory-versions.service.ts:171`).
- Mediana 32 ms (máx. 43), 29 SQL, 0 escrituras, 0 trabajos encolados (también con carta sin precio).
- 200 llamadas: 4.7 s en serie, 2.7 s de 6 en 6, 0 encolados. Límite 300 por minuto (320 seguidas: 299 bien, 21 con 429).

## 6. «En tienda N»
`countStockGroups` en `inventory/photo-stock.ts`: cuenta por carta + producto + idioma + acabado y ya admite muchas cartas en una consulta. Por HTTP solo sale en el reconocimiento por foto (`photo/photo.service.ts:381`): no hay ruta por lista de cartas. El binder cuenta con otra definición (`inventory/master-set.service.ts:850`).

## 7. «Posible repetida»
`SELECT "cardId","cardProductId",language,finish,count(*),max("createdAt") FROM "InventoryItem" WHERE "ownerType"='platform' AND "acquisitionType"='buylist' AND "createdAt">=now()-N días AND "cardId" IN (...) GROUP BY 1,2,3,4`. Índices: `[cardId,finish,status]`, `[cardId]`, `[ownerType,status,createdAt]` (`schema.prisma:1414,1442`); ninguno por `acquisitionType`. 2 ms con 14,040 piezas y 0 de buylist (no representativo).

## Riesgos al subir por partes (del agente)
- (a) Respuesta perdida o lenta y reenvío con llave NUEVA = piezas y costo duplicados.
- (b) Línea corregida reenviada con la MISMA llave = no entra y parece subida.
- (c) Corte o fallo tras el commit = piezas `in_stock` sin publicar, sin aviso, y la repetición no las publica.

## NO MEDIDO
Latencia real y pool de producción; lotes distintos a la vez; latencia en Redis; tiempo límite del navegador o de la plataforma; sellado y gradeadas.
