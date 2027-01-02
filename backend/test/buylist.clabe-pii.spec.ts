import { ConfigService } from '@nestjs/config';
import { BuylistService } from '../src/modules/buylist/buylist.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { SettingsService } from '../src/modules/settings/settings.service';
// v1.51.20 · BL-26: la puerta de `createRequest` (celular + dirección + mínimo) en un solo sitio.
import { GATE_ADDRESS_ID, buylistGateMocks, withMinimumOff } from './helpers/buylist-create-gate';
import { UsersService } from '../src/modules/users/users.service';
import { usersStubM61 } from './helpers/m61-mock-defaults';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { DEFAULT_PRICING_CURVE } from '../src/common/pricing-curve';
// §FOTO-STOCK §7: el tope por carta se prueba contra Postgres real (`buylist-card-cap.e2e-spec.ts`); aquí el Prisma es un doble sin esas tablas.
jest.mock('../src/modules/buylist/buylist-card-cap', () => ({
  cardCapRoom: jest.fn(async (_db: unknown, ids: string[]) => new Map(ids.map((i) => [i, 1000]))),
}));
// §FOTO-STOCK §8: el límite de abiertas se prueba contra Postgres real (`buylist-open-limit.e2e-spec.ts`); aquí, doble sin tope.
jest.mock('../src/modules/buylist/buylist-open-limit', () => ({
  readMaxOpen: jest.fn(async () => 20),
  countOpenRequests: jest.fn(async () => 0),
}));

/**
 * PII en buylist:
 *  - Match CLABE "a nombre propio" por BLIND INDEX (HMAC), SIN descifrar.
 *  - Snapshot de CLABE persistido CIFRADO (nunca en claro en la columna).
 *  - Reveal on-demand: descifra la CLABE completa (18 dígitos) para pagar SPEI.
 *  - adminGet no expone la CLABE en claro (solo enmascarada).
 */
const CLABE_A = '012345678901234567';
const CLABE_B = '111122223333444455';
// ⭐ Robustez PII (deuda M11, MISMA clase que PR #43 en getUser/getKyc) — un texto cifrado con la
// forma correcta (`v1:iv:tag:ct`, tag de 16 bytes) pero que NINGUNA clave de este proceso autentica:
// emula «clave rotada / clave efímera de un proceso anterior / fila corrupta». `decrypt` LANZA sobre
// esto, y hoy ese throw sube sin capturar hasta el filtro global ⇒ 500 en el DETALLE de la solicitud.
const UNDECRYPTABLE_CLABE =
  'v1:' + Buffer.alloc(12).toString('base64') + ':' + Buffer.alloc(16).toString('base64') + ':' + Buffer.from('garbage').toString('base64');

const pii = new PiiCryptoService(new ConfigService({}));

function pricingPending(): PricingService {
  return {
    loadPricingCurve: jest.fn(async () => DEFAULT_PRICING_CURVE),
    // v2.1.1 (§4.36.5b): el seam de VENTA devuelve una DECISIÓN (monto + veredicto). El mock usa
    // el CUERPO REAL (`PricingService.prototype`): es puro y no toca `this`, así que el test no
    // puede divergir de producción ni reimplementar la matemática.
    decideSalePrice: jest.fn(PricingService.prototype.decideSalePrice),
    gradeKeyFor: jest.fn().mockReturnValue('raw:NM'),
    tryGradeKeyFor: jest.fn().mockReturnValue('raw:NM'),
    // v2.0 (P-48): con la curva, SIN mercado la línea queda `precio_pendiente` (el bin no gana) y eso
    // dispara el gate de INE de Fase 0.3 — ruido ajeno a lo que este spec verifica (CLABE/PII).
    getReference: jest.fn().mockResolvedValue({ status: 'priced', referenceMxnCents: 12500 }),
    // v2.0 (§4.36.5c): el MISMO seam escala Y cierra la cola.
    settlePendingForVariant: jest.fn(async () => undefined),
    escalatePending: jest.fn().mockResolvedValue(undefined),
    // v1.28 (P-18): controles por variante — sin filas M-30 por default (comportamiento previo).
    getVariantOverridesBatch: jest.fn(async () => new Map()),
    getVariantOverride: jest.fn(async () => null),
  } as unknown as PricingService;
}

