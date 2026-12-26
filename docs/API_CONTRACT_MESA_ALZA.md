# §MESA-ALZA · Ningún alza se aprueba sin ver la cifra ni por encima del tope de quien atiende (2026-12-26; `buylist`; SIN migración)
Lote propio sobre §MESA-VERSION. `BS` = `backend/src/modules/buylist/buylist.service.ts`; `ADM` = `…/m5/` de la pantalla (`frontend/src/app/[locale]/(admin)/admin/m5/`). No cambia cuánto se cotiza, ofrece ni vale cada versión.
**Las líneas de código de abajo son de `283eed78`: buscar por nombre** (las de `es.json`, al día). En `938df98a`: `itemDecision` `BS:9064` (`inOfferCycle` 9141, monto `effective` 9370-9409, CAS `...seen` 9445-9463), `throwItemDecisionConflict` (`DecisionSnapshot`, `BS:870`), `assertPersonaCap` 7638, `reviseItemPrice` 11214; bitácora `admin-buylist.controller.ts:684-731`; `decisionMutation` en `ADM M5View.tsx:525`.

## El problema (en `/admin/m5`; los tres ya existían)
1. **PC-S1** (`seguridad-lead`, medido 1/1): tope 2000, línea de 1667; `vault_operator` marca una versión más cara y queda `aprobada` en 450000. El tope solo se compara al ofertar, al previsualizar y al marcar «en persona» (`BS:4537,5564,7273,7679`), nunca al aprobar (`BS:9392-9420`).
2. **PC-Q1** (`qa`, medido en navegador): pactado 2080, se marca «Normal», el botón dice «Aprobar al pactado», la barra enseña 2080 y queda en 30000.
3. **«No llegó» que llega más cara** (no medido): `planReappeared` la deja seguir a `approve` (`BS:9218-9235`) y paga la versión sin aviso.

