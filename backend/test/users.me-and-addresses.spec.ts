import { fakePostalCodes } from './helpers/fake-postal-codes';
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UsersService } from '../src/modules/users/users.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { PiiCryptoService } from '../src/common/crypto/pii-crypto.service';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AddressDto, BillingProfileDto, UpdateAddressDto, UpdateMeDto } from '../src/modules/users/dto/users.dto';
import { ADDRESS_DTO_KEYS } from '../src/modules/users/address-dto';

/**
 * v1.67 (Stream A · B4, contrato §1 `GET/PATCH /users/me` + «Direcciones», ARCHITECTURE §4.47.4/5).
 * Cierra D-CTA-2 (`""` pasaba y el PATCH devolvía 6 campos) y la mitad `users` de D-CTA-3.
 */

/** Las 14 claves de `GET /users/me` (contrato §1, v1.67). El PATCH devuelve EXACTAMENTE las mismas. */
// v1.80.9 (§M6-U.5): + `username` y `lockNotice` (16 claves).
const ME_KEYS = [
  'id', 'email', 'username', 'lockNotice', 'name', 'nameSource', 'phone', 'phoneRequired', 'role', 'locale', 'kycStatus', 'status',
  'authProvider', 'emailVerified', 'avatarUrl', 'hasPassword', 'mustChangePassword',
  // 🔒 D2g (API_CONTRACT §M4-SHIP.19.30.3): + `isOwner` (= `isOwnerAccount` de la fila; `false` para todo cliente).
  'isOwner',
  // v1.117 (§CTA.2): + `accountSetupPending`.
  'accountSetupPending',
  // §NOMBRE-APELLIDO
  'firstName', 'lastName', 'nameRequired', 'nameSuggestion',
].sort();

function baseUser(over: Record<string, unknown> = {}) {
  return {
    id: 'u1',
    email: 'ana@example.com',
    name: 'Ana López',
    firstName: 'Ana',
    lastName: 'López',
    nameSource: 'user',
    phone: '5511112222',
    role: 'customer',
    locale: 'es',
    status: 'active',
    authProvider: 'local',
    emailVerified: true,
    avatarUrl: null,
    passwordHash: '$argon2id$fake',
    googleId: null,
    mustChangePassword: false,
    kycProfile: null,
    ...over,
  };
}

