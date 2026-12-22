import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { GuestQuoteDto, GuestSessionDto } from '../src/modules/orders/dto/guest-checkout.dto';
import { ADDRESS_KEYS, flatContactOf, pickupSnapshotOf, sameGuestContact } from '../src/modules/orders/guest-contact-snapshot';
import { checkFirstLastName, isNameRequired } from '../src/modules/users/person-name';
import { GuestCheckoutService } from '../src/modules/orders/guest-checkout.service';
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

describe('§CONTACTO §2 — nombre con caracteres invisibles: se BORRAN (CT-14)', () => {
  it.each(['\u3164\u3164', '\u115F\u1160', '\u200B\uFE0F', '\u180E\u180E'])('solo invisibles (%j) falla como vacío', (name) => {
    expect(checkFirstLastName(name, 'Ficticio')).toMatchObject({ ok: false, field: 'firstName', reason: 'too_short' });
  });
  it.each(['Ana\u3164', 'Ana\uFE0F', 'An\uFE0Fa', 'An\u200Ba', '\u115FAna', 'Ana\u180B', '\uFEFFAna'])('%j se limpia a «Ana»', (name) => {
    expect(checkFirstLastName(name, 'Ficticio')).toMatchObject({ ok: true, firstName: 'Ana' });
  });
  it('una cuenta que ya guardó un selector de variación NO vuelve a ver la puerta de nombre', () => {
    expect(isNameRequired({ firstName: 'Ana\uFE0F', lastName: 'Fic\u180Bticio', role: 'customer' })).toBe(false);
    expect(isNameRequired({ firstName: '\u3164', lastName: 'Ficticio', role: 'customer' })).toBe(true);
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

describe('CT-16 — UNA sola lista de claves de dirección', () => {
  it('un campo nuevo en la lista viaja igual a domicilio y al recoger', () => {
    const keys = ADDRESS_KEYS as unknown as string[];
    keys.push('campoNuevo');
    try {
      const domicilio = (GuestCheckoutService.prototype as any).toAddressSnapshot({ ...flat, campoNuevo: 'z' });
      expect(domicilio.campoNuevo).toBe('z');
      expect((pickupSnapshotOf(domicilio) as any).address.campoNuevo).toBe('z');
    } finally {
      keys.pop();
    }
  });
});

describe('CT-12 / CT-13 — calle, colonia, ciudad y estado de `session`', () => {
  const parse = (extra: object, cls: any = GuestSessionDto) => {
    const dto = plainToInstance(cls, { inventoryItemIds: ['a'], email: 'x@example.com', acceptedTerms: true, shippingAddress: { ...address, ...extra } }) as any;
    return { errors: validateSync(dto).map((e) => e.property), address: dto.shippingAddress };
  };

  it('line1: 200 pasa; 201 y no-texto fallan (en `session` y en `quote`)', () => {
    expect(parse({ line1: 'a'.repeat(200) }).errors).toEqual([]);
    for (const line1 of ['a'.repeat(201), 'a'.repeat(5000), 123456]) expect(parse({ line1 }).errors).toEqual(['shippingAddress']);
    expect(parse({ line1: 'a'.repeat(201) }, GuestQuoteDto).errors).toEqual(['shippingAddress']);
  });

  it.each(['line1', 'neighborhood', 'city', 'state'])('%s: solo invisibles falla; mezclados, sale limpio; la cota se mide ya limpio', (field) => {
    for (const blank of ['\u200B', '\u3164\u115F', ' \u180E \uFE0F ']) expect(parse({ [field]: blank }).errors).toEqual(['shippingAddress']);
    const ok = parse({ [field]: '\u200B Cen\u3164tro\uFE0F \u115F' });
    expect(ok.errors).toEqual([]);
    expect(ok.address[field]).toBe('Centro');
    const max = field === 'line1' ? 200 : 120;
    expect(parse({ [field]: 'a'.repeat(max) + '\u200B' }).errors).toEqual([]);
    expect(parse({ [field]: 'a'.repeat(max + 1) }).errors).toEqual(['shippingAddress']);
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
