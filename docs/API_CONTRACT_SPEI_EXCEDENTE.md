# API_CONTRACT_SPEI_EXCEDENTE — Excedente SPEI: «solo márcamelo» + apartado de 24 h

Anexo de `API_CONTRACT_LAK_SPEI.md` §B (reglas 3, 6, 9, 14). Fuente: HECHOS 2026-12-13 (última fila): «déjalo en 24 horas, lo de la devolución si pagan de más quítalo, solo márcamelo». Dinero en centavos MXN. Gates: qa + seguridad-lead (payments). Todo cambio de `schema.prisma` pasa por el arquitecto; la migración es **aditiva**.

## 1. Apartado de 24 h
- `spei_reservation_ttl_hours`: default **24** (rango 24–168 sin cambio). Semilla `settings.constants.ts:792` y fallback `?? 72` de `guest-checkout.service.ts:448` pasan a 24. Los pedidos ya creados conservan su `paymentExpiresAt`.
- **Paso de datos único** en una migración (idempotente): fila con `valueJson = 72` **y `updatedBy IS NULL`** (= sembrada, nadie la guardó a mano; un PUT escribe el actor, `settings.service.ts:729`) ⇒ 24; cualquier otro valor, o con actor, se respeta. Deja `auditLog` `settings.spei_ttl_migrated` y reporta en STATUS cuántas filas tocó.
- Recordatorio de 24 h (regla 7): solo si `paymentExpiresAt − createdAt > 24 h`; con TTL 24 coincidiría con el correo «Transferencia pendiente» y se omite. El de 6 h sí sale.

## 2. Regla 14 — Excedente (reglas 9 y 3)
Como hay **un Customer por pedido** (regla 3), el job `spei-balance-return` clasifica por `Order.stripeCustomerId`, dentro del candado y tras leer el saldo:
- **(A) pedido con `paidAt` ≠ null** (cualquier estado posterior, incl. reembolsado) ⇒ **excedente**: NO se devuelve; se crea/actualiza `SpeiExcess` abierto (monto = saldo leído − devoluciones `pending` nuestras) y se avisa al dueño. Dinero que llega después a un Customer ya pagado (segunda transferencia con la misma CLABE) también es A.
- **(B)** pedido sin `paidAt` con PI cancelado/vencido, o Customer sin pedido ⇒ devolución automática de la regla 9 (SPEI-11 y SPEI-13, sin cambio).
- **(C)** pedido `pending` con PI abierto ⇒ nada (el PI absorbe).
- **(D)** PI `succeeded` en Stripe pero pedido sin pagar ⇒ ejecuta el manejador del webhook y reclasifica como A; si no puede ⇒ no hace nada y reintenta (jamás devuelve en la duda).

**Dónde se marca**: (i) `GET /admin/orders/:id` gana `speiExcess: {id,status,amountCents,detectedAt}|null` y la lista de pedidos una etiqueta «Excedente SPEI»; (ii) lista «Excedentes SPEI» en el panel: cliente (nombre y correo), folio, monto, fecha detectada, días abierto, estado; (iii) informe diario: «Excedentes SPEI abiertos: N · MX$X · el más viejo D días»; (iv) correo al dueño al detectarlo y recordatorios a los 30, 60 y 75 días abierto (idempotentes por `excess:{id}:{n}`).

**Acciones** (super_admin; `@MoneyOut`; auditadas):
- **Devolver** = devolución de saldo existente (regla 9) por el saldo **leído en el candado** (no el de la fila), idempotente (`spei-return-{stripeTxnId}`, doble clic ⇒ 1), con confirmación «Devolver MX$X a la cuenta de origen». La fila pasa a `returned` cuando Stripe confirma; si la devolución queda en `quarantine`, la fila sigue `open` con `returnFailed`.
- **Marcar como resuelto** = nota obligatoria (3–500) por si lo resolvió por fuera: lee el saldo (falla ⇒ `503`, no cierra), no toca Stripe y guarda `balanceCentsAtResolve`. Dinero nuevo posterior abre otra fila. Una fila `open` por Customer.

