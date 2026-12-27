# §MESA-ALZA-TOTAL · Tras un alza, el total vuelve a pasar por la INE y por el tope por solicitud (2026-12-26; `buylist`; SIN migración)
Sobre §MESA-ALZA (`API_CONTRACT_MESA_ALZA.md`, «MA»). `BS` = `backend/src/modules/buylist/buylist.service.ts`; líneas de `04798db6`, buscar por nombre. **Depende de MA.**

## Reglas (centavos; `G`, `A`, `P` y «alza» son los de MA)
1. **Total que se compara: `G`, el de MA regla 2** (`raisedGrossCents`; nunca resta). Uno para los tres topes, sin importar el orden.
2. **Solo en un alza** (`A > P` y `A` > lo ya aprobado en la línea). Aprobar al pactado, bajar, rechazar o repetir un monto aprobado no miran nada nuevo.
3. **INE, para TODO rol, sin excepción.** Se exige si `G >= INE_THRESHOLD_CENTS` (borde de cotizar y ofertar) **o** `SellRequest.ineRequired` ya es `true`. Sin INE válida ⇒ `422 INE_REQUIRED`.
4. **«INE válida»** (una función para ofertar, autorizar y alza) = `ineFrontKey` **y** `ineBackKey` en `KycProfile` **y** `kycStatus !== 'rejected'` (sin llaves no, diga lo que diga el estado). `idChecked` de «en persona» NO cuenta. Nunca se lee `ineProvided` (foto del alta).
5. **Tope por solicitud.** `C` = `capPerRequestCentsOverride ?? BUYLIST_CAP_PER_REQUEST_CENTS`. Frena si `G > C` (la cifra exacta NO pasa del tope).
   - `vault_operator` ⇒ `422 BUYLIST_LIMIT_EXCEEDED`, `scope:'per_request_raise'`.
   - `super_admin` por `approve` ⇒ `409 PRICE_INCREASE_NOT_CONFIRMED` de MA con `overRequestCap`; pasa solo con `expectedApprovedCents === A` **y** `expectedRequestGrossCents === G` (entero opcional, nuevo; declararlo en el DTO). Si `G` cambió, ve el aviso otra vez. Con `G <= C` se ignora.
   - `super_admin` con monto tecleado (excepción de MA regla 6) o en `receive`: pasa sin campo nuevo.
6. **Tope por línea en `approve` confirmable** (MA regla 6, con `ctx`) con `A > P`, también al repetirlo: el `amlCap` de `assertApprovedPriceWithinCap` pasa a ser el tope **mensual** (override ?? dial). Al operador lo frena la regla 5 (`G >= A`). El `× 2` fuera del ciclo, `adjust` y el monto tecleado no cambian.
7. **Dónde:** `PATCH /admin/buylist/items/:itemId/decision` (`approve`/`adjust`; también «No llegó» que reaparece y versión ya escrita) y `POST /admin/buylist/:id/receive` con `items` (sus alzas suman juntas). `receive` sin `items`, también «en persona», nunca se bloquea (la pantalla no los manda). No vi otra subida del total.
8. **Candado:** el de MA reglas 5 y 10. INE (`tx.kycProfile`) e `ineRequired` se leen DENTRO; diales y override, antes. En `receive` la foto se lee para todo rol (hoy solo operador, `BS:8236`).
9. **Orden:** comprobaciones de hoy → `409 CONCURRENT_UPDATE` → INE → `403 OVER_OPERATOR_CAP` → `422 BUYLIST_LIMIT_EXCEEDED` → `409 PRICE_INCREASE_NOT_CONFIRMED`. Todo error deshace versión, monto, total y correos. El paso INE:
   - `rejected` ⇒ `422` (ya tiene correo con motivo y campana).
   - Falta el archivo, en `approve`/`adjust`: **nada sale hacia el vendedor sin que alguien confirme la cifra**. Sin `expectedApprovedCents === A` ⇒ el `409` del alza con `ineMissing`, también al operador sobre tope y al monto tecleado (aquí no rige la excepción de MA regla 6). Con él ⇒ `422` y se pide la INE.
   - En `receive` ⇒ `422` sin pedirla (se pide al aprobar la línea).
10. Igual en los tres modos de «Precios con evidencia».

