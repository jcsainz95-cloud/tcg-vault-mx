import { ConfigService } from '@nestjs/config';
import * as argon2 from 'argon2';
import { Prisma } from '@prisma/client';
import { AdminService } from '../src/modules/admin/admin.service';
import { AdminUsersController } from '../src/modules/admin/admin.controller';
import { PrismaService } from '../src/prisma/prisma.service';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';

/**
 * E2 (v1.7-admin-users, API_CONTRACT §M6 / ARCHITECTURE §4.7bis) — alta de usuarios por rol
 * desde admin. Valida: creación por rol, lowercasing de email, emailVerified=true,
 * authProvider=local, autogen de password (tempPassword una vez + mustChangePassword=true),
 * password provista (mustChangePassword=false, sin tempPassword), 422 semánticos, 409 duplicado,
 * y que la contraseña NUNCA entra al AuditLog.
 */
const pii = new PiiCryptoService(new ConfigService({}));

function svc(prisma: any) {
  return new AdminService(
    prisma as PrismaService,
    {} as PricingService,
    pii,
    { deleteObject: jest.fn() } as any,
  );
}

function prismaCreate(): any {
  return {
    user: {
      create: jest.fn(async ({ data }: any) => ({
        id: 'new-id',
        email: data.email,
        username: data.username ?? null,
        name: data.name,
        role: data.role,
        locale: data.locale,
        status: 'active',
        emailVerified: data.emailVerified,
        authProvider: data.authProvider,
        mustChangePassword: data.mustChangePassword,
        passwordHash: data.passwordHash,
        createdAt: new Date('2026-08-16T00:00:00Z'),
      })),
    },
  };
}

