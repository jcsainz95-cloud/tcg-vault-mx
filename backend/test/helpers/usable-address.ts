/**
 * §BOVEDA-DIRECCION — fila de libreta UTILIZABLE (MX, con destinatario y completa) para dobles y siembras: comprar a bóveda la
 * exige. Datos sintéticos.
 */
export const USABLE_ADDRESS_FIELDS = {
  recipientName: 'Comprador De Prueba',
  line1: 'Av. Prueba 1',
  neighborhood: 'Centro',
  city: 'CDMX',
  state: 'CDMX',
  postalCode: '06000',
  country: 'MX',
  phone: '5512345678',
};

/** Delegado `prisma.address` de un doble: el comprador tiene una dirección utilizable. */
export const usableAddressDelegate = () => ({ findMany: jest.fn(async () => [{ id: 'addr-1', isDefault: true, ...USABLE_ADDRESS_FIELDS }]) });