## Ofertar y autorizar
`adminOffer` (A2, `BS:5531-5551`) y `adminOfferAuthorize` (`BS:5798`, hoy no mira INE): si la regla 3 (con el bruto ofertado) pide INE y no la hay válida ⇒ `422 INE_REQUIRED` `details:{sellRequestId, grossCents, reason}`, sin oferta, correo ni cambios.
- **Frenadas ahora bajo el umbral:** sin oferta o por autorizar, con `ineRequired` (alta sobre umbral o con precio pendiente, oferta previa, alza confirmada) y INE **rechazada** después, o cuenta **borrada** con historial (`admin.service.ts:1709-1747`). No las crea la retención ni «en persona». **NO COMPROBADO:** filas antiguas y cuántas hay.

## La espera
- La línea queda **como estaba** (sin veredicto, monto ni versión). Sin estado nuevo: `pay-spei` ya frena (`ITEMS_NOT_DECIDED`); las demás cartas se deciden.
- **Destrabe:** sube su INE y se vuelve a aprobar (sin verificarla); o no se acepta esa carta (se devuelve) y se paga el resto. Con solicitud viva la retención no la borra (`ine-retention.service.ts:56-63`).
- **Sin plazo.** La regla 6 del barrido (`buylist-sweep.service.ts:435-449`) cierra como `abandonada` lo no listo para pago a 30 días de recibido, también por un freno nuestro.
  - **Marca** (no sale al vendedor): toda alza frenada (`409` con `ineMissing`, `422` de INE o por solicitud, `403`) escribe, tras el rollback y en transacción propia, `AuditLog` `buylist.raise.held` (`SellRequest`; `after:{reason:'ine_missing'|'ine_rejected'|'operator_cap'|'request_cap', itemId, grossCents}`). Cambia MA «un 403/409 no escribe».
  - **Barrido:** la regla 6 no cierra una solicitud marcada **mientras tenga una línea comprada (o sin oferta) sin veredicto**; decididas todas, lo de hoy. El mismo predicado lee y escribe.
- **Pedir la INE** (regla AUTO): solo tras el `422` `missing` de `approve`/`adjust`. Antes de responder, en una transacción con la solicitud `FOR UPDATE` y **solo si sigue viva y sin INE válida**: enciende `ineRequired` y, si no existe `buylist.ine.requested` para ella, la escribe; solo quien la escribe manda el correo. Uno por solicitud, aunque `ineRequired` ya fuera `true`. Con `rejected` no se enciende.
  - Reintento (`buylist.ine.mail_sent|mail_failed`): barrido diario, con la solicitud viva y sin INE válida; queda la campana.
  - **Tope (2026-12-27):** cada envío, también el primero, anota antes `buylist.ine.mail_attempt` (solicitud `FOR UPDATE`); sin anotación o sin correo posible, no sale. Máximo 3 por solicitud. El barrido envía sin `mail_sent` y con el último (o `requested`) de más de 1 h (puede repetir).
  - **LÍMITE (2026-12-27):** si falla escribir la marca, solo queda en el log; el freno responde igual y la regla 6 puede cerrar la solicitud hasta que otro intento frenado la escriba.
  - **Excepción AUTO:** si nadie confirma, el vendedor no se entera; la marca guarda sus cartas.
- **Campana** (`pendings.service.ts:108-121`): la cláusula (b) pasa de `ineProvided` a «`ineRequired` y sin las dos llaves».
- **Cuenta del vendedor, solo qué se muestra** (`KycSection.tsx`; imprescindible): la retención borra llaves, no estado (`ine-retention.service.ts:85-88`). Sin archivo leen «Ya tenemos tu INE» (`pending`) o «No volveremos a pedirte la INE» (`verified`). Con `pending` o `verified` **y** `ineOnFile === false`, **toda** la sección se pinta como `none` (también «Estado»; su texto, criterio 14). NO se toca la subida (`PhotoUploader`, `updateKyc`, almacenamiento, retención) ni los demás casos.

## Errores y respuestas
- `422 INE_REQUIRED` (alza) `details:{ sellRequestId, grossCents, itemId, agreedCents, approveCents, reason:'missing'|'rejected' }`. En `receive`: la primera línea en alza. Nunca el umbral.
- `422 BUYLIST_LIMIT_EXCEEDED` `details:{ scope:'per_request_raise', capCents, wouldBeCents:G, itemId, agreedCents, approveCents }`.
- `409 PRICE_INCREASE_NOT_CONFIRMED`: `details` de MA más `ineMissing: {grossCents} | null` y `overRequestCap: {grossCents, capCents} | null` (este, solo a `super_admin` en `approve` confirmable; con monto tecleado, `null`).
- **Bitácora** `buylist.item.approve|adjust` (MA): se suman `requestCapCents` y `overRequestCap` (boolean) en alza; si no, `null`.

