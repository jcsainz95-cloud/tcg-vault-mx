/**
 * bsd.reader-census.spec.ts — 💰 BSD-B23 (API_CONTRACT §BSD.11, rev BSD-1): **el CENSO de lectores de `ShipmentRequest`.**
 *
 * ### Por qué existe (ARCHITECTURE §4.BSD (b))
 * La guía de ENTRADA del buylist es una fila más de `ShipmentRequest` (`kind='buylist_inbound'`), y la tabla tiene ~100
 * sitios que la leen por filtro escritos pensando en envíos de VENTA. Un lector que olvide el `kind` mete una guía de
 * entrada en la cola de preparación, en el tablero o en el P&L. Tres muros: el CHECK `shipment_kind_link` (sin `userId`,
 * `orderId`, PaymentIntent ni montos), **este censo**, y la política en un solo fichero (`label-subject.ts`, BSD-B25).
 *
 * ### Qué afirma
 * Cada sitio de `src/` (`*.shipmentRequest.{findMany,findFirst,findFirstOrThrow,count,aggregate,groupBy,updateMany}` y
 * todo SQL con `"ShipmentRequest"`) está en `CENSUS` con UNA clase:
 *  - `outbound_only` — solo envíos de venta/retiro: el sitio DEBE llevar `OUTBOUND_ONLY` (o `outboundOnlySql()`), en el
 *    argumento o en la variable que el argumento nombra;
 *  - `inbound_only` — solo guías de ENTRADA del buylist (BSD-1.3 punto 6): el sitio DEBE llevar `INBOUND_ONLY`;
 *  - `all_kinds` — ve las dos clases A PROPÓSITO (propiedades de CUENTA del motor de Skydropx: candado, `rate_already_
 *    purchased`, `takenBy`, recuperación, huérfanas, job de proceso…), con su porqué;
 *  - `by_key` — llega por llave (`id`, `orderId`, `stripePaymentIntentId`, `providerShipmentId`, `sellRequestId`,
 *    `userId`), con su porqué.
 * Un sitio NUEVO sin clasificar ⇒ ROJO (y uno que desaparece, también: la tabla no puede pudrirse).
 *
 * Mutación del contrato: quitar `OUTBOUND_ONLY` de la lista admin ⇒ rojo. CONTROL: el censo ve > 0 sitios (≥ 90).
 * Llave = `fichero función#verbo#ordinal` (el ordinal cuenta ese verbo dentro de esa función).
 */
import { join } from 'node:path';
import { ReaderSite, shipmentReaderSites } from './helpers/bsd-census';

type Clase = 'outbound_only' | 'inbound_only' | 'all_kinds' | 'by_key';
const O = 'outbound_only' as const;
/** BSD-1.3 punto 6: SOLO guías de ENTRADA del buylist; el sitio DEBE llevar `INBOUND_ONLY`. */
const I = 'inbound_only' as const;
const A = 'all_kinds' as const;
const K = 'by_key' as const;

