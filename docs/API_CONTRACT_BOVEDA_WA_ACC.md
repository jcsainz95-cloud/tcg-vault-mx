# API_CONTRACT_BOVEDA_WA_ACC — WhatsApp en bóveda y accesorios en bóveda (2026-12-13)

Anexo de `API_CONTRACT.md` §vault. Peticiones literales del dueño (2026-12-13): «¿lo habíamos metido para mandar mensaje a whatsapp en preparar pedido y en bóveda?» y «los accesorios también permite que se puedan en bóveda». Módulos: §1 `vault` (lectura, sin dinero); §2 `vault` + `inventory` + `orders` + `payments` (dinero e inventario) ⇒ gates `qa` + `seguridad-lead` antes de publicar. Dinero: centavos enteros MXN. Regla AUTO: ver §2.9.

## 1. WhatsApp en bóveda (solo frontend + un campo aditivo)

Medido: Preparar pedido ya lo tiene (`m4/ShipPreparationCard.tsx:650`, `m4/WhatsappButton.tsx`, `m3/[orderId]/M3OrderDetailView.tsx:76`). Bóveda no.

1.1 **Pantallas.** (a) Colocación: `m4/VaultPlacementCard.tsx`, junto al titular (`customer.fullName`/`email`, ~línea 365). (b) Ficha de bóveda del cliente: cabecera `vaults/[userId]/VaultDetailView.tsx` (`data-testid="vault-detail-owner"`). (c) Fila de la lista `vaults/VaultsView.tsx` (opcional, mismo componente).
1.2 **Teléfono.** Sale de `User.phone` (`schema.prisma:687`, nullable, solo dígitos). La bóveda es solo de cuentas, ⛔ no hay dirección ni `shipTo.phone` como en envíos. Un solo origen: el servidor lee `User.phone`; el cliente no lo reconstruye.
1.3 **Campo nuevo (aditivo, solo staff).** `phone: string | null` en: `VaultPreparationOrderDTO.customer` (cola de preparación, `contract.ts:2370`), `owner` de `GET /admin/vaults/:userId/{master-sets,sealed,physical-inventory}` y `AdminVaultSummaryDTO` (`contract.ts:4959`). Mismos roles que ya ven el correo (staff). ⛔ Nunca en `/vault/*` (cuenta) ni en logs/auditoría. Sin migración. Teléfono ausente o inválido ⇒ el componente devuelve `null` (sin botón, sin aviso).
1.4 **Componente.** Se reutiliza `WhatsappButton` (`normalizeWhatsappMx` ⇒ `https://wa.me/52XXXXXXXXXX?text=…`). Cambio mínimo: prop opcional `variant?: 'order' | 'lak' | 'vault'` (hoy `isLak`); `variant='vault'` usa la clave `admin.m4.whatsappMsgVault`.
1.5 **Texto prellenado** (es y en, junto a `whatsappMsg`): «Hola {name}, te escribimos de TCG HUNT sobre tu bóveda (pedido {folio}).» En la ficha sin pedido: «Hola {name}, te escribimos de TCG HUNT sobre tu bóveda.» `folio` = `orderNumber ?? orderId`; `name` = `firstNameOf(fullName)` (sin nombre ⇒ «cliente»).
1.6 **Número del negocio.** El botón abre el chat con el cliente; quien escribe es la cuenta de WhatsApp del teléfono de trabajo **55 6489 3921** (E.164 `525564893921`, ya en `card-show-content.ts:22`). ⛔ Ningún número personal del dueño en código, textos ni fixtures. No se añade constante nueva: el mensaje no lleva número.
1.7 **Backend:** solo el campo del 1.3 (cambio de lectura). **Frontend:** lo demás.

## 2. Accesorios en bóveda

Hoy: `OrderAccessoryLine` solo `direct_ship` (trigger `order_accessory_line_direct_ship`, I-AC-4) y el checkout con cuenta responde `422 ACCESSORIES_REQUIRE_DIRECT_SHIP` (archive §AC.5). Esta sección lo reabre para `vault`. Los paquetes de energías (`energy_bundle`/`deckPulls`) **siguen solo en `direct_ship`** (v1).

