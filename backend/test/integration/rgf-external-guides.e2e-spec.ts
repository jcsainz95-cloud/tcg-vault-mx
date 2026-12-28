/**
 * rgf-external-guides.e2e-spec.ts — §RASTREO-GUIAS-FUERA (API_CONTRACT_RASTREO_GUIAS_FUERA §9, RGF-1..10): seguir solas las
 * guías de salida hechas fuera del panel. Postgres REAL, app Nest por HTTP, proveedor DOBLE (⛔ nunca la red: PS-99), reloj
 * de la guía manual. Todo lo de Skydropx es la forma de su especificación pública (NO MEDIDA). Datos inventados.
 */
import { E2EHarness } from './helpers/e2e-app';
import { R, ShipPrepDb } from './helpers/ship-prep-db';
import { NoticeRecorder, createLabelWorld, dial, errCode, providerOn, ready, restoreDials } from './helpers/label-db';
import { FakeShippingProvider } from '../../src/modules/shipping-provider/fake-shipping-provider';
import {
  ShippingProviderError,
  ShippingProviderPurchaseInFlightError,
  SkydropxMutationForbiddenError,
} from '../../src/modules/shipping-provider/shipping-provider.errors';
import { ExternalGuideService } from '../../src/modules/shipments/external-guide.service';
import { ShipmentLabelRecoveryService, inFlightCandidates } from '../../src/modules/shipments/label-recovery.service';
import { DEFAULT_LABEL_VERIFY_CONFIG } from '../../src/modules/shipments/label-verify.constants';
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
    // La lista de la cuenta se cachea una hora en el proceso y aquí el reloj vuelve atrás entre pruebas.
    (h.app.get(ExternalGuideService) as unknown as { listing: unknown }).listing = null;
    // Cada prueba deja sus guías fuera del lote de la siguiente.
    await h.prisma.shipmentRequest.updateMany({
      where: { id: { in: db.shipments }, status: { in: ['guia', 'enviado'] } },
      data: { externalTrackingIssue: 'stopped', trackingCarrierCode: 'resto' },
    });
  });

  // ================================================================ RGF-1, RGF-2

  it('RGF-1: `delivered` ⇒ sin clic queda `entregado`, piezas movidas, UN AV-5 y UN AV-17 aunque el job corra N veces', async () => {
    const s = await manual('DHL', ` ${RUN}-77 1 `.toUpperCase());
    expect(s.res.externalTracking).toEqual({ state: 'waiting', lastStatus: null, lastStatusAt: null, checkedAt: null, duplicateFolio: null });
    expect((await row(s.id)).trackingCarrierCode).toBe('dhl');
    const query = s.number.replace(/[\s-]/g, '');
    bandeja = [];
    fake.setExternal('dhl', query, [{ status: 'delivered', occurredAt: at(0) }]);
    for (let i = 0; i < N; i += 1) await cycle();
    const after = await row(s.id);
    expect(after.status).toBe('entregado');
    expect(after.deliveredAt).not.toBeNull();
    expect(after.deliveredNoticeSentAt).not.toBeNull();
    // Se guarda como se escribió (§2): espacios y guiones solo se quitan para consultar.
    expect(after.trackingNumber).toBe(s.number);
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

  it('RGF-Q4: ya avisada «entregado» y corregida a un texto que no se reconoce ⇒ `stopped` y ninguna consulta', async () => {
    const s = await manual('DHL');
    await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { deliveredNoticeSentAt: new Date() } });
    const r = await capture(s.id, 'Paquetería rara', s.number);
    expect(r.body.externalTracking.state).toBe('stopped');
    fake.calls.length = 0;
    await cycle();
    expect(calls()).toHaveLength(0);
  });

  // ================================================================ RGF-5

  it('RGF-5: corregir número o paquetería reinicia el seguimiento (y volver a la anterior repone su último estado)', async () => {
    const s = await manual('DHL');
    fake.setExternal('dhl', s.number, [{ status: 'in_transit', occurredAt: at(0) }]);
    await cycle();
    expect((await row(s.id)).carrierStatus).toBe('in_transit');
    const other = nextNumber();
    const r = await capture(s.id, 'DHL', other);
    expect(r.body.externalTracking).toEqual({ state: 'waiting', lastStatus: null, lastStatusAt: null, checkedAt: null, duplicateFolio: null });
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

  it('RGF-6: la ventana mira cuándo se capturó la guía (9 días antes no; 6 días antes sí, aunque el pedido sea anterior)', async () => {
    const s = await manual('DHL');
    await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { requestedAt: new Date(clock.now().getTime() - 30 * D) } });
    bandeja = [];
    fake.setExternal('dhl', s.number, [{ status: 'delivered', occurredAt: at(-9 * D) }]);
    await cycle();
    expect((await row(s.id)).status).toBe('guia');
    expect((await detail(s.id)).externalTracking.state).toBe('old_events');
    expect(bandeja.filter((m) => m.to === s.to)).toHaveLength(0);
    fake.setExternal('dhl', s.number, [{ status: 'in_transit', occurredAt: at(-6 * D) }]);
    await cycle();
    expect((await row(s.id)).status).toBe('enviado');
    expect((await row(s.id)).externalTrackingIssue).toBeNull();
    // Sin hora de captura (fila previa) ⇒ solo cuenta el pedido.
    const legacy = await manual('DHL');
    await h.prisma.shipmentRequest.update({ where: { id: legacy.id }, data: { labelCapturedAt: null, requestedAt: new Date(clock.now().getTime() - 30 * D) } });
    fake.setExternal('dhl', legacy.number, [{ status: 'in_transit', occurredAt: at(-9 * D) }]);
    await cycle();
    expect((await row(legacy.id)).status).toBe('enviado');
  });

  it('§4: fecha sin zona ⇒ hora de la Ciudad de México; una forma que no se entiende se ignora', async () => {
    const s = await manual('DHL');
    const instant = new Date(Math.floor((clock.now().getTime() - 60_000) / 1000) * 1000);
    const wall = new Date(instant.getTime() - 6 * H).toISOString().slice(0, 19);
    fake.setExternal('dhl', s.number, [
      { status: 'delivered', occurredAt: '10/10/2026 10:00' },
      { status: 'in_transit', occurredAt: wall.replace('T', ' ') },
    ]);
    await cycle();
    const got = await events(s.id);
    expect(got.map((e) => [e.status, e.occurredAt.toISOString()])).toEqual([['in_transit', instant.toISOString()]]);
  });

  // ================================================================ RGF-11 (candado) — número repetido

  describe('RGF-11 — el mismo número en dos envíos', () => {
    const issue = async (id: string) => (await row(id)).externalTrackingIssue;
    const deliveredFor = (number: string) => {
      for (const code of ['dhl', 'estafeta']) fake.setExternal(code, number.replace(/[\s-]/g, ''), [{ status: 'delivered', occurredAt: at(0) }]);
    };
    const mails = (to: string) => bandeja.filter((m) => m.to === to);
    /** Dos envíos del MISMO dueño y dirección con el mismo número. */
    const sameBox = async (opts: { userId?: string; guestEmail?: string }) => {
      const number = nextNumber();
      const out: string[] = [];
      for (let i = 0; i < 2; i += 1) {
        const d = await db.mkDirect({ ...opts });
        await ready(db, d.shipment.id);
        expect(errCode(await capture(d.shipment.id, 'DHL', number))).toBe('201');
        out.push(d.shipment.id);
      }
      return { number, ids: out };
    };
    const statuses = async (ids: string[]) => Promise.all(ids.map(async (id) => (await row(id)).status));

    it.each([
      ['igual', (n: string) => n, 'DHL'],
      ['con espacios, guiones y minúsculas', (n: string) => ` ${n.slice(0, 4).toLowerCase()}-${n.slice(4)} `, 'DHL'],
      ['con otra paquetería', (n: string) => n, 'Estafeta'],
      ['con guion largo y espacio duro', (n: string) => `${n.slice(0, 4)}\u2013\u00a0${n.slice(4)}`, 'DHL'],
    ])('clientes distintos, %s ⇒ ninguno avanza, cero correos, cero llamadas; al corregir uno, se siguen los dos', async (_n, spell, carrier) => {
      const a = await manual('DHL');
      const b = await manual('DHL');
      const r = await capture(b.id, carrier, spell(a.number));
      expect(errCode(r)).toBe('201');
      const folio = async (id: string) => (await row(id)).folio;
      expect(r.body.externalTracking).toMatchObject({ state: 'duplicate_number', duplicateFolio: await folio(a.id) });
      expect((await detail(a.id)).externalTracking).toMatchObject({ state: 'duplicate_number', duplicateFolio: await folio(b.id) });
      bandeja = [];
      fake.calls.length = 0;
      deliveredFor(a.number);
      deliveredFor(spell(a.number).trim());
      await cycle();
      await cycle();
      expect(await statuses([a.id, b.id])).toEqual(['guia', 'guia']);
      expect([await issue(a.id), await issue(b.id)]).toEqual(['duplicate_number', 'duplicate_number']);
      expect([...mails(a.to), ...mails(b.to)]).toHaveLength(0);
      expect(calls()).toHaveLength(0);
      expect((await row(a.id)).carrierPolledAt?.getTime()).toBe(clock.now().getTime());
      expect(await events(a.id)).toHaveLength(0);
      // «Actualizar rastreo» tampoco consulta.
      expect(errCode(await h.api('POST', `/admin/shipments/${a.id}/refresh-tracking`, { token: db.opToken, json: {} }))).toBe('200');
      expect(calls()).toHaveLength(0);
      const other = nextNumber();
      expect((await capture(b.id, 'DHL', other)).body.externalTracking).toMatchObject({ state: 'waiting', duplicateFolio: null });
      deliveredFor(a.number);
      deliveredFor(other);
      await cycle();
      expect(await statuses([a.id, b.id])).toEqual(['entregado', 'entregado']);
      expect([await issue(a.id), await issue(b.id)]).toEqual([null, null]);
    });

    it('cuenta el envío de cualquier origen o estado, menos `cancelado`', async () => {
      const s = await manual('DHL');
      const other = await db.mkDirect();
      const set = (data: object) => h.prisma.shipmentRequest.update({ where: { id: other.shipment.id }, data: { trackingNumber: s.number, carrier: 'x', ...data } });
      await set({ status: 'entregado', labelSource: 'manual' });
      deliveredFor(s.number);
      await cycle();
      expect((await row(s.id)).status).toBe('guia');
      expect((await detail(s.id)).externalTracking.state).toBe('duplicate_number');
      await set({ status: 'cancelado' });
      await cycle();
      expect((await row(s.id)).status).toBe('entregado');
    });

    it('misma caja (mismo cliente y dirección, capturadas con ≤ 24 h) ⇒ se siguen las dos; también invitado con el mismo correo', async () => {
      const user = await db.mkUser('Cliente Caja');
      for (const who of [{ userId: user.id }, { guestEmail: `caja.${RUN}@e2e.local` }]) {
        const box = await sameBox(who);
        deliveredFor(box.number);
        await cycle();
        expect(await statuses(box.ids)).toEqual(['entregado', 'entregado']);
      }
    });

    it.each([
      ['con más de 24 h entre capturas', { labelCapturedAt: new Date(Date.now() - 25 * H) }],
      ['sin hora de captura en una', { labelCapturedAt: null }],
      ['con otra calle', { addressSnapshot: { recipientName: 'Otro', line1: 'Calle 2', city: 'CDMX', state: 'CDMX', postalCode: '01000', country: 'MX', phone: '55' } }],
      ['con otro código postal', { addressSnapshot: { recipientName: 'Otro', line1: 'Calle 1', city: 'CDMX', state: 'CDMX', postalCode: '02000', country: 'MX', phone: '55' } }],
    ])('mismo cliente pero %s ⇒ ninguna de las dos', async (_n, data) => {
      const user = await db.mkUser('Cliente Caja No');
      const box = await sameBox({ userId: user.id });
      await h.prisma.shipmentRequest.update({ where: { id: box.ids[1] }, data: data as never });
      deliveredFor(box.number);
      await cycle();
      expect(await statuses(box.ids)).toEqual(['guia', 'guia']);
      expect([await issue(box.ids[0]), await issue(box.ids[1])]).toEqual(['duplicate_number', 'duplicate_number']);
    });

    it(`el segundo número se captura mientras el primero se está leyendo ⇒ no se aplica, ${N} rondas (proporción)`, async () => {
      let ok = 0;
      for (let round = 0; round < N; round += 1) {
        const a = await manual('DHL');
        const b = await manual('DHL');
        fake.setExternal('dhl', a.number, [{ status: 'delivered', occurredAt: at(0) }]);
        let captured = 0;
        fake.onTrack = async (_c, number) => {
          if (number !== a.number) return;
          captured += 1;
          expect(errCode(await capture(b.id, 'DHL', a.number))).toBe('201');
        };
        bandeja = [];
        await cycle();
        fake.onTrack = null;
        const after = await row(a.id);
        if (
          captured === 1 &&
          after.status === 'guia' &&
          after.externalTrackingIssue === 'duplicate_number' &&
          (await events(a.id)).length === 0 &&
          mails(a.to).filter((m) => AV5.test(m.subject) || AV17.test(m.subject)).length === 0
        ) {
          ok += 1;
        }
        await h.prisma.shipmentRequest.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { externalTrackingIssue: 'stopped', trackingNumber: nextNumber() } });
      }
      expect(`${ok}/${N}`).toBe(`${N}/${N}`);
    });

    it(`captura simultánea con el sondeo: el segundo nunca avanza ni recibe aviso, ${N} rondas (proporción)`, async () => {
      let ok = 0;
      let firstApplied = 0;
      for (let round = 0; round < N; round += 1) {
        const a = await manual('DHL');
        const d = await db.mkDirect();
        await ready(db, d.shipment.id);
        fake.setExternal('dhl', a.number, [{ status: 'delivered', occurredAt: at(0) }]);
        clock.advance(61 * 60_000);
        bandeja = [];
        const [, r] = await Promise.all([job(), capture(d.shipment.id, 'DHL', a.number)]);
        expect(errCode(r)).toBe('201');
        await cycle();
        const b = await row(d.shipment.id);
        const to = d.order.guestEmail as string;
        if (b.status === 'guia' && (await events(b.id)).length === 0 && mails(to).filter((m) => AV5.test(m.subject) || AV17.test(m.subject)).length === 0) ok += 1;
        if ((await row(a.id)).status === 'entregado') firstApplied += 1;
        await h.prisma.shipmentRequest.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { externalTrackingIssue: 'stopped', trackingNumber: nextNumber() } });
      }
      process.stdout.write(`RGF-11 simultánea: segundo intacto ${ok}/${N}; el primero alcanzó a aplicarse antes ${firstApplied}/${N}\n`);
      expect(`${ok}/${N}`).toBe(`${N}/${N}`);
    });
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

  // ================================================================ RGF-12 (candado)

  it('RGF-12: paquetería de 3000 palabras o número de 65 caracteres ⇒ `400 VALIDATION_ERROR` sin escribir; 60 y 64 sí entran', async () => {
    const d = await db.mkDirect();
    await ready(db, d.shipment.id);
    const before = await row(d.shipment.id);
    for (const [carrier, number] of [
      ['DHL '.repeat(3000), nextNumber()],
      ['x'.repeat(61), nextNumber()],
      ['DHL', 'N'.repeat(65)],
    ]) {
      expect(errCode(await capture(d.shipment.id, carrier, number))).toBe('400:VALIDATION_ERROR');
    }
    expect(await row(d.shipment.id)).toEqual(before);
    expect(errCode(await capture(d.shipment.id, 'x'.repeat(60), `${nextNumber()}${'N'.repeat(64)}`.slice(0, 64)))).toBe('201');
  });

  it('RGF-12: una fila ya guardada así no frena el sondeo ni el detalle', async () => {
    const d = await db.mkDirect();
    await h.prisma.shipmentRequest.update({
      where: { id: d.shipment.id },
      data: { status: 'guia', labelSource: 'manual', carrier: 'palabra '.repeat(1500), trackingNumber: nextNumber() },
    });
    const started = Date.now();
    await cycle();
    expect((await detail(d.shipment.id)).externalTracking.state).toBe('unsupported_carrier');
    expect(Date.now() - started).toBeLessThan(3000);
    await h.prisma.shipmentRequest.update({ where: { id: d.shipment.id }, data: { carrier: 'resto-de-otra-suite' } });
  });

  // ================================================================ RGF-13 (candado) — entrega vieja sin correo

  it('RGF-13: `delivered` de hace > 7 días ⇒ `entregado`, piezas movidas y CERO correos al cliente, también en ciclos posteriores', async () => {
    const s = await manual('DHL');
    await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { requestedAt: new Date(clock.now().getTime() - 30 * D), labelCapturedAt: new Date(clock.now().getTime() - 10 * D) } });
    bandeja = [];
    notices.calls.length = 0;
    fake.setExternal('dhl', s.number, [
      { status: 'in_transit', occurredAt: at(-9 * D) },
      { status: 'delivery_attempt', occurredAt: at(-9 * D + H) },
      { status: 'delivered_to_branch', occurredAt: at(-8 * D - H) },
      { status: 'delivered', occurredAt: at(-8 * D) },
    ]);
    for (let i = 0; i < 3; i += 1) await cycle();
    const after = await row(s.id);
    expect(after.status).toBe('entregado');
    expect(after.deliveredAt).not.toBeNull();
    const pieces = await h.prisma.shipmentItem.findMany({ where: { shipmentRequestId: s.id }, include: { inventoryItem: true } });
    expect(pieces.map((p) => p.inventoryItem.status)).toEqual(['delivered', 'delivered']);
    expect(bandeja.filter((m) => m.to === s.to)).toEqual([]);
    expect(notices.calls).toHaveLength(0);
    // Los sellos quedan puestos: ni después pueden salir.
    expect([after.deliveredNoticeSentAt, after.branchNoticeSentAt, after.lastDeliveryAttemptAt].every((x) => x !== null)).toBe(true);
    expect((await detail(s.id)).externalTracking).toMatchObject({ state: 'following', lastStatus: 'delivered' });
  });

  it('RGF-13: `delivered` de 6 días ⇒ avisos de siempre (un AV-5 y un AV-17)', async () => {
    const s = await manual('DHL');
    await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { requestedAt: new Date(clock.now().getTime() - 30 * D), labelCapturedAt: new Date(clock.now().getTime() - 5 * D) } });
    bandeja = [];
    fake.setExternal('dhl', s.number, [{ status: 'delivered', occurredAt: at(-6 * D) }]);
    await cycle();
    await cycle();
    expect((await row(s.id)).status).toBe('entregado');
    expect(mailsTo(s.to, AV5)).toHaveLength(1);
    expect(mailsTo(s.to, AV17)).toHaveLength(1);
  });

  // ================================================================ RGF-S4

  it('RGF-S4: si preparar (o elegir) las guías de fuera falla, las compradas en el panel se sondean igual y el job no da 500', async () => {
    const bought = await db.mkDirect();
    await ready(db, bought.shipment.id);
    const external = h.app.get(ExternalGuideService);
    for (const method of ['prepare', 'due'] as const) {
      await h.prisma.shipmentRequest.update({
        where: { id: bought.shipment.id },
        data: { status: 'guia', labelSource: 'skydropx', providerShipmentId: `panel-${RUN}`, carrier: 'DHL', trackingNumber: `${RUN}P`, carrierPolledAt: null, labelPurchasedAt: new Date(), providerRateId: 'r-inventada', chosenRateJson: { carrierName: 'dhl', carrierLabel: 'DHL' }, rateChosenByUserId: db.operatorId, rateChosenAt: new Date(), packageCode: '4G', declaredValueCents: 0, insuredValueCents: 0 },
      });
      const spy = jest.spyOn(external, method).mockRejectedValue(new Error('boom'));
      try {
        const out = await job();
        expect(out.polled).toBeGreaterThanOrEqual(1);
        expect(out.errors).toBeGreaterThanOrEqual(1);
      } finally {
        spy.mockRestore();
      }
      expect((await row(bought.shipment.id)).carrierPolledAt).not.toBeNull();
    }
    await h.prisma.shipmentRequest.update({ where: { id: bought.shipment.id }, data: { status: 'cancelado' } });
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

  // ================================================================ §6 / RGF-8 — el alta en Skydropx (nace APAGADA)

  describe('RGF-8 — alta en la cuenta (§6)', () => {
    const posts = (number: string) => fake.callsOf('registerExternal').filter((c) => (c.input as { trackingNumber: string }).trackingNumber === number);
    const on = () => dial(h, 'shipping_external_tracking_register', true);
    const aDayLater = () => cycle(25 * H);
    const registerAudits = () => h.prisma.auditLog.deleteMany({ where: { entityId: { in: db.shipments }, action: { startsWith: 'shipment.external_register' } } });

    beforeEach(async () => {
      fake.registerOutcomes.length = 0;
      fake.onRegister = null;
      await registerAudits();
    });

    afterEach(async () => {
      await dial(h, 'shipping_external_tracking_register', false);
    });

    it('apagado (como nace) ⇒ ningún POST aunque pasen días sin eventos', async () => {
      await h.prisma.configSetting.deleteMany({ where: { key: 'shipping_external_tracking_register' } });
      const s = await manual('DHL');
      await aDayLater();
      await aDayLater();
      expect(tracked(s.number).length).toBeGreaterThanOrEqual(2);
      expect(fake.callsOf('registerExternal')).toHaveLength(0);
    });

    it('encendido: nada antes de 24 h; después UN POST con su referencia, y se sigue por ella', async () => {
      await on();
      const s = await manual('DHL');
      await cycle();
      expect(posts(s.number)).toHaveLength(0);
      fake.registerOutcomes.push({ shipmentId: `alta-${RUN}` });
      await aDayLater();
      await aDayLater();
      await aDayLater();
      expect(posts(s.number)).toHaveLength(1);
      expect(posts(s.number)[0].input).toEqual({ carrierCode: 'dhl', trackingNumber: s.number });
      const after = await row(s.id);
      expect(after).toMatchObject({ externalTrackingRef: `alta-${RUN}`, providerShipmentId: null });
      expect(after.externalRegisteredAt).not.toBeNull();
      expect(fake.callsOf('getShipment').map((c) => c.input)).toContain(`alta-${RUN}`);
    });

    it('con la lista de la cuenta ilegible, o si el número responde sin eventos, o con eventos viejos ⇒ NO se da de alta', async () => {
      await on();
      const s = await manual('DHL');
      fake.recentOverride = () => ({ readable: false, coversFrom: false, shipments: [] });
      await aDayLater();
      fake.recentOverride = null;
      fake.setExternal('dhl', s.number, []);
      await aDayLater();
      fake.setExternal('dhl', s.number, [{ status: 'delivered', occurredAt: at(-30 * D) }]);
      await aDayLater();
      expect(posts(s.number)).toHaveLength(0);
    });

    it('RGF-14: lista de la cuenta truncada o ilegible ⇒ cero POST aun con el interruptor encendido', async () => {
      await on();
      const s = await manual('DHL');
      for (const listing of [
        { readable: true, coversFrom: false, shipments: [] },
        { readable: false, coversFrom: false, shipments: [] },
        { readable: false, coversFrom: true, shipments: [] },
      ]) {
        (h.app.get(ExternalGuideService) as unknown as { listing: unknown }).listing = null;
        fake.recentOverride = () => listing;
        await aDayLater();
      }
      expect(posts(s.number)).toHaveLength(0);
      (h.app.get(ExternalGuideService) as unknown as { listing: unknown }).listing = null;
      fake.recentOverride = null;
      await aDayLater();
      expect(posts(s.number)).toHaveLength(1);
    });

    it(`ciclos simultáneos: como mucho un POST por guía, ${N} rondas (proporción)`, async () => {
      await on();
      const external = h.app.get(ExternalGuideService);
      let ok = 0;
      for (let round = 0; round < N; round += 1) {
        await registerAudits();
        const s = await manual('DHL');
        clock.advance(25 * H);
        const before = await row(s.id);
        // La lista ya leída (vacía): así las 5 lecturas llegan TODAS al alta y lo que las frena es el candado y el sello.
        (external as unknown as { listing: unknown }).listing = { at: clock.now().getTime(), shipments: [], complete: true };
        await Promise.all(Array.from({ length: 5 }, () => external.poll(before, { register: true })));
        if (posts(s.number).length === 1) ok += 1;
        await h.prisma.shipmentRequest.update({ where: { id: s.id }, data: { externalTrackingIssue: 'stopped' } });
      }
      expect(`${ok}/${N}`).toBe(`${N}/${N}`);
    });

    it.each([
      ['timeout / 5xx (incierto)', () => new ShippingProviderPurchaseInFlightError(ShippingProviderError.busy('external_register')), 1],
      ['403 (no dice que no se procesó)', () => ShippingProviderError.error('external_register', 403), 1],
      ['429 (no procesado)', () => ShippingProviderError.busy('external_register'), 2],
      ['401 (no procesado)', () => ShippingProviderError.error('external_register', 401), 2],
      ['candado de gasto cerrado (no salió)', () => new SkydropxMutationForbiddenError('not_enabled', 'external_register'), 2],
    ])('%s ⇒ POSTs en dos turnos: %s', async (_name, error, expected) => {
      await on();
      const s = await manual('DHL');
      fake.registerOutcomes.push({ throws: error() });
      await aDayLater();
      await aDayLater();
      await aDayLater();
      expect(posts(s.number)).toHaveLength(expected);
    });

    it('422 ⇒ `carrier_unavailable` y no se repite', async () => {
      await on();
      const s = await manual('DHL');
      const e = ShippingProviderError.rejected('external_register', null, 'no disponible');
      e.providerStatus = 422;
      fake.registerOutcomes.push({ throws: e });
      await aDayLater();
      await aDayLater();
      expect(posts(s.number)).toHaveLength(1);
      expect((await detail(s.id)).externalTracking.state).toBe('carrier_unavailable');
    });

    it('corregir el número permite UNA alta del nuevo; volver al anterior no lo da de alta otra vez', async () => {
      await on();
      const s = await manual('DHL');
      await aDayLater();
      const other = nextNumber();
      await capture(s.id, 'DHL', other);
      await aDayLater();
      await capture(s.id, 'DHL', s.number);
      await aDayLater();
      await aDayLater();
      expect(posts(s.number)).toHaveLength(1);
      expect(posts(other)).toHaveLength(1);
    });

    it('a lo sumo 20 altas en 24 h', async () => {
      await on();
      for (let i = 0; i < 23; i += 1) await manual('DHL');
      fake.calls.length = 0;
      clock.advance(25 * H);
      await job();
      await job();
      expect(fake.callsOf('registerExternal')).toHaveLength(20);
    });

    it('§19.28: un registro externo (con referencia o de resultado incierto) no es candidato de una compra en vuelo', async () => {
      await on();
      const known = await manual('DHL');
      const unsure = await manual('DHL');
      await h.prisma.shipmentRequest.update({ where: { id: unsure.id }, data: { externalTrackingIssue: 'stopped' } });
      fake.registerOutcomes.push({ shipmentId: `alta-ref-${RUN}` });
      await aDayLater();
      await h.prisma.shipmentRequest.update({ where: { id: unsure.id }, data: { externalTrackingIssue: null, carrierPolledAt: null } });
      fake.registerOutcomes.push({ throws: new ShippingProviderPurchaseInFlightError(ShippingProviderError.busy('external_register')) });
      await job();
      expect(posts(unsure.number)).toHaveLength(1);
      const since = clock.now();
      const entry = (providerShipmentId: string, trackingNumber: string) => ({
        providerShipmentId, trackingNumber, createdAt: since.toISOString(), carrierName: 'dhl', totalCents: null, postalCodeTo: null, source: 'api', hasError: false, providerReference: null,
      });
      const listed = [entry(`alta-ref-${RUN}`, known.number), entry(`alta-sin-ref-${RUN}`, unsure.number), entry(`ajena-${RUN}`, 'OTRA-GUIA')];
      const recovery = h.app.get(ShipmentLabelRecoveryService) as unknown as { knownIdsAmong(l: typeof listed, since: Date): Promise<Set<string>> };
      const ids = await recovery.knownIdsAmong(listed, since);
      expect(inFlightCandidates(listed, ids, since, DEFAULT_LABEL_VERIFY_CONFIG).map((c) => c.providerShipmentId)).toEqual([`ajena-${RUN}`]);
    });
  });

});