function build(user: Record<string, unknown>, addresses: Record<string, unknown>[] = []) {
  const prisma: any = {
    user: {
      findUnique: jest.fn().mockResolvedValue(user),
      update: jest.fn(async ({ data }: any) => ({ ...user, ...data })),
    },
    address: {
      findMany: jest.fn().mockResolvedValue(addresses),
      findUnique: jest.fn(async ({ where }: any) => addresses.find((a) => a.id === where.id) ?? null),
      updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn(async ({ data }: any) => ({ id: 'addr-new', line2: null, neighborhood: null, isDefault: false, ...data })),
      update: jest.fn(async ({ where, data }: any) => ({ ...addresses.find((a) => a.id === where.id), ...data })),
    },
    // v1.116.1 (PT-CHK-2/3): alta y edición van en una tx con el candado de la libreta (lo fija `order-claim.address.spec` L1-L4).
    $executeRaw: jest.fn().mockResolvedValue(1),
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  const svc = new UsersService(prisma as PrismaService, {} as SettingsService, {} as PiiCryptoService, {} as never, undefined, fakePostalCodes());
  return { svc, prisma };
}

describe('UsersService.me — +hasPassword, +nameSource, +mustChangePassword (v1.67)', () => {
  it('hasPassword = passwordHash != null (true con hash)', async () => {
    const { svc } = build(baseUser());
    const me = await svc.me('u1');
    expect(me.hasPassword).toBe(true);
    expect(me.nameSource).toBe('user');
    expect(me.mustChangePassword).toBe(false);
    expect(Object.keys(me).sort()).toEqual(ME_KEYS);
  });

  it('cuenta solo-Google (passwordHash null) ⇒ hasPassword=false aunque authProvider=google', async () => {
    const { svc } = build(baseUser({ passwordHash: null, authProvider: 'google', nameSource: 'derived', googleId: 'g-1' }));
    const me = await svc.me('u1');
    expect(me.hasPassword).toBe(false);
    expect(me.nameSource).toBe('derived');
    expect(me.accountSetupPending).toBe(false);
  });

  it('v1.117 (§CTA.2): accountSetupPending = cliente activo con correo, sin hash y sin Google', async () => {
    const pending = build(baseUser({ passwordHash: null, emailVerified: false, nameSource: 'derived' }));
    expect((await pending.svc.me('u1')).accountSetupPending).toBe(true);
    const withHash = build(baseUser());
    expect((await withHash.svc.me('u1')).accountSetupPending).toBe(false);
  });

  it('cuenta Google CON hash (reset admin / forgot-password) ⇒ hasPassword=true: la heurística v1.1 era falsa', async () => {
    const { svc } = build(baseUser({ passwordHash: '$argon2id$x', authProvider: 'google' }));
    expect((await svc.me('u1')).hasPassword).toBe(true);
  });

  it('el hash NUNCA viaja: solo el booleano', async () => {
    const { svc } = build(baseUser());
    const me = await svc.me('u1');
    expect(JSON.stringify(me)).not.toContain('argon2');
    expect(me).not.toHaveProperty('passwordHash');
  });

  it('mustChangePassword=true se refleja (banner persistente de la pantalla de cambio)', async () => {
    const { svc } = build(baseUser({ mustChangePassword: true }));
    expect((await svc.me('u1')).mustChangePassword).toBe(true);
  });
});

describe('UsersService.updateMe — trim, 1..120, nameSource=user, misma forma que el GET (v1.67)', () => {
  it('escribe nombre y apellidos RECORTADOS, name derivado y nameSource=user, y responde la forma del GET', async () => {
    const { svc, prisma } = build(baseUser({ nameSource: 'derived', name: 'jcsainz95', firstName: null, lastName: null }));
    const res = await svc.updateMe('u1', { firstName: '  Juan  Carlos  ', lastName: ' Sainz ' });
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1' },
        data: { name: 'Juan Carlos Sainz', firstName: 'Juan Carlos', lastName: 'Sainz', nameSource: 'user' },
        include: { kycProfile: true },
      }),
    );
    expect(res.name).toBe('Juan Carlos Sainz');
    expect(res.nameRequired).toBe(false);
    expect(res.nameSource).toBe('user');
    expect(Object.keys(res).sort()).toEqual(ME_KEYS);
  });

  it('sin `name` en el body NO toca nameSource (phone/locale solos)', async () => {
    const { svc, prisma } = build(baseUser({ nameSource: 'google' }));
    const res = await svc.updateMe('u1', { phone: '5599990000', locale: 'en' });
    const data = prisma.user.update.mock.calls[0][0].data;
    expect(data).toEqual({ phone: '5599990000', locale: 'en' });
    expect(data).not.toHaveProperty('nameSource');
    expect(res.nameSource).toBe('google');
  });

  it.each([['vacío', ''], ['solo espacios', '   '], ['121 chars', 'x'.repeat(121)]])(
    'name %s ⇒ 400 VALIDATION_ERROR details.field=name y NO escribe',
    async (_l, name) => {
      const { svc, prisma } = build(baseUser());
      await expect(svc.updateMe('u1', { name })).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        details: expect.objectContaining({ field: 'name' }),
      });
      expect(prisma.user.update).not.toHaveBeenCalled();
    },
  );

  it('`nameSource` en el body es DESCARTADO por el whitelist del DTO (nunca lo decide el cliente)', async () => {
    const dto = plainToInstance(UpdateMeDto, { name: ' Ana ', nameSource: 'google' });
    const errors = await validate(dto, { whitelist: true });
    expect(errors).toHaveLength(0);
    expect(dto).not.toHaveProperty('nameSource');
    // El @Transform recorta ANTES de validar.
    expect(dto.name).toBe('Ana');
  });

  it('UpdateMeDto: name no-string ⇒ error del pipe (IsString)', async () => {
    const dto = plainToInstance(UpdateMeDto, { name: 42 });
    const errors = await validate(dto, { whitelist: true });
    expect(errors.map((e) => e.property)).toEqual(['name']);
  });
});

