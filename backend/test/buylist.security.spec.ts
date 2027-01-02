import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { BuylistService } from '../src/modules/buylist/buylist.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
// v1.51.20 · BL-26: la puerta de `createRequest` (celular + dirección + mínimo) en un solo sitio.
import { GATE_ADDRESS_ID, buylistGateMocks } from './helpers/buylist-create-gate';
import { matchesWhere } from './helpers/prisma-where';
import { UsersService } from '../src/modules/users/users.service';
import { usersStubM61 } from './helpers/m61-mock-defaults';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { DEFAULT_PRICING_CURVE } from '../src/common/pricing-curve';
import { aggregateOfApprovedLines } from './helpers/counting-lines-double';
// §FOTO-STOCK §7: el tope por carta se prueba contra Postgres real (`buylist-card-cap.e2e-spec.ts`); aquí el Prisma es un doble sin esas tablas.
jest.mock('../src/modules/buylist/buylist-card-cap', () => ({
  cardCapRoom: jest.fn(async (_db: unknown, ids: string[]) => new Map(ids.map((i) => [i, 1000]))),
}));
// §FOTO-STOCK §8: el límite de abiertas se prueba contra Postgres real (`buylist-open-limit.e2e-spec.ts`); aquí, doble sin tope.
jest.mock('../src/modules/buylist/buylist-open-limit', () => ({
  readMaxOpen: jest.fn(async () => 20),
  countOpenRequests: jest.fn(async () => 0),
}));

const pii = new PiiCryptoService(new ConfigService({}));

/**
 * Pruebas de seguridad de buylist:
 *  - SEC-A1: la regla (monto a pagar) se deriva server-side de la RAREZA real (Card.rarity).
 *  - SEC-A2: el tope mensual se valida atómicamente (read+create en transacción).
 *  - SEC-A3: convert-to-inventory no duplica por carrera (unique + P2002 = ya convertido).
 *  - SEC-M5: pay-spei idempotente + guardia de estado atómica.
 */

const VALID_CLABE = '012345678901234567'; // 18 dígitos

function buildPricing(referenceMxnCents: number | null): PricingService {
  return {
    loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
    // v2.1.1 (§4.36.5b): el seam de VENTA devuelve una DECISIÓN (monto + veredicto). El mock usa
    // el CUERPO REAL (`PricingService.prototype`): es puro y no toca `this`, así que el test no
    // puede divergir de producción ni reimplementar la matemática.
    decideSalePrice: jest.fn(PricingService.prototype.decideSalePrice),
    gradeKeyFor: jest.fn().mockReturnValue('raw:NM'),
    tryGradeKeyFor: jest.fn().mockReturnValue('raw:NM'),
    getReference: jest.fn().mockResolvedValue(
      referenceMxnCents == null
        ? { status: 'pending' }
        : { status: 'priced', referenceMxnCents },
    ),
    // v2.0 (§4.36.5c): el MISMO seam escala Y cierra la cola.
    settlePendingForVariant: jest.fn(async () => undefined),
    escalatePending: jest.fn().mockResolvedValue(undefined),
    // v1.28 (P-18): controles por variante — sin filas M-30 por default (comportamiento previo).
    getVariantOverridesBatch: jest.fn(async () => new Map()),
    getVariantOverride: jest.fn(async () => null),
  } as unknown as PricingService;
}

function buildSettings(capPerMonth: number): SettingsService {
  return {
    getRaw: jest.fn(async (key: string) => {
      if (key === 'buylist_price_rules') {
        return {
          Common: { mode: 'fixed', value: 50 },
          'Reverse Holo': { mode: 'fixed', value: 150 },
        };
      }
      return {};
    }),
    getNumber: jest.fn(async (key: string) => {
      if (key === 'buylist_cap_per_month_cents') return capPerMonth;
      if (key === 'buylist_cap_per_request_cents') return 100_000_000;
      if (key === 'ine_threshold_cents') return 100_000_000;
      if (key === 'buylist_price_fallback_pct') return 40;
      return 0;
    }),
  } as unknown as SettingsService;
}

