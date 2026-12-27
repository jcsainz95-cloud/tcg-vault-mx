# §BOUNTY-SUGERENCIAS — «Bounties» sugiere qué pedir (2026-12-27; módulo `pricing` ⇒ `qa` + `seguridad-lead`)
Pedido: «en el apartado de bounty me sugieras con base a lo vendido y los huecos». Solo sugiere: cada alta la confirma el dueño. Rigen `HECHOS.md:28-29`, `:287`, `:341`. Lote único, sin migración, sin escritura nueva. Rutas de código bajo `backend/src/` salvo aviso.

## 1. Qué es una sugerencia
Una variante (carta + acabado), suelta sin gradear, inglés sin sello de liga (`common/card-version.ts:78`; `HECHOS.md:250`), con **señal** y **hueco**.
- **Vendida** (`soldPieces`): renglones de pedidos con `settledAt` en los últimos **90 días** (constante), estado `settled` o `chargeback`; `refunded` fuera (criterio de `modules/sales-analytics/sales-analytics.service.ts:120,128-134,377-412`). Acabado `OrderItem.finish ?? inventoryItem.finish`; idioma y sello del renglón (`backend/prisma/schema.prisma:1907-1912`). Consulta propia: `top()` corta a 10 por importe.
- **Pedida:** cartas (no términos ni Pokémon) con `lowSignal:false`, con el significado de «Demanda sin stock» (`modules/demand/demand-gaps.service.ts:208-270,305-307`): cuentas activas con la carta en su lista de deseos, personas que la buscaron, y ninguna pieza a la venta de la carta. Las da un **lector ligero** de `demand` (sin precios ni cotizaciones); `report` no se llama ni cambia. Tope de 200 **cartas** por score ↓, clientes + personas ↓, `cardId`. Es por carta: se cuelga del acabado más vendido; sin ventas, del de la lista de deseos; sin ninguno, del primero de `Card.availableFinishes` en orden normal, holofoil, reverse holo, resto.
- **Hueco** (`onHandQty < 2`): piezas propias (`ownerType='platform'`) en `in_stock` o `listed` (`schema.prisma:133-144`), misma variante, idioma y versión. El 2 es el objetivo por defecto del dueño (`modules/pricing/variant-controls.service.ts:64`). Lo apartado o vendido no cuenta.
- **No se sugiere:** sellado, gradeadas, otro idioma o liga, producto aparte (`promo`, `deck_exclusive`); acabado fuera de `availableFinishes`; bounty encendido en cualquier estado (ya está en la lista); precio de compra a mano (`buyOverrideCents`); sin precio de mercado, o retenido por el candado de carta rara (`variant-pricing.ts:199,221-223`); tarifa ≥ mercado (un bounty pagaría igual o menos, `HECHOS.md:29`); términos sueltos o nombres de Pokémon; huecos del álbum sin venta ni demanda.
- **Orden:** vendidas ↓, clientes + personas ↓, en inventario ↑, mercado ↓, `cardId`+acabado. La respuesta trae **todas** las sugeribles; la pantalla pinta **5** (la lista queda a un toque, §4) y «showMore», que cuenta todas las ocultas, añade 20 sin pedir de nuevo.

## 2. Precio y cantidad (centavos enteros)
Con `T` = tarifa vigente (curva de compra) y `M` = mercado, del mismo cuerpo que valida el alta (`variant-controls.service.ts:519-533`), solo si `T < M`: `mitad = ceil((T + M) / 2)` y `precio = min(M, ceil(mitad / 100) × 100)`. Así `T < precio ≤ M`: pasa `isBountyEffective` (`common/pricing-curve.ts:750-758`) y se paga completo (`common/money.ts:258-260`). La función vive una vez, en el servidor.
- El servidor además compone la fila con `composeVariantPricing` y un bounty hipotético; solo la emite si queda `effective` con `payoutCents` no nulo.
- **«Precios con evidencia»:** en `on` el cotizador ancla `M` o pausa el bounty (`buylist.service.ts:1078-1100,1689-1704`), pero el alta valida contra el mercado crudo. Por eso, si `PriceEvidenceService.readerForCards(…).variant(cardId, finish)` devuelve evidencia, la variante **no se sugiere** y cuenta en `noMarket`. En `off`/`shadow` el lector es `null` y no excluye nada.
- **Cantidad:** 2. El alta manda `targetQty = priorAcquiredQty + cantidad`: el contador de compras no se reinicia (`variant-controls.service.ts:534-538`). Límite aceptado: el aviso «no comprar» de la mesa compara inventario contra ese total (`buylist.service.ts:5143-5151`); el gasto lo frena el apagado solo.
- Sin precio de mercado, con revisión de precio vigente o sin bounty válido: no aparece y se **cuenta** en `skipped`. El alta a mano desde el binder sigue igual.