describe('UsersService direcciones — recipientName obligatorio al crear, no vaciable al editar (v1.67)', () => {
  const body = {
    line1: 'Av. Siempre Viva 742',
    neighborhood: 'San Ángel', // ⭐ v1.81 (M-64): obligatoria y de la lista del CP
    city: 'CDMX',
    state: 'CDMX',
    postalCode: '01000',
    country: 'MX',
    phone: '5555555555',
  };

  it('crea con recipientName recortado y lo devuelve en el AddressDTO', async () => {
    const { svc, prisma } = build(baseUser());
    const res = await svc.createAddress('u1', { ...body, recipientFirstName: '  Mamá ', recipientLastName: ' de Ana  ' } as unknown as AddressDto);
    expect(prisma.address.create.mock.calls[0][0].data.recipientName).toBe('Mamá de Ana');
    expect(res.recipientName).toBe('Mamá de Ana');
    expect(res).not.toHaveProperty('userId'); // S49-R4 se conserva
  });

  it.each([['ausente', undefined], ['vacío', ''], ['solo espacios', '  '], ['null', null]])(
    'crear sin destinatario (%s) ⇒ 400 VALIDATION_ERROR details.field=recipientFirstName, sin escribir y SIN fallback a User.name',
    async (_l, recipientFirstName) => {
      const { svc, prisma } = build(baseUser({ name: 'Ana' }));
      await expect(
        svc.createAddress('u1', { ...body, recipientFirstName, recipientLastName: 'Pérez' } as unknown as AddressDto),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: { field: 'recipientFirstName', reason: 'too_short' } });
      expect(prisma.address.create).not.toHaveBeenCalled();
      // El servidor ni siquiera consulta al usuario para "rellenar" el nombre.
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    },
  );

  it('recipientName se valida ANTES que el país (una dirección US sin nombre falla por el nombre)', async () => {
    const { svc } = build(baseUser());
    await expect(
      svc.createAddress('u1', { ...body, country: 'US', recipientFirstName: '', recipientLastName: '' } as unknown as AddressDto),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      svc.createAddress('u1', { ...body, country: 'US', recipientFirstName: 'Ana', recipientLastName: 'Pérez' } as unknown as AddressDto),
    ).rejects.toMatchObject({ code: 'ADDRESS_NOT_MX' });
  });

  it('AddressDto: nombre ausente ⇒ llega al servicio, que responde 400 con details.field (el pipe no da `details`)', async () => {
    const dto = plainToInstance(AddressDto, { ...body });
    expect(await validate(dto, { whitelist: true })).toHaveLength(0);
    const { svc } = build(baseUser());
    await expect(svc.createAddress('u1', dto)).rejects.toMatchObject({ details: { field: 'recipientFirstName' } });
  });

  const old = { id: 'a-old', userId: 'u1', recipientName: null, ...body, line2: null, neighborhood: null, references: null, isDefault: true };

  it('lista/proyecta `recipientName: null` en filas anteriores a M-52 (contrato §11)', async () => {
    const { svc } = build(baseUser(), [old]);
    const { data } = await svc.listAddresses('u1');
    expect(data[0]).toHaveProperty('recipientName', null);
    expect(Object.keys(data[0]).sort()).toEqual(
      ['id', 'recipientName', 'line1', 'line2', 'neighborhood', 'city', 'state', 'postalCode', 'country', 'phone', 'references', 'isDefault', 'complete'].sort(),
    );
    // ⭐ v1.81: la fila vieja sin colonia sale `complete:false` y `references:null` (sin backfill).
    expect(data[0]).toMatchObject({ complete: false, references: null });
  });

  it('PATCH con recipientName válido lo escribe recortado (remedio de RECIPIENT_NAME_REQUIRED)', async () => {
    const { svc, prisma } = build(baseUser(), [old]);
    const res = await svc.updateAddress('u1', 'a-old', { recipientFirstName: ' Ana ', recipientLastName: ' Pérez ' } as unknown as UpdateAddressDto);
    expect(prisma.address.update.mock.calls[0][0].data).toEqual({ recipientName: 'Ana Pérez' });
    expect(res.recipientName).toBe('Ana Pérez');
  });

  it.each([['""', ''], ['null', null], ['121 chars', 'x'.repeat(121)]])(
    'PATCH con recipientName %s ⇒ 400 VALIDATION_ERROR y NO escribe (no vaciable)',
    async (_l, recipientName) => {
      const named = { ...old, id: 'a-named', recipientName: 'Ana Pérez' };
      const { svc, prisma } = build(baseUser(), [named]);
      await expect(
        svc.updateAddress('u1', 'a-named', { recipientName } as unknown as UpdateAddressDto),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', details: expect.objectContaining({ field: 'recipientName' }) });
      expect(prisma.address.update).not.toHaveBeenCalled();
    },
  );

  it('PATCH sin recipientName no lo toca (la key ni aparece en `data`)', async () => {
    const named = { ...old, id: 'a-named', recipientName: 'Ana Pérez' };
    const { svc, prisma } = build(baseUser(), [named]);
    await svc.updateAddress('u1', 'a-named', { phone: '5544443333' });
    expect(prisma.address.update.mock.calls[0][0].data).toEqual({ phone: '5544443333' });
  });

  it('UpdateAddressDto: `null` pasa el pipe (@IsOptional) — por eso el servicio lo rechaza', async () => {
    const dto = plainToInstance(UpdateAddressDto, { recipientName: null });
    const errors = await validate(dto, { whitelist: true });
    expect(errors).toHaveLength(0);
    expect(dto.recipientName).toBeNull();
  });
});