## Regla
`P` = pactado de la línea: `offeredPriceCents` con oferta enviada; sin oferta, `quotedPriceCents` (o 0). `A` = monto que esta decisión guardaría. **Alza** = `A > P` y `A` > lo ya aprobado en esa línea (`approvedPriceCents` o 0).
1. **Un solo tope, el mismo de ofertar:** bruto de la SOLICITUD `> BUYLIST_OPERATOR_OFFER_CAP_CENTS` (borde inclusivo, solo `vault_operator`). Se reusa `assertPersonaCap` (`BS:7676`).
2. **Bruto que se compara** = bruto ofertado (`offerGrossCents`; sin oferta, `quotedTotalCents`) `+ (A − P)` de esta línea `+` la suma de lo que cada OTRA línea ya tiene por encima de su `P`. «Tiene» = `approvedPriceCents`; si es `null`, la versión recibida escrita, solo si la línea no está `rechazada` ni con baja pendiente o aceptada. **Nunca resta** (rechazar o bajar otra carta no abre espacio): el orden de los actos no lo rodea. Con oferta, las no compradas (`offerDecision: 'skip'`) no suman: nunca se pagan.
3. **Solo se mira en un alza.** Aprobar al pactado, bajar, rechazar o repetir un monto ya aprobado no se bloquean, aunque la oferta supere el tope (ya la autorizó el súper-admin). Con la oferta sobre el tope, todo alza del operador se bloquea.
4. **Dónde:** `PATCH /admin/buylist/items/:itemId/decision` (`approve` y `adjust`, con o sin oferta, con o sin `received*`, también versión ya escrita y línea «No llegó») y `POST /admin/buylist/:id/receive` con `items` (`A` = lo que vale lo recibido; todas sus líneas suman juntas), porque su correo promete el monto (`BS:8154-8192`). El operador que repite un `receive` con un alza escrita y sin aprobar, sobre su tope, también recibe `403` (sin `items`, `200`). Todo llamador DEBE pasar quién atiende (`ctx`/`persona`): sin él no hay tope ni confirmación.
5. **Con candado:** con `A > P`, las líneas se leen y se comparan DENTRO de la transacción que bloquea la solicitud (`BS:9460,9553-9562`; en `receive`, después de su `updateMany`, `BS:8161`). Si falla, se deshace todo: ni versión, ni monto, ni total, ni correo, ni bitácora. El dial se lee antes.
6. **Confirmación, para TODO rol:** un alza por `approve` exige `expectedApprovedCents === A` (entero, opcional en el DTO; `whitelist` lo borra si no se declara). Ausente o distinto ⇒ `409`. **Única excepción: lo que se guarda ES lo tecleado**, o sea fuera del ciclo (`inOfferCycle` falso, `BS:9166`), sin baja aceptada y con `approvedPriceCents` en el cuerpo (`BS:9395-9402`). Dentro del ciclo o con baja aceptada, mandar `approvedPriceCents` no exime: no gobierna lo guardado. Con oferta ya era `422 OFFER_PRICE_IMMUTABLE`.
7. **Cómo lo termina el súper-admin:** abre la solicitud, elige la versión en la fila (no quedó escrita) y aprueba confirmando. No hay estado nuevo: la línea sigue sin veredicto y `pay-spei` ya la frena (`ITEMS_NOT_DECIDED`). **Excepción a la regla AUTO:** no sale aviso automático; quien atiende se lo dice. Costo: esa solicitud no se paga hasta que el dueño actúe.
8. **«No llegó» más cara:** sin regla propia, la cubren 1 a 6. La que vale menos sigue la regla 8 de §MESA-VERSION.
9. **Modos:** igual en `off`, `shadow` y `on`.
10. **Con la regla 12 de §MESA-VERSION.** Orden: comprobaciones de hoy, `409 CONCURRENT_UPDATE`, `403`, `409 PRICE_INCREASE_NOT_CONFIRMED`. La baja vista (regla 11) va antes de las comprobaciones de versión recibida: con vista vieja gana su `409`. En la misma transacción con candado: (i) releer las líneas; (ii) escribir con el CAS; (iii) solo si casó, evaluar `403` y `409` con lo de (i), incluido el `approvedPriceCents` de esta línea para saber si es alza; el `throw` lo deshace todo. **Lo confirmado es lo escrito:** el mismo `A` se compara con `expectedApprovedCents` y se guarda, y el CAS exige que no cambiara aquello de lo que salió.
11. **La baja que la persona vio** (MV-Q14). `approve` admite `expectedRevisionProposedAt?: string | null` (ISO; declararlo en el DTO): el `revision.proposedAt` de la baja viva que la pantalla mostraba, o `null` si no mostraba ninguna. Antes de cualquier escritura: `null` con baja viva, o una fecha que no sea la de la baja de la línea en estado vivo o `cancelled` (repetir ⇒ idempotente), ⇒ `409 CONFLICT` `CONCURRENT_UPDATE`, 0 escrituras, 0 correos. Ausente ⇒ como hoy. El CAS suma `revisionProposedAt` (comparar por instante, no por objeto).
12. **La bitácora de «Bajar precio» anota lo guardado** (MV-S9): en `buylist.item.revise_price`, `revisedPriceCents` y `reasonCode` son los que ESTE acto dejó en la línea (p. ej. `version_mismatch` en la salida a mano), no los enviados.

## Respuestas y errores (orden: los de hoy, incluido `APPROVED_PRICE_CAP_EXCEEDED`; luego `409 CONCURRENT_UPDATE`; luego `403`; luego `409` del alza)
- `403 OVER_OPERATOR_CAP` `details:{ itemId, grossCents, capCents, agreedCents, approveCents }` (`grossCents` = regla 2; en `receive`, `itemId`/`approveCents` de la primera línea en alza).
- `409 PRICE_INCREASE_NOT_CONFIRMED` (nuevo) `details:{ itemId, agreedCents, approveCents, payout }`. `payout:{grossCents,shippingFeeCents,netCents}` = `projectPayoutNetCents(líneas, {itemId, priceCents: A})` (`buylist-payout.ts:160`), leído en la misma transacción; `null` sin oferta.
- El operador ve por aquí lo que vale la versión de ESA línea y el neto proyectado; lo ofertado y su tope ya los recibe.

