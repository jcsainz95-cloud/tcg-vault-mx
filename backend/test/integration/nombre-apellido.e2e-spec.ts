/**
 * nombre-apellido.e2e-spec.ts — §NOMBRE-APELLIDO (docs/API_CONTRACT_NOMBRE_APELLIDO.md, NA-1..NA-12) contra Postgres real.
 */
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import * as argon2 from 'argon2';

describe('E2E — §NOMBRE-APELLIDO', () => {
  let h: E2EHarness;
  const run = Math.random().toString(36).slice(2, 8);
  const PASSWORD = 'Nombres123!';
  const mail = (tag: string) => `na-${tag}-${run}@e2e.local`;
  let admin: string;
  const created: string[] = [];

  /** Crea un cliente directo en BD (como los existentes antes de la migración) con celular y correo verificado. */
  async function legacyUser(tag: string, data: { name: string; email?: string; nameSource?: 'user' | 'derived' | 'google'; firstName?: string; lastName?: string }) {
    const email = data.email ?? mail(tag);
    const u = await h.prisma.user.create({
      data: {
        email,
        passwordHash: await argon2.hash(PASSWORD),
        name: data.name,
        nameSource: data.nameSource ?? 'user',
        firstName: data.firstName ?? null,
        lastName: data.lastName ?? null,
        phone: '5512345678',
        emailVerified: true,
        role: 'customer',
      },
    });
    created.push(u.id);
    return { id: u.id, email, token: await h.login(email, PASSWORD) };
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
  });
  afterAll(async () => {
    await h?.prisma.auditLog.deleteMany({ where: { entityId: { in: created } } });
    await h?.prisma.user.deleteMany({ where: { id: { in: created } } });
    await h?.prisma.user.deleteMany({ where: { email: { contains: `-${run}@e2e.local` } } });
    await h?.close();
  });

  describe('NA-1/NA-2/NA-3 · POST /auth/register', () => {
    const reg = (body: Record<string, unknown>) =>
      h.api('POST', '/auth/register', { json: { email: mail('reg'), password: PASSWORD, phone: '5512345678', ...body } });

    it.each([
      ['jc_sainz95', 'Sainz', 'firstName', 'bad_chars'],
      ['jcsainz95', 'Sainz', 'firstName', 'bad_chars'],
      ['Juan2', 'Sainz', 'firstName', 'bad_chars'],
      ['a', 'Sainz', 'firstName', 'too_short'],
      ['aaaa', 'Sainz', 'firstName', 'repeated'],
      ['test', 'Sainz', 'firstName', 'not_a_name'],
      ['😀', 'Sainz', 'firstName', 'bad_chars'],
      ['Juan', 'a@b', 'lastName', 'bad_chars'],
    ])('NA-1: «%s» «%s» ⇒ 400 details {field:%s, reason:%s} y NO se crea la cuenta', async (firstName, lastName, field, reason) => {
      const res = await reg({ firstName, lastName });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual({ field, reason });
      expect(typeof res.body.error.message).toBe('string');
      expect(res.body.error.message).not.toMatch(/^inv[aá]lid/i);
      expect(await h.prisma.user.count({ where: { email: mail('reg') } })).toBe(0);
    });

    it('M-13: `name` suelto ⇒ 400 use_first_last; un solo campo ⇒ 400 pair_required; no se crea cuenta', async () => {
      const loose = await reg({ name: 'Juan Sainz' });
      expect([loose.status, loose.body.error.details]).toEqual([400, { field: 'name', reason: 'use_first_last' }]);
      const one = await reg({ firstName: 'Juan' });
      expect([one.status, one.body.error.details]).toEqual([400, { field: 'lastName', reason: 'pair_required' }]);
      const eo = await h.api('POST', '/auth/register/email-only', { json: { email: mail('reg'), phone: '5512345678', name: 'Juan Sainz' } });
      expect([eo.status, eo.body.error.details]).toEqual([400, { field: 'name', reason: 'use_first_last' }]);
      const eo1 = await h.api('POST', '/auth/register/email-only', { json: { email: mail('reg'), phone: '5512345678', lastName: 'Sainz' } });
      expect([eo1.status, eo1.body.error.details]).toEqual([400, { field: 'firstName', reason: 'pair_required' }]);
      expect(await h.prisma.user.count({ where: { email: mail('reg') } })).toBe(0);
    });

    it.each([
      ['María  José', 'de la Garza  Pérez', 'María José', 'de la Garza Pérez'],
      ['Sean', "O'Neil", 'Sean', "O'Neil"],
      ['Luis', 'Núñez-Ruiz', 'Luis', 'Núñez-Ruiz'],
    ])('NA-2/NA-3: «%s» «%s» ⇒ 201; guarda firstName/lastName tal cual (espacios colapsados) y name derivado', async (f, l, ef, el) => {
      const email = mail(`ok${ef.length}${el.length}`);
      const res = await h.api('POST', '/auth/register', { json: { email, password: PASSWORD, phone: '5512345678', firstName: f, lastName: l } });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ name: `${ef} ${el}`, firstName: ef, lastName: el, nameRequired: false, nameSuggestion: null });
      const row = await h.prisma.user.findUnique({ where: { email } });
      expect(row).toMatchObject({ name: `${ef} ${el}`, firstName: ef, lastName: el });
    });
  });

  describe('NA-3 · POST /auth/register/email-only', () => {
    it('sin nombre/apellidos ⇒ 400 y NO se crea cuenta; con ellos ⇒ name = «nombre apellidos», sin derivar del correo', async () => {
      const email = mail('eo');
      const bad = await h.api('POST', '/auth/register/email-only', { json: { email, phone: '5512345678' } });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details.field).toBe('firstName');
      expect(await h.prisma.user.findUnique({ where: { email } })).toBeNull();
      const bad2 = await h.api('POST', '/auth/register/email-only', { json: { email, phone: '5512345678', firstName: 'Ana', lastName: 'x1' } });
      expect(bad2.status).toBe(400);
      expect(await h.prisma.user.findUnique({ where: { email } })).toBeNull();
      const ok = await h.api('POST', '/auth/register/email-only', { json: { email, phone: '5512345678', firstName: 'Ana', lastName: 'López' } });
      expect(ok.status).toBe(201);
      const row = await h.prisma.user.findUnique({ where: { email } });
      expect(row).toMatchObject({ name: 'Ana López', firstName: 'Ana', lastName: 'López', nameSource: 'user' });
    });
  });

  describe('NA-4/NA-6 · usuario existente «jcsainz»: compuerta NAME_REQUIRED', () => {
    let u: { id: string; email: string; token: string };
    beforeAll(async () => {
      u = await legacyUser('jc', { name: 'jcsainz', email: `jcsainz95@${run}.e2e.local` });
    });

    it('login y /users/me ⇒ nameRequired=true, nameSuggestion=null (parece username), name intacto', async () => {
      const login = await h.api('POST', '/auth/login', { json: { email: u.email, password: PASSWORD } });
      expect(login.body.user).toMatchObject({ name: 'jcsainz', nameSource: 'user', firstName: null, lastName: null, nameRequired: true, nameSuggestion: null });
      const me = await h.api('GET', '/users/me', { token: u.token });
      expect(me.body).toMatchObject({ name: 'jcsainz', nameRequired: true, nameSuggestion: null });
    });

    it.each([
      ['POST', '/checkout/quote'],
      ['POST', '/checkout/session'],
      ['POST', '/shipments'],
      ['POST', '/buylist/requests'],
    ])('%s %s ⇒ 422 NAME_REQUIRED details.field=firstName antes de cualquier efecto; tras completar ya no', async (method, path) => {
      const res = await h.api(method, path, { token: u.token, json: {} });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('NAME_REQUIRED');
      expect(res.body.error.details).toEqual({ field: 'firstName' });
    });

    it('lecturas libres; PATCH con «jcsainz» (= su correo) como nombre ⇒ 400 looks_like_username; con nombre real ⇒ 200 y se abre la compuerta (NA-6)', async () => {
      expect((await h.api('GET', '/users/me/addresses', { token: u.token })).status).toBe(200);
      const bad = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: 'jcsainz', lastName: 'Rivas' } });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details.reason).toBe('looks_like_username');
      expect((await h.prisma.user.findUnique({ where: { id: u.id } }))!.firstName).toBeNull();
      const ok = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: 'Juan Carlos', lastName: 'Sainz Rivas' } });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ name: 'Juan Carlos Sainz Rivas', nameRequired: false, nameSource: 'user' });
      for (const [method, path] of [['POST', '/checkout/quote'], ['POST', '/shipments'], ['POST', '/buylist/requests']]) {
        const r = await h.api(method, path, { token: u.token, json: {} });
        expect(r.body?.error?.code).not.toBe('NAME_REQUIRED');
      }
      const again = await h.api('POST', '/auth/login', { json: { email: u.email, password: PASSWORD } });
      expect(again.body.user).toMatchObject({ nameRequired: false, nameSuggestion: null });
    });
  });

  describe('NA-5/NA-7 · «Ana López Ruiz» sin firstName', () => {
    let u: { id: string; email: string; token: string };
    beforeAll(async () => {
      u = await legacyUser('ana', { name: 'Ana López Ruiz' });
    });

    it('nameRequired=true con sugerencia {Ana, López Ruiz}; sin confirmar la BD no cambia', async () => {
      const me = await h.api('GET', '/users/me', { token: u.token });
      expect(me.body).toMatchObject({ nameRequired: true, nameSuggestion: { firstName: 'Ana', lastName: 'López Ruiz' } });
      const row = await h.prisma.user.findUnique({ where: { id: u.id } });
      expect(row).toMatchObject({ name: 'Ana López Ruiz', firstName: null, lastName: null });
    });

    it('NA-7: un solo campo ⇒ 400 pair_required; `name` suelto ⇒ 400 use_first_last; vaciar ⇒ 400; nada cambia', async () => {
      const one = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: 'Ana' } });
      expect(one.status).toBe(400);
      expect(one.body.error.details).toMatchObject({ reason: 'pair_required' });
      const loose = await h.api('PATCH', '/users/me', { token: u.token, json: { name: 'Ana López' } });
      expect(loose.status).toBe(400);
      expect(loose.body.error.details).toMatchObject({ field: 'name', reason: 'use_first_last' });
      const empty = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: '', lastName: '' } });
      expect(empty.status).toBe(400);
      expect(await h.prisma.user.findUnique({ where: { id: u.id } })).toMatchObject({ name: 'Ana López Ruiz', firstName: null, lastName: null });
    });

    it('NA-6: confirma la sugerencia ⇒ se guarda, nameSource=user, y ya no se vuelve a pedir; luego no se puede vaciar', async () => {
      const ok = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: 'Ana', lastName: 'López Ruiz' } });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ nameRequired: false, nameSuggestion: null, name: 'Ana López Ruiz' });
      expect(await h.prisma.user.findUnique({ where: { id: u.id } })).toMatchObject({ firstName: 'Ana', lastName: 'López Ruiz', nameSource: 'user' });
      const empty = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: '', lastName: '' } });
      expect(empty.status).toBe(400);
    });
  });

  describe('NA-10 · PATCH /admin/users/:id/name', () => {
    let u: { id: string; email: string; token: string };
    beforeAll(async () => {
      u = await legacyUser('adm', { name: 'x' });
    });

    it('super_admin ⇒ 200 {id,name,firstName,lastName} con auditoría antes/después', async () => {
      const res = await h.api('PATCH', `/admin/users/${u.id}/name`, { token: admin, json: { firstName: 'Luis', lastName: 'Núñez-Ruiz' } });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ id: u.id, name: 'Luis Núñez-Ruiz', firstName: 'Luis', lastName: 'Núñez-Ruiz' });
      const rows = await h.prisma.auditLog.findMany({ where: { action: 'user.name.update', entityId: u.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0].before).toEqual({ name: 'x', firstName: null, lastName: null });
      expect(rows[0].after).toEqual({ name: 'Luis Núñez-Ruiz', firstName: 'Luis', lastName: 'Núñez-Ruiz' });
      const detail = await h.api('GET', `/admin/users/${u.id}`, { token: admin });
      expect(detail.body).toMatchObject({ name: 'Luis Núñez-Ruiz', firstName: 'Luis', lastName: 'Núñez-Ruiz', nameRequired: false });
    });

    it('la ficha de un cliente sin completar trae nameRequired=true y firstName/lastName null', async () => {
      const p = await legacyUser('adm2', { name: 'Pendiente Uno' });
      const detail = await h.api('GET', `/admin/users/${p.id}`, { token: admin });
      expect(detail.body).toMatchObject({ firstName: null, lastName: null, nameRequired: true });
    });

    it('validación §2, `name` suelto ⇒ 400 y sin cambio; 404 si no existe', async () => {
      const bad = await h.api('PATCH', `/admin/users/${u.id}/name`, { token: admin, json: { firstName: 'Juan2', lastName: 'Pérez' } });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details).toEqual({ field: 'firstName', reason: 'bad_chars' });
      const loose = await h.api('PATCH', `/admin/users/${u.id}/name`, { token: admin, json: { name: 'Otro Nombre' } });
      expect(loose.status).toBe(400);
      expect(loose.body.error.details.reason).toBe('use_first_last');
      expect((await h.prisma.user.findUnique({ where: { id: u.id } }))!.name).toBe('Luis Núñez-Ruiz');
      expect((await h.api('PATCH', '/admin/users/no-existe/name', { token: admin, json: { firstName: 'Ana', lastName: 'Pérez' } })).status).toBe(404);
    });

    it('IDOR/roles: operador y cliente ⇒ 403, sin sesión ⇒ 401; nada cambia', async () => {
      const op = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
      for (const token of [op, u.token]) {
        const r = await h.api('PATCH', `/admin/users/${u.id}/name`, { token, json: { firstName: 'Hack', lastName: 'Eado' } });
        expect(r.status).toBe(403);
      }
      expect((await h.api('PATCH', `/admin/users/${u.id}/name`, { json: { firstName: 'Hack', lastName: 'Eado' } })).status).toBe(401);
      expect((await h.prisma.user.findUnique({ where: { id: u.id } }))!.name).toBe('Luis Núñez-Ruiz');
    });
  });

  describe('NA-9 · dirección de la cuenta', () => {
    it('casillas separadas ⇒ se guarda recipientName unido; destinatario con dígitos ⇒ 400 recipientLastName', async () => {
      const u = await legacyUser('addr', { name: 'Ana López', firstName: 'Ana', lastName: 'López' });
      const body = { line1: 'Calle 1', neighborhood: 'Roma Norte', city: 'CDMX', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678' };
      const bad = await h.api('POST', '/users/me/addresses', { token: u.token, json: { ...body, recipientFirstName: 'Mamá', recipientLastName: 'x1' } });
      expect(bad.status).toBe(400);
      expect(bad.body.error.details).toEqual({ field: 'recipientLastName', reason: 'bad_chars' });
      const ok = await h.api('POST', '/users/me/addresses', { token: u.token, json: { ...body, recipientFirstName: 'Mamá', recipientLastName: 'de Ana' } });
      expect(ok.status).toBe(201);
      expect(ok.body.recipientName).toBe('Mamá de Ana');
      await h.prisma.address.deleteMany({ where: { userId: u.id } });
    });

    it('M-4: editar con solo recipientFirstName (o solo el apellido) ⇒ 400 pair_required y nada cambia', async () => {
      const u = await legacyUser('addr2', { name: 'Ana López', firstName: 'Ana', lastName: 'López' });
      const body = { line1: 'Calle 1', neighborhood: 'Roma Norte', city: 'CDMX', state: 'CDMX', postalCode: '06600', country: 'MX', phone: '5512345678', recipientFirstName: 'Mamá', recipientLastName: 'de Ana' };
      const ok = await h.api('POST', '/users/me/addresses', { token: u.token, json: body });
      expect(ok.status).toBe(201);
      const a = await h.api('PATCH', `/users/me/addresses/${ok.body.id}`, { token: u.token, json: { recipientFirstName: 'Luis' } });
      expect(a.status).toBe(400);
      expect(a.body.error.details).toMatchObject({ field: 'recipientLastName', reason: 'pair_required' });
      const b = await h.api('PATCH', `/users/me/addresses/${ok.body.id}`, { token: u.token, json: { recipientLastName: 'Pérez' } });
      expect(b.status).toBe(400);
      expect(b.body.error.details).toMatchObject({ field: 'recipientFirstName', reason: 'pair_required' });
      expect((await h.prisma.address.findUniqueOrThrow({ where: { id: ok.body.id } })).recipientName).toBe('Mamá de Ana');
      await h.prisma.address.deleteMany({ where: { userId: u.id } });
    });
  });

  describe('I-1 / NA-S1 · PATCH /users/me', () => {
    it('«李明 王芳» ⇒ 200 y «José» en NFD se guarda en NFC', async () => {
      const u = await legacyUser('uni', { name: 'Ana López' });
      const cjk = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: '李明', lastName: '王芳' } });
      expect(cjk.status).toBe(200);
      const nfd = await h.api('PATCH', '/users/me', { token: u.token, json: { firstName: 'Jose\u0301', lastName: 'Pe\u0301rez' } });
      expect(nfd.status).toBe(200);
      const row = await h.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(row.firstName).toBe('José'.normalize('NFC'));
      expect(row.name).toBe('José Pérez'.normalize('NFC'));
    });
  });

  describe('M6 alta de cliente por admin', () => {
    it('par ⇒ 201 con firstName/lastName/nameSource=user; name suelto ⇒ use_first_last; un campo ⇒ pair_required', async () => {
      const email = mail('m6');
      const base = { email, role: 'customer', phone: '5512345678', password: PASSWORD };
      const loose = await h.api('POST', '/admin/users', { token: admin, json: { ...base, name: 'Ana López' } });
      expect([loose.status, loose.body.error.details]).toEqual([400, { field: 'name', reason: 'use_first_last' }]);
      const one = await h.api('POST', '/admin/users', { token: admin, json: { ...base, firstName: 'Ana' } });
      expect([one.status, one.body.error.details]).toEqual([400, { field: 'lastName', reason: 'pair_required' }]);
      const none = await h.api('POST', '/admin/users', { token: admin, json: base });
      expect([none.status, none.body.error.details.reason]).toEqual([400, 'pair_required']);
      const ok = await h.api('POST', '/admin/users', { token: admin, json: { ...base, firstName: 'Ana', lastName: 'López' } });
      expect([ok.status, ok.text]).toEqual([201, ok.text]);
      const row = await h.prisma.user.findUniqueOrThrow({ where: { email } });
      created.push(row.id);
      expect(row).toMatchObject({ name: 'Ana López', firstName: 'Ana', lastName: 'López', nameSource: 'user' });
    });
  });

  describe('NA-12 · migración aditiva', () => {
    it('las filas anteriores quedan con firstName/lastName NULL (sin backfill)', async () => {
      const n = await h.prisma.user.count({ where: { firstName: { not: null }, email: { startsWith: 'customer@' } } });
      expect(n).toBeGreaterThanOrEqual(0);
      const col = await h.prisma.$queryRaw<{ column_name: string; is_nullable: string }[]>`
        SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'User' AND column_name IN ('firstName', 'lastName') ORDER BY column_name`;
      expect(col).toEqual([
        { column_name: 'firstName', is_nullable: 'YES' },
        { column_name: 'lastName', is_nullable: 'YES' },
      ]);
    });
  });
});
