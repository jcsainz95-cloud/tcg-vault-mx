# §CONSOLAS-ANCLA · El panel dice lo que la tienda paga (2026-12-24, al día 2026-12-26; SIN migración)
**DISEÑO: lote aún SIN construir**; va después de §MESA-VERSION (ya en esta unión). Cierra L4-P1 y L4-S7, tras §EVIDENCIA-L4, antes de «Activa» y de 2027-01-31. `P/`=`backend/src/modules/pricing/`, `I/`=`…/inventory/`, `BS`=`…/buylist/buylist.service.ts`, `A/`=`frontend/…/(admin)/admin/`; líneas de `78b592d5`.

## Regla (`on`)
1. **Un lector.** `evidenceBuyRef` (`BS:1082`, ya devuelve `bountyPaused`) y `loadBuyEvidence` (`BS:1111`) se MUEVEN, mismo cuerpo, a `P/buy-reference.ts`; `buylist` y consolas los llaman (reglas 1, 2, 4, 4b de `_EVIDENCIA_L4`). `capUnanchored` (`BS:10828`, §MESA-VERSION) usa el movido; su `read` de `:10849` solo pregunta si hay fila y se queda. `BuyLineDecision` (`BS:923`) expone `bountyPaused` sin cambiar montos (lo necesitan la mesa y «Precios por revisar»).
2. `composeVariantPricing` (`P/variant-pricing.ts:171`) recibe aparte la referencia de compra, **solo para la cara de compra**. En pausa calcula con el bounty apagado (el precio a mano sigue) y conserva `enabled` y `priceCents`.
3. **Aditivos, ausentes si no aplican** (siempre en `off`/`shadow`): `buy.noVerifiedPrice` (sin ancla o ilegible) · `buyNoVerifiedPrice:true` en cada combinación de `GET …/versions` y de la consulta del lote, **solo `super_admin`** (precisa AL-17) · `bounty.paused` (`payoutCents:null`) · `bounty.cappedByAnchor` (topado y ancla < mercado) · estado `en_pausa` (`P/bounty-state.ts:20`; tras `invalida`, antes de `activa`; grupo de atención) · `counts.en_pausa` (solo > 0) · `suggestion.bountyPaused`.
4. Una lectura en lote por petición (la consulta del lote: una para todas las cartas). Fallo ⇒ `200` en pausa, señal `compra`.
5. **Llave y orden.** Llave: (carta, acabado); liga o patrón, (producto, `refFinishOf`); liga que hereda (`inheritsBase`), la de la normal. Primero el ancla, después el % de español. ⛔ Nunca comparar un mercado ya en español contra un ancla en inglés (el alta por foto lo recibe así, `I/inventory.service.ts:1745`: ahí el tope es ancla × %).
6. **El precio a mano no se pierde sin mercado comprobado.** `buySuggestedFor` (`I/inventory-versions.service.ts:287`) no sale por `R == null` (`:297`) antes de mirar el precio a mano (solo inglés sin liga).

## Superficies (hoy en `on`, sin ancla ⇒ después)
| Servidor · pantalla | Hoy | Después |
|---|---|---|
| Binder `I/master-set.service.ts:1211` · `components/master-set/VariantPriceConsole.tsx:129,282,617`, `MasterSetBinder.tsx:971` | Compra sobre crudo; bounty pagando | Vacía o a mano; «En pausa», nunca «rebasado» ni «precio explícito» |
| Bounties `P/admin-bounties.service.ts:256` · `A/m2/bounties/` | «Activos» | `en_pausa` |
| Controles `P/variant-controls.service.ts:556` · mismo panel | Como binder | Como binder. `BOUNTY_BELOW_RULE` (`:527`) usa esa referencia (sin ancla ⇒ se acepta, en pausa) |
| Versiones `I/inventory-versions.service.ts:287` (`GET …/versions`) · `A/m1/QuickAdd.tsx:170` (es, liga, patrón) | Sugiere sobre crudo | Regla 5; sin ancla `null` |
| **«Alta por lote»** mismo decisor (`:184`, `previewMany` `:230`) · `A/m1/alta/lot.ts:260` | Prellena sobre crudo o bounty | Ver su sección |
| «Comprar» `A/m1/VariantDrawer.tsx:344` → `QuickAdd.tsx:170` | Prellena el bounty | Ver «Altas» |
| Foto `…/photo/photo.service.ts:460`, `I/inventory.service.ts:2217` · `A/foto/AltaCard.tsx:89` | Costo 70 % del crudo (al operador, sin verlo) | 70 % del menor entre mercado y ancla (regla 5); sin ancla `buy:null`; sin mercado, como hoy |
| Mesa `BS:5139` · `A/m5/BuylistDecisionDesk.tsx:214` | `bountyActive:true` sin precio; aconseja con su meta | `bountyActive:false`, `bountyPaused`, regla `variant_cap` |

