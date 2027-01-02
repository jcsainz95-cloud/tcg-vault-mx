# API_CONTRACT · §CREDITO-TIENDA (crédito en tienda para quien nos vende)

> Anexo de `API_CONTRACT.md`. `PROJECT.md` > este anexo > código. Módulos `buylist`/`orders`/`payments`/finanzas ⇒ gates
> qa + seguridad-lead. Dueño (JC), 2026-12-31: «Quisiera que solo fuera 10% más que el dinero». Lo demás aquí es
> recomendación del plan, no objetada (`DECISIONES.md`). Construido en `3051d48d`, salvo lo marcado **** (se construye
> ahora). Las citas `fichero:línea` de §1-§3 son de la base previa `7f05e75`.
> ⚠️ **No se enciende sin el visto bueno del contador (§11).** Nace apagado.

## 1. Reglas de negocio

1. Quien vende elige **efectivo (SPEI, como hoy)** o **crédito en tienda**. El crédito es la oferta en efectivo de las cartas
   más un porcentaje (dial, semilla 10). Vale igual para inglés, español, liga, bounty y precio a mano.
2. Cálculo por línea, en enteros, **un solo redondeo (hacia abajo)**:
   `creditLine = max(cash, min(floor(cash × (100 + pct) / 100), cap))`; `cap` = valor de mercado de esa versión; sin
   referencia (`null` o ≤ 0) no hay tope. `cash ≤ 0` ⇒ `creditLine = cash`. 700 → 770.
3. El extra es de **cartas** (`productType` `raw` y `graded`). Sellado vendido a la tienda: `creditLine = cash`.
4. La guía se descuenta completa **después** del extra: `net = max(0, Σ líneas − envío)`. 700−180 = 520 efectivo;
   770−180 = 590 crédito. En persona no hay descuento. El mínimo de oferta se sigue midiendo en efectivo.
5. Interruptor `store_credit_enabled`, semilla `off`. Apagado: no se congela porcentaje en ofertas nuevas, no se puede
   elegir ni cambiar a crédito una solicitud que no lo hubiera elegido, y todo se comporta como hoy. Las elecciones de
   crédito ya hechas se pagan en crédito y los saldos se gastan y devuelven **siempre**.
6. **Porcentaje congelado al emitir la oferta** (`SellRequest.storeCreditBonusPct`, escrito en la misma transacción que
   `offerSentAt`; una re-emisión lo vuelve a congelar). `null` ⇒ esa oferta no tiene crédito (ofertas enviadas antes de
   encender, flujo legado sin oferta, o apagado). Ajustes de precio, bajas y rechazos recalculan **las dos** cantidades:
   el crédito se deriva siempre, nunca se guarda por línea hasta pagar.
7. El cliente elige al aceptar y puede cambiar mientras no esté pagada, cerrada ni **fijada**. Revelar la CLABE fija
   efectivo (la transferencia puede estar saliendo): `SellRequest.payoutLockedAt`, que no se borra. El admin ve la
   elección, no la cambia.
8. Se abona **solo** cuando el súper-admin aprueba el pago. Exactamente una vez; nunca SPEI y crédito para la misma solicitud.
9. **Topes e INE: se miden sobre el efectivo, igual que hoy**, elija lo que elija el cliente (miden el valor de las cartas
   que se compran). Encender el crédito no mueve ningún tope a quien cobra en efectivo. Una solicitud pagada en crédito
   cuenta en el acumulado mensual con su **bruto equivalente en efectivo**, nunca con 0 ni con el valor en crédito.
10. **CLABE: se sigue pidiendo al crear la solicitud** (`buylist.service.ts:2724-2759`). La elección llega después (al
    aceptar) y el límite de solicitudes abiertas por CLABE (`buylist.service.ts:3047`) es el único cruce entre cuentas:
    quitarla abriría un hueco. Pagar en crédito no la usa.
11. Saldo = **libro que solo se agrega**; nunca negativo; no vence; no se convierte en efectivo; personal e intransferible.
    No aplica a proveedores (§PROV) ni a invitados.
12. El crédito es **forma de pago**, no descuento: subtotal, IVA, `totalCents`, `discountCents`, comisión incluida (§D9) y
    precios no cambian.

## 2. Gasto en el checkout

- Solo con cuenta. Casilla «Usar mi crédito». **No** se combina con código de descuento (§DSC) ni con SPEI.
- Elegible: líneas cuyo tipo esté en el dial `store_credit_scope` (semilla `["raw"]`; abre `graded`, `sealed`,
  `accessory`; el paquete de energías es `accessory`). **Nunca** envío, retiros de bóveda ni Card Show.
- `applied = min(saldo, Σ elegible)`. `card = total − applied`.
  Si `0 < card < 1000` (`StripeService.MIN_CHARGE_CENTS`, `stripe.service.ts:103`) ⇒ `applied = total − 1000` (se deja
  MX$10 a la tarjeta); si queda `applied ≤ 0` ⇒ no se usa crédito (`unavailableReason: 'below_card_minimum'`).
  `card = 0` es válido (se paga todo con crédito, sin Stripe).
- Stripe cobra `total − creditAppliedCents`. Cambian: `attachPaymentIntent` (`orders.service.ts:2114`),
  `paymentIntentForReuse` (`:1323`) y la guarda H1 (`payments.service.ts:352-353`).

### 2.1 Apartar, consumir, liberar (modelo: `discounts/redemption.ts`)

| Momento | Dónde | Efecto |
|---|---|---|
| Crear sesión | tx de `createSession` (`orders.service.ts:1906-2047`), tras sustituir las propias y antes de reservar | baja saldo con CAS (`balance ≥ X`), `StoreCreditHold reserved`, entrada `apartado` (−X), `Order.creditAppliedCents = X` |
| `pending → failed` (rechazo, vencido, cancelado, sustitución, falla del PI) | dentro de `failPendingOrder` (`orders/reservation.ts:76-97`), junto a `releaseOrderRedemption` | `released`, entrada `liberacion` (+X). Único sitio |
| Liquidar | tx del settle, junto a `consumeOrderRedemption` (bóveda `payments.service.ts:415` **y** `settleDirectShipOrder` `:679`) | `consumed`, entrada `consumo` (0) |
| Pago tardío con apartado `released` | misma tx | reaparta (CAS). Sin saldo ⇒ rollback, orden sigue `failed` y **se devuelve sola** toda la parte de tarjeta (llave `late-nocredit:<orderId>`) |
| `charge.refunded` total de orden nunca liquidada, y `releaseRefundedUnsettled` (`orders.service.ts:1407`) | su tx | libera el apartado |
| Contracargo | — | un apartado `reserved` pasa a `consumed`. Lo consumido **no** se devuelve solo, ni al perder la disputa |

