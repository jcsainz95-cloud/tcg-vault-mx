# §NETO-VENDEDOR — El depósito que lee el vendedor es el que se le va a depositar
BA-Q2 y L4-Q2 · `backend` y `frontend` (`buylist`) · antes 2027-01-08 · tras §BAJA-ACEPTADA · sin esquema, migración, verbos, códigos ni job.
## 1. Dato: solo en el detalle del vendedor (`getMine`: su `GET` y los `POST` que lo devuelven; dueño o `404`)
`deposit: {state:'estimated'|'current'|'paid', grossCents:int|null, shippingFeeCents:int|null, netCents:int, pendingRevision:bool} | null`
`items[].depositCents: int|null` (lo que la línea suma; `0` = no se paga).
- Función pura nueva en `buylist-payout.ts` sobre `projectPayoutNetCents` (`:157`, la de la mesa) y `computePayoutNetCents` (`:24`, la del pago). El front no suma ni resta.
- **No pagada**, con `offerState='sent'` y estado `aceptada`, `en_transito`, `recibida`, `verificacion` o `aprobada`: `estimated` ⇔ `isFinal=false`; si no, `current`. `pendingRevision` ⇔ `hasLivePendingRevision` en alguna línea no vencida.
- **Fila mal** (§BAJA-ACEPTADA regla 8): llega corregida por `publishedSellRequest`; `sellerDepositOf` no la corrige aparte. Solo baja, no escribe.
- **Baja vencida sin sellar** (`proposedAt ≤ revisionCutoff(now)`; el barrido es diario, `scheduler.service.ts:286`): cuenta fuera, como sellada, y el `revision.state` del vendedor sale `expired` (texto `es.json:1220`, sin botones).
- **Pagada:** `netCents = payoutNetCents`, sin recalcular. Bruto (`approvedTotalCents`), envío y `depositCents` viajan solo si `max(0, bruto − envío) = payoutNetCents` y las líneas suman el bruto; si no, `null`. Sin `payoutNetCents`: `deposit:null`.
- Resto: `null`. `offer`, DTO de admin, lista y correos: sin cambio.
## 2. Pantalla (es/en)
**Sin cambio:** no pagada ni cerrada y `deposit.netCents = offer.netCents` (o `ofertada`): el bloque de HOY tal cual (cifras de `offer`, `netLabel`, `ruleParagraph`), sea `estimated` o `current`.
| Caso (500→400, envío 180; hoy siempre 320) | Debe leer |
|---|---|
| `ofertada`; aceptada o en revisión sin cambio de cifra | 320, como hoy |
| baja pendiente | estimado 220 y aviso |
| baja aceptada, antes y después de aprobar | 220 |
| baja rechazada o vencida; carta rechazada o no llegada | sin esa línea |
| pagada | lo sellado |
| cerrada sin pago, o pagada sin dato | las cifras de `offer`, rótulo «Lo que te ofrecimos», sin prosa |
- **Bloque nuevo** (cifra distinta, o pagada aun sin oferta): tres cifras de `deposit` (bruto o envío `null`: solo el neto); si difiere, debajo «Lo que te ofrecimos». `current`: `netLabel` (`es.json:1426`) y `ruleParagraph` (`:1427`); `estimated` y `paid`: sin prosa. `grossLabel` (`:1424`) cuenta líneas con `depositCents>0`.
- Campo **ausente** (API vieja): como hoy. En persona: sin renglón de envío.
- Líneas compradas (`offerDecision='buy'`), solo si `depositCents ≠ offeredPriceCents`: se enseña `depositCents` con «Antes ofrecimos {amount}» (`es.json:1205`), o «No entra en el depósito» si es `0`; y no se pinta `BuylistBreakdown` (L4-Q2). Las demás, como hoy. Vale en la lista de la oferta y en «Tus cartas».
- **Frase de versión** (`sellerFlujo.version.lower`/`higher`): no se pinta, ni su desglose (queda «Llegó como …»), si la baja ya no está `pending`, la carta está `rechazada`, o está `aprobada`, `convertida_inventario` o `pagada` y `depositCents` es un número distinto de su cifra.
- Pagada sin oferta mostrable: sin «Lo que te ofrecimos». Textos nuevos: `sellerFlujo.deposit`.
- **Prosa del servidor:** la condición y `consequence` no llevan cifra: verbatim. `terms.rule` sí lleva el neto y la página no la pinta: que siga así.
- Nuevos, `estimated`: «Se te depositarían (estimado)» / «You would receive (estimate)»; nota «Puede cambiar cuando revisemos tus cartas.» / «It may change once we check your cards.»; con baja pendiente, en su lugar, «Cuenta con el nuevo precio propuesto, que aún no aceptas.» / «Includes the proposed new price, which you have not accepted yet.».
- Nuevos, resto: «Te depositamos» / «We deposited to you»; «Lo que te ofrecimos» / «What we offered you»; «No entra en el depósito» / «Not part of the deposit».
- **Reglas vigentes:** D31, 161(d) y BL-23 intactas; §23.5a, §23.5b y D43 intactas en «sin cambio». Excepción: cifra distinta, pagada o cerrada (la pantalla ya no repite el trato del correo; sin prosa en `estimated`, `paid` y cerrada); solo el neto, únicamente en pagada con totales incoherentes. `DESIGN_SYSTEM.md` está al tope: no se le añade; manda este anexo.
## 3. Criterios (rojo primero; centavos: ofertado 50000, aceptado 40000, envío 18000; HTTP sobre el DTO del vendedor)
- **NV-1** Sin cambio 32000; pendiente 22000 `estimated` y `pendingRevision`; aceptada 22000 `current` y línea 40000, antes y después de aprobar; `ofertada` y cerradas `null`; `offer.netCents` 32000 siempre. Rojo: devolver `offer.netCents`.
- **NV-2** Dos cartas (50000 y 30000): aceptar una baja, rechazar la otra, aprobar; `pay-spei` con `expectedNetCents = deposit.netCents` da `200` y sella lo mismo (con y sin persona, 2/2). Rojo: sumar `offeredPriceCents`.
- **NV-3** `rechazada`, `not_received`, baja declinada, vencida sellada y vencida sin sellar (5/5), con 50000 + 30000: queda una, neto 32000 o 12000, la otra `depositCents:0`. Rojo: no excluirla (la última: no mirar la fecha).
- **NV-4** Fila mal a 50000: 22000. Rojo: sin normalizar. Aceptado 40000 con 30000 guardado: 12000. Rojo: usar siempre `revisedPriceCents`.
- **NV-5** Pagada: cambiar después líneas o total no mueve `netCents`; total incoherente: bruto, envío y líneas `null`; sin `payoutNetCents`: `null`. Rojo: recalcular.
- **NV-6** Otro usuario `404`; lista y admin sin las claves nuevas. Rojo: ponerlas en `itemDTO` para todos.
- **NV-7** Pantalla es/en, 390 y 1280, cada fila de §2; sin cambio de cifra, texto idéntico al de hoy (sin «estimado»); con baja aceptada no hay «320» salvo en «Lo que te ofrecimos» ni «500» salvo en «Antes ofrecimos». Rojo: bloque nuevo con cifra igual; leer `offer.netCents` con cifra distinta.
- **NV-8** Bruto − envío = neto a la vista (salvo piso 0). Rojo: mezclar cifras de `offer` y `deposit`.
- Pruebas: se **añaden** casos y el campo en fixtures; ninguna aserción previa cambia (tampoco `e2e/buylist-offer.spec.ts`), ni pago, mesa o §BAJA-ACEPTADA. Si una queda roja, PARAR. Única excepción: `no-llego-aprobada.e2e-spec.ts:480`, que se estrecha (NV-11).
## 4. Compuerta, límites y reversa
- `qa`: cada fila de §2, es/en. `seguridad-lead`: NV-2, 4, 5, 6; carreras aceptar/aprobar/pagar (tras cada una el `GET` coincide con lo sellado) y `offer` intacto.
- Además, `qa`: la frase de versión con baja en sus 5 estados y carta `rechazada`; tras responder o elegir recogida, sin recargar, cifras = `GET`.
- Además, `seguridad-lead`: esos `POST` (repetidos también) con `404` ajeno y `deposit` = `GET`; baja vencida: aceptar da `409` y `deposit` igual antes y después del barrido; `pay-spei` sobre fila viva con `closedAt` o `paidAt` no paga.
- Límites: un alza por versión sin aprobar no entra (se lee de menos). `current` cambia si la mesa re-decide. Con piso 0 la resta no cuadra. `consequence` sigue diciendo «al precio de esta oferta» tras una baja aceptada.
- Deuda §AJUSTE-PANTALLA (`frontend` y `backend`, antes 2027-01-31): sin oferta, «Nuevo total (ajustado)» (`es.json:1474`) lo suma la pantalla; el total cotizado de la lista no dice qué es, ni el cotizado por carta en «Tus cartas».
- Deuda (`backend`, antes 2027-01-31): fila vieja viva con `closedAt` o `paidAt` debe dar `deposit:null` (hoy da cifra); la lista aún dice «propuesta esperando» en la baja vencida sin sellar.
- Reversa: revertir el código basta (campo aditivo, nada escrito).
## 5. Pregunta abierta (dueño)
- Cuando el depósito cambia, ¿el vendedor sigue viendo debajo «Lo que te ofrecimos: MX$…»? **Por defecto: sí.**
## 6. NV-S2: lote aparte, se publica ANTES (desde `production`); este no sale sin él
- Entra al depósito la línea `buy` no `rechazada`; `rejectionCode` no decide: quitar `|| not_received` (`buylist-payout.ts:175`). `approve`/`adjust` desde `rechazada` lo dejan `null` y, con `received` igual a lo declarado, dan `200`. Filas viejas: bien al leer.
- **Paso 0** (`backend`, en `production`, EN): «No llegó»→`approve` sin `received`: mesa 12000, pago 62000; con él: `409`. Si no, PARAR.
- **NV-9** HTTP (50000+30000, «No llegó» la de 50000): →aprobar, y aprobar→`reject-items`→aprobar: mesa = sellado = 62000 a la primera, con y sin `received`; fila vieja igual; leer no escribe. Rojo: dejar `:175`.
- **NV-10** Ya unido aquí, con baja aceptada (40000): mesa = `deposit` = sellado = 52000.
- **NV-11** Sin pagar, línea `isReturnedStillCounted`: fuera de `deposit` y `depositCents:0`, sin escribir. 50000+30000 `aprobada`, bruto/neto: devuelta la de 50000, 30000/12000; la de 30000, 50000/32000 (2/2; = sellado tras «Quitar de la cuenta»). Rojo: contarla (62000); excluirla en `pagada` (sellada 80000/62000 sigue igual, su línea 50000). En `:480`, con/sin `pickupDoneAt` todo es igual salvo `deposit.grossCents` 30000/80000, `deposit.netCents` 12000/62000 y su `depositCents` 0/50000.