## 3. Contrato de la lectura
`GET /api/v1/admin/pricing/bounty-suggestions[?cardId=&finish=]` — `super_admin`, solo lectura, controlador propio (no el de `admin/pricing/bounties`).
```
{ generatedAt, salesWindowDays: 90, searchWindowDays: number|null,
  sources: { sales:'ok'|'error', wishlist:'ok'|'error', search:'ok'|'off'|'error' },
  skipped: { noMarket, ruleAboveMarket, manualBuyPrice }, rows: [{ cardId, finish, name, number, setName, imageSmallUrl?, soldPieces, onHandQty, wishlistCustomers, searchPeople,
           marketCents, marketCapturedDate: string|null, curveQuoteCents, suggestedPriceCents, wantedQty: 2, priorAcquiredQty }] }
```
`cardId` y `finish` son filtros opcionales e independientes; vacío o solo espacios ≡ ausente. `400 VALIDATION_ERROR`: `finish` fuera de enum; `cardId` repetido, de más de 200 caracteres o con un carácter de control (U+0000–001F, U+007F; se mira antes de recortar). Uno que no existe ⇒ `200` sin filas; no se exige UUID. Con `cardId`, ventas y demanda se leen solo de esa carta, sin topes. Sin filtros, todas las sugeribles, ya ordenadas. `skipped` cuenta solo lo que pasa los filtros.
**Censo C-EQ-1:** `finish`, clase E, ya transcrito (`REGISTRO.length` 140).

## 4. Pantalla y paso a bounty
En «Bounties» (`/admin/m2/bounties`), bloque nuevo **arriba** de la lista, con su propia petición: la lista no lo espera. Junto al título, siempre, «Ir a tus bounties» / «Go to your bounties» (`goToList`): baja a los filtros de la lista y les da el foco (bloque llamado «Filtros de tus bounties» / «Your bounty filters», `admin.m2.bounties.filters.regionLabel`). Dos toques: «Crear bounty» abre el formulario en la fila (precio y cantidad llenos, editables) y «Confirmar bounty» guarda.
1. Al abrir y al confirmar, el navegador vuelve a pedir esa fila (`cardId`+`finish`).
2. Al confirmar, si cambió `curveQuoteCents`, `marketCents`, `onHandQty` o `priorAcquiredQty`: **no guarda**, pinta lo nuevo y exige otro toque. Si el dueño **no** tocó el precio, pasa al sugerido nuevo (`changed`); si escribió el suyo, **se conserva** (`changedKept`; si no supera la nueva `T`, `changedKeptLow`), también tras `BOUNTY_BELOW_RULE`, junto al aviso del rechazo. Escribir en el precio quita ambos avisos. Si ya no viene la fila (al abrir o confirmar): no guarda, avisa `gone` y recarga sugerencias **y lista**.
3. Si no cambió: `PUT /admin/pricing/variant-controls/:cardId/:finish` con solo `{ bounty: { enabled:true, priceCents, targetQty } }` (`frontend/src/lib/api.ts:5013`); los precios a mano no se tocan. Con `422 BOUNTY_BELOW_RULE` se avisa y recarga.
4. Precio ≤ `T`: botón apagado con `admin.bounty.mustBeHigherHint`. Precio > `M`: se permite, con «capHint».