**S2 medido (2026-12-26):** los cinco nombres, 79 líneas sin pruebas (45 servidor, 34 pantalla). Lo que no está arriba es motor (`common/`), tipos, simulados, comentarios o sellado con `null`. **Con otros nombres:** reposición en bóveda (ver «Fuera»); export `I/inventory.service.ts:4982` (solo el precio a mano guardado) y cotizador de foto (motor de la buylist, ya en L4): no son superficies.

## Altas
- **«Comprar»:** prellena lo que dé el servidor: comprobado; si no, a mano; si no, **vacío** (hay que teclear, como hoy). El servidor **no rechaza ni recorta** lo tecleado.
- **Foto sin ancla, visible para el dueño:** con «Activa», el alta por foto del operador de una carta sin precio comprobado **no guarda** (`422 PHOTO_MARKET_UNAVAILABLE`, `I/inventory.service.ts:2215`, `details.reason:'no_verified_price'`; rechaza el envío entero); se da de alta por «Alta por lote». Cuántas cartas, en producción: **NO MEDIBLE hoy**.
- **Foto, súper-admin sin ancla:** teclea el costo. `AltaCard.tsx:96` hoy solo lo exige si falta el **mercado**: pasa a exigirlo también con `buy:null` (sin esto el botón se activa y el servidor contesta 422).
- **Foto, súper-admin con ancla:** `COST_ABOVE_MARKET` (`:2208`) compara contra el menor (regla 5), no el crudo; `details.marketCents` = ese monto y, si es el ancla, `reason:'above_verified_price'`. Confirmación, no bloqueo. Sin ancla, contra el mercado como hoy.

## «Alta por lote» (entra; precisa AL-11 y AL-17 de `API_CONTRACT_ALTA_LOTE.md`)
Mismo lector y llave que la fila «Versiones»: el navegador solo pinta `buySuggestedCents`.
| Línea de «Compra» | Súper-admin | Operador |
|---|---|---|
| Precio comprobado | Sugerido sobre la referencia de compra (bounty incluido, topado), rótulo «sugerido» | Vacío y obligatorio, como hoy |
| Sin comprobar, sin precio a mano (también bounty en pausa) | Vacío, «falta», nota; «Subir» apagado | Igual que hoy, **sin nota** |
| Sin comprobar, con precio a mano (también bounty en pausa) | A mano, con la nota; editable | Igual que hoy |

- La nota sale con `buyNoVerifiedPrice`, sin regalo y sin costo tecleado. No va a «Revisa primero» como aviso nuevo (ya lo da «Falta lo que pagaste.»).
- **«Se venderá en» y «se venderán en» no cambian:** salen de la decisión de venta (§EVIDENCIA-L6); una línea puede tener venta y no tener sugerido. **«pagaste»** suma lo que muestran los campos.
- **Aportación:** sin cambio y sin nota (la pone la tienda; ver «Fuera»). «Poner el costo de la primera a todas» sigue igual (AL-13: primera vacía vacía las demás).
- **Guardado:** nada nuevo en `localStorage`; la marca llega con la consulta y no se guarda. Rigen AL-11 (operador sin sugerido ni mercado) y AL-27.

