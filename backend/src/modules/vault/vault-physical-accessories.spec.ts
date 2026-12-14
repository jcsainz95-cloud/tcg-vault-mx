/**
 * §BOVEDA-WA-ACC_3 §3.1 (BWA-69/70/71/72) — «qué debe haber»: accesorios por accesorio (puro, sin BD).
 * Unidad: `accessoryItemsOf` recibe las filas de custodia con sus asignaciones y devuelve una fila por `accessoryId`.
 */
import { accessoryItemsOf, accessoryCountsOf, AccessoryCustodyRow } from './vault-physical-accessories';

let seq = 0;
const row = (o: Partial<AccessoryCustodyRow> & { accId: string; name?: string; quantity: number }): AccessoryCustodyRow => {
  seq += 1;
  return {
    id: `i${seq}`,
    quantity: o.quantity,
    missingQty: o.missingQty ?? 0,
    custodyQty: o.custodyQty ?? 0,
    refundedQty: o.refundedQty ?? 0,
    accessory: { id: o.accId, name: o.name ?? o.accId, category: o.accessory?.category ?? 'sleeves', photoVersion: null },
    placement: { order: { id: o.placement?.order.id ?? 'o1', orderNumber: o.placement?.order.orderNumber ?? 'TCG-1' } },
    orderAccessoryLine: o.orderAccessoryLine ?? { kind: 'accessory', deckName: null },
    refund: o.refund ?? null,
    allocations: o.allocations ?? [],
  };
};
const alloc = (quantity: number, o: { missingQty?: number; refundedQty?: number; status?: string; refundState?: string; returnedAt?: Date | null } = {}) => ({
  quantity,
  missingQty: o.missingQty ?? 0,
  refundedQty: o.refundedQty ?? 0,
  returnedAt: o.returnedAt ?? null,
  shipmentLine: { refundState: o.refundState ?? 'none', shipmentRequest: { status: o.status ?? 'picking' } },
});

describe('accessoryItemsOf — paquete de energías y faltante (BWA-69)', () => {
  it('Fuego colocado, Agua sin colocar, Sleeve faltante: una fila por energía, sin fila de paquete', () => {
    const bundle = { kind: 'energy_bundle', deckName: 'Mazo Charizard' };
    const out = accessoryItemsOf([
      row({ accId: 'fire', name: 'Energía Fuego', quantity: 5, custodyQty: 5, orderAccessoryLine: bundle }),
      row({ accId: 'water', name: 'Energía Agua', quantity: 3, orderAccessoryLine: bundle }),
      row({ accId: 'sl', name: 'Sleeves', quantity: 1, custodyQty: 0, missingQty: 1 }),
      row({ accId: 'sl', name: 'Sleeves', quantity: 1, custodyQty: 1 }),
    ]);
    expect(out.map((r) => r.name)).toEqual(['Sleeves', 'Energía Agua', 'Energía Fuego']); // faltante, por colocar, resto
    const by = (n: string) => out.find((r) => r.name === n)!;
    expect(by('Energía Fuego')).toMatchObject({ custodyQty: 5, pendingQty: 0, missingQty: 0, totalQty: 5 });
    expect(by('Energía Agua')).toMatchObject({ pendingQty: 3, totalQty: 3 });
    expect(by('Energía Agua').orderRefs).toEqual([{ orderId: 'o1', orderNumber: 'TCG-1', qty: 3, bundleDeckName: 'Mazo Charizard' }]);
    expect(by('Sleeves')).toMatchObject({ custodyQty: 1, missingQty: 1, totalQty: 2 });
    expect(out.find((r) => /paquete/i.test(r.name))).toBeUndefined();
    expect(accessoryCountsOf(out)).toEqual({ total: 10, inDrawer: 6, pendingPlacement: 3, missing: 1, inWithdrawal: 0 });
  });
});

