# EVIDENCIA-L3 · Cambio de fórmula con piezas congeladas (`pricing`; qa + seguridad-lead; prueba roja primero)

**Sin migración ni cambio de `schema.prisma`, contrato HTTP, pantallas o ajustes.** Solo `backend/`. `P/` = `backend/src/modules/pricing/`.
Completa PE-4/PE-6 (`API_CONTRACT_PRECIO_EVIDENCIA.md`): «conserva su último precio» = conserva su **precio base** (`listPriceCents`, antes de IVA y comisión). Enmienda la frase «rige en vivo de PE-17» de PE-19 (`API_CONTRACT_EVIDENCIA_FALLA.md`).

## Defecto y alcance
- Las congeladas suman a `skipped` (`P/listing-price.service.ts:831-834`) ⇒ `partial` (`:1138`) ⇒ la versión no se escribe (`:1140-1144`).
- Entonces `currentRowsFor` devuelve vacío para **toda la tienda** (`:951`): cada pieza se precia en vivo, incluidas las congeladas (medido por L2: fila 40000, exhibida 22400).
- Aun sin el defecto, ese «en vivo» dura desde el cambio hasta que el tic termina (tic cada 10 min, `backend/src/jobs/scheduler.service.ts:457`).

## Reglas
1. **R1 Conservada** = la de hoy (`:672-707`): raw con fila, sin precio fijo de venta (`hasFixedSalePrice`: precio a mano, o `sellOverrideCents` > 0 solo en inglés sin liga; bounty y compra no cuentan) y congelada por `frozenOwnKeys` (o evidencia ilegible). **Una sola función** la decide para escritor y lector.
2. **R2 Recalcular, no saltar.** Si su fila es `priced`: `unitPriceCents = saleDisplayCentsOf(fila, diales vigentes)` (`backend/src/common/money.ts:662`), sin leer la referencia. No cambian `listPriceCents`, `fixedDisplayCents` (precio fijo ⇒ mismo `P`), base, mercado, referencia, fecha ni `variantKey`. Cambian `unitPriceCents`, `ivaRatePct`, `ivaTransferPct`, `runId`, `computedAt`. Fila leída y escrita en la tx del lote, bajo `LISTING_PRICE_LOCK_KEY` y la guarda `computedAt` (`:927`). Vale en toda corrida, también para reservadas (con la excepción del freno, `:838`).
3. **R3** Una conservada **no** suma a `skipped`; si su fila no es `priced` queda intacta. La saltada por candado (`:827-830`) sigue sumando: se mantiene D9-6 (`:1136`).
4. **R4 Lector.** Con la fórmula desactualizada, `currentRowsFor` devuelve **solo** las filas `priced` conservadas, pasadas por R2 con los diales de la petición (sin escribir); las demás, en vivo como hoy. Conserva sus filtros de freno y de llave (`:957-973`). Exhibido = cobrado: lo usan `salesFor` y `chargeDecisionsFor`.
5. **R5** Evidencia ilegible: R1-R4 igual (conjunto = el de PE-19; la raw sin fila sigue sin fila). La corrida sigue `failed`, sin versión, con su freno de 60 min.
6. **R6** `off`/`shadow`: conjunto vacío (`P/price-evidence.service.ts:954`), todo como hoy.

Porqué: «no contarlas y dejar la fila» cobraría comisión o IVA viejos; R2 aplica los nuevos sin mover el juicio de mercado.

## Qué lo dispara
- Versión = `stripe_fee_pct` + `iva_pct` (`:57-60`, sin cambio): en «Configuración», **Comisión Stripe** (`frontend/messages/es.json:7134`) e **IVA** (`:7129`).
- «Fracción trasladada» (`es.json:7390`) no entra en la versión, pero lanza `dial_change`: R2 también la aplica.
- Un despliegue la cambia solo si cambia `formulaVersionOf`, si una migración mueve esos ajustes o si cambia un valor por defecto sin fila guardada. El seed no pisa (`backend/prisma/seed.ts:48`).

## Aceptación (`on`; mutación = rojo)
- **A31** Pieza `sin_verificar` con fila; cambia Comisión Stripe (y aparte IVA): `formulaTick` = `ran`, versión escrita, fila = `P` literal calculado a mano del mismo precio base. Las pruebas de L2 dejan de fijar a mano la versión de fórmula. Rojo: reponer `skipped += 1` en `:832`.
- **A32** Antes del tic, `salesFor` y el cobro dan ese mismo `P`; una normal, en vivo. Rojo: `return new Map()` en `:951`.
- **A33** «Fracción trasladada» + `dial_change`: la conservada cambia `P`, no precio base ni referencia. Rojo: `continue` sin escribir.
- **A34** Fila de precio fijo: mismo `P`. Rojo: pasar `fixedDisplayCents: null`.
- **A35** Pieza bloqueada por otra `tx` ⇒ `partial`, sin versión. Rojo: quitar `skipped += 1` en `:828`.
- **A36** Evidencia ilegible + cambio: lector = R2, corrida `failed`. Rojo: tratar el error como conjunto vacío en R4.
- **A37** `shadow`: igual que hoy, con fórmula vieja todo en vivo. Rojo: devolver en R4 todas las filas.

## AUTO, base de datos y reversa
(a) Cron `listing-price-formula`, arranque y tras `daily`. Publicado, el primer tic escribe la versión pendiente sin que nadie haga nada. (b) Reintento en el siguiente tic. (c) Congelada: precio base intacto, sin lista. (d) Sin tablas. **BD:** solo reescribe filas de `ListingPrice`. **Reversa:** revertir el commit; las filas quedan válidas y vuelve el defecto.

## Supuestos a medir antes de construir (si uno falla, PARAR)
- **S1** Sin cambiar diales, R2 da el `unitPriceCents` guardado en **toda** fila `priced` (mercado, piso, override, bounty, mínimo del freno).
- **S2** El defecto se reproduce (`partial` 4/4, 22400).
- **S3** Ningún cobro ni precio exhibido lee `ListingPrice` sin pasar por `currentRowsFor`.
- **S4** Con `off`/`shadow` no hay candado duradero sobre `InventoryItem` que deje `partial` para siempre (NO MEDIDO).

**NO MEDIDO:** modo y versión en producción. **Fuera (lote propio):** versiones de liga/patrón (`buylist.service.ts:1679,1725`), bounties sin evidencia y freno de costo con mercado sin ancla durante la falla.

## Pregunta al dueño (rige el valor por defecto)
1. Si cambias IVA o comisión, ¿las cartas que guardan su precio por falta de pruebas se actualizan también? **Sí**: mismo precio base, con tu IVA y comisión nuevos.