## Pantalla (no calcula dinero)
- En la fila, por el camino de MA (`priceRiseFrom`). Con `ineMissing` (manda sobre `overRequestCap`): su texto, casilla `increase.readCheckIne` y botón, que reenvía la MISMA decisión (`approve`, o `adjust` con su monto) solo con `expectedApprovedCents`. Con `overRequestCap`: 2ª frase, casilla `increase.readCheckCap` y «Aprobar y pagar {amount}» reenvía ambos campos. `422` y tope del operador: sin botón.
- **Doble toque, los dos botones:** apagados hasta marcar su casilla y mientras viaja (también `adjust`); todo `409` nuevo (también si cambió `G`) llega sin marcar; foco al aviso. El servidor no cambia (`BS:7769-7785`, `BS:9850`).
- «Aprobar» sigue apagado tras confirmar, hasta recargar la lista; y tras `422` de INE o tope que respondió al botón de la FILA (también si reenvió `adjust`), mientras dure el aviso. Un clic a <24 px y <600 ms del último botón no marca la casilla. Rojo: encendido; marcada.
- `error-audience.ts:70`: `per_request_raise` es del operador. `INE_REQUIRED` en oferta/autorización elige texto por `details.reason`.

## Textos (`messages/{es,en}.json`; correo en backend). Al vendedor, sin cifras ni topes
`error-audience.test.ts` LEE la fila «Oferta sin INE»: conservar su comienzo y la forma «a» → «b» con `;`.
| Dónde | es | en |
|---|---|---|
| Fila, `409` con `ineMissing` | «Esta carta se pagaría en {amount} (pactado {agreed}) y la solicitud sumaría {gross}: falta la INE del vendedor en su expediente. No se guardó nada y este toque no le envió ningún aviso.» | «This card would be paid at {amount} (agreed {agreed}) and the request would add up to {gross}: the seller's ID is not on file. Nothing was saved and this tap sent them nothing.» |
| Botón de ese aviso | «Confirmar {amount} y pedir su INE» | «Confirm {amount} and request their ID» |
| Fila, `422` INE falta | «La carta no se aprobó: falta la INE del vendedor. Quedó pedida en su cuenta; cuando la suba, vuelve a aprobar.» | «The card was not approved: the seller's ID is missing. It has been requested in their account; once they upload it, approve again.» |
| Fila, INE rechazada | «La solicitud sumaría {gross} y la INE del vendedor está rechazada. No se guardó nada. Cuando la vuelva a subir, aprueba otra vez.» | «The request would add up to {gross} and the seller's ID was rejected. Nothing was saved. Once they upload it again, approve again.» |
| Fila, operador sobre tope | «Esta carta se pagaría en {amount} (pactado {agreed}). La solicitud contaría {gross} y el máximo por solicitud de este vendedor es {cap}. No se guardó nada: pídele al dueño que la apruebe.» | «This card would be paid at {amount} (agreed {agreed}). The request would count {gross} and this seller's per-request maximum is {cap}. Nothing was saved: ask the owner to approve it.» |
| Casilla `admin.m5.flow.f2.increase.readCheckIne` | «Leí la cifra: confirmo {amount} y pido su INE. Si ya la subió, se guarda ese monto.» | «I read the amount: I confirm {amount} and request their ID. If they already uploaded it, that amount is saved.» |
| Casilla `…increase.readCheckCap` | «Leí las cifras: quiero pagar {amount} y autorizo pasar el máximo por solicitud.» | «I read the amounts: I want to pay {amount} and I authorize going over the per-request maximum.» |
| Súper-admin, 2ª frase | «Además, la solicitud contaría {gross} y pasa el máximo por solicitud de este vendedor ({cap}). Si confirmas, lo autorizas tú.» | «Also, the request would count {gross}, above this seller's per-request maximum ({cap}). If you confirm, you are authorizing it.» |
| Oferta sin INE (`es.json:11931`): cambian tres frases | «él no recibió aviso» → «este intento no le envió ningún aviso»; «desde su perfil» → «desde su cuenta, en «Verificación de identidad»,»; «por este monto se lo tenemos que pedir» → «esta solicitud la requiere» | “the seller was not notified” → “this attempt sent them nothing”; “from their profile” → “from their account, under “Identity verification”,”; “at this amount we have to ask for it” → “this request requires it” |
| Oferta/autorización, INE rechazada (`admin.m5.flow.f2.increase.offerIneRejected`) | «La oferta no salió: la INE del vendedor está rechazada y esta solicitud la requiere. No se guardó nada. Cuando la vuelva a subir, emite otra vez.» | «The offer was not sent: the seller's ID was rejected and this request requires it. Nothing was saved. Once they upload it again, send it again.» |
| Campana, `body` (`es.json:97`; también sin venta) | «Sube tu INE desde tu cuenta. Si rechazamos la anterior, ahí ves por qué.» | «Upload your ID from your account. If we rejected the last one, you'll see why there.» |
| Correo, asunto | «TCG HUNT — Necesitamos tu identificación» | «TCG HUNT — We need your ID» |
| Correo: título · antetítulo · botón | «Necesitamos tu identificación» · «TU IDENTIDAD» · «SUBIR MI IDENTIFICACIÓN» | «We need your ID» · «YOUR IDENTITY» · «UPLOAD MY ID» |
| Correo, cuerpo (folio y botón a `account`) | «Para continuar con tu venta necesitamos tu identificación oficial (INE). Súbela desde tu cuenta, en «Verificación de identidad». Tus cartas siguen con nosotros y no tienes que enviar nada más.» | «To continue with your sale we need your official ID. Upload it from your account, under “Identity verification”. We still have your cards and you don't need to send anything else.» |