## Señales para la pantalla (no calcula dinero)
- **Antes del primer toque:** con lo elegido distinto de lo declarado (la condición `differs`, `ADM ReceivedVersion.tsx:123`), el botón deja de decir «al pactado» y el aviso dice que verá la cifra.
- **`409`:** en la fila, el aviso con `approveCents` y `agreedCents`, y el botón cambia a «Aprobar y pagar {amount}», que reenvía la MISMA elección con `expectedApprovedCents`. Bajo la barra «Bruto − Envío = Se deposita», que conserva sus cifras, una línea aparte con `payout`. Sin barra (`recibida`), el neto va en el aviso, con la misma frase.
- Cambiar la elección, recargar o recibir otra respuesta borra aviso, cifra y línea. Un segundo `409` las sustituye: nunca reenvía solo.
- **`403`:** aviso en la fila con sus cifras; sin botón de confirmar y, tras un «Aprobar», el de esa fila apagado hasta cambiar la elección o recargar. No usar el texto de «en persona» del mismo código (`es.json:5270`).
- Versión ya escrita más cara (por API, o tras «Bajar precio» sobre una versión más cara): el botón sigue «al pactado» y basta el mismo flujo desde el `409`, que no guarda nada. Límite: si además retira la baja, su correo dice que se paga el precio ofrecido, y se paga más.
- Todo `approve` envía `expectedRevisionProposedAt` (regla 11), también el de confirmar.
- **`409 CONCURRENT_UPDATE`** al decidir (`approve` o `adjust`): recarga como `refresh()`, borra aviso y cifra del alza y muestra en la fila `errors.cardChanged`. Si tras recargar esa fila ya no está a la vista (la solicitud salió de la pestaña o de las vivas), muestra arriba de la lista, como advertencia (`role="alert"`, no el verde de éxito), `errors.cardChangedGone`. Nunca reenvía solo.

## Textos (`frontend/messages/{es,en}.json`)
| Dónde | es | en |
|---|---|---|
| Botón con versión distinta: nueva `actions.approveArrived`; `actions.approve` (`es.json:4648`) no cambia, sigue para lo declarado | «Aprobar lo que llegó» | «Approve what arrived» |
| Igual, con baja viva: nueva `actions.approveArrivedCancels`; `actions.approveCancels` (`es.json:4652`) no cambia | «Aprobar lo que llegó (retira la baja)» | «Approve what arrived (withdraws the reduction)» |
| Insignia con `approvedPriceCents > offeredPriceCents`: nueva `status.approvedArrived` (hoy diría «al pactado») | «Aprobada por lo que llegó» | «Approved for what arrived» |
| Sustituye `errors.manualNotApplicable` (`es.json:4718`; y la frase citada en la regla 9 de §MESA-VERSION) | «No se envió nada: el precio escrito a mano ya no aplica a esta carta. Cancela y aprueba la carta otra vez.» | «Nothing was sent: a hand-entered price no longer applies to this card. Cancel and approve the card again.» |
| Sustituye `errors.notCheaper` (`es.json:4719`) | «No se propuso ninguna baja. Recarga la solicitud. Si la carta sigue marcada «No llegó», lo que llegó no vale menos que lo ofrecido: apruébala. Si ya cambió, revisa cómo quedó antes de decidir.» | «No reduction was proposed. Reload the request. If the card is still marked “Not received”, what arrived is not worth less than the offer: approve it. If it has changed, check its current state before deciding.» |
| Nueva `admin.m5.flow.f2.revise.errors.cardChanged` | «Esta carta cambió mientras la mirabas y no se guardó nada. Ya se actualizó: revísala antes de volver a decidir.» | «This card changed while you were looking at it and nothing was saved. It has been refreshed: check it before deciding again.» |
| Nueva `errors.cardChangedGone` (mismo sitio) | «No se guardó nada: la carta cambió mientras la mirabas y su solicitud ya no está en esta pestaña. Revisa dónde quedó antes de volver a decidir.» | «Nothing was saved: the card changed while you were looking at it and its request is no longer on this tab. Check where it went before deciding again.» |
| Sustituye `version.mismatch` (`es.json:4670`) | «Distinto de lo declarado ({declared}): al aprobar se vuelve a valorar. Si vale menos, el vendedor decide en 7 días; si vale más, verás cuánto antes de pagarlo.» | «Differs from declared ({declared}): approving re-prices it. If it is worth less, the seller decides within 7 days; if it is worth more, you'll see how much before paying it.» |
| Aviso `409` | «Llegó una versión que vale más: por esta carta se pagarán {amount} (pactado {agreed}).» | «The version that arrived is worth more: this card will be paid at {amount} (agreed {agreed}).» |
| Botón `409` | «Aprobar y pagar {amount}» | «Approve and pay {amount}» |
| Línea bajo la barra | «Si apruebas el alza: {gross} − {fee} = se depositarían {net}» | «If you approve the increase: {gross} − {fee} = {net} would be deposited» |
| Aviso `403` | «Esta carta se pagaría en {amount} (pactado {agreed}). Para tu tope la solicitud cuenta {gross} y tu límite es {cap}. No se guardó nada: pídele al dueño que la apruebe.» | «This card would be paid at {amount} (agreed {agreed}). Against your limit the request counts {gross} and your limit is {cap}. Nothing was saved: ask the owner to approve it.» |