/** La tabla. ⛔ Clasificar un sitio nuevo es una DECISIÓN: si dudas entre `all_kinds` y `outbound_only`, es `outbound_only`. */
const CENSUS: Record<string, readonly [Clase, string]> = {
  // ---------------------------------------------------------------- admin
  // §REPORTES-TABLERO-2 §3: los envíos que entran y salen son SOLO de salida (`OUTBOUND_ONLY`).
  'src/modules/admin/reports-dashboard/operations-dashboard.service.ts dashboard#findFirst#1': [O, 'tablero de Operación: primer envío de salida (desde cuándo hay datos)'],
  'src/modules/admin/reports-dashboard/operations-dashboard.service.ts dashboard#findMany#1': [O, 'tablero de Operación: envíos que entran (`requestedAt`)'],
  'src/modules/admin/reports-dashboard/operations-dashboard.service.ts dashboard#findMany#2': [O, 'tablero de Operación: envíos que salen (`shippedAt`) y horas para enviar'],
  'src/modules/admin/admin.service.ts deleteUser#count#1': [K, 'userId: la fila de entrada lleva userId NULL (CHECK); el vendedor cuenta por sellRequest.count'],
  // 💰 Fusión analítica + #78: el cuerpo de `pnl()` vive en `pnl-core.ts` (`pnlBuckets`, §AN fase B); M7 y la analítica lo leen.
  // §REPORTES-CEO F2b: el P&L por línea lee los MISMOS envíos de venta que `pnlBuckets` (`OUTBOUND_ONLY`) y busca por id el `orderId` de un reembolso.
  'src/modules/admin/pnl-lines.ts pnlLinesBuckets#findMany#1': [O, 'P&L por línea (§REPORTES-CEO F2b): mismo predicado que `pnlBuckets`, una guía de entrada NO es costo de envío de venta'],
  'src/modules/admin/pnl-lines.ts pnlLinesBuckets#findMany#2': [K, 'por id: el pedido al que se atribuye un reembolso `shipment_fee` (no recorre envíos por tipo)'],
  'src/modules/admin/pnl-core.ts pnlBuckets#findMany#1': [O, 'P&L de M7 y analítica (§BSD.5): una guía de entrada en `guia` NO es costo de envío de venta'],
  'src/modules/admin/pnl-core.ts buylistRowsInPeriod#findMany#1': [I, 'P&L de M7 y analítica (§BSD.16 (a), BSD-1.3 punto 6): costo de las guías de Skydropx de ENTRADA'],
  // §FICHA-CLIENTE: la ficha del cliente lista SUS retiros y envíos directos (la guía de entrada no es de ventas ni lleva userId).
  'src/modules/admin/customer-overview.service.ts overview#groupBy#1': [O, 'ficha del cliente: conteo de sus envíos por estado (`shipmentsOfCustomer` ⇒ OUTBOUND_ONLY)'],
  'src/modules/admin/customer-overview.service.ts overview#findMany#1': [O, 'ficha del cliente: últimos 5 retiros/envíos directos con rastreo (`shipmentsOfCustomer` ⇒ OUTBOUND_ONLY)'],
  'src/modules/admin/admin.service.ts launchMetrics#count#1': [O, 'métrica de lanzamiento: envíos entregados'],
  'src/modules/admin/admin.service.ts dashboard#count#1': [O, 'tablero: envíos por atender'],
  'src/modules/admin/admin.service.ts dashboard#count#2': [O, 'tablero: envíos entregados'],
  // §REPORTES-A: flujo diario de envíos solicitados y enviados (conteos para el operador): SOLO envíos de venta/retiro.
  'src/modules/admin/reports-a/reports-a.service.ts operationsFlow#findMany#1': [O, '§REPORTES-A `operations/flow`: envíos solicitados por día MX; una guía de entrada del buylist NO es un envío que el equipo deba preparar'],
  'src/modules/admin/reports-a/reports-a.service.ts operationsFlow#findMany#2': [O, '§REPORTES-A `operations/flow`: envíos enviados por día MX (`shippedAt`); mismo predicado de venta/retiro'],
  'src/modules/admin/reports-a/reports-a.service.ts operationsFlow#findMany#3': [O, '§LAK A.4 `operations/flow`: «Por enviar» / «Por recoger» (`picking` por forma de entrega); solo envíos de venta/retiro'],
  'src/modules/admin/reports-a/reports-a.service.ts operationsFlow#findMany#4': [O, '§LAK A.4 `operations/flow`: tiempo pagado→entregado por forma de entrega (`deliveredAt`); solo envíos de venta/retiro'],
  // ---------------------------------------------------------------- buylist (B-3, rev BSD-1)
  'src/jobs/buylist-sweep.service.ts closeWithGuideTask#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: la fila de entrada de la solicitud que el barrido cierra)'],
  'src/jobs/buylist-sweep.service.ts reconcileInboundCancellations#findMany#1': [I, 'regla 10 del barrido (§BSD.7.5): cancelaciones sin confirmar de guías de ENTRADA'],
  'src/modules/buylist/buylist.service.ts adminGuide#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: la captura a mano frente a la guía de entrada)'],
  'src/modules/buylist/buylist.service.ts updatePickupAddress#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: el vendedor cambia el origen)'],
  // §BUYLIST-PERSONA: marcar/quitar la entrega en persona toma el candado de la fila de entrada de ESA solicitud (I-BSD-4) y, al quitar, la reabre.
  'src/modules/buylist/buylist.service.ts adminMarkInPerson#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: marcar en persona cierra por D22 la fila de entrada de la solicitud)'],
  'src/modules/buylist/buylist.service.ts adminUnmarkInPerson#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: quitar la marca reabre la fila de entrada de la solicitud)'],
  'src/modules/buylist/buylist.service.ts reopenInboundAfterPersona#updateMany#1': [K, 'por sellRequestId: la fila cancelada al marcar vuelve a `solicitado` (sin guía de Skydropx por confirmar); la llaman quitar la marca y cancelar la oferta'],
  'src/modules/buylist/buylist.service.ts adminOfferCancel#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: cancelar una oferta con marca en persona reabre la fila de entrada)'],
  'src/modules/buylist/buylist.service.ts adminUpdatePickupAddress#sql#1': [K, 'FOR UPDATE por sellRequestId (I-BSD-4: el admin corrige el origen)'],
  'src/modules/buylist/inbound-address-sync.ts resyncInboundAddress#updateMany#1': [K, 'CAS por id + versión (la fila de entrada de la solicitud, §BSD.4.5)'],
  'src/modules/buylist/inbound-view.ts inboundLabelAlertSellRequestIds#findMany#1': [I, 'M5 `?inboundLabelAlert=true` y `workQueue.buylistInboundLabelAlert` (BSD-1.3 punto 4)'],
  // ---------------------------------------------------------------- orders / payments
  'src/modules/orders/order-refund.service.ts requestFullRefund#sql#1': [K, 'FOR UPDATE por id de los retiros de la orden'],
  'src/modules/orders/orders.service.ts resolveChargebackInventory#findFirst#1': [K, 'orderId (la fila de entrada no tiene orden)'],
  'src/modules/orders/order-mirror.service.ts shipmentsOf#findMany#1': [K, 'orderId (espejo del pedido §BOVEDA-WA-ACC_4: los envíos de ESE pedido, no recorre por tipo)'],
  'src/modules/payments/payments.service.ts onPaymentSucceeded#updateMany#1': [K, 'CAS por id'],
  'src/modules/payments/payments.service.ts tryCaptureStripeFee#updateMany#1': [K, 'CAS por id (§D9: solo FEE_INCLUDED y stripeFeeCents NULL; no toca estado ni importes)'],
  'src/modules/payments/payments.service.ts reconcileStripeFees#findMany#1': [O, 'Conciliación §D9 8.3: solo lee id y PaymentIntent de retiros/envíos cobrados (outbound de pago) sin costo real; escribe por tryCaptureStripeFee'],
  'src/modules/payments/payments.service.ts settleDirectShipOrder#findFirst#1': [K, 'orderId'],
  'src/modules/payments/fulfillment-rows.ts syncFulfillmentRows#findFirst#1': [K, 'orderId'],
  'src/modules/payments/vault-orphans.ts findUnassignedLines#sql#1': [A, 'por pieza: ¿va en el envío vivo de OTRO pedido? (ShipmentItem de esa pieza, cualquier kind: una guía de entrada no lleva piezas de inventario)'],
  'src/modules/payments/payments.service.ts failAndRelease#updateMany#1': [K, 'CAS por id'],
  'src/modules/payments/payments.service.ts onChargeDisputeDirectShip#findFirst#1': [K, 'orderId'],
  'src/modules/payments/payments.service.ts onChargeDisputeDirectShip#updateMany#1': [K, 'CAS por id'],
  'src/modules/payments/refunds/full-refund.service.ts closeShipmentsOnFullRefund#findMany#1': [K, 'id del envío del objetivo'],
  'src/modules/shipments/shipments.service.ts cancelPickup#updateMany#1': [K, 'CAS por id + estado en el WHERE (§BOVEDA-LAK 4.5): solo `pickup_lak` `solicitado|picking` ⇒ `cancelado`; sin dinero ni paquetería'],
  'src/modules/payments/refunds/full-refund.service.ts cancelShipment#updateMany#1': [K, 'CAS por id'],
  'src/modules/payments/refunds/refund-ledger.service.ts settleLatePaymentOfDeadShipment#updateMany#1': [K, 'CAS por id (§2.6d: `solicitado` vacío ⇒ `cancelado`)'],
  'src/modules/payments/refunds/refund-ledger.service.ts settleLatePaymentOfDeadShipment#updateMany#2': [K, 'CAS por id + `solicitado` (§RETIRO-PAGO §7: cobro de un retiro con la compra deshecha)'],
  'src/modules/shipments/shipments.service.ts cancelEmptiedPaymentIntents#findMany#1': [K, 'ids que el reembolso total acaba de cancelar (§2.6d, BWA-33)'],
  // §BOVEDA-WA-ACC (2.6b/2.6c): los retiros alcanzados por UNA asignación de custodia de un pedido (solo existen en retiros de cuenta, nunca en una guía de entrada).
  'src/modules/orders/vault-accessory-stock.ts restockVaultCustody#sql#1': [K, 'retiros con unidades de ESTE pedido (por asignación); una guía de entrada no tiene líneas de accesorio'],
  'src/modules/orders/vault-accessory-stock.ts restockVaultCustody#sql#2': [K, 'FOR UPDATE por id de esos retiros'],
  'src/modules/orders/vault-accessory-stock.ts restockVaultCustody#sql#3': [K, 'asignaciones vivas de ESTE pedido en retiros abiertos (por asignación)'],
  'src/modules/orders/vault-accessory-stock.ts applyVaultAccessoryRefund#sql#1': [K, 'asignaciones de las filas de ESTE renglón; el estado del retiro decide si ya salieron'],
  'src/modules/payments/refunds/refund-reports.service.ts operatorSummary#findMany#1': [O, 'reportes de reembolsos: preparación por operador'],
  'src/modules/payments/refunds/refund-review.ts lockShipmentsOfOrder#findMany#1': [K, 'orderId'],
  'src/modules/payments/refunds/refund-review.ts lockShipmentsOfOrder#sql#1': [K, 'FOR UPDATE por id'],
  'src/modules/payments/refunds/withdrawal-delivered-refund.service.ts create#sql#1': [K, 'FOR UPDATE por id'],
  // ---------------------------------------------------------------- shipments: rastreo y salida
  'src/modules/shipments/carrier-status.service.ts applyCarrierStatus#updateMany#1': [K, 'por id'],
  'src/modules/shipments/carrier-status.service.ts applyCarrierStatus#updateMany#2': [K, 'por id (B-2: la guía de entrada solo anota `carrierPolledAt` fuera de `created`)'],
  'src/modules/shipments/carrier-status.service.ts applyCarrierStatus#updateMany#3': [K, 'por id'],
  'src/modules/shipments/carrier-status.service.ts applyCarrierStatus#updateMany#4': [K, 'por id (§RASTREO-GUIAS-FUERA: sello del sondeo y sellos de aviso de la entrega vieja)'],
  'src/modules/shipments/carrier-status.service.ts applyCarrierStatus#updateMany#5': [K, 'por id'],
  'src/modules/shipments/carrier-status.service.ts advanceCarrierStatus#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/external-guide.service.ts stopExpired#updateMany#1': [O, '§RASTREO-GUIAS-FUERA §5: guías hechas fuera de más de 60 días'],
  'src/modules/shipments/external-guide.service.ts assignCodes#findMany#1': [O, '§RASTREO-GUIAS-FUERA §5: guías a mano sin código'],
  'src/modules/shipments/external-guide.service.ts assignCodes#updateMany#1': [O, '§RASTREO-GUIAS-FUERA §5: CAS de la asignación'],
  'src/modules/shipments/external-guide.service.ts due#findMany#1': [O, '§RASTREO-GUIAS-FUERA §5: lote del sondeo de guías hechas fuera'],
  'src/modules/shipments/external-guide.service.ts poll#updateMany#1': [K, 'CAS por id y guía leída'],
  'src/modules/shipments/external-guide.service.ts poll#updateMany#2': [K, 'CAS por id y guía leída (quita la marca de número repetido)'],
  'src/modules/shipments/external-guide.service.ts poll#updateMany#3': [K, 'CAS por id y guía leída'],
  'src/modules/shipments/shipments.service.ts markDuplicateGuide#updateMany#1': [K, 'por id: marca de número repetido al guardar la guía'],
  'src/modules/shipments/external-guide.service.ts settle#updateMany#1': [K, 'CAS por id y guía leída'],
  'src/modules/shipments/external-guide.service.ts settle#updateMany#2': [K, 'CAS por id y guía leída'],
  'src/modules/shipments/external-guide.service.ts settle#updateMany#3': [K, 'CAS por id y guía leída'],
  'src/modules/shipments/external-guide.service.ts findInAccount#count#1': [K, 'providerShipmentId: ¿ese envío de la cuenta ya es una guía nuestra?'],
  'src/modules/shipments/external-guide.service.ts maybeRegister#updateMany#1': [O, '§RASTREO-GUIAS-FUERA §6: CAS del sello del alta'],
  'src/modules/shipments/external-guide.service.ts maybeRegister#updateMany#2': [K, 'por id: la referencia del alta'],
  'src/modules/shipments/external-guide.service.ts maybeRegister#updateMany#3': [K, 'por id: `carrier_unavailable`'],
  'src/modules/shipments/external-guide.service.ts maybeRegister#updateMany#4': [K, 'por id: se devuelve el sello'],
  'src/modules/shipments/label-recovery.service.ts knownIdsAmong#findMany#2': [K, 'ids del listado: referencias de altas externas'],
  'src/modules/shipments/guide-duplicate.ts duplicateGuide#sql#1': [A, '§RASTREO-GUIAS-FUERA §4: «número repetido» en un envío de cualquier origen o clase (solo lee; ante la duda no se aplica)'],
  'src/modules/shipments/guide-follow.ts loadCarrierPairs#sql#1': [A, 'alias de paquetería: pares código/etiqueta de TODA tarifa comprada (sin filas de cliente)'],
  'src/modules/shipments/carrier-status.service.ts setTrackingFromProvider#updateMany#1': [K, 'CAS por id (B-2: su `status` es de salida)'],
  'src/modules/shipments/carrier-status.service.ts touchPolled#updateMany#1': [K, 'por id'],
  'src/modules/shipments/carrier-status.service.ts fillLabelUrl#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/departure.service.ts board#findMany#1': [O, 'salida de hoy: la guía de entrada la lleva el vendedor'],
  'src/modules/shipments/departure.service.ts board#count#1': [O, 'salida de hoy: guías manuales pendientes'],
  'src/modules/shipments/departure.service.ts departed#sql#1': [K, 'FOR UPDATE por id'],
  'src/modules/shipments/tracking-poll.job.ts run#findMany#1': [O, 'sondeo de rastreo (I-BSD-6, P-BSD-5)'],
  'src/modules/shipments/tracking-poll.job.ts run#findMany#2': [I, '§BUYLIST-RASTREO: sondeo de la guía de ENTRADA de una solicitud viva'],
  'src/modules/shipments/tracking-poll.job.ts run#findMany#3': [I, '§BUYLIST-RASTREO: reapertura — guía de entrada de una solicitud expirada ≤30 d'],
  'src/modules/shipments/tracking-poll.job.ts pollOverdueInbound#findMany#1': [I, '§BUYLIST-RASTREO: sondeo previo al barrido (vencidas)'],
  'src/modules/shipments/tracking-poll.job.ts pollRows#updateMany#1': [K, 'por id'],
  'src/modules/buylist/inbound-carrier-move.ts reopenByCarrier#updateMany#1': [K, 'por id (la fila de entrada de la solicitud que se reabre)'],
  // ---------------------------------------------------------------- shipments: §RETIRO-PAGO (pagar/cancelar del dueño)
  'src/modules/shipments/shipments.service.ts resumePayment#updateMany#1': [K, 'CAS por id: guarda el PI de un retiro ya validado `outbound`, del usuario, `solicitado` y sin PI'],
  'src/modules/shipments/shipments.service.ts cancelUnpaidWithdrawal#updateMany#1': [K, 'CAS por id + userId (la fila de entrada lleva userId NULL) + estado + PI leído'],
  'src/modules/shipments/shipments.service.ts sweepUnwithdrawableWithdrawals#findMany#1': [O, '§RETIRO-PAGO §7: barrido de retiros sin pagar (`OUTBOUND_ONLY`, `solicitado`, sin pedido, con usuario)'],
  // ---------------------------------------------------------------- shipments: el motor de la guía
  'src/modules/shipments/inbound-close.ts closeInboundShipment#sql#1': [K, 'sellRequestId (@unique): LA fila de entrada de la solicitud'],
  'src/modules/shipments/inbound-close.ts closeInboundShipment#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/inbound-close.ts closeInboundShipment#updateMany#2': [K, 'CAS por id'],
  'src/modules/shipments/inbound-sync.ts scrubInboundShipmentPii#updateMany#1': [I, 'BSD-B27 (B-2): la anonimización del vendedor vacía el domicilio de SUS filas de entrada (por sellRequest.userId)'],
  'src/modules/shipments/label-auto-close.ts cancelProviderLabelIfAny#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-cancel.service.ts cancel#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-cancel.service.ts unseal#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-cancel.service.ts applyReissue#updateMany#1': [K, 'CAS por id (B-2: `guia → reissueStatus` por kind)'],
  'src/modules/shipments/label-cancel.service.ts applyReissue#updateMany#2': [K, 'CAS por id'],
  'src/modules/shipments/label-cancel.service.ts afterAutoClose#findMany#1': [K, 'ids recién cerrados'],
  'src/modules/shipments/label-processing.job.ts processing#findMany#1': [A, 'job de proceso: «en proceso» de CUALQUIER fila trae su número (B-2: `openForLabelWhere()`, la entrada vive en `solicitado`)'],
  'src/modules/shipments/label-processing.job.ts inFlight#findMany#1': [A, 'compras en vuelo de la CUENTA (recuperación)'],
  'src/modules/shipments/label-processing.job.ts calibrate#findMany#1': [A, 'calibración de tiempos del proveedor: toda guía comprada cuenta'],
  'src/modules/shipments/label-processing.job.ts purgeQuotes#sql#1': [A, 'purga de cotizaciones vencidas de cualquier fila'],
  'src/modules/shipments/label-purchase.service.ts purchase#sql#1': [K, 'FOR SHARE por id'],
  'src/modules/shipments/label-purchase.service.ts precheck#findFirst#1': [A, '`rate_already_purchased`: una tarifa no se compra dos veces en la CUENTA'],
  'src/modules/shipments/label-purchase.service.ts claim#findFirst#1': [A, '«otra compra en vuelo»: una a la vez por CUENTA'],
  'src/modules/shipments/label-purchase.service.ts claim#updateMany#1': [K, 'CAS del reclamo por id (B-2: `status` por kind)'],
  'src/modules/shipments/label-purchase.service.ts markSent#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-purchase.service.ts undo#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-purchase.service.ts persistLabeled#updateMany#1': [K, 'CAS por id (B-2: `status` por kind)'],
  'src/modules/shipments/label-purchase.service.ts persistProcessing#updateMany#1': [K, 'CAS por id (B-2: `status` por kind)'],
  'src/modules/shipments/label-purchase.service.ts takenBy#findFirst#1': [A, '`takenBy`: un providerShipmentId pertenece a UNA fila de cualquier clase'],
  'src/modules/shipments/label-purchase.service.ts casZero#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-purchase.service.ts casZero#updateMany#2': [K, 'CAS por id'],
  'src/modules/shipments/label-purchase.service.ts run#updateMany#1': [K, 'por id'],
  'src/modules/shipments/label-recovery.service.ts knownIdsAmong#findMany#1': [A, 'recuperación: ids del proveedor conocidos en CUALQUIER fila'],
  'src/modules/shipments/label-recovery.service.ts contamination#findFirst#1': [A, 'recuperación: toda cancelación confirmada mueve el saldo de la cuenta'],
  'src/modules/shipments/label-recovery.service.ts release#sql#1': [K, 'FOR UPDATE por id'],
  'src/modules/shipments/label-recovery.service.ts release#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/label-recovery.service.ts autoRelease#updateMany#1': [K, 'CAS por id'],
  // B-2: los `FOR UPDATE` por id del motor (`precheck`, `persistLabeled`, `persistProcessing`, `casZero`, `guardedRead`,
  // `cancel`, `correct`, `applyCarrierStatus`) pasaron a `lockSubjectRows` (I-BSD-4: la solicitud antes que la fila de entrada).
  'src/modules/shipments/label-subject.ts lockSubjectRows#sql#1': [K, 'FOR UPDATE por id (I-BSD-4)'],
  'src/modules/shipments/orphan-reconcile.service.ts detectLate#findMany#1': [A, 'huérfanas: un id del proveedor conocido en CUALQUIER fila no es huérfano'],
  'src/modules/shipments/orphan-reconcile.service.ts keepReason#sql#1': [A, 'huérfanas: un número de guía conocido en CUALQUIER fila'],
  'src/modules/shipments/shipment-address.service.ts correct#updateMany#1': [K, 'CAS por id (B-2: `status` por kind)'],
  // ---------------------------------------------------------------- shipments: preparación, listas, cola de trabajo
  'src/modules/shipments/shipment-prep.service.ts lockShipment#sql#1': [K, 'FOR UPDATE por id'],
  'src/modules/shipments/shipment-prep.service.ts prepare#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/shipment-prep.service.ts prepare#updateMany#2': [K, 'CAS por id'],
  'src/modules/shipments/shipment-prep.service.ts unprepare#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/shipment-prep.service.ts summary#count#1': [O, 'cola de preparación: conteo'],
  'src/modules/shipments/shipment-prep.service.ts summary#findFirst#1': [O, 'cola de preparación: la más vieja'],
  'src/modules/shipments/shipments.service.ts listMine#findMany#1': [O, 'lista de CLIENTE (`GET /shipments`); redundante con el CHECK a propósito'],
  'src/modules/shipments/shipments.service.ts adminList#findMany#1': [O, 'lista admin (§BSD.4.2: no incluye la fila de entrada)'],
  'src/modules/shipments/shipments.service.ts adminList#count#1': [O, 'lista admin: total'],
  // §BOVEDA-LAK: solo retiros `fulfillment='pickup_lak'` (la guía de ENTRADA del buylist nace `ship` por DEFAULT y nunca se recoge en Lak).
  'src/modules/payments/spei/pickup.service.ts runVault#findMany#1': [O, 'job pickup-reminder: retiros de bóveda `pickup_lak` en `picking` (la guía de entrada es siempre `ship`)'],
  'src/modules/payments/spei/pickup.service.ts dailySummary#count#1': [O, 'informe diario: retiros `pickup_lak` por recoger (la guía de entrada es siempre `ship`)'],
  'src/modules/payments/spei/pickup.service.ts dailySummary#findFirst#1': [O, 'informe diario: el retiro `pickup_lak` más antiguo por recoger'],
  'src/modules/payments/spei/pickup.service.ts dailySummary#count#2': [O, 'informe diario: retiros `pickup_lak` con 30 días sin recoger'],
  'src/modules/shipments/shipments.service.ts pickingList#findMany#1': [O, 'cola de preparación (picking list)'],
  // §2.6i: el candado del retiro lo toma el cuerpo único de `vault-accessory-stock.ts` (paquete → retiro → pedido → línea).
  'src/modules/orders/vault-accessory-stock.ts lockShipmentRows#sql#1': [K, 'FOR UPDATE por id (candado 2 del orden único §2.6i)'],
  'src/modules/shipments/shipments.service.ts deliverInPerson#sql#1': [K, 'FOR UPDATE por id (§PERSONA; el controlador filtra la entrada con assertOutboundRoute)'],
  'src/modules/shipments/shipments.service.ts deliverInPerson#updateMany#1': [K, 'CAS por id (§PERSONA)'],
  'src/modules/shipments/shipments.service.ts updateStatus#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/shipments.service.ts transitionFromProvider#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/shipments.service.ts transitionFromProvider#updateMany#2': [K, 'CAS por id'],
  'src/modules/shipments/shipments.service.ts setTracking#sql#1': [K, 'FOR UPDATE por id'],
  'src/modules/shipments/shipments.service.ts setTracking#updateMany#1': [K, 'CAS por id'],
  'src/modules/shipments/shipments.service.ts setTracking#updateMany#2': [K, 'CAS por id'],
  'src/modules/shipments/shipments.service.ts setTracking#updateMany#3': [K, 'CAS por id'],
  'src/modules/shipments/shipments.service.ts claimAndNotify#updateMany#1': [K, 'sello por id'],
  'src/modules/shipments/shipping-work-queue.ts carrierAlertShipmentIds#findMany#1': [O, '`?alert=true` de la lista admin y tablero de M4'],
  'src/modules/shipments/shipping-work-queue.ts labelAlertShipmentIds#findMany#1': [O, '`?alert=true` de la lista admin y tablero de M4 (C-TL-1: el mismo SQL cuenta y lista)'],
  'src/modules/shipments/shipping-work-queue.ts shippingWorkQueueOf#count#1': [O, 'tablero de M4: guías en proceso'],
  // ---------------------------------------------------------------- avisos al dueño / bóveda
  'src/modules/spend-alerts/spend-alert.view.ts loadAlertRefs#findMany#1': [K, 'ids de los avisos'],
  'src/modules/spend-alerts/spend-watch.service.ts sweepRefunds#findMany#1': [K, 'ids de los pendientes'],
  'src/modules/spend-alerts/spend-watch.service.ts sweepNotShipped#findMany#1': [O, 'AG-10 (I-BSD-6)'],
  'src/modules/spend-alerts/spend-watch.service.ts sweepManualNotShipped#findMany#1': [O, 'AG-27 (§RETIRO-SALIDA): OUTBOUND_ONLY'],
  'src/modules/vault/replacement-case.service.ts lockCase#sql#1': [K, 'FOR UPDATE por id'],
  'src/modules/vault/replacement-case.service.ts closeWithdrawalIfEmpty#updateMany#1': [K, 'CAS por id'],
};

