import { VaultPhysicalInventoryService } from '../src/modules/vault/vault-physical-inventory.service';
import * as orphans from '../src/modules/payments/vault-orphans';

/**
 * §ORDEN-SET (docs/API_CONTRACT_ORDEN_SET.md CA 7) — «Qué debe haber»: los grupos de estado conservan su
 * orden y, DENTRO de cada grupo, las cartas van por set (fecha desc) y número natural; el cajón no ordena.
 */
jest.mock('../src/modules/payments/vault-orphans');

const DRAWER = { id: 'd1', label: 'C01', zone: 'customer_custody' };
function piece(id: string, o: { set?: [string, string] | null; number?: [string, number, string] | null; loc?: typeof DRAWER | null } = {}) {
  const set = o.set === undefined ? ['s', '2020/01/01'] : o.set;
  return {
    id, folio: `F-${id}`, finish: 'normal', language: null, rawCondition: 'NM', sealedCondition: null,
    gradingCompany: null, gradeValue: null, productType: 'single_card', status: 'in_custody',
    location: o.loc === undefined ? DRAWER : o.loc,
    card: {
      name: 'N', imageSmallUrl: null,
      number: o.number ? o.number[0] : null, numberSort: o.number ? o.number[1] : null, numberPrefix: o.number ? o.number[2] : null,
      set: set ? { name: 'S', externalId: set[0], releaseDate: set[1] } : null,
    },
  };
}

function svc(pieces: ReturnType<typeof piece>[]) {
  const prisma: any = {
    user: { findUnique: async () => ({ id: 'u1', name: 'Ana', nameSource: 'user', email: 'a@b.mx' }), findMany: async () => [] },
    inventoryItem: { findMany: async () => pieces, groupBy: async () => [{ ownerUserId: 'u1', locationId: 'd1', _count: { _all: 1 } }] },
    replacementCase: { findMany: async () => [] },
    vaultPlacementAccessoryItem: { findMany: async () => [] },
    vaultPlacementItem: { findMany: async () => [] },
    shipmentItem: { findMany: async () => [] },
    vaultLocation: { findMany: async () => [DRAWER] },
    orderItem: { findMany: async () => [] },
    card: { findMany: async () => [] },
  };
  return new VaultPhysicalInventoryService(prisma);
}

describe('§ORDEN-SET — physical-inventory', () => {
  beforeEach(() => (orphans.findUnassignedLines as jest.Mock).mockResolvedValue([]));

  it('dentro del grupo: set nuevo→viejo y número natural; el estado manda sobre el set', async () => {
    const res = await svc([
      piece('old10', { set: ['old', '1999/01/09'], number: ['10', 10, ''] }),
      piece('nuevo-tg', { set: ['new', '2026/05/01'], number: ['TG05', 1000005, 'TG'] }),
      piece('old2', { set: ['old', '1999/01/09'], number: ['2', 2, ''] }),
      piece('nuevo2', { set: ['new', '2026/05/01'], number: ['2', 2, ''] }),
      piece('sinset', { set: null }),
      // grupo `unlocated` (sin cajón) va ANTES que `in_drawer` aunque su set sea el más viejo
      piece('sin-cajon', { set: ['old', '1999/01/09'], number: ['1', 1, ''], loc: null }),
    ]).forCustomer('u1');
    expect(res.items.map((i) => i.inventoryItemId)).toEqual(['sin-cajon', 'nuevo2', 'nuevo-tg', 'old2', 'old10', 'sinset']);
    expect(res.items[1].card).toMatchObject({ setKey: 'new', setReleaseDate: '2026/05/01', number: '2' });
  });

  it('unassignedLines: misma regla (por setKey sin fecha, luego número natural)', async () => {
    (orphans.findUnassignedLines as jest.Mock).mockResolvedValue([
      { orderItemId: 'oi1', orderId: 'o', orderNumber: 'T1', folio: 'L1', fulfillmentFailedAt: null, fulfillmentFailedReason: null },
      { orderItemId: 'oi2', orderId: 'o', orderNumber: 'T1', folio: 'L2', fulfillmentFailedAt: null, fulfillmentFailedReason: null },
      { orderItemId: 'oi3', orderId: 'o', orderNumber: 'T1', folio: 'L3', fulfillmentFailedAt: null, fulfillmentFailedReason: null },
    ]);
    const s = svc([]);
    const p: any = (s as any).prisma;
    const snap = (n: string) => ({ name: 'X', setName: 'S', number: n, productType: 'single_card' });
    p.orderItem.findMany = async () => [
      { id: 'oi1', finish: 'normal', language: 'en', cardSnapshot: snap('10'), inventoryItem: { cardId: 'c1', productType: 'single_card' } },
      { id: 'oi2', finish: 'normal', language: 'en', cardSnapshot: snap('2'), inventoryItem: { cardId: 'c2', productType: 'single_card' } },
      { id: 'oi3', finish: 'normal', language: 'en', cardSnapshot: snap('TG1'), inventoryItem: { cardId: 'c3', productType: 'single_card' } },
    ];
    p.card.findMany = async () => ['c1', 'c2', 'c3'].map((id) => ({ id, name: 'X', number: '1', imageLargeUrl: null, imageSmallUrl: null, set: { name: 'S', ptcgoCode: 'SV1' } }));
    const res = await s.forCustomer('u1');
    expect(res.unassignedLines.map((l) => l.orderItemId)).toEqual(['oi2', 'oi1', 'oi3']);
  });

  it('M-1: unassignedLines ordena por fecha de set desc (no por ptcgoCode) y trae las claves calculadas en el servidor', async () => {
    (orphans.findUnassignedLines as jest.Mock).mockResolvedValue(
      ['oi1', 'oi2', 'oi3'].map((id) => ({ orderItemId: id, orderId: 'o', orderNumber: 'T1', folio: 'L-' + id, fulfillmentFailedAt: null, fulfillmentFailedReason: null })),
    );
    const s = svc([]);
    const p: any = (s as any).prisma;
    const snap = (n: string) => ({ name: 'X', setName: 'S', number: n, productType: 'single_card' });
    p.orderItem.findMany = async () =>
      ['oi1', 'oi2', 'oi3'].map((id, i) => ({ id, finish: 'normal', language: 'en', cardSnapshot: snap(['5', 'TG1', '5'][i]), inventoryItem: { cardId: 'c' + (i + 1), productType: 'single_card' } }));
    const set = (ext: string, d: string | null) => ({ name: 'S', externalId: ext, releaseDate: d });
    p.card.findMany = async () => [
      { id: 'c1', name: 'X', number: '5', imageLargeUrl: null, imageSmallUrl: null, set: set('aaa', '2001/01/01') }, // alfabético primero, pero VIEJO
      { id: 'c2', name: 'X', number: 'TG1', imageLargeUrl: null, imageSmallUrl: null, set: set('zzz', '2026/05/01') },
      { id: 'c3', name: 'X', number: '5', imageLargeUrl: null, imageSmallUrl: null, set: set('mmm', null) },
    ];
    const res = await s.forCustomer('u1');
    expect(res.unassignedLines.map((l) => l.orderItemId)).toEqual(['oi2', 'oi1', 'oi3']);
    expect(res.unassignedLines[0].card).toMatchObject({ setKey: 'zzz', setReleaseDate: '2026/05/01', number: 'TG1', numberSort: 1000001, numberPrefix: 'TG' });
    expect(res.unassignedLines[2].card).toMatchObject({ setReleaseDate: null, numberSort: 5, numberPrefix: '' });
  });
});