2.1 **Checkout.** `POST /checkout/quote` y `/checkout/session` con cuenta aceptan `accessoryLines` si `fulfillmentMode='vault'` (misma forma que §AC.4: `{accessoryId, quantity 1..99}`). Apartado, precio congelado (`unitPriceCents`, `unitCostCents`, `unitDiscountCents`), expiración y barrido: idénticos a §AC.6 (1)–(3). `deckPulls` con `vault` ⇒ `422 ACCESSORIES_REQUIRE_DIRECT_SHIP`. Pedido solo de accesorios a bóveda: permitido. Invitado: sigue sin bóveda. Envío: un pedido `vault` no cobra envío (como hoy).
2.2 **Pago.** En la rama `vault` de `onPaymentSucceeded`, MISMA transacción que liquida y crea `VaultPlacement`: `settleAccessories` (§AC.6 (4): `reserved→sold`, `stockQty -= q`, `reservedQty -= q`, movimiento `sale`/`settle_recovery`, `settledWithoutStock`) y alta de un `VaultPlacementAccessoryItem` por renglón (`createMany … skipDuplicates` sobre `orderAccessoryLineId` ⇒ reintento de webhook idempotente). `stockQty` es lo vendible: lo en custodia ya está vendido y NO cuenta como existencia.
2.3 **Schema (migración aditiva; ninguna fila existente cambia).**
- `model VaultPlacementAccessoryItem`: `id`, `placementId` (FK Restrict), `orderAccessoryLineId @unique` (FK Restrict), `accessoryId`, `quantity` (copia), `prepStatus PreparationItemStatus @default(pending)`, `missingQty Int @default(0)`, `missingReason MissingReason?`, `prepMarkedAt`, `prepMarkedByUserId` (sesión, sin FK dura), `custodyQty Int @default(0)` (unidades hoy en el cajón del cliente), `@@index([placementId])`, `@@index([accessoryId])`. CHECKs: `quantity ≥ 1`; `0 ≤ missingQty ≤ quantity`; `missing ⇔ missingQty ≥ 1 ∧ motivo`; `0 ≤ custodyQty ≤ quantity − missingQty`; `custodyQty = 0` mientras el placement no esté `placed`.
- `model ShipmentVaultAccessoryLine` (accesorios de un RETIRO): `id`, `shipmentRequestId` (FK Restrict), `accessoryId`, `quantity ≥ 1`, `prepStatus`, `missingQty`, `missingReason`, marcas de prep. Un retiro mezcla cartas y accesorios. ⛔ No se reutiliza `ShipmentAccessoryLine` (su `orderAccessoryLineId @unique` supone un renglón por envío).
- `VaultPlacement` y `ShipmentRequest` suman la relación inversa; `OrderAccessoryLine` suma `vaultItem?`. Se reemplaza el trigger `order_accessory_line_direct_ship` por uno que permita `direct_ship` o (`vault` ∧ `kind='accessory'`). Sin cambio de enums.
- Custodia = Σ `custodyQty` por usuario y accesorio (⛔ sin tabla de saldo aparte: nada que cuadrar).
2.4 **Preparar y colocar.** Los renglones salen en la tarjeta de colocación junto a las cartas (`prep-items`: `PATCH /admin/vault-placements/:placementId/prep-items/:placementItemId` acepta también ids de `VaultPlacementAccessoryItem`; respuesta con `kind:'card'|'accessory'`). Faltante: `missingQty` + motivo; reembolso automático del faltante con `itemMissingRefundComponents(order, missingQty × (unitPriceCents − unitDiscountCents))`, `idempotencyKey='vacc-missing:<itemId>:<missingQty>'`, sin devolver a existencias (como §AC.9). `POST …/confirm` (CAS `pending→placed`, misma transacción): `custodyQty = quantity − missingQty`. `nothing_to_place` cuenta cartas y accesorios.
2.5 **Ver custodia.** `GET /vault/accessories` (cuenta) y `GET /admin/vaults/:userId/accessories` (staff): `{ data: { accessoryId, name, category, photoVersion, units: number, lines: { orderId, orderNumber, units }[] }[] }`. ⛔ Sin precio de mercado ni valuación: accesorios NO entran a `totalValueMxnCents` ni a `pieceCount`; `AdminVaultSummaryDTO` suma `accessoryUnits?: number`.
2.6 **Retiro/envío desde bóveda.** El retiro acepta `accessories: { accessoryId, quantity }[]` junto a las cartas. Al crearlo, en una transacción: CAS por renglón `UPDATE … SET custodyQty = custodyQty − q WHERE custodyQty ≥ q` (FIFO por `placedAt`; insuficiente ⇒ `409 ACCESSORY_CUSTODY_INSUFFICIENT {available}`); se crea `ShipmentVaultAccessoryLine`. La caja (`box-fit.ts`, §AC.7) suma sus medidas y peso; la tarifa sigue las reglas del retiro vigentes (incl. `shipment_fee` si no sale ninguna carta). Idempotente por la llave del retiro. Retiro cancelado o fallido antes de salir ⇒ las unidades vuelven a `custodyQty` (mismo gancho que las cartas). Faltante al preparar: igual a 2.4 (reembolso del faltante; la unidad no vuelve a existencias).
2.7 **Reembolsos.**
- Total antes de colocar (`full_refund`): cancela el placement, `restock` de `quantity − missingQty` a `stockQty` (la mercancía nunca salió; §AC.6 (5)).
- Total con parte ya colocada: se restan de `custodyQty` las unidades que sigan en custodia y vuelven a `stockQty` (`restock`); lo ya retirado/enviado NO vuelve (criterio 717). Una unidad reembolsada no puede retirarse (CAS 2.6 la deja fuera).
- Reembolso de un accesorio ya entregado en un retiro: `refund-delivered` de §AC.10 (2) sin cambio, `@MoneyOut`, CAS `refundedQty`.
- `refundedQty` y `custodyQty` son contadores con CAS; dos actos simultáneos sobre la última unidad ⇒ uno gana, el otro `409`.
2.8 **Contracargo.** Como las cartas (§M4-VAULT.6): el webhook cancela el placement (`chargeback`, `cancelledByUserId = null`), pone `custodyQty = 0` y hace `restock` de lo que seguía en custodia; lo ya enviado no vuelve. Idempotente por el evento de Stripe y por el CAS del placement.
2.9 **AUTO (respuesta escrita).** (a) Dispara el evento de pago/disputa (webhook) y el barrido de reservas existente cada vez que corre, ya con renglones `vault`; el conteo `accessoryReservedDrift` sigue vigilando. (b) Stripe reintenta el webhook; todo es idempotente (`skipDuplicates`, CAS, llaves de reembolso). (c) Liquidar sin existencias ⇒ `settledWithoutStock` y queda marcado como faltante en la preparación (reembolso automático), sin lista de pendientes para el dueño. (d) Crece solo: cualquier accesorio activo del catálogo es comprable a bóveda, sin tablas a mano.