/** El mínimo que el contrato nombra como `outbound_only` (§BSD.11 BSD-B23): si alguno cambia de clase, rojo. */
const MINIMO_OUTBOUND_ONLY = [
  'src/modules/shipments/shipments.service.ts adminList#findMany#1', // lista admin
  'src/modules/shipments/shipments.service.ts pickingList#findMany#1', // cola de preparación
  'src/modules/shipments/shipment-prep.service.ts summary#count#1', // y sus conteos
  'src/modules/shipments/departure.service.ts board#findMany#1', // salida de hoy
  'src/modules/admin/admin.service.ts dashboard#count#1', // tablero
  'src/modules/admin/pnl-core.ts pnlBuckets#findMany#1', // P&L (M7 y analítica)
  'src/modules/payments/refunds/refund-reports.service.ts operatorSummary#findMany#1', // reportes de reembolsos
  'src/modules/spend-alerts/spend-watch.service.ts sweepNotShipped#findMany#1', // AG-10
  'src/modules/shipments/tracking-poll.job.ts run#findMany#1', // sondeo de rastreo
  'src/modules/shipments/shipments.service.ts listMine#findMany#1', // lista de cliente
];
/** BSD-1.3 punto 6: el lector de guías de entrada de `pnl()` es `inbound_only`. */
const MINIMO_INBOUND_ONLY = [
  'src/modules/admin/pnl-core.ts buylistRowsInPeriod#findMany#1',
  // BSD-1.3 punto 4 (B-3): el lector del contador `workQueue.buylistInboundLabelAlert` y del filtro de M5.
  'src/modules/buylist/inbound-view.ts inboundLabelAlertSellRequestIds#findMany#1',
];
/** El mínimo `all_kinds` del contrato. */
const MINIMO_ALL_KINDS = [
  'src/modules/shipments/label-purchase.service.ts claim#findFirst#1', // candado de cuenta («otra compra en vuelo»)
  'src/modules/shipments/label-purchase.service.ts precheck#findFirst#1', // rate_already_purchased
  'src/modules/shipments/label-purchase.service.ts takenBy#findFirst#1', // takenBy
  'src/modules/shipments/label-processing.job.ts processing#findMany#1', // job de proceso
  'src/modules/shipments/label-processing.job.ts inFlight#findMany#1', // recuperación
  'src/modules/shipments/orphan-reconcile.service.ts detectLate#findMany#1', // huérfanas
];