- **Reuso** (`orders.service.ts:1922-1931`): se reusa solo si además coincide «usa crédito» (sí/no); si no, se sustituye.
  Con el apartado propio vigente se conserva el monto.
- **Todo con crédito (`card = 0`):** la orden nace `pending` sin PaymentIntent y se liquida tras el commit por **el mismo
  cuerpo** que el webhook: extraer de `onPaymentSucceeded` (`payments.service.ts:325-467`) un `settlePaidOrder(order)` que
  llamen ambos (bóveda, envío directo, correos, medición, lista de deseos; sin copiarlo). `stripeFeeCents = 0`; se omite
  `captureStripeFee`. Estas órdenes **no** se sustituyen ni las vence el barrido: si aparecen como propias ⇒ se liquidan y
  `409 PAYMENT_IN_PROGRESS`.

### 2.2 AUTO

(a) Job `store-credit-sweep` en `scheduler.service.ts`, cada 5 min: liquida órdenes `pending` pagadas 100 % con crédito;
libera apartados `reserved` de órdenes `failed`; reenvía correos de abono pendientes. Una vez al día compara
`account.balanceCents` con la suma del libro. (b) Todo es idempotente: se reintenta en la pasada siguiente.
(c) Descuadre: manda el libro (se corrige el saldo); si la suma fuera negativa se congela la cuenta (`frozenAt`, no gasta)
y sale aviso. (d) Sin tablas mantenidas a mano.

## 3. Abono al pagar la solicitud

`paySpei` (`buylist.service.ts:12308-12677`; `admin-buylist.controller.ts:806`) se factoriza en un cuerpo único
`settleSellRequestPayout(id, {method, speiReference?}, paidBy, expectedNetCents)` con **todas** las guardas actuales
(idempotencia, `paidAt/closedAt`, veredictos, baja pendiente, tope mensual, tx serializable, CAS de importes, bounty).

- El CAS del `updateMany` (`:12581-12598`) suma `payoutMethod` al `where`: un cambio de método concurrente ⇒ no se paga.
- `pay-spei` sobre `store_credit` y `pay-credit` sobre `spei` ⇒ `409 PAYOUT_METHOD_MISMATCH {payoutMethod}`.
- **`GET …/reveal-clabe` escribe:** antes de devolver la CLABE sella `payoutLockedAt` (conserva la primera fecha) con CAS
  sobre `payoutMethod = spei`; si el vendedor cambió a crédito en medio ⇒ `409 PAYOUT_METHOD_MISMATCH` y no revela.
- `pay-credit` con la cuenta no activa (bloqueada o dada de baja) ⇒ `409 STORE_CREDIT_ACCOUNT_NOT_ACTIVE {userStatus}`
  (`User FOR SHARE` al inicio de la tx, contra la baja).
- En crédito, en la misma tx: `payoutNetCents = 0` (no salió efectivo), `payoutCreditGrossCents`, `payoutCreditNetCents`,
  `payoutCashEquivalentNetCents`, entrada `abono` con llave `buylist:<sellRequestId>` (neto 0 ⇒ sin entrada) y
  `acquisitionCostCents` de las piezas ya convertidas = `creditLine` de su línea. `convertToInventory`
  (`buylist.service.ts:10808`) posterior usa el mismo valor.
- Replay ⇒ `200` con lo ya sellado. Correo «crédito abonado» post-commit (`creditNoticeSentAt`; lo reintenta el barrido).

**Auditar todos los lectores** de `payoutNetCents` (0 ya no significa «se le pagó nada»): `buylist-payout.ts:59-61` y
`:262-275` (en crédito: `payout` muestra lo abonado; `deposit = null`), `admin/pnl-buylist.ts:47-49` (envío retenido en
crédito = bruto crédito − neto crédito), `admin/reports-a/reports-a.service.ts:172,179,337` (lo entregado = efectivo +
crédito), `admin/reports-finance.service.ts:182` (§8), `buylist-notice.templates.ts:302-326` (⛔ nunca el correo «te
depositamos» en una pagada con crédito).

## 4. Reembolsos (cada parte regresa por donde entró)

- `PaymentRefund.amountCents` y `ManualRefund.amountCents` siguen siendo **el total devuelto al cliente**; nuevo
  `creditCents` = la parte en crédito. A Stripe/SPEI va `amountCents − creditCents`.
- Una sola función, llamada bajo el mismo candado de `Order` que crea la fila (`refund-ledger.service.ts:205`
  `createRows`; `manual-refund.service.ts:203`; y la vista previa). `T = totalCents`; `K` = crédito **consumido** por la
  orden (apartado liberado ⇒ 0); `R` = ya devuelto o comprometido (filas Stripe no fallidas + manuales vivas + crédito ya
  abonado de filas fallidas); `C` = su parte en crédito; `A` = monto nuevo; `inside = min(A, max(0, T − R))`:
  `credit = clamp( floor((R + inside) × K / T) − C, max(0, inside − ((T − K) − (R − C))), min(inside, K − C) )`.
  Lo que exceda `T − R` (compensación de «Por reponer») va **entero en crédito** si `K > 0`, en efectivo si `K = 0`.
- Invariantes: parte en crédito de lo cobrado ≤ `K`; parte por tarjeta ≤ `T − K`; reembolsando todo, suman exacto.
- El crédito se abona (entrada `devolucion`, llave `refund:<paymentRefundId>`) al pasar la fila a `submitted|succeeded`
  (`refund-ledger.service.ts` `grantCredit`). Fila `failed`: no abona; si la sustituye una manual, abona ahí con **la
  misma llave** y SPEI transfiere solo `amountCents − creditCents`. Manual de origen propio: `mrefund:<id de la primera>`;
  se abona al crearla; si no queda parte SPEI nace `paid`. Una re-emisión o sucesora hereda la parte y no re-abona.
- **Fila que falla después del total del panel de Stripe** (ese total la contó como comprometida; queda marcado en
  bitácora `store_credit.charge_fully_refunded`): abona su parte ahí mismo con `refund:<id>`.