describe('AdminService.createUser', () => {
  // v1.80.9 (§M6-U.6): el CLIENTE conserva la conducta de antes (correo, verificado, mustChangePassword=false con la
  // contraseña tecleada). El EQUIPO ya no se da de alta con correo: su caso está en el `it.each` siguiente.
  it.each(['customer'])(
    'crea %s OK con password provista: emailVerified=true, authProvider=local, sin passwordHash en la respuesta, mustChangePassword=false',
    async (role) => {
      const prisma = prismaCreate();
      const res = await svc(prisma).createUser({ phone: '5512345678',
        email: 'NewUser@Example.com',
        firstName: 'Mario', lastName: 'Gómez',
        role,
        password: 'password123',
      });

      expect(res.user.role).toBe(role);
      // email lowercaseado (paridad con /auth/register).
      expect(res.user.email).toBe('newuser@example.com');
      expect(res.user.emailVerified).toBe(true);
      expect(res.user.authProvider).toBe('local');
      expect(res.user.status).toBe('active');
      expect(res.user.locale).toBe('es');
      // shape público: sin passwordHash.
      expect((res.user as Record<string, unknown>).passwordHash).toBeUndefined();
      // password provista → mustChangePassword=false + NO tempPassword.
      expect(res.mustChangePassword).toBe(false);
      expect(res.tempPassword).toBeUndefined();

      // Persiste el HASH argon2 (nunca el claro) y corresponde a la provista.
      const data = prisma.user.create.mock.calls[0][0].data;
      expect(data.passwordHash).toMatch(/^\$argon2/);
      await expect(argon2.verify(data.passwordHash, 'password123')).resolves.toBe(true);
      expect(data.emailVerified).toBe(true);
      expect(data.authProvider).toBe('local');
      expect(data.mustChangePassword).toBe(false);
    },
  );

  // ⭐ v1.80.9 (§M6-U.6, P-STF-6) — equipo: SIN correo, con usuario canónico, `emailVerified=false` (CHECK 4) y
  // `mustChangePassword=true` SIEMPRE (también con la contraseña tecleada).
  it.each(['vault_operator', 'super_admin'])(
    'crea %s SIN correo con password provista: username canónico, email null, emailVerified=false, mustChangePassword=true',
    async (role) => {
      const prisma = prismaCreate();
      const res = await svc(prisma).createUser({ phone: '5512345678', username: '  Ana.Op ', name: 'Ana', role, password: 'password123' });
      expect(res.user.role).toBe(role);
      expect(res.user.email).toBeNull();
      expect(res.user.username).toBe('ana.op');
      expect(res.user.emailVerified).toBe(false);
      expect(res.mustChangePassword).toBe(true);
      expect(res.tempPassword).toBeUndefined();
      const data = prisma.user.create.mock.calls[0][0].data;
      expect(data).toMatchObject({ email: null, username: 'ana.op', emailVerified: false, mustChangePassword: true, authProvider: 'local' });
      await expect(argon2.verify(data.passwordHash, 'password123')).resolves.toBe(true);
    },
  );

  it.each(['vault_operator', 'super_admin'])('v1.80.9: %s CON correo ⇒ 422 field email (rompe a propósito: antes 201)', async (role) => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'NewUser@Example.com', firstName: 'Ana', lastName: 'López', role, password: 'password123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { field: 'email', rule: 'staff_without_email' } });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('autogenera la password si se omite: devuelve tempPassword UNA vez + mustChangePassword=true', async () => {
    const prisma = prismaCreate();
    const res = await svc(prisma).createUser({ phone: '5512345678',
      username: 'temp',
      name: 'Temp',
      role: 'vault_operator',
    });

    expect(typeof res.tempPassword).toBe('string');
    expect(res.tempPassword!.length).toBeGreaterThanOrEqual(16);
    expect(res.mustChangePassword).toBe(true);

    const data = prisma.user.create.mock.calls[0][0].data;
    expect(data.mustChangePassword).toBe(true);
    // El hash persistido corresponde a la temp devuelta (alta entropía, argon2).
    expect(data.passwordHash).toMatch(/^\$argon2/);
    await expect(argon2.verify(data.passwordHash, res.tempPassword!)).resolves.toBe(true);
  });

  it('locale explícito se respeta (en)', async () => {
    const prisma = prismaCreate();
    const res = await svc(prisma).createUser({ phone: '5512345678',
      email: 'l@example.com',
      firstName: 'Luis', lastName: 'Pérez',
      role: 'customer',
      password: 'password123',
      locale: 'en',
    });
    expect(res.user.locale).toBe('en');
  });

  it.each([undefined, null, '', '123', '1234567890', 5512345678])(
    '§CELULAR: phone %j → 422 PHONE_INVALID y no crea',
    async (phone) => {
      const prisma = prismaCreate();
      await expect(
        svc(prisma).createUser({ email: 'a@x.com', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'password123', phone } as any),
      ).rejects.toMatchObject({ code: 'PHONE_INVALID', details: { field: 'phone' } });
      expect(prisma.user.create).not.toHaveBeenCalled();
    },
  );

  // Dueño («obligatorio para TODOS»): el hallazgo de §CELULAR — el alta M6 de STAFF ya no puede omitir el celular.
  it.each([undefined, null, '', '000', '1234567890'])('§CELULAR: el STAFF también exige celular válido (phone %j → 422 PHONE_INVALID y no crea)', async (phone) => {
    for (const role of ['vault_operator', 'super_admin']) {
      const prisma = prismaCreate();
      await expect(
        svc(prisma).createUser({ username: 'ana.op', name: 'Ana', role, password: 'password123', phone } as any),
      ).rejects.toMatchObject({ code: 'PHONE_INVALID', details: { field: 'phone' } });
      expect(prisma.user.create).not.toHaveBeenCalled();
    }
  });

  it('§CELULAR: el staff con celular válido se crea y se guarda normalizado', async () => {
    const prisma = prismaCreate();
    await svc(prisma).createUser({ username: 'ana.op', name: 'Ana', role: 'vault_operator', password: 'password123', phone: '+52 55-1234-5678' } as any);
    expect(prisma.user.create.mock.calls[0][0].data.phone).toBe('5512345678');
  });

  it('§CELULAR: phone con +52/guiones se guarda normalizado', async () => {
    const prisma = prismaCreate();
    await svc(prisma).createUser({
      email: 'a@x.com', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'password123', phone: '+52 55-1234-5678',
    } as any);
    expect(prisma.user.create.mock.calls[0][0].data.phone).toBe('5512345678');
  });

  it('rol inválido → 422 VALIDATION_ERROR (no llama a create)', async () => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', name: 'N', role: 'root', password: 'password123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    // status 422
    await svc(prisma)
      .createUser({ phone: '5512345678', email: 'a@x.com', name: 'N', role: 'root', password: 'password123' })
      .catch((e) => expect(e.getStatus()).toBe(422));
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('email inválido → 422', async () => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'not-an-email', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'password123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('password provista débil (<8) → 422', async () => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'short' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('M6 cliente: par válido deriva name y guarda firstName/lastName/nameSource=user', async () => {
    const prisma = prismaCreate();
    await svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'password123' });
    expect(prisma.user.create.mock.calls[0][0].data).toMatchObject({ name: 'Ana López', firstName: 'Ana', lastName: 'López', nameSource: 'user' });
  });

  it('M6 cliente: `name` suelto ⇒ 400 use_first_last; un solo campo del par ⇒ pair_required', async () => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', name: 'Ana López', role: 'customer', password: 'password123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { reason: 'use_first_last' } });
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', firstName: 'Ana', role: 'customer', password: 'password123' }),
    ).rejects.toMatchObject({ details: { field: 'lastName', reason: 'pair_required' } });
    expect(prisma.user.create).not.toHaveBeenCalled();
  });

  it('name vacío → 422', async () => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', name: '   ', role: 'customer', password: 'password123' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('locale inválido → 422', async () => {
    const prisma = prismaCreate();
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'password123', locale: 'fr' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('email duplicado (P2002) → 409 EMAIL_TAKEN', async () => {
    const prisma = {
      user: {
        create: jest.fn().mockRejectedValue(
          new Prisma.PrismaClientKnownRequestError('dup', {
            code: 'P2002',
            clientVersion: '5.22.0',
          }),
        ),
      },
    };
    await expect(
      svc(prisma).createUser({ phone: '5512345678', email: 'a@x.com', firstName: 'Ana', lastName: 'López', role: 'customer', password: 'password123' }),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN' });
  });
});

