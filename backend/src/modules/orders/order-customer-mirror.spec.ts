import { PLACEMENT_CANCEL_REASONS } from './order-mirror-labels';
/**
 * §BOVEDA-WA-ACC_4 §4.2 (BWA-79/81) — clasificación ANIDADA de la lista blanca y textos de cliente. Unitaria (sin BD): usa los
 * constructores REALES de los bloques (`clientRefundOf`, `speiBlockOf`, `pickupDtoOf`) para que un campo nuevo sin clasificar ponga CI en rojo.
 */
import { ORDER_CLASS_BY_PATH, customerOrderOf, unclassifiedOrderKeys } from './order-customer-mirror';
import { clientRefundOf } from './order-public-status';
import { pickupDtoOf } from './lak-pickup';
import { speiBlockOf } from '../payments/spei/spei.service';
import { cancelInfoOf, cancelLabelOf, vaultStatusLabelOf, withdrawalStatusLabelOf } from './order-mirror-labels';

const keysOf = (o: object | null | undefined) => Object.keys(o ?? {}).sort();
const classified = (path: string) => Object.keys(ORDER_CLASS_BY_PATH[path]).sort();

describe('BWA-79 — claves anidadas clasificadas', () => {
  it('items[].refund del cliente (clientRefundOf, real): cada clave está clasificada', () => {
    const row = { status: 'succeeded', kind: 'item_delivered', amountCents: 1, missingReason: null, deliveredReason: 'damaged', submittedAt: null, succeededAt: new Date() };
    for (const k of keysOf(clientRefundOf(row))) expect(classified('items[].refund')).toContain(k);
    expect(unclassifiedOrderKeys({ items: [{ refund: clientRefundOf(row) }] })).toEqual([]);
  });

  it('payment (speiBlockOf, real) y pickup (pickupDtoOf, real): cada clave está clasificada', () => {
    const spei = speiBlockOf({ totalCents: 100, paymentExpiresAt: new Date() }, { clabe: 'c', bankName: 'b', reference: 'r', amountRemainingCents: 100, hostedInstructionsUrl: 'https://x' } as never);
    for (const k of keysOf(spei)) expect(classified('payment')).toContain(k);
    const pickup = pickupDtoOf({ fulfillment: 'pickup_lak', status: 'settled', orderNumber: 'N1' }, false);
    for (const k of keysOf(pickup)) expect(classified('pickup')).toContain(k);
    expect(unclassifiedOrderKeys({ payment: spei, pickup })).toEqual([]);
  });

  it.each([
    ['items[].refund', { items: [{ refund: { amountCents: 1, requestedByUserId: 'u' } }] }, 'items[].refund.requestedByUserId'],
    ['items[].replacement', { items: [{ replacement: { status: 's', operatorName: 'x' } }] }, 'items[].replacement.operatorName'],
    ['items[].replacement.refund', { items: [{ replacement: { refund: { amountCents: 1, clabe: 'x' } } }] }, 'items[].replacement.refund.clabe'],
    ['shipment', { shipment: { id: 'a', preparedBy: 'u' } }, 'shipment.preparedBy'],
    ['shipment.shipTo', { shipment: { shipTo: { city: 'x', line1: 'calle' } } }, 'shipment.shipTo.line1'],
    ['shipments[]', { shipments: [{ id: 'a', labelSource: 'x' }] }, 'shipments[].labelSource'],
    ['payment', { payment: { kind: 'spei', stripeCustomerId: 'cus' } }, 'payment.stripeCustomerId'],
    ['pickup', { pickup: { address: 'a', notes: 'n' } }, 'pickup.notes'],
    ['vaultPieces[]', { vaultPieces: [{ inventoryItemId: 'i', location: 'A1' }] }, 'vaultPieces[].location'],
    ['vaultPieces[].withdrawal', { vaultPieces: [{ withdrawal: { id: 'w', userId: 'u' } }] }, 'vaultPieces[].withdrawal.userId'],
    ['vaultStatus', { vaultStatus: { status: 'placed', id: 'p' } }, 'vaultStatus.id'],
  ])('una subclave nueva sin clasificar en %s se detecta (CI rojo) y NO viaja al cliente', (_p, detail, flagged) => {
    expect(unclassifiedOrderKeys(detail as never)).toEqual([flagged]);
    expect(JSON.stringify(customerOrderOf(detail as never))).not.toContain(flagged.split('.').pop()!);
  });

  it('una subclave EXCLUIDA clasificada (shipments[].preparedAt, vaultPieces[].folio) no se marca y no viaja', () => {
    const d = { shipments: [{ id: 'a', preparedAt: 'x' }], vaultPieces: [{ inventoryItemId: 'i', folio: 'F1', state: 'in_custody', physical: { state: 'in_drawer' } }] };
    expect(unclassifiedOrderKeys(d as never)).toEqual([]);
    expect(customerOrderOf(d as never)).toEqual({ shipments: [{ id: 'a' }], vaultPieces: [{ inventoryItemId: 'i', physical: { state: 'in_drawer' } }] });
  });

  it('§CREDITO-TIENDA §6: `refundTotals`/`refundPreview` son SOLO de panel: clasificados y nunca viajan al cliente', () => {
    const split = { cardCents: 1, creditCents: 2 };
    const d = { id: 'o', refundTotals: split, refundPreview: split };
    expect(unclassifiedOrderKeys(d as never)).toEqual([]);
    expect(customerOrderOf(d as never)).toEqual({ id: 'o' });
  });

  it('la raíz y las líneas siguen clasificadas (clave nueva de primer nivel / de items[] se marca)', () => {
    expect(unclassifiedOrderKeys({ brandNew: 1, items: [{ brandNewLine: 1 }] } as never)).toEqual(['brandNew', 'items[].brandNewLine']);
  });
});

