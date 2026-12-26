# §CONSOLAS-ANCLA · El panel dice lo que la tienda paga (2026-12-24, al día 2026-12-26; SIN migración)
**DISEÑO: lote aún SIN construir**; va después de §MESA-VERSION (que mueve las líneas de `BS`: localizar por nombre). Cierra L4-P1 y L4-S7, tras §EVIDENCIA-L4, antes de «Activa» y de 2027-01-31. `P/`=`backend/src/modules/pricing/`, `I/`=`…/inventory/`, `BS`=`…/buylist/buylist.service.ts`, `A/`=`frontend/…/(admin)/admin/`; líneas de `ca12ca27`.
## Regla (`on`)
1. **Un lector.** `evidenceBuyRef` (`BS:1078`, ya devuelve `bountyPaused`) y `loadBuyEvidence` (`BS:1107`) se MUEVEN, mismo cuerpo, a `P/buy-reference.ts`; `buylist` y consolas los llaman (reglas 1, 2, 4, 4b de `_EVIDENCIA_L4`).
2. `composeVariantPricing` (`P/variant-pricing.ts:171`) recibe aparte la referencia de compra, **solo para la cara de compra**. En pausa calcula con el bounty apagado (el precio a mano sigue) y conserva `enabled` y `priceCents`.
3. **Aditivos, ausentes si no aplican** (siempre en `off`/`shadow`): `buy.noVerifiedPrice` (sin ancla o ilegible) · `bounty.paused` (`payoutCents:null`) · `bounty.cappedByAnchor` (topado y ancla < mercado) · estado `en_pausa` (`P/bounty-state.ts:20`; tras `invalida`, antes de `activa`; grupo de atención) · `counts.en_pausa` (solo > 0) · `suggestion.bountyPaused`.
4. Una lectura en lote por petición. Fallo ⇒ `200` en pausa, señal `compra`.
## Superficies (hoy en `on`, bounty sin ancla ⇒ después)
| Servidor · pantalla | Hoy | Después |
|---|---|---|
| Binder `I/master-set.service.ts:1211` · `components/master-set/VariantPriceConsole.tsx:129,282,617`, `MasterSetBinder.tsx:971` | Compra sobre crudo; bounty pagando | Vacía o a mano; «En pausa», nunca «rebasado» ni «precio explícito» |
| Bounties `P/admin-bounties.service.ts:256` · `A/m2/bounties/` | «Activos» | `en_pausa` |
| Controles `P/variant-controls.service.ts:556` · mismo panel | Como binder | Como binder. `BOUNTY_BELOW_RULE` (`:527`) usa esa referencia (sin ancla ⇒ se acepta, en pausa) |
| Versiones `I/inventory-versions.service.ts:216` · `A/m1/QuickAdd.tsx:170` (es, liga, patrón) | Sugiere sobre crudo | Ancla y después % de español; llave (producto, `refFinish`) o (carta, acabado); sin ancla `null` |
| «Comprar» `A/m1/VariantDrawer.tsx:344` → `QuickAdd.tsx:170` | Prellena el bounty | Ver «Altas» |
| Foto `…/photo/photo.service.ts:460`, `I/inventory.service.ts:2012` · `A/foto/AltaCard.tsx:89` | Costo 70 % del crudo (al operador, sin verlo) | 70 % de min(mercado, ancla); sin ancla `buy:null` |
| Mesa `BS:5122` · `A/m5/BuylistDecisionDesk.tsx:214` | `bountyActive:true` sin precio; aconseja con su meta | `bountyActive:false`, `bountyPaused`, regla `variant_cap` |
## Altas
- **«Comprar»:** prellena lo que dé el servidor: comprobado; si no, a mano; si no, **vacío** (hay que teclear, como hoy). El servidor **no rechaza ni recorta** lo tecleado.
- **Foto sin ancla, visible para el dueño:** con «Activa», el alta por foto del operador de una carta sin precio comprobado **no guarda** (`422 PHOTO_MARKET_UNAVAILABLE`, `inventory.service.ts:2010`, `details.reason:'no_verified_price'`; rechaza el envío entero); se da de alta por «Comprar». Cuántas cartas, en producción: **NO MEDIBLE hoy**. El súper-admin teclea el costo (`AltaCard.tsx:96` lo pide también con `buy:null`).
- **Foto, súper-admin:** `COST_ABOVE_MARKET` (`:2003`) compara contra min(mercado, ancla), no el crudo; `details.marketCents` = ese monto y, si es el ancla, `reason:'above_verified_price'`. Confirmación, no bloqueo. Sin ancla, contra el mercado como hoy.
## «Precios por revisar» (entra)
Línea sin ancla, **con mercado crudo** y sin precio: no abre ni cierra entrada `no_market` (`BS:2841`; enmienda 4b), que no la desbloqueaba. Sale sola al volver la señal; antes, monto a mano en la mesa (o en la carta, solo la normal).
## Textos (es / en)
- Chip (`es.json:6224`, `counts`) «EN PAUSA {count}» / «PAUSED {count}»; grupo (`:6244`) «EN PAUSA · {count}»; distintivo (`:6268`, `state`) «EN PAUSA» / «PAUSED».
- `en_pausaAria` (ficha y Bounties): «En pausa: este bounty tiene precio, pero hoy la carta no tiene precio comprobado. No paga ni aparece en Top Bounties. Vuelve solo; mientras, puedes fijar la compra a mano.» / «Paused: this bounty has a price, but today the card has no verified price. It pays nothing and isn't in Top Bounties. It resumes by itself; meanwhile you can set a manual buy price.»
- «Comprar» (con precio a mano, tras su ayuda): «Sin precio comprobado hoy: escribe lo que pagaste.» / «No verified price today: enter what you paid.»
- Foto, operador: «Sin precio comprobado: usa «Comprar» en Inventario y escribe lo que pagaste.» / «No verified price: use “Buy” in Inventory and enter what you paid.»
- Foto, súper-admin: «El costo está por encima del precio comprobado.» / «The cost is above the verified price.»
- Mesa: «Bounty en pausa: sin precio comprobado.» / «Bounty paused: no verified price.»
- `cappedByAnchor` (y aria): «Se pagan {amount} · topado por el precio comprobado» / «Pays {amount} · capped by the verified price».
## Salida de la mesa (L4-Q4 y L4-Q5; lote anterior, fuera de este)
Versión recibida sin precio y «No llegó» que llega en menor: §MESA-VERSION (`API_CONTRACT_MESA_VERSION.md`), lote propio que va antes.
## Supuestos (medir ANTES; si fallan, PARAR)
S1 `I/` y `P/` inyectan `PriceEvidenceService` sin ciclo. S2 `grep` de `composeVariantPricing|isBountyEffective|photoCostFromMarket|buyEffectiveCents|buySuggestedCents` sin superficies fuera de la tabla. S3 `vault_operator` puede usar «Comprar».
## Historia previa (declarado; sin backfill)
Si el modo estuvo en `on` antes, pueden quedar costos sin comprobar y entradas `no_market` abiertas; no se sabe cuáles. Un costo alto sube el piso de la pieza (puede frenar su venta; no paga más). La entrada cierra cuando otra solicitud de esa versión cotiza; otro cierre, NO MEDIDO.
## Aceptación (mercado 74160, bounty 50000000, a mano 55000; `on`, corte con `buyAnchorUsdCents` null salvo 3, 5, 12)
1. Binder, Bounties, controles: compra `null`, `en_pausa`, ningún pago 50000000; `priceCents`, `market`, `sell` intactos. Rojo: compra con crudo.
2. A mano 55000 ⇒ efectivo 55000 y pausa visible. Rojo: la pausa borra el override.
3. Con ancla A: consola = cotización; `versions[]` parte de A. Rojo: `.guard` crudo.
4. Ilegible o sin tipo de cambio ⇒ `200`, como 1. Rojo: `500` o crudo.
5. Foto, operador: sin ancla `422`, 0 piezas; A < 74160 ⇒ costo 70 % de A. Rojo: crudo en `:2012`.
6. Navegador: «Comprar» vacío con el texto, no guarda sin monto; 55000 ⇒ costo 55000. Rojo: prellenar el bounty.
7. e2e `decision-table`, bounty en pausa con meta ⇒ `bountyActive:false`, `variant_cap`. Rojo: override crudo.
8. Solicitud sin ancla ⇒ 0 `PendingPriceEntry`. Rojo: sin la condición.
9. `off`/`shadow`: como antes (mismas claves), 0 lecturas de `PriceEvidence`. Rojo: no mirar el modo.
10. Binder y Bounties: 300 variantes, las consultas de evidencia de 5. Rojo: leer en bucle.
11. Guardar bounty sin ancla ⇒ `200` con `paused`. Rojo: validar contra crudo.
12. Foto, súper-admin, A < costo ≤ 74160 sin confirmar ⇒ `400 COST_ABOVE_MARKET`, 0 piezas; confirmado, guarda. Rojo: contra crudo.
## Pruebas previas, reversa, AUTO
Ningún `expect` cambia; solo el tipo de `counts()` en `bounty-view-model.test.ts:39`; dependencias nuevas `@Optional`. Otra roja ⇒ PARAR. Reversa: revertir la PR. AUTO: se calcula en cada lectura, sin job; dato dudoso ⇒ pausa sola.
## En compuerta
`qa` (es/en, 390/1280, `on`): cada fila; «Comprar» y foto de punta a punta; `off` igual. `seguridad-lead`: consola fuera de la tabla; altas con costo sin comprobar; mover el lector no cambia pagos.
## Pregunta al dueño (rige el defecto)
¿Impedir que se anote una compra por más de lo que la tienda pagaría hoy? **No**: se anota lo que se pagó.
## Fuera
«Aportación» (P-19) valúa al mercado, no es pago (arquitecto, 2027-01-31). Venta: §EVIDENCIA-L6.