## 3. Criterios de aceptación

- **BWA-1** La colocación y la ficha de bóveda muestran el botón WhatsApp si `customer.phone`/`owner.phone` normaliza a 52+10 dígitos; si no, no hay botón ni error.
- **BWA-2** El enlace es `wa.me/52<10 dígitos>?text=` con el texto de 1.5 codificado, en es y en en.
- **BWA-3** `phone` solo viaja en endpoints staff; `/vault/*` (cuenta) y los logs no lo contienen (prueba de forma de respuesta).
- **BWA-4** Ningún número personal del dueño aparece en el árbol; el negocio es 55 6489 3921.
- **BWA-5** Cuenta con sesión + `accessoryLines` + `fulfillmentMode='vault'` ⇒ cotiza y crea sesión; `deckPulls` con `vault` ⇒ `422 ACCESSORIES_REQUIRE_DIRECT_SHIP`; invitado sin bóveda.
- **BWA-6** Tras pagar, `stockQty` y `reservedQty` bajan exactamente la cantidad comprada, con un movimiento `sale`; reintentar el webhook 2 veces deja las mismas filas (`VaultPlacementAccessoryItem` = 1 por renglón).
- **BWA-7** Pago tardío sin existencias ⇒ `settledWithoutStock=true`, liquidar no falla, el renglón sale marcado en la preparación.
- **BWA-8** Faltante al preparar reembolsa `missingQty × (unitPriceCents − unitDiscountCents)` centavos una sola vez (llave idempotente) y no sube existencias.
- **BWA-9** Confirmar la colocación fija `custodyQty = quantity − missingQty`; antes de confirmar es 0 (CHECK en BD).
- **BWA-10** Un retiro de N unidades con custodia < N responde `409 ACCESSORY_CUSTODY_INSUFFICIENT` y no escribe nada; con dos retiros simultáneos por la última unidad, uno 201 y otro 409.
- **BWA-11** Retiro cancelado antes de salir devuelve las unidades a `custodyQty`; ya enviado, no.
- **BWA-12** Reembolso total antes de colocar o con parte en custodia devuelve a `stockQty` solo `custodyQty` (más lo no colocado); nada de lo enviado.
- **BWA-13** Contracargo: custodia a 0, `restock` de lo que quedaba, placement `cancelled/chargeback`; reintento del evento no duplica.
- **BWA-14** Ningún accesorio entra a `totalValueMxnCents` ni a `pieceCount`; `accessoryUnits` y `GET …/accessories` muestran unidades.
- **BWA-15** La migración es aditiva: cero `UPDATE`/`DELETE` sobre filas existentes; el pedido `direct_ship` con accesorios se comporta igual (regresión de §AC.14).
- **BWA-16** Todo importe nuevo es entero en centavos MXN; `custodyQty`, `quantity`, `missingQty` y `refundedQty` son enteros con CHECK.

## 4. Preguntas abiertas para el dueño

1. **¿Cobrar envío al sacar accesorios de la bóveda?** Hoy un retiro sin cartas ya cobra `shipment_fee`. Recomendada: **la misma tarifa del retiro** (una sola regla para todo). Alternativa: envío gratis solo cuando el retiro lleve cartas y accesorios juntos.
2. **¿Los paquetes de energías del deck también a bóveda?** Recomendada: **no por ahora** (se compran para jugar el deck ya; v1 solo accesorios sueltos).