- **Cancelar una manual** retira en la misma tx el crédito que ella (o su cadena) abonó y ninguna fila viva representa:
  entrada `devolucion` **negativa**, llave `mrefund-reversal:<id cancelada>`. Saldo disponible insuficiente ⇒
  `409 STORE_CREDIT_ALREADY_SPENT {creditCents, balanceCents}` y no se cancela. La re-emisión vuelve a abonar; como la
  llave base ya está usada, usa `<base>#<id de la fila nueva>`. Si entre tanto otra devolución usó el crédito de la
  orden, hereda solo lo que quede (`K − C`, más la compensación).
- **Un solo orden de candados: `Order` → cuenta de crédito** (cancelar: `ManualRefund` → `Order` → cuenta).
- `stripe.createRefund` tiene dos llamadores, ratificados: `executeRefund` y el pago tardío sin saldo
  (`payments.service.ts`, llave `late-nocredit:<orderId>`). Lo fija `test/refunds.candados.spec.ts`.
- El remanente de la orden (`refundedNonFailedCents`, `:265`; `orderFullRefundComponents`) resta también el crédito ya
  abonado por filas fallidas.
- Parte Stripe `= 0` ⇒ sin llamada a Stripe: la fila va `requested → succeeded` por la **misma** tx de confirmación.
- `requestFullRefund` (`order-refund.service.ts:111`) y `executeRefund` (`refund-ledger.service.ts:341-344`) dejan de
  exigir PaymentIntent cuando la parte por tarjeta es 0. Backend revisa los demás `stripePaymentIntentId` de reembolsos
  (carta entregada, faltante, accesorio de bóveda, «Por reponer»).

| Caso | Resultado |
|---|---|
| Total, carta suelta, faltante, accesorio (panel de la tienda) | reparto en proporción; correo dice cuánto a tarjeta y cuánto a crédito |
| Retiro entregado (manual SPEI) de una compra pagada con crédito | la parte de crédito vuelve como crédito; SPEI solo el resto |
| Panel de Stripe, parcial | solo tarjeta (`creditCents = 0`): no se toca el saldo |
| Panel de Stripe, total (`payments.service.ts:1053-1066`) | en esa tx, además, `K − C` vuelve a crédito (llave `order-refunded:<orderId>`) |
| Contracargo | sin devolución automática de crédito |
| 100 % crédito | todo vuelve a crédito, sin Stripe |
| Envío de retiro | nunca lleva crédito |

## 5. Modelo Prisma (migración `20270130000000_store_credit`)

```prisma
enum StoreCreditEntryKind { abono apartado consumo liberacion devolucion ajuste }
enum StoreCreditHoldStatus { reserved consumed released }
enum SellPayoutMethod { spei store_credit }

model StoreCreditAccount {
  userId       String    @id
  user         User      @relation(fields: [userId], references: [id], onDelete: Restrict)
  balanceCents Int       @default(0) // disponible; CHECK >= 0
  frozenAt     DateTime?
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
}

model StoreCreditEntry {
  id                String               @id @default(uuid())
  userId            String
  user              User                 @relation(fields: [userId], references: [id], onDelete: Restrict)
  kind              StoreCreditEntryKind
  amountCents       Int // con signo: apartado < 0; consumo = 0
  balanceAfterCents Int
  idempotencyKey    String               @unique
  orderId           String?
  order             Order?               @relation(fields: [orderId], references: [id], onDelete: Restrict)
  sellRequestId     String?
  sellRequest       SellRequest?         @relation(fields: [sellRequestId], references: [id], onDelete: Restrict)
  paymentRefundId   String?
  manualRefundId    String?
  reason            String?
  actorUserId       String? // null = sistema
  createdAt         DateTime             @default(now())

  @@index([userId, createdAt])
  @@index([orderId])
}

model StoreCreditHold {
  orderId     String                @id
  order       Order                 @relation(fields: [orderId], references: [id], onDelete: Restrict)
  userId      String
  amountCents Int // CHECK > 0
  status      StoreCreditHoldStatus @default(reserved)
  createdAt   DateTime              @default(now())
  consumedAt  DateTime?
  releasedAt  DateTime?

  @@index([userId, status])
}

// Columnas nuevas (más las relaciones inversas en User, Order, SellRequest)
// Order:           creditAppliedCents Int @default(0)          // CHECK 0 <= x <= totalCents
// SellRequest:     payoutMethod SellPayoutMethod @default(spei)
//                  storeCreditBonusPct Int?  payoutCreditGrossCents Int?  payoutCreditNetCents Int?
//                  payoutCashEquivalentNetCents Int?  creditNoticeSentAt DateTime?  payoutLockedAt DateTime?
// SellRequestItem: creditCapMarketCents Int?
// PaymentRefund:   creditCents Int @default(0)                 // CHECK 0 <= x <= amountCents
// ManualRefund:    creditCents Int @default(0)                 // CHECK 0 <= x <= amountCents
```

- Solo aditiva, con **una excepción declarada**: el CHECK `PaymentRefund_submitted_has_stripe_id_chk`
  (`20260929120000_m61…/migration.sql:269`) se recrea más amplio: `… OR "creditCents" = "amountCents"`.
- Trigger que rechaza `UPDATE`/`DELETE` en `StoreCreditEntry`. Saldo solo por `StoreCreditService` (`modules/store-credit/`),
  con `updateMany` condicionado; llave repetida ⇒ sin efecto.
- Limpieza PDB (`20261006_pdblimpieza_2_limpieza.sql`): las tres tablas son `conservar`; G-12 detiene la corrida si hay
  cualquier cuenta, movimiento o apartado, sin escribir nada.
- `creditCapMarketCents`: el **mismo mercado que entró a la curva** para la versión que se paga (tras castigo de idioma;
  el de la recibida si difiere). Se escribe donde se escribe `offeredPriceCents`/`receivedBreakdown`.
- Dinero puro en `common/store-credit.ts` (línea, neto, reparto, mínimo de tarjeta). La proyección reusa
  `projectPayoutNetCents` (`buylist-payout.ts:160`) sobre líneas convertidas a crédito; ⛔ sin segunda suma.
- Ajustes M10 (`settings.constants.ts`): `store_credit_enabled` `'off'`; `store_credit_bonus_pct` `10` (entero 0..50);
  `store_credit_scope` `["raw"]` (subconjunto de `raw|graded|sealed|accessory`). API: `storeCreditEnabled`,
  `storeCreditBonusPct`, `storeCreditScope`.

