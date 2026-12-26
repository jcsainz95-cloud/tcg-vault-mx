# §MESA-ALZA-TOTAL · Tras un alza, el total vuelve a pasar por la INE y por el tope por solicitud (2026-12-26; `buylist`; SIN migración)
Lote sobre §MESA-ALZA (`API_CONTRACT_MESA_ALZA.md`, «MA»). `BS` = `backend/src/modules/buylist/buylist.service.ts`. Líneas leídas en `04798db6`; buscar por nombre. **Depende de código de MA que aún no pasa compuertas:** `assertRaise` (`BS:7727`), `raisedGrossCents` (`BS:7712`), `readRaisePhoto` (`BS:7699`), `assertReceiveWithinCap` (`BS:7679`), su orden de errores y `price-increase.tsx`.

## El problema (LEÍDO, no ejecutado)
INE y tope por solicitud se miran al cotizar (`BS:2920-2997`) y ofertar (`BS:5510-5551`); al aprobar solo el tope por LÍNEA (`BS:8382`); al pagar, solo el mensual (`BS:12211`). Al ofertar no se mira la INE rechazada (`BS:5531`).

## Reglas (centavos; `G`, `A`, `P` y «alza» son los de MA)
1. **Total que se compara: `G`, el de MA regla 2** (`raisedGrossCents`): lo ofertado (sin oferta, lo cotizado) más lo que cada línea tiene por encima de su pactado; nunca resta. Uno solo para los tres topes: no depende del orden de los actos.
2. **Solo en un alza** (`A > P` y `A` > lo ya aprobado en la línea). Aprobar al pactado, bajar, rechazar o repetir un monto aprobado no miran nada nuevo.
3. **INE, para TODO rol, sin excepción.** Se exige si `G >= INE_THRESHOLD_CENTS` (borde de cotizar y ofertar) **o** `SellRequest.ineRequired` ya es `true`. Sin INE válida ⇒ `422 INE_REQUIRED`.
4. **«INE válida»** (una sola función para ofertar, autorizar y alza) = `ineFrontKey` **y** `ineBackKey` en `KycProfile` **y** `kycStatus !== 'rejected'`. Verificada o pendiente de revisar: vale. Borrada por retención (sin llaves): no vale, diga lo que diga el estado. `idChecked` de «en persona» NO cuenta: se exige el archivo. Nunca se lee la columna `ineProvided` (foto del alta). Cotizar ya equivale (`BS:2949,2991`) y no se toca.
5. **Tope por solicitud.** `C` = `capPerRequestCentsOverride ?? BUYLIST_CAP_PER_REQUEST_CENTS` (el override cuenta). Pasa si `G > C` (la cifra exacta NO pasa del tope).
   - `vault_operator` ⇒ `422 BUYLIST_LIMIT_EXCEEDED`, `scope:'per_request_raise'`.
   - `super_admin` por `approve` ⇒ `409 PRICE_INCREASE_NOT_CONFIRMED` de MA con `overRequestCap`; pasa solo con `expectedApprovedCents === A` **y** `expectedRequestGrossCents === G` (entero, nuevo en el DTO, opcional; declararlo). Así, si `G` cambió desde que vio el aviso, lo ve otra vez. Con `G <= C` el campo se ignora.
   - `super_admin` con monto tecleado (la excepción de MA regla 6) o en `receive`: pasa sin campo nuevo.
6. **Tope por línea en el alza por `approve` confirmable** (MA regla 6, con `ctx`): el término `amlCap` de `assertApprovedPriceWithinCap` pasa a ser el tope **mensual** del vendedor (override ?? dial). Si no, el súper-admin no puede aprobar una carta que sola pasa `C`, contra el defecto vigente del dueño. Al operador lo frena la regla 5 (`G >= A`). El `× 2` fuera del ciclo, `adjust` y el monto tecleado no cambian.
7. **Dónde:** `PATCH /admin/buylist/items/:itemId/decision` (`approve`/`adjust`; incluye «No llegó» que reaparece y versión ya escrita) y `POST /admin/buylist/:id/receive` con `items` (todas sus alzas suman juntas; reglas 3 y 5 para los roles de arriba). `receive` sin `items`, también «en persona», nunca se bloquea: la pantalla de hoy no los manda. No vi otro camino que suba el total (MA «Otros caminos»).
8. **Transacción y candado:** los de MA reglas 5 y 10. INE (`tx.kycProfile`) e `ineRequired` se leen DENTRO; diales y override, antes. En `receive` la foto se lee para todo rol (hoy solo operador, `BS:8236`).
9. **Orden:** comprobaciones de hoy → `409 CONCURRENT_UPDATE` → `422 INE_REQUIRED` → `403 OVER_OPERATOR_CAP` → `422 BUYLIST_LIMIT_EXCEEDED` → `409 PRICE_INCREASE_NOT_CONFIRMED`. INE va primero porque nadie puede saltarla y así se le pide al vendedor desde el primer intento. Todo error deshace versión, monto, total y correos.
10. **Modos** `off`/`shadow`/`on` de «Precios con evidencia»: igual.