## «Precios por revisar» (entra)
Línea sin ancla, **con mercado crudo** y sin precio: no abre ni cierra entrada `no_market` (`createRequest`, `BS:2856`; enmienda 4b), que no la desbloqueaba. Sale sola al volver la señal; antes, monto a mano en la mesa (o en la carta, solo la normal).

## Textos (es / en)
- `bounties`: chip `counts` (`es.json:6311`) «EN PAUSA {count}» / «PAUSED {count}»; `group` (`:6331`) «EN PAUSA {count}» / «PAUSED {count}» (ver «Tras construir»); `state` (`:6355`) «EN PAUSA» / «PAUSED».
- `en_pausaAria` (ficha y Bounties): «En pausa: este bounty tiene precio, pero hoy la carta no tiene precio comprobado. No paga ni aparece en Top Bounties. Vuelve solo; mientras, puedes fijar la compra a mano.» / «Paused: this bounty has a price, but today the card has no verified price. It pays nothing and isn't in Top Bounties. It resumes by itself; meanwhile you can set a manual buy price.»
- «Comprar» y «Alta por lote» (`admin.lot.noVerifiedPrice`): «Sin precio comprobado hoy: escribe lo que pagaste.» / «No verified price today: enter what you paid.» En «Comprar», con el campo vacío sustituye a `buy.helper.none` y a `buyNoSuggestionVersion` (`es.json:9715`); con precio a mano va además de su ayuda.
- Foto, operador: «Sin precio comprobado: súbela con «Alta por lote» y escribe lo que pagaste.» / «No verified price: add it with “Batch intake” and enter what you paid.» («Alta por lote», `es.json:9561`; el operador la tiene, AL-1.)
- Foto, súper-admin sin ancla: «Sin precio comprobado: teclea el costo.» / «No verified price: enter the cost.»
- Foto, súper-admin sobre el ancla: «El costo está por encima del precio comprobado.» / «The cost is above the verified price.»
- Mesa: «Bounty en pausa: sin precio comprobado.» / «Bounty paused: no verified price.»
- `cappedByAnchor` (y aria): «Se pagan {amount} · topado por el precio comprobado» / «Pays {amount} · capped by the verified price».

## Salida de la mesa (L4-Q4 y L4-Q5; lote anterior, fuera de este)
Versión recibida sin precio y «No llegó» que llega en menor: §MESA-VERSION (`API_CONTRACT_MESA_VERSION.md`), lote propio que va antes. Medido: `manualPriceOpen` solo lee el modo; `planReappeared` decide con lo congelado y `capUnanchored`; `manualVersionPlan` usa lo tecleado. Ninguno abre otra lectura de la referencia.

## Supuestos (medir ANTES; si fallan, PARAR)
- S1 `backend`: `I/` y `P/` inyectan `PriceEvidenceService` sin ciclo (leído: `pricing.module.ts:141` lo exporta; arranque NO MEDIDO).
- S3 `qa`: `vault_operator` entra a «Alta por lote» y sube una compra con `on`.
- S4 `backend`: en patrón, (producto interno, `refFinishOf`) lee la misma fila de evidencia que el cotizador.
- S5 `backend`: la consulta de 200 cartas con evidencia sigue en p95 ≤ 2 s y sus consultas no crecen por carta (AL, M1).
- S6 `backend`: las pruebas de «Alta por lote» y de foto pasan sin cambiar ningún `expect`.

## Historia previa (declarado; sin backfill)
Si el modo estuvo en `on` antes, pueden quedar costos sin comprobar y entradas `no_market` abiertas; no se sabe cuáles. Un costo alto sube el piso de la pieza (puede frenar su venta; no paga más). La entrada cierra cuando otra solicitud de esa versión cotiza; otro cierre, NO MEDIDO. Una subida a medias de «Alta por lote» conserva el costo confirmado antes de la pausa (AL-27).