## 6. Endpoints y DTO (el front no calcula ningún monto)

**Público** (`storeCredit`/`creditPriceCents` son `null` apagado)
- `GET /buylist/quote-policy` +`storeCredit: {bonusPct} | null`.
- `POST /buylist/quote`, `/quote/batch`, `GET /buylist/bounties`: por línea +`creditPriceCents: number|null`, **hermano de
  `quote`** (no dentro). No hay total en crédito en el cotizador.

**Cuenta**
- `GET /users/me/store-credit?page&pageSize` → `{balanceCents, reservedCents, frozen, data:[{id, kind, amountCents,
  createdAt, orderNumber|null, sellRequestId|null}], page, pageSize, total}`.
- `GET /buylist/requests[/:id]` +`payoutMethod`, `storeCredit: {bonusPct, grossCents, shippingFeeCents, netCents,
  cashNetCents, canChoose, lines:[{itemId, creditCents}]} | null`; dentro de la `revision` de cada carta
  +`creditNetIfAcceptedCents`. `netCents` = neto en crédito; `cashNetCents` = neto equivalente en efectivo (lo que se
  transferiría hoy), **también con elección `store_credit`**, que es cuando `deposit = null`.
  **** `storeCredit.cannotChooseReason: 'locked'|'settled'|null`: `null` ⇔ `canChoose = true`; `settled` = pagada o
  cerrada (manda sobre `locked`); `locked` = `payoutLockedAt` sellado (`canChoose = false`).
- `POST /buylist/requests/:id/offer-response` `{decision, payoutMethod?='spei'}` (hoy `buylist.controller.ts:236`).
  Aceptar con `store_credit` una solicitud fijada ⇒ `409 PAYOUT_METHOD_LOCKED`.
- `POST /buylist/requests/:id/payout-method` `{payoutMethod}` → detalle. Solo dueño de la solicitud (ajena ⇒ 404), oferta
  aceptada, `paidAt`, `closedAt` y `payoutLockedAt` nulos (CAS). `409 PAYOUT_ALREADY_SETTLED`;
  `409 PAYOUT_METHOD_LOCKED` (fijada, pida el método que pida); `422 STORE_CREDIT_UNAVAILABLE`.
- `POST /checkout/quote` +`useStoreCredit?` → +`storeCredit: {balanceCents, eligibleCents, appliedCents, cardCents,
  scope: ('raw'|'graded'|'sealed'|'accessory')[], unavailableReason: 'nothing_eligible'|'below_card_minimum'|'frozen'|null}
  | null`. `scope` = dial `store_credit_scope`. Con saldo > 0 `storeCredit` viaja **siempre**, aun sin `useStoreCredit`
  (entonces `appliedCents: 0`, `cardCents` = total); `null` = sin saldo.
- `POST /checkout/session` +`useStoreCredit?`, `expectedCreditCents?` (obligatorio si `useStoreCredit`). Distinto ⇒
  `409 STORE_CREDIT_CHANGED {appliedCents, cardCents}`. `422 STORE_CREDIT_NOT_COMBINABLE {with:'discount_code'|'spei'}`.
  Respuesta +`storeCredit: {appliedCents, cardCents}`; con `cardCents = 0` **sin** `stripe` y con
  `payment: {method:'store_credit', status:'paid'}`.
- `GET /orders/:id` (y detalle admin) +`storeCredit: {appliedCents, cardCents} | null`; en `refunds[]` +`creditCents`,
  **** `cardCents` (`= amountCents − creditCents`, en cada fila; es lo que no es crédito: tarjeta o transferencia); en
  `manualRefunds[]` +`creditCents`, **** `transferCents`. Cliente y panel.
- **** `GET /admin/orders/:id` (solo con `storeCredit`; si no, `null`; mismo valor para todo rol del panel, son agregados):
  - `refundTotals: {cardCents, creditCents} | null`: reparto de lo ya devuelto o comprometido, con los `R`/`C` de §4
    (`creditCents = C`, `cardCents = R − C`).
  - `refundPreview: {cardCents, creditCents} | null`: reparto de lo que devolvería «Reembolsar» ahora (el remanente del
    reembolso total, con la función de §4, sin candado). `null` si no queda nada por devolver. Es informativo: el reparto
    que manda es el que se calcula al crear la fila. El diálogo pinta esto; no resta ni reparte.

**Admin**
- **** Ficha 360 del cliente: cada fila de `refunds.items[]` +`creditCents` (`amountCents` sigue siendo el total).
- **** Reporte de ventas: `refunds.byChannel` = `{card, spei, credit}`, cada uno `{count, amountCents}`. `card`/`spei`
  llevan `amountCents − creditCents`; `credit` lleva `creditCents`. Cada `count` cuenta filas con importe > 0 en esa vía
  (una fila mixta cuenta en dos). Σ `amountCents` de las tres vías = `refunds.amountCents`.
- `GET /admin/buylist[/:id]` +`payoutMethod`, `storeCredit` (montos con la misma redacción por rol que el efectivo).
  Antes de pagar, `storeCredit` trae las cifras **en crédito** y `payout` sigue **en efectivo**; `payout` muestra lo
  abonado solo tras pagar (§3). `expectedNetCents` de `pay-credit` = `storeCredit.netCents`.
- `POST /admin/buylist/:id/pay-credit` · **admin 💰** `{expectedNetCents}` (obligatorio) → DTO admin. Errores de `pay-spei`
  más `PAYOUT_METHOD_MISMATCH`. Auditoría `sellrequest.pay_credit`. `reveal-clabe` de una `store_credit` ⇒ `409` igual.
- `GET /admin/users/:id/store-credit?page&pageSize` · admin → `{balanceCents, reservedCents, frozen, data: Row[], page,
  pageSize, total}`; `Row = {id, kind, amountCents, balanceAfterCents, createdAt, orderNumber|null, sellRequestId|null,
  reason|null, actor: {userId, name|null}|null}`. Usuario inexistente o proveedor ⇒ `404`.
- `POST /admin/users/:id/store-credit/adjust` · **admin 💰** `{amountCents≠0, reason (3..500), clientRequestId (uuid)}` →
  `200 {balanceCents, reservedCents, frozen, applied, entry: Row}` (repetido ⇒ `applied: false`). Cuenta dada de baja:
  solo importes negativos (positivo ⇒ `404`). `422 STORE_CREDIT_INSUFFICIENT`. Auditado (`user.store_credit.adjust`).