## Bitácora (`admin-buylist.controller.ts:684-695`)
Toda `buylist.item.approve|adjust` con éxito guarda en `after`: `sellRequestId`, `itemStatus`, `declaredKey`, `receivedKey` (`null` sin versión escrita), `offeredPriceCents`, `quotedPriceCents`, `approvedPriceCents` (lo GUARDADO, no lo enviado), `revisedPriceCents`, `increaseCents` (`max(0, approved − P)`), y en alza `requestGrossCents` y `operatorCapCents` (si no, `null`). Los pone el servidor; sin nombre, correo ni CLABE. Un `403`/`409` no escribe.

## Otros caminos (leídos)
Ofertar y autorizar ya tienen tope o son del súper-admin. `revise-price`, también el monto tecleado, exige menos que lo ofertado (`BS:11174`). El «sí» del vendedor paga esa baja. `restoreAcceptedPrices` solo baja. Alta a inventario no cambia lo que se paga. `pay-spei` es del súper-admin y suma lo aprobado. No vi otra escritura de `approvedPriceCents`.
**Con «Precios con evidencia» en «Activa»:** versión sin oferta congelada no sube (`BS:10783-10795`); fuera del mapa, `422` (`BS:10801-10810`); sin ancla y con señal, se topa en la cotización de hoy o `422` (`BS:10828-10880`). Sin ancla y SIN señal rige lo congelado (§EVIDENCIA-L4): ese alza existe y pasa por 1 a 6. El respaldo pre-F3 (`BS:10808-10820`) puede superar lo ofertado: también pasa.

## Supuestos (medir ANTES; si alguno falla, PARAR)
- S1 (`backend`) PC-S1 y el hallazgo 3 se reproducen en la base (`200` `aprobada` al valor de la versión).
- S2 (`backend`) Con el candado de `BS:9553` (serializable + `FOR UPDATE`) la segunda aprobación simultánea lee la primera.
- S3 (`backend`) Lista de pruebas que aprueban un alza o afirman el `after` de la bitácora.
- S4 (`backend`) La frase de «Activa» de arriba, caso por caso (solo la leí).
- S5 (`frontend`) La mesa lee `error.details`; el operador recibe `payout` en `verificacion`.
- S6 **NO MEDIBLE desde aquí** (nadie lee la base de la tienda real): si hay cuentas de operador y si hay líneas sin pagar con `approvedPriceCents > offeredPriceCents`. En la publicación se le dice al dueño: «No pudimos verlo en tu tienda. Si no tienes cuentas de operador, la parte del tope no te cambia nada hoy; la confirmación de la cifra sí la verás tú. Lo que ya estaba aprobado y sin pagar no se vuelve a revisar: mira el depósito antes de pagar.»
- S7 (`backend`; **solo informa, no para**) Sobre el código actual, diales de fábrica, súper-admin, solicitud de 250000: un alza la lleva a 320000: (a) vendedor sin INE (umbral 300000); (b) con INE, solo cruza el tope por solicitud (300000). Decir qué responden `approve` y `pay-spei` (leído, no ejecutado: `200` y se paga). Ya con el lote, repetir con operador, override del vendedor 100000 (bajo el tope del operador), solicitud de 90000 que sube a 120000.

