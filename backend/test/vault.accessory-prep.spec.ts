/**
 * §BOVEDA-WA-ACC (2.4) — el plan de reembolsos del faltante de un accesorio en la colocación (función PURA, sin BD):
 * llave `vacc-missing:<item>:<k>`, importe = `itemMissingRefundComponents(order, k × P)` con `P` = lo COBRADO (ya con rebaja),
 * paquete todo o nada (P-AC-3). La conducta con Postgres real la mide `test/integration/boveda-acc.e2e-spec.ts`.
 */
import { itemMissingRefundComponents } from '../src/common/money';
import { missingRefundPlan, AccessoryPrepRow } from '../src/modules/vault/vault-accessory-prep';

const ORDER = { status: 'settled', priceConvention: 'IVA_INCLUSIVE', subtotalCents: 26700, shippingFeeCents: 0, processingFeeCents: 0, ivaCents: 3683, ivaRatePct: 16, totalCents: 26700 } as never;

const row = (o: Partial<Record<string, unknown>> & { id: string }): AccessoryPrepRow =>
  ({
    placementId: 'p1',
    orderAccessoryLineId: 'l1',
    bundleComponentId: null,
    accessoryId: 'a1',
    quantity: 3,
    prepStatus: 'picked',
    missingQty: 0,
    missingReason: null,
    custodyQty: 0,
    refund: null,
    orderAccessoryLine: { id: 'l1', kind: 'accessory', quantity: 3, unitPriceCents: 8900, unitDiscountCents: 0, settledWithoutStock: false, deckName: null, refundedQty: 0, snapshot: {} },
    ...o,
  }) as unknown as AccessoryPrepRow;

describe('missingRefundPlan — faltante de accesorios en bóveda (§2.4)', () => {
  it('suelto: una fila `vacc-missing:<item>:<k>` por `k × P` COBRADO (con rebaja ya aplicada en unitPriceCents), entero en centavos', () => {
    const plan = missingRefundPlan([row({ id: 'i1', prepStatus: 'missing', missingQty: 2, missingReason: 'damaged', orderAccessoryLine: { id: 'l1', kind: 'accessory', quantity: 3, unitPriceCents: 8000, unitDiscountCents: 900, settledWithoutStock: false, deckName: null, refundedQty: 0, snapshot: {} } })], ORDER);
    expect(plan.rows).toHaveLength(1);
    expect(plan.rows[0]).toMatchObject({ itemId: 'i1', idempotencyKey: 'vacc-missing:i1:2', accessoryQty: 2, missingReason: 'damaged' });
    expect(plan.rows[0].components).toEqual(itemMissingRefundComponents(ORDER, 2 * 8000));
    expect(Number.isInteger(plan.rows[0].components.amountCents)).toBe(true);
  });

  it('palomeado o con reembolso ya escrito ⇒ nada', () => {
    const plan = missingRefundPlan([row({ id: 'i1' }), row({ id: 'i2', prepStatus: 'missing', missingQty: 1, missingReason: 'damaged', refund: { id: 'r', status: 'succeeded', amountCents: 1 } })], ORDER);
    expect(plan.rows).toEqual([]);
  });

  it('paquete: TODOS los componentes `missing` por entero ⇒ UNA fila `vacc-missing:<línea>:bundle` por el precio del paquete; parcial ⇒ `bundlePartial`', () => {
    const bundle = { id: 'L', kind: 'energy_bundle', quantity: 1, unitPriceCents: 2000, unitDiscountCents: 0, settledWithoutStock: false, deckName: 'D', refundedQty: 0, snapshot: {} };
    const c = (id: string, status: 'missing' | 'picked', q: number) =>
      row({ id, orderAccessoryLineId: 'L', bundleComponentId: `bc-${id}`, quantity: q, prepStatus: status, missingQty: status === 'missing' ? q : 0, missingReason: status === 'missing' ? 'not_found' : null, orderAccessoryLine: bundle });
    const whole = missingRefundPlan([c('c1', 'missing', 8), c('c2', 'missing', 4)], ORDER);
    expect(whole.bundlePartial).toEqual([]);
    expect(whole.rows).toHaveLength(1);
    expect(whole.rows[0]).toMatchObject({ idempotencyKey: 'vacc-missing:L:bundle', accessoryQty: 1, itemId: 'c1' });
    expect(whole.rows[0].components).toEqual(itemMissingRefundComponents(ORDER, 2000));
    const partial = missingRefundPlan([c('c1', 'missing', 8), c('c2', 'picked', 4)], ORDER);
    expect(partial.rows).toEqual([]);
    expect(partial.bundlePartial).toEqual(['L']);
  });
});
