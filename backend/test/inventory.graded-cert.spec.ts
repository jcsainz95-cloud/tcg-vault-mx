import { InventoryService } from '../src/modules/inventory/inventory.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { CreateItemDto, UpdateItemDto } from '../src/modules/inventory/dto/inventory.dto';
import { DEFAULT_PRICING_CURVE, DEFAULT_SALE_PREMIUM_FLOOR_POLICY } from '../src/common/pricing-curve';
import { ivaDialsStub } from './helpers/iva-dials';

/**
 * v1.2 (M-12) — Gradeadas por certificado (API_CONTRACT §M1, ARCHITECTURE §3.2):
 *  - `certNumber` (nº de certificado PSA/CGC) es REQUERIDO para publicar una gradeada;
 *    sin él, el alta responde 422 VALIDATION_ERROR (no se publica).
 *  - con certNumber se persiste; y no se guardan campos de foto (v1.2 M-13, sin fotos propias).
 */

function buildPricing() {
  return {
    loadSalePremiumFloorPolicy: jest.fn(async () => DEFAULT_SALE_PREMIUM_FLOOR_POLICY),
    loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
    // v2.1.1 (§4.36.5b): el seam de VENTA devuelve una DECISIÓN (monto + veredicto). El mock usa
    // el CUERPO REAL (`PricingService.prototype`): es puro y no toca `this`, así que el test no
    // puede divergir de producción ni reimplementar la matemática.
    saleRetentionFor: jest.fn(async () => new Map()), // §PISO-COSTO F0: la entrada del cuerpo único lee la retención del candado
    decideSalePrice: jest.fn(PricingService.prototype.decideSalePrice),
    gradeKeyFor: jest.fn().mockReturnValue('graded:PSA:10'),
    tryGradeKeyFor: jest.fn().mockReturnValue('graded:PSA:10'),
    // v2.0 (§4.36.5c): el MISMO seam escala Y cierra la cola.
    settlePendingForVariant: jest.fn(async () => undefined),
    escalatePending: jest.fn().mockResolvedValue(undefined),
    getReference: jest.fn(),
    // v1.51 (fase 8): el PATCH que publica corre AHORA el pipeline completo, que iza el contexto
    // de precio en lote igual que los caminos de lote.
    loadSealedSpreads: jest.fn(async () => ({
      spreadPctBySubtype: {},
      fallbackPct: 0,
      sourceOn: false,
    })),
    getReferencesBatch: jest.fn(async () => new Map()),
    getVariantOverridesBatch: jest.fn(async () => new Map()),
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
    nextFolio: jest.fn().mockResolvedValue('INV-000010'),
    inventoryItem: {
      create: jest.fn(async ({ data }: any) => {
        created.push(data);
        return { id: 'inv-10', folio: data.folio, status: data.status };
      }),
    },
    inventoryMovement: { create: jest.fn() },
    __created: created,
  };
  return prisma;
}

const base: CreateItemDto = {
  cardId: 'c1',
  productType: 'graded',
  gradingCompany: 'PSA' as any,
  gradeValue: '10',
  acquisitionType: 'compra',
  acquisitionCostCents: 10000,
} as CreateItemDto;

