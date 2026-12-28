# §PROVEEDORES-ANCLA — «Proveedores» con «Precios con evidencia» en «Activa» (CA-S1)
Anexo de `API_CONTRACT_PROVEEDORES.md`; en esto manda sobre él. Sin migración. Centavos MXN.
## 1. Un número y un tope por (carta, acabado)
`SupplyPricingService` devuelve `{ref, cap, basis}` con `PriceEvidenceService.readerForCards(…).variant()` y `buyAnchorUsdCents` al tipo de cambio, como `evidenceBuyRef`. `crudo` = `getReference` de hoy.

| Caso | `ref` (base del %) | `cap` (tope) | `basis` |
|---|---|---|---|
| «Apagada», «Vigilando», o `on` sin información de la carta | crudo | crudo | `market` |
| `on`, ancla menor que el crudo | ancla | ancla | `checked` |
| `on`, ancla no menor que el crudo | crudo | crudo | `market` |
| `on`, información sin ancla (en pausa) | null | crudo | `unchecked` |
| `on`, evidencia ilegible o sin tipo de cambio | null | crudo | `unchecked` + `signalUnreadable('compra')` |
- Solo baja: crudo null ⇒ `ref` y `cap` null y `basis:market` aunque haya ancla (fijo sin tope y textos «sin mercado», como hoy). Así no se hereda L4-S8.
- Retenida (`sospechosa`): sin regla propia; cae arriba según su ancla. El candado de revisión y los bounties no rigen aquí hoy y no se añaden.
- Sellado y gradeadas: no aplica (precio siempre `raw:NM`).
## 2. Cada superficie
- **Consulta**: `marketCents`=ref, `capCents`=cap, `hasMarket`=ref≠null, sugerido sobre ref.
- **Alta** y **edición**: % sobre ref; fijo ≤ cap. `unchecked`: exige fijo; alta sin fijo o PATCH de `pctBps` ⇒ 422 `NO_CHECKED_PRICE`. PATCH sin precio: como hoy.
- **Vista y oferta de la tienda**: % sobre ref; precio null o > cap ⇒ no se muestra / 409 `REQUEST_NOT_OPEN`.
- **Aceptar**: con `basis≠market`, el precio recalculado **y** `o.unitCents` deben ser ≤ cap; si no, 422 sin escrituras. Solicitud por % en `unchecked` ⇒ 422 `NO_CHECKED_PRICE`. Contraoferta: sigue apagada; al existir, mismo tope.
- **Sugeridas**: acabado, mínimo de MX$10, precio y publicación sola usan ref. Si el menor ref supera el crudo del acabado que hoy se elegiría (ese en pausa), no se salta: queda el de hoy, `unverified`. Ningún acabado con ref pero alguno con cap ⇒ `skipped`, `skipReason:'unverified'` (columna texto). La cuarentena por salto sigue sobre el historial crudo.
- **Publicar a mano**: `unchecked` ⇒ 409 `QUARANTINED {skipReason:'unverified'}`; tope = cap.
- **Cupo abierto**: precio con `ref ?? cap` (una pausa nunca cuenta 0). La precarga fuera de la transacción trae `{ref,cap,basis}`.
- **Errores:** `checked` y precio > cap ⇒ 422 `ABOVE_CHECKED_CAP` (no `ABOVE_MARKET_CAP`). Él y `NO_CHECKED_PRICE` son nuevos en `common/error-codes.ts`.
- **Forma (solo admin, aditiva):** `priceBasis` en consulta, `SupplyRequestAdmin`, `SupplyOfferAdmin` y sugeridas. `SupplyOfferAdmin` añade `capCents` y `requestFixedPrice:boolean`; `aboveCap` se mide contra `capCents`; `pctOfMarketBps` sobre ref. Sugeridas `draft`/`skipped`: solo en «Activa» el GET calcula al leer precio, `marketCents` y `priceBasis` (con `market_jump`, `unitCents:null`); fuera, lo guardado con `market` (un número calculado en «Activa» dura hasta la corrida siguiente). `published`: lo guardado y `priceBasis:null`. Acuerdo admin añade `capNowCents:int|null` (solo sin pagar ni cancelar, `basis≠market` y acordado > cap). La tienda no recibe nada de esto.
- **Lecturas:** una de evidencia por petición, en lote.
## 3. Lo que ya está en curso cuando el número cambia
- **Solicitudes por %:** se recalculan en cada lectura. **Fijas sobre el tope:** abiertas, ocultas a la tienda, con aviso rojo; vencen solas a 14 días.
- **Ofertas hechas** sobre el tope: «Aceptar» apagado; vencen solas a 72 h y la tienda puede volver a ofertar. Bajo el tope: regla de hoy (se recalculan al aceptar).
- **Acuerdos sin pagar:** se paga `agreedUnitCents`; no se re-topan. El dueño ve `capNow`.
- **AUTO:** (a) se calcula en cada lectura; `supply-suggest` diario como hoy; (b) ilegible ⇒ cerrado, la siguiente lectura reintenta; (c) sin precio comprobado ⇒ pausa que se levanta sola; (d) sale de la evidencia de cada carta.
## 4. Textos (es / en), bajo `admin.suppliers.` salvo `supplier.errors`
Las claves actuales rigen con `market` y sus avisos de tope también con `unchecked` (ahí el tope sí es el mercado). Lo demás, clave nueva.
- **Solicitud sin `unitCents`** (por %, `unchecked` o sin mercado): no se pinta `requests.price`; la línea gris dice por qué.
- **Sugerida `published`, en cualquier modo:** `atPublish` + `marketCents` guardado (null ⇒ nada).
- **A mano, 409 `QUARANTINED` `unverified`:** vale el texto actual de `suggest.errors.QUARANTINED`; sin clave nueva.

