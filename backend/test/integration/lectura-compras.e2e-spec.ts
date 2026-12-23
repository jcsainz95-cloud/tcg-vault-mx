/**
 * lectura-compras.e2e-spec.ts — 🔒 §LECTURA-2 lote D (API_CONTRACT_LECTURA_2D §6, D-1..D-8) por HTTP contra Postgres REAL, sin mocks
 * de guards, pipes, filtro ni Prisma. Las solicitudes se montan por Prisma (el estado se puede montar; la conducta se prueba por la
 * puerta). El universo de `compras` es TODA la tabla: las solicitudes de otras suites se apartan (cerradas fuera de la ventana)
 * mientras corre y se devuelven al terminar. `zzsent…` = dato personal inventado: no puede salir por ningún lado.
 */
import { randomBytes, randomUUID } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Logger } from '@nestjs/common';
import { Prisma, SellRequestStatus } from '@prisma/client';
import { createWshWorld, type WshCard, type WshPerson, type WshWorld } from './helpers/wishlist-db';
import { pinBuylistEsDialsOff } from './helpers/buylist-es-dials';
import { toMexicoCityDateKey } from '../../src/common/business-days';
import { mxDayStart } from '../../src/modules/spend-alerts/mx-day';
import { SettingKey } from '../../src/modules/settings/settings.constants';
import { BuylistSweepJobService } from '../../src/jobs/buylist-sweep.service';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_CARDS, E2E_USERS } from '../../prisma/e2e-fixtures';

jest.setTimeout(300_000);

const KEYS_FIXTURE = join(__dirname, 'fixtures', 'lectura-keys.json');
const RUN = randomBytes(3).toString('hex');
const SENT = `zzsent${RUN}`;
const DAY = 86_400_000;
const STATUSES = Object.values(SellRequestStatus);
const CLOSED: SellRequestStatus[] = ['pagada', 'rechazada', 'abandonada', 'expirada'];
const GRUPOS = {
  sin_compra: ['rechazada', 'abandonada', 'expirada'],
  pagadas: ['pagada'],
  cliente: ['por_responder_cambio', 'por_aceptar', 'por_entregar_en_persona', 'por_enviar'],
  por_pagar: ['por_pagar'],
  tienda: ['por_ofertar', 'por_mandar_guia', 'por_revisar'],
  en_camino: ['aviso_de_envio', 'en_transito'],
} as const;
let ipSeq = 0;
const freshIp = () => `198.51.${150 + Math.floor(ipSeq / 250)}.${(ipSeq++ % 250) + 1}`;

type Row = Record<string, any>;
type Line = Partial<Prisma.SellRequestItemUncheckedCreateWithoutSellRequestInput>;
type Req = Partial<Prisma.SellRequestUncheckedCreateInput> & { lines?: Line[] };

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
const strip = ({ calculadoEn: _c, ...x }: any) => x;

/** El día civil de México de hace `n` días (`YYYY-MM-DD`). */
const ymdAgo = (n: number) => new Date(Date.parse(`${toMexicoCityDateKey(new Date())}T00:00:00.000Z`) - n * DAY).toISOString().slice(0, 10);
/** Instante a las `hh:mm` de México de hace `n` días. */
const at = (n: number, minutes = 12 * 60) => new Date(mxDayStart(ymdAgo(n)).getTime() + minutes * 60_000);
/** Primer día de la ventana: día 1 (México) de hace 11 meses. */
function windowStart(): string {
  const [y, m] = toMexicoCityDateKey(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - 11, 1)).toISOString().slice(0, 10);
}

