/**
 * §RASTREO-GUIAS-FUERA §4 y §6 — adaptador de Skydropx contra un transporte GRABADOR (⛔ nunca la red: PS-99): rastreo por
 * número, número en el listado, alta externa por `mutate()` y log sin el número de guía. Datos inventados; la forma del
 * proveedor es la de su especificación pública (NO MEDIDA).
 */
import { SkydropxClient } from '../src/modules/shipping-provider/http/skydropx-client';
import { SkydropxAdapter } from '../src/modules/shipping-provider/skydropx.adapter';
import { ShippingProviderPurchaseInFlightError, SkydropxMutationForbiddenError } from '../src/modules/shipping-provider/shipping-provider.errors';
import {
  CapturedLogger,
  FAKE_CLIENT_ID,
  FAKE_SECRET,
  FakeClock,
  jsonResponse,
  RECORDER_ORIGIN,
  RecorderTransport,
  withSpendGateOpen,
} from './helpers/skydropx-recorder';

const NUMBER = 'GUIA-INVENTADA-0001';

function setup() {
  const clock = new FakeClock();
  const rec = new RecorderTransport(clock);
  const logger = new CapturedLogger();
  const client = new SkydropxClient({
    baseUrl: `${RECORDER_ORIGIN}/api/v1`,
    clientId: FAKE_CLIENT_ID,
    clientSecret: FAKE_SECRET,
    transport: rec.transport,
    clock,
    logger,
    random: () => 0,
  });
  return { clock, rec, logger, adapter: new SkydropxAdapter({ client, clock, logger }) };
}

const logText = (l: CapturedLogger) => JSON.stringify(l);

/** Encola respuestas para todo lo que no sea el token. */
function answer(rec: RecorderTransport, ...responses: ReturnType<typeof jsonResponse>[]) {
  const queue = [...responses];
  const next = () => queue.shift() ?? jsonResponse(418, {});
  rec.on('GET', /./, next).on('POST', /external_shipments/, next);
}
const sent = (rec: RecorderTransport) => rec.calls.filter((r) => !r.url.includes('/oauth/token'));

describe('§4 trackByNumber', () => {
  it('GET con paquetería y número; lee estado, fecha y texto; ⛔ ni id de evento ni sucursal; el número no va al log', async () => {
    const s = setup();
    answer(
      s.rec,
      jsonResponse(200, {
        data: [
          { id: 'e1', type: 'x', attributes: { status: 'last_mile', date: '2026-01-02T10:00:00', description: 'EN RUTA', event_description: 'En ruta - Ciudad', location: 'CIUDAD', id: 'z' } },
          { id: 'e2', attributes: { status: 'algo_nuevo', date: null } },
          { id: 'e3', attributes: {} },
          null,
        ],
      }),
    );
    const r = await s.adapter.trackByNumber('dhl', NUMBER);
    expect(r).toEqual({
      found: true,
      events: [
        { status: 'last_mile', rawStatus: 'last_mile', occurredAt: '2026-01-02T10:00:00', detail: 'En ruta - Ciudad' },
        { status: null, rawStatus: 'algo_nuevo', occurredAt: null },
      ],
    });
    const req = sent(s.rec)[0];
    expect(req.method).toBe('GET');
    const url = new URL(req.url);
    expect(url.pathname).toBe('/api/v1/shipments/tracking');
    expect(Object.fromEntries(url.searchParams)).toEqual({ tracking_number: NUMBER, carrier_name: 'dhl' });
    expect(logText(s.logger)).not.toContain(NUMBER);
  });

  it('404 ⇒ found:false; sobre irreconocible ⇒ sin eventos (nunca lanza por la forma)', async () => {
    const s = setup();
    answer(s.rec, jsonResponse(404, { error: 'sin eventos' }), jsonResponse(200, { nada: 1 }), jsonResponse(200, { data: {} }));
    expect(await s.adapter.trackByNumber('dhl', NUMBER)).toEqual({ found: false, events: [] });
    expect(await s.adapter.trackByNumber('dhl', NUMBER)).toEqual({ found: true, events: [] });
    expect(await s.adapter.trackByNumber('dhl', NUMBER)).toEqual({ found: true, events: [] });
    expect(logText(s.logger)).not.toContain(NUMBER);
  });
});

describe('§4 el listado de la cuenta trae el número de guía', () => {
  it('master_tracking_number ⇒ trackingNumber (ausente ⇒ sin la clave)', async () => {
    const s = setup();
    answer(
      s.rec,
      jsonResponse(200, {
        data: [{ id: 'a', attributes: { master_tracking_number: NUMBER, carrier_name: 'dhl' } }, { id: 'b', attributes: {} }],
        meta: { total_count: 2 },
      }),
    );
    const r = await s.adapter.recentShipments(new Date(0));
    expect(r.shipments.map((x) => x.trackingNumber)).toEqual([NUMBER, undefined]);
  });
});

describe('§6 registerExternal — solo por mutate() (PS-99)', () => {
  it('bajo pruebas el candado de ejecución lo niega SIN tocar la red', async () => {
    const s = setup();
    answer(s.rec);
    await expect(s.adapter.registerExternal('dhl', NUMBER)).rejects.toBeInstanceOf(SkydropxMutationForbiddenError);
    expect(sent(s.rec)).toHaveLength(0);
  });

  it('202 ⇒ POST /api/v1/external_shipments con el cuerpo de la especificación y su shipment_id', async () => {
    const s = setup();
    answer(s.rec, jsonResponse(202, { data: { status: 'queued', shipment_id: 'ext-1', tracking_number: NUMBER } }));
    const r = await withSpendGateOpen(s.rec, () => s.adapter.registerExternal('dhl', NUMBER));
    expect(r).toEqual({ shipmentId: 'ext-1' });
    const req = sent(s.rec)[0];
    expect([req.method, new URL(req.url).pathname]).toEqual(['POST', '/api/v1/external_shipments']);
    expect(JSON.parse(req.body as string)).toEqual({ external_shipment: { tracking_number: NUMBER, carrier_name: 'dhl' } });
    expect(logText(s.logger)).not.toContain(NUMBER);
  });

  it('5xx ⇒ «en vuelo» y ⛔ un solo POST; 422 ⇒ rechazo con providerStatus 422', async () => {
    const s = setup();
    answer(s.rec, jsonResponse(500, {}), jsonResponse(422, { errors: 'no disponible' }));
    await withSpendGateOpen(s.rec, async () => {
      await expect(s.adapter.registerExternal('dhl', NUMBER)).rejects.toBeInstanceOf(ShippingProviderPurchaseInFlightError);
      expect(sent(s.rec)).toHaveLength(1);
      await expect(s.adapter.registerExternal('dhl', NUMBER)).rejects.toMatchObject({ providerStatus: 422 });
    });
  });
});