## Paso 0 y pruebas previas
- S4 (ratificado). Lista cerrada de pruebas previas tocadas: `buylist.m5a-offer-aml` (siembra), `mesa-alza.e2e`, `mesa-alza-kit`, `avisos.pendings`, `buylist-sweep.closedat`, `mail.privacy-footer`, `refund-review`; en esta, solo `+2 −0` (`'sellRequestIneRequestedTemplate'` en su orden y un comentario). Otra ⇒ PARAR.
- S6 (corregido) La línea ya aprobada tiene «Ajustar» sin «Aprobar»: con un `409`, el botón que confirma va junto a la insignia. Rojo: sin él; que reenvíe `approve`.
- **NO MEDIBLE:** diales reales, cuentas de operador, alzas aprobadas sin pagar.

## Aceptación (fábrica: INE y solicitud 300000, operador 150000, mensual 1000000; en 1-3 el `422` `missing` es tras confirmar)
1. `backend` `G`=300000 sin INE ⇒ `422` a ambos roles (operador con tope 400000); 299999 no. Cero escrituras de línea y total. Rojo: `>`; eximir al súper-admin.
2. Sin llaves, una sola, `rejected` con llaves, `verified` sin llaves ⇒ `422` con su `reason`; `pending` con llaves pasa. Rojo: mirar `ineProvided` o solo `kycStatus`.
3. `ineRequired`, INE rechazada, `G` bajo el umbral ⇒ `422`; al pactado `200`. Rojo: mirar solo el umbral.
4. Oferta y autorización con INE rechazada sobre el umbral ⇒ `422`, sin correo; bajo el umbral y sin `ineRequired`, sale. Rojo: no revisar en `authorize`.
5. Súper-admin con INE, `G`=320000: sin campos, solo `expectedApprovedCents`, o `expectedRequestGrossCents` viejo ⇒ `409` con `overRequestCap`; con ambos `200` y bitácora. Rojo: aceptar solo la cifra de la carta.
6. `G` = `C` pasa; un centavo más frena. Override 100000 manda (operador, 90000 a 120000 ⇒ `422`). Rojo: `>=`; ignorar override.
7. Una carta a 450000 con INE: súper-admin confirma ⇒ `200`, repetirlo ⇒ `200`; operador (tope 500000) `422` por solicitud. Sobre el mensual `APPROVED_PRICE_CAP_EXCEEDED`. Rojo: dejar `amlCap`; quitar todo tope de línea.
8. Operador sin INE y sobre ambos topes ⇒ `409` con `ineMissing`; confirmando, `INE_REQUIRED` y correo; con la INE subida, `403`. Cambio concurrente ⇒ `CONCURRENT_UPDATE`, sin marca ni correo. Rojo: `403` antes que INE; evaluar antes del CAS.
9. `receive` con `items` que solo juntas cruzan ⇒ `422` sin transición, versiones, `ineRequired` ni correo; sin `items` `200`. Rojo: línea por línea.
10. Sin confirmar o con otra cifra (`approve`, `adjust`, monto tecleado) ⇒ `409`, `ineRequired` intacto, sin correo ni campana. Rojo: avisar al primer toque. Confirmar dos veces (y a la vez, 20 rondas), también con `ineRequired` ya `true` ⇒ un correo. Fallo ⇒ el barrido reintenta, máximo 3; con INE subida no. Rojo: decidir el correo por `false → true`. `requested` de más de 1 h sin resultado ⇒ uno; reciente, no. Resultado que nunca se anota, 13 barridos diarios ⇒ 3 envíos; intento que no se anota ⇒ 0; dos barridos a la vez ⇒ 1 (20 rondas). Rojo: partir solo de `mail_failed`; contar resultados, no intentos; sin candado.
11. Marcada (también por `409` sin confirmar), recibida hace 31 días con línea sin veredicto ⇒ no se abandona, sin o con INE; sin marca, o decidida y no pagable, como hoy. Rojo: quitar la exclusión. Con marcas en la base, una lista para pagarse y sin pagar (marcada ella u otra), a 31 días ⇒ no se abandona. Rojo: con marcas, excluir solo las marcadas.
12. Campana: aparece al confirmar, se apaga al subir las dos fotos; quien subió tras el alta no la ve; su texto no habla de venta. Rojo: `ineProvided`; «tu venta».
13. `frontend` **Navegador** es/en 390/1280: INE antes y después de confirmar, rechazada, operador, súper-admin, cifras del servidor. Con `ineMissing` (tras `approve` y `adjust`) y con `overRequestCap`, el criterio 20 de MA: doble toque, doble Enter o Enter sostenido ⇒ un envío, nada guardado ni pedido; marcar y tocar (también con teclado) ⇒ un envío con la decisión y campos del aviso. Rojo: texto genérico; botón donde no toca; «pedida» antes de confirmar; «por este monto» en oferta; botón encendido sin marcar; conservar la marca; tras `adjust`, reenviar `approve`.
14. `frontend` Cuenta `pending` o `verified` sin archivo: dice «Sin INE», nunca «verificada», y se puede subir; con archivo, igual que hoy. Sin archivo, en vez de `noneBody` va `account.kyc.noFileBody`: «Tu expediente no tiene las fotos de tu INE. Algunas ventas la requieren: puedes subirlas aquí.» / “Your ID photos are not on file. Some sales require them: you can upload them here.” Rojo: condición solo por estado; omitir `verified`; `noneBody`.