- `GET /admin/store-credit/summary` · admin → `{outstandingCents, availableCents, reservedCents, accounts, frozenAccounts}`
  (`outstanding` = disponible + apartado).
- En las tres y en `/users/me/store-credit`: `page` ≥ 1, `pageSize` 20 por defecto, máx. 100; orden `createdAt` descendente.
- Reembolsos manuales: +`creditCents`, `transferCents` (`= amountCents − creditCents`; es lo que va por SPEI).
- `DELETE /admin/users/:id?forfeitStoreCredit=true` (§7; `true|false`, otro valor ⇒ `400 VALIDATION_ERROR`). Ratificado
  en el censo de `@Query` (`test/integration/enum-query-axes.e2e-spec.ts`). El operador no ve saldos ni movimientos.

## 7. Baja y fusión de cuentas

- Con apartado `reserved` ⇒ `409 STORE_CREDIT_BALANCE_PRESENT {balanceCents, reservedCents}` (se resuelve solo en horas).
- Con saldo > 0 ⇒ mismo `409`, salvo `forfeitStoreCredit=true` del súper-admin: entrada `ajuste` (−saldo, motivo «baja de
  cuenta») y baja. Con movimientos en el libro la baja es siempre **suave** (`admin.service.ts` `deleteUser`).
- Con una solicitud de venta en crédito sin pagar ni cerrar ⇒ mismo `409` con
  `{balanceCents, reservedCents, pendingSellRequests: number}`; la renuncia no lo cubre.
- No existe fusión de cuentas en el código; el reclamo de pedidos de invitado no mueve crédito. Cuenta bloqueada: saldo
  congelado de hecho (no puede entrar), no se pierde.

## 8. Finanzas, comisión y correos

- Venta: ingresos, IVA y P&L de ventas no cambian (la venta vale `totalCents` se pague como se pague). Precio con comisión
  incluida (§D9) igual; la comisión **real** de Stripe solo existe sobre la tarjeta. El estimado (orden sin
  `stripeFeeCents`) usa `total − creditAppliedCents`.
- Compra pagada con crédito: costo de la pieza = `creditLine`; no cuenta como salida de efectivo.
- `GET /admin/finance/pnl` +`storeCreditOutstandingCents` (deuda, a la fecha), `storeCreditRedeemedCents` (periodo),
  `inventoryPurchasesCreditCents`, `storeCreditBonusCents` (Σ crédito neto − equivalente en efectivo).
- Medición (GA4/Meta): el valor de la compra no cambia. Panel y lectura de marketing: §14.
- Correos (es/en): oferta (dos cantidades), crédito abonado, confirmación de pedido (desglose), reembolso (desglose).
  Los demás correos a quien vende: §8.1.

### 8.1 Correos a quien vende según su forma de pago (dueño 2027-01-02: dejar de decir que solo pagamos por transferencia)

**Forma, leída de la fila en cada envío y reintento** (nunca de parámetros guardados):
- **crédito** ⇔ `payoutMethod = store_credit`.
- **aún sin elegir** ⇔ `acceptedAt = null` y `sellStoreCreditOf ≠ null` (oferta enviada con porcentaje). `payoutMethod` vale
  `spei` por omisión: antes de aceptar **no** significa que eligió.
- **transferencia** ⇔ lo demás. El correo queda **byte a byte como hoy** (asunto, HTML y texto).

**Cifras:** las de la solicitud que ve la persona (`sellStoreCreditOf` sobre las líneas de la vista del vendedor, §6):
`{neto}` = `storeCredit.netCents`, `{línea}` = `storeCredit.lines[itemId].creditCents`, `{netoSiAcepta}` =
`revision.creditNetIfAcceptedCents`. `{efectivo}` = la cifra que hoy lleva el correo. Ninguna plantilla calcula ni dice porcentaje.

| Correo (plantilla · quién lo manda) | Crédito: es / en | Aún sin elegir: es / en |
|---|---|---|
| **Entrega en persona**, 3er párrafo (`buylist-persona-mail.templates.ts:38-40`; `buylist.service.ts:8175`, reintento `buylist-sweep.service.ts:747`) | «Te abonamos el total acordado {neto} en crédito en tienda tras verificar.» / «We will add the agreed total {neto} to your store credit after we verify your cards.» | «Tras verificar te pagamos como elijas al aceptar la oferta: {efectivo} por transferencia o {neto} en crédito en tienda.» / «After we verify your cards, you get paid the way you choose when you accept the offer: {efectivo} by bank transfer or {neto} in store credit.» |
| **Recordatorio de envío** (`kind='ship'`; `buylist-mail.templates.ts:986-991,1057-1058`; `buylist-sweep.service.ts:364`) | Una sola cifra, en caja y texto plano: «CRÉDITO EN TIENDA: {neto}» / «STORE CREDIT: {neto}»; sin el renglón «POR TRANSFERENCIA» | No aplica (ya aceptó). El de aceptación (`'accept'`) no cambia: ya lleva las dos |
| **Carta que no llegó**, con envío descontado (`buylist-flujo-mail.templates.ts:214-217`; `buylist.service.ts:10494,10676`) | «No la incluimos en el pago: se te abona el resto en crédito en tienda, menos el envío que aceptaste.» / «We did not include it in the payment: the rest will be added to your store credit, minus the shipping you accepted.» | No aplica (ya recibimos) |
| Ídem, sin envío (`:218-220`) | «No la incluimos en el pago: se te abona el resto en crédito en tienda.» / «We did not include it in the payment: the rest will be added to your store credit.» | No aplica |
| **Versión que vale más**, renglón del monto (`:477-479`; `buylist.service.ts:11636`) | «Te abonamos {línea} en crédito en tienda por tu {carta} ({versión}).» / «We will add {línea} to your store credit for your {carta} ({versión}).» Titular: «Confirmamos la versión de tu carta» / «We confirmed your card's version». Asunto: «Confirmamos la versión de una carta de tu solicitud» / «We confirmed the version of a card in your sell request» (con tope de mercado no se puede asegurar «más») | No aplica |
| **Propuesta retirada** (`:429`; `buylist.service.ts:10041`) | «Se respeta tu precio original: por esta carta se te abonan {línea} en crédito en tienda.» / «Your original price stands: {línea} will be added to your store credit for this card.» | No aplica |
| **Propuesta de nuevo precio y su recordatorio** (`:352-353,385-397`; `buylist.service.ts:11997`) | Los dos precios se quedan (la pantalla también los muestra); **se añade** debajo: «Si aceptas, tu crédito quedaría en {netoSiAcepta}.» / «If you accept, your store credit would be {netoSiAcepta}.» | No aplica |