describe('BuylistService.createRequest — SEC-A1 regla derivada del servidor', () => {
  it('ignora cualquier category del DTO y deriva la regla de la rareza real (no infla el pago)', async () => {
    const prisma: any = {
      // Carta COMÚN con referencia ALTA. Un DTO malicioso intentaría cotizarla como % de la ref.
      card: {
        findUnique: jest.fn().mockResolvedValue({ id: 'card-common', rarity: 'Common' }),
        // v2.1.1: `createRequest` carga las cartas EN LOTE (mata el N+1 que hacía un
        // `findUnique` por ítem). Delega en el MISMO `findUnique` del fixture (`this`).
        findMany: jest.fn(async function (this: any, args: any) {
          const ids: string[] = args?.where?.id?.in ?? [];
          const rows = await Promise.all(ids.map((id) => this.findUnique({ where: { id } })));
          return rows.filter(Boolean);
        }),
      },
      // v1.51.20 · BL-26: vendedor con celular y dirección propia (la puerta se prueba por HTTP).
      ...buylistGateMocks('user-1'),
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
      sellRequest: {
        findMany: jest.fn(async () => []), // M-46 §4.39c: acumulado mensual = findMany+reduce (COALESCE de 2 columnas)
        create: jest.fn(async ({ data }: any) => ({
          id: 'sr-1',
          status: data.status,
          quotedTotalCents: data.quotedTotalCents,
          items: data.items.create.map((it: any, i: number) => ({
            id: `it-${i}`,
            cardId: it.cardId,
            card: { id: it.cardId, name: 'Pidgey', number: '16' },
            productType: it.productType,
            rawCondition: it.rawCondition ?? null,
            rarity: it.rarity,
            priceBasis: it.priceBasis,
            quotedPriceCents: it.quotedPriceCents,
            approvedPriceCents: null,
            itemStatus: it.itemStatus,
            inventoryItemId: null,
          })),
        })),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const svc = new BuylistService(
      prisma as PrismaService,
      buildPricing(1_000_000), // referencia alta: un % daría 400,000c
      buildSettings(100_000_000),
      (usersStubM61() as unknown as UsersService),
      pii,
    );

    const res = await svc.createRequest(
      'user-1',
      // El cliente ya NO envía category; aunque colara un campo extra, el backend lo ignora.
      [{ cardId: 'card-common', productType: 'raw' as any, rawCondition: 'NM' as any }],
      VALID_CLABE,
      undefined,
      GATE_ADDRESS_ID,
    );

    // v2.0 (P-48): el monto se deriva del MERCADO REAL de la variante (SEC-A1), no de nada del DTO.
    // La rareza viaja como dato de display y NO cambia el monto (criterio 84).
    expect(res.items[0].rarity).toBe('Common');
    expect(res.items[0].priceBasis).toBe('market');
    expect(res.items[0].quotedPriceCents).toBe(res.quotedTotalCents);
  });
});

describe('BuylistService.createRequest — SEC-A2 tope mensual atómico (TOCTOU)', () => {
  it('lee el acumulado y crea DENTRO de una transacción serializable', async () => {
    let txOpts: any;
    const prisma: any = {
      card: {
        findUnique: jest.fn().mockResolvedValue({ id: 'c', rarity: 'Common' }),
        // v2.1.1: `createRequest` carga las cartas EN LOTE (mata el N+1 que hacía un
        // `findUnique` por ítem). Delega en el MISMO `findUnique` del fixture (`this`).
        findMany: jest.fn(async function (this: any, args: any) {
          const ids: string[] = args?.where?.id?.in ?? [];
          const rows = await Promise.all(ids.map((id) => this.findUnique({ where: { id } })));
          return rows.filter(Boolean);
        }),
      },
      // v1.51.20 · BL-26: vendedor con celular y dirección propia (la puerta se prueba por HTTP).
      ...buylistGateMocks('u'),
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
      sellRequest: {
        findMany: jest.fn(async () => []), // M-46 §4.39c: acumulado mensual = findMany+reduce (COALESCE de 2 columnas)
        create: jest.fn(async ({ data }: any) => ({ id: 'sr', status: data.status, quotedTotalCents: data.quotedTotalCents, items: [] })),
      },
      $transaction: jest.fn(async (cb: any, opts: any) => {
        txOpts = opts;
        return cb(prisma);
      }),
    };
    // v2.0 (P-48): sin mercado la línea queda `precio_pendiente` y dispara el gate de INE (Fase 0.3),
    // ruido ajeno a lo que este caso verifica (aislamiento serializable). Se le da mercado.
    const svc = new BuylistService(prisma as PrismaService, buildPricing(1000), buildSettings(100_000_000), (usersStubM61() as unknown as UsersService), pii);
    await svc.createRequest('u', [{ cardId: 'c', productType: 'raw' as any }], VALID_CLABE, undefined, GATE_ADDRESS_ID);

    expect(txOpts?.isolationLevel).toBe(Prisma.TransactionIsolationLevel.Serializable);
    // El aggregate del acumulado se ejecuta con el cliente transaccional (dentro de $transaction).
    expect(prisma.sellRequest.findMany).toHaveBeenCalled();
  });

  it('dos solicitudes concurrentes cerca del tope: solo una se crea (no excede el tope)', async () => {
    // Estado compartido = "fila única" del acumulado mensual serializado por la BD.
    const shared = { createdTotalCents: 0 };
    function build() {
      const prisma: any = {
        card: {
          findUnique: jest.fn().mockResolvedValue({ id: 'c', rarity: 'Common' }),
          // v2.1.1: `createRequest` carga las cartas EN LOTE (mata el N+1 que hacía un
          // `findUnique` por ítem). Delega en el MISMO `findUnique` del fixture (`this`).
          findMany: jest.fn(async function (this: any, args: any) {
            const ids: string[] = args?.where?.id?.in ?? [];
            const rows = await Promise.all(ids.map((id) => this.findUnique({ where: { id } })));
            return rows.filter(Boolean);
          }),
        },
        // v1.51.20 · BL-26: vendedor con celular y dirección propia.
        ...buylistGateMocks('u'),
        kycProfile: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
        sellRequest: {
          // M-46 §4.39c: el acumulado se reduce en memoria; una fila con el total acumulado equivale
          // al `_sum` previo. `offerGrossCents: null` = sin oferta emitida ⇒ manda `quotedTotalCents`.
          findMany: jest.fn(async () => [
            { offerGrossCents: null, quotedTotalCents: shared.createdTotalCents },
          ]),
          create: jest.fn(async ({ data }: any) => {
            shared.createdTotalCents += data.quotedTotalCents;
            return { id: 'sr', status: data.status, quotedTotalCents: data.quotedTotalCents, items: [] };
          }),
        },
        $transaction: jest.fn(async (cb: any) => cb(prisma)),
      };
      // v2.0 (P-48): mercado $10 ⇒ curva de compra 30 % = 300c por solicitud. Tope mensual = 500c ⇒
      // la segunda (300+300=600) excede. (Antes: regla fija de bulk 50c con tope 80c.)
      return new BuylistService(prisma as PrismaService, buildPricing(1000), buildSettings(500), (usersStubM61() as unknown as UsersService), pii);
    }

    const item = [{ cardId: 'c', productType: 'raw' as any }];
    // Serializable ⇒ efectivamente secuencial: la primera pasa, la segunda ve el acumulado.
    await build().createRequest('u', item, VALID_CLABE, undefined, GATE_ADDRESS_ID);
    await expect(
      build().createRequest('u', item, VALID_CLABE, undefined, GATE_ADDRESS_ID),
    ).rejects.toMatchObject({
      code: 'BUYLIST_LIMIT_EXCEEDED',
    });
    expect(shared.createdTotalCents).toBe(300); // solo UNA solicitud creada
  });
});

describe('BuylistService.convertToInventory — SEC-A3 doble conversión', () => {
  it('dos conversiones concurrentes → un solo InventoryItem (P2002 = ya convertido)', async () => {
    const shared: { createdId: string | null } = { createdId: null };
    const prisma: any = {
      // v2.1.6 (AML-1, §4.36.6a): `paySpei` re-verifica el tope MENSUAL contra el dinero que SALE.
      // Sin KYC override y sin pagos previos del mes, el control es no-op y el pago procede.
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      sellRequestItem: {
        // Ambas lecturas ven inventoryItemId=null (carrera antes de commit).
        findUnique: jest.fn().mockResolvedValue({
          id: 'sri-1',
          cardId: 'c1',
          productType: 'raw',
          rawCondition: 'NM',
          approvedPriceCents: 5000,
          quotedPriceCents: 5000,
          inventoryItemId: null,
          itemStatus: 'aprobada',
          card: {},
        }),
        update: jest.fn(),
        // v1.82.1 · §PNL.10.3: la escritura de la carta es `updateMany` con CAS (`aprobada` ∧ sin pieza).
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      nextFolio: jest.fn(async () => 'INV-000001'),
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
      inventoryItem: {
        create: jest.fn(async ({ data }: any) => {
          if (shared.createdId) {
            throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
              code: 'P2002',
              clientVersion: '5.22.0',
            } as any);
          }
          shared.createdId = 'inv-1';
          return { id: 'inv-1', folio: data.folio };
        }),
        findFirst: jest.fn(async () => ({ id: shared.createdId })),
      },
      inventoryMovement: { create: jest.fn() },
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, { getNumber: jest.fn(async () => 100_000_000), getRaw: jest.fn(async () => false) } as unknown as SettingsService, (usersStubM61() as unknown as UsersService), pii);

    const res1 = await svc.convertToInventory('sri-1', 'actor');
    const res2 = await svc.convertToInventory('sri-1', 'actor');

    expect(res1).toEqual({
      inventoryItemId: 'inv-1',
      folio: 'INV-000001',
      alreadyConverted: false,
      pendingPublish: { missing: ['price'] },
    });
    expect(res2).toEqual({
      inventoryItemId: 'inv-1',
      alreadyConverted: true,
      pendingPublish: { missing: ['price'] },
    });
    expect(prisma.inventoryItem.create).toHaveBeenCalledTimes(2);
    // Solo se materializó UN InventoryItem.
    expect(shared.createdId).toBe('inv-1');
  });
});

describe('BuylistService.paySpei — SEC-M5 idempotencia + guardia de estado', () => {
  it('si ya está pagada, no hace un segundo asiento (idempotente)', async () => {
    const prisma: any = {
      // v2.1.6 (AML-1, §4.36.6a): `paySpei` re-verifica el tope MENSUAL contra el dinero que SALE.
      // Sin KYC override y sin pagos previos del mes, el control es no-op y el pago procede.
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      sellRequest: {
        findUnique: jest.fn().mockResolvedValue({ id: 'sr', status: 'pagada', receivedAt: new Date(), verifiedAt: new Date(), approvedTotalCents: 50_000 }),
        updateMany: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]), // AML-1: pagos previos del mes (ninguno).
      },
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, { getNumber: jest.fn(async () => 100_000_000), getRaw: jest.fn(async () => false) } as unknown as SettingsService, (usersStubM61() as unknown as UsersService), pii);
    const res = await svc.paySpei('sr', 'SPEI-REF', 'admin');
    expect(res).toMatchObject({ status: 'pagada' });
    expect(prisma.sellRequest.updateMany).not.toHaveBeenCalled();
  });

  it('transición aprobada→pagada por updateMany atómico (count===1) con guardia de estado', async () => {
    // ⚠️ v1.61.1 · B1 — la fila del fake lleva **todas** las columnas que el `where` afirma. Sin
    // ellas, evaluarlo daría `false` por la razón equivocada (una columna ausente no casa con nada).
    const fila = {
      id: 'sr',
      status: 'aprobada',
      receivedAt: new Date(),
      verifiedAt: new Date(),
      payoutMethod: 'spei', // §CREDITO-TIENDA: default de la columna
      approvedTotalCents: 50_000,
      offerGrossCents: null,
      quotedTotalCents: 50_000,
      offerShippingFeeCents: null,
      paidAt: null,
      closedAt: null,
      offerSentAt: null,
      adjustmentSentAt: null,
    };
    const prisma: any = {
      // v2.1.6 (AML-1, §4.36.6a): `paySpei` re-verifica el tope MENSUAL contra el dinero que SALE.
      // Sin KYC override y sin pagos previos del mes, el control es no-op y el pago procede.
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null) },
      sellRequest: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce({ ...fila })
          .mockResolvedValue({ ...fila, status: 'pagada' }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([]), // AML-1: pagos previos del mes (ninguno).
      },
      // v1.28 (P-22): el pago corre en $transaction (conteo de bounty en la misma tx); sin ítems
      // bounty el conteo es no-op.
      sellRequestItem: { findMany: jest.fn().mockResolvedValue([]), aggregate: aggregateOfApprovedLines(() => 50_000) },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, { getNumber: jest.fn(async () => 100_000_000), getRaw: jest.fn(async () => false) } as unknown as SettingsService, (usersStubM61() as unknown as UsersService), pii);
    const res = await svc.paySpei('sr', 'SPEI-REF', 'admin');
    expect(res).toMatchObject({ status: 'pagada' });
    // ⚠️⚠️ v1.61.1 · **B1** — el `where` se afirma EVALUÁNDOLO, no leyendo sus claves planas: se
    // compone de fragmentos y un `toMatchObject` no ve el que se pierde (así vivió V-a ausente una
    // versión entera). `matchesWhere` entiende `AND`, que es como viajan los fragmentos.
    const w = prisma.sellRequest.updateMany.mock.calls[0][0].where;
    expect(matchesWhere(fila, w)).toBe(true);
    expect(matchesWhere({ ...fila, status: 'cotizada' }, w)).toBe(false);
    expect(matchesWhere({ ...fila, status: 'verificacion' }, w)).toBe(true);
    // ⚠️ v1.57 · §M5-P — `receivedAt` es el término que cierra BL-35 eje 2 (se pagó MX$320 reales
    // por una carta nunca recibida). ⚠️ v1.61 · §M5-V — `approvedTotalCents` es V-a.
    expect(matchesWhere({ ...fila, receivedAt: null }, w)).toBe(false);
    expect(matchesWhere({ ...fila, verifiedAt: null }, w)).toBe(false);
  });
});