describe('BWA-81 — textos de cliente', () => {
  it('statusLabel de cada estado del retiro', () => {
    expect(['solicitado', 'picking', 'guia', 'enviado', 'entregado', 'cancelado'].map(withdrawalStatusLabelOf)).toEqual([
      'Retiro solicitado', 'Preparando tu retiro', 'Guía generada', 'En camino', 'Entregado', 'Retiro cancelado',
    ]);
  });

  it('cancelLabel: los dos códigos conocidos; cualquier otro (o nulo) ⇒ «Cancelado», sin filtrar el código', () => {
    expect(cancelLabelOf('emptied_by_refund')).toBe('Cancelado porque se reembolsó tu compra');
    expect(cancelLabelOf('emptied_by_chargeback')).toBe('Cancelado por contracargo de tu pago');
    for (const r of ['customer_cancelled_from_picking', 'algo_nuevo', '', null, undefined]) expect(cancelLabelOf(r)).toBe('Cancelado');
    expect(cancelInfoOf('emptied_by_refund')).toEqual({ cancelReason: 'emptied_by_refund', cancelLabel: 'Cancelado porque se reembolsó tu compra' });
    expect(cancelInfoOf('algo_nuevo')).toEqual({ cancelLabel: 'Cancelado' });
  });

  it('vaultStatus.label de cada estado de la colocación', () => {
    expect(vaultStatusLabelOf('pending', null)).toBe('Por colocar en tu bóveda');
    expect(vaultStatusLabelOf('placed', null)).toBe('Guardado en tu bóveda');
    expect(vaultStatusLabelOf('cancelled', 'full_refund')).toBe('Cancelado: se reembolsó tu compra');
    expect(vaultStatusLabelOf('cancelled', 'chargeback')).toBe('Cancelado por contracargo');
    expect(vaultStatusLabelOf('cancelled', 'nothing_to_place')).toBe('Sin piezas por guardar');
    expect(vaultStatusLabelOf('cancelled', null)).toBe('Cancelado');
    expect(vaultStatusLabelOf('cancelled', 'otro')).toBe('Cancelado');
  });
});

describe('ESP-S3 lista blanca de la BAJA de colocación', () => {
  it('solo viajan crudos los códigos del enum VaultPlacementCancelReason', () => {
    expect([...PLACEMENT_CANCEL_REASONS].sort()).toEqual(['chargeback', 'full_refund', 'nothing_to_place']);
    expect(PLACEMENT_CANCEL_REASONS.has('codigo_interno')).toBe(false);
  });
});
