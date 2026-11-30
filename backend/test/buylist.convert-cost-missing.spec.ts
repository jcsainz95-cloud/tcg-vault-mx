import { BuylistService } from '../src/modules/buylist/buylist.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { UsersService } from '../src/modules/users/users.service';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { ConfigService } from '@nestjs/config';

const pii = new PiiCryptoService(new ConfigService({}));

/**
 * §PISO-COSTO F0b · CB-2 (API_CONTRACT_MOTOR_PRECIO): convertir a inventario una línea de buylist SIN precio pactado/aprobado/cotizado
 * ⇒ 422 `BUYLIST_COST_MISSING`; 0 piezas creadas (ni con costo 0), sin folio, la línea no se toca. Antes `?? 0` creaba una pieza de costo 0.
 * `convertToInventory` es la ÚNICA ruta de conversión buylist → inventario (`rg "acquisitionType: 'buylist'" src` ⇒ 1 sitio).
 */
describe('BuylistService.convertToInventory — CB-2 costo faltante', () => {
  function build(itemOverrides: Record<string, unknown>) {
    const prisma: any = {
      sellRequestItem: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sri-1',
          cardId: 'c1',
          productType: 'raw',
          rawCondition: 'NM',
          approvedPriceCents: null,
          quotedPriceCents: null,
          offeredPriceCents: null,
          inventoryItemId: null,
          itemStatus: 'aprobada',
          card: {},
          ...itemOverrides,
        }),
        update: jest.fn(),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      nextFolio: jest.fn(async () => 'INV-000001'),
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      inventoryItem: {
        create: jest.fn(async ({ data }: any) => ({ id: 'inv-1', folio: data.folio })),
        findFirst: jest.fn(async () => ({ id: 'inv-1' })),
      },
      inventoryMovement: { create: jest.fn() },
    };
    const svc = new BuylistService(
      prisma as PrismaService,
      {} as PricingService,
      { getRaw: jest.fn(async () => false) } as unknown as SettingsService,
      {} as UsersService,
      pii,
    );
    return { svc, prisma };
  }

  it('sin ningún precio ⇒ 422 BUYLIST_COST_MISSING; 0 piezas, 0 folios, 0 escrituras a la línea', async () => {
    const { svc, prisma } = build({});
    await expect(svc.convertToInventory('sri-1', 'actor')).rejects.toMatchObject({ code: 'BUYLIST_COST_MISSING', status: 422 });
    expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
    expect(prisma.nextFolio).not.toHaveBeenCalled();
    expect(prisma.sellRequestItem.update).not.toHaveBeenCalled();
    expect(prisma.sellRequestItem.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ['aprobado', { approvedPriceCents: 7000 }, 7000],
    ['cotizado', { quotedPriceCents: 6500 }, 6500],
    ['ofertado (fuente única del ciclo)', { offeredPriceCents: 9000, offerDecision: 'buy' }, 9000],
  ])('con precio %s ⇒ convierte con ESE costo y lo marca confirmado', async (_n, over, cost) => {
    const { svc, prisma } = build(over);
    const res = await svc.convertToInventory('sri-1', 'actor');
    expect(res.inventoryItemId).toBe('inv-1');
    const data = (prisma.inventoryItem.create as jest.Mock).mock.calls[0][0].data;
    expect(data.acquisitionCostCents).toBe(cost);
    expect(data.costExplicit).toBe(true);
  });

  it('un 0 PACTADO de verdad (número, no hueco) sí convierte: es un número, no un `null`', async () => {
    const { svc, prisma } = build({ approvedPriceCents: 0 });
    await svc.convertToInventory('sri-1', 'actor');
    expect((prisma.inventoryItem.create as jest.Mock).mock.calls[0][0].data.acquisitionCostCents).toBe(0);
  });

  it('el replay de una línea YA convertida no dispara el 422 (idempotencia intacta)', async () => {
    const { svc } = build({ inventoryItemId: 'inv-9' });
    await expect(svc.convertToInventory('sri-1', 'actor')).resolves.toMatchObject({ alreadyConverted: true });
  });
});