## Reparto, reversa
- `backend` 1-12; `frontend` 13-14 y su mock; `qa` 1-14. `seguridad-lead`: cobrar sobre umbral o tope sin INE (orden de actos, carreras, `receive`, `adjust`, «No llegó») y que la regla 6 cierre lo no marcado.
- Sin migración. **Reversa:** revertir la PR **excepto la exclusión de la regla 6**; si se revierte también, lo marcado con más de 30 días se abandona esa noche.

## NO cambia
Aprobar al pactado, bajas, rechazos, cotizar, `pay-spei`, `receive` sin `items`, tope del operador; con INE en regla, la confirmación de MA.

## Fuera
- `pay-spei` no mira INE ni tope por solicitud: paga con INE rechazada tras aprobar, y alzas aprobadas antes del lote (pregunta 2).
- Tope mensual: al pagar; lo que lo suma de más espera (si solo lo excede, no se paga nunca).
- Cotizar con INE nueva tras un rechazo: `KYC_REJECTED` (`BS:2991`).
- Abandono a 30 días de lo que nadie intentó aprobar. Aviso al dueño; override en pantalla.

## Preguntas al dueño (rige el defecto)
1. Si el vendedor nunca sube su INE, ¿hay fecha límite? **No:** la solicitud queda abierta, sin darse por abandonada; se puede devolver esa carta y pagar lo demás.
2. Si rechazas una INE con cartas ya aprobadas, ¿se bloquea el pago? **No en este lote** (tú rechazas y tú pagas).
3. ¿Sirven el correo, la campana y el aviso de oferta? **Sí.**
4. ¿La INE se pide solo al confirmar la cifra (si nadie confirma, él no se entera y sus cartas esperan)? **Sí.**
5. Dijiste «no le movamos mas» (INE): quien figura en revisión o verificado sin foto guardada, ¿puede ver «Sin INE» y subirla (subir funciona igual)? **Sí:** hoy lee que no hace falta.
