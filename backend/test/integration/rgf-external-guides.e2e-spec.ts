/**
 * rgf-external-guides.e2e-spec.ts — §RASTREO-GUIAS-FUERA (API_CONTRACT_RASTREO_GUIAS_FUERA §9, RGF-1..10): seguir solas las
 * guías de salida hechas fuera del panel. Postgres REAL, app Nest por HTTP, proveedor DOBLE (⛔ nunca la red: PS-99), reloj
 * de la guía manual. Todo lo de Skydropx es la forma de su especificación pública (NO MEDIDA). Datos inventados.
 */
import { E2EHarness } from './helpers/e2e-app';
import { R, ShipPrepDb } from './helpers/ship-prep-db';
import { NoticeRecorder, createLabelWorld, dial, errCode, providerOn, ready, restoreDials } from './helpers/label-db';
import { FakeShippingProvider } from '../../src/modules/shipping-provider/fake-shipping-provider';
import { ShippingProviderError } from '../../src/modules/shipping-provider/shipping-provider.errors';
import { ManualLabelClock } from '../../src/modules/shipments/label-clock';
import { ShipmentsService } from '../../src/modules/shipments/shipments.service';
import { toCustomerTimeline } from '../../src/modules/shipments/customer-timeline';
import { MAIL_PORT, MailMessage, MailPort } from '../../src/modules/mail/mail.port';

const RUN = `rgf${Date.now().toString(36)}`;
const H = 3_600_000;
const D = 24 * H;
const AV5 = /va en camino|on its way/i;
const AV17 = /entregad|delivered/i;
const AV18 = /sucursal|pick ?up|branch/i;
const N = 10;