function settings(): SettingsService {
  return {
    getRaw: jest.fn(async (key: string) =>
      key === 'buylist_price_rules' ? { Common: { mode: 'fixed', value: 50 } } : {},
    ),
    getNumber: jest.fn(
      withMinimumOff(async (key: string) => (key === 'buylist_price_fallback_pct' ? 40 : 100_000_000)),
    ),
  } as unknown as SettingsService;
}

describe('BuylistService — match CLABE por HMAC (sin descifrar)', () => {
  function buildPrisma(kycHmac: string | null) {
    let created: any;
    const prisma: any = {
      // v1.51.20 · BL-26: el vendedor tiene celular y una dirección propia. Este spec prueba la
      // CLABE; la puerta se prueba por HTTP en `test/integration/buylist-cycle.e2e-spec.ts`.
      ...buylistGateMocks('u'),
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
      kycProfile: {
        findUnique: jest.fn().mockResolvedValue(
          kycHmac ? { userId: 'u', clabeHmac: kycHmac, clabeEnc: pii.encrypt(CLABE_A) } : null,
        ),
        upsert: jest.fn(async ({ create, update }: any) => {
          created = create ?? update;
        }),
      },
      sellRequest: {
        findMany: jest.fn(async () => []), // M-46 §4.39c: acumulado mensual = findMany+reduce (COALESCE de 2 columnas)
        create: jest.fn(async ({ data }: any) => ({ id: 'sr', status: data.status, quotedTotalCents: data.quotedTotalCents, clabeSnapshotEnc: data.clabeSnapshotEnc, items: [] })),
      },
      $transaction: jest.fn(async (cb: any) => cb(prisma)),
    };
    return { prisma, getUpsert: () => created };
  }

  it('CLABE propia (mismo HMAC almacenado) → OK y snapshot CIFRADO', async () => {
    const { prisma } = buildPrisma(pii.clabeBlindIndex(CLABE_A));
    const users = usersStubM61();
    const svc = new BuylistService(prisma as PrismaService, pricingPending(), settings(), users as unknown as UsersService, pii);
    const res = await svc.createRequest('u', [{ cardId: 'c', productType: 'raw' as any }], CLABE_A, undefined, GATE_ADDRESS_ID);
    expect(res.status).toBe('cotizada');
    // Snapshot persistido cifrado, no en claro.
    const snap = prisma.sellRequest.create.mock.calls[0][0].data.clabeSnapshotEnc;
    expect(snap).not.toContain(CLABE_A);
    expect(pii.decrypt(snap)).toBe(CLABE_A);
    // 🔒 v1.80.3 (`C-CLABE-1`): la CLABE la escribe `users.setClabe` (bajo candado, con su índice ciego); el `upsert`
    // de aquí ya no la lleva. Misma CLABE ⇒ `setClabe` no escribe nada (lo mide `users.kyc-cycle.spec.ts`).
    expect(prisma.kycProfile.upsert.mock.calls[0][0].create).not.toHaveProperty('clabeEnc');
    expect(users.setClabe).toHaveBeenCalledWith(expect.anything(), 'u', CLABE_A, expect.objectContaining({ id: 'u' }));
  });

  it('CLABE de tercero (HMAC distinto) → CLABE_NOT_OWN_NAME', async () => {
    const { prisma } = buildPrisma(pii.clabeBlindIndex(CLABE_A));
    const svc = new BuylistService(prisma as PrismaService, pricingPending(), settings(), (usersStubM61() as unknown as UsersService), pii);
    await expect(
      svc.createRequest('u', [{ cardId: 'c', productType: 'raw' as any }], CLABE_B, undefined, GATE_ADDRESS_ID),
    ).rejects.toMatchObject({ code: 'CLABE_NOT_OWN_NAME' });
  });

  it('sin KYC previa: primera CLABE se acepta y fija el blind index', async () => {
    const { prisma } = buildPrisma(null);
    const users = usersStubM61();
    const svc = new BuylistService(prisma as PrismaService, pricingPending(), settings(), users as unknown as UsersService, pii);
    const res = await svc.createRequest('u', [{ cardId: 'c', productType: 'raw' as any }], CLABE_A, undefined, GATE_ADDRESS_ID);
    expect(res.status).toBe('cotizada');
    // La primera CLABE por buylist también pasa por el único escritor (PS-46).
    expect(users.setClabe).toHaveBeenCalledWith(expect.anything(), 'u', CLABE_A, expect.objectContaining({ id: 'u' }));
  });
});

