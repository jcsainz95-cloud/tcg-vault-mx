# EVIDENCIA-L3 · Piezas congeladas: cambio de fórmula y precio fijo retirado (`pricing`; qa + seguridad-lead; prueba roja primero)

**Sin migración ni cambio de `schema.prisma`, contrato HTTP, pantallas o ajustes.** Solo `backend/`. `P/` = `backend/src/modules/pricing/`.
Completa PE-4/PE-6 (`API_CONTRACT_PRECIO_EVIDENCIA.md`): «conserva su último precio» = su **precio base** (`listPriceCents`, antes de IVA y comisión). Enmienda PE-17/PE-19 (`API_CONTRACT_EVIDENCIA_FALLA.md`): fórmula (R4) y fila retirada (R7).

## Defectos
- Las congeladas suman a `skipped` (`P/listing-price.service.ts:831-834`) ⇒ `partial` (`:1138`) ⇒ la versión no se escribe y `currentRowsFor` devuelve vacío para **toda la tienda** (`:951`): fila 40000, exhibida 22400 (medido por L2). Aun sin esto, dura hasta el tic (10 min).
- EVF-S6: retirado el precio a mano o `sellOverrideCents`, la conservada sigue vendiéndose a él.

## Reglas
1. **R1 Conservada:** raw sin precio fijo de venta (`hasFixedSalePrice`, `:702-707`), con fila `priced` **no retirada** (R7), congelada por `frozenOwnKeys` o con evidencia ilegible. **Una sola función** la decide para escritor y lector.
2. **R2 Recalcular, no saltar:** `unitPriceCents = saleDisplayCentsOf(fila, diales vigentes)` (`backend/src/common/money.ts:662`), sin leer la referencia. No cambian `listPriceCents`, `fixedDisplayCents` (mínimo del freno ⇒ mismo `P`), base, mercado, referencia, fecha ni `variantKey`. Cambian `unitPriceCents`, `ivaRatePct`, `ivaTransferPct`, `runId`, `computedAt`. Se lee y escribe en la tx del lote, bajo `LISTING_PRICE_LOCK_KEY` y la guarda `computedAt` (`:927`). En toda corrida, también reservadas (salvo el freno, `:838`).
3. **R3** Una conservada **no** suma a `skipped`. Legible: congelada sin fila `priced` o retirada se escribe como cualquiera. La saltada por candado (`:827-830`) sigue sumando (D9-6).
4. **R4 Lector:** con la fórmula desactualizada, `currentRowsFor` devuelve **solo** las conservadas, pasadas por R2 con los diales de la petición (sin escribir); las demás, en vivo. Mantiene sus filtros de freno y llave (`:957-973`).
5. **R5** Ilegible: R2 y R4 igual; lo demás del conjunto de PE-19 (sin fila `priced` o retirada) no se escribe. Corrida `failed`, sin versión, freno de 60 min.
6. **R6** `off`/`shadow`: nada congelado (`P/price-evidence.service.ts:954`); solo cambia R7.
7. **R7 Retirada:** raw `priced`, `priceBasis='override'`, `fixedDisplayCents` null y hoy sin precio fijo. En todo modo no es vigente: `currentRowsFor` la descarta (en vivo, como «sin fila» de PE-4, + `missing_row`), así que exhibido = cobrado sin esperar corrida. El pedido ya abierto conserva su `OrderItem`. Poner un precio fijo a una conservada la saca de R1.

## Qué lo dispara
- Fórmula = `stripe_fee_pct` + `iva_pct` (`:57-60`): en «Configuración», **Comisión Stripe** (`frontend/messages/es.json:7134`) e **IVA** (`:7129`). «Fracción trasladada» (`:7390`) solo lanza `dial_change`; R2 la aplica.
- Un despliegue, solo si cambia `formulaVersionOf`, una migración mueve esos ajustes o cambia un valor por defecto sin fila.

## Aceptación (`on`; mutación = rojo)
- **A31** `sin_verificar`; cambia Comisión Stripe (y aparte IVA): `formulaTick` `ran`, versión escrita, fila = `P` literal del mismo precio base. Las pruebas de L2 dejan de fijar a mano la versión. Rojo: `skipped += 1` en `:832`.
- **A32** Antes del tic, `salesFor` y cobro dan ese `P`; una normal, en vivo. Rojo: `return new Map()` en `:951`.
- **A33** «Fracción trasladada» + `dial_change`: cambia `P`, no base ni referencia. Rojo: `continue` sin escribir.
- **A34** Conservada al mínimo del freno: mismo `P`, 0 `missing_row`. Rojo: ignorar `fixedDisplayCents` en R2 o en R7.
- **A35** Pieza bloqueada por otra `tx` ⇒ `partial`, sin versión. Rojo: quitar `skipped += 1` en `:828`.
- **A36** Ilegible + cambio: lector = R2, corrida `failed`. Rojo: error = conjunto vacío en R4.
- **A37** `shadow` con fórmula vieja: todo en vivo. Rojo: R4 devuelve todas.
- **A38** (integración) Conservada; retirar por la ruta real precio a mano, `sellOverrideCents` y uno bajo costo (fila `held`): ficha, cobro y fila = precio en vivo. Rojo: conservar cualquier fila existente.
- **A39** (integración) Retirar durante la falla y reparar: ficha y cobro = vivo al instante; pasados 60 min, `missing_row` corrige también la fila. Rojo: R7 solo en el escritor.

## AUTO, base de datos y reversa
Cron `listing-price-formula` (`scheduler.service.ts:457`), arranque y tras `daily`; reintento solo; el primer tic escribe la versión pendiente. Sin tablas ni listas. **BD:** solo filas de `ListingPrice`. **Reversa:** revertir el commit; vuelven los defectos.

## Supuestos a medir en local (si uno falla, PARAR)
- **S1** Sin cambiar diales, R2 da el `unitPriceCents` guardado en toda fila `priced`. **S2** Se reproducen ambos defectos.
- **S3** Ningún cobro ni precio exhibido lee `ListingPrice` sin `currentRowsFor`, ni relee precio tras crear el pedido.
- **S4** `off`/`shadow` sin candado duradero sobre `InventoryItem`. **S5** En raw, `override` con `fixedDisplayCents` null nace solo de precio a mano o `sellOverrideCents`.

**NO MEDIDO:** modo y versión en producción. **Fuera:** liga/patrón, bounties sin evidencia, freno de costo sin ancla y bajar un mínimo del freno en una conservada (mantiene el anterior).

## Pregunta al dueño (rige el valor por defecto)
1. Si cambias IVA o comisión, ¿las cartas que guardan su precio por falta de pruebas se actualizan también? **Sí**.