Tras guardar se refrescan sugerencias y lista. **Guardado sin respuesta** (`PUT` sin respuesta legible, `2xx` sin `pricing` o `5xx`; no un `4xx`): cierra el formulario, avisa `saveUnknown` fuera de la fila, recarga ambas y no reenvía. Tras `BOUNTY_BELOW_RULE` sin cifras nuevas, solo sale el rechazo. `error.BOUNTY_BELOW_RULE` (previo, tres pantallas): «Un bounty tiene que pagar más que la tarifa vigente ({suggested}).» / «A bounty must pay more than the current rate ({suggested}).». El texto `admin.m2.bounties.empty.body` cambia a `emptyBody`.

Textos (`admin.m2.bounties.suggestions.*`):

| Clave | es | en |
|---|---|---|
| title | Sugerencias | Suggestions |
| lead | Cartas que se vendieron o te están pidiendo y de las que tienes menos de 2. Nada se activa hasta que confirmes. | Cards that sold or are being requested and that you have fewer than 2 of. Nothing turns on until you confirm. |
| sold | {count, plural, =0 {Sin ventas} one {# vendida} other {# vendidas}} en {days} días | {count, plural, =0 {No sales} one {# sold} other {# sold}} in {days} days |
| onHand | {count, plural, =0 {No te queda ninguna} one {Te queda #} other {Te quedan #}} | {count, plural, =0 {None left} one {# left} other {# left}} |
| wishlist | {count, plural, one {# cliente la tiene en su lista de deseos} other {# clientes la tienen en su lista de deseos}} | {count, plural, one {# customer has it on their wishlist} other {# customers have it on their wishlist}} |
| searched | {count, plural, one {# persona la buscó} other {# personas la buscaron}} en {days} días | {count, plural, one {# person searched for it} other {# people searched for it}} in {days} days |
| prices | Hoy pagas {rate} · Mercado {market} ({date}) · Sugerido {price} | You pay {rate} today · Market {market} ({date}) · Suggested {price} |
| showMore | Ver más ({count}) | Show more ({count}) |
| create | Crear bounty | Create bounty |
| qty | Cuántas quieres conseguir | How many you want to get |
| history | Ya compraste {count} con un bounty anterior. Esta cantidad es adicional. | You already bought {count} with an earlier bounty. This quantity is on top. |
| capHint | Pagarás como máximo {market}, el precio de mercado. | You will pay at most {market}, the market price. |
| confirm | Confirmar bounty | Confirm bounty |
| changed | Cambiaron las cifras de esta carta. El campo tiene el sugerido nuevo: revísalo y confirma otra vez. | This card's figures changed. The new suggestion is filled in: check it and confirm again. |
| changedSame | Cambiaron las cifras de esta carta; el sugerido sigue igual. Revísalas y confirma otra vez. | This card's figures changed; the suggestion is the same. Check them and confirm again. |
| changedKept | Cambiaron las cifras de esta carta. Se conserva tu precio ({price}); el sugerido ahora es {suggested}. Confirma otra vez. | This card's figures changed. Your price ({price}) is kept; the suggestion is now {suggested}. Confirm again. |
| changedKeptLow | Cambiaron las cifras de esta carta. Se conserva tu precio ({price}), pero no supera la tarifa ({rate}). Sugerido: {suggested}. Para confirmar, escribe uno mayor que la tarifa. | This card's figures changed. Your price ({price}) is kept but is not above the rate ({rate}). Suggested: {suggested}. To confirm, enter one above the rate. |
| gone | Esta carta ya no se sugiere. Revisa en la lista de bounties si ya tiene uno. | This card is no longer suggested. Check the bounty list to see whether it already has one. |
| saveUnknown | No llegó respuesta al guardar: no se sabe si el bounty se creó. Revisa la lista de bounties antes de intentarlo otra vez. | No reply arrived after saving, so it is unknown whether the bounty was created. Check the bounty list before trying again. |
| empty | Por ahora no hay cartas que sugerir. | No cards to suggest right now. |
| skipped | No se sugieren: {reasons}. | Not suggested: {reasons}. |
| skippedNoMarket, skippedRule, skippedManual (`{reasons}`: solo los > 0, unidos con « · ») | {count} sin precio de mercado confiable; {count} donde tu tarifa ya paga el mercado o más; {count} con precio de compra puesto por ti | {count} without a reliable market price; {count} where your rate already pays market or more; {count} with a buy price you set |
| searchOff | Las búsquedas están desactivadas: no se cuentan. | Searches are turned off, so they are not counted. |
| demandError | No se pudo leer todo lo que piden los clientes. La lista puede estar incompleta. | Some customer requests could not be read. The list may be incomplete. |
| salesError | No se pudieron leer las ventas. Solo se muestra lo que piden los clientes. | Sales could not be read. Only customer requests are shown. |
| loadError | No se pudieron cargar las sugerencias. | Suggestions could not be loaded. |
| emptyBody | Un bounty es una oferta de compra premium: pagas por encima de tu tarifa hasta juntar las piezas que quieras. Créalo desde una sugerencia o desde la variante, en el binder. | A bounty is a premium buy offer: you pay above your rate until you get the copies you want. Create it from a suggestion or from the variant, in the binder. |

`{date}` nulo ⇒ se omite el paréntesis. Acabado: rótulos `finish.*`. «Cancelar» y «Reintentar»: `common.cancel` y `common.retry` ya existentes. Un aviso de resultado (guardado, rechazo, cambio, `gone`, `saveUnknown`) se anuncia una vez: recibe el foco su contenedor, nombrado con el texto, sin `role="alert"` ni `status`.

## 5. Costo, fallas, permisos
- Se calcula al abrir el bloque, sin job ni caché; la tienda no lo llama. Candidatas: hasta 200 variantes más vendidas + 200 cartas pedidas. Lecturas en lote, sin N+1, y sin encolar precios.
- **Tiempo** (p95 de 20 llamadas, siembra de §7): lista ≤ **3 s**, una fila ≤ **1 s**. Si no se logra, parar y avisar con el reparto del tiempo; no se sube el tope.
- Falla ventas o demanda: se muestra la otra y se avisa. Fallan ambas, o fallan inventario, precios, evidencia (en `on`) o bounties: error; **nunca** se sugiere sin saber precio y existencia. Reintento: el del cliente al reabrir o con «Reintentar».
- Precio atrasado: se muestra su fecha; rigen las reglas de frescura que ya aplica la lectura de referencias.
- Regla AUTO: (a) sin job; (b) `GET` idempotente; (c) dato dudoso ⇒ fuera y contado, sin lista de pendientes; (d) cartas y sets salen de ventas y catálogo.
- `super_admin`, igual que «Bounties» (`admin-bounties.controller.ts:63-64`). Solo conteos: ningún id, correo ni nombre de cliente (lista blanca de claves). Leer no se audita; el alta deja `pricing.variant_controls` con antes y después (`variant-controls.service.ts:189-196`).

## 6. Aceptación
1. Vendida hace 10 días con 0 o 1 pieza y `T < M` aparece; con 2 no; vendida hace 91 días o `refunded` no cuenta. **Rojo:** quitar el filtro de fecha, contar `refunded`, o `< 2` → `≤ 2`.
2. Carta con clientes en lista de deseos, sin ventas y sin piezas aparece; con `lowSignal` o `kind:'term'` no. **Rojo:** quitar la fuente demanda o su filtro.
3. Gradeada, sellado, español o liga no suman a vendidas ni a inventario. **Rojo:** quitar el filtro de versión o de tipo.
4. `T=6000, M=10000 ⇒ 8000`; `T=6001, M=10000 ⇒ 8100`; `T=9990, M=10000 ⇒ 10000`; siempre entero, `> T`, `≤ M`. **Rojo:** proponer `M`, o redondear hacia abajo.
5. Cada exclusión de §1 no sale; las tres de `skipped` se cuentan. **Rojo:** quitar cualquiera.
6. Toda fila emitida, mandada tal cual al `PUT` real, responde `200` y queda `activa`; con historial de 3, `targetQty=5`. **Rojo:** `targetQty = cantidad`.
7. Cambio de `T`, `M`, inventario o historial entre abrir y confirmar ⇒ cero `PUT` y aviso. **Rojo:** confirmar sin volver a pedir la fila.
8. Sin «Confirmar bounty» no hay ningún `PUT`; el `GET` no escribe en ninguna tabla. **Rojo:** guardar al primer toque.
9. Otro rol ⇒ `403`; las claves de la respuesta son exactamente las de §3. **Rojo:** bajar el rol o añadir un dato de cliente.
10. Falla de una fuente ⇒ `200` con su aviso; falla de precios o inventario ⇒ error, sin filas. **Rojo:** tragar la falla y devolver `onHandQty:0`.
11. El número de consultas propias no crece con el de filas. **Rojo:** leer referencia o inventario fila por fila.
12. Los criterios 4 y 6 valen en `off`, `shadow` y `on`: en los tres, `suggestedPriceCents` de cada fila es lo que paga el cotizador tras el alta. En `on`, una variante con evidencia no sale y se cuenta; en los otros dos sí sale. **Rojo:** no consultar el lector de evidencia.
13. Con 25 sugeribles la respuesta trae 25, se ven 5 y «showMore» (20) enseña el resto. **Rojo:** cortar en el servidor.
14. Ni la lista ni la fila ejecutan los reportes de demanda o de deseos. **Rojo:** volver a llamar `report`.
15. El lector da las mismas cartas, conteos y acabado deseado que las filas `card` sin `lowSignal` de `report` sin tope; 200 términos con más score no desplazan a una carta. **Rojo:** contar cuentas inactivas o cartas con pieza a la venta; topar antes de filtrar a cartas.
16. `cardId`+`finish` da la misma fila que la lista leyendo solo esa carta. **Rojo:** calcular todo y filtrar al final.
17. `finish` o `cardId` solos ⇒ `200` filtrado y censo verde. **Rojo:** restaurar el `400` de pareja, o contar omitidas fuera del filtro.
18. Con precio escrito y un cambio, el campo lo conserva, avisa con `changedKept` y hace cero `PUT`; el toque siguiente manda ese precio. Si no supera la nueva `T`: `changedKeptLow` y botón apagado. Al escribir no queda aviso. **Rojo:** reponer siempre el sugerido, pedir otro toque con el botón apagado o dejar el aviso viejo.
19. Respuesta del `PUT` perdida ⇒ `saveUnknown`, lista con el bounty, un solo `PUT`; `gone` también la recarga. **Rojo:** «No se creó nada».
20. Con 5 filas, a 390×844 y 1280×800, `goToList` se ve sin desplazar; al tocarlo la lista queda en la ventana, con foco. **Rojo:** quitarlo.
21. `cardId=%00` o `a%01` ⇒ `400`; `x` ⇒ `200` vacío. **Rojo:** el control llega a la base.
22. Sugerido igual ⇒ `changedSame`; omitidas sin ceros; sin «mismo importe». **Rojo:** `changed` siempre o frase fija.
**Reparto:** backend 1-6, 9-12, 14-17, 21; frontend 6-8, 13, 18-20, 22; `qa` y `seguridad-lead`.
## 7. Siembra de tiempo
- 20,000 cartas, 200,021 referencias, 40,025 piezas, 10,003 renglones, 3,000 deseos, 6,000 búsquedas; 400 sugerencias. Tienda real: NO MEDIBLE.

**Ratificado:** sin miniatura; sin omitidas no hay línea; aviso «Bounty guardado»; el botón nombra el acabado; candado de carta rara sin prueba mientras no dispare (`common/pricing-curve.ts:578-579`); «ni alta» (184(f)) rige para la LISTA, el bloque sí da de alta, de una en una.
**NO cambia:** cómo paga o se apaga un bounty, el tablero público, el alta desde el binder, la lista actual, los reportes de demanda, `schema.prisma`, el conector. **Fuera:** descartar u ocultar sugerencias, alta en bloque, avisos por correo, huecos de álbum, contar compras en camino como inventario. **Reversa:** revertir el commit; los bounties creados quedan como cualquier otro y se apagan en la lista.

## 8. Preguntas al dueño (rige el defecto)
1. ¿Qué son para ti los «huecos»? Defecto: cartas que se vendieron o te piden y de las que tienes menos de 2; no las casillas vacías del álbum que nadie ha pedido.
2. ¿Qué precio propongo? Defecto: a la mitad entre tu tarifa y el mercado (pagas $60, mercado $100 ⇒ $80).
3. ¿Cuántas piezas propongo conseguir? Defecto: 2.
4. ¿Cuánto tiempo hacia atrás miro las ventas? Defecto: 90 días.