describe('InventoryService.createItem — gradeada (certNumber)', () => {
  it('gradeada SIN certNumber → 422 VALIDATION_ERROR (no se publica)', async () => {
    const prisma = buildPrisma();
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    await expect(
      svc.createItem({ ...base, listPriceCents: 500000 } as CreateItemDto, 'admin'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.inventoryItem.create).not.toHaveBeenCalled();
  });

  it('gradeada con certNumber vacío → 422 VALIDATION_ERROR', async () => {
    const prisma = buildPrisma();
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    await expect(
      svc.createItem({ ...base, certNumber: '   ' } as CreateItemDto, 'admin'),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('gradeada CON certNumber: persiste certNumber y no guarda campos de foto', async () => {
    const prisma = buildPrisma();
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    const res = await svc.createItem(
      { ...base, certNumber: 'PSA-12345678', listPriceCents: 500000 } as CreateItemDto,
      'admin',
    );
    expect(res.folio).toBe('INV-000010');
    const data = prisma.__created[0];
    expect(data.certNumber).toBe('PSA-12345678');
    expect(data.gradingCompany).toBe('PSA');
    expect(data.gradeValue).toBe('10');
    expect(data.rawCondition).toBeNull();
    expect(data).not.toHaveProperty('frontPhotoKey');
    expect(data).not.toHaveProperty('backPhotoKey');
    expect(data).not.toHaveProperty('extraPhotoKeys');
  });
});

/**
 * v1.2 (M-12) — la invariante "gradeada publicada exige certNumber" también rige en el UPDATE.
 * El PATCH no puede publicar (status:listed) ni mantener publicada una gradeada sin certNumber,
 * ni quitar el cert de una gradeada listada. Estado RESULTANTE del PATCH → 422 VALIDATION_ERROR.
 */
function buildUpdatePrisma(item: any) {
  const prisma: any = {
    $transaction: jest.fn(async (fn: any) => fn(prisma)),
    inventoryItem: {
      findUnique: jest.fn().mockResolvedValue(item),
      update: jest.fn(async ({ data }: any) => ({ ...item, ...data })),
      // ⚠️ v1.51 (fase 8, §4.39m.4): publicar por el PATCH pasa AHORA por `claimListed`, que es un
      // `updateMany` con la allowlist de status en el `where` (anti-double-sell). El doble tiene que
      // reflejarlo: un `update` plano ya no es el camino de publicación.
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    // ⭐ v1.80.8.7 (`M1-SFP` punto 1): el PATCH publicante escribe su bitácora `inventory.item_updated` dentro
    // de la tx de `claimListed`; el doble tiene que poder recibirla (la forma la fija
    // `inventory.sealed-final-price.spec.ts`).
    auditLog: { create: jest.fn(async ({ data }: any) => data) },
  };
  return prisma;
}

describe('InventoryService.updateItem — gradeada (certNumber)', () => {
  // ⚠️ v1.51 (fase 8) — el fixture gana `ownerType` y `listPriceCents`. **No es maquillaje para que
  // pase el test:** el PATCH que publica corre ahora el pipeline completo, y ese pipeline exige
  // inventario de PLATAFORMA y **precio resoluble**. Una pieza sin ninguna de las dos ya no se
  // publica por esta puerta — que es exactamente el bypass que se cerró. El `listPriceCents` es el
  // override manual por pieza de M1, que D10 **no retira**.
  // ⚠️ v1.53 (§4.40.5, MONEY) — el fixture gana además la IDENTIDAD DEL SLAB. Tampoco es maquillaje:
  // `assertPublishableGuards` exige ahora `gradingCompany` + `gradeValue` para publicar una gradeada,
  // por el mismo motivo que el cert — sin ellos no hay clave de precio y la pieza se publicaría al
  // precio de un `graded:PSA:10`. Una gradeada REAL a la venta los tiene los dos; el caso sin ellos
  // tiene su propio test justo debajo.
  const gradedInStock = {
    id: 'inv-10',
    cardId: 'c1',
    card: { id: 'c1', rarity: null, rarityCanonical: null },
    productType: 'graded',
    finish: 'normal',
    ownerType: 'platform',
    status: 'in_stock',
    certNumber: null,
    gradingCompany: 'PSA',
    gradeValue: '10',
    listPriceCents: 500000,
    sealedProductId: null,
    locationId: 'loc-1',
  };

  it('⚠️ v1.53 — PATCH que publica una gradeada SIN identidad de slab → 422 VALIDATION_ERROR', async () => {
    // La composición de dos cambios de esta fusión: el PATCH corre el pipeline completo (v1.51 fase
    // 8) y el pipeline exige empresa+grado (v1.53 §4.40.5). Antes, una pieza nacida en
    // `convertToInventory` (§9 D-BG-3) podía llegar a `listed` por esta puerta y se publicaba al
    // precio del grado más caro. La reparación es capturar empresa+grado por este mismo PATCH.
    const prisma = buildUpdatePrisma({
      ...gradedInStock,
      certNumber: 'PSA-12345678',
      gradingCompany: null,
      gradeValue: null,
    });
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    await expect(
      svc.updateItem('inv-10', { status: 'listed' } as UpdateItemDto),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.inventoryItem.updateMany).not.toHaveBeenCalled();
  });

  it('PATCH que publica una gradeada SIN certNumber → 422 VALIDATION_ERROR', async () => {
    const prisma = buildUpdatePrisma(gradedInStock);
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    await expect(
      svc.updateItem('inv-10', { status: 'listed' } as UpdateItemDto),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
  });

  it('PATCH que QUITA el certNumber de una gradeada publicada → 422 VALIDATION_ERROR', async () => {
    const prisma = buildUpdatePrisma({
      ...gradedInStock,
      status: 'listed',
      certNumber: 'PSA-12345678',
    });
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    await expect(
      svc.updateItem('inv-10', { certNumber: '   ' } as UpdateItemDto),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
  });

  it('PATCH que publica una gradeada CON certNumber → OK', async () => {
    const prisma = buildUpdatePrisma({ ...gradedInStock, certNumber: 'PSA-12345678' });
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    const res: any = await svc.updateItem('inv-10', { status: 'listed' } as UpdateItemDto);
    expect(res.status).toBe('listed');
    // La transición la hace `claimListed` (updateMany atómico), no el `update` plano de antes.
    expect(prisma.inventoryItem.updateMany).toHaveBeenCalled();
  });

  it('PATCH que publica una gradeada aportando el certNumber en el mismo dto → OK', async () => {
    const prisma = buildUpdatePrisma(gradedInStock);
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    const res: any = await svc.updateItem('inv-10', {
      status: 'listed',
      certNumber: 'PSA-99999999',
    } as UpdateItemDto);
    expect(res.status).toBe('listed');
    // El certNumber del MISMO dto se persiste EN LA MISMA escritura condicionada que publica (INV-SP-8,
    // todo o nada; M-1 de QA sobre `b8a3e4ce`): ⛔ ningún `update` por `id` previo al CAS.
    expect(prisma.inventoryItem.update).not.toHaveBeenCalled();
    expect(prisma.inventoryItem.updateMany).toHaveBeenCalledTimes(1);
    // ⭐ v1.80.8.7 (`M1-SFP` punto 1) — forma nueva del CAS publicante del `PATCH`: condiciona ADEMÁS al
    // `listPriceCents` LEÍDO (el «antes» de su bitácora es exacto o `409`). 💰 v1.80.8.8 (SFP-10): y el `status`
    // LEÍDO exacto, no el conjunto `{in_stock, listed}`.
    expect(prisma.inventoryItem.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'inv-10',
        ownerType: 'platform',
        status: gradedInStock.status,
        listPriceCents: gradedInStock.listPriceCents,
      },
      data: { certNumber: 'PSA-99999999', status: 'listed' },
    });
  });

  it('PATCH a una gradeada NO publicada (in_stock) sin cert → OK (la invariante solo aplica al publicar)', async () => {
    const prisma = buildUpdatePrisma(gradedInStock);
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    const res: any = await svc.updateItem('inv-10', { gradeValue: '9' } as UpdateItemDto);
    expect(res.gradeValue).toBe('9');
    expect(prisma.inventoryItem.update).toHaveBeenCalled();
  });

  it('PATCH a una raw publicada sin cert → OK (la invariante solo aplica a gradeadas)', async () => {
    const prisma = buildUpdatePrisma({
      id: 'inv-20',
      cardId: 'c1',
      card: { id: 'c1', rarity: null, rarityCanonical: null },
      productType: 'raw',
      finish: 'normal',
      ownerType: 'platform',
      status: 'in_stock',
      certNumber: null,
      listPriceCents: 500000,
      sealedProductId: null,
      locationId: 'loc-1',
    });
    const svc = new InventoryService(prisma as PrismaService, buildPricing(), settings);
    const res: any = await svc.updateItem('inv-20', { status: 'listed' } as UpdateItemDto);
    expect(res.status).toBe('listed');
    expect(prisma.inventoryItem.updateMany).toHaveBeenCalled();
  });
});