**Dinero mientras tanto**: sigue en el `cash_balance` del Customer en Stripe; no es ingreso ni entra a ventas; Finanzas lo muestra como «por devolver» informativo. **Riesgo (NO VERIFICADO contra Stripe más allá de lo anotado en regla 9 y `spei.service.ts:272`)**: Stripe no lo devuelve solo; pasado el plazo (90 días; 75 según el aviso de la regla 9) lo pasa a nuestro saldo (`transferred_to_balance`). Entonces «Devolver» deja de existir (`409 SPEI_EXCESS_NOT_RETURNABLE`), la fila pasa a `transferred` (visible, nunca ingreso) y solo cabe devolver por fuera y «Marcar como resuelto». Por eso los avisos de 30/60/75 días.

## 3. Contrato
- `GET /admin/spei-excesses?status=open|resolved|returned|transferred|all` (paginado): filas `{id,orderId,orderRef,customer:{name,email},amountCents,status,detectedAt,ageDays,returnFailed}` + total abierto.
- `POST /admin/spei-excesses/:id/return` (`@MoneyOut`, sin cuerpo): `409 SPEI_EXCESS_CLOSED`, `409 SPEI_EXCESS_NOT_RETURNABLE`, `503 PAYMENT_PROVIDER_UNAVAILABLE`.
- `POST /admin/spei-excesses/:id/resolve` `{note}` (`@MoneyOut`): `409 SPEI_EXCESS_CLOSED`, `503`.
- **Schema (aditivo)**: `SpeiExcess { id, orderId, stripeCustomerId, amountCents, status(open|resolved|returned|transferred), returnFailed, note?, resolvedBy?, resolvedAt?, balanceCentsAtResolve?, lastNoticeDays, createdAt }`, índice único parcial `(stripeCustomerId) WHERE status='open'`.
- **Resolución de cuarentena de devoluciones (regla 9)**: `resolve` siempre lee el saldo en Stripe: sin `returnedOutsideStripe` solo cierra si es 0, si no `409 SPEI_BALANCE_NOT_ZERO`; con `returnedOutsideStripe:true` congela el saldo leído (`frozenCents`); lectura fallida ⇒ `503`. Si el saldo leído < `frozenCents` en el candado, éste baja con `auditLog` `spei.floor_lowered` (anterior y nuevo) en la misma transacción.

## 4. Automático (regla AUTO)
Disparo: eventos de saldo + barrido diario 04:30 UTC (`spei-balance-return`); recordatorios 30/60/75 por el barrido diario. Reintento: el job reintenta solo (D y fallos de lectura). Dudoso: se marca, nunca se devuelve. Crecimiento: sin tablas por set/carta. Único paso humano, por decisión del dueño: Devolver/Resolver.

## 5. Criterios (continúan SPEI-1…22 de `API_CONTRACT_LAK_SPEI.md`)
- SPEI-12 (enmendado) y SPEI-6 (24 h) viven en el anexo LAK_SPEI.
- SPEI-23 `spei_reservation_ttl_hours` nace en 24; la migración pone 24 solo si vale 72 con `updatedBy` nulo, es idempotente (2.ª corrida: 0 filas) y respeta cualquier otro valor.
- SPEI-24 Con TTL 24 h no sale recordatorio de 24 h; el de 6 h sí, 1 vez.
- SPEI-25 Clasificación: saldo > 0 en Customer de pedido con `paidAt` ⇒ `SpeiExcess` y **0** `SpeiBalanceReturn`; pedido vencido/cancelado ⇒ devolución automática (SPEI-11/13 intactos); PI abierto ⇒ nada; PI `succeeded` sin pedido pagado ⇒ paga y luego marca, nunca devuelve.
- SPEI-26 N eventos paralelos o repetidos sobre un excedente ⇒ **1** fila abierta (monto = saldo leído en el candado), 1 correo al dueño.
- SPEI-27 Detalle de pedido, lista «Excedentes SPEI» (cliente, folio, monto, fecha, días) e informe diario muestran el excedente abierto; solo `super_admin`.
- SPEI-28 «Devolver»: idempotente, `@MoneyOut`, por el saldo leído en el candado, 1 `SpeiBalanceReturn`; `returned` solo con confirmación de Stripe; doble clic ⇒ 1; fallo ⇒ `returnFailed` visible.
- SPEI-29 «Marcar como resuelto»: nota obligatoria, lee saldo (falla ⇒ 503 y sigue abierto), no llama a devolución; auditado.
- SPEI-30 Recordatorios a 30/60/75 días, 1 por escalón; `transferred_to_balance` ⇒ fila `transferred`, sin «Devolver», nunca ingreso.
