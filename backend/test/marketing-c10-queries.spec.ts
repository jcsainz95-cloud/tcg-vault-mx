/**
 * §USO-FUNCIONES (C10-Q2): «Recogieron en persona» lee SOLO envíos salientes, en la cifra y en el primer dato. En la base
 * real el CHECK `shipment_inbound_status` ya impide una fila de entrada `entregado` (no se puede sembrar para medirlo), así
 * que el filtro se fija sobre la consulta. Determinista: N=1.
 */
import { c10FeatureUsage } from '../src/modules/marketing/marketing-feature-usage';
import type { MarketingPeriod } from '../src/modules/marketing/marketing-period';

const WEEK: MarketingPeriod = { kind: 'week', from: '2027-02-08', to: '2027-02-14', prev: { from: '2027-02-01', to: '2027-02-07' }, label: '2027-W06' };
const early = new Date('2027-01-01T18:00:00.000Z');

it('las dos lecturas de `ShipmentRequest` filtran `kind = outbound`, `entregado` y `in_person`', async () => {
  const shipmentRequest = {
    aggregate: jest.fn(async () => ({ _min: { deliveredAt: early } })),
    findMany: jest.fn(async () => []),
  };
  const prisma = {
    listPasteDailyCount: { aggregate: jest.fn(async () => ({ _min: { day: null } })) },
    wishlistItem: { aggregate: jest.fn(async () => ({ _min: { createdAt: null } })) },
    sealedRestockSubscription: { aggregate: jest.fn(async () => ({ _min: { createdAt: null } })) },
    shipmentRequest,
  };
  await c10FeatureUsage(prisma as never, WEEK, 'small_cells', '');
  const filter = { kind: 'outbound', status: 'entregado', labelSource: 'in_person' };
  expect(shipmentRequest.aggregate).toHaveBeenCalledWith(expect.objectContaining({ where: filter }));
  expect(shipmentRequest.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ...filter, deliveredAt: expect.any(Object) } }));
});
