import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { GuestQuoteDto, GuestSessionDto } from '../src/modules/orders/dto/guest-checkout.dto';
import { flatContactOf, pickupSnapshotOf, sameGuestContact } from '../src/modules/orders/guest-contact-snapshot';
import { checkFirstLastName } from '../src/modules/users/person-name';
import { isPickupShipment } from '../src/modules/shipments/pickup-shipment';
import { shipmentAddressMissing } from '../src/modules/shipments/shipment-address-missing';

/** §CONTACTO lote 1 — piezas puras. Datos inventados. */
const flat = { recipientName: 'Comprador Ficticio', phone: '5512345678', line1: 'Calle 1', line2: null, neighborhood: 'Centro', city: 'CDMX', state: 'CDMX', postalCode: '06600', country: 'MX', references: null };
const errorsOf = (cls: typeof GuestSessionDto | typeof GuestQuoteDto, body: object) => validateSync(plainToInstance(cls as any, body) as object).map((e) => e.property);
const address = { ...flat, line2: undefined, references: undefined };

describe('§CONTACTO — DTO', () => {
  const session = (extra: object) => ({ inventoryItemIds: ['a'], email: 'x@example.com', acceptedTerms: true, ...extra });

  it.each(['ship', 'pickup_lak'])('`session` exige shippingAddress y calle no vacía (%s)', (fulfillment) => {
    expect(errorsOf(GuestSessionDto, session({ fulfillment }))).toEqual(['shippingAddress']);
    expect(errorsOf(GuestSessionDto, session({ fulfillment, shippingAddress: { ...address, line1: '   ' } }))).toEqual(['shippingAddress']);
    expect(errorsOf(GuestSessionDto, session({ fulfillment, shippingAddress: address }))).toEqual([]);
  });

  it('`quote` no cambia: sin dirección, o con la calle vacía, sigue pasando el pipe', () => {
    expect(errorsOf(GuestQuoteDto, { inventoryItemIds: ['a'], fulfillment: 'pickup_lak' })).toEqual([]);
    expect(errorsOf(GuestQuoteDto, { inventoryItemIds: ['a'], shippingAddress: { ...address, line1: '' } })).toEqual([]);
  });
});

describe('§CONTACTO §2 — nombre con caracteres invisibles', () => {
  it.each(['\u3164\u3164', '\u115F\u1160', 'Ana\u3164', 'An\uFE0Fa', 'An\u200Ba'])('rechaza %j como bad_chars', (name) => {
    expect(checkFirstLastName(name, 'Ficticio')).toMatchObject({ ok: false, field: 'firstName', reason: 'bad_chars' });
  });
  it.each(['Ana', 'José María', "O'Brien", '李明'])('sigue aceptando %s', (name) => {
    expect(checkFirstLastName(name, 'Ficticio')).toMatchObject({ ok: true });
  });
});

describe('§CONTACTO §3.2 — snapshot de un pedido para recoger', () => {
  const nested = pickupSnapshotOf(flat);

  it('nombre y celular arriba, dirección anidada: para la guía sigue «sin dirección»', () => {
    const { recipientName, phone, ...addr } = flat;
    expect(nested).toEqual({ pickup: 'lak', recipientName, phone, address: addr });
    expect(shipmentAddressMissing(nested)).toEqual(['line1', 'neighborhood', 'postalCode']);
    expect(flatContactOf(nested)).toEqual(flat);
    expect(flatContactOf(flat)).toBe(flat);
    expect(flatContactOf({ pickup: 'lak' })).toEqual({ pickup: 'lak' });
  });

  it('reuso: igual campo a campo; el marcador viejo y cualquier diferencia no reúsan', () => {
    expect(sameGuestContact(nested, pickupSnapshotOf(flat))).toBe(true);
    const { references: _r, ...older } = flat; // snapshot anterior al décimo campo
    expect(sameGuestContact(older, flat)).toBe(true);
    expect(sameGuestContact({ pickup: 'lak' }, nested)).toBe(false);
    expect(sameGuestContact(null, nested)).toBe(false);
    for (const k of Object.keys(flat)) expect(sameGuestContact(nested, pickupSnapshotOf({ ...flat, [k]: 'otro' }))).toBe(false);
  });
});

describe('§CONTACTO §3.3 — predicado único', () => {
  const db = (fulfillment: string) => ({ order: { findUnique: jest.fn(async () => ({ fulfillment })) } }) as any;

  it('mira el envío Y el pedido', async () => {
    expect(await isPickupShipment(db('ship'), { fulfillment: 'pickup_lak', orderId: null })).toBe(true);
    expect(await isPickupShipment(db('pickup_lak'), { fulfillment: 'ship', orderId: 'o' })).toBe(true);
    expect(await isPickupShipment(db('ship'), { fulfillment: 'ship', orderId: 'o' })).toBe(false);
    expect(await isPickupShipment(db('pickup_lak'), { fulfillment: 'ship', orderId: null })).toBe(false);
  });
});