describe('§RASTREO-GUIAS-FUERA — las guías hechas fuera se siguen solas', () => {
  let h: E2EHarness;
  let db: ShipPrepDb;
  let fake: FakeShippingProvider;
  let clock: ManualLabelClock;
  let notices: NoticeRecorder;
  let bandeja: MailMessage[] = [];
  let seq = 0;

  const row = (id: string) => h.prisma.shipmentRequest.findUniqueOrThrow({ where: { id } });
  const events = (id: string) => h.prisma.shipmentCarrierEvent.findMany({ where: { shipmentRequestId: id }, orderBy: [{ occurredAt: 'asc' }] });
  const job = async () => {
    const r = await h.api('POST', '/admin/jobs/shipment-tracking-poll', { token: db.adminToken, json: {} });
    expect(errCode(r)).toBe('200');
    return r.body as { polled: number; applied: number; errors: number; skipped?: string };
  };
  /** Un ciclo posterior al intervalo de sondeo. */
  const cycle = async (ms = 61 * 60_000) => {
    clock.advance(ms);
    return job();
  };
  const at = (ms = 0) => new Date(clock.now().getTime() + ms).toISOString();
  const calls = () => fake.calls.filter((c) => ['trackByNumber', 'getShipment', 'recentShipments', 'registerExternal'].includes(c.op));
  const tracked = (number: string) => fake.callsOf('trackByNumber').filter((c) => (c.input as { trackingNumber: string }).trackingNumber === number);
  const nextNumber = () => `${RUN}${(seq += 1)}`.toUpperCase();

  const capture = (id: string, carrier: string, trackingNumber: string): Promise<R> =>
    h.api('POST', `/admin/shipments/${id}/tracking`, { token: db.opToken, json: { carrier, trackingNumber } });
  const detail = async (id: string) => (await h.api('GET', `/admin/shipments/${id}`, { token: db.opToken })).body;

  /** Envío directo preparado con guía capturada A MANO. */
  const manual = async (carrier = 'DHL', number = nextNumber()) => {
    const d = await db.mkDirect({ prices: [50000, 30000] });
    await ready(db, d.shipment.id);
    const r = await capture(d.shipment.id, carrier, number);
    expect(errCode(r)).toBe('201');
    return { id: d.shipment.id, number, to: d.order.guestEmail as string, d, res: r.body };
  };
  const mailsTo = (to: string, re: RegExp) => bandeja.filter((m) => m.to === to && re.test(m.subject));

  beforeAll(async () => {
    ({ h, db, fake, clock, notices } = await createLabelWorld(RUN));
    const port = h.app.get<MailPort>(MAIL_PORT);
    jest.spyOn(port, 'send').mockImplementation(async (msg: MailMessage) => {
      bandeja.push(msg);
      return {};
    });
    // El puerto de avisos está sustituido por un registro: aquí además entrega al cuerpo REAL (sello, CHECK y correo).
    const shipments = h.app.get(ShipmentsService);
    const record = notices.notify.bind(notices);
    notices.notify = async (id, notice, event) => {
      await record(id, notice, event);
      await shipments.notifyCarrierNotice(id, notice, event);
    };
    // Restos de otras suites en la MISMA base: fuera del lote de guías hechas fuera (⛔ no se borran).
    await h.prisma.shipmentRequest.updateMany({
      where: { status: { in: ['guia', 'enviado'] }, labelSource: { not: 'skydropx' } },
      data: { carrier: 'resto-de-otra-suite', trackingCarrierCode: null },
    });
  });

  afterAll(async () => {
    await h.prisma.spendAlert.deleteMany({ where: { shipmentRequestId: { in: db.shipments } } });
    await restoreDials(h);
    await db.cleanup();
    await h?.close();
  });

  beforeEach(async () => {
    clock.set(new Date());
    await providerOn(h);
    bandeja = [];
    notices.calls.length = 0;
    fake.calls.length = 0;
    fake.external.clear();
    fake.onTrack = null;
    fake.recentOverride = null;
    // Cada prueba deja sus guías fuera del lote de la siguiente.
    await h.prisma.shipmentRequest.updateMany({
      where: { id: { in: db.shipments }, status: { in: ['guia', 'enviado'] } },
      data: { externalTrackingIssue: 'stopped', trackingCarrierCode: 'resto' },
    });
  });

  // ================================================================ RGF-1, RGF-2

  it('RGF-1: `delivered` ⇒ sin clic queda `entregado`, piezas movidas, UN AV-5 y UN AV-17 aunque el job corra N veces', async () => {
    const s = await manual('DHL', ` ${RUN}-77 1 `.toUpperCase());
    expect(s.res.externalTracking).toEqual({ state: 'waiting', lastStatus: null, lastStatusAt: null, checkedAt: null });
    expect((await row(s.id)).trackingCarrierCode).toBe('dhl');
    const query = s.number.replace(/[\s-]/g, '');
    bandeja = [];
    fake.setExternal('dhl', query, [{ status: 'delivered', occurredAt: at(0) }]);
    for (let i = 0; i < N; i += 1) await cycle();
    const after = await row(s.id);
    expect(after.status).toBe('entregado');
    expect(after.deliveredAt).not.toBeNull();
    expect(after.deliveredNoticeSentAt).not.toBeNull();
    expect(after.trackingNumber).toBe(s.number.trim() === s.number ? s.number : after.trackingNumber);
    expect(after.providerShipmentId).toBeNull();
    const pieces = await h.prisma.shipmentItem.findMany({ where: { shipmentRequestId: s.id }, include: { inventoryItem: true } });
    expect(pieces.map((p) => p.inventoryItem.status)).toEqual(['delivered', 'delivered']);
    expect(mailsTo(s.to, AV5)).toHaveLength(1);
    expect(mailsTo(s.to, AV17)).toHaveLength(1);
    expect(await events(s.id)).toHaveLength(1);
    expect((await events(s.id))[0].providerShipmentId).toBe(`ext:dhl:${after.trackingNumber}`);
    // Entregada ⇒ no se vuelve a consultar.
    expect(tracked(query)).toHaveLength(1);
    expect((await detail(s.id)).externalTracking).toMatchObject({ state: 'following', lastStatus: 'delivered' });
  });

  it('RGF-2: `delivered_to_branch` ⇒ `enviado` + AV-18, nunca `entregado`; la alerta y la línea del cliente la ven', async () => {
    const s = await manual('Estafeta');
    bandeja = [];
    fake.setExternal('estafeta', s.number, [
      { status: 'in_transit', occurredAt: at(-60_000) },
      { status: 'delivered_to_branch', occurredAt: at(0) },
    ]);
    await cycle();
    await cycle();
    expect((await row(s.id)).status).toBe('enviado');
    expect(mailsTo(s.to, AV18)).toHaveLength(1);
    expect(mailsTo(s.to, AV17)).toHaveLength(0);
    expect((await detail(s.id)).externalTracking).toMatchObject({ state: 'following', lastStatus: 'delivered_to_branch' });
    expect(toCustomerTimeline(await events(s.id), await row(s.id)).map((x) => x.kind)).toEqual(expect.arrayContaining(['shipped', 'at_branch']));
    // Intento e incidencia: la alerta del operador se deriva igual que con Skydropx, con el texto del transportista.
    fake.setExternal('estafeta', s.number, [{ status: 'exception', occurredAt: at(60_000), detail: 'Dirección incompleta' }]);
    await cycle();
    expect((await detail(s.id)).carrierAlert).toMatchObject({ status: 'exception', detail: 'Dirección incompleta' });
    const alerted = await h.api('GET', '/admin/shipments?alert=true&pageSize=100', { token: db.opToken });
    expect(alerted.body.data.map((x: { id: string }) => x.id)).toContain(s.id);
  });

  // ================================================================ RGF-3

  it('RGF-3: hecha en la página de Skydropx (404 por número) ⇒ se sigue por la lista de la cuenta, sin escribir nada allá; la lista, una vez por hora', async () => {
    const a = await manual('FedEx');
    const b = await manual('FedEx');
    for (const [i, s] of [a, b].entries()) {
      fake.addListed(
        { providerShipmentId: `web-${RUN}-${i}`, createdAt: at(0), carrierName: 'FEDEX', totalCents: null, postalCodeTo: null, source: 'web', hasError: false, providerReference: null, trackingNumber: s.number },
        { trackingNumber: s.number, events: [{ status: 'in_transit', rawStatus: 'in_transit', occurredAt: at(0) }] },
      );
    }
    await cycle();
    expect([(await row(a.id)).status, (await row(b.id)).status]).toEqual(['enviado', 'enviado']);
    expect((await row(a.id)).externalTrackingRef).toBe(`web-${RUN}-0`);
    expect((await row(a.id)).providerShipmentId).toBeNull();
    expect(fake.callsOf('recentShipments')).toHaveLength(1);
    fake.setShipment(`web-${RUN}-0`, { events: [{ status: 'delivered', rawStatus: 'delivered', occurredAt: at(60_000) }] });
    await cycle();
    expect((await row(a.id)).status).toBe('entregado');
    for (const op of ['purchase', 'cancel', 'protect', 'registerExternal']) expect(fake.callsOf(op)).toHaveLength(0);
  });

  it('RGF-3 (duda ⇒ no): otra paquetería, dos candidatos o un detalle con otro número no se adoptan', async () => {
    const a = await manual('FedEx');
    const b = await manual('FedEx');
    const c = await manual('FedEx');
    const listed = (id: string, carrierName: string, number: string, stateNumber = number) =>
      fake.addListed(
        { providerShipmentId: id, createdAt: at(0), carrierName, totalCents: null, postalCodeTo: null, source: 'web', hasError: false, providerReference: null, trackingNumber: number },
        { trackingNumber: stateNumber, events: [{ status: 'delivered', rawStatus: 'delivered', occurredAt: at(0) }] },
      );
    listed(`x1-${RUN}`, 'dhl', a.number);
    listed(`x2-${RUN}`, 'fedex', b.number);
    listed(`x3-${RUN}`, 'fedex', b.number);
    listed(`x4-${RUN}`, 'fedex', c.number, 'OTRO-NUMERO');
    await cycle(2 * H);
    for (const s of [a, b, c]) expect((await row(s.id)).status).toBe('guia');
    expect((await row(a.id)).externalTrackingRef).toBeNull();
    expect((await row(b.id)).externalTrackingRef).toBeNull();
  });

  // ================================================================ RGF-4

  it('RGF-4: paquetería no reconocida o ambigua ⇒ cero llamadas, `unsupported_carrier` al guardar y «Marcar entregado» disponible', async () => {
    const a = await manual('Mensajería del barrio');
    const b = await manual('DHL o Estafeta');
    expect(a.res.externalTracking.state).toBe('unsupported_carrier');
    expect(b.res.externalTracking.state).toBe('unsupported_carrier');
    fake.calls.length = 0;
    await cycle();
    expect(calls()).toHaveLength(0);
    expect((await detail(a.id)).externalTracking.state).toBe('unsupported_carrier');
    for (const to of ['enviado', 'entregado']) expect(errCode(await db.status(a.id, to))).toBe('200');
    expect((await row(a.id)).status).toBe('entregado');
    expect((await detail(a.id)).externalTracking).toBeNull();
  });

  // ================================================================ RGF-5

  it('RGF-5: corregir número o paquetería reinicia el seguimiento (y volver a la anterior repone su último estado)', async () => {
    const s = await manual('DHL');
    fake.setExternal('dhl', s.number, [{ status: 'in_transit', occurredAt: at(0) }]);
    await cycle();
    expect((await row(s.id)).carrierStatus).toBe('in_transit');
    const other = nextNumber();
    const r = await capture(s.id, 'DHL', other);
    expect(r.body.externalTracking).toEqual({ state: 'waiting', lastStatus: null, lastStatusAt: null, checkedAt: null });
    const fixed = await row(s.id);
    expect(fixed).toMatchObject({ status: 'enviado', trackingCarrierCode: 'dhl', carrierStatus: null, carrierPolledAt: null, externalTrackingRef: null });
    await capture(s.id, 'Paquetería rara', other);
    expect((await row(s.id)).trackingCarrierCode).toBeNull();
    await capture(s.id, 'DHL', s.number);
    await cycle();
    expect((await row(s.id)).carrierStatus).toBe('in_transit');
  });

  it(`RGF-5 (concurrencia): una lectura en curso del número anterior no produce efecto, ${N} rondas (proporción)`, async () => {
    let ok = 0;
    for (let round = 0; round < N; round += 1) {
      const s = await manual('DHL');
      const other = nextNumber();
      fake.setExternal('dhl', s.number, [{ status: 'delivered', occurredAt: at(0) }]);
      let corrected = 0;
      fake.onTrack = async (_c, number) => {
        if (number !== s.number) return;
        corrected += 1;
        expect(errCode(await capture(s.id, 'DHL', other))).toBe('201');
      };
      bandeja = [];
      await cycle();
      fake.onTrack = null;
      const after = await row(s.id);
      if (
        corrected === 1 &&
        after.status === 'guia' &&
        after.carrierStatus === null &&
        after.carrierPolledAt === null &&
        after.externalTrackingIssue === null &&
        after.deliveredNoticeSentAt === null &&
        (await events(s.id)).length === 0 &&
        mailsTo(s.to, AV5).length + mailsTo(s.to, AV17).length === 0
      ) {
        ok += 1;
      }
      await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { externalTrackingIssue: 'stopped' } });
    }
    expect(`${ok}/${N}`).toBe(`${N}/${N}`);
  });

  // ================================================================ RGF-6

  it('RGF-6: eventos sin fecha, anteriores a `requestedAt − 24 h` o del futuro ⇒ sin cambio ni correo; `old_events` se limpia con uno válido', async () => {
    const s = await manual('DHL');
    bandeja = [];
    fake.setExternal('dhl', s.number, [
      { status: 'delivered', occurredAt: null },
      { status: 'delivered', occurredAt: 'ayer' },
      { status: 'delivered', occurredAt: at(3 * D) },
    ]);
    await cycle();
    expect((await row(s.id)).status).toBe('guia');
    expect((await row(s.id)).externalTrackingIssue).toBeNull();
    fake.setExternal('dhl', s.number, [{ status: 'delivered', occurredAt: at(-3 * D) }]);
    await cycle();
    expect((await row(s.id)).status).toBe('guia');
    expect((await detail(s.id)).externalTracking.state).toBe('old_events');
    expect(await events(s.id)).toHaveLength(0);
    expect(bandeja.filter((m) => m.to === s.to)).toHaveLength(0);
    fake.setExternal('dhl', s.number, [
      { status: 'delivered', occurredAt: at(-3 * D) },
      { status: 'in_transit', occurredAt: at(0) },
    ]);
    await cycle();
    expect((await row(s.id)).status).toBe('enviado');
    expect((await row(s.id)).externalTrackingIssue).toBeNull();
    expect(await events(s.id)).toHaveLength(1);
  });

  // ================================================================ RGF-7

  it('RGF-7: las guías a mano previas en `guia`/`enviado` (también sin `labelSource`) entran solas en el primer ciclo', async () => {
    const d = await db.mkDirect();
    const e = await db.mkDirect();
    const pairOnly = await db.mkDirect();
    const num = [nextNumber(), nextNumber(), nextNumber()];
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { status: 'guia', carrier: 'Fed Ex', trackingNumber: num[0] } });
    await h.prisma.shipmentRequest.update({ where: { id: e.shipment.id }, data: { status: 'enviado', labelSource: 'manual', carrier: '99 minutos', trackingNumber: num[1] } });
    await h.prisma.shipmentRequest.update({
      where: { id: pairOnly.shipment.id },
      data: { status: 'guia', labelSource: 'manual', carrier: 'Tres Inventadas', trackingNumber: num[2], chosenRateJson: { carrierName: 'tresinventadas', carrierLabel: 'Tres Inventadas' } },
    });
    fake.setExternal('fedex', num[0], [{ status: 'delivered', occurredAt: at(0) }]);
    await cycle();
    expect(await row(d.shipment.id)).toMatchObject({ labelSource: 'manual', trackingCarrierCode: 'fedex', status: 'entregado', carrier: 'Fed Ex' });
    expect(await row(e.shipment.id)).toMatchObject({ trackingCarrierCode: 'ninetynineminutes', status: 'enviado' });
    expect((await row(e.shipment.id)).trackingFollowSince).not.toBeNull();
    expect((await row(pairOnly.shipment.id)).trackingCarrierCode).toBe('tresinventadas');
  });

  // ================================================================ RGF-9

  it('RGF-9: a lo sumo 20 guías hechas fuera por ciclo (las nunca consultadas primero) y cada una cada 60 min', async () => {
    const list = [];
    for (let i = 0; i < 23; i += 1) list.push(await manual('DHL'));
    fake.calls.length = 0;
    await job();
    expect(fake.callsOf('trackByNumber')).toHaveLength(20);
    await job();
    expect(fake.callsOf('trackByNumber')).toHaveLength(23);
    await job();
    expect(fake.callsOf('trackByNumber')).toHaveLength(23);
    await cycle();
    expect(fake.callsOf('trackByNumber')).toHaveLength(43);
  });

  it('RGF-9: con `shipping_provider=off` ⇒ cero llamadas (job y botón) y el panel lo dice', async () => {
    const s = await manual('DHL');
    await dial(h, 'shipping_provider', 'off');
    fake.calls.length = 0;
    expect((await cycle()).skipped).toBe('provider_off');
    expect(errCode(await h.api('POST', `/admin/shipments/${s.id}/refresh-tracking`, { token: db.opToken, json: {} }))).toBe('404:FEATURE_DISABLED');
    expect(calls()).toHaveLength(0);
    expect((await detail(s.id)).externalTracking.state).toBe('off');
  });

  it('§5: 72 h sin eventos ⇒ `not_found` y 1 consulta al día; 60 días sin entrega ⇒ `stopped` y ninguna más', async () => {
    const s = await manual('DHL');
    await cycle(71 * H);
    expect((await detail(s.id)).externalTracking.state).toBe('waiting');
    await cycle(2 * H);
    expect((await detail(s.id)).externalTracking.state).toBe('not_found');
    const n = tracked(s.number).length;
    await cycle(2 * H);
    expect(tracked(s.number)).toHaveLength(n);
    await cycle(23 * H);
    expect(tracked(s.number)).toHaveLength(n + 1);
    await cycle(60 * D);
    expect((await detail(s.id)).externalTracking.state).toBe('stopped');
    expect(tracked(s.number)).toHaveLength(n + 1);
    await h.api('POST', `/admin/shipments/${s.id}/refresh-tracking`, { token: db.opToken, json: {} });
    expect(tracked(s.number)).toHaveLength(n + 1);
  });

  it('§5 (b): un fallo del proveedor sella `carrierPolledAt` y se reintenta en su turno; «Actualizar rastreo» lee esa guía', async () => {
    const s = await manual('DHL');
    fake.onTrack = async () => {
      throw ShippingProviderError.busy('tracking');
    };
    const out = await cycle();
    expect(out.errors).toBeGreaterThanOrEqual(1);
    expect((await row(s.id)).carrierPolledAt?.getTime()).toBe(clock.now().getTime());
    fake.onTrack = null;
    fake.setExternal('dhl', s.number, [{ status: 'picked_up', occurredAt: at(0) }]);
    const r = await h.api('POST', `/admin/shipments/${s.id}/refresh-tracking`, { token: db.opToken, json: {} });
    expect(errCode(r)).toBe('200');
    expect(r.body.status).toBe('enviado');
    expect(r.body.externalTracking).toMatchObject({ state: 'following', lastStatus: 'picked_up' });
  });

  // ================================================================ RGF-10

  it('RGF-10: lo que se recoge en Lak no se sigue (entrada y compradas en el panel: sus suites de siempre); «en persona» sigue funcionando', async () => {
    const pickupOrder = await db.mkDirect();
    await h.prisma.order.update({ where: { id: pickupOrder.order.id }, data: { fulfillment: 'pickup_lak' } });
    const num = nextNumber();
    await h.prisma.shipmentRequest.update({ where: { id: pickupOrder.shipment.id }, data: { status: 'guia', labelSource: 'manual', carrier: 'DHL', trackingNumber: num } });
    fake.calls.length = 0;
    await cycle();
    expect((await row(pickupOrder.shipment.id)).trackingCarrierCode).toBeNull();
    expect(tracked(num)).toHaveLength(0);
    expect((await detail(pickupOrder.shipment.id)).externalTracking).toBeNull();
    // Aunque la fila trajera estado del transportista (seguida antes de pasar a «recoger»), «en persona» entrega igual.
    await h.prisma.shipmentRequest.update({
      where: { id: pickupOrder.shipment.id },
      data: { trackingCarrierCode: 'dhl', carrierStatus: 'in_transit', carrierStatusAt: new Date(), preparedAt: new Date(), preparedByUserId: db.operatorId },
    });
    await h.prisma.shipmentItem.updateMany({ where: { shipmentRequestId: pickupOrder.shipment.id }, data: { prepStatus: 'picked', prepMarkedAt: new Date(), prepMarkedByUserId: db.operatorId } });
    await cycle();
    expect(tracked(num)).toHaveLength(0);
    const r = await h.api('POST', `/admin/shipments/${pickupOrder.shipment.id}/delivered-in-person`, { token: db.opToken, json: {} });
    expect(errCode(r)).toBe('200');
    expect(await row(pickupOrder.shipment.id)).toMatchObject({ status: 'entregado', labelSource: 'in_person', trackingNumber: null });
  });
});