**Ejemplos** (diales de fábrica: INE y solicitud 300000, operador 150000, mensual 1000000). Solicitud 250000, línea de 10000, súper-admin:
- llega 80000 (`G`=320000): sin INE ⇒ `422 INE_REQUIRED`; con INE ⇒ `409` con `overRequestCap`, y con los dos campos `200`.
- llega 59999 (`G`=299999): alza normal de MA. Llega 60000 (`G`=300000): sin INE ⇒ `422`.
- operador, override 100000, solicitud 90000 que sube a 120000: `422` por solicitud.

## Ofertar y autorizar (hueco de la INE rechazada)
`adminOffer` (A2, `BS:5531-5551`) y `adminOfferAuthorize` (`BS:5798`, hoy no mira INE): si (bruto ofertado `>=` umbral **o** `ineRequired`) y no hay INE válida ⇒ `422 INE_REQUIRED` `details:{sellRequestId, grossCents, reason}`. Sin oferta, sin correo, sin cambios. Con INE válida o por debajo, todo igual.

## La espera: qué pasa cuando se frena
- La línea queda **como estaba** (sin veredicto, sin monto, versión no escrita). No hay estado nuevo; `pay-spei` ya frena (`ITEMS_NOT_DECIDED`). Las demás cartas se pueden decidir; el pago espera a todas.
- **Destrabe:** el vendedor sube su INE en su cuenta, «Verificación de identidad»; quien atiende vuelve a aprobar. No hace falta verificarla. Salida alterna, siempre: no aceptar esa carta (se devuelve) y pagar el resto.
- **Sin plazo.** La regla 6 del barrido (`buylist-sweep.service.ts:435-449`) hoy cierra como `abandonada` a los 30 días de recibido lo que no está listo para pagarse: se llevaría las cartas por un freno nuestro.
  - **Marca:** si un alza se frena por `422 INE_REQUIRED`, `403 OVER_OPERATOR_CAP` o `422` por solicitud, DESPUÉS del rollback, en su propia transacción: `AuditLog` `buylist.raise.held` (`SellRequest`; `after:{reason:'ine_missing'|'ine_rejected'|'operator_cap'|'request_cap', itemId, grossCents}`) y, si es de INE, `updateMany` `ineRequired: false → true`. Son las únicas escrituras de un error (cambia MA «un 403/409 no escribe»).
  - **Barrido:** la regla 6 no cierra una solicitud con esa marca **mientras tenga alguna línea comprada (o sin oferta) sin veredicto**. Decididas todas, rige lo de hoy. El mismo predicado lee y escribe.
- **Aviso al vendedor (regla AUTO):** solo para `ine_missing`, y solo si ESTE acto ganó el `false → true` (uno por solicitud). Correo nuevo es/en + la campana. `ine_rejected` ya tiene correo con motivo y campana.
  - Reintento como «en persona» (`BS:7991`, `retryPersonaMails`): `buylist.ine.mail_sent|mail_failed` en `AuditLog`; el barrido reintenta (3 intentos en total) si la solicitud sigue viva y sin INE válida. Agotados, queda la campana.
- **Campana** (`pendings.service.ts:108-121`): la cláusula (b) deja de mirar `ineProvided` y pasa a «`ineRequired` y sin las dos llaves»; así se apaga al subir la INE.
- **Cuenta del vendedor** (`KycSection.tsx:121`): los cargadores salen también si `ineOnFile === false` (hoy, con estado `pending` e INE ya borrada, no hay forma de subirla), y el renglón INE dice `ineMissing` salvo `rejected`.
- Con una solicitud viva la retención no borra la INE (`ine-retention.service.ts:57-63`).

## Errores y respuestas
- `422 INE_REQUIRED` (alza) `details:{ sellRequestId, grossCents, itemId, agreedCents, approveCents, reason:'missing'|'rejected' }`. En `receive`: la primera línea en alza. Nunca el umbral.
- `422 BUYLIST_LIMIT_EXCEEDED` `details:{ scope:'per_request_raise', capCents, wouldBeCents:G, itemId, agreedCents, approveCents }`.
- `409 PRICE_INCREASE_NOT_CONFIRMED`: `details` de MA más `overRequestCap: {grossCents, capCents} | null` (no `null` solo a `super_admin`).
- **Bitácora** `buylist.item.approve|adjust` (MA): se suman `requestCapCents` y `overRequestCap` (boolean) en alza; si no, `null`.