const BACKEND = join(__dirname, '..');
let SITES: ReaderSite[];
beforeAll(() => {
  SITES = shipmentReaderSites(BACKEND);
});

describe('💰 BSD-B23 — censo de lectores de `ShipmentRequest`', () => {
  it('CONTROL: el censo ve los sitios (⛔ un escáner ciego sería verde por omisión)', () => {
    expect(SITES.length).toBeGreaterThanOrEqual(90);
    // B-2: ≥ 12 (eran ≥ 20): ocho `FOR UPDATE` por id del motor se volvieron UNO (`lockSubjectRows`, I-BSD-4).
    expect(SITES.filter((s) => s.method === 'sql').length).toBeGreaterThanOrEqual(12);
    // y el escáner reconoce el filtro donde está (si no, todo `outbound_only` sería rojo por el instrumento)
    expect(SITES.filter((s) => s.outboundFiltered).length).toBeGreaterThanOrEqual(10);
  });

  it('las llaves son únicas (dos sitios no pueden compartir fila de la tabla)', () => {
    const keys = SITES.map((s) => s.key);
    expect(keys.length).toBe(new Set(keys).size);
  });

  it('todo sitio de `src/` está clasificado (un sitio NUEVO sin clase ⇒ rojo: clasifícalo en CENSUS)', () => {
    const sinClase = SITES.filter((s) => !(s.key in CENSUS)).map((s) => `${s.key}  (línea ${s.line}: ${s.text.slice(0, 120)})`);
    expect(sinClase).toEqual([]);
  });

  it('la tabla no tiene filas muertas (un sitio que ya no existe sale de CENSUS)', () => {
    const vivos = new Set(SITES.map((s) => s.key));
    expect(Object.keys(CENSUS).filter((k) => !vivos.has(k))).toEqual([]);
  });

  it('todo `outbound_only` lleva `OUTBOUND_ONLY` (en el argumento o en la variable que nombra)', () => {
    const sinFiltro = SITES.filter((s) => CENSUS[s.key]?.[0] === O && !s.outboundFiltered).map((s) => `${s.key} (línea ${s.line})`);
    expect(sinFiltro).toEqual([]);
  });

  it('todo `inbound_only` lleva `INBOUND_ONLY` y ninguno lleva `OUTBOUND_ONLY` (BSD-1.3 punto 6)', () => {
    const mal = SITES.filter((s) => CENSUS[s.key]?.[0] === I && (!s.inboundFiltered || s.outboundFiltered)).map((s) => `${s.key} (línea ${s.line})`);
    expect(mal).toEqual([]);
  });

  it('`INBOUND_ONLY` solo aparece en sitios `inbound_only` (si lo lleva otro, su clase es otra: corrígela)', () => {
    expect(SITES.filter((s) => s.inboundFiltered && CENSUS[s.key]?.[0] !== I).map((s) => s.key)).toEqual([]);
  });

  it('el mínimo de BSD-1.3 punto 6: el lector de guías de entrada de `pnl()` ⇒ `inbound_only`', () => {
    expect(MINIMO_INBOUND_ONLY.filter((k) => CENSUS[k]?.[0] !== I)).toEqual([]);
  });

  it('ningún `all_kinds` ni `by_key` lleva `OUTBOUND_ONLY` (si lo lleva, su clase es otra: corrígela)', () => {
    const malClasificados = SITES.filter((s) => CENSUS[s.key] && CENSUS[s.key][0] !== O && s.outboundFiltered).map((s) => s.key);
    expect(malClasificados).toEqual([]);
  });

  it('todo `by_key` filtra por una llave (id, orderId, PaymentIntent, providerShipmentId, sellRequestId, userId)', () => {
    const KEY = /\b(id|ids|orderId|stripePaymentIntentId|providerShipmentId|sellRequestId|userId|shipmentId|shipmentIds|wids)\b/;
    const sinLlave = SITES.filter((s) => CENSUS[s.key]?.[0] === K && !KEY.test(s.text)).map((s) => s.key);
    expect(sinLlave).toEqual([]);
  });

  it('cada clasificación lleva su porqué (≥ 5 caracteres)', () => {
    expect(Object.entries(CENSUS).filter(([, [, why]]) => why.trim().length < 5).map(([k]) => k)).toEqual([]);
  });

  it('el mínimo del contrato: lista admin, cola de preparación y conteos, salida, tablero, P&L, reportes, AG-10, sondeo, cliente ⇒ `outbound_only`', () => {
    expect(MINIMO_OUTBOUND_ONLY.filter((k) => CENSUS[k]?.[0] !== O)).toEqual([]);
  });

  it('el mínimo del contrato: candado de cuenta, `rate_already_purchased`, `takenBy`, job de proceso, recuperación, huérfanas ⇒ `all_kinds`', () => {
    expect(MINIMO_ALL_KINDS.filter((k) => CENSUS[k]?.[0] !== A)).toEqual([]);
  });
});
