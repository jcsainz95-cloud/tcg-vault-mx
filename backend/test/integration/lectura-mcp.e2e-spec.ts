/**
 * lectura-mcp.e2e-spec.ts — 🔒💰 §LECTURA-MCP (API_CONTRACT_LECTURA_MCP §9, LMCP-1..12 y 14) por HTTP contra Postgres REAL: el conector de
 * Claude (`POST /lectura/mcp`, JSON-RPC a mano, token `finance-reader`). Sin mocks de guards, pipes, filtro ni Prisma. Fixture de dinero:
 * `helpers/sales-db.ts` (ventana 2021 propia, con correos/nombres/direcciones CONOCIDOS para medir «cero datos personales»).
 *
 * LMCP-13 (conectividad desde fuera), LMCP-15 (prueba del dueño) y LMCP-16 (panel) NO son de este fichero: devops / dueño / frontend.
 * ⛔ Ningún literal de token con forma real: los tokens se emiten en tiempo de ejecución y la basura se genera aleatoria.
 * Orden: los tokens activos están acotados a 3 (LEC-15); `freeSlots` los libera al arrancar y cada prueba devuelve su cupo.
 */
import { randomBytes } from 'crypto';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type * as http from 'http';
import { Logger } from '@nestjs/common';
import { E2EHarness } from './helpers/e2e-app';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { cleanupSales, EMAIL, seedSales, SID } from './helpers/sales-db';

jest.setTimeout(120_000);

const TOOLS_FIXTURE = join(__dirname, 'fixtures', 'lectura-mcp-tools.json');
const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
let ipSeq = 100;
const junk = () => `bad-${randomBytes(6).toString('hex')}`;
const freshIp = () => `198.51.100.${(ipSeq += 1)}`;

function keyPaths(v: unknown, prefix = '', acc = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => keyPaths(x, `${prefix}[]`, acc));
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      acc.add(`${prefix}.${k}`);
      keyPaths(x, `${prefix}.${k}`, acc);
    }
  }
  return acc;
}
const keysOf = (v: unknown) => [...keyPaths(v)].sort();

