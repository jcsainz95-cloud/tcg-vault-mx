import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { VaultPhysicalInventoryService } from '../src/modules/vault/vault-physical-inventory.service';
import * as orphans from '../src/modules/payments/vault-orphans';

/**
 * Fixture para el front: JSON REAL de `unassignedLines` producido por el servicio. La prueba falla si el fixture
 * deja de coincidir con la salida (regenerar: `UPDATE_FIXTURES=1 npx jest test/vault.physical-inventory-sample`).
 */
jest.mock('../src/modules/payments/vault-orphans');

const FILE = join(__dirname, 'fixtures', 'physical-inventory-unassigned.sample.json');
const set = (name: string, ext: string, code: string | null, d: string | null) => ({ name, externalId: ext, ptcgoCode: code, releaseDate: d });
const SETS: Record<string, ReturnType<typeof set>> = {
  c1: set('Scarlet & Violet', 'sv1', 'SVI', '2023/03/31'),
  c2: set('Black Bolt', 'zsv10pt5', 'BLK', '2025/07/18'),
  c3: set('Base Set', 'base1', 'BS', '1999/01/09'),
  c4: set('Promos sin fecha', 'svp', 'PR-SV', null),
  c5: set('Set sin código', 'xx9', null, '2025/07/18'),
  c6: set('Black Bolt', 'zsv10pt5', 'BLK', '2025/07/18'),
};
const NUM: Record<string, string> = { c1: '10', c2: 'a1', c3: '2', c4: 'SV-P 003', c5: 'B1', c6: '2' };
const FIN: Record<string, string | null> = { c1: 'holofoil', c2: 'reverse_holo', c3: 'normal', c4: null, c5: 'first_edition_holofoil', c6: 'normal' };

async function produce() {
  const ids = Object.keys(SETS).map((c) => 'oi-' + c);
  (orphans.findUnassignedLines as jest.Mock).mockResolvedValue(
    ids.map((id, i) => ({
      orderItemId: id, orderId: 'order-1', orderNumber: 'TCG-1001', folio: 'L-' + id,
      fulfillmentFailedAt: i % 3 === 0 ? new Date('2026-11-20T15:30:00.000Z') : null,
      fulfillmentFailedReason: i % 3 === 0 ? 'no_stock' : null,
    })),
  );
  const prisma: any = {
    user: { findUnique: async () => ({ id: 'u1', name: 'Ana', nameSource: 'user', email: 'a@b.mx' }), findMany: async () => [] },
    inventoryItem: { findMany: async () => [], groupBy: async () => [] },
    replacementCase: { findMany: async () => [] },
    vaultPlacementAccessoryItem: { findMany: async () => [] },
    vaultPlacementItem: { findMany: async () => [] },
    shipmentItem: { findMany: async () => [] },
    vaultLocation: { findMany: async () => [] },
    orderItem: {
      findMany: async () =>
        Object.keys(SETS).map((c) => ({
          id: 'oi-' + c, finish: FIN[c], language: 'en',
          cardSnapshot: { name: 'Carta ' + c, setName: SETS[c].name, number: NUM[c], productType: 'single_card', rawCondition: 'NM' },
          inventoryItem: { cardId: c, productType: 'single_card', rawCondition: 'NM', gradingCompany: null, gradeValue: null },
        })),
    },
    card: {
      findMany: async () =>
        Object.keys(SETS).map((c) => ({ id: c, name: 'Carta ' + c, number: NUM[c], imageLargeUrl: `https://img.example/${c}.png`, imageSmallUrl: null, set: SETS[c] })),
    },
  };
  const res = await new VaultPhysicalInventoryService(prisma).forCustomer('u1');
  return JSON.parse(JSON.stringify({ unassignedLines: res.unassignedLines }));
}

describe('physical-inventory unassignedLines: fixture del front', () => {
  it('el fixture coincide con lo que produce el servicio', async () => {
    const out = await produce();
    if (process.env.UPDATE_FIXTURES === '1') writeFileSync(FILE, JSON.stringify(out, null, 2) + '\n');
    expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(out);
    expect(out.unassignedLines.length).toBe(6);
    expect(out.unassignedLines[1].card.setCode).toBe('BLK');
    expect(out.unassignedLines.find((l: any) => l.card.setKey === 'xx9').card.setCode).toBeNull();
  });
});
