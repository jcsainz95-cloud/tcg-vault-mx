import { InventoryService } from '../src/modules/inventory/inventory.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { CreateItemDto } from '../src/modules/inventory/dto/inventory.dto';
import { DEFAULT_PRICING_CURVE } from '../src/common/pricing-curve';
import { ivaDialsStub } from './helpers/iva-dials';

/**
 * v1.1 — Sellado como línea de venta (ARCHITECTURE §3.6, API_CONTRACT §M1):
 *  - precio manual MXN obligatorio para PUBLICAR; sin él queda "precio pendiente".
 *  - sin condición/grade/rareza (sealed con rawCondition → 422 VALIDATION_ERROR).
 */

function buildPricing() {
  return {
    loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
    // v2.1.1 (§4.36.5b): el seam de VENTA devuelve una DECISIÓN (monto + veredicto). El mock usa
    // el CUERPO REAL (`PricingService.prototype`): es puro y no toca `this`, así que el test no
    // puede divergir de producción ni reimplementar la matemática.
    saleRetentionFor: jest.fn(async () => new Map()), // §PISO-COSTO F0: la entrada del cuerpo único lee la retención del candado
    decideSalePrice: jest.fn(PricingService.prototype.decideSalePrice),
    gradeKeyFor: jest.fn().mockReturnValue('sealed'),
    tryGradeKeyFor: jest.fn().mockReturnValue('sealed'),
    // v2.0 (§4.36.5c): el MISMO seam escala Y cierra la cola.
    settlePendingForVariant: jest.fn(async () => undefined),
    escalatePending: jest.fn().mockResolvedValue(undefined),
    getReference: jest.fn(),
  } as unknown as PricingService;
}
const settings = { ...ivaDialsStub(), getNumber: jest.fn() } as unknown as SettingsService;

function buildPrisma() {
  const created: any[] = [];
  const prisma: any = {
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
    card: {
      findUnique: jest.fn().mockResolvedValue({ id: 'c1', rarity: null }),
      // v2.1.1: `createRequest` carga las cartas EN LOTE (mata el N+1 que hacía un
      // `findUnique` por ítem). Delega en el MISMO `findUnique` del fixture (`this`).
      findMany: jest.fn(async function (this: any, args: any) {
        const ids: string[] = args?.where?.id?.in ?? [];
        const rows = await Promise.all(ids.map((id) => this.findUnique({ where: { id } })));
        return rows.filter(Boolean);
      }),
    },
    nextFolio: jest.fn().mockResolvedValue('INV-000009'),
    inventoryItem: {
      create: jest.fn(async ({ data }: any) => {
        created.push(data);
        return { id: 'inv-9', folio: data.folio, status: data.status };
      }),
    },
    inventoryMovement: { create: jest.fn() },
    __created: created,
  };
  return prisma;
}

const base: CreateItemDto = {
  cardId: 'c1',
  productType: 'sealed',
  acquisitionType: 'compra',
  acquisitionCostCents: 10000,
} as CreateItemDto;

describe('InventoryService.createItem — sellado', () => {
  it('sellado CON precio manual: persiste listPriceCents y sealedSubtype; no escala pendiente', async () => {
    const prisma = buildPrisma();
    const pricing = buildPricing();
    const svc = new InventoryService(prisma as PrismaService, pricing, settings);
    const res = await svc.createItem(
      { ...base, sealedSubtype: 'etb', listPriceCents: 250000 } as CreateItemDto,
      'admin',
      // v1.83 (§M11-SP.4): el precio de un sellado SIN producto solo lo escribe el dueño.
      'super_admin' as never,
    );
    expect(res.folio).toBe('INV-000009');
    const data = prisma.__created[0];
    expect(data.productType).toBe('sealed');
    expect(data.sealedSubtype).toBe('etb');
    expect(data.listPriceCents).toBe(250000);
    expect(data.rawCondition).toBeNull(); // sin condición
    expect(pricing.escalatePending).not.toHaveBeenCalled();
  });

  it('sellado SIN precio: se crea pero escala a "precio pendiente" (no publicable en Compra)', async () => {
    const prisma = buildPrisma();
    const pricing = buildPricing();
    const svc = new InventoryService(prisma as PrismaService, pricing, settings);
    await svc.createItem({ ...base, sealedSubtype: 'box' } as CreateItemDto, 'admin');
    const data = prisma.__created[0];
    expect(data.listPriceCents).toBeNull();
    // Tier 0: el alta pasa el `finish` resuelto (sealed → siempre `normal`) a la cola por acabado.
    // fix/variant-composition-regression: la escalación del alta unifica su firma con la del publish
    // (misma clave `(cardId, productType, gradeKey, finish, cardProductId, sealedProductId)`). Este
    // sellado es LEGACY sin mapeo (sin tcgplayerProductId ni sealedProductId) → gradeKey cae a `'sealed'`
    // y ambos trailing args van `null` (comportamiento seguro preservado; sin duplicar).
    expect(pricing.escalatePending).toHaveBeenCalledWith(
      'c1',
      'sealed',
      'sealed',
      'inventory',
      undefined,
      'normal',
      null,
      null,
      // Motivo (cola de Venta «SIN MOTIVO»): sin mapeo no hay mercado que leer ⇒ `no_market`, nunca `null`.
      'no_market',
    );
  });

  it('sellado con rawCondition → 422 VALIDATION_ERROR (sellado no lleva condición)', async () => {
    const prisma = buildPrisma();
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    await expect(
      // v1.83: actor dueño ⇒ la regla SP.4 deja pasar el precio y la guarda de forma es la que responde.
      svc.createItem({ ...base, rawCondition: 'NM' as any, listPriceCents: 1000 } as CreateItemDto, 'admin', 'super_admin' as never),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
  });
});