- **Oferta sin enviar** (persona marcada con `offerState = pending_authorization`) y `store_credit_enabled = on`: «Te pagamos
  tras verificar; los montos y las formas de pago van en tu oferta.» / «We will pay you after we verify your cards; your offer
  shows the amounts and how you can be paid.» Apagado: como hoy.
- **AUTO:** mismos disparadores y reintentos de hoy; sin job, columna, dato manual ni tabla nueva. Crédito elegido sin cifra
  calculable ⇒ nunca la de efectivo: persona «Te abonamos el total acordado en crédito en tienda tras verificar; el monto está
  en tu solicitud.» / «We will add the agreed total to your store credit after we verify your cards; you can see the amount in
  your request.»; versión «Tu {carta} ({versión}) se abona en crédito en tienda; el monto está en tu solicitud.» / «Your
  {carta} ({versión}) will be added to your store credit; you can see the amount in your request.»; retirada «Se respeta tu
  precio original; se abona en crédito en tienda.» / «Your original price stands; it will be added to your store credit.»;
  recordatorio y propuesta omiten el renglón del monto.
- **Sin cambio** (ya cubren crédito o no dicen cómo se paga): oferta, «Te pagamos» (solo transferencia, §3), crédito abonado,
  guía («tu pago»), recibido, INE, rechazos y «tus cartas te esperan» (precios de cartas que no se compran), vencida,
  cancelada, no continuamos, cierre de entrega en persona.

**Criterios (es y en):**

38. Forma transferencia: los correos de la tabla son byte a byte los de hoy, con el interruptor encendido o apagado.
39. Forma crédito: ninguno contiene «SPEI», «transferencia», «deposit» / «depósito» ni la cifra de efectivo como lo que se
    paga; toda cifra en crédito es igual al centavo a la del `GET /buylist/requests/:id` del vendedor. Excepción: «Si ya lo
    depositaste» del recordatorio de envío se queda (habla del paquete, no del dinero).
    La intro de «versión que vale más» («una versión que valoramos más que la declarada» / «a version we value higher than
    the declared one») también se queda en crédito: el correo solo sale si el precio de lo recibido es mayor que el ofertado
    (`buylist.service.ts:11325`) y el tope de mercado solo limita el extra de crédito, no esa valoración.
40. Persona sin aceptar ⇒ las dos cantidades. Si acepta crédito antes del reintento, el reintento sale con crédito; si vuelve
    a transferencia, con el texto de hoy. El reintento usa el neto vigente, no el guardado en la bitácora.
41. Persona con oferta sin enviar y encendido ⇒ sin cifra y sin «SPEI».
42. Recordatorio de envío en crédito ⇒ solo el crédito; recordatorio de aceptación y de envío en transferencia, sin cambio.
43. Apagar el interruptor tras elegir crédito no cambia ningún texto de esa solicitud.
44. Ningún correo dice un porcentaje; con mercado 730 y efectivo 700 la cifra es 730, no 770.
45. Crédito sin cifra calculable ⇒ variante sin monto; nunca la cifra en efectivo.

## 9. Textos (namespace `storeCredit`)

| Clave | es | en |
|---|---|---|
| `choose.title` | ¿Cómo quieres tu pago? | How do you want to be paid? |
| `choose.cash` | Transferencia: {amount} | Bank transfer: {amount} |
| `choose.credit` | Crédito en tienda: {amount} | Store credit: {amount} |
| `choose.badge` | hasta {pct} % más | up to {pct}% more |
| `choose.note` | El crédito no vence y no se cambia por dinero. Puedes cambiar tu elección hasta que te paguemos. | Store credit never expires and can't be exchanged for cash. You can change your choice until we pay you. |
| `quote.credit` | O {amount} en crédito | Or {amount} in store credit |
| `quote.banner` | Cobra en transferencia o en crédito en tienda (hasta {pct} % más). Eliges al aceptar la oferta. | Get paid by bank transfer or in store credit (up to {pct}% more). You choose when you accept the offer. |
| `quote.total` | En crédito en tienda recibes hasta {pct} % más. El monto exacto lo ves en tu oferta. | In store credit you get up to {pct}% more. You will see the exact amount in your offer. |
| `checkout.use` | Usar mi crédito ({balance}) | Use my store credit ({balance}) |
| `checkout.applied` | Crédito en tienda | Store credit |
| `checkout.card` | Pagas con tarjeta | You pay by card |
| `checkout.paidAll` | Pagar con mi crédito | Pay with store credit |
| `checkout.scope` | El crédito aplica a cartas sueltas; no cubre envío. | Store credit applies to single cards; it doesn't cover shipping. |
| `checkout.minimum` | Dejamos MX$10 a tu tarjeta: es el cobro mínimo. | We leave MX$10 on your card: it's the minimum charge. |
| `checkout.noCode` | El crédito no se combina con códigos de descuento. | Store credit can't be combined with discount codes. |
| `checkout.noSpei` | Con crédito, el resto se paga con tarjeta. | With store credit, the rest is paid by card. |
| `checkout.changed` | Tu crédito cambió. Revisa el total y vuelve a pagar. | Your credit changed. Check the total and pay again. |
| `account.title` | Mi crédito | My store credit |
| `account.kind.*` | Abono por tus cartas · Apartado en un pedido · Usado · Liberado · Devolución · Ajuste | Paid for your cards · Held for an order · Used · Released · Refund · Adjustment |
| `mail.granted.subject` | Abonamos {amount} a tu crédito | We added {amount} to your store credit |
| `mail.split` | {card} a tu tarjeta y {credit} a tu crédito | {card} to your card and {credit} to your store credit |
| `admin.method` | Eligió: Transferencia / Crédito | Chose: Bank transfer / Store credit |
| `admin.payCredit` | Aprobar y abonar crédito | Approve and add credit |
| `admin.outstanding` | Crédito pendiente de gastar | Unspent store credit |

El porcentaje y el alcance se pintan desde la respuesta: ⛔ «10 %» o «cartas sueltas» fijos (si el alcance cambia, el texto
`checkout.scope` se elige por los tipos). Error sin clave propia ⇒ genérico existente.
El extra se promete siempre como **«hasta»**: el tope de mercado (§1) puede dejarlo por debajo de `{pct}`, incluso en 0.
Ningún texto de cliente ni correo promete el porcentaje completo; los montos exactos salen del servidor.