## Aceptación (mercado 74160, bounty 50000000, a mano 55000; `on`, corte con `buyAnchorUsdCents` null salvo 3, 5, 12, 13, 15)
1. Binder, Bounties, controles: compra `null`, `en_pausa`, ningún pago 50000000; `priceCents`, `market`, `sell` intactos. Rojo: compra con crudo.
2. A mano 55000 ⇒ efectivo 55000 y pausa visible. Rojo: la pausa borra el override.
3. Con ancla A: consola = cotización; `versions[]` parte de A. Rojo: `.guard` crudo.
4. Ilegible o sin tipo de cambio ⇒ `200`, como 1. Rojo: `500` o crudo.
5. Foto, operador: sin ancla `422`, 0 piezas; A < 74160 ⇒ costo 70 % de A. Rojo: crudo en `I/inventory.service.ts:2217`.
6. Navegador: «Comprar» vacío con el texto, no guarda sin monto; 55000 ⇒ costo 55000. Rojo: prellenar el bounty.
7. e2e `decision-table`, bounty en pausa con meta ⇒ `bountyActive:false`, `variant_cap`. Rojo: override crudo.
8. Solicitud sin ancla ⇒ 0 `PendingPriceEntry`. Rojo: sin la condición.
9. `off`/`shadow`: como antes (mismas claves), 0 lecturas de `PriceEvidence`. Rojo: no mirar el modo.
10. Binder y Bounties: 300 variantes, las consultas de evidencia de 5. Rojo: leer en bucle.
11. Guardar bounty sin ancla ⇒ `200` con `paused`. Rojo: validar contra crudo.
12. Foto, súper-admin, A < costo ≤ 74160 sin confirmar ⇒ `400 COST_ABOVE_MARKET`, 0 piezas; confirmado, guarda. Rojo: contra crudo.
13. Consulta del lote y `GET …/versions`, súper-admin: mismo sugerido; con ancla parte de A; sin ancla y sin a mano `null` + `buyNoVerifiedPrice`; sin ancla con a mano ⇒ 55000, también si no hay mercado; operador, ninguna de las dos claves. Rojo: crudo, 50000000, o se pierde el a mano (`:297`).
14. Navegador, «Alta por lote» sin ancla: súper-admin, costo vacío, «falta», nota y «Subir» apagado; teclea 40000 ⇒ se crea con 40000; operador, pantalla igual que hoy. Rojo: campo prellenado o nota al operador.
15. Foto en español, mercado inglés 100000, ancla 50000, español 75 % ⇒ costo 26250. Rojo: 35000.
16. Navegador, foto, súper-admin, con mercado y sin ancla: no confirma sin teclear costo. Rojo: `AltaCard.tsx:96` como hoy.

## Pruebas previas, reversa, AUTO
Ningún `expect` cambia; solo el tipo de `counts()` en `bounty-view-model.test.ts:39`; dependencias nuevas `@Optional`. Otra roja ⇒ PARAR. Reversa: revertir la PR. AUTO: se calcula en cada lectura, sin job; dato dudoso ⇒ pausa sola.

## En compuerta
`qa` (es/en, 390/1280, `on`): cada fila; «Comprar», «Alta por lote» y foto de punta a punta por rol; `off` igual. `seguridad-lead`: consola fuera de la tabla; altas con costo sin comprobar; dinero por rol en `versions` y consulta del lote; mover el lector no cambia pagos.

## Pregunta al dueño (rige el defecto)
- ¿Impedir que se anote una compra por más de lo que la tienda pagaría hoy? **No**: se anota lo que se pagó.
- Al crear una pieza nueva para reponer a un cliente, el costo se anota solo como «70 % market» (tu regla), aun sin precio comprobado. ¿Toparlo también? **No**: nadie paga con esa cifra y la pieza es del cliente.

## Fuera
- «Aportación» (P-19), también en «Alta por lote», anota el % del mercado **sin comprobar** (el operador ni lo ve): no es pago; puede inflar costo y piso. `arquitecto`, 2027-01-31.
- Reposición en bóveda (`vault-remedy.service.ts:235,382` · `A/vaults/[userId]/PaidUnassignedBlock.tsx:150`): sigue al 70 % del mercado (pregunta de arriba).
- Venta: §EVIDENCIA-L6.