describe('UsersService direcciones — norma «nunca `data: dto`»: lista blanca campo a campo (v1.67.1, F2-7)', () => {
  const body = {
    recipientFirstName: 'Ana',
    recipientLastName: 'Pérez',
    line1: 'Av. Siempre Viva 742',
    neighborhood: 'San Ángel',
    city: 'CDMX',
    state: 'CDMX',
    postalCode: '01000',
    country: 'MX',
    phone: '5555555555',
  };
  const old = {
    id: 'a-old', userId: 'u1', recipientName: 'Ana Pérez', line1: 'Calle Vieja 1', line2: null, neighborhood: null,
    city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5555555555', isDefault: true,
  };

  it('POST: un campo INTRUSO en el DTO (que el whitelist del pipe no cazó) NO se escribe', async () => {
    const { svc, prisma } = build(baseUser());
    await svc.createAddress('u1', { ...body, intruso: 'no-debe-escribirse' } as unknown as AddressDto);
    const data = prisma.address.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty('intruso');
    expect(Object.keys(data).sort()).toEqual(
      ['userId', 'recipientName', 'line1', 'line2', 'neighborhood', 'city', 'state', 'postalCode', 'country', 'phone', 'references', 'isDefault'].sort(),
    );
  });

  it('PATCH: solo los campos PRESENTES van en `data` (ni intrusos ni `undefined`)', async () => {
    const { svc, prisma } = build(baseUser(), [old]);
    await svc.updateAddress('u1', 'a-old', { city: 'Puebla', intruso: 'x' } as unknown as UpdateAddressDto);
    expect(prisma.address.update.mock.calls[0][0].data).toEqual({ city: 'Puebla' });
  });

  it('las claves del AddressDTO que devuelve la libreta son EXACTAMENTE las del contrato §11 (una sola lista)', async () => {
    const { svc } = build(baseUser(), [old]);
    const { data } = await svc.listAddresses('u1');
    expect(Object.keys(data[0]).sort()).toEqual([...ADDRESS_DTO_KEYS].sort());
    expect(data[0]).not.toHaveProperty('userId');
  });
});

