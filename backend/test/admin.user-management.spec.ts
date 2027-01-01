import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { AdminService } from '../src/modules/admin/admin.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { PasswordAttemptsService } from '../src/modules/auth/password-attempts.service';

/**
 * v1.3.1 (M6, API_CONTRACT §M6 / ARCHITECTURE §4.7bis) — gestión de usuarios por admin:
 *  - reset de contraseña sin correo: temp segura hasheada con argon2, revoca sesiones
 *    (tokenVersion++), fuerza cambio, NUNCA loguea/persiste la contraseña en claro.
 *  - borrado híbrido: HARD sin historial económico, SOFT con historial (anonimiza PII),
 *    409 al auto-borrarse, idempotente sobre cuentas ya soft-deleted.
 */
const pii = new PiiCryptoService(new ConfigService({}));

// 🔒 v1.80.7 (`C-CLABE-1`): el borrado suave anonimiza la CLABE por `UsersService.eraseClabe`; el doble registra la llamada.
const users = { eraseClabe: jest.fn(async (..._a: unknown[]) => undefined) };

function svc(prisma: any, uploads: any = { deleteObject: jest.fn() }, attempts?: PasswordAttemptsService) {
  // v1.117.2 (§CTA.13): el reset del admin escribe dentro de `withAccountGate`; el doble hace de su propia `tx` (salvo que la
  // prueba traiga la suya).
  prisma.$executeRaw = prisma.$executeRaw ?? jest.fn(async () => 0);
  prisma.$transaction = prisma.$transaction ?? jest.fn(async (cb: any) => cb(prisma));
  const s = new AdminService(prisma as PrismaService, {} as PricingService, pii, uploads, undefined, attempts);
  (s as unknown as { users: typeof users }).users = users;
  return s;
}

/**
 * SEC-C7-OPT (2026-09-29): `PasswordAttemptsService` ya NO es `@Optional()` en DI. Aquí se construye
 * a mano, así que se pasa un doble explícito (el comportamiento real del candado lo prueba
 * `auth.c7-policy.spec` C7-8(b) con el servicio de verdad, y el cableado `app.module.spec`).
 */
function attemptsStub() {
  return { clearForUser: jest.fn(async () => undefined) } as unknown as PasswordAttemptsService & {
    clearForUser: jest.Mock;
  };
}

describe('AdminService.resetPassword', () => {
  it('sin PasswordAttemptsService cableado ⇒ falla en seco ANTES de leer o escribir (no hay reset a medias)', async () => {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', status: 'active' }), update: jest.fn() },
    };
    await expect(svc(prisma).resetPassword('u1')).rejects.toThrow(/PasswordAttemptsService is not wired/);
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('genera temp, la hashea con argon2, revoca sesiones, fuerza cambio (sin exponer claro) y levanta el candado', async () => {
    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ id: 'u1', status: 'active', email: 'u1@test' }),
        update: jest.fn(async () => ({})),
      },
    };
    const attempts = attemptsStub();
    const res = await svc(prisma, undefined, attempts).resetPassword('u1');
    // C7 (§M6): el reset por admin levanta el candado de la cuenta, DESPUÉS de persistir el hash.
    expect(attempts.clearForUser).toHaveBeenCalledTimes(1);
    expect(attempts.clearForUser).toHaveBeenCalledWith(expect.objectContaining({ id: 'u1', email: 'u1@test' }));
    expect(attempts.clearForUser.mock.invocationCallOrder[0]).toBeGreaterThan(prisma.user.update.mock.invocationCallOrder[0]);

    expect(res.userId).toBe('u1');
    expect(res.mustChangePassword).toBe(true);
    expect(typeof res.tempPassword).toBe('string');
    expect(res.tempPassword.length).toBeGreaterThanOrEqual(16);

    const data = prisma.user.update.mock.calls[0][0].data;
    // Persiste el HASH, nunca la contraseña en claro.
    expect(data.passwordHash).toMatch(/^\$argon2/);
    expect(data.passwordHash).not.toBe(res.tempPassword);
    // El hash corresponde a la temp devuelta (verificable con argon2).
    await expect(argon2.verify(data.passwordHash, res.tempPassword)).resolves.toBe(true);
    // Revoca sesiones vivas + fuerza cambio.
    expect(data.tokenVersion).toEqual({ increment: 1 });
    expect(data.mustChangePassword).toBe(true);
  });

  it('cuenta ya soft-deleted → 422 USER_DELETED', async () => {
    const prisma: any = {
      user: { findUnique: jest.fn().mockResolvedValue({ id: 'u1', status: 'deleted' }), update: jest.fn() },
    };
    const attempts = attemptsStub();
    await expect(svc(prisma, undefined, attempts).resetPassword('u1')).rejects.toMatchObject({ code: 'USER_DELETED' });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(attempts.clearForUser).not.toHaveBeenCalled();
  });

  it('usuario inexistente → NOT_FOUND', async () => {
    const prisma: any = { user: { findUnique: jest.fn().mockResolvedValue(null), update: jest.fn() } };
    const attempts = attemptsStub();
    await expect(svc(prisma, undefined, attempts).resetPassword('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(attempts.clearForUser).not.toHaveBeenCalled();
  });
});