## Aceptación (`backend` 1 a 11 y 15 a 18; `frontend` 12 a 14 y 19; tope 2000 salvo que diga)
1. Operador, línea 1667, llega 450000 ⇒ `403` con sus `details`; 0 escrituras y 0 correos; `pay-spei` sigue frenado. Rojo: quitar el tope en `approve`.
2. Súper-admin, igual caso: sin `expectedApprovedCents` ⇒ `409` sin escrituras; con otro número ⇒ `409`; con 450000 ⇒ `200` `aprobada`. Rojo: no exigir la confirmación.
3. Tope 150000, pactado 2080, llega 30000: operador ⇒ `409` y luego `200`. Rojo: aprobar sin `expectedApprovedCents`.
4. Bruto igual al tope pasa; un centavo más ⇒ `403`. Rojo: `>=`.
5. Oferta sobre el tope ya autorizada: el operador aprueba todo al pactado ⇒ `200`; un alza ⇒ `403`. Rojo: mirar el tope en toda aprobación.
6. Tope 200000, A 70000 y B 80000: rechazada B, subir A a 150000 ⇒ `403` (bruto 230000). Alzas de una en una que juntas pasan ⇒ la que cruza, `403`. Rojo: calcular solo con las líneas que hoy cuentan.
7. Dos alzas simultáneas que caben solas y no juntas, 20 rondas ⇒ siempre una `200` y una `403`. Rojo: leer las líneas fuera del candado.
8. «No llegó» que llega más cara: igual que 1 y 2; la que llega más barata, sin cambio. Rojo: saltar la reaparecida.
9. Operador, tope 200000, con oferta: A 70000 y B 80000 (bruto 150000). (a) Un solo `receive` con `items` A (llega 110000) y B (llega 100000) ⇒ `403` (bruto 210000), sin transición, versiones ni correo, aunque cada una sola cabe. (b) `receive` con `items` solo de A (110000) ⇒ `200` (bruto 190000); después `approve` de B con la versión de 100000 ⇒ `403` (210000). Rojo: no topar `receive`; topar línea por línea; en (b), ignorar la versión escrita de A (daría 170000 y pasaría).
10. Sin oferta: operador `approve`/`adjust` con monto tecleado sobre `P` y bruto sobre el tope ⇒ `403`; súper-admin pasa sin `expectedApprovedCents`. Repetir un monto ya aprobado por el súper-admin ⇒ `200` también al operador. Rojo: topar solo con oferta; topar la repetición.
11. Bitácora con las claves de arriba, al pactado y en alza. Rojo: dejar `after:{approvedPriceCents: dto…}`.
12. **Navegador** es/en 390/1280, súper-admin: elegir la versión más cara cambia el botón; primer toque ⇒ aviso, botón con cifra y línea bajo la barra; cambiar la elección los borra; confirmar ⇒ la barra da ese neto. Rojo: ignorar el `409`.
13. **Navegador**, operador sobre tope: aviso `403` con cifras, sin botón para insistir; el súper-admin lo termina solo con la pantalla. Rojo: mostrar el texto genérico o el de «en persona».
14. **Navegador**: «No llegó» que llega más cara, igual que 12. Rojo: botón «al pactado».
15. Orden forzado: un `approve` en alza lee, «Bajar precio» cambia la línea, el `approve` escribe: con la cifra, sin ella y de operador sobre tope ⇒ `409 CONCURRENT_UPDATE`, línea intacta. Rojo: evaluar `403`/`409` antes del CAS.
16. (a) Toda `200` en alza guarda `approvedPriceCents === expectedApprovedCents`. Rojo: recalcular el monto tras comparar. (b) Sin oferta, `P` 2000, línea `aprobada` en 4000 (el ×2 por línea impide más): un operador sobre el tope repite 4000 y, antes del candado, el súper-admin la deja en 3000 ⇒ `403`. Rojo: decidir si es alza con la lectura de fuera.
17. Baja viva. `approve` con `expectedRevisionProposedAt` `null`, o de antes de que otro cambiara solo monto o solo motivo (sin cruce) ⇒ `409`, baja viva. Con la fecha vigente ⇒ `200`; repetirlo ⇒ `200`. Baja ya aceptada y fecha vieja ⇒ `409`. Rojo: ignorar el campo; tratar `null` como ausente.
18. «Bajar precio» a mano enviando `condition_mismatch` ⇒ la bitácora dice `version_mismatch` y el monto de la línea. Rojo: `after` desde el `dto`.
19. **Navegador** es/en: dos pestañas; en una se cambia solo el monto de la baja; «Aprobar» en la otra ⇒ se lee `errors.cardChanged`, la fila muestra el monto nuevo y la baja sigue viva; un segundo toque, ya sobre lo nuevo, aprueba. Rojo: no recargar; no enviar el campo.