describe('AdminUsersController.createUser — auditoría sin filtrar la contraseña', () => {
  it('audita user.create sin la contraseña (temp ni provista) y devuelve tempPassword al llamador', async () => {
    const created = {
      user: {
        id: 'u1',
        email: null,
        username: 'ana',
        name: 'N',
        role: 'vault_operator',
        locale: 'es',
        status: 'active',
        emailVerified: false,
        authProvider: 'local',
        createdAt: new Date(),
      },
      tempPassword: 'SUPER-SECRET-TEMP',
      mustChangePassword: true,
    };
    const adminMock: any = { createUser: jest.fn(async () => created) };
    const auditMock: any = { log: jest.fn(async () => undefined) };
    const ctrl = new AdminUsersController(adminMock as any, auditMock as any);

    const res = await ctrl.createUser(
      { username: 'ana', name: 'N', role: 'vault_operator', phone: '5512345678' } as any,
      { id: 'admin', role: 'super_admin' } as any,
    );

    // La tempPassword se devuelve UNA vez al súper-admin.
    expect(res.tempPassword).toBe('SUPER-SECRET-TEMP');

    // La bitácora registra el hecho pero NUNCA la contraseña temporal.
    const logArg = auditMock.log.mock.calls[0][0];
    expect(logArg.action).toBe('user.create');
    expect(logArg.entityType).toBe('User');
    expect(logArg.entityId).toBe('u1');
    // v1.80.9 (§M6-U.6): el `after` gana `username` y `hasEmail` (y sigue sin contraseña).
    expect(logArg.after).toEqual({
      role: 'vault_operator',
      username: 'ana',
      hasEmail: false,
      emailVerified: false,
      authProvider: 'local',
      mustChangePassword: true,
    });
    // Serialización defensiva: el valor de la temp no aparece en ningún lado del log.
    expect(JSON.stringify(logArg)).not.toContain('SUPER-SECRET-TEMP');
    expect(logArg.before).toBeUndefined();
  });
});