## Pantalla (no calcula dinero)
- **Solicitudes de venta**, en la fila, por el mismo camino que los avisos de MA (`priceRiseFrom`): INE y tope sin botón de confirmar. Con `overRequestCap`, el aviso de alza suma la segunda frase y «Aprobar y pagar {amount}» reenvía la misma elección con `expectedApprovedCents` y `expectedRequestGrossCents`.
- `error-audience.ts:70`: `per_request_raise` es del operador. `INE_REQUIRED` en oferta/autorización elige texto por `details.reason`.

## Textos (`frontend/messages/{es,en}.json`; correo en backend). Al vendedor nunca cifras ni topes
| Dónde | es | en |
|---|---|---|
| Fila, INE falta | «Con esta carta la solicitud suma {gross} y para ese monto se necesita la INE del vendedor, que no está en su expediente. No se guardó nada. Se le pide que la suba desde su cuenta; cuando esté, vuelve a aprobar.» | «With this card the request adds up to {gross}, and that amount requires the seller's ID, which is not on file. Nothing was saved. The seller is asked to upload it from their account; once it is there, approve again.» |
| Fila, INE rechazada | «Con esta carta la solicitud suma {gross} y la INE del vendedor está rechazada. No se guardó nada. Cuando la vuelva a subir, aprueba otra vez.» | «With this card the request adds up to {gross} and the seller's ID was rejected. Nothing was saved. Once they upload it again, approve again.» |
| Fila, operador sobre tope por solicitud | «Esta carta se pagaría en {amount} (pactado {agreed}). La solicitud contaría {gross} y el máximo por solicitud de este vendedor es {cap}. No se guardó nada: pídele al dueño que la apruebe.» | «This card would be paid at {amount} (agreed {agreed}). The request would count {gross} and this seller's per-request maximum is {cap}. Nothing was saved: ask the owner to approve it.» |
| Súper-admin, segunda frase del aviso | «Además, la solicitud contaría {gross} y pasa el máximo por solicitud de este vendedor ({cap}). Si confirmas, lo autorizas tú.» | «Also, the request would count {gross}, above this seller's per-request maximum ({cap}). If you confirm, you are authorizing it.» |
| Oferta/autorización, INE rechazada | «La oferta no salió: la INE del vendedor está rechazada y por este monto se necesita. No se guardó nada. Cuando la vuelva a subir, emite otra vez.» | «The offer was not sent: the seller's ID was rejected and this amount requires it. Nothing was saved. Once they upload it again, send it again.» |
| Campana, `body` (hoy dice «Vuelve a subir…», `es.json:97`) | «Sube tu INE desde tu cuenta para que podamos continuar con tu venta.» | «Upload your ID from your account so we can continue with your sale.» |
| Correo, asunto | «TCG HUNT — Necesitamos tu identificación» | «TCG HUNT — We need your ID» |
| Correo, cuerpo (folio y botón a `account`) | «Para continuar con tu venta necesitamos tu identificación oficial (INE). Súbela desde tu cuenta, en «Verificación de identidad». Tus cartas siguen con nosotros y no tienes que enviar nada más.» | «To continue with your sale we need your official ID. Upload it from your account, under “Identity verification”. We still have your cards and you don't need to send anything else.» |

El nombre en inglés de la sección se copia de `en.json`. La oferta sin INE conserva `INE_REQUIRED_OPERATOR` (`es.json:11930`).

## NO cambia
Aprobar al pactado, bajas, rechazos, cotizar, ofertar con INE válida o bajo el umbral, `pay-spei`, `receive` sin `items`, tope del operador y confirmación de MA.

## Paso 0: MEDIR antes (si falla uno, PARAR)
- S1 (`backend`) Reproducir: súper-admin, solicitud 250000, alza a 320000 sin INE y con INE; `approve` y `pay-spei` responden `200`.
- S2 (`backend`) Hoy sale una oferta sobre el umbral con INE `rejected`.
- S3 (`backend`) La regla 6 cierra hoy, a 30 días, una solicitud en `verificacion` con una línea sin veredicto.
- S4 (`backend`) Pruebas previas que cambian (alza sin INE sobre 300000 ⇒ `422`; alza sobre el tope por línea ya sin `APPROVED_PRICE_CAP_EXCEEDED`). Solo se ajusta la siembra o ese código; otra roja ⇒ PARAR.
- S5 (`backend`) Nada depende de que la campana use `ineProvided`.
- S6 (`frontend`) La fila admite los errores nuevos sin caer al texto genérico.
- S7 **NO MEDIBLE:** diales de la tienda real, cuentas de operador, alzas ya aprobadas sin pagar.