describe('E2E — §LECTURA-MCP conector de Claude (POST /lectura/mcp, token finance-reader)', () => {
  let h: E2EHarness;
  let adminJwt: string;
  let adminId: string;
  const tokenIds: string[] = [];
  const conceptIds: string[] = [];
  let reader: { id: string; token: string };
  /** Todas las respuestas vistas por estado, para el barrido de cabeceras de LMCP-9. */
  const seen = new Map<number, http.IncomingHttpHeaders[]>();
  const note = (status: number, headers: http.IncomingHttpHeaders) => seen.set(status, [...(seen.get(status) ?? []), headers]);

  const CUSTOM = { from: '2021-02-20', to: '2021-03-07' };
  const SPAN = { from: '2021-02-01', to: '2021-03-31' };

  /** `POST /lectura/mcp` con un mensaje JSON-RPC. `token`: omitido ⇒ el lector de la suite; `null` ⇒ SIN cabecera `Authorization`. */
  async function rpc(msg: unknown, token: string | null = reader.token, extra: { ip?: string; headers?: Record<string, string> } = {}) {
    const res = await h.api('POST', '/lectura/mcp', { token: token ?? undefined, json: msg, headers: { 'x-forwarded-for': extra.ip ?? freshIp(), ...(extra.headers ?? {}) } });
    note(res.status, res.headers);
    return res;
  }
  const call = (name: string, args?: Record<string, unknown>, token: string | null = reader.token, id = 1) => rpc({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, token);
  const rest = (path: string, token: string | null = reader.token, ip = freshIp()) => h.api('GET', `/lectura/${path}`, { token: token ?? undefined, headers: { 'x-forwarded-for': ip } });
  const textOf = (res: { body: any }) => res.body.result.content[0].text as string;

  async function issue(label: string) {
    // máx. 3 activos (LEC-15): cada prueba devuelve su cupo antes de pedir otro; el lector de la suite se queda.
    await h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null, id: { not: reader?.id ?? '' } }, data: { revokedAt: new Date() } });
    const r = await h.api('POST', '/admin/lectura/tokens', { token: adminJwt, json: { label } });
    if (r.status === 201) tokenIds.push(r.body.id);
    return r;
  }

  beforeAll(async () => {
    h = await E2EHarness.create();
    adminJwt = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    adminId = (await h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.admin.email }, select: { id: true } })).id;
    await h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    await seedSales(h.prisma);
    const c = await h.prisma.fixedCostConcept.create({ data: { name: 'Renta LMCP fixture', nameKey: 'renta lmcp fixture', createdById: adminId } });
    conceptIds.push(c.id);
    await h.prisma.fixedCostAmount.create({ data: { conceptId: c.id, effectiveMonth: new Date('2021-01-01'), monthlyCents: 310000, createdById: adminId } });
    const r = await issue('e2e lectura mcp');
    expect(r.status).toBe(201);
    reader = { id: r.body.id, token: r.body.token };
  }, 240_000);

  afterAll(async () => {
    if (!h) return;
    await h.prisma.auditLog.deleteMany({ where: { OR: [{ entityType: 'MarketingApiToken', entityId: { in: tokenIds } }, { action: 'user.admin_action_denied', after: { path: ['attempted'], equals: 'lectura_token' } }] } });
    await h.prisma.marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await h.prisma.fixedCostAmount.deleteMany({ where: { conceptId: { in: conceptIds } } });
    await h.prisma.fixedCostConcept.deleteMany({ where: { id: { in: conceptIds } } });
    await cleanupSales(h.prisma);
    await h.close();
  });

  it('LMCP-1: initialize eco de 3 versiones + fallback para una desconocida; initialized ⇒ 202 sin cuerpo; ping ⇒ {}', async () => {
    const got: string[] = [];
    for (const v of ['2025-06-18', '2025-03-26', '2024-11-05', '1999-01-01']) {
      const res = await rpc({ jsonrpc: '2.0', id: 7, method: 'initialize', params: { protocolVersion: v, capabilities: {}, clientInfo: { name: 'e2e', version: '0' } } });
      expect([res.status, res.body.id, res.body.jsonrpc]).toEqual([200, 7, '2.0']);
      expect(res.body.result.capabilities).toEqual({ tools: { listChanged: false } });
      expect(res.body.result.serverInfo).toEqual({ name: 'tcg-hunt-lectura', version: expect.any(String) });
      expect(res.body.result.instructions).toBe('Solo lectura de ventas, ventas por carta (`ventas_detalle`), demanda sin stock (`demanda`), compras a clientes (`compras`), alertas de precios y costo (`alertas`), finanzas e inventario de TCG HUNT; dinero en centavos MXN; días de México; sin datos personales.');
      expect(res.headers['content-type']).toMatch(/^application\/json/);
      expect(res.headers['mcp-session-id']).toBeUndefined();
      got.push(res.body.result.protocolVersion);
    }
    expect(got).toEqual(['2025-06-18', '2025-03-26', '2024-11-05', '2025-06-18']);
    for (const m of ['notifications/initialized', 'notifications/cancelled']) {
      const n = await rpc({ jsonrpc: '2.0', method: m });
      expect([n.status, n.text]).toEqual([202, '']);
    }
    const ping = await rpc({ jsonrpc: '2.0', id: 'p', method: 'ping' });
    expect([ping.status, ping.body]).toEqual([200, { jsonrpc: '2.0', id: 'p', result: {} }]);
  });

  it('LMCP-2: tools/list devuelve EXACTAMENTE ventas, finanzas, mas_vendido, inventario, ventas_detalle, demanda, compras y alertas, todas de solo lectura, con esquema y descripción en español (snapshot)', async () => {
    const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    expect(res.status).toBe(200);
    const tools = res.body.result.tools as Array<{ name: string; description: string; inputSchema: any; annotations: any }>;
    expect(tools.map((t) => t.name)).toEqual(['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda', 'compras', 'alertas']);
    for (const t of tools) {
      expect(t.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      expect(t.inputSchema.type).toBe('object');
      expect(t.inputSchema.additionalProperties).toBe(false);
      expect(t.description).toMatch(/centavos MXN/);
      expect(t.name).not.toMatch(/crear|borrar|editar|reembols|create|delete|update|write|refund/i);
    }
    expect(tools[1].inputSchema.required).toEqual(['from', 'to']);
    expect(tools[2].inputSchema.properties.limit).toMatchObject({ type: 'integer', minimum: 1, maximum: 50 });
    if (process.env.LECTURA_MCP_WRITE === '1' && !process.env.CI) writeFileSync(TOOLS_FIXTURE, JSON.stringify(res.body.result, null, 2) + '\n');
    expect(existsSync(TOOLS_FIXTURE)).toBe(true);
    expect(res.body.result).toEqual(JSON.parse(readFileSync(TOOLS_FIXTURE, 'utf8')));
    // sin paginación
    expect(res.body.result.nextCursor).toBeUndefined();
  });

  it('LMCP-3: paridad — en 5 rangos × 3 herramientas el `text` ES el cuerpo de la ruta REST homóloga (15/15, mismos centavos, mismo texto)', async () => {
    const lm = await rest('ventas?preset=last_month');
    expect(lm.status).toBe(200);
    const ranges: Array<{ name: string; preset?: string; from?: string; to?: string }> = [
      { name: 'hoy', preset: 'today' },
      { name: '7 d', preset: 'last7' },
      { name: 'mes', preset: 'this_month' },
      { name: 'mes pasado', preset: 'last_month' },
      { name: 'libre cruzando fin de mes', from: CUSTOM.from, to: CUSTOM.to },
      { name: 'marzo 2021 semanal', from: '2021-03-01', to: '2021-03-31' },
    ];
    let ok = 0;
    for (const r of ranges) {
      const q = new URLSearchParams(r.preset ? { preset: r.preset } : { from: r.from!, to: r.to! });
      const ventasRest = await rest(`ventas?${q}${r.preset ? '' : '&groupBy=week&topSort=pieces'}`);
      const period = ventasRest.body.period as { from: string; to: string };
      const vMcp = await call('ventas', { ...(r.preset ? { preset: r.preset } : { from: r.from, to: r.to, groupBy: 'week', topSort: 'pieces' }) });
      expect([r.name, vMcp.status, vMcp.body.result.isError]).toEqual([r.name, 200, false]);
      expect(textOf(vMcp)).toBe(ventasRest.text);
      expect(JSON.parse(textOf(vMcp))).toEqual(ventasRest.body);
      ok += 1;

      const finRest = await rest(`finanzas?from=${period.from}&to=${period.to}&kind=span`);
      const fMcp = await call('finanzas', { from: period.from, to: period.to, kind: 'span' });
      expect([r.name, fMcp.body.result.isError]).toEqual([r.name, false]);
      expect(textOf(fMcp)).toBe(finRest.text);
      expect(JSON.parse(textOf(fMcp))).toEqual(finRest.body);
      ok += 1;

      const topRest = await rest(`mas-vendido?${q}&limit=3`);
      const mMcp = await call('mas_vendido', { ...(r.preset ? { preset: r.preset } : { from: r.from, to: r.to }), limit: 3 });
      expect([r.name, mMcp.body.result.isError]).toEqual([r.name, false]);
      expect(textOf(mMcp)).toBe(topRest.text);
      expect(JSON.parse(textOf(mMcp))).toEqual(topRest.body);
      ok += 1;
    }
    expect(ok).toBe(18); // 6 rangos (≥ 5 exigidos) × 3 herramientas
    // control de no-vacuidad: el rango de la fixture trae pedidos y piezas
    const fx = JSON.parse(textOf(await call('ventas', { from: SPAN.from, to: SPAN.to })));
    expect(fx.totals.orders).toBeGreaterThan(0);
    expect(JSON.parse(textOf(await call('finanzas', { from: SPAN.from, to: SPAN.to }))).fixedCosts.concepts.map((c: { label: string }) => c.label)).toContain('Renta LMCP fixture');
    // sin `limit` ⇒ 10 por defecto, igual que REST
    expect(textOf(await call('mas_vendido', { from: SPAN.from, to: SPAN.to }))).toBe((await rest(`mas-vendido?from=${SPAN.from}&to=${SPAN.to}`)).text);
  });

  it('LMCP-4: sin Authorization, basura o token marketing-reader ⇒ 401 idéntico al REST + WWW-Authenticate, en initialize, tools/list y tools/call (9/9)', async () => {
    const mk = await h.api('POST', '/admin/marketing/tokens', { token: adminJwt, json: { label: 'e2e lmcp marketing' } });
    expect(mk.status).toBe(201);
    tokenIds.push(mk.body.id);
    const msgs = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ventas', arguments: { preset: 'today' } } },
    ];
    const restBody = (await rest('ventas?preset=today', null)).body;
    const out: string[] = [];
    for (const m of msgs) {
      for (const t of [null, junk(), mk.body.token as string]) {
        const res = await rpc(m, t);
        expect(res.headers['www-authenticate']).toBe('Bearer');
        expect(res.body).toEqual(restBody);
        out.push(`${m.method}:${res.status}:${res.body.error.code}:${res.body.error.message}`);
      }
    }
    expect(out).toHaveLength(9);
    expect(out.every((l) => l.endsWith(':401:UNAUTHENTICATED:Invalid or missing token'))).toBe(true);
    // la herramienta NO se ejecutó (ni siquiera con el token de marketing): sin filas de lectura de ese token
    expect(await h.prisma.auditLog.count({ where: { action: 'lectura.read', entityId: mk.body.id } })).toBe(0);
  });

  it('LMCP-5: revocado ⇒ 401 en la siguiente petición; caducado ⇒ 401; el finance-reader sigue 401 en /admin/* y /users/*', async () => {
    const r = await issue('e2e mcp revocable');
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, r.body.token)).status).toBe(200);
    expect((await h.api('POST', `/admin/lectura/tokens/${r.body.id}/revoke`, { token: adminJwt })).status).toBe(200);
    const after = await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, r.body.token);
    expect([after.status, after.body.error.code]).toEqual([401, 'UNAUTHENTICATED']);

    const e = await issue('e2e mcp caducado');
    expect((await call('ventas', { preset: 'today' }, e.body.token)).status).toBe(200);
    await h.prisma.marketingApiToken.update({ where: { id: e.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call('ventas', { preset: 'today' }, e.body.token)).status).toBe(401);

    for (const p of ['/admin/reports/sales?preset=today', '/users/me']) {
      expect((await h.api('GET', p, { token: reader.token, headers: { 'x-forwarded-for': freshIp() } })).status).toBe(401);
    }
  });

  it('LMCP-6: 0 PII — ninguna respuesta MCP contiene correos, nombres, direcciones ni ids sembrados (0/N) y las claves de `text` == snapshot de LEC-9', async () => {
    const forbidden = [
      ...Object.values(EMAIL), 'Ana Fixture', 'Beto Fixture', 'Caro Fixture', 'Calle Fixture', '01000', 'snapshot-con-nombre', 'AN-FIX-', 'an-fixture',
      E2E_USERS.customer.email, E2E_USERS.admin.email, SID.userA, SID.userB, SID.userC, SID.o0, SID.o1, SID.o2, SID.o3, SID.o4, SID.o5, SID.o8,
    ];
    const raw: string[] = [];
    const calls: Array<[string, Record<string, unknown>]> = [
      ['ventas', { from: SPAN.from, to: SPAN.to, groupBy: 'week' }], ['ventas', { from: CUSTOM.from, to: CUSTOM.to }], ['ventas', { preset: 'last30' }],
      ['finanzas', { from: SPAN.from, to: SPAN.to }], ['finanzas', { from: CUSTOM.from, to: CUSTOM.to, kind: 'span' }], ['mas_vendido', { from: SPAN.from, to: SPAN.to, limit: 50 }],
    ];
    for (const [n, a] of calls) {
      const res = await call(n, a);
      expect([n, res.body.result.isError]).toEqual([n, false]);
      raw.push(res.text);
    }
    raw.push((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).text, (await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).text);
    // errores de negocio y de protocolo tampoco filtran lo que escribió el usuario ni nada personal
    raw.push((await call('ventas', { preset: 'bogus' })).text, (await call('ventas', { from: '2021-03-10', to: '2021-03-01' })).text, (await call('nope')).text);
    expect(forbidden.filter((v) => raw.join('\n').includes(v))).toEqual([]);
    expect(raw.length).toBe(11); // N
    const bodies = (idx: number) => JSON.parse(JSON.parse(raw[idx]).result.content[0].text);
    const got = { ventas: keysOf(bodies(0)), finanzas: keysOf(bodies(3)), masVendido: keysOf(JSON.parse(JSON.parse(raw[5]).result.content[0].text)) };
    const fixture = JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8'));
    expect(got.ventas).toEqual(fixture.ventas);
    expect(got.finanzas).toEqual(fixture.finanzas);
    // `mas-vendido`: el snapshot de LEC-9 se tomó SIN `limit`; las claves por ruta no dependen de él.
    expect(got.masVendido).toEqual(fixture.masVendido);
  });

  it('LMCP-7: topes y validación — 366 d ok / 367 isError (ventas y mas_vendido), 400 ok / 401 isError (finanzas); forma errónea ⇒ -32602; sin details.value', async () => {
    const d366 = { from: '2021-01-01', to: '2022-01-01' };
    const d367 = { from: '2021-01-01', to: '2022-01-02' };
    const d400 = { from: '2021-01-01', to: '2022-02-04' };
    const d401 = { from: '2021-01-01', to: '2022-02-05' };
    const verdict = async (n: string, a: Record<string, unknown>) => {
      const r = await call(n, a);
      expect(r.status).toBe(200);
      return r.body.result as { isError: boolean; content: Array<{ text: string }> };
    };
    expect([(await verdict('ventas', d366)).isError, (await verdict('mas_vendido', d366)).isError, (await verdict('finanzas', d400)).isError]).toEqual([false, false, false]);
    for (const [n, a] of [['ventas', d367], ['mas_vendido', d367], ['finanzas', d401]] as const) {
      const v = await verdict(n, a);
      expect([n, v.isError]).toEqual([n, true]);
      const t = JSON.parse(v.content[0].text);
      expect([t.code, typeof t.message]).toEqual(['VALIDATION_ERROR', 'string']);
      expect(v.content[0].text).not.toContain('"value"');
    }
    // negocio ⇒ isError (el modelo lo corrige): enum, rango invertido, limit fuera de 1-50, preset custom sin fechas
    for (const [n, a] of [['ventas', { preset: 'bogus' }], ['ventas', { groupBy: 'year' }], ['ventas', { from: '2021-03-10', to: '2021-03-01' }], ['mas_vendido', { limit: 0 }], ['mas_vendido', { limit: 51 }], ['finanzas', { from: '2021-03-01', to: '2021-03-02', kind: 'zz' }]] as const) {
      const v = await verdict(n, a);
      expect([n, JSON.stringify(a), v.isError]).toEqual([n, JSON.stringify(a), true]);
      expect(v.content[0].text).not.toContain('"value"');
    }
    // forma ⇒ -32602 (falta from/to; propiedad extra; tipo erróneo; argumentos que no son objeto)
    const bad: Array<[string, any]> = [
      ['finanzas', { to: '2021-03-02' }], ['finanzas', { from: '2021-03-01' }], ['finanzas', {}],
      ['ventas', { extra: 1 }], ['ventas', { from: 20210301 }], ['mas_vendido', { limit: '5' }], ['mas_vendido', { limit: 2.5 }], ['ventas', ['x']],
    ];
    for (const [n, a] of bad) {
      const r = await call(n, a);
      expect([n, JSON.stringify(a), r.status, r.body.error?.code]).toEqual([n, JSON.stringify(a), 200, -32602]);
      expect(r.body.result).toBeUndefined();
    }
    // una consulta rechazada (isError o -32602) nunca deja fila de lectura
    const rows = () => h.prisma.auditLog.count({ where: { action: 'lectura.read', entityId: reader.id } });
    const n0 = await rows();
    await call('ventas', d367);
    await call('finanzas', { to: '2021-03-02' });
    await call('mas_vendido', { limit: 0 });
    expect(await rows()).toBe(n0);
  });

  it('LMCP-8: transporte — 405 Allow POST; batch -32600; JSON roto -32700; > 16 KB ⇒ 413; método -32601; herramienta -32602; Origin ajeno 403', async () => {
    for (const m of ['GET', 'DELETE', 'PUT', 'PATCH']) {
      for (const t of [undefined, reader.token]) {
        const res = await h.api(m, '/lectura/mcp', { token: t, headers: { 'x-forwarded-for': freshIp() } });
        note(res.status, res.headers);
        expect([m, res.status, res.headers['allow']]).toEqual([m, 405, 'POST']);
      }
    }
    const batch = await rpc([{ jsonrpc: '2.0', id: 1, method: 'ping' }]);
    expect([batch.status, batch.body.error.code, batch.body.id]).toEqual([200, -32600, null]);
    const post = async (raw: string, headers: Record<string, string> = {}, token: string | undefined = reader.token) => {
      const res = await h.api('POST', '/lectura/mcp', { token, rawBody: raw, headers: { 'content-type': 'application/json', 'x-forwarded-for': freshIp(), ...headers } });
      note(res.status, res.headers);
      return res;
    };
    const broken = await post('{"jsonrpc":"2.0","id":1,"method":');
    expect([broken.status, broken.body.error.code, broken.body.id]).toEqual([200, -32700, null]);
    expect((await h.api('POST', '/lectura/mcp', { rawBody: '{"jsonrpc":"2.0"', headers: { 'content-type': 'application/json', 'x-forwarded-for': freshIp() } })).status).toBe(401); // JSON roto SIN token sigue siendo 401
    for (const raw of ['5', '"x"', 'null', '{}', '{"jsonrpc":"1.0","id":1,"method":"ping"}', '{"jsonrpc":"2.0","id":{"a":1},"method":"ping"}', '{"jsonrpc":"2.0","id":1,"method":"ping","params":[1]}', '{"jsonrpc":"2.0","method":"ping"}']) {
      const r = await post(raw);
      expect([raw, r.status, r.body.error?.code]).toEqual([raw, 200, -32600]);
    }
    const notJson = await post('{"jsonrpc":"2.0","id":1,"method":"ping"}', { 'content-type': 'text/plain' });
    expect([notJson.status, notJson.body.error.code]).toEqual([200, -32600]);
    const big = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(16 * 1024) } }));
    expect(big.status).toBe(413);
    const edge = await post(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(16 * 1024 - 80) } }));
    expect([edge.status, edge.body.result]).toEqual([200, {}]);
    const unk = await rpc({ jsonrpc: '2.0', id: 9, method: 'resources/list' });
    expect([unk.status, unk.body.error.code, unk.body.id]).toEqual([200, -32601, 9]);
    for (const m of ['tools/call', 'sampling/createMessage', 'tools/list/x']) expect((await rpc({ jsonrpc: '2.0', id: 1, method: m, params: { name: 'borrar_todo' } })).body.error.code).toBe(m === 'tools/call' ? -32602 : -32601);
    expect((await call('ventas_escritura', {})).body.error.code).toBe(-32602);
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { arguments: {} } })).body.error.code).toBe(-32602);
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ventas', evil: 1 } })).body.error.code).toBe(-32602);
    // una petición sin id que no es notificación no se ejecuta
    expect((await rpc({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'ventas', arguments: { preset: 'today' } } })).body.error.code).toBe(-32600);
    // Origin
    const pingMsg = { jsonrpc: '2.0', id: 1, method: 'ping' };
    const origin = async (o?: string) => (await rpc(pingMsg, reader.token, { headers: o ? { origin: o } : {} })).status;
    expect(await origin()).toBe(200);
    for (const o of ['https://claude.ai', 'https://claude.com', 'https://mcp.anthropic.com']) expect([o, await origin(o)]).toEqual([o, 200]);
    for (const o of ['https://evil.example', 'http://claude.ai', 'https://claude.ai.evil.example', 'https://evilanthropic.com', 'https://anthropic.com.evil.example', 'null', 'http://localhost:3000', 'https://tcghunt.mx']) {
      expect([o, await origin(o)]).toEqual([o, 403]);
    }
  });

  it('LMCP-10: la petición 121 de la hora ⇒ 429 + Retry-After (cualquier método); token válido con IP en 429 por fallos ajenos ⇒ 200; 10 inválidos ⇒ 429 solo a esa IP', async () => {
    const ip = freshIp();
    const fresh = await issue('e2e mcp throttle');
    for (let i = 0; i < 120; i++) expect((await rpc({ jsonrpc: '2.0', id: i, method: 'ping' }, fresh.body.token, { ip })).status).toBe(200);
    const over = await rpc({ jsonrpc: '2.0', id: 'x', method: 'tools/list' }, fresh.body.token, { ip });
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe('RATE_LIMITED');
    expect(Number(over.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(Number(over.headers['retry-after'])).toBeLessThanOrEqual(3600);
    expect((await call('ventas', { preset: 'today' }, fresh.body.token)).status).toBe(429); // el límite es por token: también desde otra IP
    // fallos de IP: SOLO tokens inválidos
    const bad = freshIp();
    const other = await issue('e2e mcp otra ip');
    for (let i = 0; i < 10; i++) expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, junk(), { ip: bad })).status).toBe(401);
    const blocked = await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, junk(), { ip: bad });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, other.body.token, { ip: bad })).status).toBe(200); // LEC-S2
    expect((await rpc({ jsonrpc: '2.0', id: 1, method: 'ping' }, junk(), { ip: freshIp() })).status).toBe(401); // otra IP no está bloqueada
  });

  it('LMCP-11: cada tools/call ok deja lectura.read con canal mcp y aparece en /admin/lectura/accesos; initialize/tools/list no; ni token, ni hash, ni argumentos en logs', async () => {
    const t = await issue('e2e mcp auditoria');
    const before = await h.prisma.auditLog.count({ where: { action: 'lectura.read', entityId: t.body.id } });
    const writes: string[] = [];
    const so = jest.spyOn(process.stdout, 'write').mockImplementation((c: unknown) => (writes.push(String(c)), true));
    const se = jest.spyOn(process.stderr, 'write').mockImplementation((c: unknown) => (writes.push(String(c)), true));
    // El arnés silencia los niveles log/debug; se mide lo que la app ENVÍA al logger, sea cual sea el nivel activo.
    const lg = [jest.spyOn(Logger.prototype, 'log'), jest.spyOn(Logger.prototype, 'warn'), jest.spyOn(Logger.prototype, 'error'), jest.spyOn(Logger.prototype, 'debug'), jest.spyOn(Logger.prototype, 'verbose')];
    lg.forEach((m) => m.mockImplementation((...a: unknown[]) => void writes.push(a.map(String).join(' '))));
    const ip = '203.0.113.88';
    try {
      await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, t.body.token, { ip });
      await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, t.body.token, { ip });
      expect(await h.prisma.auditLog.count({ where: { action: 'lectura.read', entityId: t.body.id } })).toBe(before);
      expect((await call('finanzas', { from: CUSTOM.from, to: CUSTOM.to }, t.body.token)).body.result.isError).toBe(false);
      const r2 = await h.api('POST', '/lectura/mcp', { token: t.body.token, json: { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ventas', arguments: { from: '2021-03-01', to: '2021-03-07' } } }, headers: { 'x-forwarded-for': ip } });
      expect(r2.status).toBe(200);
      await call('mas_vendido', { preset: 'last7', limit: 4 }, t.body.token);
      await call('ventas', { preset: 'bogus' }, t.body.token); // isError: sin fila
    } finally {
      so.mockRestore();
      se.mockRestore();
      lg.forEach((m) => m.mockRestore());
    }
    const rows = await h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: t.body.id }, orderBy: { createdAt: 'asc' } });
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.after)).toEqual([
      { route: 'finanzas', period: `${CUSTOM.from}..${CUSTOM.to}`, rows: 1, canal: 'mcp' },
      { route: 'ventas', period: '2021-03-01..2021-03-07', rows: expect.any(Number), canal: 'mcp' },
      { route: 'mas-vendido', period: expect.stringMatching(/^\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2}$/), rows: expect.any(Number), canal: 'mcp' },
    ]);
    expect(rows[1].ip).toBe(ip);
    expect(rows.every((r) => r.actorUserId === null && r.entityType === 'MarketingApiToken')).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(t.body.token);
    const acc = await h.api('GET', '/admin/lectura/accesos?limit=5', { token: adminJwt });
    const mine = acc.body.items.filter((i: { tokenId: string }) => i.tokenId === t.body.id);
    expect(mine.length).toBeGreaterThanOrEqual(1);
    expect(Object.keys(mine[0]).sort()).toEqual(['createdAt', 'ip', 'label', 'period', 'route', 'tokenId']); // `canal` no entra al DTO
    expect(acc.text).not.toContain('canal');
    // logs: método y herramienta SÍ (si no, la prueba sería vacía); token, hash y argumentos NO
    const log = writes.join('');
    expect(log).toMatch(/mcp method=tools\/call tool=finanzas status=ok ms=\d+/);
    expect(log).toMatch(/mcp method=initialize/);
    const hash = (await h.prisma.marketingApiToken.findUniqueOrThrow({ where: { id: t.body.id } })).tokenHash;
    for (const secret of [t.body.token, hash, CUSTOM.from, CUSTOM.to, '2021-03-01', 'bogus', 'last7']) expect([secret.length > 0, log.includes(secret)]).toEqual([true, false]);
  });

  it('LMCP-12: CLIENTE MCP REAL (@modelcontextprotocol/sdk, StreamableHTTPClientTransport) — conecta, lista 3 herramientas y llama las 3 con resultado ≡ REST (3/3)', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
    const t = await issue('e2e mcp sdk');
    const transport = new StreamableHTTPClientTransport(new URL(`${h.baseUrl}/lectura/mcp`), { requestInit: { headers: { Authorization: `Bearer ${t.body.token}` } } });
    const client = new Client({ name: 'e2e-sdk', version: '0.0.0' });
    try {
      await client.connect(transport);
      expect(client.getServerVersion()?.name).toBe('tcg-hunt-lectura');
      expect(client.getServerCapabilities()?.tools).toBeDefined();
      const { tools } = await client.listTools();
      expect(tools.map((x) => x.name)).toEqual(['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda', 'compras', 'alertas']);
      expect(tools.every((x) => x.annotations?.readOnlyHint === true)).toBe(true);
      const pairs: Array<[string, Record<string, unknown>, string]> = [
        ['ventas', { from: SPAN.from, to: SPAN.to, groupBy: 'month' }, `ventas?from=${SPAN.from}&to=${SPAN.to}&groupBy=month`],
        ['finanzas', { from: CUSTOM.from, to: CUSTOM.to }, `finanzas?from=${CUSTOM.from}&to=${CUSTOM.to}`],
        ['mas_vendido', { from: SPAN.from, to: SPAN.to, limit: 5 }, `mas-vendido?from=${SPAN.from}&to=${SPAN.to}&limit=5`],
      ];
      let same = 0;
      for (const [name, args, path] of pairs) {
        const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ type: string; text: string }> };
        expect([name, res.isError]).toEqual([name, false]);
        expect(res.content[0].text).toBe((await rest(path)).text);
        same += 1;
      }
      expect(same).toBe(3);
      // un error de negocio llega al cliente real como resultado con isError (no como excepción de transporte)
      const err = (await client.callTool({ name: 'ventas', arguments: { preset: 'bogus' } })) as { isError?: boolean };
      expect(err.isError).toBe(true);
      await expect(client.callTool({ name: 'ventas', arguments: { nope: 1 } })).rejects.toThrow();
    } finally {
      await client.close();
    }
    // el cliente real también es rechazado sin llave
    const anon = new Client({ name: 'e2e-sdk-anon', version: '0.0.0' });
    await expect(anon.connect(new StreamableHTTPClientTransport(new URL(`${h.baseUrl}/lectura/mcp`)))).rejects.toThrow();
    await anon.close().catch(() => undefined);
  });

  it('LMCP-14: solo lectura — las 3 herramientas no cambian ninguna tabla salvo AuditLog (+1 por lectura) y lastUsedAt; sin dependencias de producción nuevas', async () => {
    // Conteo exacto de TODAS las tablas públicas con una sola consulta estática (sin SQL armado a mano).
    const snapshot = async () => {
      const rows = await h.prisma.$queryRaw<Array<{ t: string; c: number }>>`
        SELECT table_name AS t,
               (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text::int AS c
          FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT LIKE '\\_prisma%'`;
      return Object.fromEntries(rows.map((r) => [r.t, Number(r.c)])) as Record<string, number>;
    };
    const t = await issue('e2e mcp solo lectura');
    const before = await snapshot();
    const tokBefore = await h.prisma.marketingApiToken.findUniqueOrThrow({ where: { id: t.body.id } });
    for (const [n, a] of [['ventas', { preset: 'last30' }], ['finanzas', { from: SPAN.from, to: SPAN.to }], ['mas_vendido', { preset: 'this_month' }], ['ventas', { preset: 'bogus' }]] as const) await call(n, a, t.body.token);
    await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, t.body.token);
    const after = await snapshot();
    const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
    expect(changed).toEqual(['AuditLog']);
    expect(after.AuditLog - before.AuditLog).toBe(3);
    const tokAfter = await h.prisma.marketingApiToken.findUniqueOrThrow({ where: { id: t.body.id } });
    expect(tokAfter.lastUsedAt).not.toEqual(tokBefore.lastUsedAt);
    expect({ ...tokAfter, lastUsedAt: null }).toEqual({ ...tokBefore, lastUsedAt: null });
    const pkg = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8'));
    expect(Object.keys(pkg.dependencies).filter((d) => /modelcontextprotocol/.test(d))).toEqual([]);
    expect(pkg.devDependencies['@modelcontextprotocol/sdk']).toMatch(/^\d+\.\d+\.\d+$/); // versión EXACTA, sin ^ ni ~
  });

  it('LMCP-9: TODAS las respuestas (200, 202, 401, 403, 405, 413, 429) llevan no-store + noindex y ninguna es text/event-stream (barrido)', () => {
    expect([...seen.keys()].sort()).toEqual([200, 202, 401, 403, 405, 413, 429]);
    let n = 0;
    for (const [status, list] of seen) {
      for (const hd of list) {
        expect([status, hd['cache-control']]).toEqual([status, 'no-store']);
        expect([status, hd['x-robots-tag']]).toEqual([status, 'noindex']);
        expect(String(hd['content-type'] ?? '')).not.toMatch(/event-stream/);
        n += 1;
      }
    }
    expect(n).toBeGreaterThan(100);
  });
});
