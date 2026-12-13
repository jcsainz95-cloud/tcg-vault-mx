/**
 * card-show-contactos-orden.e2e-spec.ts — §CS-CONTACTOS-ORDEN (CSC-1..4, CSC-6) contra Postgres/Redis REALES. CSC-5 vive en `enum-query-axes`.
 * Propiedad: backend. Contrato: docs/API_CONTRACT_CS_CONTACTOS_Y_SSR.md §A.
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';

jest.setTimeout(60_000);

const RUN = `csc${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
const BASE = '/admin/card-show/contacts';

describe('§CS-CONTACTOS-ORDEN — backend (CSC-x)', () => {
  let h: E2EHarness;
  let admin: string;
  const em = (n: string): string => `${RUN}-${n}@csc.local`;
  // Fechas: T1 < T2 < T3; «tie» A y B comparten T2 exacto. Por nombre: Alfa, Beta, Gama, Zeta; por fecha desc: Alfa(T3), {Beta,Gama}(T2), Zeta(T1)… se construye abajo.
  const T = (d: number): Date => new Date(Date.UTC(2026, 10, d, 12, 0, 0));
  const spec: { n: string; first: string; at: Date }[] = [
    { n: 'z', first: `${RUN} Alfa`, at: T(1) }, // el más viejo, primero A-Z
    { n: 'b', first: `${RUN} Beta`, at: T(5) },
    { n: 'c', first: `${RUN} Gama`, at: T(5) }, // empate exacto con Beta
    { n: 'd', first: `${RUN} Zeta`, at: T(9) }, // el más nuevo, último A-Z
  ];
  const ids: Record<string, string> = {};
  const list = async (qs: string) => h.api('GET', `${BASE}?q=${RUN.toLowerCase()}${qs}`, { token: admin });
  const names = (res: { body: unknown }): string[] => ((res.body as { items: { name: string }[] }).items ?? []).map((i) => i.name);
  const csv = (qs: string) => h.api('GET', `${BASE}/export.csv?purpose=other&purposeNote=csc&q=${RUN.toLowerCase()}${qs}`, { token: admin });
  const csvEmails = (res: { text: string }): string[] => (res.text.match(/csc[a-z0-9]+-[a-z]@csc\.local/g) ?? []);

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    for (const s of spec) {
      const c = await h.prisma.cardShowContact.create({ data: { firstName: s.first, nameNorm: s.first.toLowerCase(), email: em(s.n), createdAt: s.at } });
      ids[s.n] = c.id;
    }
  }, 180_000);

  afterAll(async () => {
    if (!h) return;
    await h.prisma.cardShowContact.deleteMany({ where: { email: { contains: RUN } } });
    await h.close();
  });

  const byDateDesc = (): string[] => [...spec].sort((a, b) => b.at.getTime() - a.at.getTime() || ids[a.n].localeCompare(ids[b.n])).map((s) => s.first);
  const byName = (): string[] => [...spec].sort((a, b) => a.first.toLowerCase().localeCompare(b.first.toLowerCase()) || ids[a.n].localeCompare(ids[b.n])).map((s) => s.first);

  it('CSC-1 sin sort: firstRegisteredAt desc, id como desempate; 10 lecturas iguales', async () => {
    const first = names(await list(''));
    expect(first).toEqual(byDateDesc());
    expect(first).not.toEqual(byName()); // el fixture discrimina
    for (let i = 0; i < 10; i++) expect(names(await list(''))).toEqual(first);
    expect(names(await list('&sort=recent'))).toEqual(first);
  });

  it('CSC-2 sort=name reproduce el orden anterior (nameNorm asc, luego id)', async () => {
    expect(names(await list('&sort=name'))).toEqual(byName());
  });

  it('CSC-3 el orden se aplica antes de paginar, con fechas iguales sin saltos ni repetidos', async () => {
    for (const sort of ['recent', 'name']) {
      const got: string[] = [];
      for (const page of [1, 2, 3, 4]) got.push(...names(await list(`&sort=${sort}&pageSize=1&page=${page}`)));
      expect(got).toEqual(sort === 'recent' ? byDateDesc() : byName());
      expect(new Set(got).size).toBe(4);
    }
  });

  it('CSC-4 sort inválido 400 {field, allowed}; vacío o espacio 200 recent; repetido 400', async () => {
    const bad = await list('&sort=basura');
    expect(bad.status).toBe(400);
    expect((bad.body as { error: { details: Record<string, unknown> } }).error.details).not.toHaveProperty('value'); // sin eco en details (el `message` lo acota `parseEnumFilter`, como el resto de ejes)
    expect(bad.body).toMatchObject({ error: { code: 'VALIDATION_ERROR', details: { field: 'sort', allowed: ['recent', 'name'] } } });
    for (const v of ['', '%20']) {
      const r = await list(`&sort=${v}`);
      expect(r.status).toBe(200);
      expect(names(r)).toEqual(byDateDesc());
    }
    expect((await list('&sort=recent&sort=name')).status).toBe(400);
    expect((await csv('&sort=basura')).status).toBe(400);
  });

  it('CSC-6 el CSV trae el mismo orden que la tabla para ambos sort; purpose sigue obligatorio y auditado', async () => {
    for (const sort of ['', '&sort=recent', '&sort=name']) {
      const l = await list(sort);
      const c = await csv(sort);
      expect(c.status).toBe(200);
      const fromList = names(l).map((nm) => spec.find((s) => s.first === nm)!.n);
      expect(csvEmails(c)).toEqual(fromList.map((n) => em(n)));
    }
    const noPurpose = await h.api('GET', `${BASE}/export.csv?q=${RUN.toLowerCase()}`, { token: admin });
    expect(noPurpose.status).toBe(400);
    const audit = await h.prisma.auditLog.findFirst({ where: { action: 'card_show.contacts_export' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(audit?.after)).toContain('"sort"');
    expect(JSON.stringify(audit?.after)).not.toContain(RUN);
  });
});