describe('AdminService.deleteUser — híbrido hard/soft', () => {
  function prismaWith(opts: {
    user: any;
    counts?: Partial<Record<'order' | 'sellRequest' | 'shipmentRequest' | 'dispute' | 'inventoryItem', number>>;
  }) {
    const c = opts.counts ?? {};
    const tx = {
      kycProfile: { update: jest.fn(async () => ({})) },
      billingProfile: { deleteMany: jest.fn(async () => ({})) },
      address: { deleteMany: jest.fn(async () => ({})) },
      portfolioSnapshot: { deleteMany: jest.fn(async () => ({})) },
      // ⭐ v1.80.12.2 (SKX-SEC-1): los valores de las correcciones de dirección de sus envíos.
      shipmentAddressRevision: { deleteMany: jest.fn(async () => ({})) },
      // rev BSD-1 (BSD-B27): el borrado suave vacía el domicilio de las guías de ENTRADA del vendedor (`scrubInboundShipmentPii`).
      shipmentRequest: { updateMany: jest.fn(async () => ({ count: 0 })) },
      // SC-2: la baja relee dentro de la tx las solicitudes en crédito por pagar.
      sellRequest: { count: jest.fn(async () => 0) },
      // rev v1.87⟨wishlist⟩ (§WSH.5, 817; D-WSH-5): la lista de deseos, sus correos y las suscripciones «avísame».
      wishlistItem: { deleteMany: jest.fn(async () => ({ count: 0 })) },
      wishlistMail: { deleteMany: jest.fn(async () => ({ count: 0 })) },
      // §FICHA-CLIENTE §1b: el texto de las notas internas se vacía al anonimizar.
      customerNote: { updateMany: jest.fn(async () => ({ count: 0 })) },
      sealedRestockSubscription: { deleteMany: jest.fn(async () => ({ count: 0 })) },
      user: { update: jest.fn(async () => ({})) },
    };
    const prisma: any = {
      user: {
        findUnique: jest.fn().mockResolvedValue(opts.user),
        delete: jest.fn(async () => ({})),
        update: jest.fn(async () => ({})),
      },
      order: { count: jest.fn(async () => c.order ?? 0) },
      sellRequest: { count: jest.fn(async () => c.sellRequest ?? 0) },
      shipmentRequest: { count: jest.fn(async () => c.shipmentRequest ?? 0) },
      dispute: { count: jest.fn(async () => c.dispute ?? 0) },
      inventoryItem: { count: jest.fn(async () => c.inventoryItem ?? 0) },
      // rev v1.87⟨wishlist⟩ (D-WSH-5): el borrado DURO también quita las suscripciones «avísame» (SetNull conservaba el correo).
      sealedRestockSubscription: { deleteMany: jest.fn(async () => ({ count: 0 })) },
      $transaction: jest.fn(async (cb: any) => cb(tx)),
    };
    return { prisma, tx };
  }

  it('409 CANNOT_DELETE_SELF si el actor se borra a sí mismo', async () => {
    const { prisma } = prismaWith({ user: { id: 'admin', status: 'active' } });
    await expect(svc(prisma).deleteUser('admin', 'admin')).rejects.toMatchObject({
      code: 'CANNOT_DELETE_SELF',
    });
  });

  it('SIN historial económico → HARD delete (cascada) + purga INE', async () => {
    const { prisma } = prismaWith({
      user: { id: 'u1', status: 'active', kycProfile: { id: 'k', ineFrontKey: 'ine/f', ineBackKey: 'ine/b' } },
      counts: {},
    });
    const uploads = { deleteObject: jest.fn(async () => undefined) };
    const res = await svc(prisma, uploads).deleteUser('u1', 'admin');
    expect(res).toEqual({ userId: 'u1', mode: 'hard' });
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: 'u1' } });
    // rev v1.87⟨wishlist⟩ (D-WSH-5): sin correo en la fila ⇒ solo por `userId`.
    expect(prisma.sealedRestockSubscription.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ userId: 'u1' }] } });
    // Purgó ambas imágenes de INE del storage.
    expect(uploads.deleteObject).toHaveBeenCalledWith('ine/f');
    expect(uploads.deleteObject).toHaveBeenCalledWith('ine/b');
    // No entró al camino soft.
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('CON historial económico → SOFT delete: anonimiza PII, conserva filas, revoca login', async () => {
    const { prisma, tx } = prismaWith({
      user: { id: 'u1', email: ' Ana@Example.test ', status: 'active', kycProfile: { id: 'k', ineFrontKey: 'ine/f', ineBackKey: null } },
      counts: { order: 2 },
    });
    users.eraseClabe.mockClear();
    const res = await svc(prisma).deleteUser('u1', 'admin');
    expect(res).toEqual({ userId: 'u1', mode: 'soft' });
    // rev v1.87⟨wishlist⟩ (817, D-WSH-5): lista, correos y suscripciones de la cuenta Y de su correo PREVIO (normalizado).
    expect(tx.wishlistItem.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(tx.wishlistMail.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(tx.customerNote.updateMany).toHaveBeenCalledWith({ where: { userId: 'u1' }, data: { body: '' } });
    expect(tx.sealedRestockSubscription.deleteMany).toHaveBeenCalledWith({ where: { OR: [{ userId: 'u1' }, { email: 'ana@example.test' }] } });
    // No hard-delete.
    expect(prisma.user.delete).not.toHaveBeenCalled();
    // 🔒 v1.80.7: la CLABE la anula el módulo dueño, dentro de la MISMA tx (mutación: escribir `clabeEnc: null` aquí ⇒ el censo C-CLABE-1 rojo).
    expect(users.eraseClabe).toHaveBeenCalledTimes(1);
    expect(users.eraseClabe).toHaveBeenCalledWith(tx, 'u1');
    expect((tx.kycProfile.update as jest.Mock).mock.calls[0][0].data).not.toHaveProperty('clabeEnc');
    expect((tx.kycProfile.update as jest.Mock).mock.calls[0][0].data).not.toHaveProperty('clabeHmac');
    // Anonimización de la cuenta.
    const userData = (tx.user.update as jest.Mock).mock.calls[0][0].data;
    expect(userData.status).toBe('deleted');
    expect(userData.email).toMatch(/^deleted\+.*@anon\.invalid$/);
    expect(userData.name).toBe('Usuario eliminado');
    expect(userData).toMatchObject({ firstName: null, lastName: null }); // §NOMBRE-APELLIDO: PII anulada
    expect(userData.passwordHash).toBeNull();
    expect(userData.googleId).toBeNull();
    expect(userData.tokenVersion).toEqual({ increment: 1 });
    expect(userData.deletedAt).toBeInstanceOf(Date);
    expect(userData.anonymizedAt).toBeInstanceOf(Date);
    // PII sensible borrada; filas económicas NO se tocan (no hay order.delete).
    const kycData = (tx.kycProfile.update as jest.Mock).mock.calls[0][0].data;
    expect(kycData).toMatchObject({ rfcEnc: null, legalName: null, ineFrontKey: null, ineBackKey: null }); // la CLABE la anula `users.eraseClabe` (v1.80.7, C-CLABE-1)
    expect(tx.billingProfile.deleteMany).toHaveBeenCalled();
    expect(tx.address.deleteMany).toHaveBeenCalled();
    // ⭐ v1.80.12.2: retiros (userId) Y envíos directos (order.userId), en la MISMA tx.
    expect(tx.shipmentAddressRevision.deleteMany).toHaveBeenCalledWith({
      where: { shipmentRequest: { OR: [{ userId: 'u1' }, { order: { userId: 'u1' } }] } },
    });
  });

  /**
   * ⭐⭐ **`C20` / `SEC-PII-7` (seguridad) — EL BORRADO NO DECLARA UNA PURGA QUE NO OCURRIÓ.**
   *
   * Antes, un `deleteObject` que lanzaba se registraba en el log **y el flujo seguía**: la columna
   * `ineFrontKey` se ponía a `null` igual ⇒ la imagen quedaba en el bucket **sin ninguna fila que la
   * referenciara**, invisible para la purga de retención (`BL-42` c2), y la cuenta marcada como
   * anonimizada. *El sistema afirmaba «PII purgada» sobre un objeto vivo.*
   * **Un puntero a PII es feo; PII sin puntero es peor: nadie la puede borrar nunca.**
   */
  it('C20 · HARD: si el objeto NO se pudo borrar, la cuenta NO se borra (500 INE_PURGE_FAILED)', async () => {
    const { prisma } = prismaWith({
      user: { id: 'u1', status: 'active', kycProfile: { id: 'k', ineFrontKey: 'ine/f', ineBackKey: 'ine/b' } },
      counts: {},
    });
    const uploads = { deleteObject: jest.fn(async () => { throw new Error('R2 down'); }) };
    await expect(svc(prisma, uploads).deleteUser('u1', 'admin')).rejects.toMatchObject({
      code: 'INE_PURGE_FAILED',
    });
    // ⛔ La fila NO se borra: la cascada se llevaría el ÚNICO puntero a una imagen que sigue viva.
    expect(prisma.user.delete).not.toHaveBeenCalled();
  });

  it('C20 · SOFT: la key SOLO se anula si su objeto se borró (el fallo conserva el puntero)', async () => {
    const { prisma, tx } = prismaWith({
      user: { id: 'u1', status: 'active', kycProfile: { id: 'k', ineFrontKey: 'ine/f', ineBackKey: 'ine/b' } },
      counts: { order: 2 },
    });
    // El frente falla, el reverso se borra: la respuesta tiene que distinguirlos.
    const uploads = {
      deleteObject: jest.fn(async (key: string) => {
        if (key === 'ine/f') throw new Error('R2 down');
      }),
    };
    const res = await svc(prisma, uploads).deleteUser('u1', 'admin');
    expect(res).toEqual({ userId: 'u1', mode: 'soft' });
    const kycData = (tx.kycProfile.update as jest.Mock).mock.calls[0][0].data;
    // El que SÍ se borró se anula; el que NO, se conserva para que la retención lo reintente.
    expect(kycData.ineBackKey).toBeNull();
    expect(kycData).not.toHaveProperty('ineFrontKey');
    // El resto de la PII sí se anonimiza: lo que no se pudo hacer es UNA cosa, no todas.
    expect(kycData).toMatchObject({ rfcEnc: null, legalName: null }); // la CLABE la anula `users.eraseClabe` (v1.80.7)
  });

  it('re-DELETE sobre cuenta ya soft-deleted → no-op idempotente { mode: "soft" }', async () => {
    const { prisma } = prismaWith({ user: { id: 'u1', status: 'deleted', kycProfile: null }, counts: { order: 2 } });
    const res = await svc(prisma).deleteUser('u1', 'admin');
    expect(res).toEqual({ userId: 'u1', mode: 'soft' });
    // No recomputa nada ni vuelve a borrar.
    expect(prisma.order.count).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('usuario inexistente → NOT_FOUND', async () => {
    const { prisma } = prismaWith({ user: null });
    await expect(svc(prisma).deleteUser('nope', 'admin')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