describe('UsersService billing-profile — 404 sin perfil y BillingProfileDTO de seis campos (v1.67.1, D-CTA-7)', () => {
  const pii = new PiiCryptoService(new ConfigService({}));
  const RFC = 'XAXX010101000';
  const BILLING_KEYS = ['rfcMasked', 'razonSocial', 'regimenFiscal', 'usoCfdi', 'postalCode', 'email'].sort();

  function row(over: Record<string, unknown> = {}) {
    return {
      id: 'bp1',
      userId: 'u1',
      rfcEnc: pii.encrypt(RFC),
      razonSocial: 'ACME SA DE CV',
      regimenFiscal: '601',
      usoCfdi: 'G03',
      postalCode: '06700',
      email: 'facturas@acme.mx',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-02T00:00:00Z'),
      ...over,
    };
  }

  function buildBilling(existing: Record<string, unknown> | null) {
    const prisma: any = {
      billingProfile: {
        findUnique: jest.fn().mockResolvedValue(existing),
        upsert: jest.fn(async ({ create, update }: any) => row(existing ? update : create)),
      },
    };
    const svc = new UsersService(prisma as PrismaService, {} as SettingsService, pii, {} as never);
    return { svc, prisma };
  }

  it('GET sin perfil ⇒ 404 NOT_FOUND (nunca 200 con null)', async () => {
    const { svc } = buildBilling(null);
    await expect(svc.getBillingProfile('u1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    let status: number | undefined;
    try {
      await svc.getBillingProfile('u1');
    } catch (e) {
      status = (e as { getStatus: () => number }).getStatus();
    }
    expect(status).toBe(404);
  });

  it('GET con perfil ⇒ exactamente las seis claves del contrato, con rfcMasked (3 en claro + `*`) y sin rfc/rfcEnc/id/userId/fechas', async () => {
    const { svc } = buildBilling(row());
    const dto = await svc.getBillingProfile('u1');
    expect(Object.keys(dto).sort()).toEqual(BILLING_KEYS);
    expect(dto.rfcMasked).toBe('XAX**********');
    expect(dto.rfcMasked).not.toContain('010101');
    expect(JSON.stringify(dto)).not.toContain(RFC);
    expect(JSON.stringify(dto)).not.toMatch(/"v1:[^"]+"/);
    expect(dto).toMatchObject({ razonSocial: 'ACME SA DE CV', regimenFiscal: '601', usoCfdi: 'G03', postalCode: '06700', email: 'facturas@acme.mx' });
  });

  it('PUT = upsert que reemplaza entero: cifra el RFC, construye `data` a mano y responde la MISMA forma que el GET', async () => {
    const { svc, prisma } = buildBilling(null);
    const body: BillingProfileDto = {
      rfc: 'ABCD990101XYZ',
      razonSocial: 'Nueva SA',
      regimenFiscal: '612',
      usoCfdi: 'G01',
      postalCode: '01000',
      email: 'nueva@x.mx',
    };
    const dto = await svc.putBillingProfile('u1', { ...body, intruso: 'x' } as unknown as BillingProfileDto);
    const { create, update } = prisma.billingProfile.upsert.mock.calls[0][0];
    // Nunca el RFC en claro en BD; nunca `rfc` como columna; ningún intruso.
    expect(create).not.toHaveProperty('rfc');
    expect(create).not.toHaveProperty('intruso');
    expect(update).not.toHaveProperty('intruso');
    expect(pii.decrypt(create.rfcEnc)).toBe('ABCD990101XYZ');
    expect(Object.keys(create).sort()).toEqual(['userId', 'rfcEnc', 'razonSocial', 'regimenFiscal', 'usoCfdi', 'postalCode', 'email'].sort());
    expect(Object.keys(update).sort()).toEqual(['rfcEnc', 'razonSocial', 'regimenFiscal', 'usoCfdi', 'postalCode', 'email'].sort());
    // Respuesta: la forma del GET, desde la fila del upsert (sin segunda consulta).
    expect(Object.keys(dto).sort()).toEqual(BILLING_KEYS);
    expect(dto.rfcMasked).toBe('ABC**********');
    expect(prisma.billingProfile.findUnique).not.toHaveBeenCalled();
  });
});

describe('BillingProfileDto — cotas y formato (N2, v1.67.1); misma forma de error (pipe)', () => {
  const ok = { rfc: 'XAXX010101000', razonSocial: 'Ash Ketchum', regimenFiscal: '612', usoCfdi: 'G03', postalCode: '06600', email: 'ash@example.com' };
  async function errorsFor(body: Record<string, unknown>) {
    const dto = plainToInstance(BillingProfileDto, body);
    const errs = await validate(dto, { whitelist: true });
    return { dto, fields: errs.map((e) => e.property).sort() };
  }

  it('el cuerpo válido pasa; RFC/régimen/uso se normalizan a MAYÚSCULAS y se recortan (el front manda `xaxx010101000`)', async () => {
    const { dto, fields } = await errorsFor({ ...ok, rfc: ' xaxx010101000 ', usoCfdi: 'g03', razonSocial: '  Ash  ' });
    expect(fields).toEqual([]);
    expect(dto.rfc).toBe('XAXX010101000');
    expect(dto.usoCfdi).toBe('G03');
    expect(dto.razonSocial).toBe('Ash');
  });

  it('RFC de persona moral (12) también pasa', async () => {
    expect((await errorsFor({ ...ok, rfc: 'ABC010101XY9' })).fields).toEqual([]);
  });

  it.each([
    ['rfc corto', { rfc: 'XAXX01010' }],
    ['rfc con símbolos', { rfc: 'XAXX-010101-00' }],
    ['rfc de 14', { rfc: 'XAXX0101010000' }],
    ['razonSocial vacía', { razonSocial: '   ' }],
    ['razonSocial > 254', { razonSocial: 'x'.repeat(255) }],
    ['regimenFiscal no numérico', { regimenFiscal: 'ABC' }],
    ['regimenFiscal de 4', { regimenFiscal: '6012' }],
    ['usoCfdi libre', { usoCfdi: 'GASTOS' }],
    ['postalCode de 4', { postalCode: '0660' }],
    ['postalCode con letras', { postalCode: '0660A' }],
    ['email inválido', { email: 'no-es-correo' }],
    ['email > 254', { email: `${'a'.repeat(250)}@x.mx` }],
  ])('%s ⇒ falla en ese campo y solo en ése', async (_l, over) => {
    const { fields } = await errorsFor({ ...ok, ...over });
    expect(fields).toEqual(Object.keys(over).sort());
  });

  it('un rfcEnc cifrado con OTRA clave PII ⇒ se lanza con diagnóstico (id, userId, motivo) y se registra en el log', async () => {
    const pii = new PiiCryptoService(new ConfigService({}));
    const otherKey = Buffer.alloc(32, 7).toString('base64');
    const other = new PiiCryptoService(new ConfigService({ PII_ENCRYPTION_KEY: otherKey, PII_HMAC_KEY: otherKey }));
    const prisma: any = {
      billingProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'bp-stale', userId: 'u1', rfcEnc: other.encrypt('XAXX010101000'), razonSocial: 'X', regimenFiscal: '612', usoCfdi: 'G03', postalCode: '06600', email: 'a@b.mx',
        }),
      },
    };
    const errorSpy = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    try {
      const svc = new UsersService(prisma as PrismaService, {} as SettingsService, pii, {} as never);
      await expect(svc.getBillingProfile('u1')).rejects.toThrow(/BillingProfile bp-stale \(userId u1\).*does not decrypt.*Unsupported state|BillingProfile bp-stale \(userId u1\).*does not decrypt/);
      expect(errorSpy).toHaveBeenCalledTimes(1);
      expect(String(errorSpy.mock.calls[0][0])).toMatch(/bp-stale.*userId u1.*PII_ENCRYPTION_KEY/);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it('un RFC cifrado que descifra a vacío NO se proyecta como `""`: se lanza (fila corrupta)', async () => {
    const pii = new PiiCryptoService(new ConfigService({}));
    const prisma: any = {
      billingProfile: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'bp1', userId: 'u1', rfcEnc: pii.encrypt(''), razonSocial: 'X', regimenFiscal: '612', usoCfdi: 'G03', postalCode: '06600', email: 'a@b.mx',
        }),
      },
    };
    const svc = new UsersService(prisma as PrismaService, {} as SettingsService, pii, {} as never);
    await expect(svc.getBillingProfile('u1')).rejects.toThrow(/decrypts to an empty RFC/);
  });
});