## Aceptación (cada uno con su rojo)
1. `backend` Alza que lleva `G` a 300000 sin INE ⇒ `422` para ambos roles (operador con su tope en 400000); 299999 ⇒ sin `422`. Cero escrituras de línea y total. Rojo: `>`; eximir al súper-admin.
2. Sin llaves; una sola llave; `rejected` con llaves; `verified` sin llaves ⇒ `422` con su `reason`. `pending` con llaves ⇒ pasa. Rojo: mirar `ineProvided`, o solo `kycStatus`.
3. Con `ineRequired` `true`, INE rechazada y `G` bajo el umbral ⇒ `422`; al pactado ⇒ `200`. Rojo: mirar solo el umbral.
4. Oferta y autorización con INE rechazada sobre el umbral ⇒ `422`, sin correo; bajo el umbral y sin `ineRequired` ⇒ sale. Rojo: no revisar en `authorize`.
5. Súper-admin, `G`=320000: sin campos, con solo `expectedApprovedCents`, o con `expectedRequestGrossCents` viejo ⇒ `409` con `overRequestCap`; con ambos ⇒ `200` y bitácora. Rojo: aceptar solo la cifra de la carta.
6. `G` igual a `C` ⇒ pasa; un centavo más ⇒ freno. Override 100000 manda sobre el dial. Rojo: `>=`; ignorar override.
7. Una sola carta a 450000: súper-admin confirma y queda `200`; operador (tope 500000) ⇒ `422` por solicitud. Sobre el mensual ⇒ `APPROVED_PRICE_CAP_EXCEEDED`. Rojo: dejar `amlCap`; quitar todo tope de línea.
8. Orden: sin INE y sobre ambos topes (operador) ⇒ `INE_REQUIRED`. Cambio concurrente ⇒ `CONCURRENT_UPDATE`, sin marca ni correo. Rojo: evaluar antes del CAS.
9. `receive` con `items` de dos líneas que solo juntas cruzan ⇒ `422` sin transición, versiones ni correo; sin `items` ⇒ `200`. Rojo: línea por línea.
10. Dos frenos seguidos (y dos simultáneos, 20 rondas) ⇒ un correo, `ineRequired` `true`. Fallo del correo ⇒ el barrido reintenta, máximo 3; con INE ya subida no reintenta. Rojo: correo por intento.
11. Solicitud marcada, recibida hace 31 días con línea sin veredicto ⇒ no se abandona (sin INE y con INE ya subida); sin marca, o todas decididas y no pagable ⇒ como hoy. Rojo: quitar la exclusión.
12. Campana: aparece tras el freno, desaparece al subir las dos fotos; el vendedor que la subió después del alta no la ve. Rojo: `ineProvided`.
13. `frontend` **Navegador** es/en 390/1280: los dos avisos de INE, el de operador y el de súper-admin (dos frases, un toque confirma), con cifras del servidor. Rojo: texto genérico o botón para insistir donde no toca.
14. `frontend` Cuenta con `pending` sin archivo: se puede subir. Rojo: condición solo por estado.

## Reparto, base, reversa
- `backend`: reglas, oferta, marca, barrido, correo, campana; 1-12. `frontend`: avisos, campo nuevo, audiencia, textos, `KycSection`, mock; 13-14. `qa`: 1-14. `seguridad-lead`: cobrar sobre umbral o tope sin INE (orden de actos, carreras, `receive`, `adjust`, «No llegó») y que la regla 6 siga cerrando lo no marcado.
- **Base:** sin migración (usa `ineRequired` y `AuditLog`).
- **Reversa:** revertir la PR **excepto la exclusión de la regla 6**; si se revierte también, las solicitudes marcadas con más de 30 días se abandonan esa noche.

## Fuera (siguen abiertos)
- `pay-spei` no mira INE ni tope por solicitud: paga con INE rechazada DESPUÉS de aprobar y las alzas aprobadas antes del lote (pregunta 2).
- Tope mensual: se mira al pagar; varias cartas pueden sumar sobre él y la solicitud espera (o no se paga nunca si sola lo excede).
- Cotizar subiendo otra INE tras un rechazo responde `KYC_REJECTED` (`BS:2991`; leído).
- Abandono a 30 días de lo sin veredicto que nadie intentó aprobar (conducta anterior).
- Aviso automático al dueño; override en pantalla.

## Preguntas al dueño (rige el defecto)
1. Si el vendedor nunca sube su INE, ¿hay fecha límite? **No:** la solicitud queda abierta, no se da por abandonada, y tú o el operador pueden no aceptar esa carta, devolverla y pagar lo demás.
2. Si rechazas una INE cuando las cartas ya están aprobadas, ¿el botón de pagar debe bloquearse? **No en este lote** (tú rechazas y tú pagas); sería el siguiente.
3. ¿Te sirve el texto del correo y de la campana de arriba? **Sí.**