| Clave | es | en |
|---|---|---|
| `lead` (cambia) | Compra a tiendas aliadas: solicitudes, ofertas, recogida, revisión y pago. Nunca se paga más del mercado del día; si «Precios con evidencia» está en «Activa» y el precio comprobado es menor, ese es el tope. | Buying from partner stores: requests, offers, pickup, review and payment. We never pay more than the day's market price; with price evidence set to Active and a lower verified price, that is the cap. |
| `suggest.settings.defaultPct` (cambia) | % por defecto | Default % |
| `requests.pctCheckedLabel`, `offers.pctOfChecked` | {pct} % del precio comprobado | {pct}% of verified price |
| `requests.checkedLabel` | precio comprobado {price} | verified price {price} |
| `requests.uncheckedLabel` | sin precio comprobado | no verified price |
| `requests.aboveCheckedWarn` | Este precio rebasa el precio comprobado ({cap}). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes. Las ofertas arriba del tope no reviven. | This price is above the verified price ({cap}). Stores no longer see it and offers cannot be accepted until you lower it. Offers above the cap stay blocked. |
| `requests.aboveCapWarn` (cambia) | El mercado bajó: este precio rebasa el mercado de hoy ({cap}). Las tiendas ya no la ven ni se aceptan ofertas hasta que lo bajes. Las ofertas arriba del tope no reviven. | The market dropped: this price is above today market ({cap}). Stores no longer see it and offers cannot be accepted until you lower it. Offers above the cap stay blocked. |
| `requests.priceAbove` | Tu precio {price} c/u | Your price {price} each |
| `requests.pctChecked`, `create.pctChecked` | Porcentaje del precio comprobado | Percent of verified price |
| `requests.backToPctChecked` | Si escribes un porcentaje, la solicitud vuelve a calcularse sobre el precio comprobado en vez del precio fijo. | If you enter a percent, the request is priced on the verified price again instead of the fixed price. |
| `requests.aboveCheckedCap` | No puede pasar del precio comprobado ({cap}). | It cannot exceed the verified price ({cap}). |
| `create.checked` | Precio comprobado {price} · tope {cap} | Verified price {price} · cap {cap} |
| `create.unchecked` | Esta carta no tiene precio comprobado: solo se puede publicar con un precio fijo en pesos. Tope: mercado sin comprobar {cap}. | This card has no verified price: it can only be published with a fixed peso price. Cap: unverified market {cap}. |
| `create.modePctChecked` | Porcentaje del precio comprobado (normal {pct} %) | Percent of verified price (default {pct}%) |
| `create.aboveCheckedCap` | No puede pasar del precio comprobado ({cap}). Es un tope que nadie puede saltar. | It cannot exceed the verified price ({cap}). This cap cannot be overridden. |
| `offers.aboveCheckedWarn` | Rebasa el precio comprobado ({cap}): no se puede aceptar. La oferta vence sola y la tienda puede volver a ofertar. | Above the verified price ({cap}): it cannot be accepted. The offer expires on its own and the store can offer again. |
| `offers.aboveCapWarn` (cambia) | Rebasa el mercado de hoy ({cap}): no se puede aceptar. | Above today market ({cap}): it cannot be accepted. |
| `offers.pausedUnchecked` | En pausa: la solicitud va por porcentaje y la carta no tiene precio comprobado. Si no aparece, la oferta vence sola. Para comprar ya, pon un precio fijo en «Solicitudes»: al aceptar se paga ese, no el de la oferta. | On hold: the request is percent-based and the card has no verified price. If none appears, the offer expires on its own. To buy now, set a fixed price in Requests: accepting pays that, not the offer price. |
| `offers.pausedNoMarket` | igual, con «precio de mercado» | same, with “market price” |
| `offers.uncheckedNote` | Carta sin precio comprobado: tu tope es el mercado sin comprobar ({cap}). | No verified price for this card: your cap is the unverified market price ({cap}). |
| `purchases.capNow` | Hoy el tope de esta carta sería {cap} por pieza. Se paga lo acordado. | Today's cap for this card would be {cap} per piece. The agreed amount is paid. |
| `suggest.list.checked` | precio comprobado | verified price |
| `suggest.list.atPublish` (publicadas) | referencia al publicar | reference when published |
| `suggest.skip.unverified` | Sin precio comprobado; se revisa solo mañana | No verified price; reviewed again tomorrow |
| `supplier.errors.ABOVE_CHECKED_CAP`, `suggest.errors.ABOVE_CHECKED_CAP` | Ese precio rebasa el precio comprobado de la carta. No se permite pagar más. | That price is above the card's verified price. Paying more is not allowed. |
| `supplier.errors.NO_CHECKED_PRICE` | Esta carta no tiene precio comprobado: solo vale un precio fijo en pesos. | This card has no verified price: only a fixed peso price applies. |
## 5. Criterios (prueba: crudo 74160, ancla 14832, 70 %)
1. `on`: consulta `marketCents`=`capCents`=14832, sugerido 10300; alta por % publica 10300. Rojo: quitar la lectura de evidencia (51900).
2. Alta y PATCH con fijo 14833 ⇒ 422 `ABOVE_CHECKED_CAP`, 0 escrituras; 14832 pasa. Rojo: `cap` = crudo.
3. Sin ancla: alta sin fijo ⇒ 422; fijo 74160 pasa, 74161 no; la solicitud por % no se ve ni admite oferta o aceptación; al aparecer el ancla vuelve sin escrituras. Rojo: caer al crudo.
4. Oferta de 51900 creada en «Vigilando», pasar a «Activa», aceptar ⇒ 422, sin acuerdo ni reserva. Rojo: validar solo el precio recalculado (aceptaría en 10300).
5. Acuerdo previo de 51900: revisión y pago por 51900; `capNowCents`=14832 en admin, ausente para la tienda. Rojo: recalcular en `verify`; añadir el campo a la vista de tienda.
6. Publicación sola encendida: publica en 10300; sin ancla ⇒ `unverified` y 0 solicitudes; a mano ⇒ 409; acabado de hoy en pausa y otro más caro ⇒ `unverified`. Rojo: `marketCentsBatch` crudo.
7. Solicitud manual por % sin ancla ni sugerida previa cuenta 51900×piezas en el cupo. Rojo: caer a 0.
8. Sugerida `draft` creada antes del cambio se lee en 10300 sin correr el job; una `market_jump` se lee sin precio por pieza. Rojo: devolver lo guardado; calcularle precio.
9. «Apagada» y «Vigilando»: respuestas y escrituras como hoy (más `priceBasis:'market'`, `capNowCents:null`), 0 lecturas de `PriceEvidence`. Rojo: leer la tabla sin `readerForCards`.
10. `on` sin fila de evidencia ⇒ como hoy; crudo null con ancla ⇒ null. Rojo: usar el ancla si falta el crudo.
11. Lectura que lanza o sin tipo de cambio ⇒ como `unchecked`, con señal, sin 500. Rojo: `catch` que devuelve el crudo.
12. Una lista de N filas llama una vez a `readerForCards`. Rojo: cotizar fila por fila.
13. En `checked`, ninguna fila, formulario, oferta o sugerida llama «mercado» a 14832. Rojo: usar siempre `marketLabel`/`pctLabel`.
14. Solicitud por % sin `unitCents` (sin mercado, y `unchecked`): ni «Pagamos»/«We pay» ni MX$0.00; con fijo sí se pinta. Rojo: `unitCents ?? 0`.
15. Oferta `open` sin `marketCents` y `requestFixedPrice === false`: «Aceptar» apagado, «Rechazar» encendido y `offers.pausedUnchecked` (`unchecked`) o `pausedNoMarket`; con fijo, «Aceptar» encendido. Con `aboveCap` manda su aviso. Rojo: apagar solo por `aboveCap`.
16. Avisos de tope («Ofertas» y «Solicitudes») solo en `open`; `unchecked` con fijo: `uncheckedNote`. Solicitud `open` con `aboveCap`: `priceAbove`, no «Pagamos». Sugerida no publicada `unchecked` (salvo `covered`): sin «Publicar» y con `suggest.skip.unverified`. Rojo: la pantalla de `30c70322`.
## 6. Reparto, medición, límites
- **backend:** §1-§3, criterios 1-12 y 19, `requestFixedPrice`, §8. **frontend:** las cuatro pestañas, `lib/api/suppliers.ts`, textos, criterios 13-19. **qa** y **seguridad-lead:** obligatorios (dinero).
- **NO MEDIDO (producción):** solicitudes, ofertas y acuerdos vivos; cartas que quedarían sin comprobar.
- **NO cambia:** portal de la tienda, compra a clientes, «Precios con evidencia», %, plazos, cupo, `autoPublish`, mayoreo. **Fuera:** contraofertas (F3), candado de revisión, L4-S8. **Límite (ya existía):** sin crudo, el fijo que teclea el admin no tiene tope; lo automático no publica.
- **Reversa:** revertir la PR; las filas `unverified` las reescribe la siguiente corrida de `supply-suggest`.
## 7. Preguntas al dueño (rige el defecto)
1. Si el precio comprobado es menor que el de mercado, ¿ese es tu tope con las tiendas, también cuando escribes el precio a mano? **Sí.**
2. Sin precio comprobado, ¿puedes poner tú un precio fijo hasta el mercado de hoy? **Sí**; lo automático espera. Riesgo: ese mercado no está respaldado.
3. Lo que ya aceptaste a una tienda, ¿se paga como se acordó? **Sí**, con aviso.
4. Una oferta anterior arriba del nuevo tope, ¿se deja vencer en vez de aceptarla más barata sin avisar a la tienda? **Sí.**
## 8. «Aceptar» paga lo que se ve (manda sobre lo anterior)
- **Solo admin, oferta `open` (si no, null):** `payUnitCents`, `payTotalCents`, `acceptBlock` (lo que daría aceptar, en orden: `OFFER_EXPIRED`, `INVALID_STATE` (solicitud vencida o cerrada), `COVERED` (faltan piezas), `ABOVE_*`/`NO_*`, o null; misma función que aceptar). Aceptar exige `expectedUnitCents`: falta ⇒ 400; no es el vigente ⇒ 409 `SUPPLY_PRICE_CHANGED`, 0 escrituras.
- **Pantalla:** «Aceptar» encendido solo con `payTotalCents`, sin `acceptBlock` ni `aboveCap`: dice `acceptFor`, manda `payUnitCents`. Si difiere de `unitCents`: `payDiffers`, sin total ofertado. `ABOVE_*` sin `aboveCap`: `requestAboveCap`. Si aceptar falla, recarga. Con los 3 primeros, solo su aviso (`DECISIONES.md`).
- **es | en:** `offers.acceptFor` «Aceptar por {total}» | “Accept for {total}” · `offers.payDiffers` «La tienda ofreció {offered}; pagarás {pay} c/u (tu precio de hoy).» | “The store offered {offered}; you pay {pay} each (your price today).” · `offers.requestAboveCap` «Tu solicitud está en {price}, arriba del tope ({cap}). Bájala en «Solicitudes» para aceptar.» | “Your request is at {price}, above the cap ({cap}). Lower it in Requests to accept.” · `supplier.errors.SUPPLY_PRICE_CHANGED` «El precio cambió. Revisa el nuevo y vuelve a aceptar.» | “The price changed. Check the new one and accept again.”
17. Oferta de 10300, solicitud luego fija en 14000 (o 500): se ve antes y el acuerdo nace en eso; `expectedUnitCents` falta o viejo ⇒ sin acuerdo. Rojo: pintar `unitCents`; ignorar el campo.
18. Oferta bajo el tope, solicitud fija arriba: «Aceptar» apagado; `acceptBlock` = código del POST. Rojo: decidir solo con `aboveCap`.
19. Solicitud cubierta o vencida: `acceptBlock` = POST, aun sobre el tope; «Aceptar» apagado con aviso; al liberarse la reserva, vuelve si no venció. Rojo: bloquear solo por precio.
- **Pregunta 5:** si tu precio bajó tras la oferta, ¿aceptar paga el nuevo, menor? **Sí** (como hoy), viendo ambos. «No» = apagar «Aceptar».
- **Pregunta 6:** la tienda ofreció MX$103 y tu precio hoy es MX$741.60: ¿al aceptar pagas MX$741.60? **Sí** (como hoy), viendo ambas cifras. «No» = pagar MX$103, lo que ella pidió.