## 10. Criterios de aceptación

1. Apagado y sin saldos: cotizador, ofertas, checkout y reembolsos responden igual que hoy (suites actuales verdes sin editar importes).
2. Efectivo 700 y 10 % ⇒ crédito 770; con guía 180 ⇒ 520 / 590; en persona ⇒ 700 / 770.
3. Mercado 730 ⇒ crédito 730; mercado menor que el efectivo ⇒ crédito = efectivo; sin mercado ⇒ 770.
4. Español, liga, bounty y precio a mano reciben el mismo porcentaje; sellado, ninguno. Un centavo impar redondea hacia abajo una vez por línea.
5. Cambiar el dial no mueve una oferta ya emitida; cancelar y re-emitir toma el nuevo.
6. Alza, baja aceptada y rechazo en verificación recalculan ambas cantidades.
7. Cambiar a crédito/efectivo funciona hasta pagar; después `409`. Solicitud ajena ⇒ `404`.
8. Apagar tras elegir crédito: se paga en crédito. Apagar antes de elegir: no se puede elegir.
9. `pay-credit` dos veces o 10 en paralelo ⇒ un solo abono; carrera `pay-spei`/`pay-credit`/cambio de método ⇒ exactamente un pago.
10. Operador ⇒ `403` en `pay-credit`, ajuste y saldos.
11. Encendido o apagado, tope por solicitud, mensual e INE se disparan con los mismos importes en efectivo; una pagada en crédito sigue sumando al mensual.
12. Dos checkouts simultáneos por el mismo saldo nunca lo dejan negativo ni apartan dos veces el mismo peso.
13. Rechazo de tarjeta, vencimiento, cancelación, sustitución y falla de Stripe devuelven el apartado una sola vez.
14. Webhook tardío con saldo ⇒ liquida y consume; sin saldo ⇒ no liquida y devuelve la tarjeta solo.
15. Doble clic/reintento ⇒ una orden, un apartado, un PaymentIntent por `total − crédito`.
16. Resto 500 ⇒ se aplica menos crédito y la tarjeta paga 1000; resto 0 ⇒ sin Stripe.
17. 100 % crédito: inventario, bóveda/envío, correos y medición idénticos a un pago con tarjeta; si el proceso muere tras el commit, el barrido liquida en ≤ 5 min y una sola vez.
18. Crédito + código, o + SPEI ⇒ `422` sin efectos. Envío y líneas fuera de alcance nunca se cubren.
19. Abrir `sealed` en el dial lo hace elegible sin desplegar.
20. Subtotal, IVA, `totalCents` y `discountCents` idénticos con y sin crédito.
21. Reembolso total ⇒ cada vía recupera exacto lo que puso. N parciales en cualquier orden (incluida una fila `failed`) nunca superan ninguna vía y suman exacto.
22. Reembolso repetido o webhook duplicado no abona dos veces. 100 % crédito se reembolsa sin Stripe.
23. Total desde el panel de Stripe devuelve el crédito; parcial no. Contracargo no abona.
24. Manual SPEI de una compra con crédito transfiere solo la parte no-crédito.
25. Pagada con crédito: caja no suma efectivo, costo = crédito, ningún correo dice «depositamos», envío retenido correcto.
26. `outstanding` = Σ saldos + Σ apartados = Σ libro (excluyendo consumido).
27. `UPDATE`/`DELETE` sobre el libro falla en BD.
28. Ajuste repetido con el mismo `clientRequestId` ⇒ un movimiento; nunca deja saldo negativo.
29. Baja con saldo ⇒ `409`; con `forfeitStoreCredit` ⇒ ajuste a 0 y baja suave.
30. Todos los textos en es y en; ningún monto calculado en el front (`frontend-never-multiplies`).

## 11. Confirmar con el contador (sin esto no se enciende)

IVA y CFDI de una venta pagada con crédito; si el extra es gasto, descuento o parte del costo; costo deducible de la carta
pagada con crédito y comprobación de la compra a particular; registro del crédito pendiente como pasivo; tratamiento del
saldo perdido al dar de baja; términos (sin vencimiento, sin canje por efectivo) frente a PROFECO y aviso de privacidad (agregar el crédito al aviso:
aprobado por el dueño el 2027-01-02).

## 12. Reparto y contacto con la rama de sugerencias del carrito

**Lotes:** el job `store-credit-sweep` (§2.2) es del lote **B2**; la baja de cuenta (§7) es del lote **B3**.

**Backend:** §1-§8 (`modules/store-credit/`, `buylist`, `orders`, `payments`, `admin`, `settings`, `scheduler`, plantillas,
schema y migración). **Frontend:** §6 y §9 (cotizador, carrito de venta, detalle de solicitud, checkout con cuenta, «Mi
crédito», Configuración, mesa de compras y «Por pagar», ficha del cliente, total pendiente, reembolsos, mocks).

Puntos de contacto a mantener mínimos: `checkout/CheckoutView.tsx` (un solo componente `StoreCreditSection`),
`CheckoutPayBar.tsx` (importe a pagar y CTA), `orders.service.ts` `quote`/`createSession` (dos opciones al final de
`opts`), `orders/dto/orders.dto.ts`, `lib/api.ts`, `messages/{es,en}.json` (namespace propio), `schema.prisma` (bloque
nuevo al final; nombre de migración distinto). `AccessoryPhoto` no se toca. Checkout de invitado no cambia.

## 13. Reversa

- **Antes de encender:** se puede redesplegar la versión anterior sin tocar la base (la migración es aditiva; NO MEDIDO en
  producción).
- **Después de encender y con pedidos cobrados con crédito: no se revierte, se corrige hacia delante.**
- Pasos para dejarlo quieto (y requisito previo de cualquier reversa ya encendido y aún sin pedidos cobrados con crédito):
  1. Interruptor `store_credit_enabled = off` (no se ofrece a nadie nuevo).
  2. `store_credit_scope = []` (nadie puede gastar saldo; excepción deliberada a la regla 5).
  3. Esperar a que los pedidos `pending` con crédito y los apartados `reserved` queden en 0.
  4. Cerrar las devoluciones mixtas (tarjeta/SPEI + crédito) y las solicitudes de venta en crédito.
