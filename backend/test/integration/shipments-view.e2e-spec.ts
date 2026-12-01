/**
 * shipments-view.e2e-spec.ts — §ENVIOS-ARCHIVO (DECISIONES.md) `GET /admin/shipments?view=active|archived|all` contra Postgres REAL y HTTP.
 * Propiedad: backend. Los 8 criterios de aceptación + la partición cubre cada `ShipmentStatus` una sola vez.
 */
import { randomUUID } from 'crypto';
import { ShipmentStatus } from '@prisma/client';
import { E2EHarness } from './helpers/e2e-app';
import { seedE2E } from '../../prisma/seed-e2e';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { SHIPMENT_VIEW_STATUSES } from '../../src/modules/shipments/shipments.service';

jest.setTimeout(120_000);

describe('E2E — §ENVIOS-ARCHIVO cola de envíos por vista', () => {
  let h: E2EHarness;
  let admin: string;
  const run = randomUUID().slice(0, 8);
  const tag = `Vista${run}`; // nombre de destinatario único: aísla estas filas del resto de la BD
  const byStatus = new Map<string, string>();
  const extra: string[] = []; // filas de CA-8 (no entran en `byStatus` para no alterar las demás pruebas)
  const ARCHIVED = ['entregado', 'cancelado'];
  const ACTIVE = ['solicitado', 'picking', 'guia', 'enviado'];

  const list = (q: string) => h.api<any>('GET', `/admin/shipments?pageSize=100${q}`, { token: admin });
  const mine = (body: any) => (body.data as any[]).filter((s) => [...byStatus.values()].includes(s.id));

  beforeAll(async () => {
    h = await E2EHarness.create();
    await seedE2E(h.prisma);
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    const buyer = await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.customer.email } });
    const addr = { recipientName: `${tag} Destinatario`, line1: 'Calle 1', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5500000000' };
    // Fechas distintas y mezcladas (el entregado, de octubre) para probar el orden y el buscador.
    const dates: Record<string, string> = {
      solicitado: '2026-11-20', picking: '2026-11-25', guia: '2026-11-22', enviado: '2026-11-18', entregado: '2026-10-05', cancelado: '2026-11-28',
    };
    for (const status of Object.keys(dates)) {
      const s = await h.prisma.shipmentRequest.create({
        data: { userId: buyer.id, addressSnapshot: addr, status: status as ShipmentStatus, requestedAt: new Date(`${dates[status]}T12:00:00Z`), shippingFeeCents: 0, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP' } as never,
      });
      byStatus.set(status, s.id);
    }
  });
  afterAll(async () => {
    if (h) {
      await h.prisma.shipmentRequest.deleteMany({ where: { id: { in: [...byStatus.values(), ...extra] } } });
      await h.close();
    }
  });

  const sortedDesc = (rows: any[]) => rows.every((r, i) => i === 0 || new Date(rows[i - 1].requestedAt).getTime() >= new Date(r.requestedAt).getTime());

  it('la partición cubre cada estado exactamente una vez (derivada del enum)', () => {
    const all = [...SHIPMENT_VIEW_STATUSES.active, ...SHIPMENT_VIEW_STATUSES.archived].sort();
    expect(all).toEqual(Object.values(ShipmentStatus).sort());
  });

  it('1) sin parámetros no aparece ningún entregado/cancelado (ni de otros datos)', async () => {
    const r = await list('');
    expect(r.status).toBe(200);
    expect((r.body.data as any[]).every((s) => ACTIVE.includes(s.status))).toBe(true);
    expect(mine(r.body).map((s) => s.status).sort()).toEqual([...ACTIVE].sort());
  });

  it('2) view=archived solo entregado y cancelado; 3) view=all los seis', async () => {
    const a = await list('&view=archived');
    expect((a.body.data as any[]).every((s) => ARCHIVED.includes(s.status))).toBe(true);
    expect(mine(a.body).map((s) => s.status).sort()).toEqual([...ARCHIVED].sort());
    const all = await list('&view=all');
    expect(mine(all.body).map((s) => s.status).sort()).toEqual([...ACTIVE, ...ARCHIVED].sort());
  });

  it('4) q= de un envío entregado de octubre lo encuentra SIN view; con view=active explícito no', async () => {
    const r = await list(`&q=${tag}`);
    expect(mine(r.body)).toHaveLength(6);
    expect(mine(r.body).some((s) => s.status === 'entregado')).toBe(true);
    const explicit = await list(`&q=${tag}&view=active`);
    expect(mine(explicit.body).map((s) => s.status).sort()).toEqual([...ACTIVE].sort());
  });

  it('5) status=entregado&view=active devuelve entregados (status gana sobre view)', async () => {
    const r = await list('&status=entregado&view=active');
    expect(r.status).toBe(200);
    expect(mine(r.body).map((s) => s.status)).toEqual(['entregado']);
    expect((r.body.data as any[]).every((s) => s.status === 'entregado')).toBe(true);
  });

  it('6) orden descendente por fecha en las tres vistas (empate estable por id)', async () => {
    for (const v of ['', '&view=archived', '&view=all']) {
      const r = await list(v);
      expect(sortedDesc(r.body.data)).toBe(true);
    }
    const all = await list('&view=all');
    const order = mine(all.body).map((s) => s.status);
    expect(order).toEqual(['cancelado', 'picking', 'guia', 'solicitado', 'enviado', 'entregado']);
  });

  it('7) view inválido ⇒ 400 VALIDATION_ERROR', async () => {
    const r = await list('&view=banana');
    expect(r.status).toBe(400);
    expect(r.body?.code ?? r.body?.error?.code).toBe('VALIDATION_ERROR');
  });

  it('8) el contador del tablero (picking-list/summary) no cambia con la vista', async () => {
    const before = await h.api<any>('GET', '/admin/shipments/picking-list/summary', { token: admin });
    await list('&view=archived');
    await list('&view=all');
    const after = await h.api<any>('GET', '/admin/shipments/picking-list/summary', { token: admin });
    expect(before.status).toBe(200);
    expect(after.body).toEqual(before.body);
  });

  it('CA-8) ?alert=true y ?labelSource=in_person SIN view buscan en all (cancelado/entregado); con view=active explícito solo las vivas', async () => {
    const buyer = await h.prisma.user.findFirstOrThrow({ where: { email: E2E_USERS.customer.email } });
    const base = { userId: buyer.id, addressSnapshot: { recipientName: `${tag} Alerta`, line1: 'Calle 1', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '5500000000' }, shippingFeeCents: 0, priceConvention: 'IVA_INCLUSIVE', feeConvention: 'FEE_ON_TOP' };
    // `label_live_on_cancelled`: cancelado con guía de Skydropx sin cancelar en el proveedor (vive en el archivo).
    const live = await h.prisma.shipmentRequest.create({ data: { ...base, status: 'cancelado', labelSource: 'skydropx', providerShipmentId: `ps-${run}`, providerCanceledAt: null, providerRateId: `r-${run}`, chosenRateJson: {}, rateChosenByUserId: buyer.id, rateChosenAt: new Date(), labelPurchasedAt: new Date(), packageCode: 'BOX', declaredValueCents: 1000, insuredValueCents: 1000 } as never });
    // entrega en persona: entregado con `labelSource=in_person`.
    const inPerson = await h.prisma.shipmentRequest.create({ data: { ...base, status: 'entregado', labelSource: 'in_person' } as never });
    extra.push(live.id, inPerson.id);
    const ids = (r: any) => (r.body.data as any[]).map((x) => x.id);
    const alert = await list('&alert=true');
    expect(alert.status).toBe(200);
    expect(ids(alert)).toContain(live.id);
    const src = await list('&labelSource=in_person');
    expect(src.status).toBe(200);
    expect(ids(src)).toContain(inPerson.id);
    // `view=active` explícito ⇒ solo las vivas: ninguna de las dos filas de archivo.
    expect(ids(await list('&alert=true&view=active'))).not.toContain(live.id);
    expect(ids(await list('&labelSource=in_person&view=active'))).not.toContain(inPerson.id);
    // `view=` vacío cuenta como ausente ⇒ también `all`.
    expect(ids(await list('&alert=true&view='))).toContain(live.id);
  });
});