describe('accessoryItemsOf — retiro (BWA-71)', () => {
  const base = { accId: 'a', quantity: 3 };
  it('retiro picking con 1 faltante offered: inWithdrawal 2, missing 1', () => {
    const [r] = accessoryItemsOf([row({ ...base, allocations: [alloc(3, { missingQty: 1, refundState: 'offered' })] })]);
    expect(r).toMatchObject({ inWithdrawalQty: 2, missingQty: 1, pendingQty: 0, custodyQty: 0, totalQty: 3 });
  });
  it('refunded ⇒ el faltante sale de la lista', () => {
    const [r] = accessoryItemsOf([row({ ...base, allocations: [alloc(3, { missingQty: 1, refundState: 'refunded' })] })]);
    expect(r).toMatchObject({ inWithdrawalQty: 2, missingQty: 0, totalQty: 2 });
  });
  it('entregado o cancelado ⇒ 0 en ambas columnas', () => {
    for (const status of ['entregado', 'cancelado']) {
      const out = accessoryItemsOf([row({ ...base, allocations: [alloc(3, { missingQty: 1, refundState: 'offered', status })] })]);
      expect(out[0] ?? { inWithdrawalQty: 0, missingQty: 0 }).toMatchObject({ inWithdrawalQty: 0, missingQty: 0 });
    }
  });
  it('cancelado con returnedAt ⇒ las unidades vuelven a custodia (la fila de custodia las trae en custodyQty)', () => {
    const [r] = accessoryItemsOf([row({ ...base, custodyQty: 3, allocations: [alloc(3, { status: 'cancelado', returnedAt: new Date() })] })]);
    expect(r).toMatchObject({ custodyQty: 3, inWithdrawalQty: 0, pendingQty: 0, totalQty: 3 });
  });
  it('(a) faltante de colocación cuenta hasta que su reembolso esté `succeeded`', () => {
    const open = accessoryItemsOf([row({ accId: 'a', quantity: 2, missingQty: 1, custodyQty: 1, refund: { status: 'requested' } })]);
    expect(open[0]).toMatchObject({ missingQty: 1, totalQty: 2 });
    const done = accessoryItemsOf([row({ accId: 'a', quantity: 2, missingQty: 1, custodyQty: 1, refund: { status: 'succeeded' } })]);
    expect(done[0]).toMatchObject({ missingQty: 0, totalQty: 1 });
  });
});

describe('accessoryItemsOf — integridad (BWA-72)', () => {
  it('invariante roto ⇒ recorta a 0, avisa y no lanza', () => {
    const alerts: string[] = [];
    const [r] = accessoryItemsOf([row({ accId: 'a', quantity: 2, custodyQty: 2, allocations: [alloc(2)] })], (m) => alerts.push(m));
    expect(r.pendingQty).toBe(0);
    expect(alerts).toHaveLength(1);
  });
  it('propiedad: totalQty = Σ de sus cuatro términos y ninguno es negativo (N=200 combinaciones)', () => {
    let s = 7;
    const rnd = (n: number) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) % (n + 1));
    for (let k = 0; k < 200; k += 1) {
      const q = 1 + rnd(6);
      const out = accessoryItemsOf(
        [row({ accId: 'a', quantity: q, missingQty: rnd(q), custodyQty: rnd(q), refundedQty: rnd(2), allocations: [alloc(rnd(q), { missingQty: rnd(2), refundedQty: rnd(1), status: ['picking', 'entregado', 'enviado'][rnd(2)], refundState: ['none', 'offered', 'refunded'][rnd(2)] })] })],
        () => undefined,
      );
      const r = out[0];
      if (!r) continue; // nada vivo
      expect(Math.min(r.custodyQty, r.pendingQty, r.missingQty, r.inWithdrawalQty)).toBeGreaterThanOrEqual(0);
      expect(r.totalQty).toBe(r.custodyQty + r.pendingQty + r.missingQty + r.inWithdrawalQty);
    }
  });
});

describe('accessoryItemsOf — orden estable de orderRefs', () => {
  it('el mismo conjunto en otro orden de filas da el mismo cuerpo', () => {
    const mk = (o: string) => row({ accId: 'a', quantity: 1, custodyQty: 1, placement: { order: { id: o, orderNumber: o } } });
    const x = accessoryItemsOf([mk('o2'), mk('o1'), mk('o3')]);
    const y = accessoryItemsOf([mk('o3'), mk('o2'), mk('o1')]);
    expect(x).toEqual(y);
    expect(x[0].orderRefs.map((r) => r.orderId)).toEqual(['o1', 'o2', 'o3']);
  });
});
