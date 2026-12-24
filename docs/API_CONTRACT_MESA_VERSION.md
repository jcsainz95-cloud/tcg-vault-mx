# §MESA-VERSION · La mesa paga la versión que llegó sin precio (L4-Q4; 2026-12-24; `buylist`; SIN migración)
Se construye en el lote §CONSOLAS-ANCLA; condición para «Activa» y antes de 2027-01-31. `BS` = `backend/src/modules/buylist/buylist.service.ts`, líneas de `24b51476`.
## Regla (solo `on`)
1. **Salida:** «Bajar precio» (`POST /admin/buylist/items/:itemId/revise-price`, mismo cuerpo y rol) acepta el monto tecleado cuando la versión recibida da `422 VERSION_PRICE_UNAVAILABLE` `no_price`, venga de donde venga (`BS:10393,10409,10411,10415-10422,10441-10484`). Solo línea `raw`, comprada en la oferta y sin resolver. Se atrapa solo ese error, en `BS:10826` y `:10847`.
2. **No se abre:** `wrong_card` (`:10409,10412`); aprobar, aprobar en español y recibir siguen en `422` (`:9149,8100`); ajustar, `409`; fuera del ciclo de oferta (`:10752`).
3. **Topes:** menor que lo ofertado (`REVISION_NOT_LOWER`, `:10764`, y el CAS `:10863`); solo paga con el «sí» del vendedor (7 días; el silencio no acepta). Lo enviado queda como `receivedBreakdown.finalOfferCents`: después solo baja (`OVER_VERSION_CAP`; criterio 14 de `_EVIDENCIA_L4` intacto).
4. **Bounty** (`HECHOS.md:28-29`): la salida no lo lee ni prellena. En pausa no paga; con bounty, sin mercado y sin evidencia la versión SÍ tiene precio (bounty completo) y no hay `422`.
5. **Registro:** `receivedLanguage`/`receivedCardProductId` = lo que llegó; desglose `source:'received'`, mercado y castigo `null`; `offeredPriceCents` intacto; `revisionReasonCode:'version_mismatch'` **sea cual sea el motivo enviado**; la nota, si viene, se guarda. La bitácora (`admin-buylist.controller.ts:724`) suma lo recibido.
6. **Correo:** el de `version_mismatch` («llegó como X y declaraste Y»), nunca «otra carta»; si hay nota, la añade. Los nombres salen de lo recibido, no de la fila leída antes de escribir (`:10892`).
7. **Repetición y carrera:** versión ya escrita e igual ⇒ no se recotiza ni da `422`: rige lo guardado. Si `writeReceivedVersion` responde `applied:false` dentro de la transacción de una salida manual ⇒ `409 CONFLICT` `CONCURRENT_UPDATE`.
## Aviso y textos (es / en)
Aprobar responde el mismo `422` más `details.manualPriceAllowed:true` (aditivo; solo si la regla 1 aplica). Con la marca:
- Fila (en vez de `version.errors.unavailable`): «No hay precio para la versión que llegó. Si es la misma carta en otra versión, usa «Bajar precio»: escribe lo que pagas por ella y el vendedor decide. Si es otra carta, usa «Carta distinta».» / «No price for the version that arrived. If it's the same card in another version, use “Lower price”: enter what you'll pay and the seller decides. If it's a different card, use “Different card”.»
- Panel «Bajar precio»: «Lo que envíes queda como tope de esta carta: después solo se puede bajar.» / «What you send becomes this card's ceiling: it can only go lower afterwards.»
Sin la marca, textos de hoy.
## Aceptación (`on`; mercado 74160, bounty 50000000; liga declarada con ancla y oferta O, en `qa` 6112; llega normal sin ancla)
1. Aprobar ⇒ `422` con marca, 0 escrituras. Bajar 3000 ⇒ `200`, `ajustada`/`pending`, campos de la regla 5. Rojo: no atrapar `no_price`.
2. El vendedor acepta ⇒ `approvedPriceCents` 3000; la pieza entra como normal con costo 3000. Rojo: escribir la liga.
3. O, 74160 o 50000000 ⇒ `422 REVISION_NOT_LOWER`, 0 escrituras. Rojo: admitir ≥ O.
4. Tras 1: 2000 pasa; 4000 ⇒ `422 OVER_VERSION_CAP` (tope 3000); con la baja viva, aprobar ⇒ `409 VERSION_MISMATCH_PENDING`. Rojo: no guardar el desglose.
5. Motivo `condition_mismatch` o `wrong_card` ⇒ se guarda `version_mismatch`; correo y portal dicen «Inglés» contra «Inglés · De liga», sin «otra carta». Rojo: guardar el motivo enviado.
6. Dos bajas a la vez (3000 y 4000, sin versión escrita) ⇒ una `200` y una `409`; monto = tope. Rojo: ignorar `applied:false`.
7. Producto de otra carta ⇒ `wrong_card`; `off`/`shadow`: aprobar y bajar como hoy, sin marca. Rojo: no mirar el modo.
8. Navegador es/en 390/1280: del `422` a la propuesta enviada, solo con lo que dice la pantalla.
## Supuestos (medir ANTES; si alguno falla, PARAR)
S1 Tras `receive` sin `items`, la mesa elige la versión en la fila y la pantalla no obliga a elegirla al recibir. S2 Portal, correo y mesa pintan el desglose sin mercado sin ningún «MX$0.00». S3 Con patrón, los dos nombres de versión del correo difieren. S4 Ningún otro camino de «aceptar», recordatorio o alta recotiza la versión escrita y da `422`.
## Pruebas, compuerta, reversa, AUTO
No cambia ningún `expect` (criterio 12 de `_EVIDENCIA_L4` y `buylist-es-f3`/`f4` afirman `422` en recibir o aprobar; `M5View.received-version.test.tsx:64` no lleva marca). Se añaden pruebas; otra roja ⇒ PARAR.
`qa`: 1 a 8 y los pasos del hallazgo. `seguridad-lead`: pagar ≥ O por cualquier orden de actos (repetir, rechazar, vencer, `off` después), carrera de 6, abrir `wrong_card`, monto por `vault_operator`.
Reversa: revertir la PR; las bajas ya enviadas siguen su curso. AUTO: sin job nuevo; lo vence el barrido de 7 días existente; sets y versiones salen del catálogo.
## Pregunta al dueño (rige el defecto)
¿Basta con que quien atiende la mesa ponga ese precio (nunca más de lo ofrecido y con el «sí» del vendedor), sin pedírtelo a ti? **Sí**.