## Pruebas previas, compuerta, reversa, AUTO
Lo único que puede cambiar: añadir `expectedApprovedCents` a una aprobación que ya era un alza; las claves nuevas de bitácora (también `revise_price`); en la pantalla, `expectedRevisionProposedAt` en cuerpos esperados y los textos de la tabla. Las aprobaciones que no superan `P` no leen nada nuevo. Otra roja ⇒ PARAR.
`qa`: 1 a 19. `seguridad-lead`: subir el pago de cualquier forma (orden de actos, carreras, `receive`, `adjust`, «No llegó», `off`).
Reversa: revertir la PR, sin datos que deshacer. Pantalla vieja con servidor nuevo falla cerrada (`409`). AUTO: sin job, sin dial, sin tabla; la excepción es la regla 7.

## Fuera
Líneas ya aprobadas antes del lote (no se re-revisan; el súper-admin ve el depósito antes de pagar); aviso automático al dueño; «en persona» (quita el envío y ya tiene su tope); estados o columnas nuevas.

**INE y tope por solicitud sobre el TOTAL tras un alza: hueco abierto, lote siguiente §MESA-ALZA-TOTAL.** Se comprueban al cotizar (`BS:2936,2978`) y al ofertar (`BS:5517,5544`), no al aprobar (tope solo por línea, `BS:9417`) ni al pagar (solo el mensual, `BS:12076`).
- **Por qué no aquí:** (1) con los diales de fábrica (operador 150000; solicitud e INE 300000) este lote ya impide que un OPERADOR los cruce con un alza: el bruto de la regla 2 nunca resta. Queda el súper-admin, que ve la cifra (no la falta de INE), y un dial u override por debajo del tope del operador (S7). Los diales de la tienda real: NO MEDIBLE. (2) El tope por solicitud no tiene salida en pantalla: el override del vendedor solo se escribe por API (`admin.controller.ts:339`; la ficha solo manda el mensual, `M6View.tsx:169`); quedaría subir el dial de TODOS o tener la carta sin poder pagarla. Eso lo decide el dueño (pregunta 4). (3) La INE pide texto nuevo y aviso automático al vendedor (regla AUTO): es otra cosa que publicar.
- **Qué haría falta:** en el mismo sitio y con el mismo bruto (reglas 2, 4 y 5), `422 INE_REQUIRED` en el alza para todo rol (destraba: el vendedor sube su INE desde su perfil; como al ofertar, basta en expediente, no verificada); la respuesta del dueño para el tope; textos es/en (los de `es.json:11920` hablan de la oferta) y el correo al vendedor.
- **Visto de paso:** al ofertar no se mira si la INE en expediente está `rechazada` (`BS:5538-5544`; al cotizar sí, `BS:3007`). Va al mismo lote.

## Preguntas al dueño (rige el defecto)
1. ¿Un alza que pasa el tope de quien atiende debe pasar por ti? **Sí** (ya preguntada).
2. Si ya autorizaste una oferta sobre el tope, ¿cualquier alza posterior también pasa por ti, aunque sea chica? **Sí**.
3. ¿Quieres un correo automático cuando una solicitud quede esperándote por esto? **No por ahora** (lote aparte).
4. (Para el lote siguiente) Llega algo que vale más y la solicitud pasa del máximo por solicitud: ¿puedes pagarlo tú confirmando la cifra, o nadie? **Tú sí, el operador no.** La INE se exige siempre, sin excepción.
