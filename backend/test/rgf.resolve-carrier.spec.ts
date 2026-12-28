/**
 * §RASTREO-GUIAS-FUERA §2 — `resolveCarrierCode` y las funciones puras de la guía seguible. Datos inventados.
 */
import { externalEventTime, guideKeyOf, hasTrackedGuide, isFollowableGuide, queryTrackingNumber, resolveCarrierCode } from '../src/modules/shipments/guide-follow';

describe('§2 resolveCarrierCode — exactamente una paquetería o nada', () => {
  it.each([
    ['FedEx', 'fedex'],
    ['fed ex', 'fedex'],
    ['Fed-Ex Express', 'fedex'],
    ['DHL', 'dhl'],
    ['dhl express', 'dhl'],
    ['Estafeta', 'estafeta'],
    ['  ESTAFETA terrestre ', 'estafeta'],
    ['UPS', 'ups'],
    ['Paquetexpress', 'paquetexpress'],
    ['Paquete Express', 'paquetexpress'],
    ['99minutos', 'ninetynineminutes'],
    ['99 Minutos', 'ninetynineminutes'],
    ['99 min', 'ninetynineminutes'],
    ['AMPM', 'ampm'],
    ['am pm', 'ampm'],
    ['JT', 'jtexpress'],
    ['J&T Express', 'jtexpress'],
    ['J & T', 'jtexpress'],
    ['Paquetexpres', 'paquetexpress'],
    ['Paquete Exprés', 'paquetexpress'],
    ['ninetynineminutes', 'ninetynineminutes'],
    ['jtexpress', 'jtexpress'],
    ['Sendex', 'sendex'],
    ['Éstáfeta', 'estafeta'],
  ])('«%s» ⇒ %s', (text, code) => {
    expect(resolveCarrierCode(text)).toBe(code);
  });

  it.each(['', '   ', 'mensajería local', 'grupos', 'upsala', 'dhl / estafeta', 'FedEx o UPS', null, undefined])('«%s» ⇒ null', (text) => {
    expect(resolveCarrierCode(text)).toBeNull();
  });

  it('RGF-12: más de 60 caracteres ⇒ null sin partir el texto (filas ya guardadas); 60 todavía se lee', () => {
    expect(resolveCarrierCode(`DHL${' '.repeat(57)}`)).toBe('dhl');
    expect(resolveCarrierCode(`DHL${' '.repeat(58)}`)).toBeNull();
    const long = `DHL ${'x '.repeat(3000)}`;
    const normalize = jest.spyOn(String.prototype, 'normalize');
    expect(resolveCarrierCode(long)).toBeNull();
    expect(normalize).not.toHaveBeenCalled();
    normalize.mockRestore();
  });

  it('los pares código/etiqueta de las tarifas compradas se aceptan sin mantener nada', () => {
    const pairs = [{ carrierName: 'tresguerras', carrierLabel: 'Tres Guerras' }];
    expect(resolveCarrierCode('Tres Guerras', pairs)).toBe('tresguerras');
    expect(resolveCarrierCode('tresguerras', pairs)).toBe('tresguerras');
    expect(resolveCarrierCode('Tres Guerras')).toBeNull();
    expect(resolveCarrierCode('Tres Guerras y DHL', pairs)).toBeNull();
    expect(resolveCarrierCode('x', [{ carrierName: '', carrierLabel: '' }, { carrierName: null, carrierLabel: null }])).toBeNull();
  });

  it('número para consultar: sin espacios ni guiones', () => {
    expect(queryTrackingNumber(' 79-4874 381730 ')).toBe('794874381730');
  });

  it('guideKeyOf: el id de Skydropx, o `ext:{code}:{número}`; sin ninguno ⇒ null', () => {
    expect(guideKeyOf({ providerShipmentId: 'abc', trackingCarrierCode: 'dhl', trackingNumber: 'N1' })).toBe('abc');
    expect(guideKeyOf({ providerShipmentId: null, trackingCarrierCode: 'dhl', trackingNumber: 'N1' })).toBe('ext:dhl:N1');
    expect(guideKeyOf({ providerShipmentId: null, trackingCarrierCode: null, trackingNumber: 'N1' })).toBeNull();
  });

  it('seguible = salida ∧ a mano ∧ número ∧ código ∧ no se recoge', () => {
    const base = { kind: 'outbound', labelSource: 'manual', trackingNumber: 'N1', trackingCarrierCode: 'dhl', fulfillment: 'ship', providerShipmentId: null } as const;
    expect(isFollowableGuide(base)).toBe(true);
    expect(isFollowableGuide({ ...base, kind: 'buylist_inbound' })).toBe(false);
    expect(isFollowableGuide({ ...base, labelSource: 'skydropx' })).toBe(false);
    expect(isFollowableGuide({ ...base, labelSource: 'in_person' })).toBe(false);
    expect(isFollowableGuide({ ...base, trackingNumber: null })).toBe(false);
    expect(isFollowableGuide({ ...base, trackingCarrierCode: null })).toBe(false);
    expect(isFollowableGuide({ ...base, fulfillment: 'pickup_lak' })).toBe(false);
    expect(hasTrackedGuide({ labelSource: 'skydropx', trackingCarrierCode: null })).toBe(true);
    expect(hasTrackedGuide({ labelSource: 'manual', trackingCarrierCode: 'dhl' })).toBe(true);
    expect(hasTrackedGuide({ labelSource: 'manual', trackingCarrierCode: null })).toBe(false);
  });
});

describe('§4 externalEventTime — el instante de un evento de una guía de fuera', () => {
  it.each([
    ['2026-10-05T12:00:00Z', '2026-10-05T12:00:00.000Z'],
    ['2026-10-05T12:00:00.500-05:00', '2026-10-05T17:00:00.500Z'],
    ['2026-10-05 12:00:00 -0600', '2026-10-05T18:00:00.000Z'],
    ['2026-10-05T12:00:00', '2026-10-05T18:00:00.000Z'],
    ['2026-10-05 12:00', '2026-10-05T18:00:00.000Z'],
    ['2026-10-05', '2026-10-05T06:00:00.000Z'],
  ])('«%s» ⇒ %s', (value, iso) => {
    expect(new Date(externalEventTime(value)).toISOString()).toBe(iso);
  });

  it.each(['', 'ayer', '10/05/2026 12:00', 'October 5, 2026', null, undefined])('«%s» ⇒ no se cree', (value) => {
    expect(externalEventTime(value)).toBeNaN();
  });
});
