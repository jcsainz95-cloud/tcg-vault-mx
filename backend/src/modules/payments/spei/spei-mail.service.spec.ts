import { SpeiMailService } from './spei-mail.service';

/** §SPEI-ANTES V-5 (docs/API_CONTRACT_SPEI_ANTES.md §1): ningún correo con CLABE sale con el plazo cumplido, ni deja `OrderNotice`. */
describe('SpeiMailService — guarda del plazo cumplido', () => {
  const NOW = new Date('2027-01-02T12:00:00Z');
  const create = jest.fn().mockResolvedValue({});
  const send = jest.fn().mockResolvedValue({});
  const service = new SpeiMailService(
    { orderNotice: { create, deleteMany: jest.fn() } } as never,
    { get: () => 'https://tienda.test' } as never,
    { issue: async () => ({ clear: 't' }) } as never,
    { getNumber: async () => 24 } as never,
    { send } as never,
  );
  const instructions = { clabe: '646180110400000007', bankName: 'STP', reference: 'REF1', amountRemainingCents: 1_000, hostedInstructionsUrl: null };
  const order = (paymentExpiresAt: Date) => ({ id: 'o1', orderNumber: 'TH-1', userId: null, guestEmail: 'c@example.com', locale: 'es', paymentExpiresAt });

  const withClabe: [string, (at: Date) => Promise<void>][] = [
    ['pendiente', (at) => service.sendInstructions(order(at), instructions, false)],
    ['recordatorio', (at) => service.sendReminder(order(at), 6, instructions, false)],
    ['parcial', (at) => service.sendPartial(order(at), 500, instructions, false)],
  ];

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    create.mockClear();
    send.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it.each(withClabe)('%s: vencido (incluido el instante exacto) ⇒ ni marca ni correo', async (_n, run) => {
    await run(new Date(NOW.getTime() - 1));
    await run(NOW);
    expect(create).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it.each(withClabe)('%s: vigente ⇒ 1 marca y 1 correo', async (_n, run) => {
    await run(new Date(NOW.getTime() + 1));
    expect(create).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('«venció» no lleva CLABE y sale igual con el plazo cumplido', async () => {
    await service.sendExpired(order(new Date(NOW.getTime() - 1)));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