describe('BuylistService.revealClabe — reveal on-demand para pagar', () => {
  it('descifra la CLABE COMPLETA del snapshot cifrado', async () => {
    const prisma: any = {
      sellRequest: {
        findUnique: jest.fn().mockResolvedValue({ id: 'sr', userId: 'u', clabeSnapshotEnc: pii.encrypt(CLABE_A) }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      kycProfile: { findUnique: jest.fn() },
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, {} as SettingsService, (usersStubM61() as unknown as UsersService), pii);
    const res = await svc.revealClabe('sr');
    expect(res).toEqual({ sellRequestId: 'sr', clabe: CLABE_A, holderName: 'SIN NOMBRE REGISTRADO' });
  });

  it('si el snapshot falta, cae a la CLABE cifrada de KYC', async () => {
    const prisma: any = {
      sellRequest: {
        findUnique: jest.fn().mockResolvedValue({ id: 'sr', userId: 'u', clabeSnapshotEnc: null }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      kycProfile: { findUnique: jest.fn().mockResolvedValue({ clabeEnc: pii.encrypt(CLABE_B) }) },
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, {} as SettingsService, (usersStubM61() as unknown as UsersService), pii);
    const res = await svc.revealClabe('sr');
    expect(res.clabe).toBe(CLABE_B);
  });

  it('§BUYLIST-FLUJO M-6: holderName nunca es \'\': salta blancos y cae al correo, y al final a la etiqueta fija', async () => {
    const mk = (kyc: unknown, user: { name: string | null; email: string | null }) =>
      new BuylistService(
        {
          sellRequest: { findUnique: jest.fn().mockResolvedValue({ id: 'sr', userId: 'u', clabeSnapshotEnc: pii.encrypt(CLABE_A), user }), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
          kycProfile: { findUnique: jest.fn().mockResolvedValue(kyc) },
        } as unknown as PrismaService,
        {} as PricingService,
        {} as SettingsService,
        usersStubM61() as unknown as UsersService,
        pii,
      );
    expect((await mk({ legalName: '   ' }, { name: ' ', email: 'ash@ficticio.test' }).revealClabe('sr')).holderName).toBe('ash@ficticio.test');
    expect((await mk({ legalName: ' ' }, { name: ' Ash Ketchum ', email: null }).revealClabe('sr')).holderName).toBe('Ash Ketchum');
    expect((await mk(null, { name: '', email: null }).revealClabe('sr')).holderName).toBe('SIN NOMBRE REGISTRADO');
  });

  it('§BUYLIST-FLUJO F1a: holderName = legalName de KYC; sin él, el nombre de la cuenta', async () => {
    const mk = (kyc: any) => {
      const prisma: any = {
        sellRequest: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'sr', userId: 'u', clabeSnapshotEnc: pii.encrypt(CLABE_A), user: { name: 'Misty Waterflower' },
          }),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
        kycProfile: { findUnique: jest.fn().mockResolvedValue(kyc) },
      };
      return new BuylistService(prisma as PrismaService, {} as PricingService, {} as SettingsService, (usersStubM61() as unknown as UsersService), pii);
    };
    expect((await mk({ legalName: 'Misty Ketchum Waterflower' }).revealClabe('sr')).holderName).toBe('Misty Ketchum Waterflower');
    expect((await mk(null).revealClabe('sr')).holderName).toBe('Misty Waterflower');
  });

  it('§BUYLIST-FLUJO F1a: sin CLABE => 422 CLABE_MISSING con remedy (antes 404 NOT_FOUND)', async () => {
    const prisma: any = {
      sellRequest: { findUnique: jest.fn().mockResolvedValue({ id: 'sr', userId: 'u', clabeSnapshotEnc: null }) },
      kycProfile: { findUnique: jest.fn().mockResolvedValue(null) },
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, {} as SettingsService, (usersStubM61() as unknown as UsersService), pii);
    const err: any = await svc.revealClabe('sr').catch((e) => e);
    expect(err.getStatus()).toBe(422);
    expect(err.code).toBe('CLABE_MISSING');
    expect(err.details).toEqual({ remedy: 'ask_seller_clabe' });
  });
});

describe('BuylistService.adminGet — nunca CLABE en claro', () => {
  it('devuelve clabeMasked y omite el snapshot cifrado', async () => {
    const prisma: any = {
      sellRequest: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sr',
          userId: 'u',
          status: 'recibida',
          clabeSnapshotEnc: pii.encrypt(CLABE_A),
          items: [],
        }),
      },
    };
    // v1.51.20 · BL-29: la proyección admin deriva `offerIssueDeadlineAt` y `offerReissueAlert` de
    // DOS diales, así que necesita un `SettingsService` aunque este spec solo mire la CLABE.
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, settings(), (usersStubM61() as unknown as UsersService), pii);
    const res: any = await svc.adminGet('sr');
    expect(res.clabeMasked).toBe('**************4567');
    expect(res.clabeSnapshotEnc).toBeUndefined();
    expect(JSON.stringify(res)).not.toContain(CLABE_A);
    // Camino feliz: el snapshot descifra ⇒ NO gana el flag de degradación.
    expect(res.piiUnavailable).toBeUndefined();
  });

  // ⭐ Robustez PII (deuda M11, MISMA clase que PR #43 en getUser/getKyc, en la vista que aquel commit
  // no tocó): un `clabeSnapshotEnc` INDESCIFRABLE (clave rotada / fila corrupta) NO debe tumbar el
  // detalle con un 500. Debe DEGRADAR SOLO su casilla (`clabeMasked: undefined` + `piiUnavailable: true`,
  // ambos ADITIVOS y solo en el estado degradado) y servir el resto del detalle intacto (200).
  it('snapshot INDESCIFRABLE → degrada la CLABE (clabeMasked undefined + piiUnavailable), NO 500', async () => {
    const prisma: any = {
      sellRequest: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'sr',
          userId: 'u',
          status: 'recibida',
          clabeSnapshotEnc: UNDECRYPTABLE_CLABE,
          items: [],
        }),
      },
    };
    const svc = new BuylistService(prisma as PrismaService, {} as PricingService, settings(), (usersStubM61() as unknown as UsersService), pii);
    // ANTES del arreglo esto RECHAZA (decryptOptional lanza ⇒ 500). Debe RESOLVER degradado.
    const res: any = await svc.adminGet('sr');
    expect(res.clabeMasked).toBeUndefined();
    expect(res.piiUnavailable).toBe(true);
    // El resto del detalle viaja intacto y el ciphertext nunca se filtra.
    expect(res.id).toBe('sr');
    expect(res.status).toBe('recibida');
    expect(res.clabeSnapshotEnc).toBeUndefined();
    expect(JSON.stringify(res)).not.toContain(UNDECRYPTABLE_CLABE);
  });
});
