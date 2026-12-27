/**
 * card-show-boletos-e3-contactos.e2e-spec.ts — §CARDSHOW-BOLETOS E3, §11 «Contactos» (CSB-47): quien compra pases queda en
 * contactos SIN quedar ligado a un evento, y su ficha enseña los pases. Contra Postgres real. Datos inventados.
 */
import { randomBytes } from 'crypto';
import { E2EHarness } from './helpers/e2e-app';
import { cardShowSeed } from './helpers/card-show-e3-seed';
import { E2E_USERS } from '../../prisma/e2e-fixtures';
import { CardShowContactsSyncService } from '../../src/modules/card-show/eventos/card-show-contacts-sync.service';

const RUN = `csb6c-${randomBytes(3).toString('hex')}`;

type ListItem = { id: string; name: string; types: string[]; events: { id: string }[] };
type Detail = { passes: unknown[]; events: { event: { id: string }; purchases: unknown[] }[]; types: string[] };

describe('§CARDSHOW-BOLETOS E3 — contactos: la compra de pases no es de un evento', () => {
  let h: E2EHarness;
  let admin: string;
  let operator: string;
  let seed: ReturnType<typeof cardShowSeed>;
  let sync: CardShowContactsSyncService;

  const contacts = async (query: string) => ((await h.api('GET', `/admin/card-show/contacts?q=${RUN}${query}`, { token: admin })).body as { total: number; items: ListItem[] }).items;
  const detail = async (id: string) => (await h.api('GET', `/admin/card-show/contacts/${id}`, { token: admin })).body as Detail;
  /** El correo lleva `RUN`, así `q` aísla a los contactos de esta suite. */
  const buyer = (who: string) => ({ buyerEmail: `${RUN}-${who}@csb.local`, mailboxHmac: `${RUN}-${who}`, buyerFirstName: who, buyerLastName: 'Prueba' });

  beforeAll(async () => {
    h = await E2EHarness.create();
    admin = await h.login(E2E_USERS.admin.email, E2E_USERS.admin.password);
    operator = await h.login(E2E_USERS.operator.email, E2E_USERS.operator.password);
    seed = cardShowSeed(h, RUN);
    sync = h.app.get(CardShowContactsSyncService);
  }, 180_000);
  afterEach(async () => seed.wipe());
  afterAll(async () => h?.close());

  it('CSB-47: solo un pase ⇒ está en contactos, fuera del filtro de abril y sin eventos; la ficha enseña sus pases', async () => {
    const april = await seed.event({ announceAt: new Date('2026-01-01T00:00:00Z') });
    const s = await seed.season(2027);
    const sat = april.days[0].id;
    const pass = await seed.order(april.id, {
      passes: [
        { seasonId: s.id, first: 'Dora', last: 'Pase', entries: [{ eventId: april.id, dayId: sat, arrivedAt: '2027-04-17T16:00:00Z' }] },
        { seasonId: s.id, first: 'Nico', last: 'Menor', minor: true },
      ],
      over: buyer('soloPase'),
    });
    const day = await seed.order(april.id, { tickets: [{ dayId: sat }], over: buyer('soloBoleto') });
    await sync.run(`${RUN}-soloPase`);
    await sync.run(`${RUN}-soloBoleto`);

    const all = await contacts('');
    expect(all.map((c) => c.name).sort()).toEqual(['soloBoleto Prueba', 'soloPase Prueba']);
    const p = all.find((c) => c.name === 'soloPase Prueba')!;
    expect([p.events, p.types]).toEqual([[], ['attendee']]);
    expect((await contacts(`&eventId=${april.id}`)).map((c) => c.name)).toEqual(['soloBoleto Prueba']);
    expect((await contacts('&inAll=true')).map((c) => c.name)).not.toContain('soloPase Prueba');

    const d = await detail(p.id);
    expect(d.events).toEqual([]);
    expect(d.passes).toEqual([
      {
        number: pass.number,
        status: 'paid',
        date: '2027-02-01T12:00:00.000Z',
        totalCents: 30000,
        paymentMethod: 'card',
        holders: [
          { name: 'Dora Pase', used: 1, entries: 3 },
          { name: '(menor)', used: 0, entries: 3 },
        ],
      },
    ]);
    expect((await h.api('GET', `/admin/card-show/contacts/${p.id}`, { token: operator })).status).toBe(403);

    const b = await detail(all.find((c) => c.name === 'soloBoleto Prueba')!.id);
    expect([b.passes, b.events.map((e) => e.event.id), b.events[0].purchases.length]).toEqual([[], [april.id], 1]);
    expect(day.number).toBeTruthy();
  });

  it('boleto y pase de la misma persona: el evento cuenta por el boleto y la compra de pases no entra en sus compras', async () => {
    const april = await seed.event({ announceAt: new Date('2026-01-01T00:00:00Z') });
    const s = await seed.season(2027);
    await seed.order(april.id, { tickets: [{ dayId: april.days[0].id }], over: buyer('ambos') });
    const second = buyer('ambos');
    await seed.order(april.id, { passes: [{ seasonId: s.id }], over: second });
    await sync.run(`${RUN}-ambos`);
    const [c] = await contacts(`&eventId=${april.id}`);
    const d = await detail(c.id);
    expect([d.events[0].purchases.length, d.passes.length]).toEqual([1, 1]);
  });

  it('ficha: una compra sin `paidAt` nunca fue compra (ni en `passes` ni en boletos); las cobradas dicen su estado', async () => {
    const april = await seed.event({ announceAt: new Date('2026-01-01T00:00:00Z') });
    const s = await seed.season(2027);
    const sat = april.days[0].id;
    const who = buyer('estados');
    const dayOf = (over: Record<string, unknown>) => seed.order(april.id, { tickets: [{ dayId: sat }], over: { ...who, ...over } });
    const passOf = (over: Record<string, unknown>) => seed.order(april.id, { passes: [{ seasonId: s.id }], over: { ...who, ...over } });
    const listed = [await dayOf({ status: 'paid' }), await dayOf({ status: 'disputed' })];
    const passes = [await passOf({ status: 'refunded' }), await passOf({ status: 'cancelled' })];
    // Apartado vivo, vencido y pago no honrado: ninguno fue compra.
    for (const status of ['pending', 'expired', 'refunded']) {
      await dayOf({ status, paidAt: null });
      await passOf({ status, paidAt: null });
    }
    await sync.run(`${RUN}-estados`);
    const [c] = await contacts(`&eventId=${april.id}`);
    // La sincronía solo liga compras `paid`: las demás se ligan aquí, como quedan las que cambiaron de estado después.
    await h.prisma.cardShowTicketOrder.updateMany({ where: { mailboxHmac: `${RUN}-estados` }, data: { contactId: c.id } });
    const d = await detail(c.id);
    const brief = (rows: unknown[]) => (rows as { number: string; status: string }[]).map((r) => [r.number, r.status]);
    expect(brief(d.events[0].purchases)).toEqual([[listed[0].number, 'paid'], [listed[1].number, 'disputed']]);
    expect(brief(d.passes)).toEqual([[passes[0].number, 'refunded'], [passes[1].number, 'cancelled']]);
  });
});