describe('E2E — §LECTURA-2 lote D: compras', () => {
  let w: WshWorld;
  let reader: string;
  let card: WshCard;
  const tokenIds: string[] = [];
  const mine: string[] = [];
  let parked: { id: string; status: SellRequestStatus; createdAt: Date }[] = [];

  const get = (qs = '', token: string | undefined = reader) => w.h.api('GET', `/lectura/compras${qs ? `?${qs}` : ''}`, { token, headers: { 'x-forwarded-for': freshIp() } });
  const other = (path: string) => w.h.api('GET', `/lectura/${path}`, { token: reader, headers: { 'x-forwarded-for': freshIp() } });
  const rpc = (json: unknown, token = reader) => w.h.api('POST', '/lectura/mcp', { token, headers: { 'x-forwarded-for': freshIp() }, json: json as never });
  const mcp = (args: Record<string, unknown> = {}, name = 'compras') => rpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  const ok = async () => {
    const res = await get();
    expect([res.status, res.status === 200 ? '' : res.text]).toEqual([200, '']);
    return res.body as { calculadoEn: string; cerradasDesde: string; grupos: Row[]; porEstado: Row[] };
  };
  type Out = Awaited<ReturnType<typeof ok>>;
  const grupo = (o: Out, g: string) => o.grupos.find((x) => x.grupo === g)!;
  const estado = (o: Out, s: string) => o.porEstado.find((x) => x.estado === s)!;
  const motivo = (o: Out, g: string, m: string) => grupo(o, g).motivos.find((x: Row) => x.motivo === m)!;
  /** `grupo.motivo` → solicitudes, solo los que no son 0. */
  const filled = (o: Out) =>
    Object.fromEntries(o.grupos.flatMap((g) => g.motivos.filter((m: Row) => m.solicitudes > 0).map((m: Row) => [`${g.grupo}.${m.motivo}`, m.solicitudes])));
  const filledStates = (o: Out) => Object.fromEntries(o.porEstado.filter((e) => e.solicitudes > 0).map((e) => [e.estado, e.solicitudes]));

  const seller = () => w.customer();
  const line = (over: Line = {}): Line => ({ cardId: card.id, productType: 'raw', rawCondition: 'NM', itemStatus: 'cotizada', ...over });
  /** Línea comprada y aprobada del ciclo de oferta. */
  const bought = (offered: number, market: number, over: Line = {}) =>
    line({ itemStatus: 'aprobada', quotedPriceCents: offered, marketMxnCents: market, offerDecision: 'buy', offeredPriceCents: offered, offerMarketMxnCents: market, ...over });
  const sent = (gross: number, fee = 0, over: Req = {}): Req => ({ offerState: 'sent', offerSentAt: at(3), offerGrossCents: gross, offerShippingFeeCents: fee, offerNetCents: Math.max(0, gross - fee), ...over });
  /** Pagable en el ciclo de oferta (sigue en `verificacion`, como lo deja el flujo real). */
  const payable = (gross: number, fee = 0, over: Req = {}): Req =>
    sent(gross, fee, { status: 'verificacion', receivedAt: at(2), verifiedAt: at(1), approvedTotalCents: gross, quotedTotalCents: gross, lines: [bought(gross, gross * 2)], ...over });

  async function mk(who: WshPerson, { lines, ...data }: Req = {}) {
    const r = await w.h.prisma.sellRequest.create({
      data: { userId: who.id, status: 'cotizada', ...data, ...(lines ? { items: { create: lines as never } } : {}) } as never,
    });
    mine.push(r.id);
    return r.id;
  }
  async function wipe() {
    await w.h.prisma.sellRequest.deleteMany({ where: { id: { in: mine } } });
    mine.length = 0;
  }

  beforeAll(async () => {
    w = await createWshWorld();
    card = await w.card();
    parked = await w.h.prisma.sellRequest.findMany({ select: { id: true, status: true, createdAt: true } });
    await w.h.prisma.sellRequest.updateMany({ where: { id: { in: parked.map((p) => p.id) } }, data: { status: 'expirada', createdAt: new Date('2000-01-01T12:00:00.000Z') } });
    await w.h.prisma.marketingApiToken.updateMany({ where: { scope: 'finance-reader', revokedAt: null }, data: { revokedAt: new Date() } });
    const r = await w.h.api('POST', '/admin/lectura/tokens', { token: w.adminToken, json: { label: 'e2e compras' } });
    expect(r.status).toBe(201);
    reader = r.body.token;
    tokenIds.push(r.body.id);
  });

  beforeEach(wipe);

  afterAll(async () => {
    if (!w) return;
    await wipe();
    for (const p of parked) await w.h.prisma.sellRequest.updateMany({ where: { id: p.id }, data: { status: p.status, createdAt: p.createdAt } });
    await w.h.prisma.auditLog.deleteMany({ where: { entityType: 'MarketingApiToken', entityId: { in: tokenIds } } });
    await w.h.prisma.marketingApiToken.deleteMany({ where: { id: { in: tokenIds } } });
    await w.close();
  });

  it('D-1: tools/list = 8 solo lectura, 1.5.0; la description dice lo del contrato; MCP ≡ REST; sin parámetros; auditoría; 401', async () => {
    const who = await seller();
    await mk(who, payable(50_000, 18_000));
    const list = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const tools = list.body.result.tools as any[];
    expect(tools.map((t) => t.name)).toEqual(['ventas', 'finanzas', 'mas_vendido', 'inventario', 'ventas_detalle', 'demanda', 'compras', 'alertas']);
    expect(tools.every((t) => t.annotations.readOnlyHint === true && t.inputSchema.additionalProperties === false)).toBe(true);
    expect(tools[6].inputSchema.properties).toEqual({});
    for (const say of ['creadas', '`ventas`', 'grupo `por_pagar`', 'no en el estado `aprobada`', '`porPagarCents`', 'antes de revisar', '`null`', '`pocosVendedores`']) {
      expect(tools[6].description).toContain(say);
    }
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init.body.result.serverInfo.version).toBe('1.5.0');
    expect(init.body.result.instructions).toContain('`compras`');

    const rest = await ok();
    expect([rest.cerradasDesde, rest.grupos.length, rest.porEstado.length]).toEqual([windowStart(), 6, 11]);
    expect(rest.grupos.map((g) => [g.grupo, g.motivos.map((m: Row) => m.motivo)])).toEqual(Object.entries(GRUPOS).map(([g, m]) => [g, [...m]]));
    expect(rest.porEstado.map((e) => e.estado)).toEqual(STATUSES);
    for (const g of rest.grupos) for (const m of g.motivos) expect([m.motivo, 'antiguedad' in m]).toEqual([m.motivo, g.grupo !== 'sin_compra' && g.grupo !== 'pagadas']);
    const res = await mcp();
    expect(res.body.result.isError).toBe(false);
    expect(strip(JSON.parse(res.body.result.content[0].text))).toEqual(strip(rest));
    // REST ignora cualquier parámetro; MCP rechaza cualquiera.
    const ignored = await get('userId=x&from=2001-01-01&limit=1&limit=2');
    expect([ignored.status, strip(ignored.body)]).toEqual([200, strip(rest)]);
    for (const args of [{ userId: who.id }, { from: '2001-01-01' }, { limit: 1 }]) {
      const bad = await mcp(args);
      expect([args, bad.body.error?.code]).toEqual([args, -32602]);
    }

    const audit = await w.h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] }, orderBy: { createdAt: 'desc' }, take: 3 });
    const period = toMexicoCityDateKey(new Date());
    expect(audit.map((a) => a.after)).toEqual([
      { route: 'compras', period, rows: 6 },
      { route: 'compras', period, rows: 6, canal: 'mcp' },
      { route: 'compras', period, rows: 6 },
    ]);

    const mkt = await w.h.api('POST', '/admin/marketing/tokens', { token: w.adminToken, json: { label: 'e2e compras marketing' } });
    tokenIds.push(mkt.body.id);
    const revoked = await w.h.api('POST', '/admin/lectura/tokens', { token: w.adminToken, json: { label: 'e2e compras revocada' } });
    tokenIds.push(revoked.body.id);
    await w.h.prisma.marketingApiToken.update({ where: { id: revoked.body.id }, data: { revokedAt: new Date() } });
    for (const t of [mkt.body.token, w.adminToken, who.token, revoked.body.token, undefined]) {
      const bad = await w.h.api('GET', '/lectura/compras', { token: t, headers: { 'x-forwarded-for': freshIp() } });
      expect(bad.status).toBe(401);
    }
  });

  /** Cada fila de la tabla de §2 (y sus bordes de precedencia): estado crudo → `grupo.motivo`. */
  function cases(): [string, SellRequestStatus, string, Req][] {
    const liveRev = (over: Line = {}) => bought(40_000, 90_000, { itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: 30_000, revisionProposedAt: at(1), ...over });
    return [
      ['rechazada', 'rechazada', 'sin_compra.rechazada', { status: 'rechazada' }],
      ['abandonada con baja pendiente', 'abandonada', 'sin_compra.abandonada', { status: 'abandonada', lines: [liveRev()] }],
      ['expirada', 'expirada', 'sin_compra.expirada', { status: 'expirada', adjustmentSentAt: at(2) }],
      ['pagada', 'pagada', 'pagadas.pagada', { status: 'pagada', receivedAt: at(5), verifiedAt: at(4), approvedTotalCents: 1, payoutNetCents: 1 }],
      ['cotizada', 'cotizada', 'tienda.por_ofertar', {}],
      ['cotizada con oferta sin autorizar', 'cotizada', 'tienda.por_ofertar', { offerState: 'pending_authorization', offerGrossCents: 100, offerNetCents: 100 }],
      ['cotizada con oferta cancelada', 'cotizada', 'tienda.por_ofertar', { offerState: 'cancelled', offerSentAt: at(9) }],
      ['ofertada', 'ofertada', 'cliente.por_aceptar', sent(100, 0, { status: 'ofertada' })],
      ['aceptada en persona (aunque avise envío)', 'aceptada', 'cliente.por_entregar_en_persona', { status: 'aceptada', deliveryMode: 'in_person', sellerShippedDeclaredAt: at(1) }],
      ['aceptada con aviso de envío y sin guía', 'aceptada', 'en_camino.aviso_de_envio', { status: 'aceptada', sellerShippedDeclaredAt: at(1) }],
      ['aceptada con aviso de envío y guía', 'aceptada', 'en_camino.aviso_de_envio', { status: 'aceptada', guideSentAt: at(2), sellerShippedDeclaredAt: at(1) }],
      ['aceptada sin guía', 'aceptada', 'tienda.por_mandar_guia', { status: 'aceptada' }],
      ['aceptada con guía', 'aceptada', 'cliente.por_enviar', { status: 'aceptada', guideSentAt: at(1) }],
      ['aceptada con «pending» huérfano', 'aceptada', 'tienda.por_mandar_guia', { status: 'aceptada', lines: [liveRev({ itemStatus: 'aprobada' })] }],
      ['en tránsito', 'en_transito', 'en_camino.en_transito', { status: 'en_transito', shipmentConfirmedAt: at(1) }],
      ['recibida', 'recibida', 'tienda.por_revisar', { status: 'recibida', receivedAt: at(1) }],
      ['verificación sin decidir', 'verificacion', 'tienda.por_revisar', sent(100, 0, { status: 'verificacion', receivedAt: at(2), verifiedAt: at(1), approvedTotalCents: 100, lines: [bought(100, 200), bought(100, 200, { itemStatus: 'verificacion' })] })],
      ['verificación sin nada aprobado', 'verificacion', 'tienda.por_revisar', { status: 'verificacion', receivedAt: at(2), verifiedAt: at(1) }],
      ['verificación pagable', 'verificacion', 'por_pagar.por_pagar', payable(100)],
      ['verificación con baja viva', 'verificacion', 'cliente.por_responder_cambio', sent(100, 0, { status: 'verificacion', receivedAt: at(2), verifiedAt: at(1), lines: [liveRev()] })],
      ['recibida con baja viva', 'recibida', 'cliente.por_responder_cambio', { status: 'recibida', lines: [liveRev()] }],
      ['verificación pagable con ajuste propuesto', 'verificacion', 'cliente.por_responder_cambio', { status: 'verificacion', receivedAt: at(2), verifiedAt: at(1), approvedTotalCents: 100, adjustmentSentAt: at(1) }],
      ['aprobada (vía heredada)', 'aprobada', 'por_pagar.por_pagar', { status: 'aprobada', approvedAt: at(1) }],
      ['aprobada con ajuste vivo', 'aprobada', 'cliente.por_responder_cambio', { status: 'aprobada', adjustmentSentAt: at(1) }],
      ['ofertada con ajuste (no aplica fuera de verificación/aprobada)', 'ofertada', 'cliente.por_aceptar', { status: 'ofertada', adjustmentSentAt: at(1) }],
    ];
  }

  it('D-2: los 11 estados y cada fila de §2 caen en UN solo grupo y motivo; Σ grupos = Σ porEstado', async () => {
    const who = await seller();
    for (const [name, status, where, data] of cases()) {
      await wipe();
      await mk(who, data);
      const o = await ok();
      expect([name, filled(o), filledStates(o)]).toEqual([name, { [where]: 1 }, { [status]: 1 }]);
      const [g] = where.split('.');
      expect([name, o.grupos.map((x) => x.solicitudes)]).toEqual([name, Object.keys(GRUPOS).map((k) => (k === g ? 1 : 0))]);
    }
    expect([...new Set(cases().map((c) => c[1]))].sort()).toEqual([...STATUSES].sort());
    await wipe();
    for (const c of cases()) await mk(who, c[3]);
    const all = await ok();
    const total = cases().length;
    expect(all.grupos.reduce((a, g) => a + g.solicitudes, 0)).toBe(total);
    expect(all.porEstado.reduce((a, e) => a + e.solicitudes, 0)).toBe(total);
    for (const g of all.grupos) expect([g.grupo, g.motivos.reduce((a: number, m: Row) => a + m.solicitudes, 0)]).toEqual([g.grupo, g.solicitudes]);
  });

  async function panelAll(qs: string) {
    const rows: Row[] = [];
    let total = 0;
    for (let page = 1; ; page++) {
      const r = await w.h.api('GET', `/admin/buylist?pageSize=3&page=${page}&${qs}`, { token: w.adminToken });
      expect([qs, r.status]).toEqual([qs, 200]);
      total = r.body.total;
      rows.push(...r.body.data);
      if (rows.length >= total || r.body.data.length === 0) return { total, rows };
    }
  }

  it('D-3: cuadra con el panel (total, montos, isPayable, payout.netCents, awaitingGuide); ventana de 12 meses y borde de mes a las 23:00 MX', async () => {
    const who = await seller();
    const desde = windowStart();
    const start = mxDayStart(desde);
    const thirteen = new Date(Date.now() - 400 * DAY);
    for (const c of cases()) await mk(who, { ...c[3], quotedTotalCents: c[3].quotedTotalCents ?? 700 });
    await mk(who, payable(90_000, 18_000, { approvedTotalCents: 60_000, lines: [bought(60_000, 100_000), bought(30_000, 80_000, { itemStatus: 'rechazada' })] }));
    // Cerradas fuera: hace 13 meses, y el último día del mes anterior a la ventana a las 23:00 de México (en UTC ya es día 1).
    await mk(who, { status: 'rechazada', quotedTotalCents: 11, createdAt: thirteen });
    await mk(who, { status: 'pagada', quotedTotalCents: 13, payoutNetCents: 13, createdAt: new Date(start.getTime() - 3600_000) });
    // Cerrada dentro (00:00 MX del primer día) y abierta de 13 meses dentro.
    await mk(who, { status: 'expirada', quotedTotalCents: 17, createdAt: start });
    await mk(who, { status: 'cotizada', quotedTotalCents: 19, createdAt: thirteen });

    const o = await ok();
    expect(o.cerradasDesde).toBe(desde);
    const from = `&from=${encodeURIComponent(start.toISOString())}`;
    let porPagarPanel = 0;
    let porPagarN = 0;
    for (const s of STATUSES) {
      const p = await panelAll(`status=${s}${CLOSED.includes(s) ? from : ''}`);
      const e = estado(o, s);
      const conOferta = p.rows.filter((r) => r.offerState === 'sent' && r.offerGrossCents != null);
      const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + f(r), 0);
      expect([s, e.solicitudes, e.cotizadoCents, e.conOferta, e.ofrecidoBrutoCents, e.ofrecidoNetoCents]).toEqual([
        s, p.total, sum(p.rows, (r) => r.quotedTotalCents), conOferta.length, sum(conOferta, (r) => r.offerGrossCents), sum(conOferta, (r) => r.offerNetCents ?? 0),
      ]);
      if (s === 'pagada') expect(e.pagadoCents).toBe(sum(p.rows, (r) => r.payoutNetCents ?? 0));
      else expect([s, e.pagadoCents]).toEqual([s, null]);
      // `por_pagar` = filas `isPayable` más las `aprobada` sin él, quitando las de `por_responder_cambio` (ajuste vivo).
      const owed = p.rows.filter((r) => (r.isPayable === true || r.status === 'aprobada') && r.adjustmentSentAt == null);
      if (s === 'verificacion' || s === 'aprobada') expect([s, e.porPagarCents]).toEqual([s, sum(owed, (r) => r.payout.netCents)]);
      else expect([s, e.porPagarCents, owed.length]).toEqual([s, null, 0]);
      porPagarPanel += sum(owed, (r) => r.payout.netCents);
      porPagarN += owed.length;
    }
    expect([grupo(o, 'por_pagar').solicitudes, grupo(o, 'por_pagar').porPagarCents]).toEqual([porPagarN, porPagarPanel]);
    expect(porPagarN).toBe(3); // control: hay pagables que medir
    // Las dos de fuera no suman en ningún lado; la de dentro y la abierta vieja, sí.
    expect([estado(o, 'rechazada').solicitudes, estado(o, 'pagada').solicitudes, estado(o, 'expirada').solicitudes]).toEqual([1, 1, 2]);
    expect(estado(o, 'cotizada').cotizadoCents).toBe(3 * 700 + 19);

    const awaiting = await panelAll('awaitingGuide=true');
    const yaAvisaron = awaiting.rows.filter((r) => r.sellerShippedDeclaredAt != null).length;
    expect(yaAvisaron).toBeGreaterThan(0);
    // La de «pending» huérfano cuenta aquí: no es una baja viva.
    expect(motivo(o, 'tienda', 'por_mandar_guia').solicitudes).toBe(awaiting.total - yaAvisaron);
  });

  it('D-4: parciales, baja aceptada, oferta cancelada o sin autorizar, pagada sin monto, línea sin precio y sin mercado', async () => {
    const who = await seller();
    // Pagable con rechazo parcial y baja aceptada: 60 000 + 25 000 (bajada de 30 000) − 18 000.
    await mk(who, payable(110_000, 18_000, {
      quotedTotalCents: 120_000, approvedTotalCents: 85_000,
      lines: [
        bought(60_000, 100_000),
        bought(30_000, 90_000, { revisionState: 'accepted', approvedPriceCents: 25_000, revisedPriceCents: 25_000 }),
        bought(20_000, 50_000, { itemStatus: 'rechazada', rejectionCode: 'condition_mismatch' }),
      ],
    }));
    // Pagada: el SPEI (no `approvedTotalCents`); en la razón de oferta solo aceptadas y al precio pactado.
    await mk(who, sent(110_000, 18_000, {
      status: 'pagada', quotedTotalCents: 120_000, approvedTotalCents: 85_000, payoutNetCents: 66_000,
      lines: [
        bought(60_000, 100_000, { itemStatus: 'convertida_inventario' }),
        bought(30_000, 90_000, { revisionState: 'accepted', approvedPriceCents: 25_000 }),
        bought(20_000, 50_000, { itemStatus: 'rechazada' }),
      ],
    }));
    await mk(who, { status: 'pagada', quotedTotalCents: 500, approvedTotalCents: 400 });
    // Ofertada: línea sin precio con mercado (fuera de ambos), línea con precio sin mercado, mercado 0 y `skip`.
    await mk(who, sent(9_000, 1_000, {
      status: 'ofertada', quotedTotalCents: 5_000,
      lines: [
        bought(4_000, 8_000, { itemStatus: 'cotizada', offerMarketMxnCents: 10_000 }),
        line({ itemStatus: 'precio_pendiente', marketMxnCents: 100, offerDecision: 'buy', offeredPriceCents: 3_000 }),
        line({ itemStatus: 'precio_pendiente', marketMxnCents: 100, offerMarketMxnCents: 100, offerDecision: 'skip' }),
        line({ quotedPriceCents: 1_000, marketMxnCents: null, offerDecision: 'buy', offeredPriceCents: 1_500, offerMarketMxnCents: null }),
        line({ quotedPriceCents: 700, marketMxnCents: 0, offerDecision: 'skip' }),
      ],
    }));
    // Cancelada y sin autorizar: no son oferta.
    await mk(who, { status: 'cotizada', quotedTotalCents: 800, offerState: 'cancelled', offerSentAt: at(5), lines: [line({ quotedPriceCents: 800, marketMxnCents: 2_000 })] });
    await mk(who, { status: 'cotizada', quotedTotalCents: 900, offerState: 'pending_authorization', offerGrossCents: 999, offerNetCents: 999, lines: [line({ quotedPriceCents: 900, marketMxnCents: null, offerDecision: 'buy', offeredPriceCents: 999, offerMarketMxnCents: 3_000 })] });

    const o = await ok();
    const money = (r: Row) => {
      const { grupo: _g, estado: _e, motivos: _m, solicitudes: _s, pocosVendedores: _p, ...m } = r;
      return m;
    };
    const porPagar = {
      cotizadoCents: 120_000, conOferta: 1, ofrecidoBrutoCents: 110_000, ofrecidoNetoCents: 92_000, porPagarCents: 67_000, pagadoCents: null, pagadasSinMonto: 0,
      pctCotizadoBps: Math.round((110_000 * 10_000) / 240_000), pctOfertaBps: Math.round((110_000 * 10_000) / 240_000), lineasSinMercado: 0,
    };
    expect(money(grupo(o, 'por_pagar'))).toEqual(porPagar);
    expect(porPagar.porPagarCents).toBeLessThan(porPagar.ofrecidoNetoCents);
    expect(money(estado(o, 'verificacion'))).toEqual(porPagar);
    expect(money(grupo(o, 'pagadas'))).toEqual({
      cotizadoCents: 120_500, conOferta: 1, ofrecidoBrutoCents: 110_000, ofrecidoNetoCents: 92_000, porPagarCents: null, pagadoCents: 66_000, pagadasSinMonto: 1,
      pctCotizadoBps: Math.round((110_000 * 10_000) / 240_000), pctOfertaBps: Math.round((85_000 * 10_000) / 190_000), lineasSinMercado: 0,
    });
    expect(money(estado(o, 'ofertada'))).toEqual({
      cotizadoCents: 5_000, conOferta: 1, ofrecidoBrutoCents: 9_000, ofrecidoNetoCents: 8_000, porPagarCents: null, pagadoCents: null, pagadasSinMonto: 0,
      // Cada razón con SU mercado guardado: 4 000/8 000 al cotizar y 4 000/10 000 al ofertar.
      pctCotizadoBps: 5_000, pctOfertaBps: 4_000,
      // La pendiente ofertada a mano, y la que no tiene mercado en ninguna de las dos (una vez), y la de mercado 0.
      lineasSinMercado: 3,
    });
    expect(money(estado(o, 'cotizada'))).toEqual({
      cotizadoCents: 1_700, conOferta: 0, ofrecidoBrutoCents: 0, ofrecidoNetoCents: 0, porPagarCents: null, pagadoCents: null, pagadasSinMonto: 0,
      pctCotizadoBps: 4_000, pctOfertaBps: null, lineasSinMercado: 1,
    });
    // Sin nada que sumar: monto 0 y pct null; donde no aplica, null.
    expect(money(estado(o, 'aprobada'))).toEqual({
      cotizadoCents: 0, conOferta: 0, ofrecidoBrutoCents: 0, ofrecidoNetoCents: 0, porPagarCents: 0, pagadoCents: null, pagadasSinMonto: 0, pctCotizadoBps: null, pctOfertaBps: null, lineasSinMercado: 0,
    });
  });

  it('D-5: el monto y el pct SALEN con 1, 2 y 3 vendedores; 1 y 2 marcan, 3 no; la marca cuenta vendedores de cada cifra', async () => {
    const people = [await seller(), await seller(), await seller()];
    const seedN = async (who: WshPerson[]) => {
      await wipe();
      for (const p of who) await mk(p, payable(10_000, 1_000));
    };
    for (const [n, marked] of [[1, true], [2, true], [3, false]] as const) {
      await seedN(people.slice(0, n));
      const o = await ok();
      for (const r of [grupo(o, 'por_pagar'), estado(o, 'verificacion')]) {
        expect([n, r.cotizadoCents, r.ofrecidoBrutoCents, r.porPagarCents, r.pctCotizadoBps, r.pctOfertaBps, r.pocosVendedores]).toEqual([n, 10_000 * n, 10_000 * n, 9_000 * n, 5_000, 5_000, marked]);
      }
      // Sin nada que sumar no hay marca.
      expect([grupo(o, 'tienda').pocosVendedores, estado(o, 'aprobada').pocosVendedores]).toEqual([false, false]);
    }
    await seedN([people[0], people[0], people[0]]);
    expect([grupo(await ok(), 'por_pagar').solicitudes, grupo(await ok(), 'por_pagar').pocosVendedores]).toEqual([3, true]);

    // Tres vendedores en la fila, pero cada una de estas cifras sale de uno solo.
    const base = (over: Req = {}): Req => ({ status: 'ofertada', quotedTotalCents: 100, ...over });
    const only: [string, Req][] = [
      ['una sola oferta', sent(100, 0, base())],
      ['un solo cotizado', base({ quotedTotalCents: 200 })],
      ['un solo pct cotizado', base({ lines: [line({ quotedPriceCents: 10, marketMxnCents: 20 })] })],
      ['una sola línea sin mercado', base({ lines: [line({ quotedPriceCents: 10 })] })],
    ];
    for (const [name, one] of only) {
      await wipe();
      await mk(people[0], one);
      for (const p of people.slice(1)) await mk(p, name === 'un solo cotizado' ? base({ quotedTotalCents: 0 }) : base());
      const o = await ok();
      expect([name, estado(o, 'ofertada').solicitudes, estado(o, 'ofertada').pocosVendedores, grupo(o, 'cliente').pocosVendedores]).toEqual([name, 3, true, true]);
    }
    await wipe();
    for (const p of people) await mk(p, base());
    expect(estado(await ok(), 'ofertada').pocosVendedores).toBe(false);
  });

  it('D-6: ningún dato personal, id, folio, carta ni fecha de una solicitud en REST, MCP, errores, logs ni auditoría; claves ≡ lectura-keys.json', async () => {
    const who = await w.h.prisma.user.create({ data: { role: 'customer', name: `${SENT} Nombre`, firstName: `${SENT}f`, lastName: `${SENT}l`, email: `${SENT}@e2e.local`, phone: '5599887711', emailVerified: true } });
    await w.h.prisma.kycProfile.create({ data: { userId: who.id, legalName: `${SENT} Legal`, ineFrontKey: `${SENT}/ine-f`, ineBackKey: `${SENT}/ine-b`, clabeEnc: `${SENT}-clabe`, rfcEnc: `${SENT}-rfc` } });
    const c = await w.h.prisma.card.create({ data: { externalId: `${SENT}-card`, setId: w.setId, name: `${SENT} Carta`, number: '777', rarity: 'Common', rarityCanonical: 'Common', availableFinishes: ['normal'] } });
    const texts5: Req = {
      clabeSnapshotEnc: `${SENT}-clabe-snap`, speiReference: `${SENT}-spei`, paidBy: `${SENT}-paidby`, offerCancelReason: `${SENT}-motivo`,
      offerPreparedBy: `${SENT}-op`, shipmentCarrier: `${SENT}-carrier`, shipmentTrackingNumber: `${SENT}-guia`,
      pickupAddressSnapshot: { line1: `${SENT} calle`, phone: '5599887722' },
      createdAt: at(40), receivedAt: at(33), verifiedAt: at(31), paidAt: at(29),
    };
    const lineTexts: Line = { cardId: c.id, rejectionReason: `${SENT}-rechazo`, revisionNote: `${SENT}-nota`, offerOverrideReason: `${SENT}-override` };
    const ids: string[] = [];
    for (const data of [payable(5_000, 100, {}), sent(5_000, 100, { status: 'pagada', payoutNetCents: 4_900 }), { status: 'cotizada' as const }]) {
      const r = await w.h.prisma.sellRequest.create({ data: { userId: who.id, ...texts5, ...data, createdAt: at(40), receivedAt: at(33), verifiedAt: at(31), lines: undefined, items: { create: [bought(5_000, 9_000, lineTexts) as never] } } as never, include: { items: true } });
      mine.push(r.id);
      ids.push(r.id, ...r.items.map((i) => i.id));
    }
    const forbidden = [SENT, who.id, c.id, ...ids, ...ids.map((i) => i.slice(0, 8)), '5599887711', '5599887722', '@e2e.local', ...[29, 31, 33, 40].map(ymdAgo)];

    const logged: string[] = [];
    const sink = (...a: unknown[]) => void logged.push(a.map((x) => (x instanceof Error ? `${x.message} ${x.stack}` : String(x))).join(' '));
    const spies: jest.SpyInstance[] = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((m) => jest.spyOn(Logger.prototype, m).mockImplementation(sink as never));
    for (const stream of [process.stdout, process.stderr]) {
      const real = stream.write.bind(stream);
      spies.push(jest.spyOn(stream, 'write').mockImplementation(((x: any, ...rest: any[]) => (logged.push(String(x)), real(x, ...rest))) as never));
    }
    const texts: string[] = [];
    let out: Out;
    try {
      out = await ok();
      texts.push(JSON.stringify(out), (await get(`userId=${who.id}`)).text, (await mcp()).text, (await mcp({ userId: who.id })).text);
      spies.push(jest.spyOn(w.h.prisma.sellRequest, 'findMany').mockRejectedValueOnce(new Error(`boom ${SENT} ${who.id}`)));
      const boom = await get();
      expect(boom.status).toBe(500);
      spies.push(jest.spyOn(w.h.prisma.sellRequest, 'findMany').mockRejectedValueOnce(new Error(`boom ${SENT} ${who.id}`)));
      texts.push(boom.text, (await mcp()).text);
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
    const audit = await w.h.prisma.auditLog.findMany({ where: { action: 'lectura.read', entityId: tokenIds[0] } });
    expect([audit.length > 0, logged.length > 0]).toEqual([true, true]);
    // La auditoría lleva SU fecha (`createdAt`) y el id de SU token: se mira lo que la lectura escribió en ella.
    for (const [i, t] of [...texts, ...logged, JSON.stringify(audit.map((a) => a.after))].entries()) for (const f of forbidden) expect([f, i, t.includes(f) ? t.slice(0, 600) : null]).toEqual([f, i, null]);
    // Fechas: solo `calculadoEn` y `cerradasDesde`.
    const { calculadoEn: _c, cerradasDesde: _d, ...rest } = out;
    expect(JSON.stringify(rest)).not.toMatch(/\d{4}-\d{2}-\d{2}|[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect([...keyPaths(out)].sort()).toEqual(JSON.parse(readFileSync(KEYS_FIXTURE, 'utf8')).compras);
  });

  it('D-7: antigüedad por días de calendario de México en 2/3, 7/8 y 14/15; fecha de cada motivo y respaldo `createdAt`', async () => {
    const who = await seller();
    const bucket = (d: number) => (d <= 2 ? 'd0a2' : d <= 7 ? 'd3a7' : d <= 14 ? 'd8a14' : 'd15omas');
    const ages = async (g: string, m: string, data: Req) => {
      await wipe();
      await mk(who, { createdAt: at(60), ...data });
      const a = motivo(await ok(), g, m).antiguedad as Record<string, number>;
      return Object.entries(a).filter(([, n]) => n > 0).map(([k, n]) => `${k}:${n}`).join();
    };
    // 23:59 y 00:01 de México: restar horas cambia de tramo.
    for (const d of [0, 2, 3, 7, 8, 14, 15, 40]) {
      for (const minutes of [1, 23 * 60 + 59]) {
        expect([d, minutes, await ages('cliente', 'por_aceptar', { status: 'ofertada', offerSentAt: at(d, minutes) })]).toEqual([d, minutes, `${bucket(d)}:1`]);
      }
    }
    const rev = (n: number) => bought(100, 200, { itemStatus: 'ajustada', revisionState: 'pending', revisedPriceCents: 50, revisionProposedAt: at(n) });
    const table: [string, string, string, Req, number][] = [
      ['por_pagar', 'por_pagar', 'sin approvedAt cuenta desde verifiedAt', payable(100, 0, { verifiedAt: at(5), approvedAt: null }), 5],
      ['por_pagar', 'por_pagar', 'approvedAt gana', { status: 'aprobada', approvedAt: at(10), verifiedAt: at(1) }, 10],
      ['cliente', 'por_responder_cambio', 'la propuesta más vieja', { status: 'verificacion', receivedAt: at(1), lines: [rev(2), rev(9)] }, 9],
      ['cliente', 'por_responder_cambio', 'ajuste heredado', { status: 'verificacion', adjustmentSentAt: at(4) }, 4],
      ['tienda', 'por_ofertar', 'reloj de emisión', { offerIssueClockStartedAt: at(4) }, 4],
      ['tienda', 'por_ofertar', 'creación', {}, 60],
      ['cliente', 'por_entregar_en_persona', 'marca posterior', { status: 'aceptada', deliveryMode: 'in_person', acceptedAt: at(20), personaMarkedAt: at(4) }, 4],
      ['cliente', 'por_entregar_en_persona', 'aceptación posterior', { status: 'aceptada', deliveryMode: 'in_person', acceptedAt: at(4), personaMarkedAt: at(20) }, 4],
      ['en_camino', 'aviso_de_envio', 'aviso', { status: 'aceptada', acceptedAt: at(20), sellerShippedDeclaredAt: at(4) }, 4],
      ['tienda', 'por_mandar_guia', 'aceptación', { status: 'aceptada', acceptedAt: at(4) }, 4],
      ['cliente', 'por_enviar', 'guía', { status: 'aceptada', acceptedAt: at(20), guideSentAt: at(4) }, 4],
      ['en_camino', 'en_transito', 'confirmación', { status: 'en_transito', shipmentConfirmedAt: at(4) }, 4],
      ['tienda', 'por_revisar', 'recepción', { status: 'recibida', receivedAt: at(4) }, 4],
      ['tienda', 'por_revisar', 'sin fecha ⇒ createdAt', { status: 'recibida' }, 60],
    ];
    for (const [g, m, name, data, d] of table) expect([name, await ages(g, m, data)]).toEqual([name, `${bucket(d)}:1`]);
  });

  /** Huella del contenido de todas las tablas menos las dos que la lectura sí escribe. */
  async function fingerprint() {
    const tables = await w.h.prisma.$queryRaw<{ table_name: string }[]>`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT IN ('AuditLog', 'MarketingApiToken') ORDER BY 1`;
    const out: Record<string, string> = {};
    for (const { table_name } of tables) {
      // Nombres del catálogo de Postgres, no de una entrada.
      const [r] = await w.h.prisma.$queryRawUnsafe<{ h: string }[]>(`SELECT count(*) || ':' || coalesce(md5(string_agg(t::text || t.xmin::text, '|' ORDER BY t::text)), '') AS h FROM "${table_name}" t`);
      out[table_name] = r.h;
    }
    return out;
  }

  type Computes = { compute: (...a: unknown[]) => Promise<unknown>; turnWaitMs: number };

  it('D-8: 0 filas cambiadas; con `inventario` a la vez nunca 2 calculando (200 o 429 con Retry-After); 2 000 solicitudes < 10 s', async () => {
    const who = await seller();
    for (const c of cases()) await mk(who, c[3]);
    const before = await fingerprint();
    const auditBefore = await w.h.prisma.auditLog.count({ where: { action: { not: 'lectura.read' } } });
    await ok();
    await mcp();
    expect(await fingerprint()).toEqual(before);
    expect(await w.h.prisma.auditLog.count({ where: { action: { not: 'lectura.read' } } })).toBe(auditBefore);

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LecturaComprasService } = require('../../src/modules/lectura/lectura-compras.service');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LecturaInventarioService } = require('../../src/modules/lectura/lectura-inventario.service');
    const compras = w.h.app.get(LecturaComprasService) as unknown as Computes;
    const stock = w.h.app.get(LecturaInventarioService) as unknown as Computes;
    let running = 0;
    let peak = 0;
    let gate: Promise<void> | null = null;
    let entered: () => void = () => undefined;
    let open: () => void = () => undefined;
    const spies = [compras, stock].map((inner) => {
      const real = inner.compute.bind(inner);
      return jest.spyOn(inner, 'compute').mockImplementation(async (...a) => {
        running += 1;
        peak = Math.max(peak, running);
        try {
          await new Promise((r) => setTimeout(r, 30));
          if (gate) {
            entered();
            await gate;
          }
          return await real(...a);
        } finally {
          running -= 1;
        }
      });
    });
    const inv = () => other('inventario?limit=1');
    const waits = [compras.turnWaitMs, stock.turnWaitMs];
    try {
      const all = await Promise.all([get(), inv(), get(), inv(), get(), inv(), get(), inv()]);
      expect([peak, all.map((r) => r.status).filter((c) => c !== 200 && c !== 429)]).toEqual([1, []]);
      expect(spies[0].mock.calls.length).toBeGreaterThan(0);
      compras.turnWaitMs = 0;
      gate = new Promise<void>((r) => (open = r));
      const inside = new Promise<void>((r) => (entered = r));
      const slow = inv().then((r) => r);
      await inside;
      const busy = await get();
      expect([busy.status, busy.headers['retry-after'] != null]).toEqual([429, true]);
      open();
      gate = null;
      expect((await slow).status).toBe(200);
      // El turno queda libre tras un error.
      const fail = jest.spyOn(w.h.prisma.sellRequest, 'findMany').mockRejectedValueOnce(new Error('boom'));
      expect((await get()).status).toBe(500);
      fail.mockRestore();
      expect((await get()).status).toBe(200);
    } finally {
      compras.turnWaitMs = waits[0];
      spies.forEach((s) => s.mockRestore());
    }

    await wipe();
    const sellers = [await seller(), await seller(), await seller()];
    const rows: Prisma.SellRequestCreateManyInput[] = [];
    const items: Prisma.SellRequestItemCreateManyInput[] = [];
    for (let i = 0; i < 2000; i++) {
      const id = randomUUID();
      mine.push(id);
      const { lines: _l, ...data } = payable(1_000, 100);
      rows.push({ ...(data as Prisma.SellRequestCreateManyInput), id, userId: sellers[i % 3].id });
      for (let j = 0; j < 5; j++) items.push({ ...(bought(200, 400) as unknown as Prisma.SellRequestItemCreateManyInput), sellRequestId: id });
    }
    await w.h.prisma.sellRequest.createMany({ data: rows });
    await w.h.prisma.sellRequestItem.createMany({ data: items });
    const reads = jest.spyOn(w.h.prisma.sellRequest, 'findMany');
    const t0 = Date.now();
    const big = await ok();
    const ms = Date.now() - t0;
    const lotes = reads.mock.calls.length;
    reads.mockRestore();
    process.stdout.write(`[D-8] 2000 solicitudes / 10000 líneas: ${ms} ms en ${lotes} lotes\n`);
    expect([grupo(big, 'por_pagar').solicitudes, grupo(big, 'por_pagar').porPagarCents]).toEqual([2000, 2000 * 900]);
    expect(lotes).toBe(5);
    expect(ms).toBeLessThan(10_000);
  });

  it('§7: el flujo REAL llena sellerShippedDeclaredAt y personaMarkedAt, entrega en persona, y la cotizada caduca por el barrido', async () => {
    const restore = await pinBuylistEsDialsOff(w.h.prisma);
    const dialKey = SettingKey.BUYLIST_NO_OFFER_EXPIRY_ENABLED;
    const dial = await w.h.prisma.configSetting.findUnique({ where: { key: dialKey } });
    try {
      await seedE2E(w.h.prisma);
      // La siembra trae sus propias solicitudes: se apartan como las demás.
      const extra = await w.h.prisma.sellRequest.findMany({ select: { id: true, status: true, createdAt: true } });
      const known = new Set(parked.map((p) => p.id));
      parked.push(...extra.filter((e) => !known.has(e.id)));
      await w.h.prisma.sellRequest.updateMany({ where: { id: { in: extra.map((e) => e.id) } }, data: { status: 'expirada', createdAt: new Date('2000-01-01T12:00:00.000Z') } });
      const token = await w.h.login(E2E_USERS.customer.email, E2E_USERS.customer.password);
      const u = await w.h.prisma.user.findUniqueOrThrow({ where: { email: E2E_USERS.customer.email } });
      await w.h.prisma.kycProfile.upsert({ where: { userId: u.id }, create: { userId: u.id, capPerMonthCentsOverride: 100_000_000 }, update: { capPerMonthCentsOverride: 100_000_000 } });
      const addr = await w.h.prisma.address.findFirstOrThrow({ where: { userId: u.id }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] });
      const charizard = await w.h.prisma.card.findUniqueOrThrow({ where: { externalId: E2E_CARDS.charizard.externalId } });
      const post = async (path: string, tk: string, json: unknown = {}, method: 'POST' | 'PUT' = 'POST') => {
        const r = await w.h.api(method, path, { token: tk, json: json as never });
        expect([path, r.status < 300 ? '' : r.text]).toEqual([path, '']);
        return r;
      };
      const create = async () => {
        const r = await post('/buylist/requests', token, { items: [{ cardId: charizard.id, productType: 'raw', rawCondition: 'NM' }], clabe: '012345678901234567', addressId: addr.id });
        mine.push(r.body.sellRequestId);
        return r.body.sellRequestId as string;
      };
      const accept = async (id: string) => {
        const item = await w.h.prisma.sellRequestItem.findFirstOrThrow({ where: { sellRequestId: id } });
        await post(`/admin/buylist/${id}/offer`, w.adminToken, { lines: [{ itemId: item.id, decision: 'buy' }] });
        await post(`/buylist/requests/${id}/offer-response`, token, { decision: 'accept' });
      };
      const row = (id: string) => w.h.prisma.sellRequest.findUniqueOrThrow({ where: { id } });

      const persona = await create();
      await accept(persona);
      await w.h.api('PUT', `/admin/buylist/${persona}/in-person`, { token: w.adminToken });
      expect([(await row(persona)).deliveryMode, (await row(persona)).personaMarkedAt != null]).toEqual(['in_person', true]);
      expect(filled(await ok())).toEqual({ 'cliente.por_entregar_en_persona': 1 });

      const avisa = await create();
      await accept(avisa);
      await post(`/buylist/requests/${avisa}/declare-shipped`, token);
      expect((await row(avisa)).sellerShippedDeclaredAt).not.toBeNull();
      expect(filled(await ok())).toEqual({ 'cliente.por_entregar_en_persona': 1, 'en_camino.aviso_de_envio': 1 });

      const sola = await create();
      expect(motivo(await ok(), 'tienda', 'por_ofertar').solicitudes).toBe(1);
      await w.h.prisma.configSetting.upsert({ where: { key: dialKey }, create: { key: dialKey, valueJson: 'on', updatedBy: 'e2e:compras' }, update: { valueJson: 'on' } });
      await w.h.prisma.sellRequest.update({ where: { id: sola }, data: { createdAt: new Date(Date.now() - 60 * DAY) } });
      await w.h.app.get(BuylistSweepJobService).run();
      expect([(await row(sola)).status, (await row(sola)).expiredReason]).toEqual(['expirada', 'no_offer']);
      const o = await ok();
      expect([motivo(o, 'sin_compra', 'expirada').solicitudes, motivo(o, 'tienda', 'por_ofertar').solicitudes]).toEqual([1, 0]);
    } finally {
      if (dial) await w.h.prisma.configSetting.update({ where: { key: dialKey }, data: { valueJson: dial.valueJson as Prisma.InputJsonValue } });
      else await w.h.prisma.configSetting.deleteMany({ where: { key: dialKey } });
      await restore();
    }
  });
});