- **Qué haría mal el servidor anterior** con datos de crédito: no liquida pagos mixtos (cobrado ≠ total); deja apartados
  atrapados (no sabe liberarlos); reembolsa a tarjeta lo que se pagó con crédito; paga por SPEI ventas elegidas en crédito.
  Además los saldos quedan sin poder gastarse.

## 14. Qué ve marketing (QA-CRED-1, QA-CRED-2, MKTI-S4; antes de encender)

**Regla:** marketing ve el **valor de la venta**, igual con tarjeta, mixto o 100 % crédito. ⛔ Ninguna cifra, fila, campo o
nota condicional que separe o reste la parte en crédito, ni por día ni por anuncio (con un pedido lo delata). Todo texto
de esta sección es **constante**: sale igual con el crédito apagado o sin uso. El crédito del periodo lo ve solo el dueño
(`storeCreditRedeemedCents`, §8). Sin schema, migración, job ni dato a mano.

**14.1 a6** (`marketing-analytics.service.ts` `a6Payments`). Población «Pagos iniciados»: `createdAt` en el periodo y
(`stripePaymentIntentId` no nulo **o** [`stripePaymentIntentId` nulo y `creditAppliedCents = totalCents > 0`]), cualquier
estado. Un mixto sin PaymentIntent (Stripe falló al abrirlo) no entra. «De esos, pagados»: como hoy, sobre esa población.
Título, columnas y filas no cambian. Actualizar el comentario de población (`marketing-populations.ts:20`). Nota de a6:

> Pedidos creados en el periodo que llegaron a pagar (pulsaron PAGAR: se abrió el pago o el crédito en tienda cubrió todo el total); «De esos, pagados»: los mismos pedidos que ya se pagaron, aunque sea después del periodo. Todos los compradores, sin cookies.

**14.2 Nota de monto**, una constante (`SALE_VALUE_NOTE`) añadida al final de `notes`:

> Los MX$ de ventas son el valor de lo vendido, se pague como se pague (también con crédito en tienda); no son el dinero cobrado.

- Tablas medidas `a1`, `a2` (hoy sin `notes`), `b1`, `b2`, `b3`, `d1`, `g1` y `r1` (con ellas, panel, exports y correo
  que ya pintan notas).
- `aggregates?day=&pantalla=a`: las tablas siguen sin `notes` (§MKT.I §3); la constante va al final del `notes`
  **de la respuesta**. `pantalla=f` no lleva montos: sin cambio.

**14.3 `paid-orders`:** campo nuevo de nivel raíz, siempre presente: `amountBasis: 'sale_value'`. `collectedCents` conserva
nombre y cálculo (Σ`totalCents`): significa valor de venta, **no** dinero recibido.

**14.4 a3 «pagado»:** mismo criterio: valor de lo pagado a quien vendió, Σ(`payoutNetCents` + `payoutCreditNetCents`), sin
separar (cada solicitud tiene solo uno mayor que 0, `buylist.service.ts:12822`). Cálculo y celdas sin cambio. Su primera
nota pasa a ser:

> «MX$ ofertado» = suma de lo cotizado al enviar; «pagado» = valor neto de las solicitudes pagadas en el periodo, por transferencia o en crédito en tienda (con su extra); no es solo dinero que salió de caja.

**Criterios** (montos inventados, centavos):

31. Tres pedidos pagados del mismo anuncio: tarjeta 1000, mixto 2000 (crédito 500), 100 % crédito 3000 ⇒ `a1` 3 pedidos y
    MX$ de 6000; `a6` 3 y 3 (100 %); `paid-orders` 3 y `collectedCents` 6000.
32. Día con un solo pedido: las respuestas de `aggregates?day` (a y f) y `paid-orders?day` son idénticas si fue con tarjeta,
    mixto o 100 % crédito con el mismo total y los demás datos iguales. Se comprueba **también con un doble de GA4 que
    trae eventos** (1 de cada `view_item`, `add_to_cart`, `begin_checkout`, `add_payment_info`, `purchase`), no solo vacío.
33. 100 % crédito `pending` (aún sin liquidar) o `failed` ⇒ `a6` 1 y 0, como una tarjeta sin completar. Sin PaymentIntent y
    crédito 0, o menor que el total ⇒ 0 y 0.
34. Las notas y `amountBasis` son iguales con el crédito apagado, sin pedidos y con pedidos en crédito.
35. Ninguna respuesta de marketing trae la parte en crédito ni la de tarjeta de un pedido, día o anuncio.
36. `a3` pagadas: una en efectivo 1000 y una en crédito 1100 suman 2100, cada una contada una vez (vista exacta del dueño).

**14.5 Eventos del navegador** (`CheckoutView.tsx`, checkout con cuenta). El 100 % crédito emite `add_payment_info`
**una vez por pedido** (`orderId`; no hay PaymentIntent) **antes** de `purchase`, con `trackAddPaymentInfo` igual que con
tarjeta: `items`, `value` = total de la sesión, `currency`; ⛔ sin `payment_type` ni dato que indique la forma de pago
(en Meta, `AddPaymentInfo`). Sin él, un día con un pedido delata el crédito en `a5`. Tarjeta y mixto, sin cambio.

37. Con el mismo carrito, tarjeta confirmada, mixto y 100 % crédito mandan a GA4 y Meta los mismos `begin_checkout` →
    `add_payment_info` → `purchase`, uno de cada uno y con los mismos parámetros (salvo ids); repetir la respuesta de la
    sesión no duplica.

**Frontend:** §14.5; lo demás pinta las `notes` del servidor. NO MEDIDO: recepción real en GA4 (criterio 17).

## Preguntas para JC (ya resueltas con lo más prudente; cambiarlas es barato antes de encender)

1. (Resuelta por el orquestador, 2026-12-31: topes e INE sobre el efectivo, sin cambio para nadie.)
2. El extra es solo para cartas, no para sellado que nos vendan. ¿De acuerdo?
3. Si un cliente hace contracargo, el crédito que usó en ese pedido no se le regresa solo. ¿De acuerdo?
4. Se sigue pidiendo CLABE aunque elija crédito (quitarla permitiría saltarse el límite de solicitudes con varias cuentas).
5. La compensación extra por una carta perdida en una compra hecha con crédito se paga en crédito. ¿De acuerdo?
6. Al borrar una cuenta, el saldo se pierde tras confirmarlo tú. ¿O prefieres que no se pueda borrar?
7. Las ofertas enviadas antes de encenderlo no traen la opción de crédito. ¿De acuerdo?