## Tras construir (2026-12-26; pantalla y, al final, servidor)
**Cambian** (claves de `admin.m2.bounties`):
- **«PAGAMOS» en pausa:** el precio configurado se queda y debajo, a la vista, `row.payoutPaused`: «El bounty no paga · sin precio comprobado» / «Bounty not paying · no verified price», con el aspecto de «topado». Dice «el bounty» porque con precio a mano la carta sí se compra. La ficha ya lo dice en su aviso: igual.
- **Frase del grupo:** con `counts.en_pausa`, `group.attentionHintPaused` en vez de `group.attentionHint`: «Están encendidos y no pagan premium. Los que están en pausa vuelven solos; rebasados y sin precio piden una decisión.» / «These are on and paying no premium. Paused ones resume by themselves; outbid and no-price ones need a decision.» Sin la clave, la de siempre.
- **Cabecera:** `group.en_pausa` pierde el punto medio: «EN PAUSA {count}» / «PAUSED {count}», contado como los otros dos.

17. es/en, 390/1280: toda fila `en_pausa` (con o sin precio a mano) enseña precio y `row.payoutPaused`; las demás no. Rojo: la cifra sola.
18. Con pausados, `attentionHintPaused`; sin `counts.en_pausa`, `attentionHint`. Rojo: «Cada uno pide una decisión» sobre un pausado.
19. Cabecera «ATENCIÓN · REBASADOS 0 · SIN PRECIO 1 · EN PAUSA 3». Rojo: «EN PAUSA · 3».

Cambian de `BountiesView.test.tsx` (pruebas de este lote): `:1716` y `:1725`, a «EN PAUSA 1» / «PAUSED 1».

**Ratificado tal como quedó:**
- Con pausados y 0 rebasados y sin precio, no se enuncia «SIN REBASADOS» ni frase sustituta.
- «Comprar»: la nota es solo del súper-admin; el operador ve el campo vacío y su ayuda de siempre.
- Binder: «En pausa» / «Paused» (`admin.bounty.paused`).
- «Alta por lote»: el sugerido que sale del precio a mano conserva «sugerido», junto a la nota.

### Servidor (tras construir, `d0166e2b`)
**Cambia: patrón en el alta por foto** (la pantalla manda solo el código). El mercado de la línea es el **del patrón elegido**, el mismo que su ancla; por código o por `cardProductId` sale igual. Hoy se lee el de la reverse normal (`photoMarketCentsOfLine` no recibe el patrón): el costo que se anota es el de otra versión y no el que ve el súper-admin. Patrón sin mercado ⇒ como «sin mercado», sin tomar el de la normal. Rige en todo modo (excepción al criterio 9) y también para `COST_ABOVE_MARKET`; sin backfill.

20. Foto, operador, patrón solo por código, mercado del patrón 8220 y de la reverse normal 1000, ancla del patrón ≥ 8220 (o `off`) ⇒ costo 5754; ancla 6000 en `on` ⇒ 4200; mismo resultado por `cardProductId`. Rojo: 700. Ningún `expect` existente cambia (BALL-23, `photo.e2e-spec.ts:944`, teclea 100).

**Ratificado:**
- Regla 6, precisada (`GET …/versions`, consulta del lote): sin referencia se sugiere el precio a mano solo en pausa, o sin mercado y sin bounty encendido. Con bounty encendido, sin mercado y sin fila de evidencia: sin sugerido, como antes (ahí el cotizador paga el bounty completo; conducta previa).
- `bounty.cappedByAnchor`: también con el pago topado por el ancla y sin mercado.
- Binder con «Promos de la colección»: dos lecturas de evidencia; el criterio 10 pide que no crezcan con las variantes.
- Foto en español, liga o patrón: el «mercado» puede llegar ya topado por el ancla de venta (§EVIDENCIA); el 70 % **puede anotar menos** que la regla 5 leída a la letra, nunca más.
- `?state=en_pausa` se acepta en todo modo y figura en `allowed` del `400`; fuera de `on` no devuelve filas.
- `price_desc`: el bounty en pausa ordena por su precio configurado, como el rebasado.
- `422 PHOTO_MARKET_UNAVAILABLE` con `reason:'no_verified_price'` también al súper-admin que no teclea costo (rechaza el envío; con costo, guarda).
